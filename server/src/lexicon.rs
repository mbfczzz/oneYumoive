//! 可选词库（PPT 70–80 页）与片种、画风目录。词条编号固定；改写描述会升版本，旧项目保存着选词当时的描述。
use crate::doc::Pick;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::sync::{LazyLock, RwLock};

pub static CATALOG: LazyLock<Value> = LazyLock::new(|| serde_json::from_str(include_str!("../data/catalog.json")).expect("catalog.json"));
pub static EXTRAS: LazyLock<Value> = LazyLock::new(|| serde_json::from_str(include_str!("../data/extras.json")).expect("extras.json"));

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(default)]
pub struct Term { pub id: String, pub v: i64, pub group: String, pub cat: String, pub cat_name: String, pub name: String, pub text: String, pub aliases: Vec<String>, pub scope: String, pub conflicts: Vec<String>, pub stackable: bool, pub status: String, pub custom: bool }

pub static BUILTIN: LazyLock<Vec<Term>> = LazyLock::new(|| {
    let mut out = vec![];
    for l in include_str!("../data/lexicon.txt").lines().filter(|l| !l.starts_with('#') && !l.trim().is_empty()) {
        let p: Vec<&str> = l.split('|').collect();
        for (i, o) in p[4..].iter().enumerate() {
            let (name, text) = o.split_once('：').expect("lexicon.txt: 选项：描述");
            let id = EXTRAS["ids"][name].as_str().map(String::from).unwrap_or_else(|| format!("{}.{}.{}", p[0], p[2], i + 1));
            let aliases = EXTRAS["aliases"][name].as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default();
            out.push(Term { id, v: 1, group: p[0].into(), cat: p[2].into(), cat_name: p[3].into(), name: name.into(), text: text.into(), aliases, scope: "当前角色，当前镜头".into(), stackable: true, status: "published".into(), ..Default::default() });
        }
    }
    out
});
/// 后台发布的改写和新增词条（来自数据库），按编号覆盖内置词条
pub static OVERRIDES: LazyLock<RwLock<HashMap<String, Term>>> = LazyLock::new(Default::default);

