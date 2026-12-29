//! 微信支付（官方商户号，APIv3）：充值积分。电脑上扫码（Native），手机浏览器里跳微信（H5，要在商户平台另外开通）。
//! 到账只认两样：微信签过名的通知，和我们主动去查的结果。两边谁先到都行，同一单只加一次积分。
use crate::app::*;
use aes_gcm::aead::{Aead, KeyInit, Payload};
use aes_gcm::{Aes256Gcm, Nonce};
use anyhow::{Context, anyhow, bail};
use axum::Json;
use axum::body::Bytes;
use axum::extract::{Path as P, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use base64::prelude::{BASE64_STANDARD as B64, Engine as _};
use ring::signature::{self, RsaKeyPair};
use rusqlite::{OptionalExtension, params};
use serde_json::{Value, json};
use std::time::Duration;

pub const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS pays(id TEXT PRIMARY KEY, user TEXT NOT NULL, mch TEXT NOT NULL, app TEXT NOT NULL, way TEXT NOT NULL, fen INT NOT NULL, points INT NOT NULL, status TEXT NOT NULL, url TEXT NOT NULL, tx TEXT NOT NULL DEFAULT '', asked INT NOT NULL DEFAULT 0, created INT NOT NULL, expires INT NOT NULL, paid INT NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS pays_open ON pays(status, expires);
CREATE INDEX IF NOT EXISTS pays_user ON pays(user, created);
";
const HOST: &str = "https://api.mch.weixin.qq.com";
/// 一单能付多久；到点就去微信那边关掉
const LIFE: i64 = 15 * 60_000;
/// 一次最少、最多充多少元
const YUAN: (i64, i64) = (1, 5000);

fn s<'a>(v: &'a Value, k: &str) -> &'a str { v[k].as_str().unwrap_or("") }
fn conf(a: &App) -> Value { a.kv("pay") }
/// 1 元多少积分
fn rate(c: &Value) -> i64 { c["rate"].as_i64().unwrap_or(10) }
fn packs(c: &Value) -> Vec<i64> { let l: Vec<i64> = c["packs"].as_array().into_iter().flatten().filter_map(|x| x.as_i64()).collect(); if l.is_empty() { vec![10, 30, 50, 100, 200, 500] } else { l } }
/// 六样都填好了
fn ready(c: &Value) -> bool { ["mchid", "appid", "serial", "key", "v3", "pubid", "pub"].iter().all(|k| !s(c, k).is_empty()) }
fn open(a: &App, c: &Value) -> bool { ready(c) && c["on"] == true && notify_url(a).is_some() }
/// 微信要求 https、外网能到、不带参数
fn notify_url(a: &App) -> Option<String> { crate::relay::public(a).filter(|u| u.starts_with("https://")).map(|u| format!("{}/api/pay/notify", u.trim_end_matches('/'))) }

// ---------------------------------------------------------------- 签名和验签
fn pem(t: &str) -> anyhow::Result<Vec<u8>> { let b: String = t.lines().map(str::trim).filter(|l| !l.starts_with("-----")).collect(); B64.decode(b).context("不是 PEM 格式") }
fn key_pair(t: &str) -> anyhow::Result<RsaKeyPair> { RsaKeyPair::from_pkcs8(&pem(t)?).map_err(|e| anyhow!("{e}")) }
/// 微信支付公钥文件是 SPKI 外壳，ring 只认里面那一层：剥开两层取出来
fn inner(der: &[u8]) -> anyhow::Result<Vec<u8>> {
    fn item(b: &[u8], tag: u8) -> anyhow::Result<(&[u8], &[u8])> {
        if b.len() < 2 || b[0] != tag { bail!("不是 RSA 公钥") } let (n, at) = if b[1] < 0x80 { (b[1] as usize, 2) } else { let k = (b[1] & 0x7f) as usize; if k == 0 || k > 4 || b.len() < 2 + k { bail!("不是 RSA 公钥") } (b[2..2 + k].iter().fold(0usize, |n, x| n << 8 | *x as usize), 2 + k) };
        if b.len() - at < n { bail!("公钥不完整") } Ok((&b[at..at + n], &b[at + n..]))
    }
    let (all, _) = item(der, 0x30)?; let (_, rest) = item(all, 0x30)?; let (bits, _) = item(rest, 0x03)?; if bits.first() != Some(&0) { bail!("不是 RSA 公钥") } item(&bits[1..], 0x30)?; Ok(bits[1..].to_vec())
}
fn sign(k: &RsaKeyPair, m: &str) -> String { let mut o = vec![0; k.public().modulus_len()]; k.sign(&signature::RSA_PKCS1_SHA256, &ring::rand::SystemRandom::new(), m.as_bytes(), &mut o).expect("签名"); B64.encode(o) }
/// 应答和通知都要验：时间差五分钟以内，签名用的是我们存着的那把公钥
fn genuine(c: &Value, h: &HeaderMap, body: &[u8]) -> anyhow::Result<()> {
    let g = |k: &str| h.get(k).and_then(|x| x.to_str().ok()).unwrap_or(""); let (t, n, sig, no) = (g("wechatpay-timestamp"), g("wechatpay-nonce"), g("wechatpay-signature"), g("wechatpay-serial"));
    if no != s(c, "pubid") { bail!("签名用的公钥编号对不上：{}", no.chars().take(60).collect::<String>()) }
    if t.parse::<i64>().map_or(true, |t| (now() / 1000 - t).abs() > 300) { bail!("时间差得太多，服务器的时间可能不准") }
    let m = [t.as_bytes(), b"\n", n.as_bytes(), b"\n", body, b"\n"].concat(); let k = inner(&pem(s(c, "pub"))?)?;
    signature::UnparsedPublicKey::new(&signature::RSA_PKCS1_2048_8192_SHA256, k).verify(&m, &B64.decode(sig).context("签名不是 base64")?).map_err(|_| anyhow!("签名不对"))
}
/// 向微信发一次请求。返回状态码和内容；成功的应答验过签名才算数
async fn call(a: &App, c: &Value, method: &str, path: &str, body: Option<&Value>) -> anyhow::Result<(u16, Value)> {
    let k = key_pair(&a.unseal(s(c, "key")).context("商户私钥解不开，请重新填写")?)?; let b = body.map(|b| b.to_string()).unwrap_or_default(); let (t, n) = (now() / 1000, token(16));
    let sig = sign(&k, &format!("{method}\n{path}\n{t}\n{n}\n{b}\n")); let auth = format!("WECHATPAY2-SHA256-RSA2048 mchid=\"{}\",nonce_str=\"{n}\",signature=\"{sig}\",timestamp=\"{t}\",serial_no=\"{}\"", s(c, "mchid"), s(c, "serial"));
    let host = if s(c, "host").is_empty() { HOST } else { s(c, "host") };
    let q = a.http.request(method.parse()?, format!("{host}{path}")).header("authorization", auth).header("accept", "application/json").header("content-type", "application/json").header("user-agent", "yiyu/1.0").header("wechatpay-serial", s(c, "pubid")).timeout(Duration::from_secs(15));
    let r = if body.is_some() { q.body(b) } else { q }.send().await.map_err(|_| anyhow!("连不上微信支付"))?; let (code, h) = (r.status().as_u16(), r.headers().clone()); let b = r.bytes().await.map_err(|_| anyhow!("微信支付的回应中断了"))?;
    // 带着签名的都验，出错的回话也验：公钥填错了，开通前那一问就看得出来
    if (200..300).contains(&code) || h.contains_key("wechatpay-signature") { genuine(c, &h, &b).context("微信的回话验不过，微信支付公钥或公钥 ID 可能填错了")? } Ok((code, serde_json::from_slice(&b).unwrap_or(Value::Null)))
}
fn said(code: u16, v: &Value) -> String { format!("微信支付返回 {code} {} {}", s(v, "code"), s(v, "message")) }

// ---------------------------------------------------------------- 下单
/// 微信要的时间写法：2026-12-28T15:04:05+08:00
fn stamp(ms: i64) -> String { format!("{}+08:00", crate::admin::time(ms, -480 * 60_000).replace(' ', "T")) }
fn qr(url: &str) -> anyhow::Result<String> {
    let q = qrcodegen::QrCode::encode_text(url, qrcodegen::QrCodeEcc::Medium).map_err(|_| anyhow!("二维码画不下"))?; let n = q.size(); let mut p = String::new();
    for y in 0..n { for x in 0..n { if q.get_module(x, y) { p += &format!("M{} {}h1v1h-1z", x + 3, y + 3) } } }
    Ok(format!("<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 {0} {0}\" shape-rendering=\"crispEdges\"><path fill=\"#fff\" d=\"M0 0h{0}v{0}H0z\"/><path d=\"{p}\"/></svg>", n + 6))
}
pub async fn info(_: User, State(a): State<S>) -> R { let c = conf(&a); Ok(Json(json!({"on": open(&a, &c), "rate": rate(&c), "packs": packs(&c), "min": YUAN.0, "max": YUAN.1, "h5": c["h5"] == true}))) }
fn show(id: &str, way: &str, fen: i64, points: i64, url: &str, expires: i64) -> R { Ok(Json(json!({"id": id, "way": way, "fen": fen, "points": points, "left": expires - now(), "url": if way == "h5" { url } else { "" }, "qr": if way == "native" { qr(url)? } else { String::new() }}))) }
pub async fn create(u: User, State(a): State<S>, h: HeaderMap, Json(b): Json<Value>) -> R {
    let c = conf(&a); if !open(&a, &c) { return Err(err(422, "pay_off", "现在不能充值，请联系客服。", json!({}))) }
    let yuan = b["yuan"].as_i64().filter(|n| (YUAN.0..=YUAN.1).contains(n)).ok_or_else(|| bad(format!("充值金额要是 {} 到 {} 元之间的整数。", YUAN.0, YUAN.1)))?; let way = if b["way"] == "h5" && c["h5"] == true { "h5" } else { "native" }; let (fen, points) = (yuan * 100, yuan * rate(&c));
    // 他看着的价和现在的不一样（管理员刚改过）：先让他看新的
    if b["points"].as_i64().is_some_and(|n| n != points) { return Err(err(409, "price", format!("价格刚刚改过：现在 {yuan} 元是 {points} 积分，请重新确认。"), json!({}))) }
    // 刚才同样的一单还没付：接着用那一单，不另开。H5 的链接五分钟就过期，只在四分钟里接着用
    let left = if way == "h5" { LIFE - 4 * 60_000 } else { 2 * 60_000 };
    let old: Option<(String, String, i64)> = a.db().query_row("SELECT id,url,expires FROM pays WHERE user=? AND status='new' AND way=? AND fen=? AND points=? AND mch=? AND app=? AND url<>'' AND expires>? ORDER BY created DESC LIMIT 1", params![u.id, way, fen, points, s(&c, "mchid"), s(&c, "appid"), now() + left], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).optional()?;
    if let Some((id, url, ex)) = old { return show(&id, way, fen, points, &url, ex) }
    if a.db().query_row("SELECT count(*) FROM pays WHERE user=? AND created>?", params![u.id, now() - 3_600_000], |r| r.get::<_, i64>(0))? >= 30 { return Err(err(429, "slow", "这一小时下的充值单太多了，过一会儿再来。", json!({}))) }
    // 先记下再去下单：微信那边万一收了、我们没等到回话，也查得回来
    let (id, ex) = (format!("yy{}", token(14)), now() + LIFE); a.db().execute("INSERT INTO pays(id,user,mch,app,way,fen,points,status,url,created,expires) VALUES(?,?,?,?,?,?,?,'new','',?,?)", params![id, u.id, s(&c, "mchid"), s(&c, "appid"), way, fen, points, now(), ex])?;
    let mut q = json!({"appid": c["appid"], "mchid": c["mchid"], "description": format!("一语成影 {points} 积分"), "out_trade_no": id, "time_expire": stamp(ex), "notify_url": notify_url(&a), "amount": {"total": fen, "currency": "CNY"}});
    if way == "h5" { let ip = crate::admin::ip(&h); q["scene_info"] = json!({"payer_client_ip": if ip.parse::<std::net::IpAddr>().is_ok() { ip } else { "127.0.0.1".into() }, "h5_info": {"type": "Wap"}}) }
    let r = call(&a, &c, "POST", &format!("/v3/pay/transactions/{way}"), Some(&q)).await; let url = match &r { Ok((200, v)) => s(v, if way == "h5" { "h5_url" } else { "code_url" }).to_string(), _ => String::new() };
    if url.is_empty() { let why = match r { Ok((n, v)) => said(n, &v), Err(e) => e.to_string() }; a.log("error", "system", (&u.id, &u.name), "微信支付没有下成单", &why); return Err(err(502, "pay", why, json!({}))) }
    a.db().execute("UPDATE pays SET url=? WHERE id=?", [&url, &id])?; show(&id, way, fen, points, &url, ex)
}

// ---------------------------------------------------------------- 到账
/// 微信说这一单付了：核对商户、金额，加积分。只有第一次有效。返回这次加了没有
fn settle(a: &App, t: &Value) -> anyhow::Result<bool> {
    let id = s(t, "out_trade_no"); if s(t, "trade_state") != "SUCCESS" { bail!("{id}：不是支付成功") }
    let mut db = a.db(); let tx = db.transaction()?; let (user, fen, points, st, mch, app): (String, i64, i64, String, String, String) = tx.query_row("SELECT user,fen,points,status,mch,app FROM pays WHERE id=?", [id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?))).optional()?.ok_or_else(|| anyhow!("{id}：没有这一单"))?;
    if st == "paid" || st == "owed" { return Ok(false) } if s(t, "mchid") != mch || s(t, "appid") != app { bail!("{id}：商户号或 AppID 和下单时的对不上") } if t["amount"]["total"].as_i64() != Some(fen) || t["amount"]["currency"].as_str().is_some_and(|x| x != "CNY") { bail!("{id}：金额对不上，应付 {fen} 分，实付 {}", t["amount"]["total"]) }
    if tx.execute("UPDATE pays SET status='paid',tx=?,paid=? WHERE id=? AND status<>'paid'", params![s(t, "transaction_id"), now(), id])? == 0 { return Ok(false) }
    if tx.execute("UPDATE users SET points=points+? WHERE id=?", params![points, user])? == 0 { tx.execute("UPDATE pays SET status='owed' WHERE id=?", [id])?; tx.commit()?; drop(db); a.log("error", "system", ("", ""), "付款的用户已经删除，请到商户平台退款", format!("{} 元，单号 {id}", fen / 100)); return Ok(false) }
    tx.execute("INSERT INTO ledger(user,delta,reason,ref,at) VALUES(?,?,?,?,?)", params![user, points, format!("微信充值 {} 元", fen / 100), format!("pay-{id}"), now()])?; tx.commit()?; drop(db);
    a.log("info", "work", (&user, &name_of(a, &user).unwrap_or_default()), "充值到账", format!("{} 元，{points} 积分，单号 {id}", fen / 100)); Ok(true)
}
/// 去微信查一单。过了时间还没付的关掉
async fn ask(a: &App, c: &Value, id: &str) -> anyhow::Result<()> {
    a.db().execute("UPDATE pays SET asked=? WHERE id=?", params![now(), id])?; let (n, v) = call(a, c, "GET", &format!("/v3/pay/transactions/out-trade-no/{id}?mchid={}", s(c, "mchid")), None).await?;
    let shut = |a: &App| a.db().execute("UPDATE pays SET status='closed' WHERE id=? AND status='new'", [id]); let late = a.db().query_row("SELECT expires<? FROM pays WHERE id=?", params![now(), id], |r| r.get::<_, bool>(0))?;
    match (n, s(&v, "trade_state")) {
        (200, "SUCCESS") => { settle(a, &v)?; } (200, "CLOSED" | "REVOKED" | "PAYERROR" | "REFUND") => { shut(a)?; } (200, _) if late => { let (n, v) = call(a, c, "POST", &format!("/v3/pay/transactions/out-trade-no/{id}/close"), Some(&json!({"mchid": c["mchid"]}))).await?; if n == 204 || n == 200 { shut(a)?; } else { bail!(said(n, &v)) } }
        (200, _) => {} (404, _) if late => { shut(a)?; } (404, _) => {} _ => bail!(said(n, &v)),
    } Ok(())
}
fn state(a: &App, user: &str, id: &str) -> R<Value> { Ok(a.db().query_row("SELECT status,points,fen,asked,created FROM pays WHERE id=? AND user=?", [id, user], |r| Ok(json!({"id": id, "state": r.get::<_, String>(0)?, "points": r.get::<_, i64>(1)?, "fen": r.get::<_, i64>(2)?, "asked": r.get::<_, i64>(3)?, "created": r.get::<_, i64>(4)?}))).optional()?.ok_or_else(gone)?) }
/// 页面在等付款结果：通知还没到的，隔几秒自己去查一次
pub async fn get(u: User, State(a): State<S>, P(id): P<String>) -> R {
    let v = state(&a, &u.id, &id)?; let c = conf(&a);
    if v["state"] == "new" && ready(&c) && now() - v["asked"].as_i64().unwrap_or(0).max(v["created"].as_i64().unwrap_or(0)) > 4000 { if let Err(e) = ask(&a, &c, &id).await { tracing::warn!("微信支付查单 {id}：{e:#}") } }
    let mut v = state(&a, &u.id, &id)?; v["have"] = json!(a.db().query_row("SELECT points FROM users WHERE id=?", [&u.id], |r| r.get::<_, i64>(0))?); Ok(Json(v))
}
/// 微信的付款通知。验不过就回 4xx，它会再发；别的都在这里做完，几毫秒的事
pub async fn notify(State(a): State<S>, h: HeaderMap, b: Bytes) -> Response {
    let c = conf(&a); /* 谁都能往这里发，验不过的一分钟最多记一条，免得被人刷满日志 */ static SAID: std::sync::atomic::AtomicI64 = std::sync::atomic::AtomicI64::new(0);
    let no = |e: anyhow::Error| { use std::sync::atomic::Ordering::Relaxed; let t = now(); if ready(&c) && t - SAID.load(Relaxed) > 60_000 { SAID.store(t, Relaxed); tracing::warn!("微信支付通知没有收下：{e:#}") } (StatusCode::BAD_REQUEST, Json(json!({"code": "FAIL", "message": "失败"}))).into_response() };
    if !ready(&c) { return no(anyhow!("还没有接入")) } if let Err(e) = genuine(&c, &h, &b) { return no(e) }
    let t = match serde_json::from_slice::<Value>(&b).map_err(Into::into).and_then(|v| opened(&a, &c, &v["resource"])) { Ok(t) => t, Err(e) => { a.log("error", "system", ("", ""), "微信支付的付款通知解不开", format!("{e:#}。到账会慢一两分钟，请到设置里重填 APIv3 密钥")); return no(e) } };
    if s(&t, "trade_state") == "SUCCESS" && let Err(e) = settle(&a, &t) { a.log("error", "system", ("", ""), "收到付款但没有加上积分", format!("{e:#}")); return no(e) }
    StatusCode::NO_CONTENT.into_response()
}
fn opened(a: &App, c: &Value, r: &Value) -> anyhow::Result<Value> {
    let k = a.unseal(s(c, "v3")).context("APIv3 密钥解不开")?; let n = s(r, "nonce").as_bytes(); if n.len() != 12 || k.len() != 32 { bail!("通知的格式不对") }
    let t = Aes256Gcm::new_from_slice(k.as_bytes()).map_err(|_| anyhow!("APIv3 密钥不对"))?.decrypt(Nonce::from_slice(n), Payload { msg: &B64.decode(s(r, "ciphertext"))?, aad: s(r, "associated_data").as_bytes() }).map_err(|_| anyhow!("通知解不开，APIv3 密钥可能不对"))?; Ok(serde_json::from_slice(&t)?)
}
/// 没等到通知、人也关了网页的：每分钟去查一遍，到点的关掉
pub async fn worker(a: S) {
    loop {
        tokio::time::sleep(Duration::from_secs(30)).await; let c = conf(&a); if !ready(&c) { continue }
        let l: Vec<String> = a.db().prepare("SELECT id FROM pays WHERE status='new' AND mch=? AND asked<? AND created<? AND created>? ORDER BY asked LIMIT 20").and_then(|mut q| q.query_map(params![s(&c, "mchid"), now() - 60_000, now() - 60_000, now() - 3 * 86_400_000], |r| r.get(0))?.collect()).unwrap_or_default();
        for id in l { if let Err(e) = ask(&a, &c, &id).await { tracing::warn!("微信支付查单 {id}：{e:#}") } }
    }
}

