//! 听懂用户的话：从一句话里读出片种、片长、画幅、画风、语言和商品，剩下的才是故事；
//! 接了文本模型时按故事写分场分镜。用户没说过的内容只作为建议，等本人采用。
use crate::app::*;
use crate::doc::*;
use crate::relay::{self, chat as llm};
use crate::hear::{self, read, title};
use crate::{brief, lexicon, plan, who};
use axum::extract::{Json, Path as P, State};
use regex::Regex;
use serde_json::{Value, json};
use std::sync::LazyLock;

fn st<'a>(v: &'a Value, k: &str) -> &'a str { v[k].as_str().unwrap_or("").trim() }
macro_rules! re { ($n:ident, $s:expr) => { static $n: LazyLock<Regex> = LazyLock::new(|| Regex::new($s).unwrap()); } }
re!(COUNT, r"^[一两三几这那][只个款台件双把瓶盒支条部辆杯包套张种份盏块副对枚串本束箱罐袋]\s*");

const FIRST: &[(&str, &str)] = &[("drama", "conflict"), ("commerce", "product"), ("visit", "shop"), ("product", "product"), ("film", "moment"), ("bio", "era"), ("talk", "topic"), ("action", "first"), ("docu", "subject"), ("custom", "idea")];
fn bare(t: &str) -> String { t.chars().filter(|c| c.is_alphanumeric()).collect() }
/// 这句话用户真的说过
fn said(text: &str, q: &str) -> bool { let q = bare(q); q.chars().count() >= 1 && bare(text).contains(&q) }
fn known(list: &str, id: &str) -> bool { !lexicon::item(list, id).is_null() }

pub async fn ask(a: &App, u: &User, text: &str) -> Option<Value> {
    if st(&relay::conf(a), "text").is_empty() || text.trim().is_empty() { return None }
    let names = |k: &str| lexicon::CATALOG[k].as_array().into_iter().flatten().map(|x| format!("{}={}", st(x, "id"), st(x, "name"))).collect::<Vec<_>>().join("，");
    let fields = lexicon::CATALOG["types"].as_array().into_iter().flatten().map(|t| format!("{}：{}", st(t, "id"), t["fields"].as_array().into_iter().flatten().map(|f| format!("{}={}", st(f, "k"), st(f, "l"))).collect::<Vec<_>>().join("，"))).collect::<Vec<_>>().join("\n");
    llm(a, u, ("", "听懂想拍什么"), &format!("你负责听懂用户想拍什么。只记录用户说过的话；没说的设置一律留空，不要猜。quote 必须是用户原文里的连续片段。suggest 是你给的建议，最多 3 条，写具体情节或画面，不能和原话矛盾。\n片种：{}\n呈现：{}\n画风：{}\n各片种要填的内容：\n{fields}\n返回 JSON：{{\"title\":\"不超过10字的片名\",\"video_type\":\"片种编号，按内容判断\",\"duration_seconds\":0,\"aspect\":\"16:9或9:16或1:1\",\"medium\":\"\",\"style_id\":\"\",\"people\":[{{\"name\":\"名字或称呼\",\"relation\":\"\",\"features\":\"\",\"quote\":\"\"}}],\"facts\":[{{\"label\":\"地点|天气|时间|道具\",\"value\":\"\",\"quote\":\"\"}}],\"form\":[{{\"k\":\"\",\"value\":\"\",\"quote\":\"\"}}],\"suggest\":[{{\"label\":\"低点|转折|结局|画面\",\"value\":\"不超过40字\"}}]}}", names("types"), names("mediums"), names("styles")), text).await.ok()
}
pub fn add_fact(d: &mut Doc, label: &str, value: &str, quote: &str, sure: bool) {
    let (label, value) = (label.trim(), value.trim()); if label.is_empty() || value.is_empty() || value.chars().count() > 120 { return }
    if d.facts.iter().any(|f| f.label == label && (f.value == value || (sure && f.status == "confirmed" && f.value.contains(value)))) { return }
    if !sure && d.facts.iter().filter(|f| f.status == "suggested").count() >= 6 { return }
    let id = brief::next_id(d.facts.iter().map(|f| f.id.as_str()), "F"); let (s, k) = if sure { ("user", "confirmed") } else { ("ai", "suggested") };
    if sure && label == "人物" { if let Some(f) = d.facts.iter_mut().find(|f| f.label == label && f.status == "confirmed") { let mut l = who::apart(&f.value); for x in who::apart(value) { if !l.contains(&x) { l.push(x) } } f.value = who::join(&l); return } }
    d.facts.push(Fact { id, label: label.into(), value: value.into(), source: s.into(), status: k.into(), quote: quote.into() })
}
/// 模型从话里读出的人物、地点：原话里有的记下来，没有的只当建议
pub fn note(d: &mut Doc, text: &str, v: &Value) {
    // 模型不守规矩的时候（标签写成一大段话）：不记
    let fair = |f: &&Value| { let n = |k: &str| st(f, k).chars().count(); n("label") <= 12 && n("value") <= 200 };
    for f in v["facts"].as_array().into_iter().flatten().filter(fair).take(8) { add_fact(d, st(f, "label"), st(f, "value"), st(f, "quote"), said(text, st(f, "quote")) && !st(f, "quote").is_empty()) }
    for f in v["suggest"].as_array().into_iter().flatten().filter(fair).take(3) { add_fact(d, st(f, "label"), st(f, "value"), "", false) }
}
/// 整片的要求记在一起：“温馨一点；不要太煽情”
pub fn wish(d: &mut Doc, label: &str, text: &str) {
    let text = text.trim().trim_end_matches(['。', '；']); if text.is_empty() { return } match d.facts.iter_mut().find(|f| f.label == label && f.status == "confirmed") { Some(f) => if !f.value.contains(text) { f.value = format!("{}；{text}", f.value).chars().take(400).collect() }, None => { let id = brief::next_id(d.facts.iter().map(|f| f.id.as_str()), "F"); d.facts.push(Fact { id, label: label.into(), value: text.chars().take(400).collect(), source: "user".into(), status: "confirmed".into(), quote: text.chars().take(80).collect() }) } }
}
/// 这个片种有没有这一格
fn field(d: &Doc, k: &str) -> bool { lexicon::item("types", &d.video_type)["fields"].as_array().is_some_and(|l| l.iter().any(|x| x["k"] == k)) }
fn cast(d: &mut Doc, name: &str, tie: &str, look: &str) { let name: String = name.trim().chars().take(20).collect(); if name.is_empty() { return } if let Some(a) = d.actors.iter_mut().find(|a| a.name == name || a.alias.contains(&name)) { if a.relation.is_empty() { a.relation = tie.into() } if a.features.is_empty() { a.features = look.into() } return } let id = brief::next_id(d.actors.iter().map(|a| a.id.as_str()), "C"); d.actors.push(Actor { id, name, relation: tie.into(), features: look.into(), weapon_follows: true, origin: "ai".into(), ..Default::default() }) }
/// 话里说到的人都建成角色；已经有的不重复建。me：这段话里的“我”是不是片子里的人
pub fn meet(d: &mut Doc, text: &str, me: bool) { if lexicon::item("types", &d.video_type)["nopeople"] == true { return } for o in who::people(text) { if (me || o.name != "我") && !d.actors.iter().any(|a| who::same(a, &o)) { cast(d, &o.name, &o.tie, "") } } }
/// 旁白有话要说，就把旁白打开，不然没有字幕也配不了音
pub fn voice_over(d: &mut Doc) { if d.language.narrator == "off" && d.lines.iter().any(|l| l.actor_id == "narrator" && !l.text.trim().is_empty()) { d.language.narrator = "on".into() } }
/// 把一句话写进新影片，返回给用户看的“我听到的设置”
pub fn begin(d: &mut Doc, text: &str, ai: Option<&Value>) -> Vec<String> {
    let mut w = read(text); let n = Value::Null; let ai = ai.unwrap_or(&n); let mut got = vec![];
    if w.kind.is_empty() && known("types", st(ai, "video_type")) { w.kind = st(ai, "video_type").into() } d.video_type = or(&w.kind, "film"); if d.video_type == "custom" { d.custom_type = w.custom.clone() }
    if w.ms == 0 { w.ms = (ai["duration_seconds"].as_f64().unwrap_or(0.0) * 1000.0) as i64 } if (3000..=3_600_000).contains(&w.ms) { d.duration_ms = w.ms } else { w.ms = 0 }
    if w.aspect.is_empty() && ["16:9", "9:16", "1:1"].contains(&st(ai, "aspect")) { w.aspect = st(ai, "aspect").into() } if !w.aspect.is_empty() { d.aspect = w.aspect.clone() }
    if w.medium.is_empty() && known("mediums", st(ai, "medium")) { w.medium = st(ai, "medium").into() } d.medium = w.medium.clone();
    if w.style.is_empty() && known("styles", st(ai, "style_id")) && (d.medium.is_empty() || lexicon::style_fits(st(ai, "style_id"), &d.medium)) { w.style = st(ai, "style_id").into(); if d.medium.is_empty() { d.medium = lexicon::item("styles", &w.style)["mediums"][0].as_str().unwrap_or("").into() } } d.style_id = w.style.clone();
    if let Some((l, x)) = &w.lang { d.language.default = l.clone(); if !x.is_empty() { d.language.dialect = x.clone() } } d.one_take = w.one_take;
    if !w.kind.is_empty() { got.push(or(&d.custom_type, &lexicon::name_of("types", &d.video_type))) } if w.ms > 0 { got.push(format!("{} 秒", plan::sec(d.duration_ms))) } if !w.aspect.is_empty() { got.push(match d.aspect.as_str() { "9:16" => "竖屏", "1:1" => "方形", _ => "横屏" }.into()) } if !d.medium.is_empty() { got.push(lexicon::name_of("mediums", &d.medium)) } if !d.style_id.is_empty() { got.push(lexicon::name_of("styles", &d.style_id)) } if w.lang.is_some() { got.push(if d.language.default == "zh" { plan::lang_name(&d.language.dialect) } else { lexicon::name_of("langs", &d.language.default) }) } if d.one_take { got.push("一镜到底".into()) }
    d.title = Some(st(ai, "title").trim_matches(['《', '》', '“', '”', '"'])).filter(|t| w.title.is_empty() && (2..=16).contains(&t.chars().count())).map(String::from).unwrap_or_else(|| title(&w));
    let key = FIRST.iter().find(|x| x.0 == d.video_type).map(|x| x.1).unwrap_or("idea"); let mut rest = w.rest.clone(); let goods = ["commerce", "product"].contains(&d.video_type.as_str());
    // 没说“卖什么”的，第一小句就是那件东西，后面是怎么拍；模型读出来是什么的，听它的
    if w.product.is_empty() && goods && w.cuts == 0 { let own = ai["form"].as_array().into_iter().flatten().find(|f| st(f, "k") == "product" && !st(f, "value").is_empty() && said(text, st(f, "quote"))).map(|f| st(f, "value").chars().take(40).collect::<String>()); let head = rest.split(['，', '。', '；']).next().unwrap_or("").trim().to_string(); w.product = own.or_else(|| Some(COUNT.replace(&head, "").trim().to_string()).filter(|x| (2..=24).contains(&x.chars().count()) && !who::folk(x) && !x.contains(['，', '：']) && !["要", "不", "在", "把", "用"].iter().any(|k| x.starts_with(k)))).unwrap_or_default(); if !w.product.is_empty() && head.ends_with(&w.product) { rest = rest[head.len()..].trim_start_matches(['，', '。', '；']).into() } }
    // 口播：“主题：几句话”，冒号后面的就是稿子
    let script = if !w.script.is_empty() { Some(w.script.clone()) } else { (d.video_type == "talk").then(|| hear::spoken(&hear::tidy(text))).flatten() }; if !w.script.is_empty() && d.video_type != "talk" { rest = [rest, w.script.clone()].into_iter().filter(|x| !x.is_empty()).collect::<Vec<_>>().join("。") }
    if d.video_type == "talk" { if let Some(s) = &script { rest = rest.split(['，', '。', '；', '！', '？']).map(|p| p.trim().trim_start_matches('“')).take_while(|p| p.is_empty() || !s.starts_with(p)).filter(|p| !p.is_empty()).collect::<Vec<_>>().join("，") } if rest.is_empty() { rest = std::mem::take(&mut w.theme) } if let Some(s) = &script { d.form.entry("talk".into()).or_default().insert("script".into(), s.clone()); } }
    // 只说了主题、没有情节的：主题就是要拍的东西
    if rest.is_empty() && !w.theme.is_empty() && !goods { rest = std::mem::take(&mut w.theme) } let about = if script.is_some() { rest.clone() } else { w.rest.clone() };
    let fits = |k: &str| lexicon::item("types", &d.video_type)["fields"].as_array().is_some_and(|l| l.iter().any(|x| x["k"] == k)); let mut form: std::collections::BTreeMap<String, String> = Default::default(); let mut extra: Vec<String> = vec![]; let mut place: Vec<(&str, String)> = vec![];
    for (k, v) in std::mem::take(&mut w.own) { match k.as_str() { "place" => place.push(("地点", v)), "time" => place.push(("时间", v)), "demo" if d.video_type == "product" => { form.insert("must".into(), v); } _ if fits(&k) => { form.insert(k, v); } _ => extra.push(v) } }
    if !w.ending.is_empty() { let k = last_key(d); if k.is_empty() { extra.push(w.ending.clone()) } else { form.insert(k.into(), w.ending.clone()); } } if !extra.is_empty() { rest = std::iter::once(rest).chain(extra).filter(|x| !x.is_empty()).collect::<Vec<_>>().join("。") }
    let keep = |x: &str| ["不能变", "不要变", "别变", "不变", "不能改", "不要改", "别改"].iter().any(|k| x.contains(k)); if d.video_type == "product" { let (a, b): (Vec<String>, Vec<String>) = std::mem::take(&mut w.asks).into_iter().partition(|x| keep(x)); w.asks = b; if !a.is_empty() { form.insert("locked".into(), a.join("，")); } } // “颜色不能变”说的是产品
    if goods && w.cuts == 0 { if !w.product.is_empty() { form.insert("product".into(), w.product.clone()); } // 说到怎么引导、卖给谁、多少钱、哪里不能变的，放进各自那一格
        let mut own: std::collections::BTreeMap<&str, Vec<String>> = Default::default(); let shop = d.video_type == "commerce"; let money = Regex::new(r"\d\s*(?:元|块|折|毛)|包邮|满减|买一送一|优惠").unwrap(); for p in rest.split(['，', '。', '；', '\n']).map(str::trim).filter(|p| (w.product.is_empty() || !p.contains(&w.product)) && p.chars().count() > 1) { let has = |l: &[&str]| l.iter().any(|k| p.contains(k));
            let (k, x) = if shop && has(&["引导", "下单", "购买", "看详情", "点击", "点下方", "链接", "小黄车", "购物车"]) { ("cta", p) } else if let Some(x) = ["适合", "面向", "针对", "卖给"].iter().find_map(|k| p.strip_prefix(k)).filter(|x| shop && x.chars().count() > 1) { ("audience", x) } else if shop && money.is_match(p) { ("proof", p) } else if !shop && keep(p) { ("locked", p) } else if shop { ("demo", p) } else { ("must", ["一定要拍到", "必须拍到", "要拍到", "要拍", "拍到"].iter().find_map(|k| p.strip_prefix(k)).unwrap_or(p)) }; own.entry(k).or_default().push(x.into()) }
        for (k, l) in own { let v = l.join("，"); form.entry(k.into()).and_modify(|x| *x = format!("{x}，{v}")).or_insert(v); } }
    else if d.video_type == "visit" && w.cuts == 0 { let shop = form.remove("shop").or_else(|| rest.split(['，', '。']).next().map(|a| a.trim_start_matches("店名叫").trim_start_matches("店名是").trim().to_string())).unwrap_or_default(); let b = rest.split_once(['，', '。']).map_or("", |x| x.1); if !shop.is_empty() { form.insert("shop".into(), shop); } let money = |p: &&str| ["人均", "营业", "打烊", "开门", "开到"].iter().any(|k| p.contains(k)) || Regex::new(r"\d\s*(?:元|块)").unwrap().is_match(p); let l: Vec<&str> = b.split(['，', '。', '；']).map(str::trim).filter(|p| p.chars().count() > 1).collect(); let (price, l): (Vec<&str>, Vec<&str>) = l.into_iter().partition(money); if !price.is_empty() { form.insert("price".into(), price.join("，")); } if !l.is_empty() { form.insert("follow".into(), l.join("，")); } }
    else if !rest.is_empty() { form.insert(key.into(), rest); }
    d.form.entry(d.video_type.clone()).or_default().extend(form);
    // 带货、探店这类一格一项的片种，模型认出来的内容直接填到对应的格子
    if !["film", "custom", "bio", "docu"].contains(&d.video_type.as_str()) { for f in ai["form"].as_array().into_iter().flatten() { let k = st(f, "k"); if said(text, st(f, "quote")) && !st(f, "quote").is_empty() && !st(f, "value").is_empty() && field(d, k) { d.form.entry(d.video_type.clone()).or_default().entry(k.into()).or_insert_with(|| st(f, "value").into()); } } }
    for (l, v, q) in brief::facts(&about) { if d.video_type == "talk" && ["天气", "时间", "结局"].contains(&l.as_str()) { continue } /* 口播说到的“雨天”是话题，不是当天的天气 */ add_fact(d, &l, &v, &q, true) } for (l, v) in place { d.facts.retain(|f| f.label != l); add_fact(d, l, &v, &v, true) }
    for (n, t, f) in hear::roster(&w.cast) { cast(d, &n, &t, &f) } if !w.cast.is_empty() { let l: Vec<String> = d.actors.iter().map(|a| a.name.clone()).collect(); d.facts.retain(|f| f.label != "人物"); add_fact(d, "人物", &who::join(&l), &w.cast.chars().take(60).collect::<String>(), true) }
    for p in ai["people"].as_array().into_iter().flatten().take(6) { let x = st(p, "name"); if x.is_empty() || !said(text, x) { continue } add_fact(d, "人物", x, st(p, "quote"), true); if !d.actors.iter().any(|a| a.name == x) { let keep = |k: &str| if said(text, st(p, k)) { st(p, k).to_string() } else { String::new() }; cast(d, x, &keep("relation"), &keep("features")) } }
    note(d, text, ai);
    // 对着镜头讲的人：“大家好，我是做了十年装修的老李”
    if d.video_type == "talk" && d.actors.is_empty() && let Some(x) = script.as_ref().and_then(|s| who::host(s)) { cast(d, &x, "", ""); add_fact(d, "人物", &x, &x, true) }
    // 没接模型时，从规则认出的人物建角色；写了“人物：……”的，故事里另外说到的也补上
    if d.video_type != "talk" && (d.actors.is_empty() || !w.cast.is_empty()) { meet(d, &about, true) }
    if !w.theme.is_empty() { wish(d, "主题", &w.theme) } for x in &w.asks { match x.strip_prefix('给').and_then(|x| x.strip_suffix('看')).filter(|_| field(d, "audience")) { Some(who) => { d.form.entry(d.video_type.clone()).or_default().entry("audience".into()).or_insert_with(|| who.into()); } None => wish(d, "要求", x) } } if !w.subs.is_empty() { wish(d, "字幕", &w.subs) }
    if w.unclear && w.ms == 0 { got.push(format!("时长没听准，先按 {} 秒", plan::sec(d.duration_ms))) } got
}
fn or(a: &str, b: &str) -> String { if a.is_empty() { b.into() } else { a.into() } }

