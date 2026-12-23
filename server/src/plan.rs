//! 分场、分镜、冲突检查和镜头稿（PPT 20–22、30–35、40–48 页）。
//! 检查只提出问题和可选的改法；改法是一份补丁，用户确认后才由前端提交。
use crate::doc::*;
use crate::{lexicon, speech};
use serde::Serialize;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

pub fn tc(ms: i64) -> String { format!("{:02}:{:02}", ms / 60000, ms / 1000 % 60) }
pub fn sec(ms: i64) -> String { if ms % 1000 == 0 { (ms / 1000).to_string() } else { format!("{:.1}", ms as f64 / 1000.0) } }

/// 按权重把总时长分成整秒，和恰好等于总时长
pub fn split(total: i64, w: &[i64]) -> Vec<i64> {
    let sum: i64 = w.iter().sum::<i64>().max(1);
    let unit = if total / 1000 >= w.len() as i64 { 1000 } else { 100 };
    let n = total / unit;
    let mut v: Vec<i64> = w.iter().map(|x| (n * x / sum).max(1)).collect();
    let mut order: Vec<usize> = (0..w.len()).collect();
    order.sort_by_key(|i| std::cmp::Reverse(n * w[*i] % sum));
    let mut d = n - v.iter().sum::<i64>();
    let mut k = 0;
    while d > 0 { v[order[k % order.len()]] += 1; d -= 1; k += 1 }
    while d < 0 { let i = (0..v.len()).max_by_key(|i| v[*i]).unwrap(); if v[i] <= 1 { break } v[i] -= 1; d += 1 }
    let mut ms: Vec<i64> = v.iter().map(|x| x * unit).collect();
    if let Some(l) = ms.last_mut() { *l += total - n * unit }
    ms
}

// ---------------------------------------------------------------- 分场与分镜（规则版）
struct Beat { title: String, text: String, w: i64, camera: &'static str, sound: &'static str }
fn beat(title: &str, text: String, w: i64, camera: &'static str, sound: &'static str) -> Beat { Beat { title: title.into(), text, w, camera, sound } }
fn or(a: &str, b: &str) -> String { if a.trim().is_empty() { b.into() } else { a.trim().into() } }

fn beats(d: &Doc) -> Vec<Beat> {
    let f = |k: &str| d.form.get(&d.video_type).and_then(|m| m.get(k)).cloned().unwrap_or_default();
    if d.video_type == "film" || d.video_type.is_empty() {
        let s = &d.story; let a = d.actors.first().map(|a| a.name.clone()).unwrap_or_else(|| "主角".into());
        let b = d.actors.get(1).map(|x| x.name.clone()).unwrap_or_else(|| "对方".into());
        return vec![
            beat("开场", or(&s.goal, &or(&f("goal"), &format!("{a}出发，去做一件一直想做的事。"))), 18, "低机位跟拍，交代地点与人物方向", "环境声先入，脚步声贴近"),
            beat("阻碍", or(&s.obstacle, &or(&f("obstacle"), &format!("{a}被拦住，时间越来越少。"))), 32, "肩后视角，跟着人物的目光", "环境声渐强"),
            beat("低点", or(&s.low, &format!("{a}以为已经来不及，停在原地。")), 30, "切近景，停在表情上", "环境声留出空白"),
            beat("转折", or(&s.turn, &format!("身后传来{b}的声音。")), 25, "先听声音，再切到声源", "关键声音清楚出现"),
            beat("高潮", or(&s.moment, &or(&f("moment"), &format!("{a}回头，看清{b}。"))), 45, "缓慢横移，焦点跟住眼睛", "对白前后留停顿"),
            beat("结尾", or(&s.ending, &or(&f("ending"), &format!("{a}和{b}并肩站定。"))), 30, "双人中景，画面停留片刻", "环境声渐弱收住"),
        ];
    }
    let t = lexicon::item("types", &d.video_type);
    let cams = ["中景开场，交代主体与环境", "跟随动作平稳移动", "切特写，看清细节", "拉回中景，画面停留"];
    let snds = ["环境声先入", "保留现场声", "动作声清楚", "声音渐弱收住"];
    let checks = d.checks.get(&d.video_type).map(|c| c.join("、")).unwrap_or_default();
    let mut v: Vec<Beat> = t["beats"].as_array().into_iter().flatten().enumerate().filter_map(|(i, b)| {
        let k = b[1].as_str()?; let text = f(k);
        let optional = t["fields"].as_array().is_some_and(|a| a.iter().any(|x| x["k"] == k && x["opt"] == true));
        if text.is_empty() && optional { return None } // 没有依据的内容不编
        Some(beat(b[0].as_str()?, or(&text, &or(&f("moment"), b[0].as_str()?)), b[2].as_i64()?, cams[i % 4], snds[i % 4]))
    }).collect();
    if v.is_empty() { v.push(beat("主体", or(&f("idea"), "主体内容"), 100, cams[0], snds[0])) }
    if !checks.is_empty() { let l = v.len(); v[l / 2].text.push_str(&format!("（拍到：{checks}）")) }
    if let Some(m) = d.form.get(&d.video_type).and_then(|m| m.get("camera_mode")) { for b in &mut v { b.camera = if m == "固定机位" { "固定机位，人物直视镜头" } else { "轻微推进，人物直视镜头" } } }
    v
}

#[derive(Serialize, Clone, Debug)]
pub struct Overrun { pub from_ms: i64, pub to_ms: i64, pub need_ms: i64, pub have_ms: i64, pub events: Vec<String> }

/// 动作排时：发生时刻不动，持续时长不动，其余按预计时长分配。放不下就返回超时说明。
pub fn schedule(events: &[Event], total: i64) -> (Vec<(i64, i64)>, Vec<Overrun>) {
    let (mut out, mut over) = (vec![(0, 0); events.len()], vec![]);
    let mut i = 0; let mut t0 = 0;
    while i < events.len() {
        let mut j = i + 1;
        while j < events.len() && events[j].at_ms <= t0 { j += 1 }
        let t1 = if j < events.len() { events[j].at_ms.min(total) } else { total };
        let have = t1 - t0;
        let need: i64 = events[i..j].iter().map(|e| if e.duration_ms > 0 { e.duration_ms } else { e.est_ms.max(1000) }).sum();
        let fixed: i64 = events[i..j].iter().map(|e| e.duration_ms).sum();
        if need > have { over.push(Overrun { from_ms: t0, to_ms: t1, need_ms: need, have_ms: have, events: events[i..j].iter().map(|e| e.id.clone()).collect() }) }
        let flex: Vec<i64> = events[i..j].iter().filter(|e| e.duration_ms == 0).map(|e| e.est_ms.max(1000)).collect();
        let mut parts = if flex.is_empty() { vec![] } else { split((have - fixed).max(flex.len() as i64 * 500), &flex) }.into_iter();
        let mut t = t0;
        for k in i..j {
            let mut len = if events[k].duration_ms > 0 { events[k].duration_ms } else { parts.next().unwrap_or(1000) };
            if flex.is_empty() && k == j - 1 { len = (t1 - t).max(len) }
            out[k] = (t, (t + len).min(t1)); t = (t + len).min(t1);
        }
        if j > i { out[j - 1].1 = t1 }
        i = j; t0 = t1;
    }
    (out, over)
}

