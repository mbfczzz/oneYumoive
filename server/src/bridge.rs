//! 工作室要的画面、声音和文字都从这里出去：在本机开一个入口，把请求换成模型服务的格式。
//! 只听 127.0.0.1，每次启动换口令。
use crate::app::*;
use crate::relay::{self, Task, s};
use axum::extract::{Json, Path as P, Request, State};
use axum::http::{HeaderMap, StatusCode};
use axum::routing::{get, post, put};
use serde_json::{Value, json};

type O = (StatusCode, Json<Value>);
fn no(c: u16, m: impl Into<String>) -> O { (StatusCode::from_u16(c).unwrap(), Json(json!({"detail": m.into()}))) }
fn yes(v: Value) -> O { (StatusCode::OK, Json(v)) }
fn auth(a: &App, h: &HeaderMap) -> bool { h.get("authorization").and_then(|v| v.to_str().ok()) == Some(&format!("Key {}", a.engine.token)) }
fn urls(v: &Value, k: &[&str]) -> Vec<String> { k.iter().flat_map(|k| match &v[*k] { Value::String(x) => vec![x.clone()], Value::Array(l) => l.iter().filter_map(|x| x.as_str().map(String::from)).collect(), _ => vec![] }).collect() }

pub fn body(model: &Value, ep: &str, i: &Value) -> Result<(&'static str, Value, usize), String> {
    let mut b = json!({"model": model["id"], "prompt": s(i, "prompt")});
    let ratio = match &i["image_size"] { Value::String(z) => match z.as_str() { "landscape_16_9" => "16:9", "portrait_16_9" => "9:16", "landscape_4_3" => "4:3", "portrait_4_3" => "3:4", _ => "1:1" }.to_string(), Value::Object(o) => { let r = o.get("width").and_then(Value::as_f64).unwrap_or(1.0) / o.get("height").and_then(Value::as_f64).unwrap_or(1.0).max(1.0); [("21:9", 21.0 / 9.0), ("16:9", 16.0 / 9.0), ("3:2", 1.5), ("4:3", 4.0 / 3.0), ("1:1", 1.0), ("3:4", 0.75), ("2:3", 2.0 / 3.0), ("9:16", 0.5625)].into_iter().min_by(|a, b| (a.1 - r).abs().total_cmp(&(b.1 - r).abs())).unwrap().0.into() } _ => s(i, "aspect_ratio").to_string() };
    let auto = ["", "auto", "adaptive"].contains(&ratio.as_str()); let res = s(i, "resolution").to_lowercase();
    if model["modality"] == "image" {
        let refs = urls(i, &["image_urls"]);
        // 画幅只能写模型目录里有的，没有就写最接近的。改一张图时没说画幅，跟着原图走：不写的话，有的模型会一律出成正方形
        let near = if auto { let z = |k: &str| i["source_size"][k].as_f64().unwrap_or(0.0); relay::shape(model, z("width"), z("height")) } else { Some(relay::part(&ratio).and_then(|(w, h)| relay::shape(model, w, h)).unwrap_or(ratio)) }; if let Some(r) = near { b["aspect_ratio"] = json!(r) } let have = |r: &str| model["params_schema"]["resolution"].as_array().is_none_or(|l| l.is_empty() || l.iter().any(|x| x == r)); if !res.is_empty() && have(&res) { b["resolution"] = json!(res) } if let Some(q) = relay::drawn(model, s(&b, "resolution"), refs.len()).0 { b["quality"] = json!(q) }
        let edit = !refs.is_empty(); if edit { b["image_urls"] = json!(refs) } return Ok((if edit { "/v1/images/edits" } else { "/v1/images/generations" }, b, i["num_images"].as_u64().unwrap_or(1).clamp(1, 4) as usize))
    }
    if ep == EDIT {
        let Some(v) = urls(i, &["video_url", "video_urls"]).into_iter().next() else { return Err("没有收到要改的视频".into()) };
        b["mode"] = json!("video_edit"); b["video_urls"] = json!([v]); let pics = urls(i, &["image_urls"]);
        // 点名说清哪个是原片、哪些是参考图，免得模型把它们当成一回事
        let named = if pics.is_empty() { String::new() } else { format!("，参考图是 {}", (1..=pics.len()).map(|n| format!("@图{n}")).collect::<Vec<_>>().join("、")) }; b["prompt"] = json!(format!("要修改的视频是 @视频1{named}。{}", s(i, "prompt")));
        if !pics.is_empty() { b["image_urls"] = json!(pics) } if !res.is_empty() { b["resolution"] = json!(res) } return Ok(("/openapi/v1/generations", b, 1))
    }
    if ep == UPSCALE {
        let Some(v) = urls(i, &["video_url"]).into_iter().next() else { return Err("没有收到要放大的视频".into()) };
        let mut b = json!({"model": model["id"], "video": v, "target_resolution": if res.is_empty() { "1080p" } else { &res }}); if !s(i, "output_fps").is_empty() { b["output_fps"] = i["output_fps"].clone() } return Ok(("/v1/video/upscale", b, 1))
    }
    if ep.contains("draft") || i["draft"] == true { return Err("模型服务不支持先出草稿再精修，请直接选成片清晰度".into()) }
    let (first, last) = (urls(i, &["start_image_url", "image_url"]), urls(i, &["end_image_url"])); let (pics, clips, sounds) = (urls(i, &["reference_image_urls", "image_urls"]), urls(i, &["reference_video_urls", "video_urls", "video_url"]), urls(i, &["reference_audio_urls", "audio_urls"]));
    if let Some(d) = i["duration"].as_i64().or_else(|| i["duration"].as_str()?.parse().ok()) { b["duration"] = json!(d) } if !res.is_empty() { b["resolution"] = json!(res) }
    // 从一张图拍起的，画幅跟着图走：模型没有这一种，就用最接近的。不写的话，有的上游一律拍成横屏
    let listed = model["params_schema"]["aspect"].as_array().is_some_and(|l| !l.is_empty()); let near = relay::part(&ratio).and_then(|(w, h)| relay::shape(model, w, h));
    if !auto && let Some(r) = if first.is_empty() || !listed { Some(ratio) } else { near } { b["ratio"] = json!(r) }
    if let (Some(f), Some(l)) = (first.first(), last.first()) { b["mode"] = json!("first_last_frame"); b["image_urls"] = json!([f, l]) } else if let Some(f) = first.first() { b["mode"] = json!("image_to_video"); b["image_url"] = json!(f) }
    else if !(pics.is_empty() && clips.is_empty() && sounds.is_empty()) { b["mode"] = json!("multi_ref"); if i["task"] == "extension" { b["prompt"] = json!(format!("接着 @视频1 的最后一帧往下拍，人物、光线和运动保持连续。{}", s(i, "prompt"))); } for (k, l) in [("image_urls", pics), ("video_urls", clips), ("audio_urls", sounds)] { if !l.is_empty() { b[k] = json!(l) } } } else { b["mode"] = json!("text_to_video") }
    // 目录里写了这个模型会哪几种拍法的，照着核对
    let can: Vec<&str> = model["params_schema"]["modes"].as_array().into_iter().flatten().filter_map(|x| x.as_str()).collect(); let has = |k: &str| can.is_empty() || can.contains(&k);
    if s(&b, "mode") == "image_to_video" && !has("i2v") && has("keyframe") { let f = b["image_url"].take(); b.as_object_mut().unwrap().remove("image_url"); b["mode"] = json!("first_last_frame"); b["image_urls"] = json!([f.clone(), f]) }
    let (need, what) = match s(&b, "mode") { "image_to_video" => ("i2v", "从一张图拍起"), "first_last_frame" => ("keyframe", "用首帧和尾帧拍"), "multi_ref" => ("omni_ref", "照着参考图、参考视频拍"), _ => ("t2v", "只凭文字拍") };
    if !has(need) { return Err(format!("{} 不能{what}。请换一个模型，或者换一种拍法。", model["name"].as_str().filter(|n| !n.is_empty()).unwrap_or(s(model, "id")))) }
    Ok(("/openapi/v1/generations", b, 1))
}
/// 改一段现成的视频；放大和补帧
const EDIT: &str = "yy/video-edit";
const UPSCALE: &str = "yy/upscale";
/// 音色、台词、音乐、音效都用同一个声音模型，用提示词说明要什么
const AUDIO: &str = "yy/audio";
pub const NO_AUDIO: &str = "还没有开通可用的 Seed Audio 模型。请先在模型服务后台上架，再回设置里点“保存并刷新模型”";
pub fn audio(model: &str, i: &Value) -> Value {
    let mode = if s(i, "mode") == "video_translation" { "video_translation" } else { "omni_dubbing" }; let clip = urls(i, &["video_url"]); let mut b = json!({"model": model, "mode": mode}); if !s(i, "prompt").is_empty() { b["prompt"] = json!(s(i, "prompt")) }
    // 带原片时长度跟着原片，模型服务不收时长
    if let Some(v) = clip.first() { b["video_file_1"] = json!(v) } else if mode == "omni_dubbing" { b["max_duration_seconds"] = json!(i["max_duration_seconds"].as_i64().unwrap_or(60).clamp(1, 360)) } if mode == "video_translation" { b["target_language"] = i["target_language"].clone() }
    for (n, u) in urls(i, &["audio_urls"]).iter().take(6).enumerate() { b[format!("audio_file_{}", n + 1)] = json!(u) } b
}
async fn tools(State(a): State<S>, h: HeaderMap) -> O { if !auth(&a, &h) { return no(401, "口令不对") } let (l, c) = relay::shelf(&a).await; let mut t = relay::tools(&l, &c); if !relay::on(&a) { for k in ["edit", "upscale"] { t[k]["detail"] = json!("还没有接入模型服务，请先到设置里填写。") } } yes(t) }
async fn audio_ready(State(a): State<S>, h: HeaderMap) -> O { if !auth(&a, &h) { return no(401, "口令不对") } if !relay::on(&a) { return yes(json!({"ready": false, "detail": "还没有接入模型服务，请先到设置里填写。"})) } let ok = relay::studio_audio(&a).await.is_some(); yes(json!({"ready": ok, "detail": if ok { "" } else { NO_AUDIO }})) }
fn ticket(a: &App, rid: &str) -> Value { let u = a.engine.bridge_url(&format!("/req/{rid}")); json!({"request_id": rid, "status_url": format!("{u}/status"), "response_url": u}) }
/// 这个号的单子已经收过：把原来那一单还回去。当场就被拒了的，把原因再说一遍
fn again(a: &App, id: &str) -> O { match relay::answers(a, id).into_iter().next() { Some(Some(Err(e))) if !id.starts_with("i_") => no(if relay::in_doubt(&e) { 502 } else { 422 }, e), _ => yes(ticket(a, id)) } }
/// 收单一次一个，免得同一个号同时来两次，两边都以为自己是头一个
static ONE: std::sync::Mutex<()> = std::sync::Mutex::new(());
/// 工作室一分钟没听到回话就断开，模型服务的画图、声音和放大却要等做完才回，最多三分钟。所以先存底、先给单号，再在后台交；断了、重启了，下文都问得到。
/// 工作室给每一单起了号（x-order），先记在它自己那边再交。同一个号再来，说明上一次的回话它没有收到：还给它原来那一单，不会做第二份
async fn queue(State(a): State<S>, P(ep): P<String>, h: HeaderMap, Json(i): Json<Value>) -> O {
    if !auth(&a, &h) { return no(401, "口令不对") }
    let own = h.get("x-order").and_then(|v| v.to_str().ok()).filter(|x| (12..=40).contains(&x.len()) && x.bytes().all(|b| b.is_ascii_alphanumeric())).map(String::from); let had = |a: &App| own.as_ref().and_then(|o| ["v", "i", "a"].iter().map(|k| format!("{k}_{o}")).find(|id| !relay::answers(a, id).is_empty()));
    if let Some(id) = had(&a) { return again(&a, &id) } if !relay::on(&a) { return no(403, "还没有接入模型服务") }
    let (kind, model, path, b, n) = if ep == AUDIO { let Some(m) = relay::studio_audio(&a).await else { return no(422, NO_AUDIO) }; let b = audio(&m, &i); ("s_audio", m, "/v1/audio/generations", b, 1) } else {
        let m = match ep.as_str() { EDIT => relay::studio_edit(&a).await, UPSCALE => relay::studio_upscale(&a).await, _ => relay::studio_model(&a, &ep).await };
        let Some(m) = m else { return no(403, "还没有开通这个模型，请在工作室换一个，或先在模型服务后台上架") };
        let (path, b, n) = match body(&m, &ep, &i) { Ok(x) => x, Err(e) => return no(422, e) };
        (match ep.as_str() { EDIT => "s_edit", UPSCALE => "s_upscale", _ if m["modality"] == "image" => "s_image", _ => "s_video" }, s(&m, "id").to_string(), path, b, n)
    };
    let pic = kind == "s_image"; let id = format!("{}_{}", match kind { "s_image" => "i", "s_audio" => "a", _ => "v" }, own.clone().unwrap_or_else(|| token(12)));
    let l = { let _g = ONE.lock().unwrap_or_else(|e| e.into_inner()); if let Some(id) = had(&a) { return again(&a, &id) } relay::book_all(&a, path, &b, &(0..n).map(|x| if pic { format!("{id}-{x}") } else { id.clone() }).collect::<Vec<_>>(), "") };
    let l = match l { Ok(l) => l, Err(e) => return no(422, e) };
    note(&a, &id, kind, &model, &i); let run = { let a = a.clone(); tokio::spawn(async move { futures_util::future::join_all(l.into_iter().map(|o| relay::place(&a, o))).await }) };
    // 当场就被拒的当场说。图片总要画一阵子，不等
    if !pic && let Ok(Ok(r)) = tokio::time::timeout(std::time::Duration::from_secs(35), run).await && let Some(Err(e)) = r.first() { crate::admin::ended(&a, &id, Err(e)); return no(if relay::in_doubt(e) { 502 } else { 422 }, e) }
    yes(ticket(&a, &id))
}
/// 工作室的生成也进后台的生成记录
fn note(a: &App, id: &str, kind: &str, model: &str, i: &Value) { crate::admin::began(a, crate::admin::Call { id, user: "", project: "", kind, model, title: ["prompt", "text"].iter().find_map(|k| i[*k].as_str()).unwrap_or(""), points: 0 }) }
/// None：还在做
pub async fn state(a: &App, rid: &str) -> Option<Result<Value, String>> { let r = look(a, rid).await?; crate::admin::ended(a, rid, r.as_ref().map(|_| ()).map_err(|e| e.as_str())); Some(r) }
async fn look(a: &App, rid: &str) -> Option<Result<Value, String>> {
    let l = relay::answers(a, rid); let pic = rid.starts_with("i_");
    let l: Vec<Result<String, String>> = if !l.is_empty() { l.into_iter().collect::<Option<_>>()? }
        // 旧版本的单号里直接写着模型服务的任务号；它的图片没有存底，重启过就问不到了
        else { match rid.strip_prefix("v_").or(rid.strip_prefix("a_")) { Some(t) => vec![Ok(t.into())], None => return Some(Err(relay::UNSURE.into())) } };
    let (mut out, mut bad) = (vec![], vec![]); for x in l { match x { Err(e) => bad.push(e), Ok(t) => match relay::check(a, &t).await { Task::Wait | Task::Away => return None, Task::Bad(e) => bad.push(e), Task::Done { urls, .. } => out.extend(urls) } } }
    // 几张都没成：里面有一张“可能已经扣了钱”，就说那一张的原因，别让人以为可以放心重做
    if out.is_empty() { let i = bad.iter().position(|e| relay::in_doubt(e)).unwrap_or(0); return Some(Err(bad.into_iter().nth(i).unwrap_or_default())) }
    Some(Ok(if pic { json!({"images": out.iter().map(|u| json!({"url": u})).collect::<Vec<_>>(), "missed": bad}) } else if rid.starts_with("a_") { json!({"audio": out.iter().map(|u| json!({"url": u})).collect::<Vec<_>>()}) } else { json!({"video": {"url": out[0]}}) }))
}
async fn status(State(a): State<S>, P(r): P<String>, h: HeaderMap) -> O { if !auth(&a, &h) { return no(401, "口令不对") } yes(json!({"status": if state(&a, &r).await.is_some() { "COMPLETED" } else { "IN_PROGRESS" }})) }
async fn result(State(a): State<S>, P(r): P<String>, h: HeaderMap) -> O { if !auth(&a, &h) { return no(401, "口令不对") } match state(&a, &r).await { Some(Ok(v)) => yes(v), Some(Err(e)) => no(if relay::in_doubt(&e) { 502 } else { 422 }, e), None => no(503, "还在生成") } }
async fn initiate(State(a): State<S>, h: HeaderMap, Json(b): Json<Value>) -> O {
    if !auth(&a, &h) { return no(401, "口令不对") } let Some(p) = relay::public(&a) else { return no(422, "还没有填本站的公网地址，模型服务下载不到参考素材。请在“一语成影”的设置里填写") };
    let ext = s(&b, "file_name").rsplit('.').next().unwrap_or("").to_lowercase(); if !["png", "jpg", "jpeg", "webp", "mp4", "mov", "wav", "mp3"].contains(&ext.as_str()) { return no(422, "素材格式不支持") }
    let n = relay::ref_name(&ext); yes(json!({"upload_url": a.engine.bridge_url(&format!("/put/{n}")), "file_url": format!("{p}/ref/{n}")}))
}
async fn upload(State(a): State<S>, P(n): P<String>, r: Request) -> O { let f = a.dir.join("refs").join(&n); if n.contains(['/', '\\']) || n.len() < 50 || !n.as_bytes()[..48].iter().all(u8::is_ascii_hexdigit) || f.exists() { return no(404, "没有这个上传") } match crate::engine::save_body(r.into_body(), &f, 1 << 30).await { Ok(_) => yes(json!({})), Err(_) => no(500, "没有写入") } }

