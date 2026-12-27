//! 长文解析（PPT 26–33、63 页）：把整段话拆成可逐条核对的记录，每条都指回原句。
//! 规则负责能确定的部分；会改变画面的歧义一律变成问题，由用户回答后才写入。
use crate::doc::*;
use crate::{hear, lexicon, story, who};
use regex::Regex;
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};
use std::sync::LazyLock;

macro_rules! re { ($v:vis $n:ident, $s:expr) => { $v static $n: LazyLock<Regex> = LazyLock::new(|| Regex::new($s).unwrap()); } }
re!(pub QUOTED, r#"[“"「『]([^”"」』]{1,300})[”"」』]"#);
re!(SECS, r"(第\s*)?(\d+(?:\.\d+)?|[零一二两三四五六七八九十百]{1,4})\s*(?:秒钟|秒|[sS])(\s*(?:之?后|时|处|开始|起))?");
re!(FIGHT, r"^\s*的?[^，。；\n]{0,8}(?:打斗|对打|打戏|武打|武戏|动作戏|对决|大战|激战)[^，。；\n]{0,4}(?:[，。；\n]|$)");
re!(MINS, r"(\d+|[一两二三四五六七八九十])\s*分(?:钟)?(?:(\d+)\s*秒)?");
re!(TOTAL_AFTER, r"^\s*(?:的|左右|钟)?[^，。；\n]{0,12}(?:提示词|视频|短片|成片|影片|分镜|镜头稿|片子|微电影|短剧)");
// “一共 40 秒”是片长，“一共吃了 40 秒”不是
re!(TOTAL_BEFORE, r"(?:总时长|总长|片长|全片|时长)[^，。；\n]{0,4}$|(?:总计|一共|共计)(?:是|为|要|拍|有|约|大约|大概|控制在|[：:\s])*$");
re!(ROLE, r"角色\s*([A-Za-z])");
re!(WEAPON, r"角色\s*([A-Za-z])\s*(?:的武器是|手里拿着|手持|拿着|握着|使用|用|持|拿|使)(?:一[把杆柄根支])?([^，。、；\s]{0,4}?(?:剑|刀|枪|棍|斧|锤|弓|鞭|戟|匕首|扇))");
re!(POS, r"角色\s*([A-Za-z])[^，。；\n]{0,6}?(?:在|位于|处于|出现在)[^，。；\n]{0,8}?((?:左|右)?(?:上|下)?(?:方|角|侧|边)?(?:前景|背景|空中)?)(?:[，。；、\s]|$|的)");
re!(POSWORD, r"(左上|右上|左下|右下|左侧|右侧|左边|右边|中央|中间)");
re!(SCALE, r"占据?[^，。；\n]{0,8}?(一半以上|一半|三分之[一二]|\d+\s*/\s*\d+)[^，。；\n]{0,4}");
re!(BLADE, r"(刀|剑|枪|斧|棍)(芒|光|气|锋|影)");
re!(SAY, r"(?:喊|说|道|叫|问|答|吼|念)[^，。；“”\n]{0,4}$");
re!(FX, r"((?:\d+|一|两|三|四|五|六|七|八|九|十|十余|数十|无数|分批次)?(?:条|只|把|个|道|颗|团|尊|柄)?[^，。；、\s的了]{0,6}?(?:巨龙|火手|法相|能量球|电球|飞剑|金掌|能量波|气波|剑气|刀芒|雷电|火焰|光束))");
re!(FX_LEAD, r"^.{0,2}色\s*[A-Za-z甲乙丙丁]");
re!(NOUN, r"(巨龙|火手|法相|能量球|电球|飞剑|金掌|能量波|气波|剑气|刀芒|雷电|火焰|光束)$");
re!(ACT, r"(攻击|出招|飞向|飞去|砸|踢|打|击|斩|劈|刺|挥|格挡|挡|躲|闪|避|翻滚|冲|追|俯冲|爆发|反击|变身|结印|掐诀|召|放出|释放|蓄力|凝|碎|坠|落地|受伤|对攻|换招|举|托|指向|炸|撞)");
// 名词里带着动作字的：女刺客、打手、闪电
re!(NOT_ACT, r"(刺客|打手|打扮|打火机|冲锋衣|冲锋枪|闪光|闪亮|闪闪|闪电|避免|举止|追求|挡风|攻击性|落地窗|落地灯|碎花|碎发|投影)");
// 不常见、但也是动作的
re!(MORE, r"(拔|扑|抓|跃|跳|扔|锁|跪|绕|摔|扫|按倒|掐|缠|拽|推|踹|勒|倒下|倒地|起身|转身|后退|逼近|蹬|钻|爬|甩|掷|射|开枪|瞄准|拦|夺|咬|压|顶|震|拉|跌|滚|砍|捅|割|划过|旋转|腾空|出拳|出掌|出腿|出刀|握拳|挣脱|反手|对视|怒吼|大喝|吼|站起|扶|踩|踏|走|跑|挪|逃|藏|冷笑|回头|点头|摇头)");
re!(LOOKS, r"^[，、\s]*角色\s*[A-Za-z]\s*(是|：|:|，|身?穿|身着|戴|披|留着?|长得|长相|身高|身材|一身|一头|赤手空拳|徒手|空手|年约|\d+\s*岁|有一|有着|脸上|头发|高大|瘦)");
re!(HOLD, r"(?:手持|手里拿着|手握|拿着|握着|背着|佩着?|持|使|用)(?:一?[把杆柄根支对])?([^，。、；\s]{0,4}?(?:剑|刀|枪|斧|锤|弓|鞭|戟|棍|匕首|扇))");
re!(GRAB, r"(震|逼|压|抓|缠|拉|推|摔|扔|甩|拽|绊|顶|锁|咬|抱)");
re!(BOTH, r"(打斗|对打|交手|对攻|激战|混战|缠斗|厮杀|对决|大战)");
re!(ASK, r"(^\s*(?:帮我|帮忙|请你?|麻烦|给我|我要|我想)|提示词|分镜脚本|镜头稿)");
re!(MISS, r"(闪避开|躲开|闪开|避开|躲过|闪过|躲避|闪避|落空|翻滚)");
re!(BLOCK, r"(格挡|挡下|挡住|挡开|拍开|架住)");
re!(HIT, r"(击中|打中|命中|踢中|砸落|砸下|击飞|震飞|受伤|痛苦|击碎|碎裂|坠地|击高|打高)");
/// 地方：前面有“在、去、走进”引出，或者跟在另一处后面（“巷口的面馆”）才算
const SITE: &str = "便利店|书店|花店|杂货店|小卖部|小店|老店|店铺|面包店|蛋糕店|奶茶店|理发店|服装店|裁缝店|五金店|修理店|药店|商店|饭店|早餐店|火锅店|茶馆|酒馆|酒吧|酒楼|咖啡馆|咖啡店|咖啡厅|餐厅|餐馆|饭馆|食堂|夜市|图书馆|博物馆|美术馆|展厅|旅馆|民宿|客栈|酒店|超市|商场|菜市场|市场|集市|剧院|剧场|戏院|戏台|电影院|舞台|后台|片场|录音棚|地铁站|火车站|加油站|站台|候车室|候机厅|停车场|车库|灯塔|路灯下|地铁|火车|列车|公交车|出租车|飞机|机舱|船舱|甲板|公寓|宿舍|出租屋|老房子|老屋|木屋|小屋|阁楼|地下室|客厅|卧室|浴室|书房|阳台|屋顶|楼顶|走廊|楼道|电梯|工地|工厂|车间|仓库|汽修厂|厂里|厂房|厂|操场|球场|体育馆|健身房|拳馆|武馆|游泳馆|泳池|赛场|寺庙|庙里|道观|教堂|墓园|墓地|病房|手术室|诊所|养老院|幼儿园|实验室|画室|琴房|工作室|作坊|法庭|监狱|派出所|邮局|银行|竹林|森林|树林|草原|草地|草坪|沙漠|戈壁|雪山|雪地|雪原|山顶|山谷|山洞|山路|悬崖|云海|湖边|河边|江边|溪边|岸边|沙滩|海滩|海底|水下|岛上|桥上|天桥|广场|街头|街角|街上|路口|路边|隧道|城墙|城楼|宫殿|皇宫|大殿|古镇|小镇|太空|月球|火星|飞船|空间站|船上|车上|车里|家里|家门口|院子|庭院|花园|田里|田野|稻田|麦田|菜地|果园|茶园|牧场|农场|废墟|战场";
static AT: LazyLock<Regex> = LazyLock::new(|| Regex::new(&format!(r"(?:在|去|到|进|来到|回到|回|走进|离开|穿过|推开|走出|跑出|冲出|逃出|路过|经过)(?:了)?(?:[这那]?一?[家个间座所栋片条处])?([\p{{Han}}--[了过着有个的是就又还没不把被给和跟说这那哪]]{{0,5}}?(?:{SITE}))")).unwrap());
static NEXT_TO: LazyLock<Regex> = LazyLock::new(|| Regex::new(&format!(r"^(?:(?:里|边|上|口|旁边?|深处|尽头|拐角|那边)?的(?:[这那]?一?[家个间座所栋片条处])?[\p{{Han}}--[了过着有个的是就又还没不把被给和跟说这那哪]]{{0,3}}?)?(?:{SITE}|面馆|厨房|教室|学校|医院|公园|天台|办公室|码头|车站)")).unwrap());
/// 不用“在、去”引出也认得的地方：写法、记下来叫什么
const PLACES: &[(&str, &str)] = &[("码头", "码头"), ("渡口", "渡口"), ("火车站", "火车站"), ("车站", "车站"), ("机场", "机场"), ("医院", "医院"), ("学校", "学校"), ("教室", "教室"), ("面馆", "面馆"), ("店里", "店里"), ("厨房", "厨房"), ("老家", "老家"), ("村口", "村口"), ("村", "村里"), ("巷口", "巷口"), ("巷", "巷子"), ("海边", "海边"), ("山上", "山上"), ("办公室", "办公室"), ("公园", "公园"), ("天台", "天台")];
pub(crate) const SKY: &[(&str, &str)] = &[("暴雨", "暴雨"), ("雨特别大", "大雨"), ("大雨", "大雨"), ("小雨", "小雨"), ("细雨", "小雨"), ("下雨", "下雨"), ("冒雨", "下雨"), ("雨越下越大", "大雨"), ("下着雨", "下雨"), ("下起了雨", "下雨"), ("下起雨", "下雨"), ("淋雨", "下雨"), ("雨夜", "下雨"), ("雨天", "下雨"), ("雨里", "下雨"), ("雨中", "下雨"), ("下雪", "下雪"), ("大雪", "下雪"), ("小雪", "下雪"), ("风雪", "下雪"), ("雪地", "下雪"), ("雪夜", "下雪"), ("雪花", "下雪"), ("飘雪", "下雪"), ("积雪", "下雪"), ("雪里", "下雪"), ("雪中", "下雪"), ("雪停", "下雪"), ("大雾", "有雾"), ("浓雾", "有雾"), ("薄雾", "有雾"), ("晨雾", "有雾"), ("起雾", "有雾"), ("雾气", "有雾"), ("雾里", "有雾"), ("雾中", "有雾"), ("晴天", "晴天"), ("放晴", "晴天"), ("天晴", "晴天"), ("晴朗", "晴天"), ("晴空", "晴天"), ("刮风", "刮风"), ("下着雪", "下雪"), ("下了雪", "下雪"), ("下起雪", "下雪"), ("下起了雪", "下雪"), ("飘着雪", "下雪"), ("下了雨", "下雨"), ("有雾", "有雾"), ("起了雾", "有雾"), ("刮着风", "刮风"), ("刮起", "刮风"), ("狂风", "刮风"), ("大风", "刮风"), ("起风了", "刮风"), ("起了风", "刮风"), ("阴天", "阴天"), ("天阴", "阴天"), ("多云", "阴天"), ("大太阳", "晴天"), ("太阳底下", "晴天"), ("烈日", "晴天"), ("艳阳", "晴天"), ("台风", "刮风")];
pub(crate) const HOUR: &[(&str, &str)] = &[("清晨", "清晨"), ("凌晨", "凌晨"), ("早上", "早上"), ("中午", "中午"), ("下午", "下午"), ("傍晚", "傍晚"), ("黄昏", "黄昏"), ("晚上", "晚上"), ("今晚", "晚上"), ("深夜", "深夜"), ("半夜", "深夜"), ("雨夜", "晚上"), ("夜里", "晚上"), ("夜晚", "晚上"), ("午夜", "深夜"), ("黎明", "黎明"), ("拂晓", "黎明"), ("日出", "清晨"), ("早晨", "早上"), ("清早", "早上"), ("正午", "中午"), ("午后", "下午"), ("夕阳", "黄昏"), ("日落", "黄昏"), ("天刚亮", "黎明"), ("天蒙蒙亮", "黎明"), ("月光", "晚上"), ("月色", "晚上")];
const ENDS: &[(&str, &str)] = &[("还在等我", "重逢"), ("还在等他", "重逢"), ("还在等她", "重逢"), ("重逢", "重逢"), ("见上一面", "见面"), ("没能道别", "没能道别"), ("错过了彼此", "错过"), ("错过了对方", "错过"), ("和好", "和好"), ("松一口气", "松了一口气")];
re!(TURNS, r"(?:雨|雪|风|雾)[^，。！？；\n]{0,4}(?:停|歇|散|小了|住了)|放晴|转晴|变天|第[二三四五六七八九十两]+天|次日|隔天|翌日|从早到晚|一?整[天夜晚]|[一二两三四五六七八九十几多\d]+(?:天|年|个月|周)(?:以|之)?后");
re!(HANDS, r"(结印|掐诀|双手托|双手推|合掌)");
// 引号前面那半句的主语：“老周说：”“林小满对他喊：”。只取紧挨着“说/喊”的一个短名字
re!(SAYER, r"(?:^|[，。；！？\n”])\s*([\p{Han}--[对向跟和朝冲给把被让的地得着了过在是有没不就又还才便只也都很]]{1,4}?)(?:(?:对着?|向|跟|朝着?|冲着?)[\p{Han}]{1,4}?)?(?:低声|小声|大声|轻声|高声|笑着|哭着|喘着|冷冷地?|淡淡地?|轻轻地?|慢慢地?|忽然|突然|终于|开口|回头)?(?:喊|说|道|叫|问|答|吼|念)[^，。；“”\n]{0,4}$");
const NOT_WHO: &[&str] = &["他", "她", "它", "我", "你", "您", "他们", "她们", "它们", "我们", "你们", "大家", "有人", "对方", "两人", "众人", "谁", "那人", "这人", "自己", "旁白"];
// 有人开口：“说、喊、问”后面最多再带“了一句”“她”，有冒号的放宽一点；“小说、知道、问题”里的不算
re!(SPEAK, r"(?:说|喊|道|问|答|吼|念|骂|嚷|大叫|尖叫|惊叫|告诉|开口|提醒|嘀咕|嘟囔|低语|自语)([\p{Han}]{0,6})$");
re!(SPOKE, r"^\s*([\p{Han}]{1,8}?)(?:说|喊|问|答|道|吼|嚷|骂)(?:道|着|了|完)?(?:[，。！？；\n]|$)");
const NOT_SPEAK: &[&str] = &["小说", "传说", "据说", "听说", "知道", "味道", "街道", "车道", "频道", "管道", "跑道", "轨道", "隧道", "通道", "渠道", "道路", "道具", "道理", "问题", "疑问", "学问", "访问", "顾问", "答案", "想念", "念头", "纪念", "怀念", "概念"];
fn plain(t: &str) -> String { NOT_SPEAK.iter().fold(t.to_string(), |t, w| t.replace(w, "\u{1}\u{1}")) }
// 冒号后面引着的是写下来的字：招牌、标题、广告语……
re!(WRITTEN, r"(?:写着|写了|写道|写的是|刻着|刻了|印着|贴着|题着|画着|标着|标题|题目|片名|书名|歌名|剧名|店名|名字|名叫|叫做|招牌|横幅|字幕|标语|口号|广告语|宣传语|歌词|诗|诗句|对联|牌子|屏幕|屏幕上|报纸|内容|主题|要求|备注|密码|号码|日期|时间|地点|画面|镜头|文案|标签|关键词|如下|例如|比如|包括|分别是|意思是|定格在|出现)[^，。]{0,3}$");
re!(LETTER, r"(?:信|日记|留言|遗书|家书|情书|明信片|纸条|便签|短信|微信|消息|邮件)(?:里|上|中)?(?:写着|写道|写了|说|是)?$"); re!(INNER, r"(?:心想|心里想|心里说|心说|暗想|暗自|默念|想着|在想|内心)[^，。]{0,4}$");
/// 写在信里、想在心里的话：念得出来，但人的嘴不动
pub fn unspoken(half: &str) -> bool { LETTER.is_match(half) || half.ends_with("写信") || INNER.is_match(half) }
/// text 里 r 这一段引号，是不是有人说的话。是的话给出写着谁在说的那半句：“林晚冷笑着说：‘…’”“老板娘把锅一摔：‘…’”“‘…’林晚问”
pub fn speech(text: &str, r: std::ops::Range<usize>) -> Option<String> { speech_at(text, r).map(|x| x.0) }
/// 同上，再说明那半句是不是写在引号后面。一来一往的对话里只有引号、没写谁说的，那半句是空的
pub fn speech_at(text: &str, r: std::ops::Range<usize>) -> Option<(String, bool)> {
    let before = text[..r.start].trim_end(); let colon = before.ends_with(['：', ':']); let words = text[r.clone()].chars().count();
    let raw = before.trim_end_matches(['：', ':', '，', ',']).trim_end().rsplit(['，', ',', '。', '；', ';', '！', '？', '!', '?', '\n', '”', '“', '」', '「']).next().unwrap_or("").trim(); let half = plain(raw);
    if unspoken(raw) && (colon || INNER.is_match(raw)) { return (words > 12 || INNER.is_match(raw)).then_some((half, false)) }
    if SPEAK.captures(&half).is_some_and(|c| colon || c[1].chars().all(|x| "了着过出起道到他她它我你您们一几两句声大家自己".contains(x))) { return Some((half, false)) }
    if colon { return (!raw.is_empty() && !WRITTEN.is_match(raw) && !raw.ends_with(['的', '是', '有'])).then_some((half, false)) } if let Some(c) = SPOKE.captures(&plain(&text[r.end..(r.end + 96..=text.len()).find(|i| text.is_char_boundary(*i)).unwrap_or(text.len())])) { return Some((c[1].to_string(), true)) } // 引号后面紧跟着的“老周说”：只看后面三十来个字，不把剩下的整篇过一遍
    // “您要的书找到了。”老人愣了一下，“我找了它四十年。”“那送给您。”：引号里是整句话，前面是动作或者刚说完的上一句
    let whole = text[r.clone()].trim_end_matches(['”', '"', '」', '』']).ends_with(['。', '！', '？', '!', '?', '…']) && text[r.end..].chars().next().is_none_or(|c| !"的、，这那是".contains(c)); let after = before.is_empty() || before.ends_with(['。', '！', '？', '!', '?', '…', '\n', '”', '」']) || text[..r.start].trim_end_matches([' ', '　']).ends_with('\n');
    let asks = text[r.clone()].trim_end_matches(['”', '"', '」', '』']).ends_with(['？', '?']); if whole && after && (before.ends_with(['”', '」']) || words > 5 || asks) { return Some((String::new(), false)) }
    // “便利店里，“欢迎光临。””：前面只说了在哪里，有人开口，是谁得问
    if whole && before.ends_with(['，', ',']) && !raw.is_empty() && !WRITTEN.is_match(raw) { if who::hit(raw) { return Some((half, false)) } if raw.ends_with(['里', '外', '内', '口', '旁', '边', '前', '后', '上', '下', '中', '处', '间']) { return Some((String::new(), false)) } } None
}
/// 引号后面跟着“她问”“林晚冷笑着说”
pub fn answered(rest: &str) -> bool { SPOKE.is_match(&plain(rest)) }
pub fn sayer(before: &str) -> Option<String> { SAYER.captures(before).map(|c| c[1].to_string()).filter(|n| !NOT_WHO.contains(&n.as_str())) }

/// 引号内替换成等长占位，避免把台词当操作命令
pub fn mask(t: &str) -> String {
    let mut s = t.to_string();
    for m in QUOTED.captures_iter(t) { 
        // 占位符与原文字节数保持一致，便于沿用偏移
        let g = m.get(1).unwrap();
        s.replace_range(g.range(), &"\u{1}".repeat(g.len()));
    }
    s
}
struct Ctx<'a> { text: &'a str, raw: String, out: Vec<ParseItem> }
impl Ctx<'_> {
    fn at(&self, b: usize) -> usize { self.text[..b].chars().count() }
    fn push(&mut self, r: std::ops::Range<usize>, group: &str, key: &str, label: &str, value: impl Into<String>) -> &mut ParseItem {
        let (s, e) = (self.at(r.start), self.at(r.end));
        let id = format!("{}-{}", self.raw, self.out.len() + 1);
        self.out.push(ParseItem { id, raw_id: self.raw.clone(), group: group.into(), key: key.into(), label: label.into(), value: value.into(), quote: self.text[r].trim().to_string(), start: s, end: e, status: "suggested".into(), ..Default::default() });
        self.out.last_mut().unwrap()
    }
}
fn clauses(t: &str) -> Vec<std::ops::Range<usize>> {
    let mut v = vec![]; let mut s = 0;
    for (i, c) in t.char_indices() {
        if "。；！!\n;".contains(c) { if i > s { v.push(s..i) } s = i + c.len_utf8() }
    }
    if s < t.len() { v.push(s..t.len()) }
    v
}
/// 句子里某位置之前最近提到的角色；没有就用上一句的主语
fn speaker(t: &str, upto: usize, last: &str) -> String { ROLE.captures_iter(&t[..upto]).last().map(|c| c[1].to_uppercase()).unwrap_or_else(|| last.to_string()) }

