//! 活的画面：站里随附的图（首页的画面墙、挑类型和画风的卡片）各配一段几秒的短片，图就能动起来。
//! 短片由管理员在“设置”里点一下才开始做：交给中转站里的视频模型照着原图生成（图生视频），做好以后裁成 16:10、
//! 首尾接上、压小，存到 data/live/，所有人打开网站都能看到。不点就什么都不做，也不花钱。
//! 每张图存两份：名字.mp4 是大的（铺满整屏的背景用），名字.s.mp4 是 640 宽的小样（卡片和首页画面墙用）。
use crate::app::*;
use crate::{media, relay};
use axum::extract::{Json, Path as P, Query, Request, State};
use axum::response::{IntoResponse, Response};
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use tower::ServiceExt;

/// 首页画面墙上的图（和 web/js/scene.js 里的 PICS 是同一批），先做它们
const WALL: &str = "scene-neon type-bio scene-station act-punch scene-camera end-photo still-4 style-hkneon style-ink scene-bridge look-cyber act-cloud end-shutter still-6 scene-seacity style-cel end-water still-1 still-2 still-3 still-5 scene-dock type-film style-future medium-stopmo act-desert look-ancient type-drama look-rain medium-sketch style-hollywood look-2d";
/// 每张图怎么动：人物做什么、镜头怎么走。要的是一个真正的镜头，动作幅度明显，不是“会动的照片”
const MOVES: &[(&str, &str)] = &[
    ("act-ball", "红黑色的能量球砸进荒漠炸开，碎石和沙尘向四周喷涌，冲击波一圈圈扩散，红色闪电乱窜；左上角的白衣人顶着气浪被吹得向后滑。镜头被震得晃动，并快速向后拉开。"),
    ("act-cloud", "白衣人和红衣人踩着云高速对冲，剑和长枪撞在一起后交错而过，云层被气浪撕开、翻滚。镜头跟着白衣人快速横移。"),
    ("act-desert", "灰色的机甲巨人猛地转身抬头，白衣少年从高空俯冲下来挥拳，云在飞快流动，脚下沙尘扬起。镜头从巨人肩后仰拍，跟着少年向上摇。"),
    ("act-punch", "少年带着金色闪电的一拳结结实实打在机甲巨人的下巴上，巨人的头向后仰，碎片和烟尘炸开，闪电沿着手臂乱窜。镜头顺着拳势向上推，并被震得一抖。"),
    ("end-photo", "台灯的光微微晃动，窗帘被风掀起，藤蔓叶子摇摆，灰尘在灯光里飘。镜头从左向右横移，掠过架子上一排旧相机，最后停在桌上的那台相机前。"),
    ("end-shutter", "穿黄雨衣的女孩笑着举起相机对准男人，男人转过头看她，也笑了；雨丝落下，地上的积水映着灯光晃动。镜头缓缓推近两人。"),
    ("end-water", "渡船冒着烟向远处驶去，船尾拖出一道白浪，海面起伏，雨雾飘过；背对镜头的男人衣角被风吹起，肩膀微微起伏。镜头慢慢升高并向后退。"),
    ("look-2d", "他眨了眨眼，嘴角扬起，转头望向远处；头发和帽绳被风吹得飘动，身后亮着灯的渡船缓缓驶过，雨丝斜着落下。镜头缓缓推近。"),
    ("look-3d", "他眨眼、挑了一下眉，露出笑容，头微微一歪；身后的渡船驶过，水面上的灯影晃动。镜头绕着他小幅环绕。"),
    ("look-ancient", "他侧过头，目光一凛，抬手握住背后的刀柄；竹叶纷纷飘落，竹竿随风摇晃，雨雾在林间流动。镜头缓缓推近。"),
    ("look-cyber", "霓虹灯在他脸上扫过，颜色不断变化闪烁；他抬眼直视镜头，装甲上的橙色灯带亮起，身后的全息招牌滚动。镜头缓缓推近。"),
    ("look-origin", "他转过头看向一侧，眨眼，微微一笑，再转回来看着镜头，肩膀放松下来。镜头缓缓推近。"),
    ("look-rain", "雨水顺着他的头发和脸往下淌，他眨眼，抬起头望向远处；身后亮着灯的渡船驶过，雨丝密密地落下。镜头缓缓推近。"),
    ("medium-2d", "二维动画的质感：他的头发和衣领被风吹动，眨眼，转过头来；远处的小船在水面上驶过，雨丝落下，路灯一闪一闪。镜头向右横移。"),
    ("medium-3d", "三维动画的质感：男孩的头发被风吹动，他眨眼，转过头来露出好奇的表情；远处的小船驶过，路灯在水面上映出晃动的光。镜头向右横移。"),
    ("medium-live", "实拍的质感：雨打在他脸上，他眨眼，喉结动了一下，转头望向海面；远处亮着灯的船驶过，路灯在雨里晕开。镜头向右横移。"),
    ("medium-mix", "人物是实拍，身后的山和云是手绘的：颜料一样的云和山像活了一样翻涌流动；他眨眼，转过头来，雨水从头发上滴落。镜头向右横移。"),
    ("medium-sketch", "铅笔手绘动画的质感，线条逐帧轻轻抖动：雨线划过画面，他的头发飘动，转过头来，远处的船驶过。镜头向右横移。"),
    ("medium-stopmo", "定格动画的质感，动作带着一格一格的顿挫：毛毡小人转过头来，眨眼，衣领被风掀动，远处的小船一格一格驶过。镜头向右横移。"),
    ("scene-bridge", "镜头沿着小河向前推进，穿过竹林，朝石桥下的桥洞驶去；河水流动，水面波光闪动，花枝和竹叶摇摆，薄雾从屋檐间飘过。"),
    ("scene-camera", "台灯的光微微晃动，窗帘被风掀起，藤蔓叶子摇摆，灰尘在灯光里飘。镜头贴着桌面从左向右横移，掠过一台台旧相机。"),
    ("scene-dock", "渡船冒着黑烟驶离码头，船尾翻起白浪；雨水从屋檐成串落下，灯在风里摇晃，地上的积水被雨点打得四溅。镜头沿着走廊向前推进。"),
    ("scene-neon", "车流在湿漉漉的马路上驶过，车灯拉出一道道光带，红色霓虹招牌闪烁，雨丝落下，天桥上有人撑着伞走过。镜头缓缓下降并向前推。"),
    ("scene-seacity", "发着蓝光的列车沿着跨海大桥高速驶过，海浪拍打桥墩，城市灯光闪烁，几架飞行器从空中掠过。镜头跟着列车横移。"),
    ("scene-station", "红色列车缓缓驶出站台，车窗的反光一格一格掠过，夕阳在车身上流动，地上的影子跟着移动。镜头沿着站台向前推进。"),
    ("still-1", "他在雨夜的码头上拼命奔跑，手臂大幅摆动，脚下溅起水花，外套被风吹得鼓起。镜头从侧面跟着他一起移动。"),
    ("still-2", "渡船驶离，船尾拖着白浪越走越远，海面起伏，雨雾飘过；他喘着气，肩膀起伏，向前迈了两步。镜头从他肩后缓缓推过去。"),
    ("still-3", "雨水顺着他的头发往下滴，他喘着气，慢慢抬起头，睁开眼睛望向前方；身后的灯在雨里晃动。镜头缓缓推近。"),
    ("still-4", "她按下快门，放下相机露出整张脸，歪头笑了；身后的灯笼摇晃，雨丝落下，头发被风吹动。镜头缓缓推近。"),
    ("still-5", "他回过头，笑了出来，抬手抹了一把脸上的雨水，喘着气；身后的灯光在雨里晃成一片。镜头跟着他小幅移动。"),
    ("still-6", "他笑着朝她走近一步，她举起相机，歪着头笑；雨丝落下，地上的积水映着灯光晃动。镜头绕着两人缓缓环绕。"),
    ("style-cel", "赛璐璐动画的质感：少年迎着风抬头看天，头发大幅飘动，白云在蓝天上飞快流动，远处的渡轮从城市前驶过。镜头从他身后绕到侧面。"),
    ("style-future", "全息光带绕着楼宇旋转，飞行器在空中穿梭，楼体上的灯光向上流动，黄色渡船驶过；他抬起头，光在脸上流过。镜头缓缓推近。"),
    ("style-heal", "树叶在风里摇，阳光的光斑在少年脸上晃动，白云慢慢飘过，渡船在远处驶过；他眨眼，露出微笑。镜头缓缓横移。"),
    ("style-hkneon", "他在夜色里转头望向对岸的霓虹，前景的行人和车灯拖着光影从镜头前掠过，对岸灯火闪烁，渡轮驶过。镜头带一点手持的晃动。"),
    ("style-hollywood", "暴雨里他转头望向海面，乌云翻滚，远处一道闪电亮起，渡船破浪驶过，雨水打在他脸上。镜头一边推近一边环绕。"),
    ("style-ink", "墨色和朱红像颜料在水里晕开一样流动，山间的云雾翻涌，他的头发和衣角飘动，转头远望，渡船缓缓驶过。镜头横移。"),
    ("type-bio", "老人低头看着手里的旧照片，用拇指轻轻摩挲，眼眶湿了，笑了一下，再抬头望向窗外；窗外的光慢慢移动，灰尘在光里飘。镜头缓缓推近。"),
    ("type-commerce", "她对着镜头热情地介绍，把橙色的杯子举到脸旁转了半圈，边说边点头，笑着眨眼；背景里的花枝轻轻晃动。镜头小幅推近。"),
    ("type-drama", "她含着泪说话，嘴唇发抖，眼泪滑下来；他皱着眉，向前逼近一步，喉结动了一下；背景里的人影和灯光晃过。镜头在两人之间缓缓推近。"),
    ("type-film", "他背对镜头朝渡船狂奔，外套甩动，脚下水花四溅；渡船亮着灯正在驶离，雨越下越大。镜头从背后紧紧跟着他。"),
    ("type-product", "杯子缓缓转动，水珠顺着杯壁滑落，身后的水雾和水滴向四周飞溅，一道光从左向右扫过杯身。镜头绕着杯子环绕并推近。"),
    ("type-visit", "女孩举着自拍杆边说边笑，转头看向厨师；厨师把一勺面从锅里捞起，热气腾起，后面的食客在吃饭说笑。镜头手持，轻轻晃动着推近。"),
];
/// 表里没有的图（以后新加的）用这句
const ANY: &str = "画面里的人和物明显地动起来：人物走动、转身、抬手或说话，风、雨、水、烟和光都在变化；镜头跟着主体移动，或者稳稳地向前推进。";
const RULES: &str = "动作幅度要明显、连贯，一眼就能看出是在放视频，不是会动的照片。人物长相、服装、画风和色调跟这张图保持一致。一镜到底，不切镜头，不出现文字、字幕和水印。";
fn prompt(n: &str) -> String { format!("{}{RULES}", MOVES.iter().find(|m| m.0 == n).map_or(ANY, |m| m.1)) }
/// 同时交给中转站几段；超过这么久没结果就算没做成
const AT_ONCE: usize = 2;
const PATIENCE: i64 = 2 * 3600 * 1000;
static LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

