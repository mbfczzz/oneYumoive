//! ffmpeg：分镜预演、粗剪合成、混音、字幕。所有用户文字都走文件，不拼进滤镜参数。
use crate::app::App;
use crate::doc::*;
use crate::{lexicon, plan, speech};
use anyhow::{Context, Result, bail};
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use std::sync::LazyLock;
use tokio::process::Command;

static FONT: LazyLock<String> = LazyLock::new(|| std::process::Command::new("fc-match").args(["-f", "%{file}", "Noto Sans CJK SC:style=Regular"]).output().ok().map(|o| String::from_utf8_lossy(&o.stdout).into_owned()).filter(|s| !s.is_empty()).unwrap_or_else(|| "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc".into()));

pub fn size(aspect: &str, res: &str) -> (i64, i64) {
    let s = match res { "480p" => 480, "1080p" => 1080, _ => 720 };
    match aspect { "9:16" => (s, s * 16 / 9 / 2 * 2), "1:1" => (s, s), _ => ((s * 16 / 9 + 1) / 2 * 2, s) }
}
pub async fn ffmpeg(args: Vec<String>, secs: u64) -> Result<()> {
    let run = Command::new("ffmpeg").args(["-hide_banner", "-loglevel", "error", "-nostdin", "-y", "-threads", "3", "-filter_complex_threads", "2"]).args(&args).kill_on_drop(true).output();
    let o = tokio::time::timeout(std::time::Duration::from_secs(secs), run).await.context("处理超时")??;
    if !o.status.success() { let e = String::from_utf8_lossy(&o.stderr); tracing::error!("ffmpeg: {e}"); bail!("视频处理失败：{}", e.lines().last().unwrap_or("未知原因").chars().take(200).collect::<String>()) }
    Ok(())
}
/// 文件本身有毛病，再查多少遍都一样。别的错（检查的程序没跑起来、半路被系统停掉）说明不了文件好坏，过一会儿再查就是
#[derive(Debug)] struct Broken(&'static str);
impl std::fmt::Display for Broken { fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result { f.write_str(self.0) } }
impl std::error::Error for Broken {}
pub fn broken(e: &anyhow::Error) -> bool { e.downcast_ref::<Broken>().is_some() }
const UNCHECKED: &str = "服务器这会儿太忙，文件没有检查完，请再试一次。";
/// 程序自己说完了话才算数。被系统停掉的没有退出码；内存不够时它也会说打不开
fn spoke(o: &std::process::Output) -> Result<()> { if o.status.code().is_none() || !o.status.success() && String::from_utf8_lossy(&o.stderr).contains("Cannot allocate memory") { bail!(UNCHECKED) } Ok(()) }
pub async fn probe(f: &Path) -> Result<Value> {
    let o = Command::new("ffprobe").args(["-v", "error", "-protocol_whitelist", "file", "-show_entries", "format=duration,format_name:stream=codec_type,codec_name,width,height,duration:stream_side_data=rotation", "-of", "json"]).arg(f).output().await.context(UNCHECKED)?;
    spoke(&o)?; if !o.status.success() { bail!(Broken("这个文件打不开，可能已损坏或格式不支持。")) }
    let v: Value = serde_json::from_slice(&o.stdout).context(UNCHECKED)?;
    let st = v["streams"].as_array().cloned().unwrap_or_default();
    let vid = st.iter().find(|s| s["codec_type"] == "video"); let aud = st.iter().any(|s| s["codec_type"] == "audio");
    let fmt = v["format"]["format_name"].as_str().unwrap_or("");
    // 播放列表、拼接脚本这类会再去读别的文件，不接受
    if !["mov,mp4", "matroska", "jpeg", "png", "webp", "image2", "mp3", "wav", "ogg", "flac", "aac"].iter().any(|k| fmt.contains(k)) || vid.is_some_and(|s| s["width"].as_i64().unwrap_or(0) < 1) { bail!(Broken("文件内容和扩展名不符，或已经损坏。")) }
    if vid.is_none() && !aud { bail!(Broken("文件里没有画面，也没有声音。")) }
    let d: f64 = v["format"]["duration"].as_str().and_then(|s| s.parse().ok()).unwrap_or(0.0);
    // 浏览器录的 webm 文件头里没有时长：整段解码量出来
    let still = ["jpeg", "png", "webp", "image2"].iter().any(|k| fmt.contains(k));
    let d = if d > 0.0 || still { d } else { decoded(f).await? };
    if d <= 0.0 && !still { bail!(Broken("这段声音或视频是空的，请重新录制或换一个文件。")) }
    let (mut w, mut h) = (vid.map(|s| s["width"].clone()), vid.map(|s| s["height"].clone()));
    // 手机竖拍的照片和视频，文件里是横着存的，另外记着要转多少度：宽和高按看上去的算。视频记在流上，照片记在那一帧上
    let lying = match vid { Some(s) if !still => quarter(&s["side_data_list"]), Some(_) => { let o = Command::new("ffprobe").args(["-v", "error", "-protocol_whitelist", "file", "-show_entries", "frame_side_data=rotation", "-of", "json"]).arg(f).output().await.context(UNCHECKED)?; spoke(&o)?; serde_json::from_slice::<Value>(&o.stdout).is_ok_and(|v| quarter(&v["frames"][0]["side_data_list"])) } None => false };
    if lying { std::mem::swap(&mut w, &mut h) }
    Ok(json!({"ms": (d * 1000.0).round() as i64, "video": vid.is_some(), "audio": aud, "w": w, "h": h}))
}
/// 要不要转四分之一圈
fn quarter(notes: &Value) -> bool { notes.as_array().into_iter().flatten().any(|x| x["rotation"].as_f64().is_some_and(|r| (r.round() as i64).abs() % 180 == 90)) }
async fn decoded(f: &Path) -> Result<f64> {
    let o = Command::new("ffmpeg").args(["-v", "error", "-nostdin", "-protocol_whitelist", "file", "-i"]).arg(f).args(["-f", "null", "-progress", "pipe:1", "-"]).stdin(std::process::Stdio::null()).output().await.context(UNCHECKED)?; spoke(&o)?;
    Ok(String::from_utf8_lossy(&o.stdout).lines().filter_map(|l| l.strip_prefix("out_time_us=")?.parse::<f64>().ok()).fold(0.0, f64::max) / 1e6)
}
/// 素材编号对应的文件；lib: 开头的是随程序附带的参考图
pub fn file_of(a: &App, asset: &str) -> Option<PathBuf> {
    if let Some(n) = asset.strip_prefix("lib:") { let f = a.dir.join("lib").join(format!("{n}.jpg")); return (!n.contains(['/', '.']) && f.exists()).then_some(f) }
    let ext: String = a.db().query_row("SELECT ext FROM assets WHERE id=?", [asset], |r| r.get(0)).ok()?;
    let f = a.dir.join("assets").join(format!("{asset}.{ext}")); f.exists().then_some(f)
}
/// 缩略图：图片按宽度缩小，视频取开头一帧，都存成 JPEG。做过的留在 thumbs/ 里，下次直接用；做不出来返回 None，调用方照旧发原件。
/// 同时最多做两张，一页里几十张图一起来也不会把机器占满
pub async fn thumb(a: &App, id: &str, src: &Path, w: u32) -> Option<PathBuf> {
    static GATE: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(2);
    let dir = a.dir.join("thumbs"); let out = dir.join(format!("{id}_{w}.jpg")); if out.is_file() { return Some(out) }
    let ext = src.extension().and_then(|e| e.to_str()).unwrap_or("").to_lowercase(); let video = ["mp4", "mov", "webm", "m4v"].contains(&ext.as_str());
    if !video && !["png", "jpg", "jpeg", "webp"].contains(&ext.as_str()) { return None }
    let _turn = GATE.acquire().await.ok()?; if out.is_file() { return Some(out) }
    std::fs::create_dir_all(&dir).ok()?; let tmp = dir.join(format!(".{id}_{w}_{}.jpg", crate::app::token(4)));
    let mut args: Vec<String> = if video { vec!["-ss".into(), "0.1".into()] } else { vec![] };
    args.extend(["-i".into(), src.to_string_lossy().into(), "-frames:v".into(), "1".into(), "-vf".into(), format!("scale='min({w},iw)':-2:flags=lanczos"), "-q:v".into(), "4".into(), tmp.to_string_lossy().into()]);
    if ffmpeg(args, 20).await.is_err() || std::fs::rename(&tmp, &out).is_err() { let _ = std::fs::remove_file(&tmp); return None }
    Some(out)
}
/// 一段视频的小样：开头 6 秒、640 宽、不带声音。卡片上“活的封面”放的是它，不用把整段原片拉下来。做过的留在 thumbs/ 里；
/// 做不出来返回 None，调用方照旧发原件。同时只做一段
pub async fn peek(a: &App, id: &str, src: &Path) -> Option<PathBuf> {
    static GATE: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(1);
    let dir = a.dir.join("thumbs"); let out = dir.join(format!("{id}_peek.mp4")); if out.is_file() { return Some(out) }
    let ext = src.extension().and_then(|e| e.to_str()).unwrap_or("").to_lowercase(); if !["mp4", "mov", "webm", "m4v"].contains(&ext.as_str()) { return None }
    let _turn = GATE.acquire().await.ok()?; if out.is_file() { return Some(out) }
    std::fs::create_dir_all(&dir).ok()?; let tmp = dir.join(format!(".{id}_peek_{}.mp4", crate::app::token(4)));
    let args: Vec<String> = ["-t", "6", "-i", &src.to_string_lossy(), "-an", "-vf", "scale='min(640,iw)':-2:flags=bicubic", "-c:v", "libx264", "-preset", "veryfast", "-crf", "27", "-pix_fmt", "yuv420p", "-movflags", "+faststart", &tmp.to_string_lossy()].map(String::from).into();
    if ffmpeg(args, 60).await.is_err() || std::fs::rename(&tmp, &out).is_err() { let _ = std::fs::remove_file(&tmp); return None }
    Some(out)
}
/// 素材删掉时，它的缩略图和小样一起清掉
pub fn drop_thumbs(a: &App, id: &str) { for w in THUMBS { let _ = std::fs::remove_file(a.dir.join("thumbs").join(format!("{id}_{w}.jpg"))); } let _ = std::fs::remove_file(a.dir.join("thumbs").join(format!("{id}_peek.mp4"))); }
pub const THUMBS: [u32; 3] = [320, 640, 1280];
pub fn add_asset(a: &App, owner: &str, project: &str, kind: &str, name: &str, ext: &str, size: u64, meta: &Value, id: &str) -> Result<()> { a.db().execute("INSERT INTO assets VALUES(?,?,?,?,?,?,?,?,?)", rusqlite::params![id, owner, project, kind, name, ext, size as i64, meta.to_string(), crate::app::now()])?; Ok(()) }
/// 模型做好、已经查过的一个文件：放在 assets/ 里，还没有入库
pub struct Made { pub id: String, pub file: PathBuf, pub info: Value }
impl Made {
    /// 入库。和别的改动写在同一次事务里，要么都成，要么都没有
    pub fn keep(&self, db: &rusqlite::Connection, owner: &str, project: &str, kind: &str, name: &str) -> Result<()> { let ext = self.file.extension().and_then(|e| e.to_str()).unwrap_or(""); db.execute("INSERT INTO assets VALUES(?,?,?,?,?,?,?,?,?)", rusqlite::params![self.id, owner, project, kind, name, ext, self.file.metadata()?.len() as i64, self.info.to_string(), crate::app::now()])?; Ok(()) }
    pub fn drop_file(&self) { let _ = std::fs::remove_file(&self.file); }
}
/// 取回来的文件查一遍。没查成的隔一会儿再查，一共查四遍；真坏了的当场删掉。出错时第二项说明是不是文件坏了
pub async fn examine(f: &Path, ok: impl Fn(&Value) -> bool) -> Result<Value, (String, bool)> {
    let mut n = 0; let (e, bad) = loop { match probe(f).await { Ok(i) if ok(&i) => return Ok(i), Ok(_) => break ("内容和要的不一样。".to_string(), true), Err(e) if broken(&e) => break (e.to_string(), true), Err(e) if n == 3 => break (e.to_string(), false), Err(_) => { n += 1; tokio::time::sleep(std::time::Duration::from_secs(n)).await } } };
    let _ = std::fs::remove_file(f); Err((e, bad))
}
struct Tmp(PathBuf);
impl Tmp { fn new(a: &App) -> Result<Self> { let p = a.dir.join("tmp").join(crate::app::token(8)); std::fs::create_dir_all(&p)?; Ok(Tmp(p)) } fn write(&self, n: &str, s: &str) -> Result<String> { let f = self.0.join(n); std::fs::write(&f, s)?; Ok(f.to_string_lossy().into()) } }
impl Drop for Tmp { fn drop(&mut self) { let _ = std::fs::remove_dir_all(&self.0); } }