// ---------------------------------------------------------------- 管理员
pub async fn conf_get(Admin(_): Admin, State(a): State<S>) -> R {
    let c = conf(&a); Ok(Json(json!({"on": c["on"] == true, "mchid": s(&c, "mchid"), "appid": s(&c, "appid"), "serial": s(&c, "serial"), "pubid": s(&c, "pubid"), "has_key": !s(&c, "key").is_empty(), "has_v3": !s(&c, "v3").is_empty(), "has_pub": !s(&c, "pub").is_empty(), "rate": rate(&c), "packs": packs(&c), "h5": c["h5"] == true, "ready": ready(&c), "notify": notify_url(&a), "min": YUAN.0, "max": YUAN.1})))
}
/// 只改提到的几项。密钥这几样空着就是不改；开通之前先拿它真去问微信一句，问得通才开
pub async fn conf_put(Admin(_): Admin, State(a): State<S>, Json(b): Json<Value>) -> R {
    let old = conf(&a); let mut c = if old.is_object() { old.clone() } else { json!({}) }; let given = |k: &str| b[k].as_str().map(str::trim).filter(|x| !x.is_empty()).map(String::from);
    if let Some(x) = given("mchid") { if !x.bytes().all(|b| b.is_ascii_digit()) || !(8..=12).contains(&x.len()) { return Err(bad("商户号是一串 10 位左右的数字。")) } if x != s(&old, "mchid") && a.db().query_row("SELECT count(*) FROM pays WHERE status='new' AND expires>?", [now() - 120_000], |r| r.get::<_, i64>(0))? > 0 { return Err(bad("还有没付完的充值单，过一刻钟再换商户号。")) } c["mchid"] = json!(x) }
    if let Some(x) = given("appid") { if !x.starts_with("wx") || x.len() != 18 { return Err(bad("AppID 是 wx 开头的 18 位。")) } c["appid"] = json!(x) }
    if let Some(x) = given("serial") { let x = x.replace([':', ' '], "").to_uppercase(); if !x.bytes().all(|b| b.is_ascii_hexdigit()) || !(16..=40).contains(&x.len()) { return Err(bad("证书序列号是一串 40 位左右的字母和数字。")) } c["serial"] = json!(x) }
    if let Some(x) = given("pubid") { if !x.starts_with("PUB_KEY_ID_") { return Err(bad("微信支付公钥 ID 以 PUB_KEY_ID_ 开头。")) } c["pubid"] = json!(x) }
    if let Some(x) = given("v3") { if x.len() != 32 { return Err(bad("APIv3 密钥是 32 位。")) } c["v3"] = json!(a.seal(&x)) }
    if let Some(x) = given("key") { if key_pair(&x).is_err() { return Err(bad("商户私钥读不出来。请把 apiclient_key.pem 的全部内容粘贴进来，从 -----BEGIN PRIVATE KEY----- 开始。")) } c["key"] = json!(a.seal(&x)) }
    if let Some(x) = given("pub") { if pem(&x).and_then(|d| inner(&d)).is_err() { return Err(bad("微信支付公钥读不出来。请把 pub_key.pem 的全部内容粘贴进来，从 -----BEGIN PUBLIC KEY----- 开始。")) } c["pub"] = json!(x) }
    if !b["rate"].is_null() { c["rate"] = json!(b["rate"].as_i64().filter(|n| (1..=10_000).contains(n)).ok_or_else(|| bad("1 元多少积分，要填 1 到 10000 的整数。"))?) }
    if !b["packs"].is_null() { let mut l: Vec<i64> = b["packs"].as_array().into_iter().flatten().map(|x| x.as_i64().filter(|n| (YUAN.0..=YUAN.1).contains(n))).collect::<Option<_>>().ok_or_else(|| bad(format!("档位要是 {} 到 {} 的整数。", YUAN.0, YUAN.1)))?; l.sort(); l.dedup(); if l.is_empty() || l.len() > 8 { return Err(bad("档位填 1 到 8 个。")) } c["packs"] = json!(l) }
    if let Some(x) = b["h5"].as_bool() { c["h5"] = json!(x) } if let Some(x) = b["on"].as_bool() { c["on"] = json!(x) }
    let keys = ["mchid", "appid", "serial", "key", "v3", "pubid", "pub"].iter().any(|k| given(k).is_some());
    if c["on"] == true && (old["on"] != true || keys) {
        if !ready(&c) { return Err(bad("还没有填全，不能开通。")) } if notify_url(&a).is_none() { return Err(bad("要先在“模型服务”里填好本站公网地址，而且是 https 开头的，微信才能把付款结果通知过来。")) }
        match call(&a, &c, "GET", &format!("/v3/pay/transactions/out-trade-no/yycheck{}?mchid={}", token(6), s(&c, "mchid")), None).await { Ok((404, _)) => {} Ok((401, v)) => return Err(bad(format!("微信没有认出这个商户：商户号、证书序列号和私钥要是同一套。（{}）", said(401, &v)))), Ok((n, v)) => return Err(bad(format!("微信没有答应：{}", said(n, &v)))), Err(e) => return Err(bad(format!("没有开通：{e:#}。"))) }
    }
    a.set_kv("pay", &c)?; Ok(Json(json!({"ok": true})))
}
/// 替用户查一单：付了没到账的，在这里补上
pub async fn recheck(crate::staff::Desk(_): crate::staff::Desk<{ crate::staff::PAYS }>, State(a): State<S>, P(id): P<String>) -> R { let c = conf(&a); let st = |a: &App| a.db().query_row("SELECT status FROM pays WHERE id=?", [&id], |r| r.get::<_, String>(0)).optional(); let was = st(&a)?.ok_or_else(gone)?; if was != "paid" && was != "owed" { if !ready(&c) { return Err(bad("微信支付还没有接入。")) } ask(&a, &c, &id).await.map_err(|e| bad(format!("没有查成：{e:#}")))? } let is = st(&a)?.unwrap_or_default(); Ok(Json(json!({"state": is, "added": was != "paid" && is == "paid"}))) }