pub struct Parsed { pub items: Vec<ParseItem>, pub events: Vec<Event>, pub constraints: Vec<Constraint>, /** 听出来的片种：打斗分解是动作片 */ pub kind: String }

/// text 先用 hear::tidy 理过一遍引号
pub fn parse(text: &str, raw_id: &str) -> Parsed {
    let m = mask(text); let w = hear::read(text);
    let mut c = Ctx { text, raw: raw_id.into(), out: vec![] };
    let mut cons: Vec<Constraint> = vec![];
    let mut events: Vec<Event> = vec![];
    // 一小句从哪到哪；前面有没有“不要”
    let piece = |p: usize| (m[..p].rfind(['，', '。', '；', '\n']).map(|i| i + if m[i..].starts_with('\n') { 1 } else { 3 }).unwrap_or(0), m[p..].find(['，', '。', '；', '\n']).map(|i| p + i).unwrap_or(m.len()));
    let denied = |p: usize| ["不", "别", "非", "没"].iter().any(|x| m[piece(p).0..p].contains(x)); let opening = || 0..piece(0).1.max(1).min(m.len());

    // ---- 交付要求：读完整段话再定，最后一次出现的为准 ----
    let mut total: Option<(i64, std::ops::Range<usize>)> = None;
    let mut times: Vec<(bool, i64, std::ops::Range<usize>)> = vec![]; // (是时刻?, 毫秒, 位置)
    for s in SECS.captures_iter(&m) {
        let g = s.get(0).unwrap(); let Some(n) = hear::num(&s[2]) else { continue }; let ms = (n * 1000.0) as i64; let after = &m[g.end()..];
        if s.get(1).is_none() && !s[2].starts_with(|c: char| c.is_ascii_digit()) && m[..g.start()].ends_with(['下', '每', '那', '这', '前', '上', '最', '头']) { continue }
        let before = m.get(piece(g.start()).0..g.start()).unwrap_or("");
        if s.get(1).is_some() || s.get(3).is_some() { times.push((true, ms, g.range())); }
        // “15秒打斗，写实风格”说的是整片多长；“来回打斗2秒”是这一下打多久
        else if TOTAL_AFTER.is_match(after) && !before.trim_end().ends_with(['了', '过', '着']) /* “刷了 30 秒的视频”是故事里的事 */ || TOTAL_BEFORE.is_match(before) || FIGHT.find(after).is_some_and(|x| !x.as_str().contains('后')) && (before.trim().is_empty() || ASK.is_match(before) || hear::asking(before)) { total = Some((ms, g.range())); }
        else { times.push((false, ms, g.range())); }
    }
    if total.is_none() {
        if let Some(g) = MINS.captures(&m).filter(|g| TOTAL_AFTER.is_match(&m[g.get(0).unwrap().end()..]) || TOTAL_BEFORE.is_match(&m[..g.get(0).unwrap().start()])) {
            let n = g[1].parse::<i64>().unwrap_or_else(|_| "一二三四五六七八九十".chars().position(|x| g[1].starts_with(x)).map(|p| p as i64 + 1).unwrap_or(2));
            total = Some(((n * 60 + g.get(2).and_then(|x| x.as_str().parse::<i64>().ok()).unwrap_or(0)) * 1000, g.get(0).unwrap().range()));
        }
    }
    // 单独一句“竖屏，45秒”；写好时码的脚本，拍到最后一条为止
    if total.is_none() && w.ms > 0 { let r = hear::lengths(&m).into_iter().find(|l| l.ms == w.ms).map(|l| l.at); if let Some(r) = &r { times.retain(|t| t.2.start >= r.end || t.2.end <= r.start) } total = Some((w.ms, r.unwrap_or_else(opening))) }
    if let Some((ms, r)) = &total {
        let i = c.push(r.clone(), "交付", "duration", "成片时长", format!("{} 秒", ms / 1000)); i.ms = *ms;
        cons.push(Constraint { id: "K-end".into(), kind: "end".into(), label: "成片结束".into(), ms: *ms, locked: true, quote: text[r.clone()].into(), ..Default::default() });
    }
    for (w, name) in [("可灵", "可灵"), ("即梦", "即梦"), ("海螺", "海螺"), ("Seedance", "Seedance"), ("HappyWan", "HappyWan"), ("Vidu", "Vidu"), ("Sora", "Sora"), ("Veo", "Veo")] {
        if let Some(p) = m.rfind(w) { c.push(p..p + w.len(), "交付", "platform", "目标工具", name).suggest = "只表示稿件给谁用，不会提交视频任务".into(); }
    }
    if let Some(p) = m.rfind("提示词").or_else(|| m.rfind("分镜稿")).or_else(|| m.rfind("镜头稿")) { c.push(p..p + 9, "交付", "output", "交付内容", "只要文字镜头稿"); }
    if let Some(p) = m.find("时间轴") { c.push(p..p + 9, "交付", "timed", "稿件格式", "按时间轴列出镜头"); }

    // ---- 画面参考：“不要水墨风”不算；没有角色 A、B 的故事里写到的“水墨画”是道具，不是画风 ----
    let fight = ROLE.is_match(&m); let mut style: Option<(usize, String, String)> = None;
    if !w.style.is_empty() { style = Some((hear::style_word(&m).filter(|x| x.2 == w.style).map_or(0, |x| x.0), format!("{}/{}", w.medium, w.style), lexicon::name_of("styles", &w.style))) }
    else if fight {
        style = [("国漫", "2d", "xianxia", "国漫仙侠"), ("仙侠", "2d", "xianxia", "国漫仙侠"), ("二次元", "2d", "battle", "2D 高速战斗动画"), ("赛璐璐", "2d", "cel", "2D 赛璐璐"), ("水墨", "2d", "ink", "高饱和水墨"), ("写实", "live", "hollywood", "真人写实"), ("港风", "live", "hkneon", "港风霓虹"), ("3D", "3d", "guoman3d", "3D 国漫")].iter().find_map(|(w, medium, id, name)| m.find(w).filter(|p| !denied(*p)).map(|p| (p, format!("{medium}/{id}"), name.to_string())))
            // 上面那几个词没点到时，再按首页一句话认画风的那张表找一遍（赛博、治愈、胶片、好莱坞……）
            .or_else(|| hear::style_word(&m).filter(|x| !denied(x.0)).map(|(p, w, id)| { let it = lexicon::item("styles", id); (p, format!("{}/{id}", it["mediums"][0].as_str().unwrap_or("")), it["name"].as_str().unwrap_or(w).to_string()) }));
    }
    if let Some((p, id, name)) = style.filter(|x| !x.1.starts_with('/')) { let (a, z) = piece(p); let i = c.push(a..z, "画面", "style", "画面参考", name); i.suggest = id; i.question = "先按这个画法处理，可以吗？".into(); i.options = vec!["可以".into(), "我自己选画风".into()]; }
    else if !w.medium.is_empty() { c.push(opening(), "画面", "medium", "呈现方式", lexicon::name_of("mediums", &w.medium)).suggest = w.medium.clone() }
    // ---- 画幅：竖屏、横屏、方形，“发抖音” ----
    let a = if w.aspect.is_empty() && fight { hear::aspect_word(&m).filter(|x| !denied(x.0.start)) } else { hear::aspect_word(&m).filter(|x| x.1 == w.aspect) }.map(|(r, a)| (r, a.to_string())).or_else(|| (!w.aspect.is_empty()).then(|| (opening(), w.aspect.clone())));
    if let Some((r, a)) = a { let i = c.push(r, "交付", "aspect", "画幅", format!("{} {a}", match &a[..] { "9:16" => "竖屏", "1:1" => "方形", _ => "横屏" })); i.suggest = a; }

    // ---- 角色、武器、站位 ----
    let mut roles: BTreeMap<String, std::ops::Range<usize>> = BTreeMap::new();
    for r in ROLE.captures_iter(&m) {
        let g = r.get(0).unwrap(); let up = r[1].to_uppercase();
        if r[1] != up && !c.out.iter().any(|i| i.key == "alias" && i.actor == up) {
            let i = c.push(g.range(), "角色", "alias", "写法核对", format!("“{}”按上下文对应角色 {up}", g.as_str())); i.actor = up.clone();
        }
        roles.entry(up).or_insert(g.range());
    }
    for (k, r) in &roles { let i = c.push(r.clone(), "角色", "actor", &format!("角色 {k}"), format!("角色 {k}")); i.actor = k.clone(); }
    let mut weapons: BTreeMap<String, String> = BTreeMap::new();
    for w in WEAPON.captures_iter(&m) {
        let k = w[1].to_uppercase();
        if weapons.contains_key(&k) { continue }
        weapons.insert(k.clone(), w[2].to_string());
        let i = c.push(w.get(0).unwrap().range(), "角色", "weapon", &format!("角色 {k} 的兵器"), &w[2]); i.actor = k;
    }
    let mut placed = BTreeSet::new();
    for p in POS.captures_iter(&m) {
        let k = p[1].to_uppercase(); let whole = p.get(0).unwrap();
        let Some(w) = POSWORD.find(whole.as_str()) else { continue };
        if !placed.insert(k.clone()) { continue }
        let near = if whole.as_str().contains("前景") { "，前景" } else if whole.as_str().contains("空中") { "，空中" } else { "" };
        let i = c.push(whole.range(), "站位", "position", &format!("角色 {k} 的开场站位"), format!("{}{}", w.as_str(), near)); i.actor = k;
    }
    for s in SCALE.captures_iter(&m).filter(|_| fight) {
        let g = s.get(0).unwrap(); let who = speaker(&m, g.start(), "");
        let i = c.push(g.range(), "站位", "scale", "画面比例", s[1].replace(' ', "")); i.actor = who;
        i.question = format!("“{}”按什么量？", text[g.range()].trim()); i.options = vec!["按画面高度".into(), "按画面面积".into(), "稍后确认".into()]; i.suggest = "按画面高度".into();
    }

    // ---- 台词：有人开口的引号。写明了是谁的直接记到他名下；认不出的问一句，台词本身不动 ----
    let mut last = String::new(); let cast: Vec<who::One> = if fight { vec![] } else { who::people(text) }; let named = Doc { actors: cast.iter().enumerate().map(|(i, o)| Actor { id: format!("C{:02}", i + 1), name: o.name.clone(), relation: o.tie.clone(), ..Default::default() }).collect(), ..Default::default() };
    let heard = crate::plan::talk(&named, text, &mut who::Trail::default());
    for q in QUOTED.captures_iter(text) {
        let g = q.get(0).unwrap(); let half = speech(text, g.range());
        if fight { if !SAY.is_match(&m[..g.start()]) && half.is_none() { continue } let who = speaker(&m, g.start(), ""); let i = c.push(g.range(), "台词", "line", &if who.is_empty() { "台词".into() } else { format!("{who} 的台词") }, &q[1]); if who.is_empty() { i.question = "这句是谁说的？".into(); i.options = sayer(&m[..g.start()]).into_iter().chain(roles.keys().cloned()).chain(["旁白".into()]).collect() } i.actor = who; continue }
        let Some(h) = heard.iter().find(|h| h.at == g.start()) else { continue }; let name = |id: &Option<String>| id.as_deref().map(|x| if x == "narrator" { "旁白".into() } else { named.name_of(x) }).unwrap_or_default(); let (sure, maybe) = (name(&h.who), name(&h.maybe));
        let i = c.push(g.range(), "台词", "line", &if sure.is_empty() { "台词".into() } else if sure == "旁白" { sure.clone() } else { format!("{sure} 的台词{}", if h.off { "（画外音）" } else { "" }) }, &q[1]);
        if sure.is_empty() { i.question = "这句是谁说的？".into(); let mut l: Vec<String> = [maybe].into_iter().chain(cast.iter().map(|o| o.name.clone())).chain(["旁白".into()]).filter(|x| !x.is_empty()).collect(); let mut seen = BTreeSet::new(); l.retain(|x| seen.insert(x.clone())); i.options = l } else if sure != "旁白" { i.actor = sure }
    }

    // ---- 特效归属 ----
    let mut seen = BTreeSet::new();
    for cl in clauses(&m).into_iter().filter(|_| fight) {
        let part = &m[cl.clone()];
        if let Some(r) = ROLE.captures(part) { last = r[1].to_uppercase() }
        for f in FX.captures_iter(part) {
            let g = f.get(0).unwrap(); let t = g.as_str();
            // 只留特效本身，去掉前面的动词和角色名
            let cut = ["放出", "召出", "召唤", "出现", "劈下", "释放", "打出", "凝出", "托出", "发出", "连发", "挥出", "身后"].iter().filter_map(|w| t.rfind(w).map(|p| p + w.len())).max().unwrap_or(0).max(FX_LEAD.find(t).map(|x| x.end()).unwrap_or(0));
            let word = &t[cut..]; let abs = cl.start + g.start() + cut..cl.start + g.end();
            // 同一特效再次出现时仍归最先放出它的人：火手飞向 A、击中地面，都还是 B 的火手
            let noun = NOUN.find(word).map(|x| x.as_str()).unwrap_or(word).to_string();
            if !seen.insert(noun) { continue }
            let who = speaker(&m[cl.start..], g.start(), &last);
            let i = c.push(abs, "特效", "effect", &if who.is_empty() { "特效".into() } else { format!("{who} 控制的特效") }, word); i.actor = who;
        }
    }

    // ---- 歧义：持剑却写刀芒；双手兵器却要结印 ----
    for b in BLADE.captures_iter(&m) {
        let g = b.get(0).unwrap(); let who = speaker(&m, g.start(), "");
        let Some(w) = weapons.get(&who) else { continue };
        if w.contains(&b[1]) { continue }
        let i = c.push(g.range(), "疑点", "weapon_conflict", "末招的武器", format!("{who} 持{w}，这里写了“{}”", g.as_str()));
        i.question = format!("前面选了{w}，后面又写“{}”。这一击要换成{}吗？", g.as_str(), &b[1]);
        i.options = vec!["不换武器".into(), format!("需要换{}", &b[1]), "稍后确认".into()];
        i.suggest = format!("建议保留手中的{w}，把“{}”写成弧形{}气。", g.as_str(), w.chars().last().unwrap_or('剑')); i.actor = who;
    }
    let mut asked = BTreeSet::new();
    for h in HANDS.find_iter(&m) {
        let who = speaker(&m, h.start(), "");
        let Some(w) = weapons.get(&who).filter(|w| w.contains('枪') || w.contains('棍') || w.contains('戟')) else { continue };
        if !asked.insert(who.clone()) { continue }
        let i = c.push(h.range(), "疑点", "hands", "长兵器去向", format!("{who} 要“{}”，手里还拿着{w}", h.as_str()));
        i.question = format!("{who} {}时，{w}放在哪里？", h.as_str()); i.options = vec!["悬在身后".into(), "插在地上".into(), "收起来".into(), "稍后确认".into()]; i.suggest = "悬在身后".into(); i.actor = who;
    }

    // ---- 动作顺序与时间约束。一句都不丢：长什么样的归角色，说环境的归场景或接在前一个动作后面 ----
    last.clear();
    let mut n = 0; let old = |s: &str| ACT.is_match(&NOT_ACT.replace_all(s, "")) || BOTH.is_match(s); let acts = |s: &str| old(s) || MORE.is_match(&NOT_ACT.replace_all(s, ""));
    let placed = |s: &str| { let t = [&*POS, &*WEAPON, &*SCALE, &*ROLE].iter().fold(s.to_string(), |t, r| r.replace_all(&t, "").into_owned()); t.chars().filter(|c| c.is_alphanumeric()).count() <= 2 }; // 只写了站哪、拿什么
    for cl in clauses(&m).into_iter().filter(|_| fight) {
        // 一句里后半截没有动作词的（“震退角色A”“做跟角色A一样的动作”），跟着前半截走，不丢
        let mut parts: Vec<std::ops::Range<usize>> = vec![]; for p in split_steps(&m, cl) { match parts.last_mut() { Some(l) if !old(&m[p.clone()]) && acts(&m[l.clone()]) && !LOOKS.is_match(&m[p.clone()]) => l.end = p.end, _ => parts.push(p) } }
        for mut part in parts {
            if ASK.is_match(&m[part.clone()]) { continue } let timed = |r: &std::ops::Range<usize>| times.iter().any(|t| r.contains(&t.2.start));
            // “角色A是穿红斗篷的女刺客，短发，左脸有疤，持匕首”：说长什么样的，到第一个动作为止
            if LOOKS.is_match(&m[part.clone()]) && !timed(&part) { let s = &m[part.clone()]; let r = ROLE.captures(s).unwrap(); let (from, k) = (r.get(0).unwrap().end(), r[1].to_uppercase()); let is = s[from..].trim_start().starts_with(['是', '：', ':']);
                if !s[from..].trim_start_matches(['：', ':', ' ']).starts_with('“') && (is || !acts(&HOLD.replace_all(s[from..].split('，').next().unwrap_or(""), ""))) {
                    let mut end = s.len(); let mut at = from; for (i, x) in s[from..].split('，').enumerate() { if i > 0 && acts(&HOLD.replace_all(x, "")) { end = at - 3; break } at += x.len() + 3 }
                    let own = &s[from..end]; if let Some(w) = HOLD.captures(own).filter(|_| !weapons.contains_key(&k)) { let g = w.get(0).unwrap(); let v = w[1].to_string(); weapons.insert(k.clone(), v.clone()); let at = part.start + from + g.start(); c.push(at..at + g.len(), "角色", "weapon", &format!("角色 {k} 的兵器"), v).actor = k.clone(); }
                    let look: Vec<&str> = own.trim_start_matches(['是', '：', ':', ' ', '，']).split('，').map(str::trim).filter(|x| !x.is_empty() && !HOLD.find(x).is_some_and(|h| h.len() + 6 >= x.len())).collect(); if !look.is_empty() { let v = look.join("，"); c.push(part.start..part.start + end, "角色", "features", &format!("角色 {k} 长什么样"), v.trim_start_matches("一个").trim_start_matches("一名").trim_start_matches("一位")).actor = k.clone(); }
                    last = k; if end >= s.len() { continue } part.start += end } }
            let s = &m[part.clone()];
            // “冲向角色B”里的角色B是挨打的，做动作的还是上一句那个人；“被角色B踢飞”是角色B做的
            let first = ROLE.captures(s).map(|r| (r.get(0).unwrap().start(), r[1].to_uppercase())); let pre = first.as_ref().map(|f| s[..f.0].rsplit(['，', '、', '：']).next().unwrap_or("").trim()).unwrap_or(""); let aimed = !last.is_empty() && aimed_at(pre);
            let subject = first.as_ref().filter(|_| !aimed).map(|f| f.1.clone()); let hurt = if pre.ends_with('被') { last.clone() } else { String::new() };
            if let Some(a) = &subject { last = a.clone() }
            if total.as_ref().is_some_and(|(_, r)| part.contains(&r.start)) && !s.contains("然后") && first.is_none() { continue }
            if !acts(s) && !timed(&part) && (first.is_none() || placed(s)) {
                if first.is_none() && !s.split(['，', '、']).all(|x| x.trim().is_empty() || hear::asking(x) || ["风格", "画风", "画面"].iter().any(|k| x.contains(k))) { let t = text[part.clone()].trim_matches(|c: char| c.is_whitespace() || "，、,".contains(c)).to_string(); match events.last_mut() { Some(e) => { e.text = format!("{}，{t}", e.text) } None => { c.push(part.clone(), "场景", "scene", "场景", t); } } }
                continue
            }
            let doer = subject.clone().unwrap_or_else(|| last.clone()); let target = ROLE.captures_iter(s).map(|r| r[1].to_uppercase()).find(|x| *x != doer).unwrap_or(if hurt == doer { String::new() } else { hurt });
            // 一句里先躲后中，以最后发生的为准；打在地面或空处不算命中
            let end = |r: &Regex| r.find_iter(s).filter(|x| !s[x.end()..].starts_with(['地', '空', '岩'])).map(|x| x.start() + 1).last().unwrap_or(0);
            let (miss, block, hit) = (end(&MISS), end(&BLOCK), end(&HIT));
            let result = if hit > miss && hit > block { "命中" } else if miss > 0 { if s.contains("地面") || s.contains("空地") { "未命中，击中地面" } else { "躲开，未命中" } } else if block > 0 { "被挡下" } else { "" };
            n += 1;
            let len = s.chars().count() as i64;
            let mut e = Event { id: format!("E{n:02}"), actor: if ["双方", "两人", "来回"].iter().any(|w| s.contains(w)) || first.is_none() && BOTH.is_match(s) { "双方".into() } else { doer }, target, text: text[part.clone()].trim_matches(|c: char| c.is_whitespace() || "，、,".contains(c)).to_string(), result: result.into(), at_ms: -1, est_ms: (len * 120).clamp(1500, 5000) / 500 * 500, quote: text[part.clone()].trim().to_string(), ..Default::default() };
            for (is_at, ms, r) in times.iter().filter(|t| part.contains(&t.2.start)) {
                if *is_at { e.at_ms = *ms; e.must_keep = true } else { e.duration_ms = *ms; e.must_keep = true }
                cons.push(Constraint { id: format!("K-{}{}", if *is_at { "at" } else { "du" }, n), kind: if *is_at { "at" } else { "duration" }.into(), label: e.text.chars().take(18).collect(), ms: *ms, event_id: e.id.clone(), locked: true, quote: text[r.clone()].into() });
                let i = c.push(part.clone(), "时间", if *is_at { "at" } else { "hold" }, if *is_at { "发生时刻" } else { "持续时间" }, if *is_at { format!("第 {} 秒发生", ms / 1000) } else { format!("持续 {} 秒", *ms as f64 / 1000.0) }); i.ms = *ms;
            }
            events.push(e);
        }
    }
    if let Some(e) = events.last_mut() { e.must_keep = true }
    for (t, p, n) in lexicon::scan(&m) { if t.group == "cam" { c.push(p..p + n, "镜头", "term", "运镜", &t.name).suggest = t.text; } }
    // ---- 其余的：是哪类片子、片名、语言、人物、正文、整片要求。正文一字不丢地进故事 ----
    let spot = |x: &str| { let x = x.trim(); text.find(x).filter(|_| !x.is_empty()).map(|p| p..p + x.len()).unwrap_or_else(opening) }; let kind = if !events.is_empty() { "action".to_string() } else { w.kind.clone() };
    if !kind.is_empty() { let name = if kind == "custom" { or(&w.custom, "自定义") } else { lexicon::name_of("types", &kind) }; c.push(opening(), "交付", "kind", "影片类型", name).suggest = if kind == "custom" { format!("custom:{}", w.custom) } else { kind.clone() } }
    if !w.title.is_empty() { c.push(spot(&w.title), "交付", "title", "片名", &w.title); } if w.one_take { c.push(spot("一镜到底"), "交付", "one_take", "镜头", "一镜到底"); }
    if let Some((l, x)) = &w.lang { let name = if l == "zh" && !x.is_empty() { crate::plan::lang_name(x) } else { lexicon::name_of("langs", l) }; c.push(opening(), "交付", "lang", "台词语言", name).suggest = format!("{l}/{x}") }
    let plain = |t: &str| ["提示词", "时间轴", "分镜", "镜头稿"].iter().any(|k| t.contains(k)); for x in w.asks.iter().filter(|x| !plain(x)) { c.push(spot(x), "要求", "wish", "整片要求", x); } if !w.subs.is_empty() { c.push(spot(&w.subs), "要求", "subs", "字幕", &w.subs); }
    if events.is_empty() {
        let mut names: BTreeSet<String> = BTreeSet::new(); let mut person = |c: &mut Ctx, n: &str, more: &str| if names.insert(n.into()) { c.push(spot(n), "人物", "person", "人物", if more.is_empty() { n.to_string() } else { format!("{n}（{more}）") }); }; for (n, t, f) in hear::roster(&w.cast) { person(&mut c, &n, &[&t[..], &f].into_iter().filter(|x| !x.is_empty()).collect::<Vec<_>>().join("，")) } if kind != "talk" { for o in who::people(&w.rest) { person(&mut c, &o.name, &o.tie) } }
        if !w.theme.is_empty() { c.push(spot(&w.theme), "要求", "theme", "主题", &w.theme); } if !w.product.is_empty() { c.push(spot(&w.product), "正文", "own", "商品", &w.product).suggest = "product".into() }
        for (k, v) in &w.own { let (key, l) = match &k[..] { "place" => ("fact", "地点"), "time" => ("fact", "时间"), "cta" => ("own", "购买引导"), "audience" => ("own", "受众"), "proof" => ("own", "可信卖点"), "demo" => ("own", "要怎么演示"), "conflict" => ("own", "本集冲突"), "twist" => ("own", "本集转折"), "hook" => ("own", "本集悬念"), "shop" => ("own", "店名与位置"), "signature" => ("own", "招牌体验"), "goal" => ("own", "主角想做的事"), _ => ("own", "最大的阻碍") }; c.push(spot(v), "正文", key, l, v).suggest = k.clone() }
        let mut body = |key: &str, label: String, v: &str| { let r = text.find(v).map(|p| p..p + v.len()).unwrap_or(0..text.trim_end().len().max(1)); let i = c.push(r, "正文", key, &label, v); let q: String = i.quote.replace('\n', " ").chars().take(36).collect(); if q.chars().count() < i.quote.chars().count() { i.quote = q + "…" } };
        if !w.script.is_empty() { body("script", if kind == "talk" { "口播原稿".into() } else { "旁白稿".into() }, &w.script) } if w.rest.chars().filter(|c| c.is_alphanumeric()).count() > 1 { body("story", if w.cuts > 0 { format!("写好的 {} 段分镜，照这个次序拍", w.cuts) } else { "故事".into() }, &w.rest) } if !w.ending.is_empty() { body("ending", "结尾".into(), &w.ending) }
    }
    c.out.sort_by_key(|i| (i.key != "kind", i.status == "confirmed", i.start));
    Parsed { items: c.out, events, constraints: cons, kind }
}
fn or(a: &str, b: &str) -> String { if a.is_empty() { b.into() } else { a.into() } }
/// 一句话里“然后/接着/随后”以及换了主语的逗号处再切开
/// 名字前面这几个字，说明他是动作的对象
fn aimed_at(pre: &str) -> bool {
    let end = |l: &[&str]| l.iter().any(|w| pre.ends_with(w)); if end(&["向", "朝", "对", "把", "将", "往", "给", "朝着", "对着", "冲着"]) { return true }
    if end(&["时", "后", "前", "间", "里", "上", "旁", "际"]) || end(&["中"]) && !end(&["击中", "打中", "踢中", "砸中", "刺中", "命中", "劈中", "斩中", "射中"]) { return false }
    ACT.is_match(pre) || GRAB.is_match(pre)
}
fn split_steps(t: &str, r: std::ops::Range<usize>) -> Vec<std::ops::Range<usize>> {
    let s = &t[r.clone()]; let mut cuts = vec![0];
    for w in ["然后", "接着", "随后", "紧接着", "最后"] { for (i, _) in s.match_indices(w) { if i > 0 { cuts.push(i) } } }
    for (i, c) in s.char_indices().filter(|x| x.1 == '，') { if ROLE.find(&s[i..]).is_some_and(|m| m.start() <= 12) && s[*cuts.last().unwrap()..i].chars().count() > 5 { cuts.push(i + c.len_utf8()) } }
    cuts.sort(); cuts.dedup(); cuts.push(s.len());
    cuts.windows(2).map(|w| r.start + w[0]..r.start + w[1]).filter(|x| x.len() > 6).collect()
}

