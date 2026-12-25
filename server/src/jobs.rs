//! 模型、报价、任务（PPT 49–53、61–62、68 页）。
//! 一次确认只产生一笔提交：报价只能用一次，请求号重复返回同一任务；扣点和退点都有唯一流水号。
use crate::app::*;
use crate::doc::*;
use crate::relay::{self, Model, NEED_PUBLIC, Task, UNSURE};
use crate::{media, plan};
use axum::extract::{Json, Path as P, State};
use rusqlite::{OptionalExtension, params};
use serde_json::{Value, json};
use std::collections::{HashMap, HashSet};
use std::time::Duration;

const QUOTE_TTL: i64 = 15 * 60_000;
/// 一个任务最多跟踪多久；中转站长期没有结果就停下来，不让它一直转
const PATIENCE: i64 = 24 * 3_600_000;

pub async fn models(u: User, State(a): State<S>, P(id): P<String>) -> R {
    let p = a.project(&u, &id)?; let d = &p.doc; let all = relay::videos(&a).await;
    let stills = d.shots.iter().filter(|s| !s.still.is_empty()).count(); let looks = d.actors.iter().filter(|x| x.wear.iter().any(|w| !w.look_id.is_empty())).count(); let multi = stills + looks > 2;
    let best = all.iter().find(|m| m.ratio(&d.aspect) && (d.duration_ms <= m.max_ms || !d.one_take) && if multi { m.mode == "multi" } else { stills == 2 && m.mode == "frames" }).map(|m| m.id.clone());
    let mut v: Vec<Value> = all.iter().map(|m| {
        let fits = d.duration_ms <= m.max_ms; let ratio = m.ratio(&d.aspect); let max = m.max_ms / 1000;
        let limit = if !ratio { format!("不支持 {} 画幅。", d.aspect) } else if fits { String::new() } else if d.one_take { format!("单次最长 {max} 秒，本片选了一镜到底，不能拆段。可缩短片长、换模型，或改为允许切镜。") } else { format!("单次最长 {max} 秒，会按完整动作拆段生成再剪回原顺序。") };
        let (fit, desc, tag) = match m.mode { "stills" => ("免费，用来检查节奏和字幕", "把已有分镜图按时长排成视频，不调用生成模型，也不消耗点数。", "不含 AI 画面".into()), "multi" => ("适合多图参考方案", "用定妆图、场景图和分镜图约束人物与环境，按顺序描述各个镜头。", format!("最多 {} 张参考图", m.refs)), "frames" => ("适合首尾画面已确定的版本", "用第一张和最后一张作为首尾帧，中间动作按时间写入提示词。", "首尾帧".into()), _ => ("只用文字生成", "按镜头提示词生成，不参考图片。", "文生视频".into()) };
        json!({"id": m.id, "name": m.name, "mode": m.mode, "fit": fit, "desc": desc, "tags": [tag, if m.mode == "stills" { "服务器合成".into() } else { format!("单次 {}–{max} 秒", m.min_ms / 1000) }], "tiers": m.tiers, "max_ms": m.max_ms, "points_per_second": m.pps, "fits": fits, "limit": limit, "usable": ratio && (fits || !d.one_take), "recommended": best.as_ref() == Some(&m.id)})
    }).collect();
    v.sort_by_key(|m| (m["recommended"] != true, m["usable"] != true));
    Ok(Json(json!({"models": v, "relay": relay::on(&a), "public": relay::public(&a).is_some(), "reason": if multi { "本片有多张定妆图、场景图和分镜图，先推荐能同时参考多图的模型。" } else if stills < d.shots.len() { "参考图较少，可用首尾帧方案，或先补齐分镜图。" } else { "参考图不多，可以用首尾帧方案，或直接按文字生成。" }})))
}

/// 切成可单独生成的段：能一次生成就一段；否则按场次，场次太长再按镜头边界
pub fn segments(d: &Doc, m: &Model) -> Result<Vec<(String, i64, i64, Vec<String>)>, String> {
    let fits = d.duration_ms <= m.max_ms;
    if d.one_take && !fits { return Err(format!("{}单次最长 {} 秒，一镜到底不能拆成多段。请缩短片长、换模型或改为允许切镜。", m.name, m.max_ms / 1000)) }
    if d.shots.is_empty() { return Err("还没有分镜。".into()) }
    if fits && (!d.segmented || d.one_take) { return Ok(vec![(d.title.clone(), 0, d.duration_ms, d.shots.iter().map(|s| s.id.clone()).collect())]) }
    let mut out: Vec<(String, i64, i64, Vec<String>)> = vec![];
    for sc in &d.scenes {
        let first = out.len();
        for s in d.shots.iter().filter(|s| s.scene_id == sc.id) {
            if s.end_ms - s.start_ms > m.max_ms { return Err(format!("镜头“{}”长 {} 秒，超过{}的单次上限。可以自动拆镜再生成。", s.title, plan::sec(s.end_ms - s.start_ms), m.name)) }
            let same = out.len() > first; match out.last_mut() { Some(l) if same && s.end_ms - l.1 <= m.max_ms => { l.2 = s.end_ms; l.3.push(s.id.clone()) } _ => out.push((sc.title.clone(), s.start_ms, s.end_ms, vec![s.id.clone()])) }
        }
        let n = out.len() - first; if n > 1 { for (k, o) in out[first..].iter_mut().enumerate() { o.0 = format!("{}（{}/{n}）", o.0, k + 1) } }
    }
    Ok(out)
}

