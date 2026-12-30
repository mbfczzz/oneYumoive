//! 分场、分镜、冲突检查和镜头稿（PPT 20–22、30–35、40–48 页）。
//! 检查只提出问题和可选的改法；改法是一份补丁，用户确认后才由前端提交。
use crate::brief::{QUOTED, mask};
use crate::doc::*;
use crate::who::{self, Trail};
use crate::{lexicon, speech};
use serde::Serialize;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

pub fn tc(ms: i64) -> String { format!("{:02}:{:02}", ms / 60000, ms / 1000 % 60) }
pub fn sec(ms: i64) -> String { if ms % 1000 == 0 { (ms / 1000).to_string() } else { format!("{:.1}", ms as f64 / 1000.0) } }

/// 按权重把总时长分成整秒，和恰好等于总时长
pub fn split(total: i64, w: &[i64]) -> Vec<i64> {
    if w.is_empty() { return vec![] } // 没有可分的对象（一场里全是锁住的镜头）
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
/// 一镜最长多久：再长就拆开，主流视频模型一次最多 15 秒
pub const SHOT_MAX: i64 = 15_000;
#[derive(Default, Clone)]
struct Beat { title: String, text: String, w: i64, camera: String, sound: String, own: bool }
fn or(a: &str, b: &str) -> String { if a.trim().is_empty() { b.into() } else { a.trim().into() } }
pub fn answer(d: &Doc, k: &str) -> String { d.form.get(&d.video_type).and_then(|m| m.get(k)).map(|x| x.trim().to_string()).unwrap_or_default() }
/// 主角：第一个有名字的人物；还没建角色时用故事里提到的人
fn lead(d: &Doc) -> String {
    d.actors.iter().find(|a| !a.name.is_empty()).map(|a| a.name.clone()).or_else(|| d.facts.iter().find(|f| f.label == "人物" && f.status == "confirmed").and_then(|f| f.value.split(['和', '、']).find(|x| !x.is_empty() && *x != "我").map(String::from))).unwrap_or_else(|| "画面里的人".into())
}
/// 这部片拍的东西：商品、店……没有就是空
fn subject(d: &Doc) -> String { lexicon::item("types", &d.video_type)["fields"].as_array().into_iter().flatten().find(|f| f["as"] == "subject").map(|f| answer(d, f["k"].as_str().unwrap_or(""))).unwrap_or_default().split(['，', ',', '。']).next().unwrap_or("").trim().to_string() }

/// 产品图是什么的图：“保温杯”的产品图
pub fn goods_name(d: &Doc) -> String { let s = subject(d); let n = s.rsplit('的').next().unwrap_or(&s).trim(); if n.is_empty() { "产品图".into() } else { format!("“{n}”的产品图") } }
/// 哪几镜里有产品：写到它的；一镜都没写到，当作全片都有
pub fn goods_in(d: &Doc) -> Vec<usize> {
    let s = subject(d); let n = s.rsplit('的').next().unwrap_or(&s).trim().to_string(); let word = crate::hear::goods(&n); let on: Vec<usize> = (0..d.shots.len()).filter(|&i| { let t = words(&d.shots[i]).concat(); ["产品", "商品"].iter().any(|w| t.contains(w)) || !n.is_empty() && t.contains(&n) || word.is_some_and(|w| t.contains(w)) }).collect(); if on.is_empty() { (0..d.shots.len()).collect() } else { on }
}
/// 按句号断开；引号里的话不拆开
fn sentences(t: &str) -> Vec<String> { cut_at(t, "。！？!?；;\n") }
fn cut_at(t: &str, marks: &str) -> Vec<String> {
    let (mut v, mut cur, mut q, l) = (vec![], String::new(), false, t.char_indices().collect::<Vec<_>>()); let mut open = 0;
    for (i, &(p, c)) in l.iter().enumerate() {
        match c { '“' | '「' | '『' => { q = true; open = p } '”' | '」' | '』' => q = false, _ => {} }
        // 引号里的话以句号、问号收尾，后面另起一句的，也从这里断；后面是“她问”的还是同一句
        let over = "”」』".contains(c) && marks.contains('。') && i > 0 && "。！？!?".contains(l[i - 1].1) && l.get(i + 1).is_some_and(|n| !"，,、；的".contains(n.1)) && crate::brief::speech(t, open..p + c.len_utf8()).is_some() && !crate::brief::answered(&t[p + c.len_utf8()..]);
        if marks.contains(c) && !q { if !cur.trim().is_empty() { v.push(cur.trim().to_string()) } cur.clear() } else { cur.push(c); if over { v.push(cur.trim().to_string()); cur.clear() } }
    }
    if !cur.trim().is_empty() { v.push(cur.trim().to_string()) } v
}
/// 两句接成一段：“你怎么不开灯？”后面不再多一个句号
fn join(l: &[String]) -> String { let mut o = String::new(); for x in l.iter().filter(|x| !x.trim().is_empty()) { if !o.is_empty() { o = stop(o.trim_end_matches('。')) } o += x.trim() } o }
/// 后半句是没写主语的“说：‘……’”（“小雅揉揉眼睛，说：‘谢谢师傅。’”）：和前半句是同一个人的同一个动作，不从逗号拆开
fn says_on(b: &str) -> bool { static SAYS: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| regex::Regex::new(r"^(?:(?:轻轻|慢慢|悄悄|默默|大声|小声|低声|轻声|高声|柔声|厉声|连声|立刻|马上|随即|转身|回头|抬头|低头|点头|摇头|微笑着?|苦笑着?|冷笑着?|笑着|哭着|喘着气?|红着眼|没好气|认真|平静|温柔|小心|开口|继续|缓缓|淡淡|赶紧|连忙|急忙|再次|只|又|便|就|才|还|也|却|然后|接着|最后|终于|忽然|突然)地?)*(?:说|问|喊|答|叫|吼|道|嚷|骂|念|嘀咕|嘟囔)(?:了一句|了句|道|着)?[：:]\s*“").unwrap()); SAYS.is_match(b) }
/// 把一段话拆成最多 n 个能单独拍的小段：先按句号，不够再按逗号；引号里的话不拆开
pub fn spread(text: &str, n: usize) -> Vec<String> {
    // “雨停的时候”“因为堵车”自己拍不成一镜，跟着后半句走
    let half = |t: &str| { let n = t.chars().count(); let bare = n <= 9 && !crate::who::doing(t) && ["夜", "晚上", "早上", "早晨", "清晨", "傍晚", "黄昏", "中午", "下午", "上午", "午后", "凌晨", "天", "周末", "里", "中", "上", "下", "旁", "边", "外", "内"].iter().any(|w| t.ends_with(w)); bare || ["的时候", "之后", "以后", "之前", "以前", "那天", "当天", "这天", "有一天", "这时", "此时", "当时", "后来"].iter().any(|w| t.ends_with(w)) || n > 2 && t.ends_with('时') || n > 2 && t.ends_with('后') && !["门后", "身后", "背后", "墙后", "树后", "窗后", "幕后"].iter().any(|w| t.ends_with(w)) || ["因为", "由于", "虽然", "尽管", "如果", "要是", "为了", "每当", "只要", "就在", "正当", "随着"].iter().any(|w| t.starts_with(w)) || ["就这样", "于是", "然后", "结果", "没想到", "谁知道"].contains(&t) /* 这几个字自己拍不成一镜 */ };
    let mut v = sentences(text); let n = n.max(1); let mut i = 0; while i + 1 < v.len() { if half(&v[i]) && !v[i].contains(['，', '“']) { let a = v.remove(i); v[i] = format!("{a}，{}", v[i]) } else { i += 1 } }
    while v.len() < n {
        // 从最长的一句里，挑离中间最近的逗号切开
        let best = v.iter().enumerate().filter_map(|(i, t)| { let p = cut_at(t, "，,"); if p.len() < 2 { return None } let all: usize = p.iter().map(|x| x.chars().count()).sum(); (1..p.len()).map(|k| (p[..k].join("，"), p[k..].join("，"))).filter(|(a, b)| a.chars().count() >= 3 && b.chars().count() >= 3 && !half(a.rsplit('，').next().unwrap_or(a)) && !says_on(b)).min_by_key(|(a, _)| (a.chars().count() * 2).abs_diff(all)).map(|x| (i, all, x)) }).max_by_key(|x| x.1);
        let Some((i, _, (a, b))) = best else { break }; v.splice(i..=i, [a, b]);
    }
    while v.len() > n { let i = (0..v.len() - 1).min_by_key(|i| v[*i].chars().count() + v[i + 1].chars().count()).unwrap(); let b = v.remove(i + 1); v[i] = join(&[std::mem::take(&mut v[i]), b]) }
    v
}
/// 台词在故事里的原话：改过的台词还记得它原来写的是哪一句
fn quote_of(l: &Line) -> &str { if l.quote.trim().is_empty() { l.text.trim() } else { l.quote.trim() } }
/// 这一句现在说的话；刚被清空、还没重新写的，先当作原话
fn says(l: &Line) -> &str { if l.text.trim().is_empty() { l.quote.trim() } else { l.text.trim() } }
fn told_now(l: &[&Line]) -> String { l.iter().map(|l| says(l)).collect() }
/// 故事里写着 q 的那一句，在台词表里是哪几条：拆成两句的，两条记着同一句原话
fn kept_as<'a>(lines: &'a [Line], q: &str) -> Vec<&'a Line> { let mut v: Vec<&Line> = lines.iter().filter(|l| quote_of(l) == q).collect(); if v.is_empty() { v = lines.iter().filter(|l| says(l) == q).take(1).collect() } v.sort_by_key(|l| l.start_ms); v }
/// 这段话里开口说的几句一共要念多久；台词改过、配过音的，按现在的算；不说了的不算
fn speech_ms(d: &Doc, t: &str) -> i64 {
    if !t.contains(['“', '「', '『', '"']) { return 0 }
    QUOTED.captures_iter(t).filter_map(|c| { let q = c[1].trim(); if d.mute.iter().any(|m| m == q) { return None } let own = d.lines.iter().find(|l| says(l) == q).map(|l| vec![l]).unwrap_or_else(|| { let v = kept_as(&d.lines, q); if v.is_empty() { d.lines.iter().find(|l| !l.quote.is_empty() && told_now(&kept_as(&d.lines, l.quote.trim())) == q).map(|l| kept_as(&d.lines, l.quote.trim())).unwrap_or_default() } else { v } });
        if own.is_empty() { crate::brief::speech(t, c.get(0)?.range()).map(|_| speech::estimate(d, &new_line(d, "", q, 0, 0)).ms) } else { Some(own.iter().map(|l| speech::estimate(d, l).ms).sum()) } }).filter(|ms| *ms > 0).map(|ms| ms + 200).sum()
}
/// 拍清楚这段话要多久：(最少, 正好)。一件事三到八秒，有人说话的至少说得完
fn need(d: &Doc, t: &str) -> (i64, i64) {
    let say = speech_ms(d, t); let act: i64 = sentences(t).iter().map(|x| (1500 + mask(x).chars().filter(|c| c.is_alphanumeric()).count() as i64 * 120).clamp(2500, 8000)).sum(); let least = if say > 0 { say + 500 } else { 2000 }.max(2000); (least, act.max(least))
}
/// 每件事先给够最少的，余下的按各自想要的分；整秒，合计恰好是 total
fn share(total: i64, least: &[i64], want: &[i64]) -> Vec<i64> {
    let (l, w): (i64, i64) = (least.iter().sum(), want.iter().sum()); if l >= total || w <= 0 { return split(total, least) }
    let v: Vec<i64> = if w <= total { want.to_vec() } else { least.iter().zip(want).map(|(a, b)| a + (b - a).max(0) * (total - l) / (w - l).max(1)).collect() }; let mut s = split(total, &v);
    // 取整以后不够的，向最宽裕的借
    for i in 0..s.len() { while s[i] < least[i] { let Some(j) = (0..s.len()).filter(|j| *j != i && s[*j] - 1000 >= least[*j].max(1000)).max_by_key(|j| s[*j] - least[*j]) else { break }; s[j] -= 1000; s[i] += 1000 } }
    s
}
/// 拍的是东西，没有人
fn things(d: &Doc) -> bool { lexicon::item("types", &d.video_type)["nopeople"] == true || (d.actors.is_empty() && !subject(d).is_empty()) }
/// 从头到尾没提到过人：拍的是风景。“谁”是在问，不算提到了人（“一条河一路上遇见了谁”）
pub fn nobody(d: &Doc) -> bool { d.actors.is_empty() && !d.facts.iter().any(|f| f.label == "人物") && { let firm = ["公司", "企业", "品牌", "工厂", "产品", "机构", "学校", "宣传"].iter().any(|w| d.custom_type.contains(w)); let t: String = d.form.get(&d.video_type).into_iter().flat_map(|m| m.values()).chain(d.scenes.iter().map(|s| &s.event)).chain(d.shots.iter().map(|s| &s.action)).cloned().chain([&d.story.goal, &d.story.obstacle, &d.story.low, &d.story.turn, &d.story.moment, &d.story.ending].map(|x| x.clone())).collect(); let t = ["空无一人", "没有人", "无人", "机器人"].iter().chain(if firm { &["我们", "你们", "您", "客户"][..] } else { &[] }).fold(t, |t, w| t.replace(w, "")); !t.trim().is_empty() && !["外公", "老公", "公主", "公子"].iter().any(|w| t.contains(w)) && !t.contains(|c| "他她我你您们人孩客师爷奶爸妈婆叔舅姑姨父母兄弟姐妹友郎娘儿女".contains(c)) } }
/// 全片最后一镜没有内容可写时，怎么收
fn close(d: &Doc, place: &str) -> Beat {
    let sure = !place.trim().is_empty(); let (t, x, c) = if things(d) { ("定格", format!("{}停在画面中央，画面停住", or(&subject(d), "主体")), "固定机位，画面停留") } else if d.video_type == "talk" { ("收尾", format!("{}说完最后一句，看着镜头停一下", lead(d)), "中近景，固定机位") } else if nobody(d) { ("收住", if sure { format!("画面停在{place}的远景上，慢慢静下来") } else { "画面停在远景上，慢慢静下来".into() }, "大全景，缓慢拉远") } else { ("背影", if sure { format!("{}的背影，再往前是{place}", lead(d)) } else { format!("{}的背影，画面留着一段距离", lead(d)) }, "固定机位，画面停留") };
    Beat { title: t.into(), text: x, w: 1, camera: c.into(), sound: "环境声渐弱收住".into(), own: false }
}
/// 没有新情节可写时，换景别把同一段拍完整；不编造故事
fn cover(d: &Doc, k: usize, place: &str) -> Beat {
    let (who, thing) = (lead(d), subject(d)); let sure = !place.trim().is_empty(); let place = place.trim();
    let l: Vec<(&str, String, &str)> = if things(d) { let x = or(&thing, "主体"); vec![("全貌", format!("{x}的全貌，轮廓和大小一眼看清"), "缓慢推近"), ("换个角度", format!("换一个角度看{x}的轮廓"), "缓慢环绕半圈"), ("质感", format!("贴近看{x}的表面和接缝"), "微距横移"), ("用起来", format!("一只手拿起{x}，再稳稳放下"), "固定机位，焦点跟手"), ("光线", format!("光从侧面扫过{x}"), "固定机位")] }
    else if d.video_type == "talk" && d.actors.is_empty() && !answer(d, "script").is_empty() { vec![("换个画面", "换一个画面，接着上一镜讲的内容，不出现新的东西".into(), "中近景，缓慢平移"), ("细节", "贴近看画面里的细节，配合旁白".into(), "近景，固定机位"), ("全貌", "拉开看全貌，配合旁白".into(), "中景，固定机位")] }
    else if d.video_type == "talk" { vec![("近一点", format!("{who}换到近一点的景别，继续对着镜头讲"), "中近景，固定机位"), ("侧一点", format!("{who}侧过一点身，仍然看着镜头讲，手势跟着语气走"), "近景，固定机位"), ("站定", format!("{who}站定，继续对着镜头讲"), "中景，固定机位")] } // 口播
    else if nobody(d) { vec![("全景", if sure { format!("拉开看全景，看清{place}的样子") } else { "拉开看全景，交代四周的环境".into() }, "大全景，缓慢推近"), ("细处", "贴近看画面里最小的动静".into(), "特写，焦点慢慢移动"), ("光线", "光线一点点变化，影子跟着移动".into(), "固定机位"), ("换个角度", "换一个角度，从低处往上看".into(), "低机位，缓慢上摇"), ("空镜", if sure { format!("只有{place}的空镜，留出一口气") } else { "空镜，留出一口气".into() }, "固定机位，画面停留")] }
    else { vec![("全景", if sure { format!("拉开看全景，看清{place}有多大、{who}站在哪里") } else { format!("拉开看全景，交代{who}身处的环境") }, "大全景，缓慢推近"), ("神情", format!("近看{who}的神情"), "近景，焦点跟住眼睛"), ("手上的动作", format!("{who}手上和脚下的动作"), "特写，跟着动作移动"), ("看见的东西", if sure { format!("顺着{who}的目光看过去，{place}的细节") } else { format!("顺着{who}的目光看过去，看清那里有什么") }, "主观视角，缓慢横移"), ("侧面", format!("从侧面跟着{who}，动作不停"), "侧面跟拍"), ("片刻停顿", format!("{who}停了一下，呼吸和眼神都看得清"), "固定机位，中近景"), ("背影", if sure { format!("{who}的背影，再往前是{place}") } else { format!("{who}的背影，画面留着一段距离") }, "背后跟拍，保持距离"), ("空镜", if sure { format!("只有{place}的空镜，留出一口气") } else { "没有人的空镜，留出一口气".into() }, "固定机位，画面停留")] };
    let (t, x, c) = &l[k % l.len()]; Beat { title: t.to_string(), text: x.clone(), w: 1, camera: c.to_string(), sound: if d.video_type == "talk" { "人声清楚，环境声很轻" } else { "延续环境声" }.into(), own: false }
}
/// 模板里的 {k} 换成用户填的内容；缺一项就用 | 后面的写法，都缺就是空
fn fill(d: &Doc, t: &str) -> String {
    t.split('|').find_map(|p| { let mut o = p.to_string(); while let Some(a) = o.find('{') { let b = o[a..].find('}')? + a; let v = answer(d, &o[a + 1..b]); if v.is_empty() { return None } o.replace_range(a..=b, v.trim_end_matches('。')) } Some(o) }).unwrap_or_default()
}
/// 场景里定下的；没定过的，故事里只说到一处时就是那一处。说到好几处的不拿第一处套全片
fn place_of(d: &Doc) -> String { if let Some(s) = d.scenes.first().filter(|s| !s.place.name.is_empty()) { return s.place.name.clone() } let mut l = [Scene { id: "S01".into(), ..Default::default() }]; seek_places(d, &mut l); std::mem::take(&mut l[0].place.name) }

/// 每一段写了什么。没填的必答项是空的；选填的没填就不编这一段
fn sections(d: &Doc) -> Vec<Beat> {
    let film = d.video_type == "film" || d.video_type.is_empty(); let s = &d.story; let ty = lexicon::item("types", &d.video_type);
    let v: Vec<Beat> = if film {
        [("开场", or(&s.goal, &answer(d, "goal")), 18), ("阻碍", or(&s.obstacle, &answer(d, "obstacle")), 32), ("低点", s.low.clone(), 30), ("转折", s.turn.clone(), 25), ("高潮", or(&s.moment, &answer(d, "moment")), 45), ("结尾", or(&s.ending, &answer(d, "ending")), 30)].into_iter().map(|(t, x, w)| Beat { title: t.into(), own: !x.trim().is_empty(), text: x.trim().into(), w, ..Default::default() }).collect()
    } else {
        ty["beats"].as_array().into_iter().flatten().filter_map(|b| { let k = b[1].as_str()?; let text = fill(d, b[3].as_str().unwrap_or(""));
            let f = ty["fields"].as_array().and_then(|a| a.iter().find(|x| x["k"] == k)); if text.is_empty() && f.is_some_and(|x| x["opt"] == true) { return None }
            if let Some(w) = f.and_then(|x| x["when"].as_str()) && !d.checks.get(&d.video_type).is_some_and(|c| c.iter().any(|x| x == w)) { return None }
            let text = crate::hear::thing(&text); Some(Beat { title: b[0].as_str()?.into(), own: !text.is_empty(), text, w: b[2].as_i64()?, ..Default::default() }) }).collect()
    };
    if v.is_empty() { vec![Beat { title: "主体".into(), w: 100, ..Default::default() }] } else { v }
}
/// 各镜的机位和声音，按在片子里的位置轮着来
fn rhythm(d: &Doc, i: usize, n: usize) -> (&'static str, &'static str) {
    let talk = d.video_type == "talk"; let j = if i == 0 { 0 } else if i + 1 == n { 5 } else { 1 + (i - 1) % 4 };
    let cams = if talk { let m = if answer(d, "camera_mode") == "轻微推进" { ["中景，缓慢轻微推进", "中近景，缓慢轻微推进"] } else { ["中景，固定机位", "中近景，固定机位"] }; [m[0], m[1], m[1], m[0], m[1], m[0]] } else if things(d) { ["缓慢推近，先看清整体", "侧面平移，跟着手上的动作", "切近景，停在细节上", "先听声音，再切到声源", "缓慢横移，焦点停在质感上", "中景，画面停留片刻"] } else if nobody(d) { ["低机位缓慢推近，交代地点", "缓慢平移，跟着画面里的动静", "切近景，停在细节上", "先听声音，再切到声源", "缓慢横移，焦点由近到远", "大全景，画面停留片刻"] } else { ["低机位跟拍，交代地点与人物方向", "肩后视角，跟着人物的目光", "切近景，停在表情上", "先听声音，再切到声源", "缓慢横移，焦点跟住眼睛", "中景，画面停留片刻"] };
    (cams[j], if talk { "人声清楚，环境声很轻" } else { ["环境声先入", "环境声渐强", "环境声留出空白", "关键声音清楚出现", "前后留停顿", "环境声渐弱收住"][j] })
}
/// 一段话分成几镜：一句一镜；太多放不下的并起来，太少、又拍得久的按逗号再分
fn pieces(t: &str, total: i64) -> Vec<String> { let most = (total / 3000).max(1) as usize; spread(t, sentences(t).len().clamp(((total / 7000).max(1) as usize).min(most), most)) }
/// “见外婆一面”“时间来不及了”：只答了几个字，拍成看得见的一镜
fn framed(d: &Doc, t: &str, goal: bool) -> String {
    static WANT: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| regex::Regex::new(r"^(?:[他她我]|主角)?(?:最|就|只|一心)*(?:想要?|希望|打算|要)").unwrap()); let who = lead(d); let who = if who == "画面里的人" { "主角".into() } else { who }; let x = t.trim().trim_end_matches(['。', '！']); if x.chars().count() > 14 || x.contains(['，', '“', '。']) || things(d) || nobody(d) { return t.into() }
    // “想赶在天黑前到家”去掉“想”；“想念奶奶”“想起了妈妈”“想通了”“要命”里的是词的一部分，不去
    let y = x.strip_prefix(who.as_str()).unwrap_or(x); let cut = WANT.find(y).filter(|m| { let (w, r) = (m.as_str(), &y[m.end()..]); !r.is_empty() && !r.starts_with('的') /* “想要的只是一个拥抱” */ && !(w.ends_with('想') && r.starts_with(['念', '起', '通', '到', '象', '法', '必', '不', '开', '家', '着', '过', '了', '来', '去'])) && !(w.ends_with('要') && !w.ends_with("想要") && r.starts_with(['命', '紧', '么', '不', '是', '求', '害', '点', '素', '好', '价', '领', '塞'])) }).map_or(0, |m| m.end());
    if goal { format!("{who}出场，心里想的是：{}", &y[cut..]) } else { format!("挡在{who}面前的是：{x}") }
}
/// 把要拍的几件事排进 total：够拍就按各自要多久分；拍不满先放长，再把只答了几个字的（spare：在最前面还是后三分之一）拍出来，还空着的才补全景、神情和空镜。last：全片到这里结束
fn lay(d: &Doc, mut own: Vec<Beat>, spare: Vec<(bool, Beat)>, total: i64, place: &str, last: bool, k: &mut usize) -> Vec<(Beat, i64)> {
    let room = |b: &Beat| { let (a, n) = need(d, &b.text); (n * 8 / 5).clamp(8000, 12_000).max(a) }; let sum = |l: &[Beat]| l.iter().map(room).sum::<i64>();
    for (front, b) in spare { if sum(&own) + 2500 > total { break } let at = if front { 0 } else { own.len() - own.len() / 3 }; own.insert(at, b) }
    let left = total - sum(&own); let n = own.len();
    if left < 2500 && n > 0 { let (a, w): (Vec<i64>, Vec<i64>) = own.iter().map(|b| { let x = need(d, &b.text); (x.0, (x.1 * b.w.max(1) / 100).max(x.0)) }).unzip(); let l = share(total, &a, &w); return own.into_iter().zip(l).collect() }
    let more = ((left + 3000) / 6000).max(1) as usize; let each = left / more as i64; let ended = own.last().is_some_and(|b| b.title == "结尾"); let tail = last && !ended && (more > 1 || n > 0); let mid = more - tail as usize;
    // 空镜放在哪几处：先均匀插在情节之间，插满了再放到开头、结尾
    let mut gap = vec![0usize; n + 1]; if n == 0 { gap[0] = mid } else if n == 1 { gap[0] = mid.div_ceil(2); gap[1] = mid / 2 } else if mid < n { for j in 0..mid { gap[(j + 1) * n / (mid + 1)] += 1 } } else { let order: Vec<usize> = (1..n).chain([0, n]).collect(); for j in 0..mid { gap[order[j % order.len()]] += 1 } }
    let mut row: Vec<(Beat, i64)> = vec![]; let mut add = |row: &mut Vec<(Beat, i64)>, m: usize| for _ in 0..m { row.push((cover(d, *k, place), each)); *k += 1 };
    for (i, b) in own.into_iter().enumerate() { add(&mut row, gap[i]); let l = room(&b); row.push((b, l)) } add(&mut row, gap[n]); if tail { row.push((close(d, place), each)) }
    let least: Vec<i64> = row.iter().map(|(b, _)| if b.own { need(d, &b.text).0 } else { 2000 }).collect(); let l = share(total, &least, &row.iter().map(|x| x.1).collect::<Vec<_>>()); row.into_iter().zip(l).map(|((b, _), l)| (b, l)).collect()
}

#[derive(Serialize, Clone, Debug)]
pub struct Overrun { pub from_ms: i64, pub to_ms: i64, pub need_ms: i64, pub have_ms: i64, pub events: Vec<String> }