fn wall() -> Vec<&'static str> { WALL.split(' ').collect() }
/// 能配短片的图：随附图里除了人像参考照和封面。画面墙上的排前面
fn names(a: &App) -> Vec<String> {
    let w = wall(); let mut l: Vec<String> = std::fs::read_dir(a.dir.join("lib")).into_iter().flatten().flatten().filter_map(|e| e.file_name().to_str().and_then(|n| n.strip_suffix(".jpg")).map(String::from)).filter(|n| !n.starts_with("actor-") && n != "cover").collect();
    l.sort_by_key(|n| (w.iter().position(|x| x == n).unwrap_or(999), n.clone())); l
}
fn file(a: &App, n: &str) -> PathBuf { a.dir.join("live").join(format!("{n}.mp4")) }
fn small(a: &App, n: &str) -> PathBuf { a.dir.join("live").join(format!("{n}.s.mp4")) }
fn state(a: &App) -> Value { let mut v = a.kv("live"); if !v.is_object() { v = json!({}) } for k in ["clips", "jobs"] { if !v[k].is_object() { v[k] = json!({}) } } v }
/// 改状态都走这里，一次一个，免得两处同时写把对方的改动盖掉
async fn edit(a: &App, f: impl FnOnce(&mut Value)) { let _g = LOCK.lock().await; let mut v = state(a); f(&mut v); if let Err(e) = a.set_kv("live", &v) { tracing::warn!("活的画面：状态没有存下来：{e}") } }
/// 做好的短片：名字 → 版本号。换了就变，浏览器不会拿旧的；文件不在了的不算
pub fn clips(a: &App) -> Value { let v = state(a); json!(v["clips"].as_object().unwrap().iter().filter(|(n, _)| file(a, n).is_file() && small(a, n).is_file()).map(|(n, t)| (n.clone(), t.clone())).collect::<serde_json::Map<_, _>>()) }