/// 发给模型的完整请求。在报价时就定稿，任务执行的一定是用户确认过的这一版。
fn payload(a: &App, d: &Doc, m: &Model, ids: &[String], start: i64, end: i64, tier: &str, plain: bool) -> Result<Value, String> {
    let secs = m.fit(end - start);
    if m.mode == "stills" { return Ok(json!({"shots": ids, "res": tier, "doc": Doc { chat: vec![], raw: vec![], parse: vec![], timeline: vec![], ..d.clone() }})) }
    let mut refs: Vec<(String, String)> = vec![]; // (素材, 说明)
    let add = |x: &str, w: String, refs: &mut Vec<(String, String)>| { if !x.is_empty() && !refs.iter().any(|r| r.0 == x) && refs.len() < m.refs { refs.push((x.into(), w)) } };
    let d = &plan::settle(d); let shots: Vec<&Shot> = d.shots.iter().filter(|s| ids.contains(&s.id)).collect();
    let text: String = if !d.prompts.edited.is_empty() && ids.len() == d.shots.len() { d.prompts.edited.clone() } else {
        let part = Doc { shots: shots.iter().map(|s| { let mut s = (*s).clone(); s.start_ms -= start; s.end_ms -= start; s }).collect(), lines: d.lines.iter().filter(|l| l.start_ms >= start && l.start_ms < end).map(|l| { let mut l = l.clone(); l.start_ms -= start; l.end_ms -= start; l }).collect(), duration_ms: end - start, platform: String::new(), prompts: Prompts::default(), ..d.clone() };
        plan::prompts(&part).1
    };
    let mode = if plain || m.mode == "text" { "text_to_video" } else if m.mode == "frames" {
        let k: Vec<&&Shot> = shots.iter().filter(|s| !s.still.is_empty()).collect();
        if let (Some(f), Some(l)) = (k.first(), k.last()) { add(&f.still, "首帧".into(), &mut refs); if m.has("keyframe") { add(&l.still, "尾帧".into(), &mut refs) } }
        match refs.len() { 0 => "text_to_video", 1 if m.has("i2v") => "image_to_video", 1 => { let f = refs[0].0.clone(); refs.push((f, "尾帧".into())); "first_last_frame" } _ => "first_last_frame" }
    } else {
        for x in &d.actors { if !shots.iter().any(|s| s.actors.contains(&x.id)) { continue }
            if let Some(l) = d.look_for(x, &shots[0].scene_id) { add(&l.asset, format!("{}的定妆图，全片保持这个长相和服装", x.name), &mut refs) } else if !x.photo.is_empty() && x.consent { add(&x.photo, format!("{}的长相参考", x.name), &mut refs) } }
        for s in d.scenes.iter().filter(|s| shots.iter().any(|x| x.scene_id == s.id)) { add(&s.place.asset, format!("“{}”的场景图", s.place.name), &mut refs); for m in &s.place.more { add(&m.asset, format!("“{}”的局部：{}", s.place.name, if m.note.is_empty() { "细节参考" } else { &m.note }), &mut refs) } }
        for s in &shots { if !s.still.is_empty() { let n = d.shots.iter().position(|x| x.id == s.id).unwrap() + 1; add(&s.still, format!("镜头 {n:02} 的分镜图"), &mut refs) } }
        if refs.is_empty() { "text_to_video" } else { "multi_ref" }
    };
    if mode == "text_to_video" && !m.has("t2v") { return Err(format!("{}必须有参考图，请先补上分镜图。", m.name)) }
    for (r, w) in &refs { media::file_of(a, r).ok_or_else(|| format!("参考图读取失败：{w}"))?; }
    let intro = if mode == "multi_ref" { refs.iter().enumerate().map(|(i, r)| format!("@图{} 是{}。", i + 1, r.1)).collect::<Vec<_>>().join("\n") + "\n\n" } else { String::new() };
    let prompt = format!("{intro}{text}"); if prompt.chars().count() > m.prompt_max() { return Err(format!("提示词有 {} 字，{}最多 {} 字。可以分段生成，或精简镜头描述。", prompt.chars().count(), m.name, m.prompt_max())) }
    let cost = m.points(match mode { "text_to_video" => "t2v", "image_to_video" => "i2v", "first_last_frame" => "keyframe", _ => "omni_ref" }, secs);
    let mut b = json!({"model": m.id, "mode": mode, "prompt": prompt, "ratio": d.aspect, "duration": secs}); if !tier.is_empty() { b["resolution"] = json!(tier) }
    Ok(json!({"shots": ids, "refs": refs, "path": "/openapi/v1/generations", "request": b, "cost": cost}))
}

