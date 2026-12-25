//! 长文解析（PPT 26–33、63 页）：把整段话拆成可逐条核对的记录，每条都指回原句。
//! 规则负责能确定的部分；会改变画面的歧义一律变成问题，由用户回答后才写入。
use crate::doc::*;
use crate::lexicon;
use regex::Regex;
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};
use std::sync::LazyLock;

macro_rules! re { ($n:ident, $s:expr) => { static $n: LazyLock<Regex> = LazyLock::new(|| Regex::new($s).unwrap()); } }
re!(QUOTED, r#"[“"「『]([^”"」』]{1,80})[”"」』]"#);
re!(SECS, r"(第\s*)?(\d+(?:\.\d+)?)\s*(?:秒钟|秒|[sS])(\s*(?:之?后|时|处|开始|起))?");
re!(MINS, r"(\d+|[一两二三四五六七八九十])\s*分(?:钟)?(?:(\d+)\s*秒)?");
re!(TOTAL_AFTER, r"^\s*(?:的|左右|钟)?[^，。；\n]{0,12}(?:提示词|视频|短片|成片|影片|分镜|镜头稿|片子|微电影|短剧)");
re!(TOTAL_BEFORE, r"(?:总时长|总长|片长|全片|总计|一共|共计|时长)[^，。；\n]{0,4}$");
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
re!(MISS, r"(闪避开|躲开|闪开|避开|躲过|闪过|躲避|闪避|落空|翻滚)");
re!(BLOCK, r"(格挡|挡下|挡住|挡开|拍开|架住)");
re!(HIT, r"(击中|打中|命中|踢中|砸落|砸下|击飞|震飞|受伤|痛苦|击碎|碎裂|坠地|击高|打高)");
re!(NAMED, r"(?:名叫|名字叫|叫做|叫|名为)([\p{Han}]{2,3})(?:的|，|。|、|$)");
// 句子开头的“林川跑到……”：姓氏开头的两三个字，后面紧跟动作
re!(FULL, r"(?:^|[，。；！？\n和跟给])([张王李赵刘陈杨黄周吴徐孙马朱胡林郭何高罗郑梁谢宋唐许邓冯韩曹曾彭萧蔡潘田董袁于余叶蒋杜苏魏程吕丁沈任姚卢姜崔钟谭陆汪范金石廖贾夏韦付方白邹孟熊秦邱江尹薛闫段雷侯龙史陶黎贺顾毛郝龚邵万钱严武戴莫孔向汤][\p{Han}]{1,2}?)(?:跑|走|站|坐|想|在|把|和|跟|拿|推|回|终于|一个人|正|找|等|看|带|赶|去|来|从|抱|举|拉|低|抬|偷|冲|追|骑|开|蹲|扶|收|送)");
const NOT_NAME: &[&str] = &["马上", "马路", "高处", "高楼", "高兴", "高中", "白天", "白色", "白发", "黄色", "黄昏", "金色", "石阶", "石桥", "石头", "夏天", "夏夜", "江边", "江面", "江上", "雷声", "雷雨", "武士", "武馆", "钟声", "钟表", "方才", "任何", "于是", "向前", "向左", "向右", "向后", "向着", "陆续", "江南", "韦陀", "顾客", "常常", "程序", "胡同", "汽车", "周围", "周末", "高高", "余下", "龙舟", "范围", "金鱼", "路上", "史上", "万一", "万人", "严肃", "毛巾", "熊猫", "何时", "何必", "许多", "许久", "田里", "田野", "孔雀"];
re!(NICK, r"(?:^|[，。、；！？\n的和跟与给对让把])((?:小|老|阿)[张王李赵刘陈杨黄周吴徐孙马朱胡林郭何高罗郑梁谢宋唐许邓冯韩曹曾彭萧蔡潘田董袁于余叶蒋杜苏魏程吕丁沈任姚卢姜崔钟谭陆汪范金石廖贾夏韦付方白邹孟熊秦邱江尹薛闫段雷侯龙史陶黎贺顾毛郝龚邵万钱严武戴莫孔向汤禾满美明强花宝])");
re!(WHO, r"((?:橘|黑|白|花|流浪|小)?(?:猫|狗)|剑客|侠客|刺客|将军|外卖员|快递员|出租车司机|司机|医生|护士|警察|消防员|宇航员|程序员|厨师|画家|歌手|舞者|店主|摊主|船长|渔夫|撑船人|守塔人|木匠|铁匠|机器人|公主|国王|书生|少年|少女|女孩|男孩|小女孩|小男孩|老人|老奶奶|老爷爷|客人|陌生人)");
re!(AT, r"(?:在|去|到|来到|回到|走进|离开|穿过)([\p{Han}]{0,5}?(?:书店|花店|酒吧|咖啡馆|咖啡店|图书馆|博物馆|旅馆|酒店|超市|菜市场|市场|剧院|戏院|电影院|地铁站|火车站|加油站|灯塔|灯下|地铁|公寓|出租屋|客厅|卧室|浴室|阳台|屋顶|楼顶|工地|工厂|仓库|汽修厂|厂里|厂房|厂|操场|球场|体育馆|寺庙|庙里|竹林|森林|树林|草原|沙漠|雪山|山顶|山洞|悬崖|云海|湖边|河边|江边|岛上|桥上|街头|街角|路口|隧道|太空|月球|火星|飞船|船上|车上|家里|院子|田里|果园))");
re!(HANDS, r"(结印|掐诀|双手托|双手推|合掌)");
// 一句话的谓语：“是个修相机的”“当了三年的”，后面跟着的称呼是在说前面那个人
re!(IS_A, r"(?:是|当了?|做了?|成了)(?:一?[个位名])?[^，。！？\n]{0,8}$");
// 引号前面那半句的主语：“老周说：”“林小满对他喊：”。只取紧挨着“说/喊”的一个短名字
re!(SAYER, r"(?:^|[，。；！？\n”])\s*([\p{Han}--[对向跟和朝冲给把被让的地得着了过在是有没不就又还才便只也都很]]{1,4}?)(?:(?:对着?|向|跟|朝着?|冲着?)[\p{Han}]{1,4}?)?(?:低声|小声|大声|轻声|高声|笑着|哭着|喘着|冷冷地?|淡淡地?|轻轻地?|慢慢地?|忽然|突然|终于|开口|回头)?(?:喊|说|道|叫|问|答|吼|念)[^，。；“”\n]{0,4}$");
const NOT_WHO: &[&str] = &["他", "她", "它", "我", "你", "您", "他们", "她们", "它们", "我们", "你们", "大家", "有人", "对方", "两人", "众人", "谁", "那人", "这人", "自己", "旁白"];
fn sayer(before: &str) -> Option<String> { SAYER.captures(before).map(|c| c[1].to_string()).filter(|n| !NOT_WHO.contains(&n.as_str())) }

/// 引号内替换成等长占位，避免把台词当操作命令
fn mask(t: &str) -> String {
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

pub struct Parsed { pub items: Vec<ParseItem>, pub events: Vec<Event>, pub constraints: Vec<Constraint> }

pub fn parse(text: &str, raw_id: &str) -> Parsed {
    let m = mask(text);
    let mut c = Ctx { text, raw: raw_id.into(), out: vec![] };
    let mut cons: Vec<Constraint> = vec![];
    let mut events: Vec<Event> = vec![];

    // ---- 交付要求：读完整段话再定，最后一次出现的为准 ----
    let mut total: Option<(i64, std::ops::Range<usize>)> = None;
    let mut times: Vec<(bool, i64, std::ops::Range<usize>)> = vec![]; // (是时刻?, 毫秒, 位置)
    for s in SECS.captures_iter(&m) {
        let g = s.get(0).unwrap();
        let ms = (s[2].parse::<f64>().unwrap_or(0.0) * 1000.0) as i64;
        let clause_start = m[..g.start()].rfind(['。', '；', '，', '\n']).map(|i| i + m[i..].chars().next().unwrap().len_utf8()).unwrap_or(0);
        let before = m.get(clause_start..g.start()).unwrap_or("");
        if s.get(1).is_some() || s.get(3).is_some() { times.push((true, ms, g.range())); }
        else if TOTAL_AFTER.is_match(&m[g.end()..]) || TOTAL_BEFORE.is_match(before) { total = Some((ms, g.range())); }
        else { times.push((false, ms, g.range())); }
    }
    if total.is_none() {
        if let Some(g) = MINS.captures(&m).filter(|g| TOTAL_AFTER.is_match(&m[g.get(0).unwrap().end()..]) || TOTAL_BEFORE.is_match(&m[..g.get(0).unwrap().start()])) {
            let n = g[1].parse::<i64>().unwrap_or_else(|_| "一二三四五六七八九十".chars().position(|x| g[1].starts_with(x)).map(|p| p as i64 + 1).unwrap_or(2));
            total = Some(((n * 60 + g.get(2).and_then(|x| x.as_str().parse::<i64>().ok()).unwrap_or(0)) * 1000, g.get(0).unwrap().range()));
        }
    }
    if let Some((ms, r)) = &total {
        let i = c.push(r.clone(), "交付", "duration", "成片时长", format!("{} 秒", ms / 1000)); i.ms = *ms;
        cons.push(Constraint { id: "K-end".into(), kind: "end".into(), label: "成片结束".into(), ms: *ms, locked: true, quote: text[r.clone()].into(), ..Default::default() });
    }
    for (w, name) in [("可灵", "可灵"), ("即梦", "即梦"), ("海螺", "海螺"), ("Seedance", "Seedance"), ("HappyWan", "HappyWan"), ("Vidu", "Vidu"), ("Sora", "Sora"), ("Veo", "Veo")] {
        if let Some(p) = m.rfind(w) { c.push(p..p + w.len(), "交付", "platform", "目标工具", name).suggest = "只表示稿件给谁用，不会提交视频任务".into(); }
    }
    if let Some(p) = m.rfind("提示词").or_else(|| m.rfind("分镜稿")).or_else(|| m.rfind("镜头稿")) { c.push(p..p + 9, "交付", "output", "交付内容", "只要文字镜头稿"); }
    if let Some(p) = m.find("时间轴") { c.push(p..p + 9, "交付", "timed", "稿件格式", "按时间轴列出镜头"); }

    // ---- 画面参考 ----
    for (w, medium, style, name) in [("国漫", "2d", "xianxia", "国漫仙侠"), ("仙侠", "2d", "xianxia", "国漫仙侠"), ("二次元", "2d", "battle", "2D 高速战斗动画"), ("赛璐璐", "2d", "cel", "2D 赛璐璐"), ("水墨", "2d", "ink", "高饱和水墨"), ("写实", "live", "hollywood", "真人写实"), ("港风", "live", "hkneon", "港风霓虹"), ("3D", "3d", "guoman3d", "3D 国漫")] {
        if let Some(p) = m.find(w) {
            if c.out.iter().any(|i| i.key == "style") { break }
            let s = m[..p].rfind(['，', '。', '\n']).map(|i| i + if m[i..].starts_with('\n') { 1 } else { 3 }).unwrap_or(0);
            let e = m[p..].find(['，', '。', '\n']).map(|i| p + i).unwrap_or(m.len());
            let i = c.push(s..e, "画面", "style", "画面参考", name);
            i.suggest = format!("{medium}/{style}"); i.question = "先按这个画法处理，可以吗？".into(); i.options = vec!["可以".into(), "我自己选画风".into()];
            break;
        }
    }
    // 上面那几个词没点到时，再按首页一句话认画风的那张表找一遍（赛博、治愈、胶片、好莱坞……）
    if !c.out.iter().any(|i| i.key == "style") && let Some((p, w, id)) = crate::story::style_word(&m) {
        let it = crate::lexicon::item("styles", id); let medium = it["mediums"][0].as_str().unwrap_or("").to_string();
        if !medium.is_empty() {
            let s = m[..p].rfind(['，', '。', '\n']).map(|i| i + if m[i..].starts_with('\n') { 1 } else { 3 }).unwrap_or(0); let e = m[p..].find(['，', '。', '\n']).map(|i| p + i).unwrap_or(m.len());
            let i = c.push(s..e, "画面", "style", "画面参考", it["name"].as_str().unwrap_or(w));
            i.suggest = format!("{medium}/{id}"); i.question = "先按这个画法处理，可以吗？".into(); i.options = vec!["可以".into(), "我自己选画风".into()];
        }
    }
    // ---- 画幅：竖屏、横屏、方形 ----
    if let Some((r, a)) = crate::story::aspect_word(&m) { let i = c.push(r, "交付", "aspect", "画幅", format!("{} {a}", match a { "9:16" => "竖屏", "1:1" => "方形", _ => "横屏" })); i.suggest = a.into(); }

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
    for s in SCALE.captures_iter(&m) {
        let g = s.get(0).unwrap(); let who = speaker(&m, g.start(), "");
        let i = c.push(g.range(), "站位", "scale", "画面比例", s[1].replace(' ', "")); i.actor = who;
        i.question = format!("“{}”按什么量？", text[g.range()].trim()); i.options = vec!["按画面高度".into(), "按画面面积".into(), "稍后确认".into()]; i.suggest = "按画面高度".into();
    }

    // ---- 台词：只认前面有“喊/说”的引号 ----
    let mut last = String::new();
    for q in QUOTED.captures_iter(text) {
        let g = q.get(0).unwrap();
        if !SAY.is_match(&m[..g.start()]) { continue }
        let who = speaker(&m, g.start(), "");
        let i = c.push(g.range(), "台词", "line", &if who.is_empty() { "台词".into() } else { format!("{who} 的台词") }, &q[1]);
        // 没写“角色 X”时：引号前写了名字就把名字放在第一个，由用户点一下确认；台词本身不动
        if who.is_empty() { i.question = "这句是谁说的？".into(); i.options = sayer(&m[..g.start()]).into_iter().chain(roles.keys().cloned()).chain(["旁白".into()]).collect() }
        i.actor = who;
    }

    // ---- 特效归属 ----
    let mut seen = BTreeSet::new();
    for cl in clauses(&m) {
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

    // ---- 动作顺序与时间约束 ----
    last.clear();
    let mut n = 0;
    for cl in clauses(&m) {
        for part in split_steps(&m, cl) {
            let s = &m[part.clone()];
            let subject = ROLE.captures(s).map(|r| r[1].to_uppercase());
            if let Some(a) = &subject { last = a.clone() }
            if !ACT.is_match(s) || roles.is_empty() { continue }
            if total.as_ref().is_some_and(|(_, r)| part.contains(&r.start)) && !s.contains("然后") && ROLE.find(s).is_none() { continue }
            let target = ROLE.captures_iter(s).skip(1).map(|r| r[1].to_uppercase()).find(|x| Some(x) != subject.as_ref()).unwrap_or_default();
            // 一句里先躲后中，以最后发生的为准；打在地面或空处不算命中
            let end = |r: &Regex| r.find_iter(s).filter(|x| !s[x.end()..].starts_with(['地', '空', '岩'])).map(|x| x.start() + 1).last().unwrap_or(0);
            let (miss, block, hit) = (end(&MISS), end(&BLOCK), end(&HIT));
            let result = if hit > miss && hit > block { "命中" } else if miss > 0 { if s.contains("地面") || s.contains("空地") { "未命中，击中地面" } else { "躲开，未命中" } } else if block > 0 { "被挡下" } else { "" };
            n += 1;
            let len = s.chars().count() as i64;
            let mut e = Event { id: format!("E{n:02}"), actor: if s.contains("双方") || s.contains("两人") || s.contains("来回") { "双方".into() } else { subject.unwrap_or_else(|| last.clone()) }, target, text: text[part.clone()].trim_matches(|c: char| c.is_whitespace() || "，、,".contains(c)).to_string(), result: result.into(), at_ms: -1, est_ms: (len * 120).clamp(1500, 5000) / 500 * 500, quote: text[part.clone()].trim().to_string(), ..Default::default() };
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
    c.out.sort_by_key(|i| (i.status == "confirmed", i.start));
    Parsed { items: c.out, events, constraints: cons }
}
/// 一句话里“然后/接着/随后”以及换了主语的逗号处再切开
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
    if status == "rejected" && it.key == "line" { let from = format!("paste:{}", it.id); d.lines.retain(|l| l.from != from) }
    if status != "confirmed" { return Ok(()) }
    if it.value == "稍后确认" { d.parse[i].status = "suggested".into(); return Ok(()) }
    fn actor<'a>(d: &'a mut Doc, k: &str) -> &'a mut Actor {
        // “角色 A”这种代号记成“角色A”；原文里写了名字的就用名字
        let name = if k.len() == 1 && k.chars().all(|c| c.is_ascii_alphabetic()) { format!("角色{k}") } else { k.to_string() };
        if let Some(p) = d.actors.iter().position(|a| a.name == name || a.name == k) { return &mut d.actors[p] }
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
            else if !d.lines.iter().any(|l| l.actor_id == aid && l.text == it.value) { d.lines.push(Line { id, actor_id: aid, text: it.value, locked: true, end_ms: 2000, speed: "natural".into(), from, ..Default::default() }) }
        }
        "weapon_conflict" => {
            let (keep, w) = (it.value == "不换武器", actor(d, &it.actor).weapon.clone());
            for e in d.events.iter_mut().filter(|e| e.quote.contains(&it.quote)) {
                if keep { e.text = e.text.replace(&it.quote, &format!("弧形{}气", w.chars().last().unwrap_or('剑'))) } else { e.text = format!("{}（换成{}）", e.text, it.quote.chars().next().unwrap_or('刀')) }
            }
        }
        "hands" => { let v = it.value; let a = actor(d, &it.actor); a.ability = format!("{}时{}{v}", it.quote, a.weapon); }
        _ => {}
    }
    Ok(())
}
pub fn next_id<'a>(ids: impl Iterator<Item = &'a str>, p: &str) -> String {
    format!("{p}{:02}", ids.filter_map(|i| i.strip_prefix(p)?.parse::<u32>().ok()).max().unwrap_or(0) + 1)
}

