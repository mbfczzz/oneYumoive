//! IV Studio 原本把云端生成发给 fal.ai。这里在本机开一个同样格式的入口，把请求换成中转站的格式。
//! 只听 127.0.0.1，每次启动换口令；IV Studio 的源码不用改。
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
    if ep.contains("draft") || i["draft"] == true { return Err("中转站不支持先出草稿再精修，请直接选成片清晰度".into()) }
    let (first, last) = (urls(i, &["start_image_url", "image_url"]), urls(i, &["end_image_url"])); let (pics, clips, sounds) = (urls(i, &["reference_image_urls", "image_urls"]), urls(i, &["reference_video_urls", "video_urls", "video_url"]), urls(i, &["reference_audio_urls", "audio_urls"]));
    if let Some(d) = i["duration"].as_i64().or_else(|| i["duration"].as_str()?.parse().ok()) { b["duration"] = json!(d) } if !res.is_empty() { b["resolution"] = json!(res) } if !auto { b["ratio"] = json!(ratio) }
    if let (Some(f), Some(l)) = (first.first(), last.first()) { b["mode"] = json!("first_last_frame"); b["image_urls"] = json!([f, l]) } else if let Some(f) = first.first() { b["mode"] = json!("image_to_video"); b["image_url"] = json!(f) }
    else if !(pics.is_empty() && clips.is_empty() && sounds.is_empty()) { b["mode"] = json!("multi_ref"); for (k, l) in [("image_urls", pics), ("video_urls", clips), ("audio_urls", sounds)] { if !l.is_empty() { b[k] = json!(l) } } } else { b["mode"] = json!("text_to_video") }
    Ok(("/openapi/v1/generations", b, 1))
}
async fn queue(State(a): State<S>, P(ep): P<String>, h: HeaderMap, Json(i): Json<Value>) -> O {
    if !auth(&a, &h) { return no(401, "口令不对") } if !relay::on(&a) { return no(403, "还没有接入中转站") }
    let Some(m) = relay::studio_model(&a, &ep).await else { return no(403, "你的中转站里没有这个模型，请在工作室换一个，或先在中转站上架") };
    let (path, b, n) = match body(&m, &ep, &i) { Ok(x) => x, Err(e) => return no(422, e) }; let base = a.engine.bridge_url("/req");
    let rid = if m["modality"] == "image" {
        let id = format!("i_{}", token(12)); DRAW.lock().unwrap().insert(id.clone(), None); let (a, k) = (a.clone(), id.clone());
        tokio::spawn(async move { let r = futures_util::future::join_all((0..n).map(|x| { let (a, b, k) = (&a, &b, format!("{k}-{x}")); async move { relay::submit(a, path, b, &k).await } })).await; let ok: Vec<String> = r.iter().filter_map(|x| x.clone().ok()).collect(); let r = if ok.is_empty() { Err(r[0].clone().unwrap_err()) } else { Ok(ok) }; DRAW.lock().unwrap().insert(k, Some(r)); }); id
    } else { match relay::submit(&a, path, &b, &token(16)).await { Ok(t) => format!("v_{t}"), Err(e) if e == relay::UNSURE => return no(502, e), Err(e) => return no(422, e) } };
    yes(json!({"request_id": rid, "status_url": format!("{base}/{rid}/status"), "response_url": format!("{base}/{rid}"), "cancel_url": format!("{base}/{rid}/cancel")}))
}
/// None：还在做
async fn state(a: &App, rid: &str) -> Option<Result<Value, String>> {
    let pic = rid.starts_with("i_"); let ids = if pic { match DRAW.lock().unwrap().get(rid) { None => return Some(Err(relay::UNSURE.into())), Some(None) => return None, Some(Some(Err(e))) => return Some(Err(e.clone())), Some(Some(Ok(l))) => l.clone() } } else { vec![rid.strip_prefix("v_")?.to_string()] };
    let (mut out, mut bad) = (vec![], None); for i in ids { match relay::check(a, &i).await { Task::Wait => return None, Task::Bad(e) => bad = Some(e), Task::Done { urls, .. } => out.extend(urls) } }
    if out.is_empty() { return Some(Err(bad.unwrap_or_default())) }
    Some(Ok(if pic { json!({"images": out.iter().map(|u| json!({"url": u})).collect::<Vec<_>>()}) } else { json!({"video": {"url": out[0]}}) }))
}
async fn status(State(a): State<S>, P(r): P<String>, h: HeaderMap) -> O { if !auth(&a, &h) { return no(401, "口令不对") } yes(json!({"status": if state(&a, &r).await.is_some() { "COMPLETED" } else { "IN_PROGRESS" }})) }
async fn result(State(a): State<S>, P(r): P<String>, h: HeaderMap) -> O { if !auth(&a, &h) { return no(401, "口令不对") } match state(&a, &r).await { Some(Ok(v)) => yes(v), Some(Err(e)) => no(422, e), None => no(503, "还在生成") } }
async fn initiate(State(a): State<S>, h: HeaderMap, Json(b): Json<Value>) -> O {
    if !auth(&a, &h) { return no(401, "口令不对") } let Some(p) = relay::public(&a) else { return no(422, "还没有填本站的公网地址，中转站下载不到参考素材。请在“一语成影”的设置里填写") };
    let ext = s(&b, "file_name").rsplit('.').next().unwrap_or("").to_lowercase(); if !["png", "jpg", "jpeg", "webp", "mp4", "mov", "wav", "mp3"].contains(&ext.as_str()) { return no(422, "素材格式不支持") }
    let n = relay::ref_name(&ext); yes(json!({"upload_url": a.engine.bridge_url(&format!("/put/{n}")), "file_url": format!("{p}/ref/{n}")}))
}
async fn upload(State(a): State<S>, P(n): P<String>, r: Request) -> O { let f = a.dir.join("refs").join(&n); if n.contains(['/', '\\']) || n.len() < 50 || !n.as_bytes()[..48].iter().all(u8::is_ascii_hexdigit) || f.exists() { return no(404, "没有这个上传") } match crate::engine::save_body(r.into_body(), &f, 1 << 30).await { Ok(_) => yes(json!({})), Err(_) => no(500, "没有写入") } }

