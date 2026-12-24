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
            c.arg("run.cjs").current_dir(&self.root).env("YY_ENGINE_APP", self.root.join("iv-studio")).env("YY_ENGINE_DATA", &self.data).env("YY_ENGINE_TOKEN", &self.token).env("YY_ENGINE_PORT", self.port.to_string()).env("YY_ENGINE_SECRET", &secret).env("IV_STUDIO_DATA", &studio).env("IV_STUDIO_FAL_QUEUE", self.bridge_url("/queue")).env("IV_STUDIO_FAL_REST", self.bridge_url("/rest")).env("IV_STUDIO_TEXT", self.bridge_url("/text")).env("NODE_NO_WARNINGS", "1").kill_on_drop(true);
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
    pub async fn ipc(&self, http: &reqwest::Client, channel: &str, args: Value, secs: u64) -> Result<Value, String> {
        if !self.up.load(Ordering::Relaxed) { return Err("IV Studio 引擎还没有就绪。".into()) }
        let v: Value = http.post(self.url("/ipc")).header("x-engine-token", &self.token).timeout(Duration::from_secs(secs)).json(&json!({"client": "server", "channel": channel, "args": args})).send().await.map_err(|e| format!("引擎没有回应：{e}"))?.json().await.map_err(|e| format!("引擎回应无法识别：{e}"))?;
        if v["ok"] == true { Ok(v["value"].clone()) } else { Err(v["error"].as_str().unwrap_or("引擎报错").into()) }
    }
}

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
async fn forward(a: &App, method: reqwest::Method, path: String, h: &HeaderMap, body: Option<Body>, whole: bool) -> R<Response> {
    let mut q = a.http.request(method, a.engine.url(&path)).header("x-engine-token", &a.engine.token);
    for k in [header::RANGE, header::CONTENT_TYPE] { if let Some(v) = h.get(&k) { q = q.header(k, v) } }
    if let Some(b) = body { q = q.body(reqwest::Body::wrap_stream(b.into_data_stream())) }
    let r = q.send().await.map_err(|_| err(503, "engine", "IV Studio 引擎正在启动或重启，请稍等几秒再试。", json!({})))?;
    if whole { let (st, ct) = (r.status(), r.headers().get(header::CONTENT_TYPE).cloned()); let b = r.bytes().await.map_err(|_| err(503, "engine", "IV Studio 引擎正在启动或重启，请稍等几秒再试。", json!({})))?; let mut o = Response::builder().status(st).header("x-content-type-options", "nosniff"); if let Some(v) = ct { o = o.header(header::CONTENT_TYPE, v) } return Ok(o.body(Body::from(b))?) }
    let mut o = Response::builder().status(r.status());
    for k in [header::CONTENT_TYPE, header::CONTENT_LENGTH, header::CONTENT_RANGE, header::ACCEPT_RANGES, header::CACHE_CONTROL] { if let Some(v) = r.headers().get(&k) { o = o.header(k, v) } }
    Ok(o.header("x-accel-buffering", "no").header("x-content-type-options", "nosniff").body(Body::from_stream(r.bytes_stream()))?)
}
pub async fn call(Admin(_): Admin, State(a): State<S>, r: Request) -> R<Response> { let h = r.headers().clone(); let p = r.uri().path().trim_start_matches("/studio").to_string(); forward(&a, reqwest::Method::POST, p, &h, Some(r.into_body()), true).await }
pub async fn stream(Admin(_): Admin, State(a): State<S>, r: Request) -> R<Response> {
    let p = r.uri().path_and_query().map(|p| p.as_str().trim_start_matches("/studio").to_string()).unwrap_or_default();
    // 刚拖进来的文件可能还在上传，预览请求等它写完
    if let Some(f) = Query::<std::collections::HashMap<String, String>>::try_from_uri(r.uri()).ok().and_then(|q| q.get("p").map(PathBuf::from)).filter(|f| f.starts_with(a.engine.uploads())) { for _ in 0..240 { if f.exists() { break } tokio::time::sleep(Duration::from_millis(500)).await } }
    forward(&a, reqwest::Method::GET, p, r.headers(), None, false).await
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
#[derive(serde::Deserialize)] pub struct Dl { p: PathBuf }
pub async fn download(Admin(_): Admin, State(a): State<S>, Query(q): Query<Dl>, r: Request) -> R<Response> {
    // 只给引擎数据目录和它随附资源里的文件
    let f = tokio::fs::canonicalize(&q.p).await.map_err(|_| gone())?; let ok = [&a.engine.data, &a.engine.root].iter().filter_map(|d| d.canonicalize().ok()).any(|d| f.starts_with(d));
    if !ok || !f.is_file() || f.starts_with(a.engine.data.join("user")) { return Err(err(403, "outside", "这个文件不在工作室的数据目录里，请在服务器上取。", json!({}))) }
    Ok(attach(ServeFile::new(&f).oneshot(r).await.into_response(), &f.file_name().unwrap_or_default().to_string_lossy()))
}
pub fn attach(mut r: Response, name: &str) -> Response { let enc: String = name.bytes().map(|b| if b.is_ascii_alphanumeric() || b".-_".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect(); r.headers_mut().insert(header::CONTENT_DISPOSITION, format!("attachment; filename*=UTF-8''{enc}").parse().unwrap()); r }