/// 从日常叙述里记下人物、地点、天气等（右侧“已记下的内容”）
pub fn facts(text: &str) -> Vec<(String, String, String)> {
    let mut out: Vec<(String, String, String)> = vec![];
    let sent = |p: usize| { let s = text[..p].rfind(['。', '，', '！', '？', '\n']).map(|i| i + text[i..].chars().next().unwrap().len_utf8()).unwrap_or(0); let e = text[p..].find(['。', '，', '！', '？', '\n']).map(|i| p + i).unwrap_or(text.len()); text[s..e].trim().to_string() };
    let people: Vec<(&str, usize)> = ["妹妹", "哥哥", "姐姐", "弟弟", "父亲", "爸爸", "母亲", "妈妈", "爷爷", "奶奶", "外婆", "外公", "老师", "师傅", "朋友", "同事", "女儿", "儿子", "妻子", "丈夫", "男友", "女友", "老板", "邻居"].into_iter().filter_map(|w| text.find(w).map(|p| (w, p))).collect();
    // 称呼、职业和动物，以及“叫某某”“小某”“老某”这样的名字，按出现的先后记
    let mut names: Vec<(usize, String)> = people.iter().map(|x| (x.1, x.0.to_string())).collect();
    for r in [&*NAMED, &*NICK, &*WHO] { for c in r.captures_iter(text) { let m = c.get(1).unwrap(); let n = m.as_str().to_string(); if !names.iter().any(|x| x.1.contains(&n) || n.contains(&x.1) || (x.0 < m.end() && m.start() < x.0 + x.1.len())) { names.push((m.start(), n)) } } }
    for c in FULL.captures_iter(text) { let m = c.get(1).unwrap(); let n = m.as_str().to_string(); if !NOT_NAME.iter().any(|x| n.starts_with(x)) && !names.iter().any(|x| x.1.contains(&n) || n.contains(&x.1) || (x.0 < m.end() && m.start() < x.0 + x.1.len())) { names.push((m.start(), n)) } }
    // “他叫老周，是个修相机的师傅”：这里的“师傅”说的是老周这个人，不是另一个人。同一句里已经有名字时，“是个……的某某”里的称呼不另算一个人
    let said_of = |p: usize| { let s = text[..p].rfind(['。', '！', '？', '\n']).map(|i| i + text[i..].chars().next().unwrap().len_utf8()).unwrap_or(0); let e = text[p..].find(['。', '！', '？', '\n']).map(|i| p + i).unwrap_or(text.len()); (s, e) };
    let roles: Vec<(usize, String)> = names.iter().filter(|(p, n)| { let (s, e) = said_of(*p); IS_A.is_match(&text[s..*p]) && names.iter().any(|(q, m)| m != n && *q >= s && *q < e && !IS_A.is_match(&text[s..*q])) }).cloned().collect();
    names.retain(|x| !roles.contains(x));
    names.sort(); names.truncate(6);
    if !names.is_empty() {
        let at = names[0].0; let mut names: Vec<String> = names.into_iter().map(|x| x.1).collect();
        if text.contains('我') { names.insert(0, "我".into()) }
        out.push(("人物".into(), names.join("和"), sent(at)));
    }
    for (label, words) in [
        ("地点", vec![("码头", "码头"), ("渡口", "渡口"), ("车站", "车站"), ("机场", "机场"), ("医院", "医院"), ("学校", "学校"), ("教室", "教室"), ("面馆", "面馆"), ("店里", "店里"), ("厨房", "厨房"), ("老家", "老家"), ("村", "村里"), ("巷", "巷子"), ("海边", "海边"), ("山上", "山上"), ("办公室", "办公室"), ("公园", "公园"), ("天台", "天台")]),
        ("天气", vec![("暴雨", "暴雨"), ("雨特别大", "大雨"), ("大雨", "大雨"), ("小雨", "小雨"), ("细雨", "小雨"), ("下雨", "下雨"), ("冒雨", "下雨"), ("雨夜", "下雨"), ("雨天", "下雨"), ("雨里", "下雨"), ("雨中", "下雨"), ("雪", "下雪"), ("雾", "有雾"), ("晴", "晴天"), ("刮风", "刮风")]),
        ("时间", vec![("清晨", "清晨"), ("早上", "早上"), ("中午", "中午"), ("下午", "下午"), ("傍晚", "傍晚"), ("黄昏", "黄昏"), ("晚上", "晚上"), ("今晚", "晚上"), ("深夜", "深夜"), ("半夜", "深夜"), ("雨夜", "晚上"), ("夜里", "晚上")]),
        ("结局", vec![("还在等", "重逢"), ("重逢", "重逢"), ("见上一面", "见面"), ("没能道别", "没能道别"), ("错过", "错过"), ("和好", "和好"), ("松一口气", "松了一口气")]),
    ] { if let Some((v, p)) = words.iter().filter_map(|(w, v)| text.find(w).map(|p| (*v, p))).next() { out.push((label.into(), v.into(), sent(p))) } }
    if !out.iter().any(|x| x.0 == "地点") { if let Some(m) = AT.captures(text).and_then(|c| c.get(1)) { let i = out.iter().position(|x| x.0 != "人物").unwrap_or(out.len()); out.insert(i, ("地点".into(), m.as_str().into(), sent(m.start()))) } }
    out
}

