//! 项目文档：一部影片的全部可编辑内容。所有端共用同一份，按 seq 做乐观并发，按 id 做三方合并。
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use std::collections::BTreeMap;

macro_rules! model { ($($(#[$m:meta])* $name:ident { $($(#[$fm:meta])* $f:ident : $t:ty),* $(,)? })*) => { $(
    $(#[$m])* #[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)] #[serde(default)]
    pub struct $name { $($(#[$fm])* pub $f: $t),* }
)* } }

// 后来加的内容，没用到就不写出去：老影片的指纹不变，不会一升级就说“要求改过了”
fn zero(n: &i64) -> bool { *n == 0 }
/// 没用到就不写出去的几栏：存的时候认得它们
pub const LATER: [&str; 8] = ["fit_ms", "goods", "mute", "level", "ask", "words", "talk", "film"];
fn not(b: &bool) -> bool { !*b }
model! {
    Doc {
        title: String, video_type: String, custom_type: String, medium: String, mix: Mix, style_id: String,
        duration_ms: i64, aspect: String, one_take: bool, segmented: bool, output: String, platform: String, resolution: String,
        /// 每个片种各存一份回答；切换片种只换当前使用的那份
        form: BTreeMap<String, BTreeMap<String, String>>, checks: BTreeMap<String, Vec<String>>,
        chat: Vec<Msg>, facts: Vec<Fact>, story: Story,
        actors: Vec<Actor>, props: Vec<Prop>, scenes: Vec<Scene>, shots: Vec<Shot>, lines: Vec<Line>, language: Language,
        raw: Vec<Raw>, parse: Vec<ParseItem>, events: Vec<Event>, constraints: Vec<Constraint>,
        brief: Brief, prompts: Prompts, model: String, timeline: Vec<Clip>, audio: AudioMix,
        parent: String, last_step: String, last_device: String,
        /// 片种交付物（话术、清单、提纲…），每个片种一份；prev 是短剧的上一集
        sheets: BTreeMap<String, String>, prev: String,
        /// 故事只够拍一小段，用户说了“就按这个片长拍”：记下当时的片长，不再提醒
        #[serde(skip_serializing_if = "zero")] fit_ms: i64,
        /// 产品图：带货、产品片里要拍的那件东西长什么样
        #[serde(skip_serializing_if = "String::is_empty")] goods: String,
        /// 故事里写着、但已经从台词里删掉的话：故事原文不动，重排分镜时不再写进画面
        #[serde(skip_serializing_if = "Vec::is_empty")] mute: Vec<String>,
        /// 哪一版：entry 新手版（选几样、写一句故事，一次出片，45 秒以内）、plus 进阶版（2 分钟以内）；空着或 master 是大师版（全部步骤）。以前的片子都是空的
        #[serde(skip_serializing_if = "String::is_empty")] level: String,
        /// 新手版：用户写的故事，原样。下单时和下面几样一起拼成发给模型的文字
        #[serde(skip_serializing_if = "String::is_empty")] ask: String,
        /// 新手版：勾了哪几个画面提示，编号见 catalog.json 的 easy.words
        #[serde(skip_serializing_if = "Vec::is_empty")] words: Vec<String>,
        /// 新手版：有没有台词、说什么
        #[serde(skip_serializing_if = "Talk::unset")] talk: Talk,
        /// 新手版：把哪一次拍的当成片。没挑过就用最新拍好的
        #[serde(skip_serializing_if = "Film::unset")] film: Film,
    }
    Mix { people: String, scene: String, fx: String }
    /// job：挑的那一次；last：挑的时候最新的是哪一次，后来又拍好了新的就用新的。came：另存来的片子，从原片带过来的那一段，在这一份里没有生成记录
    Film { job: String, last: String, #[serde(skip_serializing_if = "String::is_empty")] came: String }
    /// 一行一句，照原样说。选了“没有台词”，写过的先留着，改回来还在
    Talk { on: bool, text: String }
    Msg { id: String, role: String, text: String, options: Vec<String>, picked: String, key: String }
    /// source: user（原话）| pick（勾选）| ai（建议）；status: confirmed | suggested | rejected
    Fact { id: String, label: String, value: String, source: String, status: String, quote: String }
    Story { goal: String, obstacle: String, low: String, turn: String, moment: String, ending: String, ending_title: String, relation: String }
    Look { id: String, name: String, desc: String, asset: String, trial: String }
    /// scope: all | only | from
    Wear { look_id: String, scope: String, scene_id: String }
    Actor {
        id: String, name: String, relation: String, features: String, locked: bool, origin: String, photo: String, consent: bool,
        /// 新手版：这种视频放不下、先收着的人物图，换一种视频还会露出来
        #[serde(skip_serializing_if = "not")] aside: bool,
        /// 以前叫过的名字：改名以后，故事和镜头里写着旧名字的地方还认得出是谁
        #[serde(skip_serializing_if = "Vec::is_empty")] alias: Vec<String>,
        role: String, stance: String, traits: Vec<Pick>, behavior: String, goal: String, worry: String, history: String, bottom_line: String,
        ability: String, looks: Vec<Look>, wear: Vec<Wear>, lang: String, voice: String, position: String, distance: String, facing: String, scale: String, weapon: String,
        weapon_follows: bool, fx_source: String, fx_note: String, keep_injury: bool,
    }
    Prop { id: String, name: String, owner: String, note: String }
    /// 选词时把当时的描述一起存下；词库更新不影响旧项目
    /// by/to：打斗招式由谁出、对谁用
    Pick { id: String, v: i64, name: String, text: String, by: String, to: String, span: String }
    Change { id: String, actor_id: String, before: String, event: String, after: String }
    Knows { id: String, who: String, text: String }
    Place { name: String, desc: String, asset: String, note: String, more: Vec<Detail> }
    /// 一场戏里补充的局部图：门牌、桌面、道具…
    Detail { id: String, asset: String, note: String }
    /// edited：用户亲手改过，重排时保留；planned：排镜头时用的内容，和现在不一样就说明镜头旧了
    Scene { edited: bool, planned: String, id: String, title: String, start_ms: i64, end_ms: i64, purpose: String, event: String, carry: String, place: Place, env: Vec<Pick>, picks: Vec<Pick>, changes: Vec<Change>, knows: Vec<Knows> }
    ActorPick { actor_id: String, picks: Vec<Pick>, note: String, strength: String, cue: String, gaze: String, reply: String }
    Shot {
        id: String, scene_id: String, title: String, start_ms: i64, end_ms: i64, actors: Vec<String>, action: String, camera: String, light: String, sound: String,
        state_in: String, state_out: String, still: String, still_ok: bool, still_prev: Vec<String>, note: String, picks: Vec<Pick>, acting: Vec<ActorPick>, prompt: String, locked: bool, edited: bool,
        /// 故事不够拍满时补的全景、神情、空镜
        #[serde(skip_serializing_if = "not")] filler: bool,
    }
    Line { id: String, actor_id: String, text: String, start_ms: i64, end_ms: i64, lang: String, tone: String, speed: String, locked: bool, audio: String, audio_ms: i64, audio_for: String, original_voice: bool, heard: bool,
        /// voice：这一句单独的音色；off：画外音；from：script 表示由口播稿拆出来
        /// quote：从故事里记下来时的原话；台词改过以后，画面里写着的那句也跟着换
        /// over：有意打断上一句，不算重叠
        voice: String, off: bool, from: String, #[serde(skip_serializing_if = "String::is_empty")] quote: String, #[serde(skip_serializing_if = "not")] over: bool }
    Language { default: String, dialect: String, narrator: String, voice: String, rates: BTreeMap<String, f64> }
    Raw { id: String, text: String }
    /// 解析结果逐条保存，start/end 是原文里的字符位置
    ParseItem { id: String, raw_id: String, group: String, key: String, label: String, value: String, quote: String, start: usize, end: usize, status: String, question: String, options: Vec<String>, suggest: String, actor: String, ms: i64 }
    Event { id: String, actor: String, target: String, text: String, effect: String, result: String, at_ms: i64, duration_ms: i64, est_ms: i64, must_keep: bool, quote: String }
    /// kind: at（某一刻发生）| duration（持续多久）| end（片长）
    Constraint { id: String, kind: String, label: String, ms: i64, event_id: String, locked: bool, quote: String }
    /// from：改写全文的时候，自动整理的那份是什么样（指纹）；后来不一样了，说明改写的是旧的
    Brief { text: String, edited: bool, #[serde(skip_serializing_if = "String::is_empty")] from: String, confirmed_seq: i64, confirmed_version: i64, hash: String, keep_lines: bool }
    Prompts { edited: String, hash: String, confirmed: bool }
    Clip { id: String, title: String, start_ms: i64, end_ms: i64, asset: String, job_id: String, in_ms: i64, out_ms: i64, transition: String, overlap_ms: i64, prev: Vec<String>,
        /// 声音先入：这一段的声音比画面早多少毫秒；fill：片段和成片的画幅不一样时，铺满画面，裁掉多出来的边
        lead_ms: i64, #[serde(skip_serializing_if = "not")] fill: bool }
    AudioMix { source: String, duck: bool, keep_fx: bool, music: String, music_volume: i64, sub_pos: String, sub_check: bool, subs: Vec<Sub>, fx: Vec<Sfx> }
    /// 音效：跟着镜头走，at_ms 从镜头开头算
    Sfx { id: String, shot_id: String, text: String, asset: String, at_ms: i64, volume: i64 }
    Sub { line_id: String, text: String, start_ms: i64, end_ms: i64 }
}

impl Actor {
    /// 穿哪套。没有专门选过的，就是第一套正式的造型，全片都穿它
    pub fn worn(&self) -> Vec<Wear> { if !self.wear.is_empty() { return self.wear.clone() } self.looks.iter().find(|l| l.trial.is_empty()).map(|l| Wear { look_id: l.id.clone(), scope: "all".into(), scene_id: String::new() }).into_iter().collect() }
}
impl Film { fn unset(&self) -> bool { self.job.is_empty() && self.came.is_empty() } }
impl Talk { fn unset(&self) -> bool { !self.on && self.text.is_empty() }
    /// 要说的话，一行一句；选了没有台词的是空的
    pub fn lines(&self) -> Vec<&str> { if self.on { self.text.lines().map(str::trim).filter(|x| !x.is_empty()).collect() } else { vec![] } } }
impl Place { /// 这一处的图：主图在前，后面是补充的
    pub fn pics(&self) -> impl Iterator<Item = &String> { std::iter::once(&self.asset).chain(self.more.iter().map(|m| &m.asset)).filter(|x| !x.is_empty()) } }
impl Doc {
    /// 拿哪张图当这部片的封面：头一张分镜图、场景图、粗剪里的头一段、人物图，有哪样用哪样。新手版拍好了用片子自己的画面，还没拍的用他放的环境图、人物图
    pub fn cover(&self) -> String {
        let cut = || self.timeline.iter().map(|c| &c.asset); if self.level == "entry" { return cut().chain(self.scenes.first().map(|s| &s.place.asset)).chain(self.actors.iter().filter(|a| !a.aside).flat_map(|a| a.looks.iter().map(|l| &l.asset))).find(|x| !x.is_empty()).cloned().unwrap_or_default() }
        self.shots.iter().map(|s| &s.still).chain(self.scenes.iter().map(|s| &s.place.asset)).chain(cut()).chain(self.actors.iter().flat_map(|a| a.looks.iter().map(|l| &l.asset).chain([&a.photo]))).find(|x| !x.is_empty()).cloned().unwrap_or_default()
    }
    pub fn blank() -> Self {
        Doc {
            title: "未命名影片".into(),
            duration_ms: 45000,
            aspect: "16:9".into(),
            resolution: "720p".into(),
            language: Language { default: "zh".into(), dialect: "zh-CN".into(), narrator: "off".into(), ..Default::default() },
            brief: Brief { keep_lines: true, ..Default::default() },
            audio: AudioMix { source: "dub".into(), duck: true, keep_fx: true, music_volume: 35, sub_pos: "bottom".into(), sub_check: true, ..Default::default() },
            ..Default::default()
        }
    }
    pub fn from_value(v: Value) -> Result<Self, serde_json::Error> { serde_json::from_value(v) }
    /// 从库里读出来。以前合并两台设备的改动，会留下场次已经删掉的镜头：分场合计永远对不上片长。归到前一镜那一场
    pub fn read(s: &str) -> Result<Self, serde_json::Error> {
        let mut d: Self = serde_json::from_str(s)?; let mut at = d.scenes.first().map(|s| s.id.clone()).unwrap_or_default();
        for s in &mut d.shots { if at.is_empty() || s.scene_id.is_empty() { continue } if d.scenes.iter().any(|x| x.id == s.scene_id) { at.clone_from(&s.scene_id) } else { s.scene_id.clone_from(&at) } }
        // 新手版以前放的是首帧图、尾帧图，那两格没有了：图挪到环境图那一格，别悄悄丢了
        if d.level == "entry" && s.contains("\"frames\"") && let Some(p) = d.scenes.first_mut().map(|x| &mut x.place).filter(|p| p.asset.is_empty()) { let f = serde_json::from_str::<Value>(s)?["frames"].take(); if let Some(x) = ["first", "last"].iter().filter_map(|k| f[*k].as_str()).find(|x| !x.is_empty()) { p.asset = x.into() } }
        Ok(d)
    }
    pub fn actor(&self, id: &str) -> Option<&Actor> { self.actors.iter().find(|a| a.id == id) }
    pub fn shot(&self, id: &str) -> Option<&Shot> { self.shots.iter().find(|s| s.id == id) }
    pub fn scene(&self, id: &str) -> Option<&Scene> { self.scenes.iter().find(|s| s.id == id) }
    pub fn name_of(&self, id: &str) -> String {
        if id == "narrator" { return "旁白".into() }
        // 编号不给人看，也不写进提示词。没起名的用称呼（“外婆”），再没有就按先后叫
        let Some((i, a)) = self.actors.iter().enumerate().find(|x| x.1.id == id) else { return "某人".into() }; let (n, r) = (a.name.trim(), a.relation.trim());
        if !n.is_empty() { n.into() } else if (1..=6).contains(&r.chars().count()) { r.into() } else { format!("人物{}", i + 1) }
    }
    /// 某场戏里这个角色穿哪套：仅本场 > 最近的“从本场起” > 全片
    pub fn look_for(&self, a: &Actor, scene_id: &str) -> Option<Look> { let worn = a.worn();
        let order = |id: &str| self.scenes.iter().position(|s| s.id == id);
        let here = order(scene_id);
        let pick = worn.iter().rev().find(|w| w.scope == "only" && w.scene_id == scene_id).or_else(|| {
            worn.iter().filter(|w| w.scope == "from" && order(&w.scene_id).zip(here).is_some_and(|(s, h)| s <= h)).max_by_key(|w| order(&w.scene_id))
        }).or_else(|| worn.iter().rev().find(|w| w.scope == "all"));
        pick.and_then(|w| a.looks.iter().find(|l| l.id == w.look_id)).cloned()
    }
    /// 这一句实际用的语言：单句 > 角色 > 全片
    pub fn lang_of(&self, l: &Line) -> String {
        let base = if self.language.default == "zh" { self.language.dialect.clone() } else { self.language.default.clone() };
        [l.lang.clone(), self.actor(&l.actor_id).map(|a| a.lang.clone()).unwrap_or_default(), base].into_iter().find(|s| !s.is_empty()).unwrap_or_else(|| "zh-CN".into())
    }
}

/// 台词改了：字幕里存着的字和改之前的台词一样，就是没有亲手改过，清空它，照旧跟着台词走
pub fn own_subs(was: &Doc, d: &mut Doc) { if was.lines != d.lines { for s in &mut d.audio.subs { if was.lines.iter().any(|l| l.id == s.line_id && l.text.trim() == s.text.trim()) { s.text.clear() } } } }
/// 改了名字的人，旧名字留着：故事和镜头里写的还是旧的，不留就会当成另一个人。现在是别人名字的，不留
pub fn keep_names(was: &[Actor], d: &mut Doc) {
    let mut text: Option<String> = None;
    for i in 0..d.actors.len() {
        let Some(o) = was.iter().find(|o| o.id == d.actors[i].id) else { continue }; let (old, new) = (o.name.trim(), d.actors[i].name.trim().to_string()); let mut l = o.alias.clone(); for x in &d.actors[i].alias { if !l.contains(x) { l.push(x.clone()) } }
        // 一个字的名字到处都是，只认“我”“猫”这几种本来就这么叫的
        if old != new && !l.iter().any(|x| x == old) && (old.chars().count() > 1 || ["我", "猫", "狗", "爸", "妈", "爷", "奶", "熊", "兔"].contains(&old)) {
            let t = text.get_or_insert_with(|| serde_json::to_string(&Doc { actors: vec![], chat: vec![], ..d.clone() }).unwrap_or_default()); if t.contains(old) { l.push(old.into()) }
        }
        l.retain(|x| *x != new && !d.actors.iter().enumerate().any(|(j, a)| j != i && a.name.trim() == x)); d.actors[i].alias = l;
    }
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Conflict { pub path: String, pub base: Value, pub server: Value, pub mine: Value }

/// 有编号、编号也不重的，才一条条合
fn by_id(v: &Value) -> Option<Vec<(&str, &Value)>> {
    let l: Vec<(&str, &Value)> = v.as_array()?.iter().map(|x| Some((x.get("id")?.as_str().filter(|s| !s.is_empty())?, x))).collect::<Option<_>>()?;
    let mut ids: Vec<&str> = l.iter().map(|x| x.0).collect(); ids.sort_unstable(); ids.windows(2).all(|w| w[0] != w[1]).then_some(l)
}

/// 先后（原来的、服务器的、我的编号）。两边各挪过的都算数：哪一边把后面的挪到了前面，合完也在前面，其余的照原来的先后。加一条、删一条不算挪；各自新加的，跟在它那边前一条的后面
fn queue<'a>(o: &[&'a str], s: &[&'a str], m: &[&'a str]) -> Vec<&'a str> {
    let at = [m, s].map(|l| l.iter().enumerate().map(|(i, x)| (*x, i)).collect::<BTreeMap<_, _>>());
    let (mut rest, mut all): (Vec<&str>, Vec<&str>) = (o.iter().copied().filter(|x| at.iter().any(|p| p.contains_key(x))).collect(), vec![]);
    let moved: Vec<_> = at.iter().filter(|p| !rest.iter().filter_map(|x| p.get(x)).is_sorted()).collect();
    while !moved.is_empty() && !rest.is_empty() {
        let first = |i: &usize| !rest[i + 1..].iter().any(|y| moved.iter().any(|p| p.get(y).zip(p.get(rest[*i])).is_some_and(|(a, b)| a < b)));
        let i = (0..rest.len()).find(first).unwrap_or(0); all.push(rest.remove(i))
    }
    all.append(&mut rest);
    for l in [s, m] { for (i, id) in l.iter().enumerate() { if !all.contains(id) { let at = l[..i].iter().rev().find_map(|p| all.iter().position(|x| x == p)).map_or(0, |n| n + 1); all.insert(at, id) } } } all
}

/// 一处一处合。两边动了同一处：pick 里选过的照选的，没选过的记进 out
fn blend(base: &Value, server: &Value, mine: &Value, path: &str, pick: &Value, out: &mut Vec<Conflict>) -> Value {
    match pick[path].as_str() { Some("mine") => return mine.clone(), Some("server") => return server.clone(), _ => {} }
    // 只有一边动过，用不着往下看；里面有选过的，还得一处处看下去
    let one = if mine == base || mine == server { Some(server) } else if server == base { Some(mine) } else { None };
    if let Some(v) = one && !pick.as_object().is_some_and(|m| m.keys().any(|k| k.strip_prefix(path).is_some_and(|k| k.starts_with('/')))) { return v.clone() }
    // 原来是空的一张表（故事表单还没填过），两边各填了几栏：一栏一栏合。有编号的是整条，两边各加了一条，不混在一起
    let none = Value::Object(Map::new()); let base = if base.is_null() && server["id"].is_null() && mine["id"].is_null() { &none } else { base };
    if let (Some(b), Some(s), Some(m)) = (base.as_object(), server.as_object(), mine.as_object()) {
        let mut r = Map::new();
        for k in s.keys().chain(m.keys().filter(|k| !s.contains_key(*k))) {
            let n = Value::Null;
            let v = blend(b.get(k).unwrap_or(&n), s.get(k).unwrap_or(&n), m.get(k).unwrap_or(&n), &format!("{path}/{k}"), pick, out);
            if !v.is_null() { r.insert(k.clone(), v); }
        }
        // 确认只对看过的那一张算数：一边确认了旧图，一边换上了新图，新图还没有人确认过
        if r.get("still_ok") == Some(&Value::Bool(true)) && ![s, m].iter().any(|x| x.get("still_ok") == Some(&Value::Bool(true)) && x.get("still") == r.get("still")) { r.insert("still_ok".into(), false.into()); }
        return Value::Object(r);
    }
    if let (Some(b), Some(s), Some(m)) = (by_id(base), by_id(server), by_id(mine)) {
        let get = |l: &[(&str, &Value)], id: &str| l.iter().find(|x| x.0 == id).map(|x| x.1.clone()).unwrap_or(Value::Null);
        let [bi, si, mi] = [&b, &s, &m].map(|l| l.iter().map(|x| x.0).collect::<Vec<_>>());
        let list = queue(&bi, &si, &mi).into_iter().filter_map(|id| {
            let v = blend(&get(&b, id), &get(&s, id), &get(&m, id), &format!("{path}/{id}"), pick, out);
            (!v.is_null()).then_some(v)
        }).collect();
        return Value::Array(list);
    }
    if let Some(v) = one { return v.clone() }
    out.push(Conflict { path: path.into(), base: base.clone(), server: server.clone(), mine: mine.clone() });
    server.clone()
}

// 起止时间是照先后和长短推出来的。两边各动过一处（一边加了一镜，一边改了长短），照起止时间去合会留下空当、叠在一起。
// 所以先换成“多长”（len）和“在哪一镜的第几毫秒”（pos），合完再照先后排回去。网页上（core.js）有同样的一份
/// 开场接着上一镜的结尾，没有另写
const AUTO: &str = "\0";
fn ms(v: &Value, k: &str) -> i64 { v[k].as_i64().or_else(|| v[k].as_f64().map(|x| x.round() as i64)).unwrap_or(0) }
fn long(v: &Value) -> i64 { ms(v, "end_ms") - ms(v, "start_ms") }
fn list<'a>(d: &'a Value, k: &str) -> &'a [Value] { d[k].as_array().map_or(&[], Vec::as_slice) }
fn nth(l: &[Value], id: &Value) -> Option<usize> { l.iter().position(|x| x["id"] == *id) }
fn end_of(l: &[Value]) -> i64 { l.last().map_or(0, |x| ms(x, "end_ms")) }
/// 第 t 毫秒是哪一镜的第几毫秒，往后这一镜还剩多久。在所有镜头后面的从片尾算起
fn spot(l: &[Value], t: i64) -> Value {
    match l.iter().find(|s| ms(s, "start_ms") <= t && t < ms(s, "end_ms")) { Some(s) => json!([s["id"], t - ms(s, "start_ms"), ms(s, "end_ms") - t]), None if !l.is_empty() && t >= end_of(l) => json!([">", t - end_of(l)]), None => json!(["", t]) }
}
/// 反过来。那一镜已经不在了，就从它前面还在的那一镜的末尾算起，先后看 from
fn land(l: &[Value], pos: &Value, from: &[&[Value]]) -> i64 {
    let (id, by) = (&pos[0], pos[1].as_i64().unwrap_or(0));
    match id.as_str() { None | Some("") => return by, Some(">") => return end_of(l) + by, _ => {} }
    if let Some(i) = nth(l, id) { return ms(&l[i], "start_ms") + by }
    let before = from.iter().find_map(|o| nth(o, id).map(|i| &o[..i])).unwrap_or(&[]);
    before.iter().rev().find_map(|x| nth(l, &x["id"])).map_or(0, |i| ms(&l[i], "end_ms")) + by
}
/// 一镜里的几句台词（照先后排好，[从第几毫秒说起, 说起以后这一镜还剩多久, 多长]），这一镜变成 now 这么长以后各从哪里说起。放得下的不动；变短了、末尾说不完的往前让；让到头还说不完，就从头一句接一句说；连开口都轮不到的，按比例挤在里面
pub fn pack(l: &[[i64; 3]], now: i64) -> Vec<i64> {
    let (mut out, mut end) = (vec![0; l.len()], now);
    for (i, &[by, room, len]) in l.iter().enumerate().rev() { end = by.min(end - len.min(room).min(l.get(i + 1).map_or(room, |n| n[0] - by))); out[i] = end }
    let Some(&a) = out.first().filter(|x| **x < 0) else { return out }; for x in &mut out { *x -= a }
    if out[l.len() - 1] < now { out } else { l.iter().map(|&[by, room, _]| by * now / (by + room) / 100 * 100).collect() }
}
/// 每句台词从第几毫秒说起。l：在哪里（pos）、多长
fn seats(l: &[(Value, i64)], shots: &[Value], from: &[&[Value]]) -> Vec<i64> {
    let mut to: Vec<i64> = l.iter().map(|x| land(shots, &x.0, from).max(0)).collect(); let n = |x: &(Value, i64), k: usize| x.0[k].as_i64().unwrap_or(0);
    for s in shots { let mut own: Vec<usize> = (0..l.len()).filter(|&i| l[i].0[0] == s["id"]).collect(); own.sort_by_key(|&i| n(&l[i], 1)); for (&i, t) in own.iter().zip(pack(&own.iter().map(|&i| [n(&l[i], 1), n(&l[i], 2), l[i].1]).collect::<Vec<_>>(), long(s))) { to[i] = ms(s, "start_ms") + t } } to
}
/// 换成“多长”“在哪里”。o 是两边都从它改起的那一份：跟着镜头挪的台词不算动过
fn loosen(x: &Value, o: &Value) -> Value {
    let (now, was, mut r) = (list(x, "shots"), list(o, "shots"), x.clone()); let old: Vec<(Value, i64)> = list(o, "lines").iter().map(|l| (spot(was, ms(l, "start_ms")), long(l))).collect(); let to = seats(&old, now, &[was]);
    let mut each = |k: &str, f: &dyn Fn(usize, &Value, &mut Map<String, Value>)| for (i, v) in r.get_mut(k).and_then(Value::as_array_mut).into_iter().flatten().enumerate() { if let Some(m) = v.as_object_mut() { m.remove("start_ms"); m.remove("end_ms"); f(i, &list(x, k)[i], m) } };
    each("shots", &|i, v, m| { m.insert("len".into(), long(v).into()); if v["state_in"].as_str().unwrap_or("") == (if i > 0 { now[i - 1]["state_out"].as_str().unwrap_or("") } else { "" }) { m.insert("state_in".into(), AUTO.into()); } });
    each("scenes", &|_, v, m| { let old = nth(list(o, "scenes"), &v["id"]).filter(|_| now.iter().any(|s| s["scene_id"] == v["id"])); m.insert("len".into(), long(old.map_or(v, |i| &list(o, "scenes")[i])).into()); });
    each("lines", &|_, v, m| {
        let at = nth(list(o, "lines"), &v["id"]).filter(|&i| ms(v, "start_ms") == to[i]).map(|i| old[i].0.clone());
        m.insert("pos".into(), at.unwrap_or_else(|| spot(now, ms(v, "start_ms")))); m.insert("len".into(), long(v).into());
    });
    r
}
/// 照先后和长短排回起止时间
fn lay(mut r: Value, from: [&Value; 3]) -> Value {
    let (mut scenes, mut shots, mut lines) = (list(&r, "scenes").to_vec(), list(&r, "shots").to_vec(), list(&r, "lines").to_vec());
    // 一边删了这一场，另一边正好往里加了一镜：这一场留着，放在留着它的那一边的位置上
    for s in &shots {
        let id = &s["scene_id"]; if id.as_str().is_none_or(str::is_empty) || nth(&scenes, id).is_some() { continue }
        let Some((l, i)) = from.iter().rev().find_map(|d| nth(list(d, "scenes"), id).map(|i| (list(d, "scenes"), i))) else { continue };
        let at = l[..i].iter().rev().find_map(|x| nth(&scenes, &x["id"])).map_or(0, |p| p + 1); scenes.insert(at, l[i].clone())
    }
    // 同一场的镜头挨在一起，照场次的先后；本来就不是这样排的不动
    let place = |l: &[Value], s: &Value| nth(l, &s["scene_id"]).map_or(-1, |i| i as i64);
    if from.iter().all(|d| list(d, "shots").windows(2).all(|w| place(list(d, "scenes"), &w[0]) <= place(list(d, "scenes"), &w[1]))) { shots.sort_by_key(|s| place(&scenes, s)) }
    let put = |v: &mut Value, a: i64, z: i64| if let Some(m) = v.as_object_mut() { m.remove("len"); m.remove("pos"); m.insert("start_ms".into(), a.into()); m.insert("end_ms".into(), z.into()); };
    let (mut t, mut last) = (0, String::new());
    for s in &mut shots { let a = t; t += ms(s, "len"); put(s, a, t); if s["state_in"] == AUTO { s["state_in"] = json!(last) } last = s["state_out"].as_str().unwrap_or("").into() }
    let mut e = 0; for s in &mut scenes { let own = |x: &&Value| x["scene_id"] == s["id"]; let (a, z) = match (shots.iter().find(own), shots.iter().rfind(own)) { (Some(a), Some(z)) => (ms(a, "start_ms"), ms(z, "end_ms")), _ => (e, e + ms(s, "len")) }; e = z; put(s, a, z) }
    let order = from.map(|d| list(d, "shots")); let to = seats(&lines.iter().map(|l| (l["pos"].clone(), ms(l, "len"))).collect::<Vec<_>>(), &shots, &order); for (l, a) in lines.iter_mut().zip(to) { let z = a + ms(l, "len"); put(l, a, z) }
    for (k, l) in [("scenes", scenes), ("shots", shots), ("lines", lines)] { if r[k].is_array() { r[k] = Value::Array(l) } } r
}
// 删一个人物，他的道具、台词、出镜、演法、变化都跟着走。一边删了他，另一边还在改他，不能一处一处地合：会只剩一个空壳，或者留下找不到人的台词。
// 先定下留不留，几份稿子在这件事上弄成一样的，再合别的。网页上有同样的一份
/// 和人物有关的几处：(列表, 哪一栏记着他的编号)。栏名空着的，列表里就是编号
type Spots = [(&'static str, &'static str)];
const FILM: &Spots = &[("actors", "id"), ("props", "owner"), ("lines", "actor_id")];
const INSIDE: [(&str, &Spots); 2] = [("shots", &[("actors", ""), ("acting", "actor_id")]), ("scenes", &[("changes", "actor_id"), ("knows", "who")])];
fn his(x: &Value, f: &str, id: &str) -> bool { (if f.is_empty() { x } else { &x[f] }).as_str() == Some(id) }
fn tag(x: &Value) -> &Value { ["id", "actor_id"].iter().map(|k| &x[*k]).find(|v| v.as_str().is_some_and(|s| !s.is_empty())).unwrap_or(x) }
/// 去掉一个人物的所有东西，left 里的几条除外。给了 old 就反过来，照它把这些放回去（跟在原来前一条的后面）
fn without(mut d: Value, id: &str, old: Option<&Value>, left: &[Value]) -> Value {
    let no = Value::Null; let from = old.unwrap_or(&no); let scenes: Vec<Value> = list(&d, "scenes").iter().map(|s| s["id"].clone()).collect();
    // 有的台词是跟着整场删掉的，不是跟着他
    let apart = |x: &Value| nth(list(from, "shots"), &x["pos"][0]).is_some_and(|i| !scenes.contains(&list(from, "shots")[i]["scene_id"]));
    let lists = |x: &mut Value, w: &Value, spots: &Spots| for (k, f) in spots {
        let Some(l) = x.get_mut(*k).and_then(Value::as_array_mut) else { continue };
        if old.is_none() { l.retain(|x| !his(x, f, id) || left.contains(&x["id"])); continue } let was = list(w, k);
        for (i, x) in was.iter().enumerate() { if !his(x, f, id) || apart(x) || l.iter().any(|y| tag(y) == tag(x)) { continue } let at = was[..i].iter().rev().find_map(|p| l.iter().position(|y| tag(y) == tag(p))).map_or(0, |n| n + 1); l.insert(at, x.clone()) }
    };
    // 招式由谁出、对谁用，特效从谁那里来
    let tie = |x: &mut Value, w: &Value, ks: &[&str]| for k in ks { let v = x[*k].as_str().unwrap_or(""); if if old.is_some() { v.is_empty() && w[*k] == id } else { v == id } { x[*k] = json!(if old.is_some() { id } else { "" }) } };
    lists(&mut d, from, FILM);
    for (k, spots) in INSIDE { for s in d.get_mut(k).and_then(Value::as_array_mut).into_iter().flatten() {
        let w = nth(list(from, k), &s["id"]).map_or(&no, |i| &list(from, k)[i]); lists(s, w, spots);
        for p in s.get_mut("picks").and_then(Value::as_array_mut).into_iter().flatten() { let q = nth(list(w, "picks"), &p["id"]).map_or(&no, |i| &list(w, "picks")[i]); tie(p, q, &["by", "to"]) }
    } }
    for a in d.get_mut("actors").and_then(Value::as_array_mut).into_iter().flatten() { let w = nth(list(from, "actors"), &a["id"]).map_or(&no, |i| &list(from, "actors")[i]); tie(a, w, &["fx_source"]) } d
}
/// 留着他的那一边（k）动过他没有：他自己、道具、台词、演法、变化。台词挪了时刻、只是多了一镜的不算
fn touched(o: &Value, k: &Value, id: &str) -> bool {
    let all = |d: &Value| {
        let mut l: Vec<(String, Value)> = FILM.iter().flat_map(|(n, f)| list(d, n).iter().filter(|x| his(x, f, id)).map(|x| { let mut y = x.clone(); if let Some(m) = y.as_object_mut() { m.remove("pos"); } (format!("{n}/{}", tag(x)), y) }).collect::<Vec<_>>()).collect();
        for (p, spots) in INSIDE { for s in list(d, p).iter().filter(|s| p != "shots" || nth(list(o, p), &s["id"]).is_some()) { for (n, f) in spots.iter().filter(|x| !x.1.is_empty()) { l.extend(list(s, n).iter().filter(|x| his(x, f, id)).map(|x| (format!("{p}/{}/{n}/{}", s["id"], tag(x)), x.clone()))) } } } l
    };
    let was = all(o); all(k).iter().any(|x| !was.contains(x))
}
/// 原来是他的，有一边已经交给了别人的台词和道具（两边都还留着它）：不跟着他走，另一边改的字才不会丢
fn passed(o: &Value, s: &Value, m: &Value, id: &str) -> Vec<Value> {
    let mine = |d: &Value, k: &str, f: &str, x: &Value| nth(list(d, k), x).map(|i| his(&list(d, k)[i], f, id));
    FILM[1..].iter().flat_map(|(k, f)| list(o, k).iter().filter(|x| his(x, f, id)).map(|x| x["id"].clone()).filter(|x| matches!((mine(s, k, f, x), mine(m, k, f, x)), (Some(a), Some(b)) if !a || !b))).collect()
}
/// 合并整份片子。两边改了不同的地方就都保留；改了同一处不同的值，pick（位置 → mine、server）里选过的照选的，没选过的列为冲突，由用户选择
pub fn merge3(base: &Value, server: &Value, mine: &Value, pick: &Value, out: &mut Vec<Conflict>) -> Value {
    let mut c = vec![]; let r = blend(base, server, mine, "", pick, &mut c); if pick.as_object().is_none_or(Map::is_empty) && (mine == base || server == base || mine == server) { return r }
    let shape = |d: &Value| ["scenes", "shots", "lines"].map(|k| list(d, k).iter().map(|x| (x["id"].clone(), ms(x, "start_ms"), ms(x, "end_ms"))).collect::<Vec<_>>()); let (a, b, s, x) = (shape(base), shape(mine), shape(server), shape(&r));
    let timed = |p: &str| { let k: Vec<&str> = p.split('/').skip(1).collect(); matches!(k[..], ["scenes" | "shots" | "lines", _] | ["scenes" | "shots" | "lines", _, "start_ms" | "end_ms" | "state_in" | "len" | "pos"]) };
    // 只有一边动过先后和时间、合完也就是那一边的，不用重新排
    let plain = ((x == s && (b == a || b == s)) || (x == b && s == a)) && !c.iter().any(|x| timed(&x.path)) && !pick.as_object().is_some_and(|m| m.keys().any(|k| timed(k)));
    // 只有一边删掉的人物
    fn has<'a>(d: &'a Value, id: &Value) -> Option<&'a Value> { let l = list(d, "actors"); nth(l, id).map(|i| &l[i]) } let gone: Vec<&str> = list(base, "actors").iter().filter(|x| has(mine, &x["id"]).is_some() != has(server, &x["id"]).is_some()).filter_map(|x| x["id"].as_str()).collect();
    if plain && gone.is_empty() { out.append(&mut c); return r }
    let loose = [base, server, mine].map(|d| loosen(d, base)); let path = |id: &str| format!("/actors/{id}");
    // 另一边没动过他，就删；动过，留还是删要问。答案还没有，留着、删掉各合一遍，撞上的都列出来，一次问完
    let ask: Vec<&str> = gone.iter().copied().filter(|id| pick[path(id)].is_null() && touched(&loose[0], if has(mine, &json!(id)).is_some() { &loose[2] } else { &loose[1] }, id)).collect(); c.clear();
    for id in &ask { let v = json!(id); let get = |d| has(d, &v).cloned().unwrap_or(Value::Null); c.push(Conflict { path: path(id), base: get(base), server: get(server), mine: get(mine) }) }
    let mut r = Value::Null;
    for way in if ask.is_empty() { &["mine"][..] } else { &["mine", "server"] } {
        let [mut o, mut s, mut m] = loose.clone();
        for id in &gone {
            let here = has(mine, &json!(id)).is_some(); let who = pick[path(id)].as_str().unwrap_or(if ask.contains(id) { way } else if here { "server" } else { "mine" });
            if (who == "mine") != here { let left = passed(&o, &s, &m, id); [o, s, m] = [o, s, m].map(|d| without(d, id, None, &left)) } else if here { s = without(s, id, Some(&o), &[]) } else { m = without(m, id, Some(&o), &[]) }
        }
        let mut n = vec![]; r = lay(blend(&o, &s, &m, "", pick, &mut n), [&o, &s, &m]); for x in n { if !c.iter().any(|y| y.path == x.path) { c.push(x) } }
    }
    out.append(&mut c); r
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn b1_two_devices_merge_or_conflict() {
        let base = json!({"title":"a","actors":[{"id":"C01","name":"林川","goal":""},{"id":"C02","name":"阿禾","goal":""}]});
        let phone = json!({"title":"a","actors":[{"id":"C01","name":"林川","goal":"送妹妹"},{"id":"C02","name":"阿禾","goal":""}]});
        let pc = json!({"title":"末班船","actors":[{"id":"C01","name":"林川","goal":""},{"id":"C02","name":"阿禾","goal":"等哥哥"},{"id":"C03","name":"船长"}]});
        let mut c = vec![];
        let m = merge3(&base, &phone, &pc, &Value::Null, &mut c);
        assert!(c.is_empty());
        assert_eq!(m["title"], "末班船");
        assert_eq!(m["actors"][0]["goal"], "送妹妹");
        assert_eq!(m["actors"][1]["goal"], "等哥哥");
        assert_eq!(m["actors"].as_array().unwrap().len(), 3);
        let other = json!({"title":"夜航","actors":base["actors"]});
        let mut c = vec![];
        let m = merge3(&base, &pc, &other, &Value::Null, &mut c);
        assert_eq!(m["title"], "末班船");
        assert_eq!(c.len(), 1);
        assert_eq!(c[0].path, "/title");
    }
    /// 场次已经没有了的镜头，读出来就归到前一镜那一场；本来没分场的不动
    #[test]
    fn a_stray_shot_joins_the_scene_before_it() {
        let of = |scenes: Value| Doc::read(&json!({"scenes": scenes, "shots": [{"id": "a", "scene_id": "S1"}, {"id": "b", "scene_id": "没了"}, {"id": "c", "scene_id": "S3"}, {"id": "d", "scene_id": ""}]}).to_string()).unwrap().shots.into_iter().map(|s| s.scene_id).collect::<Vec<_>>();
        assert_eq!(of(json!([{"id": "S1"}, {"id": "S3"}])), ["S1", "S1", "S3", ""]); assert_eq!(of(json!([])), ["S1", "没了", "S3", ""]);
    }
    /// 分镜是有先后的：两边一加一删，新加的还在原来的位置，不会掉到最后
    #[test]
    fn a_merged_list_keeps_its_order() {
        let l = |s: &str| json!(s.split(' ').filter(|x| !x.is_empty()).map(|x| json!({"id": x})).collect::<Vec<_>>());
        for (base, server, mine, want) in [
            ("a b c", "a n b c", "a c", "a n c"), ("a b c", "a c", "a n b c", "a n c"), ("a b c", "n a b c", "a b c m", "n a b c m"), ("a b c", "a b n c", "a m b c", "a m b n c"),
            ("a b c", "a b n c", "c b a", "c b n a"), ("a b c", "c a b", "a b m c", "c a b m"), ("a b c", "b c", "a b", "b"), ("", "x", "y", "y x"),
            // 两边各挪了一条：都算数，不是后存的盖掉先存的
            ("a b c d", "b a c d", "a b d c", "b a d c"), ("a b c d", "a b d c", "b a c d", "b a d c"), ("a b c d e", "e a b c d", "b c d e a", "e b c d a"), ("a b c", "b a c", "a c b", "c b a"), ("a b c d", "b n a c d", "a b d c m", "b n a d c m"),
        ] { let m = merge3(&l(base), &l(server), &l(mine), &Value::Null, &mut vec![]); assert_eq!(m, l(want), "{base} | {server} | {mine}"); }
    }
    /// 两边各改一次分镜：改过的长短、加的镜头、删的镜头都算数，镜头一镜接一镜，台词还在原来那一镜的那一刻。只有真改了同一镜的长短才问
    #[test]
    fn two_people_can_cut_the_same_storyboard() {
        // 一镜写成 编号:秒数，场次看编号第一个字；台词写成 编号@第几秒
        let film = |shots: &str, lines: &str| { let (mut t, mut s, mut sc) = (0, vec![], Vec::<Value>::new()); for x in shots.split(' ') { let (id, n) = x.split_once(':').unwrap(); let n = n.parse::<i64>().unwrap() * 1000; if sc.last().is_none_or(|c| c["id"] != id[..1]) { sc.push(json!({"id": id[..1], "start_ms": t})) } s.push(json!({"id": id, "scene_id": id[..1], "start_ms": t, "end_ms": t + n, "state_in": if t == 0 { "" } else { "停" }, "state_out": "停"})); t += n; sc.last_mut().unwrap()["end_ms"] = t.into() }
            json!({"scenes": sc, "shots": s, "lines": lines.split_whitespace().map(|x| { let (id, n) = x.split_once('@').unwrap(); let n = n.parse::<i64>().unwrap() * 1000; json!({"id": id, "start_ms": n, "end_ms": n + 500}) }).collect::<Vec<_>>()}) };
        let base = film("a1:5 a2:5 b1:5", "x@6 y@12");
        for (server, mine, want) in [
            (film("a1:7 a2:5 b1:5", "x@8 y@14"), film("a1:5 a2:5 b1:8", "x@6 y@12"), film("a1:7 a2:5 b1:8", "x@8 y@14")), // 各改一镜的长短
            (film("a1:5 a2:3 b1:5", "x@6 y@10"), film("a1:5 a2:5 b1:5 c1:3", "x@6 y@12"), film("a1:5 a2:3 b1:5 c1:3", "x@6 y@10")), // 他改短，我在最后加一镜
            (film("a2:5 b1:5", "x@1 y@7"), film("a1:5 a2:2 a3:3 b1:5", "x@6 y@12"), film("a2:2 a3:3 b1:5", "x@1 y@7")), // 他删一镜，我拆另一镜
            (film("b1:5 a1:5 a2:5", "x@11 y@2"), film("a1:5 a2:9 b1:5", "x@6 y@16"), film("b1:5 a1:5 a2:9", "x@11 y@2")), // 他换两场的先后，我改长短
            (film("a1:5 a2:5", "x@6"), film("a1:5 a2:5 b1:5 b2:3", "x@6 y@12"), film("a1:5 a2:5 b2:3", "x@6")), // 他删了一场，我正好往里加了一镜：那一场留着
            (film("a2:5 a1:5 b1:5", "x@1 y@12"), film("b1:5 a1:5 a2:5", "x@11 y@2"), film("b1:5 a2:5 a1:5", "x@6 y@2")), // 他换两镜的先后，我换两场的先后
        ] { for (s, m) in [(&server, &mine), (&mine, &server)] { let mut c = vec![]; let r = merge3(&base, s, m, &Value::Null, &mut c); assert!(c.is_empty(), "{c:?}"); assert_eq!(r, want) } }
        // 同一镜都改了长短：只问这一镜，别的照样合上；选了哪边就是哪边
        let (server, mine) = (film("a1:7 a2:9 b1:5", "x@8 y@18"), film("a1:4 a2:5 b1:5", "x@5 y@11")); let mut c = vec![]; merge3(&base, &server, &mine, &Value::Null, &mut c); assert_eq!(c.iter().map(|x| x.path.as_str()).collect::<Vec<_>>(), ["/shots/a1/len"]);
        for (who, want) in [("mine", film("a1:4 a2:9 b1:5", "x@5 y@15")), ("server", film("a1:7 a2:9 b1:5", "x@8 y@18"))] { let mut c = vec![]; assert_eq!(merge3(&base, &server, &mine, &json!({"/shots/a1/len": who}), &mut c), want); assert!(c.is_empty()) }
        // 他删了，我正改着：问；留下来的回到原来的位置，时间接得上
        let mut mine = base.clone(); mine["shots"][1]["action"] = json!("我改的"); let server = film("a1:5 b1:5", "x@6 y@7"); let mut c = vec![]; merge3(&base, &server, &mine, &Value::Null, &mut c); assert_eq!(c.iter().map(|x| x.path.as_str()).collect::<Vec<_>>(), ["/shots/a2"]);
        let mut c = vec![]; assert_eq!(merge3(&base, &server, &mine, &json!({"/shots/a2": "mine"}), &mut c), mine); let mut c = vec![]; assert_eq!(merge3(&base, &server, &mine, &json!({"/shots/a2": "server"}), &mut c), server);
        // 传来的东西不成样子，也不会崩
        for bad in [json!({"shots": [1, 2], "scenes": 3, "lines": [{"id": "x"}]}), json!({"shots": [{"id": "a1", "start_ms": "q"}], "lines": null}), json!({})] { merge3(&base, &server, &bad, &json!({"/shots/a1": "mine"}), &mut vec![]); merge3(&bad, &base, &server, &Value::Null, &mut vec![]); merge3(&base, &bad, &server, &json!(3), &mut vec![]); }
        // 有两条编号一样的列表不拆开合，免得丢掉一条
        let l = |v: &[&str]| json!({"l": v.iter().map(|x| json!({"id": "p", "by": x})).collect::<Vec<_>>()}); let mut c = vec![]; merge3(&l(&["甲", "乙"]), &l(&["甲", "丙"]), &l(&["丁", "乙"]), &Value::Null, &mut c); assert_eq!(c.iter().map(|x| x.path.as_str()).collect::<Vec<_>>(), ["/l"]);
    }
    #[test]
    fn a_form_nobody_filled_yet_merges_by_field() {
        let mut c = vec![]; let m = merge3(&json!({"form": {}}), &json!({"form": {"film": {"goal": "他填的", "place": "码头"}}}), &json!({"form": {"film": {"goal": "我填的", "who": "阿禾"}}}), &Value::Null, &mut c);
        assert_eq!(c.iter().map(|x| x.path.as_str()).collect::<Vec<_>>(), ["/form/film/goal"]); assert_eq!(m, json!({"form": {"film": {"goal": "他填的", "place": "码头", "who": "阿禾"}}}));
        // 两边各加了一条，正好同一个编号：整条问，不拼成一条
        let mut c = vec![]; merge3(&json!({"l": []}), &json!({"l": [{"id": "a", "t": "他"}]}), &json!({"l": [{"id": "a", "t": "我"}]}), &Value::Null, &mut c); assert_eq!(c.iter().map(|x| x.path.as_str()).collect::<Vec<_>>(), ["/l/a"]);
    }
    /// 一边删了人物，另一边还在改他：只问一次留不留。留，他的台词、道具、出镜、变化一起回来；删，一个不剩。另一边没动过他就直接删，也不留下找不到的人
    #[test]
    fn a_person_stays_or_goes_as_a_whole() {
        let base = json!({"actors": [{"id": "C01", "name": "林川", "fx_source": "C02"}, {"id": "C02", "name": "阿禾", "fx_source": ""}], "props": [{"id": "P1", "name": "伞", "owner": "C02"}],
            "scenes": [{"id": "S1", "title": "码头", "start_ms": 0, "end_ms": 6000, "changes": [{"id": "X1", "actor_id": "C02", "after": "笑了"}], "knows": [{"id": "K1", "who": "C02", "text": "船走了"}], "picks": []}],
            "shots": [{"id": "a", "scene_id": "S1", "start_ms": 0, "end_ms": 6000, "actors": ["C01", "C02"], "acting": [{"actor_id": "C02", "note": "回头"}], "picks": [{"id": "p", "by": "C02", "to": "C01"}], "state_in": "", "state_out": ""}],
            "lines": [{"id": "D1", "actor_id": "C02", "text": "哥", "start_ms": 500, "end_ms": 1500}, {"id": "D2", "actor_id": "C01", "text": "嗯", "start_ms": 2000, "end_ms": 3000}]});
        let gone = without(base.clone(), "C02", None, &[]); assert!(!gone.to_string().contains("C02"), "{gone}");
        let go = |mine: &Value, server: &Value, pick: Value| { let mut c = vec![]; let r = merge3(&base, server, mine, &pick, &mut c); (r, c.iter().map(|x| x.path.clone()).collect::<Vec<_>>()) };
        // 别处只改了别的（给这一镜加了个人、挪了他那句的时刻）：删，不问
        let mut far = base.clone(); far["shots"][0]["actors"] = json!(["C01", "C02", "C01b"]); far["lines"][0]["start_ms"] = json!(900); far["lines"][0]["end_ms"] = json!(1900); let (r, c) = go(&gone, &far, Value::Null); assert!(c.is_empty(), "{c:?}"); assert!(!r.to_string().contains("C02")); assert_eq!(r["shots"][0]["actors"], json!(["C01", "C01b"]));
        // 别处改了他的外形和一句台词：只问他一处
        let mut far = base.clone(); far["actors"][1]["features"] = json!("短发"); far["lines"][0]["text"] = json!("哥，船走了"); assert_eq!(go(&gone, &far, Value::Null).1, ["/actors/C02"]); assert_eq!(go(&far, &gone, Value::Null).1, ["/actors/C02"]);
        let (r, c) = go(&gone, &far, json!({"/actors/C02": "server"})); assert!(c.is_empty()); assert_eq!(r, far); let (r, c) = go(&gone, &far, json!({"/actors/C02": "mine"})); assert!(c.is_empty()); assert_eq!(r, gone);
        // 我把他那句改给林川说，再删了他；别处改了那句的字：字和说话人都算数
        let mut near = base.clone(); near["lines"][0]["actor_id"] = json!("C01"); near = without(near, "C02", None, &[]); let (r, c) = go(&near, &far, json!({"/actors/C02": "mine"})); assert!(c.is_empty(), "{c:?}"); assert_eq!((r["lines"][0]["actor_id"].as_str(), r["lines"][0]["text"].as_str()), (Some("C01"), Some("哥，船走了")));
    }
    /// 一边确认了旧图，一边换上了新图：新图还没有人确认过
    #[test]
    fn a_confirmation_belongs_to_the_picture_it_was_given_to() {
        let s = |still: &str, ok: bool| json!({"shots": [{"id": "a", "still": still, "still_ok": ok}]}); let go = |b: Value, m: Value, o: Value| { let mut c = vec![]; let r = merge3(&b, &o, &m, &Value::Null, &mut c); assert!(c.is_empty(), "{c:?}"); r["shots"][0].clone() };
        assert_eq!(go(s("old", false), s("old", true), s("new", false)), json!({"id": "a", "still": "new", "still_ok": false})); assert_eq!(go(s("old", false), s("new", false), s("old", true)), json!({"id": "a", "still": "new", "still_ok": false})); assert_eq!(go(s("old", false), s("old", true), s("old", false)), json!({"id": "a", "still": "old", "still_ok": true}));
    }
    #[test]
    fn wear_scope() {
        let mut d = Doc::blank();
        d.scenes = (1..=4).map(|i| Scene { id: format!("S0{i}"), ..Default::default() }).collect();
        let w = |l: &str, s: &str, sc: &str| Wear { look_id: l.into(), scope: s.into(), scene_id: sc.into() };
        let a = Actor { looks: ["a", "b", "c"].map(|i| Look { id: i.into(), ..Default::default() }).to_vec(), wear: vec![w("a", "all", ""), w("b", "from", "S03"), w("c", "only", "S02")], ..Default::default() };
        let got: Vec<_> = d.scenes.iter().map(|s| d.look_for(&a, &s.id).unwrap().id).collect();
        assert_eq!(got, ["a", "c", "b", "b"]);
        // 没有专门选过的，就穿第一套正式的；试画的不算
        let mut b = Actor { wear: vec![], ..a.clone() }; b.looks[0].trial = "3d".into(); assert_eq!(d.look_for(&b, "S02").unwrap().id, "b"); assert_eq!(b.worn().len(), 1); b.looks.clear(); assert!(d.look_for(&b, "S02").is_none() && b.worn().is_empty());
    }
}
