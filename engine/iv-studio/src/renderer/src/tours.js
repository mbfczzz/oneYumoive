// The short guided tour behind each page's "?" button. Each step lights up a part of the page (at: a CSS selector,
// "step:<heading>" for a step card, or a list where the first one on screen wins). A step whose part isn't on screen
// is skipped. When a page changes, change its steps here too.
const tour = (title, ...steps) => ({ title, steps: steps.map(([at, title, text]) => (at ? { at, title, text } : { title, text })) })

export const TOURS = {
  home: tour('助手',
    [null, '从一句话开始', '说出想拍什么，助手会写提示词、拍镜头、剪片子。要花积分的步骤都会先问你。'],
    ['.chat-composer', '在这里说', '写一句话，或拖进图片和视频给它看。'],
    ['.chat-tabs', '历史和活动', '“历史”是以前的对话，“活动”是它做过的事，可以撤销。']
  ),
  create: tour('新建镜头',
    ['.create-kind', '视频还是图片', '“视频”生成带声音的镜头，“图片”生成静态图。'],
    ['.template-bar', '模板', '把常用的设置存成模板，下次一点就填好。“新建”会清空表单。'],
    ['.pk-create-start', '从什么开始', '文字、一张图片、人物和地点的图片，或一段要续写的视频。'],
    ['.mp-bar', '选模型', '每个模型都有样片和参考价，你确认以后才扣费。'],
    ['step:Who\'s in it', '谁出镜', '选一个角色，每个镜头里都是同一张脸。可以多选，第一个是主角。'],
    ['.create-step:has(.create-drop)', '参考素材', '先放图片或视频，再写提示词，写的时候就能照着素材来。'],
    ['.ref-card', '每张图是谁', '点一下卡片翻过来，写清楚这是谁、在画面里做什么。'],
    ['step:What happens', '发生了什么', '用大白话说，点“帮我写”变成提示词。输入 @ 可以带入角色或地点。'],
    ['.craft-open', '电影感', '胶片、镜头、光线和运镜都有图片可以对照，点一下就加进提示词。'],
    ['step:Shape and size', '画幅和时长', '画幅、秒数、清晰度，还有一次拍几条备选。'],
    [['.shot-card', '.create-dock'], '开始拍', '这里汇总你的设置和价格。拍完到镜头页里挑一条。']
  ),
  image: tour('新建图片',
    ['.create-kind', '视频还是图片', '现在是图片。要拍带声音的镜头，切到“视频”。'],
    ['.images-page .pk-create-start', '想做什么', '从文字或图片生成新图，或修改一张已有的图。'],
    ['step:The model', '选模型', '每张多少钱会先写清楚。'],
    [['step:What it shows', 'step:What to change', 'step:What the new picture shows'], '描述画面', '写想看到什么；改图时，写要改哪里、哪里保持不变。'],
    [['step:Shape and size', 'step:Shape and how many'], '画幅和张数', '选画幅、清晰度，以及一次出几张。'],
    [['.shot-card', '.create-dock'], '生成', '确认设置和价格，然后生成。'],
    ['.image-gallery', '你的图片', '点开一张，可以拿去当首帧、当参考图，或继续修改。']
  ),
  projects: tour('项目',
    ['.proj-start', '开始一个项目', '从想法、产品或一首歌开始，也可以只建一个空项目放文件。'],
    ['.proj-yours .pk-tools', '查找', '按类型、时间和画幅筛选。'],
    ['.proj-yours', '你的项目', '点开就从上次停下的地方继续。右上角的三个点里可以换封面、导出或删除。']
  ),
  project: tour('制作影片',
    ['.wiz-steps', '六个步骤', '想法、故事、演员和地点、分镜、拍摄、观看。随时可以回到前面的步骤。'],
    ['.wiz-page', '当前步骤', '按提示填写。不想从头写，可以先让模型起个草稿。'],
    ['.wiz-outfits', '服装', '给每个人定一套衣服，分镜和镜头里都会照着穿。'],
    ['.wiz-craft', '整部片子的风格', '选定胶片、镜头和光线，每个镜头都会带上。'],
    ['.wiz-scene-tools', '机位和连贯性', '按导演的方式给一场戏补机位，并检查服装、道具和光线是否前后一致。'],
    ['.wiz-settings', '用哪个模型', '分镜图和视频各用一个模型，单个镜头也可以另选。'],
    ['.wiz-panels', '分镜', '每格是一个镜头。点开可以改动作、机位和台词。'],
    ['.wiz-retry-failed', '重试没拍成的', '用原来的设置重拍失败的镜头，会先给你看价格。'],
    ['.wiz-shotlist', '镜头表', '存成文档或表格，方便发给别人。'],
    ['.wiz-foot', '下一步', '这一步满意了就往下走。开拍之前，可以先播放动态分镜看看节奏。']
  ),
  shots: tour('镜头',
    ['.stage-quick', '查找', '按名字或提示词里的字搜索。'],
    ['.library .pk-tools .wf-start', '按进度看', '等你挑的、正在生成的和已完成的，各有几个。'],
    ['.pk-filters-btn', '筛选', '按时间、类型、人物和画幅缩小范围。'],
    ['.pk-shot', '已完成的镜头', '鼠标移上去播放，点开看全部备选。'],
    ['.ms-toggle', '批量选择', '选中多个一起删除，删除前会列出清单。']
  ),
  shot: tour('一个镜头',
    ['.pk-shot-strip', '这个镜头', '用了什么素材、进行到哪一步、用的哪个模型。'],
    ['.shot-actions', '再拍一次', '改一改上次的设置，重新生成到同一个镜头里。'],
    ['.candidates', '备选', '逐条看，也可以标记几条并排比较。'],
    ['.take-pick', '选用', '选中最好的一条，下面会出现完成它的选项。'],
    ['.pk-earlier', '以前拍的', '点开可以看早先的备选。'],
    ['.versions-card', '成片', '放大后的版本都在这里，可以同步播放对比。'],
    ['.version-carry', '接着拍', '从这条的结尾继续往下拍，人物和画幅保持不变。'],
    ['.version-lastframe', '取最后一帧', '存成图片，当作下一个镜头的首帧。']
  ),
  edits: tour('剪辑',
    ['.pk-edit-start', '新建剪辑', '空白时间线、影片的粗剪，或你拍好的镜头，打开的是同一条时间线。'],
    [['.pk-edit-going', '.pk-edit-done'], '你的剪辑', '每条都有时间线缩略图，点开继续剪。']
  ),
  editor: tour('剪辑台',
    ['.ed-bin', '素材', '这条剪辑里用到的，还有整个素材库。文件和标题也从这里加。'],
    ['.ed-monitor', '监看', '点素材可以先预览。用 I 和 O 标出入点、出点，再放进时间线。'],
    ['.ed-effects', '设置', '选中片段时，这里是它的设置；没选中时，是整条剪辑的格式、帧率和响度。'],
    ['.ed-toolbar', '工具', '选择 V、剃刀 C、波纹 B、滚动 N，旁边是吸附和缩放。'],
    ['.ed-tl-wrap', '时间线', '拖动片段移动或修剪。右键可以续拍、重拍或改画面，空隙也能右键补一段。'],
    ['.ed-handoff', '交给别的软件', '导出 Premiere、达芬奇和 Final Cut 能打开的时间线，素材一起打包。'],
    ['.ed-export', '导出', '生成最终的 MP4。']
  ),
  workflows: tour('工具',
    ['.wf-start', '你手上有什么', '选视频、照片、歌曲或想法，只留下用得上的工具。'],
    ['.wf-group', '挑一个工具', '卡片上写着放进去什么、出来什么。'],
    ['.wf-actions', '看例子', '先看用它做出来的真实例子，再决定用不用。']
  ),
  videofix: tour('改视频',
    ['step:要做什么', '选一件事', '换人、换场景、放大、换声音，或让照片动起来。'],
    [['step:视频', 'step:照片'], '放素材', '拖进来，或从素材库里选。视频可以只截取其中一段。'],
    [['.shot-card', '.create-dock'], '确认再做', '先看时长和价格，确认以后才开始。原片不会改动。']
  ),
  sequences: tour('连续镜头',
    ['.create-layout, .stage-panel', '新建一场戏', '起个名字，下一步写每个镜头。'],
    ['.tool-shelf', '你的连续镜头', '点开其中一个，接着上次的地方做。']
  ),
  sequence: tour('一场戏',
    ['step:整场戏', '整场戏', '地点、人物和光线写在这里，每个镜头都会带上。'],
    ['step:镜头', '镜头', '从上到下依次拍。接着上一个拍的，会用上一个的最后一帧开头。'],
    [['.shot-card', '.create-dock'], '拍摄', '看总价，拍完放进剪辑。']
  ),
  keyframes: tour('关键帧',
    ['.stage-panel', '放几张图片', '按顺序放进来，相邻两张之间会连成一段动作。'],
    ['.tool-shelf', '你的关键帧视频', '点开其中一个，接着上次的地方做。']
  ),
  'keyframes-project': tour('一条关键帧视频',
    ['.kf-strip', '图片顺序', '拖动换位置，点中间的箭头设置那一段。'],
    ['step:怎么动', '怎么动', '一两句话说清气氛和镜头，每一段都照着来。'],
    ['step:每一段', '每一段', '可以单独改时长和动作，不满意只重做这一段。'],
    [['.shot-card', '.create-dock'], '生成', '看总价，做完放进剪辑。']
  ),
  framerepair: tour('修帧',
    ['step:The video', '放一段视频', '拖进来，或从最近生成的里面选。'],
    ['step:Who redraws the frames', '谁来重画', '由中转站里的图片模型重画，发送之前先显示价格。'],
    [['.shot-card', '.create-dock'], '修复', '找出手和脸不对的帧，圈住要修的地方，只重画这一块。原片不会改动。']
  ),
  reel: tour('卡点短片',
    ['step:What you bring', '图片和歌', '图片按这个顺序播放，节拍会自动找出来。'],
    ['step:How', '节奏', '每张停留大约 3 秒、2 秒或 1 秒，切换都落在拍子上。'],
    ['step:What you get', '画幅和名字', '选画幅，起个名字。'],
    [['.shot-card', '.create-dock'], '生成', '会变成一条普通剪辑，可以接着修剪和导出。']
  ),
  shinobi: tour('智能剪辑',
    [['.sh-setup', '.stage-panel'], '新建', '起个名字就能开始。第一次用要先安装，点一下即可。'],
    ['.tool-shelf', '你的影片', '点开其中一个，接着上次的地方做。']
  ),
  'shinobi-film': tour('一部智能剪辑',
    ['step:What you bring', '说明和素材', '写清楚想要什么样的片子，再加图片、视频和音乐。'],
    ['step:How', '初剪', '选一种风格，一键剪出第一版。'],
    ['step:What you get', '渲染和检查', '调整画幅、时长和文字，渲染后送进剪辑台。']
  ),
  rebuild: tour('重制',
    ['step:原片', '放一段视频', '最长 2 分钟。拆成镜头这一步不扣积分。'],
    ['step:想改什么', '想改什么', '可以空着，只照原样重拍。'],
    ['.tool-shelf', '你的重制', '点开其中一个，接着上次的地方做。']
  ),
  'rebuild-project': tour('一次重制',
    ['.flow-progress', '进度', '从拆镜头到剪回成片，做到哪一步一目了然。'],
    [['step:每个镜头怎么做', 'step:镜头'], '每个镜头怎么做', '保留原片还是重拍，由你决定。'],
    ['step:首帧', '首帧', '左边是原片，右边是重拍要用的画面。'],
    ['step:重拍的镜头', '重拍的镜头', '不满意的拿掉，再拍一次。']
  ),
  sizzle: tour('网站宣传片',
    ['.sz-capture', '填网址', '打开网站，存下真实的画面、颜色和文案。这一步不花钱。'],
    ['.tool-shelf', '你的宣传片', '点开其中一个，接着上次的地方做。']
  ),
  'sizzle-project': tour('一支宣传片',
    ['.flow-progress', '进度', '从网站到成片，做到哪一步一目了然。'],
    ['step:想要什么样的片子', '写分镜', '说说重点、时长和要不要旁白，由文字模型按网站的内容来写。'],
    ['step:分镜', '分镜', '每个镜头都能改、能删、能换顺序。确认之后才开始制作。']
  ),
  musicvideo: tour('音乐视频',
    ['.mv-guide-start', '三个问题', '选歌、说想法、选谁出演，然后自动排好每一场。'],
    ['.tool-shelf', '你的音乐视频', '点开其中一个，接着上次的地方做。']
  ),
  'musicvideo-project': tour('一支音乐视频',
    ['.mv-tl-editor', '歌和场景', '播放歌曲，点一场打开它。拖动两场之间的线可以改切点，会对齐小节。'],
    ['.mv-tabs', '五个标签', '想法、歌曲、演员、场景和剪辑，做完的会打勾。'],
    ['.mv-scene2', '一场戏', '写清发生什么、谁出镜，拍几条再挑最好的。'],
    ['.mv-top-actions', '一起做', '写好所有场景、一起拍，再合成一条剪辑。']
  ),
  anime: tour('动画',
    ['.anime-styles', '画风', '选一次，之后每一场都用这个画风。'],
    ['step:The scene', '这一场', '写谁出镜、发生了什么。'],
    ['.mp-bar', '选模型', '看样片和参考价，再决定用哪个。'],
    [['.shot-card', '.create-dock'], '生成', '确认价格后开始，拍完到镜头页里挑。']
  ),
  animalcam: tour('动物镜头',
    ['.ac-new', '选一种类型', '地点、声音和拍法会按类型填好，之后都能改。'],
    ['.tool-shelf', '你的动物镜头', '点开其中一个，接着上次的地方做。']
  ),
  'animalcam-project': tour('一条动物镜头',
    ['step:你的动物', '你的动物', '它是谁、多大、穿什么。做一张设定图，每次拍都是同一只。'],
    ['step:想法', '想法', '写一句话，或让模型出几个主意。'],
    ['.ac-more', '更多细节', '谁在拍、在哪里、有哪些声音，已经按类型填好。'],
    ['step:检查和拍摄', '检查和拍摄', '补齐列出来的几处，拍出来更像真的。']
  ),
  characters: tour('角色',
    ['.pk-cast', '你的演员', '每个镜头里都是同一张脸。点开看详情，或直接用他们拍镜头。'],
    ['.pk-make', '新建角色', '现成的演员、一段描述或几张照片，都能做成角色。']
  ),
  'character-profile': tour('一个角色',
    ['.bible-head', '名字和介绍', '写一句话说明这是谁。'],
    ['.bible-tabs', '三个标签', '“外貌”写长相和声音，“图片”放正脸和其他角度，“镜头”是出演过的。'],
    ['.bible-head-actions', '拍一个镜头', '打开新建镜头，并选好这个角色。']
  ),
  audio: tour('声音',
    ['.pk-audio-kinds', '做点什么', '选歌曲、音效、台词或音色，说说想要什么样的。'],
    ['.pk-audio-waiting', '等你处理', '正在做的、没做成的，以及还没有声音的角色。'],
    ['.pk-audio-tools', '四个工具', '音色、台词、音乐和音效，各有自己的页面。']
  ),
  voices: tour('音色',
    [['.pk-voice-group', '.voice-grid'], '你的音色', '试听、改名，或交给一个角色。'],
    ['.pk-voice-starts', '新音色', '用文字描述，或上传一段录音。用真人的声音，要先得到本人同意。'],
    ['.audio-card', '生成', '听几条，留下最合适的。']
  ),
  lines: tour('台词',
    [['.pk-voice-picker', '.composer'], '谁来说', '先选一个音色。'],
    [['.composer-text', '.composer'], '说什么', '一字一句照写，按 Ctrl+Enter 生成。'],
    ['.track-list', '你的台词', '试听，或放进镜头里让角色对口型。']
  ),
  music: tour('音乐',
    ['.pk-music-starts', '新音乐', '写氛围或风格，生成不带人声的配乐；写歌词，生成有人演唱的歌曲。'],
    ['.composer label.field', '风格', '类型、情绪、乐器和人声。'],
    ['.composer div.field', '歌词', '用 [Verse]、[Chorus] 这类标记分段，或打开“纯音乐”。'],
    ['.composer-foot', '生成', '做好的歌出现在下面，可以放进剪辑或镜头。']
  ),
  sounds: tour('音效',
    ['.pk-sound-starts', '新音效', '从文字开始，或给一段视频配声音。'],
    ['.sound-kinds', '哪一种', '音效、环境声、单音或循环。'],
    ['.composer label.field', '描述声音', '什么东西发出的、在什么地方。'],
    ['.composer-foot', '生成', '做好的会出现在下面，可以放进剪辑。']
  ),
  library: tour('素材库',
    ['.stage-quick', '搜索', '视频、图片、歌曲和台词都在这里，也能按提示词里的字搜。'],
    ['.media-library .pk-tools .wf-start', '按类型看', '每类各有几个。'],
    ['.pk-filters-btn', '筛选', '按时间、来源、人物和画幅缩小范围。'],
    ['.lib-tile', '一格是一件作品', '点一下选中，双击放大看每个版本。'],
    ['.ms-toggle', '批量选择', '选中多个一起删除，删除前会列出清单。']
  ),
  viewer: tour('查看作品',
    ['.viewer-stage', '放大看', '左右方向键换版本，上下方向键换作品。'],
    ['.viewer-details', '怎么做出来的', '设置、用时、价格和提示词，可以复制。'],
    ['.viewer-versions', '全部版本', '点一个来看。'],
    ['.viewer-reuse', '再做一次', '带着同样的设置打开新建页。'],
    ['.viewer-to-edit', '放进剪辑', '加到新的或已有的剪辑里。']
  ),
  tray: tour('生成队列',
    ['.render-tray-queue', '排队中', '每个任务用的模型和价格。'],
    ['.render-tray-row', '每个任务', '点开查看，或停止还没开始的任务。']
  ),
  incognito: tour('隐私空间',
    ['.incog-points', '单独的空间', '在里面做的东西，不会出现在平时的页面里。'],
    ['.incog-go', '进入', '页面会重新载入。退出后回到平时的空间。']
  ),
  chat: tour('对话',
    ['.chat-tabs', '对话、历史和活动', '“活动”列出助手做过的事，可以撤销。'],
    [['.chat-setup', '.cmp-button'], '模型', '用你在中转站里选的文本模型。'],
    ['.chat-composer', '说点什么', '它知道你正在看哪一页。把文件拖进来，它也能看到。']
  ),
  settings: tour('设置',
    ['.set-nav', '目录', '点一项，跳到对应的位置。'],
    ['.set-find', '查找设置', '输入一个词，只显示相关的设置。'],
    ['#set-you', '称呼', '你的名字和助手的名字，对话里会用到。'],
    ['#set-access', '显示和无障碍', '界面大小、大号文字、高对比度和减弱动效，改了立即生效。'],
    ['#set-writer', '谁来写提示词', '默认用你在中转站里选的文本模型。']
  ),
  space: tour('存储空间',
    [null, '空间用在哪里', '清理之前会列出每个文件，你确认以后才动。'],
    ['#set-space-clean', '清理', '旧的备选、已删除镜头留下的文件，会先移到回收站。'],
    ['#set-space-shots', '按镜头看', '占用最多的镜头，以及能腾出多少。']
  )
}