/// 工作室里写文字、看图、聊天助手都走这里，用的是文本模型
fn bearer(a: &App, h: &HeaderMap) -> bool { h.get("authorization").and_then(|v| v.to_str().ok()) == Some(&format!("Bearer {}", a.engine.token)) }
fn oops(c: u16, m: impl Into<String>) -> O { (StatusCode::from_u16(c).unwrap_or(StatusCode::BAD_GATEWAY), Json(json!({"error": {"message": m.into(), "code": c}}))) }
async fn text_models(State(a): State<S>, h: HeaderMap) -> O {
    if !bearer(&a, &h) { return oops(401, "口令不对") } if !relay::on(&a) { return oops(403, "还没有接入模型服务，请先到设置里填写。") }
    let l: Vec<Value> = relay::catalog(&a).await.iter().filter(|m| m["modality"] == "text").map(|m| json!({"id": m["id"], "name": m["name"], "vision": relay::sees(&a, m), "room": relay::text_room(m).0})).collect(); yes(json!({"data": l}))
}
async fn text_chat(State(a): State<S>, h: HeaderMap, Json(mut b): Json<Value>) -> O {
    if !bearer(&a, &h) { return oops(401, "口令不对") } if !relay::on(&a) { return oops(403, "还没有接入模型服务，请先到设置里填写。") }
    if let Some(o) = b.as_object_mut() { o.insert("stream".into(), json!(false)); } match relay::complete(&a, &mut b).await { Ok(v) => yes(v), Err((c, m)) => oops(c, m) }
}

