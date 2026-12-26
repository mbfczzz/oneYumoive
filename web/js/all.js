// “全部功能”：把这个网站能做的事列在一处，能搜，点了就到。每一页的右上角都有入口，也可以按 Ctrl+K
import { G, h, $, get, toast, modal, act } from './core.js'
/** main.js 给的：影片的步骤、版本、素材这些动作 */
let M = {}
export const setup = (m) => (M = m)
const ABOUT = { type: '这部片是什么类型', medium: '真人、动画还是别的', style: '画风，风格', length: '时长、画幅', story: '一句话聊出故事', paste: '贴小说、剧本，自动拆解', people: '人物，定妆，照片', persona: '目标、顾虑、性格', ending: '结局，故事主线', scenes: '分场大纲', changes: '谁在什么时候知道了什么', place: '地点、天气、光线，场景图', emotion: '表情和动作', fight: '招式、破坏、运镜', lines: '对白、旁白、配音、录音', brief: '拍之前最后核对', positions: '人物开场站在哪', timing: '哪些时间不能动', shots: '分镜图，逐镜改', prompts: '每个镜头的提示词', models: '选视频模型，试拍，预演', quote: '花多少点，确认生成', progress: '看进度，重做片段', cut: '裁剪、换片段、转场、预览', sound: '字幕、配乐、音效、混音', export: '导出成片，分享链接' }
const ALSO = { type: '题材 广告 短剧 口播', medium: '动漫 动画 真人', style: '滤镜 色调', length: '横屏 竖屏 比例 秒 分辨率', story: '剧情 想法 表单', paste: '小说 剧本 导入 文案', people: '演员 主角 换脸 长相 服装', place: '背景 布景', lines: '语言 方言 音色 声音 说话 台本', shots: '画图 图片 镜头', prompts: 'prompt', models: '清晰度 分辨率', quote: '价格 点数', progress: '重做 取消 失败 任务', cut: '剪辑 裁剪 叠化 拼接', sound: '音乐 BGM 歌 音量 片名 字体', export: '下载 保存 MP4 SRT 封面 发布' }
const HOME = [['拍一部影片', '从一句话开始', () => M.start(), '新建 首页 开拍 创建 视频'], ['我的影片', '接着做上次的，找以前的', () => M.films(), '列表 项目 历史 搜索'], ['点数记录', '余额和每一笔增减', '#/points', '余额 消费'], ['回收站', '找回删掉的影片', '#/bin', '恢复 删除'], ['设置', '用户名、密码', '#/settings', '账号']]
const MAKE = [['项目', '按步骤拍一部短片或广告', '#/studio/projects', '短片 广告 剧组 导演 分镜'], ['新建镜头', '一句话、图片或视频，拍一个镜头', '#/studio/create', '图生视频 文生视频 续拍 摄影风格'], ['全部镜头', '拍过的镜头、备选和成片', '#/studio/library', '对比 放大 尾帧'], ['剪辑', '多轨时间线，导出成片', '#/studio/edits', '封面 转场 音量 调色 剪辑台 字幕 标题 导出 Premiere 剪映'], ['AI 改片段', '改画面、重拍、续拍、补空隙、配声音、剪停顿：打开一个剪辑，点“AI 处理”', '#/studio/edits', '修帧 去掉东西 换人'], ['角色', '角色库：长相、声音、服装', '#/studio/characters', '人物 演员'], ['素材库', '做过的图片、视频和声音', '#/studio/media', '文件 下载']]
const TOOL = [['改视频', '换人、换场景、放大、换声音', 'videofix', '换脸 换背景 高清 超分'], ['修帧', '修好手或脸画崩的几帧', 'framerepair', ''], ['重制', '把一段视频拆开再重做', 'rebuild', ''], ['智能剪辑', '交素材，助手帮你剪', 'shinobi', '自动剪辑'], ['关键帧', '几张图连成一段', 'keyframes', '首尾帧'], ['连续镜头', '一个接一个拍下去', 'sequences', ''], ['动物镜头', '像野外纪录片那样拍动物', 'animalcam', '宠物'], ['网站宣传片', '给一个网址，做宣传片', 'sizzle', '广告'], ['卡点短片', '照片跟着音乐切', 'reel', '踩点'], ['音乐视频', '给一首歌拍 MV', 'musicvideo', 'MV'], ['动漫', '动漫风格的短片', 'anime', '动画']].map(([a, b, c, d]) => [a, b, `#/studio/${c}`, d])
const SOUND = [['音色', '挑声音、克隆声音', 'voices', '配音 克隆'], ['台词', '把字念出来', 'lines', '配音 朗读'], ['音乐', '写一首配乐', 'music', '歌 配乐 BGM'], ['音效', '环境声、动作声', 'sounds', '特效音']].map(([a, b, c, d]) => [a, b, `#/studio/${c}`, d])
const RUN = [['概览', '用量、成功率、系统状态', 'overview', '统计'], ['用户', '添加、停用、改点数、重设密码', 'users', '成员 权限 充值'], ['生成记录', '谁在什么时候生成了什么', 'records', '失败'], ['模型统计', '每个模型用了几次、成功率、点数', 'models', '调用 用量 模型管理'], ['点数流水', '每一笔增减', 'points', ''], ['日志', '登录和操作记录', 'logs', '审计']].map(([a, b, c, d]) => [a, b, `#/admin/${c}`, d])
/** 全部条目，按组。没有影片可做时，那一组变灰并说原因 */
async function groups() {
  const boss = G.me.admin, last = G.p ? { id: G.p.id, title: G.p.doc.title } : (await get('/projects?last').catch(() => []))[0], here = !!G.p, no = !last && '先拍一部影片，再来用这些。', at = (f) => async () => { if (!here) await M.load(last.id); return f() }
  const film = M.steps().map(([stage, l]) => [stage, l.map(([k, n]) => [n, ABOUT[k] || '', last ? `#/p/${last.id}/${k}` : '', `${stage} ${ALSO[k] || ''}`, no])])
  const kit = ['影片管理', [['保存与恢复版本', '回到以前的样子', at(M.versions), '历史 撤销', no], ['本片素材', '这部片用到的图、视频和声音', at(M.materials), '文件 上传', no], ['另存一份', '复制一份再改，比如做竖屏版', at(M.copyFilm), '复制', no]]]
  return [['开始', [...HOME, ['助手', '用说的，让助手替你做', M.mate, '聊天 对话 帮忙']]],
    ...film.map(([t, l]) => [`影片：${t}`, l]), kit,
    ...(boss ? [['工作室', MAKE], ['工具', TOOL], ['声音', SOUND], ['管理后台', [...RUN, ['词库', '动作、运镜词条和画风', '#/lexicon', '画风管理']]], ['系统', [['中转站', '接入、选模型、看余额', '#/settings', '密钥 模型 API'], ['活的画面', '首页背景换成会动的短片', '#/settings', '背景 动图'], ['工作室设置', '生成偏好、语言模型', '#/studio/settings', ''], ['存储空间', '占了多少、清理', '#/studio/space', '磁盘 清理'], ['无痕模式', '这段时间的作品不留在列表里', M.incognito, '隐私']]]] : []),
    ['账号', [['修改用户名', '', M.rename, '改名'], ['修改密码', '', M.password, ''], ['退出登录', '', M.logout, '注销 切换账号']]]].map(([t, l]) => ({ t, l: l.map(([n, d, to, more, why]) => ({ n, d, to, why, key: `${t} ${n} ${d} ${more || ''}`.toLowerCase() })) })).concat({ last })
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
        const w = find.value.toLowerCase().split(/\s+/).filter(Boolean), hit = g.map(({ t, l }) => [t, l.filter((x) => w.every((k) => x.key.includes(k)))]).filter(([, l]) => l.length)
        // 名字对得上的排在前面
        if (w.length) hit.sort((a, b) => b[1].some((x) => x.n.toLowerCase().includes(w[0])) - a[1].some((x) => x.n.toLowerCase().includes(w[0])))
        box.replaceChildren(...(hit.length ? hit.map(([t, l]) => h('section', {}, h('h3', {}, t), h('div', {}, l.map((x) => h('button', { type: 'button', class: x.why ? 'is-off' : '', 'aria-disabled': x.why ? 'true' : null, title: x.why || null, onclick: () => go(x) }, h('b', {}, x.n), x.d && h('span', {}, x.d)))))) : [h('p', { class: 'dim' }, `没有找到“${find.value.trim()}”。换个说法试试，或者直接问助手。`)]))
      }
      const items = () => [...box.querySelectorAll('button')]
      const wrap = h('div', { class: 'all-in' }, find, last && !G.p && h('p', { class: 'dim small' }, `影片的步骤和管理，用的是最近的一部：《${last.title}》`), box)
      find.oninput = draw
      wrap.addEventListener('keydown', (e) => {
        const l = items(), i = l.indexOf(document.activeElement)
        if (e.key === 'ArrowDown') { e.preventDefault(); l[Math.min(i + 1, l.length - 1)]?.focus() } else if (e.key === 'ArrowUp') { e.preventDefault(); i <= 0 ? find.focus() : l[i - 1].focus() } else if (e.key === 'Enter' && e.target === find && !e.isComposing) { e.preventDefault(); e.stopPropagation(); l[0]?.click() }
      })
      draw(); return wrap
    }, [['关闭', null]], 'wide')
  } finally { opened = false }
}
