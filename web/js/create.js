// 创作：类型、呈现、画风、时长、故事、角色、场景、表演、台词、创作要求
import { G, h, api, get, post, save, flush, take, derive, render, toast, modal, confirm, btn, link, badge, banner, hollow, kv, chip, chips, card, opt, select, check, field, mic, img, src, tc, sec, secs, nid, clone, find, catName, pickImage, pickFile, upload, drawImage, ACCEPT, act, uuid, frame1, icon, ib, waiting, gated, only, jot, ownPic, showMark } from './core.js'
import * as studio from './studio.js'
import { drawBatch, pickVoice, pickSound, voiceList, hear, sure } from './kit.js'
import { LINES, moved, settle, refresh, putIn, ASK, lull, pin, stay, carry, speaking, dirty, without, nap, amend, along, relink, levelOf, levelCap } from './core.js'
const D = () => G.p.doc
const C = () => G.cat.catalog
const go = (s) => { location.hash = `#/p/${G.p.id}/${s}` }
const type = () => find(C().types, D().video_type) || { fields: [], checks: [], beats: [] }
/** 性格立场、人物变化、表演、动作运镜这些精修的步骤，大师级才有 */
const full = () => levelOf(D()) === 'master'
export const isAction = () => D().video_type === 'action'
// 有的词要再补一句才拍得准：运镜从哪到哪，夸张效果持续到什么时候
const SPAN = (p) => (/^cam\.(speed|follow|depth|orbit)\./.test(p.id) ? '从哪里到哪里' : p.id.startsWith('fx.exaggerate.') ? '持续到什么时候' : '')
const pickOf = (t) => ({ id: t.id, v: t.v, name: t.name, text: t.text })
const redraw = (patch) => { save(patch); render() }
const checked = (k) => (D().checks[D().video_type] || []).includes(k)
/** 片种要填的内容；有的只在勾了对应要求时才问 */
const asks = () => type().fields.filter((x) => !x.when || checked(x.when))
/** 接没接文本模型 */
export const llm = async () => (G.llm ||= (await get('/llm').catch(() => ({}))).on)
/** 排分镜的唯一入口：先问清楚保留什么，写的时候挂着提示。scenes 只重排这几场 */
export async function replan({ ask = true, scenes, to } = {}) {
  if (G.ui.planning) { toast('正在排分镜，排好了会自己换上。'); return false }
  await flush(); const d = D(), p = G.p, ui = G.ui, from = location.hash; let keep = true
  if (ask && d.shots.length) {
    const own = d.shots.filter((s) => s.edited || s.locked).length, tab = d.scenes.some((s) => s.edited)
    if (!(await modal('重新排分镜？', h('div', {}, h('p', {}, '会按现在的故事重写镜头。现在这一版会自动存进“保存与恢复版本”，随时能换回来。'), kv('一直保留', '锁定的镜头、造型、场景图和台词'), (own > 0 || tab) && check(['保留我亲手改过的', [own > 0 && `${own} 个镜头`, tab && '分场表'].filter(Boolean).join('和')].join(''), true, (v) => (keep = v))), [['取消', false], ['重新排', true, 'p']]))) return false
  }
  const on = await llm(); let v; ui.planning = true
  try { v = await waiting(on ? '正在请文本模型按故事写分镜，一般要半分钟到一分钟…' : '正在排分镜…', post('/plans', { project_id: p.id, ai: on, fresh: !keep, scenes })) } finally { ui.planning = false }
  if (moved(p, '的分镜排好了', '。') || !(await settle(v))) return false
  if (v.note) toast(v.note, true)
  if (location.hash !== from) { refresh(); toast('分镜排好了。', false, ['去看看', () => go('shots')]); return false }
  if (to) { const n = D(); if (!v.note) toast(`分镜排好了：${n.scenes.length} 场、${n.shots.length} 个镜头。`, false, ['先看分镜', () => go('shots')]); go(to) } else refresh(); return true
}
/** 请文本模型写一份，放回原处（read 读现在的，place 给出要存的几栏）。写的时候人可能接着在改，也可能去了别的影片：改过的先问再换，人走了就替他放进原来那部。换上了返回 true */
async function write(what, name, tip, read, place) {
  if (G.ui.writing) return void toast('正在写，写好了会自己放进去。')
  const p = G.p, ui = G.ui, had = read(p.doc), here = () => G.p?.id === p.id; let why = '等的这会儿又改过了'; ui.writing = true
  try {
    const { text } = await waiting(tip, post(`/projects/${p.id}/write`, { what }))
    if (here() && read(D()) !== had) await lull()
    if (here()) {
      const r = read(D()) === had || (await confirm(`${name}写好了，换上吗？`, '等的这会儿，框里的又改过了。换上以后，现在的这份会被替换。', '换上新写的', '留着我的', true))
      if (r && here()) { save(place(D(), text), 500, true); return true }
      if (r === false) return void toast(`新写的${name}没有换上。`, false, ['复制新写的', () => copy(text)])
    } else if (await putIn(p.id, (d) => read(d) === had && place(d, text)).catch((e) => ((why = e.message.replace(/。$/, '')), false))) return void toast(`《${p.doc.title}》的${name}写好了，已经放进去了。`, false, ['去看看', () => { location.hash = `#/p/${p.id}` }])
    spare(p, name, text, place, why)
  } finally { ui.writing = false }
}
/** 写好了却没有换上的那一份：已经花过积分，挂着等人来定，去哪一页都在 */
async function spare(p, name, text, place, why) {
  for (;;) {
    const r = await pin(`《${p.doc.title}》新写的${name}还没有换上：${why}。`, [['换上', 'put'], ['复制', 'copy'], ['不要了', null]])
    if (r === 'copy') return copy(text)
    if (!r) return
    if (G.p?.id === p.id) { save(place(D(), text)); render(); return toast(`${name}换上了。`) }
    try { await putIn(p.id, (d) => place(d, text)); return toast(`《${p.doc.title}》的${name}换上了。`, false, ['去看看', () => { location.hash = `#/p/${p.id}` }]) } catch (e) { why = e.message.replace(/。$/, '') }
  }
}

// ---------- 四步 ----------
const S = {}
export default S
/** 没有人物的片子跳过人物变化和细化表演，不然会在这两步来回绕 */
const peopled = () => !type().nopeople && D().actors.length > 0
S.type = () => {
  const d = D(), main = C().types.filter((t) => t.main), more = C().types.filter((t) => !t.main)
  // 短剧要定人物立场、接着上一集拍，动作短片要排招式和运镜：这些步骤在大师级里
  const up = (t) => levelOf(d) === 'plus' && ['drama', 'action'].includes(t.id)
  const set = async (id) => {
    if (id === d.video_type) return
    if (up({ id })) { if (!(await confirm(`${catName('types', id)}要用大师级`, '短剧要定人物立场、接着上一集拍，动作短片要排招式和运镜，这些步骤在大师级里。升上去以后已经填的都留着，不能直接降回来。', '升到大师级'))) return; return redraw({ level: 'master', video_type: id }) }
    const from = d.video_type, p = { video_type: id }
    // 换片种保留故事和素材；产品展示取消购买引导，也不强求人物
    if (from === 'commerce' && id === 'product') { const a = d.form.commerce || {}; p.form = { ...d.form, product: { product: a.product || '', must: a.demo || '', ...(d.form.product || {}) } }; toast('已保留商品资料，取消了购买引导。') }
    redraw(p)
  }
  return { title: '你想拍哪种视频？', head: [badge('第 1 步　单选')], body: [
    up({ id: d.video_type }) && banner(h('span', {}, `${catName('types', d.video_type)}要用大师级才能拍。`, link('升到大师级', () => redraw({ level: 'master' })), '，或者在下面换一种类型。'), true),
    h('div', { class: 'grid', role: 'radiogroup' }, main.map((t) => card(up(t) ? { ...t, tag: '大师级' } : t, d.video_type === t.id, () => set(t.id)))),
    h('div', { class: 'flex', style: 'margin-top:16px' }, h('span', { class: 'dim' }, '其他类型'), chips(more.map((t) => [t.id, up(t) ? `${t.name}（大师级）` : t.name]), d.video_type, set)),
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
/** 三种画幅怎么叫 */
export const SHAPE = { '16:9': '横屏', '9:16': '竖屏', '1:1': '方形' }
/** 用这部片自己的画面，看看换成另一种画幅以后裁掉多少；还没有画面就不放 */
export const cropped = (d, a) => { const u = ownPic(d); return u && h('div', { class: 'media', style: `aspect-ratio:${a.replace(':', '/')};max-height:44vh;margin:0 auto 14px` }, h('img', { src: u, alt: '裁切以后的样子', style: 'width:100%;height:100%;object-fit:cover;max-height:none' })) }
S.length = () => {
  const d = D(), cap = levelCap(levelOf(d)), lens = [...C().durations.filter((x) => x.ms <= cap), ...(cap === 120000 && !C().durations.some((x) => x.ms === cap) ? [{ ms: cap, name: '2 分钟' }] : [])], custom = G.ui.customLen || !lens.some((x) => x.ms === d.duration_ms)
  const setLen = async (ms) => {
    if (ms === d.duration_ms || !(ms >= 1000)) return
    const pid = G.p.id; if (d.shots.length && !(await confirm(`片长改成 ${sec(ms)} 秒？`, `现在的 ${d.shots.length} 个镜头合计 ${sec(d.duration_ms)} 秒，改完要重新对齐时间。想两种长度都留着，先点“另存一份”：电脑上在左下角，手机上在右上角的菜单里。`, '修改片长'))) return render()
    if (G.p?.id !== pid) return // 等回答的时候人已经换到别的片子
    redraw({ duration_ms: ms })
  }
  const setAspect = async (a) => {
    if (a === d.aspect) return
    const n = d.timeline.filter((c) => c.asset).length, pid = G.p.id
    if ((d.shots.length || n) && !(await confirm(`改成${SHAPE[a]}？`, h('div', {}, cropped(d, a), await impact('aspect'), n > 0 && h('p', {}, `做好的 ${n} 段视频不用重做：铺满新画幅，多出来的边裁掉。想完整放进来、两边留黑，到“粗剪”里一段段改。`), h('p', { class: 'dim small' }, '各镜头的站位和字幕位置要重新核对。原来的图和视频都不会被改动。')), '确认改画幅'))) return
    if (G.p?.id !== pid) return
    const now = D(); redraw({ aspect: a, shots: now.shots.map((s) => ({ ...s, still_ok: false })), ...(n > 0 && { timeline: now.timeline.map((c) => ({ ...c, fill: true })) }) })
  }
  const pic = d.shots.find((s) => s.still)?.still || d.scenes[0]?.place.asset || 'lib:still-1'
  return { title: '影片打算做多长？', head: [badge('全片设置')], body: h('div', { class: 'g21' }, h('div', { class: 'gate' }, h('div', { class: 'media r' + d.aspect.replace(':', '') }, img(pic, ''), h('span', { class: 'tag' }, `${SHAPE[d.aspect]}　${d.aspect}　${sec(d.duration_ms)} 秒`))),
    h('div', { class: 'card' }, h('div', { class: 'flex' }, h('h3', { style: 'margin:0' }, '已选方案'), h('span', { class: 'right' }, link('修改', () => go('type')))), h('div', { class: 'card' }, [catName('types', d.video_type), catName('mediums', d.medium), catName('styles', d.style_id)].map((x) => x || '未选').join('　/　')),
    d.duration_ms > cap && banner(h('span', {}, `精品级最长 2 分钟，现在是 ${sec(d.duration_ms)} 秒。`, link('改成 2 分钟', () => setLen(cap)), '，或者', link('升到大师级', () => redraw({ level: 'master' })), '。'), true), h('h3', {}, '目标时长'), h('div', { class: 'chips' }, lens.map((x) => chip(x.name, !custom && d.duration_ms === x.ms, () => { G.ui.customLen = false; return setLen(x.ms) })), chip('自定义', custom, () => { G.ui.customLen = true; render() })),
    custom && h('div', { class: 'flex', style: 'margin-top:10px' }, ...(() => { const m = h('input', { type: 'number', min: 0, max: 60, value: Math.floor(d.duration_ms / 60000), 'aria-label': '分' }), s = h('input', { type: 'number', min: 0, max: 59.9, step: 0.5, value: (d.duration_ms % 60000) / 1000, 'aria-label': '秒' }), all = h('span', { class: 'dim' }, `合计 ${sec(d.duration_ms)} 秒`), ms = () => Math.round((+m.value * 60 + +s.value) * 1000)
      // 两格都填完、离开了才算数：先把“分”改成 0、还没轮到改“秒”，不催
      // 按回车弹出确认框时，输入框跟着失去焦点，又会来一次：正在问的时候不再问第二遍
      let asking = false; const done = act(async () => { if (asking) return; const v = ms(); if (!(v >= 1000 && v <= cap)) { toast(cap < 3600000 ? '精品级最长 2 分钟。更长的片子请先升到大师级：点片名旁边的“精品级”。' : '时长需要在 1 秒到 60 分钟之间。', true); return render() } asking = true; try { return await setLen(v) } finally { asking = false } })
      for (const x of [m, s]) { x.addEventListener('input', () => (all.textContent = `合计 ${sec(ms())} 秒`)); x.addEventListener('focusout', (e) => { if (![m, s].includes(e.relatedTarget)) done() }); x.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); done() } }) }
      return [m, '分', s, '秒', all] })()),
    h('h3', {}, '输出画幅'), chips(C().aspects.map((a) => [a.id, a.name]), d.aspect, setAspect),
    full() && h('p', { class: 'dim' }, '已经有剧本或长提示词？', link('整段粘贴', () => go('paste'))),
      h('h3', {}, '镜头衔接'), chips([[false, '允许切镜'], [true, '一镜到底']], d.one_take, (v) => redraw({ one_take: v })), h('p', { class: 'dim small' }, d.one_take ? '不会自动加切点，也不会改成多段生成。' : '模型支持时可以整段生成。生成前检查时长和画幅。'))),
  status: [catName('types', d.video_type), catName('mediums', d.medium), `${sec(d.duration_ms)} 秒`, SHAPE[d.aspect]].filter(Boolean).join('　'), back: ['上一步', () => go('style')], next: Object.keys(d.form[d.video_type] || {}).length ? afterStory() : ['说说故事', () => go('story')] }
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
  const id = G.p.id, v = await post(`/projects/${id}/follow`, w); if (G.p?.id !== id) return; take(v); render(); toast('上一集的内容带过来了，可以接着写这一集。')
}
/** 片种交付物：话术、清单、提纲……自动整理一份，可以改、可以请文本模型写。
 *  bare：开在对话框里（对话框已经有标题）。写好或恢复以后这张卡自己重画：开在对话框里时，页面重画够不着它 */