/// 一句话开拍：新建影片，读懂要求，再接着问还缺的
pub async fn start(u: User, a: State<S>, b: Json<Value>) -> R { crate::extra::through(start_all(u, a, b)).await }
/// 入门级的片子算哪一类：不问类型，开头那句话里就叫“短视频”
const EASY: &str = "短视频";
/// 新建时选的档。大师级就是原来的样子，不另记；入门级带着一句提示词直接开拍
pub fn graded(d: &mut Doc, level: &str, text: &str) -> Result<(), String> {
    match level {
        "master" => {} "plus" => d.level = "plus".into(),
        "entry" => { d.level = "entry".into(); d.video_type = "custom".into(); d.custom_type = EASY.into(); d.duration_ms = 10_000; d.ask = text.trim().chars().take(4000).collect(); d.last_step = "look".into(); plan::easy(d);
            // 片名取提示词的头一句，不然列表里一排“未命名影片”
            let t: String = d.ask.split(['，', '。', '！', '？', '；', '\n', ',', '.', '!', '?']).next().unwrap_or("").trim().chars().take(14).collect(); if !t.is_empty() { d.title = t } }
        _ => return Err("没有这一档。".into()),
    }
    Ok(())
}
/// 每次保存都过一遍：档位只能往上升；入门级的那副架子跟着片长和人物走
/// made：这部片下过视频的单
pub fn grade(old: &Doc, d: &mut Doc, made: bool) -> Result<(), String> {
    let rank = |l: &str| match l { "entry" => 0, "plus" => 1, _ => 2 };
    if !["", "entry", "plus", "master"].contains(&d.level.as_str()) { return Err("没有这一档。".into()) }
    if rank(&d.level) < rank(&old.level) { return Err("档位只能往上升。想用更简单的一档，请新建一部影片。".into()) }
    if d.level == "master" { d.level.clear() }
    if d.ask.chars().count() > 4000 { return Err("提示词最多 4000 字。".into()) } if d.tails.len() > 12 { return Err("后缀最多选 12 个。".into()) }
    if old.level == "entry" && d.level != "entry" {
        // 升上去以后照新一档的步骤走：还没拍过的，那一镜只是个空架子，拿掉重新排；拍过的留着，把提示词写进去。类型让他自己选
        let (text, tails) = (d.ask.trim().to_string(), d.tails.clone()); if d.timeline.is_empty() && !made && d.shots.iter().all(|s| s.still.is_empty() && !s.edited && !s.locked) { d.shots.clear() } else if let Some(s) = d.shots.first_mut() { if s.action.is_empty() { s.action = text } if s.picks.is_empty() { s.picks = tails } }
        for s in &mut d.scenes { if s.title == "画面" { s.title = if s.place.name.trim().is_empty() { "第 1 场".into() } else { s.place.name.trim().into() } } }
        if d.video_type == "custom" && d.custom_type == EASY { d.video_type.clear(); d.custom_type.clear() } if d.last_step == "look" || d.last_step == "say" { d.last_step = "type".into() }
    }
    plan::easy(d); Ok(())
}
async fn start_all(u: User, State(a): State<S>, Json(b): Json<Value>) -> R {
    let text = st(&b, "text").to_string(); if text.is_empty() { return Err(bad("先写一句想拍什么。")) } if text.chars().count() > 8000 { return Err(bad("内容较长，请新建影片后用“粘贴长文”。")) }
    // 档位填错了要说；入门级不听故事，这句话就是它的提示词
    let level = st(&b, "level"); if !["", "entry", "plus", "master"].contains(&level) { return Err(bad("没有这一档。")) }
    if level == "entry" { let mut d = Doc::blank(); graded(&mut d, level, &text).map_err(bad)?; return Ok(Json(new_project(&a.db(), &u.id, &d)?.view())) }
    let ai = ask(&a, &u, &text).await; let mut d = Doc::blank(); let got = begin(&mut d, &text, ai.as_ref()); crate::api::story_sync(&mut d); plan::hear(&mut d, &hear::tidy(&text)); if st(&b, "level") == "plus" { d.level = "plus".into() }
    let q = brief::next_question(&d); let ask = q.as_ref().map(|q| st(q, "text").to_string()).unwrap_or_else(|| "需要的内容都有了，核对右侧记录就可以进入下一步。".into()); let key = FIRST.iter().find(|x| x.0 == d.video_type).map(|x| x.1).unwrap_or("idea");
    let mut hear = if got.is_empty() { "记下了。".to_string() } else { format!("听到了：{}。不对的地方随时能改。", got.join("、")) };
    // 精品级拍不了的，头一句回话就说，不等到最后一步
    if d.level == "plus" { if ["drama", "action"].contains(&d.video_type.as_str()) { hear += &format!("{}要用大师级才能拍：继续之前请在“类型”里换一种，或者升到大师级。", lexicon::name_of("types", &d.video_type)) } if d.duration_ms > plan::cap_ms("plus") { hear += &format!("精品级最长 2 分钟，这部记的是 {} 秒：继续之前请在“时长”里改短，或者升到大师级。", plan::sec(d.duration_ms)) } } if let Some(n) = listed(&d) { hear += &format!("按你写的 {n} 段来排，次序和内容都不动。") } if !d.lines.is_empty() { hear += &format!("故事里说的 {} 句话记进台词了。", d.lines.len()) } if let Some(f) = d.facts.iter().find(|f| f.label == "要求") { hear += &format!("“{}”记成整片的要求，不单独占镜头。", f.value) } if d.facts.iter().any(|f| f.label == "字幕") { hear += "字幕的要求也记下了，成片后到“声音字幕”里逐句改，台词的语言不变。" } let o = |q: &Value| serde_json::from_value::<Vec<String>>(q["options"].clone()).unwrap_or_default();
    d.chat = vec![Msg { id: "T01".into(), role: "user".into(), text, key: key.into(), ..Default::default() }, Msg { id: "T02".into(), role: "ai".into(), text: format!("{hear}\n{ask}"), options: q.as_ref().map(o).unwrap_or_default(), key: q.as_ref().map(|q| st(q, "key").into()).unwrap_or("done".into()), ..Default::default() }];
    Ok(Json(new_project(&a.db(), &u.id, &d)?.view()))
}
/// 故事是写好镜号的脚本：一共几段
pub fn listed(d: &Doc) -> Option<usize> { if d.video_type == "talk" { return None } let k = FIRST.iter().find(|x| x.0 == d.video_type)?.1; hear::listed(&plan::answer(d, k)).map(|x| x.1.len()) }
/// 一镜一镜都写好了的脚本，不用再请模型改；只分了幕的，每一幕里还要排镜头
pub fn scripted(d: &Doc) -> Option<usize> { if d.video_type == "talk" || d.video_type == "action" && !d.events.is_empty() { return None } hear::listed(&plan::answer(d, main_key(d))).filter(|x| !x.1[0].act).map(|x| x.1.len()) }
/// 主要的那一格：故事写在这里
pub fn main_key(d: &Doc) -> &'static str { FIRST.iter().find(|x| x.0 == d.video_type).map(|x| x.1).unwrap_or("idea") }
/// 一格叫什么：最想拍的一幕、要怎么演示？
fn box_name(d: &Doc, k: &str) -> String { lexicon::item("types", &d.video_type)["fields"].as_array().into_iter().flatten().find(|f| f["k"] == k).map(|f| st(f, "l").trim_end_matches('？').to_string()).unwrap_or_default() }
/// 都问完以后补的话放哪一格：带货的是怎么演示，口播的是稿子，讲故事的是故事
fn home(d: &Doc) -> &'static str { match d.video_type.as_str() { "commerce" => "demo", "product" => "must", "visit" => "follow", "talk" if !plan::answer(d, "script").is_empty() => "script", _ => main_key(d) } }
/// 写成了一段故事：好几件事，或者够长。只有几个字的是在回答问题
pub fn tale(t: &str) -> bool { t.chars().count() >= 60 || plan::spread(t, 9).len() > 3 }
/// 整个故事都写出来了：六十个字以上，或者四句以上
pub fn told(d: &Doc) -> bool { let t = plan::answer(d, main_key(d)); !matches!(&d.video_type[..], "talk" | "commerce" | "product" | "visit") && (t.chars().count() >= 60 || t.split(['。', '！', '？', '!', '?', '\n']).filter(|x| x.chars().filter(|c| c.is_alphanumeric()).count() > 1).count() > 3) }
/// 写全了的故事最后那一句，拿来问“就停在这里吗”。太长、带引号的不引
pub fn last_line(d: &Doc) -> String { if !told(d) { return String::new() } let t = plan::answer(d, main_key(d)); let l = t.split(['。', '！', '？', '!', '?', '\n']).map(str::trim).rfind(|x| x.chars().filter(|c| c.is_alphanumeric()).count() > 1).unwrap_or(""); let s = l.rsplit(['，', '；']).next().unwrap_or(l); let s = if s.chars().count() < 5 { l } else { s }; if s.contains(['“', '”', '「', '」', '"']) || s.chars().count() > 24 { String::new() } else { s.into() } }
/// 听完一句话的结果
#[derive(Default, Debug, PartialEq)]
pub struct Heard { /** 先告诉用户的 */ pub say: String, /** 这个问题先空着 */ pub skip: bool, /** 记进故事的那部分；空的是没有新内容 */ pub rest: String, /** 该去“粘贴长文”逐条核对 */ pub paste: bool }
re!(NOD, r"^(?:好的?|好了|好吧|行|可以|可以了|没问题|没有问题|嗯+|对的?|是的?|ok|OK|Ok|okay|收到|知道了|明白了?|谢谢你?|辛苦了|继续|下一步|确认|就这样|没毛病|很好|不错|开始|生成)[。！!~～ 了吧啊哦呀，,]*$");
re!(PASS, r"^(?:没有了?|没了?|暂时没有|先没有|还没有|还没想好|没想好|想不出来?|不知道|不清楚|不确定|随便|都行|都可以|无所谓|你定|你来定|你决定|你看着办|看着办|你帮我想|帮我想|跳过|先跳过|不用了?|不需要|没什么|无|算了|(?:没有|没什么|没啥|不需要|不用|暂无|无)(?:阻碍|障碍|困难|转折|反转|悬念|结局|价格|参数|步骤|引导|要求|商品|素材|资料|采访|限制|特别的|上一集|别的|其他的?|了))[。！!~～ 了吧啊哦呢，,]*$");
re!(HELP, r"(?:怎么|如何|怎样)(?:生成|导出|下载|付费|付款|收费|充值|操作|使用|上传|保存|删除?|开始|出片|看片|改名|分享)|多少钱|多少积分|几积分|要多久|在哪(?:里|儿)?(?:看|改|下载|生成|导出|设置|点)|哪个按钮|下一步(?:做|干|点|是)什么|什么时候能好|能不能(?:导出|下载)");
re!(THINK, r"^(?:(?:嗯+|其实|就是|应该是?|大概是?|可能是?|我(?:觉得|认为|希望(?:是)?|打算|想让|想(?:的是)?))[，, ]*)+(?:(?:主角|结局|结尾|故事|阻碍|转折|反转|悬念)(?:应该|可以|大概|可能|就)*(?:是|让|为)[：:，, ]*)?");
/// 聊天里说的一句话：“改成 60 秒”是改设置，“温馨一点”是整片的要求，“不知道”是先空着，剩下的才是内容，记进该在的那一格。
/// 排好分镜以后设置不直接改（会影响现有镜头），只告诉去哪里改
pub fn heard(d: &mut Doc, text: &str, key: &str) -> Heard {
    let text = text.trim(); let quick = |say: &str, skip: bool| Heard { say: say.into(), skip, ..Default::default() }; let picked = d.chat.iter().rev().find(|m| m.role == "ai").is_some_and(|m| m.options.iter().any(|o| o == text));
    // 这个问题在表单里已经答过了，不拿聊天里的话盖掉
    let key = if !key.is_empty() && !plan::answer(d, key).is_empty() { brief::next_question(d).map(|q| st(&q, "key").to_string()).unwrap_or_default() } else { key.to_string() }; let key = &key[..];
    let words: Vec<&str> = text.split(['，', ',', '。', ' ']).filter(|x| !x.is_empty()).collect(); let all = |r: &[&Regex]| !words.is_empty() && words.iter().all(|x| r.iter().any(|r| r.is_match(x)));
    // “故事就停在……吗？”“对”：不换结局
    if !picked { if all(&[&*NOD]) { return if key == "ending" && !last_line(d).is_empty() { quick("好，就停在那里。", true) } else { Heard::default() } } if all(&[&*NOD, &*PASS]) { return if key.is_empty() { Heard::default() } else { quick("好，这一项先空着，不替你编。", true) } }
        if Regex::new(r"^(?:再|更|稍微|尽量|能不能|要|想)*(?:短|长)(?:一)?(?:点儿?|些)[吧的。]*$").unwrap().is_match(text) { return quick(&format!("要多长，直接说秒数，比如“改成 20 秒”。现在是 {} 秒。", plan::sec(d.duration_ms)), false) } if text.chars().count() <= 40 && HELP.is_match(text) && !text.contains('“') { return quick("这里只记影片的内容。操作上的事，点页面上方的“助手”问它。", false) } }
    // 一长段“角色A……角色B……”的打斗：要逐条核对谁用什么、谁打中谁，不直接记进来
    if text.chars().count() > 80 && Regex::new(r"角色\s*[A-Za-z]").unwrap().find_iter(text).count() > 2 { return Heard { paste: true, ..Default::default() } }
    let mut w = read(text); let bare = w.rest.is_empty() && w.product.is_empty() && w.script.is_empty() && w.own.is_empty() && w.ending.is_empty() && w.theme.is_empty() && w.cast.is_empty();
    // 问“讲什么”“卖什么”，答“英语”“竖屏拍摄”：说的是内容，不是设置
    let plain = picked || ["topic", "product", "subject", "shop", "audience"].contains(&key) && text.chars().count() <= 8 && !["改", "换", "要", "用", "说", "成", "秒", "分钟"].iter().any(|k| text.contains(k)) || !w.set && (w.asks.is_empty() || !hear::sure(text)) && w.subs.is_empty() && !(w.unclear && bare);
    let mut say: Vec<String> = vec![]; let free = d.shots.is_empty(); let mut rest = hear::tidy(text);
    if !plain {
        let mut got = vec![]; if w.ms > 0 && w.ms != d.duration_ms { got.push(format!("{} 秒", plan::sec(w.ms))); if free { d.duration_ms = w.ms } }
        if !w.aspect.is_empty() && w.aspect != d.aspect { got.push(match w.aspect.as_str() { "9:16" => "竖屏", "1:1" => "方形", _ => "横屏" }.into()); if free { d.aspect = w.aspect.clone() } }
        if !w.medium.is_empty() && w.medium != d.medium { got.push(lexicon::name_of("mediums", &w.medium)); if free { d.medium = w.medium.clone(); if !lexicon::style_fits(&d.style_id, &d.medium) { d.style_id.clear() } } }
        if !w.style.is_empty() && w.style != d.style_id { got.push(lexicon::name_of("styles", &w.style)); if free { d.style_id = w.style.clone() } }
        if let Some((l, x)) = &w.lang { let now = if d.language.default == "zh" { d.language.dialect.clone() } else { String::new() }; if *l != d.language.default || !x.is_empty() && *x != now { got.push(if l == "zh" { plan::lang_name(if x.is_empty() { "zh-CN" } else { x }) } else { lexicon::name_of("langs", l) }); if free { d.language.default = l.clone(); if !x.is_empty() { d.language.dialect = x.clone() } } } }
        if w.one_take && !d.one_take { got.push("一镜到底".into()); if free { d.one_take = true } } let kind = !w.kind.is_empty() && (w.kind != d.video_type || w.kind == "custom" && !w.custom.is_empty() && w.custom != d.custom_type) && bare;
        if !got.is_empty() { say.push(if free { format!("已改成{}。", got.join("、")) } else { format!("分镜已经排好了，改成{}会影响现有镜头，请到“时长”或“呈现”里确认后再改，现在还没有动。", got.join("、")) }) } else if w.set && bare && !kind && !w.unclear { say.push("现在就是这样设的，不用改。".into()) }
        if w.unclear && w.ms == 0 { say.push(format!("时长没听准，现在是 {} 秒，直接说“改成 60 秒”就行。", plan::sec(d.duration_ms))) } if kind { say.push(format!("想换成{}，请到“类型”那一步选，已经写的内容不会丢。", if w.custom.is_empty() { lexicon::name_of("types", &w.kind) } else { format!("“{}”", w.custom) })) }
        if !w.asks.is_empty() { for x in &w.asks { wish(d, "要求", x) } say.push(format!("“{}”记成整片的要求{}。", w.asks.join("；"), if free { "" } else { "，会写进发给模型的文字，镜头不用重排" })) } if !w.subs.is_empty() { wish(d, "字幕", &w.subs); say.push("字幕的要求记下了，成片后到“声音字幕”里逐句改，台词的语言不变。".into()) }
        rest = if bare { String::new() } else if !w.rest.is_empty() { std::mem::take(&mut w.rest) } else { [std::mem::take(&mut w.product), std::mem::take(&mut w.script)].concat() };
    } else if w.cuts > 0 { rest = std::mem::take(&mut w.rest) }
    // 写了标签的，各归各的格
    if w.cuts > 0 || !w.own.is_empty() || !w.cast.is_empty() || !w.ending.is_empty() || !w.title.is_empty() && text.contains(['：', ':']) {
        if !w.title.is_empty() { d.title = title(&w) } let mut more = vec![]; for (k, v) in std::mem::take(&mut w.own) { match k.as_str() { "place" => add_fact(d, "地点", &v, &v, true), "time" => add_fact(d, "时间", &v, &v, true), _ if field(d, &k) => { d.form.entry(d.video_type.clone()).or_default().insert(k, v); } _ => more.push(v) } }
        if !w.ending.is_empty() { let k = last_key(d); if k.is_empty() { more.push(w.ending.clone()) } else { d.form.entry(d.video_type.clone()).or_default().insert(k.into(), w.ending.clone()); } } for (n, t, f) in hear::roster(&w.cast) { cast(d, &n, &t, &f); add_fact(d, "人物", &n, &w.cast, true) }
        if plain { rest = w.rest.clone() } if !more.is_empty() { rest = std::iter::once(rest).chain(more).filter(|x| !x.is_empty()).collect::<Vec<_>>().join("。") } if !w.theme.is_empty() { wish(d, "主题", &w.theme) }
    }
    let rest = rest.trim().to_string(); if rest.is_empty() { return Heard { say: say.concat(), ..Default::default() } }
    // 记到哪一格：写好镜号的脚本、整段的故事就是故事，不管这会儿在问什么；口播里整段的是稿子
    let main = main_key(d); let ty = d.video_type.clone(); let story = !["commerce", "product", "visit", "talk"].contains(&ty.as_str()); let mut skip = false; let old = |d: &Doc, k: &str| plan::answer(d, k);
    let whole = story && (w.cuts > 0 || tale(&rest) && key != main && !tale(&old(d, main))); let script = ty == "talk" && key != "script" && old(d, "script").is_empty() && (rest.chars().count() >= 60 || rest.chars().filter(|c| "。！？!?\n".contains(*c)).count() >= 3);
    let at = if whole { main } else if script { "script" } else if key.is_empty() { home(d) } else { key }.to_string(); let was = old(d, &at); let mut kept = rest.clone();
    if whole { skip = !key.is_empty() && key != main && key != last_key(d); if let Some(n) = listed(d).filter(|_| w.cuts > 0) { say.push(format!("原来那份 {n} 段的脚本换成这一份。")) } kept = join_tale(d, &was, &rest, w.cuts > 0); say.push(if w.cuts > 0 { format!("按你写的 {} 段来排，次序和内容都不动。", w.cuts) } else { format!("这一段记在“{}”里，会一件事一镜地排开。", box_name(d, &at)) }) }
    else if key.is_empty() { // 都问完了又补的话，接在原来的后面，说清楚放在了哪里
        if let Some((_, c, ..)) = Some(&was).filter(|_| story).and_then(|x| hear::listed(x)) { let n = c.len() + 1; let l = &c.last().unwrap().name; if c.iter().any(|x| x.to > 0) && !l.contains(['镜', '幕', '场']) { say.push("你的脚本是按时间写的，要加一段，请到“主线”里连时间一起写上。".into()); return Heard { say: say.concat(), ..Default::default() } } kept = format!("{was}\n{}{}", if l.contains('幕') { format!("第{n}幕：") } else if l.contains('场') { format!("第{n}场：") } else if l.contains('镜') { format!("镜头{n}：") } else { format!("{n}. ") }, rest.replace('\n', "，")) }
        else if !was.is_empty() { kept = if was.contains(&rest) { was.clone() } else { format!("{}{}{rest}", was.trim_end_matches(['。', '，']), if was.trim_end().ends_with(['！', '？', '!', '?', '”']) { "" } else if ["demo", "must", "follow"].contains(&&at[..]) && !was.contains('。') { "，" } else { "。" }) } } say.push(format!("记在“{}”里了。", box_name(d, &at))) }
    else if at != main && !["script", "topic"].contains(&&at[..]) { let x = THINK.replace(&rest, "").into_owned(); if x.chars().count() > 1 { kept = x } }
    d.form.entry(ty.clone()).or_default().insert(at.clone(), kept); if !free { say.push("分镜已经排好了，要拍进去，请到“主线”点“重新排分镜”。".into()) }
    // 人物、地点记下来；已经定了的地点天气，不因为顺口提到别处就换掉
    let change = ["改", "换", "不对", "不是", "应该是", "地点", "天气"].iter().any(|k| text.contains(k)); for (l, v, q) in brief::facts(&rest) { if ty == "talk" && ["天气", "时间", "结局"].contains(&l.as_str()) || ["audience", "topic", "script"].contains(&&at[..]) && l != "人物" { continue } match d.facts.iter().position(|f| f.label == l && f.status == "confirmed") { Some(i) if l != "人物" => if l == "结局" || change { (d.facts[i].value, d.facts[i].quote) = (v, q) }, _ => add_fact(d, &l, &v, &q, true) } }
    // 新说到的人建成角色；“我”只在讲自己的故事里算
    if ty != "talk" && at != "audience" { meet(d, &rest, whole || at == main) }
    Heard { say: say.concat(), skip, rest, paste: false }
}
/// 已经写过一点、又来了整段故事：短的那句是主题，长的接在前面；写好镜号的脚本换掉原来的
fn join_tale(d: &mut Doc, was: &str, now: &str, cuts: bool) -> String { if was.is_empty() || now.contains(was) { return now.into() } if was.contains(now) { return was.into() } if hear::listed(was).is_some() && cuts { return now.into() } if cuts || was.chars().count() <= 24 { wish(d, "主题", was); return now.into() } format!("{}。{now}", was.trim_end_matches('。')) }
/// 粘贴长文里核对过的一项，写进该在的那一格
pub fn put(d: &mut Doc, key: &str, label: &str, value: &str, more: &str) {
    let ty = d.video_type.clone(); let set = |d: &mut Doc, k: &str, v: String| { d.form.entry(ty.clone()).or_default().insert(k.into(), v); };
    match key {
        "kind" => { let (id, name) = more.split_once(':').unwrap_or((more, "")); if id == "custom" { d.custom_type = name.into() } if !known("types", id) || id == ty { return } let old = plan::answer(d, main_key(d)); d.video_type = id.into(); let k = main_key(d); if !old.is_empty() && plan::answer(d, k).is_empty() { d.form.entry(id.into()).or_default().insert(k.into(), old); } }
        "title" => d.title = value.chars().take(20).collect(), "lang" => { let (l, x) = more.split_once('/').unwrap_or((more, "")); d.language.default = l.into(); if !x.is_empty() { d.language.dialect = x.into() } } "one_take" => d.one_take = true,
        "person" => for (n, t, f) in hear::roster(value) { cast(d, &n, &t, &f); add_fact(d, "人物", &n, value, true) },
        "story" => { let k = main_key(d); let was = plan::answer(d, k); let t = join_tale(d, &was, value, hear::listed(value).is_some()); set(d, k, t); for (l, v, q) in brief::facts(value) { if l == "人物" || !d.facts.iter().any(|f| f.label == l && f.status == "confirmed") { add_fact(d, &l, &v, &q, true) } } meet(d, value, true) }
        "script" => { if ty != "talk" { return put(d, "story", label, value, more) } set(d, "script", value.into()) } "ending" => { let k = last_key(d); if k.is_empty() { wish(d, "结尾", value) } else { set(d, k, value.into()) } }
        "own" => if field(d, more) { set(d, more, value.into()) } else { wish(d, label, value) }, "wish" => wish(d, "要求", value), "subs" => wish(d, "字幕", value), "theme" => wish(d, "主题", value), "fact" => add_fact(d, label, value, value, true),
        "scene" => { let f = brief::facts(value); let name = f.iter().find(|x| x.0 == "地点").map(|x| x.1.clone()).unwrap_or_else(|| value.split(['，', '。']).next().unwrap_or("").chars().take(8).collect()); if d.scenes.is_empty() { d.scenes.push(Scene { id: "S01".into(), title: "主场景".into(), end_ms: d.duration_ms, ..Default::default() }) } let p = &mut d.scenes[0].place; if p.name.is_empty() { p.name = name } if !p.desc.contains(value) { p.desc = [&p.desc[..], value].into_iter().filter(|x| !x.is_empty()).collect::<Vec<_>>().join("。") } for (l, v, q) in f { if l != "人物" { add_fact(d, &l, &v, &q, true) } } }
        _ => {}
    }
    crate::api::story_sync(d)
}
/// 又改成不采用：放进去的拿出来
pub fn take_back(d: &mut Doc, key: &str, value: &str, more: &str) { let k = match key { "story" => main_key(d), "script" => "script", "ending" => last_key(d), "own" => more, "wish" | "subs" | "theme" => { let l = match key { "wish" => "要求", "subs" => "字幕", _ => "主题" }; for f in d.facts.iter_mut().filter(|f| f.label == l) { f.value = f.value.split('；').filter(|x| *x != value.trim_end_matches(['。', '；'])).collect::<Vec<_>>().join("；") } d.facts.retain(|f| !f.value.is_empty()); return } _ => return }; let ty = d.video_type.clone(); if let Some(m) = d.form.get_mut(&ty) { if m.get(k).is_some_and(|x| x == value) { m.remove(k); } } crate::api::story_sync(d) }
/// 结尾写在哪一格
fn last_key(d: &Doc) -> &'static str { match d.video_type.as_str() { "film" => "ending", "drama" => "hook", "bio" => "today", "docu" | "custom" => "end", "action" => "final", _ => "" } }