pub async fn quote(u: User, State(a): State<S>, Json(b): Json<Value>) -> R {
    if b["kind"] == "image" { return quote_image(u, a, b).await }
    let p = a.project(&u, b["project_id"].as_str().unwrap_or(""))?; let d = &p.doc;
    let all = relay::videos(&a).await; let m = all.iter().find(|m| b["model"] == m.id.as_str()).cloned().ok_or_else(|| bad("请选择一个模型。"))?;
    let tier = b["tier"].as_str().map(String::from).filter(|t| m.tiers.contains(t)).unwrap_or(m.tier.clone()); let m = m.at(&tier); let paid = m.mode != "stills";
    if !m.ratio(&d.aspect) { return Err(err(422, "incompatible", format!("{}不支持 {} 画幅。", m.name, d.aspect), json!({}))) }
    let block: Vec<plan::Issue> = plan::check(d).into_iter().filter(|i| i.level == "block").collect();
    if !block.is_empty() { return Err(err(422, "blocked", format!("还有 {} 处需要先处理，才能报价。", block.len()), json!({"issues": block}))) }
    let mut segs = if b["redo"].is_object() || b["only"].is_string() { Ok(vec![]) } else { segments(d, &m) }.map_err(|e| err(422, "incompatible", e, json!({"split_ms": if d.shots.iter().any(|s| s.end_ms - s.start_ms > m.max_ms) && !d.one_take { m.max_ms } else { 0 }, "alternatives": all.iter().filter(|x| x.id != m.id && x.max_ms >= d.duration_ms && x.ratio(&d.aspect)).map(|x| x.name.clone()).collect::<Vec<_>>()})))?;
    // 只重做一段：沿用原任务的分段边界
    let (mut parent, mut pidx) = (None, None);
    if let Some(j) = b["redo"]["job_id"].as_str() {
        let i = b["redo"]["idx"].as_i64().unwrap_or(-1);
        let s = a.db().query_row("SELECT s.title,s.start_ms,s.end_ms,s.payload FROM segments s JOIN jobs j ON j.id=s.job WHERE s.job=? AND s.idx=? AND j.user=? AND j.project=?", params![j, i, u.id, p.id], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?, r.get::<_, i64>(2)?, r.get::<_, String>(3)?))).optional()?.ok_or_else(gone)?;
        let old: Vec<String> = serde_json::from_value(serde_json::from_str::<Value>(&s.3)?["shots"].clone())?;
        let ids: Vec<String> = d.shots.iter().filter(|x| x.start_ms >= s.1 && x.end_ms <= s.2).map(|x| x.id.clone()).collect();
        if ids.is_empty() || d.shots.iter().filter(|x| ids.contains(&x.id)).map(|x| x.end_ms - x.start_ms).sum::<i64>() != s.2 - s.1 { return Err(err(422, "changed", "这一段的镜头边界已经改过，和原任务对不上，请重新生成全片。", json!({"was": old}))) }
        if s.2 - s.1 > m.max_ms { return Err(err(422, "incompatible", format!("这一段长 {} 秒，{}单次最长 {} 秒。请换模型，或重新生成全片。", plan::sec(s.2 - s.1), m.name, m.max_ms / 1000), json!({}))) }
        segs = vec![(s.0, s.1, s.2, ids)]; parent = Some(j.to_string()); pidx = Some(i);
    }
    let (mut list, mut points) = (vec![], 0);
    // 只拿一镜试拍，比较不同模型
    let trial = b["only"].as_str().filter(|x| !x.is_empty()).map(String::from); if let Some(x) = &trial { let x = d.shot(x).ok_or_else(gone)?; segs = vec![(format!("试拍 {}", x.title), x.start_ms, x.end_ms.min(x.start_ms + m.max_ms), vec![x.id.clone()])] }
    for (t, s, e, ids) in &segs {
        let pl = payload(&a, d, &m, ids, *s, *e, &tier, b["no_refs"] == true).map_err(|e| err(422, "asset", e, json!({})))?; let secs = if paid { m.fit(e - s) } else { 0 }; let pt = secs * m.pps;
        if pl["refs"].as_array().is_some_and(|r| !r.is_empty()) && relay::public(&a).is_none() { return Err(err(422, "public_url", NEED_PUBLIC, json!({}))) }
        points += pt; list.push(json!({"title": t, "start_ms": s, "end_ms": e, "secs": secs, "points": pt, "payload": pl}));
    }
    let sum: Option<f64> = list.iter().map(|s| s["payload"]["cost"].as_f64()).sum();
    let provider = if paid { price(m.cost, sum) } else { "服务器合成，免费".into() };
    let id = format!("quo_{}", token(8)); let exp = now() + QUOTE_TTL;
    let show: Vec<Value> = list.iter().map(|s| json!({"title": s["title"], "start_ms": s["start_ms"], "end_ms": s["end_ms"], "secs": s["secs"], "points": s["points"], "refs": s["payload"]["refs"], "prompt": s["payload"]["request"]["prompt"]})).collect();
    let spec = json!({"tier": tier, "aspect": d.aspect, "segments": list, "parent": parent, "parent_idx": pidx, "provider": provider, "trial": trial});
    a.db().execute("INSERT INTO quotes VALUES(?,?,?,'video',?,?,?,?,?,?,NULL)", params![id, p.id, u.id, m.id, p.seq, plan::fingerprint(d), spec.to_string(), points, exp])?;
    Ok(Json(json!({"id": id, "model": m.name, "model_id": m.id, "tier": tier, "aspect": d.aspect, "ms": segs.iter().map(|s| s.2 - s.1).sum::<i64>(), "segments": show, "points": points, "points_per_second": m.pps, "provider": provider, "expires": exp, "version": p.version, "seq": p.seq, "balance": u.points, "usual_ms": usual(&a, &m.id, "video"), "mode": if segs.len() > 1 { format!("分 {} 段生成", segs.len()) } else if d.one_take { "单次生成，一镜到底".into() } else { "单次生成，允许切镜".into() }})))
}

