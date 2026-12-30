//! 公共部分：数据库、登录、错误、项目读写。
use crate::doc::{self, Doc};
use crate::engine::Engine;
use crate::staff::{Desk, GRANT, MANAGE, over};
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

pub struct App { pub db: Mutex<Connection>, pub look: Mutex<Connection>, pub dir: PathBuf, pub engine: Engine, pub http: reqwest::Client, pub secret: [u8; 32], pub wake: tokio::sync::Notify, pub fails: Mutex<std::collections::HashMap<String, (u32, i64)>>, pub setup_code: String, pub logs: Mutex<Vec<(crate::admin::Log, String, String)>>,
    /// 最近存上的那些改动的编号：页面没等到回应的，回头来问一声存上没有
    pub saved: Mutex<std::collections::VecDeque<String>> }
pub type S = Arc<App>;

#[derive(Debug)]
pub struct E(pub StatusCode, pub Value);
pub type R<T = Json<Value>> = std::result::Result<T, E>;
impl IntoResponse for E { fn into_response(self) -> Response { (self.0, Json(self.1)).into_response() } }
impl<T: Into<anyhow::Error>> From<T> for E { fn from(e: T) -> Self { let e = e.into(); tracing::error!("{e:#}"); E(StatusCode::INTERNAL_SERVER_ERROR, json!({"error": "服务器内部错误"})) } }
pub fn bad(m: impl Into<String>) -> E { E(StatusCode::BAD_REQUEST, json!({"error": m.into()})) }
pub fn err(c: u16, code: &str, m: impl Into<String>, extra: Value) -> E { let mut v = json!({"error": m.into(), "code": code}); if let Some(o) = extra.as_object() { for (k, x) in o { v[k] = x.clone() } } E(StatusCode::from_u16(c).unwrap(), v) }
pub fn gone() -> E { err(404, "not_found", "找不到这个内容，或者你没有权限查看。", json!({})) }
pub fn nobody() -> E { err(404, "not_found", "没有这位用户，可能已经删除了。", json!({})) }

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
CREATE TABLE IF NOT EXISTS shares(token TEXT PRIMARY KEY, export TEXT NOT NULL, user TEXT NOT NULL, created INT NOT NULL);
CREATE TABLE IF NOT EXISTS terms(id TEXT PRIMARY KEY, draft TEXT, published TEXT);
CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT NOT NULL);
-- 按状态的索引只用来找还没做完的那几条；要在一部片、一个模型里找做成的，写成 +s.status，不然会把全站做成的都翻一遍
CREATE INDEX IF NOT EXISTS seg_status ON segments(status);
CREATE INDEX IF NOT EXISTS jobs_model ON jobs(model, created);
CREATE INDEX IF NOT EXISTS proj_owner ON projects(owner, deleted, updated);
CREATE INDEX IF NOT EXISTS jobs_project ON jobs(project, created);
CREATE INDEX IF NOT EXISTS exports_project ON exports(project, created);
";

/// 旧叫法 → 现在的。前两句要和 relay 里“现在忙”的说法对得上，不然排着的会被当成没做成
const OLD_WORDS: [(&str, &str); 4] = [("中转站同时在做", "同时在做"), ("中转站说请求太频繁", "请求太频繁"), ("中转站计费", "扣减"), ("中转站", "模型服务")];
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
        db.execute_batch(SCHEMA)?; db.execute_batch(crate::admin::SCHEMA)?; db.execute_batch(crate::relay::SCHEMA)?; db.execute_batch(crate::pay::SCHEMA)?; db.execute_batch(crate::mini::SCHEMA)?;
        // 旧库没有这一列；停用的成员登不进来，作品都留着
        if db.prepare("SELECT off FROM users").is_err() { db.execute_batch("ALTER TABLE users ADD COLUMN off INT NOT NULL DEFAULT 0")? }
        // 上次来是什么时候，后台的用户列表里看
        if db.prepare("SELECT seen FROM users").is_err() { db.execute_batch("ALTER TABLE users ADD COLUMN seen INT NOT NULL DEFAULT 0")? }
        // 平台用户的岗位和权限（管理员不用写），给普通用户记的备注
        for k in ["post", "can", "note"] { if db.prepare(&format!("SELECT {k} FROM users")).is_err() { db.execute_batch(&format!("ALTER TABLE users ADD COLUMN {k} TEXT NOT NULL DEFAULT ''"))? } }
        // 没做成的一段重做好了，新片直接补进原来那一段：影片页上它算做好了，后台的记录里它还是没做成。was 记原来的结果，why 记原来的原因
        for k in ["was", "why"] { if db.prepare(&format!("SELECT {k} FROM segments")).is_err() { db.execute_batch(&format!("ALTER TABLE segments ADD COLUMN {k} TEXT NOT NULL DEFAULT ''"))? } }
        // 以前存下的报错和备注里，对模型服务用的是旧叫法：换成现在的，只做一次。只动程序自己写的那几栏，人写的字不碰；换不成也不耽误开站
        if db.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))? < 1 {
            for (t, c) in [("segments", "error"), ("segments", "note"), ("exports", "error"), ("calls", "error"), ("sent", "error"), ("wire", "error"), ("logs", "act")] { let mut x = c.to_string(); for (o, n) in OLD_WORDS { x = format!("replace({x},'{o}','{n}')") } if let Err(e) = db.execute(&format!("UPDATE {t} SET {c}={x} WHERE instr({c},'中转站')>0"), []) { tracing::warn!("{t}.{c} 的旧叫法没有换：{e}") } }
            for q in ["UPDATE logs SET detail=replace(detail,'中转站','模型服务') WHERE level<>'info' AND instr(detail,'中转站')>0", "UPDATE kv SET v=replace(v,'中转站','模型服务') WHERE k='live' AND instr(v,'中转站')>0", "UPDATE jobs SET spec=json_set(spec,'$.provider',replace(replace(replace(json_extract(spec,'$.provider'),'以中转站结算为准，做完显示实扣','以实际扣减为准，做完显示'),'中转站基础价','基础价'),'中转站 ','')) WHERE CASE WHEN instr(spec,'中转站')>0 AND json_valid(spec) THEN instr(json_extract(spec,'$.provider'),'中转站')>0 ELSE 0 END"] { if let Err(e) = db.execute(q, []) { tracing::warn!("旧叫法没有换：{e}") } }
            db.execute_batch("PRAGMA user_version=1")?;
        }
        // “点数”并进“积分”：以前存下的几句跟着改，只做一次
        if db.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))? < 2 {
            for (t, c) in [("segments", "error"), ("calls", "error"), ("logs", "act")] { if let Err(e) = db.execute(&format!("UPDATE {t} SET {c}=replace({c},'点数','积分') WHERE instr({c},'点数')>0"), []) { tracing::warn!("{t}.{c} 的点数没有换：{e}") } }
            // 日志里那句“小林 -5 点，试用”：只换数字后面的单位，后面人写的原因不动
            let l: Vec<(i64, String)> = db.prepare("SELECT id,detail FROM logs WHERE act='调整积分'")?.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<Result<_, _>>()?; let re = regex::Regex::new(r"( [+-]\d+) 点(，|$)")?;
            for (id, t) in l { let n = re.replace(&t, "$1 积分$2"); if n != t { db.execute("UPDATE logs SET detail=? WHERE id=?", params![n.as_ref(), id])?; } }
            db.execute_batch("PRAGMA user_version=2")?;
        }
        // 退回的积分算在当初扣的那一天。以前要靠影片的记录去查是哪天，影片一清掉就查不到、某一天会变成负数：现在退的时候就记下（born）。以前退的，趁记录还在补上
        if db.prepare("SELECT born FROM ledger").is_err() { db.execute_batch("ALTER TABLE ledger ADD COLUMN born INT NOT NULL DEFAULT 0")? }
        db.execute("UPDATE ledger SET born=coalesce((SELECT j.created FROM segments s JOIN jobs j ON j.id=s.job WHERE s.id=substr(ledger.ref,8)),(SELECT o.at FROM ledger o WHERE o.ref=substr(ledger.ref,8)),0) WHERE born=0 AND ref LIKE 'refund-%'", [])?;
        // 以前重做补上的那几段：积分退过、却写着做好了的就是，原来的原因没有留下。每次开站都看一眼：退回旧版用过几天再升上来的，也补得上
        db.execute("UPDATE segments SET was='failed',why='原来的原因没有留下' WHERE status='done' AND was='' AND EXISTS(SELECT 1 FROM ledger l WHERE l.ref='refund-'||segments.id)", [])?;
        let secret = Sha256::digest(private(&dir.join("secret.key"), || token(32))?.as_bytes()).into();
        let setup_code = private(&dir.join("setup-code.txt"), || token(4))?;
        if let Ok(t) = db.query_row("SELECT v FROM kv WHERE k='styles'", [], |r| r.get::<_, String>(0)) { for v in serde_json::from_str::<Vec<Value>>(&t).unwrap_or_default() { crate::lexicon::put_style(v) } }
        { let mut o = crate::lexicon::OVERRIDES.write().unwrap(); let mut q = db.prepare("SELECT published FROM terms WHERE published IS NOT NULL")?; for t in q.query_map([], |r| r.get::<_, String>(0))? { let t: crate::lexicon::Term = serde_json::from_str(&t?)?; o.insert(t.id.clone(), t); } }
        let http = reqwest::Client::builder().connect_timeout(std::time::Duration::from_secs(15)).build()?;
        let look = Connection::open(dir.join("yiyu.db")).context("再开一条只看的连接")?; look.execute_batch("PRAGMA busy_timeout=8000; PRAGMA query_only=ON;")?;
        Ok(Arc::new(App { db: Mutex::new(db), look: Mutex::new(look), dir, engine, http, secret, wake: Default::default(), fails: Default::default(), setup_code, logs: Default::default(), saved: Default::default() }))
    }
    pub fn db(&self) -> MutexGuard<'_, Connection> { self.db.lock().unwrap_or_else(|e| e.into_inner()) }
    /// 管理后台查数据的另一条连接，只能看不能改。人多、记录多了，一张表要查上一两秒：不占着大家拍片共用的那一条。存好的马上看得到
    pub fn look(&self) -> MutexGuard<'_, Connection> { self.look.lock().unwrap_or_else(|e| e.into_inner()) }
    pub fn seal(&self, t: &str) -> String { let mut n = [0u8; 12]; rand::rng().fill_bytes(&mut n); let c = Aes256Gcm::new(&self.secret.into()).encrypt(&n.into(), t.as_bytes()).unwrap(); base64::prelude::BASE64_STANDARD.encode([&n[..], &c].concat()) }
    pub fn unseal(&self, t: &str) -> Option<String> { let b = base64::prelude::BASE64_STANDARD.decode(t).ok()?; if b.len() < 12 { return None } let n: [u8; 12] = b[..12].try_into().ok()?; String::from_utf8(Aes256Gcm::new(&self.secret.into()).decrypt(&n.into(), &b[12..]).ok()?).ok() }
    pub fn kv(&self, k: &str) -> Value { self.db().query_row("SELECT v FROM kv WHERE k=?", [k], |r| r.get::<_, String>(0)).optional().ok().flatten().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or(Value::Null) }
    pub fn set_kv(&self, k: &str, v: &Value) -> Result<()> { self.db().execute("INSERT INTO kv VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", params![k, v.to_string()])?; Ok(()) }

    pub fn project(&self, u: &User, id: &str) -> R<Project> { project_in(&self.db(), &u.id, id)?.ok_or_else(gone) }
    /// 服务端自己改项目（采用新片、粗剪）：读改写在一次锁内完成
    pub fn edit(&self, owner: &str, id: &str, f: impl FnOnce(&mut Doc)) -> R<Project> {
        let mut db = self.db(); let tx = db.transaction()?;
        let mut p = project_in(&tx, owner, id)?.ok_or_else(gone)?; let was = p.doc.clone(); f(&mut p.doc); doc::keep_names(&was.actors, &mut p.doc); crate::plan::echo(&was, &mut p.doc, false); crate::plan::voiced(&was, &mut p.doc); save_in(&tx, &mut p)?; tx.commit()?; Ok(p)
    }
}