/// 对话的下一步：按片种的提问清单，只问还缺的
pub fn next_question(d: &Doc) -> Option<Value> {
    let t = lexicon::item("types", &d.video_type);
    let form = d.form.get(&d.video_type);
    t["fields"].as_array()?.iter().find(|f| {
        let k = f["k"].as_str().unwrap_or("");
        f["when"].as_str().is_none_or(|w| d.checks.get(&d.video_type).is_some_and(|c| c.iter().any(|x| x == w))) && form.and_then(|m| m.get(k)).is_none_or(|v| v.is_empty()) && !d.chat.iter().any(|m| m.key == format!("skip:{k}")) && !(k == "topic" && form.and_then(|m| m.get("script")).is_some_and(|v| !v.trim().is_empty())) // 已经有整篇稿子，就不再问讲什么
    }).map(|f| json!({"key": f["k"], "text": f["q"], "optional": f["opt"] == true, "options": options_for(d, f["k"].as_str().unwrap_or(""))}))
}
fn options_for(d: &Doc, k: &str) -> Vec<String> {
    let who = d.facts.iter().find(|f| f.label == "人物").map(|f| f.value.split('和').next_back().unwrap_or("对方").to_string()).unwrap_or_else(|| "对方".into());
    match k {
        "ending" => vec![format!("{who}还在等我"), "没能道别".into(), "多年后再相见".into()],
        "obstacle" => vec!["时间来不及了".into(), "说不出口的误会".into(), "天气和路况".into()],
        "goal" => vec![format!("见{who}一面"), "把一句话说出口".into(), "完成一个约定".into()],
        _ => vec![],
    }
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
        let lines: Vec<ParseItem> = d.parse.iter().filter(|i| i.key == "line").cloned().collect(); assert_eq!(lines.len(), 2);
        // 引号前写了名字：名字排在第一个，旁白在后；只写了“她”的那句只给旁白
        assert_eq!(lines[0].options, ["老周", "旁白"]); assert_eq!(lines[1].options, ["旁白"]);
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