/// 封装层公布了价格表，能算出这一单扣多少；底层中转站只公布基础价，就不替它算，做完后显示实扣
fn price(c: f64, sum: Option<f64>) -> String { if let Some(n) = sum { format!("中转站 {} 积分", (n * 100.0).round() / 100.0) } else if c > 0.0 { format!("中转站基础价 {c} 积分，按清晰度和时长结算，做完显示实扣") } else { "以中转站结算为准，做完显示实扣".into() } }
fn cap(m: &Value) -> usize { let p = &m["params_schema"]; if p["modes"].as_array().is_some_and(|l| !l.is_empty() && !l.iter().any(|x| x == "i2i")) { 0 } else { p["ref_limits"]["image"].as_u64().unwrap_or(4) as usize } }
pub async fn image_models(_: User, State(a): State<S>) -> R { Ok(Json(json!(relay::images(&a).await.iter().map(|m| json!({"id": m["id"], "name": m["name"], "max_refs": cap(m)})).collect::<Vec<_>>()))) }
/// 一张图要发给模型的完整请求
fn image_item(a: &App, d: &Doc, m: &Value, t: &Value, note: &str, keep: bool, no_refs: bool) -> R<(String, Value, String, Vec<String>, Option<f64>)> {
    let mut refs: Vec<String> = vec![]; let style = media::style_words(d);
    let (title, prompt) = match t["type"].as_str().unwrap_or("") {
        "look" => { let x = d.actor(t["actor_id"].as_str().unwrap_or("")).ok_or_else(gone)?; if !x.photo.is_empty() { if !x.consent { return Err(err(422, "consent", format!("先确认{}的照片已获使用授权。", x.name), json!({}))) } refs.push(x.photo.clone()) }
            let trial = t["trial"].as_str().map(|m| crate::lexicon::words_of("mediums", m)).filter(|w| !w.is_empty()).unwrap_or(style); (format!("{}定妆", x.name), format!("人物定妆图，胸像，正面，表情自然。{}{}。画面：{trial}。{}", x.features, if note.is_empty() { String::new() } else { format!("，服装：{note}") }, if refs.is_empty() { "" } else { "保持参考照片里的长相，只换服装和画面形式。" })) }
        "scene" => { let x = d.scene(t["scene_id"].as_str().unwrap_or("")).ok_or_else(gone)?; let part = t["part"].as_str().unwrap_or("").trim();
            if part.is_empty() { ("场景图".into(), format!("空镜场景图，没有人物。{}。{}画面：{style}。", or(&plan::place_words(d, x), &x.title), if note.is_empty() { String::new() } else { format!("{note}。") })) } else { if !x.place.asset.is_empty() { refs.push(x.place.asset.clone()) } ("局部图".into(), format!("局部特写：{part}，属于这个场景：{}。没有人物，和参考图里的环境、光线一致。{}画面：{style}。", or(&plan::place_words(d, x), &x.title), if note.is_empty() || note == part { String::new() } else { format!("{note}。") })) } }
        // 选画风前，用自己的故事试画一张
        "style" => { let i = crate::lexicon::item("styles", t["style_id"].as_str().unwrap_or("")); if i.is_null() { return Err(gone()) } let me = if crate::lexicon::style_fits(t["style_id"].as_str().unwrap_or(""), &d.medium) { d.medium.clone() } else { i["mediums"][0].as_str().unwrap_or("").into() }; let what = d.shots.first().map(|s| s.action.clone()).filter(|x| !x.is_empty()).or_else(|| d.form.get(&d.video_type).and_then(|f| f.values().find(|x| !x.is_empty()).cloned())).unwrap_or_else(|| "一个人站在傍晚的街口".into());
            (format!("{}样张", i["name"].as_str().unwrap_or("")), format!("电影画面单帧：{}。{}画面：{}，{}。", what.trim_end_matches('。'), if note.is_empty() { String::new() } else { format!("{note}。") }, crate::lexicon::words_of("mediums", &me), i["words"].as_str().unwrap_or(""))) }
        "still" => { let i = d.shots.iter().position(|x| x.id == t["shot_id"]).ok_or_else(gone)?; let x = &d.shots[i]; for c in x.actors.iter().filter_map(|c| d.actor(c)) { if let Some(l) = d.look_for(c, &x.scene_id) { if !l.asset.is_empty() { refs.push(l.asset) } } } if let Some(s) = d.scene(&x.scene_id) { if !s.place.asset.is_empty() { refs.push(s.place.asset.clone()) } refs.extend(s.place.more.iter().filter(|m| !m.asset.is_empty()).map(|m| m.asset.clone())) } if keep && !x.still.is_empty() { refs.insert(0, x.still.clone()) }
            (format!("镜头 {:02} 分镜图", i + 1), format!("电影分镜单帧。{}\n{}\n画面：{style}。", plan::prompts(d).0[i].single, if note.is_empty() { String::new() } else { format!("修改要求：{note}") })) }
        _ => return Err(bad("不知道要画什么。")),
    };
    let mut seen = HashSet::new(); refs.retain(|r| seen.insert(r.clone())); refs.truncate(cap(m)); if no_refs { refs.clear() } for r in &refs { media::file_of(a, r).ok_or_else(|| bad("参考图找不到了，请重新选择。"))?; }
    if !refs.is_empty() && relay::public(a).is_none() { return Err(err(422, "public_url", NEED_PUBLIC, json!({}))) }
    let has = |k: &str, v: &str| m["params_schema"][k].as_array().is_some_and(|l| l.iter().any(|x| x == v)); let mut q = json!({"model": m["id"], "prompt": prompt}); let ratio = if t["type"] == "look" { "1:1" } else if t["type"] == "style" { "16:9" } else { &d.aspect }; if has("aspect", ratio) { q["aspect_ratio"] = json!(ratio) } if let Some(r) = ["1k", "2k"].into_iter().find(|r| has("resolution", r)).or(m["params_schema"]["resolution"][0].as_str()) { q["resolution"] = json!(r) }
    let cost = relay::points(m, "", q["resolution"].as_str().unwrap_or(""), 0); let pl = json!({"target": t, "image": true, "refs": refs.iter().map(|r| json!([r, "参考图"])).collect::<Vec<_>>(), "path": if refs.is_empty() { "/v1/images/generations" } else { "/v1/images/edits" }, "request": q, "cost": cost}); Ok((title, pl, prompt, refs, cost))
}
fn or(a: &str, b: &str) -> String { if a.trim().is_empty() { b.into() } else { a.into() } }
async fn quote_image(u: User, a: S, b: Value) -> R {
    let p = a.project(&u, b["project_id"].as_str().unwrap_or(""))?; let d = &p.doc; let batch = b["targets"].as_array().cloned(); let list = batch.clone().unwrap_or_else(|| vec![b["target"].clone()]); if list.is_empty() || list.len() > 80 { return Err(bad("一次画 1 到 80 张。")) }
    let m = relay::images(&a).await.into_iter().find(|m| b["model"].as_str().is_none_or(str::is_empty) || m["id"] == b["model"]).ok_or_else(|| err(422, "not_ready", "还没有可用的生图模型。可以上传图片，或请管理员在“设置 → 中转站”里选用。", json!({})))?;
    let note = b["prompt"].as_str().unwrap_or("").trim(); let mut segs = vec![]; let mut sum = Some(0.0); let mut first = None;
    for t in list { let mut t = t; if batch.is_some() { t["fill"] = json!(true); if let Some(s) = t["shot_id"].as_str().and_then(|x| d.shot(x)) { t["was"] = json!(s.still) } }
        let (title, pl, prompt, refs, cost) = image_item(&a, d, &m, &t, note, b["keep_layout"] == true, b["no_refs"] == true)?; sum = sum.zip(cost).map(|(a, b)| a + b); segs.push(json!({"title": title, "start_ms": 0, "end_ms": 0, "points": 1, "payload": pl})); if first.is_none() { first = Some((prompt, refs, title)) } }
    let (prompt, refs, title) = first.unwrap(); let points = segs.len() as i64; let id = format!("quo_{}", token(8)); let exp = now() + QUOTE_TTL; let provider = price(m["credit_cost"].as_f64().unwrap_or(0.0) * points as f64, sum); let name = m["name"].as_str().unwrap_or("生图");
    a.db().execute("INSERT INTO quotes VALUES(?,?,?,'image',?,?,'',?,?,?,NULL)", params![id, p.id, u.id, name, p.seq, json!({"segments": segs, "provider": provider}).to_string(), points, exp])?;
    Ok(Json(json!({"id": id, "model": m["name"], "points": points, "count": points, "provider": provider, "prompt": prompt, "refs": refs, "expires": exp, "balance": u.points, "title": title, "usual_ms": usual(&a, name, "image")})))
}

