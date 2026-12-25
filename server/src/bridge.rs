//! 工作室要的画面、声音和文字都从这里出去：在本机开一个入口，把请求换成中转站的格式。
//! 只听 127.0.0.1，每次启动换口令。
use crate::app::*;
use crate::relay::{self, Task, s};
use axum::extract::{Json, Path as P, Request, State};
use axum::http::{HeaderMap, StatusCode};
use axum::routing::{get, post, put};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};

type O = (StatusCode, Json<Value>);
fn no(c: u16, m: impl Into<String>) -> O { (StatusCode::from_u16(c).unwrap(), Json(json!({"detail": m.into()}))) }
fn yes(v: Value) -> O { (StatusCode::OK, Json(v)) }
/// 生图提交会一直等到中转站画完，超过工作室的 60 秒限制，所以先登记再在后台提交
static DRAW: LazyLock<Mutex<HashMap<String, Option<Result<Vec<String>, String>>>>> = LazyLock::new(Default::default);
fn auth(a: &App, h: &HeaderMap) -> bool { h.get("authorization").and_then(|v| v.to_str().ok()) == Some(&format!("Key {}", a.engine.token)) }
fn urls(v: &Value, k: &[&str]) -> Vec<String> { k.iter().flat_map(|k| match &v[*k] { Value::String(x) => vec![x.clone()], Value::Array(l) => l.iter().filter_map(|x| x.as_str().map(String::from)).collect(), _ => vec![] }).collect() }

