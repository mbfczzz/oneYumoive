// 创作：类型、呈现、画风、时长、故事、角色、场景、表演、台词、创作要求
import { G, h, api, get, post, save, flush, take, derive, render, toast, modal, confirm, btn, link, badge, banner, hollow, kv, chip, chips, card, opt, select, check, field, mic, img, src, tc, sec, secs, nid, clone, find, catName, pickImage, pickFile, upload, drawImage, ACCEPT, act, uuid, frame1, icon, ib, waiting, gated, only } from './core.js'
import * as studio from './studio.js'
import { drawBatch, pickVoice, hear, mins } from './kit.js'
import { LINES } from './core.js'
const D = () => G.p.doc
const C = () => G.cat.catalog
const go = (s) => { location.hash = `#/p/${G.p.id}/${s}` }
const type = () => find(C().types, D().video_type) || { fields: [], checks: [], beats: [] }
export const isAction = () => D().video_type === 'action'
// 有的词要再补一句才拍得准：运镜从哪到哪，夸张效果持续到什么时候
const SPAN = (p) => (/^cam\.(speed|follow|depth|orbit)\./.test(p.id) ? '从哪里到哪里' : p.id.startsWith('fx.exaggerate.') ? '持续到什么时候' : '')
const pickOf = (t) => ({ id: t.id, v: t.v, name: t.name, text: t.text })
const redraw = (patch) => { save(patch); render() }
const checked = (k) => (D().checks[D().video_type] || []).includes(k)
/** 片种要填的内容；有的只在勾了对应要求时才问 */
const asks = () => type().fields.filter((x) => !x.when || checked(x.when))
/** 接没接文本模型 */
export const llm = async () => (G.llm ??= (await get('/llm').catch(() => ({}))).on)
/** 排分镜的唯一入口：先问清楚保留什么，写的时候挂着提示。scenes 只重排这几场 */
export async function replan({ ask = true, scenes, to } = {}) {
  await flush(); const d = D(), id = G.p.id; let keep = true
  if (ask && d.shots.length) {
    const own = d.shots.filter((s) => s.edited || s.locked).length, tab = d.scenes.some((s) => s.edited)
    if (!(await modal('重新排分镜？', h('div', {}, h('p', {}, '会按现在的故事重写镜头。现在这一版会自动存进“保存与恢复版本”，随时能换回来。'), kv('一直保留', '锁定的镜头、造型、场景图和台词'), (own > 0 || tab) && check(['保留我亲手改过的', [own > 0 && `${own} 个镜头`, tab && '分场表'].filter(Boolean).join('和')].join(''), true, (v) => (keep = v))), [['取消', false], ['重新排', true, 'p']]))) return false
  }
  const on = await llm(), v = await waiting(on ? '正在请文本模型按故事写分镜，一般要半分钟到一分钟…' : '正在排分镜…', post('/plans', { project_id: id, ai: on, fresh: !keep, scenes }))
  if (G.p?.id !== id) return false
  take(v); if (v.note) toast(v.note, true); if (to) go(to); else render(); return true
}

// ---------- 四步 ----------
const S = {}
export default S
/** 没有人物的片子跳过人物变化和细化表演，不然会在这两步来回绕 */
const peopled = () => !type().nopeople && D().actors.length > 0
S.type = () => {
  const d = D(), main = C().types.filter((t) => t.main), more = C().types.filter((t) => !t.main)
  const set = async (id) => {
    if (id === d.video_type) return
    const from = d.video_type, p = { video_type: id }
    // 换片种保留故事和素材；产品展示取消购买引导，也不强求人物
    if (from === 'commerce' && id === 'product') { const a = d.form.commerce || {}; p.form = { ...d.form, product: { product: a.product || '', must: a.demo || '', ...(d.form.product || {}) } }; toast('已保留商品资料，取消了购买引导。') }
    redraw(p)
  }
  return { title: '你想拍哪种视频？', head: [badge('第 1 步　单选')], body: [
    h('div', { class: 'grid', role: 'radiogroup' }, main.map((t) => card(t, d.video_type === t.id, () => set(t.id)))),
    h('div', { class: 'flex', style: 'margin-top:16px' }, h('span', { class: 'dim' }, '其他类型'), chips(more.map((t) => [t.id, t.name]), d.video_type, set)),
    d.video_type === 'custom' && field('用一个词说说是什么片子', d.custom_type, (v) => save({ custom_type: v }), { ph: '例如：美食短片' })],
  status: d.video_type ? catName('types', d.video_type) : '先选一种类型', next: ['下一步，选呈现方式', () => go('medium'), !d.video_type] }
}
const fits = (s, m) => find(C().styles, s)?.mediums.includes(m)
S.medium = () => {
  const d = D()
  const set = async (id) => {
    if (id === d.medium) return
    const p = { medium: id }, bad = d.style_id && !fits(d.style_id, id)
    const redo = [bad && '画风', d.actors.some((a) => a.looks.some((l) => l.asset)) && '造型', d.scenes.some((s) => s.place.asset) && '场景', d.shots.some((s) => s.still) && '分镜'].filter(Boolean)
    if (d.medium && redo.length && !(await confirm(`改成${catName('mediums', id)}？`, h('div', {}, kv('保留', '影片类型、人物关系、故事和台词'), kv('需要重新确认', redo.join('、'), 'gold')), '确认改动'))) return
    if (bad) p.style_id = ''
    if (d.shots.length) p.shots = d.shots.map((s) => ({ ...s, still_ok: false }))
    redraw(p)
  }
  const way = [['live', '真人'], ['2d', '2D'], ['3d', '3D'], ['sketch', '手绘']].map((x) => x[1])
  return { title: `${catName('types', d.video_type) || '影片'}想用哪种方式呈现？`, head: [link('更换影片类型', () => go('type')), badge('第 2 步　单选')], body: [
    h('div', { class: 'grid', role: 'radiogroup' }, C().mediums.map((t) => card(t, d.medium === t.id, () => set(t.id)))),
    d.medium === 'mix' && h('div', { class: 'card', style: 'margin-top:16px' }, h('h2', {}, '谁用哪种方式？'), [['people', '人物'], ['scene', '场景'], ['fx', '特效']].map(([k, t]) => h('div', { class: 'kv' }, h('span', {}, t), chips(way, d.mix[k], (v) => redraw({ mix: { ...d.mix, [k]: v } })))))],
  status: [catName('types', d.video_type), catName('mediums', d.medium), !d.medium && '先选一种呈现方式'].filter(Boolean).join('　'), back: ['返回类型', () => go('type')], next: ['选择主风格', () => go('style'), !d.medium] }
}
S.style = () => {
  const d = D(), all = G.ui.allStyles ?? !d.medium, tried = (G.ui.tried ||= {}), list = C().styles.filter((s) => (!s.off || s.id === d.style_id) && (all || s.mediums.includes(d.medium)))
  // 选定之前，拿自己的故事先画一张看看
  const trying = async () => { const s = find(C().styles, d.style_id), v = await drawImage({ type: 'style', style_id: s.id }, '', false, '好，就用这个画风'); if (v) { tried[s.id] = v; render() } }
  const set = async (s) => {
    if (d.medium && !s.mediums.includes(d.medium)) { const m = s.mediums[0]; if (!(await confirm(`“${s.name}”是${catName('mediums', m)}风格`, `要把呈现方式从${catName('mediums', d.medium)}改成${catName('mediums', m)}吗？影片类型、人物和故事都保留，造型、场景和分镜需要重新确认。`, `改为${catName('mediums', m)}`, '保留原选'))) return; return redraw({ medium: m, style_id: s.id, shots: d.shots.map((x) => ({ ...x, still_ok: false })) }) }
    redraw({ style_id: s.id })
  }
  return { title: d.medium || d.video_type ? `为${((x) => (/^[A-Za-z0-9]/.test(x) ? ' ' : '') + x)(`${d.medium === 'live' ? '真人' : catName('mediums', d.medium)}${catName('types', d.video_type)}`)}选一种主风格` : '选一种主风格', head: [badge('第 3 步　单选'), select([['0', '适合当前形式'], ['1', '全部风格']], all ? '1' : '0', (v) => { G.ui.allStyles = v === '1'; render() }, 'sm', '筛选风格')], body: [
    h('div', { class: 'grid', role: 'radiogroup' }, list.map((s) => card({ ...s, sub: s.words, img: tried[s.id] || s.img }, d.style_id === s.id, () => set(s)))), !list.length && banner('这种呈现方式还没有专属画风，可以展开全部风格。')],
  status: d.style_id ? [catName('types', d.video_type), catName('mediums', d.medium), catName('styles', d.style_id)].filter(Boolean).join('　') : '先选一种画风', back: ['上一步', () => go('medium')], more: d.style_id && ['用我的故事试画', trying], next: ['确认并设置时长', () => go('length'), !d.style_id] }
}
const ratio = { '16:9': '16/9', '9:16': '9/16', '1:1': '1/1' }
S.length = () => {
  const d = D(), custom = G.ui.customLen || !C().durations.some((x) => x.ms === d.duration_ms)
  const setLen = async (ms) => {
    if (ms === d.duration_ms || !(ms >= 1000)) return
    if (d.shots.length && !(await confirm(`片长改成 ${sec(ms)} 秒？`, `现在的 ${d.shots.length} 个镜头合计 ${sec(d.duration_ms)} 秒，改完要重新对齐时间。想保留这一版，可以在右上角菜单里“另存一份”。`, '修改片长'))) return render()
    redraw({ duration_ms: ms })
  }
  const setAspect = async (a) => {
    if (a === d.aspect) return
    const pic = d.shots.find((s) => s.still)?.still || d.scenes[0]?.place.asset || 'lib:still-6'
    if (d.shots.length && !(await confirm('先看裁切效果', h('div', {}, h('div', { class: 'media', style: `aspect-ratio:${ratio[a]};max-height:46vh;margin:auto` }, h('img', { src: src(pic), alt: '裁切预览', style: 'width:100%;height:100%;object-fit:cover;max-height:none' })), await impact('aspect'), h('p', { class: 'dim small' }, '各镜头的站位和字幕安全区要重新核对。原来的图不会被裁掉。')), '确认改画幅'))) return
    redraw({ aspect: a, shots: d.shots.map((s) => ({ ...s, still_ok: false })) })
  }
  const pic = d.shots.find((s) => s.still)?.still || d.scenes[0]?.place.asset || 'lib:still-1'
  return { title: '影片打算做多长？', head: [badge('全片设置')], body: h('div', { class: 'g21' }, h('div', { class: 'gate' }, h('div', { class: 'media r' + d.aspect.replace(':', '') }, img(pic, ''), h('span', { class: 'tag' }, `${{ '16:9': '横屏', '9:16': '竖屏', '1:1': '方形' }[d.aspect]}　${d.aspect}　${sec(d.duration_ms)} 秒`))),
    h('div', { class: 'card' }, h('div', { class: 'flex' }, h('h3', { style: 'margin:0' }, '已选方案'), h('span', { class: 'right' }, link('修改', () => go('type')))), h('div', { class: 'card' }, [catName('types', d.video_type), catName('mediums', d.medium), catName('styles', d.style_id)].map((x) => x || '未选').join('　/　')),
    h('h3', {}, '目标时长'), h('div', { class: 'chips' }, C().durations.map((x) => chip(x.name, !custom && d.duration_ms === x.ms, () => { G.ui.customLen = false; return setLen(x.ms) })), chip('自定义', custom, () => { G.ui.customLen = true; render() })),
    custom && h('div', { class: 'flex', style: 'margin-top:10px' }, ...(() => { const m = h('input', { type: 'number', min: 0, max: 60, value: Math.floor(d.duration_ms / 60000), 'aria-label': '分' }), s = h('input', { type: 'number', min: 0, max: 59.9, step: 0.5, value: (d.duration_ms % 60000) / 1000, 'aria-label': '秒' }); const f = () => { const ms = Math.round((+m.value * 60 + +s.value) * 1000); if (!(ms >= 1000 && ms <= 3600000)) { toast('时长需要在 1 秒到 60 分钟之间。', true); return render() } return setLen(ms) }; m.onchange = s.onchange = f; return [m, '分', s, '秒', h('span', { class: 'dim' }, `合计 ${sec(d.duration_ms)} 秒`)] })()),
    h('h3', {}, '输出画幅'), chips(C().aspects.map((a) => [a.id, a.name]), d.aspect, setAspect),
    h('p', { class: 'dim' }, '已有剧本或长提示词？下一步可整段粘贴。'),
      h('h3', {}, '镜头衔接'), chips([[false, '允许切镜'], [true, '一镜到底']], d.one_take, (v) => redraw({ one_take: v })), h('p', { class: 'dim small' }, d.one_take ? '不会自动加切点，也不会改成多段生成。' : '模型支持时可以整段生成。生成前检查时长和画幅。'))),
  status: [catName('types', d.video_type), catName('mediums', d.medium), `${sec(d.duration_ms)} 秒`, { '16:9': '横屏', '9:16': '竖屏', '1:1': '方形' }[d.aspect]].filter(Boolean).join('　'), back: ['上一步', () => go('style')], next: Object.keys(d.form[d.video_type] || {}).length ? afterStory() : ['说说故事', () => go('story')] }
}

/** 故事讲完之后去哪：产品片不需要人物 */
const afterStory = () => type().nopeople ? [`下一步，${type().next}`, () => go('ending')] : ['下一步，设置人物', () => go('people')]