pub fn propose(d: &Doc) -> (Vec<Scene>, Vec<Shot>) {
    let total = d.duration_ms.max(1000);
    let ids: Vec<String> = d.actors.iter().map(|a| a.id.clone()).collect();
    let named = |t: &str| -> Vec<String> { let v: Vec<String> = d.actors.iter().filter(|a| !a.name.is_empty() && t.contains(&a.name)).map(|a| a.id.clone()).collect(); if v.is_empty() { ids.iter().take(1).cloned().collect() } else { v } };
    let scene = |i: usize, title: &str, s: i64, e: i64, text: &str, purpose: &str| {
        // 重新分场时沿用同一位置已经选好的场景、环境和人物变化
        let id = format!("S{:02}", i + 1); let old = d.scene(&id).or(d.scenes.first()).cloned().unwrap_or_default();
        Scene { id: id.clone(), title: title.into(), start_ms: s, end_ms: e, purpose: purpose.into(), event: text.into(), changes: d.scene(&id).map(|x| x.changes.clone()).unwrap_or_default(), knows: d.scene(&id).map(|x| x.knows.clone()).unwrap_or_default(), picks: d.scene(&id).map(|x| x.picks.clone()).unwrap_or_default(), carry: String::new(), ..old }
    };
    let (mut scenes, mut shots) = (vec![], vec![]);
    if d.video_type == "action" && !d.events.is_empty() {
        let (times, _) = schedule(&d.events, total);
        scenes.push(scene(0, "对决", 0, total, &d.events[0].text, "动作"));
        for (e, (s, t)) in d.events.iter().zip(&times).filter(|(_, (s, t))| t > s) {
            let who = |k: &str| d.actors.iter().find(|a| a.name == format!("角色{k}") || a.name == k).map(|a| a.id.clone());
            let mut actors: Vec<String> = if e.actor == "双方" { ids.clone() } else { who(&e.actor).into_iter().chain(who(&e.target)).collect() };
            actors.dedup();
            let n = shots.len() + 1;
            let camera = match e.result.as_str() { r if r.contains("地面") => "沿攻击路线下摇，落地时短震一下就稳住", r if r.contains("未命中") => "侧面跟拍，看清两者错开的瞬间", "命中" => "贴着动作推进，命中后短停", "被挡下" => "切侧面，看清接触点", _ => if n == 1 { "双人全景，交代站位和距离" } else { "跟随发力方向移动，始终看得见对手" } };
            shots.push(Shot { id: format!("S01-H{n:02}"), scene_id: "S01".into(), title: short(&e.text, 8), start_ms: *s, end_ms: *t, actors, action: with_end(&e.text, &e.result), camera: camera.into(), sound: if e.result == "命中" { "命中一声低沉重击".into() } else { "动作声与风声".into() }, ..Default::default() });
        }
    } else {
        let bs = beats(d);
        let long = total > 60000;
        // 45 秒短片沿用 PPT 46 页的六镜节奏
        let w: Vec<i64> = if !long && bs.len() == 6 { vec![6, 7, 7, 6, 9, 10] } else { bs.iter().map(|b| b.w).collect() };
        let lens = split(total, &w);
        if !long { scenes.push(scene(0, &or(&d.scenes.first().map(|s| s.title.clone()).unwrap_or_default(), "主场景"), 0, total, &bs[0].text, "全片")) }
        let mut t = 0;
        for (i, (b, len)) in bs.iter().zip(&lens).enumerate() {
            let e = t + len;
            if long { scenes.push(scene(i, &b.title, t, e, &b.text, &b.title)) }
            let sid = if long { format!("S{:02}", i + 1) } else { "S01".into() };
            let parts = if long { (len / 1000 + 11) / 12 } else { 1 }.max(1);
            let mut s = t;
            for (k, l) in split(*len, &vec![1; parts as usize]).iter().enumerate() {
                let n = shots.iter().filter(|x: &&Shot| x.scene_id == sid).count() + 1;
                let act = match k { 0 => b.text.clone(), k if k + 1 == parts as usize => format!("承接上一镜，{}的反应与收尾。", b.title), _ => format!("继续这一段：{}", b.text) };
                shots.push(Shot { id: format!("{sid}-H{n:02}"), scene_id: sid.clone(), title: if parts > 1 { format!("{} {}", b.title, k + 1) } else { b.title.clone() }, start_ms: s, end_ms: s + l, actors: named(&b.text), action: act, camera: b.camera.into(), sound: b.sound.into(), ..Default::default() });
                s += l;
            }
            t = e;
        }
    }
    // 词库选项写进所属场次的镜头；没分场次的选词放到动作最集中的一镜
    for sc in &scenes {
        if sc.picks.is_empty() { continue }
        let idx: Vec<usize> = shots.iter().enumerate().filter(|(_, s)| s.scene_id == sc.id).map(|(i, _)| i).collect();
        for (k, p) in sc.picks.iter().enumerate() { if let Some(i) = idx.get(k * idx.len() / sc.picks.len()) { shots[*i].picks.push(p.clone()) } }
    }
    // 沿用同编号镜头已确认的画面和表演
    for s in &mut shots { if let Some(o) = d.shots.iter().find(|o| o.id == s.id) { s.still = o.still.clone(); s.still_prev = o.still_prev.clone(); s.acting = o.acting.clone(); s.still_ok = o.still_ok && o.action == s.action; if o.locked { let (a, b) = (s.start_ms, s.end_ms); *s = Shot { start_ms: a, end_ms: b, ..o.clone() } } } }
    link_states(&mut shots);
    (scenes, shots)
}
fn short(t: &str, n: usize) -> String { let s: String = t.split(['，', '。', ',']).next().unwrap_or(t).chars().take(n).collect(); s }
fn with_end(t: &str, r: &str) -> String { if r.is_empty() || r == "命中" { format!("{}。", t.trim_end_matches('。')) } else { format!("{}。结果：{r}。", t.trim_end_matches('。')) } }
/// 上镜的结束状态就是下镜的起始状态
pub fn link_states(shots: &mut [Shot]) {
    for i in 0..shots.len() {
        if shots[i].state_out.is_empty() { shots[i].state_out = format!("停在“{}”完成的一刻", shots[i].title) }
        if i > 0 && shots[i].state_in.is_empty() { shots[i].state_in = shots[i - 1].state_out.clone() }
    }
}

