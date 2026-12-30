//! 管理后台：概览、生成记录、积分流水、充值订单、日志。只读为主，写操作都留下记录。谁能看哪一页在 staff.rs 里定。
use crate::app::*;
use crate::staff::{self, Desk};
use crate::{jobs, media, relay};
use axum::extract::{Json, Path as P, Query, Request, State};
use axum::http::{HeaderMap, Method, header};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use rusqlite::{OptionalExtension, params, types::Value as Sql};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::sync::Mutex;
use tower::ServiceExt;

pub const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS logs(id INTEGER PRIMARY KEY, at INT NOT NULL, level TEXT NOT NULL, kind TEXT NOT NULL, user TEXT NOT NULL, name TEXT NOT NULL, act TEXT NOT NULL, detail TEXT NOT NULL, ip TEXT NOT NULL, via TEXT NOT NULL, n INT NOT NULL DEFAULT 1, target TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS calls(id TEXT PRIMARY KEY, at INT NOT NULL, updated INT NOT NULL, user TEXT NOT NULL, project TEXT NOT NULL, kind TEXT NOT NULL, model TEXT NOT NULL, title TEXT NOT NULL, status TEXT NOT NULL, error TEXT NOT NULL, points INT NOT NULL);
CREATE TABLE IF NOT EXISTS wire(id INTEGER PRIMARY KEY, at INT NOT NULL, key TEXT NOT NULL, task TEXT NOT NULL, method TEXT NOT NULL, path TEXT NOT NULL, status INT NOT NULL, ms INT NOT NULL, req TEXT NOT NULL, res TEXT NOT NULL, error TEXT NOT NULL, urls TEXT NOT NULL, refs TEXT NOT NULL, n INT NOT NULL DEFAULT 1);
CREATE INDEX IF NOT EXISTS wire_key ON wire(key);
CREATE INDEX IF NOT EXISTS wire_task ON wire(task);
CREATE INDEX IF NOT EXISTS logs_at ON logs(at);
CREATE INDEX IF NOT EXISTS calls_at ON calls(at);
CREATE INDEX IF NOT EXISTS calls_user ON calls(user, at);
CREATE INDEX IF NOT EXISTS calls_project ON calls(project);
CREATE INDEX IF NOT EXISTS exports_user ON exports(user, created);
CREATE INDEX IF NOT EXISTS jobs_at ON jobs(created);
CREATE INDEX IF NOT EXISTS ledger_at ON ledger(at);
CREATE INDEX IF NOT EXISTS ledger_user ON ledger(user);
CREATE INDEX IF NOT EXISTS ledger_sum ON ledger(user, ref, delta);
CREATE INDEX IF NOT EXISTS assets_owner ON assets(owner);
";
const DAY: i64 = 86_400_000;
/// 日志留多久、每一类最多留多少条。分开算，谁也不能靠刷登录把管理操作挤掉
const KEEP: (i64, i64) = (90 * DAY, 50_000);

// ---------- 记日志 ----------
#[derive(Clone)] pub struct Log { at: i64, level: &'static str, kind: &'static str, user: String, name: String, act: String, detail: String, n: i64, target: String }
type Row = (Log, String, String);
#[derive(Clone, Default)] struct From_ { ip: String, via: &'static str }
tokio::task_local! { static FROM: From_; }
/// 程序自己的警告和报错先放在这里，由 worker 存进数据库
static SYSTEM: Mutex<Vec<Log>> = Mutex::new(vec![]);
fn cut(s: &str, n: usize) -> String { if s.chars().count() > n { s.chars().take(n).collect::<String>() + "…" } else { s.into() } }
/// 日志里不留密钥
fn clean(s: &str) -> String {
    static RE: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| regex::Regex::new(r#"(?i)(bearer\s+|\bkey\s+|(?:api[_-]?key|token|password|secret)["']?\s*[=:]\s*["']?)[^\s"',&]{6,}|\bsk-[A-Za-z0-9_-]{8,}"#).unwrap());
    cut(&RE.replace_all(s, "${1}***"), 600)
}
impl App {
    /// 只放进队列，不碰数据库：拿着数据库锁的地方也能调
    pub fn log(&self, level: &'static str, kind: &'static str, u: (&str, &str), act: &str, detail: impl AsRef<str>) { self.log_on(level, kind, u, act, detail, "") }
    fn log_on(&self, level: &'static str, kind: &'static str, u: (&str, &str), act: &str, detail: impl AsRef<str>, target: &str) {
        let f = FROM.try_with(|f| f.clone()).unwrap_or_default(); let mut q = self.logs.lock().unwrap_or_else(|e| e.into_inner());
        // 登录失败可能一秒来几千次：同一个人的并成一条，只加次数
        if merges(level, kind) && let Some(x) = q.iter_mut().find(|x| x.0.level == level && x.0.kind == kind && x.0.user == u.0 && x.0.act == act) { x.0.n += 1; x.0.at = now(); x.1 = f.ip; return }
        if q.len() < 5000 { q.push((Log { at: now(), level, kind, user: u.0.into(), name: cut(u.1, 40), act: act.into(), detail: clean(detail.as_ref()), n: 1, target: target.into() }, f.ip, f.via.into())) }
    }
    pub fn did(&self, u: &User, kind: &'static str, act: &str, detail: impl AsRef<str>) { self.log("info", kind, (&u.id, &u.name), act, detail) }
    /// 对另一个用户做的事：记下是谁，按那个人筛日志时也找得到
    pub fn did_to(&self, u: &User, target: &str, act: &str, detail: impl AsRef<str>) { self.log_on("info", "admin", (&u.id, &u.name), act, detail, target) }
}
fn merges(level: &str, kind: &str) -> bool { level == "warn" && kind == "login" }
fn put(a: &App, l: Vec<Row>) -> anyhow::Result<()> {
    if l.is_empty() { return Ok(()) } let mut db = a.db(); let tx = db.transaction()?;
    for (l, ip, via) in l {
        // 系统自己的提醒：同一句话一天里并成一条、记次数。连不上微信支付这类，每分钟都会说一遍
        if l.kind == "system" && tx.execute("UPDATE logs SET n=n+?,at=? WHERE id=(SELECT id FROM logs WHERE at>=? AND kind='system' AND level=? AND act=? AND detail=? ORDER BY id DESC LIMIT 1)", params![l.n, l.at, midnight(-480 * 60_000), l.level, l.act, l.detail])? > 0 { continue }
        if merges(l.level, l.kind) && tx.execute("UPDATE logs SET n=n+?,at=?,ip=? WHERE id=(SELECT id FROM logs WHERE at>=? AND kind=? AND level=? AND user=? AND act=? ORDER BY id DESC LIMIT 1)", params![l.n, l.at, ip, l.at - 600_000, l.kind, l.level, l.user, l.act])? > 0 { continue }
        tx.execute("INSERT INTO logs(at,level,kind,user,name,act,detail,ip,via,n,target) VALUES(?,?,?,?,?,?,?,?,?,?,?)", params![l.at, l.level, l.kind, l.user, l.name, l.act, l.detail, ip, via, l.n, l.target])?;
    }
    tx.commit()?; Ok(())
}
pub fn flush(a: &App) { let l = std::mem::take(&mut *a.logs.lock().unwrap_or_else(|e| e.into_inner())); if let Err(e) = put(a, l) { eprintln!("日志没有存上：{e:#}") } }
/// 同一句话在这一秒里报了很多遍，只留一条并写上次数
fn system(a: &App) {
    let l = std::mem::take(&mut *SYSTEM.lock().unwrap_or_else(|e| e.into_inner())); let mut out: Vec<Log> = vec![];
    for x in l { match out.iter_mut().find(|o| o.detail == x.detail && o.level == x.level) { Some(o) => o.n += 1, None => out.push(x) } }
    if let Err(e) = put(a, out.into_iter().map(|l| (l, String::new(), String::new())).collect()) { eprintln!("日志没有存上：{e:#}") }
}
fn prune(a: &App) -> anyhow::Result<()> {
    let t = now(); let db = a.db(); db.execute("DELETE FROM logs WHERE at<?", [t - KEEP.0])?; for (k, _) in LOG_KINDS { db.execute("DELETE FROM logs WHERE kind=?1 AND id<=(SELECT id FROM logs WHERE kind=?1 ORDER BY id DESC LIMIT 1 OFFSET ?2)", params![k, KEEP.1])?; }
    // 配音、配乐和音效有人一直等着（extra::carry），由它来定
    db.execute("UPDATE calls SET status='failed',error='一直没有等到结果',updated=? WHERE status='running' AND at<? AND kind NOT IN ('voice','music','fx')", [t, t - DAY])?;
    // 交出去过的单子留一个月，凭编号随时能把结果取回来；请求的原样内容只在没有下文时用得着，七天后清掉
    db.execute("DELETE FROM sent WHERE at<? AND (task<>'' OR error<>'')", [t - 30 * DAY])?; db.execute("UPDATE sent SET body='' WHERE at<? AND body<>'' AND (task<>'' OR error<>'')", [t - 7 * DAY])?; db.execute("DELETE FROM wire WHERE at<? OR id<=coalesce((SELECT id FROM wire ORDER BY id DESC LIMIT 1 OFFSET 20000),0)", [t - KEEP.0])?; Ok(())
}
/// 工作室没再来问的那些（引擎重启、页面关了），自己去模型服务问一声，别让它们一直挂着
async fn settle(a: &App) {
    let l: Vec<String> = { let db = a.db(); db.prepare("SELECT id FROM calls WHERE status='running' AND at<? AND kind IN ('s_video','s_edit','s_upscale','s_audio','s_image') ORDER BY at DESC LIMIT 20").and_then(|mut s| s.query_map([now() - 600_000], |r| r.get(0))?.collect()).unwrap_or_default() };
    for id in l { let _ = tokio::time::timeout(std::time::Duration::from_secs(10), crate::bridge::state(a, &id)).await; }
}
/// 重启前没等到结果的：配音、配乐和音效交出去过的接着等，做好了照样入库；还没有交出去的不会再有结果，花掉的积分退回去。写文字的也是
fn cut_off(a: &S) -> Vec<impl Future<Output = ()> + Send + 'static + use<>> {
    let l: Vec<(String, String, String, i64)> = { let db = a.db(); db.prepare("SELECT id,user,kind,points FROM calls WHERE status='running' AND kind IN ('voice','music','fx','text')").and_then(|mut q| q.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?.collect()).unwrap_or_default() };
    let mut on = vec![]; for (id, user, kind, points) in l { if let Some(f) = crate::extra::resume(a, &id) { on.push(f); continue } let back = points > 0 && crate::extra::give_back(a, &user, &crate::extra::bill(&kind, &id)).unwrap_or(false); ended(a, &id, Err(if back { "做到一半服务重启了，积分已退回" } else { "做到一半服务重启了" })) } on
}
/// 接着等的那些，座位在这里就占上，赶在有人能点之前
pub fn worker(a: S) -> impl Future<Output = ()> + Send + 'static {
    let on = cut_off(&a);
    async move { for f in on { tokio::spawn(f); } let mut n = 0u32; loop { flush(&a); system(&a); if n % 600 == 0 { settle(&a).await; relay::forget(&a); if let Err(e) = prune(&a) { eprintln!("旧日志没有清掉：{e:#}") } } n = n.wrapping_add(1); tokio::time::sleep(std::time::Duration::from_secs(1)).await } }
}
/// 把 warn 和 error 也留一份给后台看
pub struct Tap;
impl<T: tracing::Subscriber> tracing_subscriber::Layer<T> for Tap {
    fn on_event(&self, e: &tracing::Event<'_>, _: tracing_subscriber::layer::Context<'_, T>) {
        let level = match *e.metadata().level() { tracing::Level::ERROR => "error", tracing::Level::WARN => "warn", _ => return };
        struct V(String); impl tracing::field::Visit for V { fn record_debug(&mut self, f: &tracing::field::Field, v: &dyn std::fmt::Debug) { use std::fmt::Write; if f.name() == "message" { let _ = write!(self.0, "{v:?}"); } else { let _ = write!(self.0, " {}={v:?}", f.name()); } } }
        let mut v = V(String::new()); e.record(&mut v); let act = if e.metadata().target().contains("engine") { "工作室引擎" } else { "网站服务" };
        let mut q = SYSTEM.lock().unwrap_or_else(|e| e.into_inner()); if q.len() < 1000 { q.push(Log { at: now(), level, kind: "system", user: String::new(), name: String::new(), act: act.into(), detail: clean(v.0.trim()), n: 1, target: String::new() }) }
    }
}
/// 反向代理写的来访地址。X-Forwarded-For 前面几段是访客自己能编的，只信最后一段
pub fn ip(h: &HeaderMap) -> String { let g = |k: &str| h.get(k).and_then(|v| v.to_str().ok()); g("x-real-ip").or_else(|| g("x-forwarded-for").and_then(|v| v.rsplit(',').next())).and_then(|v| v.trim().parse::<std::net::IpAddr>().ok()).map(|x| x.to_string()).unwrap_or_default() }
/// 哪些操作值得记：名称，以及是不是后台的事。用户管理和登录在各自的函数里记，写得更细
fn label(m: &Method, p: &[&str], q: &str) -> Option<(&'static str, &'static str)> {
    let has = |k: &str| q.split('&').any(|x| x.split('=').next() == Some(k));
    Some(match (m.as_str(), p) {
        ("POST", ["projects"] | ["start"]) => ("work", "新建影片"), ("DELETE", ["projects", _]) => ("work", if has("purge") { "彻底删除影片" } else if has("restore") { "从回收站恢复影片" } else { "把影片放进回收站" }),
        ("POST", ["projects", _, "fork"]) => ("work", "另存影片"), ("POST", ["projects", _, "versions", _, "restore"]) => ("work", "恢复旧版本"), ("DELETE", ["assets", _]) if has("confirm") => ("work", "删除素材"),
        ("POST", ["jobs"]) => ("work", "确认生成"), ("POST", ["jobs", _, "cancel"]) => ("work", "取消生成"), ("POST", ["exports"]) => ("work", "开始导出"), ("POST", ["exports", _, "share"]) => ("work", "打开分享链接"), ("DELETE", ["exports", _, "share"]) => ("work", "关闭分享链接"),
        ("POST", ["mini", "shoot"]) => ("work", "确认生成"), ("POST", ["mini", "films", _, "drop"]) => ("work", "彻底删除影片"), ("POST", ["mini", "films", _, "stop"]) => ("work", "取消生成"),
        ("PUT", ["relay"]) => ("admin", "修改模型服务设置"), ("PUT", ["admin", "pay"]) => ("admin", "修改微信支付设置"), ("POST", ["pay"]) => ("work", "下充值单"), ("POST", ["live"]) => ("admin", "制作活的画面"), ("DELETE", ["live"]) => ("admin", if has("clips") { "撤掉活的画面" } else { "停下排队的活的画面" }),
        ("PUT", ["terms"]) => ("admin", "保存词条草稿"), ("POST", ["terms", _, "publish"]) => ("admin", "发布词条"), ("PUT", ["styles"]) => ("admin", "保存画风"), ("POST", ["styles", _, "image"]) => ("admin", "更换画风封面"), _ => return None,
    })
}
pub async fn watch(State(a): State<S>, r: Request, next: Next) -> Response {
    let act = r.extensions().get::<Acting>().map(|x| x.0.clone()); let f = From_ { ip: if act.is_some() { String::new() } else { ip(r.headers()) }, via: if act.is_some() { "助手" } else { "" } };
    let path = r.uri().path().to_string(); let p: Vec<&str> = path.trim_matches('/').split('/').collect(); let l = label(r.method(), &p, r.uri().query().unwrap_or(""));
    let u = l.and_then(|_| act.or_else(|| caller(&a, r.headers())));
    // 删除以后就查不到名字了，所以先取；只取本人的，别人的影片名不会因为一次被拒绝的请求进到记录里
    let what = match (&u, &p[..]) { (Some(u), ["projects", id, ..]) => a.db().query_row("SELECT title FROM projects WHERE id=? AND owner=?", [*id, &u.id], |r| r.get::<_, String>(0)).optional().ok().flatten().map(|t| format!("《{t}》")).unwrap_or_default(), (Some(_), ["terms" | "styles", id, ..]) => id.to_string(), _ => String::new() };
    let a2 = a.clone(); FROM.scope(f, async move { let o = next.run(r).await; if let (Some((k, act)), Some(u)) = (l, u) && o.status().is_success() { a2.did(&u, k, act, what) } o }).await
}

// ---------- 没有任务单的生成：配音、音效、工作室 ----------
pub struct Call<'a> { pub id: &'a str, pub user: &'a str, pub project: &'a str, pub kind: &'a str, pub model: &'a str, pub title: &'a str, pub points: i64 }
/// 写文字的，同一个编号可能要问好几次（那边正忙、服务重启过）：再问的时候接着算那一条，别一直写着头一次的失败
pub fn began(a: &App, c: Call) { let t = now(); if let Err(e) = a.db().execute("INSERT INTO calls VALUES(?,?,?,?,?,?,?,?,'running','',?) ON CONFLICT(id) DO UPDATE SET status='running',error='',updated=excluded.updated WHERE status='failed' AND kind='text'", params![c.id, t, t, c.user, c.project, c.kind, c.model, cut(c.title, 200), c.points]) { eprintln!("生成记录没有存上：{e}") } }
pub fn ended(a: &App, id: &str, r: Result<(), &str>) { let (s, e) = match r { Ok(()) => ("done", ""), Err(e) => ("failed", e) }; if let Err(e) = a.db().execute("UPDATE calls SET status=?,error=?,updated=?,points=CASE WHEN ?1='failed' THEN 0 ELSE points END WHERE id=? AND status='running'", params![s, clean(e), now(), id]) { eprintln!("生成记录没有存上：{e}") } }

/// 做好了。和别的改动写在同一次事务里
pub fn done_in(db: &rusqlite::Connection, id: &str) -> anyhow::Result<()> { db.execute("UPDATE calls SET status='done',error='',updated=? WHERE id=? AND status='running'", params![now(), id])?; Ok(()) }

// ---------- 和模型服务的每一次往来 ----------
/// key 是这条生成的编号（提交时的幂等键），task 是模型服务给的任务号
pub struct Wire<'a> { pub key: &'a str, pub task: &'a str, pub path: &'a str, pub body: Option<&'a Value>, pub at: i64, pub r: Result<(u16, &'a Value), &'a str>, pub urls: &'a [String] }
/// 按字段处理，提示词里的普通字不会被误伤，出来的还是完整的 JSON：密钥抹掉，网址去掉带签名的尾巴，太长的和内嵌的文件截短
fn brief(v: &Value, max: usize) -> Value {
    static RE: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| regex::Regex::new(r"(?i)(\bbearer\s+)[A-Za-z0-9._~+/=-]{12,}|\bsk-[A-Za-z0-9_-]{16,}").unwrap());
    let hush = |k: &str| { let k = k.to_lowercase().replace(['-', '_'], ""); ["apikey", "token", "accesstoken", "password", "secret", "authorization"].contains(&&k[..]) };
    match v {
        Value::String(s) if s.starts_with("data:") => json!(format!("{}…（内嵌文件，已省略）", s.chars().take(40).collect::<String>())),
        Value::String(s) if s.starts_with("http") && !s.contains(char::is_whitespace) && s.contains('?') => json!(format!("{}?…", s.split('?').next().unwrap_or(""))),
        Value::String(s) => json!(RE.replace_all(&cut(s, max), "${1}***")), Value::Array(l) => l.iter().take(200).map(|v| brief(v, max)).collect(),
        Value::Object(o) => Value::Object(o.iter().map(|(k, v)| (k.clone(), if v.is_string() && hush(k) { json!("***") } else { brief(v, max) })).collect()), v => v.clone(),
    }
}
fn text_of(v: &Value) -> String { let mut t = String::new(); for max in [12_000, 2_000, 200] { t = brief(v, max).to_string(); if t.len() < 120_000 { return t } } cut(&t, 40_000) }
/// 请求里用到的参考素材：本站 /ref/ 下的文件名
fn refs_in(v: &Value, out: &mut Vec<String>) {
    match v { Value::String(s) => if let Some((_, n)) = s.rsplit_once("/ref/") && s.starts_with("http") && n.len() < 60 && n.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'.') && !out.iter().any(|x| x == n) { out.push(n.into()) }, Value::Array(l) => l.iter().for_each(|x| refs_in(x, out)), Value::Object(o) => o.values().for_each(|x| refs_in(x, out)), _ => {} }
}
pub fn wire(a: &App, w: Wire) {
    let (status, res, error) = match w.r { Ok((c, v)) => (c, text_of(v), String::new()), Err(e) => (0, String::new(), clean(e)) }; let ms = now() - w.at; let bad = status == 0 || status >= 400; let urls = json!(w.urls).to_string();
    let r = if let Some(b) = w.body { let mut refs = vec![]; refs_in(b, &mut refs); let (req, refs) = (text_of(b), json!(refs).to_string()); let db = a.db();
        // 没等到回话、拿同一个编号接着问的，还是那一单：留最后一次的结果，记上一共问了几次
        match db.execute("UPDATE wire SET task=?,status=?,ms=?-at,res=?,error=?,urls=?,n=n+1 WHERE key=? AND method='POST' AND path=?", params![w.task, status, now(), res, error, urls, w.key, w.path]) { Ok(0) => db.execute("INSERT INTO wire(at,key,task,method,path,status,ms,req,res,error,urls,refs) VALUES(?,?,?,'POST',?,?,?,?,?,?,?,?)", params![w.at, w.key, w.task, w.path, status, ms, req, res, error, urls, refs]), r => r } }
        // 查进度会查很多次：正常的留最近一次，出错的也留最近一次，各记次数
        else { let db = a.db(); match db.execute("UPDATE wire SET at=?,status=?,ms=?,res=?,error=?,urls=?,n=n+1 WHERE task=? AND method='GET' AND (status=0 OR status>=400)=?", params![w.at, status, ms, res, error, urls, w.task, bad]) { Ok(0) => db.execute("INSERT INTO wire(at,key,task,method,path,status,ms,req,res,error,urls,refs) VALUES(?1,coalesce((SELECT key FROM wire WHERE task=?2 AND method='POST' LIMIT 1),''),?2,'GET',?3,?4,?5,'',?6,?7,?8,'[]')", params![w.at, w.task, w.path, status, ms, res, error, urls]), r => r } };
    if let Err(e) = r { eprintln!("模型调用记录没有存上：{e}") }
}
/// 一条生成记录对应的往来，按先后排
fn wires(a: &App, id: &str) -> R<Vec<Value>> {
    let db = a.db(); let bare = id.strip_prefix("x_").unwrap_or(id); let task = id.strip_prefix("v_").or(id.strip_prefix("a_")).unwrap_or("");
    let mut s = db.prepare("SELECT at,method,path,status,ms,req,res,error,urls,refs,n FROM wire WHERE key=?1 OR (key>?1||'-' AND key<?1||'.') OR (?2<>'' AND task=?2) OR task IN (SELECT external FROM segments WHERE id=?1 AND external<>'') ORDER BY method DESC,id LIMIT 60")?;
    Ok(s.query_map([bare, task], |r| { let j = |i: usize| -> rusqlite::Result<Value> { Ok(serde_json::from_str(&r.get::<_, String>(i)?).unwrap_or_default()) }; Ok(json!({"at": r.get::<_, i64>(0)?, "method": r.get::<_, String>(1)?, "path": r.get::<_, String>(2)?, "status": r.get::<_, i64>(3)?, "ms": r.get::<_, i64>(4)?, "req": r.get::<_, String>(5)?, "res": r.get::<_, String>(6)?, "error": r.get::<_, String>(7)?, "urls": j(8)?, "refs": j(9)?, "n": r.get::<_, i64>(10)?})) })?.collect::<Result<_, _>>()?)
}
fn urls_of(l: &[Value]) -> Vec<String> { let mut o: Vec<String> = vec![]; for u in l.iter().flat_map(|w| w["urls"].as_array().into_iter().flatten()).filter_map(|u| u.as_str()) { if !o.iter().any(|x| x == u) { o.push(u.into()) } } o }
/// 参考素材：做镜头和图片的留着原文件，工作室的只有临时链接（三天后清掉）
fn inputs(a: &App, id: &str, l: &[Value]) -> R<Vec<(String, Option<std::path::PathBuf>)>> {
    let p: Option<String> = a.db().query_row("SELECT payload FROM segments WHERE id=?", [id], |r| r.get(0)).optional()?;
    if let Some(p) = p { let p: Value = serde_json::from_str(&p).unwrap_or_default(); return Ok(p["refs"].as_array().into_iter().flatten().map(|r| (r[1].as_str().unwrap_or("参考图").into(), media::file_of(a, r[0].as_str().unwrap_or("")))).collect()) }
    Ok(l.iter().flat_map(|w| w["refs"].as_array().into_iter().flatten()).filter_map(|x| x.as_str()).fold(vec![], |mut o: Vec<&str>, x| { if !o.contains(&x) { o.push(x) } o }).into_iter().map(|n| (String::new(), Some(a.dir.join("refs").join(n)).filter(|f| f.is_file()))).collect())
}
fn sort_of(f: &std::path::Path) -> String { mime_guess::from_path(f).first_raw().map(|m| m.split('/').next().unwrap_or("").to_string()).unwrap_or_default() }

