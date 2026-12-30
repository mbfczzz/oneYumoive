//! 出错时给用户看什么。用户自己能改的（素材超限、内容太长、审核没过、积分不够、没填完整）照实说；
//! 其余一律“系统异常，请联系客服”。真正的原因只有管理员看得到，后台的生成记录里也有。
use crate::app::*;
use crate::relay;
use axum::extract::{Request, State};
use axum::http::header;
use axum::middleware::Next;
use axum::response::Response;
use regex::Regex;
use serde_json::{Value, json};
use std::sync::LazyLock;

pub const ODD: &str = "系统异常，请联系客服。";
const WAIT: &str = "前面还有别的在做，先排着，轮到了自己会开始，不用重新下单。";
fn re(s: &str) -> Regex { Regex::new(s).unwrap() }
static HAN: LazyLock<Regex> = LazyLock::new(|| re(r"\p{Han}"));
static ASIDE: LazyLock<Regex> = LazyLock::new(|| re(r"（[^（）]*）"));
/// 审核、版权没过
static BANNED: LazyLock<Regex> = LazyLock::new(|| re(r"(?i)审核|违规|违禁|敏感|安全(政策|策略|规范)|内容安全|版权|侵权|moderat|safety|copyright|content.?policy|sensitive|nsfw"));
/// 素材、时长、字数超了，或者格式尺寸不对
static OVER: LazyLock<Regex> = LazyLock::new(|| re(r"(参考|图|视频|音频|声音|素材|时长|提示词|内容|一段话|文件|文字|台词)[^。；]{0,24}(超过|超出|超长|超限|太多|太大|太长|太短|太小|过大|过长|过多|最多|最长|最大|上限|格式|尺寸)|(时长|秒数)[^。；]{0,12}(不支持|不符)|(最多|最长|不能超过|不超过)[^。；]{0,12}(张|秒|字|段|MB)"));
static OVER_EN: LazyLock<Regex> = LazyLock::new(|| re(r"(?i)\b(images?|pictures?|videos?|audios?|duration|seconds|prompts?|text|characters|references?|files?)\b.{0,80}(exceed|too (long|large|many|big|short|small)|at most|at least|permits|supports \d|\bmax|\blimit|up to|must be|between|not supported|unsupported|invalid)|(exceed|too (long|large|many|big|short|small)|at most|\bmax\w*|up to).{0,40}\b(images?|pictures?|videos?|audios?|duration|seconds|prompts?|text|characters|references?|files?)\b"));
/// 看着像超限，其实是那边的额度、线路、超时
static NOT_OVER: LazyLock<Regex> = LazyLock::new(|| re(r"(?i)quota|rate.?limit|concurren|provider|balance|credit|timed? ?out|timeout|api.?key|internal|\burls?\b|redirect|public http|must be an? (array|string|object)|download|fetch"));
/// 这些话说的都是系统自己的事
static INSIDE: LazyLock<Regex> = LazyLock::new(|| re(r"模型服务|参数不合|服务器|上游|线路|任务太多|太频繁|模型或接口|暂时用不了|没有做成：|JSON|成品|引擎|工作室|正在启动|没有准备好|公网|没有选用|没有可用的|没有能|还没有开通|没有写出内容|没有存下来|没有存上|放不出去|请管理员|让管理员|告诉管理员|任务号|内部错误"));
/// 本机做预演、导出时，用户自己能改的几句
static MINE: LazyLock<Regex> = LazyLock::new(|| re(r"取消|停下|换一段|已经损坏|剪得太短|时间轴是空的|没有镜头|已经删|删掉|换一张|重新上传"));

