//! 做片子时的帮手：试听音色、生成音效和配乐、认人脸、找重复动作、分享成片、管理画风。
use crate::app::*;
use crate::staff::Desk;
use crate::doc::*;
use crate::{bridge, lexicon, media, relay, speech};
use anyhow::{Context, Result};
use axum::body::Body;
use axum::extract::{Json, Path as P, Request, State};
use axum::response::{IntoResponse, Response};
use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use std::time::Duration;
use tokio::process::Command;
use tower::ServiceExt;

fn st<'a>(v: &'a Value, k: &str) -> &'a str { v[k].as_str().unwrap_or("").trim() }

// ---------------------------------------------------------------- 声音
/// 一段声音做好了给谁、放到哪里。和请求一起存底（relay 的 sent.want）：服务重启以后，照着它接着收。
/// what：要的是什么，同样的东西这个值一样；seat：占着哪个座位；kind：voice 台词、music 配乐、fx 音效、sample 音色样音；line、key：哪一句台词、配的是哪一版原句；had：下单时这一句用着的声音；voice：样音存成什么名字
#[derive(Clone, Default, Serialize, Deserialize)] #[serde(default)]
pub struct Want { pub what: String, pub seat: String, pub kind: String, pub user: String, pub project: String, pub name: String, pub line: String, pub key: String, pub had: String, pub voice: String }
/// 座位：同样的一段声音正在做，就不再做一份。网断了的时候这边还在做，他以为没成又点一次，会花两份钱
pub struct Once(String);
static MAKING: std::sync::Mutex<std::collections::BTreeSet<String>> = std::sync::Mutex::new(std::collections::BTreeSet::new());
impl Once { pub fn new(k: &str) -> Option<Self> { MAKING.lock().unwrap_or_else(|e| e.into_inner()).insert(k.into()).then(|| Once(k.into())) } }
impl Drop for Once { fn drop(&mut self) { MAKING.lock().unwrap_or_else(|e| e.into_inner()).remove(&self.0); } }
/// 上一次要的同一样东西，说不准扣没扣积分：先不做，也没有扣积分。人到模型服务核对过了还是要做，带着 again 再来
pub fn unsure(what: &str, e: &str) -> E { err(409, "unsure", format!("{what}上一次说不准扣没扣积分，这次先没有做，也没有扣积分。{e}"), json!({})) }
/// 等了一刻钟还没做完，后面接着做。做好以后去哪里，各不一样：台词自己挂到那一句上，配乐和音效只放进素材
fn later(kind: &str) -> E { err(409, "busy", match kind { "voice" => "这一句做得比平时久，还在做。做好了会自己放进那一句，不用再点。", "sample" => "这一段样音做得比平时久，还在做。过一会儿再来听。", _ => "这一段做得比平时久，还在做。做好了会出现在本片素材里，到时候点“从素材里选”，不用再点生成。" }, json!({})) }
/// 一定要写进数据库的：写不进去（磁盘满了）就隔几秒再写，最多试一个小时
async fn insist<T>(f: impl Fn() -> R<T>) -> R<T> { let mut n = 0; loop { match f() { Err(_) if n < 720 => n += 1, r => return r } tokio::time::sleep(Duration::from_secs(5)).await } }
/// 等一单声音做完，取回来查过。o 是空的：上次停机前交出去的，等它把下文问回来
async fn collect(a: &App, id: &str, o: Option<Result<relay::Order, String>>, w: &Want) -> Result<media::Made, String> {
    let nap = |ms: i64| tokio::time::sleep(Duration::from_millis(ms as u64));
    let task = match o { Some(o) => relay::place(a, o?).await?, None => loop { match relay::answer(a, id) { Some(Some(r)) => break r?, Some(None) => nap(3000).await, None => return Err(relay::UNSURE.into()) } } };
    let since = relay::wanted(a, id).map_or_else(now, |x| x.0); let (mut tries, t0) = (relay::Tries::default(), now()); let dir = a.dir.join(if w.kind == "sample" { "tmp" } else { "assets" });
    loop {
        let t = relay::check(a, &task).await; let mut bad = false;
        match &t {
            relay::Task::Bad(e) => return Err(e.clone()), relay::Task::Wait | relay::Task::Away => {}
            relay::Task::Done { urls, .. } => if let Ok(file) = relay::fetch(a, &urls[0], &dir, id, "audio").await { match media::examine(&file, |i| i["audio"] == true).await { Ok(info) => return Ok(media::Made { id: id.into(), file, info }), Err((_, b)) => bad = b } }
        }
        if let Some(e) = tries.look(&t, bad, since, &task) { return Err(e) }
        nap(if matches!(t, relay::Task::Done { .. }) { tries.pause() } else if now() - t0 < 60_000 { 2000 } else { 6000 }).await;
    }
}
/// 入库、挂到那一句上、记录写成“完成”，一次写完：要么都成，要么都没有
fn keep(a: &App, id: &str, w: &Want, m: &media::Made) -> R<()> {
    if w.kind == "sample" { let dir = a.dir.join("voices"); std::fs::create_dir_all(&dir)?; std::fs::rename(&m.file, dir.join(format!("{}.{}", w.voice, m.file.extension().and_then(|e| e.to_str()).unwrap_or("mp3"))))?; crate::admin::ended(a, id, Ok(())); return Ok(()) }
    let mut db = a.db(); let tx = db.transaction()?; let there = tx.query_row("SELECT 1 FROM projects WHERE id=?", [&w.project], |_| Ok(())).optional()?.is_some();
    if there { m.keep(&tx, &w.user, &w.project, "audio", &w.name)?; /* 记下是配的哪一版原句：以后从素材里选回来，才不会当成自己录的 */ if !w.line.is_empty() { tx.execute("UPDATE assets SET meta=json_set(meta,'$.dub',?) WHERE id=?", [&w.key, &m.id])?; } if !w.line.is_empty() && let Some(mut p) = film_in(&tx, &w.user, &w.project, true)? && attach(&mut p.doc, w, m) { save_in(&tx, &mut p)? } }
    crate::admin::done_in(&tx, id)?; tx.commit()?; if !there { m.drop_file() } Ok(())
}
/// 挂到那一句台词上。做的这会儿原句改过、又已经配上了新的，或者他自己录了原声，就不去盖掉它
fn attach(d: &mut Doc, w: &Want, m: &media::Made) -> bool {
    let Some(i) = d.lines.iter().position(|l| l.id == w.line) else { return false }; let fresh = speech::audio_key(d, &d.lines[i]); let l = &mut d.lines[i]; if fresh != w.key && !l.audio.is_empty() && l.audio_for == fresh || l.original_voice && l.audio != w.had { return false }
    l.audio = m.id.clone(); l.audio_ms = m.info["ms"].as_i64().unwrap_or(0); l.audio_for = w.key.clone(); l.original_voice = false; l.heard = false; true
}
/// 把一单声音做到底：交出去、等做完、取回来、入库、记账。没做成就退积分。做完之前一直占着座位；人关掉网页、等得不耐烦了，它也接着做
async fn carry(a: S, id: String, o: Option<Result<relay::Order, String>>, w: Want, _seat: Option<Once>) -> Result<Value, String> {
    let r = match collect(&a, &id, o, &w).await { Ok(m) => match insist(|| keep(&a, &id, &w, &m)).await { Ok(()) => return Ok(m.info), Err(_) => { m.drop_file(); Err(relay::lost("声音做好了，但服务器存不下来，磁盘可能满了。", &relay::answer(&a, &id).flatten().and_then(Result::ok).unwrap_or_default())) } }, Err(e) => Err(e) };
    if let Err(e) = &r { relay::doubtful(&a, &id, e); let _ = insist(|| give_back(&a, &w.user, &bill(&w.kind, &id))).await; crate::admin::ended(&a, &id, Err(e)) } r
}
/// 上次停机时还没做完的这一单：接着等。座位现在就占上。None：没有交出去过，或者不知道该给谁
pub fn resume(a: &S, id: &str) -> Option<impl Future<Output = ()> + Send + 'static + use<>> {
    let w: Want = serde_json::from_str(&relay::wanted(a, id)?.1).ok()?; if w.kind.is_empty() { return None } let (seat, a, id) = (Once::new(&w.seat), a.clone(), id.to_string()); Some(async move { let _ = carry(a, id, None, w, seat).await; })
}
/// 交一单声音，等它做完。最多让人等一刻钟，还没做完的在后面接着做
pub async fn order(a: &S, id: &str, (path, body): (&str, &Value), w: Want, seat: Once) -> R<Value> {
    let (lead, tail) = match &w.kind[..] { "voice" => ("配音没有成功。", "积分已退回。"), "sample" => ("音色样音没有做成。", ""), _ => ("没有成功。", "积分已退回。") };
    let kind = w.kind.clone(); let o = relay::book_for(a, path, body, id, &json!(w).to_string()); let go = tokio::spawn(carry(a.clone(), id.into(), Some(o), w, Some(seat)));
    match tokio::time::timeout(Duration::from_secs(900), go).await { Ok(r) => r?.map_err(|e| err(422, if relay::in_doubt(&e) { "unsure" } else { "voice" }, format!("{lead}{e}{tail}"), json!({}))), Err(_) => Err(later(&kind)) }
}
/// 念这段话按多长计价：只看文字本身。录过的原声多长、用户自己调的语速都不算数，不然能把价改低。汉字、假名、韩文一秒 3.5 个，字母数字一秒 12 个，另加 1 秒
pub fn spoken_ms(text: &str) -> i64 { let w: f64 = text.chars().filter(|c| c.is_alphanumeric()).map(|c| if c.is_ascii() || c < '\u{1100}' { 1.0 / 12.0 } else { 1.0 / 3.5 }).sum(); ((w - 1e-6).ceil() as i64 + 1).min(356) * 1000 }
/// 念一句话的请求。Seed Audio 自带的音色靠描述，或照着样音念；别的模型和自己填的音色编号走标准的配音接口（Seed Audio 在那里不收说话方式）
pub fn say(m: &str, voice: &str, text: &str, how: &str, like: Option<&str>) -> (&'static str, Value) {
    if let Some(desc) = relay::described(m, voice) {
        let how = if how.is_empty() { String::new() } else { format!("说话方式：{how}。") }; let who = if like.is_some() { "用 @audio_file_1 的音色说出下面这句台词。".into() } else { format!("一个人的说话声。声音特点：{desc}。") };
        return ("/v1/audio/generations", bridge::audio(m, &json!({"prompt": format!("{who}{how}只要这一个人的干净人声，不要音乐、音效和旁白，不要增减字词。台词：“{text}”"), "max_duration_seconds": (spoken_ms(text) / 1000 + 4).min(360), "audio_urls": like.map(|u| vec![u]).unwrap_or_default()})));
    }
    let mut q = json!({"model": m, "input": text}); if voice != "默认音色" { q["voice"] = json!(voice) } if !how.is_empty() && !relay::seed_audio(m) { q["instructions"] = json!(how) } ("/v1/audio/speech", q)
}
fn voice_key(m: &str, v: &str) -> String { hash(&format!("{m}|{v}"))[..20].into() }
/// 已经做过的样音
pub fn voice_kept(a: &App, m: &str, v: &str) -> Option<PathBuf> { let k = voice_key(m, v); a.dir.join("voices").read_dir().ok()?.flatten().find(|f| f.path().file_stem().is_some_and(|n| n.to_string_lossy() == k)).map(|f| f.path()) }
/// 一个音色的样音。只做一次，之后所有人都用存下来的那一段
pub async fn voice_file(a: &S, user: &str, m: &str, v: &str, again: bool) -> R<PathBuf> {
    // 同一个音色同时只做一段，晚来的等着用那一段；不同的音色各做各的，不用排队
    let (k, t0) = (voice_key(m, v), now()); let what = format!("voice|{k}");
    let seat = loop { if let Some(f) = voice_kept(a, m, v) { return Ok(f) } match Once::new(&what) { Some(s) => break s, None if now() - t0 > 900_000 => return Err(later("sample")), None => tokio::time::sleep(Duration::from_millis(500)).await } }; if let Some(f) = voice_kept(a, m, v) { return Ok(f) }
    if !again && let Some(e) = relay::doubt(a, &what) { return Err(unsure(&format!("“{v}”的样音"), &e)) }
    let (path, q) = say(m, v, "你好，这是我的声音。雨停了，我们走吧。", "", None); let id = format!("smp_{}", token(10)); crate::admin::began(a, crate::admin::Call { id: &id, user, project: "", kind: "voice", model: m, title: &format!("音色样音 {v}"), points: 0 });
    order(a, &id, (path, &q), Want { seat: what.clone(), what, kind: "sample".into(), user: user.into(), voice: k, ..Default::default() }, seat).await?; voice_kept(a, m, v).ok_or_else(|| err(422, "voice", "音色样音没有存下来，请再试一次。", json!({})))
}
pub async fn sample(u: User, a: State<S>, b: Json<Value>) -> R { through(sample_all(u, a, b)).await }
async fn sample_all(u: User, State(a): State<S>, Json(b): Json<Value>) -> R {
    let (m, all) = relay::voices(&a).await; let v = st(&b, "voice").to_string(); if m.is_empty() { return Err(err(422, "voice", "还没有选用配音模型。", json!({}))) } if !all.contains(&v) { return Err(bad("没有这个音色。")) }
    let f = voice_file(&a, &u.id, &m, &v, b["again"] == true).await?; Ok(Json(json!({"url": format!("/api/voices/sample/{}", f.file_stem().and_then(|n| n.to_str()).unwrap_or(""))})))
}
pub async fn sample_file(_: User, State(a): State<S>, P(k): P<String>, r: Request) -> R<Response> { if k.len() != 20 || !k.bytes().all(|b| b.is_ascii_hexdigit()) { return Err(gone()) } let f = a.dir.join("voices").read_dir().map_err(|_| gone())?.flatten().find(|f| f.file_name().to_string_lossy().starts_with(&k)).ok_or_else(gone)?.path(); Ok(tower_http::services::ServeFile::new(f).oneshot(r).await.into_response()) }
/// 已经扣了积分或交给了模型服务的事要做到底：人关掉网页、按了停止，也照常存下或退积分
pub async fn through(f: impl std::future::Future<Output = R> + Send + 'static) -> R { match tokio::spawn(f).await { Ok(r) => r, Err(e) => Err(anyhow::anyhow!("{e}").into()) } }
/// 做一段声音，扣 n 积分
pub fn pay(a: &App, u: &User, n: i64, why: &str, key: &str) -> R<()> {
    let mut db = a.db(); let tx = db.transaction()?; if tx.execute("UPDATE users SET points=points-?1 WHERE id=?2 AND points>=?1", params![n, u.id])? == 0 { return Err(err(402, "points", format!("积分不够：需要 {n} 积分，还有 {} 积分。请先充值。", u.points), json!({}))) }
    tx.execute("INSERT INTO ledger(user,delta,reason,ref,at) VALUES(?,?,?,?,?)", params![u.id, -n, why, key, now()])?; tx.commit()?; Ok(())
}
/// 这一笔在流水里的编号，从生成记录的编号就能推出来：服务重启后才找得到该退哪一笔
pub fn bill(kind: &str, id: &str) -> String { format!("{}-{id}", if kind == "voice" { "dub" } else { "snd" }) }
/// 没做成，扣了多少退回多少。确实扣过才退，同一笔只退一次；返回这次退了没有
pub fn give_back(a: &App, user: &str, key: &str) -> R<bool> { let mut db = a.db(); let tx = db.transaction()?; let new = tx.execute("INSERT OR IGNORE INTO ledger(user,delta,reason,ref,at,born) SELECT user,-delta,'没做成退回：'||reason,?,?,at FROM ledger WHERE ref=? AND user=?", params![format!("refund-{key}"), now(), key, user])? == 1; if new { tx.execute("UPDATE users SET points=points+(SELECT delta FROM ledger WHERE ref=?) WHERE id=?", params![format!("refund-{key}"), user])?; } tx.commit()?; Ok(new) }
/// 生成一段音效或配乐；没做成就退回。again：上次说不准扣没扣积分，人核对过了还是要做
pub async fn sound(u: User, a: State<S>, id: P<String>, b: Json<Value>) -> R { through(sound_all(u, a, id, b)).await }
async fn sound_all(u: User, State(a): State<S>, P(id): P<String>, Json(b): Json<Value>) -> R {
    let p = a.project(&u, &id)?; let (kind, text) = (st(&b, "kind"), st(&b, "text")); if b["confirmed"] != true { return Err(err(422, "confirm", "请先确认费用。", json!({}))) } if text.is_empty() || text.chars().count() > 400 { return Err(bad("写一句想要什么声音，400 字以内。")) }
    let m = relay::studio_audio(&a).await.ok_or_else(|| err(422, "audio", bridge::NO_AUDIO, json!({})))?; let music = kind == "music"; let secs = b["seconds"].as_i64().unwrap_or(if music { 60 } else { 5 }).clamp(1, 360);
    let q = bridge::audio(&m, &json!({"prompt": if music { format!("纯音乐配乐，没有人声和歌词。{text}。整段约 {secs} 秒，情绪连贯，结尾自然收住。") } else { format!("只有音效，没有音乐，没有人说话：{text}。约 {secs} 秒。") }, "max_duration_seconds": secs}));
    let (kind, called) = if music { ("music", "配乐") } else { ("fx", "音效") }; let what = format!("{kind}|{}|{id}|{secs}|{text}", u.id);
    let seat = Once::new(&what).ok_or_else(|| err(409, "busy", format!("同样的{called}正在做，做好了会出现在素材里，请稍等。"), json!({})))?;
    if b["again"] != true && let Some(e) = relay::doubt(&a, &what) { return Err(unsure(&format!("同样的{called}"), &e)) }
    let aid = format!("ast_{}", token(10)); let n = relay::sound_price(&relay::model_of(&a, &m).await, secs * 1000); pay(&a, &u, n, &format!("{} · 生成{called}", p.doc.title), &bill(kind, &aid))?;
    crate::admin::began(&a, crate::admin::Call { id: &aid, user: &u.id, project: &id, kind, model: &m, title: text, points: n });
    let i = order(&a, &aid, ("/v1/audio/generations", &q), Want { seat: what.clone(), what, kind: kind.into(), user: u.id.clone(), project: id, name: format!("{called} {}", text.chars().take(14).collect::<String>()), ..Default::default() }, seat).await?; Ok(Json(json!({"id": aid, "meta": i})))
}
pub async fn audio_ready(_: User, State(a): State<S>) -> R { let m = match relay::studio_audio(&a).await { Some(id) => relay::model_of(&a, &id).await, None => Value::Null }; /* 几秒到几秒各要多少积分：page 上照选的秒数说 */ Ok(Json(json!({"ready": !m.is_null(), "points": if m.is_null() { vec![] } else { (1..=360).map(|s| relay::sound_price(&m, s * 1000)).collect::<Vec<_>>() }}))) }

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
    let css = "html{-webkit-font-smoothing:antialiased}body{margin:0;min-height:100dvh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:26px;background:#0a0a0a url(/grain.png);color:#fff;font:15px/1.6 'Noto Sans SC','PingFang SC','Microsoft YaHei','Noto Sans CJK SC',system-ui,sans-serif;padding:32px 24px;box-sizing:border-box;overflow-x:hidden}.screen{position:relative;isolation:isolate;width:min(1200px,100%,calc(70dvh*var(--ar)))}.media{border-radius:16px;overflow:hidden;background:#000;box-shadow:0 0 0 1px #ffffff14,0 50px 90px -50px #000;transform:perspective(1800px) rotateX(calc(var(--vy,0)*-.7deg)) rotateY(calc(var(--vx,0)*1deg))}video{display:block;width:100%;aspect-ratio:var(--ar)}.glow{position:absolute;left:50%;top:48%;width:27%;height:28%;z-index:-1;transform:translate(-50%,-50%) scale(4.2);filter:blur(13px) saturate(1.2);opacity:0;transition:opacity 1.4s;pointer-events:none}.glow[data-on]{opacity:.36}.floor{display:block;width:100%;height:clamp(44px,9vh,92px);margin:5px 0 -30px;object-fit:cover;object-position:50% 100%;transform:scaleY(-1);filter:blur(5px);border-radius:12px;opacity:0;transition:opacity 1.4s;pointer-events:none;-webkit-mask-image:linear-gradient(to top,#000,#0000 82%);mask-image:linear-gradient(to top,#000,#0000 82%)}.floor[data-on]{opacity:.3}h1{font-size:clamp(20px,2.6vw,24px);font-weight:500;margin:0;letter-spacing:-.02em;text-align:center;position:relative;text-wrap:balance}.lamp{display:block;width:min(560px,86vw);margin:-4vh 0 -5vh;-webkit-mask:radial-gradient(closest-side,#000 50%,transparent 97%);mask:radial-gradient(closest-side,#000 50%,transparent 97%)}a.go{display:inline-flex;align-items:center;gap:10px;margin-top:10px;padding:9px 18px 9px 10px;border-radius:12px;background:#ffffff14;color:#fff;font-size:15px;text-decoration:none}a.go i{display:grid;place-items:center;width:28px;height:28px;border-radius:8px;background:#fff;color:#111;font-style:normal}p{margin:0;color:#8f8f8f;font-size:13px}a{color:#cfcfcf;text-decoration-color:#ffffff59;text-underline-offset:4px}a:hover{color:#fff}@media(max-width:860px){.glow{display:none}}@media(prefers-reduced-motion:reduce){.media{transform:none}}";
    let page = |code: u16, title: &str, body: String| (axum::http::StatusCode::from_u16(code).unwrap(), [("content-type", "text/html; charset=utf-8"), ("cache-control", "no-store"), ("x-robots-tag", "noindex")], format!("<!doctype html><html lang=\"zh-CN\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><meta name=\"robots\" content=\"noindex\"><meta name=\"theme-color\" content=\"#0a0a0a\"><link rel=\"icon\" href=\"/icon.svg\"><title>{}</title><style>{css}</style><body>{body}", esc(title))).into_response();
    match shared(&a, &t) { Some((_, n, w, h)) => page(200, &n, format!("<div class=\"screen\" data-depth style=\"--ar:{:.4}\"><canvas class=\"glow\" aria-hidden=\"true\"></canvas><div class=\"media\"><video src=\"/s/{t}/film.mp4#t=0.1\" controls playsinline preload=\"metadata\" aria-label=\"{}\"></video></div><canvas class=\"floor\" aria-hidden=\"true\"></canvas></div><h1>{}</h1><p>用 <a href=\"/\">一语成影</a> 制作</p><script type=\"module\" src=\"/js/watch.js\"></script>", w.max(1) as f64 / h.max(1) as f64, esc(&n), esc(&n))), None => page(404, "看不到这部片了", "<img class=\"lamp\" src=\"/img/set/ghost.webp?v=3\" alt=\"\"><h1>看不到这部片了</h1><p>分享的人可能已经关闭了链接。</p><p><a class=\"go\" href=\"/\"><i>影</i>去一语成影看看</a></p>".into()) }
}
pub async fn watch_file(State(a): State<S>, P(t): P<String>, r: Request) -> R<Response> { let f = shared(&a, &t).ok_or_else(gone)?; Ok(tower_http::services::ServeFile::new(f.0).oneshot(r).await.into_response()) }