/// 动作排时：发生时刻不动，持续时长不动，其余按预计时长分配。放不下就返回超时说明。
pub fn schedule(events: &[Event], total: i64) -> (Vec<(i64, i64)>, Vec<Overrun>) {
    let (mut out, mut over) = (vec![(0, 0); events.len()], vec![]);
    let mut i = 0; let mut t0 = events.first().map_or(0, |e| e.at_ms.clamp(0, (total - 1000).max(0)));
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

fn tight(t: &str) -> String { t.chars().filter(|c| !c.is_whitespace()).collect() }
/// 口播稿拆出来的台词，照时间先后
fn script_rows(d: &Doc) -> Vec<&Line> { let mut v: Vec<&Line> = d.lines.iter().filter(|l| l.from == "script").collect(); v.sort_by_key(|l| l.start_ms); v }
/// 口播稿断成一句句
fn script_sents(d: &Doc) -> Vec<String> {
    let mut v: Vec<String> = vec![]; let mut cur = String::new();
    for c in answer(d, "script").chars() { if c != '\n' { cur.push(c) } if "。！？!?；;\n".contains(c) { let t = cur.trim().to_string(); if t.chars().any(|c| c.is_alphanumeric()) { v.push(t) } else if let Some(l) = v.last_mut() { l.push_str(&t) } cur.clear() } } if !cur.trim().is_empty() { v.push(cur.trim().into()) } v
}
/// 口播稿拆成一句句台词，按语速排开；稿子没变就不动。在台词页改过字的、录过音的，按原句带过来，不拿稿子盖掉
pub fn script_lines(d: &Doc) -> Option<Vec<Line>> {
    if d.video_type != "talk" { return None } let sents = script_sents(d); if sents.is_empty() { return None } let old = script_rows(d); let mut used = std::collections::BTreeSet::new();
    let who = d.actors.first().map(|a| a.id.clone()).unwrap_or_else(|| "narrator".into()); let mut v: Vec<Line> = d.lines.iter().filter(|l| l.from != "script").cloned().collect(); let mut ls: Vec<Line> = vec![];
    let mut at = 0; while let Some(t) = sents.get(at) {
        // 台词一行里写了两三句的，几句一起认
        let run = |l: &Line| { let x = tight(&l.text); let mut s = String::new(); (at..sents.len().min(at + 12)).take_while(|_| !x.is_empty()).find_map(|j| { s += &tight(&sents[j]); (s == x).then_some(j + 1 - at) }) };
        let hit = old.iter().filter(|l| !used.contains(&l.id)).filter_map(|l| run(l).map(|n| (n, l))).min_by_key(|x| std::cmp::Reverse(x.0)); at += hit.map_or(1, |x| x.0);
        let l = hit.map(|x| x.1).or_else(|| old.iter().find(|l| !used.contains(&l.id) && l.quote.trim() == t && !sents.iter().any(|x| x == l.text.trim())));
        if let Some(l) = l { used.insert(l.id.clone()); ls.push((*l).clone()); continue } let id = crate::brief::next_id(d.lines.iter().chain(&ls).map(|l| l.id.as_str()), "D"); ls.push(Line { id, actor_id: who.clone(), text: t.clone(), quote: t.clone(), tone: "自然".into(), speed: "natural".into(), locked: true, from: "script".into(), ..Default::default() })
    }
    if old.iter().map(|l| &l.id).eq(ls.iter().map(|l| &l.id)) && old.last().is_none_or(|l| l.end_ms <= d.duration_ms) { return None }
    let need: Vec<i64> = ls.iter().map(|l| speech::estimate(d, l).ms.max(600)).collect(); let sum: i64 = need.iter().sum(); let n = ls.len() as i64; let total = d.duration_ms; let mut t = 0;
    // 念得完就把空余均分成停顿；念不完按比例压进片长，检查里会给出改片长的办法
    let gap = ((total - sum) / n.max(1)).clamp(0, 1500); let lead = if sum < total { ((total - sum - gap * n) / 2).clamp(0, 1000) } else { 0 }; t += lead;
    for (l, w) in ls.iter_mut().zip(&need) { let w = if sum > total { (w * total / sum).max(100) } else { *w }; l.start_ms = t.min(total - 100); l.end_ms = (t + w).min(total); t += w + gap }
    // 换镜的地方落在整秒上：一段段生成是按整秒收费的，切在 12.1 秒要多付一秒
    let mut at: Vec<(i64, i64)> = ls.iter().map(|l| (l.start_ms, l.end_ms)).collect(); for i in turns(&at) { if i == 0 { continue } let (a, b) = (at[i - 1].1, at[i].0); if b / 1000 * 1000 >= a { continue } let mut push = (b + 999) / 1000 * 1000 - b; for x in at.iter_mut().skip(i) { x.0 += push; x.1 += push } for j in i + 1..at.len() { let room = at[j].0 - at[j - 1].1; let back = push.min((room - 50).max(0)); push -= back; for x in at.iter_mut().skip(j) { x.0 -= back; x.1 -= back } if push <= 0 { break } } }
    if at.last().is_some_and(|x| x.1 <= total) { for (l, x) in ls.iter_mut().zip(at) { (l.start_ms, l.end_ms) = x } }
    v.extend(ls); v.sort_by_key(|l| l.start_ms); Some(v)
}
/// 口播哪几句起换一镜：一镜不超过 12 秒
fn turns(at: &[(i64, i64)]) -> Vec<usize> { let mut v: Vec<usize> = vec![]; let mut from = 0; for (i, x) in at.iter().enumerate() { if v.is_empty() || x.1 - from > 12_000 { from = if v.is_empty() { 0 } else { x.0 }; v.push(i) } } v }
/// 口播片整篇念完要多久
pub fn script_ms(d: &Doc) -> i64 { d.lines.iter().filter(|l| l.from == "script").map(|l| speech::estimate(d, l).ms.max(600) + 200).sum::<i64>() }

/// 把一镜切成几段，每段不超过 max，刀口尽量平均，不落在一句话中间。busy 是每句话的起止。怎么都避不开（一句话比一段还长）就平均切
fn cuts(len: i64, max: i64, busy: &[(i64, i64)]) -> Vec<i64> {
    let least = ((len + max - 1) / max) as usize; let even = |n: usize| split(len, &vec![1; n]);
    for n in least..=least * 2 {
        let mut t = 0; let ideal: Vec<i64> = even(n)[..n - 1].iter().map(|l| { t += l; t }).collect(); let min = (max / 4).min(1000);
        let mut at: Vec<i64> = ideal.iter().copied().chain(busy.iter().flat_map(|b| [b.0, b.1])).filter(|t| *t > 0 && *t < len && !busy.iter().any(|b| b.0 < *t && *t < b.1)).chain([0, len]).collect(); at.sort(); at.dedup();
        // go[j]：切到 at[j] 为止，离平均切的地方一共差多少，刀都落在哪
        let mut go: Vec<Option<(i64, Vec<i64>)>> = at.iter().map(|t| (*t == 0).then(|| (0, vec![0]))).collect();
        for k in 0..n { let want = ideal.get(k).copied().unwrap_or(len); go = at.iter().map(|t| go[at.partition_point(|a| *a < t - max)..at.partition_point(|a| *a <= t - min)].iter().flatten().filter(|_| k + 1 < n || *t == len).min_by_key(|g| g.0).map(|g| (g.0 + (t - want).abs(), [&g.1[..], &[*t]].concat()))).collect() }
        if let Some((_, l)) = go.pop().flatten() { return l.windows(2).map(|w| w[1] - w[0]).collect() }
    }
    even(least)
}
/// 同一场里超过上限的镜头拆开。先把原来的动作按句子分，分不开就换景别接着拍
pub fn cap(d: &Doc, shots: Vec<Shot>, max: i64) -> Vec<Shot> {
    let max = max.max(2000); let mut out: Vec<Shot> = vec![]; let mut k = 0; let mut used: std::collections::BTreeSet<String> = shots.iter().map(|s| s.id.clone()).collect();
    for s in shots {
        let len = s.end_ms - s.start_ms; if len <= max { out.push(s); continue }
        let parts = cuts(len, max, &d.lines.iter().filter(|l| spoken(l, &s)).map(|l| (l.start_ms - s.start_ms, l.end_ms - s.start_ms)).collect::<Vec<_>>()); let n = parts.len(); let p = if d.video_type == "talk" || s.filler { vec![s.action.clone()] } else { spread(&s.action, n) }; let place = d.scene(&s.scene_id).map(|x| x.place.name.clone()).filter(|x| !x.is_empty()).unwrap_or_else(|| if d.scenes.len() < 2 { place_of(d) } else { String::new() }); let mut t = s.start_ms;
        for (i, l) in parts.into_iter().enumerate() {
            let mut x = if i == 0 { s.clone() } else { let mut j = 1; let id = loop { let id = format!("{}{}", s.id, (b'a' + (j - 1) as u8) as char); if used.insert(id.clone()) { break id } j += 1; if j > 26 { break crate::app::token(3) } }; Shot { id, state_in: String::new(), state_out: String::new(), still: String::new(), still_prev: vec![], still_ok: false, picks: vec![], prompt: String::new(), locked: false, edited: false, note: if s.note.starts_with("后期字幕：") { String::new() } else { s.note.clone() }, ..s.clone() } };
            match p.get(i) { Some(a) => { x.action = a.clone(); if i > 0 { x.title = short(a, 8) } } None => { let c = cover(d, k, &place); k += 1; x.title = c.title; x.actors = cast_or(d, &c.text, &x.actors); x.action = c.text; x.camera = c.camera; x.sound = c.sound; x.filler = true } }
            if i == 0 { x.state_out.clear() } if i + 1 == n { x.state_out = s.state_out.clone() }
            x.start_ms = t; t += l; x.end_ms = t; out.push(x)
        }
    }
    link_states(&mut out); out
}
fn cast(d: &Doc, t: &str) -> Vec<String> { let l: Vec<String> = d.actors.iter().filter(|a| names(d, t, a)).map(|a| a.id.clone()).collect(); if l.is_empty() && d.actors.len() == 2 && (crate::who::pair(t) || MANY.iter().any(|w| t.contains(w))) { d.actors.iter().map(|a| a.id.clone()).collect() } else { l } } // “两个剑客”就是他们俩
/// 这段话拍的是谁：写了名字的就是他们；空镜没有人；没写的当是 who
fn cast_or(d: &Doc, t: &str, who: &[String]) -> Vec<String> { let l = cast(d, t); if !l.is_empty() { l } else if t.contains("空镜") { vec![] } else { who.to_vec() } }
/// 场次内容的指纹：和排镜头时不一样，说明镜头还是旧的
pub fn told(s: &Scene) -> String { format!("{}|{}", s.event.trim(), s.carry.trim()) }
fn carry_on(s: &Scene, last: &mut Shot) { if !s.carry.trim().is_empty() { last.state_out = s.carry.trim().into() } }
/// 补上的全景、神情、空镜；自己改过、锁定的就不算了
fn idle(s: &Shot) -> bool { s.filler && !s.edited && !s.locked }
/// 顺着读一遍，写清每一镜拍的是谁。看不出“他”是谁的留空，检查里会问；自己定过的不动
pub fn tag(d: &Doc, shots: &mut [Shot], all: bool) { if d.video_type == "talk" { for s in shots.iter_mut().filter(|s| s.actors.is_empty()) { s.actors = d.actors.iter().take(1).map(|a| a.id.clone()).collect() } return } let mut t = Trail::default(); for s in shots { let l = if idle(s) { cast(d, &s.action) } else { let said = talk(d, &s.action, &mut t.clone()); let mut l = follow(d, &mut t, &s.action); for a in said.into_iter().filter(|x| !x.off).filter_map(|x| x.who).filter(|a| a != "narrator") { if !l.contains(&a) { l.push(a) } } l }; if (all || s.actors.is_empty()) && !s.locked && !s.edited { s.actors = l } } }
/// 一句一句往下读：“林晚推开门。她把灯打开。”
fn follow(d: &Doc, trail: &mut Trail, t: &str) -> Vec<String> { let mut v: Vec<String> = vec![]; for x in sentences(t) { for a in trail.read(d, &x) { if !v.contains(&a) { v.push(a) } } } v }
/// 排成镜头：编号、起止、机位、声音
fn roll(d: &Doc, sc: &str, start: i64, row: Vec<(Beat, i64)>) -> Vec<Shot> {
    let n = row.len(); let mut t = start; row.into_iter().enumerate().map(|(i, (b, l))| { let (cam, snd) = rhythm(d, i, n); let a = t; t += l; Shot { id: format!("{sc}-H{:02}", i + 1), scene_id: sc.into(), title: b.title, start_ms: a, end_ms: t, action: b.text, camera: or(&b.camera, cam), sound: or(&b.sound, snd), filler: !b.own, ..Default::default() } }).collect()
}
/// 一段内容分成几件事
fn own_of(title: &str, text: &str, w: i64, total: i64) -> Vec<Beat> { let p = pieces(text, total); let n = p.len(); p.into_iter().map(|t| Beat { title: if n == 1 && !title.is_empty() { title.into() } else { short(&t, 8) }, text: t, w, own: true, ..Default::default() }).collect() }
/// 按一场戏写下的内容排这一场的镜头
fn film_scene(d: &Doc, sc: &Scene, own: Vec<Beat>, last: bool, k: &mut usize) -> Vec<Shot> {
    let mut v = roll(d, &sc.id, sc.start_ms, lay(d, own, vec![], (sc.end_ms - sc.start_ms).max(500), &sc.place.name, last, k)); if let Some(l) = v.last_mut() { carry_on(sc, l) } v
}
/// 分场表里的一场：写了内容的按内容；只起了名字的，名字也算（“码头重逢”），“阻碍”“第 2 场”这种不算
fn scene_beats(s: &Scene, len: i64) -> Vec<Beat> {
    let t = s.title.trim(); let plain = t.is_empty() || ["开场", "阻碍", "低点", "转折", "高潮", "结尾", "主场景", "主体", "对决", "新的一场", "新场次"].contains(&t) || t.starts_with('第') && t.ends_with('场'); let text = if s.event.trim().is_empty() && !plain { t } else { s.event.trim() }; if text.is_empty() { vec![] } else { own_of("", text, 100, len) }
}
/// 只重排指定的几场，其他场次的镜头原样保留
pub fn refresh(d: &Doc, ids: &[String]) -> (Vec<Scene>, Vec<Shot>) {
    let d = &current(d); let mut scenes = d.scenes.clone(); let mut shots = vec![]; let mut k = 0; let n = scenes.len(); let mut spot = scenes.clone(); seek_places(d, &mut spot);
    for (i, s) in scenes.iter_mut().enumerate() { if ids.contains(&s.id) { s.place.clone_from(&spot[i].place); s.env.clone_from(&spot[i].env) } if !ids.contains(&s.id) { shots.extend(d.shots.iter().filter(|x| x.scene_id == s.id).cloned()); continue } s.planned = told(s); let own = scene_beats(s, s.end_ms - s.start_ms); let mut v = film_scene(d, s, own, i + 1 == n, &mut k); tag(d, &mut v, true); shots.extend(keep_own(d, v, false)) }
    relink(d, &mut shots); (scenes, shots)
}
/// 两段话有多像：两个字两个字地比，0 到 1
fn alike(a: &str, b: &str) -> f64 { let two = |t: &str| { let c: Vec<char> = t.chars().filter(|c| c.is_alphanumeric()).collect(); c.windows(2).map(|w| (w[0], w[1])).collect::<std::collections::BTreeSet<_>>() }; let (x, y) = (two(a), two(b)); let n = x.len().min(y.len()); if n == 0 { 0.0 } else { x.intersection(&y).count() as f64 / n as f64 } }
/// 沿用同编号镜头已确认的画面和表演；锁定的、用户亲手写的镜头整个留下，秒数也不变，别的镜头给它让位。whole：整部片一起重排
pub fn keep_own(d: &Doc, shots: Vec<Shot>, whole: bool) -> Vec<Shot> {
    // 画好的图、表演和选的词条跟着画面内容走：先找文字一样的旧镜头（同编号的优先），没有再按编号沿用。编号是按位置发的，故事前面加一句，后面的图不该跟着错一位
    let mut v = shots; let mut used = vec![false; d.shots.len()]; let mut src: Vec<Option<usize>> = vec![None; v.len()];
    for (i, s) in v.iter().enumerate() { if s.action.trim().is_empty() { continue } if let Some(j) = (0..d.shots.len()).filter(|&j| !used[j] && d.shots[j].action == s.action).min_by_key(|&j| d.shots[j].id != s.id) { used[j] = true; src[i] = Some(j) } }
    for (i, s) in v.iter().enumerate() { if src[i].is_none() && let Some(j) = d.shots.iter().position(|o| o.id == s.id).filter(|&j| !used[j]) { used[j] = true; src[i] = Some(j) } }
    for (s, j) in v.iter_mut().zip(src) { if let Some(o) = j.map(|j| &d.shots[j]) { let same = o.action == s.action; s.still = o.still.clone(); s.still_prev = o.still_prev.clone(); s.acting = o.acting.clone(); s.picks = o.picks.clone(); if s.note.is_empty() { s.note = o.note.clone() } s.still_ok = o.still_ok && same } }
    // 没被哪一镜接走的旧图（那一镜被拆开了、改了几个字）：挂到最像的、还没有图的一镜上，标成没确认。花过积分的图不丢
    for o in d.shots.iter().enumerate().filter(|(j, o)| !used[*j] && !o.still.is_empty()).map(|x| x.1) { if let Some(s) = v.iter_mut().filter(|s| s.still.is_empty()).map(|s| (alike(&s.action, &o.action), s)).filter(|x| x.0 >= 0.5).reduce(|a, b| if b.0 > a.0 { b } else { a }).map(|x| x.1) { s.still = o.still.clone(); s.still_prev = o.still_prev.clone(); s.still_ok = false } } // 一样像的取前面那一镜
    let mine: Vec<&Shot> = d.shots.iter().filter(|o| (o.locked || o.edited) && (whole || v.iter().any(|s| s.scene_id == o.scene_id))).collect(); if mine.is_empty() || v.is_empty() { return v }
    // 口播和打斗的时间是跟着句子、动作定死的：留下的那一镜原来在第几秒，现在还在第几秒
    if d.video_type == "talk" && !answer(d, "script").is_empty() || d.video_type == "action" && !d.events.is_empty() { return overlay(v, &mine) }
    let mut total: std::collections::BTreeMap<String, i64> = v.iter().fold(Default::default(), |mut m, s| { *m.entry(s.scene_id.clone()).or_insert(0) += s.end_ms - s.start_ms; m }); let mut order: Vec<String> = vec![]; for s in &v { if !order.contains(&s.scene_id) { order.push(s.scene_id.clone()) } } let from = v[0].start_ms; let mut held: std::collections::BTreeSet<String> = Default::default();
    for o in mine {
        let k = d.shots.iter().position(|x| x.id == o.id).unwrap(); let free = |s: &Shot| !held.contains(&s.id);
        // 写着同一件事的那一镜；没有就同编号的
        let best = v.iter().enumerate().filter(|(_, s)| free(s)).map(|(i, s)| (i, if s.action == o.action { 9.0 } else { alike(&s.action, &o.action) } + if s.id == o.id { 0.5 } else { 0.0 })).max_by(|a, b| a.1.total_cmp(&b.1)).filter(|x| x.1 >= 0.5).map(|x| x.0);
        let at = match best { Some(i) => i, None => { // 新的分镜里没有它的位置：跟在它原来前面那一镜的后面
            let i = d.shots[..k].iter().rev().find_map(|p| v.iter().position(|s| s.id == p.id)).map(|i| i + 1).unwrap_or_else(|| if k == 0 { 0 } else { v.partition_point(|s| s.start_ms <= o.start_ms) }).min(v.len()); let sc = v.get(i.saturating_sub(1)).map(|s| s.scene_id.clone()).unwrap_or_default(); v.insert(i, Shot { id: format!("\u{1}{}", o.id), scene_id: sc, ..Default::default() }); i } };
        let (id, sc) = (v[at].id.clone(), v[at].scene_id.clone()); if id != o.id && let Some(x) = v.iter_mut().find(|x| x.id == o.id) { x.id = id.trim_start_matches('\u{1}').into(); if x.id == o.id { x.id = format!("{}x{}", o.id, crate::app::token(2)) } }
        let clean = |t: &str| t.trim().trim_matches(['。', '，', '；', ' ']).to_string(); let (new, own) = (clean(&v[at].action), clean(&o.action)); let more: Vec<(bool, String)> = match new.find(&own).filter(|_| !own.is_empty() && best.is_some()) { Some(p) => [(true, clean(&new[..p])), (false, clean(&new[p + own.len()..]))].into_iter().filter(|x| x.1.chars().filter(|c| c.is_alphanumeric()).count() >= 4).collect(), None => vec![] };
        held.insert(o.id.clone()); let len = o.end_ms - o.start_ms; let (a, z) = (v[at].start_ms, v[at].end_ms); let was = v[at].clone(); v[at] = Shot { scene_id: sc, start_ms: a, end_ms: a + len, ..o.clone() };
        for (before, t) in more { let x = Shot { id: format!("{}x{}", o.id, crate::app::token(2)), title: short(&t, 8), actors: vec![], action: t, start_ms: a, end_ms: z, still: String::new(), still_prev: vec![], still_ok: false, ..was.clone() }; let i = v.iter().position(|s| s.id == o.id).unwrap(); v.insert(if before { i } else { i + 1 }, x) }
        v.retain(|s| held.contains(&s.id) || { let t = clean(&s.action); t.chars().count() < 4 || !own.contains(&t) });
    }
    // 整部一起重排时，留下的镜头把一场挤满了，就向宽裕的场借时间：整部片还是那么长。没留下的镜头每个算两秒，占位的可以不要
    if whole {
        let bare = |sc: &str| v.iter().filter(|s| s.scene_id == sc).map(|s| if held.contains(&s.id) { s.end_ms - s.start_ms } else if s.filler { 0 } else { 2000 }).sum::<i64>(); let spare: Vec<i64> = order.iter().map(|sc| total[sc] - bare(sc)).collect();
        let deal = |n: i64, w: Vec<i64>| { let mut on: Vec<usize> = (0..w.len()).filter(|i| w[*i] > 0).collect(); on.sort_by_key(|i| std::cmp::Reverse(w[*i])); on.truncate((n / 1000).max(1) as usize); /* 整秒整秒地借 */ let l = split(n, &on.iter().map(|i| w[*i]).collect::<Vec<_>>()); let mut o = vec![0; w.len()]; for (i, x) in on.into_iter().zip(l) { o[i] = x } o };
        let (room, lack): (Vec<i64>, Vec<i64>) = spare.iter().map(|x| ((*x).max(0), (-x).max(0))).unzip(); let n = room.iter().sum::<i64>().min(lack.iter().sum());
        if n > 0 { for ((sc, give), get) in order.iter().zip(deal(n, room)).zip(deal(n, lack)) { *total.get_mut(sc).unwrap() += get - give } }
    }
    // 每一场的时长不变：别的镜头让出时间，实在放不下先去掉占位的
    let mut out: Vec<Shot> = vec![]; let mut t = from;
    for sc in order {
        let mut l: Vec<Shot> = v.iter().filter(|s| s.scene_id == sc).cloned().collect(); let all = total.get(&sc).copied().unwrap_or(0); let len = |s: &Shot| s.end_ms - s.start_ms;
        loop { let rest = all - l.iter().filter(|s| held.contains(&s.id)).map(len).sum::<i64>(); let n = l.iter().filter(|s| !held.contains(&s.id)).count() as i64; if n == 0 || rest >= n * 2000 { break } let Some(i) = l.iter().position(|s| s.filler && !held.contains(&s.id)) else { break }; l.remove(i); }
        // 这一场只剩留下的那几镜、又撑不满：补上全景、神情这些，不然镜头合计比片长短一截，要人自己去对齐。全片都是留下的就不补，由检查去问
        let rest = all - l.iter().map(len).sum::<i64>(); if rest > 0 && l.iter().all(|s| held.contains(&s.id)) && v.iter().any(|s| !held.contains(&s.id)) {
            if rest < 1000 { if let Some(s) = l.last_mut() { s.end_ms += rest } } else { let place = d.scene(&sc).or(d.scenes.first()).map(|x| x.place.name.clone()).unwrap_or_default(); let mut k = out.len(); let row = lay(d, vec![], vec![], rest, &place, false, &mut k); for mut s in roll(d, &sc, 0, row) { s.id = format!("{}x{}", s.id, crate::app::token(2)); s.actors = cast(d, &s.action); l.push(s) } }
        }
        let rest = all - l.iter().filter(|s| held.contains(&s.id)).map(len).sum::<i64>(); let other: Vec<usize> = (0..l.len()).filter(|i| !held.contains(&l[*i].id)).collect(); let least: Vec<i64> = other.iter().map(|i| need(d, &l[*i].action).0).collect(); let want: Vec<i64> = other.iter().map(|i| len(&l[*i]).max(1000)).collect(); let lens = share(rest.max(other.len() as i64 * 1000), &least, &want);
        let mut it = lens.into_iter(); for s in &mut l { let n = if held.contains(&s.id) { len(s) } else { it.next().unwrap_or(1000) }; s.start_ms = t; t += n; s.end_ms = t } out.extend(l)
    }
    out
}
/// 留下的镜头可能让哪一场变长了、别的场让出了时间：分场的起止跟着镜头走。总长对不上的不动，由检查去问
fn fit_scenes(scenes: &mut [Scene], shots: &[Shot]) {
    if shots.last().map(|x| x.end_ms) != scenes.last().map(|x| x.end_ms) { return }
    for s in scenes { let mut l = shots.iter().filter(|x| x.scene_id == s.id); if let Some(a) = l.next() { s.start_ms = a.start_ms; s.end_ms = l.last().unwrap_or(a).end_ms } }
}
/// 留下的镜头钉在原来的时间上，新排的镜头填它们之间的空
fn overlay(v: Vec<Shot>, mine: &[&Shot]) -> Vec<Shot> {
    let end = v.last().map_or(0, |s| s.end_ms); let mut own: Vec<Shot> = mine.iter().filter(|o| o.start_ms < end).map(|o| Shot { end_ms: o.end_ms.min(end), ..(*o).clone() }).collect(); own.sort_by_key(|s| s.start_ms); let mut out: Vec<Shot> = vec![]; let mut t = 0; let mut used: std::collections::BTreeSet<String> = own.iter().map(|s| s.id.clone()).collect();
    let fill = |out: &mut Vec<Shot>, used: &mut std::collections::BTreeSet<String>, a: i64, z: i64| { if z <= a { return } let mut l: Vec<Shot> = v.iter().filter(|s| s.start_ms.max(a) < s.end_ms.min(z)).map(|s| Shot { start_ms: s.start_ms.max(a), end_ms: s.end_ms.min(z), ..s.clone() }).collect();
        while l.len() > 1 { let Some(i) = l.iter().position(|s| s.end_ms - s.start_ms < 1000) else { break }; let s = l.remove(i); if i > 0 { l[i - 1].end_ms = s.end_ms } else { l[0].start_ms = s.start_ms } } for mut s in l { while !used.insert(s.id.clone()) { s.id = format!("{}x{}", s.id.split('x').next().unwrap_or("S01"), crate::app::token(2)) } out.push(s) } };
    for o in own { let a = o.start_ms.max(t); if a >= o.end_ms { continue } fill(&mut out, &mut used, t, a); t = o.end_ms; let sc = v.iter().find(|s| s.start_ms <= a && a < s.end_ms).map(|s| s.scene_id.clone()).unwrap_or_default(); out.push(Shot { start_ms: a, scene_id: sc, ..o }) } fill(&mut out, &mut used, t, end); out
}

pub fn propose(d: &Doc) -> (Vec<Scene>, Vec<Shot>) {
    let d = &current(d); let total = d.duration_ms.max(1000); let ids: Vec<String> = d.actors.iter().map(|a| a.id.clone()).collect();
    let scene = |i: usize, title: &str, s: i64, e: i64, text: &str, purpose: &str| {
        // 重新分场时沿用同一位置已经选好的场景、环境和人物变化
        let id = format!("S{:02}", i + 1); let old = d.scene(&id).or(d.scenes.first()).cloned().unwrap_or_default(); let me = d.scene(&id).cloned().unwrap_or_default();
        let mut n = Scene { id, title: title.into(), start_ms: s, end_ms: e, purpose: purpose.into(), event: text.into(), changes: me.changes, knows: me.knows, picks: me.picks, carry: me.carry, edited: false, ..old }; n.planned = told(&n); n
    };
    let first = || or(&d.scenes.first().map(|s| s.title.clone()).unwrap_or_default(), "主场景");
    let (mut scenes, mut shots) = (vec![], vec![]); let mut k = 0; let fight = d.video_type == "action" && !d.events.is_empty(); let script = d.video_type == "talk" && !script_sents(d).is_empty(); let list = if fight || d.video_type == "talk" { None } else { crate::hear::listed(&answer(d, crate::story::main_key(d))).map(|x| x.1) };
    if fight {
        let (times, _) = schedule(&d.events, total);
        scenes.push(scene(0, "对决", 0, total, &d.events[0].text, "动作"));
        // 头一下之前、说好只持续几秒的动作之后，空出来的时间拍两人对着，不拖长写好的动作
        let folk: Vec<String> = d.actors.iter().take(3).map(|a| a.name.clone()).filter(|x| !x.is_empty()).collect(); let place = place_of(d); let who = if folk.is_empty() { lead(d) } else { crate::who::join(&folk) }; let pair = folk.len() > 1;
        let wait = |n: usize, a: i64, z: i64, first: bool| Shot { id: format!("S01-H{n:02}"), scene_id: "S01".into(), title: if first { "对峙" } else if z >= total { "停住" } else { "拉开距离" }.into(), start_ms: a, end_ms: z, actors: ids.iter().take(3).cloned().collect(), action: if first { format!("{}{who}{}", if place.is_empty() { String::new() } else { format!("{place}，") }, if pair { "隔着几步面对面站着，还没有动手" } else { "站定，还没有动手" }) } else if z >= total { format!("{who}停在原地，喘着气{}", if pair { "，还看着对方" } else { "" }) } else if pair { format!("{who}拉开半步，盯着对方，找下一次机会") } else { format!("{who}收住脚，调整呼吸") }, camera: if first { "双人全景，交代站位和距离" } else { "中景，缓慢推近" }.into(), sound: "风声和呼吸声".into(), filler: true, ..Default::default() };
        if times.first().is_some_and(|t| t.0 >= 1000) { shots.push(wait(1, 0, times[0].0, true)) }
        for (e, (s, t)) in d.events.iter().zip(&times).filter(|(_, (s, t))| t > s) {
            let who = |k: &str| d.actors.iter().find(|a| a.name == format!("角色{k}") || a.name == k || a.alias.iter().any(|n| *n == format!("角色{k}"))).map(|a| a.id.clone());
            let mut actors: Vec<String> = if e.actor == "双方" { ids.clone() } else { who(&e.actor).into_iter().chain(who(&e.target)).collect() };
            actors.dedup();
            // “冲向角色B”没写是谁冲的：清单里认出来了，单看这一镜也要看得出来
            let me = d.actors.iter().find(|a| a.name == format!("角色{}", e.actor) || a.name == e.actor).map(|a| a.name.clone()).or_else(|| (e.actor.len() == 1).then(|| format!("角色{}", e.actor))); let text = match me { Some(m) if !m.is_empty() && !e.text.contains(&m) => format!("{m}{}", e.text), _ => e.text.clone() };
            let n = shots.len() + 1;
            let camera = match e.result.as_str() { r if r.contains("地面") => "沿攻击路线下摇，落地时短震一下就稳住", r if r.contains("未命中") => "侧面跟拍，看清两者错开的瞬间", "命中" => "贴着动作推进，命中后短停", "被挡下" => "切侧面，看清接触点", _ => if n == 1 { "双人全景，交代站位和距离" } else { "跟随发力方向移动，始终看得见对手" } };
            let text = untimed(&text); let end = if e.duration_ms > 0 && *t - *s >= e.duration_ms + 1000 { *s + e.duration_ms } else { *t };
            shots.push(Shot { id: format!("S01-H{n:02}"), scene_id: "S01".into(), title: short(&text, 8), start_ms: *s, end_ms: end, actors, action: with_end(&text, &e.result), camera: camera.into(), sound: if e.result == "命中" { "命中一声低沉重击".into() } else { "动作声与风声".into() }, ..Default::default() }); if end < *t { shots.push(wait(n + 1, end, *t, false)) }
        }
        if shots.first().is_some_and(|s| s.start_ms > 0) { shots[0].start_ms = 0 }
    } else if script {
        // 口播：镜头跟着句子走，几句凑成一镜
        let lines = script_lines(d).unwrap_or_else(|| d.lines.clone()); let mut ls: Vec<&Line> = lines.iter().filter(|l| l.from == "script").collect(); ls.sort_by_key(|l| l.start_ms); let who = lead(d); let still = answer(d, "camera_mode") != "轻微推进";
        scenes.push(scene(0, &first(), 0, total, &answer(d, "script"), "口播")); let at: Vec<(i64, i64)> = ls.iter().map(|l| (l.start_ms, l.end_ms)).collect(); let on = turns(&at);
        // 停顿里有整秒的，切在整秒上
        let cuts: Vec<(i64, &str)> = on.iter().map(|&i| (if i == 0 { 0 } else { let w = at[i].0 / 1000 * 1000; if w >= at[i - 1].1 { w } else { at[i].0 } }, ls[i].text.as_str())).collect();
        for (i, (t, x)) in cuts.iter().enumerate() { let e = cuts.get(i + 1).map(|c| c.0).unwrap_or(total); if e <= *t { continue }
            shots.push(Shot { id: format!("S01-H{:02}", shots.len() + 1), scene_id: "S01".into(), title: short(x, 8), start_ms: *t, end_ms: e, actors: ids.iter().take(1).cloned().collect(), action: if d.actors.is_empty() { "与这几句话对应的画面，配合旁白".into() } else { format!("{who}{}面对镜头说话，手势跟着语气走", ["站定，", "换到近一点的景别，继续", "侧过一点身，仍然"][i % 3]) }, camera: format!("{}，{}", ["中景", "中近景", "近景"][i % 3], if still { "固定机位" } else { "缓慢轻微推进" }), sound: "人声清楚，环境声很轻".into(), ..Default::default() }) }
    } else if d.scenes.iter().any(|s| s.edited && !s.event.trim().is_empty()) {
        // 分场表改过：场次、内容和时长比例都听用户的，只重排镜头
        let bs = sections(d); let same = bs.len() == d.scenes.len(); let lens = split(total, &d.scenes.iter().map(|s| ((s.end_ms - s.start_ms) / 100).max(1)).collect::<Vec<_>>()); let mut t = 0; let n = d.scenes.len(); let mut all = d.scenes.clone();
        for (i, (s, l)) in all.iter_mut().zip(&lens).enumerate() { if !s.edited && same && bs[i].own { s.event = bs[i].text.clone() } s.start_ms = t; t += l; s.end_ms = t; s.planned = told(s) } seek_places(d, &mut all);
        for (i, (s, l)) in all.into_iter().zip(&lens).enumerate() {
            shots.extend(film_scene(d, &s, scene_beats(&s, *l), i + 1 == n, &mut k)); scenes.push(s);
        }
        tag(d, &mut shots, true)
    } else if let Some(list) = list {
        // 写好镜号、时码、分幕的脚本：次序、内容、时间都照它的，标签不进画面
        let own = |c: &crate::hear::Cut| { let (x, cap) = captions(&c.text); (or(x.trim_end_matches('。'), &c.camera), cap) }; let timed = list.iter().all(|c| c.to > c.from); let some: Vec<i64> = list.iter().map(|c| if timed { c.to - c.from } else { c.secs }).collect(); let known = some.iter().filter(|x| **x > 0).count() as i64; let mid = some.iter().sum::<i64>() / known.max(1);
        // 只写了几条的秒数：写了的照它，没写的分剩下的
        let open: Vec<usize> = (0..list.len()).filter(|&i| some[i] == 0).collect(); let left = total - some.iter().sum::<i64>();
        let lens = if known > 0 && !open.is_empty() && left >= open.len() as i64 * 2000 { let (a, w): (Vec<i64>, Vec<i64>) = open.iter().map(|&i| need(d, &own(&list[i]).0)).unzip(); let mut it = share(left, &a, &w).into_iter(); some.iter().map(|x| if *x > 0 { *x } else { it.next().unwrap_or(2000) }).collect() } else if known > 0 { let w: Vec<i64> = some.iter().map(|x| if *x > 0 { *x } else { mid }).collect(); if w.iter().sum::<i64>() == total { w } else { split(total, &w) } } else { let (a, w): (Vec<i64>, Vec<i64>) = list.iter().map(|c| need(d, &own(c).0)).unzip(); share(total, &a, &w) };
        let mut t = 0; let act = list[0].act; let mut rows = vec![];
        for (i, (c, l)) in list.iter().zip(&lens).enumerate() {
            let (x, cap) = own(c); if act { let mut s = scene(i, &or(&short(&x, 8), &c.name), t, t + l, &x, &c.name); if !c.place.is_empty() { s.place = Place { name: c.place.clone(), ..Default::default() } } rows.push(own_of("", &x, 100, *l)); scenes.push(s) }
            else { let new = i == 0 || !c.place.is_empty() && scenes.last().is_some_and(|s: &Scene| s.place.name != c.place); if new { let n = scenes.len(); let mut s = scene(n, &if c.place.is_empty() { first() } else { c.place.clone() }, t, t, "", "全片"); if !c.place.is_empty() && s.place.name != c.place { s.place = Place { name: c.place.clone(), ..Default::default() } } scenes.push(s) }
                let s = scenes.last_mut().unwrap(); s.end_ms = t + l; s.event = join(&[std::mem::take(&mut s.event), x.clone()]); let n = shots.iter().filter(|h: &&Shot| h.scene_id == s.id).count() + 1; let (cam, snd) = rhythm(d, i, list.len());
                shots.push(Shot { id: format!("{}-H{n:02}", s.id), scene_id: s.id.clone(), title: short(&x, 8), start_ms: t, end_ms: t + l, action: x, camera: or(&c.camera, cam), sound: or(&c.sound, snd), note: cap, ..Default::default() }) }
            t += l;
        }
        if act { seek_places(d, &mut scenes); let n = rows.len(); for (i, (s, l)) in scenes.iter().zip(rows).enumerate() { shots.extend(film_scene(d, s, l, i + 1 == n, &mut k)) } } for s in &mut scenes { s.planned = told(s) } tag(d, &mut shots, true)
    } else {
        let bs = sections(d); let long = total > 60_000; let film = d.video_type == "film" || d.video_type.is_empty(); let blank = !bs.iter().any(|b| b.own); let place = place_of(d); let tale = |b: &Beat| b.own && crate::story::tale(&b.text);
        // 整个故事写在哪一格：先看主要的那一格
        let main = [4usize, 0, 1].into_iter().find(|i| film && bs.get(*i).is_some_and(tale)); let mut spare: Vec<(bool, Beat)> = vec![]; let mut own: Vec<Beat> = vec![];
        if let Some(m) = main {
            // 整个故事铺开来拍；“想做什么”“阻碍”只答了几个字的，有空余才单拍一镜，不抢故事的镜头
            own = own_of("", &bs[m].text, 100, total); for (i, b) in bs.iter().enumerate().filter(|(i, b)| *i != m && b.own) { let brief = i < 2 && b.text.chars().count() < 24; let one = Beat { title: b.title.clone(), text: if i < 2 { framed(d, &b.text, i == 0) } else { b.text.clone() }, w: 100, own: true, ..Default::default() }; if brief { spare.push((i == 0, one)); continue } let at = match i { 0 => 0, 5 => own.len(), _ => own.len() - own.len() / 3 }; own.insert(at, one) }
        }
        if !long && !blank {
            if own.is_empty() { let sum: i64 = bs.iter().filter(|b| b.own).map(|b| b.w).sum(); let n = bs.iter().filter(|b| b.own).count() as i64; for (i, b) in bs.iter().enumerate().filter(|(_, b)| b.own) { let text = if film && i < 2 { framed(d, &b.text, i == 0) } else { b.text.clone() }; own.extend(own_of(&b.title, &text, b.w * n * 100 / sum.max(1), total * b.w / sum.max(1))) } }
            // 片子短、事情多：合并到放得下
            while own.len() > (total / 2500).max(1) as usize { let i = (0..own.len() - 1).min_by_key(|i| own[*i].text.chars().count() + own[i + 1].text.chars().count()).unwrap(); let b = own.remove(i + 1); own[i].text = join(&[std::mem::take(&mut own[i].text), b.text]) }
            let row = lay(d, own, spare, total, &place, true, &mut k); let text: Vec<String> = row.iter().filter(|x| x.0.own).map(|x| x.0.text.clone()).collect(); let (texts, lens): (Vec<Beat>, Vec<i64>) = row.into_iter().unzip(); let lens = on_time(total, &texts, lens);
            scenes.push(scene(0, &first(), 0, total, &join(&text), "全片")); shots = roll(d, "S01", 0, texts.into_iter().zip(lens).collect()); tag(d, &mut shots, true); if let (Some(s), Some(l)) = (scenes.first(), shots.last_mut()) { carry_on(s, l) }
        } else if !long {
            // 什么都还没写：45 秒短片沿用 PPT 46 页的六镜节奏
            let n = bs.len(); let w: Vec<i64> = if n == 6 { vec![6, 7, 7, 6, 9, 10] } else { bs.iter().map(|b| b.w).collect() }; let most = (total / 2500).max(1) as usize; let mut row: Vec<(Beat, i64)> = bs.iter().zip(split(total, &w)).enumerate().map(|(i, (b, l))| { let mut c = if i + 1 == n && n > 1 { close(d, &place) } else { k += 1; cover(d, k - 1, &place) }; if film { c.title = b.title.clone() } (c, l) }).collect();
            if row.len() > most { row.truncate(most); let l = split(total, &vec![1; row.len()]); for (x, l) in row.iter_mut().zip(l) { x.1 = l } } let cam: Vec<String> = row.iter().map(|x| x.0.camera.clone()).collect();
            scenes.push(scene(0, &first(), 0, total, "", "全片")); shots = roll(d, "S01", 0, row); for (s, c) in shots.iter_mut().zip(cam) { s.camera = c } tag(d, &mut shots, true); if let (Some(s), Some(l)) = (scenes.first(), shots.last_mut()) { carry_on(s, l) }
        } else {
            // 长片分场。故事够几场的，按故事分；只写了一两句的，留着开场、阻碍、高潮这几场等着填
            let parts: Vec<(String, Vec<Beat>, i64)> = if own.len() > 2 {
                for (front, b) in spare { let at = if front { 0 } else { own.len() - own.len() / 3 }; own.insert(at, b) } let n = own.len(); let g = ((total + 10_000) / 30_000).clamp(2, 10).min(n as i64) as usize; let mut it = own.into_iter();
                (0..g).map(|i| { let l: Vec<Beat> = it.by_ref().take((i + 1) * n / g - i * n / g).collect(); let w = l.iter().map(|b| need(d, &b.text).1).sum::<i64>().max(8000); (l[0].title.clone(), l, w) }).collect()
            } else { bs.iter().enumerate().map(|(i, b)| { let text = if film && i < 2 { framed(d, &b.text, i == 0) } else { b.text.clone() }; (b.title.clone(), if b.own { own_of(&b.title, &text, 100, total * b.w / bs.iter().map(|b| b.w).sum::<i64>().max(1)) } else { vec![] }, b.w) }).collect() };
            let mut t = 0; let n = parts.len(); let lens = split(total, &parts.iter().map(|x| x.2).collect::<Vec<_>>());
            let mut rows = vec![]; for (i, ((title, l, _), len)) in parts.into_iter().zip(lens).enumerate() { scenes.push(scene(i, &title, t, t + len, &join(&l.iter().map(|b| b.text.clone()).collect::<Vec<_>>()), &title)); t += len; rows.push(l) }
            seek_places(d, &mut scenes); for (i, (s, l)) in scenes.iter().zip(rows).enumerate() { shots.extend(film_scene(d, s, l, i + 1 == n, &mut k)) } tag(d, &mut shots, true)
        }
    }
    seek_places(d, &mut scenes); link_states(&mut shots); if !fight { shots = cap(d, shots, SHOT_MAX) } let mut shots = keep_own(d, shots, true); fit_scenes(&mut scenes, &shots); if !fight && shots.iter().any(|s| s.locked || s.edited) { tag(d, &mut shots, false) } relink(d, &mut shots); (scenes, shots)
}
/// 还没定地点的场，填上故事里明说的那一处，分段拍的时候每一段才知道是在哪里。全片只有一场的，说到不止一处就不填；分了场的看这一场自己说到的，没再提就还在上一场那里，离开了的不接
fn seek_places(d: &Doc, scenes: &mut [Scene]) {
    if !scenes.iter().any(|s| s.place == Place::default()) { return } let fact = |l: &str| d.facts.iter().find(|f| f.label == l && f.status == "confirmed" && !f.value.trim().is_empty()).map(|f| f.value.trim().to_string());
    if let [s] = scenes { let all = if d.video_type == "talk" { vec![] } else { crate::brief::places(&sources(d)) }; let (told, one) = (fact("地点"), all.len() < 2); if let Some(name) = told.filter(|f| one || !all.iter().any(|x| x.contains(f.as_str()) || f.contains(x.as_str()))).or_else(|| all.into_iter().next().filter(|_| one)) { s.place.name = name }
        for l in ["天气", "时间"] { if let Some(p) = fact(l).map(|v| lexicon::pick(&v)).filter(|p| p.id.starts_with("env.") && !s.env.iter().any(|e| e.id.rsplit_once('.').map(|x| x.0) == p.id.rsplit_once('.').map(|x| x.0))) {
            // 下着雪的中午没有直射的阳光：只写时段，不写晒着太阳的那半句
            let dull = ["正午", "午后"].contains(&p.name.as_str()) && s.env.iter().any(|e| ["小雨", "暴雨", "飘雪", "薄雾", "阴天"].contains(&e.name.as_str())); s.env.push(if dull { Pick { text: p.name.clone(), ..p } } else { p }) } } return }
    let known: Vec<Place> = scenes.iter().map(|s| s.place.clone()).filter(|p| !p.name.is_empty()).collect(); let mut now = Place::default(); // 同一处已经配好的图和描述一起沿用
    for s in scenes.iter_mut() { if s.place != Place::default() { now.clone_from(&s.place); continue } let l = crate::brief::places(&s.event); if let [x] = &l[..] { now = known.iter().find(|p| p.name == *x).cloned().unwrap_or_else(|| Place { name: x.clone(), ..Default::default() }) } else if l.len() > 1 || ["离开", "出发", "上路", "回家", "走出", "搬走", "搬到", "来到", "启程", "赶往", "一路"].iter().any(|w| s.event.contains(w)) { now = Place::default() } s.place.clone_from(&now) }
}
/// 两场拍的是同一处、同一种天气光线：a 这一场用 b 的场景图就够。a 自己没写描述的（或者是图库顺手填的）跟着 b；写了不一样的，就是另一个样子
pub fn same_place(a: &Scene, b: &Scene) -> bool {
    let env = |s: &Scene| s.env.iter().map(|e| e.text.clone()).collect::<std::collections::BTreeSet<_>>(); let lib = |t: &str| t.is_empty() || lexicon::CATALOG["places"].as_array().is_some_and(|l| l.iter().any(|x| x["words"] == t)); let near = |x: &str, y: &str| x.trim().is_empty() || x.trim() == y.trim();
    !a.place.name.trim().is_empty() && a.place.name.trim() == b.place.name.trim() && (near(&a.place.desc, &b.place.desc) || lib(a.place.desc.trim()) && lib(b.place.desc.trim())) && near(&a.place.note, &b.place.note) && env(a) == env(b)
}
/// 用上同一处那一场的图；自己没写描述的，描述也跟着它
pub fn share_place(s: &mut Scene, asset: &str, from: &Scene) { s.place.asset = asset.into(); if s.place.desc.trim().is_empty() { s.place.desc.clone_from(&from.place.desc) } }
/// 天气、时段变过的，不拿一种套到全片
fn settled_facts(d: &Doc) -> Vec<Fact> { let on = |f: &Fact| ["天气", "时间"].contains(&&f.label[..]); if !d.facts.iter().any(on) { return d.facts.clone() } let all = sources(d); d.facts.iter().filter(|f| !on(f) || crate::brief::steady(&all, &f.label, &f.value)).cloned().collect() }
/// “第 20 秒反击”：说了时刻的那一镜，就从那一刻开始
fn on_time(total: i64, l: &[Beat], lens: Vec<i64>) -> Vec<i64> {
    for i in 1..l.len() { if let Some(at) = moment_of(&l[i].text).filter(|t| *t >= i as i64 * 1000 && *t <= total - (l.len() - i) as i64 * 1000) { return [split(at, &lens[..i]), split(total - at, &lens[i..])].concat() } } lens
}
/// “字幕：三年后”是后期加的字，画面里不要出字
fn captions(t: &str) -> (String, String) {
    static R: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| regex::Regex::new(r"(?:^|[。；，\s])字幕[：:]\s*([^。；\n]+)[。；]?").unwrap()); let cap: Vec<String> = R.captures_iter(t).map(|c| c[1].trim().trim_matches(['“', '”']).to_string()).collect(); if cap.is_empty() { return (t.into(), String::new()) } (join(&sentences(&R.replace_all(t, "。"))), format!("后期字幕：{}", cap.join("；")))
}
/// 时间已经排进镜头了，画面里不再写：“第2秒角色A拔出匕首”“持续3秒”。引号里的不动
fn untimed(t: &str) -> String {
    static R: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| regex::Regex::new(r"(?:在|从|到|于)?第\s*\d+(?:\.\d+)?\s*(?:秒|s)(?:钟)?(?:的时候|时|处|起|开始)?[，,：:]?|[，,]?(?:一直|整整|总共|共)?持续(?:约|大约|了)?\s*\d+(?:\.\d+)?\s*(?:秒|s)(?:钟|左右)?").unwrap());
    if !R.is_match(t) { return t.into() } let m = mask(t); let mut o = String::new(); let mut at = 0; for x in R.find_iter(&m) { o += &t[at..x.start()]; at = x.end() } o += &t[at..]; let o = o.replace("，，", "，").replace("。，", "。"); let o = o.trim().trim_start_matches(['，', '。', '、']).to_string(); if o.chars().filter(|c| c.is_alphanumeric()).count() < 2 { t.into() } else { o }
}
/// “第 20 秒”这样的时刻
fn moment_of(t: &str) -> Option<i64> { static R: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| regex::Regex::new(r"第\s*(\d+)\s*秒").unwrap()); R.captures(t)?[1].parse::<i64>().ok().map(|x| x * 1000) }
/// 重排以后，开场接新的上一镜的结束状态。自己另写过的开场（和那时的上一镜对不上），这一镜又原样留着的，不动
pub fn relink(d: &Doc, shots: &mut [Shot]) {
    link_states(shots);
    for i in 0..shots.len() {
        let own = d.shots.iter().position(|o| o.id == shots[i].id).is_some_and(|k| { let t = &d.shots[k].state_in; !said(t).is_empty() && *t == shots[i].state_in && (k == 0 || d.shots[k - 1].state_out != *t) });
        if !own { shots[i].state_in = if i > 0 { shots[i - 1].state_out.clone() } else { String::new() } }
    }
}
/// 模型写好的分场分镜（时长只当比例用）放进文档：编号、时码和人物由程序定
pub fn adopt_story(d: &Doc, scenes: Vec<Scene>, shots: Vec<Shot>, w: &[i64]) -> (Vec<Scene>, Vec<Shot>) {
    let (mut scenes, mut shots) = (scenes, shots); let total = d.duration_ms.max(1000); let sum = w.iter().sum::<i64>().max(1); let least: Vec<i64> = shots.iter().map(|s| speech_ms(d, &s.action).max(1000)).collect(); let want: Vec<i64> = w.iter().zip(&least).map(|(x, a)| (x * total / sum).max(*a)).collect(); let lens = share(total, &least, &want); let mut t = 0; for (s, l) in shots.iter_mut().zip(&lens) { s.start_ms = t; t += l; s.end_ms = t }
    for s in &mut scenes { let own: Vec<&Shot> = shots.iter().filter(|x| x.scene_id == s.id).collect(); if let (Some(a), Some(b)) = (own.first(), own.last()) { s.start_ms = a.start_ms; s.end_ms = b.end_ms } s.planned = told(s) }
    for s in &scenes { if let Some(l) = shots.iter_mut().rev().find(|x| x.scene_id == s.id) { if l.state_out.is_empty() { carry_on(s, l) } } }
    link_states(&mut shots); let mut shots = cap(&Doc { scenes: scenes.clone(), ..d.clone() }, shots, SHOT_MAX); tag(d, &mut shots, false); let mut shots = keep_own(d, shots, true); fit_scenes(&mut scenes, &shots); relink(d, &mut shots); (scenes, shots)
}
/// 从一句话里取镜名：多出几个字就整句用，实在长才截，截了的带省略号
pub fn short(t: &str, n: usize) -> String { let s = t.split(['，', '。', ',']).next().unwrap_or(t); if s.chars().count() <= n + 4 && s.matches('“').count() == s.matches('”').count() { return s.into() } let s = s.split('“').next().map(|x| x.trim_end_matches(['：', ':'])).filter(|x| x.chars().count() > 1).unwrap_or(s); if s.chars().count() <= n + 4 { s.into() } else { s.chars().take(n).collect::<String>() + "…" } }
fn with_end(t: &str, r: &str) -> String { if r.is_empty() || r == "命中" { format!("{}。", t.trim_end_matches('。')) } else { format!("{}。结果：{r}。", t.trim_end_matches('。')) } }
/// 上镜的结束状态就是下镜的起始状态
pub fn link_states(shots: &mut [Shot]) {
    for i in 0..shots.len() {
        if shots[i].state_out.is_empty() { shots[i].state_out = format!("停在“{}”完成的一刻", shots[i].title) }
        if i > 0 && shots[i].state_in.is_empty() { shots[i].state_in = shots[i - 1].state_out.clone() }
    }
}

