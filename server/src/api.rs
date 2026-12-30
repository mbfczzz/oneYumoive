//! 业务接口（PPT 62–63 页的路径，加上项目、素材、词库和导出）。
use crate::app::*;
use crate::staff::Desk;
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
    // clip：这部片子最近做好的一段视频，首页卡片拿它当“活的封面”；连同它是哪一次生成的一起取。last 只要最近的一部，only 只要点名的几部：打开目录、隔一会儿看一眼进度，都不用把整张列表取一遍。取完就放开数据库再逐部整理：片子多的人打开首页，不能让别人等着。status 前的加号是让数据库先按影片找，别去翻全站做好的片段
    type Row = (String, String, i64, i64, String, i64, Option<String>, Option<String>);
    let rows: Vec<Row> = { let db = a.db(); let mut s = db.prepare("SELECT p.id,p.title,p.version,p.updated,p.doc,(SELECT count(*) FROM segments g JOIN jobs j ON j.id=g.job WHERE j.project=p.id AND +g.status IN ('queued','submitting','running','unknown')),(SELECT j.id||' '||g.asset FROM segments g JOIN jobs j ON j.id=g.job JOIN assets x ON x.id=g.asset AND x.kind='clip' WHERE j.project=p.id AND +g.status='done' ORDER BY j.created DESC, g.idx LIMIT 1),(SELECT g.status FROM segments g JOIN jobs j ON j.id=g.job WHERE j.project=p.id AND j.kind='video' ORDER BY j.created DESC, g.idx LIMIT 1) FROM projects p WHERE p.owner=?1 AND p.deleted=?2 AND p.id NOT IN (SELECT project FROM wxdraft) AND (?3='' OR instr(','||?3||',', ','||p.id||',')>0) ORDER BY p.updated DESC LIMIT ?4")?; let l = s.query_map(params![u.id, q.contains_key("deleted"), q.get("only").map_or("", |x| x), if q.contains_key("last") { 1 } else { -1 }], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?, r.get(7)?)))?.collect::<Result<_, _>>()?; l };
    let v: Vec<Value> = rows.into_iter().map(|(id, title, version, updated, doc, active, clip, last)| {
        let d = Doc::read(&doc).unwrap_or_default();
        let cover = d.cover(); let new = clip.as_deref().and_then(|x| x.split_once(' '));
        // 新手版挑过哪一次当成片，就放哪一次；挑完又拍好了新的，放新的。另存来的还没拍过，放带过来的那一段
        let clip = new.filter(|(job, _)| d.level != "entry" || *job != d.film.last).map(|x| x.1.to_string()).or_else(|| d.timeline.iter().map(|c| &c.asset).find(|x| !x.is_empty()).cloned()).or_else(|| new.map(|x| x.1.to_string()));
        // 还没有自己的画面就空着，页面上是一块写着片名的场记板，不拿示例图冒充
        json!({"id": id, "title": title, "version": version, "updated": updated, "active": active, "cover": cover, "type": if d.level == "entry" { st(lexicon::easy_kind(&d.video_type), "name").to_string() /* 以前的没有选过，空着 */ } else if d.video_type == "custom" && !d.custom_type.trim().is_empty() { d.custom_type.trim().to_string() } else { lexicon::name_of("types", &d.video_type) }, "level": if d.level.is_empty() { "master" } else { d.level.as_str() }, "medium": lexicon::name_of("mediums", &d.medium), "duration_ms": if d.level == "entry" && d.timeline.iter().any(|c| !c.asset.is_empty()) { d.timeline.iter().map(|c| c.out_ms - c.in_ms).sum() } else { d.duration_ms } /* 新手版拍好了的，写成片真有多长 */, "aspect": d.aspect, "last_step": d.last_step, "last_device": d.last_device, "shots": d.shots.len(), "stills": d.shots.iter().filter(|s| !s.still.is_empty()).count(), "cut": d.timeline.len(), "parent": d.parent, "clip": clip, /* 最近一次拍视频拍成了没有 */ "last": last})
    }).collect(); Ok(Json(json!(v)))
}
pub async fn create(u: User, State(a): State<S>, Json(b): Json<Value>) -> R {
    let mut d = match st(&b, "sample") { "" => Doc::blank(), s => samples::make(s).ok_or_else(|| bad("没有这个示例。"))? };
    if let Some(f) = b["fields"].as_object() { let mut v = serde_json::to_value(&d)?; for (k, x) in f { v[k] = x.clone() } d = Doc::from_value(v).map_err(|e| { tracing::warn!("内容格式不对：{e}"); bad("内容格式不对。") })?; owned(&a, &u, &serde_json::to_value(&d)?)?; }
    // 选了哪一档：新手版带着一句提示词直接开拍；进阶版、大师版走原来的步骤
    let level = st(&b, "level"); if !level.is_empty() { crate::story::graded(&mut d, level, st(&b, "text")).map_err(bad)? }
    let fresh = { let mut x = Doc::blank(); if !level.is_empty() { let _ = crate::story::graded(&mut x, level, ""); } x };
    // 同一版点进去几次都是同一张白纸：有一张还没动过的就接着用它，别来回看几眼就留下一排“未命名影片”。again 是这个标签页上次建的那一张；不是它的，放了一阵子没动的才拿来用：刚建的可能正开在另一个标签页、另一台设备上；在那边点过几样的，放多久也不拿
    if d == fresh {
        let easy = d.level == "entry"; let hit = { let db = a.db(); let old: Vec<(String, String)> = db.prepare("SELECT id,doc FROM projects WHERE owner=? AND deleted=0 AND title=? AND (id=? OR updated<?) AND id NOT IN (SELECT project FROM wxdraft) ORDER BY updated DESC LIMIT 40")?.query_map(params![u.id, d.title, st(&b, "again"), now() - IDLE], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<Result<_, _>>()?; old.into_iter().find(|(id, x)| serde_json::from_str::<Doc>(x).is_ok_and(|mut x| { x.last_step.clone_from(&d.last_step); x.last_device.clone_from(&d.last_device); if easy && id == st(&b, "again") && x.level == "entry" && x.talk.text.trim().is_empty() { unpick(&mut x, &d) } x == d })).and_then(|(id, _)| crate::app::project_in(&db, &u.id, &id).transpose()).transpose()? };
        // 新手版只点过几样、还没写故事也没放图的，也还是那张白纸：点过的恢复成没选
        if let Some(mut p) = hit { /* 交给谁了就记一笔：紧接着又有别处点进来，不会拿到同一张 */ p.updated = now(); a.db().execute("UPDATE projects SET updated=? WHERE id=?", params![p.updated, p.id])?; let mut x = p.doc.clone(); if easy { unpick(&mut x, &d) } if serde_json::to_value(&x)? == serde_json::to_value(&p.doc)? { return Ok(Json(p.view())) } let f = json!({"video_type": x.video_type, "custom_type": x.custom_type, "aspect": x.aspect, "style_id": x.style_id, "medium": x.medium, "model": x.model, "duration_ms": x.duration_ms, "words": x.words, "talk": x.talk}); return Ok(Json(crate::app::patch(&mut a.db(), &u.id, &p.id, p.seq, &f, &json!({}))?.0.view())) }
    }
    Ok(Json(new_project(&a.db(), &u.id, &d)?.view()))
}
/// 一张白纸放了多久没动，才算没有人在用
const IDLE: i64 = 10 * 60_000;
/// 新手版点着选的那几样，恢复成刚新建时的样子
fn unpick(x: &mut Doc, d: &Doc) { x.video_type.clone_from(&d.video_type); x.custom_type.clone_from(&d.custom_type); x.aspect.clone_from(&d.aspect); x.style_id.clone_from(&d.style_id); x.medium.clone_from(&d.medium); x.model.clone_from(&d.model); x.words.clear(); x.talk = Default::default(); x.duration_ms = d.duration_ms; plan::easy(x) }
/// tried：页面送出去、没等到回应的那几次改动的编号，答复里说清楚哪几次其实存上了
pub async fn get(u: User, State(a): State<S>, P(id): P<String>, Query(q): Q) -> R {
    // 先看编号再读内容：反过来的话，正好在中间存上的那一次，会说存上了，内容里却没有
    let saved: Vec<String> = q.get("tried").map(|t| { let l = a.saved.lock().unwrap(); t.split(',').filter(|x| l.iter().any(|y| y == x)).map(String::from).collect() }).unwrap_or_default();
    let mut v = a.project(&u, &id)?.view(); if q.contains_key("tried") { v["saved"] = json!(saved) } Ok(Json(v))
}
/// 文档里引用的素材必须是本人的
fn owned(a: &App, u: &User, v: &Value) -> R<()> {
    fn walk(v: &Value, o: &mut BTreeSet<String>) { match v { Value::String(s) if s.starts_with("ast_") => { o.insert(s.clone()); } Value::Array(l) => l.iter().for_each(|x| walk(x, o)), Value::Object(m) => m.values().for_each(|x| walk(x, o)), _ => {} } }
    let mut ids = BTreeSet::new(); walk(v, &mut ids); let db = a.db();
    for i in ids { if db.query_row("SELECT 1 FROM assets WHERE id=? AND owner!=?", [&i, &u.id], |_| Ok(())).optional()?.is_some() { return Err(bad("引用了不属于你的素材。")) } } Ok(())
}
pub async fn patch(u: User, State(a): State<S>, P(id): P<String>, Json(b): Json<Value>) -> R {
    owned(&a, &u, &b["patch"])?;
    let (p, merged, more) = crate::app::patch(&mut a.db(), &u.id, &id, b["base"].as_i64().ok_or_else(|| bad("缺少项目版本。"))?, &b["patch"], &b["choices"])?;
    if let Some(k) = b["id"].as_str().filter(|k| k.len() <= 64) { let mut l = a.saved.lock().unwrap(); if l.len() >= 5000 { l.pop_front(); } l.push_back(k.into()) }
    // 合过的、别处跟着变了的，把整份带回去，页面照着换
    let mut v = if merged || more { p.view() } else { json!({"id": p.id, "seq": p.seq, "version": p.version, "updated": p.updated}) }; v["merged"] = json!(merged); Ok(Json(v))
}
/// 回收站：先移走，恢复后一切照旧
pub async fn remove(u: User, State(a): State<S>, P(id): P<String>, Query(q): Q) -> R {
    // 彻底删除只对回收站里的影片有效
    if q.contains_key("purge") { if a.db().query_row("SELECT 1 FROM projects WHERE id=? AND owner=? AND deleted=1", [&id, &u.id], |_| Ok(())).optional()?.is_none() { return Err(gone()) } crate::app::purge(&a, &u.id, &id)?; return Ok(Json(json!({"ok": true}))) }
    let n = a.db().execute("UPDATE projects SET deleted=?,updated=? WHERE id=? AND owner=?", params![!q.contains_key("restore"), now(), id, u.id])?; if n == 0 { return Err(gone()) } Ok(Json(json!({"ok": true})))
}
/// 另存为新影片，原片不动。照原样存的什么都带着；换了画幅的，花积分做好的片段也带着，铺满新画面；换了片长的要重新分镜，粗剪不再对得上
pub async fn fork(u: User, State(a): State<S>, P(id): P<String>, Json(b): Json<Value>) -> R {
    let p = a.project(&u, &id)?; let mut d = p.doc; let ms = b["duration_ms"].as_i64().filter(|m| (1000..=3_600_000).contains(m) && *m != d.duration_ms); let shape = Some(st(&b, "aspect")).filter(|x| ["16:9", "9:16", "1:1"].contains(x) && *x != d.aspect);
    d.title = if st(&b, "title").is_empty() { format!("{} 副本", d.title) } else { st(&b, "title").into() }; d.parent = id; (d.brief.confirmed_seq, d.brief.confirmed_version) = (0, 0); d.brief.hash.clear(); for c in &mut d.timeline { c.job_id.clear() }
    if let Some(x) = shape {
        let fresh = !plan::old_brief(&d); let old = plan::shape(&d); d.aspect = x.into(); let new = plan::shape(&d); d.prompts.hash.clear(); d.prompts.confirmed = false; for t in [&mut d.brief.text, &mut d.prompts.edited] { *t = t.replace(old, new) } if fresh && !d.brief.from.is_empty() { d.brief.from = plan::brief_key(&d) }
        for c in &mut d.timeline { c.fill = true } for s in &mut d.shots { s.still_ok = false }
    }
    if let Some(ms) = ms { d.timeline.clear(); d.audio.subs.clear(); d.prompts = Prompts::default(); d.brief = Brief { keep_lines: d.brief.keep_lines, ..Default::default() }; d.fit_ms = 0; if d.level == "entry" { d.duration_ms = ms } else { if ms > plan::cap_ms(&d.level) { d.level.clear() } rescale(&mut d, ms) } } // 新手版只有一镜，不重新分场，那一镜跟着片长走；超过进阶版能拍的长度，另存的这份直接是大师版，不然建出来就卡住
    // 新手版：这一份里还没有生成记录，带过来的那一段记在 came 里，成片页认得它
    if d.level == "entry" && ms.is_none() { // 拍好了还没进过成片页的，粗剪还是空的、或者还是上一次的：带现在该当成片的那一次
        let new: Option<(String, String)> = a.db().query_row("SELECT j.id,s.asset FROM jobs j JOIN segments s ON s.job=j.id JOIN assets x ON x.id=s.asset WHERE j.project=? AND j.kind='video' AND +s.status='done' ORDER BY j.created DESC LIMIT 1", [&d.parent], |r| Ok((r.get(0)?, r.get(1)?))).optional()?; if let Some((_, x)) = new.filter(|(j, _)| *j != d.film.last) { d.timeline = vec![jobs::whole(&a, &d, &x)] } }
    let came = if d.level == "entry" { d.timeline.iter().map(|c| c.asset.clone()).find(|x| !x.is_empty()).unwrap_or_default() } else { String::new() }; d.film = Film { came, ..Default::default() };
    plan::easy(&mut d); Ok(Json(new_project(&a.db(), &u.id, &d)?.view()))
}
/// 改片长：重新分场，台词跟着自己那一镜，已选的场景和分镜图沿用
fn rescale(d: &mut Doc, ms: i64) {
    let old = std::mem::take(d); *d = plan::resized(&old, ms); let place = old.scenes.first();
    if let Some(p) = place { for s in &mut d.scenes { if s.place.name.is_empty() { s.place = p.place.clone(); s.env = p.env.clone() } } }
    for s in &mut d.shots { if s.still.is_empty() && let Some(o) = old.shots.iter().find(|o| o.title == s.title && !o.still.is_empty()) { s.still = o.still.clone(); s.still_ok = false } }
}
pub async fn versions(u: User, State(a): State<S>, P(id): P<String>) -> R { a.project(&u, &id)?; let db = a.db(); let mut q = db.prepare("SELECT version,seq,note,at FROM versions WHERE project=? ORDER BY version DESC")?; let v: Vec<Value> = q.query_map([&id], |r| Ok(json!({"version": r.get::<_, i64>(0)?, "seq": r.get::<_, i64>(1)?, "note": r.get::<_, String>(2)?, "at": r.get::<_, i64>(3)?})))?.collect::<Result<_, _>>()?; Ok(Json(json!(v))) }
/// 保存当前内容为正式版本，之后的改动属于下一版
pub(crate) fn keep(db: &rusqlite::Connection, p: &mut Project, note: &str) -> anyhow::Result<i64> {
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
    // 那一版里用着的图、录音，后来有删掉了的：和当时删它一样，用到的地方空出来，不留一格打不开的图
    static R: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| regex::Regex::new(r"ast_[0-9a-z]+").unwrap()); let ids: BTreeSet<&str> = R.find_iter(&d).map(|m| m.as_str()).collect(); let mut doc = Doc::read(&d)?; let mut lost = vec![]; for id in ids { if tx.query_row("SELECT 1 FROM assets WHERE id=?", [id], |_| Ok(())).optional()?.is_none() { lost.push(id) } }
    if !lost.is_empty() { let mut v = serde_json::to_value(&doc)?; for id in lost { clear(&mut v, id) } doc = Doc::from_value(v)?; }
    keep(&tx, &mut p, &format!("恢复第 {v} 版之前"))?; p.doc = doc; save_in(&tx, &mut p)?; tx.commit()?; Ok(Json(p.view()))
}
/// 界面要用的计算结果：检查项、台词估时、创作要求、镜头稿、字幕
pub async fn derived(u: User, State(a): State<S>, P(id): P<String>) -> R {
    let p = a.project(&u, &id)?; let d = &p.doc; let (list, full) = plan::prompts(d); let h = plan::content(d); let (at, total) = media::layout(d); let doubt = relay::doubts(&a, &p.id); let voice = relay::model_of(&a, &relay::voices(&a).await.0).await;
    // 新手版没有创作要求这一步，拼给模型的话也不给他看
    let auto = if d.level == "entry" { String::new() } else { plan::brief(d) };
    Ok(Json(json!({"seq": p.seq, "issues": plan::check(d), "brief": if d.brief.edited { d.brief.text.clone() } else { auto.clone() }, "brief_auto": auto, "brief_key": plan::brief_key(d), "brief_old": plan::old_brief(d), "prompts": list, "full": full, "full_auto": if d.prompts.edited.is_empty() { None } else { Some(plan::prompts(&Doc { prompts: Prompts::default(), ..d.clone() }).1) }, "hash": h, "prompts_stale": !d.prompts.hash.is_empty() && d.prompts.hash != h, "brief_stale": d.brief.confirmed_version > 0 && d.brief.hash != h,
        "lines": d.lines.iter().map(|l| json!({"id": l.id, "est": speech::estimate(d, l), "points": relay::sound_price(&voice, extra::spoken_ms(&l.text)), "lang_name": plan::lang_name(&d.lang_of(l)), "key": speech::audio_key(d, l), "doubt": doubt.get(&said(&p.id, d, l)).map(|e| crate::calm::say(e, u.admin, true))})).collect::<Vec<_>>(), "subs": media::subs(d), "sheet": d.sheets.get(&d.video_type).filter(|x| !x.is_empty()).cloned().unwrap_or_else(|| story::sheet(d)), "sheet_auto": story::sheet(d), "sub_issues": media::sub_issues(d), "clips_at": at, "clips_ms": d.timeline.iter().map(|c| if c.asset.is_empty() { 0 } else { crate::jobs::meta(&a, &c.asset)["ms"].as_i64().unwrap_or(0) }).collect::<Vec<_>>(), "cut_ms": total, "question": if d.level == "entry" { None /* 新手版不聊故事，要说的都写在提示词里 */ } else { brief::next_question(d) }})))
}