/** 采用助手的建议：对得上故事主线的，直接写进那一格 */
function adoptFact(x) { const k = { 低点: 'low', 转折: 'turn', 结局: 'ending', 冲突: 'obstacle' }[x.label], d = D(), p = { facts: d.facts.map((y) => (y.id === x.id ? { ...y, status: 'confirmed' } : y)) }; if (d.video_type === 'film' && k) { p.story = { ...d.story, [k]: x.value }; if (k === 'ending') { p.story.ending_title = ''; p.form = { ...d.form, film: { ...d.form.film, ending: x.value } } } p.facts = d.facts.filter((y) => y.id !== x.id) } redraw(p) }
/** 短剧接上一集：带来人物、造型和场景 */
async function follow() {
  await flush(); const l = (await get('/projects')).filter((p) => p.id !== G.p.id && p.type === '短剧'), w = { actors: true, places: true, prev: D().prev || l[0]?.id }
  if (!l.length) return modal('还没有别的短剧', h('p', {}, '先做好第一集，再新建一部短剧，就能在这里选它当上一集。'))
  const box = h('div', { class: 'g4' }), draw = () => box.replaceChildren(...l.map((p) => card({ img: p.cover, name: p.title, sub: `${sec(p.duration_ms)} 秒，${p.shots} 镜` }, p.id === w.prev, () => { w.prev = p.id; draw() }))); draw()
  if (!(await modal('接着哪一集拍？', h('div', {}, box, h('h3', {}, '带过来的内容'), check('人物、造型和道具', true, (v) => (w.actors = v)), check('上一集最后的场景', true, (v) => (w.places = v)), h('p', { class: 'dim small' }, '上一集的结尾会填进“上一集结尾”。已经填好的同名人物不会重复。')), [['取消', false], ['带过来', true, 'p']], true))) return
  take(await post(`/projects/${G.p.id}/follow`, w)); render(); toast('上一集的内容带过来了，可以接着写这一集。')
}
/** 片种交付物：话术、清单、提纲……自动整理一份，可以改、可以请文本模型写。
 *  bare：开在对话框里（对话框已经有标题）。写好或恢复以后这张卡自己重画：开在对话框里时，页面重画够不着它 */
function sheetCard(dv, bare) {
  const t = type(), say = ['commerce', 'visit', 'bio', 'docu', 'product'].includes(t.id), card = h('div', { class: 'card' }); let sheet = dv.sheet
  const put = async (v) => { redraw({ sheets: { ...D().sheets, [t.id]: v } }); sheet = v || (await derive()).sheet; draw() }
  const draw = () => {
    const d = D(), back = link('恢复自动整理', () => put('')); back.hidden = !d.sheets?.[t.id]
    const box = h('textarea', { rows: 18, value: sheet, 'aria-label': t.deliver, oninput: (e) => { save({ sheets: { ...D().sheets, [t.id]: e.target.value } }); sheet = e.target.value; back.hidden = !e.target.value } })
    card.replaceChildren(...h('div', {}, h('div', { class: 'flex' }, !bare && h('h2', { style: 'margin:0' }, t.deliver), h('span', { class: 'right' }, back)), h('div', { style: 'margin:12px 0' }, box), h('div', { class: 'flex' }, btn('请文本模型写', async () => { if (!(await llm())) return modal('还没有文本模型', h('p', {}, G.me.admin ? ['在 ', h('a', { href: '#/settings' }, '设置'), ' 里选好文本模型后，这里就能一键写出。现在可以直接在上面改。'] : '请联系管理员选用文本模型。现在可以直接在上面改。')); if (D().sheets?.[t.id] && !(await confirm('重新写一份？', '你改过的这一份会被替换。', '重新写'))) return; await flush(); const v = await waiting('正在写，一般不到一分钟…', post(`/projects/${G.p.id}/write`, { what: 'sheet' })); await put(v.text); toast('写好了。') }, 's'), btn('复制', () => copy(box.value), 's'), btn('下载', () => { const a = h('a', { href: URL.createObjectURL(new Blob([box.value], { type: 'text/plain' })), download: `${d.title}-${t.deliver}.txt` }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000) }, 's'), say && link('挑几句当旁白', () => toLines(box.value)))).childNodes)
  }
  draw(); return card
}
/** 从交付物里挑句子放进台词，交给旁白念 */
async function toLines(t) {
  let v = t.split('\n').map((x) => x.replace(/^\s*(□|[-·]|\d+[.、])\s*/, '').trim()).filter((x) => x && !/^【.*】$/.test(x) && !/待补|待核对/.test(x)).join('\n')
  if (!(await modal('哪几句要念出来？', h('div', {}, h('p', { class: 'dim' }, '每行一句，删掉不要的。会按片长依次排开，交给旁白念。'), field('', v, (x) => (v = x), { area: 1, rows: 9 })), [['取消', false], ['放进台词', true, 'p']]))) return
  const rows = v.split('\n').map((x) => x.trim()).filter(Boolean); if (!rows.length) return; const d = D(), n = [...d.lines], step = d.duration_ms / rows.length
  rows.forEach((x, i) => n.push({ id: nid(n, 'D'), actor_id: 'narrator', text: x, start_ms: Math.round(i * step), end_ms: Math.round(Math.min((i + 1) * step, i * step + 6000)), lang: '', tone: '自然', speed: 'natural', locked: true, audio: '', audio_ms: 0, audio_for: '' })); redraw({ lines: n, language: { ...d.language, narrator: 'on' } }); toast(`${rows.length} 句已放进台词。`, false, ['去看看', () => go('lines')])
}
/** 不靠“故事起伏”的片种：按自己的段落来写，旁边是交付物 */
function outline(dv) {
  const d = D(), t = type(), f = d.form[t.id] || {}, talk = t.id === 'talk', seen = new Set()
  const beats = t.beats.filter(([, k]) => { const x = t.fields.find((y) => y.k === k); return (!x?.when || checked(x.when)) && !seen.has(k) && seen.add(k) }), all = beats.reduce((n, b) => n + b[2], 0)
  const set = (k, v) => { const form = clone(D().form); (form[t.id] ||= {})[k] = v; save({ form }) }, extra = asks().filter((x) => !beats.some((b) => b[1] === x.k))
  const F = (x, l, hint, rows = 2) => h('div', {}, field(hint ? [l, h('span', { class: 'ms' }, hint)] : l, f[x.k], (v) => set(x.k, v), { area: 1, rows, ph: x.ph, mic: 1 }))
  const n = [...(f.script || '')].filter((c) => /[\p{L}\p{N}]/u.test(c)).length
  const draft = async () => { if (!(await llm())) return toast('还没有选用文本模型，可以自己写或粘贴稿子。', true); if (!f.topic && !f.script) return toast('先写一句这一条讲什么。', true); if (f.script && !(await confirm('重写口播稿？', '现在的稿子会被替换。', '重写'))) return; await flush(); const v = await waiting('正在写口播稿…', post(`/projects/${G.p.id}/write`, { what: 'script' })); set('script', v.text); render() }
  return { title: `这支${t.name}按什么顺序拍？`, head: [badge(`${sec(d.duration_ms)} 秒`), gated(d.prev ? '换一部上一集' : '接着上一集拍', t.id !== 'drama' && '只有“短剧”能接着上一集拍，先在“类型”里选短剧。', follow, 's')], body: h('div', { class: 'g2' }, h('div', { class: 'card outline' }, talk ? [extra.map((x) => F(x, x.l)), h('div', {}, field('口播原稿（一字不改地念）', f.script, (v) => { set('script', v) }, { area: 1, rows: 10, ph: t.fields.find((x) => x.k === 'script').ph, mic: 1 })), h('div', { class: 'flex', style: 'margin-top:10px' }, btn('请文本模型写稿', draft, 's'), n > 0 && h('span', { class: n / 4 > d.duration_ms / 1000 ? 'gold small' : 'dim small' }, `${n} 个字，念完大约 ${Math.round(n / 4 + (f.script.match(/[。！？!?]/g) || []).length * 0.7)} 秒，片长 ${sec(d.duration_ms)} 秒。`)), t.radio && [h('h3', {}, '机位'), chips(t.radio.options, f[t.radio.k] || t.radio.options[0], (v) => { set(t.radio.k, v); render() })]] : [beats.map(([name, k, w]) => { const x = t.fields.find((y) => y.k === k); return x && F(x, name === x.l ? name : `${name}　${x.l}`, `约 ${Math.max(1, Math.round((d.duration_ms / 1000) * w / all))} 秒`) }), extra.map((x) => F(x, x.l + (x.opt ? '（可不填）' : '')))]), sheetCard(dv)),
    status: talk ? '稿子会一句句变成台词、字幕和配音' : '没填的段落不会替你编', back: ['上一步', () => go(t.nopeople ? 'story' : 'people')], next: [d.shots.length ? '重新排分镜' : '排出分镜', () => replan({ to: d.duration_ms > 60000 ? 'scenes' : 'place' })], more: d.shots.length > 0 && ['分镜不动，下一步', () => go('place')] }
}

