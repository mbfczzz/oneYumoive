//! 项目文档：一部影片的全部可编辑内容。所有端共用同一份，按 seq 做乐观并发，按 id 做三方合并。
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::BTreeMap;

macro_rules! model { ($($(#[$m:meta])* $name:ident { $($(#[$fm:meta])* $f:ident : $t:ty),* $(,)? })*) => { $(
    $(#[$m])* #[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)] #[serde(default)]
    pub struct $name { $($(#[$fm])* pub $f: $t),* }
)* } }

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
    }
    Mix { people: String, scene: String, fx: String }
    Msg { id: String, role: String, text: String, options: Vec<String>, picked: String, key: String }
    /// source: user（原话）| pick（勾选）| ai（建议）；status: confirmed | suggested | rejected
    Fact { id: String, label: String, value: String, source: String, status: String, quote: String }
    Story { goal: String, obstacle: String, low: String, turn: String, moment: String, ending: String, ending_title: String, relation: String }
    Look { id: String, name: String, desc: String, asset: String, trial: String }
    /// scope: all | only | from
    Wear { look_id: String, scope: String, scene_id: String }
    Actor {
        id: String, name: String, relation: String, features: String, locked: bool, origin: String, photo: String, consent: bool,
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
    }
    Line { id: String, actor_id: String, text: String, start_ms: i64, end_ms: i64, lang: String, tone: String, speed: String, locked: bool, audio: String, audio_ms: i64, audio_for: String, original_voice: bool, heard: bool,
        /// voice：这一句单独的音色；off：画外音；from：script 表示由口播稿拆出来
        voice: String, off: bool, from: String }
    Language { default: String, dialect: String, narrator: String, voice: String, rates: BTreeMap<String, f64> }
    Raw { id: String, text: String }
    /// 解析结果逐条保存，start/end 是原文里的字符位置
    ParseItem { id: String, raw_id: String, group: String, key: String, label: String, value: String, quote: String, start: usize, end: usize, status: String, question: String, options: Vec<String>, suggest: String, actor: String, ms: i64 }
    Event { id: String, actor: String, target: String, text: String, effect: String, result: String, at_ms: i64, duration_ms: i64, est_ms: i64, must_keep: bool, quote: String }
    /// kind: at（某一刻发生）| duration（持续多久）| end（片长）
    Constraint { id: String, kind: String, label: String, ms: i64, event_id: String, locked: bool, quote: String }
    Brief { text: String, edited: bool, confirmed_seq: i64, confirmed_version: i64, hash: String, keep_lines: bool }
    Prompts { edited: String, hash: String, confirmed: bool }
    Clip { id: String, title: String, start_ms: i64, end_ms: i64, asset: String, job_id: String, in_ms: i64, out_ms: i64, transition: String, overlap_ms: i64, prev: Vec<String>,
        /// 声音先入：这一段的声音比画面早多少毫秒
        lead_ms: i64 }
    AudioMix { source: String, duck: bool, keep_fx: bool, music: String, music_volume: i64, sub_pos: String, sub_check: bool, subs: Vec<Sub>, fx: Vec<Sfx> }
    /// 音效：跟着镜头走，at_ms 从镜头开头算
    Sfx { id: String, shot_id: String, text: String, asset: String, at_ms: i64, volume: i64 }
    Sub { line_id: String, text: String, start_ms: i64, end_ms: i64 }
}

impl Doc {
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
    pub fn actor(&self, id: &str) -> Option<&Actor> { self.actors.iter().find(|a| a.id == id) }
    pub fn shot(&self, id: &str) -> Option<&Shot> { self.shots.iter().find(|s| s.id == id) }
    pub fn scene(&self, id: &str) -> Option<&Scene> { self.scenes.iter().find(|s| s.id == id) }
    pub fn name_of(&self, id: &str) -> String {
        if id == "narrator" { return "旁白".into() }
        self.actor(id).map(|a| a.name.clone()).unwrap_or_else(|| id.to_string())
    }
    /// 某场戏里这个角色穿哪套：仅本场 > 最近的“从本场起” > 全片
    pub fn look_for(&self, a: &Actor, scene_id: &str) -> Option<Look> {
        let order = |id: &str| self.scenes.iter().position(|s| s.id == id);
        let here = order(scene_id);
        let pick = a.wear.iter().rev().find(|w| w.scope == "only" && w.scene_id == scene_id).or_else(|| {
            a.wear.iter().filter(|w| w.scope == "from" && order(&w.scene_id).zip(here).is_some_and(|(s, h)| s <= h)).max_by_key(|w| order(&w.scene_id))
        }).or_else(|| a.wear.iter().rev().find(|w| w.scope == "all"));
        pick.and_then(|w| a.looks.iter().find(|l| l.id == w.look_id)).cloned()
    }
    /// 这一句实际用的语言：单句 > 角色 > 全片
    pub fn lang_of(&self, l: &Line) -> String {
        let base = if self.language.default == "zh" { self.language.dialect.clone() } else { self.language.default.clone() };
        [l.lang.clone(), self.actor(&l.actor_id).map(|a| a.lang.clone()).unwrap_or_default(), base].into_iter().find(|s| !s.is_empty()).unwrap_or_else(|| "zh-CN".into())
    }
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Conflict { pub path: String, pub base: Value, pub server: Value, pub mine: Value }

fn by_id(v: &Value) -> Option<Vec<(&str, &Value)>> {
    v.as_array()?.iter().map(|x| Some((x.get("id")?.as_str()?, x))).collect()
}

/// 三方合并。两边改了不同的地方就都保留；改了同一处不同的值就列为冲突，由用户选择。
pub fn merge3(base: &Value, server: &Value, mine: &Value, path: &str, out: &mut Vec<Conflict>) -> Value {
    if mine == base || mine == server { return server.clone() }
    if server == base { return mine.clone() }
    if let (Some(b), Some(s), Some(m)) = (base.as_object(), server.as_object(), mine.as_object()) {
        let mut r = Map::new();
        for k in s.keys().chain(m.keys().filter(|k| !s.contains_key(*k))) {
            let n = Value::Null;
            let v = merge3(b.get(k).unwrap_or(&n), s.get(k).unwrap_or(&n), m.get(k).unwrap_or(&n), &format!("{path}/{k}"), out);
            if !v.is_null() { r.insert(k.clone(), v); }
        }
        return Value::Object(r);
    }
    if let (Some(b), Some(s), Some(m)) = (by_id(base), by_id(server), by_id(mine)) {
        let get = |l: &[(&str, &Value)], id: &str| l.iter().find(|x| x.0 == id).map(|x| x.1.clone()).unwrap_or(Value::Null);
        // 我调过顺序就用我的顺序，否则用服务器的
        let ids = |l: &[(&str, &Value)]| l.iter().map(|x| x.0.to_string()).collect::<Vec<_>>();
        let (first, second) = if ids(&m) != ids(&b) { (ids(&m), ids(&s)) } else { (ids(&s), ids(&m)) };
        let mut order = first;
        for id in second { if !order.contains(&id) { order.push(id) } }
        let list = order.iter().filter_map(|id| {
            let v = merge3(&get(&b, id), &get(&s, id), &get(&m, id), &format!("{path}/{id}"), out);
            (!v.is_null()).then_some(v)
        }).collect();
        return Value::Array(list);
    }
    out.push(Conflict { path: path.into(), base: base.clone(), server: server.clone(), mine: mine.clone() });
    server.clone()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn b1_two_devices_merge_or_conflict() {
        let base = json!({"title":"a","actors":[{"id":"C01","name":"林川","goal":""},{"id":"C02","name":"阿禾","goal":""}]});
        let phone = json!({"title":"a","actors":[{"id":"C01","name":"林川","goal":"送妹妹"},{"id":"C02","name":"阿禾","goal":""}]});
        let pc = json!({"title":"末班船","actors":[{"id":"C01","name":"林川","goal":""},{"id":"C02","name":"阿禾","goal":"等哥哥"},{"id":"C03","name":"船长"}]});
        let mut c = vec![];
        let m = merge3(&base, &phone, &pc, "", &mut c);
        assert!(c.is_empty());
        assert_eq!(m["title"], "末班船");
        assert_eq!(m["actors"][0]["goal"], "送妹妹");
        assert_eq!(m["actors"][1]["goal"], "等哥哥");
        assert_eq!(m["actors"].as_array().unwrap().len(), 3);
        let other = json!({"title":"夜航","actors":base["actors"]});
        let mut c = vec![];
        let m = merge3(&base, &pc, &other, "", &mut c);
        assert_eq!(m["title"], "末班船");
        assert_eq!(c.len(), 1);
        assert_eq!(c[0].path, "/title");
    }
    #[test]
    fn wear_scope() {
        let mut d = Doc::blank();
        d.scenes = (1..=4).map(|i| Scene { id: format!("S0{i}"), ..Default::default() }).collect();
        let w = |l: &str, s: &str, sc: &str| Wear { look_id: l.into(), scope: s.into(), scene_id: sc.into() };
        let a = Actor { looks: ["a", "b", "c"].map(|i| Look { id: i.into(), ..Default::default() }).to_vec(), wear: vec![w("a", "all", ""), w("b", "from", "S03"), w("c", "only", "S02")], ..Default::default() };
        let got: Vec<_> = d.scenes.iter().map(|s| d.look_for(&a, &s.id).unwrap().id).collect();
        assert_eq!(got, ["a", "c", "b", "b"]);
    }
}
