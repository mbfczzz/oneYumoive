//! 示例项目：PPT 里的《末班船》短版与长版，两段打斗原文。
use crate::doc::*;
use crate::{brief, lexicon, plan};

pub const LIST: &[(&str, &str, &str, &str)] = &[("lastboat", "末班船", "真人微电影 · 45 秒", "lib:cover"), ("lastboat-long", "末班船 长片版", "真人微电影 · 3 分钟 · 六场", "lib:still-6"), ("cloud", "云海对决", "国漫动作短片 · 45 秒", "lib:act-cloud"), ("desert", "荒原空战", "2D 动作短片 · 45 秒", "lib:act-desert")];
fn s(x: &str) -> String { x.into() }
fn base() -> Doc {
    let mut d = Doc { title: s("末班船"), video_type: s("film"), medium: s("live"), style_id: s("hollywood"), ..Doc::blank() };
    for (k, v) in [("moment", "那天雨特别大。我去码头送妹妹，赶到的时候船已经开了。"), ("goal", "赶在开船前送妹妹"), ("obstacle", "暴雨堵车，只能下车跑"), ("ending", "妹妹还在雨棚下等我，举着相机。")] { d.form.entry(s("film")).or_default().insert(s(k), s(v)); }
    d.story = Story { goal: s("赶在开船前送妹妹"), obstacle: s("暴雨堵车，只能下车跑"), low: s("渡轮已经开远，以为错过了"), turn: s("身后传来一声“哥”和快门声"), moment: s("回头看见妹妹的那一刻"), ending: s("兄妹在雨棚下相视而笑"), ending_title: s("就在身后"), relation: s("兄妹") };
    d.facts = [("人物", "我和妹妹"), ("地点", "码头"), ("天气", "大雨"), ("结局", "重逢")].iter().enumerate().map(|(i, (l, v))| Fact { id: format!("F{:02}", i + 1), label: s(l), value: s(v), source: s("user"), status: s("confirmed"), quote: s("那天雨特别大。我去码头送妹妹") }).collect();
    let person = |id: &str, name: &str, rel: &str, f: &str, look: &str, desc: &str, img: &str| Actor { id: s(id), name: s(name), relation: s(rel), features: s(f), locked: true, origin: s("library"), looks: vec![Look { id: s("L01"), name: s(look), desc: s(desc), asset: s(img), trial: String::new() }], wear: vec![Wear { look_id: s("L01"), scope: s("all"), scene_id: String::new() }], weapon_follows: true, ..Default::default() };
    d.actors = vec![person("C01", "林川", "哥哥", "短发，二十多岁", "藏蓝雨衣", "藏蓝色连帽雨衣，被雨打湿", "lib:actor-linchuan"), person("C02", "阿禾", "妹妹", "黑色长发，二十岁上下", "黄色雨衣", "黄色连帽雨衣", "lib:actor-ahe")];
    d.actors[0].role = s("主角"); d.actors[0].traits = ["重情", "嘴硬"].iter().map(|x| lexicon::pick(x)).filter(|p| !p.id.is_empty()).collect(); d.actors[0].behavior = s("话到嘴边停住，先伸手接行李"); d.actors[0].goal = s("想送妹妹"); d.actors[0].worry = s("怕再次失约"); d.actors[1].lang = s("zh-sichuan");
    d.props = vec![Prop { id: s("P01"), name: s("银色相机"), owner: s("C02"), note: s("换手要有明确动作"), ..Default::default() }];
    d.language.dialect = s("zh-CN"); d
}
fn dock() -> Place { Place { name: s("雨夜码头"), desc: s("雨夜里的渡轮码头，木栈道与雨棚，远处渡轮亮着灯"), asset: s("lib:scene-dock"), note: s("渡轮向右驶离，雨棚在左侧"), ..Default::default() } }
fn line(id: &str, who: &str, t: &str, a: i64, b: i64, tone: &str) -> Line { Line { id: s(id), actor_id: s(who), text: s(t), start_ms: a, end_ms: b, tone: s(tone), speed: s("natural"), locked: true, ..Default::default() } }
pub fn make(id: &str) -> Option<Doc> {
    Some(match id {
        "lastboat" => {
            let mut d = base(); d.scenes = vec![Scene { id: s("S01"), title: s("雨夜码头"), end_ms: 45000, purpose: s("全片"), event: s("林川赶到码头，以为错过，回头看见阿禾。"), place: dock(), ..Default::default() }];
            let t: [(&str, i64, &[&str], &str, &str, &str, &str); 6] = [("奔向栏杆", 6, &["C01"], "林川从左向右跑向栏杆", "低机位跟跑，以扶栏收住", "雨声、脚步和喘息", "双手扶住栏杆"), ("船已开远", 7, &["C01"], "他望向右侧开远的船", "从肩后拍船尾和浪痕", "汽笛由近变远", "目光停在右侧船尾"), ("以为错过", 7, &["C01"], "他垂眼，指节仍扣着栏杆", "切近景，停在失落表情", "雨声留出空白", "低着头，手扣栏杆"), ("身后快门", 6, &["C02"], "阿禾在雨棚下举起相机，按下快门", "先听声音，再切到阿禾", "快门响起", "阿禾举着相机"), ("他回头了", 9, &["C01"], "林川先转眼再回头，停一拍才笑", "沿栏杆横移，焦点跟眼睛", "雨声不断", "林川望着画外的阿禾"), ("相视而笑", 10, &["C01", "C02"], "阿禾放下相机，兄妹相视而笑", "双人中景，保持左右位置", "雨声渐弱，无旁白", "两人在雨棚下并肩")];
            let mut at = 0; d.shots = t.iter().enumerate().map(|(i, x)| { let a = at; at += x.1 * 1000; Shot { id: format!("S01-H{:02}", i + 1), scene_id: s("S01"), title: s(x.0), start_ms: a, end_ms: at, actors: x.2.iter().map(|c| s(c)).collect(), action: s(x.3), camera: s(x.4), sound: s(x.5), state_out: s(x.6), light: s("冷蓝雨雾，雨棚暖灯照亮脸和湿地"), still: format!("lib:still-{}", i + 1), ..Default::default() } }).collect(); plan::link_states(&mut d.shots);
            d.lines = vec![line("D01", "C02", "哥，看这边。", 21000, 24000, "轻声"), line("D02", "C01", "你咋还在这儿？", 30000, 34000, "轻声")]; d
        }
        "lastboat-long" => {
            let mut d = base(); d.title = s("末班船 长片版"); d.duration_ms = 180_000; d.segmented = true;
            let t: [(&str, i64, &str, &str, &str, &str, &[&str]); 6] = [("开场", 18, "林川答应去送妹妹，记下船期。", "旧相机在妹妹手中", "旧相机店", "still-4", &["C01", "C02"]), ("阻碍", 32, "暴雨堵车，他下车奔向渡口。", "藏蓝雨衣逐渐湿透", "雨夜街道", "still-1", &["C01"]), ("低点", 30, "他站到栏杆旁，渡轮已经远去。", "他朝右看，汽笛声渐弱", "", "still-3", &["C01"]), ("转折", 25, "身后传来一声“哥”和快门声。", "相机仍在阿禾手里", "", "still-4", &["C02"]), ("高潮", 45, "林川回头，终于笑出来。两人走近。", "两人在雨棚下并肩站定", "", "still-5", &["C01", "C02"]), ("结尾", 30, "两人自拍，合影停留片刻。", "快门响后留雨声，再淡出", "", "still-6", &["C01", "C02"])];
            let mut at = 0; for (i, x) in t.iter().enumerate() { let (a, sid) = (at, format!("S{:02}", i + 1)); at += x.1 * 1000; let place = match x.4 { "旧相机店" => Place { name: s(x.4), desc: s("木架上摆满相机，台灯照着工作台"), asset: s("lib:scene-camera"), ..Default::default() }, "" => dock(), n => Place { name: s(n), desc: s("暴雨中的老城街道，车灯连成一片"), ..Default::default() } };
                d.scenes.push(Scene { id: sid.clone(), title: s(x.0), start_ms: a, end_ms: at, purpose: s(x.0), event: s(x.2), carry: s(x.3), place, ..Default::default() });
                let n = (x.1 + 11) / 12; let mut p = a; for (k, l) in plan::split(x.1 * 1000, &vec![1; n as usize]).iter().enumerate() { d.shots.push(Shot { id: format!("{sid}-H{:02}", k + 1), scene_id: sid.clone(), title: if n > 1 { format!("{} {}", x.0, k + 1) } else { s(x.0) }, start_ms: p, end_ms: p + l, actors: x.6.iter().map(|c| s(c)).collect(), action: if k == 0 { s(x.2) } else { format!("承接上一镜，{}的反应与收尾。", x.0) }, camera: s(if k == 0 { "中景交代位置，缓慢推近" } else { "近景，停在表情上" }), sound: s("雨声贯穿"), state_out: if k + 1 == n as usize { s(x.3) } else { String::new() }, still: if x.4 == "雨夜街道" && k == 0 { format!("lib:{}", x.5) } else if x.4 == "旧相机店" { s("lib:scene-camera") } else { format!("lib:{}", x.5) }, ..Default::default() }); p += l } }
            plan::link_states(&mut d.shots); d.scenes[2].knows = vec![Knows { id: s("K01"), who: s("C01"), text: s("以为妹妹已经登船") }, Knows { id: s("K02"), who: s("C02"), text: s("知道自己没有走") }]; d.scenes[3].changes = vec![Change { id: s("X01"), actor_id: s("C01"), before: s("自责，以为错过送别"), event: s("听见“哥”和快门声"), after: s("怀疑妹妹还在岸上") }]; d.scenes[4].changes = vec![Change { id: s("X02"), actor_id: s("C01"), before: s("怀疑妹妹还在岸上"), event: s("回头看清是阿禾"), after: s("释然，笑出来") }];
            d.lines = vec![line("D01", "C02", "哥，看这边。", 82000, 85000, "轻声"), line("D02", "C01", "你咋还在这儿？", 111000, 115000, "轻声")]; d
        }
        "cloud" | "desert" => {
            let (t, title, m, st, p, img) = if id == "cloud" { (brief::FIG1, "云海对决", "3d", "xianxia", "云海仙宫", "lib:act-cloud") } else { (brief::FIG2, "荒原空战", "2d", "battle", "荒原峡谷", "lib:act-desert") }; let r = brief::parse(t, "M01");
            let mut d = Doc { title: s(title), video_type: s("action"), medium: s(m), style_id: s(st), raw: vec![Raw { id: s("M01"), text: s(t) }], parse: r.items, events: r.events, constraints: r.constraints, ..Doc::blank() };
            for i in d.parse.clone() { if i.question.is_empty() && i.key != "style" { let _ = brief::decide(&mut d, &i.id, "confirmed", None); } }
            let (sc, sh) = plan::propose(&d); d.scenes = sc; d.shots = sh; for x in &mut d.scenes { x.place = Place { name: s(p), desc: s(lexicon::CATALOG["places"].as_array()?.iter().find(|q| q["name"] == p)?["words"].as_str()?), asset: s(img), ..Default::default() } } d
        }
        _ => return None,
    })
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::speech;
    #[test]
    fn samples_are_ready_to_quote() { for (id, ..) in LIST { let d = make(id).unwrap(); let b: Vec<_> = plan::check(&d).into_iter().filter(|i| i.level == "block").map(|i| i.title).collect(); assert!(b.is_empty(), "{id}: {b:?}"); assert_eq!(d.shots.last().unwrap().end_ms, d.duration_ms); for l in &d.lines { assert_eq!(speech::estimate(&d, l).over_ms, 0, "{}", l.text) } } }
}