// ---------- 故事：对话 + 表单 ----------
S.story = () => {
  const d = D(), t = type(), f = d.form[t.id] || {}
  // 用表单填过、对话里还没开口的片子，再打开时接着用表单（不然对话区像什么都没说过）
  const mode = (G.ui.storyForm ?? (Object.keys(f).length > 0 && !d.chat.some((m) => m.role === 'user'))) ? 'form' : 'chat'
  if (!t.id) return { title: '先选影片类型', body: hollow('选好类型后，助手才知道该问什么。'), next: ['去选类型', () => go('type')] }
  if (!d.chat.length && mode === 'chat' && !G.ui.opening) { G.ui.opening = true; flush().then(() => post('/chat', { project_id: G.p.id, open: true })).then((v) => { take(v); G.ui.opening = false; render() }).catch((e) => { G.ui.opening = false; toast(e.message, true) }) }
  const last = [...d.chat].reverse().find((m) => m.role === 'ai')
  const box = h('textarea', { rows: 2, 'aria-label': '回答', placeholder: '想到什么就说什么，回车发送', value: G.ui.draft || '', oninput: (e) => (G.ui.draft = e.target.value) })
  // 先把用户的话显示出来，再等回应；等的时候不重复发送
  const say = async (text, skip) => {
    if (G.ui.saying) return; G.ui.saying = true
    const log = document.querySelector('.chatlog'), tmp = [text && h('div', { class: 'msg user' }, text), h('div', { class: 'msg', role: 'status', 'aria-label': '正在回应' }, h('i', { class: 'pulse' }))].filter(Boolean); log?.append(...tmp); if (log) log.scrollTop = 1e9; box.value = ''
    try { await flush(); const key = last && !['done', 'paste'].includes(last.key) ? last.key : ''; const v = await post('/chat', { project_id: G.p.id, text, key, skip: !!skip }); G.ui.draft = ''; take(v); G.ui.saying = false; render() } catch (e) { tmp.forEach((x) => x.remove()); box.value = G.ui.draft = text; throw e } finally { G.ui.saying = false }
  }
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); if (box.value.trim()) act(() => say(box.value.trim()))() } })
  const set = (k, v) => { const form = clone(D().form); (form[t.id] ||= {})[k] = v; const p = { form }; if (t.id === 'film' && ['goal', 'obstacle', 'moment', 'ending'].includes(k)) p.story = { ...D().story, [k]: v }; save(p); noted() }
  // 右边“已记下的内容”：表单里每填一格就跟着重画（只画这张卡，正在打字的输入框不动）
  const facts = h('div', { class: 'card' }), noted = () => { const d = D(), f = d.form[t.id] || {}, maybe = d.facts.filter((x) => x.status === 'suggested'); facts.replaceChildren(...h('div', {}, h('h2', {}, '已记下的内容'), d.facts.filter((x) => x.status === 'confirmed').map((x) => h('div', { class: 'kv' }, h('span', { title: x.quote ? `原话：${x.quote}` : '' }, x.label), h('span', {}, x.value, '　', link('改', async () => { let v = x.value; if (await modal(`修改${x.label}`, h('div', {}, x.quote && h('p', { class: 'dim' }, `原话：${x.quote}`), field('', v, (y) => (v = y))), [['取消', false], ['删除', () => { redraw({ facts: d.facts.filter((y) => y !== x) }) }, 'bad'], ['保存', true, 'p']]) === true && find(D().facts, x.id)) redraw({ facts: v.trim() ? D().facts.map((y) => (y.id === x.id ? { ...y, value: v.trim() } : y)) : D().facts.filter((y) => y.id !== x.id) }) })))), !d.facts.length && !asks().some((x) => f[x.k]) && h('p', { class: 'dim' }, '人物、地点和天气会从你的话里整理到这里。'),
    asks().filter((x) => f[x.k]).map((x) => h('div', { class: 'kv' }, h('span', {}, x.l), h('span', {}, f[x.k], '　', link('改', async () => { let v = f[x.k]; if (await modal(`修改${x.l}`, field('', v, (y) => (v = y), { area: 1, rows: 4 }), [['取消', false], ['保存', true, 'p']])) { set(x.k, v.trim()); render() } })))),
    maybe.length > 0 && [h('h3', {}, '助手的建议'), h('p', { class: 'dim small', style: 'margin-top:-4px' }, '你没说过的内容，采用后才会写进影片。'), maybe.map((x) => h('div', { class: 'kv' }, h('span', {}, x.label), h('span', {}, x.value, '　', link('采用', () => adoptFact(x)), '　', link('不要', () => redraw({ facts: D().facts.map((y) => (y.id === x.id ? { ...y, status: 'rejected' } : y)) })))))],
    t.id === 'drama' && h('div', { style: 'margin-top:14px' }, btn(d.prev ? '换一部上一集' : '接着上一集拍', follow, 's')), t.note && h('p', { class: 'dim small' }, t.note)).childNodes) }
  noted()
  // 还没开口的时候，上面那一大片不空着：放几句现成的想法，点一下填进输入框
  const ideas = !d.chat.some((m) => m.role === 'user') && !G.ui.opening && h('div', { class: 'ideas' }, h('p', { class: 'dim' }, '不知道怎么开口，可以先点一句：'), LINES.slice(0, 3).map((x) => h('button', { type: 'button', class: 'idea', onclick: () => { box.value = G.ui.draft = x; box.focus() } }, x)))
  const chat = h('div', { class: 'card' }, h('div', { class: 'chatlog' }, ideas, d.chat.map((m) => h('div', { class: 'msg ' + m.role }, m.text)), G.ui.opening && h('div', { class: 'msg' }, '…')),
    last?.options?.length > 0 && !last.picked && h('div', { class: 'chips', style: 'margin:12px 0' }, last.options.map((o) => btn(o, () => say(o), 's'))), last?.key === 'paste' && btn('去核对长文', () => { G.ui.paste = d.chat.filter((m) => m.role === 'user').at(-1)?.text; go('paste') }, 's'),
    h('div', { style: 'margin-top:12px' }, box), h('div', { class: 'flex', style: 'margin-top:8px' }, mic(box), link('粘贴长文', () => go('paste')), last && !['done', 'paste'].includes(last.key) && link('先跳过', () => say('', true)), h('span', { class: 'right' }, btn('发送', () => box.value.trim() && say(box.value.trim()), 'p s'))))
  const form = h('div', { class: 'card' }, asks().map((x) => field(x.q + (x.opt ? '（可跳过）' : ''), f[x.k], (v) => set(x.k, v), { area: 1, rows: 2, ph: x.ph, mic: 1 })), t.checks.length > 0 && [h('h3', {}, '要做到（可多选）'), chips(t.checks, d.checks[t.id], (v) => { redraw({ checks: { ...d.checks, [t.id]: v } }); if (t.id === 'drama' && !d.prev && v.length > (d.checks.drama || []).length && ['复用角色', '沿用场景'].includes(v.at(-1))) return follow() }, true)], t.radio && [h('h3', {}, '方式'), chips(t.radio.options, f[t.radio.k], (v) => { set(t.radio.k, v); render() })],
    ['commerce', 'product'].includes(t.id) && [h('h3', {}, '产品图'), h('div', { class: 'flex' }, d.scenes[0]?.place.asset?.startsWith('ast_') && img(d.scenes[0].place.asset, '产品图', 'thumb'), btn('上传产品图', async () => { const v = await upload('image', await pickFile(ACCEPT.image)); if (v) { const sc = d.scenes.length ? clone(d.scenes) : [{ id: 'S01', title: '主场景', start_ms: 0, end_ms: d.duration_ms, place: {}, env: [], picks: [], changes: [], knows: [] }]; sc[0].place = { ...sc[0].place, asset: v.id, name: sc[0].place.name || '产品展示台' }; redraw({ scenes: sc }) } }, 's'))])
  return { title: t.ask, head: [badge(`${t.name}　${sec(d.duration_ms)} 秒`), link(mode === 'chat' ? '改用表单填写' : '改用对话', () => { G.ui.storyForm = mode === 'chat'; render() })], body: h('div', { class: 'g21' }, mode === 'chat' ? chat : form, facts), status: `下一步会得到：${t.deliver}`, back: ['上一步', () => go('length')], next: !d.medium ? ['下一步，选呈现方式', () => go('medium')] : !d.style_id ? ['下一步，选画风', () => go('style')] : afterStory() }
}
S.paste = () => {
  const d = D(), raw = d.raw.at(-1), open = d.parse.filter((x) => x.status === 'suggested'), cur = G.ui.item
  const box = h('textarea', { rows: 9, 'aria-label': '原文', placeholder: '把写给 GPT 的话、剧本或长提示词整段贴在这里', value: G.ui.paste ?? raw?.text ?? '', oninput: (e) => (G.ui.paste = e.target.value) })
  const parse = async () => { await flush(); if (d.parse.length && box.value.trim() === raw?.text) return toast('这段已经整理过了。'); take(await post('/briefs/parse', { project_id: G.p.id, text: box.value })); G.ui.paste = null; render() }
  const decide = async (items) => { await flush(); take(await api('PATCH', `/briefs/${G.p.id}`, { items })); render() }
  const marked = () => { const it = find(d.parse, cur); if (!raw || !it || it.raw_id !== raw.id) return raw?.text || ''; const c = [...raw.text]; return [c.slice(0, it.start).join(''), h('mark', {}, c.slice(it.start, it.end).join('')), c.slice(it.end).join('')] }
  const groups = [...new Set(d.parse.map((x) => x.group))].sort((a, b) => (b === '疑点') - (a === '疑点'))
  const item = (x) => h('div', { class: 'card', style: 'padding:12px 14px;margin:0 0 10px' }, h('div', { class: 'flex' }, h('b', {}, x.label), h('span', { class: 'badge right' }, { confirmed: '已确认', rejected: '不采用', suggested: x.question ? '等你决定' : '待确认' }[x.status])), h('p', {}, x.value), h('button', { class: 'link small', type: 'button', onclick: () => { G.ui.item = x.id; render() } }, `原句：${x.quote}`),
    x.question ? h('div', {}, h('p', { class: 'gold' }, x.question), x.suggest && h('p', { class: 'dim small' }, x.suggest), chips(x.options, x.status !== 'confirmed' ? '' : x.key === 'line' ? x.actor || '旁白' : x.value, (v) => decide([{ item_id: x.id, status: 'confirmed', value: v }]))) : h('div', { class: 'flex' }, x.status !== 'confirmed' && link('接受', () => decide([{ item_id: x.id, status: 'confirmed' }])), x.status !== 'rejected' && link('不采用', () => decide([{ item_id: x.id, status: 'rejected' }])), link('改写', async () => { let v = x.value; if (await modal('改写这一项', h('div', {}, h('p', { class: 'dim' }, `原句：${x.quote}`), field('', v, (y) => (v = y), { area: 1 })), [['取消', false], ['保存', true, 'p']])) await decide([{ item_id: x.id, status: 'confirmed', value: v }]) })))
  const finish = async () => { const plain = open.filter((x) => !x.question).map((x) => ({ item_id: x.id, status: 'confirmed' })); if (plain.length) await decide(plain); const left = D().parse.filter((x) => x.status === 'suggested' && x.question).length; if (left) return toast(`还有 ${left} 个疑问，请先选一个答案。`, true); await replan({ to: isAction() ? 'positions' : 'shots' }) }
  return { title: '先核对，再写进分镜', head: [d.parse.length > 0 && badge(`识别 ${d.parse.length} 项　${open.length} 项待确认`), d.parse.length > 0 && link(G.ui.edit ? '看核对结果' : '换一段原文', () => { G.ui.edit = !G.ui.edit; render() })], body: d.parse.length && !G.ui.edit ? h('div', { class: 'g2' }, h('div', { class: 'card' }, h('h2', {}, '原文'), h('div', { class: 'pre' }, marked()), d.events.length > 0 && [h('h3', {}, '动作顺序'), h('ol', { style: 'padding-left:22px' }, d.events.map((e) => h('li', {}, e.text, e.at_ms >= 0 && h('b', { class: 'gold' }, `　从第 ${sec(e.at_ms)} 秒起`), e.duration_ms > 0 && h('b', { class: 'mint' }, `　持续 ${sec(e.duration_ms)} 秒`), e.result && h('span', { class: 'dim', style: 'display:inline-block;margin-left:1em' }, e.result))))]), h('div', {}, groups.map((g) => [h('h3', {}, g), d.parse.filter((x) => x.group === g).map(item)]))) : h('div', {}, box, h('div', { class: 'flex' }, mic(box), h('span', { class: 'dim small' }, '引号里的台词只当台词，不当作操作要求。'), h('span', { class: 'right' }, btn('整理这段话', async () => { G.ui.edit = false; await parse() }, 'p')))),
  status: d.parse.length ? '点原句可以在左侧看到它的位置' : '两种顺序都能读：先说格式，或先讲剧情', back: ['返回对话', () => go('story')], next: d.parse.length ? ['确认并排出分镜', finish] : null }
}