// ---------------------------------------------------------------- 文本模型写分镜
fn clip(v: &Value, k: &str, n: usize) -> String { st(v, k).chars().take(n).collect() }
fn shot_of(d: &Doc, v: &Value, scene: &str, n: usize) -> Shot {
    // 改过名字的，模型照着原来的故事写了旧名字，也认得
    let who: Vec<String> = d.actors.iter().filter(|a| !a.name.is_empty() && v["actors"].as_array().is_some_and(|l| l.iter().filter_map(|x| x.as_str()).map(str::trim).filter(|x| !x.is_empty()).any(|x| x.contains(&a.name) || a.name.contains(x) || a.alias.iter().any(|o| o == x) || !who::hits(d, x).is_empty() && who::hits(d, x).iter().any(|h| d.actors[h.k].id == a.id)))).map(|a| a.id.clone()).collect(); let act = clip(v, "action", 600);
    Shot { id: format!("{scene}-H{n:02}"), scene_id: scene.into(), title: or(&clip(v, "title", 12), &plan::short(&act, 8)), actors: who, action: act, camera: clip(v, "camera", 200), light: clip(v, "light", 200), sound: clip(v, "sound", 200), state_out: clip(v, "state_out", 200), ..Default::default() }
}
const SHOTS: &str = "\"shots\":[{\"title\":\"不超过8字\",\"seconds\":6,\"action\":\"这一镜看得见的动作和画面\",\"actors\":[\"出镜人物\"],\"camera\":\"景别和运镜\",\"light\":\"\",\"sound\":\"环境声和动作声\",\"state_out\":\"结束时人物位置和状态\"}]";
/// 按故事写整部片的分场分镜。only 只写指定的场次；分场表改过时，场次和内容以表为准
pub async fn direct(a: &App, u: &User, film: &str, d: &Doc, only: &[String]) -> Result<(Vec<Scene>, Vec<Shot>), String> {
    let total = d.duration_ms; let rule = "只用用户给的人物和事实，不替用户添加人物、商品参数和结局。情节跟着故事往前走，前后有因果；每一镜都写具体看得见的画面，不写空话，不重复别的镜头。单镜 2 到 12 秒。引号里的台词不改。";
    let fixed: Vec<&Scene> = if !only.is_empty() { d.scenes.iter().filter(|s| only.contains(&s.id)).collect() } else if d.scenes.iter().any(|s| s.edited && !s.event.trim().is_empty()) { d.scenes.iter().collect() } else { vec![] };
    let keep: Vec<String> = d.shots.iter().filter(|s| s.locked || s.edited).map(|s| format!("{}：{}", s.id, s.action)).collect(); let kept = if keep.is_empty() { String::new() } else { format!("\n用户已经定稿的镜头，编号位置和内容都保留，前后要接得上：\n{}", keep.join("\n")) };
    if !fixed.is_empty() {
        let len = |s: &Scene| if only.is_empty() { s.end_ms - s.start_ms } else { s.end_ms - s.start_ms };
        let table: Vec<Value> = fixed.iter().map(|s| json!({"id": s.id, "title": s.title, "seconds": len(s) as f64 / 1000.0, "event": s.event, "carry": s.carry, "place": s.place.name})).collect();
        let v = llm(a, u, (film, "写分镜"), &format!("你是分镜导演。场次已经由用户定好，逐场写分镜，不增删场次、不改场次内容。{rule}返回 JSON：{{\"scenes\":[{{\"id\":\"场次编号\",{SHOTS}}}]}}"), &format!("{}\n\n场次：{}{kept}", plan::asked(d), json!(table))).await?;
        let mut shots = vec![]; let mut scenes = d.scenes.clone(); let l = v["scenes"].as_array().ok_or("它的回答里没有分镜")?;
        for s in &mut scenes {
            if !fixed.iter().any(|f| f.id == s.id) { shots.extend(d.shots.iter().filter(|x| x.scene_id == s.id).cloned()); continue }
            let g = l.iter().find(|x| x["id"] == s.id.as_str()).and_then(|x| x["shots"].as_array()).filter(|x| !x.is_empty()).ok_or("有场次没有写分镜")?; let n = g.len().min(((s.end_ms - s.start_ms) / 1000).max(1) as usize).min(20);
            let mut mine: Vec<Shot> = g.iter().take(n).enumerate().map(|(i, x)| shot_of(d, x, &s.id, i + 1)).collect(); if mine.iter().any(|x| x.action.is_empty()) { return Err("有镜头没写画面".into()) }
            let w: Vec<i64> = g.iter().take(n).map(|x| (x["seconds"].as_f64().unwrap_or(6.0).clamp(1.0, 30.0) * 10.0) as i64).collect(); let mut t = s.start_ms; for (x, l) in mine.iter_mut().zip(plan::split(s.end_ms - s.start_ms, &w)) { x.start_ms = t; t += l; x.end_ms = t } if !s.carry.trim().is_empty() { mine.last_mut().unwrap().state_out = s.carry.trim().into() } s.planned = plan::told(s); shots.extend(mine);
        }
        let w: Vec<i64> = shots.iter().map(|s| ((s.end_ms - s.start_ms) / 100).max(1)).collect(); if only.is_empty() { return Ok(plan::adopt_story(d, scenes, shots, &w)) }
        let base = Doc { scenes: scenes.clone(), ..d.clone() }; plan::tag(d, &mut shots, false); let mut shots = plan::keep_own(d, plan::cap(&base, shots, plan::SHOT_MAX), true); plan::relink(d, &mut shots); return Ok((scenes, shots))
    }
    // 四分钟以上一次写不完：先让它排分场，每场再按内容排镜头
    let big = total > 240_000; let secs = total / 1000; let want = if big { format!("只写分场大纲，{} 到 {} 场，各场 seconds 相加等于 {secs}。返回 JSON：{{\"scenes\":[{{\"title\":\"不超过8字\",\"seconds\":30,\"event\":\"这场发生的事，50 到 120 字，写清先后动作\",\"carry\":\"下一场要接住什么\",\"place\":\"地点\"}}]}}", (secs / 90).clamp(4, 16), (secs / 40).clamp(6, 30)) } else { format!("{}，共 {} 镜左右，所有 seconds 相加等于 {secs}。返回 JSON：{{\"scenes\":[{{\"title\":\"不超过8字\",\"event\":\"这场发生的事\",\"carry\":\"下一场要接住什么\",\"place\":\"地点\",{SHOTS}}}]}}", if total > 60_000 { format!("分 {} 到 {} 场", (secs / 40).clamp(3, 6), (secs / 20).clamp(4, 9)) } else { "地点不变就只写 1 场".into() }, (secs / 7).clamp(1, 40)) };
    let v = llm(a, u, (film, "写分镜"), &format!("你是分镜导演。把用户的故事写成可以直接拍的分镜。{rule}{want}"), &format!("{}{kept}", plan::asked(d).replace(&format!("{} 镜时长相加", d.shots.len()), "各镜时长相加"))).await?; // 现有几镜不算数，要几镜看上面那句
    let l = v["scenes"].as_array().filter(|l| !l.is_empty()).ok_or("它的回答里没有分镜")?; let base = d.scenes.first().cloned().unwrap_or_default(); let (mut scenes, mut shots, mut w) = (vec![], vec![], vec![]); let cap = (total / 1000).max(1) as usize;
    for (i, x) in l.iter().take(30).enumerate() {
        let id = format!("S{:02}", i + 1); let me = d.scene(&id).cloned(); let mut s = Scene { id: id.clone(), title: or(&clip(x, "title", 12), &format!("第 {} 场", i + 1)), event: clip(x, "event", 400), carry: clip(x, "carry", 200), edited: false, ..me.clone().unwrap_or(Scene { place: if l.len() == 1 { base.place.clone() } else { Place::default() }, env: base.env.clone(), ..Default::default() }) };
        if s.place.name.is_empty() { s.place.name = clip(x, "place", 20) } if s.event.is_empty() { return Err("有场次没写内容".into()) }
        if big { s.edited = true; w.push((x["seconds"].as_f64().unwrap_or(30.0).max(5.0) * 10.0) as i64) } else { let g = x["shots"].as_array().filter(|g| !g.is_empty()).ok_or("有场次没有写分镜")?; for (k, y) in g.iter().enumerate() { if shots.len() >= cap { break } let z = shot_of(d, y, &id, k + 1); if z.action.is_empty() { return Err("有镜头没写画面".into()) } shots.push(z); w.push((y["seconds"].as_f64().unwrap_or(6.0).clamp(1.0, 30.0) * 10.0) as i64) } }
        scenes.push(s);
    }
    if big { let mut t = 0; for (s, x) in scenes.iter_mut().zip(plan::split(total, &w)) { s.start_ms = t; t += x; s.end_ms = t } let (mut sc, sh) = plan::propose(&Doc { scenes, ..d.clone() }); for s in &mut sc { s.edited = false } return Ok((sc, sh)) }
    scenes.retain(|s| shots.iter().any(|x| x.scene_id == s.id)); Ok(plan::adopt_story(d, scenes, shots, &w))
}

