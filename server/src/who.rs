//! 认人：一段话里有谁、“他”“她”说的是谁、谁只是被提到（照片里的、寄信来的、还没到的）。
//! 规则拿不准的就留空，由检查来问，不替用户猜。
use crate::brief::mask;
use crate::doc::*;
use regex::Regex;
use std::sync::LazyLock;

macro_rules! re { ($n:ident, $s:expr) => { static $n: LazyLock<Regex> = LazyLock::new(|| Regex::new($s).unwrap()); } }

/// 常见的姓：开头碰上，后面接得上就是名字
const SUR: &str = "张王李赵刘陈杨黄周吴徐孙马朱胡林郭何高罗郑梁谢宋唐许邓冯韩曹彭萧蔡潘田董袁余叶蒋杜苏魏程吕丁沈任姚卢姜崔钟谭陆汪范金石廖贾夏韦方白邹孟熊秦邱江尹薛闫雷侯龙史陶黎贺顾毛郝龚邵万钱严武孔汤傅";
/// 也是姓，但更常当普通的字用：要再出现一次，或者写明了“叫”“说”，才算
const RARE: &str = "曾于付段戴向莫乔柳霍裴骆倪岳祝洪鲍樊凌柯宁楚沐颜阮聂殷詹翟邢俞葛季施温童安关章齐梅纪舒欧耿路辛简翁庄容尚";
const TWO: &[&str] = &["欧阳", "上官", "司马", "诸葛", "慕容", "东方", "令狐", "皇甫", "尉迟", "公孙", "夏侯", "南宫", "独孤", "端木", "轩辕", "长孙"];
/// 不会出现在名字里的字
const NOISE: &str = "不没的了着过是在有和跟与给把被让又也都就还很太最再才只已要会能到去来上下里外中前后左右边个些们他她它我你您这那哪什怎么吗呢吧啊呀哦嘛说喊问答从对为以而且但或及其所因虽则矣焉哉得地";
/// 小雨、阿强：跟在“小”“阿”后面的字
const GIVEN: &str = "雨雪云月星玉梅兰竹菊莲红青芳丽娟娜婷静敏燕霞琴慧玲珍英军伟刚勇辉杰涛磊鹏飞龙虎东南北春夏秋冬安宁宇航晨曦诺言夕海山木文天乐欢福贵财旺生根柱雅明华强波浩涵凯超阳洋晴欣怡悦萱萌琪瑶倩雯薇蕾蓉莉莹颖璐娇媛芸茹妍婉岚岩峰斌彬栋樱诗柔优禾满艾亮亚伊佳俊健冰凡凤君哲嘉威娅婧宝宏峻帅康建彤志思恩惠成旭昊昕晓智朵楠榆沫洁淇清澄瀚灿炎珊珠琳瑞瑾璇睿祥秀筱美翠舟芊芝苗苒茉荣葵虹蝶贝轩辰遥钰铭锋雄霖霜露韵顺馨骁默齐";
/// 认出来的两三个字像名字，其实是平常的词
const NOT_NAME: &[&str] = &["马上", "马路", "马车", "马蹄", "马背", "马戏", "马儿", "马匹", "马桶", "马拉松", "马尾", "马甲", "马达", "马步", "马灯", "马鞍", "马厩", "马克杯", "马虎", "马赛", "高处", "高楼", "高兴", "高中", "高高", "高手", "高山", "高空", "高原", "高峰", "高速", "高铁", "高考", "高温", "高低", "高级", "高大", "高声", "高举", "高跟", "高喊", "高墙", "高台", "高塔", "高度", "高端", "高层", "高傲", "高冷", "高贵", "高尔夫", "高脚", "高校", "高地", "高音", "高清", "高光", "高潮", "高效", "高危", "高龄", "高矮", "白天", "白色", "白发", "白马", "白云", "白雪", "白衣", "白费", "白纸", "白墙", "白光", "白板", "白酒", "白菜", "白糖", "白领", "白昼", "白鹭", "白鸽", "白鹤", "白虎", "白龙", "白狐", "白布", "白裙", "白衬", "白烟", "白雾", "白沙", "白骨", "白手", "白炽", "白日", "白瓷", "白粥", "白米", "白面", "白开", "白皙", "白净", "白茫", "白花", "白玉", "白银", "白痴", "白眼", "白猫", "白狗", "白兔", "白鞋", "白鼠", "黄色", "黄昏", "黄衣", "黄沙", "黄土", "黄瓜", "黄豆", "黄油", "黄牛", "黄酒", "黄灯", "黄河", "黄山", "黄浦", "黄金", "黄叶", "黄纸", "黄花", "黄鱼", "黄狗", "黄鹂", "黄鸭", "黄包", "黄泉", "黄历", "黄线", "黄车", "黄人", "金色", "金光", "金币", "金属", "金鱼", "金店", "金条", "金链", "金子", "金牌", "金黄", "金融", "金钱", "金秋", "金碧", "金灿", "金华", "金库", "金发", "石阶", "石桥", "石头", "石门", "石板", "石像", "石榴", "石化", "石膏", "石墙", "石凳", "石椅", "石块", "石子", "石缝", "石洞", "石碑", "石磨", "石狮", "石油", "石器", "石灰", "石柱", "石壁", "石路", "石家", "夏天", "夏夜", "夏日", "夏季", "夏末", "夏令", "夏威", "夏至", "江边", "江面", "江上", "江南", "江水", "江风", "江湖", "江山", "江岸", "江心", "江河", "江城", "江北", "江苏", "江西", "江轮", "江滩", "江堤", "江米", "江鲜", "雷声", "雷雨", "雷电", "雷达", "雷鸣", "雷劈", "雷暴", "武士", "武馆", "武术", "武器", "武功", "武打", "武侠", "武林", "武汉", "武将", "武警", "钟声", "钟表", "钟楼", "钟点", "钟头", "钟摆", "钟情", "钟爱", "钟面", "方才", "方向", "方法", "方便", "方面", "方式", "方案", "方圆", "方块", "方桌", "方形", "方正", "方言", "方盒", "方可", "方寸", "任何", "任务", "任由", "任凭", "任性", "任意", "任教", "任职", "任命", "任期", "任谁", "于是", "于此", "向前", "向左", "向右", "向后", "向着", "向来", "向阳", "向往", "向日", "向晚", "陆续", "陆地", "陆军", "陆上", "陆陆", "韦陀", "顾客", "顾及", "顾虑", "顾问", "顾着", "顾此", "顾盼", "程序", "程度", "程控", "胡同", "胡子", "胡乱", "胡说", "胡椒", "胡闹", "胡萝", "胡琴", "胡须", "胡渣", "胡茬", "胡杨", "胡思", "汪汪", "汪洋", "汪星", "周围", "周末", "周一", "周二", "周三", "周四", "周五", "周六", "周日", "周年", "周边", "周到", "周期", "周岁", "周身", "周折", "余下", "余光", "余温", "余晖", "余生", "余地", "余额", "余震", "余味", "余音", "龙舟", "龙虾", "龙头", "龙卷", "龙袍", "龙门", "龙井", "龙灯", "龙宫", "龙凤", "龙珠", "龙椅", "龙尾", "龙鳞", "范围", "范本", "范例", "范儿", "史上", "史书", "史诗", "史前", "史料", "万一", "万人", "万物", "万家", "万里", "万分", "万圣", "万千", "万众", "万年", "万能", "万般", "万籁", "万丈", "万岁", "万元", "万达", "严肃", "严冬", "严重", "严格", "严厉", "严寒", "严密", "严谨", "严实", "严严", "毛巾", "毛笔", "毛衣", "毛线", "毛孩", "毛茸", "毛绒", "毛病", "毛驴", "毛毯", "毛豆", "毛玻", "毛刷", "毛发", "毛坯", "毛毛", "毛球", "熊猫", "熊孩", "熊掌", "熊熊", "熊皮", "熊饼", "何时", "何必", "何况", "何苦", "何方", "何处", "何等", "何尝", "何止", "何以", "何人", "何年", "许多", "许久", "许愿", "许可", "许是", "田里", "田野", "田埂", "田径", "田间", "田地", "田园", "田鼠", "田头", "孔雀", "孔明灯", "孔洞", "叶子", "叶片", "叶落", "叶尖", "叶脉", "林子", "林间", "林中", "林荫", "林立", "林区", "林场", "林海", "林木", "林深", "杨树", "杨柳", "杨梅", "杨桃", "谢谢", "谢幕", "谢绝", "谢意", "谢天", "谢礼", "曾经", "曾在", "曾几", "曾是", "曾有", "曾想", "曾祖", "戴着", "戴上", "戴好", "戴帽", "戴眼", "戴口", "戴手", "戴耳", "戴面", "戴红", "戴头", "戴围", "汤里", "汤锅", "汤圆", "汤面", "汤匙", "汤勺", "汤汁", "汤底", "汤药", "汤碗", "钱包", "钱币", "钱财", "钱塘", "钱够", "钱数", "钱箱", "钱袋", "贺卡", "贺礼", "贺词", "张开", "张嘴", "张口", "张望", "张罗", "张贴", "张灯", "王国", "王朝", "王宫", "王牌", "王位", "王冠", "王座", "王府", "王子", "王后", "王爷", "李子", "刘海", "陈旧", "陈列", "陈年", "陈设", "徐徐", "徐州", "孙子", "孙女", "孙媳", "孙辈", "朱红", "朱砂", "朱门", "罗盘", "罗马", "罗列", "罗汉", "罗网", "罗裙", "郑重", "郑州", "梁上", "梁山", "宋代", "宋朝", "宋词", "宋体", "唐代", "唐朝", "唐装", "唐诗", "唐突", "唐人", "唐山", "韩国", "韩式", "韩剧", "韩语", "萧瑟", "萧条", "萧萧", "董事", "杜绝", "杜鹃", "杜撰", "苏醒", "苏打", "苏州", "苏格", "苏绣", "魏晋", "丁香", "丁点", "丁字", "丁当", "沈阳", "姜茶", "姜汤", "姜糖", "姜饼", "姜片", "贾府", "秦朝", "秦岭", "秦代", "陶瓷", "陶罐", "陶器", "陶醉", "陶土", "陶笛", "陶艺", "陶泥", "黎明", "段落", "段子", "段位", "付款", "付钱", "付出", "付账", "莫名", "莫非", "莫过", "莫大", "莫要", "莫怪", "安静", "安全", "安排", "安慰", "安心", "安装", "安检", "安顿", "安宁", "关上", "关门", "关灯", "关掉", "关系", "关于", "关心", "关键", "关注", "关机", "关东", "齐刷", "齐声", "齐齐", "齐全", "梅花", "梅雨", "路上", "路口", "路边", "路过", "路灯", "路人", "路面", "路旁", "路程", "章鱼", "季节", "温暖", "温柔", "温度", "温馨", "温泉", "温热", "童年", "童话", "童装", "柳树", "柳条", "洪水", "洪亮", "颜色", "颜料", "祝福", "祝贺", "祝你", "祝愿", "宁静", "宁愿", "宁可", "楚楚", "简单", "简直", "简历", "简陋", "辛苦", "辛勤", "辛辣", "舒服", "舒适", "舒展", "舒缓", "容易", "容器", "尚未", "庄稼", "庄园", "庄严", "庄重", "纪念", "纪录", "葛优", "施工", "施展", "凌晨", "凌乱", "凌空", "翁婿", "欧洲", "欧式", "柯基", "詹姆", "钱塞", "钱放", "钱给", "钱还", "钱收", "钱拿", "钱花", "钱存", "钱掏", "钱递", "钱交", "钱付", "钱丢", "钱扔", "钱藏", "钱借", "钱转", "钱取", "钱打", "钱寄", "钱捐", "钱凑", "钱攒", "钱省"];
/// “小”“老”“阿”开头，不是人名
const NOT_NICK: &[&str] = &["小红书", "小红帽", "小红花", "小红包", "小青蛙", "小青菜", "小青年", "小月饼", "小月牙", "小星星", "小雨点", "小雨靴", "小雨衣", "小雨滴", "小雨丝", "小雨伞", "小雪人", "小雪花", "小雪球", "小雪橇", "小云朵", "小花", "小冰箱", "小冰块", "小飞机", "小飞虫", "小飞侠", "小天地", "小天鹅", "小文具", "小木", "小山坡", "小山村", "小山路", "小山羊", "小山头", "小海螺", "小海豚", "小海龟", "小宝宝", "小宝贝", "小宝藏", "小宇宙", "小宇航", "小安全", "小清新", "小生意", "小生活", "小梅花", "小竹篮", "小竹林", "小竹楼", "小兰花", "小春天", "小苗圃", "小葵花", "小贝壳", "小珠子", "小虎牙", "小康", "小乐队", "小成本", "小荷", "小麦", "小东西", "小南门", "小北门", "小亮片", "小志愿", "小朵", "小露台", "小顺序", "老江湖", "老东西", "老天", "老生", "老龙头", "老虎", "老北京", "老南门", "阿里", "阿拉", "阿胶", "阿富", "阿尔", "阿玛", "阿司", "阿飘"];
/// 名字后面接得上这些字，说明这个人在做事
const DOES: &str = "跑走站坐想把拿推回终正找等看带赶抱举拉低抬偷冲追骑开蹲扶收送发说喊问掀戴穿醒躺哭笑望盯接摘离转伸点摇决撑递假装骗放飞跳爬捡丢扔踢打握牵搂吻亲写读画唱吃喝端倒切洗擦修买卖藏躲逃陪叹皱咬吞闭睁眨挥招敲按拨关锁掏摸拍指塞抽仰俯弯跪趴倚靠摔跌滑停愣怔呆惊吓怕急慌气怒骂吵劝哄答应解承道告提叫嚷吼学教做煮炒织缝养种挖搬背扛拎挑拖拽甩砸劈砍刺杀救寻遇碰见认记忘爱恨喜讨害担相怀同拒沉犹睡起住结求失退受输赢没不又还却只先再便已刚忽突悄默独从对向给被跟和与在去来进出往朝替用觉听闻尝试练演凑攒省借欠存取换脱披系扣理剪梳刮录传寄嫁娶带考毕参加准揉眯瞪喘咳捂捏耸缩蹭踮挤捧攥挠抹当冒";
/// 后面是这些字的，不一定是在说人
const MAYBE: &str = "的是很都也就、";
/// 前面是这些字，后面另起一个名字
const LINK: &str = "和跟与给对向把被让叫是找见着了到过为替问陪等爱送接看追抱拉扶救帮的有喊同醒住倒、";
const TIMES: &[&str] = &["当天", "那天", "这天", "有天", "一天", "今天", "昨天", "明天", "清晨", "早上", "上午", "中午", "下午", "傍晚", "晚上", "今晚", "深夜", "半夜", "凌晨", "后来", "最后", "这时", "此时", "时候", "以后", "之后", "以前", "忽然", "突然", "原来", "其实", "只有", "还有", "看到", "遇到", "见到", "碰到", "发现", "然后", "接着", "没想", "老板", "因为", "所以", "但是", "可是", "只见", "雨夜", "雪夜", "夜里", "终于"];