fn wrap(t: &str, n: usize) -> String { let mut o = String::new(); let mut k = 0; for c in t.chars() { if c == '\n' { k = 0; o.push(c); continue } let w = if c.is_ascii() { 1 } else { 2 }; if k + w > n { o.push('\n'); k = 0 } o.push(c); k += w } o }
/// 分镜预演：用已有的分镜图按时长排成视频，画面带“分镜预演”字样，不冒充模型生成的成片
pub async fn animatic(a: &App, d: &Doc, ids: &[String], res: &str, out: &Path) -> Result<()> {
    let t = Tmp::new(a)?; let (w, h) = size(&d.aspect, res); let font = &*FONT;
    let mut args: Vec<String> = vec![]; let mut f = String::new(); let mut n = 0;
    for (i, s) in d.shots.iter().enumerate().filter(|(_, s)| ids.contains(&s.id)) {
        let len = (s.end_ms - s.start_ms).max(100) as f64 / 1000.0;
        let img = [s.still.as_str(), d.scene(&s.scene_id).map(|x| x.place.asset.as_str()).unwrap_or("")].into_iter().filter(|x| !x.is_empty()).find_map(|x| file_of(a, x));
        let label = t.write(&format!("l{n}.txt"), &format!("分镜预演  镜头 {:02}  {}", i + 1, s.title))?;
        let fs = h.min(w) / 30;
        match &img {
            Some(p) => {
                args.extend(["-loop", "1", "-framerate", "24", "-t"].map(String::from)); args.push(format!("{len}")); args.push("-i".into()); args.push(p.to_string_lossy().into());
                let (bw, bh) = (w * 112 / 100 / 2 * 2, h * 112 / 100 / 2 * 2);
                let x = if n % 2 == 0 { format!("(iw-ow)*t/{len}") } else { format!("(iw-ow)*(1-t/{len})") };
                f += &format!("[{n}:v]scale={bw}:{bh}:force_original_aspect_ratio=increase:flags=bicubic,crop={bw}:{bh},crop={w}:{h}:x='{x}':y='(ih-oh)/2',");
            }
            None => {
                args.extend(["-f", "lavfi", "-t"].map(String::from)); args.push(format!("{len}")); args.push("-i".into()); args.push(format!("color=c=0x141414:s={w}x{h}:r=24"));
                let body = t.write(&format!("b{n}.txt"), &wrap(&s.action.chars().take(120).collect::<String>(), (w * 80 / 100 / (fs * 13 / 10) * 2) as usize))?;
                f += &format!("[{n}:v]drawtext=fontfile='{font}':textfile='{body}':expansion=none:fontcolor=white:fontsize={}:line_spacing=14:x=(w-tw)/2:y=(h-th)/2,", fs * 13 / 10);
            }
        }
        f += &format!("drawtext=fontfile='{font}':textfile='{label}':expansion=none:fontcolor=white:fontsize={fs}:box=1:boxcolor=0x000000@0.6:boxborderw=8:x={fs}:y={fs},setsar=1,fps=24,format=yuv420p,trim=duration={len},setpts=PTS-STARTPTS[v{n}];");
        n += 1;
    }
    if n == 0 { bail!("这一段没有镜头。") }
    for i in 0..n { f += &format!("[v{i}]") } f += &format!("concat=n={n}:v=1:a=0[v]");
    args.extend(["-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo", "-filter_complex"].map(String::from)); args.push(f);
    args.extend(["-map", "[v]", "-map", &format!("{n}:a"), "-shortest", "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart"].map(String::from)); args.push(out.to_string_lossy().into());
    ffmpeg(args, 900).await
}
pub async fn black_frames(f: &Path) -> String {
    let Ok(o) = Command::new("ffmpeg").args(["-hide_banner", "-nostdin", "-threads", "2", "-i"]).arg(f).args(["-vf", "scale=320:-2,blackdetect=d=0.4:pix_th=0.08", "-an", "-f", "null", "-"]).output().await else { return String::new() };
    String::from_utf8_lossy(&o.stderr).lines().filter_map(|l| l.split("black_start:").nth(1)).filter_map(|x| x.split_whitespace().next()?.parse::<f64>().ok()).map(|s| format!("{s:.1} 秒")).collect::<Vec<_>>().join("、")
}

