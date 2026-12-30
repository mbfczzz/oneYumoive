//! 模型、报价、任务（PPT 49–53、61–62、68 页）。
//! 一次确认只产生一笔提交：报价只能用一次，请求号重复返回同一任务；扣积分和退积分都有唯一流水号。
use crate::app::*;
use crate::doc::*;
use crate::relay::{self, Model, NEED_PUBLIC, Task, UNSURE};
use crate::{media, plan};
use axum::extract::{Json, Path as P, Query, State};
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Value, json};
use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex};
use std::time::Duration;

const QUOTE_TTL: i64 = 15 * 60_000;

/// 给一部片子挑模型。?tier= 是要按哪一档清晰度算（重做一段用原来那一单的），不写就照影片选的
pub async fn models(u: User, State(a): State<S>, P(id): P<String>, Query(ask): Query<HashMap<String, String>>) -> R {
    // 新手版没有分镜图，“分镜预演”排不出东西，不列；它一次生成整段，放不下的模型用不了
    let p = a.project(&u, &id)?; let d = &p.doc; let entry = d.level == "entry"; let all: Vec<Model> = relay::videos(&a).await.into_iter().filter(|m| !(entry && m.mode == "stills")).collect();
    let stills = d.shots.iter().filter(|s| !s.still.is_empty()).count(); let looks = d.actors.iter().filter(|x| x.worn().iter().any(|w| !w.look_id.is_empty())).count(); let multi = stills + looks > 2;
    // 限制、价钱、推荐都照会用的那一档说：有的模型清晰度越高，能拍的越短。它没有这一档的，用它默认的那一档
    let want = ask.get("tier").cloned().filter(|t| !t.is_empty()).unwrap_or(if d.resolution.is_empty() { "720p".into() } else { d.resolution.clone() }); let all: Vec<Model> = all.into_iter().map(|m| if m.tiers.contains(&want) { m.at(&want) } else { m }).collect();
    // 不能只用文字拍、哪一段的头一镜又还没有分镜图：挑的时候就写明是哪一镜，别等到报价才说。照样能选：试拍一镜、重做一段时，差图的可能是别的段
    let bare: HashMap<String, String> = all.iter().filter(|m| !entry && m.first).filter_map(|m| { let e = segments(d, m).ok()?.iter().find_map(|(_, s, e, ids)| payload(&a, d, m, ids, *s, *e, &m.tier, false).err()).filter(|e| e.contains("分镜图"))?; Some((m.id.clone(), e.strip_prefix(&apart(&m.name)).unwrap_or(&e).to_string())) }).collect();
    let best = all.iter().find(|m| m.ratio(&d.aspect) && !bare.contains_key(&m.id) && (d.duration_ms <= m.max_ms || !d.one_take && !entry) && if entry { takes(plan::easy_pics(d).len(), m).is_ok() } else if multi { m.mode == "multi" } else { stills == 2 && m.mode == "frames" }).map(|m| m.id.clone());
    let mut v: Vec<Value> = all.iter().map(|m| {
        let fits = d.duration_ms <= m.max_ms; let ratio = m.ratio(&d.aspect); let max = m.max_ms / 1000; let how = if entry { takes(plan::easy_pics(d).len(), m) } else { Ok("") };
        let limit = if let Some(b) = bare.get(&m.id).filter(|_| ratio) { b.clone() } else if !ratio { format!("不支持 {} 画幅。", d.aspect) } else if fits { how.as_ref().err().cloned().unwrap_or_default() } else if entry { format!("单次最长 {max} 秒。把时长改到 {max} 秒以内，或换一个模型。") } else if d.one_take { format!("单次最长 {max} 秒，本片选了一镜到底，不能拆段。可缩短片长、换模型，或改为允许切镜。") } else { format!("单次最长 {max} 秒，会按完整动作拆段生成再剪回原顺序。") };
        let (fit, desc) = match m.mode { "stills" => ("免费，用来检查节奏和字幕", "把已有分镜图按时长排成视频，不调用生成模型，也不消耗积分。"), "multi" => ("适合多图参考方案", "用定妆图、场景图和分镜图约束人物与环境，按顺序描述各个镜头。"), "frames" => ("适合首尾画面已确定的版本", "用第一张和最后一张作为首尾帧，中间动作按时间写入提示词。"), _ => ("只用文字生成", "按镜头提示词生成，不参考图片。") };
        // 新手版没有分镜图，说法照它有的东西来
        let room = most(m); let (fit, desc) = if entry { match how { Ok("multi_ref") => ("照你放的图拍", "照着你放的图来。"), _ if room > 0 => ("能带图", "没放图的时候，照文字直接拍。"), _ => ("只照文字拍", "带不了图。") } } else { (fit, desc) };
        // 要扣减多少积分：照这部片子会分成的几段算，每段不满 1 的进到整数，和报价单上的一样
        let cost = if m.mode != "stills" { let l = segments(d, m).ok(); let of = |ms: i64| m.about(m.fit(ms)).filter(|c| *c > 0.0).or_else(|| Some(m.fit(ms).max(worth(m.floor(), 1)) as f64)); let one = l.as_ref().and_then(|l| l.first()).map_or(m.min_ms.max(5000).min(m.max_ms), |s| s.2 - s.1); let round = |x: f64| (x * 100.0).round() / 100.0; json!({"all": l.and_then(|l| l.iter().map(|s| of(s.2 - s.1).map(|x| worth(Some(x), 1))).sum::<Option<i64>>()), "each": if m.by_piece() { of(one).map(|x| worth(Some(x), 1) as f64) } else { of(one).map(|x| round(x / m.fit(one) as f64)) }, "by": if m.by_piece() { "条" } else { "秒" }}) } else { Value::Null };
        json!({"id": m.id, "name": m.name, "mode": m.mode, "fit": fit, "desc": desc, "tiers": m.tiers, "tier": m.tier, "refs": m.refs, "min_ms": m.min_ms, "max_ms": m.max_ms, "cost": cost, "fits": fits, "limit": limit, "usable": ratio && how.is_ok() && (fits || !d.one_take && !entry), "pics": room, "recommended": best.as_ref() == Some(&m.id)})
    }).collect();
    v.sort_by_key(|m| (m["recommended"] != true, m["usable"] != true));
    // 他选过的那个已经不在单子里了：叫什么名字，是关掉了、下架了还是在维护，好跟他说清楚
    let gone = if d.model.is_empty() || d.model == "preview" || v.iter().any(|m| m["id"] == d.model.as_str()) { Value::Null } else { let (l, c) = relay::shelf(&a).await; json!({"name": called(&a, &d.model), "why": relay::missing(&l, &c, &d.model)}) }; let shut = if u.admin { relay::shut(&a).await } else { 0 };
    Ok(Json(json!({"models": v, "relay": relay::on(&a), "shut": shut, "ask": want, "gone": gone, "public": relay::public(&a).is_some(), "reason": if entry { if plan::easy_pics(d).is_empty() { "没有放图，照文字直接拍。" } else { "放了图，先推荐能照着图拍的模型。" } } else if multi { "本片有多张定妆图、场景图和分镜图，先推荐能同时参考多图的模型。" } else if stills < d.shots.len() { "参考图较少，可用首尾帧方案，或先补齐分镜图。" } else { "参考图不多，可以用首尾帧方案，或直接按文字生成。" }})))
}

/// 切成可单独生成的段：能一次生成就一段；否则按场次，场次太长再按镜头边界
pub fn segments(d: &Doc, m: &Model) -> Result<Vec<(String, i64, i64, Vec<String>)>, String> {
    let fits = d.duration_ms <= m.max_ms;
    if d.level == "entry" { if !fits { return Err(format!("新手版一次生成整段，不拆段；{}单次最长 {1} 秒。请把时长改到 {1} 秒以内，或换一个模型。", apart(&m.name), m.max_ms / 1000)) } if d.shots.is_empty() { return Err("还没有写故事。".into()) } return Ok(vec![(d.title.clone(), 0, d.duration_ms, d.shots.iter().map(|s| s.id.clone()).collect())]) }
    if d.one_take && !fits { return Err(format!("{}单次最长 {} 秒，一镜到底不能拆成多段。请缩短片长、换模型或改为允许切镜。", apart(&m.name), m.max_ms / 1000)) }
    if d.shots.is_empty() { return Err("还没有分镜。".into()) }
    if fits && (!d.segmented || d.one_take) { return Ok(vec![(d.title.clone(), 0, d.duration_ms, d.shots.iter().map(|s| s.id.clone()).collect())]) }
    // 照先后走：挨着的同一场归在一起，放不下就在镜头之间断开。没归到哪一场的镜头也在里面，不会漏拍
    let mut out: Vec<(String, i64, i64, Vec<String>)> = vec![]; let mut from = 0; let count = |l: &mut [(String, i64, i64, Vec<String>)]| { let n = l.len(); if n > 1 { for (k, o) in l.iter_mut().enumerate() { o.0 = format!("{}（{}/{n}）", o.0, k + 1) } } };
    for (i, s) in d.shots.iter().enumerate() {
        if s.end_ms - s.start_ms > m.max_ms { return Err(format!("镜头“{}”长 {} 秒，超过{}的单次上限。可以自动拆镜再生成。", s.title, plan::sec(s.end_ms - s.start_ms), apart(&m.name))) }
        let same = i > 0 && d.shots[i - 1].scene_id == s.scene_id; if !same { count(&mut out[from..]); from = out.len() }
        match out.last_mut() { Some(l) if same && s.end_ms - l.1 <= m.max_ms => { l.2 = s.end_ms; l.3.push(s.id.clone()) } _ => out.push((d.scene(&s.scene_id).map(|x| x.title.trim().to_string()).filter(|x| !x.is_empty()).unwrap_or_else(|| format!("第 {} 镜", i + 1)), s.start_ms, s.end_ms, vec![s.id.clone()])) }
    }
    count(&mut out[from..]); Ok(out)
}
/// 新手版的人物图、环境图，这个模型一次能带几张。只收首尾帧的、试过收不了的是 0
pub(crate) fn most(m: &Model) -> usize { if m.mode == "multi" && !m.no_refs { m.refs } else { 0 } }
/// 新手版放了 n 张图，这个模型接不接得了：能接的返回怎么拍，接不了的返回原因。原因的头半句要能接在模型名字后面念
pub(crate) fn takes(n: usize, m: &Model) -> Result<&'static str, String> {
    let (room, words) = (most(m), m.has("t2v")); let no = |x: &str| Err(x.to_string());
    // 只剩一头能用的，别叫人去试另一头：不放图不行、放了又不收，来回转
    if room == 0 && !words { no("现在用不了。换一个模型。") } else if n == 0 { if words { Ok("text_to_video") } else { no("要照着图才能拍。放一张人物图或环境图，或换一个模型。") } } else if room == 0 { no("带不了图。把图去掉，或换一个模型。") } else if n > room { Err(format!("最多带 {room} 张图，现在放了 {n} 张。去掉几张，或换一个模型。")) } else { Ok("multi_ref") }
}
/// 新手版没拍成的原因：模型服务附在括号里的原话先去掉，里面可能带着改写出来的词，用户没写过；原话在后台的生成记录里。pics：这一次带了图，没过审的也可能是图
fn hush(e: &str, pics: bool) -> String { static R: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| regex::Regex::new("（[^（）]*[“\"「][^（）]*）").unwrap()); if relay::in_doubt(e) { e.into() } else if crate::calm::banned(e) { format!("内容没有通过审核，{}{}", if pics { "可能是图，也可能是故事。换一张图，或者改一改故事再试。" } else { "改一改再试。" }, if e.contains("积分已退回") { "积分已退回。" } else { "" }) } else { R.replace_all(e, "").into_owned() } }
/// 用户自己写的那段话。新手版发出去的是拼过、改写过的，页面和接口上只给他看他写的
pub fn own_words(p: &Value) -> Value { if p["entry"] != true { return p["request"]["prompt"].clone() } if p["easy"]["ask"].is_string() { return p["easy"]["ask"].clone() } /* 以前的单子：头一段是拼上去的 */ json!(p["request"]["prompt"].as_str().and_then(|t| t.split_once("\n\n")).map_or("", |x| x.1)) }
/// 新手版的一条片子，用这个模型、这一档清晰度拍要多少积分：和报价单上算的一样
pub(crate) fn easy_points(d: &Doc, m: &Model) -> i64 { let secs = m.fit(d.duration_ms); worth(m.points(match takes(plan::easy_pics(d).len(), m) { Ok("multi_ref") => "omni_ref", _ => "t2v" }, secs), secs.max(worth(m.floor(), 1))) }
/// 认脸用哪张图：他穿过的造型里有图的，没有就用授权过的照片。只照长相，不照衣服
fn face(x: &Actor) -> Option<&String> { x.worn().iter().rev().filter_map(|w| x.looks.iter().find(|l| l.id == w.look_id)).map(|l| &l.asset).find(|a| !a.is_empty()).or((x.consent && !x.photo.is_empty()).then_some(&x.photo)) }

/// 发给模型的完整请求。在报价时就定稿，任务执行的一定是用户确认过的这一版。
fn payload(a: &App, d: &Doc, m: &Model, ids: &[String], start: i64, end: i64, tier: &str, plain: bool) -> Result<Value, String> {
    let secs = m.fit(end - start);
    if m.mode == "stills" { return Ok(json!({"shots": ids, "res": tier, "doc": Doc { chat: vec![], raw: vec![], parse: vec![], timeline: vec![], ..d.clone() }})) }
    let mut refs: Vec<(String, String)> = vec![]; let mut told: Vec<String> = vec![]; let mut left: Vec<String> = vec![]; // refs：(素材, 给人看的说明)；told：同一张图跟模型怎么说，镜号从这一段的头一镜数起，和下面的文字对得上；left：一次带不下、没带上的
    // 同一张图只发一次，它既是谁又是谁都说上
    let mut add = |x: &str, w: String, say: String, refs: &mut Vec<(String, String)>, left: &mut Vec<String>| { if x.is_empty() { return } if let Some(k) = refs.iter().position(|r| r.0 == x) { if !refs[k].1.split("；也是").any(|y| y == w) { refs[k].1 += &format!("；也是{w}"); told[k] += &format!("，也是{say}") } } else if refs.len() < m.refs { refs.push((x.into(), w)); told.push(say) } else if !left.contains(&w) { left.push(w) } };
    let d = &plan::settle(d); let shots: Vec<&Shot> = d.shots.iter().filter(|s| ids.contains(&s.id)).collect(); let all = |x: &Shot| d.shots.iter().position(|y| y.id == x.id).unwrap_or(0);
    // 一次拍完全片的，用得上人改写过的全文；只拍其中几镜的，按分镜重新整理
    let text = if d.level == "entry" { plan::entry_text(d) } else if !d.prompts.edited.trim().is_empty() && ids.len() == d.shots.len() { d.prompts.edited.clone() } else { plan::part(d, ids, start, end) };
    let mode = if d.level == "entry" {
        // 新手版：人物图、环境图当参考。三张人物、一张环境，都要带上，带不下的模型不给选
        let l = if plain { vec![] } else { plan::easy_pics(d) }; let how = takes(l.len(), m).map_err(|e| format!("{}{e}", apart(&m.name)))?; for (x, w, say) in l { refs.push((x, w)); told.push(say) } how
    } else if plain || m.mode == "text" { "text_to_video" } else if m.mode == "frames" {
        // 首帧得是头一镜的画面，尾帧得是最后一镜的：拿别的镜头来顶，片子会从半截开始
        let pic = |s: Option<&&Shot>| s.map(|s| s.still.clone()).filter(|x| !x.is_empty());
        if let Some(f) = pic(shots.first()) { add(&f, "首帧".into(), String::new(), &mut refs, &mut left); if let Some(l) = pic(shots.last()).filter(|l| *l != f && m.has("keyframe")) { add(&l, "尾帧".into(), String::new(), &mut refs, &mut left) } } else if let Some(f) = shots.first().filter(|_| shots.iter().any(|s| !s.still.is_empty())) { left.push(format!("首帧（镜头 {:02} 还没有分镜图）", all(f) + 1)) }
        match refs.len() { 0 => "text_to_video", 1 if m.has("i2v") => "image_to_video", 1 => { let f = refs[0].0.clone(); refs.push((f, "尾帧".into())); "first_last_frame" } _ => "first_last_frame" }
    } else {
        // 镜号：给模型的从这一段数起，给人看的按整部片
        let nos = |l: &[usize], whole: bool| l.iter().map(|i| format!("{:02}", if whole { all(shots[*i]) } else { *i } + 1)).collect::<Vec<_>>().join("、"); let cast: Vec<Vec<&Actor>> = (0..d.shots.len()).map(|i| plan::cast_of(d, i)).collect();
        // 产品图排第一个：卖的就是它，参考图放不下时先保住它
        if !d.goods.is_empty() { let on = plan::goods_in(d); let l: Vec<usize> = (0..shots.len()).filter(|i| on.contains(&all(shots[*i]))).collect(); if !l.is_empty() { let say = |whole: bool| { let n = plan::goods_name(d); if on.len() == d.shots.len() || !whole && l.len() == shots.len() { format!("{n}，外形、颜色和标志照它来") } else { format!("{n}，镜头 {} 里有它，外形、颜色和标志照它来", nos(&l, whole)) } }; add(&d.goods, say(true), say(false), &mut refs, &mut left) } }
        for x in &d.actors {
            let mine = |i: usize| cast[i].iter().any(|a| a.id == x.id); let on: Vec<usize> = (0..shots.len()).filter(|i| mine(all(shots[*i]))).collect(); if on.is_empty() { continue } let name = d.name_of(&x.id); let look = |s: &Shot| d.look_for(x, &s.scene_id);
            let mut worn: Vec<(crate::doc::Look, Vec<usize>)> = vec![]; for &i in &on { if let Some(l) = look(shots[i]).filter(|l| !l.asset.is_empty()) { if let Some(w) = worn.iter_mut().find(|w| w.0.id == l.id) { w.1.push(i) } else { worn.push((l, vec![i])) } } }
            // 这几镜穿的都还没有图：脸还是得对得上，拿认得出他的那一张来
            if worn.is_empty() { if let Some(f) = face(x) { let w = format!("{name}的长相参考{}", if on.iter().any(|&i| look(shots[i]).is_some()) { "，衣服按文字里写的" } else { "" }); add(f, w.clone(), w, &mut refs, &mut left) } continue }
            for (l, n) in &worn { let same = |whole: bool| n.len() == on.len() && (!whole || (0..d.shots.len()).filter(|&i| mine(i)).all(|i| look(&d.shots[i]).is_some_and(|y| y.id == l.id))); let say = |whole: bool| if same(whole) { format!("{name}的定妆图，全片保持这个长相和服装") } else { format!("{name}的定妆图，镜头 {} 穿这一身，长相全片不变", nos(n, whole)) }; add(&l.asset, say(true), say(false), &mut refs, &mut left) }
        }
        // 场景图：几场共用一张的合起来说；不是每一镜都在那里的，写明是哪几镜，两处都叫“码头”也分得开
        let spots: Vec<&crate::doc::Scene> = d.scenes.iter().filter(|s| shots.iter().any(|x| x.scene_id == s.id)).collect(); let mut places: Vec<(&str, String, Vec<usize>)> = vec![];
        for s in &spots { let (n, l) = (or(&s.place.name, &s.title), (0..shots.len()).filter(|&i| shots[i].scene_id == s.id)); if let Some(p) = places.iter_mut().find(|p| p.0 == s.place.asset && p.1 == n) { p.2.extend(l) } else if !s.place.asset.is_empty() { places.push((&s.place.asset, n, l.collect())) } }
        for (x, n, l) in &places { let say = |whole: bool| if l.len() == shots.len() { format!("“{n}”的场景图") } else { format!("“{n}”的场景图，镜头 {} 在这里", nos(l, whole)) }; add(x, say(true), say(false), &mut refs, &mut left) }
        for s in &shots { let n: Vec<usize> = (0..shots.len()).filter(|i| shots[*i].still == s.still).collect(); add(&s.still, format!("镜头 {} 的分镜图", nos(&n, true)), format!("镜头 {} 的分镜图", nos(&n, false)), &mut refs, &mut left) }
        for s in &spots { let n = or(&s.place.name, &s.title); for m in &s.place.more { let w = format!("“{n}”的局部：{}", if m.note.is_empty() { "细节参考" } else { &m.note }); add(&m.asset, w.clone(), w, &mut refs, &mut left) } }
        if refs.is_empty() { "text_to_video" } else { "multi_ref" }
    };
    if mode == "text_to_video" && !m.has("t2v") { return Err(match shots.first().filter(|_| m.mode == "frames") { _ if plain => format!("{}不能只用文字拍。关掉“只用文字”，或换一个模型。", apart(&m.name)), Some(s) => format!("{}要有开头画面才能拍，请先补上头一镜的分镜图（镜头 {:02}）。", apart(&m.name), all(s) + 1), None => format!("{}必须有参考图，请先补上分镜图。", apart(&m.name)) }) }
    for (r, w) in &refs { media::file_of(a, r).ok_or_else(|| format!("{}这张图找不到了，可能已经删掉。请重新放一张，或者把它去掉。", w.split('，').next().unwrap_or(w)))?; }
    let intro = if mode == "multi_ref" { told.iter().enumerate().map(|(i, w)| format!("第 {0} 张参考图 @图{0} 是{w}。", i + 1)).collect::<Vec<_>>().join("\n") + "\n\n" } else { String::new() };
    // 字数按真正发出去的算：@图1 发出去会变成 {{Image 1}}，参考图多的时候差出不少
    let prompt = format!("{intro}{text}"); let sent = if mode == "multi_ref" { relay::worded(&prompt, refs.len()) } else { prompt.clone() }; let (have, max) = (sent.chars().count(), m.prompt_max(&sent)); if have > max { return Err(format!("提示词有 {have} 字，{}最多 {max} 字。可以分段生成，或精简镜头描述。", apart(&m.name))) }
    let cost = m.points(match mode { "text_to_video" => "t2v", "image_to_video" => "i2v", "first_last_frame" => "keyframe", _ => "omni_ref" }, secs);
    let mut b = json!({"model": m.id, "mode": mode, "prompt": prompt, "ratio": d.aspect, "duration": secs}); if !tier.is_empty() { b["resolution"] = json!(tier) }
    let mut v = json!({"shots": ids, "refs": refs, "left": left, "path": "/openapi/v1/generations", "request": b, "cost": cost}); if d.level == "entry" {
        // 用户写的原话，和下单以后请文本模型改写时要给它看的
        let pics = if plain { vec![] } else { plan::easy_pics(d) }; let room = (max - intro.chars().count().min(max)).min(400 + secs.max(0) as usize * 60).min(2400);
        v["entry"] = json!(true); v["easy"] = json!({"ask": d.ask.trim(), "intro": intro, "brief": plan::easy_brief(d, &m.name, &pics, room), "lines": d.talk.lines().iter().map(|l| crate::polish::cut(l)).collect::<Vec<_>>(), "most": room, "max": max, /* 这一次用的故事和选择：以后看着这一次再拍、再改，照的是它，不是后来改过的 */ "pick": {"title": d.title, "video_type": d.video_type, "style_id": d.style_id, "medium": d.medium, "ask": d.ask, "words": d.words, "talk": d.talk, "goods": d.goods, "aspect": d.aspect, "duration_ms": d.duration_ms, "actors": d.actors, "scenes": d.scenes}})
    } else if plain && shots.iter().any(|s| !s.still.is_empty()) { v["plain"] = json!(true) } Ok(v)
}

