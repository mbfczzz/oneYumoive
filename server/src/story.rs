//! 听懂用户的话：从一句话里读出片种、片长、画幅、画风、语言和商品，剩下的才是故事；
//! 接了文本模型时按故事写分场分镜。用户没说过的内容只作为建议，等本人采用。
use crate::app::*;
use crate::doc::*;
use crate::relay::{self, chat as llm};
use crate::{brief, lexicon, plan};
use axum::extract::{Json, Path as P, State};
use regex::Regex;
use serde_json::{Value, json};
use std::sync::LazyLock;

fn st<'a>(v: &'a Value, k: &str) -> &'a str { v[k].as_str().unwrap_or("").trim() }
macro_rules! re { ($n:ident, $s:expr) => { static $n: LazyLock<Regex> = LazyLock::new(|| Regex::new($s).unwrap()); } }
re!(MAKE, r"(?:拍|做|来|生成|制作|剪|弄|写|帮我|给我|想要|需要|要)[^，。；：\n]{0,24}(?:视频|短片|影片|片子|电影|动画|广告|短剧|纪录片|传记|口播|打戏|探店|宣传片|vlog|Vlog|提示词|分镜)");
re!(LEN, r"(?:(\d+(?:\.\d+)?|半|[一两二三四五六七八九十]+)\s*(分钟|分|秒钟|秒|s|S))(?:\s*(\d+|半)\s*(?:秒|分钟)?)?");
re!(WORDS, r"视频|短片|影片|片子|微电影|故事片|剧情片|小电影|电影|动画片|动画|广告片|广告|宣传片|短剧|纪录片|个人传记|传记|口播|探店|打戏|带货|卖货|种草|产品展示|产品|开箱|竖屏|横屏|方形|正方形|抖音|快手|小红书|视频号|B\s*站|手机|9\s*[:：比]\s*16|16\s*[:：比]\s*9|1\s*[:：比]\s*1|一镜到底|提示词|分镜|vlog|Vlog");
re!(TONGUE, r"普通话|国语|山东话|东北话|四川话|粤语|广东话|英语|英文|日语|日文");
re!(FILLER, r"帮我|给我|麻烦|请|我想要|我想|我要|想要|需要|希望|拍摄|拍|制作|做成|做|生成|剪|来|弄|写|再|全片|主角|人物|大家|都|对白|旁白|配音|字幕|台词|说|讲|用|配|要|是|的|成|长度|时长|片长|长|左右|大概|大约|差不多|风格|画风|版本|版|形式|画幅|比例|屏|发|到|上|一[条部个支段则集只]|一下|吧|哦|啊|\s|[“”、.]");
re!(SELL, r"(?:卖|推广|推荐|介绍|宣传|带货|展示)(?:的是|一下)?\s*(?:[一两三几这那]?[只个款台件双把瓶盒支条部辆杯包套张种份]?)\s*([^，。；：\n]{2,24})");
re!(HEAD, r"^(?:帮我|给我|麻烦|请|我想要?|我要|想要?|需要)*\s*(?:拍摄|拍|制作|做|生成|剪|来|弄|写)?\s*(?:一[条部个支段则集]|个|部|条)?\s*(?:关于|讲述|讲|说的是|主题是|内容是)?\s*");

const KIND: &[(&str, &[&str])] = &[("commerce", &["带货", "卖货", "种草", "广告"]), ("visit", &["探店"]), ("product", &["产品视频", "产品展示", "产品片", "产品宣传", "宣传片", "开箱"]), ("talk", &["口播", "讲解"]), ("bio", &["传记", "生平"]), ("docu", &["纪录片", "记录片"]), ("action", &["打斗", "打戏", "武打", "动作片", "动作短片", "对打"]), ("drama", &["短剧", "连续剧"]), ("film", &["微电影", "故事片", "剧情片", "小电影"])];
const STYLE: &[(&str, &str)] = &[("水墨", "ink"), ("赛璐璐", "cel"), ("港风", "hkneon"), ("霓虹风", "hkneon"), ("赛博", "future"), ("未来科技", "future"), ("科幻风", "future"), ("治愈", "heal"), ("3D 国漫", "guoman3d"), ("3D国漫", "guoman3d"), ("国漫", "xianxia"), ("仙侠", "xianxia"), ("热血", "battle"), ("毛毡", "felt"), ("胶片", "docu"), ("纪实", "docu"), ("好莱坞", "hollywood"), ("写实", "hollywood"), ("电影感", "hollywood"), ("3D 卡通", "toon3d"), ("3D卡通", "toon3d"), ("线稿", "pencil")];
const MEDIUM: &[(&str, &str)] = &[("2D", "2d"), ("2d", "2d"), ("二维", "2d"), ("3D", "3d"), ("3d", "3d"), ("三维", "3d"), ("真人", "live"), ("实拍", "live"), ("手绘分镜", "sketch"), ("动态分镜", "sketch"), ("定格", "stopmo"), ("黏土", "stopmo"), ("动画", "2d"), ("动漫", "2d")];
const TALKS: &[(&str, &str, &str)] = &[("普通话", "zh", "zh-CN"), ("国语", "zh", "zh-CN"), ("山东话", "zh", "zh-shandong"), ("东北话", "zh", "zh-dongbei"), ("四川话", "zh", "zh-sichuan"), ("粤语", "zh", "yue"), ("广东话", "zh", "yue"), ("英语", "en", ""), ("英文", "en", ""), ("日语", "ja", ""), ("日文", "ja", "")];

