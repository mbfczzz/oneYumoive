//! 公共部分：数据库、登录、错误、项目读写。
use crate::doc::{self, Doc};
use crate::engine::Engine;
use aes_gcm::{Aes256Gcm, KeyInit, aead::Aead};
use anyhow::{Context, Result};
use argon2::password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString};
use axum::extract::{FromRef, FromRequestParts, Json, State};
use axum::http::{HeaderMap, StatusCode, header, request::Parts};
use axum::response::{IntoResponse, Response};
use base64::Engine as _;
use rand::RngCore;
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{SystemTime, UNIX_EPOCH};

pub struct App { pub db: Mutex<Connection>, pub dir: PathBuf, pub engine: Engine, pub http: reqwest::Client, pub secret: [u8; 32], pub wake: tokio::sync::Notify, pub fails: Mutex<std::collections::HashMap<String, (u32, i64)>>, pub setup_code: String }
pub type S = Arc<App>;

#[derive(Debug)]
pub struct E(pub StatusCode, pub Value);
pub type R<T = Json<Value>> = std::result::Result<T, E>;
impl IntoResponse for E { fn into_response(self) -> Response { (self.0, Json(self.1)).into_response() } }
impl<T: Into<anyhow::Error>> From<T> for E { fn from(e: T) -> Self { let e = e.into(); tracing::error!("{e:#}"); E(StatusCode::INTERNAL_SERVER_ERROR, json!({"error": "服务器内部错误，请稍后重试。"})) } }
pub fn bad(m: impl Into<String>) -> E { E(StatusCode::BAD_REQUEST, json!({"error": m.into()})) }
pub fn err(c: u16, code: &str, m: impl Into<String>, extra: Value) -> E { let mut v = json!({"error": m.into(), "code": code}); if let Some(o) = extra.as_object() { for (k, x) in o { v[k] = x.clone() } } E(StatusCode::from_u16(c).unwrap(), v) }
pub fn gone() -> E { err(404, "not_found", "找不到这个内容，或者你没有权限查看。", json!({})) }

pub fn now() -> i64 { SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_millis() as i64 }
pub fn token(n: usize) -> String { let mut b = vec![0u8; n]; rand::rng().fill_bytes(&mut b); b.iter().map(|x| format!("{x:02x}")).collect() }
pub fn hash(s: &str) -> String { Sha256::digest(s.as_bytes()).iter().map(|b| format!("{b:02x}")).collect() }

const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, name TEXT UNIQUE NOT NULL, pass TEXT NOT NULL, admin INT NOT NULL, points INT NOT NULL, created INT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES users ON DELETE CASCADE, expires INT NOT NULL);
CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY, owner TEXT NOT NULL, title TEXT NOT NULL, seq INT NOT NULL, version INT NOT NULL, doc TEXT NOT NULL, created INT NOT NULL, updated INT NOT NULL, deleted INT NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS snapshots(project TEXT NOT NULL, seq INT NOT NULL, doc TEXT NOT NULL, at INT NOT NULL, PRIMARY KEY(project, seq));
CREATE TABLE IF NOT EXISTS versions(project TEXT NOT NULL, version INT NOT NULL, seq INT NOT NULL, doc TEXT NOT NULL, note TEXT NOT NULL, at INT NOT NULL, PRIMARY KEY(project, version));
CREATE TABLE IF NOT EXISTS assets(id TEXT PRIMARY KEY, owner TEXT NOT NULL, project TEXT NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL, ext TEXT NOT NULL, size INT NOT NULL, meta TEXT NOT NULL, created INT NOT NULL);
CREATE TABLE IF NOT EXISTS quotes(id TEXT PRIMARY KEY, project TEXT NOT NULL, user TEXT NOT NULL, kind TEXT NOT NULL, model TEXT NOT NULL, seq INT NOT NULL, hash TEXT NOT NULL, spec TEXT NOT NULL, points INT NOT NULL, expires INT NOT NULL, job TEXT);
CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY, project TEXT NOT NULL, user TEXT NOT NULL, quote TEXT NOT NULL UNIQUE, request_id TEXT NOT NULL, kind TEXT NOT NULL, model TEXT NOT NULL, parent TEXT, parent_idx INT, spec TEXT NOT NULL, points INT NOT NULL, created INT NOT NULL, UNIQUE(user, request_id));
CREATE TABLE IF NOT EXISTS segments(id TEXT PRIMARY KEY, job TEXT NOT NULL, idx INT NOT NULL, title TEXT NOT NULL, start_ms INT NOT NULL, end_ms INT NOT NULL, payload TEXT NOT NULL, points INT NOT NULL, status TEXT NOT NULL, error TEXT NOT NULL DEFAULT '', external TEXT NOT NULL DEFAULT '', asset TEXT NOT NULL DEFAULT '', candidate TEXT NOT NULL DEFAULT '', takes TEXT NOT NULL DEFAULT '[]', note TEXT NOT NULL DEFAULT '', updated INT NOT NULL, UNIQUE(job, idx));
CREATE TABLE IF NOT EXISTS ledger(id INTEGER PRIMARY KEY, user TEXT NOT NULL, delta INT NOT NULL, reason TEXT NOT NULL, ref TEXT NOT NULL UNIQUE, at INT NOT NULL);
CREATE TABLE IF NOT EXISTS exports(id TEXT PRIMARY KEY, project TEXT NOT NULL, user TEXT NOT NULL, seq INT NOT NULL, spec TEXT NOT NULL, status TEXT NOT NULL, error TEXT NOT NULL DEFAULT '', files TEXT NOT NULL DEFAULT '[]', created INT NOT NULL);
CREATE TABLE IF NOT EXISTS terms(id TEXT PRIMARY KEY, draft TEXT, published TEXT);
CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS seg_status ON segments(status);
CREATE INDEX IF NOT EXISTS proj_owner ON projects(owner, deleted, updated);
";

