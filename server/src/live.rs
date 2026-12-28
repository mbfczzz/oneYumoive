//! 活的画面：站里随附的图（首页的画面墙、挑类型和画风的卡片）各配一段几秒的短片，图就能动起来。
//! 短片由管理员在“设置”里点一下才开始做：交给视频模型照着原图生成（图生视频），做好以后裁成 16:10、
//! 首尾接上、压小，存到 data/live/，所有人打开网站都能看到。不点就什么都不做，也不花钱。
//! 每张图存两份：名字.mp4 是大的（铺满整屏的背景用），名字.s.mp4 是 640 宽的小样（卡片和首页画面墙用）。
use crate::app::*;
use crate::{media, relay};
use axum::extract::{Json, Path as P, Query, Request, State};
use axum::response::{IntoResponse, Response};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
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
/// 同时交给模型服务几段
const AT_ONCE: usize = 2;
static LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

fn wall() -> Vec<&'static str> { WALL.split(' ').collect() }
/// 能配短片的图：随附图里除了人像参考照和封面。画面墙上的排前面
fn names(a: &App) -> Vec<String> {
    let w = wall(); let mut l: Vec<String> = std::fs::read_dir(a.dir.join("lib")).into_iter().flatten().flatten().filter_map(|e| e.file_name().to_str().and_then(|n| n.strip_suffix(".jpg")).map(String::from)).filter(|n| !n.starts_with("actor-") && n != "cover").collect();
    l.sort_by_key(|n| (w.iter().position(|x| x == n).unwrap_or(999), n.clone())); l
}
fn file(a: &App, n: &str) -> PathBuf { a.dir.join("live").join(format!("{n}.mp4")) }
fn small(a: &App, n: &str) -> PathBuf { a.dir.join("live").join(format!("{n}.s.mp4")) }
/// 模型服务做好、本机还没处理成的原片
fn raw(a: &App, n: &str) -> PathBuf { a.dir.join("live").join(format!(".{n}.raw.mp4")) }
fn state(a: &App) -> Value { let mut v = a.kv("live"); if !v.is_object() { v = json!({}) } for k in ["clips", "jobs", "of"] { if !v[k].is_object() { v[k] = json!({}) } } v }
/// 改状态都走这里，一次一个，免得两处同时写把对方的改动盖掉。返回存上了没有
async fn edit(a: &App, f: impl FnOnce(&mut Value)) -> bool { let _g = LOCK.lock().await; let mut v = state(a); f(&mut v); a.set_kv("live", &v).inspect_err(|e| tracing::warn!("活的画面：状态没有存下来：{e}")).is_ok() }
/// 做好的短片：名字 → 版本号。换了就变，浏览器不会拿旧的；文件不在了的不算
/// 一张随附图现在的指纹（内容摘要的开头）。短片是照着某一版图做的，存的时候记下那一版的指纹（状态里的 of；
/// 本机没处理成、原片留下来的那一段记在 raw 里，接着处理时用它）：
/// 以后图换了，照旧图做的短片就不能再盖在新图上。同一个文件没动过就不重算
fn print(a: &App, n: &str) -> String {
    static SEEN: std::sync::Mutex<Option<HashMap<PathBuf, (u64, Option<std::time::SystemTime>, String)>>> = std::sync::Mutex::new(None);
    let f = a.dir.join("lib").join(format!("{n}.jpg")); let Ok(m) = std::fs::metadata(&f) else { return String::new() }; let k = (m.len(), m.modified().ok());
    let mut g = SEEN.lock().unwrap_or_else(|e| e.into_inner()); let c = g.get_or_insert_with(HashMap::new); if let Some(x) = c.get(&f) && (x.0, x.1) == k { return x.2.clone() }
    let h: String = std::fs::read(&f).map(|b| Sha256::digest(&b)[..8].iter().map(|b| format!("{b:02x}")).collect()).unwrap_or_default(); c.insert(f, (k.0, k.1, h.clone())); h
}
/// 能放的短片：两份文件都在，而且是照现在这一版图做的。图换过的不报给浏览器，在“设置”里算没做过
pub fn clips(a: &App) -> Value { let v = state(a); json!(v["clips"].as_object().unwrap().iter().filter(|(n, _)| file(a, n).is_file() && small(a, n).is_file() && v["of"][n.as_str()].as_str().is_some_and(|x| !x.is_empty() && x == print(a, n))).map(|(n, t)| (n.clone(), t.clone())).collect::<serde_json::Map<_, _>>()) }