// ---------- 按模型统计 ----------
/// 画图的任务单里记的是模型名字，别处记的是编号：同一个模型并成一行，编号优先
fn usage(a: &App, q: &HashMap<String, String>) -> R<Vec<Value>> {
    #[derive(Default)] struct Use { id: String, kinds: Vec<String>, users: std::collections::HashSet<String>, n: [i64; 6], last: i64, ms: i64, timed: i64 }
    let mut w = Where::new(); w.eq("user", q.get("user")).since(q); let names = jobs::names(a); let mut m: HashMap<String, Use> = HashMap::new(); let db = a.look();
    let mut s = db.prepare(&format!("SELECT model,kind,user,count(*),sum(status='done'),sum(status='failed'),sum(status='running'),sum(points),sum(status='cancelled'),max(at),sum(CASE WHEN status='done' AND updated>at THEN updated-at ELSE 0 END),sum(status='done' AND updated>at) FROM {RECORDS} WHERE model NOT IN ('','preview') AND {} GROUP BY model,kind,user", w.text()))?; let mut l = s.query(rusqlite::params_from_iter(&w.args))?;
    while let Some(r) = l.next()? {
        let id: String = r.get(0)?; let name = names(&id); let u = m.entry(name.clone()).or_default(); if u.id.is_empty() || id != name { u.id = id } let k = named(&KINDS, &r.get::<_, String>(1)?); if !u.kinds.contains(&k) { u.kinds.push(k) } let who: String = r.get(2)?; if !who.is_empty() { u.users.insert(who); }
        for i in 0..6 { u.n[i] += r.get::<_, i64>(3 + i)? } u.last = u.last.max(r.get(9)?); u.ms += r.get::<_, i64>(10)?; u.timed += r.get::<_, i64>(11)?;
    }
    let mut o: Vec<(String, Use)> = m.into_iter().collect(); o.sort_by(|a, b| b.1.n[0].cmp(&a.1.n[0]).then(a.0.cmp(&b.0)));
    Ok(o.into_iter().map(|(name, u)| json!({"name": name, "id": u.id, "kinds": u.kinds, "calls": u.n[0], "done": u.n[1], "failed": u.n[2], "running": u.n[3], "points": u.n[4], "cancelled": u.n[5], "last": u.last, "users": u.users.len(), "ms": if u.timed > 0 { u.ms / u.timed } else { 0 }})).collect())
}
pub async fn models(Desk(_): Desk<{ staff::MODELS }>, State(a): State<S>, Query(q): Q) -> R { Ok(Json(json!(usage(&a, &q)?))) }