function sheetCard(dv, bare) {
  const t = type(), say = ['commerce', 'visit', 'bio', 'docu', 'product'].includes(t.id), card = h('div', { class: 'card' }); let sheet = dv.sheet
  const put = async (v) => { redraw({ sheets: { ...D().sheets, [t.id]: v } }); sheet = v || (await derive()).sheet; draw() }, has = (d) => d.sheets?.[t.id] || ''
  const draw = () => {
    const d = D(), back = link('恢复自动整理', () => put('')); back.hidden = !d.sheets?.[t.id]
    const box = h('textarea', { rows: 18, value: sheet, 'aria-label': t.deliver, oninput: (e) => { save({ sheets: { ...D().sheets, [t.id]: e.target.value } }); sheet = e.target.value; back.hidden = !e.target.value } })
    card.replaceChildren(...h('div', {}, h('div', { class: 'flex' }, !bare && h('h2', { style: 'margin:0' }, t.deliver), h('span', { class: 'right' }, back)), h('div', { style: 'margin:12px 0' }, box), h('div', { class: 'flex' }, btn('请文本模型写', async () => { if (!(await llm())) return modal('还没有文本模型', h('p', {}, G.me.admin ? ['在 ', h('a', { href: '#/settings' }, '设置'), ' 里选好文本模型后，这里就能一键写出。现在可以直接在上面改。'] : '请联系管理员选用文本模型。现在可以直接在上面改。')); if (has(D()) && !(await confirm('重新写一份？', '你改过的这一份会被替换。', '重新写'))) return; await flush(); if (await write('sheet', t.deliver, '正在写，一般不到一分钟…', has, (d, x) => ({ sheets: { ...d.sheets, [t.id]: x } }))) { sheet = has(D()); draw(); toast('写好了。'); refresh() } }, 's'), btn('复制', () => copy(box.value), 's'), btn('下载', () => { const a = h('a', { href: URL.createObjectURL(new Blob([box.value], { type: 'text/plain' })), download: `${d.title}-${t.deliver}.txt` }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000) }, 's'), say && link('挑几句当旁白', () => toLines(box.value)))).childNodes)
  }
  draw(); return card
}
/** 从交付物里挑句子放进台词，交给旁白念 */
async function toLines(t) {
  let v = t.split('\n').map((x) => x.replace(/^\s*(□|[-·]|\d+[.、])\s*/, '').trim()).filter((x) => x && !/^【.*】$/.test(x) && !/待补|待核对/.test(x)).join('\n')
  if (!(await modal('哪几句要念出来？', h('div', {}, h('p', { class: 'dim' }, '每行一句，删掉不要的。会排在没有人说话的时间里，交给旁白念。'), field('', v, (x) => (v = x), { area: 1, rows: 9 })), [['取消', false], ['放进台词', true, 'p']]))) return
  const rows = v.split('\n').map((x) => x.trim()).filter(Boolean); if (!rows.length) return; const d = D(), n = [...d.lines], at = free(d, rows.map(long))
  rows.forEach((x, i) => n.push({ id: nid(n, 'D'), actor_id: 'narrator', text: x, start_ms: at[i][0], end_ms: at[i][1], lang: '', tone: '自然', speed: 'natural', locked: true, audio: '', audio_ms: 0, audio_for: '' })); redraw({ lines: n, language: { ...d.language, narrator: 'on' } }); toast(`${rows.length} 句已放进台词。`, false, ['去看看', () => go('lines')])
}
/** 不靠“故事起伏”的片种：按自己的段落来写，旁边是交付物 */
function outline(dv) {
  const d = D(), t = type(), f = d.form[t.id] || {}, talk = t.id === 'talk', seen = new Set()
  const beats = t.beats.filter(([, k]) => { const x = t.fields.find((y) => y.k === k); return (!x?.when || checked(x.when)) && !seen.has(k) && seen.add(k) }), all = beats.reduce((n, b) => n + b[2], 0)
  const set = (k, v) => { const form = clone(D().form); (form[t.id] ||= {})[k] = v; save({ form }) }, extra = asks().filter((x) => !beats.some((b) => b[1] === x.k))
  const F = (x, l, hint, rows = 2) => h('div', {}, field(hint ? [l, h('span', { class: 'ms' }, hint)] : l, f[x.k], (v) => set(x.k, v), { area: 1, rows, ph: x.ph, mic: 1 }))
  const n = [...(f.script || '')].filter((c) => /[\p{L}\p{N}]/u.test(c)).length
  const now = (d = D()) => d.form[t.id] || {}, said = (d) => now(d).script || ''
  const draft = async () => { if (!(await llm())) return toast('还没有选用文本模型，可以自己写或粘贴稿子。', true); if (!now().topic && !now().script) return toast('先写一句这一条讲什么。', true); if (now().script && !(await confirm('重写口播稿？', '现在的稿子会被替换。', '重写'))) return; await flush(); if (await write('script', '口播稿', '正在写口播稿…', said, (d, x) => ({ form: { ...d.form, [t.id]: { ...d.form[t.id], script: x } } }))) { document.querySelector('main .outline') ? render() : refresh(); toast('稿子写好了。') } }
  return { title: `这支${t.name}按什么顺序拍？`, head: [badge(`${sec(d.duration_ms)} 秒`), gated(d.prev ? '换一部上一集' : '接着上一集拍', t.id !== 'drama' && '只有“短剧”能接着上一集拍，先在“类型”里选短剧。', follow, 's')], body: h('div', { class: 'g2' }, h('div', { class: 'card outline' }, talk ? [extra.map((x) => F(x, x.l)), h('div', {}, field('口播原稿（一字不改地念）', f.script, (v) => { set('script', v) }, { area: 1, rows: 10, ph: t.fields.find((x) => x.k === 'script').ph, mic: 1 })), h('div', { class: 'flex', style: 'margin-top:10px' }, btn('请文本模型写稿', draft, 's'), n > 0 && h('span', { class: n / 4 > d.duration_ms / 1000 ? 'gold small' : 'dim small' }, `${n} 个字，念完大约 ${Math.round(n / 4 + (f.script.match(/[。！？!?]/g) || []).length * 0.7)} 秒，片长 ${sec(d.duration_ms)} 秒。`)), t.radio && [h('h3', {}, '机位'), chips(t.radio.options, f[t.radio.k] || t.radio.options[0], (v) => { set(t.radio.k, v); render() })]] : [beats.map(([name, k, w]) => { const x = t.fields.find((y) => y.k === k); return x && F(x, name === x.l ? name : `${name}　${x.l}`, `约 ${Math.max(1, Math.round((d.duration_ms / 1000) * w / all))} 秒`) }), extra.map((x) => F(x, x.l + (x.opt ? '（可不填）' : '')))]), sheetCard(dv)),
    status: talk ? '稿子会一句句变成台词、字幕和配音' : '没填的段落不会替你编', back: ['上一步', () => go(t.nopeople ? 'story' : 'people')], next: [d.shots.length ? '重新排分镜' : '排出分镜', () => replan({ to: d.duration_ms > 60000 ? 'scenes' : 'place' })], more: d.shots.length > 0 && ['分镜不动，下一步', () => go('place')] }
}

// ---------- 故事：对话 + 表单 ----------
/** 产品图：单独放着，不占场景图的位置。拍到产品的镜头都带上它 */
const goods = (t, d) => ['commerce', 'product'].includes(t.id) && [h('h3', {}, '产品图'), h('p', { class: 'dim small', style: 'margin-top:-4px' }, '拍到产品的镜头都会带上它，外形、颜色和标志照着它来。'), h('div', { class: 'flex' }, d.goods && img(d.goods, '产品图', 'thumb'), btn(d.goods ? '换一张' : '上传产品图', async () => { const v = await upload('image', await pickFile(ACCEPT.image)); if (v) redraw({ goods: v.id }) }, 's'), d.goods && link('去掉', () => redraw({ goods: '' })))]
/** 故事里写到、角色里还没有的人 */
const absent = (d) => (d.facts.find((x) => x.label === '人物' && x.status !== 'rejected')?.value || '').split(/[、和,，]/).map((x) => x.trim()).filter((x) => x && x !== '我' && !d.actors.some((a) => [a.name, ...(a.alias || [])].some((n) => n && (n.includes(x) || x.includes(n)))))
S.story = () => {
  const d = D(), t = type(), f = d.form[t.id] || {}
  // 用表单填过、对话里还没开口的片子，再打开时接着用表单（不然对话区像什么都没说过）
  const mode = (G.ui.storyForm ?? (Object.keys(f).length > 0 && !d.chat.some((m) => m.role === 'user'))) ? 'form' : 'chat'
  if (!t.id) return { title: '先选影片类型', body: hollow('选好类型后，助手才知道该问什么。'), next: ['去选类型', () => go('type')] }
  // 刷新得太快、没等到回应的那句，其实已经送到了：不再放回框里，免得又发一遍
  const left = () => { const x = jot('chat'); if (!x && d.ask && !d.chat.some((m) => m.role === 'user')) return d.ask /* 从入门级升上来的：写过的提示词先放进输入框，回车就是故事的第一句 */; if (!x || !d.chat.slice(-3).some((m) => m.role === 'user' && m.text?.trim() === x.trim())) return x; jot('chat', ''); return '' }
  const ui = G.ui, p = G.p, asked = () => [...D().chat].reverse().find((m) => m.role === 'ai'), box = ui.box = h('textarea', { rows: 2, 'aria-label': '回答', placeholder: '想到什么就说什么，回车发送', value: ui.draft ??= left(), oninput: (e) => keep(e.target.value) }), keep = (t) => { ui.draft = t; jot('chat', t, p.id) }
  // 开场的问题只自己取一次。没取到就停在那里（mute 是原因），点了再试：不然一失败就重画，一重画又去取
  const here = () => G.ui === ui && G.p?.id === p.id // 等的这会儿人可能已经回了首页，那就不画了
  const hello = () => { ui.opening = true; ui.mute = ''; flush().then(() => post('/chat', { project_id: p.id, open: true })).then(settle).then(() => { if (here() && !D().chat.length) ui.mute = '没有收到回应。' }).catch((e) => { ui.mute = e.net ? '没有连上网站。' : e.message }).finally(() => { ui.opening = false; if (here()) { ui.talk(); refresh() } }) }
  if (!d.chat.length && mode === 'chat' && !ui.opening && !ui.mute) hello()
  // 先把用户的话显示出来，再等回应；等的时候不重复发送。等的这会儿接着打的字都留着；没送到的，把那句话放回框里
  const say = async (text, skip, typed) => {
    if (ui.saying) return; ui.saying = { text }; ui.talk()
    try { await flush(); const last = asked(), v = await post('/chat', { project_id: p.id, text, key: last && !['done', 'paste'].includes(last.key) ? last.key : '', skip: !!skip }); await settle(v) } catch (e) { if (typed) { keep([text, ui.draft].filter(Boolean).join('\n')); ui.box.value = ui.draft } throw e } finally { ui.saying = null; if (here()) { ui.talk(); refresh() } }
  }
  const send = () => { const x = box.value.trim(); if (!x || ui.saying) return; box.value = ''; keep(''); return say(x, false, true) }
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); act(send)() } })
  const set = (k, v) => { const form = clone(D().form); (form[t.id] ||= {})[k] = v; const p = { form }; if (t.id === 'film' && ['goal', 'obstacle', 'moment', 'ending'].includes(k)) p.story = { ...D().story, [k]: v }; save(p); noted() }
  // 右边“已记下的内容”：表单里每填一格就跟着重画（只画这张卡，正在打字的输入框不动）
  const facts = h('div', { class: 'card' }), noted = () => { const d = D(), f = d.form[t.id] || {}, maybe = d.facts.filter((x) => x.status === 'suggested'); facts.replaceChildren(...h('div', {}, h('h2', {}, '已记下的内容'), d.facts.filter((x) => x.status === 'confirmed').map((x) => h('div', { class: 'kv' }, h('span', { title: x.quote ? `原话：${x.quote}` : '' }, x.label), h('span', {}, x.value, '　', link('改', async () => { let v = x.value; if (await modal(`修改${x.label}`, h('div', {}, x.quote && h('p', { class: 'dim' }, `原话：${x.quote}`), field('', v, (y) => (v = y))), [['取消', false], ['删除', () => { redraw({ facts: D().facts.filter((y) => y.id !== x.id) }) }, 'bad'], ['保存', true, 'p']]) === true && find(D().facts, x.id)) { redraw({ facts: v.trim() ? D().facts.map((y) => (y.id === x.id ? { ...y, value: v.trim() } : y)) : D().facts.filter((y) => y.id !== x.id) }); const l = x.label === '人物' && D().actors.length ? absent(D()) : []; if (l.length) toast(`角色里还没有“${l.join('”“')}”。`, false, ['去添加', () => go('people')]) } })))), !d.facts.length && !asks().some((x) => f[x.k]) && h('p', { class: 'dim' }, '人物、地点和天气会从你的话里整理到这里。'),
    asks().filter((x) => f[x.k]).map((x) => h('div', { class: 'kv' }, h('span', {}, x.l), h('span', {}, f[x.k], '　', link('改', async () => { let v = f[x.k]; if (await modal(`修改${x.l}`, field('', v, (y) => (v = y), { area: 1, rows: 4 }), [['取消', false], ['保存', true, 'p']], false, false, () => v !== f[x.k])) { set(x.k, v.trim()); render() } })))),
    maybe.length > 0 && [h('h3', {}, '助手的建议'), h('p', { class: 'dim small', style: 'margin-top:-4px' }, '你没说过的内容，采用后才会写进影片。'), maybe.map((x) => h('div', { class: 'kv' }, h('span', {}, x.label), h('span', {}, x.value, h('span', { class: 'acts' }, link('采用', () => adoptFact(x)), link('不要', () => redraw({ facts: D().facts.map((y) => (y.id === x.id ? { ...y, status: 'rejected' } : y)) }))))))],
    goods(t, d), t.id === 'drama' && h('div', { style: 'margin-top:14px' }, btn(d.prev ? '换一部上一集' : '接着上一集拍', follow, 's')), t.note && h('p', { class: 'dim small' }, t.note)).childNodes) }
  const log = h('div', { class: 'chatlog' }), more = h('div'), pass = link('先跳过', () => say('', true))
  // 对话这一块自己会重画：回答到了马上看得见，输入框不动，光标和正在打的字都在
  ui.talk = () => {
    const l = D().chat, last = asked(), wait = ui.saying || ui.opening, on = last && !wait && !['done', 'paste'].includes(last.key)
    // 还没开口的时候，上面那一大片不空着：放几句现成的想法，点一下填进输入框
    const ideas = !wait && !l.some((m) => m.role === 'user') && h('div', { class: 'ideas' }, h('p', { class: 'dim' }, '不知道怎么开口，可以先点一句：'), LINES.slice(0, 3).map((x) => h('button', { type: 'button', class: 'idea', onclick: () => { keep(x); box.value = x; box.focus() } }, x)))
    log.replaceChildren(...[ideas, ...l.map((m) => h('div', { class: 'msg ' + m.role }, m.text)), ui.saying?.text && h('div', { class: 'msg user' }, ui.saying.text), !l.length && !wait && ui.mute && h('p', { class: 'dim small' }, `助手的第一个问题没有取到：${ui.mute}可以直接说你想拍什么，也可以`, link('再试一次', () => { hello(); ui.talk() }), '。'), wait && h('div', { class: 'msg', role: 'status', 'aria-label': '正在回应' }, h('i', { class: 'pulse' }))].filter(Boolean)); log.scrollTop = 1e9
    more.replaceChildren(...[on && last.options?.length > 0 && !last.picked && h('div', { class: 'chips', style: 'margin:12px 0' }, last.options.map((o) => btn(o, () => say(o), 's'))), !wait && full() && last?.key === 'paste' && btn('去核对长文', () => { ui.paste = D().chat.filter((m) => m.role === 'user').at(-1)?.text; go('paste') }, 's')].filter(Boolean)); pass.hidden = !on; noted()
  }
  ui.talk()
  const chat = h('div', { class: 'card' }, log, more, h('div', { style: 'margin-top:12px' }, box), h('div', { class: 'flex', style: 'margin-top:8px' }, mic(box), full() && link('粘贴长文', () => go('paste')), pass, h('span', { class: 'right' }, btn('发送', send, 'p s'))))
  const form = h('div', { class: 'card' }, asks().map((x) => field(x.q + (x.opt ? '（可跳过）' : ''), f[x.k], (v) => set(x.k, v), { area: 1, rows: 2, ph: x.ph, mic: 1 })), t.checks.length > 0 && [h('h3', {}, '要做到（可多选）'), chips(t.checks, d.checks[t.id], (v) => { redraw({ checks: { ...d.checks, [t.id]: v } }); if (t.id === 'drama' && !d.prev && v.length > (d.checks.drama || []).length && ['复用角色', '沿用场景'].includes(v.at(-1))) return follow() }, true)], t.radio && [h('h3', {}, '方式'), chips(t.radio.options, f[t.radio.k], (v) => { set(t.radio.k, v); render() })])
  return { title: t.ask, head: [badge(`${t.name}　${sec(d.duration_ms)} 秒`), link(mode === 'chat' ? '改用表单填写' : '改用对话', () => { G.ui.storyForm = mode === 'chat'; render() })], body: h('div', { class: 'g21' }, mode === 'chat' ? chat : form, facts), status: `下一步会得到：${t.deliver}`, back: ['上一步', () => go('length')], next: !d.medium ? ['下一步，选呈现方式', () => go('medium')] : !d.style_id ? ['下一步，选画风', () => go('style')] : afterStory() }
}
S.paste = () => {
  const d = D(), raw = d.raw.at(-1), open = d.parse.filter((x) => x.status === 'suggested'), cur = G.ui.item
  const box = h('textarea', { rows: 9, 'aria-label': '原文', placeholder: '把写给 GPT 的话、剧本或长提示词整段贴在这里', value: G.ui.paste ??= jot('paste') || raw?.text || '', oninput: (e) => { G.ui.paste = e.target.value; jot('paste', e.target.value === raw?.text ? '' : e.target.value) } })
  const parse = async () => { await flush(); if (!box.value.trim()) return toast('先把原文贴进来。', true); if (d.parse.length && box.value.trim() === raw?.text) return toast('这段已经整理过了。'); const id = G.p.id, v = await post('/briefs/parse', { project_id: id, text: box.value }); jot('paste', '', id); if (G.p?.id !== id) return; take(v); G.ui.paste = null; G.ui.edit = !v.doc.parse.length; render(); if (!v.doc.parse.length) toast('这段话里没有认出能拍的内容。写上谁、在哪里、发生了什么，再整理一次；也可以回到对话里一句句说。', true) }
  const decide = async (items) => { await flush(); const id = G.p.id, v = await api('PATCH', `/briefs/${id}`, { items }); if (G.p?.id !== id) return; take(v); render() }
  const marked = () => { const it = find(d.parse, cur); if (!raw || !it || it.raw_id !== raw.id) return raw?.text || ''; const c = [...raw.text]; return [c.slice(0, it.start).join(''), h('mark', {}, c.slice(it.start, it.end).join('')), c.slice(it.end).join('')] }
  const groups = [...new Set(d.parse.map((x) => x.group))].sort((a, b) => (b === '疑点') - (a === '疑点'))
  const item = (x) => h('div', { class: 'card', style: 'padding:12px 14px;margin:0 0 10px' }, h('div', { class: 'flex' }, h('b', {}, x.label), h('span', { class: 'badge right' }, { confirmed: '已确认', rejected: '不采用', suggested: x.question ? '等你决定' : '待确认' }[x.status])), h('p', { style: 'white-space:pre-wrap' }, x.value), h('button', { class: 'link small', type: 'button', onclick: () => { G.ui.item = x.id; render() } }, `原句：${x.quote}`),
    x.question ? h('div', {}, h('p', { class: 'gold' }, x.question), x.suggest && h('p', { class: 'dim small' }, x.suggest), chips(x.options, x.status !== 'confirmed' ? '' : x.key === 'line' ? x.actor || '旁白' : x.value, (v) => decide([{ item_id: x.id, status: 'confirmed', value: v }])), x.key === 'line' && h('div', { class: 'flex', style: 'margin-top:6px' }, link('是别人说的', () => other(x)), x.status !== 'rejected' && link('不要这句', () => decide([{ item_id: x.id, status: 'rejected' }])))) : h('div', { class: 'flex' }, x.status !== 'confirmed' && link('接受', () => decide([{ item_id: x.id, status: 'confirmed' }])), x.status !== 'rejected' && link('不采用', () => decide([{ item_id: x.id, status: 'rejected' }])), link('改写', async () => { let v = x.value; if (await modal('改写这一项', h('div', {}, h('p', { class: 'dim' }, `原句：${x.quote}`), field('', v, (y) => (v = y), { area: 1 })), [['取消', false], ['保存', true, 'p']])) await decide([{ item_id: x.id, status: 'confirmed', value: v }]) })))
  // 名单里没有的人：写上名字，就建成新的角色
  const other = async (x) => { let v = ''; if (await modal('这句是谁说的？', h('div', {}, h('p', { class: 'dim' }, `“${x.value}”`), field('名字或称呼', '', (y) => (v = y.trim()), { ph: '比如：老板娘', max: 20, focus: 1 })), [['取消', false], ['就是他', () => { if (v) return true; toast('先写上名字。', true); return false }, 'p']])) await decide([{ item_id: x.id, status: 'confirmed', value: v }]) }
  const finish = async () => { const plain = open.filter((x) => !x.question).map((x) => ({ item_id: x.id, status: 'confirmed' })); if (plain.length) await decide(plain); const left = D().parse.filter((x) => x.status === 'suggested' && x.question).length; if (left) return toast(`还有 ${left} 个疑问，请先选一个答案。`, true); await replan({ to: isAction() ? 'positions' : 'shots' }) }
  return { title: '先核对，再写进分镜', head: [d.parse.length > 0 && badge(`识别 ${d.parse.length} 项　${open.length} 项待确认`), d.parse.length > 0 && link(G.ui.edit ? '看核对结果' : '换一段原文', () => { G.ui.edit = !G.ui.edit; render() })], body: d.parse.length && !G.ui.edit ? h('div', { class: 'g2' }, h('div', { class: 'card' }, h('h2', {}, '原文'), h('div', { class: 'pre' }, marked()), d.events.length > 0 && [h('h3', {}, '动作顺序'), h('ol', { style: 'padding-left:22px' }, d.events.map((e) => h('li', {}, e.text, e.at_ms >= 0 && h('b', { class: 'gold' }, `　从第 ${sec(e.at_ms)} 秒起`), e.duration_ms > 0 && h('b', { class: 'mint' }, `　持续 ${sec(e.duration_ms)} 秒`), e.result && h('span', { class: 'dim', style: 'display:inline-block;margin-left:1em' }, e.result))))]), h('div', {}, groups.map((g) => [h('h3', {}, g), d.parse.filter((x) => x.group === g).map(item)]))) : h('div', {}, box, h('div', { class: 'flex', style: 'margin-top:12px' }, mic(box), h('span', { class: 'dim small' }, '引号里的台词只当台词，不当作操作要求。'), h('span', { class: 'right' }, btn('整理这段话', async () => { G.ui.edit = false; await parse() }, 'p')))),
  status: d.parse.length ? '点原句可以在左侧看到它的位置' : '两种顺序都能读：先说格式，或先讲剧情', back: ['返回对话', () => go('story')], next: d.parse.length ? ['确认并排出分镜', finish] : null }
}