// ---------- 角色 ----------
const newActor = (d, x = {}) => ({ id: nid(d.actors, 'C'), name: '', relation: '', features: '', looks: [], wear: [], traits: [], weapon_follows: true, origin: 'user', ...x })
const face = (a) => { const l = find(a.looks, a.wear.at(-1)?.look_id) || a.looks[0]; return l?.asset || a.photo }
// held：这一页手里拿着的那个角色。填了一格不重画页面的时候，它也跟着改，按钮和确认框读到的才是刚填的（不然“删除未命名？”）
let held = null
function who(d) { if (!find(d.actors, G.ui.actor)) G.ui.actor = d.actors[0]?.id; return (held = find(d.actors, G.ui.actor)) }
const setActor = (id, p, re) => { save({ actors: D().actors.map((a) => (a.id === id ? { ...a, ...p } : a)) }); if (held?.id === id) Object.assign(held, p); if (re) render() }
const actorTabs = (d) => h('div', { class: 'chips', style: 'margin-bottom:16px' }, d.actors.map((a) => chip(a.name || '未命名', a.id === G.ui.actor, () => { G.ui.actor = a.id; render() })), btn('＋ 添加人物', () => { const a = newActor(d); G.ui.actor = a.id; redraw({ actors: [...d.actors, a] }) }, 's'))
/** 多人合照先框出主体；原图留在本片素材里 */
async function frame(file) {
  if (!file) return null
  const url = URL.createObjectURL(file), pic = h('img', { src: url, alt: '刚选的照片', draggable: 'false', style: 'display:block;max-width:100%;max-height:52vh;touch-action:none;cursor:crosshair' }), box = h('div', { style: 'position:absolute;border:2px solid #fff;box-shadow:0 0 0 9999px #0009;pointer-events:none;display:none' }), wrap = h('div', { style: 'position:relative;overflow:hidden;width:fit-content;margin:auto;touch-action:none' }, pic, box); let r = null
  wrap.onpointerdown = (e) => { e.preventDefault(); wrap.setPointerCapture(e.pointerId); const b = pic.getBoundingClientRect(), at = (m) => [Math.min(b.width, Math.max(0, m.clientX - b.left)), Math.min(b.height, Math.max(0, m.clientY - b.top))], [x0, y0] = at(e); wrap.onpointermove = (m) => { const [x, y] = at(m); r = { x: Math.min(x0, x), y: Math.min(y0, y), w: Math.abs(x - x0), h: Math.abs(y - y0), k: pic.naturalWidth / b.width }; box.style.cssText += `;display:block;left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px` }; wrap.onpointerup = wrap.onpointercancel = () => (wrap.onpointermove = null) }
  try {
    const way = await modal('照片里只有这一个人吗？', h('div', {}, h('p', { class: 'dim' }, '只有一个人就直接用整张。多人合照请在图上拖一个框，圈出要用的那个人。'), wrap), [['取消', null], ['用整张', 'all'], ['用框选的部分', () => { if (!r || r.w < 12 || r.h < 12) { toast('先在照片上拖一个框。', true); return false } return 'crop' }, 'p']], true)
    if (way !== 'crop') return way ? file : null
    await upload('image', file)
    const c = h('canvas', { width: Math.round(r.w * r.k), height: Math.round(r.h * r.k) }); c.getContext('2d').drawImage(pic, r.x * r.k, r.y * r.k, r.w * r.k, r.h * r.k, 0, 0, c.width, c.height)
    const b = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.95)); return new File([b], `${file.name.replace(/\.\w+$/, '')} 框选.jpg`, { type: 'image/jpeg' })
  } finally { URL.revokeObjectURL(url) }
}
async function photo(a) {
  const ok = await modal('这张照片用来做什么？', (() => { let c = false; const box = h('div', {}, h('p', {}, '照片会作为长相参考，用于定妆图和本片生成。'), h('p', { class: 'dim' }, '保存在你自己的服务器上。只有确认生成时，才会把它发给当时所选的模型服务。可以随时在素材里删除。'), check('这是我本人，或我已获得照片中人的使用许可', false, (v) => (c = v))); box.ok = () => c; return (G.ui.consent = box) })(), [['取消', null], ['选择照片', () => { if (!G.ui.consent.ok()) { toast('请先确认使用授权。', true); return false } return true }, 'p']])
  if (!ok) return
  const v = await upload('image', await frame(await pickFile(ACCEPT.image)), undefined, '&face=1'); if (v) setActor(a.id, { photo: v.id, consent: true, origin: 'upload' }, true)
}
S.people = () => {
  const d = D(), a = who(d)
  if (!a) return { title: '谁会出现在影片里？', body: [h('p', { class: 'dim', style: 'margin:-14px 0 26px' }, type().nopeople ? '产品片可以只拍产品，不需要人物。' : '填好姓名和造型就够了，其他可以以后补。'), (() => { const l = (d.facts.find((x) => x.label === '人物')?.value || '').split(/[、和]/).filter((x) => x && x !== '我'); return l.length > 0 && h('div', { class: 'flex', style: 'margin-bottom:22px' }, h('span', { class: 'dim' }, '故事里提到'), l.map((n) => btn(`＋ ${n}`, () => redraw({ actors: [...D().actors, newActor(D(), { name: n })] }), 's')), l.length > 1 && link('全部添加', () => { const x = [...D().actors]; l.forEach((n) => x.push(newActor({ ...D(), actors: x }, { name: n }))); redraw({ actors: x }) })) })(), h('div', { class: 'grid cast' }, h('button', { type: 'button', class: 'pick blank', onclick: () => redraw({ actors: [newActor(d)] }) }, icon('plus', 28), h('b', {}, '新建人物'), h('span', {}, '上传照片，或用文字描述')), [['林川', 'actor-linchuan', '短发，二十多岁'], ['阿禾', 'actor-ahe', '黑色长发，二十岁上下']].map(([n, i, f]) => card({ name: n, sub: f, img: i, tag: '角色库' }, false, () => redraw({ actors: [newActor(d, { name: n, features: f, origin: 'library', looks: [{ id: 'L01', name: '默认造型', desc: '', asset: 'lib:' + i }], wear: [{ look_id: 'L01', scope: 'all', scene_id: '' }] })] }))))], back: ['上一步', () => go('story')], next: ['没有人物，继续', () => go(type().nopeople || (isAction() && D().duration_ms <= 60000) ? 'place' : 'ending')] }
  const props = d.props.filter((p) => p.owner === a.id)
  const wear = async (l) => {
    await flush(); const s = { scope: 'all', scene: d.scenes[0]?.id || '' }
    const pre = await api('PUT', `/actors/${a.id}`, { project_id: G.p.id, look_id: l.id }); const im = pre.impact
    if (d.shots.length) { const box = h('div', {}); const draw = () => box.replaceChildren(kv('需要更新', im.update), kv('需要复查', im.review.length ? `第 ${im.review.join('、')} 镜` : '无', 'gold'), kv('可以沿用', im.reuse.length ? `第 ${im.reuse.join('、')} 镜` : '无'), kv('保留不变', im.keep), h('h3', {}, '从哪里开始换？'), chips([['all', '全片'], ...(d.scenes.length > 1 ? [['only', '仅某一场'], ['from', '从某一场起']] : [])], s.scope, (v) => { s.scope = v; draw() }), s.scope !== 'all' ? h('div', { style: 'margin-top:10px' }, select(d.scenes.map((x, i) => [x.id, `第 ${i + 1} 场　${x.title}`]), s.scene, (v) => (s.scene = v))) : '', banner('重新生成前会另外报价。确认这次修改不会扣点。', true)); draw(); if (!(await modal(`给${a.name}换成“${l.name}”？`, box, [['取消修改', false], ['确认换装', true, 'p']]))) return }
    take(await api('PUT', `/actors/${a.id}`, { project_id: G.p.id, look_id: l.id, scope: s.scope, scene_id: s.scene })); render()
  }
  const addLook = async (o) => { const l = { id: nid(a.looks, 'L'), name: o.name, desc: o.words || '', asset: '', trial: o.trial || '' }; const asset = o.asset || (a.photo || a.looks.length ? await drawImage({ type: 'look', actor_id: a.id, trial: o.trial }, o.trial ? '' : l.desc) : null); if (asset) l.asset = asset; setActor(a.id, { looks: [...a.looks, l] }, true) }
  return { title: `给${a.name || '这个角色'}定造型`, head: [badge(`共 ${d.actors.length} 人`), link('删除这个角色', async () => { const n = d.lines.filter((l) => l.actor_id === a.id).length, m = d.shots.filter((s) => s.actors.includes(a.id)).length; if (await confirm(`删除${a.name || '未命名'}？`, `会影响 ${m} 个镜头和 ${n} 句台词。镜头会保留，只去掉这个人物。`, '删除')) redraw({ actors: d.actors.filter((x) => x.id !== a.id), props: d.props.filter((p) => p.owner !== a.id), lines: d.lines.filter((l) => l.actor_id !== a.id), shots: d.shots.map((s) => ({ ...s, actors: s.actors.filter((x) => x !== a.id), acting: s.acting.filter((x) => x.actor_id !== a.id) })), scenes: d.scenes.map((s) => ({ ...s, changes: s.changes.filter((x) => x.actor_id !== a.id), knows: s.knows.filter((x) => x.who !== a.id) })) }) })], body: [actorTabs(d), h('div', { class: 'g12' }, h('div', {}, h('div', { class: 'media face' }, face(a) ? img(face(a), a.name) : h('div', { class: 'loading' }, '上传照片，或选一套造型来生成'), h('span', { class: 'tag' }, `${a.name || '未命名'}　${a.relation || ''}`)), h('div', { class: 'flex', style: 'margin-top:10px' }, btn(a.photo ? '换参考照片' : '上传照片', () => photo(a), 's'), btn('从角色库选', () => fromCast(a), 's'), G.me.admin && gated('存到角色库', !a.name.trim() && '先给这个角色起个名字。', () => toCast(a), 's')), a.photo && [h('p', { class: 'dim small' }, '原始照片保留在本片素材里。'), !a.consent && check('我已确认可以使用这张照片', false, (v) => setActor(a.id, { consent: v }, true))]),
    h('div', { class: 'card' }, h('div', { class: 'g2' }, ((fld) => { fld.querySelector('input').addEventListener('change', (e) => { const v = e.target.value.trim(); if (v && D().actors.some((x) => x.id !== a.id && (x.name || '').trim() === v)) toast(`已经有一个叫“${v}”的角色了。同名的两个人在排镜头和配音时容易分不清，建议改一个。`, true) }); return fld })(field('姓名', a.name, (v) => { setActor(a.id, { name: v }); const n = v.trim() || '未命名', $1 = (q) => document.querySelector(q); $1('main .chips .on.chip')?.replaceChildren(n); $1('main h1')?.replaceChildren(`给${v.trim() || '这个角色'}定造型`); $1('main .face .tag')?.replaceChildren([n, a.relation].filter(Boolean).join('　')) }, { max: 20 })), field('和其他人的关系', a.relation, (v) => setActor(a.id, { relation: v }), { ph: '哥哥' })), field('外形特征', a.features, (v) => setActor(a.id, { features: v }), { ph: '短发，二十多岁', mic: 1 }),
      h('h3', {}, '服装和造型'), h('div', { class: 'grid' }, a.looks.map((l) => { const on = a.wear.some((w) => w.look_id === l.id); return card({ name: l.name, img: l.asset, tag: l.trial ? '试画' : on ? a.wear.filter((w) => w.look_id === l.id).map((w) => ({ all: '全片', only: '仅', from: '起自' })[w.scope] + (w.scope === 'all' ? '' : `第 ${d.scenes.findIndex((s) => s.id === w.scene_id) + 1} 场`)).join('、') : '' }, on, async () => { const r = await modal(l.name, h('div', {}, l.asset && h('div', { class: 'media' }, img(l.asset)), field('造型描述', l.desc, (v) => (l.desc = v), { area: 1, ph: '藏蓝色连帽雨衣，不要帽子' })), [['删除造型', 'del', 'bad'], ['换图', 'img'], ['保存描述', 'save'], l.trial ? ['按这种形式做全片', 'medium'] : ['正式采用', 'use', 'p']]); if (r === 'del') return setActor(a.id, { looks: a.looks.filter((x) => x !== l), wear: a.wear.filter((w) => w.look_id !== l.id) }, true); if (r === 'medium') return go('medium'); if (r === 'img') { const v = await pickImage('选择定妆图', { target: { type: 'look', actor_id: a.id }, note: l.desc }); if (v) setActor(a.id, { looks: a.looks.map((x) => (x.id === l.id ? { ...l, asset: v } : x)) }, true); return } if (r) { setActor(a.id, { looks: a.looks.map((x) => (x.id === l.id ? { ...l } : x)) }); if (r === 'use') await wear(l); else render() } }) })),
      h('div', { class: 'chips', style: 'margin-top:12px' }, C().looks.map((o) => btn('＋ ' + o.name, () => addLook(o), 's')), btn('自己描述', async () => { let v = ''; if (await modal('想穿什么？', (() => field('', '', (x) => (v = x), { area: 1, ph: '换成藏蓝色，不要帽子', mic: 1 }))(), [['取消', false], ['添加', true, 'p']]) && v) await addLook({ name: v.slice(0, 8), words: v }) }, 's'), btn('上传定妆图', async () => { const v = await upload('image', await pickFile(ACCEPT.image)); if (v) await addLook({ name: '上传造型', asset: v.id }) }, 's')),
      h('h3', {}, '随身道具'), props.map((p) => h('div', { class: 'flex nw' }, h('input', { type: 'text', value: p.name, 'aria-label': '道具名', oninput: (e) => save({ props: D().props.map((x) => (x.id === p.id ? { ...x, name: e.target.value } : x)) }) }), select(d.actors.map((x) => [x.id, x.name || '未命名']), p.owner, (v) => redraw({ props: D().props.map((x) => (x.id === p.id ? { ...x, owner: v, note: '换手要有明确动作' } : x)) }), 'sm', '由谁拿着'), link('删除', () => redraw({ props: d.props.filter((x) => x.id !== p.id) })))), link('＋ 添加道具', () => redraw({ props: [...d.props, { id: nid(d.props, 'P'), name: '', owner: a.id, note: '' }] }))))],
  status: '换装只改指定的场次，已确认的版本可以恢复', back: ['上一步', () => go('story')], next: [d.duration_ms > 60000 || d.video_type === 'drama' ? '设置性格和立场' : '保存人物', () => go(d.duration_ms > 60000 || d.video_type === 'drama' ? 'persona' : isAction() ? 'place' : 'ending')] }
}
/** 自带的两位加上工作室角色库里的人；工作室的图片会存一份到本片素材 */
async function fromCast(a) {
  const [mine, ready] = G.me.admin ? await Promise.all(['characters:list', 'characters:catalog'].map((c) => studio.ipc(c).catch(() => []))) : [[], []]
  const v = await modal('角色库', (close) => h('div', { class: 'g2' }, [...mine.map((c) => ({ n: c.name, f: c.look || '', about: c.manner || '', pic: c.picture || find(ready, c.id)?.picture })), { n: '林川', i: 'actor-linchuan', f: '短发，二十多岁' }, { n: '阿禾', i: 'actor-ahe', f: '黑色长发，二十岁上下' }].filter((x) => !x.i || !mine.some((c) => c.name === x.n)).map((x) => { const el = card({ name: x.n, img: x.i || '', sub: x.f || '没有外形描述' }, false, () => close(x)); if (x.pic) { const o = h('img', { src: studio.file(x.pic), alt: '', loading: 'lazy' }), old = el.querySelector('img,.ph'); old ? old.replaceWith(o) : el.prepend(o) } else if (!x.i) { const o = el.querySelector('.ph'); if (o) { o.classList.add('initial'); o.textContent = [...x.n][0] || '' } } return el })), [['取消', null]])
  if (!v) return
  let asset = v.i ? 'lib:' + v.i : ''
  if (v.pic) { const r = await fetch(studio.file(v.pic)); if (!r.ok) throw new Error('这个角色的图片读不出来，请到角色页检查。'); const ext = (v.pic.match(/\.(png|jpe?g|webp)$/i) || ['.jpg'])[0]; asset = (await upload('image', await r.blob(), v.n + ext)).id }
  const now = find(D().actors, a.id), id = nid(now.looks, 'L')
  setActor(a.id, { name: now.name || v.n, features: now.features || v.f, behavior: now.behavior || v.about || '', origin: 'library', ...(asset ? { looks: [...now.looks, { id, name: '默认造型', desc: '', asset, trial: '' }], wear: now.wear.length ? now.wear : [{ look_id: id, scope: 'all', scene_id: '' }] } : {}) }, true)
}
async function toCast(a) {
  await flush(); const n = a.name.trim()
  if ((await studio.ipc('characters:list')).some((c) => c.name === n) && !(await confirm(`角色库里已经有“${n}”`, '再存一次会多出一个同名角色，原来那个不变。', '仍然保存'))) return
  const v = await post(`/projects/${G.p.id}/actors/${a.id}/studio-cast`, {}); toast(v.pictures ? `“${n}”已存到角色库，带上了 ${v.pictures} 张图。` : `“${n}”已存到角色库，还没有图片。`)
}
const terms = (g) => G.cat.terms.filter((t) => t.group === g)
/** 词库面板：分类、搜索、多选、清空、自己写 */
function lexPanel(groups, picks, set, key, extra) {
  const u = (G.ui.lex ||= {}), q = u.q || '', cats = groups.flatMap((g) => find(G.cat.groups, g).cats.map((c) => ({ ...c, g })))
  if (!u[key]) u[key] = `${cats[0].g}.${cats[0].id}`
  const list = q ? groups.flatMap(terms).filter((t) => t.name.includes(q) || t.text.includes(q) || t.aliases.some((a) => a.includes(q))) : terms(u[key].split('.')[0]).filter((t) => `${t.group}.${t.cat}` === u[key])
  const on = (t) => picks.some((p) => p.id === t.id)
  // 用拼音输入时，选定汉字后才触发一次搜索
  const find2 = async () => { await render(); const s = document.querySelector('input[type=search]'); s?.focus(); s?.setSelectionRange(9e3, 9e3) }
  const search = h('input', { type: 'search', placeholder: '搜索动作或叫法', value: q, 'aria-label': '搜索词库', oninput: (e) => { u.q = e.target.value; if (!e.isComposing) find2() }, oncompositionend: (e) => { u.q = e.target.value; find2() } })
  return h('div', {}, h('div', { class: 'flex nw' }, search, picks.length > 0 && link('清空', () => set([]))), !q && groups.map((g) => h('div', { class: 'flex', style: 'margin-top:8px' }, h('span', { class: 'dim small', style: 'min-width:74px' }, find(G.cat.groups, g).name), find(G.cat.groups, g).cats.map((c) => h('button', { type: 'button', class: 'link small' + (u[key] === `${g}.${c.id}` ? ' gold' : ''), onclick: () => { u[key] = `${g}.${c.id}`; render() } }, c.name)))),
    h('div', { class: 'chips', style: 'margin:14px 0' }, list.map((t) => h('span', { title: t.text }, chip(t.name, on(t), () => set(on(t) ? picks.filter((p) => p.id !== t.id) : [...picks, pickOf(t)]), true)))), !list.length && h('p', { class: 'dim' }, '没有这个词，可以自己写。'),
    link('＋ 自己写一个', async () => { let n = '', x = ''; if (await modal('补充自己的写法', h('div', {}, field('名称', '', (v) => (n = v), { max: 20 }), field('画面里会看到什么', '', (v) => (x = v), { area: 1 })), [['取消', false], ['加入', true, 'p']]) && n && x) set([...picks, { id: `own.${uuid().slice(0, 8)}`, v: 0, name: n, text: x }]) }), picks.length > 0 && [h('h3', {}, `已选 ${picks.length} 项（按发生顺序，可拖动）`), picks.map((p, i) => { const t = G.cat.terms.find((x) => x.id === p.id); return h('div', { class: 'kv', draggable: 'true', style: 'cursor:grab', ondragstart: (e) => { e.dataTransfer.setData('text/plain', String(i)); e.dataTransfer.effectAllowed = 'move' }, ondragover: (e) => e.preventDefault(), ondrop: (e) => { e.preventDefault(); const from = +e.dataTransfer.getData('text/plain'); if (!(from >= 0) || from === i || !picks[from]) return; const n = [...picks], [m] = n.splice(from, 1); n.splice(i, 0, m); set(n) } }, h('span', { style: 'color:var(--text)' }, `${i + 1}. ${p.name}`), h('span', { class: 'flex' }, key === 'fight' && p.id.startsWith('fight.') && D().actors.length > 1 && [['by', '谁出招'], ['to', '对谁']].map(([k, l]) => select([['', l], ...D().actors.map((a) => [a.id, a.name || '未命名'])], p[k] || '', (v) => set(picks.map((x) => (x === p ? { ...x, [k]: v } : x))), 'sm', `${p.name}${l}`)), h('span', { class: 'dim small' }, p.text), SPAN(p) && h('input', { type: 'text', class: 'sm span', value: p.span || '', maxlength: 40, placeholder: SPAN(p), 'aria-label': `${p.name}　${SPAN(p)}`, onchange: (e) => set(picks.map((x) => (x === p ? { ...x, span: e.target.value.trim() } : x))) }), t && t.v > p.v && link('用新版描述', () => set(picks.map((x) => (x === p ? { ...x, ...pickOf(t) } : x)))), i > 0 && link('上移', () => { const n = [...picks]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; set(n) }), link('移除', () => set(picks.filter((x) => x !== p))))) })], extra)
}
S.persona = () => {
  const d = D(), a = who(d); if (!a) return S.people()
  return { title: `${a.name || '他'}在故事里是怎样的人？`, head: [badge('长期设定')], body: [actorTabs(d), h('div', { class: 'g12' }, h('div', { class: 'card' }, face(a) && h('div', { class: 'media face' }, img(face(a)), h('span', { class: 'tag' }, `${a.name}　${a.relation}`)), field('目标', a.goal, (v) => setActor(a.id, { goal: v }), { ph: '赶在开船前送妹妹' }), field('顾虑', a.worry, (v) => setActor(a.id, { worry: v }), { ph: '怕再次失约' }), field('底线和例外', a.bottom_line, (v) => setActor(a.id, { bottom_line: v }), { ph: '重诺，绝不伤及恩人' }), field('经历', a.history, (v) => setActor(a.id, { history: v }), { area: 1, rows: 2 }), field('能力与限制', a.ability, (v) => setActor(a.id, { ability: v }), { ph: '受伤后右手难以握剑' })),
    h('div', { class: 'card' }, h('h3', {}, '叙事身份　单选'), chips(['主角', '配角', '旁白', '群演'], a.role, (v) => setActor(a.id, { role: v }, true)), h('h3', {}, '人物立场　可不选'), chips([...['正派', '反派', '中立', '亦正亦邪'].map((x) => [x, x]), ['', '不设定']], a.stance, (v) => setActor(a.id, { stance: v }, true)), h('h3', {}, '稳定性格　多选'), lexPanel(['persona'], a.traits, (v) => setActor(a.id, { traits: v }, true), 'persona'), field('性格怎么演出来？', a.behavior, (v) => setActor(a.id, { behavior: v }), { area: 1, rows: 2, ph: '不说自己有多急，车一停就冒雨跑。', mic: 1 })))],
  status: `只对${a.name || '这个角色'}生效　临时情绪在场次里单独改`, back: ['先跳过', () => go('ending')], next: ['保存人物设定', () => go('ending')] }
}