#[derive(Clone)]
pub struct Project { pub id: String, pub seq: i64, pub version: i64, pub updated: i64, pub doc: Doc }
impl Project { pub fn view(&self) -> Value { json!({"id": self.id, "seq": self.seq, "version": self.version, "updated": self.updated, "doc": self.doc}) } }
pub fn project_in(db: &Connection, owner: &str, id: &str) -> Result<Option<Project>> { film_in(db, owner, id, false) }
/// bin：移到回收站的也算。做的时候影片移走了，做好的东西照样挂上去，恢复的时候就在那里了
pub fn film_in(db: &Connection, owner: &str, id: &str, bin: bool) -> Result<Option<Project>> {
    let r = db.query_row("SELECT seq,version,updated,doc FROM projects WHERE id=? AND owner=? AND (deleted=0 OR ?)", params![id, owner, bin], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get::<_, String>(3)?))).optional()?;
    Ok(match r { Some((seq, version, updated, d)) => Some(Project { id: id.into(), seq, version, updated, doc: Doc::read(&d)? }), None => None })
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
/// 保存一次修改。旧版本号对不上时做三方合并；同一处两边都改了才算冲突。返回 (存好的, 合过没有, 有没有别处跟着变)
pub fn patch(db: &mut Connection, owner: &str, id: &str, base: i64, fields: &Value, choices: &Value) -> R<(Project, bool, bool)> {
    let tx = db.transaction()?;
    let mut p = project_in(&tx, owner, id)?.ok_or_else(gone)?;
    let cur = serde_json::to_value(&p.doc)?;
    // 升级那一刻还开着的旧页面会带着“首帧、尾帧”（frames）来存：这一项已经没有了，不理它，别的照存
    let mut fields = fields.clone(); if let Some(o) = fields.as_object_mut() { o.remove("frames"); } let f = fields.as_object().ok_or_else(|| bad("patch 应当是对象"))?;
    for k in f.keys() { if cur.get(k).is_none() && !doc::LATER.contains(&k.as_str()) { return Err(bad(format!("未知字段 {k}"))) } }
    let mut merged = false;
    let next = if base == p.seq { let mut n = cur.clone(); for (k, v) in f { n[k] = v.clone() } n } else {
        let old: Option<String> = tx.query_row("SELECT doc FROM snapshots WHERE project=? AND seq=?", params![id, base], |r| r.get(0)).optional()?;
        let old: Value = old.map(|s| Doc::read(&s).and_then(serde_json::to_value)).transpose()?.ok_or_else(|| err(409, "too_old", "这份草稿离开太久，请刷新后再改。", json!({"project": p.view()})))?;
        let mut mine = old.clone(); for (k, v) in f { mine[k] = v.clone() } let mine = Doc::from_value(mine).and_then(serde_json::to_value).map_err(|e| bad(format!("内容格式不对：{e}")))?; // 页面上新加的几条没写全，补成一样的再比
        // 用户逐处选过的，按选择写入；停在哪一步、用的什么设备，这次没有带上就不算选过
        let mut pick = choices.clone(); if let Some(m) = pick.as_object_mut() { m.retain(|k, _| !k.starts_with("/last_") || f.contains_key(&k[1..])) }
        let mut c = vec![]; let m = doc::merge3(&old, &cur, &mine, &pick, &mut c); merged = true;
        if !c.is_empty() { return Err(err(409, "conflict", "另一台设备改过同一处内容，请选择保留哪一份。", json!({"conflicts": c, "project": p.view()}))) }
        m
    };
    let mut next = Doc::from_value(next).map_err(|e| bad(format!("内容格式不对：{e}")))?; let sent = next.clone(); doc::keep_names(&p.doc.actors, &mut next); crate::plan::echo(&p.doc, &mut next, true); crate::plan::voiced(&p.doc, &mut next); doc::own_subs(&p.doc, &mut next); crate::plan::own_full(&p.doc, &mut next); crate::plan::own_brief(&p.doc, &mut next); if next.prompts.edited.trim().is_empty() { next.prompts.edited.clear() } /* 全文删空了：还是按分镜整理的，不能发一张白纸去拍 */ // 升档时要知道这部片拍过没有：拍过的那一镜得留着，哪怕还没排进粗剪
    let made = next.level != p.doc.level && tx.query_row("SELECT 1 FROM jobs WHERE project=? AND kind!='image' LIMIT 1", [id], |_| Ok(())).optional()?.is_some();
    crate::story::grade(&p.doc, &mut next, made).map_err(bad)?; let more = next != sent;
    if !(1000..=3_600_000).contains(&next.duration_ms) { return Err(bad("时长需要在 1 秒到 60 分钟之间。")) }
    if next != p.doc {
        // 升了档降不回来：升之前的样子先替人存一版，“版本”里随时能回去。从哪儿升的都一样（片名旁边、提示里的链接、助手）
        if next.level != p.doc.level { crate::api::keep(&tx, &mut p, &format!("升到{}之前", crate::plan::level_name(&next.level)))?; }
        p.doc = next; save_in(&tx, &mut p)?;
    }
    tx.commit()?; Ok((p, merged, more))
}

