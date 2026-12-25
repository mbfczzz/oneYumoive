//! 做片子时的帮手：试听音色、生成音效和配乐、认人脸、找重复动作、分享成片、管理画风。
use crate::app::*;
use crate::doc::*;
use crate::{bridge, lexicon, media, relay};
use anyhow::{Context, Result};
use axum::body::Body;
use axum::extract::{Json, Path as P, Request, State};
use axum::response::{IntoResponse, Response};
use rusqlite::{OptionalExtension, params};
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use tokio::process::Command;
use tower::ServiceExt;

fn st<'a>(v: &'a Value, k: &str) -> &'a str { v[k].as_str().unwrap_or("").trim() }
fn oops(e: impl std::fmt::Display) -> E { err(422, "voice", format!("没有成功。{e}"), json!({})) }

// ---------------------------------------------------------------- 声音
/// 交一单声音任务，等它做完，存成文件
pub async fn sound_file(a: &App, path: &str, body: &Value, dir: &Path, name: &str) -> Result<(PathBuf, Value), String> {
    let id = relay::submit(a, path, body, &if name.starts_with("ast_") { name.to_string() } else { token(16) }).await?; let t0 = now();
    let url = loop { match relay::check(a, &id).await { relay::Task::Done { urls, .. } => break urls[0].clone(), relay::Task::Bad(e) => return Err(e), _ if now() - t0 > 300_000 => return Err(format!("中转站超过 5 分钟还没做完，任务号 {id}。")), _ => tokio::time::sleep(std::time::Duration::from_secs(2)).await } };
    let f = relay::fetch(a, &url, dir, name, "audio").await.map_err(|e| format!("{e}任务号 {id}。"))?;
    match media::probe(&f).await { Ok(i) if i["audio"] == true => Ok((f, i)), _ => { let _ = std::fs::remove_file(&f); Err("中转站给的不是声音文件。".into()) } }
}
/// 每个音色只试读一次，之后所有人都听存下来的那一段
pub async fn sample(_: User, State(a): State<S>, Json(b): Json<Value>) -> R {
    let (m, all) = relay::voices(&a).await; let v = st(&b, "voice").to_string(); if m.is_empty() { return Err(err(422, "voice", "还没有选用配音模型。", json!({}))) } if !all.contains(&v) { return Err(bad("没有这个音色。")) }
    let key = hash(&format!("{m}|{v}"))[..20].to_string(); let dir = a.dir.join("voices"); std::fs::create_dir_all(&dir)?;
    if !dir.read_dir()?.flatten().any(|f| f.file_name().to_string_lossy().starts_with(&key)) { let mut q = json!({"model": m, "input": "你好，这是我的声音。雨停了，我们走吧。"}); if v != "默认音色" { q["voice"] = json!(v) } sound_file(&a, "/v1/audio/speech", &q, &dir, &key).await.map_err(oops)?; }
    Ok(Json(json!({"url": format!("/api/voices/sample/{key}")})))
}
pub async fn sample_file(_: User, State(a): State<S>, P(k): P<String>, r: Request) -> R<Response> { if k.len() != 20 || !k.bytes().all(|b| b.is_ascii_hexdigit()) { return Err(gone()) } let f = a.dir.join("voices").read_dir().map_err(|_| gone())?.flatten().find(|f| f.file_name().to_string_lossy().starts_with(&k)).ok_or_else(gone)?.path(); Ok(tower_http::services::ServeFile::new(f).oneshot(r).await.into_response()) }
/// 已经扣了点或交给了中转站的事要做到底：人关掉网页、按了停止，也照常存下或退点
pub async fn through(f: impl std::future::Future<Output = R> + Send + 'static) -> R { match tokio::spawn(f).await { Ok(r) => r, Err(e) => Err(anyhow::anyhow!("{e}").into()) } }
/// 生成一段音效或配乐，1 点；没做成就退回
pub async fn sound(u: User, a: State<S>, id: P<String>, b: Json<Value>) -> R { through(sound_all(u, a, id, b)).await }
async fn sound_all(u: User, State(a): State<S>, P(id): P<String>, Json(b): Json<Value>) -> R {
    let p = a.project(&u, &id)?; let (kind, text) = (st(&b, "kind"), st(&b, "text")); if b["confirmed"] != true { return Err(err(422, "confirm", "请先确认费用。", json!({}))) } if text.is_empty() || text.chars().count() > 400 { return Err(bad("写一句想要什么声音，400 字以内。")) }
    let m = relay::studio_audio(&a).await.ok_or_else(|| err(422, "audio", bridge::NO_AUDIO, json!({})))?; let music = kind == "music"; let secs = b["seconds"].as_i64().unwrap_or(if music { 60 } else { 5 }).clamp(1, 360);
    let q = bridge::audio(&m, &json!({"prompt": if music { format!("纯音乐配乐，没有人声和歌词。{text}。整段约 {secs} 秒，情绪连贯，结尾自然收住。") } else { format!("只有音效，没有音乐，没有人说话：{text}。约 {secs} 秒。") }, "max_duration_seconds": secs})); let key = token(8);
    { let mut db = a.db(); let tx = db.transaction()?; if tx.execute("UPDATE users SET points=points-1 WHERE id=? AND points>=1", [&u.id])? == 0 { return Err(err(402, "points", "点数不够：需要 1 点。", json!({}))) } tx.execute("INSERT INTO ledger(user,delta,reason,ref,at) VALUES(?,-1,?,?,?)", params![u.id, format!("{} · {}", p.doc.title, if music { "生成配乐" } else { "生成音效" }), format!("snd-{key}"), now()])?; tx.commit()?; }
    let aid = format!("ast_{}", token(10));
    crate::admin::began(&a, crate::admin::Call { id: &aid, user: &u.id, project: &id, kind: if music { "music" } else { "fx" }, model: &m, title: text, points: 1 });
    let r = sound_file(&a, "/v1/audio/generations", &q, &a.dir.join("assets"), &aid).await; crate::admin::ended(&a, &aid, r.as_ref().map(|_| ()).map_err(|e| e.as_str()));
    match r {
        Ok((f, i)) => { let ext = f.extension().and_then(|e| e.to_str()).unwrap_or("mp3").to_string(); media::add_asset(&a, &u.id, &id, "audio", &format!("{} {}", if music { "配乐" } else { "音效" }, text.chars().take(14).collect::<String>()), &ext, f.metadata()?.len(), &i, &aid)?; Ok(Json(json!({"id": aid, "meta": i}))) }
        Err(e) => { let mut db = a.db(); let tx = db.transaction()?; if tx.execute("INSERT OR IGNORE INTO ledger(user,delta,reason,ref,at) VALUES(?,1,'没有做成退回',?,?)", params![u.id, format!("refund-snd-{key}"), now()])? == 1 { tx.execute("UPDATE users SET points=points+1 WHERE id=?", [&u.id])?; } tx.commit()?; Err(oops(format!("{e}点数已退回。"))) }
    }
}
pub async fn audio_ready(_: User, State(a): State<S>) -> R { Ok(Json(json!({"ready": relay::studio_audio(&a).await.is_some()}))) }

// ---------------------------------------------------------------- 画面分析（都在本机 CPU 上，几十毫秒一张）
/// 取一帧灰度图。at 是秒；图片传 None
async fn gray(f: &Path, at: Option<f64>, w: i64, h: i64, frames: i64, fps: i64) -> Result<Vec<u8>> {
    let mut c = Command::new("ffmpeg"); c.args(["-v", "error", "-nostdin", "-threads", "2"]); if let Some(t) = at { c.args(["-ss", &format!("{:.3}", t.max(0.0))]); } c.arg("-i").arg(f); let rate = if frames > 1 { format!("fps={fps},") } else { String::new() };
    let o = tokio::time::timeout(std::time::Duration::from_secs(40), c.args(["-an", "-vf", &format!("{rate}scale={w}:{h}:flags=area,format=gray"), "-frames:v", &frames.to_string(), "-f", "rawvideo", "-"]).kill_on_drop(true).output()).await.context("处理超时")??; Ok(o.stdout)
}
/// 画面里的人脸：左上角和宽高，都是占画面的比例
pub async fn faces(f: &Path, at: Option<f64>) -> Result<Vec<[f64; 4]>> {
    let m = media::probe(f).await?; let (w, h) = (m["w"].as_i64().unwrap_or(0), m["h"].as_i64().unwrap_or(0)); if w < 40 || h < 40 { return Ok(vec![]) }
    let k = (720.0 / w.max(h) as f64).min(1.0); let (sw, sh) = ((w as f64 * k) as i64, (h as f64 * k) as i64); let px = gray(f, at, sw, sh, 1, 1).await?; if px.len() < (sw * sh) as usize { return Ok(vec![]) }
    tokio::task::spawn_blocking(move || detect(&px, sw as u32, sh as u32)).await?
}
/// 在灰度像素里找人脸
fn detect(px: &[u8], w: u32, h: u32) -> Result<Vec<[f64; 4]>> {
    let model = rustface::read_model(std::io::Cursor::new(&include_bytes!("../data/face.bin")[..]))?; let mut d = rustface::create_detector_with_model(model); d.set_min_face_size(24); d.set_score_thresh(3.0); d.set_pyramid_scale_factor(0.8); d.set_slide_window_step(4, 4);
    let (fw, fh) = (w as f64, h as f64); Ok(d.detect(&rustface::ImageData::new(px, w, h)).iter().map(|x| { let b = x.bbox(); [b.x() as f64 / fw, b.y() as f64 / fh, b.width() as f64 / fw, b.height() as f64 / fh] }).collect())
}
/// 当长相参考的照片：有没有脸、脸够不够大
pub async fn face_note(f: &Path, m: &Value) -> Option<String> {
    let l = faces(f, None).await.ok()?; let w = m["w"].as_f64().unwrap_or(0.0); let big = l.iter().map(|x| x[2] * w).fold(0.0, f64::max);
    if l.is_empty() { Some("没有认出清楚的正脸。侧脸、遮挡或画出来的人像可能认不出，建议换一张正面、光线均匀的照片。".into()) } else if big < 160.0 { Some(format!("照片里的脸只有大约 {} 像素宽，细节可能不够。建议换一张脸更大的，或重新框选得近一些。", big.round())) } else if l.len() > 1 { Some(format!("认出了 {} 张脸。只留要用的那个人会更准，可以重新框选。", l.len())) } else { None }
}
/// 字幕会不会压住脸：逐句取那一刻的画面看
pub async fn cover(u: User, State(a): State<S>, P(id): P<String>) -> R {
    let d = a.project(&u, &id)?.doc; let (at, _) = media::layout(&d); let (w, h) = media::size(&d.aspect, "720p"); let fs = h.min(w) as f64 / 16.0 / h as f64; let mv = if d.audio.sub_pos != "top" && d.aspect == "9:16" { 1.0 / 6.0 } else { 1.0 / 14.0 }; let mut out = vec![];
    for s in media::subs(&d).iter().take(80) {
        let t = (s.start_ms + s.end_ms) / 2; let hit = d.timeline.iter().zip(&at).find(|(c, x)| t >= **x && t < **x + c.out_ms - c.in_ms && !c.asset.is_empty());
        let (f, sec) = match hit { Some((c, x)) => (media::file_of(&a, &c.asset), Some((c.in_ms + t - x) as f64 / 1000.0)), None => (d.shots.iter().find(|x| x.start_ms <= t && t < x.end_ms).and_then(|x| media::file_of(&a, &x.still)), None) }; let Some(f) = f else { continue };
        let Ok(l) = faces(&f, sec).await else { continue }; let rows = (s.text.chars().count() as f64 / (w as f64 * 5.0 / 6.0 / (fs * h as f64))).ceil().max(1.0); let tall = rows * fs * 1.2; let band = |top: bool| if top { (1.0 / 14.0, 1.0 / 14.0 + tall) } else { (1.0 - mv - tall, 1.0 - mv) };
        let covers = |b: (f64, f64)| l.iter().any(|x| (b.1.min(x[1] + x[3]) - b.0.max(x[1])).max(0.0) > x[3] * 0.2); let top = d.audio.sub_pos == "top"; if covers(band(top)) { out.push(json!({"line_id": s.line_id, "text": s.text, "other_ok": !covers(band(!top))})) }
    }
    Ok(Json(json!(out)))
}
/// 相邻两段首尾重复了同一小段动作：下一段开头剪掉多少
pub async fn joins(u: User, State(a): State<S>, P(id): P<String>) -> R {
    const W: usize = 48; const H: usize = 27; const N: usize = 12; const FPS: i64 = 10; let d = a.project(&u, &id)?.doc; let mut out = vec![];
    let diff = |a: &[u8], b: &[u8]| a.iter().zip(b).map(|(x, y)| x.abs_diff(*y) as f64).sum::<f64>() / (W * H) as f64;
    for i in 1..d.timeline.len() {
        let (p, c) = (&d.timeline[i - 1], &d.timeline[i]); if c.transition == "dissolve" { continue } let (Some(x), Some(y)) = (media::file_of(&a, &p.asset), media::file_of(&a, &c.asset)) else { continue }; let span = N as i64 * 1000 / FPS; if p.out_ms - p.in_ms < span || c.out_ms - c.in_ms < span + 1000 { continue }
        let (Ok(x), Ok(y)) = tokio::join!(gray(&x, Some((p.out_ms - span) as f64 / 1000.0), W as i64, H as i64, N as i64, FPS), gray(&y, Some(c.in_ms as f64 / 1000.0), W as i64, H as i64, N as i64, FPS)) else { continue };
        let (x, y): (Vec<&[u8]>, Vec<&[u8]>) = (x.chunks_exact(W * H).collect(), y.chunks_exact(W * H).collect()); if x.len() < 4 || y.len() < 4 { continue }
        // 画面本身在动，才谈得上动作重复；静止画面不剪。下一段正好接着上一段往下演的，是连续画面，也不剪
        for k in (3..=x.len().min(y.len())).rev() { let tail = &x[x.len() - k..]; let same = tail.iter().zip(&y[..k]).map(|(a, b)| diff(a, b)).fold(0.0, f64::max); let moves = tail.windows(2).map(|w| diff(w[0], w[1])).sum::<f64>() / (k - 1) as f64; if same < 5.0 && moves > 0.8 && same < moves * 2.5 && diff(x[x.len() - 1], y[0]) > same * 1.5 + 0.5 { out.push(json!({"clip": c.id, "n": i + 1, "title": c.title, "trim_ms": k as i64 * 1000 / FPS})); break } }
    }
    Ok(Json(json!(out)))
}

// ---------------------------------------------------------------- 分享成片
pub async fn share(u: User, State(a): State<S>, P(id): P<String>) -> R {
    let f: String = a.db().query_row("SELECT files FROM exports WHERE id=? AND user=? AND status='done'", [&id, &u.id], |r| r.get(0)).optional()?.ok_or_else(gone)?; if !serde_json::from_str::<Value>(&f)?.as_array().is_some_and(|l| l.iter().any(|x| x["kind"] == "video")) { return Err(bad("这次导出没有成片，不能分享。")) }
    let db = a.db(); let t = match db.query_row("SELECT token FROM shares WHERE export=?", [&id], |r| r.get::<_, String>(0)).optional()? { Some(t) => t, None => { let t = token(12); db.execute("INSERT INTO shares VALUES(?,?,?,?)", params![t, id, u.id, now()])?; t } }; Ok(Json(json!({"token": t, "path": format!("/s/{t}")})))
}
pub async fn unshare(u: User, State(a): State<S>, P(id): P<String>) -> R { a.db().execute("DELETE FROM shares WHERE export=? AND user=?", [&id, &u.id])?; Ok(Json(json!({"ok": true}))) }
fn shared(a: &App, t: &str) -> Option<(PathBuf, String, i64, i64)> { let (id, f, spec): (String, String, String) = a.db().query_row("SELECT e.id,e.files,e.spec FROM shares s JOIN exports e ON e.id=s.export JOIN users u ON u.id=s.user WHERE s.token=? AND u.off=0", [t], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).optional().ok()??; let f: Value = serde_json::from_str(&f).ok()?; let x = f.as_array()?.iter().find(|x| x["kind"] == "video")?.clone(); let p = a.dir.join("exports").join(&id).join(x["file"].as_str()?); let title = serde_json::from_str::<Value>(&spec).ok()?["doc"]["title"].as_str()?.to_string(); p.is_file().then_some((p, title, x["w"].as_i64().unwrap_or(16), x["h"].as_i64().unwrap_or(9))) }
/// 不用登录就能看的一页：只有片名和成片
pub async fn watch(State(a): State<S>, P(t): P<String>) -> Response {
    let esc = |x: &str| x.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;");
    // 和站内的“银幕”同一套：画面的光洒到四周，脚下一层虚化的倒影（两块小画布由 /js/watch.js 画）
    let css = "html{-webkit-font-smoothing:antialiased}body{margin:0;min-height:100dvh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:26px;background:#0a0a0a url(/grain.png);color:#fff;font:15px/1.6 'Noto Sans SC','PingFang SC','Microsoft YaHei','Noto Sans CJK SC',system-ui,sans-serif;padding:32px 24px;box-sizing:border-box;overflow-x:hidden}.screen{position:relative;isolation:isolate;width:min(1200px,100%,calc(70dvh*var(--ar)))}.media{border-radius:16px;overflow:hidden;background:#000;box-shadow:0 0 0 1px #ffffff14,0 50px 90px -50px #000;transform:perspective(1800px) rotateX(calc(var(--vy,0)*-.7deg)) rotateY(calc(var(--vx,0)*1deg))}video{display:block;width:100%;aspect-ratio:var(--ar)}.glow{position:absolute;left:50%;top:48%;width:27%;height:28%;z-index:-1;transform:translate(-50%,-50%) scale(4.2);filter:blur(13px) saturate(1.2);opacity:0;transition:opacity 1.4s;pointer-events:none}.glow[data-on]{opacity:.36}.floor{display:block;width:100%;height:clamp(44px,9vh,92px);margin:5px 0 -30px;object-fit:cover;object-position:50% 100%;transform:scaleY(-1);filter:blur(5px);border-radius:12px;opacity:0;transition:opacity 1.4s;pointer-events:none;-webkit-mask-image:linear-gradient(to top,#000,#0000 82%);mask-image:linear-gradient(to top,#000,#0000 82%)}.floor[data-on]{opacity:.3}h1{font-size:clamp(20px,2.6vw,24px);font-weight:500;margin:0;letter-spacing:-.02em;text-align:center;position:relative;text-wrap:balance}p{margin:0;color:#8f8f8f;font-size:13px}a{color:#cfcfcf;text-decoration-color:#ffffff59;text-underline-offset:4px}a:hover{color:#fff}@media(max-width:860px){.glow{display:none}}@media(prefers-reduced-motion:reduce){.media{transform:none}}";
    let page = |code: u16, title: &str, body: String| (axum::http::StatusCode::from_u16(code).unwrap(), [("content-type", "text/html; charset=utf-8"), ("cache-control", "no-store"), ("x-robots-tag", "noindex")], format!("<!doctype html><html lang=\"zh-CN\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><meta name=\"robots\" content=\"noindex\"><meta name=\"theme-color\" content=\"#0a0a0a\"><link rel=\"icon\" href=\"/icon.svg\"><title>{}</title><style>{css}</style><body>{body}", esc(title))).into_response();
    match shared(&a, &t) { Some((_, n, w, h)) => page(200, &n, format!("<div class=\"screen\" data-depth style=\"--ar:{:.4}\"><canvas class=\"glow\" aria-hidden=\"true\"></canvas><div class=\"media\"><video src=\"/s/{t}/film.mp4#t=0.1\" controls playsinline preload=\"metadata\" aria-label=\"{}\"></video></div><canvas class=\"floor\" aria-hidden=\"true\"></canvas></div><h1>{}</h1><p>用 <a href=\"/\">一语成影</a> 制作</p><script type=\"module\" src=\"/js/watch.js\"></script>", w.max(1) as f64 / h.max(1) as f64, esc(&n), esc(&n))), None => page(404, "看不到这部片了", "<h1>看不到这部片了</h1><p>分享的人可能已经关闭了链接。</p>".into()) }
}
pub async fn watch_file(State(a): State<S>, P(t): P<String>, r: Request) -> R<Response> { let f = shared(&a, &t).ok_or_else(gone)?; Ok(tower_http::services::ServeFile::new(f.0).oneshot(r).await.into_response()) }

// ---------------------------------------------------------------- 画风管理
pub async fn set_style(Admin(_): Admin, State(a): State<S>, Json(b): Json<Value>) -> R {
    let (name, words) = (st(&b, "name"), st(&b, "words")); if name.is_empty() || words.is_empty() { return Err(bad("名称和画面描述都要填。")) } if name.chars().count() > 12 || words.chars().count() > 120 { return Err(bad("名称最多 12 字，描述最多 120 字。")) }
    let ms: Vec<&str> = b["mediums"].as_array().into_iter().flatten().filter_map(|x| x.as_str()).filter(|x| !lexicon::item("mediums", x).is_null()).collect(); if ms.is_empty() { return Err(bad("至少选一种适用的呈现方式。")) }
    let old = lexicon::item("styles", st(&b, "id")); let id = if old.is_null() { format!("u{}", token(4)) } else { st(&b, "id").to_string() }; if lexicon::styles().iter().any(|x| x["id"] != id.as_str() && x["name"] == name) { return Err(bad("已经有同名的画风。")) }
    let mut v = if old.is_null() { json!({"custom": true, "img": "still-2"}) } else { old.clone() }; v["id"] = json!(id); v["name"] = json!(name); v["words"] = json!(words); v["mediums"] = json!(ms); v["off"] = json!(b["off"] == true); v["tag"] = json!(if ms.len() > 2 { "多种形式".into() } else { ms.iter().map(|m| lexicon::name_of("mediums", m).replace(" 动画", "").replace("手绘动态分镜", "分镜").replace("定格动画", "定格")).collect::<Vec<_>>().join(" / ") }); if v["short"].is_string() { v["short"] = json!(name) }
    if let Some(i) = b["img"].as_str().filter(|i| i.starts_with("/api/styles/") || (!i.is_empty() && i.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-'))) { v["img"] = json!(i) }
    lexicon::put_style(v.clone()); a.set_kv("styles", &json!(lexicon::changed_styles()))?; Ok(Json(v))
}
pub async fn style_image(Admin(_): Admin, State(a): State<S>, P(id): P<String>, body: Body) -> R {
    if lexicon::item("styles", &id).is_null() { return Err(gone()) } let dir = a.dir.join("styles"); std::fs::create_dir_all(&dir)?; let tmp = dir.join(format!("{}.up", token(6))); crate::engine::save_body(body, &tmp, 30 << 20).await?; let out = dir.join(format!("{id}.jpg"));
    let r = match media::probe(&tmp).await { Ok(m) if m["video"] == true && m["ms"] == 0 => media::ffmpeg(vec!["-i".into(), tmp.to_string_lossy().into(), "-vf".into(), "scale='min(1600,iw)':-2".into(), "-frames:v".into(), "1".into(), "-q:v".into(), "3".into(), out.to_string_lossy().into()], 60).await, _ => Err(anyhow::anyhow!("请上传一张图片。")) }; let _ = std::fs::remove_file(&tmp); r.map_err(|e| bad(e.to_string()))?;
    let mut v = lexicon::item("styles", &id).clone(); v["img"] = json!(format!("/api/styles/{id}/image?v={}", now())); lexicon::put_style(v.clone()); a.set_kv("styles", &json!(lexicon::changed_styles()))?; Ok(Json(v))
}
pub async fn style_file(_: User, State(a): State<S>, P(id): P<String>, r: Request) -> R<Response> { if lexicon::item("styles", &id).is_null() { return Err(gone()) } let f = a.dir.join("styles").join(format!("{id}.jpg")); if !f.is_file() { return Err(gone()) } let mut o = tower_http::services::ServeFile::new(f).oneshot(r).await.into_response(); o.headers_mut().insert("cache-control", "private, max-age=86400".parse().unwrap()); Ok(o) }

/// 配音时的表演提示：这一刻这个人物被安排了什么情绪和嗓音
pub fn acting(d: &Doc, l: &Line) -> String {
    let Some(s) = d.shots.iter().find(|s| s.start_ms <= l.start_ms && l.start_ms < s.end_ms) else { return String::new() }; let Some(a) = s.acting.iter().find(|a| a.actor_id == l.actor_id) else { return String::new() };
    let mut v: Vec<String> = a.picks.iter().filter(|p| p.id.starts_with("voice.") || p.id.starts_with("emotion.")).map(|p| format!("{}（{}）", p.name, p.text)).collect(); if !a.note.trim().is_empty() { v.push(a.note.trim().into()) } if !v.is_empty() && !a.strength.is_empty() { v.push(format!("幅度{}", a.strength)) } v.join("，")
}

#[cfg(test)]
mod tests {
    use super::*;
    /// 用解好码的灰度图测，构建机上没有 ffmpeg 也能跑。图来自 web/img 的 actor-linchuan 和 scene-station，宽 360
    #[test]
    fn finds_faces_in_portraits_only() {
        let n = |px: &[u8]| detect(px, 360, (px.len() / 360) as u32).unwrap().len();
        assert_eq!(n(include_bytes!("../testdata/portrait-360.gray")), 1); assert_eq!(n(include_bytes!("../testdata/station-360.gray")), 0);
    }
    #[test]
    fn voice_directions_reach_the_dubbing() {
        let mut d = Doc::blank(); d.shots = vec![Shot { id: "a".into(), end_ms: 5000, acting: vec![ActorPick { actor_id: "C01".into(), picks: vec![lexicon::all().into_iter().find(|t| t.group == "voice").map(|t| Pick { id: t.id, name: t.name, text: t.text, ..Default::default() }).unwrap()], ..Default::default() }], ..Default::default() }];
        assert!(!acting(&d, &Line { actor_id: "C01".into(), start_ms: 1000, ..Default::default() }).is_empty()); assert!(acting(&d, &Line { actor_id: "C02".into(), ..Default::default() }).is_empty());
    }
}
