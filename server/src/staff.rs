//! 管理后台里的两种人。平台用户：帮着管这个平台的，按岗位给权限，管理员什么都能做。
//! 普通用户：来拍片的，网页上开的户、从微信来的。两边各有一页，谁能看哪一页、能做哪件事，都在这里定。
use crate::admin::{Q, Where, csv, list, tz};
use crate::app::*;
use crate::{admin, plan};
use axum::extract::{FromRef, FromRequestParts, Json, Path as P, Query, State};
use axum::http::request::Parts;
use axum::response::{IntoResponse, Response};
use rusqlite::{OptionalExtension, params};
use serde_json::{Value, json};
use std::collections::HashMap;

/// 能看的页、能做的事。Desk<N> 里的 N 是在这张表里的位置；存进库里的是前面的名字，只加不改
pub const CAN: [(&str, &str); 10] = [("overview", "概览"), ("users", "普通用户"), ("records", "生成记录"), ("models", "模型"), ("points", "积分流水"), ("pays", "充值订单"), ("logs", "日志"), ("lexicon", "词库"), ("manage", "管账号"), ("grant", "调整积分")];
pub const OVERVIEW: usize = 0;
pub const USERS: usize = 1;
pub const RECORDS: usize = 2;
pub const MODELS: usize = 3;
pub const POINTS: usize = 4;
pub const PAYS: usize = 5;
pub const LOGS: usize = 6;
pub const LEXICON: usize = 7;
pub const MANAGE: usize = 8;
pub const GRANT: usize = 9;
/// 岗位，和一开始给的权限；给的时候可以多给几样、少给几样。管理员不在这里，他什么都能做
const POSTS: [(&str, &str, &str); 3] = [("ops", "运营", "overview,users,records,models,points,lexicon,manage"), ("money", "财务", "overview,users,points,pays,grant"), ("care", "客服", "users,records,points,manage")];
const DAY: i64 = 86_400_000;

/// 这个人在后台能用哪几样。普通用户一样也没有
pub fn granted(a: &App, id: &str) -> Vec<&'static str> {
    let r: Option<(bool, String, String)> = a.db().query_row("SELECT admin,post,can FROM users WHERE id=? AND off=0", [id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).optional().ok().flatten();
    match r { Some((true, ..)) => CAN.iter().map(|x| x.0).collect(), Some((_, post, can)) if !post.is_empty() => CAN.iter().map(|x| x.0).filter(|k| can.split(',').any(|c| c == *k)).collect(), _ => vec![] }
}
pub fn may(a: &App, u: &User, k: usize) -> bool { u.admin || granted(a, &u.id).contains(&CAN[k].0) }
fn shut(k: usize) -> E { err(403, "post", format!("你的岗位没有开通“{}”。需要的话，请管理员在“平台用户”里给你加上。", CAN[k].1), json!({})) }
/// 进得了后台这一块的人：管理员都行，平台用户看给没给这一项。每次都现查，权限收回来马上就不能用了
pub struct Desk<const K: usize>(pub User);
impl<const K: usize, X: Send + Sync> FromRequestParts<X> for Desk<K> where S: FromRef<X> {
    type Rejection = E;
    async fn from_request_parts(p: &mut Parts, s: &X) -> R<Self> {
        let u = User::from_request_parts(p, s).await?; if may(&S::from_ref(s), &u, K) { return Ok(Desk(u)) }
        Err(if granted(&S::from_ref(s), &u.id).is_empty() { err(403, "admin", "只有管理员可以使用这里。", json!({})) } else { shut(K) })
    }
}
fn is_staff(a: &App, id: &str) -> R<bool> { a.db().query_row("SELECT admin=1 OR post<>'' FROM users WHERE id=?", [id], |r| r.get(0)).optional()?.ok_or_else(gone) }
/// 替别人改账号、加积分之前：不是管理员的，只能动普通用户，动不了自己和别的平台用户
pub fn over(a: &App, me: &User, id: &str, k: usize) -> R<()> {
    if me.admin { return Ok(()) } if !may(a, me, k) { return Err(if granted(a, &me.id).is_empty() { err(403, "admin", "只有管理员可以使用这里。", json!({})) } else { shut(k) }) }
    if is_staff(a, id)? { return Err(err(403, "staff", "平台用户的账号只有管理员能改。", json!({}))) } Ok(())
}
/// 登录的人是哪个岗位、能用哪几样：页面照着它列菜单
pub fn desk_of(a: &App, u: &User) -> Value { let l = granted(a, &u.id); json!({"post": if l.is_empty() { String::new() } else { title_of(a, u) }, "desk": l}) }