// ---------------------------------------------------------------- 登录
#[derive(Clone, Debug)]
pub struct User { pub id: String, pub name: String, pub admin: bool, pub points: i64 }
/// 网页的登录信息在 cookie 里；小程序存不住 cookie，把登录时给它的那一串放在 x-yy-token 里
pub fn phone(h: &HeaderMap) -> Option<String> { h.get("x-yy-token").and_then(|v| v.to_str().ok()).filter(|t| !t.is_empty()).map(String::from) }
fn cookie(h: &HeaderMap) -> Option<String> { phone(h).or_else(|| in_cookie(h)) }
fn in_cookie(h: &HeaderMap) -> Option<String> { h.get_all(header::COOKIE).iter().filter_map(|v| v.to_str().ok()).flat_map(|s| s.split(';')).find_map(|c| c.trim().strip_prefix("yy_session=").map(String::from)) }
/// 网页上登录的是谁。手机上发的凭证拿来当 cookie 不认
pub fn who(a: &App, h: &HeaderMap) -> Option<User> { bearer(a, &in_cookie(h)?, false) }
/// 小程序那一组接口用：带着手机凭证的看手机凭证，没带的看 cookie
pub fn caller(a: &App, h: &HeaderMap) -> Option<User> { match phone(h) { Some(t) => bearer(a, &t, true), None => who(a, h) } }
fn bearer(a: &App, t: &str, mini: bool) -> Option<User> {
    let db = a.db(); let (u, seen) = db.query_row("SELECT u.id,u.name,u.admin,u.points,u.seen FROM sessions s JOIN users u ON u.id=s.user WHERE s.token=?1 AND s.expires>?2 AND u.off=0 AND EXISTS(SELECT 1 FROM phones p WHERE p.token=s.token)=?3", params![hash(t), now(), mini], |r| Ok((User { id: r.get(0)?, name: r.get(1)?, admin: r.get(2)?, points: r.get(3)? }, r.get::<_, i64>(4)?))).optional().ok().flatten()?;
    if now() - seen > 300_000 { let _ = db.execute("UPDATE users SET seen=? WHERE id=?", params![now(), u.id]); } Some(u)
}
/// 助手替谁办事：只由本机的 /site 入口在核对引擎口令之后放进来，浏览器带不进来
#[derive(Clone)] pub struct Acting(pub User);
pub fn user_of(a: &App, id: &str) -> Option<User> { a.db().query_row("SELECT id,name,admin,points FROM users WHERE id=? AND off=0", [id], |r| Ok(User { id: r.get(0)?, name: r.get(1)?, admin: r.get(2)?, points: r.get(3)? })).optional().ok().flatten() }
impl<X: Send + Sync> FromRequestParts<X> for User where S: FromRef<X> {
    type Rejection = E;
    async fn from_request_parts(p: &mut Parts, s: &X) -> R<Self> {
        // 写入请求必须带自定义头：跨站页面带不了，拦住伪造提交
        if !p.method.is_safe() && !p.headers.contains_key("x-yy") { return Err(err(403, "csrf", "请求来源不正确。", json!({}))) }
        if let Some(Acting(u)) = p.extensions.get::<Acting>() { return Ok(u.clone()) }
        // 手机上的凭证谁都能领（有微信就行），只让它用小程序那一组接口：那里每句话、每张图都先过检查，传多少也有数
        if phone(&p.headers).is_some() && !p.uri.path().trim_start_matches("/api").starts_with("/mini/") { return Err(err(401, "login", "请先登录。", json!({}))) }
        caller(&S::from_ref(s), &p.headers).ok_or_else(|| err(401, "login", "请先登录。", json!({})))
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
/// 发一份登录凭证，三十天有效
pub fn pass(a: &App, user: &str) -> R<String> { let t = token(32); let db = a.db(); db.execute("DELETE FROM sessions WHERE expires<?", [now()])?; db.execute("INSERT INTO sessions VALUES(?,?,?)", params![hash(&t), user, now() + 30 * 86_400_000])?; Ok(t) }
fn session(a: &App, h: &HeaderMap, user: &str) -> R<Response> {
    let t = pass(a, user)?; let secure = if h.get("x-forwarded-proto").is_some_and(|v| v == "https") { "; Secure" } else { "" };
    Ok(([(header::SET_COOKIE, format!("yy_session={t}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000{secure}"))], Json(json!({"ok": true}))).into_response())
}
fn text<'a>(v: &'a Value, k: &str) -> &'a str { v[k].as_str().unwrap_or("").trim() }
pub fn need_header(h: &HeaderMap) -> R<()> { if h.contains_key("x-yy") { Ok(()) } else { Err(err(403, "csrf", "请求来源不正确。", json!({}))) } }
pub async fn me(State(a): State<S>, h: HeaderMap, act: Option<axum::Extension<Acting>>) -> R { let n: i64 = a.db().query_row("SELECT count(*) FROM users", [], |r| r.get(0))?; let u = act.map(|x| x.0.0).or_else(|| who(&a, &h)); Ok(Json(json!({"setup": n == 0, "user": u.map(|u| { let mut v = json!({"id": u.id, "name": u.name, "admin": u.admin, "points": u.points}); let d = crate::staff::desk_of(&a, &u); v["post_name"] = d["post"].clone(); v["desk"] = d["desk"].clone(); v }), "live": crate::live::clips(&a)}))) }
/// 首次使用：凭服务器上生成的初始化码建管理员，避免公网上被人抢先注册
pub async fn setup(State(a): State<S>, h: HeaderMap, Json(b): Json<Value>) -> R<Response> {
    need_header(&h)?;
    if hash(text(&b, "code")) != hash(&a.setup_code) { tokio::time::sleep(std::time::Duration::from_secs(1)).await; return Err(bad("初始化码不对。它在服务器的 data/setup-code.txt 里。")) }
    let id = create_user(&a, text(&b, "name"), text(&b, "password"), true, true)?; a.log("info", "login", (&id, text(&b, "name")), "建立第一位管理员", ""); session(&a, &h, &id)
}
/// 开户不送积分，由管理员加。测试里的用户先给 1000，省得每条都要加一遍
const GIFT: i64 = if cfg!(test) { 1000 } else { 0 };
pub fn create_user(a: &App, name: &str, pass: &str, admin: bool, first: bool) -> R<String> {
    if name.is_empty() || name.chars().count() > 40 { return Err(bad("请填写 1 到 40 个字的用户名。")) } enter(a, name, pass_hash(pass)?, admin, first)
}
/// 建一个账号。p 是算好的密码；“!”是没有密码，只能用微信登录（对什么密码都不对）
pub fn enter(a: &App, name: &str, p: String, admin: bool, first: bool) -> R<String> {
    let id = format!("usr_{}", token(6)); let mut db = a.db(); let tx = db.transaction()?;
    if first && tx.query_row("SELECT count(*) FROM users", [], |r| r.get::<_, i64>(0))? > 0 { return Err(bad("管理员已经建好了，请直接登录。")) }
    if tx.query_row("SELECT 1 FROM users WHERE name=?", [name], |_| Ok(())).optional()?.is_some() { return Err(bad("这个用户名已经有人用了。")) }
    tx.execute("INSERT INTO users(id,name,pass,admin,points,created) VALUES(?,?,?,?,?,?)", params![id, name, p, admin, GIFT, now()])?;
    if GIFT > 0 { tx.execute("INSERT INTO ledger(user,delta,reason,ref,at) VALUES(?,?,'开户赠送',?,?)", params![id, GIFT, format!("open-{id}"), now()])?; }
    tx.commit()?; Ok(id)
}
pub async fn login(State(a): State<S>, h: HeaderMap, Json(b): Json<Value>) -> R<Response> { need_header(&h)?; let id = check(&a, &h, text(&b, "name"), text(&b, "password")).await?; session(&a, &h, &id) }
/// 用户名和密码对不对，对的返回是谁。网页和小程序用同一处，试错次数也合在一起数
pub async fn check(a: &App, h: &HeaderMap, name: &str, pass: &str) -> R<String> {
    let (name, pass) = (name.to_string(), pass.to_string());
    // 先记上这一次再去核对：一下子来几十个，第九个起就不核对了，不能趁都还没核对完全放进去试
    { let mut f = a.fails.lock().unwrap(); if f.len() > 10_000 { f.clear() } let e = f.entry(name.clone()).or_insert((0, 0)); if now() - e.1 > 600_000 { e.0 = 0 } if e.0 >= 8 { return Err(err(429, "slow", "试错次数太多，请 10 分钟后再来。", json!({}))) } *e = (e.0 + 1, now()); }
    // 核对一次要 20 MB 内存：同时最多三个，后来的等一等，等太久就请他过会儿再来
    static DESK: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(3); let Ok(Ok(_turn)) = tokio::time::timeout(std::time::Duration::from_secs(8), DESK.acquire()).await else { if let Some(e) = a.fails.lock().unwrap().get_mut(&name) { e.0 -= 1 } return Err(err(503, "busy", "现在登录的人太多，过几秒再试。", json!({}))) };
    let row: Option<(String, String, bool)> = a.db().query_row("SELECT id,pass,off FROM users WHERE name=?", [&name], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).optional()?; let off = row.as_ref().is_some_and(|r| r.2);
    let ok = tokio::task::spawn_blocking(move || row.filter(|(_, p, _)| PasswordHash::new(p).is_ok_and(|p| argon2::Argon2::default().verify_password(pass.as_bytes(), &p).is_ok())).map(|r| r.0)).await?;
    match ok {
        Some(id) if off => { a.fails.lock().unwrap().remove(&name); a.log("warn", "login", (&id, &name), "停用的账号想登录", ""); Err(err(403, "off", "这个账号已经停用，请联系客服。", json!({}))) }
        Some(id) => { a.fails.lock().unwrap().remove(&name); a.log("info", "login", (&id, &name), "登录", device(h)); Ok(id) }
        None => {
            // 不存在的名字不照抄：有人会把密码错填在用户名里
            let id: Option<String> = a.db().query_row("SELECT id FROM users WHERE name=?", [&name], |r| r.get(0)).optional()?; a.log("warn", "login", (id.as_deref().unwrap_or(""), if id.is_some() { &name } else { "" }), "登录失败", if id.is_some() { "密码不对" } else { "没有这个用户名" });
            Err(err(401, "login", "用户名或密码不对。", json!({}))) }
    }
}
pub async fn logout(State(a): State<S>, h: HeaderMap) -> R<Response> { need_header(&h)?; if let Some(u) = caller(&a, &h) { a.did(&u, "login", "退出登录", "") } if let Some(t) = cookie(&h) { a.db().execute("DELETE FROM sessions WHERE token=?", [hash(&t)])?; } Ok(([(header::SET_COOKIE, "yy_session=; Path=/; Max-Age=0")], Json(json!({"ok": true}))).into_response()) }
/// 所有人的名单，助手按名字找人时用；后台的页面用的是一页一页取的那一份
pub async fn users(Admin(_): Admin, State(a): State<S>) -> R { let db = a.look(); let mut q = db.prepare(&format!("SELECT u.id,u.name,u.admin,u.points,u.created,u.off,(SELECT count(*) FROM projects p WHERE p.owner=u.id AND p.deleted=0 AND p.id NOT IN (SELECT project FROM wxdraft)),u.seen,(SELECT coalesce(sum(size),0) FROM assets x WHERE x.owner=u.id),(SELECT -coalesce(sum(delta),0) FROM ledger l WHERE l.user=u.id AND {}),u.post,u.pass='!' FROM users u ORDER BY u.created", crate::admin::SPENT))?; let v: Vec<Value> = q.query_map([], |r| Ok(json!({"id": r.get::<_, String>(0)?, "name": r.get::<_, String>(1)?, "admin": r.get::<_, bool>(2)?, "points": r.get::<_, i64>(3)?, "created": r.get::<_, i64>(4)?, "off": r.get::<_, bool>(5)?, "films": r.get::<_, i64>(6)?, "seen": r.get::<_, i64>(7)?, "bytes": r.get::<_, i64>(8)?, "used": r.get::<_, i64>(9)?, "post": r.get::<_, String>(10)?, "nopass": r.get::<_, bool>(11)?})))?.collect::<std::result::Result<_, _>>()?; Ok(Json(json!(v))) }
pub async fn add_user(Desk(me): Desk<MANAGE>, State(a): State<S>, Json(b): Json<Value>) -> R { if b["admin"] == true && !me.admin { return Err(err(403, "admin", "只有管理员可以添加平台用户。", json!({}))) } let id = create_user(&a, text(&b, "name"), text(&b, "password"), b["admin"] == true, false)?; a.did_to(&me, &id, if b["admin"] == true { "添加管理员" } else { "添加用户" }, text(&b, "name")); Ok(Json(json!({"id": id}))) }
pub fn name_of(a: &App, id: &str) -> R<String> { a.db().query_row("SELECT name FROM users WHERE id=?", [id], |r| r.get(0)).optional()?.ok_or_else(nobody) }
/// 用什么登录的，够认出来就行
fn device(h: &HeaderMap) -> String { let u = h.get(header::USER_AGENT).and_then(|v| v.to_str().ok()).unwrap_or(""); let pick = |l: &[(&str, &'static str)]| l.iter().find(|x| u.contains(x.0)).map_or("", |x| x.1); let (b, s) = (pick(&[("MicroMessenger", "微信"), ("Edg", "Edge"), ("Firefox", "Firefox"), ("Chrome", "Chrome"), ("Safari", "Safari")]), pick(&[("iPhone", "iPhone"), ("iPad", "iPad"), ("Android", "安卓"), ("Windows", "Windows"), ("Mac OS", "Mac"), ("Linux", "Linux")])); [s, b].into_iter().filter(|x| !x.is_empty()).collect::<Vec<_>>().join(" ") }
/// 改用户名：自己改自己的，管理员可以改别人的
fn rename(a: &App, id: &str, name: &str) -> R<()> {
    if name.is_empty() || name.chars().count() > 40 { return Err(bad("请填写 1 到 40 个字的用户名。")) } let db = a.db();
    if db.query_row("SELECT 1 FROM users WHERE name=? AND id<>?", [name, id], |_| Ok(())).optional()?.is_some() { return Err(bad("这个用户名已经有人用了。")) }
    if db.execute("UPDATE users SET name=? WHERE id=?", [name, id])? == 0 { return Err(nobody()) } Ok(())
}
/// 改名、写备注、改角色、停用或恢复。自己只能改自己的名字；能管账号的平台用户只动得了普通用户；角色只有管理员能改。角色和停用不能动自己，所以任何时候都至少有一位能用的管理员
pub async fn edit_user(me: User, State(a): State<S>, axum::extract::Path(id): axum::extract::Path<String>, Json(b): Json<Value>) -> R {
    if id != me.id { over(&a, &me, &id, MANAGE)? }
    if b["name"].is_string() { let was = name_of(&a, &id)?; rename(&a, &id, text(&b, "name"))?; let to = format!("{was} 改为 {}", text(&b, "name")); if id == me.id { a.did(&me, "login", "改用户名", to) } else { a.did_to(&me, &id, "改用户名", to) } }
    // 备注是管后台的人自己看的，对方看不到。was 是打开那会儿的备注：别人刚写过的不盖掉，把现在的交回去，并好了再存
    if let Some(t) = b["note"].as_str() { over(&a, &me, &id, MANAGE)?; let t = t.trim().to_string(); let n = t.chars().count(); if n > 500 { return Err(bad(format!("备注最多 500 个字，现在有 {n} 个。"))) } { let db = a.db(); let had: String = db.query_row("SELECT note FROM users WHERE id=?", [&id], |r| r.get(0)).optional()?.ok_or_else(nobody)?; if had != t && b["was"].as_str().is_some_and(|w| w != had) { return Err(err(409, "changed", format!("刚刚有人改过备注，现在是{}。要留着的并进来，再点一次保存。", if had.is_empty() { "空的".into() } else { format!("“{had}”") }), json!({"note": had}))) } db.execute("UPDATE users SET note=? WHERE id=?", params![t, id])?; } a.did_to(&me, &id, "写备注", format!("{}：{}", name_of(&a, &id)?, if t.is_empty() { "清空" } else { &t })) }
    if b["admin"].is_null() && b["off"].is_null() { return if b["name"].is_string() || b["note"].is_string() { Ok(Json(json!({"ok": true}))) } else { Err(bad("没有要改的。")) } }
    if !me.admin && (b["admin"].is_boolean() || id == me.id) { return Err(err(403, "admin", "角色和停用自己的账号，都要找管理员。", json!({}))) }
    if id == me.id { return Err(bad("不能改自己的角色，也不能停用自己。请让另一位管理员来改。")) }
    let name = name_of(&a, &id)?; let mut db = a.db(); let tx = db.transaction()?; let mut n = 0;
    if let Some(v) = b["admin"].as_bool() { n += tx.execute("UPDATE users SET admin=?,post='',can='' WHERE id=?", params![v, id])? }
    if let Some(v) = b["off"].as_bool() { n += tx.execute("UPDATE users SET off=? WHERE id=?", params![v, id])?; if v { tx.execute("DELETE FROM sessions WHERE user=?", [&id])?; } }
    if n == 0 { return Err(nobody()) } one_left(&tx)?; tx.commit()?;
    if let Some(v) = b["admin"].as_bool() { a.did_to(&me, &id, if v { "设为管理员" } else { "改为普通用户" }, &name) } if let Some(v) = b["off"].as_bool() { a.did_to(&me, &id, if v { "停用用户" } else { "恢复用户" }, &name) } Ok(Json(json!({"ok": true})))
}
/// 两位管理员正好同时把对方改掉、停用、删掉：后做的那一下不算，不然后台就没人进得去了
pub fn one_left(tx: &rusqlite::Transaction) -> R<()> { if tx.query_row("SELECT count(*) FROM users WHERE admin=1 AND off=0", [], |r| r.get::<_, i64>(0))? == 0 { Err(bad("至少要留一位能用的管理员。")) } else { Ok(()) } }
/// 删除用户：连同本人的影片和素材一起删掉，不能恢复
pub async fn del_user(Admin(me): Admin, State(a): State<S>, axum::extract::Path(id): axum::extract::Path<String>) -> R {
    if id == me.id { return Err(bad("不能删除自己。")) } let name = name_of(&a, &id)?; let n = wipe(&a, &id).await?; a.did_to(&me, &id, "删除用户", format!("{name}，连同 {n} 部影片")); Ok(Json(json!({"ok": true})))
}
/// 连同影片、素材、积分和聊天一起删掉，返回删了几部影片。管理员删人、自己注销都走这里
pub async fn wipe(a: &S, id: &str) -> R<usize> {
    let id = id.to_string(); let list: Vec<String> = { let db = a.db(); let mut q = db.prepare("SELECT id FROM projects WHERE owner=?")?; q.query_map([&id], |r| r.get(0))?.collect::<std::result::Result<_, _>>()? };
    busy(a, "SELECT count(*) FROM segments s JOIN jobs j ON j.id=s.job WHERE j.user=? AND s.status IN ('queued','submitting','running','unknown')", &id)?; busy(a, "SELECT count(*) FROM calls WHERE user=? AND status='running' AND kind IN ('voice','music','fx')", &id)?; busy(a, "SELECT count(*) FROM exports WHERE user=? AND status IN ('queued','running')", &id)?;
    if a.db().query_row("SELECT count(*) FROM pays WHERE user=? AND status='new' AND expires>?", params![id, now() - 120_000], |r| r.get::<_, i64>(0))? > 0 { return Err(bad("这个用户还有一笔充值没付完，过一刻钟再删。")) }
    for p in &list { purge(a, &id, p)? }
    let left: Vec<(String, String)> = { let mut db = a.db(); let tx = db.transaction()?; let boss: bool = tx.query_row("SELECT admin FROM users WHERE id=?", [&id], |r| r.get(0))?; let left = { let mut q = tx.prepare("SELECT id,ext FROM assets WHERE owner=?")?; q.query_map([&id], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<std::result::Result<_, _>>()? }; for q in ["DELETE FROM assets WHERE owner=?", FORGET, "DELETE FROM quotes WHERE user=?", "DELETE FROM calls WHERE user=?", "DELETE FROM users WHERE id=?"] { tx.execute(q, [&id])?; } if boss { one_left(&tx)? } tx.commit()?; left };
    for (x, e) in left { crate::media::drop_thumbs(a, &x); let _ = std::fs::remove_file(a.dir.join("assets").join(format!("{x}.{e}"))); } /* 不挂在哪部影片上的素材也是他的 */
    again(a, &id); let _ = tokio::spawn(crate::engine::mate_forget(a.clone(), id)).await; Ok(list.len())
}
/// 人删掉以后，积分流水留着：钱的账要和充值订单对得上，前几个月的数也不能跟着变。写着拍了什么、调整备注的都抹掉
const FORGET: &str = "UPDATE ledger SET reason=CASE WHEN ref LIKE 'pay-%' OR ref LIKE 'gift-%' OR ref LIKE 'open-%' THEN reason WHEN ref LIKE 'grant-%' THEN '管理员调整' WHEN ref LIKE 'refund-%' THEN '没做成退回' ELSE '生成' END WHERE user=?";
/// 正删着的时候他还在用：已经进了门的那几个请求会再建一部影片、传一张图。过一分钟再扫一遍，不留没有主人的东西
fn again(a: &S, id: &str) { let (a, id) = (a.clone(), id.to_string()); tokio::spawn(async move { tokio::time::sleep(std::time::Duration::from_secs(60)).await; let _ = sweep(&a, &id); }); }
pub fn sweep(a: &App, id: &str) -> R<usize> {
    if a.db().query_row("SELECT 1 FROM users WHERE id=?", [id], |_| Ok(())).optional()?.is_some() { return Ok(0) }
    let l: Vec<String> = { let db = a.db(); let mut q = db.prepare("SELECT id FROM projects WHERE owner=?")?; q.query_map([id], |r| r.get(0))?.collect::<std::result::Result<_, _>>()? }; for p in &l { purge(a, id, p)? }
    let x: Vec<(String, String)> = { let db = a.db(); let mut q = db.prepare("SELECT id,ext FROM assets WHERE owner=?")?; q.query_map([id], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<std::result::Result<_, _>>()? }; for (x, e) in &x { a.db().execute("DELETE FROM assets WHERE id=?", [x])?; crate::media::drop_thumbs(a, x); let _ = std::fs::remove_file(a.dir.join("assets").join(format!("{x}.{e}"))); } Ok(l.len() + x.len())
}
fn busy(a: &App, q: &str, id: &str) -> R<()> { if a.db().query_row(q, [id], |r| r.get::<_, i64>(0))? > 0 { Err(bad("还有镜头、声音或成片正在生成，等它做完再删。")) } else { Ok(()) } }
/// 把一部影片彻底删掉：记录、版本、素材和导出文件。别的影片还在用的素材留下
pub fn purge(a: &App, owner: &str, id: &str) -> R<()> {
    busy(a, "SELECT count(*) FROM segments s JOIN jobs j ON j.id=s.job WHERE j.project=? AND s.status IN ('queued','submitting','running','unknown')", id)?; busy(a, "SELECT count(*) FROM calls WHERE project=? AND status='running' AND kind IN ('voice','music','fx')", id)?; busy(a, "SELECT count(*) FROM exports WHERE project=? AND status IN ('queued','running')", id)?;
    let (files, dirs, keys) = {
        let mut db = a.db(); let tx = db.transaction()?;
        if tx.query_row("SELECT 1 FROM projects WHERE id=? AND owner=?", [id, owner], |_| Ok(())).optional()?.is_none() { return Err(gone()) }
        let keys: Vec<String> = { let mut q = tx.prepare("SELECT s.id FROM segments s JOIN jobs j ON j.id=s.job WHERE j.project=?1 UNION ALL SELECT id FROM calls WHERE project=?1")?; q.query_map([id], |r| r.get(0))?.collect::<std::result::Result<_, _>>()? };
        let others: Vec<String> = { let mut q = tx.prepare("SELECT doc FROM projects WHERE owner=? AND id<>? UNION ALL SELECT v.doc FROM versions v JOIN projects p ON p.id=v.project WHERE p.owner=?1 AND p.id<>?2")?; q.query_map([owner, id], |r| r.get(0))?.collect::<std::result::Result<_, _>>()? };
        // 连同记在早先删掉的影片名下、当时因为这一部还在用才留下的素材
        let all: Vec<(String, String)> = { let mut q = tx.prepare("SELECT id,ext FROM assets WHERE owner=?1 AND (project=?2 OR project NOT IN (SELECT id FROM projects))")?; q.query_map([owner, id], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<std::result::Result<_, _>>()? };
        let files: Vec<String> = all.into_iter().filter(|(x, _)| !others.iter().any(|d| d.contains(x))).map(|(x, e)| { tx.execute("DELETE FROM assets WHERE id=?", [&x])?; Ok(format!("{x}.{e}")) }).collect::<R<_>>()?;
        let dirs: Vec<String> = { let mut q = tx.prepare("SELECT id FROM exports WHERE project=?")?; q.query_map([id], |r| r.get(0))?.collect::<std::result::Result<_, _>>()? };
        for q in ["DELETE FROM wire WHERE key IN (SELECT s.id FROM segments s JOIN jobs j ON j.id=s.job WHERE j.project=?1 UNION ALL SELECT id FROM calls WHERE project=?1) OR task IN (SELECT s.external FROM segments s JOIN jobs j ON j.id=s.job WHERE j.project=?1 AND s.external<>'')", "DELETE FROM segments WHERE job IN (SELECT id FROM jobs WHERE project=?)", "DELETE FROM jobs WHERE project=?", "DELETE FROM quotes WHERE project=?", "DELETE FROM calls WHERE project=?", "DELETE FROM shares WHERE export IN (SELECT id FROM exports WHERE project=?)", "DELETE FROM exports WHERE project=?", "DELETE FROM versions WHERE project=?", "DELETE FROM snapshots WHERE project=?", "DELETE FROM wxdraft WHERE project=?", "DELETE FROM wxgone WHERE project=?", "DELETE FROM projects WHERE id=?"] { tx.execute(q, [id])?; }
        tx.commit()?; (files, dirs, keys)
    }; crate::relay::erase(a, &keys);
    for f in files { crate::media::drop_thumbs(a, f.split('.').next().unwrap_or("")); let _ = std::fs::remove_file(a.dir.join("assets").join(f)); } for d in dirs { let _ = std::fs::remove_dir_all(a.dir.join("exports").join(d)); } Ok(())
}
/// 自己改密码要先输旧的；管理员可以替别人重设。改完后其他设备都要重新登录
pub async fn password(u: User, State(a): State<S>, h: HeaderMap, axum::extract::Path(id): axum::extract::Path<String>, Json(b): Json<Value>) -> R<Response> {
    let own = id == u.id; if !own { over(&a, &u, &id, MANAGE)? }
    if own { let old: String = a.db().query_row("SELECT pass FROM users WHERE id=?", [&id], |r| r.get(0))?; let p = text(&b, "old").to_string(); let ok = tokio::task::spawn_blocking(move || PasswordHash::new(&old).is_ok_and(|h| argon2::Argon2::default().verify_password(p.as_bytes(), &h).is_ok())).await?; if !ok { tokio::time::sleep(std::time::Duration::from_secs(1)).await; return Err(bad("现在的密码不对。")) } }
    set_password(&a, &id, text(&b, "password"), own || u.admin)?; let whose = name_of(&a, &id)?; if own { a.did(&u, "login", "修改密码", "") } else { a.did_to(&u, &id, "重设密码", whose) }
    if own { session(&a, &h, &id) } else { Ok(Json(json!({"ok": true})).into_response()) }
}
/// 换密码，别处登录着的都退出。按编号换：算密码要一小会儿，这中间有人改了名，也不会换到别人头上。any 是管理员或本人，不是的只换得了普通用户的
pub fn set_password(a: &App, id: &str, pass: &str, any: bool) -> R<()> {
    let p = pass_hash(pass)?; let name: String = { let mut db = a.db(); let tx = db.transaction()?; if tx.execute("UPDATE users SET pass=?1 WHERE id=?2 AND (?3 OR (admin=0 AND post=''))", params![p, id, any])? == 0 { return Err(nobody()) }
        tx.execute("DELETE FROM sessions WHERE user=?", [id])?; let n = tx.query_row("SELECT name FROM users WHERE id=?", [id], |r| r.get(0))?; tx.commit()?; n };
    a.fails.lock().unwrap().remove(&name); Ok(())
}
/// 加减积分。不是管理员的，给不了自己和别的平台用户
pub async fn grant(Desk(me): Desk<GRANT>, State(a): State<S>, axum::extract::Path(id): axum::extract::Path<String>, Json(b): Json<Value>) -> R {
    over(&a, &me, &id, GRANT)?;
    let n = b["points"].as_i64().filter(|n| *n != 0 && n.abs() <= 1_000_000).ok_or_else(|| bad("请填一个整数，不能是 0，最多 100 万。"))?; let (name, note, by) = (name_of(&a, &id)?, text(&b, "note").chars().take(60).collect::<String>(), crate::staff::title_of(&a, &me)); let mut db = a.db(); let tx = db.transaction()?;
    if tx.execute("UPDATE users SET points=points+? WHERE id=? AND points+?>=0", params![n, id, n])? == 0 { let have: i64 = tx.query_row("SELECT points FROM users WHERE id=?", [&id], |r| r.get(0)).optional()?.ok_or_else(nobody)?; return Err(bad(format!("“{name}”只有 {have} 积分，不够扣 {} 积分。", -n))) }
    tx.execute("INSERT INTO ledger(user,delta,reason,ref,at) VALUES(?,?,?,?,?)", params![id, n, if note.is_empty() { format!("{by} {} 调整", me.name) } else { format!("{by} {} 调整：{note}", me.name) }, format!("grant-{}", token(8)), now()])?; let have: i64 = tx.query_row("SELECT points FROM users WHERE id=?", [&id], |r| r.get(0))?; tx.commit()?; a.did_to(&me, &id, "调整积分", format!("{name} {n:+} 积分{}", if note.is_empty() { String::new() } else { format!("，{note}") })); Ok(Json(json!({"ok": true, "points": have})))
}
/// 积分记录，一次 40 条；before 接着往前翻
pub async fn ledger(u: User, State(a): State<S>, axum::extract::Query(q): axum::extract::Query<std::collections::HashMap<String, String>>) -> R {
    let before = q.get("before").and_then(|x| x.parse().ok()).unwrap_or(i64::MAX); let db = a.db(); let mut s = db.prepare("SELECT id,delta,reason,ref,at FROM ledger WHERE user=? AND id<? ORDER BY id DESC LIMIT 41")?;
    let mut v: Vec<Value> = s.query_map(params![u.id, before], |r| Ok(json!({"id": r.get::<_, i64>(0)?, "delta": r.get::<_, i64>(1)?, "reason": r.get::<_, String>(2)?, "ref": r.get::<_, String>(3)?, "at": r.get::<_, i64>(4)?})))?.collect::<std::result::Result<_, _>>()?;
    // 用掉的 = 扣的减去退回的；拿到的 = 充值和管理员加的（以前开户还送过）；管理员扣回的单独算。退回的那一笔哪边都不算，和后台那个人的页面一样
    let more = v.len() > 40; v.truncate(40); let (got, used, taken): (i64, i64, i64) = db.query_row(&format!("SELECT coalesce(sum(CASE WHEN {0} OR delta<0 THEN 0 ELSE delta END),0),coalesce(-sum(CASE WHEN {0} THEN delta ELSE 0 END),0),coalesce(-sum(CASE WHEN ref LIKE 'grant-%' AND delta<0 THEN delta END),0) FROM ledger WHERE user=?", crate::admin::SPENT), [&u.id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?;
    // 成员看到的不写是哪位管理员调的：登录名不该让人人都知道
    if !u.admin { for x in v.iter_mut().filter(|x| x["ref"].as_str().is_some_and(|r| r.starts_with("grant-"))) { let t = x["reason"].as_str().unwrap_or(""); if let Some(i) = t.find(" 调整") { x["reason"] = json!(format!("管理员{}", t[i..].trim_start())) } } }
    // 花在哪部片子上的，带上那部片的封面。先把要的取齐、放开数据库，再逐部拆
    let job = |x: &Value| x["ref"].as_str().and_then(|r| r.find("job_").map(|i| r[i..].chars().take_while(|c| c.is_ascii_alphanumeric() || *c == '_').collect::<String>())); let (mut of, mut docs) = (std::collections::HashMap::new(), std::collections::HashMap::new());
    for id in v.iter().filter_map(job) { if of.contains_key(&id) { continue } let Some(p) = db.query_row("SELECT project FROM jobs WHERE id=?", [&id], |r| r.get::<_, String>(0)).optional()? else { continue }; if !docs.contains_key(&p) { if let Some(d) = db.query_row("SELECT doc FROM projects WHERE id=? AND owner=?", [&p, &u.id], |r| r.get::<_, String>(0)).optional()? { docs.insert(p.clone(), d); } } of.insert(id, p); }
    drop(s); drop(db); let covers: std::collections::HashMap<_, _> = docs.into_iter().map(|(p, d)| (p, serde_json::from_str::<crate::doc::Doc>(&d).map(|d| d.cover()).unwrap_or_default())).collect();
    for x in v.iter_mut() { if let Some(c) = job(x).and_then(|id| of.get(&id)).and_then(|p| covers.get(p)).filter(|c| !c.is_empty()) { x["cover"] = json!(c) } }
    Ok(Json(json!({"points": u.points, "items": v, "more": more, "got": got, "used": used, "taken": taken})))
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    pub(crate) fn app() -> (S, PathBuf) { let d = std::env::temp_dir().join(format!("yy-{}", token(6))); std::fs::create_dir_all(&d).unwrap(); let e = Engine::new(d.clone(), d.join("engine"), true).unwrap(); (App::open(d.clone(), e).unwrap(), d) }
    /// 样例对照。testdata 里每个“▸”后面是一句话，下面是当时跑出来的结果，和现在的比一遍，不一样就报出来。
    /// 改规则以后先看差别对不对，对的就 `REWRITE=1 cargo test samples_` 重写一遍，差别留在提交里给人看。
    /// 想试别的句子：一行一句写进文件（⏎ 表示换行），`CASES=文件 cargo test samples_ -- --nocapture`
    pub(crate) fn samples(file: &str, work: impl Fn(&str) -> String) {
        let run = |q: &str| work(&q.replace('⏎', "\n")).trim_end().to_string();
        if let Ok(f) = std::env::var("CASES") { for q in std::fs::read_to_string(f).unwrap().lines().filter(|l| !l.trim().is_empty() && !l.starts_with('#')) { println!("\n▸ {q}\n{}", run(q)) } return }
        let path = format!("{}/testdata/{file}", env!("CARGO_MANIFEST_DIR")); let old = std::fs::read_to_string(&path).unwrap(); let (mut new, mut bad) = (String::new(), vec![]);
        for b in old.split("▸ ").skip(1) { let (q, was) = b.split_once('\n').unwrap_or((b, "")); let (was, now) = (was.trim_end(), run(q)); if now != was { bad.push(format!("▸ {q}\n—— 原来\n{was}\n—— 现在\n{now}")) } new += &format!("▸ {q}\n{now}\n\n") }
        if std::env::var("REWRITE").is_ok() { return std::fs::write(&path, new).unwrap() } assert!(bad.is_empty(), "{} 句和 {file} 里的不一样：\n\n{}", bad.len(), bad[..bad.len().min(6)].join("\n\n"))
    }
    /// 假的模型服务收到的每一次提交：编号和内容
    pub(crate) type Got = Arc<std::sync::Mutex<Vec<(String, String)>>>;
    /// 编号、这个编号第几次来 → 回什么。回一段文字的，当成网关自己的错误页
    pub(crate) type Say = fn(&str, usize) -> (u16, Value);
    pub(crate) fn relay_up(l: tokio::net::TcpListener, say: Say) -> Got {
        async fn one(State((g, say)): State<(Got, Say)>, u: axum::http::Uri, h: HeaderMap, b: String) -> Response {
            // 成品放在 /f/ 下面，编号就是它的路径；回 200 就给出一个真的文件
            let file = u.path().starts_with("/f/"); let k = if file { u.path().to_string() } else { h.get("idempotency-key").and_then(|x| x.to_str().ok()).unwrap_or("").to_string() }; let n = { let mut g = g.lock().unwrap(); g.push((k.clone(), b)); g.iter().filter(|x| x.0 == k).count() };
            let (c, v) = say(&k, n); if file && c == 200 { return if k.ends_with(".wav") { wav() } else { include_bytes!("../testdata/tiny.png").to_vec() }.into_response() } let c = StatusCode::from_u16(c).unwrap(); match v { Value::String(t) => (c, t).into_response(), v => (c, Json(v)).into_response() }
        }
        let got = Got::default(); let r = axum::Router::new().route("/{*p}", axum::routing::any(one)).with_state((got.clone(), say)); tokio::spawn(axum::serve(l, r).into_future()); got
    }
    /// 一秒钟的无声录音
    fn wav() -> Vec<u8> { let n = 8000u32 * 2; let mut v = b"RIFF".to_vec(); v.extend((36 + n).to_le_bytes()); v.extend(b"WAVEfmt "); for x in [16u32, 0x0001_0001, 8000, 16000, 0x0010_0002] { v.extend(x.to_le_bytes()) } v.extend(b"data"); v.extend(n.to_le_bytes()); v.resize(44 + n as usize, 0); v }
    /// 要用到 ffprobe 的测试：构建机上没有它，就跳过
    pub(crate) fn has(tool: &str) -> bool { std::process::Command::new(tool).arg("-version").output().is_ok() }
    /// 在设置里填好模型服务和它的模型
    pub(crate) fn relay_set(a: &App, at: std::net::SocketAddr, list: Value) {
        let ids = |k: &str| list.as_array().unwrap().iter().filter(|m| m["modality"] == k).map(|m| m["id"].clone()).collect::<Vec<_>>();
        a.set_kv("relay", &json!({"url": format!("http://{at}"), "key": a.seal("k"), "public": "https://film.example.com", "videos": ids("video"), "images": ids("image")})).unwrap(); a.set_kv("relay_models", &json!({"at": now(), "list": list})).unwrap()
    }
    pub(crate) async fn relay(a: &App, list: Value, say: Say) -> Got { let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap(); relay_set(a, l.local_addr().unwrap(), list); relay_up(l, say) }
    /// 等到 ok 为止，最多 secs 秒
    pub(crate) async fn until(secs: u64, ok: impl Fn() -> bool) { for _ in 0..secs * 20 { if ok() { return } tokio::time::sleep(std::time::Duration::from_millis(50)).await } panic!("等了 {secs} 秒还没有等到") }
    /// 一下子来二十四个密码：只核对头八个，对的那个夹在里面也进不来。过十分钟再来就好；密码对的平常照样进，不占次数
    #[tokio::test] async fn guesses_sent_together_are_counted() {
        let (a, dir) = app(); create_user(&a, "mei", "right-one", false, false).unwrap(); let mut h = HeaderMap::new(); h.insert("x-yy", "1".parse().unwrap());
        let go = |p: String| { let (a, h) = (a.clone(), h.clone()); tokio::spawn(async move { login(State(a), h, Json(json!({"name": "mei", "password": p}))).await.map(|_| ()).map_err(|e| e.0.as_u16()) }) };
        let l: Vec<_> = (0..24).map(|i| go(if i == 23 { "right-one".into() } else { format!("wrong-{i}") })).collect(); let mut r = vec![]; for x in l { r.push(x.await.unwrap()) }
        assert_eq!((r.iter().filter(|x| **x == Err(401)).count(), r.iter().filter(|x| **x == Err(429)).count()), (8, 16), "{r:?}");
        a.fails.lock().unwrap().get_mut("mei").unwrap().1 = now() - 700_000; for _ in 0..10 { assert_eq!(go("right-one".into()).await.unwrap(), Ok(())) } assert!(a.fails.lock().unwrap().is_empty()); let _ = std::fs::remove_dir_all(dir);
    }
    /// 成员的积分记录里不写是哪位管理员调的：登录名不该让人人都知道。管理员自己看得到
    #[tokio::test] async fn an_admins_name_stays_out_of_the_history() {
        let (a, dir) = app(); let boss = create_user(&a, "老板 甲", "12345678", true, true).unwrap(); let mei = create_user(&a, "mei", "12345678", false, false).unwrap(); let who = |id: &str, admin: bool| User { id: id.into(), name: "老板 甲".into(), admin, points: 0 };
        for (id, note) in [(&mei, "试用"), (&mei, ""), (&boss, "")] { let _ = grant(Desk(who(&boss, true)), State(a.clone()), axum::extract::Path(id.clone()), Json(json!({"points": 5, "note": note}))).await.unwrap(); }
        let say = async |u: User| ledger(u, State(a.clone()), axum::extract::Query(Default::default())).await.unwrap().0["items"].as_array().unwrap().iter().filter(|x| x["delta"] == 5).map(|x| x["reason"].as_str().unwrap().to_string()).collect::<Vec<_>>(); assert_eq!(say(who(&mei, false)).await, ["管理员调整", "管理员调整：试用"]); assert_eq!(say(who(&boss, true)).await, ["管理员 老板 甲 调整"]); let _ = std::fs::remove_dir_all(dir);
    }
    /// 积分记录：花在哪部片子上，就带上那部片的封面；没有画面的、别人的片子不带
    #[tokio::test] async fn points_show_the_films_cover() {
        let (a, d) = app(); let mk = |n: &str| create_user(&a, n, "12345678", false, false).unwrap(); let (me, other) = (mk("a"), mk("b")); let film = |who: &str, still: &str| { let mut doc = Doc::blank(); if !still.is_empty() { doc.shots.push(serde_json::from_value(json!({"id": "K1", "still": still})).unwrap()) } new_project(&a.db(), who, &doc).unwrap().id };
        let (one, bare, his) = (film(&me, "lib:still-1"), film(&me, ""), film(&other, "lib:still-2")); { let db = a.db(); for (job, p) in [("job_a1", &one), ("job_b2", &bare), ("job_c3", &his)] { db.execute("INSERT INTO jobs VALUES(?,?,?,?,?,'image','m',NULL,NULL,'{}',1,?)", params![job, p, me, format!("q_{job}"), job, now()]).unwrap(); }
            for (r, n) in [("job_a1", -5), ("refund-job_a1", 2), ("job_b2", -1), ("job_c3", -1), ("voice-x", -1)] { db.execute("INSERT INTO ledger(user,delta,reason,ref,at) VALUES(?,?,'x',?,?)", params![me, n, r, now()]).unwrap(); } }
        let u = User { id: me.clone(), name: "a".into(), admin: false, points: 0 }; let v = ledger(u, State(a.clone()), axum::extract::Query(Default::default())).await.unwrap().0; let at = |r: &str| v["items"].as_array().unwrap().iter().find(|x| x["ref"] == r).unwrap()["cover"].clone();
        assert_eq!((at("job_a1"), at("refund-job_a1")), (json!("lib:still-1"), json!("lib:still-1"))); for r in ["job_b2", "job_c3", "voice-x"] { assert!(at(r).is_null(), "{r}") } let _ = std::fs::remove_dir_all(d);
    }
    /// 一边删、一边改同一条，在冲突框里选哪边就是哪边；选“我的”要留着的，回到原来的位置
    #[test] fn a_whole_line_can_be_chosen_either_way() {
        let (a, d) = app(); let me = create_user(&a, "a", "12345678", true, true).unwrap(); let line = |id: &str, t: &str| json!({"id": id, "actor_id": "narrator", "text": t, "start_ms": 0, "end_ms": 1000});
        let film = |l: Value| { let p = new_project(&a.db(), &me, &Doc::blank()).unwrap(); patch(&mut a.db(), &me, &p.id, p.seq, &json!({"lines": l}), &json!({})).unwrap().0 }; let three = || json!([line("D01", "一"), line("D02", "二"), line("D03", "三")]);
        let said = |p: &Project| p.doc.lines.iter().map(|l| format!("{}{}", l.id, l.text)).collect::<Vec<_>>().join(" ");
        for (his, mine, at, on_mine, on_his) in [
            (json!([line("D01", "一"), line("D02", "他改的"), line("D03", "三")]), json!([line("D01", "一"), line("D03", "三")]), "D02", "D01一 D03三", "D01一 D02他改的 D03三"),
            (json!([line("D01", "一"), line("D03", "三")]), json!([line("D01", "一"), line("D02", "我改的"), line("D03", "三")]), "D02", "D01一 D02我改的 D03三", "D01一 D03三"),
            (json!([line("D02", "二"), line("D03", "三")]), json!([line("D01", "我改的"), line("D02", "二"), line("D03", "三")]), "D01", "D01我改的 D02二 D03三", "D02二 D03三"),
        ] { for (who, want) in [("mine", on_mine), ("server", on_his)] {
            let p = film(three()); let _ = patch(&mut a.db(), &me, &p.id, p.seq, &json!({"lines": his}), &json!({})).unwrap(); let path = format!("/lines/{at}"); let go = |c: Value| patch(&mut a.db(), &me, &p.id, p.seq, &json!({"lines": mine}), &c);
            assert_eq!(go(json!({})).err().unwrap().0, StatusCode::CONFLICT); assert_eq!(said(&go(json!({path: who})).unwrap().0), want, "{at} 选 {who}");
        } } let _ = std::fs::remove_dir_all(d);
    }
    /// 存上了、页面却没等到回应的那几次，回头能问出来；没送到的、撞上了没存的，不会说成存上了
    #[tokio::test] async fn a_page_can_ask_which_saves_arrived() {
        use {crate::api, axum::extract::{Path as P, Query}};
        let (a, d) = app(); let me = create_user(&a, "a", "12345678", true, true).unwrap(); let u = || user_of(&a, &me).unwrap(); let p = new_project(&a.db(), &me, &Doc::blank()).unwrap();
        let save = async |id: &str, t: &str| api::patch(u(), State(a.clone()), P(p.id.clone()), Json(json!({"id": id, "base": p.seq, "patch": {"title": t}}))).await;
        let ask = async |q: &[(&str, &str)]| api::get(u(), State(a.clone()), P(p.id.clone()), Query(q.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect())).await.unwrap().0;
        assert!(save("k1", "一").await.is_ok()); assert_eq!(save("k2", "二").await.unwrap_err().0, StatusCode::CONFLICT);
        let v = ask(&[("tried", "k0,k1,k2")]).await; assert_eq!((&v["saved"], &v["doc"]["title"]), (&json!(["k1"]), &json!("一"))); assert!(ask(&[]).await.get("saved").is_none()); let _ = std::fs::remove_dir_all(d);
    }
    /// 影片列表可以只要最近的一部、只要点名的几部；别人的、回收站里的点了名也不给
    #[tokio::test] async fn the_list_can_be_asked_for_a_few_films() {
        use {crate::api, axum::extract::Query};
        let (a, d) = app(); let [me, other] = ["a", "b"].map(|n| create_user(&a, n, "12345678", n == "a", n == "a").unwrap()); let film = |who: &str, t: &str| { let mut x = Doc::blank(); x.title = t.into(); new_project(&a.db(), who, &x).unwrap().id };
        let ids = [film(&me, "一"), film(&me, "二"), film(&me, "三"), film(&other, "别人的")]; for (i, x) in ids.iter().enumerate() { a.db().execute("UPDATE projects SET updated=?2, deleted=?3 WHERE id=?1", params![x, i as i64, i == 2]).unwrap(); }
        let ask = async |q: &[(&str, &str)]| { let v = api::projects(user_of(&a, &me).unwrap(), State(a.clone()), Query(q.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect())).await.unwrap().0; v.as_array().unwrap().iter().map(|x| x["title"].as_str().unwrap().to_string()).collect::<Vec<_>>() };
        assert_eq!(ask(&[]).await, ["二", "一"]); assert_eq!(ask(&[("last", "")]).await, ["二"]); assert_eq!(ask(&[("deleted", "")]).await, ["三"]); assert_eq!(ask(&[("only", &ids.join(","))]).await, ["二", "一"]); assert_eq!(ask(&[("only", &ids[0])]).await, ["一"]); let _ = std::fs::remove_dir_all(d);
    }
    /// 一句的声音和它的长短、来历算一处：选了哪一边，几栏都用那一边的，只有一边改过的也是
    #[test] fn fields_that_go_together_follow_one_side() {
        let (a, d) = app(); let me = create_user(&a, "a", "12345678", true, true).unwrap(); let line = |audio: &str, ms: i64, own: bool| json!([{"id": "D01", "actor_id": "narrator", "text": "一", "start_ms": 0, "end_ms": 1000, "audio": audio, "audio_ms": ms, "original_voice": own}]);
        for (side, want) in [("mine", ("mine", 700, true)), ("server", ("his", 900, false))] {
            let p = new_project(&a.db(), &me, &Doc::blank()).unwrap(); let p = patch(&mut a.db(), &me, &p.id, p.seq, &json!({"lines": line("", 0, false)}), &json!({})).unwrap().0;
            let _ = patch(&mut a.db(), &me, &p.id, p.seq, &json!({"lines": line("his", 900, false)}), &json!({})).unwrap();
            let c = ["audio", "audio_ms", "original_voice"].map(|k| (format!("/lines/D01/{k}"), json!(side))).into_iter().chain([("/last_step".to_string(), json!("mine")), ("/lines/D09/audio".to_string(), json!(side))]).collect::<serde_json::Map<_, _>>();
            let n = patch(&mut a.db(), &me, &p.id, p.seq, &json!({"lines": line("mine", 700, true)}), &Value::Object(c)).unwrap().0; let l = &n.doc.lines[0]; assert_eq!((l.audio.as_str(), l.audio_ms, l.original_voice), want, "{side}");
        } let _ = std::fs::remove_dir_all(d);
    }
    #[tokio::test] async fn members_come_and_go() {
        let (a, d) = app(); let me = create_user(&a, "a", "12345678", true, true).unwrap(); let id = create_user(&a, "b", "12345678", false, false).unwrap(); let boss = || Admin(User { id: me.clone(), name: "a".into(), admin: true, points: 0 });
        let p = |x: &str| axum::extract::Path(x.to_string());
        assert!(edit_user(boss().0, State(a.clone()), p(&me), Json(json!({"off": true}))).await.is_err()); assert!(del_user(boss(), State(a.clone()), p(&me)).await.is_err());
        let mut h = HeaderMap::new(); h.insert("x-yy", "1".parse().unwrap()); let r = login(State(a.clone()), h.clone(), Json(json!({"name": "b", "password": "12345678"}))).await.unwrap();
        let mut c = HeaderMap::new(); c.insert(header::COOKIE, r.headers()[header::SET_COOKIE].to_str().unwrap().split(';').next().unwrap().parse().unwrap()); assert!(who(&a, &c).is_some());
        edit_user(boss().0, State(a.clone()), p(&id), Json(json!({"off": true}))).await.map(|_| ()).unwrap(); assert!(who(&a, &c).is_none()); assert_eq!(login(State(a.clone()), h, Json(json!({"name": "b", "password": "12345678"}))).await.unwrap_err().0, StatusCode::FORBIDDEN);
        new_project(&a.db(), &id, &Doc::blank()).unwrap(); std::fs::write(d.join("assets/ast_left.png"), "x").unwrap(); a.db().execute("INSERT INTO assets VALUES('ast_left',?,'prj_gone','image','n','png',1,'{}',0)", [&id]).unwrap(); del_user(boss(), State(a.clone()), p(&id)).await.map(|_| ()).unwrap(); assert!(!d.join("assets/ast_left.png").exists());
        for t in ["projects", "snapshots", "assets"] { assert_eq!(a.db().query_row(&format!("SELECT count(*) FROM {t}"), [], |r| r.get::<_, i64>(0)).unwrap(), 0) } std::fs::remove_dir_all(d).unwrap();
    }
    #[test] fn purge_keeps_shared_files() {
        let (a, d) = app(); let id = create_user(&a, "a", "12345678", true, true).unwrap(); let p = new_project(&a.db(), &id, &Doc::blank()).unwrap(); let mut two = Doc::blank(); two.audio.music = "ast_keep".into(); let p2 = new_project(&a.db(), &id, &two).unwrap();
        for x in ["ast_keep", "ast_drop"] { std::fs::write(d.join("assets").join(format!("{x}.png")), "x").unwrap(); a.db().execute("INSERT INTO assets VALUES(?,?,?,'image','n','png',1,'{}',0)", [x, &id, &p.id]).unwrap(); }
        assert!(purge(&a, "usr_other", &p.id).is_err()); purge(&a, &id, &p.id).unwrap(); assert!(d.join("assets/ast_keep.png").exists()); assert!(!d.join("assets/ast_drop.png").exists()); assert!(project_in(&a.db(), &id, &p.id).unwrap().is_none());
        // 最后一部还用着它的影片也删了：这张素材跟着删干净，不留在服务器上
        purge(&a, &id, &p2.id).unwrap(); assert!(!d.join("assets/ast_keep.png").exists()); assert_eq!(a.db().query_row("SELECT count(*) FROM assets", [], |r| r.get::<_, i64>(0)).unwrap(), 0); std::fs::remove_dir_all(d).unwrap();
    }
    /// 正在做声音的影片和它的主人删不掉：删了的话，做好的没有地方放，积分也退不回去
    #[tokio::test] async fn nothing_is_deleted_while_a_sound_is_being_made() {
        let (a, d) = app(); let me = create_user(&a, "a", "12345678", true, true).unwrap(); let id = create_user(&a, "b", "12345678", false, false).unwrap(); let p = new_project(&a.db(), &id, &Doc::blank()).unwrap().id; let boss = || Admin(User { id: me.clone(), name: "a".into(), admin: true, points: 0 });
        crate::admin::began(&a, crate::admin::Call { id: "ast_1", user: &id, project: &p, kind: "music", model: "m", title: "钢琴", points: 1 }); assert!(purge(&a, &id, &p).unwrap_err().1["error"].as_str().unwrap().contains("等它做完再删")); assert!(del_user(boss(), State(a.clone()), axum::extract::Path(id.clone())).await.is_err());
        crate::admin::ended(&a, "ast_1", Ok(())); purge(&a, &id, &p).unwrap(); del_user(boss(), State(a.clone()), axum::extract::Path(id.clone())).await.map(|_| ()).unwrap(); let _ = std::fs::remove_dir_all(d);
    }
}