fn ready(a: &App) -> Result<(), String> {
    if !relay::on(a) { return Err("还没有接入模型服务。先在上面填好模型服务地址和密钥。".into()) }
    if relay::public(a).is_none() { return Err("还没有填“本站公网地址”。模型服务要从公网取到原图才能照着做，请先在上面填写。".into()) } Ok(())
}
/// 用哪个模型：本站开着的视频模型里，第一个能照着一张图生成的。时长取它能做的最短的（不短于 5 秒：再短动作展不开）。
/// 清晰度默认 720p：铺满整屏当背景也清楚；没有 720p 的用模型自己的默认档。管理员可以改成别的档（低一档便宜，只适合小卡片）
async fn model(a: &App, tier: Option<&str>) -> Result<(relay::Model, i64, &'static str), String> {
    ready(a)?; let m = relay::videos(a).await.into_iter().find(|m| m.id != "preview" && m.mode != "text" && (m.has("i2v") || m.has("keyframe"))).ok_or("开着的视频模型里没有能照着一张图生成的。请在“用哪些模型”的“视频”一行里打开一个支持图生视频的。")?;
    let want = tier.map_or_else(|| state(a)["tier"].as_str().unwrap_or("720p").to_string(), String::from);
    let tier = m.tiers.iter().find(|x| x.eq_ignore_ascii_case(&want)).or(m.tiers.iter().find(|x| x.eq_ignore_ascii_case("720p"))).cloned().unwrap_or(m.tier.clone());
    let m = m.at(&tier); let secs = m.secs.iter().copied().find(|s| *s >= 5).or(m.secs.last().copied()).ok_or("这个模型没有可用的时长。")?;
    let mode = if m.has("i2v") { "i2v" } else { "keyframe" }; Ok((m, secs, mode))
}
fn alike(x: Option<f64>, y: Option<f64>) -> bool { x.zip(y).map_or(x == y, |(x, y)| (x - y).abs() < 0.005) }
/// 这一张排上的时候说好的：模型、清晰度、秒数、价格。后来换了模型、改了清晰度的不影响它；模型服务改了价，就不能不声不响地按新价做
async fn agreed(a: &App, j: &Value) -> Result<(relay::Model, i64, &'static str), String> {
    let Some(id) = j["model"].as_str() else { return model(a, None).await }; ready(a)?;
    let (tier, secs, mode) = (j["tier"].as_str().unwrap_or(""), j["secs"].as_i64().unwrap_or(0), if j["mode"] == "i2v" { "i2v" } else { "keyframe" });
    relay::videos(a).await.into_iter().find(|m| m.id == id && (tier.is_empty() || m.tiers.iter().any(|t| t == tier))).map(|m| m.at(tier)).filter(|m| m.secs.contains(&secs) && m.has(mode) && alike(m.points(mode, secs), j["cost"].as_f64())).map(|m| (m, secs, mode))
        .ok_or_else(|| "排上以后，这个模型在模型服务里改了价，或者已经不用了。这一张没有交出去，也没有花积分，请看过新的价格再点一次。".into())
}
/// 把原图居中裁成 16:9 交给模型当第一帧，拿到模型服务的任务号和这一段的价格。None：准备的时候管理员说不做了
async fn begin(a: &App, n: &str, j: &Value) -> Result<Option<(String, Option<f64>)>, String> {
    let (m, secs, mode) = agreed(a, j).await?; let src = media::file_of(a, &format!("lib:{n}")).ok_or("原图找不到了。")?; let of = print(a, n);
    let dir = a.dir.join("tmp"); std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?; let first = dir.join(format!("live-{n}-{}.jpg", token(4)));
    let cut = media::ffmpeg(["-i", &src.to_string_lossy(), "-vf", "scale=1280:720:force_original_aspect_ratio=increase:flags=lanczos,crop=1280:720", "-frames:v", "1", "-q:v", "2", &first.to_string_lossy()].map(String::from).into(), 60).await.map_err(|e| e.to_string());
    let url = match cut { Ok(()) => relay::share(a, &first, None).await, Err(e) => Err(e) }; let _ = std::fs::remove_file(&first); let url = url?;
    let ratio = if m.ratio("16:9") { "16:9".to_string() } else { m.aspects.first().cloned().unwrap_or_else(|| "16:9".into()) };
    // 只会“首尾帧”的模型：首尾都给这一张，动一圈回到原处
    let mut b = json!({"model": m.id, "prompt": prompt(n), "ratio": ratio, "duration": secs}); if mode == "i2v" { b["mode"] = json!("image_to_video"); b["image_url"] = json!(url) } else { b["mode"] = json!("first_last_frame"); b["image_urls"] = json!([url, url]) }
    if !m.tier.is_empty() { b["resolution"] = json!(m.tier) }
    // 交之前先记一笔：这时候重启，不会再交第二次；按了停止，也不会把已经花了钱的一段丢掉。记不上（磁盘满了）就先不交。
    // 准备的这会儿撤掉了、又按别的清晰度重新排上的，说好的已经不是手里这一份：也不交，下一轮照新的来
    let (key, cost) = (format!("live-{n}-{}", token(6)), m.points(mode, secs));
    let mut go = false; let kept = edit(a, |v| if v["jobs"][n] == *j { v["jobs"][n]["sent"] = json!(key); v["jobs"][n]["cost"] = json!(cost); v["jobs"][n]["of"] = json!(of); go = true }).await; if !go || !kept { return Ok(None) }
    relay::submit(a, "/openapi/v1/generations", &b, &key).await.map(|id| Some((id, cost)))
}
/// 成品 → 站里用的短片：居中裁成 16:10、每秒 24 帧、不要声音；开头半秒叠到结尾上，放到头正好接回开头。
/// 大的保持原清晰度（最高 800 线，不放大），小样缩到 640×400
async fn finish(a: &App, n: &str, raw: &Path) -> Result<(), String> {
    let p = media::probe(raw).await.map_err(|e| e.to_string())?; let d = p["ms"].as_i64().unwrap_or(0) as f64 / 1000.0; if d < 2.0 { return Err("模型服务给的这一段太短，没法用。".into()) }
    // 16:10 里能放下的最大一块，高度封顶 800，宽高都取偶数
    let (w, h) = (p["w"].as_f64().unwrap_or(0.0), p["h"].as_f64().unwrap_or(0.0)); if w < 64.0 || h < 64.0 { return Err("模型服务给的这一段读不出画面大小。".into()) }
    let ch = h.min(w / 1.6).min(800.0); let (bw, bh) = (((ch * 1.6 / 2.0).floor() * 2.0) as i64, ((ch / 2.0).floor() * 2.0) as i64);
    let f = 0.5; let (big, sm) = (file(a, n), small(a, n)); std::fs::create_dir_all(big.parent().unwrap()).map_err(|e| e.to_string())?; let k = token(4); let (t1, t2) = (big.with_file_name(format!(".{n}-{k}.mp4")), big.with_file_name(format!(".{n}-{k}.s.mp4")));
    let graph = format!("[0:v]fps=24,scale={bw}:{bh}:force_original_aspect_ratio=increase:flags=lanczos,crop={bw}:{bh},split[a][b];[a]trim=0:{f},setpts=PTS-STARTPTS[h];[b]trim={f}:{d:.3},setpts=PTS-STARTPTS[t];[t][h]xfade=transition=fade:duration={f}:offset={:.3},format=yuv420p,split[v1][v0];[v0]scale=640:400:flags=lanczos[v2]", d - 2.0 * f);
    let enc = |crf: &str, out: &Path| ["-an", "-c:v", "libx264", "-preset", "slow", "-crf", crf, "-g", "48", "-movflags", "+faststart", &out.to_string_lossy()].map(String::from);
    let mut args: Vec<String> = ["-i", &raw.to_string_lossy(), "-filter_complex", &graph, "-map", "[v1]"].map(String::from).into(); args.extend(enc("24", &t1)); args.extend(["-map".to_string(), "[v2]".to_string()]); args.extend(enc("26", &t2));
    let r = media::ffmpeg(args, 300).await.map_err(|e| e.to_string()).and_then(|()| std::fs::rename(&t1, &big).and_then(|()| std::fs::rename(&t2, &sm)).map_err(|e| e.to_string()));
    if r.is_err() { let _ = std::fs::remove_file(&t1); let _ = std::fs::remove_file(&t2); }
    r
}
/// 交了一半就断掉的
fn cut_off(j: &Value) -> bool { j["st"] == "queued" && !j["sent"].is_null() }
/// 说不准收没收单的：积分可能已经扣着。成批做的时候跳过它，核对过了再一张张点
fn doubt(j: &Value) -> bool { j["st"] == "failed" && relay::in_doubt(j["err"].as_str().unwrap_or("")) }
/// 前面有一张交不出去，后面排着的先停下，它们自己没有交、也没有花积分
const HALTED: &str = "还没有开始做，也没有花积分。前面有一张没有交成，后面排着的先停下了。";
/// 把模型服务做好的一段变成站里用的。没处理成就把原片留下，再做这一张时直接接着处理，不用再花积分
async fn settle(a: &App, n: &str, f: &Path) -> Result<(), String> {
    let r = finish(a, n, f).await; let keep = raw(a, n); if r.is_ok() { let _ = std::fs::remove_file(f); let _ = std::fs::remove_file(&keep); return r }
    // 太短、读不出画面的留着也没用，下次重新生成。这会儿没查成的不算，先留着
    let good = match media::probe(f).await { Ok(p) => p["ms"].as_i64().unwrap_or(0) >= 2000 && p["w"].as_i64().unwrap_or(0) >= 64 && p["h"].as_i64().unwrap_or(0) >= 64, Err(e) => !media::broken(&e) }; if !good { let _ = std::fs::remove_file(f); return r }
    let kept = f == keep || std::fs::create_dir_all(keep.parent().unwrap()).is_ok() && std::fs::rename(f, &keep).is_ok(); if !kept { let _ = std::fs::remove_file(f); }
    r.map_err(|e| if kept { format!("{e}模型服务做好的原片已经留下，再点一次会接着处理，不再花积分。") } else { e })
}
/// 模型服务说忙，这一张没有收，也没有扣：接着排。这期间管理员说不做了的，就撤掉
fn again(v: &mut Value, n: &str) { let j = &mut v["jobs"][n]; if j["stop"] == true { v["jobs"].as_object_mut().unwrap().remove(n); } else if let Some(o) = j.as_object_mut() { o.remove("sent"); } }
fn failed(e: &str) -> Value { json!({"st": "failed", "err": e, "at": now()}) }
/// 后台一直看着：排着的交出去，交出去的问结果，做好的收回来
pub async fn worker(a: S) {
    // 没问到、没取到的次数，下一次什么时候再取；模型服务说忙的，歇到什么时候、连着几次了
    let mut tries: HashMap<String, (relay::Tries, i64)> = HashMap::new(); let (mut hold, mut full) = (0, 0u32);
    loop {
        tokio::time::sleep(std::time::Duration::from_secs(5)).await;
        // 走到这里还停在“正在交”的，是上次停机时没交完的：模型服务可能已经收单，不能再交；拿原来的编号问回来（relay::resume），问不回来就照实说
        for (n, j) in state(&a)["jobs"].as_object().unwrap().iter().filter(|(_, j)| cut_off(j)) {
            let said = match relay::answer(&a, j["sent"].as_str().unwrap_or("")) { Some(None) => continue, Some(Some(r)) => r, None => Err(relay::UNSURE.into()) };
            edit(&a, |v| if v["jobs"][n]["sent"] == j["sent"] { match &said { Ok(id) => v["jobs"][n] = json!({"st": "running", "ext": id, "at": now(), "cost": j["cost"], "of": j["of"]}), Err(e) if relay::busy(e) => again(v, n), Err(e) => v["jobs"][n] = failed(e) } }).await;
        }
        let v = state(&a); let jobs = v["jobs"].as_object().unwrap(); if jobs.is_empty() { continue }
        let running = jobs.values().filter(|j| j["st"] == "running").count();
        for (n, j) in jobs.iter().filter(|(_, j)| j["st"] == "running") {
            let ext = j["ext"].as_str().unwrap_or("").to_string(); if tries.get(&ext).is_some_and(|x| now() < x.1) { continue } let (t, mut bad) = (relay::check(&a, &ext).await, false);
            let mut end: Option<Result<Option<f64>, String>> = match &t {
                relay::Task::Bad(e) => Some(Err(e.clone())), relay::Task::Wait | relay::Task::Away => None,
                relay::Task::Done { urls, cost } => { let dir = a.dir.join("tmp"); let _ = std::fs::create_dir_all(&dir);
                    match relay::fetch(&a, &urls[0], &dir, &format!("live-{n}-{}", token(4)), "clip").await { Ok(f) => match media::examine(&f, |i| i["video"] == true).await { Ok(_) => Some(settle(&a, n, &f).await.map(|()| j["cost"].as_f64().or(*cost))), Err((_, b)) => { bad = b; None } }, Err(_) => None } }
            };
            // 还没有拿到：接着等，做好了取不下来的隔久一点再取。等得太久、取回来总是打不开的，才算没成
            if end.is_none() { let x = tries.entry(ext.clone()).or_default(); end = x.0.look(&t, bad, j["at"].as_i64().unwrap_or(0), &ext).map(Err); x.1 = if matches!(t, relay::Task::Done { .. }) { now() + x.0.pause() } else { 0 } } if end.is_some() { tries.remove(&ext); }
            match end { Some(Ok(cost)) => { let of = j["of"].as_str().filter(|x| !x.is_empty()).map_or_else(|| print(&a, n), String::from); edit(&a, |v| { v["jobs"].as_object_mut().unwrap().remove(n); v["clips"][n] = json!(now()); v["of"][n] = json!(of); if let Some(c) = cost { v["spent"] = json!(v["spent"].as_f64().unwrap_or(0.0) + c) } }).await; } Some(Err(e)) => { let kept = raw(&a, n).is_file(); edit(&a, |v| { if v["jobs"][n].is_object() { v["jobs"][n] = failed(&e) } if kept { v["raw"][n] = j["of"].clone() } }).await; } None => {} }
        }
        if now() >= hold && running < AT_ONCE && let Some((n, j)) = jobs.iter().find(|(_, j)| j["st"] == "queued" && !cut_off(j)) {
            // 上次模型服务已经做好、只差本机处理的：接着处理，不再交
            if raw(&a, n).is_file() { let r = settle(&a, n, &raw(&a, n)).await; let of = v["raw"][n.as_str()].as_str().filter(|x| !x.is_empty()).map_or_else(|| print(&a, n), String::from);
                edit(&a, |v| match r { Ok(()) => { v["jobs"].as_object_mut().unwrap().remove(n); v["clips"][n] = json!(now()); v["of"][n] = json!(of); if let Some(o) = v["raw"].as_object_mut() { o.remove(n); } } Err(e) => v["jobs"][n] = failed(&e) }).await; continue }
            let r = begin(&a, n, j).await;
            // 模型服务说忙：放回去排着，歇一会儿再交，一次比一次久，最多五分钟。连着三十次都这样才算没成
            if let Err(e) = &r && relay::busy(e) && full < 30 { full += 1; hold = now() + (30_000i64 << full.min(4)).min(300_000); edit(&a, |v| again(v, n)).await; continue } full = 0;
            // 这一张交不出去（余额不够、密钥不对、公网地址不通……），后面排着的多半也一样：一起停下，不一张张去碰
            edit(&a, |v| { match &r {
                Ok(Some((ext, cost))) => v["jobs"][n] = json!({"st": "running", "ext": ext, "at": now(), "cost": cost, "of": v["jobs"][n]["of"]}), Ok(None) => {}
                Err(e) => { if v["jobs"][n].is_object() { v["jobs"][n] = failed(e) } for j in v["jobs"].as_object_mut().unwrap().values_mut().filter(|j| j["st"] == "queued" && !cut_off(j)) { *j = failed(HALTED) } } } }).await;
        }
    }
}