// ---------------------------------------------------------------- 平台用户
/// 这个人的岗位怎么称呼，记账、写日志用
pub fn title_of(a: &App, u: &User) -> String { if u.admin { return "管理员".into() } let p: String = a.db().query_row("SELECT post FROM users WHERE id=?", [&u.id], |r| r.get(0)).unwrap_or_default(); if p.is_empty() { "用户".into() } else { post_name(&p).into() } }
fn post_name(p: &str) -> &str { if p == "admin" { "管理员" } else { POSTS.iter().find(|x| x.0 == p).map_or("平台用户", |x| x.1) } }
/// 勾的那几样存成一串：不认得的不要；能管账号、能调积分的，得先看得到人
fn ticks(b: &Value, post: &str) -> R<String> {
    let l: Vec<&str> = match b["can"].as_array() { Some(l) => l.iter().filter_map(Value::as_str).collect(), None => POSTS.iter().find(|x| x.0 == post).map(|x| x.2.split(',').collect()).unwrap_or_default() };
    let has = |k: &str| l.contains(&k); let v: Vec<&str> = CAN.iter().map(|x| x.0).filter(|k| has(k) || *k == "users" && (has("manage") || has("grant"))).collect();
    if v.is_empty() { Err(bad("至少给一项，不然对方进不了管理后台。")) } else { Ok(v.join(",")) }
}
/// 定岗位：admin 是管理员，空的是改回普通用户
fn place(a: &App, id: &str, post: &str, b: &Value) -> R<()> {
    let (boss, post, can) = match post { "admin" => (true, "", String::new()), "" => (false, "", String::new()), p if POSTS.iter().any(|x| x.0 == p) => (false, p, ticks(b, p)?), _ => return Err(bad("没有这个岗位。")) };
    if boss || !post.is_empty() { let p: String = a.db().query_row("SELECT pass FROM users WHERE id=?", [id], |r| r.get(0)).optional()?.ok_or_else(gone)?; if p == "!" { return Err(bad("微信来的用户没有网页密码，登不上后台。请另开一个账号。")) } }
    let mut db = a.db(); let tx = db.transaction()?; if tx.execute("UPDATE users SET admin=?,post=?,can=? WHERE id=?", params![boss, post, can, id])? == 0 { return Err(gone()) } one_left(&tx)?; tx.commit()?; Ok(())
}
fn told(post: &str, b: &Value) -> String { if post == "admin" { return "管理员".into() } let l = ticks(b, post).unwrap_or_default(); format!("{}：{}", post_name(post), CAN.iter().filter(|x| l.split(',').any(|k| k == x.0)).map(|x| x.1).collect::<Vec<_>>().join("、")) }
pub async fn staff(Admin(_): Admin, State(a): State<S>) -> R {
    admin::flush(&a); let (t, db) = (now(), a.db());
    let mut s = db.prepare("SELECT u.id,u.name,u.admin,u.post,u.can,u.off,u.seen,u.created,u.note,(SELECT count(*) FROM sessions s WHERE s.user=u.id AND s.expires>?1),(SELECT coalesce(sum(n),0) FROM logs l WHERE l.user=u.id AND l.kind='admin' AND l.at>=?2),(SELECT ip FROM logs l WHERE l.user=u.id AND l.kind='login' AND l.ip<>'' ORDER BY id DESC LIMIT 1) FROM users u WHERE u.admin=1 OR u.post<>'' ORDER BY u.off,u.admin DESC,u.created")?;
    let v: Vec<Value> = s.query_map(params![t, t - 30 * DAY], |r| { let (boss, post): (bool, String) = (r.get(2)?, r.get(3)?); let can: String = r.get(4)?; Ok(json!({"id": r.get::<_, String>(0)?, "name": r.get::<_, String>(1)?, "admin": boss, "post": if boss { "admin".into() } else { post }, "can": if boss { json!([]) } else { json!(can.split(',').filter(|x| !x.is_empty()).collect::<Vec<_>>()) }, "off": r.get::<_, bool>(5)?, "seen": r.get::<_, i64>(6)?, "created": r.get::<_, i64>(7)?, "note": r.get::<_, String>(8)?, "devices": r.get::<_, i64>(9)?, "acts": r.get::<_, i64>(10)?, "ip": r.get::<_, Option<String>>(11)?})) })?.collect::<Result<_, _>>()?;
    Ok(Json(json!({"items": v, "posts": POSTS.map(|p| json!({"id": p.0, "name": p.1, "can": p.2.split(',').collect::<Vec<_>>()})), "can": CAN.map(|c| json!({"id": c.0, "name": c.1}))})))
}
/// 添加平台用户：新开一个账号，或者把一位普通用户请过来（user 写他的编号）
pub async fn hire(Admin(me): Admin, State(a): State<S>, Json(b): Json<Value>) -> R {
    let post = b["post"].as_str().unwrap_or(""); if post.is_empty() { return Err(bad("先选一个岗位。")) } if post != "admin" { if !POSTS.iter().any(|x| x.0 == post) { return Err(bad("没有这个岗位。")) } ticks(&b, post)?; }
    let id = match b["user"].as_str().filter(|x| !x.is_empty()) { Some(id) => { if is_staff(&a, id)? { return Err(bad("对方已经是平台用户了。")) } id.to_string() } None => create_user(&a, b["name"].as_str().unwrap_or("").trim(), b["password"].as_str().unwrap_or(""), false, false)? };
    if let Err(e) = place(&a, &id, post, &b) { if b["user"].as_str().is_none_or(str::is_empty) { a.db().execute("DELETE FROM users WHERE id=?", [&id])?; } return Err(e) }
    a.did_to(&me, &id, "添加平台用户", format!("{}，{}", name_of(&a, &id)?, told(post, &b))); Ok(Json(json!({"id": id})))
}
/// 换岗位、改权限、改回普通用户。不能改自己的，所以任何时候都至少有一位管理员
pub async fn repost(Admin(me): Admin, State(a): State<S>, P(id): P<String>, Json(b): Json<Value>) -> R {
    if id == me.id { return Err(bad("不能改自己的岗位。请让另一位管理员来改。")) } let post = b["post"].as_str().unwrap_or(""); let name = name_of(&a, &id)?; place(&a, &id, post, &b)?;
    a.did_to(&me, &id, if post.is_empty() { "改为普通用户" } else { "改平台用户的权限" }, if post.is_empty() { name } else { format!("{name}，{}", told(post, &b)) }); Ok(Json(json!({"ok": true})))
}