#[derive(Default, Debug, Clone, PartialEq)]
pub struct Want { pub kind: String, pub ms: i64, pub aspect: String, pub medium: String, pub style: String, pub lang: Option<(String, String)>, pub one_take: bool, pub product: String, /** 去掉要求以后剩下的故事 */ pub rest: String }
fn num(t: &str) -> f64 { match t { "半" => 0.5, "两" => 2.0, _ => t.parse().unwrap_or_else(|_| { let d = |c: char| "一二三四五六七八九".chars().position(|x| x == c).map(|p| p as f64 + 1.0); let c: Vec<char> = t.chars().collect(); match c.iter().position(|x| *x == '十') { Some(p) => (if p == 0 { 1.0 } else { d(c[p - 1]).unwrap_or(1.0) }) * 10.0 + c.get(p + 1).and_then(|x| d(*x)).unwrap_or(0.0), None => c.first().and_then(|x| d(*x)).unwrap_or(0.0) } }) } }
fn length(t: &str) -> i64 {
    LEN.captures_iter(t).filter(|c| { let g = c.get(0).unwrap(); !t[..g.start()].trim_end().ends_with('第') && !["后", "之后", "内", "前"].iter().any(|x| t[g.end()..].trim_start().starts_with(x)) }).map(|c| { let n = num(&c[1]); let min = c[2].starts_with('分'); let more = c.get(3).map(|x| num(x.as_str())).unwrap_or(0.0); ((if min { n * 60.0 + if more == 0.5 { 30.0 } else { more } } else { n }) * 1000.0) as i64 }).find(|m| (3000..=3_600_000).contains(m)).unwrap_or(0)
}
fn first<'a>(t: &str, l: &[(&str, &'a str)]) -> Option<&'a str> { l.iter().find(|(w, _)| t.contains(w)).map(|x| x.1) }
/// 一段话里最先点到的画风词：(在原文里的位置, 词, 画风编号)。粘贴长文时也用这一张表，和首页一句话认的一样
pub fn style_word(t: &str) -> Option<(usize, &'static str, &'static str)> { STYLE.iter().filter_map(|(w, id)| t.find(w).map(|p| (p, *w, *id))).min_by_key(|x| x.0) }
/// 一段话里点到的画幅：(位置, 写法, 画幅)
pub fn aspect_word(t: &str) -> Option<(std::ops::Range<usize>, &'static str)> {
    for (re, a) in [(r"竖屏|竖版|9\s*[:：比]\s*16", "9:16"), (r"横屏|横版|16\s*[:：比]\s*9", "16:9"), (r"方形画面|正方形|方形|1\s*[:：比]\s*1", "1:1")] { if let Some(m) = Regex::new(re).unwrap().find(t) { return Some((m.range(), a)) } }
    None
}
/// 只在“说要求”的分句里找要求：故事里的“等了三分钟”“她说英语”不会改掉影片设置
pub fn read(text: &str) -> Want {
    let mut w = Want::default(); let mut rest: Vec<(String, char)> = vec![]; let mut cur = String::new(); let mut parts: Vec<(String, char)> = vec![];
    for c in text.chars() { if "，。；！？：,;!?:\n".contains(c) && !(c == ':' && cur.ends_with(|x: char| x.is_ascii_digit())) && !(c == '：' && cur.ends_with(|x: char| x.is_ascii_digit())) { parts.push((std::mem::take(&mut cur), c)) } else { cur.push(c) } } if !cur.trim().is_empty() { parts.push((cur, '。')) }
    for (p, end) in parts {
        if p.trim().is_empty() { continue }
        let strip = |t: &str| { let mut t = LEN.replace_all(t, "").into_owned(); for (x, _) in STYLE.iter().chain(MEDIUM) { t = t.replace(x, "") } t = TONGUE.replace_all(&t, "").into_owned(); for (_, l) in KIND { for x in *l { t = t.replace(x, "") } } WORDS.replace_all(&t, "").into_owned() };
        let left = FILLER.replace_all(&strip(&p), "").chars().filter(|c| c.is_alphanumeric()).count(); let ask = MAKE.is_match(&p);
        if ask || left <= 1 {
            if w.kind.is_empty() { if let Some((k, _)) = KIND.iter().find(|(_, l)| l.iter().any(|x| p.contains(x))) { w.kind = k.to_string() } }
            if w.ms == 0 { w.ms = length(&p) }
            if w.aspect.is_empty() { w.aspect = if Regex::new(r"竖屏|竖版|抖音|快手|小红书|视频号|9\s*[:：比]\s*16").unwrap().is_match(&p) { "9:16" } else if Regex::new(r"横屏|横版|B\s*站|16\s*[:：比]\s*9").unwrap().is_match(&p) { "16:9" } else if Regex::new(r"方形|正方|1\s*[:：比]\s*1").unwrap().is_match(&p) { "1:1" } else { "" }.into() }
            if w.style.is_empty() { w.style = first(&p, STYLE).unwrap_or("").into() } if w.medium.is_empty() { w.medium = first(&p, MEDIUM).unwrap_or("").into() }
            if w.lang.is_none() { w.lang = TALKS.iter().find(|x| p.contains(x.0)).map(|x| (x.1.into(), x.2.into())) }
            if !p.contains("不要一镜到底") && p.contains("一镜到底") { w.one_take = true }
        }
        if w.product.is_empty() && let Some(c) = SELL.captures(&p) { let x = c[1].trim().trim_end_matches("的视频").trim_end_matches("的短片").trim_end_matches("的广告").to_string(); if !x.is_empty() && FILLER.replace_all(&strip(&x), "").chars().count() > 1 && (p.trim_start().starts_with(|c| "卖推介宣带展".contains(c)) || ask) { w.product = x } }
        if left <= 1 { continue }
        let keep = if ask { let t = strip(&p); HEAD.replace(t.trim(), "").trim().trim_end_matches('的').trim().to_string() } else { p.trim().to_string() }; if keep.chars().count() > 1 { rest.push((keep, end)) }
    }
    let n = rest.len(); w.rest = rest.into_iter().enumerate().map(|(i, (t, e))| if i + 1 == n { t } else { format!("{t}{}", if e == '：' || e == ':' { '，' } else { e }) }).collect();
    if w.kind.is_empty() && !w.product.is_empty() { w.kind = "commerce".into() } if !["commerce", "product"].contains(&w.kind.as_str()) { w.product.clear() }
    if !w.style.is_empty() { if w.medium.is_empty() { w.medium = lexicon::item("styles", &w.style)["mediums"][0].as_str().unwrap_or("").into() } else if !lexicon::style_fits(&w.style, &w.medium) { w.style.clear() } }
    w
}
/// 片名：取第一小句，去掉起头的虚词，在词的边界收住
pub fn title(w: &Want) -> String {
    if !w.product.is_empty() { return w.product.chars().take(12).collect() }
    let t = w.rest.split(['，', '。', '；', '！', '？', '\n']).map(str::trim).find(|x| x.chars().count() >= 4).or(w.rest.split(['，', '。']).next()).unwrap_or("").trim(); let mut t = t.to_string();
    for x in ["那天", "有一天", "从前", "一个关于", "关于", "讲述", "有一个", "有个", "我想拍", "我"] { if let Some(r) = t.strip_prefix(x) { if r.chars().count() >= 3 { t = r.into() } } }
    if t.chars().count() > 12 { let c: Vec<char> = t.chars().collect(); let cut = (4..=12).rev().find(|i| "的在里前后时上下，把给".contains(c[*i])).unwrap_or(12); t = c[..cut].iter().collect() }
    if t.is_empty() { "未命名影片".into() } else { t }
}
const FIRST: &[(&str, &str)] = &[("drama", "conflict"), ("commerce", "product"), ("visit", "shop"), ("product", "product"), ("film", "moment"), ("bio", "era"), ("talk", "topic"), ("action", "first"), ("docu", "subject"), ("custom", "idea")];
fn bare(t: &str) -> String { t.chars().filter(|c| c.is_alphanumeric()).collect() }
/// 这句话用户真的说过
fn said(text: &str, q: &str) -> bool { let q = bare(q); q.chars().count() >= 1 && bare(text).contains(&q) }
fn known(list: &str, id: &str) -> bool { !lexicon::item(list, id).is_null() }