const ADV: &[&str] = &["轻轻", "慢慢", "悄悄", "默默", "大声", "小声", "低声", "轻声", "高声", "柔声", "厉声", "齐声", "连声", "同时", "一起", "一边", "立刻", "马上", "随即", "转身", "回头", "抬头", "低头", "点头", "摇头", "微笑", "苦笑", "冷笑", "笑着", "哭着", "喘着", "红着眼", "没好气", "认真", "平静", "温柔", "小心", "开口", "继续", "缓缓", "淡淡", "赶紧", "连忙", "急忙", "再次", "反问", "追问", "回答", "解释", "提醒", "宣布", "嘴上", "心里", "嘴里"];

const KIN: &str = "妈妈 母亲 奶奶 外婆 姥姥 姐姐 妹妹 女儿 闺女 妻子 老婆 媳妇 阿姨 姑姑 姑妈 姨妈 婆婆 岳母 丈母娘 伯母 婶婶 嫂子 表姐 表妹 堂姐 堂妹 侄女 孙女 外孙女 祖母 继母 养母 太奶奶 小姨 小姑 大姨 干妈 女友 女朋友 儿媳 儿媳妇 爸爸 父亲 爷爷 外公 姥爷 哥哥 弟弟 儿子 丈夫 老公 叔叔 舅舅 伯伯 伯父 公公 岳父 老丈人 姐夫 妹夫 表哥 表弟 堂哥 堂弟 侄子 孙子 外孙 祖父 继父 养父 太爷爷 二叔 三叔 大伯 大舅 二舅 干爹 男友 男朋友 女婿 老伴 爱人 恋人 未婚夫 未婚妻 前女友 前男友 前妻 前夫 孩子 宝宝 我妈 我爸 我哥 我姐 我弟 我妹 老爸 老妈 他妈 她妈 他爸 她爸 爸 妈";
const SOC: &str = "老师 师傅 师父 徒弟 朋友 同事 邻居 同学 同桌 室友 闺蜜 老板 老板娘 店主 店长 店员 掌柜 班主任 校长 主任 院长 师兄 师姐 师弟 师妹 学生 大学生 小学生 中学生 高中生 留学生 新生 经理 总裁 助理 秘书 警官 刑警 教授 队长 班长 村长 上司 领导 客户 徒儿 新人";
/// 前面能加“女、男、老、小”的行当
const JOB: &str = "记者 律师 侦探 剑客 刀客 侠客 刺客 镖师 捕快 掌门 大侠 女侠 少侠 将军 小偷 房东 保安 服务员 收银员 清洁工人 清洁工 邮递员 飞行员 科学家 道士 和尚 勇士 骑士 士兵 战士 杀手 特工 黑客 作家 诗人 工人 农民 教练 演员 导演 学徒 裁缝 木匠 铁匠 渔夫 猎人 船夫 车夫 厨师 画家 歌手 舞者 司机 医生 护士 警察 师傅 教师 店员 老板 兵 夜班司机 保镖 骗子 歌女 舞女 乞丐 侍卫 书童 主播 博主 模特 骑手 修表匠 鞋匠 花匠 石匠 船长 水手 矿工 环卫工人 环卫工 搬运工人 搬运工 装修工人 装修工 电工 快递员 外卖员 程序员 宇航员 消防员 设计师 摄影师 理发师 调酒师 咖啡师 魔术师 钢琴师 琴师 药师 法师 巫师 忍者 武士 海盗 仙女";
const FOLK: &str = "快递小哥 外卖小哥 新娘 新郎 伴娘 伴郎 外星人 婴儿 老太太 老头 老头儿 大叔 大爷 大妈 大娘 大哥 大姐 小哥 小姐姐 小哥哥 姑娘 小伙 小伙子 女人 男人 撑船人 守塔人 守林人 拾荒者 流浪汉 机器人 公主 国王 王后 王子 皇帝 皇后 书生 少年 少女 女孩 男孩 女孩儿 男孩儿 小女孩 小男孩 女生 男生 老人 老奶奶 老爷爷 老兵 老汉 老者 青年 年轻人 中年人 客人 顾客 陌生人 路人 乘客 旅客 旅人 寿星 骗子 掌灯人 店小二 丫鬟 管家 仆人 小姑娘 精灵 天使 魔王 仙子 僧人 尼姑 道长 阿婆 阿公 阿嬷 孩童 小孩 小朋友 娃娃 学长 学姐 学弟 学妹 主人 主角 主人公 男主 女主 男主角 女主角 病人 患者 模特儿 新人演员 老艺人 手艺人 匠人 醉汉 酒鬼 小贩 摊主 渔民 胖子 瘦子 黑衣人 蒙面人 神秘人 妇人 老妇人 老妇 孕妇 伙计 服务生 大夫 郎中 劫匪 歹徒 哨兵 卫兵 门卫 房客 租客";
const BEAST: &str = "橘猫 黑猫 白猫 花猫 流浪猫 流浪狗 小猫 小狗 黑狗 白狗 猫咪 猫 狗 小兔子 兔子 小兔 小熊 小狐狸 狐狸 小猪 小羊 小鸭子 小鸡 小老虎 小狮子 小象 小猴子 小狼 小鹿 小松鼠 小刺猬 小企鹅 小恐龙 小龙 小老鼠 小乌龟 小怪兽 大熊 大灰狼 熊猫 金毛 柴犬 橘子猫";
/// 两个人合起来的叫法
const PAIRS: &[(&str, &str, &str)] = &[("情侣", "男生", "女生"), ("恋人", "男生", "女生"), ("小两口", "丈夫", "妻子"), ("老两口", "老先生", "老太太"), ("两口子", "丈夫", "妻子"), ("老夫妻", "老先生", "老太太"), ("老夫妇", "老先生", "老太太"), ("夫妻", "丈夫", "妻子"), ("夫妇", "丈夫", "妻子"), ("新婚夫妇", "丈夫", "妻子"), ("父子", "父亲", "儿子"), ("父女", "父亲", "女儿"), ("母女", "母亲", "女儿"), ("母子", "母亲", "儿子"), ("姐妹", "姐姐", "妹妹"), ("姐妹俩", "姐姐", "妹妹"), ("兄弟俩", "哥哥", "弟弟"), ("兄妹", "哥哥", "妹妹"), ("姐弟", "姐姐", "弟弟"), ("师徒", "师父", "徒弟"), ("爷孙", "爷爷", "孙子"), ("祖孙", "爷爷", "孙子"), ("婆媳", "婆婆", "儿媳"), ("爸妈", "爸爸", "妈妈"), ("我爸妈", "爸爸", "妈妈"), ("他爸妈", "爸爸", "妈妈"), ("她爸妈", "爸爸", "妈妈"), ("父母", "爸爸", "妈妈"), ("爸爸妈妈", "爸爸", "妈妈"), ("爷爷奶奶", "爷爷", "奶奶"), ("外公外婆", "外公", "外婆"), ("双胞胎", "双胞胎甲", "双胞胎乙"), ("俩闺蜜", "闺蜜甲", "闺蜜乙")];
/// 说的是同一个人；第一个是写进人物表的叫法
const SAME: &[&[&str]] = &[&["妈妈", "母亲", "我妈", "老妈", "他妈", "她妈", "妈"], &["爸爸", "父亲", "我爸", "老爸", "他爸", "她爸", "爸"], &["爷爷", "祖父"], &["奶奶", "祖母"], &["外婆", "姥姥"], &["外公", "姥爷"], &["哥哥", "我哥"], &["姐姐", "我姐"], &["弟弟", "我弟"], &["妹妹", "我妹"], &["老公", "丈夫"], &["老婆", "妻子", "媳妇"], &["女儿", "闺女"], &["女友", "女朋友"], &["男友", "男朋友"], &["女孩", "女孩儿", "小女孩"], &["男孩", "男孩儿", "小男孩"], &["孩子", "小孩", "孩童"], &["老头", "老头儿", "老汉"], &["小伙子", "小伙"], &["阿婆", "老奶奶"], &["女主角", "女主"], &["男主角", "男主"], &["主角", "主人公"], &["兔子", "小兔子", "小兔"], &["狐狸", "小狐狸"], &["猫", "猫咪", "小猫"], &["狗", "小狗"]];
/// 说得笼统的叫法：前面已经有对得上的人，就还是那个人
const LOOSE: &[(&str, &[&str])] = &[("老人", &["爷爷", "奶奶", "外婆", "外公", "姥姥", "姥爷", "老奶奶", "老爷爷", "老兵", "老师傅", "阿婆", "阿公", "老太太", "老头", "祖父", "祖母"]), ("孩子", &["女儿", "儿子", "孙子", "孙女", "女孩", "男孩", "小女孩", "小男孩", "外孙", "外孙女"]), ("女人", &["妈妈", "母亲", "妻子", "老婆", "老板娘", "新娘"]), ("男人", &["爸爸", "父亲", "丈夫", "老公", "新郎"]), ("姑娘", &["女孩", "小女孩", "少女"]), ("主角", &[])];
const ONE: &str = "叔 婶 伯 姐 哥 总 嫂 姨 奶 爷 妈 爸 师傅 老师 医生 护士 阿姨 阿婆 阿公 叔叔 婶婶 伯伯 爷爷 奶奶 大爷 大妈 大叔 大娘 大姐 大哥 老板 老板娘 经理 警官 队长 教授 律师 婆婆 老汉 师父 导演 主任 校长 先生 女士 小姐 同学 教练 掌柜 局长 村长 处长 科长 博士 将军 师太 道长";

