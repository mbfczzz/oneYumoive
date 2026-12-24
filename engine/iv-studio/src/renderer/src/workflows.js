// The Workflows tools: one card each on the Workflows page, in this order, each its own page. runs: free (nothing is
// sent anywhere) or paid (through the relay, the price shown first). needs: what a tool requires, shown on its card and
// on its page (FlowKit's WorkflowNeeds). New tools are added here.
// example: what the card's Example pop-up shows (WorkflowExample.jsx), from resources/examples. kind compare: before and
// after with a wipe line; steps: the pictures that went in, then the video; video: one video, strip its labelled parts.
// made: the line that says where the example came from.
const MADE = '原项目自带的示例，用的是另一个视频模型；你的画面由中转站里的模型决定。'
const PAID = { runs: 'paid', runsLabel: '先显示价格' }
export const WORKFLOWS = [
  {
    page: 'videofix',
    group: 'change',
    starts: ['video', 'photo'],
    input: '一段视频或一张照片',
    output: '改好的新视频，原片不动',
    ...PAID,
    name: '改视频',
    tag: '换人、换场景、放大、换声音',
    about: '拿一段现成的视频，直接说要改什么：换掉画面里的人、换场景和天气、去掉路人和杂物、变成另一种画风；也可以放大到 4K、把动作补顺、翻译成别的语言配音。照片也能放进来，让它动起来。',
    needs: ['一段 MP4、MOV 或 WebM 视频，或者一张照片'],
    example: {
      kind: 'compare',
      tabs: [
        { label: '换人', before: 'replace-swap-before.mp4', after: 'replace-swap-after.mp4', text: '同一段手持自拍，把说话的人换掉，动作、房间和声音都没变。拖动中间的线对比。' },
        { label: '换场景', before: 'replace-scene-before.mp4', after: 'replace-scene-after.mp4', text: '同一个人、同一只狗，晴天的门廊变成下雪的夜晚。拖动中间的线对比。' }
      ],
      made: MADE
    }
  },
  {
    page: 'framerepair',
    group: 'change',
    starts: ['video'],
    input: 'A video or a clip from Edit',
    output: 'The same video, those frames redrawn',
    ...PAID,
    name: 'Repair frames',
    tag: 'Fix the frames where hands or faces go wrong',
    about: '先检查视频里闪烁、丢细节的帧，在有问题的地方放一个框，最多九帧，由图片模型只重画框里的部分，再融回一份新视频。原片不动。在剪辑里右键片段也能打开。',
    needs: ['一段 MP4、MOV 或 M4V 视频']
  },
  {
    page: 'rebuild',
    group: 'change',
    starts: ['video'],
    input: 'A video you made',
    output: 'New shots, a first cut in Edit',
    ...PAID,
    name: 'Rebuild',
    tag: 'A video, taken apart and rebuilt',
    about: '放进一段你自己的视频，先按镜头拆开，每个镜头写好重拍的说明，你确认后重画首帧、逐个重拍，最后按原来的节奏拼成一条新片，放进剪辑。',
    needs: ['一段你有权使用的视频'],
    example: {
      kind: 'compare',
      tabs: [{ label: '重拍', before: 'rebuild-before.mp4', after: 'rebuild-after.mp4', text: '12 秒的演唱，四个镜头。逐个重拍后，构图和剪辑点都没变，换了一位歌手。拖动中间的线对比。' }],
      made: MADE
    }
  },
  {
    page: 'shinobi',
    group: 'change',
    starts: ['video'],
    input: 'Your footage',
    output: 'A finished edit on the beat',
    runs: 'free',
    runsLabel: '一键风格不花钱',
    name: 'Shinobi',
    tag: 'Edits your agent cuts',
    about: 'Hand footage to an agent (or a one-click style) and get a finished edit: cuts on the beat, speed ramps, typography, effects and sound.',
    needs: ['第一次使用要装剪辑引擎，约 440 MB'],
    example: {
      kind: 'steps',
      inputs: [{ picture: 'shinobi-1.webp' }, { picture: 'shinobi-2.webp' }, { picture: 'shinobi-3.webp' }],
      video: 'shinobi.mp4',
      poster: 'shinobi-3.webp',
      sound: true,
      text: '几段素材交给智能剪辑，按节拍切换，自动加上变速、字幕动画和声音。',
      made: '原项目自带的示例。'
    }
  },
  {
    page: 'keyframes',
    group: 'pictures',
    starts: ['pictures'],
    input: 'Pictures in order',
    output: 'One smooth moving video',
    ...PAID,
    name: 'Keyframes',
    tag: 'Pictures, brought to life in one moving video',
    about: '把几张图片按顺序放好：一组写真、几个姿势、产品的几个角度。从一张自然地动到下一张，每一段首尾相接，拼成一条连贯的视频，也可以最后回到第一张。',
    needs: ['两张以上图片'],
    example: {
      kind: 'steps',
      inputs: [{ picture: 'keyframes-1.webp' }, { picture: 'keyframes-2.webp' }, { picture: 'keyframes-3.webp' }, { picture: 'keyframes-4.webp' }],
      video: 'keyframes.mp4',
      sound: true,
      text: '四张写真按顺序放好：全身、过肩、插袋、特写。画面从一个姿势自然地走到下一个，每张图都准确落到。',
      made: MADE
    }
  },
  {
    page: 'animalcam',
    group: 'pictures',
    starts: ['photo'],
    input: 'A photo of your pet',
    output: 'A phone-style clip',
    ...PAID,
    name: 'Animal Cam',
    tag: 'Animal videos that look filmed on a phone',
    about: '从一张宠物照片到一段像路人随手拍的视频：先画一张参考图稳住长相，再定谁在拍、它在做什么、每一拍发生什么，只用现场的声音。',
    needs: ['一张宠物照片'],
    example: {
      kind: 'steps',
      tall: true,
      inputs: [
        { picture: 'animalcam-photo.webp', label: '宠物照片' },
        { picture: 'animalcam-sheet.webp', label: '参考图' }
      ],
      video: 'animalcam.mp4',
      sound: true,
      text: '先用一张照片画出参考图稳住长相，再写清楚谁在拍、它在做什么，最后像路人用手机随手拍到的一样。',
      made: MADE
    }
  },
  {
    page: 'reel',
    group: 'pictures',
    starts: ['pictures', 'song'],
    input: 'Pictures and a song',
    output: 'An edit cut on the bars',
    runs: 'free',
    runsLabel: '不花钱',
    name: 'Reel',
    tag: 'Pictures and a song, cut to the beat',
    about: 'Add pictures in order and pick a song. IV Studio finds its beat and cuts them on its bars, with a slow move on each picture, as an edit you can finish in Edit.',
    needs: ['几张图片和一首歌']
  },
  {
    page: 'sequences',
    group: 'new',
    starts: ['idea'],
    input: 'A scene as a shot list',
    output: 'One unbroken video',
    ...PAID,
    name: 'Sequences',
    tag: 'Several shots, one continuous take',
    about: '把一场戏写成几个镜头，后一个镜头从前一个的最后一帧接着拍，中间没有跳切。哪一段不满意就只重拍那一段，最后拼成一条完整的视频。',
    needs: ['一段场景描述'],
    example: {
      kind: 'video',
      video: 'sequences.mp4',
      sound: true,
      long: true,
      strip: [
        { label: '镜头 1 · 两个人', start: 0, end: 10.13 },
        { label: '镜头 2 · 他', start: 10.13, end: 20.25 },
        { label: '镜头 3 · 她', start: 20.25, end: 30.3 }
      ],
      text: '厨房里的一场戏，分成三个镜头，后一个接着前一个的最后一帧往下拍，人和房间前后一致。',
      made: MADE
    }
  },
  {
    page: 'musicvideo',
    group: 'new',
    starts: ['song'],
    input: 'A song',
    output: 'Scenes where your cast sings',
    ...PAID,
    name: 'Music video',
    tag: 'A song, cut into scenes that sing along',
    about: '从“音乐”里挑一首，或上传自己的歌。先找出节拍、小节和段落，再切成最长 15 秒一段的场景。角色跟着歌唱和表演，拍完的场景放到剪辑里，和歌对齐。',
    needs: ['一首歌（可以在“声音 → 音乐”里做）'],
    example: {
      kind: 'video',
      video: 'musicvideo.mp4',
      sound: true,
      strip: [
        { label: '场景 1', start: 0, end: 6.0 },
        { label: '场景 2', start: 6.0, end: 12.0 }
      ],
      text: '一首歌按小节切成场景，角色唱的就是那一段歌，拍完的场景接在一起正好对上整首歌。',
      made: MADE
    }
  },
  {
    page: 'sizzle',
    group: 'new',
    starts: ['website'],
    input: '一个网址',
    output: '一支宣传片，放进剪辑',
    ...PAID,
    name: '网站宣传片',
    tag: '填一个网址，做成一支宣传片',
    about: '打开你的网站，存下真实的画面、标志、颜色和文案，由文字模型写好分镜。你确认后生成实景镜头、画面、配乐和旁白，再按节拍和网站自己的截图、字幕剪在一起，放进剪辑。',
    needs: ['一个能公开打开的网址'],
    example: {
      kind: 'steps',
      inputs: [{ picture: 'sizzle-site.webp', label: '网站' }],
      video: 'sizzle.mp4',
      poster: 'sizzle.webp',
      sound: true,
      text: '填进一个网址，按网站的内容写好分镜，再把实景镜头和网站自己的画面、配乐、字幕剪成一支短片。',
      made: MADE
    }
  },
  {
    page: 'anime',
    group: 'new',
    starts: ['idea'],
    input: 'A scene and a drawing style',
    output: 'Hand-drawn animated scenes',
    ...PAID,
    name: 'Anime',
    tag: 'Hand-drawn scenes, one look for the whole story',
    about: '先定一次画风、配色、节奏、对白语言和每秒画几张，再逐场生成，全片保持同一种样子。',
    needs: ['一句场景描述'],
    example: {
      kind: 'steps',
      inputs: [{ picture: 'anime-look.webp', label: '画风' }],
      video: 'anime.mp4',
      sound: true,
      text: '画风选干净的电视动画，傍晚的光，每秒 12 张画。场景只写了一句：她看见一盏纸灯笼飘过屋檐，追上去接住。',
      made: '用 Kling 4.5 生成，原项目自带的示例。'
    }
  }
]

// The Workflows page's groups, in order
export const WORKFLOW_GROUPS = [
  ['change', 'Change a video'],
  ['pictures', 'Bring pictures to life'],
  ['new', 'Make something new']
]
// what each tool runs on, as one coloured dot on its card
export const WORKFLOW_RUNS = { paid: '走中转站，按量扣费', free: '不花钱' }

export const NEEDS = Object.fromEntries(WORKFLOWS.map((w) => [w.page, w.needs]))