pub async fn create(u: User, State(a): State<S>, Json(b): Json<Value>) -> R {
    let (qid, req) = (b["quote_id"].as_str().unwrap_or(""), b["request_id"].as_str().unwrap_or(""));
    if b["confirmed"] != true { return Err(err(422, "confirm", "请先核对费用和素材，再确认生成。", json!({}))) }
    if req.len() < 8 || req.len() > 80 { return Err(bad("缺少请求号。")) }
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
        if tx.execute("UPDATE users SET points=points-? WHERE id=? AND points>=?", params![q.5, u.id, q.5])? == 0 { return Err(err(402, "points", format!("点数不够：需要 {} 点，还有 {} 点。", q.5, u.points), json!({}))) }
        if q.5 > 0 { tx.execute("INSERT INTO ledger(user,delta,reason,ref,at) VALUES(?,?,?,?,?)", params![u.id, -q.5, format!("{} · {}", p.doc.title, name(&q.2)), id, now()])?; }
        let kind = if spec["trial"].is_string() { "trial" } else if spec["parent"].is_string() { "redo" } else { &q.1 };
        tx.execute("INSERT INTO jobs VALUES(?,?,?,?,?,?,?,?,?,?,?,?)", params![id, q.0, u.id, qid, req, kind, q.2, spec["parent"].as_str(), spec["parent_idx"].as_i64(), json!({"trial": spec["trial"], "tier": spec["tier"], "aspect": spec["aspect"], "provider": spec["provider"], "version": p.version}).to_string(), q.5, now()])?;
        for (i, s) in spec["segments"].as_array().into_iter().flatten().enumerate() { tx.execute("INSERT INTO segments(id,job,idx,title,start_ms,end_ms,payload,points,status,updated) VALUES(?,?,?,?,?,?,?,?,'queued',?)", params![format!("seg_{}", token(8)), id, i as i64, s["title"].as_str(), s["start_ms"].as_i64(), s["end_ms"].as_i64(), s["payload"].to_string(), s["points"].as_i64(), now()])?; }
        tx.execute("UPDATE quotes SET job=? WHERE id=?", [&id, qid])?; tx.commit()?; id
    };
    a.wake.notify_one(); Ok(Json(json!({"id": job, "existing": false})))
}