/// 没写衔接的镜头，自动补的是“停在某一镜完成的一刻”“进行到一半”：给人看的占位，模型不知道那是什么，不发给它
fn said(t: &str) -> &str { let x = t.trim().trim_end_matches('。'); if x.starts_with("停在“") && (x.ends_with("”完成的一刻") || x.ends_with("”进行到一半")) { "" } else { x } }
/// 这段话里有没有写到这个人。“林川妈”“林川的妹妹”说的不是林川，“小林子”说的不是小林
fn names(d: &Doc, t: &str, a: &Actor) -> bool {
    const KIN: [&str; 11] = ["妈", "爸", "爹", "娘", "母亲", "父亲", "奶奶", "爷爷", "外婆", "外公", "姥"]; const OF: [&str; 14] = ["妹", "弟", "哥", "姐", "女儿", "儿子", "妻子", "丈夫", "老婆", "老公", "朋友", "同事", "同学", "邻居"];
    let hide; let t = if t.contains('“') { hide = mask(t); &hide[..] } else { t }; // 话里喊到谁，不等于谁在场
    std::iter::once(&a.name).chain(&a.alias).map(|n| n.trim()).filter(|n| !n.is_empty()).any(|n| t.match_indices(n).any(|(i, _)| {
        let next = &t[i + n.len()..]; let of = next.strip_prefix('的'); let starts = |x: &str, l: &[&str]| l.iter().any(|k| x.starts_with(k));
        !starts(of.unwrap_or(next), &KIN) && !of.is_some_and(|x| starts(x, &OF)) && !d.actors.iter().map(|o| o.name.trim()).filter(|m| m.len() > n.len()).any(|m| m.match_indices(n).any(|(k, _)| i >= k && t.get(i - k..).is_some_and(|x| x.starts_with(m))))
    }))
}
/// 一镜自己写的话（自动接来的开场不算）
fn words(s: &Shot) -> [&str; 6] { [&s.title, &s.action, &s.note, &s.prompt, &s.camera, said(&s.state_out)] }
/// 这句话是不是在这一镜里开口
fn spoken(l: &Line, s: &Shot) -> bool { !l.text.trim().is_empty() && l.start_ms >= s.start_ms && l.start_ms < s.end_ms }
/// 还算数的演法：从“谁在画面里”去掉了的人，他的不算
fn acting(s: &Shot) -> impl Iterator<Item = &ActorPick> { s.acting.iter().filter(|a| s.actors.is_empty() || s.actors.contains(&a.actor_id)) }
/// 标了出镜，有他的招式、演法、在画面里说的话，或者文字里写到他
fn shows(d: &Doc, s: &Shot, a: &Actor) -> bool { let id = &a.id; s.actors.contains(id) || acting(s).any(|x| x.actor_id == *id) || s.picks.iter().any(|x| x.by == *id || x.to == *id) || words(s).iter().any(|t| names(d, t, a)) || d.lines.iter().any(|l| l.actor_id == *id && !l.off && spoken(l, s)) }
const MANY: [&str; 16] = ["两人", "二人", "三人", "两个人", "三个人", "他们", "她们", "双方", "打斗", "对打", "交手", "对攻", "激战", "混战", "缠斗", "厮杀"];
/// 没点名，但说到了人
fn someone(t: &str) -> bool { let t = ["其他", "吉他", "他乡"].iter().fold(t.to_string(), |t, w| t.replace(w, "")); ["他", "她", "彼此", "对方"].iter().chain(&MANY).any(|w| t.contains(w)) }
/// 文字里写了称呼（“妹妹”）的人
fn related(d: &Doc, s: &Shot) -> Vec<String> { let t = words(s).concat(); d.actors.iter().filter(|a| { let r = a.relation.trim(); (2..=4).contains(&r.chars().count()) && t.contains(r) }).map(|a| a.id.clone()).collect() }
/// 这一镜拍的是谁。标了出镜的照标的；没标的看文字：写了名字、称呼的就是他们，只写“他”“两人”的，先当是离得最近那一镜里的人（同一场的优先），都没有就是全部人物。一个人都没提的是空镜
pub fn cast_of(d: &Doc, i: usize) -> Vec<&Actor> {
    let s = &d.shots[i]; let by = |ids: &[String]| ids.iter().filter_map(|x| d.actor(x)).collect::<Vec<_>>(); let own = by(&s.actors); if !own.is_empty() { return own }
    if d.shots.iter().all(|x| x.actors.is_empty()) { return d.actors.iter().collect() } // 哪一镜都没标过，分不出谁不在
    let l: Vec<&Actor> = d.actors.iter().filter(|a| shows(d, s, a)).collect(); if !l.is_empty() { return l } let l = by(&related(d, s)); if !l.is_empty() { return l }
    let t = words(s).concat(); if !someone(&t) { return vec![] } let need = if MANY.iter().any(|w| t.contains(w)) { 2 } else { 1 };
    let near = |same: bool| d.shots[..i].iter().rev().chain(&d.shots[i..]).filter(|x| !same || x.scene_id == s.scene_id).map(|x| by(&x.actors)).find(|l| l.len() >= need);
    near(true).or_else(|| near(false)).unwrap_or_else(|| d.actors.iter().collect())
}
/// 没标出镜、只写了“他”的：是谁只能猜
fn guessed(d: &Doc, i: usize) -> bool { let s = &d.shots[i]; d.actors.len() > 1 && s.actors.is_empty() && d.shots.iter().any(|x| !x.actors.is_empty()) && !d.actors.iter().any(|a| shows(d, s, a)) && related(d, s).is_empty() && someone(&words(s).concat()) }
/// 开场接什么。自动接来的是上一镜收住的样子：换了场的、人对不上的不接（“低着头”说的是林川，这一镜只有阿禾）；另外写过的照写
fn opening(d: &Doc, i: usize) -> String {
    let s = &d.shots[i]; let t = said(&s.state_in); let Some(p) = i.checked_sub(1).map(|k| &d.shots[k]) else { return t.into() }; if t.is_empty() || t != said(&p.state_out) { return t.into() }
    if p.scene_id != s.scene_id && d.scene(&p.scene_id).is_none_or(|x| said(&x.carry) != t) { return String::new() } // 换场的，只接分场表里写明要接住的
    let (was, now) = (cast_of(d, i - 1), cast_of(d, i)); let here = |a: &Actor| now.iter().any(|x| x.id == a.id); let told: Vec<&Actor> = d.actors.iter().filter(|a| names(d, t, a)).collect();
    if !(if told.is_empty() { &was } else { &told }).iter().all(|a| here(a)) { return String::new() }
    match was[..] { [one] if told.is_empty() && now.len() > 1 => format!("{}{}", d.name_of(&one.id), t.trim_start_matches(['他', '她'])), _ => t.into() }
}
/// 这一镜要不要跟模型交代这个人长什么样
fn in_shot(d: &Doc, i: usize, a: &Actor) -> bool { shows(d, &d.shots[i], a) || cast_of(d, i).iter().any(|x| x.id == a.id) || names(d, &opening(d, i), a) }

/// 法则（镜头惯性、招招到位……）管的是整场怎么拍，不是哪一镜的一个动作
fn law(p: &Pick) -> bool { p.id.contains(".rule.") }
/// 整场选的招式和运镜，按顺序落到这一场的各镜；单独写给某一镜的不重复放。法则留在场上，这一场的每一段都带着
pub fn settle(d: &Doc) -> Doc {
    let mut n = d.clone(); n.facts = settled_facts(d);
    for sc in &d.scenes { let own: Vec<usize> = d.shots.iter().enumerate().filter(|(_, s)| s.scene_id == sc.id).map(|(i, _)| i).collect(); if own.is_empty() { continue }
        let free: Vec<&Pick> = sc.picks.iter().filter(|p| !law(p) && !own.iter().any(|i| d.shots[*i].picks.iter().any(|x| x.id == p.id))).collect(); for (k, p) in free.iter().enumerate() { n.shots[own[k * own.len() / free.len()]].picks.push((*p).clone()) } }
    for s in &mut n.scenes { if n.shots.iter().any(|x| x.scene_id == s.id) { s.picks.retain(law) } }
    // 台词表里有的话，画面里只留“女孩问”，原词和时间由台词那一行说，改过的台词也就不会和旧话一起发；时间已经排进镜头；字幕是后期加的
    for l in d.lines.iter().filter(|l| l.text.trim().is_empty() && !l.quote.trim().is_empty()) { for s in &mut n.shots { for t in [&mut s.action, &mut s.title, &mut s.prompt] { if t.contains(l.quote.trim()) { *t = hush(d, t, l.quote.trim()) } } } }
    for s in &mut n.shots { for l in d.lines.iter().filter(|l| !l.text.trim().is_empty()) { let (q, t) = (quote_of(l), l.text.trim()); for x in [q, t] { if s.action.contains(x) { s.action = unquote(&s.action, x) } if s.title.contains(x) { s.title = unquote(&s.title, x) } } if q != t && s.prompt.contains(q) { s.prompt = s.prompt.replace(q, t) } } s.action = untimed(&s.action); if s.note.starts_with("后期字幕：") { s.note.clear() } } n
}
/// 招式写成“谁对谁”
/// 词条描述，带上用户补充的起止：运镜写从哪到哪，夸张效果写持续到何时
fn pick_span(p: &Pick) -> String { let s = p.span.trim().trim_end_matches('。'); if s.is_empty() { p.text.clone() } else if p.id.starts_with("cam.") { format!("{}，{s}", p.text) } else { format!("{}，只持续到{s}，之后恢复正常", p.text) } }
fn pick_text(d: &Doc, p: &Pick) -> String { let n = |id: &str| d.actor(id).map(|a| d.name_of(&a.id)).unwrap_or_default(); match (n(&p.by), n(&p.to)) { (a, b) if a.is_empty() && b.is_empty() => pick_span(p), (a, b) if b.is_empty() => format!("{a}：{}", pick_span(p)), (a, b) if a.is_empty() => format!("对{b}：{}", pick_span(p)), (a, b) => format!("{a}对{b}：{}", pick_span(p)) } }