pub fn all() -> Vec<Term> {
    let o = OVERRIDES.read().unwrap();
    let mut v: Vec<Term> = BUILTIN.iter().map(|t| o.get(&t.id).cloned().unwrap_or_else(|| t.clone())).collect();
    // 自己加的词条。整组都去掉了的（以前的“拍法”），改过、加过的也跟着不要，不然没有分类、还占着名字
    let mut extra: Vec<Term> = o.values().filter(|t| !BUILTIN.iter().any(|b| b.id == t.id) && BUILTIN.iter().any(|b| b.group == t.group)).cloned().collect();
    extra.sort_by(|a, b| a.id.cmp(&b.id));
    v.extend(extra);
    v
}
pub fn groups() -> Value {
    let mut out: Vec<Value> = vec![];
    for l in include_str!("../data/lexicon.txt").lines().filter(|l| !l.starts_with('#')) {
        let p: Vec<&str> = l.split('|').collect();
        if p.len() < 5 { continue }
        match out.iter_mut().find(|g| g["id"] == p[0]) {
            Some(g) => g["cats"].as_array_mut().unwrap().push(json!({"id": p[2], "name": p[3]})),
            None => out.push(json!({"id": p[0], "name": p[1], "cats": [{"id": p[2], "name": p[3]}]})),
        }
    }
    Value::Array(out)
}
/// 按名称或别名找词条
pub fn find(name: &str) -> Option<Term> { all().into_iter().find(|t| t.name == name || t.aliases.iter().any(|a| a == name)) }
pub fn pick(name: &str) -> Pick { find(name).map(|t| Pick { id: t.id, v: t.v, name: t.name, text: t.text, ..Default::default() }).unwrap_or_default() }
/// 在一段话里找出词库动作（含别名），同一动作只算一次；引号里的台词由调用方先遮掉
pub fn scan(text: &str) -> Vec<(Term, usize, usize)> {
    let mut hit: Vec<(Term, usize, usize)> = all().into_iter().filter(|t| t.group != "persona").filter_map(|t| {
        std::iter::once(&t.name).chain(&t.aliases).filter(|n| n.chars().count() >= 2).filter_map(|n| text.find(n.as_str()).map(|p| (p, n.len()))).min().map(|(p, n)| (t.clone(), p, n))
    }).collect();
    hit.sort_by_key(|h| h.1);
    hit
}
pub struct Clash { pub a: String, pub b: String, pub why: String, pub cut: bool }
pub fn clashes(picks: &[&Pick]) -> Vec<Clash> {
    let mut out = vec![];
    let has = |n: &str| picks.iter().any(|p| p.name == n);
    for c in EXTRAS["conflicts"].as_array().unwrap() {
        let names = |k: &str| c[k].as_array().unwrap().iter().filter_map(|x| x.as_str()).filter(|n| has(n)).map(String::from).collect::<Vec<_>>();
        for a in names("a") { for b in names("b") {
            out.push(Clash { a: a.clone(), b, why: c["why"].as_str().unwrap().into(), cut: c["kind"] == "cut" })
        } }
    }
    for key in EXTRAS["single"].as_array().unwrap().iter().filter_map(|x| x.as_str()) {
        let same: Vec<&&Pick> = picks.iter().filter(|p| p.id.starts_with(&format!("{key}."))).collect();
        if same.len() > 1 { out.push(Clash { a: same[0].name.clone(), b: same[1].name.clone(), why: "每场只能有一个主景和一个时段。".into(), cut: false }) }
    }
    // 后台给词条单独填的冲突
    for t in all().iter().filter(|t| has(&t.name)) { for c in &t.conflicts { if has(c) { out.push(Clash { a: t.name.clone(), b: c.clone(), why: format!("词库标注“{}”与“{c}”不能同时使用。", t.name), cut: false }) } } }
    out
}
/// 管理员新增或改过的画风，按编号覆盖内置的。改动很少，直接常驻内存
static STYLES: LazyLock<RwLock<Vec<&'static Value>>> = LazyLock::new(Default::default);
pub fn put_style(v: Value) { let v: &'static Value = Box::leak(Box::new(v)); let mut l = STYLES.write().unwrap(); match l.iter_mut().find(|x| x["id"] == v["id"]) { Some(x) => *x = v, None => l.push(v) } }
pub fn changed_styles() -> Vec<&'static Value> { STYLES.read().unwrap().clone() }
pub fn styles() -> Vec<&'static Value> { let own = STYLES.read().unwrap(); let base = CATALOG["styles"].as_array().unwrap(); base.iter().map(|s| own.iter().find(|x| x["id"] == s["id"]).copied().unwrap_or(s)).chain(own.iter().filter(|x| !base.iter().any(|b| b["id"] == x["id"])).copied()).collect() }
pub fn item<'a>(list: &str, id: &str) -> &'a Value {
    static NULL: Value = Value::Null; if list == "styles" && let Some(s) = STYLES.read().unwrap().iter().find(|x| x["id"] == id) { return s }
    CATALOG[list].as_array().and_then(|a| a.iter().find(|x| x["id"] == id)).unwrap_or(&NULL)
}
pub fn name_of(list: &str, id: &str) -> String { item(list, id)["name"].as_str().unwrap_or("").to_string() }
pub fn words_of(list: &str, id: &str) -> String { item(list, id)["words"].as_str().unwrap_or("").to_string() }
/// 新手版的五种视频、九种风格、五组画面提示（catalog.json 的 easy）。找不到的是空的
pub fn easy_kind(id: &str) -> &'static Value { CATALOG["easy"]["kinds"].as_array().and_then(|l| l.iter().find(|x| x["id"] == id)).unwrap_or(&Value::Null) }
pub fn easy_style(id: &str) -> &'static Value { CATALOG["easy"]["styles"].as_array().into_iter().flatten().filter_map(|g| g["list"].as_array()).flatten().find(|x| x["id"] == id).unwrap_or(&Value::Null) }
/// 新手版的风格属于哪一类：真人、2D、3D。不是新手版那几种的没有
pub fn easy_medium(id: &str) -> Option<&'static str> { CATALOG["easy"]["styles"].as_array().into_iter().flatten().find(|g| g["list"].as_array().is_some_and(|l| l.iter().any(|x| x["id"] == id))).and_then(|g| g["medium"].as_str()) }
/// 这个画面提示在哪一组
pub fn easy_group(id: &str) -> &'static str { CATALOG["easy"]["words"].as_array().into_iter().flatten().find(|g| g["list"].as_array().is_some_and(|l| l.iter().any(|x| x["id"] == id))).and_then(|g| g["id"].as_str()).unwrap_or("") }
pub fn easy_word(id: &str) -> &'static Value { CATALOG["easy"]["words"].as_array().into_iter().flatten().filter_map(|g| g["list"].as_array()).flatten().find(|x| x["id"] == id).unwrap_or(&Value::Null) }
pub fn style_fits(style: &str, medium: &str) -> bool { item("styles", style)["mediums"].as_array().is_some_and(|m| m.iter().any(|x| x == medium)) }

#[cfg(test)]
mod tests {
    use super::*;
    /// 每种呈现方式至少有两个画风可选，配图三处都在
    /// 改过、加过的词条照样在；整组去掉了的跟着不要
    #[test] fn words_of_a_group_that_is_gone_are_not_listed() {
        let t = |id: &str, group: &str, name: &str| Term { id: id.into(), v: 2, group: group.into(), cat: "x".into(), name: name.into(), status: "published".into(), ..Default::default() }; { let mut o = OVERRIDES.write().unwrap(); for x in [t("tail.shot.1", "tail", "特写旧"), t("cam.u12345678", "cam", "自己加的一条")] { o.insert(x.id.clone(), x); } }
        let l = all(); let has = |n: &str| l.iter().any(|t| t.name == n); let r = (has("特写旧"), has("自己加的一条")); { let mut o = OVERRIDES.write().unwrap(); for k in ["tail.shot.1", "cam.u12345678"] { o.remove(k); } } assert_eq!(r, (false, true));
    }
    /// 新手版：每一样都有配图，编号不重复，风格和呈现方式对得上；提示词五组各十二个
    #[test] fn the_novice_pages_have_every_picture() {
        let e = &CATALOG["easy"]; let there = |p: String| assert!(std::path::Path::new(concat!(env!("CARGO_MANIFEST_DIR"), "/../web/img")).join(&p).is_file(), "少了配图 {p}"); let mut ids = std::collections::HashSet::new();
        for l in ["entry", "plus", "master"] { there(format!("easy/lv-{l}.webp")) }
        for k in e["kinds"].as_array().unwrap() { there(format!("easy/{}.webp", k["img"].as_str().unwrap())); assert!(ids.insert(k["id"].as_str().unwrap())); assert!(CATALOG["types"].as_array().unwrap().iter().any(|t| t["id"] == k["id"]), "{k}"); let l = k["words"].as_array().unwrap(); assert!(!l.is_empty() && l.iter().all(|w| e["words"].as_array().unwrap().iter().any(|g| g["id"] == *w)), "{k}") }
        for (g, s) in e["styles"].as_array().unwrap().iter().flat_map(|g| g["list"].as_array().unwrap().iter().map(move |s| (g, s))) { there(format!("easy/{}.webp", s["img"].as_str().unwrap())); assert!(ids.insert(s["id"].as_str().unwrap())); assert!(style_fits(s["id"].as_str().unwrap(), g["medium"].as_str().unwrap()), "{s}"); assert!(!s["words"].as_str().unwrap().is_empty()) }
        for g in e["words"].as_array().unwrap() { assert_eq!(g["list"].as_array().unwrap().len(), 12); for w in g["list"].as_array().unwrap() { there(format!("term/{}.webp", w["id"].as_str().unwrap())); assert!(ids.insert(w["id"].as_str().unwrap()), "{w}"); assert!(!w["text"].as_str().unwrap().is_empty()) } }
        for f in ["faces", "places"].iter().flat_map(|k| e[*k].as_array().unwrap()) { let i = f["img"].as_str().unwrap(); there(format!("hd/{i}.jpg")); there(format!("md/{i}.webp")) }
    }
    #[test] fn every_medium_has_a_choice_of_styles() { for m in CATALOG["mediums"].as_array().unwrap() { let id = m["id"].as_str().unwrap(); assert!(styles().iter().filter(|s| style_fits(s["id"].as_str().unwrap(), id)).count() >= 2, "{id}") } for s in CATALOG["styles"].as_array().unwrap() { let n = s["img"].as_str().unwrap(); for f in [format!("../web/img/hd/{n}.jpg"), format!("../web/img/md/{n}.webp")] { assert!(std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join(&f).exists(), "{f}") } } }
    #[test]
    fn lexicon_is_complete() {
        let t = all();
        assert_eq!(t.len(), 337);
        let mut ids: Vec<_> = t.iter().map(|t| &t.id).collect();
        ids.sort(); ids.dedup();
        assert_eq!(ids.len(), 337);
        assert_eq!(find("侧闪").unwrap().id, "fight.deflect.side");
        // 故事里听得出来的天气和时间，词库里都有对应的一项；后来加的排在中间，原来那几项的编号不变（老片子里存着）
        for (n, id) in [("黎明", 1), ("清晨", 2), ("正午", 3), ("傍晚", 4), ("深夜", 5)] { assert_eq!(find(n).unwrap().id, format!("env.time.{id}")) } for (n, id) in [("暴雨", 1), ("薄雾", 2), ("阴天", 3), ("飘雪", 4), ("雨后初晴", 5)] { assert_eq!(find(n).unwrap().id, format!("env.weather.{id}")) }
        for (_, v) in crate::brief::SKY { assert!(find(v).is_some_and(|t| t.id.starts_with("env.weather.")), "{v}") } for (_, v) in crate::brief::HOUR { assert!(find(v).is_some_and(|t| t.id.starts_with("env.time.")), "{v}") }
        assert_eq!(scan("他先侧闪再侧身避让").len(), 1, "不同叫法只写一遍动作");
        for c in EXTRAS["conflicts"].as_array().unwrap() { for k in ["a", "b"] { for n in c[k].as_array().unwrap() { assert!(find(n.as_str().unwrap()).is_some(), "{n}") } } }
    }
}