// ---------------------------------------------------------------- 时间轴
/// 第 i 段和前一段实际重叠多久：剪短或调换后，最多取两段各自的一半，否则接不上
pub fn lap(d: &Doc, i: usize) -> i64 { if i == 0 || d.timeline[i].transition != "dissolve" { return 0 } let len = |c: &Clip| (c.out_ms - c.in_ms).max(0); d.timeline[i].overlap_ms.clamp(0, len(&d.timeline[i]).min(len(&d.timeline[i - 1])) / 2) }
/// 每个片段在成片里的起点（扣掉叠化重叠）
pub fn layout(d: &Doc) -> (Vec<i64>, i64) {
    let (mut t, mut v) = (0, vec![]);
    for (i, c) in d.timeline.iter().enumerate() { t -= lap(d, i); v.push(t); t += (c.out_ms - c.in_ms).max(0) }
    (v, t)
}
/// 分镜时间 → 成片时间；被剪掉的位置返回空
pub fn map_time(d: &Doc, ms: i64) -> Option<i64> { let (at, _) = layout(d); d.timeline.iter().zip(at).find_map(|(c, s)| { let x = ms - c.start_ms; (x >= c.in_ms && x < c.out_ms).then_some(s + x - c.in_ms) }) }
/// 这一句在成片的第几毫秒开口。开头那一点画面剪掉了、后面大半句还在的，跟着剪完的画面一起开始；大半都剪掉了的才没有
pub fn line_at(d: &Doc, l: &Line) -> Option<i64> {
    map_time(d, l.start_ms).or_else(|| { let (at, _) = layout(d); let half = ((l.end_ms - l.start_ms) / 2).max(1); d.timeline.iter().zip(at).find_map(|(c, s)| { let from = c.start_ms + c.in_ms; (c.start_ms <= l.start_ms && l.start_ms < from && c.in_ms < c.out_ms && l.end_ms - from >= half).then_some(s) }) })
}
/// 字幕按实际语音时长定起止；用户手动改过的以用户为准
pub fn subs(d: &Doc) -> Vec<Sub> {
    let mut v: Vec<Sub> = d.lines.iter().filter(|l| !l.text.trim().is_empty() && !(l.actor_id == "narrator" && d.language.narrator == "off")).filter_map(|l| {
        if let Some(s) = d.audio.subs.iter().find(|s| s.line_id == l.id) { return Some(s.clone()) }
        let e = speech::estimate(d, l); let s = if d.timeline.is_empty() { l.start_ms } else { line_at(d, l)? };
        Some(Sub { line_id: l.id.clone(), text: l.text.trim().into(), start_ms: s, end_ms: s + e.ms.max(700) })
    }).collect();
    v.sort_by_key(|s| s.start_ms); v
}
pub fn sub_issues(d: &Doc) -> Vec<Value> {
    let v = subs(d); let end = if d.timeline.is_empty() { d.duration_ms } else { layout(d).1 }; let mut o = vec![];
    let mut add = |id: &str, m: String| o.push(json!({"line_id": id, "text": m}));
    for (i, s) in v.iter().enumerate() {
        if let Some(n) = v.get(i + 1) { if n.start_ms < s.end_ms { add(&n.line_id, format!("“{}”和下一句重叠 {:.1} 秒", s.text, (s.end_ms - n.start_ms) as f64 / 1000.0)) } }
        if s.end_ms > end { add(&s.line_id, format!("“{}”超过片尾", s.text)) }
        if let Some(l) = d.lines.iter().find(|l| l.id == s.line_id) { let e = speech::estimate(d, l); if e.measured && s.end_ms - s.start_ms < e.ms - 50 { add(&s.line_id, format!("“{}”在角色说完之前就消失了", s.text)) } }
        let max = if d.aspect == "16:9" { 40 } else { 24 }; if s.text.chars().count() > max && !s.text.contains('\n') { add(&s.line_id, format!("“{}…”太长，建议断行", s.text.chars().take(8).collect::<String>())) }
    }
    if !d.timeline.is_empty() { for l in d.lines.iter().filter(|l| !l.text.trim().is_empty() && !(l.actor_id == "narrator" && d.language.narrator == "off")) { if line_at(d, l).is_none() { add(&l.id, format!("“{}”所在的画面被剪掉了", l.text)) } } }
    o
}
fn stamp(ms: i64, sep: char) -> String { format!("{:02}:{:02}:{:02}{sep}{:03}", ms / 3_600_000, ms / 60_000 % 60, ms / 1000 % 60, ms % 1000) }
pub fn srt(d: &Doc) -> String { subs(d).iter().enumerate().map(|(i, s)| format!("{}\n{} --> {}\n{}\n", i + 1, stamp(s.start_ms, ','), stamp(s.end_ms, ','), s.text)).collect::<Vec<_>>().join("\n") }
fn ass(d: &Doc, w: i64, h: i64) -> String {
    let c = |ms: i64| format!("{}:{:02}:{:02}.{:02}", ms / 3_600_000, ms / 60_000 % 60, ms / 1000 % 60, ms / 10 % 100);
    let fs = h.min(w) / 16; let (al, mv) = if d.audio.sub_pos == "top" { (8, h / 14) } else { (2, if d.aspect == "9:16" { h / 6 } else { h / 14 }) };
    let mut o = format!("[Script Info]\nScriptType: v4.00+\nPlayResX: {w}\nPlayResY: {h}\nWrapStyle: 0\n\n[V4+ Styles]\nFormat: Name,Fontname,Fontsize,PrimaryColour,OutlineColour,BackColour,Bold,Italic,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding\nStyle: S,Noto Sans CJK SC,{fs},&H00FFFFFF,&H00101010,&H80000000,0,0,1,{},0,{al},{},{},{mv},1\n\n[Events]\nFormat: Layer,Start,End,Style,Text\n", (fs / 14).max(2), w / 12, w / 12);
    for s in subs(d) { let max = (w * 5 / 6 / fs * 2) as usize; o += &format!("Dialogue: 0,{},{},S,{}\n", c(s.start_ms), c(s.end_ms), wrap(&s.text.replace(['{', '}', '\\'], ""), max).replace('\n', "\\N")) }
    o
}
/// 合成成片：按时间轴排画面，关掉有配音那几秒的原声，按需压低配乐，再压字幕
pub async fn compose(a: &App, d: &Doc, res: &str, burn: bool, out: &Path) -> Result<()> {
    let t = Tmp::new(a)?; let (w, h) = size(&d.aspect, res); let (at, total) = layout(d); let n = d.timeline.len();
    if n == 0 { bail!("时间轴是空的，先做自动粗剪。") }
    let dub = d.audio.source != "orig";
    let voices: Vec<(PathBuf, i64)> = if dub { d.lines.iter().filter(|l| !l.audio.is_empty() && !(l.actor_id == "narrator" && d.language.narrator == "off")).filter_map(|l| { let at = d.audio.subs.iter().find(|s| s.line_id == l.id).map(|s| s.start_ms).or(line_at(d, l))?; Some((file_of(a, &l.audio)?, at)) }).collect() } else { vec![] };
    let mut args: Vec<String> = vec![]; let mut f = String::new();
    for (i, c) in d.timeline.iter().enumerate() {
        let p = file_of(a, &c.asset).with_context(|| format!("“{}”的视频文件找不到了", c.title))?; let info = probe(&p).await?;
        args.push("-i".into()); args.push(p.to_string_lossy().into());
        let (s, e) = (c.in_ms as f64 / 1000.0, c.out_ms as f64 / 1000.0); let len = e - s;
        if len <= 0.05 { bail!("“{}”剪得太短了。", c.title) }
        // 差得很少的（832×480）、说了要铺满的，裁掉多出来的边；别的留黑边，不裁掉画面
        let (iw, ih) = (info["w"].as_f64().unwrap_or(0.0), info["h"].as_f64().unwrap_or(0.0)); let off = if iw > 0.0 && ih > 0.0 { iw * h as f64 / (ih * w as f64) } else { 1.0 }; let fit = if c.fill || (0.92..=1.09).contains(&off) { format!("increase,crop={w}:{h}") } else { format!("decrease,pad={w}:{h}:(ow-iw)/2:(oh-ih)/2") };
        f += &format!("[{i}:v]trim=start={s}:end={e},setpts=PTS-STARTPTS,scale={w}:{h}:force_original_aspect_ratio={fit},setsar=1,fps=24,format=yuv420p,tpad=stop_mode=clone:stop_duration={len},trim=duration={len},setpts=PTS-STARTPTS,settb=1/24[v{i}];");
        if info["audio"] == true { f += &format!("[{i}:a:0]atrim=start={s}:end={e},asetpts=PTS-STARTPTS,aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,apad,atrim=duration={len}[a{i}];") } else { f += &format!("anullsrc=r=48000:cl=stereo,atrim=duration={len}[a{i}];") }
    }
    let (mut v, mut au) = ("[v0]".to_string(), "[a0]".to_string());
    for i in 1..n {
        let o = lap(d, i); let (nv, na) = (format!("[x{i}]"), format!("[y{i}]"));
        if o > 0 { let o = o as f64 / 1000.0; f += &format!("{v}[v{i}]xfade=transition=fade:duration={o}:offset={},settb=1/24{nv};{au}[a{i}]acrossfade=d={o}{na};", at[i] as f64 / 1000.0) } else { f += &format!("{v}[v{i}]concat=n=2:v=1:a=0,settb=1/24{nv};{au}[a{i}]concat=n=2:v=0:a=1{na};") }
        (v, au) = (nv, na);
    }
    // 单独配音：配音那几秒关掉原声；不保留环境声时整条原声静音
    if dub && !voices.is_empty() {
        let mut cut = vec![]; for (p, s) in &voices { let ms = probe(p).await?["ms"].as_i64().unwrap_or(0); cut.push(format!("between(t,{},{})", *s as f64 / 1000.0, (*s + ms) as f64 / 1000.0)) }
        f += &if d.audio.keep_fx { format!("{au}volume=0:enable='{}'[orig];", cut.join("+")) } else { format!("{au}volume=0[orig];") };
    } else { f += &format!("{au}anull[orig];") }
    let mut k = n; let mut mix = vec!["[orig]".to_string()];
    if !voices.is_empty() {
        for (j, (p, s)) in voices.iter().enumerate() { args.push("-i".into()); args.push(p.to_string_lossy().into()); f += &format!("[{k}:a:0]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,adelay={s}|{s}[d{j}];"); k += 1 }
        for j in 0..voices.len() { f += &format!("[d{j}]") }
        f += &format!("amix=inputs={}:normalize=0:duration=longest,apad,atrim=duration={},asplit=2[dub][key];", voices.len(), total as f64 / 1000.0); mix.push("[dub]".into());
    }
    if let Some(p) = Some(&d.audio.music).filter(|m| !m.is_empty()).and_then(|m| file_of(a, m)) {
        args.extend(["-stream_loop", "-1", "-i"].map(String::from)); args.push(p.to_string_lossy().into());
        f += &format!("[{k}:a:0]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume={},atrim=duration={},afade=t=out:st={}:d=1.5[bgm];", d.audio.music_volume.clamp(0, 100) as f64 / 100.0, total as f64 / 1000.0, (total as f64 / 1000.0 - 1.5).max(0.0));
        if d.audio.duck && !voices.is_empty() { f += "[bgm][key]sidechaincompress=threshold=0.02:ratio=10:attack=60:release=500[mus];" } else { f += "[bgm]anull[mus];"; if !voices.is_empty() { f += "[key]anullsink;" } }
        mix.push("[mus]".into());
    } else if !voices.is_empty() { f += "[key]anullsink;" }
    // 音效：跟着镜头走，剪掉的镜头不响
    for (j, (p, s, v)) in d.audio.fx.iter().filter_map(|x| { let sh = d.shot(&x.shot_id)?; Some((file_of(a, &x.asset)?, map_time(d, (sh.start_ms + x.at_ms).min(sh.end_ms - 1))?, x.volume.clamp(0, 200))) }).enumerate() { args.push("-i".into()); args.push(p.to_string_lossy().into()); f += &format!("[{k}:a:0]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume={},adelay={s}|{s},apad,atrim=duration={}[fx{j}];", v as f64 / 100.0, total as f64 / 1000.0); mix.push(format!("[fx{j}]")); k += 1 }
    // 声音先入：下一段的声音提前一点响起，画面还停在上一段
    for (i, c) in d.timeline.iter().enumerate().skip(1) { let l = c.lead_ms.min(c.in_ms).min(at[i]); if l < 80 || (dub && !d.audio.keep_fx) { continue } let p = file_of(a, &c.asset).context("片段找不到了")?; if probe(&p).await?["audio"] != true { continue } args.push("-i".into()); args.push(p.to_string_lossy().into()); let s = at[i] - l; f += &format!("[{k}:a:0]atrim=start={}:end={},asetpts=PTS-STARTPTS,aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,afade=t=in:d={},adelay={s}|{s},apad,atrim=duration={}[ld{i}];", (c.in_ms - l) as f64 / 1000.0, c.in_ms as f64 / 1000.0, (l as f64 / 1000.0).min(0.2), total as f64 / 1000.0); mix.push(format!("[ld{i}]")); k += 1 }
    f += &format!("{}amix=inputs={}:normalize=0:duration=first,alimiter=limit=0.95[aout];", mix.concat(), mix.len());
    if burn { let p = t.write("s.ass", &ass(d, w, h))?; f += &format!("{v}subtitles=filename='{p}'[vout]") } else { f += &format!("{v}null[vout]") }
    args.push("-filter_complex".into()); args.push(f);
    args.extend(["-map", "[vout]", "-map", "[aout]", "-t"].map(String::from)); args.push(format!("{}", total as f64 / 1000.0));
    args.extend(["-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart"].map(String::from)); args.push(out.to_string_lossy().into());
    ffmpeg(args, 3000).await
}
pub fn style_words(d: &Doc) -> String { format!("{}，{}", lexicon::words_of("mediums", &d.medium), lexicon::words_of("styles", &d.style_id)) }
pub fn prompt_file(d: &Doc) -> String { plan::prompts(d).1 }

