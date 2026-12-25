//! 业务接口（PPT 62–63 页的路径，加上项目、素材、词库和导出）。
use crate::app::*;
use crate::doc::*;
use crate::{brief, engine, extra, jobs, lexicon, media, plan, samples, speech, story};
use axum::body::Body;
use axum::extract::{Json, Path as P, Query, Request, State};
use axum::response::{IntoResponse, Response};
use rusqlite::{OptionalExtension, params};
use serde_json::{Value, json};
use std::collections::{BTreeSet, HashMap, HashSet};
use std::sync::{Arc, Mutex};
use tower::ServiceExt;

type Q = Query<HashMap<String, String>>;
fn st<'a>(v: &'a Value, k: &str) -> &'a str { v[k].as_str().unwrap_or("").trim() }
fn pid(v: &Value) -> &str { st(v, "project_id") }

pub async fn catalog(_: User) -> R { let mut cat = lexicon::CATALOG.clone(); cat["styles"] = json!(lexicon::styles()); Ok(Json(json!({"catalog": cat, "groups": lexicon::groups(), "terms": lexicon::all().into_iter().filter(|t| t.status != "off").collect::<Vec<_>>(), "conflicts": lexicon::EXTRAS["conflicts"], "samples": samples::LIST}))) }

// ---------------------------------------------------------------- 项目
pub async fn projects(u: User, State(a): State<S>, Query(q): Q) -> R {
    // clip：这部片子最近做好的一段视频，首页卡片拿它当“活的封面”
    let db = a.db(); let mut s = db.prepare("SELECT p.id,p.title,p.version,p.updated,p.doc,(SELECT count(*) FROM segments g JOIN jobs j ON j.id=g.job WHERE j.project=p.id AND g.status IN ('queued','submitting','running','unknown')),(SELECT g.asset FROM segments g JOIN jobs j ON j.id=g.job JOIN assets x ON x.id=g.asset AND x.kind='clip' WHERE j.project=p.id AND g.status='done' ORDER BY j.created DESC, g.idx LIMIT 1) FROM projects p WHERE p.owner=? AND p.deleted=? ORDER BY p.updated DESC")?;
    let v: Vec<Value> = s.query_map(params![u.id, q.contains_key("deleted")], |r| {
        let d: Doc = serde_json::from_str(&r.get::<_, String>(4)?).unwrap_or_default();
        let cover = d.shots.iter().map(|s| s.still.clone()).chain(d.scenes.iter().map(|s| s.place.asset.clone())).find(|x| !x.is_empty()).unwrap_or_else(|| lexicon::item("types", &d.video_type)["img"].as_str().map(|i| format!("lib:{i}")).unwrap_or_default());
        Ok(json!({"id": r.get::<_, String>(0)?, "title": r.get::<_, String>(1)?, "version": r.get::<_, i64>(2)?, "updated": r.get::<_, i64>(3)?, "active": r.get::<_, i64>(5)?, "cover": cover, "type": lexicon::name_of("types", &d.video_type), "medium": lexicon::name_of("mediums", &d.medium), "duration_ms": d.duration_ms, "aspect": d.aspect, "last_step": d.last_step, "last_device": d.last_device, "shots": d.shots.len(), "stills": d.shots.iter().filter(|s| !s.still.is_empty()).count(), "cut": d.timeline.len(), "parent": d.parent, "clip": r.get::<_, Option<String>>(6)?}))
    })?.collect::<Result<_, _>>()?; Ok(Json(json!(v)))
}
pub async fn create(u: User, State(a): State<S>, Json(b): Json<Value>) -> R {
    let mut d = match st(&b, "sample") { "" => Doc::blank(), s => samples::make(s).ok_or_else(|| bad("没有这个示例。"))? };
    if let Some(f) = b["fields"].as_object() { let mut v = serde_json::to_value(&d)?; for (k, x) in f { v[k] = x.clone() } d = Doc::from_value(v).map_err(|e| bad(format!("内容格式不对：{e}")))?; owned(&a, &u, &serde_json::to_value(&d)?)?; }
    // “空白开始”点几次都是同一张白纸：上一张还没动过就接着用它
    if d == Doc::blank() { let db = a.db(); let last: Option<(String, String)> = db.query_row("SELECT id,doc FROM projects WHERE owner=? AND deleted=0 AND title=? ORDER BY updated DESC LIMIT 1", params![u.id, d.title], |r| Ok((r.get(0)?, r.get(1)?))).optional()?; if let Some((id, x)) = last { let mut x: Doc = serde_json::from_str(&x)?; x.last_step = d.last_step.clone(); x.last_device = d.last_device.clone(); if x == d && let Some(p) = crate::app::project_in(&db, &u.id, &id)? { return Ok(Json(p.view())) } } }
    Ok(Json(new_project(&a.db(), &u.id, &d)?.view()))
}
pub async fn get(u: User, State(a): State<S>, P(id): P<String>) -> R { Ok(Json(a.project(&u, &id)?.view())) }
/// 文档里引用的素材必须是本人的
fn owned(a: &App, u: &User, v: &Value) -> R<()> {
    fn walk(v: &Value, o: &mut BTreeSet<String>) { match v { Value::String(s) if s.starts_with("ast_") => { o.insert(s.clone()); } Value::Array(l) => l.iter().for_each(|x| walk(x, o)), Value::Object(m) => m.values().for_each(|x| walk(x, o)), _ => {} } }
    let mut ids = BTreeSet::new(); walk(v, &mut ids); let db = a.db();
    for i in ids { if db.query_row("SELECT 1 FROM assets WHERE id=? AND owner!=?", [&i, &u.id], |_| Ok(())).optional()?.is_some() { return Err(bad("引用了不属于你的素材。")) } } Ok(())
}
pub async fn patch(u: User, State(a): State<S>, P(id): P<String>, Json(b): Json<Value>) -> R {
    owned(&a, &u, &b["patch"])?;
    let (p, merged) = crate::app::patch(&mut a.db(), &u.id, &id, b["base"].as_i64().ok_or_else(|| bad("缺少项目版本。"))?, &b["patch"], &b["choices"])?;
    let mut v = if merged { p.view() } else { json!({"id": p.id, "seq": p.seq, "version": p.version, "updated": p.updated}) }; v["merged"] = json!(merged); Ok(Json(v))
}
/// 回收站：先移走，恢复后一切照旧
pub async fn remove(u: User, State(a): State<S>, P(id): P<String>, Query(q): Q) -> R {
    // 彻底删除只对回收站里的影片有效
    if q.contains_key("purge") { if a.db().query_row("SELECT 1 FROM projects WHERE id=? AND owner=? AND deleted=1", [&id, &u.id], |_| Ok(())).optional()?.is_none() { return Err(gone()) } crate::app::purge(&a, &u.id, &id)?; return Ok(Json(json!({"ok": true}))) }
    let n = a.db().execute("UPDATE projects SET deleted=?,updated=? WHERE id=? AND owner=?", params![!q.contains_key("restore"), now(), id, u.id])?; if n == 0 { return Err(gone()) } Ok(Json(json!({"ok": true})))
}
/// 长片版、竖屏版另存为新项目，原片不动
pub async fn fork(u: User, State(a): State<S>, P(id): P<String>, Json(b): Json<Value>) -> R {
    let p = a.project(&u, &id)?; let mut d = p.doc; let long = b["duration_ms"].as_i64().filter(|m| (1000..=3_600_000).contains(m));
    d.title = if st(&b, "title").is_empty() { format!("{} 副本", d.title) } else { st(&b, "title").into() }; d.parent = id; d.timeline.clear(); d.audio.subs.clear(); d.prompts = Prompts::default(); d.brief = Brief { keep_lines: d.brief.keep_lines, ..Default::default() };
    if let x @ ("16:9" | "9:16" | "1:1") = st(&b, "aspect") { d.aspect = x.into(); for s in &mut d.shots { s.still_ok = false } }
    if let Some(ms) = long.filter(|m| *m != d.duration_ms) { rescale(&mut d, ms) }
    Ok(Json(new_project(&a.db(), &u.id, &d)?.view()))
}
/// 改片长：重新分场，台词按所在位置等比移动、窗口长度不变，已选的素材沿用
fn rescale(d: &mut Doc, ms: i64) {
    let old = d.duration_ms.max(1); let look: Vec<Shot> = d.shots.clone(); let place = d.scenes.first().cloned(); d.duration_ms = ms;
    (d.scenes, d.shots) = plan::propose(d);
    if let Some(p) = place { for s in &mut d.scenes { if s.place.name.is_empty() { s.place = p.place.clone(); s.env = p.env.clone() } } }
    for s in &mut d.shots { if s.still.is_empty() { if let Some(o) = look.iter().find(|o| o.title == s.title) { s.still = o.still.clone(); s.still_ok = false } } }
    for l in &mut d.lines { let w = l.end_ms - l.start_ms; l.start_ms = (l.start_ms as i128 * ms as i128 / old as i128) as i64; l.end_ms = (l.start_ms + w).min(ms); l.start_ms = l.start_ms.min(l.end_ms - 1).max(0) }
}
pub async fn versions(u: User, State(a): State<S>, P(id): P<String>) -> R { a.project(&u, &id)?; let db = a.db(); let mut q = db.prepare("SELECT version,seq,note,at FROM versions WHERE project=? ORDER BY version DESC")?; let v: Vec<Value> = q.query_map([&id], |r| Ok(json!({"version": r.get::<_, i64>(0)?, "seq": r.get::<_, i64>(1)?, "note": r.get::<_, String>(2)?, "at": r.get::<_, i64>(3)?})))?.collect::<Result<_, _>>()?; Ok(Json(json!(v))) }
/// 保存当前内容为正式版本，之后的改动属于下一版
fn keep(db: &rusqlite::Connection, p: &mut Project, note: &str) -> anyhow::Result<i64> {
    let v = p.version; db.execute("INSERT INTO versions VALUES(?,?,?,?,?,?)", params![p.id, v, p.seq, serde_json::to_string(&p.doc)?, note, now()])?;
    p.version += 1; db.execute("UPDATE projects SET version=? WHERE id=?", params![p.version, p.id])?; Ok(v)
}
pub async fn save_version(u: User, State(a): State<S>, P(id): P<String>, Json(b): Json<Value>) -> R {
    let mut db = a.db(); let tx = db.transaction()?; let mut p = project_in(&tx, &u.id, &id)?.ok_or_else(gone)?;
    if b["confirm_brief"] == true { p.doc.brief.confirmed_version = p.version; p.doc.brief.confirmed_seq = p.seq + 1; p.doc.brief.hash = plan::content(&p.doc); save_in(&tx, &mut p)? }
    let v = keep(&tx, &mut p, if st(&b, "note").is_empty() { "手动保存" } else { st(&b, "note") })?; tx.commit()?; let mut o = p.view(); o["saved"] = json!(v); Ok(Json(o))
}
pub async fn restore(u: User, State(a): State<S>, P((id, v)): P<(String, i64)>) -> R {
    let mut db = a.db(); let tx = db.transaction()?; let mut p = project_in(&tx, &u.id, &id)?.ok_or_else(gone)?;
    let d: String = tx.query_row("SELECT doc FROM versions WHERE project=? AND version=?", params![id, v], |r| r.get(0)).optional()?.ok_or_else(gone)?;
    keep(&tx, &mut p, &format!("恢复第 {v} 版之前"))?; p.doc = serde_json::from_str(&d)?; save_in(&tx, &mut p)?; tx.commit()?; Ok(Json(p.view()))
}
/// 界面要用的计算结果：检查项、台词估时、创作要求、镜头稿、字幕
pub async fn derived(u: User, State(a): State<S>, P(id): P<String>) -> R {
    let p = a.project(&u, &id)?; let d = &p.doc; let (list, full) = plan::prompts(d); let h = plan::content(d); let (at, total) = media::layout(d);
    Ok(Json(json!({"seq": p.seq, "issues": plan::check(d), "brief": if d.brief.edited { d.brief.text.clone() } else { plan::brief(d) }, "brief_auto": plan::brief(d), "prompts": list, "full": full, "hash": h, "prompts_stale": !d.prompts.hash.is_empty() && d.prompts.hash != h, "brief_stale": d.brief.confirmed_version > 0 && d.brief.hash != h,
        "lines": d.lines.iter().map(|l| json!({"id": l.id, "est": speech::estimate(d, l), "lang_name": plan::lang_name(&d.lang_of(l)), "key": speech::audio_key(d, l)})).collect::<Vec<_>>(), "subs": media::subs(d), "sheet": d.sheets.get(&d.video_type).filter(|x| !x.is_empty()).cloned().unwrap_or_else(|| story::sheet(d)), "sheet_auto": story::sheet(d), "sub_issues": media::sub_issues(d), "clips_at": at, "cut_ms": total, "question": brief::next_question(d)})))
}