// ---------------------------------------------------------------- 检查
#[derive(Serialize, Debug, Clone)]
pub struct Opt { pub label: String, pub hint: String, pub preview: String, pub patch: Value }
#[derive(Serialize, Debug, Clone)]
pub struct Issue { pub id: String, pub level: &'static str, pub kind: &'static str, pub shot_id: String, pub scene_id: String, pub title: String, pub detail: String, pub options: Vec<Opt>, pub step: &'static str, /** 哪句台词、哪个人：点“去看看”时停在那里 */ pub item: String, /** 得本人来答，不预先选好 */ pub ask: bool }
fn issue(id: String, level: &'static str, kind: &'static str, step: &'static str, title: impl Into<String>, detail: impl Into<String>) -> Issue { Issue { id, level, kind, shot_id: String::new(), scene_id: String::new(), title: title.into(), detail: detail.into(), options: vec![], step, item: String::new(), ask: false } }
/// 两份影片差在哪几项：选项只带改动过的部分
fn patch_of(d: &Doc, n: &Doc) -> Value {
    let mut o = serde_json::Map::new(); if n.duration_ms != d.duration_ms { o.insert("duration_ms".into(), json!(n.duration_ms)); } if n.scenes != d.scenes { o.insert("scenes".into(), json!(n.scenes)); } if n.shots != d.shots { o.insert("shots".into(), json!(n.shots)); } if n.lines != d.lines { o.insert("lines".into(), json!(n.lines)); }
    if n.language != d.language { o.insert("language".into(), json!(n.language)); } if n.form != d.form { o.insert("form".into(), json!(n.form)); } if n.one_take != d.one_take { o.insert("one_take".into(), json!(n.one_take)); } if n.fit_ms != d.fit_ms { o.insert("fit_ms".into(), json!(n.fit_ms)); } if n.mute != d.mute { o.insert("mute".into(), json!(n.mute)); } if n.audio.fx != d.audio.fx { o.insert("audio".into(), json!(n.audio)); } Value::Object(o)
}
/// 换一个片长重新排：台词跟着自己那一镜
pub fn resized(d: &Doc, ms: i64) -> Doc {
    let mut n = Doc { duration_ms: ms, ..d.clone() }; n.lines.iter_mut().filter(|l| l.from == "script").for_each(|l| l.end_ms = i64::MAX); if let Some(l) = script_lines(&n) { n.lines = l } else { n.lines.clone_from(&d.lines) } (n.scenes, n.shots) = propose(&n); reseat(d, &mut n); refx(d, &mut n);
    for l in n.lines.iter_mut().filter(|l| l.end_ms > ms) { let w = l.end_ms - l.start_ms; l.end_ms = ms; l.start_ms = (ms - w).max(0) } n
}
fn sized(d: &Doc, ms: i64, hint: &str) -> Opt { let n = resized(d, ms); Opt { label: format!("片长改成 {} 秒", sec(ms)), hint: hint.into(), preview: format!("{} 镜，合计 {} 秒", n.shots.len(), sec(ms)), patch: patch_of(d, &n) } }

/// 每一档最长能拍多久：新手版一次生成整段，45 秒以内；进阶版 2 分钟以内；大师版不另设限
pub fn cap_ms(level: &str) -> i64 { match level { "entry" => 45_000, "plus" => 120_000, _ => 3_600_000 } }
pub fn level_name(level: &str) -> &'static str { match level { "entry" => "新手版", "plus" => "进阶版", _ => "大师版" } }
/// 片长超过这一档的上限：改短，或者升一档
fn over(d: &Doc, v: &mut Vec<Issue>) {
    let cap = cap_ms(&d.level); if d.duration_ms <= cap { return } let entry = d.level == "entry";
    let mut i = issue("level-long".into(), "block", "time", if entry { "say" } else { "length" }, format!("{}最长 {} 秒，现在是 {} 秒", level_name(&d.level), sec(cap), sec(d.duration_ms)), if entry { "新手版一次生成整段，不拆段。更长的片子要用进阶版或大师版。" } else { "进阶版做 2 分钟以内的片子，更长的要用大师版。" });
    i.options.push(if entry || d.shots.is_empty() { Opt { label: format!("片长改成 {} 秒", sec(cap)), hint: "别的都不动".into(), preview: String::new(), patch: json!({"duration_ms": cap}) } } else { sized(d, cap, "分镜跟着缩短") });
    let up = if entry { "plus" } else { "master" }; i.options.push(Opt { label: format!("升到{}", level_name(up)), hint: "片长不动".into(), preview: if entry { "多出类型、故事、角色、场景、台词和分镜这些步骤".into() } else { "多出性格、人物变化、表演、动作运镜这些步骤".into() }, patch: json!({"level": up}) });
    v.push(i)
}
/// 新手版升上来的，成片先用片子自己的声音（story::grade）。头一次给台词配上音、录上音，成片就跟着改用配音，不然白配了
pub fn voiced(old: &Doc, d: &mut Doc) { let any = |d: &Doc| d.lines.iter().any(|l| !l.audio.is_empty()); if d.audio.source == "orig" && old.audio.source == "orig" && any(d) && !any(old) { d.audio.source = "dub".into() } }
/// 新手版的片子只有一场、一镜，从头拍到尾：片长、人物变了，这副架子跟着变。故事不写进镜头里，下单时现拼（entry_text）
pub fn easy(d: &mut Doc) {
    if d.level != "entry" || d.shots.len() > 1 || d.scenes.len() > 1 { return }
    if d.scenes.is_empty() { d.scenes.push(Scene { id: "S01".into(), title: "画面".into(), ..Default::default() }) }
    let (sid, ms) = (d.scenes[0].id.clone(), d.duration_ms); d.scenes[0].start_ms = 0; d.scenes[0].end_ms = ms;
    if d.shots.is_empty() { d.shots.push(Shot { id: format!("{sid}-H01"), title: "全片".into(), ..Default::default() }) }
    let all: Vec<String> = d.actors.iter().filter(|a| !a.aside).take(easy_most(d)).map(|a| a.id.clone()).collect(); let s = &mut d.shots[0]; s.scene_id = sid; s.start_ms = 0; s.end_ms = ms; s.actors = all;
}
/// 新手版的人物图最多用几张：带货的还有一张商品图，少一张；口播只有一个人说话。超出来的先收着（aside），换回来还在
pub fn easy_most(d: &Doc) -> usize { match d.video_type.as_str() { "commerce" => 2, "talk" => 1, _ => 3 } }
/// 换了一种视频，重新看人物图露几张：露着的排前面，收着的排后面，放得下的都露出来
pub fn easy_seats(d: &mut Doc) { let most = easy_most(d); d.actors.sort_by_key(|a| a.aside); for (i, a) in d.actors.iter_mut().filter(|a| a.looks.iter().any(|l| !l.asset.is_empty())).enumerate() { a.aside = i >= most } }
/// 新手版放的图：[素材, 给人看的说明, 跟模型怎么说它]。带货的先是商品，然后是人物、环境
pub fn easy_pics(d: &Doc) -> Vec<(String, String, String)> {
    let mut o: Vec<(String, String, String)> = vec![]; if d.video_type == "commerce" && !d.goods.is_empty() { o.push((d.goods.clone(), "商品".into(), "这条片子要卖的商品，外形、颜色、包装和标志都照它来".into())) }
    o.extend(d.actors.iter().filter(|a| !a.aside).filter_map(|a| { let x = d.look_for(a, "").map(|l| l.asset).filter(|x| !x.is_empty())?; let n = d.name_of(&a.id); Some((x, n.clone(), format!("{n}，全片保持这个长相和服装"))) }).take(easy_most(d)));
    if let Some(x) = d.scenes.first().map(|s| s.place.asset.clone()).filter(|x| !x.is_empty()) { o.push((x, "环境".into(), "故事发生的地方，布置和光线照它来".into())) } o
}
/// 勾了的画面提示，一条一句。目录里去掉了的不算；换过视频种类、现在页面上看不到的那一组也不算，换回来还在
pub fn easy_words(d: &Doc) -> Vec<(&'static str, &'static str)> { let k = lexicon::easy_kind(&d.video_type)["words"].as_array(); d.words.iter().filter(|w| k.is_none_or(|k| k.iter().any(|g| g == lexicon::easy_group(w)))).map(|w| lexicon::easy_word(w)).filter_map(|w| Some((w["name"].as_str()?, w["text"].as_str()?))).collect() }
/// 是不是口播：不说话就不成片，没写台词的，照他写的故事讲
fn speaks(d: &Doc) -> bool { d.video_type == "talk" }
/// 新手版拼成的一段话：开头一句交代片长、哪种视频、风格和画幅，然后是用户写的故事、勾的画面提示、台词，都是原样。交给视频模型之前还要请文本模型改写一遍（polish.rs），没改成就发这一份
pub fn entry_text(d: &Doc) -> String {
    let (w, l) = (easy_words(d), d.talk.lines()); let mut o = vec![head(d, d.duration_ms), d.ask.trim().to_string()];
    if !w.is_empty() { o.push(format!("画面里要有：{}。", w.iter().map(|w| w.1.trim_end_matches('。')).collect::<Vec<_>>().join("；"))) }
    o.push(if !l.is_empty() { format!("台词照原样说，一个字不改：\n{}", l.join("\n")) } else if speaks(d) { "人物看着镜头，把上面的内容讲出来。".into() } else if !crate::polish::quoted(&d.ask).is_empty() { "人物只说故事里引号里的话，照原样说。".into() } else { "没有台词，人物不开口说话。".into() });
    o.into_iter().filter(|x| !x.is_empty()).collect::<Vec<_>>().join("\n\n")
}
/// 请文本模型改写时给它看的：用户选的、写的，一样一行摆出来
pub fn easy_brief(d: &Doc, model: &str, pics: &[(String, String, String)], most: usize) -> String {
    let (w, l) = (easy_words(d), d.talk.lines()); let mut o = vec![format!("视频类型：{}", or(lexicon::easy_kind(&d.video_type)["name"].as_str().unwrap_or(""), "短片")), format!("画面风格：{}", look_words(d)), format!("片长：{} 秒", sec(d.duration_ms)), format!("画幅：{}", shape(d)), format!("视频模型：{model}")];
    if !pics.is_empty() { o.push(format!("参考图：{}", pics.iter().enumerate().map(|(i, p)| format!("@图{} 是{}", i + 1, p.1)).collect::<Vec<_>>().join("；"))) }
    o.push(format!("最多写：{most} 字")); o.push(format!("用户写的故事：\n{}", d.ask.trim()));
    if !w.is_empty() { o.push(format!("用户勾选的画面提示：\n{}", w.iter().map(|(n, t)| format!("- {n}：{t}")).collect::<Vec<_>>().join("\n"))) }
    o.push(if l.is_empty() { if speaks(d) { "台词：用户没有写，照他的故事替他写".into() } else { "台词：没有".into() } } else { format!("台词（一字不改）：\n{}", l.join("\n")) }); o.join("\n")
}
/// 新手版的画面风格怎么写：用目录里专门给新手版写的那句，是真人、二维还是三维都写在里面了；老片子选的别的风格，照原来的呈现方式加风格
fn look_words(d: &Doc) -> String { lexicon::easy_style(&d.style_id)["words"].as_str().map_or_else(|| [lexicon::words_of("mediums", &d.medium), lexicon::words_of("styles", &d.style_id)].into_iter().filter(|x| !x.is_empty()).collect::<Vec<_>>().join("，"), String::from) }
/// 新手版只查它用得到的几样：哪种视频、风格、故事、台词、时长
fn easy_check(d: &Doc) -> Vec<Issue> {
    let mut v = vec![];
    if lexicon::easy_kind(&d.video_type).is_null() { v.push(issue("need-kind".into(), "block", "missing", "kind", "还没有选做什么视频", "五种里选一种。")) }
    if d.style_id.is_empty() || d.medium.is_empty() { v.push(issue("need-style".into(), "block", "missing", "look", "还没有选风格", "选一种，全片统一。")) }
    else if !lexicon::style_fits(&d.style_id, &d.medium) { v.push(issue("style-medium".into(), "block", "style", "look", format!("“{}”不适用于{}", lexicon::name_of("styles", &d.style_id), lexicon::name_of("mediums", &d.medium)), "换一种风格。")) }
    if d.ask.trim().is_empty() { v.push(issue("need-ask".into(), "block", "missing", "say", "还没有写故事", "写一句你想拍什么。")) }
    if d.talk.on && d.talk.lines().is_empty() { v.push(issue("need-talk".into(), "block", "missing", "say", "还没有写说什么", if speaks(d) { "写上要说的话，或者改选“照故事替我说”。" } else { "写上要说的话，或者改选“没有台词”。" })) }
    // 台词念不完的不拦，提醒他改长：念得赶，或者说到一半就没了
    let ms: i64 = d.talk.lines().iter().map(|l| speech::estimate(d, &new_line(d, "", &crate::polish::speaker(l, d).words, 0, 0)).ms).sum(); if ms > d.duration_ms { let to = [5_000, 10_000, 15_000, 30_000, 45_000].into_iter().find(|x| *x >= ms); let mut i = issue("talk-long".into(), "warn", "time", "say", format!("这些话大约要说 {} 秒，视频只有 {} 秒", sec((ms + 999) / 1000 * 1000), sec(d.duration_ms)), if to.is_some() { "把时长改长一点，或者把话删短一点。" } else { "把话删短一点。新手版最长 45 秒。" }); if let Some(to) = to { i.options.push(Opt { label: format!("改成 {} 秒", sec(to)), hint: "台词不动".into(), preview: String::new(), patch: json!({"duration_ms": to}) }) } v.push(i) }
    over(d, &mut v); v
}
pub fn check(d: &Doc) -> Vec<Issue> {
    if d.level == "entry" { return easy_check(d) }
    let mut v = vec![]; over(d, &mut v);
    // 短剧要定人物立场、接着上一集拍，动作短片要排招式和运镜：进阶版里没有这些步骤
    if d.level == "plus" && ["drama", "action"].contains(&d.video_type.as_str()) { let mut i = issue("level-type".into(), "block", "missing", "type", format!("{}要用大师版", lexicon::name_of("types", &d.video_type)), "短剧要定人物立场、接着上一集拍，动作短片要排招式和运镜，这些步骤在大师版里。"); i.options.push(Opt { label: "升到大师版".into(), hint: "已经填的都留着".into(), preview: "多出性格、人物变化、表演、动作运镜这些步骤".into(), patch: json!({"level": "master"}) }); v.push(i) }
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
    for s in &settle(d).shots { let p: Vec<&Pick> = s.picks.iter().collect(); for (k, c) in lexicon::clashes(&p).into_iter().enumerate() { if d.scene(&s.scene_id).is_some_and(|sc| sc.picks.iter().any(|x| x.name == c.a) && sc.picks.iter().any(|x| x.name == c.b)) { continue } v.push(clash(d, format!("shot-{}-{k}", s.id), None, d.shot(&s.id), c)) } }
    if d.medium == "live" { if let Some(p) = d.scenes.iter().flat_map(|s| &s.picks).chain(d.shots.iter().flat_map(|s| &s.picks)).find(|p| p.id.starts_with("fx.exaggerate.")) { v.push(issue("live-exaggerate".into(), "info", "pick", "fight", format!("真人版默认保留人体结构，“{}”只在接触瞬间生效", p.name), "落地或收势后恢复正常比例。不想要可以取消。")) } }
    // 分场表改过，镜头还是旧的
    // 音效挂的那一镜已经不在了：导出时这个音效不会响，说出来
    for x in d.audio.fx.iter().filter(|x| !d.shots.is_empty() && d.shot(&x.shot_id).is_none()) {
        let mut i = issue(format!("fx-{}", x.id), "warn", "fx", "sound", format!("音效“{}”挂的那一镜已经不在了", if x.text.chars().count() > 12 { x.text.chars().take(12).collect::<String>() + "…" } else { x.text.clone() }), "导出的成片里不会有这个音效。到“声音字幕”里把它放到别的镜头上，或者去掉。"); i.item = x.id.clone();
        let mut au = d.audio.clone(); au.fx.retain(|y| y.id != x.id); i.options.push(Opt { label: "去掉这个音效".into(), hint: "做好的声音还在本片素材里".into(), preview: format!("剩 {} 个音效", au.fx.len()), patch: json!({"audio": au}) }); v.push(i);
    }
    for (n, s) in d.scenes.iter().enumerate().filter(|(_, s)| !d.shots.is_empty() && !d.shots.iter().any(|x| x.scene_id == s.id)) {
        let mut i = issue(format!("empty-{}", s.id), "warn", "scene", "outline", format!("第 {} 场“{}”里没有镜头", n + 1, s.title), "这一场不会拍出来。想拍它，到“主线”里重新排分镜；不要了就去掉。"); i.scene_id = s.id.clone();
        let rest: Vec<&Scene> = d.scenes.iter().filter(|x| x.id != s.id).collect(); i.options.push(Opt { label: "去掉这一场".into(), hint: "镜头和时间都不动".into(), preview: format!("剩 {} 场", rest.len()), patch: json!({"scenes": rest}) }); v.push(i);
    }
    for (n, s) in d.scenes.iter().enumerate().filter(|(_, s)| s.edited && s.planned != told(s) && d.shots.iter().any(|x| x.scene_id == s.id)) {
        let (sc, sh) = refresh(d, &[s.id.clone()]); let next: Vec<String> = d.scenes[n + 1..].iter().take(1).map(|x| format!("第 {} 场“{}”的开头", n + 2, x.title)).collect();
        let mut i = issue(format!("scene-{}", s.id), "warn", "scene", "outline", format!("第 {} 场“{}”改过，镜头还是旧的", n + 1, s.title), format!("按新内容重排这一场的镜头。{}亲手改过和锁定的镜头不动。", if next.is_empty() { String::new() } else { format!("{}也请看一眼接不接得上。", next[0]) })); i.scene_id = s.id.clone();
        i.options.push(Opt { label: "只重排这一场".into(), hint: "其他场次不变".into(), preview: sh.iter().filter(|x| x.scene_id == s.id).map(|x| x.title.clone()).collect::<Vec<_>>().join(" → "), patch: json!({"scenes": sc, "shots": sh}) });
        let mut keep = d.scenes.clone(); keep[n].planned = told(s); i.options.push(Opt { label: "镜头不用改".into(), hint: "保留现在的分镜".into(), preview: "只更新分场表".into(), patch: json!({"scenes": keep}) }); v.push(i);
    }
    for (n, s) in d.shots.iter().enumerate().filter(|(_, s)| s.action.trim().is_empty() && s.prompt.trim().is_empty()) { let mut i = issue(format!("blank-{}", s.id), "warn", "blank", "outline", format!("第 {} 镜还没写拍什么", n + 1), "在分镜里写一句画面，不然模型只能自己猜。"); i.shot_id = s.id.clone(); v.push(i) }
    let blur: Vec<usize> = (0..d.shots.len()).filter(|&n| guessed(d, n)).collect(); let more = blur.len().saturating_sub(4);
    for (at, &n) in blur.iter().take(4).enumerate() {
        let s = &d.shots[n]; let mut i = issue(format!("who-{}", s.id), "warn", "who", "emotion", format!("第 {} 镜没标是谁", n + 1), if at == 3 && more > 0 { format!("只写了“他”或“两人”，模型得猜，定妆图也不一定带得对。后面还有 {more} 镜也这样，处理完再列。") } else { "只写了“他”或“两人”，模型得猜，定妆图也不一定带得对。".into() }); i.shot_id = s.id.clone(); let near = cast_of(d, n);
        let set = |ids: Vec<String>| { let mut sh = d.shots.clone(); sh[n].actors = ids; json!({"shots": sh}) }; let mut l: Vec<&Actor> = near.clone(); l.extend(d.actors.iter().filter(|a| !near.iter().any(|x| x.id == a.id)));
        if near.len() > 1 { let w = near.iter().map(|a| d.name_of(&a.id)).collect::<Vec<_>>().join("、"); i.options.push(Opt { label: format!("{w}都在"), hint: format!("第 {} 镜标上他们", n + 1), preview: format!("出镜：{w}"), patch: set(near.iter().map(|a| a.id.clone()).collect()) }) }
        for a in l.into_iter().take(5) { let w = d.name_of(&a.id); i.options.push(Opt { label: format!("是{w}"), hint: format!("第 {} 镜标上这个人", n + 1), preview: format!("出镜：{w}"), patch: set(vec![a.id.clone()]) }) } v.push(i)
    }
    timeline_issues(d, &mut v);
    room_issues(d, &mut v);
    line_issues(d, &mut v);
    let mut nth: std::collections::BTreeMap<Option<usize>, usize> = Default::default();
    let quiet = unsaid(d, None); let more = quiet.len().saturating_sub(4); // 一次列几条，处理完再列后面的：每条都带着整张台词表
    for (at, (n, x, p)) in quiet.into_iter().take(4).enumerate() {
        let k = nth.entry(n).or_insert(0); *k += 1; let q = x.text.clone(); let s = n.map(|n| &d.shots[n]); let mut i = issue(format!("say-{}-{k}", s.map(|s| s.id.as_str()).unwrap_or("0")), "info", "say", "lines", format!("{}有人说“{}”，台词里还没有", n.map(|n| format!("第 {} 镜", n + 1)).unwrap_or_else(|| "故事里".into()), if q.chars().count() > 14 { q.chars().take(12).collect::<String>() + "…" } else { q.clone() }), format!("放进台词，才有配音和字幕。{}{}", if x.who.is_none() { "看不准是谁说的，请选一个；是别人说的，先到“角色”里加上这个人。" } else { "" }, if at == 3 && more > 0 { format!("后面还有 {more} 句，处理完再列。") } else { String::new() })); i.shot_id = s.map(|s| s.id.clone()).unwrap_or_default(); i.ask = x.who.is_none();
        let near: Vec<String> = x.who.clone().into_iter().chain(x.maybe.clone()).chain(n.into_iter().flat_map(|n| cast_of(d, n)).map(|a| a.id.clone())).chain(d.actors.iter().map(|a| a.id.clone())).filter(|a| a != "narrator" || x.who.as_deref() == Some("narrator")).collect(); let mut seen = std::collections::BTreeSet::new(); let mut l: Vec<String> = near.into_iter().filter(|a| seen.insert(a.clone())).take(5).collect(); if !l.iter().any(|a| a == "narrator") { l.push("narrator".into()) }
        for a in l { let w = d.name_of(&a); let mut z = Doc { lines: d.lines.clone(), ..d.clone() }; let mut l = new_line(d, &a, &q, 0, 2000); l.off = x.off; if let Some(s) = s { let need = (speech::estimate(d, &l).ms.max(1000) + 99) / 100 * 100; (l.start_ms, l.end_ms) = (0, need); z.lines.push(l); let k = z.lines.len() - 1; settle_in(&mut z, vec![(k, s.start_ms + ((s.end_ms - s.start_ms - need).max(0) as f64 * p) as i64 / 100 * 100, need, (s.start_ms, s.end_ms))]) } else { z.lines.push(l) } if a == "narrator" { crate::story::voice_over(&mut z) }
            i.options.push(Opt { label: format!("是{w}说的"), hint: "放进台词".into(), preview: format!("{w}：“{q}”"), patch: patch_of(d, &z) }) }
        if let Some(k) = n { let cut = |t: &str| { let x = hush(d, t, &q); if x == t && t.contains(&q) { t.replace(&q, "").replace("“”", "") } else { x } }; /* 引号没写全的，照样去得掉 */ let mut z = d.clone(); let t = &mut z.shots[k]; (t.action, t.prompt) = (cut(&t.action), cut(&t.prompt)); hold(&mut z, &q); i.options.push(Opt { label: "不要这句".into(), hint: "从画面里去掉".into(), preview: z.shots[k].action.clone(), patch: patch_of(d, &z) }) } v.push(i)
    }
    // 动作排不下
    if d.video_type == "action" && !d.events.is_empty() { for o in schedule(&d.events, d.duration_ms).1 { v.push(overrun(d, &o)) } }
    for c in d.constraints.iter().filter(|c| c.locked && !c.event_id.is_empty()) {
        if d.shots.is_empty() || !d.events.iter().any(|e| e.id == c.event_id) { continue }
        let ok = match c.kind.as_str() { "at" => d.shots.iter().any(|s| s.start_ms == c.ms), "duration" => d.shots.iter().any(|s| s.end_ms - s.start_ms == c.ms), _ => true };
        if !ok { let mut i = issue(format!("cons-{}", c.id), "warn", "time", "timing", if c.kind == "at" { format!("第 {} 秒没有对上“{}”", sec(c.ms), c.label) } else { format!("“{}”应当持续 {} 秒", c.label, sec(c.ms)) }, "原话锁定了这个时间，分镜改动后没有保留。");
            // 重排以后真的对得上才给这一条；对不上的，是别的动作把时间占满了
            let (sc, sh) = propose(d); let fits = if c.kind == "at" { sh.iter().any(|s| s.start_ms == c.ms) } else { sh.iter().any(|s| s.end_ms - s.start_ms == c.ms) }; if fits { i.options.push(Opt { label: "按锁定时间重排".into(), hint: "其他内容沿用".into(), preview: "发生时刻和持续时长恢复为原话".into(), patch: json!({"scenes": sc, "shots": sh}) }) } else { i.detail = "原话写了这个时间，和片长或者别的动作的时间对不上，这一版没能照做。".into() }
            i.options.push(Opt { label: "不用卡这个时间".into(), hint: "分镜不动".into(), preview: "这条时间要求不再检查".into(), patch: json!({"constraints": d.constraints.iter().cloned().map(|mut x| { if x.id == c.id { x.locked = false } x }).collect::<Vec<_>>()}) }); v.push(i) }
    }
    let open = d.parse.iter().filter(|p| p.status == "suggested" && !p.question.is_empty()).count();
    if open > 0 { v.push(issue("doubts".into(), "warn", "doubt", "paste", format!("还有 {open} 个疑问没有回答"), "没有确认的内容不会写入镜头稿。")) }
    v
}

/// 故事和片长配不配：没东西拍的秒数也要花钱；事情太多，每一件都一闪而过
fn room_issues(d: &Doc, v: &mut Vec<Issue>) {
    let total = d.duration_ms; if d.one_take && total > SHOT_MAX && !d.shots.is_empty() { let mut i = issue("onetake-long".into(), "warn", "take", "timing", format!("一镜到底，{} 秒要一次拍完", sec(total)), "现在的视频模型一次最多拍 15 秒左右，中间又不能切开，到生成那一步会被拦下来。"); i.options.push(Opt { label: "改成可以切镜".into(), hint: "片长不变".into(), preview: "分成几段生成，再接起来".into(), patch: json!({"one_take": false}) }); i.options.push(sized(d, SHOT_MAX, "保留一镜到底")); v.push(i) }
    if d.shots.is_empty() || d.fit_ms == total { return } let keep = Opt { label: format!("就按 {} 秒拍", sec(total)), hint: "不再提醒".into(), preview: "片长和分镜都不动".into(), patch: json!({"fit_ms": total}) };
    if d.video_type == "talk" { if !d.lines.iter().any(|l| !l.text.trim().is_empty()) { v.push(issue("no-script".into(), "warn", "room", "story", "还没有口播稿，片子里没有人说话", "只写了讲什么，画面里的人对着镜头没有词。到“主线”里写上稿子，会一句句变成台词、字幕和配音。")) } return }
    if d.video_type == "action" && !d.events.is_empty() { return } let len = |s: &Shot| s.end_ms - s.start_ms; let spare: i64 = d.shots.iter().filter(|s| idle(s)).map(len).sum(); let real: Vec<&Shot> = d.shots.iter().filter(|s| !idle(s)).collect();
    if real.is_empty() { v.push(issue("no-story".into(), "warn", "room", "story", format!("还没写拍什么，这 {} 秒都是全景、神情和空镜", sec(total)), "生成时照样按秒收费。先到“故事”里写几句发生了什么，再重新排分镜。")); return }
    let to = (real.iter().map(|s| { let (a, n) = need(d, &s.action); (n * 8 / 5).clamp(6000, 12_000).max(a) }).sum::<i64>() + 4000) / 5000 * 5000; let to = to.max(10_000);
    if spare * 2 >= total && to * 5 <= total * 4 { let mut i = issue("room".into(), "warn", "room", "story", format!("写下的内容大约够拍 {} 秒，片长有 {} 秒", sec(to), sec(total)), format!("有 {} 秒是补上的全景、神情和空镜，生成时照样按秒收费。可以把故事写长一点，或者缩短影片。", sec(spare))); i.options.push(sized(d, to, "故事一字不动")); i.options.push(keep); v.push(i); return }
    // 故事里有几件事，每件都要几秒才看得清
    let all: Vec<String> = sections(d).into_iter().filter(|b| b.own).flat_map(|b| sentences(&b.text)).collect(); let want: i64 = all.iter().map(|x| need(d, x).1).sum(); if all.len() > 3 && want * 10 >= total * 17 && want <= 900_000 { let to = (want + 4999) / 5000 * 5000; let mut i = issue("crowded".into(), "info", "room", "story", format!("故事里有 {} 件事，{} 秒有点挤", all.len(), sec(total)), format!("平均一件事只有 {} 秒，画面会很赶。全都拍清楚大约要 {} 秒。", sec(total / all.len() as i64 / 500 * 500), sec(to))); i.options.push(sized(d, to, "每件事都拍清楚，费用会增加")); i.options.push(keep); v.push(i) }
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
    for (n, s) in d.shots.iter().enumerate() { if s.start_ms != t || s.end_ms <= s.start_ms { broken.get_or_insert((n, s)); } t = s.end_ms }
    if t == d.duration_ms && broken.is_none() { return }
    let mut i = issue("timeline".into(), "block", "time", "outline", format!("分镜合计 {} 秒，成片是 {} 秒", sec(sum), sec(d.duration_ms)), broken.map(|(n, s)| format!("第 {} 镜“{}”{}", n + 1, s.title, if s.end_ms <= s.start_ms { "没有时长。" } else if n == 0 { "没有从头开始。" } else { "和前一镜之间有空当或重叠。" })).unwrap_or_else(|| "镜头时长相加必须等于片长。".into()));
    i.shot_id = broken.map(|x| x.1.id.clone()).unwrap_or_default();
    // 锁定的镜头不动，别的等比让；全锁着的、让不出来的，才一起等比
    let len = |s: &Shot| s.end_ms - s.start_ms; let kept: i64 = d.shots.iter().filter(|s| s.locked).map(len).sum(); let free = d.shots.iter().filter(|s| !s.locked).count() as i64; let hold = kept > 0 && free > 0 && d.duration_ms - kept >= free * 1000 && d.shots.iter().all(|s| !s.locked || len(s) > 0);
    let mut some = split(d.duration_ms - if hold { kept } else { 0 }, &d.shots.iter().filter(|s| !hold || !s.locked).map(|s| (len(s) / 100).max(1)).collect::<Vec<_>>()).into_iter(); let lens: Vec<i64> = d.shots.iter().map(|s| if hold && s.locked { len(s) } else { some.next().unwrap_or(1000) }).collect();
    let mut shots = d.shots.clone(); let mut t = 0;
    for (s, l) in shots.iter_mut().zip(&lens) { s.start_ms = t; t += l; s.end_ms = t }
    i.options.push(Opt { label: "按比例对齐到片长".into(), hint: if hold { "锁定的镜头不动，其余等比调整" } else { "每镜等比调整" }.into(), preview: lens.iter().map(|l| sec(*l)).collect::<Vec<_>>().join(" ＋ ") + &format!(" ＝ {} 秒", sec(d.duration_ms)), patch: along(d, &shots) });
    i.options.push(Opt { label: format!("把片长改成 {} 秒", sec(sum)), hint: "费用会随之变化".into(), preview: format!("成片 {} 秒", sec(sum)), patch: { let mut sh = d.shots.clone(); let mut t = 0; for s in &mut sh { let l = (s.end_ms - s.start_ms).max(500); s.start_ms = t; t += l; s.end_ms = t } let mut p = along(d, &sh); p["duration_ms"] = json!(t); p } });
    v.push(i);
}
/// 镜头换了起止（shots，先后没变）：场次跟着，台词跟着它所在的那一镜，说到这一镜几成的地方开口还是几成；镜头变短，末尾说不完的往前让，让到头还说不完就从头一句接一句说
fn along(d: &Doc, shots: &[Shot]) -> Value {
    let (mut scenes, mut lines) = (d.scenes.clone(), d.lines.clone());
    for s in &mut scenes { let mut own = shots.iter().filter(|x| x.scene_id == s.id); if let Some(a) = own.next() { s.start_ms = a.start_ms; s.end_ms = own.next_back().unwrap_or(a).end_ms } }
    for (o, n) in d.shots.iter().zip(shots) {
        let (was, now) = (o.end_ms - o.start_ms, n.end_ms - n.start_ms); let mut own: Vec<usize> = (0..lines.len()).filter(|&k| (o.start_ms..o.end_ms).contains(&d.lines[k].start_ms)).collect(); own.sort_by_key(|&k| d.lines[k].start_ms); if own.is_empty() { continue }
        let by: Vec<i64> = own.iter().map(|&k| d.lines[k].start_ms - o.start_ms).collect(); let part: Vec<i64> = by.iter().map(|x| if was == now { *x } else { x * now / was / 100 * 100 }).collect(); let (mut put, mut end) = (part.clone(), now);
        for j in (0..own.len()).rev() { let l = &d.lines[own[j]]; let room = (l.end_ms - l.start_ms).min(by.get(j + 1).copied().unwrap_or(was) - by[j]); put[j] = put[j].min(end - room); end = put[j] }
        if put[0] < 0 { let a = put[0]; for x in &mut put { *x -= a } if put[own.len() - 1] >= now { put = part } }
        for (&k, x) in own.iter().zip(&put) { let l = &mut lines[k]; let to = n.start_ms + x; l.end_ms += to - l.start_ms; l.start_ms = to }
    }
    json!({"shots": shots, "scenes": scenes, "lines": lines})
}
/// 刚记下、还没放到哪一镜的台词：都写着 0 到 2 秒
fn loose(l: &Line) -> bool { l.start_ms == 0 && l.end_ms == 2000 && (l.from == "story" || l.from.starts_with("paste:")) }
fn bare(t: &str) -> String { t.chars().filter(|c| c.is_alphanumeric()).collect() }
/// 有人开口说的一句话。at：引号从第几个字节起；who：看得出来是谁，旁白是 narrator；maybe：拿不准时最像的那个；off：听得见、人的嘴不动（心里话、信、电话那头）
#[derive(Clone, Debug, PartialEq)]
pub struct Said { pub text: String, pub at: usize, pub who: Option<String>, pub maybe: Option<String>, pub off: bool }
/// 一段话里有人开口说的每一句。trail 记着前面说到谁，读完这段接着往下用
pub fn talk(d: &Doc, t: &str, trail: &mut Trail) -> Vec<Said> {
    let mut out: Vec<Said> = vec![]; if !t.contains(['“', '「', '『', '"']) { follow(d, trail, t); return out }
    let m = mask(t); let (mut from, mut end) = (0, 0); let mut turns: Vec<Option<String>> = vec![]; let after = |x: &str, l: &[char]| x.rfind(l).map_or(0, |i| i + x[i..].chars().next().unwrap().len_utf8());
    for c in QUOTED.captures_iter(t) {
        let g = c.get(0).unwrap(); let q = c[1].trim().to_string(); if bare(&q).is_empty() { continue }
        // 这一句从哪里开始：上一个句号，或者上一句引号收尾的地方
        let over = t[..end].trim_end_matches(['”', '」', '』', '"']).ends_with(['。', '！', '？', '!', '?', '…']); let lo = if over { end } else { (g.start().saturating_sub(900)..=g.start()).find(|i| m.is_char_boundary(*i)).unwrap_or(0).max(end.min(g.start())) }; let start = lo + after(&m[lo..g.start()], &['。', '！', '？', '!', '?', '\n', '；']); // 上一句引号已经收住一句话的，不用再往它前面找；别的最多往回看三百来个字
        if start > from { follow(d, trail, &t[from..start]); from = start } let Some((half, behind)) = crate::brief::speech_at(t, g.range()) else { continue };
        let lead = t[start..g.start()].trim_end().trim_end_matches(['：', ':', '，', ',']).trim_end(); let cut = after(lead, &['，', ',', '；', ';', '”', '」', '“', '「']); let (before, said) = if behind { ("", &half[..]) } else { (&lead[..cut], &lead[cut..]) }; let word = said.trim();
        let near = end > 0 && bare(&m[end..g.start()]) == bare(if behind { "" } else { said }); let not = if near && !["又", "接着", "继续", "再", "还", "补"].iter().any(|w| said.contains(w)) { turns.last().cloned().flatten() } else { None };
        let (who, maybe) = if ["旁白", "画外音", "解说", "独白", "字幕"].iter().any(|w| word.starts_with(w) || word.ends_with(w) && word.chars().count() <= w.chars().count() + 2) && !who::hit(word) { (Some("narrator".to_string()), None) }
            else if word.is_empty() && before.trim().is_empty() { let last = turns.last().cloned().flatten(); (None, turns.iter().rev().nth(1).cloned().flatten().filter(|x| Some(x) != last.as_ref()).or_else(|| d.actors.iter().map(|a| a.id.clone()).find(|x| last.is_some() && d.actors.len() == 2 && Some(x) != last.as_ref())).or_else(|| trail.mouth(d, "", "", last.as_deref()).1)) }
            else { trail.mouth(d, before, said, not.as_deref()) };
        let whole = format!("{before}{said}"); let off = who.as_deref() != Some("narrator") && (crate::brief::unspoken(word) || ["电话那头", "电话里", "听筒里", "话筒里", "广播里", "收音机里", "录音里", "对讲机里", "画外音", "语音里"].iter().any(|w| whole.contains(w)));
        turns.push(who.clone().or(maybe.clone())); end = g.end(); out.push(Said { text: q, at: g.start(), who, maybe, off })
    }
    follow(d, trail, &t[from..]); out
}
/// 写了有人开口、台词表里却没有的话：(第几镜, 那一句, 在这一镜的几成处)。没排镜头的看填的内容。贴长文的在“核对”那一步问过，不再问；口播另有原稿
fn unsaid(d: &Doc, on: Option<&[usize]>) -> Vec<(Option<usize>, Said, f64)> {
    if d.video_type == "talk" { return vec![] } let mut have: Vec<String> = d.lines.iter().flat_map(|l| [bare(&l.text), bare(&l.quote), bare(&told_now(&kept_as(&d.lines, quote_of(l))))]).chain(d.parse.iter().filter(|x| x.key == "line").map(|x| bare(&x.value))).chain(d.mute.iter().filter(|_| d.shots.is_empty()).map(|x| bare(x))).filter(|x| !x.is_empty()).collect(); let known = |have: &[String], q: &str| { let b = bare(q); let long = |x: &str| x.chars().count() >= 4; have.iter().any(|h| *h == b || long(&b) && h.contains(&b) || long(h) && b.contains(h.as_str())) }; let mut v = vec![];
    let from: Vec<(Option<usize>, &str)> = if d.shots.is_empty() { let m = d.form.get(&d.video_type); lexicon::item("types", &d.video_type)["fields"].as_array().into_iter().flatten().filter_map(|f| m?.get(f["k"].as_str()?)).chain([&d.story.low, &d.story.turn]).map(|x| (None, x.as_str())).collect() } else { d.shots.iter().enumerate().filter(|(i, s)| !idle(s) && on.is_none_or(|l| l.contains(i))).map(|(i, s)| (Some(i), if s.prompt.is_empty() { s.action.as_str() } else { s.prompt.as_str() })).collect() };
    if !from.iter().any(|(_, t)| QUOTED.captures_iter(t).any(|c| !known(&have, &c[1]))) { return v } let mut trail = Trail::default();
    for (i, t) in from { for x in talk(d, t, &mut trail) { if known(&have, &x.text) { continue } have.push(bare(&x.text)); let p = x.at as f64 / t.len().max(1) as f64; v.push((i, x, p)) } }
    v
}
/// 用户刚说的话里，写明了谁开口的，记进台词表，排好镜头再放到那一镜。看不出是谁的不猜，检查里会问
pub fn hear(d: &mut Doc, text: &str) {
    if d.video_type == "talk" || !d.shots.is_empty() { return }
    for x in talk(d, text, &mut Trail::default()) { d.mute.retain(|m| bare(m) != bare(&x.text)); let Some(who) = x.who else { continue }; if d.lines.iter().any(|l| bare(&l.text) == bare(&x.text)) { continue } let l = Line { off: x.off, ..new_line(d, &who, &x.text, 0, 2000) }; d.lines.push(l) }
    crate::story::voice_over(d)
}
pub(crate) fn new_line(d: &Doc, who: &str, text: &str, a: i64, z: i64) -> Line { Line { id: crate::brief::next_id(d.lines.iter().map(|l| l.id.as_str()), "D"), actor_id: who.into(), text: text.into(), quote: text.into(), tone: "自然".into(), speed: "natural".into(), locked: true, start_ms: a, end_ms: z, from: "story".into(), ..Default::default() } }
/// 画面里写着的这一句拿掉：“女孩问：‘还能修好吗？’”剩下“女孩问”
pub fn unquote(t: &str, q: &str) -> String { let mut o = t.to_string(); for (a, z) in [("“", "”"), ("「", "」"), ("『", "』"), ("\"", "\"")] { let x = format!("{a}{q}{z}"); while let Some(p) = o.find(&x) { let head = o[..p].trim_end().trim_end_matches(['：', ':', '，', ',']).to_string(); let tail = o[p + x.len()..].to_string(); o = if tail.is_empty() || tail.starts_with(['。', '，', '！', '？', '；']) || head.is_empty() { format!("{head}{}", if head.is_empty() { tail.trim_start_matches(['。', '，']) } else { &tail }) } else { format!("{head}。{tail}") } } }
    // 只剩一个“旁白”的，也去掉
    let bare = |x: &str| ["旁白", "画外音", "解说", "独白", "字幕"].contains(&x.trim().trim_end_matches(['：', ':', '。', '，']).trim()); if o.split(['。', '；']).any(bare) { o = sentences(&o).into_iter().filter(|x| !bare(x)).collect::<Vec<_>>().join("。") } o }
const MARKS: [(&str, &str); 4] = [("“", "”"), ("「", "」"), ("『", "』"), ("\"", "\"")];
/// 引号里写着的这一句，换成现在的说法
fn reword(t: &str, from: &str, to: &str) -> String { if from.is_empty() || !t.contains(from) { return t.into() } MARKS.iter().fold(t.to_string(), |t, (a, z)| t.replace(&format!("{a}{from}{z}"), &format!("{a}{to}{z}"))) }
/// 不说了的一句，连“女孩问”一起拿掉：留着“女孩问”，拍出来还是会张嘴。整段只有这一句的，写成这个人没有说话
pub fn hush(d: &Doc, t: &str, q: &str) -> String {
    static TAIL: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| regex::Regex::new(r"(?:又|再|还|才|就|便|接着|继续|终于|忽然|突然|开口|回头|一边|边|自言自语地?|(?:低|小|大|轻|高|沉|柔)声|(?:冷|微|苦|大|坏|傻|憨)?笑着|哭着|喘着|(?:冷冷|淡淡|轻轻|慢慢|缓缓|平静|温柔|认真|严肃|生气|喃喃)地?|[对向跟冲朝]着?[\p{Han}]{1,4}?)*(?:说|喊|道|问|答|吼|念|骂|嚷|叫|告诉|提醒|嘀咕|嘟囔|低语)[了着过出起道到他她它我你您们一几两句声大家自己]{0,6}$").unwrap());
    static BACK: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| regex::Regex::new(r"^\s*([\p{Han}]{1,8}?)(?:说|喊|问|答|道|吼|嚷|骂)(?:道|着|了|完)?([，。！？；\n]|$)").unwrap());
    const EDGE: [char; 16] = ['，', ',', '。', '；', ';', '！', '？', '!', '?', '\n', '”', '“', '」', '「', '』', '『']; const VOICE: [&str; 5] = ["旁白", "画外音", "解说", "独白", "字幕"];
    if q.is_empty() || !t.contains(q) { return t.into() } let mut o = t.to_string(); let mut last = String::new(); let mut all = String::new();
    for (a, z) in MARKS { let x = format!("{a}{q}{z}"); while let Some(p) = o.find(&x) {
        let e = p + x.len(); let (pre, post) = (o[..p].to_string(), o[e..].to_string()); let plain = |who: &str| who.is_empty() || VOICE.contains(&who) || !who::doing(who) && { let n = who.chars().count(); match who::hits(d, who).first() { Some(h) => n - who[h.s..h.e].chars().count() <= 2, None => n <= 5 } };
        // 后半句没写是谁：“女孩说：‘……’转身跑了”，留着“女孩”
        let lone = |rest: &str| { let c = rest.trim_start_matches(['，', ',']).split(EDGE).next().unwrap_or(""); !c.trim().is_empty() && who::hits(d, c).is_empty() && !who::hit(c) }; let open = |rest: &str| rest.is_empty() || rest.starts_with(['。', '，', '！', '？', '；', ',', '\n']);
        o = match crate::brief::speech_at(&o, p..e) {
            Some((_, true)) if BACK.is_match(&post) => { let c = BACK.captures(&post).unwrap(); let (who, end) = (c[1].to_string(), c[2].to_string()); let rest = &post[c.get(0).unwrap().end()..]; last.clone_from(&who);
                if end == "，" && !rest.is_empty() { format!("{pre}{who}{}{rest}", if plain(&who) { "" } else { "，" }) } else if plain(&who) { format!("{pre}{rest}") } else { format!("{pre}{who}{end}{rest}") } }
            Some(_) => {
                let head = pre.trim_end().trim_end_matches(['：', ':', '，', ',']).trim_end(); let from = head.rfind(EDGE).map_or(0, |i| i + head[i..].chars().next().unwrap().len_utf8()); let mut who = TAIL.replace(head[from..].trim(), "").trim().to_string(); if who.matches("一边").count() == 1 { who = who.replace("一边", "") }
                let front = &head[..from]; let bare = who.trim_end_matches(['，', ',']).to_string(); if !bare.is_empty() { last.clone_from(&bare) }
                if !plain(&bare) { format!("{front}{bare}{}{post}", if open(&post) { "" } else { "。" }) } else if lone(&post) && !bare.is_empty() && !VOICE.contains(&&bare[..]) { format!("{front}{bare}{}", post.trim_start_matches(['，', ','])) }
                else { let f = front.trim_end_matches(['，', ',']); let sep = if f.is_empty() || f.ends_with(EDGE) || open(&post) { "" } else { "。" }; format!("{f}{sep}{}", if f.is_empty() || f.ends_with(['。', '！', '？', '\n', '”']) { post.trim_start_matches(['。', '，', '；', ',']) } else { &post }) } }
            None => format!("{pre}{post}"),
        }; if last.is_empty() { all = "没有人开口".into() } else { all = if VOICE.contains(&&last[..]) { "空镜".into() } else { format!("{last}没有说话") } }
    } }
    if all.is_empty() { return t.into() } let o = o.replace("。。", "。").replace("，。", "。").replace("，，", "，").trim().trim_start_matches(['。', '，', '；']).to_string(); if o.chars().any(|c| c.is_alphanumeric()) { o } else { all }
}
/// 故事、动作清单、贴进来的原文里写的全部内容
fn sources(d: &Doc) -> String { let s = &d.story; d.form.get(&d.video_type).into_iter().flat_map(|m| m.values()).chain([&s.goal, &s.obstacle, &s.low, &s.turn, &s.moment, &s.ending]).chain(d.events.iter().map(|e| &e.text)).chain(d.scenes.iter().map(|s| &s.event)).chain(d.raw.iter().map(|r| &r.text)).chain(d.parse.iter().map(|p| &p.value)).map(|x| x.as_str()).collect::<Vec<_>>().join("\n") }
/// 这句话不说了：故事里写着的，记下来，重排时不再写进画面
pub fn hold(d: &mut Doc, q: &str) { let q = q.trim(); if q.is_empty() || d.mute.iter().any(|m| m == q) || d.lines.iter().any(|l| says(l) == q || quote_of(l) == q) || !sources(d).contains(q) { return } d.mute.push(q.into()) }
/// 照现在的台词看故事：改过的话换成现在的说法，不说了的拿掉。故事原文不动，只在排分镜、写创作要求时这样看
pub fn current(d: &Doc) -> Doc {
    let mut n = d.clone(); n.facts = settled_facts(d); if d.mute.is_empty() && !d.lines.iter().any(|l| l.from != "script" && says(l) != quote_of(l)) { return n }
    let all = sources(d); type Seen = std::collections::BTreeMap<String, usize>;
    let tell = |t: &mut String, seen: &mut Seen| {
        if !t.contains(['“', '「', '『', '"']) { return } for q in &d.mute { *t = hush(d, t, q) } let mut o = String::new(); let mut at = 0;
        for c in QUOTED.captures_iter(t) { let g = c.get(1).unwrap(); let q = g.as_str().trim(); let k = seen.entry(q.into()).or_insert(0); *k += 1; let own: Vec<&Line> = d.lines.iter().filter(|l| l.from != "script" && l.quote.trim() == q).collect(); if own.is_empty() { continue }
            // 同一句话写了几处的，一处一处对；拆成两句的，合起来算一处
            let mut own = own; own.sort_by_key(|l| l.start_ms); let n = all.matches(q).count().max(1); let mut w: Vec<String> = own.iter().map(|l| says(l).to_string()).collect(); if w.len() > n { let r = w.split_off(n - 1).concat(); w.push(r) } let now = w.get(*k - 1).or(w.last()).cloned().unwrap_or_default(); if now == q { continue } o += &t[at..g.start()]; o += &now; at = g.end() }
        o += &t[at..]; *t = o
    };
    let mut seen = Seen::new(); let talk = d.video_type == "talk"; if let Some(m) = n.form.get_mut(&d.video_type) { for (k, t) in m.iter_mut() { if !(talk && k == "script") { tell(t, &mut seen) } } }
    seen.clear(); for t in [&mut n.story.goal, &mut n.story.obstacle, &mut n.story.low, &mut n.story.turn, &mut n.story.moment, &mut n.story.ending] { tell(t, &mut seen) }
    seen.clear(); for e in &mut n.events { tell(&mut e.text, &mut seen) } seen.clear(); for s in &mut n.scenes { let kept = s.planned == told(s); tell(&mut s.event, &mut seen); if kept { s.planned = told(s) } } n
}
/// 台词改了、删了，镜头和分场表里写着的那一句跟着变，口播稿也跟着变；故事原文不动。hand：人在页面上存的，直接改了一镜里写着的话，台词也跟着变
pub fn echo(old: &Doc, d: &mut Doc, hand: bool) {
    if hand && old.lines == d.lines && old.shots != d.shots && old.shots.len() == d.shots.len() && old.shots.iter().zip(&d.shots).all(|(a, b)| a.id == b.id) {
        let on: Vec<usize> = (0..d.shots.len()).filter(|&i| old.shots[i].action != d.shots[i].action || old.shots[i].prompt != d.shots[i].prompt).collect();
        if let [i] = on[..] { let said = |s: &Shot| [&s.action, &s.prompt].iter().flat_map(|t| QUOTED.captures_iter(t)).map(|c| c[1].trim().to_string()).filter(|x| !bare(x).is_empty()).collect::<Vec<_>>(); let (mut a, mut b) = (said(&old.shots[i]), said(&d.shots[i])); a.retain(|x| match b.iter().position(|y| y == x) { Some(k) => { b.remove(k); false } None => true });
            if a.len() == b.len() { let s = &d.shots[i]; let (from, to) = (s.start_ms, s.end_ms); for (x, y) in a.iter().zip(&b) { let own: Vec<usize> = (0..d.lines.len()).filter(|&k| says(&d.lines[k]) == x).collect(); if let Some(&k) = own.iter().find(|&&k| from <= d.lines[k].start_ms && d.lines[k].start_ms < to).or(own.first().filter(|_| own.len() == 1)) { d.lines[k].text.clone_from(y) } } } }
    }
    if old.lines != d.lines { if d.video_type == "talk" && old.video_type == "talk" { resay(old, d) } follow_lines(old, d) }
    // 故事里又写上了的、又加回台词表的，不再压着
    if !d.mute.is_empty() { let all = sources(d); let was = if old.form == d.form && old.story == d.story { None } else { Some(sources(old)) }; let new: Vec<String> = d.lines.iter().filter(|l| !old.lines.iter().any(|o| o.id == l.id)).flat_map(|l| [bare(&l.text), bare(&l.quote)]).collect(); let same = old.mute == d.mute; d.mute.retain(|m| all.contains(m.as_str()) && !new.contains(&bare(m)) && (!same || was.as_ref().is_none_or(|w| w.contains(m.as_str())))) }
}
fn follow_lines(old: &Doc, d: &mut Doc) {
    let key = |l: &Line| if l.quote.trim().is_empty() { format!("\u{1}{}", l.id) } else { l.quote.trim().to_string() }; let mut done = std::collections::BTreeSet::new(); let mut gone: Vec<String> = vec![]; let mut todo: Vec<(String, Option<String>, Option<i64>, String)> = vec![];
    for o in old.lines.iter().filter(|l| l.from != "script" && !says(l).is_empty()) {
        let k = key(o); if !done.insert(k.clone()) { continue } let mut was: Vec<&Line> = old.lines.iter().filter(|l| key(l) == k).collect(); was.sort_by_key(|l| l.start_ms);
        let mut now: Vec<&Line> = d.lines.iter().filter(|l| key(l) == k || was.iter().any(|w| w.id == l.id)).collect(); now.sort_by_key(|l| l.start_ms); let (a, z) = (told_now(&was), told_now(&now)); if a == z { continue } let q = o.quote.trim().to_string();
        if now.is_empty() { gone.push(quote_of(o).into()) }
        // 同一句话在两处说的，只动自己在的那一镜；拆成两句的，合起来是一处
        if was.len() > 1 && !d.shots.iter().any(|s| s.action.contains(&a) || s.prompt.contains(&a)) { for w in &was { let n = now.iter().find(|l| l.id == w.id).map(|l| says(l).to_string()); if n.as_deref() != Some(says(w)) { todo.push((says(w).into(), n, Some(w.start_ms), q.clone())) } } }
        else { let twin = d.lines.iter().chain(&old.lines).any(|l| !was.iter().any(|w| w.id == l.id) && says(l) == a); todo.push((a, (!z.is_empty()).then_some(z), twin.then_some(o.start_ms), q)) }
    }
    for (from, to, at, q) in todo {
        let here = |a: i64, z: i64| at.is_none_or(|t| a <= t && t < z); let mut hit = false;
        for from in [&from, &q] { if hit || from.is_empty() { continue } let swap = |t: &str| match &to { Some(w) => reword(t, from, w), None => hush(old, t, from) };
            for s in d.shots.iter_mut().filter(|s| here(s.start_ms, s.end_ms)) { let was = s.action.clone(); s.action = swap(&s.action); s.prompt = swap(&s.prompt); if s.action != was { hit = true; s.title = if s.title == short(&was, 8) { short(&s.action, 8) } else { swap(&s.title) } } }
            for s in d.scenes.iter_mut().filter(|s| here(s.start_ms, s.end_ms)) { let kept = s.planned == told(s); let was = s.event.clone(); s.event = swap(&s.event); if s.event != was { hit = true } if kept { s.planned = told(s) } } }
    }
    for q in gone { hold(d, &q) }
}
/// 口播：台词改了、删了、拆了、挪了先后，稿子跟着变，空行留着。原来就和稿子对不上的不动，检查里会问以哪边为准
fn resay(old: &Doc, d: &mut Doc) {
    let list = |d: &Doc| script_rows(d).iter().map(|l| (l.id.clone(), l.text.trim().to_string())).collect::<Vec<_>>(); let (was, now) = (list(old), list(d)); let raw = answer(d, "script"); if was == now || was.is_empty() || raw != answer(old, "script") || tight(&was.iter().map(|x| x.1.as_str()).collect::<String>()) != tight(&raw) { return }
    let mut gap: std::collections::BTreeMap<&str, String> = Default::default(); let mut it = raw.chars().peekable(); for (id, t) in &was { let mut n = tight(t).chars().count(); while n > 0 { let Some(c) = it.next() else { break }; if !c.is_whitespace() { n -= 1 } } let mut g = String::new(); while let Some(c) = it.next_if(|c| c.is_whitespace()) { g.push(c) } gap.insert(id, g); }
    let mut o = String::new(); for (id, t) in now.iter().filter(|x| !x.1.is_empty()) { if !o.is_empty() && !o.ends_with(['。', '！', '？', '!', '?', '；', ';', '\n', '”']) { o.push('\n') } o += t; if let Some(g) = gap.get(id.as_str()) { o += g } }
    d.form.entry("talk".into()).or_default().insert("script".into(), o.trim().into());
    for l in d.lines.iter_mut().filter(|l| l.from == "script" && !l.text.trim().is_empty()) { if let Some((_, w)) = was.iter().find(|x| x.0 == l.id).filter(|x| x.1 != l.text.trim()) { l.quote = l.text.trim().into(); let (a, z) = (short(w, 8), short(l.text.trim(), 8)); for s in d.shots.iter_mut().filter(|s| !a.is_empty() && s.title == a) { s.title.clone_from(&z) } } }
}
/// 贴进来的、故事里说到的台词，刚记下时都写着 0 到 2 秒。排好分镜以后放到喊它的那一镜：先照动作清单里的原句对，再看哪一镜的画面里写着这句，都对不上就按它在原文里的先后放。挪过的不动
pub fn seat(d: &mut Doc) {
    if d.shots.is_empty() { return } let times = schedule(&d.events, d.duration_ms).0; let mut put: Vec<Put> = vec![];
    for (k, l) in d.lines.iter().enumerate().filter(|(_, l)| loose(l)) {
        let need = (speech::estimate(d, l).ms.max(1000) + 99) / 100 * 100; let q = quote_of(l);
        if l.from == "story" { // 哪一镜写着这句就放哪一镜；都没写的，按它在故事里的先后
            let all: String = d.form.get(&d.video_type).into_iter().flat_map(|m| m.values().cloned()).collect::<Vec<_>>().join("。"); let at = all.find(q).map(|p| p as f64 / all.len() as f64).unwrap_or(0.5);
            let (a, z, p) = shot_with(d, l).map(|(i, p)| (d.shots[i].start_ms, d.shots[i].end_ms, p)).unwrap_or((0, d.duration_ms, at)); put.push((k, a + ((z - a - need).max(0) as f64 * p) as i64 / 100 * 100, need, (a, z))); continue }
        // 又贴过一段以后，前一段的条目已经换掉了：照样看哪一镜写着这句，不把它丢在开头
        let it = l.from.strip_prefix("paste:").and_then(|id| d.parse.iter().find(|x| x.id == id)).filter(|x| !x.quote.is_empty());
        // 在哪一段时间里、说到这段话的几成处
        let within = |it: &ParseItem, t: &str, a: i64, z: i64| t.find(&it.quote).filter(|_| z > a).map(|p| (a, z, p as f64 / t.len() as f64));
        let by_order = |it: &ParseItem| { let all = d.raw.iter().find(|r| r.id == it.raw_id)?.text.chars().count().max(1); let t = (it.start as i64 * d.duration_ms / all as i64).clamp(0, d.duration_ms - 1); d.shots.iter().find(|s| s.start_ms <= t && t < s.end_ms).map(|s| (s.start_ms, s.end_ms, (t - s.start_ms) as f64 / (s.end_ms - s.start_ms) as f64)) };
        let Some((a, z, p)) = it.and_then(|it| d.events.iter().zip(&times).find_map(|(e, t)| within(it, &e.quote, t.0, t.1))).or_else(|| shot_with(d, l).map(|(i, p)| (d.shots[i].start_ms, d.shots[i].end_ms, p))).or_else(|| it.and_then(by_order)) else { continue };
        put.push((k, a + ((z - a - need).max(0) as f64 * p) as i64 / 100 * 100, need, (a, z)));
    }
    settle_in(d, put)
}
/// 哪一镜的画面里写着这句，写在几成处。先找现在的话，再找原话
fn shot_with(d: &Doc, l: &Line) -> Option<(usize, f64)> { let q = quote_of(l); wrote(d, says(l)).or_else(|| wrote(d, q)).or_else(|| wrote(d, &told_now(&kept_as(&d.lines, q)))) }
fn wrote(d: &Doc, q: &str) -> Option<(usize, f64)> { if q.is_empty() { return None } d.shots.iter().enumerate().find_map(|(i, s)| [&s.action, &s.prompt].iter().find_map(|t| t.find(q).map(|p| (i, p as f64 / t.len() as f64)))) }
/// (第几句, 想从哪开口, 要多久, 该在哪一段时间里说)
type Put = (usize, i64, i64, (i64, i64));
/// 一句接一句，不和已经放好的撞上；这一段剩下的不够，就往前挤一挤
fn settle_in(d: &mut Doc, mut put: Vec<Put>) {
    put.sort_by_key(|x| x.1); let moving: std::collections::BTreeSet<usize> = put.iter().map(|x| x.0).collect(); let mut busy: Vec<(i64, i64)> = d.lines.iter().enumerate().filter(|(k, l)| !moving.contains(k) && !loose(l) && !l.text.trim().is_empty()).map(|(_, l)| (l.start_ms, l.end_ms)).collect();
    // 同一镜里要说好几句的：后面几句的时间先留出来
    let mut i = 0; while i < put.len() { let mut j = i; while j < put.len() && put[j].3 == put[i].3 { j += 1 } let mut end = put[i].3.1; for x in put[i..j].iter_mut().rev() { if x.1 + x.2 > end { x.1 = end - x.2 } end = x.1 } i = j }
    for (k, a, need, (begin, z)) in put { let mut a = a.max(begin); let was = a; for _ in 0..busy.len() + 1 { let Some(b) = busy.iter().find(|b| b.0 < a + need && a < b.1) else { break }; a = b.1 } if a + need > z && was + need <= z && busy.iter().any(|b| b.0 >= z) { a = was } busy.push((a, a + need)); d.lines[k].start_ms = a.min(d.duration_ms - 100).max(0); d.lines[k].end_ms = (a + need).min(d.duration_ms).max(d.lines[k].start_ms + 100) }
}
/// 重排以后，音效跟着它原来那一镜的内容走：那一镜换了编号，音效记的编号跟着换
pub fn refx(old: &Doc, d: &mut Doc) {
    for k in 0..d.audio.fx.len() { let Some(o) = old.shot(&d.audio.fx[k].shot_id) else { continue }; if o.action.trim().is_empty() || d.shots.iter().any(|s| s.id == o.id && s.action == o.action) { continue }
        // 文字一样的那一镜；没有就找最像的（被拆开了、改了几个字）；都不像的留在原处，由检查项去说
        let best = d.shots.iter().find(|s| s.action == o.action).or_else(|| d.shots.iter().map(|s| (alike(&s.action, &o.action), s)).filter(|x| x.0 >= 0.5).reduce(|a, b| if b.0 > a.0 { b } else { a }).map(|x| x.1)); if let Some(n) = best { d.audio.fx[k].shot_id = n.id.clone() } } // 拆成两镜的，音效留在前半那一镜
}
/// 重排以后，台词跟着写着它的那一镜走。原来就挪到别处的不动；片长也改了的，按原来说到全片几成的地方放
pub fn reseat(old: &Doc, d: &mut Doc) {
    seat(d); if d.shots.is_empty() || old.shots.is_empty() { return } let mut put = vec![]; let (was, now) = (old.duration_ms.max(1), d.duration_ms);
    for (k, l) in d.lines.iter().enumerate() {
        if l.from == "script" || l.text.trim().is_empty() || !old.lines.iter().any(|o| o.id == l.id && (o.start_ms, o.end_ms) == (l.start_ms, l.end_ms)) { continue } let need = l.end_ms - l.start_ms;
        // 旧分镜里没有哪一镜写着这句（排好以后才贴进来的），新分镜里有了：也跟过去
        let home = match shot_with(old, l) { Some((a, _)) => { let o = &old.shots[a]; (o.start_ms <= l.start_ms && l.start_ms < o.end_ms).then(|| shot_with(d, l)).flatten() } None => shot_with(d, l) };
        if let Some((b, p)) = home { let n = &d.shots[b]; if n.start_ms <= l.start_ms && l.end_ms <= n.end_ms { continue } put.push((k, n.start_ms + ((n.end_ms - n.start_ms - need).max(0) as f64 * p) as i64 / 100 * 100, need, (n.start_ms, n.end_ms))) }
        else if was != now { let t = ((l.start_ms as i128 * now as i128 / was as i128) as i64 / 100 * 100).clamp(0, now - 1); if let Some(s) = d.shots.iter().find(|s| s.start_ms <= t && t < s.end_ms) { put.push((k, t, need, (s.start_ms, s.end_ms))) } }
    }
    if !put.is_empty() { settle_in(d, put) }
}