// The page each page tour lives on (as App.jsx's iv:go takes it), for "Show me where" from the chat: an agent names a
// tour and one of its steps (show_in_app), and IV Studio goes there and lights that one part up. Pages about one item
// (a shot, a film, an edit) need its id, so they aren't places to show.
export const TOUR_PAGES = {
  home: { page: 'home', section: 'video' },
  create: { page: 'create', section: 'video', create: 'video' },
  image: { page: 'create', section: 'video', create: 'image' },
  projects: { page: 'projects', section: 'video' },
  shots: { page: 'library', section: 'video' },
  edits: { page: 'edits', section: 'video' },
  workflows: { page: 'workflows', section: 'video' },
  sequences: { page: 'sequences', section: 'video' },
  reel: { page: 'reel', section: 'video' },
  shinobi: { page: 'shinobi', section: 'video' },
  rebuild: { page: 'rebuild', section: 'video' },
  sizzle: { page: 'sizzle', section: 'video' },
  musicvideo: { page: 'musicvideo', section: 'video' },
  anime: { page: 'anime', section: 'video' },
  keyframes: { page: 'keyframes', section: 'video' },
  animalcam: { page: 'animalcam', section: 'video' },
  videofix: { page: 'videofix', section: 'video' },
  framerepair: { page: 'framerepair', section: 'video' },
  characters: { page: 'characters', section: 'video' },
  settings: { page: 'settings', section: 'video' },
  space: { page: 'space', section: 'video' },
  library: { page: 'media', section: 'video' },
  audio: { page: 'audio', section: 'audio' },
  voices: { page: 'voices', section: 'audio' },
  lines: { page: 'lines', section: 'audio' },
  music: { page: 'music', section: 'audio' },
  sounds: { page: 'sounds', section: 'audio' }
}
// Every place an agent can show: { where (a tour), page (its title), spot (a step's title), about (its words) }.
export const placesToShow = () =>
  Object.keys(TOUR_PAGES).flatMap((where) => (TOURS[where]?.steps || []).filter((s) => s.at).map((s) => ({ where, page: TOURS[where].title, spot: s.title, about: s.text })))