fn list(s: &'static str) -> impl Iterator<Item = &'static str> { s.split(' ') }
fn any_of(mut v: Vec<String>) -> String { v.sort_by_key(|x| std::cmp::Reverse(x.chars().count())); v.dedup(); v.join("|") }
/// 称呼、行当、动物：同一处先认长的（“老师傅”不拆成“老师”，“老板娘”不是“老板”）
static TERM: LazyLock<Regex> = LazyLock::new(|| {
    let mut v: Vec<String> = [KIN, SOC, FOLK, BEAST, JOB].into_iter().flat_map(list).filter(|w| w.chars().count() > 1).map(String::from).collect();
    v.extend(["女", "男", "老", "小"].iter().flat_map(|p| list(JOB).map(move |j| format!("{p}{j}")))); v.extend(PAIRS.iter().map(|p| p.0.to_string())); v.extend(["猫", "狗"].map(String::from));
    Regex::new(&any_of(v)).unwrap()
});
re!(CALLED, r"(?:名字叫做?|名叫|叫做|名为|叫)([\p{Han}]{2,3})(?:的|，|。|、|；|！|？|\n|\s|$)");
re!(LEAD, r"(?:主角|主人公|男主角?|女主角?|主要人物)(?:就?是|为|：|:)(?:一?[个位名只条])?([\p{Han}A-Za-z]{2,14}?)(?:[，。、；！？\n\s]|$|在|从|每天|每晚|因为|想|要|去|和|他|她)");
re!(MYSELF, r"(?:^|[，。；！？\n”、：:\s\x01]|那天|这天|当天|今天|昨天|后来|最后|然后|于是|时候|[和跟与给对向带陪接等找看抱拉问叫告诉送教骗为])我(?:$|[^们家国爸妈爷奶外姥哥姐弟妹老公婆女儿的想要需写画])|我(?:想(?:起|到|着|不|了|念)|要(?:走|去|回|是|不))");
re!(NOT_ME, r"(?:帮|给|替|为)我(?:们)?(?:拍|做|写|来|弄|生成|剪|想|出|画|设计|整|搞|录|策划)|我们?(?:想要?|要|需要|打算|准备)(?:拍|做|录|写|剪|来|弄|生成|把[^，。]{0,16}(?:拍|做|写))|我(?:写|画|拍|编|做)的");
re!(IS_A, r"(?:是|当了?|做了?|成了|成为)(?:一?[个位名])?[^，。！？\n]{0,8}$");
re!(FRIEND, r"(?:成了?|成为|变成|交了?|交到|做|是|当)了?(?:一[个对]|两个|三个)?(?:最?好的?|新的?|彼此的?)?$");
// 只是提到：照片、来信、空着的位置、“一个客人都没有”
re!(GONE, r"^(?:们)?(?:(?:的|那)?(?:那|这|一)?[张封条通个座沓叠]?(?:旧|老|黑白|泛黄的?)*(?:照片|相片|遗像|画像|遗照|合影|合照|信件|信|来信|家书|明信片|电话号码|号码|名字|位置|座位|空位|墓碑|坟墓|墓|坟|遗物|骨灰|日记|字迹|笔迹|留言|遗书|遗嘱|录音|消息|短信|微信|来电|电话|语音)|寄来|写来|寄给|写给|(?:画|写|做|织|送|留|买|拍|缝|煮|寄|种|折|录)的|留下的|留给|生前|去世|过世|走后|早就?不在|已经不在)");
re!(NONE_AFTER, r"^(?:们)?(?:也|都|却)?没(?:有$|有[，。！？；]|来|到场|出现)");
re!(NONE_BEFORE, r"(?:没有|没了|没见到|不见|少了|缺了|除了)(?:一[个位名]|半个|任何|别的|其他|什么)?$");
re!(MISSED, r"(?:等|等着|等待|在等|想|想着|想起了?|想念|思念|怀念|梦见了?|梦到|想到|盼|盼着|寻找|找|去找|打给|写给|寄给|送给|听说|说起|提到|提起|失去了?|送走了?|忘了|忘记了?|忘不掉|像|好像|仿佛|当成|以为是|招|招聘|诚招|手机里的|屏幕上的|照片里的?|照片上的?|画里的?|相框里的?|信里的?|电视里的?|去世的|过世的|已故的|死去的|远方的|天上的)$");
re!(CALLING, r"^(?:打电话|打了?个?电话|写信|写了?一?封信|发消息|发短信|发微信|发了|寄|留言|写了)");
// 身上的、身边的：人还是在画面里
re!(BODY, r"^的(?:双|一双|一只|两只)?(?:手|脸|眼|背影|头|脚|肩|嘴|唇|神情|表情|目光|身影|影子|笑|呼吸|泪|动作|身后|身边|身旁|面前|怀|背后|旁边|对面|鼻|额|腿|指|耳|发)");

/// 这半句是在说“他是谁”：“是个医生”“当了老师”。“当场开除”“当众退婚”里的“当”不算
fn is_a(half: &str) -> bool { let t = ["当场", "当时", "当天", "当年", "当众", "当面", "当然", "当初", "当下", "当即", "当晚", "当前", "当中", "当地", "当着", "做梦", "做饭", "做事", "做完", "做好"].iter().fold(half.to_string(), |t, w| t.replace(w, &"\u{1}".repeat(w.chars().count()))); IS_A.is_match(&t) }
pub fn of(set: &str, c: char) -> bool { set.contains(c) }
fn han(c: char) -> bool { ('\u{4E00}'..='\u{9FFF}').contains(&c) }
fn head(c: &[char], l: &[&str]) -> bool { l.iter().any(|w| { let mut n = 0; w.chars().all(|x| { n += 1; c.get(n - 1) == Some(&x) }) }) }
/// 一个字一个字地看，也知道每个字在原文的哪里
struct Text { c: Vec<char>, at: Vec<usize> }
impl Text {
    fn new(t: &str) -> Self { let mut at: Vec<usize> = t.char_indices().map(|x| x.0).collect(); at.push(t.len()); Text { c: t.chars().collect(), at } }
    fn nth(&self, b: usize) -> usize { self.at.partition_point(|x| *x < b) }
    fn cut(&self, a: usize, z: usize) -> String { self.c[a..z].iter().collect() }
    /// 第 i 个字前面断不断得开：句首、标点后，或者“和、给、那天”后面
    fn open(&self, i: usize) -> bool { i == 0 || !han(self.c[i - 1]) || of(LINK, self.c[i - 1]) || i >= 2 && { let w = self.cut(i - 2, i); TIMES.contains(&w.as_str()) } }
    /// 从第 i 个字起是不是全名：几个字，站不站得住（站不住的要再出现一次才算）
    fn full(&self, i: usize, open: bool) -> Option<(usize, bool)> {
        let c = &self.c[i..]; let two = head(c, TWO); let first = *c.first()?; if !two && !of(SUR, first) && !of(RARE, first) || !open || head(c, NOT_NAME) { return None } let s = if two { 2 } else { 1 };
        let name = |x: Option<&char>| x.is_some_and(|x| han(*x) && !of(NOISE, *x)); let tied = i > 0 && of("和跟与给对向把被让叫替陪、", self.c[i - 1]); let sure = two || of(SUR, first);
        let twin = c.get(s) == c.get(s + 1); // 林笑笑
        for n in if twin { 2..=2 } else { 1..=2 } {
            if !c[s..].iter().take(n).all(|x| name(Some(x))) || c.len() < s + n { return None }
            match c.get(s + n) { None => return Some((s + n, tied && sure)), Some(x) if !han(*x) => return Some((s + n, tied && sure)), Some(x) if of(DOES, *x) => return Some((s + n, sure)), Some(x) if of(MAYBE, *x) => return Some((s + n, tied && sure)), _ => {} }
        }
        None
    }
    /// 小雨、老周、阿强
    fn nick(&self, i: usize, open: bool) -> Option<(usize, bool)> {
        let c = &self.c[i..]; let (p, x) = (*c.first()?, *c.get(1)?); if !open || !"小老阿".contains(p) || !(of(SUR, x) || p == '老' && of(RARE, x) || p != '老' && of(GIVEN, x)) || head(c, NOT_NICK) || head(&c[1..], NOT_NAME) && !(c.get(2) == Some(&'一') && c.get(3).is_some_and(|x| "个位名次直起只".contains(*x))) /* “老周一个人”不是周一 */ { return None }
        let (next, two) = (c.get(2).copied(), c.get(3).copied()); let tied = i > 0 && of("和跟与给对向把被让叫替陪、", self.c[i - 1]);
        // “小雨停了”说的是天气：后面是人才会做的事才算
        if "雨雪月星云露霜春夏秋冬".contains(x) && p == '小' { return match next { Some(n) if "和跟与说问喊把给对拿站坐走跑想抬回笑哭看抱推拉追递接趴躺蹲穿戴撑叫陪找等醒睡吃喝写画读唱敲揉咬背牵握挥摇皱眨伸捡扔踢跳爬躲举端切买、".contains(n) => Some((2, true)), Some('转') if matches!(two, Some('身' | '头' | '过' | '回' | '向')) => Some((2, true)) /* “小雨转身”是人，“小雨转晴”是天气 */, Some('放') if matches!(two, Some('学' | '下' | '开' | '手' | '假')) => Some((2, true)), Some(n) if han(n) && i >= 2 && "和跟与陪".contains(self.c[i - 1]) && "我他她你".contains(self.c[i - 2]) && !"停下大小了".contains(n) => Some((2, true)) /* “我和小雨一起去上学” */, Some('低') if two == Some('头') => Some((2, true)), Some('没' | '不') if !matches!(two, Some('停' | '大' | '下' | '小')) => Some((2, true)), None => tied.then_some((2, true)), Some(n) if !han(n) => tied.then_some((2, true)), _ => None } }
        match next { None => Some((2, tied || of(SUR, x))), Some(n) if !han(n) || of(MAYBE, n) => Some((2, tied || p != '小' || of(SUR, x))), Some(n) if of(DOES, n) || of("一两三正总每", n) => Some((2, true)), Some(n) if "小老阿".contains(n) && self.nick(i + 2, true).is_some() => Some((2, true)), _ => None }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct One { pub name: String, /** 他是谁：新娘、妹妹 */ pub tie: String, pub at: usize }
fn main_name(n: &str) -> &str { SAME.iter().find(|g| g.contains(&n)).map_or(n, |g| g[0]) }
/// 写进人物表的叫法照原话：写“父亲”就是父亲。只有“我爸”“爸”“女主”这种，换成完整的
fn shown(w: &str) -> &str { if ["我妈", "老妈", "他妈", "她妈", "妈", "我爸", "老爸", "他爸", "她爸", "爸", "我哥", "我姐", "我弟", "我妹", "女主", "男主", "女孩儿", "男孩儿", "老头儿", "小伙"].contains(&w) { main_name(w) } else { w } }
pub fn kin(n: &str) -> bool { list(KIN).any(|x| x == n) }
/// 看着像个人名或称呼：小满、老周、阿宁、李想、奶奶、店主
pub fn namelike(n: &str) -> bool { let c: Vec<char> = n.chars().collect(); (2..=3).contains(&c.len()) && c.iter().all(|x| han(*x)) && (matches!(c[0], '小' | '老' | '阿') || of(SUR, c[0])) || TERM.find(n).is_some_and(|m| m.as_str() == n) }
/// 整个就是一个小名：小雨、老周、阿强。“小组长”“小白鞋”“老师”“阿姨”不是
pub fn nick_name(n: &str) -> bool { let c: Vec<char> = n.chars().collect(); c.len() == 2 && "小老阿".contains(c[0]) && (of(SUR, c[1]) || c[0] == '老' && of(RARE, c[1]) || c[0] != '老' && of(GIVEN, c[1])) && !NOT_NICK.contains(&n) && !title(n) }
/// 能当名字用的两三个字：旺财、小树、李想。“声很凶”“得很好听”“个不停”不是
pub fn can_name(n: &str) -> bool { let c: Vec<char> = n.chars().collect(); (2..=3).contains(&c.len()) && c.iter().all(|x| han(*x) && !of(NOISE, *x)) && !"声得着了个起出来醒住喊嚷唤卖好苦屈春外救停".contains(c[0]) && !c.iter().any(|x| "很太真挺极更".contains(*x)) }
/// 平常的词，不是名字：高兴、周末、小红书
pub fn common(n: &str) -> bool { NOT_NAME.iter().any(|w| n.starts_with(w)) || NOT_NICK.iter().any(|w| n.starts_with(w)) }
/// 正好是一个称呼：奶奶、店主、邻居（不是名字）
pub fn title(n: &str) -> bool { TERM.find(n).is_some_and(|m| m.as_str() == n) }
/// 后面跟着的是他的东西、他不在：hard 是压根没有这个人在场，另一种是还没到、在想他
fn away(t: &str, s: usize, e: usize) -> Option<bool> {
    let (b, a) = (&t[floor(t, s.saturating_sub(96))..s], &t[e..]); let b = b.trim_end(); let half = b.rsplit(['，', '。', '！', '？', '；', '\n']).next().unwrap_or(""); // 下面几条规则只认半句末尾的几个字，往回看一小段就够
    if GONE.is_match(a) && !BODY.is_match(a) && !(half.ends_with('给') && !a.starts_with('的') && !MISSED.is_match(half)) { return Some(!(a.starts_with("电话") || a.starts_with("来电") || a.starts_with("的电话"))) } if NONE_BEFORE.is_match(half) || NONE_AFTER.is_match(a) && (half.ends_with("一个") || half.ends_with("一位") || half.ends_with("半个")) { return Some(true) }
    if NONE_AFTER.is_match(a) || MISSED.is_match(half) || half.ends_with('给') && CALLING.is_match(a) || a.starts_with("一样") { return Some(false) } None
}
/// 一段话里有哪些人，照出场的先后。引号里提到的不算
pub fn people(text: &str) -> Vec<One> {
    let m = mask(text); let t = Text::new(&m); let mut got: Vec<(usize, usize, String, String)> = vec![]; // 从哪到哪，名字，称呼
    let free = |got: &[(usize, usize, String, String)], s: usize, e: usize| !got.iter().any(|g| g.0 < e && s < g.1);
    let count = |n: &str| m.matches(n).count();
    // 称呼、行当：挨在一起的是一个人（“少年将军”“快递小哥”），“爷爷奶奶”是两个
    let mut terms: Vec<(usize, usize)> = vec![];
    for x in TERM.find_iter(&m) {
        let (s, e) = (x.start(), x.end()); let (w, after, before) = (x.as_str(), &m[e..], &m[..s]);
        if ["猫", "狗"].contains(&w) && (after.starts_with(['粮', '眼', '耳', '砂', '窝', '腻', '血', '步', '牌', '叫']) || before.ends_with(['热', '熊', '天', '走'])) || w == "朋友" && (after.starts_with('圈') || FRIEND.is_match(before)) || w == "朋友" && before.ends_with('好') && FRIEND.is_match(before.trim_end_matches('好')) || w.ends_with("学生") && after.starts_with("时代") || w == "老人" && after.starts_with(['院', '机', '味']) || w == "孩子" && after.starts_with('气') || w == "机器人" && ["工业", "扫地", "做", "造", "修"].iter().any(|p| before.ends_with(p)) || w == "骗子" && after.starts_with("手") || w == "老天" || w == "村长" && (after.starts_with('大') || before.ends_with(['农', '乡', '山', '渔', '新'])) { continue }
        if w.ends_with('兵') && w.chars().count() == 1 { continue }
        match terms.last_mut() { Some(l) if l.1 == s && !(kin(&m[l.0..l.1]) && kin(w)) && !list(SOC).any(|x| x == &m[l.0..l.1] && list(SOC).any(|y| y == w)) && !PAIRS.iter().any(|p| p.0 == w || p.0 == &m[l.0..l.1]) => l.1 = e, _ => terms.push((s, e)) }
    }
    // “新娘叫李娜”“一个叫阿青的女孩”
    let mut ties: Vec<(usize, usize)> = vec![]; let mut skip: Vec<usize> = vec![];
    for c in CALLED.captures_iter(&m) {
        let (w, g) = (c.get(0).unwrap(), c.get(1).unwrap()); let before = &m[..w.start()]; let bare = w.as_str().starts_with('叫') && !w.as_str().starts_with("叫做"); let tie = terms.iter().find(|x| x.1 == w.start()).copied(); let n = g.as_str();
        if bare && tie.is_none() && !before.ends_with(['他', '她', '它', '我', '个', '位', '只', '字']) || TERM.is_match(n) && !of(SUR, n.chars().next().unwrap()) || n.contains(|c| of(NOISE, c)) || ["外卖", "滴滴", "出租", "救护", "一声", "起来", "大家", "苦连", "座"].iter().any(|x| n.starts_with(x)) { continue }
        let after = terms.iter().find(|x| x.0 == g.end() + "的".len() && m[g.end()..].starts_with('的')).copied(); let whom = tie.or(after);
        if let Some(x) = whom { ties.push(x) } got.push((g.start(), g.end(), n.into(), whom.map(|x| m[x.0..x.1].to_string()).unwrap_or_default()));
    }
    // “新娘林晚”“老板老周”“小兔子波波”
    for &(s, e) in &terms {
        if ties.contains(&(s, e)) || !free(&got, s, e) { continue } let i = t.nth(e); let w = &m[s..e]; if PAIRS.iter().any(|p| p.0 == w) { continue }
        let two = (t.c.get(i) == t.c.get(i + 1) && t.c.get(i).is_some_and(|c| han(*c) && !of(NOISE, *c) && !of("看想等走跑坐说笑哭慢轻悄静默", *c)) && list(BEAST).chain(["女孩", "男孩", "机器人"]).any(|b| b == w)).then_some(2);
        // “女儿小雨”“闺蜜小雪”：跟在称呼后面的是名字，不是天气；“孙子乐乐”“女儿朵朵”这种叠字的也是
        let near = kin(w) || list(SOC).any(|x| x == w); let sky = (near && t.c.get(i) == Some(&'小') && t.c.get(i + 1).is_some_and(|x| "雨雪月星云露霜春夏秋冬".contains(*x)) && !t.c.get(i + 2).is_some_and(|x| "停下大小了天夜季点滴花人衣伞靴丝".contains(*x)) && !head(&t.c[i..], NOT_NICK)).then_some(2);
        let pet = (kin(w) && t.c.get(i) == t.c.get(i + 1) && t.c.get(i).is_some_and(|c| of(GIVEN, *c) && !"天明静默".contains(*c)) && t.c.get(i + 2).is_none_or(|c| !han(*c) || of(DOES, *c) || of(MAYBE, *c))).then_some(2);
        if let Some(n) = two.or(pet).or_else(|| t.nick(i, true).or_else(|| t.full(i, true).filter(|x| x.1 || t.c.get(i + x.0).is_none_or(|c| !han(*c) || of(MAYBE, *c)))).map(|x| x.0)).or(sky) { ties.push((s, e)); got.push((s, t.at[i + n], t.cut(i, i + n), w.into())) }
    }
    // 王师傅、陈阿婆、张总
    for i in 0..t.c.len() {
        if !of(SUR, t.c[i]) && !of(RARE, t.c[i]) || i > 0 && han(t.c[i - 1]) && !t.open(i) && !"们位个名叫".contains(t.c[i - 1]) && !terms.iter().any(|x| x.1 == t.at[i]) || head(&t.c[i..], NOT_NAME) { continue }
        let Some(w) = list(ONE).filter(|w| head(&t.c[i + 1..], &[w])).max_by_key(|w| w.chars().count()) else { continue }; let n = w.chars().count(); let next = t.c.get(i + 1 + n);
        if n == 1 && next.is_some_and(|c| *c == *w.chars().next().as_ref().unwrap() || "们夫妹弟妈爸".contains(*c) || w == "总" && "是共之会能要算得".contains(*c)) { continue } /* “李总是迟到”说的是总是；“王姐是董事长”是人 */ let (s, e) = (t.at[i], t.at[i + 1 + n]); if free(&got, s, e) { terms.retain(|x| x.1 <= s || e <= x.0); let tie = terms.iter().find(|x| x.1 == s && !ties.contains(x)).copied(); /* “保洁阿姨王姐”：前面紧挨着的称呼说的就是这个人 */ if let Some(x) = tie { ties.push(x) } got.push((s, e, t.cut(i, i + 1 + n), tie.map(|x| m[x.0..x.1].to_string()).unwrap_or_default())) }
    }
    // 名字
    let mut maybe: Vec<(usize, usize, String)> = vec![]; let mut end = 0;
    for i in 0..t.c.len() {
        if i < end || !free(&got, t.at[i], t.at[i] + 1) || terms.iter().any(|x| x.0 <= t.at[i] && t.at[i] < x.1) { continue } let open = t.open(i) || i == end && i > 0;
        let place = i >= 2 && "里外旁边前后中内口".contains(t.c[i - 1]); /* “便利店里小周在理货”：说完地方接着就是人 */ let Some((n, sure)) = t.nick(i, open || place).or_else(|| t.full(i, open)) else { continue }; let w = t.cut(i, i + n); let (s, e) = (t.at[i], t.at[i + n]); if terms.iter().any(|x| x.0 < e && s < x.1) { continue }
        if sure || got.iter().any(|g| g.2 == w) { got.push((s, e, w, String::new())); end = i + n } else { maybe.push((s, e, w)) }
    }
    for (s, e, w) in maybe { if count(&w) > 1 && free(&got, s, e) { got.push((s, e, w, String::new())) } }
    // “紫霞哭着说：‘…’”：开口说话的是人；“至尊宝和紫霞”里的另一个也是
    for q in crate::brief::QUOTED.find_iter(text) {
        let Some(n) = crate::brief::sayer(&text[..q.start()]) else { continue }; let k = n.chars().count(); if !(2..=3).contains(&k) || n.contains(|c| of(NOISE, c)) || got.iter().any(|g| g.2.contains(&n) || n.contains(g.2.as_str())) || TERM.is_match(&n) || TIMES.contains(&n.as_str()) || ADV.contains(&n.as_str()) || ["广播", "电视", "新闻", "手机", "电话", "短信", "报纸", "俗话", "常言", "古人", "人们", "收音", "字幕", "标题", "台词", "对白"].iter().any(|x| n.starts_with(x)) { continue }
        let Some(s) = m.find(&n) else { continue }; got.push((s, s + n.len(), n.clone(), String::new()));
        for (p, _) in m.match_indices(&n) { let b = &m[..p]; let Some(b) = b.strip_suffix(['和', '跟', '与', '、']) else { continue }; let run: String = b.chars().rev().take_while(|c| han(*c)).collect::<Vec<_>>().into_iter().rev().collect(); if (2..=4).contains(&run.chars().count()) && !run.contains(|c| of(NOISE, c)) && !run.ends_with(|c| "机花水光雨风灯书信车门窗桌椅钟表帽伞刀剑枪酒茶饭菜".contains(c)) && free(&got, b.len() - run.len(), b.len()) { got.push((b.len() - run.len(), b.len(), run, String::new())) } }
    }
    // 剩下的称呼
    for &(s, e) in &terms {
        let w = &m[s..e]; if ties.contains(&(s, e)) || !free(&got, s, e) { continue } if away(&m, s, e) == Some(true) { skip.push(s); continue }
        if let Some(p) = PAIRS.iter().find(|p| p.0 == w) { if got.iter().filter(|g| !g.3.is_empty() || !kin(&g.2)).count() < 2 { for n in [p.1, p.2] { if !got.iter().any(|g| main_name(&g.2) == main_name(n)) { got.push((s, e, n.into(), if ["爸妈", "父母", "爸爸妈妈", "爷爷奶奶", "外公外婆"].iter().any(|x| p.0.ends_with(x)) { String::new() } else { p.0.trim_end_matches('俩').trim_start_matches('俩').into() })) } } } continue }
        // 动物要像人一样做事才算角色：“小鸟飞过”“小鱼在游”只是景
        let again = |n: &str| n.ends_with(w) && n.len() > w.len() && !["一个", "一位", "一名", "两个", "几个", "别的"].iter().any(|x| m[..s].ends_with(x)); // “陈阿婆……阿婆”
        if got.iter().any(|g| g.3 == w || g.2 == w || main_name(&g.2) == main_name(w) || again(&g.2)) { continue } got.push((s, e, shown(w).into(), String::new()))
    }
    got.sort_by_key(|g| (g.0, g.1));
    // “老周是医生”“他叫老周，是个修相机的师傅”：后面的称呼说的还是他
    let line = |p: usize| { let (lo, hi) = (floor(&m, p.saturating_sub(600)), floor(&m, (p + 600).min(m.len()))); (m[lo..p].rfind(['。', '！', '？', '\n']).map_or(lo, |i| lo + i + 1), m[p..hi].find(['。', '！', '？', '\n']).map_or(hi, |i| p + i)) }; // 一句话没有几百个字长：只在附近找句号
    let role: Vec<usize> = (0..got.len()).filter(|&i| { let (a, z) = line(got[i].0); let half = m[..got[i].0].get(floor(&m, a)..).unwrap_or(""); is_a(half) && got.iter().enumerate().any(|(j, g)| j != i && g.2 != got[i].2 && g.0 >= a && g.0 < z && !is_a(m[..g.0].get(floor(&m, a)..).unwrap_or(""))) }).collect();
    let mut out: Vec<One> = vec![];
    for (i, (s, _, n, tie)) in got.iter().enumerate() {
        if role.contains(&i) && !tie.is_empty() || !role.contains(&i) { if let Some(o) = out.iter_mut().find(|o| o.name == *n || main_name(&o.name) == main_name(n)) { if o.tie.is_empty() { o.tie.clone_from(tie) } continue }
            // “新娘林晚……新娘转身”：称呼已经归了人；“爷爷……老人”是同一个
            if out.iter().any(|o| o.tie == *n) || got.iter().any(|g| g.3 == *n && g.2 != *n) { continue } if let Some((_, l)) = LOOSE.iter().find(|x| x.0 == n) && !["一个", "一位", "另一", "有个", "有位", "陌生"].iter().any(|w| m[..*s].ends_with(w)) && out.iter().any(|o| l.contains(&o.name.as_str()) || l.contains(&o.tie.as_str())) { continue }
            out.push(One { name: n.clone(), tie: tie.clone(), at: *s }) }
    }
    // 两个剑客、两位老人：分开记
    if let [one] = &out[..] && one.tie.is_empty() && TERM.is_match(&one.name) && two_of(&m[..one.at]) { let (n, at) = (one.name.clone(), one.at); out = ["甲", "乙"].iter().map(|x| One { name: format!("{n}{x}"), tie: n.clone(), at }).collect() }
    // “我爷爷”“帮我拍”“我们公司”里没有我；引号里别人说的“我”也不是
    let own = NOT_ME.replace_all(&m, |c: &regex::Captures| "\u{1}".repeat(c[0].len())).into_owned(); if let Some(x) = MYSELF.find(&own) { let at = x.start() + x.as_str().find('我').unwrap_or(0); let k = out.iter().position(|o| o.at > at).unwrap_or(out.len()); out.insert(k, One { name: "我".into(), tie: String::new(), at }) }
    // 写明了谁是主角的，排第一个
    if let Some(c) = LEAD.captures(&m) { let g = c.get(1).unwrap(); let (s, e) = (g.start(), g.end()); let k = out.iter().position(|o| o.at >= s && o.at < e).or_else(|| out.iter().position(|o| g.as_str().contains(o.name.as_str())));
        if let Some(k) = k { let mut o = out.remove(k); let w = g.as_str(); if o.tie.is_empty() && w.ends_with(o.name.as_str()) && w.chars().count() <= 6 && !w.contains('的') { o.name = w.into() } out.retain(|x| x.name != "主角"); out.insert(0, o) } else if g.as_str().chars().count() <= 6 && !g.as_str().contains(|c| of(NOISE, c)) { out.retain(|x| x.name != "主角"); out.insert(0, One { name: g.as_str().into(), tie: String::new(), at: s }) } }
    if out.len() > 1 { let acts = m.match_indices("主角").any(|(p, w)| m[p + w.len()..].starts_with(|c| of(DOES, c) || of("和跟与正又从一", c))); out.retain(|o| o.name != "主角" || count("主角") > 1 || acts) }
    // 剧本那样写的“小满：“……””：开口的人就是片子里的人，哪怕只说了一句、别处没再提到
    re!(SPOKE, r"(?m)^[ \t]*([\p{Han}]{2,3})[：:]“"); for c in SPOKE.captures_iter(text) { let g = c.get(1).unwrap(); let n = g.as_str(); if namelike(n) && !n.ends_with(['说', '问', '喊', '答', '叫', '吼', '道', '嚷', '骂', '念', '笑', '哭']) && !["小心", "小时", "老是", "老实"].contains(&n) && !out.iter().any(|o| o.name == n || o.tie == n || o.name.ends_with(n) || n.ends_with(o.name.as_str()) || !o.name.is_empty() && n.starts_with(o.name.as_str()) || !o.tie.is_empty() && n.starts_with(o.tie.as_str())) { let k = out.iter().position(|o| o.at > g.start()).unwrap_or(out.len()); out.insert(k, One { name: n.into(), tie: String::new(), at: g.start() }) } }
    out.truncate(8); out
}
fn floor(t: &str, mut i: usize) -> usize { while i < t.len() && !t.is_char_boundary(i) { i += 1 } i }
/// “两个”“两位”“俩”
fn two_of(b: &str) -> bool { let b = b.trim_end(); ["两个", "两位", "两名", "俩", "二位"].iter().any(|w| b.ends_with(w)) }
/// 这段话里说到“两个剑客”“一对情侣”
pub fn pair(t: &str) -> bool { TERM.find_iter(t).any(|m| two_of(&t[..m.start()]) || PAIRS.iter().any(|p| p.0 == m.as_str())) }

/// 这个角色说的是不是话里认出的这个人
pub fn same(a: &Actor, o: &One) -> bool { let n = main_name(&o.name); [&a.name, &a.relation].into_iter().chain(&a.alias).map(|x| x.trim()).filter(|x| !x.is_empty()).any(|x| x == o.name || main_name(x) == n || !o.tie.is_empty() && kin(&o.tie) && main_name(x) == main_name(&o.tie)) || LOOSE.iter().find(|x| x.0 == n).is_some_and(|x| x.1.contains(&a.name.as_str())) }
/// 口播里对着镜头讲的人怎么称呼：“大家好，我是做了十年装修的老李”
pub fn host(t: &str) -> Option<String> {
    re!(IAM, r"我(?:是|叫)([^，。！？,!?\n]{1,24})"); let c = IAM.captures_iter(t).next()?; let x = c[1].trim().to_string(); if let Some(o) = people(&x).into_iter().filter(|o| x.ends_with(o.name.as_str())).next_back() { return Some(if !o.tie.is_empty() || TERM.find(&o.name).is_none_or(|m| m.len() != o.name.len()) { o.name } else { let w = x.rsplit('的').next().unwrap_or(&x).trim_start_matches("一个").trim_start_matches("一名").trim_start_matches("一位"); if w.chars().count() <= 6 { w.into() } else { o.name } }) }
    let w = x.rsplit('的').next().unwrap_or("").trim(); (2..=4).contains(&w.chars().count()).then(|| w.to_string()).filter(|w| w.chars().all(han) && !w.contains(|c| of(NOISE, c)) && t[..t.find(&c[0]).unwrap_or(0)].chars().count() < 20)
}
/// 几个名字写成一句：两个用“和”，再多用顿号。名字里自己带“和”的（小和尚、李和平）也用顿号
pub fn join(l: &[String]) -> String { if l.len() == 2 && !l.iter().any(|x| x.contains('和')) { l.join("和") } else { l.join("、") } }
/// 反过来拆开。以前都是用“和”连的，也认
pub fn apart(v: &str) -> Vec<String> {
    let cut = |v: &str, c: &[char]| v.split(c).map(str::trim).filter(|x| !x.is_empty()).map(String::from).collect::<Vec<_>>(); if v.contains('、') { return cut(v, &['、', '，']) }
    let l: Vec<String> = cut(&v.replace("和尚", "\u{1}"), &['和', '，']).into_iter().map(|x| x.replace('\u{1}', "和尚")).collect(); if l.iter().any(|x| x.chars().count() == 1 && x != "我") { cut(v, &['，']) } else { l }
}

// ---------------------------------------------------------------- 谁在这一段里
/// 女的 true，男的 false。只看称呼和写明的外形，名字不拿来猜
pub fn sex(a: &Actor) -> Option<bool> {
    let t = format!("{}　{}　{}", a.name, a.relation, a.features).replace("师父", "").replace("公主", "女").replace("仙女", "女"); let has = |l: &str| t.chars().any(|c| l.contains(c));
    if has("女妈母奶婆姐妹姑姨娘婶嫂妻媳妃妇") || ["太太", "闺蜜", "皇后", "丫鬟"].iter().any(|w| t.contains(w)) { return Some(true) }
    if has("男爸父爷哥弟叔伯舅兄汉郎") || ["外公", "老公", "公公", "阿公", "儿子", "孙子", "侄子", "丈夫", "王子", "国王", "皇帝", "和尚", "小伙", "先生", "老头", "少年", "道士", "书生"].iter().any(|w| t.contains(w)) { return Some(false) } None
}
/// 名字看着像男的还是女的：只用来排先后，不当真
fn lean(a: &Actor) -> Option<bool> { sex(a).or_else(|| { let c = a.name.chars().last()?; if a.name.starts_with('老') && a.name.chars().count() == 2 { return Some(false) } if "芳丽娟娜婷燕霞梅兰倩琳莉静妍娇媛婉薇蕾莹芸雅怡嫣妮娅珊瑶萍莲菊琴瑛琪萱柔凤香秀雯茹蓉茜晴玲慧雪雨".contains(c) { Some(true) } else if "强伟军刚勇磊涛杰鹏斌波峰龙虎辉国浩超凯亮健铁柱根贵福雷川".contains(c) { Some(false) } else { None } }) }
/// 这个人在文字里会怎么写：名字、称呼、以前的名字、“林小满”的“小满”、“陈阿婆”的“阿婆”、“妈妈”的“我妈”
fn forms(d: &Doc, k: usize) -> Vec<String> {
    let a = &d.actors[k]; let mut v: Vec<String> = vec![]; let mut add = |x: &str| { let x = x.trim(); let n = x.chars().count(); if (n > 1 || n == 1 && x == a.name.trim()) && n <= 12 && !v.iter().any(|y| y == x) { v.push(x.into()) } };
    add(&a.name); if a.relation.trim().chars().count() <= 6 { add(&a.relation) } for x in &a.alias { add(x) } let base: Vec<String> = [&a.name, &a.relation].into_iter().chain(&a.alias).map(|x| x.trim().to_string()).collect();
    for b in &base { for g in SAME.iter().filter(|g| g.contains(&b.as_str())) { for x in g.iter().filter(|x| x.chars().count() > 1) { add(x) } } }
    let n: Vec<char> = a.name.trim().chars().collect(); if n.len() == 3 && (of(SUR, n[0]) || of(RARE, n[0])) && !TERM.is_match(&n[1..].iter().collect::<String>()) { add(&n[1..].iter().collect::<String>()) }
    if let Some(m) = TERM.find_iter(a.name.trim()).last().filter(|m| m.end() == a.name.trim().len() && m.start() > 0) { let w = m.as_str(); if !d.actors.iter().enumerate().any(|(j, o)| j != k && [&o.name, &o.relation].iter().any(|x| x.contains(w))) { add(w) } } v
}
pub struct Hit { pub s: usize, pub e: usize, pub k: usize, /** 只是提到，人不在这里 */ pub away: bool }
/// 一段话里提到了片子里的哪些人，照先后。“林川妈”“林川的妹妹”说的不是林川，“小林子”说的不是小林
pub fn hits(d: &Doc, t: &str) -> Vec<Hit> {
    const MA: [&str; 11] = ["妈", "爸", "爹", "娘", "母亲", "父亲", "奶奶", "爷爷", "外婆", "外公", "姥"]; const TIE: [&str; 14] = ["妹", "弟", "哥", "姐", "女儿", "儿子", "妻子", "丈夫", "老婆", "老公", "朋友", "同事", "同学", "邻居"];
    let mut v: Vec<Hit> = vec![]; if t.is_empty() { return v } let terms: Vec<(usize, usize)> = TERM.find_iter(t).map(|m| (m.start(), m.end())).collect();
    for k in 0..d.actors.len() { for f in forms(d, k) { let term = TERM.find(&f).is_some_and(|m| m.len() == f.len());
        for (s, _) in t.match_indices(f.as_str()) {
            let e = s + f.len(); let next = &t[e..]; let of = next.strip_prefix('的'); let starts = |x: &str, l: &[&str]| l.iter().any(|k| x.starts_with(k));
            if f == "我" { if next.starts_with(['们', '家', '爸', '妈', '爷', '奶', '哥', '姐', '弟', '妹']) || starts(next, &["外婆", "外公", "姥", "女儿", "儿子", "老公", "老婆", "朋友", "同学", "同事"]) { continue } }
            else if starts(of.unwrap_or(next), &MA) || of.is_some_and(|x| starts(x, &TIE)) { continue }
            if term && terms.iter().any(|x| (x.0, x.1) != (s, e) && x.0 <= s && e <= x.1) { continue } // 老师傅里的“老师”
            v.push(Hit { s, e, k, away: away(t, s, e).is_some() })
        } } }
    // 同一处认出好几种写法的，留最长的
    let keep: Vec<bool> = v.iter().enumerate().map(|(i, h)| !v.iter().enumerate().any(|(j, o)| i != j && o.s <= h.s && h.e <= o.e && (o.e - o.s > h.e - h.s || (o.s, o.e, o.k) == (h.s, h.e, h.k) && j < i))).collect(); let mut it = keep.into_iter(); v.retain(|_| it.next().unwrap()); v.sort_by_key(|h| (h.s, h.k)); v
}
/// 这几个字里有没有动作：“大话西游里”“中秋夜”没有，自己拍不成一镜
pub fn doing(t: &str) -> bool { t.contains(|c| "在是有推拉拿放坐站走跑跳看望回转抬伸打关开掏翻捡抱举蹲躺趴醒笑哭叹想找等递接穿戴脱洗擦切煮吃喝写读画唱骑敲按挂说喊问冲追躲跪摸拍抓摔扔落飞飘亮响停来去到追练睡".contains(c)) }
const MANY: [&str; 21] = ["四个人", "仨", "两人", "二人", "三人", "两个人", "三个人", "俩人", "他们", "她们", "双方", "彼此", "打斗", "对打", "交手", "对攻", "激战", "混战", "缠斗", "厮杀", "一家人"];
const ALL: [&str; 6] = ["大家", "所有人", "众人", "全家", "每个人", "一家人"];
fn plain(t: &str) -> String { ["其他", "吉他", "他乡", "其它"].iter().fold(t.to_string(), |t, w| t.replace(w, &"\u{1}".repeat(w.len()))) }
/// 这几个字里有没有说到人
pub fn hit(t: &str) -> bool { someone(t) || !people(t).is_empty() }
/// 这几个字说的就是一个人：“卖火柴的小女孩”。“老板椅”“宝宝霜”不是
pub fn folk(t: &str) -> bool { people(t).iter().any(|o| [&o.name, &o.tie].iter().any(|n| !n.is_empty() && (t.ends_with(n.as_str()) || t.contains(&format!("的{n}"))))) }
/// 没点名，但说到了人
pub fn someone(t: &str) -> bool { let t = plain(t); ["他", "她", "彼此", "对方"].iter().chain(&MANY).any(|w| t.contains(w)) }
pub fn many(t: &str) -> bool { MANY.iter().any(|w| t.contains(w)) }
/// 说的是几个人；“他们”“大家”不是准数
fn howmany(t: &str) -> usize { if ["三人", "三个人", "仨"].iter().any(|w| t.contains(w)) { 3 } else if t.contains("四个人") || t.contains("四人") { 4 } else if ["两人", "二人", "两个人", "俩人", "双方", "彼此", "打斗", "对打", "交手", "对攻", "激战", "缠斗"].iter().any(|w| t.contains(w)) || pair(t) { 2 } else { 0 } }
/// 没写是谁在做：“推开门，走进屋里”接着上一句的人；“桌上摆着一桌菜”说的是东西
fn lacks(t: &str) -> bool { acts(t) || head(&t.trim_start_matches(|c: char| !c.is_alphanumeric()).chars().collect::<Vec<_>>(), &["终于", "忽然", "突然", "然后", "最后", "接着", "这时", "慢慢", "轻轻", "悄悄", "默默", "一个人", "独自", "全程", "一边", "一路", "一直", "手里", "手上", "眼里", "眼眶", "眼泪", "脸上", "嘴角", "手指", "指尖", "目光", "仍然", "依然", "依旧", "继续", "刚刚", "差点", "不小心", "没有", "没"]) }
/// 开头就是动作，没写谁做的：“遇到了小熊和小狐狸”
fn acts(t: &str) -> bool {
    re!(WHEN, r"^(?:(?:每天|每晚|每年|每次|有一天|那天|这天|当天|第[一二三四五\d]+天|一早|一大早|大清早|凌晨|清晨|早上|早晨|上午|中午|下午|傍晚|黄昏|晚上|深夜|半夜|夜里|今天|昨天|后来|[一二两三四五六七八九十\d]+点(?:半|多|钟|整)?|[一二两三四五六七八九十\d]+(?:天|年|个月|个?小时|分钟)(?:后|以后|之后)|下班后|放学后|饭后|睡前)[，,]?)+"); let t = WHEN.replace(t.trim_start_matches(|c: char| !c.is_alphanumeric()), "").into_owned(); let t = &t[..];
    const ACT: &str = "在起遇碰见陪带送救帮推拉拿放坐站走跑跳看望回转低抬伸打关开掏翻捡抱举蹲躺趴醒笑哭叹想找等递接穿戴脱洗擦切煮吃喝写读画唱骑敲按拨挂说喊问又再还正把被对朝往在从跟和咬皱闭睁眨挥握牵松停愣赶追冲躲跪摸拍指塞抽点摇攥盯靠倚掀迈踩踏爬扑抓摔扔换系扣解收装背提拎端倒盛夹尝嚼吞吐吹擤揉搓捂捏拧撕折叠拆";
    let c: Vec<char> = t.trim_start_matches(|c: char| !c.is_alphanumeric()).chars().collect(); let Some(&a) = c.first() else { return false }; if head(&c, &["灯", "门", "回忆", "画面", "开场", "想象", "背景", "背后", "提示", "收音", "跑道", "站台", "走廊", "看台", "打字", "关东", "装修", "夹克", "吹风", "解说", "停车", "转角", "在场", "起风", "起雾", "起火", "起点", "放晴", "停电", "打雷", "打烊"]) { return false }
    ACT.contains(a) || head(&c, &["加班", "上班", "下班", "出门", "进门", "起床", "睡着", "睡觉", "吃饭", "微笑", "流泪", "发呆", "沉默", "失眠", "奔跑", "散步", "洗澡", "刷牙", "上车", "下车", "上楼", "下楼", "出差", "搬家", "辞职", "毕业", "结婚", "求婚", "分手", "和好", "道歉", "道别", "告别", "练习", "训练", "比赛", "考试", "上学", "放学", "上课", "下课"])
}
/// 顺着故事往下读，记着“他”“她”说的是谁
#[derive(Default, Clone)]
pub struct Trail { last: Vec<usize>, told: Vec<usize> }
impl Trail {
    /// “他”“她”是片子里的哪一个：先看这句里刚说到的，再看上一句。对得上的不止一个就不猜（guess 时给最像的那个）
    fn it(&self, d: &Doc, she: bool, near: &[usize], guess: bool, not: Option<usize>) -> Option<usize> {
        let fit = |k: &usize| d.actors[*k].name.trim() != "我" && sex(&d.actors[*k]).is_none_or(|s| s == she) && Some(*k) != not; let one = |l: Vec<usize>| if let [k] = l[..] { Some(k) } else { None };
        let uniq = |l: &[usize]| { let mut v: Vec<usize> = vec![]; for k in l { if fit(k) && !v.contains(k) { v.push(*k) } } v };
        // 刚说到的只有一个、名字却一看就对不上（“她”和老周），片子里又另有对得上的人：不是这一个，往前找
        let odd = |k: &usize| lean(&d.actors[*k]).is_some_and(|s| s != she); let better: Vec<usize> = (0..d.actors.len()).filter(|k| fit(k) && !odd(k)).collect(); let mut skipped = false;
        for l in [near, &self.last[..], &self.told[..]] { let mut u = uniq(l); if skipped { u.retain(|k| !odd(k)) } if u.is_empty() { continue } if u.len() == 1 && odd(&u[0]) && !better.is_empty() { skipped = true; continue } if let Some(k) = one(u.clone()).or_else(|| one(u.iter().copied().filter(|k| sex(&d.actors[*k]) == Some(she)).collect())) { return Some(k) } let likely: Vec<usize> = u.iter().copied().filter(|k| lean(&d.actors[*k]).is_none_or(|s| s == she)).collect(); if likely.len() == 1 && guess { return Some(likely[0]) } return if guess { u.first().copied() } else { None } }
        if skipped { one(better) } else { one(uniq(&(0..d.actors.len()).collect::<Vec<_>>())) }
    }
    /// 这一段拍的是谁。看不出来的是空的；读完记住，留给下一段
    pub fn read(&mut self, d: &Doc, t: &str) -> Vec<String> {
        let m = mask(t); let hit = hits(d, &m); let p = plain(&m); let mut v: Vec<(usize, usize)> = hit.iter().filter(|h| !h.away).map(|h| (h.s, h.k)).collect(); let mut lost = false;
        for (s, c) in p.char_indices().filter(|x| "他她它".contains(x.1)) {
            let next = &p[s + c.len_utf8()..]; if next.starts_with('们') { v.extend(if self.last.len() > 1 { self.last.clone() } else if d.actors.len() <= 3 { (0..d.actors.len()).collect() } else { self.told.clone() }.into_iter().map(|k| (s, k))); continue }
            if away(&p, s, s + c.len_utf8()).is_some() { continue } let near: Vec<usize> = { let mut l: Vec<(usize, usize)> = hit.iter().filter(|h| h.s < s).map(|h| (h.s, h.k)).collect(); l.dedup_by_key(|x| x.1); l.into_iter().map(|x| x.1).collect() };
            if c == '它' { if let Some(k) = near.iter().chain(&self.last).chain(&self.told).copied().find(|k| list(BEAST).any(|b| d.actors[*k].name.contains(b) || d.actors[*k].relation.contains(b))) { v.push((s, k)) } continue }
            // “孙子给他切蛋糕”：他不是孙子自己
            let lo = floor(&p, s.saturating_sub(600)); let from = p[lo..s].rfind(['，', '。', '！', '？', '；']).map_or(lo, |i| lo + i + 3); let not = ["给", "对", "向", "把", "被", "帮", "替", "为", "跟", "和", "与", "陪", "让", "叫", "拉着", "抱着", "看着", "扶着", "望着", "牵着", "问", "找", "等", "送", "接"].iter().any(|w| p[..s].ends_with(w)).then(|| hit.iter().rev().find(|h| h.s < s && h.s >= from && !h.away).map(|h| h.k)).flatten();
            match self.it(d, c == '她', &near, false, not) { Some(k) => v.push((s, k)), None => lost = true }
        }
        if ALL.iter().any(|w| m.contains(w)) && v.is_empty() { v = (0..d.actors.len()).map(|k| (0, k)).collect() }
        else if v.iter().map(|x| x.1).collect::<std::collections::BTreeSet<_>>().len() < 2 && (many(&m) || pair(&m)) { let (n, all) = (howmany(&m), d.actors.len()); let l: Vec<usize> = if self.last.len() > 1 && (n == 0 || self.last.len() == n) { self.last.clone() } else if n == 0 && self.told.len() > 1 { self.told[..self.told.len().min(4)].to_vec() } else if n > 0 && all > n && self.told.len() >= n { self.told[..n].to_vec() } else { (0..all.min(n.max(3))).collect() }; let at = v.first().map_or(0, |x| x.0); v.extend(l.into_iter().map(|k| (at, k))) }
        v.sort(); let mut l: Vec<usize> = vec![]; for (_, k) in v { if !l.contains(&k) { l.push(k) } }
        if l.is_empty() && !lost && !m.contains("空镜") && lacks(&m) { l.clone_from(&self.last); if l.is_empty() && self.told.is_empty() && d.actors.len() == 1 { l.push(0) } } // 第一句就省了人名，片子里又只有一个人
        else if !l.is_empty() && !lost && acts(&m) && !m.starts_with(|c| "他她".contains(c)) { let mut o = self.last.clone(); o.retain(|k| !l.contains(k)); o.append(&mut l); l = o } // “遇到了小熊”：遇到的是上一句那个人
        if !l.is_empty() { self.last.clone_from(&l); for k in l.iter().rev() { self.told.retain(|x| x != k); self.told.insert(0, *k) } } else if lost { self.last.clear() }
        l.into_iter().map(|k| d.actors[k].id.clone()).collect()
    }
    /// 引号前那半句是谁开的口。before 是同一句里更前面的话。给出 (确定的, 最像的)。not 是刚说完上一句的人：紧接着的“他说”多半是另一个
    pub fn mouth(&self, d: &Doc, before: &str, half: &str, not: Option<&str>) -> (Option<String>, Option<String>) {
        re!(TO, r"(?:对着?|向|跟|朝着?|冲着?|给|让|被|把|和|望着|看着|拉着|抱着|盯着|指着|问|拍了?拍|接到|接起|叫|[抱搂拉扶拦叫喊握抓拽揽挽搀牵]住|[看望转走跑扑冲迎]向|[递交塞送还遞]给|告诉|安慰|提醒|[扶背牵搂挽搀推拽瞪瞥]着|[看摸推摇碰捅抱亲]了[看摸推摇碰捅抱亲]|找到|遇见|遇到|看见|看到|见到|想起|听见|抱了抱|看了一眼|瞪了一眼)$"); let id = |k: usize| d.actors[k].id.clone(); let not = not.and_then(|n| d.actors.iter().position(|a| a.id == n));
        // prev 是同一句里更前面的话：“小满找到一封信，她念”，她就是小满
        let first = |prev: &str, t: &str| -> (Option<usize>, bool, bool) { // 这半句的主语、是不是“他”没认准、有没有写到人
            let hit = hits(d, t); let named = hit.iter().find(|h| !TO.is_match(t[..h.s].trim_end())).map(|h| (h.s, h.k)); let p = plain(t); let who = p.char_indices().find(|(s, c)| "他她".contains(*c) && !p[s + c.len_utf8()..].starts_with('们') && !TO.is_match(p[..*s].trim_end()));
            match (named, who) { (Some((a, k)), Some((b, _))) if a < b => (Some(k), false, true), (_, Some((s, c))) => { let near: Vec<usize> = hits(d, prev).iter().map(|h| h.k).chain(hit.iter().filter(|h| h.s < s).map(|h| h.k)).collect(); let k = self.it(d, c == '她', &near, false, not); (k, k.is_none(), true) } (Some((_, k)), None) => (Some(k), false, true), _ => (None, false, !hit.is_empty()) }
        };
        let like = |prev: &str, t: &str| self.it(d, plain(t).contains('她'), &hits(d, prev).iter().map(|h| h.k).collect::<Vec<_>>(), true, not).map(id);
        let (k, lost, _) = first(before, half); if let Some(k) = k { return (Some(id(k)), None) } if lost { return (None, like(before, half)) }
        // “有人喊”“门外传来一声”“广播里说”：是别人，不往刚说到的人身上靠
        re!(ELSE, r"有人|某人|别人|旁人|谁|那人|来人|另一个|另外一个|声音|一声|传来|人群|众人|大家|们|电话|听筒|话筒|广播|收音机|录音|对讲机|语音|喇叭"); if ELSE.is_match(half) || before.trim().is_empty() && ELSE.is_match(before) { return (None, None) } if half.contains("对方") { return (None, match (&self.last[..], d.actors.len()) { ([k], 2) => Some(id(1 - k)), _ => None }) }
        let mut end = before.len(); for t in before.rsplit(['，', ',', '；']) { let prev = &before[..end - t.len()]; end = prev.trim_end_matches(['，', ',', '；']).len().max(prev.len().saturating_sub(3)); if t.trim().is_empty() { continue } let (k, lost, some) = first(prev, t); if let Some(k) = k { return (Some(id(k)), None) } if lost { return (None, like(prev, t)) } if some { break } }
        match &self.last[..] { [k] if Some(*k) != not => (if d.actors.len() == 1 || before.trim().is_empty() && half.trim().chars().count() <= 8 { Some(id(*k)) } else { None }, Some(id(*k))), _ if d.actors.len() == 1 && not.is_none() => (Some(id(0)), None), l => (None, l.iter().find(|k| Some(**k) != not).map(|k| id(*k))) }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn who(t: &str) -> String { people(t).into_iter().map(|o| if o.tie.is_empty() { o.name } else { format!("{}（{}）", o.name, o.tie) }).collect::<Vec<_>>().join("、") }
    fn cast(names: &[(&str, &str)]) -> Doc { let mut d = Doc::blank(); d.actors = names.iter().enumerate().map(|(i, (n, r))| Actor { id: format!("C{:02}", i + 1), name: n.to_string(), relation: r.to_string(), ..Default::default() }).collect(); d }
    /// 两个人的故事两个都认得；一个人不拆成两个；写了名字、称呼的归到一个人；引号里、照片里、“帮我”“我们镇上”里的不算
    #[test]
    fn everyone_in_the_story() {
        let mut bad = vec![]; for (t, want) in [("林川在码头等船，苏晴撑着伞走过来。", "林川、苏晴"), ("周野把花递给许念，许念没有接。", "周野、许念"), ("下班后，王芳在便利店碰见了李强，李强假装没看见她。", "王芳、李强"), ("李娜推门进来，陈默从背后抱住她", "李娜、陈默"), ("外婆在厨房包饺子，小雨趴在桌边看。", "外婆、小雨"),
            ("张伟和李娜在民政局门口拍了最后一张合照。", "张伟、李娜"), ("小雅和小宇在海边放烟花，小雅问：“你会记得今天吗？”", "小雅、小宇"), ("小明小红小刚三个人一起去爬山", "小明、小红、小刚"), ("小兔子波波第一次去上学，它很害怕，遇到了小熊和小狐狸，三个人成了好朋友。", "波波（小兔子）、小熊、小狐狸"),
            ("老师傅修了四十年钟表，徒弟第一天来。", "老师傅、徒弟"), ("李娜和张伟今天结婚，新娘叫李娜，新郎叫张伟，司仪请大家鼓掌", "李娜（新娘）、张伟（新郎）"), ("小和尚被师父罚站，偷偷看天上的云", "小和尚、师父"), ("少年将军带着最后三百人守城", "少年将军"),
            ("拍我们镇上最后一个打铁的王师傅，他今年71岁了，每天早上五点起来生火", "王师傅"), ("主角是夜班司机，凌晨三点在便利店门口吃泡面", "夜班司机"), ("大话西游里，至尊宝和紫霞在沙漠里告别，紫霞哭着说：“你看，那个人好像一条狗。”", "至尊宝、紫霞"), ("我爸60大寿，想拍个短片，孙子给他切蛋糕", "爸爸、孙子"),
            ("车上她翻出父亲寄来的一沓没拆的信", ""), ("墙上挂着外公的照片", ""), ("只有爷爷的位置空着。奶奶给空碗里夹了一块月饼。", "奶奶"), ("一个客人都没有。陈阿婆把豆花一碗一碗盛好", "陈阿婆"), ("警察和小偷在天台对峙", "警察、小偷"), ("警察陈峰追一个小偷", "陈峰（警察）、小偷"),
            ("老公求婚视频，他单膝跪地，我哭着点头", "老公、我"), ("妈妈给我煮了碗面", "妈妈、我"), ("我和我老公结婚十周年", "我、老公"), ("一对情侣在电影院分手", "男生（情侣）、女生（情侣）"), ("父子俩在河边钓鱼", "父亲（父子）、儿子（父子）"), ("我们是做工业机器人的，成立于2008年", ""),
            ("帮我想一个关于失眠的故事", ""), ("快递小哥在暴雨里送最后一单", "快递小哥"), ("马上跑到车站", ""), ("高兴地走了", ""), ("江边站着一排树", ""), ("小雨停了，天亮了", ""), ("方便的话早点来", ""), ("白天在店里，安静地擦桌子", ""), ("石头打在窗上", ""), ("金店关门了", ""),
            ("爷爷每天在村口等孙子放学", "爷爷、孙子"), ("他叫老周，是个修相机的师傅，她叫林小满。", "老周、林小满"), ("她是个护士，每天夜里骑车回家。", "护士"), ("老周是医生。妹妹在码头等他。", "老周、妹妹"), ("一个叫阿青的女孩推开门", "阿青（女孩）"), ("欧阳锋站在山顶", "欧阳锋"), ("林笑笑说她不走", "林笑笑"),
            ("拍一个老师傅和他的徒弟", "老师傅、徒弟"), ("女主林晚被未婚夫周铭当众退婚，转身发现自己是首富失散多年的女儿", "林晚（女主）、周铭（未婚夫）"), ("阿明在茶餐厅等了前女友阿欣一下午", "阿明、阿欣（前女友）"), ("保洁阿姨王姐其实是董事长，她当场开除了欺负新人的经理", "王姐（阿姨）、新人、经理"), ("新人小赵发现王姐是自己失散的母亲", "小赵（新人）、王姐"),
            ("便利店里小周在理货，一个醉汉推门进来", "小周、醉汉"), ("车到终点站，老陈叫醒小雅。小雅揉揉眼睛", "老陈、小雅"), ("竹林里，白衣剑客和黑衣刀客对决", "剑客、刀客"), ("女儿小雨今天第一次上台，孙子乐乐在台下鼓掌", "小雨（女儿）、乐乐（孙子）"), ("妈妈天天做饭，爸爸明明知道", "妈妈、爸爸"), ("院里石桌旁坐着一个老人", "老人"), ("窗外小雨下个不停", ""), ("小林冒雨把药送到医院门口", "小林"), ("他在农村长大", ""), ("就这样，老周一个人守着灯塔过了三十年", "老周"), ("老陈说车费不用补了，小雅把钱塞进投币箱", "老陈、小雅"), ("小雨敲了敲门，没有人应", "小雨"), ("我和小雨一起去上学，路上遇到了老师", "我、小雨、老师"), ("小雨转晴，孩子们跑出教室", "孩子"), ("小雨放学回家，外面下着小雨", "小雨"), ("老村长敲响了钟", "村长"), ("邻居说我爸妈去车站接我了", "邻居、爸爸、妈妈、我"), ("一个骗子在火车上骗一个老奶奶，结果老奶奶才是老江湖", "骗子、老奶奶")] { let g = who(t); if g != want { bad.push(format!("{t}\n   得到 {g}\n   应是 {want}")) } } assert!(bad.is_empty(), "\n{}", bad.join("\n"));
        for l in [vec!["小和尚", "师父"], vec!["李和平"], vec!["我", "妹妹"], vec!["甲乙", "丙丁", "戊己"]] { let l: Vec<String> = l.into_iter().map(String::from).collect(); assert_eq!(apart(&join(&l)), l) } assert_eq!(apart("我和妹妹和哥哥"), ["我", "妹妹", "哥哥"]);
    }
    /// 顺着读：她是林晚不是父亲；只是提到的不在画面里；说的是东西的没有人；两个人都算上；分不清的留空
    #[test]
    fn who_is_in_each_part() {
        let run = |d: &Doc, l: &[&str]| { let mut t = Trail::default(); l.iter().map(|x| t.read(d, x).iter().map(|i| d.name_of(i)).collect::<Vec<_>>().join("、")).collect::<Vec<_>>() };
        let d = cast(&[("林晚", ""), ("父亲", "")]); assert_eq!(run(&d, &["林晚推开门，看见父亲坐在黑暗里", "她把灯打开", "桌上摆着一桌凉了的菜", "父亲的手机亮着", "她坐下来，拿起筷子", "车上她翻出父亲寄来的一沓没拆的信", "两个人对视了三秒", "他低下头"]), ["林晚、父亲", "林晚", "", "父亲", "林晚", "林晚", "林晚、父亲", "父亲"]);
        let d = cast(&[("陈阿婆", ""), ("老赵", ""), ("儿子", "")]); assert_eq!(run(&d, &["一个客人都没有。阿婆把豆花一碗一碗盛好", "儿子站在门口", "阿婆没有说话，盛了一碗豆花推到他面前", "转身回了厨房"]), ["陈阿婆", "儿子", "陈阿婆、儿子", "陈阿婆、儿子"]);
        let d = cast(&[("林川", ""), ("苏晴", "")]); assert_eq!(run(&d, &["林川在码头等船，苏晴撑着伞走过来", "他把相机还给了她", "雨停了"]), ["林川、苏晴", "", ""]); let mut d = cast(&[("林小满", ""), ("老周", "")]); d.actors[0].alias = vec!["女孩".into()]; assert_eq!(run(&d, &["老周在修相机", "一个女孩抱着旧相机跑进店里", "小满愣住了"]), ["老周", "林小满", "林小满"]);
        let d = cast(&[("小满", ""), ("店主", "")]); assert_eq!(run(&d, &["第一天下雨", "小满在旧书店没等到他", "第二天放晴", "店主递给她一封信"]), ["", "小满", "", "店主、小满"]);
        let d = cast(&[("我", ""), ("老公", "")]); assert_eq!(run(&d, &["老公求婚，他单膝跪地", "我哭着点头", "我们公司的灯都灭了"]), ["老公", "我", ""]);
    }
    /// 谁开的口
    #[test]
    fn who_is_speaking() {
        let say = |d: &Doc, read: &str, before: &str, half: &str, not: Option<&str>| { let mut t = Trail::default(); t.read(d, read); let (a, b) = t.mouth(d, before, half, not); (a.map(|x| d.name_of(&x)).unwrap_or_default(), b.map(|x| d.name_of(&x)).unwrap_or_default()) };
        let d = cast(&[("老板娘", ""), ("老板", "")]); assert_eq!(say(&d, "老板娘和老板吵架", "", "老板娘把锅一摔", None).0, "老板娘"); assert_eq!(say(&d, "老板娘和老板吵架，老板娘把锅一摔", "老板愣了一下，", "笑着说", Some("C01")).0, "老板");
        let d = cast(&[("我", ""), ("老公", "")]); assert_eq!(say(&d, "老公求婚", "", "他单膝跪地说", None).0, "老公"); let d = cast(&[("妈妈", ""), ("我", "")]); assert_eq!(say(&d, "妈妈给我煮了碗面", "", "她说", None).0, "妈妈");
        let d = cast(&[("陈阿婆", ""), ("老赵", "")]); assert_eq!(say(&d, "老赵坐下来", "阿婆笑了笑，", "说", None).0, "陈阿婆"); let d = cast(&[("林晚", ""), ("父亲", "")]); assert_eq!(say(&d, "来接她的是父亲本人", "", "他说", None).0, "父亲");
        let d = cast(&[("小雨", ""), ("阿强", "")]); assert_eq!(say(&d, "小雨和阿强在吵架", "", "她说", None), (String::new(), "小雨".into())); assert_eq!(say(&d, "", "小雨回头，", "对阿强说", None).0, "小雨"); assert_eq!(say(&d, "", "", "阿强低着头，说", None).0, "阿强");
        let d = cast(&[("林晚", "")]); assert_eq!(say(&d, "林晚", "", "他说", Some("C01")).0, "");
        // 同一句前半截写了是谁的，不用问；写了两个人、分不出来的才问
        let d = cast(&[("小满", ""), ("店主", "")]); assert_eq!(say(&d, "", "小满在旧书店里找到一封信，", "她念", None).0, "小满"); assert_eq!(say(&d, "", "小满和店主面对面站着，", "她说", None).0, ""); let d = cast(&[("林川", ""), ("妹妹", "")]); assert_eq!(say(&d, "", "林川在码头等妹妹，", "她跑过来说", None).0, "妹妹");
    }
}