/// 英文、数字结尾的名字后面接中文，空一格才好认
fn apart(n: &str) -> String { if n.ends_with(|c: char| c.is_ascii()) { format!("{n} ") } else { format!("“{n}”") } }
/// 要用的模型已经关掉、下架或者在维护
async fn shut_off(a: &App, id: &str) -> E { if id.is_empty() { return bad("请选择一个模型。") } let (l, c) = relay::shelf(a).await; let why = relay::missing(&l, &c, id); err(422, "model_gone", format!("{}{why}，{}。", apart(&called(a, id)), if why == "正在维护" { "请先换一个模型，或者过一会儿再来" } else { "请换一个模型" }), json!({"who": called(a, id), "why": why})) }
pub async fn quote(u: User, State(a): State<S>, Json(b): Json<Value>) -> R {
    if b["kind"] == "image" { return quote_image(u, a, b).await }
    let p = a.project(&u, b["project_id"].as_str().unwrap_or(""))?; let d = &p.doc;
    let all = relay::videos(&a).await; let Some(m) = all.iter().find(|m| b["model"] == m.id.as_str()).cloned() else { return Err(shut_off(&a, b["model"].as_str().unwrap_or("")).await) };
    let mut want = b["tier"].as_str().unwrap_or("").to_string(); // 只重做一段、没说清晰度的，照原来那一单
    if want.is_empty() && let Some(j) = b["redo"]["job_id"].as_str() { want = a.db().query_row("SELECT coalesce(json_extract(spec,'$.tier'),'') FROM jobs WHERE id=? AND user=?", [j, &u.id], |r| r.get(0)).optional()?.unwrap_or_default() }
    // 新手版一次拍一整段，没有“只重做这一段”“试拍一镜”：这么要的（助手）也当成再拍一次，不然做好的那条在“成片”里看不到
    let b = if d.level == "entry" { let mut b = b; (b["redo"], b["only"]) = (Value::Null, Value::Null); b } else { b };
    let tier = Some(&want).filter(|t| m.tiers.contains(t)).cloned().unwrap_or(m.tier.clone()); let moved = (!want.is_empty() && want != tier).then(|| format!("{}现在没有 {want}，这是按 {tier} 报的价。", apart(&m.name))); let m = m.at(&tier); let paid = m.mode != "stills";
    if d.level == "entry" && !paid { return Err(err(422, "incompatible", "新手版没有分镜图，用不了分镜预演。请选一个视频模型。", json!({}))) }
    if !m.ratio(&d.aspect) { return Err(err(422, "incompatible", format!("{}不支持 {} 画幅。", apart(&m.name), d.aspect), json!({}))) }
    let block: Vec<plan::Issue> = plan::check(d).into_iter().filter(|i| i.level == "block").collect();
    if !block.is_empty() { return Err(err(422, "blocked", format!("还有 {} 处需要先处理，才能报价。", block.len()), json!({"issues": block}))) }
    let mut segs = if b["redo"].is_object() || b["only"].is_string() { Ok(vec![]) } else { segments(d, &m) }.map_err(|e| err(422, "incompatible", e, json!({"split_ms": if d.shots.iter().any(|s| s.end_ms - s.start_ms > m.max_ms) && !d.one_take && d.level != "entry" { m.max_ms } else { 0 }, "alternatives": all.iter().filter(|x| x.id != m.id && x.max_ms >= d.duration_ms && x.ratio(&d.aspect) && !(d.level == "entry" && x.mode == "stills")).map(|x| x.name.clone()).collect::<Vec<_>>()})))?;
    // 只重做一段：沿用原任务的分段边界
    let (mut parent, mut pidx) = (None, None);
    if let Some(j) = b["redo"]["job_id"].as_str() {
        let i = b["redo"]["idx"].as_i64().unwrap_or(-1);
        let s = a.db().query_row("SELECT s.title,s.start_ms,s.end_ms,s.payload,s.status FROM segments s JOIN jobs j ON j.id=s.job WHERE s.job=? AND s.idx=? AND j.user=? AND j.project=?", params![j, i, u.id, p.id], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?, r.get::<_, i64>(2)?, r.get::<_, String>(3)?, r.get::<_, String>(4)?))).optional()?.ok_or_else(gone)?;
        if !OVER.contains(&s.4.as_str()) { return Err(err(409, "busy", STILL, json!({}))) }
        let old: Vec<String> = serde_json::from_value(serde_json::from_str::<Value>(&s.3)?["shots"].clone())?;
        let ids: Vec<String> = d.shots.iter().filter(|x| x.start_ms >= s.1 && x.end_ms <= s.2).map(|x| x.id.clone()).collect();
        if ids.is_empty() || d.shots.iter().filter(|x| ids.contains(&x.id)).map(|x| x.end_ms - x.start_ms).sum::<i64>() != s.2 - s.1 { return Err(err(422, "changed", "这一段的镜头边界已经改过，和原任务对不上，请重新生成全片。", json!({"was": old}))) }
        if s.2 - s.1 > m.max_ms { return Err(err(422, "incompatible", format!("这一段长 {} 秒，{}单次最长 {} 秒。请换模型，或重新生成全片。", plan::sec(s.2 - s.1), apart(&m.name), m.max_ms / 1000), json!({}))) }
        segs = vec![(s.0, s.1, s.2, ids)]; parent = Some(j.to_string()); pidx = Some(i);
    }
    let (mut list, mut points) = (vec![], 0);
    // 只拿一镜试拍，比较不同模型
    let trial = b["only"].as_str().filter(|x| !x.is_empty()).map(String::from); if let Some(x) = &trial { let x = d.shot(x).ok_or_else(gone)?; segs = vec![(format!("试拍 {}", x.title), x.start_ms, x.end_ms.min(x.start_ms + m.max_ms), vec![x.id.clone()])] }
    for (t, s, e, ids) in &segs {
        let mut pl = payload(&a, d, &m, ids, *s, *e, &tier, b["no_refs"] == true).map_err(|e| err(422, "asset", e, json!({})))?; if b["phone"] == true && pl["easy"].is_object() { pl["easy"]["phone"] = json!(true) } /* 手机上拍的，改写用哪个文本模型另有讲究 */ let secs = if paid { m.fit(e - s) } else { 0 }; let pt = if paid { worth(pl["cost"].as_f64(), secs.max(worth(m.floor(), 1))) } else { 0 };
        if pl["refs"].as_array().is_some_and(|r| !r.is_empty()) && relay::public(&a).is_none() { return Err(err(422, "public_url", NEED_PUBLIC, json!({}))) }
        points += pt; list.push(json!({"title": t, "start_ms": s, "end_ms": e, "secs": secs, "points": pt, "payload": pl}));
    }
    // 有效期从看“说不准”之前算起：下单时靠它知道哪些结果是报价以后才出来的
    let exp = now() + QUOTE_TTL; let unsure = if paid { shaky(&a.db(), &p.id, &m.id, parent.as_deref().zip(pidx), trial.as_deref()).map(|x| x.0) } else { None };
    let id = format!("quo_{}", token(8));
    let show: Vec<Value> = list.iter().map(|s| json!({"title": s["title"], "start_ms": s["start_ms"], "end_ms": s["end_ms"], "secs": s["secs"], "points": s["points"], "refs": s["payload"]["refs"], "left": s["payload"]["left"], "prompt": own_words(&s["payload"])})).collect();
    let spec = json!({"tier": tier, "aspect": d.aspect, "segments": list, "parent": parent, "parent_idx": pidx, "trial": trial});
    a.db().execute("INSERT INTO quotes VALUES(?,?,?,'video',?,?,?,?,?,?,NULL)", params![id, p.id, u.id, m.id, p.seq, plan::fingerprint(d), spec.to_string(), points, exp])?;
    Ok(Json(json!({"id": id, "model": m.name, "model_id": m.id, "tier": tier, "aspect": d.aspect, "ms": segs.iter().map(|s| s.2 - s.1).sum::<i64>(), "segments": show, "points": points, "expires": exp, "version": p.version, "seq": p.seq, "balance": u.points, "unsure": unsure, "moved": moved, "old_text": d.level != "entry" && segs.len() == 1 && b["redo"].is_null() && b["only"].is_null() && plan::old_text(d), "usual_ms": usual(&a, &m.id, "video"), "mode": if segs.len() > 1 { format!("分 {} 段生成", segs.len()) } else if d.one_take { "单次生成，一镜到底".into() } else { "单次生成，允许切镜".into() }})))
}

/// 画的是哪一样东西：哪一镜、哪一场、谁的定妆、哪种画风的样张
fn what(t: &Value) -> String { ["type", "shot_id", "scene_id", "part", "actor_id", "style_id", "trial"].map(|k| t[k].as_str().unwrap_or("").trim()).join("|") }
/// 画的那一镜、那一场写的是什么
fn about(d: &Doc, t: &Value) -> Option<String> { match t["type"].as_str() { Some("still") => t["shot_id"].as_str().and_then(|x| d.shot(x)).map(|s| format!("{}　{}", s.title, s.action)), Some("scene") => t["scene_id"].as_str().and_then(|x| d.scene(x)).map(|s| format!("{}　{}", s.place.name, s.place.desc)), _ => None } }
/// 两段话说的是不是同一件事。看两个字两个字的片段：合起来一半相同（改了几个字），或者短的那段八成都在长的那段里（写细了、删短了）
fn near(a: &str, b: &str) -> bool {
    let two = |s: &str| { let c: Vec<char> = s.chars().filter(|c| c.is_alphanumeric()).collect(); c.windows(2).map(|w| (w[0], w[1])).collect::<Vec<_>>() }; let (x, mut y) = (two(a), two(b)); let (n, m) = (x.len(), y.len()); if n == 0 || m == 0 { return a.trim() == b.trim() }
    let hit = x.iter().filter(|p| y.iter().position(|q| q == *p).map(|i| y.swap_remove(i)).is_some()).count(); let short = if (4..n).contains(&m) { m } else { n }; 4 * hit >= n + m || 5 * hit >= 4 * short
}
/// 这张图要的那一镜（那一场）还在，也还是原来那个。重新排过分镜，编号一样，内容已经换了；改了几个字、写细了的还算原来那个
fn still_it(d: &Doc, t: &Value) -> bool { if !matches!(t["type"].as_str(), Some("still" | "scene")) { return true } about(d, t).is_some_and(|n| t["of"].as_str().is_none_or(|o| near(o, &n))) }
const WEEK: i64 = 7 * 86_400_000;
/// 说不准扣没扣积分的那句话，和什么时候出来的
type Doubt = (String, i64);
/// 七天里画过的，每一样最近的那一次要是说不准扣没扣积分，就是那句话
fn doubts(db: &Connection, project: &str, d: &Doc) -> HashMap<String, Doubt> {
    let l: Vec<(String, String, String, i64)> = db.prepare("SELECT coalesce(json_extract(s.payload,'$.target'),''),s.status,s.error,s.updated FROM segments s JOIN jobs j ON j.id=s.job WHERE j.project=? AND j.kind='image' AND j.created>? AND s.status IN ('done','failed') ORDER BY j.created,s.idx").and_then(|mut q| q.query_map(params![project, now() - WEEK], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?.collect()).unwrap_or_default();
    let mut m = HashMap::new(); for (t, st, e, at) in l { let t: Value = serde_json::from_str(&t).unwrap_or_default(); if !still_it(d, &t) { continue } let k = what(&t); if st == "failed" && relay::in_doubt(&e) { m.insert(k, (e, at)); } else { m.remove(&k); } } m
}
/// 整片、重做的这一段、试拍的这一镜，七天里最近的一次要是说不准扣没扣积分，就是那句话
fn shaky(db: &Connection, project: &str, model: &str, redo: Option<(&str, i64)>, trial: Option<&str>) -> Option<Doubt> {
    let l: Vec<(String, i64, String, String, String, String, i64, String, String, i64)> = db.prepare("SELECT s.job,s.idx,s.status,s.error,j.kind,coalesce(j.parent,''),coalesce(j.parent_idx,-1),j.model,coalesce(json_extract(j.spec,'$.trial'),''),s.updated FROM segments s JOIN jobs j ON j.id=s.job WHERE j.project=? AND j.kind IN ('video','redo','trial') AND j.created>? ORDER BY j.created DESC,s.idx").and_then(|mut q| q.query_map(params![project, now() - WEEK], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?, r.get(7)?, r.get(8)?, r.get(9)?)))?.collect()).unwrap_or_default();
    let mine: Vec<_> = l.iter().filter(|(job, idx, _, _, kind, parent, pidx, m, t, _)| match (redo, trial) { (Some(r), _) => (job.as_str(), *idx) == r || (parent.as_str(), *pidx) == r, (_, Some(x)) => kind == "trial" && t == x && m == model, _ => kind == "video" && m != "preview" }).collect();
    let last = &mine.first()?.0; mine.iter().filter(|x| x.0 == *last && x.2 == "failed" && relay::in_doubt(&x.3)).max_by_key(|x| x.9).map(|x| (x.3.clone(), x.9))
}
/// 扣多少积分：照模型的真实价格，不满 1 的进到整数，最少 1。价格表里算不出来的用 or（视频按一秒 1 积分，别的 1 积分）
pub fn worth(cost: Option<f64>, or: i64) -> i64 { cost.filter(|c| *c > 0.0).map_or(or, |c| (c - 1e-6).ceil() as i64).max(1) }
use relay::{pics as cap, size_of};
/// 能用的生图模型。写的是真会画的那一档，和那一档的价
pub async fn image_models(_: User, State(a): State<S>) -> R { Ok(Json(json!(relay::images(&a).await.iter().map(|m| { let t = size_of(m); let c = relay::drawn(m, t.unwrap_or(""), 0).1.or(m["credit_cost"].as_f64()); json!({"id": m["id"], "name": m["name"], "max_refs": cap(m), "tiers": t.into_iter().collect::<Vec<_>>(), "cost": c.map(|c| format!("每张 {} 积分", worth(Some(c), 1)))}) }).collect::<Vec<_>>()))) }
/// 一张图要发给模型的完整请求
fn image_item(a: &App, d: &Doc, m: &Value, t: &Value, note: &str, keep: bool, no_refs: bool) -> R<(String, Value, String, Vec<String>, Option<f64>)> {
    // none：这次不带参考图（用户选的，或模型不收），提示词里就不提参考图。told：每张参考图是什么，要跟模型说清楚，不然它会认错人
    let none = no_refs || cap(m) == 0; let mut told: HashMap<String, String> = HashMap::new();
    let mut refs: Vec<String> = vec![]; let style = media::style_words(d);
    let (title, mut prompt) = match t["type"].as_str().unwrap_or("") {
        "look" => { let x = d.actor(t["actor_id"].as_str().unwrap_or("")).ok_or_else(gone)?; if !x.photo.is_empty() { if !x.consent { return Err(err(422, "consent", format!("先确认{}的照片已获使用授权。", x.name), json!({}))) } refs.push(x.photo.clone()) }
            // 叫“外婆”的不能画成小伙子：名字、是谁的什么人都写上
            let who = [x.name.trim(), x.relation.trim()].into_iter().filter(|w| !w.is_empty()).collect::<Vec<_>>().join("，"); let trial = t["trial"].as_str().map(|m| crate::lexicon::words_of("mediums", m)).filter(|w| !w.is_empty()).unwrap_or(style); (format!("{}定妆", x.name), format!("人物定妆图，胸像，正面，表情自然。{}画面：{trial}。{}", [if who.is_empty() { String::new() } else { format!("这个人是{who}") }, x.features.clone(), if note.is_empty() { String::new() } else { format!("服装：{note}") }].iter().map(|w| w.trim().trim_end_matches('。')).filter(|w| !w.is_empty()).map(|w| format!("{w}。")).collect::<String>(), if refs.is_empty() || none { "" } else { "保持参考照片里的长相，只换服装和画面形式。" })) }
        "scene" => { let x = d.scene(t["scene_id"].as_str().unwrap_or("")).ok_or_else(gone)?; let part = t["part"].as_str().unwrap_or("").trim();
            if part.is_empty() { ("场景图".into(), format!("空镜场景图，没有人物。{}。{}画面：{style}。", or(&plan::scene_words(d, x), &x.title), if note.is_empty() { String::new() } else { format!("{note}。") })) } else { if !x.place.asset.is_empty() { refs.push(x.place.asset.clone()) } ("局部图".into(), format!("局部特写：{part}，属于这个场景：{}。没有人物{}。{}画面：{style}。", or(&plan::scene_words(d, x), &x.title), if refs.is_empty() || none { "" } else { "，和参考图里的环境、光线一致" }, if note.is_empty() || note == part { String::new() } else { format!("{note}。") })) } }
        // 选画风前，用自己的故事试画一张
        "style" => { let i = crate::lexicon::item("styles", t["style_id"].as_str().unwrap_or("")); if i.is_null() { return Err(gone()) } let me = if crate::lexicon::style_fits(t["style_id"].as_str().unwrap_or(""), &d.medium) { d.medium.clone() } else { i["mediums"][0].as_str().unwrap_or("").into() }; let what = d.shots.first().map(|s| s.action.clone()).filter(|x| !x.is_empty()).or_else(|| d.form.get(&d.video_type).and_then(|f| f.values().find(|x| !x.is_empty()).cloned())).unwrap_or_else(|| "一个人站在傍晚的街口".into());
            (format!("{}样张", i["name"].as_str().unwrap_or("")), format!("电影画面单帧：{}。{}画面：{}，{}。", what.trim_end_matches('。'), if note.is_empty() { String::new() } else { format!("{note}。") }, crate::lexicon::words_of("mediums", &me), i["words"].as_str().unwrap_or(""))) }
        "still" => { let i = d.shots.iter().position(|x| x.id == t["shot_id"]).ok_or_else(gone)?; let x = &d.shots[i]; let mut add = |r: &str, w: String| if !r.is_empty() { told.entry(r.into()).and_modify(|e| if !e.contains(&w) { *e += &format!("，也是{w}") }).or_insert(w); refs.push(r.into()) };
            if keep { add(&x.still, "这一镜现在的画面，构图照它来".into()) } if !d.goods.is_empty() && plan::goods_in(d).contains(&i) { add(&d.goods, format!("{}，外形、颜色和标志照它来", plan::goods_name(d))) }
            for c in plan::cast_of(d, i) { let (l, n) = (d.look_for(c, &x.scene_id), d.name_of(&c.id)); if let Some(l) = l.as_ref().filter(|l| !l.asset.is_empty()) { add(&l.asset, format!("{n}的定妆图，长相和服装照它来")) } else if let Some(f) = face(c) { add(f, format!("{n}的长相参考{}", if l.is_some() { "，衣服按文字里写的" } else { "" })) } }
            if let Some(s) = d.scene(&x.scene_id) { add(&s.place.asset, format!("场景“{}”", or(&s.place.name, &s.title))); for m in &s.place.more { add(&m.asset, format!("场景“{}”的局部{}", or(&s.place.name, &s.title), if m.note.is_empty() { String::new() } else { format!("：{}", m.note) })) } }
            (format!("镜头 {:02} 分镜图", i + 1), format!("{}\n{}画面：{style}。", plan::frame(d, i), if note.is_empty() { String::new() } else { format!("修改要求：{}。\n", note.trim_end_matches('。')) })) }
        _ => return Err(bad("不知道要画什么。")),
    };
    prompt += "只画一张完整的画面，不分格，不拼图，不另加字幕、说明文字、水印和边框。";
    let mut seen = HashSet::new(); refs.retain(|r| seen.insert(r.clone())); refs.truncate(cap(m)); if none { refs.clear() } for r in &refs { media::file_of(a, r).ok_or_else(|| bad("参考图找不到了，请重新选择。"))?; }
    let said: Vec<String> = refs.iter().enumerate().filter_map(|(i, r)| Some(format!("第 {} 张是{}", i + 1, told.get(r)?))).collect(); if !said.is_empty() { prompt = format!("参考图：{}。\n{prompt}", said.join("；")) }
    if !refs.is_empty() && relay::public(a).is_none() { return Err(err(422, "public_url", NEED_PUBLIC, json!({}))) }
    let mut q = json!({"model": m["id"], "prompt": prompt}); let ratio = if t["type"] == "look" { "1:1" } else if t["type"] == "style" { "16:9" } else { &d.aspect }; if let Some(r) = relay::part(ratio).and_then(|(w, h)| relay::shape(m, w, h)) { q["aspect_ratio"] = json!(r) } if let Some(r) = size_of(m) { q["resolution"] = json!(r) }
    let (fine, cost) = relay::drawn(m, q["resolution"].as_str().unwrap_or(""), refs.len()); if let Some(f) = fine { q["quality"] = json!(f) } let pl = json!({"target": t, "image": true, "refs": refs.iter().map(|r| json!([r, "参考图"])).collect::<Vec<_>>(), "path": if refs.is_empty() { "/v1/images/generations" } else { "/v1/images/edits" }, "request": q, "cost": cost}); Ok((title, pl, prompt, refs, cost))
}
fn or(a: &str, b: &str) -> String { if a.trim().is_empty() { b.into() } else { a.into() } }
async fn quote_image(u: User, a: S, b: Value) -> R {
    let p = a.project(&u, b["project_id"].as_str().unwrap_or(""))?; let d = &p.doc; let batch = b["targets"].as_array().cloned(); let list = batch.clone().unwrap_or_else(|| vec![b["target"].clone()]); if list.is_empty() || list.len() > 80 { return Err(bad("一次画 1 到 80 张。")) } if d.level == "entry" { return Err(bad("新手版没有要画的图。人物图和环境图请自己上传，或者从图库里挑。")) }
    let have = relay::images(&a).await; if have.is_empty() { return Err(err(422, "not_ready", "还没有可用的生图模型。可以上传图片，或请管理员在“设置 → 用哪些模型”里打开。", json!({}))) } let want = b["model"].as_str().unwrap_or("");
    let Some(m) = have.into_iter().find(|m| want.is_empty() || m["id"] == want) else { return Err(shut_off(&a, want).await) };
    let note = b["prompt"].as_str().unwrap_or("").trim(); let mut segs = vec![]; let mut first = None;
    // 上次说不准扣没扣积分的：成批画的时候先留在外面，一张张画的只提醒；again 是人核对过了，还是要画
    let exp = now() + QUOTE_TTL; let doubt = if b["again"] == true { HashMap::new() } else { doubts(&a.db(), &p.id, d) }; let mut held = vec![]; let unsure = if batch.is_none() { doubt.get(&what(&list[0])).map(|x| x.0.clone()) } else { None };
    for t in list { let mut t = t; if let Some(x) = about(d, &t) { t["of"] = json!(x) } if batch.is_some() { t["fill"] = json!(true); if let Some(s) = t["shot_id"].as_str().and_then(|x| d.shot(x)) { t["was"] = json!(s.still); t["ok"] = json!(s.still_ok) } else if let Some(s) = t["scene_id"].as_str().and_then(|x| d.scene(x)) { t["was"] = json!(s.place.asset) } }
        let (title, pl, prompt, refs, cost) = image_item(&a, d, &m, &t, note, b["keep_layout"] == true, b["no_refs"] == true)?; if batch.is_some() && let Some(e) = doubt.get(&what(&t)) { held.push(json!({"title": title, "error": e.0})); continue } segs.push(json!({"title": title, "start_ms": 0, "end_ms": 0, "points": worth(cost.or(m["credit_cost"].as_f64()), 1), "payload": pl})); if first.is_none() { first = Some((prompt, refs, title)) } }
    let Some((prompt, refs, title)) = first else { return Err(err(409, "unsure", format!("这 {} 张上次{}说不准扣没扣积分，先没有报价。请管理员先到模型服务后台核对，再决定要不要重画。", held.len(), if held.len() > 1 { "都" } else { "" }), json!({"held": held}))) }; let count = segs.len(); let points: i64 = segs.iter().filter_map(|s| s["points"].as_i64()).sum(); let id = format!("quo_{}", token(8)); let name = m["name"].as_str().unwrap_or("生图");
    a.db().execute("INSERT INTO quotes VALUES(?,?,?,'image',?,?,'',?,?,?,NULL)", params![id, p.id, u.id, name, p.seq, json!({"segments": segs}).to_string(), points, exp])?;
    Ok(Json(json!({"id": id, "model": m["name"], "points": points, "count": count, "prompt": prompt, "refs": refs, "expires": exp, "balance": u.points, "title": title, "held": held, "unsure": unsure, "usual_ms": usual(&a, name, "image")})))
}
/// 正在排队或在做的一段：哪一单的哪一段的重做（不是重做就空着），和它要发出去的内容
type Going = (Option<String>, Option<i64>, Value);
/// 一模一样的正在做。本机合成的预演不花钱，不算
fn twin(pl: &Value, going: &[Going]) -> bool { !pl["doc"].is_object() && going.iter().any(|g| !g.2["doc"].is_object() && g.2["request"] == pl["request"] && g.2["refs"] == pl["refs"]) }
/// 要画的时候就在的那张画面，后来有人确认了：不替他换掉
fn kept(s: &Shot, t: &Value) -> bool { s.still_ok && t["ok"] != true }
/// 成批画的这一张不用再画：同一镜（同一场）正在画，或者报价以后有人换了画面、确认了画面、删掉了它，画出来也挂不上去
fn needless(d: &Doc, t: &Value, going: &[Going]) -> bool {
    let k = what(t); if going.iter().any(|g| g.2["target"].is_object() && what(&g.2["target"]) == k && still_it(d, &g.2["target"])) { return true }
    match t["type"].as_str() { Some("still") => t["shot_id"].as_str().and_then(|x| d.shot(x)).is_none_or(|s| t["was"] != s.still.as_str() || kept(s, t)), Some("scene") => t["scene_id"].as_str().and_then(|x| d.scene(x)).is_none_or(|s| t["was"] != s.place.asset.as_str()), _ => false }
}