#[cfg(test)]
mod tests {
    use super::*;
    use crate::app::tests::app;
    use std::sync::{Arc, Mutex};
    /// 现生成一对钥匙：私钥、公钥（PEM）
    fn pair() -> (String, String) {
        let go = |args: &[&str], input: &str| { use std::io::Write; let mut p = std::process::Command::new("openssl").args(args).stdin(std::process::Stdio::piped()).stdout(std::process::Stdio::piped()).stderr(std::process::Stdio::null()).spawn().unwrap(); p.stdin.take().unwrap().write_all(input.as_bytes()).unwrap(); String::from_utf8(p.wait_with_output().unwrap().stdout).unwrap() };
        let k = go(&["genpkey", "-algorithm", "RSA", "-pkeyopt", "rsa_keygen_bits:2048"], ""); let p = go(&["pkey", "-pubout"], &k); (k, p)
    }
    fn heads(k: &str, body: &str, t: i64) -> HeaderMap { let mut h = HeaderMap::new(); let mut put = |k: &'static str, v: String| h.insert(k, v.parse().unwrap()); put("wechatpay-timestamp", t.to_string()); put("wechatpay-nonce", "n0".into()); put("wechatpay-serial", "PUB_KEY_ID_1".into()); put("wechatpay-signature", sign(&key_pair(k).unwrap(), &format!("{t}\nn0\n{body}\n"))); h }
    const V3: &str = "0123456789abcdef0123456789abcdef";
    fn paid(id: &str, fen: i64) -> Value { json!({"mchid": "1900000001", "appid": "wx1234567890abcdef", "out_trade_no": id, "transaction_id": "42000", "trade_state": "SUCCESS", "amount": {"total": fen, "currency": "CNY"}}) }
    fn letter(t: &Value) -> String { let c = Aes256Gcm::new_from_slice(V3.as_bytes()).unwrap().encrypt(Nonce::from_slice(b"abcdefghijkl"), Payload { msg: t.to_string().as_bytes(), aad: b"transaction" }).unwrap(); json!({"event_type": "TRANSACTION.SUCCESS", "resource": {"algorithm": "AEAD_AES_256_GCM", "ciphertext": B64.encode(c), "nonce": "abcdefghijkl", "associated_data": "transaction"}}).to_string() }
    /// 假的微信：验我们的签名，照着 say 回话（回话也签名）
    async fn wechat(ours: String, its: String, say: Arc<Mutex<Value>>) -> (String, Arc<Mutex<Vec<(String, String)>>>) {
        let got = Arc::new(Mutex::new(vec![])); let g = got.clone();
        let app = axum::Router::new().fallback(move |r: axum::extract::Request| { let (ours, its, say, g) = (ours.clone(), its.clone(), say.clone(), g.clone()); async move {
            let (p, b) = r.into_parts(); let body = String::from_utf8(axum::body::to_bytes(b, 1 << 20).await.unwrap().to_vec()).unwrap(); let path = p.uri.path_and_query().unwrap().to_string(); let auth = p.headers["authorization"].to_str().unwrap().to_string(); let at = |k: &str| auth.split(&format!("{k}=\"")).nth(1).unwrap().split('"').next().unwrap().to_string();
            let m = format!("{}\n{path}\n{}\n{}\n{body}\n", p.method, at("timestamp"), at("nonce_str")); let ok = signature::UnparsedPublicKey::new(&signature::RSA_PKCS1_2048_8192_SHA256, inner(&pem(&ours).unwrap()).unwrap()).verify(m.as_bytes(), &B64.decode(at("signature")).unwrap()).is_ok(); g.lock().unwrap().push((format!("{} {path}", p.method), body));
            let (n, v) = if !ok { (401, json!({"code": "SIGN_ERROR", "message": "签名错误"})) } else if path.ends_with("/close") { (204, Value::Null) } else if path.contains("yycheck") { (404, json!({"code": "ORDER_NOT_EXIST"})) } else if p.method == "POST" { (200, json!({"code_url": "weixin://wxpay/bizpayurl?pr=abc", "h5_url": "https://wx.tenpay.com/x"})) } else { let id = path.split("out-trade-no/").nth(1).unwrap().split('?').next().unwrap().to_string(); let mut v = say.lock().unwrap().clone(); if v.is_null() { (404, json!({"code": "ORDER_NOT_EXIST"})) } else { v["out_trade_no"] = json!(id); (200, v) } };
            let t = if v.is_null() { String::new() } else { v.to_string() }; let mut o = (StatusCode::from_u16(n).unwrap(), t.clone()).into_response(); o.headers_mut().extend(heads(&its, &t, now() / 1000)); o
        } }); let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap(); let at = format!("http://{}", l.local_addr().unwrap()); tokio::spawn(async move { axum::serve(l, app).await.unwrap() }); (at, got)
    }
    #[tokio::test] async fn a_payment_adds_its_credits_once_and_only_when_it_is_real() {
        let (a, dir) = app(); let boss = create_user(&a, "boss", "12345678", true, true).unwrap(); let u = create_user(&a, "mei", "12345678", false, false).unwrap(); let me = || User { id: u.clone(), name: "mei".into(), admin: false, points: 0 }; let adm = || Admin(User { id: boss.clone(), name: "boss".into(), admin: true, points: 0 });
        let ((k, kp), (w, wp), (bad_k, _)) = (pair(), pair(), pair()); let say = Arc::new(Mutex::new(Value::Null)); let (host, got) = wechat(kp, w.clone(), say.clone()).await; a.set_kv("relay", &json!({"public": "https://film.example.com"})).unwrap(); a.set_kv("pay", &json!({"host": host})).unwrap();
        let left = || a.db().query_row("SELECT points FROM users WHERE id=?", [&u], |r| r.get::<_, i64>(0)).unwrap(); let had = left(); let put = async |v: Value| conf_put(adm(), State(a.clone()), Json(v)).await.map_err(|e| s(&e.1, "error").to_string());
        // 没填全、私钥不是那一把：开不了；都对了才开
        assert_eq!(create(me(), State(a.clone()), HeaderMap::new(), Json(json!({"yuan": 10}))).await.unwrap_err().1["code"], "pay_off"); assert!(put(json!({"on": true})).await.unwrap_err().contains("没有填全"));
        for (x, why) in [(json!({"mchid": "abc"}), "商户号"), (json!({"appid": "gh_1"}), "AppID"), (json!({"v3": "short"}), "32"), (json!({"key": "hello"}), "私钥"), (json!({"pub": k}), "公钥"), (json!({"rate": 0}), "整数"), (json!({"packs": []}), "档位")] { assert!(put(x).await.unwrap_err().contains(why), "{why}") }
        assert!(put(json!({"mchid": "1900000001", "appid": "wx1234567890abcdef", "serial": "4A:5B6C7D8E9F0A1B2C", "key": bad_k, "v3": V3, "pubid": "PUB_KEY_ID_1", "pub": wp, "on": true})).await.unwrap_err().contains("没有认出"));
        let _ = put(json!({"mchid": "1900000001", "appid": "wx1234567890abcdef", "serial": "4A5B6C7D8E9F0A1B2C", "key": k, "v3": V3, "pubid": "PUB_KEY_ID_1", "pub": wp, "on": true, "packs": [50, 10, 10]})).await.unwrap();
        let v = conf_get(adm(), State(a.clone())).await.unwrap().0; assert!(v["on"] == true && v["packs"] == json!([10, 50]) && !v.to_string().contains("PRIVATE") && !v.to_string().contains(V3)); assert!(!a.kv("pay").to_string().contains(V3));
        // 下单：金额和积分对得上，同样的一单不另开；价格改过要重新看
        let buy = async |v: Value| create(me(), State(a.clone()), HeaderMap::new(), Json(v)).await; let o = buy(json!({"yuan": 10, "points": 100})).await.unwrap().0; let id = s(&o, "id").to_string(); assert!(o["fen"] == 1000 && o["points"] == 100 && s(&o, "qr").starts_with("<svg")); assert_eq!(buy(json!({"yuan": 10})).await.unwrap().0["id"], id.as_str());
        let sent: Value = got.lock().unwrap().iter().find(|x| x.0.starts_with("POST")).map(|x| serde_json::from_str(&x.1).unwrap()).unwrap(); assert_eq!((&sent["amount"]["total"], &sent["notify_url"]), (&json!(1000), &json!("https://film.example.com/api/pay/notify"))); assert!(s(&sent, "time_expire").ends_with("+08:00") && s(&sent, "time_expire").len() == 25, "{}", sent["time_expire"]);
        assert_eq!(buy(json!({"yuan": 10, "points": 90})).await.unwrap_err().1["code"], "price"); for y in [json!(0), json!(5001), json!(1.5), json!("10")] { assert!(buy(json!({"yuan": y})).await.is_err()) }
        // 假通知一律不认：别的钥匙签的、改过内容的、过期的、金额不对的、别家商户的
        let send = async |h: HeaderMap, b: &str| notify(State(a.clone()), h, Bytes::from(b.to_string())).await.status().as_u16(); let (t, good) = (now() / 1000, letter(&paid(&id, 1000)));
        assert_eq!([send(heads(&bad_k, &good, t), &good).await, send(heads(&w, "{}", t), &good).await, send(heads(&w, &good, t - 400), &good).await, send(HeaderMap::new(), &good).await], [400; 4]);
        for x in [paid(&id, 1), paid("yynobody", 1000), { let mut x = paid(&id, 1000); x["mchid"] = json!("1900000002"); x }, { let mut x = paid(&id, 1000); x["appid"] = json!("wx0000000000000000"); x }] { let b = letter(&x); assert_eq!(send(heads(&w, &b, t), &b).await, 400) } assert_eq!(left(), had);
        // 真的：加一次，重发不再加，查单也不再加
        for _ in 0..3 { assert_eq!(send(heads(&w, &good, t), &good).await, 204) } *say.lock().unwrap() = paid(&id, 1000); ask(&a, &conf(&a), &id).await.unwrap(); assert_eq!(left(), had + 100);
        assert_eq!(a.db().query_row("SELECT count(*),sum(delta) FROM ledger WHERE ref=?", [format!("pay-{id}")], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?))).unwrap(), (1, 100)); assert_eq!(get(me(), State(a.clone()), P(id.clone())).await.unwrap().0["state"], "paid"); assert!(get(User { id: boss.clone(), name: "b".into(), admin: true, points: 0 }, State(a.clone()), P(id)).await.is_err());
        // 通知没到：自己查到了照样加；到点没付的去关掉
        *say.lock().unwrap() = Value::Null; let two = s(&buy(json!({"yuan": 50})).await.unwrap().0, "id").to_string(); *say.lock().unwrap() = paid("", 5000); assert_eq!(recheck(crate::staff::Desk(adm().0), State(a.clone()), P(two)).await.unwrap().0["added"], true); assert_eq!(left(), had + 600);
        let three = s(&buy(json!({"yuan": 30})).await.unwrap().0, "id").to_string(); *say.lock().unwrap() = json!({"trade_state": "NOTPAY"}); ask(&a, &conf(&a), &three).await.unwrap(); let st = || a.db().query_row("SELECT status FROM pays WHERE id=?", [&three], |r| r.get::<_, String>(0)).unwrap(); assert_eq!(st(), "new"); a.db().execute("UPDATE pays SET expires=1 WHERE id=?", [&three]).unwrap(); ask(&a, &conf(&a), &three).await.unwrap(); assert_eq!((st().as_str(), left()), ("closed", had + 600)); assert!(got.lock().unwrap().last().unwrap().0.ends_with("/close"));
        // 公钥填错了：开通前那一问就看得出来。换了 AppID，先前那一单照样到账。人删了的记成要退款，不反复报警
        assert!(put(json!({"pub": pair().1})).await.unwrap_err().contains("公钥")); let four = s(&buy(json!({"yuan": 20})).await.unwrap().0, "id").to_string(); let _ = put(json!({"appid": "wxaaaaaaaaaaaaaaaa"})).await.unwrap(); let b = letter(&paid(&four, 2000)); assert_eq!(send(heads(&w, &b, t), &b).await, 204); assert_eq!(left(), had + 800); let _ = put(json!({"appid": "wx1234567890abcdef"})).await.unwrap();
        a.db().execute("INSERT INTO pays(id,user,mch,app,way,fen,points,status,url,created,expires) SELECT 'yygone','usr_gone',mch,app,way,1000,100,'new',url,created,expires FROM pays WHERE id=?", [&four]).unwrap(); let b = letter(&paid("yygone", 1000)); for _ in 0..2 { assert_eq!(send(heads(&w, &b, t), &b).await, 204) } assert_eq!(a.db().query_row("SELECT status FROM pays WHERE id='yygone'", [], |r| r.get::<_, String>(0)).unwrap(), "owed");
        // 微信不收：说得出原因，也不留能付的单
        let mut c = a.kv("pay"); c["host"] = json!("http://127.0.0.1:9"); a.set_kv("pay", &c).unwrap(); let e = buy(json!({"yuan": 100})).await.unwrap_err(); assert_eq!(e.0.as_u16(), 502); assert_eq!(crate::calm::say(s(&e.1, "error"), false, true), crate::calm::ODD); let _ = std::fs::remove_dir_all(dir);
    }
}