/// 台词还有几处不对：说不完、不在片长里、两句撞上、说到下一镜、人不在画面里
fn faults(d: &Doc, lines: &[Line], shots: &[Shot], total: i64) -> usize {
    let mut ls: Vec<&Line> = lines.iter().filter(|l| !l.text.trim().is_empty() && !(shots.is_empty() && loose(l))).collect(); ls.sort_by_key(|l| l.start_ms); let marked = shots.iter().any(|x| !x.actors.is_empty());
    ls.iter().map(|l| { let at = shots.iter().position(|s| s.start_ms <= l.start_ms && l.start_ms < s.end_ms); (speech::estimate(d, l).over_ms > 0) as usize + (l.start_ms < 0 || l.end_ms > total || l.end_ms <= l.start_ms) as usize + at.map_or(0, |n| (l.end_ms > shots[n].end_ms + 300 && l.from != "script" && !l.off && l.actor_id != "narrator" && n + 1 < shots.len()) as usize + (!l.off && marked && d.actor(&l.actor_id).is_some() && !shots[n].actors.contains(&l.actor_id)) as usize) }).sum::<usize>() + ls.windows(2).filter(|w| w[1].start_ms < w[0].end_ms && !w[1].over).count()
}
/// 一镜里的几句从头排开，一句接一句，中间留一点停顿。from：最早从哪里开口
fn packed(d: &Doc, lines: &[Line], s: &Shot, from: i64) -> Option<Vec<Line>> {
    let mut own: Vec<usize> = (0..lines.len()).filter(|&k| s.start_ms <= lines[k].start_ms && lines[k].start_ms < s.end_ms && !lines[k].text.trim().is_empty()).collect(); own.sort_by_key(|&k| lines[k].start_ms); let need: Vec<i64> = own.iter().map(|&k| (speech::estimate(d, &lines[k]).ms.max(600) + 99) / 100 * 100).collect(); let from = from.max(s.start_ms);
    let spare = s.end_ms - from - need.iter().sum::<i64>(); if spare < 0 || own.is_empty() { return None } let gap = (spare / own.len() as i64 / 100 * 100).min(600); let mut t = from; let mut v = lines.to_vec(); for (&k, n) in own.iter().zip(&need) { v[k].start_ms = t; v[k].end_ms = t + n; t += n + gap } Some(v)
}
/// 这一镜加长几秒，从最宽裕的一镜（先挑空镜）让出来，片长不变
fn lend(d: &Doc, n: usize, ms: i64) -> Option<(Doc, usize)> {
    let ms = (ms + 999) / 1000 * 1000; let len = |s: &Shot| s.end_ms - s.start_ms; let give = |i: &usize| { let s = &d.shots[*i]; let busy: i64 = d.lines.iter().filter(|l| spoken(l, s)).map(|l| speech::estimate(d, l).ms.max(l.end_ms - l.start_ms)).sum(); len(s) - ms >= (if s.filler { 2000 } else { need(d, &s.action).0.max(3000) }).max(busy) }; let from = (0..d.shots.len()).filter(|i| *i != n && !d.shots[*i].locked).filter(give).max_by_key(|i| (d.shots[*i].filler, len(&d.shots[*i])))?; if d.shots[n].locked { return None }
    let mut z = d.clone(); let mut t = 0; let lens: Vec<i64> = d.shots.iter().enumerate().map(|(i, s)| len(s) + if i == n { ms } else if i == from { -ms } else { 0 }).collect(); for (s, l) in z.shots.iter_mut().zip(lens) { s.start_ms = t; t += l; s.end_ms = t } let p = along(d, &z.shots); z.scenes = serde_json::from_value(p["scenes"].clone()).ok()?; z.lines = serde_json::from_value(p["lines"].clone()).ok()?; if let Some(l) = packed(&z, &z.lines, &z.shots[n], z.shots[n].start_ms) { z.lines = l } Some((z, from))
}