/// 助手在网站上办事：口令对得上，才认它报的是谁；那个人必须还能用。之后就按这个人自己的权限来：成员只碰得到自己的东西
async fn acting(State(a): State<S>, mut r: Request, next: axum::middleware::Next) -> axum::response::Response {
    use axum::response::IntoResponse; let h = r.headers();
    if h.get("x-engine-token").and_then(|v| v.to_str().ok()) != Some(a.engine.token.as_str()) { return err(401, "login", "口令不对。", json!({})).into_response() }
    let u = h.get("x-yy-user").and_then(|v| v.to_str().ok()).and_then(|id| user_of(&a, id)); let Some(u) = u else { return err(403, "off", "这个账号已经不能用了。", json!({})).into_response() };
    if { let p = r.uri().path(); let p = p.strip_prefix("/site").unwrap_or(p); ["/setup", "/login", "/logout", "/mini/login", "/mini/logout", "/mini/leave", "/mini/push"].contains(&p) || p.starts_with("/assistant") || p.starts_with("/mini/agent") } { return gone().into_response() }
    r.headers_mut().remove(axum::http::header::COOKIE); r.extensions_mut().insert(Acting(u)); next.run(r).await
}
pub fn router(a: S) -> axum::Router {
    axum::Router::new().nest("/site", crate::api().layer(axum::middleware::from_fn_with_state(a.clone(), crate::calm::calm)).layer(axum::middleware::from_fn_with_state(a.clone(), crate::admin::watch)).layer(axum::middleware::from_fn_with_state(a.clone(), acting))).route("/text/models", get(text_models)).route("/text/chat/completions", post(text_chat)).route("/queue/yy/audio", get(audio_ready).post(async |s: State<S>, h: HeaderMap, j: Json<Value>| queue(s, P(AUDIO.into()), h, j).await)).route("/tools", get(tools)).route("/queue/{*ep}", post(queue)).route("/req/{r}/status", get(status)).route("/req/{r}", get(result)).route("/req/{r}/cancel", put(async || no(400, "模型服务不支持中途取消"))).route("/rest/storage/upload/initiate", post(initiate)).route("/put/{n}", put(upload)).layer(axum::extract::DefaultBodyLimit::disable()).with_state(a)
}

