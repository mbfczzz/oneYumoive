// What the relay can change in a video, how it is asked, and what it costs. No node modules here: the windows use it too.
// relaytools.js does the work.
// ---------- what can be changed in a video ----------
// ask: what the person fills in (words, picture); prompt(said): what the model is told. Each says what stays, or the
// model redraws the whole clip.
const STAY = '其他一切保持原样：人物、动作、口型、构图、镜头运动、剪辑点和时长都不变。'
const said = (t) => String(t || '').trim().replace(/[。.\s]+$/, '')
export const VIDEO_EDITS = {
  person: { label: '换人', what: '把画面里的人换成参考图里的人，动作和口型照旧', picture: '新的人（最多 4 张，同一个人的多个角度更像）', words: '要换的是哪一个人（只有一个人可以不写）', prompt: (t) => `把视频里的${t || '主要人物'}换成参考图片里的人：脸、发型、体型和服装都按参考图。动作、表情、口型和走位跟原来的人一致。${STAY.replace('人物、', '')}` },
  scene: { label: '换场景', what: '人和动作不变，换到另一个地方', words: '换成什么地方、什么光线', wordsNeeded: true, picture: '场景参考图（可选）', pictureOptional: true, prompt: (t) => `把视频里人物身后和周围的环境换成：${t}。人物身上的光线跟新环境一致。人物的长相、服装、动作、口型、镜头运动和时长都不变。` },
  object: { label: '换物件', what: '把一样东西换成另一样，跟着手和镜头一起动', words: '把什么换成什么', wordsNeeded: true, picture: '新物件的图片（可选）', pictureOptional: true, prompt: (t) => `修改视频：${t}。新的物件跟随原来物件的位置、遮挡和运动。${STAY}` },
  remove: { label: '去掉东西', what: '路人、杂物、水印去掉，背景补全', words: '去掉什么', wordsNeeded: true, prompt: (t) => `把视频里的${t}去掉，用周围的背景自然补全，不留痕迹。${STAY}` },
  cleanplate: { label: '空镜', what: '人和会动的东西都去掉，只留背景', prompt: () => '去掉视频里所有的人和移动的物体，只保留背景环境并自然补全。镜头运动、光线和时长不变。' },
  night: { label: '白天变夜晚', what: '同一个镜头变成夜景', words: '夜里的光从哪来（可选）', prompt: (t) => `把视频改成夜晚拍摄的样子：天空变暗，环境光变冷，窗户、路灯等光源亮起来${t ? `，${t}` : ''}。${STAY}` },
  weather: { label: '改天气', what: '下雨、下雪、起雾、放晴', words: '什么天气', wordsNeeded: true, prompt: (t) => `把视频里的天气改成${t}，地面、衣服和光线跟着一起变化。${STAY}` },
  water: { label: '加水', what: '漫上来的水、海浪、积水，跟着场景走', words: '水从哪来、有多深（可选）', prompt: (t) => `在视频的场景里加入真实流动的水${t ? `：${t}` : '，水面漫过地面，跟随地形起伏并映出周围的光'}。${STAY}` },
  look: { label: '换风格', what: '变成动画、胶片、水彩等另一种画风', words: '什么画风', wordsNeeded: true, picture: '风格参考图（可选）', pictureOptional: true, prompt: (t) => `把整段视频改成这种画面风格：${t}。人物身份、动作、口型、构图、镜头运动和时长都不变。` },
  angle: { label: '换机位', what: '同一段表演，从另一个角度拍', words: '机位在哪、离多远', wordsNeeded: true, prompt: (t) => `同一段表演换一个机位重新拍摄：${t}。人物、动作、台词口型、环境和时长都不变，只改变摄影机的位置和角度。` },
  removebg: { label: '换纯色背景', what: '只留主体，背景变成一种颜色，方便抠像', words: '背景颜色（不写就是绿幕绿）', prompt: (t) => `把视频的背景换成均匀的纯色：${t || '绿幕绿（#00B140）'}，没有阴影和渐变。只保留主体，主体边缘清晰，动作、口型、镜头和时长都不变。` },
  free: { label: '自己描述', what: '用一句话说要改什么', words: '要改什么', wordsNeeded: true, picture: '参考图（可选）', pictureOptional: true, prompt: (t) => `修改视频：${t}。${STAY}` }
}
export function editPrompt(kind, words) {
  const e = VIDEO_EDITS[kind]
  if (!e) throw new Error(`没有“${kind}”这种改法。`)
  const t = said(words)
  if (e.wordsNeeded && !t) throw new Error(`先写清楚：${e.words}。`)
  return e.prompt(t)
}

// ---------- a photo comes to life ----------
export const PHOTO_MOVES = [
  ['orbit', '环绕', '镜头绕着主体缓慢转半圈，主体保持自然的小动作，背景有真实的视差。'],
  ['push', '推近', '镜头平稳地向主体推近，浅景深，主体有呼吸、眨眼等细微动作。'],
  ['reveal', '拉远', '镜头从主体的特写向后拉开，逐渐露出完整的环境。'],
  ['wind', '起风', '一阵风吹来，头发、衣服和树叶跟着飘动，主体看向镜头。'],
  ['rain', '下雨', '开始下雨，雨滴落在主体和地面上，溅起水花，光线变冷。'],
  ['snow', '下雪', '大片雪花缓缓飘落，积在肩上和地面，呼出白气。'],
  ['fire', '火光', '周围燃起火焰和飞舞的火星，暖光在主体脸上跳动，主体不受伤害。'],
  ['float', '漂浮', '主体和周围的小物件慢慢离开地面漂浮起来，衣服和头发像在水里一样飘动。'],
  ['bloom', '开花', '藤蔓和花朵从四周生长开来，围绕主体绽放，花瓣飘落。'],
  ['age', '时光流逝', '主体保持不动，四周的光线从清晨快速变到夜晚，云和影子飞快移动。']
]

// About what one run costs, from the relay's own price list, in its points; null when it doesn't publish one.
export function editPoints(tools, tier, seconds) {
  const e = tools?.edit
  if (!e?.ready) return null
  const s = Math.max(e.min, Math.min(e.max, Math.ceil(seconds)))
  return e.points?.[tier]?.[s - e.min] ?? null
}
export const pointsWords = (n) => (Number.isFinite(n) && n > 0 ? `约 ${Math.round(n * 100) / 100} 积分` : '按中转站的价格扣费')
export const SIZES = { '720p': 720, '1080p': 1080, '2k': 1440, '4k': 2160 }

// ---------- new shots ----------
// The model a new shot runs on, as Studio.filmEngine picks it
export const filmModel = (tools) => tools?.film?.happywan || tools?.film?.seedance || null
export const NO_FILM = '中转站里没有 HappyWan 或 Seedance 2.5。请先在中转站上架，再到设置里点“保存并刷新模型”。'
// points for shots of these lengths at a size, from the relay's price list; null when it doesn't publish one
export const filmPoints = (tools, seconds, tier) => pointsOf(filmModel(tools), seconds, tier)
// the same for one model: 'seedance' or 'happywan'
export const enginePoints = (tools, engine, seconds, tier) => pointsOf(tools?.film?.[engine], seconds, tier)
function pointsOf(m, seconds, tier = '720p') {
  if (!m || !seconds.length) return null
  const list = m.points?.[tier] || Object.values(m.points || {})[0] || []
  const each = seconds.map((s) => list[m.secs.findIndex((x) => x >= Math.max(4, Math.ceil(s)))] ?? null)
  return each.every((n) => Number.isFinite(n)) ? each.reduce((a, b) => a + b, 0) : null
}