fn private(p: &Path, make: impl FnOnce() -> String) -> Result<String> {
    if let Ok(s) = std::fs::read_to_string(p) { return Ok(s.trim().into()) }
    use std::io::Write; use std::os::unix::fs::OpenOptionsExt;
    let s = make(); std::fs::OpenOptions::new().write(true).create_new(true).mode(0o600).open(p)?.write_all(s.as_bytes())?; Ok(s)
}
impl App {
    pub fn open(dir: PathBuf, engine: Engine) -> Result<S> {
        use std::os::unix::fs::PermissionsExt;
        for d in ["assets", "tmp", "lib", "refs", "engine"] { std::fs::create_dir_all(dir.join(d))? }
        std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o700))?;
        let db = Connection::open(dir.join("yiyu.db")).context("打开数据库")?;
        db.execute_batch("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA synchronous=NORMAL;")?;
        db.execute_batch(SCHEMA)?;
        let secret = Sha256::digest(private(&dir.join("secret.key"), || token(32))?.as_bytes()).into();
        let setup_code = private(&dir.join("setup-code.txt"), || token(4))?;
        { let mut o = crate::lexicon::OVERRIDES.write().unwrap(); let mut q = db.prepare("SELECT published FROM terms WHERE published IS NOT NULL")?; for t in q.query_map([], |r| r.get::<_, String>(0))? { let t: crate::lexicon::Term = serde_json::from_str(&t?)?; o.insert(t.id.clone(), t); } }
        let http = reqwest::Client::builder().connect_timeout(std::time::Duration::from_secs(15)).build()?;
        Ok(Arc::new(App { db: Mutex::new(db), dir, engine, http, secret, wake: Default::default(), fails: Default::default(), setup_code }))
    }
    pub fn db(&self) -> MutexGuard<'_, Connection> { self.db.lock().unwrap_or_else(|e| e.into_inner()) }
    pub fn seal(&self, t: &str) -> String { let mut n = [0u8; 12]; rand::rng().fill_bytes(&mut n); let c = Aes256Gcm::new(&self.secret.into()).encrypt(&n.into(), t.as_bytes()).unwrap(); base64::prelude::BASE64_STANDARD.encode([&n[..], &c].concat()) }
    pub fn unseal(&self, t: &str) -> Option<String> { let b = base64::prelude::BASE64_STANDARD.decode(t).ok()?; if b.len() < 12 { return None } let n: [u8; 12] = b[..12].try_into().ok()?; String::from_utf8(Aes256Gcm::new(&self.secret.into()).decrypt(&n.into(), &b[12..]).ok()?).ok() }
    pub fn kv(&self, k: &str) -> Value { self.db().query_row("SELECT v FROM kv WHERE k=?", [k], |r| r.get::<_, String>(0)).optional().ok().flatten().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or(Value::Null) }
    pub fn set_kv(&self, k: &str, v: &Value) -> Result<()> { self.db().execute("INSERT INTO kv VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", params![k, v.to_string()])?; Ok(()) }

    pub fn project(&self, u: &User, id: &str) -> R<Project> { project_in(&self.db(), &u.id, id)?.ok_or_else(gone) }
    /// 服务端自己改项目（采用新片、粗剪）：读改写在一次锁内完成
    pub fn edit(&self, owner: &str, id: &str, f: impl FnOnce(&mut Doc)) -> R<Project> {
        let mut db = self.db(); let tx = db.transaction()?;
        let mut p = project_in(&tx, owner, id)?.ok_or_else(gone)?; f(&mut p.doc); save_in(&tx, &mut p)?; tx.commit()?; Ok(p)
    }
}

