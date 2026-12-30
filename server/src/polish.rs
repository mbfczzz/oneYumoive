//! 新手版：确认生成以后、交给视频模型之前，先请文本模型把用户随手写的改写成拍得好的提示词。
//! 用户看不到这一步，接口上也只给他看他自己写的（jobs::own_words）；后台的生成记录里看得到改成了什么。没改成就照他写的拼好的那份拍，不耽误，也不多收积分。
use crate::jobs::{No, Seg};
use crate::{app::*, doc::Doc, relay, who};
use regex::Regex;
use rusqlite::params;
use serde_json::{Value, json};
use std::sync::LazyLock;

/// 怎么改写：写给文本模型的要求
const HOW: &str = include_str!("../data/polish.md");
/// 最多等这么久（秒）。拍一条要几分钟，多等这一会儿看不出来；再久就不等了
const WAIT: u64 = if cfg!(test) { 6 } else { 150 };
/// 它说忙、连不上的时候，过一会儿再来问的头一次等多久（毫秒），以后每次加倍
const PAUSE: i64 = if cfg!(test) { 40 } else { 4000 };
/// 说忙的问几次、连不上的问几次，还不行就照他写的拍
const TRIES: (i64, i64) = if cfg!(test) { (2, 2) } else { (6, 12) };
/// 一个人一小时最多请它写这么多次。反复下单又取消，积分全退，文本模型却每次都要钱
const PER_HOUR: usize = 60;

/// 这一段发给视频模型的文字。不用改写的返回空：别的版本、关掉了改写、没改成
pub async fn write(a: &App, r: &Seg) -> Result<Option<String>, No> {
    let e = &r.pl["easy"]; let Some(brief) = e["brief"].as_str() else { return Ok(None) };
    // 被“太忙”挡回来、服务重启过的，用已经改好的那一份：同一单换了内容再交，模型服务不认
    let was = &r.pl["wrote"]; if !was.is_null() { return Ok(sent(e, was)) }
    let (l, c) = relay::shelf(a).await; let Some(model) = (if e["phone"] == true { relay::polisher_filed(&c, &l) } else { relay::polisher(&c, &l) }) else { return Ok(None) }; let n = r.pl["asked"].as_i64().unwrap_or(0);
    let got = if n == 0 && relay::often(&format!("polish {}", r.user), PER_HOUR) { Err("这一小时请它写得太多了".into()) } else { relay::write(a, &model, &r.user, (&r.project, "润色提示词"), HOW, brief, (&format!("txt-{}", r.id), n), WAIT).await.and_then(|v| tidy(e, v["prompt"].as_str().unwrap_or(""))) };
    // 它说忙、连不上：什么都没扣，过一会儿再来问。问了几次还这样，照他写的拍
    if let Err(why) = &got && (relay::busy(why) || relay::down(why)) && n < if relay::down(why) { TRIES.1 } else { TRIES.0 } { keep(a, r, "$.asked", &json!(n + 1))?; return Err(No::Later((PAUSE << n.min(4)).min(60_000))) }
    let wrote = match got { Ok(t) => json!({"by": model, "text": t}), Err(why) => { tracing::warn!("提示词没有改写成，照原样拍：{why}"); json!({"by": model, "no": why}) } };
    keep(a, r, "$.wrote", &wrote)?; Ok(sent(e, &wrote))
}
/// 记在这一单上。存不上就过一会儿再来：没存就发出去，重来的时候对不上
fn keep(a: &App, r: &Seg, at: &str, v: &Value) -> Result<(), No> { a.db().execute("UPDATE segments SET payload=json_set(payload,?,json(?)) WHERE id=?", params![at, v.to_string(), r.id]).map(|_| ()).map_err(|e| { tracing::warn!("改写好的提示词没有存上：{e}"); No::Later(5000) }) }
/// 前面接上每张参考图是谁
fn sent(e: &Value, wrote: &Value) -> Option<String> { wrote["text"].as_str().map(|t| format!("{}{t}", e["intro"].as_str().unwrap_or(""))) }

