//! 小程序：和网页的新手版一样，选做什么视频、风格，放图，写故事，就开拍。同一套账号、积分和影片，另开一组接口，因为小程序那边
//! 发不了 PATCH，图片和视频标签带不了登录信息，上传只会发表单，登录靠微信给的一次性编号。
//! 存片子、报价、下单、改写提示词、扣和退积分走的还是网页那几处代码，这里只把几步合成一两步，再把地址换成带签名的。
//! 正在填的那一条记在手机上，看价钱的时候才存成片子。能挑的模型只有在国内备过案的那几个。
use crate::app::*;
use crate::doc::{Actor, Doc, Look, Talk};
use crate::relay::Model;
use crate::{calm, engine, jobs, lexicon, media, plan, relay, story};
use axum::Json;
use axum::body::{Body, Bytes};
use axum::extract::{DefaultBodyLimit, Path as P, Query, Request, State};
use axum::http::HeaderMap;
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use ring::{digest, hmac};
use rusqlite::{OptionalExtension, params};
use serde_json::{Value, json};
use std::collections::{HashMap, HashSet};
use std::sync::{LazyLock, Mutex};
use std::time::Duration;
use tower::ServiceExt;

pub const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS wx(openid TEXT PRIMARY KEY, user TEXT NOT NULL, at INT NOT NULL);
CREATE TABLE IF NOT EXISTS phones(token TEXT PRIMARY KEY, openid TEXT NOT NULL, at INT NOT NULL);
CREATE TABLE IF NOT EXISTS wxdraft(project TEXT PRIMARY KEY, at INT NOT NULL);
CREATE TABLE IF NOT EXISTS wxgone(project TEXT PRIMARY KEY, owner TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS wxsaid(hash TEXT PRIMARY KEY, ok INT NOT NULL, at INT NOT NULL);
CREATE TABLE IF NOT EXISTS wxpic(asset TEXT PRIMARY KEY, trace TEXT NOT NULL, state TEXT NOT NULL, at INT NOT NULL);
CREATE TABLE IF NOT EXISTS wxgift(who TEXT PRIMARY KEY);
";
// wx 微信号对应哪个账号；phones 手机上的登录凭证，连同是哪个微信号在用；wxpic 图片有没有过检查；wxgift 哪个微信号送过试用积分（只留记号）；
// wxdraft 看过价钱、放过图但没点头开拍的，不算影片；wxgone 删的时候还在拍，等拍完再真的删；wxsaid Agent 说过的哪句话有没有过检查（只留记号）
/// 首页的“做同款”，和海报没取到之前先垫着的颜色
static HOME: LazyLock<Value> = LazyLock::new(|| serde_json::from_str(include_str!("../data/mini.json")).expect("mini.json"));
/// 新手版能选的那几样，和网页是同一份（catalog.json 的 easy）
static EASY: LazyLock<&'static Value> = LazyLock::new(|| &lexicon::CATALOG["easy"]);
const SECS: [i64; 5] = [5, 10, 15, 30, 45];
const DAY: i64 = 86_400_000;
type Q = Query<HashMap<String, String>>;

pub fn router() -> axum::Router<S> {
    axum::Router::new().route("/mini/boot", get(boot)).route("/mini/login", post(login)).route("/mini/logout", post(crate::app::logout)).route("/mini/leave", post(leave)).route("/mini/agree", post(agree)).route("/mini/me", get(me)).route("/mini/points", get(points)).route("/mini/cost", post(cost)).route("/mini/price", post(price)).route("/mini/shoot", post(shoot))
        .route("/mini/films", get(films)).route("/mini/films/{id}", get(film)).route("/mini/films/{id}/drop", post(drop_film)).route("/mini/films/{id}/stop", post(stop)).route("/mini/pic", post(pic).layer(DefaultBodyLimit::max(24 << 20))).route("/mini/pic/{id}", get(pic_state)).route("/mini/report", post(report))
        .route("/mini/agent", get(agent)).route("/mini/agent/file", post(agent_file).layer(DefaultBodyLimit::max(24 << 20))).route("/mini/agent/{what}", post(agent_do)).route("/mini/push", get(hello).post(push)).route("/admin/mini", get(settings).put(set))
}
fn st<'a>(v: &'a Value, k: &str) -> &'a str { v[k].as_str().unwrap_or("").trim() }

// ---------------------------------------------------------------- 带签名的地址
/// <image> 和 <video> 带不了登录信息：给本人看的地址里写上到期时间和签名。到期时间取整到天，同一天里地址不变，手机才存得住
fn sign(a: &App, id: &str, till: i64) -> String { let t = hmac::sign(&hmac::Key::new(hmac::HMAC_SHA256, &a.secret), format!("m|{id}|{till}").as_bytes()); t.as_ref()[..16].iter().map(|b| format!("{b:02x}")).collect() }
/// 从头比到尾，不在第一个不一样的地方停下：不让人靠快慢猜出签名
fn same(a: &str, b: &str) -> bool { a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0, |n, (x, y)| n | (x ^ y)) == 0 }
/// w 是要多宽的小图，0 是原样。图库里的本来就是公开的，手机上小格子里用的另有一份小的
fn url(a: &App, id: &str, w: u32) -> String {
    if id.is_empty() { return String::new() } if let Some(n) = id.strip_prefix("lib:") { return if w > 900 { format!("/img/hd/{n}.jpg?v=2") } else if (1..=400).contains(&w) && shelf().any(|x| x == n) { format!("/img/mini/l/{n}.webp?v={PIC}") } else { format!("/img/md/{n}.webp?v=2") } }
    let till = (now() / DAY + 3) * DAY; format!("/m/{id}/{till}/{}{}", sign(a, id, till), if w > 0 { format!("?w={w}") } else { String::new() })
}
pub async fn file(State(a): State<S>, P((id, till, sig)): P<(String, i64, String)>, Query(q): Q, r: Request) -> R<Response> {
    if till < now() || !same(&sign(&a, &id, till), &sig) { return Err(gone()) }
    if let Some(x) = id.strip_prefix("mate-") { let mut o = tower_http::services::ServeFile::new(mate_pic(&a, x).ok_or_else(gone)?).oneshot(r).await.into_response(); o.headers_mut().insert("cache-control", "private, max-age=86400".parse().unwrap()); return Ok(o) }
    let f = media::file_of(&a, &id).ok_or_else(gone)?;
    let clip = f.extension().and_then(|e| e.to_str()).is_some_and(|e| ["mp4", "mov", "webm", "m4v"].contains(&e));
    let f = match q.get("w").and_then(|w| w.parse().ok()).filter(|w| media::THUMBS.contains(w)) { Some(w) => media::thumb(&a, &id, &f, w).await.unwrap_or(f), None if clip && !resting(&id) => media::marked(&a, &id, &f, &code_of(&a)).await.unwrap_or(f), None => f };
    let mut o = tower_http::services::ServeFile::new(f).oneshot(r).await.into_response(); o.headers_mut().insert("cache-control", "private, max-age=86400".parse().unwrap()); Ok(o)
}
/// 带给 Agent 的图放在哪：谁的、哪一个文件夹，里头只有一个文件
fn mate_pic(a: &App, x: &str) -> Option<std::path::PathBuf> {
    let (who, dir) = x.split_once('-').filter(|(w, d)| w.starts_with("usr_") && w[4..].bytes().all(|c| c.is_ascii_alphanumeric()) && d.len() == 16 && d.bytes().all(|c| c.is_ascii_hexdigit()))?;
    std::fs::read_dir(a.engine.data.join("mates").join(who).join("files").join(dir)).ok()?.flatten().map(|e| e.path()).find(|p| p.is_file() && p.extension().and_then(|e| e.to_str()).is_some_and(|e| ["jpg", "jpeg", "png", "webp"].contains(&e.to_lowercase().as_str())))
}
/// 写进成片“AI 标识”里的单位代码：法规要求用统一社会信用代码
fn code_of(a: &App) -> String { let c = a.kv("mini"); Some(st(&c, "code").to_string()).filter(|x| !x.is_empty()).unwrap_or_else(|| "yiyuchengying".into()) }

