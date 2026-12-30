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
/// 以前的新手版不问做什么视频，一律记成这个
const EASY: [&str; 2] = ["短片", "短视频"];
/// 片名取故事里头一个像话的短句（“傍晚，父亲关掉……”取后半句，不取“傍晚”），不然列表里一排“未命名影片”
pub(crate) fn named(ask: &str) -> String {
    let l: Vec<&str> = ask.split(['，', '。', '！', '？', '；', '\n', ',', '.', '!', '?']).map(str::trim).filter(|x| !x.is_empty()).collect();
    let t: String = l.iter().take(4).find(|x| x.chars().count() >= 4).map_or_else(|| l.iter().take(2).copied().collect::<Vec<_>>().join("，"), |x| x.to_string()); if t.is_empty() { Doc::blank().title } else if t.chars().count() > 14 { format!("{}…", t.chars().take(13).collect::<String>()) } else { t }
}
/// 新建时选的档。大师版就是原来的样子，不另记；新手版可以带着一句故事来
pub fn graded(d: &mut Doc, level: &str, text: &str) -> Result<(), String> {
    match level {
        "master" => {} "plus" => d.level = "plus".into(),
        "entry" => { d.level = "entry".into(); d.duration_ms = 10_000; d.ask = text.trim().chars().take(4000).collect(); d.last_step = "kind".into(); d.title = named(&d.ask); plan::easy(d) }
        _ => return Err("没有这一版。".into()),
    }
    Ok(())
}
/// 拍过的新手版升上去：写明的台词直接进台词表，配音、字幕马上能做。说话人照名字对上，没有这个人就加一个；旁白归旁白，口播都是那一个人说的；没写谁说的，片里只有一个人就是他，不然留给他选。时间先一句挨一句排，照念多久估
fn spoken(d: &mut Doc, talk: &[crate::polish::Line]) {
    let (mut at, solo) = (0, d.video_type == "talk");
    for x in talk {
        let (who, t) = (&x.who, &x.words); let id = if who == crate::polish::NARRATOR { "narrator".into() } else if let Some(a) = d.actors.iter().find(|a| !who.is_empty() && a.name.trim() == who) { a.id.clone() } else if solo || who.is_empty() { match &d.actors[..] { [a] => a.id.clone(), [a, ..] if solo => a.id.clone(), [] if solo => "narrator".into(), _ => String::new() } } else { let id = crate::brief::next_id(d.actors.iter().map(|a| a.id.as_str()), "C"); d.actors.push(Actor { id: id.clone(), name: who.clone(), ..Default::default() }); if let Some(s) = d.shots.first_mut() { s.actors.push(id.clone()) } id };
        let mut l = plan::new_line(d, &id, t, at, at); let end = (at + crate::speech::estimate(d, &l).ms.max(600)).min(d.duration_ms); l.start_ms = at.min((d.duration_ms - 500).max(0)); l.end_ms = end.max(l.start_ms + 300); at = end + 200; d.lines.push(l);
    }
    voice_over(d);
}
/// 升上去以后，故事后面接着台词，最多这么长：故事 4000 字、台词 2000 字都放得下，也没有超过对话里一次能说的
const CARRY: usize = 8000;
/// 每次保存都过一遍：只能往上换；新手版的那副架子跟着片长和人物走，片名跟着故事走，他自己改过名的不动
/// made：这部片下过视频的单
pub fn grade(old: &Doc, d: &mut Doc, made: bool) -> Result<(), String> {
    let rank = |l: &str| match l { "entry" => 0, "plus" => 1, _ => 2 };
    if !["", "entry", "plus", "master"].contains(&d.level.as_str()) { return Err("没有这一版。".into()) }
    if rank(&d.level) < rank(&old.level) { return Err("只能往上换。想用更简单的一版，请新建一部影片。".into()) }
    if d.level == "master" { d.level.clear() }
    if d.ask.chars().count() > if d.level == "entry" { 4000 } else { CARRY } { return Err("故事最多写 4000 字。".into()) } if d.talk.text.chars().count() > 2000 { return Err("台词最多写 2000 字。".into()) }
    { let mut had = std::collections::HashSet::new(); d.words.retain(|w| !crate::lexicon::easy_word(w).is_null() && had.insert(w.clone())); } if d.level == "entry" && d.ask != old.ask && d.title == old.title && old.title == named(&old.ask) { d.title = named(&d.ask) }
    // 换了一种视频，人物图能放几张跟着变；连人物图一起存来的（换回以前那一次），照存来的
    if d.level == "entry" && d.video_type != old.video_type && d.actors == old.actors { plan::easy_seats(d) }
    // 新手版的风格是哪一类（真人、2D、3D）是定死的：只改了风格的，跟着对上
    if d.level == "entry" && let Some(m) = crate::lexicon::easy_medium(&d.style_id) { d.medium = m.into() }
    if old.level == "entry" && d.level != "entry" {
        // 升上去以后照新一档的步骤走：勾的画面提示记成整片的要求。拍过的，那一镜留着，故事写进镜头，台词进台词表；还没拍过的，那一镜只是个空架子，拿掉重新排，台词接在故事后面，口播的进稿子那一格。人物图、环境图本来就在角色和场景里
        let filmed = made || !d.timeline.is_empty() || d.shots.iter().any(|s| !s.still.is_empty() || s.edited || s.locked); let talk: Vec<crate::polish::Line> = d.talk.lines().iter().map(|l| crate::polish::speaker(l, d)).filter(|x| !x.words.is_empty()).collect(); let listed = filmed && d.lines.is_empty();
        if d.video_type == "talk" && !filmed && !talk.is_empty() { let (f, ask) = (d.form.entry("talk".into()).or_default(), d.ask.trim().to_string()); f.insert("script".into(), talk.iter().map(|x| x.words.as_str()).collect::<Vec<_>>().join("\n")); if !ask.is_empty() { f.insert("topic".into(), ask); } }
        else if !listed && !talk.is_empty() { let l: Vec<String> = talk.iter().map(|x| match (x.who.as_str(), x.lead.as_str()) { ("", "") => format!("“{}”", x.words), ("", w) | (w @ crate::polish::NARRATOR, _) => format!("{w}：“{}”", x.words), (w, _) => format!("{w}说：“{}”", x.words) }).collect(); d.ask = format!("{}\n{}", d.ask.trim(), l.join("\n")).trim().chars().take(CARRY).collect() }
        let w: Vec<&str> = plan::easy_words(d).iter().map(|w| w.0).collect(); if !w.is_empty() { let w = format!("画面里要有{}", w.join("、")); wish(d, "要求", &w) } d.words.clear(); d.talk = Default::default();
        let text = d.ask.trim().to_string(); if !filmed { d.shots.clear() } else { if let Some(s) = d.shots.first_mut() && s.action.is_empty() { s.action = text } if listed { spoken(d, &talk) } } d.actors.iter_mut().for_each(|a| a.aside = false); /* 拍好的片子里人已经在说话了：先用它自己的声音，不催着再配一遍 */ if d.timeline.iter().any(|c| !c.asset.is_empty()) { d.audio.source = "orig".into() }
        for s in &mut d.scenes { if s.title == "画面" { s.title = if s.place.name.trim().is_empty() { "第 1 场".into() } else { s.place.name.trim().into() } } }
        if d.video_type == "custom" && EASY.contains(&d.custom_type.as_str()) { d.video_type.clear(); d.custom_type.clear() } if ["kind", "look", "say", "film"].contains(&d.last_step.as_str()) { d.last_step = "type".into() }
    }
    plan::easy(d); Ok(())
}
async fn start_all(u: User, State(a): State<S>, Json(b): Json<Value>) -> R {
    let text = st(&b, "text").to_string(); if text.is_empty() { return Err(bad("先写一句想拍什么。")) } if text.chars().count() > 8000 { return Err(bad("内容较长，请新建影片后用“粘贴长文”。")) }
    // 档位填错了要说；新手版不聊故事，这句话原样记下
    let level = st(&b, "level"); if !["", "entry", "plus", "master"].contains(&level) { return Err(bad("没有这一版。")) }
    if level == "entry" { let mut d = Doc::blank(); graded(&mut d, level, &text).map_err(bad)?; return Ok(Json(new_project(&a.db(), &u.id, &d)?.view())) }
    let ai = ask(&a, &u, &text).await; let mut d = Doc::blank(); let got = begin(&mut d, &text, ai.as_ref()); crate::api::story_sync(&mut d); plan::hear(&mut d, &hear::tidy(&text)); if st(&b, "level") == "plus" { d.level = "plus".into() }
    let q = brief::next_question(&d); let ask = q.as_ref().map(|q| st(q, "text").to_string()).unwrap_or_else(|| "需要的内容都有了，核对右侧记录就可以进入下一步。".into()); let key = FIRST.iter().find(|x| x.0 == d.video_type).map(|x| x.1).unwrap_or("idea");
    let mut hear = if got.is_empty() { "记下了。".to_string() } else { format!("听到了：{}。不对的地方随时能改。", got.join("、")) };
    // 进阶版拍不了的，头一句回话就说，不等到最后一步
    if d.level == "plus" { if ["drama", "action"].contains(&d.video_type.as_str()) { hear += &format!("{}要用大师版才能拍：继续之前请在“类型”里换一种，或者升到大师版。", lexicon::name_of("types", &d.video_type)) } if d.duration_ms > plan::cap_ms("plus") { hear += &format!("进阶版最长 2 分钟，这部记的是 {} 秒：继续之前请在“时长”里改短，或者升到大师版。", plan::sec(d.duration_ms)) } } if let Some(n) = listed(&d) { hear += &format!("按你写的 {n} 段来排，次序和内容都不动。") } if !d.lines.is_empty() { hear += &format!("故事里说的 {} 句话记进台词了。", d.lines.len()) } if let Some(f) = d.facts.iter().find(|f| f.label == "要求") { hear += &format!("“{}”记成整片的要求，不单独占镜头。", f.value) } if d.facts.iter().any(|f| f.label == "字幕") { hear += "字幕的要求也记下了，成片后到“声音字幕”里逐句改，台词的语言不变。" } let o = |q: &Value| serde_json::from_value::<Vec<String>>(q["options"].clone()).unwrap_or_default();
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
re!(NOD, r"^(?:(?:好的?|好了|好吧|好滴|行|可以的?|可以了|没问题|没有问题|嗯+呢?|哦+|噢|对的?|是的?呢?|ok|OK|Ok|okay|收到|知道了|明白了?|谢谢你?啦?|辛苦了|继续|下一步|确认|就这样|就这些|差不多了?|没毛病|很好|不错|太棒了|太好了|666+|开始生成|开始制作|帮我生成(?:视频)?|可以生成了|生成视频|出片|开拍|开始|生成|等一下|等等|稍等|等会儿?|等下|我?再?想想|我?再?想一想|我?再?想一下|让我想想|让我想一下|让我再想想|我?再?考虑一下|我?再考虑考虑|容我想想|(?:先|那|那就|还是|算了)?不用?[换加改删]了?|还是原来的好?|还是算了|先这样|保持原样|保持不变|原样就好|(?:等会儿?|待会儿?|回头|以后|晚点)再说)[。！!~～ 了吧啊哦呀，,]*)+$|^[？?！!。.~～]+$");
re!(PASS, r"^(?:没有了?|没了?|暂时没有|先没有|还没有|还没想好|没想好|想不出来?|我?不知道|我?不清楚|我?不确定|随便|都行|都可以|无所谓|你定|你来定|你决定|你看着办|看着办|你?帮我想(?:一个|一下|想)?|跳过|先跳过|不用了?|不需要|没什么|无|算了|(?:没有|没什么|没啥|不需要|不用|暂无|无)(?:阻碍|障碍|困难|转折|反转|悬念|结局|价格|参数|步骤|引导|要求|商品|素材|资料|采访|限制|特别的|上一集|别的|其他的?|了))[。！!~～ 了吧啊哦呢，,]*$");
re!(HELP, r"^(?:请问)?(?:我|这个|这|这部片子?|片子|视频|成片)?(?:该|要|应该|到底)?(?:怎么|如何|怎样)(?:生成|导出|下载|付费|付款|收费|充值|操作|使用|上传|保存|删除?|开始|出片|看片|改名|分享)(?:视频|片子|成片|影片|这个|它|这部片子?|作品|草稿|字幕|图片|素材|点数|积分)?[？?吗呢啊了]*$|^(?:请问)?(?:我|这个|这)?(?:该|要|应该|到底)?(?:怎么|如何|怎样)(?:改|换|删掉?|加|调|选)(?:一个|一下|个)?(?:片名|标题|名字|镜头|分镜|时长|画幅|模型|字幕|配音|配乐|音乐|角色|人物|画风|风格)[？?吗呢啊]*$|^(?:这个?|这部?片子?|生成|导出|一共|总共|大概|做完)?(?:要|得|需要|会)?(?:花|用|扣)?(?:多少钱|多少积分|多少点数?|几积分)[？?吗呢啊]*$|^(?:这个?|它)?(?:要多久|什么时候能好|多久能好)[？?吗呢啊]*$|^在哪(?:里|儿)?(?:看|改|下载|生成|导出|设置)(?:视频|片子|成片|字幕|素材)?[？?吗呢啊]*$|^(?:点)?哪个按钮[？?吗呢啊]*$|^下一步(?:做|干|点|是)什么[？?吗呢啊]*$|^能不能(?:导出|下载)(?:视频|片子|成片|字幕)?[？?吗呢啊]*$");
re!(THINK, r"^(?:(?:嗯+|其实|我觉得|我认为|我想的是|我希望是|应该是|大概是|可能是)[，, ]*)+(?:(?:结局|结尾|阻碍|转折|反转|悬念)(?:应该|可以|大概|可能|就)*(?:是|为)[：:，, ]*)?");
/// 聊天里说的不是内容：是在说“改哪里”，或者在闲聊。只认十拿九稳的几种说法；像不像都有可能的，一律照内容记（宁可认不出指令，不吞掉、不改坏他写的话）
enum Order { /** 照办了，或者说清楚了去哪里办：这是回话 */ Done(String), /** 去掉“加一个人”这层壳，剩下的照内容接在故事后面；后一项是先说的话 */ Tale(String, String), No }
const REDO: &str = "分镜已经排好了，要拍进去，请到“主线”点“重新排分镜”。";
const EDIT: &str = "这句没有记进故事。想改情节，请到“主线”里直接改那一句；想改人物的名字、长相，到“角色”那一步。";
re!(HELLO, r"(?i)^(?:你好|您好|哈喽|嗨|hi|hello|在吗|在不在|有人吗)[？?！!。.~～ 啊呀呢吧]*$");
// 没有内容的话，和问这个助手自己的话：哪种片子里都不是稿子。“你知道……吗”“你还在……吗”可能就是口播、广告里的词，不在这里
re!(SMALL, r"(?i)^(?:(?:今天|明天|现在|外面|这两天)?的?(?:天气|气温)(?:怎么样|如何|好吗|好不好|怎样)|(?:今天|现在)是?(?:几号|星期几|周几|几点了?)|哈{2,}|呵{2,}|嘿{2,}|嘻{2,}|测试(?:一下)?|test|吃了吗|怎么样|可以吗|行吗|好吗|对吗|是吗|如何|你知道吗|你懂吗|你明白吗|你们?是谁|你们?叫什么(?:名字)?|你们?是哪(?:个|家)(?:公司|团队|厂商)?(?:做|开发|出品|出)?的|你们?是(?:AI|机器人|人工智能|真人)吗?|你们?(?:能|会|可以)(?:做|干|帮我做)?(?:什么|啥|哪些)|你?有(?:什么|啥)(?:好的?)?(?:建议|想法|主意|点子|推荐)(?:吗|没有?)?|你们?(?:觉得|看|说|认为)(?:(?:这个?|这样|这部?|故事|片子|视频|结局|开头|名字)[^，。“”]{0,8})?(?:呢|怎么样|如何|行不行|好不好|可以吗|行吗|好吗|对吗))[？?！!。.~～ 啊呀呢吧吗]*$");
re!(DOIT, r"^(?:请|麻烦)?你?(?:帮我|给我|替我|帮忙|能不能帮我|能否帮我|可以帮我)(?:想|起|取|编|写|润色|优化|扩写|续写|推荐|总结|翻译|改)(?:一?[个下些段句]|几个|出)?(?:好听的|合适的|新的|更好的|好的)?(?:片名|标题|名字|题目|故事|文案|台词|对白|开头|结尾|结局|剧情|情节|脚本|广告语|口号|点子|创意|主意|稿子|口播稿|讲稿)[吧吗呢啊？?。]*$");
// 说的是疑问、商量、评价，不是要改成的那个东西：“片名叫什么好呢”“结局改成什么比较好”
re!(VAGUE, r"什么|哪|怎么|怎样|吗|呢|[？?]|是不是|能不能|可不可以|比较好|好不好|行不行|好一点|好一些|一下$|^这个|^那个|^这样|^那样");
re!(RETITLE, r"^把?(?:片名|标题|影片名字?|片子名字?|片子的名字)(?:改一下[，,：:]?\s*)?(改成|改为|换成|改叫|定为|就叫它|就叫|叫它|叫做|叫)[：:，, ]*(?:《([^《》\n]{1,20})》(?:吧|啊|呀|哦|好了|就行|就好)?|“([^“”\n]{1,20})”(?:吧|啊|呀|哦|好了|就行|就好)?|([^《》“”，。\n]{1,20}))$");
// 说的是画面上那行标题的样子（“标题改成红色”），不是片名
re!(COLOR, r"^(?:[红白黑黄蓝绿金银灰粉紫橙青]色|彩色|大字|小字|粗体|斜体|大一点|小一点|居中|靠左|靠右|竖排|横排|手写体?|艺术字)");
// 问这部片子好不好、该怎么改：是在问助手，不是内容。口播里“这个视频能不能帮到你”是稿子，不在这里
re!(META, r"^(?:这个|这部|这条|现在的?|我的)?(?:结局|结尾|片名|标题|开头|故事|剧情|情节|片子|视频)(?:是不是|会不会|能不能|可不可以|要不要|好不好|行不行|怎么样|如何|可以吗|行吗|合适吗)[^，。！“”]{0,14}[？?呢吗啊吧了]*$|^还?有没有(?:更好|更合适|别|其他|其它|另外|新)的?(?:结局|结尾|片名|标题|名字|开头|写法|拍法|点子|想法|主意|建议)[？?呢吗啊吧]*$");
// “结局应该是悲剧”“结尾要开放式的”：说的是感觉
re!(ENDFEEL, r"^(?:结局|结尾)(?:应该是|应该|想要|要|得是|最好是|就是|是)(.{1,8})$");
re!(REEND, r"^把?(?:结局|结尾)(改成|改为|换成|换为)[：:，, ]*(.{2,})$");
re!(ENDKIND, r"^(?:一个|个)?(?:开放式?|悲剧|喜剧|圆满|大团圆|团圆|反转|留白|温馨|感人|伤感|悲伤|完美|幸福|美好|遗憾|暖心|治愈|虐心|搞笑|HE|BE|好|坏|开心|温暖|暖)(?:的|一点|一些|结局|结尾|收场)*$");
re!(NEWEND, r"^(?:换|改)(?:一?个|一下)?(?:结局|结尾)[吧啊]?$");
// 结局后面不是一个画面，是在问、在商量：“什么比较好”“这样”“哪个好”。“什么都没发生”“她哪儿也没去”“愣了一下”是画面
re!(ENDASK, r"^(?:这样|那样|这个|那个)[吧呢]?$|^(?:什么|哪个|哪种|哪样|怎么样|怎样|如何|啥)(?:样的?)?(?:好|比较好|合适|比较合适|更好)?[呢吗啊？?]*$|^.{0,6}(?:比较好|好不好|行不行|怎么样)[呢吗啊？?]*$|(?:可以吗|行吗|行不行|成吗|成不成|可以不|怎么样|如何|合适吗|[^还你他她它们也都很挺]好吗)[？?]*$");
// 后面还跟着另一件事（“……，片名换成……”“……，时长改成30秒”）：这里分不清到哪里为止，不当指令
re!(ALSO, r"[，,；;]\s*把?(?:片名|标题|题目|时长|片长|画幅|地点|地方|场景|天气|时间|语言|结局|结尾)[^，,；;]{0,4}(?:改成|改为|换成|改叫|叫)");
re!(RESET, r"^把?(地点|地方|场景|天气|时间)(改成|改为|换成|放在|放到|定在|设在|应该是|就是|是)[：:，, ]*([^，。\n]{1,14})$");
re!(ADDSAY, r"^(最后|结尾|末尾|开头|开场|中间)?(?:再|还要?)?(?:加上?|添加?|配上?|补上?)(?:一句|一段|句|段|一条)(?:旁白|画外音|解说|独白)[：:]\s*(.{2,})$");
re!(ADDSAY0, r"^(?:最后|结尾|末尾|开头|开场|中间)?(?:再|还要?)?(?:加上?|添加?|配上?|补上?)(?:一句|一段|句|段|一条)(?:旁白|画外音|解说|独白)(?:[，, ].*)?$");
re!(ADDSHOT, r"^(最后|结尾|末尾|开头|开场|中间)?(?:再|还要?)?(?:加上?|添加?|增加|补上?)(?:一个|个|一)?(?:镜头|画面|幕|镜|反转|转折|句话?)(?:[，,：:]\s*(.{2,}))?$");
re!(ADDWHO, r"^(?:我?想要?|我要|要|能不能|可不可以|可以|帮我|请)?(?:再|还要?|另外|多)?(?:加上?|添加|新增)(?:[一两二三几]?[个位名])?新?(?:人物?|角色)[吧啊呀]?(?:[，,：:。 ]+(.*)|((?:名字叫|名叫|叫).+))?$");
re!(ADDONE, r"^(?:再|还要?|另外)?(?:加上?|添加|新增)(?:一个|个|一位|位|一名|名|一只|只|一条|条)([^，,。]{1,8})(?:[，,](.+))?$");
re!(UNNTH, r"^(?:把?(最后|上一?|刚才|刚刚|倒数第\s*[一二三四五六七八九十\d]+\s*|第\s*[一二三四五六七八九十\d]+\s*)(?:那|这|的)?一?句话?(?:删掉|删除|去掉|拿掉|删了|不要了?)|(?:删掉|删除|去掉|拿掉|不要)(最后|上一?|刚才|刚刚|倒数第\s*[一二三四五六七八九十\d]+\s*|第\s*[一二三四五六七八九十\d]+\s*)(?:那|这|的)?一?句话?了?)[吧啊呀哦]?$");
re!(UNSAY, r"^(?:(不要|删掉|删除|去掉|拿掉|删了)“?([^，,。；;！？\n]{2,30}?)”?(?:那|这)一?(?:句话?|段话?)了?|把?“?([^，,。；;！？\n]{2,30}?)”?(?:那|这)一?(?:句话?|段话?)(?:删掉|删除|去掉|拿掉|删了|不要了?))[吧啊呀哦]?$");
re!(UNSHOT, r"^(?:把?第?[一二三四五六七八九十\d]+个?(?:镜头?|画面|分镜)(?:删掉|删除|去掉|拿掉|删了|不要了?)|(?:删掉|删除|去掉|拿掉|不要)第?[一二三四五六七八九十\d]+个?(?:镜头?|画面|分镜)了?)[吧啊呀哦]?$");
re!(DROP, r"^(?:把?(?:人物|角色)?“?([^，。“”\n]{1,8}?)”?(?:这个人物?|这个角色)?(?:删掉|删除|删了|去掉|去除|拿掉|不要了)|(?:删掉|删除|删了|去掉|去除|拿掉|不要)(?:人物|角色)?“?([^，。“”\n]{1,8}?)”?(?:这个人物?|这个角色)?(?:出现|出镜|入镜|露面|上场)?了?)[吧啊呀哦]?$");
re!(SWAP, r"^把?“?([^，。“”\n]{1,8}?)”?(改成|换成|改为|改叫|改名叫|改名为|改名成|改名)(了)?“?([^，。“”\n]{1,8}?)”?(?:好了|就行了?|就好了?|[了哦吧啊呀])?$");
re!(LOOKS, r"^(?:(?:穿着|身穿|戴着|头戴|留着|扎着|梳着|围着|披着|拄着)[^，。缝做走跑进出去来在拿打洗吃喝看说站坐躺冲回到了上起好下掉过完理剪修弹唱跳骑开写读画听玩扫擦搬抱提推拉追赶送接买卖找等问答笑哭喊叫演讲教学练]{0,8}?(?:衣|服|裙|裤|鞋|靴|帽|镜|辫|头发|长发|短发|卷发|白发|黑发|金发|银发|红发|巾|外套|衫|恤|装|甲|袍|袜|耳环|项链|手表|胡|马尾|刘海|口罩|拐杖|斗笠|披风|围裙)[子儿]?|(?:穿|戴|留|扎|梳)[^，。缝做走跑进出去来在拿打洗吃喝看说站坐躺冲回到了上起好下掉过完着][^，。缝做走跑进出去来在拿打洗吃喝看说站坐躺冲回到了理剪修弹唱跳骑开写读画听玩扫擦搬抱提推拉追赶送接买卖找等问答笑哭喊叫演讲教学练]{0,7}?(?:衣|服|裙|裤|鞋|靴|帽|镜|辫|头发|长发|短发|卷发|白发|黑发|金发|银发|红发|巾|外套|衫|恤|装|甲|袍|袜|耳环|项链|手表|胡|马尾|刘海|口罩|拐杖|斗笠|披风|围裙)[子儿]?|(?:今年|大约|大概|年纪)?(?:\d{1,3}|[一二三四五六七八九十]{1,3})多?岁(?:左右|上下)?|(?:个子|个头)(?:很|比较|偏|有点)?[高矮小大]|身材(?:很|比较|偏|有点)?(?:高大|瘦小|瘦|胖|苗条|魁梧|结实|单薄)|头发(?:很|比较|有点)?(?:长|短|卷|花白|乌黑|全白|灰白|稀疏|金黄|黑|白)的?|皮肤(?:很|比较|有点|偏)?(?:白|黑|黝黑|白皙|粗糙)|身高[一二两三四五六七八九十\d][^，。]{0,7}|体重[一二两三四五六七八九十\d][^，。]{0,7}|[短长卷白黑金银红]发|高个子|矮个子|瘦高|微胖|很瘦|偏瘦|很高|不高|光头|络腮胡)$");
/// “改成了回家”里的“了”是语气；“叫了不起的奶奶”“改成了结这一切”里的是词的一部分
fn past<'a>(verb: &str, x: &'a str) -> &'a str { match x.strip_prefix('了') { Some(r) if ["改成", "改为", "换成", "换为", "定为"].contains(&verb) && !r.is_empty() && !r.starts_with(['不', '解', '结', '然', '如', '得', '断', '却', '无']) => r, _ => x } }
/// 整个就是在说一个人，没有别的话：“邻居王叔”“小满的同学阿强”“小狗”。“医生给奶奶治病”“老人坐在长椅上”不是
fn just_who(d: &Doc, s: &str) -> bool { let s = s.trim(); let p = who::people(s); if s.is_empty() || s.chars().count() > 12 || p.is_empty() { return false } let mut left = s.to_string(); for o in &p { for w in [&o.name, &o.tie] { if !w.is_empty() { left = left.replace(w.as_str(), "") } } } for a in &d.actors { let n = a.name.trim(); if n.chars().count() >= 2 { left = left.replace(n, "") } } left.chars().all(|c| "的一个位名只条和、".contains(c)) }
/// 前面带着一小截说明的一个人：“酒吧老板”“卖菜的阿姨”“穿黑衣的男人”。整个当他的叫法
fn styled(d: &Doc, s: &str) -> Option<String> { let s = ["一个", "一位", "一名", "个", "位", "名"].iter().find_map(|w| s.trim().strip_prefix(w)).unwrap_or(s.trim()); let p = who::people(s); let [o] = &p[..] else { return None }; let pre = s.strip_suffix(o.name.as_str())?; let n = pre.chars().count();
    (n > 0 && s.chars().count() <= 8 && !pre.contains(['，', '。', '：', '、', '和', '跟', '与', '给', '把', '被']) && (pre.ends_with('的') || n <= 2 && !who::doing(pre) && !pre.contains(['删', '掉', '去', '拿', '不', '要', '没', '别', '想', '找', '见', '叫', '喊', '打', '骂', '救', '帮', '陪', '送', '让', '是', '有', '像', '当', '做', '加', '换', '改'])) && !d.actors.iter().any(|a| a.name.trim().chars().count() >= 2 && pre.contains(a.name.trim()))).then(|| s.to_string()) }