#[derive(Clone)]
pub struct Project { pub id: String, pub seq: i64, pub version: i64, pub updated: i64, pub doc: Doc }
impl Project { pub fn view(&self) -> Value { json!({"id": self.id, "seq": self.seq, "version": self.version, "updated": self.updated, "doc": self.doc}) } }
pub fn project_in(db: &Connection, owner: &str, id: &str) -> Result<Option<Project>> {
    let r = db.query_row("SELECT seq,version,updated,doc FROM projects WHERE id=? AND owner=? AND deleted=0", [id, owner], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get::<_, String>(3)?))).optional()?;
    Ok(match r { Some((seq, version, updated, d)) => Some(Project { id: id.into(), seq, version, updated, doc: serde_json::from_str(&d)? }), None => None })
}
pub fn save_in(db: &Connection, p: &mut Project) -> Result<()> {
    p.seq += 1; p.updated = now(); let d = serde_json::to_string(&p.doc)?;
    db.execute("UPDATE projects SET seq=?,doc=?,title=?,updated=? WHERE id=?", params![p.seq, d, p.doc.title, p.updated, p.id])?;
    db.execute("INSERT INTO snapshots VALUES(?,?,?,?)", params![p.id, p.seq, d, p.updated])?;
    // 草稿快照只为合并两端修改保留最近 60 份；正式版本另存在 versions
    db.execute("DELETE FROM snapshots WHERE project=? AND seq<?", params![p.id, p.seq - 60])?;
    Ok(())
}
pub fn new_project(db: &Connection, owner: &str, d: &Doc) -> Result<Project> {
    let id = format!("prj_{}", token(8)); let t = now();
    db.execute("INSERT INTO projects(id,owner,title,seq,version,doc,created,updated) VALUES(?,?,?,0,1,'{}',?,?)", params![id, owner, d.title, t, t])?;
    let mut p = Project { id, seq: 0, version: 1, updated: t, doc: d.clone() }; save_in(db, &mut p)?; Ok(p)
}
fn set_path(root: &mut Value, path: &str, v: Value) {
    let mut at = root;
    for k in path.split('/').skip(1) { at = match at { Value::Array(l) => { let Some(i) = l.iter().position(|x| x["id"] == k) else { return }; &mut l[i] } o => &mut o[k] } }
    *at = v;
}
/// 保存一次修改。旧版本号对不上时做三方合并；同一处两边都改了才算冲突。
pub fn patch(db: &mut Connection, owner: &str, id: &str, base: i64, fields: &Value, choices: &Value) -> R<(Project, bool)> {
    let tx = db.transaction()?;
    let mut p = project_in(&tx, owner, id)?.ok_or_else(gone)?;
    let cur = serde_json::to_value(&p.doc)?;
    let f = fields.as_object().ok_or_else(|| bad("patch 应当是对象"))?;
    for k in f.keys() { if cur.get(k).is_none() { return Err(bad(format!("未知字段 {k}"))) } }
    let mut merged = false;
    let next = if base == p.seq { let mut n = cur.clone(); for (k, v) in f { n[k] = v.clone() } n } else {
        let old: Option<String> = tx.query_row("SELECT doc FROM snapshots WHERE project=? AND seq=?", params![id, base], |r| r.get(0)).optional()?;
        let old: Value = old.map(|s| serde_json::from_str::<Doc>(&s).and_then(serde_json::to_value)).transpose()?.ok_or_else(|| err(409, "too_old", "这份草稿离开太久，请刷新后再改。", json!({"project": p.view()})))?;
        let mut mine = old.clone(); for (k, v) in f { mine[k] = v.clone() }
        let mut c = vec![]; let mut m = doc::merge3(&old, &cur, &mine, "", &mut c); merged = true;
        // 用户在冲突窗口里逐处选过的，按选择写入
        c.retain(|x| match choices[&x.path].as_str() { Some("mine") => { set_path(&mut m, &x.path, x.mine.clone()); false } Some("server") => false, _ => true });
        if !c.is_empty() { return Err(err(409, "conflict", "另一台设备改过同一处内容，请选择保留哪一份。", json!({"conflicts": c, "project": p.view()}))) }
        m
    };
    let next = Doc::from_value(next).map_err(|e| bad(format!("内容格式不对：{e}")))?;
    if !(1000..=3_600_000).contains(&next.duration_ms) { return Err(bad("时长需要在 1 秒到 60 分钟之间。")) }
    if next != p.doc { p.doc = next; save_in(&tx, &mut p)?; }
    tx.commit()?; Ok((p, merged))
}

