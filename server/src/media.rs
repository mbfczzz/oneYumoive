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
    if !o.status.success() { tracing::error!("ffmpeg: {}", String::from_utf8_lossy(&o.stderr)); bail!(why(&o)) }
    Ok(())
}
/// 它的原话是英文的，记进日志；给人看的说清楚是什么事、接下来怎么办
fn why(o: &std::process::Output) -> &'static str {
    let e = String::from_utf8_lossy(&o.stderr); let has = |l: &[&str]| l.iter().any(|x| e.contains(x));
    if has(&["No space left"]) { "服务器的磁盘满了，清出一些地方再试。" } else if o.status.code().is_none() || has(&["Cannot allocate memory"]) { "服务器这会儿太忙，没有做完，请再试一次。" } else if has(&["Invalid data found", "moov atom not found"]) { "有一段视频或声音已经损坏，打不开。换一段再试。" } else { "视频没有处理成功，请再试一次。还是不行的话告诉管理员，日志里有详细的原因。" }
}
/// 换成了一段更短的视频：起点落在它的结尾后面就取不到画面了，往前挪，留的长短不变
pub fn reach(c: &mut Clip, ms: i64) { if ms > 0 && c.in_ms > ms - 200 { let len = c.out_ms - c.in_ms; c.in_ms = (ms - len).max(0); c.out_ms = c.in_ms + len } }
/// 文件本身有毛病，再查多少遍都一样。别的错（检查的程序没跑起来、半路被系统停掉）说明不了文件好坏，过一会儿再查就是
#[derive(Debug)] struct Broken(&'static str);
impl std::fmt::Display for Broken { fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result { f.write_str(self.0) } }
impl std::error::Error for Broken {}
pub fn broken(e: &anyhow::Error) -> bool { e.downcast_ref::<Broken>().is_some() }
const UNCHECKED: &str = "服务器这会儿太忙，文件没有检查完，请再试一次。";
/// 程序自己说完了话才算数。被系统停掉的没有退出码；内存不够时它也会说打不开
fn spoke(o: &std::process::Output) -> Result<()> { if o.status.code().is_none() || !o.status.success() && String::from_utf8_lossy(&o.stderr).contains("Cannot allocate memory") { bail!(UNCHECKED) } Ok(()) }
/// 图片的宽、高、格式，只看文件头，不解开：几百 KB 的图能写着一亿多像素，真去解开要吃掉 1 GB 内存
pub fn head(b: &[u8]) -> Option<(u32, u32, &'static str)> {
    let n = |i: usize, k: usize, big: bool| -> Option<u32> { let s = b.get(i..i + k)?; Some(if big { s.iter().fold(0, |v, x| v << 8 | *x as u32) } else { s.iter().rev().fold(0, |v, x| v << 8 | *x as u32) }) };
    if b.starts_with(b"\x89PNG\r\n\x1a\n") { return Some((n(16, 4, true)?, n(20, 4, true)?, "png")) } if b.starts_with(b"GIF8") { return Some((n(6, 2, false)?, n(8, 2, false)?, "gif")) }
    if b.starts_with(b"BM") { return Some((n(18, 4, false)?, (n(22, 4, false)? as i32).unsigned_abs(), "bmp")) }
    if b.starts_with(b"RIFF") && b.get(8..12)? == b"WEBP" { return match b.get(12..16)? { b"VP8 " => Some((n(26, 2, false)? & 0x3fff, n(28, 2, false)? & 0x3fff, "webp")), b"VP8L" => { let x = n(21, 4, false)?; Some(((x & 0x3fff) + 1, (x >> 14 & 0x3fff) + 1, "webp")) } b"VP8X" => Some((n(24, 3, false)? + 1, n(27, 3, false)? + 1, "webp")), _ => None } }
    if !b.starts_with(b"\xff\xd8") { return None } let mut i = 2;
    loop { if *b.get(i)? != 0xff { return None } let m = *b.get(i + 1)?; match m { 0xff => i += 1, 0xc0..=0xcf if ![0xc4, 0xc8, 0xcc].contains(&m) => return Some((n(i + 7, 2, true)?, n(i + 5, 2, true)?, "jpeg")), 0x01 | 0xd0..=0xd8 => i += 2, _ => i += 2 + (n(i + 2, 2, true)? as usize).max(2) } }
}
/// 图片最多这么多像素。手机拍的最大也就两亿，平常一两千万
pub const PIXELS: u64 = 60_000_000;
/// 收下以前先看一眼：打不开的、大得离谱的不收
pub fn sane(b: &[u8]) -> Result<&'static str, String> { let (w, h, k) = head(b).ok_or("这张图片打不开，可能已经损坏，或者格式用不了。换一张试试。")?; if w == 0 || h == 0 { return Err("这张图片打不开，可能已经损坏。换一张试试。".into()) } if w as u64 * h as u64 > PIXELS { return Err(format!("这张图片太大了（{w}×{h}），请缩小一些再传。")) } Ok(k) }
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
pub fn drop_thumbs(a: &App, id: &str) { for w in THUMBS { let _ = std::fs::remove_file(a.dir.join("thumbs").join(format!("{id}_{w}.jpg"))); } for k in ["peek", "ai"] { let _ = std::fs::remove_file(a.dir.join("thumbs").join(format!("{id}_{k}.mp4"))); } }
/// 小程序里放的、能存到手机里的成片：开头三秒右上角写着“AI生成”（字高占短边的二十分之一以上；右下角会被微信的播放条盖住），文件信息里也按国标写上是谁、哪一段。
/// 做过的留在 thumbs/ 里；同时只做一段，做不出来返回 None
pub async fn marked(a: &App, id: &str, src: &Path, who: &str) -> Option<PathBuf> {
    static GATE: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(1); let dir = a.dir.join("thumbs"); let out = dir.join(format!("{id}_ai.mp4")); if out.is_file() { return Some(out) } let _turn = GATE.acquire().await.ok()?; if out.is_file() { return Some(out) }
    std::fs::create_dir_all(&dir).ok()?; let key = crate::app::token(4); let (tmp, say) = (dir.join(format!(".{id}_ai_{key}.mp4")), dir.join(format!(".{id}_ai_{key}.txt"))); std::fs::write(&say, "AI生成").ok()?;
    let note = json!({"Label": "1", "ContentProducer": who, "ProduceID": id, "ReservedCode1": "", "ContentPropagator": who, "PropagateID": id, "ReservedCode2": ""}).to_string();
    let vf = format!("drawtext=fontfile='{}':textfile='{}':expansion=none:fontcolor=white:fontsize=0.062*min(w\\,h):borderw=2:bordercolor=black@0.55:x=w-tw-0.035*w:y=0.03*h:enable='lt(t,3)'", *FONT, say.to_string_lossy());
    let args: Vec<String> = ["-i", &src.to_string_lossy(), "-map", "0:v:0", "-map", "0:a:0?", "-vf", &vf, "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p", "-c:a", "copy", "-movflags", "+faststart+use_metadata_tags", "-metadata", &format!("AIGC={note}"), &tmp.to_string_lossy()].map(String::from).into();
    let ok = ffmpeg(args, 240).await.is_ok() && std::fs::rename(&tmp, &out).is_ok(); for f in [&tmp, &say] { let _ = std::fs::remove_file(f); }
    // 做的这会儿他把片子删了：这一份也不留
    if ok && file_of(a, id).is_none() { let _ = std::fs::remove_file(&out); return None } ok.then_some(out)
}
pub fn marked_ready(a: &App, id: &str) -> bool { a.dir.join("thumbs").join(format!("{id}_ai.mp4")).is_file() }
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