// ---------------------------------------------------------------- 分镜
pub async fn plans(u: User, State(a): State<S>, Json(b): Json<Value>) -> R {
    let p = a.project(&u, pid(&b))?; let d = &p.doc;
    let miss: Vec<_> = plan::check(d).into_iter().filter(|i| i.kind == "missing" && i.level == "block").collect(); if !miss.is_empty() { return Err(err(422, "incomplete", "还缺几项设定，补齐后再分镜。", json!({"issues": miss}))) }
    // fresh：连亲手改过的也按故事重写；scenes：只重排这几场
    let mut base = p.doc.clone(); if b["fresh"] == true { for s in &mut base.shots { s.edited = false } for s in &mut base.scenes { s.edited = false } } let d = &base;
    let only: Vec<String> = b["scenes"].as_array().into_iter().flatten().filter_map(|x| x.as_str()).filter(|x| d.scene(x).is_some()).map(String::from).collect(); let lines = plan::script_lines(d);
    let (mut scenes, mut shots) = if only.is_empty() { plan::propose(d) } else { plan::refresh(d, &only) }; let mut note = String::new();
    // 没说要不要用模型时：接了就用。动作片的时间表和口播的句子是定死的，只润色画面；其余按故事重写
    if b["ai"].as_bool().unwrap_or_else(|| !st(&relay::conf(&a), "text").is_empty()) {
        let timed = only.is_empty() && ((d.video_type == "action" && !d.events.is_empty()) || (d.video_type == "talk" && shots.len() > 0 && !plan::answer(d, "script").is_empty()));
        let r = if timed { refine(&a, d, &shots).await.map(|s| (scenes.clone(), s)) } else { story::direct(&a, d, &only).await };
        match r { Ok(x) => (scenes, shots) = x, Err(e) => note = format!("文本模型没有给出可用的分镜（{e}），先按你写的内容排出这一版。") }
    }
    if b["preview"] == true { return Ok(Json(json!({"scenes": scenes, "shots": shots, "note": note}))) }
    let seq = p.seq; if a.project(&u, &p.id)?.seq != seq { return Err(err(409, "stale", "分镜期间内容改过了，请再试一次。", json!({}))) }
    // 重排会换掉手动改过的镜头和文字稿：先自动留一版，随时能恢复
    if !p.doc.shots.is_empty() && (p.doc.shots != shots || !p.doc.prompts.edited.is_empty()) { let mut db = a.db(); let tx = db.transaction()?; let mut q = project_in(&tx, &u.id, &p.id)?.ok_or_else(gone)?; keep(&tx, &mut q, "重排分镜之前")?; tx.commit()?; }
    let p = a.edit(&u.id, &p.id, |d| { d.scenes = scenes; d.shots = shots; d.prompts = Prompts::default(); if let Some(l) = lines { d.lines = l } })?; let mut v = p.view(); v["note"] = json!(note); Ok(Json(v))
}
/// 按模型单次上限把长镜头拆开；锁定的也拆，因为不拆就生成不了，画面留在第一段
pub async fn split(u: User, State(a): State<S>, Json(b): Json<Value>) -> R {
    let max = b["max_ms"].as_i64().filter(|m| (2000..=60_000).contains(m)).ok_or_else(|| bad("缺少单次上限。"))?; let p = a.project(&u, pid(&b))?; if p.doc.shots.is_empty() { return Err(bad("还没有分镜。")) }
    { let mut db = a.db(); let tx = db.transaction()?; let mut q = project_in(&tx, &u.id, &p.id)?.ok_or_else(gone)?; keep(&tx, &mut q, "自动拆镜之前")?; tx.commit()?; }
    let p = a.edit(&u.id, &p.id, |d| { let n = plan::cap(d, d.shots.clone(), max); d.shots = n; d.prompts = Prompts::default() })?; Ok(Json(p.view()))
}
pub async fn check(u: User, State(a): State<S>, Json(b): Json<Value>) -> R { let d = a.project(&u, pid(&b))?.doc; Ok(Json(json!({"issues": plan::check(&d)}))) }
pub async fn impact(u: User, State(a): State<S>, Json(b): Json<Value>) -> R { let d = a.project(&u, pid(&b))?.doc; Ok(Json(plan::impact(&d, st(&b, "kind"), st(&b, "id"), st(&b, "scene_id")))) }
pub async fn prompts(u: User, State(a): State<S>, Json(b): Json<Value>) -> R {
    let p = a.project(&u, pid(&b))?; if p.doc.shots.is_empty() { return Err(err(422, "incomplete", "先生成分镜，再写镜头稿。", json!({}))) }
    let bad_time: Vec<_> = plan::check(&p.doc).into_iter().filter(|i| i.kind == "time" && i.level == "block").collect(); if !bad_time.is_empty() { return Err(err(422, "time", "镜头时间对不上片长，先处理再输出。", json!({"issues": bad_time}))) }
    let h = plan::content(&p.doc);
    let p = a.edit(&u.id, &p.id, |d| d.prompts = Prompts { edited: String::new(), hash: h, confirmed: true })?; let (list, full) = plan::prompts(&p.doc); Ok(Json(json!({"id": p.id, "seq": p.seq, "version": p.version, "full": full, "shots": list})))
}
pub async fn get_prompts(u: User, State(a): State<S>, P(id): P<String>, Query(q): Q) -> R<Response> {
    let p = a.project(&u, &id)?; let (list, full) = plan::prompts(&p.doc);
    if q.contains_key("download") { return Ok(engine::attach(([("content-type", "text/plain; charset=utf-8")], full).into_response(), &format!("{}-镜头提示词.txt", p.doc.title))) }
    Ok(Json(json!({"id": id, "version": p.version, "full": full, "shots": list})).into_response())
}
pub async fn estimate(u: User, State(a): State<S>, Json(b): Json<Value>) -> R { let d = a.project(&u, pid(&b))?.doc; let l: Line = serde_json::from_value(b["line"].clone()).map_err(|_| bad("台词格式不对。"))?; let e = speech::estimate(&d, &l); Ok(Json(json!({"est": e, "short": speech::shorten(&l.text, e.fits_units, &e.lang), "key": speech::audio_key(&d, &l), "lang_name": plan::lang_name(&d.lang_of(&l))}))) }