pub fn body(model: &Value, ep: &str, i: &Value) -> Result<(&'static str, Value, usize), String> {
    let mut b = json!({"model": model["id"], "prompt": s(i, "prompt")});
    let ratio = match &i["image_size"] { Value::String(z) => match z.as_str() { "landscape_16_9" => "16:9", "portrait_16_9" => "9:16", "landscape_4_3" => "4:3", "portrait_4_3" => "3:4", _ => "1:1" }.to_string(), Value::Object(o) => { let r = o.get("width").and_then(Value::as_f64).unwrap_or(1.0) / o.get("height").and_then(Value::as_f64).unwrap_or(1.0).max(1.0); [("21:9", 21.0 / 9.0), ("16:9", 16.0 / 9.0), ("3:2", 1.5), ("4:3", 4.0 / 3.0), ("1:1", 1.0), ("3:4", 0.75), ("2:3", 2.0 / 3.0), ("9:16", 0.5625)].into_iter().min_by(|a, b| (a.1 - r).abs().total_cmp(&(b.1 - r).abs())).unwrap().0.into() } _ => s(i, "aspect_ratio").to_string() };
    let auto = ["", "auto", "adaptive"].contains(&ratio.as_str()); let res = s(i, "resolution").to_lowercase();
    if model["modality"] == "image" {
        let refs = urls(i, &["image_urls"]); if !auto { b["aspect_ratio"] = json!(ratio) } let have = |r: &str| model["params_schema"]["resolution"].as_array().is_none_or(|l| l.is_empty() || l.iter().any(|x| x == r)); if !res.is_empty() && have(&res) { b["resolution"] = json!(res) }
        let edit = !refs.is_empty(); if edit { b["image_urls"] = json!(refs) } return Ok((if edit { "/v1/images/edits" } else { "/v1/images/generations" }, b, i["num_images"].as_u64().unwrap_or(1).clamp(1, 4) as usize))
    }
    if ep == EDIT {
        let Some(v) = urls(i, &["video_url", "video_urls"]).into_iter().next() else { return Err("没有收到要改的视频".into()) };
        b["mode"] = json!("video_edit"); b["video_urls"] = json!([v]); let pics = urls(i, &["image_urls"]); if !pics.is_empty() { b["image_urls"] = json!(pics) } if !res.is_empty() { b["resolution"] = json!(res) } return Ok(("/openapi/v1/generations", b, 1))
    }
    if ep == UPSCALE {
        let Some(v) = urls(i, &["video_url"]).into_iter().next() else { return Err("没有收到要放大的视频".into()) };
        let mut b = json!({"model": model["id"], "video": v, "target_resolution": if res.is_empty() { "1080p" } else { &res }}); if !s(i, "output_fps").is_empty() { b["output_fps"] = i["output_fps"].clone() } return Ok(("/v1/video/upscale", b, 1))
    }
    if ep.contains("draft") || i["draft"] == true { return Err("中转站不支持先出草稿再精修，请直接选成片清晰度".into()) }
    let (first, last) = (urls(i, &["start_image_url", "image_url"]), urls(i, &["end_image_url"])); let (pics, clips, sounds) = (urls(i, &["reference_image_urls", "image_urls"]), urls(i, &["reference_video_urls", "video_urls", "video_url"]), urls(i, &["reference_audio_urls", "audio_urls"]));
    if let Some(d) = i["duration"].as_i64().or_else(|| i["duration"].as_str()?.parse().ok()) { b["duration"] = json!(d) } if !res.is_empty() { b["resolution"] = json!(res) } if !auto { b["ratio"] = json!(ratio) }
    if let (Some(f), Some(l)) = (first.first(), last.first()) { b["mode"] = json!("first_last_frame"); b["image_urls"] = json!([f, l]) } else if let Some(f) = first.first() { b["mode"] = json!("image_to_video"); b["image_url"] = json!(f) }
    else if !(pics.is_empty() && clips.is_empty() && sounds.is_empty()) { b["mode"] = json!("multi_ref"); if i["task"] == "extension" { b["prompt"] = json!(format!("接着参考视频的最后一帧往下拍，人物、光线和运动保持连续。{}", s(i, "prompt"))); if s(model, "id").to_lowercase().contains("happywan") { b["extras"] = json!({"omni_reference_task_type": "extend"}) } } for (k, l) in [("image_urls", pics), ("video_urls", clips), ("audio_urls", sounds)] { if !l.is_empty() { b[k] = json!(l) } } } else { b["mode"] = json!("text_to_video") }
    Ok(("/openapi/v1/generations", b, 1))
}
/// 改一段现成的视频；放大和补帧
const EDIT: &str = "yy/video-edit";
const UPSCALE: &str = "yy/upscale";
/// 音色、台词、音乐、音效都用同一个声音模型，用提示词说明要什么
const AUDIO: &str = "yy/audio";
pub const NO_AUDIO: &str = "中转站里没有可用的 Seed Audio 模型。请先在中转站上架，再回设置里点“保存并刷新模型”";
pub fn audio(model: &str, i: &Value) -> Value {
    let mode = match s(i, "mode") { m @ ("audio_separation" | "video_translation") => m, _ => "omni_dubbing" }; let clip = urls(i, &["video_url"]); let mut b = json!({"model": model, "mode": mode}); if !s(i, "prompt").is_empty() { b["prompt"] = json!(s(i, "prompt")) }
    // 带原片时长度跟着原片，中转站不收时长
    if let Some(v) = clip.first() { b["video_file_1"] = json!(v) } else if mode == "omni_dubbing" { b["max_duration_seconds"] = json!(i["max_duration_seconds"].as_i64().unwrap_or(60).clamp(1, 360)) } if mode == "video_translation" { b["target_language"] = i["target_language"].clone() }
    for (n, u) in urls(i, &["audio_urls"]).iter().take(6).enumerate() { b[format!("audio_file_{}", n + 1)] = json!(u) } b
}
async fn tools(State(a): State<S>, h: HeaderMap) -> O { if !auth(&a, &h) { return no(401, "口令不对") } let mut t = relay::tools(&relay::catalog(&a).await, &relay::conf(&a)); if !relay::on(&a) { for k in ["edit", "upscale"] { t[k]["detail"] = json!("还没有接入中转站，请先到设置里填写。") } } yes(t) }
async fn audio_ready(State(a): State<S>, h: HeaderMap) -> O { if !auth(&a, &h) { return no(401, "口令不对") } if !relay::on(&a) { return yes(json!({"ready": false, "detail": "还没有接入中转站，请先到设置里填写。"})) } let ok = relay::studio_audio(&a).await.is_some(); yes(json!({"ready": ok, "detail": if ok { "" } else { NO_AUDIO }})) }
fn ticket(a: &App, rid: &str) -> Value { let u = a.engine.bridge_url(&format!("/req/{rid}")); json!({"request_id": rid, "status_url": format!("{u}/status"), "response_url": u, "cancel_url": format!("{u}/cancel")}) }
async fn queue(State(a): State<S>, P(ep): P<String>, h: HeaderMap, Json(i): Json<Value>) -> O {
    if !auth(&a, &h) { return no(401, "口令不对") } if !relay::on(&a) { return no(403, "还没有接入中转站") }
    if ep == AUDIO { let Some(m) = relay::studio_audio(&a).await else { return no(422, NO_AUDIO) }; let k = token(16); return match relay::submit(&a, "/v1/audio/generations", &audio(&m, &i), &k).await { Ok(t) => { let id = format!("a_{t}"); note(&a, &id, "s_audio", &m, &i); yes(ticket(&a, &id)) } Err(e) => { lost(&a, &k, "s_audio", &m, &i, &e); no(if e == relay::UNSURE { 502 } else { 422 }, e) } } }
    let m = match ep.as_str() { EDIT => relay::studio_edit(&a).await, UPSCALE => relay::studio_upscale(&a).await, _ => relay::studio_model(&a, &ep).await };
    let Some(m) = m else { return no(403, "你的中转站里没有这个模型，请在工作室换一个，或先在中转站上架") };
    let (path, b, n) = match body(&m, &ep, &i) { Ok(x) => x, Err(e) => return no(422, e) };
    let (kind, model) = (match ep.as_str() { EDIT => "s_edit", UPSCALE => "s_upscale", _ if m["modality"] == "image" => "s_image", _ => "s_video" }, m["id"].as_str().unwrap_or(""));
    let rid = if m["modality"] == "image" {
        let id = format!("i_{}", token(12)); DRAW.lock().unwrap().insert(id.clone(), None); let (a, k) = (a.clone(), id.clone());
        tokio::spawn(async move { let r = futures_util::future::join_all((0..n).map(|x| { let (a, b, k) = (&a, &b, format!("{k}-{x}")); async move { relay::submit(a, path, b, &k).await } })).await; let ok: Vec<String> = r.iter().filter_map(|x| x.clone().ok()).collect(); let r = if ok.is_empty() { Err(r[0].clone().unwrap_err()) } else { Ok(ok) }; DRAW.lock().unwrap().insert(k, Some(r)); }); id
    } else { let k = token(16); match relay::submit(&a, path, &b, &k).await { Ok(t) => format!("v_{t}"), Err(e) => { lost(&a, &k, kind, model, &i, &e); return no(if e == relay::UNSURE { 502 } else { 422 }, e) } } };
    note(&a, &rid, kind, model, &i); yes(ticket(&a, &rid))
}
/// 工作室的生成也进后台的生成记录
fn note(a: &App, id: &str, kind: &str, model: &str, i: &Value) { crate::admin::began(a, crate::admin::Call { id, user: "", project: "", kind, model, title: ["prompt", "text"].iter().find_map(|k| i[*k].as_str()).unwrap_or(""), points: 0 }) }
/// 中转站没收下的也留一条，失败的原因和发出去的内容都查得到
fn lost(a: &App, key: &str, kind: &str, model: &str, i: &Value, e: &str) { let id = format!("x_{key}"); note(a, &id, kind, model, i); crate::admin::ended(a, &id, Err(e)) }
/// None：还在做
pub async fn state(a: &App, rid: &str) -> Option<Result<Value, String>> { let r = look(a, rid).await?; crate::admin::ended(a, rid, r.as_ref().map(|_| ()).map_err(|e| e.as_str())); Some(r) }
async fn look(a: &App, rid: &str) -> Option<Result<Value, String>> {
    let pic = rid.starts_with("i_"); let ids = if pic { match DRAW.lock().unwrap().get(rid) { None => return Some(Err(relay::UNSURE.into())), Some(None) => return None, Some(Some(Err(e))) => return Some(Err(e.clone())), Some(Some(Ok(l))) => l.clone() } } else { vec![rid.strip_prefix("v_").or(rid.strip_prefix("a_"))?.to_string()] };
    let (mut out, mut bad) = (vec![], None); for i in ids { match relay::check(a, &i).await { Task::Wait => return None, Task::Bad(e) => bad = Some(e), Task::Done { urls, .. } => out.extend(urls) } }
    if out.is_empty() { return Some(Err(bad.unwrap_or_default())) }
    Some(Ok(if pic { json!({"images": out.iter().map(|u| json!({"url": u})).collect::<Vec<_>>()}) } else if rid.starts_with("a_") { json!({"audio": out.iter().map(|u| json!({"url": u})).collect::<Vec<_>>()}) } else { json!({"video": {"url": out[0]}}) }))
}
async fn status(State(a): State<S>, P(r): P<String>, h: HeaderMap) -> O { if !auth(&a, &h) { return no(401, "口令不对") } yes(json!({"status": if state(&a, &r).await.is_some() { "COMPLETED" } else { "IN_PROGRESS" }})) }
async fn result(State(a): State<S>, P(r): P<String>, h: HeaderMap) -> O { if !auth(&a, &h) { return no(401, "口令不对") } match state(&a, &r).await { Some(Ok(v)) => yes(v), Some(Err(e)) => no(422, e), None => no(503, "还在生成") } }
async fn initiate(State(a): State<S>, h: HeaderMap, Json(b): Json<Value>) -> O {
    if !auth(&a, &h) { return no(401, "口令不对") } let Some(p) = relay::public(&a) else { return no(422, "还没有填本站的公网地址，中转站下载不到参考素材。请在“一语成影”的设置里填写") };
    let ext = s(&b, "file_name").rsplit('.').next().unwrap_or("").to_lowercase(); if !["png", "jpg", "jpeg", "webp", "mp4", "mov", "wav", "mp3"].contains(&ext.as_str()) { return no(422, "素材格式不支持") }
    let n = relay::ref_name(&ext); yes(json!({"upload_url": a.engine.bridge_url(&format!("/put/{n}")), "file_url": format!("{p}/ref/{n}")}))
}
async fn upload(State(a): State<S>, P(n): P<String>, r: Request) -> O { let f = a.dir.join("refs").join(&n); if n.contains(['/', '\\']) || n.len() < 50 || !n.as_bytes()[..48].iter().all(u8::is_ascii_hexdigit) || f.exists() { return no(404, "没有这个上传") } match crate::engine::save_body(r.into_body(), &f, 1 << 30).await { Ok(_) => yes(json!({})), Err(_) => no(500, "没有写入") } }