/// 只留字：标点、空格、引号写法不一样的，也算原话
fn bare(t: &str) -> String { t.chars().filter(|c| c.is_alphanumeric()).collect() }
static ASIDE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"[（(][^（）()]*[）)]").unwrap());
static SAID: LazyLock<Regex> = LazyLock::new(|| Regex::new("[“\"「『]([^“”\"「」『』]+)[”\"」』]").unwrap());
/// 引号里的话
pub fn quoted(t: &str) -> Vec<&str> { SAID.captures_iter(t).map(|c| c.get(1).unwrap().as_str()).collect() }
/// 一行台词从第一个冒号断开：[前面写的“谁”, 说的话]。括号里的语气不念，去掉。没有冒号、前面是一整句话的，都算说的话；“8:30”是钟点，不在那里断
pub fn cut(line: &str) -> (String, String) {
    let t = ASIDE.replace_all(line, ""); let t = strip(&t); let all = (String::new(), t.to_string()); let Some((i, c)) = t.char_indices().find(|(i, c)| *c == '：' || *c == ':' && !(t[..*i].ends_with(|x: char| x.is_ascii_digit()) && t[i + 1..].chars().take(2).filter(char::is_ascii_digit).count() == 2)) else { return all };
    let (a, z) = (t[..i].trim(), strip(&t[i + c.len_utf8()..])); let n = a.chars().count(); if n == 0 || n > 30 || bare(z).is_empty() || a.contains(['。', '！', '？', '!', '?', '；', ';', '“', '”', '"']) || (n > 20 || a.contains(['，', ','])) && !VERB.is_match(a) { all } else { (a.into(), z.into()) }
}
fn strip(t: &str) -> &str { t.trim().trim_matches(['“', '”', '"']).trim() }
/// 怎么说的：最后那个动词；中间从哪里开始写他在做什么、什么样子、对谁说。从那里往后都不是名字
static VERB: LazyLock<Regex> = LazyLock::new(|| Regex::new("(?:说道|说|问道|问|喊道|喊|叫道|叫|回答|回道|答道|答|笑道|吼道|吼|骂道|骂|嘀咕|道)$").unwrap());
static ACT: LazyLock<Regex> = LazyLock::new(|| Regex::new("[，,]|大[喊叫吼声哭笑]|[小低轻高厉柔悄沉]声|哭[喊着道]|笑[着道了]|[冷苦微狂坏憨]笑|怒[吼喝道斥骂]|惊[呼叫]|尖叫|[反追质]问|回[道答]|开口|喃喃|自言自语|嘟囔|嘀咕|叹[气了息]|哽咽|抽泣|冷冷|淡淡|轻轻|慢慢|缓缓|默默|静静|悄悄|狠狠|生气|愤怒|[着焦]急|温柔|激动|平静|严肃|兴奋|惊讶|害怕|紧张|得意|难过|开心|高兴|不耐烦|疑惑|委屈|压低|提高|[突忽]然|接着|继续|然后|[转回]过?[身头]|抬起?头|低[下着头]|摇摇?头|点点?头|[走跑冲][过上近到进向来]|站起|坐[下起]|蹲下|指着|拉[住着]|推开|抱[住着]|握着|[看望盯瞪][着了向]|举[杯起着]|挥手|拿[起着出]|放下|心[想里]|内心|打电话|对着|画外音|独白|语音|一边|边[走跑]|[红板皱咬喘]着|喘气|咳[嗽了]|打断|插话|补充|解释|提醒|命令|恳求|安慰|[对跟向朝冲]着?.{1,8}(?:说|喊|问|道|叫|吼|骂|笑|招手|挥手)").unwrap());
/// 冒号前面的小标题，不是人：第一点、其次、重点、现价、地址、方法二
static TOPIC: LazyLock<Regex> = LazyLock::new(|| Regex::new("^(?:第?[一二三四五六七八九十百两\\d]+(?:[点步条招项个件次种章集幕场镜名位天年关句]|部分|阶段)?|其[一二三四五]|首先|其次|再次|再者|然后|最后|另外|还有|此外|总之|总结|结[论果局尾束]|答案|注[意释]?(?:事项)?|(?:温馨|友情)?提[示醒]|做法|[现原售特票]价|价[格钱]|活动价|到手价|优惠|福利|人均|地[址点]|位置|店名|电话|微信|短信|(?:营业|出发|到店)?时间|日期|标题|题目|主题|片名|剧名|剧情|故事|人物|角色|字幕|配乐|(?:背景)?音乐|音效|声音|背景|备注|说明|动作|表情|开场|开头|台词|对白|口号|比如|例如|记住|真相|事实|关键|好处|坏处|特点|材[料质]|食材|配料|容量|保温(?:效果)?|适合|口[味感令]|环境|分量|服务|尺寸|颜色|重量|型号|品牌|产地|成分|功效|规格|包装|保质期|赠品|库存|链接|房租|押金|水电费|月薪|工资|门票|路线|交通|停车|招牌|推荐|必点|避雷|套餐|规矩|条件|目标|密码|暗号|[冠亚季]军|消息|线索|气温|温度|天气|坐标|代价|愿望|梦想|倒计时|[早午晚]饭|歌词|(?:错误|正确)(?:做法|答案|示范)?|tips?|note|ps|ok)$|^(?:方法|误区|技巧|步骤|理由|原因|重点|要点|亮点|卖点|优点|缺点|坑|错误|建议|方案|选项|问题|规则|秘诀|妙招|要求|阶段|部分|环节|镜头?|场景?|画面|分镜|情况|例子|案例)\\s*[一二三四五六七八九十\\d]*$").unwrap());
/// 不是谁在说，是一句话的开头：俗话说、妈妈常说、老实说、结果是、墙上写着、第二天早上
static PHRASE: LazyLock<Regex> = LazyLock::new(|| Regex::new("^(?:[俗老古]话|常言|古[人语]|谚语|书上|网上|老实|坦[白率]|(?:说)?实话|说真的|说白了|换句话|一句话|简单|总的来|严格来|一般来|听|据|传|人们|都|请|想|敢|别|我[想要]|我只想)(?:说|讲|道|云|问)?$|(?:常|总|老|曾|经常|总是|以前|告诉我|写)(?:说|讲|问|道)?$|.(?:是|来了|如下|在于|一点|一个|一次|一件事|一句话?|的话|这样|建议|记得|就是|只有|知道|明白|发现|觉得|写着|显示|通知|公告|时候|之[前后]|以后|[早晚]上|[清早]晨|[上中下]午|傍晚|夜里|半夜|凌晨|[当那今明昨]天|后来|从前|[年天月周时钟]后)$").unwrap());
/// 旁白在说
pub const NARRATOR: &str = "旁白";
/// 平常的称呼，名字表里没有的
const FOLK: &[&str] = &["前台", "中介", "太监", "小二", "地主", "下属", "外甥", "后妈", "后爸", "太太", "对手", "路人", "老外", "外国人", "前任", "被告", "原告", "主播", "嘉宾", "主持人", "博主", "粉丝", "网友", "买家", "卖家", "客户", "客人", "顾客", "店员", "销售", "导购", "皇上", "皇后", "太后", "太子", "陛下", "殿下", "娘娘", "孩子们", "同学们", "学生们"];
/// 一行台词。lead 是照他写的“谁：”；who 是哪个人，旁白是“旁白”，看得出有人在说、叫不出名字的空着；words 是说的话
#[derive(Debug, Clone, PartialEq)]
pub struct Line { pub lead: String, pub who: String, pub words: String }
/// 冒号前面写的是谁，升档时用。片子里的人、“人物 2”、旁白打头的一定算，后面写他在做什么都行；别的看是哪种视频：故事片里短短几个字、又不是小标题的，就是人；带货、探店里得是个称呼；口播只有一个人说话，都算要说的话。不是人的回 None
fn caller(lead: &str, d: &Doc) -> Option<String> {
    // “人物2”“人物二”和页面上的“人物 2”是同一个
    static NTH: LazyLock<Regex> = LazyLock::new(|| Regex::new("^人物\\s*(\\d{1,2}|[一二三四五六])").unwrap()); let x = NTH.replace(lead, |c: &regex::Captures| format!("人物 {}", "一二三四五六".chars().position(|n| c[1].starts_with(n)).map_or(c[1].to_string(), |i| (i + 1).to_string()))).into_owned();
    // 开头正好是他：“小满妈妈”“小满的朋友”“人物 12”是另一个
    let led = |n: &str| x.strip_prefix(n).is_some_and(|r| !(r.starts_with(|c: char| c.is_ascii_digit()) && n.ends_with(|c: char| c.is_ascii_digit()))) && { let r = x[n.len()..].trim_start(); !r.starts_with(['的', '们', '家']) && !(r.starts_with(['妈', '爸', '爷', '奶', '哥', '姐', '弟', '妹']) || who::title(r)) };
    if ["旁白", "画外音", "解说", "独白", "内心独白", "心声"].iter().any(|w| led(w)) || ["vo", "os"].iter().any(|w| x.eq_ignore_ascii_case(w)) { return Some(NARRATOR.into()) }
    let mut own: Vec<&str> = d.actors.iter().map(|a| a.name.trim()).filter(|n| !n.is_empty()).collect(); own.sort_by_key(|n| std::cmp::Reverse(n.len())); if let Some(n) = own.into_iter().find(|n| led(n)) { return Some(n.into()) } if let Some(m) = NTH.find(&x) { return Some(m.as_str().trim().into()) }
    // 去掉他在做什么、怎么说的，剩下的是名字。“叶问”的“问”是名字里的
    let says = VERB.is_match(&x); let acts = ACT.find_iter(&x).map(|m| m.start()).find(|i| *i > 0); let one = |b: &str| b.chars().count() == 1 && b.contains(|c: char| c.is_ascii_alphabetic() || "男女甲乙丙丁戊己庚辛父母子妻夫妈爸哥姐弟妹爷奶叔姨公婆".contains(c)); let person = |b: &str| one(b) || who::title(b) || who::folk(b) || FOLK.iter().any(|w| b.ends_with(w));
    let mut base = x[..acts.unwrap_or(x.len())].trim().to_string(); if acts.is_none() { base = VERB.replace(&base, "").trim().into() } if base.chars().count() < 2 && !one(&base) && !["我", "他", "她", "它"].contains(&base.as_str()) && x.chars().count() <= 4 { base.clone_from(&x) }
    // “小满和外婆”：两个人一起说，记在前面那个名下
    static BOTH: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^(.{1,6}?)\s*(?:、|和|与|跟|&|\+)\s*(.{1,6})$").unwrap()); if let Some(a) = BOTH.captures(&base).map(|c| c[1].to_string()).filter(|a| person(a) || who::namelike(a) || who::can_name(a)) { base = a }
    let n = base.chars().count(); let has = |l: &[&str]| l.iter().any(|w| base.contains(w)); let often = || d.talk.text.lines().filter(|l| cut(l).0.starts_with(&base)).count() > 1; let likely = who::namelike(&base) && !who::common(&base); if n == 0 { return None }
    if d.video_type == "talk" { return if ["我", "本人", "主播", "主持人", "博主", "达人"].contains(&base.as_str()) { Some(String::new()) } else { (likely && often() && !TOPIC.is_match(&base.to_lowercase())).then_some(base) } }
    if ["问", "答"].contains(&x.as_str()) { return Some(String::new()) } if PHRASE.is_match(&x) || TOPIC.is_match(&base.to_lowercase()) || ["你", "您", "咱", "我们"].iter().any(|w| x.contains(w)) { return None }
    if ["大家", "所有人", "众人", "全体", "全场", "一起", "合", "对方", "对面", "某人"].contains(&base.as_str()) || base.ends_with("有人") || has(&["电话那头", "电话里", "手机里", "广播", "收音机", "对讲机", "电视里"]) { return Some(String::new()) } if base.starts_with(['我', '他', '她', '它']) { return (n == 1 || says || acts.is_some()).then(String::new) }
    // 男1、路人甲、黑衣人 2
    static COUNTED: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^(.{1,6}?)\s*[0-9A-Za-z一二三四五六甲乙丙丁]$").unwrap()); let shop = ["commerce", "visit"].contains(&d.video_type.as_str());
    if person(&base) || COUNTED.captures(&base).is_some_and(|c| !shop || person(&c[1])) { return Some(if n <= 10 { base } else { String::new() }) } if n > 8 { return None } if shop { return (likely && (d.ask.contains(&base) || often())).then_some(base) } (n > 1).then_some(base)
}
/// 一行台词拆开：谁说的、说什么
pub fn speaker(line: &str, d: &Doc) -> Line { let (lead, words) = cut(line); if !lead.is_empty() { if let Some(who) = caller(&lead, d) { return Line { lead, who, words } } return Line { lead: String::new(), who: String::new(), words: strip(&ASIDE.replace_all(line, "")).into() } } Line { lead, who: String::new(), words } }
/// 改写好的文字里说了哪些话：连起来的一整串，和一小截一小截的
struct Said { all: String, each: std::collections::HashSet<String>, loose: bool }
impl Said {
    /// 台词都在引号里；一对引号都没有的，拿全文去对
    fn new(t: &str) -> Self { let q = quoted(t); let l = if q.is_empty() { vec![t] } else { q.clone() }; Self { all: l.iter().map(|x| bare(x)).collect(), each: l.iter().flat_map(|x| x.split(|c: char| !c.is_alphanumeric())).filter(|x| !x.is_empty()).map(String::from).collect(), loose: q.is_empty() } }
    /// 两三个字的（“走！”），要正好有这一截才算
    fn has(&self, s: &str) -> bool { if s.chars().count() < 4 && !self.loose { self.each.contains(s) } else { self.all.contains(s) } }
}
/// 这一行台词里，哪几截没有写进去。who 是冒号前面那一截（谁说的，或者一个小标题），不管写没写进去都不往回补，不然会让人把“大喊”两个字念出来。粘进来的常常是一整段，没有句号，改写时分给了几个镜头：按标点、空格断开，一截一截地对，只补找不到的
fn absent(said: &Said, who: &str, words: &str) -> Option<String> {
    let whole = bare(words); if whole.is_empty() || whole.chars().count() > 3 && said.all.contains(&whole) || !who.is_empty() && said.all.contains(&(bare(who) + &whole)) { return None }
    // [这一截, 后面跟着的标点]
    let mut l: Vec<(String, String)> = vec![]; for c in words.chars() { if c.is_alphanumeric() { match l.last_mut() { Some(x) if x.1.is_empty() => x.0.push(c), _ => l.push((c.into(), String::new())) } } else if let Some(x) = l.last_mut() { x.1.push(c) } }
    let mut miss: Vec<bool> = l.iter().map(|x| !said.has(&x.0)).collect();
    // “老板 多放辣不”：没打冒号，前面是说话的人
    if who.is_empty() && l.len() > 1 && miss[0] && miss[1..].iter().all(|x| !x) && l[0].1.trim().is_empty() && l[0].0.chars().count() <= 8 { miss[0] = false }
    let mut o = String::new(); for (k, x) in l.iter().enumerate().filter(|x| miss[x.0]) { o += &x.0; o += if x.1.trim().is_empty() && l.get(k + 1).is_some() && miss.get(k + 1) != Some(&true) { "，" } else { &x.1 } }
    (!o.is_empty()).then(|| if who.is_empty() { o } else { format!("{who}：{o}") })
}
/// 改写的结果能不能用。台词漏了的补在后面；多出来的参考图编号去掉；太短、太长、没有分镜头的（多半是不肯写，回了句别的）不用
fn tidy(e: &Value, t: &str) -> Result<String, String> {
    let mut t = t.trim().to_string(); let n = t.chars().count(); if n < 30 { return Err("改写出来的太短".into()) } if !t.contains("镜头") { return Err("改写出来的不是提示词".into()) }
    let pics = e["intro"].as_str().unwrap_or("").matches("张参考图 @图").count(); static AT: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"@图\s*(\d+)").unwrap()); t = AT.replace_all(&t, |c: &regex::Captures| if c[1].parse::<usize>().is_ok_and(|k| (1..=pics).contains(&k)) { format!("@图{}", &c[1]) } else { String::new() }).into_owned();
    let said = Said::new(&t);
    let miss: Vec<String> = e["lines"].as_array().into_iter().flatten().filter_map(|l| absent(&said, l[0].as_str()?, l[1].as_str()?)).collect(); if !miss.is_empty() { t += &format!("\n台词照原样说，一个字不改：\n{}", miss.join("\n")) }
    // 说好最多写多少字的，多出三分之一以上就是没照着写：有的模型收不下
    let n = t.chars().count(); let most = e["most"].as_u64().unwrap_or(u64::MAX / 2) as usize; let max = e["max"].as_u64().unwrap_or(20_000) as usize; if n > most + most / 3 || n + e["intro"].as_str().unwrap_or("").chars().count() > max { return Err("改写出来的太长".into()) } Ok(t)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn film(k: &str, who: &[&str], ask: &str, l: &str) -> Doc { Doc { video_type: k.into(), ask: ask.into(), talk: crate::doc::Talk { on: true, text: l.into() }, actors: who.iter().map(|n| crate::doc::Actor { id: n.to_string(), name: n.to_string(), ..Default::default() }).collect(), ..Doc::blank() } }
    /// 台词只出现一遍：一整段分在几个镜头里的、带语气的、说话人写得长的，都认得出已经在了；真漏了哪句才补哪句
    #[test] fn every_line_is_said_once() {
        let e = |l: &[&str]| json!({"intro": "", "lines": l.iter().map(|x| cut(x)).collect::<Vec<_>>(), "most": 400, "max": 2000}); let body = |q: &str| format!("真人实拍的电影画面。两个人站在桥上。\n场景：傍晚，桥上有风，光从左边来。\n{q}\n声音：风声。\n画面干净，没有字幕、水印和标志。");
        let same = |l: &[&str], q: &str| { let t = body(q); assert_eq!(tidy(&e(l), &t).unwrap(), t, "{l:?}") };
        same(&["大家好，今天讲三个办法。第一，先看合同。第二，水电费算清楚。"], "镜头1，0-3秒：他说：“大家好，今天讲三个办法。”\n镜头2，3-9秒：他说：“第一，先看合同。第二，水电费算清楚。”");
        same(&["人物 1（很生气地）：你走不掉了。"], "镜头1，0-3秒：黑衣人生气地说：“你走不掉了。”"); same(&["人物 1：你终于来了（笑）"], "镜头1，0-3秒：黑衣人笑着说：“你终于来了”"); same(&["穿黑衣服的男人冷冷地说：你走不掉了。"], "镜头1，0-3秒：黑衣人说：「你走不掉了」"); same(&["老板：多放辣不？", "短发女生：多放！"], "镜头1，0-3秒：老板问：“多放辣不？”\n镜头2，3-5秒：短发女生说：“多放！”"); same(&["12:30 开门"], "镜头1，0-3秒：他说：“12:30 开门”");
        // 没有句号的一整段、没标点的、空格隔开的、英文的、没写冒号的、说话人里有逗号的、两行并成一句的
        same(&["大家好，今天讲三个办法，第一，先看合同，第二，水电费一定单独算清楚，最后再看一遍"], "镜头1，0-3秒：他说：“大家好，今天讲三个办法。”\n镜头2，3-6秒：他说：“第一，先看合同。第二，水电费一定单独算清楚。”\n镜头3，6-9秒：他说：“最后再看一遍。”"); same(&["你走吧别再回头看我我怕我会舍不得"], "镜头1，0-3秒：他说：“你走吧，别再回头看我，”\n镜头2，3-6秒：他说：“我怕我会舍不得。”"); same(&["今天天气真好 我们去海边吧"], "镜头1，0-3秒：她说：“今天天气真好！”\n镜头2，3-6秒：她说：“我们去海边吧。”"); same(&["老板 多放辣不"], "镜头1，0-3秒：老板问：“多放辣不？”"); same(&["穿黑衣服的男人，冷冷地说：你走不掉了。"], "镜头1，0-3秒：他说：“你走不掉了。”"); same(&["Hello, my friend. Where are you going?"], "镜头1，0-3秒：他用英语说：“Hello, my friend.”\n镜头2，3-6秒：他用英语说：“Where are you going?”"); same(&["快跑！", "别回头！"], "镜头1，0-3秒：他喊：“快跑！别回头！”"); same(&["你好", "我是小周", "现价：99元"], "镜头1，0-3秒：他说：“你好，我是小周。”\n镜头2，3-6秒：他说：“现价99元，买两个更划算！”"); same(&["价格：99 元"], "镜头1，0-3秒：他说：“只要 99 元！”\n镜头2，3-6秒：他说：“99 元，带走。”");
        // 冒号前面那一截不念，也不往回补：他在做什么、对谁说、心里想，都不会被当成漏掉的台词
        for l in ["人物 1 大喊：你走不掉了。", "人物 1 走过来：你走不掉了。", "人物 1 冷笑一声：你走不掉了。", "人物 1 对人物 2 说：你走不掉了。", "人物 1 心想：你走不掉了。", "人物 1、人物 2：你走不掉了。", "男 1：你走不掉了。", "哈利·波特：你走不掉了。", "Mr. Lee：你走不掉了。", "戴着金丝眼镜的前台：你走不掉了。", "第一点：你走不掉了。"] { same(&[l], "镜头1，0-3秒：黑衣人说：“你走不掉了。”") } same(&["人物 1：我们 8:30 出发，别迟到"], "镜头1，0-3秒：黑衣人说：“我们 8:30 出发，别迟到。”");
        // 漏了的：只补漏的那几句，写明谁说的。正文里正好有这几个字，不算说过
        let t = tidy(&e(&["甲：走！", "乙：我不走。你先走。"]), &body("镜头1，0-3秒：甲走向桥头。\n镜头2，3-6秒：乙说：“我不走。”")).unwrap(); assert!(t.ends_with("台词照原样说，一个字不改：\n甲：走！\n乙：你先走。") && t.matches("我不走").count() == 1, "{t}");
        // 说好 400 字，写了 700 字：不用。不肯写的、太短的也不用
        assert_eq!(tidy(&e(&[]), &body(&format!("镜头1，0-3秒：{}", "他走着".repeat(220)))).unwrap_err(), "改写出来的太长"); assert_eq!(tidy(&e(&[]), "镜头1：走").unwrap_err(), "改写出来的太短"); assert!(tidy(&e(&[]), &"抱歉，这个我写不了。".repeat(5)).is_err());
    }
    /// 升档时每句归谁：故事片里冒号前面短短几个字、又不是小标题的就是人，他在做什么、对谁说都去掉；小标题、俗话、一句话说到一半的，整行都是要说的话
    #[test] fn who_says_each_line() {
        let mut bad = vec![]; let mut is = |k: &str, own: &[&str], ask: &str, l: &str, who: &str, words: &str| { let s = speaker(l, &film(k, own, ask, l)); if (s.who.as_str(), s.words.as_str()) != (who, words) { bad.push(format!("{k} {l} → {} / {}", s.who, s.words)) } };
        // 片子里的人打头的，后面写什么动作都是他；“人物 12”“小满妈妈”是另一个
        for a in ["", " 大喊", "大喊", " 怒吼", " 冷冷道", " 叹了口气", " 走过来说", " 转头说", " 对人物 2 说", " 和人物 2", "、人物 2", " 看着人物 2", " 心想", " 内心独白", " 打电话", " 笑", "（很生气地）"] { is("film", &["人物 1", "人物 2"], "", &format!("人物 1{a}：你走不掉了。"), "人物 1", "你走不掉了。") } is("film", &["人物 1"], "", "人物 12：走。", "人物 12", "走。"); is("film", &["小满"], "", "小满妈妈：吃饭了。", "小满妈妈", "吃饭了。"); is("film", &["老板娘"], "", "老板娘大喊：别跑！", "老板娘", "别跑！"); is("film", &["人物 1"], "", "人物 1：我们 8:30 出发", "人物 1", "我们 8:30 出发"); is("film", &[], "", "人物一：你来了。", "人物 1", "你来了。"); is("film", &[], "", "人物2:走", "人物 2", "走");
        // 片子里还没有的人
        for (l, who) in [("小满大喊", "小满"), ("小满哭喊", "小满"), ("小满对外婆说", "小满"), ("小满和外婆", "小满"), ("小满（笑着）", "小满"), ("老板笑着说", "老板"), ("老板问", "老板"), ("短发女生", "短发女生"), ("皮蛋", "皮蛋"), ("叶问", "叶问"), ("林笑笑", "林笑笑"), ("老和尚", "老和尚"), ("张三和李四", "张三"), ("皇上", "皇上"), ("皇后娘娘", "皇后娘娘"), ("小太监", "小太监"), ("店小二", "店小二"), ("王小二", "王小二"), ("妈", "妈"), ("爸", "爸"), ("前台", "前台"), ("中介", "中介"), ("后妈", "后妈"), ("王太太", "王太太"), ("男1", "男1"), ("女 2", "女 2"), ("路人甲", "路人甲"), ("路人A", "路人A"), ("黑衣人1", "黑衣人1"), ("保安1", "保安1"), ("角色1", "角色1"), ("a", "a"), ("孩子们", "孩子们"), ("小猪佩奇", "小猪佩奇"), ("灰太狼", "灰太狼"), ("哈利波特", "哈利波特"), ("上官婉儿", "上官婉儿"), ("隔壁老王", "隔壁老王"), ("Mr. Lee", "Mr. Lee"), ("Anna", "Anna"), ("老外", "老外"), ("被告", "被告"), ("甲", "甲"), ("一号", "一号"), ("老师说", "老师"), ("穿黑衣服的男人，冷冷地说", "穿黑衣服的男人"), ("旁白", "旁白"), ("画外音", "旁白"), ("旁白缓缓说", "旁白"), ("大家", ""), ("所有人", ""), ("他低声说", ""), ("我", ""), ("电话那头", ""), ("穿着黑色长风衣的高个子男人冷冷地说", "")] { is("film", &[], "", &format!("{l}：别出声。"), who, "别出声。") }
        // 不是人
        for l in ["第一点：别出声。", "第一：不许回头。", "方法二：先看合同。", "真相只有一个：凶手就是你！", "我想对你说：别走。", "俗话说：早起的鸟儿有虫吃。", "常言道：远亲不如近邻。", "古人云：三人行必有我师。", "妈妈常说：做人要诚实。", "规矩：先敬长辈。", "条件：你得跟我走。", "密码：三七二十一。", "第一名：张伟。", "倒计时：三，二，一！", "一句话：不行。", "老实说：我不想走。", "换句话说：你被开除了。", "请问：这里是哪里？", "墙上写着：禁止入内。", "第二天早上：雨停了。", "三年后：他回来了。", "他只留下一句话：别找我。", "我这辈子最后悔的一件事：没有早点遇见你。", "你终于来了。", "12:30 开门"] { is("film", &[], "", l, "", l) }
        // 口播只有一个人说话
        for l in ["第一点：签合同之前先问清楚水电费。", "重点来了：千万别交现金。", "顾客：这个贵不贵？", "误区：隔夜水不能喝。", "真相：放一晚没关系。"] { is("talk", &["人物 1"], "", l, "", l) } for l in ["误区：隔夜水不能喝。\n误区：微波炉加热致癌。", "错误做法：先放盐。\n错误做法：开大火。"] { let d = film("talk", &[], "", l); if d.talk.lines().iter().any(|x| speaker(x, &d).words != *x) { is("talk", &[], "", l, "", l) } } is("talk", &["老板娘"], "", "老板娘：欢迎光临。", "老板娘", "欢迎光临。"); is("talk", &[], "", "主播：大家好。", "", "大家好。"); is("talk", &[], "", "旁白：三天以后。", "旁白", "三天以后。");
        // 带货、探店：称呼算人，故事里提到过的“材质”“环境”不算
        const CUP: &str = "一款保温杯，讲清楚材质、容量和保温效果，适合上班族"; for l in ["现价：99元", "地址：幸福路 12 号", "口感：外脆里嫩", "材质：316 不锈钢。", "容量：五百毫升。", "保温：十二小时。", "保温效果：十二小时。", "适合：上班族。", "上班族：人手一个。"] { is("commerce", &[], CUP, l, "", l) } for (l, who) in [("老板", "老板"), ("我", ""), ("顾客", "顾客"), ("前台", "前台"), ("男1", "男1"), ("店小二", "店小二")] { is("visit", &[], "环境、口味和价格", &format!("{l}：现做的。"), who, "现做的。") } is("visit", &[], "阿宽在后厨揉面", "阿宽：现做的。", "阿宽", "现做的。"); is("visit", &[], "看看环境、口味和价格", "环境：很安静。", "", "环境：很安静。");
        assert!(bad.is_empty(), "\n{}", bad.join("\n"));
    }
}