// ---------------------------------------------------------------- 原文解析与对话
pub async fn parse(u: User, State(a): State<S>, Json(b): Json<Value>) -> R {
    let t = st(&b, "text").to_string(); if t.is_empty() { return Err(bad("请先粘贴原文。")) } if t.chars().count() > 20_000 { return Err(bad("一次最多两万字，请分段粘贴。")) }
    let p = a.edit(&u.id, pid(&b), |d| {
        let raw = brief::next_id(d.raw.iter().map(|r| r.id.as_str()), "M"); let r = brief::parse(&t, &raw);
        // 再次粘贴时替换上一段的解析；已确认写入设定的内容不动
        d.raw.push(Raw { id: raw, text: t }); d.parse = r.items; d.events = r.events; d.constraints = r.constraints;
        if d.video_type.is_empty() && !d.events.is_empty() { d.video_type = "action".into() }
    })?; Ok(Json(p.view()))
}
pub async fn decide(u: User, State(a): State<S>, P(id): P<String>, Json(b): Json<Value>) -> R {
    let mut e = Ok(()); let all: Vec<Value> = b["items"].as_array().cloned().unwrap_or_else(|| vec![b.clone()]);
    let p = a.edit(&u.id, &id, |d| { for i in &all { if e.is_ok() { e = brief::decide(d, st(i, "item_id"), st(i, "status"), i["value"].as_str().map(String::from)) } } })?; e.map_err(bad)?; Ok(Json(p.view()))
}
pub fn story_sync(d: &mut Doc) { if d.video_type == "film" { let f = d.form.get("film").cloned().unwrap_or_default(); let g = |k: &str| f.get(k).cloned().unwrap_or_default(); for (t, k) in [(&mut d.story.goal, "goal"), (&mut d.story.obstacle, "obstacle"), (&mut d.story.moment, "moment"), (&mut d.story.ending, "ending")] { let v = g(k); if !v.is_empty() { *t = v } } } }
pub async fn chat(u: User, State(a): State<S>, Json(b): Json<Value>) -> R {
    let (text, mut key) = (st(&b, "text").to_string(), st(&b, "key").to_string()); let id = pid(&b).to_string(); let p = a.project(&u, &id)?; let skip = b["skip"] == true;
    if p.doc.video_type.is_empty() { return Err(bad("先选影片类型，我再来问。")) } if b["open"] == true && !p.doc.chat.is_empty() { return Ok(Json(p.view())) } if text.is_empty() && !skip && !b["open"].is_boolean() { return Err(bad("说点什么吧。")) } if text.chars().count() > 8000 { return Err(bad("内容较长，请用“粘贴长文”。")) }
    // 口播问“讲什么”，用户常常直接把整篇稿子贴过来：那就是原稿，要一字不改地念
    let key0 = |k: String| if p.doc.video_type == "talk" && k == "topic" && (text.chars().count() >= 60 || text.chars().filter(|c| "。！？!?\n".contains(*c)).count() >= 3) && p.doc.form.get("talk").and_then(|f| f.get("script")).is_none_or(|s| s.trim().is_empty()) { "script".to_string() } else { k };
    if key.is_empty() { key = brief::next_question(&p.doc).map(|q| st(&q, "key").to_string()).unwrap_or_default() }
    key = key0(key);
    // 接了文本模型时让它顺着用户的话追问；事实仍以用户原话为准
    let ai = if !text.is_empty() && !st(&relay::conf(&a), "text").is_empty() {
        let q = brief::next_question(&{ let mut d = p.doc.clone(); d.form.entry(d.video_type.clone()).or_default().insert(key.clone(), text.clone()); d });
        let log: Vec<String> = p.doc.chat.iter().rev().take(8).rev().map(|m| format!("{}：{}", if m.role == "user" { "用户" } else { "助手" }, m.text)).collect();
        llm(&a, "你是影片创作助手。先用一句话回应用户刚说的内容，不替用户添加事实；再只问下一个问题。facts 只写用户这句话里说到的，quote 是原话片段；suggest 是你的建议，最多 2 条，可以没有。返回 JSON：{\"reply\":\"不超过60字\",\"options\":[\"最多3个简短回答建议\"],\"facts\":[{\"label\":\"人物|地点|天气|时间|道具\",\"value\":\"\",\"quote\":\"\"}],\"suggest\":[{\"label\":\"低点|转折|结局|画面\",\"value\":\"不超过40字\"}]}", &format!("{}\n用户：{text}\n下一个要问：{}", log.join("\n"), q.map(|q| st(&q, "text").to_string()).unwrap_or("没有了，请用户核对内容".into()))).await.ok()
    } else { None };
    let long = text.chars().count() > 150 && regex::Regex::new("角色|镜头|分镜|提示词|打斗").unwrap().is_match(&text);
    let mut told: Option<String> = None;
    let p = a.edit(&u.id, &id, |d| {
        let msg = |d: &mut Doc, role: &str, t: String, options: Vec<String>, key: String| { let id = brief::next_id(d.chat.iter().map(|m| m.id.as_str()), "T"); d.chat.push(Msg { id, role: role.into(), text: t, options, key, ..Default::default() }) };
        if skip && !key.is_empty() { msg(d, "user", "先跳过".into(), vec![], format!("skip:{key}")) }
        if !text.is_empty() {
            if let Some(m) = d.chat.iter_mut().rev().find(|m| m.role == "ai") { if m.options.contains(&text) { m.picked = text.clone() } }
            msg(d, "user", text.clone(), vec![], key.clone());
            told = story::adjust(d, &text); // “改成竖屏”是在改设置，不是在回答问题
            if !key.is_empty() && told.is_none() { let t = d.video_type.clone(); d.form.entry(t).or_default().insert(key.clone(), text.clone()); }
            for (label, value, quote) in brief::facts(&text) { match d.facts.iter_mut().find(|f| f.label == label) { Some(f) if label == "人物" => { let mut l: Vec<&str> = f.value.split('和').collect(); for n in value.split('和') { if !l.contains(&n) { l.push(n) } } f.value = l.join("和"); f.status = "confirmed".into() } Some(f) => { f.value = value; f.quote = quote; f.source = "user".into(); f.status = "confirmed".into() } None => { let id = brief::next_id(d.facts.iter().map(|f| f.id.as_str()), "F"); d.facts.push(Fact { id, label, value, source: "user".into(), status: "confirmed".into(), quote }) } } }
            if let Some(v) = &ai { story::note(d, &text, v) }
            story_sync(d)
        }
        let q = brief::next_question(d); let opts = |q: &Value| serde_json::from_value::<Vec<String>>(q["options"].clone()).unwrap_or_default();
        if long { msg(d, "ai", "这段内容很完整。可以用“粘贴长文”逐条核对角色、时间和疑问，再写进分镜。".into(), vec![], "paste".into()) }
        else if let Some(t) = &told { msg(d, "ai", match &q { Some(q) => format!("{t}\n{}", st(q, "text")), None => t.clone() }, q.as_ref().map(opts).unwrap_or_default(), q.as_ref().map(|q| st(q, "key").into()).unwrap_or("done".into())) }
        else if let Some(m) = ai.as_ref().filter(|m| !st(m, "reply").is_empty()) { let o: Vec<String> = m["options"].as_array().into_iter().flatten().filter_map(|x| x.as_str()).take(3).map(|x| x.chars().take(30).collect()).collect(); msg(d, "ai", st(m, "reply").chars().take(200).collect(), o, q.as_ref().map(|q| st(q, "key").into()).unwrap_or("done".into())) }
        else { match &q { Some(q) => msg(d, "ai", st(q, "text").into(), opts(q), st(q, "key").into()), None => { let again = d.chat.iter().any(|m| m.key == "done"); msg(d, "ai", if again { "记下了。还想到什么都可以接着说。" } else { "需要的内容都有了。核对右侧记录，没问题就进入下一步。" }.into(), vec![], "done".into()) } } }
    })?; Ok(Json(p.view()))
}
pub async fn endings(u: User, State(a): State<S>, P(id): P<String>, Query(q): Q) -> R {
    let d = a.project(&u, &id)?.doc; let n = q.get("round").and_then(|r| r.parse().ok()).unwrap_or(0usize); let base = brief::endings(&d, n);
    if q.contains_key("ai") { if let Ok(v) = llm(&a, "给出三种不同的影片结局。保留用户已说过的人物、地点和事实，只改变最后的结果。返回 JSON：{\"endings\":[{\"title\":\"不超过8字\",\"text\":\"不超过50字\"}]}", &plan::brief(&d)).await { let l: Vec<Value> = v["endings"].as_array().into_iter().flatten().filter(|e| !st(e, "title").is_empty() && !st(e, "text").is_empty()).take(3).enumerate().map(|(i, e)| json!({"id": format!("ai-{n}-{i}"), "title": e["title"], "text": e["text"], "img": base[i % base.len()]["img"], "ai": true})).collect(); if l.len() == 3 { return Ok(Json(json!(l))) } } }
    Ok(Json(json!(base)))
}
/// 角色设定。造型变更没说生效范围时，先返回影响的镜头，不写入
pub async fn actor(u: User, State(a): State<S>, P(aid): P<String>, Json(b): Json<Value>) -> R {
    let p = a.project(&u, pid(&b))?; let d = &p.doc; let old = d.actor(&aid).ok_or_else(gone)?; let (look, scope, scene) = (st(&b, "look_id"), st(&b, "scope"), st(&b, "scene_id"));
    let mut v = serde_json::to_value(old)?; if let Some(f) = b["actor"].as_object() { for (k, x) in f { if k != "id" { v[k] = x.clone() } } } owned(&a, &u, &v)?; let mut n: Actor = serde_json::from_value(v).map_err(|_| bad("角色格式不对。"))?;
    if !look.is_empty() {
        if !n.looks.iter().any(|l| l.id == look) { return Err(bad("找不到这套造型。")) }
        if scope.is_empty() { return Ok(Json(json!({"need_scope": true, "impact": plan::impact(d, "look", &aid, scene)}))) }
        if !["all", "only", "from"].contains(&scope) || (scope != "all" && d.scene(scene).is_none()) { return Err(bad("请选择生效范围。")) }
        if scope == "all" { n.wear.clear() } else { n.wear.retain(|w| !(w.scope == scope && w.scene_id == scene)) } n.wear.push(Wear { look_id: look.into(), scope: scope.into(), scene_id: if scope == "all" { String::new() } else { scene.into() } });
    }
    let p = a.edit(&u.id, &p.id, |d| { if let Some(x) = d.actors.iter_mut().find(|x| x.id == aid) { *x = n } if !look.is_empty() { let from = d.scenes.iter().position(|s| s.id == scene); let hit: HashSet<String> = d.scenes.iter().enumerate().filter(|(i, s)| match scope { "all" => true, "only" => s.id == scene, _ => Some(*i) >= from }).map(|(_, s)| s.id.clone()).collect(); for s in &mut d.shots { if hit.contains(&s.scene_id) && s.actors.contains(&aid) { s.still_ok = false } } } })?; Ok(Json(p.view()))
}