// ---------- 角色 ----------
const newActor = (d, x = {}) => ({ id: nid(d.actors, 'C'), name: '', relation: '', features: '', looks: [], wear: [], traits: [], weapon_follows: true, origin: 'user', ...x })
const face = (a) => { const l = find(a.looks, a.wear.at(-1)?.look_id) || a.looks[0]; return l?.asset || a.photo }
// held：这一页手里拿着的那个角色。填了一格不重画页面的时候，它也跟着改，按钮和确认框读到的才是刚填的（不然“删除未命名？”）
let held = null
function who(d) { if (!find(d.actors, G.ui.actor)) G.ui.actor = d.actors[0]?.id; const a = find(d.actors, G.ui.actor); return (held = a && { ...a }) } // 拿一份自己的：片子里的原件不能就地改，那是用来比对“谁改过什么”的
const setActor = (id, p, re) => { amend('actors', id, p); if (held?.id === id) Object.assign(held, p); if (re) render() }
const actorTabs = (d) => h('div', { class: 'chips', style: 'margin-bottom:16px' }, d.actors.map((a) => chip(a.name || '未命名', a.id === G.ui.actor, () => { G.ui.actor = a.id; render() })), btn('＋ 添加人物', () => { const a = newActor(d); G.ui.actor = a.id; redraw({ actors: [...d.actors, a] }) }, 's'))
/** 多人合照先框出主体；原图留在本片素材里 */
async function frame(file) {
  if (!file) return null
  // 选的不是图片、或者文件坏了：先说清楚，不把一张裂图摆出来让人框
  if (!(await new Promise((ok) => { const u = URL.createObjectURL(file), t = new Image(); t.onload = () => { URL.revokeObjectURL(u); ok(t.naturalWidth > 0) }; t.onerror = () => { URL.revokeObjectURL(u); ok(false) }; t.src = u }))) { toast('这个文件不是能打开的图片，请换一张 JPG、PNG 或 WebP。', true); return null }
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
  const v = await upload('image', await frame(await pickFile(ACCEPT.image)), undefined, '&face=1'); if (v && find(D().actors, a.id)) setActor(a.id, { photo: v.id, consent: true, origin: 'upload' }, true)
}
/** 故事里提到、还没有加进来的人：点一下就加 */
const missing = (d) => { const l = absent(d); return l.length > 0 && h('div', { class: 'flex', style: 'margin-bottom:22px' }, h('span', { class: 'dim' }, d.actors.length ? '故事里还提到' : '故事里提到'), l.map((n) => btn(`＋ ${n}`, () => { const a = newActor(D(), { name: n }); G.ui.actor = a.id; redraw({ actors: [...D().actors, a] }) }, 's')), l.length > 1 && link('全部添加', () => { const x = [...D().actors]; l.forEach((n) => x.push(newActor({ ...D(), actors: x }, { name: n }))); redraw({ actors: x }) })) }
/** 穿哪套：没有专门选过的，就是第一套正式的造型，全片都穿它 */
const wearing = (a) => (a.wear.length ? a.wear : a.looks.filter((l) => !l.trial).slice(0, 1).map((l) => ({ look_id: l.id, scope: 'all', scene_id: '' })))
/** 造型叫什么：取第一小句，长了就截，带上省略号 */
const lookName = (t) => { const s = t.trim().split(/[，,、。；;\n]/)[0].trim() || t.trim(); return [...s].length > 10 ? `${[...s].slice(0, 9).join('')}…` : s }
S.people = () => {
  const d = D(), a = who(d)
  if (!a) return { title: '谁会出现在影片里？', body: [h('p', { class: 'dim', style: 'margin:-14px 0 26px' }, type().nopeople ? '产品片可以只拍产品，不需要人物。' : '填好姓名和造型就够了，其他可以以后补。'), missing(d), h('div', { class: 'grid cast' }, h('button', { type: 'button', class: 'pick blank', onclick: () => redraw({ actors: [newActor(d)] }) }, icon('plus', 28), h('b', {}, '新建人物'), h('span', {}, '上传照片，或用文字描述')), [['林川', 'actor-linchuan', '短发，二十多岁'], ['阿禾', 'actor-ahe', '黑色长发，二十岁上下']].map(([n, i, f]) => card({ name: n, sub: f, img: i, tag: '角色库' }, false, () => redraw({ actors: [newActor(d, { name: n, features: f, origin: 'library', looks: [{ id: 'L01', name: '默认造型', desc: '', asset: 'lib:' + i }], wear: [{ look_id: 'L01', scope: 'all', scene_id: '' }] })] }))))], back: ['上一步', () => go('story')], next: ['没有人物，继续', () => go(type().nopeople || (isAction() && D().duration_ms <= 60000) ? 'place' : 'ending')] }
  const props = d.props.filter((p) => p.owner === a.id)
  const wear = async (l) => {
    await flush(); const s = { scope: 'all', scene: d.scenes[0]?.id || '' }
    const pre = await api('PUT', `/actors/${a.id}`, { project_id: G.p.id, look_id: l.id }); const im = pre.impact
    if (d.shots.length) { const box = h('div', {}); const draw = () => box.replaceChildren(kv('需要更新', im.update), kv('需要复查', im.review.length ? `第 ${im.review.join('、')} 镜` : '无', 'gold'), kv('可以沿用', im.reuse.length ? `第 ${im.reuse.join('、')} 镜` : '无'), kv('保留不变', im.keep), h('h3', {}, '从哪里开始换？'), chips([['all', '全片'], ...(d.scenes.length > 1 ? [['only', '仅某一场'], ['from', '从某一场起']] : [])], s.scope, (v) => { s.scope = v; draw() }), s.scope !== 'all' ? h('div', { style: 'margin-top:10px' }, select(d.scenes.map((x, i) => [x.id, `第 ${i + 1} 场　${x.title}`]), s.scene, (v) => (s.scene = v))) : '', banner('重新生成前会另外报价。确认这次修改不会扣点。', true)); draw(); if (!(await modal(`给${a.name}换成“${l.name}”？`, box, [['取消修改', false], ['确认换装', true, 'p']]))) return }
    const id = G.p.id, v = await api('PUT', `/actors/${a.id}`, { project_id: id, look_id: l.id, scope: s.scope, scene_id: s.scene }); if (G.p?.id !== id) return; take(v); render()
  }
  // 画一张要等一会儿，这中间可能又加了别的造型，或者去了别的影片：加的时候以那一刻的为准
  const addLook = async (o) => { const p = G.p.id, asset = o.asset || (a.photo || a.looks.length ? await drawImage({ type: 'look', actor_id: a.id, trial: o.trial }, o.trial ? '' : o.words || '') : null), now = G.p?.id === p && find(D().actors, a.id); if (!now) return; const id = nid(now.looks, 'L'), wear = wearing(now); setActor(a.id, { looks: [...now.looks, { id, name: o.name, desc: o.words || '', asset: asset || '', trial: o.trial || '' }], wear: wear.length || o.trial ? wear : [{ look_id: id, scope: 'all', scene_id: '' }] }, true); if (!asset) toast(`加上了“${o.name}”，还没有图。点开这一套选“换图”可以画一张；先上传一张照片，画出来更像本人。`); else if (wear.length && !o.trial) toast(`加上了“${o.name}”。要换上它，点开这一套再选“正式采用”。`) }
  return { title: `给${a.name || '这个角色'}定造型`, head: [badge(`共 ${d.actors.length} 人`), link('删除这个角色', async () => { const n = d.lines.filter((l) => l.actor_id === a.id).length, m = d.shots.filter((s) => s.actors.includes(a.id)).length; if (await confirm(`删除${a.name || '未命名'}？`, [n && `${n} 句台词会一起删掉。`, m ? `出镜的 ${m} 个镜头会保留，只去掉这个人物。` : '没有镜头用到这个人物。'].filter(Boolean).join(''), '删除')) { const { actors, props, lines, shots, scenes } = without(D(), a.id); redraw({ actors, props, lines, shots, scenes }) } })], body: [missing(d), actorTabs(d), h('div', { class: 'g12', 'data-id': a.id }, h('div', {}, h('div', { class: 'media face' }, face(a) ? img(face(a), a.name) : h('div', { class: 'loading' }, '上传照片，或选一套造型来生成'), h('span', { class: 'tag' }, `${a.name || '未命名'}　${a.relation || ''}`)), h('div', { class: 'flex', style: 'margin-top:10px' }, btn(a.photo ? '换参考照片' : '上传照片', () => photo(a), 's'), btn('从角色库选', () => fromCast(a), 's'), G.me.admin && gated('存到角色库', !a.name.trim() && '先给这个角色起个名字。', () => toCast(a), 's')), a.photo && [h('p', { class: 'dim small' }, '原始照片保留在本片素材里。'), !a.consent && check('我已确认可以使用这张照片', false, (v) => setActor(a.id, { consent: v }, true))]),
    h('div', { class: 'card' }, h('div', { class: 'g2' }, ((fld) => { fld.querySelector('input').addEventListener('change', (e) => { const v = e.target.value.trim(); if (v && D().actors.some((x) => x.id !== a.id && (x.name || '').trim() === v)) toast(`已经有一个叫“${v}”的角色了。同名的两个人在排镜头和配音时容易分不清，建议改一个。`, true) }); return fld })(field('姓名', a.name, (v) => { setActor(a.id, { name: v }); const n = v.trim() || '未命名', $1 = (q) => document.querySelector(q); $1('main .chips .on.chip')?.replaceChildren(n); $1('main h1')?.replaceChildren(`给${v.trim() || '这个角色'}定造型`); $1('main .face .tag')?.replaceChildren([n, a.relation].filter(Boolean).join('　')) }, { max: 20 })), field('和其他人的关系', a.relation, (v) => setActor(a.id, { relation: v }), { ph: '哥哥' })), field('外形特征', a.features, (v) => setActor(a.id, { features: v }), { ph: '短发，二十多岁', mic: 1 }),
      h('h3', {}, '服装和造型'), h('div', { class: 'grid' }, a.looks.map((l) => { const worn = wearing(a), on = worn.some((w) => w.look_id === l.id); return card({ name: l.name, img: l.asset, tag: l.trial ? '试画' : on ? worn.filter((w) => w.look_id === l.id).map((w) => ({ all: '全片', only: '仅', from: '起自' })[w.scope] + (w.scope === 'all' ? '' : `第 ${d.scenes.findIndex((s) => s.id === w.scene_id) + 1} 场`)).join('、') : '' }, on, async () => { let desc = l.desc; const me = () => find(D().actors, a.id), r = await modal(l.name, h('div', {}, l.asset && h('div', { class: 'media' }, img(l.asset)), field('造型描述', desc, (v) => (desc = v), { area: 1, ph: '藏蓝色连帽雨衣，不要帽子' })), [['取消', null], ['删除造型', 'del', 'bad'], ['换图', 'img'], ['保存描述', 'save'], l.trial ? ['按这种形式做全片', 'medium'] : ['正式采用', 'use', 'p']], false, false, () => desc !== l.desc); if (!r || !me()) return; if (r === 'left') return setActor(a.id, { looks: me().looks.map((x) => (x.id === l.id ? { ...x, desc } : x)) }); if (r === 'del') return setActor(a.id, { looks: me().looks.filter((x) => x.id !== l.id), wear: me().wear.filter((w) => w.look_id !== l.id) }, true); if (r === 'medium') return go('medium'); const put = (p) => setActor(a.id, { looks: me().looks.map((x) => (x.id === l.id ? { ...x, desc, ...p } : x)) }); if (r === 'img') { const v = await pickImage('选择定妆图', { target: { type: 'look', actor_id: a.id }, note: desc }); if (v && G.p && me()) { put({ asset: v }); render() } return } put({}); if (r === 'use') await wear({ ...l, desc }); else render() }) })),
      h('div', { class: 'chips', style: 'margin-top:12px' }, C().looks.map((o) => btn('＋ ' + o.name, () => addLook(o), 's')), btn('自己描述', async () => { let v = ''; if (await modal('想穿什么？', (() => field('', '', (x) => (v = x), { area: 1, ph: '换成藏蓝色，不要帽子', mic: 1 }))(), [['取消', false], ['添加', true, 'p']], false, false, () => v.trim()) && v.trim()) await addLook({ name: lookName(v), words: v.trim() }) }, 's'), btn('上传定妆图', async () => { const v = await upload('image', await pickFile(ACCEPT.image)); if (v) await addLook({ name: '上传造型', asset: v.id }) }, 's')),
      h('h3', {}, '随身道具'), props.map((p) => h('div', { class: 'flex nw', 'data-id': p.id }, h('input', { type: 'text', value: p.name, 'aria-label': '道具名', oninput: (e) => amend('props', p.id, { name: e.target.value }) }), select(d.actors.map((x) => [x.id, x.name || '未命名']), p.owner, (v) => { amend('props', p.id, { owner: v, note: '换手要有明确动作' }); render() }, 'sm', '由谁拿着'), link('删除', () => redraw({ props: d.props.filter((x) => x.id !== p.id) })))), link('＋ 添加道具', () => redraw({ props: [...d.props, { id: nid(d.props, 'P'), name: '', owner: a.id, note: '' }] }))))],
  status: '换装只改指定的场次，已确认的版本可以恢复', back: ['上一步', () => go('story')], next: [full() && (d.duration_ms > 60000 || d.video_type === 'drama') ? '设置性格和立场' : '保存人物', () => go(full() && (d.duration_ms > 60000 || d.video_type === 'drama') ? 'persona' : isAction() ? 'place' : 'ending')] }
}
/** 自带的两位加上工作室角色库里的人；工作室的图片会存一份到本片素材 */
async function fromCast(a) {
  const [mine, ready] = G.me.admin ? await Promise.all(['characters:list', 'characters:catalog'].map((c) => studio.ipc(c).catch(() => []))) : [[], []]
  const v = await modal('角色库', (close) => h('div', { class: 'g2' }, [...mine.map((c) => ({ n: c.name, f: c.look || '', about: c.manner || '', pic: c.picture || find(ready, c.id)?.picture })), { n: '林川', i: 'actor-linchuan', f: '短发，二十多岁' }, { n: '阿禾', i: 'actor-ahe', f: '黑色长发，二十岁上下' }].filter((x) => !x.i || !mine.some((c) => c.name === x.n)).map((x) => { const el = card({ name: x.n, img: x.i || '', sub: x.f || '没有外形描述' }, false, () => close(x)); if (x.pic) { const o = h('img', { src: studio.file(x.pic), alt: '', loading: 'lazy' }), old = el.querySelector('img,.ph'); old ? old.replaceWith(o) : el.prepend(o) } else if (!x.i) { const o = el.querySelector('.ph'); if (o) { o.classList.add('initial'); o.textContent = [...x.n][0] || '' } } return el })), [['取消', null]])
  if (!v) return
  let asset = v.i ? 'lib:' + v.i : ''
  if (v.pic) { const r = await fetch(studio.file(v.pic)); if (!r.ok) throw new Error('这个角色的图片读不出来，请到角色页检查。'); const ext = (v.pic.match(/\.(png|jpe?g|webp)$/i) || ['.jpg'])[0]; asset = (await upload('image', await r.blob(), v.n + ext))?.id; if (!asset) return }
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
  const search = h('input', { type: 'search', placeholder: '搜一个词，或它的别的叫法', value: q, 'aria-label': '搜索词库', oninput: (e) => { u.q = e.target.value; if (!e.isComposing) find2() }, oncompositionend: (e) => { u.q = e.target.value; find2() } })
  return h('div', {}, h('div', { class: 'flex nw' }, search, picks.length > 0 && link('清空', () => set([]))), !q && groups.map((g) => h('div', { class: 'catrow' }, h('span', { class: 'dim small' }, find(G.cat.groups, g).name), h('div', {}, find(G.cat.groups, g).cats.map((c) => h('button', { type: 'button', class: 'link small' + (u[key] === `${g}.${c.id}` ? ' gold' : ''), onclick: () => { u[key] = `${g}.${c.id}`; render() } }, c.name))))),
    h('div', { class: 'chips', style: 'margin:14px 0' }, list.map((t) => h('span', { title: t.text }, chip(t.name, on(t), () => set(on(t) ? picks.filter((p) => p.id !== t.id) : [...picks, pickOf(t)]), true)))), !list.length && h('p', { class: 'dim' }, '没有这个词，可以自己写。'),
    link('＋ 自己写一个', async () => { let n = '', x = ''; if (await modal('补充自己的写法', h('div', {}, field('名称', '', (v) => (n = v), { max: 20 }), field('画面里会看到什么', '', (v) => (x = v), { area: 1 })), [['取消', false], ['加入', true, 'p']]) && n && x) set([...picks, { id: `own.${uuid().slice(0, 8)}`, v: 0, name: n, text: x }]) }), picks.length > 0 && [h('h3', {}, `已选 ${picks.length} 项（按发生顺序，可拖动）`), picks.map((p, i) => { const t = G.cat.terms.find((x) => x.id === p.id); return h('div', { class: 'kv', 'data-id': p.id, draggable: 'true', style: 'cursor:grab', ondragstart: (e) => { e.dataTransfer.setData('text/plain', String(i)); e.dataTransfer.effectAllowed = 'move' }, ondragover: (e) => e.preventDefault(), ondrop: (e) => { e.preventDefault(); const from = +e.dataTransfer.getData('text/plain'); if (!(from >= 0) || from === i || !picks[from]) return; const n = [...picks], [m] = n.splice(from, 1); n.splice(i, 0, m); set(n) } }, h('span', { style: 'color:var(--text)' }, `${i + 1}. ${p.name}`), h('span', { class: 'flex' }, key === 'fight' && p.id.startsWith('fight.') && D().actors.length > 1 && [['by', '谁出招'], ['to', '对谁']].map(([k, l]) => select([['', l], ...D().actors.map((a) => [a.id, a.name || '未命名'])], p[k] || '', (v) => set(picks.map((x) => (x === p ? { ...x, [k]: v } : x))), 'sm', `${p.name}${l}`)), h('span', { class: 'dim small' }, p.text), SPAN(p) && h('input', { type: 'text', class: 'sm span', value: p.span || '', maxlength: 40, placeholder: SPAN(p), 'aria-label': `${p.name}　${SPAN(p)}`, onchange: (e) => set(picks.map((x) => (x === p ? { ...x, span: e.target.value.trim() } : x))) }), t && t.v > p.v && link('用新版描述', () => set(picks.map((x) => (x === p ? { ...x, ...pickOf(t) } : x)))), i > 0 && link('上移', () => { const n = [...picks]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; set(n) }), link('移除', () => set(picks.filter((x) => x !== p))))) })], extra)
}
S.persona = () => {
  const d = D(), a = who(d); if (!a) return S.people()
  return { title: `${a.name || '他'}在故事里是怎样的人？`, head: [badge('长期设定')], body: [actorTabs(d), h('div', { class: 'g12', 'data-id': a.id }, h('div', { class: 'card' }, face(a) && h('div', { class: 'media face' }, img(face(a)), h('span', { class: 'tag' }, `${a.name}　${a.relation}`)), field('目标', a.goal, (v) => setActor(a.id, { goal: v }), { ph: '赶在开船前送妹妹' }), field('顾虑', a.worry, (v) => setActor(a.id, { worry: v }), { ph: '怕再次失约' }), field('底线和例外', a.bottom_line, (v) => setActor(a.id, { bottom_line: v }), { ph: '重诺，绝不伤及恩人' }), field('经历', a.history, (v) => setActor(a.id, { history: v }), { area: 1, rows: 2 }), field('能力与限制', a.ability, (v) => setActor(a.id, { ability: v }), { ph: '受伤后右手难以握剑' })),
    h('div', { class: 'card' }, h('h3', {}, '叙事身份　单选'), chips(['主角', '配角', '旁白', '群演'], a.role, (v) => setActor(a.id, { role: v }, true)), h('h3', {}, '人物立场　可不选'), chips([...['正派', '反派', '中立', '亦正亦邪'].map((x) => [x, x]), ['', '不设定']], a.stance, (v) => setActor(a.id, { stance: v }, true)), h('h3', {}, '稳定性格　多选'), lexPanel(['persona'], a.traits, (v) => setActor(a.id, { traits: v }, true), 'persona'), field('性格怎么演出来？', a.behavior, (v) => setActor(a.id, { behavior: v }), { area: 1, rows: 2, ph: '不说自己有多急，车一停就冒雨跑。', mic: 1 })))],
  status: `只对${a.name || '这个角色'}生效　临时情绪在场次里单独改`, back: ['先跳过', () => go('ending')], next: ['保存人物设定', () => go('ending')] }
}