#[cfg(test)]
mod tests {
    use super::*;
    /// 助手在网站上办事：没有口令、已停用的都进不来；进来后就是那个人，管理员的事普通成员做不了，登录登出不归它管
    #[tokio::test] async fn assistant_acts_as_the_person() {
        use tower::ServiceExt; let (a, d) = crate::app::tests::app(); let boss = create_user(&a, "boss", "12345678", true, true).unwrap(); let other = create_user(&a, "other", "12345678", false, false).unwrap(); let r = router(a.clone());
        let go = async |m: &str, p: &str, t: &str, u: &str, b: &str| { let q = axum::http::Request::builder().method(m).uri(format!("/site{p}")).header("x-engine-token", t).header("x-yy-user", u).header("x-yy", "1").header("content-type", "application/json").body(axum::body::Body::from(b.to_string())).unwrap(); let o = r.clone().oneshot(q).await.unwrap(); let c = o.status().as_u16(); (c, String::from_utf8(axum::body::to_bytes(o.into_body(), 1 << 20).await.unwrap().to_vec()).unwrap()) };
        let t = a.engine.token.clone(); assert_eq!(go("GET", "/users", "wrong", &boss, "").await.0, 401); assert_eq!(go("GET", "/users", &t, &other, "").await.0, 403); assert_eq!(go("GET", "/users", &t, "nobody", "").await.0, 403);
        assert!(go("GET", "/me", &t, &boss, "").await.1.contains("\"name\":\"boss\"")); assert_eq!(go("POST", "/logout", &t, &boss, "").await.0, 404);
        assert_eq!(go("PATCH", &format!("/users/{boss}"), &t, &boss, "{\"name\":\"老板\"}").await.0, 200); assert_eq!(go("PATCH", &format!("/users/{other}"), &t, &boss, "{\"name\":\"老板\"}").await.0, 400); assert_eq!(go("PATCH", &format!("/users/{boss}"), &t, &boss, "{\"off\":true}").await.0, 400);
        // 普通成员：自己的影片、积分、名字可以；别人的影片、成员、积分、模型服务、词库都不行
        assert_eq!(go("GET", "/projects", &t, &other, "").await.0, 200); assert_eq!(go("GET", "/ledger", &t, &other, "").await.0, 200); assert_eq!(go("PATCH", &format!("/users/{other}"), &t, &other, "{\"name\":\"小林\"}").await.0, 200);
        let film = crate::app::new_project(&a.db(), &boss, &crate::doc::Doc::blank()).unwrap().id; assert_eq!(go("GET", &format!("/projects/{film}"), &t, &boss, "").await.0, 200);
        for (m, p, b) in [("GET", format!("/projects/{film}"), ""), ("DELETE", format!("/projects/{film}"), "{}"), ("GET", format!("/projects/{film}/exports"), ""), ("PATCH", format!("/users/{boss}"), "{\"name\":\"x\"}"), ("PATCH", format!("/users/{other}"), "{\"admin\":true}"), ("POST", format!("/users/{other}/points"), "{\"points\":9}"), ("POST", format!("/users/{boss}/password"), "{\"password\":\"123456789\"}"), ("DELETE", format!("/users/{boss}"), "{}"), ("PUT", "/relay".into(), "{}"), ("GET", "/terms".into(), ""), ("PUT", "/styles".into(), "{}"), ("POST", "/live".into(), "{}"), ("POST", format!("/projects/{film}/studio-edit"), "{}")] { let (c, x) = go(m, &p, &t, &other, b).await; assert!((400..500).contains(&c), "{m} {p}: {c} {x}") }
        assert_eq!(go("GET", "/assistant", &t, &other, "").await.0, 404); a.db().execute("UPDATE users SET off=1 WHERE id=?", [&other]).unwrap(); assert_eq!(go("GET", "/projects", &t, &other, "").await.0, 403);
        assert!(go("GET", "/me", &t, &boss, "").await.1.contains("老板")); std::fs::remove_dir_all(d).unwrap();
    }
    /// 工作室拿同一个号再来，还给它原来那一单：不做第二份；被拒的把原因再说一遍；底没有存全的一张都不发
    #[tokio::test] async fn one_number_is_one_order() {
        use crate::app::tests::{app, relay, until}; use tower::ServiceExt; let (a, d) = app();
        let got = relay(&a, json!([{"id": "happywan", "name": "HappyWan", "modality": "video", "params_schema": {"duration": ["5s"]}, "managed_pricing": {"base_points": 1}}, {"id": "nano-banana-3", "name": "N", "modality": "image", "params_schema": {}, "managed_pricing": {"base_points": 1}}]),
            |k, _| if k.contains("refused") { (400, json!({"error": {"code": 5003, "message": "bad ratio"}})) } else if k.contains("unsure") { (502, json!({"error": {"code": 5011, "message": "提交结果待确认"}})) } else { (200, json!({"id": format!("t_{k}"), "status": "processing"})) }).await;
        let r = router(a.clone()); let go = async |ep: &str, no: &str, b: Value| { let mut q = axum::http::Request::builder().method("POST").uri(format!("/queue/{ep}")).header("authorization", format!("Key {}", a.engine.token)).header("content-type", "application/json"); if !no.is_empty() { q = q.header("x-order", no) } let o = r.clone().oneshot(q.body(axum::body::Body::from(b.to_string())).unwrap()).await.unwrap(); let c = o.status().as_u16(); (c, serde_json::from_slice::<Value>(&axum::body::to_bytes(o.into_body(), 1 << 20).await.unwrap()).unwrap()) };
        const V: &str = "alibaba/happy-wan/text-to-video"; let v = || json!({"prompt": "p", "duration": 5}); let n = |k: &str| got.lock().unwrap().iter().filter(|x| x.0 == k).count(); let id = |x: &(u16, Value)| s(&x.1, "request_id").to_string();
        // 同时来两次、过后再来一次
        let (x, y) = tokio::join!(go(V, "order0000001", v()), go(V, "order0000001", v())); let z = go(V, "order0000001", v()).await; assert_eq!([id(&x), id(&y), id(&z)], ["v_order0000001", "v_order0000001", "v_order0000001"]); assert_eq!(n("v_order0000001"), 1); assert!(s(&z.1, "status_url").ends_with("/req/v_order0000001/status"));
        for (no, c, why) in [("refused00001", 422, "bad ratio"), ("unsure000001", 502, "可能已经收单")] { for _ in 0..2 { let x = go(V, no, v()).await; assert!(x.0 == c && s(&x.1, "detail").contains(why), "{x:?}") } assert_eq!(n(&format!("v_{no}")), 1) }
        // 没有起号的、号不像样的，各是各的一单
        let l = [id(&go(V, "", v()).await), id(&go(V, "", v()).await), id(&go(V, "short", v()).await), id(&go(V, "has-dash-0001", v()).await)]; assert_eq!(l.iter().collect::<std::collections::HashSet<_>>().len(), 4);
        // 一次三张图：三单，再来还是这三单
        const I: &str = "google/nano-banana-3"; let p = || json!({"prompt": "p", "num_images": 3}); for _ in 0..2 { let x = go(I, "pictures0001", p()).await; assert_eq!((x.0, id(&x)), (200, "i_pictures0001".into())) } until(5, || relay::answers(&a, "i_pictures0001").iter().all(Option::is_some)).await; assert_eq!([0, 1, 2].map(|x| n(&format!("i_pictures0001-{x}"))), [1, 1, 1]);
        // 第二张没存上底：说没有发出去，就真的一张也不发，第一张也不留底，重启时不会补交。磁盘满了连删都删不掉，所以不能靠事后去划
        a.db().execute_batch("CREATE TRIGGER full BEFORE INSERT ON sent WHEN NEW.key LIKE '%-1' BEGIN SELECT RAISE(ABORT,'disk is full'); END; CREATE TRIGGER stuck BEFORE DELETE ON sent BEGIN SELECT RAISE(ABORT,'disk is full'); END;").unwrap(); let x = go(I, "nospace00001", p()).await; assert!(x.0 == 422 && s(&x.1, "detail").contains("没有发出去"), "{x:?}"); assert!(relay::answers(&a, "i_nospace00001").is_empty()); a.db().execute_batch("DROP TRIGGER full; DROP TRIGGER stuck").unwrap();
        tokio::time::sleep(std::time::Duration::from_millis(200)).await; assert!(!got.lock().unwrap().iter().any(|x| x.0.contains("nospace"))); assert_eq!(id(&go(I, "nospace00001", p()).await), "i_nospace00001"); let _ = std::fs::remove_dir_all(d);
    }
    #[test] fn audio_names_its_references() { assert_eq!(audio("m", &json!({"prompt": "p", "max_duration_seconds": 999, "audio_urls": ["a"]})), json!({"model": "m", "mode": "omni_dubbing", "prompt": "p", "max_duration_seconds": 360, "audio_file_1": "a"})) }
    #[test] fn edits_upscales_and_translates() {
        let m = json!({"id": "happywan-edit", "modality": "video"}); assert_eq!(body(&m, EDIT, &json!({"video_url": "v", "prompt": "p", "image_urls": ["a"], "resolution": "720P"})).unwrap(), ("/openapi/v1/generations", json!({"model": "happywan-edit", "prompt": "要修改的视频是 @视频1，参考图是 @图1。p", "mode": "video_edit", "video_urls": ["v"], "image_urls": ["a"], "resolution": "720p"}), 1)); assert!(body(&m, EDIT, &json!({"prompt": "p"})).is_err());
        assert_eq!(body(&json!({"id": "rh-upscale", "modality": "upscale"}), UPSCALE, &json!({"video_url": "v", "resolution": "4k", "output_fps": "2x"})).unwrap(), ("/v1/video/upscale", json!({"model": "rh-upscale", "video": "v", "target_resolution": "4k", "output_fps": "2x"}), 1));
        assert_eq!(audio("m", &json!({"mode": "video_translation", "video_url": "v", "target_language": "en"})), json!({"model": "m", "mode": "video_translation", "video_file_1": "v", "target_language": "en"}));
        let e = body(&json!({"id": "happywan", "modality": "video"}), "alibaba/happy-wan/x", &json!({"video_urls": ["v"], "prompt": "p", "task": "extension"})).unwrap().1; assert_eq!((&e["mode"], &e["extras"]), (&json!("multi_ref"), &Value::Null)); assert!(e["prompt"].as_str().unwrap().starts_with("接着 @视频1 的最后一帧往下拍"));
    }
    /// 模型不会的拍法当场说，不发出去；只是不收单张首帧的，首尾用同一张
    #[test] fn a_way_the_model_cannot_film_is_said_at_once() {
        let cheap = json!({"id": "seedance-2.5-S10", "name": "Sd 2.5 特价2", "modality": "video", "params_schema": {"modes": ["t2v", "omni_ref"]}}); let e = |i: Value| body(&cheap, "bytedance/seedance/x", &i);
        assert!(e(json!({"prompt": "p", "image_url": "a"})).unwrap_err().contains("Sd 2.5 特价2 不能从一张图拍起")); assert!(e(json!({"prompt": "p", "start_image_url": "a", "end_image_url": "b"})).unwrap_err().contains("不能用首帧和尾帧拍")); assert_eq!(e(json!({"prompt": "p"})).unwrap().1["mode"], "text_to_video"); assert_eq!(e(json!({"prompt": "p", "image_urls": ["a"]})).unwrap().1["mode"], "multi_ref");
        let two = json!({"id": "m", "modality": "video", "params_schema": {"modes": ["t2v", "keyframe"]}}); let b = body(&two, "x", &json!({"prompt": "p", "image_url": "a"})).unwrap().1; assert_eq!((&b["mode"], &b["image_urls"], &b["image_url"]), (&json!("first_last_frame"), &json!(["a", "a"]), &Value::Null));
        // 目录里没写会哪几种的，照旧不拦
        assert_eq!(body(&json!({"id": "m", "modality": "video"}), "x", &json!({"prompt": "p", "image_url": "a"})).unwrap().1["mode"], "image_to_video");
    }
    #[test] fn translates_studio_requests() {
        let v = json!({"id": "happywan", "modality": "video"}); let b = |e: &str, i: Value| body(&v, e, &i).map(|x| x.1);
        assert_eq!(b("alibaba/happy-wan/image-to-video", json!({"prompt": "p", "duration": 5, "resolution": "720p", "aspect_ratio": "adaptive", "start_image_url": "a", "end_image_url": "b"})).unwrap(), json!({"model": "happywan", "prompt": "p", "duration": 5, "resolution": "720p", "mode": "first_last_frame", "image_urls": ["a", "b"]}));
        // 首帧图拍的镜头：选的画幅要写上；模型没有的写最接近的；只会跟着图走的模型不写
        let f = |list: Value, r: &str| body(&json!({"id": "m", "modality": "video", "params_schema": {"aspect": list}}), "alibaba/happy-wan/image-to-video", &json!({"prompt": "p", "aspect_ratio": r, "start_image_url": "a"})).unwrap().1["ratio"].clone();
        assert_eq!((f(json!(["auto", "16:9", "9:16"]), "9:16"), f(json!(["16:9", "9:16"]), "21:9"), f(json!(["adaptive"]), "9:16"), f(json!([]), "3:4")), (json!("9:16"), json!("16:9"), Value::Null, json!("3:4")));
        assert_eq!(b("x", json!({"prompt": "p", "duration": "8", "aspect_ratio": "9:16", "image_urls": ["a"], "audio_urls": ["c"]})).unwrap(), json!({"model": "happywan", "prompt": "p", "duration": 8, "ratio": "9:16", "mode": "multi_ref", "image_urls": ["a"], "audio_urls": ["c"]}));
        assert!(b("kling/v4.5-preview/draft-to-video", json!({"draft_id": "1"})).is_err());
        let i = json!({"id": "seedream-5.5", "modality": "image", "params_schema": {"resolution": ["2k"]}}); let r = body(&i, "x", &json!({"prompt": "p", "image_size": {"width": 1344, "height": 768}, "resolution": "1K", "num_images": 3, "image_urls": ["a"]})).unwrap(); assert_eq!((r.0, r.2, r.1), ("/v1/images/edits", 3, json!({"model": "seedream-5.5", "prompt": "p", "aspect_ratio": "16:9", "image_urls": ["a"]})));
        // 画幅：能出的照写，不能出的写最接近的；改图没说画幅时跟着原图；目录没写能出哪些时，有就照写，没有就不写
        let m = json!({"id": "g", "modality": "image", "params_schema": {"aspect": ["auto", "1:1", "16:9", "9:16", "3:2", "2:3"]}}); let r = |m: &Value, i: Value| body(m, "x", &i).unwrap().1["aspect_ratio"].clone();
        assert_eq!(r(&m, json!({"prompt": "p", "image_size": {"width": 1248, "height": 832}})), json!("3:2")); assert_eq!(r(&m, json!({"prompt": "p", "aspect_ratio": "21:9"})), json!("16:9")); assert_eq!(r(&m, json!({"prompt": "p", "image_size": "portrait_4_3"})), json!("2:3"));
        assert_eq!(r(&m, json!({"prompt": "p", "image_urls": ["a"], "source_size": {"width": 1920, "height": 1080}})), json!("16:9")); assert_eq!(r(&m, json!({"prompt": "p", "aspect_ratio": "auto", "image_urls": ["a"], "source_size": {"width": 900, "height": 1600}})), json!("9:16")); assert_eq!(r(&m, json!({"prompt": "p", "image_urls": ["a"]})), Value::Null);
        assert_eq!(r(&i, json!({"prompt": "p", "aspect_ratio": "21:9"})), json!("21:9")); assert_eq!(r(&i, json!({"prompt": "p", "image_urls": ["a"], "source_size": {"width": 1920, "height": 1080}})), Value::Null);
    }
}