/// 同一个模型平常一段要多久：看最近做完的 20 段
fn usual(a: &App, model: &str, kind: &str) -> Option<i64> { let l: Vec<i64> = a.db().prepare("SELECT s.updated-j.created FROM segments s JOIN jobs j ON j.id=s.job WHERE j.model=? AND (j.kind=? OR (?='video' AND j.kind IN ('redo','trial'))) AND s.status='done' AND s.external!='' ORDER BY s.updated DESC LIMIT 20").and_then(|mut q| q.query_map([model, kind, kind], |r| r.get(0))?.collect()).ok()?; let mut l = l; l.sort(); l.get(l.len() / 2).copied() }
/// 模型编号 → 给人看的名字；中转站已经下架的就显示编号
fn called(a: &App, id: &str) -> String { if id == "preview" { return "分镜预演".into() } a.kv("relay_models")["list"].as_array().and_then(|l| l.iter().find(|m| m["id"] == id)?["name"].as_str().map(String::from)).unwrap_or_else(|| id.into()) }
/// 模型编号换成名字
pub fn names(a: &App) -> impl Fn(&str) -> String { let l: HashMap<String, String> = a.kv("relay_models")["list"].as_array().map(|l| l.iter().filter_map(|m| Some((m["id"].as_str()?.to_string(), m["name"].as_str()?.to_string()))).collect()).unwrap_or_default(); move |id| if id == "preview" { "分镜预演".into() } else { l.get(id).cloned().unwrap_or_else(|| id.into()) } }
/// 和这个模型同名的所有编号，加上名字本身：画图的任务单里记的是名字
pub fn same(a: &App, id: &str) -> Vec<String> { let name = names(a)(id); let mut o: Vec<String> = a.kv("relay_models")["list"].as_array().into_iter().flatten().filter(|m| m["name"] == name.as_str()).filter_map(|m| m["id"].as_str().map(String::from)).collect(); o.extend([id.to_string(), name]); o }
/// 管理员替人停下还在排队的一段，点数照常退回
pub fn stop_queued(a: &App, seg: &str) -> R<bool> { let st: Option<String> = a.db().query_row("SELECT status FROM segments WHERE id=?", [seg], |r| r.get(0)).optional()?; Ok(st.as_deref() == Some("queued") && finish(a, seg, "cancelled", "管理员停下了", "", "")?) }
pub fn view(a: &App, user: &str, id: &str) -> R<Value> {
    let db = a.db();
    let mut j = db.query_row("SELECT id,project,kind,model,parent,parent_idx,spec,points,created FROM jobs WHERE id=? AND user=?", [id, user], |r| Ok(json!({"id": r.get::<_, String>(0)?, "project": r.get::<_, String>(1)?, "kind": r.get::<_, String>(2)?, "model": r.get::<_, String>(3)?, "parent": r.get::<_, Option<String>>(4)?, "parent_idx": r.get::<_, Option<i64>>(5)?, "spec": serde_json::from_str::<Value>(&r.get::<_, String>(6)?).unwrap_or_default(), "points": r.get::<_, i64>(7)?, "created": r.get::<_, i64>(8)?}))).optional()?.ok_or_else(gone)?;
    let mut q = db.prepare("SELECT idx,title,start_ms,end_ms,status,error,asset,candidate,takes,points,note,payload,external FROM segments WHERE job=? ORDER BY idx")?;
    let s: Vec<Value> = q.query_map([id], |r| { let p: Value = serde_json::from_str(&r.get::<_, String>(11)?).unwrap_or_default(); Ok(json!({"idx": r.get::<_, i64>(0)?, "title": r.get::<_, String>(1)?, "start_ms": r.get::<_, i64>(2)?, "end_ms": r.get::<_, i64>(3)?, "status": r.get::<_, String>(4)?, "error": r.get::<_, String>(5)?, "asset": r.get::<_, String>(6)?, "candidate": r.get::<_, String>(7)?, "takes": serde_json::from_str::<Value>(&r.get::<_, String>(8)?).unwrap_or_default(), "points": r.get::<_, i64>(9)?, "note": r.get::<_, String>(10)?, "shots": p["shots"], "refs": p["refs"], "target": p["target"], "prompt": p["request"]["prompt"], "external": r.get::<_, String>(12)?})) })?.collect::<Result<_, _>>()?;
    let c = |x: &str| s.iter().filter(|v| v["status"] == x).count(); let done = c("done"); let bad = c("failed") + c("cancelled"); let left = s.len() - done - bad;
    j["status"] = json!(if left > 0 { "running" } else if bad == 0 { "done" } else if done > 0 { "partial" } else { "failed" }); j["done"] = json!(done); j["failed"] = json!(bad); j["active"] = json!(left); j["segments"] = json!(s); drop(q); drop(db); j["model_id"] = j["model"].clone(); if left > 0 { j["usual_ms"] = json!(usual(a, j["model"].as_str().unwrap_or(""), j["kind"].as_str().unwrap_or(""))) } j["model"] = json!(called(a, j["model_id"].as_str().unwrap_or(""))); Ok(j)
}
pub async fn get(u: User, State(a): State<S>, P(id): P<String>) -> R { Ok(Json(view(&a, &u.id, &id)?)) }
pub async fn list(u: User, State(a): State<S>, P(id): P<String>) -> R { a.project(&u, &id)?; let ids: Vec<String> = { let db = a.db(); let mut q = db.prepare("SELECT id FROM jobs WHERE project=? AND user=? ORDER BY created DESC LIMIT 60")?; q.query_map([&id, &u.id], |r| r.get(0))?.collect::<Result<_, _>>()? }; Ok(Json(json!(ids.iter().map(|i| view(&a, &u.id, i)).collect::<R<Vec<_>>>()?))) }