// ---------------------------------------------------------------- 片种交付物
fn deliver(d: &Doc) -> String { or(st(lexicon::item("types", &d.video_type), "deliver"), "创作要求") }
/// 不靠模型也能给的那一份：只整理已经填过的内容，缺的写“待补”
pub fn sheet(d: &Doc) -> String {
    let f = |k: &str| or(&plan::answer(d, k), "（待补）"); let has = |k: &str| !plan::answer(d, k).is_empty(); let checks = d.checks.get(&d.video_type).cloned().unwrap_or_default();
    let shots = |t: &str| if d.shots.is_empty() { String::new() } else { format!("\n\n【{t}】\n{}", d.shots.iter().enumerate().map(|(i, s)| format!("{}. {}–{}　{}　{}", i + 1, plan::tc(s.start_ms), plan::tc(s.end_ms), s.action.trim_end_matches('。'), s.camera)).collect::<Vec<_>>().join("\n")) };
    match d.video_type.as_str() {
        "commerce" => format!("【开场】\n对着{}说：平时会遇到什么不方便，先把这个场景拍出来。\n\n【演示】\n商品：{}\n动作：{}\n\n【卖点】\n{}\n\n【结尾】\n{}", f("audience"), f("product"), f("demo"), if has("proof") { f("proof") } else { "没有核对过的参数或价格，先不说数字。".into() }, or(&plan::answer(d, "cta"), "点下方查看详情")),
        "visit" => format!("【进店顺序】\n1. 门头和招牌：{}\n2. 跟着走进去：{}\n3. 招牌体验：{}\n4. 收尾信息：{}\n\n【实拍清单】\n{}\n\n【拍之前要核对】\n{}", f("shop"), f("follow"), f("signature"), if has("price") { f("price") } else { "价格和营业时间待核对，先留空".into() }, if checks.is_empty() { "□ 门头\n□ 环境\n□ 招牌菜特写\n□ 试吃反应".into() } else { checks.iter().map(|c| format!("□ {c}")).collect::<Vec<_>>().join("\n") }, if has("price") { "已填的价格和营业时间，开拍当天再问一次店家。" } else { "店名写法、营业时间、价格，以及能不能进后厨拍。" }),
        "product" => format!("【展示角度】\n产品：{}\n□ 正面全貌\n□ 侧面轮廓\n□ {}\n\n【操作步骤】\n{}\n\n【不能变的地方】\n{}{}", f("product"), f("must"), if has("steps") { plan::spread(&plan::answer(d, "steps").replace(['，', '、'], "。"), 9).iter().enumerate().map(|(i, x)| format!("{}. {x}", i + 1)).collect::<Vec<_>>().join("\n") } else { "没有需要演示的操作。".into() }, or(&plan::answer(d, "locked"), "颜色、比例和标志按产品图"), shots("分镜")),
        "bio" => { let when = Regex::new(r"(?:19|20)\d{2}\s*年?|[一二三四五六七八九十\d]+岁|[五六七八九]十年代").unwrap(); format!("【年代与事件】\n{}\n\n【怎么拍】\n{}", [("起点", "era"), ("不能忘的事", "keep"), ("转折", "turning"), ("今天", "today")].iter().filter(|(_, k)| has(k)).map(|(l, k)| { let x = f(k); format!("{}　{l}：{x}", when.find(&x).map(|m| m.as_str().to_string()).unwrap_or_else(|| "年代待核对".into())) }).collect::<Vec<_>>().join("\n"), or(&plan::answer(d, "fact_mode"), "只按事实")) }
        "talk" => { let l: Vec<String> = plan::script_lines(d).unwrap_or_else(|| d.lines.clone()).iter().filter(|l| l.from == "script").map(|l| format!("{}　{}", plan::tc(l.start_ms), l.text)).collect(); format!("【口播稿】\n{}\n\n【机位】\n{}{}", if l.is_empty() { format!("主题：{}\n（还没有原稿）", f("topic")) } else { l.join("\n") }, or(&plan::answer(d, "camera_mode"), "固定机位"), if checks.is_empty() { String::new() } else { format!("，{}", checks.join("，")) }) }
        "docu" => { let who = plan::answer(d, "subject"); let who = or(who.split(['，', '。']).next().unwrap_or(""), "你"); format!("【拍摄提纲】\n1. 记录对象：{}\n2. 要弄明白的事：{}\n3. 已有素材：{}\n4. 收尾画面：{}\n\n【采访问题】\n1. 先请{who}介绍一下自己，平常的一天怎么过？\n2. 这件事是从什么时候开始的？\n3. {}\n4. 有没有哪一次差点坚持不下去？\n5. 哪些照片、物件或人能说明这段经历？\n\n【要核对】\n年份、地名、人名和数字，没有依据的先不写进片子。", f("subject"), f("question"), or(&plan::answer(d, "evidence"), "还没有"), or(&plan::answer(d, "end"), "待定"), if has("question") { format!("{}？", f("question").trim_end_matches(['？', '?', '。'])) } else { "最想让别人明白的是什么？".into() }) }
        "drama" => { let ch: Vec<String> = d.scenes.iter().flat_map(|s| s.changes.iter().map(move |c| format!("{}：{} → {}（因为{}）", d.name_of(&c.actor_id), or(&c.before, "—"), or(&c.after, "—"), or(&c.event, "—")))).collect(); format!("【本集提纲】\n上一集停在：{}\n1. 冲突：{}\n2. 反转：{}\n3. 悬念：{}{}\n\n【人物变化】\n{}", or(&plan::answer(d, "last_end"), "第一集"), f("conflict"), f("twist"), f("hook"), if checks.iter().any(|c| c == "带货植入") { format!("\n植入：{}", f("ad")) } else { String::new() }, if ch.is_empty() { "到“变化”那一步记录谁在哪一场变了。".into() } else { ch.join("\n") }) }
        "action" => format!("【动作顺序】\n{}{}", if d.events.is_empty() { format!("1. {}\n2. {}\n3. {}", f("first"), f("turn"), f("final")) } else { d.events.iter().enumerate().map(|(i, e)| format!("{}. {}{}{}{}", i + 1, e.text, if e.at_ms >= 0 { format!("　第 {} 秒起", plan::sec(e.at_ms)) } else { String::new() }, if e.duration_ms > 0 { format!("　持续 {} 秒", plan::sec(e.duration_ms)) } else { String::new() }, if e.result.is_empty() { String::new() } else { format!("　{}", e.result) })).collect::<Vec<_>>().join("\n") }, shots("时间表")),
        "film" => { let s = &d.story; format!("【故事方向】\n{}{}", [("想做的事", &s.goal), ("阻碍", &s.obstacle), ("低点", &s.low), ("转折", &s.turn), ("最想拍好的瞬间", &s.moment), ("结尾", &s.ending)].iter().filter(|x| !x.1.is_empty()).map(|(l, x)| format!("{l}：{x}")).collect::<Vec<_>>().join("\n"), shots("关键画面")) }
        _ => plan::brief(d),
    }
}
/// 请文本模型写：sheet 是片种交付物，script 是口播稿
pub async fn write(u: User, a: State<S>, id: P<String>, b: Json<Value>) -> R { crate::extra::through(write_all(u, a, id, b)).await }
async fn write_all(u: User, State(a): State<S>, P(id): P<String>, Json(b): Json<Value>) -> R {
    let d = a.project(&u, &id)?.doc; if st(&relay::conf(&a), "text").is_empty() { return Err(err(422, "no_text", "还没有选用文本模型，可以自己写。", json!({}))) } let what = st(&b, "what");
    let sys = match what { "script" => format!("你是口播撰稿人。按主题写一篇能直接念的中文口播稿，口语、短句，全篇约 {} 字，不编造数据和经历，不写画面说明。返回 JSON：{{\"text\":\"\"}}", d.duration_ms * 38 / 10_000), "sheet" => format!("你是影片策划。写出“{}”。只用下面资料里的事实，参数、价格、年份没有依据就写“待核对”。分小节，小节名用【】，每行一条。返回 JSON：{{\"text\":\"\"}}", deliver(&d)), _ => return Err(bad("不知道要写什么。")) };
    let v = llm(&a, &u, (&id, if what == "script" { "写口播稿" } else { "写交付稿" }), &sys, &format!("{}\n\n现有整理：\n{}{}", plan::asked(&d), sheet(&d), if st(&b, "note").is_empty() { String::new() } else { format!("\n\n补充要求：{}", st(&b, "note")) })).await.map_err(|e| err(502, "text", format!("没有写成：{e}"), json!({})))?;
    let t = st(&v, "text"); if t.is_empty() { return Err(err(502, "text", "模型没有写出内容，请再试一次。", json!({}))) } Ok(Json(json!({"text": t})))
}
/// 短剧接着上一集拍：带来人物、造型、道具，以及选中的场景和结尾
pub async fn follow(u: User, State(a): State<S>, P(id): P<String>, Json(b): Json<Value>) -> R {
    let prev = a.project(&u, st(&b, "prev"))?.doc; if st(&b, "prev") == id { return Err(bad("不能接自己。")) } let want = |k: &str| b[k] != false;
    let p = a.edit(&u.id, &id, |d| {
        d.prev = st(&b, "prev").into(); let form = d.form.entry("drama".into()).or_default(); let end = prev.shots.last().map(|s| s.action.clone()).filter(|x| !x.is_empty()).or(Some(prev.story.ending.clone())).filter(|x| !x.is_empty()).or_else(|| prev.form.get("drama").and_then(|f| f.get("hook")).cloned()).unwrap_or_default(); if !end.is_empty() { form.insert("last_end".into(), end); }
        if want("actors") { for x in &prev.actors { if d.actors.iter().any(|y| y.name == x.name) { continue } let mut n = x.clone(); let old = n.id.clone(); n.id = brief::next_id(d.actors.iter().map(|y| y.id.as_str()), "C"); n.wear.retain(|w| w.scope != "only"); if let Some(w) = n.wear.last().cloned() { n.wear = vec![Wear { scope: "all".into(), scene_id: String::new(), ..w }] } if n.fx_source == old { n.fx_source = n.id.clone() } for pr in prev.props.iter().filter(|p| p.owner == old) { let pid = brief::next_id(d.props.iter().map(|p| p.id.as_str()), "P"); d.props.push(Prop { id: pid, owner: n.id.clone(), ..pr.clone() }) } d.actors.push(n) } }
        if want("places") { if let Some(s) = prev.scenes.last() { if d.scenes.is_empty() { d.scenes.push(Scene { id: "S01".into(), title: s.title.clone(), end_ms: d.duration_ms, place: s.place.clone(), env: s.env.clone(), ..Default::default() }) } else if d.scenes[0].place.name.is_empty() { d.scenes[0].place = s.place.clone(); d.scenes[0].env = s.env.clone() } } }
        d.medium = or(&d.medium, &prev.medium); d.style_id = or(&d.style_id, &prev.style_id); if d.shots.is_empty() { d.aspect = prev.aspect.clone(); d.language = Language { rates: prev.language.rates.clone(), ..prev.language.clone() } }
        let c = d.checks.entry("drama".into()).or_default(); for (k, n) in [("actors", "复用角色"), ("places", "沿用场景")] { if want(k) && !c.iter().any(|x| x == n) { c.push(n.into()) } }
    })?;
    // 上一集的图片归本人所有，两部片可以共用；彻底删除上一集前会提示哪里在用
    Ok(Json(p.view()))
}