// ---------------------------------------------------------------- 首页要的东西
/// 手机上用的小图换了内容，这个数加一：地址变了，手机才会重新取
const PIC: u32 = 1;
/// 图库里给挑的人和地方，和网页新手版是同一份
fn faces() -> impl Iterator<Item = (&'static str, &'static str)> { EASY["faces"].as_array().into_iter().flatten().map(|x| (x["img"].as_str().unwrap_or(""), x["name"].as_str().unwrap_or(""))).chain([("actor-ahe", "短发姑娘"), ("actor-linchuan", "蓝雨衣青年")]) }
fn places() -> impl Iterator<Item = &'static Value> { EASY["places"].as_array().into_iter().flatten() }
fn shelf() -> impl Iterator<Item = &'static str> { faces().map(|x| x.0).chain(places().filter_map(|x| x["img"].as_str())) }
/// 图库里这个人、这个地方叫什么；自己传的图没有名字
fn lib_name(id: &str) -> &'static str { let n = id.strip_prefix("lib:").unwrap_or(""); if n.is_empty() { return "" } faces().find(|x| x.0 == n).map(|x| x.1).or_else(|| places().find(|x| x["img"] == n).and_then(|x| x["name"].as_str())).unwrap_or("") }
fn kind_name(id: &str) -> String { st(lexicon::easy_kind(id), "name").to_string() }
/// 新手版的九种风格用目录里的名字；网页上早先的片子选的是别的，照原来的叫
fn style_name(id: &str) -> String { let n = st(lexicon::easy_style(id), "name").to_string(); if n.is_empty() { lexicon::name_of("styles", id) } else { n } }
/// 不用登录就能看：能选什么、图库里有什么、首页的“做同款”
pub async fn boot(State(a): State<S>, h: HeaderMap) -> R {
    let c = a.kv("mini"); let small = |d: &str, n: &str| format!("/img/mini/{d}/{n}.webp?v={PIC}"); let all = |k: &str| EASY[k].as_array().into_iter().flatten();
    let kinds: Vec<Value> = all("kinds").map(|k| { let mut d = Doc::blank(); d.video_type = st(k, "id").into(); json!({"id": k["id"], "name": k["name"], "sub": k["sub"], "aspect": k["aspect"], "words": k["words"], "hint": k["hint"], "most": plan::easy_most(&d), "pic": small("k", st(k, "img")), "top": small("h", st(k, "img"))}) }).collect();
    let styles: Vec<Value> = all("styles").map(|g| json!({"name": g["name"], "list": g["list"].as_array().into_iter().flatten().map(|x| json!({"id": x["id"], "name": x["name"], "pic": small("k", st(x, "img"))})).collect::<Vec<_>>()})).collect();
    let words: Vec<Value> = all("words").map(|g| json!({"id": g["id"], "name": g["name"], "list": g["list"].as_array().into_iter().flatten().map(|x| json!({"id": x["id"], "name": x["name"], "pic": small("w", st(x, "id"))})).collect::<Vec<_>>()})).collect();
    let pic = |n: &str| url(&a, &format!("lib:{n}"), 360); let cards: Vec<Value> = HOME["cards"].as_array().into_iter().flatten().map(|x| { let mut x = x.clone(); let n = st(&x, "pic").to_string(); x["tone"] = HOME["tone"][&n].clone(); x["pic"] = json!(small("p", &n)); x }).collect();
    let u = caller(&a, &h).map(|u| json!({"name": u.name, "points": u.points}));
    Ok(Json(json!({"user": u, "wx": wx(&a).is_some(), "owner": {"name": st(&c, "owner"), "contact": st(&c, "contact"), "filing": st(&c, "filing")}, "secs": SECS, "aspects": lexicon::CATALOG["aspects"].as_array().into_iter().flatten().map(|x| json!({"id": x["id"], "name": st(x, "name").rsplit(' ').next()})).collect::<Vec<_>>(),
        "kinds": kinds, "styles": styles, "words": words, "faces": faces().map(|(n, name)| json!({"id": format!("lib:{n}"), "name": name, "url": pic(n)})).collect::<Vec<_>>(), "places": places().map(|x| json!({"id": format!("lib:{}", st(x, "img")), "name": x["name"], "kinds": x["kinds"], "url": pic(st(x, "img"))})).collect::<Vec<_>>(), "cards": cards})))
}
pub async fn me(u: User, State(a): State<S>) -> R {
    const MINE: &str = "p.deleted=0 AND json_extract(p.doc,'$.level')='entry' AND EXISTS(SELECT 1 FROM jobs j WHERE j.project=p.id AND j.kind='video')";
    // others：网页上做的、手机上看不到的那几部。注销会连它们一起删，得让人知道
    let (n, all, kept): (i64, i64, i64) = a.db().query_row(&format!("SELECT coalesce(sum({MINE}),0),count(*),coalesce(sum(p.deleted=0),0) FROM projects p WHERE p.owner=? AND p.id NOT IN (SELECT project FROM wxdraft) AND p.id NOT IN (SELECT project FROM wxgone)"), [&u.id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?;
    let web: bool = a.db().query_row("SELECT pass!='!' FROM users WHERE id=?", [&u.id], |r| r.get(0))?; // 有密码的，网页上也登得了
    Ok(Json(json!({"name": u.name, "points": u.points, "films": n, "others": all - n, /* 网页的列表上看得到的，不算回收站里的 */ "away": kept - n, "web": web})))
}

/// 积分明细。流水里的说法是写给网页看的，这里换一换：不写用的哪个模型、哪位管理员调的；网页上充值的只说到账（微信不许小程序里出现别处的付款）
pub async fn points(u: User, s: State<S>, q: Q) -> R {
    let mut v = ledger(u, s, q).await?.0; for x in v["items"].as_array_mut().into_iter().flatten() { let t = entry(st(x, "reason"), st(x, "ref"), x["delta"].as_i64().unwrap_or(0)); x["reason"] = json!(t); } Ok(Json(v))
}
fn entry(why: &str, key: &str, n: i64) -> String {
    if key.starts_with("pay-") { return "积分到账".into() } if key.starts_with("refund-") { let t = why.split_once("退回：").map_or("", |x| x.1); let t = t.rsplit_once(" · ").map_or(t, |x| x.0); let how = if why.starts_with("取消") { "取消了，退回来了" } else { "没有拍成，退回来了" }; return if t.is_empty() { how.into() } else { format!("{how}：{t}") } }
    if key.starts_with("grant-") { let note = why.split_once('：').map_or("", |x| x.1).trim(); let who = if n > 0 { "管理员加的" } else { "管理员扣的" }; return if note.is_empty() || ["充值", "元", "付款", "支付", "转账", "微信", "http"].iter().any(|w| note.contains(w)) { who.into() } else { format!("{who}：{note}") } }
    why.rsplit_once(" · ").map_or(why, |x| x.0).to_string()
}

// ---------------------------------------------------------------- 一条片子：填、报价、开拍
/// 微信审核要求小程序里只用在国内备过案的模型。管理员在设置里点过名的，就用点的那几个；没点过的，先用编号看得出是原厂的这几家
const FILED: [&str; 4] = ["happywan", "wan3", "kling-", "pixverse"];
fn filed(id: &str) -> bool { let i = id.to_lowercase(); FILED.iter().any(|f| i.starts_with(f)) }
/// 小程序能用的拍片模型，先后照网页设置里排的
async fn films_for(a: &App) -> Vec<Model> { let c = a.kv("mini"); let l: Option<Vec<String>> = c["models"].as_array().map(|l| l.iter().filter_map(|x| x.as_str().map(String::from)).collect()); relay::videos(a).await.into_iter().filter(|m| m.mode != "stills" && l.as_ref().map_or_else(|| filed(&m.id), |l| l.contains(&m.id))).collect() }
/// 这个模型拍这一条，每一档清晰度多少积分；拍不了的说差在哪，几个字，写在它的名字底下
fn offer(m: &Model, d: &Doc) -> Result<Vec<(String, i64)>, String> {
    if !m.ratio(&d.aspect) { return Err("没有这个比例".into()) } jobs::takes(plan::easy_pics(d).len(), m).map_err(|e| e.split(['，', '。']).next().unwrap_or("").replace("带不了图", "用不了图").replace("最多带", "最多用"))?;
    let l: Vec<(String, i64)> = tiers(m).into_iter().filter(|m| d.duration_ms <= m.max_ms).map(|m| { let n = jobs::easy_points(d, &m); (m.tier, n) }).collect(); if l.is_empty() { Err(format!("最长 {} 秒", longest(m))) } else { Ok(l) }
}
/// 它能拍的每一档清晰度，各是一份。清晰度越高，能拍的可能越短
fn tiers(m: &Model) -> Vec<Model> { if m.tiers.is_empty() { vec![m.clone()] } else { m.tiers.iter().map(|t| m.clone().at(t)).collect() } }
fn longest(m: &Model) -> i64 { tiers(m).iter().map(|m| m.max_ms).max().unwrap_or(0) / 1000 }
/// 用哪个模型、每一档清晰度多少积分。want 是他挑的，它这会儿拍不了就用头一个拍得了的，先后照网页设置里排的。一个都拍不了的，说改哪一样就行
fn pick(all: &[Model], d: &Doc, want: &str) -> Result<(Model, Vec<(String, i64)>), String> {
    if all.is_empty() { return Err(calm::ODD.into()) } // 一个能用的都没有：改时长、改比例都没有用，不叫他白试
    let able = |d: &Doc| all.iter().filter(|m| m.id == want).chain(all.iter().filter(|m| m.id != want)).find_map(|m| Some((m.clone(), offer(m, d).ok()?)));
    able(d).ok_or_else(|| {
        let ok = |f: &dyn Fn(&mut Doc)| { let mut x = d.clone(); f(&mut x); able(&x).is_some() }; let n = plan::easy_pics(d).len(); let spot = |x: &mut Doc, v: &str| { plan::easy(x); x.scenes[0].place.asset = v.into() };
        let bare = |x: &mut Doc| { x.goods.clear(); x.actors.clear(); spot(x, "") }; let few = |x: &mut Doc| { bare(x); spot(x, "lib:cover") }; let short = |x: &mut Doc| x.duration_ms = 5000;
        if n == 0 && ok(&few) { "现在要照着图才能拍。放一张人物图或环境图。" } else if ok(&short) { if n > 0 && ok(&bare) { "带着图，这个时长现在拍不了。把时长改短一点，或者把图去掉。" } else { "这个时长现在拍不了。把时长改短一点。" } }
        else if n > 1 && ok(&few) { "放的图太多了，去掉几张就能拍。" } else if n > 0 && ok(&bare) { "现在放不了图。把图去掉就能拍。" }
        else if ["9:16", "16:9", "1:1"].iter().any(|r| ok(&|x| x.aspect = r.to_string())) { "这个比例现在拍不了。换一个比例。" } else { "这个时长和比例现在拍不了。把时长改短一点，或者换个比例。" }.to_string()
    })
}
/// 哪一家的模型：[它的标识（web/img/mini/b 里的文件）, 名字、编号里有的字]，前面的先认。和网页 lens.js 里的是同一份
const HOUSE: [(&str, &[&str]); 14] = [("kling", &["kling", "可灵"]), ("happywan", &["happywan", "happy-wan", "happy wan"]), ("bytedance", &["seedance", "即梦"]), ("wan", &["wan", "万相"]), ("minimax", &["minimax", "hailuo", "海螺"]), ("pixverse", &["pixverse"]), ("vidu", &["vidu"]), ("runway", &["runway"]), ("google", &["veo"]), ("sora", &["sora"]), ("luma", &["luma"]), ("pika", &["pika"]), ("hunyuan", &["hunyuan", "混元"]), ("grok", &["grok"])];
fn house(m: &Model) -> &'static str { let t = format!("{} {}", m.id, m.name).to_lowercase(); HOUSE.iter().find(|h| h.1.iter().any(|w| t.contains(w))).map_or("", |h| h.0) }
/// 摆在外面的四个：一家一个，挑新的、名字干净的那一款，先后照网页设置里排的。正在用的不在里面，顶掉它自己家的那一个，没有就顶掉最后一个
fn front<'a>(all: &'a [Model], now: &str) -> Vec<&'a str> {
    let ver = |m: &Model| m.name.split(|c: char| !c.is_ascii_digit() && c != '.').find_map(|x| x.parse::<f64>().ok()).unwrap_or(0.0); let side = |m: &Model| { let t = m.name.to_lowercase(); ["特价", "低价", "按次", "fast", "flash", "mini", "lite", "prime", "vip"].iter().any(|w| t.contains(w)) };
    let kin = |m: &Model| { let h = house(m); if h.is_empty() { m.name.split_whitespace().next().unwrap_or("").to_lowercase() } else { h.into() } }; let mut l: Vec<(String, &Model)> = vec![];
    for m in all { let k = kin(m); match l.iter_mut().find(|x| x.0 == k) { Some(x) => { if (side(m), -ver(m), m.name.len()) < (side(x.1), -ver(x.1), x.1.name.len()) { x.1 = m } } None => l.push((k, m)) } }
    l.truncate(4); if let Some(m) = all.iter().find(|m| m.id == now).filter(|m| !l.iter().any(|x| x.1.id == m.id)) { let k = kin(m); let i = l.iter().position(|x| x.0 == k).unwrap_or(l.len().saturating_sub(1)); if let Some(x) = l.get_mut(i) { x.1 = m } } l.into_iter().map(|x| x.1.id.as_str()).collect()
}
/// 他挑过的照他的。没挑过的用高清；积分不够高清的，用够得着的里头最好的一档，头一次开拍不该先碰上“积分不够”；都不够就用最便宜的
fn tier_in(l: &[(String, i64)], want: &str, have: i64) -> String {
    if l.iter().any(|x| x.0 == want) { return want.into() } let hd = l.iter().find(|x| x.0 == "720p").unwrap_or(&l[0]); if hd.1 <= have { return hd.0.clone() }
    l.iter().filter(|x| x.1 <= have).max_by_key(|x| x.1).or_else(|| l.iter().min_by_key(|x| x.1)).unwrap_or(hd).0.clone()
}
fn tier_name(t: &str) -> String { match t { "" => "默认".into(), "480p" => "标清".into(), "540p" | "720p" => "高清".into(), "1080p" => "超清".into(), t => t.to_uppercase() } }
/// 最多留几个字。算价钱不用登录，别人发一大篇来也不照着算
fn cap(t: &str, n: usize) -> String { t.chars().take(n).collect() }
/// 手机上填的，读成一部新手版的片子。边填边算价钱，没填完的也照读；填没填好在 sound 里看。was 是它原来的样子
fn read(b: &Value, was: Option<&Doc>) -> Doc {
    let s = |k: &str| st(b, k).to_string(); let list = |k: &str| b[k].as_array().into_iter().flatten(); let mut d = Doc::blank(); d.level = "entry".into(); d.last_step = "make".into(); d.video_type = s("kind"); d.style_id = s("style"); d.ask = cap(st(b, "text"), 4001); d.title = story::named(&d.ask);
    // 新手版的风格是哪一类是定死的。网页上早先的片子选的别的风格，照它原来的
    d.medium = lexicon::easy_medium(&d.style_id).map(String::from).or_else(|| was.filter(|w| w.style_id == d.style_id).map(|w| w.medium.clone())).or_else(|| lexicon::item("styles", &d.style_id)["mediums"].as_array()?.iter().filter_map(Value::as_str).find(|m| *m != "mix").map(String::from)).unwrap_or_default();
    let mut had = HashSet::new(); d.words = list("words").filter_map(Value::as_str).filter(|w| !lexicon::easy_word(w).is_null() && had.insert(*w)).map(String::from).collect(); d.talk = Talk { on: b["talk"]["on"] == true, text: cap(st(&b["talk"], "text"), 2001) };
    d.goods = if d.video_type == "commerce" { s("goods") } else { String::new() }; let most = plan::easy_most(&d);
    d.actors = list("people").filter(|p| !st(p, "id").is_empty()).take(most).enumerate().map(|(i, p)| { let n: String = st(p, "name").chars().filter(|c| !c.is_control()).take(12).collect(); Actor { id: format!("C{:02}", i + 1), name: if n.is_empty() { format!("人物 {}", i + 1) } else { n }, looks: vec![Look { id: "K1".into(), name: "人物图".into(), asset: st(p, "id").into(), ..Default::default() }], consent: true, ..Default::default() } }).collect();
    d.duration_ms = b["secs"].as_i64().filter(|s| (1..=180).contains(s)).unwrap_or(10) * 1000; d.aspect = s("aspect"); plan::easy(&mut d); d.scenes[0].place.asset = s("place"); d
}
/// 哪里没填好：说清楚是哪一样。was：这条片子原来的样子，网页上能定任意几秒、早先还有别的风格，原样再拍一次得认
fn sound(d: &Doc, was: Option<&Doc>) -> R<()> {
    let no = |t: &str| Err(bad(t)); if lexicon::easy_kind(&d.video_type).is_null() { return no("先选做什么视频。") } if d.style_id.is_empty() { return no("还没有选风格。") } if lexicon::easy_style(&d.style_id).is_null() && was.is_none_or(|w| w.style_id != d.style_id) { return no("没有这种风格，换一种。") }
    if d.ask.is_empty() { return no("还没有写故事。") } if d.ask.chars().count() > 4000 { return no("故事最多写 4000 字。") } if d.talk.text.chars().count() > 2000 { return no("台词最多写 2000 字。") } if d.talk.on && d.talk.lines().is_empty() { return no("还没有写台词。写上要说的话，或者改选不用自己写。") }
    if !SECS.contains(&(d.duration_ms / 1000)) && was.is_none_or(|w| w.duration_ms != d.duration_ms) { return no("没有这个时长。") } if !lexicon::CATALOG["aspects"].as_array().is_some_and(|l| l.iter().any(|x| x["id"] == d.aspect.as_str())) { return no("没有这种比例。") } Ok(())
}
/// 一张图的高是宽的几倍。手机上照着它决定怎么放进格子
fn slim(a: &App, id: &str) -> f64 { if id.starts_with("lib:") { return if id.starts_with("lib:actor-") { 1.33 } else { 0.56 } } a.db().query_row("SELECT json_extract(meta,'$.h')*100/max(json_extract(meta,'$.w'),1) FROM assets WHERE id=?", [id], |r| r.get::<_, Option<i64>>(0)).optional().ok().flatten().flatten().map_or(1.0, |n| n as f64 / 100.0) }
/// 拍出来会不会是同一条：选的、写的、放的图都一样
fn alike(a: &Doc, b: &Doc) -> bool { let f = |d: &Doc| json!([d.video_type, d.style_id, d.ask.trim(), plan::easy_words(d), d.talk.lines(), d.aspect, d.duration_ms, plan::easy_pics(d)]); f(a) == f(b) }
/// 自己的图得是自己的，也得过了检查。网页上放的图没有查过：现在送去查，过几秒再来
async fn may_use(a: &S, u: &User, h: &HeaderMap, id: &str) -> R<()> {
    if id.is_empty() { return Ok(()) } if id.starts_with("lib:") { return media::file_of(a, id).map(|_| ()).ok_or_else(|| bad("这张图找不到了，换一张。")) }
    if a.db().query_row("SELECT 1 FROM assets WHERE id=? AND owner=? AND kind='image'", [id, &u.id], |_| Ok(())).optional()?.is_none() { return Err(bad("这张图找不到了，换一张。")) }
    if wx(a).is_some() && a.db().query_row("SELECT 1 FROM wxpic WHERE asset=?", [id], |_| Ok(())).optional()?.is_none() { look_at(a, u, h, id).await? }
    passed(a, id)
}
/// 微信查过、说可以的才算
fn passed(a: &App, id: &str) -> R<()> { match checked(a, id)?.as_str() { "wait" => Err(err(409, "checking", "图片还在检查，过几秒再试。", json!({}))), "bad" => Err(err(400, "words", BAD_PIC, json!({}))), "odd" => Err(err(503, "busy", calm::ODD, json!({}))), _ => Ok(()) } }
/// 边填边算：每个模型拍这一条要多少积分，拍不了的差在哪；现在用的是哪一个；台词念不念得完。没登录、没写故事也能看
pub async fn cost(State(a): State<S>, h: HeaderMap, Json(b): Json<Value>) -> R {
    need_header(&h)?; let d = read(&b, None); let all = films_for(&a).await;
    // 登录着的看他有多少；没登录的当他是新来的，有试用积分就照那么多算
    let have = caller(&a, &h).map(|u| u.points).or_else(|| Some(a.kv("mini")["gift"].as_i64().unwrap_or(0)).filter(|n| *n > 0 && wx(&a).is_some())).unwrap_or(i64::MAX); let much = |l: &[(String, i64)]| { let t = tier_in(l, "", have); let n = l.iter().find(|x| x.0 == t).map_or(0, |x| x.1); let low = n <= have && tier_in(l, "", i64::MAX) != t; /* 积分只够低一档的 */ (t, n, low) }; let me = caller(&a, &h).map(|u| u.points);
    let (now, why) = match pick(&all, &d, st(&b, "model")) { Ok((m, l)) => (Some((m.id.clone(), much(&l), swapped(&a, &all, &d, st(&b, "model"), &m))), String::new()), Err(e) => (None, if relay::on(&a) { e } else { calm::ODD.into() }) }; let out = front(&all, now.as_ref().map_or("", |x| x.0.as_str()));
    let models: Vec<Value> = all.iter().map(|m| { let o = offer(m, &d); let (house, (t, n, low)) = (house(m), o.as_ref().map_or((String::new(), 0, false), |l| much(l))); json!({"id": m.id, "name": m.name, "logo": if house.is_empty() { String::new() } else { format!("/img/mini/b/{house}.webp?v={PIC}") }, "max": longest(m), "points": n, "tier_name": if n > 0 { tier_name(&t) } else { String::new() }, "low": low, /* 不管几秒都收一样的 */ "flat": m.by_piece(), "why": o.err().unwrap_or_default(), "front": out.contains(&m.id.as_str())}) }).collect();
    Ok(Json(json!({"models": models, "note": now.as_ref().and_then(|x| x.2.clone()), "low": now.as_ref().is_some_and(|x| x.1.2), /* 登录着的有多少；没登录的，头一次登录会送多少 */ "have": me, "gift": if me.is_none() && have < i64::MAX { have } else { 0 }, "model": now.as_ref().map(|x| &x.0), "tier": now.as_ref().map(|x| &x.1.0), "tier_name": now.as_ref().map(|x| tier_name(&x.1.0)), "points": now.as_ref().map(|x| x.1.1), "why": why, "long": hurried(&d)})))
}
/// 他挑的那个这会儿拍不了，换成了 m：说一句为什么。没挑过、没换的没有
fn swapped(a: &App, all: &[Model], d: &Doc, want: &str, m: &Model) -> Option<String> { if want.is_empty() || want == m.id { return None } let (n, why) = match all.iter().find(|x| x.id == want) { Some(x) => (x.name.clone(), offer(x, d).err().unwrap_or_else(|| "现在用不了".into())), None => (jobs::called(a, want), "手机上没有".into()) }; Some(format!("{n} {why}，先用 {}。", m.name)) }
/// 台词念不念得完：念不完的说要多久，给一档放得下的
fn hurried(d: &Doc) -> Option<Value> { plan::check(d).into_iter().find(|i| i.id == "talk-long").map(|i| { let to = i.options.first().and_then(|o| o.patch["duration_ms"].as_i64()).map(|n| n / 1000); json!({"say": i.title, "secs": to, "tip": i.detail.replace("新手版最长", "最长")}) }) }
/// 拍过没有。没成的也算：它的那一页还在
fn filmed(a: &App, id: &str) -> R<bool> { Ok(a.db().query_row("SELECT 1 FROM jobs WHERE project=? AND kind='video' LIMIT 1", [id], |_| Ok(())).optional()?.is_some()) }
/// 看过价钱、放过图，还没点头开拍的：先不算影片，网页上也不列；点头开拍的时候去掉这个记号（jobs::create）。一直没拍的，七天后清掉。
/// 永远新开一条，不用网页“空白开始”的那张白纸：那一张是他在网页上的，不能跟着手机上的草稿藏起来、清掉
fn new_draft(a: &App, u: &str, d: &Doc) -> R<Project> { let p = new_project(&a.db(), u, d)?; a.db().execute("INSERT OR IGNORE INTO wxdraft VALUES(?,?)", params![p.id, now()])?; Ok(p) }
fn is_draft(a: &App, id: &str) -> R<bool> { Ok(a.db().query_row("SELECT 1 FROM wxdraft WHERE project=?", [id], |_| Ok(())).optional()?.is_some()) }
/// 积分不够的时候，有没有够得着的：先降清晰度，再换便宜的模型，还不够再缩短。让他一点就能换过去，不用自己一样样去试
fn within(all: &[Model], d: &Doc, have: i64) -> Option<Value> {
    let long = d.duration_ms / 1000; std::iter::once(long).chain(SECS.into_iter().rev().filter(|s| *s < long)).find_map(|s| {
        let mut x = d.clone(); x.duration_ms = s * 1000; let l: Vec<(&Model, String, i64)> = all.iter().filter_map(|m| { let (t, n) = offer(m, &x).ok()?.into_iter().filter(|x| x.1 <= have).max_by_key(|x| x.1)?; Some((m, t, n)) }).collect();
        let (m, t, n) = l.iter().find(|x| x.0.id == d.model).or_else(|| l.iter().max_by_key(|x| x.2))?; Some(json!({"secs": s, "model": m.id, "model_name": m.name, "tier": t, "tier_name": tier_name(t), "points": n})) })
}
/// 存好片子，报一次价。没有 film 就新开一条。拍过的片子不去改它：换了话、换了风格就是另拍一条，原来那条写的是什么还是什么；原样再拍的，算它的下一次
pub async fn price(u: User, State(a): State<S>, h: HeaderMap, Json(b): Json<Value>) -> R {
    let id = st(&b, "film"); let old = if id.is_empty() { None } else { Some(a.project(&u, id)?).filter(|p| p.doc.level == "entry") }; if old.is_none() && !id.is_empty() { return Err(gone()) }
    let base = Some(st(&b, "from")).filter(|x| !x.is_empty()).and_then(|x| a.project(&u, x).ok()).map(|p| p.doc); /* 从哪一条改来的：传自己的图会另开一条，原来的风格、时长照样认 */ let was = base.as_ref().or(old.as_ref().map(|p| &p.doc)); let mut d = read(&b, was); sound(&d, was)?; let was = old.as_ref().map(|p| &p.doc); let same = was.is_some_and(|x| alike(x, &d));
    let old = match old { Some(p) if !same && (filmed(&a, &p.id)? || !is_draft(&a, &p.id)?) => None, x => x };
    // 故事没动，片名就不动；故事改了，片名跟着重新取：小猫的片子不能还叫《雨夜天台》
    if let Some(p) = old.as_ref().filter(|p| p.doc.ask.trim() == d.ask.trim()) { d.title = p.doc.title.clone() } let t: String = st(&b, "title").chars().filter(|c| !c.is_control()).take(60).collect(); if !t.is_empty() { d.title = t }
    for (x, at) in [(&d.goods, "people"), (&d.scenes[0].place.asset, "place")].into_iter().chain(d.actors.iter().map(|x| (&x.looks[0].asset, "people"))) { may_use(&a, &u, &h, x).await.map_err(|mut e| { e.1["at"] = json!(at); e })? }
    // 图库里的名字、“人物 1”是程序起的，别的是人写的，和故事、台词一起查
    let own = |n: &str| !faces().any(|x| x.1 == n) && !n.strip_prefix("人物 ").is_some_and(|x| x.parse::<u8>().is_ok()); let names: Vec<&str> = d.actors.iter().map(|x| x.name.as_str()).filter(|n| own(n)).collect(); words_ok(&a, &u, &h, &[d.title.as_str(), d.ask.as_str(), &names.join("\n")].into_iter().filter(|x| !x.is_empty()).collect::<Vec<_>>().join("\n")).await.map_err(|e| spot(e, "text", "故事"))?; if d.talk.on { words_ok(&a, &u, &h, &d.talk.lines().join("\n")).await.map_err(|e| spot(e, "talk", "台词"))? }
    if !relay::on(&a) { return Err(bad(calm::ODD)) } let all = films_for(&a).await; let (m, l) = pick(&all, &d, st(&b, "model")).map_err(|e| if e == calm::ODD { bad(e) } else { err(422, "incompatible", e, json!({})) })?; d.model = m.id.clone(); d.resolution = tier_in(&l, st(&b, "tier"), u.points);
    let p = match old { None => new_draft(&a, &u.id, &d)?, Some(p) => a.edit(&u.id, &p.id, |x| if same { (x.title, x.model, x.resolution) = (d.title.clone(), d.model.clone(), d.resolution.clone()) } else { *x = d.clone() })? };
    let (want, seen) = (st(&b, "tier"), st(&b, "seen")); let how = if !want.is_empty() && want != d.resolution { Some(format!("上次是{}，这次按{}拍。", tier_name(want), tier_name(&d.resolution))) } else if !seen.is_empty() && seen != d.resolution && l.iter().any(|x| x.0 == d.resolution && x.1 <= u.points) /* 都不够的，票上说的是不够 */ { Some(format!("{}{}，按{}拍。", if tier_in(&l, "", i64::MAX) == d.resolution { "积分够拍" } else { "积分只够" }, tier_name(&d.resolution), tier_name(&d.resolution))) } else { None };
    let note: String = [swapped(&a, &all, &d, st(&b, "model"), &m).map(|t| t.replace("，先用", "，这次用").replace("。", " 拍。")), how].into_iter().flatten().collect(); let (admin, have) = (u.admin, u.points); let q = jobs::quote(u, State(a.clone()), Json(json!({"project_id": p.id, "model": d.model, "tier": d.resolution, "phone": true}))).await?.0; let fit = if q["points"].as_i64().unwrap_or(0) > have { within(&all, &d, have) } else { None };
    Ok(Json(json!({"film": p.id, "title": d.title, "quote": q["id"], "points": q["points"], "balance": q["balance"], "secs": q["segments"][0]["secs"], "tier": q["tier"], "tier_name": tier_name(st(&q, "tier")), "aspect": d.aspect, "kind_name": kind_name(&d.video_type), "style_name": style_name(&d.style_id), "model": m.id, "model_name": m.name, "note": note, "long": hurried(&d).map(|x| x["say"].clone()), "lines": d.talk.lines().len(),
        "pics": plan::easy_pics(&d).iter().map(|x| json!({"name": if x.0 == d.scenes[0].place.asset && !lib_name(&x.0).is_empty() { lib_name(&x.0) } else { &x.1 } /* 图库里的地方叫它自己的名字，和创作页、成片页一样 */, "r": if d.actors.iter().any(|p| p.looks[0].asset == x.0) { slim(&a, &x.0) } else { 0.0 }, "url": url(&a, &x.0, 320)})).collect::<Vec<_>>(), "usual_ms": q["usual_ms"], "expires": q["expires"], "fit": fit, "unsure": q["unsure"].as_str().map(|t| plain(&calm::say(t, admin, true)))})))
}
/// 没过检查的是哪一栏：说清楚，页面好停在那里
fn spot(mut e: E, at: &str, name: &str) -> E { if e.1["code"] == "words" { e.1["at"] = json!(at); let t = st(&e.1, "error").replace("这句话里", &format!("{name}里")); e.1["error"] = json!(t); } e }
/// 网页那边的话有几句在小程序里用不上：清晰度不让他挑，这一档拍不了的就说换一个模型；这里没有充值；“核对之前先别重做”是说给管账的人听的，他的积分已经退回来了，再拍不会重复扣他的
fn plain(e: &str) -> String { static TIER: LazyLock<regex::Regex> = LazyLock::new(|| regex::Regex::new("这个模型现在拍不了 [^。]*。换一档清晰度再拍。").unwrap()); TIER.replace(e, "这个模型这次拍不了，换一个模型再拍。").replace("请先充值。", "").replace("请先充值", "").replace("核对之前先别重做。", "") }
/// 没拍成是因为哪一样：下一步就带他去改那一样，改别的没有用。带了图又没过审的，说不准是图还是故事，两样都给去处
fn mend(e: &str) -> &'static [&'static str] {
    let has = |l: &[&str]| l.iter().any(|w| e.contains(w)); if e.starts_with(calm::ODD) { &[] } else if has(&["可能是图"]) { &["pic", "text"] } else if has(&["把图去掉", "图片不符合"]) { &["pic"] } else if has(&["换一个模型"]) { &["model"] } else if has(&["换一个时长"]) { &["secs"] } else if has(&["改短一些", "调整提示词", "审核"]) { &["text"] } else { &[] }
}
/// request 是他这一次点头的编号：网断了拿同一个再送，不会拍两遍、扣两次
pub async fn shoot(u: User, State(a): State<S>, Json(b): Json<Value>) -> R {
    let film: String = a.db().query_row("SELECT project FROM quotes WHERE id=? AND user=?", [st(&b, "quote"), &u.id], |r| r.get(0)).optional()?.ok_or_else(|| err(410, "quote_expired", "报价已过期，请重新获取。没有产生费用。", json!({})))?;
    let me = u.id.clone(); let j = jobs::create(u, State(a.clone()), Json(json!({"quote_id": st(&b, "quote"), "request_id": st(&b, "request"), "confirmed": true}))).await.map_err(|mut e| { let t = st(&e.1, "error").to_string(); e.1["error"] = json!(if e.1["code"] == "points" { plain(&t) } else if ["quote_stale", "quote_expired"].iter().any(|c| e.1["code"] == *c) && e.1["unsure"] != true { "刚才的价钱过期了，重新算了一次。没有扣积分。".into() } else { t }); e })?.0; let _ = a.edit(&me, &film, |d| d.last_step = "film".into()); Ok(Json(json!({"film": film, "job": j["id"]})))
}