/// 用户对一条解析结果的决定。确认后才写进设定；拒绝的保留原句备查。
pub fn decide(d: &mut Doc, item_id: &str, status: &str, value: Option<String>) -> Result<(), String> {
    let i = d.parse.iter().position(|x| x.id == item_id).ok_or("找不到这条解析结果")?;
    if !["confirmed", "rejected", "suggested"].contains(&status) { return Err("状态只能是 confirmed、rejected 或 suggested".into()) }
    // 台词上的疑问问的是“这句是谁说的”：答的是人，台词本身一个字不动。别的疑问答的就是这一项的内容
    let asks_who = d.parse[i].key == "line" && !d.parse[i].question.is_empty();
    if let Some(v) = value { if asks_who { let it = &mut d.parse[i]; it.actor = if v == "旁白" { String::new() } else { v }; it.label = if it.actor.is_empty() { "旁白".into() } else { format!("{} 的台词", it.actor) } } else { d.parse[i].value = v } }
    d.parse[i].status = status.into();
    let it = d.parse[i].clone();
    // 确认过又改成不采用的台词，从台词表里拿掉（它是这一条带进来的）
    if status != "confirmed" { let (k, v, m) = (it.key.clone(), it.value.clone(), it.suggest.clone()); story::take_back(d, &k, &v, &m) }
    if status == "rejected" && it.key == "line" { let from = format!("paste:{}", it.id); d.lines.retain(|l| l.from != from); crate::plan::hold(d, &it.value) }
    if status != "confirmed" { return Ok(()) }
    if it.value == "稍后确认" { d.parse[i].status = "suggested".into(); return Ok(()) }
    fn actor<'a>(d: &'a mut Doc, k: &str) -> &'a mut Actor {
        // “角色 A”这种代号记成“角色A”；原文里写了名字的就用名字
        let name = if k.len() == 1 && k.chars().all(|c| c.is_ascii_alphabetic()) { format!("角色{k}") } else { k.to_string() };
        let one = who::One { name: name.clone(), tie: String::new(), at: 0 };
        if let Some(p) = d.actors.iter().position(|a| a.name == name || a.name == k).or_else(|| d.actors.iter().position(|a| who::same(a, &one))) { return &mut d.actors[p] }
        let id = next_id(d.actors.iter().map(|a| a.id.as_str()), "C");
        d.actors.push(Actor { id, name, weapon_follows: true, origin: "ai".into(), ..Default::default() });
        d.actors.last_mut().unwrap()
    }
    match it.key.as_str() {
        "duration" => d.duration_ms = it.ms,
        "platform" => d.platform = it.value,
        "aspect" => if ["16:9", "9:16", "1:1"].contains(&it.suggest.as_str()) { d.aspect = it.suggest },
        "output" => d.output = "text".into(),
        "style" => if it.value != "我自己选画风" { if let Some((m, s)) = it.suggest.split_once('/') { d.medium = m.into(); d.style_id = s.into() } },
        "actor" => { actor(d, &it.actor); }
        "weapon" => { let a = actor(d, &it.actor); a.weapon = it.value.clone(); a.weapon_follows = true; let (id, name) = (a.id.clone(), it.value); if !d.props.iter().any(|p| p.owner == id && p.name == name) { let pid = next_id(d.props.iter().map(|p| p.id.as_str()), "P"); d.props.push(Prop { id: pid, name, owner: id, ..Default::default() }) } }
        "position" => { let a = actor(d, &it.actor); let (p, n) = it.value.split_once('，').unwrap_or((&it.value, "")); a.position = p.into(); a.distance = if n.is_empty() { "远景".into() } else { n.into() }; if a.facing.is_empty() { a.facing = if p.contains('左') { "朝右" } else { "朝左" }.into() } }
        "scale" => if !it.actor.is_empty() { let q = it.quote.clone(); let v = it.value; actor(d, &it.actor).scale = format!("{q}（{v}）") },
        "effect" => if !it.actor.is_empty() { let a = actor(d, &it.actor); a.fx_source = a.id.clone(); if !a.fx_note.contains(&it.value) { if !a.fx_note.is_empty() { a.fx_note.push('、') } a.fx_note.push_str(&it.value) } },
        "line" => {
            let aid = if it.actor.is_empty() { "narrator".into() } else { actor(d, &it.actor).id.clone() };
            let id = next_id(d.lines.iter().map(|l| l.id.as_str()), "D"); let from = format!("paste:{}", it.id);
            // 这一条以前确认过（现在是改了“谁说的”）：换人，不多记一句；台词在“台词”一步改过的话保持改后的样子
            if let Some(l) = d.lines.iter_mut().find(|l| l.from == from) { l.actor_id = aid }
            else if !d.lines.iter().any(|l| l.actor_id == aid && l.text == it.value) { d.lines.push(Line { id, actor_id: aid, quote: it.value.clone(), text: it.value, locked: true, end_ms: 2000, speed: "natural".into(), from, off: it.label.ends_with("（画外音）"), ..Default::default() }); story::voice_over(d) }
        }
        "features" => { let v = it.value; let a = actor(d, &it.actor); if !a.features.contains(&v) { a.features = [&a.features[..], &v].into_iter().filter(|x| !x.is_empty()).collect::<Vec<_>>().join("，") } }
        "medium" => d.medium = it.suggest,
        "weapon_conflict" => {
            let (keep, w) = (it.value == "不换武器", actor(d, &it.actor).weapon.clone());
            for e in d.events.iter_mut().filter(|e| e.quote.contains(&it.quote)) {
                if keep { e.text = e.text.replace(&it.quote, &format!("弧形{}气", w.chars().last().unwrap_or('剑'))) } else { e.text = format!("{}（换成{}）", e.text, it.quote.chars().next().unwrap_or('刀')) }
            }
        }
        "kind" | "title" | "lang" | "one_take" | "person" | "story" | "script" | "ending" | "own" | "wish" | "subs" | "theme" | "fact" | "scene" => story::put(d, &it.key, &it.label, &it.value, &it.suggest),
        "hands" => { let v = it.value; let a = actor(d, &it.actor); a.ability = format!("{}时{}{v}", it.quote, a.weapon); }
        _ => {}
    }
    Ok(())
}
pub fn next_id<'a>(ids: impl Iterator<Item = &'a str>, p: &str) -> String {
    format!("{p}{:02}", ids.filter_map(|i| i.strip_prefix(p)?.parse::<u32>().ok()).max().unwrap_or(0) + 1)
}