// ---------------------------------------------------------------- 分镜
pub async fn plans(u: User, a: State<S>, b: Json<Value>) -> R { extra::through(plans_all(u, a, b)).await }
async fn plans_all(u: User, State(a): State<S>, Json(b): Json<Value>) -> R {
    let p = a.project(&u, pid(&b))?; let d = &p.doc;
    // 新手版从头拍到尾只有一段，不排分镜：排了就不是两步出片了
    if d.level == "entry" { return Err(bad("新手版不排分镜，写好故事直接生成。想一镜一镜地排，请先升到进阶版或大师版。")) }
    let miss: Vec<_> = plan::check(d).into_iter().filter(|i| i.kind == "missing" && i.level == "block").collect(); if !miss.is_empty() { return Err(err(422, "incomplete", "还缺几项设定，补齐后再分镜。", json!({"issues": miss}))) }
    // fresh：连亲手改过的也按故事重写；scenes：只重排这几场
    let mut base = p.doc.clone(); if b["fresh"] == true { for s in &mut base.shots { s.edited = false } for s in &mut base.scenes { s.edited = false } } let d = &base;
    let only: Vec<String> = b["scenes"].as_array().into_iter().flatten().filter_map(|x| x.as_str()).filter(|x| d.scene(x).is_some()).map(String::from).collect();
    let (mut scenes, mut shots) = if only.is_empty() { plan::propose(d) } else { plan::refresh(d, &only) }; let mut note = String::new();
    // 没说要不要用模型时：接了就用。动作片的时间表和口播的句子是定死的，只润色画面；自己写好镜号的脚本一个字不改，不用问模型；其余按故事重写
    if let Some(n) = story::scripted(d).filter(|_| only.is_empty()) { note = format!("照你写的 {n} 段脚本排好了，次序和内容都没有动，也没有调用文本模型。") }
    else if b["ai"].as_bool().unwrap_or_else(|| !st(&relay::conf(&a), "text").is_empty()) {
        let timed = only.is_empty() && ((d.video_type == "action" && !d.events.is_empty()) || (d.video_type == "talk" && shots.len() > 0 && !plan::answer(d, "script").is_empty()));
        let now = plan::current(d); // 改过的话说现在的，不要了的不提
        let r = if timed { refine(&a, &u, &p.id, &now, &shots).await.map(|s| (scenes.clone(), s)) } else { story::direct(&a, &u, &p.id, &now, &only).await };
        match r { Ok(x) => (scenes, shots) = x, Err(e) => note = format!("这次没有用上文本模型（{}），先按你写的内容排出这一版。", crate::calm::say(&e, u.admin, true).trim_end_matches('。')) }
    }
    if b["preview"] == true { return Ok(Json(json!({"scenes": scenes, "shots": shots, "note": note}))) }
    // 写分镜要等一会儿，也花了积分：这期间内容改过，写好的照样用上，改过的样子另留一版，不丢哪一边。画好的图跟着走
    let cur = a.project(&u, &p.id)?.doc; let moved = !plan::same_story(&p.doc, &cur); plan::rehang(&p.doc, &cur, &mut scenes, &mut shots); if moved { note += "写分镜的时候你又改过内容，这一版是照改之前写的；改过的样子留在版本记录里，随时能恢复。" }
    // 台词跟着写着它的那一镜走；说了有旁白的，旁白就要进成片
    let fit = |d: &mut Doc| { let old = d.clone(); d.scenes = scenes.clone(); d.shots = shots.clone(); d.prompts = Prompts::default(); if let Some(l) = plan::script_lines(d) { d.lines = l } plan::reseat(&old, d); plan::refx(&old, d); own_subs(&old, d); story::voice_over(d) };
    // 重排会换掉手动改过的镜头和文字稿，口播的台词也会跟着稿子变：先自动留一版，随时能恢复
    let mut next = cur.clone(); fit(&mut next); if moved || !cur.shots.is_empty() && (cur.shots != shots || cur.lines != next.lines || !cur.prompts.edited.is_empty()) { let mut db = a.db(); let tx = db.transaction()?; let mut q = project_in(&tx, &u.id, &p.id)?.ok_or_else(gone)?; keep(&tx, &mut q, "重排分镜之前")?; tx.commit()?; }
    let p = a.edit(&u.id, &p.id, fit)?; let mut v = p.view(); v["note"] = json!(note); Ok(Json(v))
}
/// 按模型单次上限把长镜头拆开；锁定的也拆，因为不拆就生成不了，画面留在第一段
pub async fn split(u: User, State(a): State<S>, Json(b): Json<Value>) -> R {
    let max = b["max_ms"].as_i64().filter(|m| (2000..=60_000).contains(m)).ok_or_else(|| bad("缺少单次上限。"))?; let p = a.project(&u, pid(&b))?; if p.doc.level == "entry" { return Err(bad("新手版从头到尾只有一段，不拆镜。想一镜一镜地排，请先升到进阶版或大师版。")) } if p.doc.shots.is_empty() { return Err(bad("还没有分镜。")) }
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
    // 粘贴长文是大师版的一步：别的档没有地方核对贴进来的东西
    if !a.project(&u, pid(&b))?.doc.level.is_empty() { return Err(bad("“粘贴长文”在大师版里。请先升到大师版，再把整段原文贴进来逐条核对。")) }
    if st(&b, "text").chars().count() > 20_000 { return Err(bad("一次最多两万字，请分段粘贴。")) } let t = crate::hear::tidy(st(&b, "text")); if t.is_empty() { return Err(bad("请先粘贴原文。")) } // 上限按贴进来的原文算，整理时补上的引号不算
    // 读文字不拿着数据库：两万字的对白要算一阵子，这期间别人的请求不该跟着等。原文编号先猜一个，进去以后对不上（同时又贴了一段）再重读
    let guess = brief::next_id(a.project(&u, pid(&b))?.doc.raw.iter().map(|r| r.id.as_str()), "M"); let ready = brief::parse(&t, &guess);
    let p = a.edit(&u.id, pid(&b), |d| {
        let raw = brief::next_id(d.raw.iter().map(|r| r.id.as_str()), "M"); let r = if raw == guess { ready } else { brief::parse(&t, &raw) };
        // 再次粘贴时替换上一段的解析；已确认写入设定的内容不动
        d.raw.push(Raw { id: raw, text: t }); d.parse = r.items; d.events = r.events; d.constraints = r.constraints;
        // “这句是谁说的”：片子里已经有的人也列出来
        for x in d.parse.iter_mut().filter(|x| x.key == "line" && !x.question.is_empty()) { let mut l: Vec<String> = x.options.iter().filter(|o| *o != "旁白").cloned().collect(); for n in d.actors.iter().map(|a| a.name.trim()).filter(|n| !n.is_empty()) { if !l.iter().any(|o| o == n) { l.push(n.into()) } } l.push("旁白".into()); x.options = l }
        if d.video_type.is_empty() { d.video_type = if r.kind.is_empty() { "film".into() } else { r.kind } } // 还没选类型的，听这段话的；没说的当微电影
    })?; Ok(Json(p.view()))
}
pub async fn decide(u: User, State(a): State<S>, P(id): P<String>, Json(b): Json<Value>) -> R {
    let mut e = Ok(()); let all: Vec<Value> = b["items"].as_array().cloned().unwrap_or_else(|| vec![b.clone()]);
    let p = a.edit(&u.id, &id, |d| { for i in &all { if e.is_ok() { e = brief::decide(d, st(i, "item_id"), st(i, "status"), i["value"].as_str().map(String::from)) } } plan::seat(d) })?; e.map_err(bad)?; Ok(Json(p.view()))
}
pub fn story_sync(d: &mut Doc) { if d.video_type == "film" { let f = d.form.get("film").cloned().unwrap_or_default(); let g = |k: &str| f.get(k).cloned().unwrap_or_default(); for (t, k) in [(&mut d.story.goal, "goal"), (&mut d.story.obstacle, "obstacle"), (&mut d.story.moment, "moment"), (&mut d.story.ending, "ending")] { let v = g(k); if !v.is_empty() { *t = v } } } }
pub async fn chat(u: User, a: State<S>, b: Json<Value>) -> R { extra::through(chat_all(u, a, b)).await }
async fn chat_all(u: User, State(a): State<S>, Json(b): Json<Value>) -> R {
    let (text, mut key) = (st(&b, "text").to_string(), st(&b, "key").to_string()); let id = pid(&b).to_string(); let p = a.project(&u, &id)?; let skip = b["skip"] == true; if p.doc.level == "entry" { return Err(bad("新手版不聊故事，直接在“故事”里写想拍什么。想从故事做起，请先升到进阶版或大师版。")) }
    if p.doc.video_type.is_empty() { return Err(bad("先选影片类型，我再来问。")) } if b["open"] == true && !p.doc.chat.is_empty() { return Ok(Json(p.view())) } if text.is_empty() && !skip && !b["open"].is_boolean() { return Err(bad("说点什么吧。")) } if text.chars().count() > 8000 { return Err(bad("内容较长，请用“粘贴长文”。")) }
    if key.is_empty() { key = brief::next_question(&p.doc).map(|q| st(&q, "key").to_string()).unwrap_or_default() }
    // 先在副本上听一遍：“好的”“改成竖屏”里没有新内容，就不去问模型，省一次积分
    let dry = (!text.is_empty()).then(|| { let mut d = p.doc.clone(); let h = story::heard(&mut d, &text, &key); (d, h) });
    // 接了文本模型时让它顺着用户的话追问；事实仍以用户原话为准
    let ai = match dry { Some((d, h)) if !h.rest.is_empty() && !st(&relay::conf(&a), "text").is_empty() => {
        let mut d = d; if h.skip { d.chat.push(Msg { role: "user".into(), key: format!("skip:{key}"), ..Default::default() }) } let q = brief::next_question(&d);
        let log: Vec<String> = p.doc.chat.iter().rev().take(8).rev().map(|m| format!("{}：{}", if m.role == "user" { "用户" } else { "助手" }, m.text)).collect();
        llm(&a, &u, (&id, "聊剧情"), "你是影片创作助手。先用一句话回应用户刚说的内容，不替用户添加事实；再只问下一个问题。facts 只写用户这句话里说到的，quote 是原话片段；suggest 是你的建议，最多 2 条，可以没有。返回 JSON：{\"reply\":\"不超过60字\",\"options\":[\"最多3个简短回答建议\"],\"facts\":[{\"label\":\"人物|地点|天气|时间|道具\",\"value\":\"\",\"quote\":\"\"}],\"suggest\":[{\"label\":\"低点|转折|结局|画面\",\"value\":\"不超过40字\"}]}", &format!("{}\n用户：{text}\n下一个要问：{}", log.join("\n"), q.map(|q| st(&q, "text").to_string()).unwrap_or("没有了，请用户核对内容".into()))).await.ok()
    } _ => None };
    let p = a.edit(&u.id, &id, |d| {
        let msg = |d: &mut Doc, role: &str, t: String, options: Vec<String>, key: String| { let id = brief::next_id(d.chat.iter().map(|m| m.id.as_str()), "T"); d.chat.push(Msg { id, role: role.into(), text: t, options, key, ..Default::default() }) };
        if skip && !key.is_empty() { msg(d, "user", "先跳过".into(), vec![], format!("skip:{key}")) } let mut h = story::Heard::default();
        if !text.is_empty() {
            h = story::heard(d, &text, &key); if let Some(m) = d.chat.iter_mut().rev().find(|m| m.role == "ai") { if m.options.contains(&text) { m.picked = text.clone() } }
            msg(d, "user", text.clone(), vec![], if h.skip { format!("skip:{key}") } else { key.clone() }); if let Some(v) = &ai { story::note(d, &text, v) }
            story_sync(d); plan::hear(d, &h.rest)
        }
        let q = brief::next_question(d); let next = q.as_ref().map(|q| st(q, "key").to_string()).unwrap_or("done".into()); let opts = q.as_ref().map(|q| serde_json::from_value::<Vec<String>>(q["options"].clone()).unwrap_or_default()).unwrap_or_default();
        if h.paste { msg(d, "ai", if d.level.is_empty() { "这段写得很细。用“粘贴长文”逐条核对谁用什么、谁打中谁、第几秒，再排进分镜。" } else { "这段写得很细，我先照故事记下了。谁用什么、谁打中谁、第几秒要逐条核对的话，升到大师版以后用“粘贴长文”。" }.into(), vec![], "paste".into()) }
        else if let Some(m) = ai.as_ref().filter(|m| !st(m, "reply").is_empty()) { let o: Vec<String> = m["options"].as_array().into_iter().flatten().filter_map(|x| x.as_str()).take(3).map(|x| x.chars().take(30).collect()).collect(); msg(d, "ai", [&h.say[..], &st(m, "reply").chars().take(200).collect::<String>()].into_iter().filter(|x| !x.is_empty()).collect::<Vec<_>>().join("\n"), o, next) }
        else { let bare = plan::answer(d, story::main_key(d)).trim().is_empty() && plan::answer(d, "script").trim().is_empty(); /* 一项项都跳过了：不说“内容都有了” */ let ask = match &q { Some(q) => st(q, "text").to_string(), None if !h.say.is_empty() => String::new(), None if bare => "该问的都问过了，可还没写要拍什么。直接在这里说一句想拍的内容，或者到“主线”里写。".into(), None if d.chat.iter().any(|m| m.key == "done") => "没有别的就进入下一步，还想到什么也可以接着说。".into(), None => "需要的内容都有了。核对右侧记录，没问题就进入下一步。".into() }; msg(d, "ai", [h.say, ask].into_iter().filter(|x| !x.is_empty()).collect::<Vec<_>>().join("\n"), opts, next) }
    })?; Ok(Json(p.view()))
}
pub async fn endings(u: User, a: State<S>, id: P<String>, q: Q) -> R { extra::through(endings_all(u, a, id, q)).await }
async fn endings_all(u: User, State(a): State<S>, P(id): P<String>, Query(q): Q) -> R {
    let d = a.project(&u, &id)?.doc; let n = q.get("round").and_then(|r| r.parse().ok()).unwrap_or(0usize); let base = brief::endings(&d, n);
    if q.contains_key("ai") { if let Ok(v) = llm(&a, &u, (&id, "想结局"), "给出三种不同的影片结局。保留用户已说过的人物、地点和事实，只改变最后的结果。返回 JSON：{\"endings\":[{\"title\":\"不超过8字\",\"text\":\"不超过50字\"}]}", &plan::asked(&d)).await { let l: Vec<Value> = v["endings"].as_array().into_iter().flatten().filter(|e| !st(e, "title").is_empty() && !st(e, "text").is_empty()).take(3).enumerate().map(|(i, e)| json!({"id": format!("ai-{n}-{i}"), "title": e["title"], "text": e["text"], "img": base[i % base.len()]["img"], "ai": true})).collect(); if l.len() == 3 { return Ok(Json(json!(l))) } } }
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
        n.wear = n.worn(); if scope == "all" { n.wear.clear() } else { n.wear.retain(|w| !(w.scope == scope && w.scene_id == scene)) } n.wear.push(Wear { look_id: look.into(), scope: scope.into(), scene_id: if scope == "all" { String::new() } else { scene.into() } });
    }
    let p = a.edit(&u.id, &p.id, |d| { if let Some(x) = d.actors.iter_mut().find(|x| x.id == aid) { *x = n } if !look.is_empty() { let from = d.scenes.iter().position(|s| s.id == scene); let mine: Vec<bool> = (0..d.shots.len()).map(|i| plan::cast_of(d, i).iter().any(|a| a.id == aid)).collect(); let hit: HashSet<String> = d.scenes.iter().enumerate().filter(|(i, s)| match scope { "all" => true, "only" => s.id == scene, _ => Some(*i) >= from }).map(|(_, s)| s.id.clone()).collect(); for (s, on) in d.shots.iter_mut().zip(mine) { if on && hit.contains(&s.scene_id) { s.still_ok = false } } } })?; Ok(Json(p.view()))
}

