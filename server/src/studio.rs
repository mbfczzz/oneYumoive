//! 主站和工作室之间的来往：把影片的粗剪送进剪辑台，把角色存进角色库
use crate::{app::*, doc::Doc, media};
use axum::extract::{Json, Path as P, State};
use serde_json::{Value, json};
use std::path::PathBuf;

/// 片段自带的环境声单独放，配音那几秒留空；叠化时前后两段各在一轨
const FX: [&str; 2] = ["A3", "A4"];
/// 时间轴上不和配音重叠的几段
fn gaps(from: i64, to: i64, busy: &[(i64, i64)]) -> Vec<(i64, i64)> {
    let mut v = vec![]; let mut t = from;
    for &(a, b) in busy { if b <= t || a >= to { continue } if a > t { v.push((t, a)) } t = t.max(b) }
    if t < to { v.push((t, to)) } v
}
/// 按粗剪排好的时间轴。素材是引擎登记后的信息，和片段、台词一一对应
fn clips(d: &Doc, shots: &[Value], dubs: &[(i64, Value)], music: Option<&Value>) -> Vec<Value> {
    let (at, total) = media::layout(d); let s = |ms: i64| ms as f64 / 1000.0; let id = || token(4);
    let secs = |m: &Value| (m["duration"].as_f64().unwrap_or(0.0) * 1000.0).round() as i64;
    let mut busy: Vec<(i64, i64)> = dubs.iter().map(|(t, m)| (*t, *t + secs(m))).collect(); busy.sort();
    let mut v = vec![]; let mut top = false;
    for (i, c) in d.timeline.iter().enumerate() {
        let (lap, next) = (media::lap(d, i), if i + 1 < d.timeline.len() { media::lap(d, i + 1) } else { 0 }); let was = top;
        // 叠化：前后两段放在不同的轨道上重叠，上面那段渐显或渐隐
        top = lap > 0 && !was;
        let (fi, fo) = (if top { lap } else { 0 }, if top { next } else { 0 });
        let (a, b) = (at[i], at[i] + (c.out_ms - c.in_ms)); let split = !busy.is_empty();
        v.push(json!({"id": id(), "track": if top { "V2" } else { "V1" }, "media": shots[i]["id"], "start": s(a), "in": s(c.in_ms), "out": s(c.out_ms), "fadeIn": s(fi), "fadeOut": s(fo), "volume": 1, "muted": split}));
        if split && d.audio.keep_fx && shots[i]["hasAudio"] == true { for (x, y) in gaps(a, b, &busy) { if y - x >= 80 { v.push(json!({"id": id(), "track": FX[top as usize], "media": shots[i]["id"], "start": s(x), "in": s(c.in_ms + x - a), "out": s(c.in_ms + y - a), "fadeIn": 0, "fadeOut": 0, "volume": 1, "muted": false})) } } }
    }
    for (t, m) in dubs { v.push(json!({"id": id(), "track": "A1", "media": m["id"], "start": s(*t), "in": 0, "out": s(secs(m)), "fadeIn": 0, "fadeOut": 0, "volume": 1, "muted": false})) }
    if let Some(m) = music { let len = secs(m); let mut t = 0; while len >= 500 && t < total { let n = len.min(total - t); v.push(json!({"id": id(), "track": "A2", "media": m["id"], "start": s(t), "in": 0, "out": s(n), "fadeIn": 0, "fadeOut": if t + n >= total { s(1500.min(n / 2)) } else { 0.0 }, "volume": d.audio.music_volume.clamp(0, 100) as f64 / 100.0, "muted": false})); t += n } }
    for x in media::subs(d) { if x.end_ms > x.start_ms { v.push(json!({"id": id(), "track": "T1", "media": null, "start": s(x.start_ms), "in": 0, "out": s(x.end_ms - x.start_ms), "fadeIn": 0, "fadeOut": 0, "text": {"content": x.text, "size": if d.aspect == "9:16" { 4 } else { 5 }, "position": if d.audio.sub_pos == "top" { "top" } else { "bottom" }, "color": "#ffffff", "box": true}})) } }
    v
}
/// 粗剪送进剪辑台。已经送过就先告诉页面，由用户决定接着剪还是另建一份
pub async fn to_edit(Admin(u): Admin, State(a): State<S>, P(id): P<String>, Json(b): Json<Value>) -> R {
    let d = a.project(&u, &id)?.doc; let key = format!("studio_edit:{id}"); let ipc = async |c: &str, v: Value| a.engine.ipc(&a.http, c, v, 120).await.map_err(bad);
    if b["again"] != true && let Some(e) = a.kv(&key).as_str() && let Ok(v) = a.engine.ipc(&a.http, "edits:get", json!([e]), 20).await { return Ok(Json(json!({"id": e, "had": true, "name": v["name"]}))) }
    if d.timeline.is_empty() { return Err(bad("还没有粗剪，先生成片段。")) }
    let file = |x: &str, what: &str| media::file_of(&a, x).ok_or_else(|| bad(format!("{what}的文件找不到了。")));
    let add = async |f: PathBuf, name: &str| -> R<Value> { let mut m = ipc("edits:addOutput", json!([{"file": {"path": f}, "label": name}])).await?; m["name"] = json!(name); m["label"] = json!(name); Ok(m) };
    let mut shots = vec![]; for c in &d.timeline { if c.asset.is_empty() { return Err(bad(format!("“{}”还没有画面，补齐后再送进剪辑台。", c.title))) } shots.push(add(file(&c.asset, &format!("“{}”", c.title))?, &c.title).await?) }
    let mut dubs = vec![];
    if d.audio.source != "orig" { for l in d.lines.iter().filter(|l| !l.audio.is_empty() && !(l.actor_id == "narrator" && d.language.narrator == "off")) {
        let Some(t) = d.audio.subs.iter().find(|s| s.line_id == l.id && media::pinned(s)).map(|s| s.start_ms).or(media::line_at(&d, l)) else { continue };
        dubs.push((t, add(file(&l.audio, "配音")?, &l.text.chars().take(16).collect::<String>()).await?));
    } }
    let music = if d.audio.music.is_empty() { None } else { Some(add(file(&d.audio.music, "配乐")?, "配乐").await?) };
    let list = clips(&d, &shots, &dubs, music.as_ref());
    let all: serde_json::Map<String, Value> = shots.iter().chain(dubs.iter().map(|x| &x.1)).chain(music.as_ref()).filter_map(|m| Some((m["id"].as_str()?.to_string(), m.clone()))).collect();
    let e = ipc("edits:create", json!([d.title])).await?; let eid = e["id"].as_str().unwrap_or_default().to_string();
    let format = match d.aspect.as_str() { "9:16" => "vertical", "1:1" => "square", _ => "1080p" };
    if let Err(x) = ipc("edits:save", json!([eid, {"name": d.title, "settings": {"format": format, "fps": 24}, "media": all, "clips": list}])).await { let _ = ipc("edits:delete", json!([eid])).await; return Err(x) }
    a.set_kv(&key, &json!(eid))?; Ok(Json(json!({"id": eid, "had": false, "name": d.title})))
}
/// 片子里的人物存进角色库，照片和造型图一起带过去
pub async fn to_cast(Admin(u): Admin, State(a): State<S>, P((id, actor)): P<(String, String)>) -> R {
    let d = a.project(&u, &id)?.doc; let x = d.actor(&actor).ok_or_else(gone)?.clone(); if x.name.trim().is_empty() { return Err(bad("先给这个角色起个名字。")) }
    let mut pics: Vec<PathBuf> = vec![]; for i in std::iter::once(&x.photo).chain(x.looks.iter().map(|l| &l.asset)) { if !i.is_empty() && let Some(f) = media::file_of(&a, i) && !pics.contains(&f) { pics.push(f) } }
    let look = std::iter::once(x.features.as_str()).chain(x.looks.first().map(|l| l.desc.as_str())).map(str::trim).filter(|t| !t.is_empty()).collect::<Vec<_>>().join("，");
    let ipc = async |c: &str, v: Value| a.engine.ipc(&a.http, c, v, 60).await.map_err(bad);
    let c = ipc("characters:saveOne", json!([{"name": x.name.trim(), "look": look, "manner": x.behavior, "about": x.relation}])).await?;
    if !pics.is_empty() { ipc("characters:addPictures", json!([{"id": c["id"], "files": pics}])).await?; }
    Ok(Json(json!({"id": c["id"], "pictures": pics.len()})))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::doc::{Clip, Line};
    #[test]
    fn 粗剪按叠化和配音排进剪辑台() {
        let c = |o: i64, t: &str, lap: i64| Clip { asset: "x".into(), out_ms: o, end_ms: o, transition: t.into(), overlap_ms: lap, ..Default::default() };
        let mut d = Doc::blank(); d.timeline = vec![c(4000, "cut", 0), c(4000, "dissolve", 800), c(4000, "dissolve", 800), c(4000, "cut", 0)]; d.lines = vec![Line::default()];
        let m = |i: &str, s: f64| json!({"id": i, "duration": s, "hasAudio": true});
        let v = clips(&d, &[m("a", 4.0), m("b", 4.0), m("c", 4.0), m("d", 4.0)], &[(1000, m("v", 1.5))], Some(&m("bg", 10.0)));
        let on = |t: &str| v.iter().filter(|x| x["track"] == t).cloned().collect::<Vec<_>>();
        assert_eq!(on("V1").iter().map(|x| x["start"].as_f64().unwrap()).collect::<Vec<_>>(), [0.0, 6.4, 10.4]);
        let b = &on("V2")[0]; assert_eq!((b["start"].as_f64(), b["fadeIn"].as_f64(), b["fadeOut"].as_f64()), (Some(3.2), Some(0.8), Some(0.8)));
        assert_eq!(on("A3").iter().take(2).map(|x| (x["start"].as_f64().unwrap(), x["out"].as_f64().unwrap())).collect::<Vec<_>>(), [(0.0, 1.0), (2.5, 4.0)]); assert_eq!(on("A4").len(), 1);
        assert!(on("V1").iter().all(|x| x["muted"] == true)); assert_eq!(on("A2").len(), 2); assert_eq!(on("A2")[1]["out"], 4.4);
    }
}