// ---------------------------------------------------------------- 检查
#[derive(Serialize, Debug, Clone)]
pub struct Opt { pub label: String, pub hint: String, pub preview: String, pub patch: Value }
#[derive(Serialize, Debug, Clone)]
pub struct Issue { pub id: String, pub level: &'static str, pub kind: &'static str, pub shot_id: String, pub scene_id: String, pub title: String, pub detail: String, pub options: Vec<Opt>, pub step: &'static str }
fn issue(id: String, level: &'static str, kind: &'static str, step: &'static str, title: impl Into<String>, detail: impl Into<String>) -> Issue { Issue { id, level, kind, shot_id: String::new(), scene_id: String::new(), title: title.into(), detail: detail.into(), options: vec![], step } }

pub fn check(d: &Doc) -> Vec<Issue> {
    let mut v = vec![];
    if d.video_type.is_empty() { v.push(issue("need-type".into(), "block", "missing", "type", "还没有选影片类型", "先选要拍哪一类视频。")) }
    if d.medium.is_empty() { v.push(issue("need-medium".into(), "block", "missing", "medium", "还没有选呈现方式", "2D、3D 或真人版选一种。")) }
    if d.style_id.is_empty() { v.push(issue("need-style".into(), "block", "missing", "style", "还没有选主风格", "选一种画风，全片统一。")) }
    else if !d.medium.is_empty() && !lexicon::style_fits(&d.style_id, &d.medium) {
        v.push(issue("style-medium".into(), "block", "style", "style", format!("“{}”不适用于{}", lexicon::name_of("styles", &d.style_id), lexicon::name_of("mediums", &d.medium)), "影片类型和故事都保留，只需要重新确认画风。"));
    }
    if d.medium == "mix" && (d.mix.people.is_empty() || d.mix.scene.is_empty()) { v.push(issue("mix".into(), "warn", "missing", "medium", "混合制作还没说明谁用哪种方式", "请分别选择人物、场景和特效的呈现方式。")) }
    // 肖像授权
    for a in &d.actors { if !a.photo.is_empty() && !a.consent { v.push(issue(format!("consent-{}", a.id), "block", "consent", "looks", format!("{}的照片还没有确认使用授权", a.name), "确认本人或已获准使用后，照片才会用于定妆和生成。")) } }
    // 选词冲突
    for s in &d.scenes {
        let shots: Vec<&Shot> = d.shots.iter().filter(|x| x.scene_id == s.id).collect();
        let env: Vec<&Pick> = s.env.iter().collect();
        for (k, c) in lexicon::clashes(&env).into_iter().enumerate() {
            let mut i = issue(format!("env-{}-{k}", s.id), "warn", "pick", "place", format!("“{}”和“{}”互相矛盾", c.a, c.b), c.why); i.scene_id = s.id.clone();
            for drop in [&c.b, &c.a] { let mut n = d.scenes.clone(); n.iter_mut().find(|x| x.id == s.id).unwrap().env.retain(|p| &p.name != drop); i.options.push(Opt { label: format!("取消“{drop}”"), hint: "只改本场".into(), preview: format!("取消{drop}"), patch: json!({"scenes": n}) }) }
            v.push(i);
        }
        let mine: Vec<&Pick> = s.picks.iter().collect();
        for (k, c) in lexicon::clashes(&mine).into_iter().enumerate() { v.push(clash(d, format!("pick-{}-{k}", s.id), Some(s), None, c)) }
        if d.one_take { if let Some(p) = s.picks.iter().find(|p| p.name == "快速切镜") { let mut i = clash(d, format!("onetake-{}", s.id), Some(s), None, lexicon::Clash { a: p.name.clone(), b: "一镜到底".into(), why: "全片选了一镜到底，画面不能中断；快速切镜需要在镜头之间切换。".into(), cut: true });
            i.options.retain(|o| !o.label.contains("两场")); if let Some(o) = i.options.get_mut(1) { o.patch["one_take"] = json!(false) } v.push(i) } }
        // 场景里没有对应物体
        let place = format!("{}{}{}", s.place.name, s.place.desc, s.place.note);
        for (key, words) in lexicon::EXTRAS["needs"].as_object().unwrap() {
            let Some(p) = s.picks.iter().chain(shots.iter().flat_map(|x| &x.picks)).find(|p| p.id.starts_with(&format!("{key}."))) else { continue };
            if place.is_empty() || words.as_array().unwrap().iter().any(|w| place.contains(w.as_str().unwrap())) { continue }
            let mut i = issue(format!("need-{}-{key}", s.id), "warn", "needs", "place", format!("“{}”里没有能配合“{}”的物体", or(&s.place.name, &s.title), p.name), "要在场景里新增，还是取消这个选项？"); i.scene_id = s.id.clone();
            let mut n = d.scenes.clone(); let t = n.iter_mut().find(|x| x.id == s.id).unwrap(); t.place.note = format!("{}{}新增{}", t.place.note, if t.place.note.is_empty() { "" } else { "，" }, match key.as_str() { "impact.water" => "一片水面", "impact.city" => "远处的城市街区", _ => "开阔的天空" });
            i.options.push(Opt { label: "在场景里新增".into(), hint: "补进场景说明".into(), preview: t.place.note.clone(), patch: json!({"scenes": n}) });
            let mut n = d.scenes.clone(); n.iter_mut().find(|x| x.id == s.id).unwrap().picks.retain(|x| x.name != p.name);
            let mut sh = d.shots.clone(); for x in sh.iter_mut().filter(|x| x.scene_id == s.id) { x.picks.retain(|x| x.name != p.name) }
            i.options.push(Opt { label: format!("取消“{}”", p.name), hint: "只改本场".into(), preview: format!("取消{}", p.name), patch: json!({"scenes": n, "shots": sh}) });
            v.push(i);
        }
    }
    for s in &d.shots { let p: Vec<&Pick> = s.picks.iter().collect(); for (k, c) in lexicon::clashes(&p).into_iter().enumerate() { if d.scene(&s.scene_id).is_some_and(|sc| sc.picks.iter().any(|x| x.name == c.a) && sc.picks.iter().any(|x| x.name == c.b)) { continue } v.push(clash(d, format!("shot-{}-{k}", s.id), None, Some(s), c)) } }
    if d.medium == "live" { if let Some(p) = d.scenes.iter().flat_map(|s| &s.picks).chain(d.shots.iter().flat_map(|s| &s.picks)).find(|p| p.id.starts_with("fx.exaggerate.")) { v.push(issue("live-exaggerate".into(), "info", "pick", "fight", format!("真人版默认保留人体结构，“{}”只在接触瞬间生效", p.name), "落地或收势后恢复正常比例。不想要可以取消。")) } }
    timeline_issues(d, &mut v);
    line_issues(d, &mut v);
    // 动作排不下
    if d.video_type == "action" && !d.events.is_empty() { for o in schedule(&d.events, d.duration_ms).1 { v.push(overrun(d, &o)) } }
    for c in d.constraints.iter().filter(|c| c.locked && !c.event_id.is_empty()) {
        if d.shots.is_empty() || !d.events.iter().any(|e| e.id == c.event_id) { continue }
        let ok = match c.kind.as_str() { "at" => d.shots.iter().any(|s| s.start_ms == c.ms), "duration" => d.shots.iter().any(|s| s.end_ms - s.start_ms == c.ms), _ => true };
        if !ok { let mut i = issue(format!("cons-{}", c.id), "warn", "time", "timing", if c.kind == "at" { format!("第 {} 秒没有对上“{}”", sec(c.ms), c.label) } else { format!("“{}”应当持续 {} 秒", c.label, sec(c.ms)) }, "原话锁定了这个时间，分镜改动后没有保留。");
            let (sc, sh) = propose(d); i.options.push(Opt { label: "按锁定时间重排".into(), hint: "其他内容沿用".into(), preview: "发生时刻和持续时长恢复为原话".into(), patch: json!({"scenes": sc, "shots": sh}) }); v.push(i) }
    }
    let open = d.parse.iter().filter(|p| p.status == "suggested" && !p.question.is_empty()).count();
    if open > 0 { v.push(issue("doubts".into(), "warn", "doubt", "paste", format!("还有 {open} 个疑问没有回答"), "没有确认的内容不会写入镜头稿。")) }
    v
}

fn clash(d: &Doc, id: String, sc: Option<&Scene>, sh: Option<&Shot>, c: lexicon::Clash) -> Issue {
    let mut i = issue(id, if c.cut { "block" } else { "warn" }, "conflict", "fight", "这两项不能同时用于同一镜头", c.why.clone());
    i.shot_id = sh.map(|s| s.id.clone()).unwrap_or_default(); i.scene_id = sc.map(|s| s.id.clone()).or(sh.map(|s| s.scene_id.clone())).unwrap_or_default();
    i.title = format!("“{}”和“{}”不能同时用于同一镜头", c.a, c.b);
    let edit = |drop: &str, add: Option<&str>| {
        let f = |p: &mut Vec<Pick>| { let had = p.iter().any(|x| x.name == drop); p.retain(|x| x.name != drop); if had && let Some(a) = add && !p.iter().any(|x| x.name == a) { p.push(lexicon::pick(a)) } };
        let (mut scenes, mut shots) = (d.scenes.clone(), d.shots.clone());
        for s in scenes.iter_mut().filter(|s| s.id == i.scene_id && i.shot_id.is_empty()) { f(&mut s.picks) }
        for s in shots.iter_mut().filter(|s| if i.shot_id.is_empty() { s.scene_id == i.scene_id } else { s.id == i.shot_id }) { f(&mut s.picks) }
        json!({"scenes": scenes, "shots": shots})
    };
    if c.cut {
        i.options.push(Opt { label: "保留一镜到底".into(), hint: "用高速跟拍".into(), preview: format!("取消{}，加入高速跟拍", c.a), patch: edit(&c.a, Some("高速跟拍")) });
        i.options.push(Opt { label: format!("保留{}", c.a), hint: "拆成多个镜头".into(), preview: "取消一镜到底".into(), patch: edit("一镜到底", None) });
        if let (Some(s), Some(next)) = (sc, sc.and_then(|s| d.scenes.iter().skip_while(|x| x.id != s.id).nth(1).or(d.scenes.iter().find(|x| x.id != s.id)))) {
            let mut n = d.scenes.clone();
            n.iter_mut().find(|x| x.id == s.id).unwrap().picks.retain(|p| p.name != c.a);
            let t = n.iter_mut().find(|x| x.id == next.id).unwrap(); if !t.picks.iter().any(|p| p.name == c.a) { t.picks.push(lexicon::pick(&c.a)) }
            i.options.push(Opt { label: "分别放到两场戏".into(), hint: format!("{}放到“{}”", c.a, next.title), preview: format!("本场一镜到底，{}用{}", next.title, c.a), patch: json!({"scenes": n}) });
        }
    } else {
        for (drop, keep) in [(&c.b, &c.a), (&c.a, &c.b)] { i.options.push(Opt { label: format!("保留“{keep}”"), hint: format!("取消“{drop}”"), preview: format!("取消{drop}"), patch: edit(drop, None) }) }
    }
    i
}

fn timeline_issues(d: &Doc, v: &mut Vec<Issue>) {
    if d.shots.is_empty() { return }
    let sum: i64 = d.shots.iter().map(|s| s.end_ms - s.start_ms).sum();
    let mut t = 0; let mut broken = None;
    for s in &d.shots { if s.start_ms != t || s.end_ms <= s.start_ms { broken.get_or_insert(s.id.clone()); } t = s.end_ms }
    if t == d.duration_ms && broken.is_none() { return }
    let mut i = issue("timeline".into(), "block", "time", "outline", format!("分镜合计 {} 秒，成片是 {} 秒", sec(sum), sec(d.duration_ms)), broken.as_ref().map(|b| format!("{b} 与前一镜之间有缺口或重叠。")).unwrap_or_else(|| "镜头时长相加必须等于片长。".into()));
    i.shot_id = broken.unwrap_or_default();
    let lens = split(d.duration_ms, &d.shots.iter().map(|s| ((s.end_ms - s.start_ms) / 100).max(1)).collect::<Vec<_>>());
    let mut shots = d.shots.clone(); let mut t = 0;
    for (s, l) in shots.iter_mut().zip(&lens) { s.start_ms = t; t += l; s.end_ms = t }
    let mut scenes = d.scenes.clone();
    for s in &mut scenes { let own: Vec<&Shot> = shots.iter().filter(|x| x.scene_id == s.id).collect(); if let (Some(a), Some(b)) = (own.first(), own.last()) { s.start_ms = a.start_ms; s.end_ms = b.end_ms } }
    i.options.push(Opt { label: "按比例对齐到片长".into(), hint: "每镜等比调整".into(), preview: lens.iter().map(|l| sec(*l)).collect::<Vec<_>>().join(" ＋ ") + &format!(" ＝ {} 秒", sec(d.duration_ms)), patch: json!({"shots": shots, "scenes": scenes}) });
    i.options.push(Opt { label: format!("把片长改成 {} 秒", sec(sum)), hint: "费用会随之变化".into(), preview: format!("成片 {} 秒", sec(sum)), patch: { let mut sh = d.shots.clone(); let mut t = 0; for s in &mut sh { let l = (s.end_ms - s.start_ms).max(500); s.start_ms = t; t += l; s.end_ms = t } json!({"duration_ms": t, "shots": sh}) } });
    v.push(i);
}

fn line_issues(d: &Doc, v: &mut Vec<Issue>) {
    let mut ls: Vec<&Line> = d.lines.iter().filter(|l| !l.text.trim().is_empty()).collect(); ls.sort_by_key(|l| l.start_ms);
    for l in &ls {
        let e = speech::estimate(d, l); let who = d.name_of(&l.actor_id);
        if e.over_ms > 0 {
            let mut i = issue(format!("line-{}", l.id), "warn", "line", "lines", format!("{who}这句来不及说完，超出 {:.1} 秒", e.over_ms as f64 / 1000.0), format!("{} {}，{}约 {:.1} 秒，对白窗口 {} 秒。原句不会自动删改。", e.units, e.unit, if e.measured { "试听实测" } else { "估算" }, e.ms as f64 / 1000.0, sec(e.window_ms)));
            let set = |f: &dyn Fn(&mut Line)| { let mut n = d.lines.clone(); f(n.iter_mut().find(|x| x.id == l.id).unwrap()); json!({"lines": n}) };
            let limit = ls.iter().filter(|o| o.id != l.id && o.start_ms >= l.end_ms).map(|o| o.start_ms).min().unwrap_or(d.duration_ms);
            if l.start_ms + e.ms <= limit { i.options.push(Opt { label: "延长对白窗口".into(), hint: format!("到 {} 秒", sec(l.start_ms + e.ms)), preview: "原句不变，窗口延长到说完为止".into(), patch: set(&|x| x.end_ms = l.start_ms + e.ms) }) }
            if !l.locked { for s in speech::shorten(&l.text, e.fits_units, &e.lang) { i.options.push(Opt { label: format!("改成“{s}”"), hint: "精简建议".into(), preview: s.clone(), patch: set(&|x| x.text = s.clone()) }) } }
            // 后半句放到下一镜
            if let (Some(p), Some(next)) = (l.text.char_indices().filter(|c| "，,；".contains(c.1)).map(|c| c.0).nth(0), d.shots.iter().find(|s| s.start_ms >= l.end_ms)) {
                let (a, b) = (l.text[..p].to_string() + "。", l.text[p..].trim_start_matches(['，', ',', '；']).to_string());
                let mut n = d.lines.clone(); let x = n.iter_mut().find(|x| x.id == l.id).unwrap(); x.text = a; let nid = crate::brief::next_id(d.lines.iter().map(|l| l.id.as_str()), "D");
                let mut y = x.clone(); y.id = nid; y.text = b.clone(); y.start_ms = next.start_ms; y.end_ms = next.end_ms.min(next.start_ms + 4000); y.audio.clear(); y.audio_ms = 0; n.push(y);
                i.options.push(Opt { label: "后半句放到下一镜".into(), hint: next.title.clone(), preview: format!("下一镜说“{b}”"), patch: json!({"lines": n}) });
            }
            v.push(i);
        }
        if l.start_ms < 0 || l.end_ms > d.duration_ms || l.end_ms <= l.start_ms { v.push(issue(format!("line-range-{}", l.id), "block", "line", "lines", format!("{who}这句的起止时间不在片长内"), format!("现在是 {} 至 {} 秒。", sec(l.start_ms), sec(l.end_ms)))) }
    }
    for w in ls.windows(2) { if w[1].start_ms < w[0].end_ms { v.push(issue(format!("line-overlap-{}", w[1].id), "warn", "line", "lines", format!("{}和{}的两句重叠了", d.name_of(&w[0].actor_id), d.name_of(&w[1].actor_id)), "字幕也会重叠。请错开时间，或确认是有意打断。")) } }
}

fn overrun(d: &Doc, o: &Overrun) -> Issue {
    let gap = o.need_ms - o.have_ms;
    let mut i = issue(format!("over-{}", o.from_ms), "warn", "over", "timing", format!("这 {} 秒预计要拍 {} 秒", sec(o.have_ms), sec(o.need_ms)), format!("第 {} 至 {} 秒超出 {} 秒。确认前不会改动原稿。", sec(o.from_ms), sec(o.to_ms), sec(gap)));
    let inside = |e: &&mut Event| o.events.contains(&e.id);
    // 1. 压缩可变动作：先压不是必须保留的，每个至少留 1 秒
    let mut ev = d.events.clone(); let mut left = gap; let mut words = vec![];
    for keep in [false, true] {
        let mut list: Vec<&mut Event> = ev.iter_mut().filter(inside).filter(|e| e.duration_ms == 0 && e.must_keep == keep).collect();
        list.sort_by_key(|e| std::cmp::Reverse(e.est_ms));
        for e in list { let cut = (e.est_ms - 1000).min(left).max(0); if cut > 0 { words.push(format!("{}从 {} 秒缩至 {} 秒", short(&e.text, 8), sec(e.est_ms), sec(e.est_ms - cut))); e.est_ms -= cut; left -= cut } }
    }
    if left <= 0 { i.options.push(Opt { label: "合并重复动作".into(), hint: words.first().cloned().unwrap_or_default(), preview: words.join("；"), patch: json!({"events": ev}) }) }
    // 2. 向前段借时间
    if o.from_ms > 0 {
        let prev = schedule(&d.events, d.duration_ms).0; let mut ev = d.events.clone();
        let spare: i64 = d.events.iter().zip(&prev).filter(|(_, t)| t.1 <= o.from_ms).map(|(e, t)| if e.duration_ms > 0 { 0 } else { (t.1 - t.0 - 1000).max(0) }).sum();
        if let Some(first) = ev.iter_mut().find(|e| o.events.contains(&e.id) && e.at_ms == o.from_ms) && spare >= gap { first.at_ms -= gap; let id = first.id.clone(); let cons: Vec<Constraint> = d.constraints.iter().cloned().map(|mut c| { if c.event_id == id && c.kind == "at" { c.ms -= gap } c }).collect();
            i.options.push(Opt { label: "提前开始这一段".into(), hint: format!("需从前段腾出 {} 秒", sec(gap)), preview: format!("改为第 {} 秒开始", sec(o.from_ms - gap)), patch: json!({"events": ev, "constraints": cons}) }) }
    }
    // 3. 后移下一个转折（需要解除锁定）
    if let Some(next) = d.events.iter().find(|e| e.at_ms == o.to_ms) { if o.to_ms + gap < d.duration_ms {
        let mut ev = d.events.clone(); ev.iter_mut().find(|e| e.id == next.id).unwrap().at_ms += gap;
        let cons: Vec<Constraint> = d.constraints.iter().cloned().map(|mut c| { if c.event_id == next.id && c.kind == "at" { c.ms += gap } c }).collect();
        i.options.push(Opt { label: "重排转折时间".into(), hint: format!("需解除第 {} 秒锁定", sec(o.to_ms)), preview: format!("转折改到第 {} 秒", sec(o.to_ms + gap)), patch: json!({"events": ev, "constraints": cons}) });
    } }
    i
}

// ---------------------------------------------------------------- 创作要求与镜头稿
/// 影响画面和费用的内容指纹；聊天记录、界面位置和剪辑不算
pub fn fingerprint(d: &Doc) -> String {
    let mut c = d.clone();
    c.chat.clear(); c.timeline.clear(); c.audio = AudioMix::default(); c.last_step.clear(); c.last_device.clear(); c.title.clear(); c.model.clear(); c.prompts = Prompts::default(); c.brief = Brief::default(); c.parse.clear(); c.raw.clear(); c.output.clear(); c.segmented = false; c.facts.retain(|f| f.status == "confirmed");
    for l in &mut c.lines { l.heard = false; l.audio.clear(); l.audio_ms = 0; l.audio_for.clear() }
    for s in &mut c.shots { s.still_prev.clear(); s.still_ok = false }
    let mut h = Sha256::new(); h.update(serde_json::to_vec(&c).unwrap()); h.update(&d.prompts.edited);
    h.finalize().iter().take(12).map(|b| format!("{b:02x}")).collect()
}
/// 不含文字稿本身的内容指纹：判断分镜在改写文字稿、确认要求之后有没有变
pub fn content(d: &Doc) -> String { if d.prompts.edited.is_empty() { fingerprint(d) } else { fingerprint(&Doc { prompts: Prompts::default(), ..d.clone() }) } }
fn head(d: &Doc) -> String {
    let a = match d.aspect.as_str() { "9:16" => "竖屏 9:16", "1:1" => "方形 1:1", _ => "横屏 16:9" };
    let mix = if d.medium == "mix" { format!("人物用{}，场景用{}，特效用{}。", or(&d.mix.people, "真人"), or(&d.mix.scene, "手绘"), or(&d.mix.fx, "手绘")) } else { String::new() };
    let ty = if d.video_type == "custom" { or(&d.custom_type, "短片") } else { lexicon::name_of("types", &d.video_type) };
    let parts = [format!("拍一部 {} 秒的{}", sec(d.duration_ms), or(&ty, "影片")), lexicon::words_of("mediums", &d.medium), lexicon::words_of("styles", &d.style_id), a.into(), if d.one_take { "一镜到底，全程不出现切点" } else { "可切镜" }.into()];
    format!("{}。{mix}", parts.into_iter().filter(|x| !x.is_empty()).collect::<Vec<_>>().join("，"))
}
fn actor_line(d: &Doc, a: &Actor, scene: &str) -> String {
    let look = d.look_for(a, scene).map(|l| or(&l.desc, &l.name)).unwrap_or_default();
    let props: Vec<String> = d.props.iter().filter(|p| p.owner == a.id).map(|p| p.name.clone()).collect();
    let mut p = vec![];
    for x in [&a.relation, &a.features, &look, &a.ability] { if !x.is_empty() && !p.contains(x) { p.push(x.clone()) } }
    if !a.traits.is_empty() { p.push(a.traits.iter().map(|t| t.name.clone()).collect::<Vec<_>>().join("、")) }
    if !a.weapon.is_empty() { p.push(format!("持{}{}", a.weapon, if a.weapon_follows { "，兵器始终归本人" } else { "" })) }
    if !props.is_empty() && props != [a.weapon.clone()] { p.push(format!("{}始终由{}拿着", props.join("、"), a.name)) }
    format!("{}：{}", a.name, if p.is_empty() { "外形待定".into() } else { p.join("；") })
}
pub fn brief(d: &Doc) -> String {
    let mut o = vec![format!("【成片与画风】\n{}", head(d))];
    let first = d.scenes.first().map(|s| s.id.clone()).unwrap_or_default();
    if !d.actors.is_empty() { o.push(format!("【角色与道具】\n{}", d.actors.iter().map(|a| { let mut s = actor_line(d, a, &first); if !a.stance.is_empty() { s += &format!("；立场：{}", a.stance) } if !a.behavior.is_empty() { s += &format!("。行为：{}", a.behavior) } if !a.bottom_line.is_empty() { s += &format!("。底线：{}", a.bottom_line) } s }).collect::<Vec<_>>().join("\n"))) }
    let st = &d.story; let mut story = vec![];
    for (l, x) in [("想做的事", &st.goal), ("阻碍", &st.obstacle), ("低点", &st.low), ("转折", &st.turn), ("最想拍好的瞬间", &st.moment), ("结尾", &st.ending)] { if !x.is_empty() { story.push(format!("{l}：{x}")) } }
    let t = lexicon::item("types", &d.video_type);
    if let Some(m) = d.form.get(&d.video_type) { for f in t["fields"].as_array().into_iter().flatten() { if let Some(x) = m.get(f["k"].as_str().unwrap_or("")).filter(|x| !x.is_empty()) { let s = format!("{}：{x}", f["l"].as_str().unwrap_or("")); if !story.iter().any(|y| y.ends_with(x.as_str())) { story.push(s) } } } if let Some(r) = t["radio"]["k"].as_str().and_then(|k| m.get(k)) { story.push(format!("要求：{r}")) } }
    if let Some(c) = d.checks.get(&d.video_type).filter(|c| !c.is_empty()) { story.push(format!("要做到：{}", c.join("、"))) }
    for f in d.facts.iter().filter(|f| f.status == "confirmed" && !["人物", "地点", "天气", "时间", "结局"].contains(&f.label.as_str())) { story.push(format!("{}：{}", f.label, f.value)) }
    if !story.is_empty() { o.push(format!("【故事与节奏】\n{}", story.join("\n"))) }
    let sc: Vec<String> = d.scenes.iter().filter(|s| !s.place.name.is_empty() || !s.env.is_empty()).map(|s| { let w = place_words(d, s); if w == s.title { w } else { format!("{}：{w}", s.title) } }).collect();
    if !sc.is_empty() { o.push(format!("【场景与环境】\n{}", sc.join("\n"))) }
    if d.lines.iter().any(|l| !l.text.is_empty()) { o.push(format!("【台词与声音】\n{}\n保留以上原词，不增删。", d.lines.iter().filter(|l| !l.text.is_empty()).map(|l| format!("{}用{}{}说：“{}”（{} 至 {} 秒）", d.name_of(&l.actor_id), lang_name(&d.lang_of(l)), if l.tone.is_empty() || l.tone == "自然" { String::new() } else { format!("、{}地", l.tone) }, l.text, sec(l.start_ms), sec(l.end_ms))).collect::<Vec<_>>().join("\n"))) }
    else { o.push("【台词与声音】\n无对白，保留环境声。".into()) }
    o.push(format!("【交给分镜模型】\n按动作列出每镜时码、人物位置、表情、运镜、光线与声音，写出上镜结束和下镜起始的接续关系。{}时长相加必须为 {} 秒。", if d.shots.is_empty() { "各镜".into() } else { format!("{} 镜", d.shots.len()) }, sec(d.duration_ms)));
    o.join("\n\n")
}
pub fn lang_name(l: &str) -> String { let n = lexicon::name_of("dialects", l); if n.is_empty() { lexicon::name_of("langs", l) } else { n } }
/// 地点和环境。故事里说过时间、天气，而这一场没有另外指定，就沿用
pub fn place_words(d: &Doc, s: &Scene) -> String {
    let mut p: Vec<String> = [&s.place.name, &s.place.desc, &s.place.note].iter().filter(|x| !x.is_empty()).map(|x| x.to_string()).collect();
    p.extend(s.env.iter().filter(|e| e.name != s.place.name).map(|e| e.text.clone())); p.dedup();
    for (label, cat) in [("时间", "env.time"), ("天气", "env.weather")] { if let Some(f) = d.facts.iter().find(|f| f.label == label && f.status == "confirmed" && !f.value.is_empty()) && !p.is_empty() && !s.env.iter().any(|e| e.id.starts_with(cat)) && !p.iter().any(|x| x.contains(&f.value)) { p.push(f.value.clone()) } }
    p.join("，")
}
/// 到这一场为止，角色已经发生的变化（认出恩人之前不会提前改口）
pub fn state_at(d: &Doc, actor: &str, scene_id: &str) -> String {
    let here = d.scenes.iter().position(|s| s.id == scene_id).unwrap_or(0); let mut st = String::new(); let mut future = None;
    for (i, s) in d.scenes.iter().enumerate() { for c in s.changes.iter().filter(|c| c.actor_id == actor) {
        if i < here { st = c.after.clone() } else if i == here { st = format!("{}；{}之后，{}", c.before, c.event, c.after) } else if future.is_none() { future = Some(c.before.clone()) }
    } }
    if st.is_empty() { future.unwrap_or_default() } else { st }
}
#[derive(Serialize, Clone, Debug)]
pub struct ShotPrompt { pub id: String, pub n: usize, pub title: String, pub start_ms: i64, pub end_ms: i64, pub text: String, pub single: String }

fn shot_body(d: &Doc, i: usize, zero: i64) -> String {
    let s = &d.shots[i]; let r = |ms: i64| sec(ms - zero);
    let sc = d.scene(&s.scene_id); let mut o = vec![];
    let who: Vec<String> = s.actors.iter().filter_map(|a| d.actor(a)).map(|a| { let l = d.look_for(a, &s.scene_id).map(|l| or(&l.desc, &l.name)).unwrap_or_default(); let mut t = a.name.clone(); if !l.is_empty() { t += &format!("（{l}）") } else if !a.features.is_empty() { t += &format!("（{}）", a.features) } let st = state_at(d, &a.id, &s.scene_id); if !st.is_empty() { t += &format!("，此时{st}") } t }).collect();
    if i == 0 { for a in s.actors.iter().filter_map(|a| d.actor(a)).filter(|a| !a.position.is_empty()) { o.push(format!("{}在画面{}{}{}{}。", a.name, a.position, if a.distance.is_empty() { String::new() } else { format!("，{}", a.distance) }, if a.facing.is_empty() { String::new() } else { format!("，{}", a.facing) }, if a.scale.is_empty() { String::new() } else { format!("，{}", a.scale) })) } }
    if !who.is_empty() { o.push(format!("出镜：{}。", who.join("、"))) }
    let mut act = s.action.clone();
    for p in s.picks.iter().filter(|p| !p.id.starts_with("cam.")) { if act.contains(&p.text) { continue } act = format!("{}。{}", act.trim_end_matches('。'), p.text) }
    o.push(format!("{}。", act.trim_end_matches('。')));
    for a in &s.acting { let w: Vec<String> = a.picks.iter().map(|p| p.text.clone()).collect(); if !w.is_empty() || !a.note.is_empty() { o.push(format!("{}的表演{}：{}{}。", d.name_of(&a.actor_id), if a.strength.is_empty() { String::new() } else { format!("（幅度{}）", a.strength) }, w.join("，再"), if a.note.is_empty() { String::new() } else { format!("{}{}", if w.is_empty() { "" } else { "；" }, a.note) })) } }
    if !s.note.is_empty() { o.push(format!("要求：{}。", s.note.trim_end_matches('。'))) }
    let cam: Vec<String> = std::iter::once(s.camera.clone()).chain(s.picks.iter().filter(|p| p.id.starts_with("cam.")).map(|p| p.text.clone())).filter(|x| !x.is_empty()).collect();
    if !cam.is_empty() { o.push(format!("镜头：{}。", cam.join("；"))) }
    if d.one_take { o.push("本片一镜到底，这里不切镜，运动接续上一段。".into()) }
    let light = if s.light.is_empty() { sc.map(|x| x.env.iter().filter(|e| e.id.starts_with("env.light")).map(|e| e.text.clone()).collect::<Vec<_>>().join("，")).unwrap_or_default() } else { s.light.clone() };
    if !light.is_empty() { o.push(format!("光线：{light}。")) }
    for l in d.lines.iter().filter(|l| !l.text.is_empty() && l.start_ms >= s.start_ms && l.start_ms < s.end_ms) { o.push(format!("{} 至 {} 秒，{}用{}{}说：“{}”", r(l.start_ms), r(l.end_ms), d.name_of(&l.actor_id), lang_name(&d.lang_of(l)), if l.tone.is_empty() || l.tone == "自然" { String::new() } else { format!("{}地", l.tone) }, l.text)) }
    if !s.sound.is_empty() { o.push(format!("声音：{}。", s.sound)) }
    o.push(format!("接下一镜：{}。", or(&s.state_out, "画面收住")));
    o.join("\n")
}
pub fn prompts(d: &Doc) -> (Vec<ShotPrompt>, String) {
    let mut list = vec![];
    for (i, s) in d.shots.iter().enumerate() {
        let len = s.end_ms - s.start_ms; let sc = d.scene(&s.scene_id);
        let place = sc.map(|s| place_words(d, s)).unwrap_or_default();
        let (text, single) = if s.prompt.is_empty() {
            (format!("镜头 {:02}　{}\n{} 至 {}，共 {} 秒\n{}{}", i + 1, s.title, tc(s.start_ms), tc(s.end_ms), sec(len), if s.state_in.is_empty() { String::new() } else { format!("开场衔接：{}。\n", s.state_in) }, shot_body(d, i, 0)),
             format!("{}\n场景：{}\n入场状态：{}\n0 至 {} 秒\n{}", head(&Doc { duration_ms: len, ..d.clone() }), or(&place, "未指定"), or(&s.state_in, "本镜为开场"), sec(len), shot_body(d, i, s.start_ms)))
        } else { let t = format!("镜头 {:02}　{}\n{} 至 {}，共 {} 秒\n{}", i + 1, s.title, tc(s.start_ms), tc(s.end_ms), sec(len), s.prompt); (t, format!("入场状态：{}\n0 至 {} 秒\n{}", or(&s.state_in, "本镜为开场"), sec(len), s.prompt)) };
        list.push(ShotPrompt { id: s.id.clone(), n: i + 1, title: s.title.clone(), start_ms: s.start_ms, end_ms: s.end_ms, text, single });
    }
    let actors = d.actors.iter().map(|a| actor_line(d, a, &d.scenes.first().map(|s| s.id.clone()).unwrap_or_default())).collect::<Vec<_>>().join("\n");
    let places = d.scenes.iter().map(|s| place_words(d, s)).filter(|p| !p.is_empty()).collect::<std::collections::BTreeSet<_>>().into_iter().collect::<Vec<_>>().join("\n");
    let mut full = vec![format!("{}{}", head(d), if d.platform.is_empty() { String::new() } else { format!("目标工具：{}。", d.platform) })];
    if !actors.is_empty() { full.push(format!("角色\n{actors}")) }
    if !places.is_empty() { full.push(format!("场景\n{places}")) }
    full.extend(list.iter().map(|p| p.text.clone()));
    full.push(format!("总计 {} 秒，{} 镜，时间连续。{}", sec(d.duration_ms), list.len(), if d.lines.iter().all(|l| l.text.is_empty()) { "不加对白。" } else { "台词保留原词。" }));
    let full = full.join("\n\n");
    (list, if d.prompts.edited.is_empty() { full } else { d.prompts.edited.clone() })
}

/// 改一处会影响哪些镜头（PPT 64 页）
pub fn impact(d: &Doc, kind: &str, id: &str, scene_id: &str) -> Value {
    let n = |f: &dyn Fn(&Shot) -> bool| -> Vec<usize> { d.shots.iter().enumerate().filter(|(_, s)| f(s)).map(|(i, _)| i + 1).collect() };
    let all: Vec<usize> = (1..=d.shots.len()).collect();
    let after = |s: &Shot| { let p = |x: &str| d.scenes.iter().position(|s| s.id == x); scene_id.is_empty() || p(&s.scene_id) >= p(scene_id) };
    let (update, review, keep) = match kind {
        "look" => (format!("{}的定妆图和提示词", d.name_of(id)), n(&|s| s.actors.iter().any(|a| a == id) && after(s)), "对白、音色、场景和时长"),
        "actor" => (format!("{}的人物设定", d.name_of(id)), n(&|s| s.actors.iter().any(|a| a == id) && after(s)), "造型、场景和时长"),
        "scene" => ("本场的场景图和提示词".into(), n(&|s| s.scene_id == id), "已锁定的服装和台词"),
        "line" => { let l = d.lines.iter().find(|l| l.id == id); ("这句台词的配音和字幕".into(), n(&|s| l.is_some_and(|l| l.start_ms < s.end_ms && l.end_ms > s.start_ms)), "其他台词、画面和造型") }
        "subtitle" => ("字幕轨和相关导出文件".into(), vec![], "画面、配音和时长"),
        _ => ("全片画面和提示词".into(), all.clone(), "人物关系、台词和时长"),
    };
    let reuse: Vec<usize> = all.into_iter().filter(|x| !review.contains(x)).collect();
    json!({"update": update, "review": review, "reuse": reuse, "keep": keep})
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::brief::{tests::*, FIG1, FIG2};
    fn film(ms: i64) -> Doc { let mut d = Doc::blank(); d.video_type = "film".into(); d.medium = "live".into(); d.style_id = "hollywood".into(); d.duration_ms = ms; d.actors = vec![Actor { id: "C01".into(), name: "林川".into(), ..Default::default() }, Actor { id: "C02".into(), name: "阿禾".into(), ..Default::default() }]; (d.scenes, d.shots) = propose(&d); d }
    #[test]
    fn short_and_long_structures() {
        let d = film(45000);
        assert_eq!(d.shots.iter().map(|s| (s.end_ms - s.start_ms) / 1000).collect::<Vec<_>>(), [6, 7, 7, 6, 9, 10]);
        assert!(check(&d).iter().all(|i| i.level != "block"), "{:?}", check(&d));
        let d = film(180000);
        assert_eq!(d.scenes.iter().map(|s| (s.end_ms - s.start_ms) / 1000).collect::<Vec<_>>(), [18, 32, 30, 25, 45, 30]);
        for ms in [30000, 60000, 7500, 95000] { let d = film(ms); assert_eq!(d.shots.last().unwrap().end_ms, ms); assert!(!check(&d).iter().any(|i| i.kind == "time")) }
    }
    #[test]
    fn c4_c5_c6_schedules() {
        for (t, anchor) in [(FIG1, None), (FIG2, Some(20000))] {
            let mut d = load(t); accept_all(&mut d); (d.scenes, d.shots) = propose(&d);
            assert_eq!(d.shots.last().unwrap().end_ms, 45000);
            assert_eq!(d.shots[0].start_ms, 0);
            assert!(d.shots.windows(2).all(|w| w[0].end_ms == w[1].start_ms));
            if let Some(a) = anchor { assert!(d.shots.iter().any(|s| s.start_ms == a && s.action.contains("爆发"))); assert!(d.shots.iter().any(|s| s.end_ms - s.start_ms == 2000 && s.action.contains("来回打斗"))) }
            let (list, full) = prompts(&d); assert_eq!(list.len(), d.shots.len()); assert!(full.contains("总计 45 秒"));
        }
    }
    #[test]
    fn c5_extra_chase_keeps_twenty_seconds() {
        let ev = |id: &str, at: i64, est: i64| Event { id: id.into(), text: id.into(), at_ms: at, est_ms: est, ..Default::default() };
        let mut d = Doc::blank(); d.video_type = "action".into();
        d.events = vec![ev("前段", -1, 12000), ev("踢击", 12000, 3000), ev("重拳", -1, 3000), ev("追击", -1, 4000), ev("爆发", 20000, 25000)];
        d.events[1].must_keep = true; d.events[2].must_keep = true;
        let i = check(&d).into_iter().find(|i| i.kind == "over").unwrap();
        assert_eq!(i.title, "这 8 秒预计要拍 10 秒");
        assert_eq!(i.options[0].preview, "追击从 4 秒缩至 2 秒");
        assert_eq!(i.options.len(), 3);
        d.events = serde_json::from_value(i.options[0].patch["events"].clone()).unwrap();
        let (t, o) = schedule(&d.events, 45000); assert!(o.is_empty()); assert_eq!(t[4], (20000, 45000));
    }
    #[test]
    fn a4_cut_conflict_offers_choices_without_editing() {
        let mut d = film(180000); d.scenes[1].picks = vec![lexicon::pick("快速切镜"), lexicon::pick("一镜到底")];
        let before = d.clone(); let i = check(&d).into_iter().find(|i| i.kind == "conflict").unwrap();
        assert_eq!(i.options.len(), 3); assert_eq!(d, before);
        d.scenes = serde_json::from_value(i.options[0].patch["scenes"].clone()).unwrap();
        assert!(d.scenes[1].picks.iter().any(|p| p.name == "高速跟拍") && !check(&d).iter().any(|i| i.kind == "conflict"));
        // 分在不同场次就不打断
        let mut d = before; d.scenes[1].picks = vec![lexicon::pick("快速切镜")]; d.scenes[2].picks = vec![lexicon::pick("一镜到底")];
        assert!(!check(&d).iter().any(|i| i.kind == "conflict"));
    }
    #[test]
    fn c3_recognition_from_scene_four() {
        let mut d = film(180000); d.actors[0].stance = "反派".into(); d.actors[0].traits = vec![lexicon::pick("重情")];
        d.scenes[3].changes = vec![Change { id: "X1".into(), actor_id: "C01".into(), before: "还没认出恩人".into(), event: "听到对方的声音".into(), after: "认出恩人，收招改为防守".into() }];
        assert_eq!(state_at(&d, "C01", "S02"), "还没认出恩人"); assert!(state_at(&d, "C01", "S04").contains("认出恩人")); assert_eq!(state_at(&d, "C01", "S06"), "认出恩人，收招改为防守");
        assert!(brief(&d).contains("立场：反派") && brief(&d).contains("重情"));
    }
    #[test]
    fn style_and_impact() {
        let mut d = film(45000); d.medium = "3d".into(); assert!(check(&d).iter().any(|i| i.id == "style-medium"));
        for s in &mut d.shots { s.actors = vec!["C01".into()] } d.shots[3].actors = vec!["C02".into()];
        let i = impact(&d, "look", "C01", ""); assert_eq!(i["review"], json!([1, 2, 3, 5, 6])); assert_eq!(i["reuse"], json!([4]));
        let a = fingerprint(&d); d.chat.push(Msg::default()); assert_eq!(a, fingerprint(&d)); d.shots[0].action = "x".into(); assert_ne!(a, fingerprint(&d));
    }
}