// ---------------------------------------------------------------- 普通用户
/// 一个人的生成，只留数数用得着的两样；算法和生成记录那一页的一样，两边的数才对得上
const TALLY: &str = "(SELECT j.user AS user,CASE WHEN s.status IN ('done','failed','cancelled') THEN s.status ELSE 'running' END AS status FROM jobs j CROSS JOIN segments s ON s.job=j.id UNION ALL SELECT user,CASE WHEN status IN ('done','failed') THEN status ELSE 'running' END FROM exports UNION ALL SELECT user,status FROM calls)";
/// 从哪儿来的：微信来的没有网页密码
const SRC: &str = "CASE WHEN u.pass='!' THEN 'wx' ELSE 'web' END";
/// 认出这一页是哪些人（哪些片子）以后，再去数他们的：整站只有一条数据库连接，把所有人都数一遍会拖住别人
fn fill(a: &App, v: &mut [Value], q: &str, on: &str, cols: &[&str]) -> R<()> {
    let ids: Vec<String> = v.iter().filter_map(|x| x["id"].as_str().map(String::from)).collect(); if ids.is_empty() { return Ok(()) } let some = ids.len() <= 400;
    let q = q.replace("{on}", &if some { format!("{on} IN ({})", vec!["?"; ids.len()].join(",")) } else { "1".into() }); let args: &[String] = if some { &ids } else { &[] };
    let m: HashMap<String, Vec<i64>> = { let db = a.db(); let mut s = db.prepare(&q)?; s.query_map(rusqlite::params_from_iter(args), |r| Ok((r.get(0)?, (1..=cols.len()).map(|i| r.get(i)).collect::<Result<_, _>>()?)))?.collect::<Result<_, _>>()? };
    for x in v.iter_mut() { let l = x["id"].as_str().and_then(|i| m.get(i)).cloned(); for (i, c) in cols.iter().enumerate() { x[*c] = json!(l.as_ref().map_or(0, |l| l[i])) } } Ok(())
}
pub async fn people(Desk(_): Desk<USERS>, State(a): State<S>, Query(q): Q) -> R<Response> {
    // 7 天、30 天都从当天零点往前数，和概览一个算法
    let day = admin::midnight(tz(&q)); let (week, month) = (day - 6 * DAY, day - 29 * DAY); let mut w = Where::new(); w.eq("src", q.get("src")); match q.get("q").map(|x| x.trim()).filter(|x| x.starts_with("usr_")) { Some(id) => { w.eq("id", Some(&id.to_string())); } None => { w.find(&["name", "note"], q.get("q")); } }
    match q.get("is").map_or("", |x| x) { "new" => w.and("created>=?", week), "seen" => w.and("seen>=?", week), "idle" => w.and("max(seen,created)<?", month) /* 还没来过的，从开户那天算起 */, "rich" => w.and("points>?", 0), "off" => w.and("off=?", 1), "paid" => w.and("EXISTS(SELECT 1 FROM pays x WHERE x.user=t.id AND x.status='paid')=?", 1), "never" => w.and("(EXISTS(SELECT 1 FROM jobs x WHERE x.user=t.id) OR EXISTS(SELECT 1 FROM exports x WHERE x.user=t.id) OR EXISTS(SELECT 1 FROM calls x WHERE x.user=t.id))=?", 0), _ => &mut w };
    // 按用掉、生成、充值排的，才需要先把所有人的合计算出来
    let (by, sum) = match q.get("sort").map_or("", |x| x) { "seen" => ("seen", String::new()), "points" => ("points", String::new()), "used" => ("rank", format!("SELECT user,-sum(delta) AS n FROM ledger WHERE {} GROUP BY user", admin::SPENT)), "made" => ("rank", format!("SELECT user,count(*) AS n FROM {TALLY} GROUP BY user")), "fen" => ("rank", "SELECT user,sum(fen) AS n FROM pays WHERE status='paid' GROUP BY user".into()), _ => ("created", String::new()) };
    let from = format!("(SELECT u.id AS id,u.name AS name,u.note AS note,{SRC} AS src,u.points AS points,u.off AS off,u.created AS created,u.seen AS seen,{} AS rank FROM users u {} WHERE u.admin=0 AND u.post='') t", if sum.is_empty() { "0" } else { "coalesce(k.n,0)" }, if sum.is_empty() { String::new() } else { format!("LEFT JOIN ({sum}) k ON k.user=u.id") });
    let (mut v, total) = list(&a, &q, &from, w, &["id", "name", "note", "src", "points", "off", "created", "seen"], &format!("{by} DESC,created DESC,id"))?;
    fill(&a, &mut v, &format!("SELECT user,-sum(delta) FROM ledger WHERE {{on}} AND {} GROUP BY user", admin::SPENT), "user", &["used"])?; fill(&a, &mut v, "SELECT user,sum(fen),count(*) FROM pays WHERE {on} AND status='paid' GROUP BY user", "user", &["fen", "paid"])?;
    fill(&a, &mut v, &format!("SELECT user,count(*),sum(status='done'),sum(status='failed') FROM {TALLY} WHERE {{on}} GROUP BY user"), "user", &["made", "done", "failed"])?; fill(&a, &mut v, "SELECT owner,count(*) FROM projects WHERE {on} AND deleted=0 GROUP BY owner", "owner", &["films"])?; fill(&a, &mut v, "SELECT owner,sum(size) FROM assets WHERE {on} GROUP BY owner", "owner", &["bytes"])?;
    if q.contains_key("csv") {
        let z = tz(&q); for x in &mut v { x["at"] = x["created"].clone(); x["src"] = json!(if x["src"] == "wx" { "微信" } else { "网页" }); x["state"] = json!(if x["off"] == 1 { "已停用" } else { "正常" }); x["yuan"] = json!(x["fen"].as_i64().unwrap_or(0) as f64 / 100.0); x["mb"] = json!(x["bytes"].as_i64().unwrap_or(0) >> 20); x["came"] = json!(x["seen"].as_i64().filter(|n| *n > 0).map_or(String::new(), |n| admin::time(n, z))) }
        return Ok(csv("users", &[("name", "用户"), ("note", "备注"), ("src", "来源"), ("state", "状态"), ("points", "积分"), ("used", "用掉"), ("yuan", "充值（元）"), ("made", "生成"), ("done", "做成"), ("failed", "失败"), ("films", "影片"), ("mb", "占用（MB）"), ("came", "上次来"), ("at", "加入时间")], &v, z))
    }
    let sum: Vec<i64> = a.db().query_row(&format!("SELECT count(*),coalesce(sum({SRC}='wx'),0),coalesce(sum(u.created>=?1),0),coalesce(sum(u.seen>=?1),0),coalesce(sum(u.points),0),coalesce(sum(u.off),0) FROM users u WHERE u.admin=0 AND u.post=''"), [week], |r| (0..6).map(|i| r.get(i)).collect())?;
    Ok(Json(json!({"items": v, "total": total, "size": admin::PAGE, "all": sum[0], "wx": sum[1], "fresh": sum[2], "seen": sum[3], "points": sum[4], "off": sum[5]})).into_response())
}
/// 用户页上多出来的：备注、从哪儿来、岗位，积分是怎么来怎么去的，最近 30 天每天的生成
pub fn more(a: &App, id: &str, q: &HashMap<String, String>, v: &mut Value) -> R<()> {
    let db = a.db(); let (note, src, post, can): (String, String, String, String) = db.query_row(&format!("SELECT u.note,{SRC},u.post,u.can FROM users u WHERE u.id=?"), [id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?;
    v["note"] = json!(note); v["src"] = json!(src); v["post"] = json!(if v["admin"] == true { "admin".into() } else { post.clone() }); v["post_name"] = json!(if v["admin"] == true { "管理员" } else if post.is_empty() { "" } else { post_name(&post) }); v["can"] = json!(can.split(',').filter(|x| !x.is_empty()).collect::<Vec<_>>());
    let s: Vec<i64> = db.query_row(&format!("SELECT coalesce(sum(CASE WHEN ref LIKE 'pay-%' THEN delta END),0),coalesce(sum(CASE WHEN ref LIKE 'grant-%' AND delta>0 THEN delta END),0),coalesce(sum(CASE WHEN ref LIKE 'grant-%' AND delta<0 THEN -delta END),0),coalesce(sum(CASE WHEN ref LIKE 'gift-%' OR ref LIKE 'open-%' THEN delta END),0),coalesce(-sum(CASE WHEN {0} THEN delta END),0),coalesce(sum(CASE WHEN ref LIKE 'refund-%' THEN delta END),0) FROM ledger WHERE user=?", admin::SPENT), [id], |r| (0..6).map(|i| r.get(i)).collect())?;
    let (fen, n): (i64, i64) = db.query_row("SELECT coalesce(sum(fen),0),count(*) FROM pays WHERE user=? AND status='paid'", [id], |r| Ok((r.get(0)?, r.get(1)?)))?;
    v["money"] = json!({"paid": s[0], "granted": s[1], "taken": s[2], "gift": s[3], "used": s[4], "back": s[5], "fen": fen, "orders": n}); drop(db);
    v["days"] = json!(30); v["chart"] = json!(admin::trend(a, Some(id), 30, tz(q))?); Ok(())
}
/// 影片：只看得到片名、档位这些和拍了几段，不打开内容
pub async fn films(Desk(me): Desk<USERS>, State(a): State<S>, Query(q): Q) -> R<Response> {
    let from = "(SELECT p.id AS id,p.updated AS at,p.created AS born,p.owner AS user,p.title AS title,p.deleted AS binned,coalesce(json_extract(p.doc,'$.level'),'') AS level,coalesce(json_extract(p.doc,'$.duration_ms'),0) AS ms,coalesce(json_extract(p.doc,'$.aspect'),'') AS aspect FROM projects p)";
    let mut w = Where::new(); w.eq("user", q.get("user")).since(&q).find(&["title"], q.get("q")); match q.get("is").map_or("", |x| x) { "all" => {} "bin" => { w.and("binned=?", 1); } _ => { w.and("binned=?", 0); } } let (mut v, total) = list(&a, &q, from, w, &["id", "at", "born", "title", "binned", "level", "ms", "aspect"], "at DESC,id")?;
    fill(&a, &mut v, "SELECT j.project,count(*),sum(s.points) FROM jobs j CROSS JOIN segments s ON s.job=j.id WHERE {on} AND s.status='done' AND s.asset<>'' GROUP BY j.project", "j.project", &["made", "points"])?;
    let see = may(&a, &me, RECORDS); /* 封面用的是生成的画面，看不了生成记录的就不给 */ { let db = a.db(); let mut s = db.prepare("SELECT s.id FROM jobs j CROSS JOIN segments s ON s.job=j.id WHERE j.project=? AND s.status='done' AND s.asset<>'' ORDER BY j.created DESC,s.idx LIMIT 1")?;
        for x in &mut v { if see && x["made"] != 0 && !q.contains_key("csv") { x["pic"] = json!(s.query_row([x["id"].as_str().unwrap_or("")], |r| r.get::<_, String>(0)).optional()?) } x["level"] = json!(plan::level_name(x["level"].as_str().unwrap_or(""))); x["secs"] = json!(x["ms"].as_i64().unwrap_or(0) as f64 / 1000.0); x["state"] = json!(if x["binned"] == 1 { "在回收站" } else { "" }) } }
    if q.contains_key("csv") { return Ok(csv("films", &[("at", "最近改动"), ("title", "片名"), ("level", "档位"), ("secs", "时长（秒）"), ("aspect", "画幅"), ("made", "拍成的段数"), ("points", "用掉积分"), ("state", "状态")], &v, tz(&q))) }
    Ok(Json(json!({"items": v, "total": total, "size": admin::PAGE})).into_response())
}
pub fn routes() -> axum::Router<S> {
    use axum::routing::{get, patch};
    axum::Router::new().route("/admin/people", get(people)).route("/admin/films", get(films)).route("/admin/staff", get(staff).post(hire)).route("/admin/staff/{id}", patch(repost))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::app::tests::app;
    use tower::ServiceExt;
    /// 直接放进库里，不算密码：几十个账号一眨眼就好
    fn put(a: &App, id: &str, admin: bool, post: &str, can: &str) -> String {
        let id = format!("usr_{id}"); a.db().execute("INSERT INTO users(id,name,pass,admin,points,created,post,can) VALUES(?1,?1,'x',?2,0,?3,?4,?5)", params![id, admin, now(), post, can]).unwrap();
        a.db().execute("INSERT INTO sessions VALUES(?,?,?)", params![hash(&id), id, now() + DAY]).unwrap(); id
    }
    async fn go(a: &S, who: &str, m: &str, p: &str, b: Value) -> (u16, Value, String) {
        let q = axum::http::Request::builder().method(m).uri(p).header("cookie", format!("yy_session={who}")).header("x-yy", "1").header("content-type", "application/json").body(axum::body::Body::from(b.to_string())).unwrap();
        let o = crate::api().layer(axum::middleware::from_fn_with_state(a.clone(), crate::calm::calm)).with_state(a.clone()).oneshot(q).await.unwrap(); let c = o.status().as_u16(); let t = String::from_utf8_lossy(&axum::body::to_bytes(o.into_body(), 8 << 20).await.unwrap()).to_string(); (c, serde_json::from_str(&t).unwrap_or_default(), t)
    }
    /// 每个接口要哪一项，没写的（"")只有管理员能用
    fn doors(u: &str, seg: &str) -> Vec<(&'static str, String, Value, &'static str)> {
        let e = json!({}); let l: Vec<(&'static str, String, Value, &'static str)> = vec![("GET", "/admin/overview".into(), e.clone(), "overview"), ("GET", "/admin/people".into(), e.clone(), "users"), ("GET", "/admin/people?csv".into(), e.clone(), "users"), ("GET", format!("/admin/users/{u}"), e.clone(), "users"), ("GET", format!("/admin/films?user={u}"), e.clone(), "users"),
            ("GET", "/admin/records".into(), e.clone(), "records"), ("GET", format!("/admin/records/{seg}"), e.clone(), "records"), ("GET", format!("/admin/records/{seg}/file"), e.clone(), "records"), ("GET", format!("/admin/records/{seg}/input/0"), e.clone(), "records"), ("GET", "/admin/models".into(), e.clone(), "models"), ("GET", "/admin/ledger".into(), e.clone(), "points"), ("GET", "/admin/pays".into(), e.clone(), "pays"), ("POST", "/admin/pays/x/check".into(), e.clone(), "pays"), ("GET", "/admin/logs".into(), e.clone(), "logs"),
            ("GET", "/terms".into(), e.clone(), "lexicon"), ("PUT", "/terms".into(), e.clone(), "lexicon"), ("POST", "/terms/none/publish".into(), e.clone(), "lexicon"), ("DELETE", "/terms/none/draft".into(), e.clone(), "lexicon"), ("PUT", "/styles".into(), e.clone(), "lexicon"), ("POST", "/styles/none/image".into(), e.clone(), "lexicon"),
            ("POST", "/users".into(), json!({"name": "", "password": ""}), "manage"), ("PATCH", format!("/users/{u}"), json!({"note": "老客户"}), "manage"), ("PATCH", format!("/users/{u}"), json!({"off": false}), "manage"), ("POST", format!("/users/{u}/password"), json!({"password": "短"}), "manage"), ("POST", format!("/admin/users/{u}/logout"), e.clone(), "manage"), ("POST", format!("/admin/records/{seg}/stop"), e.clone(), "manage"), ("POST", format!("/users/{u}/points"), json!({"points": 1}), "grant"),
            ("GET", "/users".into(), e.clone(), ""), ("DELETE", "/users/none".into(), e.clone(), ""), ("PATCH", format!("/users/{u}"), json!({"admin": false}), ""), ("GET", "/admin/staff".into(), e.clone(), ""), ("POST", "/admin/staff".into(), e.clone(), ""), ("PATCH", "/admin/staff/none".into(), e.clone(), ""), ("GET", "/admin/pay".into(), e.clone(), ""), ("PUT", "/admin/pay".into(), json!({"fen": "x"}), ""), ("PUT", "/relay".into(), json!({"models": "x"}), ""), ("GET", "/live".into(), e.clone(), ""), ("POST", "/live".into(), json!({"pick": "x"}), ""), ("DELETE", "/live".into(), e, "")]; l
    }
    #[tokio::test] async fn each_post_opens_its_own_doors() {
        let (a, d) = app(); let u = put(&a, "someone", false, "", ""); let guest = put(&a, "guest", false, "", ""); let boss = put(&a, "boss", true, "", ""); let t = now();
        let p = new_project(&a.db(), &u, &crate::doc::Doc::blank()).unwrap(); a.db().execute("INSERT INTO jobs VALUES('j',?,?,'q','r','video','m1',NULL,NULL,'{}',5,?)", params![p.id, u, t]).unwrap();
        a.db().execute("INSERT INTO segments(id,job,idx,title,start_ms,end_ms,payload,points,status,updated) VALUES('s1','j',0,'第 1 段',0,5000,'{}',5,'done',?)", [t]).unwrap();
        let mut who: Vec<(String, Vec<&str>)> = vec![(guest, vec![]), (boss.clone(), CAN.iter().map(|x| x.0).chain([""]).collect())];
        for (k, _, can) in POSTS { who.push((put(&a, k, false, k, can), can.split(',').collect())) } for (k, _) in CAN { who.push((put(&a, &format!("only_{k}"), false, "ops", k), vec![k])) }
        for (w, can) in &who { for (m, path, b, need) in doors(&u, "s1") {
            let (c, v, t) = go(&a, w, m, &path, b).await; let shut = c == 403; if shut { assert!(!v["error"].as_str().unwrap_or("系统异常").contains("系统异常"), "{w} {m} {path}：{t}") } assert_eq!(shut, !can.contains(&need), "{w} {m} {path} 要“{need}”：{c} {t}"); assert!(c != 401 && c < 500, "{w} {m} {path}：{c} {t}");
        } let me = go(&a, w, "GET", "/me", json!({})).await.1; assert_eq!(me["user"]["desk"].as_array().unwrap().len(), can.iter().filter(|x| !x.is_empty()).count(), "{w}"); }
        // 没有登录的，哪儿都进不去
        for (m, path, b, _) in doors(&u, "s1") { assert_eq!(go(&a, "nobody", m, &path, b).await.0, 401, "{m} {path}") }
        // 收回一项、停用，马上就不能用了
        let care = "usr_care"; assert_eq!(go(&a, care, "GET", "/admin/records", json!({})).await.0, 200); assert_eq!(go(&a, &boss, "PATCH", "/admin/staff/usr_care", json!({"post": "care", "can": ["users"]})).await.0, 200); let (c, e, _) = go(&a, care, "GET", "/admin/records", json!({})).await; assert!(c == 403 && e["error"].as_str().unwrap().contains("生成记录"), "{e}");
        assert_eq!(go(&a, &boss, "PATCH", "/users/usr_care", json!({"off": true})).await.0, 200); assert_eq!(go(&a, care, "GET", "/admin/people", json!({})).await.0, 401); std::fs::remove_dir_all(d).unwrap();
    }
    #[tokio::test] async fn staff_cannot_touch_each_other_or_climb() {
        let (a, d) = app(); let u = put(&a, "guest", false, "", ""); let boss = put(&a, "boss", true, "", ""); let ops = put(&a, "ops", false, "ops", POSTS[0].2); let all = put(&a, "all", false, "money", "users,manage,grant"); let e = || json!({});
        // 能管账号、能调积分的，也只动得了普通用户：动不了自己、别的平台用户、管理员，提不了自己的岗位
        for (w, x) in [(&all, &all), (&all, &ops), (&all, &boss), (&ops, &all)] {
            for (m, p, b) in [("POST", format!("/users/{x}/points"), json!({"points": 9})), ("PATCH", format!("/users/{x}"), json!({"off": true})), ("PATCH", format!("/users/{x}"), json!({"note": "x"})), ("PATCH", format!("/users/{x}"), json!({"admin": true})), ("PATCH", format!("/admin/staff/{x}"), json!({"post": "admin"})), ("DELETE", format!("/users/{x}"), e())] { let (c, v, _) = go(&a, w, m, &p, b).await; assert_eq!(c, 403, "{w} {m} {p}: {v}") }
            if w != x { for (m, p, b) in [("PATCH", format!("/users/{x}"), json!({"name": "改了"})), ("POST", format!("/users/{x}/password"), json!({"password": "12345678"})), ("POST", format!("/admin/users/{x}/logout"), e())] { assert_eq!(go(&a, w, m, &p, b).await.0, 403, "{w} {m} {p}") } }
        }
        assert_eq!(go(&a, &all, "POST", "/users", json!({"name": "x", "password": "12345678", "admin": true})).await.0, 403); assert_eq!(go(&a, &all, "PATCH", &format!("/users/{all}"), json!({"name": "小财"})).await.0, 200);
        // 普通用户：改名、备注、加减积分都行，留下是谁做的
        assert_eq!(go(&a, &all, "PATCH", &format!("/users/{u}"), json!({"name": "阿梅", "note": " 朋友介绍来的 "})).await.0, 200); assert_eq!(go(&a, &all, "POST", &format!("/users/{u}/points"), json!({"points": 50, "note": "试用"})).await.0, 200);
        let r: String = a.db().query_row("SELECT reason FROM ledger WHERE user=?", [&u], |r| r.get(0)).unwrap(); assert_eq!(r, "财务 小财 调整：试用"); assert_eq!(go(&a, &u, "GET", "/ledger", e()).await.1["items"][0]["reason"], "管理员调整：试用"); assert!(!go(&a, &u, "GET", "/ledger", e()).await.2.contains("朋友介绍"));
        // 管理员也动不了自己的岗位，所以总有一位在；没有的岗位、一项都不给、已经是平台用户的、微信来的，都说清楚
        for (p, b, w) in [(format!("/admin/staff/{boss}"), json!({"post": ""}), "不能改自己"), (format!("/admin/staff/{ops}"), json!({"post": "king"}), "没有这个岗位"), (format!("/admin/staff/{ops}"), json!({"post": "care", "can": []}), "至少给一项"), (format!("/admin/staff/{ops}"), json!({"post": "care", "can": ["fly"]}), "至少给一项")] { let (c, v, _) = go(&a, &boss, "PATCH", &p, b).await; assert!(c == 400 && v["error"].as_str().unwrap().contains(w), "{v}") }
        a.db().execute("INSERT INTO users(id,name,pass,admin,points,created) VALUES('usr_wx','微信用户 ab12','!',0,0,?)", [now()]).unwrap();
        for (b, w) in [(json!({"user": ops, "post": "care"}), "已经是平台用户"), (json!({"user": "usr_wx", "post": "care"}), "没有网页密码"), (json!({"user": u}), "先选一个岗位"), (json!({"name": "新人", "password": "短", "post": "care"}), "密码至少"), (json!({"name": "新人", "password": "12345678", "post": "king"}), "没有这个岗位")] { let (c, v, _) = go(&a, &boss, "POST", "/admin/staff", b).await; assert!(c == 400 && v["error"].as_str().unwrap().contains(w), "{v}") }
        assert_eq!(a.db().query_row("SELECT count(*) FROM users WHERE name='新人'", [], |r| r.get::<_, i64>(0)).unwrap(), 0);
        // 请一位普通用户过来，再改回去；多给一项管账号，看人的那一项自动带上
        assert_eq!(go(&a, &boss, "POST", "/admin/staff", json!({"user": u, "post": "care", "can": ["manage"]})).await.0, 200); let l = go(&a, &boss, "GET", "/admin/staff", e()).await.1; let x = l["items"].as_array().unwrap().iter().find(|x| x["id"] == u.as_str()).unwrap().clone(); assert_eq!((x["post"].clone(), x["can"].clone()), (json!("care"), json!(["users", "manage"])));
        let n = |l: &Value| l["total"].as_i64().unwrap(); let before = n(&go(&a, &boss, "GET", "/admin/people", e()).await.1); assert_eq!(go(&a, &boss, "PATCH", &format!("/admin/staff/{u}"), json!({"post": ""})).await.0, 200); assert_eq!(n(&go(&a, &boss, "GET", "/admin/people", e()).await.1), before + 1); assert_eq!(go(&a, &u, "GET", "/admin/people", e()).await.0, 403);
        // 新开一个，密码能登；设成管理员以后什么都能做
        let id = go(&a, &boss, "POST", "/admin/staff", json!({"name": "小客", "password": "12345678", "post": "care"})).await.1["id"].as_str().unwrap().to_string(); assert_eq!(granted(&a, &id), ["users", "records", "points", "manage"]); assert_eq!(go(&a, &boss, "PATCH", &format!("/admin/staff/{id}"), json!({"post": "admin"})).await.0, 200); assert_eq!(granted(&a, &id).len(), CAN.len());
        // 两位管理员同时把对方改掉、停用：两个请求都是还当着管理员的时候进来的，后做的那一下不算
        let two = |x: &str| Admin(User { id: x.into(), name: x.into(), admin: true, points: 0 }); let no = |e: E| e.1["error"].as_str().unwrap().to_string(); assert!(repost(two(&id), State(a.clone()), P(boss.clone()), Json(json!({"post": ""}))).await.is_ok()); assert!(no(repost(two(&boss), State(a.clone()), P(id.clone()), Json(json!({"post": "care"}))).await.unwrap_err()).contains("至少要留一位")); assert!(no(edit_user(two(&boss).0, State(a.clone()), P(id.clone()), Json(json!({"off": true}))).await.unwrap_err()).contains("至少要留一位")); assert!(may(&a, &user_of(&a, &id).unwrap(), LOGS)); a.db().execute("UPDATE users SET admin=1 WHERE id=?", [&boss]).unwrap();
        assert_eq!(go(&a, &boss, "PATCH", &format!("/users/{id}"), json!({"admin": false})).await.0, 200); assert!(granted(&a, &id).is_empty()); std::fs::remove_dir_all(d).unwrap();
    }
    #[tokio::test] async fn the_list_and_the_page_agree() {
        let (a, d) = app(); let boss = put(&a, "boss", true, "", ""); let see = put(&a, "see", false, "ops", "users"); let t = now(); let e = || json!({});
        let day = admin::midnight(-480 * 60_000); for i in 0..45 { let u = put(&a, &format!("u{i:02}"), false, "", ""); a.db().execute("UPDATE users SET created=?,seen=?,pass=? WHERE id=?", params![day - i * DAY + 1, day - i * 2 * DAY + 1, if i % 3 == 0 { "!" } else { "x" }, u]).unwrap(); }
        let (x, y) = ("usr_u01", "usr_u02"); let p = new_project(&a.db(), x, &crate::doc::Doc::blank()).unwrap(); new_project(&a.db(), x, &crate::doc::Doc::blank()).unwrap(); let led = |u: &str, n: i64, r: &str| { a.db().execute("INSERT INTO ledger(user,delta,reason,ref,at) VALUES(?,?,'x',?,?)", params![u, n, r, t]).unwrap(); a.db().execute("UPDATE users SET points=points+? WHERE id=?", params![n, u]).unwrap(); };
        for (i, (st, n)) in [("done", 5), ("failed", 5), ("queued", 7), ("cancelled", 3)].iter().enumerate() { a.db().execute("INSERT INTO jobs VALUES(?1,?2,?3,?1,?1,'video','m1',NULL,NULL,'{}',?4,?5)", params![format!("j{i}"), p.id, x, n, t]).unwrap(); a.db().execute("INSERT INTO segments(id,job,idx,title,start_ms,end_ms,payload,points,status,asset,updated) VALUES(?,?,0,'段',0,5000,'{}',?,?,?,?)", params![format!("s{i}"), format!("j{i}"), n, st, if *st == "done" { "ast_x" } else { "" }, t]).unwrap(); }
        a.db().execute("INSERT INTO exports(id,project,user,seq,spec,status,created) VALUES('e1',?,?,1,'{}','done',?)", params![p.id, x, t]).unwrap(); a.db().execute("INSERT INTO calls VALUES('c1',?,?,?,?,'voice','m2','配音','failed','',0)", params![t, t, x, p.id]).unwrap(); a.db().execute("INSERT INTO assets VALUES('ast_x',?,?,'video','a','mp4',4096,'{}',?)", params![x, p.id, t]).unwrap();
        a.db().execute("INSERT INTO pays(id,user,mch,app,way,fen,points,status,url,created,expires) VALUES('o1',?1,'','','native',10000,1000,'paid','',?2,?2),('o2',?1,'','','native',500,50,'closed','',?2,?2)", params![x, t]).unwrap();
        for (n, r) in [(1000, "pay-o1"), (200, "grant-a"), (-30, "grant-b"), (20, "gift-c"), (-5, "j0"), (-5, "j1"), (5, "refund-s1"), (-7, "j2"), (-3, "voice-1")] { led(x, n, r) } led(y, 40, "grant-d");
        // 单子上的数和这个人的页面一样；积分从哪来、到哪去，加起来正好是现在的积分
        let l = go(&a, &boss, "GET", "/admin/people?q=usr_u01", e()).await.1; let r = &l["items"][0]; let one = go(&a, &boss, "GET", &format!("/admin/users/{x}"), e()).await.1; let sum = |v: &Value| v.as_object().unwrap().values().map(|n| n.as_i64().unwrap()).sum::<i64>();
        for k in ["used", "films", "bytes", "points", "seen", "created", "note", "src"] { assert_eq!(r[k], one[k], "{k}") } assert_eq!((r["made"].as_i64().unwrap(), &r["done"], &r["failed"]), (sum(&one["records"]), &one["records"]["done"], &one["records"]["failed"])); assert_eq!((r["made"].clone(), r["done"].clone(), r["failed"].clone(), r["fen"].clone(), r["paid"].clone()), (json!(6), json!(2), json!(2), json!(10000), json!(1)));
        let m = &one["money"]; let g = |k: &str| m[k].as_i64().unwrap(); assert_eq!((g("paid"), g("granted"), g("taken"), g("gift"), g("used"), g("back"), g("fen"), g("orders")), (1000, 200, 30, 20, 15, 5, 10000, 1)); assert_eq!(g("paid") + g("granted") - g("taken") + g("gift") - g("used"), one["points"].as_i64().unwrap());
        assert_eq!(one["chart"].as_array().unwrap().len(), 30); assert_eq!(one["chart"][29]["done"], 2); assert_eq!(one["chart"][29]["failed"], 2); assert_eq!(one["chart"][29]["points"], 15);
        // 翻页、筛选、排序，和导出的是同一批人
        let ids = |v: &Value| v["items"].as_array().unwrap().iter().map(|x| x["id"].as_str().unwrap().to_string()).collect::<Vec<_>>(); let get = async |q: &str| go(&a, &boss, "GET", &format!("/admin/people?{q}"), e()).await.1;
        let (p1, p2) = (get("").await, get("page=2").await); assert_eq!((p1["total"].as_i64(), ids(&p1).len(), ids(&p2).len(), p1["all"].as_i64(), p1["wx"].as_i64()), (Some(45), 40, 5, Some(45), Some(15))); assert!(ids(&p1).iter().all(|x| !ids(&p2).contains(x)) && !ids(&p1).contains(&boss));
        for (q, n) in [("src=wx", 15), ("src=web", 30), ("is=new", 7), ("is=seen", 4), ("is=idle", 15), ("is=rich", 2), ("is=paid", 1), ("is=never", 44), ("is=off", 0), ("q=U0", 10), ("src=web&is=rich", 2)] { assert_eq!(get(q).await["total"].as_i64(), Some(n), "{q}") }
        for (q, first) in [("sort=points", x), ("sort=used", x), ("sort=made", x), ("sort=fen", x), ("sort=seen", "usr_u00"), ("", "usr_u00")] { assert_eq!(ids(&get(q).await)[0], first, "{q}") }
        // 刚开户、还没来过的，不算“很久没来”；概览里的数和名单上的一样；删进回收站的影片另外看
        a.db().execute("UPDATE users SET seen=0 WHERE id IN ('usr_u03','usr_u40')", []).unwrap(); assert_eq!(get("is=idle").await["total"], 15); let o = go(&a, &boss, "GET", "/admin/overview", e()).await.1; let l = get("").await; assert_eq!((&o["users"], &o["new_users"], &o["active"]), (&l["all"], &l["fresh"], &l["seen"])); assert_eq!((&o["made"], &o["made"]), (&json!(6), &go(&a, &boss, "GET", "/admin/records?days=7", e()).await.1["total"]));
        let bin = new_project(&a.db(), y, &crate::doc::Doc::blank()).unwrap(); a.db().execute("UPDATE projects SET deleted=1 WHERE id=?", [&bin.id]).unwrap(); for (q, n) in [("", 0), ("&is=bin", 1), ("&is=all", 1)] { assert_eq!(go(&a, &boss, "GET", &format!("/admin/films?user={y}{q}"), e()).await.1["total"], n, "{q}") }
        let t2 = go(&a, &boss, "GET", "/admin/people?csv&is=rich", e()).await.2; assert_eq!(t2.lines().count(), 3); assert!(t2.contains("\"usr_u01\",\"\",\"网页\",\"正常\",\"1175\",\"15\",\"100.0\",\"6\",\"2\",\"2\",\"2\""), "{t2}");
        // 影片：看得了生成记录的，才给封面
        let f = go(&a, &boss, "GET", &format!("/admin/films?user={x}"), e()).await.1; assert_eq!(f["total"], 2); let top = f["items"].as_array().unwrap().iter().find(|v| v["id"] == p.id.as_str()).unwrap(); assert_eq!((top["made"].clone(), top["points"].clone(), top["pic"].clone()), (json!(1), json!(5), json!("s0"))); assert!(!go(&a, &see, "GET", &format!("/admin/films?user={x}"), e()).await.2.contains("\"pic\"")); std::fs::remove_dir_all(d).unwrap();
    }
}