pub async fn create(u: User, State(a): State<S>, Json(b): Json<Value>) -> R {
    let (qid, req) = (b["quote_id"].as_str().unwrap_or(""), b["request_id"].as_str().unwrap_or(""));
    if b["confirmed"] != true { return Err(err(422, "confirm", "请先核对费用和素材，再确认生成。", json!({}))) }
    if req.len() < 8 || req.len() > 80 { return Err(bad("缺少请求号。")) }
    let (dir, chosen) = relay::shelf(&a).await; let films = relay::videos(&a).await; let live: HashSet<String> = films.iter().map(|m| m.id.clone()).chain(relay::images(&a).await.iter().filter_map(|m| m["id"].as_str().map(String::from))).collect();
    let names = a.kv("relay_models"); let name = |id: &str| if id == "preview" { "分镜预演".to_string() } else { names["list"].as_array().and_then(|l| l.iter().find(|m| m["id"] == id)?["name"].as_str().map(String::from)).unwrap_or_else(|| id.into()) };
    let job = {
        let mut db = a.db(); let tx = db.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        if let Some(j) = tx.query_row("SELECT id FROM jobs WHERE user=? AND request_id=?", [&u.id, req], |r| r.get::<_, String>(0)).optional()? { return Ok(Json(json!({"id": j, "existing": true}))) }
        let q = tx.query_row("SELECT project,kind,model,hash,spec,points,expires,job FROM quotes WHERE id=? AND user=?", [qid, &u.id], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, String>(3)?, r.get::<_, String>(4)?, r.get::<_, i64>(5)?, r.get::<_, i64>(6)?, r.get::<_, Option<String>>(7)?))).optional()?.ok_or_else(gone)?;
        if let Some(j) = q.7 { return Ok(Json(json!({"id": j, "existing": true}))) }
        if q.6 < now() { return Err(err(410, "quote_expired", "报价已过期，请重新获取。没有产生费用。", json!({}))) }
        let p = project_in(&tx, &u.id, &q.0)?.ok_or_else(gone)?;
        if q.1 == "video" && plan::fingerprint(&p.doc) != q.3 { return Err(err(409, "quote_stale", "报价之后内容改过了，请重新核对费用。没有产生费用。", json!({}))) }
        let spec: Value = serde_json::from_str(&q.4)?; let id = format!("job_{}", token(8));
        // 报价以后，管理员把这个模型关掉了，或者模型服务下架了
        let uses = if q.1 == "image" { spec["segments"][0]["payload"]["request"]["model"].as_str().unwrap_or("") } else { &q.2 }; if uses != "preview" && !live.contains(uses) { return Err(err(409, "quote_stale", format!("报价以后，{}{}，请换一个模型。没有产生费用。", apart(&name(uses)), relay::missing(&dir, &chosen, uses)), json!({}))) }
        // 报价以后，别人先撞上了：这一档清晰度、这种拍法，这个模型其实不收
        if let Some(m) = films.iter().find(|m| q.1 == "video" && m.id == q.2 && m.mode != "stills") { let t = spec["tier"].as_str().unwrap_or(""); // 说的是哪一样：没放图的叫他放图，放了图的说收不了图
            let how = |s: &Value| { let pl = &s["payload"]; let entry = pl["entry"] == true; match pl["request"]["mode"].as_str() { Some("text_to_video") => (!m.has("t2v")).then_some(if entry { "现在不能只照文字拍" } else { "现在要有开头画面才能拍" }), Some("image_to_video") => (!m.has("i2v")).then_some("现在收不了首帧"), Some("first_last_frame") => (!m.has("keyframe")).then_some("现在收不了首帧和尾帧"), _ => (!m.has("omni_ref") || entry && m.no_refs).then_some(if entry { "现在带不了图" } else { "现在收不了参考图" }) } };
            let no = if !t.is_empty() && !m.tiers.iter().any(|x| x == t) { format!("现在拍不了 {t}") } else { spec["segments"].as_array().into_iter().flatten().find_map(how).unwrap_or("").to_string() }; if !no.is_empty() { return Err(err(409, "quote_stale", format!("报价以后才知道，{}{no}。这次没有下单，也没有扣积分，请重新核对费用。", apart(&m.name)), json!({}))) } }
        // 开着两个页面、连着点两次，都不会为同一样东西花两份钱
        let going: Vec<Going> = { let mut s = tx.prepare("SELECT j.parent,j.parent_idx,s.payload FROM segments s JOIN jobs j ON j.id=s.job WHERE j.project=? AND s.status IN ('queued','submitting','running')")?; s.query_map([&q.0], |r| Ok((r.get(0)?, r.get(1)?, serde_json::from_str(&r.get::<_, String>(2)?).unwrap_or_default())))?.collect::<Result<_, _>>()? };
        let same = |m: &str| Err(err(409, "same", format!("{m}没有重复下单，也没有扣积分。"), json!({})));
        if spec["parent"].is_string() && going.iter().any(|g| g.0.as_deref() == spec["parent"].as_str() && g.1 == spec["parent_idx"].as_i64()) { return same("这一段正在重做，做完了再看要不要再来一次。") }
        let mut segs: Vec<Value> = spec["segments"].as_array().cloned().unwrap_or_default(); let all = segs.len();
        if segs.iter().any(|s| s["payload"]["target"]["fill"] != true && twin(&s["payload"], &going)) { return same(if q.1 == "image" { "一模一样的一张正在画，画好了会出现在素材里。" } else { "一模一样的片段正在生成，等它做完再说。" }) }
        segs.retain(|s| { let t = &s["payload"]["target"]; t["fill"] != true || !needless(&p.doc, t, &going) }); if segs.is_empty() { return same("这几张都正在画，或者画面已经换过、确认过了。") }
        // 报价以后，上一次的结果才出来，而且说不准扣没扣积分：报价的时候没法提醒，现在也不能闷头再下一单
        let seen = q.6 - QUOTE_TTL; let late = if q.1 == "image" { let l = doubts(&tx, &q.0, &p.doc); segs.iter().filter_map(|s| Some((format!("“{}”", s["title"].as_str().unwrap_or("")), l.get(&what(&s["payload"]["target"]))?.clone()))).find(|x| x.1.1 >= seen) } else if q.2 == "preview" { None } else { shaky(&tx, &q.0, &q.2, spec["parent"].as_str().zip(spec["parent_idx"].as_i64()), spec["trial"].as_str()).filter(|x| x.1 >= seen).map(|x| (String::new(), x)) };
        if let Some((n, (e, _))) = late { return Err(err(409, "quote_stale", format!("报价以后，{n}上一次的结果才出来：{e}这次没有下单，也没有扣积分。还要做的话，请重新看一次费用。"), json!({"unsure": true}))) }
        let skipped = all - segs.len(); let points: i64 = segs.iter().map(|s| s["points"].as_i64().unwrap_or(0)).sum();
        if tx.execute("UPDATE users SET points=points-? WHERE id=? AND points>=?", params![points, u.id, points])? == 0 { return Err(err(402, "points", format!("积分不够：需要 {points} 积分，还有 {} 积分。请先充值。", u.points), json!({}))) }
        if points > 0 { tx.execute("INSERT INTO ledger(user,delta,reason,ref,at) VALUES(?,?,?,?,?)", params![u.id, -points, format!("{} · {}", p.doc.title, name(&q.2)), id, now()])?; }
        let kind = if spec["trial"].is_string() { "trial" } else if spec["parent"].is_string() { "redo" } else { &q.1 };
        tx.execute("INSERT INTO jobs VALUES(?,?,?,?,?,?,?,?,?,?,?,?)", params![id, q.0, u.id, qid, req, kind, q.2, spec["parent"].as_str(), spec["parent_idx"].as_i64(), json!({"trial": spec["trial"], "tier": spec["tier"], "aspect": spec["aspect"], "version": p.version}).to_string(), points, now()])?;
        for (i, s) in segs.iter().enumerate() { tx.execute("INSERT INTO segments(id,job,idx,title,start_ms,end_ms,payload,points,status,updated) VALUES(?,?,?,?,?,?,?,?,'queued',?)", params![format!("seg_{}", token(8)), id, i as i64, s["title"].as_str(), s["start_ms"].as_i64(), s["end_ms"].as_i64(), s["payload"].to_string(), s["points"].as_i64(), now()])?; }
        tx.execute("UPDATE quotes SET job=? WHERE id=?", [&id, qid])?; tx.execute("DELETE FROM wxdraft WHERE project=?", [&q.0])?; /* 点头开拍了，就不再是手机上的草稿 */ tx.commit()?; (id, skipped)
    };
    a.wake.notify_one(); Ok(Json(json!({"id": job.0, "existing": false, "skipped": job.1})))
}

/// 同一个模型平常一段要多久：看最近做完的 20 段
pub(crate) fn usual(a: &App, model: &str, kind: &str) -> Option<i64> { let l: Vec<i64> = a.db().prepare("SELECT s.updated-j.created FROM jobs j CROSS JOIN segments s ON s.job=j.id WHERE j.model=? AND (j.kind=? OR (?='video' AND j.kind IN ('redo','trial'))) AND +s.status='done' AND s.external!='' ORDER BY j.created DESC LIMIT 20").and_then(|mut q| q.query_map([model, kind, kind], |r| r.get(0))?.collect()).ok()?; let mut l = l; l.sort(); l.get(l.len() / 2).copied() }
/// 模型编号 → 给人看的名字；模型服务已经下架的就显示编号
pub(crate) fn called(a: &App, id: &str) -> String { if id == "preview" { return "分镜预演".into() } a.kv("relay_models")["list"].as_array().and_then(|l| l.iter().find(|m| m["id"] == id)?["name"].as_str().map(String::from)).unwrap_or_else(|| id.into()) }
/// 模型编号换成名字
pub fn names(a: &App) -> impl Fn(&str) -> String { let l: HashMap<String, String> = a.kv("relay_models")["list"].as_array().map(|l| l.iter().filter_map(|m| Some((m["id"].as_str()?.to_string(), m["name"].as_str()?.to_string()))).collect()).unwrap_or_default(); move |id| if id == "preview" { "分镜预演".into() } else { l.get(id).cloned().unwrap_or_else(|| id.into()) } }
/// 和这个模型同名的所有编号，加上名字本身：画图的任务单里记的是名字
pub fn same(a: &App, id: &str) -> Vec<String> { let name = names(a)(id); let mut o: Vec<String> = a.kv("relay_models")["list"].as_array().into_iter().flatten().filter(|m| m["name"] == name.as_str()).filter_map(|m| m["id"].as_str().map(String::from)).collect(); o.extend([id.to_string(), name]); o }
/// 管理员替人停下还在排队的一段，积分照常退回
pub fn stop_queued(a: &App, seg: &str) -> R<bool> { let st: Option<String> = a.db().query_row("SELECT status FROM segments WHERE id=?", [seg], |r| r.get(0)).optional()?; Ok(st.as_deref() == Some("queued") && finish(a, seg, "cancelled", "管理员停下了", "", "")?) }
pub fn view(a: &App, user: &str, id: &str) -> R<Value> {
    let db = a.db();
    let mut j = db.query_row("SELECT id,project,kind,model,parent,parent_idx,spec,points,created FROM jobs WHERE id=? AND user=?", [id, user], |r| Ok(json!({"id": r.get::<_, String>(0)?, "project": r.get::<_, String>(1)?, "kind": r.get::<_, String>(2)?, "model": r.get::<_, String>(3)?, "parent": r.get::<_, Option<String>>(4)?, "parent_idx": r.get::<_, Option<i64>>(5)?, "spec": serde_json::from_str::<Value>(&r.get::<_, String>(6)?).unwrap_or_default(), "points": r.get::<_, i64>(7)?, "created": r.get::<_, i64>(8)?}))).optional()?.ok_or_else(gone)?;
    let mut q = db.prepare("SELECT idx,title,start_ms,end_ms,status,error,asset,candidate,takes,points,note,payload,external FROM segments WHERE job=? ORDER BY idx")?;
    let s: Vec<Value> = q.query_map([id], |r| { let p: Value = serde_json::from_str(&r.get::<_, String>(11)?).unwrap_or_default(); let e = r.get::<_, String>(5)?; Ok(json!({"idx": r.get::<_, i64>(0)?, "title": r.get::<_, String>(1)?, "start_ms": r.get::<_, i64>(2)?, "end_ms": r.get::<_, i64>(3)?, "status": r.get::<_, String>(4)?, "error": if p["entry"] == true { hush(&e, p["refs"].as_array().is_some_and(|l| !l.is_empty())) } else { e.clone() }, "unsure": relay::in_doubt(&e), "asset": r.get::<_, String>(6)?, "candidate": r.get::<_, String>(7)?, "takes": serde_json::from_str::<Value>(&r.get::<_, String>(8)?).unwrap_or_default(), "points": r.get::<_, i64>(9)?, "note": r.get::<_, String>(10)?, "shots": p["shots"], "refs": p["refs"], "target": p["target"], "loose": p["loose"] == true, "prompt": own_words(&p), "pick": p["easy"]["pick"], "external": r.get::<_, String>(12)?})) })?.collect::<Result<_, _>>()?;
    // 以前的记录里另记着一笔模型服务收了多少，和扣的积分是两个数，不再给人看
    let mut s = s; if let Some(o) = j["spec"].as_object_mut() { o.remove("provider"); } for x in &mut s { x["note"] = json!(x["note"].as_str().unwrap_or("").split('　').filter(|n| !n.trim().starts_with("扣减")).collect::<Vec<_>>().join("　")) }
    let c = |x: &str| s.iter().filter(|v| v["status"] == x).count(); let done = c("done"); let bad = c("failed") + c("cancelled"); let left = s.len() - done - bad;
    j["status"] = json!(if left > 0 { "running" } else if bad == 0 { "done" } else if done > 0 { "partial" } else { "failed" }); j["done"] = json!(done); j["failed"] = json!(bad); j["active"] = json!(left); j["segments"] = json!(s); drop(q); drop(db); j["model_id"] = j["model"].clone(); if left > 0 { j["usual_ms"] = json!(usual(a, j["model"].as_str().unwrap_or(""), j["kind"].as_str().unwrap_or(""))) } j["model"] = json!(called(a, j["model_id"].as_str().unwrap_or(""))); Ok(j)
}
pub async fn get(u: User, State(a): State<S>, P(id): P<String>) -> R { Ok(Json(view(&a, &u.id, &id)?)) }
pub async fn list(u: User, State(a): State<S>, P(id): P<String>) -> R { a.project(&u, &id)?; let ids: Vec<String> = { let db = a.db(); let mut q = db.prepare("SELECT id FROM jobs WHERE project=? AND user=? ORDER BY created DESC LIMIT 60")?; q.query_map([&id, &u.id], |r| r.get(0))?.collect::<Result<_, _>>()? }; Ok(Json(json!(ids.iter().map(|i| view(&a, &u.id, i)).collect::<R<Vec<_>>>()?))) }

