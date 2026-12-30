//! 一语成影：AI 影片创作网页版。Rust 服务端，内嵌前端，看护 IV Studio 引擎。
mod admin; mod api; mod app; mod bridge; mod brief; mod calm; mod doc; mod engine; mod extra; mod hear; mod jobs; mod lexicon; mod live; mod media; mod mini; mod pay; mod plan; mod polish; mod relay; mod samples; mod speech; mod staff; mod story; mod studio; mod who;
use anyhow::{Context, Result};
use axum::extract::{DefaultBodyLimit, Request};
use axum::http::{HeaderValue, StatusCode, header};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post, put};
use axum::Router;
use std::path::PathBuf;

#[derive(rust_embed::RustEmbed)] #[folder = "../web"] struct Web;
async fn page(r: Request) -> Response {
    let p = r.uri().path().trim_start_matches('/'); let (p, f) = match Web::get(p) { Some(f) if !p.is_empty() => (p, f), _ if p.starts_with("api/") => return app::gone().into_response(), _ if p.contains('.') => return StatusCode::NOT_FOUND.into_response(), // 不认识的地址也给出页面，由前端说明“没有这个页面”，状态码如实是 404
        _ => match Web::get("index.html") { Some(f) if p.is_empty() || p == "index.html" => ("index.html", f), Some(f) => return (StatusCode::NOT_FOUND, [(header::CONTENT_TYPE, "text/html; charset=utf-8"), (header::CACHE_CONTROL, "no-store")], f.data).into_response(), None => return StatusCode::NOT_FOUND.into_response() } };
    let tag = format!("\"{}\"", f.metadata.sha256_hash()[..12].iter().map(|b| format!("{b:02x}")).collect::<String>());
    if r.headers().get(header::IF_NONE_MATCH).is_some_and(|v| v == tag.as_str()) { return StatusCode::NOT_MODIFIED.into_response() }
    // 图片和字体很少变，让浏览器留一天，过期后先用旧的、同时去核对；页面、样式和脚本每次都核对，发了新版立刻生效
    let keep = if p.starts_with("img/") || p.starts_with("font/") || p == "grain.png" || p.starts_with("icon.") { "public, max-age=86400, stale-while-revalidate=604800" } else { "no-cache" };
    ([(header::CONTENT_TYPE, mime_guess::from_path(p).first_or_octet_stream().to_string()), (header::ETAG, tag), (header::CACHE_CONTROL, keep.into())], f.data).into_response()
}
/// 只压缩文字类、长度已知的响应（页面、样式、脚本、接口数据）；图片、视频和一直开着的事件流原样发
#[derive(Clone)] struct Squeeze;
impl tower_http::compression::Predicate for Squeeze {
    fn should_compress<B: axum::body::HttpBody>(&self, r: &axum::http::Response<B>) -> bool {
        let h = r.headers(); let t = h.get(header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).unwrap_or("");
        let n = r.body().size_hint().exact().or_else(|| h.get(header::CONTENT_LENGTH).and_then(|v| v.to_str().ok()).and_then(|v| v.parse().ok()));
        n.is_some_and(|n| n > 1024) && !t.starts_with("text/event-stream") && ["text/", "application/json", "application/javascript", "image/svg+xml", "application/xml"].iter().any(|k| t.starts_with(k))
    }
}
async fn guard(r: Request, next: Next) -> Response {
    let studio = r.uri().path().starts_with("/studio"); let mut o = next.run(r).await; let h = o.headers_mut();
    h.insert("x-content-type-options", HeaderValue::from_static("nosniff")); h.insert("referrer-policy", HeaderValue::from_static("same-origin")); h.insert("x-frame-options", HeaderValue::from_static("SAMEORIGIN"));
    if !studio { h.insert("content-security-policy", HeaderValue::from_static("default-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'self'; form-action 'self'")); } o
}
/// 网站自己的接口。浏览器从 /api 进来，工作室的助手从本机的 /site 进来，走的是同一套
/// 后台的一页要翻几万、几十万条，翻的时候占着一条线程；线程总共就几条，几个人同时翻，来拍片的人就没人接了。挪到旁边去做，原来的线程照常接人。
/// 只挪查看的：要存东西的请求，内容可能比请求头晚到，而内容要靠这条连接自己去收，把它占住就永远收不到。
/// 一次做一个（只读的那条数据库连接本来就只有一条），其余的排队；排着的时候人关掉了页面，就不做了。看图、放片子不费数据库，不用排
async fn aside(r: Request, next: Next) -> Response {
    use tokio::runtime::{Handle, RuntimeFlavor}; static TURN: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(1); let h = Handle::current(); let p = r.uri().path();
    if r.method() != axum::http::Method::GET || p.ends_with("/file") || p.contains("/input/") || h.runtime_flavor() != RuntimeFlavor::MultiThread { return next.run(r).await }
    let _turn = TURN.acquire().await; tokio::task::block_in_place(|| h.block_on(next.run(r)))
}
pub fn api() -> Router<app::S> {
    Router::new()
        .route("/me", get(app::me)).route("/setup", post(app::setup)).route("/login", post(app::login)).route("/logout", post(app::logout)).route("/ledger", get(app::ledger)).route("/pay", get(pay::info).post(pay::create)).route("/pay/notify", post(pay::notify)).route("/pay/{id}", get(pay::get)).route("/users", get(app::users).layer(middleware::from_fn(aside)).post(app::add_user)).route("/users/{id}", axum::routing::patch(app::edit_user).delete(app::del_user)).route("/users/{id}/points", post(app::grant)).route("/users/{id}/password", post(app::password))
        .route("/live", get(live::get).post(live::start).delete(live::stop)).route("/catalog", get(api::catalog)).route("/engine", get(engine::status)).route("/assistant", get(engine::mate)).route("/assistant/events", get(engine::mate_events)).route("/assistant/file", put(engine::mate_file)).route("/assistant/{what}", post(engine::mate_do)).route("/llm", get(api::llm_get)).route("/relay", get(relay::get).put(relay::set)).route("/terms", get(api::terms).put(api::draft)).route("/terms/{id}/publish", post(api::publish)).route("/terms/{id}/draft", axum::routing::delete(api::undraft))
        .route("/projects", get(api::projects).post(api::create)).route("/projects/{id}", get(api::get).patch(api::patch).delete(api::remove)).route("/projects/{id}/fork", post(api::fork)).route("/projects/{id}/versions", get(api::versions).post(api::save_version)).route("/projects/{id}/versions/{v}/restore", post(api::restore)).route("/projects/{id}/derived", get(api::derived)).route("/projects/{id}/endings", get(api::endings)).route("/projects/{id}/assets", get(api::assets).post(api::upload)).route("/projects/{id}/models", get(jobs::models)).route("/projects/{id}/jobs", get(jobs::list)).route("/projects/{id}/cut", post(jobs::rough_cut)).route("/projects/{id}/exports", get(api::exports))
        .route("/start", post(story::start)).route("/projects/{id}/write", post(story::write)).route("/projects/{id}/follow", post(story::follow)).route("/plans/split", post(api::split)).route("/plans", post(api::plans)).route("/plans/check", post(api::check)).route("/impact", post(api::impact)).route("/prompts", post(api::prompts)).route("/prompts/{id}", get(api::get_prompts)).route("/briefs/parse", post(api::parse)).route("/briefs/{id}", axum::routing::patch(api::decide)).route("/chat", post(api::chat)).route("/actors/{id}", put(api::actor)).route("/lines/estimate", post(api::estimate)).route("/lines/{id}/speak", post(api::speak)).route("/voices", get(api::voices)).route("/voices/sample", post(extra::sample)).route("/voices/sample/{k}", get(extra::sample_file)).route("/audio-ready", get(extra::audio_ready)).route("/projects/{id}/sound", post(extra::sound)).route("/projects/{id}/cover", get(extra::cover)).route("/projects/{id}/joins", get(extra::joins)).route("/exports/{id}/share", post(extra::share).delete(extra::unshare)).route("/styles", put(extra::set_style)).route("/styles/{id}/image", get(extra::style_file).post(extra::style_image))
        .route("/projects/{id}/studio-edit", post(studio::to_edit)).route("/projects/{id}/actors/{actor}/studio-cast", post(studio::to_cast)).route("/assets/{id}", get(api::asset).delete(api::del_asset)).route("/image-models", get(jobs::image_models)).route("/quotes", post(jobs::quote)).route("/jobs", get(api::jobs_view).post(jobs::create)).route("/jobs/{id}", get(jobs::get)).route("/jobs/{id}/cancel", post(jobs::cancel)).route("/jobs/{id}/segments/{idx}/adopt", post(jobs::adopt)).route("/exports", post(api::export)).route("/exports/{id}/retry", post(api::retry_export)).route("/exports/{id}/files/{n}", get(api::export_file)).merge(admin::routes().merge(staff::routes()).layer(middleware::from_fn(aside))).merge(mini::router())
}
#[tokio::main]
async fn main() -> Result<()> {
    { use tracing_subscriber::prelude::*; tracing_subscriber::registry().with(tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into())).with(tracing_subscriber::fmt::layer()).with(admin::Tap).init(); }
    let env = |k: &str, d: &str| std::env::var(k).unwrap_or_else(|_| d.into()); let root = std::path::absolute(env("YIYU_ENGINE", "engine"))?; let dir: PathBuf = std::path::absolute(env("YIYU_DATA", "data"))?; let addr = env("YIYU_ADDR", "127.0.0.1:8090");
    std::fs::create_dir_all(&dir)?; let e = engine::Engine::new(root, dir.join("engine"), env("YIYU_ENGINE_OFF", "") == "1")?; let a = app::App::open(dir, e)?;
    // 忘了管理员密码：在服务器上重设
    if let [_, cmd, name] = &std::env::args().collect::<Vec<_>>()[..] { if cmd != "reset-password" { anyhow::bail!("用法：yiyuchengying reset-password 用户名") }
        let p = app::token(6); let Ok(id) = a.db().query_row("SELECT id FROM users WHERE name=?", [name], |r| r.get::<_, String>(0)) else { anyhow::bail!("没有“{name}”这个用户。") }; if let Err(e) = app::set_password(&a, &id, &p, true) { anyhow::bail!("{}", e.1["error"].as_str().unwrap_or("没有成功")) } a.log("warn", "admin", ("", name), "在服务器上重设密码", ""); admin::flush(&a); println!("{name} 的新密码：{p}\n登录后请在“设置”里改掉。"); return Ok(()) }
    // 随附图装进 data/lib：页面上的大图、发给模型当参考的，都是这一份
    for f in Web::iter().filter(|f| f.starts_with("img/hd/")) { std::fs::write(a.dir.join("lib").join(&f[7..]), Web::get(&f).unwrap().data)?; }
    // 这里只放随附图：以前的版本带过、这一版不带的，清掉，不然“活的画面”里还列着它们
    for x in std::fs::read_dir(a.dir.join("lib"))?.flatten() { if x.file_name().to_str().is_some_and(|n| Web::get(&format!("img/hd/{n}")).is_none()) { let _ = std::fs::remove_file(x.path()); } }
    // 上次停机时做了一半的缩略图、写标识写到一半的片子
    for x in std::fs::read_dir(a.dir.join("thumbs")).into_iter().flatten().flatten() { if x.file_name().to_str().is_some_and(|n| n.starts_with('.')) { let _ = std::fs::remove_file(x.path()); } }
    // 先占住端口再干活：同一份数据不小心又开了一个服务时，后开的这个马上退出，不会去动前一个正在做的单子
    let l = tokio::net::TcpListener::bind(&addr).await.with_context(|| format!("端口 {addr} 打不开，可能已被占用"))?;
    { let a = a.clone(); let s = a.secret.iter().map(|b| format!("{b:02x}")).collect::<String>(); engine::watch(a, app::hash(&format!("engine-{s}")))?; } relay::stale(&a); relay::resume(&a); tokio::spawn(jobs::worker(a.clone())); tokio::spawn(live::worker(a.clone())); tokio::spawn(admin::worker(a.clone())); tokio::spawn(pay::worker(a.clone())); tokio::spawn(mini::worker(a.clone()));
    // 工作室的云端生成经这个只听本机的入口转到模型服务；工作室每次重启后重新写一遍设置
    if !a.engine.off { let l = tokio::net::TcpListener::bind(("127.0.0.1", a.engine.bridge)).await?; tokio::spawn(axum::serve(l, bridge::router(a.clone())).into_future()); let a = a.clone(); tokio::spawn(async move { let mut was = false; loop { let up = a.engine.up.load(std::sync::atomic::Ordering::Relaxed); if up && !was { relay::sync(&a).await } was = up; tokio::time::sleep(std::time::Duration::from_secs(2)).await } }); }
    if a.db().query_row("SELECT count(*) FROM users", [], |r| r.get::<_, i64>(0))? == 0 { tracing::info!("首次使用：打开网页，用初始化码 {} 建管理员", a.setup_code) }
    let api = api();
    let big = DefaultBodyLimit::disable();
    let r = Router::new().nest("/api", api.layer(middleware::from_fn_with_state(a.clone(), calm::calm)).layer(middleware::from_fn_with_state(a.clone(), admin::watch)).layer(DefaultBodyLimit::max(8 << 20)).route_layer(middleware::from_fn(|r: Request, n: Next| async move { let c = r.uri().path().ends_with("/assets") || r.method().is_safe(); let mut o = n.run(r).await; if !c && !o.headers().contains_key(header::CACHE_CONTROL) { o.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store")); } o })))
        .route("/studio/ipc", post(engine::call)).route("/studio/reply", post(engine::call)).route("/studio/events", get(engine::stream)).route("/studio/proto/{*p}", get(engine::stream)).route("/studio/upload/{id}/{name}", put(engine::upload)).route("/studio/download", get(engine::download)).route("/studio/", get(engine::page)).route("/studio", get(|| async { axum::response::Redirect::to("/studio/") })).route("/studio/{*p}", get(engine::page))
        .route("/ref/{n}", get(relay::serve_ref)).route("/m/{id}/{till}/{sig}", get(mini::file)).route("/live/{n}", get(live::serve)).route("/s/{t}", get(extra::watch)).route("/s/{t}/film.mp4", get(extra::watch_file)).fallback(page).layer(big).layer(middleware::from_fn(guard)).layer(tower_http::compression::CompressionLayer::new().compress_when(Squeeze)).with_state(a.clone());
    tracing::info!("一语成影已启动：http://{addr}");
    let (tx, rx) = tokio::sync::oneshot::channel::<()>();
    let serve = axum::serve(l, r).with_graceful_shutdown(async move { let mut t = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()).unwrap(); tokio::select! { _ = tokio::signal::ctrl_c() => {}, _ = t.recv() => {} } let _ = tx.send(()); });
    // 工作室页面会一直保持一条事件连接：最多再等几秒，不然永远停不下来
    tokio::select! { r = serve.into_future() => r?, _ = async { if rx.await.is_err() { std::future::pending::<()>().await } tokio::time::sleep(std::time::Duration::from_secs(4)).await } => {} } admin::flush(&a); Ok(())
}