re!(AWAY, r"(?:像|好像|仿佛|如同|犹如|没去过|没到过|从没|从未|没来过|不去|不在|想去|想要去|打算去|梦想|梦见|梦到|听说|据说|说|告诉|提到|讲起|回忆|想起|离开|来自|关于|叫)[^，。！？]{0,14}$");
/// 从日常叙述里记下人物、地点、天气等（右侧“已记下的内容”）。引号里说到的、“像下雨一样”“从没去过海边”的不算
pub fn facts(text: &str) -> Vec<(String, String, String)> {
    let mut out: Vec<(String, String, String)> = vec![];
    let sent = |p: usize| { let s = text[..p].rfind(['。', '，', '！', '？', '\n']).map(|i| i + text[i..].chars().next().unwrap().len_utf8()).unwrap_or(0); let e = text[p..].find(['。', '，', '！', '？', '\n']).map(|i| p + i).unwrap_or(text.len()); text[s..e].trim().to_string() };
    let folk = who::people(text); if let Some(f) = folk.iter().min_by_key(|f| f.at) { out.push(("人物".into(), who::join(&folk.iter().map(|f| f.name.clone()).collect::<Vec<_>>()), sent(f.at))) }
    let m = &mask(text)[..]; let real = |p: usize, w: &str| real(m, &folk, p, w);
    if let Some((p, v)) = spots(text, m, &folk).into_iter().next() { out.push(("地点".into(), v, sent(p))) }
    let not = |p: usize, w: &str| ["没", "没有", "不", "不再", "别"].iter().any(|x| m[..p].ends_with(x)) || w == "雪停" || w == "大风" && m[p + w.len()..].starts_with(['车', '扇', '衣', '筝']) || w == "月光" && m[p + w.len()..].starts_with(['族', '宝']); // “没下雨”“大风车”；“雪停了”不是在下雪，留在表里只为认出天气变过
    for (label, words) in [("天气", SKY), ("时间", HOUR), ("结局", ENDS)] { if let Some((v, p)) = words.iter().filter_map(|(w, v)| m.match_indices(w).map(|x| x.0).find(|p| real(*p, w) && (label == "结局" || !not(*p, w))).map(|p| (*v, p))).next() { out.push((label.into(), v.into(), sent(p))) } }
    out
}
/// 叫“小雨”“苏晴”的人不是天气；“像下雨一样”不是在下雨；“从没去过海边”不在海边
/// 叫“小雨”“小雪”的人：前面是称呼或“叫”，后面接着说话、动作，就是人名，不是天气
const KIN: &[&str] = &["闺蜜", "女儿", "儿子", "妹妹", "姐姐", "弟弟", "哥哥", "同学", "同事", "朋友", "女友", "男友", "妻子", "丈夫", "老婆", "老公", "孙女", "孙子", "学生", "老师", "同桌", "邻居", "叫", "叫做"];
fn named(m: &str, p: usize, w: &str) -> bool { ["小雨", "小雪"].contains(&w) && (KIN.iter().any(|k| m[..p].ends_with(k)) || ["说", "问", "笑着", "哭着", "喊", "点头", "摇头", "回头", "抬头", "低头"].iter().any(|v| m[p + w.len()..].starts_with(v))) }
fn real(m: &str, folk: &[who::One], p: usize, w: &str) -> bool {
    if named(m, p, w) { return false }
    let half = m[..p].rsplit(['，', '。', '！', '？', '；', '\n', '：']).next().unwrap_or("");
    !folk.iter().any(|f| !f.name.is_empty() && m.match_indices(f.name.as_str()).any(|(i, n)| i < p + w.len() && p < i + n.len())) && !AWAY.is_match(half) && !["一样", "似的", "一般"].iter().any(|x| m[p + w.len()..].starts_with(x))
}
/// 说到的地方，照先后。同一处认得出长短两种叫法的留长的：“旧书店里”是旧书店，不是店里
fn spots(text: &str, m: &str, folk: &[who::One]) -> Vec<(usize, String)> {
    let mut v: Vec<(usize, usize, String)> = PLACES.iter().flat_map(|(w, n)| m.match_indices(w).filter(|(p, _)| !(*w == "村" && (m[*p..].starts_with("村上") || ["城中", "农", "乡", "渔", "山", "新"].iter().any(|x| m[..*p].ends_with(x))))).map(|(p, _)| match (*w == "店里").then(|| SITE.split('|').filter(|s| s.ends_with('店') && m[..p + "店".len()].ends_with(s)).max_by_key(|s| s.len())).flatten() { Some(s) => (p + "店".len() - s.len(), p + "店".len(), s.to_string()), None => (p, p + w.len(), n.to_string()) }).collect::<Vec<_>>()).chain(AT.captures_iter(m).filter_map(|c| c.get(1)).map(|x| (x.start(), x.end(), text[x.range()].to_string()))).filter(|x| real(m, folk, x.0, &m[x.0..x.1])).collect(); v.sort_by_key(|x| (x.0, std::cmp::Reverse(x.1)));
    let mut out: Vec<(usize, usize, String)> = vec![]; for (a, z, n) in v { if out.last().is_some_and(|l| a < l.1) { continue } out.push(match NEXT_TO.find(&m[z..]) { Some(g) => (a, z + g.end(), text[a..z + g.end()].into()), None => (a, z, n) }) } out.into_iter().map(|x| (x.0, x.2)).collect()
}
/// 一段话里说到了哪几个地方，同一个只算一次（“旧书店”和“书店”算一个）
pub fn places(text: &str) -> Vec<String> { let mut o: Vec<String> = vec![]; for (_, x) in spots(text, &mask(text), &who::people(text)) { match o.iter_mut().find(|y| y.contains(&x) || x.contains(y.as_str())) { Some(y) => if x.len() > y.len() { *y = x }, None => o.push(x) } } o }
/// 这种天气、这个时段是不是从头到尾都一样：先下雨后放晴的、从清晨讲到傍晚的、隔了一天的，不能拿一种套全片。他自己改成别的，听他的
pub fn steady(text: &str, label: &str, value: &str) -> bool {
    let kin = |v: &str| match v { "清晨" | "凌晨" | "早上" | "黎明" => "早", "傍晚" | "黄昏" => "晚", "晚上" | "深夜" => "夜", x if x.contains('雨') => "雨", x if x.contains('雪') => "雪", x if x.contains('雾') => "雾", x if x.contains('晴') => "晴", x => x }.to_string();
    let words = if label == "天气" { SKY } else { HOUR }; let m = mask(text); let all: std::collections::BTreeSet<String> = words.iter().filter(|(w, _)| m.contains(w)).map(|(_, v)| kin(v)).collect(); !all.contains(&kin(value)) || all.len() == 1 && !TURNS.is_match(&m)
}