// ---------------------------------------------------------------- 作品
/// 一条片子拿什么当封面：拍好的那一段；还没有的，用他放的商品图、环境图、人物图，都没有就用风格的图。连同人物图的高是宽的几倍（不是人物图的写 0）、是不是 AI 画的（自己传的照片不是）
fn poster(a: &App, d: &Doc, clip: &str) -> (String, f64, bool) {
    if !clip.is_empty() { return (url(a, clip, 640), 0.0, true) } let l = plan::easy_pics(d); let who = |x: &str| d.actors.iter().any(|p| p.looks.iter().any(|k| k.asset == x)); if let Some(x) = l.iter().find(|x| !who(&x.0)).or(l.first()) { return (url(a, &x.0, 640), if who(&x.0) { slim(a, &x.0) } else { 0.0 }, x.0.starts_with("lib:")) }
    let own = [lexicon::easy_style(&d.style_id), lexicon::easy_kind(&d.video_type)].into_iter().map(|x| st(x, "img")).find(|x| !x.is_empty()); (own.map_or_else(|| { let i = st(lexicon::item("styles", &d.style_id), "img"); if i.starts_with('/') { i.into() } else { url(a, &format!("lib:{}", if i.is_empty() { "cover" } else { i }), 640) } }, |i| format!("/img/mini/k/{i}.webp?v={PIC}")), 0.0, true)
}
/// 填过的那些，照手机上草稿的样子给，好拿回去改。放不下先收着的人物图不给
fn sheet(a: &App, d: &Doc) -> Value {
    let pic = |x: &str, n: &str| if x.is_empty() { Value::Null } else { json!({"id": x, "name": n, "url": url(a, x, 320)}) }; let place = d.scenes.first().map_or("", |s| s.place.asset.as_str()); let people: Vec<Value> = d.actors.iter().filter(|x| !x.aside).filter_map(|x| { let p = d.look_for(x, "")?.asset; (!p.is_empty()).then(|| { let mut v = pic(&p, &d.name_of(&x.id)); v["r"] = json!(slim(a, &p)); v }) }).take(plan::easy_most(d)).collect();
    json!({"title": d.title, "kind": if lexicon::easy_kind(&d.video_type).is_null() { "" } else { &d.video_type }, "kind_name": kind_name(&d.video_type), "style": d.style_id, "style_name": style_name(&d.style_id), "text": d.ask, "words": d.words, "word_names": plan::easy_words(d).iter().map(|x| x.0).collect::<Vec<_>>(), "talk": {"on": d.talk.on, "text": d.talk.text}, "lines": d.talk.lines(), "goods": pic(if d.video_type == "commerce" { &d.goods } else { "" }, "商品"), "people": people, "place": pic(place, Some(lib_name(place)).filter(|n| !n.is_empty()).unwrap_or("环境")), "aspect": d.aspect, "secs": d.duration_ms / 1000, "model": d.model})
}
/// 现在是哪一步：wait 排队 make 在拍 finish 在收尾（给成片写上“AI生成”） done fail stop 取消了 gone 视频删了。
/// open：正要看这一段。只有要看的那一段才去写标识：老用户头一次打开作品列表，不能一口气转几十段
fn state_of(a: &S, status: &str, asset: &str, open: bool) -> &'static str {
    match status { "queued" => "wait", "failed" => "fail", "cancelled" => "stop", "done" if asset.is_empty() => "gone", "done" => { if !open || media::marked_ready(a, asset) || resting(asset) { return "done" } let Some(f) = media::file_of(a, asset) else { return "gone" }; finish(a, asset, f); "finish" } _ => "make" }
}
/// 写标识没写成的：哪一段、什么时候。十分钟里先放原片（播放的那一页一直写着“AI 生成”），过后有人来看再写。没写的那一份不能存成写好了的
static MISS: LazyLock<Mutex<HashMap<String, i64>>> = LazyLock::new(Default::default);
fn resting(id: &str) -> bool { MISS.lock().unwrap().get(id).is_some_and(|t| now() - t < 600_000) }
/// 把写着“AI生成”的那一份做出来：片子一拍好就做，没赶上的等有人来看时做。一次没成再试一次
fn finish(a: &S, asset: &str, f: std::path::PathBuf) {
    static BUSY: LazyLock<Mutex<HashSet<String>>> = LazyLock::new(Default::default); if !BUSY.lock().unwrap().insert(asset.into()) { return } let (a, id) = (a.clone(), asset.to_string());
    tokio::spawn(async move {
        let who = code_of(&a); let mut ok = false; for n in 0..2 { if n > 0 { tokio::time::sleep(Duration::from_millis(if cfg!(test) { 20 } else { 3000 })).await } if media::marked(&a, &id, &f, &who).await.is_some() { ok = true; break } if media::file_of(&a, &id).is_none() { ok = true; break } }
        let mut m = MISS.lock().unwrap(); if ok { m.remove(&id); } else { if m.len() > 2000 { m.clear() } m.insert(id.clone(), now()); a.log("error", "work", ("", ""), "小程序：成片没有写上“AI生成”", format!("{id}　先放原片，十分钟后有人看时再写。看看 ffmpeg、内存和磁盘")); } drop(m); BUSY.lock().unwrap().remove(&id);
    });
}
/// 新手版的片子刚拍好：在手机上登录过的人，先替他把写着标识的那一份做好，打开就能看
pub fn arrived(a: &S, user: &str, asset: &str) {
    if a.db().query_row("SELECT 1 FROM phones p JOIN sessions s ON s.token=p.token WHERE s.user=? LIMIT 1", [user], |_| Ok(())).optional().ok().flatten().is_none() { return } if let Some(f) = media::file_of(a, asset) { finish(a, asset, f) }
}
fn left(a: &App, model: &str, at: i64) -> Option<i64> { jobs::usual(a, model, "video").map(|n| (n - (now() - at)).max(0)) }
pub async fn films(u: User, State(a): State<S>, Query(q): Q) -> R {
    let before: i64 = q.get("before").and_then(|x| x.parse().ok()).unwrap_or(i64::MAX);
    type Row = (String, String, i64, String, String, String, Option<String>);
    let mut rows: Vec<Row> = { let db = a.db(); let mut s = db.prepare("SELECT p.id,p.doc,j.created,j.model,s.status,s.asset,(SELECT g.asset FROM jobs k JOIN segments g ON g.job=k.id AND g.idx=0 JOIN assets x ON x.id=g.asset WHERE k.project=p.id AND k.kind='video' AND g.status='done' ORDER BY k.created DESC LIMIT 1) FROM projects p JOIN jobs j ON j.id=(SELECT id FROM jobs WHERE project=p.id AND kind='video' ORDER BY created DESC LIMIT 1) JOIN segments s ON s.job=j.id AND s.idx=0 WHERE p.owner=?1 AND p.deleted=0 AND j.created<?2 AND json_extract(p.doc,'$.level')='entry' ORDER BY j.created DESC LIMIT 21")?; let l = s.query_map(params![u.id, before], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?)))?.collect::<Result<_, _>>()?; l };
    let more = rows.len() > 20; rows.truncate(20);
    let l: Vec<Value> = rows.into_iter().map(|(id, doc, at, model, status, asset, good)| { let d = Doc::read(&doc).unwrap_or_default(); let s = state_of(&a, &status, &asset, false);
        // 又拍了一次没拍成的：前面拍好的那一条还在，封面和状态照它的，另外说一声再拍的没成
        let (s, asset, again) = match good { Some(g) if ["fail", "stop", "gone"].contains(&s) => ("done", g, s), Some(g) if asset.is_empty() => (s, g, ""), _ => (s, asset, "") }; let (pic, r, ai) = poster(&a, &d, &asset); json!({"id": id, "ai": ai, "title": d.title, "kind_name": kind_name(&d.video_type), "aspect": d.aspect, "secs": d.duration_ms / 1000, "state": s, "again": again, "pic": pic, "r": r, "at": at, "left_ms": if ["wait", "make"].contains(&s) { left(&a, &model, at) } else { None }}) }).collect();
    Ok(Json(json!({"list": l, "more": more})))
}
/// 拍过的一次。sheet 是那一次用的故事和选择：后来改过故事的，看着这一次再拍、再改，照的是它。以前拍的没有记，照片子现在的样子
fn take(a: &S, u: &User, d: &Doc, j: &Value, open: bool) -> Value {
    let s = &j["segments"][0]; let asset = st(s, "asset"); let state = state_of(a, st(s, "status"), asset, open); let busy = ["wait", "make", "finish"].contains(&state); let over = ["fail", "stop"].contains(&state); let error = if over { plain(&calm::say(st(s, "error"), u.admin, true)) } else { String::new() }; let was = serde_json::from_value::<Doc>(s["pick"].clone()).ok().filter(|_| s["pick"].is_object());
    json!({"job": j["id"], "state": state, "mend": mend(&error), "error": error, "unsure": s["unsure"], "at": j["created"], "usual_ms": j["usual_ms"], "left_ms": if busy { left(a, st(j, "model_id"), j["created"].as_i64().unwrap_or(0)) } else { None }, "points": j["points"], "secs": (s["end_ms"].as_i64().unwrap_or(0) - s["start_ms"].as_i64().unwrap_or(0)) / 1000, "tier": j["spec"]["tier"], "tier_name": tier_name(st(&j["spec"], "tier")), "aspect": j["spec"]["aspect"], "model": j["model_id"], "model_name": j["model"], "sheet": sheet(a, was.as_ref().unwrap_or(d)),
        "url": if state == "done" && (media::marked_ready(a, asset) || resting(asset)) { url(a, asset, 0) } else { String::new() }, "pic": if asset.is_empty() || over { String::new() } else { url(a, asset, 640) }})
}
/// 一条片子：填过什么，拍过的每一次，新的在前。job 是他点开看的那一次，不写就是最新的
pub async fn film(u: User, State(a): State<S>, P(id): P<String>, Query(q): Q) -> R {
    let d = a.project(&u, &id)?.doc; if d.level != "entry" { return Err(err(409, "web", format!("《{}》在网页上升成了{}，到电脑上打开网页接着看。", d.title, plan::level_name(&d.level)), json!({}))) } let l = jobs::list(u.clone(), State(a.clone()), P(id.clone())).await?.0;
    let all: Vec<&Value> = l.as_array().into_iter().flatten().filter(|j| j["kind"] == "video" && j["parent"].is_null()).collect(); let want = q.get("job").and_then(|x| all.iter().position(|j| j["id"] == x.as_str())).unwrap_or(0); let takes: Vec<Value> = all.iter().enumerate().map(|(i, j)| take(&a, &u, &d, j, i == want)).collect();
    let clip = l.as_array().into_iter().flatten().filter(|j| j["kind"] == "video").map(|j| st(&j["segments"][0], "asset")).find(|x| !x.is_empty()).unwrap_or(""); let (pic, r, ai) = poster(&a, &d, clip);
    Ok(Json(json!({"id": id, "ai": ai, "title": d.title, "pic": pic, "r": r, "aspect": d.aspect, "secs": d.duration_ms / 1000, "sheet": sheet(&a, &d), "take": takes.first(), "takes": takes})))
}
/// 删掉就是真的删：片子、放过的图、写的话都从服务器上去掉，手机上没有回收站可找。正在拍的先从作品里拿掉，拍完（积分照常扣）再删干净。
/// keep：创作页上正用着的那几张（从这条片子拿过去改的），挪到一条新的草稿里，不跟着没
pub async fn drop_film(u: User, State(a): State<S>, P(id): P<String>, Json(b): Json<Value>) -> R {
    if a.project(&u, &id)?.doc.level != "entry" { return Err(gone()) } let mut film = String::new();
    for x in b["keep"].as_array().into_iter().flatten().filter_map(Value::as_str).take(12) { if a.db().query_row("SELECT 1 FROM assets WHERE id=? AND owner=? AND project=? AND kind='image'", [x, &u.id, &id], |_| Ok(())).optional()?.is_none() { continue } if film.is_empty() { let mut d = Doc::blank(); story::graded(&mut d, "entry", "").map_err(bad)?; film = new_draft(&a, &u.id, &d)?.id } a.db().execute("UPDATE assets SET project=? WHERE id=?", [film.as_str(), x])?; }
    if let Err(e) = purge(&a, &u.id, &id) { if !st(&e.1, "error").contains("正在生成") { return Err(e) } let db = a.db(); db.execute("UPDATE projects SET deleted=1,updated=? WHERE id=?", params![now(), id])?; db.execute("INSERT OR IGNORE INTO wxgone VALUES(?,?)", [&id, &u.id])?; } Ok(Json(json!({"ok": true, "film": film})))
}
/// 隔十分钟收拾一次：删的时候还在拍的，拍完了删干净；七天没开拍的草稿、放出去三天的图、过了期的登录凭证清掉
pub async fn worker(a: S) { loop { sweep(&a); tokio::time::sleep(Duration::from_secs(600)).await } }
fn sweep(a: &App) {
    let l: Vec<(String, String, bool)> = { let db = a.db(); let _ = db.execute("DELETE FROM phones WHERE token NOT IN (SELECT token FROM sessions)", []); let _ = db.execute("DELETE FROM wxdraft WHERE project NOT IN (SELECT id FROM projects) OR project IN (SELECT project FROM jobs)", []); let _ = db.execute("DELETE FROM wxsaid WHERE at<?", [now() - 90 * DAY]); let _ = db.execute("DELETE FROM wxpic WHERE asset LIKE 'mate-%' AND at<?", [now() - 90 * DAY]); let _ = db.execute("DELETE FROM wxgone WHERE project NOT IN (SELECT id FROM projects WHERE deleted=1)", []); // 在网页的回收站里又恢复了的，不删
        let Ok(mut q) = db.prepare("SELECT p.id,p.owner,1 FROM wxgone g JOIN projects p ON p.id=g.project UNION ALL SELECT p.id,p.owner,0 FROM wxdraft x JOIN projects p ON p.id=x.project WHERE x.at<?1 AND p.updated<?1") else { return }; q.query_map([now() - 7 * DAY], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).map(|x| x.flatten().collect()).unwrap_or_default() };
    for (id, owner, gone) in l { if let Err(e) = purge(a, &owner, &id) && !st(&e.1, "error").contains("正在生成") { tracing::warn!("没有删干净 {id}（{}）：{}", if gone { "已删" } else { "草稿" }, e.1["error"]) } } relay::tidy(a);
}
pub async fn stop(u: User, s: State<S>, P(_): P<String>, Json(b): Json<Value>) -> R { let v = jobs::cancel(u, s, P(st(&b, "job").to_string())).await?.0; Ok(Json(json!({"stopped": v["cancelled"].as_i64().unwrap_or(0) > 0}))) }
/// 意见和投诉：记进管理员看的日志里。日志一条最多 600 字，写得长的分几条记，联系方式和片子每条都带上
pub async fn report(u: User, State(a): State<S>, Json(b): Json<Value>) -> R {
    let t: Vec<char> = st(&b, "text").chars().take(1000).collect(); if t.is_empty() { return Err(bad("先写几个字。")) } let c: String = st(&b, "contact").chars().take(60).collect(); let f: String = st(&b, "film").chars().take(40).collect(); let f = match a.project(&u, &f) { Ok(p) if !f.is_empty() => format!("《{}》{f}", p.doc.title), _ => f }; let n = t.chunks(450).count();
    let head: String = [(!c.is_empty()).then(|| format!("联系方式：{c}　")), (!f.is_empty()).then(|| format!("片子：{f}　"))].into_iter().flatten().collect();
    for (i, x) in t.chunks(450).enumerate() { a.log("warn", "work", (&u.id, &u.name), &if n > 1 { format!("小程序：意见和投诉（{}/{n}）", i + 1) } else { "小程序：意见和投诉".into() }, format!("{head}{}", x.iter().collect::<String>())); } Ok(Json(json!({"ok": true})))
}

// ---------------------------------------------------------------- 传图
/// wx.uploadFile 只会发表单：取出文件和跟着它的几个字段。整份已经在内存里，照分隔线切开就行
fn form(h: &HeaderMap, b: &[u8]) -> HashMap<String, (String, Vec<u8>)> {
    let find = |hay: &[u8], n: &[u8]| hay.windows(n.len()).position(|w| w == n); let mut out = HashMap::new();
    let Some(mark) = h.get("content-type").and_then(|v| v.to_str().ok()).filter(|t| t.starts_with("multipart/form-data")).and_then(|t| t.split("boundary=").nth(1)).map(|x| format!("--{}", x.split(';').next().unwrap_or("").trim().trim_matches('"'))).filter(|x| x.len() > 2) else { return out };
    let Some(i) = find(b, mark.as_bytes()) else { return out }; let mut b = &b[i + mark.len()..]; let end = format!("\r\n{mark}");
    while b.starts_with(b"\r\n") { let Some(i) = find(b, b"\r\n\r\n") else { break }; let head = String::from_utf8_lossy(&b[2.min(i)..i]).into_owned(); b = &b[i + 4..]; let Some(j) = find(b, end.as_bytes()) else { break };
        let get = |k: &str| head.split([';', '\r', '\n']).find_map(|x| x.trim().strip_prefix(&format!("{k}="))).map(|x| x.trim().trim_matches('"').to_string()).unwrap_or_default(); let name = get("name"); if !name.is_empty() { out.insert(name, (get("filename"), b[..j].to_vec())); } b = &b[j + end.len()..]; }
    out
}
const BAD_PIC: &str = "这张图片不能使用，请换一张。";
/// 有微信就能来传：一个人一小时最多六十张，不让谁把磁盘塞满
fn many(u: &User) -> R<()> {
    static SEEN: LazyLock<Mutex<HashMap<String, Vec<i64>>>> = LazyLock::new(Default::default); let (mut m, t) = (SEEN.lock().unwrap(), now()); let new = |x: &i64| t - *x < 3_600_000; if m.len() > 5000 { m.retain(|_, l| l.iter().any(new)) }
    let l = m.entry(u.id.clone()).or_default(); l.retain(new); if l.len() >= 60 { return Err(err(429, "slow", "传得太多了，过一会儿再传。", json!({}))) } l.push(t); Ok(())
}
/// 传一张商品图、人物图、环境图。不管手机给的是什么格式，都存成 JPEG：微信的图片检查只收它，拍片的模型也都认。动图取它的第一格
pub async fn pic(u: User, State(a): State<S>, Query(q): Q, h: HeaderMap, body: Bytes) -> R {
    many(&u)?;
    // 手机发来的是表单；助手替人放图，发来的就是图片本身，片子写在地址里
    let mut f = form(&h, &body); let b = if f.is_empty() { body.to_vec() } else { f.remove("file").map(|x| x.1).unwrap_or_default() }; if b.is_empty() { return Err(bad("没有收到图片，再选一次。")) } media::sane(&b).map_err(bad)?; let film = f.remove("film").and_then(|x| String::from_utf8(x.1).ok()).or_else(|| q.get("film").cloned()).unwrap_or_default(); let film = film.trim();
    // 还没有片子，或者说的那条已经没有了（删掉了、草稿过了七天清掉了、在网页上升成了别的档）：给他新开一条，不让他卡在这里
    let film = match a.project(&u, film).ok().filter(|p| !film.is_empty() && p.doc.level == "entry") { Some(p) if !filmed(&a, &p.id)? => p.id, /* 拍过的不改它，这张图是给新的一条的：原来那条删了，图还在 */ _ => { let mut d = Doc::blank(); story::graded(&mut d, "entry", "").map_err(bad)?; new_draft(&a, &u.id, &d)?.id } };
    let id = format!("ast_{}", token(10)); let raw = a.dir.join("tmp").join(format!("{id}.up")); let out = a.dir.join("assets").join(format!("{id}.jpg")); tokio::fs::write(&raw, b).await?;
    // 解开一张大图要几百 MB 内存：同时最多两张，后来的排一排
    static GATE: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(2); let _turn = GATE.acquire().await.map_err(|e| anyhow::anyhow!("{e}"))?;
    let done = async { media::ffmpeg(vec!["-i".into(), raw.to_string_lossy().into(), "-vf".into(), "scale=w='min(2048,iw)':h='min(2048,ih)':force_original_aspect_ratio=decrease".into(), "-frames:v".into(), "1".into(), "-q:v".into(), "3".into(), out.to_string_lossy().into()], 60).await?; media::probe(&out).await }.await;
    let _ = tokio::fs::remove_file(&raw).await; let m = done.map_err(|e| { let _ = std::fs::remove_file(&out); tracing::info!("图片转不了：{e}"); bad("这张图片打不开，可能已经损坏，或者是动图。换一张试试。") })?; let size = std::fs::metadata(&out)?.len(); let (w, hh) = (m["w"].as_i64().unwrap_or(0), m["h"].as_i64().unwrap_or(0)); if w.min(hh) < 300 { let _ = std::fs::remove_file(&out); return Err(bad("这张图太小了，拍出来会糊。换一张大一点的。")) } media::add_asset(&a, &u.id, &film, "image", "图片.jpg", "jpg", size, &m, &id)?;
    if let Err(e) = look_at(&a, &u, &h, &id).await { let _ = a.db().execute("DELETE FROM assets WHERE id=?", [&id]); let _ = std::fs::remove_file(&out); return Err(e) }
    Ok(Json(json!({"id": id, "url": url(&a, &id, 640), "w": m["w"], "h": m["h"], "film": film, "state": checked(&a, &id)?})))
}
/// 微信说最多半小时出结果：过了还没来的，当它没有查成，不让人一直等
fn checked(a: &App, id: &str) -> R<String> { Ok(a.db().query_row("SELECT CASE WHEN state='wait' AND at<?2 THEN 'odd' ELSE state END FROM wxpic WHERE asset=?1", params![id, now() - 35 * 60_000], |r| r.get(0)).optional()?.unwrap_or_else(|| "ok".into())) }
pub async fn pic_state(u: User, State(a): State<S>, P(id): P<String>) -> R {
    let mine = match id.strip_prefix("mate-") { Some(x) => x.starts_with(&format!("{}-", u.id)) && mate_pic(&a, x).is_some(), /* 给 Agent 的那几张 */ None => a.db().query_row("SELECT 1 FROM assets WHERE id=? AND owner=?", [&id, &u.id], |_| Ok(())).optional()?.is_some() }; if !mine { return Err(gone()) } let s = checked(&a, &id)?; // 微信自己没查成的（odd），不是图的错：不能叫他换图
    Ok(Json(json!({"url": url(&a, &id, 640), "sys": s == "odd", "state": if s == "odd" { "bad" } else { &s }, "why": match s.as_str() { "bad" => BAD_PIC, "odd" => calm::ODD, _ => "" }})))
}