// ---------------------------------------------------------------- 文本模型（可选）
use crate::relay::{self, chat as llm};
/// 只让模型改写画面描述；镜头编号、时码、出场角色和台词由程序保证
async fn refine(a: &App, u: &User, film: &str, d: &Doc, shots: &[Shot]) -> Result<Vec<Shot>, String> {
    let frame: Vec<Value> = shots.iter().map(|s| json!({"id": s.id, "seconds": (s.end_ms - s.start_ms) as f64 / 1000.0, "title": s.title, "action": s.action})).collect();
    let v = llm(a, u, (film, "润色分镜"), "你是分镜导演。按给定镜头逐镜写可拍摄的画面，跟着内容往前推进，各镜不重复，不增删镜头、不改结果、不改台词、不新增人物。返回 JSON：{\"shots\":[{\"id\":\"\",\"title\":\"\",\"action\":\"\",\"camera\":\"\",\"light\":\"\",\"sound\":\"\",\"state_out\":\"本镜结束时人物位置和状态\"}]}", &format!("{}\n\n镜头：{}", plan::asked(d), json!(frame))).await?;
    let mut out = shots.to_vec(); let l = v["shots"].as_array().ok_or("它的回答里没有分镜")?;
    for s in &mut out { if s.locked { continue } let n = l.iter().find(|x| x["id"] == s.id.as_str()).ok_or("镜头不全")?; if st(n, "action").is_empty() { return Err("有镜头缺少动作".into()) } for (t, k) in [(&mut s.title, "title"), (&mut s.action, "action"), (&mut s.camera, "camera"), (&mut s.light, "light"), (&mut s.sound, "sound"), (&mut s.state_out, "state_out")] { let x = st(n, k); if !x.is_empty() { *t = x.chars().take(600).collect() } } s.state_in.clear() }
    plan::link_states(&mut out); Ok(out)
}
pub async fn llm_get(_: User, State(a): State<S>) -> R { let c = relay::conf(&a); Ok(Json(json!({"on": !st(&c, "text").is_empty()}))) }

// ---------------------------------------------------------------- 素材与配音
const KINDS: &[(&str, &[&str])] = &[("image", &["jpg", "jpeg", "png", "webp"]), ("audio", &["mp3", "wav", "m4a", "ogg", "webm", "flac", "aac"]), ("clip", &["mp4", "mov", "webm", "mkv"])];
pub async fn upload(u: User, State(a): State<S>, P(id): P<String>, Query(q): Q, body: Body) -> R {
    a.project(&u, &id)?; let kind = q.get("kind").map(String::as_str).unwrap_or("image"); let name: String = q.get("name").map(String::as_str).unwrap_or("素材").chars().filter(|c| !c.is_control()).take(120).collect(); let ext = name.rsplit('.').next().unwrap_or("").to_lowercase();
    let ok = KINDS.iter().find(|k| k.0 == kind).ok_or_else(|| bad("素材类型不对。"))?.1; if !ok.contains(&ext.as_str()) { return Err(bad(format!("支持的格式：{}。", ok.join("、")))) }
    let aid = format!("ast_{}", token(10)); let f = a.dir.join("assets").join(format!("{aid}.{ext}")); let n = engine::save_body(body, &f, if kind == "clip" { 2 << 30 } else { 100 << 20 }).await?;
    // 图片先只看文件头：几百 KB 的一张能有一亿多像素，直接去解会把内存吃光
    if kind == "image" { let g = f.clone(); let b = tokio::task::spawn_blocking(move || { use std::io::Read; let mut b = vec![]; std::fs::File::open(g).and_then(|x| x.take(8 << 20).read_to_end(&mut b)).map(|_| b) }).await??; if let Err(e) = media::sane(&b) { let _ = std::fs::remove_file(&f); return Err(bad(e)) } }
    let m = match media::probe(&f).await { Ok(m) if (kind == "audio" && m["audio"] == true) || (kind != "audio" && m["video"] == true) => m, r => { let _ = std::fs::remove_file(&f); return Err(bad(r.err().map(|e| e.to_string()).unwrap_or("文件内容和类型不符。".into()))) } };
    let mut m = m; if kind == "image" { let (w, h) = (m["w"].as_i64().unwrap_or(0), m["h"].as_i64().unwrap_or(0)); if w.min(h) < 512 { m["warn"] = json!("这张图有点小，拍出来可能不清楚。建议换一张短边 512 像素以上的。") } if q.contains_key("face") && let Some(n) = extra::face_note(&f, &m).await { m["warn"] = json!(n) } }
    media::add_asset(&a, &u.id, &id, kind, &name, &ext, n, &m, &aid)?; Ok(Json(json!({"id": aid, "kind": kind, "name": name, "meta": m})))
}
fn row(r: &rusqlite::Row) -> rusqlite::Result<Value> { Ok(json!({"id": r.get::<_, String>(0)?, "kind": r.get::<_, String>(1)?, "name": r.get::<_, String>(2)?, "size": r.get::<_, i64>(3)?, "meta": serde_json::from_str::<Value>(&r.get::<_, String>(4)?).unwrap_or_default(), "at": r.get::<_, i64>(5)?})) }
/// 一部影片的素材。另存出来的影片，还用着原片的素材，也列出来
pub async fn assets(u: User, State(a): State<S>, P(id): P<String>) -> R {
    static R: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| regex::Regex::new(r"ast_[0-9a-z]+").unwrap()); let d = a.project(&u, &id)?.doc; let mut on: HashSet<String> = HashSet::new(); if !d.parent.is_empty() { let t = serde_json::to_string(&d)?; on.extend(R.find_iter(&t).map(|m| m.as_str().to_string())) }
    let db = a.db(); let mut q = db.prepare("SELECT id,kind,name,size,meta,created FROM assets WHERE owner=?1 AND (project=?2 OR id IN (SELECT value FROM json_each(?3))) ORDER BY created DESC")?; Ok(Json(json!(q.query_map([&u.id, &id, &json!(on).to_string()], row)?.collect::<Result<Vec<_>, _>>()?)))
}
fn mine(a: &App, u: &User, id: &str) -> R<(String, String)> { a.db().query_row("SELECT name,ext FROM assets WHERE id=? AND owner=?", [id, &u.id], |r| Ok((r.get(0)?, r.get(1)?))).optional()?.ok_or_else(gone) }
async fn send(f: std::path::PathBuf, r: Request) -> Response { let mut o = tower_http::services::ServeFile::new(f).oneshot(r).await.into_response(); o.headers_mut().insert("cache-control", "private, max-age=86400".parse().unwrap()); o }
pub async fn asset(u: User, State(a): State<S>, P(id): P<String>, Query(q): Q, r: Request) -> R<Response> { let (n, e) = mine(&a, &u, &id)?; let n = q.get("as").map(|x| x.trim().chars().take(80).collect::<String>()).filter(|x| !x.is_empty()).unwrap_or(n); let f = media::file_of(&a, &id).ok_or_else(gone)?;
    // ?w=640 这样的地址要缩略图：列表、卡片和胶片条用它，不用把原图整张拉下来
    let f = match q.get("w").and_then(|w| w.parse::<u32>().ok()).filter(|w| media::THUMBS.contains(w)) { Some(w) => media::thumb(&a, &id, &f, w).await.unwrap_or(f), None if q.contains_key("peek") => media::peek(&a, &id, &f).await.unwrap_or(f), None => f };
    let o = send(f, r).await; Ok(if q.contains_key("download") { engine::attach(o, &if n.ends_with(&format!(".{e}")) { n } else { format!("{n}.{e}") }) } else { o }) }