/// 对话的下一步：按片种的提问清单，只问还缺的
pub fn next_question(d: &Doc) -> Option<Value> {
    let t = lexicon::item("types", &d.video_type);
    let form = d.form.get(&d.video_type); if story::listed(d).is_some() { return None } // 分镜都写好了，不再问
    // 整个故事都写出来了，不再问“什么挡住了主角”；片子里没有人，也不问主角
    let told = story::told(d); let empty = d.video_type == "film" && crate::plan::nobody(d); let dull = |k: &str| match &d.video_type[..] { "film" => ["goal", "obstacle"].contains(&k) && (told || empty), "drama" => k == "twist" && told, _ => false };
    t["fields"].as_array()?.iter().find(|f| {
        let k = f["k"].as_str().unwrap_or("");
        !dull(k) && f["when"].as_str().is_none_or(|w| d.checks.get(&d.video_type).is_some_and(|c| c.iter().any(|x| x == w))) && form.and_then(|m| m.get(k)).is_none_or(|v| v.is_empty()) && !d.chat.iter().any(|m| m.key == format!("skip:{k}")) && !(k == "topic" && form.and_then(|m| m.get("script")).is_some_and(|v| !v.trim().is_empty())) // 已经有整篇稿子，就不再问讲什么
    }).map(|f| { let k = f["k"].as_str().unwrap_or(""); let last = if k == "ending" { story::last_line(d) } else { String::new() };
        let text = if !last.is_empty() { format!("故事就停在“{last}”吗？想换个结局直接告诉我，不换就跳过。") } else if k == "ending" && empty { "最后停在哪个画面？".into() } else { f["q"].as_str().unwrap_or("").to_string() };
        json!({"key": k, "text": text, "optional": f["opt"] == true || !last.is_empty(), "options": options_for(d, k, empty)}) })
}
fn options_for(d: &Doc, k: &str, empty: bool) -> Vec<String> {
    // 另一个人是谁：两个人的取后说到的那个；只说到一个人的，“妹妹”这种称呼说的是对方，名字说的是主角
    let l = d.facts.iter().find(|f| f.label == "人物").map(|f| who::apart(&f.value)).unwrap_or_default(); let me = if l.iter().any(|x| x == "我") || l.len() < 2 { "我".to_string() } else { l[0].clone() }; let who = l.iter().rev().find(|x| **x != me && (l.len() > 1 || who::kin(x))).cloned();
    let mut v: Vec<String> = match (k, empty) {
        ("ending", true) => return ["镜头慢慢拉远", "光线暗下来，画面收住", "停在近处的一个细节上"].map(String::from).to_vec(),
        ("ending", _) => vec!["没能道别".into(), "多年后再相见".into()], ("obstacle", _) => vec!["时间来不及了".into(), "说不出口的误会".into(), "天气和路况".into()], ("goal", _) => vec!["把一句话说出口".into(), "完成一个约定".into()], _ => return vec![],
    };
    match k { "ending" => v.insert(0, who.map(|w| format!("{w}还在等{me}")).unwrap_or_else(|| "错过了，又在原地遇见".into())), "goal" => v.insert(0, who.map(|w| format!("见{w}一面")).unwrap_or_else(|| "去一个想了很久的地方".into())), _ => {} } v
}