// ---------- 故事主线 ----------
S.ending = (dv) => {
  if (D().video_type && D().video_type !== 'film') return outline(dv)
  const d = D(), u = (G.ui.end ||= { round: 0 }), st = d.story
  if (!u.list && !u.busy) { u.busy = 1; flush().then(() => get(`/projects/${G.p.id}/endings?round=${u.round}${u.ai ? '&ai' : ''}`)).then((l) => (u.list = l)).catch((e) => { u.list = []; toast(e.message, true) }).finally(() => { u.busy = 0; render() }) }
  const set = (p, re) => { const form = clone(d.form); if (p.ending && d.video_type === 'film') (form.film ||= {}).ending = p.ending; save({ story: { ...D().story, ...p }, form }); if (re) render() }
  const own = h('input', { type: 'text', placeholder: '也可以自己写结局', 'aria-label': '自己写结局' })
  const F = (k, l, ph) => field(l, st[k], (v) => set({ [k]: v }), { area: 1, rows: 2, ph, mic: 1 })
  const long = d.duration_ms > 60000
  const plan = () => replan({ to: long ? 'scenes' : 'place' })
  return { title: long ? `把这个故事展开成 ${tc(d.duration_ms)}` : '故事最后会发生什么？', head: [link('换三个结局', async () => { u.ai = await llm(); u.round++; u.list = null; render() }), link(`看${type().deliver || '故事方向'}`, () => modal(type().deliver, sheetCard(dv, true), [['关闭', null]], true)), long && badge('长片分场')], body: h('div', { class: 'g21' }, h('div', {}, st.ending && !u.list?.some((e) => e.text === st.ending) ? h('blockquote', { class: 'fin' }, st.ending, h('footer', {}, '你写的结局')) : h('div', { class: 'media' }, img(`lib:${(u.list?.find((e) => e.text === st.ending) || u.list?.[0])?.img || 'end-photo'}`), h('span', { class: 'tag' }, st.ending ? st.ending_title : `参考：${u.list?.[0]?.title || ''}`)), u.list ? h('div', { class: 'grid mini' }, u.list.map((e) => card({ name: e.title, img: e.img, sub: e.text, tag: e.ai ? 'AI 建议' : '' }, st.ending === e.text, () => set({ ending: e.text, ending_title: e.title }, true)))) : h('div', { class: 'loading' }, '正在准备结局…'), h('div', { class: 'flex nw own' }, own, mic(own), btn('补充', () => own.value.trim() && set({ ending: st.ending && u.list?.some((e) => e.text === st.ending) ? `${st.ending}${own.value.trim()}` : own.value.trim() }, true), 'p s'))),
    h('div', { class: 'card' }, h('h2', {}, '故事的起伏'), h('div', {}, h('div', {}, F('goal', '主角和他想做的事', '林川，去码头送要离开家乡的妹妹。'), F('obstacle', '最大的阻碍', '暴雨堵车，他只能下车跑。'), F('low', '故事低点', '他看着船开走，以为自己又失约了。')), h('div', {}, F('turn', '在哪里发生转折？', '身后有人喊“哥”，快门响了一声。'), F('moment', '你最想拍好的瞬间', '他先愣住，回头才笑出声来。'), F('ending', '故事停在哪里？', '兄妹在檐下拍完一张合影。'))), !long && h('p', {}, link('保留短版，另存 3 分钟长片方案', async () => { await flush(); const v = await post(`/projects/${G.p.id}/fork`, { title: `${d.title} 长片版`, duration_ms: 180000 }); location.hash = `#/p/${v.id}/ending`; toast('原片没有改动，已打开长片方案。') })))),
  status: st.ending_title ? `已选「${st.ending_title}」　可随时修改` : '保留你说过的事实，只改变最后的见面方式', back: ['上一步', () => go('people')], more: d.shots.length > 0 && ['分镜不动，下一步', () => go(long ? 'scenes' : 'place')], next: [d.shots.length ? '重新排分镜' : long ? '生成分场大纲' : '排出分镜', plan] }
}
const editScenes = (f, re = true) => { const s = clone(D().scenes); f(s); save({ scenes: s }); if (re) render() }
/** 改某场时长：镜头按比例伸缩，后面的整体顺移 */
function resize(id, ms) {
  const d = D(), scenes = clone(d.scenes), shots = clone(d.shots), lines = clone(d.lines); let t = 0
  for (const s of scenes) { const own = shots.filter((x) => x.scene_id === s.id), old = s.end_ms - s.start_ms, len = s.id === id ? ms : old, from = s.start_ms; let p = t; own.forEach((x, i) => { const l = i === own.length - 1 ? t + len - p : Math.max(500, Math.round(((x.end_ms - x.start_ms) * len) / old / 100) * 100); x.start_ms = p; p += l; x.end_ms = p }); for (const l of lines) if (l.scene === undefined && l.start_ms >= from && l.start_ms < from + old) { l.scene = 1; l.start_ms += t - from; l.end_ms += t - from } s.start_ms = t; t += len; s.end_ms = t; if (s.id === id) s.edited = true }
  lines.forEach((l) => delete l.scene); redraw({ scenes, shots, lines })
}
function reorder(i, by) { const d = D(), sc = clone(d.scenes); const [x] = sc.splice(i, 1); sc.splice(i + by, 0, x); const shots = [], lines = clone(d.lines); let t = 0; for (const s of sc) { const own = clone(d.shots.filter((y) => y.scene_id === s.id)), off = t - s.start_ms; d.lines.forEach((l, k) => { if (l.start_ms >= s.start_ms && l.start_ms < s.end_ms) { lines[k].start_ms = l.start_ms + off; lines[k].end_ms = l.end_ms + off } }); own.forEach((y) => { y.start_ms += off; y.end_ms += off }); shots.push(...own); const len = s.end_ms - s.start_ms; s.start_ms = t; t += len; s.end_ms = t } shots.forEach((s, k) => { s.state_in = k ? shots[k - 1].state_out : '' }); redraw({ scenes: sc, shots, lines }); const a = Math.min(i, i + by); toast(`顺序换好了。请检查第 ${[a + 1, a + 2, a + 3].filter((x) => x <= sc.length).join('、')} 场开头接不接得上。`) }
S.scenes = (dv) => {
  const d = D(), sum = d.scenes.reduce((a, s) => a + s.end_ms - s.start_ms, 0)
  // 改过内容、镜头还没跟上的场次
  const old = () => D().scenes.filter((s) => s.edited && s.planned !== `${s.event.trim()}|${s.carry.trim()}`)
  const next = async () => { const l = old(), n = l.map((s) => D().scenes.findIndex((x) => x.id === s.id) + 1), after = [...new Set(n.map((x) => x + 1))].filter((x) => x <= D().scenes.length && !n.includes(x)); if (l.length) { const r = await modal(`第 ${n.join('、')} 场改过，更新镜头吗？`, h('div', {}, kv('重新排镜头', `第 ${n.join('、')} 场`, 'gold'), after.length > 0 && kv('请检查衔接', `第 ${after.join('、')} 场的开头`), kv('保持不变', '其他场次、锁定的和你亲手改过的镜头')), [['取消', null], ['先不更新', 'no'], ['更新镜头', 'yes', 'p']]); if (!r) return; if (r === 'yes') return replan({ ask: false, scenes: l.map((s) => s.id), to: peopled() ? 'changes' : 'place' }) } go(peopled() ? 'changes' : 'place') }
  if (!d.scenes.length) return { title: '还没有分场', body: hollow('先把故事主线填好，再生成分场大纲。'), next: ['去填故事', () => go('ending')] }
  return { title: `${d.scenes.length} 场戏怎样分配时间？`, head: [badge(`合计 ${sec(sum)} 秒 / 片长 ${sec(d.duration_ms)} 秒`)], body: [issues(dv, (x) => x.kind === 'scene'), d.shots.length > 0 && h('div', { class: 'frames tall lit' }, d.shots.map((x, k) => frame1(x, k, false, () => go('shots')))), sum !== d.duration_ms && banner(`分场合计 ${sec(sum)} 秒，和片长差 ${sec(Math.abs(sum - d.duration_ms))} 秒。`, true, link('按比例对齐', async () => { const i = (await derive()).issues.find((x) => x.id === 'timeline'); if (i) redraw(i.options[0].patch) }), link('把片长改成合计', () => redraw({ duration_ms: sum }))), h('div', { class: 'scroll' }, h('table', { class: 'stack' }, h('thead', {}, h('tr', {}, ['时间', '秒数', '场次', '这场发生的事', '下一场要接住什么', ''].map((x) => h('th', {}, x)))), h('tbody', {}, d.scenes.map((s, i) => h('tr', {}, h('td', { class: 'mint' }, `${tc(s.start_ms)}–${tc(s.end_ms)}`), h('td', { 'data-l': '秒数' }, h('input', { type: 'number', min: 1, step: 1, value: (s.end_ms - s.start_ms) / 1000, 'aria-label': `第 ${i + 1} 场秒数`, onchange: secs(1, (ms) => resize(s.id, ms)) })), h('td', { 'data-l': '场次' }, h('input', { type: 'text', value: s.title, 'aria-label': '场次名', style: 'min-width:110px', oninput: (e) => editScenes((l) => Object.assign(l[i], { title: e.target.value, edited: true }), false) })), h('td', { 'data-l': '发生的事' }, h('textarea', { rows: 2, value: s.event, 'aria-label': '发生的事', style: 'min-width:220px', oninput: (e) => editScenes((l) => Object.assign(l[i], { event: e.target.value, edited: true }), false) })), h('td', { 'data-l': '下一场接住' }, h('textarea', { rows: 2, value: s.carry, 'aria-label': '接续', style: 'min-width:170px', oninput: (e) => editScenes((l) => Object.assign(l[i], { carry: e.target.value, edited: true }), false) })), h('td', { style: 'white-space:nowrap' }, only(i > 0, link('上移', () => reorder(i, -1))), ' ', only(i < d.scenes.length - 1, link('下移', () => reorder(i, 1))), ' ', only(d.scenes.length > 1, link('删除', async () => { if (await confirm(`删除“${s.title}”？`, '这一场的镜头和台词会一起删掉，后面的场次往前移。', '删除')) { const keep = d.lines.filter((l) => !(l.start_ms >= s.start_ms && l.start_ms < s.end_ms)); const len = s.end_ms - s.start_ms; const mv = (x) => (x.start_ms >= s.end_ms ? { ...x, start_ms: x.start_ms - len, end_ms: x.end_ms - len } : x); redraw({ scenes: d.scenes.filter((x) => x !== s).map(mv), shots: d.shots.filter((x) => x.scene_id !== s.id).map(mv), lines: keep.map(mv) }) } })))))))), h('p', {}, btn('＋ 在末尾加一场', () => { const id = nid(d.scenes, 'S'), len = 10000; redraw({ scenes: [...d.scenes, { id, edited: true, title: '新的一场', start_ms: sum, end_ms: sum + len, event: '', purpose: '', carry: '', place: clone(d.scenes.at(-1).place), env: [], picks: [], changes: [], knows: [] }], shots: [...d.shots, { id: `${id}-H01`, scene_id: id, title: '新镜头', start_ms: sum, end_ms: sum + len, actors: [], action: '', camera: '', light: '', sound: '', state_in: d.shots.at(-1)?.state_out || '', state_out: '', still: '', still_prev: [], picks: [], acting: [], note: '', prompt: '' }] }) }, 's'))], status: old().length ? `${old().length} 场改过内容，下一步会更新它们的镜头` : '改一场时，后面的场次会顺延', back: ['上一步', () => go('ending')], next: ['下一步，人物变化', next] }
}
S.changes = () => {
  const d = D(); if (!d.scenes.length) return { title: '人物变化', body: hollow('先有分场，再记录谁在什么时候知道了什么。'), next: ['去看分场', () => go('scenes')] }
  if (!d.actors.length) return { title: '人物变化', body: hollow('这部片没有人物，这一步可以跳过。'), back: ['去添加人物', () => go('people')], next: ['下一步，场景', () => go('place')] }
  const who = [['', '观众'], ...d.actors.map((a) => [a.id, a.name || '未命名'])]
  return { title: '谁在什么时候知道了什么？', head: [badge(`第 1 至 ${d.scenes.length} 场`)], body: [h('div', { class: 'grid' }, d.scenes.map((s, i) => h('div', { class: 'card sc', style: 'margin:0' }, s.place.asset && img(s.place.asset, '', '', 640), h('b', {}, `第 ${i + 1} 场　${s.title}`), h('p', {}, s.event), s.knows.map((k, n) => h('div', { class: 'flex nw' }, select(who, k.who, (v) => editScenes((l) => (l[i].knows[n].who = v)), 'sm', '谁'), h('input', { type: 'text', value: k.text, placeholder: '知道或误以为什么', 'aria-label': '知道什么', oninput: (e) => editScenes((l) => (l[i].knows[n].text = e.target.value), false) }), link('删', () => editScenes((l) => l[i].knows.splice(n, 1))))),
    s.changes.map((c, n) => h('div', { style: 'border-left:3px solid #fff;padding-left:12px;margin:10px 0' }, h('div', { class: 'flex' }, select(d.actors.map((a) => [a.id, a.name || '未命名']), c.actor_id, (v) => editScenes((l) => (l[i].changes[n].actor_id = v)), 'sm', '谁变化'), h('span', { class: 'right' }, link('删', () => editScenes((l) => l[i].changes.splice(n, 1))))), [['before', '之前', '还没认出恩人'], ['event', '什么事触发', '听到对方的声音'], ['after', '之后', '收招，改为防守']].map(([k, t, ph]) => field(t, c[k], (v) => editScenes((l) => (l[i].changes[n][k] = v), false), { ph })))), h('div', { class: 'flex' }, link('＋ 知情', () => editScenes((l) => l[i].knows.push({ id: nid(l.flatMap((x) => x.knows), 'K'), who: '', text: '' }))), link('＋ 变化', () => editScenes((l) => l[i].changes.push({ id: nid(l.flatMap((x) => x.changes), 'X'), actor_id: d.actors[0].id, before: '', event: '', after: '' }))))))), banner('变化从所在的场次才开始生效，前面的镜头不会提前改口。若把关键一幕提前，请重新确认观众何时知道真相。')], status: '立场和性格保持不变，这里只记录当场的变化', back: ['上一步', () => go('scenes')], next: ['确认人物变化', () => go('place')] }
}
/** 改这里会牵连哪些镜头 */
export const impact = async (kind, id = '', scene_id = '') => { await flush(); const m = await post('/impact', { project_id: G.p.id, kind, id, scene_id }); return h('div', {}, kv('需要更新', m.update), kv('需要复查', m.review.length ? `第 ${m.review.join('、')} 镜` : '无', 'gold'), kv('可以沿用', m.reuse.length ? `第 ${m.reuse.join('、')} 镜` : '无'), kv('保持不变', m.keep)) }
/** 场景的局部图：门牌、桌面、关键道具。生成时和主场景图一起发给模型 */
function details(s, i) {
  const l = s.place.more || [], put = (more, re = true) => editScenes((x) => (x[i].place.more = more), re), add = async (v, note = '') => v && put([...(find(D().scenes, s.id).place.more || []), { id: nid(l, 'M'), asset: v, note }])
  return h('div', { style: 'margin-top:22px' }, h('h3', {}, '局部图'), h('p', { class: 'dim small', style: 'margin-top:-4px' }, '门牌、桌面、关键道具这类细节，单独给一张会更准。'), l.map((m) => h('div', { class: 'flex nw', style: 'margin-bottom:8px' }, img(m.asset, m.note, 'thumb'), h('input', { type: 'text', value: m.note, placeholder: '这张图是什么', 'aria-label': '局部说明', oninput: (e) => put(find(D().scenes, s.id).place.more.map((x) => (x.id === m.id ? { ...x, note: e.target.value } : x)), false) }), ib('trash', '去掉这张局部图', () => put(l.filter((x) => x.id !== m.id))))), l.length < 4 && btn('＋ 加一张局部图', async () => { let n = ''; if (!(await modal('加一张局部图', field('拍的是什么？', '', (v) => (n = v), { ph: '门口褪色的手写招牌' }), [['取消', false], ['选图片', true, 'p']]))) return; await add(await pickImage('选择局部图', { target: { type: 'scene', scene_id: s.id, part: n }, note: n }), n) }, 's'))
}
const sceneTabs = (d) => { if (!find(d.scenes, G.ui.scene)) G.ui.scene = d.scenes[0]?.id; return d.scenes.length > 1 && h('div', { class: 'chips', style: 'margin-bottom:16px' }, d.scenes.map((s, i) => chip(`第 ${i + 1} 场 ${s.title}`, s.id === G.ui.scene, () => { G.ui.scene = s.id; render() }))) }
S.place = () => {
  const d = D()
  if (!d.scenes.length) { save({ scenes: [{ id: 'S01', title: '主场景', start_ms: 0, end_ms: d.duration_ms, purpose: '', event: '', carry: '', place: { name: '', desc: '', asset: '', note: '' }, env: [], picks: [], changes: [], knows: [] }] }) }
  const said = d.facts.find((x) => x.label === '地点')?.value
  if (said && D().scenes.length === 1 && !D().scenes[0].place.name && !G.ui.placed) { G.ui.placed = true; editScenes((l) => { l[0].place.name = said; if (!l[0].title || l[0].title === '主场景') l[0].title = said; for (const f of d.facts.filter((x) => ['天气', '时间'].includes(x.label))) { const t = G.cat.terms.find((x) => x.group === 'env' && (x.name === f.value || x.aliases.includes(f.value))); if (t && !l[0].env.some((e) => e.id === t.id)) l[0].env.push(pickOf(t)) } }, false) }
  const tabs = sceneTabs(D()), i = D().scenes.findIndex((s) => s.id === G.ui.scene), s = D().scenes[i]
  const set = (p, re) => editScenes((l) => Object.assign(l[i].place, p), re)
  const setImg = async (asset, o = {}) => { const n = D().shots.filter((x) => x.scene_id === s.id && x.still).length; if (n && s.place.asset && !(await confirm('更换场景图？', await impact('scene', s.id), '更换'))) return; save({ shots: D().shots.map((x) => (x.scene_id === s.id ? { ...x, still_ok: false } : x)) }); set({ asset, ...o }, true) }
  const single = ['env.place', 'env.time']
  return { title: `“${s.title}”发生在哪里？`, head: [((l) => gated(l.length ? `画齐 ${l.length} 场的场景图` : '画齐场景图', !l.length && '每一场都有场景图了。', () => drawBatch('画齐场景图', [[`${l.length} 场还没有场景图，各画一张。`, l.map((x) => ({ type: 'scene', scene_id: x.id }))]], '按每场写的地点、天气和光线来画，没写的请先补上。'), 's'))(D().scenes.filter((x) => !x.place.asset)), badge(D().scenes.length > 1 ? `第 ${i + 1} 场　每场一个主景` : '主场景')], body: [tabs, h('div', { class: 'g2' }, h('div', {}, h('div', { class: 'media' }, s.place.asset ? img(s.place.asset, s.place.name) : h('div', { class: 'loading' }, '挑一张、上传，或生成'), s.place.name && h('span', { class: 'tag' }, s.place.name)), h('div', { class: 'flex', style: 'margin:10px 0' }, btn('上传或生成', async () => { const v = await pickImage('选择场景图', { target: { type: 'scene', scene_id: s.id }, lib: C().places }); if (v) { const p = C().places.find((x) => 'lib:' + x.img === v); await setImg(v, p ? { name: p.name, desc: p.words } : {}) } }, 's')), h('div', { class: 'g4 three', style: 'grid-template-columns:repeat(3,1fr)' }, C().places.map((p) => card(p, s.place.name === p.name, () => setImg('lib:' + p.img, { name: p.name, desc: p.words })))), details(s, i)),
    h('div', { class: 'card' }, h('div', { class: 'g2' }, field('地点', s.place.name, (v) => set({ name: v }, false), { ph: '雨夜码头' }), field('场次名', s.title, (v) => editScenes((l) => (l[i].title = v), false))), field('画面描述', s.place.desc, (v) => set({ desc: v }, false), { area: 1, rows: 2, mic: 1 }), field('空间位置（船往哪边开、棚子在哪一侧）', s.place.note, (v) => set({ note: v }, false), { ph: '渡轮向右驶离，雨棚在左侧' }), h('h3', {}, '天气、光线和声音　多选'), lexPanel(['env'], s.env, (v) => { const add = v.find((x) => !s.env.includes(x)); const g = add && single.find((k) => add.id.startsWith(k + '.')); editScenes((l) => (l[i].env = g ? v.filter((x) => x === add || !x.id.startsWith(g + '.')) : v)) }, 'env')))], status: '重新生成场景图时会标出关联镜头，不改已锁定的服装和台词', back: ['上一步', () => go(D().scenes.length > 1 ? (peopled() ? 'changes' : 'scenes') : 'ending')], next: [isAction() ? '选择打斗和运镜' : peopled() ? '细化表演' : '台词与声音', () => go(isAction() ? 'fight' : peopled() ? 'emotion' : 'lines')] }
}
S.emotion = () => {
  const d = D(); if (!d.actors.length) return { title: '细化表演', body: hollow('这部片没有人物，这一步可以跳过。'), back: ['去添加人物', () => go('people')], next: ['台词与声音', () => go('lines')] }
  if (!d.shots.length) return { title: '细化表演', body: hollow('先排出分镜，再给每个人安排表情和动作。'), back: ['跳过', () => go('lines')], next: ['去排分镜', () => go('ending')] }
  if (!find(d.shots, G.ui.shot)) G.ui.shot = d.shots[0].id
  const n = d.shots.findIndex((s) => s.id === G.ui.shot), s = d.shots[n], cast = d.actors.filter((a) => s.actors.includes(a.id)), a = cast.find((x) => x.id === G.ui.actor) || cast[0], ac = s.acting.find((x) => x.actor_id === a?.id) || { actor_id: a?.id, picks: [], note: '', strength: '', cue: '', gaze: '', reply: '' }
  const set = (p, re) => { const shots = clone(D().shots), l = shots[n].acting, k = l.findIndex((x) => x.actor_id === a.id), v = { ...ac, ...p }; k < 0 ? l.push(v) : (l[k] = v); shots[n].still_ok = false; Object.assign(ac, p); save({ shots }); if (re) render() }
  return { title: a ? `${a.name || '这个角色'}在这一镜怎么演？` : '这一镜没有人物', head: [badge(`第 ${n + 1} 镜　${tc(s.start_ms)}–${tc(s.end_ms)}`)], body: [h('div', { class: 'frames' }, d.shots.map((x, i) => frame1(x, i, x.id === s.id, () => { G.ui.shot = x.id; render() }))), h('div', { class: 'g12' }, h('div', {}, h('div', { class: 'media' }, s.still ? img(s.still) : h('div', { class: 'loading' }, '还没有画面')), h('p', {}, s.action), h('h3', {}, '谁在画面里'), chips(d.actors.map((x) => [x.id, x.name || '未命名']), s.actors, (v) => redraw({ shots: d.shots.map((x) => (x.id === s.id ? { ...x, actors: v } : x)) }), true)), a && h('div', { class: 'card' }, cast.length > 1 && [h('h3', {}, '先选角色'), chips(cast.map((x) => [x.id, x.name]), a.id, (v) => { G.ui.actor = v; render() })], h('h3', {}, '情绪和动作　多选'), lexPanel(['emotion', 'face', 'body', 'voice'], ac.picks, (v) => set({ picks: v }, true), 'emotion'), h('h3', {}, '表演幅度'), chips([['', '不指定'], ['克制', '克制'], ['适中', '适中'], ['外放', '外放']], ac.strength, (v) => set({ strength: v }, true)), h('div', { class: 'duo' }, h('div', {}, field('由什么触发', ac.cue, (v) => set({ cue: v }), { ph: '听见身后的快门声', max: 60 })), h('div', {}, field('眼睛看着', ac.gaze, (v) => set({ gaze: v }), { ph: cast.find((x) => x.id !== a.id)?.name || '开远的船', max: 40 }))), cast.length > 1 && field('对方怎么回应', ac.reply, (v) => set({ reply: v }), { ph: '走近半步，把相机递给他', max: 60 }), field('再补一句', ac.note, (v) => set({ note: v }), { area: 1, rows: 2, ph: '别哭出声，眼泪不要落下来', mic: 1 }), (ac.picks.length > 0 || ac.note || ac.gaze || ac.reply) && banner(`预览：${ac.cue ? `在“${ac.cue}”之后，` : ''}${a.name}${ac.picks.length ? `先是${ac.picks.map((p) => p.text).join('，再')}` : ''}${ac.note ? `。${ac.note}` : ''}${ac.gaze ? `。视线落在${ac.gaze}` : ''}${ac.reply ? `。对方${ac.reply}` : ''}`.replace('。。', '。'))))], status: a ? `只更新${a.name}在第 ${n + 1} 镜里的动作` : '', back: ['上一步', () => go('place')], next: n + 1 < d.shots.length ? ['下一镜', () => { G.ui.shot = d.shots[n + 1].id; render() }] : ['台词与声音', () => go('lines')], more: n + 1 < d.shots.length && ['去写台词', () => go('lines')] }
}
S.fight = (dv) => {
  const d = D(); if (!d.scenes.length) return { title: '选择招式、破坏和运镜', body: hollow('先定下场景，再给每一场选招式和运镜。'), back: ['上一步', () => go('place')], next: ['去定场景', () => go('place')] }
  const tabs = sceneTabs(d), i = d.scenes.findIndex((s) => s.id === G.ui.scene), s = d.scenes[i], shots = d.shots.filter((x) => x.scene_id === s.id), at = shots.find((x) => x.id === G.ui.fshot)
  const picks = at ? at.picks : s.picks
  const set = (v) => { if (at) return redraw({ shots: d.shots.map((x) => (x.id === at.id ? { ...x, picks: v } : x)) }); editScenes((l) => (l[i].picks = v)) }
  const names = d.actors.map((a) => a.name || '未命名')
  const after = !isAction() ? 'lines' : names.length ? 'positions' : 'timing'
  return { needs: true, title: '选择招式、破坏和运镜', head: [badge(d.scenes.length > 1 ? `第 ${i + 1} 场　可全部跳过` : '可全部跳过')], body: [tabs, issues(dv, (x) => ['conflict', 'needs', 'pick'].includes(x.kind)), h('div', { class: 'g12' }, h('div', {}, shots.length > 0 && h('div', { class: 'frames' }, shots.map((x) => frame1(x, d.shots.indexOf(x), x.id === at?.id, () => { G.ui.fshot = x.id === at?.id ? '' : x.id; render() }))), h('div', { class: 'media' }, img(at?.still || shots.find((x) => x.still)?.still || s.place.asset || 'lib:act-cloud', ''), h('span', { class: 'tag' }, at ? at.title : s.title)), picks.length > 0 && h('p', { class: 'said' }, `${picks.map((p) => p.text).join('。')}。`)), h('div', { class: 'card' }, shots.length > 0 && h('div', { class: 'flex', style: 'margin-bottom:12px' }, h('span', { class: 'dim' }, '写到'), select([['', '整场（按先后落到各镜）'], ...shots.map((x) => [x.id, `第 ${d.shots.indexOf(x) + 1} 镜　${x.title}`])], at?.id || '', (v) => { G.ui.fshot = v; render() }, 'sm', '写到哪一镜')), at && names.length > 1 && h('div', { class: 'flex', style: 'margin-bottom:12px' }, h('span', { class: 'dim' }, '出镜的人'), chips(d.actors.map((x) => [x.id, x.name]), at.actors, (v) => redraw({ shots: d.shots.map((x) => (x.id === at.id ? { ...x, actors: v } : x)) }), true)), lexPanel(['fight', 'cam', 'impact', 'fx'], picks, set, 'fight')))], status: '选了就写进镜头稿，不会改动你写好的分镜', back: ['上一步', () => go('place')], next: d.shots.length ? ['下一步', () => go(after)] : ['排出分镜', () => replan({ to: after })] }
}
/** 检查项：标题、原因、可选处理。确认前不改原稿 */
export function issues(dv, f = () => true) {
  const l = (dv?.issues || []).filter(f); if (!l.length) return null
  return h('div', { class: 'issues' }, l.map((x) => banner(h('span', {}, h('b', {}, x.title), h('span', {}, `　${x.detail}`)), x.level !== 'info', x.options.length ? link('处理', () => resolve(x)) : x.step && link('去看看', () => go({ outline: 'shots', looks: 'people', type: 'type', medium: 'medium', style: 'style', place: 'place', fight: 'fight', lines: 'lines', timing: 'timing', paste: 'paste', story: 'ending' }[x.step] || 'shots')))))
}
export async function resolve(x) {
  let k = 0; const box = h('div', {}); const draw = () => box.replaceChildren(banner(x.detail, true), ...x.options.map((o, i) => opt(o.label, o.hint, i === k, () => { k = i; draw() })), h('div', { class: 'kv' }, h('span', {}, '变更预览'), h('span', { class: 'gold' }, x.options[k].preview))); draw()
  if (await modal(x.title, box, [['暂不修改', false], ['确认替换', true, 'p']])) { redraw(x.options[k].patch); await flush(); if (x.kind === 'over') await replan({ ask: false }); toast('已按选择修改。') }
}