async fn show(a: &App) -> Value {
    let v = state(a); let all = names(a); let have = clips(a); let jobs = v["jobs"].as_object().unwrap(); let w = wall();
    let count = |st: &str| jobs.values().filter(|j| j["st"] == st).count();
    // 真正的原因排前面，被带停的排后面
    let mut failed: Vec<Value> = jobs.iter().filter(|(_, j)| j["st"] == "failed").map(|(n, j)| json!({"name": n, "error": j["err"], "unsure": doubt(j)})).collect(); failed.sort_by_key(|x| x["error"] == HALTED);
    let missing = |only_wall: bool| all.iter().filter(|n| have[n.as_str()].is_null() && !jobs.get(n.as_str()).is_some_and(|j| j["st"] != "failed" || doubt(j)) && (!only_wall || w.contains(&n.as_str()))).count();
    // 各档清晰度的价格一起给出，换档时不用再问一遍
    let (model, why, each, tier, tiers) = match model(a, None).await {
        Ok((m, secs, mode)) => { let tiers: Vec<Value> = m.tiers.iter().map(|t| { let x = m.clone().at(t); json!({"id": t, "each": x.secs.contains(&secs).then(|| x.points(mode, secs)).flatten()}) }).collect();
            (json!(format!("{} · {} 秒", m.name, secs)), Value::Null, json!(m.points(mode, secs)), json!(m.tier), json!(tiers)) }
        Err(e) => (Value::Null, json!(e), Value::Null, Value::Null, json!([])) };
    // 每一张的情况：做好了（带版本号）、排着、在做、没做成，还是没做过。逐张查看和重做用
    let items: Vec<Value> = all.iter().map(|n| { let j = jobs.get(n.as_str()); json!({"name": n, "v": have[n.as_str()], "st": j.map_or(Value::Null, |j| j["st"].clone()), "error": j.map_or(Value::Null, |j| j["err"].clone()), "unsure": j.is_some_and(doubt)}) }).collect();
    json!({"items": items, "total": all.len(), "ready": all.iter().filter(|n| !have[n.as_str()].is_null()).count(), "queued": count("queued"), "running": count("running"), "failed": failed,
        "todo": {"wall": missing(true), "all": missing(false)}, "model": model, "why": why, "each": each, "tier": tier, "tiers": tiers, "spent": v["spent"]})
}
pub async fn get(Admin(_): Admin, State(a): State<S>) -> R { Ok(Json(show(&a).await)) }
/// which：one 先做一张看看效果，wall 只做首页画面墙上还没有的，all 做全部还没有的，failed 把没做成的再做一遍。
/// 说不准扣没扣积分的，成批做时都跳过。names：点名做这几张，已经有短片的也重做（新的做好才换掉旧的）。
/// 模型、清晰度、秒数和价格按点下去的这一刻定，跟着每一张走；each 是页面上写的每段价格，对不上就先不做
pub async fn start(Admin(_): Admin, State(a): State<S>, Json(b): Json<Value>) -> R {
    let t = b["tier"].as_str().filter(|t| !t.is_empty() && t.len() < 12); let (m, secs, mode) = model(&a, t).await.map_err(bad)?; let cost = m.points(mode, secs);
    if b["each"].is_number() && !alike(b["each"].as_f64(), cost) { return Err(err(409, "price", "价格刚刚变过，还没有开始做，也没有花积分。请看过新的价格再点一次。", json!({}))) }
    if let Some(t) = t { edit(&a, |v| v["tier"] = json!(t)).await; } let order = json!({"st": "queued", "at": now(), "model": m.id, "tier": m.tier, "secs": secs, "mode": mode, "cost": cost}); let which = b["which"].as_str().unwrap_or("wall"); let all = names(&a); let have = clips(&a); let w = wall();
    let named: Vec<String> = b["names"].as_array().into_iter().flatten().filter_map(|x| x.as_str().map(String::from)).filter(|n| all.contains(n)).collect();
    // “先做一张看看”只在什么都还没做的时候才做：开着两个页面各点一次，也只做一张
    let kept = edit(&a, |v| { let jobs = v["jobs"].as_object_mut().unwrap(); let mut one = have.as_object().is_some_and(|h| !h.is_empty()) || jobs.values().any(|j| j["st"] == "queued" || j["st"] == "running"); for n in &all {
        let st = jobs.get(n).map(|j| j["st"].as_str().unwrap_or("").to_string()); if matches!(st.as_deref(), Some("queued" | "running")) { continue }
        // 重做没成的，原来有短片的也算在内
        let none = have[n.as_str()].is_null(); let sure = !jobs.get(n).is_some_and(doubt); let take = if b["names"].is_array() { named.contains(n) } else { sure && match which { "failed" => st.as_deref() == Some("failed"), "all" => none, "one" => none && !one && w.contains(&n.as_str()), _ => none && w.contains(&n.as_str()) } };
        if take { one = true; jobs.insert(n.clone(), order.clone()); } } }).await;
    if !kept { return Err(err(507, "full", "没有存上，所以没有开始做，也没有花积分。服务器的磁盘可能满了。", json!({}))) } Ok(Json(show(&a).await))
}
/// 不带参数：还没交出去的不做了（已经交给模型服务的会做完）。带 ?clips：做好的短片也全部撤掉，画面变回静态图。
/// 说不准扣没扣积分的留着：忘了它们，下一次成批做就会闷头再花一份
pub async fn stop(Admin(_): Admin, State(a): State<S>, Query(q): Query<std::collections::HashMap<String, String>>) -> R {
    let wipe = q.contains_key("clips");
    edit(&a, |v| { let l = v["jobs"].as_object_mut().unwrap(); l.retain(|_, j| j["st"] == "running" || cut_off(j) || doubt(j)); for j in l.values_mut().filter(|j| cut_off(j)) { j["stop"] = json!(true) } if wipe { v["clips"] = json!({}); v["of"] = json!({}); v["raw"] = json!({}) } }).await;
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
        let of = print(&a, "still-1"); edit(&a, |v| { v["clips"]["still-1"] = json!(5); v["of"]["still-1"] = json!(of); v["clips"]["gone"] = json!(6); v["jobs"]["type-film"] = json!({"st": "failed", "err": "x"}) }).await;
        // 文件不在的不报给浏览器
        assert_eq!(clips(&a), json!({})); std::fs::create_dir_all(a.dir.join("live")).unwrap(); std::fs::write(file(&a, "still-1"), b"v").unwrap(); assert_eq!(clips(&a), json!({})); std::fs::write(small(&a, "still-1"), b"v").unwrap(); assert_eq!(clips(&a), json!({"still-1": 5}));
        let s = show(&a).await; assert_eq!((s["total"].as_i64(), s["ready"].as_i64(), s["failed"].as_array().unwrap().len()), (Some(3), Some(1), 1));
        // 正在交的那一刻按“不做了”：这一段的钱可能已经花了，留着等结果；没交的才撤掉
        edit(&a, |v| { v["jobs"]["still-1"] = json!({"st": "queued", "sent": true}); v["jobs"]["zz-extra"] = json!({"st": "queued"}) }).await; let boss = || Admin(User { id: "u".into(), name: "a".into(), admin: true, points: 0 });
        let v = stop(boss(), State(a.clone()), Query(Default::default())).await.unwrap().0; assert_eq!((v["queued"].as_i64(), v["failed"].as_array().unwrap().len()), (Some(1), 0)); assert!(state(&a)["jobs"].as_object().unwrap().values().all(cut_off)); edit(&a, |v| v["jobs"] = json!({"type-film": {"st": "failed", "err": "x"}})).await;
        // 准备的时候撤掉的，不会再交出去
        assert!(!cut_off(&json!({"st": "queued"})) && !cut_off(&json!({"st": "running", "sent": true}))); let s = show(&a).await;
        // 没接模型服务时说清楚为什么不能做
        assert!(s["why"].as_str().unwrap().contains("模型服务")); assert_eq!((s["todo"]["wall"].as_i64(), s["todo"]["all"].as_i64()), (Some(1), Some(2)));
        // 逐张的情况：做好的带版本号，没做成的带原因
        let it = |n: &str| s["items"].as_array().unwrap().iter().find(|i| i["name"] == n).cloned().unwrap(); assert_eq!(it("still-1")["v"], 5); assert_eq!((it("type-film")["st"].as_str(), it("type-film")["error"].as_str()), (Some("failed"), Some("x"))); assert!(it("zz-extra")["st"].is_null() && it("zz-extra")["v"].is_null());
    }
    /// 短片是照着某一版图做的：图换了，旧短片不再盖上来，在“设置”里算没做过；没记过是照哪一版做的也一样。图换回去就又能放
    #[tokio::test]
    async fn a_clip_belongs_to_its_picture() {
        let (a, d) = crate::app::tests::app(); let pic = a.dir.join("lib/still-1.jpg"); std::fs::create_dir_all(a.dir.join("lib")).unwrap(); std::fs::create_dir_all(a.dir.join("live")).unwrap(); std::fs::write(&pic, b"first").unwrap();
        for f in [file(&a, "still-1"), small(&a, "still-1")] { std::fs::write(f, b"v").unwrap() } let of = print(&a, "still-1"); assert_eq!(of.len(), 16);
        edit(&a, |v| v["clips"]["still-1"] = json!(5)).await; assert_eq!(clips(&a), json!({})); edit(&a, |v| v["of"]["still-1"] = json!(of)).await; assert_eq!(clips(&a), json!({"still-1": 5}));
        std::fs::write(&pic, b"second one").unwrap(); assert_ne!(print(&a, "still-1"), of); assert_eq!(clips(&a), json!({})); let s = show(&a).await; assert_eq!((s["ready"].as_i64(), s["todo"]["wall"].as_i64()), (Some(0), Some(1)));
        std::fs::write(&pic, b"first").unwrap(); assert_eq!(clips(&a), json!({"still-1": 5})); std::fs::remove_file(&pic).unwrap(); assert_eq!((print(&a, "still-1"), clips(&a)), (String::new(), json!({})));
        // 全部撤掉时这一笔也清掉
        std::fs::write(&pic, b"first").unwrap(); let _ = stop(boss(), State(a.clone()), Query([("clips".to_string(), String::new())].into())).await.unwrap(); assert_eq!(state(&a)["of"], json!({})); let _ = std::fs::remove_dir_all(d);
    }
    /// 说不准扣没扣积分的，成批做时跳过，点名才做；前面一张交不出去，后面的先停下，说清楚它们没花积分，真正的原因排前面
    #[tokio::test]
    async fn doubtful_ones_wait_for_a_person() {
        use crate::app::tests::{app, relay, until}; let (a, d) = app(); std::fs::create_dir_all(a.dir.join("lib")).unwrap(); for n in ["still-1", "still-2", "type-film", "zz-extra"] { std::fs::write(a.dir.join("lib").join(format!("{n}.jpg")), b"not a picture").unwrap(); }
        relay(&a, json!([{"id": "happywan", "name": "HappyWan", "modality": "video", "params_schema": {"duration": ["5s"], "modes": ["t2v", "i2v"], "resolution": ["720p"]}, "managed_pricing": {"base_points": 1}}]), |_, _| (400, json!({"error": {"code": 5003, "message": "x"}}))).await;
        let go = async |b: Value| { start(Admin(User { id: "u".into(), name: "a".into(), admin: true, points: 0 }), State(a.clone()), Json(b)).await.unwrap().0 }; let queued = || { let v = state(&a); let mut l: Vec<String> = v["jobs"].as_object().unwrap().iter().filter(|(_, j)| j["st"] == "queued").map(|x| x.0.clone()).collect(); l.sort(); l };
        let reset = async || edit(&a, |v| v["jobs"] = json!({"still-1": {"st": "failed", "err": relay::UNSURE}, "still-2": {"st": "failed", "err": "x"}})).await;
        reset().await; let v = show(&a).await; assert_eq!((&v["todo"]["wall"], &v["todo"]["all"]), (&json!(2), &json!(3))); assert_eq!(v["failed"].as_array().unwrap().iter().map(|x| (x["name"].as_str().unwrap(), x["unsure"] == true)).collect::<Vec<_>>(), [("still-1", true), ("still-2", false)]);
        for (w, l) in [("failed", vec!["still-2"]), ("one", vec!["still-2"]), ("wall", vec!["still-2", "type-film"]), ("all", vec!["still-2", "type-film", "zz-extra"])] { reset().await; go(json!({"which": w})).await; assert_eq!(queued(), l, "{w}") }
        reset().await; go(json!({"names": ["still-1"]})).await; assert_eq!(queued(), ["still-1"]); reset().await; go(json!({"which": "all"})).await;
        let w = tokio::spawn(worker(a.clone())); until(15, || queued().is_empty()).await; w.abort(); let v = show(&a).await; let l = v["failed"].as_array().unwrap(); let halted: Vec<&str> = l.iter().filter(|x| x["error"] == HALTED).map(|x| x["name"].as_str().unwrap()).collect();
        assert_eq!((l.len(), halted.len()), (4, 2), "{l:?}"); assert!(l[2]["error"] == HALTED && l[3]["error"] == HALTED && l[..2].iter().all(|x| x["error"] != HALTED)); assert!(!relay::in_doubt(HALTED)); let _ = std::fs::remove_dir_all(d);
    }
    /// 说不准扣没扣积分的，按“排队的不做了”“全部撤掉”都忘不掉：下一次成批做，照样跳过它
    #[tokio::test] async fn a_doubt_outlives_a_stop() {
        let (a, d) = crate::app::tests::app(); pictures(&a, 20).await;
        for wipe in [false, true] {
            edit(&a, |v| v["jobs"] = json!({"still-1": failed(relay::UNSURE), "still-2": failed("x"), "type-film": {"st": "queued", "at": now()}})).await; let q = if wipe { [("clips".to_string(), String::new())].into() } else { std::collections::HashMap::new() }; let v = stop(boss(), State(a.clone()), Query(q)).await.unwrap().0;
            assert_eq!((v["failed"].as_array().unwrap().iter().map(|x| (x["name"].as_str().unwrap(), x["unsure"] == true)).collect::<Vec<_>>(), &v["queued"], &v["todo"]["wall"]), (vec![("still-1", true)], &json!(0), &json!(2)));
            let v = start(boss(), State(a.clone()), Json(json!({"which": "wall"}))).await.unwrap().0; assert_eq!((v["queued"].as_i64(), state(&a)["jobs"]["still-1"]["st"].as_str()), (Some(2), Some("failed")));
        } let _ = std::fs::remove_dir_all(d);
    }
    /// 准备的这会儿撤掉了、又按别的清晰度重新排上：手里这一份不交，照新的来
    #[tokio::test] async fn withdrawn_terms_are_not_sent() {
        if !crate::app::tests::has("ffmpeg") { return } let (a, d) = crate::app::tests::app(); std::fs::create_dir_all(a.dir.join("lib")).unwrap(); let _ = std::fs::create_dir_all(a.dir.join("refs")); std::fs::write(a.dir.join("lib/still-1.jpg"), include_bytes!("../testdata/tiny.png")).unwrap();
        let got = crate::app::tests::relay(&a, happy(20), |_, _| (200, json!({"id": "t1", "status": "processing"}))).await; let mut c = a.kv("relay"); c["public"] = json!("https://x.example"); a.set_kv("relay", &c).unwrap(); let go = async |tier: &str, each: i64| start(boss(), State(a.clone()), Json(json!({"names": ["still-1"], "tier": tier, "each": each}))).await.unwrap();
        let _ = go("1080p", 20).await; let old = state(&a)["jobs"]["still-1"].clone(); let _ = stop(boss(), State(a.clone()), Query(Default::default())).await.unwrap(); assert_eq!(begin(&a, "still-1", &old).await, Ok(None)); let _ = go("480p", 2).await; assert_eq!(begin(&a, "still-1", &old).await, Ok(None)); assert!(got.lock().unwrap().is_empty() && !cut_off(&state(&a)["jobs"]["still-1"]));
        let new = state(&a)["jobs"]["still-1"].clone(); assert_eq!(begin(&a, "still-1", &new).await, Ok(Some(("t1".into(), Some(2.0))))); let _ = std::fs::remove_dir_all(d);
    }
    /// 四张图、一个分两档清晰度卖的模型
    async fn pictures(a: &S, dear: i64) -> crate::app::tests::Got {
        std::fs::create_dir_all(a.dir.join("lib")).unwrap(); for n in ["still-1", "still-2", "type-film", "zz-extra"] { std::fs::write(a.dir.join("lib").join(format!("{n}.jpg")), b"not a picture").unwrap(); }
        crate::app::tests::relay(a, happy(dear), |_, _| (400, json!({"error": {"code": 5003, "message": "x"}}))).await
    }
    fn happy(dear: i64) -> Value { json!([{"id": "happywan", "name": "HappyWan", "modality": "video", "params_schema": {"duration": ["5s"], "modes": ["t2v", "i2v"], "resolution": ["480p", "1080p"]}, "managed_pricing": {"base_points": 1, "per_second_points": 0, "rules": [{"resolution": "480p", "points": 2}, {"resolution": "1080p", "points": dear}]}}]) }
    fn boss() -> Admin { Admin(User { id: "u".into(), name: "a".into(), admin: true, points: 0 }) }
    /// 点下去的那一刻定好的清晰度和价格，跟着每一张走：后来换了清晰度、涨了价，前面排着的都不会按新的收
    #[tokio::test] async fn each_one_keeps_what_was_agreed() {
        let (a, d) = crate::app::tests::app(); let got = pictures(&a, 20).await; let go = async |b: Value| start(boss(), State(a.clone()), Json(b)).await.map(|x| x.0).map_err(|e| (e.0.as_u16(), e.1["code"].as_str().unwrap_or("").to_string()));
        let v = go(json!({"which": "wall", "tier": "480p", "each": 2})).await.unwrap(); assert_eq!((v["queued"].as_i64(), v["each"].as_f64()), (Some(3), Some(2.0))); go(json!({"names": ["zz-extra"], "tier": "1080p", "each": 20.0})).await.unwrap();
        let see = |n: &str| { let j = state(&a)["jobs"][n].clone(); (j["st"].as_str().unwrap().to_string(), j["tier"].as_str().unwrap_or("").to_string(), j["cost"].as_f64().unwrap_or(0.0)) }; assert_eq!([see("still-1"), see("type-film"), see("zz-extra")], [("queued".into(), "480p".into(), 2.0), ("queued".into(), "480p".into(), 2.0), ("queued".into(), "1080p".into(), 20.0)]);
        // 页面上写的价格和现在的对不上：先不做
        assert_eq!(go(json!({"names": ["zz-extra"], "tier": "1080p", "each": 2})).await.unwrap_err(), (409, "price".into()));
        // 涨价了，或者模型下架了：排着的不会按新的价格交出去，停下来说清楚，也没有花积分
        let list = |l: Value| a.set_kv("relay_models", &json!({"at": now(), "list": l})).unwrap(); let j = state(&a)["jobs"]["zz-extra"].clone(); assert!(agreed(&a, &j).await.is_ok()); list(happy(30)); assert!(agreed(&a, &j).await.is_err() && agreed(&a, &state(&a)["jobs"]["still-1"]).await.is_ok()); list(json!([{"id": "other", "name": "O", "modality": "video", "params_schema": {"duration": ["5s"], "modes": ["i2v"]}}]));
        let w = tokio::spawn(worker(a.clone())); crate::app::tests::until(15, || state(&a)["jobs"].as_object().unwrap().values().all(|j| j["st"] == "failed")).await; w.abort(); assert!(got.lock().unwrap().iter().all(|x| x.0.is_empty())); assert!(state(&a)["jobs"].as_object().unwrap().values().all(|j| !doubt(j))); let _ = std::fs::remove_dir_all(d);
    }
    /// “先做一张看看”按几次都只做一张；“重做没成的”也包括原来就有短片的那几张
    #[tokio::test] async fn one_means_one() {
        let (a, d) = crate::app::tests::app(); pictures(&a, 20).await; let go = async |b: Value| start(boss(), State(a.clone()), Json(b)).await.unwrap().0["queued"].as_i64().unwrap(); for _ in 0..3 { assert_eq!(go(json!({"which": "one"})).await, 1) }
        std::fs::create_dir_all(a.dir.join("live")).unwrap(); for n in [file(&a, "still-1"), small(&a, "still-1")] { std::fs::write(n, b"v").unwrap() } let of = print(&a, "still-1"); edit(&a, |v| *v = json!({"jobs": {"still-1": failed("内容没有通过审核")}, "clips": {"still-1": 5}, "of": {"still-1": of}})).await; assert_eq!(clips(&a), json!({"still-1": 5}));
        assert_eq!(go(json!({"which": "one"})).await, 0); assert_eq!(go(json!({"which": "failed"})).await, 1); assert_eq!(state(&a)["jobs"]["still-1"]["st"], "queued"); let _ = std::fs::remove_dir_all(d);
    }
    /// 正在交的时候按了“不做了”：模型服务说忙、没有收的，撤掉；没有按的，回去接着排
    #[test] fn a_refused_one_goes_back_unless_stopped() {
        let mut v = json!({"jobs": {"a": {"st": "queued", "sent": "k", "tier": "480p"}, "b": {"st": "queued", "sent": "k", "stop": true}}}); assert!(cut_off(&v["jobs"]["a"])); again(&mut v, "a"); again(&mut v, "b"); assert_eq!(v, json!({"jobs": {"a": {"st": "queued", "tier": "480p"}}}));
    }
}