/// 工作室里写文字、看图、聊天助手都走这里，用的是中转站的文本模型
fn bearer(a: &App, h: &HeaderMap) -> bool { h.get("authorization").and_then(|v| v.to_str().ok()) == Some(&format!("Bearer {}", a.engine.token)) }
fn oops(c: u16, m: impl Into<String>) -> O { (StatusCode::from_u16(c).unwrap_or(StatusCode::BAD_GATEWAY), Json(json!({"error": {"message": m.into(), "code": c}}))) }
async fn text_models(State(a): State<S>, h: HeaderMap) -> O {
    if !bearer(&a, &h) { return oops(401, "口令不对") } if !relay::on(&a) { return oops(403, "还没有接入中转站，请先到设置里填写。") }
    let l: Vec<Value> = relay::catalog(&a).await.iter().filter(|m| m["modality"] == "text").map(|m| json!({"id": m["id"], "name": m["name"], "vision": relay::sees(s(m, "id"))})).collect(); yes(json!({"data": l}))
}
async fn text_chat(State(a): State<S>, h: HeaderMap, Json(mut b): Json<Value>) -> O {
    if !bearer(&a, &h) { return oops(401, "口令不对") } if !relay::on(&a) { return oops(403, "还没有接入中转站，请先到设置里填写。") }
    if let Some(o) = b.as_object_mut() { o.insert("stream".into(), json!(false)); } match relay::complete(&a, &b).await { Ok(v) => yes(v), Err((c, m)) => oops(c, m) }
}