// ---------------------------------------------------------------- 文本模型（可选）
use crate::relay::{self, chat as llm};
/// 只让模型改写画面描述；镜头编号、时码、出场角色和台词由程序保证
async fn refine(a: &App, d: &Doc, shots: &[Shot]) -> Result<Vec<Shot>, String> {
    let frame: Vec<Value> = shots.iter().map(|s| json!({"id": s.id, "seconds": (s.end_ms - s.start_ms) as f64 / 1000.0, "title": s.title, "action": s.action})).collect();
    let v = llm(a, "你是分镜导演。按给定镜头逐镜写可拍摄的画面，跟着内容往前推进，各镜不重复，不增删镜头、不改结果、不改台词、不新增人物。返回 JSON：{\"shots\":[{\"id\":\"\",\"title\":\"\",\"action\":\"\",\"camera\":\"\",\"light\":\"\",\"sound\":\"\",\"state_out\":\"本镜结束时人物位置和状态\"}]}", &format!("{}\n\n镜头：{}", plan::brief(d), json!(frame))).await?;
    let mut out = shots.to_vec(); let l = v["shots"].as_array().ok_or("缺少 shots")?;
    for s in &mut out { if s.locked { continue } let n = l.iter().find(|x| x["id"] == s.id.as_str()).ok_or("镜头不全")?; if st(n, "action").is_empty() { return Err("有镜头缺少动作".into()) } for (t, k) in [(&mut s.title, "title"), (&mut s.action, "action"), (&mut s.camera, "camera"), (&mut s.light, "light"), (&mut s.sound, "sound"), (&mut s.state_out, "state_out")] { let x = st(n, k); if !x.is_empty() { *t = x.chars().take(600).collect() } } s.state_in.clear() }
    plan::link_states(&mut out); Ok(out)
}
pub async fn llm_get(_: User, State(a): State<S>) -> R { let c = relay::conf(&a); Ok(Json(json!({"on": !st(&c, "text").is_empty(), "model": c["text"]}))) }