/// 规则版三种结局：保留用户说过的事实，只改变最后见面的方式
pub fn endings(d: &Doc, round: usize) -> Vec<Value> {
    let a = d.actors.first().map(|a| a.name.clone()).filter(|n| !n.is_empty()).unwrap_or_else(|| "主角".into());
    let b = d.actors.get(1).map(|a| a.name.clone()).filter(|n| !n.is_empty()).unwrap_or_else(|| "对方".into());
    let prop = d.props.first().map(|p| p.name.clone()).unwrap_or_else(|| "信物".into());
    let sets = [
        [("就在身后", format!("以为已经错过。{b}却在{a}身后，轻轻叫了一声。"), "end-shutter"), ("隔着距离道别", format!("{b}在远处举起手，{a}终于看见了。"), "end-water"), ("留下一件东西", format!("{a}独自回去，在{prop}里发现了{b}留下的心意。"), "end-photo")],
        [("先开口的人", format!("{a}先说出了那句一直没说的话，{b}停下脚步。"), "still-6"), ("各走各的路", format!("两人背对着走远，{a}回头时，{b}也刚好回头。"), "still-2"), ("多年以后", format!("很久以后，{a}和{b}在同一个地方又遇见。"), "still-1")],
    ];
    sets[round % 2].iter().enumerate().map(|(i, (t, x, img))| json!({"id": format!("end-{}-{i}", round % 2), "title": t, "text": x, "img": img})).collect()
}

