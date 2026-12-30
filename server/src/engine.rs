//! IV Studio 引擎：由本程序启动、看护和代理。它只听 127.0.0.1，每次请求都要带本次启动的口令；
//! 浏览器只能经过 /studio/，而那里只对管理员开放（引擎能读写服务器文件并使用管理员的各家密钥）。
use crate::app::*;
use axum::body::Body;
use axum::extract::{Path as P, Query, Request, State};
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse, Redirect, Response};
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tower::ServiceExt;
use tower_http::services::ServeFile;

pub struct Engine { pub root: PathBuf, pub data: PathBuf, pub port: u16, pub token: String, pub bridge: u16, pub up: AtomicBool, pub off: bool }
impl Engine {
    pub fn new(root: PathBuf, data: PathBuf, off: bool) -> std::io::Result<Self> {
        let (x, y) = (std::net::TcpListener::bind("127.0.0.1:0")?, std::net::TcpListener::bind("127.0.0.1:0")?); let (port, bridge) = (x.local_addr()?.port(), y.local_addr()?.port());
        Ok(Engine { root, data, port, bridge, token: token(24), up: AtomicBool::new(false), off })
    }
    pub fn uploads(&self) -> PathBuf { self.data.join("uploads") }
    pub fn url(&self, p: &str) -> String { format!("http://127.0.0.1:{}{p}", self.port) }
    pub fn bridge_url(&self, p: &str) -> String { format!("http://127.0.0.1:{}{p}", self.bridge) }
    pub async fn supervise(&self, secret: String) {
        if self.off { return }
        let node = self.root.join("node_modules/node/bin/node");
        if !node.exists() || !self.root.join("iv-studio/out/main/index.js").exists() { tracing::warn!("IV Studio 引擎还没有构建，/studio/ 暂不可用。先运行 ./setup.sh"); return }
        let studio = self.data.join("studio");
        for d in [&studio, &self.uploads()] { let _ = std::fs::create_dir_all(d); } if let Some(h) = std::env::var_os("HOME") { let _ = std::fs::create_dir_all(h); }
        let mut wait = 1;
        loop {
            let began = std::time::Instant::now();
            let mut c = tokio::process::Command::new(&node);
            c.arg("run.cjs").current_dir(&self.root).env("YY_ENGINE_APP", self.root.join("iv-studio")).env("YY_ENGINE_DATA", &self.data).env("YY_ENGINE_TOKEN", &self.token).env("YY_ENGINE_PORT", self.port.to_string()).env("YY_ENGINE_SECRET", &secret).env("IV_STUDIO_DATA", &studio).env("IV_STUDIO_FAL_QUEUE", self.bridge_url("/queue")).env("IV_STUDIO_FAL_REST", self.bridge_url("/rest")).env("IV_STUDIO_TEXT", self.bridge_url("/text")).env("YY_SITE", self.bridge_url("/site")).env("NODE_NO_WARNINGS", "1").kill_on_drop(true);
            // 本程序被强行结束时，引擎也跟着退出
            unsafe { c.pre_exec(|| { libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGTERM); Ok(()) }); }
            match c.spawn() {
                Ok(mut child) => {
                    let probe = async { loop { if self.get("/health").await.is_ok() { self.up.store(true, Ordering::Relaxed); tracing::info!("IV Studio 引擎已就绪"); std::future::pending::<()>().await } tokio::time::sleep(Duration::from_millis(300)).await } };
                    tokio::select! { s = child.wait() => tracing::warn!("引擎退出：{s:?}"), _ = probe => {} }
                }
                Err(e) => tracing::error!("引擎启动失败：{e}"),
            }
            self.up.store(false, Ordering::Relaxed);
            wait = if began.elapsed() > Duration::from_secs(60) { 1 } else { (wait * 2).min(60) };
            tokio::time::sleep(Duration::from_secs(wait)).await;
        }
    }
    async fn get(&self, p: &str) -> anyhow::Result<Value> { Ok(reqwest::Client::new().get(self.url(p)).header("x-engine-token", &self.token).timeout(Duration::from_secs(2)).send().await?.error_for_status()?.json().await?) }
    /// 直接调用 IV Studio 的一个接口（与它自己的窗口用的是同一个）
    pub async fn ipc(&self, http: &reqwest::Client, channel: &str, args: Value, secs: u64) -> Result<Value, String> { self.ipc_as(http, "", channel, args, secs).await }
    /// 同上，并说明是谁在用
    pub async fn ipc_as(&self, http: &reqwest::Client, user: &str, channel: &str, args: Value, secs: u64) -> Result<Value, String> {
        if !self.up.load(Ordering::Relaxed) { return Err("工作室还没有准备好，请稍等几秒再试。".into()) }
        let v: Value = http.post(self.url("/ipc")).header("x-engine-token", &self.token).header("x-yy-user", user).timeout(Duration::from_secs(secs)).json(&json!({"client": "server", "channel": channel, "args": args})).send().await.map_err(|e| { tracing::warn!("引擎没有回应：{e}"); "工作室正在启动或重启，请稍等几秒再试。" })?.json().await.map_err(|e| { tracing::warn!("引擎回应无法识别：{e}"); "IV Studio 引擎没有回应，请稍后再试。" })?;
        if v["ok"] == true { Ok(v["value"].clone()) } else { Err(v["error"].as_str().unwrap_or("工作室报错").into()) }
    }
}