// ---------- 故事主线 ----------
S.ending = (dv) => {
  if (D().video_type && D().video_type !== 'film') return outline(dv)
  const d = D(), u = (G.ui.end ||= { round: 0 }), st = d.story
  if (!u.list && !u.busy) { u.busy = 1; const p = G.p; flush().then(() => get(`/projects/${p.id}/endings?round=${u.round}${u.ai ? '&ai' : ''}`)).then((l) => (u.list = l)).catch((e) => { u.list = []; toast(e.message, true) }).finally(() => { u.busy = 0; if (G.p === p) refresh() }) }
  const set = (p, re) => { const form = clone(d.form); if (p.ending && d.video_type === 'film') (form.film ||= {}).ending = p.ending; save({ story: { ...D().story, ...p }, form }); if (re) render() }
  const own = h('input', { type: 'text', placeholder: '也可以自己写结局', 'aria-label': '自己写结局', value: u.own || '', oninput: (e) => (u.own = e.target.value) })
  const F = (k, l, ph) => field(l, st[k], (v) => set({ [k]: v }), { area: 1, rows: 2, ph, mic: 1 })
  const long = d.duration_ms > 60000, p0 = G.p
  const plan = () => replan({ to: long ? 'scenes' : 'place' })
  return { title: long ? `把这个故事展开成 ${tc(d.duration_ms)}` : '故事最后会发生什么？', head: [link('换三个结局', async () => { if (u.busy) return toast('正在想，马上就好。'); u.ai = await llm(); u.round++; u.list = null; render() }), link(`看${type().deliver || '故事方向'}`, () => modal(type().deliver, sheetCard(dv, true), [['关闭', null]], true)), long && badge('长片分场')], body: h('div', { class: 'g21' }, h('div', {}, st.ending && !u.list?.some((e) => e.text === st.ending) ? h('blockquote', { class: 'fin' }, st.ending, h('footer', {}, '你写的结局')) : h('div', { class: 'media' }, img(`lib:${(u.list?.find((e) => e.text === st.ending) || u.list?.[0])?.img || 'end-photo'}`), h('span', { class: 'tag' }, st.ending ? st.ending_title : `参考：${u.list?.[0]?.title || ''}`)), u.list ? h('div', { class: 'grid mini ends' }, u.list.map((e) => card({ name: e.title, img: e.img, sub: e.text, tag: e.ai ? 'AI 建议' : '' }, st.ending === e.text, () => set({ ending: e.text, ending_title: e.title }, true)))) : h('div', { class: 'loading' }, '正在准备结局…'), h('div', { class: 'flex nw own' }, own, mic(own), btn('补充', () => { const x = own.value.trim(), was = D().story.ending; if (!x) return; u.own = ''; set({ ending: was && u.list?.some((e) => e.text === was) ? `${was}${x}` : x }, true) }, 'p s'))),
    h('div', { class: 'card' }, h('h2', {}, '故事的起伏'), h('div', {}, h('div', {}, F('goal', '主角和他想做的事', '林川，去码头送要离开家乡的妹妹。'), F('obstacle', '最大的阻碍', '暴雨堵车，他只能下车跑。'), F('low', '故事低点', '他看着船开走，以为自己又失约了。')), h('div', {}, F('turn', '在哪里发生转折？', '身后有人喊“哥”，快门响了一声。'), F('moment', '你最想拍好的瞬间', '他先愣住，回头才笑出声来。'), F('ending', '故事停在哪里？', '兄妹在檐下拍完一张合影。'))), !long && h('p', {}, link('保留短版，另存 3 分钟长片方案', async () => { const on = stay(), title = `${d.title} 长片版`; await flush(); const v = await post(`/projects/${p0.id}/fork`, { title, duration_ms: 180000 }); if (on(`#/p/${v.id}/ending`, `《${title}》建好了，原片没有改动。`)) toast('原片没有改动，已打开长片方案。') })))),
  status: st.ending_title ? `已选「${st.ending_title}」　可随时修改` : '保留你说过的事实，只改变最后的见面方式', back: ['上一步', () => go('people')], more: d.shots.length > 0 && ['分镜不动，下一步', () => go(long ? 'scenes' : 'place')], next: [d.shots.length ? '重新排分镜' : long ? '生成分场大纲' : '排出分镜', plan] }
}
const editScenes = (f, re = true) => { const s = clone(D().scenes); f(s); save({ scenes: s }); if (re) render() }
/** 改某一场，按编号找：填着的时候别处可能刚调过顺序 */
const editScene = (id, f, re = true) => { amend('scenes', id, (s, l) => { const x = clone(s); f(x, l); return x }); if (re) render() }
/** 排在时间上的每一段：各个镜头，加上还没有镜头的场次 */
const blocks = ({ scenes, shots }) => [...shots, ...scenes.filter((s) => !shots.some((x) => x.scene_id === s.id))].sort((a, b) => a.start_ms - b.start_ms || a.end_ms - b.end_ms)
/** 改某场时长：镜头按比例伸缩，每镜至少半秒；后面的整体顺移，台词跟着自己那一镜 */
function resize(id, ms) {
  const d = D(), scenes = clone(d.scenes), shots = clone(d.shots), least = shots.filter((x) => x.scene_id === id).length * 500; let t = 0; if (ms < least) { toast(`这一场有 ${least / 500} 个镜头，最短 ${sec(least)} 秒。`); ms = least }
  for (const s of scenes) {
    const own = shots.filter((x) => x.scene_id === s.id), old = s.end_ms - s.start_ms, len = s.id === id ? ms : old, L = own.map((x) => (len === old ? x.end_ms - x.start_ms : Math.max(500, Math.round(((x.end_ms - x.start_ms) * len) / old / 100) * 100))); let over = L.reduce((a, x) => a + x, 0) - len
    // 凑整差出来的，先从最后一镜找补，不够再找最长的
    const trim = (k) => { const by = over > 0 ? Math.min(over, Math.max(0, L[k] - 500)) : over; L[k] -= by; over -= by; return by }; if (L.length && over) { trim(L.length - 1); while (over > 0 && trim(L.indexOf(Math.max(...L))) > 0); }
    let p = t; own.forEach((x, i) => { x.start_ms = p; p += L[i]; x.end_ms = p }); s.start_ms = t; t += len; s.end_ms = t; if (s.id === id) s.edited = true
  }
  redraw({ scenes, shots, lines: along(d.lines, blocks(d), blocks({ scenes, shots })) })
}
function reorder(id, by) { const d = D(), sc = clone(d.scenes), i = sc.findIndex((s) => s.id === id); if (i < 0 || !sc[i + by]) return; const [x] = sc.splice(i, 1); sc.splice(i + by, 0, x); const all = []; let t = 0; for (const s of sc) { const own = clone(d.shots.filter((y) => y.scene_id === s.id)), off = t - s.start_ms; own.forEach((y) => { y.start_ms += off; y.end_ms += off }); all.push(...own); const len = s.end_ms - s.start_ms; s.start_ms = t; t += len; s.end_ms = t } const shots = relink(all, d.shots); redraw({ scenes: sc, shots, lines: along(d.lines, blocks(d), blocks({ scenes: sc, shots })) }); const a = Math.min(i, i + by); toast(`顺序换好了。请检查第 ${[a + 1, a + 2, a + 3].filter((x) => x <= sc.length).join('、')} 场开头接不接得上。`) }
S.scenes = (dv) => {
  const d = D(), sum = d.scenes.reduce((a, s) => a + s.end_ms - s.start_ms, 0)
  // 改过内容、镜头还没跟上的场次
  const old = () => D().scenes.filter((s) => s.edited && s.planned !== `${s.event.trim()}|${s.carry.trim()}`)
  const next = async () => { const l = old(), n = l.map((s) => D().scenes.findIndex((x) => x.id === s.id) + 1), after = [...new Set(n.map((x) => x + 1))].filter((x) => x <= D().scenes.length && !n.includes(x)); if (l.length) { const r = await modal(`第 ${n.join('、')} 场改过，更新镜头吗？`, h('div', {}, kv('重新排镜头', `第 ${n.join('、')} 场`, 'gold'), after.length > 0 && kv('请检查衔接', `第 ${after.join('、')} 场的开头`), kv('保持不变', '其他场次、锁定的和你亲手改过的镜头')), [['取消', null], ['先不更新', 'no'], ['更新镜头', 'yes', 'p']]); if (!r) return; if (r === 'yes') return replan({ ask: false, scenes: l.map((s) => s.id), to: peopled() ? 'changes' : 'place' }) } go(peopled() ? 'changes' : 'place') }
  if (!d.scenes.length) return { title: '还没有分场', body: hollow('先把故事主线填好，再生成分场大纲。'), next: ['去填故事', () => go('ending')] }
  return { title: `${d.scenes.length} 场戏怎样分配时间？`, head: [badge(`合计 ${sec(sum)} 秒 / 片长 ${sec(d.duration_ms)} 秒`)], body: [issues(dv, (x) => x.kind === 'scene'), d.shots.length > 0 && h('div', { class: 'frames tall lit' }, d.shots.map((x, k) => frame1(x, k, false, () => go('shots')))), sum !== d.duration_ms && banner(`分场合计 ${sec(sum)} 秒，和片长差 ${sec(Math.abs(sum - d.duration_ms))} 秒。`, true, link('按比例对齐', async () => { const i = await issueNow('timeline'); if (i) redraw(i.options[0].patch); else if (i === null) render() }), link('把片长改成合计', () => redraw({ duration_ms: sum }))), h('div', { class: 'scroll' }, h('table', { class: 'stack' }, h('thead', {}, h('tr', {}, ['时间', '秒数', '场次', '这场发生的事', '下一场要接住什么', ''].map((x) => h('th', {}, x)))), h('tbody', {}, d.scenes.map((s, i) => h('tr', { 'data-id': s.id }, h('td', { class: 'mint' }, `${tc(s.start_ms)}–${tc(s.end_ms)}`), h('td', { 'data-l': '秒数' }, h('input', { type: 'number', min: 1, step: 1, value: (s.end_ms - s.start_ms) / 1000, 'aria-label': `第 ${i + 1} 场秒数`, onchange: secs(1, (ms) => resize(s.id, ms)) })), h('td', { 'data-l': '场次' }, h('input', { type: 'text', value: s.title, 'aria-label': '场次名', style: 'min-width:110px', oninput: (e) => editScene(s.id, (x) => Object.assign(x, { title: e.target.value, edited: true }), false) })), h('td', { 'data-l': '发生的事' }, h('textarea', { rows: 2, value: s.event, 'aria-label': '发生的事', style: 'min-width:220px', oninput: (e) => editScene(s.id, (x) => Object.assign(x, { event: e.target.value, edited: true }), false) })), h('td', { 'data-l': '下一场接住' }, h('textarea', { rows: 2, value: s.carry, 'aria-label': '接续', style: 'min-width:170px', oninput: (e) => editScene(s.id, (x) => Object.assign(x, { carry: e.target.value, edited: true }), false) })), h('td', { style: 'white-space:nowrap' }, only(i > 0, link('上移', () => reorder(s.id, -1))), ' ', only(i < d.scenes.length - 1, link('下移', () => reorder(s.id, 1))), ' ', only(d.scenes.length > 1, link('删除', async () => { if (await confirm(`删除“${s.title}”？`, '这一场的镜头和台词会一起删掉，后面的场次往前移。', '删除')) { const s1 = find(d.scenes, s.id); if (!s1) return render(); const keep = d.lines.filter((l) => !(l.start_ms >= s1.start_ms && l.start_ms < s1.end_ms)); const len = s1.end_ms - s1.start_ms; const mv = (x) => (x.start_ms >= s1.end_ms ? { ...x, start_ms: x.start_ms - len, end_ms: x.end_ms - len } : x); redraw({ scenes: d.scenes.filter((x) => x.id !== s1.id).map(mv), shots: relink(d.shots.filter((x) => x.scene_id !== s1.id).map(mv), d.shots), lines: keep.map(mv) }) } })))))))), h('p', {}, btn('＋ 在末尾加一场', () => { const id = nid(d.scenes, 'S'), len = 10000; redraw({ scenes: [...d.scenes, { id, edited: true, title: '新的一场', start_ms: sum, end_ms: sum + len, event: '', purpose: '', carry: '', place: clone(d.scenes.at(-1).place), env: [], picks: [], changes: [], knows: [] }], shots: [...d.shots, { id: `${id}-H01`, scene_id: id, title: '新镜头', start_ms: sum, end_ms: sum + len, actors: [], action: '', camera: '', light: '', sound: '', state_in: d.shots.at(-1)?.state_out || '', state_out: '', still: '', still_prev: [], picks: [], acting: [], note: '', prompt: '' }] }) }, 's'))], status: old().length ? `${old().length} 场改过内容，下一步会更新它们的镜头` : '改一场时，后面的场次会顺延', back: ['上一步', () => go('ending')], next: [full() ? '下一步，人物变化' : '下一步，场景', next] }
}
S.changes = () => {
  const d = D(); if (!d.scenes.length) return { title: '人物变化', body: hollow('先有分场，再记录谁在什么时候知道了什么。'), next: ['去看分场', () => go('scenes')] }
  if (!d.actors.length) return { title: '人物变化', body: hollow('这部片没有人物，这一步可以跳过。'), back: ['去添加人物', () => go('people')], next: ['下一步，场景', () => go('place')] }
  const who = [['', '观众'], ...d.actors.map((a) => [a.id, a.name || '未命名'])], row = (s, k, one, p, re) => editScene(s.id, (x) => (x[k] = x[k].map((y) => (y.id === one.id ? { ...y, ...p } : y))), re)
  return { title: '谁在什么时候知道了什么？', head: [badge(`第 1 至 ${d.scenes.length} 场`)], body: [h('div', { class: 'grid' }, d.scenes.map((s, i) => h('div', { class: 'card sc', style: 'margin:0', 'data-id': s.id }, s.place.asset && img(s.place.asset, '', '', 640), h('b', {}, `第 ${i + 1} 场　${s.title}`), h('p', {}, s.event), s.knows.map((k) => h('div', { class: 'note', 'data-id': k.id }, h('div', { class: 'flex' }, select(who, k.who, (v) => row(s, 'knows', k, { who: v }), 'sm', '谁'), h('span', { class: 'right' }, link('删', () => editScene(s.id, (x) => (x.knows = x.knows.filter((y) => y.id !== k.id)))))), field('知道什么', k.text, (v) => row(s, 'knows', k, { text: v }, false), { ph: '以为他已经上了船' }))),
    s.changes.map((c) => h('div', { class: 'note', 'data-id': c.id }, h('div', { class: 'flex' }, select(d.actors.map((a) => [a.id, a.name || '未命名']), c.actor_id, (v) => row(s, 'changes', c, { actor_id: v }), 'sm', '谁变化'), h('span', { class: 'right' }, link('删', () => editScene(s.id, (x) => (x.changes = x.changes.filter((y) => y.id !== c.id)))))), [['before', '之前', '还没认出恩人'], ['event', '什么事触发', '听到对方的声音'], ['after', '之后', '收招，改为防守']].map(([k, t, ph]) => field(t, c[k], (v) => row(s, 'changes', c, { [k]: v }, false), { ph })))), h('div', { class: 'flex' }, link('＋ 知情', () => editScene(s.id, (x, l) => x.knows.push({ id: nid(l.flatMap((x) => x.knows), 'K'), who: '', text: '' }))), link('＋ 变化', () => editScene(s.id, (x, l) => x.changes.push({ id: nid(l.flatMap((x) => x.changes), 'X'), actor_id: d.actors[0].id, before: '', event: '', after: '' }))))))), banner('变化从所在的场次才开始生效，前面的镜头不会提前改口。若把关键一幕提前，请重新确认观众何时知道真相。')], status: '立场和性格保持不变，这里只记录当场的变化', back: ['上一步', () => go('scenes')], next: ['确认人物变化', () => go('place')] }
}
/** 改这里会牵连哪些镜头 */
export const impact = async (kind, id = '', scene_id = '') => { await flush(); const m = await post('/impact', { project_id: G.p.id, kind, id, scene_id }); return h('div', {}, kv('需要更新', m.update), kv('需要复查', m.review.length ? `第 ${m.review.join('、')} 镜` : '无', 'gold'), kv('可以沿用', m.reuse.length ? `第 ${m.reuse.join('、')} 镜` : '无'), kv('保持不变', m.keep)) }
/** 场景的局部图：门牌、桌面、关键道具。生成时和主场景图一起发给模型 */
function details(s) {
  const l = s.place.more || [], put = (f, re) => editScene(s.id, (x) => (x.place.more = f(x.place.more || [])), re), add = (v, note = '') => v && G.p && put((l) => [...l, { id: nid(l, 'M'), asset: v, note }])
  return h('div', { style: 'margin-top:22px' }, h('h3', {}, '局部图'), h('p', { class: 'dim small', style: 'margin-top:-4px' }, '门牌、桌面、关键道具这类细节，单独给一张会更准。'), l.map((m) => h('div', { class: 'flex nw', style: 'margin-bottom:8px', 'data-id': m.id }, img(m.asset, m.note, 'thumb'), h('input', { type: 'text', value: m.note, placeholder: '这张图是什么', 'aria-label': '局部说明', oninput: (e) => put((l) => l.map((x) => (x.id === m.id ? { ...x, note: e.target.value } : x)), false) }), ib('trash', '去掉这张局部图', () => put((l) => l.filter((x) => x.id !== m.id))))), l.length < 4 && btn('＋ 加一张局部图', async () => { let n = ''; if (!(await modal('加一张局部图', field('拍的是什么？', '', (v) => (n = v), { ph: '门口褪色的手写招牌' }), [['取消', false], ['选图片', true, 'p']]))) return; add(await pickImage('选择局部图', { target: { type: 'scene', scene_id: s.id, part: n }, note: n }), n) }, 's'))
}
const sceneTabs = (d) => { if (!find(d.scenes, G.ui.scene)) G.ui.scene = d.scenes[0]?.id; return d.scenes.length > 1 && h('div', { class: 'chips', style: 'margin-bottom:16px' }, d.scenes.map((s, i) => chip(`第 ${i + 1} 场 ${s.title}`, s.id === G.ui.scene, () => { G.ui.scene = s.id; render() }))) }
/** 两场拍的是同一处、同样的天气光线：共用一张场景图 */
const samePlace = (a, b) => { const k = (s) => JSON.stringify([s.place.name, s.place.desc, s.place.note, s.env.map((x) => x.text).sort()]); return !!a.place.name.trim() && k(a) === k(b) }
S.place = () => {
  const d = D()
  // 下面两处是页面自己补的，不是人改的：和别处撞上了也不拿来问
  if (!d.scenes.length) save({ scenes: [{ id: 'S01', title: '主场景', start_ms: 0, end_ms: d.duration_ms, purpose: '', event: '', carry: '', place: { name: '', desc: '', asset: '', note: '' }, env: [], picks: [], changes: [], knows: [] }] }, 500, true)
  const said = d.facts.find((x) => x.label === '地点')?.value
  if (said && D().scenes.length === 1 && !D().shots.length && !D().scenes[0].place.name && !G.ui.placed) { // 排过分镜的，服务端已经照故事填过，故事里不止一处时留着给人选
    G.ui.placed = true; const l = clone(D().scenes); l[0].place.name = said; if (!l[0].title || l[0].title === '主场景') l[0].title = said; for (const f of d.facts.filter((x) => ['天气', '时间'].includes(x.label))) { const t = G.cat.terms.find((x) => x.group === 'env' && (x.name === f.value || x.aliases.includes(f.value))); if (t && !l[0].env.some((e) => e.id === t.id)) l[0].env.push(pickOf(t)) } save({ scenes: l }, 500, true) }
  const tabs = sceneTabs(D()), i = D().scenes.findIndex((s) => s.id === G.ui.scene), s = D().scenes[i]
  const set = (p, re) => editScene(s.id, (x) => Object.assign(x.place, p), re), at = () => find(D().scenes, s.id)
  // 从图库里挑图：名字和描述是自己写的就留着，空着的、或者还是图库里另一张的，才换成这一张的
  const fromLib = (p) => { const free = (k, v) => !at().place[k].trim() || C().places.some((x) => x[v] === at().place[k]); return { ...(free('name', 'name') ? { name: p.name } : {}), ...(free('desc', 'words') ? { desc: p.words } : {}) } }
  const setImg = async (asset, o = {}) => { if (!G.p || !at()) return; const n = D().shots.filter((x) => x.scene_id === s.id && x.still).length; if (n && at().place.asset && !(await confirm('更换场景图？', await impact('scene', s.id), '更换'))) return; if (!G.p || !at()) return
    const was = at().place.asset, me = { ...at(), place: { ...at().place, ...o } }, near = D().scenes.filter((x) => x.id !== s.id && x.place.asset !== asset && samePlace(x, me)), put = (l) => { const on = new Set(l.map((x) => x.id)); save({ shots: D().shots.map((x) => (on.has(x.scene_id) ? { ...x, still_ok: false } : x)) }); editScenes((all) => all.forEach((x) => { if (on.has(x.id)) x.place.asset = asset })) }, no = (l) => `第 ${l.map((x) => D().scenes.findIndex((y) => y.id === x.id) + 1).join('、')} 场`
    const none = near.filter((x) => !x.place.asset), old = near.filter((x) => was && x.place.asset === was); save({ shots: D().shots.map((x) => (x.scene_id === s.id ? { ...x, still_ok: false } : x)) }); set({ asset, ...o }, true); if (none.length) put(none)
    if (old.length) toast(`${no(old)}也在这里，用的还是原来那张。`, false, ['一起换', () => put(old)]); else if (none.length) toast(`${no(none)}也在这里，一起用上了这张。`)
  }
  const single = ['env.place', 'env.time']
  return { title: `“${s.title}”发生在哪里？`, head: [((l) => gated(l.length ? `画齐 ${l.length} 场的场景图` : '画齐场景图', !l.length && '每一场都有场景图了。', () => {
    // 同一处已经有图的直接用上，都还没有的只画一张：不重复花钱，几场看上去也是同一个地方
    const has = (x) => D().scenes.find((y) => y.place.asset && samePlace(x, y)), left = D().scenes.filter((x) => !x.place.asset), got = left.filter(has).length; if (got) editScenes((all) => all.forEach((x) => { if (!x.place.asset) x.place.asset = has(x)?.place.asset || '' }))
    const n = left.length - got, one = D().scenes.filter((x) => !x.place.asset).filter((x, i, o) => !o.slice(0, i).some((y) => samePlace(x, y))); if (!n) return toast(`${got} 场和别的场在同一处，用上了那张图，没有再画。`)
    return drawBatch('画齐场景图', [[one.length < n ? `${n} 场还没有场景图。在同一处的共用一张，画 ${one.length} 张就够。` : `${n} 场还没有场景图，各画一张。`, one.map((x) => ({ type: 'scene', scene_id: x.id }))]], '按每场写的地点、天气和光线来画，没写的请先补上。')
  }, 's'))(D().scenes.filter((x) => !x.place.asset)), badge(D().scenes.length > 1 ? `第 ${i + 1} 场　每场一个主景` : '主场景')], body: [tabs, h('div', { class: 'g2', 'data-id': s.id }, h('div', {}, h('div', { class: 'media' }, s.place.asset ? img(s.place.asset, s.place.name) : h('div', { class: 'loading' }, '挑一张、上传，或生成'), s.place.name && h('span', { class: 'tag' }, s.place.name)), h('div', { class: 'flex', style: 'margin:10px 0' }, btn('上传或生成', async () => { const v = await pickImage('选择场景图', { target: { type: 'scene', scene_id: s.id }, lib: C().places }); if (v) { const p = C().places.find((x) => 'lib:' + x.img === v); await setImg(v, p ? fromLib(p) : {}) } }, 's')), h('div', { class: 'g4 three', style: 'grid-template-columns:repeat(3,1fr)' }, C().places.map((p) => card(p, s.place.asset === 'lib:' + p.img || (!s.place.asset && s.place.name === p.name), () => setImg('lib:' + p.img, fromLib(p))))), details(s)),
    h('div', { class: 'card' }, h('div', { class: 'g2' }, field('地点', s.place.name, (v) => set({ name: v }, false), { ph: '例如：巷口的小面馆' }), field('场次名', s.title, (v) => editScene(s.id, (x) => (x.title = v), false))), field('画面描述', s.place.desc, (v) => set({ desc: v }, false), { area: 1, rows: 2, mic: 1 }), field('空间位置（谁在哪一侧、往哪边走）', s.place.note, (v) => set({ note: v }, false), { ph: '例如：门在画面右侧，人从左边走进来' }), h('h3', {}, '天气、光线和声音　多选'), lexPanel(['env'], s.env, (v) => { const add = v.find((x) => !s.env.includes(x)); const g = add && single.find((k) => add.id.startsWith(k + '.')); editScene(s.id, (x) => (x.env = g ? v.filter((x) => x === add || !x.id.startsWith(g + '.')) : v)) }, 'env')))], status: '重新生成场景图时会标出关联镜头，不改已锁定的服装和台词', back: ['上一步', () => go(D().scenes.length > 1 ? (peopled() ? 'changes' : 'scenes') : 'ending')], next: !full() ? ['台词与声音', () => go('lines')] : [isAction() ? '选择打斗和运镜' : peopled() ? '细化表演' : '台词与声音', () => go(isAction() ? 'fight' : peopled() ? 'emotion' : 'lines')] }
}
S.emotion = () => {
  const d = D(); if (!d.actors.length) return { title: '细化表演', body: hollow('这部片没有人物，这一步可以跳过。'), back: ['去添加人物', () => go('people')], next: ['台词与声音', () => go('lines')] }
  if (!d.shots.length) return { title: '细化表演', body: hollow('先排出分镜，再给每个人安排表情和动作。'), back: ['跳过', () => go('lines')], next: ['去排分镜', () => go('ending')] }
  if (!find(d.shots, G.ui.shot)) G.ui.shot = d.shots[0].id
  const n = d.shots.findIndex((s) => s.id === G.ui.shot), s = d.shots[n], cast = d.actors.filter((a) => s.actors.includes(a.id)), a = cast.find((x) => x.id === G.ui.actor) || cast[0], ac = s.acting.find((x) => x.actor_id === a?.id) || { actor_id: a?.id, picks: [], note: '', strength: '', cue: '', gaze: '', reply: '' }
  const set = (p, re) => { amend('shots', s.id, (x) => ({ ...x, still_ok: false, acting: x.acting.some((y) => y.actor_id === a.id) ? x.acting.map((y) => (y.actor_id === a.id ? { ...y, ...p } : y)) : [...x.acting, { ...ac, ...p }] })); if (re) render() }
  return { title: a ? `${a.name || '这个角色'}在这一镜怎么演？` : '这一镜没有人物', head: [badge(`第 ${n + 1} 镜　${tc(s.start_ms)}–${tc(s.end_ms)}`)], body: [h('div', { class: 'frames' }, d.shots.map((x, i) => frame1(x, i, x.id === s.id, () => { G.ui.shot = x.id; render() }))), h('div', { class: 'g12' }, h('div', {}, h('div', { class: 'media' }, s.still ? img(s.still) : h('div', { class: 'loading' }, '还没有画面')), h('p', {}, s.action), h('h3', {}, '谁在画面里'), chips(d.actors.map((x) => [x.id, x.name || '未命名']), s.actors, (v) => { amend('shots', s.id, { actors: v }); render() }, true)), a && h('div', { class: 'card', 'data-id': `${s.id}/${a.id}` }, cast.length > 1 && [h('h3', {}, '先选角色'), chips(cast.map((x) => [x.id, x.name]), a.id, (v) => { G.ui.actor = v; render() })], h('h3', {}, '情绪和动作　多选'), lexPanel(['emotion', 'face', 'body', 'voice'], ac.picks, (v) => set({ picks: v }, true), 'emotion'), h('h3', {}, '表演幅度'), chips([['', '不指定'], ['克制', '克制'], ['适中', '适中'], ['外放', '外放']], ac.strength, (v) => set({ strength: v }, true)), h('div', { class: 'duo' }, h('div', {}, field('由什么触发', ac.cue, (v) => set({ cue: v }), { ph: '听见身后的快门声', max: 60 })), h('div', {}, field('眼睛看着', ac.gaze, (v) => set({ gaze: v }), { ph: cast.find((x) => x.id !== a.id)?.name || '开远的船', max: 40 }))), cast.length > 1 && field('对方怎么回应', ac.reply, (v) => set({ reply: v }), { ph: '走近半步，把相机递给他', max: 60 }), field('再补一句', ac.note, (v) => set({ note: v }), { area: 1, rows: 2, ph: '别哭出声，眼泪不要落下来', mic: 1 }), (ac.picks.length > 0 || ac.note || ac.gaze || ac.reply) && banner(`预览：${ac.cue ? `在“${ac.cue}”之后，` : ''}${a.name}${ac.picks.length ? `${ac.picks.length > 1 ? '先是' : ''}${ac.picks.map((p) => p.text).join('，再')}` : ''}${ac.note ? `。${ac.note}` : ''}${ac.gaze ? `。视线落在${ac.gaze}` : ''}${ac.reply ? `。对方${ac.reply}` : ''}`.replace('。。', '。'))))], status: a ? `只更新${a.name}在第 ${n + 1} 镜里的动作` : '', back: ['上一步', () => go('place')], next: n + 1 < d.shots.length ? ['下一镜', () => { G.ui.shot = d.shots[n + 1].id; render() }] : ['台词与声音', () => go('lines')], more: n + 1 < d.shots.length && ['去写台词', () => go('lines')] }
}
S.fight = (dv) => {
  const d = D(); if (!d.scenes.length) return { title: '选择招式、破坏和运镜', body: hollow('先定下场景，再给每一场选招式和运镜。'), back: ['上一步', () => go('place')], next: ['去定场景', () => go('place')] }
  const tabs = sceneTabs(d), i = d.scenes.findIndex((s) => s.id === G.ui.scene), s = d.scenes[i], shots = d.shots.filter((x) => x.scene_id === s.id), at = shots.find((x) => x.id === G.ui.fshot)
  const picks = at ? at.picks : s.picks
  const set = (v) => { if (!at) return editScene(s.id, (x) => (x.picks = v)); amend('shots', at.id, { picks: v }); render() }
  const names = d.actors.map((a) => a.name || '未命名')
  const after = !isAction() ? 'lines' : names.length ? 'positions' : 'timing'
  return { title: '选择招式、破坏和运镜', head: [badge(d.scenes.length > 1 ? `第 ${i + 1} 场　可全部跳过` : '可全部跳过')], body: [tabs, issues(dv, (x) => ['conflict', 'needs', 'pick'].includes(x.kind)), h('div', { class: 'g12' }, h('div', {}, shots.length > 0 && h('div', { class: 'frames' }, shots.map((x) => frame1(x, d.shots.indexOf(x), x.id === at?.id, () => { G.ui.fshot = x.id === at?.id ? '' : x.id; render() }))), h('div', { class: 'media' }, img(at?.still || shots.find((x) => x.still)?.still || s.place.asset || 'lib:act-cloud', ''), h('span', { class: 'tag' }, at ? at.title : s.title)), picks.length > 0 && h('p', { class: 'said' }, `${picks.map((p) => p.text).join('。')}。`)), h('div', { class: 'card' }, shots.length > 0 && h('div', { class: 'flex', style: 'margin-bottom:12px' }, h('span', { class: 'dim' }, '写到'), select([['', '整场（按先后落到各镜）'], ...shots.map((x) => [x.id, `第 ${d.shots.indexOf(x) + 1} 镜　${x.title}`])], at?.id || '', (v) => { G.ui.fshot = v; render() }, 'sm', '写到哪一镜')), at && names.length > 1 && h('div', { class: 'flex', style: 'margin-bottom:12px' }, h('span', { class: 'dim' }, '出镜的人'), chips(d.actors.map((x) => [x.id, x.name]), at.actors, (v) => { amend('shots', at.id, { actors: v }); render() }, true)), lexPanel(['fight', 'cam', 'impact', 'fx'], picks, set, 'fight')))], status: '选了就写进镜头稿，不会改动你写好的分镜', back: ['上一步', () => go('place')], next: d.shots.length ? ['下一步', () => go(after)] : ['排出分镜', () => replan({ to: after })] }
}
/** 检查项：标题、原因、可选处理。确认前不改原稿 */
export function issues(dv, f = () => true) {
  const l = (dv?.issues || []).filter(f); if (!l.length) return null
  return h('div', { class: 'issues' }, l.map((x) => banner(h('span', {}, h('b', {}, x.title), h('span', {}, `　${x.detail}`)), x.level !== 'info', x.options.length ? link('处理', () => resolve(x)) : x.step && link('去看看', () => look(x)))))
}
/** 去处理这一条：换到那一页，停在说的那一句、那一镜，亮一下。人就在那一页的，直接滚过去 */
function look(x) {
  const to = `#/p/${G.p.id}/${{ outline: 'shots', looks: 'people', look: 'look', say: 'say', length: 'length', type: 'type', medium: 'medium', style: 'style', place: 'place', fight: 'fight', emotion: 'emotion', lines: 'lines', timing: 'timing', paste: 'paste', story: 'ending', sound: 'sound' }[x.step] || 'shots'}`
  if (x.shot_id) G.ui.shot = x.shot_id; if (x.scene_id) G.ui.scene = x.scene_id; if (find(D().actors, x.item)) G.ui.actor = x.item
  G.ui.mark = x.item || x.shot_id || x.scene_id; if (location.hash === to) showMark(); else location.hash = to
}
/** 按最新的一份重新算，拿出这一条检查项：不在了是 null；人已经去了别的影片是 undefined。别处刚存过，先把那一份取回来再算 */
const issueNow = async (id) => {
  for (let p = G.p, n = 0; n < 12; n++) {
    if (n) await nap(250); const v = await derive(); if (!v || G.p !== p) return; if (v.seq === p.seq && !dirty()) return find(v.issues, id) || null
    if (v.seq > p.seq && !(await settle(await get(`/projects/${p.id}`)))) return
  }
  throw new Error('这部影片别处正在连着改，等几秒再点一次。')
}
/** 每种改法都是照着整张台词表、镜头表算好的，这会儿可能刚打过字、刚配好音，别处也可能改过：打开、确认都重新算一次，对不上就把新算的再给人看一遍 */
export async function resolve(x) {
  let y = await issueNow(x.id), k = y?.ask ? -1 : 0, again = false // 得他自己来答的，不替他先选好
  for (;;) {
    if (y === undefined) return; if (!y?.options.length) { toast('这一条现在不用处理了。'); return render() }
    const l = y.options, box = h('div', {}), draw = () => box.replaceChildren(...(again ? [banner('刚才内容又变过，下面是按现在的内容重新算的，请再看一遍。')] : []), banner(y.detail, true), ...l.map((o, i) => opt(o.label, o.hint, i === k, () => { k = i; draw() })), l[k] ? h('div', { class: 'kv' }, h('span', {}, '变更预览'), h('span', { class: 'gold' }, l[k].preview)) : h('p', { class: 'dim small' }, '选一个，下面会写出改完是什么样。')); draw()
    if (!(await modal(y.title, box, [['暂不修改', false], ['确认替换', () => (l[k] ? true : (toast('先选一个。', true), false)), 'p']]))) return
    const o = l[k], z = await issueNow(x.id), n = z?.options.find((v) => v.label === o.label && v.preview === o.preview)
    if (n) { save(n.patch, 500, true); render(); await flush(); if (y.kind === 'over') await replan({ ask: false }); return toast('已按选择修改。') }
    y = z; k = Math.max(z?.ask ? -1 : 0, z?.options.findIndex((v) => v.label === o.label) ?? 0); again = true
  }
}