/// 断行：一行最多 n 个半角宽。行数取放得下的最少行；几行尽量一样长（不让最后一行只剩一两个字），优先在标点后面断。
/// 收尾的标点不放行首（行尾的标点可以挂出去一点），开头的引号括号不留行尾，英文单词、数字和它后面的量词、网址不从中间断开（一行实在放不下的除外）
fn wrap(t: &str, n: usize) -> String {
    // 一句话有几百个字的（正常的字幕不会）：先在句号处切成几段再排，不然排得慢
    let cut = |p: &str| -> Vec<String> { let c: Vec<char> = p.chars().collect(); if c.len() <= 240 { return vec![p.to_string()] } let mut v = vec![]; let mut a = 0; while c.len() - a > 240 { let z = (a + 120..a + 240).rev().find(|&i| "。！？!?；;，,".contains(c[i])).map_or(a + 200, |i| i + 1); v.push(c[a..z].iter().collect()); a = z } v.push(c[a..].iter().collect()); v };
    t.split('\n').flat_map(cut).map(|p| wrap_line(&p, n)).collect::<Vec<_>>().join("\n")
}
fn wrap_line(p: &str, n: usize) -> String {
    let c: Vec<char> = p.chars().collect(); let l = c.len(); let wd = |x: char| if x.is_ascii() { 1usize } else { 2 }; let mut pre = vec![0usize; l + 1]; for i in 0..l { pre[i + 1] = pre[i] + wd(c[i]) }
    let close = |x: char| "，。！？、；：,.!?;:”’」』）)》】〕］]｝}〉…—~～·％%℃°‰".contains(x); let open = |x: char| "“‘「『（(《【〔［[｛{〈￥$·第".contains(x); let stop = |x: char| "。！？!?…".contains(x);
    // 行尾挂着的标点不算宽度（最多两个全角）
    let fits = |i: usize, j: usize| { let mut k = j; while k > i + 1 && close(c[k - 1]) && pre[j] - pre[k - 1] <= 4 { k -= 1 } pre[k] - pre[i] <= n };
    let all = pre[l]; if n < 4 || l < 2 || fits(0, l) { return p.to_string() }
    let lows = all.div_ceil(n + 4).max(2); // 每行都挂着标点时能少占一行，从这个数试起
    for level in 0..3 { // 0：规矩都守；1：英文和数字可以拆；2：哪里都能断
        let can = |i: usize| { let (a, b) = (c[i - 1], c[i]); match level { 0 => !(close(b) || open(a) && !(a == '第' && !b.is_ascii_digit() && !"一二三四五六七八九十百千两几".contains(b)) || a.is_ascii() && b.is_ascii() && a != ' ' && b != ' ' || a.is_ascii_digit() && !b.is_ascii() && !close(b)), 1 => !(close(b) || open(a) && a != '第'), _ => true } };
        for rows in lows..lows + 5 {
            let goal = all as f64 / rows as f64; let bonus = (goal / 3.0).powi(2); const INF: f64 = f64::MAX;
            let mut best = vec![vec![INF; l + 1]; rows + 1]; let mut from = vec![vec![0usize; l + 1]; rows + 1]; best[0][0] = 0.0;
            for r in 1..=rows { for j in r..=l { if j < l && !can(j) || r == rows && j != l || r < rows && j == l { continue }
                for i in (r - 1)..j { if best[r - 1][i] == INF || !fits(i, j) { continue } let w = (pre[j] - pre[i]) as f64;
                    let mut cost = (w - goal).powi(2); if w <= 2.0 || j == l && w < goal * 0.4 { cost += goal * goal }
                    if j < l { let e = c[j - 1]; if stop(e) || close(e) && j >= 2 && stop(c[j - 2]) { cost -= bonus * 1.6 } else if close(e) { cost -= bonus } }
                    let v = best[r - 1][i] + cost; if v < best[r][j] { best[r][j] = v; from[r][j] = i } } } }
            if best[rows][l] == INF { continue }
            let mut cut = vec![l]; let mut j = l; for r in (1..=rows).rev() { j = from[r][j]; cut.push(j) } cut.reverse();
            return cut.windows(2).map(|w| c[w[0]..w[1]].iter().collect::<String>().trim().to_string()).collect::<Vec<_>>().join("\n")
        }
    }
    p.to_string()
}
/// 压进画面的字幕一行放得下多少个半角宽：横屏 23 个字，竖屏和方形 13 个字
fn row(d: &Doc) -> usize { if d.aspect == "16:9" { 46 } else { 26 } }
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
/// 这句字幕的起止是亲手定过的
pub fn pinned(s: &Sub) -> bool { s.start_ms >= 0 && s.end_ms > s.start_ms }
/// 字幕按实际语音时长定起止；用户手动改过的以用户为准
pub fn subs(d: &Doc) -> Vec<Sub> {
    let mut v: Vec<Sub> = d.lines.iter().filter(|l| !l.text.trim().is_empty() && !(l.actor_id == "narrator" && d.language.narrator == "off")).filter_map(|l| {
        // 亲手改过起止的照他定的；只改过字的（起止是 -1），时间照旧跟着台词走，剪了片段也跟着动。字没有改过的（存成空的），一直用台词现在的那句
        let hand = d.audio.subs.iter().find(|s| s.line_id == l.id); let text: String = hand.map(|x| x.text.trim()).filter(|x| !x.is_empty()).unwrap_or(l.text.trim()).into(); if let Some(s) = hand.filter(|s| pinned(s)) { return Some(Sub { text, ..s.clone() }) }
        let e = speech::estimate(d, l); let s = if d.timeline.is_empty() { l.start_ms } else { line_at(d, l)? };
        Some(Sub { line_id: l.id.clone(), text, start_ms: s, end_ms: s + e.ms.max(700) })
    }).collect();
    v.sort_by_key(|s| s.start_ms); v
}
pub fn sub_issues(d: &Doc) -> Vec<Value> {
    let v = subs(d); let end = if d.timeline.is_empty() { d.duration_ms } else { layout(d).1 }; let mut o = vec![];
    let mut add = |id: &str, m: String| o.push(json!({"line_id": id, "text": m}));
    for (i, s) in v.iter().enumerate() {
        if let Some(n) = v.get(i + 1) { if n.start_ms < s.end_ms { add(&s.line_id, format!("“{}”和下一句重叠 {:.1} 秒", s.text, (s.end_ms - n.start_ms) as f64 / 1000.0)) } }
        if s.end_ms > end { add(&s.line_id, format!("“{}”超过片尾", s.text)) }
        if let Some(l) = d.lines.iter().find(|l| l.id == s.line_id) { let e = speech::estimate(d, l); if e.measured && s.end_ms - s.start_ms < e.ms - 50 { add(&s.line_id, format!("“{}”在角色说完之前就消失了", s.text)) } }
        if !s.text.contains('\n') && wrap(&s.text, row(d)).lines().count() > 2 { add(&s.line_id, format!("“{}…”太长，压进画面要占三行，建议拆成两句", s.text.chars().take(8).collect::<String>())) }
    }
    if !d.timeline.is_empty() { for l in d.lines.iter().filter(|l| !l.text.trim().is_empty() && !(l.actor_id == "narrator" && d.language.narrator == "off")) { if line_at(d, l).is_none() { add(&l.id, format!("“{}”所在的画面被剪掉了", l.text)) } } }
    o
}
fn stamp(ms: i64, sep: char) -> String { format!("{:02}:{:02}:{:02}{sep}{:03}", ms / 3_600_000, ms / 60_000 % 60, ms / 1000 % 60, ms % 1000) }
/// 写进字幕文件、压进画面的那一份：不超出片尾；没有亲手定过起止的，下一句一开始上一句就收掉，几句不叠在一起
fn shown(d: &Doc) -> Vec<Sub> {
    let end = if d.timeline.is_empty() { d.duration_ms } else { layout(d).1 }; let mut v = subs(d); let hand: Vec<bool> = v.iter().map(|s| d.audio.subs.iter().any(|x| x.line_id == s.line_id && pinned(x))).collect();
    for i in 0..v.len() { if !hand[i] && let Some(n) = v.get(i + 1).map(|n| n.start_ms).filter(|n| *n > v[i].start_ms) { v[i].end_ms = v[i].end_ms.min(n) } v[i].end_ms = v[i].end_ms.min(end) } v.retain(|s| s.end_ms > s.start_ms); v
}
pub fn srt(d: &Doc) -> String { shown(d).iter().enumerate().map(|(i, s)| format!("{}\n{} --> {}\n{}\n", i + 1, stamp(s.start_ms, ','), stamp(s.end_ms, ','), s.text)).collect::<Vec<_>>().join("\n") }
fn ass(d: &Doc, w: i64, h: i64) -> String {
    let c = |ms: i64| format!("{}:{:02}:{:02}.{:02}", ms / 3_600_000, ms / 60_000 % 60, ms / 1000 % 60, ms / 10 % 100);
    let fs = h.min(w) / 16; let (al, mv) = if d.audio.sub_pos == "top" { (8, h / 14) } else { (2, if d.aspect == "9:16" { h / 6 } else { h / 14 }) };
    let mut o = format!("[Script Info]\nScriptType: v4.00+\nPlayResX: {w}\nPlayResY: {h}\nWrapStyle: 0\n\n[V4+ Styles]\nFormat: Name,Fontname,Fontsize,PrimaryColour,OutlineColour,BackColour,Bold,Italic,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding\nStyle: S,Noto Sans CJK SC,{fs},&H00FFFFFF,&H00101010,&H80000000,0,0,1,{},0,{al},{},{},{mv},1\n\n[Events]\nFormat: Layer,Start,End,Style,Text\n", (fs / 14).max(2), w / 12, w / 12);
    for s in shown(d) { let max = (w * 5 / 6 / fs * 2) as usize; o += &format!("Dialogue: 0,{},{},S,{}\n", c(s.start_ms), c(s.end_ms), wrap(&s.text.replace(['{', '}', '\\'], ""), max).replace('\n', "\\N")) }
    o
}
/// 合成成片：按时间轴排画面，关掉有配音那几秒的原声，按需压低配乐，再压字幕
pub async fn compose(a: &App, d: &Doc, res: &str, burn: bool, out: &Path) -> Result<()> {
    let t = Tmp::new(a)?; let (w, h) = size(&d.aspect, res); let (at, total) = layout(d); let n = d.timeline.len();
    if n == 0 { bail!("时间轴是空的，先做自动粗剪。") }
    let dub = d.audio.source != "orig";
    let voices: Vec<(PathBuf, i64)> = if dub { d.lines.iter().filter(|l| !l.audio.is_empty() && !(l.actor_id == "narrator" && d.language.narrator == "off")).filter_map(|l| { let at = d.audio.subs.iter().find(|s| s.line_id == l.id && pinned(s)).map(|s| s.start_ms).or(line_at(d, l))?; Some((file_of(a, &l.audio)?, at)) }).collect() } else { vec![] };
    let mut args: Vec<String> = vec![]; let mut f = String::new(); let mut from = vec![];
    for (i, c) in d.timeline.iter().enumerate() {
        let p = file_of(a, &c.asset).with_context(|| format!("“{}”的视频文件找不到了", c.title))?; let info = probe(&p).await?;
        args.push("-i".into()); args.push(p.to_string_lossy().into());
        let len = (c.out_ms - c.in_ms) as f64 / 1000.0; if len <= 0.05 { bail!("“{}”剪得太短了。", c.title) }
        // 起点在这段视频的结尾后面（片子是别处换短的）：取不到画面，整部都导不出来。从最后一帧接着停
        let ms = info["ms"].as_i64().unwrap_or(0); let past = ms > 0 && c.in_ms > ms - 100; let at0 = if past { (ms - 100).max(0) } else { c.in_ms }; from.push(at0); let (s, e) = (at0 as f64 / 1000.0, at0 as f64 / 1000.0 + len); let even = if past { "fps=24," } else { "" };
        // 差得很少的（832×480）、说了要铺满的，裁掉多出来的边；别的留黑边，不裁掉画面
        let (iw, ih) = (info["w"].as_f64().unwrap_or(0.0), info["h"].as_f64().unwrap_or(0.0)); let off = if iw > 0.0 && ih > 0.0 { iw * h as f64 / (ih * w as f64) } else { 1.0 }; let fit = if c.fill || (0.92..=1.09).contains(&off) { format!("increase,crop={w}:{h}") } else { format!("decrease,pad={w}:{h}:(ow-iw)/2:(oh-ih)/2") };
        f += &format!("[{i}:v]{even}trim=start={s}:end={e},setpts=PTS-STARTPTS,scale={w}:{h}:force_original_aspect_ratio={fit},setsar=1,fps=24,format=yuv420p,tpad=stop_mode=clone:stop_duration={len},trim=duration={len},setpts=PTS-STARTPTS,settb=1/24[v{i}];");
        // 剪下来的这一截可能一点声音都没有（它的声音比画面短）：补出来的静音没有时间，得重新数一遍，不然后面接不上
        if info["audio"] == true { f += &format!("[{i}:a:0]atrim=start={s}:end={e},asetpts=PTS-STARTPTS,aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,apad,asetpts=N/SR/TB,atrim=duration={len}[a{i}];") } else { f += &format!("anullsrc=r=48000:cl=stereo,atrim=duration={len}[a{i}];") }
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
        f += &if d.audio.keep_fx { format!("{au}volume=0:enable='{}',apad,atrim=duration={}[orig];", cut.join("+"), total as f64 / 1000.0) } else { format!("{au}volume=0,apad,atrim=duration={}[orig];", total as f64 / 1000.0) };
    } else { f += &format!("{au}apad,atrim=duration={}[orig];", total as f64 / 1000.0) } // 原声补到和画面一样长：最后合在一起时以它的长度为准，短了整条声音都跟着短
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
        mix.push("[mus]".into()); k += 1; // 配乐也占一路输入：不往后数，下面头一条音效读到的就是配乐
    } else if !voices.is_empty() { f += "[key]anullsink;" }
    // 音效：跟着镜头走，剪掉的镜头不响
    for (j, (p, s, v)) in d.audio.fx.iter().filter_map(|x| { let sh = d.shot(&x.shot_id)?; Some((file_of(a, &x.asset)?, map_time(d, (sh.start_ms + x.at_ms).min(sh.end_ms - 1))?, x.volume.clamp(0, 200))) }).enumerate() { args.push("-i".into()); args.push(p.to_string_lossy().into()); f += &format!("[{k}:a:0]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume={},adelay={s}|{s},apad,atrim=duration={}[fx{j}];", v as f64 / 100.0, total as f64 / 1000.0); mix.push(format!("[fx{j}]")); k += 1 }
    // 声音先入：下一段的声音提前一点响起，画面还停在上一段
    for (i, c) in d.timeline.iter().enumerate().skip(1) { let l = c.lead_ms.min(from[i]).min(at[i]); if l < 80 || (dub && !d.audio.keep_fx) { continue } let p = file_of(a, &c.asset).context("片段找不到了")?; if probe(&p).await?["audio"] != true { continue } args.push("-i".into()); args.push(p.to_string_lossy().into()); let s = at[i] - l; f += &format!("[{k}:a:0]atrim=start={}:end={},asetpts=PTS-STARTPTS,aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,afade=t=in:d={},adelay={s}|{s},apad,asetpts=N/SR/TB,atrim=duration={}[ld{i}];", (from[i] - l) as f64 / 1000.0, from[i] as f64 / 1000.0, (l as f64 / 1000.0).min(0.2), total as f64 / 1000.0); mix.push(format!("[ld{i}]")); k += 1 }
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
    /// 图片收下以前只看文件头：几种格式的宽高都读得出；大得离谱的、不是图的不收
    #[test] fn a_picture_is_measured_before_it_is_opened() {
        let png = |w: u32, h: u32| [b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR".as_slice(), &w.to_be_bytes(), &h.to_be_bytes(), &[8, 2, 0, 0, 0]].concat(); let webp = |k: &[u8], rest: &[u8]| [b"RIFF\0\0\0\0WEBP".as_slice(), k, &[9, 0, 0, 0], rest].concat();
        assert_eq!(head(&png(1920, 1080)), Some((1920, 1080, "png"))); assert_eq!(head(b"GIF89a\x40\x01\xf0\0\0"), Some((320, 240, "gif"))); let mut bmp = vec![0u8; 30]; bmp[..2].copy_from_slice(b"BM"); bmp[18..22].copy_from_slice(&64i32.to_le_bytes()); bmp[22..26].copy_from_slice(&(-48i32).to_le_bytes()); assert_eq!(head(&bmp), Some((64, 48, "bmp")));
        assert_eq!(head(&webp(b"VP8 ", &[0, 0, 0, 0x9d, 1, 0x2a, 0x80, 2, 0xe0, 1])), Some((640, 480, "webp"))); assert_eq!(head(&webp(b"VP8X", &[0, 0, 0, 0, 0x7f, 2, 0, 0xdf, 1, 0])), Some((640, 480, "webp"))); let l = (640u32 - 1) | (480 - 1) << 14; assert_eq!(head(&webp(b"VP8L", &[&[0x2f], l.to_le_bytes().as_slice()].concat())), Some((640, 480, "webp")));
        // 前面夹着一段拍摄信息的照片
        let jpg = [b"\xff\xd8\xff\xe1\0\x06abcd\xff\xff\xc2\0\x11\x08".as_slice(), &480u16.to_be_bytes(), &640u16.to_be_bytes(), &[3]].concat(); assert_eq!(head(&jpg), Some((640, 480, "jpeg"))); for b in [&b""[..], b"\xff\xd8", b"\xff\xd8\xff\xe1\0\x06ab", b"RIFF\0\0\0\0WEBPxxxx", b"<svg/>", b"#EXTM3U"] { assert!(head(b).is_none() && sane(b).is_err()) }
        assert_eq!(sane(&png(6000, 8000)), Ok("png")); assert!(sane(&png(16000, 16000)).unwrap_err().contains("16000×16000")); assert!(sane(&png(0, 9)).is_err());
    }
    use super::*;
    /// 检查的程序半路被停掉，说明不了文件坏了：要再查，不能把花了钱的成品删掉
    #[test] fn a_stopped_check_says_nothing_about_the_file() {
        use std::os::unix::process::ExitStatusExt; let o = |raw: i32, err: &str| std::process::Output { status: std::process::ExitStatus::from_raw(raw), stdout: vec![], stderr: err.into() };
        assert!(spoke(&o(9, "")).is_err() && spoke(&o(256, "x: Cannot allocate memory")).is_err()); assert!(!broken(&spoke(&o(9, "")).unwrap_err())); assert!(spoke(&o(0, "")).is_ok() && spoke(&o(256, "Invalid data found")).is_ok());
        assert!(broken(&anyhow::Error::from(Broken("x"))) && broken(&anyhow::Error::from(Broken("x")).context("y"))); assert!(!broken(&anyhow::anyhow!("x")));
    }
    /// 从中间剪起的一段：开头少了一点的那句，跟着画面一起开始；大半句都剪掉了的才算没有。没打开旁白的，不拿旁白来提醒
    /// 只改了字幕的字：时间照旧跟着台词走，剪掉前面一段它也跟着提前；亲手定过起止的不动
    /// 字幕断行：行数不多占，几行差不多长，末行不只剩一两个字；收尾的标点不落在行首；英文单词、小数、金额不拆开；本来就放得下的不动
    #[test] fn subtitles_break_into_even_lines() {
        let wd = |t: &str| t.chars().map(|c| if c.is_ascii() { 1 } else { 2 }).sum::<usize>(); let rows = |t: &str, n: usize| wrap(t, n).split('\n').map(String::from).collect::<Vec<_>>();
        assert_eq!(rows("你今天怎么这么晚才回来", 26), ["你今天怎么这么晚才回来"]); assert_eq!(wrap("第一行\n第二行", 26), "第一行\n第二行");
        assert_eq!(rows("我在车站等了你一个晚上，你到底去哪里了？", 26), ["我在车站等了你一个晚上，", "你到底去哪里了？"]); assert_eq!(rows("你怎么这么晚才回来我等你很久了？", 26), ["你怎么这么晚才回", "来我等你很久了？"]);
        // 末行不只剩一个“坑”；横屏两行放得下就是两行
        assert_eq!(rows("大家好，我是老李，做了十年装修，今天给大家讲三个最容易踩的坑", 26), ["大家好，我是老李，", "做了十年装修，今天给", "大家讲三个最容易踩的坑"]); assert_eq!(rows("好的，那就这样吧，我们明天见，记得带上你的相机和三脚架，还有那本书", 46).len(), 2);
        // 行尾的句号可以挂出去：两句各十三个字加句号，竖屏还是两行；一行放得下的不拆
        assert_eq!(rows("水电改造千万不要省这点小钱。防水一定要老老实实做够两遍。", 26), ["水电改造千万不要省这点小钱。", "防水一定要老老实实做够两遍。"]); assert_eq!(rows("今天的天气真的非常非常好啊。", 26).len(), 1);
        // 数字和后面的量词不拆；“～”“·”“℃”不落行首
        for (t, keep) in [("期末考试他考了全年级第3名老师当着全班表扬了他", "第3名"), ("我们今天一共走了25公里脚都磨出了泡", "25公里"), ("室外温度已经降到零下25℃大家出门注意保暖", "25℃"), ("他最喜欢的科学家是阿尔伯特·爱因斯坦和居里夫人", "·爱因斯坦")] { let l = rows(t, 26); assert!(l.iter().any(|x| x.contains(keep)) && l.iter().all(|x| !x.starts_with(['～', '·', '℃'])), "{l:?}") }
        assert!(rows("今天给大家带来一个～超级好用的收纳神器", 26).iter().all(|x| !x.starts_with('～'))); let long = "这是一段很长很长的话，".repeat(200); let t0 = std::time::Instant::now(); assert_eq!(wrap(&long, 26).replace('\n', ""), long); assert!(t0.elapsed().as_millis() < 8000, "两千多个字也不能排得慢");
        // “？！”和后引号跟着上一行；小数和金额不拆
        assert!(rows("我在车站等了你整整一个晚上？！你知道吗", 26).iter().all(|x| !x.starts_with(['？', '！']))); assert!(rows("她轻声说：“我在老地方等你。”然后转身走了。", 26).iter().all(|x| !x.starts_with('”')));
        let l = rows("价格是￥199.00，原价￥299.00，今天下单再减20元！！！", 26); assert!(l.iter().any(|x| x.contains("￥299.00")) && l.iter().any(|x| x.contains("20元")), "{l:?}"); assert!(rows("我们用 Photoshop 把这张照片修好了再发给你", 26).iter().any(|x| x.contains("Photoshop")));
        for t in ["明天早上八点，我在老地方等她。", "他说：“别等了，回去吧。”她没有动。", "这是一句没有任何标点的很长很长很长很长很长很长很长很长的话", "Hello world this is a long subtitle line for testing", "“你到底去哪里了？！”她喊道，“我等了你整整一夜！”", "今天讲三个装修最容易踩的坑：第一，水电不要省；第二，防水要做两遍；第三，瓷砖别贪便宜。", "他问：“你是谁？”“我是你爸爸的朋友。”那人说。", "《西游记》《红楼梦》《水浒传》《三国演义》都看过吗", "https://www.example.com/a/very/long/path/that/never/ends/and/has/no/spaces/at/all.html", "啊……………………………………原来是这样", "师傅，麻烦您开快一点，我女儿今天高考，再晚就来不及进考场了"] { for n in [26usize, 46] {
            let l = rows(t, n); assert!(l.iter().all(|x| wd(x) <= n + 4 && !x.is_empty()), "{n} {l:?}"); assert!(l.iter().skip(1).all(|x| !x.starts_with(|c| "，。！？、；：”’）》…".contains(c))), "标点不落行首 {n} {l:?}"); assert!(l.iter().all(|x| !x.ends_with(|c| "“‘（《".contains(c))), "开头的引号不留行尾 {n} {l:?}");
            assert_eq!(l.concat().replace(' ', ""), t.replace(' ', ""), "一个字都不丢"); assert!(l.len() <= wd(t).div_ceil(n).max(1), "行数不多占 {n} {l:?}"); assert!(l.len() == 1 || l.iter().all(|x| wd(x) > 4), "不留一两个字的行 {n} {l:?}") } }
    }
    /// 配音比位置长：写进文件的字幕不超出片尾，也不几句叠在一起；亲手定过起止的照他定的
    #[test] fn exported_subtitles_stay_inside_the_film() {
        let mut d = Doc::blank(); d.duration_ms = 15_000; d.lines = [("D01", 3000, "第一句"), ("D02", 6000, "第二句"), ("D03", 14_000, "第三句")].map(|(id, at, t)| Line { id: id.into(), actor_id: "C01".into(), text: format!("{t}{}", "说了很多很多的话".repeat(10)), start_ms: at, end_ms: at + 20_000, ..Default::default() }).into();
        let raw = subs(&d); assert!(raw.iter().any(|s| s.end_ms > 15_000) && raw.windows(2).any(|w| w[0].end_ms > w[1].start_ms), "先得真的超出、真的叠着 {:?}", raw.iter().map(|s| (s.start_ms, s.end_ms)).collect::<Vec<_>>());
        let all = |d: &Doc| shown(d).iter().map(|s| (s.start_ms, s.end_ms)).collect::<Vec<_>>(); let l = all(&d); assert_eq!(l.len(), 3); assert!(l.windows(2).all(|w| w[0].1 <= w[1].0) && l.iter().all(|x| x.1 <= 15_000 && x.1 > x.0), "{l:?}"); assert!(!srt(&d).contains("00:00:2"), "{}", srt(&d));
        d.audio.subs = vec![Sub { line_id: "D01".into(), text: "第一句".into(), start_ms: 3000, end_ms: 9000 }]; /* 他自己定到 9 秒，和 6 秒开始的下一句叠着：照他的 */ let l = all(&d); assert_eq!(l[0], (3000, 9000), "亲手定的不动 {l:?}"); assert!(json!(sub_issues(&d)).to_string().contains("重叠"));
    }
    #[test] fn a_reworded_subtitle_still_follows_its_line() {
        let mut d = Doc::blank(); d.duration_ms = 10_000; d.shots = vec![Shot { id: "s1".into(), end_ms: 10_000, ..Default::default() }]; d.lines = vec![Line { id: "D01".into(), text: "船开了。".into(), start_ms: 6000, end_ms: 8000, ..Default::default() }];
        d.timeline = vec![Clip { id: "c1".into(), end_ms: 10_000, out_ms: 10_000, asset: "ast_x".into(), ..Default::default() }]; d.audio.subs = vec![Sub { line_id: "D01".into(), text: "船，开了。".into(), start_ms: -1, end_ms: -1 }];
        let at = |d: &Doc| { let s = &subs(d)[0]; (s.text.clone(), s.start_ms) }; assert_eq!(at(&d), ("船，开了。".to_string(), 6000)); d.timeline[0].in_ms = 3000; assert_eq!(at(&d), ("船，开了。".to_string(), 3000));
        d.audio.subs[0] = Sub { line_id: "D01".into(), text: "船，开了。".into(), start_ms: 4000, end_ms: 5500 }; assert_eq!(at(&d), ("船，开了。".to_string(), 4000));
        // 只挪过时间的：台词后来改了，字幕也是新的。以前挪时间会把当时的字一起存下，和改之前的台词一样的，不算改过
        d.audio.subs[0].text.clear(); d.lines[0].text = "船早就开了。".into(); assert_eq!(at(&d), ("船早就开了。".to_string(), 4000)); assert!(srt(&d).contains("船早就开了"));
        let mut was = d.clone(); was.audio.subs[0].text = "船早就开了。".into(); let mut now = was.clone(); now.lines[0].text = "船没有开。".into(); crate::doc::own_subs(&was, &mut now); assert_eq!(at(&now), ("船没有开。".to_string(), 4000)); was.audio.subs[0].text = "船，开了！".into(); let mut now = was.clone(); now.lines[0].text = "船没有开。".into(); crate::doc::own_subs(&was, &mut now); assert_eq!(at(&now).0, "船，开了！");
    }
    #[test] fn a_line_survives_a_small_trim() {
        let mut d = Doc::blank(); d.duration_ms = 10_000; let l = |id: &str, who: &str, a: i64, b: i64| Line { id: id.into(), actor_id: who.into(), text: "还能修好吗".into(), start_ms: a, end_ms: b, ..Default::default() }; d.lines = vec![l("D1", "C1", 2000, 5000), l("D2", "C1", 6000, 8000), l("N1", "narrator", 100, 900)];
        d.timeline = vec![Clip { id: "c1".into(), end_ms: 10_000, in_ms: 2500, out_ms: 10_000, ..Default::default() }]; assert_eq!(subs(&d).iter().map(|s| (s.line_id.as_str(), s.start_ms)).collect::<Vec<_>>(), [("D1", 0), ("D2", 3500)]); assert!(!json!(sub_issues(&d)).to_string().contains("被剪掉了"));
        d.timeline[0].in_ms = 4000; assert_eq!(subs(&d).len(), 1); assert_eq!(json!(sub_issues(&d)).to_string().matches("被剪掉了").count(), 1); d.language.narrator = "on".into(); assert_eq!(json!(sub_issues(&d)).to_string().matches("被剪掉了").count(), 2);
    }
    /// 竖着拍的片段放进横屏的片子：平时留黑边，不裁画面；说了铺满的，四边都有画面；只差一点点的（832×480）也不留细黑边
    /// 配乐和音效一起用：音效在它该响的那一刻响，配乐不叠第二遍；裁过头的片段，声音和画面一样长
    #[tokio::test] async fn music_and_effects_keep_apart() {
        use crate::app::tests::{app, has}; if !has("ffmpeg") || !has("ffprobe") { return } let (a, dir) = app(); let me = crate::app::create_user(&a, "a", "12345678", true, true).unwrap(); let run = |l: &[&str]| std::process::Command::new("ffmpeg").args(["-v", "info", "-y"]).args(l).output().unwrap(); std::fs::create_dir_all(dir.join("assets")).unwrap();
        let put = |id: &str, kind: &str, ext: &str, l: &[&str]| { let f = dir.join("assets").join(format!("{id}.{ext}")); let mut v: Vec<&str> = l.to_vec(); v.push(f.to_str().unwrap()); let o = run(&v); assert!(o.status.success(), "{}", String::from_utf8_lossy(&o.stderr)); add_asset(&a, &me, "p", kind, id, ext, 1, &json!({}), id).unwrap() };
        put("ast_clip", "clip", "mp4", &["-f", "lavfi", "-i", "color=c=blue:s=320x180:r=12:d=4", "-f", "lavfi", "-i", "sine=frequency=300:duration=4", "-pix_fmt", "yuv420p", "-shortest"]); put("ast_music", "audio", "wav", &["-f", "lavfi", "-i", "sine=frequency=200:duration=6"]); put("ast_fx", "audio", "wav", &["-f", "lavfi", "-i", "sine=frequency=3000:duration=0.5"]);
        let mut d = Doc::blank(); d.duration_ms = 3000; d.audio.source = "orig".into(); d.shots = vec![Shot { id: "s1".into(), end_ms: 3000, ..Default::default() }]; d.timeline = vec![Clip { id: "c1".into(), title: "一".into(), end_ms: 3000, in_ms: 500, out_ms: 3500, asset: "ast_clip".into(), ..Default::default() }];
        d.audio.music = "ast_music".into(); d.audio.music_volume = 50; d.audio.fx = vec![Sfx { id: "f1".into(), shot_id: "s1".into(), asset: "ast_fx".into(), at_ms: 1500, volume: 100, ..Default::default() }]; let out = dir.join("out.mp4"); compose(&a, &d, "480p", false, &out).await.unwrap();
        // 某一段里 2500 赫兹以上有多响（分贝）
        let loud = |from: f64, to: f64| { let o = run(&["-i", out.to_str().unwrap(), "-af", &format!("atrim=start={from}:end={to},highpass=f=2500,highpass=f=2500,volumedetect"), "-vn", "-f", "null", "-"]); let s = String::from_utf8_lossy(&o.stderr).to_string(); s.split("mean_volume: ").nth(1).and_then(|x| x.split(' ').next()).and_then(|x| x.parse::<f64>().ok()).unwrap_or_else(|| panic!("{s}")) };
        let (before, at) = (loud(0.2, 0.9), loud(1.05, 1.4)); assert!(at > -30.0 && before < at - 25.0, "音效该在第 1 秒响：之前 {before} 分贝，那一刻 {at} 分贝");
        let len = |kind: &str| { let o = std::process::Command::new("ffprobe").args(["-v", "error", "-select_streams", kind, "-show_entries", "stream=duration", "-of", "csv=p=0", out.to_str().unwrap()]).output().unwrap(); String::from_utf8_lossy(&o.stdout).trim().parse::<f64>().unwrap() }; assert!((len("v:0") - 3.0).abs() < 0.1 && (len("a:0") - len("v:0")).abs() < 0.08, "画面 {} 秒，声音 {} 秒", len("v:0"), len("a:0")); let _ = std::fs::remove_dir_all(dir);
    }
    /// 起点落在视频结尾后面的也导得出来：停在最后一帧，长短照旧；声音比画面短的一样
    #[tokio::test] async fn a_start_past_the_end_still_exports() {
        use crate::app::tests::{app, has}; let mut c = Clip { in_ms: 6000, out_ms: 9000, ..Default::default() }; reach(&mut c, 5000); assert_eq!((c.in_ms, c.out_ms), (2000, 5000)); reach(&mut c, 5000); assert_eq!((c.in_ms, c.out_ms), (2000, 5000), "放得下的不动"); reach(&mut c, 1000); assert_eq!((c.in_ms, c.out_ms), (0, 3000)); reach(&mut c, 0); assert_eq!(c.out_ms, 3000, "不知道多长的不动");
        if !has("ffmpeg") || !has("ffprobe") { return } let (a, dir) = app(); let me = crate::app::create_user(&a, "a", "12345678", true, true).unwrap(); let run = |l: &[&str]| std::process::Command::new("ffmpeg").args(["-v", "error", "-y"]).args(l).output().unwrap(); std::fs::create_dir_all(dir.join("assets")).unwrap();
        for (id, r) in [("ast_a", "12"), ("ast_b", "2")] { let f = dir.join("assets").join(format!("{id}.mp4")); let o = run(&["-f", "lavfi", "-i", &format!("color=c=red:s=320x180:r={r}:d=3"), "-f", "lavfi", "-i", "sine=frequency=300:duration=1", "-pix_fmt", "yuv420p", f.to_str().unwrap()]); assert!(o.status.success(), "{}", String::from_utf8_lossy(&o.stderr)); add_asset(&a, &me, "p", "clip", id, "mp4", 1, &json!({}), id).unwrap(); }
        let mut d = Doc::blank(); d.audio.source = "orig".into(); d.timeline = [("ast_a", 0, 1000, 0), ("ast_a", 6000, 7500, 0), ("ast_b", 2990, 4000, 300)].iter().enumerate().map(|(i, x)| Clip { id: format!("c{i}"), title: format!("{i}"), asset: x.0.into(), in_ms: x.1, out_ms: x.2, lead_ms: x.3, ..Default::default() }).collect();
        let out = dir.join("out.mp4"); compose(&a, &d, "480p", false, &out).await.unwrap(); let m = probe(&out).await.unwrap(); assert!((m["ms"].as_i64().unwrap() - 3510).abs() < 100, "{m}");
        for t in ["1.5", "2.3", "3.2"] { let px = dir.join("px.rgb"); assert!(run(&["-ss", t, "-i", out.to_str().unwrap(), "-frames:v", "1", "-pix_fmt", "rgb24", "-f", "rawvideo", px.to_str().unwrap()]).status.success()); let b = std::fs::read(&px).unwrap(); assert!(b[b.len() / 2 / 3 * 3] > 200, "第 {t} 秒要有画面") } let _ = std::fs::remove_dir_all(dir);
    }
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
