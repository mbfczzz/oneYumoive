// “全部功能”：把这个网站能做的事列在一处，能搜，点了就到。每一页的右上角都有入口，也可以按 Ctrl+K
import { G, h, $, get, toast, modal, act, icon, btn } from './core.js'
import { GEL, SET, still } from './art.js'
import { STAND, crop, whole } from './gel.js'
import { can } from './admin.js'
/** main.js 给的：影片的步骤、版本、素材这些动作 */
let M = {}
export const setup = (m) => (M = m)
const ABOUT = { kind: '电影片段、带货短片、探店视频、口播视频、打斗片段', make: '选风格，放人物图和环境图，写故事和台词，选时长、比例、模型', film: '看拍好的片子，下载，再拍一次', type: '这部片是什么类型', medium: '真人、动画还是别的', style: '画风，风格', length: '时长、画幅', story: '一句话聊出故事', paste: '贴小说、剧本，自动拆解', people: '人物，定妆，照片', persona: '目标、顾虑、性格', ending: '结局，故事主线', scenes: '分场大纲', changes: '谁在什么时候知道了什么', place: '地点、天气、光线，场景图', emotion: '表情和动作', fight: '招式、破坏、运镜', lines: '对白、旁白、配音、录音', brief: '拍之前最后核对', positions: '人物开场站在哪', timing: '哪些时间不能动', shots: '分镜图，逐镜改', prompts: '每个镜头的提示词', models: '选视频模型，试拍，预演', quote: '花多少积分，确认生成', progress: '看进度，重做片段', cut: '裁剪、换片段、转场、预览', sound: '字幕、配乐、音效、混音', export: '导出成片，分享链接' }
const ALSO = { kind: '类型 题材 广告 种草 vlog', make: '画风 滤镜 真人 动画 动漫 提示词 prompt 参考图 照片 图片 秒 竖屏 横屏 画幅 积分 价格 费用 生成', film: '保存 MP4 视频 成片 导出 重拍 重新生成 进度', type: '题材 广告 短剧 口播', medium: '动漫 动画 真人', style: '滤镜 色调', length: '横屏 竖屏 比例 秒 分辨率', story: '剧情 想法 表单', paste: '小说 剧本 导入 文案', people: '演员 主角 换脸 长相 服装', place: '背景 布景', lines: '语言 方言 音色 声音 说话 台本', shots: '画图 图片 镜头', prompts: 'prompt', models: '清晰度 分辨率', quote: '价格 积分', progress: '重做 取消 失败 任务', cut: '剪辑 裁剪 叠化 拼接', sound: '音乐 BGM 歌 音量 片名 字体', export: '下载 保存 MP4 SRT 封面 发布' }
const HOME = [['开始做片', '选新手版、进阶版或大师版', () => M.start(), '新建 首页 开拍 创建 视频 拍一部影片'], ['我的影片', '接着做上次的，找以前的', () => M.films(), '列表 项目 历史 搜索'], ['积分记录', '余额、充值和每一笔增减', '#/points', '充值 余额 消费'], ['回收站', '找回删掉的影片', '#/bin', '恢复 删除'], ['设置', '用户名、密码', '#/settings', '账号']]
const MAKE = [['项目', '按步骤拍一部短片或广告', '#/studio/projects', '短片 广告 剧组 导演 分镜'], ['新建镜头', '一句话、图片或视频，拍一个镜头', '#/studio/create', '图生视频 文生视频 续拍 摄影风格'], ['全部镜头', '拍过的镜头、备选和成片', '#/studio/library', '对比 放大 尾帧'], ['剪辑', '多轨时间线，导出成片', '#/studio/edits', '封面 转场 音量 调色 剪辑台 字幕 标题 导出 Premiere 剪映'], ['AI 改片段', '改画面、重拍、续拍、补空隙、配声音、剪停顿：打开一个剪辑，点“AI 处理”', '#/studio/edits', '修帧 去掉东西 换人'], ['角色', '角色库：长相、声音、服装', '#/studio/characters', '人物 演员'], ['素材库', '做过的图片、视频和声音', '#/studio/media', '文件 下载']]
const TOOL = [['改视频', '换人、换场景、放大、换声音', 'videofix', '换脸 换背景 高清 超分'], ['修帧', '修好手或脸画崩的几帧', 'framerepair', ''], ['重制', '把一段视频拆开再重做', 'rebuild', ''], ['智能剪辑', '交素材，助手帮你剪', 'shinobi', '自动剪辑'], ['关键帧', '几张图连成一段', 'keyframes', '首尾帧'], ['连续镜头', '一个接一个拍下去', 'sequences', ''], ['动物镜头', '像野外纪录片那样拍动物', 'animalcam', '宠物'], ['网站宣传片', '给一个网址，做宣传片', 'sizzle', '广告'], ['卡点短片', '照片跟着音乐切', 'reel', '踩点'], ['音乐视频', '给一首歌拍 MV', 'musicvideo', 'MV'], ['动漫', '动漫风格的短片', 'anime', '动画']].map(([a, b, c, d]) => [a, b, `#/studio/${c}`, d])
const SOUND = [['音色', '挑声音、克隆声音', 'voices', '配音 克隆'], ['台词', '把字念出来', 'lines', '配音 朗读'], ['音乐', '写一首配乐', 'music', '歌 配乐 BGM'], ['音效', '环境声、动作声', 'sounds', '特效音']].map(([a, b, c, d]) => [a, b, `#/studio/${c}`, d])
const RUN = [['概览', '用量、成功率、系统状态', 'overview', '统计'], ['普通用户', '来拍片的人：积分、生成记录、停用、重设密码', 'users', '用户管理 成员 会员 充值'], ['平台用户', '帮着管平台的人：岗位和权限', 'staff', '用户管理 管理员 角色 客服 运营 财务 权限'], ['生成记录', '谁在什么时候生成了什么', 'records', '失败'], ['模型统计', '每个模型用了几次、成功率、积分', 'models', '调用 用量 模型管理'], ['积分流水', '每一笔增减', 'points', ''], ['充值订单', '谁付了多少、到账没有', 'pays', '微信支付 收款 对账'], ['日志', '登录和操作记录', 'logs', '审计'], ['词库', '动作、运镜词条和画风', 'lexicon', '画风管理']]
/** 每一条的样子：[色纸, 图标, 道具照片]。影片的步骤用 art.js 里那一套 */
const LOOKS = { 开始做片: ['orange', 'slate', 'slate'], 我的影片: ['blue', 'film', 'reels'], 积分记录: ['amber', 'coins', 'tokens'], 回收站: ['sand', 'trash', 'waste'], 设置: ['blue', 'gear', 'patch'], 助手: ['green', 'chat', 'chair'], '升到进阶版、大师版': ['orange', 'up', 'arc'], 升到大师版: ['orange', 'up', 'arc'], 版本: ['violet', 'layers', 'reels'], 本片素材: ['teal', 'folder', 'shelf'], 另存一份: ['blue', 'copy', 'paste'],
  项目: ['amber', 'slate', 'story'], 新建镜头: ['blue', 'camera', 'camera'], 全部镜头: ['teal', 'frames', 'wall'], 剪辑: ['violet', 'scissors', 'splice'], 'AI 改片段': ['rose', 'wand', 'cam.cut.6'], 角色: ['red', 'users', 'rack'], 素材库: ['teal', 'folder', 'shelf'],
  改视频: ['blue', 'again', 'dark'], 修帧: ['rose', 'hand', 'watch'], 重制: ['violet', 'layers', 'patch'], 智能剪辑: ['violet', 'scissors', 'splice'], 关键帧: ['teal', 'frames', 'wall'], 连续镜头: ['blue', 'chain', 'thread'], 动物镜头: ['green', 'eye', 'emotion.high.4'], 网站宣传片: ['blue', 'globe', 'env.bg.4'], 卡点短片: ['rose', 'bars', 'mixer'], 音乐视频: ['rose', 'music', 'env.sound.6'], 动漫: ['amber', 'star', 'style-cel'],
  音色: ['green', 'mic', 'mic'], 台词: ['green', 'quote', 'paste'], 音乐: ['rose', 'music', 'mixer'], 音效: ['teal', 'ear', 'patch'],
  概览: ['blue', 'chart', 'ask-goal'], 普通用户: ['red', 'users', 'thread'], 平台用户: ['rose', 'shield', 'chair'], 生成记录: ['teal', 'list', 'cabinet'], 模型统计: ['blue', 'lens', 'finder'], 积分流水: ['amber', 'coins', 'tokens'], 充值订单: ['green', 'ticket', 'ticket'], 日志: ['sand', 'page', 'paste'], 词库: ['violet', 'marks', 'sheet'],
  模型服务: ['blue', 'link', 'patch'], 活的画面: ['orange', 'screen', 'wall'], 工作室设置: ['blue', 'gear', 'mixer'], 存储空间: ['teal', 'folder', 'shelf'], 无痕模式: ['violet', 'moon', 'dark'], 修改用户名: ['sand', 'edit', 'chair'], 修改密码: ['amber', 'key', 'cabinet'], 退出登录: ['sand', 'door', 'ask-end'] }