/// 两到五个字、以“人、员、师、生、长……”结尾的叫法：主持人、售票员、船老大、钢铁工人。只在明说“加一个人：……”的时候用
fn roleish(n: &str) -> bool { let c: Vec<char> = n.chars().collect(); (2..=5).contains(&c.len()) && c.iter().all(|x| ('\u{4E00}'..='\u{9FFF}').contains(x)) && "人员师生家手长工者士民兵客汉娘爷婆叔姨哥姐弟妹大夫匠童翁妇侠僧尼徒主官警".contains(*c.last().unwrap()) && !who::doing(n) && !n.contains(['的', '了', '不', '很', '个', '随', '便', '定']) }
/// 去掉“他是”“叫”这样的开头；后一项说的是不是写明了名字（“叫阿花”“叫她阿芳吧”）。“叫声很凶”“叫得很好听”不是在起名字
fn named_as(r: &str) -> (&str, bool) { let r = r.trim().trim_end_matches(['吧', '啊', '呀', '哦']); let x = ["他是", "她是", "他就是", "她就是", "就是", "是"].iter().find_map(|w| r.strip_prefix(w)).filter(|x| x.chars().count() >= 2).unwrap_or(r); match ["他叫", "她叫", "它叫", "叫他", "叫她", "叫它", "名字就叫", "名字叫", "名字是", "名叫", "就叫", "叫做", "叫"].iter().find_map(|w| x.strip_prefix(w)).map(str::trim).filter(|n| who::can_name(n)) { Some(n) => (n, true), None => (x.trim(), false) } }
re!(TIE, r"^(?:他|她|它)?(?:就?是)?(?:[\p{Han}]{1,6}的)?([\p{Han}]{2,4})$");
/// “邻居王叔”＋“他在旁边浇花”→“邻居王叔在旁边浇花”；后面不是接着说他做什么的（“奶奶，我回来了”），逗号留着
fn joined(who: &str, more: &str) -> String { let m = more.trim_start_matches(['，', ',']).trim(); match m.strip_prefix(['他', '她', '它']).filter(|r| !r.starts_with(['们', '的'])) { Some(r) => format!("{}{r}", who.trim()), None if m.chars().next().is_some_and(|c| who::doing(&c.to_string())) => format!("{}{m}", who.trim()), None => format!("{}，{m}", who.trim()) } }
const ADD_HOW: &str = "加人要连是谁一起说"; const ADD_WHO: &str = "没有听出要加的是谁"; const END_HOW: &str = "换结局要连换成什么一起说"; const SHOT_HOW: &str = "要加的画面得连内容一起说";
/// 上一句回的是“要连……一起说”这样的提示：接着说的“算了”“还没想好”是不加了、不换了，不是跳过眼下的问题
fn hinted(d: &Doc) -> bool { d.chat.iter().rev().find(|m| m.role == "ai").is_some_and(|m| [ADD_HOW, ADD_WHO, END_HOW, SHOT_HOW].iter().any(|w| m.text.starts_with(w))) }
/// 刚回过“加人要连是谁一起说”：下一句多半是在说要加谁
fn adding(d: &Doc) -> bool { d.chat.iter().rev().find(|m| m.role == "ai").is_some_and(|m| m.text.starts_with(ADD_HOW) || m.text.starts_with(ADD_WHO)) }
/// 加一个人。r 是“加一个人”后面的话：整个就是在说一个人的，只建角色；一个人后面接着说他做什么的，人建好、那半句接在故事后面。认不准的：明说了“加一个人”的回一句怎么说；strict（只是接着上一句在答）的不当指令
fn add_who(d: &mut Doc, r: &str, strict: bool) -> Order {
    let r = r.trim().trim_end_matches(['吧', '啊', '呀', '哦']).trim(); let (head, tail) = match r.split_once(['，', ',']) { Some((a, b)) => (a.trim(), b.trim()), None => (r, "") }; let (n, told) = named_as(head);
    let tie = TIE.captures(tail).map(|c| c[1].to_string()).filter(|t| who::title(t) && just_who(d, t)); let mut after = String::new(); let all = if tail.is_empty() { n.to_string() } else { format!("{n}，{tail}") }; // 去掉了开头的“他是”“是”
    let p: Vec<who::One> =
        // “叫小树”“名字叫阿芳，是小满的同桌”“叫小树，在门口等”
        if told { if tie.is_none() && !tail.is_empty() { after = joined(n, tail) } vec![who::One { name: n.into(), tie: tie.unwrap_or_default(), at: 0 }] }
        // “阿强，小满的同学”“王老师，小满的班主任”
        else if let Some(t) = tie.filter(|_| who::can_name(n) && !who::title(n)) { vec![who::One { name: n.into(), tie: t, at: 0 }] }
        else if just_who(d, &all) { who::people(&all) } else if let Some(n) = styled(d, &all).filter(|_| !strict || all.contains('的')) /* 只是接着上一句在答的，要写了“……的某某”才算 */ { vec![who::One { name: n, tie: String::new(), at: 0 }] }
        // 单单一个名字：阿芳、李想（“随便”“你定”不是）
        else if !strict && roleish(n) { if !tail.is_empty() { after = joined(n, tail) } vec![who::One { name: n.into(), tie: String::new(), at: 0 }] }
        else if who::namelike(&all) && who::can_name(&all) && !who::common(&all) && !who::title(&all) { vec![who::One { name: all.clone(), tie: String::new(), at: 0 }] } else if strict { return Order::No }
        else { return if !tail.is_empty() && just_who(d, n) { Order::Tale(joined(n, tail), String::new()) } else if all.chars().count() >= 6 && !who::people(&all).is_empty() { Order::Tale(all, String::new()) /* “加一个人物：一个穿黑衣的男人站在街角抽烟”：人和事都留着 */ } else { Order::Done(format!("{ADD_WHO}，人物没有动，这句也没有记进故事。连是谁一起说，比如“加一个人：小林的同事阿强，在楼下等他”；也可以到“角色”那一步直接加。")) } };
    // 明说要加的人：只有名字一模一样才算“已经有了”（“一个老人”不因为有奶奶就不加）；一句里认出不止一个新人、又没有“和”的（“阿强的妈妈”），分不准是谁
    let new: Vec<who::One> = p.iter().filter(|o| o.name != "我" && !d.actors.iter().any(|a| a.name.trim() == o.name.trim())).cloned().collect(); if new.is_empty() { return Order::Done("这个人已经在人物里了，没有重复加。".into()) }
    if new.len() > 1 && !r.contains(['和', '、', '跟', '与']) { return if strict { Order::No } else { Order::Done("没有听准要加的是哪一个，人物没有动，这句也没有记进故事。一次说一个人，比如“加一个人：阿强的妈妈，叫李姐”；也可以到“角色”那一步直接加。".into()) } }
    let names = new.iter().map(|o| format!("“{}”", o.name)).collect::<Vec<_>>().join("、"); for o in &new { cast(d, &o.name, &o.tie, ""); add_fact(d, "人物", &o.name, r, true) }
    if !after.is_empty() { return Order::Tale(after, format!("加了人物{names}。")) }
    Order::Done(format!("加了人物{names}。在片子里做什么，接着说就行；长相到“角色”那一步补。"))
}
/// 从故事里拿掉一小句。pick 给出要拿掉的是哪一段（从哪到哪），没找到就不当指令；带着引号里的话的不替他删（台词表里还有它）；写好镜号的脚本不在这里改
fn unsay(d: &mut Doc, what: &str, pick: impl Fn(&str) -> Option<(usize, usize)>) -> Order {
    let ty = d.video_type.clone(); let redo = if d.shots.is_empty() { "" } else { REDO }; let comma = |c: char| "，,；;".contains(c); let quote = |t: &str| t.contains(['“', '”', '「', '」', '『', '』', '"']);
    let k = home(d).to_string(); let v = plan::answer(d, &k); let Some((a, z)) = pick(&v) else { return Order::No }; let piece = v[a..z].trim().to_string(); if piece.is_empty() { return Order::No }
    if hear::listed(&v).is_some() { return Order::Done("这是写好镜号的脚本，这里不替你删：请到“主线”里连镜号一起改。故事没有动。".into()) }
    if quote(&piece) || v[..a].matches('“').count() != v[..a].matches('”').count() { return Order::Done(format!("{what}带着引号里的话，这里不替你删：请到“主线”里改，台词到“台词”那一步删。故事没有动。")) }
    // 后面是逗号的，连逗号一起拿；后面是句号的，拿掉前面的逗号、句号留着；整句都拿的连句号一起
    let after = v[z..].chars().next(); let before = v[..a].chars().next_back();
    let (from, to) = match (before, after) { (_, Some(c)) if comma(c) => (a, z + c.len_utf8()), (Some(b), _) if comma(b) => (a - b.len_utf8(), z), (_, Some(c)) => (a, z + c.len_utf8()), _ => (a, z) };
    let left = format!("{}{}", &v[..from], &v[to..]).trim().to_string(); if left.chars().filter(|c| c.is_alphanumeric()).count() < 2 { return Order::Done("故事里只有这一句，拿掉就空了，没有改动。想重写，请到“主线”里改。".into()) }
    d.form.entry(ty.clone()).or_default().insert(k, left); let all: String = d.form[&ty].values().cloned().collect::<Vec<_>>().join("\n");
    let gone: Vec<String> = d.actors.iter().map(|a| a.name.trim().to_string()).filter(|n| !n.is_empty() && piece.contains(n.as_str()) && !all.contains(n.as_str())).collect();
    Order::Done(format!("从{}里拿掉了“{piece}”。{}{redo}", if ty == "talk" { "稿子" } else if ["commerce", "product", "visit"].contains(&ty.as_str()) { "写好的内容" } else { "故事" }, if gone.is_empty() { String::new() } else { format!("{}还在人物里，不需要的话到“角色”那一步删。", gone.iter().map(|n| format!("“{n}”")).collect::<Vec<_>>().join("、")) }))
}
/// asked：眼下正问着一个问题，这句多半是在回答：人的长相、年纪这类话只在没有在问问题时才收进人物
fn order(d: &mut Doc, text: &str, asked: bool) -> Order {
    let t = text.trim().trim_end_matches(['。', '！', '!', ' ']); if t.is_empty() || t.contains('\n') || t.starts_with('“') || t.chars().count() > 200 { return Order::No }
    let done = Order::Done; let free = d.shots.is_empty(); let ty = d.video_type.clone(); let redo = if free { "" } else { REDO };
    if HELLO.is_match(t) { return done("在的。想拍什么、想改哪里，直接说就行。".into()) }
    if SMALL.is_match(t) { return done("这句没有记进片子。这里只记影片的内容；要是它本来就是片子里的一句话，加上引号再说一遍。".into()) }
    // 刚回过“加人要连是谁一起说”，下一句整个就是一个人（“邻居李婶”“王阿姨啊”“阿强，小满的同学”“叫她阿芳吧”）：这就是在说要加谁。别的话照平常听
    if adding(d) && t.chars().count() <= 20 && !t.contains(['“', '：', ':']) { match add_who(d, t, true) { Order::No => {} o => return o } }
    if DOIT.is_match(t) { return done("这里只记你说的内容，不替你编。想找人帮着出主意，问一问“助手”。".into()) }
    if ty != "talk" && META.is_match(t) { return done("这句没有记进片子。这里只记影片的内容，不评片子；想找人商量，问一问“助手”。要是它本来就是片子里的一句话，加上引号再说一遍。".into()) }
    // 没括起来的名字：像在问的（“叫什么好呢”）、分不清“叫做”的“做”算不算名字的（“叫做自己”）、只剩一个“了”的，都不改，说清楚怎么说；说的是画面上标题的样子（“标题改成红色”）、“标题叫醒了所有人”这样的话，是内容
    if let Some(c) = RETITLE.captures(t) { const HOW: &str = "片名没有改，这句也没有记进故事。要改片名，把名字用书名号括起来说，比如“片名改成《等你回家》”。";
        let x = match c.get(2).or(c.get(3)) { Some(m) => m.as_str().trim().to_string(), None => { let (verb, x) = (&c[1], past(&c[1], c[4].trim())); if COLOR.is_match(x) || verb == "叫" && x.starts_with(['醒', '住', '停', '来', '去', '出', '起', '到', '喊', '嚷', '卖', '好', '苦']) { return Order::No } /* “叫人难忘”“叫大家别走”分不清是片名还是“让人……”：不改，说怎么说 */ if VAGUE.is_match(x) || verb == "叫做" || verb == "叫" && (x.starts_with('人') || x.starts_with("大家")) || x.is_empty() || x == "了" { return done(HOW.into()) }
            /* 句尾的“好了”“就行”是口气 */ ["好了", "就行了", "就行", "就好了", "就好"].iter().find_map(|w| x.strip_suffix(w)).filter(|y| y.chars().count() >= 2).unwrap_or(x).to_string() } };
        if x.is_empty() { return Order::No } d.title = x.chars().take(20).collect(); let n = d.title.chars().count();
        return done(format!("片名改成了《{}》。{}", d.title, if c.get(4).is_some() && n > 2 && d.title.ends_with(['吧', '啊', '呀', '哦', '呢']) { format!("句尾的“{}”也算进名字里了；不要它的话，再说一遍“片名改成《{}》”。", d.title.chars().last().unwrap(), d.title.chars().take(n - 1).collect::<String>()) } else { String::new() })) }
    if NEWEND.is_match(t) { return done(format!("{END_HOW}，比如“结局改成她一个人走进雨里”；想看几种现成的，到“主线”里挑。这句没有记进故事。")) }
    if let Some(c) = ENDFEEL.captures(t).filter(|c| ENDKIND.is_match(c[1].trim())) { return done(format!("“{}”说的是结局的感觉，不是一个画面，这句没有记。想让故事停在哪个画面，直接说“结局改成……”，比如“结局改成她一个人走进雨里”；也可以到“主线”里从几种结局里挑。", c[1].trim())) }
    if let Some(c) = REEND.captures(t) {
        let x = past(&c[1], c[2].trim()).trim_end_matches('。'); let x = ["这样的：", "这样的:", "这样的，", "这样：", "这样:", "这样，", "如下：", "如下:"].iter().find_map(|w| x.strip_prefix(w)).unwrap_or(x).trim().to_string(); let k = last_key(d);
        // “开放式的”“悲剧”说的是感觉，拍不成一镜；在问、在商量的，后面还跟着另一件事的，都不当指令
        if ENDKIND.is_match(&x) { return done(format!("“{x}”说的是结局的感觉，不是一个画面，这句没有记。想让故事停在哪个画面，直接说“结局改成……”，比如“结局改成她一个人走进雨里”；也可以到“主线”里从几种结局里挑。")) }
        if ALSO.is_match(&x) { return done("一句话里说了两处要改的，这里分不准到哪里为止，都没有动。请一处一处说：先说“结局改成……”，再说另一处。".into()) }
        if x.is_empty() || ENDASK.is_match(x.split(['：', ':', '“']).next().unwrap_or("")) { return done("结局没有改，这句也没有记进故事。想换结局，直接说要拍的画面，比如“结局改成她一个人走进雨里”；想看几种现成的，到“主线”里挑。".into()) } if k.is_empty() { return done("这类片子没有单独的“结局”一格，这句没有记。想换结尾，把最后要拍的画面直接说一遍，我接在内容后面；已经排好分镜的，到分镜里改最后一镜。".into()) }
        let was = plan::answer(d, k); let had = !was.is_empty(); d.form.entry(ty).or_default().insert(k.into(), x.clone()); for (l, v, q) in brief::facts(&x) { if l == "结局" { match d.facts.iter_mut().find(|f| f.label == l && f.status == "confirmed") { Some(f) => (f.value, f.quote) = (v, q), None => add_fact(d, &l, &v, &q, true) } } }
        // 短剧、传记这些片子没有叫“结局”的一格，结尾记在“本集悬念”“现在”里：说清楚改的是哪一格，原来写的什么
        let (verb, more) = (if had { "改成了" } else { "记成了" }, if told(d) { "故事原文没有动，里面要是另写着结尾，请到“主线”里把那一句改掉。" } else { "" }); let head = if k == "ending" { format!("结局{verb}") } else { format!("这类片子的结尾记在“{}”那一格，已经{verb}", box_name(d, k)) }; let old = if had && was != x && k != "ending" { format!("原来写的是“{was}”。") } else { String::new() };
        return done(if x.contains(['“', '”']) { format!("{head}：{x}\n{old}{more}{redo}").trim_end().to_string() } else { format!("{head}“{x}”。{old}{more}{redo}") })
    }
    if let Some(c) = RESET.captures(t) {
        let l = if ["地方", "场景"].contains(&&c[1]) { "地点" } else { &c[1] }; let raw = past(&c[2], c[3].trim()); /* 句尾的“吧”不算进去；“酒吧”“网吧”的“吧”是词 */ let x = match raw.strip_suffix(['吧', '啊', '呀', '哦']) { Some(y) if y.chars().count() >= 2 && !["酒吧", "网吧", "茶吧", "书吧", "清吧", "水吧", "氧吧", "陶吧", "琴吧", "餐吧", "贴吧"].iter().any(|w| raw.ends_with(w)) => y, _ => raw }.to_string(); let v = brief::facts(&x).into_iter().find(|f| f.0 == l).map(|f| f.1); let verb = &c[2];
        // “时间改成一分钟”说的是片长，照设置听；“放在”“定在”只用来说地点；“时间是……”“天气应该是……”只有后面正好是听得出来的那几种才算，别的（“时间应该是最大的问题”）是故事
        if { let w = read(t); w.set || w.unclear } || ["放在", "放到", "定在", "设在"].contains(&verb) && l != "地点" || ["应该是", "就是", "是"].contains(&verb) && (v.is_none() || x.chars().count() > 6 || VAGUE.is_match(&x)) { return Order::No }
        // 时间、天气只认听得出来的那几种（傍晚、下雪……）；地点只认短短的一个地方
        if VAGUE.is_match(&x) { return done(format!("{l}没有改，这句也没有记进故事。想改{l}，直接说改成什么，比如“{}”。", match l { "地点" => "地点改成校门口", "天气" => "天气改成下雪", _ => "时间改成傍晚" })) }
        // 地点照他说的原话记（“学校门口”不削成“学校”）；时间、天气只分得出几档，记的是那一档，说的话里多出来的字照实说没有记
        let v = match (l, v) { ("地点", _) if !x.contains(['后', '前', '时', '年']) => x.clone(), ("地点", _) => return Order::No /* “场景换成十年后”是故事 */, (_, Some(v)) => v, _ => return done(format!("{l}没有改，这句也没有记进故事：这里只听得出“{}”这样的说法。别的请写进故事里，或者到“场景”那一步填。", if l == "天气" { "下雨、下雪、晴天、起雾" } else { "清晨、中午、傍晚、深夜" })) };
        if !free || d.scenes.iter().any(|s| s.place != Place::default()) { return done(format!("已经分好场了，{l}请到“场景”那一步改，现在没有动。")) }
        d.facts.retain(|f| f.label != l); add_fact(d, l, &v, &x, true); return done(format!("{l}改成了“{v}”。{}故事原文没有动。", if v != x && l != "地点" { format!("你说的是“{x}”，这里只分得出“{v}”这一档，别的请写进故事里。") } else { String::new() }))
    }
    let late = |at: &str| if ["开头", "开场", "中间"].contains(&at) { format!("这一句接在了故事最后；要放到{at}，请到“主线”里挪一下。") } else { String::new() };
    // 旁白的话里自己带着引号的，换成直角引号，不然两层引号对不上
    if let Some(c) = ADDSAY.captures(t) { re!(HOWSAY, r"[，,]\s*(?:请|要|得)?(?:用|配)[^，。“”]{0,8}(?:声音|男声|女声|童声|嗓音|语气|口吻|音色|来念|来读|配音)[^，。“”]{0,4}$"); let (x, how) = match HOWSAY.find(c[2].trim()) { Some(m) => (c[2].trim()[..m.start()].trim(), c[2].trim()[m.start()..].trim_start_matches(['，', ',']).trim().to_string()), None => (c[2].trim(), String::new()) }; if x.chars().count() < 2 { return done("旁白要念的话请写在冒号后面，比如“加一句旁白：那天的雨很大”。这句没有记进故事；谁来念、用什么声音，到“声音字幕”那一步定。".into()) }
        let note = if how.is_empty() { String::new() } else { format!("“{how}”说的是怎么配，没有当成旁白的词；谁来念、用什么声音，到“声音字幕”那一步定。") }; let late = |at: &str| format!("{note}{}", late(at)); let x = x.strip_prefix('“').and_then(|y| y.strip_suffix('”')).filter(|y| !y.contains(['“', '”'])).unwrap_or(x).replace('“', "「").replace('”', "」"); /* 口播的稿子整篇都是念出来的，不用再标“旁白” */ return Order::Tale(if ty == "talk" { x } else { format!("旁白：“{x}”") }, late(c.get(1).map_or("", |m| m.as_str()))) }
    if ADDSAY0.is_match(t) { return done("旁白要念的话请写在冒号后面，比如“加一句旁白：那天的雨很大”。这句没有记进故事；谁来念、用什么声音，到“声音字幕”那一步定。".into()) }
    if let Some(c) = ADDSHOT.captures(t) { return match c.get(2) { Some(x) => Order::Tale(x.as_str().trim().into(), late(c.get(1).map_or("", |m| m.as_str()))), None => done(format!("{SHOT_HOW}，比如“最后加一个镜头：奶奶摸了摸小满的头”。这句没有记进故事。")) } }
    if let Some(c) = ADDWHO.captures(t) { let r = c.get(1).or(c.get(2)).map_or("", |m| m.as_str()).trim(); if r.starts_with(['就', '才', '便']) && !r.starts_with("就是") && !r.starts_with("就叫") { return Order::No } return if r.is_empty() { done(format!("{ADD_HOW}，比如“加一个人：小林的同事阿强，在楼下等他”；也可以到“角色”那一步直接加。这句没有记进故事。")) } else { add_who(d, r, false) } }
    // “加一个邻居王叔，他在旁边浇花”“加一条狗，叫旺财”：“加一个”后面整个就是一个人，才是在加人
    if let Some(c) = ADDONE.captures(t).filter(|c| just_who(d, &c[1]) || styled(d, &c[1]).is_some() || who::nick_name(c[1].trim())) { let (who, more) = (c[1].trim(), c.get(2).map_or("", |m| m.as_str()).trim()); let (n, told) = named_as(more);
        if more.is_empty() { return add_who(d, who, false) } if told { return if d.actors.iter().any(|a| a.name == n) { done("这个人已经在人物里了，没有重复加。".into()) } else { cast(d, n, who, ""); add_fact(d, "人物", n, t, true); done(format!("加了人物“{n}”。在片子里做什么，接着说就行；长相到“角色”那一步补。")) } }
        if more.starts_with(['他', '她', '它']) && !more.starts_with("他们") && !more.starts_with("她们") { return Order::Tale(joined(who, more), String::new()) } if more.chars().next().is_some_and(|c| who::doing(&c.to_string()) || "跟帮陪给替带领扶牵送守趴卧".contains(c)) && !more.starts_with(['是', '有']) { return Order::Tale(format!("{who}{more}"), String::new()) } }
    let cut = |c: char| "，,；;。！？!?\n".contains(c); let end = |v: &str, i: usize| i + v[i..].chars().next().map_or(1, char::len_utf8);
    // 第几句、最后一句：有好几句的按整句算；只有一句的按逗号分开的小句算
    if let Some(c) = UNNTH.captures(t) {
        let w0 = c.get(1).or(c.get(2)).map_or("", |m| m.as_str()); let w: String = w0.split_whitespace().collect(); let (w, back) = match w.strip_prefix("倒数") { Some(r) => (r.to_string(), true), None => (if ["上", "上一", "刚才", "刚刚"].contains(&&w[..]) { "最后".to_string() } else { w }, false) }; let w = &w[..];
        // 第几句从前面数；“倒数第二句”从后面数；“最后”“上一句”“刚才那句”都是最后一句
        let n = if w == "最后" { None } else { hear::num(w.trim_start_matches('第')).map(|x| x as usize) }; let name = if w == "最后" { "最后那一句".to_string() } else { format!("{}{w}句", if back { "倒数" } else { "" }) };
        // 刚说的那句要是原样记成了某个问题的回答（不在故事那一格里），“最后一句不要了”说的就是它
        if w == "最后" && let Some(m) = d.chat.iter().rev().find(|m| m.role == "user") && !m.key.is_empty() && !m.key.starts_with("skip:") && m.key != "done" && m.key != home(d) && { let (a, x) = (plan::answer(d, &m.key), m.text.trim().trim_end_matches('。')); !x.is_empty() && (a == x || a == hear::tidy(x).trim()) } {
            let (k, x) = (m.key.clone(), plan::answer(d, &m.key)); let label = box_name(d, &k); if let Some(f) = d.form.get_mut(&ty) { f.remove(&k); } return done(format!("把刚才记在“{label}”里的“{x}”拿掉了，这一项回到没填的样子。故事原文没有动。")) }
        return match unsay(d, &name, |v| { let body = v.trim_end_matches(['。', '！', '？', '!', '?', '\n', ' ', '，']); let ranges = |f: &dyn Fn(char) -> bool| -> Vec<(usize, usize)> { let from = |mut s: usize, z: usize| { while body[s..z].starts_with(['”', '」', '』']) { s += 3 } s }; let mut l = vec![]; let mut a = 0; for (i, ch) in body.char_indices() { if f(ch) { let s = from(a, i); if !body[s..i].trim().is_empty() { l.push((s, i)) } a = i + ch.len_utf8() } } let s = from(a, body.len()); if !body[s..].trim().is_empty() { l.push((s, body.len())) } l };
            let s = ranges(&|c| "。！？!?\n".contains(c)); let l = if s.len() > 1 { s } else { ranges(&cut) }; match n { None => l.last().copied(), Some(k) if back => l.len().checked_sub(k).and_then(|k| l.get(k).copied()), Some(k) => k.checked_sub(1).and_then(|k| l.get(k).copied()) } }) { Order::No => done(format!("故事里没有{name}，没有改动。")), o => o }
    }
    if let Some(c) = UNSAY.captures(t) {
        let x = c.get(2).or(c.get(3)).map_or("", |m| m.as_str()).trim().to_string(); if c.get(3).is_some() && x.ends_with('把') { return Order::No } /* “她把那句话删了”是情节 */
        let loose = c.get(1).is_some_and(|m| m.as_str() == "不要") && (asked || t.trim_end_matches(['了', '吧', '啊', '呀', '哦']).ends_with('话'));
        // 故事里找不到这几个字的：“不要……那句话”又正回答着问题，这句就是回答（“不要忘了妈妈说的那句话”），照内容记；别的多半是想删、说的不是原话，不记进故事，说清楚
        match unsay(d, &format!("带“{x}”的那一句"), |v| { let p = v.match_indices(&x).map(|m| m.0).find(|&p| v[..p].matches('“').count() == v[..p].matches('”').count()).or_else(|| v.find(&x))?; let mut a = v[..p].rfind(cut).map_or(0, |i| end(v, i)); while a < p && v[a..].starts_with(['”', '」', '』']) { a += 3 } let e = p + x.len(); Some((a, v[e..].find(cut).map_or(v.len(), |i| e + i))) }) { Order::No => if !loose { return done(format!("故事里没有找到“{x}”这几个字，没有改动，这句也没有记进故事。要删哪一句，照故事里的原话说几个字；要是这句本来就是故事里的话，加上引号再说一遍。")) }, o => return o }
    }
    if UNSHOT.is_match(t) { return done(if free { "还没有排分镜，没有镜头可删，这句没有记进故事。想改故事，请到“主线”里改。" } else { "镜头要到“分镜”里改，这句没有记进故事。" }.into()) }
    // 删人物：只认说的正好是一个人物的名字。“她把照片删了”“拿掉面具”是故事
    if let Some(c) = DROP.captures(t) { let x = c.get(1).or(c.get(2)).map_or("", |m| m.as_str()).trim();
        if let Some(a) = d.actors.iter().find(|a| [&a.name, &a.relation].into_iter().chain(&a.alias).any(|n| !x.is_empty() && n.trim() == x)) { return done(format!("“{}”没有删。删人物会连带这个人的台词和出镜，请到“角色”那一步删；故事里写到的句子，到“主线”里改掉。", a.name)) } }
    // “要不把奶奶改成爷爷？”“不如把弟弟换成妹妹”：在商量，不照办，也不当故事记
    { let pre = ["要不然", "要不", "不如", "干脆", "能不能", "可不可以", "可以"].iter().find_map(|w| t.strip_prefix(w)); let core = pre.unwrap_or(t).trim_end_matches(['？', '?']); let core = ["可以吗", "行吗", "行不行", "好吗", "好不好", "怎么样", "如何", "呢", "吗", "么"].iter().find_map(|w| core.strip_suffix(w)).unwrap_or(core).trim(); if (pre.is_some() || t.ends_with(['？', '?'])) && let Some(c) = SWAP.captures(core) && d.actors.iter().any(|a| a.name.trim() == c[1].trim() || a.relation.trim() == c[1].trim()) { return done(format!("这句像是在商量，没有改，也没有记进故事。要改，直接说“{}”。", core.trim_start_matches('把'))) } }
    // 给人换叫法：奶奶改成爷爷（两边都是称呼）、小满改成小雨（两边都是名字）、小满改名叫阿福。别的“某某改成……”这里分不清是改人还是讲故事
    if let Some(c) = SWAP.captures(t).filter(|c| !c[1].contains('把')) {
        let (x, y, verb, past) = (c[1].trim().to_string(), c[4].trim().to_string(), c[2].to_string(), c.get(3).is_some()); let w = read(t);
        // “小满改名叫小雨呢”“奶奶改成外婆吗”是在商量，不照办
        if d.actors.iter().any(|a| a.name.trim() == x || a.relation.trim() == x) && let Some(y0) = ["可以吗", "行吗", "行不行", "好吗", "好不好", "怎么样", "如何", "呢", "吗", "么"].iter().find_map(|w| y.strip_suffix(w)).map(str::trim) { return done(if y0.is_empty() { EDIT.into() } else { format!("这句像是在商量，没有改，也没有记进故事。要改，直接说“{x}{verb}{y0}”。") }) }
        if let Some(k) = d.actors.iter().position(|a| a.name.trim() == x || a.relation.trim() == x).filter(|_| x != y && x.chars().count() >= 2 && !(w.set || w.unclear || !w.asks.is_empty() || !w.subs.is_empty() || w.cuts > 0)) {
            let naming = verb.starts_with("改名") || verb == "改叫"; // 明说是在起名字
            let kin = who::title(&x) && who::title(&y) || !who::title(&x) && (who::nick_name(&y) && (who::nick_name(&x) || naming) || naming && (2..=4).contains(&y.chars().count()) && y.chars().all(|c| ('\u{4E00}'..='\u{9FFF}').contains(&c)) && !who::title(&y));
            if !kin { return if past { Order::No } else { done(EDIT.into()) } }
            if !free || !d.scenes.is_empty() { return done(format!("已经分好场了，“{x}”的叫法请到“角色”那一步改，现在没有动。")) } if d.actors.iter().enumerate().any(|(i, a)| i != k && a.name.trim() == y) { return done(format!("人物里已经有“{y}”了，没有改动。")) }
            // 只换说的是这个人的地方：“老师傅”里的“老师”、“同学们”里的“同学”、下着的“小雨”不动
            let was = who::sex(&d.actors[k]); let swap = |d: &Doc, v: &str| -> (String, usize) { let mut o = v.to_string(); let mut n = 0; let mut l: Vec<(usize, usize)> = who::hits(d, v).into_iter().filter(|h| h.k == k && &v[h.s..h.e] == x && !v[h.e..].starts_with('们') && !(["小雨", "小雪", "大雨", "大雪"].contains(&x.as_str()) && (["下着", "下起", "下了", "下", "飘着", "飘起", "飘", "场", "阵", "起了"].iter().any(|w| v[..h.s].ends_with(w)) || ["停", "越下", "下个", "淅", "纷", "变大", "变小", "转"].iter().any(|w| v[h.e..].starts_with(w))))).map(|h| (h.s, h.e)).collect(); l.sort(); l.dedup(); for (s, e) in l.into_iter().rev() { o.replace_range(s..e, &y); n += 1 } (o, n) };
            let mut n = 0; let keys: Vec<String> = d.form.get(&ty).map(|m| m.keys().cloned().collect()).unwrap_or_default(); for key in keys { let (o, c) = swap(d, &d.form[&ty][&key]); n += c; d.form.get_mut(&ty).unwrap().insert(key, o); }
            for i in 0..d.facts.len() { if d.facts[i].status == "confirmed" { let o = swap(d, &d.facts[i].value).0; d.facts[i].value = o } } for i in 0..d.lines.len() { let (a, b) = (swap(d, &d.lines[i].text).0, swap(d, &d.lines[i].quote).0); (d.lines[i].text, d.lines[i].quote) = (a, b) } // 台词里喊的“奶奶”也跟着换，不然和故事对不上
            let title = swap(d, &d.title).0; d.title = title; let a = &mut d.actors[k]; if a.relation.trim() == x { a.relation = y.clone() } if a.name.trim() == x { a.name = y.clone() } let pic = !a.photo.is_empty() || a.looks.iter().any(|l| !l.asset.is_empty());
            let turned = was.is_some() && who::sex(&d.actors[k]).is_some_and(|s| Some(s) != was) && d.form.get(&ty).is_some_and(|m| m.values().any(|v| v.contains(['他', '她'])));
            return done(format!("“{x}”改成了“{y}”{}。{}{}", if n > 0 { format!("，{}里的 {n} 处一起换了", if ["talk", "commerce", "product", "visit"].contains(&ty.as_str()) { "写好的内容" } else { "故事" }) } else { String::new() }, if turned { "故事里写的“他”“她”没有跟着改，请到“主线”里看一眼。" } else { "" }, if pic { "已经配好的照片和造型没有动，不合适的话到“角色”里换。" } else { "" }))
        }
    }
    // 问完了才说的“把写作业改成看电视”：说的是故事里现成的几个字，是想改那一句。这里不替他改（分不清是改写还是接着讲），说去哪里改；正回答着问题的（“把老房子改成民宿”）是回答
    if !asked && t.starts_with('把') && let Some(c) = SWAP.captures(t) && c[1].chars().count() >= 2 && c.get(3).is_none() && plan::answer(d, home(d)).contains(c[1].trim()) { return done(EDIT.into()) }
    // “小满穿红色校服，扎两个辫子”“小满今年七岁”“小满是个女孩”：说的是这个人，记在他身上，不占镜头。只在没有在问问题时这样收（正问着，这句多半是在回答）；后面带着动作的是故事
    if !asked && let Some(k) = (0..d.actors.len()).filter(|&k| { let n = d.actors[k].name.trim(); !n.is_empty() && t.starts_with(n) }).max_by_key(|&k| d.actors[k].name.len()) {
        let r = t[d.actors[k].name.trim().len()..].trim_start_matches(['，', ',', '：', ':', ' ']); let l: Vec<&str> = r.split(['，', ',', '、', '；']).map(str::trim).filter(|x| !x.is_empty()).collect();
        let is_a = |x: &str| ["是个", "是一个", "是位", "是一位", "是名", "是一名"].iter().find_map(|w| x.strip_prefix(w)).is_some_and(|r| (1..=6).contains(&r.chars().count()) && !who::doing(r) && !r.contains('的') && !r.starts_with('人'));
        if !l.is_empty() && r.chars().count() <= 30 && l.iter().all(|x| LOOKS.is_match(x) || is_a(x)) { let a = &mut d.actors[k]; let add = l.join("，"); if !a.features.contains(&add) { a.features = [a.features.trim(), &add[..]].into_iter().filter(|x| !x.is_empty()).collect::<Vec<_>>().join("，").chars().take(400).collect() }
            return done(format!("记在“{}”的人物特征里了：{add}。这一句不单独占镜头。{}", a.name, if a.looks.iter().any(|l| !l.asset.is_empty()) { "已经画好的造型图不会跟着变。" } else { "" })) }
    }
    Order::No
}
/// 一句话里说了几处要改的（“奶奶改成外婆，弟弟改成妹妹，30秒”）：从头数，每一小句单独都办得了，剩下的又明明白白全是设置，才一处一处办；有一小句认不准，整句照原来的听。回话、剩下的设置
fn several(d: &mut Doc, text: &str, asked: bool) -> Option<(String, String)> {
    let l: Vec<&str> = text.trim_end_matches(['。', '！', '!', ' ']).split(['，', ',', '；', ';']).map(str::trim).filter(|x| !x.is_empty()).collect(); if l.len() < 2 || text.chars().count() > 200 || text.contains(['“', '”', '\n', '：', ':', '。', '？', '?']) || adding(d) /* “王老师，小满的班主任”是一个人，不拆 */ { return None }
    // 书名号括着的片名到“》”就完了：后面逗号隔开的是另一句话，片名先改，剩下的照平常听（“标题改成《回家》，字大一点”）
    if let Some((head, tail)) = text.split_once(['，', ',']) && RETITLE.captures(head.trim()).is_some_and(|c| c.get(2).or(c.get(3)).is_some()) && !tail.trim().is_empty() && let Order::Done(s) = order(d, head.trim(), asked) { re!(KEEP0, r"^(?:其他|其它|别的|剩下的?|其余|结局|结尾|开头|故事|内容|人物|角色|时长|画幅)的?(?:地方|部分|内容)?都?(?:不动|不变|不改|照旧|保持不变|保持原样|不用改|不用动)[。！]?$"); return Some((s, if KEEP0.is_match(tail.trim()) { String::new() } else { tail.trim().to_string() })) }
    let mark = |d: &Doc| format!("{}|{:?}|{:?}|{:?}", d.title, d.form, d.actors.iter().map(|a| (&a.name, &a.relation, &a.features)).collect::<Vec<_>>(), d.facts.iter().map(|f| (&f.label, &f.value)).collect::<Vec<_>>());
    // 指令和明说的设置可以穿插着来（“片名改成回家，竖屏，结局改成奶奶笑了”）：指令一处一处办，设置攒着照平常那样听。结局后面跟的要是没写“改成”“时长”的短语（“三分钟”），分不清是结局里的话还是设置，整句照原来的听
    let mut t = d.clone(); let (mut say, mut sets, mut ended) = (vec![], vec![], false);
    for p in &l { let was = mark(&t); match order(&mut t, p, asked) { Order::Done(s) if mark(&t) != was => { say.push(s); ended = REEND.is_match(p) } _ => { re!(KEEP, r"^(?:其他|其它|别的|剩下的?|其余|结局|结尾|开头|故事|内容|人物|角色|时长|画幅)的?(?:地方|部分|内容)?都?(?:不动|不变|不改|照旧|保持不变|保持原样|不用改|不用动)$"); if KEEP.is_match(p) { continue } let w = read(p); let wish = !w.set && !w.asks.is_empty();
            if !((w.set || wish) && !w.unclear && w.rest.is_empty() && w.product.is_empty() && w.script.is_empty() && w.own.is_empty() && w.title.is_empty() && (w.asks.is_empty() || wish)) || hear::late(p) || ended && !(hear::explicit(p) || hear::hard(p)) { return None } sets.push(*p) } } }
    let rest = sets.join("，"); if say.is_empty() || !rest.is_empty() && !hear::strict(&rest, asked) { return None }
    *d = t; Some((say.concat(), rest))
}
/// 聊天里说的一句话：“改成 60 秒”是改设置，“温馨一点”是整片的要求，“不知道”是先空着，剩下的才是内容，记进该在的那一格。
/// 排好分镜以后设置不直接改（会影响现有镜头），只告诉去哪里改
pub fn heard(d: &mut Doc, text: &str, key: &str) -> Heard {
    let text = text.trim(); let quick = |say: &str, skip: bool| Heard { say: say.into(), skip, ..Default::default() }; let picked = d.chat.iter().rev().find(|m| m.role == "ai").is_some_and(|m| m.options.iter().any(|o| o == text));
    // 这个问题在表单里已经答过了，不拿聊天里的话盖掉
    let key = if !key.is_empty() && !plan::answer(d, key).is_empty() { brief::next_question(d).map(|q| st(&q, "key").to_string()).unwrap_or_default() } else { key.to_string() }; let key = &key[..];
    let words: Vec<&str> = text.split(['，', ',', '。', ' ']).filter(|x| !x.is_empty()).collect(); let all = |r: &[&Regex]| !words.is_empty() && words.iter().all(|x| r.iter().any(|r| r.is_match(x)));
    // “故事就停在……吗？”“对”：不换结局
    if !picked { if all(&[&*NOD]) { return if key == "ending" && !last_line(d).is_empty() { quick("好，就停在那里。", true) } else { Heard::default() } } if all(&[&*NOD, &*PASS]) { return if key.is_empty() || hinted(d) { Heard::default() } else { quick("好，这一项先空着，不替你编。", true) } }
        if Regex::new(r"^(?:再|更|稍微|尽量|能不能|要|想)*(?:短|长)(?:一)?(?:点儿?|些)[吧的。]*$").unwrap().is_match(text) { return quick(&format!("要多长，直接说秒数，比如“改成 20 秒”。现在是 {} 秒。", plan::sec(d.duration_ms)), false) } /* 口播、带货、产品、探店里“怎么使用”“多少钱”常常就是要讲的话：点明了是视频、导出、点数这些才算在问操作 */ if text.chars().count() <= 40 && HELP.is_match(text) && !text.contains('“') && (!["talk", "commerce", "product", "visit"].contains(&d.video_type.as_str()) || ["视频", "片子", "成片", "导出", "下载", "充值", "付费", "付款", "积分", "点数", "按钮", "下一步"].iter().any(|w| text.contains(w))) { return quick("这句没有记进片子：这里只记影片的内容。操作上的事，问一问“助手”；要是它本来就是片子里的一句话，加上引号再说一遍。", false) } }
    // 说的是改哪里、或者在闲聊：不当成故事内容。带着内容的（“加一个人：他在楼下等”），去掉那层壳接在故事后面，不算在回答眼下的问题
    let asked = !key.is_empty(); let (lead, left) = match if picked { None } else { several(d, text, asked) } { Some((s, r)) if r.is_empty() => return quick(&s, false), Some((s, r)) => (s, r), None => (String::new(), text.to_string()) }; let text = &left[..];
    let (own, pre, forced) = match if picked { Order::No } else { order(d, text, asked) } { Order::Done(s) => return quick(&format!("{lead}{s}"), false), Order::Tale(t, p) => (t, p, true), Order::No => (text.to_string(), lead, false) }; let (text, key) = (&own[..], if forced { "" } else { key });
    // 口播片正问“说给谁听”，来的却是一句“你有没有见过……？”：这是稿子里的话，接在稿子后面，那一问留着
    let key = if d.video_type == "talk" && key == "audience" && (text.ends_with(['？', '?', '吗']) || text.starts_with('你')) { "" } else { key };
    // 一长段“角色A……角色B……”的打斗：要逐条核对谁用什么、谁打中谁，不直接记进来
    if text.chars().count() > 80 && Regex::new(r"角色\s*[A-Za-z]").unwrap().find_iter(text).count() > 2 { return Heard { paste: true, ..Default::default() } }
    // 聊天里句子中间冒出来的“题目：”“标题：”“时间：”多半是故事里的话（“小满打开作文本，题目：我的奶奶”）：整句照原样记，不当标签拆。开头就是标签的（“标题：回家的路”）照旧
    re!(MIDLABEL, r"[^，,。；\n：:]{2,}[，,、]\s*(?:题目|标题|时间)\s*[：:]"); re!(HEADLABEL, r"^\s*[【\[]?\s*[\p{Han}A-Za-z]{2,6}\s*[】\]]?\s*[：:]");
    let mut w = if MIDLABEL.is_match(text) && !HEADLABEL.is_match(text) { hear::Want { rest: hear::tidy(text), ..Default::default() } } else { read(text) };
    // 以书名号开头、后面紧接着话的（“《小王子》掉在地上”）：书是故事里的东西，不是片名
    if !w.title.is_empty() && !w.rest.is_empty() && text.strip_prefix('《').and_then(|x| x.split_once('》')).is_some_and(|x| x.0 == w.title && x.1.starts_with(|c: char| c.is_alphanumeric())) { w.rest = format!("《{}》{}", w.title, w.rest); w.title.clear() }
    let bare = w.rest.is_empty() && w.product.is_empty() && w.script.is_empty() && w.own.is_empty() && w.ending.is_empty() && w.theme.is_empty() && w.cast.is_empty();
    // 问“讲什么”“卖什么”，答“英语”“竖屏拍摄”：说的是内容，不是设置
    let plain = picked || w.cuts == 0 && !hear::strict(text, asked && !forced) /* 写好镜号的脚本里每条的秒数是脚本自己的 */ || asked && !forced && (hear::late(text) || hear::soft(text)) || ["topic", "product", "subject", "shop", "audience"].contains(&key) && text.chars().count() <= 8 && !["改", "换", "要", "用", "说", "成", "秒", "分钟"].iter().any(|k| text.contains(k)) || !w.set && (w.asks.is_empty() || !hear::sure(text)) && w.subs.is_empty() && !(w.unclear && bare);
    let mut say: Vec<String> = if pre.is_empty() { vec![] } else { vec![pre] }; let free = d.shots.is_empty(); let mut rest = hear::tidy(text);
    if !plain {
        let mut got = vec![]; if w.ms > 0 && w.ms != d.duration_ms { got.push(format!("{} 秒", plan::sec(w.ms))); if free { d.duration_ms = w.ms } }
        if !w.aspect.is_empty() && w.aspect != d.aspect { got.push(match w.aspect.as_str() { "9:16" => "竖屏", "1:1" => "方形", _ => "横屏" }.into()); if free { d.aspect = w.aspect.clone() } }
        if !w.medium.is_empty() && w.medium != d.medium { got.push(lexicon::name_of("mediums", &w.medium)); if free { d.medium = w.medium.clone(); if !lexicon::style_fits(&d.style_id, &d.medium) { d.style_id.clear() } } }
        if !w.style.is_empty() && w.style != d.style_id { got.push(lexicon::name_of("styles", &w.style)); if free { d.style_id = w.style.clone() } }
        if let Some((l, x)) = &w.lang { let now = if d.language.default == "zh" { d.language.dialect.clone() } else { String::new() }; if *l != d.language.default || !x.is_empty() && *x != now { got.push(if l == "zh" { plan::lang_name(if x.is_empty() { "zh-CN" } else { x }) } else { lexicon::name_of("langs", l) }); if free { d.language.default = l.clone(); if !x.is_empty() { d.language.dialect = x.clone() } } } }
        if w.one_take && !d.one_take { got.push("一镜到底".into()); if free { d.one_take = true } } let kind = !w.kind.is_empty() && (w.kind != d.video_type || w.kind == "custom" && !w.custom.is_empty() && w.custom != d.custom_type) && bare;
        if !got.is_empty() { say.push(if free { let j = got.join("、"); format!("已改成{}{j}。", if j.starts_with(|c: char| c.is_ascii_alphanumeric()) { " " } else { "" }) } else { format!("分镜已经排好了，改成{}会影响现有镜头，请到“时长”或“呈现”里确认后再改，现在还没有动。", got.join("、")) }) } else if w.set && bare && !kind && !w.unclear { say.push("现在就是这样设的，不用改。这句没有记进内容。".into()) }
        if w.unclear && w.ms == 0 { say.push(format!("时长没听准，现在是 {} 秒，直接说“改成 60 秒”就行。", plan::sec(d.duration_ms))) } if kind { say.push(format!("想换成{}，请到“类型”那一步选，已经写的内容不会丢。", if w.custom.is_empty() { lexicon::name_of("types", &w.kind) } else { format!("“{}”", w.custom) })) }
        if !w.asks.is_empty() { for x in &w.asks { wish(d, "要求", x) }
            // 画面做得到的才会发给视频模型；说的是音乐、旁白、节奏、结尾的，照实说它不发，去哪里改
            let (go, stay): (Vec<&String>, Vec<&String>) = w.asks.iter().partition(|x| plan::pictured(x)); let join = |l: &[&String]| l.iter().map(|x| x.as_str()).collect::<Vec<_>>().join("；");
            if !go.is_empty() { say.push(format!("“{}”记成整片的要求{}。", join(&go), if free { "" } else { "，会写进发给模型的文字，镜头不用重排" })) }
            if !stay.is_empty() { say.push(format!("“{}”也记下了。这类要求不是一段画面做得到的，不会写给视频模型：配乐、旁白到“声音字幕”里定，节奏、结尾和时长在分镜里改。", join(&stay))) } } if !w.subs.is_empty() { wish(d, "字幕", &w.subs); say.push("字幕的要求记下了，成片后到“声音字幕”里逐句改，台词的语言不变。".into()) }
        rest = if bare { String::new() } else if !w.rest.is_empty() { std::mem::take(&mut w.rest) } else { [std::mem::take(&mut w.product), std::mem::take(&mut w.script)].concat() };
    } else if w.cuts > 0 { rest = w.rest.clone() }
    // 写了标签的，各归各的格
    if w.cuts > 0 || !w.own.is_empty() || !w.cast.is_empty() || !w.ending.is_empty() || !w.title.is_empty() && text.contains(['：', ':']) {
        let put = |d: &mut Doc, say: &mut Vec<String>, k: &str, v: &str| { let was = plan::answer(d, k); let name = box_name(d, k); let add = ["proof", "demo", "shop", "signature"].contains(&k) && !was.is_empty() && !was.contains(v);
            say.push(if was.is_empty() || was == v { format!("“{name}”记成了“{v}”。") } else if add { format!("“{name}”里补上了“{v}”，原来写的“{was}”还在。") } else { format!("“{name}”改成了“{v}”，原来写的是“{was}”。") }); d.form.entry(d.video_type.clone()).or_default().insert(k.into(), if add { format!("{}；{v}", was.trim_end_matches(['。', '；'])) } else { v.into() }); };
        if !w.title.is_empty() { d.title = title(&w); say.push(format!("片名改成了《{}》。", d.title)) } let mut more = vec![]; for (k, v) in std::mem::take(&mut w.own) { match k.as_str() { "place" => { add_fact(d, "地点", &v, &v, true); say.push(format!("地点记成了“{v}”。")) } "time" => { add_fact(d, "时间", &v, &v, true); say.push(format!("时间记成了“{v}”。")) } _ if field(d, &k) => put(d, &mut say, &k, &v), _ => more.push(v) } }
        if !w.ending.is_empty() { let k = last_key(d); if k.is_empty() { more.push(w.ending.clone()) } else { put(d, &mut say, k, &w.ending) } } let mut new = vec![]; let list = w.cast.replace(['和', '跟', '与'], "、"); for (n, t, f) in hear::roster(&list).into_iter().map(|(n, t, f)| (["她的", "他的", "它的", "我的"].iter().find_map(|p| n.strip_prefix(p)).unwrap_or(&n).to_string(), t, f)).filter(|x| !x.0.trim().is_empty()) { if !d.actors.iter().any(|a| a.name.trim() == n.trim()) { new.push(format!("“{n}”")) } cast(d, &n, &t, &f); add_fact(d, "人物", &n, &w.cast, true) } if !new.is_empty() { say.push(format!("加了人物{}。", new.join("、"))) }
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
    d.form.entry(ty.clone()).or_default().insert(at.clone(), kept); if !free { say.push(REDO.into()) }
    // 人物、地点记下来；已经定了的地点天气，不因为顺口提到别处就换掉
    let change = ["改在", "改到", "换到", "换在", "搬到", "不对", "不是", "应该是", "地点", "天气"].iter().any(|k| text.contains(k)); /* “学校改成寄宿制”里的“改”不是在换地点 */ for (l, v, q) in brief::facts(&rest) { if ty == "talk" && ["天气", "时间", "结局"].contains(&l.as_str()) || ["audience", "topic", "script"].contains(&&at[..]) && l != "人物" { continue } match d.facts.iter().position(|f| f.label == l && f.status == "confirmed") { Some(i) if l != "人物" => if l == "结局" || change { (d.facts[i].value, d.facts[i].quote) = (v, q) }, _ => add_fact(d, &l, &v, &q, true) } }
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
    /// 人物图放不下的先收着：换成口播只露一张，出镜的也只有他；换回来都露出来；去掉露着的那张，收着的不自己顶上来；升上去，收着的留在角色里，不出镜
    #[test] fn pictures_that_do_not_fit_are_set_aside() {
        let (a, _dir) = crate::app::tests::app(); let u = create_user(&a, "boss", "12345678", true, true).unwrap(); let mut d = Doc::blank(); graded(&mut d, "entry", "海边日出").unwrap(); d.video_type = "film".into(); d.actors = (1..=3).map(|i| Actor { id: format!("C0{i}"), name: format!("人物 {i}"), looks: vec![Look { id: "K1".into(), asset: format!("lib:p{i}"), ..Default::default() }], ..Default::default() }).collect(); plan::easy(&mut d); let p = new_project(&a.db(), &u, &d).unwrap(); let id = p.id.clone();
        let put = |seq: i64, patch: Value| crate::app::patch(&mut a.db(), &u, &id, seq, &patch, &json!({})).unwrap().0; let is = |d: &Doc| (d.actors.iter().map(|a| if a.aside { format!("({})", a.id) } else { a.id.clone() }).collect::<Vec<_>>().join(" "), d.shots[0].actors.join(" "), plan::easy_pics(d).iter().map(|x| x.1.clone()).collect::<Vec<_>>().join(" ")); let eq = |d: &Doc, a: &str, b: &str, c: &str| assert_eq!(is(d), (a.to_string(), b.to_string(), c.to_string()));
        eq(&p.doc, "C01 C02 C03", "C01 C02 C03", "人物 1 人物 2 人物 3"); let p = put(p.seq, json!({"video_type": "talk"})); eq(&p.doc, "C01 (C02) (C03)", "C01", "人物 1"); let p = put(p.seq, json!({"video_type": "commerce"})); eq(&p.doc, "C01 C02 (C03)", "C01 C02", "人物 1 人物 2"); let p = put(p.seq, json!({"video_type": "talk"}));
        let two = p.doc.clone(); let left: Vec<Actor> = p.doc.actors[1..].to_vec(); let p = put(p.seq, json!({"actors": left})); eq(&p.doc, "(C02) (C03)", "", ""); let p = put(p.seq, json!({"video_type": "film"})); eq(&p.doc, "C02 C03", "C02 C03", "人物 2 人物 3"); let p = put(p.seq, json!({"video_type": "talk", "actors": two.actors})); eq(&p.doc, "C01 (C02) (C03)", "C01", "人物 1");
        let mut up = p.doc.clone(); up.level = "plus".into(); grade(&p.doc, &mut up, true).unwrap(); assert_eq!((up.actors.len(), up.actors.iter().any(|a| a.aside), up.shots[0].actors.clone()), (3, false, vec!["C01".to_string()]));
    }
    /// 只能往上换；新手版的那一镜跟着片长走；升上去以后空架子拿掉、类型重新选，提示词留着；拍过的那一镜留下
    #[test] fn a_level_only_goes_up() {
        // 自动起的片名：头一句够长就用它，太长的断开带省略号
        assert_eq!(["末班车要开了，她在站台上回头", "给上班族讲三个颈椎放松的小动作，坐着就能做", ""].map(named), ["末班车要开了", "给上班族讲三个颈椎放松的小…", "未命名影片"]);
        let (a, _dir) = crate::app::tests::app(); let u = create_user(&a, "boss", "12345678", true, true).unwrap();
        let mut d = Doc::blank(); graded(&mut d, "entry", "海边日出").unwrap(); assert!(graded(&mut Doc::blank(), "gold", "").is_err()); let p = new_project(&a.db(), &u, &d).unwrap(); let id = p.id.clone();
        let put = |seq: i64, patch: Value| crate::app::patch(&mut a.db(), &u, &id, seq, &patch, &json!({}));
        let (q, _, more) = put(p.seq, json!({"duration_ms": 20_000, "ask": "海边日出，海鸥飞过", "words": ["impact.force.2", "nothing"], "talk": {"on": true, "text": "甲：你看。"}})).unwrap(); assert!(more && q.doc.shots[0].end_ms == 20_000 && q.doc.ask == "海边日出，海鸥飞过" && q.doc.words == ["impact.force.2"] && q.doc.talk.lines() == ["甲：你看。"]);
        // 还没拍的，拿他放的图当封面：先环境，后人物
        { let mut d = q.doc.clone(); d.actors.push(Actor { id: "C01".into(), looks: vec![Look { asset: "lib:who".into(), ..Default::default() }], ..Default::default() }); assert_eq!(d.cover(), "lib:who"); d.scenes[0].place.asset = "lib:at".into(); assert_eq!(d.cover(), "lib:at"); }
        // 片名跟着故事走；自己改过名的不动
        assert_eq!(q.doc.title, "海边日出"); let (q, _, _) = put(q.seq, json!({"ask": "雨夜，末班车进站了"})).unwrap(); assert_eq!(q.doc.title, "末班车进站了"); let (q, _, _) = put(q.seq, json!({"ask": ""})).unwrap(); assert_eq!(q.doc.title, "未命名影片"); let (q, _, _) = put(q.seq, json!({"title": "我的片子"})).unwrap(); let (q, _, _) = put(q.seq, json!({"ask": "海边日出，海鸥飞过"})).unwrap(); assert_eq!(q.doc.title, "我的片子");
        assert!(put(q.seq, json!({"level": "gold"})).is_err()); assert!(put(q.seq, json!({"ask": "字".repeat(4001)})).is_err());
        // 升级网站那一刻还开着的旧页面，连着写好的故事一起带来一栏早就没有了的“首帧、尾帧”：故事照存，那一栏不理
        let (q, _, _) = put(q.seq, json!({"ask": "海边日出，海鸥飞过来", "frames": {"first": "lib:a", "last": ""}})).unwrap(); assert_eq!(q.doc.ask, "海边日出，海鸥飞过来"); assert!(put(q.seq, json!({"tail": 1})).is_err()); let (q, _, _) = put(q.seq, json!({"ask": "海边日出，海鸥飞过"})).unwrap();
        let (r, _, _) = put(q.seq, json!({"level": "plus"})).unwrap(); assert_eq!((r.doc.level.as_str(), r.doc.shots.len(), r.doc.video_type.as_str(), r.doc.ask.as_str(), r.doc.last_step.as_str(), r.doc.duration_ms), ("plus", 0, "", "海边日出，海鸥飞过\n甲说：“你看。”", "type", 20_000)); assert!(r.doc.words.is_empty() && r.doc.talk == Default::default() && r.doc.facts.iter().any(|f| f.value.contains("冲击波")), "{:?}", r.doc.facts);
        assert!(format!("{:?}", put(r.seq, json!({"level": "entry"})).err().unwrap()).contains("只能往上换"));
        let (s, _, _) = put(r.seq, json!({"level": "master"})).unwrap(); assert_eq!(s.doc.level, ""); assert!(put(s.seq, json!({"level": "plus"})).is_err());
        // 下过单、还没排进粗剪就升：那一镜也留着，选过的类型留着，以前一律记成“短片”的重新选；“画面”那一场改叫第 1 场，环境图还在那一场
        let mut d = Doc::blank(); graded(&mut d, "entry", "海边日出，一只海鸥飞过").unwrap(); assert_eq!(d.title, "海边日出"); d.scenes[0].place.asset = "lib:a".into(); d.video_type = "film".into(); let old = d.clone(); d.level = "plus".into(); grade(&old, &mut d, true).unwrap(); assert_eq!((d.shots.len(), d.shots[0].action.as_str(), d.scenes[0].place.asset.as_str(), d.scenes[0].title.as_str(), d.video_type.as_str()), (1, "海边日出，一只海鸥飞过", "lib:a", "第 1 场", "film")); { let mut o = old.clone(); (o.video_type, o.custom_type) = ("custom".into(), "短片".into()); let mut d = o.clone(); d.level = "plus".into(); grade(&o, &mut d, true).unwrap(); assert_eq!(d.video_type, ""); }
        let mut d = old.clone(); d.level = "plus".into(); grade(&old, &mut d, false).unwrap(); assert!(d.shots.is_empty());
        // 台词怎么带过去
        let up = |kind: &str, own: &[&str], ask: &str, talk: &str, made: bool| { let mut o = Doc::blank(); graded(&mut o, "entry", ask).unwrap(); o.video_type = kind.into(); o.talk = crate::doc::Talk { on: true, text: talk.into() }; o.actors = own.iter().enumerate().map(|(i, n)| Actor { id: format!("C{:02}", i + 1), name: n.to_string(), ..Default::default() }).collect(); let mut d = o.clone(); d.level = "plus".into(); grade(&o, &mut d, made).unwrap(); d }; let said = |d: &Doc| d.lines.iter().map(|l| format!("{} {}", l.actor_id, l.text)).collect::<Vec<_>>(); let names = |d: &Doc| d.actors.iter().map(|a| a.name.clone()).collect::<Vec<_>>();
        const RENT: &str = "刚租房的朋友看过来。\n第一点：签合同之前先问清楚水电费。\n重点来了：千万别交现金。";
        // 口播：都是那一个人说的，“第一点”留在话里；没放人物图的记在旁白上。还没拍的，写好的台词就是稿子，故事是讲什么
        let d = up("talk", &["人物 1"], "讲租房", RENT, true); assert_eq!((names(&d), said(&d), d.audio.source.as_str()), (vec!["人物 1".to_string()], RENT.lines().map(|l| format!("C01 {l}")).collect::<Vec<_>>(), "dub")); let d = up("talk", &[], "讲租房", RENT, true); assert!(d.actors.is_empty() && said(&d)[0].starts_with("narrator ") && d.language.narrator == "on");
        let d = up("talk", &["人物 1"], "讲租房", RENT, false); assert_eq!((d.ask.as_str(), d.form["talk"]["topic"].as_str(), d.form["talk"]["script"].as_str(), d.lines.len()), ("讲租房", "讲租房", RENT, 0)); assert_eq!(said(&Doc { lines: plan::script_lines(&d).unwrap(), ..d.clone() }), RENT.lines().map(|l| format!("C01 {l}")).collect::<Vec<_>>());
        // 故事片：旁白归旁白，不变成一个人；拍过的，镜头里只留故事，话都在台词表里
        let d = up("film", &[], "外婆站在面馆门口", "旁白：很久以前，这里是一片海。\n小满（笑着）：外婆，我走啦！\n外婆：路上慢点。", true); assert_eq!((names(&d).join(" "), said(&d), d.language.narrator.as_str(), d.shots[0].action.as_str(), d.shots[0].actors.len()), ("小满 外婆".into(), vec!["narrator 很久以前，这里是一片海。".to_string(), "C01 外婆，我走啦！".into(), "C02 路上慢点。".into()], "on", "外婆站在面馆门口", 2));
        // 故事写得很长、还没拍：后面接的台词一句不少，接着还能存
        let d = up("film", &[], &"她".repeat(3980), "老板：多放辣不？\n短发女生：多放！我每天都来，你还不知道吗？", false); assert!(d.ask.ends_with("短发女生说：“多放！我每天都来，你还不知道吗？”") && d.ask.contains("老板说：“多放辣不？”") && d.lines.is_empty()); let mut e = d.clone(); e.title = "换个名".into(); grade(&d, &mut e, false).unwrap();
        // 停在“成片”那一页升档：回到选类型，不留在这一档没有的页上
        let mut was = old.clone(); was.last_step = "film".into(); let mut d = was.clone(); d.level = "plus".into(); grade(&was, &mut d, true).unwrap(); assert_eq!(d.last_step, "type");
        // 拍过了再升：那一镜留着，提示词写进去
        let mut d = Doc::blank(); graded(&mut d, "entry", "雨夜码头").unwrap(); d.timeline.push(Clip { id: "K1".into(), asset: "ast_k1".into(), ..Default::default() }); d.talk = crate::doc::Talk { on: true, text: "甲：走吧。".into() }; let p = new_project(&a.db(), &u, &d).unwrap(); let id = p.id.clone();
        let (t, _, _) = crate::app::patch(&mut a.db(), &u, &id, p.seq, &json!({"level": "master"}), &json!({})).unwrap(); assert_eq!((t.doc.shots.len(), t.doc.shots[0].action.as_str(), t.doc.level.as_str()), (1, "雨夜码头", ""));
        // 成片先用片子自己的声音；头一次配上音，跟着改用配音；自己又换回原声的，再配也不动
        assert_eq!(t.doc.audio.source, "orig"); let dub = |p: &Doc, n: &str| { let mut l = p.lines.clone(); l[0].audio = n.into(); json!({"lines": l}) }; let (t, _, _) = crate::app::patch(&mut a.db(), &u, &id, t.seq, &dub(&t.doc, "ast_a"), &json!({})).unwrap(); assert_eq!(t.doc.audio.source, "dub"); let mut au = t.doc.audio.clone(); au.source = "orig".into(); let (t, _, _) = crate::app::patch(&mut a.db(), &u, &id, t.seq, &json!({"audio": au}), &json!({})).unwrap(); let (t, _, _) = crate::app::patch(&mut a.db(), &u, &id, t.seq, &dub(&t.doc, "ast_b"), &json!({})).unwrap(); assert_eq!(t.doc.audio.source, "orig");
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
    /// 聊天里十拿九稳是在说“改哪里”的几种说法：片名、结局、地点、加人、加一句、去掉一句、给人换叫法、说长相。改得了的直接改，改不了的说去哪里改，故事里不多出这些话
    #[test]
    fn chat_edits_are_not_the_story() {
        let make = |t: &str| { let mut d = Doc::blank(); begin(&mut d, t, None); crate::api::story_sync(&mut d); plan::hear(&mut d, t); d }; let tale = |d: &Doc| plan::answer(d, "moment"); let who = |d: &Doc| d.actors.iter().map(|a| a.name.clone()).collect::<Vec<_>>().join("、");
        let mut d = make("小满放学回家，发现奶奶坐在门口等她，弟弟在一边写作业。"); let was = tale(&d); let name = d.title.clone(); assert_eq!(who(&d), "小满、奶奶、弟弟");
        // 闲聊、请它代写、问片子好不好、没说清要改成什么的：不记，什么都不动，也不算回答了眼下的问题
        for t in ["今天天气怎么样", "今天天气怎么样？", "你是哪个公司做的？", "你是谁", "帮我想个片名", "哈哈哈", "你好", "结局是不是太仓促了", "故事怎么样", "片名叫什么好呢", "片名改成什么比较好", "片名改成你还好吗", "地点改成哪里比较好", "结局改成什么比较好", "把结局改成开放式的", "结局改成悲剧", "换个结局", "再加一个人", "加一个人：随便", "加一个人，是个女的", "最后加一个镜头", "第二个镜头删掉", "时间改成她最大的敌人", "结局改成奶奶睡着了，片名换成什么好"] {
            let h = heard(&mut d, t, "goal"); assert!(h.rest.is_empty() && !h.skip && !h.say.is_empty(), "{t} {h:?}"); assert_eq!((tale(&d), plan::answer(&d, "goal"), plan::answer(&d, "ending"), who(&d), d.title.clone(), d.facts.iter().filter(|f| ["地点", "时间", "天气"].contains(&&f.label[..])).count()), (was.clone(), String::new(), String::new(), "小满、奶奶、弟弟".to_string(), name.clone(), 0), "{t} {h:?}") }
        // 片名：书名号里的照抄；“改成了”的“了”是语气，“了不起”的“了”、“回家吧”的“吧”是名字的一部分
        for (t, x) in [("片名改成《回家》", "回家"), ("片名改成了回家", "回家"), ("片名叫了不起的奶奶", "了不起的奶奶"), ("标题就叫《回家》吧", "回家"), ("把片名改一下，叫等你回家", "等你回家"), ("片名叫我们回家吧", "我们回家吧"), ("片名改成《你还好吗》", "你还好吗")] { let h = heard(&mut d, t, "goal"); assert_eq!(d.title, x, "{t} {h:?}"); assert!(h.rest.is_empty() && h.say.contains(x) && plan::answer(&d, "goal").is_empty() && tale(&d) == was, "{t} {h:?}") }
        // 结局：后面的话原样记，一个字不削；里面有人说话的也照记
        for (t, x) in [("结局改成奶奶把伞递给小满，两个人一起走回家", "奶奶把伞递给小满，两个人一起走回家"), ("把结局改成奶奶把伞递给小满", "奶奶把伞递给小满"), ("结尾换成两个人一起吃晚饭。", "两个人一起吃晚饭"), ("结局改成两个人和好了", "两个人和好了"), ("结局改成奶奶的病好了", "奶奶的病好了"), ("结局改成了奶奶去世", "奶奶去世"), ("结局改成了结这一切，小满转身离开", "了结这一切，小满转身离开"), ("结尾改成他问她：我们重新开始，好不好", "他问她：我们重新开始，好不好")] {
            let h = heard(&mut d, t, "obstacle"); assert!(h.rest.is_empty() && h.say.contains("结局"), "{t} {h:?}"); assert_eq!((plan::answer(&d, "ending"), plan::answer(&d, "obstacle"), tale(&d)), (x.to_string(), String::new(), was.clone()), "{t}") }
        // 地点、时间、天气：听得出来的才改；“场景换成十年后”是故事
        let h = heard(&mut d, "地点改成校门口", ""); assert!(d.facts.iter().any(|f| f.label == "地点" && f.value == "校门口"), "{:?} {}", d.facts, h.say); let h = heard(&mut d, "天气改成下雪", ""); assert!(d.facts.iter().any(|f| f.label == "天气" && f.value.contains('雪')), "{:?} {h:?}", d.facts); let h = heard(&mut d, "时间改成傍晚", ""); assert!(d.facts.iter().any(|f| f.label == "时间" && f.value == "傍晚"), "{:?} {h:?}", d.facts); assert_eq!(tale(&d), was);
        let mut e = d.clone(); let h = heard(&mut e, "场景换成十年后", ""); assert!(tale(&e).ends_with("场景换成十年后") && d.facts.iter().filter(|f| f.label == "地点").count() == e.facts.iter().filter(|f| f.label == "地点").count(), "{h:?} {:?}", e.facts);
        // 删人：不在这里删，说清楚去哪里；故事原样
        for t in ["删掉弟弟", "把弟弟去掉", "不要弟弟出现", "弟弟不要了"] { let h = heard(&mut d, t, ""); assert!(h.rest.is_empty() && h.say.contains("角色"), "{t} {h:?}"); assert_eq!((tale(&d), who(&d)), (was.clone(), "小满、奶奶、弟弟".to_string()), "{t}") }
        // 加人：只说是谁的只建角色；带着做什么的，去掉“加一个人”接在故事后面，不记成眼下那个问题的回答
        let h = heard(&mut d, "加一个人：小满的同学阿强", "goal"); assert!(who(&d).ends_with("阿强") && tale(&d) == was && h.say.contains("阿强"), "{} {h:?}", who(&d));
        let h = heard(&mut d, "加一个邻居王叔，他在旁边浇花", "goal"); assert!(tale(&d).ends_with("邻居王叔在旁边浇花") && !tale(&d).contains("加一个") && plan::answer(&d, "goal").is_empty() && who(&d).contains("王叔"), "{} {h:?}", tale(&d));
        heard(&mut d, "加一条狗，叫旺财", ""); assert!(d.actors.iter().any(|a| a.name == "旺财" && a.relation == "狗"), "{}", who(&d)); heard(&mut d, "加一只猫", ""); assert!(who(&d).ends_with("猫"), "{}", who(&d)); let h = heard(&mut d, "加个人，叫小树", ""); assert!(who(&d).ends_with("小树"), "{} {h:?}", who(&d)); let n = d.actors.len();
        heard(&mut d, "加一个人：小满的同学阿强，在楼下等她", ""); assert!(tale(&d).ends_with("小满的同学阿强在楼下等她") && d.actors.len() == n, "{} {}", tale(&d), who(&d)); heard(&mut d, "加一个人物：一个穿黑衣的男人站在街角抽烟", ""); assert!(tale(&d).ends_with("一个穿黑衣的男人站在街角抽烟") && !tale(&d).contains("人物："), "{}", tale(&d));
        // 加一个镜头、加一句旁白：去掉那层壳，后面的话一个字不削
        heard(&mut d, "最后加一个镜头：阿强递给小满一把伞", ""); assert!(tale(&d).ends_with("阿强递给小满一把伞") && !tale(&d).contains("镜头"), "{}", tale(&d)); heard(&mut d, "最后加一个镜头：小满和弟弟和好了", "goal"); assert!(tale(&d).ends_with("小满和弟弟和好了") && plan::answer(&d, "goal").is_empty(), "{}", tale(&d)); heard(&mut d, "加一句：奶奶笑了", ""); assert!(tale(&d).ends_with("奶奶笑了") && !tale(&d).contains("加一句"), "{}", tale(&d));
        heard(&mut d, "加一句旁白：那天的雨很大", ""); assert!(tale(&d).ends_with("旁白：“那天的雨很大”"), "{}", tale(&d)); heard(&mut d, "加一句旁白：我们回家吧", ""); assert!(tale(&d).ends_with("旁白：“我们回家吧”"), "{}", tale(&d)); let h = heard(&mut d, "开头加一句旁白：那年我七岁", ""); assert!(h.say.contains("接在了故事最后") && tale(&d).ends_with("旁白：“那年我七岁”"), "{h:?}");
        // 去掉一句：照故事里的原话说几个字才找得到；找不到的不动、也不记
        let n = tale(&d); let h = heard(&mut d, "不要王叔浇花那句", ""); assert!(h.say.contains("没有找到") && h.rest.is_empty() && tale(&d) == n, "{h:?}"); let h = heard(&mut d, "不要在旁边浇花那句", ""); assert!(!tale(&d).contains("浇花") && tale(&d).contains("一把伞") && h.say.contains("拿掉了“邻居王叔在旁边浇花”"), "{} {h:?}", tale(&d));
        // 给人换叫法：故事、片名、记下的事一起换
        let h = heard(&mut d, "奶奶改成爷爷", ""); assert!(who(&d).contains("爷爷") && !who(&d).contains("奶奶") && tale(&d).contains("爷爷坐在门口") && !tale(&d).contains("奶奶"), "{} {} {h:?}", who(&d), tale(&d)); assert!(d.facts.iter().all(|f| !f.value.contains("奶奶")), "{:?}", d.facts);
        // 长相、年纪记在人身上，不占镜头；后面带着动作的是故事
        let n = tale(&d); let h = heard(&mut d, "小满穿红色校服，扎两个辫子", ""); assert_eq!(d.actors[0].features, "穿红色校服，扎两个辫子"); assert!(tale(&d) == n && h.rest.is_empty(), "{h:?}"); let h = heard(&mut d, "小满穿过马路，跑向爷爷", ""); assert!(tale(&d).ends_with("小满穿过马路，跑向爷爷"), "{h:?}");
        // 设置照旧归设置；排好分镜以后不直接动
        let h = heard(&mut d, "时长改成20秒", ""); assert_eq!(d.duration_ms, 20000, "{h:?}"); let h = heard(&mut d, "横屏改成竖屏", ""); assert_eq!(d.aspect, "9:16", "{h:?}");
        (d.scenes, d.shots) = plan::propose(&d); let n = tale(&d); let h = heard(&mut d, "爷爷改成外公", ""); assert!(h.say.contains("没有动") && who(&d).contains("爷爷") && tale(&d) == n, "{h:?}"); let h = heard(&mut d, "地点改成操场", ""); assert!(h.say.contains("场景") && !d.facts.iter().any(|f| f.value == "操场"), "{h:?}");
    }
    /// 三位复查员查出来的：像指令的故事内容不能被吞掉、改坏。认不准的一律照内容记，一个字不动；人物、片名、时长、语言都不跟着变
    #[test]
    fn chat_edits_do_not_eat_the_story() {
        let make = |t: &str| { let mut d = Doc::blank(); begin(&mut d, t, None); crate::api::story_sync(&mut d); plan::hear(&mut d, t); d }; let tale = |d: &Doc| plan::answer(d, "moment"); let who = |d: &Doc| d.actors.iter().map(|a| a.name.clone()).collect::<Vec<_>>().join("、"); let start = "小满放学回家，发现奶奶坐在门口等她，弟弟在一边写作业。";
        // 正问着“主角最想做成什么事”：这些都是回答，照原话记
        for t in ["小满背着书包走进教室", "小满穿着雨衣冲进雨里", "奶奶围着围裙在厨房忙", "小满脸红了", "小满头发湿了", "小满脸上全是泥", "小满戴着红领巾跑出校门", "奶奶拄着拐杖走过来", "奶奶戴着老花镜缝衣服", "不要回家", "不要等她", "不要写作业", "删掉门口", "奶奶换成了一件新棉袄", "奶奶把旧毛衣改成围巾", "加入一个陌生人的群聊后，小满的生活变了", "加一个新同学转到班上，小满和她成了朋友",
            "小满穿红色校服", "奶奶是个盲人", "小满身高不够", "小满七岁，弟弟五岁", "只有十分钟", "只要十分钟", "她说英语", "竖着的", "时间应该是最大的问题", "天气应该是最大的阻碍", "时间变成了她最大的敌人", "天气变成了最大的麻烦", "场景换到十年后", "学校改成寄宿制", "把老房子改成民宿", "把写作业改成看电视", "不要忘了妈妈说的那句话", "多一个朋友", "加一个医生给奶奶治病", "给我起名字的奶奶", "小满问老板一根冰棍多少钱", "题目改成了三道", "两个人和好了", "小满当上了小组长", "加一只猫，叫声很凶", "再加一个人，就凑够一桌麻将了", "添一个孙子，老两口乐坏了", "加一个保安，小区就安全了", "天气应该是最大的麻烦", "地点是哪里不重要"] {
            let mut d = make(start); let (name, ms, lang, shape) = (d.title.clone(), d.duration_ms, d.language.default.clone(), d.aspect.clone()); let h = heard(&mut d, t, "goal"); assert_eq!(plan::answer(&d, "goal"), t, "{t} {h:?}"); assert!(d.actors.iter().all(|a| a.features.is_empty()) && who(&d).starts_with("小满、奶奶、弟弟") && tale(&d) == start.trim_end_matches('。') && plan::answer(&d, "ending").is_empty(), "{t} {} {}", who(&d), tale(&d));
            assert_eq!((d.title.clone(), d.duration_ms, d.language.default.clone(), d.aspect.clone()), (name, ms, lang, shape), "{t}"); if t.contains("时间") || t.contains("天气") || t.contains("场景") || t.contains("学校") { assert!(!d.facts.iter().any(|f| ["地点", "时间", "天气"].contains(&&f.label[..]) && (f.value.contains("最大") || f.value.contains("十年") || f.value.contains("寄宿"))), "{t} {:?}", d.facts) } }
        // 问完了才说的：一样照原话接在故事后面
        for t in ["奶奶戴上眼镜", "小满穿上外套", "小满穿鞋", "小满是一个人回家", "她把照片删了", "小满把口罩拿掉", "奶奶把围裙去掉", "拿掉面具", "弟弟把作业改成画画", "小满戴着耳机理发", "学校改成寄宿制", "加一个医生给奶奶治病", "小满问老板一根冰棍多少钱", "奶奶换成了一件新棉袄", "多一个朋友", "给我起名字的奶奶", "小满当上了小组长", "场景换到十年后"] { let mut d = make(start); let name = d.title.clone(); let h = heard(&mut d, t, ""); assert!(tale(&d).ends_with(t) && d.actors.iter().all(|a| a.features.is_empty()) && who(&d).starts_with("小满、奶奶、弟弟") && d.title == name, "{t} {h:?} {}", tale(&d)) }
        // 说的是要改人物、改情节，这里改不了的：不记进故事，也不乱改名字，说去哪里改
        for t in ["奶奶改叫她的小名", "弟弟改成在看电视", "小满改成一个人回家", "把小满改成女孩", "小满改成短发", "小满改成十岁", "把奶奶改成年轻一点", "小满改成小组长", "小满改成小白鞋", "小满改成高马尾", "小满改成黄头发"] { for key in ["goal", ""] { let mut d = make(start); let h = heard(&mut d, t, key); assert!(h.rest.is_empty() && h.say.contains("主线") && h.say.contains("角色"), "{t} {h:?}"); assert_eq!((who(&d), tale(&d), plan::answer(&d, "goal")), ("小满、奶奶、弟弟".to_string(), start.trim_end_matches('。').to_string(), String::new()), "{t}") } }
        let mut d = make(start); let h = heard(&mut d, "把写作业改成看电视", ""); assert!(h.rest.is_empty() && h.say.contains("主线") && tale(&d) == start.trim_end_matches('。'), "{h:?}");
        // 换叫法：称呼换称呼、小名换小名、明说“改名叫”的才换；句尾的“了”“吧”不算进名字
        let mut d = make(start); heard(&mut d, "把弟弟换成了妹妹", ""); assert_eq!(who(&d), "小满、奶奶、妹妹"); heard(&mut d, "妹妹改成哥哥", ""); assert_eq!(who(&d), "小满、奶奶、哥哥"); heard(&mut d, "小满改成小雨了", ""); assert_eq!(who(&d), "小雨、奶奶、哥哥"); heard(&mut d, "小雨改名叫李想", ""); assert_eq!(who(&d), "李想、奶奶、哥哥"); assert!(tale(&d).starts_with("李想放学回家"), "{}", tale(&d));
        // 去掉一句：只去那一小句，回话写明去掉的是哪句；带引号的不动；最后一句能去
        let mut d = make("小满放学回家，发现奶奶坐在门口等她，弟弟在一边写作业。小满的同学阿强，在楼下等她。"); let h = heard(&mut d, "不要写作业那句", ""); assert_eq!(tale(&d), "小满放学回家，发现奶奶坐在门口等她。小满的同学阿强，在楼下等她"); assert!(h.say.contains("“弟弟在一边写作业”") && h.say.contains("“弟弟”还在人物里"), "{h:?}");
        let h = heard(&mut d, "删掉最后一句", ""); assert_eq!(tale(&d), "小满放学回家，发现奶奶坐在门口等她。", "{h:?}"); let h = heard(&mut d, "把奶奶那句删掉", ""); assert_eq!(tale(&d), "小满放学回家。", "{h:?}"); let h = heard(&mut d, "不要回家那句", ""); assert!(h.say.contains("只有这一句") && tale(&d) == "小满放学回家。", "{h:?}");
        let mut d = make("老陈说：“到了。”小雅揉揉眼睛。老陈笑了。"); heard(&mut d, "不要揉揉眼睛那句", ""); assert_eq!(tale(&d), "老陈说：“到了。”老陈笑了"); let n = d.lines.len(); let h = heard(&mut d, "不要到了那句", ""); assert!(h.say.contains("引号") && tale(&d) == "老陈说：“到了。”老陈笑了" && d.lines.len() == n, "{h:?}");
        // 第几句、最后一句：有好几句的按整句数
        let mut d = make("小满放学回家。奶奶坐在门口等她。弟弟在一边写作业。灯亮了。"); heard(&mut d, "不要最后那句了", "goal"); assert!(!tale(&d).contains("灯亮了") && tale(&d).contains("写作业") && plan::answer(&d, "goal").is_empty(), "{}", tale(&d)); heard(&mut d, "不要第二句", ""); assert!(!tale(&d).contains("门口") && tale(&d).starts_with("小满放学回家。弟弟"), "{}", tale(&d)); heard(&mut d, "把第一句删掉", ""); assert!(tale(&d).starts_with("弟弟在一边写作业"), "{}", tale(&d)); let h = heard(&mut d, "删掉第五句", ""); assert!(h.say.contains("没有第五") && tale(&d).starts_with("弟弟在一边写作业"), "{h:?}");
        // 给人换称呼：台词里喊的那一声也跟着换
        let mut d = make("小满推开门喊：“奶奶，我回来了！”奶奶从厨房探出头：“洗手吃饭。”"); heard(&mut d, "奶奶改成爷爷", ""); assert!(d.lines.iter().any(|l| l.text.contains("爷爷，我回来了")) && d.lines.iter().all(|l| !l.text.contains("奶奶")) && who(&d).contains("爷爷"), "{:?}", d.lines.iter().map(|l| &l.text).collect::<Vec<_>>());
        // 已经定了的地点，不因为后面的话里有个“改”字、又提到一处地方就换掉；明说“改在”“换到”的才换
        let mut d = make(start); let place = |d: &Doc| d.facts.iter().find(|f| f.label == "地点").map(|f| f.value.clone()).unwrap_or_default(); heard(&mut d, "地点改成校门口", ""); heard(&mut d, "学校改成寄宿制", ""); heard(&mut d, "小满把教室的窗帘换成了蓝色", ""); assert_eq!(place(&d), "校门口", "{:?}", d.facts);
        // 口播、带货里的问句是稿子，不是闲聊；打招呼哪种片子都不记
        let mut d = Doc::blank(); begin(&mut d, "口播30秒，讲装修最容易踩的坑", None); let h = heard(&mut d, "你知道装修最坑的是什么吗", ""); assert!(!h.rest.is_empty(), "{h:?}"); let h = heard(&mut d, "这个视频能不能帮到你", ""); assert!(!h.rest.is_empty(), "{h:?}"); let h = heard(&mut d, "你好", ""); assert!(h.rest.is_empty() && h.say.contains("在的"), "{h:?}");
        let mut d = make(start); for t in ["你觉得这个故事怎么样", "你说呢？", "怎么样", "可以吗", "你好"] { let h = heard(&mut d, t, "goal"); assert!(h.rest.is_empty() && !h.say.is_empty() && plan::answer(&d, "goal").is_empty(), "{t} {h:?}") }
    }
    /// 不追问、不拆句：说了“再加一个人”，下一句照平常听；一句话里几处要改的，每一处单独都认得准才一处一处办；改称呼不改坏别的词；正问着问题时不把回答当长相
    #[test]
    fn chat_edits_stay_out_of_the_way() {
        let make = |t: &str| { let mut d = Doc::blank(); begin(&mut d, t, None); crate::api::story_sync(&mut d); plan::hear(&mut d, t); d }; let tale = |d: &Doc| plan::answer(d, "moment"); let who = |d: &Doc| d.actors.iter().map(|a| a.name.clone()).collect::<Vec<_>>().join("、"); let start = "小满放学回家，发现奶奶坐在门口等她，弟弟在一边写作业。";
        // 说一句、把回话记进聊天记录（真站上就是这样）
        let say = |d: &mut Doc, t: &str, key: &str| { let h = heard(d, t, key); crate::api::story_sync(d); plan::hear(d, &h.rest); if !h.say.is_empty() { d.chat.push(Msg { id: format!("T{:02}", d.chat.len() + 1), role: "ai".into(), text: h.say.clone(), ..Default::default() }) } h };
        // “再加一个人”“换个结局”“最后加一个镜头”只回一句怎么说，不追问：下一句是什么就是什么
        for (ask, t) in [("再加一个人", "想吃奶奶做的饭"), ("最后加一个镜头", "灯亮了"), ("再加一个人", "一个男的")] { let mut d = make(start); let h = say(&mut d, ask, "goal"); assert!(h.rest.is_empty() && !h.say.is_empty(), "{ask} {h:?}"); let h = say(&mut d, t, "goal"); assert_eq!((plan::answer(&d, "goal"), plan::answer(&d, "ending"), tale(&d)), (t.to_string(), String::new(), start.trim_end_matches('。').to_string()), "{ask} {t} {h:?}"); assert!(who(&d).starts_with("小满、奶奶、弟弟"), "{}", who(&d)) }
        // “先不换了”“我再想想”“还是原来的好”：没有内容，哪里都不记，眼下的问题也不算答过
        for (ask, t) in [("换个结局", "先不换了"), ("我想再加一个人", "不加了"), ("换个结局", "我再想想"), ("换个结局", "还是原来的好"), ("最后加一个镜头", "算了不加了"), ("换个结局", "让我想一下")] { for key in ["goal", ""] { let mut d = make(start); say(&mut d, ask, key); let h = say(&mut d, t, key); assert!(h.rest.is_empty() && !h.skip, "{ask} {t} {h:?}"); assert_eq!((plan::answer(&d, "goal"), plan::answer(&d, "ending"), tale(&d), who(&d)), (String::new(), String::new(), start.trim_end_matches('。').to_string(), "小满、奶奶、弟弟".to_string()), "{ask} {t}") } }
        let mut d = make(start); say(&mut d, "加个人吧", "goal"); say(&mut d, "30秒", "goal"); assert_eq!((d.duration_ms, who(&d), plan::answer(&d, "goal")), (30000, "小满、奶奶、弟弟".to_string(), String::new())); let mut e = make(start); say(&mut e, "加一个人：王老师，小满的班主任", ""); assert!(who(&e).ends_with("王老师") && e.actors[3].relation == "班主任" && tale(&e) == start.trim_end_matches('。'), "{}", who(&e));
        // 刚回过“加人要连是谁一起说”：下一句整个就是一个人，就加这个人；别的话照平常听
        for (t, name, tie) in [("王老师，小满的班主任", "王老师", "班主任"), ("阿强，小满的同学", "阿强", "同学"), ("邻居李婶", "李婶", "邻居"), ("王阿姨啊", "王阿姨", ""), ("阿芳吧", "阿芳", ""), ("叫她阿芳吧", "阿芳", ""), ("一个老人", "老人", ""), ("小满的妈妈吧", "妈妈", "")] { for key in ["goal", ""] { let mut d = make(start); say(&mut d, "再加一个人", key); let h = say(&mut d, t, key); assert_eq!((who(&d), d.actors.last().unwrap().relation.as_str(), plan::answer(&d, "goal"), tale(&d)), (format!("小满、奶奶、弟弟、{name}"), tie, String::new(), start.trim_end_matches('。').to_string()), "{t} {h:?}") } }
        for t in ["奶奶，我回来了", "想吃奶奶做的饭", "一个男的", "小满的同桌，一个胖胖的男生", "把作业写完"] { let mut d = make(start); say(&mut d, "再加一个人", "goal"); let h = say(&mut d, t, "goal"); assert!(plan::answer(&d, "goal") == t && !h.say.contains("加了人物") && who(&d).starts_with("小满、奶奶、弟弟"), "{t} {h:?} {}", who(&d)) }
        let mut d = make(start); say(&mut d, "再加一个人", "goal"); say(&mut d, "竖屏", "goal"); assert_eq!((d.aspect.as_str(), who(&d)), ("9:16", "小满、奶奶、弟弟".to_string())); say(&mut d, "邻居李婶", "goal"); assert_eq!(plan::answer(&d, "goal"), "邻居李婶", "隔了一句就不算在答了"); let mut d = make(start); let h = say(&mut d, "等一下", "goal"); assert!(h.rest.is_empty() && plan::answer(&d, "goal").is_empty(), "{h:?}");
        // 一句话里几处要改的：每一处单独都认得准，才一处一处办
        let mut d = make(start); let h = say(&mut d, "奶奶改成外婆，弟弟改成妹妹，30秒，竖屏", "goal"); assert_eq!((who(&d), d.duration_ms, d.aspect.as_str(), plan::answer(&d, "goal")), ("小满、外婆、妹妹".to_string(), 30000, "9:16", String::new()), "{h:?}"); assert!(tale(&d).contains("外婆坐在门口") && tale(&d).contains("妹妹在一边"), "{}", tale(&d));
        let h = say(&mut d, "片名改成回家，结局改成两个人和好了", "goal"); assert_eq!((d.title.as_str(), plan::answer(&d, "ending"), plan::answer(&d, "goal")), ("回家", "两个人和好了".to_string(), String::new()), "{h:?}"); let h = say(&mut d, "结局改成奶奶睡着了，片名换成《等你回家》", "goal"); assert_eq!((d.title.as_str(), plan::answer(&d, "ending")), ("等你回家", "奶奶睡着了".to_string()), "{h:?}");
        let h = say(&mut d, "结局改成一家人吃晚饭，时长改成20秒", "goal"); assert_eq!((plan::answer(&d, "ending"), d.duration_ms, plan::answer(&d, "goal")), ("一家人吃晚饭".to_string(), 20000, String::new()), "{h:?}"); let h = say(&mut d, "片名改成回家路，时长改成30秒", "goal"); assert_eq!((d.title.as_str(), d.duration_ms, plan::answer(&d, "goal")), ("回家路", 30000, String::new()), "{h:?}");
        let mut d = make(start); say(&mut d, "小满七岁，弟弟五岁，奶奶七十岁", ""); assert_eq!(d.actors.iter().map(|a| a.features.as_str()).collect::<Vec<_>>(), ["七岁", "七十岁", "五岁"], "{}", tale(&d)); assert_eq!(tale(&d), start.trim_end_matches('。'));
        // 后面那句不是指令、也不是明说的设置：整句照内容记，前面的也不单独办
        let mut d = make(start); let tongue = d.language.dialect.clone(); let h = say(&mut d, "小满七岁，她说四川话", ""); assert!(tale(&d).ends_with("小满七岁，她说四川话") && d.actors[0].features.is_empty() && d.language.dialect == tongue, "{h:?} {} [{}] [{}]", tale(&d), d.actors[0].features, d.language.dialect); let h = say(&mut d, "奶奶改成外婆，她坐在门口等", ""); assert!(who(&d).contains("奶奶") && tale(&d).ends_with("奶奶改成外婆，她坐在门口等"), "{h:?}");
        // 改称呼：只换说的是这个人的地方，片名一起换；“他”“她”对不上了要说
        let mut d = make("老师走进教室，老师傅在走廊修门。"); say(&mut d, "老师改成校长", ""); assert_eq!(tale(&d), "校长走进教室，老师傅在走廊修门"); assert!(who(&d).contains("校长") && who(&d).contains("老师傅"), "{}", who(&d));
        let mut d = make("奶奶包饺子，小满在旁边看。"); assert!(d.title.contains("奶奶")); say(&mut d, "奶奶改成外婆吧", ""); assert!(d.title.contains("外婆") && !d.title.contains("奶奶") && tale(&d).starts_with("外婆包饺子"), "{} {}", d.title, tale(&d));
        let mut d = make("弟弟在门口写作业，他抬头看见了小满。"); let h = say(&mut d, "弟弟改成妹妹", ""); assert!(h.say.contains("没有跟着改"), "{h:?}"); let mut d = make(start); say(&mut d, "小满改名叫小雨", ""); assert_eq!(who(&d), "小雨、奶奶、弟弟"); let h = say(&mut d, "弟弟改成哥哥，奶奶改成爷爷", "goal"); assert_eq!((who(&d), plan::answer(&d, "goal")), ("小雨、爷爷、哥哥".to_string(), String::new()), "{h:?}");
        let mut d = make("小雨放学回家，外面下着小雨。"); say(&mut d, "小雨改成小雪", ""); assert_eq!(tale(&d), "小雪放学回家，外面下着小雨");
        // 两位复查员的句子里看到的：“加一个邻居，帮奶奶提菜”后面是他做的事，连起来接进故事；“时间改成一分钟”是片长；句尾的“吧”“好了”不算进去
        let mut d = make(start); for (t, x) in [("加一个邻居，帮奶奶提菜", "邻居帮奶奶提菜"), ("加一只猫，蹲在门口", "猫蹲在门口"), ("加一个小狗，跟在小满后面", "小狗跟在小满后面")] { let h = say(&mut d, t, "goal"); assert!(tale(&d).ends_with(x) && plan::answer(&d, "goal").is_empty() && !tale(&d).contains("加一"), "{t} {h:?} {}", tale(&d)) } assert!(who(&d).contains("邻居") && who(&d).contains("猫"), "{}", who(&d));
        let mut d = make(start); say(&mut d, "时间改成一分钟", "goal"); assert_eq!((d.duration_ms, plan::answer(&d, "goal")), (60000, String::new())); say(&mut d, "天气应该是晴天", "goal"); say(&mut d, "把地点放在乡下", "goal"); say(&mut d, "时间是傍晚吧", "goal"); let fact = |d: &Doc, l: &str| d.facts.iter().find(|f| f.label == l).map(|f| f.value.clone()).unwrap_or_default(); assert_eq!((fact(&d, "地点"), fact(&d, "时间"), plan::answer(&d, "goal")), ("乡下".to_string(), "傍晚".to_string(), String::new())); assert!(fact(&d, "天气").contains('晴'), "{:?}", d.facts);
        for t in ["结局应该是悲剧", "结尾要开放式的", "有没有更好的结局", "弟弟写作业那段不要", "多加一个人"] { let h = say(&mut d, t, "goal"); assert!(h.rest.is_empty() && !h.say.is_empty() && plan::answer(&d, "goal").is_empty() && plan::answer(&d, "ending").is_empty() && tale(&d) == start.trim_end_matches('。'), "{t} {h:?}") }
        say(&mut d, "多加一个人：老师", "goal"); assert!(who(&d).ends_with("老师"), "{}", who(&d)); say(&mut d, "把奶奶换成爷爷好了", "goal"); assert!(who(&d).contains("爷爷") && tale(&d).contains("爷爷坐在门口"), "{} {}", who(&d), tale(&d)); let h = say(&mut d, "最后那句话删掉吧", "goal"); assert!(!tale(&d).contains("写作业") && plan::answer(&d, "goal").is_empty(), "{h:?} {}", tale(&d));
        // 刚回过“加人要连是谁一起说”：接着说“算了”“还没想好”是不加了，眼下的问题不算跳过
        for t in ["算了", "还没想好", "不知道", "没有了"] { let mut d = make(start); say(&mut d, "再加一个人", "goal"); let h = say(&mut d, t, "goal"); assert!(!h.skip && h.rest.is_empty() && plan::answer(&d, "goal").is_empty(), "{t} {h:?}") } let mut d = make(start); let h = say(&mut d, "不知道", "goal"); assert!(h.skip, "{h:?}");
        // 穿戴、年纪：没在问问题时记在人身上；正问着问题时是回答
        let mut d = make(start); say(&mut d, "小满是个女孩", ""); say(&mut d, "奶奶戴着老花镜", ""); assert_eq!((d.actors[0].features.as_str(), d.actors[1].features.as_str()), ("是个女孩", "戴着老花镜")); let mut d = make(start); say(&mut d, "小满穿红色校服", "goal"); assert_eq!((d.actors[0].features.as_str(), plan::answer(&d, "goal")), ("", "小满穿红色校服".to_string()));
        // 加一句、加一个镜头带着内容的：正问着别的问题也接在故事后面
        let mut d = make("小满放学回家。奶奶坐在门口等她。弟弟在一边写作业。"); say(&mut d, "加一句：奶奶笑了", "goal"); assert!(tale(&d).ends_with("奶奶笑了") && !tale(&d).contains("加一句") && plan::answer(&d, "goal").is_empty(), "{}", tale(&d));
        let mut d = make(start); say(&mut d, "想早点到家", "goal"); let h = say(&mut d, "不要到家那句", ""); assert!(h.say.contains("没有找到") && plan::answer(&d, "goal") == "想早点到家" && tale(&d) == start.trim_end_matches('。'), "{h:?}");
        // 口播：没内容的话不进稿子；稿子里的问句进稿子，正问“说给谁听”也一样；最后一句能去
        let mut d = Doc::blank(); begin(&mut d, "口播视频：大家好，我是做了十年装修的老李。今天讲三个装修最容易踩的坑。", None); let script = |d: &Doc| plan::answer(d, "script"); let was = script(&d);
        for t in ["哈哈哈", "你是谁", "怎么样", "今天天气怎么样", "测试"] { let h = say(&mut d, t, ""); assert!(h.rest.is_empty() && script(&d) == was, "{t} {h:?}") }
        say(&mut d, "你有没有见过装修三个月就漏水的房子？", "audience"); assert!(script(&d).ends_with("你有没有见过装修三个月就漏水的房子？") && plan::answer(&d, "audience").is_empty(), "{:?}", d.form); say(&mut d, "最后一句不要", ""); assert_eq!(script(&d), was);
        let mut d = Doc::blank(); begin(&mut d, "拍一条公益广告，讲常回家看看", None); let h = say(&mut d, "你有多久没回家了？", ""); assert!(!h.rest.is_empty(), "{h:?}");
    }
    /// 第四位复查员查出来的：正回答着问题时，回答不能被当成设置或“整片的要求”；故事里夹着的“三分钟”“情绪很低落”不抽走；开头的“我想”“可能”不削；带标签的话办了什么照实说
    #[test]
    fn chat_answers_are_not_settings() {
        let make = |t: &str| { let mut d = Doc::blank(); begin(&mut d, t, None); crate::api::story_sync(&mut d); plan::hear(&mut d, t); d }; let tale = |d: &Doc| plan::answer(d, "moment"); let who = |d: &Doc| d.actors.iter().map(|a| a.name.clone()).collect::<Vec<_>>().join("、"); let start = "小满放学回家，发现奶奶坐在门口等她，弟弟在一边写作业。";
        let set = |d: &Doc| (d.duration_ms, d.aspect.clone(), d.medium.clone(), d.style_id.clone(), d.language.default.clone(), d.language.dialect.clone(), d.one_take, d.title.clone(), d.facts.iter().filter(|f| f.label == "要求").count());
        // 正问着“主角最想做成什么事”：这些都是回答
        for t in ["想要有一个家", "尽快回家", "需要有人照顾奶奶", "不能说话", "要有一个拥抱", "想要钢琴", "钢琴", "气氛很尴尬", "情绪很低落", "不要太晚回家", "希望有人陪她", "要带奶奶去看海", "让大家知道她的努力", "准备放弃了", "不能露脸", "做动画", "说英语", "英语", "画面定格", "还有五分钟", "还有三十秒", "她想当动画师，做动画", "拍纪录片", "说普通话", "两个小时", "对打", "探店", "开箱，耳机特写，佩戴效果", "一镜到底", "写实"] {
            let mut d = make(start); let was = set(&d); let h = heard(&mut d, t, "goal"); assert_eq!((plan::answer(&d, "goal"), set(&d), tale(&d)), (t.to_string(), was, start.trim_end_matches('。').to_string()), "{t} {h:?}") }
        // 明明白白的设置和要求，正问着问题也照办
        let mut d = make(start); heard(&mut d, "温馨一点", "goal"); heard(&mut d, "要英文字幕", "goal"); heard(&mut d, "30秒", "goal"); heard(&mut d, "竖屏", "goal"); heard(&mut d, "不要旁白", "goal"); assert_eq!((d.duration_ms, d.aspect.as_str(), plan::answer(&d, "goal")), (30000, "9:16", String::new())); assert!(d.facts.iter().any(|f| f.label == "要求" && f.value.contains("温馨一点") && f.value.contains("不要旁白")) && d.facts.iter().any(|f| f.label == "字幕"), "{:?}", d.facts); heard(&mut d, "改成60秒", "goal"); heard(&mut d, "改成英语", "goal"); assert_eq!((d.duration_ms, d.language.default.as_str()), (60000, "en"));
        // 问完以后：故事里夹着的短句不抽走，整句照原话接在故事后面，设置不动
        for t in ["小满回到家，情绪很低落，一句话也不说", "镜头再回到小满身上，她哭了", "小满望着远方，希望有人来接她", "要留下来，还是要走，她想了很久", "音乐慢慢变大，小满跑了起来", "灯光暗了下来，奶奶睡着了", "两人对视，节奏慢下来", "画面慢慢变黑", "她盯着泡面，三分钟，像过了一年", "他数着，十秒，九秒，八秒", "小满打开电视，动画片，她最爱看的", "她打开手机，抖音，小红书，一个个刷过去", "桌上放着一台相机，胶片，老式的", "小满说，英语，我要学英语", "她把那句话删了", "不要再提那句话", "不要忘了妈妈说的那句话", "标题叫醒了所有人", "标题改成红色", "字幕：三年后", "小满打开作文本，题目：我的奶奶", "小满看了一眼手机，时间：23:59"] {
            let mut d = make(start); let was = set(&d); let h = heard(&mut d, t, ""); assert!(tale(&d).ends_with(t), "{t} {h:?} {}", tale(&d)); assert_eq!(set(&d), was, "{t} {h:?}"); assert!(!d.facts.iter().any(|f| f.label == "字幕" || f.label == "时间"), "{t} {:?}", d.facts) }
        // 带标签的设置、放在开头末尾的数字秒数照旧办；一句里指令和设置穿插着也分得开
        for key in ["goal", ""] { let mut d = make(start); heard(&mut d, "时长：20秒", key); heard(&mut d, "画幅：竖屏", key); heard(&mut d, "语言：英语", key); assert_eq!((d.duration_ms, d.aspect.as_str(), d.language.default.as_str(), tale(&d), plan::answer(&d, "goal")), (20000, "9:16", "en", start.trim_end_matches('。').to_string(), String::new()), "{key}") }
        let mut d = make(start); heard(&mut d, "小满跑回家，30秒", ""); assert!(d.duration_ms == 30000 && tale(&d).ends_with("小满跑回家"), "{}", tale(&d)); heard(&mut d, "总共20秒，前面铺垫，后面反转", ""); assert_eq!(d.duration_ms, 20000); let h = heard(&mut d, "片名改成回家，竖屏，结局改成奶奶笑了", ""); assert_eq!((d.title.as_str(), d.aspect.as_str(), plan::answer(&d, "ending")), ("回家", "9:16", "奶奶笑了".to_string()), "{h:?}");
        // 指令后面跟着“其他不动”不用管；跟着“字大一点”这样的要求照平常听；商量口气的不照办，回话里教的说法照着说得管用
        let mut d = make(start); let h = heard(&mut d, "片名改成《门》，其他不动", ""); assert!(d.title == "门" && tale(&d) == start.trim_end_matches('。'), "{h:?}"); let h = heard(&mut d, "标题改成《回家》，字大一点", ""); assert!(d.title == "回家" && h.say.contains("《回家》") && !tale(&d).contains("标题"), "{h:?} {}", tale(&d)); let mut d = make(start); heard(&mut d, "片名改成《门》，时长改成20秒", ""); assert_eq!((d.title.as_str(), d.duration_ms, tale(&d)), ("门", 20000, start.trim_end_matches('。').to_string()));
        for t in ["奶奶改成外婆可以吗", "要不把奶奶改成外婆？", "奶奶改成外婆好不好"] { let h = heard(&mut d, t, ""); assert!(who(&d).contains("奶奶") && h.say.contains("“奶奶改成外婆”") && tale(&d) == start.trim_end_matches('。'), "{t} {h:?}") } heard(&mut d, "奶奶改成外婆", ""); assert!(who(&d).contains("外婆"));
        for t in ["结局改成这样可以吗", "结局改成她走了可以吗", "标题叫人摸不着头脑", "片名叫大家别走", "怎么改片名", "怎么删掉一个镜头"] { let (name, end) = (d.title.clone(), plan::answer(&d, "ending")); let h = heard(&mut d, t, ""); assert!(h.rest.is_empty() && !h.say.is_empty() && d.title == name && plan::answer(&d, "ending") == end, "{t} {h:?}") }
        heard(&mut d, "结局改成这样的：弟弟把门打开", ""); assert_eq!(plan::answer(&d, "ending"), "弟弟把门打开"); heard(&mut d, "结局改成奶奶笑了，竖屏", ""); assert_eq!((plan::answer(&d, "ending"), d.aspect.as_str()), ("奶奶笑了".to_string(), "9:16")); heard(&mut d, "片名就叫等你回家好了", ""); assert_eq!(d.title, "等你回家");
        let h = heard(&mut d, "加一句旁白：那天的风很大，用老人的声音", ""); assert!(tale(&d).ends_with("旁白：“那天的风很大”") && h.say.contains("“用老人的声音”说的是怎么配"), "{h:?} {}", tale(&d));
        for (t, x) in [("加一个人：主持人", "主持人"), ("加一个人：清洁工人", "清洁工人"), ("加一个人：售票员", "售票员")] { let mut e = make(start); heard(&mut e, t, ""); assert_eq!(who(&e), format!("小满、奶奶、弟弟、{x}"), "{t}") } let mut e = make(start); heard(&mut e, "加一个人：船老大，在船头抽烟", ""); assert!(who(&e).ends_with("船老大") && tale(&e).ends_with("船老大在船头抽烟"), "{} {}", who(&e), tale(&e));
        let mut e = make("小满放学回家。奶奶坐在门口等她。弟弟在一边写作业。灯亮了。"); heard(&mut e, "倒数第二句不要了", ""); assert!(!tale(&e).contains("写作业") && tale(&e).contains("灯亮了"), "{}", tale(&e)); heard(&mut e, "删掉第 2 句", ""); assert!(!tale(&e).contains("门口"), "{}", tale(&e)); heard(&mut e, "上一句不要了", ""); assert!(!tale(&e).contains("灯亮了") && tale(&e).starts_with("小满放学回家"), "{}", tale(&e));
        let mut e = make(start); heard(&mut e, "我想要的只是一个拥抱", "goal"); (e.scenes, e.shots) = plan::propose(&e); assert!(e.shots.iter().any(|s| s.action.contains("我想要的只是一个拥抱")), "{:?}", e.shots.iter().map(|s| &s.action).collect::<Vec<_>>());
        // 明明白白是对整片的要求、单说的设置，问完以后照旧办
        let mut d = make(start); let h = heard(&mut d, "小满跑回家，整体温馨一点", ""); assert!(tale(&d).ends_with("小满跑回家") && d.facts.iter().any(|f| f.label == "要求" && f.value.contains("温馨一点")), "{h:?}"); heard(&mut d, "英语", ""); heard(&mut d, "30秒，竖屏", ""); assert_eq!((d.language.default.as_str(), d.duration_ms, d.aspect.as_str()), ("en", 30000, "9:16")); let h = heard(&mut d, "字幕：中英双语", ""); assert!(h.rest.is_empty() && d.facts.iter().any(|f| f.label == "字幕"), "{h:?}");
        // 开头的“我想”“可能”“大概”是词的一部分：记下的、排出来的都一个字不少
        for (t, key) in [("我想念奶奶", "goal"), ("我想起了妈妈", "goal"), ("我想通了", "goal"), ("可能性很小", "obstacle"), ("大概率会迟到", "obstacle"), ("应该做的事没做", "obstacle")] { let mut d = make("我放学回家，奶奶坐在门口等我。"); if key == "obstacle" { heard(&mut d, "想早点到家", "goal"); } heard(&mut d, t, key); assert_eq!(plan::answer(&d, key), t); (d.scenes, d.shots) = plan::propose(&d); let all: String = d.shots.iter().map(|s| s.action.clone()).collect::<Vec<_>>().join("｜"); assert!(all.contains(t.trim_start_matches('我')), "{t} {all}") }
        let mut d = make(start); heard(&mut d, "想早点到家", "goal"); heard(&mut d, "应该是下雨了", "obstacle"); assert_eq!(plan::answer(&d, "obstacle"), "下雨了");
        // 要讲的题目不是在问操作；真问操作的不记
        let mut d = Doc::blank(); begin(&mut d, "口播，30秒", None); for t in ["如何使用灭火器", "怎么保存草莓", "讲个笑话"] { let mut e = d.clone(); let k = brief::next_question(&e).map(|q| st(&q, "key").to_string()).unwrap_or_default(); let h = heard(&mut e, t, &k); assert!(!h.rest.is_empty() && e.form.values().any(|f| f.values().any(|v| v.contains(t))), "{t} {h:?} {:?}", e.form) }
        let mut d = make(start); for t in ["怎么导出", "怎么下载视频", "多少钱", "要多少积分"] { let h = heard(&mut d, t, ""); assert!(h.rest.is_empty() && h.say.contains("没有记") && tale(&d) == start.trim_end_matches('。'), "{t} {h:?}") } for t in ["怎么开始新生活", "在哪里看日出最美"] { let mut e = d.clone(); heard(&mut e, t, ""); assert!(tale(&e).ends_with(t), "{t}") }
        // 结局：带“什么”“怎么”“哪”“一下”“这个”的画面照样记；真在问的才不改
        let mut d = make(start); for (t, x) in [("结局改成这样：小满抱住了奶奶", "小满抱住了奶奶"), ("结局改成这个家终于团圆了", "这个家终于团圆了"), ("结局改成什么都没发生", "什么都没发生"), ("结局改成两人相视一笑，什么也没说", "两人相视一笑，什么也没说"), ("结局改成小满问奶奶你怎么哭了", "小满问奶奶你怎么哭了"), ("结局改成她哪儿也没去", "她哪儿也没去"), ("结局改成小满愣了一下", "小满愣了一下"), ("结局改成小满说你还好吗", "小满说你还好吗"), ("结局改成奶奶笑了，三分钟", "奶奶笑了，三分钟")] { let ms = d.duration_ms; let h = heard(&mut d, t, ""); assert_eq!((plan::answer(&d, "ending"), d.duration_ms), (x.to_string(), ms), "{t} {h:?}") }
        for t in ["结局改成什么比较好", "结局改成哪个好", "结局改成这样"] { let h = heard(&mut d, t, ""); assert!(h.say.contains("结局没有改") && plan::answer(&d, "ending") == "奶奶笑了，三分钟", "{t} {h:?}") }
        // 短剧的结尾记在“本集悬念”里：说清楚改的是哪一格、原来写的什么
        let mut d = Doc::blank(); begin(&mut d, "短剧，林晚发现丈夫周明藏着一封信，她决定当面问清楚。", None); d.form.entry("drama".into()).or_default().insert("hook".into(), "门外响起了敲门声".into()); let h = heard(&mut d, "结局改成林晚把信烧了", ""); assert!(h.say.contains("本集悬念") && h.say.contains("原来写的是“门外响起了敲门声”") && plan::answer(&d, "hook") == "林晚把信烧了", "{h:?}");
        // 地点照原话记；时间只分得出几档，多出来的字照实说
        let place = |d: &Doc, l: &str| d.facts.iter().find(|f| f.label == l).map(|f| f.value.clone()).unwrap_or_default(); for (t, x) in [("地点改成酒吧", "酒吧"), ("场景换成网吧", "网吧"), ("地点改成学校门口", "学校门口"), ("地点改成巷子尾", "巷子尾"), ("地点改成校门口吧", "校门口"), ("地点改成学校门口的小卖部旁边", "学校门口的小卖部旁边")] { let mut d = make(start); let h = heard(&mut d, t, ""); assert_eq!(place(&d, "地点"), x, "{t} {h:?}"); assert!(h.say.contains(&format!("“{x}”")), "{h:?}") }
        let mut d = make(start); let h = heard(&mut d, "时间改成晚上八点", ""); assert!(place(&d, "时间") == "晚上" && h.say.contains("你说的是“晚上八点”"), "{h:?}");
        // 旁白要念的话写在冒号后面；逗号后面说的是怎么配，不当成词。口播的稿子不标“旁白”
        let mut d = make(start); for t in ["加一段旁白，用女声", "加一句旁白，声音要低沉", "加一句旁白"] { let h = heard(&mut d, t, ""); assert!(h.rest.is_empty() && h.say.contains("冒号后面") && tale(&d) == start.trim_end_matches('。'), "{t} {h:?}") }
        let mut d = Doc::blank(); begin(&mut d, "口播视频：大家好，我是做了十年装修的老李。今天讲三个装修最容易踩的坑。", None); heard(&mut d, "加一句旁白：记得点赞", ""); assert!(plan::answer(&d, "script").ends_with("记得点赞") && !plan::answer(&d, "script").contains("旁白"), "{}", plan::answer(&d, "script"));
        // 没打引号的冒号：不是谁在说话的不补引号，不多出人物
        for t in ["小满知道：奶奶在等她", "有个传说：山里住着神仙", "她在心里默念：一定要赢"] { let mut d = make(start); let n = (d.lines.len(), d.actors.len()); let h = heard(&mut d, t, ""); crate::api::story_sync(&mut d); plan::hear(&mut d, &h.rest); assert!(tale(&d).ends_with(t) && (d.lines.len(), d.actors.len()) == n, "{t} {h:?} {}", who(&d)) }
        // 带标签的话：办了什么照实说，盖掉的旧话写出来
        let mut d = make(start); heard(&mut d, "想早点到家", "goal"); let h = heard(&mut d, "目标：考上大学", ""); assert!(plan::answer(&d, "goal") == "考上大学" && h.say.contains("原来写的是“想早点到家”"), "{h:?}"); let h = heard(&mut d, "结局：小满哭了", ""); assert!(plan::answer(&d, "ending") == "小满哭了" && h.say.contains("记成了“小满哭了”"), "{h:?}"); let h = heard(&mut d, "片名：《回家》", ""); assert!(d.title == "回家" && h.say.contains("《回家》"), "{h:?}"); let h = heard(&mut d, "人物：小满和她的猫", ""); assert!(who(&d) == "小满、奶奶、弟弟、猫" && h.say.contains("“猫”"), "{h:?} {}", who(&d));
        // 片名：没括起来又拿不准的不改；“了无牵挂”的“了”不削；引号括着的也认
        let mut d = make(start); let name = d.title.clone(); for t in ["片名叫做自己", "片名改成了", "片名叫什么好呢"] { let h = heard(&mut d, t, "goal"); assert!(d.title == name && h.say.contains("片名没有改") && plan::answer(&d, "goal").is_empty(), "{t} {h:?}") }
        for (t, x) in [("片名改成了无牵挂", "了无牵挂"), ("片名就叫《回家》好了", "回家"), ("片名改成“回家路”", "回家路"), ("片名叫做《做自己》", "做自己")] { heard(&mut d, t, "goal"); assert_eq!(d.title, x, "{t}") } let h = heard(&mut d, "片名就叫它小满吧", "goal"); assert!(d.title == "小满吧" && h.say.contains("片名改成《小满》"), "{h:?}");
        // “最后一句不要了”：刚说的那句原样记成了回答，拿掉的就是它，故事不动
        let mut d = make(start); let say = |d: &mut Doc, t: &str, key: &str| { let h = heard(d, t, key); d.chat.push(Msg { id: format!("T{:02}", d.chat.len() + 1), role: "user".into(), text: t.into(), key: key.into(), ..Default::default() }); d.chat.push(Msg { id: format!("T{:02}", d.chat.len() + 1), role: "ai".into(), text: if h.say.is_empty() { "下一题".into() } else { h.say.clone() }, ..Default::default() }); h };
        say(&mut d, "她想赶在天黑前到家", "goal"); let h = say(&mut d, "最后一句不要了", "obstacle"); assert!(plan::answer(&d, "goal").is_empty() && tale(&d) == start.trim_end_matches('。') && h.say.contains("“她想赶在天黑前到家”"), "{h:?}"); let h = say(&mut d, "最后一句不要了", "goal"); assert!(h.say.contains("“弟弟在一边写作业”"), "{h:?}");
        // 加人：前面带一小截说明的也是一个人
        for (t, x) in [("加一个人：酒吧老板", "酒吧老板"), ("加一个卖菜的阿姨", "卖菜的阿姨"), ("加一个小雨", "小雨"), ("加一个人，就是小满的妈妈", "妈妈"), ("加一个新角色叫高兴", "高兴")] { let mut d = make(start); let h = heard(&mut d, t, ""); assert_eq!(who(&d), format!("小满、奶奶、弟弟、{x}"), "{t} {h:?}"); assert_eq!(tale(&d), start.trim_end_matches('。'), "{t}") }
        let mut d = make(start); heard(&mut d, "加一个人：环卫工人，在远处看着她", ""); assert!(who(&d).ends_with("环卫工人") && tale(&d).ends_with("环卫工人在远处看着她"), "{} {}", who(&d), tale(&d)); let mut d = make(start); let h = heard(&mut d, "奶奶改成外婆呢", ""); assert!(who(&d).contains("奶奶") && h.say.contains("商量") && h.say.contains("“奶奶改成外婆”"), "{h:?}"); let h = heard(&mut d, "小满改名叫小雨呢", ""); assert!(who(&d).starts_with("小满") && h.say.contains("商量"), "{h:?}");
        // 没内容的话：哪里都不记
        for t in ["好的好的", "可以的", "哦", "？", "不错不错", "太棒了", "就这些", "差不多了", "开始生成吧", "帮我生成视频", "出片吧", "嗯嗯好的", "谢谢啦"] { for key in ["goal", ""] { let mut d = make(start); let h = heard(&mut d, t, key); assert!(h.rest.is_empty() && !h.skip && plan::answer(&d, "goal").is_empty() && tale(&d) == start.trim_end_matches('。'), "{t} {key} {h:?}") } }
        let mut d = make(start); let h = heard(&mut d, "我不知道啊", "goal"); assert!(h.skip && h.rest.is_empty(), "{h:?}");
    }
    /// 引号里的话一个字不动；空格当逗号用；给谁拍的、拍一段什么的；“个人传记”“一分半钟”去得干净；“他说”这么短的也是故事
    #[test]
    fn the_first_sentence_is_heard_whole() {
        for (t, rest) in [("竖屏短剧一分钟，她掀开头纱，冷笑着说：“你是谁？”", "她掀开头纱，冷笑着说：“你是谁？”"), ("老师问：“谁来回答？”小雪站起来说：“我来。”30秒", "老师问：“谁来回答？”小雪站起来说：“我来。”"), ("她说：“我要拍一个60秒的竖屏短片。”然后走了", "她说：“我要拍一个60秒的竖屏短片。”然后走了"), ("“快跑！”他说，然后转身。", "“快跑！”他说，然后转身"),
            ("3D 国漫风格 45秒 少年在悬崖边练剑", "少年在悬崖边练剑"), ("40秒 竖屏 女孩在便利店打工 半夜来了一个客人", "女孩在便利店打工，半夜来了一个客人"), ("给我女儿拍一个生日短片，她喜欢恐龙，30秒", "我女儿的生日，她喜欢恐龙"), ("拍一段海边日出，20秒", "海边日出"), ("一条关于外婆的短片，她在村口等我", "外婆，她在村口等我"),
            ("爷爷进木工坊学艺，想拍成个人传记", "爷爷进木工坊学艺"), ("帮我拍一个外卖员送最后一单的一分半钟微电影", "外卖员送最后一单"), ("赛博朋克风格，女侦探追一个机器人", "女侦探追一个机器人"), ("拍一个 30 秒的竖屏短片，猫在屋顶上走", "猫在屋顶上走"), ("给女儿做饭的短片，她在旁边看", "给女儿做饭，她在旁边看"), ("给女儿做饭，她在旁边看", "给女儿做饭，她在旁边看"), ("做一个梦，梦里全是海", "做一个梦，梦里全是海"), ("a cat walks on the roof at night 30秒", "a cat walks on the roof at night"), ("把外婆的菜谱拍成一支短片，30秒", "外婆的菜谱"), ("想把那年夏天拍成一部微电影，我们在海边认识", "那年夏天，我们在海边认识")] { assert_eq!(read(t).rest, rest, "{t}") }
        for (t, id, m) in [("3D 热血战斗 30秒 少女在天台打机器人", "battle3d", "3d"), ("热血战斗动画 30秒 少女在天台打机器人", "battle", "2d"), ("三渲二 30秒 少年拔刀", "cel3d", "3d"), ("黏土动画 30秒 面包师出炉", "clay", "stopmo"), ("古装武侠 30秒 剑客过竹林", "wuxia", "live")] { let w = read(t); assert_eq!((w.style.as_str(), w.medium.as_str()), (id, m), "{t}") }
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
            ("林川跑到码头，招牌上写着“老周面馆”。", vec![]), ("老周知道“再见”是什么意思。", vec![]), ("林川在读小说“白夜行”。", vec![]), ("林川在码头等船。有人喊：“开船了！”", vec![]), ("小雨和阿强在吵架，她说：“走吧。”", vec![]), ("老周对小雨说：“坐。”", vec!["老周：坐。"]), ("林晚说“我回来了。”他说：“你是谁？”", vec!["林晚：我回来了。"]), ("林晚推开门说：“有人吗？”她又喊：“出来！”", vec!["林晚：有人吗？", "林晚：出来！"]), ("林川说：“走吧。”他看了看表，说：“来不及了。”", vec!["林川：走吧。", "林川：来不及了。"]), ("小雨回头，对老周说：“我不坐。”", vec!["小雨：我不坐。"]), ("车到终点站，老陈叫醒小雅：“姑娘，到了。”小雅揉揉眼睛，说：“谢谢师傅，明天我一定把钱补上。”老陈笑着说：“不用补了，早点回家。”", vec!["老陈：姑娘，到了。", "小雅：谢谢师傅，明天我一定把钱补上。", "老陈：不用补了，早点回家。"]), ("便利店里小周在理货，一个醉汉推门进来，说：“来包烟。”", vec!["醉汉：来包烟。"]), ("李想冲出考场，抱住妈妈：“面很好吃。”", vec!["李想：面很好吃。"])] { assert_eq!(l(&make(t)), want, "{t}") }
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
        assert_eq!(plan::spread("陈默在旧书店等一个不会来的人，雨停的时候，他把那本书放回架子上走了", 6), ["陈默在旧书店等一个不会来的人", "雨停的时候，他把那本书放回架子上走了"]); assert_eq!(plan::spread("老师问：“谁来回答？”小雪站起来说：“我来。”", 6), ["老师问：“谁来回答？”", "小雪站起来说：“我来。”"]); assert_eq!(plan::spread("“你是谁？”她问。没有人回答", 6), ["“你是谁？”她问", "没有人回答"]); assert_eq!(plan::spread("小雅揉揉眼睛，说：“谢谢师傅。”老陈笑了", 6), ["小雅揉揉眼睛，说：“谢谢师傅。”", "老陈笑了"]); assert_eq!(plan::spread("一个醉汉推门进来，说：“来包烟。”", 6), ["一个醉汉推门进来，说：“来包烟。”"]);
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
        // 假的模型等这边改完了才回话：不靠固定的几百毫秒，机器再忙也一样。等的时候让出线程（block_in_place），不然它会把计时的那条线程占住，这边迟迟轮不到
        static SAY: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false); use std::sync::atomic::Ordering::Relaxed;
        use crate::app::tests::{app, relay, until}; use axum::extract::State; let (a, d) = app(); let u = create_user(&a, "boss", "12345678", true, true).unwrap();
        let mut doc = Doc::blank(); doc.video_type = "film".into(); doc.medium = "2d".into(); doc.style_id = "ink".into(); doc.duration_ms = 8000; doc.shots = vec![]; doc.story.ending = "他上了船".into(); doc.form.insert("film".into(), ["goal", "obstacle", "moment", "ending", "idea"].map(|k| (k.to_string(), "他在码头等船".to_string())).into_iter().collect()); let id = new_project(&a.db(), &u, &doc).unwrap().id;
        let got = relay(&a, json!([{"id": "gpt", "name": "GPT", "modality": "text", "managed_pricing": {"base_points": 1}}]), |k, _| { tokio::task::block_in_place(|| for _ in 0..1200 { if k.is_empty() || SAY.load(Relaxed) { break } std::thread::sleep(std::time::Duration::from_millis(25)) }); (200, json!({"choices": [{"message": {"content": "{\"scenes\":[{\"title\":\"码头\",\"event\":\"他等船\",\"shots\":[{\"title\":\"a\",\"action\":\"他站着\",\"seconds\":4},{\"title\":\"b\",\"action\":\"船来了\",\"seconds\":4}]}]}"}}]})) }).await; let mut c = a.kv("relay"); c["text"] = json!("gpt"); a.set_kv("relay", &c).unwrap();
        let me = || User { id: u.clone(), name: "boss".into(), admin: true, points: 0 }; let go = || crate::api::plans(me(), State(a.clone()), axum::Json(json!({"project_id": id, "ai": true}))); let asked = || got.lock().unwrap().iter().filter(|x| !x.0.is_empty()).count(); let film = || a.project(&me(), &id).unwrap().doc; let kept = || a.db().query_row("SELECT count(*) FROM versions WHERE note='重排分镜之前'", [], |r| r.get::<_, i64>(0)).unwrap();
        let t = tokio::spawn(go()); until(30, || asked() == 1).await; a.edit(&u, &id, |d| { d.form.get_mut("film").unwrap().insert("idea".into(), "他没有等到船".into()); }).unwrap(); SAY.store(true, Relaxed); let v = t.await.unwrap().unwrap().0; assert!(v["note"].as_str().unwrap().contains("又改过内容"), "{}", v["note"]); assert_eq!((film().shots.len(), film().shots[0].action.as_str(), film().form["film"]["idea"].as_str(), kept()), (2, "他站着", "他没有等到船", 1));
        SAY.store(false, Relaxed); a.edit(&u, &id, |d| d.shots.clear()).unwrap(); let t = tokio::spawn(go()); until(30, || asked() == 2).await; t.abort(); SAY.store(true, Relaxed); until(30, || film().shots.len() == 2).await; let _ = std::fs::remove_dir_all(d);
    }
}