pub async fn ask(a: &App, text: &str) -> Option<Value> {
    if st(&relay::conf(a), "text").is_empty() || text.trim().is_empty() { return None }
    let names = |k: &str| lexicon::CATALOG[k].as_array().into_iter().flatten().map(|x| format!("{}={}", st(x, "id"), st(x, "name"))).collect::<Vec<_>>().join("，");
    let fields = lexicon::CATALOG["types"].as_array().into_iter().flatten().map(|t| format!("{}：{}", st(t, "id"), t["fields"].as_array().into_iter().flatten().map(|f| format!("{}={}", st(f, "k"), st(f, "l"))).collect::<Vec<_>>().join("，"))).collect::<Vec<_>>().join("\n");
    llm(a, &format!("你负责听懂用户想拍什么。只记录用户说过的话；没说的设置一律留空，不要猜。quote 必须是用户原文里的连续片段。suggest 是你给的建议，最多 3 条，写具体情节或画面，不能和原话矛盾。\n片种：{}\n呈现：{}\n画风：{}\n各片种要填的内容：\n{fields}\n返回 JSON：{{\"title\":\"不超过10字的片名\",\"video_type\":\"片种编号，按内容判断\",\"duration_seconds\":0,\"aspect\":\"16:9或9:16或1:1\",\"medium\":\"\",\"style_id\":\"\",\"people\":[{{\"name\":\"名字或称呼\",\"relation\":\"\",\"features\":\"\",\"quote\":\"\"}}],\"facts\":[{{\"label\":\"地点|天气|时间|道具\",\"value\":\"\",\"quote\":\"\"}}],\"form\":[{{\"k\":\"\",\"value\":\"\",\"quote\":\"\"}}],\"suggest\":[{{\"label\":\"低点|转折|结局|画面\",\"value\":\"不超过40字\"}}]}}", names("types"), names("mediums"), names("styles")), text).await.ok()
}
pub fn add_fact(d: &mut Doc, label: &str, value: &str, quote: &str, sure: bool) {
    let (label, value) = (label.trim(), value.trim()); if label.is_empty() || value.is_empty() || value.chars().count() > 120 { return }
    if d.facts.iter().any(|f| f.label == label && (f.value == value || (sure && f.status == "confirmed" && f.value.contains(value)))) { return }
    if !sure && d.facts.iter().filter(|f| f.status == "suggested").count() >= 6 { return }
    let id = brief::next_id(d.facts.iter().map(|f| f.id.as_str()), "F"); let (s, k) = if sure { ("user", "confirmed") } else { ("ai", "suggested") };
    if sure && label == "人物" { if let Some(f) = d.facts.iter_mut().find(|f| f.label == label && f.status == "confirmed") { f.value = format!("{}和{value}", f.value); return } }
    d.facts.push(Fact { id, label: label.into(), value: value.into(), source: s.into(), status: k.into(), quote: quote.into() })
}
/// 模型从话里读出的人物、地点：原话里有的记下来，没有的只当建议
pub fn note(d: &mut Doc, text: &str, v: &Value) {
    for f in v["facts"].as_array().into_iter().flatten().take(8) { add_fact(d, st(f, "label"), st(f, "value"), st(f, "quote"), said(text, st(f, "quote")) && !st(f, "quote").is_empty()) }
    for f in v["suggest"].as_array().into_iter().flatten().take(3) { add_fact(d, st(f, "label"), st(f, "value"), "", false) }
}
/// 把一句话写进新影片，返回给用户看的“我听到的设置”
pub fn begin(d: &mut Doc, text: &str, ai: Option<&Value>) -> Vec<String> {
    let mut w = read(text); let n = Value::Null; let ai = ai.unwrap_or(&n); let mut got = vec![];
    if w.kind.is_empty() && known("types", st(ai, "video_type")) { w.kind = st(ai, "video_type").into() } d.video_type = or(&w.kind, "film");
    if w.ms == 0 { w.ms = (ai["duration_seconds"].as_f64().unwrap_or(0.0) * 1000.0) as i64 } if (3000..=3_600_000).contains(&w.ms) { d.duration_ms = w.ms } else { w.ms = 0 }
    if w.aspect.is_empty() && ["16:9", "9:16", "1:1"].contains(&st(ai, "aspect")) { w.aspect = st(ai, "aspect").into() } if !w.aspect.is_empty() { d.aspect = w.aspect.clone() }
    if w.medium.is_empty() && known("mediums", st(ai, "medium")) { w.medium = st(ai, "medium").into() } d.medium = w.medium.clone();
    if w.style.is_empty() && known("styles", st(ai, "style_id")) && (d.medium.is_empty() || lexicon::style_fits(st(ai, "style_id"), &d.medium)) { w.style = st(ai, "style_id").into(); if d.medium.is_empty() { d.medium = lexicon::item("styles", &w.style)["mediums"][0].as_str().unwrap_or("").into() } } d.style_id = w.style.clone();
    if let Some((l, x)) = &w.lang { d.language.default = l.clone(); if !x.is_empty() { d.language.dialect = x.clone() } } d.one_take = w.one_take;
    if !w.kind.is_empty() { got.push(lexicon::name_of("types", &d.video_type)) } if w.ms > 0 { got.push(format!("{} 秒", plan::sec(d.duration_ms))) } if !w.aspect.is_empty() { got.push(match d.aspect.as_str() { "9:16" => "竖屏", "1:1" => "方形", _ => "横屏" }.into()) } if !d.medium.is_empty() { got.push(lexicon::name_of("mediums", &d.medium)) } if !d.style_id.is_empty() { got.push(lexicon::name_of("styles", &d.style_id)) } if w.lang.is_some() { got.push(if d.language.default == "zh" { plan::lang_name(&d.language.dialect) } else { lexicon::name_of("langs", &d.language.default) }) } if d.one_take { got.push("一镜到底".into()) }
    d.title = Some(st(ai, "title").trim_matches(['《', '》', '“', '”', '"'])).filter(|t| (2..=16).contains(&t.chars().count())).map(String::from).unwrap_or_else(|| title(&w));
    let key = FIRST.iter().find(|x| x.0 == d.video_type).map(|x| x.1).unwrap_or("idea"); let mut rest = w.rest.clone();
    let form = d.form.entry(d.video_type.clone()).or_default();
    if !w.product.is_empty() { form.insert("product".into(), w.product.clone()); let more: Vec<&str> = rest.split(['，', '。', '；']).filter(|p| !p.contains(&w.product) && p.chars().count() > 1).collect(); rest = more.join("，"); if !rest.is_empty() { form.insert(if d.video_type == "commerce" { "demo" } else { "must" }.into(), rest); } }
    else if d.video_type == "visit" { match rest.split_once(['，', '。']) { Some((a, b)) if b.chars().count() > 3 => { form.insert("shop".into(), a.into()); form.insert("follow".into(), b.trim().into()); } _ => if !rest.is_empty() { form.insert(key.into(), rest); } } }
    else if !rest.is_empty() { form.insert(key.into(), rest); }
    // 带货、探店这类一格一项的片种，模型认出来的内容直接填到对应的格子
    if !["film", "custom", "bio", "docu"].contains(&d.video_type.as_str()) { for f in ai["form"].as_array().into_iter().flatten() { let k = st(f, "k"); if said(text, st(f, "quote")) && !st(f, "quote").is_empty() && !st(f, "value").is_empty() && lexicon::item("types", &d.video_type)["fields"].as_array().is_some_and(|l| l.iter().any(|x| x["k"] == k)) { form.entry(k.into()).or_insert_with(|| st(f, "value").into()); } } }
    for (l, v, q) in brief::facts(&w.rest) { add_fact(d, &l, &v, &q, true) }
    for p in ai["people"].as_array().into_iter().flatten().take(6) { let x = st(p, "name"); if x.is_empty() || !said(text, x) { continue } add_fact(d, "人物", x, st(p, "quote"), true); if !d.actors.iter().any(|a| a.name == x) { let id = brief::next_id(d.actors.iter().map(|a| a.id.as_str()), "C"); let keep = |k: &str| if said(text, st(p, k)) { st(p, k).to_string() } else { String::new() }; d.actors.push(Actor { id, name: x.chars().take(20).collect(), relation: keep("relation"), features: keep("features"), weapon_follows: true, origin: "ai".into(), ..Default::default() }) } }
    note(d, text, ai);
    // 没接模型时，从规则认出的人物建角色
    if d.actors.is_empty() && lexicon::item("types", &d.video_type)["nopeople"] != true { let l: Vec<String> = d.facts.iter().filter(|f| f.label == "人物").flat_map(|f| f.value.split('和').map(String::from).collect::<Vec<_>>()).collect(); for x in l { let id = brief::next_id(d.actors.iter().map(|a| a.id.as_str()), "C"); d.actors.push(Actor { id, name: x, weapon_follows: true, origin: "ai".into(), ..Default::default() }) } }
    got
}
fn or(a: &str, b: &str) -> String { if a.is_empty() { b.into() } else { a.into() } }