// ---------- 台词 ----------
const L = () => D().lines
/** 念完这句大约要多久（毫秒）。跟服务端 speech.rs 一样算，只多不少：不然自己刚放进去的句子，马上就被说“来不及说完” */
function long(t) {
  const { default: a, dialect: b, rates } = D().language, lang = (a === 'zh' ? b : a) || 'zh-CN', own = rates?.[lang], rate = own > 0.3 && own < 20 ? own : lang === 'en' ? 2.5 : lang === 'ja' ? 8 : 4, all = (re) => t.match(re) || []
  const han = all(/\p{Script=Han}/gu).length, kana = all(/[\u3041-\u30ff]/g).length, word = all(/[A-Za-z][A-Za-z'’-]*/g).reduce((n, w) => n + (/^[A-Z]{2,5}$/.test(w) ? w.length : 1), 0), num = all(/\d+/g).reduce((n, x) => n + x.length * 2 - 1, 0)
  return Math.max(1200, Math.ceil((lang === 'en' ? word + num + han : lang === 'ja' ? kana + han * 2 + num * 2 + word * 3 : han + kana + num + word * 2) / rate * 10 + 5) * 100 + 100)
}
/** 给新来的几句找空的时间，need 是每句大约要多久。还没有台词就匀开放；有了就按先后往空档里放，空档不够长的先占住，由检查来提醒；一处空也没有的才叠在最后 */
function free(d, need) {
  const end = d.duration_ms, r = (x) => Math.round(x / 100) * 100, busy = d.lines.map((l) => [l.start_ms, l.end_ms]).sort((a, b) => a[0] - b[0]), sum = need.reduce((a, x) => a + x, 0)
  if (!busy.length) { const k = Math.min(1, end / sum), gap = Math.max(0, end - sum * k) / (need.length + 1); let t = gap; return need.map((x) => { const s = t; t += x * k; const e = t; t += gap; return [r(s), Math.min(end, r(e))] }) }
  let open = [], t = 0; for (const [a, b] of [...busy, [end, end]]) { if (a - t >= 800) open.push([t ? t + 100 : 0, a - (a < end ? 100 : 0)]); t = Math.max(t, b) }
  return need.map((x) => { let i = open.findIndex(([a, b]) => b - a >= x); if (i < 0 && open.length) i = open.reduce((m, o, k) => (o[1] - o[0] > open[m][1] - open[m][0] ? k : m), 0); if (i < 0) return [Math.max(0, end - x), end]; const [a, b] = open[i], e = Math.min(b, a + x); open = [...(b - e >= 900 ? [[e + 100, b]] : []), ...open.slice(i + 1)]; return [r(a), r(e)] })
}
/** 台词交给旁白念，旁白就要进成片 */
const aloud = (who) => (who === 'narrator' && D().language.narrator === 'off' ? { language: { ...D().language, narrator: 'on' } } : {})
const TOLD = '同时打开了“加旁白”，这几句会进成片。'
const setLine = (id, p, re, known) => { amend('lines', id, p, 500, known); if (re) render() }
export const play = (id) => hear(src(id))
/** 等配音的时候断了：服务端照样做到底，做好了自己挂到那一句上 */
const LATE = '没有等到结果，多半还在配。配好了会自己放进那一句，过一会儿再看，不用重配。'
/** 各段录音是什么时候录的（素材编号 → 时刻）：同一句接连录两段，先录的传得慢、刚放进去，后录的来了直接换上，不用问 */
const took = new Map()
S.lines = (dv, ex) => {
  let voices = ex.voices; const d = D(), zh = d.language.default === 'zh', langs = [...C().dialects.map((x) => [x.id, x.name]), ...C().langs.filter((x) => x.id !== 'zh').map((x) => [x.id, x.name])]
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
  // 还没配的。上次说不准扣没扣积分的（odd）不放进整批里：先到中转站后台核对，再一句句配
  const none = L().filter((l) => l.text.trim() && !(l.actor_id === 'narrator' && d.language.narrator === 'off') && (!l.audio || stale(l))), odd = none.filter((l) => est(l.id)?.doubt), todo = none.filter((l) => !odd.includes(l)), hid = d.language.narrator === 'off' ? L().filter((l) => l.actor_id === 'narrator' && l.text.trim() && (!l.audio || stale(l))).length : 0
  /** 打开这一页时没取到音色的，要用时再取一次；还是取不到就说原因 */
  const got = async () => { if (voices.lost) voices = await voiceList(); if (voices.lost) toast(`没有取到音色：${voices.lost}`, true); return !voices.lost }
  /** 一次把没配的都配好：先给每个说话的人定音色，再一句句做；中途失败的留着，说明是哪几句 */
  const dubAll = async () => {
    await flush(); if (!(await got())) return; const me = (await get('/me').catch(() => ({}))).user; if (me) G.me = me; const who = [...new Set(todo.filter((l) => !has(l.voice)).map((l) => l.actor_id))], box = h('div'), nm = (id) => find(d.actors, id)?.name || (id === 'narrator' ? '旁白' : '未命名'), now = (id) => has(id === 'narrator' ? D().language.voice : find(D().actors, id)?.voice)
    const draw = () => box.replaceChildren(h('p', {}, `${todo.length} 句，共 ${todo.reduce((n, l) => n + [...l.text].length, 0)} 个字。录好的原声不会动。${odd.length ? `另外 ${odd.length} 句上次说不准扣没扣积分，这次先不配。` : ''}`), ...who.map((id) => h('div', { class: 'kv' }, h('span', {}, nm(id)), btn(vname(now(id), '选音色'), async () => { const v = await pickVoice(voices.voices, now(id)); if (v) { setVoice(id, v); draw() } }, 's'))), h('p', { class: 'dim small' }, `共 ${todo.length} 点（余 ${G.me.points.toLocaleString()} 点），没配成的会退回。${!voices.sampled ? '中转站按它的价格另扣积分。' : /^每秒/.test(voices.cost) ? `中转站按声音的长度算，${voices.cost.replace('每秒 ', '每秒扣 ')}；还没用过的音色先做一段样音，也要算。` : `中转站${(voices.cost || '').replace('每次 ', '每次扣 ') || '按次扣积分'}：一句算一次，还没用过的音色先做一段样音，也算一次。`}`)); draw()
    if (!(await modal('配好剩下的台词', box, [['取消', false], ['开始配音', () => { const no = who.filter((id) => !now(id)); if (no.length) { toast(`先给${no.map(nm).join('、')}选音色。`, true); return false } return true }, 'p']]))) return
    await flush(); const p = G.p, bad = []; let ok = 0, gone = 0, own = 0
    await waiting('正在配音…', async (say) => { for (const [i, l] of todo.entries()) { if (G.p?.id !== p.id) return; if (!find(L(), l.id)) { gone++; continue } say(`正在配音 ${i + 1}/${todo.length}　${l.text.slice(0, 12)}`); try { await flush(); const v = await post(`/lines/${l.id}/speak`, { project_id: p.id, voice_id: voiceOf(find(L(), l.id) || l), missing: true }); find(v.doc.lines, l.id)?.original_voice ? own++ : ok++; if (!(await settle(v))) return } catch (e) { bad.push(`“${l.text.slice(0, 10)}”${e.net ? LATE : e.message}`); if (e.net || e.status === 402 || (e.code === 'unsure' && e.status === 422) || bad.length > 2) break } } })
    const left = todo.length - ok - own - bad.length - gone, kept = own ? `，${own} 句这会儿录了原声，没有动它` : ''
    if (moved(p, `配好了 ${ok} 句${kept}${left > 0 ? `，还有 ${left} 句没有配` : ''}`, '。')) return
    refresh(); toast(bad.length ? `配好 ${ok} 句${kept}，没有成功的：${bad.join('；')}${left > 0 ? `　后面 ${left} 句先没有配。` : ''}` : own ? `配好 ${ok} 句${kept}。` : `${ok} 句都配好了，请试听。`, bad.length > 0)
  }
  const dub = async (l) => { await flush(); if (!(await got())) return; const now = find(L(), l.id); if (!now) return render(); if (!voices.ready) return modal('还没有配音模型', h('div', {}, h('p', {}, '可以先录自己的声音，或上传音频。'), h('p', { class: 'dim' }, G.me.admin ? ['在 ', h('a', { href: '#/settings' }, '设置'), ' 里接入中转站并选用配音模型后，这里就能用。'] : '需要管理员接入配音模型。'))); if (now.audio && now.original_voice && !(await confirm('换掉你录的原声？', '这一句现在用的是录的声音。配音做好会换上去，原来录的留在“素材”里。', '用配音换掉', '留着原声'))) return; let v = voiceOf(now); if (!v) { v = await pickVoice(voices.voices); if (!v) return; setVoice(now.actor_id, v); await flush() }
    const p = G.p, r = await sure((again) => waiting('正在配音，通常要几秒到一分钟…', post(`/lines/${l.id}/speak`, { project_id: p.id, voice_id: v, again }))).catch((e) => { if (e.net) e.message = LATE; throw e })
    if (!r || moved(p, '的这一句配好了', '。') || !(await settle(r))) return
    refresh(); const line = find(L(), l.id); if (!line || line.original_voice) return toast(`配音做好了，用了 1 点。${line ? '等的这会儿这一句换成了你自己的声音，没有动它' : '这一句已经删了'}，配音放在“素材”里。`)
    toast('配音好了，用了 1 点，请试听确认。'); await tune(l.id, line.audio_ms) }
  /** 把一段声音放进这一句，放进去了返回 true。was 是录完的时候这一句用着的声音：后来又换过，就先问；t 说的是哪一段，at 是什么时候录的 */
  const setAudio = async (l, v, was, t = '这一段', at = 0) => {
    const p = G.p, now = () => G.p === p && find(L(), l.id), left = '放在“素材”里，在那一句上点“上传或选择音频”就能选它。'; let told = false
    if (!now()) return void toast(`那一句已经删了，${t}放在“素材”里。`)
    if (was !== undefined && now().audio && now().audio !== was && !(took.get(now().audio) < at)) { await lull(); if (!now() || !(await confirm(`换成${t}吗？`, `${now().text.trim() ? `“${now().text.trim().slice(0, 20)}”` : '这一句'}后来又有了${now().original_voice ? '新的录音' : '配音'}（${sec(now().audio_ms)} 秒）。换掉以后，现在的那一段留在“素材”里。`, '换上', '留着现在的', true)) || !now()) return void toast(`没有换。${t}${left}`); told = true }
    // 从素材里选的可能是模型配的音：照配音记，和现在的原句对不上会提醒，不当成自己录的。以前配的没记是哪一版原句，看名字
    const key = est(l.id)?.key || '', dub = v.meta.dub ?? (/^配音 (?!.*\.\w{2,4}$)/.test(v.name || '') ? (now().text.startsWith(v.name.slice(3)) ? key : '旧的') : null); if (at) took.set(v.id, at)
    setLine(l.id, { audio: v.id, audio_ms: v.meta.ms, audio_for: dub ?? key, original_voice: dub === null, heard: false }, false, told); refresh(); if (dub === null || dub === key) tune(l.id, v.meta.ms); return true
  }
  /** 方言没有统一语速：用录到的这一句校准，之后同一种方言都按它估算 */
  const tune = async (id, ms) => { const pid = G.p.id, dv2 = await derive(); if (G.p?.id !== pid) return; const e = dv2.lines.find((x) => x.id === id)?.est, dia = ['zh-shandong', 'zh-dongbei', 'zh-sichuan', 'yue']; if (!e || !dia.includes(e.lang) || e.units < 3 || ms < 800) return; const r = e.units / (Math.max(300, ms - 500) / 1000) / ({ slow: 0.8, fast: 1.2 }[find(L(), id)?.speed] || 1); if (r < 1 || r > 10) return; const g = D().language; save({ language: { ...g, rates: { ...g.rates, [e.lang]: Math.round(r * 100) / 100 } } }); toast(`已按这一句校准语速：每秒约 ${r.toFixed(1)} 个字。`); refresh() }
  const record = async (l) => {
    if (!navigator.mediaDevices?.getUserMedia) return toast('这个浏览器不能录音，可以上传音频。', true)
    if (!(await confirm('录下你的原声', '这段录音会作为这句台词的配音放进成片，保存在本片素材里，可以随时删除。只想转成文字的话，请用输入框旁的“说话输入”。', '同意并录音'))) return
    let st; try { st = await navigator.mediaDevices.getUserMedia({ audio: true }) } catch { return toast('没有麦克风权限。可以上传音频，或继续打字。', true) }
    const r = new MediaRecorder(st), parts = []; r.ondataavailable = (e) => parts.push(e.data); const done = new Promise((ok) => (r.onstop = ok)); r.start(); speaking(true); const t0 = Date.now()
    const ok = await modal('正在录音…', h('p', { style: 'font-size:22px' }, l.text), [['放弃', false], ['录好了', true, 'p']]), long = Date.now() - t0; r.stop(); await done; speaking(false); st.getTracks().forEach((t) => t.stop()); if (!ok) return
    // 从按下“录好了”到停止之间可能还没有数据
    if (!parts.some((x) => x.size)) return toast('没有录到声音，请再试一次。', true)
    const ext = r.mimeType.includes('mp4') ? 'm4a' : r.mimeType.includes('ogg') ? 'ogg' : 'webm'; hand(l, new Blob(parts, { type: r.mimeType }), `录音 ${l.text.replace(/[\\/:*?"<>|\n]+/g, ' ').trim().slice(0, 16).replace(/[。，！？、…,.!?\s]+$/, '') || l.id}.${ext}`, `${new Date(t0).toLocaleTimeString('zh-CN', { hour12: false })} 录的，${sec(long)} 秒`, t0)
  }
  /** 把录好的这一段放进这一句。没传成就挂着问，人去了哪一页都在：再传一次，或者先存到这台设备。去了别的影片，也替他放进原来那部。tip 是什么时候录的、多长：同一句录了几段，靠它分得出来 */
  const hand = async (l, file, name, tip, t0) => {
    const p = G.p, key = est(l.id)?.key || '', was = find(L(), l.id)?.audio || ''; let again = false
    for (;;) {
      try {
        const v = await carry(p, 'audio', file, name)
        if (G.p?.id === p.id) { const at = document.querySelector('.say-row'), put = await setAudio(l, v, was, `这一段录音（${tip}）`, t0); if (v.meta.warn) toast(v.meta.warn, true); else if (put && (again || !at)) toast('录音传好了，已经放进那一句。'); return }
        let why = ''; const ok = await putIn(p.id, (d) => { const x = find(d.lines, l.id); if (!x) why = '那一句已经删了，'; else if (x.audio && x.audio !== was && !(took.get(x.audio) < t0)) why = '那一句后来又有了声音，没有动它，'; else return took.set(v.id, t0) && { lines: d.lines.map((x) => (x.id === l.id ? { ...x, audio: v.id, audio_ms: v.meta.ms, audio_for: key, original_voice: true, heard: false } : x)) } }).catch(() => false)
        return toast(`《${p.doc.title}》的录音传好了，${ok ? '已经放进那一句。' : `${why}录音放在它的“素材”里。`}`, false, ['去看看', () => { location.hash = `#/p/${p.id}/lines` }])
      } catch (e) {
        const w = await pin(`${l.text.trim() ? `“${l.text.trim().slice(0, 12)}”` : '这一句'}的录音没有传上去（${tip}）。${e.message}这一段还在。`, [['再传一次', 'again'], ['存到这台设备', 'save'], ['不要了', null]], true)
        if (w === 'save') { const a = h('a', { href: URL.createObjectURL(file), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); toast('存好了，之后可以点“上传或选择音频”传上来。') }
        if (w !== 'again') return
        again = true
      }
    }
  }
  const row = (l) => {
    const e = est(l.id)?.est, a = find(d.actors, l.actor_id), over = h('div', {}), info = (e, short = []) => over.replaceChildren(e.units ? h('div', { class: e.over_ms ? 'gold' : 'dim' }, `${e.units} ${e.unit}，${e.measured ? '试听实测' : '估算'} ${(e.ms / 1000).toFixed(1)} 秒 / 窗口 ${sec(e.window_ms)} 秒${e.over_ms ? `，超出 ${(e.over_ms / 1000).toFixed(1)} 秒` : `，建议不超过 ${e.fits_units} ${e.unit}`}`, !e.calibrated && '　方言先按普通话估，录一句后会更准') : h('span', { class: 'dim' }, '还没有台词'), e.over_ms ? link('说不完，去处理', async () => { const x = await issueNow(`line-${l.id}`); if (x?.options.length) await resolve(x); else toast('可以缩短文字、延长窗口，或移到下一镜。') }) : '')
    if (e) info(e)
    let t; const live = () => { clearTimeout(t); t = setTimeout(async () => { try { const v = await post('/lines/estimate', { project_id: G.p.id, line: find(L(), l.id) }); info(v.est, v.short) } catch { /* 保存后再算 */ } }, 350) }
    const num = (k, t2) => h('label', { class: 'flex nw' }, h('span', { class: 'dim small' }, t2), h('input', { type: 'number', step: 0.1, min: 0, value: +(l[k] / 1000).toFixed(1), 'aria-label': t2, onchange: secs(0, (ms) => setLine(l.id, { [k]: ms }, true)) }))
    const old = stale(l)
    const words = h('textarea', { rows: 2, value: l.text, 'aria-label': '台词', placeholder: '这一句说什么', style: 'margin:10px 0', oninput: (x) => { setLine(l.id, { text: x.target.value }); live() } })
    const at = d.shots.find((x) => x.start_ms <= l.start_ms && x.end_ms > l.start_ms)
    return h('div', { class: 'card say-row', 'data-id': l.id }, h('div', { class: 'at' }, at?.still ? img(at.still, at.title, '', 320) : h('div', { class: 'ph' }), h('span', {}, tc(l.start_ms))), h('div', { class: 'flex when' }, select(actorsList, l.actor_id, (v) => { const on = aloud(v); setLine(l.id, { actor_id: v }); if (on.language) { save(on); toast(TOLD) } render() }, 'sm', '说话人'), num('start_ms', '从'), num('end_ms', '到'), h('span', { class: 'dim' }, '秒'), h('span', { class: 'right' }, ib('trash', '删除这句', async () => { const n = find(L(), l.id) || l; return (await confirm('删除这句台词？', h('div', {}, h('p', {}, n.text || '（空）'), [n.text, n.quote].some((t) => t?.trim() && D().shots.some((s) => `${s.action || ''}${s.prompt || ''}`.includes(t.trim()))) && h('p', { class: 'dim', style: 'margin-top:8px' }, '镜头文字里写着的这一句，也会一起去掉。')), '删除')) && redraw({ lines: L().filter((x) => x.id !== l.id) }) }))), words, over,
      h('div', { class: 'flex', style: 'margin-top:8px' }, select([['', `跟随${a?.lang ? '角色' : '全片'}`], ...langs], l.lang, (v) => setLine(l.id, { lang: v }, true), 'sm', '语言'), h('span', { class: 'badge' }, est(l.id)?.lang_name || ''), select(C().tones.map((x) => [x, x === '自然' ? '语气自然' : x]), l.tone || '自然', (v) => setLine(l.id, { tone: v }, true), 'sm', '语气'), select([['slow', '慢速'], ['natural', '语速正常'], ['fast', '稍快']], l.speed || 'natural', (v) => setLine(l.id, { speed: v }, true), 'sm', '语速'), check('锁定原句', l.locked, (v) => setLine(l.id, { locked: v }, true)), l.actor_id !== 'narrator' && check('画外音', l.off, (v) => setLine(l.id, { off: v }, true)), voices.ready && voiceBtn('音色', l.voice, `音色跟随${l.actor_id === 'narrator' ? '旁白' : '角色'}`, (v) => setLine(l.id, { voice: v }))),
      h('div', { class: 'flex tools' }, mic(words), link('▶ 试听', () => listen(l)), link('配音', () => dub(l)), link('录原声', () => record(l)), link('上传或选择音频', async () => { const v = await pickSound('给这一句放一段声音', true); if (v) await setAudio(l, v) }), l.audio && link(l.original_voice ? '去掉录音' : '去掉配音', () => setLine(l.id, { audio: '', audio_ms: 0, audio_for: '', original_voice: false }, true))), est(l.id)?.doubt && banner(`上一次配音：${est(l.id).doubt}`, true), old && banner('文字、语言或音色改过了，这段配音对不上，请重新配音。', true))
  }
  const line = (n, who, text, [a, b], locked) => ({ id: nid(n, 'D'), actor_id: who, text, start_ms: a, end_ms: b, lang: '', tone: '自然', speed: 'natural', locked, audio: '', audio_ms: 0, audio_for: '' })
  const add = () => { const d = D(), who = d.actors[0]?.id || 'narrator', on = aloud(who), x = line(L(), who, '', free(d, [3000])[0], false); G.ui.mark = G.ui.type = x.id; redraw({ lines: [...L(), x], ...on }); if (on.language) toast(TOLD) }
  /** 导入多句：写了名字的归那个人，名单里没有的先问；没写名字的归旁白。排在空着的时间里 */
  const bring = async () => {
    // 换页把框关掉的（手机上常用后退关弹窗）：不往下问，更不能写进换到的那一部；写的字留成草稿，下次打开还在
    const pid = G.p.id; let t = jot('bring'); const r = await modal('导入台词', h('div', {}, h('p', { class: 'dim' }, '每行一句，写成“角色名：台词”。没有写角色名的当作旁白。'), field('', t, (v) => jot('bring', (t = v), pid), { area: 1, rows: 8, focus: 1 })), [['取消', false], ['导入', true, 'p']], false, false, () => t.trim()); if (r === 'left' || G.p?.id !== pid) return; if (!r) return void jot('bring', '', pid)
    const bare = (x) => x.trim().replace(/^[“"「『](.*)[”"」』]$/s, '$1').trim(), of = (n) => (/^(旁白|画外音|解说)$/.test(n) ? 'narrator' : D().actors.find((a) => [a.name, ...(a.alias || [])].some((x) => (x || '').trim() === n))?.id)
    const rows = t.split('\n').map((x) => x.trim()).filter(Boolean).map((x) => { const m = x.match(/^([^：:“”"「」，。！？!?…\s]{1,12})\s*[：:]\s*(.+)$/); return m ? { name: m[1], text: bare(m[2]), raw: x } : { name: '', text: bare(x), raw: x } }).filter((x) => x.text); if (!rows.length) return
    const news = [...new Set(rows.map((x) => x.name).filter((n) => n && !of(n)))], pick = new Map(news.map((n) => [n, '+']))
    const r2 = !news.length || (await modal(news.length > 1 ? '这几位还不在角色里' : `“${news[0]}”还不在角色里`, h('div', {}, h('p', { class: 'dim' }, '他们说的话记在谁名下？'), news.map((n) => h('div', { class: 'kv' }, h('span', {}, n), select([['+', '新加这个人'], ...D().actors.map((a) => [a.id, `就是${a.name || '未命名'}`]), ['narrator', '归旁白念'], ['', '不是人名，整行都要念']], '+', (v) => pick.set(n, v), 'sm', `${n}是谁`)))), [['取消', false], ['导入', true, 'p']])); if (!r2 || r2 === 'left' || G.p?.id !== pid) return
    const d = D(), actors = [...d.actors], who = (x) => { if (!x.name) return 'narrator'; const id = of(x.name) ?? pick.get(x.name); if (id !== '+') return id || 'narrator'; const a = newActor({ ...d, actors }, { name: x.name }); actors.push(a); pick.set(x.name, a.id); return a.id }
    const say = rows.map((x) => (x.name && pick.get(x.name) === '' ? x.raw : x.text)), at = free(d, say.map(long)), n = [...d.lines]; rows.forEach((x, i) => n.push(line(n, who(x), say[i], at[i], true)))
    const on = n.slice(d.lines.length).some((l) => l.actor_id === 'narrator') ? aloud('narrator') : {}, more = actors.length - d.actors.length
    jot('bring', '', pid); G.ui.mark = n[d.lines.length].id; redraw({ lines: n, ...(more > 0 && { actors }), ...on }); toast([`导入了 ${rows.length} 句。`, more > 0 && `加上了${actors.slice(-more).map((a) => a.name).join('、')}。`, on.language && TOLD].filter(Boolean).join(''))
  }
  return { title: '谁在什么时候说什么？', head: [gated(todo.length ? `配好剩下 ${todo.length} 句` : '一次配好台词', !voices.ready && !voices.lost ? '配音还没有接通，请让管理员在设置里接入中转站并选好配音模型。' : !L().length ? '先写台词，再配音。' : !todo.length && (odd.length ? `剩下的 ${odd.length} 句上次说不准扣没扣积分。${ASK()}，再在那一句上点“配音”。` : hid ? `剩下的 ${hid} 句是旁白。现在选的是“不加旁白”，要加就先在右边打开。` : '每一句都配好了。'), dubAll, 's'), badge(L().length ? `${L().length} 句台词` : '无对白'), !L().length && link('没有对白，跳过', () => go('brief'))], body: h('div', { class: 'g21' }, h('div', {}, issues(dv, (x) => ['line', 'say'].includes(x.kind)), [...L()].sort((a, b) => a.start_ms - b.start_ms).map(row), !L().length && hollow('这部片还没有台词。没有对白也能继续。'), h('p', {}, btn('＋ 添加一句', add), '　', link('导入多句', bring))),
    h('div', { class: 'card' }, h('h3', {}, '全片默认语言'), chips(C().langs.map((x) => [x.id, x.name]), d.language.default, (v) => redraw({ language: { ...d.language, default: v } })), zh && h('div', { style: 'margin-top:9px' }, chips(C().dialects.map((x) => [x.id, x.name]), d.language.dialect, (v) => redraw({ language: { ...d.language, dialect: v } }))), h('h3', {}, '给角色单独指定'), d.actors.map((a) => h('div', { class: 'kv', 'data-id': a.id }, h('span', {}, a.name || '未命名'), h('span', { class: 'flex' }, select([['', '跟随全片'], ...langs], a.lang, (v) => setActor(a.id, { lang: v }, true), 'sm', `${a.name}的语言`), voices.ready && voiceBtn(a.name, a.voice, '选音色', (v) => setActor(a.id, { voice: v }))))), !d.actors.length && h('p', { class: 'dim' }, '还没有角色。'), h('h3', {}, '旁白'), chips([['off', '不加旁白'], ['on', '加旁白']], d.language.narrator, (v) => redraw({ language: { ...d.language, narrator: v } })), d.language.narrator !== 'off' && voices.ready && h('div', { class: 'kv' }, h('span', {}, '旁白音色'), voiceBtn('旁白', d.language.voice, '选音色', (v) => setVoice('narrator', v))), h('p', { class: 'dim small' }, '每句台词也能单独选语言，选“跟随角色”就会恢复。改全片默认时，单独设过的角色不变。', voices.ready && '配一句用 1 点，没配成会退回。'))), status: '原句不会被自动删改', back: ['上一步', () => go(isAction() ? 'fight' : peopled() ? 'emotion' : 'place')], next: ['整理创作要求', () => go('brief')] }
}

// ---------- 创作要求 ----------
/** 摘要里的“故事”：各类影片最要紧的那一两格，长了就截 */
const gist = (d) => {
  const f = d.form[d.video_type] || {}, k = { drama: ['conflict', 'twist'], commerce: ['product', 'demo'], visit: ['shop', 'follow'], product: ['product', 'must'], bio: ['keep', 'era'], talk: ['topic', 'script'], action: ['first', 'final'], docu: ['subject', 'question'], custom: ['idea', 'must'] }[d.video_type] || [], two = ['commerce', 'visit', 'product', 'docu'].includes(d.video_type)
  const l = d.video_type === 'film' ? ['moment', 'goal', 'ending'].map((x) => d.story[x] || f[x]) : k.map((x) => f[x]), t = l.map((x) => (x || '').replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, two ? 2 : 1).join('：'); return [...t].length > 60 ? `${[...t].slice(0, 58).join('')}…` : t
}
S.brief = (dv, ai) => {
  const d = D(), b = d.brief, block = dv.issues.filter((i) => i.level === 'block')
  const sum = [['类型和画风', [catName('types', d.video_type), catName('mediums', d.medium), catName('styles', d.style_id)].filter(Boolean).join('，'), 'style'], ['时长', `${sec(d.duration_ms)} 秒，${d.aspect}，${d.one_take ? '一镜到底' : '可切镜'}`, 'length'], ['人物', d.actors.map((a) => a.name || '未命名').join('、') || '无', 'people'], ['环境', d.scenes.map((s) => s.place.name).filter(Boolean).filter((x, i, l) => l.indexOf(x) === i).join('、') || (!d.shots.length && d.facts.find((f) => f.label === '地点' && f.status === 'confirmed')?.value) || '未选', 'place'], ['故事', gist(d) || '未填', d.video_type === 'film' ? 'story' : 'ending'], ['声音', L().filter((l) => l.text).length ? `${L().filter((l) => l.text).length} 句台词` : '无对白，保留环境声', 'lines']]
  const sug = d.facts.filter((f) => f.status === 'suggested')
  const next = async (out) => { const on = stay(); await flush(); if (block.length) return toast('还有必须先处理的问题。', true); if (!D().shots.length && !(await replan({ ask: false, to: 'brief' }))) return; save({ output: out }); await flush(); const id = G.p.id, v = await post(`/projects/${id}/versions`, { note: '确认创作要求', confirm_brief: true }); if (G.p?.id !== id) return; take(v); on(`#/p/${id}/${out === 'text' ? 'prompts' : out === 'video' ? 'models' : 'shots'}`, '创作要求确认了。') || refresh() }
  return { title: '这是你要拍的影片吗？', head: [badge(`第 ${G.p.version} 版`), b.confirmed_version > 0 && badge(dv.brief_stale ? `第 ${b.confirmed_version} 版确认后有改动` : `第 ${b.confirmed_version} 版已确认`)], body: [issues(dv, (x) => x.kind !== 'line' || x.level === 'block'), h('div', { class: 'g2' }, h('div', { class: 'card' }, h('h2', {}, '摘要'), sum.map(([k, v, s]) => h('div', { class: 'kv' }, h('span', {}, k), h('span', { class: 'flex nw', style: 'justify-content:flex-end' }, h('span', {}, v), link('修改', () => go(s))))), sug.map((f) => h('div', { class: 'kv' }, h('span', {}, `建议　${f.label}`), h('span', {}, f.value, link('采用', () => redraw({ facts: D().facts.map((x) => (x.id === f.id ? { ...x, status: 'confirmed' } : x)) }))))), h('h3', {}, '接下来先拿到什么？'), chips([['text', '只要镜头提示词'], ['stills', '先看关键帧'], ['video', '继续制作视频']], d.output || 'stills', (v) => redraw({ output: v })), h('p', { class: 'dim small' }, `${{ text: '确认后直接给出每个镜头的提示词，可以复制到别的工具里用。', video: '确认后去选模型、看报价，再生成视频；关键帧可以以后再补。' }[d.output] || '确认后去分镜页，给每个镜头画关键帧，看过再决定做不做视频；要画哪几张、用几点，画之前会先说。'}${d.shots.length ? '确认这一步不扣点。' : `还没有分镜，确认时会先排出来${ai ? '，由文本模型来写，中转站按它的价格扣积分' : ''}。`}`)), h('div', { class: 'card' }, h('div', { class: 'flex' }, h('h2', {}, '完整创作要求'), h('span', { class: 'right' }, b.edited ? link('恢复自动整理', async () => { if (await confirm('换回自动整理的那一份？', '你在全文里改过的字会去掉，换成按现在的内容整理的。', '换回去', '留着我改的')) redraw({ brief: { ...D().brief, edited: false, text: '' } }) }) : link('编辑全文', () => redraw({ brief: { ...b, edited: true, text: dv.brief_auto } })), '　', link('复制', () => copy(dv.brief)))), b.edited ? h('textarea', { rows: 22, value: b.text, 'aria-label': '创作要求', oninput: (e) => save({ brief: { ...D().brief, text: e.target.value } }) }) : h('div', { class: 'pre' }, dv.brief.split('\n').map((x) => /^【.+】$/.test(x) ? h('h4', {}, x.slice(1, -1)) : x + '\n'))))], status: block.length ? `${block.length} 处需要先处理` : '确认后会存成一个版本', back: ['继续修改', () => go('story')], next: ['确认要求', () => next(D().output || 'stills'), block.length > 0] }
}
export async function copy(t) { try { await navigator.clipboard.writeText(t) } catch { const a = h('textarea', { value: t }); (document.querySelector('dialog[open]') || document.body).append(a); a.select(); document.execCommand('copy'); a.remove() } toast('已复制。') }