/// 是不是没有通过审核
pub fn banned(e: &str) -> bool { BANNED.is_match(e) }
fn trimmed(e: &str) -> String { ASIDE.replace_all(e, |c: &regex::Captures| if HAN.is_match(&c[0]) { c[0].to_string() } else { String::new() }).replace("模型服务：", "").replace(relay::PASS, "").replace(relay::FIT, "") }
/// 用户自己能改的，说清楚改什么；不是这一类就是 None
fn theirs(e: &str) -> Option<String> {
    if relay::in_doubt(e) || e.contains("说不准扣没扣") { return None }
    let t = trimmed(e); let back = if e.contains("积分已退回") { "积分已退回。" } else { "" };
    if e.contains(relay::PASS) && HAN.is_match(&t.replace("没有成功。", "").replace("积分已退回。", "")) { return Some(t) }
    if BANNED.is_match(e) { return Some(if BANNED.is_match(&t) { t } else { format!("内容没有通过审核，请调整提示词或参考素材后再试。{back}") }) }
    if e.contains("没有线路") { return (e.contains("张参考图")).then(|| format!("参考图太多，或者这个清晰度这个模型做不了。请减少参考图，或换一个清晰度、模型再试。{back}")) }
    if e.contains("改过这个模型的价格") { return Some("费用刚刚有变化，这一次没有做，也没有扣费。请重新核对费用再试。".into()) }
    let l = e.to_lowercase().replace('_', " "); if OVER_EN.is_match(&l) && !NOT_OVER.is_match(&l) {
        let has = |k: &[&str]| k.iter().any(|x| l.contains(x));
        let s = if has(&["duration", "second"]) { "时长不符合这个模型的要求，请换一个时长再试。" } else if has(&["prompt", "text ", "character"]) { "提示词太长或不符合要求，请改短一些再试。" } else if has(&["audio"]) { "参考音频不符合这个模型的要求（太长、太大或格式不对），请换一段再试。" } else if has(&["video"]) { "参考视频不符合这个模型的要求（太长、太大或格式不对），请换一段再试。" } else { "图片不符合这个模型的要求（太多、太大或格式不对），请减少或换一张再试。" };
        return Some(format!("{s}{back}"))
    }
    if OVER.is_match(&t) && !NOT_OVER.is_match(&l) && !e.contains("内容格式不对") { return Some(t) }
    (e.contains(relay::FIT) && !NOT_OVER.is_match(&l)).then(|| format!("这次的要求这个模型做不了，请换一个时长、清晰度或素材再试。{back}"))
}
/// strict：做完才存下的失败原因，和服务器自己出错时的话。除了用户能改的，都算系统的事
pub fn say(e: &str, admin: bool, strict: bool) -> String {
    if e.is_empty() || e.starts_with(ODD) { return e.into() } if let Some(t) = theirs(e) { return t }
    let doubt = relay::in_doubt(e) || e.contains("说不准扣没扣"); let mine = HAN.is_match(e) && !INSIDE.is_match(e) && (!strict || MINE.is_match(e)); if mine && !doubt { return e.into() }
    let mut o = ODD.to_string(); if doubt { o += "核对之前先别重做。" } else if e.contains("积分已退回") { o += "积分已退回。" }
    if admin && !e.starts_with("服务器内部错误") { o += &format!("（管理员可见：{}）", e.trim_end_matches('。')) } o
}
/// 一份回答里，凡是写着“为什么没成”的地方都换掉
fn walk(v: &mut Value, admin: bool, strict: bool) {
    match v {
        Value::Array(l) => for x in l { walk(x, admin, strict) },
        Value::Object(o) => { let queued = o.get("status").is_some_and(|x| ["queued", "submitting", "running"].iter().any(|k| x == k)); for (k, x) in o.iter_mut() { match x { Value::String(t) if k == "error" || k == "unsure" => { *t = if queued && !t.is_empty() { if admin { continue } WAIT.into() } else { say(t, admin, strict) } } Value::Array(_) | Value::Object(_) if k != "doc" && k != "prompt" => walk(x, admin, strict), _ => {} } } }
        _ => {}
    }
}
pub async fn calm(State(a): State<S>, r: Request, next: Next) -> Response {
    let full = r.uri().path().to_string(); let path = full.trim_start_matches("/api").trim_start_matches("/site"); let p: Vec<String> = path.trim_matches('/').split('/').map(String::from).collect(); let at = |i: usize| p.get(i).map_or("", String::as_str);
    // 管理员自己的地方：接模型服务、做活的画面、管理后台，都要看得到原话
    if ["relay", "live", "admin", "setup"].contains(&at(0)) { return next.run(r).await }
    let admin = r.extensions().get::<Acting>().map(|x| x.0.admin).or_else(|| who(&a, r.headers()).map(|u| u.admin)).unwrap_or(false);
    let tells = ["jobs", "quotes", "exports", "images", "stills"].iter().any(|k| at(0) == *k || at(2) == *k);
    let o = next.run(r).await; let st = o.status(); let bad = st.is_client_error() || st.is_server_error();
    if !(bad || tells) || !o.headers().get(header::CONTENT_TYPE).and_then(|x| x.to_str().ok()).is_some_and(|x| x.starts_with("application/json")) { return o }
    let (mut h, b) = o.into_parts(); let Ok(b) = axum::body::to_bytes(b, 64 << 20).await else { return E(axum::http::StatusCode::INTERNAL_SERVER_ERROR, json!({"error": ODD})).into_response() };
    let Ok(mut v) = serde_json::from_slice::<Value>(&b) else { return Response::from_parts(h, b.into()) };
    // 岗位没开通这一项、平台用户的账号动不了、改别人账号时的提示（里头会带上用户名、同事写的备注，碰巧有“工作室”“管理员”这样的字）：都是自己写好的话，照原样
    if ["post", "staff"].iter().any(|k| v["code"] == *k) || at(0) == "users" && st.is_client_error() { return Response::from_parts(h, b.into()) }
    walk(&mut v, admin, !bad || st.is_server_error());
    // 上次说不准的，这次没有做：给用户补上这一句，不然他不知道扣没扣积分
    if !admin && st.as_u16() == 409 && v["code"] == "unsure" { v["error"] = json!(format!("{ODD}上一次说不准做没做成，这次先没有做，也没有扣积分。核对之前先别重做。")) } h.headers.remove(header::CONTENT_LENGTH); Response::from_parts(h, v.to_string().into())
}
use axum::response::IntoResponse;

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn what_a_person_can_fix_is_said_and_the_rest_is_ours() {
        // 用户能改的：照实说，不带英文原话，也不带“模型服务：”
        for (e, w) in [("模型服务：内容未通过安全审核，请调整提示词或参考素材。（blocked by moderation）", "内容未通过安全审核，请调整提示词或参考素材。"), ("配音没有成功。模型服务：文字内容违规。积分已退回。", "配音没有成功。文字内容违规。积分已退回。"),
            ("这次要发的内容太大，请减少参考素材或缩短提示词。（413）", "这次要发的内容太大，请减少参考素材或缩短提示词。"), ("模型服务：参考图最多 9 张", "参考图最多 9 张"), ("没有通过：参考音视频无法解析，请重新编码或更换文件。（unsupported media stream）", "参考音视频无法解析，请重新编码或更换文件。")] { for st in [true, false] { assert_eq!(say(e, false, st), w); assert_eq!(say(e, true, st), w) } }
        for (e, w) in [("模型服务：请求参数不符合模型要求，请检查后重试。（duration must be between 4 and 30 seconds）", "时长"), ("模型服务：x（too many reference images, max 9）", "图片"), ("模型服务：x（audio file exceeds 15s）", "音频"), ("模型服务：x（reference video is too large）", "视频"), ("模型服务：请求参数不符合模型要求。（Your prompt was rejected by our safety system）", "审核"), ("参数不合：x（Haoji prompts are at most 10000 characters）", "提示词"), ("参数不合：x（Seedance 2.5 supports 4 to 30 seconds）", "时长"), ("参数不合：x（reference_images cannot exceed 10）", "图片"), ("参数不合：x（Seed Audio text exceeds 10000 characters）", "提示词"), ("参数不合：x（H3 permits seven images at this duration）", "换一个时长"), ("参数不合：x（something odd）", "换一个时长"), ("没有线路接得了这一次的要求（8 张参考图、4K），没有画成，也没有扣积分。请减少参考图，或换一个清晰度或模型再试。", "参考图太多")] { let t = say(e, false, true); assert!(t.contains(w) && !t.contains("系统异常") && !t.contains("模型服务") && !t.contains("线路"), "{e} → {t}") }
        // 系统的事：用户只看到一句话，管理员多看到原话
        for e in ["模型服务余额不足，充值后再试。（积分不够）", "模型服务不认这个密钥，请管理员检查。", "连不上模型服务，请求没有发出去。", "模型服务返回 418。", "请求太频繁，稍等一会儿再试。（image rate limit reached）", "同时在做的任务太多，等前面的做完再试。", "没有做成：上游做得太久，超时了。这一单模型服务已经退了积分，可以再试一次。（timeout）", "没有写成：没有返回 JSON", "服务器内部错误，请稍后重试。", "ffmpeg exited 1", "参考图发不出去：模型服务要从公网下载参考图，但还没有填本站的公网地址。", "模型服务：生成失败，请查看生成记录或联系管理员。（no frames）", "工作室正在启动或重启，请稍等几秒再试。", "还没有选用配音模型。", "参数不合：x（reference images must be public HTTP(S) URLs）", "模型服务：x（video media redirected too many times）", "声音文件放不出去：No space left on device (os error 28)", "模型服务：x（failed to download image url, max retries）"] {
            for st in [true, false] { assert_eq!(say(e, false, st), ODD, "{e}"); let t = say(e, true, st); assert!(t.starts_with(ODD) && (e.starts_with("服务器") || t.contains("管理员可见")), "{t}") }
        }
        assert_eq!(say("配音没有成功。连不上模型服务，请求没有发出去。积分已退回。", false, false), format!("{ODD}积分已退回。")); assert_eq!(say("没有拍成", false, true), ODD);
        // 说不准扣没扣的：还认得出要先核对
        for e in [relay::UNSURE.to_string(), relay::lost("过了一天模型服务还没有做完，不再等了。", "t1"), "这 2 张上次都说不准扣没扣积分，先没有报价。".into()] { let t = say(&e, false, false); assert!(relay::in_doubt(&t) && t.starts_with(ODD) && !t.contains("模型服务"), "{t}") }
        // 本站平常的提示不动
        for e in ["积分不够：需要 30 积分，还有 2 积分。请先充值。", "报价已过期，请重新获取。没有产生费用。", "用户名或密码不对。", "先给这个角色选一个音色。", "还缺 2 段画面，补齐后再导出。", "这个账号已经停用，请联系客服。", "这一小时用得太多了，过一会儿再试"] { assert_eq!(say(e, false, false), e) }
        assert_eq!(say("“片头”剪得太短了。", false, true), "“片头”剪得太短了。");
        // 还在排队的不是出错
        let mut v = json!({"error": "", "segments": [{"status": "queued", "error": "模型服务暂时连不上"}, {"status": "failed", "error": "模型服务返回 418。"}], "doc": {"error": "模型服务"}}); walk(&mut v, false, true); assert_eq!((&v["segments"][0]["error"], &v["segments"][1]["error"], &v["doc"]["error"]), (&json!(WAIT), &json!(ODD), &json!("模型服务")));
    }
}