// ---------------------------------------------------------------- 微信的接口
struct Wx { app: String, secret: String, base: String }
/// 管理员填了 AppID 和 AppSecret 才接得上。没接的时候只能用账号登录，也不做内容检查
fn wx(a: &App) -> Option<Wx> { let c = a.kv("mini"); let secret = a.unseal(st(&c, "secret"))?; let app = st(&c, "app").to_string(); (!app.is_empty() && !secret.is_empty()).then(|| Wx { app, secret, base: c["api"].as_str().unwrap_or("https://api.weixin.qq.com").into() }) }
const TIRED: &str = "系统繁忙，请稍后再试。";
impl Wx {
    async fn ask(&self, a: &App, r: reqwest::RequestBuilder) -> Result<Value, String> { let _ = a; let v = r.timeout(Duration::from_secs(12)).send().await.map_err(|e| format!("微信接口连不上：{}", e.without_url()))?.text().await.map_err(|e| format!("微信接口没有答完：{}", e.without_url()))?; serde_json::from_str(&v).map_err(|_| "微信接口的答复看不懂".into()) }
    /// 全站共用一个接口口令，快到期再换。force：微信说口令不对时重新要一个
    async fn token(&self, a: &App, force: bool) -> Result<String, String> {
        static KEPT: LazyLock<tokio::sync::Mutex<HashMap<String, (String, i64)>>> = LazyLock::new(Default::default); let k = format!("{} {}", self.base, self.app); let mut l = KEPT.lock().await; if !force && let Some((t, _)) = l.get(&k).filter(|x| x.1 > now()) { return Ok(t.clone()) }
        let v = self.ask(a, a.http.post(format!("{}/cgi-bin/stable_token", self.base)).json(&json!({"grant_type": "client_credential", "appid": self.app, "secret": self.secret, "force_refresh": force}))).await?;
        let t = v["access_token"].as_str().ok_or_else(|| format!("微信没有给接口口令：{} {}", v["errcode"], st(&v, "errmsg")))?.to_string(); l.insert(k, (t.clone(), now() + (v["expires_in"].as_i64().unwrap_or(7200) - 300).max(60) * 1000)); Ok(t)
    }
    async fn call(&self, a: &App, path: &str, b: &Value) -> Result<Value, String> {
        for again in [false, true] { let t = self.token(a, again).await?; let v = self.ask(a, a.http.post(format!("{}{path}?access_token={t}", self.base)).json(b)).await?; if !again && [40001, 40014, 42001].iter().any(|c| v["errcode"] == *c) { continue } return if v["errcode"].as_i64().unwrap_or(0) == 0 { Ok(v) } else { Err(format!("{path}：{} {}", v["errcode"], st(&v, "errmsg"))) } }
        Err(format!("{path}：口令一直不对"))
    }
    /// 手机上 wx.login 给的编号换成这个人在本小程序里的编号
    async fn openid(&self, a: &App, code: &str) -> R<String> {
        let v = self.ask(a, a.http.get(format!("{}/sns/jscode2session", self.base)).query(&[("appid", self.app.as_str()), ("secret", &self.secret), ("js_code", code), ("grant_type", "authorization_code")])).await.map_err(|e| { tracing::warn!("{e}"); err(503, "busy", TIRED, json!({})) })?;
        if let Some(o) = v["openid"].as_str().filter(|o| !o.is_empty()) { return Ok(o.into()) }
        Err(match v["errcode"].as_i64().unwrap_or(0) { 40029 | 40163 => err(409, "code", "登录没有成功，请再点一次。", json!({})), 40226 => err(403, "off", "这个微信号现在登录不了，请联系客服。", json!({})), n => { tracing::warn!("微信登录没有成功：{n} {}", st(&v, "errmsg")); err(503, "busy", TIRED, json!({})) } })
    }
}
/// 这句话、这张图是哪个微信号发来的：检查内容要写上，微信只认两小时内打开过小程序的人。带着凭证来的就是那部手机；助手替人办事时没带，用他最近在用的那一部
fn openid_of(a: &App, u: &User, h: &HeaderMap) -> R<String> {
    let t = phone(h).map(|t| hash(&t)); let db = a.db(); if let Some(t) = &t { db.execute("UPDATE phones SET at=? WHERE token=?", params![now(), t])?; }
    db.query_row("SELECT p.openid FROM phones p JOIN sessions s ON s.token=p.token WHERE s.user=?1 AND s.expires>?2 AND p.openid<>'' AND (?3 IS NULL OR p.token=?3) ORDER BY p.at DESC LIMIT 1", params![u.id, now(), t], |r| r.get(0)).optional()?.ok_or_else(|| err(401, "login", "请重新登录。", json!({})))
}
/// 要发给模型的话先过微信的内容检查：没过的不拍、不扣积分；查不了的也不放过去
async fn words_ok(a: &S, u: &User, h: &HeaderMap, text: &str) -> R<()> {
    let Some(w) = wx(a) else { return Ok(()) }; let open = openid_of(a, u, h)?; let l: Vec<char> = text.trim().chars().collect();
    for part in l.chunks(2400) {
        let v = w.call(a, "/wxa/msg_sec_check", &json!({"version": 2, "scene": 2, "openid": open, "content": part.iter().collect::<String>()})).await.map_err(|e| { tracing::warn!("文字没有检查成：{e}"); err(503, "busy", TIRED, json!({})) })?;
        if v["result"]["suggest"] != "pass" { a.log("warn", "work", (&u.id, &u.name), "小程序：文字没有过检查", format!("{}　{}　{}", v["result"]["label"], st(&v, "trace_id"), l.iter().take(200).collect::<String>())); return Err(err(400, "words", "这句话里有不能生成的内容，请换个说法。没有扣积分。", json!({}))) }
    } Ok(())
}
/// 图片交给微信检查，结果过一会儿推到 /mini/push。没接微信的不查
async fn look_at(a: &S, u: &User, h: &HeaderMap, id: &str) -> R<()> {
    let Some(w) = wx(a) else { return Ok(()) }; let open = openid_of(a, u, h)?;
    if st(&a.kv("mini"), "token").is_empty() { a.log("error", "work", ("", ""), "小程序：没有填消息推送的 Token，用户放不了自己的图", "到“设置 → 小程序”里填上，和公众平台里的一样"); return Err(err(409, "nopic", "现在放不了自己的图。可以从图库里挑，或者不放图。", json!({}))) }
    let base = relay::public(a).ok_or_else(|| { tracing::warn!("图片没法检查：还没有填本站的公网地址"); err(503, "busy", TIRED, json!({})) })?;
    let v = w.call(a, "/wxa/media_check_async", &json!({"version": 2, "scene": 2, "openid": open, "media_type": 2, "media_url": format!("{base}{}", url(a, id, 0))})).await.map_err(|e| { tracing::warn!("图片没有送去检查：{e}"); err(503, "busy", TIRED, json!({})) })?;
    a.db().execute("INSERT OR REPLACE INTO wxpic VALUES(?,?,'wait',?)", params![id, st(&v, "trace_id"), now()])?; Ok(())
}
/// 微信推消息来的地址：后台选“明文模式”和 JSON。签名对得上才认
fn from_wx(a: &App, q: &HashMap<String, String>) -> bool {
    let g = |k: &str| q.get(k).cloned().unwrap_or_default(); let t = st(&a.kv("mini"), "token").to_string(); if t.is_empty() { return false } let mut l = [t, g("timestamp"), g("nonce")]; l.sort();
    let h: String = digest::digest(&digest::SHA1_FOR_LEGACY_USE_ONLY, l.concat().as_bytes()).as_ref().iter().map(|b| format!("{b:02x}")).collect(); h == g("signature")
}
pub async fn hello(State(a): State<S>, Query(q): Q) -> Response { if from_wx(&a, &q) { q.get("echostr").cloned().unwrap_or_default().into_response() } else { gone().into_response() } }
pub async fn push(State(a): State<S>, Query(q): Q, b: Bytes) -> Response {
    if !from_wx(&a, &q) { return gone().into_response() } let v: Value = serde_json::from_slice(&b).unwrap_or_default();
    if v["Event"] == "wxa_media_check" { let n = v["errcode"].as_i64().unwrap_or(0); if n != 0 { a.log("error", "work", ("", ""), "小程序：微信没有查成图片", format!("{n} {}　多半是它打不开图片的地址：看看“本站公网地址”对不对", st(&v, "errmsg"))); } let to = if n != 0 { "odd" } else if v["result"]["suggest"] == "pass" { "ok" } else { "bad" }; if let Err(e) = a.db().execute("UPDATE wxpic SET state=? WHERE trace=? AND trace<>''", [to, st(&v, "trace_id")]) { tracing::error!("图片检查结果没有存上：{e}"); return axum::http::StatusCode::INTERNAL_SERVER_ERROR.into_response() } }
    // 开了消息推送以后，用户发给客服的话会先到这里：原样转给客服
    if ["text", "image", "miniprogrampage"].iter().any(|k| v["MsgType"] == *k) { return Json(json!({"ToUserName": v["FromUserName"], "FromUserName": v["ToUserName"], "CreateTime": now() / 1000, "MsgType": "transfer_customer_service"})).into_response() }
    "success".into_response()
}

// ---------------------------------------------------------------- 账号
/// 微信登录：头一次来的建一个账号。也能用网页上的账号和密码登录，但不把这个微信号记到那个账号上：借别人的手机登过一次，不能让人家以后点一下微信就进来。
/// 登的是哪个微信号，只跟着这一次的凭证走，查内容时用；退出、改密码、停用，凭证就没了
pub async fn login(State(a): State<S>, h: HeaderMap, Json(b): Json<Value>) -> R {
    need_header(&h)?; let (code, name) = (st(&b, "code"), st(&b, "name")); let open = match wx(&a) { Some(w) => Some(w.openid(&a, code).await?), None => None };
    let mut gift = 0; let id = if !name.is_empty() { check(&a, &h, name, st(&b, "password")).await? } else { newcomer(&a, open.as_deref().ok_or_else(|| bad("现在不能用微信登录，请用账号登录。"))?, &mut gift)? };
    let u = user_of(&a, &id).ok_or_else(|| err(403, "off", "这个账号已经停用，请联系客服。", json!({})))?; let t = pass(&a, &id)?; a.db().execute("INSERT INTO phones VALUES(?,?,?)", params![hash(&t), open.unwrap_or_default(), now()])?;
    let agreed: String = st(&b, "agree").chars().take(20).collect(); if name.is_empty() || !agreed.is_empty() { a.log("info", "login", (&u.id, &u.name), if name.is_empty() { "微信登录" } else { "小程序登录" }, if agreed.is_empty() { "小程序".to_string() } else { format!("小程序，同意了 {agreed} 的协议") }) }
    Ok(Json(json!({"token": t, "user": {"name": u.name, "points": u.points}, "gift": gift})))
}
/// 协议改过以后，再点一次同意：记下来
pub async fn agree(u: User, State(a): State<S>, Json(b): Json<Value>) -> R { a.log("info", "login", (&u.id, &u.name), "同意协议", st(&b, "agree").chars().take(20).collect::<String>()); Ok(Json(json!({"ok": true}))) }
/// 这个微信号对应的账号；没有就建一个，没有密码。管理员定的试用积分，一个微信号只送一次，注销了再来也不重送
/// given：头一次来、送了多少试用积分
fn newcomer(a: &App, open: &str, given: &mut i64) -> R<String> {
    static ONE: Mutex<()> = Mutex::new(()); let _one = ONE.lock().unwrap_or_else(|e| e.into_inner()); // 同一个微信号连点两下登录，也只建一个账号
    let had: Option<String> = a.db().query_row("SELECT u.id FROM wx w JOIN users u ON u.id=w.user WHERE w.openid=?", [open], |r| r.get(0)).optional()?; if let Some(id) = had { return Ok(id) }
    let id = enter(a, &format!("微信用户 {}", token(3)), "!".into(), false, false)?; let gift = a.kv("mini")["gift"].as_i64().unwrap_or(0).clamp(0, 10_000); let mut db = a.db(); let tx = db.transaction()?;
    if gift > 0 && tx.execute("INSERT OR IGNORE INTO wxgift VALUES(?)", [hash(&format!("wx-{open}"))])? == 1 { tx.execute("INSERT INTO ledger(user,delta,reason,ref,at) VALUES(?,?,'新用户试用',?,?)", params![id, gift, format!("gift-{id}"), now()])?; tx.execute("UPDATE users SET points=points+? WHERE id=?", params![gift, id])?; *given = gift; }
    tx.execute("INSERT INTO wx VALUES(?1,?2,?3) ON CONFLICT(openid) DO UPDATE SET user=?2,at=?3", params![open, id, now()])?; tx.commit()?; a.log("info", "login", (&id, ""), "小程序来了新用户", ""); Ok(id)
}
/// 注销：账号、作品、图片、积分和聊天都删掉，不能恢复。只断开对应这个账号的微信号：在这部手机上临时登过的别的账号，注销时不能把人家自己的也弄丢
pub async fn leave(u: User, State(a): State<S>, Json(b): Json<Value>) -> R {
    if b["sure"] != true { return Err(bad("请先确认要注销。")) } if crate::staff::is_staff(&a, &u.id)? { return Err(bad("平台用户的账号不能在这里注销，请先让管理员改成普通用户。")) } let n = wipe(&a, &u.id).await.map_err(|e| { let t = st(&e.1, "error"); if t.contains("正在生成") { bad("还有片子正在拍，等拍完再注销。") } else if t.contains("没付完") { bad("网页上还有一件事没有办完，过一刻钟再注销。") } else { e } })?; a.db().execute("DELETE FROM wx WHERE user=?", [&u.id])?; a.log("info", "login", (&u.id, &u.name), "注销账号", format!("连同 {n} 部影片")); Ok(Json(json!({"ok": true})))
}

// ---------------------------------------------------------------- Agent
/// 网页的助手，换成只管一条短片的那一套说法和本事；聊天是同一份。管理员在手机上也只当普通成员
pub async fn agent(u: User, State(a): State<S>, h: HeaderMap) -> R { let mut v = engine::mate(User { admin: false, ..u.clone() }, State(a.clone())).await?.0; for c in v["chats"].as_array_mut().into_iter().flatten() { if c["title"] == "这里有一些文件。" { c["title"] = json!("一张图片") } } dress(&a, &u, &mut v); heard(&a, &u, &h, &mut v).await; Ok(Json(v)) }
pub async fn agent_do(u: User, State(a): State<S>, P(what): P<String>, h: HeaderMap, Json(b): Json<Value>) -> R {
    if what == "carry" { return carry(&a, &u, &h, &b).await } let mut b = if b.is_object() { b } else { json!({}) };
    if what == "send" { if !st(&b, "text").is_empty() { words_ok(&a, &u, &h, st(&b, "text")).await? } if wx(&a).is_some() { for f in b["files"].as_array().into_iter().flatten().filter_map(Value::as_str) { passed_mate(&a, &u, &h, &mate_id(&u, f)).await? } } } b["mini"] = json!(true); let mut v = engine::mate_do(User { admin: false, ..u.clone() }, State(a.clone()), P(what), Json(b)).await?.0; dress(&a, &u, &mut v); heard(&a, &u, &h, &mut v).await; Ok(Json(v))
}
/// 给 Agent 的图叫什么编号：谁的、哪一个文件夹
fn mate_id(u: &User, file: &str) -> String { format!("mate-{}-{}", u.id, file.split('/').next().unwrap_or("")) }
/// 发出去之前再看一眼：没查过的现在送去查
async fn passed_mate(a: &S, u: &User, h: &HeaderMap, id: &str) -> R<()> { if mate_pic(a, &id[5..]).is_some() && a.db().query_row("SELECT 1 FROM wxpic WHERE asset=?", [id], |_| Ok(())).optional()?.is_none() { look_at(a, u, h, id).await? } passed(a, id) }
/// 创作页上放好的图直接交给 Agent：是他自己的、查过了的，抄一份过去，不用从手机上再传一遍。name 是它的用处（商品、人物 1、环境），Agent 照名字认
async fn carry(a: &S, u: &User, h: &HeaderMap, b: &Value) -> R {
    let id = st(b, "id"); if id.is_empty() || id.starts_with("lib:") { return Err(gone()) } may_use(a, u, h, id).await?; let f = media::file_of(a, id).ok_or_else(gone)?; let ext = f.extension().and_then(|e| e.to_str()).unwrap_or("jpg").to_string(); let n: String = st(b, "name").chars().take(12).collect();
    let mut v = engine::mate_file(u.clone(), State(a.clone()), Query(HashMap::from([("name".to_string(), format!("{}.{ext}", if n.trim_matches('.').is_empty() { "图片" } else { &n }))])), Body::from(tokio::fs::read(&f).await?)).await?.0; let to = mate_id(u, st(&v, "file")); a.db().execute("INSERT OR REPLACE INTO wxpic VALUES(?,'','ok',?)", params![to, now()])?; v["id"] = json!(to); v["state"] = json!("ok"); Ok(Json(v))
}
/// 给 Agent 的图：只收图片，大小、张数和创作页放的图一样管着，也一样先交给微信检查，过了才发得出去
pub async fn agent_file(u: User, s: State<S>, h: HeaderMap, body: Bytes) -> R {
    many(&u)?; let (name, b) = form(&h, &body).remove("file").filter(|x| !x.1.is_empty()).ok_or_else(|| bad("没有收到图片，再选一次。"))?; let kind = media::sane(&b).map_err(bad)?; if !["jpeg", "png", "webp"].contains(&kind) { return Err(bad("动图用不了，换一张照片试试。")) }
    let stem = name.rsplit_once('.').map_or(name.as_str(), |x| x.0); let mut v = engine::mate_file(u.clone(), s.clone(), Query(HashMap::from([("name".to_string(), format!("{}.{}", if stem.trim_matches('.').is_empty() { "图片" } else { stem }, if kind == "jpeg" { "jpg" } else { kind }))])), Body::from(b)).await?.0;
    let id = mate_id(&u, st(&v, "file")); if let Err(e) = look_at(&s, &u, &h, &id).await { if let Some(d) = mate_pic(&s, &id[5..]).and_then(|f| f.parent().map(|d| d.to_path_buf())) { let _ = std::fs::remove_dir_all(d); } return Err(e) } v["state"] = json!(checked(&s, &id)?); v["id"] = json!(id); Ok(Json(v))
}
/// Agent 说的话也是 AI 生成的，给人看之前一样先过检查（微信的规矩）。查过的记在库里，不重复查；没查过的一起查。没查成的先不显示，checking 让页面过一会儿再来问
async fn heard(a: &S, u: &User, h: &HeaderMap, v: &mut Value) {
    if wx(a).is_none() { return } let said = |x: &Value| if x["kind"] == "agent" { st(x, "text").to_string() } else if x["kind"] == "choice" { [st(x, "question").to_string()].into_iter().chain(x["options"].as_array().into_iter().flatten().map(|o| format!("{} {}", st(o, "label"), st(o, "note")))).collect::<Vec<_>>().join("\n") } else { String::new() };
    let had = |k: &str| a.db().query_row("SELECT ok FROM wxsaid WHERE hash=?", [k], |r| r.get::<_, bool>(0)).optional().ok().flatten(); let inner = v["chat"]["entries"].is_array(); let mut late = false;
    { let l = if inner { v.get_mut("chat").and_then(|c| c.get_mut("entries")) } else { v.get_mut("entries") }; let Some(l) = l.and_then(Value::as_array_mut) else { return }; // 删对话那一步答的只是一个 true
        let all: Vec<(usize, String, String)> = l.iter().enumerate().map(|(i, x)| (i, said(x))).filter(|x| !x.1.trim().is_empty()).map(|(i, t)| { let k = hash(&t); (i, t, k) }).collect();
        let new = futures_util::future::join_all(all.iter().filter(|x| had(&x.2).is_none()).map(async |(_, t, k)| (k.clone(), match words_ok(a, u, h, t).await { Ok(()) => Some(true), Err(e) if e.1["code"] == "words" => Some(false), Err(_) => None }))).await;
        for (k, ok) in &new { if let Some(ok) = ok { let _ = a.db().execute("INSERT OR REPLACE INTO wxsaid VALUES(?,?,?)", params![k, ok, now()]); } }
        for (i, _, k) in all { let ok = had(&k); if ok == Some(true) { continue } late |= ok.is_none(); l[i] = json!({"kind": "agent", "text": if ok.is_none() { "正在检查这段回答，过几秒再看。" } else { "这段回答没有通过内容检查，不显示。换个说法再问一次。" }}) } }
    if late { v["checking"] = json!(true) }
}
/// 助手交出来的东西：片子的地址换成带签名的，在拍的换成是哪一部片子的哪一次；网页才打得开的去掉
fn dress(a: &S, u: &User, v: &mut Value) {
    match v { Value::Array(l) => l.iter_mut().for_each(|x| dress(a, u, x)),
        // 他带的图：给一个看得到的地址；只发了图没写字的，不替他说话
        Value::Object(o) if o.get("kind").is_some_and(|k| k == "you") && o.get("files").is_some_and(Value::is_array) => { if o["text"] == "这里有一些文件。" { o.insert("text".into(), json!("")); } for f in o.get_mut("files").and_then(Value::as_array_mut).into_iter().flatten() { let id = st(f, "at").split('/').next().map(|d| format!("mate-{}-{d}", u.id)).filter(|x| mate_pic(a, &x[5..]).is_some()); if let Some(o) = f.as_object_mut() { o.remove("at"); if let Some(id) = id { o.insert("pic".into(), json!(url(a, &id, 0))); } } } }
        Value::Object(o) if o.get("kind").is_some_and(|k| k == "made") => {
        let l: Vec<Value> = o.get("files").and_then(Value::as_array).into_iter().flatten().filter_map(|f| { let (p, name) = (st(f, "url"), &f["name"]);
            if let Some(id) = p.strip_prefix("/api/assets/") { let own = a.db().query_row("SELECT kind,project FROM assets WHERE id=? AND owner=?", [id, &u.id], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))).optional().ok().flatten()?; return Some(json!({"kind": if own.0 == "clip" { "video" } else { "picture" }, "name": name, "film": own.1, "url": url(a, id, if own.0 == "clip" { 0 } else { 1280 }), "pic": url(a, id, 640)})) }
            let id = p.strip_prefix("/api/jobs/")?; let film: String = a.db().query_row("SELECT project FROM jobs WHERE id=? AND user=?", [id, &u.id], |r| r.get(0)).optional().ok().flatten()?; Some(json!({"kind": "job", "name": name, "film": film, "job": id})) }).collect(); o.insert("files".into(), json!(l)); }
        Value::Object(o) => o.values_mut().for_each(|x| dress(a, u, x)), _ => {} }
}