// ---------- 台词 ----------
const L = () => D().lines
const setLine = (id, p, re) => { save({ lines: L().map((l) => (l.id === id ? { ...l, ...p } : l)) }); if (re) render() }
export const play = (id) => hear(src(id))
S.lines = (dv, ex) => {
  const d = D(), voices = ex.voices, zh = d.language.default === 'zh', langs = [...C().dialects.map((x) => [x.id, x.name]), ...C().langs.filter((x) => x.id !== 'zh').map((x) => [x.id, x.name])]
  const est = (id) => dv.lines.find((x) => x.id === id)
  const actorsList = [...d.actors.map((a) => [a.id, a.name || '未命名']), ['narrator', '旁白']]
  const listen = async (l) => {
    if (l.audio) { await play(l.audio); return setLine(l.id, { heard: true }) }
    const lg = est(l.id)?.est.lang || 'zh-CN', bcp = [...C().dialects, ...C().langs].find((x) => x.id === lg)?.bcp || 'zh-CN'; if (!window.speechSynthesis) return toast('这个浏览器不能试读。', true)
    const v = speechSynthesis.getVoices().find((x) => x.lang.toLowerCase() === bcp.toLowerCase()); if (!v && lg !== 'zh-CN' && lg.startsWith('zh-')) toast('这台设备没有对应方言的声音，不会改用普通话冒充。请录一句，或接入配音音色。', true)
    else { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(l.text); u.lang = bcp; if (v) u.voice = v; u.rate = { slow: 0.8, fast: 1.2 }[l.speed] || 1; speechSynthesis.speak(u); toast('这是浏览器试读，只用来听停顿，不会用在成片里。') }
  }
  // 单句 > 角色 > 旁白；中转站已经没有的音色当作没选
  const has = (v) => (voices.voices.some((x) => x.id === v) ? v : ''), voiceOf = (l) => has(l.voice) || has(l.actor_id === 'narrator' ? D().language.voice : find(D().actors, l.actor_id)?.voice), vname = (v, none) => find(voices.voices, v)?.name || none
  const setVoice = (who, v) => who === 'narrator' ? save({ language: { ...D().language, voice: v } }) : setActor(who, { voice: v })
  const voiceBtn = (label, cur, none, f) => btn(vname(has(cur), none), async () => { const v = await pickVoice(voices.voices, has(cur), none); if (v !== null) { f(v); render() } }, 's')
  const stale = (l) => l.audio && !l.original_voice && est(l.id)?.key !== l.audio_for
  const todo = L().filter((l) => l.text.trim() && !(l.actor_id === 'narrator' && d.language.narrator === 'off') && (!l.audio || stale(l)))
  /** 一次把没配的都配好：先给每个说话的人定音色，再一句句做；中途失败的留着，说明是哪几句 */
  const dubAll = async () => {
    await flush(); const who = [...new Set(todo.filter((l) => !has(l.voice)).map((l) => l.actor_id))], box = h('div'), nm = (id) => find(d.actors, id)?.name || (id === 'narrator' ? '旁白' : '未命名'), now = (id) => has(id === 'narrator' ? D().language.voice : find(D().actors, id)?.voice)
    const draw = () => box.replaceChildren(h('p', {}, `${todo.length} 句，共 ${todo.reduce((n, l) => n + [...l.text].length, 0)} 个字。录好的原声不会动。`), ...who.map((id) => h('div', { class: 'kv' }, h('span', {}, nm(id)), btn(vname(now(id), '选音色'), async () => { const v = await pickVoice(voices.voices, now(id)); if (v) { setVoice(id, v); draw() } }, 's'))), h('p', { class: 'dim small' }, '不扣本站点数，中转站按字数扣积分。')); draw()
    if (!(await modal('配好剩下的台词', box, [['取消', false], ['开始配音', () => { const no = who.filter((id) => !now(id)); if (no.length) { toast(`先给${no.map(nm).join('、')}选音色。`, true); return false } return true }, 'p']]))) return
    await flush(); const id = G.p.id, bad = []; let ok = 0
    await waiting('正在配音…', async (say) => { for (const [i, l] of todo.entries()) { if (G.p?.id !== id) return; say(`正在配音 ${i + 1}/${todo.length}　${l.text.slice(0, 12)}`); try { await flush(); const v = await post(`/lines/${l.id}/speak`, { project_id: id, voice_id: voiceOf(l) }); if (G.p?.id === id) take(v); ok++ } catch (e) { bad.push(`“${l.text.slice(0, 10)}”${e.message}`); if (e.net || bad.length > 2) break } } })
    if (G.p?.id === id) render(); toast(bad.length ? `配好 ${ok} 句，没有成功的：${bad.join('；')}` : `${ok} 句都配好了，请试听。`, bad.length > 0)
  }
  const dub = async (l) => { await flush(); const a = find(d.actors, l.actor_id); if (!voices.ready) return modal('还没有配音模型', h('div', {}, h('p', {}, '可以先录自己的声音，或上传音频。'), h('p', { class: 'dim' }, G.me.admin ? ['在 ', h('a', { href: '#/settings' }, '设置'), ' 里接入中转站并选用配音模型后，这里就能用。'] : '需要管理员接入配音模型。'))); let v = voiceOf(l); if (!v) { v = await pickVoice(voices.voices); if (!v) return; setVoice(l.actor_id, v); await flush() } take(await waiting('正在配音，通常要几秒到一分钟…', post(`/lines/${l.id}/speak`, { project_id: G.p.id, voice_id: v }))); render(); toast('配音好了，请试听确认。'); await tune(l.id, find(L(), l.id)?.audio_ms || 0) }
  const setAudio = (l, v, orig) => { setLine(l.id, { audio: v.id, audio_ms: v.meta.ms, audio_for: est(l.id)?.key || '', original_voice: orig, heard: false }, true); tune(l.id, v.meta.ms) }
  /** 方言没有统一语速：用录到的这一句校准，之后同一种方言都按它估算 */
  const tune = async (id, ms) => { const dv2 = await derive(), e = dv2.lines.find((x) => x.id === id)?.est, dia = ['zh-shandong', 'zh-dongbei', 'zh-sichuan', 'yue']; if (!e || !dia.includes(e.lang) || e.units < 3 || ms < 800) return; const r = e.units / (Math.max(300, ms - 500) / 1000) / ({ slow: 0.8, fast: 1.2 }[find(L(), id)?.speed] || 1); if (r < 1 || r > 10) return; const g = D().language; save({ language: { ...g, rates: { ...g.rates, [e.lang]: Math.round(r * 100) / 100 } } }); toast(`已按这一句校准语速：每秒约 ${r.toFixed(1)} 个字。`); render() }
  const record = async (l) => {
    if (!navigator.mediaDevices?.getUserMedia) return toast('这个浏览器不能录音，可以上传音频。', true)
    if (!(await confirm('录下你的原声', '这段录音会作为这句台词的配音放进成片，保存在本片素材里，可以随时删除。只想转成文字的话，请用输入框旁的“说话输入”。', '同意并录音'))) return
    let st; try { st = await navigator.mediaDevices.getUserMedia({ audio: true }) } catch { return toast('没有麦克风权限。可以上传音频，或继续打字。', true) }
    const r = new MediaRecorder(st), parts = []; r.ondataavailable = (e) => parts.push(e.data); const done = new Promise((ok) => (r.onstop = ok)); r.start()
    const ok = await modal('正在录音…', h('p', { style: 'font-size:22px' }, l.text), [['放弃', false], ['录好了', true, 'p']]); r.stop(); await done; st.getTracks().forEach((t) => t.stop()); if (!ok) return
    // 从按下“录好了”到停止之间可能还没有数据
    if (!parts.some((x) => x.size)) return toast('没有录到声音，请再试一次。', true)
    const ext = r.mimeType.includes('mp4') ? 'm4a' : r.mimeType.includes('ogg') ? 'ogg' : 'webm'; setAudio(l, await upload('audio', new Blob(parts, { type: r.mimeType }), `录音 ${l.id}.${ext}`), true)
  }
  const row = (l) => {
    const e = est(l.id)?.est, a = find(d.actors, l.actor_id), over = h('div', {}), info = (e, short = []) => over.replaceChildren(e.units ? h('div', { class: e.over_ms ? 'gold' : 'dim' }, `${e.units} ${e.unit}，${e.measured ? '试听实测' : '估算'} ${(e.ms / 1000).toFixed(1)} 秒 / 窗口 ${sec(e.window_ms)} 秒${e.over_ms ? `，超出 ${(e.over_ms / 1000).toFixed(1)} 秒` : `，建议不超过 ${e.fits_units} ${e.unit}`}`, !e.calibrated && '　方言先按普通话估，录一句后会更准') : h('span', { class: 'dim' }, '还没有台词'), e.over_ms ? link('处理超时', async () => { const x = (await derive()).issues.find((i) => i.id === `line-${l.id}`); if (x?.options.length) await resolve(x); else toast('可以缩短文字、延长窗口，或移到下一镜。') }) : '')
    if (e) info(e)
    let t; const live = () => { clearTimeout(t); t = setTimeout(async () => { try { const v = await post('/lines/estimate', { project_id: G.p.id, line: find(L(), l.id) }); info(v.est, v.short) } catch { /* 保存后再算 */ } }, 350) }
    const num = (k, t2) => h('label', { class: 'flex nw' }, h('span', { class: 'dim small' }, t2), h('input', { type: 'number', step: 0.1, min: 0, value: l[k] / 1000, 'aria-label': t2, onchange: secs(0, (ms) => setLine(l.id, { [k]: ms }, true)) }))
    const old = stale(l)
    const words = h('textarea', { rows: 2, value: l.text, 'aria-label': '台词', placeholder: '这一句说什么', style: 'margin:10px 0', oninput: (x) => { setLine(l.id, { text: x.target.value }); live() } })
    const at = d.shots.find((x) => x.start_ms <= l.start_ms && x.end_ms > l.start_ms)
    return h('div', { class: 'card say-row' }, h('div', { class: 'at' }, at?.still ? img(at.still, at.title, '', 320) : h('div', { class: 'ph' }), h('span', {}, tc(l.start_ms))), h('div', { class: 'flex when' }, select(actorsList, l.actor_id, (v) => setLine(l.id, { actor_id: v }, true), 'sm', '说话人'), num('start_ms', '从'), num('end_ms', '到'), h('span', { class: 'dim' }, '秒'), h('span', { class: 'right' }, ib('trash', '删除这句', async () => (await confirm('删除这句台词？', l.text || '（空）', '删除')) && redraw({ lines: L().filter((x) => x.id !== l.id) })))), words, over,
      h('div', { class: 'flex', style: 'margin-top:8px' }, select([['', `跟随${a?.lang ? '角色' : '全片'}`], ...langs], l.lang, (v) => setLine(l.id, { lang: v }, true), 'sm', '语言'), h('span', { class: 'badge' }, est(l.id)?.lang_name || ''), select(C().tones, l.tone || '自然', (v) => setLine(l.id, { tone: v }, true), 'sm', '语气'), select([['slow', '慢速'], ['natural', '自然'], ['fast', '稍快']], l.speed || 'natural', (v) => setLine(l.id, { speed: v }, true), 'sm', '语速'), check('锁定原句', l.locked, (v) => setLine(l.id, { locked: v }, true)), l.actor_id !== 'narrator' && check('画外音', l.off, (v) => setLine(l.id, { off: v }, true)), voices.ready && voiceBtn('音色', l.voice, `音色跟随${l.actor_id === 'narrator' ? '旁白' : '角色'}`, (v) => setLine(l.id, { voice: v }))),
      h('div', { class: 'flex tools' }, mic(words), link('▶ 试听', () => listen(l)), link('配音', () => dub(l)), link('录原声', () => record(l)), link('上传音频', async () => { const v = await upload('audio', await pickFile(ACCEPT.audio)); if (v) setAudio(l, v, true) }), l.audio && link('去掉录音', () => setLine(l.id, { audio: '', audio_ms: 0, audio_for: '', original_voice: false }, true))), old && banner('文字、语言或音色改过了，这段配音对不上，请重新配音。', true))
  }
  const add = () => { const s = find(d.shots, G.ui.shot) || d.shots[0], at = Math.max(s?.start_ms || 0, ...L().map((l) => l.end_ms)), st = at + 3000 <= d.duration_ms ? at : Math.max(0, d.duration_ms - 3000); redraw({ lines: [...L(), { id: nid(L(), 'D'), actor_id: d.actors[0]?.id || 'narrator', text: '', start_ms: st, end_ms: Math.min(st + 3000, d.duration_ms), lang: '', tone: '自然', speed: 'natural', locked: false, audio: '', audio_ms: 0, audio_for: '' }] }) }
  return { needs: true, extra: async () => ({ voices: await get('/voices').catch(() => ({ voices: [] })) }), title: '谁在什么时候说什么？', head: [gated(todo.length ? `配好剩下 ${todo.length} 句` : '一次配好台词', !voices.ready ? '配音还没有接通，请让管理员在设置里接入中转站并选好配音模型。' : !L().length ? '先写台词，再配音。' : !todo.length && '每一句都配好了。', dubAll, 's'), badge(L().length ? `${L().length} 句台词` : '无对白'), link('没有对白，跳过', () => go('brief'))], body: h('div', { class: 'g21' }, h('div', {}, issues(dv, (x) => x.kind === 'line'), [...L()].sort((a, b) => a.start_ms - b.start_ms).map(row), !L().length && hollow('这部片还没有台词。没有对白也能继续。'), h('p', {}, btn('＋ 添加一句', add), '　', link('导入多句', async () => { let t = ''; if (await modal('导入台词', h('div', {}, h('p', { class: 'dim' }, '每行一句，写成“角色名：台词”。没有角色名的当作旁白。'), field('', '', (v) => (t = v), { area: 1, rows: 8 })), [['取消', false], ['导入', true, 'p']])) { const n = [...L()]; const rows = t.split('\n').map((x) => x.trim()).filter(Boolean), step = d.duration_ms / Math.max(1, rows.length); rows.forEach((x, i) => { const m = x.match(/^([^：:]{1,12})[：:](.+)$/), a = m && d.actors.find((y) => y.name === m[1].trim()); n.push({ id: nid(n, 'D'), actor_id: a?.id || 'narrator', text: (a || m?.[1] === '旁白' ? m[2] : x).trim(), start_ms: Math.round(i * step), end_ms: Math.round(Math.min((i + 1) * step, i * step + 4000)), lang: '', tone: '自然', speed: 'natural', locked: true, audio: '', audio_ms: 0, audio_for: '' }) }); redraw({ lines: n }) } }))),
    h('div', { class: 'card' }, h('h3', {}, '全片默认语言'), chips(C().langs.map((x) => [x.id, x.name]), d.language.default, (v) => redraw({ language: { ...d.language, default: v } })), zh && h('div', { style: 'margin-top:9px' }, chips(C().dialects.map((x) => [x.id, x.name]), d.language.dialect, (v) => redraw({ language: { ...d.language, dialect: v } }))), h('h3', {}, '给角色单独指定'), d.actors.map((a) => h('div', { class: 'kv' }, h('span', {}, a.name || '未命名'), h('span', { class: 'flex' }, select([['', '跟随全片'], ...langs], a.lang, (v) => setActor(a.id, { lang: v }, true), 'sm', `${a.name}的语言`), voices.ready && voiceBtn(a.name, a.voice, '选音色', (v) => setActor(a.id, { voice: v }))))), !d.actors.length && h('p', { class: 'dim' }, '还没有角色。'), h('h3', {}, '旁白'), chips([['off', '不加旁白'], ['on', '加旁白']], d.language.narrator, (v) => redraw({ language: { ...d.language, narrator: v } })), d.language.narrator !== 'off' && voices.ready && h('div', { class: 'kv' }, h('span', {}, '旁白音色'), voiceBtn('旁白', d.language.voice, '选音色', (v) => setVoice('narrator', v))), h('p', { class: 'dim small' }, '每句台词也能单独选语言，选“跟随角色”就会恢复。改全片默认时，单独设过的角色不变。'))), status: '原句不会被自动删改', back: ['上一步', () => go(isAction() ? 'fight' : peopled() ? 'emotion' : 'place')], next: ['整理创作要求', () => go('brief')] }
}