/// 结束一段。只有第一次有效：重复回调、轮询和取消同时到达时不会重复退点。
/// 只有还在排队的才取消得了：查的时候在排队、动手时已经交出去的，照样算没取消
fn finish(a: &App, seg: &str, status: &str, error: &str, asset: &str, note: &str) -> R<bool> {
    let mut db = a.db(); let tx = db.transaction()?;
    if tx.execute("UPDATE segments SET status=?,error=?,asset=?,note=?,updated=? WHERE id=? AND status NOT IN ('done','failed','cancelled') AND (?1<>'cancelled' OR status='queued')", params![status, error, asset, note, now(), seg])? == 0 { return Ok(false) }
    let (job, points, user, kind, parent, idx): (String, i64, String, String, Option<String>, Option<i64>) = tx.query_row("SELECT s.job,s.points,j.user,j.kind,j.parent,j.parent_idx FROM segments s JOIN jobs j ON j.id=s.job WHERE s.id=?", [seg], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)))?;
    if status != "done" && points > 0 && tx.execute("INSERT OR IGNORE INTO ledger(user,delta,reason,ref,at) VALUES(?,?,'未成片退回',?,?)", params![user, points, format!("refund-{seg}"), now()])? == 1 { tx.execute("UPDATE users SET points=points+? WHERE id=?", params![points, user])?; }
    if status == "done" && kind == "redo" { tx.execute("UPDATE segments SET candidate=? WHERE job=? AND idx=?", params![asset, parent, idx])?; }
    tx.commit()?; let _ = job; Ok(true)
}
pub async fn cancel(u: User, State(a): State<S>, P(id): P<String>) -> R {
    view(&a, &u.id, &id)?; let list: Vec<(String, String, String)> = { let db = a.db(); let mut q = db.prepare("SELECT id,status,external FROM segments WHERE job=? AND status IN ('queued','running','submitting')")?; q.query_map([&id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?.collect::<Result<_, _>>()? }; let (mut ok, mut kept) = (0, 0);
    for (s, st, ext) in list {
        // 中转站没有取消接口：已经交出去的继续跟踪，不谎报取消
        let _ = ext; if st == "queued" && finish(&a, &s, "cancelled", "已取消", "", "")? { ok += 1 } else { kept += 1 }
    }
    Ok(Json(json!({"cancelled": ok, "kept": kept})))
}
/// 采用重做的新片（旧片留在历史里），或恢复某个旧片
pub async fn adopt(u: User, State(a): State<S>, P((id, idx)): P<(String, i64)>, Json(b): Json<Value>) -> R {
    let j = view(&a, &u.id, &id)?; let s = j["segments"].as_array().unwrap().iter().find(|s| s["idx"] == idx).ok_or_else(gone)?.clone();
    let want = b["asset"].as_str().unwrap_or(""); let mut takes: Vec<String> = serde_json::from_value(s["takes"].clone())?;
    if b["discard"] == true { a.db().execute("UPDATE segments SET candidate='' WHERE job=? AND idx=?", params![id, idx])?; return Ok(Json(json!({"ok": true}))) }
    if want.is_empty() || !(s["candidate"] == want || takes.iter().any(|t| t == want)) { return Err(bad("找不到这个版本。")) }
    let old = s["asset"].as_str().unwrap_or("").to_string(); takes.retain(|t| t != want); if !old.is_empty() { takes.insert(0, old.clone()) }
    a.db().execute("UPDATE segments SET asset=?,candidate=CASE WHEN candidate=? THEN '' ELSE candidate END,takes=?,status='done',error='' WHERE job=? AND idx=?", params![want, want, serde_json::to_string(&takes)?, id, idx])?;
    let clip = format!("{id}-{idx}"); let ms = meta(&a, want)["ms"].as_i64().unwrap_or(0);
    let p = a.edit(&u.id, j["project"].as_str().unwrap(), |d| if let Some(c) = d.timeline.iter_mut().find(|c| c.id == clip) { if !c.asset.is_empty() { c.prev.insert(0, c.asset.clone()) } c.prev.retain(|x| x != want); c.asset = want.into(); let slot = c.end_ms - c.start_ms; if c.out_ms == 0 { c.out_ms = slot } if ms > 0 { c.out_ms = c.out_ms.min(ms.max(slot)) } })?;
    Ok(Json(p.view()))
}
pub fn meta(a: &App, id: &str) -> Value { a.db().query_row("SELECT meta FROM assets WHERE id=?", [id], |r| r.get::<_, String>(0)).optional().ok().flatten().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or(Value::Null) }
/// 自动粗剪：按分场时间排，不管哪段先完成；缺的段留空位并标出来
pub async fn rough_cut(u: User, State(a): State<S>, P(id): P<String>, Json(b): Json<Value>) -> R {
    let j = view(&a, &u.id, b["job_id"].as_str().unwrap_or(""))?; if j["project"] != id.as_str() || j["kind"] != "video" { return Err(gone()) }
    let mut v: Vec<Clip> = j["segments"].as_array().unwrap().iter().map(|s| { let (st, e) = (s["start_ms"].as_i64().unwrap(), s["end_ms"].as_i64().unwrap()); Clip { id: format!("{}-{}", j["id"].as_str().unwrap(), s["idx"]), title: s["title"].as_str().unwrap().into(), start_ms: st, end_ms: e, asset: s["asset"].as_str().unwrap().into(), job_id: j["id"].as_str().unwrap().into(), in_ms: 0, out_ms: e - st, transition: "cut".into(), ..Default::default() } }).collect();
    // 只补空位：粗剪之后才做完的片段填进去，已有的切点和顺序不动
    if b["fill"] == true { let p = a.edit(&u.id, &id, |d| for c in d.timeline.iter_mut().filter(|c| c.asset.is_empty()) { if let Some(n) = v.iter().find(|n| n.id == c.id) { c.asset = n.asset.clone() } })?; return Ok(Json(p.view())) }
    v.sort_by_key(|c| c.start_ms); let p = a.edit(&u.id, &id, |d| { d.timeline = v; d.audio.subs.clear() })?; Ok(Json(p.view()))
}

// ---------------------------------------------------------------- 执行
pub async fn worker(a: S) {
    // 重启后：本机合成重新排队；停机那一刻正在提交的，中转站可能已经收单，不能重发
    let cut: Vec<String> = a.db().prepare("SELECT id FROM segments WHERE status IN ('submitting','unknown')").and_then(|mut q| q.query_map([], |r| r.get(0))?.collect()).unwrap_or_default(); for s in cut { let _ = finish(&a, &s, "failed", UNSURE, "", ""); }
    { let db = a.db(); let _ = db.execute("UPDATE segments SET status='queued' WHERE status='running' AND external=''", []);  let _ = db.execute("UPDATE exports SET status='queued' WHERE status='running'", []); }
    let busy: std::sync::Arc<std::sync::Mutex<HashSet<String>>> = Default::default(); let mut polled: HashMap<String, i64> = HashMap::new();
    loop {
        let rows: Vec<(String, String, String, String, String, String, String)> = { let db = a.db(); db.prepare("SELECT s.id,s.status,s.payload,s.external,j.user,j.project,s.title FROM segments s JOIN jobs j ON j.id=s.job WHERE s.status IN ('queued','running') ORDER BY j.created,s.idx").and_then(|mut q| q.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?)))?.collect()).unwrap_or_default() };
        let running = busy.lock().unwrap().iter().filter(|b| b.starts_with("local")).count(); let mut free = 1usize.saturating_sub(running);
        for (id, st, pl, ext, user, project, title) in rows {
            let pl: Value = serde_json::from_str(&pl).unwrap_or_default(); let local = pl["doc"].is_object(); let key = if local { format!("local{id}") } else { id.clone() };
            if busy.lock().unwrap().contains(&key) { continue }
            if local { if st != "queued" || free == 0 { continue } free -= 1 }
            if st == "running" { if now() - polled.get(&id).copied().unwrap_or(0) < 6000 { continue } polled.insert(id.clone(), now()); }
            busy.lock().unwrap().insert(key.clone()); let (a, busy) = (a.clone(), busy.clone());
            tokio::spawn(async move {
                if let Err(e) = step(&a, &id, &st, &pl, &ext, &user, &project, &title).await { let _ = finish(&a, &id, "failed", &e, "", ""); }
                busy.lock().unwrap().remove(&key); a.wake.notify_one();
            });
        }
        crate::api::run_exports(&a, &busy);
        let _ = tokio::time::timeout(Duration::from_secs(3), a.wake.notified()).await;
    }
}
fn set(a: &App, id: &str, st: &str, ext: &str) -> bool { a.db().execute("UPDATE segments SET status=?,external=?,updated=? WHERE id=? AND status NOT IN ('done','failed','cancelled')", params![st, ext, now(), id]).is_ok_and(|n| n == 1) }
async fn step(a: &S, id: &str, st: &str, pl: &Value, ext: &str, user: &str, project: &str, title: &str) -> Result<(), String> {
    if pl["doc"].is_object() {
        if !set(a, id, "running", "") { return Ok(()) }
        let d: Doc = serde_json::from_value(pl["doc"].clone()).map_err(|e| e.to_string())?; let ids: Vec<String> = serde_json::from_value(pl["shots"].clone()).map_err(|e| e.to_string())?;
        let aid = format!("ast_{}", token(10)); let f = a.dir.join("assets").join(format!("{aid}.mp4"));
        media::animatic(a, &d, &ids, pl["res"].as_str().unwrap_or("720p"), &f).await.map_err(|e| e.to_string())?; return store(a, id, user, project, title, &f, &aid, "clip", None).await;
    }
    let kind = if pl["image"] == true { "image" } else { "clip" };
    if st == "queued" {
        if !set(a, id, "submitting", "") { return Ok(()) }
        // 临时链接在提交前才做，排队再久也不会过期
        let mut b = pl["request"].clone(); let mut urls = vec![]; for r in pl["refs"].as_array().into_iter().flatten() { let f = media::file_of(a, r[0].as_str().unwrap_or("")).ok_or("参考图找不到了，请重新选择。")?; urls.push(relay::share(a, &f).await?) }
        if b["mode"] == "image_to_video" { b["image_url"] = json!(urls[0]) } else if !urls.is_empty() { b["image_urls"] = json!(urls) }
        let ext = relay::submit(a, pl["path"].as_str().unwrap_or(""), &b, id).await?; set(a, id, "running", &ext); return Ok(())
    }
    let late = a.db().query_row("SELECT updated FROM segments WHERE id=?", [id], |r| r.get::<_, i64>(0)).is_ok_and(|t| now() - t > PATIENCE);
    match relay::check(a, ext).await {
        Task::Done { urls, cost } => { let aid = format!("ast_{}", token(10)); match relay::fetch(a, &urls[0], &a.dir.join("assets"), &aid, kind).await { Ok(f) => { store(a, id, user, project, title, &f, &aid, kind, pl["cost"].as_f64().or(cost)).await?; hang(a, user, project, &pl["target"], &aid); Ok(()) } Err(e) if late => Err(format!("{e}中转站任务号 {ext}。")), Err(_) => Ok(()) } } // 已经做好并扣费，下载不了就下次再取
        Task::Bad(e) => Err(e), Task::Wait if late => Err(format!("超过 24 小时没有结果，请到中转站后台核对任务 {ext}。")), Task::Wait => Ok(()),
    }
}
/// 批量画的图做好就挂上去；这期间用户自己放了图的不覆盖
fn hang(a: &App, user: &str, project: &str, t: &Value, aid: &str) {
    if t["fill"] != true { return }
    let _ = a.edit(user, project, |d| match t["type"].as_str() { Some("still") => if let Some(s) = d.shots.iter_mut().find(|s| t["shot_id"] == s.id.as_str() && (s.still.is_empty() || t["was"] == s.still.as_str())) { if !s.still.is_empty() { let o = s.still.clone(); s.still_prev.insert(0, o) } s.still = aid.into(); s.still_ok = false }, Some("scene") => if let Some(s) = d.scenes.iter_mut().find(|s| t["scene_id"] == s.id.as_str() && s.place.asset.is_empty()) { s.place.asset = aid.into() }, _ => {} });
}
async fn store(a: &S, seg: &str, user: &str, project: &str, title: &str, f: &std::path::Path, aid: &str, kind: &str, cost: Option<f64>) -> Result<(), String> {
    let ext = f.extension().and_then(|e| e.to_str()).unwrap_or("mp4");
    let info = media::probe(f).await.map_err(|e| e.to_string())?; let black = if kind == "clip" { media::black_frames(f).await } else { String::new() };
    media::add_asset(a, user, project, kind, title, ext, f.metadata().map(|m| m.len()).unwrap_or(0), &info, aid).map_err(|e| e.to_string())?;
    let mut note = vec![]; if !black.is_empty() { note.push(format!("发现黑帧：{black}")) } if let Some(c) = cost { note.push(format!("中转站计费 {c} 积分")) }
    finish(a, seg, "done", "", aid, &note.join("　")).map_err(|e| e.1["error"].to_string())?; Ok(())
}