/// 一句话开拍：新建影片，读懂要求，再接着问还缺的
pub async fn start(u: User, State(a): State<S>, Json(b): Json<Value>) -> R {
    let text = st(&b, "text").to_string(); if text.is_empty() { return Err(bad("先写一句想拍什么。")) } if text.chars().count() > 8000 { return Err(bad("内容较长，请新建影片后用“粘贴长文”。")) }
    let ai = ask(&a, &text).await; let mut d = Doc::blank(); let got = begin(&mut d, &text, ai.as_ref()); crate::api::story_sync(&mut d);
    let q = brief::next_question(&d); let ask = q.as_ref().map(|q| st(q, "text").to_string()).unwrap_or_else(|| "需要的内容都有了，核对右侧记录就可以进入下一步。".into()); let key = FIRST.iter().find(|x| x.0 == d.video_type).map(|x| x.1).unwrap_or("idea");
    let hear = if got.is_empty() { "记下了。".to_string() } else { format!("听到了：{}。不对的地方随时能改。", got.join("、")) }; let o = |q: &Value| serde_json::from_value::<Vec<String>>(q["options"].clone()).unwrap_or_default();
    d.chat = vec![Msg { id: "T01".into(), role: "user".into(), text, key: key.into(), ..Default::default() }, Msg { id: "T02".into(), role: "ai".into(), text: format!("{hear}\n{ask}"), options: q.as_ref().map(o).unwrap_or_default(), key: q.as_ref().map(|q| st(q, "key").into()).unwrap_or("done".into()), ..Default::default() }];
    Ok(Json(new_project(&a.db(), &u.id, &d)?.view()))
}
/// 聊天途中说“改成竖屏”“要 60 秒”：还没排分镜就直接改；排好了的只提醒去哪里改
pub fn adjust(d: &mut Doc, text: &str) -> Option<String> {
    if text.chars().count() > 40 { return None } let w = read(text); if !w.rest.is_empty() && !MAKE.is_match(text) && !text.contains('改') { return None } let mut got = vec![]; let free = d.shots.is_empty();
    if w.ms > 0 && w.ms != d.duration_ms { got.push(format!("{} 秒", plan::sec(w.ms))); if free { d.duration_ms = w.ms } }
    if !w.aspect.is_empty() && w.aspect != d.aspect { got.push(match w.aspect.as_str() { "9:16" => "竖屏", "1:1" => "方形", _ => "横屏" }.into()); if free { d.aspect = w.aspect } }
    if !w.medium.is_empty() && w.medium != d.medium { got.push(lexicon::name_of("mediums", &w.medium)); if free { d.medium = w.medium.clone(); if !lexicon::style_fits(&d.style_id, &d.medium) { d.style_id.clear() } } }
    if !w.style.is_empty() && w.style != d.style_id { got.push(lexicon::name_of("styles", &w.style)); if free { d.style_id = w.style } }
    if let Some((l, x)) = w.lang { got.push(if l == "zh" { plan::lang_name(&x) } else { lexicon::name_of("langs", &l) }); d.language.default = l; if !x.is_empty() { d.language.dialect = x } }
    if got.is_empty() { None } else if free { Some(format!("已改成{}。", got.join("、"))) } else { Some(format!("分镜已经排好了，改成{}会影响现有镜头，请到“时长”或“呈现”里确认后再改。", got.join("、"))) }
}