/// 用哪个模型：管理员勾给做片子用的视频模型里，第一个能照着一张图生成的。时长取它能做的最短的（不短于 5 秒：再短动作展不开）。
/// 清晰度默认 720p：铺满整屏当背景也清楚；管理员可以改成别的档（低一档便宜，只适合小卡片）
async fn model(a: &App) -> Result<(relay::Model, i64, &'static str), String> {
    if !relay::on(a) { return Err("还没有接入中转站。先在上面填好中转站地址和密钥。".into()) }
    if relay::public(a).is_none() { return Err("还没有填“本站公网地址”。中转站要从公网取到原图才能照着做，请先在上面填写。".into()) }
    let m = relay::videos(a).await.into_iter().find(|m| m.id != "preview" && m.mode != "text" && (m.has("i2v") || m.has("keyframe"))).ok_or("勾选的视频模型里没有能照着一张图生成的。请在“选用的模型”的“视频”一行里勾一个支持图生视频的。")?;
    let want = state(a)["tier"].as_str().unwrap_or("720p").to_string();
    let tier = m.tiers.iter().find(|x| x.eq_ignore_ascii_case(&want)).or(m.tiers.iter().find(|x| x.eq_ignore_ascii_case("720p"))).or(m.tiers.first()).cloned().unwrap_or_default();
    let m = m.at(&tier); let secs = m.secs.iter().copied().find(|s| *s >= 5).or(m.secs.last().copied()).ok_or("这个模型没有可用的时长。")?;
    let mode = if m.has("i2v") { "i2v" } else { "keyframe" }; Ok((m, secs, mode))
}
/// 把原图居中裁成 16:9 交给模型当第一帧，拿到中转站的任务号
async fn begin(a: &App, n: &str) -> Result<String, String> {
    let (m, secs, mode) = model(a).await?; let src = media::file_of(a, &format!("lib:{n}")).ok_or("原图找不到了。")?;
    let dir = a.dir.join("tmp"); std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?; let first = dir.join(format!("live-{n}-{}.jpg", token(4)));
    let cut = media::ffmpeg(["-i", &src.to_string_lossy(), "-vf", "scale=1280:720:force_original_aspect_ratio=increase:flags=lanczos,crop=1280:720", "-frames:v", "1", "-q:v", "2", &first.to_string_lossy()].map(String::from).into(), 60).await.map_err(|e| e.to_string());
    let url = match cut { Ok(()) => relay::share(a, &first).await, Err(e) => Err(e) }; let _ = std::fs::remove_file(&first); let url = url?;
    let ratio = if m.ratio("16:9") { "16:9".to_string() } else { m.aspects.first().cloned().unwrap_or_else(|| "16:9".into()) };
    // 只会“首尾帧”的模型：首尾都给这一张，动一圈回到原处
    let mut b = json!({"model": m.id, "prompt": prompt(n), "ratio": ratio, "duration": secs}); if mode == "i2v" { b["mode"] = json!("image_to_video"); b["image_url"] = json!(url) } else { b["mode"] = json!("first_last_frame"); b["image_urls"] = json!([url, url]) }
    if !m.tier.is_empty() { b["resolution"] = json!(m.tier) }
    relay::submit(a, "/openapi/v1/generations", &b, &format!("live-{n}-{}", token(6))).await
}
/// 成品 → 站里用的短片：居中裁成 16:10、每秒 24 帧、不要声音；开头半秒叠到结尾上，放到头正好接回开头。
/// 大的保持原清晰度（最高 800 线，不放大），小样缩到 640×400
async fn finish(a: &App, n: &str, raw: &Path) -> Result<(), String> {
    let p = media::probe(raw).await.map_err(|e| e.to_string())?; let d = p["ms"].as_i64().unwrap_or(0) as f64 / 1000.0; if d < 2.0 { return Err("中转站给的这一段太短，没法用。".into()) }
    // 16:10 里能放下的最大一块，高度封顶 800，宽高都取偶数
    let (w, h) = (p["w"].as_f64().unwrap_or(0.0), p["h"].as_f64().unwrap_or(0.0)); if w < 64.0 || h < 64.0 { return Err("中转站给的这一段读不出画面大小。".into()) }
    let ch = h.min(w / 1.6).min(800.0); let (bw, bh) = (((ch * 1.6 / 2.0).floor() * 2.0) as i64, ((ch / 2.0).floor() * 2.0) as i64);
    let f = 0.5; let (big, sm) = (file(a, n), small(a, n)); std::fs::create_dir_all(big.parent().unwrap()).map_err(|e| e.to_string())?; let k = token(4); let (t1, t2) = (big.with_file_name(format!(".{n}-{k}.mp4")), big.with_file_name(format!(".{n}-{k}.s.mp4")));
    let graph = format!("[0:v]fps=24,scale={bw}:{bh}:force_original_aspect_ratio=increase:flags=lanczos,crop={bw}:{bh},split[a][b];[a]trim=0:{f},setpts=PTS-STARTPTS[h];[b]trim={f}:{d:.3},setpts=PTS-STARTPTS[t];[t][h]xfade=transition=fade:duration={f}:offset={:.3},format=yuv420p,split[v1][v0];[v0]scale=640:400:flags=lanczos[v2]", d - 2.0 * f);
    let enc = |crf: &str, out: &Path| ["-an", "-c:v", "libx264", "-preset", "slow", "-crf", crf, "-g", "48", "-movflags", "+faststart", &out.to_string_lossy()].map(String::from);
    let mut args: Vec<String> = ["-i", &raw.to_string_lossy(), "-filter_complex", &graph, "-map", "[v1]"].map(String::from).into(); args.extend(enc("24", &t1)); args.extend(["-map".to_string(), "[v2]".to_string()]); args.extend(enc("26", &t2));
    let r = media::ffmpeg(args, 300).await.map_err(|e| e.to_string()).and_then(|()| std::fs::rename(&t1, &big).and_then(|()| std::fs::rename(&t2, &sm)).map_err(|e| e.to_string()));
    if r.is_err() { let _ = std::fs::remove_file(&t1); let _ = std::fs::remove_file(&t2); }
    r
}
/// 后台一直看着：排着的交出去，交出去的问结果，做好的收回来
pub async fn worker(a: S) {
    loop {
        tokio::time::sleep(std::time::Duration::from_secs(5)).await;
        let v = state(&a); let jobs = v["jobs"].as_object().unwrap(); if jobs.is_empty() { continue }
        let running = jobs.values().filter(|j| j["st"] == "running").count();
        for (n, j) in jobs.iter().filter(|(_, j)| j["st"] == "running") {
            let ext = j["ext"].as_str().unwrap_or("").to_string(); let late = now() - j["at"].as_i64().unwrap_or(0) > PATIENCE;
            let end: Option<Result<Option<f64>, String>> = match relay::check(&a, &ext).await {
                relay::Task::Done { urls, cost } => { let dir = a.dir.join("tmp"); let _ = std::fs::create_dir_all(&dir);
                    match relay::fetch(&a, &urls[0], &dir, &format!("live-{n}-{}", token(4)), "clip").await { Ok(raw) => { let r = finish(&a, n, &raw).await; let _ = std::fs::remove_file(&raw); Some(r.map(|()| cost)) } Err(e) if late => Some(Err(format!("{e}中转站任务号 {ext}。"))), Err(_) => None } }
                relay::Task::Bad(e) => Some(Err(e)), relay::Task::Wait if late => Some(Err(format!("超过两小时没有结果，请到中转站后台核对任务 {ext}。"))), relay::Task::Wait => None,
            };
            match end { Some(Ok(cost)) => edit(&a, |v| { v["jobs"].as_object_mut().unwrap().remove(n); v["clips"][n] = json!(now()); if let Some(c) = cost { v["spent"] = json!(v["spent"].as_f64().unwrap_or(0.0) + c) } }).await, Some(Err(e)) => edit(&a, |v| { if v["jobs"][n].is_object() { v["jobs"][n] = json!({"st": "failed", "err": e, "at": now()}) } }).await, None => {} }
        }
        if running < AT_ONCE && let Some((n, _)) = jobs.iter().find(|(_, j)| j["st"] == "queued") {
            // 这一张交不出去（余额不够、密钥不对、公网地址不通……），后面排着的多半也一样：一起停下，不一张张去碰
            let r = begin(&a, n).await;
            edit(&a, |v| { if v["jobs"][n]["st"] != "queued" { return } match &r {
                Ok(ext) => v["jobs"][n] = json!({"st": "running", "ext": ext, "at": now()}),
                Err(e) => for j in v["jobs"].as_object_mut().unwrap().values_mut().filter(|j| j["st"] == "queued") { *j = json!({"st": "failed", "err": e, "at": now()}) } } }).await;
        }
    }
}