/// 一样素材不在了：用到它的地方空出来
fn clear(v: &mut Value, id: &str) { match v { Value::String(s) if s == id => *s = String::new(), Value::Array(l) => { l.retain(|x| x != id); l.iter_mut().for_each(|x| clear(x, id)) } Value::Object(m) => m.values_mut().for_each(|x| clear(x, id)), _ => {} } }
/// 删除前先列出用到它的项目和镜头；确认后才清掉引用和文件
pub async fn del_asset(u: User, State(a): State<S>, P(id): P<String>, Query(q): Q) -> R {
    let (_, ext) = mine(&a, &u, &id)?; let list: Vec<(String, String)> = { let db = a.db(); let mut s = db.prepare("SELECT id,doc FROM projects WHERE owner=?")?; s.query_map([&u.id], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<Result<_, _>>()? }; let mut used = vec![];
    for (p, d) in list.iter().filter(|(_, d)| d.contains(&id)) { let d: Doc = serde_json::from_str(d)?; let easy = d.level == "entry"; let mut w = vec![]; for (i, s) in d.shots.iter().enumerate() { if s.still == id { w.push(format!("镜头 {:02} 的分镜图", i + 1)) } } for x in &d.actors { if x.photo == id { w.push(format!("{}的参考照片", x.name)) } for l in &x.looks { if l.asset == id && easy { w.push(format!("{}的图", d.name_of(&x.id))) } else if l.asset == id { let n: Vec<String> = d.shots.iter().enumerate().filter(|(_, s)| s.actors.contains(&x.id)).map(|(i, _)| format!("{:02}", i + 1)).collect(); w.push(format!("{}的“{}”造型（镜头 {}）", x.name, l.name, n.join("、"))) } } } for s in &d.scenes { if s.place.asset == id { w.push(if easy { "环境图".into() } else { format!("“{}”的场景图", s.title) }) } } for l in &d.lines { if l.audio == id { w.push(format!("台词“{}”的录音", l.text)) } } for c in &d.timeline { if c.asset == id { w.push(format!("时间轴上的“{}”", c.title)) } } if d.audio.music == id { w.push("配乐".into()) } if d.goods == id { w.push("产品图".into()) } for x in &d.audio.fx { if x.asset == id { w.push(format!("音效“{}”", x.text)) } } for s in &d.scenes { if s.place.more.iter().any(|m| m.asset == id) { w.push(format!("“{}”的局部图", s.title)) } } if w.is_empty() { w.push("历史画面".into()) } used.push(json!({"project_id": p, "title": d.title, "where": w})) }
    if !q.contains_key("confirm") { return Ok(Json(json!({"used": used, "deleted": false}))) }
    for u2 in &used { let r = a.edit(&u.id, st(u2, "project_id"), |d| { if let Ok(mut v) = serde_json::to_value(&*d) { clear(&mut v, &id); if let Ok(n) = Doc::from_value(v) { *d = n } } }); if let Err(e) = r && e.0 != axum::http::StatusCode::NOT_FOUND { return Err(e) } }
    { let db = a.db(); db.execute("DELETE FROM assets WHERE id=?", [&id])?; db.execute("UPDATE segments SET asset='' WHERE asset=?", [&id])?; db.execute("UPDATE segments SET candidate='' WHERE candidate=?", [&id])?; for x in [format!("\"{id}\","), format!(",\"{id}\""), format!("\"{id}\"")] { db.execute("UPDATE segments SET takes=REPLACE(takes,?,'') WHERE instr(takes,?)", [&x, &x])?; } } let _ = std::fs::remove_file(a.dir.join("assets").join(format!("{id}.{ext}"))); media::drop_thumbs(&a, &id); Ok(Json(json!({"used": used, "deleted": true})))
}
pub async fn voices(_: User, State(a): State<S>) -> R { let (m, v) = relay::voices(&a).await; Ok(Json(json!({"ready": !m.is_empty(), "voices": v.iter().map(|v| json!({"id": v, "name": v, "hint": relay::described(&m, v)})).collect::<Vec<_>>()}))) }
/// 这一句、这一版原句的录音
fn said(film: &str, d: &Doc, l: &Line) -> String { format!("line|{film}/{}|{}", l.id, speech::audio_key(d, l)) }
/// 用模型服务的配音模型读这一句。结果按“原句+语言+语速”绑定，改字后自动作废。again：上次说不准扣没扣积分，人核对过了还是要做
pub async fn speak(u: User, a: State<S>, l: P<String>, b: Json<Value>) -> R { extra::through(speak_all(u, a, l, b)).await }
async fn speak_all(u: User, State(a): State<S>, P(lid): P<String>, Json(b): Json<Value>) -> R {
    let id = a.project(&u, pid(&b))?.id; let (m, all) = relay::voices(&a).await; if m.is_empty() { return Err(err(422, "voice", "还没有选用配音模型。", json!({}))) }
    // 同一句同时只配一遍：连点两下、开着两个页面，都不会花两份钱。坐下以后再读这一句：整批配的时候，别处刚配好的就不再配
    let seat = extra::Once::new(&format!("line|{id}/{lid}")).ok_or_else(|| err(409, "busy", "这一句正在配音，请等它做完。", json!({})))?;
    let p = a.project(&u, &id)?; let l = p.doc.lines.iter().find(|l| l.id == lid).ok_or_else(gone)?; if l.text.trim().is_empty() { return Err(bad("这一句还没有文字。")) }
    let v = [Some(speech::voice_of(&p.doc, l).to_string()), b["voice_id"].as_str().map(String::from)].into_iter().flatten().find(|v| all.contains(v)).ok_or_else(|| err(422, "voice", "先给这个角色选一个音色。", json!({})))?;
    let (key, what, again, had) = (speech::audio_key(&p.doc, l), said(&id, &p.doc, l), b["again"] == true, l.audio.clone()); /* 整批配的时候，配好了的和自己录的都不动 */ if b["missing"] == true && !l.audio.is_empty() && (l.original_voice || l.audio_for == key) { return Ok(Json(p.view())) }
    if !again && let Some(e) = relay::doubt(&a, &what) { return Err(extra::unsure("这一句", &e)) } let n = relay::sound_price(&relay::model_of(&a, &m).await, extra::spoken_ms(&l.text)); if u.points < n { return Err(err(402, "points", format!("积分不够：需要 {n} 积分，还有 {} 积分。请先充值。", u.points), json!({}))) }
    let act = extra::acting(&p.doc, l); let how = format!("{}，{}，{}{}", plan::lang_name(&p.doc.lang_of(l)), l.tone, match l.speed.as_str() { "slow" => "慢速", "fast" => "稍快", _ => "自然语速" }, if act.is_empty() { String::new() } else { format!("。表演要求：{act}。只演出来，不要念出这些说明") });
    // 自带的音色照着样音念，每一句才是同一个声音；没填公网地址时只能靠描述。样音没做成就不往下做，也不扣积分
    let like = if relay::described(&m, &v).is_some() && relay::public(&a).is_some() { let f = extra::voice_file(&a, &u.id, &m, &v, again).await?;
        // 做样音可能要几分钟：这会儿影片移走了、这一句删了或者改了，就不往下做
        let q = a.project(&u, &id)?; if q.doc.lines.iter().find(|l| l.id == lid).ok_or_else(gone).map(|l| speech::audio_key(&q.doc, l))? != key { return Err(err(409, "changed", "准备音色的时候，这一句改过了。还没有配，也没有扣积分，请再点一次。", json!({}))) }
        Some(relay::lend(&a, &f).map_err(|e| err(422, "voice", e, json!({})))?) } else { None };
    // 没配成就退回。扣了积分马上记一条，这之后服务重启也接得上
    let aid = format!("ast_{}", token(10)); extra::pay(&a, &u, n, &format!("{} · 配音", p.doc.title), &extra::bill("voice", &aid))?;
    crate::admin::began(&a, crate::admin::Call { id: &aid, user: &u.id, project: &id, kind: "voice", model: &m, title: &l.text, points: n });
    let (path, q) = extra::say(&m, &v, l.text.trim(), &how, like.as_deref()); let name = format!("配音 {}", l.text.chars().take(16).collect::<String>());
    extra::order(&a, &aid, (path, &q), extra::Want { what, seat: format!("line|{id}/{lid}"), kind: "voice".into(), user: u.id.clone(), project: id.clone(), name, line: lid, key, had, ..Default::default() }, seat).await?; let mut v = a.project(&u, &id)?.view(); v["paid"] = json!(n); Ok(Json(v))
}

// ---------------------------------------------------------------- 导出
pub async fn export(u: User, State(a): State<S>, Json(b): Json<Value>) -> R {
    let p = a.project(&u, pid(&b))?; let d = &p.doc; let want = |k: &str| b[k] == true; if !["video", "srt", "stills", "prompts"].iter().any(|k| want(k)) { return Err(bad("至少选一项要导出的内容。")) }
    if want("video") { if d.timeline.is_empty() { return Err(err(422, "no_cut", "还没有粗剪。先生成片段，再自动粗剪。", json!({}))) } let miss: Vec<Value> = d.timeline.iter().filter(|c| c.asset.is_empty()).map(|c| json!({"clip_id": c.id, "job_id": c.job_id, "title": c.title, "shots": d.shots.iter().enumerate().filter(|(_, s)| s.start_ms < c.end_ms && s.end_ms > c.start_ms).map(|(i, _)| i + 1).collect::<Vec<_>>()})).collect(); if !miss.is_empty() { return Err(err(422, "missing", format!("还缺 {} 段画面，补齐后再导出。", miss.len()), json!({"missing": miss}))) } }
    let srt = want("srt") && !media::subs(d).is_empty(); if want("srt") && !srt && !["video", "stills", "prompts"].iter().any(|k| want(k)) { return Err(bad("这部片没有字幕可导。台词都是旁白的话，先到“台词”打开旁白。")) }
    let id = format!("exp_{}", token(8)); let spec = json!({"doc": d, "version": p.version, "video": want("video"), "srt": srt, "stills": want("stills"), "prompts": want("prompts"), "burn": want("burn"), "res": match st(&b, "res") { r @ ("480p" | "1080p") => r, _ => "720p" }});
    // 连点两下、开着两个页面：一样的那一份还在做，就不再做一份
    let spec = spec.to_string(); let db = a.db(); if let Some(x) = db.query_row("SELECT id FROM exports WHERE project=? AND user=? AND seq=? AND spec=? AND status IN ('queued','running')", params![p.id, u.id, p.seq, spec], |r| r.get::<_, String>(0)).optional()? { return Ok(Json(json!({"id": x, "same": true}))) }
    db.execute("INSERT INTO exports(id,project,user,seq,spec,status,created) VALUES(?,?,?,?,?,'queued',?)", params![id, p.id, u.id, p.seq, spec, now()])?; a.wake.notify_one(); Ok(Json(json!({"id": id, "note": if want("srt") && !srt { "这部片没有字幕，这次没有做字幕文件。" } else { "" }})))
}
/// 成片里用得上的几样：剪辑、声音、台词、画幅。导出以后这些又改过，那份成片就是旧的了
fn inside(d: &Doc) -> Value { json!([d.timeline, d.audio, d.lines, d.aspect, d.language.narrator]) }
pub async fn exports(u: User, State(a): State<S>, P(id): P<String>) -> R {
    let cur = inside(&a.project(&u, &id)?.doc); let old = |s: &Value| s["video"] == true && Doc::from_value(s["doc"].clone()).is_ok_and(|d| inside(&d) != cur); let db = a.db(); let mut q = db.prepare("SELECT id,seq,spec,status,error,files,created,(SELECT token FROM shares WHERE export=exports.id) FROM exports WHERE project=? AND user=? ORDER BY created DESC LIMIT 40")?;
    let v: Vec<Value> = q.query_map([&id, &u.id], |r| { let s: Value = serde_json::from_str(&r.get::<_, String>(2)?).unwrap_or_default(); Ok(json!({"id": r.get::<_, String>(0)?, "seq": r.get::<_, i64>(1)?, "version": s["version"], "res": s["res"], "burn": s["burn"], "video": s["video"], "stale": old(&s), "aspect": s["doc"]["aspect"], "status": r.get::<_, String>(3)?, "share": r.get::<_, Option<String>>(7)?.map(|t| format!("/s/{t}")), "error": r.get::<_, String>(4)?, "files": serde_json::from_str::<Value>(&r.get::<_, String>(5)?).unwrap_or_default(), "at": r.get::<_, i64>(6)?})) })?.collect::<Result<_, _>>()?; Ok(Json(json!(v)))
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
pub async fn terms(Desk(_): Desk<{ crate::staff::LEXICON }>, State(a): State<S>) -> R { let db = a.db(); let mut q = db.prepare("SELECT id,draft FROM terms WHERE draft IS NOT NULL")?; let d: HashMap<String, Value> = q.query_map([], |r| Ok((r.get::<_, String>(0)?, serde_json::from_str(&r.get::<_, String>(1)?).unwrap_or_default())))?.collect::<Result<_, _>>()?; let all = lexicon::all();
    // 分类已经去掉的那几组，留着的草稿也不列：改不了，也发不出去
    let d: HashMap<String, Value> = d.into_iter().filter(|(_, t)| all.iter().any(|x| t["group"] == x.group.as_str() && t["cat"] == x.cat.as_str())).collect(); Ok(Json(json!({"terms": all, "drafts": d}))) }
/// 保存草稿；发布前不影响任何人
pub async fn draft(Desk(_): Desk<{ crate::staff::LEXICON }>, State(a): State<S>, Json(b): Json<Value>) -> R {
    let mut t: lexicon::Term = serde_json::from_value(b).map_err(|_| bad("词条内容不完整。"))?; let all = lexicon::all();
    if t.name.trim().is_empty() || t.text.trim().is_empty() { return Err(bad("名称和写入镜头的描述都要填。")) } if t.name.chars().count() > 20 || t.text.chars().count() > 200 { return Err(bad("名称最多 20 字，描述最多 200 字。")) }
    let Some(cat) = all.iter().find(|x| x.group == t.group && x.cat == t.cat) else { return Err(bad("请选择分类。")) }; t.cat_name = cat.cat_name.clone();
    if let Some(x) = all.iter().find(|x| x.id != t.id && (x.name == t.name || x.aliases.contains(&t.name) || t.aliases.iter().any(|a| *a == x.name || x.aliases.contains(a)))) { return Err(bad(format!("“{}”已有同名或同别名的词条，可以把新叫法加进它的别名。", x.name))) }
    match all.iter().find(|x| x.id == t.id) { Some(o) => { t.v = o.v; t.custom = o.custom } None => { // 只有草稿、还没发布过的：接着改那一条，别每存一次多一条
        let mine = !t.id.is_empty() && a.db().query_row("SELECT 1 FROM terms WHERE id=? AND published IS NULL", [&t.id], |_| Ok(())).optional()?.is_some(); if !mine { t.id = format!("{}.{}.u{}", t.group, t.cat, token(3)) } t.v = 0; t.custom = true } }
    a.db().execute("INSERT INTO terms(id,draft) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET draft=excluded.draft", params![t.id, serde_json::to_string(&t)?])?; Ok(Json(serde_json::to_value(t)?))
}
/// 不要这份草稿了：发布过的回到现在用的样子，没发布过的整条删掉
pub async fn undraft(Desk(_): Desk<{ crate::staff::LEXICON }>, State(a): State<S>, P(id): P<String>) -> R {
    let db = a.db(); let n = db.execute("DELETE FROM terms WHERE id=? AND published IS NULL", [&id])? + db.execute("UPDATE terms SET draft=NULL WHERE id=? AND draft IS NOT NULL", [&id])?; if n == 0 { return Err(gone()) } Ok(Json(json!({"ok": true})))
}
/// 发布：编号不变、版本加一。旧项目保存的是选词当时的描述，不会被改写
pub async fn publish(Desk(_): Desk<{ crate::staff::LEXICON }>, State(a): State<S>, P(id): P<String>) -> R {
    let db = a.db(); let d: String = db.query_row("SELECT draft FROM terms WHERE id=? AND draft IS NOT NULL", [&id], |r| r.get(0)).optional()?.ok_or_else(gone)?; let mut t: lexicon::Term = serde_json::from_str(&d)?; t.v += 1; if t.status != "off" { t.status = "on".into() }
    db.execute("UPDATE terms SET published=?,draft=NULL WHERE id=?", params![serde_json::to_string(&t)?, id])?; lexicon::OVERRIDES.write().unwrap().insert(id, t.clone()); Ok(Json(serde_json::to_value(t)?))
}
pub async fn jobs_view(u: User, State(a): State<S>) -> R { let ids: Vec<String> = { let db = a.db(); let mut q = db.prepare("SELECT DISTINCT j.id FROM jobs j JOIN segments s ON s.job=j.id WHERE j.user=? AND s.status IN ('queued','submitting','running','unknown')")?; q.query_map([&u.id], |r| r.get(0))?.collect::<Result<_, _>>()? }; Ok(Json(json!(ids.iter().map(|i| jobs::view(&a, &u.id, i)).collect::<R<Vec<_>>>()?))) }

#[cfg(test)]
mod tests {
    use super::*;
    use crate::app::tests::{app, relay};
    use crate::app::{create_user, user_of};
    use axum::http::StatusCode;
    fn boss(a: &S) -> User { let id = create_user(a, "老板", "12345678", true, true).unwrap(); a.db().execute("UPDATE users SET points=100 WHERE id=?", [&id]).unwrap(); user_of(a, &id).unwrap() }
    fn doc(a: &S, u: &User, id: &str) -> Doc { a.project(u, id).unwrap().doc }
    /// 像页面那样存一次
    async fn put(a: &S, u: &User, id: &str, f: Value) -> Value { let seq = a.project(u, id).unwrap().seq; patch(u.clone(), State(a.clone()), P(id.into()), Json(json!({"base": seq, "patch": f}))).await.map_err(|e| format!("{:?}", e.1)).unwrap().0 }
    async fn arrange(a: &S, u: &User, id: &str) -> Value { plans(u.clone(), State(a.clone()), Json(json!({"project_id": id, "ai": false}))).await.map_err(|e| format!("{:?}", e.1)).unwrap().0 }
    /// 从一句话开始，定好画风，排好分镜
    async fn film(a: &S, u: &User, text: &str) -> String {
        let v = story::start(u.clone(), State(a.clone()), Json(json!({"text": text}))).await.map_err(|e| format!("{:?}", e.1)).unwrap().0; let id = st(&v, "id").to_string();
        put(a, u, &id, json!({"medium": "live", "style_id": "hollywood"})).await; arrange(a, u, &id).await; id
    }
    fn issues(d: &Doc, kind: &str) -> Vec<String> { plan::check(d).into_iter().filter(|i| i.kind == kind).map(|i| i.title).collect() }
    /// 贴一段文字，条目全部采纳（要选的选第一个）
    async fn paste(a: &S, u: &User, id: &str, text: &str) { let r = parse(u.clone(), State(a.clone()), Json(json!({"project_id": id, "text": text}))).await.map_err(|e| format!("{:?}", e.1)).unwrap().0; let items: Vec<Value> = r["doc"]["parse"].as_array().unwrap().iter().map(|p| { let mut o = json!({"item_id": p["id"], "status": "confirmed"}); if !p["question"].as_str().unwrap_or("").is_empty() { o["value"] = p["options"][0].clone() } o }).collect(); let _ = decide(u.clone(), State(a.clone()), P(id.into()), Json(json!({"items": items}))).await.map_err(|e| format!("{:?}", e.1)).unwrap(); }
    /// 每句台词都在写着它的那一镜里
    fn seated(d: &Doc) { assert!(!d.lines.is_empty()); for l in &d.lines { let s = d.shots.iter().find(|s| s.action.contains(l.text.trim())).unwrap_or_else(|| panic!("没有哪一镜写着“{}”：{}", l.text, acts(d))); assert!(s.start_ms <= l.start_ms && l.end_ms <= s.end_ms, "“{}”在 {}–{}，写着它的那一镜是 {}–{}", l.text, l.start_ms, l.end_ms, s.start_ms, s.end_ms) } }
    /// 排分镜前分两次贴：两段的台词都落在自己那一镜，前一段的不会留在开头叠成一堆
    #[tokio::test]
    async fn two_pastes_before_the_first_storyboard() {
        let (a, dir) = app(); let u = boss(&a); let v = story::start(u.clone(), State(a.clone()), Json(json!({"text": "60秒短片，老周和女孩在修理店里的故事"}))).await.map_err(|e| format!("{:?}", e.1)).unwrap().0; let id = st(&v, "id").to_string(); put(&a, &u, &id, json!({"medium": "live", "style_id": "hollywood"})).await;
        paste(&a, &u, &id, "老周在店里修相机，一个女孩抱着旧相机跑进来。女孩问：“还能修好吗？”老周说：“放着吧，明天来取。”").await; paste(&a, &u, &id, "第二天女孩来取相机。老周说：“修好了，里面还有一卷没洗的胶卷。”女孩说：“那是我外婆拍的。”").await;
        arrange(&a, &u, &id).await; let d = doc(&a, &u, &id); assert_eq!(d.lines.len(), 4, "{:?}", d.lines.iter().map(|l| &l.text).collect::<Vec<_>>()); seated(&d); assert!(issues(&d, "line").iter().all(|t| !t.contains("重叠")), "{:?}", issues(&d, "line")); let _ = std::fs::remove_dir_all(dir);
    }
    /// 排好以后才贴进来的对白：重排分镜后跟着写着它的那一镜走
    #[tokio::test]
    async fn lines_pasted_after_planning_follow_the_new_storyboard() {
        let (a, dir) = app(); let u = boss(&a); let id = film(&a, &u, "林晚推开门，看见父亲坐在黑暗里。林晚把灯打开，桌上摆着一桌凉了的菜。父亲的手机亮着，屏幕上是没拨出去的号码。").await;
        paste(&a, &u, &id, "她在父亲对面坐下。她问：“你怎么不开灯？”父亲说：“省电。”").await; assert_eq!(doc(&a, &u, &id).lines.len(), 2); arrange(&a, &u, &id).await; seated(&doc(&a, &u, &id));
        // 亲手挪到别处的，再排也不动
        let mut l = doc(&a, &u, &id).lines; let s = doc(&a, &u, &id).shots[0].clone(); l[1].start_ms = s.start_ms; l[1].end_ms = s.start_ms + 1000; put(&a, &u, &id, json!({"lines": l})).await; arrange(&a, &u, &id).await; let d = doc(&a, &u, &id); assert_eq!((d.lines[1].start_ms, d.lines[1].end_ms), (s.start_ms, s.start_ms + 1000)); let _ = std::fs::remove_dir_all(dir);
    }
    /// 稿子和台词对不上的提醒
    fn differs(d: &Doc) -> Vec<String> { issues(d, "script").into_iter().filter(|t| t.contains("内容不一样")).collect() }
    fn acts(d: &Doc) -> String { d.shots.iter().map(|s| s.action.as_str()).collect::<Vec<_>>().join("｜") }
    const SHOP: &str = "老周在修相机，一个女孩抱着旧相机跑进店里。女孩问：“还能修好吗？”老周头也不抬，说：“放着吧，明天来取。”女孩把相机轻轻放在柜台上。30秒";

    /// 还没发布的新词条：存几次都是同一条；不要了整条删掉。发布过的，不要草稿只是回到现在用的样子
    #[tokio::test] async fn an_unpublished_term_stays_one_draft() {
        let (a, dir) = app(); let u = boss(&a); let me = || Admin(u.clone()); let count = || a.db().query_row("SELECT count(*) FROM terms", [], |r| r.get::<_, i64>(0)).unwrap();
        let save = async |id: &str, text: &str| draft(Desk(me().0), State(a.clone()), Json(json!({"id": id, "group": "env", "cat": "weather", "name": "测试沙尘", "text": text}))).await.map_err(|e| format!("{:?}", e.1)).unwrap().0["id"].as_str().unwrap().to_string();
        let id = save("", "黄沙漫天").await; assert_eq!((save(&id, "黄沙漫天，看不清路").await, count()), (id.clone(), 1)); let _ = undraft(Desk(me().0), State(a.clone()), P(id.clone())).await.unwrap(); assert_eq!(count(), 0); assert!(undraft(Desk(me().0), State(a.clone()), P(id)).await.is_err());
        let id = save("", "黄沙漫天").await; let _ = publish(Desk(me().0), State(a.clone()), P(id.clone())).await.unwrap(); save(&id, "改坏了").await; let _ = undraft(Desk(me().0), State(a.clone()), P(id.clone())).await.unwrap(); assert_eq!(count(), 1); let v = terms(Desk(me().0), State(a.clone())).await.unwrap().0; assert!(v["drafts"].as_object().unwrap().is_empty() && v["terms"].as_array().unwrap().iter().any(|t| t["id"] == id.as_str() && t["text"] == "黄沙漫天"));
        // 整组已经去掉的，留着的草稿不列
        a.db().execute("INSERT INTO terms(id,draft) VALUES('tail.pace.x',?)", [json!({"id": "tail.pace.x", "group": "tail", "cat": "pace", "name": "正常速度", "text": "x"}).to_string()]).unwrap(); assert!(terms(Desk(me().0), State(a.clone())).await.unwrap().0["drafts"].as_object().unwrap().is_empty());
        lexicon::OVERRIDES.write().unwrap().remove(&id); let _ = std::fs::remove_dir_all(dir);
    }
    /// 新手版挑了哪一次当成片，存得下、读得回；报价不受它影响
    /// 三张卡来回点：每一版只留一张白纸。新手版只点过几样的也算，再进去恢复成没选；写了故事、放了图、改过名的另开一部
    #[tokio::test] async fn a_blank_film_is_used_again() {
        let (a, dir) = app(); let u = boss(&a); let made = async |level: &str, again: &str| { let v = create(u.clone(), State(a.clone()), Json(json!({"level": level, "again": again}))).await.map_err(|e| format!("{:?}", e.1)).unwrap().0; (st(&v, "id").to_string(), v) };
        // 刚建的只有建它的那个标签页接着用；别的标签页、别的设备点进来，是另一部。放了一阵子没动的，谁都能接着用
        let (e, p, m) = (made("entry", "").await.0, made("plus", "").await.0, made("master", "").await.0); assert_eq!([made("plus", &p).await.0, made("entry", &e).await.0, made("master", &m).await.0], [p.clone(), e.clone(), m]); assert_ne!(made("entry", "").await.0, e); assert_ne!(made("entry", &p).await.0, e); a.db().execute("DELETE FROM projects WHERE title='未命名影片' AND id NOT IN (?,?)", [&e, &p]).unwrap();
        let new = async |level: &str| { a.db().execute("UPDATE projects SET updated=updated-?", [IDLE + 1000]).unwrap(); made(level, "").await }; assert_eq!([new("plus").await.0, new("entry").await.0], [p.clone(), e.clone()]); { let x = made("entry", "").await.0; assert_ne!(x, e, "刚交出去的，别处不会再拿到"); a.db().execute("DELETE FROM projects WHERE id=?", [&x]).unwrap(); }
        let picks = json!({"video_type": "commerce", "aspect": "9:16", "style_id": "cel", "duration_ms": 45000, "words": ["sell.1"], "talk": {"on": true, "text": ""}}); put(&a, &u, &e, picks.clone()).await; let (id, v) = made("entry", &e).await; let d = &v["doc"]; assert_eq!((id.as_str(), &d["video_type"], &d["style_id"], &d["duration_ms"], &d["shots"][0]["end_ms"]), (e.as_str(), &json!(""), &json!(""), &json!(10_000), &json!(10_000))); assert!(d.get("words").is_none() && d.get("talk").is_none(), "{d}");
        // 点过几样的，只有自己那个标签页接着用；别处点进来，放了多久都不拿走、不清掉
        put(&a, &u, &e, picks).await; let other = new("entry").await.0; assert!(other != e && doc(&a, &u, &e).video_type == "commerce"); a.db().execute("DELETE FROM projects WHERE id=?", [&other]).unwrap();
        put(&a, &u, &e, json!({"ask": "海边日出"})).await; let two = new("entry").await.0; assert_ne!(two, e); put(&a, &u, &two, json!({"video_type": "film"})).await; let mut sc = serde_json::to_value(doc(&a, &u, &two)).unwrap()["scenes"].clone(); sc[0]["place"]["asset"] = json!("lib:scene-dock"); put(&a, &u, &two, json!({"scenes": sc})).await; let three = new("entry").await.0; assert!(![&e, &two].contains(&&three)); put(&a, &u, &p, json!({"video_type": "film"})).await; assert_ne!(new("plus").await.0, p); let _ = std::fs::remove_dir_all(dir);
    }
    /// 下载的名字：页面给了就用页面给的（片子改过名），没给用素材自己的；后缀不重复
    #[tokio::test] async fn a_download_is_named_after_the_film() {
        let (a, dir) = app(); let u = boss(&a); let _ = std::fs::create_dir_all(dir.join("assets")); std::fs::write(dir.join("assets/ast_v1.mp4"), "x").unwrap(); media::add_asset(&a, &u.id, "prj_x", "clip", "旧名字.mp4", "mp4", 1, &json!({}), "ast_v1").unwrap();
        let name = async |q: &[(&str, &str)]| { let r = asset(u.clone(), State(a.clone()), P("ast_v1".into()), Query(q.iter().map(|x| (x.0.to_string(), x.1.to_string())).collect()), axum::http::Request::builder().body(axum::body::Body::empty()).unwrap()).await.map_err(|e| format!("{:?}", e.1)).unwrap(); r.headers().get("content-disposition").map(|h| h.to_str().unwrap().to_string()).unwrap_or_default() };
        let enc = |t: &str| t.bytes().map(|b| if b.is_ascii_alphanumeric() || b".-_".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect::<String>();
        assert!(name(&[("download", ""), ("as", "红伞")]).await.ends_with(&enc("红伞.mp4"))); assert!(name(&[("download", "")]).await.ends_with(&enc("旧名字.mp4"))); assert!(name(&[("download", ""), ("as", " ")]).await.ends_with(&enc("旧名字.mp4"))); assert_eq!(name(&[("as", "红伞")]).await, ""); let _ = std::fs::remove_dir_all(dir);
    }
    #[tokio::test] async fn the_chosen_take_is_remembered() {
        let (a, dir) = app(); let u = boss(&a); let mut d = Doc::blank(); story::graded(&mut d, "entry", "海边日出").unwrap(); let id = crate::app::new_project(&a.db(), &u.id, &d).unwrap().id; let was = plan::fingerprint(&doc(&a, &u, &id)); assert!(serde_json::to_value(doc(&a, &u, &id)).unwrap().get("film").is_none());
        put(&a, &u, &id, json!({"film": {"job": "job_1", "last": "job_3"}})).await; let d = doc(&a, &u, &id); assert_eq!((&d.film.job[..], &d.film.last[..], plan::fingerprint(&d)), ("job_1", "job_3", was));
        // 首页的列表和打开时看到的一样：以前放首帧图的老片子，封面也在
        a.db().execute("UPDATE projects SET doc=json_set(doc,'$.frames',json('{\"first\":\"lib:a\",\"last\":\"\"}')) WHERE id=?", [&id]).unwrap(); assert_eq!(projects(u.clone(), State(a.clone()), Query(HashMap::new())).await.unwrap().0[0]["cover"], "lib:a"); let _ = std::fs::remove_dir_all(dir);
    }
    /// 进阶版另存成 3 分钟长片：超过它能拍的长度，新的这份直接是大师版；没超过的还是进阶版；原片不动
    /// 新手版另存一份：带过来的视频认得出、能当成片，再拍了新的也能挑回来；首页卡片放的就是成片那一段；改了片长的不带
    #[tokio::test] async fn a_copied_entry_film_keeps_its_video() {
        let (a, dir) = app(); let u = boss(&a); let mut d = Doc::blank(); story::graded(&mut d, "entry", "海边日出").unwrap(); let id = crate::app::new_project(&a.db(), &u.id, &d).unwrap().id; let clip = |x: &str| json!([{"id": "job_1-0", "title": "海边日出", "start_ms": 0, "end_ms": 5000, "in_ms": 0, "out_ms": 5000, "asset": x, "job_id": "job_1", "transition": "cut"}]);
        for x in ["ast_old", "ast_new"] { media::add_asset(&a, &u.id, &id, "clip", x, "mp4", 3, &json!({"ms": 5000, "w": 1280, "h": 720}), x).unwrap() } put(&a, &u, &id, json!({"timeline": clip("ast_old"), "film": {"job": "job_1", "last": "job_1"}})).await; assert_eq!(doc(&a, &u, &id).cover(), "ast_old");
        let copy = async |b: Value| -> String { fork(u.clone(), State(a.clone()), P(id.clone()), Json(b)).await.map_err(|e| format!("{:?}", e.1)).unwrap().0["id"].as_str().unwrap().into() }; let card = async |id: &str| projects(u.clone(), State(a.clone()), Query([("only".to_string(), id.to_string())].into())).await.unwrap().0[0]["clip"].clone();
        let n = copy(json!({})).await; let c = doc(&a, &u, &n); assert_eq!((c.film.job.as_str(), c.film.last.as_str(), c.film.came.as_str(), c.timeline[0].asset.as_str()), ("", "", "ast_old", "ast_old")); assert_eq!(card(&n).await, "ast_old");
        // 这一份里又拍好了一次：成片换成新的，带过来的还记着；挑回来，卡片也跟着
        { let db = a.db(); db.execute("INSERT INTO jobs VALUES('job_n',?1,?2,'q','r','video','m',NULL,NULL,'{}',1,?3)", params![n, u.id, now()]).unwrap(); db.execute("INSERT INTO segments(id,job,idx,title,start_ms,end_ms,payload,points,status,asset,updated) VALUES('seg_n','job_n',0,'',0,5000,'{}',5,'done','ast_new',1)", []).unwrap(); }
        assert_eq!(card(&n).await, "ast_new"); let cut = async |b: Value| jobs::rough_cut(u.clone(), State(a.clone()), P(n.clone()), Json(b)).await.map_err(|e| format!("{:?}", e.1)); let _ = cut(json!({"job_id": "job_n"})).await.unwrap(); let c = doc(&a, &u, &n); assert_eq!((c.film.job.as_str(), c.film.last.as_str(), c.film.came.as_str(), c.timeline[0].asset.as_str()), ("job_n", "job_n", "ast_old", "ast_new"));
        let _ = cut(json!({"came": true})).await.unwrap(); let c = doc(&a, &u, &n); assert_eq!((c.film.job.as_str(), c.film.last.as_str(), c.timeline[0].asset.as_str(), c.timeline[0].out_ms, c.timeline[0].fill), ("", "job_n", "ast_old", 5000, false)); assert_eq!(card(&n).await, "ast_old");
        // 以前的版本另存的没有记下是哪一段：排进新拍的那一次时认出来，照样能挑回来
        let old = copy(json!({})).await; a.edit(&u.id, &old, |d| d.film = Film::default()).unwrap(); a.db().execute("INSERT INTO jobs VALUES('job_o',?1,?2,'q3','r3','video','m',NULL,NULL,'{}',1,?3)", params![old, u.id, now()]).unwrap(); a.db().execute("INSERT INTO segments(id,job,idx,title,start_ms,end_ms,payload,points,status,asset,updated) VALUES('seg_o','job_o',0,'',0,5000,'{}',5,'done','ast_new',1)", []).unwrap();
        let _ = jobs::rough_cut(u.clone(), State(a.clone()), P(old.clone()), Json(json!({"job_id": "job_o"}))).await.map_err(|e| format!("{:?}", e.1)).unwrap(); let c = doc(&a, &u, &old); assert_eq!((c.film.job.as_str(), c.film.came.as_str(), c.timeline[0].asset.as_str()), ("job_o", "ast_old", "ast_new"));
        // 拍好了还没进过成片页就另存的：带的是刚拍好的那一次
        a.db().execute("INSERT INTO jobs VALUES('job_m',?1,?2,'q2','r2','video','m',NULL,NULL,'{}',1,?3)", params![id, u.id, now()]).unwrap(); a.db().execute("INSERT INTO segments(id,job,idx,title,start_ms,end_ms,payload,points,status,asset,updated) VALUES('seg_m','job_m',0,'',0,5000,'{}',5,'done','ast_new',1)", []).unwrap(); let c = doc(&a, &u, &copy(json!({})).await); assert_eq!((c.film.came.as_str(), c.timeline.len(), c.timeline[0].asset.as_str(), c.timeline[0].out_ms), ("ast_new", 1, "ast_new", 5000));
        let t = copy(json!({"aspect": "9:16"})).await; assert!(doc(&a, &u, &t).timeline[0].fill); let s = copy(json!({"duration_ms": 15_000})).await; let s = doc(&a, &u, &s); assert!(s.film.came.is_empty() && s.timeline.is_empty() && serde_json::to_value(&s).unwrap().get("film").is_none()); let _ = std::fs::remove_dir_all(dir);
    }
    #[tokio::test] async fn a_long_copy_of_a_plus_film_is_a_master_one() {
        let (a, dir) = app(); let u = boss(&a); let id = film(&a, &u, "老周在修理店里修一台旧相机。60秒").await; a.edit(&u.id, &id, |d| d.level = "plus".into()).unwrap(); let copy = async |ms: i64| fork(u.clone(), State(a.clone()), P(id.clone()), Json(json!({"title": "长", "duration_ms": ms}))).await.map_err(|e| format!("{:?}", e.1)).unwrap().0;
        let v = copy(180_000).await; let d = doc(&a, &u, st(&v, "id")); assert_eq!((&d.level[..], d.duration_ms), ("", 180_000)); assert!(plan::check(&d).iter().all(|i| !["level-long", "level-type"].contains(&&i.id[..]))); let v = copy(90_000).await; assert_eq!(doc(&a, &u, st(&v, "id")).level, "plus"); assert_eq!(doc(&a, &u, &id).level, "plus"); let _ = std::fs::remove_dir_all(dir);
    }
    /// 有锁定的、亲手改过的镜头，另存成长片再排一次：镜头合计还是等于片长
    #[tokio::test] async fn a_long_copy_with_my_own_shots_adds_up() {
        let (a, dir) = app(); let u = boss(&a); let id = film(&a, &u, "林川冒雨跑去码头送妹妹。他在桥上摔了一跤，相机掉进水里。他赶到时船已经开了，身后有人喊他一声哥。30秒").await;
        // 开场那一场只有一件事、那一镜又锁着：长片里这一场要十几秒，剩下的得补上
        a.edit(&u.id, &id, |d| { let f = d.form.entry("film".into()).or_default(); for (k, v) in [("goal", "在妹妹离开前把相机还给她"), ("obstacle", "暴雨堵车，他只能下车跑"), ("low", "他看着船开走，以为自己又失约了"), ("turn", "身后有人喊“哥”"), ("moment", "他先愣住，回头才笑出声来"), ("ending", "兄妹在檐下拍完一张合影")] { f.insert(k.into(), v.into()); } }).unwrap(); arrange(&a, &u, &id).await;
        for (lock, edit) in [(vec![0], vec![]), (vec![0], vec![3, 4]), (vec![1], vec![]), (vec![], vec![0, 2]), (vec![1], vec![0, 3]), (vec![0, 2], vec![1])] {
            a.edit(&u.id, &id, |d| for (i, s) in d.shots.iter_mut().enumerate() { s.locked = lock.contains(&i); s.edited = edit.contains(&i) }).unwrap(); let v = fork(u.clone(), State(a.clone()), P(id.clone()), Json(json!({"title": "长", "duration_ms": 180_000}))).await.map_err(|e| format!("{:?}", e.1)).unwrap().0; let long = st(&v, "id").to_string();
            let sum = |d: &Doc| (d.shots.iter().map(|s| s.end_ms - s.start_ms).sum::<i64>(), d.scenes.iter().map(|s| s.end_ms - s.start_ms).sum::<i64>(), d.shots.last().unwrap().end_ms); assert_eq!(sum(&doc(&a, &u, &long)), (180_000, 180_000, 180_000), "刚另存 {lock:?} {edit:?}"); arrange(&a, &u, &long).await; assert_eq!(sum(&doc(&a, &u, &long)), (180_000, 180_000, 180_000), "再排一次 {lock:?} {edit:?}");
        }
        let _ = std::fs::remove_dir_all(dir);
    }
    /// 升档之前的样子自动存一版，恢复得回去；没换档的改动不存
    #[tokio::test] async fn raising_the_level_keeps_the_old_film() {
        let (a, dir) = app(); let u = boss(&a); let mut d = Doc::blank(); story::graded(&mut d, "entry", "海边日出").unwrap(); let id = crate::app::new_project(&a.db(), &u.id, &d).unwrap().id; let list = async || versions(u.clone(), State(a.clone()), P(id.clone())).await.unwrap().0;
        put(&a, &u, &id, json!({"ask": "海边日出，海鸥飞过"})).await; assert_eq!(list().await, json!([])); let v = put(&a, &u, &id, json!({"level": "plus"})).await; assert_eq!((v["version"].as_i64(), list().await[0]["note"].as_str().unwrap()), (Some(2), "升到进阶版之前")); assert_eq!(doc(&a, &u, &id).level, "plus");
        put(&a, &u, &id, json!({"level": "master"})).await; let l = list().await; assert_eq!((l.as_array().unwrap().len(), l[0]["note"].as_str().unwrap()), (2, "升到大师版之前")); let _ = restore(u.clone(), State(a.clone()), P((id.clone(), 1))).await.map_err(|e| format!("{:?}", e.1)).unwrap(); let d = doc(&a, &u, &id); assert_eq!((&d.level[..], &d.ask[..]), ("entry", "海边日出，海鸥飞过")); let _ = std::fs::remove_dir_all(dir);
    }
    /// 说了天气、时间，没说在哪里：也写进那一场，不用先有地点
    #[tokio::test] async fn weather_is_kept_without_a_place() {
        let (a, dir) = app(); let u = boss(&a); let id = film(&a, &u, "傍晚下着大雨，小林在等一个人。30秒").await; let d = doc(&a, &u, &id); let env: Vec<&str> = d.scenes[0].env.iter().map(|e| &e.id[..e.id.rfind('.').unwrap()]).collect(); assert!(env.contains(&"env.weather") && env.contains(&"env.time"), "{env:?} {:?}", d.facts.iter().map(|f| format!("{}={}", f.label, f.value)).collect::<Vec<_>>()); assert!(d.scenes[0].place.name.is_empty());
        // 日常的说法也对得上词库里的那一项；下着雪的中午不写“光线直射”
        for (t, want) in [("中午下着雪，小林在等一个人。30秒", vec!["飘雪", "正午"]), ("有雾的早上，小林在等一个人。30秒", vec!["薄雾", "清晨"]), ("黄昏刮着风，小林在等一个人。30秒", vec!["大风", "傍晚"]), ("晚上下雨，小林在等一个人。30秒", vec!["小雨", "夜晚"])] { let id = film(&a, &u, t).await; let d = doc(&a, &u, &id); let env = &d.scenes[0].env; assert_eq!(env.iter().map(|e| e.name.as_str()).collect::<Vec<_>>(), want, "{t}"); let full = plan::prompts(&d).1; assert!(full.contains("场景") && !full.contains("光线直射"), "{t}　{full}") } let _ = std::fs::remove_dir_all(dir);
    }
    /// 台词改了、删了，镜头里写着的那句跟着变；重排以后不会又冒出来；故事原文一个字不动
    #[tokio::test] async fn a_line_and_its_words_in_the_shots_stay_together() {
        let (a, dir) = app(); let u = boss(&a); let id = film(&a, &u, SHOP).await; let told = |d: &Doc| plan::answer(d, "moment"); let d = doc(&a, &u, &id); let story = told(&d); assert!(story.contains("还能修好吗") && d.lines.len() == 2, "{story}　{:?}", d.lines);
        let line = |d: &Doc, i: usize, t: &str| { let mut l = d.lines.clone(); l[i].text = t.into(); json!({"lines": l}) };
        // 改一句：服务端把整份带回来，镜头里是新的话
        let v = put(&a, &u, &id, line(&d, 0, "这个还修得好吗？")).await; assert_eq!(v["merged"], false); assert!(v["doc"]["shots"].is_array()); let d = doc(&a, &u, &id); assert!(acts(&d).contains("“这个还修得好吗？”") && !acts(&d).contains("还能修好吗"), "{}", acts(&d)); assert_eq!(told(&d), story); assert!(issues(&d, "say").is_empty());
        // 边打字边存：先清空、再重新写，也对得上
        put(&a, &u, &id, line(&d, 0, "")).await; let e = doc(&a, &u, &id); assert!(!plan::prompts(&e).1.contains("修好") && !plan::prompts(&e).1.contains("修得好"), "{}", plan::prompts(&e).1); put(&a, &u, &id, line(&d, 0, "它")).await; put(&a, &u, &id, line(&d, 0, "它还能响吗？")).await; let d = doc(&a, &u, &id); assert!(acts(&d).contains("“它还能响吗？”"), "{}", acts(&d));
        // 只改了时间的，不用把整份带回来
        let mut l = d.lines.clone(); l[0].end_ms += 100; assert!(put(&a, &u, &id, json!({"lines": l})).await["doc"].is_null());
        // 重排：还是新的话，发给模型的只说一遍
        arrange(&a, &u, &id).await; let d = doc(&a, &u, &id); assert!(acts(&d).contains("“它还能响吗？”") && !acts(&d).contains("还能修好吗"), "{}", acts(&d)); assert_eq!(d.lines.len(), 2); let full = plan::prompts(&d).1; assert_eq!(full.matches("它还能响吗").count(), 1, "{full}"); assert!(!full.contains("还能修好吗")); assert!(!plan::brief(&d).contains("还能修好吗"), "{}", plan::brief(&d));
        // 直接在镜头里改这句话，台词跟着变
        let mut sh = d.shots.clone(); let k = sh.iter().position(|s| s.action.contains("它还能响吗")).unwrap(); sh[k].action = sh[k].action.replace("它还能响吗？", "它坏了多久？"); sh[k].edited = true; put(&a, &u, &id, json!({"shots": sh})).await; let d = doc(&a, &u, &id); assert_eq!(d.lines[0].text, "它坏了多久？"); assert!(issues(&d, "say").is_empty());
        // 删一句：连“老周说”一起拿掉，重排不会又写上，也不再问
        put(&a, &u, &id, json!({"lines": [d.lines[0]]})).await; let d = doc(&a, &u, &id); assert!(!acts(&d).contains("明天来取") && acts(&d).contains("老周头也不抬"), "{}", acts(&d)); assert_eq!(d.mute, ["放着吧，明天来取。"]); arrange(&a, &u, &id).await; let d = doc(&a, &u, &id); assert!(!acts(&d).contains("明天来取") && acts(&d).contains("头也不抬"), "{}", acts(&d)); assert_eq!(told(&d), story); assert!(issues(&d, "say").is_empty() && !plan::prompts(&d).1.contains("明天来取") && !plan::brief(&d).contains("明天来取"));
        // 又把这句加回台词表：不再压着，重排以后写回镜头
        let mut l = d.lines.clone(); l.push(Line { id: "D09".into(), actor_id: l[0].actor_id.clone(), text: "放着吧，明天来取。".into(), start_ms: 20_000, end_ms: 22_000, ..Default::default() }); put(&a, &u, &id, json!({"lines": l})).await; let d = doc(&a, &u, &id); assert!(d.mute.is_empty()); arrange(&a, &u, &id).await; assert!(acts(&doc(&a, &u, &id)).contains("明天来取")); let _ = std::fs::remove_dir_all(dir);
    }
    /// 请文本模型重排：发出去的是改过的话，删掉的那句一个字也不提；写回来的分镜，台词落在说它的那一镜
    #[tokio::test] async fn the_model_hears_todays_lines() {
        let (a, dir) = app(); let u = boss(&a); let id = film(&a, &u, SHOP).await; let d = doc(&a, &u, &id); let mut l = d.lines.clone(); l[0].text = "这个还修得好吗？".into(); l.pop(); put(&a, &u, &id, json!({"lines": l})).await;
        let got = relay(&a, json!([{"id": "gpt", "name": "GPT", "modality": "text", "managed_pricing": {"base_points": 1}}]), |_, _| (200, json!({"choices": [{"message": {"content": json!({"scenes": [{"title": "店里", "event": "女孩来修相机", "place": "相机店", "shots": [{"title": "修相机", "action": "老周低头修相机。", "seconds": 10}, {"title": "进店", "action": "女孩抱着旧相机跑进店里。", "seconds": 10}, {"title": "开口", "action": "女孩问：“这个还修得好吗？”老周头也不抬。", "seconds": 10}]}]}).to_string()}}]}))).await; let mut c = a.kv("relay"); c["text"] = json!("gpt"); a.set_kv("relay", &c).unwrap();
        let _ = plans(u.clone(), State(a.clone()), Json(json!({"project_id": id, "ai": true}))).await.map_err(|e| format!("{:?}", e.1)).unwrap(); let sent: String = got.lock().unwrap().iter().filter(|x| !x.0.is_empty()).map(|x| x.1.clone()).collect(); assert!(sent.contains("这个还修得好吗") && !sent.contains("还能修好吗") && !sent.contains("明天来取"), "{sent}");
        let d = doc(&a, &u, &id); assert_eq!((d.shots.len(), d.lines.len(), &d.lines[0].text[..]), (3, 1, "这个还修得好吗？")); assert!(d.lines[0].start_ms >= d.shots[2].start_ms, "{:?}", d.lines); assert!(plan::answer(&d, "moment").contains("明天来取") && issues(&d, "say").is_empty()); let _ = std::fs::remove_dir_all(dir);
    }
    /// 口播：台词改了、删了、拆了，稿子跟着变，空行留着；录音还在；再排一次也不会变回去
    #[tokio::test] async fn a_talk_script_follows_its_lines() {
        let (a, dir) = app(); let u = boss(&a); let id = film(&a, &u, "口播：大家好，我是老李。今天讲三个省钱的方法。第一，买东西先列清单。第二，大件等促销。第三，每个月先存钱再花钱。40秒").await; let d = doc(&a, &u, &id); assert_eq!(d.video_type, "talk"); let script = |d: &Doc| plan::answer(d, "script"); let words = |d: &Doc| d.lines.iter().map(|l| l.text.clone()).collect::<Vec<_>>(); assert_eq!(words(&d).concat(), script(&d)); let n = d.lines.len(); assert!(n >= 5, "{:?}", words(&d));
        put(&a, &u, &id, json!({"form": {"talk": {"script": script(&d).replacen("今天讲", "\n\n今天讲", 1)}}})).await; let d = doc(&a, &u, &id); assert!(differs(&d).is_empty());
        let mut l = d.lines.clone(); let k = l.iter().position(|l| l.text.contains("促销")).unwrap(); l[k].text = "第二，大件等双十一。".into(); l[0].audio = "ast_own".into(); l[0].original_voice = true; l[0].audio_ms = 2000; put(&a, &u, &id, json!({"lines": l})).await; let d = doc(&a, &u, &id); assert!(script(&d).contains("第二，大件等双十一。") && !script(&d).contains("促销") && script(&d).contains("\n\n今天讲"), "{}", script(&d)); assert!(differs(&d).is_empty());
        let l: Vec<Line> = d.lines.iter().filter(|l| !l.text.contains("清单")).cloned().collect(); put(&a, &u, &id, json!({"lines": l})).await; let d = doc(&a, &u, &id); assert!(!script(&d).contains("清单")); let before = words(&d); arrange(&a, &u, &id).await; let d = doc(&a, &u, &id); assert_eq!(words(&d), before); assert_eq!(d.lines.iter().find(|l| l.id == "D01").map(|l| l.audio.as_str()), Some("ast_own"));
        // 去掉句号的、一行写两句的，稿子里还是分得开
        let mut l = d.lines.clone(); l[1].text = l[1].text.trim_end_matches('。').into(); l[2].text = "第二，等双十一。别冲动。".into(); let want: Vec<String> = l.iter().map(|x| x.text.clone()).collect(); put(&a, &u, &id, json!({"lines": l})).await; let d = doc(&a, &u, &id); assert!(differs(&d).is_empty(), "{}", script(&d)); arrange(&a, &u, &id).await; let d = doc(&a, &u, &id); assert_eq!(words(&d), want, "{}", script(&d));
        // 稿子自己改了：不动台词，检查里问以哪边为准
        put(&a, &u, &id, json!({"form": {"talk": {"script": "大家好。今天只讲一件事。"}}})).await; let d = doc(&a, &u, &id); assert_eq!(words(&d), want); assert_eq!(differs(&d).len(), 1); let _ = std::fs::remove_dir_all(dir);
    }
    /// 改了名字还是同一个人：故事里写的旧名字认得；页面存的时候没带上旧名字，也不会丢；改回去、别人用了这个名字，就不再算
    #[tokio::test] async fn a_new_name_is_still_the_same_person() {
        let (a, dir) = app(); let u = boss(&a); let id = film(&a, &u, SHOP).await; let d = doc(&a, &u, &id); let k = d.actors.iter().position(|x| x.name == "女孩").unwrap(); let who = d.actors[k].id.clone(); let name = |d: &Doc, n: &str| { let mut l = d.actors.clone(); l[k].name = n.into(); l[k].alias.clear(); json!({"actors": l}) };
        let v = put(&a, &u, &id, name(&d, "林小满")).await; assert!(v["doc"].is_object()); let d = doc(&a, &u, &id); assert_eq!(d.actors[k].alias, ["女孩"]); put(&a, &u, &id, json!({"actors": name(&d, "林小满")["actors"], "title": "修相机"})).await; assert_eq!(doc(&a, &u, &id).actors[k].alias, ["女孩"]);
        arrange(&a, &u, &id).await; let d = doc(&a, &u, &id); let on: Vec<&Shot> = d.shots.iter().filter(|s| s.action.contains("女孩")).collect(); assert!(!on.is_empty() && on.iter().all(|s| s.actors.contains(&who)), "{:?}", d.shots.iter().map(|s| (&s.action, &s.actors)).collect::<Vec<_>>()); assert_eq!(d.actors.len(), 2); assert!(d.lines.iter().any(|l| l.actor_id == who));
        let mut l = d.actors.clone(); l.push(Actor { id: "C09".into(), name: "女孩".into(), ..Default::default() }); put(&a, &u, &id, json!({"actors": l})).await; assert!(doc(&a, &u, &id).actors[k].alias.is_empty()); let _ = std::fs::remove_dir_all(dir);
    }
    /// 恢复旧版本：那一版用着的图后来删掉了，恢复出来就空着，不留一格打不开的图；还在的照旧
    #[tokio::test] async fn an_old_version_comes_back_without_deleted_pictures() {
        let (a, dir) = app(); let u = boss(&a); let id = film(&a, &u, SHOP).await; for x in ["ast_a1", "ast_b2"] { media::add_asset(&a, &u.id, &id, "image", x, "jpg", 1, &json!({}), x).unwrap(); std::fs::write(a.dir.join("assets").join(format!("{x}.jpg")), "x").unwrap() }
        let mut sh = doc(&a, &u, &id).shots; sh[0].still = "ast_a1".into(); sh[1].still = "ast_b2".into(); put(&a, &u, &id, json!({"shots": sh, "goods": "ast_a1"})).await; let v = save_version(u.clone(), State(a.clone()), P(id.clone()), Json(json!({"note": "有图"}))).await.map_err(|e| format!("{:?}", e.1)).unwrap().0["saved"].as_i64().unwrap();
        let _ = del_asset(u.clone(), State(a.clone()), P("ast_a1".into()), Query(HashMap::from([("confirm".to_string(), String::new())]))).await.map_err(|e| format!("{:?}", e.1)).unwrap(); let _ = restore(u.clone(), State(a.clone()), P((id.clone(), v))).await.map_err(|e| format!("{:?}", e.1)).unwrap();
        let d = doc(&a, &u, &id); assert_eq!((&d.shots[0].still[..], &d.shots[1].still[..], &d.goods[..]), ("", "ast_b2", "")); let _ = std::fs::remove_dir_all(dir);
    }
    /// 另存一份：花过钱的片段、提示词都带着；换画幅的铺满画面；换片长的重新排，台词还在自己那一镜。原片彻底删掉，副本里的片段还在
    #[tokio::test] async fn a_copy_keeps_what_was_paid_for() {
        let (a, dir) = app(); let u = boss(&a); let id = film(&a, &u, SHOP).await; for x in ["ast_c1", "ast_s1", "ast_spare"] { media::add_asset(&a, &u.id, &id, "clip", x, "mp4", 3, &json!({}), x).unwrap(); std::fs::write(a.dir.join("assets").join(format!("{x}.mp4")), "x").unwrap() }
        let d = doc(&a, &u, &id); let mut sh = d.shots.clone(); sh[0].still = "ast_s1".into(); sh[0].still_ok = true; let clip = json!([{"id": "c1", "title": "一", "start_ms": 0, "end_ms": 30000, "asset": "ast_c1", "job_id": "job_1"}]); put(&a, &u, &id, json!({"shots": sh, "timeline": clip, "brief": {"text": "横屏 16:9，30 秒", "edited": true, "keep_lines": true}, "prompts": {"edited": "我改过的提示词，横屏 16:9", "hash": "x", "confirmed": true}})).await;
        let copy = |b: Value| { let (a, u, id) = (a.clone(), u.clone(), id.clone()); async move { let v = fork(u.clone(), State(a.clone()), P(id), Json(b)).await.map_err(|e| format!("{:?}", e.1)).unwrap().0; let id = st(&v, "id").to_string(); (doc(&a, &u, &id), id) } };
        let (c, cid) = copy(json!({})).await; assert_eq!((&c.timeline[0].asset[..], c.timeline[0].fill, &c.prompts.edited[..], c.prompts.confirmed, c.shots == doc(&a, &u, &id).shots), ("ast_c1", false, "我改过的提示词，横屏 16:9", true, true));
        let (c, _) = copy(json!({"aspect": "9:16"})).await; assert_eq!((&c.timeline[0].asset[..], c.timeline[0].fill, &c.prompts.edited[..], c.prompts.confirmed, c.shots[0].still_ok, &c.brief.text[..]), ("ast_c1", true, "我改过的提示词，竖屏 9:16", false, false, "竖屏 9:16，30 秒"));
        let (c, _) = copy(json!({"duration_ms": 60000})).await; assert_eq!((c.timeline.len(), c.shots.last().unwrap().end_ms, c.lines.len()), (0, 60000, 2)); for l in &c.lines { let s = c.shots.iter().find(|s| s.action.contains(&l.text)).unwrap(); assert!(s.start_ms <= l.start_ms && l.end_ms <= s.end_ms, "{}–{} 不在 {}–{}", l.start_ms, l.end_ms, s.start_ms, s.end_ms) } assert_eq!(c.shots.iter().filter(|s| !s.still.is_empty()).count(), 1);
        // 副本的素材里看得到它用着的，原片别的素材不混进来
        let have = |v: Value| { let mut l: Vec<String> = v.as_array().unwrap().iter().map(|x| st(x, "id").to_string()).collect(); l.sort(); l }; assert_eq!(have(assets(u.clone(), State(a.clone()), P(cid.clone())).await.unwrap().0), ["ast_c1", "ast_s1"]);
        crate::app::purge(&a, &u.id, &id).unwrap(); assert!(a.dir.join("assets/ast_c1.mp4").is_file() && !a.dir.join("assets/ast_spare.mp4").is_file()); assert_eq!(have(assets(u.clone(), State(a.clone()), P(cid)).await.unwrap().0), ["ast_c1", "ast_s1"]); let _ = std::fs::remove_dir_all(dir);
    }
    /// 自己写好镜号的脚本：照着排，一次文本模型也不调；别的故事该问还问
    #[tokio::test] async fn a_numbered_script_needs_no_model() {
        let (a, dir) = app(); let u = boss(&a); let text = "镜头1：林晚推开旧书店的门，5秒。镜头2：老周从柜台后面抬起头，5秒。镜头3：两人隔着书架对视，5秒。"; let one = film(&a, &u, text).await; let two = film(&a, &u, SHOP).await;
        let got = relay(&a, json!([{"id": "t", "modality": "text"}]), |_, _| (500, json!({"error": {"code": 5012, "message": "x"}}))).await; let mut c = a.kv("relay"); c["text"] = json!("t"); a.set_kv("relay", &c).unwrap(); let go = |id: String| { let (a, u) = (a.clone(), u.clone()); async move { plans(u, State(a), Json(json!({"project_id": id, "ai": true}))).await.map_err(|e| format!("{:?}", e.1)).unwrap().0 } };
        let v = go(one).await; assert!(st(&v, "note").starts_with("照你写的 3 段脚本"), "{}", v["note"]); assert_eq!(v["doc"]["shots"].as_array().unwrap().len(), 3); assert_eq!(got.lock().unwrap().len(), 0); let v = go(two).await; assert!(st(&v, "note").contains("没有用上文本模型")); assert!(got.lock().unwrap().len() > 0); let _ = std::fs::remove_dir_all(dir);
    }
    /// 一样的导出还在做，再点一次不会多做一份；没有字幕的片子说清楚
    #[tokio::test] async fn asking_twice_exports_once() {
        let (a, dir) = app(); let u = boss(&a); let id = film(&a, &u, "清晨的海边，浪一下下拍着礁石，一只海鸟从雾里飞出来。20秒").await; put(&a, &u, &id, json!({"timeline": [{"id": "c1", "title": "一", "start_ms": 0, "end_ms": 20000, "asset": "ast_c1"}]})).await;
        let go = |b: Value| { let (a, u, id) = (a.clone(), u.clone(), id.clone()); async move { let mut b = b; b["project_id"] = json!(id); export(u, State(a), Json(b)).await.map(|v| v.0).map_err(|e| (e.0, st(&e.1, "message").to_string())) } }; let e = go(json!({"srt": true})).await.unwrap_err(); assert_eq!(e.0, StatusCode::BAD_REQUEST); assert!(go(json!({})).await.is_err());
        let one = go(json!({"video": true, "srt": true})).await.unwrap(); assert!(st(&one, "note").contains("没有字幕")); let two = go(json!({"video": true, "srt": true})).await.unwrap(); assert_eq!((&two["id"], &two["same"]), (&one["id"], &json!(true))); assert_ne!(go(json!({"video": true, "res": "1080p"})).await.unwrap()["id"], one["id"]);
        a.db().execute("UPDATE exports SET status='done'", []).unwrap(); assert_ne!(go(json!({"video": true, "srt": true})).await.unwrap()["id"], one["id"]);
        // 导出以后只是换了一页看，还是新的；动了剪辑，那份成片就标成旧的
        let old = || { let (a, u, id) = (a.clone(), u.clone(), id.clone()); async move { exports(u, State(a), P(id)).await.unwrap().0.as_array().unwrap().iter().all(|x| x["stale"] == true) } };
        put(&a, &u, &id, json!({"last_step": "export"})).await; assert!(!old().await); put(&a, &u, &id, json!({"timeline": [{"id": "c1", "title": "一", "start_ms": 0, "end_ms": 20000, "asset": "ast_c1", "in_ms": 500}]})).await; assert!(old().await); let _ = std::fs::remove_dir_all(dir);
    }
    /// 检查里给出的每一个改法都存得上，存上以后这一条就不再提醒
    #[tokio::test] async fn every_offered_fix_can_be_saved() {
        let (a, dir) = app(); let u = boss(&a); let mut bad = vec![]; let mut n = 0; let mut kinds = std::collections::BTreeSet::new();
        for text in [SHOP, "一只猫跳上窗台。60秒", "两个人在天台吵架。小雨说：“我不想再等了。”有人喊：“你们别吵了！”“对不起。”45秒", "口播：大家好，我是老李。今天讲三个省钱的方法。第一，买东西先列清单。第二，大件等促销。第三，每个月先存钱再花钱。10秒", "口播：大家好，我是老李。今天只讲一件事。90秒",
            "林晚说：“我把你十年前写给我的每一封信都留着，搬了四次家，丢了好多东西，只有这个盒子一直带在身上，我以为总有一天你会回来拿。”陈默低头不说话。12秒", "旁白：“那年冬天特别冷。”老周推开门，把灯打开。旁白：“他等的人没有来。”20秒", "他走进房间。她站在窗边。两人都没有说话。林晚拿起杯子。陈默转身离开。30秒", "一镜到底，小满穿过夜市，买了一串糖葫芦，跑到江边。30秒"] {
            let id = film(&a, &u, text).await; let d = doc(&a, &u, &id); let mut l = d.lines.clone(); if let Some(x) = l.first_mut() { x.end_ms = (x.start_ms + 700).min(d.duration_ms) } if l.len() > 1 { let t = l[0].start_ms + 300; l[1].start_ms = t; l[1].end_ms = t + 1500 } put(&a, &u, &id, json!({"lines": l})).await; let d = doc(&a, &u, &id);
            for i in plan::check(&d) { kinds.insert(i.id.split('-').next().unwrap_or("").to_string()); for o in &i.options {
                n += 1; if o.patch.as_object().is_none_or(|m| m.is_empty()) { bad.push(format!("{}／{}：什么也没改", i.title, o.label)); continue } let p = new_project(&a.db(), &u.id, &d).unwrap();
                match crate::app::patch(&mut a.db(), &u.id, &p.id, p.seq, &o.patch, &json!({})) { Err(e) => bad.push(format!("{}／{}：存不上 {}", i.title, o.label, e.1)), Ok((p, _, _)) => if plan::check(&p.doc).iter().any(|x| x.id == i.id && x.title == i.title) { bad.push(format!("{}／{}：存上了，还在提醒", i.title, o.label)) } }
            } }
        }
        assert!(bad.is_empty(), "共 {n} 个改法，{kinds:?}\n{}", bad.join("\n")); assert!(n > 40, "{n} {kinds:?}"); let _ = std::fs::remove_dir_all(dir);
    }
}