// ---------------------------------------------------------------- 文本模型写分镜
fn clip(v: &Value, k: &str, n: usize) -> String { st(v, k).chars().take(n).collect() }
fn shot_of(d: &Doc, v: &Value, scene: &str, n: usize) -> Shot {
    let who: Vec<String> = d.actors.iter().filter(|a| !a.name.is_empty() && v["actors"].as_array().is_some_and(|l| l.iter().any(|x| x.as_str().is_some_and(|x| x.contains(&a.name) || a.name.contains(x.trim()) && !x.trim().is_empty())))).map(|a| a.id.clone()).collect(); let act = clip(v, "action", 600);
    Shot { id: format!("{scene}-H{n:02}"), scene_id: scene.into(), title: or(&clip(v, "title", 12), &act.chars().take(8).collect::<String>()), actors: if who.is_empty() { d.actors.iter().filter(|a| !a.name.is_empty() && act.contains(&a.name)).map(|a| a.id.clone()).collect() } else { who }, action: act, camera: clip(v, "camera", 200), light: clip(v, "light", 200), sound: clip(v, "sound", 200), state_out: clip(v, "state_out", 200), ..Default::default() }
}
const SHOTS: &str = "\"shots\":[{\"title\":\"不超过8字\",\"seconds\":6,\"action\":\"这一镜看得见的动作和画面\",\"actors\":[\"出镜人物\"],\"camera\":\"景别和运镜\",\"light\":\"\",\"sound\":\"环境声和动作声\",\"state_out\":\"结束时人物位置和状态\"}]";
/// 按故事写整部片的分场分镜。only 只写指定的场次；分场表改过时，场次和内容以表为准
pub async fn direct(a: &App, d: &Doc, only: &[String]) -> Result<(Vec<Scene>, Vec<Shot>), String> {
    let total = d.duration_ms; let rule = "只用用户给的人物和事实，不替用户添加人物、商品参数和结局。情节跟着故事往前走，前后有因果；每一镜都写具体看得见的画面，不写空话，不重复别的镜头。单镜 2 到 12 秒。引号里的台词不改。";
    let fixed: Vec<&Scene> = if !only.is_empty() { d.scenes.iter().filter(|s| only.contains(&s.id)).collect() } else if d.scenes.iter().any(|s| s.edited && !s.event.trim().is_empty()) { d.scenes.iter().collect() } else { vec![] };
    let keep: Vec<String> = d.shots.iter().filter(|s| s.locked || s.edited).map(|s| format!("{}：{}", s.id, s.action)).collect(); let kept = if keep.is_empty() { String::new() } else { format!("\n用户已经定稿的镜头，编号位置和内容都保留，前后要接得上：\n{}", keep.join("\n")) };
    if !fixed.is_empty() {
        let len = |s: &Scene| if only.is_empty() { s.end_ms - s.start_ms } else { s.end_ms - s.start_ms };
        let table: Vec<Value> = fixed.iter().map(|s| json!({"id": s.id, "title": s.title, "seconds": len(s) as f64 / 1000.0, "event": s.event, "carry": s.carry, "place": s.place.name})).collect();
        let v = llm(a, &format!("你是分镜导演。场次已经由用户定好，逐场写分镜，不增删场次、不改场次内容。{rule}返回 JSON：{{\"scenes\":[{{\"id\":\"场次编号\",{SHOTS}}}]}}"), &format!("{}\n\n场次：{}{kept}", plan::brief(d), json!(table))).await?;
        let mut shots = vec![]; let mut scenes = d.scenes.clone(); let l = v["scenes"].as_array().ok_or("缺少 scenes")?;
        for s in &mut scenes {
            if !fixed.iter().any(|f| f.id == s.id) { shots.extend(d.shots.iter().filter(|x| x.scene_id == s.id).cloned()); continue }
            let g = l.iter().find(|x| x["id"] == s.id.as_str()).and_then(|x| x["shots"].as_array()).filter(|x| !x.is_empty()).ok_or("有场次没有写分镜")?; let n = g.len().min(((s.end_ms - s.start_ms) / 1000).max(1) as usize).min(20);
            let mut mine: Vec<Shot> = g.iter().take(n).enumerate().map(|(i, x)| shot_of(d, x, &s.id, i + 1)).collect(); if mine.iter().any(|x| x.action.is_empty()) { return Err("有镜头没写画面".into()) }
            let w: Vec<i64> = g.iter().take(n).map(|x| (x["seconds"].as_f64().unwrap_or(6.0).clamp(1.0, 30.0) * 10.0) as i64).collect(); let mut t = s.start_ms; for (x, l) in mine.iter_mut().zip(plan::split(s.end_ms - s.start_ms, &w)) { x.start_ms = t; t += l; x.end_ms = t } if !s.carry.trim().is_empty() { mine.last_mut().unwrap().state_out = s.carry.trim().into() } s.planned = plan::told(s); shots.extend(mine);
        }
        let w: Vec<i64> = shots.iter().map(|s| ((s.end_ms - s.start_ms) / 100).max(1)).collect(); if only.is_empty() { return Ok(plan::adopt_story(d, scenes, shots, &w)) }
        let base = Doc { scenes: scenes.clone(), ..d.clone() }; let mut shots = plan::keep_own(d, plan::cap(&base, shots, plan::SHOT_MAX)); for i in 1..shots.len() { if !shots[i].locked && !shots[i].edited { shots[i].state_in = shots[i - 1].state_out.clone() } } return Ok((scenes, shots))
    }
    // 四分钟以上一次写不完：先让它排分场，每场再按内容排镜头
    let big = total > 240_000; let secs = total / 1000; let want = if big { format!("只写分场大纲，{} 到 {} 场，各场 seconds 相加等于 {secs}。返回 JSON：{{\"scenes\":[{{\"title\":\"不超过8字\",\"seconds\":30,\"event\":\"这场发生的事，50 到 120 字，写清先后动作\",\"carry\":\"下一场要接住什么\",\"place\":\"地点\"}}]}}", (secs / 90).clamp(4, 16), (secs / 40).clamp(6, 30)) } else { format!("{}，共 {} 镜左右，所有 seconds 相加等于 {secs}。返回 JSON：{{\"scenes\":[{{\"title\":\"不超过8字\",\"event\":\"这场发生的事\",\"carry\":\"下一场要接住什么\",\"place\":\"地点\",{SHOTS}}}]}}", if total > 60_000 { format!("分 {} 到 {} 场", (secs / 40).clamp(3, 6), (secs / 20).clamp(4, 9)) } else { "地点不变就只写 1 场".into() }, (secs / 7).clamp(1, 40)) };
    let v = llm(a, &format!("你是分镜导演。把用户的故事写成可以直接拍的分镜。{rule}{want}"), &format!("{}{kept}", plan::brief(d))).await?;
    let l = v["scenes"].as_array().filter(|l| !l.is_empty()).ok_or("缺少 scenes")?; let base = d.scenes.first().cloned().unwrap_or_default(); let (mut scenes, mut shots, mut w) = (vec![], vec![], vec![]); let cap = (total / 1000).max(1) as usize;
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
pub async fn write(u: User, State(a): State<S>, P(id): P<String>, Json(b): Json<Value>) -> R {
    let d = a.project(&u, &id)?.doc; if st(&relay::conf(&a), "text").is_empty() { return Err(err(422, "no_text", "还没有选用文本模型，可以自己写。", json!({}))) } let what = st(&b, "what");
    let sys = match what { "script" => format!("你是口播撰稿人。按主题写一篇能直接念的中文口播稿，口语、短句，全篇约 {} 字，不编造数据和经历，不写画面说明。返回 JSON：{{\"text\":\"\"}}", d.duration_ms * 38 / 10_000), "sheet" => format!("你是影片策划。写出“{}”。只用下面资料里的事实，参数、价格、年份没有依据就写“待核对”。分小节，小节名用【】，每行一条。返回 JSON：{{\"text\":\"\"}}", deliver(&d)), _ => return Err(bad("不知道要写什么。")) };
    let v = llm(&a, &sys, &format!("{}\n\n现有整理：\n{}{}", plan::brief(&d), sheet(&d), if st(&b, "note").is_empty() { String::new() } else { format!("\n\n补充要求：{}", st(&b, "note")) })).await.map_err(|e| err(502, "text", format!("没有写成：{e}"), json!({})))?;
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
    #[test]
    fn settings_in_one_line() {
        let w = read("拍一条 30 秒的竖屏带货视频，卖一只银色保温杯，要 2D 动画，说粤语");
        assert_eq!((w.kind.as_str(), w.ms, w.aspect.as_str(), w.medium.as_str(), w.product.as_str()), ("commerce", 30000, "9:16", "2d", "银色保温杯")); assert_eq!(w.lang, Some(("zh".into(), "yue".into()))); assert_eq!(title(&w), "银色保温杯");
        let w = read("帮我拍一个外卖员在暴雨里送最后一单的一分半钟微电影，港风"); assert_eq!((w.kind.as_str(), w.ms, w.style.as_str(), w.medium.as_str()), ("film", 90000, "hkneon", "live"), "{w:?}"); assert!(w.rest.contains("外卖员在暴雨里送最后一单") && !w.rest.contains("微电影"), "{}", w.rest);
        let w = read("做一部 16:9 的纪录片，记录村里最后一位撑船人"); assert_eq!((w.kind.as_str(), w.aspect.as_str()), ("docu", "16:9")); assert!(w.rest.contains("撑船人"));
    }
    #[test]
    fn story_words_are_not_settings() {
        for t in ["他在站台等了三分钟，她说英语说得很好。", "雨夜，末班船开走前，他终于把相机还给了她。", "剑客在云海之上，等一个不会来的对手。", "外婆的面馆明天关门，今晚来了最后一位客人。"] { let w = read(t); assert_eq!((w.kind.as_str(), w.ms, w.aspect.as_str(), w.medium.as_str(), w.lang.is_none()), ("", 0, "", "", true), "{t} {w:?}"); assert_eq!(bare(&w.rest), bare(t)) }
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
}