// ---------- 查 ----------
pub type Q = Query<HashMap<String, String>>;
pub struct Where { sql: Vec<String>, args: Vec<Sql> }
impl Where {
    pub fn new() -> Self { Where { sql: vec!["1".into()], args: vec![] } }
    pub fn eq(&mut self, col: &str, v: Option<&String>) -> &mut Self { if let Some(v) = v.filter(|v| !v.is_empty()) { self.sql.push(format!("{col}=?")); self.args.push(v.clone().into()) } self }
    /// 只看哪几天的，见 span
    pub fn since(&mut self, q: &HashMap<String, String>) -> &mut Self { let (from, to) = span(q); if let Some(d) = from { self.and("at>=?", d * DAY + tz(q)); } if let Some(d) = to { self.and("at<?", (d + 1) * DAY + tz(q)); } self }
    /// 一个条件和它的数
    pub fn and(&mut self, sql: &str, v: i64) -> &mut Self { self.sql.push(sql.into()); self.args.push(v.into()); self }
    /// 空格隔开的几个词都要找到，各自落在哪一列都行；书名号不算
    pub fn find(&mut self, cols: &[&str], v: Option<&String>) -> &mut Self { for v in words(v.map_or("", |v| v)) { self.sql.push(format!("({})", cols.iter().map(|c| format!("instr(lower(coalesce({c},'')),?)>0")).collect::<Vec<_>>().join(" OR "))); for _ in cols { self.args.push(v.to_lowercase().into()) } } self }
    fn text(&self) -> String { self.sql.join(" AND ") }
}
fn words(t: &str) -> impl Iterator<Item = &str> { t.split(|c: char| c.is_whitespace() || c == '《' || c == '》').filter(|v| !v.is_empty()).take(8) }
pub fn tz(q: &HashMap<String, String>) -> i64 { q.get("tz").and_then(|x| x.parse::<i64>().ok()).filter(|x| x.abs() <= 840).unwrap_or(-480) * 60_000 }
pub fn midnight(tz: i64) -> i64 { let t = now() - tz; t - t.rem_euclid(DAY) + tz }
/// 从 1970-01-01 数起的第几天，和年月日互换
fn civil(d: i64) -> (i64, i64, i64) { let z = d + 719_468; let era = z.div_euclid(146_097); let doe = z.rem_euclid(146_097); let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365; let doy = doe - (365 * yoe + yoe / 4 - yoe / 100); let mp = (5 * doy + 2) / 153; let m = if mp < 10 { mp + 3 } else { mp - 9 }; (yoe + era * 400 + i64::from(m <= 2), m, doy - (153 * mp + 2) / 5 + 1) }
fn day_no(y: i64, m: i64, d: i64) -> i64 { let y = y - i64::from(m <= 2); let era = y.div_euclid(400); let yoe = y - era * 400; let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1; era * 146_097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719_468 }
/// 查哪一段时间，按来访者的时区算。days：数字是最近几天（1 是今天），w1 上周（周一到周日），m0 本月，m1 上月，“2026-12-01~2026-12-29”是自己选的，两头都算在内，空着的那一头不限。
/// 给出头一天和末一天是从 1970 年数起的第几天；认不出来的当作不限
fn span(q: &HashMap<String, String>) -> (Option<i64>, Option<i64>) {
    let today = (now() - tz(q)).div_euclid(DAY); let (y, m, _) = civil(today); let first = day_no(y, m, 1);
    let day = |t: &str| match t.split('-').map(|x| x.parse::<i64>().unwrap_or(-1)).collect::<Vec<_>>()[..] { [y, m, d] if (1970..=9999).contains(&y) && (1..=12).contains(&m) && (1..=31).contains(&d) => Some(day_no(y, m, d)), _ => None };
    match q.get("days").map_or("", |x| x) {
        "w1" => { let mon = today - (today + 3).rem_euclid(7); (Some(mon - 7), Some(mon - 1)) }
        "m0" => (Some(first), Some(today)), "m1" => { let (y, m, _) = civil(first - 1); (Some(day_no(y, m, 1)), Some(first - 1)) }
        v => match v.split_once('~') { Some((a, b)) => match (day(a), day(b)) { (Some(a), Some(b)) => (Some(a.min(b)), Some(a.max(b))), x => x }, None => v.parse::<i64>().ok().filter(|d| (1..=3650).contains(d)).map_or((None, None), |n| (Some(today - n + 1), Some(today))) }
    }
}
pub const PAGE: i64 = 40;
/// 用在生成上的积分：扣的减去退的，管理员调整的不算
pub const SPENT: &str = "(delta<0 OR ref LIKE 'refund-%') AND ref NOT LIKE 'grant-%'";
/// 退回的积分记在当初扣积分的那一天（at，存在 born 里），不然隔天退回会让当天变成负数；real 是这一笔真正发生的时候，只会比 at 晚，按天筛的时候两个都写上，不用把全部流水翻一遍
const SPENDING: &str = "(SELECT id,user,delta,reason,ref,at AS real,CASE WHEN born>0 THEN born WHEN ref LIKE 'refund-%' THEN coalesce((SELECT j.created FROM segments s JOIN jobs j ON j.id=s.job WHERE s.id=substr(l.ref,8)),(SELECT o.at FROM ledger o WHERE o.ref=substr(l.ref,8)),at) ELSE at END AS at FROM ledger l WHERE (delta<0 OR ref LIKE 'refund-%') AND ref NOT LIKE 'grant-%')";
/// 一页一页地给；带 csv 就把筛出来的都导成表格（最多 2 万行）
pub fn list(a: &App, q: &HashMap<String, String>, from: &str, w: Where, cols: &[&str], order: &str) -> R<(Vec<Value>, i64)> { list_by(a, q, from, from, w, cols, order) }
/// 同上。排序要用的合计很费时间，数一共有几条时用不着它：light 是不带合计的那一份
pub fn list_by(a: &App, q: &HashMap<String, String>, light: &str, from: &str, w: Where, cols: &[&str], order: &str) -> R<(Vec<Value>, i64)> {
    let db = a.look(); let total: i64 = db.query_row(&format!("SELECT count(*) FROM {light} WHERE {}", w.text()), rusqlite::params_from_iter(&w.args), |r| r.get(0))?;
    let (n, skip) = if q.contains_key("csv") { (20_000, 0) } else { (PAGE, q.get("page").and_then(|p| p.parse::<i64>().ok()).unwrap_or(1).clamp(1, 1_000_000).saturating_sub(1) * PAGE) };
    // 生成记录有几十万条的时候：先只认出这一页是哪几条，再取它们的内容，不用把每一条的积分都算一遍
    let (on, args, cut) = if from == RECORDS && n == PAGE { let ids: Vec<Sql> = db.prepare(&format!("SELECT id FROM {from} WHERE {} ORDER BY {order} LIMIT {n} OFFSET {skip}", w.text()))?.query_map(rusqlite::params_from_iter(&w.args), |r| r.get(0))?.collect::<Result<_, _>>()?; if ids.is_empty() { return Ok((vec![], total)) } (format!("id IN ({})", vec!["?"; ids.len()].join(",")), ids, String::new()) } else { (w.text(), w.args, format!(" LIMIT {n} OFFSET {skip}")) };
    let mut s = db.prepare(&format!("SELECT {} FROM {from} WHERE {on} ORDER BY {order}{cut}", cols.join(",")))?;
    let v = s.query_map(rusqlite::params_from_iter(&args), |r| { let mut o = serde_json::Map::new(); for (i, c) in cols.iter().enumerate() { let k = c.rsplit(" AS ").next().unwrap(); o.insert(k.into(), match r.get::<_, Sql>(i)? { Sql::Integer(n) => json!(n), Sql::Text(t) => json!(t), Sql::Real(f) => json!(f), _ => Value::Null }); } Ok(Value::Object(o)) })?.collect::<Result<_, _>>()?; Ok((v, total))
}
pub fn time(ms: i64, tz: i64) -> String { let s = (ms - tz).div_euclid(1000); let ((y, m, d), s) = (civil(s.div_euclid(86400)), s.rem_euclid(86400)); format!("{y:04}-{m:02}-{d:02} {:02}:{:02}:{:02}", s / 3600, s / 60 % 60, s % 60) }
/// 表格软件会把 = + - @ 开头的格子当公式算，前面加一个撇号；长串数字（微信支付单号有 28 位）会变成 4.2E+27、末几位丢掉，后面跟一个制表符，它就当文字存着
fn cell(v: &Value) -> String { let s = match v { Value::String(s) => if s.starts_with(['=', '+', '-', '@', '\t', '\r']) { format!("'{s}") } else if s.len() > 11 && s.bytes().all(|b| b.is_ascii_digit()) { format!("{s}\t") } else { s.clone() }, Value::Null => String::new(), v => v.to_string() }; format!("\"{}\"", s.replace('"', "\"\"")) }
/// 表格的文件名写明是哪张表、谁的、哪几天，交给对账的人不用打开就知道
fn sheet(a: &App, q: &HashMap<String, String>, name: &str) -> String {
    let d = |n: i64| { let (y, m, d) = civil(n); format!("{y:04}-{m:02}-{d:02}") }; let who = q.get("user").filter(|u| !u.is_empty()).and_then(|u| name_of(a, u).ok()).map(|n| format!(" {n}")).unwrap_or_default();
    let when = match span(q) { (Some(a), Some(b)) if a == b => d(a), (Some(a), Some(b)) => format!("{} 至 {}", d(a), d(b)), (Some(a), None) => format!("{} 起", d(a)), (None, Some(b)) => format!("到 {}", d(b)), _ => format!("到 {}", d((now() - tz(q)).div_euclid(DAY))) };
    format!("{name}{who} {when}.csv").chars().map(|c| if c.is_control() || "/\\:*?\"<>|".contains(c) { '_' } else { c }).collect()
}
pub fn csv(a: &App, q: &HashMap<String, String>, name: &str, head: &[(&str, &str)], rows: &[Value]) -> Response {
    let tz = tz(q);
    let mut o = String::from("\u{feff}") + &head.iter().map(|h| cell(&json!(h.1))).collect::<Vec<_>>().join(",") + "\r\n";
    for r in rows { o += &head.iter().map(|h| if h.0 == "at" { cell(&json!(time(r["at"].as_i64().unwrap_or(0), tz))) } else { cell(&r[h.0]) }).collect::<Vec<_>>().join(","); o += "\r\n" }
    crate::engine::attach(([(header::CONTENT_TYPE, "text/csv; charset=utf-8")], o).into_response(), &sheet(a, q, name))
}

