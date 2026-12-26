//! 台词时长（PPT 37–39 页）：先按语言估算，试听或录音后用实测时长。
use crate::doc::{Doc, Line};
use serde::Serialize;

#[derive(Serialize, Debug, Clone)]
pub struct Estimate { pub units: usize, pub unit: &'static str, pub rate: f64, pub ms: i64, pub window_ms: i64, pub over_ms: i64, pub measured: bool, pub calibrated: bool, pub lang: String, pub fits_units: usize }

/// 整数的中文读法有几个字
fn zh_number(n: u64) -> usize {
    if n < 10 { return 1 }
    if n >= 100_000_000 { return zh_number(n / 100_000_000) + 1 + if n % 100_000_000 > 0 { zh_number(n % 100_000_000) + (n % 100_000_000 < 10_000_000) as usize } else { 0 } }
    if n >= 10_000 { return zh_number(n / 10_000) + 1 + if n % 10_000 > 0 { zh_number(n % 10_000) + (n % 10_000 < 1000) as usize } else { 0 } }
    let d = [n / 1000, n / 100 % 10, n / 10 % 10, n % 10];
    let (mut c, mut started, mut gap) = (0, false, false);
    for (i, x) in d.iter().enumerate() {
        if *x == 0 { gap = started; continue }
        if gap { c += 1; gap = false }
        c += if i == 3 { 1 } else if i == 2 && *x == 1 && !started { 1 } else { 2 };
        started = true;
    }
    c
}
fn en_number(n: u64) -> usize {
    match n {
        0..=20 => 1,
        21..=99 => if n % 10 == 0 { 1 } else { 2 },
        100..=999 => 2 + if n % 100 > 0 { en_number(n % 100) } else { 0 },
        _ => en_number(n / 1000) + 1 + if n % 1000 > 0 { en_number(n % 1000) } else { 0 },
    }
}
fn is_han(c: char) -> bool { matches!(c, '\u{4e00}'..='\u{9fff}' | '\u{3400}'..='\u{4dbf}' | '々') }

pub fn units(text: &str, lang: &str) -> (usize, &'static str) {
    // 先切成：数字串、拉丁词、其他单字
    let (mut han, mut kana, mut words, mut digits_zh, mut digits_en) = (0, 0, 0, 0, 0);
    let cs: Vec<char> = text.chars().collect();
    let mut i = 0;
    while i < cs.len() {
        let c = cs[i];
        if c.is_ascii_digit() {
            let s = i;
            while i < cs.len() && cs[i].is_ascii_digit() { i += 1 }
            let run: String = cs[s..i].iter().collect();
            let n: u64 = run.parse().unwrap_or(0);
            // 年份和很长的号码逐位读
            digits_zh += if run.len() > 9 || (run.len() == 4 && cs.get(i) == Some(&'年')) || run.starts_with('0') { run.len() } else { zh_number(n) };
            digits_en += if run.len() > 9 { run.len() } else { en_number(n) };
            continue;
        }
        if c.is_alphabetic() && c.is_ascii() {
            let s = i;
            while i < cs.len() && (cs[i].is_ascii_alphabetic() || cs[i] == '\'' || cs[i] == '’' || cs[i] == '-') { i += 1 }
            let w: String = cs[s..i].iter().collect();
            words += if w.len() > 1 && w.len() <= 5 && w.chars().all(|c| c.is_ascii_uppercase()) { w.len() } else { 1 };
            continue;
        }
        if is_han(c) { han += 1 }
        else if matches!(c, '\u{3041}'..='\u{30ff}') && !matches!(c, 'ゃ' | 'ゅ' | 'ょ' | 'ャ' | 'ュ' | 'ョ' | 'ぁ' | 'ぃ' | 'ぅ' | 'ぇ' | 'ぉ' | 'ァ' | 'ィ' | 'ゥ' | 'ェ' | 'ォ' | 'ゎ' | '・' | '゠') { kana += 1 }
        i += 1;
    }
    match lang {
        "en" => (words + digits_en + han, "词"),
        // 汉字读音未知时按平均两拍估算；写成假名会更准
        "ja" => (kana + han * 2 + digits_zh * 2 + words * 3, "拍"),
        _ => (han + kana + digits_zh + words * 2, "字"),
    }
}
fn base_rate(lang: &str) -> f64 { match lang { "en" => 2.5, "ja" => 8.0, _ => 4.0 } }
pub fn is_dialect(lang: &str) -> bool { matches!(lang, "zh-shandong" | "zh-dongbei" | "zh-sichuan" | "yue") }
pub fn speed_of(s: &str) -> f64 { match s { "slow" => 0.8, "fast" => 1.2, _ => 1.0 } }
/// 这一句用谁的音色：单句 > 角色 > 旁白
pub fn voice_of<'a>(d: &'a Doc, l: &'a Line) -> &'a str { if !l.voice.is_empty() { return &l.voice } if l.actor_id == "narrator" { return &d.language.voice } d.actor(&l.actor_id).map(|a| a.voice.as_str()).unwrap_or("") }
/// 录音或试听对应的是哪一版原句；改字、换语言或语速后旧时长作废
pub fn audio_key(d: &Doc, l: &Line) -> String { format!("{}|{}|{}|{}|{}", l.text.trim(), d.lang_of(l), l.speed, l.tone, voice_of(d, l)) }
pub const PAUSE_MS: i64 = 500;

pub fn estimate(d: &Doc, l: &Line) -> Estimate {
    let lang = d.lang_of(l);
    let (n, unit) = units(&l.text, &lang);
    let cal = d.language.rates.get(&lang).copied().filter(|r| *r > 0.3 && *r < 20.0);
    let rate = cal.unwrap_or_else(|| base_rate(&lang)) * speed_of(&l.speed);
    let window_ms = (l.end_ms - l.start_ms).max(0);
    let measured = l.audio_ms > 0 && (l.audio_for == audio_key(d, l) || l.original_voice);
    let ms = if measured { l.audio_ms } else if n == 0 { 0 } else { (n as f64 / rate * 1000.0).round() as i64 + PAUSE_MS };
    Estimate { units: n, unit, rate, ms, window_ms, over_ms: (ms - window_ms).max(0), measured, calibrated: cal.is_some() || !is_dialect(&lang), lang, fits_units: ((window_ms - PAUSE_MS).max(0) as f64 / 1000.0 * rate + 1e-6).floor() as usize }
}

/// 一句话从哪儿断成两句：断在前半放得下的最后一处停顿，都放不下就断在第一处。两边都得有字，光剩标点的不算
pub fn halve(text: &str, max: usize, lang: &str) -> Option<(String, String)> {
    let said = |t: &str| t.chars().any(char::is_alphanumeric); let digit = |c: Option<char>| c.is_some_and(|c| c.is_ascii_digit());
    let cuts: Vec<(usize, usize)> = text.char_indices().filter(|(p, c)| "，,；;。！？!?…".contains(*c) && !(*c == ',' && digit(text[..*p].chars().last()) && digit(text[p + 1..].chars().next()))).map(|(p, _)| (p, p + text[p..].chars().take_while(|c| "，,；;。！？!?…”’」』）)".contains(*c)).map(char::len_utf8).sum::<usize>())).filter(|(p, z)| said(&text[..*p]) && said(&text[*z..])).collect();
    let (_, z) = *cuts.iter().rev().find(|c| units(&text[..c.0], lang).0 <= max).or(cuts.first())?;
    Some((text[..z].trim().to_string(), text[z..].trim().to_string()))
}

/// 规则版精简建议：只删口头填充词、或取能独立成句的分句。没有合适的就返回空，不硬改。
pub fn shorten(text: &str, max: usize, lang: &str) -> Vec<String> {
    let mut out: Vec<String> = vec![];
    let mut add = |s: String| { let s = s.trim().to_string(); let n = units(&s, lang).0; if n >= 2 && n <= max && s != text.trim() && !out.contains(&s) { out.push(s) } };
    let end = text.trim().chars().last().filter(|c| "。！？!?".contains(*c)).unwrap_or('。');
    let mut t = text.trim().to_string();
    for f in ["其实", "刚刚", "真的", "那个", "这个", "就是", "已经", "然后", "非常", "一直", "呢", "啊", "嘛", "吧", "我觉得", "我以为", "还以为"] {
        if let Some(p) = t.find(f) { t.replace_range(p..p + f.len(), ""); add(t.clone()) }
    }
    for c in text.split(['，', '。', '！', '？', ',', '!', '?', '；']) { if units(c, lang).0 >= 3 { add(format!("{}{end}", c.trim())) } }
    out.sort_by_key(|s| std::cmp::Reverse(units(s, lang).0));
    out.truncate(3);
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    fn line(t: &str, lang: &str, win: i64) -> Line { Line { text: t.into(), lang: lang.into(), end_ms: win, ..Default::default() } }
    #[test]
    fn a6_eighteen_chars_in_three_seconds() {
        let d = Doc::blank();
        let e = estimate(&d, &line("我刚刚还以为你已经坐最后一班船走了呢。", "", 3000));
        assert_eq!((e.units, e.ms, e.over_ms), (18, 5000, 2000));
        let e = estimate(&d, &line("你咋还在这儿？", "", 3000));
        assert_eq!((e.units, e.ms, e.over_ms), (6, 2000, 0));
    }
    #[test]
    fn counts() {
        assert_eq!(units("100元", "zh-CN").0, 3);
        assert_eq!(units("2026年12月", "zh-CN").0, 4 + 1 + 2 + 1);
        assert_eq!(units("10005", "zh-CN").0, 4);
        assert_eq!(units("I have 25 cats.", "en").0, 5);
        assert_eq!(units("きょう、がっこう", "ja").0, 6);
        let mut d = Doc::blank();
        let e = estimate(&d, &line("看这边", "zh-sichuan", 3000));
        assert!(!e.calibrated);
        d.language.rates.insert("zh-sichuan".into(), 3.0);
        assert_eq!(estimate(&d, &line("看这边", "zh-sichuan", 3000)).ms, 1500);
    }
    #[test]
    fn measured_until_text_changes() {
        let d = Doc::blank();
        let mut l = line("哥，看这边。", "", 3000);
        l.audio_ms = 1600; l.audio_for = audio_key(&d, &l);
        assert_eq!(estimate(&d, &l).ms, 1600);
        l.text = "哥，快看这边。".into();
        assert!(!estimate(&d, &l).measured);
    }
    #[test]
    fn a_line_breaks_where_it_pauses() {
        let two = |t: &str, n: usize| halve(t, n, "zh").map(|(a, b)| format!("{a}|{b}")); let t = "今天下雨，明天也下雨，后天还是下雨，你到底去不去？";
        assert_eq!([two(t, 9), two(t, 8), two(t, 2)].map(Option::unwrap), ["今天下雨，明天也下雨，|后天还是下雨，你到底去不去？", "今天下雨，|明天也下雨，后天还是下雨，你到底去不去？", "今天下雨，|明天也下雨，后天还是下雨，你到底去不去？"]);
        for t in ["慢慢走进来；", "……我不知道", "一共1,000块", "走，……！", ""] { assert_eq!(two(t, 3), None, "{t}") }
        assert_eq!([two("你说“别走！”我就没走。", 5), two("OK, 走吧", 5)].map(Option::unwrap), ["你说“别走！”|我就没走。", "OK,|走吧"]);
    }
}
