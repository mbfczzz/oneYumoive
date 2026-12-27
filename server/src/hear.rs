//! 听懂一段话：哪些是对片子的要求（片长、画幅、片种、画风……），哪些是故事。
//! 只认有把握的：要求只在“说要求的小句”里找，从不把词从句子中间挖走；拿不准的原样留在故事里。
use crate::{brief, lexicon, who};
use regex::Regex;
use std::collections::BTreeMap;
use std::ops::Range;
use std::sync::LazyLock;

macro_rules! re { ($n:ident, $s:expr) => { static $n: LazyLock<Regex> = LazyLock::new(|| Regex::new($s).unwrap()); } }
fn han(c: char) -> bool { ('\u{4E00}'..='\u{9FFF}').contains(&c) }
fn size(t: &str) -> usize { t.chars().count() }
fn starts(t: &str, l: &[&str]) -> bool { l.iter().any(|w| t.starts_with(w)) }
fn ends(t: &str, l: &[&str]) -> bool { l.iter().any(|w| t.ends_with(w)) }
fn has(t: &str, l: &[&str]) -> bool { l.iter().any(|w| t.contains(w)) }

// ---------------------------------------------------------------- 引号
/// 引号里的话整句收成一个字，认要求、断句时都不去碰它；认完再放回来
fn veil(text: &str) -> (String, Vec<String>) { let mut l = vec![]; let t = brief::QUOTED.replace_all(text, |c: &regex::Captures| { l.push(c[0].to_string()); char::from_u32(0xE000 + l.len() as u32 - 1).unwrap_or(' ').to_string() }).into_owned(); (t, l) }
fn unveil(t: &str, l: &[String]) -> String { t.chars().map(|c| l.get((c as usize).wrapping_sub(0xE000)).cloned().unwrap_or_else(|| c.to_string())).collect() }
fn veiled(c: char) -> bool { ('\u{E000}'..='\u{F8FF}').contains(&c) }
/// 直引号换成弯引号；“他说：别等我了。”这种没打引号的话补上；剧本里“老周：放着吧。”也是一句台词
pub fn tidy(text: &str) -> String {
    re!(STRAIGHT, r#""([^"\n]{1,300})""#); re!(SINGLE, r"‘([^’\n]{1,300})’"); re!(BARE, r"((?:^|[，。；！？\n])[^，。；！？：:“”\n]{0,24}(?:说|喊|问|答|叫|吼|道|嚷|骂|念|嘀咕|嘟囔)(?:了一句|了句|道|着)?[：:])[ \t]*([^“”「」『』\n：:]+)"); re!(ROW, r"(?m)^([ \t]*[\p{Han}A-Za-z]{1,6}(?:[（(][^）)\n]{1,12}[）)])?)[：:][ \t]*([^“”「」『』\n]{1,200})$");
    let t = STRAIGHT.replace_all(text, "“$1”"); let t = if t.contains('“') { t } else { std::borrow::Cow::Owned(SINGLE.replace_all(&t, "“$1”").into_owned()) };
    // 没打引号的：补到这句话说完为止
    let t = BARE.replace_all(&t, |c: &regex::Captures| { let (h, s) = (&c[1], &c[2]); if label(h.trim_start_matches(['，', '。', '；', '！', '？', '\n']).trim_end_matches(['：', ':'])).is_some() || has(h, &["标题", "字幕", "写着", "主题", "内容", "要求"]) || ends(h.trim_end_matches(['：', ':']), &["知道", "味道", "就是说", "传说", "听说", "据说", "小说", "写道", "默念", "想念", "纪念", "怀念", "信念", "概念", "街道", "报道", "通道", "轨道", "频道", "难道", "一道", "这道", "那道"]) { return c[0].to_string() } let k = s.find(['。', '！', '？', '!', '?']).map_or(s.len(), |i| i + s[i..].chars().next().unwrap().len_utf8()); format!("{h}“{}”{}", s[..k].trim(), &s[k..]) }).into_owned();
    // 一行里连着写几个人的对白（“小周：……阿宁：……小周：……”）：拆成一人一行，下面才分得清每句是谁说的。“画面：”“备注：”这些不是人，有它们的不拆
    re!(TURN, r"([。！？!?…])[ \t]*([\p{Han}A-Za-z]{1,4})[：:]"); re!(OPEN, r"^[ \t]*([\p{Han}A-Za-z]{1,6})[：:]");
    let t = t.lines().map(|l| { if l.contains(['“', '”']) || !OPEN.is_match(l) { return l.to_string() } let marks: Vec<&str> = TURN.captures_iter(l).map(|c| c.get(2).unwrap().as_str()).collect();
        if marks.is_empty() || marks.iter().any(|n| label(n).is_some_and(|k| k != "narr") || ["画面", "镜头", "场景", "地点", "人物", "音效", "音乐", "配乐", "字幕", "动作", "时长", "时间", "天气", "备注", "注意", "要求", "说明", "提示", "标题", "台词", "对白", "画外音"].contains(n)) { return l.to_string() } TURN.replace_all(l, "$1\n$2：").into_owned() }).collect::<Vec<_>>().join("\n") + if t.ends_with('\n') { "\n" } else { "" };
    let names = who::people(&t); let rows: Vec<String> = ROW.captures_iter(&t).map(|c| c[1].split(['（', '(']).next().unwrap().trim().to_string()).filter(|n| label(n).is_none() || n == "旁白").collect(); if rows.is_empty() { return t }
    ROW.replace_all(&t, |c: &regex::Captures| { let n = c[1].split(['（', '(']).next().unwrap().trim(); let known = names.iter().any(|p| p.name == n || p.tie == n || p.name.ends_with(n)) || rows.iter().filter(|x| *x == n).count() > 1 || rows.len() > 1 && who::namelike(n) && !who::common(n); if label(n).is_some() && n != "旁白" || !known && n != "旁白" { return c[0].to_string() }
        // 同一行后面还写着“画面：……”的，那不是他说的
        re!(NEXT, r"([。；，！？\s])[ \t]*[【\[]?(?:画面内容|画面描述|画面|镜头|场景|地点|人物|音效|音乐|配乐|字幕|动作|时长|旁白|画外音|台词|对白)[】\]]?[：:]"); let v = c[2].trim(); let (say, more) = match NEXT.captures(v) { Some(x) => { let p = x.get(1).unwrap(); (v[..if "。！？".contains(p.as_str()) { p.end() } else { p.start() }].trim(), format!("\n{}", v[p.end()..].trim())) } None => (v, String::new()) };
        format!("{}：“{say}”{more}", &c[1]) }).into_owned()
}

// ---------------------------------------------------------------- 时长
/// “一百二十”“两三”“十五六”“十几”。说不准是几的（几、几十）没有数
pub fn num(t: &str) -> Option<f64> {
    if let Ok(n) = t.parse::<f64>() { return Some(n) } if t == "半" { return Some(0.5) } let (mut sum, mut cur) = (0.0, None);
    for c in t.chars() { match c { '百' => sum += cur.take().unwrap_or(1.0) * 100.0, '十' => sum += cur.take().unwrap_or(1.0) * 10.0, '零' => {} '几' => { if sum == 0.0 { return None } cur = Some(5.0) } _ => if cur.is_none() { cur = "一二三四五六七八九".chars().position(|x| x == c || c == '两' && x == '二').map(|p| p as f64 + 1.0) } } }
    Some(sum + cur.unwrap_or(0.0)).filter(|n| *n > 0.0)
}
pub struct Len { pub at: Range<usize>, /** 说了时长、听不准是多少的是 0 */ pub ms: i64 }
/// 一段话里说到的时长。“十分感人”“三分糖”“4S 店”“iPhone 5s”“第 3 秒”“30 秒后”都不是
pub fn lengths(t: &str) -> Vec<Len> {
    re!(LEN, r"(\d+(?:\.\d+)?|[零一二两三四五六七八九十百半几]+)(?:\s*(?:到|至|-|–|—|~|～)\s*(?:\d+(?:\.\d+)?|[零一二两三四五六七八九十百]+))?\s*(个半小时|个?小时|分钟|分半钟?|分|秒钟|秒|min(?:ute)?s?\b|sec(?:ond)?s?\b|s\b|S\b|s|S)(?:\s*(\d+|[零一二两三四五六七八九十]+)\s*秒钟?|\s*(\d+)(?:[，。；、\s的]|$)|(半)钟?)?");
    re!(LEAD, r"(?:(?:不超过|不要超过|别超过|不能超过|控制在|不多于|少于|小于|最多|最长|至多|大概|大约|大致|约|差不多|总共|一共|共|全长|总长|总时长|时长|片长|长度|时间|长|为|是|在|[：:])\s*)+$"); re!(TAIL, r"^\s*(?:钟)?(?:以内|之内|左右|上下|内|以下)?"); re!(FILM, r"^\s*的?\s*(?:竖|横|方|短|视|微|影|片|广|带|口|宣|纪|动|故|剧|MV|vlog|Vlog|左右|以内|之内|内)");
    let mut v: Vec<Len> = vec![]; for c in LEN.captures_iter(t) {
        let g = c.get(0).unwrap(); let unit = &c[2]; let end = c.get(4).map_or(g.end(), |x| x.end()); let (before, after) = (t[..g.start()].trim_end(), &t[end..]); let latin = unit.starts_with(['s', 'S', 'm']); let more = c.get(3).or(c.get(4)).is_some() || c.get(5).is_some();
        if ends(before, &["第", "每", "每隔", "前", "最后", "头", "后", "隔", "等了", "过了", "倒数", "满分", "得", "得了", "打", "打了", "考", "考了", "扣", "扣了"]) || c[1].starts_with('半') && unit.starts_with('个') || ends(before, &["放到", "播到", "看到", "停在", "卡在", "走到", "数到"]) && !has(before, &["时长", "片长", "长度"]) /* “视频放到 12 秒，画面卡住了” */ { continue }
        if latin { let w: String = before.chars().rev().take_while(|c| c.is_ascii_alphanumeric()).collect::<Vec<_>>().into_iter().rev().collect(); if w.chars().any(|c| c.is_ascii_alphabetic()) && !["vlog", "mv", "bgm", "reels", "shorts", "tiktok"].contains(&w.to_lowercase().as_str()) || after.starts_with(|c: char| c.is_ascii_alphanumeric()) || starts(after, &["店", "定律", "管理", "级", "码", "标准"]) || c[1].ends_with('0') && num(&c[1]).is_none_or(|n| (50.0..100.0).contains(&n)) && starts(after, &["年代", "代", "复古", "风", "怀旧", "老", "经典", "港", "迪斯科"]) { continue } }
        if unit == "分" && !more && !LEAD.is_match(&t[..g.start()]) && !FILM.is_match(after) && !after.trim().is_empty() { continue } if unit == "分" && !more && after.trim().is_empty() && !LEAD.is_match(&t[..g.start()]) && !c[1].starts_with(|c: char| c.is_ascii_digit()) { continue }
        let tail = TAIL.find(after).map_or(0, |m| m.end()); let rest = after[tail..].trim_start(); // “30 秒后”“3 秒内抓住人”说的不是片长
        if tail == 0 && starts(rest, &["后", "之后", "以后", "时", "处", "起", "开始", "前", "之前"]) || after[..tail].ends_with('内') && !after[..tail].ends_with("以内") && rest.starts_with(han) && !rest.starts_with('的') && !FILM.is_match(rest) { continue }
        let n = num(&c[1]); let k = if unit.contains("小时") { 3600.0 } else if unit.starts_with('分') || unit.starts_with('m') { 60.0 } else { 1.0 }; let extra = if unit == "个半小时" { 1800.0 } else if unit.contains('半') || c.get(5).is_some() { 30.0 } else { c.get(3).or(c.get(4)).and_then(|x| num(x.as_str())).unwrap_or(0.0) };
        let ms = n.map_or(0, |n| ((n * k + extra) * 1000.0) as i64); let from = LEAD.find(&t[..g.start()]).map_or(g.start(), |m| m.start()); let from = v.last().map_or(from, |l| from.max(l.at.end)); v.push(Len { at: from..end + tail, ms: if (3000..=3_600_000).contains(&ms) { ms } else { 0 } })
    } v
}

// ---------------------------------------------------------------- 说要求的词
#[derive(Clone, Copy, PartialEq, Debug)]
enum K { Len(i64), Aspect(&'static str), Kind(&'static str), /** 自定义片种，直接有名字：公益广告、教程 */ Named(&'static str), Promo, Medium(&'static str), Style(&'static str), Lang(&'static str, &'static str), OneTake, Noun }
/// 空格隔开的词，“_”表示中间可以有空格
const WORDS: &[(&str, K)] = &[
    ("短视频 小视频 视频 视屏 小短片 短片 短骗 影片 片子 电影 vlog Vlog VLOG 预告片 提示词 分镜脚本 分镜头脚本 分镜头 分镜稿 分镜 镜头稿 脚本 剧本 大纲", K::Noun),
    ("带货视频 带货短视频 带货短片 带货广告 带货 卖货视频 卖货 种草视频 种草 广告片 广告短片 广告视频 广告宣传片 产品广告 商品广告 广告", K::Kind("commerce")), ("探店视频 探店短视频 探店短片 探店vlog 探店Vlog 探店", K::Kind("visit")),
    ("产品展示视频 产品展示片 产品展示 产品视频 产品短片 产品宣传片 产品宣传视频 产品宣传 产品介绍视频 产品介绍 产品片 商品展示视频 商品展示 商品视频 开箱视频 开箱短片 开箱", K::Kind("product")), ("形象宣传片 宣传片 宣传视频 宣传短片 形象片", K::Promo),
    ("人物口播 口播视频 口播短视频 口播稿 口播 讲解视频 讲解短片 讲解 科普视频 科普短片 科普", K::Kind("talk")), ("个人传记片 个人传记 人物传记 传记片 传记短片 传记", K::Kind("bio")), ("纪录片 纪录短片 记录片 纪实短片 纪实片", K::Kind("docu")),
    ("打斗视频 打斗短片 打斗片段 打斗戏 打斗 打戏 武打片 武打戏 武打 动作片 动作短片 动作戏 对打", K::Kind("action")), ("微短剧 短剧 连续剧 网剧", K::Kind("drama")), ("微电影 故事片 剧情片 剧情短片 故事短片 小电影", K::Kind("film")), ("教程视频 教学视频 教程 攻略", K::Named("教程")), ("招聘视频 招聘短片 招聘宣传片 招聘广告 招工视频", K::Named("招聘视频")), ("音乐视频 音乐短片 MV mv", K::Named("MV")), ("公益广告片 公益广告 公益宣传片 公益短片 公益视频", K::Named("公益广告")),
    ("竖屏 竖版 竖向 竖着拍 竖拍 抖音 快手 小红书 视频号 朋友圈 TikTok tiktok Reels", K::Aspect("9:16")), ("横屏 横版 横向 横着拍 横拍 B_站 b_站 YouTube 油管 西瓜视频", K::Aspect("16:9")), ("方形画面 正方形 方形", K::Aspect("1:1")), ("一镜到底", K::OneTake),
    ("赛博朋克 赛博 未来科技 科幻风", K::Style("future")), ("水墨画 水墨", K::Style("ink")), ("赛璐璐", K::Style("cel")), ("港风霓虹 港风 霓虹风", K::Style("hkneon")), ("治愈手绘 治愈系手绘 治愈画风 治愈风格 治愈系动画 治愈动画", K::Style("heal")), ("3D_国漫 3d_国漫", K::Style("guoman3d")), ("3D_热血战斗动画 3d_热血战斗动画 3D_热血战斗 3d_热血战斗 3D_战斗动画 3d_战斗动画", K::Style("battle3d")), ("三渲二", K::Style("cel3d")), ("游戏厚涂 厚涂 游戏_CG 游戏_cg", K::Style("gamecg")), ("古装武侠 武侠电影 武侠风", K::Style("wuxia")), ("墨线淡彩", K::Style("inkboard")), ("黏土定格 粘土定格 黏土动画 粘土动画 黏土 粘土", K::Style("clay")), ("真人与动画同框 真人和动画同框", K::Style("toonlive")), ("复古像素 像素风 像素画", K::Style("pixel")), ("美式漫画 美漫", K::Style("comic")), ("扁平插画", K::Style("flat")), ("低多边形", K::Style("lowpoly")), ("潮玩公仔", K::Style("toyfig")), ("黑白悬疑 黑白电影", K::Style("noir")), ("日系清新", K::Style("fresh")), ("史诗奇幻", K::Style("epic")), ("彩铅童画", K::Style("crayon")), ("黑板粉笔", K::Style("chalk")), ("马克笔概念稿", K::Style("marker")), ("剪纸定格 剪纸动画", K::Style("papercut")), ("积木世界 积木动画", K::Style("brick")), ("木偶剧场", K::Style("puppet")), ("实拍加涂鸦", K::Style("doodle")), ("复古拼贴", K::Style("collage")), ("真人闯入微缩世界", K::Style("miniature")), ("国漫仙侠 国漫 仙侠", K::Style("xianxia")),
    ("热血战斗动画 热血战斗 热血动画 热血动漫 热血番", K::Style("battle")), ("毛毡定格 毛毡", K::Style("felt")), ("纪实胶片 胶片感 胶片风 胶片 纪实", K::Style("docu")), ("好莱坞 真人写实 写实", K::Style("hollywood")), ("3D_卡通 3d_卡通", K::Style("toon3d")), ("铅笔线稿 线稿", K::Style("pencil")),
    ("2D_动画 2D 2d 二次元动画 二次元 二维动画 二维 动画片 动画短片 动画视频 动画 动漫 卡通片 卡通", K::Medium("2d")), ("3D_动画 3d_动画 3D 3d 三维动画 三维", K::Medium("3d")), ("真人实拍 真人出演 真人版 真人 实拍", K::Medium("live")), ("手绘动态分镜 动态分镜 手绘分镜", K::Medium("sketch")), ("定格动画 定格", K::Medium("stopmo")),
    ("普通话 国语", K::Lang("zh", "zh-CN")), ("中文", K::Lang("zh", "")), ("山东话", K::Lang("zh", "zh-shandong")), ("东北话", K::Lang("zh", "zh-dongbei")), ("四川话", K::Lang("zh", "zh-sichuan")), ("粤语 广东话", K::Lang("zh", "yue")), ("英语 英文", K::Lang("en", "")), ("日语 日文", K::Lang("ja", "")),
];
fn pick(words: impl Iterator<Item = &'static str>, head: &str, tail: &str) -> Regex { let mut l: Vec<&str> = words.collect(); l.sort_by_key(|x| std::cmp::Reverse(size(x))); l.dedup(); Regex::new(&format!("{head}(?:{}){tail}", l.iter().filter(|w| !w.is_empty()).map(|w| regex::escape(w).replace('_', r"\s*")).collect::<Vec<_>>().join("|"))).unwrap() }
static WORD: LazyLock<Regex> = LazyLock::new(|| pick(WORDS.iter().flat_map(|w| w.0.split(' ')), "^", ""));
/// 不改设置的虚词：一小句里除了要求词只剩这些，就是在说要求
static FILL: LazyLock<Regex> = LazyLock::new(|| pick("帮我们 帮我 给我们 给我 帮忙 麻烦 请 我们想要 我们想 我们要 我想要 我想 我要 想要 想 需要 希望 最好 尽量 可以 能不能 拍摄 拍成 拍 制作成 制作 做成 做 生成 剪辑 剪成 剪 弄成 弄 写成 写 来 出 再 全片 全程 整体 整个 画面 画幅 比例 尺寸 屏幕 呈现 形式 格式 类型 类 题材 片种 平台 风格 画风 版本 版 感觉 那种 这种 对白 台词 配音 说 讲 用 配 要 是 为 的 成 长度 视频时长 总时长 时长 片长 全长 总长 长 时间 左右 大概 大约 差不多 约 控制在 不超过 就行 就好 就可以 即可 吧 哦 啊 呀 呢 嘛 哈 了 吗 一下 发布到 发布在 发到 发在 发 投放 投 放在 放 上 到 在 适合 用于 用来 一条 一部 一个 一支 一段 一则 一集 一期 一份 一版 一组 两条 个 条 部 支 段 集 改成 改为 改 换成 换为 换 变成 调成 调整为 调整到 调到 缩短到 缩短成 缩到 延长到 加长到 拉长到 成片 最终 也 都 和 跟 并 且 而且 然后 先 但是 但 不过 把 将 还是 手机 人物 主角 大家 我们 我 屏".split(' '), r"^(?:[^\p{L}\p{N}\x{E000}-\x{F8FF}]+|第\s*[一二三四五六七八九十百\d]+\s*集|", ")"));
/// 说感觉、说场合的词
static TONE: LazyLock<Regex> = LazyLock::new(|| pick("温馨 感人 感动 动人 搞笑 幽默 诙谐 大气 高级感 高级 高端 治愈系 治愈 热血 燃 悲伤 悲情 伤感 忧伤 忧郁 欢快 轻快 轻松 愉快 活泼 可爱 浪漫 唯美 文艺 复古 怀旧 清新 小清新 简洁 简约 极简 干净 震撼 炫酷 酷炫 酷 帅气 帅 飒 美 好看 漂亮 紧张 悬疑 恐怖 惊悚 神秘 梦幻 诗意 朴实 朴素 真实 真诚 自然 接地气 有趣 好玩 有意思 生动 夸张 专业 正式 庄重 严肃 温暖 温柔 暖心 暖 煽情 催泪 反转 励志 正能量 青春 克制 细腻 安静 平静 明亮 阴暗 昏暗 明快 舒缓 慢节奏 快节奏 节奏快 节奏慢 有质感 质感 氛围感 电影感 故事感 沉浸感 科技感 未来感 年代感 代入感 少女感 仪式感 烟火气 生活化 国风 中国风 古风 日系 韩系 欧美风 日式 奢华 时尚 潮流 前卫 荒诞 黑色幽默 讽刺 走心 喜庆 热闹 欢乐 温情 深情 悲壮 壮观 宏大 史诗感 史诗 霸气 精致 丝滑 流畅 有深度 深刻 柔和 暗一点 亮一点 慢一点 快一点 短一点 长一点 七十年代 八十年代 九十年代 70年代 80年代 90年代 70s 80s 90s".split(' '), "^", ""));
static GENRE: LazyLock<Regex> = LazyLock::new(|| pick("儿童 少儿 亲子 幼儿 科幻 奇幻 玄幻 爱情 校园 职场 家庭 古装 武侠 历史 战争 推理 喜剧 公益 纪念 留念 招聘 招生 招商 求婚 婚礼 结婚 生日 毕业季 毕业 年会 开业 节日 春节 新年 元旦 中秋 情人节 圣诞节 圣诞 母亲节 父亲节 教师节 旅行 旅游 美食 情感 恋爱 开场 片头 暖场 开幕 颁奖 晚会 庆典 周年庆 周年 乔迁 满月 百日 成人礼 同学会 聚会 团建 总结 招募 创意 概念 企业 公司 品牌 团队 活动".split(' '), "^", ""));
static DEGREE: LazyLock<Regex> = LazyLock::new(|| pick("一点点 一点儿 一点 一些 点儿 点 些 比较 更加 更 很 十分 非常 特别 超级 超 最 偏 稍微 稍 略 有点 有些 有 带点 带 挺 蛮 极其 足够 又 并且 与 以及 还有 同时 走 路线 基调 氛围 气氛 情绪 色调 调子 调性 感觉 感 风格 风 系 向 为主 型 式 元素 地 能 显得 看起来 看着 让人 节奏".split(' '), "^", ""));
re!(RATIO, r"^(9\s*[:：比]\s*16|16\s*[:：比]\s*9|1\s*[:：比]\s*1)"); re!(SUFFIX, r"^(?:的?风格|画风|风)");
/// t 的第 at 个字节起是不是一个要求词：多长、是什么
fn token(t: &str, at: usize, lens: &[Len]) -> Option<(usize, K)> {
    let r = &t[at..]; if let Some(l) = lens.iter().find(|l| l.at.start == at) { return Some((l.at.end - at, K::Len(l.ms))) }
    if let Some(m) = RATIO.find(r) { return Some((m.end(), K::Aspect(if r.starts_with('9') { "9:16" } else if r.starts_with("16") { "16:9" } else { "1:1" }))) }
    let m = WORD.find(r)?; let w = m.as_str(); let next = &r[m.end()..]; let key = w.split_whitespace().collect::<String>(); let k = WORDS.iter().find(|x| x.0.split(' ').any(|y| y.replace('_', "") == key))?.1;
    match k { // “英文字幕”“英语老师”“3D 打印”“广告公司”“讲解员”里的不是在说这部片子
        K::Lang(..) if starts(next.trim_start(), &["字幕", "旁白", "画外音", "解说", "老师", "课", "歌", "单词", "考试", "教学", "培训", "学习", "书", "名", "字", "系", "角"]) => return None, K::Medium("3d") if starts(next.trim_start(), &["打印", "眼镜", "建模", "游戏", "电影"]) => return None, K::Medium("live") if next.starts_with("秀") => return None,
        K::Kind("commerce") if starts(next, &["公司", "牌", "语", "词", "位", "部", "费", "商", "招牌", "人"]) => return None, K::Kind("talk") if starts(next, &["员", "器", "机"]) => return None, K::Noun if starts(next, &["院", "票", "节", "里", "制作", "通话", "会议", "网站", "号", "平台", "公司", "家", "杀"]) => return None, _ => {}
    }
    let n = m.end() + if matches!(k, K::Style(_)) { SUFFIX.find(next).map_or(0, |s| s.end()) } else if matches!(k, K::Lang(..)) { ["对白", "配音", "台词", "原声", "版本", "版"].iter().find(|w| next.starts_with(**w)).map_or(0, |w| w.len()) } else { 0 }; Some((n, k))
}
fn noun(k: &K) -> bool { matches!(k, K::Noun | K::Kind(_) | K::Named(_) | K::Promo | K::Medium("2d" | "3d" | "stopmo")) }
#[derive(Default, Debug)]
struct Eaten { ks: Vec<K>, /** 说感觉的那几个字，照原话 */ mood: String, /** 写明了是在提要求（要、一点、整体……） */ sure: bool, name: String }
/// 整小句是不是只由要求词、说感觉的词和虚词组成。中间剩下别的字就不是在说要求
fn eat(p: &str) -> Option<Eaten> {
    let lens = lengths(p); let mut e = Eaten::default(); let mut at = 0; let mut mood: Option<Range<usize>> = None; let mut open: Option<usize> = None; let mut genre = false; // mood 从第一个程度词到最后一个感觉词
    let mut ends: Vec<usize> = vec![]; // 每个要求词说到哪里为止
    while at < p.len() {
        if let Some((n, k)) = token(p, at, &lens) { let film = noun(&k) && !matches!(k, K::Kind(_) | K::Named(_)); if genre && film { if let Some(m) = &mut mood { if m.end == at { m.end = at + n; if k == K::Promo { e.name = p[m.clone()].to_string() } } } } else if k == K::Promo { e.name = p[at..at + n].into() }
            // “横屏改成竖屏”“30 秒改成 60 秒”：要的是后面那个
            if let Some(i) = e.ks.iter().rposition(|x| std::mem::discriminant(x) == std::mem::discriminant(&k)) && has(&p[ends[i]..at], &["改成", "换成", "改为", "换为", "变成", "调成", "调到", "调整为", "调整到"]) { e.ks.remove(i); ends.remove(i); }
            e.ks.push(k); ends.push(at + n); at += n; open = None; genre = false; continue }
        let r = &p[at..]; if let Some(m) = GENRE.find(r) { mood = Some(mood.map_or(open.unwrap_or(at), |m| m.start)..at + m.end()); at += m.end(); genre = true; continue }
        if let Some(m) = TONE.find(r) { mood = Some(mood.map_or(open.unwrap_or(at), |m| m.start)..at + m.end()); at += m.end(); genre = false; continue }
        if let Some(m) = DEGREE.find(r) { if open.is_none() { open = Some(at) } if let Some(x) = &mut mood { if x.end == at { x.end = at + m.end() } } at += m.end(); continue }
        let m = FILL.find(r)?; if !["的", "、", "和", "又", "且", "都", "也"].contains(&m.as_str()) { open = None } at += m.end()
    }
    if let Some(m) = mood { e.mood = p[m].trim_matches(['、', '的', ' ']).to_string() } e.sure = !e.ks.is_empty() || has(p, &["一点", "一些", "点儿", "要", "希望", "最好", "尽量", "偏", "路线", "为主", "风格", "基调", "色调", "整体", "全片", "节奏", "那种", "片子", "帮我", "给我"]) || p.trim().ends_with(['点', '些']); Some(e)
}

// ---------------------------------------------------------------- 提要求的小句
re!(NOT, r"^(?:但是?|可是?|不过|而且|也|都|就|千万|请|最好|希望|一定|记得|画面里?|片子里?|里面|整体|全片|尽量|我|我们)*(不要|不用|不想要?|不需要|不必|不能有?|不许|别|不是|不像|无需|无|没有|没|避免|去掉|去除|不带|不加|不配|不做|不拍|不含|少用|不太|禁止)(.*)$");
re!(PLAIN, r"^(?:对白|旁白|画外音|配音|字幕|台词|音乐|配乐|背景音乐|BGM|文字|水印|logo|LOGO|标志|人物|人脸|人声|特效|滤镜|转场|对话|声音|废话|说教|血腥|暴力|镜头|切换|抖动|晃动|太多|太|过于|那么|这么|过|多|出现|有|任何|做得|拍得|弄得|搞得|用|很|像|当|出镜|露脸|露面|上镜|入镜|说话|开口)");
re!(LOOK, r"^(?:整体|全片|整个片子|片子|视频|画面|镜头|色调|色彩|颜色|光线|灯光|光影|节奏|语速|语气|氛围|气氛|情绪|基调|风格|画风|剪辑|转场|特效|调性|质感)(?:上|方面|整体)?(?:要|用|偏|别|不要|尽量|最好|希望|可以|能|得|走|参考|模仿|像|以|配合|突出|体现|暗|亮|快|慢|柔|淡|暖|冷|简|多|少|干净|稳|再|更|很|太|稍微|比较|不用|不能)");
re!(SOUND, r"^(?:背景音乐|配乐|音乐|BGM|bgm|音效|配音|旁白|字幕)(?:要|用|配|选|放|是|走|别|不要|最好|希望|尽量|可以|能|轻|欢|舒|慢|快|大|小|柔)"); re!(ADD, r"^(?:要|想要?|希望|最好|再|请|也|还要?|需要|帮我|给我|只要?)*(?:(?:加上?|配上?|配|带上?|用|有|打上?|放上?|来)(?:一?[个段首些点条行])?[\p{Han}]{0,6}?|(?:中文|英文|英语|日文|日语|粤语|中英|双语|中英双语|中英文)的?)?(字幕|配音|旁白|音乐|配乐|BGM|bgm|音效|画外音|解说|钢琴曲|钢琴|吉他曲?|古筝|小提琴|笛子|鼓点)(?:声|就行|就好|吧|即可)*$");
re!(WISH, r"^(?:要|希望|想要|最好|尽量|一定要|必须|需要|能|可以|得)(?:能够?|可以)?(?:有|体现|突出|突显|凸显|表现|展现|传达|让人|给人|看起来|显得|带点?|带有|参考|符合|留|注意|控制|避免|保持|像.{1,10}那样)"); re!(TURN, r"^(?:结尾|结局|开头|开场|片头|片尾|最后|中间)(?:处|的时候|部分)?(?:要|得|最好|希望|尽量|别|不要|需要|可以|能|留|加)(?:有|来|个|一个|一点|点|再)*(.{1,16})$"); re!(LIKE, r"^[^，。]{2,16}(?:那种|这种|那样的?|这样的?)(?:感觉|风格|味道|氛围|调调|效果|画风)$"); re!(FIT, r"^(?:适合|准备|用来|用于|拿来|打算|是?要)(?:发|投|放|上传|发布|给孩子看|手机看|做开场|开场|暖场|做结尾)|^(?:预算|尽快|急用|越快越好)|^让(?:更多|所有|大家|每个|观众).{0,6}(?:知道|了解|看到|记住|喜欢|明白|认识)");
/// 在提要求的小句：给出照原话记的要求、有没有把握
fn ask(p: &str) -> Option<(String, bool)> {
    let p = p.trim(); if size(p) > 30 || p.contains(veiled) { return None } let ok = |sure: bool| Some((p.to_string(), sure));
    if let Some(c) = NOT.captures(p) { let mut r = c[2].trim(); let no = &c[1]; let soft = no.starts_with('没') || no == "无"; if starts(r, &["太", "过于", "那么", "这么", "搞得", "弄得", "拍得"]) && size(r) <= 12 && !soft { return ok(true) } let mut real = false;
        loop { if r.is_empty() { return if real { ok(!soft) } else { None } } let lens = lengths(r); if let Some((n, _)) = token(r, 0, &lens) { r = &r[n..]; real = true; continue } let Some((n, k)) = [&*PLAIN, &*TONE, &*GENRE, &*DEGREE, &*FILL].iter().enumerate().find_map(|(k, x)| x.find(r).map(|m| (m.end(), k))) else { break }; real |= k < 3; r = &r[n..] } if starts(r, &["出现", "有"]) && !soft && size(r) <= 8 { return ok(true) } return None }
    if ADD.is_match(p) || FIT.is_match(p) || LIKE.is_match(p) { return ok(true) } const NOW: &[&str] = &["慢慢", "渐渐", "突然", "忽然", "变黑", "变暗", "变亮", "变大", "变小", "变成", "响起", "停了", "传来", "下来", "起来", "回到", "转向", "移到", "移向", "扫过", "掠过", "对准", "定格"]; let mood = starts(p, &["情绪", "气氛", "氛围", "灯光", "镜头"]) && has(p, &["很", "太", "有点", "有些"]);
    if LOOK.is_match(p) && size(p) <= 20 && !who::hit(p) && (!has(p, NOW) && !mood || ends(p, &["一点", "一些", "点", "些"])) { return ok(true) } if SOUND.is_match(p) && !has(p, NOW) { return ok(true) } if WISH.is_match(p) && !has(p, &["拍到", "镜头", "画面", "场景"]) && size(p) <= 24 { return ok(true) }
    if let Some(c) = TURN.captures(p) { let r = &c[1]; if !who::hit(r) && (TONE.is_match(r) || GENRE.is_match(r) || has(r, &["悬念", "反转", "转折", "升华", "惊喜", "呼应", "留白", "彩蛋", "字幕", "logo", "LOGO", "口号", "二维码", "开放", "温馨", "黑屏", "定格", "让人", "使人", "给人", "感动", "想哭"])) { return ok(true) } } None
}

// ---------------------------------------------------------------- “帮我拍一个……的短片”
#[derive(Default, Debug)]
struct Shell { body: String, ks: Vec<K>, asks: Vec<String>, /** 这个故事、下面的内容：说的是后面那段 */ points: bool, name: String, /** 只有一个话题，没有情节：“关于失眠的” */ about: bool }
const KIN: &[&str] = &["爸", "妈", "爷", "奶", "哥", "姐", "弟", "妹", "老", "女", "儿", "家", "公司", "朋友", "闺", "孩", "外", "姥", "婆", "男", "媳", "们"];
/// 整个词都在说场合、说感觉：“年会开场”“温馨生日”
fn genre(t: &str) -> bool { let mut r = t.trim(); while !r.is_empty() { let Some(m) = GENRE.find(r).or_else(|| TONE.find(r)) else { return false }; r = &r[m.end()..] } !t.trim().is_empty() }
/// 剥掉两头的要求词和说感觉的词，中间的一个字不动
fn peel(body: &str, s: &mut Shell) -> String {
    let mut t = body.trim().trim_matches(['的', '，', ' ']).trim(); let strong = |w: &str, k: &K| matches!(k, K::Len(_) | K::Aspect(_) | K::OneTake) && !matches!(w, "抖音" | "快手" | "小红书" | "朋友圈" | "视频号") || matches!(k, K::Medium("2d" | "3d")) && w.contains(['D', 'd']);
    loop { // 左边
        let lens = lengths(t); if let Some((n, k)) = token(t, 0, &lens) { let r = &t[n..]; if r.is_empty() || r.starts_with(['的', ' ', '、']) || token(r, 0, &lengths(r)).is_some() || strong(&t[..n], &k) { s.ks.push(k); t = r.trim_start_matches(['的', ' ', '、']); continue } }
        let r = &t[DEGREE.find(t).map_or(0, |m| m.end())..]; if let Some(m) = TONE.find(r).or_else(|| GENRE.find(r).filter(|_| genre(r))) { let mut r = &r[m.end()..]; while let Some(x) = TONE.find(r).or_else(|| DEGREE.find(r)).or_else(|| GENRE.find(r).filter(|_| genre(r))) { r = &r[x.end()..] } if r.starts_with('的') || r.is_empty() { let w = t[..t.len() - r.len()].trim(); s.asks.push(w.into()); t = r.trim_start_matches('的').trim(); continue } } break
    }
    loop { // 右边：要从“的”、空格或另一个要求词后面断开
        t = t.trim_end_matches([' ', '、']); let cut = |t: &str| -> Option<(usize, Option<K>)> { let mut best = None; for (i, c) in t.char_indices() { if i > 0 && !t[..i].ends_with(['的', ' ', '、']) && !c.is_ascii_digit() && !"一两三四五六七八九十半竖横".contains(c) { continue } let lens = lengths(t); if let Some((n, k)) = token(t, i, &lens) { if i + n == t.len() && (i == 0 || t[..i].ends_with(['的', ' ', '、']) || strong(&t[i..], &k)) { best = Some((i, Some(k))); break } }
                if i > 0 && t[..i].ends_with(['的', ' ']) { let mut r = &t[i..]; let mut mood = false; while let Some(m) = TONE.find(r).inspect(|_| mood = true).or_else(|| GENRE.find(r).inspect(|_| mood = true)).or_else(|| DEGREE.find(r)) { r = &r[m.end()..] } if r.is_empty() && mood { best = Some((i, None)); break } } } best };
        match cut(t) { Some((i, k)) => { match k { Some(k) => s.ks.push(k), None => s.asks.push(t[i..].trim().into()) } t = t[..i].trim_end_matches(['的', ' ', '、']); if t.is_empty() { break } } None => break }
    }
    let t = t.trim_end_matches('的').trim(); if ask(t).is_some() { s.asks.push(t.into()); return String::new() } t.to_string()
}
/// 小句末尾的片子名词：“……的一分半钟微电影”里的“微电影”。给出它从哪开始
fn film_end(t: &str) -> Option<(usize, K)> { let lens = lengths(t); t.char_indices().filter_map(|(i, _)| token(t, i, &lens).filter(|(n, k)| i + n == t.len() && noun(k)).map(|(_, k)| (i, k))).next() }
re!(PRE, r"^(?:你好|您好|嗨|能不能|能否|可不可以|可以|我想请你|我想让你|想请你|请你们?|请|麻烦你?们?|帮忙|帮我们|帮我|给我们|给我|替我|我们想要?|我们要|我们需要|我想要?|我要|我需要|我打算|我准备|想要?|需要|要|打算|准备|现在|先|再|主要|就|(?:我们?)?(?:老板|领导|客户|甲方)(?:想要|要求|让我们?|叫我们?))");
re!(VERB, r"^(拍摄|拍|制作|生成|剪辑|剪|设计|创作|录制|策划|构思|做|录|弄|写|搞|整|来|出|画|编|想)(?:一下|出|成)?"); re!(CLASS, r"^\s*(?:(?:[一1两几](?:小)?(?:条|部|个|支|段|则|集|期|组|篇|份|张|套|版|场))|(?:个|条|部|支|段|场|期))\s*"); re!(TAKE, r"^(?:把|将)(.+?)(?:拍摄|拍|制作|做|剪辑|剪|改编|改|整理|变|弄|写)成(.*)$"); re!(GIFT, r"^(?:给|为|帮|替)([\p{Han}]{1,8}?)(拍摄|拍|制作|做|录|剪|生成|弄|写)"); re!(GIFT2, r"^(?:给|为|帮|替)([\p{Han}]{9,14}?)(拍摄|拍|制作|做)一?[个条部支段]");
re!(POINT, r"^(?:以?下面?|上面|这|那)(?:的|个|段|首|篇|些|句|件|份)*(?:故事|内容|话|文字|文章|事|诗|歌词|稿子|文案|描述|情节|剧本|脚本)?$"); re!(OVER, r"(?:吧|呀|啊|呢|哦|哈|好吗|可以吗|行吗|谢谢你?|，)+$");
/// 说明在讲什么的开头：“讲述”“关于”“内容是”。“讲台”“讲课”不是
fn about(t: &str) -> &str {
    re!(HEAD, r"^(?:画面(?:里|中)?(?:是|有)|(?:(?:大概)?就是|大概是|也就是)(?:讲|说|关于)?|(?:是|就是)?(?:(?:整个)?(?:故事|内容|剧情|大意|大概内容|视频|短片|片子)(?:主要)?(?:讲的?是|说的?是|是|讲述|关于|讲)|主要(?:讲述?的?是?|说的?是?|内容是)|讲述(?:的是|了)?|记录(?:的是|一下|了)?|讲的是|讲讲|说的是|关于|讲))"); let Some(m) = HEAD.find(t) else { return t }; let r = &t[m.end()..]; if m.as_str().ends_with('讲') && starts(r, &["台", "课", "着", "完", "故事", "笑话", "话", "了", "解", "座", "究", "道理", "义", "师", "价", "电话", "稿", "，"]) || m.as_str().ends_with("记录") && starts(r, &["本", "仪", "片", "员", "者", "在", "表", "册"]) || m.as_str().contains("就是") && !starts(r, &["一", "两", "几", "关", "讲", "说", "我", "他", "她"]) || size(r) < 2 { t } else { let r = r.trim_start_matches(['：', ':', ' ']); if m.as_str().ends_with("关于") || m.as_str().starts_with('是') { r.trim_end_matches('的') } else { r } }
}
/// “拍一个……的短片”：剥掉外面那层壳。first 是开头的一两句；sole 是说前面还没讲过故事
fn shell(p: &str, first: bool) -> Option<Shell> {
    let p = OVER.replace(p.trim(), "").into_owned(); let mut t = p.trim(); let mut pre = false; let mut strong = false; let mut s = Shell::default();
    while let Some(m) = PRE.find(t) { let r = &t[m.end()..]; if ends(m.as_str(), &["帮我", "帮我们", "给我", "给我们", "替我"]) && (starts(r, KIN) || GIFT2.is_match(t) && !starts(r, &["给", "为", "替"]) || GIFT.is_match(t) && !starts(r, &["把", "将", "用", "以", "按", "一"]) && !VERB.is_match(r) && !CLASS.is_match(r) && !PRE.is_match(r) && token(r, 0, &lengths(r)).is_none()) { break } if m.as_str() == "要" && r.starts_with('是') || m.as_str() == "想" && (starts(r, &["起", "到", "着", "不", "念", "了", "出"]) || pre && CLASS.is_match(r)) { break } pre = true; strong |= has(m.as_str(), &["帮", "给我", "麻烦", "请", "替我"]); t = r.trim_start_matches(['，', ' ']) }
    if starts(t, &["用", "以", "采用", "按"]) { let from = t.find(|c| !"用以采按照".contains(c)).unwrap_or(0); for (i, _) in t.char_indices().skip(2).take(16) { if i <= from || !VERB.is_match(&t[i..]) { continue } if let Some(e) = eat(t[from..i].trim_end_matches(['来', '的']).trim_end_matches("方式").trim_end_matches("手法").trim_end_matches("效果")) { if !e.ks.is_empty() || !e.mood.is_empty() { s.ks.extend(&e.ks); if !e.mood.is_empty() { s.asks.push(e.mood) } t = &t[i..]; pre = true; break } } } }
    if let Some(c) = TAKE.captures(t) { let (x, r) = (c[1].trim().to_string(), c.get(2).unwrap()); let (r, q) = match r.as_str().find(['：', ':', '\u{E000}']).or_else(|| r.as_str().find(veiled)) { Some(i) if r.as_str()[i..].contains(veiled) => (r.as_str()[..i].trim(), Some(r.as_str()[i..].trim_start_matches(['：', ':', ' ']).to_string())), _ => (r.as_str().trim(), None) };
        let r = CLASS.replace(r, "").into_owned(); let Some((i, k)) = film_end(&r) else { return None }; s.ks.push(k); let b = peel(&r[..i], &mut s); if !b.is_empty() && eat(&b).is_none() { return None } let w = POINT.is_match(&x) || has(&x, &["诗", "歌词", "日记", "文章", "小说", "散文", "作文", "这封信", "文案"]); s.points = w && q.is_none() && POINT.is_match(&x);
        s.body = match q { Some(q) if w => q, Some(q) => format!("{x}：{q}"), None if s.points => String::new(), None => x }; return Some(s) }
    let gift = GIFT.captures(t).filter(|c| !["你", "他", "她", "它", "谁", "大家", "我", "自己"].contains(&&c[1]) && !c[1].contains(['了', '着', '过'])).map(|c| (c[1].to_string(), c.get(2).unwrap().start())).or_else(|| GIFT2.captures(t).map(|c| (c[1].to_string(), c.get(2).unwrap().start()))) /* “给我们公司新出的扫地机器人拍个产品片” */; if let Some((_, i)) = &gift { t = &t[*i..] }
    if let Some(v) = VERB.captures(t) {
        let verb = v[1].to_string(); let r = &t[v[0].len()..]; let class = CLASS.find(r).map_or(0, |m| m.end()); let r = &r[class..]; re!(EPI, r"的?第\s*[一二三四五六七八九十百\d]+\s*集$"); let r = EPI.find(r).map_or(r, |m| &r[..m.start()]); /* “做一个短剧的第一集”：说的还是短剧 */ if verb == "拍" && class == 0 && starts(r, &["打", "手", "了", "着", "照", "掌", "肩", "拍", "卖", "板", "下", "桌", "门"]) { return None }
        let set = token(r, 0, &lengths(r)).is_some() || r.trim_start_matches(['的', ' ']).is_empty(); let direct = class > 0 || set;
        // “做一个视频参加比赛”“拍个短片给我妈看”：片子名词后面还跟着用处
        re!(USE, r"^(?:发给?|放|投|参加|参赛|用来|用于|给|送给?|当|作为|纪念|庆祝|上传|传)[^，。]{0,14}$"); let mut r = r; if direct && film_end(r).is_none() { let lens = lengths(r); if let Some((i, n)) = r.char_indices().filter_map(|(i, _)| token(r, i, &lens).filter(|(n, k)| noun(k) && USE.is_match(&r[i + n..])).map(|(n, _)| (i, n))).next() { let u = &r[i + n..]; match eat(u) { Some(e) if !e.ks.is_empty() => s.ks.extend(&e.ks), _ => s.asks.push(u.into()) } r = &r[..i + n] } }
        if let Some((i, k)) = film_end(r).or_else(|| r.ends_with("故事").then(|| (if r.ends_with("的故事") { r.len() - "故事".len() } else { r.len() }, K::Noun))) {
            if gift.is_some() && !direct { return bare(p.trim(), first, &mut s).then_some(s) } if !["拍", "拍摄", "制作", "生成"].contains(&verb.as_str()) && !direct { return None } s.ks.push(k); let b = peel(&r[..i], &mut s); let x = about(&b); s.about = x.len() < b.len(); s.body = x.to_string(); if k == K::Promo { s.name = format!("{}{}", if s.body.is_empty() { s.asks.last().filter(|a| genre(a)).cloned().unwrap_or_default() } else if size(&s.body) <= 8 { s.body.replace("我们", "") } else { String::new() }, &r[i..]) }
            if let Some((n, _)) = gift.as_ref().filter(|_| s.about) { s.asks.push(format!("给{n}看")) } else if let Some((n, _)) = &gift { let m = std::mem::take(&mut s.asks); s.body = if s.body.is_empty() { match m.first().filter(|m| GENRE.is_match(m)) { Some(m) => format!("{n}的{m}"), None => { s.asks = m; n.clone() } } } else { s.asks = m; if ["欢迎", "感谢", "祝福", "纪念", "庆祝", "送别", "告别", "致敬", "怀念", "表扬", "鼓励", "祝贺", "恭喜", "悼念", "思念"].contains(&s.body.as_str()) { format!("{}{n}", s.body) } else { format!("{n}的{}", s.body) } } } return Some(s)
        }
        // 没说是片子：“拍一段海边日出”“帮我做一个猫在屋顶走路”“想拍我爷爷”
        if gift.is_some() { return (class > 0 && !r.is_empty()).then(|| { s.body = format!("{}的{}", gift.unwrap().0, peel(r, &mut s)); s }) } let shoot = ["拍", "拍摄", "制作", "生成", "剪辑"].contains(&verb.as_str()); let piece = class > 0 && t[v[0].len()..][..class].contains(['条', '部', '支', '段', '集']);
        if r.trim().is_empty() || set && !(class > 0 && shoot) { return None } if strong && (class > 0 || shoot) || shoot && (class > 0 || pre || first) || piece { s.body = about(&peel(r, &mut s)).to_string(); return Some(s) } return None
    }
    bare(t, first, &mut s).then_some(s)
}
/// 没有动词的：“一条关于外婆的短片”“老周修相机的短片”“iPhone 5s 的开箱视频”
fn bare(t: &str, first: bool, s: &mut Shell) -> bool {
    if !first { return false } let class = CLASS.find(t).map_or(0, |m| m.end()); let r = &t[class..]; let Some((i, k)) = film_end(r) else { return false }; let b = r[..i].trim(); if b.is_empty() || ends(b.trim_end_matches('的'), &["看", "刷", "放", "播", "拍", "买", "演", "的老", "部老", "剪", "做"]) { return false }
    let plain = matches!(&r[i..], "电影" | "动画" | "动漫" | "影片" | "片子" | "脚本" | "剧本" | "大纲" | "提示词"); let linked = b.ends_with('的') || starts(b, &["关于"]) || b.ends_with(' '); if plain && class == 0 && !b.starts_with("关于") || !linked && size(b) > 8 || !linked && has(b, &["了", "着", "过", "在", "是", "把", "被", "和", "看", "说"]) { return false }
    s.ks.push(k); let b = peel(b, s); let x = about(&b); s.about = x.len() < b.len(); s.body = x.to_string(); if k == K::Promo { s.name = format!("{}{}", if size(&s.body) <= 8 { &s.body[..] } else { "" }, &r[i..]) } true
}

// ---------------------------------------------------------------- 写了标签的：“时长：60秒　画幅：16:9”
const LABELS: &[(&str, &str)] = &[("len", "视频时长 总时长 时长 片长 时间长度 长度"), ("aspect", "画面比例 屏幕比例 画幅比例 画幅 比例 尺寸"), ("kind", "视频类型 影片类型 类型 片种 形式 题材"), ("style", "视觉风格 视频风格 画面风格 画风 风格 呈现"), ("lang", "配音语言 语言"), ("title", "视频标题 影片名称 标题 片名 题目 剧名"), ("theme", "视频主题 主题 选题 话题"), ("product", "产品名称 商品名称 产品名 商品名 产品 商品 品名"), ("cta", "广告语 宣传语 口号 标语 slogan Slogan 引导语 行动号召 购买引导"), ("audience", "目标受众 目标人群 目标用户 受众 人群"), ("proof", "价格 优惠 参数"), ("demo", "核心卖点 产品卖点 卖点"), ("conflict", "本集冲突 冲突"), ("twist", "反转 转折"), ("hook", "悬念"), ("shop", "店名 店铺 地址"), ("signature", "招牌"), ("goal", "目标"), ("obstacle", "阻碍"),
    ("ask", "甲方要求 客户要求 老板要求 制作要求 视频要求 拍摄需求 需求 拍摄要求 画面要求 风格要求 其他要求 具体要求 要求 注意事项 注意 备注 基调 氛围 情绪 节奏 色调 色彩"), ("music", "背景音乐 音乐 配乐 BGM bgm"), ("sub", "字幕"), ("ending", "结局 结尾"), ("cast", "主要人物 出场人物 人物介绍 人物设定 角色设定 人物 角色 主角 演员"), ("place", "拍摄地点 地点 场景"), ("time", "时间"), ("story", "故事梗概 故事内容 故事大纲 故事简介 故事 剧情简介 剧情 情节 简介 梗概 视频内容 影片内容 画面内容 内容 画面 正文 大纲 脚本 剧本 分镜脚本 分镜"), ("script", "口播文案 口播内容 口播稿 文案 稿子 原稿 台词稿"), ("narr", "旁白 画外音 解说词 解说 独白")];
fn label(w: &str) -> Option<&'static str> { let w = w.trim(); LABELS.iter().find(|x| x.1.split(' ').any(|y| y == w)).map(|x| x.0) }
static LABEL: LazyLock<Regex> = LazyLock::new(|| { let mut l: Vec<&str> = LABELS.iter().flat_map(|x| x.1.split(' ')).collect(); l.sort_by_key(|x| std::cmp::Reverse(size(x))); let l = l.join("|"); Regex::new(&format!(r"(^|[\n，。；;,　 \t|｜/”])\s*(?:[【\[]\s*({l})\s*[】\]]\s*[：:]?|({l})(?:[（(]([^）)\n]{{1,16}})[）)])?\s*[：:])\s*")).unwrap() });
/// 拆成“标签、内容”。没有标签的部分标签是空的。写内容的标签一直管到下一个标签，写设置的只管到这一句
fn labelled(t: &str) -> Vec<(&'static str, String)> {
    let at: Vec<(usize, usize, &'static str, String)> = LABEL.captures_iter(t).filter_map(|c| { let g = c.get(0).unwrap(); Some((g.start() + c[1].len(), g.end(), label(c.get(2).or(c.get(3))?.as_str())?, c.get(4).map(|x| x.as_str().to_string()).unwrap_or_default())) }).collect();
    if at.is_empty() { return vec![("", t.to_string())] } let mut v = vec![("", t[..at[0].0].to_string())];
    for (i, (_, s, k, more)) in at.iter().enumerate() { if *k == "narr" && !more.is_empty() { v.push(("voice", more.clone())) }
        let z = at.get(i + 1).map_or(t.len(), |x| x.0); let body = &t[*s..z]; let quoted = body.trim_start().starts_with(veiled); let line = body.find('\n').unwrap_or(body.len()); let stop = body.find(['。', '；', '\n']).unwrap_or(body.len());
        let cut = match *k { "story" | "script" => body.len(), _ if quoted => body.char_indices().find(|x| veiled(x.1)).map_or(body.len(), |x| x.0 + 3), "narr" | "ask" | "cast" | "music" => line, _ => stop }; v.push((k, body[..cut].trim().to_string())); let more = body[cut..].trim_start_matches(['。', '；', '，', '\n', ' ', '　']); if !more.trim().is_empty() { v.push(("", more.to_string())) }
    } v
}

// ---------------------------------------------------------------- 写好镜号、时码、分幕的脚本
#[derive(Default, Debug, Clone, PartialEq)]
pub struct Cut { pub name: String, /** 幕、场：里面还要再分镜头 */ pub act: bool, pub from: i64, pub to: i64, pub secs: i64, pub text: String, pub camera: String, pub sound: String, pub place: String }
re!(MARK, r"(?m)(?:^|(?P<gap>[\s。；！？：:，]))[ \t]*(?:[【\[]\s*)?(?:(?P<shot>(?:镜头|分镜|镜|[Ss]hot|SHOT|画面)\s*(?P<a>\d{1,3}|[一二三四五六七八九十]{1,3})|第\s*(?P<b>\d{1,3}|[一二三四五六七八九十]{1,3})\s*(?:个?镜头?|个?画面))|(?P<act>第\s*(?P<c>\d{1,2}|[一二三四五六七八九十]{1,3})\s*(?:幕|场|段|部分|节|章)|(?:场景|场次|幕)\s*(?P<d>\d{1,2}|[一二三四五六七八九十]{1,3}))|(?P<code>(?P<f1>\d{1,2}:\d{2}(?::\d{2})?)\s*(?:-|–|—|~|～|到|至)\s*(?P<f2>\d{1,2}:\d{2}(?::\d{2})?)|第?\s*(?P<g1>\d+(?:\.\d+)?)\s*[sS秒]?\s*(?:-|–|—|~|～|到|至)\s*(?P<g2>\d+(?:\.\d+)?)\s*(?:秒钟?|[sS]))|(?P<list>(?P<e>\d{1,2})\s*[.、．)）]|[（(](?P<g>\d{1,2})[)）]|(?P<h>[①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳])|(?P<i>[一二三四五六七八九十]{1,3})、))\s*(?:[】\]]\s*)?");
re!(SPAN, r"^\s*[（(【\[]?\s*(?:(\d{1,2}):(\d{2})\s*(?:-|–|—|~|～|到|至)\s*(\d{1,2}):(\d{2})|第?\s*(\d+(?:\.\d+)?)\s*[sS秒]?\s*(?:-|–|—|~|～|到|至)\s*(\d+(?:\.\d+)?)\s*(?:秒钟?|[sS])|(?:时长\s*[：:]?\s*)?(\d+(?:\.\d+)?)\s*(?:秒钟?|[sS]))\s*[）)】\]]?\s*");
fn clock(t: &str) -> i64 { t.split(':').fold(0, |n, x| n * 60 + x.trim().parse::<i64>().unwrap_or(0)) * 1000 }
fn span(t: &str) -> Option<(usize, i64, i64, i64)> { let c = SPAN.captures(t)?; let f = |i: usize| c.get(i).and_then(|x| x.as_str().parse::<f64>().ok()); let s = |x: f64| (x * 1000.0) as i64; let n = c.get(0).unwrap().end(); if let (Some(a), Some(b), Some(x), Some(y)) = (f(1), f(2), f(3), f(4)) { return Some((n, s(a * 60.0 + b), s(x * 60.0 + y), 0)) } if let (Some(a), Some(b)) = (f(5), f(6)) { return Some((n, s(a), s(b), 0)) } f(7).filter(|x| { let w = c.get(0).unwrap().as_str(); w.trim_start().starts_with(['（', '(', '【', '[']) || w.contains("时长") || *x <= 120.0 && t[n..].starts_with(['，', ',', '、', '；', ';', '：', ':']) /* “5秒，老周推开店门”是时长；“5秒后他转身”不是 */ }).map(|x| (n, 0, 0, s(x))) }
/// 至少两条、编号接得上，才当成写好的分镜。给出（前面的话，每一条，后面的话，中间原文）
pub fn listed(text: &str) -> Option<(String, Vec<Cut>, String, String)> {
    struct M { s: usize, e: usize, kind: u8, no: i64, from: i64, to: i64, name: String }
    let n = |x: Option<regex::Match>| x.map(|m| { let w = m.as_str(); "①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳".chars().position(|c| w.starts_with(c)).map(|p| p as i64 + 1).or_else(|| num(w).map(|x| x as i64)).unwrap_or(0) });
    let mask = brief::mask(text); let all: Vec<M> = MARK.captures_iter(&mask).filter_map(|c| { let g = c.get(0).unwrap(); let gap = c.name("gap").map_or(0, |x| x.len()); let (kind, no) = if c.name("shot").is_some() { (1, n(c.name("a").or(c.name("b")))?) } else if c.name("act").is_some() { (2, n(c.name("c").or(c.name("d")))?) } else if c.name("code").is_some() { (3, 0) } else { (4, n(c.name("e").or(c.name("g")).or(c.name("h")).or(c.name("i")))?) };
        let (from, to) = if let (Some(a), Some(b)) = (c.name("f1"), c.name("f2")) { (clock(a.as_str()), clock(b.as_str())) } else if let (Some(a), Some(b)) = (c.name("g1"), c.name("g2")) { let s = |x: &str| (x.parse::<f64>().unwrap_or(0.0) * 1000.0) as i64; (s(a.as_str()), s(b.as_str())) } else { (0, 0) };
        // 行内的“1.”前面要有空格或标点；“3.5 米”不是编号
        let w = g.as_str(); if kind == 4 && text[g.end()..].starts_with(|c: char| c.is_ascii_digit()) { return None } Some(M { s: g.start() + gap, e: g.end(), kind, no, from, to, name: w[gap..].trim().trim_matches(['【', '】', '[', ']', '：', ':', ' ', '，']).to_string() }) }).collect();
    // 哪一种编号先凑够两条、又接得上，就按哪一种拆
    let run = |k: u8| -> Vec<&M> { let mut v: Vec<&M> = vec![]; for m in all.iter().filter(|m| m.kind == k) { let ok = match v.last() { None => k == 3 && m.to > m.from || k != 3 && m.no == 1, Some(l) => if k == 3 { m.to > m.from && m.from >= l.to - 1000 && m.from <= l.to + 2000 } else { m.no == l.no + 1 } }; if ok { v.push(m) } } v }; let runs = [1, 2, 3, 4].map(run); let v = runs.into_iter().find(|v| v.len() > 1)?;
    let head = text[..v[0].s].trim_end().trim_end_matches(['：', ':']).to_string(); let mut tail = String::new(); let mut cuts: Vec<Cut> = vec![]; let mut end = text.len();
    for (i, m) in v.iter().enumerate() {
        let z = v.get(i + 1).map_or(text.len(), |x| x.s); let mut body = text[m.e.min(z)..z].to_string();
        // 最后一条后面跟着的“时长 60 秒，16:9”“标题：……”是整片的设置
        if i + 1 == v.len() { let mut cut = body.len(); let (hid, _) = veil(&body); let full = body.clone(); let back = |k: usize| { let mut n = 0; let mut q = brief::QUOTED.find_iter(&full).map(|x| x.len()); for c in hid[..k].chars() { n += if veiled(c) { q.next().unwrap_or(3) } else { c.len_utf8() } } n };
            for (p, _) in hid.char_indices().filter(|x| "。！？\n；".contains(x.1)) { let from = p + hid[p..].chars().next().unwrap().len_utf8(); let rest = &hid[from..]; if rest.trim().is_empty() { break } let set = rest.split(['。', '，', '；', '\n', '　', ' ', ',']).map(str::trim).filter(|x| !x.is_empty()).all(|x| LABEL.captures(x).is_some_and(|c| !["narr", "music", "sub", "place", "time", "story", "ending"].contains(&label(c.get(2).or(c.get(3)).unwrap().as_str()).unwrap_or(""))) || eat(x).is_some_and(|e| !e.ks.is_empty() || !e.mood.is_empty()) || ask(x).is_some()); if set { cut = back(from); break } } tail = body[cut..].trim().to_string(); body.truncate(cut); end = z - (text[m.e.min(z)..z].len() - cut) }
        let mut c = Cut { name: m.name.clone(), act: m.kind == 2, from: m.from, to: m.to, ..Default::default() }; let mut b = body.trim_start_matches(['：', ':', ' ', '　', '，', '|', '｜', '\t']); if let Some((k, f, t, s)) = span(b) { (c.from, c.to, c.secs) = (if t > 0 { f } else { c.from }, if t > 0 { t } else { c.to }, s); b = &b[k..] }
        let b = b.trim_start_matches(['：', ':', ' ', '　', '，', ',', '、', '；', ';', '|', '｜', '\t']).trim(); parts_of(b, &mut c); if (c.secs, c.to) == (0, 0) { after(&mut c) } if c.text.is_empty() && c.camera.is_empty() { return None } cuts.push(c)
    }
    if cuts.iter().filter(|c| size(&c.text) >= 2).count() < 2 { return None } if cuts.iter().any(|c| c.to > 0 && c.to <= c.from) { for c in &mut cuts { (c.from, c.to) = (0, 0) } } Some((head, cuts, tail, text[v[0].s..end].trim().to_string()))
}
/// 秒数写在一条的末尾：“林晚推开门，5秒。”“（约 3 秒）”
fn after(c: &mut Cut) {
    re!(END, r"(?:[，,、。；;\s]+|[（(【\[])\s*(?:时长|用时|持续|大约|大概|约|共)?\s*[：:]?\s*(\d+(?:\.\d+)?|[一二两三四五六七八九十]{1,3})\s*(?:秒钟?|[sS])(?:左右)?\s*[）)】\]]?\s*[。；;]?\s*$");
    let Some(m) = END.captures(&c.text) else { return }; let n = m[1].parse::<f64>().ok().or_else(|| num(&m[1]).map(|x| x as f64)).unwrap_or(0.0); let at = m.get(0).unwrap().start(); if n > 0.0 && n <= 120.0 && size(&c.text[..at]) >= 2 { c.secs = (n * 1000.0) as i64; c.text.truncate(at) }
}
/// 一条里写了“画面：”“台词：”“景别：”的，各归各的
fn parts_of(b: &str, c: &mut Cut) {
    re!(STAGE, r"^(开场|开头|引入|起因|铺垫|发展|经过|冲突|高潮|转折|反转|结尾|结局|收尾|片头|片尾)\s*[：:]\s*"); let b = match STAGE.captures(b) { Some(m) => { c.name = m[1].to_string(); &b[m[0].len()..] } None => b };
    re!(PART, r"(?:^|[\s，。；;|｜/”])[ \t]*[【\[]?(画面内容|画面描述|画面|内容|动作|台词|对白|旁白|画外音|解说|字幕|音效|声音|音乐|配乐|景别|运镜|镜头运动|镜头|机位|时长|时间|地点|场景|人物|出场|备注)[】\]]?\s*[：:]\s*"); let m = brief::mask(b); let at: Vec<(usize, usize, &str)> = PART.captures_iter(&m).map(|x| { let (g, w) = (x.get(0).unwrap(), x.get(1).unwrap()); (g.start(), g.end(), &b[w.range()]) }).collect();
    let mut text: Vec<String> = vec![]; let mut add = |x: &str| { let x = x.trim().trim_matches(['|', '｜', ' ', '　', '\t', '，']).trim(); if !x.is_empty() { text.push(x.replace(['|', '｜', '\t'], "，")) } }; add(&b[..at.first().map_or(b.len(), |x| x.0)]); let tail = |x: &str| x.trim().trim_end_matches(['。', '，', '；', '|', '｜', ' ', '\n']).to_string(); let say = |x: &str| { let x = x.trim().trim_end_matches(['|', '｜']).trim(); if x.contains(['“', '「', '"']) { x.to_string() } else { match x.split_once(['：', ':']).filter(|y| size(y.0) <= 6) { Some((n, t)) => format!("{n}：“{}”", t.trim()), None => format!("“{x}”") } } };
    for (i, (_, e, w)) in at.iter().enumerate() { let v = &b[*e..at.get(i + 1).map_or(b.len(), |x| x.0)]; if v.trim().is_empty() || ["无", "无。", "没有"].contains(&v.trim()) { continue } match *w {
        "景别" | "运镜" | "镜头运动" | "镜头" | "机位" => { if !c.camera.is_empty() { c.camera.push('，') } c.camera += &tail(v) } "音效" | "声音" | "音乐" | "配乐" => { if !c.sound.is_empty() { c.sound.push('，') } c.sound += &tail(v) } "时长" | "时间" => { if let Some(l) = lengths(v).first() { c.secs = l.ms } else { add(v) } } "地点" | "场景" => c.place = tail(v).chars().take(20).collect(),
        "旁白" | "画外音" | "解说" => { let x = say(v); add(&if x.starts_with('“') || x.starts_with('「') { format!("旁白：{x}") } else { x }) } "台词" | "对白" => add(&say(v)), "字幕" => add(&format!("字幕：{}", v.trim())), _ => add(v) } }
    c.text = text.join("。").replace("。。", "。").replace("”。旁白", "”旁白"); c.text = c.text.trim().trim_end_matches(['；', '，']).to_string();
}

// ---------------------------------------------------------------- 整段话
#[derive(Default, Debug, Clone, PartialEq)]
pub struct Want {
    pub kind: String, /** 自定义片种叫什么：公司宣传片、教程 */ pub custom: String, pub ms: i64, /** 说到时长了，没听准是多少 */ pub unclear: bool, pub aspect: String, pub medium: String, pub style: String, pub lang: Option<(String, String)>, pub one_take: bool, pub product: String,
    /** 去掉要求以后剩下的故事 */ pub rest: String, pub title: String, pub theme: String, /** 温馨一点、不要太煽情：整片的要求，不是一个镜头 */ pub asks: Vec<String>, pub subs: String, pub script: String, pub ending: String, pub cast: String,
    /** 写明了是哪一格的：受众、购买引导、价格 */ pub own: BTreeMap<String, String>, /** 有没有听出任何设置 */ pub set: bool, /** 贴的是写好镜号的脚本 */ pub cuts: usize,
}
impl Want {
    fn take(&mut self, ks: &[K]) { for k in ks { match *k {
        K::Len(0) => self.unclear = true, K::Len(n) => { if self.ms == 0 { self.ms = n } self.unclear = false } K::Aspect(a) => if self.aspect.is_empty() { self.aspect = a.into() }, K::Kind(x) => if self.kind.is_empty() || self.kind == "film" && x == "action" { self.kind = x.into() }, K::Named(n) => if self.kind.is_empty() { self.kind = "custom".into(); self.custom = n.into() }, K::Promo => if self.kind.is_empty() { self.kind = "custom".into() },
        K::Medium(m) => if self.medium.is_empty() { self.medium = m.into() }, K::Style(s) => if self.style.is_empty() { self.style = s.into() }, K::Lang(l, x) => if self.lang.is_none() { self.lang = Some((l.into(), x.into())) }, K::OneTake => self.one_take = true, K::Noun => {} } self.set |= *k != K::Noun } }
    fn want(&mut self, t: &str) { let t = t.trim().trim_end_matches(['。', '，', '；']); if !t.is_empty() && !self.asks.iter().any(|x| x == t) { self.asks.push(t.into()) } }
}
re!(SELL, r"^(?:主要|重点|我们?|想要?|要|帮我|专门|是)*(?:(?:给|向|跟|为)(?:大家|你们|您|各位(?:朋友|观众|家人|老板)?|观众(?:朋友)?|粉丝|网友|[\p{Han}]{1,5}们))?(卖|带货|推广|推荐|种草|安利|介绍|展示|宣传)(?:的是|的|一下|一?款|)?\s*([一两三几这那]?(?:只|款|台|件|双|把|瓶|盒|支|部|辆|杯|包|套|张|份|盏|块|副|枚|束|箱|罐|袋|本))?\s*((?:我们|我家|自家|店里|公司|咱们?)?(?:新出|新上|最新|刚出|自己做|手工做?)?的?)([^，。；：\n]{2,24})$");
const GOODS: &[&str] = &["杯", "壶", "灯", "表", "机", "鞋", "包", "衣", "裙", "裤", "帽", "茶", "酒", "水", "咖啡", "奶", "霜", "膏", "油", "面膜", "口红", "香水", "耳机", "音箱", "相机", "椅", "桌", "床", "垫", "枕", "被", "锅", "刀", "碗", "盘", "笔", "本", "书", "玩具", "饼", "糕", "糖", "果", "零食", "饮料", "车", "壳", "膜", "线", "充电", "手环", "戒指", "项链", "耳环", "眼镜", "雨伞", "洗", "剂", "液", "粉", "米", "面包", "巧克力", "产品", "新品", "套装", "橙", "苹果", "梨", "桃", "瓜", "葡萄", "草莓", "樱桃", "枣", "菜", "鱼", "虾", "蟹", "肉", "蛋", "蜜", "面", "酱", "醋", "豆", "丝", "布", "瓷", "陶", "花", "手机", "电脑", "平板", "键盘", "鼠标", "电视", "冰箱", "空调", "风扇", "滑板", "沙发", "柜", "箱", "伞", "器", "仪", "具"];
/// 这件东西最后那个字：“保温杯”是“杯”，镜头里写“拿起杯子”说的也是它
pub fn goods(n: &str) -> Option<&'static str> { GOODS.iter().copied().filter(|g| n.ends_with(g)).max_by_key(|g| size(g)) }
/// “卖一只银色保温杯”“展示我家的手冲咖啡壶”：卖的是什么、是带货还是展示
fn sell(p: &str) -> Option<(String, &'static str)> {
    let c = SELL.captures(p)?; let (verb, x) = (&c[1], c[4].trim().trim_end_matches("的视频").trim_end_matches("的短片").trim_end_matches("的广告").trim_end_matches("的短视频").to_string()); if verb == "卖" && starts(&x, &["掉", "了", "力", "萌", "身", "完", "不", "给", "出"]) || who::folk(&x) || has(&x, &["了", "在", "被", "把", "着", "给", "去", "来到"]) || size(&x) < 2 { return None }
    let deal = ["卖", "带货", "推广", "种草", "安利"].contains(&verb); let x = if deal { x.strip_prefix("一个").or_else(|| x.strip_prefix("这个")).or_else(|| x.strip_prefix("一种")).filter(|r| size(r) >= 2).map(String::from).unwrap_or(x) } else { x }; let core = x.rsplit('的').next().unwrap_or(&x).to_string(); if !deal && (has(&core, &["人", "故事", "家乡", "城市", "学校", "公司", "村", "文化", "历史", "风景", "景点", "自己", "生活", "过程", "方法", "技巧", "作品", "舞", "才艺", "成长", "怎么", "如何", "为什么"]) || c.get(2).is_none() && !GOODS.iter().any(|g| core.contains(g))) { return None }
    let own = c[3].trim_end_matches('的'); let x = if !own.is_empty() && !c[3].ends_with('的') { format!("{own}{x}") } else if own.is_empty() { x } else if ["新出", "新上", "最新", "刚出"].iter().any(|w| own.ends_with(w)) { x } else { format!("{own}的{x}") }; Some((x, if deal || verb == "推荐" { "commerce" } else { "product" }))
}
/// 有人用空格代替逗号：“3D 国漫风格 45秒 少年在崖边练剑”。单独成词的要求拆出来；数字和单位之间的空格不算隔开。
/// “红灯还有 8 秒，她冲了出去”是故事里的话，空格只是排版留的，不拆：挨着别的要求、跟在“短片”后面的几秒才算片长；前面还在讲故事的，只认一开头和最末尾说的那种
fn spaced(t: &str) -> String {
    re!(UNIT, r"([23][dD])[ \t]+(国漫|卡通|动画)"); re!(NUM, r"(\d)[ \t]+(秒|分|s\b|S\b)"); re!(MIN, r"(分钟?|小时)[ \t]+(\d)"); re!(DUR, r"^\d+(?:\.\d+)?\x{1}?(?:秒|分|[sS]\b|min)");
    re!(TOLD, r"(?:[了过着停等约近隔每前后第共差剩到]|持续|大概|整整|足足|长达|至少|最多|超过|只有|还有|剩下|过去|倒计时|倒数|慢动作|定格|沉默|静止|憋气|坚持|用时|耗时|历时)$"); re!(FILM, r"(?:短片|视频|微电影|影片|片子|纪录片|短剧|广告|宣传片|预告片|动画|口播|剧情|故事|[Vv]log|VLOG|MV)$");
    const STOPS: [char; 11] = ['，', '。', '；', '！', '？', ',', ';', '!', '?', '\n', '\r']; let hanc = |c: Option<char>| c.is_some_and(han); let solid = |w: &str| w.replace('\u{1}', ""); let set = |w: &str| w.chars().any(|c| c.is_alphanumeric()) && eat(&solid(w)).is_some_and(|e| !e.ks.is_empty());
    let t = MIN.replace_all(&NUM.replace_all(&UNIT.replace_all(t, "$1$2"), "$1\u{1}$2"), "$1\u{1}$2").into_owned(); let parts: Vec<&str> = t.split_inclusive(STOPS).collect(); let full = |p: &&str| p.chars().any(|c| c.is_alphanumeric()); let (first, last) = (parts.iter().position(full), parts.iter().rposition(full));
    parts.iter().enumerate().map(|(k, p)| {
        let p = &match p.rfind(veiled).map(|i| p.split_at(i + 3)) { Some((a, b)) if set(b.trim_end_matches(STOPS)) => format!("{a}，{b}"), _ => p.to_string() }[..]; let body = p.trim_end_matches(STOPS); let end = &p[body.len()..]; let l: Vec<&str> = body.split_whitespace().collect(); if l.len() < 2 { return p.to_string() }
        if shell(&solid(body), true).is_some_and(|s| !s.ks.is_empty()) || eat(&solid(body)).is_some_and(|e| !e.ks.is_empty()) { return p.to_string() }
        let long = |i: usize| { let secs = l[i].split(|c: char| !c.is_ascii_digit()).next().and_then(|n| n.parse::<i64>().ok()).unwrap_or(0) * if l[i].contains('分') { 60 } else { 1 };
            if i > 0 && !TOLD.is_match(l[i - 1]) && (set(l[i - 1]) || FILM.is_match(l[i - 1])) || l.get(i + 1).is_some_and(|x| set(x)) { return true } if i == 0 { return Some(k) == first } if TOLD.is_match(l[i - 1]) { return false }
            if Some(k) == last { secs >= 10 } else { Some(k) == first && secs >= 15 && !l[i - 1].contains(['他', '她', '它', '我', '你']) } };
        let good = |i: usize| set(l[i]) && (!DUR.is_match(l[i]) || long(i)) && !(i > 0 && l[i - 1].ends_with(|c: char| c.is_ascii_alphabetic()) && l[i].starts_with(|c: char| c.is_ascii_digit()) && solid(l[i]).len() < 4) && !(i + 1 < l.len() && l[i + 1].starts_with('的'));
        let mut o = l[0].to_string(); for i in 1..l.len() { let glue = hanc(l[i - 1].chars().last()) && hanc(l[i].chars().next()) && !l[i].starts_with('的'); o.push(if !(DUR.is_match(l[i]) && !long(i)) /* 故事里数的几秒，跟着前面那句 */ && (good(i - 1) || good(i) || glue && !DUR.is_match(l[i - 1])) { '，' } else { ' ' }); o += l[i] } o + end }).collect::<String>().replace('\u{1}', " ")
}
/// 片名写在书名号里：开头单独一个《归途》，或者“叫《归途》的短片”“短片《归途》”
fn named(t: &str) -> (String, String) {
    re!(BOOK, r"^\s*《([^》\n]{1,20})》[\s，。：:、\-—]*"); re!(CALLED, r"(?:(?:片名|标题|题目|名字|名)?(?:就?叫做?|是|为)?[：:]?\s*)《([^》\n]{1,20})》(的)?"); if let Some(c) = BOOK.captures(t) { let r = &t[c[0].len()..]; if !r.starts_with(['的', '里', '中', '是', '这']) && !r.is_empty() { return (c[1].to_string(), r.to_string()) } }
    if let Some(c) = CALLED.captures(t) { let g = c.get(0).unwrap(); let (b, a) = (&t[..g.start()], &t[g.end()..]); let near = ends(b.trim_end(), &["短片", "视频", "微电影", "影片", "片子", "纪录片", "短剧"]) || starts(a, &["短片", "视频", "微电影", "影片", "片子", "纪录片", "短剧"]); let said = g.as_str().starts_with(['叫', '就', '片', '标', '题', '名']); let clean = { let x = b.trim_end(); x.is_empty() || x.ends_with(['，', '。', '；', '！', '？', '\n', '、', '：', ':']) || ends(x, &["短片", "视频", "微电影", "影片", "片子", "纪录片", "短剧", "电影", "故事的", "片子的", "视频的", "短片的", "影片的", "电影的", "它的", "一个", "一部", "一条", "一段", "一支"]) }; if near || said && clean && has(&t[..g.end()], &["拍", "做", "片名", "标题", "题目"]) { let b = b.trim_end_matches(['，', '。', ' ']); return (c[1].to_string(), format!("{b}{}", if b.is_empty() { a.trim_start_matches(['，', '。', ' ']) } else { a })) } } (String::new(), t.to_string())
}
/// 听懂一段话。故事里的“等了三分钟”“她说英语”“来到电影院”一个字都不动
pub fn read(text: &str) -> Want {
    let mut w = Want::default(); let text = tidy(text);
    // 写好了镜号的：前后的话是设置，中间原样留着
    if let Some((head, cuts, tail, body)) = listed(&text) { let two = if head.trim().is_empty() || tail.trim().is_empty() { format!("{head}{tail}") } else { format!("{head}\n{tail}") }; let two = two.lines().filter(|l| label(l.trim().trim_end_matches(['：', ':'])).is_none()).collect::<Vec<_>>().join("\n"); if !two.contains("口播") { let mut w = if two.trim().is_empty() { w } else { read(&two) }; if w.ms == 0 && let Some(z) = cuts.iter().map(|c| c.to).max().filter(|z| (3000..=3_600_000).contains(z)).or_else(|| { let n: i64 = cuts.iter().map(|c| c.secs).sum(); (cuts.iter().all(|c| c.secs > 0) && n >= 3000).then_some(n) }) { w.ms = z; w.set = true }
            let own = std::mem::take(&mut w.rest); if !own.is_empty() && w.theme.is_empty() { w.theme = own } w.rest = body; w.cuts = cuts.len(); return w } }
    // 一上来就是“大家好，今天给大家讲……”：贴的是要念的稿子
    re!(TALK, r"^\s*(?:(?:哈喽|嗨)?大家好|家人们|姐妹们|兄弟们|朋友们|宝子们|各位(?:朋友|家长|同学|老板)|今天(?:我)?(?:要|想|就|来)*(?:给|跟|和|教|告诉)?(?:大家|你们?|各位)?(?:讲|聊|说|分享)(?:的是|一下|一聊|一讲|说|讲|聊)?)"); if TALK.is_match(&text) && text.chars().filter(|c| "。！？!?".contains(*c)).count() > 1 { let (b, tail) = body_of(&text); let mut w = if tail.is_empty() { w } else { read(tail) }; w.kind = "talk".into(); w.script = b.trim().into(); w.rest.clear(); return w }
    let (t, said) = veil(&text); let (title, t) = named(&t); w.title = title; let back = |x: &str| unveil(x, &said); let bare = |x: &str| back(x).trim().trim_matches(['“', '”', '《', '》', '「', '」']).to_string(); let mut rest: Vec<(String, char, bool)> = vec![]; // 话、后面的标点、是不是只有话题
    for (k, v) in labelled(&t) {
        if v.trim().is_empty() { continue } let line = v.trim_end_matches(['。', '；', '，', ' ']); match k {
            "" => flow(&v, &mut w, &mut rest), "story" | "script" => { let (b, tail) = body_of(&v); if k == "script" { if w.kind.is_empty() { w.kind = "talk".into() } w.script = back(b.trim().trim_matches(['“', '”'])) } else { for (x, e) in clauses(b) { rest.push((x, e, false)) } } if !tail.is_empty() { flow(tail, &mut w, &mut rest) } }
            "len" => { match lengths(&format!("时长{line}")).first() { Some(l) if l.ms > 0 => { w.ms = l.ms; w.set = true } _ => w.unclear = true } /* “时长：60秒，竖屏，粤语”：同一行后面跟着的也是设置 */ if let Some((_, more)) = line.split_once(['，', ',', '、']) { let mut l = vec![]; flow(more, &mut w, &mut l); rest.extend(l) } } "aspect" | "kind" | "style" | "lang" => { let before = (w.kind.clone(), w.style.clone(), w.medium.clone(), w.aspect.clone(), w.lang.clone()); let lens = lengths(line); let mut at = 0; let mut ks = vec![]; while at < line.len() { match token(line, at, &lens) { Some((n, k)) => { ks.push(k); at += n } None => at += line[at..].chars().next().unwrap().len_utf8() } } w.take(&ks); if ks.contains(&K::Promo) { w.custom = line.into() } if (w.kind.clone(), w.style.clone(), w.medium.clone(), w.aspect.clone(), w.lang.clone()) == before { w.want(&format!("{}：{}", match k { "aspect" => "画幅", "kind" => "类型", "lang" => "语言", _ => "风格" }, back(line))) } }
            "title" => w.title = bare(line), "theme" => w.theme = back(line), "product" => w.product = bare(line), "cta" | "audience" | "proof" | "demo" | "conflict" | "twist" | "hook" | "shop" | "signature" | "goal" | "obstacle" => { w.own.insert(k.into(), bare(line)); } "ending" => w.ending = back(line), "cast" => w.cast = back(line), "sub" => if has(line, &["中文", "英文", "英语", "日文", "日语", "粤语", "双语", "中英", "不要", "不用", "不加", "去掉", "要", "加", "大一点", "小一点", "大点", "小点", "字体", "颜色", "位置", "底部", "顶部", "居中"]) { w.subs = back(line) } else { rest.push((format!("字幕：{}", v.trim()), '。', false)) }, "place" | "time" => if k == "time" && lengths(line).first().is_some_and(|l| l.ms > 0) { w.ms = lengths(line)[0].ms; w.set = true } else { w.own.insert(k.into(), back(line)); },
            "music" => w.want(&format!("音乐：{}", back(line))), "narr" => rest.push((format!("旁白：{}", if v.contains(veiled) { v.trim().to_string() } else { format!("“{}”", v.trim()) }), '\n', false)), "voice" => w.want(&format!("旁白：{line}")), _ => { let mut l = vec![]; flow(&v, &mut w, &mut l); let goods = ["commerce", "product"].contains(&w.kind.as_str()); for r in l { if goods { rest.push(r) } else { w.want(&back(&r.0)) } } } }
    }
    // 只有话题、后面另有故事的：话题记成主题；说到人的（“关于外婆”）留在故事里，不然后面的“她”不知道是谁
    let more = rest.iter().any(|r| !r.2); if more { let mut keep = vec![]; for r in rest { if r.2 && !who::hit(&r.0) { if w.theme.is_empty() { w.theme = back(&r.0) } } else { keep.push(r) } } rest = keep }
    let n = rest.len(); w.rest = back(&rest.into_iter().enumerate().map(|(i, (t, e, _))| if i + 1 == n { t } else { format!("{t}{}", if e == '：' || e == ':' { '，' } else { e }) }).collect::<String>()).trim().to_string(); w.product = back(&w.product);
    if !["commerce", "product"].contains(&w.kind.as_str()) && w.product.is_empty() && w.kind.is_empty() { if let Some(_) = w.own.get("cta") { w.kind = "commerce".into() } } if w.kind.is_empty() && !w.product.is_empty() { w.kind = "commerce".into() } if !["commerce", "product"].contains(&w.kind.as_str()) { w.product.clear() }
    if w.style == "battle" && w.medium == "3d" { w.style = "battle3d".into() } // “3D 热血战斗”会拆成两个词听
    if !w.style.is_empty() { if w.medium.is_empty() { w.medium = lexicon::item("styles", &w.style)["mediums"][0].as_str().unwrap_or("").into() } else if !lexicon::style_fits(&w.style, &w.medium) { w.style.clear() } } w
}
/// 正文末尾带的“竖屏，30 秒”不是正文
fn body_of(v: &str) -> (&str, &str) { let mut z = v.trim_end().len(); loop { let t = v[..z].trim_end_matches(['。', '！', '？', '!', '?', '\n', ' ', '；']); let Some(k) = t.rfind(['。', '！', '？', '!', '?', '\n', '；']) else { break }; let from = k + t[k..].chars().next().unwrap().len_utf8(); if t[from..].split(['，', ',', '、', ' ', '　']).filter(|p| !p.trim().is_empty()).map(eat).collect::<Option<Vec<_>>>().is_some_and(|l| l.iter().all(|e| !e.ks.is_empty() || !e.mood.is_empty()) && l.iter().any(|e| !e.ks.is_empty())) { z = from } else { break } } (&v[..z], v[z..].trim()) }
/// 口播：“主题：几句话”里的那几句。“16:9”“时长：40 秒”里的冒号不是；末尾带的“竖屏，30 秒”不是稿子
pub fn spoken(text: &str) -> Option<String> {
    let c: Vec<(usize, char)> = text.char_indices().collect(); let digit = |i: Option<usize>| i.and_then(|i| c.get(i)).is_some_and(|x| x.1.is_ascii_digit());
    let at: Vec<(usize, String)> = (0..c.len()).filter(|&i| "：:\n".contains(c[i].1) && !(digit(i.checked_sub(1)) && digit(Some(i + 1)))).map(|i| (c[i].0 + c[i].1.len_utf8(), text[..c[i].0].rsplit(['，', '。', '；', '\n', '：', ':']).next().unwrap_or("").trim().to_string())).collect();
    let from = at.iter().find(|x| ends(&x.1, &["内容", "文案", "稿子", "正文", "口播稿", "原稿", "台词", "如下"])).or_else(|| at.iter().find(|x| !ends(&x.1, &["时长", "片长", "长度", "画幅", "比例", "尺寸", "风格", "画风", "要求", "类型", "语言", "语速", "受众", "平台", "主题", "标题"])))?.0;
    let s = body_of(text[from..].trim().trim_start_matches('“').trim_end_matches('”')).0.trim().trim_end_matches('”').to_string(); Some(s).filter(|b| b.chars().filter(|c| "。！？!?".contains(*c)).count() >= 2 && size(b) >= 20)
}
/// 断成小句：“16:9”里的冒号不断，“他说：‘…’”不断
fn clauses(t: &str) -> Vec<(String, char)> {
    let (mut v, mut cur) = (vec![], String::new()); let mut it = t.chars().peekable(); while let Some(c) = it.next() { if "，。；！？：,;!?:\n".contains(c) && !("：:".contains(c) && (cur.ends_with(|x: char| x.is_ascii_digit()) && it.peek().is_some_and(|n| n.is_ascii_digit()) || it.peek().is_some_and(|n| veiled(*n)) && !eat(&cur).is_some_and(|e| !e.ks.is_empty()))) { if !cur.trim().is_empty() { v.push((std::mem::take(&mut cur).trim().to_string(), c)) } else { cur.clear(); if let Some(l) = v.last_mut() { if c == '\n' { l.1 = c } } } } else { cur.push(c) } } if !cur.trim().is_empty() { v.push((cur.trim().to_string(), '。')) } v
}
re!(WHOSAYS, r"^(?:他们?|她们?)都?((?:说|讲|用)[^，。]{2,8})$"); re!(JUST, r"^(?:就要|就|只需要|只需|只要|只)(.{2,12})$"); re!(TURNED, r"^(竖|横)着的?$");
re!(EXPLICIT, r"改成|换成|改为|换为|调成|调到|调整为|调整到|改到|设成|设为|改用|换用|缩短到|延长到|^(?:视频时长|总时长|时长|片长|长度|画幅|比例|尺寸|配音语言|语言|视觉风格|画风|风格|视频类型|类型|片种|总共|一共|全长|总长)");
re!(WISHY, r"(?:一点点?|一些|点儿?|些)[吧啊哦]?$|^(?:整体|全片|整个片子|片子|视频|色调|色彩|节奏|语速|基调|风格|画风|剪辑|转场|调性|质感)(?:上|方面|整体)?(?:要|用|偏|别|不要|尽量|最好|希望|可以|走|参考|像|以|再|更|稍微|比较)|^(?:背景音乐|配乐|音乐|BGM|bgm|音效|配音|旁白|字幕)(?:要|用|配|选|别|不要|最好|希望|尽量)|^(?:不要|不用|不需要|别|去掉|不加|不配|不带)(?:旁白|画外音|配音|字幕|音乐|配乐|背景音乐|BGM|bgm|水印|logo|LOGO|特效|滤镜|转场|文字)|^(?:要|想要?|希望|最好|再|请|也|还要?|需要|帮我|给我)*(?:加上?|配上?|配|带上?|用|有|打上?|放上?|来)?(?:一?[个段首些点条行])?(?:中文|英文|英语|日文|日语|粤语|中英|双语|中英双语|中英文)?的?(?:字幕|配音|旁白|音乐|配乐|背景音乐|BGM|bgm|音效|画外音|解说)(?:就行|就好|吧|即可)*$");
/// 聊天里这句话带着的设置和要求是不是都明明白白。设置：写了“改成”“时长”的算；整句只有设置、又没在回答问题的算；正回答着问题时，只有单单一个时长或画幅才算（“英语”“做动画”“开箱”是回答）。
/// 要求：“温馨一点”、加字幕配乐、不要旁白、整体怎样的算；整句只有要求、又没在回答问题的照旧算。故事里夹着的“三分钟”“情绪很低落”，回答里的“想要有一个家”“不能说话”都不算：整句照内容记
pub fn strict(text: &str, asked: bool) -> bool {
    let (t, _) = veil(text.trim().trim_end_matches(['。', '！', '!', ' '])); let l = clauses(&spaced(&t)); let led = EXPLICIT.is_match(t.trim()); // “时长：30秒”“画幅：竖屏”这样带着标签的
    // 0 内容　1 设置　2 要求　3 只有“时长”“帮我”这些虚词
    let kind = |p: &str| -> u8 { if let Some(e) = eat(p) { return if !e.ks.is_empty() { 1 } else if !e.mood.is_empty() { 2 } else { 3 } } if ask(p).is_some() { 2 } else { 0 } };
    let pure = |p: &str| { let p = p.trim(); matches!(token(p, 0, &lengths(p)), Some((n, K::Len(ms))) if n == p.len() && ms > 0) || matches!(token(p, 0, &[]), Some((n, K::Aspect(_))) if n == p.len()) };
    // 用数字写的秒数、“竖屏”“16:9”“一镜到底”：放在一句话的开头或末尾，也是明明白白的设置（“小满跑回家，30秒”）
    let hard = |p: &str| eat(p).is_some_and(|e| match e.ks[..] { [K::Len(n)] => n > 0 && p.contains(|c: char| c.is_ascii_digit()), [K::Aspect(_)] => has(p, &["屏", "版", "向", "拍", "方形", ":", "：", "比"]), [K::OneTake] => true, _ => false });
    let k: Vec<u8> = l.iter().map(|(p, _)| kind(p)).collect(); let bare = !k.contains(&0); let n = l.len();
    l.iter().zip(&k).enumerate().all(|(i, ((p, _), k))| match k { 1 => led || EXPLICIT.is_match(p) || bare && (!asked || pure(p)) || !asked && (i == 0 || i + 1 == n) && hard(p), 2 => WISHY.is_match(p) && !who::hit(p) || bare && !asked, _ => true })
}
/// 用数字写的秒数、“竖屏”“16:9”：不会是画面里的话
pub fn hard(p: &str) -> bool { eat(p).is_some_and(|e| match e.ks[..] { [K::Len(n)] => n > 0 && p.contains(|c: char| c.is_ascii_digit()), [K::Aspect(_)] => has(p, &["屏", "版", "向", "拍", "方形", ":", "：", "比"]), _ => false }) }
/// 这一小句明说是在改设置（“时长改成30秒”“换成竖屏”）
pub fn explicit(text: &str) -> bool { let (t, _) = veil(text); clauses(&spaced(&t)).iter().all(|(p, _)| EXPLICIT.is_match(p)) }
/// 这句话里的设置只是从“抖音”“朋友圈”这类平台名推出来的：单说是在定画幅；正回答着一个问题时（“想发一条朋友圈”），是那个问题的回答
pub fn soft(text: &str) -> bool { const P: &[&str] = &["抖音", "快手", "小红书", "视频号", "朋友圈", "TikTok", "tiktok", "Reels", "B站", "b站", "B 站", "b 站", "YouTube", "油管", "西瓜视频"]; P.iter().any(|w| text.contains(w)) && !read(&P.iter().fold(text.to_string(), |t, w| t.replace(w, "那里"))).set }
/// 整句话都是“只有十分钟”“她说英语”“竖着的”这一类：单说是在定设置；正回答着一个问题时，是那个问题的回答
pub fn late(text: &str) -> bool { let l = clauses(&spaced(text.trim().trim_end_matches(['。', '！', '!', ' ']))); !l.is_empty() && l.iter().all(|(p, _)| TURNED.is_match(p) || ask(p).is_none() && (WHOSAYS.captures(p).and_then(|c| eat(&c[1])).is_some_and(|e| matches!(e.ks[..], [K::Lang(..)])) || JUST.captures(p).and_then(|c| eat(&c[1])).is_some_and(|e| !e.ks.is_empty() && e.mood.is_empty()))) }
/// 没有标签的话：一小句一小句地看是要求还是故事
fn flow(v: &str, w: &mut Want, rest: &mut Vec<(String, char, bool)>) {
    re!(HELLO, r"^(?:你好|您好|嗨|哈喽|在吗|请问|麻烦了|谢谢|辛苦了|(?:故事|内容|剧情|情节|想法|要求|需求)(?:很|比较|特别|非常)?简单|(?i:hello|hi))$"); re!(EPISODE, r"^第\s*[一二三四五六七八九十百\d]+\s*集$"); re!(WHOAMI, r"^我们?(?:是|叫|在)[^，。]{1,16}$");
    enum C { Set(Vec<K>), Ask(String, Vec<K>, bool, String), /** 紧挨着“拍一个……”或别的设置才算设置的：“就三十秒”；后一项是 true 的只认紧挨着别的设置：“竖着的，她说四川话” */ Late(Vec<K>, bool), /** “不对”“哦不”：后面那个设置算数 */ Fix, Shell(Shell), Sell(String, &'static str), Tale }
    re!(CORR, r"^(?:不对|不是|哦不|不不|错了|说错了|口误)$");
    let l = clauses(&spaced(v)); let mut told = !rest.is_empty(); let mut shot = false; let c: Vec<C> = l.iter().enumerate().map(|(i, (p, _))| {
        let r = if CORR.is_match(p) && i > 0 && l.get(i + 1).is_some_and(|n| eat(&n.0).is_some_and(|e| !e.ks.is_empty())) { C::Fix } /* “60秒，不对，30秒” */ else if let Some(c) = TURNED.captures(p) { C::Late(vec![K::Aspect(if &c[1] == "竖" { "9:16" } else { "16:9" })], true) } else if HELLO.is_match(p) || !told && EPISODE.is_match(p) /* 开头单说一句“第一集”：不是故事 */ || !told && i < 2 && WHOAMI.is_match(p) && l.get(i + 1).is_some_and(|n| shell(&n.0, true).is_some_and(|s| !s.ks.is_empty() && PRE.is_match(&n.0))) { C::Set(vec![]) } else if let Some((t, sure)) = ask(p) { C::Ask(t, vec![], sure, String::new()) } else if let Some(e) = WHOSAYS.captures(p).and_then(|c| eat(&c[1])).filter(|e| matches!(e.ks[..], [K::Lang(..)])) { C::Late(e.ks, true) } else if let Some(e) = JUST.captures(p).and_then(|c| eat(&c[1])).filter(|e| !e.ks.is_empty() && e.mood.is_empty()) { C::Late(e.ks, false) } else if let Some(e) = eat(p) { if e.ks.is_empty() && e.mood.is_empty() { if (PRE.is_match(p) || VERB.is_match(p)) && !told { C::Set(vec![]) } else { C::Tale } } else if e.mood.is_empty() { C::Ask(String::new(), e.ks, true, e.name) } else { C::Ask(e.mood, e.ks, e.sure, e.name) } } else if let Some(s) = shell(p, !told && i <= 3 || shot && i <= 3).filter(|s| !s.body.trim().ends_with(['了', '过', '着'])) /* “她刷了 30 秒的视频”是故事里的事 */ { C::Shell(s) } else if let Some((x, k)) = sell(p) { C::Sell(x, k) } else { C::Tale };
        if matches!(r, C::Tale) { told = true } else if !matches!(r, C::Ask(_, _, false, _) | C::Late(..) | C::Fix) { shot = true } r }).collect();
    let last = c.iter().rposition(|x| matches!(x, C::Tale | C::Shell(_))).map_or(0, |i| i + 1); let mut lead = true; let mut n = rest.len(); let bare = last == 0 && rest.is_empty(); /* 整句话里没有故事：说的就是设置 */ let shells: Vec<bool> = c.iter().map(|x| matches!(x, C::Shell(_))).collect(); let mut prev = false; let mut fix = false; // 刚说了“不对”：下一个设置盖掉前面的
    let over = |w: &mut Want, k: &[K]| for x in k { match x { K::Len(n) if *n > 0 => w.ms = 0, K::Aspect(_) => w.aspect.clear(), K::Lang(..) => w.lang = None, _ => {} } }; // 上一小句是不是刚定了一项设置
    let many = !c.iter().any(|x| matches!(x, C::Fix)) && { let mut v: Vec<i64> = c.iter().zip(&l).filter_map(|(x, (p, _))| match x { C::Ask(_, k, _, _) => match k[..] { [K::Len(n)] if n > 0 && !EXPLICIT.is_match(p) => Some(n), _ => None }, _ => None }).collect(); v.sort(); v.dedup(); v.len() > 1 };
    // 光秃秃一句“5 秒”：挨着别的要求、整段话开头或末尾说的才是片长；夹在故事中间的、短得不像片长的，是故事里数的秒，照原话留着
    re!(ONLY, r"^[\d.零一二两三四五六七八九十百半]+\s*(?:秒钟?|分钟?|[sS])$"); let sets: Vec<bool> = c.iter().map(|x| match x { C::Ask(_, k, _, _) | C::Set(k) => !k.is_empty(), C::Shell(s) => !s.ks.is_empty(), _ => false }).collect();
    for (i, ((p, e), c)) in l.iter().zip(c).enumerate() {
        let was = std::mem::take(&mut prev);
        match c {
            C::Fix => { fix = true; prev = was }
            C::Set(k) => { prev = !k.is_empty(); if fix && !k.is_empty() { over(w, &k); fix = false } w.take(&k) }
            // “我想拍奶奶包饺子，就三十秒”“只要三十秒，拍一只猫打翻花瓶”是在定片长；“从家到学校，只要十分钟”是故事：只认紧挨着“拍……”那句或别的设置的
            C::Late(k, near) => if bare || i >= last && was || !near && (shells.get(i + 1) == Some(&true) || i >= last && i > 0 && shells[i - 1]) { if fix { over(w, &k); fix = false } w.take(&k); prev = true } else { rest.push((p.clone(), *e, false)); lead = false },
            C::Ask(t, k, sure, name) => {
                // 一句里数了好几个不一样的时长（“十秒，九秒，八秒”）是在数数，不是在定片长
                if many && matches!(k[..], [K::Len(_)]) && !fix && !EXPLICIT.is_match(p) { rest.push((p.clone(), *e, false)); lead = false; continue }
                if let [K::Len(n)] = k[..] && !bare && !fix && ONLY.is_match(p.trim()) && !(i > 0 && sets[i - 1] || sets.get(i + 1) == Some(&true) || i >= last && n >= 5000 || lead && n >= 10_000) { rest.push((p.clone(), *e, false)); lead = false; continue }
                // 没写明是要求的感觉词（“很安静”），夹在故事中间就是故事
                if !sure && (!(i >= last || lead) || starts(p, &["很", "非常", "特别", "太", "十分"])) { rest.push((p.clone(), *e, false)); continue } if fix && !k.is_empty() || has(p, &["改成", "换成", "改为", "调成", "改到", "调到"]) { over(w, &k); fix = false } prev = !k.is_empty(); w.take(&k); if !name.is_empty() { w.custom = name; if t == w.custom { continue } } if ADD.is_match(&t) && t.contains("字幕") { w.subs = t; continue } if !t.is_empty() { w.want(&t) }
            }
            C::Sell(x, k) => { if w.product.is_empty() { w.product = x } else { rest.push((p.clone(), *e, false)) } if w.kind.is_empty() { w.kind = k.into() } lead = false }
            C::Shell(s) => { w.take(&s.ks); for a in &s.asks { w.want(a) } if !s.name.is_empty() { w.custom = s.name.clone() } let b = s.body.trim(); if b.is_empty() { continue } lead = false; if w.kind.is_empty() && ends(b, &["打斗", "对打", "交手", "决斗", "比武"]) { w.kind = "action".into() }
                if let Some((x, k)) = sell(b) { w.product = x; if w.kind.is_empty() || w.kind == "film" { w.kind = k.into() } continue } let goods = ["commerce", "product"].contains(&w.kind.as_str()); if goods && s.ks.is_empty() { rest.push((p.clone(), *e, false)); continue } if goods && w.product.is_empty() && !who::folk(b) && size(b) <= 16 && !has(b, &["给", "在", "把", "被", "了", "着", "：", "？"]) { w.product = b.into(); continue }
                let topic = size(b) <= 8 && (s.about || GENRE.is_match(b)) && !b.contains(veiled); if genre(b) && l.len() > 1 && !s.about { w.want(&format!("{b}视频")); continue } rest.push((b.into(), if *e == '：' { '。' } else { *e }, topic)) }
            C::Tale => { let first = rest.len() == n; if w.kind.is_empty() && first && starts(p, &["教你", "教大家", "教新手", "手把手教", "教各位"]) { w.kind = "custom".into(); w.custom = "教程".into() } let t = if first { about(p) } else { p }; if first && starts(p, &["主题是", "主题就是", "主题为"]) { let x = p.split_once(['是', '为']).map_or("", |x| x.1).trim(); if !x.is_empty() { rest.push((x.into(), *e, true)); lead = false; continue } }
                // “主角是夜班司机，凌晨三点在便利店吃泡面”：前半句拍不成画面，合成一句
                re!(HERO, r"^(?:故事的?)?(?:主角|主人公|男主角?|女主角?)(?:就?是|为)(?:一?[个位名只条])?([^，。！？“”]{2,10})$"); if let Some(n) = rest.last().and_then(|r| HERO.captures(&r.0)).map(|c| c[1].to_string()) { let x = if let Some(r) = t.strip_prefix(['他', '她', '它']).filter(|r| !r.starts_with(['们', '的'])) { Some(format!("{n}{r}")) } else if who::people(t).is_empty() && !t.starts_with(&n) { Some(format!("{n}{t}")) } else { None }; if let Some(x) = x { rest.pop(); rest.push((x, *e, false)); lead = false; continue } }
                let goods = ["产品是", "商品是", "卖的是", "产品叫", "商品叫"].iter().find_map(|k| p.strip_prefix(k)); if let Some(x) = goods.filter(|_| w.product.is_empty()) { re!(ONE, r"^(?:一|这)?[只款台件双把瓶盒支部辆杯包套张份盏块副枚束箱罐袋个种]\s*"); w.product = ONE.replace(x.trim(), "").trim().into(); lead = false; continue } rest.push((t.to_string(), *e, false)); lead = false }
        }
        if rest.len() > n && matches!(rest.last(), Some(r) if r.2) { n = rest.len() } // 说完话题，后面第一句还可能是“讲……”
    }
}
/// 片名：写明了的用写明的；没有就取第一小句，在词的边界收住
pub fn title(w: &Want) -> String {
    if !w.title.is_empty() { return w.title.chars().take(20).collect() } if !w.product.is_empty() { return match w.product.rsplit('的').next().filter(|x| size(&w.product) > 12 && (2..=12).contains(&size(x))) { Some(x) => x.to_string(), None => w.product.chars().take(12).collect() } } if !w.theme.is_empty() && size(&w.theme) <= 12 && w.theme.chars().count() >= 2 { return w.theme.clone() } if !w.custom.is_empty() && !["教程", "招聘视频", "MV"].contains(&w.custom.as_str()) { return w.custom.chars().take(12).collect() }
    if w.kind == "action" { let t = w.rest.to_uppercase(); if t.contains("角色A") && t.contains("角色B") { return "角色A对战角色B".into() } }
    re!(HAIL, r"^(?:(?:哈喽|嗨)?大家好|家人们|姐妹们|兄弟们|朋友们|宝子们|各位(?:朋友|家长|同学|老板))[呀啊，,！!。 ]*"); let text = match listed(&w.rest) { Some((_, c, ..)) => c[0].text.clone(), None if w.rest.is_empty() || w.kind == "talk" && HAIL.is_match(&w.rest) => { // 口播稿：招呼、自我介绍不当片名，“今天告诉你”也去掉
            re!(OPEN, r"^(?:今天|这期|本期|这条视频|这个视频|这一期)?(?:我们?|咱们?)?就?[来想要]?(?:[跟给和向](?:大家|你们?|各位))?(?:聊聊|聊一聊|聊|讲讲|讲一讲|讲|说说|说一说|说|教|告诉|分享|介绍|推荐)(?:一下)?(?:大家|你们?|各位)?(?:一下)?(?:的就?是)?[：:，, ]*"); let s = HAIL.replace(if w.rest.is_empty() { &w.script } else { &w.rest }, "").into_owned(); let x = s.split(['。', '！', '？', '\n']).map(str::trim).find(|x| size(x) >= 3 && !starts(x, &["我是", "我叫", "这里是", "欢迎"])).unwrap_or(&s).to_string(); let y = OPEN.replace(&x, "").trim().to_string(); if size(&y) >= 4 { y } else { x } } None => w.rest.clone() }; let text = text.strip_prefix("旁白：“").unwrap_or(&text).to_string(); // 开头只交代了年份、出处的（“2088年，”“大话西游里，”），取后面那一小句
    re!(WHEN, r"^(?:就这样|于是|后来|然后|结果|\d{2,4}年|(?:\d+(?:\.\d+)?|[一二两三四五六七八九十几半多数]+)\s*(?:秒钟?|分钟|个?小时|天|年|个月|周)(?:后|以后|之后|过后)|第[二三四五六七八九十]天|[^在坐站走躺跑飞我你他她它人]{2,5}里)$"); let l: Vec<&str> = text.split(['，', '。', '；', '！', '？', '\n']).map(str::trim).filter(|x| size(x) >= 3).collect(); let t = match l[..] { [a, b, ..] if WHEN.is_match(a) && size(b) >= 4 => b, [a, ..] => a, _ => text.split(['，', '。']).next().unwrap_or("").trim() }; let mut t = t.to_string();
    for x in ["那天", "有一天", "从前", "一个关于", "关于", "讲述", "有一个", "有个", "我想拍"] { if let Some(r) = t.strip_prefix(x) { if size(r) >= 4 { t = r.into() } } }
    if size(&t) > 16 { let c: Vec<char> = t.chars().collect(); let cut = (4..=12).rev().find(|i| "的在，把给：“".contains(c[*i]) || "里上下前后时".contains(c[*i - 1]) && !"的在里上下前后时".contains(c[*i])).or_else(|| (6..=12).rev().find(|i| "追跑走看等找去来和跟到从被让是有要想把拿抱送接，".contains(c[*i]))).unwrap_or(12); t = c[..cut].iter().collect() }
    // 截在一句话中间的，只留说话的人，或者去掉引号
    if t.matches('“').count() != t.matches('”').count() { let head = t.split('“').next().unwrap_or("").to_string(); t = if size(head.trim_end_matches(['：', ':'])) >= 4 { head } else { t.replace(['“', '”'], "") } }
    // “小满在旧书店里说：”停在冒号上，收到“小满在旧书店里”；“他对她说”这种去掉就不通的，只去冒号
    let t = match t.trim().strip_suffix(['：', ':']) { Some(x) => { let y = x.trim_end_matches(['说', '问', '喊', '道', '念', '叫', '答', '笑', '着']); if size(y) >= 4 && !y.contains(['对', '跟', '向', '和', '冲', '朝']) { y } else { x } } None => t.trim() }.trim_end_matches(['，', '、', ',', '：', ':', '；', ' ']).to_string(); if t.is_empty() { "未命名影片".into() } else { t }
}
/// 一段话里最先点到的画风词：(在原文里的位置, 词, 画风编号)。粘贴长文时用
pub fn style_word(t: &str) -> Option<(usize, &'static str, &'static str)> { WORDS.iter().filter_map(|(l, k)| if let K::Style(id) = k { l.split(' ').filter_map(|w| t.find(&w.replace('_', "")).map(|p| (p, w, *id))).min_by_key(|x| (x.0, std::cmp::Reverse(x.1.len()))) } else { None }).min_by_key(|x| (x.0, std::cmp::Reverse(x.1.len()))) }
/// 一段话里点到的画幅：(位置, 画幅)
pub fn aspect_word(t: &str) -> Option<(Range<usize>, &'static str)> { for (re, a) in [(r"竖屏|竖版|9\s*[:：比]\s*16", "9:16"), (r"横屏|横版|16\s*[:：比]\s*9", "16:9"), (r"方形画面|正方形|方形|1\s*[:：比]\s*1", "1:1")] { if let Some(m) = Regex::new(re).unwrap().find(t) { return Some((m.range(), a)) } } None }
/// 表单里也常写“把外婆的菜谱拍成一支短片”：排成画面时只留要拍的那样东西
pub fn thing(t: &str) -> String { let (v, said) = veil(t.trim().trim_end_matches('。')); if v.contains(['，', '。', '\n']) || !TAKE.is_match(PRE.replace(&v, "").trim()) { return t.to_string() } match shell(&v, true) { Some(s) if !s.body.is_empty() => unveil(&s.body, &said), _ => t.to_string() } }
/// 这一小句说的全是要求，没有内容
pub fn asking(p: &str) -> bool { let (t, _) = veil(p); let t = t.trim(); ask(t).is_some() || eat(t).is_some_and(|e| !e.ks.is_empty() || !e.mood.is_empty()) }
/// 写明了是在提要求：“要温馨一点”是，单说一个“安静”不一定（也可能是在回答问题）
pub fn sure(t: &str) -> bool { let (t, _) = veil(t); clauses(&t).iter().any(|(p, _)| ask(p).is_some_and(|x| x.1) || eat(p).is_some_and(|e| e.sure && (!e.ks.is_empty() || !e.mood.is_empty()))) }
/// “人物：林晚（25岁，长发）、父亲”“阿青，18岁，短发”：名字、他是谁、长什么样
pub fn roster(t: &str) -> Vec<(String, String, String)> {
    let mut l: Vec<String> = vec![]; let (mut cur, mut deep) = (String::new(), 0); for c in t.chars() { match c { '（' | '(' => deep += 1, '）' | ')' => deep -= 1, _ => {} } if deep == 0 && "、；;\n/".contains(c) { l.push(std::mem::take(&mut cur)) } else { cur.push(c) } } l.push(cur);
    let mut v: Vec<(String, String, String)> = vec![]; for e in l { let e = e.trim().trim_matches(['。', '，', '-', '·', ' ']); if e.is_empty() { continue } let i = e.find(['（', '(', '：', ':', '，', ',']).unwrap_or(e.len()); let (n, more) = (e[..i].trim(), e[i..].trim_matches(['（', '(', '）', ')', '：', ':', '，', ',', ' '])); let new = |n: &str| match who::people(n).into_iter().next() { Some(o) if n.ends_with(o.name.as_str()) || !o.tie.is_empty() => Some((o.name, o.tie)), _ if size(n) <= 6 && !n.is_empty() && !n.contains(|c: char| c.is_ascii_digit()) => Some((n.to_string(), String::new())), _ => None };
        let Some((name, tie)) = new(n) else { continue }; let mut feat = vec![]; let mut also = vec![]; let mut tie = tie; for x in more.split(['，', ',']).map(str::trim).filter(|x| !x.is_empty()) { if size(x) <= 6 && who::folk(x) && e[i..].starts_with(['，', ',']) { also.push(new(x)) } else if tie.is_empty() && size(x) <= 4 && who::folk(x) { tie = x.into() } else { feat.push(x) } } v.push((name, tie, feat.join("，"))); for (n, t) in also.into_iter().flatten() { v.push((n, t, String::new())) } }
    v.truncate(8); v
}

#[cfg(test)]
mod tests {
    use super::*;
    /// 第一句话怎么听：片种、设置、人物归哪儿，剩下多少是故事
    #[test]
    fn samples_heard() {
        crate::app::tests::samples("heard.txt", |l| { let w = read(l); let mut o = vec![];
            for (k, v) in [("片种", &w.kind), ("叫", &w.custom), ("画幅", &w.aspect), ("呈现", &w.medium), ("画风", &w.style), ("商品", &w.product), ("片名", &w.title), ("主题", &w.theme), ("要求", &w.asks.join("；")), ("字幕", &w.subs), ("稿子", &w.script), ("结局", &w.ending), ("人物", &w.cast)] { if !v.is_empty() { o.push(format!("{k}={v}")) } }
            if w.ms > 0 { o.push(format!("{} 秒", w.ms / 1000)) } if w.unclear { o.push("时长没听准".into()) } if let Some((a, b)) = &w.lang { o.push(format!("语言={a} {b}").trim_end().into()) } if w.one_take { o.push("一镜到底".into()) } for (k, v) in &w.own { o.push(format!("{k}={v}")) } if w.cuts > 0 { o.push(format!("{} 镜", w.cuts)) }
            format!("  {}\n  故事：{}\n  叫做：{}", o.join("　"), w.rest, title(&w)).replace("\n  \n", "\n") })
    }
    #[test]
    fn what_the_film_is_called() {
        for (t, want) in [("镜头1：5秒后，老周推开店门。镜头2：女孩抱着相机跑进来。镜头3：两人隔着柜台对视。", "老周推开店门"), ("第二天，女孩来取相机，老周把修好的相机递给她", "女孩来取相机"), ("三年后，她回到了那座小城", "她回到了那座小城"), ("小满在旧书店里说：“还记得我吗？那年夏天，我在这里躲雨。”", "小满在旧书店里"), ("小满在旧书店里大声问店主：“还记得我吗？”", "小满在旧书店里大声问店主"), ("他对她说：“走吧。”", "他对她说"), ("老人笑着说：“好。”", "老人笑着说"), ("一个女孩在便利店门口躲雨，等到了一把伞", "一个女孩在便利店门口躲雨"), ("一支讲外婆的短片，30秒", "外婆"), ("陈阿婆在巷口卖了三十年豆花，每天凌晨三点起来", "陈阿婆在巷口卖了三十年豆花"), ("科幻短片，2088年，人类第一次收到外星信号", "人类第一次收到外星信号"), ("20秒的打斗分镜，带时间轴。角色A持双刀，角色B赤手空拳。", "角色A对战角色B")] { assert_eq!(title(&read(t)), want, "{t}") }
    }
    /// “2 秒”前面按排版留了空格：是一句话里的，一个字不动，也不当成片长；用空格代替逗号的设置照样听得出来
    #[test]
    fn a_space_before_a_number_is_not_a_comma() {
        for t in ["第 8 秒黑衣人从屋顶跳下，持续 2 秒。两人交手。", "身后的雷声响了 2 秒。他停下来，喘了 3 秒气。", "他盯着门看了整整 10 秒，没有动。", "灯灭了大约 5 秒。屋里一点声音也没有。", "红灯还有 8 秒，她已经冲了出去。", "倒计时 10 秒，全场安静下来。", "比赛只剩 6 秒，他投出最后一球。", "他看了一眼表，还差 30 秒，火车就要进站。", "他站了 1 分 20 秒，没有人说话。", "枪声过去 7 秒，她才睁开眼。", "他在雨里站了 20 秒。", "他推开门，屋里的灯闪 3 秒，灭了。", "他数到 3 秒 门开了，外面站着一个人。", "老周在厨房煮面。5 秒 后水开了，他把面下进去。", "他盯着电梯。5 秒，门开了。", "3 秒，小林冲出门。船已经开走了。", "两个人坐下吃面，一共吃了 40 秒。", "她刷了 30 秒的视频，把手机扣在桌上。", "视频放到 12 秒，画面卡住了。"] { let w = read(t); assert_eq!((w.rest.trim_end_matches('。'), w.ms), (t.trim_end_matches('。'), 0), "{t}") }
        for (t, ms, rest) in [("少年在崖边练剑 45 秒", 45_000, "少年在崖边练剑"), ("3D 国漫风格 45 秒 少年在崖边练剑", 45_000, "少年在崖边练剑"), ("拍一个 30 秒 竖屏 林晚在咖啡店等人", 30_000, "林晚在咖啡店等人"), ("60 秒 林晚在咖啡店等人", 60_000, "林晚在咖啡店等人"), ("30 秒，林晚在咖啡店等人", 30_000, "林晚在咖啡店等人"), ("林晚在咖啡店等人，15 秒", 15_000, "林晚在咖啡店等人"), ("林晚在咖啡店等人。竖屏，5 秒", 5000, "林晚在咖啡店等人"), ("全片共 30 秒，竖屏。林晚在咖啡店等人", 30_000, "林晚在咖啡店等人"), ("林晚推开旧书店的门，抬头看见他，愣住了 30 秒 竖屏", 30_000, "林晚推开旧书店的门，抬头看见他，愣住了")] { let w = read(t); assert_eq!((w.rest.as_str(), w.ms), (rest, ms), "{t}") }
    }
    #[test]
    fn how_long_is_it() {
        for (t, want) in [("十分感人的短片", None), ("三分糖奶茶的广告", None), ("4S店的宣传片", None), ("iPhone 5s 的开箱视频", None), ("90s复古风的短片", None), ("一分三十秒的短片", Some(90)), ("一百二十秒的短片", Some(120)), ("30秒以内", Some(30)), ("30秒内的短视频", Some(30)), ("不超过30秒的短视频", Some(30)), ("十几秒", Some(15)), ("1min", Some(60)), ("45到60秒", Some(45)), ("一百秒", Some(100)), ("两三分钟", Some(120)), ("1分钟以内的短片", Some(60)), ("一分半钟微电影", Some(90)), ("30s 港风", Some(30)), ("第12秒角色B追上屋檐", None), ("30秒后他走了", None), ("3秒内抓住眼球", None),
            ("前3秒抓人", None), ("1.5分钟", Some(90)), ("2分30", Some(150)), ("时长：2分", Some(120)), ("2分的短片", Some(120)), ("半分钟", Some(30)), ("十五六秒", Some(15)), ("几分钟", Some(0)), ("两小时的电影", Some(0)), ("vlog 30s", Some(30)), ("3 分钟", Some(180)), ("两分半", Some(150)), ("一分钟", Some(60)), ("满分10分", None)] { assert_eq!(lengths(t).first().map(|l| l.ms / 1000), want, "{t}") }
    }
}