/// 在一条自己的线程上看护引擎。系统是按“生它的那条线程没了”来收引擎的（PR_SET_PDEATHSIG），而网站干活的线程会换人：
/// 查后台这样的活占住一条线程，那条线程换下来以后过一会儿就没了，引擎会跟着被收掉，助手正说着的话就断了。让一条一直在的线程去生它
pub fn watch(a: S, secret: String) -> std::io::Result<()> { std::thread::Builder::new().name("engine".into()).spawn(move || match tokio::runtime::Builder::new_current_thread().enable_all().build() { Ok(rt) => rt.block_on(a.engine.supervise(secret)), Err(e) => tracing::error!("看护引擎的线程起不来：{e}") }).map(|_| ()) }

pub async fn status(_: User, State(a): State<S>) -> R {
    Ok(axum::Json(json!({"up": a.engine.up.load(Ordering::Relaxed)})))
}
pub async fn page(State(a): State<S>, path: Option<P<String>>, r: Request) -> Response {
    let user = who(&a, r.headers());
    let p = path.map(|p| p.0).unwrap_or_default();
    match user { None if p.is_empty() => return Redirect::to("/#/studio/home").into_response(), None => return StatusCode::UNAUTHORIZED.into_response(), Some(u) if !u.admin => return (StatusCode::FORBIDDEN, "IV Studio 工作室只对管理员开放。").into_response(), _ => {} }
    if p == "boot.js" { return ([(header::CONTENT_TYPE, "text/javascript"), (header::CACHE_CONTROL, "no-store")], format!("window.__YY_ENGINE__={}", json!({"uploads": a.engine.uploads(), "relay": crate::relay::on(&a)}))).into_response() }
    if p.split('/').any(|x| x == ".." || x.starts_with('.')) { return StatusCode::NOT_FOUND.into_response() }
    let f = a.engine.root.join("iv-studio/out/renderer").join(if p.is_empty() { "index.html" } else { &p });
    if !f.is_file() { return (StatusCode::NOT_FOUND, "工作室页面还没有构建，请先运行 ./setup.sh").into_response() }
    let mut res = ServeFile::new(f).oneshot(r).await.into_response();
    if p.is_empty() { res.headers_mut().insert(header::CACHE_CONTROL, "no-store".parse().unwrap()); }
    // 构建产物的文件名里带内容指纹，内容变了名字就变，可以让浏览器一直留着
    else if p.starts_with("assets/") { res.headers_mut().insert(header::CACHE_CONTROL, "private, max-age=31536000, immutable".parse().unwrap()); }
    res
}
/// whole：整段收完再发（一问一答的调用用它，长度已知才能压缩）；不然就边收边转（视频、事件流）
async fn forward(a: &App, user: &User, method: reqwest::Method, path: String, h: &HeaderMap, body: Option<Body>, whole: bool) -> R<Response> {
    let mut q = a.http.request(method, a.engine.url(&path)).header("x-engine-token", &a.engine.token).header("x-yy-user", &user.id);
    for k in [header::RANGE, header::CONTENT_TYPE] { if let Some(v) = h.get(&k) { q = q.header(k, v) } }
    if let Some(b) = body { q = q.body(reqwest::Body::wrap_stream(b.into_data_stream())) }
    let r = q.send().await.map_err(|_| err(503, "engine", "工作室正在启动或重启，请稍等几秒再试。", json!({})))?;
    if whole { let (st, ct) = (r.status(), r.headers().get(header::CONTENT_TYPE).cloned()); let b = r.bytes().await.map_err(|_| err(503, "engine", "工作室正在启动或重启，请稍等几秒再试。", json!({})))?; let mut o = Response::builder().status(st).header("x-content-type-options", "nosniff"); if let Some(v) = ct { o = o.header(header::CONTENT_TYPE, v) } return Ok(o.body(Body::from(b))?) }
    let mut o = Response::builder().status(r.status());
    for k in [header::CONTENT_TYPE, header::CONTENT_LENGTH, header::CONTENT_RANGE, header::ACCEPT_RANGES, header::CACHE_CONTROL] { if let Some(v) = r.headers().get(&k) { o = o.header(k, v) } }
    Ok(o.header("x-accel-buffering", "no").header("x-content-type-options", "nosniff").body(Body::from_stream(r.bytes_stream()))?)
}
pub async fn call(Admin(u): Admin, State(a): State<S>, r: Request) -> R<Response> { let h = r.headers().clone(); let p = r.uri().path().trim_start_matches("/studio").to_string(); forward(&a, &u, reqwest::Method::POST, p, &h, Some(r.into_body()), true).await }
pub async fn stream(Admin(u): Admin, State(a): State<S>, r: Request) -> R<Response> {
    let p = r.uri().path_and_query().map(|p| p.as_str().trim_start_matches("/studio").to_string()).unwrap_or_default();
    // 刚拖进来的文件可能还在上传，预览请求等它写完
    if let Some(f) = Query::<std::collections::HashMap<String, String>>::try_from_uri(r.uri()).ok().and_then(|q| q.get("p").map(PathBuf::from)).filter(|f| f.starts_with(a.engine.uploads())) { for _ in 0..240 { if f.exists() { break } tokio::time::sleep(Duration::from_millis(500)).await } }
    let live = p.starts_with("/events"); let o = forward(&a, &u, reqwest::Method::GET, p, r.headers(), None, false).await?; Ok(if live { while_in(&a, &u, o, true) } else { o })
}
/// 一直开着的消息：每十秒看一眼这个人还能不能听。停用了、不再是管理员了，马上断开，不等他自己关网页
fn while_in(a: &S, u: &User, o: Response, boss: bool) -> Response {
    use futures_util::StreamExt; const EVERY: Duration = if cfg!(test) { Duration::from_millis(40) } else { Duration::from_secs(10) }; let (a, id) = (a.clone(), u.id.clone()); let (h, b) = o.into_parts();
    let out = Box::pin(async move { loop { tokio::time::sleep(EVERY).await; if !user_of(&a, &id).is_some_and(|u| u.admin || !boss) { break } } }); Response::from_parts(h, Body::from_stream(b.into_data_stream().take_until(out)))
}
pub async fn upload(Admin(_): Admin, State(a): State<S>, P((id, name)): P<(String, String)>, body: Body) -> R {
    if id.len() != 36 || !id.chars().all(|c| c.is_ascii_hexdigit() || c == '-') || name.contains(['/', '\\', '\0']) || name.starts_with('.') || name.len() > 240 { return Err(bad("文件名不合适。")) }
    let d = a.engine.uploads().join(id); tokio::fs::create_dir_all(&d).await?;
    save_body(body, &d.join(&name), 8 << 30).await?; Ok(axum::Json(json!({"ok": true})))
}
/// 先写临时文件再改名，读的人不会看到半个文件
pub async fn save_body(body: Body, to: &Path, max: u64) -> R<u64> {
    use futures_util::StreamExt; use tokio::io::AsyncWriteExt;
    let tmp = to.with_file_name(format!(".part-{}", token(6))); let mut f = tokio::fs::File::create(&tmp).await?; let mut s = body.into_data_stream(); let mut n = 0u64;
    while let Some(c) = s.next().await {
        let c = match c { Ok(c) => c, Err(_) => { let _ = tokio::fs::remove_file(&tmp).await; return Err(bad("上传中断，请重试。")) } };
        n += c.len() as u64;
        if n > max { let _ = tokio::fs::remove_file(&tmp).await; return Err(err(413, "large", "文件太大。", json!({}))) }
        f.write_all(&c).await?
    }
    f.flush().await?; drop(f); tokio::fs::rename(&tmp, to).await?; Ok(n)
}
// ---------------------------------------------------------------- 成员的助手
/// 每个人只碰得到自己的那一份：说话的人由登录状态决定，能用的只有下面这几件事，工作室的其他接口一概到不了
const MATE: &[&str] = &["new", "open", "remove", "send", "answer", "stop"];
pub async fn mate(u: User, State(a): State<S>) -> R {
    if !a.engine.up.load(Ordering::Relaxed) { return Ok(axum::Json(json!({"ready": false, "off": true, "chat": null, "chats": []}))) }
    a.engine.ipc_as(&a.http, &u.id, "mate:status", json!([]), 20).await.map(axum::Json).map_err(|e| bad(e.replace("工作室", "助手")))
}
pub async fn mate_do(u: User, State(a): State<S>, P(what): P<String>, axum::Json(b): axum::Json<Value>) -> R {
    if !MATE.contains(&what.as_str()) { return Err(gone()) }
    let mut b = if b.is_object() { b } else { json!({}) }; b["admin"] = json!(u.admin); /* 是不是管理员以登录状态为准，不听页面发来的 */ a.engine.ipc_as(&a.http, &u.id, &format!("mate:{what}"), json!([b]), 60).await.map(axum::Json).map_err(|e| bad(e.replace("工作室", "助手")))
}
pub async fn mate_events(u: User, State(a): State<S>, h: HeaderMap) -> R<Response> { let o = forward(&a, &u, reqwest::Method::GET, "/mate/events".into(), &h, None, false).await?; Ok(while_in(&a, &u, o, false)) }
const MATE_FILES: &[&str] = &["png", "jpg", "jpeg", "webp", "mp4", "mov", "webm", "wav", "mp3", "m4a", "flac", "ogg", "aac", "txt", "md", "srt", "csv"];
pub async fn mate_file(u: User, State(a): State<S>, Query(q): Query<std::collections::HashMap<String, String>>, body: Body) -> R {
    let name: String = q.get("name").map(String::as_str).unwrap_or("").chars().filter(|c| !c.is_control() && !['/', '\\'].contains(c)).collect(); let (stem, ext) = name.rsplit_once('.').unwrap_or(("", "")); let ext = ext.to_lowercase();
    if stem.is_empty() || stem.starts_with('.') || !MATE_FILES.contains(&ext.as_str()) { return Err(bad("这种文件助手用不了。可以给它图片、视频、声音或文字文件。")) }
    // 文件系统按字节限制名字长度：名字太长就截短，扩展名留着
    let mut n = stem.len().min(150); while !stem.is_char_boundary(n) { n -= 1 } let name = format!("{}.{ext}", &stem[..n]);
    let id = hash(&token(16))[..16].to_string(); let all = a.engine.data.join("mates").join(&u.id).join("files"); let d = all.join(&id); tokio::fs::create_dir_all(&d).await?; let words = ["txt", "md", "srt", "csv"].contains(&ext.as_str());
    if let Err(e) = save_body(body, &d.join(&name), if words { 1 << 20 } else { 100 << 20 }).await { let _ = tokio::fs::remove_dir_all(&d).await; return Err(e) }
    mate_room(&all).await; Ok(axum::Json(json!({"file": format!("{id}/{name}"), "name": name})))
}
/// 附件只是中转：每人最多留 30 份、共 400 MB，超出就从最早的删起。放进影片的已经另存过，不受影响
async fn mate_room(dir: &Path) {
    let dir = dir.to_path_buf(); let _ = tokio::task::spawn_blocking(move || {
        let mut l: Vec<(std::time::SystemTime, u64, PathBuf)> = std::fs::read_dir(&dir).ok()?.flatten().filter_map(|e| { let size = std::fs::read_dir(e.path()).ok()?.flatten().filter_map(|f| f.metadata().ok()).map(|m| m.len()).sum(); Some((e.metadata().ok()?.modified().ok()?, size, e.path())) }).collect();
        l.sort_by(|a, b| b.0.cmp(&a.0)); let mut sum = 0; for (i, (_, n, p)) in l.into_iter().enumerate() { sum += n; if i >= 30 || (i > 0 && sum > 400 << 20) { let _ = std::fs::remove_dir_all(p); } } Some(())
    }).await;
}
/// 成员被删除：先让引擎停下这个人的助手，再把对话和附件删掉
pub async fn mate_forget(a: S, user: String) { let user = user.as_str(); if a.engine.up.load(Ordering::Relaxed) { let _ = a.engine.ipc_as(&a.http, user, "mate:forget", json!([]), 20).await; } let _ = tokio::fs::remove_dir_all(a.engine.data.join("mates").join(user)).await; }
#[derive(serde::Deserialize)] pub struct Dl { p: PathBuf }
pub async fn download(Admin(_): Admin, State(a): State<S>, Query(q): Query<Dl>, r: Request) -> R<Response> {
    // 只给引擎数据目录和它随附资源里的文件
    let f = tokio::fs::canonicalize(&q.p).await.map_err(|_| gone())?; let ok = [&a.engine.data, &a.engine.root].iter().filter_map(|d| d.canonicalize().ok()).any(|d| f.starts_with(d));
    if !ok || !f.is_file() || ["user", "mates"].iter().any(|d| f.starts_with(a.engine.data.join(d))) { return Err(err(403, "outside", "这个文件不在工作室的数据目录里，请在服务器上取。", json!({}))) }
    Ok(attach(ServeFile::new(&f).oneshot(r).await.into_response(), &f.file_name().unwrap_or_default().to_string_lossy()))
}
pub fn attach(mut r: Response, name: &str) -> Response { let enc: String = name.bytes().map(|b| if b.is_ascii_alphanumeric() || b".-_".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect(); r.headers_mut().insert(header::CONTENT_DISPOSITION, format!("attachment; filename*=UTF-8''{enc}").parse().unwrap()); r }

#[cfg(test)]
mod tests {
    use super::*;
    /// 开着的消息：人还在就一直开着；不是管理员了，工作室的就断开；停用了，自己的助手也断开
    #[tokio::test] async fn live_messages_end_with_the_right_to_hear_them() {
        let (a, d) = crate::app::tests::app(); let id = create_user(&a, "boss", "12345678", true, true).unwrap(); let u = user_of(&a, &id).unwrap();
        let ends = async |boss: bool| { let b = Body::from_stream(futures_util::stream::pending::<Result<axum::body::Bytes, std::io::Error>>()); tokio::time::timeout(Duration::from_millis(300), axum::body::to_bytes(while_in(&a, &u, Response::new(b), boss).into_body(), 10)).await.is_ok() };
        assert!(!ends(true).await && !ends(false).await); a.db().execute("UPDATE users SET admin=0 WHERE id=?", [&id]).unwrap(); assert!(ends(true).await && !ends(false).await); a.db().execute("UPDATE users SET off=1 WHERE id=?", [&id]).unwrap(); assert!(ends(false).await); std::fs::remove_dir_all(d).unwrap();
    }
    /// 查后台的时候网站的线程会换人，换下来的过一会儿就没了：引擎不跟着它走
    #[test] fn the_engine_outlives_a_busy_thread() {
        use std::os::unix::fs::PermissionsExt; let d = std::env::temp_dir().join(format!("yy-{}", token(6))); let bin = d.join("node_modules/node/bin"); for x in [&bin, &d.join("iv-studio/out/main")] { std::fs::create_dir_all(x).unwrap() } std::fs::write(d.join("iv-studio/out/main/index.js"), "").unwrap();
        std::fs::write(bin.join("node"), "#!/bin/sh\necho $$ >> pids\nexec sleep 20\n").unwrap(); std::fs::set_permissions(bin.join("node"), std::fs::Permissions::from_mode(0o755)).unwrap();
        let rt = tokio::runtime::Builder::new_multi_thread().worker_threads(1).thread_keep_alive(Duration::from_millis(20)).enable_all().build().unwrap(); rt.block_on(async {
            let a = App::open(d.clone(), Engine::new(d.clone(), d.join("engine"), false).unwrap()).unwrap(); let _ = tokio::spawn({ let a = a.clone(); async move { watch(a, "x".into()).unwrap() } }).await; let pid = || std::fs::read_to_string(d.join("pids")).ok().and_then(|t| t.lines().next().map(String::from)); crate::app::tests::until(10, || pid().is_some()).await; let p = PathBuf::from(format!("/proc/{}", pid().unwrap()));
            for _ in 0..3 { tokio::spawn(async { tokio::task::block_in_place(|| std::thread::sleep(Duration::from_millis(5))) }).await.unwrap(); tokio::time::sleep(Duration::from_millis(120)).await } assert!(p.exists(), "引擎跟着那条线程没了");
        }); let _ = std::fs::remove_dir_all(d);
    }
}