fn line_issues(d: &Doc, v: &mut Vec<Issue>) {
    let mut ls: Vec<&Line> = d.lines.iter().filter(|l| !l.text.trim().is_empty() && !(d.shots.is_empty() && loose(l))).collect(); ls.sort_by_key(|l| l.start_ms); // 还没排镜头，刚记下的台词没有时间可查
    let was = faults(d, &d.lines, &d.shots, d.duration_ms); let mut budget = 24; // 一次最多替这么多条算办法，前面的处理完再算后面的
    // 同一种毛病一次只列几条，末一条写明后面还有多少：每条办法都带着整张台词表或镜头表，几百句的片子全列出来，回答有几十兆
    const CAP: usize = 6; let (mut cnt, mut tail) = ([0usize; 5], [None::<usize>; 5]); let mut room = |k: usize, at: usize| { cnt[k] += 1; if cnt[k] == CAP { tail[k] = Some(at) } cnt[k] <= CAP };
    let offer = |i: &mut Issue, l: Vec<(String, String, String, Doc)>| { for (label, hint, preview, z) in l { if i.options.len() >= 4 || i.options.iter().any(|o| o.label == label) { continue } let p = patch_of(d, &z); if p.as_object().is_some_and(|m| !m.is_empty()) && faults(&z, &z.lines, &z.shots, z.duration_ms) < was && !i.options.iter().any(|o| o.patch == p) { i.options.push(Opt { label, hint, preview, patch: p }) } } };
    let home = |l: &Line| d.shots.iter().position(|s| s.start_ms <= l.start_ms && l.start_ms < s.end_ms); let with = |lines: Vec<Line>| Doc { lines, ..d.clone() }; let one = |l: &Line, f: &dyn Fn(&mut Line)| { let mut n = d.lines.clone(); f(n.iter_mut().find(|x| x.id == l.id).unwrap()); with(n) };
    // 都用得上的两招：这一镜的几句重新排开、这一镜加长
    let common = |l: &Line| -> Vec<(String, String, String, Doc)> { let mut o = vec![]; let Some(n) = home(l) else { return o }; let s = &d.shots[n]; if l.from == "script" { return o } if let Some(x) = packed(d, &d.lines, s, s.start_ms) { o.push(("这一镜的话重新排开".into(), "一句接一句，不重叠".into(), format!("都在第 {} 镜里说完", n + 1), with(x))) }
        let sum: i64 = d.lines.iter().filter(|x| spoken(x, s)).map(|x| speech::estimate(d, x).ms.max(600) + 100).sum(); let lack = sum - (s.end_ms - s.start_ms); if lack > 0 && let Some((z, from)) = lend(d, n, lack) { let x = (z.shots[n].end_ms - z.shots[n].start_ms) - (s.end_ms - s.start_ms); o.push((format!("第 {} 镜加长 {} 秒", n + 1, sec(x)), format!("从第 {} 镜“{}”让出来", from + 1, d.shots[from].title), "片长不变，话说得完".into(), z)) } o };
    for l in &ls {
        let e = speech::estimate(d, l); let who = d.name_of(&l.actor_id);
        if e.over_ms > 0 && room(0, v.len()) {
            let mut i = issue(format!("line-{}", l.id), "warn", "line", "lines", format!("{who}这句来不及说完，超出 {:.1} 秒", e.over_ms as f64 / 1000.0), format!("{} {}，{}约 {:.1} 秒，对白窗口 {} 秒。原句不会自动删改。", e.units, e.unit, if e.measured { "试听实测" } else { "估算" }, e.ms as f64 / 1000.0, sec(e.window_ms))); i.item = l.id.clone();
            if budget > 0 { budget -= 1;
                let own = l.original_voice && l.audio_ms > 0; let mut o: Vec<(String, String, String, Doc)> = vec![("延长对白窗口".into(), format!("到 {} 秒", sec(l.start_ms + e.ms)), "原句不变，窗口延长到说完为止".into(), one(l, &|x| x.end_ms = l.start_ms + e.ms))]; // 自己录的原声，改字、断句都短不了
                let front = ls.iter().filter(|x| x.id != l.id && x.start_ms < l.start_ms).map(|x| x.end_ms).max().unwrap_or(0).max(home(l).map_or(0, |n| d.shots[n].start_ms)); let at = (l.end_ms - e.ms).max(front); if at < l.start_ms { o.push(("早一点开口".into(), format!("从第 {} 秒说起", sec(at)), "原句不变，提前说，说完为止".into(), one(l, &|x| { x.start_ms = at; x.end_ms = at + e.ms }))) } o.extend(common(l));
                if !l.locked && !own { for s in speech::shorten(&l.text, e.fits_units, &e.lang).into_iter().take(2) { o.push((format!("改成“{s}”"), "精简建议".into(), s.clone(), one(l, &|x| x.text = s.clone()))) } }
                // 后半句放到下一镜的开头，那一镜里原来的话往后让；让不开就不提这一条
                if let Some((a, b)) = speech::halve(&l.text, e.fits_units, &e.lang).filter(|_| !own) && let Some(next) = d.shots.iter().find(|s| s.start_ms >= l.end_ms) {
                    let mut n = d.lines.clone(); let x = n.iter_mut().find(|x| x.id == l.id).unwrap(); if x.from != "script" { x.quote = quote_of(l).into() } x.text = if l.locked { a } else { let t = a.trim_end_matches(['，', ',', '；', ';']); if t.len() < a.len() { format!("{t}。") } else { a } };
                    let mut y = Line { id: format!("D{}", crate::app::token(3)), text: b.clone(), start_ms: next.start_ms, audio: String::new(), audio_ms: 0, audio_for: String::new(), ..x.clone() }; let mut at = next.start_ms + speech::estimate(d, &y).ms; y.end_ms = at.min(next.end_ms); // 两台设备各拆一句，编号不能一样
                    let mut rest: Vec<&mut Line> = n.iter_mut().filter(|o| next.start_ms <= o.start_ms && o.start_ms < next.end_ms).collect(); rest.sort_by_key(|o| o.start_ms); let alone = rest.is_empty();
                    for o in rest { let w = o.end_ms - o.start_ms; if o.start_ms < at { o.start_ms = at; o.end_ms = at + w } at = o.end_ms }
                    if alone || at <= next.end_ms { n.push(y); o.push(("后半句放到下一镜".into(), next.title.clone(), format!("下一镜说“{b}”"), with(n))) }
                }
                offer(&mut i, o)
            }
            v.push(i);
        }
        if (l.start_ms < 0 || l.end_ms > d.duration_ms || l.end_ms <= l.start_ms) && room(1, v.len()) { let mut i = issue(format!("line-range-{}", l.id), "block", "line", "lines", format!("{who}这句的起止时间不在片长内"), format!("现在是 {} 至 {} 秒。", sec(l.start_ms), sec(l.end_ms))); i.item = l.id.clone(); let w = e.ms.max(1000).min(d.duration_ms); let a = l.start_ms.clamp(0, d.duration_ms - w); offer(&mut i, vec![("挪回片长以内".into(), format!("从第 {} 秒说起", sec(a)), "原句不变".into(), one(l, &|x| { x.start_ms = a; x.end_ms = a + w }))]); v.push(i) }
    }
    for l in &ls {
        let Some(n) = home(l) else { continue }; let s = &d.shots[n]; let who = d.name_of(&l.actor_id);
        if l.end_ms > s.end_ms + 300 && l.from != "script" && !l.off && l.actor_id != "narrator" && n + 1 < d.shots.len() && room(2, v.len()) {
            let mut i = issue(format!("line-cross-{}", l.id), "info", "line", "lines", format!("{who}这句从第 {} 镜说到了第 {} 镜", n + 1, n + 2), "切到下一镜时话还没说完。有意让声音压着画面走就不用改。"); i.shot_id = s.id.clone(); i.item = l.id.clone();
            if budget > 0 { budget -= 1; let w = l.end_ms - l.start_ms; let mut o = vec![]; if s.end_ms - w >= s.start_ms { o.push(("提前开口".into(), "在这一镜里说完".into(), format!("从第 {} 秒说起", sec(s.end_ms - w)), one(l, &|x| { x.start_ms = s.end_ms - w; x.end_ms = s.end_ms }))) } o.extend(common(l));
                // 从下一镜说起：那一镜里原来的话往后让
                let next = &d.shots[n + 1]; let z = one(l, &|x| { x.start_ms = next.start_ms; x.end_ms = (next.start_ms + w).min(d.duration_ms) }); let shifted = packed(d, &z.lines, next, next.start_ms).map(with).unwrap_or(z); o.push(("从下一镜开始说".into(), next.title.clone(), format!("从第 {} 秒说起，那一镜的话往后让", sec(next.start_ms)), shifted)); offer(&mut i, o) }
            v.push(i)
        }
        if !l.off && d.actor(&l.actor_id).is_some() && !s.actors.contains(&l.actor_id) && d.shots.iter().any(|x| !x.actors.is_empty()) && room(3, v.len()) {
            let mut i = issue(format!("line-off-{}", l.id), "warn", "line", "lines", format!("{who}在第 {} 镜说话，但人不在画面里", n + 1), "这一镜的出镜人物里没有这个人。"); i.shot_id = s.id.clone(); i.item = l.id.clone(); let mut sh = d.shots.clone(); sh[n].actors.push(l.actor_id.clone());
            i.options.push(Opt { label: format!("让{who}进画面"), hint: format!("第 {} 镜加上这个人", n + 1), preview: format!("出镜：{}", sh[n].actors.iter().map(|a| d.name_of(a)).collect::<Vec<_>>().join("、")), patch: json!({"shots": sh}) });
            i.options.push(Opt { label: "就是画外音".into(), hint: "只听见声音".into(), preview: "这一句标成画外音".into(), patch: patch_of(d, &one(l, &|x| x.off = true)) }); v.push(i)
        }
    }
    if d.video_type == "talk" { let need = (script_ms(d) + 999) / 1000 * 1000; let resize = |to: i64| { let n = resized(d, to); Opt { label: format!("片长改成 {} 秒", to / 1000), hint: "稿子一字不动".into(), preview: format!("{} 句，{} 镜", n.lines.iter().filter(|l| l.from == "script").count(), n.shots.len()), patch: patch_of(d, &n) } };
        // 稿子和台词各改各的，对不上了：问以哪边为准
        if let Some(l) = script_lines(d).filter(|_| d.lines.iter().any(|l| l.from == "script")) { let old: Vec<&str> = script_rows(d).iter().map(|l| l.text.trim()).collect(); let sents = script_sents(d); if tight(&old.concat()) != tight(&sents.concat()) { let mut i = issue("script-differs".into(), "warn", "script", "lines", format!("主线里的稿子是 {} 句，台词页是 {} 句，内容不一样", sents.len(), old.len()), "配音、字幕和发给模型的都以台词页为准。选一边，另一边跟着改。");
            let mut z = d.clone(); z.form.entry("talk".into()).or_default().insert("script".into(), old.concat()); i.options.push(Opt { label: "以台词页为准".into(), hint: "稿子跟着改".into(), preview: old.concat().chars().take(40).collect(), patch: patch_of(d, &z) }); i.options.push(Opt { label: "以稿子为准".into(), hint: "没变的句子，录音和配音都留着".into(), preview: sents.concat().chars().take(40).collect(), patch: json!({"lines": l}) }); i.ask = true; v.push(i) } }
        // 稿子短、片子长：后面没有声音，拍出来也白花钱
        if need > 0 && d.duration_ms > need * 3 / 2 + 4000 { let mut i = issue("script".into(), "warn", "script", "lines", format!("这篇稿子念完大约 {} 秒，片长有 {} 秒", need / 1000, sec(d.duration_ms)), "念完以后就没有声音了。可以缩短影片，或者把稿子写长一点。"); i.options.push(resize(need + 1000)); v.push(i) }
        if need > d.duration_ms + 1000 { let mut i = issue("script".into(), "warn", "script", "lines", format!("这篇稿子念完大约要 {} 秒，片长只有 {} 秒", need / 1000, sec(d.duration_ms)), "原稿不会自动删减。可以加长影片，或自己精简几句。"); i.options.push(resize(need)); v.push(i) } }
    for w in ls.windows(2) { if w[1].start_ms < w[0].end_ms && !w[1].over && room(4, v.len()) {
        let (a, b) = (w[0], w[1]); let mut i = issue(format!("line-overlap-{}", b.id), "warn", "line", "lines", format!("{}和{}的两句重叠了", d.name_of(&a.actor_id), d.name_of(&b.actor_id)), format!("“{}”还没说完，下一句已经开口，字幕也会叠在一起。", a.text.chars().take(12).collect::<String>())); i.item = b.id.clone();
        if budget > 0 { budget -= 1; let by = a.end_ms - b.start_ms; let mut z = d.lines.clone(); let mut t = a.end_ms; for x in ls.iter().skip_while(|x| x.id != b.id) { if x.start_ms >= t { break } let y = z.iter_mut().find(|y| y.id == x.id).unwrap(); let w = y.end_ms - y.start_ms; y.start_ms = t; y.end_ms = t + w; t += w } let mut o = vec![("后一句往后让".to_string(), format!("晚 {:.1} 秒开口", by as f64 / 1000.0), format!("从第 {} 秒说起", sec(a.end_ms)), with(z))]; let w = a.end_ms - a.start_ms; if b.start_ms - w >= 0 { o.push(("前一句提前".into(), format!("早 {:.1} 秒开口", by as f64 / 1000.0), format!("从第 {} 秒说起", sec(b.start_ms - w)), one(a, &|x| { x.start_ms = b.start_ms - w; x.end_ms = b.start_ms }))) } o.extend(common(b)); offer(&mut i, o) }
        i.options.push(Opt { label: "就是有意打断".into(), hint: "时间不动".into(), preview: "这两句不再提醒".into(), patch: patch_of(d, &one(b, &|x| x.over = true)) }); v.push(i) } }
    for k in 0..5 { if cnt[k] > CAP && let Some(at) = tail[k] { v[at].detail.push_str(&format!("后面还有 {} 句也这样，处理完再列。", cnt[k] - CAP)) } }
    // 旁白写好了，开关却是关的：配音、字幕、成片里都没有
    let told = ls.iter().filter(|l| l.actor_id == "narrator").count(); if told > 0 && d.language.narrator == "off" { let mut i = issue("narrator-off".into(), "warn", "line", "lines", format!("有 {told} 句旁白，现在不会进成片"), "“加旁白”没有打开，这几句没有配音，也没有字幕。"); let mut z = d.clone(); z.language.narrator = "on".into(); i.options.push(Opt { label: "打开旁白".into(), hint: "配音和字幕都会带上".into(), preview: format!("{told} 句旁白进成片"), patch: patch_of(d, &z) }); v.push(i) }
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
    for l in &mut c.lines { l.heard = false; l.audio.clear(); l.audio_ms = 0; l.audio_for.clear(); l.voice.clear() }
    c.film = Default::default(); c.sheets.clear(); c.prev.clear(); c.language.voice.clear(); for s in &mut c.scenes { s.edited = false; s.planned.clear() }
    for s in &mut c.shots { s.still_prev.clear(); s.still_ok = false; s.edited = false; s.filler = false } c.fit_ms = 0; for l in &mut c.lines { l.over = false }
    let mut h = Sha256::new(); h.update(serde_json::to_vec(&c).unwrap()); h.update(&d.prompts.edited);
    h.finalize().iter().take(12).map(|b| format!("{b:02x}")).collect()
}
/// 写分镜时看的内容是不是一样。画面（分镜图、场景图、定妆图）换没换不算
pub fn same_story(a: &Doc, b: &Doc) -> bool {
    let bare = |d: &Doc| { let mut d = d.clone(); for s in &mut d.shots { s.still.clear() } for s in &mut d.scenes { s.place.asset.clear() } for l in d.actors.iter_mut().flat_map(|x| &mut x.looks) { l.asset.clear() } content(&d) }; bare(a) == bare(b)
}
/// 写分镜的这会儿画好、挂上去的图，别跟着旧镜头一起丢了：和 keep_own 一样按编号沿用
pub fn rehang(old: &Doc, cur: &Doc, scenes: &mut [Scene], shots: &mut [Shot]) {
    for s in shots { let was = old.shot(&s.id).map_or("", |x| &x.still); if let Some(n) = cur.shot(&s.id).filter(|n| !n.still.is_empty() && n.still != was && s.still == was) { s.still = n.still.clone(); s.still_prev = n.still_prev.clone(); s.still_ok = n.still_ok && n.action == s.action } }
    for s in scenes { let was = old.scene(&s.id).map_or("", |x| &x.place.asset); if let Some(n) = cur.scene(&s.id).filter(|n| !n.place.asset.is_empty() && n.place.asset != was && s.place.asset == was) { s.place.asset = n.place.asset.clone() } }
}
/// 不含文字稿本身的内容指纹：判断分镜在改写文字稿、确认要求之后有没有变
pub fn content(d: &Doc) -> String { if d.prompts.edited.is_empty() { fingerprint(d) } else { fingerprint(&Doc { prompts: Prompts::default(), ..d.clone() }) } }
/// 全文改写之后分镜又变过：整片一次生成会发那份旧文字，要说清楚
pub fn old_text(d: &Doc) -> bool { !d.prompts.edited.is_empty() && !d.prompts.hash.is_empty() && d.prompts.hash != content(d) }
/// 点开过“编辑全文”、一个字没改的，不算改写：分镜变了，文字跟着变。以前的版本一点开就存下来了
pub fn own_full(was: &Doc, d: &mut Doc) {
    if d.prompts.edited.is_empty() || d.prompts.edited != was.prompts.edited || content(was) == content(d) { return }
    if prompts(&Doc { prompts: Prompts::default(), ..was.clone() }).1.trim() == was.prompts.edited.trim() { d.prompts = Prompts::default() }
}
pub fn shape(d: &Doc) -> &'static str { match d.aspect.as_str() { "9:16" => "竖屏 9:16", "1:1" => "方形 1:1", _ => "横屏 16:9" } }
fn mixed(d: &Doc) -> String { if d.medium == "mix" { format!("人物用{}，场景用{}，特效用{}。", or(&d.mix.people, "真人"), or(&d.mix.scene, "手绘"), or(&d.mix.fx, "手绘")) } else { String::new() } }
fn head(d: &Doc, ms: i64) -> String {
    let (a, mix) = (shape(d), mixed(d));
    if d.level == "entry" { return [format!("拍一部 {} 秒的{}", sec(ms), or(lexicon::easy_kind(&d.video_type)["name"].as_str().unwrap_or(""), "短片")), look_words(d), a.into(), "可切镜".into()].into_iter().filter(|x| !x.is_empty()).collect::<Vec<_>>().join("，") + "。" }
    let ty = if d.video_type == "custom" { or(&d.custom_type, "短片") } else { lexicon::name_of("types", &d.video_type) };
    let parts = [format!("拍一部 {} 秒的{}", sec(ms), or(&ty, "影片")), lexicon::words_of("mediums", &d.medium), lexicon::words_of("styles", &d.style_id), a.into(), if d.one_take { "一镜到底，全程不出现切点" } else { "可切镜" }.into()];
    format!("{}。{mix}", parts.into_iter().filter(|x| !x.is_empty()).collect::<Vec<_>>().join("，"))
}
fn actor_line(d: &Doc, a: &Actor, scene: &str) -> String {
    let look = d.look_for(a, scene).map(|l| or(&l.desc, &l.name)).unwrap_or_default();
    let props: Vec<String> = d.props.iter().filter(|p| p.owner == a.id).map(|p| p.name.clone()).collect();
    let mut p = vec![];
    for x in [&a.relation, &a.features, &look, &a.ability] { if !x.is_empty() && !p.contains(x) { p.push(x.clone()) } }
    if !a.traits.is_empty() { p.push(a.traits.iter().map(|t| t.name.clone()).collect::<Vec<_>>().join("、")) }
    if !a.weapon.is_empty() { p.push(format!("持{}{}", a.weapon, if a.weapon_follows { "，兵器始终归本人" } else { "" })) }
    if a.role == "主角" || a.role == "群演" { p.insert(0, a.role.clone()) }
    if !a.stance.is_empty() { p.push(format!("立场：{}", a.stance)) }
    for (l, x) in [("想做的事", &a.goal), ("顾虑", &a.worry), ("行为", &a.behavior), ("底线", &a.bottom_line)] { if !x.trim().is_empty() { p.push(format!("{l}：{}", x.trim().trim_end_matches('。'))) } }
    if !a.fx_note.trim().is_empty() { p.push(format!("{}都由{}放出", a.fx_note.trim().trim_end_matches('。'), if a.fx_source.is_empty() || a.fx_source == a.id { "本人".into() } else { d.name_of(&a.fx_source) })) } else if !a.fx_source.is_empty() && a.fx_source != a.id { p.push(format!("用到的特效由{}放出", d.name_of(&a.fx_source))) }
    if a.keep_injury { p.push("受伤的痕迹一直保留到片尾".into()) }
    // 改过名字的：镜头里写的还是原来的叫法，说清楚是同一个人
    let old: Vec<&str> = a.alias.iter().map(|x| x.trim()).filter(|x| !x.is_empty() && !a.name.contains(x) && *x != a.relation.trim() && d.shots.iter().any(|s| s.action.contains(x) || s.prompt.contains(x))).collect(); if !old.is_empty() { p.push(format!("镜头里写的“{}”就是{}", old.join("”“"), d.name_of(&a.id))) }
    if !props.is_empty() && props != [a.weapon.clone()] { p.push(format!("{}始终由{}拿着", props.join("、"), d.name_of(&a.id))) }
    format!("{}：{}", d.name_of(&a.id), if p.is_empty() { "外形待定".into() } else { p.join("；") })
}
/// 创作要求：亲手改过的照改过的
/// 自动整理的那份创作要求的指纹
pub fn brief_key(d: &Doc) -> String { crate::app::hash(&brief(d)).chars().take(24).collect() }
/// 改写过创作要求以后，影片又改过：那份全文是旧的
pub fn old_brief(d: &Doc) -> bool { d.brief.edited && !d.brief.from.is_empty() && d.brief.from != brief_key(d) }
/// 和提示词全文一样：点开过“编辑全文”、一个字没改的，不算改写，影片变了它跟着变
pub fn own_brief(was: &Doc, d: &mut Doc) {
    if !d.brief.edited { return } let reset = |b: &mut Brief| { b.edited = false; b.text.clear(); b.from.clear() }; if d.brief.text.trim().is_empty() { return reset(&mut d.brief) }
    if was.brief.edited && d.brief.text == was.brief.text { let auto = brief(was); if auto.trim() == was.brief.text.trim() && brief(d) != auto { reset(&mut d.brief) } }
}
pub fn asked(d: &Doc) -> String { if d.brief.edited && !d.brief.text.trim().is_empty() { d.brief.text.clone() } else { brief(d) } }
pub fn brief(d: &Doc) -> String {
    let d = &current(d); let mut o = vec![format!("【成片与画风】\n{}", head(d, d.duration_ms))];
    let first = d.scenes.first().map(|s| s.id.clone()).unwrap_or_default();
    if !d.actors.is_empty() { o.push(format!("【角色与道具】\n{}", d.actors.iter().map(|a| { let mut s = actor_line(d, a, &first); if !a.history.trim().is_empty() { s += &format!("；经历：{}", a.history.trim()) } s }).collect::<Vec<_>>().join("\n"))) }
    let st = &d.story; let mut story = vec![];
    for (l, x) in [("想做的事", &st.goal), ("阻碍", &st.obstacle), ("低点", &st.low), ("转折", &st.turn), ("最想拍好的瞬间", &st.moment), ("结尾", &st.ending)] { if !x.is_empty() { story.push(format!("{l}：{x}")) } }
    let t = lexicon::item("types", &d.video_type);
    if let Some(m) = d.form.get(&d.video_type) { for f in t["fields"].as_array().into_iter().flatten() { if let Some(x) = m.get(f["k"].as_str().unwrap_or("")).filter(|x| !x.is_empty() && !(d.video_type == "talk" && f["k"] == "script")) { let s = format!("{}：{x}", f["l"].as_str().unwrap_or("")); if !story.iter().any(|y| y.ends_with(x.as_str())) { story.push(s) } } } if let Some(r) = t["radio"]["k"].as_str().and_then(|k| m.get(k)) { story.push(format!("要求：{r}")) } }
    if let Some(c) = d.checks.get(&d.video_type).filter(|c| !c.is_empty()) { story.push(format!("要做到：{}", c.join("、"))) }
    for f in d.facts.iter().filter(|f| f.status == "confirmed" && !["人物", "地点", "天气", "时间", "结局"].contains(&f.label.as_str())) { story.push(format!("{}：{}", f.label, f.value)) }
    if !story.is_empty() { o.push(format!("【故事与节奏】\n{}", story.join("\n"))) }
    let tab: Vec<String> = if d.scenes.len() > 1 || d.scenes.iter().any(|s| !s.carry.is_empty() || !s.knows.is_empty() || !s.changes.is_empty()) { d.scenes.iter().enumerate().map(|(i, s)| { let mut x = format!("第 {} 场　{}（{} 至 {} 秒）：{}", i + 1, s.title, sec(s.start_ms), sec(s.end_ms), or(&s.event, "未写").trim_end_matches('。')); for k in s.knows.iter().filter(|k| !k.text.trim().is_empty()) { x += &format!("；{}知道：{}", if k.who.is_empty() { "观众".into() } else { d.name_of(&k.who) }, k.text.trim()) } for c in &s.changes { x += &format!("；{}：{}之后，{}", d.name_of(&c.actor_id), or(&c.event, "这一刻"), c.after) } if !s.carry.trim().is_empty() { x += &format!("；下一场接住：{}", s.carry.trim()) } x }).collect() } else { vec![] };
    if !tab.is_empty() { o.push(format!("【分场】\n{}", tab.join("\n"))) }
    let sc: Vec<String> = d.scenes.iter().filter(|s| !s.place.name.is_empty() || !s.env.is_empty()).map(|s| { let w = place_words(d, s); if w == s.title { w } else { format!("{}：{w}", s.title) } }).collect();
    if !sc.is_empty() { o.push(format!("【场景与环境】\n{}", sc.join("\n"))) }
    let spoken = script_lines(d).map(|lines| Doc { lines, ..d.clone() }); let d = spoken.as_ref().unwrap_or(d); // 口播稿还没排成台词时，也按原稿写
    let mut said: Vec<&Line> = d.lines.iter().filter(|l| !l.text.trim().is_empty()).collect(); said.sort_by_key(|l| if loose(l) { 0 } else { l.start_ms });
    if !said.is_empty() { o.push(format!("【台词与声音】\n{}\n保留以上原词，不增删。", said.into_iter().map(|l| format!("{}用{}{}说：“{}”{}", d.name_of(&l.actor_id), lang_name(&d.lang_of(l)), if l.tone.is_empty() || l.tone == "自然" { String::new() } else { format!("、{}地", l.tone) }, l.text, if loose(l) { String::new() } else { format!("（{} 至 {} 秒）", sec(l.start_ms), sec(l.end_ms)) })).collect::<Vec<_>>().join("\n"))) }
    else { o.push("【台词与声音】\n无对白，保留环境声。".into()) }
    o.push(format!("【交给分镜模型】\n按动作列出每镜时码、人物位置、表情、运镜、光线与声音，写出上镜结束和下镜起始的接续关系。{}时长相加必须为 {} 秒。", if d.shots.is_empty() { "各镜".into() } else { format!("{} 镜", d.shots.len()) }, sec(d.duration_ms)));
    o.join("\n\n")
}
pub fn lang_name(l: &str) -> String { let n = lexicon::name_of("dialects", l); if n.is_empty() { lexicon::name_of("langs", l) } else { n } }
/// 画场景图时写的地点和环境
pub fn scene_words(d: &Doc, s: &Scene) -> String { place_words(&Doc { facts: settled_facts(d), ..d.clone() }, s) }
/// 地点和环境。故事里说过时间、天气，而这一场没有另外指定，就沿用
pub fn place_words(d: &Doc, s: &Scene) -> String {
    let name = s.place.name.trim(); let mut p: Vec<String> = [&s.place.name, &s.place.desc, &s.place.note].iter().enumerate().filter(|(i, x)| !x.is_empty() && !(*i == 0 && s.place.desc.trim().starts_with(name))).map(|(_, x)| x.to_string()).collect();
    p.extend(s.env.iter().filter(|e| e.name != s.place.name).map(|e| e.text.clone())); p.dedup();
    for (label, cat) in [("时间", "env.time"), ("天气", "env.weather")] { if let Some(f) = d.facts.iter().find(|f| f.label == label && f.status == "confirmed" && !f.value.is_empty()) && !p.is_empty() && !s.env.iter().any(|e| e.id.starts_with(cat)) && !p.iter().any(|x| x.contains(&f.value)) { p.push(f.value.clone()) } }
    // 每一样后面自己带的句号、逗号先去掉再连，不然连出“。，”
    p.iter().map(|x| x.trim().trim_end_matches(['。', '，', '；', '、', '.', ',', ';'])).filter(|x| !x.is_empty()).collect::<Vec<_>>().join("，")
}
/// 写进镜头提示词的场景：地点和环境；都没有定的，至少把故事里说过的时间、天气写上，不然拍出来不下雪
fn spot_words(d: &Doc, s: &Scene) -> String { let w = place_words(d, s); if !w.is_empty() { return w } ["时间", "天气"].iter().filter_map(|l| d.facts.iter().find(|f| f.label == *l && f.status == "confirmed" && !f.value.trim().is_empty()).map(|f| f.value.trim())).collect::<Vec<_>>().join("，") }
/// 这件事写在这一场的哪一镜：两个字两个字地比，对上一半才算
fn told_in(d: &Doc, what: &str, scene: &str) -> Option<usize> {
    let two = |t: &str| { let c: Vec<char> = t.chars().filter(|c| c.is_alphanumeric()).collect(); c.windows(2).map(|w| (w[0], w[1])).collect::<std::collections::BTreeSet<_>>() }; let want = two(what);
    d.shots.iter().enumerate().filter(|(_, s)| s.scene_id == scene).map(|(i, s)| { let have = two(&format!("{}　{}　{}", s.title, s.action, s.note)); (want.intersection(&have).count(), std::cmp::Reverse(i)) }).max().filter(|(n, _)| *n > 0 && n * 2 >= want.len()).map(|x| x.1.0)
}
/// 到这一镜为止，这个人是什么样（认出恩人之前不会提前改口）。变化落在写到那件事的那一镜：之前还是原来的样子，之后才是变了的样子；哪一镜都对不上，就把前因后果一起写
fn mood(d: &Doc, actor: &str, i: usize) -> String {
    let scene = &d.shots[i].scene_id; let here = d.scenes.iter().position(|s| s.id == *scene).unwrap_or(0); let mut st = String::new(); let mut future = None; let t = |x: &str| x.trim().trim_end_matches('。').to_string();
    for (k, s) in d.scenes.iter().enumerate() { for c in s.changes.iter().filter(|c| c.actor_id == actor) {
        let (a, e, z) = (t(&c.before), t(&c.event), t(&c.after));
        if k > here { if future.is_none() { future = Some(a) } continue } let at = if k < here { std::cmp::Ordering::Greater } else { told_in(d, &e, scene).map_or(std::cmp::Ordering::Equal, |n| i.cmp(&n)) };
        st = match at { std::cmp::Ordering::Less => if a.is_empty() { st } else { a }, std::cmp::Ordering::Greater => z, _ => [a, if e.is_empty() || z.is_empty() { z } else { format!("{e}之后，{z}") }].into_iter().filter(|x| !x.is_empty()).collect::<Vec<_>>().join("；") };
    } }
    if st.is_empty() { future.unwrap_or_default() } else { st }
}
#[derive(Serialize, Clone, Debug)]
pub struct ShotPrompt { pub id: String, pub n: usize, pub title: String, pub start_ms: i64, pub end_ms: i64, pub text: String, pub single: String }

/// “必须拍到”里的每一样该落在哪几镜：写到它的那几镜；哪一镜都没写到的，按先后分给一镜。守住颜色、直视镜头这种每一段都要的，不在那张表里
fn homes(d: &Doc, item: &str) -> Option<Vec<usize>> {
    let asks = &lexicon::EXTRAS["asks"]; let like: Vec<&str> = asks[item].as_array()?.iter().filter_map(|x| x.as_str()).collect(); let l: Vec<usize> = d.shots.iter().enumerate().filter(|(_, s)| words(s).iter().any(|t| like.iter().any(|w| t.contains(w)))).map(|(i, _)| i).collect(); if !l.is_empty() { return Some(l) }
    let all: Vec<&String> = d.checks.get(&d.video_type)?.iter().filter(|x| asks[x.as_str()].is_array()).collect(); Some(vec![all.iter().position(|x| *x == item)? * d.shots.len() / all.len()])
}
/// 这条整片的要求是不是画面做得到的：音乐、字幕、旁白、节奏、结尾、时长这些不是，不发给视频模型
pub fn pictured(x: &str) -> bool { !["音乐", "配乐", "BGM", "bgm", "钢琴", "吉他", "歌", "字幕", "旁白", "配音", "声音", "语速", "念", "片头", "片尾", "水印", "标志", "logo", "LOGO", "结尾", "结局", "开头", "反转", "悬念", "剧情", "故事", "节奏", "剪辑", "转场", "时长", "分钟", "秒", "预算", "便宜", "尽快"].iter().any(|w| x.contains(w)) }
/// 片子拍的东西和必须守住的要求：商品名、不能变的地方、on 这几镜里要拍到的内容
fn rules(d: &Doc, on: &[usize]) -> String {
    let t = lexicon::item("types", &d.video_type); let mut o = vec![];
    for f in t["fields"].as_array().into_iter().flatten() { let x = answer(d, f["k"].as_str().unwrap_or("")); if x.is_empty() { continue } let l = f["l"].as_str().unwrap_or("");
        match f["as"].as_str() { Some("subject") => o.push(if d.video_type == "visit" { format!("{l}：{x}") } else { format!("{l}：{}。全片都是这一件，外观、颜色、比例和标志保持一致，不改字", x.trim_end_matches('。')) }), Some("rule") => o.push(format!("不能变：{x}")), _ => {} } }
    if let Some(c) = d.checks.get(&d.video_type) { let c: Vec<&str> = c.iter().map(|x| x.as_str()).filter(|x| !["复用角色", "沿用场景", "带货植入"].contains(x) && (d.shots.is_empty() || homes(d, x).is_none_or(|l| l.iter().any(|i| on.contains(i))))).collect(); if !c.is_empty() { o.push(format!("{}：{}", if d.video_type == "visit" { "必须拍到" } else { "要做到" }, c.join("、"))) } }
    if let Some(r) = t["radio"]["k"].as_str().map(|k| answer(d, k)).filter(|r| !r.is_empty()) { o.push(format!("方式：{r}")) }
    // 对整部片说过的要求。音乐、字幕、节奏、反转这些不是一段画面能做到的，不发
    let mood: Vec<&str> = d.facts.iter().filter(|f| f.label == "要求" && f.status == "confirmed").flat_map(|f| f.value.split(['；', ';'])).map(str::trim).filter(|x| !x.is_empty() && pictured(x)).collect(); if !mood.is_empty() { o.push(format!("整片感觉：{}", mood.join("；"))) }
    // 这一段所在的场定下的法则：每一镜都照着来，在这里说一遍，不一镜一镜重复
    let mut laws: Vec<&Pick> = vec![]; for s in d.scenes.iter().filter(|s| d.shots.is_empty() || on.iter().any(|&i| d.shots[i].scene_id == s.id)) { for p in s.picks.iter().filter(|p| law(p)) { if !laws.iter().any(|x| x.id == p.id) { laws.push(p) } } }
    for (name, cam) in [("运镜法则", true), ("打斗法则", false)] { let l: Vec<&str> = laws.iter().filter(|p| p.id.starts_with("cam.") == cam).map(|p| p.text.trim().trim_end_matches('。')).collect(); if !l.is_empty() { o.push(format!("{name}：{}", l.join("；"))) } }
    o.join("\n")
}
/// 一个人的表演：由什么触发 → 依次怎么变 → 看着谁 → 对方怎么回应
fn acting_text(d: &Doc, a: &ActorPick) -> String {
    let t = |x: &str| x.trim().trim_end_matches('。').to_string(); let (cue, gaze, reply, note) = (t(&a.cue), t(&a.gaze), t(&a.reply), t(&a.note));
    let mut w = vec![]; let p = a.picks.iter().map(|p| p.text.clone()).collect::<Vec<_>>().join("，再"); if !p.is_empty() { w.push(p) } if !note.is_empty() { w.push(note) } if !gaze.is_empty() { w.push(format!("视线落在{gaze}")) } if !reply.is_empty() { w.push(format!("对方的回应是{reply}")) }
    if w.is_empty() { return String::new() }
    format!("{}的表演{}：{}{}。", d.name_of(&a.actor_id), if a.strength.is_empty() { String::new() } else { format!("（幅度{}）", a.strength) }, if cue.is_empty() { String::new() } else { format!("在“{cue}”之后，") }, w.join("；"))
}
/// 句子收尾：“……你是谁？”后面不再加句号
fn stop(t: &str) -> String { let x = t.trim_end_matches(['”', '」', '』']); if x.ends_with(['！', '？', '!', '?', '…']) || x.len() < t.len() && x.ends_with('。') { t.into() } else { format!("{t}。") } }
/// 这一镜里看得见的：谁在哪、做什么、什么表情。on 是一起拍的那几镜，单画一张图的时候是空的
fn seen(d: &Doc, i: usize, on: &[usize]) -> Vec<String> {
    let s = &d.shots[i]; let mut o = vec![]; let end = |x: &str| x.trim().trim_end_matches('。').to_string();
    let who: Vec<String> = s.actors.iter().filter_map(|a| d.actor(a)).map(|a| { let l = d.look_for(a, &s.scene_id).map(|l| or(&l.desc, &l.name)).unwrap_or_default(); let mut t = d.name_of(&a.id); if !l.is_empty() { t += &format!("（{l}）") } else if !a.features.is_empty() { t += &format!("（{}）", a.features) } let st = mood(d, &a.id, i); if !st.is_empty() { t += &format!("，此时{st}") } t }).collect();
    if i == 0 && said(&s.state_in).is_empty() { for a in s.actors.iter().filter_map(|a| d.actor(a)).filter(|a| !a.position.is_empty()) { o.push(format!("{}在画面{}{}。", d.name_of(&a.id), a.position, [&a.distance, &a.facing, &a.scale].iter().filter(|x| !x.is_empty()).map(|x| format!("，{x}")).collect::<String>())) } }
    if !who.is_empty() { o.push(format!("出镜：{}。", who.join(if who.iter().any(|x| x.contains("，此时")) { "；" } else { "、" }))) }
    // 谁知道什么：一起拍的，在这一场的头一镜说一次；单画的，每张图里有他就说
    let first = i == 0 || d.shots[i - 1].scene_id != s.scene_id; let here = |a: &Actor| if on.is_empty() { in_shot(d, i, a) } else { (first || on[0] == i) && on.iter().any(|&y| d.shots[y].scene_id == s.scene_id && in_shot(d, y, a)) };
    for k in d.scene(&s.scene_id).into_iter().flat_map(|x| &x.knows).filter(|k| !k.text.trim().is_empty()) { if k.who.is_empty() { if first || on.first() == Some(&i) { o.push(format!("让观众看明白：{}。", end(&k.text))) } } else if d.actor(&k.who).is_some_and(here) { o.push(format!("这时{}知道的是：{}，表情和反应按这个来。", d.name_of(&k.who), end(&k.text))) } }
    let mut act = s.action.clone();
    for p in s.picks.iter().filter(|p| !p.id.starts_with("cam.")) { if act.contains(&p.text) && p.by.is_empty() && p.to.is_empty() && p.span.trim().is_empty() { continue } act = format!("{}。{}", act.trim_end_matches('。'), pick_text(d, p)) }
    let act = act.trim_matches(|c: char| c == '。' || c.is_whitespace()); if !act.is_empty() { o.push(stop(act)) }
    for a in acting(s) { let t = acting_text(d, a); if !t.is_empty() { o.push(t) } }
    if !s.note.is_empty() { o.push(format!("要求：{}。", s.note.trim_end_matches('。'))) }
    o
}
fn moves(s: &Shot) -> String { std::iter::once(s.camera.clone()).chain(s.picks.iter().filter(|p| p.id.starts_with("cam.")).map(pick_span)).filter(|x| !x.is_empty()).collect::<Vec<_>>().join("；") }
fn light_of(d: &Doc, s: &Shot) -> String { if s.light.is_empty() { d.scene(&s.scene_id).map(|x| x.env.iter().filter(|e| e.id.starts_with("env.light")).map(|e| e.text.clone()).collect::<Vec<_>>().join("，")).unwrap_or_default() } else { s.light.clone() } }
/// 画这一镜的分镜图该怎么说。给视频模型的那段（几秒、可切镜、台词、声音、接下一镜）不能照搬：生图模型会画成好几格的分镜表，还会把字画上去
pub fn frame(d: &Doc, i: usize) -> String {
    let d = &settle(d); let s = &d.shots[i]; let end = |x: &str| x.trim().trim_end_matches('。').to_string();
    let mut o = vec![format!("一张电影画面，{} 构图，只有这一个镜头、这一个瞬间，动作刚刚展开。{}", shape(d), mixed(d))];
    let must = rules(d, &[]); if !must.is_empty() { o.push(must) }
    let place = d.scene(&s.scene_id).map(|x| spot_words(d, x)).unwrap_or_default(); if !place.is_empty() { o.push(format!("场景：{}。", end(&place))) }
    let start = opening(d, i); if !start.is_empty() { o.push(format!("开头的样子：{start}。")) }
    // 参考图不一定发得出去，每个人是谁、长什么样也写上；还没有造型的，长相在“出镜”里已经有了
    let who: Vec<String> = cast_of(d, i).into_iter().filter_map(|a| { let l: Vec<String> = [&a.relation, &a.features].iter().enumerate().filter(|(k, _)| *k == 0 || !s.prompt.is_empty() || !s.actors.contains(&a.id) || d.look_for(a, &s.scene_id).is_some()).map(|(_, x)| end(x)).filter(|x| !x.is_empty()).collect(); (!l.is_empty()).then(|| format!("{}（{}）", d.name_of(&a.id), l.join("，"))) }).collect(); if !who.is_empty() { o.push(format!("人物：{}。", who.join("；"))) }
    if s.prompt.is_empty() { o.extend(seen(d, i, &[])); let (c, l) = (moves(s), light_of(d, s)); if !c.is_empty() { o.push(format!("机位和景别：{}。", end(&c))) } if !l.is_empty() { o.push(format!("光线：{}。", end(&l))) } } else { o.push(s.prompt.clone()) }
    o.join("\n")
}
/// 时码。不是整秒的写到零点几秒，不然和“共几秒”对不上
fn clock(ms: i64) -> String { if ms % 1000 == 0 { tc(ms) } else { format!("{}.{}", tc(ms), ms % 1000 / 100) } }
/// 一句台词怎么跟模型说。只听得见声音的人，写明他是谁、不出镜
fn line_text(d: &Doc, l: &Line, on: &[usize], start: i64, end: i64) -> String {
    let off = if !l.off { String::new() } else { match d.actor(&l.actor_id).filter(|a| !on.iter().any(|&i| in_shot(d, i, a))) { Some(a) => format!("（画外音，不出镜{}）", [&a.relation, &a.features].iter().map(|x| x.trim().trim_end_matches('。')).filter(|x| !x.is_empty()).map(|x| format!("，{x}")).collect::<String>()), None => "（画外音）".into() } };
    format!("{} 至 {} 秒，{}{off}用{}{}说：“{}”", sec(l.start_ms - start), sec(l.end_ms.min(end) - start), d.name_of(&l.actor_id), lang_name(&d.lang_of(l)), if l.tone.is_empty() || l.tone == "自然" { String::new() } else { format!("{}地", l.tone) }, l.text)
}
fn shot_body(d: &Doc, i: usize, on: &[usize], start: i64, end: i64) -> String {
    let s = &d.shots[i]; let mut o = seen(d, i, on);
    let cam = moves(s); if !cam.is_empty() { o.push(format!("镜头：{cam}。")) }
    if d.one_take { o.push(if i == 0 { "本片一镜到底，这里不切镜。" } else { "本片一镜到底，这里不切镜，运动接续上一段。" }.into()) }
    let light = light_of(d, s); if !light.is_empty() { o.push(format!("光线：{light}。")) }
    o.extend(d.lines.iter().filter(|l| spoken(l, s) && l.start_ms < end).map(|l| line_text(d, l, on, start, end)));
    if !s.sound.is_empty() { o.push(format!("声音：{}。", s.sound)) }
    // 只拍前面一截的，还没到收住的时候；全片最后一镜才收尾，中间一段的末镜后面还接着戏
    if s.end_ms <= end { let (x, last) = (said(&s.state_out), i + 1 == d.shots.len()); if !x.is_empty() { o.push(format!("{}：{x}。", if last { "结尾停在" } else { "接下一镜" })) } else if last { o.push("结尾：画面收住。".into()) } }
    o.join("\n")
}
/// 发给模型的全文，连同每一镜那一段。on 是这次要拍的几镜（在整部片里的位置），时间从 start 数起、到 end 为止；镜号从 01 数起。没出场的人不写进去，不然模型会把他也拍出来。人物走到哪一步、穿哪一套，照整部片算
fn compose(d: &Doc, on: &[usize], start: i64, end: i64, tool: &str) -> (Vec<String>, String) {
    let must = rules(d, on);
    // 只写真的拍到的地方，照先后排；不止一处的，每一镜都写明在哪一处。同名不同景（白天、夜里）的，把话写全
    let mut spots: Vec<String> = vec![]; for s in d.scenes.iter().filter(|s| d.shots.is_empty() || on.iter().any(|&i| d.shots[i].scene_id == s.id)) { let w = spot_words(d, s); if !w.is_empty() && !spots.contains(&w) { spots.push(w) } }
    let at = |s: &Shot| -> String { let Some(x) = d.scene(&s.scene_id).filter(|_| spots.len() > 1) else { return String::new() }; let (w, n) = (spot_words(d, x), x.place.name.trim()); if w.is_empty() { return String::new() }
        format!("场景：{}。\n", if !n.is_empty() && spots.iter().filter(|p| p.split('，').next() == Some(n)).count() == 1 { n } else { w.trim_end_matches('。') }) };
    let list: Vec<String> = on.iter().enumerate().map(|(k, &i)| { let s = &d.shots[i]; let (a, z) = (s.start_ms - start, s.end_ms.min(end) - start); let o = opening(d, i);
        // 自己写了整段的，照原文；他没写进去的台词补在后面，不然片子里没人开口，字幕却有
        let body = if s.prompt.is_empty() { format!("{}{}", if o.is_empty() { String::new() } else { format!("开场衔接：{o}。\n") }, shot_body(d, i, on, start, end)) } else { std::iter::once(s.prompt.clone()).chain(d.lines.iter().filter(|l| spoken(l, s) && l.start_ms < end && !s.prompt.contains(l.text.trim().trim_end_matches(['。', '！', '？']))).map(|l| line_text(d, l, on, start, end))).collect::<Vec<_>>().join("\n") };
        format!("镜头 {:02}　{}\n{} 至 {}，共 {} 秒\n{}{body}", k + 1, s.title, clock(a), clock(z), sec(z - a), at(s)) }).collect();
    // 穿的是他头一次出镜那一场的；中途换过装的说一声，不然两处写得不一样
    let there = |a: &Actor| on.iter().any(|&i| in_shot(d, i, a)); let people = d.actors.iter().filter(|a| d.shots.is_empty() || there(a) || d.actors.iter().any(|x| x.fx_source == a.id && there(x))).map(|a| {
        let own: Vec<&str> = on.iter().filter(|&&i| cast_of(d, i).iter().any(|x| x.id == a.id)).map(|&i| d.shots[i].scene_id.as_str()).collect(); let sc = own.first().copied().or(on.first().map(|&i| d.shots[i].scene_id.as_str())).or(d.scenes.first().map(|s| s.id.as_str())).unwrap_or("");
        let looks: std::collections::BTreeSet<String> = own.iter().filter_map(|s| d.look_for(a, s)).map(|l| l.id).collect(); format!("{}{}", actor_line(d, a, sc).trim_end_matches("：外形待定"), if looks.len() > 1 { "；中途换装，每一镜穿什么以“出镜”里写的为准" } else { "" }) }).collect::<Vec<_>>().join("\n");
    let mut full = vec![format!("{}{}", head(d, end - start), if tool.is_empty() { String::new() } else { format!("目标工具：{tool}。") })];
    if !must.is_empty() { full.push(format!("要求\n{must}")) } if !people.is_empty() { full.push(format!("角色\n{people}")) } if !spots.is_empty() { full.push(format!("场景\n{}", spots.join("\n"))) }
    full.extend(list.iter().cloned());
    let told = || !unsaid(d, Some(on)).is_empty(); // 画面里写着有人说话，就不能又说“不加对白”
    full.push(format!("总计 {} 秒，{} 镜，时间连续。{}", sec(end - start), list.len(), if d.lines.iter().any(|l| !l.text.trim().is_empty() && l.start_ms < end && (d.shots.is_empty() || on.iter().any(|&i| spoken(l, &d.shots[i])))) { "台词保留原词。" } else if d.video_type == "talk" { "这一段没有台词，画面接着上面讲的内容，不加对白。" } else if told() { "只说画面里写到的话，不加别的对白。" } else { "不加对白。" }));
    (list, full.join("\n\n"))
}
/// 只拍其中几镜时发给模型的文字
pub fn part(d: &Doc, ids: &[String], start: i64, end: i64) -> String { let d = &settle(d); let on: Vec<usize> = (0..d.shots.len()).filter(|&i| ids.contains(&d.shots[i].id)).collect(); compose(d, &on, start, end, "").1 }
/// 镜头稿：每一镜的文字（single 是单独拍这一镜时发给模型的），和全文
pub fn prompts(d: &Doc) -> (Vec<ShotPrompt>, String) {
    // 新手版没有一镜一镜的稿子，只有他写的那一段故事
    if d.level == "entry" { let t = d.ask.trim().to_string(); return (d.shots.iter().enumerate().map(|(i, s)| ShotPrompt { id: s.id.clone(), n: i + 1, title: s.title.clone(), start_ms: s.start_ms, end_ms: s.end_ms, text: t.clone(), single: t.clone() }).collect(), t) }
    let d = &settle(d); let (list, full) = compose(d, &(0..d.shots.len()).collect::<Vec<_>>(), 0, d.duration_ms, &d.platform);
    let list = d.shots.iter().zip(list).enumerate().map(|(i, (s, text))| ShotPrompt { id: s.id.clone(), n: i + 1, title: s.title.clone(), start_ms: s.start_ms, end_ms: s.end_ms, text, single: compose(d, &[i], s.start_ms, s.end_ms, "").1 }).collect();
    (list, if d.prompts.edited.trim().is_empty() { full } else { d.prompts.edited.clone() })
}