pub const KINDS: [(&str, &str); 15] = [("video", "视频"), ("redo", "重做片段"), ("trial", "试拍"), ("image", "图片"), ("export", "导出"), ("voice", "配音"), ("music", "配乐"), ("fx", "音效"), ("text", "文本"), ("s_image", "工作室图片"), ("s_video", "工作室视频"), ("s_edit", "工作室改视频"), ("s_upscale", "工作室放大"), ("s_audio", "工作室声音"), ("preview", "分镜预演")];
const STATES: [(&str, &str); 4] = [("running", "进行中"), ("done", "完成"), ("failed", "失败"), ("cancelled", "已取消")];
fn named(l: &[(&str, &str)], k: &str) -> String { l.iter().find(|x| x.0 == k).map_or(k, |x| x.1).into() }
/// 三处记录合成一张表。排队、提交、核对都算进行中，细的状态留在 stage。没做成、后来重做补上的，记的是它自己的结果（was）：重做的那一条另算
const RECORDS: &str = "(SELECT x.*,u.name AS name,p.title AS film FROM (
 SELECT s.id AS id,s.idx AS idx,j.created AS at,s.updated AS updated,j.user AS user,j.project AS project,CASE WHEN j.model='preview' THEN 'preview' ELSE j.kind END AS kind,j.model AS model,s.title AS title,CASE WHEN s.was<>'' THEN s.was ELSE s.status END AS stage,CASE WHEN s.was<>'' THEN s.was WHEN s.status IN ('done','failed','cancelled') THEN s.status ELSE 'running' END AS status,CASE WHEN s.was<>'' THEN s.why ELSE s.error END AS error,CASE WHEN s.was<>'' OR s.status IN ('failed','cancelled') OR EXISTS(SELECT 1 FROM ledger l WHERE l.ref='refund-'||s.id) THEN 0 ELSE s.points END AS points,CASE WHEN s.asset<>'' AND s.was='' THEN 1 ELSE 0 END AS file FROM segments s JOIN jobs j ON j.id=s.job
 UNION ALL SELECT id,0,created,created,user,project,'export','','导出成片',status,CASE WHEN status IN ('done','failed') THEN status ELSE 'running' END,error,0,CASE WHEN status='done' THEN 1 ELSE 0 END FROM exports
 UNION ALL SELECT id,0,at,updated,user,project,kind,model,title,status,status,error,points,0 FROM calls) x LEFT JOIN users u ON u.id=x.user LEFT JOIN projects p ON p.id=x.project)";