// ---------------------------------------------------------------- 设置（管理员）
/// 国内备过案的文本模型都叫什么。Agent 用的是网站设置里的那一个，拍之前改写提示词用的优先挑这些；不在这些里面的，设置里提醒：提交微信审核前得换
const TALK: [&str; 12] = ["qwen", "tongyi", "deepseek", "doubao", "hunyuan", "hy4", "glm", "ernie", "kimi", "moonshot", "minimax", "seed-"];
pub fn home_made(id: &str) -> bool { let i = id.to_lowercase(); TALK.iter().any(|k| i.contains(k)) }
/// 最近 30 天的意见和投诉：一共几条，最近的五条。写得长的分几条记，只数头一条
fn heard_from(a: &App) -> Value {
    let db = a.db(); let on = "at>?1 AND (act='小程序：意见和投诉' OR act LIKE '小程序：意见和投诉（1/%')"; let from = now() - 30 * DAY; let n: i64 = db.query_row(&format!("SELECT count(*) FROM logs WHERE {on}"), [from], |r| r.get(0)).unwrap_or(0);
    let l: Vec<Value> = db.prepare(&format!("SELECT at,name,detail FROM logs WHERE {on} ORDER BY at DESC LIMIT 5")).and_then(|mut q| q.query_map([from], |r| Ok(json!({"at": r.get::<_, i64>(0)?, "who": r.get::<_, String>(1)?, "text": r.get::<_, String>(2)?})))?.collect()).unwrap_or_default(); json!({"n": n, "last": l})
}
async fn show(a: &App) -> Value {
    let mut d = Doc::blank(); d.level = "entry".into(); d.duration_ms = 10_000; d.aspect = "9:16".into(); let all = films_for(a).await; let cost = pick(&all, &d, "").ok().map(|(m, l)| { let t = tier_in(&l, "", i64::MAX); json!({"name": m.name, "tier": tier_name(&t), "points": l.iter().find(|x| x.0 == t).map(|x| x.1)}) });
    let c = a.kv("mini"); let films: Vec<Value> = relay::videos(a).await.into_iter().filter(|m| m.mode != "stills").map(|m| json!({"id": m.id, "name": m.name, "on": all.iter().any(|x| x.id == m.id), "known": filed(&m.id)})).collect();
    let (l, r) = relay::shelf(a).await; let one = |id: String| if id.is_empty() { Value::Null } else { json!({"name": l.iter().find(|m| m["id"] == id.as_str()).and_then(|m| m["name"].as_str()).unwrap_or(&id), "known": home_made(&id)}) }; let (talk, polish) = (one(st(&r, "text").to_string()), one(relay::polisher_filed(&r, &l).unwrap_or_default()));
    json!({"app": st(&c, "app"), "has_secret": !st(&c, "secret").is_empty(), "token": st(&c, "token"), "owner": st(&c, "owner"), "code": st(&c, "code"), "contact": st(&c, "contact"), "filing": st(&c, "filing"), "gift": c["gift"].as_i64().unwrap_or(0), "on": wx(a).is_some(), "cost": cost, "heard": heard_from(a), "push": relay::public(a).map(|b| format!("{b}/api/mini/push")), "models": films, "talk": talk, "polish": polish})
}
pub async fn settings(Admin(_): Admin, State(a): State<S>) -> R { Ok(Json(show(&a).await)) }
/// 填了 AppID 和 AppSecret 的，当场向微信要一次口令，错了马上说
pub async fn set(Admin(u): Admin, State(a): State<S>, Json(b): Json<Value>) -> R {
    let mut c = a.kv("mini"); if !c.is_object() { c = json!({}) } for (k, max) in [("app", 40), ("token", 64), ("owner", 60), ("code", 18), ("contact", 120), ("filing", 1000)] { if let Some(x) = b[k].as_str() { c[k] = json!(x.trim().chars().take(max).collect::<String>()) } }
    if let Some(n) = b["gift"].as_i64() { if !(0..=10_000).contains(&n) { return Err(bad("试用积分填 0 到 10000。")) } c["gift"] = json!(n) } if b["app"] == "" { c["secret"] = json!("") } else if let Some(s) = b["secret"].as_str().map(str::trim).filter(|s| !s.is_empty()) { c["secret"] = json!(a.seal(s)) }
    if let Some(l) = b["models"].as_array() { c["models"] = json!(l.iter().filter_map(Value::as_str).take(60).collect::<Vec<_>>()) }
    if b["code"].is_string() && !st(&c, "code").is_empty() && !(st(&c, "code").len() == 18 && st(&c, "code").bytes().all(|x| x.is_ascii_alphanumeric())) { return Err(bad("统一社会信用代码是 18 位数字和字母，照营业执照上的抄。没有保存。")) }
    if b["token"].is_string() && !st(&c, "token").is_empty() && !((3..=32).contains(&st(&c, "token").len()) && st(&c, "token").bytes().all(|x| x.is_ascii_alphanumeric())) { return Err(bad("消息推送的 Token 是 3 到 32 位字母和数字，和公众平台里填的一样。没有保存。")) }
    if (b["app"].is_string() || b["secret"].is_string()) && !st(&c, "app").is_empty() && let Some(secret) = a.unseal(st(&c, "secret")).filter(|s| !s.is_empty()) { let w = Wx { app: st(&c, "app").into(), secret, base: c["api"].as_str().unwrap_or("https://api.weixin.qq.com").into() }; w.token(&a, false).await.map_err(|e| bad(format!("{e}。AppID、AppSecret 对一遍；公众平台开了 IP 白名单的，把这台服务器的地址加进去。没有保存。")))?; }
    a.set_kv("mini", &c)?; a.did(&u, "admin", "修改小程序设置", ""); Ok(Json(show(&a).await))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::app::tests::{app, has, relay, until};
    use std::path::PathBuf;
    use std::sync::Arc;

    fn who_is(a: &App, id: &str) -> User { user_of(a, id).unwrap() }
    fn heads() -> HeaderMap { let mut h = HeaderMap::new(); h.insert("x-yy", "1".parse().unwrap()); h }
    fn code(e: &E) -> (u16, &str) { (e.0.as_u16(), e.1["code"].as_str().unwrap_or("")) }
    fn said(e: &E) -> String { e.1["error"].as_str().unwrap_or("").to_string() }
    /// 拍片的假目录：第一个没在国内备过案，不能给小程序用；第二个可以
    fn list() -> Value { json!([{"id": "veo-9", "name": "Veo", "modality": "video", "params_schema": {"duration": ["4s", "60s"], "modes": ["t2v", "i2v", "keyframe"], "resolution": ["480p"]}, "managed_pricing": {"base_points": 1}}, {"id": "happywan", "name": "HappyWan", "modality": "video", "params_schema": {"duration": ["4s", "45s"], "modes": ["t2v", "i2v", "keyframe", "omni_ref"], "resolution": ["480p", "720p"], "ref_limits": {"image": 9}}, "managed_config": {"videoBillingMode": "per_request", "pricePerRequestByResolution": {"480p": 8, "720p": 17}}}]) }
    fn idea() -> Value { json!({"kind": "film", "style": "cel", "text": "一只红狐狸站在雪山湖边，抖掉身上的雪。", "words": ["emotion.ease.1"], "talk": {"on": false, "text": ""}, "secs": 10, "aspect": "9:16", "tier": "480p", "goods": "", "people": [], "place": ""}) }
    fn with(mut v: Value, more: Value) -> Value { for (k, x) in more.as_object().unwrap() { v[k] = x.clone() } v }
    async fn quote_of(a: &S, u: &str, b: Value) -> R<Value> { price(who_is(a, u), State(a.clone()), heads(), Json(b)).await.map(|x| x.0) }
    /// 假的微信：记下来过哪些请求，说话里有“坏”的不给过
    type Seen = Arc<Mutex<Vec<(String, Value)>>>;
    async fn wechat(a: &App) -> Seen {
        let seen: Seen = Default::default(); let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap(); let at = l.local_addr().unwrap(); let s = seen.clone();
        let r = axum::Router::new().fallback(async move |r: Request| {
            let path = r.uri().path().to_string(); let q = r.uri().query().unwrap_or("").to_string(); let b: Value = serde_json::from_slice(&axum::body::to_bytes(r.into_body(), 1 << 20).await.unwrap()).unwrap_or(json!({"q": q})); s.lock().unwrap().push((path.clone(), b.clone()));
            Json(match path.as_str() { "/sns/jscode2session" => match q.split('&').find_map(|x| x.strip_prefix("js_code=")).unwrap_or("") { "old" => json!({"errcode": 40029, "errmsg": "invalid code"}), c => json!({"openid": format!("open-{c}"), "session_key": "k"}) }, "/cgi-bin/stable_token" => if b["secret"] == "wrong" { json!({"errcode": 40125, "errmsg": "invalid appsecret"}) } else { json!({"access_token": if b["force_refresh"] == true { "fresh" } else { "stale" }, "expires_in": 7200}) },
                _ if q.contains("stale") => json!({"errcode": 40001, "errmsg": "invalid credential"}), "/wxa/msg_sec_check" => json!({"errcode": 0, "result": {"suggest": if b["content"].as_str().unwrap().contains('坏') { "risky" } else { "pass" }, "label": 100}, "trace_id": "t"}), "/wxa/media_check_async" => json!({"errcode": 0, "trace_id": format!("trace-{}", b["media_url"].as_str().unwrap().split("/m/").nth(1).unwrap().split('/').next().unwrap())}), _ => json!({"errcode": 48001}) })
        }); tokio::spawn(axum::serve(l, r).into_future()); a.set_kv("mini", &json!({"app": "wx1", "secret": a.seal("right"), "token": "tk", "gift": 30, "api": format!("http://{at}")})).unwrap(); seen
    }
    use std::future::IntoFuture;
    async fn me_of(a: &S, u: &str) -> (i64, i64) { let v = super::me(who_is(a, u), State(a.clone())).await.unwrap().0; (v["films"].as_i64().unwrap(), v["others"].as_i64().unwrap()) }
    fn tidy(d: PathBuf) { let _ = std::fs::remove_dir_all(d); }

    /// 首页不用登录就能看：五种视频、九种风格、五组提示词、图库，和网页新手版是同一份；每张“做同款”填的都选得到，图都是真有的
    #[tokio::test] async fn the_front_page_needs_no_login() {
        let (a, d) = app(); let v = boot(State(a.clone()), HeaderMap::new()).await.unwrap().0; let l = |k: &str| v[k].as_array().unwrap(); assert!(v["user"].is_null() && v["wx"] == false); assert_eq!(l("kinds").iter().map(|x| (x["name"].as_str().unwrap(), x["most"].as_i64().unwrap())).collect::<Vec<_>>(), [("电影片段", 3), ("带货短片", 2), ("探店视频", 3), ("口播视频", 1), ("打斗片段", 3)]);
        let styles: Vec<&Value> = l("styles").iter().flat_map(|g| g["list"].as_array().unwrap()).collect(); let words: Vec<&Value> = l("words").iter().flat_map(|g| g["list"].as_array().unwrap()).collect(); let (faces, places, cards) = (l("faces"), l("places"), l("cards")); assert_eq!((styles.len(), words.len(), faces.len(), places.len(), cards.len()), (9, 60, 10, 15, 22));
        let web = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../web"); for x in l("kinds").iter().chain(styles.iter().copied()).chain(words.iter().copied()).chain(cards).map(|x| &x["pic"]).chain(faces.iter().chain(places).map(|x| &x["url"])) { let p = x.as_str().unwrap().split('?').next().unwrap(); assert!(p.starts_with("/img/mini/") && web.join(&p[1..]).is_file(), "没有 {p}"); }
        for x in cards { let k = l("kinds").iter().find(|k| k["id"] == x["kind"]).unwrap(); let has = |l: &[Value], id: &Value| l.iter().any(|y| &y["id"] == id); assert!(styles.iter().any(|s| s["id"] == x["style"]) && SECS.contains(&x["secs"].as_i64().unwrap()) && x["tone"].is_string() && (x["place"] == "" || has(places, &x["place"])), "{x}");
            for w in x["words"].as_array().unwrap() { assert!(k["words"].as_array().unwrap().iter().any(|g| g == lexicon::easy_group(w.as_str().unwrap())), "{} {w}", x["id"]) } let p = x["people"].as_array().unwrap(); assert!(p.len() as i64 <= k["most"].as_i64().unwrap() && p.iter().all(|p| faces.iter().any(|f| f["id"] == p["id"] && f["name"] == p["name"])), "{x}");
            // 填好就能拍：不缺东西，台词念得完
            let d = read(&with(x.clone(), json!({"talk": {"on": x["talk"] != "", "text": x["talk"]}})), None); assert!(x["secs"].as_i64().unwrap() <= 10 && sound(&d, None).is_ok() && plan::check(&d).is_empty(), "{} {:?}", x["id"], plan::check(&d).iter().map(|i| &i.title).collect::<Vec<_>>()); }
        for k in l("kinds") { assert!(cards.iter().filter(|c| c["kind"] == k["id"]).count() >= 3, "{k}") } assert_eq!(v["aspects"], json!([{"id": "16:9", "name": "横屏"}, {"id": "9:16", "name": "竖屏"}, {"id": "1:1", "name": "方形"}])); tidy(d);
    }
    /// 微信登录：头一次来建账号、送一次试用积分；再来还是他；注销以后再来是新账号，不重送。编号过了期请他再点一次。登录凭证放在自己的请求头里
    #[tokio::test] async fn a_wechat_user_comes_goes_and_returns() {
        let (a, d) = app(); let _seen = wechat(&a).await; let go = async |b: Value| login(State(a.clone()), heads(), Json(b)).await.map(|x| x.0); let me = |v: &Value| { let mut h = heads(); h.insert("x-yy-token", v["token"].as_str().unwrap().parse().unwrap()); caller(&a, &h) };
        assert_eq!(code(&login(State(a.clone()), HeaderMap::new(), Json(json!({"code": "ann"}))).await.unwrap_err()), (403, "csrf")); assert_eq!(code(&go(json!({"code": "old"})).await.unwrap_err()), (409, "code"));
        // 测试里开户另送 1000
        let x = go(json!({"code": "ann"})).await.unwrap(); let u = me(&x).unwrap(); assert!(x["user"]["points"] == 1030 && u.name.starts_with("微信用户 ") && !u.admin, "{x}"); let y = go(json!({"code": "ann"})).await.unwrap(); assert_eq!((me(&y).unwrap().id, me(&y).unwrap().points), (u.id.clone(), 1030)); assert_ne!(me(&go(json!({"code": "bob"})).await.unwrap()).unwrap().id, u.id);
        assert!(leave(u.clone(), State(a.clone()), Json(json!({}))).await.is_err()); let _ = leave(u.clone(), State(a.clone()), Json(json!({"sure": true}))).await.unwrap(); assert!(me(&x).is_none() && me(&y).is_none() && user_of(&a, &u.id).is_none());
        let z = go(json!({"code": "ann"})).await.unwrap(); assert!(z["user"]["points"] == 1000 && me(&z).unwrap().id != u.id, "{z}");
        // 连点几下登录：同一时刻来四次，也只建一个账号、只送一次
        let l: Vec<String> = std::thread::scope(|s| (0..4).map(|_| s.spawn(|| newcomer(&a, "open-cat", &mut 0).unwrap())).collect::<Vec<_>>().into_iter().map(|t| t.join().unwrap()).collect()); assert!(l.iter().all(|x| x == &l[0]) && user_of(&a, &l[0]).unwrap().points == 1030, "{l:?}");
        // 管理员不能从手机上把自己注销掉
        let boss = create_user(&a, "boss", "12345678", true, false).unwrap(); assert!(said(&leave(who_is(&a, &boss), State(a.clone()), Json(json!({"sure": true}))).await.unwrap_err()).contains("管理员")); tidy(d);
    }
    /// 积分明细里没有模型名、管理员的账号名，也没有网页上充值的字样
    #[tokio::test] async fn the_points_say_what_a_phone_may_say() {
        for (why, key, n, want) in [("向日葵小路 · HappyWan", "job_1", -8, "向日葵小路"), ("红 · 白 · Kling 4.5", "job_2", -8, "红 · 白"), ("未成片退回", "refund-seg_1", 8, "没有拍成，退回来了"), ("没做成退回：向日葵小路 · HappyWan", "refund-seg_2", 8, "没有拍成，退回来了：向日葵小路"), ("取消退回：红 · 白 · Kling 4.5", "refund-seg_3", 8, "取消了，退回来了：红 · 白"), ("管理员 boss 调整", "grant-1", 60, "管理员加的"), ("管理员 boss 调整", "grant-1", -6, "管理员扣的"), ("管理员 boss 调整：试用", "grant-2", 60, "管理员加的：试用"), ("管理员 boss 调整：线下付款 100 元", "grant-3", 1000, "管理员加的"), ("微信充值 50 元", "pay-1", 500, "积分到账"), ("新用户试用", "gift-1", 20, "新用户试用")] { assert_eq!(entry(why, key, n), want, "{why}") }
        let (a, d) = app(); let u = create_user(&a, "小林", "12345678", false, false).unwrap(); a.db().execute("INSERT INTO ledger(user,delta,reason,ref,at) VALUES(?,500,'微信充值 50 元','pay-9',?)", params![u, now()]).unwrap(); let v = points(who_is(&a, &u), State(a.clone()), Query(HashMap::new())).await.unwrap().0; assert!(v["items"][0]["reason"] == "积分到账" && v["got"].as_i64().unwrap() >= 500, "{v}"); tidy(d);
    }
    /// 用网页的账号登录：没接微信的站只能这样。登一次只管这一次，不把手机上的微信记到这个账号上；注销它，也不会弄丢这部手机主人自己的账号
    #[tokio::test] async fn a_web_account_can_be_used_too() {
        let (a, d) = app(); let id = create_user(&a, "小林", "12345678", false, false).unwrap(); let go = async |b: Value| login(State(a.clone()), heads(), Json(b)).await.map(|x| x.0); let pass_of = |v: &Value| v["token"].as_str().unwrap().to_string(); let head = |t: &str| { let mut h = heads(); h.insert("x-yy-token", t.parse().unwrap()); h }; let me = |v: &Value| caller(&a, &head(&pass_of(v))).map(|u| u.id);
        assert!(said(&go(json!({"code": "ann"})).await.unwrap_err()).contains("请用账号登录")); assert_eq!(me(&go(json!({"name": "小林", "password": "12345678"})).await.unwrap()), Some(id.clone())); assert_eq!(code(&go(json!({"name": "小林", "password": "不对的密码"})).await.unwrap_err()), (401, "login"));
        let _seen = wechat(&a).await; let lin = json!({"name": "小林", "password": "12345678", "code": "ann"}); let x = go(lin.clone()).await.unwrap(); assert_eq!(me(&x), Some(id.clone())); assert_eq!(code(&go(json!({"name": "小林", "password": "12345678", "code": "old"})).await.unwrap_err()), (409, "code"));
        // 借 ann 的手机登过一次：ann 自己点微信登录，进的是 ann 自己的新账号
        let ann = me(&go(json!({"code": "ann"})).await.unwrap()).unwrap(); assert_ne!(ann, id); let lin: String = a.db().query_row("SELECT id FROM users WHERE name='小林'", [], |r| r.get(0)).unwrap(); crate::app::set_password(&a, &lin, "87654321", true).unwrap(); assert_eq!(me(&x), None);
        // bob 自己有账号，临时用小林的登一次再注销小林：bob 的还在
        let bob = me(&go(json!({"code": "bob"})).await.unwrap()); let y = go(json!({"name": "小林", "password": "87654321", "code": "bob"})).await.unwrap(); assert_eq!(me(&y), Some(id.clone())); assert_eq!(me(&go(json!({"code": "bob"})).await.unwrap()), bob); let _ = leave(who_is(&a, &id), State(a.clone()), Json(json!({"sure": true}))).await.unwrap(); assert_eq!((me(&y), me(&go(json!({"code": "bob"})).await.unwrap())), (None, bob.clone()));
        // 手机上的凭证当 cookie 不认，网页上的放在请求头里也不认；手机上的只能用小程序那一组接口，管理员的也一样
        let boss = create_user(&a, "boss", "12345678", true, false).unwrap(); let p = pass_of(&go(json!({"name": "boss", "password": "12345678", "code": "cat"})).await.unwrap()); let w = pass(&a, &boss).unwrap(); let jar = |t: &str| { let mut h = heads(); h.insert("cookie", format!("yy_session={t}").parse().unwrap()); h }; assert!(caller(&a, &head(&p)).is_some() && who(&a, &jar(&w)).is_some() && caller(&a, &jar(&w)).is_some()); assert!(caller(&a, &head(&w)).is_none() && who(&a, &jar(&p)).is_none() && who(&a, &head(&p)).is_none());
        use axum::extract::FromRequestParts; let ask = async |path: &str| { let mut r = Request::builder().method("POST").uri(path).header("x-yy", "1").header("x-yy-token", &p).body(()).unwrap().into_parts().0; User::from_request_parts(&mut r, &a).await.map(|u| u.id).map_err(|e| e.0.as_u16()) }; for x in ["/mini/price", "/api/mini/price"] { assert_eq!(ask(x).await, Ok(boss.clone())) } for x in ["/projects", "/admin/mini", "/api/jobs", "/minimum", "/users/x/points"] { assert_eq!(ask(x).await, Err(401), "{x}") }
        // 停用的进不来；没有密码的账号，什么密码都不对
        a.db().execute("UPDATE users SET off=1 WHERE id=?", [bob.as_ref().unwrap()]).unwrap(); assert_eq!(code(&go(json!({"code": "bob"})).await.unwrap_err()), (403, "off")); let n = who_is(&a, &ann).name; for w in ["!", "", "12345678"] { assert!(go(json!({"name": n, "password": w, "code": "x"})).await.is_err()) } tidy(d);
    }
    /// 一个账号登在两部手机上：查内容时说的是正在用的那一部，后登录的那部好久没打开也不碍事。助手替人办事时，用刚刚在用的那一部
    #[tokio::test] async fn the_phone_that_asks_is_the_one_checked() {
        let (a, d) = app(); let id = create_user(&a, "小林", "12345678", false, false).unwrap(); let _seen = wechat(&a).await; let u = who_is(&a, &id); let mut l = vec![]; for c in ["one", "two"] { let v = login(State(a.clone()), heads(), Json(json!({"name": "小林", "password": "12345678", "code": c}))).await.unwrap().0; let mut h = heads(); h.insert("x-yy-token", v["token"].as_str().unwrap().parse().unwrap()); l.push(h); tokio::time::sleep(Duration::from_millis(3)).await }
        assert_eq!((openid_of(&a, &u, &heads()).unwrap(), openid_of(&a, &u, &l[0]).unwrap()), ("open-two".into(), "open-one".into())); assert_eq!(openid_of(&a, &u, &heads()).unwrap(), "open-one"); assert_eq!(openid_of(&a, &u, &l[1]).unwrap(), "open-two"); let mut bad = heads(); bad.insert("x-yy-token", "nope".parse().unwrap()); assert_eq!(code(&openid_of(&a, &u, &bad).unwrap_err()), (401, "login")); tidy(d);
    }
    /// 选好、写好到成片：没登录看到的价钱就是报价单上的价钱；点头两次只扣一次；拍好了先写上“AI生成”再给看；网页上也看得到这部片子
    #[tokio::test] async fn a_filled_page_becomes_a_film() {
        let (a, d) = app(); let clip = d.join("clip.mp4"); let real = has("ffmpeg") && has("ffprobe"); if real { media::ffmpeg(["-f", "lavfi", "-i", "color=c=navy:s=360x640:d=5", "-f", "lavfi", "-i", "sine=d=5", "-pix_fmt", "yuv420p", &clip.to_string_lossy()].map(String::from).into(), 30).await.unwrap(); }
        let got = relay(&a, list(), |_, _| (202, json!({"id": "t1", "status": "processing"}))).await; let u = create_user(&a, "小林", "12345678", false, false).unwrap(); let me = || who_is(&a, &u);
        let c = cost(State(a.clone()), heads(), Json(json!({"secs": 10, "aspect": "9:16"}))).await.unwrap().0; assert_eq!(c, json!({"note": null, "low": false, "have": null, "gift": 0, "model": "happywan", "tier": "720p", "tier_name": "高清", "points": 17, "why": "", "long": null, "models": [{"id": "happywan", "name": "HappyWan", "logo": "/img/mini/b/happywan.webp?v=1", "max": 45, "points": 17, "tier_name": "高清", "low": false, "flat": true, "why": "", "front": true}]}));
        for (b, why) in [(json!({"kind": ""}), "先选做什么视频"), (json!({"style": ""}), "还没有选风格"), (json!({"style": "lowpoly"}), "没有这种风格"), (json!({"text": " "}), "还没有写故事"), (json!({"talk": {"on": true, "text": " \n"}}), "还没有写台词"), (json!({"secs": 7}), "时长"), (json!({"aspect": "4:3"}), "比例"), (json!({"place": "ast_other"}), "找不到"), (json!({"people": [{"id": "lib:none"}]}), "找不到"), (json!({"film": "prj_x"}), "找不到")] { let e = quote_of(&a, &u, with(idea(), b)).await.unwrap_err(); assert!(said(&e).contains(why), "{why}: {}", said(&e)) }
        let q = quote_of(&a, &u, idea()).await.unwrap(); assert_eq!((&q["points"], &q["balance"], &q["secs"], &q["tier_name"], &q["style_name"], &q["kind_name"], &q["title"], &q["model_name"]), (&json!(8), &json!(1000), &json!(10), &json!("标清"), &json!("赛璐璐"), &json!("电影片段"), &json!("一只红狐狸站在雪山湖边"), &json!("HappyWan"))); let film_id = q["film"].as_str().unwrap().to_string();
        // 话改了，没起过名字的片子名字跟着改
        let q = quote_of(&a, &u, with(idea(), json!({"film": film_id, "text": "一只白鹿在红色的树林里抬起头"}))).await.unwrap(); assert_eq!((&q["film"], &q["title"]), (&json!(film_id), &json!("一只白鹿在红色的树林里抬起头")));
        // 改一改再报价，还是那一部；没拍过的不列在作品里
        let q = quote_of(&a, &u, with(idea(), json!({"film": film_id, "tier": "720p", "style": "toyfig", "title": "狐狸"}))).await.unwrap(); assert_eq!((&q["film"], &q["points"], &q["title"]), (&json!(film_id), &json!(17), &json!("狐狸"))); let q2 = quote_of(&a, &u, with(idea(), json!({"film": film_id}))).await.unwrap(); assert_eq!(q2["title"], "狐狸"); /* 故事没动，片名不动；故事换了，海报上那个片名不跟着走 */ let q2 = quote_of(&a, &u, with(idea(), json!({"film": film_id, "text": "换了一句话，片名重新取"}))).await.unwrap(); assert_eq!((&q2["film"], &q2["title"]), (&json!(film_id), &json!("换了一句话"))); let q = quote_of(&a, &u, with(idea(), json!({"film": film_id, "tier": "720p", "style": "toyfig"}))).await.unwrap(); let doc = a.project(&me(), &film_id).unwrap().doc; assert_eq!((doc.model.as_str(), doc.medium.as_str(), doc.resolution.as_str(), doc.level.as_str(), doc.shots[0].end_ms, &doc.words), ("happywan", "3d", "720p", "entry", 10_000, &vec!["emotion.ease.1".to_string()])); let l = films(me(), State(a.clone()), Query(HashMap::new())).await.unwrap().0; assert_eq!(l, json!({"list": [], "more": false}));
        let go = async || shoot(me(), State(a.clone()), Json(json!({"quote": q["quote"], "request": "request-1"}))).await.unwrap().0; let j = go().await; assert_eq!((go().await, me().points, &j["film"]), (j.clone(), 983, &json!(film_id))); assert_eq!(code(&shoot(me(), State(a.clone()), Json(json!({"quote": "quo_x", "request": "request-2"}))).await.unwrap_err()), (410, "quote_expired"));
        // 拍过的不去改它：换了话再看票，是另一条，没点头的哪儿都不列；原样再拍的还是这一条
        let was = a.project(&me(), &film_id).unwrap().doc; let same = with(idea(), json!({"film": film_id, "tier": "480p", "style": "toyfig", "title": "狐狸"})); let q3 = quote_of(&a, &u, with(same.clone(), json!({"text": "沙漠里的骆驼队走过沙丘", "title": ""}))).await.unwrap(); assert!(q3["film"] != film_id.as_str() && q3["title"] == "沙漠里的骆驼队走过沙丘"); assert_eq!(a.project(&me(), &film_id).unwrap().doc, was); assert_eq!(quote_of(&a, &u, same).await.unwrap()["film"], film_id.as_str());
        let web = || crate::api::projects(me(), State(a.clone()), Query(HashMap::new())); assert_eq!(web().await.unwrap().0.as_array().unwrap().len(), 1); assert_eq!(me_of(&a, &u).await, (1, 0)); let _ = new_project(&a.db(), &u, &crate::samples::make("lastboat").unwrap()).unwrap(); assert_eq!(me_of(&a, &u).await, (1, 1));
        // 积分不够：告诉他换成什么就够
        a.db().execute("UPDATE users SET points=10 WHERE id=?", [&u]).unwrap(); let q4 = quote_of(&a, &u, with(idea(), json!({"tier": "720p"}))).await.unwrap(); assert_eq!((&q4["points"], &q4["fit"]), (&json!(17), &json!({"secs": 10, "model": "happywan", "model_name": "HappyWan", "tier": "480p", "tier_name": "标清", "points": 8}))); a.db().execute("UPDATE users SET points=3 WHERE id=?", [&u]).unwrap(); assert!(quote_of(&a, &u, idea()).await.unwrap()["fit"].is_null()); a.db().execute("UPDATE users SET points=983 WHERE id=?", [&u]).unwrap(); assert!(quote_of(&a, &u, idea()).await.unwrap()["fit"].is_null());
        // 看完票积分被别处用掉了：说还差，不提充值
        let poor = create_user(&a, "没积分的", "12345678", false, false).unwrap(); let q9 = quote_of(&a, &poor, idea()).await.unwrap(); a.db().execute("UPDATE users SET points=3 WHERE id=?", [&poor]).unwrap(); let e = shoot(who_is(&a, &poor), State(a.clone()), Json(json!({"quote": q9["quote"], "request": "request-9"}))).await.unwrap_err(); assert!(code(&e) == (402, "points") && said(&e).contains("需要 8 积分，还有 3 积分") && !said(&e).contains("充值"), "{}", said(&e));
        let see = async || film(me(), State(a.clone()), P(film_id.clone()), Query(HashMap::new())).await.unwrap().0; let v = see().await; let sh = &v["take"]["sheet"]; assert_eq!((&v["take"]["state"], &v["take"]["points"], &v["take"]["tier_name"], &v["take"]["url"], &v["take"]["model_name"], &sh["text"], &sh["style_name"], &sh["kind"], &sh["word_names"]), (&json!("wait"), &json!(17), &json!("高清"), &json!(""), &json!("HappyWan"), &idea()["text"], &json!("潮玩公仔"), &json!("film"), &json!(["释然"]))); let l = films(me(), State(a.clone()), Query(HashMap::new())).await.unwrap().0; assert_eq!((&l["list"][0]["id"], &l["list"][0]["state"], &l["list"][0]["secs"]), (&json!(film_id), &json!("wait"), &json!(10)));
        // 别人看不到；网页的列表里有它
        let other = create_user(&a, "别人", "12345678", false, false).unwrap(); assert!(film(who_is(&a, &other), State(a.clone()), P(film_id.clone()), Query(HashMap::new())).await.is_err()); let l = web().await.unwrap().0; assert!(l.as_array().unwrap().iter().any(|x| x["id"] == film_id.as_str() && x["level"] == "entry")); drop(got);
        // 拍好了
        let done = |st: &str, e: &str, asset: &str| { a.db().execute("UPDATE segments SET status=?,error=?,asset=? WHERE job=?", params![st, e, asset, j["job"].as_str()]).unwrap(); };
        for (e, say, to) in [("模型服务：上游接口参数错误", "系统异常，请联系客服。", json!([])), ("没有通过：画面内容没有通过审核", "内容没有通过审核，改一改再试。", json!(["text"])), ("没有通过：这个模型暂时停用了。换一个模型再拍。", "这个模型暂时停用了。换一个模型再拍。", json!(["model"])), ("没有通过：这个模型现在带不了图。把图去掉，或者换一个模型。", "这个模型现在带不了图。把图去掉，或者换一个模型。", json!(["pic"])), /* 清晰度不让他挑：这一档拍不了的，说换一个模型 */ ("没有通过：这个模型现在拍不了 480p，只能拍 1080p。换一档清晰度再拍。", "这个模型这次拍不了，换一个模型再拍。", json!(["model"]))] { done("failed", e, ""); let t = see().await["take"].clone(); assert_eq!((&t["state"], &t["error"], &t["mend"]), (&json!("fail"), &json!(say), &to)) } assert_eq!(mend("内容没有通过审核，可能是图，也可能是故事。换一张图，或者改一改故事再试。"), ["pic", "text"]); done("cancelled", "已取消", ""); assert_eq!(see().await["take"]["state"], "stop"); done("done", "", ""); assert_eq!(see().await["take"]["state"], "gone");
        if real {
            std::fs::copy(&clip, d.join("assets/ast_c1.mp4")).unwrap(); media::add_asset(&a, &u, &film_id, "clip", "x", "mp4", 1, &json!({"ms": 5000}), "ast_c1").unwrap(); done("done", "", "ast_c1"); let l = films(me(), State(a.clone()), Query(HashMap::new())).await.unwrap().0; assert_eq!(l["list"][0]["state"], "done"); assert!(!media::marked_ready(&a, "ast_c1")); assert_eq!(see().await["take"]["state"], "finish"); until(30, || media::marked_ready(&a, "ast_c1")).await; let t = see().await["take"].clone(); assert_eq!(t["state"], "done");
            let out = std::process::Command::new("ffprobe").args(["-v", "error", "-show_entries", "format_tags:stream=codec_type", "-of", "json"]).arg(d.join("thumbs/ast_c1_ai.mp4")).output().unwrap(); let i: Value = serde_json::from_slice(&out.stdout).unwrap(); assert!(i["format"]["tags"]["AIGC"].as_str().unwrap().contains("\"ProduceID\":\"ast_c1\"") && i["streams"].as_array().unwrap().len() == 2, "{i}");
            // 开头右上角有字，三秒以后没有
            let corner = |at: &str| { let o = std::process::Command::new("ffmpeg").args(["-v", "error", "-ss", at, "-i"]).arg(d.join("thumbs/ast_c1_ai.mp4")).args(["-frames:v", "1", "-vf", "crop=iw/3:ih/16:iw*2/3:8,format=gray", "-f", "rawvideo", "-"]).output().unwrap().stdout; o.iter().filter(|x| **x > 200).count() }; assert!(corner("0.5") > 60 && corner("4") == 0, "{} {}", corner("0.5"), corner("4"));
            // 地址谁拿着都能放，改一个字就不行，过了期也不行
            let open = async |u: &str| { let l: Vec<&str> = u.split('?').next().unwrap().trim_start_matches("/m/").split('/').collect(); file(State(a.clone()), P((l[0].into(), l[1].parse().unwrap(), l[2].into())), Query(HashMap::new()), Request::builder().uri("/").body(Body::empty()).unwrap()).await }; let good = t["url"].as_str().unwrap(); let r = open(good).await.unwrap(); assert_eq!((r.status().as_u16(), r.headers()["content-type"].to_str().unwrap()), (200, "video/mp4"));
            assert!(open(&good.replace("ast_c1", "ast_c2")).await.is_err()); let till = now() - 1; assert!(open(&format!("/m/ast_c1/{till}/{}", sign(&a, "ast_c1", till))).await.is_err()); let l: Vec<&str> = good.split('/').collect(); assert!(open(&format!("/m/{}/{}/{}", l[2], l[3].parse::<i64>().unwrap() + DAY, l[4])).await.is_err());
        }
        // 说不准扣没扣的：他的积分已经退回来了，不说“别重做”
        done("failed", &relay::lost("模型服务没有回应。", "t1"), ""); let t = see().await["take"].clone(); assert!(t["unsure"] == true && t["error"] == "系统异常，请联系客服。", "{t}");
        // 写不上标识的：先放原片，记着待会儿再写，不能当成写好了的
        if real { std::fs::write(d.join("assets/ast_c9.mp4"), "x").unwrap(); media::add_asset(&a, &u, &film_id, "clip", "x", "mp4", 1, &json!({"ms": 5000}), "ast_c9").unwrap(); done("done", "", "ast_c9"); assert_eq!(see().await["take"]["state"], "finish"); until(30, || resting("ast_c9")).await; let t = see().await["take"].clone(); assert!(t["state"] == "done" && t["url"].as_str().unwrap().starts_with("/m/ast_c9/") && !media::marked_ready(&a, "ast_c9"), "{t}"); MISS.lock().unwrap().insert("ast_c9".into(), now() - 700_000); assert_eq!(see().await["take"]["state"], "finish") }
        // 删的时候还在拍：先不列；拍完了收拾的时候删干净，存底和放在外面的图也没有了
        let seg: String = a.db().query_row("SELECT id FROM segments WHERE job=?", [j["job"].as_str()], |r| r.get(0)).unwrap(); let pic = format!("{}.jpg", "ab".repeat(24)); std::fs::create_dir_all(d.join("refs")).unwrap(); std::fs::write(d.join("refs").join(&pic), "x").unwrap(); let sent = || a.db().query_row("SELECT count(*) FROM sent WHERE key=?", [&seg], |r| r.get::<_, i64>(0)).unwrap(); a.db().execute("INSERT OR REPLACE INTO sent(key,at,home,path,body) VALUES(?,1,'h','p',?)", params![seg, format!("{{\"image_url\":\"https://film.example.com/ref/{pic}\"}}")]).unwrap();
        done("running", "", ""); let list = async || films(me(), State(a.clone()), Query(HashMap::new())).await.unwrap().0["list"].clone(); let _ = drop_film(me(), State(a.clone()), P(film_id.clone()), Json(json!({}))).await.unwrap(); assert_eq!(list().await, json!([])); let left = || a.db().query_row("SELECT count(*) FROM projects WHERE id=?", [&film_id], |r| r.get::<_, i64>(0)).unwrap(); sweep(&a); assert_eq!((left(), sent()), (1, 1)); done("done", "", ""); sweep(&a); assert_eq!((left(), sent(), d.join("refs").join(&pic).exists()), (0, 0, false));
        // 没点头的草稿：七天以后清掉
        let n = || a.db().query_row("SELECT count(*) FROM wxdraft", [], |r| r.get::<_, i64>(0)).unwrap(); assert!(n() > 0); sweep(&a); assert!(n() > 0); a.db().execute_batch("UPDATE wxdraft SET at=1; UPDATE projects SET updated=1").unwrap(); sweep(&a); assert_eq!((n(), me_of(&a, &u).await), (0, (0, 1))); tidy(d);
    }
    /// 手机上的草稿和网页上的片子各是各的：看过价没拍的那条，网页“空白开始”接不到它，它也改不到网页上的；点头开拍以后绝不当草稿清掉
    #[tokio::test] async fn a_draft_on_the_phone_leaves_the_website_alone() {
        let (a, d) = app(); let _got = relay(&a, list(), |_, _| (202, json!({"id": "t1", "status": "processing"}))).await; let u = create_user(&a, "小林", "12345678", false, false).unwrap(); let me = || who_is(&a, &u); let old = || a.db().execute_batch("UPDATE wxdraft SET at=1; UPDATE projects SET updated=1").unwrap();
        let blank = async |again: &str| crate::api::create(me(), State(a.clone()), Json(json!({"level": "entry", "again": again}))).await.unwrap().0["id"].as_str().unwrap().to_string(); let web = async || crate::api::projects(me(), State(a.clone()), Query(HashMap::new())).await.unwrap().0.as_array().unwrap().iter().map(|x| x["id"].as_str().unwrap().to_string()).collect::<Vec<_>>();
        // 手机上只放了一张图的那一条，和白纸一个样：网页上新建的是另一条，再点一次还是网页自己的那一条
        let mut x = Doc::blank(); story::graded(&mut x, "entry", "").unwrap(); let p = new_draft(&a, &u, &x).unwrap().id; let w = blank(&p).await; assert!(w != p && blank(&w).await == w); assert_eq!(web().await, [w.clone()]);
        // 手机上看价钱，不会改到网页上写的那一条
        a.edit(&u, &w, |d| d.ask = "网页上写的一句话".into()).unwrap(); let q = quote_of(&a, &u, with(idea(), json!({"film": w}))).await.unwrap(); assert!(q["film"] != w.as_str()); assert_eq!(a.project(&me(), &w).unwrap().doc.ask, "网页上写的一句话"); let phone = q["film"].as_str().unwrap().to_string(); assert_eq!((a.project(&me(), &phone).unwrap().doc.last_step.as_str(), web().await), ("make", vec![w.clone()]));
        // 用户页上的部数也不算没点头的
        let boss = create_user(&a, "boss", "12345678", true, false).unwrap(); let n = async || crate::admin::user(crate::staff::Desk(who_is(&a, &boss)), State(a.clone()), P(u.clone()), axum::extract::Query(Default::default())).await.unwrap().0["films"].clone(); assert_eq!(n().await, 1);
        // 点了头就是影片：网页上列得出，打开就是成片那一页；放多久都不清
        let _ = shoot(me(), State(a.clone()), Json(json!({"quote": q["quote"], "request": "request-1"}))).await.unwrap(); assert_eq!((a.project(&me(), &phone).unwrap().doc.last_step.as_str(), n().await), ("film", json!(2))); let mut l = web().await; l.sort(); let mut m = vec![w.clone(), phone.clone()]; m.sort(); assert_eq!(l, m);
        // 就算记号没去掉（从网页上点的开拍），拍过的也不清
        a.db().execute("INSERT INTO wxdraft VALUES(?,1)", [&phone]).unwrap(); old(); sweep(&a); assert!(a.project(&me(), &phone).is_ok() && a.project(&me(), &p).is_err()); assert_eq!(a.db().query_row("SELECT count(*) FROM wxdraft", [], |r| r.get::<_, i64>(0)).unwrap(), 0);
        // 在网页上点开拍，也去掉记号
        let q = quote_of(&a, &u, with(idea(), json!({"text": "雪地里的一盏灯"}))).await.unwrap(); let q2 = jobs::quote(me(), State(a.clone()), Json(json!({"project_id": q["film"], "model": "happywan", "tier": "480p"}))).await.unwrap().0; let _ = jobs::create(me(), State(a.clone()), Json(json!({"quote_id": q2["id"], "request_id": "request-2", "confirmed": true}))).await.unwrap(); assert!(!is_draft(&a, q["film"].as_str().unwrap()).unwrap());
        // 又拍了一次没拍成：前面拍好的那条还在，封面和状态照它的
        let one = |job: &str, st: &str, asset: &str, at: i64| { let db = a.db(); db.execute("INSERT INTO jobs VALUES(?1,?2,?3,?1,?1,'video','happywan',NULL,NULL,'{}',8,?4)", params![job, phone, u, at]).unwrap(); db.execute("INSERT INTO segments(id,job,idx,title,start_ms,end_ms,payload,points,status,asset,updated) VALUES('s'||?1,?1,0,'x',0,5000,'{}',8,?2,?3,?4)", params![job, st, asset, at]).unwrap(); };
        a.db().execute("DELETE FROM segments WHERE job IN (SELECT id FROM jobs WHERE project=?)", [&phone]).unwrap(); a.db().execute("DELETE FROM jobs WHERE project=?", [&phone]).unwrap(); std::fs::write(d.join("assets/ast_g1.mp4"), "x").unwrap(); media::add_asset(&a, &u, &phone, "clip", "x", "mp4", 1, &json!({"ms": 5000}), "ast_g1").unwrap(); one("j1", "done", "ast_g1", 10); one("j2", "failed", "", 20);
        let see = async || films(me(), State(a.clone()), Query(HashMap::new())).await.unwrap().0["list"].as_array().unwrap().iter().find(|x| x["id"] == phone.as_str()).unwrap().clone(); let v = see().await; assert!(v["state"] == "done" && v["again"] == "fail" && v["pic"].as_str().unwrap().contains("ast_g1") && v["at"] == 20, "{v}"); a.db().execute("UPDATE segments SET status='running' WHERE job='j2'", []).unwrap(); let v = see().await; assert!(v["state"] == "make" && v["again"] == "" && v["pic"].as_str().unwrap().contains("ast_g1"), "{v}"); a.db().execute("UPDATE segments SET status='failed' WHERE job='j2'", []).unwrap();
        // 网页上升了档：说得出去哪里看，不说没有权限
        a.edit(&u, &phone, |d| d.level = "plus".into()).unwrap(); let e = film(me(), State(a.clone()), P(phone.clone()), Query(HashMap::new())).await.unwrap_err(); assert!(code(&e) == (409, "web") && said(&e).contains("升成了进阶版"), "{}", said(&e));
        // 有密码的账号网页也登得上，注销前要说；微信来的没有
        assert_eq!(super::me(me(), State(a.clone())).await.unwrap().0["web"], true); let g = newcomer(&a, "open-new", &mut 0).unwrap(); assert_eq!(super::me(who_is(&a, &g), State(a.clone())).await.unwrap().0["web"], false);
        // 网页上写得长的，手机上也能照样再拍
        let long = |n: usize| with(idea(), json!({"text": "雪".repeat(n)})); assert!(quote_of(&a, &u, long(4000)).await.is_ok()); assert!(said(&quote_of(&a, &u, long(4001)).await.unwrap_err()).contains("4000")); tidy(d);
    }
    /// 头一次开拍不该先碰上“积分不够”：没挑过清晰度的，用他够得着的；挑过的照他的
    #[tokio::test] async fn the_first_ticket_is_one_they_can_pay() {
        let l = [("480p".to_string(), 16), ("720p".into(), 34), ("1080p".into(), 68)]; for (want, have, is) in [("", 500, "720p"), ("", 34, "720p"), ("", 20, "480p"), ("", 3, "480p"), ("1080p", 3, "1080p"), ("4k", 500, "720p")] { assert_eq!(tier_in(&l, want, have), is, "{want} {have}") } assert_eq!(tier_in(&[("540p".into(), 9)], "", 1), "540p");
        let (a, d) = app(); crate::app::tests::relay_set(&a, "127.0.0.1:9".parse().unwrap(), list()); let u = create_user(&a, "小林", "12345678", false, false).unwrap(); a.db().execute("UPDATE users SET points=10 WHERE id=?", [&u]).unwrap(); let q = quote_of(&a, &u, with(idea(), json!({"tier": ""}))).await.unwrap(); assert_eq!((&q["points"], &q["tier_name"], &q["fit"]), (&json!(8), &json!("标清"), &Value::Null)); // 再拍一次照上一次的清晰度来：积分不够就说不够，给得出换成哪一档，不悄悄降下来
        let q = quote_of(&a, &u, with(idea(), json!({"tier": "720p"}))).await.unwrap(); assert_eq!((&q["points"], &q["fit"]["tier"], &q["note"]), (&json!(17), &json!("480p"), &json!("")));
        // 上次的清晰度、模型现在没有了，登录以后积分和刚才想的不一样：换成了什么，票上写着
        let q = quote_of(&a, &u, with(idea(), json!({"tier": "4k", "model": "sora-9"}))).await.unwrap(); assert_eq!(q["note"], "sora-9 手机上没有，这次用 HappyWan 拍。上次是4K，这次按标清拍。"); let q = quote_of(&a, &u, with(idea(), json!({"tier": "", "seen": "720p"}))).await.unwrap(); assert_eq!(q["note"], "积分只够标清，按标清拍。"); a.db().execute("UPDATE users SET points=3 WHERE id=?", [&u]).unwrap(); assert_eq!(quote_of(&a, &u, with(idea(), json!({"tier": "", "seen": "720p"}))).await.unwrap()["note"], ""); a.db().execute("UPDATE users SET points=100 WHERE id=?", [&u]).unwrap(); let q = quote_of(&a, &u, with(idea(), json!({"tier": "", "seen": "480p"}))).await.unwrap(); assert_eq!((&q["points"], &q["note"]), (&json!(17), &json!("积分够拍高清，按高清拍。"))); a.db().execute("UPDATE users SET points=10 WHERE id=?", [&u]).unwrap();
        // 没登录的：有试用积分的站，照新用户那么多算
        let ask = async || cost(State(a.clone()), heads(), Json(json!({"secs": 10, "aspect": "9:16"}))).await.unwrap().0["tier"].clone(); assert_eq!(ask().await, "720p"); let _seen = wechat(&a).await; let mut c = a.kv("mini"); c["gift"] = json!(12); a.set_kv("mini", &c).unwrap(); assert_eq!(ask().await, "480p"); let v = cost(State(a.clone()), heads(), Json(json!({"secs": 10, "aspect": "9:16"}))).await.unwrap().0; assert_eq!((&v["low"], &v["gift"], &v["have"], &v["models"][0]["tier_name"]), (&json!(true), &json!(12), &Value::Null, &json!("标清")));
        // 连最便宜的都够不着：不说“只够标清”，说他有多少
        let mut c = a.kv("mini"); c["gift"] = json!(3); a.set_kv("mini", &c).unwrap(); let v = login(State(a.clone()), heads(), Json(json!({"code": "poor"}))).await.unwrap().0; let mut k = heads(); k.insert("x-yy-token", v["token"].as_str().unwrap().parse().unwrap()); let poor = caller(&a, &k).unwrap().id; a.db().execute("UPDATE users SET points=3 WHERE id=?", [&poor]).unwrap(); let v = cost(State(a.clone()), k, Json(json!({"secs": 10, "aspect": "9:16"}))).await.unwrap().0; assert_eq!((&v["low"], &v["gift"], &v["have"], &v["points"]), (&json!(false), &json!(0), &json!(3), &json!(8))); let mut c = a.kv("mini"); c["gift"] = json!(12); a.set_kv("mini", &c).unwrap();
        // 送了多少，登录的时候告诉他；再来就不说了
        let go = async || login(State(a.clone()), heads(), Json(json!({"code": "ann"}))).await.unwrap().0["gift"].clone(); assert_eq!((go().await, go().await), (json!(12), json!(0))); tidy(d);
    }
    /// 带给 Agent 的图重新打开也看得到，地址改一个字就不行；只发图没写字的，不替他说话
    #[tokio::test] async fn a_picture_given_to_the_agent_stays_visible() {
        let (a, d) = app(); let u = create_user(&a, "小林", "12345678", false, false).unwrap(); let dir = a.engine.data.join("mates").join(&u).join("files/0123456789abcdef"); std::fs::create_dir_all(&dir).unwrap(); std::fs::write(dir.join("外婆 1.jpg"), "x").unwrap();
        let mut v = json!({"chat": {"entries": [{"kind": "you", "text": "这里有一些文件。", "files": [{"name": "外婆 1.jpg", "kind": "picture", "at": "0123456789abcdef/外婆 1.jpg"}, {"name": "没了.jpg", "kind": "picture", "at": "ffffffffffffffff/没了.jpg"}]}, {"kind": "you", "text": "拍一条"}]}}); dress(&a, &who_is(&a, &u), &mut v); let e = &v["chat"]["entries"]; assert!(e[0]["text"] == "" && e[0]["files"][0]["at"].is_null() && e[0]["files"][1]["pic"].is_null() && e[1]["text"] == "拍一条", "{v}");
        let open = async |p: &str| { let l: Vec<&str> = p.trim_start_matches("/m/").split('/').collect(); file(State(a.clone()), P((l[0].into(), l[1].parse().unwrap(), l[2].into())), Query(HashMap::new()), Request::builder().uri("/").body(Body::empty()).unwrap()).await }; let p = e[0]["files"][0]["pic"].as_str().unwrap(); assert_eq!(open(p).await.unwrap().status().as_u16(), 200); assert!(open(&p.replace("0123456789abcdef", "ffffffffffffffff")).await.is_err()); for x in ["usr_a-../../etc", "usr_../x-0123456789abcdef", "0123456789abcdef", "usr_a-0123456789ABCDEG"] { assert!(mate_pic(&a, x).is_none(), "{x}") } tidy(d);
    }
    /// 设置里写错的当场说；意见和投诉看得到最近几条；回收站里的不算“网页上还有”
    #[tokio::test] async fn the_settings_say_what_is_missing() {
        let (a, d) = app(); let boss = create_user(&a, "boss", "12345678", true, false).unwrap(); let u = create_user(&a, "小林", "12345678", false, false).unwrap(); let put = async |b: Value| set(crate::app::Admin(who_is(&a, &boss)), State(a.clone()), Json(b)).await.map(|x| x.0);
        for (b, why) in [(json!({"token": "一二三"}), "3 到 32 位"), (json!({"token": "ab"}), "3 到 32 位"), (json!({"code": "91310000MA1K3"}), "18 位"), (json!({"code": "91310000MA1K3ABC-X"}), "18 位")] { let e = put(b).await.unwrap_err(); assert!(said(&e).contains(why), "{}", said(&e)) } let v = put(json!({"token": "abc123", "code": "91310000MA1K3ABCDX"})).await.unwrap(); assert_eq!((&v["token"], &v["heard"]["n"]), (&json!("abc123"), &json!(0)));
        let p = new_project(&a.db(), &u, &crate::samples::make("lastboat").unwrap()).unwrap().id; let long = "字".repeat(500); for t in ["打不开", long.as_str()] { let _ = report(who_is(&a, &u), State(a.clone()), Json(json!({"text": t, "contact": "138", "film": p}))).await.unwrap(); } crate::admin::flush(&a); let v = show(&a).await["heard"].clone(); assert!(v["n"] == 2 && v["last"].as_array().unwrap().iter().all(|x| x["who"] == "小林" && x["text"].as_str().unwrap().contains(&format!("《末班船》{p}"))), "{v}");
        let away = || a.db().execute("UPDATE projects SET deleted=1 WHERE id=?", [&p]).unwrap(); let n = async || { let v = super::me(who_is(&a, &u), State(a.clone())).await.unwrap().0; (v["away"].clone(), v["others"].clone()) }; assert_eq!(n().await, (json!(1), json!(1))); away(); assert_eq!(n().await, (json!(0), json!(1))); tidy(d);
    }
    /// 拍不了的时候，说的是换了就行的那一样；单子上每个模型写着自己差在哪
    #[tokio::test] async fn it_says_what_would_help() {
        let (a, d) = app(); let m = async |x: Value| { let mut l = list(); l[1]["params_schema"] = with(l[1]["params_schema"].clone(), x); crate::app::tests::relay_set(&a, "127.0.0.1:9".parse().unwrap(), json!([l[1]])); films_for(&a).await }; let page = |n: usize, secs: i64, aspect: &str| read(&json!({"kind": "film", "secs": secs, "aspect": aspect, "place": if n > 0 { "lib:cover" } else { "" }, "people": (1..n).map(|i| json!({"id": format!("lib:p{i}")})).collect::<Vec<_>>()}), None); let say = |all: &[Model], n: usize, secs: i64| pick(all, &page(n, secs, "9:16"), "").err().unwrap_or_default(); let why = |all: &[Model], n: usize, secs: i64| offer(&all[0], &page(n, secs, "9:16")).err().unwrap_or_default();
        let all = m(json!({})).await; assert_eq!((say(&all, 4, 10), say(&all, 0, 90), say(&all, 2, 90), why(&all, 0, 90)), (String::new(), "这个时长现在拍不了。把时长改短一点。".into(), "这个时长现在拍不了。把时长改短一点。".into(), "最长 45 秒".into()));
        let pics = m(json!({"modes": ["omni_ref"]})).await; assert_eq!((say(&pics, 0, 5), say(&pics, 1, 5), why(&pics, 0, 5)), ("现在要照着图才能拍。放一张人物图或环境图。".into(), String::new(), "要照着图才能拍".into())); let text = m(json!({"modes": ["t2v"]})).await; assert_eq!((say(&text, 1, 5), say(&text, 3, 5), why(&text, 1, 5)), ("现在放不了图。把图去掉就能拍。".into(), "现在放不了图。把图去掉就能拍。".into(), "用不了图".into()));
        let few = m(json!({"ref_limits": {"image": 3}})).await; assert_eq!((say(&few, 4, 5), say(&few, 3, 5), why(&few, 4, 5)), ("放的图太多了，去掉几张就能拍。".into(), String::new(), "最多用 3 张图".into())); let wide = m(json!({"aspect": ["16:9"]})).await; assert_eq!((say(&wide, 0, 5), why(&wide, 0, 5)), ("这个比例现在拍不了。换一个比例。".into(), "没有这个比例".into())); assert_eq!(say(&[], 0, 5), calm::ODD); tidy(d);
    }
    /// 摆在外面的四个一家一个，挑新的、名字干净的；正在用的顶掉它自己家的。挑的那个拍不了，先用别的顶着，单子上看得出是哪个
    #[tokio::test] async fn four_models_stand_in_front() {
        let (a, d) = app(); let one = |id: &str, name: &str, max: &str, per: i64| json!({"id": id, "name": name, "modality": "video", "params_schema": {"duration": ["4s", max], "modes": ["t2v", "omni_ref"], "resolution": ["480p", "720p"], "ref_limits": {"image": 9}}, "managed_config": {"videoBillingMode": "per_request", "pricePerRequestByResolution": {"480p": per, "720p": per * 2}}}); let l = json!([one("happywan-prime", "HappyWan Prime", "45s", 9), one("happywan", "HappyWan", "45s", 8), one("kling-4.0", "Kling 4.0", "15s", 6), one("kling-4.5", "Kling 4.5", "15s", 7), one("pixverse-v7", "PixVerse V7", "60s", 5), one("wan3.0-video", "Wan 3.0 Video", "30s", 4)]); crate::app::tests::relay_set(&a, "127.0.0.1:9".parse().unwrap(), l);
        let all = films_for(&a).await; assert_eq!(front(&all, "happywan"), ["happywan", "kling-4.5", "pixverse-v7", "wan3.0-video"]); assert_eq!(front(&all, "kling-4.0"), ["happywan", "kling-4.0", "pixverse-v7", "wan3.0-video"]); assert!(front(&[], "x").is_empty());
        let ask = async |b: Value| cost(State(a.clone()), heads(), Json(with(json!({"aspect": "9:16"}), b))).await.unwrap().0; let v = ask(json!({"secs": 10, "model": "kling-4.5"})).await; assert_eq!((&v["model"], &v["points"]), (&json!("kling-4.5"), &json!(14))); let v = ask(json!({"secs": 30, "model": "kling-4.5"})).await; assert_eq!((&v["model"], &v["models"].as_array().unwrap().iter().find(|m| m["id"] == "kling-4.5").unwrap()["why"], &v["note"]), (&json!("happywan-prime"), &json!("最长 15 秒"), &json!("Kling 4.5 最长 15 秒，先用 HappyWan Prime。")));
        // 网页上拍的用的是手机上没有的：叫得出名字的说名字；没挑过、没换的不说
        assert_eq!((ask(json!({"secs": 10, "model": "sora-9"})).await["note"].clone(), ask(json!({"secs": 10, "model": "kling-4.5"})).await["note"].clone(), ask(json!({"secs": 10})).await["note"].clone()), (json!("sora-9 手机上没有，先用 HappyWan Prime。"), Value::Null, Value::Null));
        // 念不完的台词：说要多久，给一档放得下的
        let v = ask(json!({"kind": "film", "secs": 5, "talk": {"on": true, "text": "话".repeat(60)}})).await; assert!(v["long"]["say"].as_str().unwrap().contains("视频只有 5 秒") && SECS.contains(&v["long"]["secs"].as_i64().unwrap()), "{v}"); let v = ask(json!({"kind": "film", "secs": 5, "talk": {"on": true, "text": "话".repeat(900)}})).await; assert_eq!((&v["long"]["secs"], &v["long"]["tip"]), (&Value::Null, &json!("把话删短一点。最长 45 秒。")));
        // 积分不够：先降他挑的那个的清晰度，再换便宜的模型，最后才缩短
        let fit = |id: &str, have: i64| { let mut d = read(&json!({"kind": "film", "secs": 10, "aspect": "9:16"}), None); d.model = id.into(); within(&all, &d, have).map(|v| (v["model"].as_str().unwrap().to_string(), v["tier"].as_str().unwrap().to_string(), v["secs"].as_i64().unwrap())) }; assert_eq!((fit("happywan", 8), fit("happywan", 7), fit("happywan", 3)), (Some(("happywan".into(), "480p".into(), 10)), Some(("kling-4.5".into(), "480p".into(), 10)), None)); tidy(d);
    }
    /// 只用备过案的模型；它拍不了的说得出怎么办，不换成没备案的
    #[tokio::test] async fn only_models_filed_in_china_are_used() {
        let (a, d) = app(); crate::app::tests::relay_set(&a, "127.0.0.1:9".parse().unwrap(), list()); let all = films_for(&a).await; let mut f = Doc::blank(); f.level = "entry".into(); f.duration_ms = 45_000; f.aspect = "16:9".into(); assert_eq!(pick(&all, &f, "veo-9").unwrap().0.id, "happywan"); f.duration_ms = 50_000; assert!(pick(&all, &f, "").err().unwrap().contains("把时长改短一点"));
        crate::app::tests::relay_set(&a, "127.0.0.1:9".parse().unwrap(), json!([list()[0]])); let c = cost(State(a.clone()), heads(), Json(json!({"secs": 10, "aspect": "9:16"}))).await.unwrap().0; assert_eq!((&c["models"], &c["model"], &c["why"]), (&json!([]), &Value::Null, &json!(calm::ODD)));
        // 管理员点了名的，就用点的那几个
        a.set_kv("mini", &json!({"models": ["veo-9"]})).unwrap(); assert_eq!(films_for(&a).await[0].id, "veo-9"); let v = show(&a).await; assert_eq!(v["models"], json!([{"id": "veo-9", "name": "Veo", "on": true, "known": false}])); let mut c = a.kv("relay"); c["text"] = json!("gpt-5.6-sol"); a.set_kv("relay", &c).unwrap(); assert_eq!(show(&a).await["talk"]["known"], false); c["text"] = json!("deepseek-v4.1"); a.set_kv("relay", &c).unwrap(); assert_eq!(show(&a).await["talk"]["known"], true); tidy(d);
    }
    /// 接了微信以后：要拍的话、发给 Agent 的话先过检查，没过的不报价；微信说口令不对的换一个再问；检查不了的也不放过去
    #[tokio::test] async fn what_they_write_is_checked_first() {
        let (a, d) = app(); crate::app::tests::relay_set(&a, "127.0.0.1:9".parse().unwrap(), list()); let seen = wechat(&a).await; let v = login(State(a.clone()), heads(), Json(json!({"code": "ann"}))).await.unwrap().0; let mut h = heads(); h.insert("x-yy-token", v["token"].as_str().unwrap().parse().unwrap()); let u = caller(&a, &h).unwrap().id;
        std::fs::create_dir_all(d.join("lib")).unwrap(); std::fs::write(d.join("lib/cover.jpg"), "x").unwrap(); let e = quote_of(&a, &u, with(idea(), json!({"text": "拍一个坏的画面，在海边"}))).await.unwrap_err(); assert_eq!(code(&e), (400, "words")); assert!(said(&e).contains("换个说法")); let n: i64 = a.db().query_row("SELECT count(*) FROM projects", [], |r| r.get(0)).unwrap(); assert_eq!(n, 0);
        for (b, at) in [(json!({"talk": {"on": true, "text": "他：你坏"}}), "talk"), (json!({"title": "坏名字"}), "text"), (json!({"people": [{"id": "lib:cover", "name": "坏蛋"}]}), "text")] { let e = quote_of(&a, &u, with(idea(), b)).await.unwrap_err(); assert_eq!((code(&e), &e.1["at"]), ((400, "words"), &json!(at))); assert!(said(&e).starts_with(if at == "talk" { "台词里有" } else { "故事里有" }), "{}", said(&e)) } // 台词、片名、人物的名字一样要查，说得出是哪一栏
        let q = quote_of(&a, &u, idea()).await.unwrap(); assert_eq!(q["points"], 8); let l = seen.lock().unwrap().clone(); let ask: Vec<_> = l.iter().filter(|x| x.0 == "/wxa/msg_sec_check").collect(); assert!(ask.iter().all(|x| x.1["openid"] == "open-ann" && x.1["version"] == 2)); assert_eq!(l.iter().filter(|x| x.0 == "/cgi-bin/stable_token").map(|x| x.1["force_refresh"] == true).collect::<Vec<_>>(), [false, true]);
        assert_eq!(code(&agent_do(who_is(&a, &u), State(a.clone()), P("send".into()), heads(), Json(json!({"text": "坏"}))).await.unwrap_err()), (400, "words"));
        let say = || json!({"chat": {"entries": [{"kind": "agent", "text": "先选一种画风"}, {"kind": "agent", "text": "一段坏话"}, {"kind": "choice", "question": "哪种？", "options": [{"label": "坏的", "note": ""}]}, {"kind": "you", "text": "坏"}]}}); let mut v = say(); heard(&a, &who_is(&a, &u), &h, &mut v).await; let e = v["chat"]["entries"].clone(); assert!(e[0]["text"] == "先选一种画风" && e[1]["text"].as_str().unwrap().contains("没有通过") && e[2]["kind"] == "agent" && e[3]["text"] == "坏", "{e}"); let n = seen.lock().unwrap().len(); heard(&a, &who_is(&a, &u), &h, &mut say()).await; assert_eq!(seen.lock().unwrap().len(), n);
        for x in [json!(true), json!(null), json!({"chat": null}), json!([])] { let mut v = x.clone(); heard(&a, &who_is(&a, &u), &h, &mut v).await; assert_eq!(v, x) }
        let mut c = a.kv("mini"); c["api"] = json!("http://127.0.0.1:9"); a.set_kv("mini", &c).unwrap(); let mut v = json!({"entries": [{"kind": "agent", "text": "没查过的一句"}]}); heard(&a, &who_is(&a, &u), &h, &mut v).await; assert!(v["checking"] == true && v["entries"][0]["text"].as_str().unwrap().contains("正在检查")); assert_eq!(code(&quote_of(&a, &u, idea()).await.unwrap_err()), (503, "busy")); tidy(d);
    }
    /// 图片：手机发来的表单拆得开；存成 JPEG；微信说行才能用，说不行的不能用。推送要签名对得上
    #[tokio::test] async fn a_picture_waits_for_its_check() {
        let mut h = heads(); h.insert("content-type", "multipart/form-data; boundary=----yy".parse().unwrap()); let body = |film: &str, pic: &[u8]| { let mut b = format!("------yy\r\nContent-Disposition: form-data; name=\"film\"\r\n\r\n{film}\r\n------yy\r\nContent-Disposition: form-data; name=\"file\"; filename=\"a b.png\"\r\nContent-Type: image/png\r\n\r\n").into_bytes(); b.extend(pic); b.extend(b"\r\n------yy--\r\n"); Bytes::from(b) };
        let raw = b"\x89PNG\r\n--x\r\n\r\n\0\xff"; let f = form(&h, &body("", raw)); assert_eq!((f["file"].0.as_str(), f["file"].1.as_slice(), f["film"].1.len()), ("a b.png", &raw[..], 0)); assert!(form(&heads(), &body("", raw)).is_empty() && form(&h, b"------yy").is_empty());
        if !has("ffmpeg") || !has("ffprobe") { return } let (a, d) = app(); crate::app::tests::relay_set(&a, "127.0.0.1:9".parse().unwrap(), list()); let _seen = wechat(&a).await; let v = login(State(a.clone()), heads(), Json(json!({"code": "ann"}))).await.unwrap().0; let mut k = heads(); k.insert("x-yy-token", v["token"].as_str().unwrap().parse().unwrap()); let u = caller(&a, &k).unwrap().id;
        let png = d.join("a.png"); media::ffmpeg(["-f", "lavfi", "-i", "color=c=red:s=2600x3900", "-frames:v", "1", &png.to_string_lossy()].map(String::from).into(), 20).await.unwrap(); let png = std::fs::read(png).unwrap(); let put = async |b: Bytes| pic(who_is(&a, &u), State(a.clone()), Query(HashMap::new()), h.clone(), b).await.map(|x| x.0);
        assert!(put(body("", b"not a picture")).await.is_err()); let v = put(body("", &png)).await.unwrap(); assert_eq!((&v["state"], &v["w"], &v["h"]), (&json!("wait"), &json!(1365), &json!(2048)), "{v}"); let id = v["id"].as_str().unwrap().to_string(); let use_it = with(idea(), json!({"people": [{"id": id, "name": "人物 1"}], "film": v["film"]})); let e = quote_of(&a, &u, use_it.clone()).await.unwrap_err(); assert_eq!((code(&e), &e.1["at"]), ((409, "checking"), &json!("people")));
        let tell = async |ok: &str, sig: Option<&str>| { let mut l = ["tk".to_string(), "17".into(), "9".into()]; l.sort(); let s: String = digest::digest(&digest::SHA1_FOR_LEGACY_USE_ONLY, l.concat().as_bytes()).as_ref().iter().map(|b| format!("{b:02x}")).collect(); push(State(a.clone()), Query(HashMap::from([("timestamp".into(), "17".into()), ("nonce".into(), "9".into()), ("signature".into(), sig.map_or(s, String::from))])), Bytes::from(json!({"Event": "wxa_media_check", "trace_id": format!("trace-{id}"), "errcode": if ok == "lost" { -1008 } else { 0 }, "result": {"suggest": ok}}).to_string())).await.status().as_u16() };
        assert_eq!(tell("pass", Some("bad")).await, 404); assert_eq!(checked(&a, &id).unwrap(), "wait"); assert_eq!(tell("risky", None).await, 200); assert_eq!(code(&quote_of(&a, &u, use_it.clone()).await.unwrap_err()), (400, "words")); assert_eq!(pic_state(who_is(&a, &u), State(a.clone()), P(id.clone())).await.unwrap().0["state"], "bad");
        // 微信自己没查成：不是图的错，不叫他换图
        assert_eq!(tell("lost", None).await, 200); let v2 = pic_state(who_is(&a, &u), State(a.clone()), P(id.clone())).await.unwrap().0; assert_eq!((&v2["state"], &v2["why"]), (&json!("bad"), &json!(calm::ODD))); assert_eq!(code(&quote_of(&a, &u, use_it.clone()).await.unwrap_err()), (503, "busy"));
        // 网页上放的图没有查过：头一次用时送去查
        media::add_asset(&a, &u, v["film"].as_str().unwrap(), "image", "x", "jpg", 1, &json!({"w": 9, "h": 9}), "ast_web").unwrap(); let e = quote_of(&a, &u, with(use_it.clone(), json!({"place": "ast_web"}))).await.unwrap_err(); assert_eq!((code(&e), checked(&a, "ast_web").unwrap(), &e.1["at"]), ((409, "checking"), "wait".to_string(), &json!("place")));
        // 几百 KB 却写着一亿多像素的不收；动图、BMP 取第一格
        let e = put(body("", &[b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR".as_slice(), &16000u32.to_be_bytes(), &16000u32.to_be_bytes(), &[8, 2, 0, 0, 0]].concat())).await.unwrap_err(); assert!(said(&e).contains("太大了")); let gif = d.join("a.gif"); media::ffmpeg(["-f", "lavfi", "-i", "testsrc=s=640x480:d=1:r=5", &gif.to_string_lossy()].map(String::from).into(), 20).await.unwrap(); let g = put(body("", &std::fs::read(gif).unwrap())).await.unwrap(); assert_eq!((&g["w"], &g["h"]), (&json!(640), &json!(480)));
        tell("pass", None).await; let q = quote_of(&a, &u, use_it).await.unwrap(); assert_eq!((&q["film"], &q["title"]), (&v["film"], &json!("一只红狐狸站在雪山湖边"))); assert_eq!((&q["pics"][0]["name"], plan::easy_pics(&a.project(&who_is(&a, &u), q["film"].as_str().unwrap()).unwrap().doc)[0].0.as_str()), (&json!("人物 1"), id.as_str()));
        // 说的那条片子已经没有了：给他新开一条，图照样放得进去。看一眼就能拿到新的地址
        let g = put(body("prj_gone", &png)).await.unwrap(); assert!(g["film"] != "prj_gone" && is_draft(&a, g["film"].as_str().unwrap()).unwrap()); let v = pic_state(who_is(&a, &u), State(a.clone()), P(g["id"].as_str().unwrap().into())).await.unwrap().0; assert!(v["url"].as_str().unwrap().starts_with("/m/") && v["sys"] == false, "{v}");
        a.db().execute("UPDATE wxpic SET at=at-2160000 WHERE asset=?", [g["id"].as_str()]).unwrap(); let v = pic_state(who_is(&a, &u), State(a.clone()), P(g["id"].as_str().unwrap().into())).await.unwrap().0; assert!(v["state"] == "bad" && v["sys"] == true, "{v}");
        let small = d.join("s.png"); media::ffmpeg(["-f", "lavfi", "-i", "color=c=red:s=200x412", "-frames:v", "1", &small.to_string_lossy()].map(String::from).into(), 20).await.unwrap(); assert!(said(&put(body("", &std::fs::read(small).unwrap())).await.unwrap_err()).contains("太小了"));
        let mut c = a.kv("mini"); c["token"] = json!(""); a.set_kv("mini", &c).unwrap(); let e = put(body("", &png)).await.unwrap_err(); assert!(code(&e) == (409, "nopic") && said(&e).contains("现在放不了自己的图"), "{}", said(&e)); tidy(d);
    }
    /// 给 Agent 的图也先过微信的检查：没过的发不出去；创作页上查过的直接抄一份过去，名字照它的用处，不用再查；别人的不给
    #[tokio::test] async fn pictures_for_the_agent_are_checked_too() {
        let (a, d) = app(); let seen = wechat(&a).await; crate::app::tests::relay_set(&a, "127.0.0.1:9".parse().unwrap(), list()); let v = login(State(a.clone()), heads(), Json(json!({"code": "ann"}))).await.unwrap().0; let mut k = heads(); k.insert("x-yy-token", v["token"].as_str().unwrap().parse().unwrap()); let u = caller(&a, &k).unwrap(); let me = || who_is(&a, &u.id); let count = || seen.lock().unwrap().iter().filter(|x| x.0 == "/wxa/media_check_async").count();
        let mut h = k.clone(); h.insert("content-type", "multipart/form-data; boundary=----yy".parse().unwrap()); let body = |pic: &[u8]| { let mut b = b"------yy\r\nContent-Disposition: form-data; name=\"file\"; filename=\"a.jpg\"\r\nContent-Type: image/jpeg\r\n\r\n".to_vec(); b.extend(pic); b.extend(b"\r\n------yy--\r\n"); Bytes::from(b) }; const JPG: &[u8] = b"\xff\xd8\xff\xc0\0\x11\x08\x01\x90\x01\x90\x03\x01\x22\0\x02\x11\x01\x03\x11\x01\xff\xd9";
        let v = agent_file(me(), State(a.clone()), h.clone(), body(JPG)).await.unwrap().0; let (id, file) = (v["id"].as_str().unwrap().to_string(), v["file"].clone()); let asked = count(); assert!(v["state"] == "wait" && asked > 0 && id.starts_with(&format!("mate-{}-", u.id)), "{v}"); let send = async || agent_do(me(), State(a.clone()), P("send".into()), k.clone(), Json(json!({"text": "拍一条", "files": [file]}))).await.unwrap_err(); assert_eq!(code(&send().await), (409, "checking"));
        let look = async |w: &str| pic_state(who_is(&a, w), State(a.clone()), P(id.clone())).await.map(|v| v.0["state"].clone()); assert_eq!(look(&u.id).await.unwrap(), "wait"); let o = create_user(&a, "别人", "12345678", false, false).unwrap(); assert!(look(&o).await.is_err()); a.db().execute("UPDATE wxpic SET state='bad' WHERE asset=?", [&id]).unwrap(); assert_eq!(code(&send().await), (400, "words")); a.db().execute("UPDATE wxpic SET state='ok' WHERE asset=?", [&id]).unwrap(); assert!(!["checking", "words"].contains(&code(&send().await).1), "查过了的发得出去（测试里没有助手，停在助手那里）");
        std::fs::write(d.join("assets/ast_p.jpg"), JPG).unwrap(); media::add_asset(&a, &u.id, "", "image", "x", "jpg", 1, &json!({"w": 400, "h": 400}), "ast_p").unwrap(); let bring = async |w: &str| agent_do(who_is(&a, w), State(a.clone()), P("carry".into()), k.clone(), Json(json!({"id": "ast_p", "name": "人物 1"}))).await.map(|v| v.0); assert_eq!(code(&bring(&u.id).await.unwrap_err()), (409, "checking")); a.db().execute("UPDATE wxpic SET state='ok' WHERE asset='ast_p'", []).unwrap(); let v = bring(&u.id).await.unwrap(); assert!(v["name"] == "人物 1.jpg" && v["state"] == "ok" && checked(&a, v["id"].as_str().unwrap()).unwrap() == "ok" && mate_pic(&a, &v["id"].as_str().unwrap()[5..]).is_some(), "{v}"); assert_eq!(count(), asked + 1); assert!(bring(&o).await.is_err()); tidy(d);
    }
    /// 微信后台保存推送地址时来核对一次；官方文档里的那组数
    #[test] fn wechats_own_example_of_a_signature() { let (a, d) = app(); let q = |s: &str| HashMap::from([("timestamp".to_string(), "1714036504".to_string()), ("nonce".into(), "1514711492".into()), ("signature".into(), s.into())]); assert!(!from_wx(&a, &q("f464b24fc39322e44b38aa78f5edd27bd1441696"))); a.set_kv("mini", &json!({"token": "AAAAA"})).unwrap(); assert!(from_wx(&a, &q("f464b24fc39322e44b38aa78f5edd27bd1441696")) && !from_wx(&a, &q("f464b24fc39322e44b38aa78f5edd27bd1441697"))); tidy(d); }
    /// 助手交出来的片子换成手机上能放的地址；别人的、网页才打得开的不给
    #[tokio::test] async fn what_the_agent_hands_over_can_be_played() {
        let (a, d) = app(); let (u, o) = (create_user(&a, "小林", "12345678", false, false).unwrap(), create_user(&a, "别人", "12345678", false, false).unwrap()); for (id, who) in [("ast_a", &u), ("ast_b", &o)] { media::add_asset(&a, who, "prj_1", "clip", "x", "mp4", 1, &json!({}), id).unwrap(); } a.db().execute("INSERT INTO jobs VALUES('job_1','prj_1',?,'q','r','video','m',NULL,NULL,'{}',1,1)", [&u]).unwrap();
        let mut v = json!({"chat": {"entries": [{"kind": "agent", "text": "/api/assets/ast_a"}, {"kind": "made", "files": [{"kind": "video", "name": "狐狸", "url": "/api/assets/ast_a"}, {"kind": "video", "name": "x", "url": "/api/assets/ast_b"}, {"kind": "job", "name": "狐狸", "url": "/api/jobs/job_1"}, {"kind": "link", "name": "x", "url": "/s/abc"}]}]}}); dress(&a, &who_is(&a, &u), &mut v);
        let l = v["chat"]["entries"][1]["files"].as_array().unwrap(); assert_eq!((l.len(), &l[0]["film"], &l[1]), (2, &json!("prj_1"), &json!({"kind": "job", "name": "狐狸", "film": "prj_1", "job": "job_1"}))); assert!(l[0]["url"].as_str().unwrap().starts_with("/m/ast_a/")); assert_eq!(v["chat"]["entries"][0]["text"], "/api/assets/ast_a"); tidy(d);
    }
    /// 意见写得再长也收得全，每一条都带着联系方式和是哪条片子
    #[tokio::test] async fn a_long_complaint_arrives_whole() {
        let (a, d) = app(); let u = create_user(&a, "小林", "12345678", false, false).unwrap(); a.logs.lock().unwrap().clear(); let t: String = (0..700).map(|i| char::from_u32(0x4e00 + i).unwrap()).collect(); let _ = report(who_is(&a, &u), State(a.clone()), Json(json!({"text": t, "contact": "13800000000", "film": "prj_1"}))).await.unwrap(); crate::admin::flush(&a);
        let l: Vec<(String, String)> = { let db = a.db(); let mut q = db.prepare("SELECT act,detail FROM logs WHERE act LIKE '%投诉%' ORDER BY id").unwrap(); q.query_map([], |r| Ok((r.get(0)?, r.get(1)?))).unwrap().map(|x| x.unwrap()).collect() }; assert_eq!(l.len(), 2); assert!(l[0].0.ends_with("（1/2）") && l.iter().all(|x| x.1.contains("13800000000") && x.1.contains("prj_1") && !x.1.ends_with('…'))); assert_eq!(l.iter().map(|x| x.1.rsplit('　').next().unwrap()).collect::<String>(), t); tidy(d);
    }
    /// 网页上做的、长短不在那几档里、风格是早先那些的，原样能再拍，不会另开一条；新的一条还是只有那几档
    #[tokio::test] async fn a_film_of_another_length_can_be_shot_again() {
        let (a, d) = app(); crate::app::tests::relay_set(&a, "127.0.0.1:9".parse().unwrap(), list()); let u = create_user(&a, "小林", "12345678", false, false).unwrap(); let b = with(idea(), json!({"text": "海边日出", "style": "lowpoly", "secs": 20})); let mut x = read(&b, None); x.medium = "3d".into(); x.actors.push(Actor { id: "C09".into(), name: "收着的".into(), looks: vec![Look { id: "K1".into(), asset: "lib:cover".into(), ..Default::default() }], aside: true, ..Default::default() }); let p = new_project(&a.db(), &u, &x).unwrap().id;
        let b = with(b, json!({"film": p})); let q = quote_of(&a, &u, b.clone()).await.unwrap(); assert_eq!((&q["secs"], &q["film"]), (&json!(20), &json!(p))); let y = a.project(&who_is(&a, &u), &p).unwrap().doc; assert_eq!((y.medium.as_str(), &y.actors), ("3d", &x.actors)); let s = sheet(&a, &y); assert_eq!((&s["people"], &s["style"], &s["secs"]), (&json!([]), &json!("lowpoly"), &json!(20)));
        let q = quote_of(&a, &u, with(b.clone(), json!({"film": "", "from": p, "aspect": "1:1"}))).await.unwrap(); let y = a.project(&who_is(&a, &u), q["film"].as_str().unwrap()).unwrap().doc; assert!(q["film"] != p.as_str() && y.medium == "3d" && y.style_id == "lowpoly" && y.duration_ms == 20_000, "从那一条改来的，另开一条也认原来的风格和时长"); let o = create_user(&a, "别人", "12345678", false, false).unwrap(); assert!(said(&quote_of(&a, &o, with(b.clone(), json!({"film": "", "from": p}))).await.unwrap_err()).contains("没有这种风格"));
        for (x, why) in [(json!({"film": ""}), "没有这种风格"), (json!({"film": "", "style": "cel"}), "没有这个时长")] { assert!(said(&quote_of(&a, &u, with(b.clone(), x)).await.unwrap_err()).contains(why)) } let c = cost(State(a.clone()), heads(), Json(json!({"secs": 20, "aspect": "9:16"}))).await.unwrap().0; assert_eq!(c["points"], 17); tidy(d);
    }
    /// 填的样样都到片子里：商品只有带货的有，人物图一种视频最多几张，环境图、提示词、台词照原样；拍过以后看着那一次，还是那一次填的
    #[tokio::test] async fn every_choice_reaches_the_film() {
        let (a, d) = app(); let _got = relay(&a, list(), |_, _| (202, json!({"id": "t1", "status": "processing"}))).await; let u = create_user(&a, "小林", "12345678", false, false).unwrap(); let me = || who_is(&a, &u); std::fs::create_dir_all(d.join("lib")).unwrap(); for n in ["actor-chef", "actor-ahe", "actor-uncle", "scene-kitchen"] { std::fs::write(d.join(format!("lib/{n}.jpg")), "x").unwrap() } std::fs::write(d.join("assets/ast_g.jpg"), "x").unwrap(); media::add_asset(&a, &u, "", "image", "x", "jpg", 1, &json!({"w": 900, "h": 900}), "ast_g").unwrap();
        let b = json!({"kind": "commerce", "style": "hollywood", "text": "老板娘把保温杯递给短发姑娘", "words": ["sell.1", "sell.1", "fight.fist.1", "nope"], "talk": {"on": true, "text": "老板娘：早上倒的水，晚上还烫嘴。\n\n短发姑娘：真的？"}, "secs": 15, "aspect": "9:16", "goods": "ast_g", "people": [{"id": "lib:actor-chef", "name": "老板娘"}, {"id": "lib:actor-ahe", "name": "短发姑娘"}, {"id": "lib:actor-uncle", "name": "和气大叔"}], "place": "lib:scene-kitchen"});
        let q = quote_of(&a, &u, with(b.clone(), json!({"secs": 5, "talk": {"on": true, "text": "话".repeat(60)}}))).await.unwrap(); assert!(q["long"].as_str().unwrap().contains("视频只有 5 秒"), "{q}"); let q = quote_of(&a, &u, b.clone()).await.unwrap(); assert_eq!(q["long"], Value::Null); assert_eq!((q["pics"].as_array().unwrap().iter().map(|x| x["name"].as_str().unwrap()).collect::<Vec<_>>(), &q["lines"]), (vec!["商品", "老板娘", "短发姑娘", "厨房台面"], &json!(2))); let spec: String = a.db().query_row("SELECT spec FROM quotes WHERE id=?", [q["quote"].as_str()], |r| r.get(0)).unwrap(); assert_eq!(serde_json::from_str::<Value>(&spec).unwrap()["segments"][0]["payload"]["easy"]["phone"], true); let x = a.project(&me(), q["film"].as_str().unwrap()).unwrap().doc; assert_eq!((&x.words, x.actors.len(), x.shots[0].actors.len(), x.actors[0].consent), (&vec!["sell.1".to_string(), "fight.fist.1".into()], 2, 2, true)); let t = plan::entry_text(&x); assert!(t.contains("早上倒的水，晚上还烫嘴。") && t.contains("画面里要有：") && !t.contains("每一拳"), "{t}");
        let j = shoot(me(), State(a.clone()), Json(json!({"quote": q["quote"], "request": "request-1"}))).await.unwrap().0; let id = j["film"].as_str().unwrap().to_string(); a.edit(&u, &id, |x| x.ask = "后来在网页上改的故事".into()).unwrap(); let v = film(me(), State(a.clone()), P(id), Query(HashMap::new())).await.unwrap().0; let s = &v["take"]["sheet"]; assert_eq!((&s["text"], &s["lines"], &s["place"]["name"], &s["goods"]["id"], s["people"].as_array().unwrap().len(), &s["word_names"], &v["sheet"]["text"]), (&b["text"], &json!(["老板娘：早上倒的水，晚上还烫嘴。", "短发姑娘：真的？"]), &json!("厨房台面"), &json!("ast_g"), 2, &json!(["商品亮相"]), &json!("后来在网页上改的故事")));
        // 删片子：创作页上还用着的图留下来，挪到一条新的草稿里；没说要留的跟着没
        let made = quote_of(&a, &u, b.clone()).await.unwrap()["film"].as_str().unwrap().to_string(); for (id, f) in [("ast_k", "k"), ("ast_n", "n")] { std::fs::write(d.join(format!("assets/{id}.jpg")), f).unwrap(); media::add_asset(&a, &u, &made, "image", "x", "jpg", 1, &json!({"w": 400, "h": 800}), id).unwrap() } assert_eq!((slim(&a, "ast_k"), slim(&a, "lib:actor-chef"), slim(&a, "lib:scene-kitchen")), (2.0, 1.33, 0.56)); let o = create_user(&a, "别人", "12345678", false, false).unwrap(); media::add_asset(&a, &o, &made, "image", "x", "jpg", 1, &json!({}), "ast_o").unwrap();
        let v = drop_film(me(), State(a.clone()), P(made.clone()), Json(json!({"keep": ["ast_k", "ast_o", "ast_none"]}))).await.unwrap().0; let at = |id: &str| a.db().query_row("SELECT project FROM assets WHERE id=?", [id], |r| r.get::<_, String>(0)).optional().unwrap(); assert_eq!((at("ast_k"), at("ast_n")), (v["film"].as_str().map(String::from), None)); assert!(is_draft(&a, v["film"].as_str().unwrap()).unwrap() && a.project(&me(), &made).is_err() && d.join("assets/ast_k.jpg").exists()); assert_ne!(at("ast_o").as_deref(), v["film"].as_str(), "别人的图不归他");
        // 换成口播：商品不算，人物只留一位
        let q = quote_of(&a, &u, with(b, json!({"kind": "talk", "words": []}))).await.unwrap(); assert_eq!(q["pics"].as_array().unwrap().iter().map(|x| x["name"].as_str().unwrap()).collect::<Vec<_>>(), ["老板娘", "厨房台面"]); tidy(d);
    }
    /// 设置：密钥只进不出；填错了当场说，不保存
    #[tokio::test] async fn the_settings_keep_the_secret() {
        let (a, d) = app(); let id = create_user(&a, "boss", "12345678", true, true).unwrap(); let _seen = wechat(&a).await; let put = async |b: Value| set(Admin(who_is(&a, &id)), State(a.clone()), Json(b)).await.map(|x| x.0); let e = put(json!({"app": "wx2", "secret": "wrong"})).await.unwrap_err(); assert!(said(&e).contains("没有保存") && said(&e).contains("40125"), "{}", said(&e)); assert_eq!(a.kv("mini")["app"], "wx1");
        let v = put(json!({"app": "wx2", "secret": "right", "gift": 50, "owner": " 某某公司 ", "code": "91310000MA1K3XXXXX"})).await.unwrap(); assert!(v["has_secret"] == true && v["on"] == true && v["gift"] == 50 && v["owner"] == "某某公司" && !v.to_string().contains("right") && !a.kv("mini").to_string().contains("\"right\""), "{v}"); assert!(put(json!({"gift": -1})).await.is_err() && put(json!({"code": "公司"})).await.is_err()); assert_eq!(put(json!({"app": ""})).await.unwrap()["on"], false); tidy(d);
    }
}