pub fn router(a: S) -> axum::Router {
    axum::Router::new().route("/queue/{*ep}", post(queue)).route("/req/{r}/status", get(status)).route("/req/{r}", get(result)).route("/req/{r}/cancel", put(async || no(400, "中转站不支持中途取消"))).route("/rest/storage/upload/initiate", post(initiate)).route("/put/{n}", put(upload)).route("/api/v1/models/pricing", get(async |State(a): State<S>, h: HeaderMap| if auth(&a, &h) { yes(json!({"prices": []})) } else { no(401, "口令不对") })).layer(axum::extract::DefaultBodyLimit::disable()).with_state(a)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn translates_studio_requests() {
        let v = json!({"id": "happywan", "modality": "video"}); let b = |e: &str, i: Value| body(&v, e, &i).map(|x| x.1);
        assert_eq!(b("alibaba/happy-wan/image-to-video", json!({"prompt": "p", "duration": 5, "resolution": "720p", "aspect_ratio": "adaptive", "start_image_url": "a", "end_image_url": "b"})).unwrap(), json!({"model": "happywan", "prompt": "p", "duration": 5, "resolution": "720p", "mode": "first_last_frame", "image_urls": ["a", "b"]}));
        assert_eq!(b("x", json!({"prompt": "p", "duration": "8", "aspect_ratio": "9:16", "image_urls": ["a"], "audio_urls": ["c"]})).unwrap(), json!({"model": "happywan", "prompt": "p", "duration": 8, "ratio": "9:16", "mode": "multi_ref", "image_urls": ["a"], "audio_urls": ["c"]}));
        assert!(b("kling/v4.5-preview/draft-to-video", json!({"draft_id": "1"})).is_err());
        let i = json!({"id": "seedream-5.5", "modality": "image", "params_schema": {"resolution": ["2k"]}}); let r = body(&i, "x", &json!({"prompt": "p", "image_size": {"width": 1344, "height": 768}, "resolution": "1K", "num_images": 3, "image_urls": ["a"]})).unwrap(); assert_eq!((r.0, r.2, r.1), ("/v1/images/edits", 3, json!({"model": "seedream-5.5", "prompt": "p", "aspect_ratio": "16:9", "image_urls": ["a"]})));
    }
}