/// 结束一段。只有第一次有效：重复回调、轮询和取消同时到达时不会重复退积分。
/// 只有还在排队的才取消得了：查的时候在排队、动手时已经交出去的，照样算没取消
fn finish(a: &App, seg: &str, status: &str, error: &str, asset: &str, note: &str) -> R<bool> { let mut db = a.db(); let tx = db.transaction()?; let ok = finish_in(&tx, seg, status, error, asset, note)?; tx.commit()?; Ok(ok) }
fn finish_in(tx: &Connection, seg: &str, status: &str, error: &str, asset: &str, note: &str) -> anyhow::Result<bool> {
    if tx.execute("UPDATE segments SET status=?,error=?,asset=?,note=?,updated=? WHERE id=? AND status NOT IN ('done','failed','cancelled') AND (?1<>'cancelled' OR status='queued')", params![status, error, asset, note, now(), seg])? == 0 { return Ok(false) }
    // 退回的写明是哪一笔：抄当初扣积分时写的那句；一单里有好几段的，再写是哪一段
    let (points, user, kind, parent, idx, what, born): (i64, String, String, Option<String>, Option<i64>, String, i64) = tx.query_row("SELECT s.points,j.user,j.kind,j.parent,j.parent_idx,coalesce((SELECT reason FROM ledger WHERE ref=j.id),s.title)||CASE WHEN (SELECT count(*) FROM segments x WHERE x.job=j.id)>1 THEN '，'||s.title ELSE '' END,j.created FROM segments s JOIN jobs j ON j.id=s.job WHERE s.id=?", [seg], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?)))?;
    if status != "done" && points > 0 && tx.execute("INSERT OR IGNORE INTO ledger(user,delta,reason,ref,at,born) VALUES(?,?,?,?,?,?)", params![user, points, format!("{}：{what}", if status == "cancelled" { "取消退回" } else { "没做成退回" }), format!("refund-{seg}"), now(), born])? == 1 { tx.execute("UPDATE users SET points=points+? WHERE id=?", params![points, user])?; }
    if status == "done" && kind == "redo" {
        // 原来那一段没拍成、或者片子被删了，没有旧片可比：做好了直接用上。有旧片的先放着，等人比过再换
        let (p, i) = (parent.as_deref().unwrap_or(""), idx.unwrap_or(-1)); if tx.execute("UPDATE segments SET asset=?1,was=CASE WHEN status='done' THEN was ELSE status END,why=CASE WHEN status='done' THEN why ELSE error END,status='done',error='' WHERE job=?2 AND idx=?3 AND asset='' AND status IN ('done','failed','cancelled')", params![asset, p, i])? == 0 { shelve(tx, p, i, asset)? }
    }
    Ok(true)
}
/// 换上新的候选片。原来那个候选还没有采用的，收进这一段的其它版本里：那也是花了钱的，不能丢
fn shelve(db: &Connection, job: &str, idx: i64, new: &str) -> anyhow::Result<()> {
    let Some((old, takes)) = db.query_row("SELECT candidate,takes FROM segments WHERE job=? AND idx=?", params![job, idx], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))).optional()? else { return Ok(()) };
    let mut l: Vec<String> = serde_json::from_str(&takes).unwrap_or_default(); if !old.is_empty() && old != new && !l.contains(&old) { l.insert(0, old) }
    db.execute("UPDATE segments SET candidate=?,takes=? WHERE job=? AND idx=?", params![new, json!(l).to_string(), job, idx])?; Ok(())
}
pub async fn cancel(u: User, State(a): State<S>, P(id): P<String>) -> R {
    view(&a, &u.id, &id)?; let list: Vec<(String, String, String)> = { let db = a.db(); let mut q = db.prepare("SELECT id,status,external FROM segments WHERE job=? AND status IN ('queued','running','submitting')")?; q.query_map([&id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?.collect::<Result<_, _>>()? }; let (mut ok, mut kept) = (0, 0);
    for (s, st, ext) in list {
        // 模型服务没有取消接口：已经交出去的继续跟踪，不谎报取消
        let _ = ext; if st == "queued" && finish(&a, &s, "cancelled", "已取消", "", "")? { ok += 1 } else { kept += 1 }
    }
    Ok(Json(json!({"cancelled": ok, "kept": kept})))
}
/// 已经有结果的
const OVER: [&str; 3] = ["done", "failed", "cancelled"];
const STILL: &str = "这一段还在做，等它有了结果再来。";
/// 采用重做的新片（旧片留在历史里），或恢复某个旧片
pub async fn adopt(u: User, State(a): State<S>, P((id, idx)): P<(String, i64)>, Json(b): Json<Value>) -> R {
    let j = view(&a, &u.id, &id)?; if !j["segments"].as_array().unwrap().iter().any(|s| s["idx"] == idx) { return Err(gone()) } let want = b["asset"].as_str().unwrap_or("");
    if b["discard"] == true { shelve(&a.db(), &id, idx, "")?; return Ok(Json(json!({"ok": true}))) }
    // 看和改在一次锁里：开着两个页面同时换，哪个版本都不会漏掉。还在做的不换：换了就没有人再去等它，花了钱的那一段就丢了
    {
        let mut db = a.db(); let tx = db.transaction()?; let (old, cand, takes, st): (String, String, String, String) = tx.query_row("SELECT asset,candidate,takes,status FROM segments WHERE job=? AND idx=?", params![id, idx], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?;
        let mut takes: Vec<String> = serde_json::from_str(&takes).unwrap_or_default(); if want.is_empty() || cand != want && !takes.iter().any(|t| t == want) { return Err(bad("找不到这个版本。")) } if !OVER.contains(&st.as_str()) { return Err(err(409, "busy", STILL, json!({}))) }
        takes.retain(|t| t != want); if !old.is_empty() { takes.insert(0, old) } tx.execute("UPDATE segments SET asset=?1,candidate=CASE WHEN candidate=?1 THEN '' ELSE candidate END,takes=?2,status='done',error='' WHERE job=?3 AND idx=?4", params![want, json!(takes).to_string(), id, idx])?; tx.commit()?;
    }
    let clip = format!("{id}-{idx}"); let ms = meta(&a, want)["ms"].as_i64().unwrap_or(0);
    let p = a.edit(&u.id, j["project"].as_str().unwrap(), |d| if let Some(c) = d.timeline.iter_mut().find(|c| c.id == clip) { if !c.asset.is_empty() { c.prev.insert(0, c.asset.clone()) } c.prev.retain(|x| x != want); c.asset = want.into(); let slot = c.end_ms - c.start_ms; if c.out_ms == 0 { c.out_ms = slot } crate::media::reach(c, ms); if ms > 0 { c.out_ms = c.out_ms.min(ms.max(slot)) } })?;
    Ok(Json(p.view()))
}
pub fn meta(a: &App, id: &str) -> Value { a.db().query_row("SELECT meta FROM assets WHERE id=?", [id], |r| r.get::<_, String>(0)).optional().ok().flatten().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or(Value::Null) }
/// 新手版从别处带来的一整段，照它自己的长度排一格。画幅和这部片不一样的（另存时换过），记下来
pub(crate) fn whole(a: &App, d: &Doc, asset: &str) -> Clip {
    let m = meta(a, asset); let ms = m["ms"].as_i64().filter(|x| *x > 0).unwrap_or(d.duration_ms);
    let fill = d.aspect.split_once(':').and_then(|(x, y)| Some((x.parse::<f64>().ok()?, y.parse::<f64>().ok()?))).zip(m["w"].as_f64().zip(m["h"].as_f64())).is_some_and(|((x, y), (w, h))| (w * y / (h * x) - 1.0).abs() > 0.1);
    Clip { id: "came-0".into(), title: d.title.clone(), end_ms: ms, out_ms: ms, asset: asset.into(), transition: "cut".into(), fill, ..Default::default() }
}
/// 自动粗剪：按分场时间排，不管哪段先完成；缺的段留空位并标出来
pub async fn rough_cut(u: User, State(a): State<S>, P(id): P<String>, Json(b): Json<Value>) -> R {
    // 新手版：排进来的这一次就是成片。连同这时拍好的最新一次是哪个一起记下：以后又拍好了新的，页面才换过去；挑了旧的，不会一刷新又变回最新的
    let last = || -> R<String> { Ok(a.db().query_row("SELECT j.id FROM jobs j JOIN segments s ON s.job=j.id WHERE j.project=? AND j.kind='video' AND +s.status='done' AND s.asset!='' ORDER BY j.created DESC LIMIT 1", [&id], |r| r.get(0)).optional()?.unwrap_or_default()) };
    // 另存来的那一段不是在这一份里拍的，没有生成记录：挑回它，照它自己的长度排进去
    if b["came"] == true {
        let d = a.project(&u, &id)?.doc; if d.level != "entry" || d.film.came.is_empty() { return Err(gone()) } let (c, last) = (whole(&a, &d, &d.film.came), last()?);
        let p = a.edit(&u.id, &id, |d| { d.timeline = vec![c]; d.audio.subs.clear(); (d.film.job, d.film.last) = (String::new(), last) })?; return Ok(Json(p.view()))
    }
    let j = view(&a, &u.id, b["job_id"].as_str().unwrap_or(""))?; if j["project"] != id.as_str() || j["kind"] != "video" { return Err(gone()) }
    let mut v: Vec<Clip> = j["segments"].as_array().unwrap().iter().map(|s| { let (st, e) = (s["start_ms"].as_i64().unwrap(), s["end_ms"].as_i64().unwrap()); Clip { id: format!("{}-{}", j["id"].as_str().unwrap(), s["idx"]), title: s["title"].as_str().unwrap().into(), start_ms: st, end_ms: e, asset: s["asset"].as_str().unwrap().into(), job_id: j["id"].as_str().unwrap().into(), in_ms: 0, out_ms: e - st, transition: "cut".into(), ..Default::default() } }).collect();
    // 只补空位：粗剪之后才做完的片段填进去，已有的切点和顺序不动
    if b["fill"] == true { let p = a.edit(&u.id, &id, |d| for c in d.timeline.iter_mut().filter(|c| c.asset.is_empty()) { if let Some(n) = v.iter().find(|n| n.id == c.id) { c.asset = n.asset.clone() } })?; return Ok(Json(p.view())) }
    v.sort_by_key(|c| c.start_ms); let (job, last) = (j["id"].as_str().unwrap().to_string(), last()?); // 以前另存来的片子没有记下带过来的是哪一段：排着的那一格没有生成编号，就是它，换掉之前记下
    let p = a.edit(&u.id, &id, |d| { let old = d.timeline.iter().find(|c| c.job_id.is_empty() && !c.asset.is_empty()).map(|c| c.asset.clone()).unwrap_or_default(); d.timeline = v; d.audio.subs.clear(); if d.level == "entry" { (d.film.job, d.film.last) = (job, last); if d.film.came.is_empty() { d.film.came = old } } })?; Ok(Json(p.view()))
}

// ---------------------------------------------------------------- 执行
/// 这一步没有走完。Over：不用再做了，给人看的原因。Later：不是这一段的毛病（数据库写不进去、成品一时取不下来），过这么多毫秒再来
pub enum No { Over(String), Later(i64) }
impl From<String> for No { fn from(e: String) -> Self { No::Over(e) } }
/// 正要处理的一段。at：上一次改状态是什么时候，在做的就是交出去的时候
pub struct Seg { pub id: String, st: String, pub pl: Value, ext: String, pub user: String, pub project: String, title: String, at: i64 }
impl Seg {
    /// 分镜预演：本机合成，不经过模型服务
    fn local(&self) -> bool { self.pl["doc"].is_object() }
    fn key(&self) -> String { if self.local() { format!("local{}", self.id) } else { self.id.clone() } }
    fn model(&self) -> String { self.pl["request"]["model"].as_str().unwrap_or("").into() }
    /// 带着什么图去的，是不是新手版：没拍成的时候，要看这个才知道上游说的是哪一样
    fn sent(&self) -> relay::Sent { relay::Sent { with: match self.pl["request"]["mode"].as_str() { Some("image_to_video" | "first_last_frame") => relay::With::Ends, Some("text_to_video") | None => relay::With::Words, _ => relay::With::Refs }, entry: self.pl["entry"] == true, plain: self.pl["plain"] == true } }
}
/// 一个模型同时能交几张。模型服务给每个模型都定了上限，多出来的它不收：先交 most 张，都收了就隔几秒多交一张，说满了再退回来，歇的时间一次比一次长
struct Room { most: i64, grow: i64, hold: i64, wait: i64 }
impl Default for Room { fn default() -> Self { Room { most: 3, grow: 0, hold: 0, wait: Self::REST } } }
impl Room {
    const REST: i64 = 60_000;
    /// 已经有 n 张在做，还能不能再交一张
    fn open(&mut self, n: i64, t: i64) -> bool {
        if t < self.hold { return false } if n < self.most { return true } if self.grow == 0 { self.grow = t + 3000 } if t < self.grow { return false }
        self.most = n + 1; self.grow = t + 3000; true
    }
    /// 有一张没有收，别的还有 others 张在做。一张都没有在做（名额被别处占着），或者嫌请求太频繁的，先都别交
    fn full(&mut self, others: i64, hasty: bool, t: i64) { self.most = others.max(1); self.grow = t + self.wait; if others == 0 || hasty { self.hold = self.grow } self.wait = (self.wait * 2).min(300_000) }
}
/// 执行这边记在内存里的，重启以后从头来。next：哪一段最早什么时候再看；tries：没问到、没取到的次数；rooms：每个模型的名额
#[derive(Default)] struct Desk { next: HashMap<String, i64>, tries: HashMap<String, relay::Tries>, rooms: HashMap<String, Room> }
impl Desk {
    /// 这一轮处理哪几段。held：正有人管着的
    fn pick(&mut self, rows: Vec<Seg>, held: &HashSet<String>, t: i64) -> Vec<Seg> {
        { let ids: HashSet<&str> = rows.iter().map(|r| r.id.as_str()).collect(); self.next.retain(|k, x| t < *x && ids.contains(k.as_str())); self.tries.retain(|k, _| ids.contains(k.as_str())); }
        let mut n: HashMap<(String, String), i64> = HashMap::new(); let mut local = held.iter().any(|x| x.starts_with("local")); let (mut go, mut wait) = (vec![], vec![]);
        for r in rows {
            let out = held.contains(&r.key()); if !r.local() && (out || r.st != "queued") { *n.entry((r.model(), r.user.clone())).or_default() += 1 } if out || self.next.contains_key(&r.id) { continue }
            if r.local() { if !local { local = true; go.push(r) } } else if r.st == "queued" { wait.push(r) }
            // 等结果的六秒问一次；停机前正在交、还没有下文的，三秒看一次。不隔开的话，每看完一次就会叫醒自己再看，一直空转
            else { self.next.insert(r.id.clone(), t + if r.st == "running" { 6000 } else { 3000 }); go.push(r) }
        }
        // 排着的轮流来，谁在做的少谁先：一个人的八十张不会挡住别人的一张
        while !wait.is_empty() {
            let i = (0..wait.len()).min_by_key(|i| (n.get(&(wait[*i].model(), wait[*i].user.clone())).copied().unwrap_or(0), *i)).unwrap(); let m = wait[i].model();
            if !self.rooms.entry(m.clone()).or_default().open(n.iter().filter(|x| x.0.0 == m).map(|x| x.1).sum(), t) { wait.retain(|r| r.model() != m); continue }
            let r = wait.remove(i); *n.entry((m, r.user.clone())).or_default() += 1; go.push(r)
        }
        go
    }
}
fn active(a: &App) -> Vec<Seg> { let db = a.db(); db.prepare("SELECT s.id,s.status,s.payload,s.external,j.user,j.project,s.title,s.updated FROM segments s JOIN jobs j ON j.id=s.job WHERE s.status IN ('queued','running','submitting') ORDER BY j.created,s.idx").and_then(|mut q| q.query_map([], |r| Ok(Seg { id: r.get(0)?, st: r.get(1)?, pl: serde_json::from_str(&r.get::<_, String>(2)?).unwrap_or_default(), ext: r.get(3)?, user: r.get(4)?, project: r.get(5)?, title: r.get(6)?, at: r.get(7)? }))?.collect()).unwrap_or_default() }
pub async fn worker(a: S) {
    // 重启后：本机合成重新排队；停机那一刻正在提交的，存过底的拿原来的编号去问（relay::resume），没存过底的说不准收没收单，不能重发
    let cut: Vec<String> = a.db().prepare("SELECT id FROM segments WHERE status IN ('submitting','unknown') AND id NOT IN (SELECT key FROM sent)").and_then(|mut q| q.query_map([], |r| r.get(0))?.collect()).unwrap_or_default(); for s in cut { let _ = finish(&a, &s, "failed", UNSURE, "", ""); }
    { let db = a.db(); let _ = db.execute("UPDATE segments SET status='queued' WHERE status='running' AND external=''", []);  let _ = db.execute("UPDATE exports SET status='queued' WHERE status='running'", []); }
    let busy: Arc<Mutex<HashSet<String>>> = Default::default(); let desk: Arc<Mutex<Desk>> = Default::default();
    loop {
        // 先看谁正有人管着，再取单子：反过来的话，刚交出去的那一段会按老样子（还在排队）再交一遍
        let held = busy.lock().unwrap().clone(); let rows = active(&a); let go = desk.lock().unwrap().pick(rows, &held, now());
        for r in go {
            busy.lock().unwrap().insert(r.key()); let (a, busy, desk) = (a.clone(), busy.clone(), desk.clone());
            tokio::spawn(async move {
                let later = match step(&a, &desk, &r).await { Ok(()) => 0, Err(No::Later(ms)) => ms, Err(No::Over(e)) => if finish(&a, &r.id, "failed", &e, "", "").is_ok() { 0 } else { 5000 } };
                if later > 0 { desk.lock().unwrap().next.insert(r.id.clone(), now() + later); } busy.lock().unwrap().remove(&r.key()); a.wake.notify_one();
            });
        }
        crate::api::run_exports(&a, &busy);
        let _ = tokio::time::timeout(Duration::from_secs(3), a.wake.notified()).await;
    }
}
/// 改状态，只有还停在 from 的才改；返回改成了没有。排队时写着的原因跟着清掉。数据库写不进去的（磁盘满了）过几秒再来
fn set(a: &App, id: &str, from: &str, to: &str, ext: &str) -> Result<bool, No> { a.db().execute("UPDATE segments SET status=?,external=?,updated=?,error='' WHERE id=? AND status=?", params![to, ext, now(), id, from]).map(|n| n == 1).map_err(|e| { tracing::warn!("任务的状态没有存上：{e}"); No::Later(5000) }) }
/// 一定要写上的：模型服务已经收下的任务号丢了，这一单就找不回来了
async fn put(a: &App, id: &str, from: &str, to: &str, ext: &str) { while set(a, id, from, to, ext).is_err() { tokio::time::sleep(Duration::from_secs(5)).await } }
async fn step(a: &S, desk: &Mutex<Desk>, r: &Seg) -> Result<(), No> {
    let (id, pl) = (r.id.as_str(), &r.pl);
    if r.local() {
        if !set(a, id, &r.st, "running", "")? { return Ok(()) }
        let d: Doc = serde_json::from_value(pl["doc"].clone()).map_err(|e| e.to_string())?; let ids: Vec<String> = serde_json::from_value(pl["shots"].clone()).map_err(|e| e.to_string())?;
        let aid = format!("ast_{}", token(10)); let file = a.dir.join("assets").join(format!("{aid}.mp4"));
        media::animatic(a, &d, &ids, pl["res"].as_str().unwrap_or("720p"), &file).await.map_err(|e| e.to_string())?; let info = media::examine(&file, |i| i["video"] == true).await.map_err(|e| e.0)?;
        return store(a, r, "clip", vec![media::Made { id: aid, file, info }], 0).await;
    }
    let kind = if pl["image"] == true { "image" } else { "clip" };
    if r.st == "queued" {
        // 先原样写一遍试试：磁盘满了写不进去的时候，不能往外交
        if !set(a, id, "queued", "queued", "")? { return Ok(()) }
        // 临时链接在提交前才做，排队再久也不会过期。做链接的时候还算排着队：照样能取消，这时候重启也是从头再来
        let mut b = pl["request"].clone(); let mut urls = vec![]; if let Some(t) = crate::polish::write(a, r).await? { b["prompt"] = json!(t) } for x in pl["refs"].as_array().into_iter().flatten() { let f = media::file_of(a, x[0].as_str().unwrap_or("")).ok_or_else(|| "参考图找不到了，请重新选择。".to_string())?; urls.push(relay::share(a, &f).await?) }
        if b["mode"] == "image_to_video" { b["image_url"] = json!(urls[0]) } else if !urls.is_empty() { b["image_urls"] = json!(urls) }
        if !set(a, id, "queued", "submitting", "")? { return Ok(()) }
        let o = match relay::book(a, pl["path"].as_str().unwrap_or(""), &b, id) { Ok(o) => o, Err(_) => { if relay::answer(a, id).is_none() { put(a, id, "submitting", "queued", "").await } return Err(No::Later(5000)) } };
        return match relay::place(a, o).await { Ok(t) => { desk.lock().unwrap().rooms.entry(r.model()).or_default().wait = Room::REST; put(a, id, "submitting", "running", &t).await; waits(a, &r.model(), ""); Ok(()) } Err(e) if relay::busy(&e) => Err(turned(a, desk, r, e).await), Err(e) if relay::down(&e) => Err(away(a, r, e).await), Err(e) => Err(relay::learn(a, &r.model(), e, r.sent()).into()) };
    }
    // 上次停机时正在交的：等它把原来那一单问回来
    if r.st == "submitting" { return match relay::answer(a, id) { Some(Some(Ok(t))) => { put(a, id, "submitting", "running", &t).await; Ok(()) } Some(Some(Err(e))) if relay::busy(&e) => Err(turned(a, desk, r, e).await), Some(Some(Err(e))) if relay::down(&e) => Err(away(a, r, e).await), Some(Some(Err(e))) => Err(relay::learn(a, &r.model(), e, r.sent()).into()), Some(None) => Ok(()), None => Err(No::Over(UNSURE.into())) } }
    let t = relay::check(a, &r.ext).await;
    let bad = match &t { Task::Bad(e) => return Err(relay::learn(a, &r.model(), e.clone(), r.sent()).into()), Task::Done { urls, .. } => { if kind == "clip" { relay::fine(a, &r.model(), r.pl["request"]["resolution"].as_str().unwrap_or(""), r.sent()) } match bring(a, urls, kind).await { Ok((l, miss)) => return store(a, r, kind, l, miss).await, Err(bad) => bad } } _ => false };
    // 做好了、也扣了积分，只是一时取不下来：隔一会儿再取，一次比一次久
    let mut d = desk.lock().unwrap(); let k = d.tries.entry(id.into()).or_default();
    match k.look(&t, bad, r.at, &r.ext) { Some(e) => Err(e.into()), None if matches!(t, Task::Done { .. }) => Err(No::Later(k.pause())), None => Ok(()) }
}
/// 模型服务说忙，这一单它没有收，也没有扣：放回去接着排，这个模型先少交几张。三十次都不收的才算没成
async fn turned(a: &App, desk: &Mutex<Desk>, r: &Seg, e: String) -> No {
    let n: i64 = a.db().query_row("SELECT count(*) FROM segments WHERE id<>? AND status IN ('submitting','running') AND json_extract(payload,'$.request.model')=?", [&r.id, &r.model()], |x| x.get(0)).unwrap_or(0);
    desk.lock().unwrap().rooms.entry(r.model()).or_default().full(n, relay::hasty(&e), now()); if relay::refused(a, &r.id) > 30 { return No::Over(e) } put(a, &r.id, "submitting", "queued", "").await;
    waits(a, &r.model(), if relay::hasty(&e) { "请求太频繁，先歇一会儿，到时候自己会接着交。" } else { "这个模型同时在做的满了，先排着，空出来就交。一直轮不到的话，请管理员到模型服务后台看看有没有待确认的记录。" }); No::Later(0)
}
/// 模型服务一时连不上：这一单根本没有发出去，也没有扣。放回去排着，隔一会儿再交，一次比一次久；连着二十次（十几分钟）都连不上才算没成
async fn away(a: &App, r: &Seg, e: String) -> No {
    let n = relay::refused(a, &r.id); if n > 20 { return No::Over(e) } put(a, &r.id, "submitting", "queued", "").await;
    waits(a, &r.model(), "模型服务暂时连不上，这一单还没有发出去。隔一会儿自己会再交，不用重新下单。"); No::Later((5000i64 << (n - 1).clamp(0, 4)).min(60_000))
}
/// 为什么还在排队，写给等的人看：同一个模型排着的都写上。轮到了，set 会清掉
fn waits(a: &App, model: &str, why: &str) { if let Err(e) = a.db().execute("UPDATE segments SET error=?1 WHERE status='queued' AND error<>?1 AND json_extract(payload,'$.request.model')=?2", params![why, model]) { tracing::warn!("排队的原因没有写上：{e}") } }
/// 取回成品，返回能用的和没取回来的张数。有的生图模型一次给好几张（Midjourney 给 4 张，钱是一起算的）：同时取，各取一分半钟，取不到的隔几秒再试。
/// 只有一个的，这一次取不到就过会儿再来。一个都没有的返回 Err，里面说的是不是“取回来了但打不开”
async fn bring(a: &App, urls: &[String], kind: &str) -> Result<(Vec<media::Made>, usize), bool> {
    let mut want: Vec<&String> = vec![]; for u in urls { if !want.contains(&u) && (want.is_empty() || kind == "image" && want.len() < 8) { want.push(u) } } let (dir, alone) = (a.dir.join("assets"), want.len() == 1);
    let one = async |u: &String| {
        let id = format!("ast_{}", token(10)); let (mut n, end) = (1, tokio::time::Instant::now() + Duration::from_secs(90));
        let file = loop {
            let get = relay::fetch(a, u, &dir, &id, kind); if alone { break get.await.map_err(|_| false)? }
            match tokio::time::timeout_at(end, get).await { Ok(Ok(f)) => break f, Ok(Err(_)) => {} Err(_) => { let _ = std::fs::remove_file(dir.join(format!(".part-{id}"))); return Err(false) } }
            n *= 2; let next = tokio::time::Instant::now() + Duration::from_secs(n); if next >= end { return Err(false) } tokio::time::sleep_until(next).await
        };
        let info = media::examine(&file, |i| i["video"] == true).await.map_err(|e| e.1)?; Ok(media::Made { id, file, info })
    };
    let (mut ok, mut bad) = (vec![], true); for r in futures_util::future::join_all(want.iter().map(|u| one(u))).await { match r { Ok(m) => ok.push(m), Err(b) => bad &= b } } let miss = want.len() - ok.len(); if ok.is_empty() { Err(bad) } else { Ok((ok, miss)) }
}
/// 入库、结清这一段、挂到镜头上，一次写完：要么都成，要么都没有，过一会儿重来
async fn store(a: &S, r: &Seg, kind: &str, l: Vec<media::Made>, miss: usize) -> Result<(), No> {
    let mut note = vec![]; let black = if kind == "clip" { media::black_frames(&l[0].file).await } else { String::new() }; if !black.is_empty() { note.push(format!("发现黑帧：{black}")) } if miss > 0 { note.push(format!("另外 {miss} 张没有取回来")) }
    let write = || -> R<bool> {
        let mut db = a.db(); let tx = db.transaction()?; if !finish_in(&tx, &r.id, "done", "", &l[0].id, &note.join("　"))? { return Ok(false) }
        for (i, m) in l.iter().enumerate() { m.keep(&tx, &r.user, &r.project, kind, &if i == 0 { r.title.clone() } else { format!("{} · 备选 {}", r.title, i + 1) })? }
        if l.len() > 1 { tx.execute("UPDATE segments SET takes=? WHERE id=?", params![json!(l[1..].iter().map(|m| &m.id).collect::<Vec<_>>()).to_string(), r.id])?; }
        if !hang(&tx, &r.user, &r.project, &r.pl["target"], &l[0].id)? { tx.execute("UPDATE segments SET payload=json_set(payload,'$.loose',json('true')) WHERE id=?", [&r.id])?; } tx.commit()?; Ok(true)
    };
    match write() { Ok(true) => { if kind == "clip" && r.pl["entry"] == true { crate::mini::arrived(a, &r.user, &l[0].id) } Ok(()) } x => { l.iter().for_each(media::Made::drop_file); if x.is_ok() { Ok(()) } else { Err(No::Later(60_000)) } } }
}
/// 批量画的图做好就挂上去；这期间用户自己放了图、确认了原来那张的不覆盖，重新排过分镜、已经不是那一镜的也不挂，图在素材里。该挂没挂上的返回 false
fn hang(db: &Connection, user: &str, project: &str, t: &Value, aid: &str) -> anyhow::Result<bool> {
    if t["fill"] != true { return Ok(true) } let Ok(Some(mut p)) = film_in(db, user, project, true) else { return Ok(false) }; if !still_it(&p.doc, t) { return Ok(false) } let d = &mut p.doc;
    let hit = match t["type"].as_str() {
        Some("still") => d.shots.iter_mut().find(|s| t["shot_id"] == s.id.as_str() && (s.still.is_empty() || t["was"] == s.still.as_str() && !kept(s, t))).map(|s| { if !s.still.is_empty() { let o = s.still.clone(); s.still_prev.insert(0, o) } s.still = aid.into(); s.still_ok = false }),
        Some("scene") if t["part"].as_str().unwrap_or("").trim().is_empty() => d.scenes.iter().position(|s| t["scene_id"] == s.id.as_str() && s.place.asset.is_empty()).map(|i| { let me = d.scenes[i].clone(); for (k, s) in d.scenes.iter_mut().enumerate() { if k == i { s.place.asset = aid.into() } else if s.place.asset.is_empty() && plan::same_place(s, &me) { plan::share_place(s, aid, &me) } } }), _ => None, // 同一处的几场共用这一张
    };
    if hit.is_some() { save_in(db, &mut p)? } Ok(hit.is_some())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::app::tests::{app, relay, until};
    /// 一段正在做的片子，花了 1 积分
    fn seed(a: &S, user: &str, project: &str, seg: &str, st: &str, ext: &str) {
        let pl = json!({"image": true, "path": "/v1/images/generations", "request": {"model": "m", "prompt": "p"}, "refs": [], "cost": 1}); let db = a.db(); let job = format!("job_{seg}");
        db.execute("INSERT INTO jobs VALUES(?,?,?,?,?,'image','m',NULL,NULL,'{}',1,?)", params![job, project, user, format!("q_{seg}"), job, now()]).unwrap(); db.execute("INSERT INTO ledger(user,delta,reason,ref,at) VALUES(?,-1,'t',?,?)", params![user, job, now()]).unwrap(); db.execute("UPDATE users SET points=points-1 WHERE id=?", [user]).unwrap();
        db.execute("INSERT INTO segments(id,job,idx,title,start_ms,end_ms,payload,points,status,external,updated) VALUES(?,?,0,'t',0,1000,?,1,?,?,?)", params![seg, job, pl.to_string(), st, ext, now()]).unwrap();
    }
    /// 报价以后模型被关掉：不下单，不扣积分，说得出是哪一个；影片里选着的那个不在了也说得出。模型服务收多少只有管理员看得到
    #[tokio::test] async fn a_model_shut_after_the_quote_takes_no_order() {
        let (a, dir) = app(); let v = |id: &str| json!({"id": id, "name": id.to_uppercase(), "modality": "video", "params_schema": {"modes": ["t2v", "omni_ref"], "resolution": ["720p"], "duration": ["4s", "15s"], "ref_limits": {"image": 9}}, "managed_config": {"videoBillingMode": "per_request", "pricePerRequestByResolution": {"720p": 12}}}); let pic = json!({"id": "pic", "name": "Pic", "modality": "image", "params_schema": {"resolution": ["1k", "2k", "4k"]}, "managed_config": {"creditCost": 1, "priceMatrix": {"default": {"1k": 4, "2k": 6, "4k": 8}}}});
        crate::app::tests::relay_set(&a, "127.0.0.1:9".parse().unwrap(), json!([v("one"), v("two"), pic])); let boss = create_user(&a, "boss", "12345678", true, true).unwrap(); let u = create_user(&a, "mei", "12345678", false, false).unwrap(); let me = |id: &String, admin: bool| User { id: id.clone(), name: "x".into(), admin, points: 1000 };
        let mut d = Doc::blank(); crate::story::graded(&mut d, "entry", "清晨的海边，浪花一层层拍在礁石上").unwrap(); d.video_type = "film".into(); d.medium = "live".into(); d.style_id = "hollywood".into(); d.duration_ms = 10_000; d.shots[0].end_ms = 10_000; d.model = "one".into(); let p = new_project(&a.db(), &u, &d).unwrap().id;
        let ask = async || quote(me(&u, false), State(a.clone()), Json(json!({"project_id": p, "model": "one"}))).await; let order = async |q: &Value, n: &str| create(me(&u, false), State(a.clone()), Json(json!({"quote_id": q["id"], "request_id": format!("request-{n}"), "confirmed": true}))).await; let points = || a.db().query_row("SELECT points FROM users WHERE id=?", [&u], |r| r.get::<_, i64>(0)).unwrap();
        let q = ask().await.unwrap().0; assert_eq!(q["points"], 12); let had = points(); let id = order(&q, "1").await.unwrap().0["id"].as_str().unwrap().to_string(); assert_eq!(points(), had - 12); a.db().execute("UPDATE segments SET note='扣减 12 积分　换过一次线路'", []).unwrap();
        let j = view(&a, &u, &id).unwrap(); assert_eq!((j["spec"].get("provider"), &j["points"], &j["segments"][0]["note"]), (None, &json!(12), &json!("换过一次线路"))); a.db().execute("UPDATE segments SET status='done'", []).unwrap();
        let q = ask().await.unwrap().0; let had = points(); let mut c = a.kv("relay"); c["off"] = json!(["one"]); a.set_kv("relay", &c).unwrap(); let e = order(&q, "2").await.unwrap_err(); assert_eq!((e.0.as_u16(), &e.1["code"], points()), (409, &json!("quote_stale"), had)); assert!(e.1["error"].as_str().unwrap().contains("ONE 关掉了，请换一个模型"), "{}", e.1["error"]);
        let e = ask().await.unwrap_err(); assert_eq!(e.1["code"], "model_gone"); assert!(e.1["error"].as_str().unwrap().contains("ONE")); let v = models(me(&u, false), State(a.clone()), P(p.clone()), Query(HashMap::new())).await.unwrap().0; assert_eq!((&v["gone"], v["models"].as_array().unwrap().len()), (&json!({"name": "ONE", "why": "关掉了"}), 1));
        // 图片写的是真会画的那一档和它的价
        let l = image_models(me(&boss, true), State(a.clone())).await.unwrap().0; assert_eq!((&l[0]["tiers"], &l[0]["cost"]), (&json!(["1k"]), &json!("每张 4 积分"))); assert_eq!(image_models(me(&u, false), State(a.clone())).await.unwrap().0[0]["cost"], "每张 4 积分"); let _ = std::fs::remove_dir_all(dir);
    }
    /// 挑模型时说的价：按这部片子会分成的几段算，和报价单上的对得上；只给管理员看。清晰度没标价的那一档不出现，限制照会用的那一档说
    #[tokio::test] async fn the_price_beside_a_model_is_the_one_on_the_quote() {
        let (a, dir) = app(); let secs = |per: f64| (4..=15).map(|n| (format!("{n}s"), json!({"720p": n as f64 * per, "480p": n as f64}))).collect::<serde_json::Map<_, _>>(); let v = |id: &str, res: Value, c: Value| json!({"id": id, "name": id, "modality": "video", "params_schema": {"modes": ["t2v", "omni_ref"], "resolution": res, "duration": ["4s", "15s"], "ref_limits": {"image": 9}}, "managed_pricing": {"base_points": 1}, "managed_config": c});
        crate::app::tests::relay_set(&a, "127.0.0.1:9".parse().unwrap(), json!([v("sec", json!(["480p", "720p"]), json!({"creditCost": 1, "priceMatrix": secs(3.4)})), v("piece", json!(["720p"]), json!({"videoBillingMode": "per_request", "pricePerRequestByResolution": {"720p": 110}})), v("short", json!(["720p"]), json!({"creditCost": 1, "priceMatrix": {"4s": {"720p": 8}, "5s": {"720p": 10}}}))]));
        let u = create_user(&a, "boss", "12345678", true, true).unwrap(); let me = |admin: bool| User { id: u.clone(), name: "boss".into(), admin, points: 1000 }; let mut d = Doc::blank(); crate::story::graded(&mut d, "entry", "清晨的海边，浪花一层层拍在礁石上").unwrap(); d.video_type = "film".into(); d.medium = "live".into(); d.style_id = "hollywood".into(); d.duration_ms = 10_000; d.shots[0].end_ms = 10_000;
        let p = new_project(&a.db(), &u, &d).unwrap().id; let save = |d: &Doc| { a.db().execute("UPDATE projects SET doc=? WHERE id=?", params![serde_json::to_string(d).unwrap(), p]).unwrap(); };
        let list = async |admin: bool| models(me(admin), State(a.clone()), P(p.clone()), Query(HashMap::new())).await.unwrap().0; let of = |v: &Value, id: &str| v["models"].as_array().unwrap().iter().find(|m| m["id"] == id).cloned().unwrap();
        let v = list(true).await; assert_eq!((&of(&v, "sec")["cost"], &of(&v, "piece")["cost"]), (&json!({"all": 34, "each": 3.4, "by": "秒"}), &json!({"all": 110, "each": 110.0, "by": "条"}))); let s = of(&v, "short"); assert_eq!((&s["usable"], &s["cost"]), (&json!(false), &json!({"all": null, "each": 2.0, "by": "秒"}))); assert!(s["limit"].as_str().unwrap().contains("单次最长 5 秒"), "{}", s["limit"]);
        for id in ["sec", "piece"] { let q = quote(me(true), State(a.clone()), Json(json!({"project_id": p, "model": id, "tier": "720p"}))).await.unwrap().0; assert_eq!(q["points"], of(&v, id)["cost"]["all"]) }
        d.resolution = "480p".into(); save(&d); assert_eq!(of(&list(true).await, "sec")["cost"], json!({"all": 10, "each": 1.0, "by": "秒"}));
        // 重做一段按原来那一单的清晰度算，不按影片现在选的；没有这一档的，写明按哪一档
        let v = models(me(true), State(a.clone()), P(p.clone()), Query(HashMap::from([("tier".to_string(), "720p".to_string())]))).await.unwrap().0; let s = of(&v, "sec"); assert_eq!((&s["cost"]["all"], &s["tier"], &v["ask"]), (&json!(34), &json!("720p"), &json!("720p"))); let v = list(true).await; assert_eq!((&of(&v, "sec")["tier"], &of(&v, "piece")["tier"], &v["ask"]), (&json!("480p"), &json!("720p"), &json!("480p")));
        let v = list(false).await; assert_eq!((&of(&v, "sec")["cost"]["all"], &v["shut"]), (&json!(10), &json!(0))); assert_eq!([worth(Some(28.8), 1), worth(Some(0.2), 1), worth(Some(60.0), 1), worth(None, 45), worth(Some(0.0), 0)], [29, 1, 60, 45, 1]); let _ = std::fs::remove_dir_all(dir);
    }
    /// 新手版：一次生成整段。放了人物图、环境图就照着它们拍，人物在前、环境在后；没放就照文字拍。放不下的、接不了的模型直接说原因
    #[tokio::test] async fn the_novice_version_films_in_one_go() {
        let (a, dir) = app(); std::fs::create_dir_all(dir.join("lib")).unwrap(); for n in ["a", "b", "c"] { std::fs::write(dir.join("lib").join(format!("{n}.jpg")), "").unwrap() }
        let model = async |modes: &[&str], pics: u64| { crate::app::tests::relay_set(&a, "127.0.0.1:9".parse().unwrap(), json!([{"id": "v", "name": "V", "modality": "video", "params_schema": {"duration": ["4s", "45s"], "modes": modes, "resolution": ["480p"], "ref_limits": {"image": pics}}, "managed_pricing": {"base_points": 1}}])); relay::videos(&a).await.remove(0) };
        let u = create_user(&a, "boss", "12345678", true, true).unwrap(); let me = || User { id: u.clone(), name: "boss".into(), admin: true, points: 1000 }; let mut d = easy(&[], ""); d.ask = "小周把最后一个饭团递给阿宁".into(); d.words = vec!["feel".into(), "emotion.ease.1".into(), "face.gaze.2".into()]; d.duration_ms = 30_000; plan::easy(&mut d); d.shots[0].still = "lib:a".into();
        let m = model(&["t2v", "i2v", "keyframe", "omni_ref"], 9).await; let segs = segments(&d, &m).unwrap(); assert_eq!((segs.len(), segs[0].1, segs[0].2, segs[0].3.clone()), (1, 0, 30_000, vec!["S01-H01".to_string()]));
        let ask = |d: &Doc, m: &Model, plain: bool| payload(&a, d, m, &["S01-H01".to_string()], 0, 30_000, "480p", plain).map(|v| (v["request"]["mode"].as_str().unwrap().to_string(), v["refs"].as_array().unwrap().iter().map(|r| format!("{} {}", r[0].as_str().unwrap(), r[1].as_str().unwrap())).collect::<Vec<_>>().join("｜"), v["request"]["prompt"].as_str().unwrap().to_string(), v["easy"].clone()));
        // 没放图：只有文字。勾的提示、有没有台词都写进去，目录里没有的编号不认
        let (mode, refs, t, e) = ask(&d, &m, false).unwrap(); assert_eq!((mode.as_str(), refs.as_str()), ("text_to_video", "")); assert!(t.starts_with("拍一部 30 秒的打斗片段，真人实拍的电影画面，") && t.contains("\n\n小周把最后一个饭团递给阿宁\n\n画面里要有：") && t.ends_with("没有台词，人物不开口说话。") && !t.contains("参考图"), "{t}"); assert_eq!((e["ask"].as_str().unwrap(), e["intro"].as_str().unwrap(), e["lines"].as_array().unwrap().len()), ("小周把最后一个饭团递给阿宁", "", 0));
        let b = e["brief"].as_str().unwrap(); for x in ["视频类型：打斗片段", "片长：30 秒", "画幅：横屏 16:9", "视频模型：V", "用户写的故事：\n小周把最后一个饭团递给阿宁", "- 释然：", "- 目光停留：", "台词：没有"] { assert!(b.contains(x), "{x}\n{b}") } assert!(!b.contains("参考图"), "{b}");
        // 放了图：人物在前，环境在后；跟模型说清楚哪张是谁。选了只用文字的不带
        let full = { let mut d = d.clone(); let p = easy(&["lib:a", "lib:b"], "lib:c"); (d.actors, d.scenes) = (p.actors, p.scenes); d.talk = Talk { on: true, text: "人物 1：快跑！\n\n 人物 2：你先走 ".into() }; d }; let (mode, refs, t, e) = ask(&full, &m, false).unwrap(); assert_eq!((mode.as_str(), refs.as_str()), ("multi_ref", "lib:a 人物 1｜lib:b 人物 2｜lib:c 环境"));
        assert!(t.starts_with("第 1 张参考图 @图1 是人物 1，全片保持这个长相和服装。\n第 2 张参考图 @图2 是人物 2") && t.contains("第 3 张参考图 @图3 是故事发生的地方") && t.ends_with("台词照原样说，一个字不改：\n人物 1：快跑！\n人物 2：你先走"), "{t}"); assert!(e["brief"].as_str().unwrap().contains("参考图：@图1 是人物 1；@图2 是人物 2；@图3 是环境") && t.starts_with(e["intro"].as_str().unwrap())); assert_eq!(e["lines"], json!([["人物 1", "快跑！"], ["人物 2", "你先走"]])); assert_eq!(ask(&full, &m, true).unwrap().0, "text_to_video");
        // 带货的先带商品图；换成别的视频就不带它
        { let mut d = full.clone(); d.goods = "lib:b".into(); d.video_type = "commerce".into(); let (_, refs, t, e) = ask(&d, &m, false).unwrap(); assert!(refs.starts_with("lib:b 商品｜lib:a 人物 1｜") && t.starts_with("第 1 张参考图 @图1 是这条片子要卖的商品，") && e["brief"].as_str().unwrap().contains("参考图：@图1 是商品；@图2 是人物 1"), "{refs}\n{t}"); d.video_type = "film".into(); assert!(!ask(&d, &m, false).unwrap().1.contains("商品")); }
        // 接不了的说得出为什么；挑模型的时候也是这个说法，点不了
        let one = easy(&["lib:a"], ""); let mut none = one.clone(); none.actors.clear();
        for (modes, n, d, why) in [(vec!["t2v", "i2v", "keyframe"], 2, &one, "带不了图"), (vec!["omni_ref"], 9, &none, "要照着图才能拍"), (vec!["i2v", "keyframe"], 2, &one, "现在用不了"), (vec!["t2v", "omni_ref"], 3, &easy(&["lib:a", "lib:b", "lib:a"], "lib:c"), "最多带 3 张图，现在放了 4 张")] {
            let m = model(&modes, n).await; let e = ask(d, &m, false).unwrap_err(); assert!(e.starts_with(&format!("V {why}")), "{e}"); let p = new_project(&a.db(), &u, d).unwrap().id; let l = models(me(), State(a.clone()), P(p.clone()), Query(HashMap::new())).await.unwrap().0; let v = &l["models"][0]; assert!(v["usable"] == false && v["recommended"] == false && v["limit"].as_str().unwrap().starts_with(why), "{v}");
            let e = quote(me(), State(a.clone()), Json(json!({"project_id": p, "model": "v"}))).await.unwrap_err(); assert!(e.1["error"].as_str().unwrap().contains(why), "{}", e.1);
        }
        // 新手版没有要画的图：不报价
        let p = new_project(&a.db(), &u, &d).unwrap().id; assert!(quote(me(), State(a.clone()), Json(json!({"kind": "image", "project_id": p, "target": {"type": "still", "shot_id": "S01-H01"}}))).await.unwrap_err().1["error"].as_str().unwrap().contains("新手版没有要画的图"));
        // 一次放不下：说清楚，不拆段
        d.duration_ms = 60_000; plan::easy(&mut d); let e = segments(&d, &m).unwrap_err(); assert!(e.contains("新手版一次生成整段") && e.contains("45 秒"), "{e}"); let _ = std::fs::remove_dir_all(dir);
    }
    /// 确认生成以后，先请文本模型改写，再交给视频模型：发出去的是改写过的；用户那边从报价到成片都只看到自己写的；后台看得到改成了什么。不多收积分
    #[tokio::test] async fn a_novice_story_is_polished_before_it_is_filmed() {
        let (a, dir) = app(); std::fs::create_dir_all(dir.join("lib")).unwrap(); let films = json!([{"id": "gpt-old", "name": "GPT 旧", "modality": "text"}, {"id": "gpt-6.3-astra", "name": "GPT-6.3 Astra", "modality": "text"}, {"id": "v", "name": "V", "modality": "video", "params_schema": {"duration": ["4s", "45s"], "modes": ["t2v", "omni_ref"], "resolution": ["480p"], "ref_limits": {"image": 9}}, "managed_config": {"videoBillingMode": "per_request", "pricePerRequestByResolution": {"480p": 60}}, "managed_pricing": {"base_points": 1}}]);
        const NEW: &str = "雨夜，两个黑影在屋顶对峙。\n镜头1，0-4秒：低机位推近，一人蹬地前冲。\n镜头2，4-10秒：侧踢命中，水花炸开，对手撞碎水箱。@图7 @图 1"; fn says(t: &str) -> Value { json!({"choices": [{"message": {"content": json!({"prompt": t}).to_string()}}]}) }
        let got = relay(&a, films, |k, _| if k.starts_with("txt-") { (200, says(NEW)) } else { (202, json!({"id": "t1", "status": "processing"})) }).await;
        let u = create_user(&a, "mei", "12345678", false, false).unwrap(); a.db().execute("UPDATE users SET points=1000", []).unwrap(); let me = || User { id: u.clone(), name: "mei".into(), admin: false, points: 1000 }; let mut d = easy(&[], ""); d.ask = "两个蒙面人在屋顶打架".into(); d.words = vec!["impact.force.2".into()]; d.talk = Talk { on: true, text: "甲：你走不掉了。".into() }; let p = new_project(&a.db(), &u, &d).unwrap().id;
        let order = async |n: &str| { let q = quote(me(), State(a.clone()), Json(json!({"project_id": p, "model": "v"}))).await.unwrap().0; let j = create(me(), State(a.clone()), Json(json!({"quote_id": q["id"], "request_id": format!("request-{n}"), "confirmed": true}))).await.unwrap().0; (q, j["id"].as_str().unwrap().to_string()) }; let sent = |what: &str| got.lock().unwrap().iter().filter(|x| !x.0.is_empty() && x.0.starts_with("txt-") == (what == "text")).map(|x| serde_json::from_str::<Value>(&x.1).unwrap()).collect::<Vec<_>>();
        let (q, j) = order("one").await; let w = tokio::spawn(worker(a.clone())); until(30, || row_of(&a, &j).0 == "running").await; w.abort(); let l = sent("film"); assert_eq!((l.len(), sent("text").len()), (1, 1));
        // 被“太忙”挡回来、服务重启过，再交的时候用改好的那一份：不再请人改一遍，一个字不差
        let again = active(&a).remove(0); assert_eq!((crate::polish::write(&a, &again).await.ok().flatten().map(|t| json!(t)), sent("text").len()), (Some(l[0]["prompt"].clone()), 1));
        let t = l[0]["prompt"].as_str().unwrap(); assert!(t.starts_with("雨夜，两个黑影在屋顶对峙。") && !t.contains("@图") && t.contains("甲：你走不掉了。"), "多出来的图号去掉，漏掉的台词补上：{t}"); let x = &sent("text")[0]; assert_eq!(x["model"], "gpt-6.3-astra"); assert!(x["messages"][1]["content"].as_str().unwrap().contains("两个蒙面人在屋顶打架") && x["messages"][1]["content"].as_str().unwrap().contains("- 冲击波："));
        // 他看到的：报价、这一单、影片里，都没有改写过的话，也没有拼上去的开头
        let v = get(me(), State(a.clone()), P(j.clone())).await.unwrap().0; assert_eq!((&q["segments"][0]["prompt"], &v["segments"][0]["prompt"]), (&json!("两个蒙面人在屋顶打架"), &json!("两个蒙面人在屋顶打架"))); let all = [q.to_string(), v.to_string(), a.project(&me(), &p).unwrap().view().to_string(), crate::api::derived(me(), State(a.clone()), P(p.clone())).await.unwrap().0.to_string()].join(""); for no in ["黑影", "润色", "拍一部", "gpt-6.3", "画面里要有"] { assert!(!all.contains(no), "{no}") }
        assert_eq!(a.db().query_row("SELECT points FROM users WHERE id=?", [&u], |r| r.get::<_, i64>(0)).unwrap(), 940);
        // 后台：他写的、发出去的、谁改的，都在这一条里
        let seg: String = a.db().query_row("SELECT id FROM segments WHERE job=?", [&j], |r| r.get(0)).unwrap(); let r = crate::admin::record(crate::staff::Desk(User { admin: true, ..me() }), State(a.clone()), P(seg)).await.unwrap().0; assert_eq!((&r["asked"], &r["polish"]["by"]), (&json!("两个蒙面人在屋顶打架"), &json!("GPT-6.3 Astra"))); assert!(r["prompt"].as_str().unwrap().contains("两个黑影"), "{}", r["prompt"]);
        // 新手版没有“只重做这一段”：助手这么要的，也是再拍一次整片，在“成片”里看得到
        a.db().execute("UPDATE segments SET status='done' WHERE job=?", [&j]).unwrap(); let q = quote(me(), State(a.clone()), Json(json!({"project_id": p, "model": "v", "redo": {"job_id": j, "idx": 0}, "only": "S01-H01"}))).await.unwrap().0; let k = create(me(), State(a.clone()), Json(json!({"quote_id": q["id"], "request_id": "request-again", "confirmed": true}))).await.unwrap().0; let kind: (String, Option<String>) = a.db().query_row("SELECT kind,parent FROM jobs WHERE id=?", [k["id"].as_str().unwrap()], |r| Ok((r.get(0)?, r.get(1)?))).unwrap(); assert_eq!((kind.0.as_str(), kind.1.unwrap_or_default().as_str()), ("video", "")); let _ = std::fs::remove_dir_all(dir);
    }
    /// 文本模型没回话、回的不能用、设置里关掉了：都照他写的拼好的那份拍，不让他等着，也不说
    #[tokio::test] async fn a_novice_film_goes_ahead_without_the_polish() {
        type Say = fn(&str, usize) -> (u16, Value); fn film(k: &str, text: (u16, Value)) -> (u16, Value) { if k.starts_with("txt-") { text } else { (202, json!({"id": "t1", "status": "processing"})) } } let text = json!(null);
        let cases: [(&str, Value, Say); 5] = [("no", text.clone(), |k, _| film(k, (500, json!({"error": {"code": 5012, "message": "x"}})))), ("odd", text.clone(), |k, _| film(k, (200, json!({"choices": [{"message": {"content": "抱歉，我不能帮你写这个。"}}]})))), ("refuse", text.clone(), |k, _| film(k, (200, json!({"choices": [{"message": {"content": "{\"prompt\": \"抱歉，这个故事我写不了。请换一个，把时间、地点、人物和他们在做什么都写清楚，我再来帮你改。\"}"}}]})))), ("short", text, |k, _| film(k, (200, json!({"choices": [{"message": {"content": "{\"prompt\": \"打架\"}"}}]})))), ("off", json!("off"), |k, _| film(k, (200, json!({}))))];
        for (n, conf, says) in cases {
            let (a, _dir) = app(); let films = json!([{"id": "gpt-old", "name": "GPT 旧", "modality": "text"}, {"id": "v", "name": "V", "modality": "video", "params_schema": {"duration": ["4s", "45s"], "modes": ["t2v"], "resolution": ["480p"]}, "managed_pricing": {"base_points": 1}}]); let got = relay(&a, films, says).await;
            let mut c = a.kv("relay"); c["text"] = json!("gpt-old"); c["polish"] = conf; a.set_kv("relay", &c).unwrap(); let (u, p) = easy_film(&a, &[], ""); let me = || User { id: u.clone(), name: "boss".into(), admin: true, points: 1000 }; let q = quote(me(), State(a.clone()), Json(json!({"project_id": p, "model": "v"}))).await.unwrap().0; let _ = create(me(), State(a.clone()), Json(json!({"quote_id": q["id"], "request_id": "request-1", "confirmed": true}))).await.unwrap(); let w = tokio::spawn(worker(a.clone()));
            let film = || got.lock().unwrap().iter().find(|x| !x.0.is_empty() && !x.0.starts_with("txt-")).map(|x| serde_json::from_str::<Value>(&x.1).unwrap()["prompt"].as_str().unwrap().to_string()); until(30, || film().is_some()).await; w.abort(); let t = film().unwrap(); assert!(t.starts_with("拍一部 10 秒的打斗片段") && t.contains("海边日出"), "{n} {t}"); assert_eq!(got.lock().unwrap().iter().any(|x| x.0.starts_with("txt-")), n != "off", "{n}");
        }
    }
    /// 文本模型一时忙：不拿原话去拍，过一会儿再问；问成了用改好的，后台那一条也写成了。一直忙的，问够几次才照原话拍
    #[tokio::test] async fn a_busy_writer_is_asked_again() {
        type Say = fn(&str, usize) -> (u16, Value); fn film() -> (u16, Value) { (202, json!({"id": "t1", "status": "processing"})) } fn full() -> (u16, Value) { (429, json!({"error": {"code": 5005, "message": "full"}})) }
        // 照真的模型服务来：同一个编号再去，还回来的还是那句“太忙”，换了编号才真的再问
        let cases: [(Say, usize, bool); 2] = [(|k, _| if !k.starts_with("txt-") { film() } else if !k.ends_with("-r2") { full() } else { (200, json!({"choices": [{"message": {"content": json!({"prompt": "雨夜，两个黑影在屋顶对峙，水光映着霓虹。\n镜头1，0-10秒：低机位推近，一人侧踢命中，对手撞碎水箱。"}).to_string()}}]})) }, 3, true), (|k, _| if k.starts_with("txt-") { full() } else { film() }, 3, false)];
        for (says, times, good) in cases {
            let (a, dir) = app(); let films = json!([{"id": "gpt-old", "name": "GPT 旧", "modality": "text"}, {"id": "v", "name": "V", "modality": "video", "params_schema": {"duration": ["4s", "45s"], "modes": ["t2v"], "resolution": ["480p"]}, "managed_pricing": {"base_points": 1}}]); let got = relay(&a, films, says).await;
            let mut c = a.kv("relay"); c["text"] = json!("gpt-old"); a.set_kv("relay", &c).unwrap(); let (u, p) = easy_film(&a, &[], ""); let me = || User { id: u.clone(), name: "boss".into(), admin: true, points: 1000 }; let q = quote(me(), State(a.clone()), Json(json!({"project_id": p, "model": "v"}))).await.unwrap().0; let _ = create(me(), State(a.clone()), Json(json!({"quote_id": q["id"], "request_id": "request-1", "confirmed": true}))).await.unwrap(); let w = tokio::spawn(worker(a.clone()));
            let sent = |text: bool| got.lock().unwrap().iter().filter(|x| !x.0.is_empty() && x.0.starts_with("txt-") == text).map(|x| x.1.clone()).collect::<Vec<_>>(); until(40, || !sent(false).is_empty()).await; w.abort(); assert_eq!((sent(true).len(), sent(false).len()), (times, 1)); assert_eq!(sent(false)[0].contains("两个黑影"), good, "{}", sent(false)[0]);
            let st: String = a.db().query_row("SELECT group_concat(status) FROM calls WHERE id LIKE 'txt-%'", [], |r| r.get(0)).unwrap(); assert_eq!(st, if good { "done" } else { "failed" }); { let l = got.lock().unwrap(); let k: Vec<&str> = l.iter().map(|x| x.0.as_str()).filter(|k| k.starts_with("txt-")).collect(); assert_eq!(k, [k[0].to_string(), format!("{}-r1", k[0]), format!("{}-r2", k[0])]); } let _ = std::fs::remove_dir_all(dir);
        }
    }
    /// 没拍成的原因给用户看：没过审的说没过审，模型服务附的原话不给（里面可能有改写出来的词）；说不准扣没扣的原样留着。以前放的首帧图挪到环境图那一格；故事里引号里有话的，不说“不开口”
    #[test] fn what_a_novice_is_told() {
        assert_eq!(["生成失败，请查看生成记录或联系管理员。（内容审核未通过：命中敏感词“黑衣人蹬地前冲”）积分已退回。", "没有做成：参数不合（field \"prompt\"）", "这个模型现在带不了图。把图去掉，或者换一个模型。"].map(|e| hush(e, false)), ["内容没有通过审核，改一改再试。积分已退回。", "没有做成：参数不合", "这个模型现在带不了图。把图去掉，或者换一个模型。"]);
        assert_eq!(hush("没有通过：内容未通过安全审核，请调整提示词或参考素材。积分已退回。", true), "内容没有通过审核，可能是图，也可能是故事。换一张图，或者改一改故事再试。积分已退回。");
        let old = |frames: Value| { let mut v = serde_json::to_value(easy(&[], "")).unwrap(); v["frames"] = frames; Doc::read(&v.to_string()).unwrap().scenes[0].place.asset.clone() }; assert_eq!([old(json!({"first": "lib:a", "last": "lib:b"})), old(json!({"first": "", "last": "lib:b"})), old(json!(null))], ["lib:a", "lib:b", ""]); { let mut v = serde_json::to_value(easy(&[], "lib:c")).unwrap(); v["frames"] = json!({"first": "lib:a", "last": ""}); assert_eq!(Doc::read(&v.to_string()).unwrap().scenes[0].place.asset, "lib:c", "已经放了环境图的不动"); }
        let mut d = easy(&["lib:a", "lib:b", "lib:a"], ""); d.ask = "父亲推开门，对女儿说：“回家吧。”女儿扑进他怀里".into(); assert!(plan::entry_text(&d).ends_with("人物只说故事里引号里的话，照原样说。")); assert_eq!(["action", "commerce", "talk"].map(|k| { d.video_type = k.into(); plan::easy_pics(&d).len() }), [3, 2, 1]);
    }
    /// 目录里写着能做、模型却不收的：头一次没拍成就记住。清晰度少几档，不能只照文字拍的不给选；收不了参考图的，新手版不再给它放图；模型服务那边改过、过了一天、重新存过设置，就不算数
    #[tokio::test] async fn what_a_model_refused_once_is_not_offered_again() {
        let (a, dir) = app(); let card = |res: Value| json!([{"id": "k", "name": "K", "modality": "video", "params_schema": {"duration": ["4s", "45s"], "modes": ["t2v", "i2v", "keyframe", "omni_ref"], "resolution": res, "ref_limits": {"image": 9}}, "managed_config": {"videoBillingMode": "per_request", "pricePerRequestByResolution": {"480p": "60", "1080p": "120"}}}]); let set = |res: Value| crate::app::tests::relay_set(&a, "127.0.0.1:9".parse().unwrap(), card(res)); set(json!(["1080p", "480p"]));
        let k = async || { let m = relay::videos(&a).await.remove(0); (m.id.clone(), m.tiers.join(" "), m.first, m.has("t2v")) }; assert_eq!(k().await, ("k".into(), "480p 1080p".into(), false, true));
        // 发出去的：没有图、有图；learn 回的是给人看的那一句，member 是成员看到的
        let sent = |with: relay::With| relay::Sent { with, entry: true, plain: false }; let (bare, pics) = (sent(relay::With::Words), sent(relay::With::Refs)); let other = |s: relay::Sent| relay::Sent { entry: false, ..s }; let learn = |e: &str, s: relay::Sent| relay::learn(&a, "k", format!("模型服务：生成失败，请查看生成记录或联系管理员。（{e}）"), s); let member = |e: &str| crate::calm::say(e, false, true); let clean = || a.set_kv("relay_lessons", &Value::Null).unwrap();
        // 别的毛病原样还回去，什么都不记；没带图的，不说它收不了图
        assert_eq!(relay::learn(&a, "k", "模型服务：上游忙".into(), bare), "模型服务：上游忙"); assert_eq!(relay::learn(&a, "gone", "必须提供首帧".into(), bare), "必须提供首帧"); assert!(learn("Kling 4.5 仅支持独立首尾帧，不支持普通参考素材", bare).contains("普通参考素材")); assert!(a.kv("relay_lessons").is_null());
        let e = learn("该模型未开放 480p 分辨率，可选：720p、1080p", bare); assert_eq!(e, "没有通过：这个模型现在拍不了 480p，只能拍 1080p。换一档清晰度再拍。"); assert_eq!(member(&e), "这个模型现在拍不了 480p，只能拍 1080p。换一档清晰度再拍。"); assert_eq!(k().await, ("k".into(), "1080p".into(), false, true));
        const NEED: &str = "plugin x@1.0.13 hook buildSubmitRequest failed: Error: 该模型必须提供首帧，请填写 first_frame 或上传首帧 at videoPayload (x.js:455:13(743))"; let e = learn(NEED, bare); assert_eq!(member(&e), "这个模型不能只照文字拍。换一个模型再拍。"); assert_eq!(k().await, ("k".into(), "1080p".into(), true, false));
        // 记着的过了一天就再试一次；模型服务那边改过这张卡片的，从头再认
        let old = |keys: &[&str], h: i64| { let mut l = a.kv("relay_lessons"); for x in keys { l["k"][format!("{x}_at")] = json!(now() - h * 3_600_000) } a.set_kv("relay_lessons", &l).unwrap() }; old(&["first", "tiers"], 25); assert_eq!(k().await, ("k".into(), "480p 1080p".into(), false, true)); old(&["first", "tiers"], 0); assert!(k().await.2);
        // 新记一条，过了一天的那条不能跟着又活过来；先前的版本只记了一个总的时间，也认
        old(&["first"], 25); let _ = learn("该模型未开放 480p 分辨率，可选：720p、1080p", bare); assert_eq!(k().await, ("k".into(), "1080p".into(), false, true)); let mut l = a.kv("relay_lessons"); l["k"] = json!({"of": l["k"]["of"], "first": true, "at": now()}); a.set_kv("relay_lessons", &l).unwrap(); assert!(k().await.2); l["k"]["at"] = json!(now() - 25 * 3_600_000); a.set_kv("relay_lessons", &l).unwrap(); assert!(!k().await.2); set(json!(["720p", "1080p"])); assert_eq!(k().await, ("k".into(), "720p 1080p".into(), false, true));
        // 说暂时停用的：十分钟里不列出来，选着它的说正在维护。模型名字里带点的、中文多一个“已”字的都认；说的是账号、别的功能，或者隔着一句话的，不算
        for raw in ["Model kling-4.5 is temporarily disabled. Please try again later", "该模型已暂时停用，请更换模型", "所选模型暂时停用"] { clean(); assert_eq!(member(&learn(raw, bare)), "这个模型暂时停用了。换一个模型再拍。", "{raw}") } for raw in ["Audio generation is temporarily disabled for this request", "您的账号已暂时停用部分功能", "This model is fine. Uploads are temporarily disabled"] { clean(); assert!(learn(raw, bare).contains(raw), "{raw}"); assert!(a.kv("relay_lessons").is_null(), "{raw}") } clean();
        assert_eq!(member(&learn("Model 所选模型 is temporarily disabled. Please try again later", bare)), "这个模型暂时停用了。换一个模型再拍。"); assert_eq!(k().await.0, "preview"); let (l, c) = relay::shelf(&a).await; assert_eq!(relay::missing(&l, &c, "k"), "正在维护");
        let mut l = a.kv("relay_lessons"); l["k"]["nap"] = json!(now() - 1); a.set_kv("relay_lessons", &l).unwrap(); assert_eq!(k().await.0, "k");
        // 目录里只写着 480p，它只收别的：换清晰度没有用，让人换模型
        set(json!(["480p"])); assert_eq!(learn("该模型未开放 480p 分辨率，可选：720p、1080p", bare), "没有通过：这个模型现在拍不了 480p。换一个模型再拍。"); assert_eq!(k().await.0, "preview");
        // 带着人物图、环境图去的，它说没有首帧、不支持参考素材：收不了参考图。以后新手版不给它放图，只按文字拍；别的档位、工作室照旧，不会悄悄把画好的分镜图丢在外面
        set(json!(["480p", "1080p"])); let can = async || { let m = relay::videos(&a).await.remove(0); [0, 1, 4].map(|n| takes(n, &m).unwrap_or_else(|e| Box::leak(e.into_boxed_str()))) }; let gap = async || relay::get(User { id: "u".into(), name: "boss".into(), admin: true, points: 0 }, State(a.clone())).await.unwrap().0["models"][0]["gap"].as_str().unwrap_or("").to_string();
        clean(); assert_eq!(can().await, ["text_to_video", "multi_ref", "multi_ref"]); const OFF: &str = "带不了图。把图去掉，或换一个模型。"; const DEAD: &str = "现在用不了。换一个模型。";
        for raw in [NEED, "Kling 4.5 仅支持独立首尾帧，不支持普通参考素材"] { clean(); assert_eq!(member(&learn(raw, pics)), "这个模型现在带不了图。把图去掉，或者换一个模型。"); assert_eq!(can().await, ["text_to_video", OFF, OFF]); let m = relay::videos(&a).await.remove(0); assert!(m.mode == "multi" && m.has("omni_ref") && m.has("i2v") && m.has("keyframe") && m.has("t2v")) }
        // 图去掉了又说要首帧：新手版两头都不行，直说用不了，不叫人来回转；设置里说得出为什么
        assert_eq!(member(&learn(NEED, bare)), "这个模型现在用不了。换一个模型再拍。"); assert_eq!(can().await, [DEAD, DEAD, DEAD]); assert!(gap().await.contains("要有首帧图才收，也收不了参考图，新手版先用不了它"), "{}", gap().await); assert_eq!(k().await.0, "k");
        // 后来真的拍成了，对不上的那几条划掉
        relay::fine(&a, "k", "1080p", pics); assert_eq!(can().await, ["要照着图才能拍。放一张人物图或环境图，或换一个模型。", "multi_ref", "multi_ref"]); relay::fine(&a, "k", "1080p", bare); assert_eq!(can().await[0], "text_to_video"); let _ = learn("该模型未开放 480p 分辨率，可选：1080p", bare); relay::fine(&a, "k", "1080p", bare); assert_eq!(k().await.1, "1080p"); relay::fine(&a, "k", "480p", bare); assert_eq!(k().await.1, "480p 1080p"); relay::fine(&a, "none", "480p", bare);
        // 别的档位带着参考图去的，说没有首帧：只是不收参考图，不能因此不让别人只用文字拍
        for raw in [NEED, "Kling 4.5 仅支持独立首尾帧，不支持普通参考素材"] { clean(); assert_eq!(member(&learn(raw, other(pics))), "这个模型现在收不了参考图。换一个模型再拍。"); assert_eq!(k().await, ("k".into(), "480p 1080p".into(), false, true)) }
        // 又说只收 1080p、又说停用：给管理员看的只说停用，时间也是十分钟
        let _ = learn("该模型未开放 480p 分辨率，可选：1080p", bare); let _ = learn("所选模型暂时停用", bare); let g = gap().await; assert!(g.contains("暂时停用") && g.contains("十分钟") && !g.contains("1080p"), "{g}");
        // 只会照文字拍的，说要首帧：没有别的路了，直说用不了；不能只照文字拍的，又说收不了参考图，也一样
        let modes = |l: Value| { let mut c = card(json!(["1080p"])); c[0]["params_schema"]["modes"] = l; clean(); crate::app::tests::relay_set(&a, "127.0.0.1:9".parse().unwrap(), c) }; modes(json!(["t2v", "i2v"])); assert_eq!(member(&learn(NEED, bare)), "这个模型现在用不了。换一个模型再拍。"); assert_eq!(can().await, [DEAD, DEAD, DEAD]); assert_eq!(k().await.0, "k"); modes(json!(["t2v", "omni_ref"])); assert!(member(&learn(NEED, other(bare))).contains("先画好分镜图"));
        modes(json!(["omni_ref"])); assert_eq!(member(&learn(NEED, pics)), "这个模型现在用不了。换一个模型再拍。"); assert_eq!(can().await, [DEAD, DEAD, DEAD]); modes(json!(["t2v"])); let _ = learn(NEED, bare); assert_eq!(k().await.0, "preview");
        set(json!(["1080p"]));
        // 别的档位没有“首帧”这一格：说的是分镜图
        clean(); assert!(member(&learn(NEED, other(bare))).contains("给这一段的头一镜画好分镜图")); clean(); assert_eq!(member(&learn(NEED, relay::Sent { plain: true, ..other(bare) })), "这个模型不能只用文字拍。关掉“只用文字”，或者换一个模型。"); clean(); assert_eq!(member(&learn(NEED, other(sent(relay::With::Ends)))), "这个模型现在收不了分镜图。换一个模型再拍。");
        // 说不准扣没扣积分的：要求照样记着，那句“先别重做”不能换掉
        clean(); let raw = relay::lost("模型服务说没有拍成：该模型未开放 480p 分辨率，可选：1080p。", "t9"); assert_eq!(relay::learn(&a, "k", raw.clone(), bare), raw); assert!(!a.kv("relay_lessons").is_null());
        // 两单同时退回来，一单说清晰度，一单说首帧：两样都记着
        clean(); set(json!(["480p", "1080p"])); std::thread::scope(|t| { for _ in 0..8 { t.spawn(|| learn("该模型未开放 480p 分辨率，可选：1080p", bare)); t.spawn(|| learn(NEED, bare)); } }); assert_eq!(k().await, ("k".into(), "1080p".into(), true, false)); let _ = std::fs::remove_dir_all(dir);
    }
    /// 真的交一单：没拍成的原因里说了它收什么，用户看到的是照着能改的话，下次挑模型就不列那一档；积分退回
    #[tokio::test] async fn a_refusal_is_told_plainly_and_remembered() {
        let (a, dir) = app(); let _got = relay(&a, kling(), |k, _| if k.is_empty() { (502, json!({"id": "t1", "status": "failed", "error_code": 5001, "error": {"code": 5001, "message": "该模型未开放 480p 分辨率，可选：720p、1080p", "user_message": "生成失败，请查看生成记录或联系管理员。"}})) } else { (202, json!({"id": "t1", "status": "processing"})) }).await;
        let (u, p) = easy_film(&a, &[], ""); let me = || User { id: u.clone(), name: "boss".into(), admin: true, points: 1000 }; let ask = async || quote(me(), State(a.clone()), Json(json!({"project_id": p, "model": "k", "tier": "480p"}))).await.unwrap().0; let (q, early) = (ask().await, ask().await); assert_eq!((&q["points"], &q["moved"]), (&json!(60), &Value::Null)); let _ = create(me(), State(a.clone()), Json(json!({"quote_id": q["id"], "request_id": "request-1", "confirmed": true}))).await.unwrap(); let w = tokio::spawn(worker(a.clone()));
        let st = || a.db().query_row("SELECT status,error FROM segments", [], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))).unwrap(); until(15, || st().0 == "failed").await; w.abort(); assert!(st().1.contains("现在拍不了 480p，只能拍 1080p"), "{}", st().1); assert_eq!(a.db().query_row("SELECT points FROM users", [], |r| r.get::<_, i64>(0)).unwrap(), 1000);
        // 早一步拿到的那份报价，写的还是它不收的那一档：不下单，也不扣积分。重新报价的，说清楚换成了哪一档
        let e = create(me(), State(a.clone()), Json(json!({"quote_id": early["id"], "request_id": "request-2", "confirmed": true}))).await.unwrap_err(); assert!(e.0 == 409 && e.1["code"] == "quote_stale" && e.1["error"].as_str().unwrap().contains("K 现在拍不了 480p"), "{}", e.1); assert_eq!(a.db().query_row("SELECT points FROM users", [], |r| r.get::<_, i64>(0)).unwrap(), 1000);
        let q = ask().await; assert_eq!((&q["points"], &q["tier"], q["moved"].as_str().unwrap()), (&json!(120), &json!("1080p"), "K 现在没有 480p，这是按 1080p 报的价。"));
        let v = models(me(), State(a.clone()), P(p.clone()), Query(HashMap::new())).await.unwrap().0; assert_eq!(v["models"][0]["tiers"], json!(["1080p"])); let _ = std::fs::remove_dir_all(dir);
    }
    /// 新手版的单子被退回，只管新手版：大师版照旧带着画好的分镜图去。不能只照文字拍的，挑模型时就说是哪一镜；手里那张旧票也说得对
    #[tokio::test] async fn a_novice_refusal_stays_in_the_novice_version() {
        let (a, dir) = app(); std::fs::create_dir_all(dir.join("lib")).unwrap(); for n in ["a", "b"] { std::fs::write(dir.join("lib").join(format!("{n}.jpg")), "").unwrap() } let card = |modes: Value, n: i64| { let mut c = kling(); c[0]["params_schema"]["modes"] = modes; c[0]["params_schema"]["ref_limits"]["image"] = json!(n); crate::app::tests::relay_set(&a, "127.0.0.1:9".parse().unwrap(), c) }; card(json!(["t2v", "i2v", "keyframe", "omni_ref"]), 9);
        let (u, novice) = easy_film(&a, &["lib:a"], ""); let me = || User { id: u.clone(), name: "boss".into(), admin: true, points: 1000 }; let ask = async |p: &str| quote(me(), State(a.clone()), Json(json!({"project_id": p, "model": "k", "tier": "480p"}))).await.map(|x| x.0); let list = async |p: &str| models(me(), State(a.clone()), P(p.to_string()), Query(HashMap::new())).await.unwrap().0["models"].as_array().unwrap().iter().find(|m| m["id"] == "k").unwrap().clone();
        let mut d = crate::samples::make("lastboat").unwrap(); d.segmented = false; d.shots.iter_mut().for_each(|s| s.still.clear()); d.shots[0].still = "lib:a".into(); d.shots.last_mut().unwrap().still = "lib:b".into(); d.actors.iter_mut().flat_map(|x| &mut x.looks).for_each(|l| l.asset.clear()); d.scenes.iter_mut().for_each(|s| s.place.asset.clear()); let whole = new_project(&a.db(), &u, &d).unwrap().id; let was = ask(&whole).await.unwrap(); assert!(was["segments"][0]["refs"].as_array().unwrap().len() == 2 && ask(&novice).await.is_ok() && list(&novice).await["pics"] == 9);
        let sent = |with: relay::With| relay::Sent { with, entry: true, plain: false }; let _ = relay::learn(&a, "k", "没有做成：Kling 4.5 仅支持独立首尾帧，不支持普通参考素材".into(), sent(relay::With::Refs)); let e = ask(&novice).await.unwrap_err(); assert!(e.0 == 422 && e.1["error"].as_str().unwrap().contains("K 带不了图"), "{}", e.1); let m = list(&novice).await; assert_eq!((&m["pics"], &m["usable"]), (&json!(0), &json!(false)));
        let after = ask(&whole).await.unwrap(); assert_eq!((&after["segments"][0]["refs"], &after["points"], &after["segments"][0]["prompt"]), (&was["segments"][0]["refs"], &was["points"], &was["segments"][0]["prompt"])); assert_eq!((&list(&whole).await["usable"], &list(&whole).await["mode"]), (&json!(true), &json!("multi")));
        // 说非有首帧不可：大师版头一镜没有图的，挑的时候就说；画好了的照样能选。手里那张只照文字拍的旧票，不下单
        a.set_kv("relay_lessons", &Value::Null).unwrap(); card(json!(["t2v", "i2v", "keyframe"]), 2); let bare = { let mut d = a.project(&me(), &novice).unwrap().doc; d.actors.clear(); new_project(&a.db(), &u, &d).unwrap().id }; let old = ask(&bare).await.unwrap(); let mut e2 = d.clone(); e2.shots[0].still.clear(); let half = new_project(&a.db(), &u, &e2).unwrap().id; assert_eq!(list(&half).await["usable"], true);
        let _ = relay::learn(&a, "k", "没有做成：该模型必须提供首帧，请填写 first_frame 或上传首帧".into(), sent(relay::With::Words)); let m = list(&half).await; assert_eq!((&m["usable"], &m["recommended"], m["limit"].as_str().unwrap()), (&json!(true), &json!(false), "要有开头画面才能拍，请先补上头一镜的分镜图（镜头 01）。")); assert_eq!((&list(&whole).await["usable"], &list(&bare).await["usable"]), (&json!(true), &json!(false)));
        let e = create(me(), State(a.clone()), Json(json!({"quote_id": old["id"], "request_id": "request-1", "confirmed": true}))).await.unwrap_err(); assert!(e.0 == 409 && e.1["code"] == "quote_stale" && e.1["error"].as_str().unwrap().contains("K 现在不能只照文字拍"), "{}", e.1); let _ = std::fs::remove_dir_all(dir);
    }
    /// 图发出去的时候按先后排，原来多宽多高就多宽多高：新手版是人物、环境，别的档位是头一镜和最后一镜。构建机上没有 ffmpeg，量不了图，跳过
    #[tokio::test] async fn the_pictures_go_out_in_order() {
        use crate::app::tests::has; if !has("ffmpeg") || !has("ffprobe") { return } let (a, dir) = app(); std::fs::create_dir_all(dir.join("lib")).unwrap(); std::fs::create_dir_all(dir.join("refs")).unwrap(); for (n, c, s) in [("a", "red", "600x900"), ("b", "blue", "800x1000")] { media::ffmpeg(["-f", "lavfi", "-i", &format!("color=c={c}:s={s}"), "-frames:v", "1", &dir.join(format!("lib/{n}.jpg")).to_string_lossy()].map(String::from).into(), 20).await.unwrap() }
        let films = { let mut l = kling().as_array().unwrap().clone(); let mut o = l[0].clone(); o["id"] = json!("o"); o["params_schema"]["modes"] = json!(["t2v", "omni_ref"]); o["params_schema"]["ref_limits"]["image"] = json!(9); l.push(o); json!(l) }; let got = relay(&a, films, |_, _| (202, json!({"id": "t1", "status": "processing"}))).await; let (u, p) = easy_film(&a, &["lib:a"], "lib:b"); let me = || User { id: u.clone(), name: "boss".into(), admin: true, points: 1000 };
        let mut d = crate::samples::make("lastboat").unwrap(); d.segmented = false; d.shots[0].still = "lib:a".into(); d.shots.last_mut().unwrap().still = "lib:b".into(); let whole = new_project(&a.db(), &u, &d).unwrap().id;
        for (p, m) in [(&p, "o"), (&whole, "k")] { let q = quote(me(), State(a.clone()), Json(json!({"project_id": p, "model": m, "tier": "480p"}))).await.unwrap().0; let _ = create(me(), State(a.clone()), Json(json!({"quote_id": q["id"], "request_id": format!("request-{m}"), "confirmed": true}))).await.unwrap(); }
        let w = tokio::spawn(worker(a.clone())); let all = || got.lock().unwrap().iter().filter(|x| !x.0.is_empty()).map(|x| serde_json::from_str::<Value>(&x.1).unwrap()).collect::<Vec<_>>(); until(20, || all().len() == 2).await; w.abort();
        for x in all() { let novice = x["model"] == "o"; assert_eq!((x["mode"].as_str().unwrap(), x["image_urls"].as_array().unwrap().len(), x.get("image_url")), (if novice { "multi_ref" } else { "first_last_frame" }, 2, None)); assert_eq!(x["prompt"].as_str().unwrap().contains("是人物 1"), novice);
            for (n, red, had) in [(0, true, (600, 900)), (1, false, (800, 1000))] { let f = dir.join("refs").join(x["image_urls"][n].as_str().unwrap().rsplit('/').next().unwrap()); let i = media::probe(&f).await.unwrap(); assert_eq!((i["w"].as_i64().unwrap(), i["h"].as_i64().unwrap()), had);
                let o = std::process::Command::new("ffmpeg").args(["-v", "error", "-i", &f.to_string_lossy(), "-frames:v", "1", "-vf", "scale=1:1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]).output().unwrap().stdout; assert_eq!(o[0] > o[2], red, "第 {n} 张放反了") } } let _ = std::fs::remove_dir_all(dir);
    }
    /// 只收首尾帧、按次收费的那一款；一部什么都填好了的新手版片子
    fn kling() -> Value { json!([{"id": "k", "name": "K", "modality": "video", "params_schema": {"duration": ["4s", "45s"], "modes": ["t2v", "i2v", "keyframe"], "resolution": ["480p", "1080p"], "ref_limits": {"image": 2}}, "managed_config": {"videoBillingMode": "per_request", "pricePerRequestByResolution": {"480p": 60, "1080p": 120}}}]) }
    fn easy(people: &[&str], place: &str) -> Doc {
        let mut d = Doc::blank(); crate::story::graded(&mut d, "entry", "海边日出").unwrap(); d.video_type = "action".into(); d.medium = "live".into(); d.style_id = "hollywood".into(); d.resolution = "480p".into(); d.scenes[0].place.asset = place.into();
        d.actors = people.iter().enumerate().map(|(i, x)| Actor { id: format!("C{:02}", i + 1), name: format!("人物 {}", i + 1), looks: vec![Look { id: "K1".into(), asset: x.to_string(), ..Default::default() }], ..Default::default() }).collect(); d
    }
    fn easy_film(a: &App, people: &[&str], place: &str) -> (String, String) { let u = create_user(a, "boss", "12345678", true, true).unwrap(); let p = new_project(&a.db(), &u, &easy(people, place)).unwrap().id; (u, p) }
    fn row_of(a: &S, job: &str) -> (String, String) { a.db().query_row("SELECT status,error FROM segments WHERE job=?", [job], |r| Ok((r.get(0)?, r.get(1)?))).unwrap() }
    fn row(a: &S, seg: &str) -> (String, String, String) { a.db().query_row("SELECT status,external,error FROM segments WHERE id=?", [seg], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).unwrap() }
    /// 几场在同一处的，画好一张都用上；别处的、已经有图的、天气不一样的不动
    #[test] fn one_picture_for_one_place() {
        let (a, d) = app(); let u = create_user(&a, "boss", "12345678", true, true).unwrap(); let at = |i: usize, name: &str, asset: &str, sky: &str| Scene { id: format!("S{i:02}"), title: format!("第 {i} 场"), place: Place { name: name.into(), asset: asset.into(), ..Default::default() }, env: if sky.is_empty() { vec![] } else { vec![crate::lexicon::pick(sky)] }, ..Default::default() };
        let mut f = Doc::blank(); f.scenes = vec![at(1, "旧书店", "", ""), at(2, "旧书店", "", ""), at(3, "站台", "", ""), at(4, "旧书店", "ast_old", ""), at(5, "旧书店", "", "暴雨"), at(6, "", "", "")]; let p = new_project(&a.db(), &u, &f).unwrap().id;
        assert!(hang(&a.db(), &u, &p, &json!({"type": "scene", "scene_id": "S01", "fill": true}), "ast_new").unwrap()); let db = a.db(); let l: Vec<String> = film_in(&db, &u, &p, true).unwrap().unwrap().doc.scenes.iter().map(|s| s.place.asset.clone()).collect(); drop(db); assert_eq!(l, ["ast_new", "ast_new", "", "ast_old", "", ""]);
        // 画的那一场写了描述，另一场只写了地名：也是同一处，图和描述都跟着；自己写了别的样子的不跟
        let mut f = Doc::blank(); f.scenes = vec![at(1, "旧书店", "", ""), at(2, "旧书店", "", ""), at(3, "旧书店", "", "")]; f.scenes[0].place.desc = "木头书架顶到天花板".into(); f.scenes[2].place.desc = "烧过以后只剩架子".into(); let p = new_project(&a.db(), &u, &f).unwrap().id;
        assert!(hang(&a.db(), &u, &p, &json!({"type": "scene", "scene_id": "S01", "fill": true}), "ast_new").unwrap()); let db = a.db(); let l = film_in(&db, &u, &p, true).unwrap().unwrap().doc.scenes; drop(db); assert_eq!(l.iter().map(|s| (&s.place.asset[..], &s.place.desc[..])).collect::<Vec<_>>(), [("ast_new", "木头书架顶到天花板"), ("ast_new", "木头书架顶到天花板"), ("", "烧过以后只剩架子")]); let _ = std::fs::remove_dir_all(d);
    }
    /// 停机时正在交的：存过底的等原来那一单的下文，等到了接着做，积分不动；没存过底的说不准收没收，不再交，积分退回。等的时候隔几秒才看一次，不空转
    #[tokio::test] async fn a_restart_never_sends_twice() {
        let (a, d) = app(); let u = create_user(&a, "boss", "12345678", true, true).unwrap(); a.db().execute("UPDATE users SET points=9 WHERE id=?", [&u]).unwrap(); let p = new_project(&a.db(), &u, &Doc::blank()).unwrap().id;
        let got = relay(&a, json!([{"id": "m", "modality": "image", "managed_pricing": {"base_points": 1}}]), |k, n| if k.is_empty() { (200, json!({"id": "t1", "status": "processing"})) } else if n < 2 { (409, json!({"error": {"code": 4009, "upstream_code": "idempotency_in_progress", "message": "x"}})) } else { (200, json!({"id": "t1", "status": "processing"})) }).await;
        for (s, st, ext) in [("seg_a", "submitting", ""), ("seg_b", "submitting", ""), ("seg_c", "running", "t9")] { seed(&a, &u, &p, s, st, ext) } relay::book(&a, "/v1/images/generations", &json!({"model": "m", "prompt": "p"}), "seg_a").unwrap();
        relay::resume(&a); let w = tokio::spawn(worker(a.clone())); until(12, || row(&a, "seg_a").0 == "running").await; tokio::time::sleep(Duration::from_millis(300)).await; w.abort();
        assert_eq!((row(&a, "seg_a").1, row(&a, "seg_b").0, row(&a, "seg_c").0), ("t1".into(), "failed".into(), "running".into())); assert!(relay::in_doubt(&row(&a, "seg_b").2));
        let left = a.db().query_row("SELECT points FROM users WHERE id=?", [&u], |r| r.get::<_, i64>(0)).unwrap(); assert_eq!(left, 7);
        // 模型服务这边：原来那一单问了两次，别的一次也没有交；查进度的 seg_c 六秒里只问了一两次
        let g = got.lock().unwrap(); let n = |k: &str| g.iter().filter(|x| x.0 == k).count(); assert_eq!((n("seg_a"), n("seg_b"), n("seg_c")), (2, 0, 0)); assert!((1..=4).contains(&n("")), "{}", n("")); let _ = std::fs::remove_dir_all(d);
    }
    fn seg(id: &str, st: &str, user: &str, model: &str) -> Seg { Seg { id: id.into(), st: st.into(), pl: if model.is_empty() { json!({"doc": {}}) } else { json!({"request": {"model": model}}) }, ext: String::new(), user: user.into(), project: "p".into(), title: String::new(), at: 0 } }
    fn ids(l: Vec<Seg>) -> Vec<String> { l.into_iter().map(|r| r.id).collect() }
    /// 等结果的六秒问一次，正在交的三秒看一次；说好过一会儿再来的，到时候才来；预演一次只做一段
    /// 退回的那一笔写明是哪部片、哪一段：两部片一样的价，也分得清退的是谁
    #[tokio::test] async fn a_refund_names_what_it_was_for() {
        let (a, d) = app(); let u = "usr_r"; { let db = a.db(); db.execute("INSERT INTO users(id,name,pass,admin,points,created) VALUES(?,'r','x',0,100,0)", [u]).unwrap();
            for (j, why, segs) in [("job_1", "傍晚的灯塔 · HappyWan", 1), ("job_2", "渔港 · HappyWan", 2), ("job_3", "雨夜 · HappyWan", 1)] {
                db.execute("INSERT INTO jobs VALUES(?1,'p',?2,?1,?1,'video','m',NULL,NULL,'{}',10,0)", params![j, u]).unwrap(); db.execute("INSERT INTO ledger(user,delta,reason,ref,at) VALUES(?,-10,?,?,0)", params![u, why, j]).unwrap();
                for i in 0..segs { db.execute("INSERT INTO segments(id,job,idx,title,start_ms,end_ms,payload,points,status,updated) VALUES(?,?,?,?,0,1,'{}',5,'queued',0)", params![format!("s{j}{i}"), j, i, format!("第 {} 段", i + 1)]).unwrap(); } } }
        assert!(finish(&a, "sjob_10", "failed", "x", "", "").unwrap() && finish(&a, "sjob_21", "failed", "x", "", "").unwrap() && finish(&a, "sjob_30", "cancelled", "", "", "").unwrap() && !finish(&a, "sjob_10", "failed", "x", "", "").unwrap());
        crate::extra::pay(&a, &user_of(&a, u).unwrap(), 3, "配音", "dub-ast_1").unwrap(); assert!(crate::extra::give_back(&a, u, "dub-ast_1").unwrap());
        let l: Vec<String> = a.db().prepare("SELECT reason FROM ledger WHERE ref LIKE 'refund-%' ORDER BY id").unwrap().query_map([], |r| r.get(0)).unwrap().map(Result::unwrap).collect(); assert_eq!(l, ["没做成退回：傍晚的灯塔 · HappyWan", "没做成退回：渔港 · HappyWan，第 2 段", "取消退回：雨夜 · HappyWan", "没做成退回：配音"]);
        assert_eq!(a.db().query_row("SELECT points FROM users WHERE id=?", [u], |r| r.get::<_, i64>(0)).unwrap(), 115); std::fs::remove_dir_all(d).unwrap();
    }
    #[test] fn looks_every_few_seconds_only() {
        let mut d = Desk::default(); let rows = || vec![seg("r", "running", "u", "m"), seg("s", "submitting", "u", "m"), seg("l1", "queued", "u", ""), seg("l2", "queued", "u", "")]; let none = HashSet::new();
        assert_eq!(ids(d.pick(rows(), &none, 1000)), ["r", "s", "l1"]); let held: HashSet<String> = ["locall1".to_string()].into(); assert!(ids(d.pick(rows(), &held, 3999)).is_empty()); assert_eq!(ids(d.pick(rows(), &held, 4000)), ["s"]); assert_eq!(ids(d.pick(rows(), &held, 7000)), ["r", "s"]);
        d.next.insert("l1".into(), 9000); assert_eq!(ids(d.pick(rows(), &none, 8000)), ["l2"]); d.next.insert("gone".into(), 99_999); d.pick(rows(), &none, 9000); assert!(!d.next.contains_key("gone"));
    }
    /// 一个模型先交三张，都收了再一张张加；说满了就退回来等；谁在做的少谁先，一个人的一大批不会挡住别人
    #[test] fn a_model_gets_a_few_at_a_time_and_everyone_a_turn() {
        let mut d = Desk::default(); let none = HashSet::new(); let mut rows: Vec<(String, &str, &str)> = (0..8).map(|i| (format!("a{i}"), "queued", "ann")).collect(); rows.push(("b0".into(), "queued", "bob"));
        let go = |d: &mut Desk, rows: &mut Vec<(String, &str, &str)>, t: i64| { let l = ids(d.pick(rows.iter().map(|r| seg(&r.0, r.1, r.2, "m")).collect(), &none, t)).into_iter().filter(|x| rows.iter().any(|r| r.0 == *x && r.1 == "queued")).collect::<Vec<_>>(); for r in rows.iter_mut() { if l.contains(&r.0) { r.1 = "submitting" } } l };
        assert_eq!(go(&mut d, &mut rows, 1000), ["a0", "b0", "a1"]); assert!(go(&mut d, &mut rows, 3000).is_empty()); assert_eq!(go(&mut d, &mut rows, 4000), ["a2"]); assert_eq!(go(&mut d, &mut rows, 7000), ["a3"]);
        // 第五张不收：退回来，还有四张在做，一分钟以后才再试；有一张做完就马上补上
        rows[3].1 = "queued"; d.rooms.get_mut("m").unwrap().full(4, false, 8000); assert!(go(&mut d, &mut rows, 60_000).is_empty()); assert_eq!(go(&mut d, &mut rows, 68_000), ["a3"]);
        let r = d.rooms.get_mut("m").unwrap(); r.full(4, false, 68_000); assert_eq!((r.most, r.grow, r.hold, r.wait), (4, 188_000, 0, 240_000)); rows[3].1 = "queued"; rows.remove(0); assert_eq!(go(&mut d, &mut rows, 69_000), ["a3"]);
        // 一张都没有在做还说满（名额被别处占着），或者嫌太频繁：先都别交
        let r = d.rooms.get_mut("m").unwrap(); r.full(0, false, 100_000); assert_eq!((r.most, r.hold), (1, 340_000)); assert!(!r.open(0, 339_999) && r.open(0, 340_000)); r.full(2, true, 400_000); assert_eq!((r.most, r.hold, r.wait), (2, 700_000, 300_000)); assert!(!d.rooms.contains_key("other"));
    }
    fn points(a: &S, u: &str) -> i64 { a.db().query_row("SELECT points FROM users WHERE id=?", [u], |r| r.get(0)).unwrap() }
    fn count(a: &S, t: &str) -> i64 { a.db().query_row(&format!("SELECT count(*) FROM {t}"), [], |r| r.get(0)).unwrap() }
    /// 一个用户、一部三个镜头的片子、一个生图模型
    fn film(a: &S) -> (String, String) {
        let u = create_user(a, "boss", "12345678", true, true).unwrap(); a.db().execute("UPDATE users SET points=99 WHERE id=?", [&u]).unwrap(); let mut d = Doc::blank(); d.shots = (0..3).map(|i| Shot { id: format!("s{i}"), title: format!("镜头{i}"), start_ms: i * 3000, end_ms: (i + 1) * 3000, action: "他走过来".into(), ..Default::default() }).collect();
        crate::app::tests::relay_set(a, "127.0.0.1:9".parse().unwrap(), json!([{"id": "m", "name": "M", "modality": "image", "managed_pricing": {"base_points": 1}}])); let p = new_project(&a.db(), &u, &d).unwrap().id; (u, p)
    }
    /// 模型服务说满了，没有收：放回去排着，写上为什么，前面的做完就换一个编号再交；积分不动，也不算没成
    #[tokio::test] async fn a_full_model_waits_its_turn() {
        let (a, d) = app(); let (u, p) = film(&a);
        // 查进度的第一次说还在做，第二次说前面那一单没成：腾出一个名额
        let got = relay(&a, json!([{"id": "m", "modality": "image", "managed_pricing": {"base_points": 1}}]), |k, n| match k { "" if n == 2 => (200, json!({"id": "t0", "status": "failed", "error": "x"})), "seg_b" | "seg_c" => (429, json!({"error": {"code": 5005, "message": "模型并发上限 1"}})), _ => (200, json!({"id": "t1", "status": "processing"})) }).await;
        seed(&a, &u, &p, "seg_a", "running", "t0"); seed(&a, &u, &p, "seg_b", "queued", ""); seed(&a, &u, &p, "seg_c", "queued", ""); let keys = || got.lock().unwrap().iter().filter(|x| !x.0.is_empty()).map(|x| x.0.clone()).collect::<Vec<_>>();
        let w = tokio::spawn(worker(a.clone())); until(5, || keys().len() == 2).await; tokio::time::sleep(Duration::from_millis(500)).await; for x in ["seg_b", "seg_c"] { let (st, ext, why) = row(&a, x); assert!(st == "queued" && ext.is_empty() && why.contains("满了") && !relay::in_doubt(&why), "{x} {st} {why}"); } assert_eq!(points(&a, &u), 96);
        until(15, || row(&a, "seg_b").0 == "running").await; w.abort(); assert_eq!((keys()[2..].to_vec(), row(&a, "seg_b"), row(&a, "seg_c"), row(&a, "seg_a").0, points(&a, &u)), (vec!["seg_b-r1".to_string()], ("running".into(), "t1".into(), "".into()), ("queued".into(), "".into(), "".into()), "failed".into(), 97)); let _ = std::fs::remove_dir_all(d);
    }
    /// 模型服务一时连不上：排着的不算没成，写上为什么，积分不动；连上了自己接着交，换一个编号，只交一次
    #[tokio::test] async fn an_unreachable_relay_does_not_fail_the_queue() {
        let (a, d) = app(); let (u, p) = film(&a); seed(&a, &u, &p, "seg_a", "queued", ""); seed(&a, &u, &p, "seg_b", "queued", ""); let had = points(&a, &u);
        let w = tokio::spawn(worker(a.clone())); until(10, || relay::refused(&a, "seg_a") >= 1 && relay::refused(&a, "seg_b") >= 1 && row(&a, "seg_b").0 == "queued" && !row(&a, "seg_b").2.is_empty()).await;
        for x in ["seg_a", "seg_b"] { let (st, ext, why) = row(&a, x); assert!(st == "queued" && ext.is_empty() && why.contains("连不上") && !relay::in_doubt(&why), "{x} {st} {why}"); } assert_eq!(points(&a, &u), had);
        let got = relay(&a, json!([{"id": "m", "modality": "image", "managed_pricing": {"base_points": 1}}]), |_, _| (200, json!({"id": "t1", "status": "processing"}))).await;
        until(20, || row(&a, "seg_a").0 == "running" && row(&a, "seg_b").0 == "running").await; w.abort(); let mut keys: Vec<String> = got.lock().unwrap().iter().filter(|x| !x.0.is_empty()).map(|x| x.0.clone()).collect(); keys.sort();
        assert_eq!((keys, points(&a, &u)), (vec!["seg_a-r1".to_string(), "seg_b-r1".to_string()], had)); let _ = std::fs::remove_dir_all(d);
    }
    /// 开着两个页面、连着点两次，都不会为同一样东西花两份钱；成批画的，只画还没有人在画、画出来还用得上的
    #[tokio::test] async fn the_same_thing_is_not_ordered_twice() {
        let (a, d) = app(); let (u, p) = film(&a); let me = || User { id: u.clone(), name: "boss".into(), admin: true, points: 99 };
        let ask = async |v: Value| { let mut b = json!({"kind": "image", "project_id": p, "model": "m"}); b.as_object_mut().unwrap().extend(v.as_object().unwrap().clone()); quote(me(), State(a.clone()), Json(b)).await.unwrap().0 }; let still = |s: &str| json!({"type": "still", "shot_id": s}); let all = |l: &[&str]| json!({"targets": l.iter().map(|s| still(s)).collect::<Vec<_>>()});
        let yes = async |q: &Value, n: i32| create(me(), State(a.clone()), Json(json!({"quote_id": q["id"], "request_id": format!("request-{n}"), "confirmed": true}))).await.map(|x| x.0).map_err(|e| (e.0.as_u16(), e.1["code"].as_str().unwrap_or("").to_string())); let same = Err((409, "same".to_string()));
        let (q1, q2, q3) = (ask(all(&["s0", "s1"])).await, ask(all(&["s0", "s1", "s2"])).await, ask(all(&["s1"])).await); assert_eq!((yes(&q1, 1).await.unwrap()["skipped"].as_i64(), points(&a, &u)), (Some(0), 97));
        // 三张里有两张正在画：只画剩下的一张，也只收一张的积分；全都在画的，不下单
        assert_eq!((yes(&q2, 2).await.unwrap()["skipped"].as_i64(), points(&a, &u)), (Some(2), 96)); assert_eq!(yes(&q3, 3).await, same); assert_eq!((points(&a, &u), count(&a, "segments")), (96, 3));
        // 同一份报价、同一个请求号再来一次，还是原来那一单
        assert_eq!((yes(&q1, 9).await.unwrap()["existing"].as_bool(), yes(&q2, 2).await.unwrap()["existing"].as_bool()), (Some(true), Some(true)));
        // 一张张画的：一模一样的不画第二张，换了要求的照画
        let one = |t: &str| json!({"target": still("s0"), "prompt": t}); let (x, y, z) = (ask(one("暗一点")).await, ask(one("暗一点")).await, ask(one("亮一点")).await); assert!(yes(&x, 4).await.is_ok()); assert_eq!(yes(&y, 5).await, same); assert!(yes(&z, 6).await.is_ok()); assert_eq!(points(&a, &u), 94);
        // 报价以后有人自己放了画面：画出来也挂不上去，不画
        a.db().execute("UPDATE segments SET status='failed'", []).unwrap(); let q = ask(all(&["s0", "s2"])).await; a.edit(&u, &p, |d| d.shots[0].still = "ast_own".into()).unwrap(); assert_eq!((yes(&q, 7).await.unwrap()["skipped"].as_i64(), points(&a, &u)), (Some(1), 93)); let _ = std::fs::remove_dir_all(d);
    }
    /// 上次说不准扣没扣积分的：成批画的时候先留在外面，一张张画的只提醒；人核对过了（again）才一起画
    #[tokio::test] async fn doubtful_pictures_stay_out_of_a_batch() {
        let (a, d) = app(); let (u, p) = film(&a); let me = || User { id: u.clone(), name: "boss".into(), admin: true, points: 99 }; let ask = async |v: Value| { let mut b = json!({"kind": "image", "project_id": p, "model": "m"}); b.as_object_mut().unwrap().extend(v.as_object().unwrap().clone()); quote(me(), State(a.clone()), Json(b)).await.map(|x| x.0) }; let l = |s: &[&str]| json!(s.iter().map(|s| json!({"type": "still", "shot_id": s})).collect::<Vec<_>>());
        let q = ask(json!({"targets": l(&["s0", "s1", "s2"])})).await.unwrap(); assert_eq!((q["count"].as_i64(), q["held"].as_array().unwrap().len()), (Some(3), 0)); let _ = create(me(), State(a.clone()), Json(json!({"quote_id": q["id"], "request_id": "request-1", "confirmed": true}))).await.unwrap();
        for (i, e) in [UNSURE, "没有通过审核", ""].iter().enumerate() { a.db().execute("UPDATE segments SET status=?,error=? WHERE idx=?", params![if e.is_empty() { "done" } else { "failed" }, e, i as i64]).unwrap(); }
        let q = ask(json!({"targets": l(&["s0", "s1", "s2"])})).await.unwrap(); assert_eq!((q["count"].as_i64(), q["points"].as_i64(), q["held"].as_array().unwrap().len()), (Some(2), Some(2), 1)); assert!(q["held"][0]["error"].as_str().unwrap().contains(UNSURE) && q["held"][0]["title"].as_str().unwrap().contains("01"));
        let q = ask(json!({"targets": l(&["s0", "s1", "s2"]), "again": true})).await.unwrap(); assert_eq!((q["count"].as_i64(), q["held"].as_array().unwrap().len()), (Some(3), 0)); let e = ask(json!({"targets": l(&["s0"])})).await.unwrap_err(); assert_eq!((e.0.as_u16(), e.1["code"].as_str(), e.1["held"].as_array().unwrap().len()), (409, Some("unsure"), 1));
        assert!(ask(json!({"target": l(&["s0"])[0]})).await.unwrap()["unsure"].is_string() && ask(json!({"target": l(&["s1"])[0]})).await.unwrap()["unsure"].is_null()); let job: String = a.db().query_row("SELECT id FROM jobs", [], |r| r.get(0)).unwrap(); let v = view(&a, &u, &job).unwrap(); assert_eq!(v["segments"].as_array().unwrap().iter().map(|s| s["unsure"] == true).collect::<Vec<_>>(), [true, false, false]); let _ = std::fs::remove_dir_all(d);
    }
    /// 一部示例片，一个画图的、一个拍视频的模型
    fn whole(a: &S) -> (String, String) {
        crate::app::tests::relay_set(a, "127.0.0.1:9".parse().unwrap(), json!([{"id": "m", "name": "M", "modality": "image", "managed_pricing": {"base_points": 1}}, {"id": "v", "name": "V", "modality": "video", "params_schema": {"duration": ["4s", "60s"], "modes": ["t2v"], "resolution": ["480p", "720p"]}, "managed_pricing": {"base_points": 1}}]));
        let u = create_user(a, "boss", "12345678", true, true).unwrap(); a.db().execute("UPDATE users SET points=900 WHERE id=?", [&u]).unwrap(); let mut d = crate::samples::make("lastboat").unwrap(); d.segmented = false; d.shots[0].still = String::new(); let p = new_project(&a.db(), &u, &d).unwrap().id; (u, p)
    }
    /// 产品图只跟着拍到它的镜头走，排在参考图的第一个；哪一镜都没写到它的，整片都带着；画分镜图也照着它
    #[tokio::test] async fn the_product_picture_goes_where_the_product_is() {
        let (a, dir) = app(); crate::app::tests::relay_set(&a, "127.0.0.1:9".parse().unwrap(), json!([{"id": "m", "modality": "image", "params_schema": {"ref_limits": {"image": 4}}, "managed_pricing": {"base_points": 1}}, {"id": "v", "name": "V", "modality": "video", "params_schema": {"duration": ["2s", "60s"], "modes": ["t2v", "omni_ref"], "resolution": ["480p"], "ref_limits": {"image": 9}}, "managed_pricing": {"base_points": 1}}]));
        std::fs::create_dir_all(dir.join("lib")).unwrap(); for n in ["still-5", "still-6"] { std::fs::write(dir.join("lib").join(format!("{n}.jpg")), "x").unwrap() } let m = relay::videos(&a).await.into_iter().find(|m| m.id == "v").unwrap(); let u = create_user(&a, "boss", "12345678", true, true).unwrap(); a.db().execute("UPDATE users SET points=99 WHERE id=?", [&u]).unwrap();
        let mut d = Doc::blank(); d.video_type = "commerce".into(); d.form.entry("commerce".into()).or_default().insert("product".into(), "不锈钢的保温杯".into()); d.goods = "lib:still-5".into(); d.duration_ms = 9000; d.shots = ["女孩走进教室坐下", "她拧开保温杯，热气冒出来", "她笑着合上书"].iter().enumerate().map(|(i, t)| Shot { id: format!("s{i}"), title: format!("第{i}"), start_ms: i as i64 * 3000, end_ms: (i as i64 + 1) * 3000, action: (*t).into(), ..Default::default() }).collect(); d.shots[0].still = "lib:still-6".into();
        let ask = |d: &Doc, on: std::ops::Range<usize>| { let ids: Vec<String> = d.shots[on.clone()].iter().map(|s| s.id.clone()).collect(); let v = payload(&a, d, &m, &ids, d.shots[on.start].start_ms, d.shots[on.end - 1].end_ms, "480p", false).unwrap(); (v["request"]["prompt"].as_str().unwrap().to_string(), v["refs"].as_array().unwrap().iter().map(|r| r[1].as_str().unwrap().to_string()).collect::<Vec<_>>()) };
        let (t, l) = ask(&d, 0..3); assert!(l[0].starts_with("“保温杯”的产品图，镜头 02 里有它") && l.len() == 2, "{l:?}"); assert!(t.contains("“保温杯”的产品图"), "{t}"); let (t, l) = ask(&d, 1..2); assert_eq!(l.len(), 1); assert!(t.contains("“保温杯”的产品图，外形、颜色和标志照它来"), "{t}"); assert!(ask(&d, 2..3).1.is_empty()); let mut e = d.clone(); e.shots[1].action = "她低头看书".into(); assert!(ask(&e, 2..3).1[0].contains("产品图"));
        let p = new_project(&a.db(), &u, &d).unwrap().id; let me = || User { id: u.clone(), name: "boss".into(), admin: true, points: 99 }; let still = async |s: &str| { let q = quote(me(), State(a.clone()), Json(json!({"kind": "image", "project_id": p, "model": "m", "target": {"type": "still", "shot_id": s}}))).await.map_err(|e| format!("{:?}", e.1)).unwrap().0; q.to_string() }; assert!(still("s1").await.contains("“保温杯”的产品图") && !still("s2").await.contains("产品图")); let _ = std::fs::remove_dir_all(dir);
    }
    /// 分段拍的时候，参考图是“镜头几”的，跟着这一段里的镜号说，和下面的文字对得上；给人看的仍按整部片。几镜共用一张图的写全，换过装的两身都给
    #[tokio::test] async fn a_picture_names_the_shot_it_belongs_to() {
        let (a, dir) = app(); crate::app::tests::relay_set(&a, "127.0.0.1:9".parse().unwrap(), json!([{"id": "v", "name": "V", "modality": "video", "params_schema": {"duration": ["2s", "60s"], "modes": ["t2v", "omni_ref"], "resolution": ["480p"], "ref_limits": {"image": 9}}, "managed_pricing": {"base_points": 1}}]));
        let m = relay::videos(&a).await.into_iter().find(|m| m.id == "v").unwrap(); let mut d = crate::samples::make("lastboat").unwrap(); std::fs::create_dir_all(dir.join("lib")).unwrap(); for n in ["actor-linchuan", "actor-ahe", "scene-dock", "still-5", "still-6"] { std::fs::write(dir.join("lib").join(format!("{n}.jpg")), "").unwrap() }
        let ask = |d: &Doc, from: usize| { let ids: Vec<String> = d.shots[from..].iter().map(|s| s.id.clone()).collect(); let v = payload(&a, d, &m, &ids, d.shots[from].start_ms, d.duration_ms, "480p", false).unwrap(); assert_eq!(v["request"]["mode"], "multi_ref"); (v["request"]["prompt"].as_str().unwrap().to_string(), v["refs"].as_array().unwrap().iter().map(|r| r[1].as_str().unwrap().to_string()).collect::<Vec<_>>()) };
        let (t, l) = ask(&d, 4); assert!(l.contains(&"镜头 05 的分镜图".to_string()) && l.contains(&"镜头 06 的分镜图".to_string()), "{l:?}"); for x in ["是镜头 01 的分镜图。", "是镜头 02 的分镜图。", "镜头 01　", "镜头 02　"] { assert!(t.contains(x), "{x}\n{t}") } assert!(!t.contains("镜头 05") && !t.contains("镜头 06"), "{t}");
        // 两镜共用一张；第二场换了一身
        d.shots[5].still = d.shots[4].still.clone(); let sc = d.scenes[0].clone(); d.scenes[0].end_ms = d.shots[5].start_ms; d.scenes.push(crate::doc::Scene { id: "S02".into(), start_ms: d.shots[5].start_ms, ..sc }); d.shots[5].scene_id = "S02".into(); let c = d.actors[0].id.clone(); let mut k = d.actors[0].looks[0].clone(); k.id = "L09".into(); k.asset = "lib:actor-ahe".into(); d.actors[0].looks.push(k); d.actors[0].wear.push(crate::doc::Wear { look_id: "L09".into(), scope: "from".into(), scene_id: "S02".into() }); for s in &mut d.shots[4..] { s.actors = vec![c.clone()] }
        let (t, l) = ask(&d, 4); let n = &d.actors[0].name; assert!(t.contains("是镜头 01、02 的分镜图。") && t.contains(&format!("是{n}的定妆图，镜头 01 穿这一身，长相全片不变。")) && t.contains(&format!("是{n}的定妆图，镜头 02 穿这一身，长相全片不变。")), "{t}"); assert!(l.contains(&"镜头 05、06 的分镜图".to_string()) && l.contains(&format!("{n}的定妆图，镜头 06 穿这一身，长相全片不变")), "{l:?}"); std::fs::remove_dir_all(dir).unwrap();
    }
    /// 分段：挨着的同一场归一起，放不下在镜头之间断开；没归到哪一场的镜头也在，不漏拍也不重拍；没分过场的照样能分段
    #[test] fn every_shot_is_in_one_part() {
        let mut m = relay::Model::preview(); m.max_ms = 10_000; let mut d = Doc::blank(); d.duration_ms = 24_000; d.scenes = [("S1", "码头"), ("S2", " ")].map(|(id, t)| crate::doc::Scene { id: id.into(), title: t.into(), ..Default::default() }).into();
        d.shots = [("a", "S1"), ("b", "S1"), ("c", "S1"), ("d", ""), ("e", "S2"), ("f", "S1")].iter().enumerate().map(|(i, (id, sc))| Shot { id: id.to_string(), scene_id: sc.to_string(), start_ms: i as i64 * 4000, end_ms: i as i64 * 4000 + 4000, ..Default::default() }).collect();
        let l = segments(&d, &m).unwrap(); assert_eq!(l.iter().map(|x| (x.0.as_str(), x.1 / 1000, x.2 / 1000, x.3.concat())).collect::<Vec<_>>(), [("码头（1/2）", 0, 8, "ab".to_string()), ("码头（2/2）", 8, 12, "c".into()), ("第 4 镜", 12, 16, "d".into()), ("第 5 镜", 16, 20, "e".into()), ("码头", 20, 24, "f".into())]);
        d.scenes.clear(); for s in &mut d.shots { s.scene_id.clear() } let l = segments(&d, &m).unwrap(); assert_eq!(l.iter().map(|x| x.3.concat()).collect::<Vec<_>>(), ["ab", "cd", "ef"]);
        d.shots[2].end_ms = 20_000; assert!(segments(&d, &m).unwrap_err().contains("12 秒"));
    }
    /// 参考图：这一套还没有图的，拿他别的造型认脸，衣服按文字；没有造型图的用授权过的照片；只在这几镜穿的不说“全片”；带不下的说出来
    #[tokio::test] async fn a_face_goes_with_every_part() {
        let (a, dir) = app(); let model = |cap: i64| json!({"id": "v", "name": "V", "modality": "video", "params_schema": {"duration": ["2s", "60s"], "modes": ["t2v", "omni_ref"], "resolution": ["480p"], "ref_limits": {"image": cap}}, "managed_pricing": {"base_points": 1}}); std::fs::create_dir_all(dir.join("lib")).unwrap(); for n in ["a", "b", "c", "e", "p"] { std::fs::write(dir.join("lib").join(format!("{n}.jpg")), "").unwrap() }
        let ask = async |d: &Doc, ids: &[&str], cap: i64| { crate::app::tests::relay_set(&a, "127.0.0.1:9".parse().unwrap(), json!([model(cap)])); let m = relay::videos(&a).await.remove(0); let l: Vec<&Shot> = ids.iter().map(|x| d.shot(x).unwrap()).collect(); let v = payload(&a, d, &m, &ids.iter().map(|x| x.to_string()).collect::<Vec<_>>(), l[0].start_ms, l[l.len() - 1].end_ms, "480p", false).unwrap(); let f = |k: &str| v[k].as_array().unwrap().iter().map(|r| r.as_str().or(r[1].as_str()).unwrap().to_string()).collect::<Vec<_>>(); (v["request"]["prompt"].as_str().unwrap().to_string(), f("refs"), f("left")) };
        let look = |id: &str, x: &str| crate::doc::Look { id: id.into(), desc: format!("衣服{id}"), asset: x.into(), ..Default::default() }; let wear = |l: &str, s: &str, sc: &str| crate::doc::Wear { look_id: l.into(), scope: s.into(), scene_id: sc.into() }; let place = |id: &str, n: &str, x: &str| crate::doc::Scene { id: id.into(), title: n.into(), place: crate::doc::Place { name: n.into(), asset: x.into(), ..Default::default() }, ..Default::default() };
        let mut d = Doc::blank(); d.duration_ms = 16_000; d.scenes = vec![place("S1", "店里", "lib:c"), place("S2", "码头", ""), place("S3", "码头", "lib:e"), place("S4", "店里", "lib:c")];
        d.actors = vec![Actor { id: "C1".into(), name: "林川".into(), photo: "lib:p".into(), looks: vec![look("L1", "lib:a"), look("L2", ""), look("L3", "lib:b")], wear: vec![wear("L1", "all", ""), wear("L2", "only", "S2"), wear("L3", "only", "S3")], ..Default::default() }, Actor { id: "C2".into(), photo: "lib:p".into(), relation: "妹妹".into(), ..Default::default() }];
        d.shots = [("a", "S1"), ("b", "S2"), ("c", "S3"), ("d", "S4")].iter().enumerate().map(|(i, (id, sc))| Shot { id: id.to_string(), scene_id: sc.to_string(), start_ms: i as i64 * 4000, end_ms: i as i64 * 4000 + 4000, actors: vec!["C1".into()], action: "站着".into(), ..Default::default() }).collect(); d.shots[1].actors.push("C2".into());
        let (t, l, _) = ask(&d, &["b"], 9).await; assert_eq!(l, ["林川的长相参考，衣服按文字里写的"]); assert!(t.contains("@图1 是林川的长相参考，衣服按文字里写的。") && t.contains("林川（衣服L2）"), "{t}");
        d.actors[1].consent = true; let (_, l, _) = ask(&d, &["b"], 9).await; assert_eq!(l, ["林川的长相参考，衣服按文字里写的", "妹妹的长相参考"]);
        // 只拍第三场：这几镜都穿这一身，可全片不是
        let (t, l, _) = ask(&d, &["c"], 9).await; assert_eq!(l, ["林川的定妆图，镜头 03 穿这一身，长相全片不变", "“码头”的场景图"]); assert!(t.contains("@图1 是林川的定妆图，全片保持这个长相和服装。"), "{t}");
        // 整片：有一镜穿的那身没有图，不说“全片都穿”；两处共用一张场景图的合着说，写明是哪几镜
        let (t, l, left) = ask(&d, &["a", "b", "c", "d"], 9).await; assert_eq!(l, ["林川的定妆图，镜头 01、04 穿这一身，长相全片不变", "林川的定妆图，镜头 03 穿这一身，长相全片不变", "妹妹的长相参考", "“店里”的场景图，镜头 01、04 在这里", "“码头”的场景图，镜头 03 在这里"]); assert!(left.is_empty() && t.contains("镜头 01、04 穿这一身"), "{t}");
        d.actors[1].photo = "lib:a".into(); let (t, l, left) = ask(&d, &["a", "b", "c", "d"], 3).await; assert_eq!((l.len(), left.as_slice()), (3, ["“码头”的场景图，镜头 03 在这里".to_string()].as_slice())); assert!(l[0].ends_with("；也是妹妹的长相参考") && t.contains("，也是妹妹的长相参考。"), "{l:?}\n{t}");
        // 单画一镜的分镜图也一样
        d.actors[1].photo = "lib:p".into(); let pic = image_item(&a, &d, &json!({"id": "m"}), &json!({"type": "still", "shot_id": "b"}), "", false, false).unwrap(); assert_eq!(pic.3, ["lib:b", "lib:p"]); assert!(pic.2.starts_with("参考图：第 1 张是林川的长相参考，衣服按文字里写的；第 2 张是妹妹的长相参考。"), "{}", pic.2); let _ = std::fs::remove_dir_all(dir);
    }
    /// 名字拿汉字收尾的模型，后面接“要”会念成“次要”：加引号。放着的图删掉了，说清楚是哪一张、怎么办，成员也看得到
    #[tokio::test] async fn names_and_lost_pictures_read_plainly() {
        assert_eq!([apart("HappyWan"), apart("Sd 2.5 特价2"), apart("Kling 4.5 按次")], ["HappyWan ", "Sd 2.5 特价2 ", "“Kling 4.5 按次”"]); let (a, dir) = app(); let mut d = Doc::blank(); crate::story::graded(&mut d, "entry", "海边日出").unwrap(); d.scenes[0].place.asset = "ast_gone".into(); crate::app::tests::relay_set(&a, "127.0.0.1:9".parse().unwrap(), json!([{"id": "v", "modality": "video", "params_schema": {"duration": ["4s", "45s"], "modes": ["omni_ref"], "resolution": ["480p"], "ref_limits": {"image": 9}}, "managed_pricing": {"base_points": 1}}])); let m = relay::videos(&a).await.remove(0);
        let e = payload(&a, &d, &m, &["S01-H01".to_string()], 0, 10_000, "480p", false).unwrap_err(); assert!(e.starts_with("环境这张图找不到了") && crate::calm::say(&e, false, false) == e, "{e}"); let _ = std::fs::remove_dir_all(dir);
    }
    /// 首尾帧的模型：首帧只用头一镜的，尾帧只用最后一镜的；头一镜还没有图就按文字拍，说出来；只能带图的模型让人先补上
    #[tokio::test] async fn the_first_frame_is_the_first_shots() {
        let (a, dir) = app(); std::fs::create_dir_all(dir.join("lib")).unwrap(); for n in ["a", "b"] { std::fs::write(dir.join("lib").join(format!("{n}.jpg")), "").unwrap() }
        let ask = async |stills: [&str; 3], modes: &[&str]| { crate::app::tests::relay_set(&a, "127.0.0.1:9".parse().unwrap(), json!([{"id": "v", "name": "V", "modality": "video", "params_schema": {"duration": ["2s", "60s"], "modes": modes, "resolution": ["480p"]}, "managed_pricing": {"base_points": 1}}])); let m = relay::videos(&a).await.remove(0); let mut d = Doc::blank(); d.duration_ms = 12_000; d.shots = stills.iter().enumerate().map(|(i, s)| Shot { id: format!("s{i}"), still: s.to_string(), start_ms: i as i64 * 4000, end_ms: i as i64 * 4000 + 4000, ..Default::default() }).collect(); payload(&a, &d, &m, &["s0", "s1", "s2"].map(String::from), 0, 12_000, "480p", false).map(|v| (v["request"]["mode"].as_str().unwrap().to_string(), v["refs"].as_array().unwrap().iter().map(|r| format!("{} {}", r[0].as_str().unwrap(), r[1].as_str().unwrap())).collect::<Vec<_>>().join("｜"), v["left"].as_array().unwrap().iter().map(|x| x.as_str().unwrap().to_string()).collect::<String>())) }; let all = ["t2v", "i2v", "keyframe"];
        let is = |v: Result<(String, String, String), String>, m: &str, r: &str, l: &str| assert_eq!(v.unwrap(), (m.to_string(), r.to_string(), l.to_string()));
        is(ask(["lib:a", "", "lib:b"], &all).await, "first_last_frame", "lib:a 首帧｜lib:b 尾帧", ""); is(ask(["lib:a", "lib:b", ""], &all).await, "image_to_video", "lib:a 首帧", ""); is(ask(["lib:a", "", "lib:a"], &all).await, "image_to_video", "lib:a 首帧", ""); is(ask(["", "lib:a", "lib:b"], &all).await, "text_to_video", "", "首帧（镜头 01 还没有分镜图）"); is(ask(["", "", ""], &all).await, "text_to_video", "", "");
        is(ask(["lib:a", "", ""], &["keyframe"]).await, "first_last_frame", "lib:a 首帧｜lib:a 尾帧", ""); let e = ask(["", "lib:a", ""], &["i2v"]).await.unwrap_err(); assert!(e.contains("请先补上头一镜的分镜图（镜头 01）"), "{e}"); let _ = std::fs::remove_dir_all(dir);
    }
    /// 开着两个页面，各有一份报价。第一份下的单后来说不准扣没扣积分：第二份不能闷头再下，要先告诉人。重新看过费用、核对过的，照做
    #[tokio::test] async fn a_doubt_newer_than_the_price_is_told_first() {
        let (a, d) = app(); let (u, p) = whole(&a); let me = || User { id: u.clone(), name: "boss".into(), admin: true, points: 900 }; let shot = a.project(&me(), &p).unwrap().doc.shots[0].id.clone(); let n = std::cell::Cell::new(0);
        let ask = async |b: &Value| { tokio::time::sleep(Duration::from_millis(5)).await; let mut b = b.clone(); b["project_id"] = json!(p); quote(me(), State(a.clone()), Json(b)).await.map(|x| x.0).map_err(|e| e.1["code"].as_str().unwrap_or("").to_string()) };
        let yes = async |q: &Value| { n.set(n.get() + 1); create(me(), State(a.clone()), Json(json!({"quote_id": q["id"], "request_id": format!("request-{}", n.get()), "confirmed": true}))).await.map(|x| x.0["id"].as_str().unwrap().to_string()).map_err(|e| { let t = e.1["error"].as_str().unwrap_or("").to_string(); assert!(t.contains(UNSURE) && t.contains("没有下单"), "{t}"); (e.0.as_u16(), e.1["code"].as_str().unwrap_or("").to_string()) }) };
        let fail = || { a.db().execute("UPDATE segments SET status='failed',error=?,updated=? WHERE status='queued'", params![UNSURE, now()]).unwrap(); }; let t = json!({"type": "still", "shot_id": shot}); let mut film = String::new();
        for (what, b) in [("一张", json!({"kind": "image", "model": "m", "no_refs": true, "target": t})), ("一批", json!({"kind": "image", "model": "m", "no_refs": true, "targets": [t]})), ("整片", json!({"model": "v", "tier": "480p"})), ("试拍", json!({"model": "v", "tier": "480p", "only": shot})), ("重做", Value::Null)] {
            let b = if b.is_null() { json!({"model": "v", "tier": "480p", "redo": {"job_id": film, "idx": 0}}) } else { a.db().execute_batch("DELETE FROM segments; DELETE FROM jobs").unwrap(); b };
            let (x, y) = (ask(&b).await.unwrap(), ask(&b).await.unwrap()); let job = yes(&x).await.unwrap(); fail(); let left = points(&a, &u); if what == "整片" { film = job }
            assert_eq!((yes(&y).await, points(&a, &u)), (Err((409, "quote_stale".to_string())), left), "{what}");
            let z = match ask(&b).await { Ok(z) => { assert!(z["unsure"].is_string(), "{what}"); z } Err(e) => { assert_eq!((what, e.as_str()), ("一批", "unsure")); let mut b = b.clone(); b["again"] = json!(true); ask(&b).await.unwrap() } }; assert!(yes(&z).await.is_ok(), "{what}"); fail();
            if what == "试拍" { a.db().execute_batch("DELETE FROM segments; DELETE FROM jobs").unwrap(); let x = ask(&json!({"model": "v", "tier": "480p"})).await.unwrap(); film = yes(&x).await.unwrap(); a.db().execute("UPDATE segments SET status='done'", []).unwrap(); }
        }
        let _ = std::fs::remove_dir_all(d);
    }
    /// 还在做的一段：不能重做，也不能换成别的版本，不然没有人再去等它，花了钱的那一段就丢了。有了结果的都可以
    #[tokio::test] async fn a_part_still_being_made_is_left_alone() {
        let (a, d) = app(); let (u, p) = whole(&a); let me = || User { id: u.clone(), name: "boss".into(), admin: true, points: 900 }; let q = quote(me(), State(a.clone()), Json(json!({"project_id": p, "model": "v", "tier": "480p"}))).await.unwrap().0; let j = create(me(), State(a.clone()), Json(json!({"quote_id": q["id"], "request_id": "request-1", "confirmed": true}))).await.unwrap().0["id"].as_str().unwrap().to_string();
        let redo = async || quote(me(), State(a.clone()), Json(json!({"project_id": p, "model": "v", "tier": "720p", "redo": {"job_id": j, "idx": 0}}))).await.map(|_| ()).map_err(|e| (e.0.as_u16(), e.1["code"].as_str().unwrap_or("").to_string())); let take = async || adopt(me(), State(a.clone()), P((j.clone(), 0)), Json(json!({"asset": "two"}))).await.map(|_| ()).map_err(|e| (e.0.as_u16(), e.1["code"].as_str().unwrap_or("").to_string()));
        let put = |st: &str| { a.db().execute("UPDATE segments SET status=?,external='t1',asset='one',candidate='two',takes='[\"three\"]' WHERE job=? AND idx=0", [st, &j]).unwrap(); }; let see = || a.db().query_row("SELECT status||' '||asset||' '||candidate||' '||takes FROM segments WHERE job=? AND idx=0", [&j], |r| r.get::<_, String>(0)).unwrap(); let busy = Err((409, "busy".to_string()));
        for st in ["queued", "submitting", "running"] { put(st); assert_eq!((redo().await, take().await, see()), (busy.clone(), busy.clone(), format!("{st} one two [\"three\"]"))) }
        for st in ["done", "failed", "cancelled"] { put(st); assert_eq!((redo().await, take().await, see()), (Ok(()), Ok(()), "done two  [\"one\",\"three\"]".into())) }
        // 没说清晰度的，照原来那一段，不按这个模型默认的；说了的听他的
        a.db().execute("UPDATE jobs SET spec=json_set(spec,'$.tier','480p') WHERE id=?", [&j]).unwrap(); for (say, want) in [("", "480p"), ("720p", "720p")] { let mut b = json!({"project_id": p, "model": "v", "redo": {"job_id": j, "idx": 0}}); if !say.is_empty() { b["tier"] = json!(say) } assert_eq!(quote(me(), State(a.clone()), Json(b)).await.unwrap().0["tier"], want) } let _ = std::fs::remove_dir_all(d);
    }
    /// 图还在画，影片移到了回收站：画好了照样挂到那一镜上，恢复的时候就在那里
    #[tokio::test] async fn a_picture_made_while_the_film_is_in_the_bin_is_there_when_it_returns() {
        let (a, d) = app(); let (u, p) = film(&a); seed(&a, &u, &p, "seg_t", "running", "t1"); a.db().execute("UPDATE segments SET payload=json_set(payload,'$.target',json(?))", [json!({"type": "still", "shot_id": "s1", "fill": true, "was": ""}).to_string()]).unwrap(); let r = active(&a).remove(0); a.db().execute("UPDATE projects SET deleted=5", []).unwrap();
        let file = a.dir.join("assets/ast_t.png"); std::fs::write(&file, b"x").unwrap(); assert!(store(&a, &r, "image", vec![media::Made { id: "ast_t".into(), file, info: json!({"video": true, "w": 8, "h": 8}) }], 0).await.is_ok()); assert_eq!(a.db().query_row("SELECT deleted FROM projects", [], |r| r.get::<_, i64>(0)).unwrap(), 5);
        a.db().execute("UPDATE projects SET deleted=0", []).unwrap(); assert_eq!(a.project(&User { id: u, name: "".into(), admin: true, points: 0 }, &p).unwrap().doc.shots[1].still, "ast_t"); let _ = std::fs::remove_dir_all(d);
    }
    /// 图还在画，分镜重新排过了，编号还是那几个：旧画面不挂到新的镜头上，新的镜头照样能下单，旧的说不准也不拦着它。只改几个字的还算原来那一镜
    #[test] fn a_picture_for_the_old_storyboard_stays_off_the_new_one() {
        let (a, d) = app(); let (u, p) = film(&a); let doc = |a: &S| a.project(&User { id: u.clone(), name: "".into(), admin: true, points: 0 }, &p).unwrap().doc; let t = |of: Option<String>| { let mut t = json!({"type": "still", "shot_id": "s1", "fill": true, "was": ""}); if let Some(x) = of { t["of"] = json!(x) } t };
        let old = about(&doc(&a), &t(None)); let going = |t: Value| vec![(None, None, json!({"target": t}))]; let act = |x: &str| { a.edit(&u, &p, |d| d.shots[1].action = x.into()).map(|_| ()).unwrap(); doc(&a) };
        seed(&a, &u, &p, "seg_o", "failed", ""); a.db().execute("UPDATE segments SET error=?,payload=json_set(payload,'$.target',json(?))", params![UNSURE, t(old.clone()).to_string()]).unwrap(); let held = |d: &Doc| doubts(&a.db(), &p, d).len();
        let same = act("他慢慢走过来，停下"); assert!(needless(&same, &t(old.clone()), &going(t(old.clone())))); assert_eq!(held(&same), 1);
        let other = act("海浪拍在礁石上，灯塔的光扫过去"); assert!(!needless(&other, &t(about(&other, &t(None))), &going(t(old.clone())))); assert_eq!(held(&other), 0);
        hang(&a.db(), &u, &p, &t(old.clone()), "ast_old").unwrap(); assert_eq!(doc(&a).shots[1].still, ""); hang(&a.db(), &u, &p, &t(about(&other, &t(None))), "ast_new").unwrap(); assert_eq!(doc(&a).shots[1].still, "ast_new");
        // 升级以前下的单没记这一栏，照老样子挂
        a.edit(&u, &p, |d| d.shots[1].still.clear()).map(|_| ()).unwrap(); hang(&a.db(), &u, &p, &t(None), "ast_was").unwrap(); assert_eq!(doc(&a).shots[1].still, "ast_was");
        assert!(near("奔向栏杆　他跑到栏杆边", "奔向栏杆　他跑到栏杆边，风很大") && !near("奔向栏杆　他跑到栏杆边", "开场　码头的清晨")); assert!(near("码头　", "码头　雨夜的旧码头，木板湿滑，远处有一盏渡轮的灯") && near("开场　他在雨里奔跑，撞翻了路边的水果摊，头也不回", "开场　他在雨里奔跑"), "写细了、删短了的还算原来那一镜"); let _ = std::fs::remove_dir_all(d);
    }
    /// 画着的时候有人确认了原来那张：不换掉，新的在素材里，这一段记着没换上；报价以后才确认的，下单时就不画了。下单时就确认过的，是特意要重画，照换
    #[tokio::test] async fn a_confirmed_picture_is_not_swapped() {
        let (a, d) = app(); let (u, p) = film(&a); let shot = |a: &S| a.project(&User { id: u.clone(), name: "".into(), admin: true, points: 0 }, &p).unwrap().doc; let set = |f: &dyn Fn(&mut Shot)| a.edit(&u, &p, |d| f(&mut d.shots[1])).map(|_| ()).unwrap();
        set(&|s| s.still = "ast_old".into()); let t = |ok: bool| json!({"type": "still", "shot_id": "s1", "fill": true, "was": "ast_old", "ok": ok}); assert!(!needless(&shot(&a), &t(false), &[]));
        seed(&a, &u, &p, "seg_c", "running", "t1"); a.db().execute("UPDATE segments SET payload=json_set(payload,'$.target',json(?))", [t(false).to_string()]).unwrap(); let r = active(&a).remove(0); set(&|s| s.still_ok = true); assert!(needless(&shot(&a), &t(false), &[]) && !needless(&shot(&a), &t(true), &[]));
        let file = a.dir.join("assets/ast_c.png"); std::fs::write(&file, b"x").unwrap(); assert!(store(&a, &r, "image", vec![media::Made { id: "ast_c".into(), file, info: json!({"video": true, "w": 8, "h": 8}) }], 0).await.is_ok());
        let s = shot(&a).shots[1].clone(); assert_eq!((s.still.as_str(), s.still_ok, count(&a, "assets")), ("ast_old", true, 1)); assert_eq!(view(&a, &u, "job_seg_c").unwrap()["segments"][0]["loose"], true);
        assert!(hang(&a.db(), &u, &p, &t(true), "ast_new").unwrap()); let s = shot(&a).shots[1].clone(); assert_eq!((s.still.as_str(), s.still_ok), ("ast_new", false)); let _ = std::fs::remove_dir_all(d);
    }
    /// 数据库写不进去（磁盘满了）：不算做完，也不算没成，过一会儿重来。写得进去了就一次写全：入库、结清、挂到镜头上；同一段收两次也只有一份
    #[tokio::test] async fn a_full_disk_loses_nothing() {
        let (a, d) = app(); let (u, p) = film(&a); seed(&a, &u, &p, "seg_f", "running", "t1"); a.db().execute("UPDATE segments SET payload=json_set(payload,'$.target',json(?))", [json!({"type": "still", "shot_id": "s0", "fill": true, "was": ""}).to_string()]).unwrap(); let r = active(&a).remove(0);
        let one = || { let id = format!("ast_{}", token(10)); let file = a.dir.join("assets").join(format!("{id}.png")); std::fs::write(&file, b"x").unwrap(); media::Made { id, file, info: json!({"video": true, "w": 8, "h": 8}) } }; let files = || std::fs::read_dir(a.dir.join("assets")).unwrap().count();
        a.db().execute_batch("PRAGMA query_only=ON").unwrap(); assert!(matches!(store(&a, &r, "image", vec![one()], 0).await, Err(No::Later(60_000)))); a.db().execute_batch("PRAGMA query_only=OFF").unwrap(); assert_eq!((row(&a, "seg_f").0.as_str(), files(), points(&a, &u)), ("running", 0, 98));
        assert!(store(&a, &r, "image", vec![one(), one()], 2).await.is_ok()); let (asset, takes, note): (String, String, String) = a.db().query_row("SELECT asset,takes,note FROM segments WHERE id='seg_f'", [], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).unwrap();
        let shot = a.project(&User { id: u.clone(), name: "".into(), admin: true, points: 0 }, &p).unwrap().doc.shots[0].clone(); assert_eq!((shot.still, serde_json::from_str::<Vec<String>>(&takes).unwrap().len(), files()), (asset, 1, 2)); assert!(note.contains("另外 2 张没有取回来"), "{note}");
        assert!(store(&a, &r, "image", vec![one()], 0).await.is_ok()); assert_eq!((files(), count(&a, "assets"), points(&a, &u)), (2, 2, 98)); let _ = std::fs::remove_dir_all(d);
    }
    /// 一单给四张的（Midjourney 就是）：有一张头一次没取下来，隔几秒再取，四张都留着
    #[tokio::test] async fn four_pictures_for_one_order_are_all_kept() {
        if !crate::app::tests::has("ffprobe") { return } let (a, d) = app(); let (u, p) = film(&a);
        relay(&a, json!([{"id": "m", "modality": "image", "managed_pricing": {"base_points": 1}}]), |k, n| match k { "" => (200, json!({"id": "t1", "status": "completed", "output_urls": ["/f/1.png", "/f/2.png", "/f/3.png", "/f/4.png"]})), "/f/3.png" if n == 1 => (503, json!("busy")), _ => (200, json!({"id": "t1", "status": "processing"})) }).await;
        seed(&a, &u, &p, "seg_m", "queued", ""); let w = tokio::spawn(worker(a.clone())); until(20, || row(&a, "seg_m").0 == "done").await; w.abort(); let v = view(&a, &u, "job_seg_m").unwrap(); let s = &v["segments"][0]; assert_eq!((s["takes"].as_array().unwrap().len(), count(&a, "assets"), s["note"].as_str().unwrap().contains("没有取回来")), (3, 4, false)); let _ = std::fs::remove_dir_all(d);
    }
    /// 新手版挑了旧的一次当成片：记下挑的是哪一次、当时最新的是哪一次；还在拍的、没拍成的不算“最新的一次”；别的档位不记
    #[tokio::test] async fn an_entry_film_remembers_which_take_it_is() {
        let (a, d) = app(); let u = create_user(&a, "boss", "12345678", true, true).unwrap(); let mut f = Doc::blank(); crate::story::graded(&mut f, "entry", "海边日出").unwrap(); let p = new_project(&a.db(), &u, &f).unwrap().id;
        for (i, (s, st, asset)) in [("one", "done", "ast_1"), ("two", "done", "ast_2"), ("bad", "failed", ""), ("now", "queued", "")].into_iter().enumerate() { seed(&a, &u, &p, s, st, ""); a.db().execute("UPDATE jobs SET kind='video',created=? WHERE id='job_'||?", params![1000 + i as i64, s]).unwrap(); a.db().execute("UPDATE segments SET asset=? WHERE id=?", [asset, s]).unwrap(); }
        let cut = async |j: &str| { let me = User { id: u.clone(), name: "boss".into(), admin: true, points: 0 }; let _ = rough_cut(me.clone(), State(a.clone()), P(p.clone()), Json(json!({"job_id": j}))).await.map_err(|e| format!("{:?}", e.1)).unwrap(); let d = a.project(&me, &p).unwrap().doc; (d.film.job, d.film.last, d.timeline[0].asset.clone()) };
        assert_eq!(cut("job_one").await, ("job_one".into(), "job_two".into(), "ast_1".into())); assert_eq!(cut("job_two").await, ("job_two".into(), "job_two".into(), "ast_2".into())); a.edit(&u, &p, |d| { d.level = "plus".into(); d.film = Default::default() }).unwrap(); assert_eq!(cut("job_one").await.0, ""); let _ = std::fs::remove_dir_all(d);
    }
    /// 没拍成的一段、片子被删掉的一段，重做成了直接用上：没有旧片可比，不用再点一次“采用”
    #[tokio::test] async fn a_redo_fills_a_piece_that_never_came() {
        let (a, d) = app(); let (u, p) = film(&a);
        for (o, r, st) in [("seg_a", "seg_ra", "failed"), ("seg_b", "seg_rb", "done")] {
            seed(&a, &u, &p, o, st, ""); a.db().execute("UPDATE segments SET error='没有拍成' WHERE id=?1 AND status='failed'", [o]).unwrap(); seed(&a, &u, &p, r, "running", "t"); a.db().execute("UPDATE jobs SET kind='redo',parent='job_'||?,parent_idx=0 WHERE id='job_'||?", [o, r]).unwrap(); assert!(finish(&a, r, "done", "", "new", "").unwrap());
            assert_eq!(a.db().query_row("SELECT status||'|'||asset||'|'||candidate||'|'||error||'|'||was||'|'||why FROM segments WHERE id=?", [o], |x| x.get::<_, String>(0)).unwrap(), if st == "failed" { "done|new|||failed|没有拍成" } else { "done|new||||" }, "{o}"); assert_eq!(view(&a, &u, &format!("job_{o}")).unwrap()["failed"], 0);
        }
        let _ = std::fs::remove_dir_all(d);
    }
    /// 同一段重做了两次，第一次的还没有采用：三个版本都在。采用哪一个、都不要，花了钱的都不会丢
    #[tokio::test] async fn every_paid_take_is_kept() {
        let (a, d) = app(); let (u, p) = film(&a); seed(&a, &u, &p, "seg_o", "done", ""); a.db().execute("UPDATE segments SET asset='old'", []).unwrap();
        for (s, n) in [("seg_1", "one"), ("seg_2", "two")] { seed(&a, &u, &p, s, "running", "t"); a.db().execute("UPDATE jobs SET kind='redo',parent='job_seg_o',parent_idx=0 WHERE id='job_'||?", [s]).unwrap(); assert!(finish(&a, s, "done", "", n, "").unwrap() && !finish(&a, s, "done", "", n, "").unwrap()) }
        let see = || a.db().query_row("SELECT asset||' '||candidate||' '||takes FROM segments WHERE id='seg_o'", [], |r| r.get::<_, String>(0)).unwrap(); let go = async |b: Value| { let _ = adopt(User { id: u.clone(), name: "boss".into(), admin: true, points: 0 }, State(a.clone()), P(("job_seg_o".into(), 0)), Json(b)).await.unwrap(); see() };
        assert_eq!(see(), r#"old two ["one"]"#); assert_eq!(go(json!({"asset": "one"})).await, r#"one two ["old"]"#); assert_eq!(go(json!({"discard": true})).await, r#"one  ["two","old"]"#); assert_eq!(go(json!({"asset": "two"})).await, r#"two  ["one","old"]"#); let _ = std::fs::remove_dir_all(d);
    }
}