/** 影片的步骤：没有道具的那几步，给一张图 */
const face = (k) => SET[k] && (SET[k][2] ? SET[k] : [...SET[k], { type: 'type-film', medium: 'medium-live', style: 'style-hkneon', length: 'watch' }[k]])
/** 每一组的图标和颜色 */
const BAND = { 更多步骤: ['orange', 'up'], 开始: ['orange', 'flag'], 制作: ['amber', 'pen'], 创作: ['amber', 'pen'], 分镜: ['teal', 'frames'], 生成: ['red', 'lens'], 剪辑: ['violet', 'scissors'], 成片: ['amber', 'screen'], 影片管理: ['sand', 'folder'], 工作室: ['blue', 'camera'], 工具: ['orange', 'wand'], 声音: ['green', 'faders'], 管理后台: ['red', 'chart'], 系统: ['blue', 'gear'], 账号: ['sand', 'user'] }
/** 全部条目，按组。没有影片可做时，那一组变灰并说原因 */
async function groups() {
  const boss = G.me.admin, run = RUN.filter((x) => can(x[2])).map(([a, b, c, d]) => [a, b, c === 'lexicon' ? '#/lexicon' : `#/admin/${c}`, d]), last = G.p ? { id: G.p.id, title: G.p.doc.title, level: G.p.doc.level || 'master' } : /* 步骤按最近那部片是哪一版列：新手版只有三步 */ (await get('/projects?last').catch(() => []))[0], here = !!G.p, no = !last && '先拍一部影片，再来用这些。', at = (f) => async () => { if (!here) await M.load(last.id); return f() }
  const lv = last?.level || 'master', film = M.steps(lv).map(([stage, l]) => [stage, l.map(([k, n]) => [n, ABOUT[k] || '', last ? `#/p/${last.id}/${k}` : '', `${stage} ${ALSO[k] || ''}`, no, face(k)])])
  // 这一版没有的步骤，平时不列，搜到了才出来：写明哪一版才有，点了去升，升好就到那一步
  const have = new Set(M.steps(lv).flatMap(([, l]) => l.map((x) => x[0]))), plus = new Set(M.steps('plus').flatMap(([, l]) => l.map((x) => x[0])))
  const above = lv === 'master' ? [] : M.steps('master').flatMap(([stage, l]) => l.filter(([k]) => !have.has(k)).map(([k, n]) => { const to = plus.has(k) ? 'plus' : 'master'; return [n, `要升到${to === 'plus' ? '进阶版' : '大师版'}　${ABOUT[k] || ''}`, at(() => M.raise(to, k)), `${stage} ${ALSO[k] || ''}`, no, face(k)] }))
  const kit = ['影片管理', [...(lv === 'master' ? [] : [lv === 'entry' ? ['升到进阶版、大师版', '加上角色、场景、分镜、剪辑、字幕这些步骤', at(() => M.raise()), '升级 换', no] : ['升到大师版', '加上性格、表演、动作运镜这些步骤', at(() => M.raise()), '升级 换', no]]), ['版本', '回到以前的样子', at(M.versions), '历史 撤销', no], ['本片素材', '这部片用到的图、视频和声音', at(M.materials), '文件 上传', no], ['另存一份', '复制一份再改，比如做竖屏版', at(M.copyFilm), '复制', no]]]
  return [['开始', [...HOME, ['助手', '用说的，让助手替你做', M.mate, '聊天 对话 帮忙']]],
    ...film.map(([t, l]) => [`影片：${t}`, l]), kit, ['影片：更多步骤', above],
    ...(boss ? [['工作室', MAKE], ['工具', TOOL], ['声音', SOUND]] : []), ...(run.length ? [['管理后台', run]] : []), ...(boss ? [['系统', [['模型服务', '接入、用哪些模型、看余额', '#/settings', '密钥 模型 API 选模型'], ['活的画面', '首页背景换成会动的短片', '#/settings', '背景 动图'], ['工作室设置', '生成偏好、语言模型', '#/studio/settings', ''], ['存储空间', '占了多少、清理', '#/studio/space', '磁盘 清理'], ['无痕模式', '这段时间的作品不留在列表里', M.incognito, '隐私']]]] : []),
    ['账号', [['修改用户名', '', M.rename, '改名'], ['修改密码', '', M.password, ''], ['退出登录', '', M.logout, '注销 切换账号']]]].map(([t, l]) => ({ t, later: l === above, l: l.map(([n, d, to, more, why, set]) => ({ n, d, to, why, look: set || LOOKS[n] || ['sand', 'spark'], key: `${t} ${n} ${d} ${more || ''}`.toLowerCase() })) })).concat({ last })
}
let opened = false
export async function all() {
  if (opened || $('dialog[open]')) return
  opened = true
  try {
    const g = await groups(), { last } = g.pop()
    await modal('全部功能', (close) => {
      const box = h('div', { class: 'all' }), find = h('input', { type: 'search', placeholder: '想做什么？比如：字幕、配音、改密码', 'aria-label': '搜索功能', autofocus: true, autocomplete: 'off' })
      const go = (x) => { if (x.why) return toast(x.why); close(); typeof x.to === 'string' ? (location.hash = x.to) : act(x.to)() }
      const draw = () => {
        if (box.isConnected) box.closest('.all-in').querySelector('.wipe').hidden = !find.value; const w = find.value.toLowerCase().split(/\s+/).filter(Boolean), hit = g.filter((x) => w.length || !x.later).map(({ t, l, later }) => [t, l.filter((x) => w.every((k) => x.key.includes(k))), later]).filter(([, l]) => l.length)
        // 名字对得上的排在前面
        if (w.length) hit.sort((a, b) => !!a[2] - !!b[2] /* 现在就能用的在前，要升上去才有的在后 */ || b[1].some((x) => x.n.toLowerCase().includes(w[0])) - a[1].some((x) => x.n.toLowerCase().includes(w[0])))
        const tile = ([c, ic, p]) => h('i', { class: p ? 'ph2' : null, 'aria-hidden': 'true' }, !p ? icon(ic, 21) : STAND[p] ? whole(p, 92, 60, 1.18) : /[-.]/.test(p) ? h('img', { src: still(p), alt: '', loading: 'lazy' }) : crop(p, 0.6))
        box.replaceChildren(...(hit.length ? hit.map(([t, l]) => { const [a, b] = t.split('：'), k = BAND[b || a] || ['sand', 'spark']; return h('section', { style: `--c:${GEL[k[0]]}` }, h('h3', {}, icon(k[1], 20), h('span', {}, b && h('small', {}, a), b || a)), h('div', {}, l.map((x) => h('button', { type: 'button', style: `--c:${GEL[x.look[0]]}`, class: x.why ? 'is-off' : x.to === location.hash ? 'here' : '', 'aria-disabled': x.why ? 'true' : null, title: x.why || null, onclick: () => go(x) }, tile(x.look), h('span', {}, h('b', {}, x.n), x.d && h('small', {}, x.d)))))) }) : [h('div', { class: 'none' }, h('p', {}, `没有找到“${find.value.trim()}”。换个说法试试，或者直接问助手。`), btn([icon('chat', 15), '问助手'], () => { const t = find.value.trim(); close(); M.ask(t) }, 's'))]))
      }
      const items = () => [...box.querySelectorAll('button')]
      const wipe = h('button', { type: 'button', class: 'wipe', hidden: true, onclick: () => { find.value = ''; draw(); find.focus() } }, '清空'), wrap = h('div', { class: 'all-in' }, h('div', { class: 'seekbar' }, find, wipe), last && !G.p && h('p', { class: 'dim small lately' }, `影片的步骤和管理，用的是最近的一部：《${last.title}》`), box)
      find.addEventListener('input', (e) => e.isComposing || draw()); find.addEventListener('compositionend', draw) // 拼音没选成字的时候不找
      wrap.addEventListener('keydown', (e) => {
        const l = items(), i = l.indexOf(document.activeElement), k = e.key
        // 上下按版面走：落在上一行、下一行里离得最近的那个；左右挨个走
        const hop = (d) => { const r = l[i].getBoundingClientRect(), rows = l.map((x) => [x, x.getBoundingClientRect()]).filter(([, q]) => (d > 0 ? q.top > r.bottom - 4 : q.bottom < r.top + 4)); if (!rows.length) return null; const y = d > 0 ? Math.min(...rows.map(([, q]) => q.top)) : Math.max(...rows.map(([, q]) => q.top)); return rows.filter(([, q]) => Math.abs(q.top - y) < 6).sort((a, b) => Math.abs(a[1].left - r.left) - Math.abs(b[1].left - r.left))[0][0] }
        if (k === 'ArrowDown') { e.preventDefault(); (i < 0 ? l[0] : hop(1))?.focus() } else if (k === 'ArrowUp') { e.preventDefault(); if (i >= 0) (hop(-1) || find).focus() } else if (i >= 0 && (k === 'ArrowRight' || k === 'ArrowLeft')) { e.preventDefault(); l[i + (k === 'ArrowRight' ? 1 : -1)]?.focus() } else if (k === 'Enter' && e.target === find && !e.isComposing) { e.preventDefault(); e.stopPropagation(); l[0]?.click() }
      })
      draw(); return wrap
    }, [['关闭', null]], 'wide')
  } finally { opened = false }
}