/// 改一处会影响哪些镜头（PPT 64 页）
pub fn impact(d: &Doc, kind: &str, id: &str, scene_id: &str) -> Value {
    let n = |f: &dyn Fn(&Shot) -> bool| -> Vec<usize> { d.shots.iter().enumerate().filter(|(_, s)| f(s)).map(|(i, _)| i + 1).collect() };
    let all: Vec<usize> = (1..=d.shots.len()).collect(); let has = |s: &Shot| d.shots.iter().position(|x| x.id == s.id).is_some_and(|i| cast_of(d, i).iter().any(|a| a.id == id)); // 没标出镜、文字里写着他的也算
    let after = |s: &Shot| { let p = |x: &str| d.scenes.iter().position(|s| s.id == x); scene_id.is_empty() || p(&s.scene_id) >= p(scene_id) };
    let (update, review, keep) = match kind {
        "look" => (format!("{}的定妆图和提示词", d.name_of(id)), n(&|s| has(s) && after(s)), "对白、音色、场景和时长"),
        "actor" => (format!("{}的人物设定", d.name_of(id)), n(&|s| has(s) && after(s)), "造型、场景和时长"),
        "scene" => ("本场的场景图和提示词".into(), n(&|s| s.scene_id == id), "已锁定的服装和台词"),
        "after" => ("这一场，以及后面各场的衔接".into(), n(&after), "造型、场景图和台词原句"),
        "story" => ("分场、镜头和提示词".into(), n(&|s| !s.locked && !s.edited), "锁定和亲手改过的镜头、造型、场景图"),
        "aspect" => ("各镜的构图和字幕位置".into(), all.clone(), "故事、台词、造型和时长"),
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
    /// “谁”是在问，不算提到了人：记录一条河的片子，补的镜头拍景，不拍“画面里的人”
    #[test] fn asking_who_is_not_a_person() {
        let mut d = Doc::blank(); d.video_type = "docu".into(); d.form.entry("docu".into()).or_default().insert("idea".into(), "记录一条河从雪山到入海，一路上遇见了谁".into()); assert!(nobody(&d)); assert!(cover(&d, 0, "").text.contains("全景") && !(0..5).any(|k| cover(&d, k, "").text.contains("画面里的人")));
        d.form.get_mut("docu").unwrap().insert("idea".into(), "记录一条河，河边住着一位老人".into()); assert!(!nobody(&d));
    }
    /// 三档：新手版只有一场一镜，跟着片长和人物走；拼出来的话里有他选的每一样；只查它用得到的几样；超过这一档的上限给两条路
    #[test] fn the_three_levels() {
        let mut d = Doc::blank(); crate::story::graded(&mut d, "entry", "  小周把最后一个饭团递给阿宁  ").unwrap();
        assert_eq!((d.level.as_str(), d.duration_ms, d.scenes.len(), d.shots.len(), d.shots[0].end_ms, d.ask.as_str(), d.last_step.as_str()), ("entry", 10_000, 1, 1, 10_000, "小周把最后一个饭团递给阿宁", "kind"));
        d.actors.push(Actor { id: "C01".into(), name: "小周".into(), ..Default::default() }); d.duration_ms = 30_000; easy(&mut d); assert_eq!((d.shots[0].end_ms, d.scenes[0].end_ms, d.shots[0].actors.clone(), d.shots[0].scene_id.as_str()), (30_000, 30_000, vec!["C01".to_string()], "S01"));
        let ids = |d: &Doc| check(d).iter().map(|i| i.id.clone()).collect::<Vec<_>>(); assert_eq!(ids(&d), ["need-kind", "need-style"]); d.video_type = "drama".into(); assert_eq!(ids(&d)[0], "need-kind"); d.video_type = "film".into();
        d.medium = "live".into(); d.style_id = "hollywood".into(); assert!(ids(&d).is_empty(), "{:?}", ids(&d)); d.ask = "  ".into(); assert_eq!(ids(&d), ["need-ask"]); d.ask = "海边日出".into();
        d.style_id = "cel".into(); assert_eq!(ids(&d), ["style-medium"]); d.style_id = "hollywood".into();
        let t = entry_text(&d); assert!(t.starts_with("拍一部 30 秒的电影片段，真人实拍的电影画面，") && t.contains("，横屏 16:9，可切镜。\n\n海边日出\n\n") && t.ends_with("没有台词，人物不开口说话。"), "{t}"); { let mut o = d.clone(); o.video_type = "talk".into(); assert!(entry_text(&o).ends_with("人物看着镜头，把上面的内容讲出来。")); (o.video_type, o.custom_type) = ("custom".into(), "短视频".into()); assert!(entry_text(&o).starts_with("拍一部 30 秒的短片，")); }
        // 选了有台词就得写。念不完的提醒他改长，给一个放得下的时长；最长也放不下的，只说删短
        d.talk = Talk { on: true, text: " \n".into() }; assert_eq!(ids(&d), ["need-talk"]); d.video_type = "talk".into(); assert_eq!(ids(&d), ["need-talk"]); d.talk.on = false; assert!(ids(&d).is_empty() && easy_brief(&d, "V", &[], 900).ends_with("台词：用户没有写，照他的故事替他写")); d.talk.on = true; d.video_type = "film".into(); d.words = vec!["sell.1".into(), "impact.force.2".into()]; assert_eq!(easy_words(&d).len(), 1, "带货那一组在电影片段里不算"); d.video_type = "commerce".into(); assert_eq!(easy_words(&d).iter().map(|w| w.0).collect::<Vec<_>>(), ["商品亮相"], "打斗那一组在带货里不算"); d.video_type = "film".into(); d.words.clear(); d.talk.text = "人物 1：你来了。".into(); assert!(ids(&d).is_empty()); assert!(entry_text(&d).ends_with("台词照原样说，一个字不改：\n人物 1：你来了。"));
        d.duration_ms = 5_000; easy(&mut d); d.talk.text = "话".repeat(60); let i = check(&d); assert_eq!((i[0].id.as_str(), i[0].level, i[0].options.len()), ("talk-long", "warn", 1)); let ms = i[0].options[0].patch["duration_ms"].as_i64().unwrap(); assert!([15_000, 30_000].contains(&ms), "{ms}"); d.duration_ms = ms; assert!(ids(&d).is_empty()); d.talk.text = "话".repeat(900); assert_eq!((ids(&d), check(&d)[0].options.len()), (vec!["talk-long".to_string()], 0)); d.talk.on = false; assert!(ids(&d).is_empty() && entry_text(&d).ends_with("不开口说话。")); d.talk = Default::default();
        d.duration_ms = 60_000; easy(&mut d); let i = check(&d); assert_eq!((i.len(), i[0].id.as_str(), i[0].level, i[0].step, i[0].options[0].patch.clone(), i[0].options[1].patch.clone()), (1, "level-long", "block", "say", json!({"duration_ms": 45_000}), json!({"level": "plus"})));
        // 进阶版不拍短剧和动作短片，要升上去；别的类型不拦
        let mut p = Doc::blank(); p.level = "plus".into(); p.video_type = "action".into(); assert!(check(&p).iter().any(|i| i.id == "level-type" && i.level == "block" && i.options[0].patch == json!({"level": "master"}))); p.video_type = "film".into(); assert!(!check(&p).iter().any(|i| i.id == "level-type")); p.level.clear(); p.video_type = "action".into(); assert!(!check(&p).iter().any(|i| i.id == "level-type"));
        // 新手版的稿子就是他写的那一段，拼上去的话不给他看
        let mut e = Doc::blank(); crate::story::graded(&mut e, "entry", "海边日出").unwrap(); let (l, full) = prompts(&e); assert!(l.len() == 1 && l[0].text == full && full == "海边日出", "{full}");
        // 进阶版 2 分钟以内；大师版和以前的片子没有这一条
        let mut p = Doc::blank(); p.level = "plus".into(); p.duration_ms = 180_000; assert!(check(&p).iter().any(|i| i.id == "level-long" && i.step == "length" && i.options[1].patch == json!({"level": "master"}))); p.duration_ms = 120_000; assert!(!check(&p).iter().any(|i| i.id == "level-long"));
        p.level.clear(); p.duration_ms = 180_000; assert!(!check(&p).iter().any(|i| i.id == "level-long"));
        // 以前的片子存出来没有多出这几项，读回来还是大师版
        let v = serde_json::to_value(Doc::blank()).unwrap(); assert!(v.get("level").is_none() && v.get("ask").is_none() && v.get("words").is_none() && v.get("talk").is_none()); assert_eq!(cap_ms(&Doc::from_value(v).unwrap().level), 3_600_000);
        // 不是新手版的，那副架子不动它
        let mut m = Doc::blank(); let was = m.clone(); easy(&mut m); assert!(m == was);
    }
    /// 从一句话排到分镜。“贴：”开头的走粘贴长文；“||”后面接着做的事：答 哪一问=答什么、聊 说什么、改名 旧=新、片长 几秒、锁 第几镜、排（重新排一次）、全文（把交给视频模型的字也列出来）
    #[test]
    fn samples_planned() {
        let show = |d: &Doc, o: &mut String| {
            for (i, s) in d.shots.iter().enumerate() { *o += &format!("  {:>2} {:>5}–{:<5}{} [{}] {}　｜{}　{}{}\n", i + 1, sec(s.start_ms), sec(s.end_ms), if s.filler { "·补" } else { "" }, s.actors.iter().map(|a| d.name_of(a)).collect::<Vec<_>>().join("、"), s.action, s.camera, s.sound, if s.note.is_empty() { String::new() } else { format!("　注：{}", s.note) }) }
            for l in &d.lines { *o += &format!("     词 {}–{} {}{}：{}\n", sec(l.start_ms), sec(l.end_ms), d.name_of(&l.actor_id), if l.off { "（画外）" } else { "" }, l.text) }
            for x in check(d).iter().filter(|x| !["medium", "style"].contains(&x.step)) { *o += &format!("     ▲ {} {}｜{}\n", x.level, x.title, x.options.iter().map(|o| o.label.clone()).collect::<Vec<_>>().join(" / ")) }
        };
        crate::app::tests::samples("planned.txt", |case| { let mut ops = case.split(" || "); let t = &crate::hear::tidy(ops.next().unwrap())[..]; let mut d = Doc::blank(); let mut o = String::new();
            if let Some(t) = t.strip_prefix("贴：") { let r = crate::brief::parse(t, "M01"); d.raw.push(Raw { id: "M01".into(), text: t.into() }); d.parse = r.items; d.events = r.events; d.constraints = r.constraints; d.video_type = if r.kind.is_empty() { "film".into() } else { r.kind }; for i in d.parse.clone() { let v = if i.question.is_empty() { None } else { i.options.first().cloned() }; crate::brief::decide(&mut d, &i.id, "confirmed", v).unwrap() } } else { crate::story::begin(&mut d, t, None); crate::api::story_sync(&mut d); hear(&mut d, t) }
            o += &format!("  {} {} 秒 《{}》 人物 {}\n", d.video_type, sec(d.duration_ms), d.title, d.actors.iter().map(|a| a.name.clone()).collect::<Vec<_>>().join("、"));
            let go = |d: &mut Doc| { let old = d.clone(); (d.scenes, d.shots) = propose(d); if let Some(l) = script_lines(d) { d.lines = l } reseat(&old, d); crate::story::voice_over(d) }; let (mut done, mut full) = (false, false);
            for p in ops { let (k, v) = p.trim().split_once(' ').unwrap_or((p.trim(), "")); match k {
                "答" => { let (k, v) = v.split_once('=').unwrap(); let t = d.video_type.clone(); d.form.entry(t).or_default().insert(k.into(), v.into()); crate::api::story_sync(&mut d) }
                "聊" => { let q = crate::brief::next_question(&d).map(|q| q["key"].as_str().unwrap().to_string()).unwrap_or_default(); let h = crate::story::heard(&mut d, v, &q); d.chat.push(Msg { id: format!("T{:02}", d.chat.len() + 1), role: "user".into(), text: v.to_string(), key: if h.skip { format!("skip:{q}") } else { q.clone() }, ..Default::default() }); crate::api::story_sync(&mut d); hear(&mut d, &h.rest); d.chat.push(Msg { id: format!("T{:02}", d.chat.len() + 1), role: "ai".into(), text: if h.say.is_empty() { "（接着问下一题）".into() } else { h.say.clone() }, ..Default::default() }); /* 每句都有回话，下一句才知道是不是在答我们刚问的那一句 */ o += &format!("  聊[{q}] {v} → {} 余：{}\n", h.say, h.rest) }
                "改名" => { let (a, b) = v.split_once('=').unwrap(); let x = d.actors.iter_mut().find(|x| x.name == a).unwrap(); x.alias.push(a.into()); x.name = b.into() }
                "片长" => d.duration_ms = v.parse::<i64>().unwrap() * 1000, "锁" => { let n: usize = v.parse().unwrap(); d.shots[n - 1].locked = true }, "全文" => full = true, "排" => { go(&mut d); show(&d, &mut o) } _ => panic!("不认识：{k}") } done = k == "排" || k == "全文" && done }
            if !done { go(&mut d); show(&d, &mut o) } if full { for l in prompts(&d).1.lines() { o += &format!("     ┆ {l}").trim_end().to_string(); o.push('\n') } } o })
    }
    #[test]
    fn a_line_taken_out_leaves_no_open_mouth() {
        let d = made(json!({"actors": [{"id": "C01", "name": "老周"}, {"id": "C02", "name": "女孩"}, {"id": "C03", "name": "林晚"}]})); let mut bad = vec![];
        for (t, q, want) in [
            ("女孩问：“还能修好吗？”老周说：“放着吧。”", "还能修好吗？", "老周说：“放着吧。”"),
            ("女孩问：“还能修好吗？”老周说：“放着吧。”", "放着吧。", "女孩问：“还能修好吗？”"),
            ("一个女孩抱着旧相机跑进店里，问：“还能修好吗？”", "还能修好吗？", "一个女孩抱着旧相机跑进店里"),
            ("老周头也不抬，说：“放着吧。”女孩点点头。", "放着吧。", "老周头也不抬。女孩点点头。"),
            ("老周头也不抬：“放着吧。”", "放着吧。", "老周头也不抬"),
            ("老周一边修相机一边说：“放着吧。”", "放着吧。", "老周修相机"),
            ("林晚冷笑着说：“你来晚了。”转身就走。", "你来晚了。", "林晚转身就走。"),
            ("林晚冷笑着说：“你来晚了。”，转身就走。", "你来晚了。", "林晚转身就走。"),
            ("“你来晚了。”林晚说。他没有回头。", "你来晚了。", "他没有回头。"),
            ("“你来晚了。”林晚说，把门关上。", "你来晚了。", "林晚把门关上。"),
            ("雨停了。女孩对老周喊道：“我走了！”", "我走了！", "雨停了。"),
            ("女孩问：“还能修好吗？”", "还能修好吗？", "女孩没有说话"),
            ("旁白：“三年过去了。”", "三年过去了。", "空镜"),
            ("“再见。”", "再见。", "没有人开口"),
            ("她蹲下来捡起照片，轻声说：“找到了。”", "找到了。", "她蹲下来捡起照片"),
            ("门上贴着“暂停营业”。老周叹了口气。", "暂停营业", "门上贴着。老周叹了口气。"),
            ("女孩问：“还能修好吗？”", "修好了", "女孩问：“还能修好吗？”"),
            ("女孩红着眼说：“我不走。”", "我不走。", "女孩红着眼"),
            ("外面有人喊：“着火了！”老周冲出去。", "着火了！", "外面有人。老周冲出去。"),
            ("老周放下螺丝刀，对女孩说：“修好了，拿走吧。”女孩接过相机。", "修好了，拿走吧。", "老周放下螺丝刀。女孩接过相机。"),
        ] { let o = hush(&d, t, q); if o != want { bad.push(format!("{t}　去掉“{q}”\n  得到 {o}\n  想要 {want}")) } } assert!(bad.is_empty(), "\n{}", bad.join("\n"));
    }
    /// 锁定的、亲手写的镜头，重排以后一个字不少、一秒不差：给它拆开过、缩短过、改过秒数，都算数；别的镜头让出时间，合计还是片长
    #[test]
    fn my_own_shots_survive_a_new_plan() {
        let base = || { let mut d = made(json!({"video_type": "film", "medium": "live", "style_id": "hollywood", "duration_ms": 30000, "form": {"film": {"moment": "老周坐在店里修相机。女孩抱着旧相机跑进来。老周打开后盖，发现一张照片。女孩认出照片上的外婆。两人都没有说话。"}}, "actors": [{"id": "C01", "name": "老周"}, {"id": "C02", "name": "女孩"}]})); crate::api::story_sync(&mut d); (d.scenes, d.shots) = propose(&d); d };
        let fits = |d: &Doc| { let mut t = 0; for s in &d.shots { assert_eq!(s.start_ms, t, "{:?}", d.shots.iter().map(|s| (&s.action, s.start_ms, s.end_ms)).collect::<Vec<_>>()); assert!(s.end_ms - s.start_ms >= 1000); t = s.end_ms } assert_eq!(t, d.duration_ms); let mut ids: Vec<&String> = d.shots.iter().map(|s| &s.id).collect(); ids.sort(); ids.dedup(); assert_eq!(ids.len(), d.shots.len()); };
        // 改了秒数又锁上的
        let mut d = base(); let k = d.shots.iter().position(|s| s.action.contains("打开后盖")).unwrap(); let (a, len) = (d.shots[k].start_ms, 4000); let was = d.shots[k].end_ms; d.shots[k].end_ms = a + len; d.shots[k].locked = true; d.shots[k].action = "老周拧下四颗螺丝，打开后盖，里面夹着一张旧照片".into(); if k + 1 < d.shots.len() { d.shots[k + 1].start_ms = a + len; let _ = was; } let mine = d.shots[k].clone(); (d.scenes, d.shots) = propose(&d); fits(&d); let s = d.shots.iter().find(|s| s.id == mine.id).unwrap(); assert_eq!((&s.action, s.end_ms - s.start_ms, s.locked), (&mine.action, len, true)); assert_eq!(d.shots.iter().filter(|s| s.action.contains("打开后盖")).count(), 1);
        // 一镜拆成两镜，都是自己写的
        let mut d = base(); let k = d.shots.iter().position(|s| s.action.contains("打开后盖")).unwrap(); let (a, z) = (d.shots[k].start_ms, d.shots[k].end_ms); let mid = (a + z) / 2 / 1000 * 1000; let mut y = d.shots[k].clone(); y.id = format!("{}b", y.id); y.start_ms = mid; y.action = "照片特写，边角发黄".into(); y.edited = true; d.shots[k].end_ms = mid; d.shots[k].action = "老周打开后盖".into(); d.shots[k].edited = true; d.shots.insert(k + 1, y); (d.scenes, d.shots) = propose(&d); fits(&d); for t in ["老周打开后盖", "照片特写，边角发黄"] { assert_eq!(d.shots.iter().filter(|s| s.action == t).count(), 1, "{t} {:?}", d.shots.iter().map(|s| &s.action).collect::<Vec<_>>()) }
        // 片长缩短：自己的留着，别的让
        let mut d = base(); let k = d.shots.len() - 1; d.shots[k].action = "两人隔着柜台坐下，谁也没有开口".into(); d.shots[k].edited = true; let (id, len) = (d.shots[k].id.clone(), d.shots[k].end_ms - d.shots[k].start_ms); let d = resized(&d, 15000); fits(&d); let s = d.shots.iter().find(|s| s.id == id).unwrap(); assert_eq!((s.end_ms - s.start_ms, s.action.as_str()), (len, "两人隔着柜台坐下，谁也没有开口"));
    }
    /// 片长改了，写在镜头里的台词跟着自己那一镜；自己另加的、哪一镜都没写着的，按说到全片几成的地方放
    #[test]
    fn lines_find_their_place_in_a_new_length() {
        let mut d = made(json!({"video_type": "film", "medium": "live", "style_id": "hollywood", "duration_ms": 30000, "form": {"film": {"moment": "老周坐在店里修相机。女孩抱着旧相机跑进来，问：“还能修好吗？”老周打开后盖，发现一张照片。女孩认出照片上的外婆。"}}, "actors": [{"id": "C01", "name": "老周"}, {"id": "C02", "name": "女孩"}]})); crate::api::story_sync(&mut d); let t = answer(&d, "moment"); hear(&mut d, &t); (d.scenes, d.shots) = propose(&d); seat(&mut d); assert_eq!(d.lines.len(), 1);
        d.lines.push(Line { id: "D09".into(), actor_id: "C01".into(), text: "拿走吧。".into(), start_ms: 24000, end_ms: 26000, ..Default::default() });
        for ms in [60000, 20000] { let n = resized(&d, ms); let home = n.shots.iter().find(|s| s.action.contains("还能修好吗")).unwrap(); let (l, own) = (&n.lines[0], &n.lines[1]); assert!(home.start_ms <= l.start_ms && l.end_ms <= home.end_ms, "{ms}"); assert!((own.start_ms - 24000 * ms / 30000).abs() <= 2000 && own.end_ms <= ms, "{ms} {}–{}", own.start_ms, own.end_ms); assert_eq!(own.end_ms - own.start_ms, 2000) }
        // 重排同样的片长：自己定的时间一毫秒不动
        let old = d.clone(); (d.scenes, d.shots) = propose(&d); reseat(&old, &mut d); assert_eq!(d.lines, old.lines);
    }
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
    /// 创作要求也一样：点开没改字的跟着影片走；真改过的留着，说明是旧的；删空了等于没改写
    #[test]
    fn an_untouched_brief_is_not_a_rewrite() {
        let base = film(30_000); let put = |t: &str| { let mut d = base.clone(); d.brief.edited = true; d.brief.text = t.into(); d.brief.from = brief_key(&base); d }; let next = |d: &Doc| { let mut n = d.clone(); n.aspect = "9:16".into(); own_brief(d, &mut n); n };
        let n = next(&put(&brief(&base))); assert!(!n.brief.edited && n.brief.text.is_empty() && !old_brief(&n) && asked(&n).contains("9:16")); let mine = put(&format!("{}\n别拍正脸。", brief(&base))); assert!(!old_brief(&mine)); let n = next(&mine); assert!(n.brief.edited && n.brief.text.ends_with("别拍正脸。") && old_brief(&n));
        let mut blank = put("  \n"); own_brief(&base, &mut blank); assert!(!blank.brief.edited && blank.brief.from.is_empty());
    }
    /// 按比例对齐到片长：锁定的镜头不动，别的让；让不出来才一起等比
    #[test]
    fn aligning_leaves_locked_shots_alone() {
        let mut d = film(45_000); d.shots[1].locked = true; d.shots[3].locked = true; d.duration_ms = 60_000; let go = |d: &Doc| { let i = check(d).into_iter().find(|i| i.id == "timeline").unwrap(); let o = i.options[0].clone(); (o.hint.clone(), serde_json::from_value::<Vec<Shot>>(o.patch["shots"].clone()).unwrap()) };
        let (hint, l) = go(&d); let len = |s: &Shot| s.end_ms - s.start_ms; assert!(hint.contains("锁定")); assert_eq!((len(&l[1]), len(&l[3]), l.last().unwrap().end_ms), (len(&d.shots[1]), len(&d.shots[3]), 60_000)); assert!(l.windows(2).all(|w| w[0].end_ms == w[1].start_ms));
        d.duration_ms = 15_000; let (hint, l) = go(&d); assert!(!hint.contains("锁定") && l.last().unwrap().end_ms == 15_000, "{hint}"); // 锁着的就有 13 秒，剩下四镜放不下
    }
    /// 点开过“编辑全文”、一个字没改的：分镜变了，文字跟着变；真改过的留着，报价时说明是旧的
    #[test]
    fn an_untouched_full_text_is_not_a_rewrite() {
        let base = film(30_000); let full = prompts(&base).1; let put = |t: &str| { let mut d = base.clone(); d.prompts = Prompts { edited: t.into(), hash: content(&base), confirmed: true }; d }; let next = |d: &Doc| { let mut n = d.clone(); n.shots[1].action = "他把红色围巾系在栏杆上".into(); own_full(d, &mut n); n };
        let n = next(&put(&full)); assert!(n.prompts == Prompts::default() && !old_text(&n)); assert!(prompts(&n).1.contains("红色围巾"));
        let mine = put(&format!("{full}\n结尾停在路灯上。")); assert!(!old_text(&mine)); let n = next(&mine); assert!(n.prompts.edited.ends_with("结尾停在路灯上。") && old_text(&n));
        let mut same = put(&full); same.title = "换个片名".into(); let was = put(&full); own_full(&was, &mut same); assert_eq!(same.prompts.edited, full); // 分镜没变的不动
    }
    /// 锁着、改过的几镜另存成长片时可能全挤进同一场：别的场让出时间，镜头合计、分场合计都还等于片长，留下的一镜不少、秒数不变
    #[test]
    fn a_crowded_scene_borrows_time() {
        let base = film(45000); for mask in 1u32..64 { let mut d = base.clone(); for (k, s) in d.shots.iter_mut().enumerate() { if mask >> k & 1 == 1 { if k % 2 == 1 { s.locked = true } else { s.edited = true; s.action += "，他停了一下" } } }
            for ms in [180_000, 90_000, 60_000] { let n = resized(&d, ms); if n.shots.iter().all(|s| s.locked || s.edited) { continue } /* 全是留下的：不自作主张加镜头，由检查去问 */ let sum = |l: Vec<(i64, i64)>| l.iter().map(|x| x.1 - x.0).sum::<i64>(); assert_eq!((sum(n.shots.iter().map(|s| (s.start_ms, s.end_ms)).collect()), sum(n.scenes.iter().map(|s| (s.start_ms, s.end_ms)).collect())), (ms, ms), "{mask:b} {ms}");
                assert!(n.shots.windows(2).all(|w| w[0].end_ms == w[1].start_ms) && n.shots.iter().all(|s| s.end_ms - s.start_ms >= 1000), "{mask:b} {ms}"); for s in &n.scenes { let l: Vec<&Shot> = n.shots.iter().filter(|x| x.scene_id == s.id).collect(); assert!(l.first().unwrap().start_ms == s.start_ms && l.last().unwrap().end_ms == s.end_ms, "{mask:b} {ms} {}", s.id) }
                for o in d.shots.iter().filter(|s| s.locked || s.edited) { assert!(n.shots.iter().any(|s| s.id == o.id && s.action == o.action && s.end_ms - s.start_ms == o.end_ms - o.start_ms), "{mask:b} {ms} {}", o.id) } } }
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
    /// 分段拍：镜号从 01 数起，只写这一段拍到的地方和人；占位的衔接不发；换过装的写对那一身。整片一次拍的，每一镜写明在哪里
    #[test]
    fn a_part_only_tells_what_is_in_it() {
        let of = |v: Value| -> Doc { let mut x = serde_json::to_value(Doc::blank()).unwrap(); for (k, y) in v.as_object().unwrap() { x[k] = y.clone() } Doc::from_value(x).unwrap() };
        let shot = |id: &str, sc: &str, t: i64, who: Value| json!({"id": id, "scene_id": sc, "title": id, "start_ms": t * 1000, "end_ms": (t + 10) * 1000, "actors": who, "action": "雨一直下"});
        let mut d = of(json!({"duration_ms": 40000, "actors": [{"id": "C01", "name": "林川", "looks": [{"id": "L1", "desc": "藏蓝雨衣"}, {"id": "L2", "desc": "白衬衫"}], "wear": [{"look_id": "L1", "scope": "all"}, {"look_id": "L2", "scope": "from", "scene_id": "S3"}]}, {"id": "C02", "name": "阿禾", "features": "黑色长发"}],
            "scenes": [{"id": "S1", "title": "一", "end_ms": 10000, "place": {"name": "相机店", "desc": "木架"}}, {"id": "S2", "title": "二", "start_ms": 10000, "end_ms": 20000, "place": {"name": "街上", "desc": "车灯"}, "changes": [{"actor_id": "C01", "event": "看见空码头", "before": "着急", "after": "垂头丧气"}]},
                {"id": "S3", "title": "三", "start_ms": 20000, "end_ms": 40000, "place": {"name": "码头", "desc": "木栈道"}, "knows": [{"who": "C01", "text": "以为她走了"}, {"who": "C02", "text": "自己没有走"}, {"who": "", "text": "她就在身后"}]}],
            "shots": [shot("甲", "S1", 0, json!(["C01", "C02"])), shot("乙", "S2", 10, json!(["C01"])), shot("丙", "S3", 20, json!(["C01"])), shot("丁", "S3", 30, json!(["C01"]))]})); link_states(&mut d.shots);
        let part = |d: &Doc, ids: &[&str], s: i64, e: i64| super::part(d, &ids.iter().map(|x| x.to_string()).collect::<Vec<_>>(), s * 1000, e * 1000);
        let t = part(&d, &["丙", "丁"], 20, 40); for x in ["镜头 01　丙\n00:00 至 00:10", "镜头 02　丁\n00:10 至 00:20", "码头，木栈道", "林川：白衬衫", "此时垂头丧气", "林川知道的是：以为她走了", "让观众看明白：她就在身后", "总计 20 秒，2 镜"] { assert!(t.contains(x), "{x}\n{t}") }
        for x in ["阿禾", "相机店", "街上", "藏蓝雨衣", "完成的一刻", "镜头 03", "场景：", "换装"] { assert!(!t.contains(x), "{x}\n{t}") }
        let t = prompts(&d).1; for x in ["场景\n相机店，木架\n街上，车灯\n码头，木栈道", "共 10 秒\n场景：街上。\n", "林川：藏蓝雨衣；中途换装", "出镜：林川（白衬衫）", "阿禾：黑色长发"] { assert!(t.contains(x), "{x}\n{t}") } for x in ["完成的一刻", "阿禾知道的是"] { assert!(!t.contains(x), "{x}\n{t}") } assert_eq!(t.matches("画面收住").count(), 1);
        // 同一个地方，白天和夜里各一场：只写名字分不清，把话写全
        let mut n = d.clone(); n.scenes[1].place = Place { name: "码头".into(), desc: "天亮了".into(), ..Default::default() }; let t = prompts(&n).1; assert!(t.contains("场景：码头，天亮了。") && t.contains("场景：码头，木栈道。") && t.contains("场景：相机店。"), "{t}");
        // 空镜不带人；写到名字的算在；哪一镜都没标过的，照旧全写
        d.shots[1].actors.clear(); let t = part(&d, &["乙"], 10, 20); assert!(!t.contains("角色\n") && !t.contains("林川"), "{t}"); d.shots[1].action = "阿禾的伞留在路边".into(); let t = part(&d, &["乙"], 10, 20); assert!(t.contains("阿禾：黑色长发") && !t.contains("林川："), "{t}");
        for s in &mut d.shots { s.actors.clear(); s.action = "雨一直下".into() } let t = part(&d, &["乙"], 10, 20); assert!(t.contains("阿禾：") && t.contains("林川："), "{t}");
    }
    fn made(v: Value) -> Doc { let mut x = serde_json::to_value(Doc::blank()).unwrap(); for (k, y) in v.as_object().unwrap() { x[k] = y.clone() } Doc::from_value(x).unwrap() }
    /// 没标出镜的镜头：写了名字、称呼的就是他们，只写“他”的先当是离得最近那一镜里的人，还要问一声；一个人都没提的是空镜
    #[test]
    fn who_is_in_a_shot_nobody_marked() {
        let shot = |i: i64, sc: &str, who: Value, t: &str| json!({"id": format!("h{i}"), "scene_id": sc, "title": "", "start_ms": i * 4000, "end_ms": i * 4000 + 4000, "actors": who, "action": t});
        let mut d = made(json!({"duration_ms": 36000, "actors": [{"id": "C1", "name": "林川", "features": "短发"}, {"id": "C2", "name": "阿禾", "relation": "妹妹", "features": "长发"}, {"id": "C3", "name": "小林"}, {"id": "C4", "name": "小林子"}], "scenes": [{"id": "S1", "title": "一", "end_ms": 20000}, {"id": "S2", "title": "二", "start_ms": 20000, "end_ms": 36000}],
            "shots": [shot(0, "S1", json!(["C1"]), "走进来"), shot(1, "S1", json!([]), "他坐下，弹起吉他"), shot(2, "S1", json!([]), "雨打在窗上，屋里没有其他人"), shot(3, "S1", json!(["C1", "C2"]), "对着坐"), shot(4, "S1", json!([]), "两人都不说话"), shot(5, "S2", json!([]), "他看着窗外"), shot(6, "S2", json!(["C2"]), "转身"), shot(7, "S2", json!([]), "妹妹笑了"), shot(8, "S2", json!([]), "林川妈推门，小林子跟在后面")]}));
        let who = |d: &Doc, i: usize| cast_of(d, i).iter().map(|a| a.id.clone()).collect::<Vec<_>>().join(","); assert_eq!((0..9).map(|i| who(&d, i)).collect::<Vec<_>>(), ["C1", "C1", "", "C1,C2", "C1,C2", "C2", "C2", "C2", "C4"]);
        let asked = |d: &Doc| check(d).into_iter().filter(|i| i.kind == "who").collect::<Vec<_>>(); let l = asked(&d); assert_eq!(l.iter().map(|i| i.shot_id.as_str()).collect::<Vec<_>>(), ["h1", "h4", "h5"]); assert!(l.iter().all(|i| i.level == "warn" && i.step == "emotion" && !i.options.is_empty()), "{l:?}");
        // 选了是谁，这一条就没有了，别的镜头不动
        let o = &l[0].options[0]; d.shots = serde_json::from_value(o.patch["shots"].clone()).unwrap(); assert!(!d.shots[1].actors.is_empty() && !asked(&d).iter().any(|i| i.shot_id == "h1") && d.shots[4].actors.is_empty(), "{o:?}");
        let t = part(&d, &["h2".into()], 8000, 12000); assert!(!t.contains("角色\n"), "{t}"); let t = part(&d, &["h7".into()], 28000, 32000); assert!(t.contains("阿禾：妹妹；长发") && !t.contains("林川"), "{t}");
        // 只有一个人的片子不问；画外说话的不算在画面里，写明是画外音、是谁
        let mut one = d.clone(); one.actors.truncate(1); one.shots[4].actors.clear(); assert!(asked(&one).is_empty()); d.lines = vec![Line { id: "D1".into(), actor_id: "C1".into(), text: "你在哪".into(), off: true, start_ms: 24500, end_ms: 26000, ..Default::default() }]; let t = part(&d, &["h6".into()], 24000, 28000); assert!(t.contains("0.5 至 2 秒，林川（画外音，不出镜，短发）用") && !t.contains("林川：短发"), "{t}");
    }
    /// 开场接的是上一镜收住的样子：换了人、换了场的不接，免得阿禾一出来就“扶着栏杆”；场次表里写明要接住的、自己另外写的照写
    #[test]
    fn an_opening_belongs_to_the_same_people() {
        let shot = |i: i64, sc: &str, who: Value, out: &str| json!({"id": format!("h{i}"), "scene_id": sc, "title": "", "start_ms": i * 4000, "end_ms": i * 4000 + 4000, "actors": who, "action": "站着", "state_out": out});
        let mut d = made(json!({"duration_ms": 24000, "actors": [{"id": "C1", "name": "林川"}, {"id": "C2", "name": "阿禾"}], "scenes": [{"id": "S1", "title": "一", "end_ms": 16000}, {"id": "S2", "title": "二", "start_ms": 16000, "end_ms": 24000}],
            "shots": [shot(0, "S1", json!(["C1"]), "双手扶住栏杆"), shot(1, "S1", json!(["C1"]), "他低着头"), shot(2, "S1", json!(["C1", "C2"]), "阿禾攥着车票"), shot(3, "S1", json!(["C2"]), "眼睛红了"), shot(4, "S2", json!(["C2"]), "背过身"), shot(5, "S2", json!(["C1"]), "")]})); link_states(&mut d.shots); for i in 1..6 { d.shots[i].state_in = d.shots[i - 1].state_out.clone() }
        let all = |d: &Doc| (1..6).map(|i| opening(d, i)).collect::<Vec<_>>(); assert_eq!(all(&d), ["双手扶住栏杆", "林川低着头", "阿禾攥着车票", "", ""]);
        d.scenes[0].carry = "眼睛红了".into(); d.shots[5].state_in = "从人群里挤出来".into(); assert_eq!(all(&d)[3..], ["眼睛红了", "从人群里挤出来"]);
        let t = prompts(&d); assert!(t.0[2].text.contains("开场衔接：林川低着头。\n") && t.0[1].single.contains("开场衔接：双手扶住栏杆。") && !t.0[0].text.contains("开场衔接"), "{}", t.1);
    }
    /// 只重排一场：自动接来的开场跟着换，别的场里自己写的开场留着
    #[test]
    fn a_new_plan_keeps_openings_written_by_hand() {
        let mut d = film(180_000); let n = d.shots.len(); let of = |d: &Doc, id: &str| d.shots.iter().position(|s| s.scene_id == id).unwrap(); let (b, c) = (of(&d, "S02"), of(&d, "S04")); d.shots[b - 1].state_out = "他低着头".into(); d.shots[b].state_in = "他低着头".into(); d.shots[c].state_in = "从人群里挤出来".into();
        d.scenes[0].event = "他在店里修好相机，擦干净，装进背包。".into(); (d.scenes, d.shots) = refresh(&d, &["S01".into()]); let (b, c) = (of(&d, "S02"), of(&d, "S04")); assert!(d.shots.len() + 4 > n && d.shots[b].state_in == d.shots[b - 1].state_out && d.shots[b].state_in != "他低着头"); assert_eq!(d.shots[c].state_in, "从人群里挤出来"); assert_eq!(d.shots[0].state_in, "");
        // 整部重排：亲手改过的镜头留着，自动接来的开场换成新的上一镜，自己写的不动
        d.shots[1].edited = true; d.shots[1].state_in = "扶着门框".into(); d.shots[2].edited = true; d.shots[2].state_in = d.shots[1].state_out.clone(); (d.scenes, d.shots) = propose(&d); assert_eq!(d.shots[1].state_in, "扶着门框"); assert_eq!(d.shots[2].state_in, d.shots[1].state_out);
    }
    /// “必须拍到”的只写给拍得到的那一段；每一段都要守的（保持比例）每一段都写；单画一张图不提
    #[test]
    fn a_must_goes_where_it_is_filmed() {
        let shot = |i: i64, t: &str| json!({"id": format!("h{i}"), "scene_id": "S1", "title": "", "start_ms": i * 4000, "end_ms": i * 4000 + 4000, "action": t});
        let mut d = made(json!({"duration_ms": 24000, "video_type": "visit", "checks": {"visit": ["门头", "后厨", "试吃", "保留现场声"]}, "scenes": [{"id": "S1", "title": "一", "end_ms": 24000}], "shots": [shot(0, "推门进店，抬头看招牌"), shot(1, "老板在案板前切肉"), shot(2, "坐下"), shot(3, "夹起一筷子面"), shot(4, "点头"), shot(5, "走出来")]}));
        let of = |d: &Doc, l: &[usize]| { let ids: Vec<String> = l.iter().map(|i| d.shots[*i].id.clone()).collect(); let t = part(d, &ids, l[0] as i64 * 4000, l[l.len() - 1] as i64 * 4000 + 4000); t.lines().find_map(|x| x.strip_prefix("必须拍到：")).unwrap_or("").to_string() };
        assert_eq!([of(&d, &[0, 1]), of(&d, &[2]), of(&d, &[3, 4]), of(&d, &[0, 1, 2, 3, 4, 5])], ["门头、后厨、保留现场声", "保留现场声", "试吃、保留现场声", "门头、后厨、试吃、保留现场声"]);
        d.shots[3].action = "把碗放下".into(); assert_eq!((of(&d, &[3]), of(&d, &[4])), ("保留现场声".into(), "试吃、保留现场声".into())); assert!(!frame(&d, 0).contains("后厨") && !frame(&d, 0).contains("试吃"));
    }
    /// 换了样子落在写到那件事的那一镜：之前还是原来的，之后才是变了的
    #[test]
    fn a_change_shows_from_the_shot_that_tells_it() {
        let shot = |i: i64, sc: &str, t: &str| json!({"id": format!("h{i}"), "scene_id": sc, "title": "", "start_ms": i * 4000, "end_ms": i * 4000 + 4000, "actors": ["C1"], "action": t});
        let mut d = made(json!({"duration_ms": 20000, "actors": [{"id": "C1", "name": "林川"}], "scenes": [{"id": "S1", "title": "一"}, {"id": "S2", "title": "二", "changes": [{"actor_id": "C1", "before": "还抱着希望", "event": "看见码头已经空了", "after": "垂头丧气"}]}, {"id": "S3", "title": "三"}],
            "shots": [shot(0, "S1", "赶路"), shot(1, "S2", "跑下台阶"), shot(2, "S2", "停住，看见码头空了"), shot(3, "S2", "站在雨里"), shot(4, "S3", "往回走")]}));
        assert_eq!((0..5).map(|i| mood(&d, "C1", i)).collect::<Vec<_>>(), ["还抱着希望", "还抱着希望", "还抱着希望；看见码头已经空了之后，垂头丧气", "垂头丧气", "垂头丧气"]); d.shots[2].action = "停住".into(); assert_eq!(mood(&d, "C1", 1), "还抱着希望；看见码头已经空了之后，垂头丧气");
    }
    /// 拆镜的刀口不落在一句话中间；没有台词的照旧平均切；一句话比一段还长，只好平均切
    #[test]
    fn a_cut_never_lands_in_a_sentence() {
        assert_eq!(cuts(24_000, 15_000, &[]), [12_000, 12_000]); assert_eq!(cuts(31_000, 15_000, &[]), split(31_000, &[1, 1, 1])); assert_eq!(cuts(24_000, 15_000, &[(10_000, 13_000)]), [13_000, 11_000]); assert_eq!(cuts(24_000, 15_000, &[(2000, 11_500), (11_500, 14_000)]), [11_500, 12_500]);
        assert_eq!(cuts(20_000, 10_000, &[(9000, 12_000)]).len(), 3); assert_eq!(cuts(20_000, 5000, &[(1000, 19_000)]), [5000; 4]);
        for (len, max, busy) in [(20_000, 10_000, vec![(9000, 12_000)]), (45_000, 15_000, vec![(14_000, 16_000), (29_000, 31_500)]), (180_000, 5000, (0..60).map(|i| (i * 3000 + 100, i * 3000 + 2900)).collect())] { let l = cuts(len, max, &busy); assert_eq!(l.iter().sum::<i64>(), len); let mut t = 0; for x in &l { assert!((1000..=max).contains(x), "{l:?}"); t += x; assert!(!busy.iter().any(|b| b.0 < t && t < b.1), "{t} {l:?}") } }
        let empty = film(360_000).shots; let l: Vec<&Shot> = empty.iter().filter(|s| s.action.contains("空镜")).collect(); assert!(!l.is_empty() && l.iter().all(|s| s.actors.is_empty()) && empty.iter().all(|s| !s.actors.is_empty() || s.action.contains("空镜")));
        let mut d = film(24_000); d.shots.truncate(1); d.shots[0].end_ms = 24_000; d.lines = vec![Line { id: "D1".into(), actor_id: "C01".into(), text: "你听我说完再走".into(), start_ms: 10_000, end_ms: 13_000, ..Default::default() }]; let l = cap(&d, d.shots.clone(), 15_000); assert_eq!(l.iter().map(|s| (s.start_ms, s.end_ms)).collect::<Vec<_>>(), [(0, 13_000), (13_000, 24_000)]);
    }
    /// 贴进来的台词放到喊它的那一镜：动作清单里写着原句的跟动作，分镜里写着的跟分镜，都没有就按原文先后；挪过的不动，两句不叠
    #[test]
    fn pasted_lines_go_where_they_are_said() {
        let raw = "第一幕他推门进来。阿禾说：你怎么才来。第二幕两人坐下。林川说：路上堵车。最后一幕，雨停了，阿禾又说：走吧。"; let at = |q: &str| raw.find(q).map(|p| raw[..p].chars().count()).unwrap();
        let mut d = made(json!({"duration_ms": 30000, "raw": [{"id": "R1", "text": raw}], "actors": [{"id": "C1", "name": "林川"}, {"id": "C2", "name": "阿禾"}], "parse": (["你怎么才来", "路上堵车", "走吧"].iter().enumerate().map(|(i, q)| json!({"id": format!("P{i}"), "raw_id": "R1", "quote": q, "start": at(q), "end": at(q) + q.chars().count()})).collect::<Vec<_>>()),
            "lines": (["你怎么才来", "路上堵车", "走吧"].iter().enumerate().map(|(i, q)| json!({"id": format!("D{i}"), "actor_id": "C1", "text": q, "start_ms": 0, "end_ms": 2000, "from": format!("paste:P{i}")})).collect::<Vec<_>>()),
            "shots": [{"id": "h0", "start_ms": 0, "end_ms": 10000, "action": "推门进来"}, {"id": "h1", "start_ms": 10000, "end_ms": 20000, "action": "两人坐下，林川说：路上堵车"}, {"id": "h2", "start_ms": 20000, "end_ms": 30000, "action": "雨停了"}]}));
        let mut e = d.clone(); seat(&mut d); let of = |d: &Doc| d.lines.iter().map(|l| d.shots.iter().position(|s| s.start_ms <= l.start_ms && l.end_ms <= s.end_ms)).collect::<Vec<_>>(); assert_eq!(of(&d), [Some(0), Some(1), Some(2)], "{:?}", d.lines); let was = d.lines.clone(); seat(&mut d); assert_eq!(d.lines, was);
        // 有动作清单的跟动作走
        e.events = [("推门，阿禾说：你怎么才来", 12_000), ("路上堵车，走吧", 15_000)].map(|(q, n)| Event { id: q.into(), text: q.into(), quote: q.into(), at_ms: -1, est_ms: n, ..Default::default() }).into(); let t = schedule(&e.events, 30_000).0; seat(&mut e); assert!(e.lines[0].start_ms > 0 && e.lines[0].end_ms <= t[0].1 && e.lines[1].start_ms == t[1].0 && e.lines[2].start_ms >= e.lines[1].end_ms, "{:?}", e.lines);
        // 没排分镜的先不放；手动记的、挪过的不动
        let mut n = d.clone(); n.shots.clear(); n.lines[0].start_ms = 0; n.lines[0].end_ms = 2000; let was = n.lines.clone(); seat(&mut n); assert_eq!(n.lines, was); n = d.clone(); n.lines[1].from = String::new(); n.lines[1].start_ms = 0; n.lines[1].end_ms = 2000; let was = n.lines.clone(); seat(&mut n); assert_eq!(n.lines, was);
    }
    /// 对齐片长：台词跟着自己那一镜，变短的往前让，不会说到下一镜去
    /// 一场里一镜都没有：检查里说出来，点一下能去掉
    #[test]
    fn a_scene_without_shots_is_pointed_out() {
        let mut d = film(30000); assert!(check(&d).iter().all(|i| !i.id.starts_with("empty-"))); d.scenes.push(Scene { id: "S09".into(), title: "多出来的一场".into(), ..Default::default() });
        let v = check(&d); let i = v.iter().find(|i| i.id == "empty-S09").expect("说出来"); assert!(i.title.contains("多出来的一场") && i.options.len() == 1, "{} {:?}", i.title, i.options.iter().map(|o| &o.label).collect::<Vec<_>>());
        d.scenes = serde_json::from_value(i.options[0].patch["scenes"].clone()).unwrap(); assert!(check(&d).iter().all(|i| !i.id.starts_with("empty-")) && d.scenes.iter().all(|s| s.id != "S09"));
    }
    /// 故事前面加了一句再重排：画好的图和音效还在原来那句话的镜头上，新加的那一镜没有图
    #[test]
    fn pictures_and_sounds_follow_what_the_shot_shows() {
        let mut d = film(30000); d.shots[1].still = "ast_b".into(); d.shots[1].still_ok = true; d.audio.fx = vec![Sfx { id: "X1".into(), shot_id: d.shots[3].id.clone(), text: "开灯声".into(), ..Default::default() }];
        let mut new: Vec<Shot> = d.shots.iter().map(|s| Shot { still: String::new(), still_ok: false, ..s.clone() }).collect(); new.insert(0, Shot { action: "门外下着雨".into(), title: "雨".into(), ..new[0].clone() });
        let ids: Vec<String> = d.shots.iter().map(|s| s.id.clone()).chain(["S09-H99".to_string()]).collect(); for (s, id) in new.iter_mut().zip(&ids) { s.id = id.clone() }
        let v = keep_own(&d, new, true); let b = v.iter().find(|s| s.action == d.shots[1].action).unwrap(); assert_eq!((b.still.as_str(), b.still_ok, b.id.as_str()), ("ast_b", true, d.shots[2].id.as_str()));
        assert!(v[0].still.is_empty() && v[1].still.is_empty(), "{:?}", v.iter().map(|s| (&s.id, &s.still)).collect::<Vec<_>>());
        let mut n = d.clone(); n.shots = v; refx(&d, &mut n); assert_eq!(n.audio.fx[0].shot_id, n.shots.iter().find(|s| s.action == d.shots[3].action).unwrap().id);
        // 那一镜被拆开、位置又让给了别的镜头：图挂到最像的那一镜上（没确认），音效也跟过去；片长换了同样跟着走
        let mut new: Vec<Shot> = d.shots.iter().map(|s| Shot { still: String::new(), still_ok: false, ..s.clone() }).collect(); let whole = new[1].action.clone(); new[1].action = new[2].action.clone(); new[2].action = whole.chars().take(whole.chars().count().max(8) - 2).collect(); let half = new[2].action.clone();
        d.audio.fx[0].shot_id = d.shots[1].id.clone(); let v = keep_own(&d, new, true); let got = v.iter().find(|s| s.action == half).unwrap().clone(); assert_eq!((got.still.as_str(), got.still_ok), ("ast_b", false), "{:?}", v.iter().map(|s| (&s.id, &s.action, &s.still)).collect::<Vec<_>>());
        let mut n = d.clone(); n.shots = v; refx(&d, &mut n); assert_eq!(n.audio.fx[0].shot_id, got.id); assert!(check(&n).iter().all(|i| i.kind != "fx"));
        // 挂的那一镜没了、也没有像的：检查里说出来，点一下能去掉
        let mut n = d.clone(); n.audio.fx[0].shot_id = "S09-H77".into(); let i = check(&n).into_iter().find(|i| i.kind == "fx").expect("说出来"); assert!(i.title.contains("开灯声")); n.audio = serde_json::from_value(i.options[0].patch["audio"].clone()).unwrap(); assert!(n.audio.fx.is_empty() && check(&n).iter().all(|i| i.kind != "fx"));
        // 内容改写了的那一镜，图照旧按编号留着，标成没确认
        let mut new: Vec<Shot> = d.shots.iter().map(|s| Shot { still: String::new(), still_ok: false, ..s.clone() }).collect(); new[1].action = format!("{}，换了个说法", new[1].action); let v = keep_own(&d, new, true); assert_eq!((v[1].still.as_str(), v[1].still_ok), ("ast_b", false));
    }
    /// 镜头全锁住以后改片长：照样排得出来，锁住的一镜不动；对不上片长的，检查里给出办法
    #[test]
    fn every_shot_locked_then_a_new_length() {
        let mut d = film(30000); for s in &mut d.shots { s.locked = true } let was = d.shots.clone();
        for ms in [60000, 12000, 30000] { let n = resized(&d, ms); for o in &was { let s = n.shots.iter().find(|s| s.id == o.id).expect("锁住的镜头还在"); assert_eq!((s.end_ms - s.start_ms, &s.action), (o.end_ms - o.start_ms, &o.action)) }
            let v = check(&n); let t = v.iter().find(|i| i.id == "timeline"); assert_eq!(t.is_some(), ms != 30000, "{ms}: {:?}", v.iter().map(|i| &i.title).collect::<Vec<_>>()); if let Some(t) = t { assert!(t.title.contains("分镜合计 30 秒") && t.options.len() == 2, "{} {:?}", t.title, t.options.iter().map(|o| &o.label).collect::<Vec<_>>()) } }
        // 锁哪几镜、改过哪几镜、换成多长，都排得出来，检查也算得完
        let base = film(30000); for mask in 0u32..(1 << base.shots.len().min(6)) { let mut d = base.clone(); for (k, s) in d.shots.iter_mut().enumerate() { if mask >> k & 1 == 1 { if k % 2 == 0 { s.locked = true } else { s.edited = true } } }
            for ms in [6000, 12000, 31000, 46000, 90000] { let n = resized(&d, ms); assert!(n.shots.iter().all(|s| s.end_ms > s.start_ms), "{mask} {ms}"); let _ = check(&n); let mut m = d.clone(); m.duration_ms = ms; let (_, sh) = propose(&m); assert!(!sh.is_empty()) } }
    }
    /// 几十句挤在一起：同一种毛病只列 6 条，写明后面还有多少；回答不会跟着句数成倍变大
    #[test]
    fn many_faulty_lines_are_listed_a_few_at_a_time() {
        let mut d = film(30000); d.lines = (0..60).map(|k| Line { id: format!("D{k:02}"), actor_id: if k % 2 == 0 { "C01" } else { "C02" }.into(), text: format!("这是第{k}句话，说得不长。"), start_ms: 0, end_ms: 2000, ..Default::default() }).collect();
        let v = check(&d); let of = |p: &str| v.iter().filter(|i| i.id.starts_with(p)).collect::<Vec<_>>(); let over = of("line-overlap-"); assert_eq!(over.len(), 6, "{:?}", v.iter().map(|i| &i.id).collect::<Vec<_>>());
        assert!(over[5].detail.contains("后面还有 53 句也这样"), "{}", over[5].detail); assert!(!over[4].detail.contains("后面还有")); assert!(over.iter().all(|i| !i.options.is_empty()));
        assert!(serde_json::to_string(&v).unwrap().len() < 1_000_000, "{}", serde_json::to_string(&v).unwrap().len()); // 不限的时候这 60 句是 5 兆多
        // 不到 6 条的照旧一条不少
        d.lines.truncate(4); let v = check(&d); assert_eq!(v.iter().filter(|i| i.id.starts_with("line-overlap-")).count(), 3); assert!(v.iter().all(|i| !i.detail.contains("后面还有")));
    }
    #[test]
    fn lines_stay_in_their_shot_when_it_shrinks() {
        let line = |id: &str, a: i64, z: i64| Line { id: id.into(), start_ms: a, end_ms: z, text: "话".into(), ..Default::default() }; let shot = |id: &str, a: i64, z: i64| Shot { id: id.into(), start_ms: a, end_ms: z, ..Default::default() }; let mut d = Doc::blank(); d.shots = vec![shot("a", 0, 10_000), shot("b", 10_000, 20_000)];
        let go = |d: &Doc, a: i64, b: i64| along(d, &[shot("a", 0, a), shot("b", a, a + b)])["lines"].as_array().unwrap().iter().map(|l| (l["start_ms"].as_i64().unwrap(), l["end_ms"].as_i64().unwrap())).collect::<Vec<_>>();
        d.lines = vec![line("1", 1000, 3000), line("2", 7000, 9000), line("3", 14_000, 16_000)]; assert_eq!(go(&d, 5000, 5000), [(500, 2500), (3000, 5000), (7000, 9000)]); assert_eq!(go(&d, 10_000, 20_000), [(1000, 3000), (7000, 9000), (18_000, 20_000)]); assert_eq!(go(&d, 4000, 5000), [(0, 2000), (2000, 4000), (6000, 8000)]);
        assert_eq!(go(&d, 3000, 5000)[..2], [(0, 2000), (2000, 4000)]); assert_eq!(go(&d, 1500, 5000)[..2], [(100, 2100), (1000, 3000)]); d.lines.truncate(1); assert_eq!(go(&d, 1500, 5000), [(0, 2000)]);
    }
    /// 说不完的一句拆成两句：后半句放在下一镜开头，那一镜里的话往后让；让不开、断不开、自己录的，都不提这一条
    #[test]
    fn a_long_line_moves_its_second_half() {
        let shot = |id: &str, a: i64, z: i64| Shot { id: id.into(), start_ms: a, end_ms: z, ..Default::default() }; let line = |id: &str, a: i64, z: i64, t: &str| Line { id: id.into(), start_ms: a, end_ms: z, text: t.into(), locked: true, ..Default::default() }; let mut d = Doc::blank(); d.duration_ms = 16_000; d.shots = vec![shot("a", 0, 4000), shot("b", 4000, 12_000), shot("c", 12_000, 16_000)];
        let half = |d: &Doc| { let mut v = vec![]; line_issues(d, &mut v); v.iter().find(|i| i.id == "line-1").unwrap().options.iter().find(|o| o.label == "后半句放到下一镜").map(|o| o.patch["lines"].as_array().unwrap().iter().map(|l| (l["text"].as_str().unwrap().to_string(), l["start_ms"].as_i64().unwrap(), l["end_ms"].as_i64().unwrap())).collect::<Vec<_>>()) };
        let is = |l: &[(&str, i64, i64)]| Some(l.iter().map(|x| (x.0.to_string(), x.1, x.2)).collect::<Vec<_>>());
        d.lines = vec![line("1", 1000, 3000, "船已经开走了，我们明天再来吧。"), line("2", 5000, 7000, "好。"), line("3", 13_000, 14_000, "走。")]; assert_eq!(half(&d), is(&[("船已经开走了，", 1000, 3000), ("好。", 6250, 8250), ("走。", 13_000, 14_000), ("我们明天再来吧。", 4000, 6250)]));
        d.lines[0].locked = false; assert_eq!(half(&d).unwrap()[0].0, "船已经开走了。"); d.lines[1].end_ms = 11_900; assert_eq!(half(&d), None); d.lines[1].end_ms = 7000; d.lines[0].text = "船已经开走了我们明天再来吧；".into(); assert_eq!(half(&d), None);
        d.lines[0].text = "船已经开走了，我们明天再来吧。".into(); d.lines[0].original_voice = true; d.lines[0].audio_ms = 5000; assert_eq!(half(&d), None);
    }
    #[test]
    fn a_still_is_one_picture_not_a_storyboard() {
        let mut d = film(45000); d.lines = vec![Line { id: "D01".into(), actor_id: "C01".into(), text: "船开了。".into(), start_ms: 1000, end_ms: 2000, ..Default::default() }]; d.shots[0].sound = "雨声".into(); d.shots[0].camera = "低机位跟拍".into(); d.shots[0].light = "冷蓝雨雾".into(); d.shots[1].state_in = "双手扶住栏杆".into();
        let (one, two) = (frame(&d, 0), frame(&d, 1)); for x in ["秒", "切镜", "声音", "雨声", "接下一镜", "入场状态", "船开了", "拍一部"] { assert!(!one.contains(x) && !two.contains(x), "{x}\n{one}\n{two}") }
        for x in ["横屏 16:9", "这一个瞬间", "林川", "机位和景别：低机位跟拍。", "光线：冷蓝雨雾。"] { assert!(one.contains(x), "{x}\n{one}") } assert!(two.contains("开头的样子：双手扶住栏杆。"));
        let v = prompts(&d).0[0].single.clone(); for x in ["拍一部 6 秒的", "镜头：低机位跟拍。", "光线：冷蓝雨雾。", "说：“船开了。”", "声音：雨声。"] { assert!(v.contains(x), "{x}\n{v}") } assert!(!v.contains("接下一镜") && prompts(&d).0.last().unwrap().single.contains("结尾：画面收住。"), "{v}");
        d.shots[0].prompt = "他把票攥在手里".into(); assert!(frame(&d, 0).ends_with("他把票攥在手里"));
        // 参考图发不出去的时候也认得出是谁；两个人的话分得开；镜名不从词中间截断
        d.shots[1].actors = vec!["C01".into(), "C02".into()]; d.actors[0].relation = "哥哥".into(); d.actors[0].features = "短发，二十多岁。".into(); d.actors[0].looks = vec![Look { id: "L1".into(), desc: "藏蓝雨衣".into(), ..Default::default() }]; d.actors[0].wear = vec![Wear { look_id: "L1".into(), scope: "all".into(), ..Default::default() }]; d.actors[1].features = "黑色长发".into(); d.scenes[0].changes = vec![Change { actor_id: "C01".into(), before: "着急".into(), event: "看见空码头".into(), after: "发愣".into(), ..Default::default() }];
        let t = frame(&d, 1); for x in ["人物：林川（哥哥，短发，二十多岁）。", "出镜：林川（藏蓝雨衣），此时着急；看见空码头之后，发愣；阿禾（黑色长发）。"] { assert!(t.contains(x), "{x}\n{t}") }
        assert_eq!([short("角色A劈下红色刀芒，占据画面", 8), short("他从人群里挤过来抓住她的手腕不放", 8)], ["角色A劈下红色刀芒", "他从人群里挤过来…"]);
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
    /// 法则（镜头惯性、招招到位）管的是整场怎么拍：留在场上，不分到哪一镜；这一场的每一段都带着，只说一遍。招式照旧落到镜头上
    #[test]
    fn rules_stay_on_the_scene() {
        let mut d = film(180000); let (inertia, solid, elbow) = (lexicon::pick("镜头惯性"), lexicon::pick("招招到位"), lexicon::pick("肘击截停")); assert!(inertia.id.starts_with("cam.rule.") && solid.id.starts_with("fight.rule.") && elbow.id.starts_with("fight.close."), "{} {} {}", inertia.id, solid.id, elbow.id);
        let sid = d.scenes[1].id.clone(); d.scenes[1].picks = vec![inertia.clone(), solid.clone(), elbow.clone()]; let n = settle(&d); let mine: Vec<&Shot> = n.shots.iter().filter(|s| s.scene_id == sid).collect(); assert!(!mine.is_empty());
        assert_eq!(n.scenes[1].picks.iter().map(|p| p.id.as_str()).collect::<Vec<_>>(), [inertia.id.as_str(), solid.id.as_str()]); assert!(mine.iter().all(|s| s.picks.iter().all(|p| !p.id.contains(".rule."))) && mine.iter().filter(|s| s.picks.iter().any(|p| p.id == elbow.id)).count() == 1);
        let ids: Vec<String> = mine.iter().map(|s| s.id.clone()).collect(); let t = part(&d, &ids, mine[0].start_ms, mine.last().unwrap().end_ms); assert_eq!((t.matches("运镜法则：").count(), t.matches("打斗法则：").count()), (1, 1), "{t}"); assert!(t.contains(inertia.text.trim().trim_end_matches('。')) && t.contains(solid.text.trim().trim_end_matches('。')), "{t}");
        // 别的场没有选法则：那一段里不出现
        let other: Vec<String> = n.shots.iter().filter(|s| s.scene_id != sid).map(|s| s.id.clone()).take(1).collect(); let o = n.shots.iter().find(|s| s.id == other[0]).unwrap(); assert!(!part(&d, &other, o.start_ms, o.end_ms).contains("法则："));
    }
    #[test]
    fn c3_recognition_from_scene_four() {
        let mut d = film(180000); d.actors[0].stance = "反派".into(); d.actors[0].traits = vec![lexicon::pick("重情")];
        d.scenes[3].changes = vec![Change { id: "X1".into(), actor_id: "C01".into(), before: "还没认出恩人".into(), event: "听到对方的声音".into(), after: "认出恩人，收招改为防守".into() }];
        let at = |id: &str| mood(&d, "C01", d.shots.iter().position(|s| s.scene_id == id).unwrap());
        assert_eq!(at("S02"), "还没认出恩人"); assert!(at("S04").contains("认出恩人")); assert_eq!(at("S06"), "认出恩人，收招改为防守");
        assert!(brief(&d).contains("立场：反派") && brief(&d).contains("重情"));
    }
    #[test]
    fn style_and_impact() {
        let mut d = film(45000); d.medium = "3d".into(); assert!(check(&d).iter().any(|i| i.id == "style-medium"));
        for s in &mut d.shots { s.actors = vec!["C01".into()] } d.shots[3].actors = vec!["C02".into()];
        let i = impact(&d, "look", "C01", ""); assert_eq!(i["review"], json!([1, 2, 3, 5, 6])); assert_eq!(i["reuse"], json!([4]));
        // 没标出镜、只在文字里写到他的那一镜也要复查
        let mut x = d.clone(); x.shots[3].actors.clear(); x.shots[3].action = "林川回过头".into(); assert_eq!(impact(&x, "look", "C01", "")["review"], json!([1, 2, 3, 4, 5, 6]));
        let a = fingerprint(&d); d.chat.push(Msg::default()); assert_eq!(a, fingerprint(&d)); d.shots[0].action = "x".into(); assert_ne!(a, fingerprint(&d));
    }
    /// 把镜头对齐到片长：场次、台词跟着自己那一镜走；说的是第几镜，编号不给人看
    #[test] fn aligning_takes_the_lines_along() {
        let mut d = film(45000); let at = d.shots[2].start_ms; d.lines = vec![Line { id: "D01".into(), actor_id: "C01".into(), text: "船开了。".into(), start_ms: at + 1000, end_ms: at + 2500, ..Default::default() }]; for s in &mut d.shots[2..] { s.start_ms += 5000; s.end_ms += 5000 } d.lines[0].start_ms += 5000; d.lines[0].end_ms += 5000;
        let i = check(&d).into_iter().find(|i| i.id == "timeline").unwrap(); assert!(i.detail.starts_with("第 3 镜“") && !i.detail.contains(&d.shots[2].id), "{}", i.detail);
        for (k, len) in [(0, 45000), (1, 45000)] { let mut n = serde_json::to_value(&d).unwrap(); for (f, v) in i.options[k].patch.as_object().unwrap() { n[f] = v.clone() } let n = Doc::from_value(n).unwrap(); assert_eq!(n.shots.last().unwrap().end_ms, len); assert_eq!((n.shots[2].start_ms + 1000, n.lines[0].end_ms - n.lines[0].start_ms), (n.lines[0].start_ms, 1500)); assert_eq!(n.scenes.last().unwrap().end_ms, len); assert!(!check(&n).iter().any(|i| i.id == "timeline")) }
    }
    /// 写分镜的这会儿画好的图不算改了内容，也不会跟着旧镜头一起丢；镜头换了内容，图还在，只是要再确认一次
    #[test] fn pictures_made_meanwhile_stay() {
        let shot = |id: &str, act: &str| Shot { id: id.into(), action: act.into(), end_ms: 1000, ..Default::default() }; let mut old = Doc::blank(); old.shots = vec![shot("a", "他走过来"), shot("b", "他坐下"), shot("c", "他站起来")]; old.shots[2].still = "had".into(); old.scenes = vec![Scene { id: "S1".into(), ..Default::default() }];
        let mut cur = old.clone(); cur.shots[0].still = "new".into(); cur.shots[0].still_ok = true; cur.shots[1].still = "too".into(); cur.shots[1].still_ok = true; cur.scenes[0].place.asset = "place".into(); assert!(same_story(&old, &cur)); let mut other = cur.clone(); other.shots[0].action = "他跑过来".into(); assert!(!same_story(&old, &other));
        let (mut scenes, mut shots) = (old.scenes.clone(), old.shots.clone()); shots[1].action = "他躺下".into(); shots.push(shot("d", "天亮了")); rehang(&old, &cur, &mut scenes, &mut shots); assert_eq!(shots.iter().map(|s| (s.still.as_str(), s.still_ok)).collect::<Vec<_>>(), [("new", true), ("too", false), ("had", false), ("", false)]); assert_eq!(scenes[0].place.asset, "place");
    }
}