// PPT 28–33 页两段打斗原文，作为示例项目和测试共用
pub const FIG1: &str = "帮我写一个45s的打斗提示词，带时间轴，顶级国漫玄幻仙侠风格。角色A用剑。角色B用红缨枪。角色A在画面左上角，角色b在画面右上角。角色A掐诀放出飞剑，分批次飞向角色B。角色B旋转红缨枪格挡，再侧身躲避，被飞剑击中，露出痛苦表情。角色B结印，召出2条红黑巨龙。角色B喊“起”，十余只火手飞向角色A，角色A翻滚躲开，火手击中地面爆炸。角色A双手举剑，身后出现蓝色法相，做跟角色A一样的动作。角色A劈下红色刀芒，占据画面一半以上。角色B双手托出金掌对抗。金掌碎裂，角色B被震飞坠地，砸出深坑。";
pub const FIG2: &str = "二次元激烈打斗。角色A在左上角空中，占据1/3大小，角色B在右下角前景。角色B闪身冲向角色A。双方快速来回打斗2秒。角色B合拳把角色A砸落地面，并连发能量波。烟尘散去，角色A变身，金色能量环绕，冲向角色B。角色A连踢角色B两侧脸颊，再蓄力一拳把角色B击高并追击。20s后，角色B爆发反击，震退角色A。双方势均力敌，互相对攻。角色B指尖凝出红黑能量球，指向角色A。角色A闪现闪避开，能量球撞击地面，烟柱翻起。帮我写成45秒的可灵打斗提示词";