// ---------------------------------------------------------------- 素材与配音
const KINDS: &[(&str, &[&str])] = &[("image", &["jpg", "jpeg", "png", "webp"]), ("audio", &["mp3", "wav", "m4a", "ogg", "webm", "flac", "aac"]), ("clip", &["mp4", "mov", "webm", "mkv"])];
pub async fn upload(u: User, State(a): State<S>, P(id): P<String>, Query(q): Q, body: Body) -> R {
    a.project(&u, &id)?; let kind = q.get("kind").map(String::as_str).unwrap_or("image"); let name: String = q.get("name").map(String::as_str).unwrap_or("素材").chars().filter(|c| !c.is_control()).take(120).collect(); let ext = name.rsplit('.').next().unwrap_or("").to_lowercase();
    let ok = KINDS.iter().find(|k| k.0 == kind).ok_or_else(|| bad("素材类型不对。"))?.1; if !ok.contains(&ext.as_str()) { return Err(bad(format!("支持的格式：{}。", ok.join("、")))) }
    let aid = format!("ast_{}", token(10)); let f = a.dir.join("assets").join(format!("{aid}.{ext}")); let n = engine::save_body(body, &f, if kind == "clip" { 2 << 30 } else { 100 << 20 }).await?;
    let m = match media::probe(&f).await { Ok(m) if (kind == "audio" && m["audio"] == true) || (kind != "audio" && m["video"] == true) => m, r => { let _ = std::fs::remove_file(&f); return Err(bad(r.err().map(|e| e.to_string()).unwrap_or("文件内容和类型不符。".into()))) } };
    let mut m = m; if kind == "image" { let (w, h) = (m["w"].as_i64().unwrap_or(0), m["h"].as_i64().unwrap_or(0)); if w.min(h) < 512 { m["warn"] = json!("图片较小，人脸细节可能不够，建议换一张短边 512 像素以上的。") } if q.contains_key("face") && let Some(n) = extra::face_note(&f, &m).await { m["warn"] = json!(n) } }
    media::add_asset(&a, &u.id, &id, kind, &name, &ext, n, &m, &aid)?; Ok(Json(json!({"id": aid, "kind": kind, "name": name, "meta": m})))
}
fn row(r: &rusqlite::Row) -> rusqlite::Result<Value> { Ok(json!({"id": r.get::<_, String>(0)?, "kind": r.get::<_, String>(1)?, "name": r.get::<_, String>(2)?, "size": r.get::<_, i64>(3)?, "meta": serde_json::from_str::<Value>(&r.get::<_, String>(4)?).unwrap_or_default(), "at": r.get::<_, i64>(5)?})) }
pub async fn assets(u: User, State(a): State<S>, P(id): P<String>) -> R { a.project(&u, &id)?; let db = a.db(); let mut q = db.prepare("SELECT id,kind,name,size,meta,created FROM assets WHERE owner=? AND project=? ORDER BY created DESC")?; Ok(Json(json!(q.query_map([&u.id, &id], row)?.collect::<Result<Vec<_>, _>>()?))) }
fn mine(a: &App, u: &User, id: &str) -> R<(String, String)> { a.db().query_row("SELECT name,ext FROM assets WHERE id=? AND owner=?", [id, &u.id], |r| Ok((r.get(0)?, r.get(1)?))).optional()?.ok_or_else(gone) }
async fn send(f: std::path::PathBuf, r: Request) -> Response { let mut o = tower_http::services::ServeFile::new(f).oneshot(r).await.into_response(); o.headers_mut().insert("cache-control", "private, max-age=86400".parse().unwrap()); o }
pub async fn asset(u: User, State(a): State<S>, P(id): P<String>, Query(q): Q, r: Request) -> R<Response> { let (n, e) = mine(&a, &u, &id)?; let f = media::file_of(&a, &id).ok_or_else(gone)?;
    // ?w=640 这样的地址要缩略图：列表、卡片和胶片条用它，不用把原图整张拉下来
    let f = match q.get("w").and_then(|w| w.parse::<u32>().ok()).filter(|w| media::THUMBS.contains(w)) { Some(w) => media::thumb(&a, &id, &f, w).await.unwrap_or(f), None if q.contains_key("peek") => media::peek(&a, &id, &f).await.unwrap_or(f), None => f };
    let o = send(f, r).await; Ok(if q.contains_key("download") { engine::attach(o, &if n.ends_with(&format!(".{e}")) { n } else { format!("{n}.{e}") }) } else { o }) }