pub async fn records(Desk(_): Desk<{ staff::RECORDS }>, State(a): State<S>, Query(q): Q) -> R<Response> {
    let mut w = Where::new(); w.eq("user", q.get("user")).eq("project", q.get("film")).eq("kind", q.get("kind")).eq("status", q.get("status")).since(&q).find(&["title", "film", "name", "error", "model"], q.get("q")); if let Some(m) = q.get("model").filter(|m| !m.is_empty()) { let l = jobs::same(&a, m); w.sql.push(format!("model IN ({})", vec!["?"; l.len()].join(","))); w.args.extend(l.into_iter().map(Into::into)) }
    // 从概览“为什么没做成”点进来的：只看这一种原因
    match q.get("why").map_or("", |x| x) { "" => {} UNSAID => w.sql.push("error=''".into()), _ => { w.find(&["error"], q.get("why")); } }
    // 只要做成了、有画面的：配音、配乐再多也挤不掉
    if q.contains_key("pics") { w.and("file=?", 1); w.sql.push("status='done' AND kind<>'export'".into()) }
    let (mut v, total) = list(&a, &q, RECORDS, w, &["id", "at", "updated", "user", "name", "film", "kind", "model", "title", "stage", "status", "error", "points", "file"], "at DESC,idx,id DESC")?; let m = jobs::names(&a); if !q.contains_key("csv") { parts(&a, &mut v)? }
    for x in &mut v { let id = x["model"].as_str().unwrap_or("").to_string(); x["model"] = json!(m(&id)); x["kind_name"] = json!(named(&KINDS, x["kind"].as_str().unwrap_or(""))); x["status_name"] = json!(named(&STATES, x["status"].as_str().unwrap_or(""))) }
    if q.contains_key("csv") { for x in &mut v { if x["name"].is_null() { x["name"] = json!(if x["kind"].as_str().is_some_and(|k| k.starts_with("s_")) { "工作室" } else { "已删除的用户" }) } } }
    if q.contains_key("csv") { return Ok(csv(&a, &q, "生成记录", &[("at", "时间"), ("name", "用户"), ("kind_name", "类型"), ("film", "影片"), ("title", "内容"), ("model", "模型"), ("status_name", "结果"), ("points", "积分"), ("error", "原因")], &v)) }
    Ok(Json(json!({"items": v, "total": total, "size": PAGE, "kinds": KINDS})).into_response())
}
/// 一单里有好几段的，写明这一条是第几段
fn parts(a: &App, v: &mut [Value]) -> R<()> {
    let db = a.look(); let mut s = db.prepare("SELECT s.idx+1,(SELECT count(*) FROM segments x WHERE x.job=s.job) FROM segments s WHERE s.id=?")?;
    for x in v.iter_mut() { if let Some((i, n)) = s.query_row([x["id"].as_str().unwrap_or("")], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?))).optional()? && n > 1 { x["part"] = json!(i) } } Ok(())
}
pub async fn record(Desk(me): Desk<{ staff::RECORDS }>, State(a): State<S>, P(id): P<String>) -> R {
    let mut w = Where::new(); w.eq("id", Some(&id)); let (v, _) = list(&a, &HashMap::new(), RECORDS, w, &["id", "at", "updated", "user", "name", "film", "kind", "model", "title", "stage", "status", "error", "points", "file"], "at")?;
    let mut v = v; parts(&a, &mut v)?; let mut v = v.into_iter().next().ok_or_else(gone)?; let m = v["model"].as_str().unwrap_or("").to_string(); v["model"] = json!(jobs::names(&a)(&m)); v["model_id"] = json!(m); v["kind_name"] = json!(named(&KINDS, v["kind"].as_str().unwrap_or("")));
    v["back"] = json!(a.look().query_row("SELECT delta FROM ledger WHERE ref IN ('refund-'||?1,'refund-dub-'||?1,'refund-snd-'||?1)", [&id], |r| r.get::<_, i64>(0)).optional()?);
    let s: Option<(String, String, String, i64, i64, bool)> = a.db().query_row("SELECT s.payload,s.external,s.note,s.start_ms,s.end_ms,s.was<>'' FROM segments s WHERE s.id=?", [&id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?))).optional()?;
    if let Some((p, ext, note, from, to, redone)) = s { v["redone"] = json!(redone); let p: Value = serde_json::from_str(&p).unwrap_or_default(); let r = &p["request"]; v["prompt"] = r["prompt"].clone(); v["params"] = params_of(r);
        // 新手版：他自己写的，和请文本模型改写以后发出去的，都给管事的看
        if p["entry"] == true { v["asked"] = jobs::own_words(&p); let w = &p["wrote"]; if let Some(t) = w["text"].as_str() { v["prompt"] = json!(format!("{}{t}", p["easy"]["intro"].as_str().unwrap_or(""))) } if w.is_object() { let by = jobs::names(&a)(w["by"].as_str().unwrap_or("")); v["polish"] = json!({"by": by, "no": w["no"], "say": if w["no"].is_string() { "没有润色成，照他写的发的".into() } else { format!("{by} 润色过") }, "why": "没润色成的原因"}) } }
         v["task"] = json!(ext); v["note"] = json!(note.split('　').filter(|n| !n.trim().starts_with("扣减")).collect::<Vec<_>>().join("　")); v["ms"] = json!(to - from) }
    let l = wires(&a, &id)?;
    if v["prompt"].is_null() && let Some(r) = l.iter().find_map(|w| serde_json::from_str::<Value>(w["req"].as_str()?).ok()) {
        // 写文字的：最后一句是要它写的内容，前面是固定的要求（在下面的入参里看得到全部）
        v["prompt"] = ["prompt", "input", "text"].iter().map(|k| &r[*k]).chain(r["messages"].as_array().and_then(|l| l.last()).map(|x| &x["content"])).find(|x| x.is_string()).cloned().unwrap_or_default(); v["params"] = params_of(&r) }
    v["inputs"] = json!(inputs(&a, &id, &l)?.into_iter().map(|(n, f)| json!({"name": n, "type": f.as_deref().map(sort_of)})).collect::<Vec<_>>());
    let kind = v["kind"].as_str().unwrap_or("").to_string(); v["media"] = match result_files(&a, &id)? { l if !l.is_empty() => json!(l.iter().map(|f| sort_of(f)).collect::<Vec<_>>()), _ if kind.starts_with("s_") => json!(urls_of(&l).iter().map(|_| match &kind[..] { "s_image" => "image", "s_audio" => "audio", _ => "video" }).collect::<Vec<_>>()), _ => json!([]) };
    // 和模型服务的原样往来只给管理员看：里头有服务的地址和计费
    v["wired"] = json!(l.len()); let l = if me.admin { l } else { vec![] };
    v["calls"] = json!(l.into_iter().map(|mut w| { if let Some(o) = w.as_object_mut() { o.remove("urls"); o.remove("refs"); } w }).collect::<Vec<_>>()); Ok(Json(v))
}
/// 提示词和素材以外的生成参数
fn params_of(r: &Value) -> Value { Value::Object(r.as_object().into_iter().flatten().filter(|(k, v)| !["prompt", "input", "text", "model"].contains(&k.as_str()) && !k.contains("url") && (v.is_number() || v.is_boolean() || v.as_str().is_some_and(|s| !s.is_empty() && s.len() < 200))).map(|(k, v)| (k.clone(), v.clone())).collect()) }
/// 一条记录存在本站的成品。有的生图模型一次给好几张，都算
fn result_files(a: &App, id: &str) -> R<Vec<std::path::PathBuf>> {
    let s: Option<(String, String, String)> = a.db().query_row("SELECT s.asset,s.takes,j.kind FROM segments s JOIN jobs j ON j.id=s.job WHERE s.id=? AND s.asset<>'' AND s.was=''", [id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).optional()?;
    if let Some((x, more, kind)) = s { let mut l = vec![x]; if kind == "image" { l.extend(serde_json::from_str::<Vec<String>>(&more).unwrap_or_default()) } return Ok(l.iter().filter_map(|x| media::file_of(a, x)).collect()) }
    if id.starts_with("ast_") { return Ok(media::file_of(a, id).into_iter().collect()) }
    if id.starts_with("smp_") { let c: Option<(String, String)> = a.db().query_row("SELECT model,title FROM calls WHERE id=? AND status='done'", [id], |r| Ok((r.get(0)?, r.get(1)?))).optional()?; return Ok(c.and_then(|(m, t)| crate::extra::voice_kept(a, &m, t.strip_prefix("音色样音 ")?)).into_iter().collect()) }
    let f: Option<String> = a.db().query_row("SELECT files FROM exports WHERE id=? AND status='done'", [id], |r| r.get(0)).optional()?;
    Ok(f.and_then(|f| serde_json::from_str::<Value>(&f).ok()).and_then(|f| f.as_array()?.iter().find(|x| x["kind"] == "video")?["file"].as_str().map(String::from)).map(|n| a.dir.join("exports").join(id).join(n)).filter(|p| p.is_file()).into_iter().collect())
}
async fn send(a: &App, f: std::path::PathBuf, q: &HashMap<String, String>, r: Request) -> R<Response> {
    let id = f.file_stem().and_then(|x| x.to_str()).unwrap_or("").to_string(); let f = match q.get("w").and_then(|w| w.parse().ok()).filter(|w| media::THUMBS.contains(w)) { Some(w) if id.starts_with("ast_") => media::thumb(a, &id, &f, w).await.unwrap_or(f), _ => f };
    let mut o = tower_http::services::ServeFile::new(f).oneshot(r).await.into_response(); o.headers_mut().insert(header::CACHE_CONTROL, "private, no-cache".parse().unwrap()); Ok(o)
}
/// 一条记录做出来的图、片子、声音。工作室的成品在模型服务，这里代为转发，过期了就没有了
pub async fn record_file(Desk(_): Desk<{ staff::RECORDS }>, State(a): State<S>, P(id): P<String>, Query(q): Q, r: Request) -> R<Response> {
    let nth = q.get("n").and_then(|n| n.parse().ok()).unwrap_or(0); let l = result_files(&a, &id)?; if !l.is_empty() { return send(&a, l.into_iter().nth(nth).ok_or_else(gone)?, &q, r).await }
    if !["v_", "a_", "i_"].iter().any(|k| id.starts_with(k)) { return Err(gone()) }
    let u = urls_of(&wires(&a, &id)?).into_iter().nth(nth).filter(|u| u.starts_with("https://") || u.starts_with("http://")).ok_or_else(gone)?;
    let guess = reqwest::Url::parse(&u).ok().and_then(|u| mime_guess::from_path(u.path()).first_raw()).unwrap_or(""); let mut g = a.http.get(u).timeout(std::time::Duration::from_secs(900)); if let Some(x) = r.headers().get(header::RANGE) { g = g.header(header::RANGE, x) }
    let x = g.send().await.ok().filter(|x| x.status().is_success()).ok_or_else(gone)?; let mut o = Response::builder().status(x.status()).header(header::CACHE_CONTROL, "private, no-cache").header(header::X_CONTENT_TYPE_OPTIONS, "nosniff");
    let ct = x.headers().get(header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).unwrap_or(""); let media = |t: &&str| !t.contains("svg") && ["image/", "video/", "audio/"].iter().any(|k| t.starts_with(k)); o = o.header(header::CONTENT_TYPE, [ct, guess].into_iter().find(media).unwrap_or("application/octet-stream"));
    for k in [header::CONTENT_LENGTH, header::CONTENT_RANGE, header::ACCEPT_RANGES] { if let Some(v) = x.headers().get(&k) { o = o.header(k, v) } } Ok(o.body(axum::body::Body::from_stream(x.bytes_stream())).map_err(anyhow::Error::from)?)
}
pub async fn record_input(Desk(_): Desk<{ staff::RECORDS }>, State(a): State<S>, P((id, n)): P<(String, usize)>, Query(q): Q, r: Request) -> R<Response> { let l = wires(&a, &id)?; let f = inputs(&a, &id, &l)?.into_iter().nth(n).and_then(|x| x.1).ok_or_else(gone)?; send(&a, f, &q, r).await }
/// 替用户停下还在排队的；已经交给模型服务的停不了，照实说
pub async fn stop(Desk(me): Desk<{ staff::MANAGE }>, State(a): State<S>, P(id): P<String>) -> R {
    let (uid, who, title): (String, String, String) = a.db().query_row("SELECT j.user,coalesce(u.name,''),s.title FROM segments s JOIN jobs j ON j.id=s.job LEFT JOIN users u ON u.id=j.user WHERE s.id=?", [&id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).optional()?.ok_or_else(gone)?;
    staff::over(&a, &me, &uid, staff::MANAGE)?; if !jobs::stop_queued(&a, &id)? { return Err(bad("这一条已经交给模型服务，或者已经结束，停不下来了。")) } a.did_to(&me, &uid, "停下排队的生成", format!("{who}：{title}")); Ok(Json(json!({"ok": true})))
}

/// 一笔积分是哪一类
const SORTS: &str = "CASE WHEN ref LIKE 'pay-%' THEN '充值' WHEN ref LIKE 'grant-%' THEN '管理员调整' WHEN ref LIKE 'gift-%' OR ref LIKE 'open-%' THEN '赠送' WHEN ref LIKE 'refund-%' THEN '退回' ELSE '生成' END";
pub async fn ledger(Desk(me): Desk<{ staff::POINTS }>, State(a): State<S>, Query(q): Q) -> R<Response> {
    // use：生成扣的和退的，退回的算在当初扣的那一天，减下来就是概览上“用掉的积分”
    let net = q.get("dir").is_some_and(|d| d == "use"); let from = if net { format!("(SELECT l.id AS id,l.at AS at,l.real AS real,l.user AS user,coalesce(u.name,'已删除的用户') AS name,u.id IS NULL AS gone,l.delta AS delta,l.reason AS reason,l.ref AS ref FROM {SPENDING} l LEFT JOIN users u ON u.id=l.user)") } else { "(SELECT l.id AS id,l.at AS at,l.at AS real,l.user AS user,coalesce(u.name,'已删除的用户') AS name,u.id IS NULL AS gone,l.delta AS delta,l.reason AS reason,l.ref AS ref FROM ledger l LEFT JOIN users u ON u.id=l.user)".to_string() };
    let mut w = Where::new(); w.eq("user", q.get("user")).since(&q).find(&["reason", "name"], q.get("q")); if net && let Some(d) = span(&q).0 { w.and("real>=?", d * DAY + tz(&q)); }
    match q.get("dir").map(|s| s.as_str()) { Some("in") => w.sql.push("delta>0".into()), Some("out") => w.sql.push("delta<0".into()), Some("pay") => w.sql.push("ref LIKE 'pay-%'".into()), Some("grant") => w.sql.push("ref LIKE 'grant-%'".into()), Some("gift") => w.sql.push("(ref LIKE 'gift-%' OR ref LIKE 'open-%')".into()), _ => {} }
    // 增加里头退回的、扣减里头管理员扣的，都另外给出来：减掉它们，才和这个人自己看到的“得到”“用掉”一样
    let (got, used, back, taken): (i64, i64, i64, i64) = a.look().query_row(&format!("SELECT coalesce(sum(max(delta,0)),0),coalesce(sum(max(-delta,0)),0),coalesce(sum(CASE WHEN ref LIKE 'refund-%' THEN delta END),0),coalesce(-sum(CASE WHEN ref LIKE 'grant-%' AND delta<0 THEN delta END),0) FROM {from} WHERE {}", w.text()), rusqlite::params_from_iter(&w.args), |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?;
    let sort = format!("{SORTS} AS sort"); let (mut v, total) = list(&a, &q, &from, w, &["id", "real", "user", "name", "gone", "delta", "reason", "ref", &sort], "id DESC")?;
    let see = !q.contains_key("csv") && staff::may(&a, &me, staff::RECORDS); for x in &mut v { x["at"] = x["real"].take(); if see { let k = x["ref"].as_str().unwrap_or("").to_string(); made_by(&a, &k, x)? } if let Some(o) = x.as_object_mut() { o.remove("real"); o.remove("ref"); } }
    if q.contains_key("csv") { return Ok(csv(&a, &q, "积分流水", &[("at", "时间"), ("name", "用户"), ("sort", "类别"), ("delta", "积分"), ("reason", "原因")], &v)) }
    Ok(Json(json!({"items": v, "total": total, "size": PAGE, "got": got, "used": used, "back": back, "taken": taken})).into_response())
}
/// 这一笔是为哪次生成扣的、退的：只有一条记录的给出它（rec），一单里好几段的给出是哪部片（film、title）。影片已经清掉、记录不在了的不给，免得点了才说找不到
fn made_by(a: &App, key: &str, v: &mut Value) -> R<()> {
    let k = key.strip_prefix("refund-").unwrap_or(key); let db = a.look(); let has = |q: &str, id: &str| db.query_row(q, [id], |_| Ok(())).optional().map(|x| x.is_some());
    if let Some(x) = k.strip_prefix("dub-").or_else(|| k.strip_prefix("snd-")) { if has("SELECT 1 FROM calls WHERE id=?", x)? { v["rec"] = json!(x) } return Ok(()) } if k.starts_with("seg_") { if has("SELECT 1 FROM segments WHERE id=?", k)? { v["rec"] = json!(k) } return Ok(()) } if !k.starts_with("job_") { return Ok(()) }
    let j: Option<(String, i64, String, String)> = db.query_row("SELECT s.id,(SELECT count(*) FROM segments x WHERE x.job=j.id),j.project,coalesce(p.title,'') FROM jobs j JOIN segments s ON s.job=j.id LEFT JOIN projects p ON p.id=j.project WHERE j.id=? ORDER BY s.idx LIMIT 1", [k], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))).optional()?;
    if let Some((s, n, film, title)) = j { if n == 1 || title.is_empty() { v["rec"] = json!(s) } else { v["film"] = json!(film); v["title"] = json!(title) } } Ok(())
}
const PAY_STATES: [(&str, &str); 4] = [("paid", "已到账"), ("owed", "要退款"), ("new", "等付款"), ("closed", "没有付")];
/// 充值订单。付了的按到账那一刻算是哪天，和微信的对账单一样；没付的按下单那一刻
pub async fn pays(Desk(_): Desk<{ staff::PAYS }>, State(a): State<S>, Query(q): Q) -> R<Response> {
    let from = "(SELECT p.id AS id,CASE WHEN p.paid>0 THEN p.paid ELSE p.created END AS at,p.created AS born,p.user AS user,coalesce(u.name,'已删除的用户') AS name,u.id IS NULL AS gone,p.way AS way,p.fen AS fen,p.points AS points,p.status AS status,p.tx AS tx,p.paid AS paid FROM pays p LEFT JOIN users u ON u.id=p.user)"; let mut w = Where::new(); w.eq("user", q.get("user")).eq("status", q.get("status")).since(&q).find(&["id", "tx", "name"], q.get("q"));
    let (n, fen, points): (i64, i64, i64) = a.look().query_row(&format!("SELECT coalesce(sum(status='paid'),0),coalesce(sum(CASE WHEN status='paid' THEN fen END),0),coalesce(sum(CASE WHEN status='paid' THEN points END),0) FROM {from} WHERE {}", w.text()), rusqlite::params_from_iter(&w.args), |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?;
    let (mut v, total) = list(&a, &q, from, w, &["id", "at", "born", "user", "name", "gone", "way", "fen", "points", "status", "tx", "paid"], "at DESC,id DESC")?; for x in &mut v { x["state"] = json!(named(&PAY_STATES, x["status"].as_str().unwrap_or(""))); x["yuan"] = json!(x["fen"].as_i64().unwrap_or(0) as f64 / 100.0) }
    if q.contains_key("csv") { let z = tz(&q); for x in &mut v { x["came"] = json!(x["paid"].as_i64().filter(|n| *n > 0).map_or(String::new(), |n| time(n, z))); x["at"] = x["born"].clone() } return Ok(csv(&a, &q, "充值订单", &[("at", "下单时间"), ("came", "到账时间"), ("name", "用户"), ("yuan", "金额（元）"), ("points", "积分"), ("state", "状态"), ("id", "商户订单号"), ("tx", "微信支付单号")], &v)) }
    Ok(Json(json!({"items": v, "total": total, "size": PAGE, "paid": n, "fen": fen, "points": points})).into_response())
}
const LOG_KINDS: [(&str, &str); 4] = [("login", "登录"), ("admin", "管理操作"), ("work", "创作操作"), ("system", "系统")];
pub async fn logs(Desk(_): Desk<{ staff::LOGS }>, State(a): State<S>, Query(q): Q) -> R<Response> {
    flush(&a); system(&a); let mut w = Where::new(); w.eq("kind", q.get("kind")).eq("level", q.get("level")).since(&q); if let Some(u) = q.get("user").filter(|u| !u.is_empty()) { w.sql.push("(user=? OR target=?)".into()); w.args.extend([u.clone().into(), u.clone().into()]) } w.find(&["act", "detail", "name", "ip"], q.get("q"));
    let (mut v, total) = list(&a, &q, "logs", w, &["id", "at", "level", "kind", "user", "name", "act", "detail", "ip", "via", "n"], "at DESC,id DESC")?; for x in &mut v { x["kind_name"] = json!(named(&LOG_KINDS, x["kind"].as_str().unwrap_or(""))); x["level_name"] = json!(named(&[("info", "正常"), ("warn", "提醒"), ("error", "报错")], x["level"].as_str().unwrap_or(""))) }
    if q.contains_key("csv") { return Ok(csv(&a, &q, "日志", &[("at", "时间"), ("kind_name", "类别"), ("level_name", "级别"), ("name", "用户"), ("act", "操作"), ("detail", "详情"), ("n", "次数"), ("ip", "IP"), ("via", "经由")], &v)) }
    Ok(Json(json!({"items": v, "total": total, "size": PAGE, "days": KEEP.0 / DAY})).into_response())
}

pub async fn user(Desk(_): Desk<{ staff::USERS }>, State(a): State<S>, P(id): P<String>, Query(q): Q) -> R {
    flush(&a);
    let db = a.look(); let mut v = db.query_row("SELECT id,name,admin,points,created,off,seen FROM users WHERE id=?", [&id], |r| Ok(json!({"id": r.get::<_, String>(0)?, "name": r.get::<_, String>(1)?, "admin": r.get::<_, bool>(2)?, "points": r.get::<_, i64>(3)?, "created": r.get::<_, i64>(4)?, "off": r.get::<_, bool>(5)?, "seen": r.get::<_, i64>(6)?}))).optional()?.ok_or_else(nobody)?;
    let n = |q: &str| db.query_row(q, [&id], |r| r.get::<_, i64>(0));
    v["films"] = json!(n("SELECT count(*) FROM projects WHERE owner=? AND deleted=0 AND id NOT IN (SELECT project FROM wxdraft)")?); v["binned"] = json!(n("SELECT count(*) FROM projects WHERE owner=? AND deleted=1 AND id NOT IN (SELECT project FROM wxgone)")?); v["bytes"] = json!(n("SELECT coalesce(sum(size),0) FROM assets WHERE owner=?")?);
    v["used"] = json!(n(&format!("SELECT coalesce(-sum(delta),0) FROM ledger WHERE user=? AND {SPENT}"))?); v["devices"] = json!(db.query_row("SELECT count(*) FROM sessions WHERE user=? AND expires>?", params![id, now()], |r| r.get::<_, i64>(0))?);
    let mut s = db.prepare(&format!("SELECT status,count(*) FROM {RECORDS} WHERE user=? GROUP BY status"))?; let mut o = json!({}); for x in s.query_map([&id], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))? { let (k, n) = x?; o[k] = json!(n) } v["records"] = o; drop(s); drop(db); staff::more(&a, &id, &q, &mut v)?; Ok(Json(v))
}
/// 让一个人在所有设备上退出，不改密码也不停用
pub async fn sign_out(Desk(me): Desk<{ staff::MANAGE }>, State(a): State<S>, P(id): P<String>) -> R {
    if id != me.id { staff::over(&a, &me, &id, staff::MANAGE)? }
    if id == me.id { return Err(bad("要退出自己的账号，请用菜单里的“退出登录”。")) } let name = name_of(&a, &id)?;
    let n = a.db().execute("DELETE FROM sessions WHERE user=?", [&id])?; a.did_to(&me, &id, "让用户退出登录", format!("{name}，{n} 台设备")); Ok(Json(json!({"devices": n})))
}

/// 最近几天每天做成几条、失败几条、用掉多少积分。user 只看一个人的
pub fn trend(a: &App, user: Option<&str>, days: i64, z: i64) -> R<Vec<Value>> {
    let from = midnight(z) - (days - 1) * DAY; let mut v: Vec<Value> = (0..days).map(|i| json!({"at": from + i * DAY, "done": 0, "failed": 0, "points": 0})).collect(); let mut add = |k: &str, d: i64, n: i64| { if let Some(x) = usize::try_from(d).ok().and_then(|d| v.get_mut(d)) { x[k] = json!(x[k].as_i64().unwrap_or(0) + n) } };
    let who = if user.is_some() { " AND user=?2" } else { " AND ?2=''" }; let db = a.look(); let me = user.unwrap_or("");
    { let mut s = db.prepare(&format!("SELECT (at-?1)/{DAY},status,count(*) FROM {RECORDS} WHERE at>=?1 AND status IN ('done','failed'){who} GROUP BY 1,2"))?; for x in s.query_map(params![from, me], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, i64>(2)?)))? { let (d, k, n) = x?; add(&k, d, n) } }
    { let mut s = db.prepare(&format!("SELECT (at-?1)/{DAY},-sum(delta) FROM {SPENDING} WHERE at>=?1 AND real>=?1{who} GROUP BY 1"))?; for x in s.query_map(params![from, me], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?)))? { let (d, n) = x?; add("points", d, n) } } Ok(v)
}
fn disk(p: &std::path::Path) -> (u64, u64) { use std::os::unix::ffi::OsStrExt; let Ok(c) = std::ffi::CString::new(p.as_os_str().as_bytes()) else { return (0, 0) }; let mut s: libc::statvfs = unsafe { std::mem::zeroed() }; if unsafe { libc::statvfs(c.as_ptr(), &mut s) } != 0 { return (0, 0) } (s.f_bavail as u64 * s.f_frsize as u64, s.f_blocks as u64 * s.f_frsize as u64) }
const UNSAID: &str = "没有给出原因";
/// 没做成的原因归到一起数：只看第一个逗号之前，后面多半是该怎么办、原文和任务号。条数照生成记录里筛原因的办法数，点进去一样多
fn whys(a: &App, from: i64) -> R<Vec<Value>> {
    let db = a.look(); let mut s = db.prepare(&format!("SELECT error,count(*) FROM {RECORDS} WHERE status='failed' AND at>=? GROUP BY error"))?; let all: Vec<(String, i64)> = s.query_map([from], |r| Ok((r.get::<_, String>(0)?, r.get(1)?)))?.collect::<Result<_, _>>()?; let mut m: HashMap<String, i64> = HashMap::new();
    for (e, _) in &all { let e = e.trim(); let e = ["模型服务：", "没有通过："].iter().fold(e, |e, p| e.strip_prefix(p).unwrap_or(e)); let e = e.split(['（', '，', '。', '；', '\n']).next().unwrap_or("").trim(); m.insert(if e.is_empty() { UNSAID.into() } else { e.chars().take(60).collect() }, 0); }
    for (w, n) in &mut m { let l: Vec<String> = words(w).map(str::to_lowercase).collect(); *n = all.iter().filter(|(e, _)| if w == UNSAID { e.is_empty() } else { let e = e.to_lowercase(); l.iter().all(|x| e.contains(x)) }).map(|x| x.1).sum() }
    let mut l: Vec<(String, i64)> = m.into_iter().collect(); l.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0))); l.truncate(5); Ok(l.into_iter().map(|(w, n)| json!({"why": w, "n": n})).collect())
}
pub async fn overview(Desk(me): Desk<{ staff::OVERVIEW }>, State(a): State<S>, Query(q): Q) -> R {
    flush(&a); system(&a); let days = if q.get("days").is_some_and(|d| d == "30") { 30 } else { 7 }; let z = tz(&q); let today = midnight(z); let from = today - (days - 1) * DAY; let (free, size) = disk(&a.dir);
    let (up, on) = (a.engine.off || a.engine.up.load(std::sync::atomic::Ordering::Relaxed), relay::on(&a));
    let (chart, whys, call) = (trend(&a, None, days, z)?, whys(&a, from)?, jobs::names(&a)); let db = a.look(); let n = |q: &str, t: i64| db.query_row(q, [t], |r| r.get::<_, i64>(0));
    let sum = |k: &str| chart.iter().map(|x| x[k].as_i64().unwrap_or(0)).sum::<i64>();
    // 用得最多的只排普通用户：管理员自己试得多，会把客户都压成一个点
    let top: Vec<Value> = { let mut s = db.prepare(&format!("SELECT user,name,n,(SELECT coalesce(-sum(delta),0) FROM {SPENDING} l WHERE l.user=r.user AND l.at>=?1 AND l.real>=?1) FROM (SELECT user,name,count(*) AS n FROM {RECORDS} WHERE at>=?1 AND user IN (SELECT id FROM users WHERE admin=0 AND post='') GROUP BY user ORDER BY n DESC LIMIT 5) r ORDER BY n DESC"))?; s.query_map([from], |r| Ok(json!({"user": r.get::<_, String>(0)?, "name": r.get::<_, String>(1)?, "n": r.get::<_, i64>(2)?, "points": r.get::<_, i64>(3)?})))?.collect::<Result<_, _>>()? };
    let fails: Vec<Value> = { let mut s = db.prepare(&format!("SELECT id,at,coalesce(name,'工作室'),kind,title,error,model,film FROM {RECORDS} WHERE status='failed' AND at>=? ORDER BY at DESC LIMIT 5"))?; s.query_map([from], |r| Ok(json!({"id": r.get::<_, String>(0)?, "at": r.get::<_, i64>(1)?, "name": r.get::<_, String>(2)?, "kind": named(&KINDS, &r.get::<_, String>(3)?), "title": r.get::<_, String>(4)?, "error": r.get::<_, String>(5)?, "model": call(&r.get::<_, String>(6)?), "film": r.get::<_, Option<String>>(7)?})))?.collect::<Result<_, _>>()? };
    let stuck = n("SELECT count(*) FROM logs WHERE at>=? AND kind='system' AND detail LIKE '%连不上微信支付%'", now() - 600_000)? > 0;
    // 到账多少钱：看得了充值订单的才给，和点进去的那张单子一样多
    let pay: Option<(i64, i64)> = if staff::may(&a, &me, staff::PAYS) { Some(db.query_row("SELECT coalesce(sum(fen),0),count(*) FROM pays WHERE status='paid' AND CASE WHEN paid>0 THEN paid ELSE created END>=?", [from], |r| Ok((r.get(0)?, r.get(1)?)))?) } else { None };
    // 一共生成了几条：连取消的、正在做的都算，和点进去的那张单子一样多
    drop(db); let mut fails = fails; parts(&a, &mut fails)?; let db = a.look(); let n = |q: &str, t: i64| db.query_row(q, [t], |r| r.get::<_, i64>(0));
    Ok(Json(json!({"pay_stuck": stuck, "fen": pay.map(|p| p.0), "orders": pay.map(|p| p.1), "whys": whys, "days": days, "made": n(&format!("SELECT count(*) FROM {RECORDS} WHERE at>=?"), from)?, "chart": chart, "done": sum("done"), "failed": sum("failed"), "spent": sum("points"), "users": n("SELECT count(*) FROM users WHERE admin=0 AND post='' AND created>?", 0)?, "staff": n("SELECT count(*) FROM users WHERE (admin=1 OR post<>'') AND created>?", 0)?, "new_users": n("SELECT count(*) FROM users WHERE admin=0 AND post='' AND created>=?", from)?, "active": n("SELECT count(*) FROM users WHERE admin=0 AND post='' AND seen>=?", from)?, "films": n("SELECT count(*) FROM projects WHERE deleted=0 AND created>?", 0)?,
        "running": n("SELECT (SELECT count(*) FROM segments WHERE status IN ('queued','submitting','running','unknown'))+(SELECT count(*) FROM exports WHERE status IN ('queued','running'))+(SELECT count(*) FROM calls WHERE status='running')+?", 0)?, "errors": n("SELECT coalesce(sum(n),0) FROM logs WHERE level='error' AND at>=?", today)?, "bad_logins": n("SELECT coalesce(sum(n),0) FROM logs WHERE kind='login' AND level='warn' AND at>=?", today)?, "top": top, "fails": fails, "relay": on, "engine": up, "free": free, "size": size, "version": env!("CARGO_PKG_VERSION")})))
}
pub fn routes() -> axum::Router<S> {
    use axum::routing::{get, post};
    axum::Router::new().route("/admin/overview", get(overview)).route("/admin/records", get(records)).route("/admin/records/{id}", get(record)).route("/admin/records/{id}/file", get(record_file)).route("/admin/records/{id}/input/{n}", get(record_input)).route("/admin/models", get(models)).route("/admin/records/{id}/stop", post(stop)).route("/admin/ledger", get(ledger)).route("/admin/pays", get(pays)).route("/admin/pays/{id}/check", post(crate::pay::recheck)).route("/admin/pay", get(crate::pay::conf_get).put(crate::pay::conf_put)).route("/admin/logs", get(logs)).route("/admin/users/{id}", get(user)).route("/admin/users/{id}/logout", post(sign_out))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::app::tests::app;
    fn q(l: &[(&str, &str)]) -> Q { Query(l.iter().map(|(a, b)| (a.to_string(), b.to_string())).collect()) }
    async fn body(r: Response) -> String { String::from_utf8(axum::body::to_bytes(r.into_body(), 1 << 20).await.unwrap().to_vec()).unwrap() }
    #[test] fn secrets_stay_out() { let s = clean("Bearer abcdef123456 api_key=zzzzzzzzz sk-abcdefghijk 好"); assert!(!s.contains("abcdef") && !s.contains("zzz") && s.ends_with('好'), "{s}") }
    #[test] fn the_right_address() { let mut h = HeaderMap::new(); h.insert("x-forwarded-for", "1.1.1.1, 9.9.9.9".parse().unwrap()); assert_eq!(ip(&h), "9.9.9.9"); h.insert("x-forwarded-for", "<b>".parse().unwrap()); assert_eq!(ip(&h), "") }
    #[test] fn cells_and_days() { assert_eq!(cell(&json!("=1+1")), "\"'=1+1\""); assert_eq!(cell(&json!("a\"b")), "\"a\"\"b\""); assert_eq!(time(1_766_620_800_000, -480 * 60_000), "2025-12-25 08:00:00"); assert_eq!(time(951_782_400_000, 0), "2000-02-29 00:00:00"); let m = midnight(-480 * 60_000); assert!(m <= now() && now() - m < DAY) }
    #[test] fn only_what_matters_is_logged() { assert!(label(&Method::PATCH, &["projects", "x"], "").is_none()); assert_eq!(label(&Method::DELETE, &["projects", "x"], "purge").unwrap().1, "彻底删除影片"); assert_eq!(label(&Method::DELETE, &["assets", "x"], ""), None) }
    /// 系统每分钟说一遍的同一句话，一天里并成一条、记次数；换一句、换一天的另起一条，不会把别的日志挤没
    #[test] fn the_same_reminder_is_kept_once_a_day() {
        let (a, d) = app(); let say = |t: i64, level: &'static str, what: &str, n: i64| (Log { at: t, level, kind: "system", user: String::new(), name: String::new(), act: "网站服务".into(), detail: what.into(), n, target: String::new() }, String::new(), String::new()); let day = midnight(-480 * 60_000);
        put(&a, vec![say(day - 1000, "warn", "连不上", 1)]).unwrap(); for i in 0..5 { put(&a, vec![say(day + i * 60_000, "warn", "连不上", 2)]).unwrap() } put(&a, vec![say(day + 1, "warn", "别的事", 1), say(day + 2, "error", "连不上", 1)]).unwrap();
        let l: Vec<(String, String, i64, i64)> = a.db().prepare("SELECT level,detail,n,at FROM logs WHERE kind='system' ORDER BY id").unwrap().query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))).unwrap().map(Result::unwrap).collect();
        assert_eq!(l, [("warn".into(), "连不上".into(), 1, day - 1000), ("warn".into(), "连不上".into(), 10, day + 240_000), ("warn".into(), "别的事".into(), 1, day + 1), ("error".into(), "连不上".into(), 1, day + 2)]); std::fs::remove_dir_all(d).unwrap();
    }
    #[tokio::test] async fn records_ledger_and_logs() {
        let (a, d) = app(); let me = create_user(&a, "boss", "12345678", true, true).unwrap(); let id = create_user(&a, "小林", "12345678", false, false).unwrap(); let boss = || Admin(user_of(&a, &me).unwrap());
        let p = new_project(&a.db(), &id, &crate::doc::Doc::blank()).unwrap(); let t = now();
        a.db().execute("INSERT INTO jobs VALUES('j',?,?,'q','r','video','m1',NULL,NULL,'{}',30,?)", params![p.id, id, t]).unwrap();
        for (i, s) in ["done", "queued", "running"].iter().enumerate() { a.db().execute("INSERT INTO segments(id,job,idx,title,start_ms,end_ms,payload,points,status,updated) VALUES(?,'j',?,?,0,1000,'{\"request\":{\"prompt\":\"雨\"}}',10,?,?)", params![format!("s{i}"), i as i64, format!("第{i}段"), s, t]).unwrap(); }
        began(&a, Call { id: "c1", user: &id, project: &p.id, kind: "music", model: "m2", title: "钢琴", points: 1 }); ended(&a, "c1", Err("没有额度")); ended(&a, "c1", Ok(()));
        let get = async |l: &[(&str, &str)]| serde_json::from_str::<Value>(&body(records(Desk(boss().0), State(a.clone()), q(l)).await.unwrap()).await).unwrap();
        assert_eq!(get(&[]).await["total"], 4); assert_eq!(get(&[("status", "running")]).await["total"], 2); let f = get(&[("status", "failed"), ("days", "1")]).await; assert_eq!((f["items"][0]["error"].as_str(), f["items"][0]["points"].as_i64()), (Some("没有额度"), Some(0))); assert_eq!(get(&[("q", "钢琴")]).await["total"], 1); assert_eq!(get(&[("q", "' OR 1=1 --")]).await["total"], 0); assert_eq!(get(&[("user", &me)]).await["total"], 0);
        assert_eq!(record(Desk(boss().0), State(a.clone()), P("s0".into())).await.unwrap().0["prompt"], "雨");
        // 只停得下排队的，积分退回本人
        let had = user_of(&a, &id).unwrap().points; assert!(stop(Desk(boss().0), State(a.clone()), P("s2".into())).await.is_err()); let _ = stop(Desk(boss().0), State(a.clone()), P("s1".into())).await.unwrap(); assert_eq!(user_of(&a, &id).unwrap().points, had + 10); assert!(stop(Desk(boss().0), State(a.clone()), P("s1".into())).await.is_err());
        let _ = grant(Desk(boss().0), State(a.clone()), P(id.clone()), Json(json!({"points": -5, "note": "试用"}))).await.unwrap();
        let l: Value = serde_json::from_str(&body(ledger(Desk(boss().0), State(a.clone()), q(&[("user", &id), ("dir", "out")])).await.unwrap()).await).unwrap(); assert_eq!((l["total"].as_i64(), l["used"].as_i64()), (Some(1), Some(5)));
        let l: Value = serde_json::from_str(&body(logs(Desk(boss().0), State(a.clone()), q(&[("kind", "admin")])).await.unwrap()).await).unwrap(); assert_eq!(l["total"], 2); assert_eq!(l["items"][0]["detail"], "小林 -5 积分，试用");
        let l: Value = serde_json::from_str(&body(logs(Desk(boss().0), State(a.clone()), q(&[("user", &id), ("q", "调整 《小林》")])).await.unwrap()).await).unwrap(); assert_eq!(l["total"], 1); // 按被操作的人也筛得到，几个词都要有
        let e = grant(Desk(boss().0), State(a.clone()), P(id.clone()), Json(json!({"points": -999_999}))).await.unwrap_err(); assert!(e.1["error"].as_str().unwrap().contains("不够扣"));
        let t = body(logs(Desk(boss().0), State(a.clone()), q(&[("csv", "1")])).await.unwrap()).await; assert!(t.starts_with('\u{feff}') && t.contains("停下排队的生成"));
        let o = overview(Desk(boss().0), State(a.clone()), q(&[])).await.unwrap().0; assert_eq!((o["done"].as_i64(), o["failed"].as_i64(), o["running"].as_i64(), o["chart"].as_array().unwrap().len()), (Some(1), Some(1), Some(1), 7));
        // 昨天扣、今天退：两边都算在昨天，今天不会是负数
        let mine = async || crate::app::ledger(user_of(&a, &id).unwrap(), State(a.clone()), q(&[])).await.unwrap().0; let was = mine().await;
        let y = now() - DAY; for (d, r, at) in [(-7, "job_x", y), (7, "refund-job_x", now())] { a.db().execute("INSERT INTO ledger(user,delta,reason,ref,at) VALUES(?,?,'x',?,?)", params![id, d, r, at]).unwrap(); }
        // 本人的积分页：扣了又退回的，不算用掉，也不算拿到；开户送的 1000 是“获得”，管理员扣的 5 单独算，和后台一样
        let l = mine().await; assert_eq!((l["got"].as_i64(), l["used"].as_i64()), (was["got"].as_i64(), was["used"].as_i64()), "{l}"); assert_eq!((l["got"].as_i64(), l["taken"].as_i64()), (Some(1000), Some(5)), "{l}");
        let o = overview(Desk(boss().0), State(a.clone()), q(&[])).await.unwrap().0; assert!(o["chart"].as_array().unwrap().iter().all(|x| x["points"].as_i64().unwrap() >= -10)); assert_eq!(o["chart"][5]["points"], 0);
        // 猛刷登录失败：并成一条，挤不掉别的
        for _ in 0..9000 { a.log("warn", "login", ("", ""), "登录失败", "没有这个用户名") } flush(&a); a.log("warn", "login", ("", ""), "登录失败", "没有这个用户名"); flush(&a);
        let l: Value = serde_json::from_str(&body(logs(Desk(boss().0), State(a.clone()), q(&[("kind", "login"), ("level", "warn")])).await.unwrap()).await).unwrap(); assert_eq!((l["total"].as_i64(), l["items"][0]["n"].as_i64()), (Some(1), Some(9001))); prune(&a).unwrap();
        let u = user(Desk(boss().0), State(a.clone()), P(id.clone()), q(&[])).await.unwrap().0; assert_eq!((u["films"].as_i64(), u["records"]["done"].as_i64()), (Some(1), Some(1)));
        // 退过点的一段后来换上了重做的版本（状态变回完成）：记录里的积分还是 0，同一笔钱不算两次
        a.db().execute("UPDATE segments SET status='done' WHERE id='s1'", []).unwrap(); let r = get(&[("q", "第1段")]).await; assert_eq!((r["items"][0]["status"].as_str(), r["items"][0]["points"].as_i64()), (Some("done"), Some(0)), "{r}");
        a.db().execute("INSERT INTO sessions VALUES('x',?,?)", params![id, now() + 9999]).unwrap(); assert_eq!(sign_out(Desk(boss().0), State(a.clone()), P(id.clone())).await.unwrap().0["devices"], 1); assert!(sign_out(Desk(boss().0), State(a.clone()), P(me.clone())).await.is_err()); std::fs::remove_dir_all(d).unwrap();
    }
    #[tokio::test] async fn every_call_is_kept() {
        let (a, d) = app(); let me = create_user(&a, "boss", "12345678", true, true).unwrap(); let boss = || Admin(user_of(&a, &me).unwrap()); let id = create_user(&a, "小林", "12345678", false, false).unwrap(); let p = new_project(&a.db(), &id, &crate::doc::Doc::blank()).unwrap();
        let name = format!("{}.jpg", "a".repeat(48)); std::fs::create_dir_all(d.join("refs")).unwrap(); std::fs::write(d.join("refs").join(&name), b"x").unwrap();
        let q1 = json!({"model": "m", "prompt": "雨夜", "duration": 5, "image_url": format!("https://x.cn/ref/{name}"), "api_key": "abcdefghijk", "note": "low-key lighting, secret:abcdef\"引号\"", "file": format!("data:image/png;base64,{}", "A".repeat(90_000))});
        wire(&a, Wire { key: "k1", task: "t1", path: "/v1/videos", body: Some(&q1), at: now(), r: Ok((200, &json!({"id": "t1"}))), urls: &[] }); began(&a, Call { id: "v_t1", user: &id, project: &p.id, kind: "s_video", model: "m", title: "雨夜", points: 0 });
        fn get<'a>(r: Result<(u16, &'a Value), &'a str>) -> Wire<'a> { Wire { key: "", task: "t1", path: "/v1/tasks/t1", body: None, at: now(), r, urls: &[] } }
        for _ in 0..5 { wire(&a, get(Ok((200, &json!({"status": "running"}))))) } wire(&a, get(Err("模型服务没有回应。"))); let u = ["https://x.cn/a.mp4".to_string()]; wire(&a, Wire { urls: &u, ..get(Ok((200, &json!({"status": "succeeded"})))) }); ended(&a, "v_t1", Ok(()));
        let r = record(Desk(boss().0), State(a.clone()), P("v_t1".into())).await.unwrap().0; let c = r["calls"].as_array().unwrap(); assert_eq!(c.len(), 3); assert_eq!((c[0]["method"].as_str(), c[1]["n"].as_i64(), c[2]["error"].as_str()), (Some("POST"), Some(6), Some("模型服务没有回应。")));
        let t = c[0]["req"].as_str().unwrap(); assert!(serde_json::from_str::<Value>(t).unwrap()["note"] == q1["note"]); assert!(!t.contains("abcdefghijk") && t.len() < 1000 && t.contains("雨夜"), "{t}"); assert_eq!((r["prompt"].as_str(), r["params"]["duration"].as_i64(), r["inputs"][0]["type"].as_str(), r["media"][0].as_str()), (Some("雨夜"), Some(5), Some("image"), Some("video"))); assert!(r["params"]["image_url"].is_null() && c[0]["urls"].is_null());
        // 没收下的也查得到；画多张的几次提交算在同一条里，编号相近的不串
        wire(&a, Wire { key: "k2", task: "", path: "/v1/videos", body: Some(&q1), at: now(), r: Ok((402, &json!({"error": "没钱"}))), urls: &[] }); began(&a, Call { id: "x_k2", user: "", project: "", kind: "s_video", model: "m", title: "", points: 0 }); ended(&a, "x_k2", Err("没钱")); assert_eq!(wires(&a, "x_k2").unwrap().len(), 1);
        for k in ["i_9-0", "i_9-1", "i_99-0"] { wire(&a, Wire { key: k, task: k, path: "/v1/images", body: Some(&q1), at: now(), r: Ok((200, &json!({}))), urls: &[] }) } assert_eq!(wires(&a, "i_9").unwrap().len(), 2);
        let m = models(Desk(boss().0), State(a.clone()), q(&[])).await.unwrap().0; assert_eq!((m[0]["calls"].as_i64(), m[0]["done"].as_i64(), m[0]["failed"].as_i64(), m[0]["users"].as_i64()), (Some(2), Some(1), Some(1), Some(1))); assert_eq!(models(Desk(boss().0), State(a.clone()), q(&[("user", &id)])).await.unwrap().0[0]["calls"], 1);
        // 影片彻底删掉，它的调用记录一起删；工作室的留着
        began(&a, Call { id: "ast_1", user: &id, project: &p.id, kind: "voice", model: "v", title: "", points: 0 }); wire(&a, Wire { key: "ast_1", ..get(Ok((200, &json!({})))) }); wire(&a, Wire { key: "ast_1", task: "t5", path: "/v1/audio/speech", body: Some(&q1), at: now(), r: Ok((200, &json!({}))), urls: &[] }); assert_eq!(wires(&a, "ast_1").unwrap().len(), 1); ended(&a, "ast_1", Ok(()));
        crate::app::purge(&a, &id, &p.id).unwrap(); assert!(wires(&a, "ast_1").unwrap().is_empty()); assert_eq!(wires(&a, "x_k2").unwrap().len(), 1); std::fs::remove_dir_all(d).unwrap();
    }
    /// 过了一天还没有结果的不再挂着。声音例外：有人一直在等它，由等的那边来定。交出去过的单子留一个月，过几天再来取也找得到；请求的内容七天后清掉
    #[test] fn old_records_are_closed_but_sounds_are_waited_for() {
        let (a, d) = app(); for (id, kind) in [("a", "text"), ("b", "s_video"), ("c", "voice"), ("d", "music"), ("e", "fx")] { began(&a, Call { id, user: "", project: "", kind, model: "m", title: "", points: 0 }) } a.db().execute("UPDATE calls SET at=at-?", [2 * DAY]).unwrap();
        for (k, days) in [("new", 1), ("week", 8), ("old", 31)] { relay::book(&a, "/v1/images/generations", &json!({"model": "m"}), k).unwrap(); a.db().execute("UPDATE sent SET at=at-?,error='x' WHERE key=?", params![days * DAY, k]).unwrap(); } prune(&a).unwrap();
        let l = |q: &str| a.db().prepare(q).unwrap().query_map([], |r| r.get::<_, String>(0)).unwrap().collect::<Result<Vec<_>, _>>().unwrap(); assert_eq!((l("SELECT id FROM calls WHERE status='running' ORDER BY id"), l("SELECT key||' '||(body<>'') FROM sent ORDER BY at DESC")), (vec!["c".to_string(), "d".into(), "e".into()], vec!["new 1".to_string(), "week 0".into()])); assert!(KINDS.iter().any(|k| *k == ("text", "文本"))); let _ = std::fs::remove_dir_all(d);
    }
}