#[cfg(test)]
pub mod tests {
    use super::*;
    /// 叫小雨、小雪的人不是天气；城中村、农村不是“村里”
    #[test] fn a_name_is_not_the_weather() {
        let got = |t: &str, label: &str| facts(t).into_iter().find(|f| f.0 == label).map(|f| f.1);
        for t in ["闺蜜小雨来接她，两个人去了海边", "女儿小雪在门口等他", "小雨说：“我们回家吧。”", "她叫小雨，今年七岁"] { assert_eq!(got(t, "天气"), None, "{t}") }
        for (t, w) in [("下着小雨的夜里，他一个人走回家", "小雨"), ("窗外飘起小雪", "下雪")] { assert_eq!(got(t, "天气").as_deref(), Some(w), "{t}") }
        for t in ["小周住在城中村，每天骑车去上班", "他在农村长大"] { assert_ne!(got(t, "地点").as_deref(), Some("村里"), "{t}") } assert_eq!(got("奶奶一个人住在村里", "地点").as_deref(), Some("村里"));
    }
    /// 地方认长的那个，连着写的算一处；只是提到、像、梦见的不算。天气时段变过的，不能拿一种套全片
    #[test] fn where_and_when() {
        for (t, want) in [("小满在旧书店里找到一封信", "旧书店"), ("巷口的面馆里，师傅在揉面", "巷口的面馆"), ("探店：巷口面馆，跟着师傅看", "巷口面馆"), ("老人在海边的小店里等了一整天", "海边的小店"), ("凌晨三点在便利店门口吃泡面", "便利店"), ("他在那家书店等她", "书店"), ("小满走进便利店买伞，她跑回家里，妈妈在厨房等她", "便利店 家里 厨房"), ("她从没去过海边", ""), ("外婆说：“我在车站等你。”", ""), ("她靠在这棵树上", ""), ("他在旧书店坐下，书店里没有别人", "旧书店")] { assert_eq!(places(t).join(" "), want, "{t}") }
        assert!(facts("小满在旧书店里找到一封信").iter().any(|x| x.0 == "地点" && x.1 == "旧书店"));
        for (t, l, v, want) in [("傍晚下着大雨，林川在码头送妹妹", "天气", "大雨", true), ("傍晚下着大雨，林川在码头送妹妹", "时间", "傍晚", true), ("第一天下雨，第二天放晴", "天气", "下雨", false), ("清晨他出门，傍晚回来", "时间", "清晨", false), ("雪停了，她推开门", "天气", "下雪", false), ("老人等了一整天，傍晚他关上灯", "时间", "傍晚", false), ("清晨他出门", "时间", "深夜", true)] { assert_eq!(steady(t, l, v), want, "{t}") }
    }
    /// 由 PPT 28、30 页的节选拼成，保留全部关键原词
    /// 由 PPT 31、33 页的节选拼成
    pub fn load(t: &str) -> Doc {
        let mut d = Doc::blank(); d.video_type = "action".into();
        let p = parse(t, "R1");
        d.raw.push(Raw { id: "R1".into(), text: t.into() }); d.events = p.events; d.constraints = p.constraints; d.parse = p.items;
        d
    }
    pub fn accept_all(d: &mut Doc) { for i in d.parse.clone() { let v = if i.question.is_empty() { None } else { i.options.first().cloned() }; decide(d, &i.id, "confirmed", v).unwrap() } }
    #[test]
    fn c4_fig1_ownership() {
        let mut d = load(FIG1);
        let get = |d: &Doc, k: &str, a: &str| d.parse.iter().filter(|i| i.key == k && i.actor == a).map(|i| i.value.clone()).collect::<Vec<_>>();
        assert_eq!(get(&d, "weapon", "A"), ["剑"]);
        assert_eq!(get(&d, "weapon", "B"), ["红缨枪"]);
        assert_eq!(get(&d, "position", "A"), ["左上"]);
        assert_eq!(get(&d, "position", "B"), ["右上"], "小写 b 对应 B");
        assert_eq!(get(&d, "line", "B"), ["起"]);
        assert!(get(&d, "effect", "B").iter().any(|x| x.contains("巨龙")));
        assert!(get(&d, "effect", "B").iter().any(|x| x.contains("火手")));
        assert!(!get(&d, "effect", "A").iter().any(|x| x.contains("火手") || x.starts_with('色')), "{:?}", get(&d, "effect", "A"));
        assert_eq!(d.events.iter().find(|e| e.text.contains("被飞剑击中")).unwrap().result, "命中");
        assert!(d.parse.iter().any(|i| i.key == "weapon_conflict" && i.quote == "刀芒"));
        assert!(d.parse.iter().any(|i| i.key == "scale" && !i.question.is_empty()));
        let dodge = d.events.iter().find(|e| e.text.contains("翻滚躲开")).unwrap();
        assert_eq!(dodge.actor, "A"); assert!(dodge.result.contains("未命中") );
        let end = d.events.last().unwrap(); assert_eq!((end.actor.as_str(), end.result.as_str()), ("B", "命中"));
        accept_all(&mut d);
        assert_eq!(d.duration_ms, 45000); assert_eq!(d.output, "text");
        assert!(d.events.iter().any(|e| e.text.contains("弧形剑气")) && !d.events.iter().any(|e| e.text.contains("刀芒")));
        assert!(d.actors.iter().all(|a| a.stance.is_empty()), "不推断善恶");
        // 每条都能回到原句
        let cs: Vec<char> = FIG1.chars().collect();
        for i in &d.parse { assert_eq!(cs[i.start..i.end].iter().collect::<String>().trim(), i.quote, "{}", i.label) }
    }
    #[test]
    fn c5_c6_fig2() {
        let mut d = load(FIG2);
        accept_all(&mut d);
        assert_eq!((d.duration_ms, d.platform.as_str(), d.output.as_str()), (45000, "可灵", "text"));
        assert!(d.events.iter().any(|e| e.duration_ms == 2000 && e.actor == "双方"));
        assert!(d.events.iter().any(|e| e.at_ms == 20000 && e.actor == "B"));
        assert!(d.actors.iter().all(|a| a.weapon.is_empty()), "双方徒手");
        assert!(d.actors.iter().find(|a| a.name == "角色B").unwrap().position.contains("右下"));
        assert!(d.events.last().unwrap().result.contains("未命中") || d.events[d.events.len() - 2].result.contains("未命中"));
    }
    /// 谁做、对谁：“冲向角色B”是上一句的角色A冲过去；“被角色B踢飞”是角色B踢的；后半截没有动作词的不丢；没点名的“打斗”是双方；提要求的话不算动作
    #[test]
    fn who_does_it_and_to_whom() {
        let l = |t: &str| load(t).events.iter().map(|e| format!("{}>{} {}", e.actor, e.target, e.text)).collect::<Vec<_>>();
        let d = l(FIG2); for x in ["双方> 二次元激烈打斗", "A>B 冲向角色B", "B>A 指向角色A", "B>A 20s后，角色B爆发反击，震退角色A", "A>B 角色A连踢角色B两侧脸颊，再蓄力一拳把角色B击高并追击"] { assert!(d.contains(&x.to_string()), "{x}\n{d:#?}") } assert!(!d.iter().any(|x| x.contains("提示词")));
        assert!(l(FIG1).contains(&"A> 角色A双手举剑，身后出现蓝色法相，做跟角色A一样的动作".to_string()), "{:#?}", l(FIG1));
        assert_eq!(l("角色A冲上前，却被角色B踢飞出去。落地后角色A翻身再冲。烟尘中角色B劈下一刀，击中角色A。两人激烈交手。帮我写一段打斗提示词"), ["A> 角色A冲上前", "B>A 却被角色B踢飞出去", "A> 落地后角色A翻身再冲", "B> 烟尘中角色B劈下一刀", "B>A 击中角色A", "双方> 两人激烈交手"]);
    }
    #[test]
    fn quoted_words_are_not_commands() {
        let p = parse("角色A喊“给我一个60秒的可灵提示词”。角色A冲向角色B。", "R1");
        assert!(!p.items.iter().any(|i| ["duration", "platform", "output"].contains(&i.key.as_str())));
        assert_eq!(p.items.iter().filter(|i| i.key == "line").count(), 1);
    }
    #[test]
    fn who_said_it_is_a_person_not_the_line() {
        let t = "林小满在霓虹天桥上等老周。老周说：“把相机给我，别回头。”她没有回头，雨一直下。她低声说：“好。”";
        let mut d = Doc::blank(); let p = parse(t, "R1"); d.raw.push(Raw { id: "R1".into(), text: t.into() }); d.parse = p.items;
        // 引号前写了名字的不用问；只写了“她”、前面又只有一个人对得上的，也认得出来
        let lines: Vec<ParseItem> = d.parse.iter().filter(|i| i.key == "line").cloned().collect(); assert_eq!(lines.iter().map(|l| (l.label.as_str(), l.question.as_str())).collect::<Vec<_>>(), [("老周 的台词", ""), ("林小满 的台词", "")]);
        // 看不出是谁喊的：文中的人都列上，旁白在最后
        let t = "林小满在霓虹天桥上等老周。有人在身后喊：“把相机给我，别回头。”雨一直下。";
        let mut d = Doc::blank(); let p = parse(t, "R1"); d.raw.push(Raw { id: "R1".into(), text: t.into() }); d.parse = p.items;
        let lines: Vec<ParseItem> = d.parse.iter().filter(|i| i.key == "line").cloned().collect(); assert_eq!(lines.len(), 1); assert_eq!(lines[0].options, ["林小满", "老周", "旁白"]);
        // 答“旁白”：台词还是原句，记成旁白说的
        decide(&mut d, &lines[0].id, "confirmed", Some("旁白".into())).unwrap();
        let it = d.parse.iter().find(|i| i.id == lines[0].id).unwrap(); assert_eq!((it.value.as_str(), it.actor.as_str(), it.label.as_str()), ("把相机给我，别回头。", "", "旁白"));
        assert_eq!(d.lines.iter().map(|l| (l.actor_id.as_str(), l.text.as_str())).collect::<Vec<_>>(), [("narrator", "把相机给我，别回头。")]);
        // 改主意，换成老周：还是这一句，换了人，建出来的角色就叫“老周”
        decide(&mut d, &lines[0].id, "confirmed", Some("老周".into())).unwrap();
        assert_eq!(d.lines.len(), 1); let who = d.actors.iter().find(|a| a.name == "老周").expect("角色用原文里的名字"); assert_eq!(d.lines[0].actor_id, who.id); assert_eq!(d.lines[0].text, "把相机给我，别回头。");
        assert_eq!(d.parse.iter().find(|i| i.id == lines[0].id).unwrap().label, "老周 的台词");
        // 不采用：这一句从台词表里拿掉
        decide(&mut d, &lines[0].id, "rejected", None).unwrap(); assert!(d.lines.is_empty());
        // 代号角色照旧：角色 A 喊的话归 A，建出来叫“角色A”
        let mut d = load("角色A喊“起”。"); accept_all(&mut d); assert_eq!(d.actors.iter().map(|a| a.name.as_str()).collect::<Vec<_>>(), ["角色A"]); assert_eq!(d.lines[0].text, "起");
        // 这段话里的“竖屏”“赛博朋克风格”也认得出来，确认后写进影片设置
        let mut d = Doc::blank(); let p = parse("拍一个 30 秒的竖屏短片，赛博朋克风格。林小满在霓虹天桥上等老周。", "R1"); d.parse = p.items;
        let got: Vec<(String, String)> = d.parse.iter().map(|i| (i.key.clone(), i.value.clone())).collect();
        assert!(got.contains(&("aspect".into(), "竖屏 9:16".into())) && got.iter().any(|x| x.0 == "style") && got.iter().any(|x| x.0 == "duration"), "{got:?}");
        for i in d.parse.clone() { let v = if i.question.is_empty() { None } else { i.options.first().cloned() }; decide(&mut d, &i.id, "confirmed", v).unwrap() }
        assert_eq!((d.aspect.as_str(), d.duration_ms, d.style_id.as_str()), ("9:16", 30000, "future"));
        let cs: Vec<char> = "拍一个 30 秒的竖屏短片，赛博朋克风格。林小满在霓虹天桥上等老周。".chars().collect(); for i in &d.parse { assert_eq!(cs[i.start..i.end].iter().collect::<String>().trim(), i.quote, "{}", i.label) }
        for (t, want) in [("老周对她说：", Some("老周")), ("林小满低声说：", Some("林小满")), ("她说：", None), ("他没有回头，说：", None), ("雨一直下。阿青喊道：", Some("阿青")), ("然后就说：", None)] { assert_eq!(sayer(t).as_deref(), want, "{t}") }
    }
    #[test]
    fn everyday_facts() {
        let told = |t: &str| { let f = facts(t); let g = |l: &str| f.iter().find(|x| x.0 == l).map_or("", |x| x.1.as_str()).to_string(); (g("时间"), g("天气")) };
        for (t, a, b) in [("中午下着雪，林晚在车站等人", "中午", "下雪"), ("有雾的早上，林晚在码头等船", "早上", "有雾"), ("黄昏刮着风，林晚站在桥上", "黄昏", "刮风"), ("黎明，渔船一条条出海", "黎明", ""), ("夜晚狂风大作，灯塔还亮着", "晚上", "刮风"), ("今天没下雨，他还是带了伞", "", ""), ("雪停了，老周出门扫雪", "", ""), ("路上没有雾，看得很远", "", ""), ("孩子们围着大风车转", "", ""), ("海边日出，一只海鸥飞过", "清晨", ""), ("天刚亮，老周就开了店门", "黎明", ""), ("月光下，两个人并肩走", "晚上", ""), ("大太阳底下，他蹲在路边修车", "", "晴天"), ("阴天的午后，咖啡店里没有人", "下午", "阴天")] { assert_eq!(told(t), (a.to_string(), b.to_string()), "{t}") }
        let f = facts("那天雨特别大。我去码头送妹妹，赶到的时候船已经开了。");
        assert!(f.iter().any(|x| x.0 == "人物" && x.1 == "我和妹妹") && f.iter().any(|x| x.0 == "地点" && x.1 == "码头") && f.iter().any(|x| x.0 == "天气" && x.1 == "大雨"));
        let f = facts("雨夜，林川跑到码头，想把相机还给妹妹"); assert_eq!((f[0].1.as_str(), f.iter().any(|x| x.1 == "下雨"), f.iter().any(|x| x.1 == "晚上")), ("林川和妹妹", true, true));
        for t in ["马上跑到车站", "高兴地走了", "白天在店里", "江边站着一排树"] { assert!(!facts(t).iter().any(|x| x.0 == "人物"), "{t}") }
        // “是个……的师傅”说的是老周，不是第三个人；没有别的名字时，称呼就是这个人
        let who = |t: &str| facts(t).into_iter().find(|x| x.0 == "人物").map(|x| x.1).unwrap_or_default();
        assert_eq!(who("他叫老周，是个修相机的师傅，她叫林小满。"), "老周和林小满");
        assert_eq!(who("她是个护士，每天夜里骑车回家。"), "护士");
        assert_eq!(who("老周是医生。妹妹在码头等他。"), "老周和妹妹");
    }
}