// ---------------------------------------------------------------- 登录
#[derive(Clone, Debug)]
pub struct User { pub id: String, pub name: String, pub admin: bool, pub points: i64 }
fn cookie(h: &HeaderMap) -> Option<String> { h.get_all(header::COOKIE).iter().filter_map(|v| v.to_str().ok()).flat_map(|s| s.split(';')).find_map(|c| c.trim().strip_prefix("yy_session=").map(String::from)) }
pub fn who(a: &App, h: &HeaderMap) -> Option<User> {
    let t = cookie(h)?;
    a.db().query_row("SELECT u.id,u.name,u.admin,u.points FROM sessions s JOIN users u ON u.id=s.user WHERE s.token=? AND s.expires>?", params![hash(&t), now()], |r| Ok(User { id: r.get(0)?, name: r.get(1)?, admin: r.get(2)?, points: r.get(3)? })).optional().ok().flatten()
}
impl<X: Send + Sync> FromRequestParts<X> for User where S: FromRef<X> {
    type Rejection = E;
    async fn from_request_parts(p: &mut Parts, s: &X) -> R<Self> {
        // 写入请求必须带自定义头：跨站页面带不了，拦住伪造提交
        if !p.method.is_safe() && !p.headers.contains_key("x-yy") { return Err(err(403, "csrf", "请求来源不正确。", json!({}))) }
        who(&S::from_ref(s), &p.headers).ok_or_else(|| err(401, "login", "请先登录。", json!({})))
    }
}
pub struct Admin(pub User);
impl<X: Send + Sync> FromRequestParts<X> for Admin where S: FromRef<X> {
    type Rejection = E;
    async fn from_request_parts(p: &mut Parts, s: &X) -> R<Self> { let u = User::from_request_parts(p, s).await?; if u.admin { Ok(Admin(u)) } else { Err(err(403, "admin", "只有管理员可以使用这里。", json!({}))) } }
}
fn pass_hash(p: &str) -> R<String> {
    if p.chars().count() < 8 { return Err(bad("密码至少 8 位。")) }
    let mut b = [0u8; 16]; rand::rng().fill_bytes(&mut b);
    Ok(argon2::Argon2::default().hash_password(p.as_bytes(), &SaltString::encode_b64(&b).unwrap()).map_err(|e| anyhow::anyhow!("{e}"))?.to_string())
}
fn session(a: &App, h: &HeaderMap, user: &str) -> R<Response> {
    let t = token(32); let db = a.db();
    db.execute("DELETE FROM sessions WHERE expires<?", [now()])?;
    db.execute("INSERT INTO sessions VALUES(?,?,?)", params![hash(&t), user, now() + 30 * 86_400_000])?;
    let secure = if h.get("x-forwarded-proto").is_some_and(|v| v == "https") { "; Secure" } else { "" };
    Ok(([(header::SET_COOKIE, format!("yy_session={t}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000{secure}"))], Json(json!({"ok": true}))).into_response())
}
fn text<'a>(v: &'a Value, k: &str) -> &'a str { v[k].as_str().unwrap_or("").trim() }
fn need_header(h: &HeaderMap) -> R<()> { if h.contains_key("x-yy") { Ok(()) } else { Err(err(403, "csrf", "请求来源不正确。", json!({}))) } }
pub async fn me(State(a): State<S>, h: HeaderMap) -> R { let n: i64 = a.db().query_row("SELECT count(*) FROM users", [], |r| r.get(0))?; let u = who(&a, &h); Ok(Json(json!({"setup": n == 0, "user": u.map(|u| json!({"id": u.id, "name": u.name, "admin": u.admin, "points": u.points}))}))) }
/// 首次使用：凭服务器上生成的初始化码建管理员，避免公网上被人抢先注册
pub async fn setup(State(a): State<S>, h: HeaderMap, Json(b): Json<Value>) -> R<Response> {
    need_header(&h)?;
    if hash(text(&b, "code")) != hash(&a.setup_code) { tokio::time::sleep(std::time::Duration::from_secs(1)).await; return Err(bad("初始化码不对。它在服务器的 data/setup-code.txt 里。")) }
    let id = create_user(&a, text(&b, "name"), text(&b, "password"), true, true)?; session(&a, &h, &id)
}
pub fn create_user(a: &App, name: &str, pass: &str, admin: bool, first: bool) -> R<String> {
    if name.is_empty() || name.chars().count() > 40 { return Err(bad("请填写 1 到 40 个字的用户名。")) }
    let (p, id) = (pass_hash(pass)?, format!("usr_{}", token(6))); let mut db = a.db(); let tx = db.transaction()?;
    if first && tx.query_row("SELECT count(*) FROM users", [], |r| r.get::<_, i64>(0))? > 0 { return Err(bad("管理员已经建好了，请直接登录。")) }
    if tx.query_row("SELECT 1 FROM users WHERE name=?", [name], |_| Ok(())).optional()?.is_some() { return Err(bad("这个用户名已经有人用了。")) }
    tx.execute("INSERT INTO users VALUES(?,?,?,?,1000,?)", params![id, name, p, admin, now()])?;
    tx.execute("INSERT INTO ledger(user,delta,reason,ref,at) VALUES(?,1000,'开户赠送',?,?)", params![id, format!("open-{id}"), now()])?;
    tx.commit()?; Ok(id)
}
pub async fn login(State(a): State<S>, h: HeaderMap, Json(b): Json<Value>) -> R<Response> {
    need_header(&h)?;
    let (name, pass) = (text(&b, "name").to_string(), text(&b, "password").to_string());
    { let f = a.fails.lock().unwrap(); if f.get(&name).is_some_and(|(n, t)| *n >= 8 && now() - t < 600_000) { return Err(err(429, "slow", "试错次数太多，请 10 分钟后再来。", json!({}))) } }
    let row: Option<(String, String)> = a.db().query_row("SELECT id,pass FROM users WHERE name=?", [&name], |r| Ok((r.get(0)?, r.get(1)?))).optional()?;
    let ok = tokio::task::spawn_blocking(move || row.filter(|(_, p)| PasswordHash::new(p).is_ok_and(|p| argon2::Argon2::default().verify_password(pass.as_bytes(), &p).is_ok())).map(|r| r.0)).await?;
    match ok {
        Some(id) => { a.fails.lock().unwrap().remove(&name); session(&a, &h, &id) }
        None => { let mut f = a.fails.lock().unwrap(); if f.len() > 10_000 { f.clear() } let e = f.entry(name).or_insert((0, 0)); if now() - e.1 > 600_000 { e.0 = 0 } *e = (e.0 + 1, now()); Err(err(401, "login", "用户名或密码不对。", json!({}))) }
    }
}
pub async fn logout(State(a): State<S>, h: HeaderMap) -> R<Response> { need_header(&h)?; if let Some(t) = cookie(&h) { a.db().execute("DELETE FROM sessions WHERE token=?", [hash(&t)])?; } Ok(([(header::SET_COOKIE, "yy_session=; Path=/; Max-Age=0")], Json(json!({"ok": true}))).into_response()) }
pub async fn users(Admin(_): Admin, State(a): State<S>) -> R { let db = a.db(); let mut q = db.prepare("SELECT id,name,admin,points,created FROM users ORDER BY created")?; let v: Vec<Value> = q.query_map([], |r| Ok(json!({"id": r.get::<_, String>(0)?, "name": r.get::<_, String>(1)?, "admin": r.get::<_, bool>(2)?, "points": r.get::<_, i64>(3)?, "created": r.get::<_, i64>(4)?})))?.collect::<std::result::Result<_, _>>()?; Ok(Json(json!(v))) }
pub async fn add_user(Admin(_): Admin, State(a): State<S>, Json(b): Json<Value>) -> R { Ok(Json(json!({"id": create_user(&a, text(&b, "name"), text(&b, "password"), b["admin"] == true, false)?}))) }
/// 自己改密码要先输旧的；管理员可以替别人重设。改完后其他设备都要重新登录
pub async fn password(u: User, State(a): State<S>, h: HeaderMap, axum::extract::Path(id): axum::extract::Path<String>, Json(b): Json<Value>) -> R<Response> {
    let own = id == u.id; if !own && !u.admin { return Err(err(403, "admin", "只有管理员可以重设别人的密码。", json!({}))) }
    if own { let old: String = a.db().query_row("SELECT pass FROM users WHERE id=?", [&id], |r| r.get(0))?; let p = text(&b, "old").to_string(); let ok = tokio::task::spawn_blocking(move || PasswordHash::new(&old).is_ok_and(|h| argon2::Argon2::default().verify_password(p.as_bytes(), &h).is_ok())).await?; if !ok { tokio::time::sleep(std::time::Duration::from_secs(1)).await; return Err(bad("现在的密码不对。")) } }
    let name: Option<String> = a.db().query_row("SELECT name FROM users WHERE id=?", [&id], |r| r.get(0)).optional()?; set_password(&a, &name.ok_or_else(gone)?, text(&b, "password"))?;
    if own { session(&a, &h, &id) } else { Ok(Json(json!({"ok": true})).into_response()) }
}
pub fn set_password(a: &App, name: &str, pass: &str) -> R<()> {
    let p = pass_hash(pass)?; let mut db = a.db(); let tx = db.transaction()?; if tx.execute("UPDATE users SET pass=? WHERE name=?", params![p, name])? == 0 { return Err(bad("没有这个用户。")) }
    tx.execute("DELETE FROM sessions WHERE user=(SELECT id FROM users WHERE name=?)", [name])?; tx.commit()?; a.fails.lock().unwrap().remove(name); Ok(())
}
pub async fn grant(Admin(me): Admin, State(a): State<S>, axum::extract::Path(id): axum::extract::Path<String>, Json(b): Json<Value>) -> R {
    let n = b["points"].as_i64().filter(|n| n.abs() <= 1_000_000).ok_or_else(|| bad("点数不对。"))?; let mut db = a.db(); let tx = db.transaction()?;
    if tx.execute("UPDATE users SET points=points+? WHERE id=? AND points+?>=0", params![n, id, n])? == 0 { return Err(bad("用户不存在，或扣减后点数会小于 0。")) }
    tx.execute("INSERT INTO ledger(user,delta,reason,ref,at) VALUES(?,?,?,?,?)", params![id, n, format!("管理员 {} 调整", me.name), format!("grant-{}", token(8)), now()])?; tx.commit()?; Ok(Json(json!({"ok": true})))
}
pub async fn ledger(u: User, State(a): State<S>) -> R { let db = a.db(); let mut q = db.prepare("SELECT delta,reason,ref,at FROM ledger WHERE user=? ORDER BY id DESC LIMIT 200")?; let v: Vec<Value> = q.query_map([&u.id], |r| Ok(json!({"delta": r.get::<_, i64>(0)?, "reason": r.get::<_, String>(1)?, "ref": r.get::<_, String>(2)?, "at": r.get::<_, i64>(3)?})))?.collect::<std::result::Result<_, _>>()?; Ok(Json(json!({"points": u.points, "items": v}))) }