// ---------- 创作要求 ----------
S.brief = (dv) => {
  const d = D(), b = d.brief, block = dv.issues.filter((i) => i.level === 'block')
  const sum = [['画风', [catName('types', d.video_type), catName('mediums', d.medium), catName('styles', d.style_id)].filter(Boolean).join('，'), 'style'], ['时长', `${sec(d.duration_ms)} 秒，${d.aspect}，${d.one_take ? '一镜到底' : '可切镜'}`, 'length'], ['人物', d.actors.map((a) => a.name || '未命名').join('、') || '无', 'people'], ['环境', d.scenes.map((s) => s.place.name).filter(Boolean).filter((x, i, l) => l.indexOf(x) === i).join('、') || '未选', 'place'], ['故事', d.story.ending || Object.values(d.form[d.video_type] || {})[0] || '未填', 'ending'], ['声音', L().filter((l) => l.text).length ? `${L().filter((l) => l.text).length} 句台词` : '无对白，保留环境声', 'lines']]
  const sug = d.facts.filter((f) => f.status === 'suggested')
  const next = async (out) => { await flush(); if (block.length) return toast('还有必须先处理的问题。', true); if (!D().shots.length && !(await replan({ ask: false, to: 'brief' }))) return; save({ output: out }); await flush(); take(await post(`/projects/${G.p.id}/versions`, { note: '确认创作要求', confirm_brief: true })); go(out === 'text' ? 'prompts' : out === 'video' ? 'models' : 'shots') }
  return { needs: true, title: '这是你要拍的影片吗？', head: [badge(`第 ${G.p.version} 版`), b.confirmed_version > 0 && badge(dv.brief_stale ? `第 ${b.confirmed_version} 版确认后有改动` : `第 ${b.confirmed_version} 版已确认`)], body: [issues(dv, (x) => x.kind !== 'line' || x.level === 'block'), h('div', { class: 'g2' }, h('div', { class: 'card' }, h('h2', {}, '摘要'), sum.map(([k, v, s]) => h('div', { class: 'kv' }, h('span', {}, k), h('span', { class: 'flex nw', style: 'justify-content:flex-end' }, h('span', {}, v), link('修改', () => go(s))))), sug.map((f) => h('div', { class: 'kv' }, h('span', {}, `建议　${f.label}`), h('span', {}, f.value, link('采用', () => redraw({ facts: d.facts.map((x) => (x === f ? { ...x, status: 'confirmed' } : x)) }))))), h('h3', {}, '接下来先拿到什么？'), chips([['text', '只要镜头提示词'], ['stills', '先看关键帧'], ['video', '继续制作视频']], d.output || 'stills', (v) => redraw({ output: v })), h('p', { class: 'dim small' }, `${{ text: '确认后直接给出每个镜头的提示词，可以复制到别的工具里用。', video: '确认后去选模型、看报价，再生成视频；关键帧可以以后再补。' }[d.output] || '确认后先画出每个镜头的关键帧，看过再决定做不做视频。'}这一步不会提交视频，也不会扣费。`)), h('div', { class: 'card' }, h('div', { class: 'flex' }, h('h2', {}, '完整创作要求'), h('span', { class: 'right' }, b.edited ? link('恢复自动整理', () => redraw({ brief: { ...b, edited: false, text: '' } })) : link('编辑全文', () => redraw({ brief: { ...b, edited: true, text: dv.brief_auto } })), '　', link('复制', () => copy(dv.brief)))), b.edited ? h('textarea', { rows: 22, value: b.text, 'aria-label': '创作要求', oninput: (e) => save({ brief: { ...D().brief, text: e.target.value } }) }) : h('div', { class: 'pre' }, dv.brief.split('\n').map((x) => /^【.+】$/.test(x) ? h('h4', {}, x.slice(1, -1)) : x + '\n'))))], status: block.length ? `${block.length} 处需要先处理` : '确认后会存成一个版本', back: ['继续修改', () => go('story')], next: ['确认要求', () => next(D().output || 'stills'), block.length > 0] }
}
export async function copy(t) { try { await navigator.clipboard.writeText(t) } catch { const a = h('textarea', { value: t }); (document.querySelector('dialog[open]') || document.body).append(a); a.select(); document.execCommand('copy'); a.remove() } toast('已复制。') }