/// 删除前先列出用到它的项目和镜头；确认后才清掉引用和文件
pub async fn del_asset(u: User, State(a): State<S>, P(id): P<String>, Query(q): Q) -> R {
    let (_, ext) = mine(&a, &u, &id)?; let list: Vec<(String, String)> = { let db = a.db(); let mut s = db.prepare("SELECT id,doc FROM projects WHERE owner=?")?; s.query_map([&u.id], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<Result<_, _>>()? }; let mut used = vec![];
    for (p, d) in list.iter().filter(|(_, d)| d.contains(&id)) { let d: Doc = serde_json::from_str(d)?; let mut w = vec![]; for (i, s) in d.shots.iter().enumerate() { if s.still == id { w.push(format!("镜头 {:02} 的分镜图", i + 1)) } } for x in &d.actors { if x.photo == id { w.push(format!("{}的参考照片", x.name)) } for l in &x.looks { if l.asset == id { let n: Vec<String> = d.shots.iter().enumerate().filter(|(_, s)| s.actors.contains(&x.id)).map(|(i, _)| format!("{:02}", i + 1)).collect(); w.push(format!("{}的“{}”造型（镜头 {}）", x.name, l.name, n.join("、"))) } } } for s in &d.scenes { if s.place.asset == id { w.push(format!("“{}”的场景图", s.title)) } } for l in &d.lines { if l.audio == id { w.push(format!("台词“{}”的录音", l.text)) } } for c in &d.timeline { if c.asset == id { w.push(format!("时间轴上的“{}”", c.title)) } } if d.audio.music == id { w.push("配乐".into()) } for x in &d.audio.fx { if x.asset == id { w.push(format!("音效“{}”", x.text)) } } for s in &d.scenes { if s.place.more.iter().any(|m| m.asset == id) { w.push(format!("“{}”的局部图", s.title)) } } if w.is_empty() { w.push("历史画面".into()) } used.push(json!({"project_id": p, "title": d.title, "where": w})) }
    if !q.contains_key("confirm") { return Ok(Json(json!({"used": used, "deleted": false}))) }
    fn clear(v: &mut Value, id: &str) { match v { Value::String(s) if s == id => *s = String::new(), Value::Array(l) => { l.retain(|x| x != id); l.iter_mut().for_each(|x| clear(x, id)) } Value::Object(m) => m.values_mut().for_each(|x| clear(x, id)), _ => {} } }
    for u2 in &used { let r = a.edit(&u.id, st(u2, "project_id"), |d| { if let Ok(mut v) = serde_json::to_value(&*d) { clear(&mut v, &id); if let Ok(n) = Doc::from_value(v) { *d = n } } }); if let Err(e) = r && e.0 != axum::http::StatusCode::NOT_FOUND { return Err(e) } }
    { let db = a.db(); db.execute("DELETE FROM assets WHERE id=?", [&id])?; db.execute("UPDATE segments SET asset='' WHERE asset=?", [&id])?; db.execute("UPDATE segments SET candidate='' WHERE candidate=?", [&id])?; for x in [format!("\"{id}\","), format!(",\"{id}\""), format!("\"{id}\"")] { db.execute("UPDATE segments SET takes=REPLACE(takes,?,'') WHERE instr(takes,?)", [&x, &x])?; } } let _ = std::fs::remove_file(a.dir.join("assets").join(format!("{id}.{ext}"))); media::drop_thumbs(&a, &id); Ok(Json(json!({"used": used, "deleted": true})))
}
pub async fn voices(_: User, State(a): State<S>) -> R { let (m, v) = relay::voices(&a).await; Ok(Json(json!({"ready": !m.is_empty(), "voices": v.iter().map(|v| json!({"id": v, "name": v})).collect::<Vec<_>>()}))) }
/// 用中转站的配音模型读这一句。结果按“原句+语言+语速”绑定，改字后自动作废
pub async fn speak(u: User, a: State<S>, l: P<String>, b: Json<Value>) -> R { extra::through(speak_all(u, a, l, b)).await }
async fn speak_all(u: User, State(a): State<S>, P(lid): P<String>, Json(b): Json<Value>) -> R {
    let p = a.project(&u, pid(&b))?; let l = p.doc.lines.iter().find(|l| l.id == lid).ok_or_else(gone)?.clone(); let (m, all) = relay::voices(&a).await; if m.is_empty() { return Err(err(422, "voice", "还没有选用配音模型。", json!({}))) } if l.text.trim().is_empty() { return Err(bad("这一句还没有文字。")) }
    let v = [Some(speech::voice_of(&p.doc, &l).to_string()), b["voice_id"].as_str().map(String::from)].into_iter().flatten().find(|v| all.contains(v)).ok_or_else(|| err(422, "voice", "先给这个角色选一个音色。", json!({})))?;
    let key = speech::audio_key(&p.doc, &l); let act = extra::acting(&p.doc, &l); let how = format!("{}，{}，{}{}", plan::lang_name(&p.doc.lang_of(&l)), l.tone, match l.speed.as_str() { "slow" => "慢速", "fast" => "稍快", _ => "自然语速" }, if act.is_empty() { String::new() } else { format!("。表演要求：{act}。只演出来，不要念出这些说明") });
    let mut q = json!({"model": m, "input": l.text.trim(), "instructions": how}); if v != "默认音色" { q["voice"] = json!(v) } let fail = |e: String| err(422, "voice", format!("配音没有成功。{e}"), json!({}));
    let aid = format!("ast_{}", token(10)); crate::admin::began(&a, crate::admin::Call { id: &aid, user: &u.id, project: &p.id, kind: "voice", model: &m, title: &l.text, points: 0 });
    let r = extra::sound_file(&a, "/v1/audio/speech", &q, &a.dir.join("assets"), &aid).await; crate::admin::ended(&a, &aid, r.as_ref().map(|_| ()).map_err(|e| e.as_str())); let (f, i) = r.map_err(fail)?; let ext = f.extension().and_then(|e| e.to_str()).unwrap_or("mp3").to_string();
    media::add_asset(&a, &u.id, &p.id, "audio", &format!("配音 {}", l.text.chars().take(16).collect::<String>()), &ext, f.metadata()?.len(), &i, &aid)?;
    let p = a.edit(&u.id, &p.id, |d| if let Some(x) = d.lines.iter_mut().find(|x| x.id == lid) { x.audio = aid.clone(); x.audio_ms = i["ms"].as_i64().unwrap_or(0); x.audio_for = key; x.original_voice = false; x.heard = false })?; Ok(Json(p.view()))
}

// ---------------------------------------------------------------- 导出
pub async fn export(u: User, State(a): State<S>, Json(b): Json<Value>) -> R {
    let p = a.project(&u, pid(&b))?; let d = &p.doc; let want = |k: &str| b[k] == true; if !["video", "srt", "stills", "prompts"].iter().any(|k| want(k)) { return Err(bad("至少选一项要导出的内容。")) }
    if want("video") { if d.timeline.is_empty() { return Err(err(422, "no_cut", "还没有粗剪。先生成片段，再自动粗剪。", json!({}))) } let miss: Vec<Value> = d.timeline.iter().filter(|c| c.asset.is_empty()).map(|c| json!({"clip_id": c.id, "job_id": c.job_id, "title": c.title, "shots": d.shots.iter().enumerate().filter(|(_, s)| s.start_ms < c.end_ms && s.end_ms > c.start_ms).map(|(i, _)| i + 1).collect::<Vec<_>>()})).collect(); if !miss.is_empty() { return Err(err(422, "missing", format!("还缺 {} 段画面，补齐后再导出。", miss.len()), json!({"missing": miss}))) } }
    if want("srt") && media::subs(d).is_empty() { return Err(bad("没有台词，不需要字幕文件。")) }
    let id = format!("exp_{}", token(8)); let spec = json!({"doc": d, "version": p.version, "video": want("video"), "srt": want("srt"), "stills": want("stills"), "prompts": want("prompts"), "burn": want("burn"), "res": match st(&b, "res") { r @ ("480p" | "1080p") => r, _ => "720p" }});
    a.db().execute("INSERT INTO exports(id,project,user,seq,spec,status,created) VALUES(?,?,?,?,?,'queued',?)", params![id, p.id, u.id, p.seq, spec.to_string(), now()])?; a.wake.notify_one(); Ok(Json(json!({"id": id})))
}
pub async fn exports(u: User, State(a): State<S>, P(id): P<String>) -> R {
    a.project(&u, &id)?; let db = a.db(); let mut q = db.prepare("SELECT id,seq,spec,status,error,files,created,(SELECT token FROM shares WHERE export=exports.id) FROM exports WHERE project=? AND user=? ORDER BY created DESC LIMIT 40")?;
    let v: Vec<Value> = q.query_map([&id, &u.id], |r| { let s: Value = serde_json::from_str(&r.get::<_, String>(2)?).unwrap_or_default(); Ok(json!({"id": r.get::<_, String>(0)?, "seq": r.get::<_, i64>(1)?, "version": s["version"], "res": s["res"], "burn": s["burn"], "video": s["video"], "aspect": s["doc"]["aspect"], "status": r.get::<_, String>(3)?, "share": r.get::<_, Option<String>>(7)?.map(|t| format!("/s/{t}")), "error": r.get::<_, String>(4)?, "files": serde_json::from_str::<Value>(&r.get::<_, String>(5)?).unwrap_or_default(), "at": r.get::<_, i64>(6)?})) })?.collect::<Result<_, _>>()?; Ok(Json(json!(v)))
}
pub async fn retry_export(u: User, State(a): State<S>, P(id): P<String>) -> R { if a.db().execute("UPDATE exports SET status='queued',error='' WHERE id=? AND user=? AND status='failed'", [&id, &u.id])? == 0 { return Err(gone()) } a.wake.notify_one(); Ok(Json(json!({"ok": true}))) }
pub async fn export_file(u: User, State(a): State<S>, P((id, n)): P<(String, usize)>, Query(q): Q, r: Request) -> R<Response> { let f: String = a.db().query_row("SELECT files FROM exports WHERE id=? AND user=?", [&id, &u.id], |r| r.get(0)).optional()?.ok_or_else(gone)?; let v: Value = serde_json::from_str(&f)?; let x = &v[n]; let path = a.dir.join("exports").join(&id).join(st(x, "file")); if !path.is_file() { return Err(gone()) } let o = send(path, r).await; Ok(if q.contains_key("view") { o } else { engine::attach(o, st(x, "name")) }) }
pub fn run_exports(a: &S, busy: &Arc<Mutex<HashSet<String>>>) {
    if busy.lock().unwrap().iter().any(|b| b.starts_with("exp_")) { return }
    let r: Option<(String, String)> = a.db().query_row("SELECT id,spec FROM exports WHERE status='queued' ORDER BY created LIMIT 1", [], |r| Ok((r.get(0)?, r.get(1)?))).optional().ok().flatten(); let Some((id, spec)) = r else { return };
    busy.lock().unwrap().insert(id.clone()); let _ = a.db().execute("UPDATE exports SET status='running' WHERE id=?", [&id]); let (a, busy) = (a.clone(), busy.clone());
    tokio::spawn(async move {
        let r = make_export(&a, &id, &spec).await; let (st, e, f) = match r { Ok(f) => ("done", String::new(), json!(f)), Err(e) => ("failed", e.to_string(), json!([])) };
        let _ = a.db().execute("UPDATE exports SET status=?,error=?,files=? WHERE id=?", params![st, e, f.to_string(), id]); busy.lock().unwrap().remove(&id); a.wake.notify_one();
    });
}
async fn make_export(a: &App, id: &str, spec: &str) -> anyhow::Result<Vec<Value>> {
    let s: Value = serde_json::from_str(spec)?; let d: Doc = serde_json::from_value(s["doc"].clone())?; let dir = a.dir.join("exports").join(id); std::fs::create_dir_all(&dir)?; let mut out = vec![]; let t = &d.title; let v = s["version"].as_i64().unwrap_or(1);
    if s["video"] == true { let f = dir.join("film.mp4"); media::compose(a, &d, st(&s, "res"), s["burn"] == true, &f).await?; let m = media::probe(&f).await?; let want = media::layout(&d).1; let black = media::black_frames(&f).await; out.push(json!({"file": "film.mp4", "name": format!("{t}-第{v}版.mp4"), "kind": "video", "ms": m["ms"], "want_ms": want, "w": m["w"], "h": m["h"], "size": f.metadata()?.len(), "black": black})); if (m["ms"].as_i64().unwrap_or(0) - want).abs() > 150 { anyhow::bail!("成片时长 {} 毫秒，与时间轴 {want} 毫秒不符。", m["ms"]) } }
    let mut text = |file: &str, name: String, kind: &str, body: String| -> anyhow::Result<()> { std::fs::write(dir.join(file), &body)?; out.push(json!({"file": file, "name": name, "kind": kind, "size": body.len()})); Ok(()) };
    if s["srt"] == true { text("film.srt", format!("{t}-第{v}版.srt"), "srt", media::srt(&d))? } if s["prompts"] == true { text("prompts.txt", format!("{t}-镜头提示词.txt"), "text", media::prompt_file(&d))? }
    if s["stills"] == true { for (i, x) in d.shots.iter().enumerate() { if let Some(f) = media::file_of(a, &x.still) { let e = f.extension().and_then(|e| e.to_str()).unwrap_or("jpg").to_string(); let n = format!("still-{:02}.{e}", i + 1); std::fs::copy(&f, dir.join(&n))?; out.push(json!({"file": n, "name": format!("{t}-镜头{:02}.{e}", i + 1), "kind": "image", "size": f.metadata()?.len()})) } } }
    Ok(out)
}

// ---------------------------------------------------------------- 词库管理
pub async fn terms(Admin(_): Admin, State(a): State<S>) -> R { let db = a.db(); let mut q = db.prepare("SELECT id,draft FROM terms WHERE draft IS NOT NULL")?; let d: HashMap<String, Value> = q.query_map([], |r| Ok((r.get::<_, String>(0)?, serde_json::from_str(&r.get::<_, String>(1)?).unwrap_or_default())))?.collect::<Result<_, _>>()?; Ok(Json(json!({"terms": lexicon::all(), "drafts": d}))) }
/// 保存草稿；发布前不影响任何人
pub async fn draft(Admin(_): Admin, State(a): State<S>, Json(b): Json<Value>) -> R {
    let mut t: lexicon::Term = serde_json::from_value(b).map_err(|_| bad("词条内容不完整。"))?; let all = lexicon::all();
    if t.name.trim().is_empty() || t.text.trim().is_empty() { return Err(bad("名称和写入镜头的描述都要填。")) } if t.name.chars().count() > 20 || t.text.chars().count() > 200 { return Err(bad("名称最多 20 字，描述最多 200 字。")) }
    let Some(cat) = all.iter().find(|x| x.group == t.group && x.cat == t.cat) else { return Err(bad("请选择分类。")) }; t.cat_name = cat.cat_name.clone();
    if let Some(x) = all.iter().find(|x| x.id != t.id && (x.name == t.name || x.aliases.contains(&t.name) || t.aliases.iter().any(|a| *a == x.name || x.aliases.contains(a)))) { return Err(bad(format!("“{}”已有同名或同别名的词条，可以把新叫法加进它的别名。", x.name))) }
    match all.iter().find(|x| x.id == t.id) { Some(o) => { t.v = o.v; t.custom = o.custom } None => { t.id = format!("{}.{}.u{}", t.group, t.cat, token(3)); t.v = 0; t.custom = true } }
    a.db().execute("INSERT INTO terms(id,draft) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET draft=excluded.draft", params![t.id, serde_json::to_string(&t)?])?; Ok(Json(serde_json::to_value(t)?))
}
/// 发布：编号不变、版本加一。旧项目保存的是选词当时的描述，不会被改写
pub async fn publish(Admin(_): Admin, State(a): State<S>, P(id): P<String>) -> R {
    let db = a.db(); let d: String = db.query_row("SELECT draft FROM terms WHERE id=? AND draft IS NOT NULL", [&id], |r| r.get(0)).optional()?.ok_or_else(gone)?; let mut t: lexicon::Term = serde_json::from_str(&d)?; t.v += 1; if t.status != "off" { t.status = "on".into() }
    db.execute("UPDATE terms SET published=?,draft=NULL WHERE id=?", params![serde_json::to_string(&t)?, id])?; lexicon::OVERRIDES.write().unwrap().insert(id, t.clone()); Ok(Json(serde_json::to_value(t)?))
}
pub async fn jobs_view(u: User, State(a): State<S>) -> R { let ids: Vec<String> = { let db = a.db(); let mut q = db.prepare("SELECT DISTINCT j.id FROM jobs j JOIN segments s ON s.job=j.id WHERE j.user=? AND s.status IN ('queued','submitting','running','unknown')")?; q.query_map([&u.id], |r| r.get(0))?.collect::<Result<_, _>>()? }; Ok(Json(json!(ids.iter().map(|i| jobs::view(&a, &u.id, i)).collect::<R<Vec<_>>>()?))) }