// The one-step tour that shows a place: go to its page, light up its part, say what to do there.
export function spotTour({ where, spot, say }) {
  const step = TOURS[where]?.steps.find((s) => s.title === spot && s.at)
  if (!TOUR_PAGES[where] || !step) return null
  return { id: `spot:${where}`, title: TOURS[where].title, steps: [{ go: TOUR_PAGES[where], at: step.at, title: step.title, text: say || step.text }] }
}

// the page each banner art belongs to, when the page doesn't name its own tour
export const TOUR_FOR_ART = { create: 'create', shots: 'shots', projects: 'projects', edit: 'edits', characters: 'characters', audio: 'audio', voices: 'voices', lines: 'lines', music: 'music', sounds: 'sounds', workflows: 'workflows', sequences: 'sequences', keyframes: 'keyframes', animalcam: 'animalcam', shinobi: 'shinobi', replace: 'videofix', rebuild: 'rebuild', sizzle: 'sizzle', library: 'library', settings: 'settings' }

const SEEN = 'iv.toursSeen'
export function toursSeen() {
  try {
    return new Set(JSON.parse(localStorage.getItem(SEEN) || '[]'))
  } catch {
    return new Set()
  }
}
export function markTourSeen(id) {
  const s = toursSeen()
  if (s.has(id)) return
  s.add(id)
  try {
    localStorage.setItem(SEEN, JSON.stringify([...s]))
  } catch {}
  window.dispatchEvent(new CustomEvent('iv:tour-seen', { detail: id }))
}
export const startTour = (id) => window.dispatchEvent(new CustomEvent('iv:tour', { detail: id }))