#[cfg(test)]
mod tests {
    use super::*;
    /// 档位只能往上升；入门级的那一镜跟着片长走；升上去以后空架子拿掉、类型重新选，提示词留着；拍过的那一镜留下
    #[test] fn a_level_only_goes_up() {
        let (a, _dir) = crate::app::tests::app(); let u = create_user(&a, "boss", "12345678", true, true).unwrap();
        let mut d = Doc::blank(); graded(&mut d, "entry", "海边日出").unwrap(); assert!(graded(&mut Doc::blank(), "gold", "").is_err()); let p = new_project(&a.db(), &u, &d).unwrap(); let id = p.id.clone();
        let put = |seq: i64, patch: Value| crate::app::patch(&mut a.db(), &u, &id, seq, &patch, &json!({}));
        let (q, _, more) = put(p.seq, json!({"duration_ms": 20_000, "ask": "海边日出，海鸥飞过", "tails": [lexicon::pick("逆光")]})).unwrap(); assert!(more && q.doc.shots[0].end_ms == 20_000 && q.doc.ask == "海边日出，海鸥飞过" && q.doc.tails.len() == 1);
        assert!(put(q.seq, json!({"level": "gold"})).is_err()); assert!(put(q.seq, json!({"ask": "字".repeat(4001)})).is_err());
        let (r, _, _) = put(q.seq, json!({"level": "plus"})).unwrap(); assert_eq!((r.doc.level.as_str(), r.doc.shots.len(), r.doc.video_type.as_str(), r.doc.ask.as_str(), r.doc.last_step.as_str(), r.doc.duration_ms), ("plus", 0, "", "海边日出，海鸥飞过", "type", 20_000));
        assert!(format!("{:?}", put(r.seq, json!({"level": "entry"})).err().unwrap()).contains("只能往上升"));
        let (s, _, _) = put(r.seq, json!({"level": "master"})).unwrap(); assert_eq!(s.doc.level, ""); assert!(put(s.seq, json!({"level": "plus"})).is_err());
        // 下过单、还没排进粗剪就升：那一镜也留着，选过的后缀跟过去；“画面”那一场改叫第 1 场
        let mut d = Doc::blank(); graded(&mut d, "entry", "海边日出，一只海鸥飞过").unwrap(); assert_eq!(d.title, "海边日出"); d.tails = vec![lexicon::pick("逆光")]; let old = d.clone(); d.level = "plus".into(); grade(&old, &mut d, true).unwrap(); assert_eq!((d.shots.len(), d.shots[0].action.as_str(), d.shots[0].picks.len(), d.scenes[0].title.as_str()), (1, "海边日出，一只海鸥飞过", 1, "第 1 场"));
        let mut d = old.clone(); d.level = "plus".into(); grade(&old, &mut d, false).unwrap(); assert!(d.shots.is_empty());
        // 拍过了再升：那一镜留着，提示词写进去
        let mut d = Doc::blank(); graded(&mut d, "entry", "雨夜码头").unwrap(); d.timeline.push(Clip { id: "K1".into(), ..Default::default() }); let p = new_project(&a.db(), &u, &d).unwrap(); let id = p.id.clone();
        let (t, _, _) = crate::app::patch(&mut a.db(), &u, &id, p.seq, &json!({"level": "master"}), &json!({})).unwrap(); assert_eq!((t.doc.shots.len(), t.doc.shots[0].action.as_str(), t.doc.level.as_str()), (1, "雨夜码头", ""));
    }
    #[test]
    fn settings_in_one_line() {
        let w = read("拍一条 30 秒的竖屏带货视频，卖一只银色保温杯，要 2D 动画，说粤语");
        assert_eq!((w.kind.as_str(), w.ms, w.aspect.as_str(), w.medium.as_str(), w.product.as_str()), ("commerce", 30000, "9:16", "2d", "银色保温杯")); assert_eq!(w.lang, Some(("zh".into(), "yue".into()))); assert_eq!(title(&w), "银色保温杯");
        let w = read("帮我拍一个外卖员在暴雨里送最后一单的一分半钟微电影，港风"); assert_eq!((w.kind.as_str(), w.ms, w.style.as_str(), w.medium.as_str()), ("film", 90000, "hkneon", "live"), "{w:?}"); assert!(w.rest.contains("外卖员在暴雨里送最后一单") && !w.rest.contains("微电影"), "{}", w.rest);
        let w = read("做一部 16:9 的纪录片，记录村里最后一位撑船人"); assert_eq!((w.kind.as_str(), w.aspect.as_str()), ("docu", "16:9")); assert!(w.rest.contains("撑船人"));
    }
    /// 故事里只说到一处的，分段拍也知道在哪里；不止一处的留给人选，不拿第一处套全片；分了场的一场一场看
    #[test] fn every_part_knows_where_it_is() {
        let make = |t: &str| { let mut d = Doc::blank(); begin(&mut d, t, None); crate::api::story_sync(&mut d); (d.scenes, d.shots) = plan::propose(&d); d }; let at = |d: &Doc| d.scenes.iter().map(|s| s.place.name.clone()).collect::<Vec<_>>().join("｜"); let said = |d: &Doc| { let id = d.shots.last().unwrap().id.clone(); plan::part(d, &[id], 0, d.duration_ms) };
        let d = make("傍晚下着大雨，林川在码头送妹妹。30秒"); assert_eq!(at(&d), "码头"); let t = said(&d); assert!(t.contains("场景\n码头，") && t.contains("暴雨") && t.contains("傍晚"), "{t}");
        let d = make("清晨他出门，中午在工地吃盒饭，傍晚回到家里。45秒"); assert_eq!(at(&d), ""); assert!(!d.shots.iter().any(|s| s.filler && s.action.contains("工地")) && d.scenes[0].env.is_empty());
        let mut d = make("第一天下雨，小满在旧书店没等到他。第二天放晴，店主递给她一封信。第三天她离开了小城。3分钟"); let l: Vec<String> = d.scenes.iter().map(|s| s.place.name.clone()).collect(); assert!(l.contains(&"旧书店".to_string()) && l.last().unwrap().is_empty(), "{l:?}"); assert!(!said(&d).contains("旧书店")); let b = plan::brief(&d); let b = b.split("【场景与环境】").nth(1).unwrap().split("【").next().unwrap(); assert!(b.contains("旧书店") && !b.contains('雨'), "{b}");
        // 他自己定的不动；同一处配好的图，重排以后还在
        let k = d.scenes.iter().position(|s| s.place.name == "旧书店").unwrap(); d.scenes[k].place.asset = "ast_x".into(); d.scenes[0].place = Place { name: "站台".into(), ..Default::default() }; (d.scenes, d.shots) = plan::propose(&d); assert_eq!((d.scenes[0].place.name.as_str(), d.scenes[k].place.asset.as_str()), ("站台", "ast_x"));
    }
    #[test]
    fn story_words_are_not_settings() {
        for t in ["他在站台等了三分钟，她说英语说得很好。", "雨夜，末班船开走前，他终于把相机还给了她。", "剑客在云海之上，等一个不会来的对手。", "外婆的面馆明天关门，今晚来了最后一位客人。"] { let w = read(t); assert_eq!((w.kind.as_str(), w.ms, w.aspect.as_str(), w.medium.as_str(), w.lang.is_none()), ("", 0, "", "", true), "{t} {w:?}"); assert_eq!(bare(&w.rest), bare(t)) }
    }
    /// 故事讲完整了的，不再问“什么挡住了主角”；没有人的片子不问主角；“故事就停在……吗”答“对”就停在那里
    #[test]
    fn questions_fit_the_story() {
        let make = |t: &str| { let mut d = Doc::blank(); begin(&mut d, t, None); crate::api::story_sync(&mut d); plan::hear(&mut d, t); d }; let q = |d: &Doc| brief::next_question(d).unwrap_or_default();
        let mut d = make("外婆的面馆明天就要拆了。小满下班赶过来，外婆还是给她下了一碗阳春面。小满低头吃面，眼泪掉进汤里。外婆把店里最后一双筷子包好，塞进她的包里。60秒"); let x = q(&d); assert_eq!((st(&x, "key"), x["optional"] == true), ("ending", true)); assert!(st(&x, "text").starts_with("故事就停在“") && st(&x, "text").contains("塞进她的包里"), "{x}"); assert_eq!(x["options"][0], "小满还在等外婆"); assert!(!brief::endings(&d, 0).is_empty());
        let h = heard(&mut d, "对", "ending"); assert!(h.skip && h.say == "好，就停在那里。" && h.rest.is_empty()); let story = plan::answer(&d, "moment"); let h = heard(&mut d, "她把筷子摆回店里", "ending"); assert!(!h.skip); assert_eq!((plan::answer(&d, "ending"), plan::answer(&d, "moment")), ("她把筷子摆回店里".into(), story));
        let d = make("清晨的雪山，云从山谷里慢慢升起来，太阳照亮了山顶。20秒"); let x = q(&d); assert_eq!((st(&x, "key"), st(&x, "text")), ("ending", "最后停在哪个画面？")); assert_eq!(x["options"][0], "镜头慢慢拉远"); assert!(d.actors.is_empty());
        // 只有一句话的，照样一项项问；写好镜号的不问
        let d = make("一个男孩在等一封信"); assert_eq!(st(&q(&d), "key"), "goal"); let d = make("镜头1：男孩站在邮筒前。镜头2：邮递员骑车经过。"); assert!(brief::next_question(&d).is_none());
    }
    /// 聊天里的一句话：答应、不知道、改设置、整片的要求、故事，各是各的；问完以后补的话接进故事，新说到的人建成角色
    #[test]
    fn chat_answers_go_where_they_belong() {
        let make = |t: &str| { let mut d = Doc::blank(); begin(&mut d, t, None); crate::api::story_sync(&mut d); plan::hear(&mut d, t); d }; let start = "老周在修相机，一个女孩抱着旧相机跑进店里";
        let mut d = make(start); let h = heard(&mut d, "不知道", "goal"); assert!(h.skip && h.rest.is_empty() && h.say.contains("空着")); assert!(plan::answer(&d, "goal").is_empty());
        let h = heard(&mut d, "改成60秒", "goal"); assert_eq!((d.duration_ms, h.rest.as_str(), plan::answer(&d, "goal").as_str()), (60000, "", "")); assert!(h.say.contains("60 秒"), "{}", h.say);
        let h = heard(&mut d, "温馨一点", "goal"); assert!(h.rest.is_empty() && plan::answer(&d, "goal").is_empty()); assert!(d.facts.iter().any(|f| f.label == "要求" && f.value.contains("温馨一点")), "{:?}", d.facts); let h = heard(&mut d, "要英文字幕", "goal"); assert!(h.rest.is_empty()); assert_eq!(d.language.default, "zh"); assert!(d.facts.iter().any(|f| f.label == "字幕" && f.value.contains("英文")), "{:?}", d.facts);
        // 问目标，答了一整段故事：进故事那一格，不塞进“想做的事”
        let all = "女孩问老周还能不能修。老周打开后盖，发现里面夹着一张旧照片。女孩认出照片上是外婆。老周什么也没说，把相机推了回去。"; let h = heard(&mut d, all, "goal"); assert!(plan::answer(&d, "goal").is_empty() && plan::answer(&d, "moment").contains("夹着一张旧照片"), "{:?}　{}", d.form, h.say);
        // 都问完了又补的话
        let h = heard(&mut d, "最后老周用自己那台相机的零件换了上去", ""); assert!(plan::answer(&d, "moment").contains("零件换了上去"), "{:?}", d.form); assert!(h.say.contains("记在"), "{}", h.say); heard(&mut d, "女孩的哥哥冲进来，说：“别修了，跟我回家。”", ""); assert!(d.actors.iter().any(|a| a.name.contains("哥哥") || a.relation.contains("哥哥")), "{:?}", d.actors.iter().map(|a| (&a.name, &a.relation)).collect::<Vec<_>>());
        // 对话里贴来写好镜号的脚本：换成照脚本排
        let mut d = make(start); let h = heard(&mut d, "镜头1：老周低头修相机，5秒。镜头2：女孩推门进来，5秒。镜头3：两人对视，5秒。", "goal"); assert_eq!(listed(&d), Some(3), "{:?}", d.form); assert!(h.say.contains("3 段"), "{}", h.say);
    }
    /// 引号里的话一个字不动；空格当逗号用；给谁拍的、拍一段什么的；“个人传记”“一分半钟”去得干净；“他说”这么短的也是故事
    #[test]
    fn the_first_sentence_is_heard_whole() {
        for (t, rest) in [("竖屏短剧一分钟，她掀开头纱，冷笑着说：“你是谁？”", "她掀开头纱，冷笑着说：“你是谁？”"), ("老师问：“谁来回答？”小雪站起来说：“我来。”30秒", "老师问：“谁来回答？”小雪站起来说：“我来。”"), ("她说：“我要拍一个60秒的竖屏短片。”然后走了", "她说：“我要拍一个60秒的竖屏短片。”然后走了"), ("“快跑！”他说，然后转身。", "“快跑！”他说，然后转身"),
            ("3D 国漫风格 45秒 少年在悬崖边练剑", "少年在悬崖边练剑"), ("40秒 竖屏 女孩在便利店打工 半夜来了一个客人", "女孩在便利店打工，半夜来了一个客人"), ("给我女儿拍一个生日短片，她喜欢恐龙，30秒", "我女儿的生日，她喜欢恐龙"), ("拍一段海边日出，20秒", "海边日出"), ("一条关于外婆的短片，她在村口等我", "外婆，她在村口等我"),
            ("爷爷进木工坊学艺，想拍成个人传记", "爷爷进木工坊学艺"), ("帮我拍一个外卖员送最后一单的一分半钟微电影", "外卖员送最后一单"), ("赛博朋克风格，女侦探追一个机器人", "女侦探追一个机器人"), ("拍一个 30 秒的竖屏短片，猫在屋顶上走", "猫在屋顶上走"), ("给女儿做饭的短片，她在旁边看", "给女儿做饭，她在旁边看"), ("给女儿做饭，她在旁边看", "给女儿做饭，她在旁边看"), ("做一个梦，梦里全是海", "做一个梦，梦里全是海"), ("a cat walks on the roof at night 30秒", "a cat walks on the roof at night"), ("把外婆的菜谱拍成一支短片，30秒", "外婆的菜谱"), ("想把那年夏天拍成一部微电影，我们在海边认识", "那年夏天，我们在海边认识")] { assert_eq!(read(t).rest, rest, "{t}") }
        let w = read("3D 国漫风格 45秒 少年在悬崖边练剑"); assert_eq!((w.style.as_str(), w.medium.as_str(), w.ms), ("guoman3d", "3d", 45000)); let w = read("她说：“我要拍一个60秒的竖屏短片。”然后走了"); assert_eq!((w.ms, w.aspect.as_str(), w.kind.as_str()), (0, "", "")); assert_eq!(read("帮我拍一个外卖员送最后一单的一分半钟微电影").ms, 90000);
        assert_eq!(title(&read("那天她说：“你为什么不回来？”他没有回答")), "她说：你为什么不回来"); assert_eq!(title(&read("赛博朋克风格，女侦探在霓虹街头追一个机器人")), "女侦探在霓虹街头追一个机器人"); assert_eq!(read("卖台灯，护眼的那种").product, "台灯");
    }
    /// 说到怎么拍、卖给谁、怎么引导、哪里不能变、人均多少的，放进各自的格子；口播“主题：几句话”，后面的是稿子，稿子里的地方和天气不是片子里的
    #[test]
    fn each_answer_goes_to_its_own_box() {
        let make = |t: &str| { let mut d = Doc::blank(); begin(&mut d, t, None); d }; let f = |d: &Doc| d.form[&d.video_type].iter().map(|(k, v)| format!("{k}={v}")).collect::<Vec<_>>().join("；");
        assert_eq!(f(&make("拍一个15秒的广告，卖一款蓝牙耳机，主打降噪，适合通勤，点击下方链接购买")), "audience=通勤；cta=点击下方链接购买；demo=主打降噪；product=蓝牙耳机"); assert_eq!(f(&make("15秒产品广告，银色机械手表，在黑色背景里慢慢转动")), "demo=在黑色背景里慢慢转动；product=银色机械手表");
        assert_eq!(f(&make("做个30秒的产品视频，一台复古胶片相机，要拍到过片扳手，颜色不能变")), "locked=颜色不能变；must=过片扳手；product=复古胶片相机"); assert_eq!(f(&make("拍一条小红书探店，巷口面馆，跟着师傅看一碗面怎样出锅，人均25元")), "follow=跟着师傅看一碗面怎样出锅；price=人均25元；shop=巷口面馆");
        let d = make("40秒口播，聊聊为什么要早睡：睡得好，记性才好。晚上十一点以前关灯，手机放到客厅。下雨天也一样。"); assert_eq!(f(&d), "script=睡得好，记性才好。晚上十一点以前关灯，手机放到客厅。下雨天也一样。；topic=聊聊为什么要早睡"); assert!(d.facts.is_empty(), "{:?}", d.facts); assert_eq!(make("口播一分钟，教新手怎么拍雨天").form["talk"]["topic"], "教新手怎么拍雨天");
        for (t, want) in [("16:9 口播，教新手怎么拍雨天。要自然一点。语速慢一点，别太快了。", None), ("时长：40秒\n类型：口播\n文案：大家好，我是老周。今天讲怎么拍雨天。先把快门调慢。竖屏，30秒。", Some("大家好，我是老周。今天讲怎么拍雨天。先把快门调慢。")), ("口播：“为什么要早睡？因为睡得好，记性才好。今晚就试试。”", Some("为什么要早睡？因为睡得好，记性才好。今晚就试试。"))] { assert_eq!(make(t).form["talk"].get("script").map(|x| x.as_str()), want, "{t}") }
        let mut d = make("口播30秒，为什么要早睡？"); (d.scenes, d.shots) = plan::propose(&d); assert!(d.shots.iter().all(|s| s.action.contains("镜头")), "{:?}", d.shots.iter().map(|s| &s.action).collect::<Vec<_>>());
    }
    /// 故事里有人开口的话：写明是谁说的进台词表，排好镜头跟到那一镜；看不出是谁的不猜，检查里问；招牌、书名、外号不是台词
    #[test]
    fn what_people_say_becomes_lines() {
        let make = |t: &str| { let mut d = Doc::blank(); begin(&mut d, t, None); crate::api::story_sync(&mut d); plan::hear(&mut d, t); d }; let l = |d: &Doc| d.lines.iter().map(|l| format!("{}：{}", d.name_of(&l.actor_id), l.text)).collect::<Vec<_>>();
        for (t, want) in [("老师问：“谁来回答？”小雪站起来说：“我来。”", vec!["老师：谁来回答？", "小雪：我来。"]), ("“你终于来了。”老周说，他把钥匙放在桌上。", vec!["老周：你终于来了。"]), ("老板娘喊：“慢走啊！”客人回头笑了笑。", vec!["老板娘：慢走啊！"]), ("林川在码头等船。他低声说：“再等等。”", vec!["林川：再等等。"]),
            ("林川跑到码头，招牌上写着“老周面馆”。", vec![]), ("老周知道“再见”是什么意思。", vec![]), ("林川在读小说“白夜行”。", vec![]), ("林川在码头等船。有人喊：“开船了！”", vec![]), ("小雨和阿强在吵架，她说：“走吧。”", vec![]), ("老周对小雨说：“坐。”", vec!["老周：坐。"]), ("林晚说“我回来了。”他说：“你是谁？”", vec!["林晚：我回来了。"]), ("林晚推开门说：“有人吗？”她又喊：“出来！”", vec!["林晚：有人吗？", "林晚：出来！"]), ("林川说：“走吧。”他看了看表，说：“来不及了。”", vec!["林川：走吧。", "林川：来不及了。"]), ("小雨回头，对老周说：“我不坐。”", vec!["小雨：我不坐。"])] { assert_eq!(l(&make(t)), want, "{t}") }
        assert_eq!(l(&make("小雨和阿强在天台吵架，小雨说：“我不想再等了。”阿强低着头，说：“对不起。”")), ["小雨：我不想再等了。", "阿强：对不起。"]);
        let mut d = make("小雨和阿强在天台吵架，小雨说：“我不想再等了。”楼下有人喊：“对不起。”"); assert!(!plan::brief(&d).contains("0 至 2 秒") && plan::check(&d).iter().any(|i| i.kind == "say" && i.title.contains("对不起"))); assert!(!plan::check(&d).iter().any(|i| i.kind == "line"), "还没排镜头，不查时间");
        (d.scenes, d.shots) = plan::propose(&d); plan::seat(&mut d); let s = d.shots.iter().find(|s| s.start_ms <= d.lines[0].start_ms && d.lines[0].end_ms <= s.end_ms).unwrap(); assert!(s.action.contains("我不想再等了"), "{s:?}");
        let i = plan::check(&d).into_iter().find(|i| i.kind == "say").unwrap(); let n: Vec<Line> = serde_json::from_value(i.options.iter().find(|o| o.label == "是阿强说的").unwrap().patch["lines"].clone()).unwrap(); d.lines = n; let s = d.shots.iter().find(|s| s.start_ms <= d.lines[1].start_ms && d.lines[1].end_ms <= s.end_ms).unwrap(); assert!(s.action.contains("对不起")); assert!(!plan::check(&d).iter().any(|i| i.kind == "say"));
        // 画面里写着有人说话，就不说“不加对白”
        let end = |d: &Doc| plan::prompts(d).1.lines().last().unwrap().to_string(); assert!(end(&d).ends_with("台词保留原词。")); d.lines.clear(); assert!(end(&d).ends_with("只说画面里写到的话，不加别的对白。")); for s in &mut d.shots { s.action = "他站着".into() } assert!(end(&d).ends_with("不加对白。") && !end(&d).contains("只说"));
    }
    /// 认人：称呼后面跟着的名字；叫“小雨”的不是天气；“我爷爷”不是我也在；两个剑客是两个人；半句“雨停的时候”不单独成一镜
    #[test]
    fn who_and_what_the_rules_can_see() {
        let f = |t: &str| brief::facts(t).into_iter().map(|x| format!("{}={}", x.0, x.1)).collect::<Vec<_>>().join("；");
        for (t, want) in [("婚礼当天新娘林晚发现新郎换了人", "人物=林晚和新郎"), ("小雨和阿强在天台吵架", "人物=小雨和阿强；地点=天台"), ("小雨停了，妹妹回家", "人物=妹妹；天气=小雨"), ("我爷爷十七岁学艺", "人物=爷爷"), ("我去码头送妹妹", "人物=我和妹妹；地点=码头"), ("妹妹说：“我晚上在车站等你。”", "人物=妹妹"), ("两个剑客在竹林里对决", "人物=剑客甲和剑客乙；地点=竹林"), ("叶子从树上落下，江水往东流", ""), ("她穿着雪白的裙子", ""), ("医生高兴地说没事了", "人物=医生"), ("老师向他挥手", "人物=老师"), ("两个小时后，船开走了", "")] { assert_eq!(f(t), want, "{t}") }
        assert_eq!(plan::spread("陈默在旧书店等一个不会来的人，雨停的时候，他把那本书放回架子上走了", 6), ["陈默在旧书店等一个不会来的人", "雨停的时候，他把那本书放回架子上走了"]); assert_eq!(plan::spread("老师问：“谁来回答？”小雪站起来说：“我来。”", 6), ["老师问：“谁来回答？”", "小雪站起来说：“我来。”"]); assert_eq!(plan::spread("“你是谁？”她问。没有人回答", 6), ["“你是谁？”她问", "没有人回答"]);
        let make = |t: &str| { let mut d = Doc::blank(); begin(&mut d, t, None); crate::api::story_sync(&mut d); (d.scenes, d.shots) = plan::propose(&d); d }; let all = |d: &Doc| d.shots.iter().map(|s| format!("{}｜{}", s.action, s.camera)).collect::<Vec<_>>().join("\n");
        let d = make("拍一段海边日出，浪花拍在礁石上，海鸥飞过，20秒"); assert!(!all(&d).contains("画面里的人") && !all(&d).contains("表情"), "{}", all(&d)); let d = make("15秒产品广告，银色机械手表，在黑色背景里慢慢转动"); assert!(!all(&d).contains("表情") && !d.shots[0].action.contains("换一个角度"), "{}", all(&d));
        let d = make("两个剑客在竹林里对决，30秒"); let s = d.shots.iter().find(|s| s.action.contains("两个剑客")).unwrap(); assert_eq!(s.actors.len(), 2);
    }
    #[test]
    fn storyboard_follows_the_story() {
        let make = |t: &str| { let mut d = Doc::blank(); begin(&mut d, t, None); crate::api::story_sync(&mut d); (d.scenes, d.shots) = plan::propose(&d); d };
        let a = make("外婆的面馆明天关门，今晚来了最后一位客人。"); let b = make("一只橘猫走失三天，回家时带着一座城市的秘密。");
        let t = |d: &Doc| d.shots.iter().map(|s| s.action.clone()).collect::<Vec<_>>().join("|"); assert!(t(&a).contains("外婆的面馆明天关门") && t(&a).contains("今晚来了最后一位客人") && t(&b).contains("橘猫走失三天"), "{}", t(&a));
        assert!(!t(&a).contains("以为已经来不及") && a.actors.iter().any(|x| x.name == "外婆"));
        for d in [&a, &b] { let l: std::collections::BTreeSet<_> = d.shots.iter().map(|s| &s.action).collect(); assert_eq!(l.len(), d.shots.len(), "不重复"); assert_eq!(d.shots.last().unwrap().end_ms, d.duration_ms) }
        let c = make("拍一条 30 秒的竖屏带货视频，卖一只银色保温杯"); assert!(plan::prompts(&c).1.contains("银色保温杯") && c.shots.iter().any(|s| s.action.contains("银色保温杯")));
    }
    #[test]
    fn every_type_fits_fifteen_seconds() {
        for t in lexicon::CATALOG["types"].as_array().unwrap() { for ms in [30000, 45000, 60000, 180000] {
            let mut d = Doc::blank(); d.video_type = st(t, "id").into(); d.duration_ms = ms; let f = d.form.entry(d.video_type.clone()).or_default(); for x in t["fields"].as_array().unwrap() { let v = or(st(x, "ph"), "一段内容"); f.insert(st(x, "k").into(), v); } crate::api::story_sync(&mut d);
            if let Some(l) = plan::script_lines(&d) { d.lines = l } (d.scenes, d.shots) = plan::propose(&d);
            assert!(d.shots.iter().all(|s| s.end_ms - s.start_ms <= 15000 && s.end_ms > s.start_ms), "{} {ms} {:?}", d.video_type, d.shots.iter().map(|s| s.end_ms - s.start_ms).collect::<Vec<_>>()); assert_eq!(d.shots.last().unwrap().end_ms, ms); assert!(d.shots.windows(2).all(|w| w[0].end_ms == w[1].start_ms));
            let u: std::collections::BTreeSet<_> = d.shots.iter().map(|s| &s.id).collect(); assert_eq!(u.len(), d.shots.len());
        } }
    }
    #[test]
    fn script_becomes_lines_and_edits_survive() {
        let mut d = Doc::blank(); d.video_type = "talk".into(); d.form.entry("talk".into()).or_default().insert("script".into(), "大家好。今天教大家用相机记录雨天。先把快门调慢，再找一盏路灯！".into());
        d.lines = plan::script_lines(&d).unwrap(); (d.scenes, d.shots) = plan::propose(&d); assert_eq!(d.lines.len(), 3); assert!(plan::prompts(&d).1.contains("今天教大家用相机记录雨天")); assert!(plan::script_lines(&d).is_none());
        let mut d = Doc::blank(); d.video_type = "film".into(); d.duration_ms = 180000; d.story.goal = "林川去码头送妹妹。".into(); (d.scenes, d.shots) = plan::propose(&d);
        d.scenes[1].event = "桥断了，他只好游过去。上岸时鞋丢了一只。".into(); d.scenes[1].carry = "湿透的外套".into(); d.scenes[1].edited = true; assert!(plan::check(&d).iter().any(|i| i.kind == "scene"));
        d.shots[0].action = "我自己写的第一镜".into(); d.shots[0].edited = true; (d.scenes, d.shots) = plan::propose(&d);
        let t: String = d.shots.iter().map(|s| s.action.clone() + "|" + &s.state_out).collect(); assert!(t.contains("游过去") && t.contains("鞋丢了一只") && t.contains("湿透的外套") && t.contains("我自己写的第一镜"), "{t}"); assert!(!plan::check(&d).iter().any(|i| i.kind == "scene"));
    }
    /// 写分镜要等一会儿，也花了积分：这期间内容改过，写好的照样用上，改过的样子另留一版；人关掉了网页，也照样用上
    #[tokio::test(flavor = "multi_thread", worker_threads = 3)] async fn a_paid_storyboard_is_never_thrown_away() {
        // 假的模型等这边改完了才回话：不靠固定的几百毫秒，机器再忙也一样
        static SAY: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false); use std::sync::atomic::Ordering::Relaxed;
        use crate::app::tests::{app, relay, until}; use axum::extract::State; let (a, d) = app(); let u = create_user(&a, "boss", "12345678", true, true).unwrap();
        let mut doc = Doc::blank(); doc.video_type = "film".into(); doc.medium = "2d".into(); doc.style_id = "ink".into(); doc.duration_ms = 8000; doc.shots = vec![]; doc.story.ending = "他上了船".into(); doc.form.insert("film".into(), ["goal", "obstacle", "moment", "ending", "idea"].map(|k| (k.to_string(), "他在码头等船".to_string())).into_iter().collect()); let id = new_project(&a.db(), &u, &doc).unwrap().id;
        let got = relay(&a, json!([{"id": "gpt", "name": "GPT", "modality": "text", "managed_pricing": {"base_points": 1}}]), |k, _| { for _ in 0..1200 { if k.is_empty() || SAY.load(Relaxed) { break } std::thread::sleep(std::time::Duration::from_millis(25)) } (200, json!({"choices": [{"message": {"content": "{\"scenes\":[{\"title\":\"码头\",\"event\":\"他等船\",\"shots\":[{\"title\":\"a\",\"action\":\"他站着\",\"seconds\":4},{\"title\":\"b\",\"action\":\"船来了\",\"seconds\":4}]}]}"}}]})) }).await; let mut c = a.kv("relay"); c["text"] = json!("gpt"); a.set_kv("relay", &c).unwrap();
        let me = || User { id: u.clone(), name: "boss".into(), admin: true, points: 0 }; let go = || crate::api::plans(me(), State(a.clone()), axum::Json(json!({"project_id": id, "ai": true}))); let asked = || got.lock().unwrap().iter().filter(|x| !x.0.is_empty()).count(); let film = || a.project(&me(), &id).unwrap().doc; let kept = || a.db().query_row("SELECT count(*) FROM versions WHERE note='重排分镜之前'", [], |r| r.get::<_, i64>(0)).unwrap();
        let t = tokio::spawn(go()); until(30, || asked() == 1).await; a.edit(&u, &id, |d| { d.form.get_mut("film").unwrap().insert("idea".into(), "他没有等到船".into()); }).unwrap(); SAY.store(true, Relaxed); let v = t.await.unwrap().unwrap().0; assert!(v["note"].as_str().unwrap().contains("又改过内容"), "{}", v["note"]); assert_eq!((film().shots.len(), film().shots[0].action.as_str(), film().form["film"]["idea"].as_str(), kept()), (2, "他站着", "他没有等到船", 1));
        SAY.store(false, Relaxed); a.edit(&u, &id, |d| d.shots.clear()).unwrap(); let t = tokio::spawn(go()); until(30, || asked() == 2).await; t.abort(); SAY.store(true, Relaxed); until(30, || film().shots.len() == 2).await; let _ = std::fs::remove_dir_all(d);
    }
}