#[cfg(test)]
mod tests {
    use super::*;
    /// 检查的程序半路被停掉，说明不了文件坏了：要再查，不能把花了钱的成品删掉
    #[test] fn a_stopped_check_says_nothing_about_the_file() {
        use std::os::unix::process::ExitStatusExt; let o = |raw: i32, err: &str| std::process::Output { status: std::process::ExitStatus::from_raw(raw), stdout: vec![], stderr: err.into() };
        assert!(spoke(&o(9, "")).is_err() && spoke(&o(256, "x: Cannot allocate memory")).is_err()); assert!(!broken(&spoke(&o(9, "")).unwrap_err())); assert!(spoke(&o(0, "")).is_ok() && spoke(&o(256, "Invalid data found")).is_ok());
        assert!(broken(&anyhow::Error::from(Broken("x"))) && broken(&anyhow::Error::from(Broken("x")).context("y"))); assert!(!broken(&anyhow::anyhow!("x")));
    }
    /// 从中间剪起的一段：开头少了一点的那句，跟着画面一起开始；大半句都剪掉了的才算没有。没打开旁白的，不拿旁白来提醒
    #[test] fn a_line_survives_a_small_trim() {
        let mut d = Doc::blank(); d.duration_ms = 10_000; let l = |id: &str, who: &str, a: i64, b: i64| Line { id: id.into(), actor_id: who.into(), text: "还能修好吗".into(), start_ms: a, end_ms: b, ..Default::default() }; d.lines = vec![l("D1", "C1", 2000, 5000), l("D2", "C1", 6000, 8000), l("N1", "narrator", 100, 900)];
        d.timeline = vec![Clip { id: "c1".into(), end_ms: 10_000, in_ms: 2500, out_ms: 10_000, ..Default::default() }]; assert_eq!(subs(&d).iter().map(|s| (s.line_id.as_str(), s.start_ms)).collect::<Vec<_>>(), [("D1", 0), ("D2", 3500)]); assert!(!json!(sub_issues(&d)).to_string().contains("被剪掉了"));
        d.timeline[0].in_ms = 4000; assert_eq!(subs(&d).len(), 1); assert_eq!(json!(sub_issues(&d)).to_string().matches("被剪掉了").count(), 1); d.language.narrator = "on".into(); assert_eq!(json!(sub_issues(&d)).to_string().matches("被剪掉了").count(), 2);
    }
    /// 竖着拍的片段放进横屏的片子：平时留黑边，不裁画面；说了铺满的，四边都有画面；只差一点点的（832×480）也不留细黑边
    #[tokio::test] async fn a_clip_can_fill_the_frame() {
        use crate::app::tests::{app, has}; if !has("ffmpeg") || !has("ffprobe") { return } let (a, dir) = app(); let me = crate::app::create_user(&a, "a", "12345678", true, true).unwrap(); let run = |l: &[&str]| std::process::Command::new("ffmpeg").args(["-v", "error", "-y"]).args(l).output().unwrap();
        for (id, s) in [("ast_tall", "270x480"), ("ast_near", "416x240")] { let f = dir.join("assets").join(format!("{id}.mp4")); std::fs::create_dir_all(f.parent().unwrap()).unwrap(); let o = run(&["-f", "lavfi", "-i", &format!("color=c=red:s={s}:r=12:d=1"), "-pix_fmt", "yuv420p", f.to_str().unwrap()]); assert!(o.status.success(), "{}", String::from_utf8_lossy(&o.stderr)); add_asset(&a, &me, "p", "clip", id, "mp4", 1, &json!({}), id).unwrap(); }
        for (id, fill, want) in [("ast_tall", false, false), ("ast_tall", true, true), ("ast_near", false, true)] {
            let mut d = Doc::blank(); d.duration_ms = 1000; d.timeline = vec![Clip { id: "c1".into(), title: "一".into(), end_ms: 1000, out_ms: 1000, asset: id.into(), fill, ..Default::default() }]; let out = dir.join("out.mp4"); compose(&a, &d, "480p", false, &out).await.unwrap(); let px = dir.join("px.rgb"); let o = run(&["-i", out.to_str().unwrap(), "-frames:v", "1", "-pix_fmt", "rgb24", "-f", "rawvideo", px.to_str().unwrap()]); assert!(o.status.success());
            let v = std::fs::read(&px).unwrap(); let (w, h) = size("16:9", "480p"); let (w, h) = (w as usize, h as usize); assert_eq!(v.len(), w * h * 3); let red = |x: usize, y: usize| v[(y * w + x) * 3] > 150; let all = [(2, h / 2), (w - 3, h / 2), (w / 2, 2), (w / 2, h - 3)].iter().all(|p| red(p.0, p.1)); assert!(red(w / 2, h / 2)); assert_eq!(all, want, "{id} {fill}");
        } let _ = std::fs::remove_dir_all(dir);
    }
    #[test]
    fn lying_down() {
        let n = |r: Value| json!([{"rotation": r}]);
        assert!(quarter(&n(json!(-90))) && quarter(&n(json!(90.0))) && quarter(&n(json!(270))) && quarter(&json!([{}, {"rotation": -90}])));
        assert!(!quarter(&n(json!(180))) && !quarter(&n(json!(0))) && !quarter(&Value::Null) && !quarter(&json!([{}])));
    }
}