// ---------------------------------------------------------------- 画风管理
pub async fn set_style(Desk(_): Desk<{ crate::staff::LEXICON }>, State(a): State<S>, Json(b): Json<Value>) -> R {
    let (name, words) = (st(&b, "name"), st(&b, "words")); if name.is_empty() || words.is_empty() { return Err(bad("名称和画面描述都要填。")) } if name.chars().count() > 12 || words.chars().count() > 120 { return Err(bad("名称最多 12 字，描述最多 120 字。")) }
    let ms: Vec<&str> = b["mediums"].as_array().into_iter().flatten().filter_map(|x| x.as_str()).filter(|x| !lexicon::item("mediums", x).is_null()).collect(); if ms.is_empty() { return Err(bad("至少选一种适用的呈现方式。")) }
    let old = lexicon::item("styles", st(&b, "id")); let id = if old.is_null() { format!("u{}", token(4)) } else { st(&b, "id").to_string() }; if lexicon::styles().iter().any(|x| x["id"] != id.as_str() && x["name"] == name) { return Err(bad("已经有同名的画风。")) }
    let mut v = if old.is_null() { json!({"custom": true, "img": "still-2"}) } else { old.clone() }; v["id"] = json!(id); v["name"] = json!(name); v["words"] = json!(words); v["mediums"] = json!(ms); v["off"] = json!(b["off"] == true); v["tag"] = json!(if ms.len() > 2 { "多种形式".into() } else { ms.iter().map(|m| lexicon::name_of("mediums", m).replace(" 动画", "").replace("手绘动态分镜", "分镜").replace("定格动画", "定格")).collect::<Vec<_>>().join(" / ") }); if v["short"].is_string() { v["short"] = json!(name) }
    if let Some(i) = b["img"].as_str().filter(|i| i.starts_with("/api/styles/") || (!i.is_empty() && i.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-'))) { v["img"] = json!(i) }
    lexicon::put_style(v.clone()); a.set_kv("styles", &json!(lexicon::changed_styles()))?; Ok(Json(v))
}
pub async fn style_image(Desk(_): Desk<{ crate::staff::LEXICON }>, State(a): State<S>, P(id): P<String>, body: Body) -> R {
    if lexicon::item("styles", &id).is_null() { return Err(gone()) } let dir = a.dir.join("styles"); std::fs::create_dir_all(&dir)?; let tmp = dir.join(format!("{}.up", token(6))); crate::engine::save_body(body, &tmp, 30 << 20).await?; let out = dir.join(format!("{id}.jpg"));
    let r = match media::probe(&tmp).await { Ok(m) if m["video"] == true && m["ms"] == 0 => media::ffmpeg(vec!["-i".into(), tmp.to_string_lossy().into(), "-vf".into(), "scale='min(1600,iw)':-2".into(), "-frames:v".into(), "1".into(), "-q:v".into(), "3".into(), out.to_string_lossy().into()], 60).await, _ => Err(anyhow::anyhow!("请上传一张图片。")) }; let _ = std::fs::remove_file(&tmp); r.map_err(|e| bad(e.to_string()))?;
    let mut v = lexicon::item("styles", &id).clone(); v["img"] = json!(format!("/api/styles/{id}/image?v={}", now())); lexicon::put_style(v.clone()); a.set_kv("styles", &json!(lexicon::changed_styles()))?; Ok(Json(v))
}
/// 换过的画风封面，谁都能看：小程序的图片标签带不了登录信息
pub async fn style_file(State(a): State<S>, P(id): P<String>, r: Request) -> R<Response> { if lexicon::item("styles", &id).is_null() { return Err(gone()) } let f = a.dir.join("styles").join(format!("{id}.jpg")); if !f.is_file() { return Err(gone()) } let mut o = tower_http::services::ServeFile::new(f).oneshot(r).await.into_response(); o.headers_mut().insert("cache-control", "private, max-age=86400".parse().unwrap()); Ok(o) }

/// 配音时的表演提示：这一刻这个人物被安排了什么情绪和嗓音
pub fn acting(d: &Doc, l: &Line) -> String {
    let Some(s) = d.shots.iter().find(|s| s.start_ms <= l.start_ms && l.start_ms < s.end_ms) else { return String::new() }; let Some(a) = s.acting.iter().find(|a| a.actor_id == l.actor_id) else { return String::new() };
    let mut v: Vec<String> = a.picks.iter().filter(|p| p.id.starts_with("voice.") || p.id.starts_with("emotion.")).map(|p| format!("{}（{}）", p.name, p.text)).collect(); if !a.note.trim().is_empty() { v.push(a.note.trim().into()) } if !v.is_empty() && !a.strength.is_empty() { v.push(format!("幅度{}", a.strength)) } v.join("，")
}

#[cfg(test)]
mod tests {
    use super::*;
    /// 音效、配乐、配音一次 1 积分：积分不够不做，没做成退一次，也只退一次
    #[test] fn one_point_each_and_back_once() {
        let (a, d) = crate::app::tests::app(); let id = create_user(&a, "dub", "12345678", false, false).unwrap(); a.db().execute("UPDATE users SET points=1 WHERE id=?", [&id]).unwrap(); let u = User { id: id.clone(), name: "dub".into(), admin: false, points: 1 };
        let left = || a.db().query_row("SELECT points FROM users WHERE id=?", [&id], |r| r.get::<_, i64>(0)).unwrap(); assert!(pay(&a, &u, 1, "片子 · 配音", "dub-1").is_ok()); assert_eq!(left(), 0); assert_eq!(pay(&a, &u, 1, "片子 · 配音", "dub-2").unwrap_err().0.as_u16(), 402); assert_eq!(left(), 0);
        assert_eq!((bill("voice", "1"), bill("fx", "1")), ("dub-1".into(), "snd-1".into())); assert!(!give_back(&a, &id, "dub-2").unwrap()); assert_eq!(left(), 0); for i in 0..2 { assert_eq!(give_back(&a, &id, "dub-1").unwrap(), i == 0); assert_eq!(left(), 1) } let _ = std::fs::remove_dir_all(d);
    }
    /// 同一个人要的同一段声音正在做，再点一次不会做第二份，也不多收积分；换一句、换个人的照做；做完了可以再做
    #[tokio::test] async fn the_same_sound_is_not_made_twice_at_once() {
        use crate::app::tests::{app, relay, until}; let (a, d) = app(); let u = create_user(&a, "boss", "12345678", true, true).unwrap(); a.db().execute("UPDATE users SET points=9 WHERE id=?", [&u]).unwrap(); let id = new_project(&a.db(), &u, &Doc::blank()).unwrap().id; let me = || User { id: u.clone(), name: "boss".into(), admin: true, points: 9 };
        // 收下以后一直说还在做，直到第三次来问
        let got = relay(&a, json!([{"id": "seed-audio-1.5", "name": "Seed Audio 1.5", "modality": "audio", "params_schema": {"modes": ["omni_dubbing"]}, "managed_pricing": {"base_points": 1}}]), |k, n| if k.is_empty() && n > 2 { (200, json!({"id": "t", "status": "failed", "error": "x"})) } else { (200, json!({"id": "t", "status": "processing"})) }).await;
        let go = |t: &str| sound(me(), State(a.clone()), P(id.clone()), Json(json!({"kind": "fx", "text": t, "confirmed": true, "seconds": 5}))); let posts = || got.lock().unwrap().iter().filter(|x| !x.0.is_empty()).count(); let left = || a.db().query_row("SELECT points FROM users WHERE id=?", [&u], |r| r.get::<_, i64>(0)).unwrap();
        let one = tokio::spawn(go("雨声")); until(5, || posts() == 1).await; let e = go("雨声").await.unwrap_err(); assert_eq!((e.0.as_u16(), posts(), left()), (409, 1, 8)); assert!(e.1["error"].to_string().contains("正在做"));
        let two = tokio::spawn(go("风声")); until(5, || posts() == 2).await; assert!(one.await.unwrap().is_err() && two.await.unwrap().is_err()); assert_eq!(left(), 9); assert!(go("雨声").await.unwrap_err().0.as_u16() != 409 && posts() == 3); let _ = std::fs::remove_dir_all(d);
    }
    /// Seed Audio 只收它认识的写法：自带音色走全能配音，自己填的音色编号走朗读，都不能带说话方式那一栏
    #[test]
    fn lines_are_asked_for_the_way_the_model_wants() {
        // 计价的长短只看文字：长的不会按短的收，韩文、英文也数得到
        assert_eq!([spoken_ms("嗯。"), spoken_ms(&"走".repeat(35)), spoken_ms(&"가".repeat(35)), spoken_ms(&"a".repeat(120)), spoken_ms("……")], [2000, 11_000, 11_000, 11_000, 1000]);
        let how = "普通话，温柔，慢速"; let (p, q) = say("seed-audio-1.5", "温柔女声", "雨停了。", how, Some("https://x.cn/ref/a.mp3"));
        assert_eq!((p, q["mode"].as_str(), q["audio_file_1"].as_str(), q["max_duration_seconds"].as_i64()), ("/v1/audio/generations", Some("omni_dubbing"), Some("https://x.cn/ref/a.mp3"), Some(6)));
        let t = q["prompt"].as_str().unwrap(); assert!(t.starts_with("用 @audio_file_1 的音色") && t.contains("说话方式：普通话，温柔，慢速。") && t.ends_with("台词：“雨停了。”"), "{t}"); assert!(q["instructions"].is_null() && q["voice"].is_null());
        let (_, q) = say("seed-audio-1.5", "温柔女声", "雨停了。", "", None); let t = q["prompt"].as_str().unwrap(); assert!(t.contains("二十多岁的女性") && !t.contains("audio_file") && !t.contains("说话方式") && q["audio_file_1"].is_null(), "{t}");
        let (p, q) = say("seed-audio-1.5", "zh_female_x", "你好", how, None); assert_eq!((p, q), ("/v1/audio/speech", json!({"model": "seed-audio-1.5", "input": "你好", "voice": "zh_female_x"})));
        let (_, q) = say("cosy-tts", "小云", "你好", how, None); assert_eq!((q["voice"].as_str(), q["instructions"].as_str()), (Some("小云"), Some(how))); assert!(say("cosy-tts", "默认音色", "你好", "", None).1["voice"].is_null());
        assert!(relay::described("cosy-tts", "温柔女声").is_none() && relay::seed_audio("Seed Audio 1.5"));
    }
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
    const TTS: &str = "seed-audio-1.5";
    /// 一个有 9 积分的用户、一部有一句台词的片子
    fn film(a: &S) -> (String, String) {
        let u = create_user(a, "boss", "12345678", true, true).unwrap(); a.db().execute("UPDATE users SET points=9 WHERE id=?", [&u]).unwrap(); let mut d = Doc::blank(); d.lines = vec![Line { id: "L1".into(), text: "雨停了。".into(), actor_id: "narrator".into(), voice: "温柔女声".into(), ..Default::default() }]; let p = new_project(&a.db(), &u, &d).unwrap().id; (u, p)
    }
    fn audio() -> Value { json!([{"id": TTS, "name": "Seed Audio 1.5", "modality": "audio", "params_schema": {"modes": ["omni_dubbing"]}, "managed_pricing": {"base_points": 1}}]) }
    fn left(a: &S, u: &str) -> i64 { a.db().query_row("SELECT points FROM users WHERE id=?", [u], |r| r.get(0)).unwrap() }
    /// 上次说不准扣没扣积分的同一段声音：先不做，也不扣积分；人核对过了（again）才再做。别的声音不受影响
    #[tokio::test] async fn a_doubtful_sound_waits_for_a_person() {
        let (a, d) = crate::app::tests::app(); let (u, p) = film(&a); let me = || User { id: u.clone(), name: "boss".into(), admin: true, points: 9 }; let got = crate::app::tests::relay(&a, audio(), |_, _| (502, json!({"error": {"code": 5011, "message": "提交结果待确认；记录 mg_abc123"}}))).await; let posts = || got.lock().unwrap().iter().filter(|x| !x.0.is_empty()).count();
        let fx = async |t: &str, again: bool| { let e = sound(me(), State(a.clone()), P(p.clone()), Json(json!({"kind": "fx", "text": t, "confirmed": true, "seconds": 5, "again": again}))).await.unwrap_err(); (e.0.as_u16(), e.1["code"].as_str().unwrap().to_string(), posts(), left(&a, &u)) }; let say = |c: u16, n: usize| (c, "unsure".to_string(), n, 9);
        assert_eq!([fx("雨声", false).await, fx("雨声", false).await, fx("风声", false).await, fx("雨声", true).await], [say(422, 1), say(409, 1), say(422, 2), say(422, 3)]);
        // 配音也一样：整批配的时候会跳过它，下一次还是先问。页面拿得到是哪一句
        let mut c = a.kv("relay"); c["tts"] = json!(TTS); c["public"] = json!(""); a.set_kv("relay", &c).unwrap(); let line = async |again: bool| { let e = crate::api::speak(me(), State(a.clone()), P("L1".into()), Json(json!({"project_id": p, "missing": true, "again": again}))).await.unwrap_err(); (e.0.as_u16(), e.1["code"].as_str().unwrap().to_string(), posts(), left(&a, &u)) };
        let doubt = async || crate::api::derived(me(), State(a.clone()), P(p.clone())).await.unwrap().0["lines"][0]["doubt"].is_string(); assert!(!doubt().await); assert_eq!([line(false).await, line(false).await, line(true).await], [say(422, 4), say(409, 4), say(422, 5)]); assert!(doubt().await);
        // 改了台词，就是另一句了
        a.edit(&u, &p, |d| d.lines[0].text = "雨又下起来了。".into()).unwrap(); assert!(!doubt().await); assert_eq!(line(false).await, say(422, 6)); let _ = std::fs::remove_dir_all(d);
    }
    /// 服务重启时正在做的声音，拿原来的编号接着等：做好了照样入库、挂到那一句上，没做成的退积分，也只退一次；没有交出去过的退积分。这期间不会再做一份
    #[tokio::test] async fn a_sound_survives_a_restart() {
        if !crate::app::tests::has("ffprobe") { return } let (a, d) = crate::app::tests::app(); let (u, p) = film(&a); let me = User { id: u.clone(), name: "boss".into(), admin: true, points: 9 };
        let got = crate::app::tests::relay(&a, audio(), |k, _| match k { "" => (200, json!({"id": "t", "status": "completed", "output_urls": ["/f/a.wav"]})), "ast_no" => (400, json!({"error": {"code": 5003, "message": "bad"}})), _ => (200, json!({"id": "t", "status": "processing"})) }).await; let key = speech::audio_key(&a.project(&me, &p).unwrap().doc, &a.project(&me, &p).unwrap().doc.lines[0]);
        for (id, kind, line) in [("ast_ok", "voice", "L1"), ("ast_no", "fx", ""), ("ast_un", "music", "")] {
            pay(&a, &me, 1, "t", &bill(kind, id)).unwrap(); crate::admin::began(&a, crate::admin::Call { id, user: &u, project: &p, kind, model: TTS, title: "t", points: 1 }); if id == "ast_un" { continue }
            relay::book_for(&a, "/v1/audio/generations", &json!({"model": TTS}), id, &json!(Want { what: id.into(), seat: format!("line|{p}/{id}"), kind: kind.into(), user: u.clone(), project: p.clone(), name: "声音".into(), line: line.into(), key: key.clone(), ..Default::default() }).to_string()).unwrap();
        }
        assert_eq!(left(&a, &u), 6); relay::resume(&a); let w = tokio::spawn(crate::admin::worker(a.clone())); assert!(Once::new(&format!("line|{p}/ast_ok")).is_none());
        let see = |id: &str| a.db().query_row("SELECT status FROM calls WHERE id=?", [id], |r| r.get::<_, String>(0)).unwrap(); crate::app::tests::until(15, || ["ast_ok", "ast_no", "ast_un"].iter().all(|i| see(i) != "running")).await; w.abort();
        assert_eq!((see("ast_ok"), see("ast_no"), see("ast_un"), left(&a, &u)), ("done".into(), "failed".into(), "failed".into(), 8)); let l = a.project(&me, &p).unwrap().doc.lines[0].clone(); assert_eq!((l.audio.as_str(), l.audio_for == key, l.audio_ms), ("ast_ok", true, 1000)); assert_eq!(got.lock().unwrap().iter().filter(|x| x.0.starts_with("ast_")).count(), 2);
        assert_eq!(a.db().query_row("SELECT count(*) FROM assets", [], |r| r.get::<_, i64>(0)).unwrap(), 1); assert!(Once::new(&format!("line|{p}/ast_ok")).is_some()); let _ = std::fs::remove_dir_all(d);
    }
    /// 做样音要好一会儿，这期间那一句改了、影片移走了：不去配，也不扣积分。样音留着，下一次不用再做
    #[tokio::test] async fn a_line_changed_meanwhile_is_not_ordered() {
        if !crate::app::tests::has("ffprobe") { return } let (a, d) = crate::app::tests::app(); let (u, p) = film(&a); let me = || User { id: u.clone(), name: "boss".into(), admin: true, points: 9 }; let _ = std::fs::create_dir_all(a.dir.join("refs")); static READY: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
        let got = crate::app::tests::relay(&a, audio(), |k, _| if k.is_empty() && READY.load(std::sync::atomic::Ordering::SeqCst) { (200, json!({"id": "t", "status": "completed", "output_urls": ["/f/a.wav"]})) } else { (200, json!({"id": "t", "status": "processing"})) }).await;
        let mut c = a.kv("relay"); c["tts"] = json!(TTS); c["public"] = json!("https://x.example"); a.set_kv("relay", &c).unwrap(); let orders = |k: &str| got.lock().unwrap().iter().filter(|x| x.0.starts_with(k)).count(); let say = || crate::api::speak(me(), State(a.clone()), P("L1".into()), Json(json!({"project_id": p})));
        for (n, bin) in [(1, false), (2, true)] {
            READY.store(false, std::sync::atomic::Ordering::SeqCst); if bin { a.edit(&u, &p, |d| d.lines[0].voice = "沉稳男声".into()).unwrap(); } let t = tokio::spawn(say()); crate::app::tests::until(10, || orders("smp_") == n).await;
            if bin { a.db().execute("UPDATE projects SET deleted=1", []).unwrap(); } else { a.edit(&u, &p, |d| d.lines[0].text = "雨又下起来了。".into()).unwrap(); } READY.store(true, std::sync::atomic::Ordering::SeqCst); let e = t.await.unwrap().unwrap_err(); assert_eq!((e.0.as_u16(), e.1["code"].as_str().unwrap_or(""), orders("ast_"), left(&a, &u)), if bin { (404, "not_found", 1, 8) } else { (409, "changed", 0, 9) });
            if !bin { let v = say().await.unwrap().0; assert!(v["doc"]["lines"][0]["audio"].as_str().unwrap().starts_with("ast_")); assert_eq!((orders("smp_"), orders("ast_"), left(&a, &u)), (1, 1, 8)) }
        } let _ = std::fs::remove_dir_all(d);
    }
    /// 影片在回收站的时候录音做好了：照样挂到那一句上，恢复的时候就在那里
    #[test] fn a_recording_finds_its_line_in_the_bin() {
        let (a, d) = crate::app::tests::app(); let (u, p) = film(&a); a.db().execute("UPDATE projects SET deleted=1", []).unwrap(); let file = a.dir.join("assets/ast_b.wav"); std::fs::write(&file, b"x").unwrap(); let w = Want { kind: "voice".into(), user: u.clone(), project: p.clone(), line: "L1".into(), ..Default::default() };
        assert!(keep(&a, "ast_b", &w, &media::Made { id: "ast_b".into(), file, info: json!({"ms": 900}) }).is_ok()); a.db().execute("UPDATE projects SET deleted=0", []).unwrap(); assert_eq!(a.project(&User { id: u, name: "".into(), admin: true, points: 0 }, &p).unwrap().doc.lines[0].audio, "ast_b"); let _ = std::fs::remove_dir_all(d);
    }
    /// 录音做好的时候，原句已经改过：又配上了新的就不去盖掉它；还没有配新的，先挂上旧的，页面会说它过时了
    #[test] fn a_late_recording_does_not_push_out_a_newer_one() {
        let mut d = Doc::blank(); d.lines = vec![Line { id: "L1".into(), text: "雨停了。".into(), ..Default::default() }]; let w = Want { line: "L1".into(), key: speech::audio_key(&d, &d.lines[0]), ..Default::default() }; let m = media::Made { id: "late".into(), file: PathBuf::new(), info: json!({"ms": 900}) };
        d.lines[0].text = "雨又来了。".into(); let fresh = speech::audio_key(&d, &d.lines[0]); let mut e = d.clone(); assert!(attach(&mut e, &w, &m)); assert_eq!((e.lines[0].audio.as_str(), e.lines[0].audio_for != fresh, e.lines[0].audio_ms), ("late", true, 900));
        d.lines[0].audio = "new".into(); d.lines[0].audio_for = fresh; assert!(!attach(&mut d, &w, &m)); assert_eq!(d.lines[0].audio, "new"); d.lines.clear(); assert!(!attach(&mut d, &w, &m));
        // 下单以后自己录了原声：不去盖掉。下单的时候就用着原声、他说好要换的，照样换
        let own = |id: &str| Doc { lines: vec![Line { id: "L1".into(), text: "雨停了。".into(), audio: id.into(), original_voice: true, ..Default::default() }], ..Doc::blank() }; let w = Want { had: "old".into(), ..w };
        let mut d = own("mine"); assert!(!attach(&mut d, &w, &m)); assert_eq!((d.lines[0].audio.as_str(), d.lines[0].original_voice), ("mine", true)); let mut d = own("old"); assert!(attach(&mut d, &w, &m)); assert_eq!((d.lines[0].audio.as_str(), d.lines[0].original_voice), ("late", false));
    }
}