async fn show(a: &App) -> Value {
    let v = state(a); let all = names(a); let have = clips(a); let jobs = v["jobs"].as_object().unwrap(); let w = wall();
    let count = |st: &str| jobs.values().filter(|j| j["st"] == st).count();
    let missing = |only_wall: bool| all.iter().filter(|n| have[n.as_str()].is_null() && !jobs.get(n.as_str()).is_some_and(|j| j["st"] != "failed") && (!only_wall || w.contains(&n.as_str()))).count();
    // 各档清晰度的价格一起给出，换档时不用再问一遍
    let (model, why, each, tier, tiers) = match model(a).await {
        Ok((m, secs, mode)) => { let tiers: Vec<Value> = m.tiers.iter().map(|t| { let x = m.clone().at(t); json!({"id": t, "each": x.secs.contains(&secs).then(|| x.points(mode, secs)).flatten()}) }).collect();
            (json!(format!("{} · {} 秒", m.name, secs)), Value::Null, json!(m.points(mode, secs)), json!(m.tier), json!(tiers)) }
        Err(e) => (Value::Null, json!(e), Value::Null, Value::Null, json!([])) };
    // 每一张的情况：做好了（带版本号）、排着、在做、没做成，还是没做过。逐张查看和重做用
    let items: Vec<Value> = all.iter().map(|n| { let j = jobs.get(n.as_str()); json!({"name": n, "v": have[n.as_str()], "st": j.map_or(Value::Null, |j| j["st"].clone()), "error": j.map_or(Value::Null, |j| j["err"].clone())}) }).collect();
    json!({"items": items, "total": all.len(), "ready": all.iter().filter(|n| !have[n.as_str()].is_null()).count(), "queued": count("queued"), "running": count("running"), "failed": jobs.iter().filter(|(_, j)| j["st"] == "failed").map(|(n, j)| json!({"name": n, "error": j["err"]})).collect::<Vec<_>>(),
        "todo": {"wall": missing(true), "all": missing(false)}, "model": model, "why": why, "each": each, "tier": tier, "tiers": tiers, "spent": v["spent"]})
}
pub async fn get(Admin(_): Admin, State(a): State<S>) -> R { Ok(Json(show(&a).await)) }
/// which：one 先做一张看看效果，wall 只做首页画面墙上还没有的，all 做全部还没有的，failed 把没做成的再做一遍。
/// names：点名做这几张，已经有短片的也重做（新的做好才换掉旧的）
pub async fn start(Admin(_): Admin, State(a): State<S>, Json(b): Json<Value>) -> R {
    if let Some(t) = b["tier"].as_str().filter(|t| !t.is_empty() && t.len() < 12) { edit(&a, |v| v["tier"] = json!(t)).await }
    model(&a).await.map_err(bad)?; let which = b["which"].as_str().unwrap_or("wall"); let all = names(&a); let have = clips(&a); let w = wall();
    let named: Vec<String> = b["names"].as_array().into_iter().flatten().filter_map(|x| x.as_str().map(String::from)).filter(|n| all.contains(n)).collect();
    edit(&a, |v| { let jobs = v["jobs"].as_object_mut().unwrap(); let mut one = false; for n in &all {
        let st = jobs.get(n).map(|j| j["st"].as_str().unwrap_or("").to_string()); if matches!(st.as_deref(), Some("queued" | "running")) { continue }
        let none = have[n.as_str()].is_null(); let take = if b["names"].is_array() { named.contains(n) } else { none && match which { "failed" => st.as_deref() == Some("failed"), "all" => true, "one" => !one && w.contains(&n.as_str()), _ => w.contains(&n.as_str()) } };
        if take { one = true; jobs.insert(n.clone(), json!({"st": "queued", "at": now()})); } } }).await;
    Ok(Json(show(&a).await))
}
/// 不带参数：还没交出去的不做了（已经交给中转站的会做完）。带 ?clips：做好的短片也全部撤掉，画面变回静态图
pub async fn stop(Admin(_): Admin, State(a): State<S>, Query(q): Query<std::collections::HashMap<String, String>>) -> R {
    let wipe = q.contains_key("clips");
    edit(&a, |v| { v["jobs"].as_object_mut().unwrap().retain(|_, j| j["st"] == "running"); if wipe { v["clips"] = json!({}) } }).await;
    if wipe { for e in std::fs::read_dir(a.dir.join("live")).into_iter().flatten().flatten() { let _ = std::fs::remove_file(e.path()); } }
    Ok(Json(show(&a).await))
}
/// 短片文件，谁都能取（和随附图一样是站里的装饰）。地址里带着版本号，可以长期缓存
pub async fn serve(State(a): State<S>, P(n): P<String>, r: Request) -> Response {
    let ok = n.strip_suffix(".mp4").map(|x| x.strip_suffix(".s").unwrap_or(x)).is_some_and(|x| !x.is_empty() && x.len() < 60 && x.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')); if !ok { return gone().into_response() }
    let mut o = tower_http::services::ServeFile::new(a.dir.join("live").join(n)).oneshot(r).await.into_response();
    if o.status().is_success() { o.headers_mut().insert("cache-control", axum::http::HeaderValue::from_static("public, max-age=31536000, immutable")); } o
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn wall_names_are_plain() { let w = wall(); assert_eq!(w.len(), 32); assert!(w.iter().all(|n| n.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-'))); }
    #[test]
    fn every_picture_has_its_own_move() {
        // 画面墙上的每一张都有专门写的动法，互不相同；没写到的用通用的那句
        for n in wall() { assert!(MOVES.iter().any(|m| m.0 == n), "{n}") }
        let mut seen = std::collections::HashSet::new(); for m in MOVES { assert!(seen.insert(m.0), "{}", m.0); assert!(m.1.contains("镜头"), "{}", m.0) }
        assert!(prompt("still-1").starts_with("他在雨夜的码头上拼命奔跑") && prompt("still-1").ends_with(RULES)); assert!(prompt("zz-new").starts_with(ANY));
    }
    #[tokio::test]
    async fn queue_and_clips() {
        let (a, _d) = crate::app::tests::app(); std::fs::create_dir_all(a.dir.join("lib")).unwrap(); for n in ["still-1", "type-film", "actor-ahe", "cover", "zz-extra"] { std::fs::write(a.dir.join("lib").join(format!("{n}.jpg")), b"x").unwrap(); }
        // 画面墙上的排前面，人像和封面不算
        assert_eq!(names(&a), ["still-1", "type-film", "zz-extra"]);
        edit(&a, |v| { v["clips"]["still-1"] = json!(5); v["clips"]["gone"] = json!(6); v["jobs"]["type-film"] = json!({"st": "failed", "err": "x"}) }).await;
        // 文件不在的不报给浏览器
        assert_eq!(clips(&a), json!({})); std::fs::create_dir_all(a.dir.join("live")).unwrap(); std::fs::write(file(&a, "still-1"), b"v").unwrap(); assert_eq!(clips(&a), json!({})); std::fs::write(small(&a, "still-1"), b"v").unwrap(); assert_eq!(clips(&a), json!({"still-1": 5}));
        let s = show(&a).await; assert_eq!((s["total"].as_i64(), s["ready"].as_i64(), s["failed"].as_array().unwrap().len()), (Some(3), Some(1), 1));
        // 没接中转站时说清楚为什么不能做
        assert!(s["why"].as_str().unwrap().contains("中转站")); assert_eq!((s["todo"]["wall"].as_i64(), s["todo"]["all"].as_i64()), (Some(1), Some(2)));
        // 逐张的情况：做好的带版本号，没做成的带原因
        let it = |n: &str| s["items"].as_array().unwrap().iter().find(|i| i["name"] == n).cloned().unwrap(); assert_eq!(it("still-1")["v"], 5); assert_eq!((it("type-film")["st"].as_str(), it("type-film")["error"].as_str()), (Some("failed"), Some("x"))); assert!(it("zz-extra")["st"].is_null() && it("zz-extra")["v"].is_null());
    }
}