/// 助手在网站上办事：口令对得上，才认它报的是谁；那个人必须还能用。之后就按这个人自己的权限来：成员只碰得到自己的东西
async fn acting(State(a): State<S>, mut r: Request, next: axum::middleware::Next) -> axum::response::Response {
    use axum::response::IntoResponse; let h = r.headers();
    if h.get("x-engine-token").and_then(|v| v.to_str().ok()) != Some(a.engine.token.as_str()) { return err(401, "login", "口令不对。", json!({})).into_response() }
    let u = h.get("x-yy-user").and_then(|v| v.to_str().ok()).and_then(|id| user_of(&a, id)); let Some(u) = u else { return err(403, "off", "这个账号已经不能用了。", json!({})).into_response() };
    if { let p = r.uri().path(); let p = p.strip_prefix("/site").unwrap_or(p); ["/setup", "/login", "/logout"].contains(&p) || p.starts_with("/assistant") } { return gone().into_response() }
    r.headers_mut().remove(axum::http::header::COOKIE); r.extensions_mut().insert(Acting(u)); next.run(r).await
}
pub fn router(a: S) -> axum::Router {
    axum::Router::new().nest("/site", crate::api().layer(axum::middleware::from_fn_with_state(a.clone(), crate::admin::watch)).layer(axum::middleware::from_fn_with_state(a.clone(), acting))).route("/text/models", get(text_models)).route("/text/chat/completions", post(text_chat)).route("/queue/yy/audio", get(audio_ready).post(async |s: State<S>, h: HeaderMap, j: Json<Value>| queue(s, P(AUDIO.into()), h, j).await)).route("/tools", get(tools)).route("/queue/{*ep}", post(queue)).route("/req/{r}/status", get(status)).route("/req/{r}", get(result)).route("/req/{r}/cancel", put(async || no(400, "中转站不支持中途取消"))).route("/rest/storage/upload/initiate", post(initiate)).route("/put/{n}", put(upload)).layer(axum::extract::DefaultBodyLimit::disable()).with_state(a)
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
        // 普通成员：自己的影片、点数、名字可以；别人的影片、成员、点数、中转站、词库都不行
        assert_eq!(go("GET", "/projects", &t, &other, "").await.0, 200); assert_eq!(go("GET", "/ledger", &t, &other, "").await.0, 200); assert_eq!(go("PATCH", &format!("/users/{other}"), &t, &other, "{\"name\":\"小林\"}").await.0, 200);
        let film = crate::app::new_project(&a.db(), &boss, &crate::doc::Doc::blank()).unwrap().id; assert_eq!(go("GET", &format!("/projects/{film}"), &t, &boss, "").await.0, 200);
        for (m, p, b) in [("GET", format!("/projects/{film}"), ""), ("DELETE", format!("/projects/{film}"), "{}"), ("GET", format!("/projects/{film}/exports"), ""), ("PATCH", format!("/users/{boss}"), "{\"name\":\"x\"}"), ("PATCH", format!("/users/{other}"), "{\"admin\":true}"), ("POST", format!("/users/{other}/points"), "{\"points\":9}"), ("POST", format!("/users/{boss}/password"), "{\"password\":\"123456789\"}"), ("DELETE", format!("/users/{boss}"), "{}"), ("PUT", "/relay".into(), "{}"), ("GET", "/terms".into(), ""), ("PUT", "/styles".into(), "{}"), ("POST", "/live".into(), "{}"), ("POST", format!("/projects/{film}/studio-edit"), "{}")] { let (c, x) = go(m, &p, &t, &other, b).await; assert!((400..500).contains(&c), "{m} {p}: {c} {x}") }
        assert_eq!(go("GET", "/assistant", &t, &other, "").await.0, 404); a.db().execute("UPDATE users SET off=1 WHERE id=?", [&other]).unwrap(); assert_eq!(go("GET", "/projects", &t, &other, "").await.0, 403);
        assert!(go("GET", "/me", &t, &boss, "").await.1.contains("老板")); std::fs::remove_dir_all(d).unwrap();
    }
    #[test] fn audio_names_its_references() { assert_eq!(audio("m", &json!({"prompt": "p", "max_duration_seconds": 999, "audio_urls": ["a"]})), json!({"model": "m", "mode": "omni_dubbing", "prompt": "p", "max_duration_seconds": 360, "audio_file_1": "a"})) }
    #[test] fn edits_upscales_and_splits() {
        let m = json!({"id": "happywan-edit", "modality": "video"}); assert_eq!(body(&m, EDIT, &json!({"video_url": "v", "prompt": "p", "image_urls": ["a"], "resolution": "720P"})).unwrap(), ("/openapi/v1/generations", json!({"model": "happywan-edit", "prompt": "p", "mode": "video_edit", "video_urls": ["v"], "image_urls": ["a"], "resolution": "720p"}), 1)); assert!(body(&m, EDIT, &json!({"prompt": "p"})).is_err());
        assert_eq!(body(&json!({"id": "rh-upscale", "modality": "upscale"}), UPSCALE, &json!({"video_url": "v", "resolution": "4k", "output_fps": "2x"})).unwrap(), ("/v1/video/upscale", json!({"model": "rh-upscale", "video": "v", "target_resolution": "4k", "output_fps": "2x"}), 1));
        assert_eq!(audio("m", &json!({"mode": "audio_separation", "prompt": "人声", "audio_urls": ["a"]})), json!({"model": "m", "mode": "audio_separation", "prompt": "人声", "audio_file_1": "a"})); assert_eq!(audio("m", &json!({"mode": "video_translation", "video_url": "v", "target_language": "en"})), json!({"model": "m", "mode": "video_translation", "video_file_1": "v", "target_language": "en"}));
        let e = body(&json!({"id": "happywan", "modality": "video"}), "alibaba/happy-wan/x", &json!({"video_urls": ["v"], "prompt": "p", "task": "extension"})).unwrap().1; assert_eq!(e["extras"]["omni_reference_task_type"], "extend");
    }
    #[test] fn translates_studio_requests() {
        let v = json!({"id": "happywan", "modality": "video"}); let b = |e: &str, i: Value| body(&v, e, &i).map(|x| x.1);
        assert_eq!(b("alibaba/happy-wan/image-to-video", json!({"prompt": "p", "duration": 5, "resolution": "720p", "aspect_ratio": "adaptive", "start_image_url": "a", "end_image_url": "b"})).unwrap(), json!({"model": "happywan", "prompt": "p", "duration": 5, "resolution": "720p", "mode": "first_last_frame", "image_urls": ["a", "b"]}));
        assert_eq!(b("x", json!({"prompt": "p", "duration": "8", "aspect_ratio": "9:16", "image_urls": ["a"], "audio_urls": ["c"]})).unwrap(), json!({"model": "happywan", "prompt": "p", "duration": 8, "ratio": "9:16", "mode": "multi_ref", "image_urls": ["a"], "audio_urls": ["c"]}));
        assert!(b("kling/v4.5-preview/draft-to-video", json!({"draft_id": "1"})).is_err());
        let i = json!({"id": "seedream-5.5", "modality": "image", "params_schema": {"resolution": ["2k"]}}); let r = body(&i, "x", &json!({"prompt": "p", "image_size": {"width": 1344, "height": 768}, "resolution": "1K", "num_images": 3, "image_urls": ["a"]})).unwrap(); assert_eq!((r.0, r.2, r.1), ("/v1/images/edits", 3, json!({"model": "seedream-5.5", "prompt": "p", "aspect_ratio": "16:9", "image_urls": ["a"]})));
    }
}
