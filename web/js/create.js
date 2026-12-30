// 创作：类型、呈现、画风、时长、故事、角色、场景、表演、台词、创作要求
import { G, h, api, get, post, save, flush, take, derive, render, toast, modal, confirm, btn, link, badge, banner, hollow, kv, chip, chips, card, opt, select, check, field, mic, img, src, thumb, tc, sec, secs, nid, clone, find, catName, kindName, pickImage, pickFile, upload, drawImage, ACCEPT, act, uuid, frame1, icon, ib, waiting, gated, only, jot, ownPic, showMark } from './core.js'
import * as studio from './studio.js'
import { drawBatch, pickVoice, pickSound, voiceList, hear, sure } from './kit.js'
import { $, LINES, moved, settle, refresh, lifted, fresh, putIn, ASK, ODD, lull, pin, stay, carry, speaking, dirty, without, nap, amend, along, relink, levelOf, levelCap, single } from './core.js'
import { monitor, dial, morph, strip, ruler, sceneLane, sceneBar, arc, lineTrack, stepper, shotPic, shotTag, shelf, tryOn, wave } from './deck.js'
import { toll, heap, longer, askpic, egs, tips2, spools, shapes, GEL, TERM, termOf, termImg, termPic, refer, hd, crown, prop, hues, hueOf, barOf, optic, small2, act2, pilled, keepit, beside } from './art.js'
import { rig, sky, reel, moves, way } from './fx.js'
const D = () => G.p.doc
const C = () => G.cat.catalog
const go = (s) => { location.hash = `#/p/${G.p.id}/${s}` }
const type = () => find(C().types, D().video_type) || { fields: [], checks: [], beats: [] }
/** 性格立场、人物变化、表演、动作运镜这些精修的步骤，大师版才有 */
const full = () => levelOf(D()) === 'master'
export const isAction = () => D().video_type === 'action'
// 有的词要再补一句才拍得准：运镜从哪到哪，夸张效果持续到什么时候
const SPAN = (p) => (/^cam\.(speed|follow|depth|orbit)\./.test(p.id) ? '从哪里到哪里' : p.id.startsWith('fx.exaggerate.') ? '持续到什么时候' : '')
const pickOf = (t) => ({ id: t.id, v: t.v, name: t.name, text: t.text })
/** 旁边还开着一个原地改的小框，就等它收了再画，不把它冲掉 */
const redraw = (patch) => { save(patch); $('main .fact.edit') ? refresh() : render() }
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
    if (!(await modal('重新排分镜？', h('div', {}, heap(d.shots.map((s) => s.still)), h('p', {}, '会按现在的故事重写镜头。现在这一版会自动存进“版本”，随时能换回来。'), kv('一直保留', '锁定的镜头、造型、场景图和台词'), (own > 0 || tab) && check(['保留我亲手改过的', [own > 0 && `${own} 个镜头`, tab && '分场表'].filter(Boolean).join('和')].join(''), true, (v) => (keep = v))), [['取消', false], ['重新排', true, 'p']]))) return false
  }
  const on = await llm(); let v; ui.planning = true
  try { v = await waiting(on ? '正在请文本模型按故事写分镜，一般要半分钟到一分钟…' : '正在排分镜…', post('/plans', { project_id: p.id, ai: on, fresh: !keep, scenes })) } finally { ui.planning = false }
  if (moved(p, '的分镜排好了', '。') || !(await settle(v))) return false
  if (v.note) toast(v.note, true)
  if (location.hash !== from) { refresh(); toast('分镜排好了。', false, ['去看看', () => go('shots')]); return false }
  if (to) { const n = D(); const say = () => v.note || toast(`分镜排好了：${n.scenes.length} 场、${n.shots.length} 个镜头。`, false, to === 'shots' ? null : ['先看分镜', () => go('shots')]); if (location.hash.endsWith(`/${to}`)) { refresh(); say() } else { addEventListener('hashchange', () => setTimeout(say), { once: true }) /* 换页会把带按钮的提示收掉，换好了再说 */; go(to) } } else { refresh(); const n = D(); if (!v.note) setTimeout(() => toast(`分镜排好了：${n.scenes.length} 场、${n.shots.length} 个镜头。`), 80) } return true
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
  // 短剧要定人物立场、接着上一集拍，动作短片要排招式和运镜：这些步骤在大师版里
  const up = (t) => levelOf(d) === 'plus' && ['drama', 'action'].includes(t.id)
  const set = async (id) => {
    if (id === d.video_type) return
    if (up({ id })) { if (!(await confirm(`${catName('types', id)}要用大师版`, '短剧要定人物立场、接着上一集拍，动作短片要排招式和运镜，这些步骤在大师版里。升上去以后已经填的都留着，不能直接降回来。', '升到大师版'))) return; return redraw({ level: 'master', video_type: id }) }
    const from = d.video_type, p = { video_type: id }
    // 换片种保留故事和素材；产品展示取消购买引导，也不强求人物
    if (from === 'commerce' && id === 'product') { const a = d.form.commerce || {}; p.form = { ...d.form, product: { product: a.product || '', must: a.demo || '', ...(d.form.product || {}) } }; toast('已保留商品资料，取消了购买引导。') }
    redraw(p)
  }
  return { title: '你想拍哪种视频？', head: [], body: [
    up({ id: d.video_type }) && banner(h('span', {}, `${catName('types', d.video_type)}要用大师版才能拍。`, link('升到大师版', () => redraw({ level: 'master' })), '，或者在下面换一种类型。'), true),
    shelf(h('div', { class: 'grid', role: 'radiogroup', 'aria-label': '影片类型' }, main.map((t) => card(up(t) ? { ...t, tag: '大师版' } : t, d.video_type === t.id, () => set(t.id)))), 'type'),
    h('div', { class: 'also', role: 'radiogroup', 'aria-label': '其他类型' }, more.map((t) => h('button', { type: 'button', role: 'radio', class: d.video_type === t.id ? 'on' : null, 'aria-checked': String(d.video_type === t.id), onclick: act(() => set(t.id)) }, icon({ talk: 'mic', action: 'bolt', docu: 'camera', custom: 'edit' }[t.id] || 'film', 17), t.name, up(t) && h('small', {}, '大师版')))),
    d.video_type === 'custom' && field('用一个词说说是什么片子', d.custom_type, (v) => save({ custom_type: v }), { ph: '例如：美食短片' })],
  status: d.video_type ? kindName(d, '自定义') : '先选一种类型', next: ['下一步：呈现', () => go('medium'), !d.video_type] }
}
const fits = (s, m) => find(C().styles, s)?.mediums.includes(m)
/** 中文后面接“2D”“3D”，中间空一格 */
const sp = (x) => (/^[A-Za-z0-9]/.test(x) ? ` ${x}` : x)
/** 换一种呈现方式。做过的东西要重新确认，先说清楚；返回换成了没有 */
const recast = async (id) => {
  const d = D(); if (id === d.medium) return true
  const p = { medium: id }, bad = d.style_id && !fits(d.style_id, id)
  const redo = [bad && '画风', d.actors.some((a) => a.looks.some((l) => l.asset)) && '造型', d.scenes.some((s) => s.place.asset) && '场景', d.shots.some((s) => s.still) && '分镜'].filter(Boolean), pid = G.p.id
  if (d.medium && redo.length && !(await confirm(`改成${sp(catName('mediums', id))}？`, h('div', {}, kv('保留', '影片类型、人物关系、故事和台词'), kv('需要重新确认', redo.join('、'), 'gold')), '确认改动'))) return false
  if (G.p?.id !== pid) return false
  if (bad) p.style_id = ''
  if (D().shots.length) p.shots = D().shots.map((s) => ({ ...s, still_ok: false }))
  redraw(p); return true
}
S.medium = () => {
  const d = D()
  const way = [['live', '真人'], ['2d', '2D'], ['3d', '3D'], ['sketch', '手绘']]
  return { title: `${kindName(d) || '影片'}想用哪种方式呈现？`, head: [], body: [
    shelf(h('div', { class: 'grid', role: 'radiogroup', 'aria-label': '呈现方式' }, C().mediums.map((t) => card(t, d.medium === t.id, () => recast(t.id)))), 'medium'),
    d.medium === 'mix' && h('div', { class: 'mix3' }, [['people', '人物', 'user', 'near'], ['scene', '场景', 'pin', 'far'], ['fx', '特效', 'spark', 'sky']].map(([k, t, ic, crop]) => h('section', {}, hd(t, ic, d.mix[k] || '还没选'), h('div', { class: 'mixr', 'data-crop': crop, role: 'radiogroup', 'aria-label': `${t}用哪种方式` }, way.map(([m, w]) => h('button', { type: 'button', role: 'radio', class: d.mix[k] === w ? 'on' : null, 'aria-checked': String(d.mix[k] === w), onclick: () => redraw({ mix: { ...d.mix, [k]: w } }) }, h('i', { 'aria-hidden': 'true', style: `--pic:url(${thumb(`lib:medium-${m}`, 640)})` }), h('b', {}, w)))))))],
  status: [kindName(d, '自定义'), catName('mediums', d.medium), !d.medium && '先选一种呈现方式'].filter(Boolean).join('　'), back: ['上一步', () => go('type')], next: ['下一步：画风', () => go('style'), !d.medium] }
}
S.style = () => {
  // 试画过的封面记在这台电脑上，刷新、改天再来都还在；那张图后来删掉了，就换回原来的
  const at = `yy_try_${G.p.id}`, keep = () => { try { localStorage.setItem(at, JSON.stringify(G.ui.tried)) } catch { /* 放不下就只留在这一页 */ } }
  if (!G.ui.tried) { try { G.ui.tried = JSON.parse(localStorage.getItem(at)) || {} } catch { G.ui.tried = {} } const ui = G.ui; for (const [k, v] of Object.entries(ui.tried)) Object.assign(new Image(), { onerror: () => { delete ui.tried[k]; if (G.ui === ui) { keep(); refresh() } }, src: thumb(v, 320) }) }
  const d = D(), all = G.ui.allStyles ?? !d.medium, tried = G.ui.tried, list = C().styles.filter((s) => (!s.off || s.id === d.style_id) && (all || s.mediums.includes(d.medium)))
  // 选定之前，拿自己的故事先画一张看看
  const trying = async () => { const s = find(C().styles, d.style_id), v = await drawImage({ type: 'style', style_id: s.id }, '', false, '好，就用这个画风'); if (v) { tried[s.id] = v; keep(); render() } }
  const set = async (s) => {
    if (d.medium && !s.mediums.includes(d.medium)) { const m = s.mediums[0]; if (!(await confirm(`“${s.name}”是${catName('mediums', m)}风格`, `要把呈现方式从${catName('mediums', d.medium)}改成${catName('mediums', m)}吗？影片类型、人物和故事都保留，造型、场景和分镜需要重新确认。`, `改为${catName('mediums', m)}`, '保留原选'))) return; return redraw({ medium: m, style_id: s.id, shots: d.shots.map((x) => ({ ...x, still_ok: false })) }) }
    redraw({ style_id: s.id })
  }
  return { title: d.medium || d.video_type ? `为${sp(`${d.medium === 'live' ? '真人' : catName('mediums', d.medium)}${kindName(d) || '影片'}`)}选一种主风格` : '选一种主风格', head: [select([['0', '适合当前形式', { ic: 'check', c: 'violet' }], ['1', '全部风格', { ic: 'grid', c: 'sand' }]], all ? '1' : '0', (v) => { G.ui.allStyles = v === '1'; render() }, 'sm', '筛选风格')], body: [
    shelf(h('div', { class: 'grid', role: 'radiogroup', 'aria-label': '画风' }, list.map((s) => card({ ...s, sub: s.words, img: tried[s.id] || s.img }, d.style_id === s.id, () => set(s)))), 'style'), !list.length && banner('这种呈现方式还没有专属画风，可以展开全部风格。')],
  status: d.style_id ? [kindName(d, '自定义'), catName('mediums', d.medium), catName('styles', d.style_id)].filter(Boolean).join('　') : '先选一种画风', back: ['上一步', () => go('medium')], more: d.style_id && ['用我的故事试画一张', trying], next: ['下一步：时长', () => go('length'), !d.style_id] }
}
/** 三种画幅怎么叫 */
export const SHAPE = { '16:9': '横屏', '9:16': '竖屏', '1:1': '方形' }
/** 用这部片自己的画面，看看换成另一种画幅以后裁掉多少；还没有画面就不放 */
export const cropped = (d, a) => { const u = ownPic(d); return u && h('div', { class: 'media', style: `aspect-ratio:${a.replace(':', '/')};max-height:44vh;margin:0 auto 14px` }, h('img', { src: u, alt: '裁切以后的样子', style: 'width:100%;height:100%;object-fit:cover;max-height:none' })) }
S.length = () => {
  const d = D(), cap = levelCap(levelOf(d)), lens = [...C().durations.filter((x) => x.ms <= cap), ...(cap === 120000 && !C().durations.some((x) => x.ms === cap) ? [{ ms: cap, name: '2 分钟' }] : [])], custom = G.ui.customLen || !lens.some((x) => x.ms === d.duration_ms)
  const setLen = async (ms) => {
    if (ms === d.duration_ms || !(ms >= 1000)) return
    const pid = G.p.id; if (d.shots.length && !(await confirm(`片长改成 ${sec(ms)} 秒？`, h('div', {}, longer(d.duration_ms, ms, (v) => `${sec(v)} 秒`), h('p', {}, `现在有 ${d.shots.length} 个镜头，改完要重新对齐时间。`), h('p', { class: 'dim small' }, '想两种长度都留着，先点“另存一份”：电脑上在左下角，手机上在右上角的菜单里。')), '修改片长'))) return render()
    if (G.p?.id !== pid) return // 等回答的时候人已经换到别的片子
    redraw({ duration_ms: ms })
  }
  const setAspect = async (a) => {
    if (a === d.aspect) return
    const n = d.timeline.filter((c) => c.asset).length, pid = G.p.id
    if ((d.shots.length || n) && !(await confirm(`改成${SHAPE[a]}？`, h('div', {}, cropped(d, a), await impact('aspect'), n > 0 && h('p', {}, `做好的 ${n} 段视频不用重做：铺满新画幅，多出来的边裁掉。想完整放进来、两边留黑，到“粗剪”里一段段改。`), h('p', { class: 'dim small' }, '各镜头的站位和字幕位置要重新核对。原来的图和视频都不会被改动。')), '确认改画幅'))) return
    if (G.p?.id !== pid) return
    morph(); const now = D(); redraw({ aspect: a, shots: now.shots.map((s) => ({ ...s, still_ok: false })), ...(n > 0 && { timeline: now.timeline.map((c) => ({ ...c, fill: true })) }) })
  }
  const pic = d.shots.find((s) => s.still)?.still || d.scenes[0]?.place.asset || 'lib:still-1', shots = d.shots.length
  /** 拨到这么长，大概要拍几镜。已经排好分镜的，说现在是几镜 */
  const about = (ms) => { if (d.one_take) return '一镜到底'; if (shots && ms === d.duration_ms) return `现在 ${shots} 镜，平均一镜 ${sec(ms / shots)} 秒`; const n = Math.max(1, Math.round(ms / 5000)); return `按一镜 5 秒左右算，大约 ${n} 镜` }
  const made = [['types', d.video_type, 'type', '类型'], ['mediums', d.medium, 'medium', '呈现'], ['styles', d.style_id, 'style', '画风']].map(([k, v, to, n]) => { const x = find(C()[k], v); return h('a', { href: `#/p/${G.p.id}/${to}`, 'aria-label': `${n}：${x?.name || '还没选'}，去修改` }, x?.img ? img(/^(\/|ast_|lib:)/.test(x.img) ? x.img : 'lib:' + x.img, '', '', 640) : h('span', { class: 'ph' }), h('b', {}, x?.name || '还没选'), h('small', {}, n)) })
  return { title: '影片打算做多长？', body: h('div', { class: 'g21' }, monitor(img(pic, ''), { cls: 'gauge', tag: `${SHAPE[d.aspect]}　${d.aspect}`, over: h('i', { class: 'corners', 'aria-hidden': 'true' }), under: dial(d.duration_ms, { cap, note: about, done: (ms) => { G.ui.customLen = false; return act(setLen)(ms) } }) }),
    h('div', { class: 'card' }, h('div', { class: 'made' }, made),
    d.duration_ms > cap && banner(h('span', {}, `进阶版最长 2 分钟，现在是 ${sec(d.duration_ms)} 秒。`, link('改成 2 分钟', () => setLen(cap)), '，或者', link('升到大师版', () => redraw({ level: 'master' })), '。'), true), hd('多长', 'timer', `${sec(d.duration_ms)} 秒`), spools(lens.map((x) => [x.ms, x.name]), custom ? 0 : d.duration_ms, (ms) => { G.ui.customLen = false; return setLen(ms) }, h('button', { type: 'button', role: 'radio', class: custom ? 'on' : null, 'aria-checked': String(!!custom), onclick: () => { G.ui.customLen = true; render() } }, h('i', { class: 'own2', 'aria-hidden': 'true' }, icon('edit', 17)), h('b', {}, '自定义'))),
    custom && h('div', { class: 'flex', style: 'margin-top:10px' }, ...(() => { const m = h('input', { type: 'number', min: 0, max: 60, value: Math.floor(d.duration_ms / 60000), 'aria-label': '分' }), s = h('input', { type: 'number', min: 0, max: 59.9, step: 0.5, value: (d.duration_ms % 60000) / 1000, 'aria-label': '秒' }), all = h('span', { class: 'dim' }, `合计 ${sec(d.duration_ms)} 秒`), ms = () => Math.round((+m.value * 60 + +s.value) * 1000)
      // 两格都填完、离开了才算数：先把“分”改成 0、还没轮到改“秒”，不催
      // 按回车弹出确认框时，输入框跟着失去焦点，又会来一次：正在问的时候不再问第二遍
      let asking = false; const done = act(async () => { if (asking) return; const v = ms(); if (!(v >= 1000)) { asking = true /* 重画会让框再失一次焦点，别又说一遍 */; toast('片长至少 1 秒。', true); return render() } if (v > cap) { asking = true; if (cap < 3600000) toast('进阶版最长 2 分钟，更长的片子要用大师版。', true, v <= 3600000 && ['升到大师版', () => { save({ level: 'master' }); return setLen(v) }]); else toast('最长 60 分钟。', true); return render() } asking = true; try { return await setLen(v) } finally { asking = false } })
      for (const x of [m, s]) { x.addEventListener('input', () => (all.textContent = `合计 ${sec(ms())} 秒`)); x.addEventListener('focusout', (e) => { if (![m, s].includes(e.relatedTarget)) done() }); x.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); done() } }) }
      return [m, '分', s, '秒', all] })()),
    hd('画幅', 'crop'), shapes(C().aspects, d.aspect, pic, setAspect),
      hd('镜头怎么接', 'film'), optic('镜头怎么接', [[false, '允许切镜', h('span', { class: 'cut3' }, [0, 1, 2].map((i) => small2(d.shots.filter((s) => s.still)[i * 2]?.still || ['lib:still-1', 'lib:still-3', 'lib:still-5'][i])))], [true, '一镜到底', [small2(pic, 'pan1'), h('u', { class: 'way1' })]]], !!d.one_take, (v) => redraw({ one_take: v })), h('p', { class: 'dim small', style: 'margin-top:9px' }, d.one_take ? '不会自动加切点，也不会改成多段生成。' : '模型支持时可以整段生成。'), full() && h('button', { type: 'button', class: 'tryrow', onclick: () => go('paste') }, h('i', { class: 'th2', 'aria-hidden': 'true', style: `--pic:url(${prop('paste')})` }), h('span', {}, h('b', {}, '已经有剧本或长提示词？'), h('small', {}, '整段贴进来，自动拆成人物、场景和台词')), icon('right', 16)))),
  status: [kindName(d, '自定义'), catName('mediums', d.medium), `${sec(d.duration_ms)} 秒`, SHAPE[d.aspect]].filter(Boolean).join('　'), back: ['上一步', () => go('style')], next: Object.keys(d.form[d.video_type] || {}).length ? afterStory() : ['下一步：故事', () => go('story')] }
}

/** 故事讲完之后去哪：产品片不需要人物 */
const afterStory = () => type().nopeople ? [`下一步：${type().next}`, () => go('ending')] : ['下一步：角色', () => go('people')]

/** 采用助手的建议：对得上故事主线的，直接写进那一格 */
function adoptFact(x) { const k = { 低点: 'low', 转折: 'turn', 结局: 'ending', 冲突: 'obstacle' }[x.label], d = D(), p = { facts: d.facts.map((y) => (y.id === x.id ? { ...y, status: 'confirmed' } : y)) }; if (d.video_type === 'film' && k) { p.story = { ...d.story, [k]: x.value }; if (k === 'ending') { p.story.ending_title = ''; p.form = { ...d.form, film: { ...d.form.film, ending: x.value } } } p.facts = d.facts.filter((y) => y.id !== x.id) } redraw(p) }
/** 短剧接上一集：带来人物、造型和场景 */
async function follow() {
  await flush(); const l = (await get('/projects')).filter((p) => p.id !== G.p.id && p.type === '短剧'), w = { actors: true, places: true, prev: D().prev || l[0]?.id }
  if (!l.length) return modal('还没有别的短剧', h('p', {}, '先做好第一集，再新建一部短剧，就能在这里选它当上一集。'))
  const box = h('div', { class: 'g4' }), draw = () => box.replaceChildren(...l.map((p) => card({ img: p.cover || 'type-drama', name: p.title, sub: `${sec(p.duration_ms)} 秒，${p.shots} 镜` }, p.id === w.prev, () => { w.prev = p.id; draw() }))); draw()
  if (!(await modal('接着哪一集拍？', h('div', {}, box, hd('带过来的内容', 'layers'), check('人物、造型和道具', true, (v) => (w.actors = v)), check('上一集最后的场景', true, (v) => (w.places = v)), h('p', { class: 'dim small' }, '上一集的结尾会填进“上一集结尾”。已经填好的同名人物不会重复。')), [['取消', false], ['带过来', true, 'p']], true))) return
  const id = G.p.id, v = await post(`/projects/${id}/follow`, w); if (G.p?.id !== id) return; take(v); render(); toast('上一集的内容带过来了，可以接着写这一集。')
}
/** 片种交付物：话术、清单、提纲……自动整理一份，可以改、可以请文本模型写。
 *  bare：开在对话框里（对话框已经有标题）。写好或恢复以后这张卡自己重画：开在对话框里时，页面重画够不着它 */
/** 交付物的图文版：【标题】一段，“1. 时间　内容”配那一镜的画面，“□”是要核对的，“名目：内容”名目加重 */
const leaves = (t) => {
  const d = D(); return h('div', { class: 'lrows' }, t.split('\n').map((x) => x.trim()).filter(Boolean).map((x) => {
    const hd1 = x.match(/^【(.+)】$/); if (hd1) { const [ic, c] = docOf(hd1[1]); return h('h3', { class: 'hd', style: `--gel:${GEL[c]}` }, icon(ic, 17), h('span', {}, hd1[1])) }
    const n = x.match(/^(\d+)[.、]\s*(.+)$/), at = n && n[2].match(/^(\d\d:\d\d–\d\d:\d\d)\s+(.+)$/), s = at && d.shots[n[1] - 1]; if (s) { const [what, ...how] = at[2].split('　'); return h('div', { class: 'lrow' }, s.still ? small2(s.still) : h('i', { class: 'blank' }), h('div', {}, h('small', {}, h('b', {}, n[1].padStart(2, '0')), at[1]), h('p', {}, what), how.length > 0 && h('p', { class: 'dim' }, how.join('　')))) }
    const todo = x.match(/^□\s*(.+)$/); if (todo) return h('div', { class: 'lrow tick' }, h('i', { 'aria-hidden': 'true' }), h('p', {}, todo[1]))
    const m = (n ? n[2] : x).match(/^([^：；，。]{1,9})：(.+)$/s), body = m ? h('p', {}, h('b', {}, m[1]), m[2]) : h('p', {}, n ? n[2] : x); return n ? h('div', { class: 'lrow num' }, h('i', { 'aria-hidden': 'true' }, n[1]), body) : body
  })) }
function sheetCard(dv, bare) {
  const t = type(), say = ['commerce', 'visit', 'bio', 'docu', 'product'].includes(t.id), card = h('div', { class: 'card' }); let sheet = dv.sheet
  const put = async (v) => { redraw({ sheets: { ...D().sheets, [t.id]: v } }); sheet = v || (await derive()).sheet; draw() }, has = (d) => d.sheets?.[t.id] || ''
  const draw = () => {
    const d = D(), back = link('恢复自动整理', () => put('')); back.hidden = !d.sheets?.[t.id]
    const open = !!G.ui.sheetEdit, box = h('textarea', { rows: 12, class: 'paper', value: sheet, 'aria-label': t.deliver, oninput: (e) => { save({ sheets: { ...D().sheets, [t.id]: e.target.value } }); sheet = e.target.value; back.hidden = !e.target.value } })
    card.replaceChildren(...h('div', {}, bare ? d.shots.some((s) => s.still) && heap(d.shots.map((s) => s.still), 9) : crown('brief', t.deliver, `按${beside('左边')}写的自动整理`), h('div', { class: 'flex' }, h('span', { class: 'right' }, back, link([icon(open ? 'check' : 'edit', 15), open ? '改好了' : '改几个字'], () => { G.ui.sheetEdit = !open; draw(); if (!open) card.querySelector('.paper')?.focus() }))), h('div', { style: 'margin:8px 0 14px' }, open ? box : leaves(sheet)), h('div', { class: 'flex' }, btn('请文本模型写', async () => { if (!(await llm())) return modal('还没有文本模型', h('p', {}, G.me.admin ? ['在 ', h('a', { href: '#/settings' }, '设置'), ' 里选好文本模型后，这里就能一键写出。现在可以直接在上面改。'] : '请联系客服。现在可以直接在上面改。')); if (has(D()) && !(await confirm('重新写一份？', '你改过的这一份会被替换。', '重新写'))) return; await flush(); if (await write('sheet', t.deliver, '正在写，一般不到一分钟…', has, (d, x) => ({ sheets: { ...d.sheets, [t.id]: x } }))) { sheet = has(D()); draw(); toast('写好了。'); refresh() } }, 's'), act2('copy', '复制', () => copy(box.value)), act2('down', '下载', () => { const a = h('a', { href: URL.createObjectURL(new Blob([box.value], { type: 'text/plain' })), download: `${d.title}-${t.deliver}.txt` }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000) }), say && act2('quote', '挑几句当旁白', () => toLines(box.value)))).childNodes)
  }
  /** 左边改了字：没有亲手改过这一份、也没有正在改的，照新的重写 */
  card.again = (v) => { if (!has(D()) && !G.ui.sheetEdit && v.sheet !== sheet) { sheet = v.sheet; draw() } }
  draw(); return card
}
/** 从交付物里挑句子放进台词，交给旁白念 */
async function toLines(t) {
  let v = t.split('\n').map((x) => x.replace(/^\s*(□|[-·]|\d+[.、])\s*/, '').trim()).filter((x) => x && !/^【.*】$/.test(x) && !/待补|待核对/.test(x)).join('\n')
  if ((await modal('哪几句要念出来？', h('div', {}, h('p', { class: 'dim' }, '每行一句，删掉不要的。会排在没有人说话的时间里，交给旁白念。'), field('', v, (x) => (v = x), { area: 1, rows: 9 })), [['取消', false], ['放进台词', true, 'p']], false, false, ((was) => () => v !== was)(v))) !== true) return
  const rows = v.split('\n').map((x) => x.trim()).filter(Boolean); if (!rows.length) return; const d = D(), n = [...d.lines], at = free(d, rows.map(long))
  rows.forEach((x, i) => n.push({ id: nid(n, 'D'), actor_id: 'narrator', text: x, start_ms: at[i][0], end_ms: at[i][1], lang: '', tone: '自然', speed: 'natural', locked: true, audio: '', audio_ms: 0, audio_for: '' })); redraw({ lines: n, language: { ...d.language, narrator: 'on' } }); toast(`${rows.length} 句已放进台词。`, false, ['去看看', () => go('lines')])
}
/** 不靠“故事起伏”的片种：按自己的段落来写，旁边是交付物 */
function outline(dv) {
  const d = D(), t = type(), f = d.form[t.id] || {}, talk = t.id === 'talk', seen = new Set()
  const beats = t.beats.filter(([, k]) => { const x = t.fields.find((y) => y.k === k); return (!x?.when || checked(x.when)) && !seen.has(k) && seen.add(k) }), all = beats.reduce((n, b) => n + b[2], 0)
  const side = sheetCard(dv); let hush = 0
  const set = (k, v) => { const form = clone(D().form); (form[t.id] ||= {})[k] = v; save({ form }); clearTimeout(hush); hush = setTimeout(async () => { const p = G.p, v = await derive().catch(() => null); if (v && G.p === p && side.isConnected) side.again(v) }, 900) /* 右边那份交付物是照这几栏整理的，停笔就跟着变，左边正在打的字不动 */ }, extra = asks().filter((x) => !beats.some((b) => b[1] === x.k))
  /** 一段一张卡：这一段要占几秒、摆着这一段的那样东西 */
  const F = (x, l, hint, tall) => { const q = quizOf(x.k), box = h('textarea', { rows: 1, value: f[x.k] || '', placeholder: x.ph || '写一两句', 'aria-label': l, oninput: (e) => { set(x.k, e.target.value); e.target.closest('.askcard').classList.toggle('full', !!e.target.value.trim()) } }); return h('label', { class: `askcard${f[x.k] ? ' full' : ''}${tall ? ' tall2' : ''}`, 'data-k': x.k, style: `--c:${q.c};--pic:url(${q.pic})` }, h('span', {}, icon(q.ic, 17), l, hint && h('small', {}, hint)), box, micro(box)) }
  const n = [...(f.script || '')].filter((c) => /[\p{L}\p{N}]/u.test(c)).length, spoken = Math.round(n / 4 + ((f.script || '').match(/[。！？!?]/g) || []).length * 0.7), secs1 = (w) => Math.max(1, Math.round((d.duration_ms / 1000) * w / all)), face0 = d.shots.find((s) => s.still)?.still || d.actors[0]?.looks.find((l) => l.asset)?.asset || 'lib:actor-linchuan'
  const now = (d = D()) => d.form[t.id] || {}, said = (d) => now(d).script || ''
  const draft = async () => { if (!(await llm())) return toast('还没有选用文本模型，可以自己写或粘贴稿子。', true); if (!now().topic && !now().script) return toast('先写一句这一条讲什么。', true); if (now().script && !(await confirm('重写口播稿？', '现在的稿子会被替换。', '重写'))) return; await flush(); if (await write('script', '口播稿', '正在写口播稿…', said, (d, x) => ({ form: { ...d.form, [t.id]: { ...d.form[t.id], script: x } } }))) { document.querySelector('main .outline') ? render() : refresh(); toast('稿子写好了。') } }
  return { title: `这支${kindName(d) || '片子'}按什么顺序拍？`, head: [badge(`${sec(d.duration_ms)} 秒`), gated(d.prev ? '换一部上一集' : '接着上一集拍', t.id !== 'drama' && '只有“短剧”能接着上一集拍，先在“类型”里选短剧。', follow, 's')], body: h('div', { class: 'g2' }, h('div', { class: 'card outline' }, !talk && beats.length > 1 && h('div', { class: 'beatbar' }, beats.map(([name, k, w], i) => h('button', { type: 'button', style: `flex-grow:${w};--c:${quizOf(k).c}`, class: f[k] ? 'full' : null, title: `${name}，点一下去写`, onclick: () => { const e = document.querySelector(`.outline .askcard[data-k="${k}"] textarea`); e?.focus({ preventScroll: true }); e?.scrollIntoView({ block: 'center', behavior: 'smooth' }) } }, h('span', { class: 'bb' }, h('i', { 'aria-hidden': 'true' }, icon(quizOf(k).ic, 17)), h('b', {}, `${secs1(w)}″`)), h('span', { class: 'bn' }, name)))),
      talk ? [h('div', { class: 'askwall' }, extra.map((x) => F(x, x.l, x.opt && '可跳过')), (() => { const x = t.fields.find((x) => x.k === 'script'), e = F(x, '口播原稿', n ? `${n} 个字，念完大约 ${spoken} 秒` : '一字不改地念', true); e.classList.add('wide3'); return e })()),
        h('div', { class: 'readbar', 'aria-hidden': 'true', style: `--v:${Math.min(1, spoken / Math.max(1, d.duration_ms / 1000)).toFixed(3)}`, 'data-over': spoken > d.duration_ms / 1000 ? '1' : null }, h('i'), h('span', {}, '念稿'), h('span', {}, `片长 ${sec(d.duration_ms)} 秒`)), h('div', { class: 'flex', style: 'margin-top:14px' }, act2('wand', '请文本模型写稿', draft)), t.radio && [hd('机位', 'camera'), h('div', { style: 'max-width:420px' }, optic('机位', t.radio.options.map((o, i) => [o, o, i ? [small2(face0, 'push1'), h('u', { class: 'push2' })] : small2(face0)]), f[t.radio.k] || t.radio.options[0], (v) => { set(t.radio.k, v); render() }))]]
        : h('div', { class: 'askwall', 'data-n': beats.length + extra.length }, beats.map(([name, k, w]) => { const x = t.fields.find((y) => y.k === k); return x && F(x, name === x.l ? name : `${name}：${x.l}`, `约 ${secs1(w)} 秒`) }), extra.map((x) => F(x, x.l, x.opt && '可跳过')))), side),
    status: talk ? '稿子会一句句变成台词、字幕和配音' : '没填的段落不会替你编', back: ['上一步', () => go(t.nopeople ? 'story' : 'people')], next: [d.shots.length ? '重新排分镜' : '排出分镜', () => replan({ to: d.duration_ms > 60000 ? 'scenes' : 'place' })], more: d.shots.length > 0 && ['分镜不动，下一步', () => go('place')] }
}

// ---------- 故事：对话 + 表单 ----------
/** 产品图：单独放着，不占场景图的位置。拍到产品的镜头都带上它 */
/** 故事里问的每一件事：图标、打哪种色纸、旁边摆哪样实物 */
const QUIZ = {
  moment: ['heart', 'amber', 'ask-goal'], goal: ['target', 'teal', 'ask-turn'], obstacle: ['wall', 'red', 'ask-wall'], ending: ['flag', 'orange', 'ask-end'],
  last_end: ['chain', 'sand', 'reels'], conflict: ['bolt', 'red', 'ask-wall'], twist: ['fork', 'teal', 'ask-turn'], hook: ['eye', 'orange', 'ask-end'], ad: ['bag', 'amber', 'lib:type-product'],
  product: ['bag', 'amber', 'lib:type-product'], audience: ['users', 'rose', 'chair'], demo: ['hand', 'blue', 'camera'], proof: ['shield', 'teal', 'sheet'], cta: ['ticket', 'red', 'ticket'],
  shop: ['pin', 'orange', 'ask-end'], follow: ['walk', 'violet', 'dolly'], signature: ['star', 'amber', 'ask-goal'], price: ['ticket', 'red', 'ticket'],
  must: ['frames', 'teal', 'wall'], steps: ['hand', 'violet', 'splice'], locked: ['key', 'red', 'ask-wall'],
  era: ['timer', 'amber', 'watch'], keep: ['heart', 'red', 'thread'], turning: ['fork', 'teal', 'ask-turn'], today: ['sun', 'orange', 'ask-end'],
  topic: ['quote', 'green', 'mic'], script: ['page', 'sand', 'paste'], first: ['bolt', 'violet', 'dolly'], turn: ['fork', 'teal', 'ask-turn'], final: ['target', 'red', 'ask-wall'],
  subject: ['user', 'amber', 'ask-goal'], question: ['search', 'teal', 'ask-turn'], evidence: ['folder', 'sand', 'paste'], end: ['flag', 'orange', 'ask-end'], idea: ['pen', 'amber', 'story'],
}
const quizOf = (k) => { const [ic, c, pic] = QUIZ[k] || ['pen', 'amber', 'story']; return { ic, c: GEL[c], pic: pic.startsWith('lib:') ? thumb(pic) : prop(pic) } }
/** 说话输入，只剩一个话筒 */
const micro = (box) => { const m = mic(box, ''); m.classList.add('ib'); return m }
/** 聊天里记下的几样：是什么、什么颜色；地点、天气、时间有现成的画面就放画面，人物放脸 */
const NOTE = { 人物: ['users', 'red'], 地点: ['pin', 'teal'], 天气: ['rain', 'blue'], 时间: ['sun', 'amber'], 冲突: ['bolt', 'red'], 低点: ['cloud', 'blue'], 转折: ['fork', 'teal'], 结局: ['flag', 'orange'], 主题: ['heart', 'rose'], 语言: ['quote', 'green'], 道具: ['bag', 'violet'], 声音: ['ear', 'green'] }
const noteOf = (l, v = '') => {
  const d = D(), [ic, c] = NOTE[l] || ['spark', 'sand'], env = ['天气', '时间'].includes(l) && G.cat.terms.find((x) => x.group === 'env' && (x.name === v || x.aliases.some((a) => a && v.includes(a)) || v.includes(x.name)))
  const pics = l === '人物' ? d.actors.filter((a) => face(a) && (v.includes(a.name) || v.includes(a.relation) || (v.includes('我') && a.id === d.actors[0]?.id))).map(face) : l === '地点' ? [d.scenes[0]?.place.asset] : []
  return { ic, c: GEL[c], pics: pics.filter(Boolean), src: env ? termPic(env) : '' }
}
/** 各类片子要做到的几样：每样一个图标一种颜色，点亮就算数。one：只能选一样 */
const WANT = { 复用角色: ['users', 'red'], 沿用场景: ['pin', 'teal'], 带货植入: ['bag', 'orange'], 实际演示: ['hand', 'amber'], 引导看详情: ['search', 'blue'], 门头: ['door', 'orange'], 后厨: ['flask', 'red'], 试吃: ['smile', 'green'], 锁定颜色: ['palette', 'violet'], 保持比例: ['scale', 'teal'], 直视镜头: ['eye', 'rose'], 自然手势: ['hand', 'amber'], 保留现场声: ['ear', 'green'], 只按事实: ['page', 'blue'], 允许改编: ['wand', 'violet'], 允许情景再现: ['film', 'orange'], 固定机位: ['camera', 'blue'], 轻微推进: ['curve', 'violet'] }
const wants = (l, now, f, one) => h('div', { class: 'musts', role: one ? 'radiogroup' : 'group' }, l.map((t) => { const has = one ? [now] : now || [], on = has.includes(t), [ic, c] = WANT[t] || ['check', 'sand']; return h('button', { type: 'button', class: on ? 'on' : null, style: `--c:${GEL[c]}`, ...(one ? { role: 'radio', 'aria-checked': String(on) } : { 'aria-pressed': String(on) }), onclick: act(() => f(one ? t : on ? has.filter((x) => x !== t) : [...has, t])) }, h('i', { 'aria-hidden': 'true' }, icon(ic, 18)), t) }))
/** 一条记下的内容：左边一张小画面，右边写着是什么。点一下就在原地改：回车或点到别处就存上，Esc 不改。
 *  said：原话；long：能写好几行；ph：还没写时的提示；none：还没说到；drop：删掉这一条；over：没改就关上以后做什么；look：小画面放什么 */
const fact = (l, v, save, { said, long, ph, none, drop, over, look = {} } = {}) => {
  const see = () => h('i', { class: `fp${look.pics?.length > 1 ? ' duo' : ''}`, 'aria-hidden': 'true' }, look.src ? h('img', { src: look.src, alt: '' }) : look.pics?.length ? look.pics.slice(0, 2).map((x) => img(x, '', '', 320)) : icon(look.ic || 'spark', 18)), tint = `--c:${look.c || GEL.sand}`
  const was = none ? '' : v, row = h('button', { type: 'button', class: `fact${none ? ' none' : ''}`, style: tint, title: said ? `原话：${said}` : null, 'aria-label': `${l}：${v}，点一下就能改`, onclick: () => open() }, see(), h('span', {}, h('small', {}, l), h('b', {}, v)), icon('edit', 14))
  const open = () => {
    const box = h(long ? 'textarea' : 'input', { ...(long ? { rows: 2 } : { type: 'text' }), value: was, placeholder: ph || '', 'aria-label': l }), edit = h('div', { class: 'fact edit', style: tint }, see(), h('div', {}, h('small', {}, l), box, said && h('small', { class: 'quoted' }, `原话：${said}`)), h('div', {}, long && micro(box), drop && ib('trash', `删掉“${l}”`, () => { shut(false); drop() }))); let done = false
    const shut = (keep, back) => { if (done) return; done = true; const x = box.value.trim(); edit.replaceWith(row); if (back) row.focus({ preventScroll: true }); if (keep && x !== was) { if (x) { row.classList.remove('none'); row.querySelector('b').textContent = x } save(x) } else over?.() }
    box.addEventListener('keydown', (e) => { if (e.isComposing) return; if (e.key === 'Enter' && !(long && e.shiftKey)) { e.preventDefault(); shut(true, true) } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); shut(false, true) } })
    // 点到别处就算改完；弹了框（第一次用麦克风要问一句）、正在听他说话的时候先不收
    edit.addEventListener('focusout', (e) => { if (!edit.contains(e.relatedTarget) && document.hasFocus() && !document.querySelector('dialog[open]') && !edit.querySelector('.pulse')) lifted(() => shut(true)) })
    row.replaceWith(edit); box.focus({ preventScroll: true }); box.select()
  }
  return row
}
const goods = (t, d) => ['commerce', 'product'].includes(t.id) && [hd('产品图', 'bag', '拍到产品的镜头都照着它'), h('div', { class: 'flex' }, d.goods && img(d.goods, '产品图', 'thumb'), btn(d.goods ? '换一张' : '上传产品图', async () => { const v = await upload('image', await pickFile(ACCEPT.image)); if (v) redraw({ goods: v.id }) }, 's'), d.goods && link('去掉', () => redraw({ goods: '' })))]
/** 故事里写到、角色里还没有的人 */
const absent = (d) => (d.facts.find((x) => x.label === '人物' && x.status !== 'rejected')?.value || '').split(/[、和,，]/).map((x) => x.trim()).filter((x) => x && x !== '我' && !d.actors.some((a) => a.relation === x || [a.name, ...(a.alias || [])].some((n) => n && (n.includes(x) || x.includes(n)))))
S.story = () => {
  const d = D(), t = type(), f = d.form[t.id] || {}
  // 用表单填过、对话里还没开口的片子，再打开时接着用表单（不然对话区像什么都没说过）
  const mode = (G.ui.storyForm ?? (Object.keys(f).length > 0 && !d.chat.some((m) => m.role === 'user'))) ? 'form' : 'chat'
  if (!t.id) return { title: '先选影片类型', body: hollow('选好类型后，助手才知道该问什么。'), next: ['去选类型', () => go('type')] }
  // 刷新得太快、没等到回应的那句，其实已经送到了：不再放回框里，免得又发一遍
  const left = () => { const x = jot('chat'); if (!x && d.ask && !d.chat.some((m) => m.role === 'user')) return d.ask /* 从新手版升上来的：写过的提示词先放进输入框，回车就是故事的第一句 */; if (!x || !d.chat.slice(-3).some((m) => m.role === 'user' && m.text?.trim() === x.trim())) return x; jot('chat', ''); return '' }
  const ui = G.ui, p = G.p, asked = () => [...D().chat].reverse().find((m) => m.role === 'ai'), box = ui.box = h('textarea', { rows: 2, 'aria-label': '回答', placeholder: '想到什么就说什么，回车发送', value: ui.draft ??= left(), oninput: (e) => keep(e.target.value) }), keep = (t) => { ui.draft = t; jot('chat', t, p.id) }
  // 开场的问题只自己取一次。没取到就停在那里（mute 是原因），点了再试：不然一失败就重画，一重画又去取
  const here = () => G.ui === ui && G.p?.id === p.id // 等的这会儿人可能已经回了首页，那就不画了
  const hello = () => { ui.opening = true; ui.mute = ''; flush().then(() => post('/chat', { project_id: p.id, open: true })).then(settle).then(() => { if (here() && !D().chat.length) ui.mute = '没有收到回应。' }).catch((e) => { ui.mute = e.net ? '没有连上网站。' : e.message }).finally(() => { ui.opening = false; if (here()) { ui.talk(); refresh() } }) }
  if (!d.chat.length && mode === 'chat' && !ui.opening && !ui.mute) hello()
  // 先把用户的话显示出来，再等回应；等的时候不重复发送。等的这会儿接着打的字都留着；没送到的，把那句话放回框里
  const say = async (text, skip, typed) => {
    if (ui.saying) return; ui.saying = { text }; ui.talk()
    try { await flush(); const last = asked(), v = await post('/chat', { project_id: p.id, text, key: last && !['done', 'paste'].includes(last.key) ? last.key : '', skip: !!skip }); await settle(v) } catch (e) { if (typed) { keep([text, ui.draft].filter(Boolean).join('\n')); ui.box.value = ui.draft } throw e } finally { ui.saying = null; if (here()) { ui.talk(); fresh(true) /* 对话和右边那一栏已经是最新的样子：接着改哪一条，都是看着新内容改的，不用问 */; refresh() } }
  }
  const send = () => { const x = box.value.trim(); if (!x || ui.saying) return; box.value = ''; keep(''); return say(x, false, true) }
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); act(send)() } })
  const set = (k, v) => { const form = clone(D().form); (form[t.id] ||= {})[k] = v; const p = { form }; if (t.id === 'film' && ['goal', 'obstacle', 'moment', 'ending'].includes(k)) p.story = { ...D().story, [k]: v }; save(p); noted() }
  /** 删掉记下的一条，后悔了能放回去 */
  const lose = (x) => { redraw({ facts: D().facts.filter((y) => y.id !== x.id) }); toast(`“${x.label}：${x.value}”删掉了。`, false, ['撤销', () => { if (!find(D().facts, x.id)) redraw({ facts: [...D().facts, x] }) }]) }
  // 右边“已记下的内容”：表单里每填一格就跟着重画（只画这张卡，正在打字的输入框不动）
  let owed = false; const later = () => owed && noted(), facts = h('div', { class: 'card' }), noted = () => {
    if (facts.querySelector('.edit')) return void (owed = true) /* 正在这里改一条：先欠着，等他改完再画 */
    owed = false; const d = D(), f = d.form[t.id] || {}, maybe = d.facts.filter((x) => x.status === 'suggested'), sure = d.facts.filter((x) => x.status === 'confirmed'), said = asks().filter((x) => f[x.k]), n = sure.length + said.length, all = asks().length
    facts.replaceChildren(...h('div', {}, crown('story', n ? `记下了 ${n} 件事` : '从一句话开始', `写完会得到${t.deliver}`),
      mode === 'chat' && [hd('故事', 'pen', `${said.length} / ${all}`), h('div', { class: 'facts' }, asks().map((x) => fact(x.l, f[x.k] || '还没说到', (v) => { set(x.k, v); $('main .fact.edit') ? refresh() : render() }, { long: true, ph: x.ph || x.q, none: !f[x.k], over: later, look: { ...quizOf(x.k), src: quizOf(x.k).pic } })))],
      hd('听出来的', 'ear', sure.length ? '点一下就能改' : ''), !sure.length && h('p', { class: 'dim small' }, '人物、地点和天气会从你的话里整理到这里。'), h('div', { class: 'facts' }, sure.map((x) => fact(x.label, x.value, (v) => { if (!find(D().facts, x.id)) return; if (!v) return lose(x); redraw({ facts: D().facts.map((y) => (y.id === x.id ? { ...y, value: v } : y)) }); const l = x.label === '人物' && D().actors.length ? absent(D()) : []; if (l.length) toast(`角色里还没有“${l.join('”“')}”。`, false, ['去添加', () => go('people')]) }, { said: x.quote, drop: () => lose(x), over: later, look: noteOf(x.label, x.value) }))),
      maybe.length > 0 && [hd('助手的建议', 'spark', '采用后才写进影片'), h('div', { class: 'facts' }, maybe.map((x) => h('div', { class: 'fact maybe', style: `--c:${noteOf(x.label, x.value).c}` }, h('i', { class: 'fp', 'aria-hidden': 'true' }, icon(noteOf(x.label).ic, 18)), h('span', {}, h('small', {}, x.label), h('b', {}, x.value)), h('span', { class: 'acts' }, ib('check', '采用', () => adoptFact(x)), ib('x', '不要', () => redraw({ facts: D().facts.map((y) => (y.id === x.id ? { ...y, status: 'rejected' } : y)) }))))))],
      goods(t, d), t.id === 'drama' && h('div', { style: 'margin-top:14px' }, btn(d.prev ? '换一部上一集' : '接着上一集拍', follow, 's'))).childNodes)
  }
  const log = h('div', { class: 'chatlog' }), more = h('div', { class: 'picks' }), pass = link('先跳过', () => say('', true)), look = [['still-6'], ['act-cloud', '0 50%'], ['scene-neon']]; let asking = '', back = h('i', { class: 'askpic', 'aria-hidden': 'true' })
  const ideas = h('div', { class: 'ideas' }, h('p', { class: 'dim' }, '不知道怎么开口，可以先点一句'), h('div', {}, LINES.slice(0, 3).map((x, i) => h('button', { type: 'button', class: 'idea', onclick: () => { keep(x); box.value = x; box.dispatchEvent(new Event('input')); box.focus() } }, ((p) => { p.style.objectPosition = look[i][1] || ''; return p })(img('lib:' + look[i][0], '', '', 640)), h('span', {}, x)))))
  // 对话这一块自己会重画：回答到了马上看得见，输入框不动，光标和正在打的字都在
  ui.talk = () => {
    const l = D().chat, last = asked(), wait = ui.saying || ui.opening, on = last && !wait && !['done', 'paste'].includes(last.key)
    // 问到哪一件事，后面就亮出哪一样东西
    const k = on ? last.key : ''; if (k && k !== asking) { asking = k; const q = quizOf(k), n = h('i', { class: 'askpic', 'aria-hidden': 'true', style: `--pic:url(${q.pic})` }); back.replaceWith(n); back = n; back.parentElement?.style.setProperty('--gel', q.c) }
    // 还没开口：问题放在正中，底下摆几句现成的想法，点一下填进输入框。开口以后，答过的收成一行行记录，正在问的那句总是最大
    const said = l.some((m) => m.role === 'user') || !!ui.saying?.text, big = (m) => m.role === 'ai' && !wait && m === l.at(-1)
    log.parentElement?.classList.toggle('fresh', !said); ideas.hidden = said || !!wait
    log.replaceChildren(...[...l.map((m) => h('div', { class: `msg ${m.role}${big(m) ? ` now${m.text.length > 34 ? ' long' : ''}` : ''}` }, m.text)), ui.saying?.text && h('div', { class: 'msg user' }, ui.saying.text), !l.length && !wait && ui.mute && h('p', { class: 'dim small' }, `助手的第一个问题没有取到：${ui.mute}可以直接说你想拍什么，也可以`, link('再试一次', () => { hello(); ui.talk() }), '。'), wait && h('div', { class: 'msg wait', role: 'status', 'aria-label': '正在回应' }, h('i', { class: 'pulse' }))].filter(Boolean)); log.scrollTop = 1e9
    more.replaceChildren(...[on && last.options?.length > 0 && !last.picked && h('div', { class: 'chips' }, last.options.map((o) => btn(o, () => say(o), 's'))), !wait && full() && last?.key === 'paste' && btn('去核对长文', () => { ui.paste = D().chat.filter((m) => m.role === 'user').at(-1)?.text; go('paste') }, 's')].filter(Boolean)); pass.hidden = !on; noted()
  }
  const chat = h('div', { class: 'card talk' }, back, log, more, h('div', { class: 'composer' }, box, h('div', { class: 'flex' }, mic(box), full() && link('粘贴长文', () => go('paste')), pass, h('span', { class: 'right' }), h('button', { type: 'button', class: 'btn p send', 'aria-label': '发送', title: '发送（回车）', onclick: act(send) }, icon('up', 17), h('span', { class: 'sr' }, '发送')))), ideas)
  ui.talk()
  // 用表单填：一个问题一张大卡，后面摆着这一问的那样东西，直接写在上面
  const form = h('div', { class: 'card' }, h('div', { class: 'askwall', 'data-n': asks().length }, asks().map((x) => { const q = quizOf(x.k), box = h('textarea', { rows: 1, value: f[x.k] || '', placeholder: x.ph || '写一两句', 'aria-label': x.q, oninput: (e) => { set(x.k, e.target.value); e.target.closest('.askcard').classList.toggle('full', !!e.target.value.trim()) } }); return h('label', { class: `askcard${f[x.k] ? ' full' : ''}`, style: `--c:${q.c};--pic:url(${q.pic})` }, h('span', {}, icon(q.ic, 17), x.q, x.opt && h('small', {}, '可跳过')), box, micro(box)) })), t.checks.length > 0 && [hd('要做到', 'check', '可多选'), wants(t.checks, d.checks[t.id], (v) => { const more = v.length > (D().checks[t.id] || []).length; redraw({ checks: { ...D().checks, [t.id]: v } }); if (t.id === 'drama' && !D().prev && more && ['复用角色', '沿用场景'].includes(v.at(-1))) return follow() })], t.radio && [hd('方式', 'scale'), wants(t.radio.options, f[t.radio.k], (v) => { set(t.radio.k, v); render() }, true)])
  return { title: t.ask, head: [badge(`${t.name}　${sec(d.duration_ms)} 秒`), link(mode === 'chat' ? [icon('frames', 15), '改用表单填写'] : [icon('quote', 15), '改用对话'], () => { G.ui.storyForm = mode === 'chat'; render() })], body: h('div', { class: 'g21' }, mode === 'chat' ? chat : d.shots.length ? h('div', { class: 'script' }, form, h('div', { class: 'deck stick' }, strip(d.shots, { lit: () => true, pick: () => go('shots') }))) : form, facts), back: ['上一步', () => go('length')], next: !d.medium ? ['下一步：呈现', () => go('medium')] : !d.style_id ? ['下一步：画风', () => go('style')] : afterStory() }
}
/** 长文里认出来的每一类：图标和荧光笔的颜色 */
const KIND = { 交付: ['board', 'sand'], 要求: ['list', 'sand'], 正文: ['page', 'sand'], 画面: ['palette', 'violet'], 人物: ['user', 'amber'], 角色: ['user', 'amber'], 站位: ['marks', 'amber'], 场景: ['pin', 'teal'], 环境: ['pin', 'teal'], 动作: ['bolt', 'red'], 打斗: ['bolt', 'red'], 表演: ['smile', 'rose'], 时间: ['timer', 'orange'], 台词: ['quote', 'green'], 声音: ['ear', 'green'], 镜头: ['camera', 'blue'], 疑点: ['search', 'orange'] }
/** 一句正文说的是什么：只用来上色 */
const aboutOf = (s) => (/[“「"].+[”」"]|^.{1,8}(说|喊|问|答)[：:]/.test(s) ? '台词' : /镜头|特写|近景|远景|全景|推近|拉远|横移|跟拍|俯拍|仰拍|切到/.test(s) ? '镜头' : /第 ?\d+(\.\d+)? ?秒|\d+ ?秒/.test(s) ? '时间' : /(穿|戴|留)着?.{0,6}(衣|裙|帽|鞋|镜|发)|[长短]发|\d+ ?岁|[一二三四五六七八九十]+多?岁/.test(s) ? '人物' : /[跑走追停回转推拉抱扑跳打举放递接拿按抬低笑哭看望]/.test(s) ? '动作' : /[夜晨午雨雪雾风灯街巷店屋房码头桥站山海河城]/.test(s) ? '场景' : '正文')
S.paste = () => {
  const d = D(), raw = d.raw.at(-1), open = d.parse.filter((x) => x.status === 'suggested'), cur = G.ui.item
  const box = h('textarea', { rows: 9, 'aria-label': '原文', placeholder: '把写给 GPT 的话、剧本或长提示词整段贴在这里', value: G.ui.paste ??= jot('paste') || raw?.text || '', oninput: (e) => { G.ui.paste = e.target.value; jot('paste', e.target.value === raw?.text ? '' : e.target.value) } })
  const parse = async () => { await flush(); if (!box.value.trim()) return toast('先把原文贴进来。', true); if (d.parse.length && box.value.trim() === raw?.text) return toast('这段已经整理过了。'); const id = G.p.id, v = await post('/briefs/parse', { project_id: id, text: box.value }); jot('paste', '', id); if (G.p?.id !== id) return; take(v); G.ui.paste = null; G.ui.edit = !v.doc.parse.length; render(); if (!v.doc.parse.length) toast('这段话里没有认出能拍的内容。写上谁、在哪里、发生了什么，再整理一次；也可以回到对话里一句句说。', true) }
  const decide = async (items) => { await flush(); const id = G.p.id, v = await api('PATCH', `/briefs/${id}`, { items }); if (G.p?.id !== id) return; take(v); render() }
  /** 原文里认出来的每一句都标着：等你看的是虚线，接受了的是实线，不采用的变灰。点哪一句，右边就翻到哪一项 */
  const seen = (id) => { G.ui.item = id; for (const e of document.querySelectorAll('main [data-item]')) e.classList.toggle('on', e.dataset.item === id || (e.dataset.also || '').split(' ').includes(id)); const card = document.querySelector(`.insp [data-item="${CSS.escape(id)}"]`), text = document.querySelector('.manu mark.on'); card?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); text?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }
  const marked = () => {
    if (!raw) return ''; const c = [...raw.text], out = []; let p = 0
    const spans = d.parse.filter((x) => x.raw_id === raw.id && x.end > x.start).sort((a, b) => a.start - b.start || b.end - a.end)
    // 整段正文盖住了里面的小项：正文切开，小项露出来；剩下的正文一句一句看说的是什么，各上各的颜色
    const inner = (x) => spans.filter((y) => y !== x && y.start >= x.start && y.end <= x.end && y.end - y.start < x.end - x.start), cut = spans.flatMap((x) => { if (x.group !== '正文') return [x]; const out = []; let at = x.start; for (const y of [...inner(x).sort((a, b) => a.start - b.start), { start: x.end, end: x.end }]) { let i = at; while (i < y.start) { let j = i; while (j < y.start && !/[。！？!?\n]/.test(c[j])) j++; while (j < y.start && /[。！？!?\n”"]/.test(c[j])) j++; const s = c.slice(i, j).join(''); if (s.trim()) out.push({ ...x, start: i, end: j, group: aboutOf(s) }); i = Math.max(j, i + 1) } at = Math.max(at, y.end) } return out }).sort((a, b) => a.start - b.start || b.end - a.end)
    for (const x of cut) {
      if (x.start < p) { const last = out.at(-1); if (last?.nodeType) last.dataset.also = `${last.dataset.also || ''} ${x.id}`.trim(); continue }
      if (x.start > p) out.push(c.slice(p, x.start).join('')); const m = h('mark', { class: `${x.status}${x.question && x.status === 'suggested' ? ' ask' : ''}${x.id === cur ? ' on' : ''}`, 'data-item': x.id, style: hue(x.group), tabindex: 0, role: 'button', 'aria-label': `${x.label}：${x.quote}`, onclick: () => seen(x.id), onkeydown: (e) => { if (e.key === 'Enter') seen(x.id) } }, c.slice(x.start, x.end).join('')); out.push(m); p = x.end
    }
    out.push(c.slice(p).join('')); return out
  }
  const hue = (g) => `--c:${GEL[(KIND[g] || KIND['交付'])[1]]}`, groups = [...new Set(d.parse.map((x) => x.group))].sort((a, b) => (b === '疑点') - (a === '疑点'))
  const hint = (x) => (x.key === 'style' && x.suggest.includes('/') ? `建议用“${catName('styles', x.suggest.split('/')[1]) || catName('mediums', x.suggest.split('/')[0])}”` : x.suggest)
  const item = (x) => h('div', { class: `gleaned ${x.status}${x.id === cur ? ' on' : ''}`, 'data-item': x.id, style: hue(x.group) }, h('div', { class: 'flex' }, h('span', { class: 'dim small' }, x.label), h('span', { class: 'badge right' }, { confirmed: '已确认', rejected: '不采用', suggested: x.question ? '等你决定' : '待确认' }[x.status])), h('p', { class: 'pre' }, x.value), x.quote.trim() !== x.value.trim() && h('button', { class: 'src', type: 'button', onclick: () => seen(x.id) }, `原句：${x.quote}`),
    x.question ? h('div', {}, h('p', { class: 'gold' }, x.question), hint(x) && h('p', { class: 'dim small' }, hint(x)), chips(x.options, x.status !== 'confirmed' ? '' : x.key === 'line' ? x.actor || '旁白' : x.value, (v) => decide([{ item_id: x.id, status: 'confirmed', value: v }])), x.key === 'line' && h('div', { class: 'flex', style: 'margin-top:6px' }, link('是别人说的', () => other(x)), x.status !== 'rejected' && link('不要这句', () => decide([{ item_id: x.id, status: 'rejected' }])))) : h('div', { class: 'flex say3' }, x.status !== 'confirmed' && link([icon('check', 14), '接受'], () => decide([{ item_id: x.id, status: 'confirmed' }])), x.status !== 'rejected' && link([icon('x', 13), '不采用'], () => decide([{ item_id: x.id, status: 'rejected' }])), link([icon('edit', 14), '改写'], async () => { let v = x.value; if (await modal('改写这一项', h('div', {}, h('p', { class: 'dim' }, `原句：${x.quote}`), field('', v, (y) => (v = y), { area: 1 })), [['取消', false], ['保存', true, 'p']], false, false, () => v !== x.value) === true) await decide([{ item_id: x.id, status: 'confirmed', value: v }]) })))
  // 名单里没有的人：写上名字，就建成新的角色
  const other = async (x) => { let v = ''; if (await modal('这句是谁说的？', h('div', {}, h('p', { class: 'dim' }, `“${x.value}”`), field('名字或称呼', '', (y) => (v = y.trim()), { ph: '比如：老板娘', max: 20, focus: 1 })), [['取消', false], ['就是他', () => { if (v) return true; toast('先写上名字。', true); return false }, 'p']], false, false, () => v) === true) await decide([{ item_id: x.id, status: 'confirmed', value: v }]) }
  const finish = async () => { const plain = open.filter((x) => !x.question).map((x) => ({ item_id: x.id, status: 'confirmed' })); if (plain.length) await decide(plain); const left = D().parse.filter((x) => x.status === 'suggested' && x.question).length; if (left) return toast(`还有 ${left} 个疑问，请先选一个答案。`, true); await replan({ to: isAction() ? 'positions' : 'shots' }) }
  return { title: d.parse.length && !G.ui.edit ? '先核对，再写进分镜' : '把剧本或对话整段贴进来', head: [d.parse.length > 0 && link(G.ui.edit ? '看核对结果' : '换一段原文', () => { G.ui.edit = !G.ui.edit; render() })], body: d.parse.length && !G.ui.edit ? h('div', { class: 'g2' }, h('div', { class: 'manu' }, h('div', { class: 'pre' }, marked()), d.events.length > 0 && [hd('动作顺序', 'curve'), h('ol', { class: 'steps-l' }, d.events.map((e) => h('li', {}, h('p', {}, e.text), h('small', {}, [e.at_ms >= 0 && `从第 ${sec(e.at_ms)} 秒起`, e.duration_ms > 0 && `持续 ${sec(e.duration_ms)} 秒`, e.result].filter(Boolean).join('　')))))]), h('div', { class: 'card' }, crown('paste', `认出 ${d.parse.length} 项`, open.length ? `还有 ${open.length} 项等你确认` : '都核对过了'), groups.map((g) => [h('h3', { class: 'hd', style: hue(g).replace('--c', '--gel') }, icon((KIND[g] || KIND['交付'])[0], 17), h('span', {}, g), h('small', {}, String(d.parse.filter((x) => x.group === g).length))), d.parse.filter((x) => x.group === g).map(item)])))
    : h('div', { class: 'g2' }, h('div', { class: 'manu script write' }, box), h('div', { class: 'card' }, crown('paste', '整段交给我', '剧本、对话、长提示词都行'), hd('会这样划出重点', 'edit'), h('div', { class: 'finds' }, [['交付', '45 秒，16:9，写实'], ['人物', '林川，短发，穿藏蓝色雨衣'], ['场景', '雨夜的码头，只有几盏灯'], ['动作', '第 12 秒他停下，回头'], ['台词', '她说：“哥，看这边。”'], ['镜头', '镜头从背后慢慢推近']].map(([k, v]) => h('div', { style: hue(k) }, icon(KIND[k][0], 17), h('p', {}, h('mark', {}, v))))), h('p', { class: 'dim small' }, '划出来的每一项都先给你核对，确认了才写进分镜。'), h('div', { class: 'flex', style: 'margin-top:14px' }, mic(box)))),
  back: ['返回对话', () => go('story')], next: d.parse.length && !G.ui.edit ? ['确认并排出分镜', finish] : ['整理这段话', async () => { G.ui.edit = false; await parse() }] }
}

// ---------- 角色 ----------
const newActor = (d, x = {}) => ({ id: nid(d.actors, 'C'), name: '', relation: '', features: '', looks: [], wear: [], traits: [], weapon_follows: true, origin: 'user', ...x })
export const face = (a) => { const l = find(a.looks, a.wear.at(-1)?.look_id) || a.looks[0]; return l?.asset || a.photo }
// held：这一页手里拿着的那个角色。填了一格不重画页面的时候，它也跟着改，按钮和确认框读到的才是刚填的（不然“删除未命名？”）
let held = null
function who(d) { if (!find(d.actors, G.ui.actor)) G.ui.actor = d.actors[0]?.id; const a = find(d.actors, G.ui.actor); return (held = a && { ...a }) } // 拿一份自己的：片子里的原件不能就地改，那是用来比对“谁改过什么”的
const setActor = (id, p, re) => { amend('actors', id, p); if (held?.id === id) Object.assign(held, p); if (re) render() }
/** 演员条：一人一张小脸。平时选一个来看；multi 时是勾选谁在场 */
export const mugs = (list, on, pick, { multi, add, label = '选一个人物' } = {}) => h('div', { class: 'mugs', role: multi ? 'group' : 'radiogroup', 'aria-label': label }, list.map((a) => { const is = multi ? on.includes(a.id) : a.id === on, f = face(a); return h('button', { type: 'button', class: `mug${is ? ' on' : ''}`, role: multi ? 'checkbox' : 'radio', 'aria-checked': String(is), 'data-id': a.id, onclick: act(() => pick(a.id)) }, f ? img(f, '', '', 320) : h('i', { 'aria-hidden': 'true' }, [...(a.name || '？')][0]), h('b', {}, a.name || '未命名')) }), add)
/** 换谁来看，后面跟着加人的按钮；故事里提到、还没加进来的，直接写着名字等人点 */
const actorTabs = (d) => { const add = (x) => { const l = [...D().actors]; for (const n of x) l.push(newActor({ ...D(), actors: l }, n ? { name: n } : {})); G.ui.actor = l[l.length - x.length].id; redraw({ actors: l }) }, l = absent(d); return mugs(d.actors, G.ui.actor, (id) => { G.ui.actor = id; render() }, { add: [l.map((n) => h('button', { type: 'button', class: 'mug add', title: `故事里提到了${n}，点一下加进来`, onclick: act(() => add([n])) }, h('i', {}, icon('plus', 18)), h('b', {}, n))), h('button', { type: 'button', class: 'mug add', onclick: act(single(() => add(['']))) }, h('i', {}, icon('plus', 18)), h('b', {}, '添加人物'))] }) }
/** 多人合照先框出主体；原图留在本片素材里 */
async function frame(file) {
  if (!file) return null
  // 选的不是图片、或者文件坏了：先说清楚，不把一张裂图摆出来让人框
  if (!(await new Promise((ok) => { const u = URL.createObjectURL(file), t = new Image(); t.onload = () => { URL.revokeObjectURL(u); ok(t.naturalWidth > 0) }; t.onerror = () => { URL.revokeObjectURL(u); ok(false) }; t.src = u }))) { toast('这个文件不是能打开的图片，请换一张 JPG、PNG 或 WebP。', true); return null }
  const url = URL.createObjectURL(file), pic = h('img', { src: url, alt: '刚选的照片', draggable: 'false', style: 'display:block;max-width:100%;max-height:52vh;touch-action:none;cursor:crosshair' }), box = h('div', { style: 'position:absolute;border:2px solid #fff;box-shadow:0 0 0 9999px #0009;pointer-events:none;display:none' }), wrap = h('div', { style: 'position:relative;overflow:hidden;width:fit-content;margin:auto;touch-action:none' }, pic, box); let r = null
  wrap.onpointerdown = (e) => { e.preventDefault(); wrap.setPointerCapture(e.pointerId); const b = pic.getBoundingClientRect(), at = (m) => [Math.min(b.width, Math.max(0, m.clientX - b.left)), Math.min(b.height, Math.max(0, m.clientY - b.top))], [x0, y0] = at(e); wrap.onpointermove = (m) => { const [x, y] = at(m); r = { x: Math.min(x0, x), y: Math.min(y0, y), w: Math.abs(x - x0), h: Math.abs(y - y0), k: pic.naturalWidth / b.width }; box.style.cssText += `;display:block;left:${(r.x / b.width) * 100}%;top:${(r.y / b.height) * 100}%;width:${(r.w / b.width) * 100}%;height:${(r.h / b.height) * 100}%` /* 按几成画：大窗口里弹窗的内容是放大过的，按像素会对不上 */ }; wrap.onpointerup = wrap.onpointercancel = () => (wrap.onpointermove = null) }
  try {
    const way = await modal('照片里只有这一个人吗？', h('div', {}, h('p', { class: 'dim' }, '只有一个人就直接用整张。多人合照请在图上拖一个框，圈出要用的那个人。'), wrap), [['取消', null], ['用整张', 'all'], ['用框选的部分', () => { if (!r || r.w < 12 || r.h < 12) { toast('先在照片上拖一个框。', true); return false } return 'crop' }, 'p']], true)
    if (way !== 'crop') return way ? file : null
    await upload('image', file)
    const c = h('canvas', { width: Math.round(r.w * r.k), height: Math.round(r.h * r.k) }); c.getContext('2d').drawImage(pic, r.x * r.k, r.y * r.k, r.w * r.k, r.h * r.k, 0, 0, c.width, c.height)
    const b = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.95)); return new File([b], `${file.name.replace(/\.\w+$/, '')} 框选.jpg`, { type: 'image/jpeg' })
  } finally { URL.revokeObjectURL(url) }
}
async function photo(a) {
  const ok = await modal('这张照片用来做什么？', (() => { let c = false; const say = h('div'), draw = () => say.replaceChildren(keepit('shield', '是我本人，或者对方同意了', '照片里的人知道会用来拍片', c, (v) => { c = v; draw(); say.firstChild.focus() })), box = h('div', {}, tips2([['hanger', 'red', '当作长相参考，用来画定妆图、生成这部片'], ['lock', 'green', '只存在你自己的服务器上，确认生成时才发给选的那个模型'], ['trash', 'orange', '随时能在素材里删掉']]), say); draw(); box.ok = () => c; return (G.ui.consent = box) })(), [['取消', null], ['选择照片', () => { if (!G.ui.consent.ok()) { toast('请先确认使用授权。', true); return false } return true }, 'p']])
  if (!ok) return
  const v = await upload('image', await frame(await pickFile(ACCEPT.image)), undefined, '&face=1'); if (v && find(D().actors, a.id)) setActor(a.id, { photo: v.id, consent: true, origin: 'upload' }, true)
}
/** 故事里提到、还没有加进来的人：点一下就加 */
const missing = (d) => { const l = absent(d); return l.length > 0 && h('div', { class: 'flex', style: 'margin-bottom:22px' }, h('span', { class: 'dim' }, d.actors.length ? '故事里还提到' : '故事里提到'), l.map((n) => btn(`＋ ${n}`, () => { const a = newActor(D(), { name: n }); G.ui.actor = a.id; redraw({ actors: [...D().actors, a] }) }, 's')), l.length > 1 && link('全部添加', () => { const x = [...D().actors]; l.forEach((n) => x.push(newActor({ ...D(), actors: x }, { name: n }))); redraw({ actors: x }) })) }
/** 穿哪套：没有专门选过的，就是第一套正式的造型，全片都穿它 */
const wearing = (a) => (a.wear.length ? a.wear : a.looks.filter((l) => !l.trial).slice(0, 1).map((l) => ({ look_id: l.id, scope: 'all', scene_id: '' })))
/** 这一场穿的是哪套：专门为它换过的，从前面某一场换下来的，再是全片那一套 */
export const worn = (d, a, id) => { const at = (x) => d.scenes.findIndex((s) => s.id === x), l = [...wearing(a)].reverse(), w = l.find((x) => x.scope === 'only' && x.scene_id === id) || l.filter((x) => x.scope === 'from' && at(x.scene_id) >= 0 && at(x.scene_id) <= at(id)).sort((x, y) => at(y.scene_id) - at(x.scene_id))[0] || l.find((x) => x.scope === 'all'); return w && find(a.looks, w.look_id) }
/** 造型叫什么：取第一小句，长了就截，带上省略号 */
const lookName = (t) => { const s = t.trim().split(/[，,、。；;\n]/)[0].trim() || t.trim(); return [...s].length > 10 ? `${[...s].slice(0, 9).join('')}…` : s }
/** 现成的几身：点一下填进去，再自己改 */
const COLLAR = 'background-size:auto 108%;background-position:50% 40%' /* 问的是衣服：小图里露整个上半身 */, DRESS = [['rain', 'blue', '雨衣', '藏蓝色连帽雨衣，被雨打湿', 'look-rain', COLLAR], ['sword', 'green', '古装', '灰绿色劲衣，束袖，腰间一条宽带', 'look-ancient', COLLAR], ['spark', 'violet', '赛博', '黑色短夹克，领口一圈冷光', 'look-cyber', COLLAR], ['bag', 'orange', '通勤', '米色风衣，深色西裤，斜背帆布包', 'emotion.hope.5'], ['walk', 'teal', '运动', '灰色连帽卫衣，黑色运动裤，白球鞋', 'cam.follow.4']]
/** 一个人站满整块画布：名字写得很大，底下是演员条和 more（按钮、说明） */
const stand = (d, a, bill, ...more) => monitor(face(a) ? img(face(a), a.name) : h('div', { class: 'loading' }, '上传照片，或选一套造型来生成'), { cls: 'full', kind: 'face', under: [bill && h('div', { class: 'bill' }, h('b', {}, a.name || '未命名'), h('p', {}, [a.relation, a.features].filter(Boolean).join('　'))), actorTabs(d), ...more] })
S.people = () => {
  const d = D(), a = who(d)
  if (!a) return { title: '谁会出现在影片里？', body: [h('p', { class: 'dim', style: 'margin:-14px 0 26px' }, type().nopeople ? '产品片可以只拍产品，不需要人物。' : '填好姓名和造型就够了，其他可以以后补。'), missing(d), h('div', { class: 'grid cast' }, h('button', { type: 'button', class: 'pick blank', onclick: () => redraw({ actors: [newActor(d)] }) }, icon('plus', 28), h('b', {}, '新建人物'), h('span', {}, '上传照片，或用文字描述')), [['林川', 'actor-linchuan', '短发，二十多岁'], ['阿禾', 'actor-ahe', '黑色长发，二十岁上下']].map(([n, i, f]) => card({ name: n, sub: f, img: i, tag: '角色库' }, false, () => redraw({ actors: [newActor(d, { name: n, features: f, origin: 'library', looks: [{ id: 'L01', name: '默认造型', desc: '', asset: 'lib:' + i }], wear: [{ look_id: 'L01', scope: 'all', scene_id: '' }] })] }))))], back: ['上一步', () => go('story')], next: ['没有人物，继续', () => go(type().nopeople || (isAction() && D().duration_ms <= 60000) ? 'place' : 'ending')] }
  const props = d.props.filter((p) => p.owner === a.id)
  const wear = async (l) => {
    await flush(); const s = { scope: 'all', scene: d.scenes[0]?.id || '' }
    const pre = await api('PUT', `/actors/${a.id}`, { project_id: G.p.id, look_id: l.id }); const im = pre.impact
    if (d.shots.length) { const box = h('div', {}); const draw = () => box.replaceChildren(touched(im), hd('从哪里开始换？', 'slate'), chips([['all', '全片'], ...(d.scenes.length > 1 ? [['only', '仅某一场'], ['from', '从某一场起']] : [])], s.scope, (v) => { s.scope = v; draw() }), s.scope !== 'all' ? h('div', { style: 'margin-top:10px' }, select(d.scenes.map((x, i) => [x.id, `第 ${i + 1} 场　${x.title}`, { img: x.place?.asset, ic: 'slate', c: 'green' }]), s.scene, (v) => (s.scene = v))) : '', banner('重新生成前会另外报价。确认这次修改不会扣积分。', true)); draw(); if (!(await modal(`给${a.name}换成“${l.name}”？`, box, [['取消修改', false], ['确认换装', true, 'p']]))) return }
    const id = G.p.id, v = await api('PUT', `/actors/${a.id}`, { project_id: id, look_id: l.id, scope: s.scope, scene_id: s.scene }); if (G.p?.id !== id) return; take(v); render()
  }
  // 画一张要等一会儿，这中间可能又加了别的造型，或者去了别的影片：加的时候以那一刻的为准
  const addLook = async (o) => { const p = G.p.id, asset = o.asset || (a.photo || a.looks.length ? await drawImage({ type: 'look', actor_id: a.id, trial: o.trial }, o.trial ? '' : o.words || '') : null), now = G.p?.id === p && find(D().actors, a.id); if (!now) return; const id = nid(now.looks, 'L'), wear = wearing(now); setActor(a.id, { looks: [...now.looks, { id, name: o.name, desc: o.words || '', asset: asset || '', trial: o.trial || '' }], wear: wear.length || o.trial ? wear : [{ look_id: id, scope: 'all', scene_id: '' }] }, true); if (!asset) toast(`加上了“${o.name}”，还没有图。点开这一套选“换图”可以画一张；先上传一张照片，画出来更像本人。`); else if (wear.length && !o.trial) toast(`加上了“${o.name}”。要换上它，点开这一套再选“正式采用”。`) }
  return { title: `给${a.name || '这个角色'}定造型`, head: [link('删除这个角色', async () => { const says = d.lines.filter((l) => l.actor_id === a.id), m = d.shots.filter((s) => s.actors.includes(a.id)).length; if (await confirm(`删除${a.name || '未命名'}？`, h('div', {}, toll([[says.length, '句台词', says.slice(0, 2).map((l) => h('p', { class: 'toll-say' }, `“${l.text}”`))], [a.looks.length, '套造型', h('div', { class: 'toll-pics' }, a.looks.slice(0, 4).map((l) => h('span', {}, small2(l.asset), h('small', {}, l.name))))]]), h('p', { class: 'toll-end' }, says.length || a.looks.length ? '这些会跟着一起删掉。' : '', m ? `出镜的 ${m} 个镜头会保留，只去掉这个人物。` : '没有镜头用到这个人物。')), '删除', '留着', false, { pic: face(a) })) { const { actors, props, lines, shots, scenes } = without(D(), a.id); redraw({ actors, props, lines, shots, scenes }) } })], body: h('div', { class: 'g12', 'data-id': a.id }, stand(d, a, true, h('div', { class: 'flex' }, btn(a.photo ? '换参考照片' : '上传照片', () => photo(a), 's'), btn([icon('users', 15), '从角色库选'], () => fromCast(a), 's'), G.me.admin && gated([icon('folder', 15), '存到角色库'], !a.name.trim() && '先给这个角色起个名字。', () => toCast(a), 's')), a.photo && !a.consent && check('我已确认可以使用这张照片', false, (v) => setActor(a.id, { consent: v }, true))),
    h('div', { class: 'card' }, crown('people', a.name || '未命名', a.looks.length ? `${a.looks.length} 套造型` : '还没有造型'), h('div', { class: 'g2' }, ((fld) => { fld.querySelector('input').addEventListener('change', (e) => { const v = e.target.value.trim(); if (v && D().actors.some((x) => x.id !== a.id && (x.name || '').trim() === v)) toast(`已经有一个叫“${v}”的角色了。同名的两个人在排镜头和配音时容易分不清，建议改一个。`, true) }); return fld })(field('姓名', a.name, (v) => { setActor(a.id, { name: v }); const n = v.trim() || '未命名', $1 = (q) => document.querySelector(q); $1('main .mug.on b')?.replaceChildren(n); $1('main h1')?.replaceChildren(`给${v.trim() || '这个角色'}定造型`); $1('main .bill b')?.replaceChildren(n) }, { max: 20 })), field('和其他人的关系', a.relation, (v) => setActor(a.id, { relation: v }), { ph: '哥哥' })), field('外形特征', a.features, (v) => setActor(a.id, { features: v }), { ph: '短发，二十多岁', mic: 1 }),
      hd('服装和造型', 'hanger'), a.looks.length > 0 && h('div', { class: 'grid wardrobe' }, a.looks.map((l) => { const wears = wearing(a), on = wears.some((w) => w.look_id === l.id); return card({ name: l.name, img: l.asset, tag: l.trial ? '试画' : on ? wears.filter((w) => w.look_id === l.id).map((w) => ({ all: '全片', only: '仅', from: '起自' })[w.scope] + (w.scope === 'all' ? '' : `第 ${d.scenes.findIndex((s) => s.id === w.scene_id) + 1} 场`)).join('、') : '' }, on, async () => { let desc = l.desc; const me = () => find(D().actors, a.id), r = await modal(l.name, h('div', { class: `shotbox${l.asset ? ' tall' : ' one'}` }, l.asset && h('div', { class: 'see' }, h('div', { class: 'media' }, img(l.asset))), h('div', { class: 'put' }, field('造型描述', desc, (v) => (desc = v), { area: 1, ph: '藏蓝色连帽雨衣，不要帽子' }), !l.trial && d.scenes.length > 0 && [hd('哪几场穿它', 'slate'), h('div', { class: 'where3' }, d.scenes.map((sc, k) => h('figure', { class: worn(d, a, sc.id)?.id === l.id ? 'on' : null }, sc.place.asset ? small2(sc.place.asset) : h('i', { class: 'num3', 'aria-hidden': 'true' }, String(k + 1)), h('figcaption', {}, `${k + 1}　${sc.title}`))))], h('p', { class: 'dim small', style: 'margin-top:14px' }, l.trial ? '这是按另一种呈现方式试画的一张，不会用进影片。' : '画分镜和生成视频时，会照这一身来。'))), [[h('span', { class: 'bin', title: '删除这套造型' }, icon('trash', 18), h('span', { class: 'vh' }, '删除造型')), async () => (await confirm(`删除“${l.name}”？`, h('p', {}, '这套造型的图和描述都会删掉。穿着它的几场，会改回别的那一套。'), '删除', '留着', false, l.asset ? { pic: l.asset } : null)) && 'del', 'bad ic1'], ['取消', null], ['换图', 'img'], ['保存描述', 'save'], l.trial ? ['按这种形式做全片', 'medium'] : ['正式采用', 'use', 'p']], !!l.asset, false, () => desc !== l.desc); if (!r || !me()) return; if (r === 'left') return setActor(a.id, { looks: me().looks.map((x) => (x.id === l.id ? { ...x, desc } : x)) }); if (r === 'del') return setActor(a.id, { looks: me().looks.filter((x) => x.id !== l.id), wear: me().wear.filter((w) => w.look_id !== l.id) }, true); if (r === 'medium') { if (!(await recast(l.trial)) || !me()) return; /* 照这种样子做全片：试画的这一套就是他了 */ setActor(a.id, { looks: me().looks.map((x) => (x.id === l.id ? { ...x, desc, trial: '' } : x)), ...(me().wear.length < 2 && { wear: [{ look_id: l.id, scope: 'all', scene_id: '' }] }) }, true); return toast(`全片改成${sp(catName('mediums', l.trial))}了，这一套也正式穿上了。`, false, D().style_id ? null : ['去选画风', () => go('style')]) } const put = (p) => setActor(a.id, { looks: me().looks.map((x) => (x.id === l.id ? { ...x, desc, ...p } : x)) }); if (r === 'img') { const v = await pickImage('选择定妆图', { target: { type: 'look', actor_id: a.id }, note: desc, used: [l.asset].filter(Boolean) }); if (v && G.p && me()) { put({ asset: v }); render() } return } put({}); if (r === 'use') await wear({ ...l, desc }); else render() }) })),
      h('div', { class: 'tiles', style: a.looks.length ? 'margin-top:10px' : null }, C().looks.map((o) => h('button', { type: 'button', class: 'tile2', title: `加一套“${o.name}”`, onclick: act(() => addLook(o)) }, o.img ? img('lib:' + o.img, '', '', 640) : h('span', { class: 'noimg' }, icon('hanger', 22)), h('b', {}, o.name), h('em', { class: 'add', 'aria-hidden': 'true' }, icon('plus', 12)))), tileBtn('edit', '自己描述', async () => { let v = ''; if (await modal('想穿什么？', (() => { const f = field('', '', (x) => (v = x), { area: 1, ph: '换成藏蓝色，不要帽子', mic: 1 }), put = (x) => { const e = f.querySelector('textarea'); e.value = v = x; e.focus() }; return h('div', {}, f, egs('现成的几身', DRESS, put)) })(), [['取消', false], ['添加', true, 'p']], false, false, () => v.trim()) && v.trim()) await addLook({ name: lookName(v), words: v.trim() }) }), tileBtn('upload', '上传定妆图', async () => { const v = await upload('image', await pickFile(ACCEPT.image)); if (v) await addLook({ name: '上传造型', asset: v.id }) })),
      hd('随身道具', 'bag'), props.map((p) => h('div', { class: 'flex nw prop-r', 'data-id': p.id }, icon('bag', 17), h('input', { type: 'text', value: p.name, 'aria-label': '道具名', oninput: (e) => amend('props', p.id, { name: e.target.value }) }), select(d.actors.map((x) => [x.id, x.name || '未命名', { img: face(x), ic: 'user', c: G.who(x.id) || 'red' }]), p.owner, (v) => { amend('props', p.id, { owner: v, note: '换手要有明确动作' }); render() }, 'sm', '由谁拿着'), ib('x', '删除这件道具', () => redraw({ props: d.props.filter((x) => x.id !== p.id) })))), link('＋ 添加道具', single(() => redraw({ props: [...d.props, { id: nid(d.props, 'P'), name: '', owner: a.id, note: '' }] }))))),
  back: ['上一步', () => go('story')], next: ((to) => [`下一步：${{ persona: '性格', place: '场景', ending: '主线' }[to]}`, () => go(to)])(full() && (d.duration_ms > 60000 || d.video_type === 'drama') ? 'persona' : isAction() ? 'place' : 'ending') }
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
/** 小图格子里的一个按钮：没有图，只有图标和字 */
const tileBtn = (ic, name, f) => h('button', { type: 'button', class: 'tile2 own', onclick: act(f) }, icon(ic, 20), h('b', {}, name))
const terms = (g) => G.cat.terms.filter((t) => t.group === g)
/** 词库面板：先选哪一类，再选类里的哪一组，一组摊开成几张实拍小图；点一张就选上，右上角写着它排第几。选好的在底下，按先后一格一格排 */
function lexPanel(groups, picks, set, key, { extra, bare, loose } = {}) {
  const u = (G.ui.lex ||= {}), q = u.q || '', cats = groups.flatMap((g) => find(G.cat.groups, g).cats.map((c) => ({ ...c, g })))
  if (!u[key]) u[key] = `${cats[0].g}.${cats[0].id}`
  const list = q ? groups.flatMap(terms).filter((t) => t.name.includes(q) || t.text.includes(q) || t.aliases.some((a) => a.includes(q))) : terms(u[key].split('.')[0]).filter((t) => `${t.group}.${t.cat}` === u[key])
  const at = (t) => picks.findIndex((p) => p.id === t.id)
  // 用拼音输入时，选定汉字后才触发一次搜索
  const find2 = async () => { await render(); const s = document.querySelector('input[type=search]'); s?.focus(); s?.setSelectionRange(9e3, 9e3) }
  const search = h('input', { type: 'search', placeholder: '搜一个词，或它的别的叫法', value: q, 'aria-label': '搜索词库', oninput: (e) => { u.q = e.target.value; find2() } })
  // 每一类选了几个，写在它的角上
  const cur = u[key].split('.')[0], groupOf = (g) => find(G.cat.groups, g), took = (g) => picks.filter((p) => p.id.startsWith(`${g}.`)).length, badge2 = (g) => took(g) > 0 && h('small', {}, String(took(g)))
  const ORDER = picks.length > 1 ? '拖动可以换先后' : ''
  const row = (p, i) => {
    const t = termOf(p.id), put = (o) => set(picks.map((x) => (x === p ? { ...x, ...o } : x))), hit = key === 'fight' && p.id.startsWith('fight.') && !p.id.startsWith('fight.rule.') && D().actors.length > 1
    return h('div', { class: 'took', 'data-id': p.id, draggable: 'true', ondragstart: (e) => { e.dataTransfer.setData('text/plain', String(i)); e.dataTransfer.effectAllowed = 'move'; e.currentTarget.classList.add('drag') }, ondragend: (e) => e.currentTarget.classList.remove('drag'), ondragover: (e) => { e.preventDefault(); e.currentTarget.classList.add('over') }, ondragleave: (e) => e.currentTarget.classList.remove('over'), ondrop: (e) => { e.preventDefault(); e.currentTarget.classList.remove('over'); const from = +e.dataTransfer.getData('text/plain'); if (!(from >= 0) || from === i || !picks[from]) return; const n = [...picks], [m] = n.splice(from, 1); n.splice(i, 0, m); set(n) } },
      h('div', { class: 'shotlet' }, termImg(t, p.id), h('i', { class: 'nth', 'aria-hidden': 'true' }, String(i + 1))), h('div', {}, h('b', {}, p.name), h('p', {}, p.text),
        (hit || SPAN(p) || (t && t.v > p.v)) && h('div', { class: 'flex' }, hit && [['by', '谁出招'], ['to', '对谁']].map(([k, l]) => select([['', l, { ic: 'users', c: 'sand' }], ...D().actors.map((a) => [a.id, a.name || '未命名', { img: face(a), ic: 'user', c: G.who(a.id) || 'red' }])], p[k] || '', (v) => put({ [k]: v }), 'sm', `${p.name}：${l}`)), SPAN(p) && h('input', { type: 'text', class: 'sm span', value: p.span || '', maxlength: 40, placeholder: SPAN(p), 'aria-label': `${p.name}　${SPAN(p)}`, onchange: (e) => put({ span: e.target.value.trim() }) }), t && t.v > p.v && link('用新版描述', () => put(pickOf(t))))),
      h('span', { class: 'acts' }, i > 0 && ib('up', '上移', () => { const n = [...picks]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; set(n) }), ib('x', '移除', () => set(picks.filter((x) => x !== p)))))
  }
  const tile = (t) => { const i = at(t), on = i >= 0; return h('button', { type: 'button', class: `tile2${on ? ' on' : ''}`, role: 'checkbox', 'aria-checked': String(on), 'data-term': t.id, 'data-key': t.id, onclick: act(() => set(on ? picks.filter((p) => p.id !== t.id) : [...picks, pickOf(t)])) }, termImg(t), h('b', {}, t.name), on && h('em', { 'aria-hidden': 'true' }, loose ? icon('check', 13) : String(i + 1))) }
  const box = h('div', { class: 'tiles' }, list.map(tile), h('button', { type: 'button', class: 'tile2 own', onclick: act(async () => { let n = '', x = ''; if (await modal('补充自己的写法', h('div', {}, field('名称', '', (v) => (n = v), { max: 20 }), field('画面里会看到什么', '', (v) => (x = v), { area: 1 })), [['取消', false], ['加入', () => { if (n.trim() && x.trim()) return true; toast('名称和画面都写上。', true); return false }, 'p']], false, false, () => n.trim() || x.trim()) === true) set([...picks, { id: `own.${uuid().slice(0, 8)}`, v: 0, name: n, text: x }]) }) }, icon('plus', 20), h('b', {}, '自己写')))
  return h('div', { class: 'lexp' }, h('div', { class: 'find' }, icon('search', 15), search, picks.length > 0 && link('清空', () => set([]))),
    !q && groups.length > 1 && h('div', { class: 'kinds', role: 'radiogroup', 'aria-label': '哪一类' }, groups.map((g) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(g === cur), class: g === cur ? 'on' : null, onclick: act(() => { u[key] = `${g}.${groupOf(g).cats[0].id}`; render() }) }, icon(TERM[g], 19), groupOf(g).name, badge2(g)))),
    !q && h('div', { class: 'rounds', role: 'radiogroup', 'aria-label': '哪一组' }, groupOf(cur).cats.map((c) => { const id = `${cur}.${c.id}`, on = u[key] === id; return h('button', { type: 'button', role: 'radio', 'aria-checked': String(on), class: on ? 'on' : null, onclick: act(() => { u[key] = id; render() }) }, h('i', {}, termImg(terms(cur).find((t) => t.cat === c.id))), c.name, badge2(id)) })),
    refer(box), !list.length && h('p', { class: 'dim small' }, '没有这个词，可以自己写。'),
    !bare && picks.length > 0 && [hd(`已选 ${picks.length} 项`, 'check', ORDER), picks.map(row)], extra)
}
/** 选好的词，按先后摆成一排画格：拖着换先后，指着它大画面演一次，右上角拿掉。bind：这一格底下还能填什么；lead、tail：排在最前和最后的几格 */
function takes(picks, set, { bind, lead = [], tail = [], loose, empty = '从右边挑，选好的按先后摆在这里' } = {}) {
  const swap = (from, i) => { const n = [...picks], [m] = n.splice(from, 1); n.splice(i, 0, m); set(n) }
  const one = (p, i) => {
    const t = termOf(p.id), put = (o) => set(picks.map((x) => (x === p ? { ...x, ...o } : x))), more = bind?.(p, put)
    return h('div', { class: `pk${more ? ' wide' : ''}`, 'data-id': p.id, 'data-term': p.id, title: p.text, draggable: 'true', ondragstart: (e) => { e.dataTransfer.setData('text/plain', String(i)); e.dataTransfer.effectAllowed = 'move'; e.currentTarget.classList.add('drag') }, ondragend: (e) => e.currentTarget.classList.remove('drag'), ondragover: (e) => { e.preventDefault(); e.currentTarget.classList.add('over') }, ondragleave: (e) => e.currentTarget.classList.remove('over'), ondrop: (e) => { e.preventDefault(); const from = +e.dataTransfer.getData('text/plain'); if (from >= 0 && from !== i && picks[from]) swap(from, i) } },
      h('div', { class: 'see' }, termImg(t, p.id), !loose && h('i', { class: 'nth', 'aria-hidden': 'true' }, String(i + 1)), h('span', { class: 'acts' }, !loose && i > 0 && ib('left', '往前挪', () => swap(i, i - 1)), !loose && i < picks.length - 1 && ib('right', '往后挪', () => swap(i, i + 1)), ib('x', '移除', () => set(picks.filter((x) => x !== p))))), h('b', {}, p.name), more, t && t.v > p.v && link('用新版描述', () => put(pickOf(t))))
  }
  const row = h('div', { class: `pks${loose ? ' loose' : ''}`, role: 'list', 'aria-label': loose ? '选好的' : '选好的，按先后' }, lead, picks.map(one), !picks.length && h('div', { class: 'pk ghost' }, h('div', { class: 'see' }, icon('plus', 18)), h('b', {}, empty)), tail)
  row.addEventListener('pointerover', (e) => { if (e.pointerType === 'mouse') document.dispatchEvent(new CustomEvent('yy-try', { detail: e.target.closest('[data-term]')?.dataset.term || '' })) }); row.addEventListener('pointerleave', () => document.dispatchEvent(new CustomEvent('yy-try', { detail: '' }))); return shelf(row, 'takes')
}
/** 一排画格里的一个空格：图标在上，写什么在下，点了直接写 */
const slot = (ic, label, val, f, ph) => h('div', { class: `pk slot${val ? ' full' : ''}` }, h('div', { class: 'see' }, icon(ic, 20), h('small', {}, label)), h('textarea', { rows: 2, value: val || '', placeholder: ph, maxlength: 60, 'aria-label': label, oninput: (e) => { f(e.target.value); e.target.closest('.pk').classList.toggle('full', !!e.target.value) } }))

S.persona = () => {
  const d = D(), a = who(d); if (!a) return { title: '先有人，再写性格', body: hollow(type().nopeople ? '产品片可以没有人物，这一步跳过就行。' : '性格写在人身上：先添加一个人物，再回来写他是怎样的人。'), back: ['先跳过', () => go('ending')], next: ['去添加人物', () => go('people')] }
  const F = (k, l, ph) => field(l, a[k], (v) => setActor(a.id, { [k]: v }), { ph })
  const ROLE = [['主角', 'star'], ['配角', 'user'], ['旁白', 'mic'], ['群演', 'users']], SIDE = [['正派', 4], ['中立', 35], ['亦正亦邪', 65], ['反派', 96]], at = SIDE.find((x) => x[0] === a.stance)
  const put = (v) => setActor(a.id, { traits: v }, true)
  return { title: `${a.name || '他'}是怎样的人？`, body: h('div', { class: 'g12', 'data-id': a.id }, stand(d, a, false, takes(a.traits, put, { loose: 1, empty: `从${beside()}挑性格` }), h('div', { class: 'dossier' }, F('goal', '目标', '赶在开船前送妹妹'), F('worry', '顾虑', '怕再次失约'), F('bottom_line', '底线和例外', '重诺，绝不伤及恩人'), F('ability', '能力与限制', '受伤后右手难以握剑'), F('history', '经历', '父亲走得早，妹妹是他带大的'))),
    h('div', { class: 'card' }, crown('persona', a.stance || a.role || '还没定', [a.stance && a.role, a.traits.length > 0 && `${a.traits.length} 种性格`].filter(Boolean).join('　')),
      hd('在故事里是谁', 'users'), h('div', { class: 'levels', role: 'radiogroup', 'aria-label': '叙事身份' }, ROLE.map(([n, ic]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(a.role === n), class: a.role === n ? 'on' : null, onclick: act(() => setActor(a.id, { role: n }, true)) }, icon(ic, 20), n))),
      hd('站在哪一边', 'scale', null, a.stance ? h('span', { class: 'right' }, link('不设定', () => setActor(a.id, { stance: '' }, true))) : h('small', {}, '可以不选')),
      h('div', { class: `camps${at ? '' : ' none'}`, role: 'radiogroup', 'aria-label': '人物立场', style: `--at:${at?.[1] ?? 50}%` }, h('i', { class: 'puck', 'aria-hidden': 'true' }, face(a) ? img(face(a), '', '', 320) : null), SIDE.map(([n, x]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(a.stance === n), class: a.stance === n ? 'on' : null, style: `--x:${x}%`, onclick: act(() => setActor(a.id, { stance: n }, true)) }, n))),
      hd('性格', 'mask'), lexPanel(['persona'], a.traits, put, 'persona', { bare: 1, loose: 1 }), field('性格怎么演出来？', a.behavior, (v) => setActor(a.id, { behavior: v }), { area: 1, rows: 2, ph: '不说自己有多急，车一停就冒雨跑。', mic: 1 }))),
  back: ['先跳过', () => go('ending')], next: ['下一步：主线', () => go('ending')] }
}

// ---------- 故事主线 ----------
S.ending = (dv) => {
  if (D().video_type && D().video_type !== 'film') return outline(dv)
  const d = D(), u = (G.ui.end ||= { round: 0 }), st = d.story
  if (!u.list && !u.busy) { u.busy = 1; const p = G.p; flush().then(() => get(`/projects/${p.id}/endings?round=${u.round}${u.ai ? '&ai' : ''}`)).then((l) => (u.list = l)).catch((e) => { u.list = []; toast(e.message, true) }).finally(() => { u.busy = 0; if (G.p === p) refresh() }) }
  const set = (p, re) => { const form = clone(d.form); if (p.ending && d.video_type === 'film') (form.film ||= {}).ending = p.ending; save({ story: { ...D().story, ...p }, form }); if (re) render() }
  const own = h('input', { type: 'text', 'aria-label': '自己写结局', value: u.own || '', oninput: (e) => (u.own = e.target.value) })
  // 六个关口：六张照片夹在一条起伏的绳子上，照片用分镜里走到那儿的一镜，字就在照片底下改
  const at = (x) => d.shots[Math.min(d.shots.length - 1, Math.round(x * (d.shots.length - 1)))]?.still || '', small = (e) => { const m = mic(e, ''); m.classList.add('ib'); return m }
  const line = arc([['goal', '想做的事', '林川，去码头送要离开家乡的妹妹。', 0.34, 'target', 0], ['obstacle', '阻碍', '暴雨堵车，他只能下车跑。', 0.66, 'wall', 0.2], ['low', '低点', '他看着船开走，以为自己又失约了。', 0.06, 'cloud', 0.4], ['turn', '转折', '身后有人喊“哥”，快门响了一声。', 0.68, 'fork', 0.6], ['moment', '最想拍好的', '他先愣住，回头才笑出声来。', 1, 'heart', 0.8], ['ending', '结局', '兄妹在檐下拍完一张合影。', 0.58, 'flag', 1]].map(([k, name, ph, y, ic, x]) => ({ k, name, ph, y, ic, text: st[k], pic: at(x), more: small })), (k, v) => { set({ [k]: v }); if (k === 'ending') retell(v) })
  const long = d.duration_ms > 60000, p0 = G.p
  // 选过的那一种不在新换的三个里，也排在头一张：换来换去，现在用的总看得见
  if (u.list && u.kept && st.ending_title === u.kept.title && !u.list.some((e) => e.title === u.kept.title)) u.list = [u.kept, ...u.list]
  const plan = () => replan({ to: long ? 'scenes' : 'place' }), based = u.list?.find((e) => e.text === st.ending) || (st.ending && st.ending_title && u.list?.find((e) => e.title === st.ending_title)), mine = st.ending && !based && !st.ending_title, chosen = based || u.list?.[0]; if (based) u.kept = based; own.placeholder = based ? '再添一句，接在它后面' : '也可以自己写结局'
  const add = () => { const x = own.value.trim(), was = D().story.ending; if (!x) return; u.own = ''; set(was && u.list?.some((e) => e.text === was) ? { ending: `${was}${x}` } : { ending: x, ending_title: '' }, true) }; own.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) act(add)() })
  // 指针划过一种结局，大画面先换成它；点下去才算选
  const says = [h('small', {}, st.ending ? (mine ? '你写的结局' : `结局　${st.ending_title}`) : `参考　${chosen?.title || ''}`), h('p', {}, st.ending || chosen?.text || '')], three = u.list && h('div', { class: 'ends', role: 'radiogroup', 'aria-label': '选一种结局' }, u.list.map((e) => card({ name: e.title, img: e.img, sub: e.text, words: e.text, tag: e.ai ? 'AI 建议' : '' }, based === e, () => set({ ending: e.text, ending_title: e.title }, true))))
  // 自己写的结局没有现成的图：分镜画好了就放最后一镜，还没有的压一张虚的在字后面。右边改字，画面上的跟着变；原来那一种一个字都不剩了，就算自己写的
  const tail = mine ? d.shots.at(-1)?.still : '', retell = (v) => { const keep = based && v.includes(based.text); if (!keep && D().story.ending_title) { set({ ending_title: '' }); u.kept = null; for (const e of three?.children || []) { e.classList.remove('on'); e.setAttribute('aria-checked', 'false') } } if (!based || !keep) { const n = crown('ending', v ? '你写的结局' : '挑一个结局', v ? '随时能换' : '你说过的事不会变'); top.replaceWith(n); top = n } says[0].textContent = v ? (keep ? `结局　${based.title}` : '你写的结局') : `参考　${chosen?.title || ''}`; says[1].textContent = v || chosen?.text || '' }
  const last = monitor(img(tail || `lib:${chosen?.img || 'end-photo'}`), { ar: '16:9', tag: tail ? '现在的最后一镜' : '', cls: `last${mine && !tail ? ' own-end' : ''}`, over: h('div', { class: 'close' }, says), under: line }); if (three) tryOn(three, last.querySelector('.media'), ...says)
  let top = crown('ending', based ? based.title : mine ? '你写的结局' : st.ending ? st.ending_title : '挑一个结局', st.ending ? '随时能换' : '你说过的事不会变')
  return { title: long ? `把这个故事展开成 ${tc(d.duration_ms)}` : '故事最后会发生什么？', head: [link([icon('page', 15), `看${type().deliver || '故事方向'}`], () => modal(type().deliver, sheetCard(dv, true), [['关闭', null]], true, true))], body: h('div', { class: 'g21' }, last,
    h('div', { class: 'card' }, top, hd('结局', 'flag', null, h('span', { class: 'right' }, link([icon('again', 14), '换三个'], async () => { if (u.busy) return toast('正在想，马上就好。'); u.ai = await llm(); u.round++; u.list = null; render() }))),
      three || h('div', { class: 'loading ing' }, '正在想三个结局…'), h('div', { class: 'own' }, own, mic(own, ''), btn(based ? '添上' : '用这个', add, 's')), !long && h('button', { type: 'button', class: 'more-row', onclick: act(async () => { const on = stay(), title = `${d.title} 长片版`; await flush(); const v = await post(`/projects/${p0.id}/fork`, { title, duration_ms: 180000 }), up = levelOf(v.doc) !== levelOf(p0.doc) ? '超过 2 分钟要用大师版，新的这一份已经是了。' : ''; if (on(`#/p/${v.id}/ending`, `《${title}》建好了，原片没有改动。`)) toast(`原片没有改动，已打开长片方案。${up}`) }) }, icon('copy', 16), full() ? '另存一份 3 分钟长片' : '另存一份 3 分钟长片，用大师版拍'))),
  back: ['上一步', () => go('people')], more: d.shots.length > 0 && ['分镜不动，下一步', () => go(long ? 'scenes' : 'place')], next: [d.shots.length ? '重新排分镜' : long ? '生成分场大纲' : '排出分镜', plan] }
}
const editScenes = (f, re = true) => { const s = clone(D().scenes); f(s); save({ scenes: s }); if (re) render() }
/** 改某一场，按编号找：填着的时候别处可能刚调过顺序 */
const editScene = (id, f, re = true) => { amend('scenes', id, (s, l) => { const x = clone(s); f(x, l); return x }); if (re) render() }
/** 排在时间上的每一段：各个镜头，加上还没有镜头的场次 */
const blocks = ({ scenes, shots }) => [...shots, ...scenes.filter((s) => !shots.some((x) => x.scene_id === s.id))].sort((a, b) => a.start_ms - b.start_ms || a.end_ms - b.end_ms)
/** 改某场时长：镜头按比例伸缩，每镜至少半秒；后面的整体顺移，台词跟着自己那一镜 */
const least = (s) => Math.max(1000, D().shots.filter((x) => x.scene_id === s.id).length * 500)
/** want：哪几场改成多长（毫秒）。一场的镜头按比例缩放，后面的场次顺延，台词跟着自己那一镜 */
function resize(want) {
  const d = D(), scenes = clone(d.scenes), shots = clone(d.shots); let t = 0; for (const s of scenes) if (s.id in want && want[s.id] < least(s)) { toast(`这一场最短 ${sec(least(s))} 秒${shots.some((x) => x.scene_id === s.id) ? `，里面有 ${shots.filter((x) => x.scene_id === s.id).length} 个镜头` : ''}。`); want[s.id] = least(s) }
  for (const s of scenes) {
    const own = shots.filter((x) => x.scene_id === s.id), old = s.end_ms - s.start_ms, len = want[s.id] ?? old, L = own.map((x) => (len === old ? x.end_ms - x.start_ms : Math.max(500, Math.round(((x.end_ms - x.start_ms) * len) / old / 100) * 100))); let over = L.reduce((a, x) => a + x, 0) - len
    // 凑整差出来的，先从最后一镜找补，不够再找最长的
    const trim = (k) => { const by = over > 0 ? Math.min(over, Math.max(0, L[k] - 500)) : over; L[k] -= by; over -= by; return by }; if (L.length && over) { trim(L.length - 1); while (over > 0 && trim(L.indexOf(Math.max(...L))) > 0); }
    let p = t; own.forEach((x, i) => { x.start_ms = p; p += L[i]; x.end_ms = p }); s.start_ms = t; t += len; s.end_ms = t; if (s.id in want) s.edited = true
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
  const drop = async (s) => { if (await confirm(`删除“${s.title}”？`, '这一场的镜头和台词会一起删掉，后面的场次往前移。', '删除')) { const s1 = find(d.scenes, s.id); if (!s1) return render(); const keep = d.lines.filter((l) => !(l.start_ms >= s1.start_ms && l.start_ms < s1.end_ms)); const len = s1.end_ms - s1.start_ms; const mv = (x) => (x.start_ms >= s1.end_ms ? { ...x, start_ms: x.start_ms - len, end_ms: x.end_ms - len } : x); redraw({ scenes: d.scenes.filter((x) => x.id !== s1.id).map(mv), shots: relink(d.shots.filter((x) => x.scene_id !== s1.id).map(mv), d.shots), lines: keep.map(mv) }) } }
  const more = () => { const id = nid(d.scenes, 'S'), len = 10000; redraw({ scenes: [...d.scenes, { id, edited: true, title: '新的一场', start_ms: sum, end_ms: sum + len, event: '', purpose: '', carry: '', place: clone(d.scenes.at(-1).place), env: [], picks: [], changes: [], knows: [] }], shots: [...d.shots, { id: `${id}-H01`, scene_id: id, title: '新镜头', start_ms: sum, end_ms: sum + len, actors: [], action: '', camera: '', light: '', sound: '', state_in: d.shots.at(-1)?.state_out || '', state_out: '', still: '', still_prev: [], picks: [], acting: [], note: '', prompt: '' }] }) }
  /** 一场一张大卡：画面占一半，场号像场记板那样压在画面上，能拖着换位置；底下是这一场的几个镜头 */
  const picOf2 = (s) => s.place.asset || d.shots.find((x) => x.scene_id === s.id && x.still)?.still || ''
  const row = (s, i) => {
    const pic = picOf2(s), len = s.end_ms - s.start_ms, put = (k) => (e) => editScene(s.id, (x) => Object.assign(x, { [k]: e.target.value, edited: true }), false), last = i === d.scenes.length - 1, own = d.shots.filter((x) => x.scene_id === s.id)
    const say = (k, ic, l, ph) => h('label', {}, h('span', {}, icon(ic, 15), l), h('textarea', { rows: 1, value: s[k], 'aria-label': l, placeholder: ph, oninput: put(k) }))
    const el = h('article', { class: 'bout', 'data-id': s.id, ...barOf(pic), ondragover: (e) => { if ([...e.dataTransfer.types].includes('yy/scene')) { e.preventDefault(); el.classList.add('over') } }, ondragleave: () => el.classList.remove('over'), ondrop: (e) => { el.classList.remove('over'); const from = d.scenes.findIndex((x) => x.id === e.dataTransfer.getData('yy/scene')); if (from < 0) return; e.preventDefault(); if (from !== i) reorder(d.scenes[from].id, i - from) } },
      h('div', { class: 'pic' }, pic ? img(pic, '', '', 1280) : h('div', { class: 'ph' }), h('i', { class: 'no', draggable: d.scenes.length > 1 ? 'true' : null, title: d.scenes.length > 1 ? '拖动换位置' : null, 'aria-hidden': 'true', ondragstart: (e) => { e.dataTransfer.setData('yy/scene', s.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setDragImage(el, 20, 20); el.classList.add('drag') }, ondragend: () => el.classList.remove('drag') }, String(i + 1)), h('span', { class: 'tag' }, `${tc(s.start_ms)}–${tc(s.end_ms)}`)),
      h('div', { class: 'txt' }, h('div', { class: 'flex nw' }, h('input', { type: 'text', class: 'nm', value: s.title, 'aria-label': '场次名', placeholder: '场次名', oninput: put('title') }), h('div', { class: 'acts' }, only(i > 0, ib('up', '上移', () => reorder(s.id, -1))), only(!last, ib('dn', '下移', () => reorder(s.id, 1))), only(d.scenes.length > 1, ib('trash', '删除', () => drop(s))))),
        say('event', 'bolt', '发生的事', '这一场里谁做了什么'), say('carry', last ? 'heart' : 'chain', last ? '留到最后的' : '下一场要接住', last ? '观众最后记住什么' : '人停在哪里，手里拿着什么'),
        h('div', { class: 'foot' }, stepper(len, { least: least(s), name: `第 ${i + 1} 场`, set: (ms) => resize({ [s.id]: ms }) }), h('span', { class: 'dim' }, '秒'), own.length > 0 && h('a', { class: 'reelet', href: `#/p/${G.p.id}/shots`, 'aria-label': `这一场的 ${own.length} 个镜头`, onclick: () => { G.ui.shot = G.ui.mark = own[0].id } }, own.slice(0, 6).map((x) => (x.still || pic ? img(x.still || pic, '', '', 320) : h('i', {}))), h('span', {}, `${own.length} 镜`)))))
    return el
  }
  const bar = sceneBar(d.scenes, { hue: (s) => barOf(picOf2(s)), least, pick: (s) => { const e = document.querySelector(`.bout[data-id="${CSS.escape(s.id)}"]`); e?.scrollIntoView({ block: 'center', behavior: 'smooth' }); e?.querySelector('textarea')?.focus({ preventScroll: true }) }, done: (i, ms) => resize({ [d.scenes[i].id]: ms - d.scenes[i].start_ms, [d.scenes[i + 1].id]: d.scenes[i + 1].end_ms - ms }) })
  return { title: d.scenes.length > 1 ? `${d.scenes.length} 场戏，各拍多久？` : '这一场拍多久？', head: [badge(`${sec(sum)} / ${sec(d.duration_ms)} 秒`)], body: [issues(dv, (x) => x.kind === 'scene'), sum !== d.duration_ms && banner(`分场合计 ${sec(sum)} 秒，和片长差 ${sec(Math.abs(sum - d.duration_ms))} 秒。`, true, link('按比例对齐', async () => { const i = await issueNow('timeline'); if (i) redraw(i.options[0].patch); else if (i === null) render() }), link('把片长改成合计', () => redraw({ duration_ms: sum }))), h('div', { class: 'deck top' }, d.shots.length ? strip(d.shots, { lit: () => true, over: bar, pick: () => go('shots') }) : h('div', { class: 'strip' }, ruler(sum), bar)), h('div', { class: 'bouts', 'data-n': d.scenes.length }, d.scenes.map(row), h('button', { type: 'button', class: 'bout new', onclick: act(single(more)) }, icon('slate', 26), h('b', {}, '加一场')))], status: old().length ? `${old().length} 场改过内容，下一步会更新它们的镜头` : '', back: ['上一步', () => go('ending')], next: [`下一步：${peopled() && full() ? '变化' : '场景'}`, next] }
}
S.changes = () => {
  const d = D(); if (!d.scenes.length) return { title: '人物变化', body: hollow('先有分场，再记录谁在什么时候知道了什么。'), next: ['去看分场', () => go('scenes')] }
  if (!d.actors.length) return { title: '人物变化', body: hollow('这部片没有人物，这一步可以跳过。'), back: ['去添加人物', () => go('people')], next: ['下一步，场景', () => go('place')] }
  const seen1 = (s) => s.place.asset || d.shots.find((x) => x.scene_id === s.id && x.still)?.still || ''
  const who = [{ id: '', name: '观众' }, ...d.actors], row = (s, k, one, p, re) => editScene(s.id, (x) => (x[k] = x[k].map((y) => (y.id === one.id ? { ...y, ...p } : y))), re), drop = (s, k, one) => editScene(s.id, (x) => (x[k] = x[k].filter((y) => y.id !== one.id)))
  const line = (s, k, one, f, l, ph) => h('label', { class: f }, l && h('span', {}, l), h('textarea', { rows: 1, value: one[f], 'aria-label': l || '知道什么', placeholder: ph, oninput: (e) => row(s, k, one, { [f]: e.target.value }, false) }))
  /** 这个人到这一场为止知道过事没有：知道以前他的线是虚的，知道以后变实 */
  const since = (a) => d.scenes.findIndex((s) => s.knows.some((k) => (k.who || '') === a.id && k.text) || s.changes.some((c) => c.actor_id === a.id))
  /** 一格：线上的一站，挂着他在这一场里知道了什么、变成了怎样 */
  const cell = (s, a, i, from) => h('div', { class: `k-c${from >= 0 && i > from ? ' lit' : from === i ? ' turnon' : ''}`, 'data-id': `${s.id}/${a.id || 'all'}` },
    h('div', { class: 'stop' }, h('i', { 'aria-hidden': 'true' }), h('button', { type: 'button', onclick: act(single(() => editScene(s.id, (x, l) => x.knows.push({ id: nid(l.flatMap((x) => x.knows), 'K'), who: a.id, text: '' })))) }, icon('eye', 15), '知道了'), a.id && h('button', { type: 'button', onclick: act(single(() => editScene(s.id, (x, l) => x.changes.push({ id: nid(l.flatMap((x) => x.changes), 'X'), actor_id: a.id, before: '', event: '', after: '' })))) }, icon('fork', 15), '变了')),
    s.knows.filter((k) => (k.who || '') === a.id).map((k) => h('div', { class: 'k-i', 'data-id': k.id }, icon('eye', 16), line(s, 'knows', k, 'text', '', '以为他已经上了船'), ib('x', '删掉这一条', () => drop(s, 'knows', k)))), a.id && s.changes.filter((c) => c.actor_id === a.id).map((c) => h('div', { class: 'k-i turn', 'data-id': c.id }, line(s, 'changes', c, 'before', '之前', '还没认出恩人'), line(s, 'changes', c, 'event', '触发', '听到对方的声音'), line(s, 'changes', c, 'after', '之后', '收招，改为防守'), ib('x', '删掉这处变化', () => drop(s, 'changes', c)))))
  return { title: '谁在什么时候知道了什么？', body: h('div', { class: 'scroll', onscroll: (e) => e.currentTarget.firstElementChild.classList.toggle('slid', e.currentTarget.scrollLeft > 4) /* 往右划了，头像那一列才垫底色 */ }, h('div', { class: 'know', 'data-n': d.scenes.length, style: `--n:${d.scenes.length}` }, h('div', { class: 'k-r head-r' }, h('span'), d.scenes.map((s, i) => h('div', { class: 'k-s', ...barOf(seen1(s)) }, seen1(s) ? img(seen1(s), '', '', 1280) : h('div', { class: 'ph' }), h('div', {}, h('b', {}, h('i', {}, String(i + 1)), s.title), h('small', {}, `${tc(s.start_ms)}–${tc(s.end_ms)}`))))),
    who.map((a) => { const from = since(a); return h('div', { class: 'k-r', ...(a.id ? hueOf(a.id) : { style: '--who:#e5d6b6' }) }, h('div', { class: 'k-w' }, a.id && face(a) ? img(face(a), '', '', 320) : h('i', { 'aria-hidden': 'true' }, a.id ? [...(a.name || '？')][0] : icon('eye', 20)), h('b', {}, a.name || '未命名')), d.scenes.map((s, i) => cell(s, a, i, from))) }))), back: ['上一步', () => go('scenes')], next: ['下一步：场景', () => go('place')] }
}
/** 改这里会牵连哪些镜头 */
export const impact = async (kind, id = '', scene_id = '') => { await flush(); const m = await post('/impact', { project_id: G.p.id, kind, id, scene_id }); return touched(m) }
/** 会动到哪些：每一镜一个小格，要更新、要复查、能沿用各是一种颜色 */
/** 几个编号连成一句：挨着的三个以上写成“4 到 19” */
const runs = (l) => { const out = []; for (const n of l.map(Number).sort((a, b) => a - b)) { const r = out.at(-1); if (r && n === r[1] + 1) r[1] = n; else out.push([n, n]) } return `第 ${out.map(([a, b]) => (b - a > 1 ? `${a} 到 ${b}` : b > a ? `${a}、${b}` : a)).join('、')}\u00a0镜` }
const touched = (m) => { const n = D().shots.length, of = (l, c) => l.map((k) => [k, c]), at = new Map([...of(m.reuse, 'ok'), ...of(m.review, 'see')]); return h('div', { class: 'touched' }, n > 0 && h('div', { class: 'cells3', 'aria-hidden': 'true' }, D().shots.map((s, i) => h('span', { class: at.get(i + 1) || at.get(String(i + 1)) || null }, small2(s.still)))), kv('需要更新', m.update), kv('需要复查', m.review.length ? runs(m.review) : '无', 'gold'), kv('可以沿用', m.reuse.length ? runs(m.reuse) : '无'), kv('保持不变', m.keep)) }
/** 场景的局部图：门牌、桌面、关键道具。生成时和主场景图一起发给模型 */
function details(s) {
  const l = s.place.more || [], put = (f, re) => editScene(s.id, (x) => (x.place.more = f(x.place.more || [])), re), add = (v, note = '') => v && G.p && put((l) => [...l, { id: nid(l, 'M'), asset: v, note }])
  return h('div', {}, hd('局部图', 'search', '门牌、桌面、关键道具'), l.map((m) => h('div', { class: 'flex nw', style: 'margin-bottom:8px', 'data-id': m.id }, img(m.asset, m.note, 'thumb'), h('input', { type: 'text', value: m.note, placeholder: '这张图是什么', 'aria-label': '局部说明', oninput: (e) => put((l) => l.map((x) => (x.id === m.id ? { ...x, note: e.target.value } : x)), false) }), ib('trash', '去掉这张局部图', () => put((l) => l.filter((x) => x.id !== m.id))))), l.length < 4 && btn('＋ 加一张局部图', async () => { let n = ''; const f = field('拍的是什么？', '', (v) => (n = v), { ph: '门口褪色的手写招牌' }); if ((await modal('加一张局部图', h('div', {}, f, egs('常拍的几样', [['door', 'teal', '门牌招牌', '门口的招牌', 'scene-oldstreet'], ['board', 'amber', '桌面摆设', '桌面上的东西', 'voice.tone.6'], ['bag', 'orange', '关键道具', '故事里的关键道具', 'persona.promise.6'], ['lamp', 'violet', '光的来源', '照亮这里的那盏灯', 'persona.habit.6']], (x) => { n = $('input', f).value = x; $('input', f).focus() })), [['取消', false], ['选图片', true, 'p']], false, false, () => n.trim())) !== true) return; add(await pickImage('选择局部图', { target: { type: 'scene', scene_id: s.id, part: n }, note: n }), n) }, 's'))
}
/** 两场拍的是同一处、同样的天气光线：a 这一场用 b 的场景图就够（和服务端 plan.rs 的 same_place 一样）。a 自己没写描述的（或者是图库顺手填的）跟着 b；写了不一样的，就是另一个样子 */
const samePlace = (a, b) => { const t = (s, k) => (s.place[k] || '').trim(), airOf = (s) => JSON.stringify(s.env.map((x) => x.text).sort()), near = (k) => !t(a, k) || t(a, k) === t(b, k), lib = (v) => !v || C().places.some((x) => x.words === v); return !!t(a, 'name') && t(a, 'name') === t(b, 'name') && (near('desc') || (lib(t(a, 'desc')) && lib(t(b, 'desc')))) && near('note') && airOf(a) === airOf(b) }
S.place = () => {
  const d = D()
  // 下面两处是页面自己补的，不是人改的：和别处撞上了也不拿来问
  // 故事里说过的天气、时间：没说在哪里也先记上
  const air = d.facts.filter((x) => ['天气', '时间'].includes(x.label)).map((f) => G.cat.terms.find((x) => x.group === 'env' && (x.name === f.value || x.aliases.includes(f.value)))).filter(Boolean).map(pickOf).map((x, i, l) => (['正午', '午后'].includes(x.name) && l.some((y) => ['小雨', '暴雨', '飘雪', '薄雾', '阴天'].includes(y.name)) ? { ...x, text: x.name } : x)) // 下着雪的中午没有直射的阳光，只写时段
  if (!d.scenes.length) save({ scenes: [{ id: 'S01', title: '主场景', start_ms: 0, end_ms: d.duration_ms, purpose: '', event: '', carry: '', place: { name: '', desc: '', asset: '', note: '' }, env: air, picks: [], changes: [], knows: [] }] }, 500, true)
  const said = d.facts.find((x) => x.label === '地点')?.value
  if (said && D().scenes.length === 1 && !D().shots.length && !D().scenes[0].place.name && !G.ui.placed) { // 排过分镜的，服务端已经照故事填过，故事里不止一处时留着给人选
    G.ui.placed = true; const l = clone(D().scenes); l[0].place.name = said; if (!l[0].title || l[0].title === '主场景') l[0].title = said; for (const t of air) if (!l[0].env.some((e) => e.id === t.id)) l[0].env.push(t); save({ scenes: l }, 500, true) }
  if (!find(D().scenes, G.ui.scene)) G.ui.scene = D().scenes[0]?.id
  const i = D().scenes.findIndex((s) => s.id === G.ui.scene), s = D().scenes[i]
  const set = (p, re) => editScene(s.id, (x) => Object.assign(x.place, p), re), at = () => find(D().scenes, s.id)
  // 从图库里挑图：名字和描述是自己写的就留着，空着的、或者还是图库里另一张的，才换成这一张的
  const fromLib = (p) => { const free = (k, v) => !at().place[k].trim() || C().places.some((x) => x[v] === at().place[k]); return { ...(free('name', 'name') ? { name: p.name } : {}), ...(free('desc', 'words') ? { desc: p.words } : {}) } }
  const setImg = async (asset, o = {}) => { if (!G.p || !at()) return; const n = D().shots.filter((x) => x.scene_id === s.id && x.still).length; if (n && at().place.asset && !(await confirm('更换场景图？', await impact('scene', s.id), '更换'))) return; if (!G.p || !at()) return
    const was = at().place.asset, old1 = clone(at()), me = { ...at(), place: { ...at().place, ...o } }, moved1 = !!o.name && o.name !== old1.place.name /* 图库顺手换了名字，就是换了地方 */, near = D().scenes.filter((x) => x.id !== s.id && x.place.asset !== asset && samePlace(x, moved1 ? me : old1)), put = (l) => { const on = new Set(l.map((x) => x.id)); save({ shots: D().shots.map((x) => (on.has(x.scene_id) ? { ...x, still_ok: false } : x)) }); editScenes((all) => all.forEach((x) => { if (on.has(x.id)) Object.assign(x.place, { asset }, o.desc && { desc: o.desc }) })) }, no = (l) => `第 ${l.map((x) => D().scenes.findIndex((y) => y.id === x.id) + 1).join('、')} 场`
    const none = near.filter((x) => !x.place.asset), old = near.filter((x) => was && x.place.asset === was); save({ shots: D().shots.map((x) => (x.scene_id === s.id ? { ...x, still_ok: false } : x)) }); set({ asset, ...o }, true); if (none.length) put(none)
    if (old.length) toast(`${no(old)}也在这里，用的还是原来那张。`, false, ['一起换', () => put(old)]); else if (none.length) toast(`${no(none)}也在这里，一起用上了这张。`)
  }
  // 地点、时段只能各选一个，选了新的换掉旧的
  const single = ['env.place', 'env.time'], putEnv = (v) => { const add = v.find((x) => !s.env.includes(x)), g = add && single.find((k) => add.id.startsWith(k + '.')); editScene(s.id, (x) => (x.env = g ? v.filter((x) => x === add || !x.id.startsWith(g + '.')) : v)) }
  return { title: '这场戏在哪里拍？', head: [((l) => gated(l.length ? `画齐 ${l.length} 场的场景图` : '画齐场景图', !l.length && '每一场都有场景图了。', () => {
    // 同一处已经有图的直接用上，都还没有的只画一张：不重复花钱，几场看上去也是同一个地方
    const has = (x) => D().scenes.find((y) => y.place.asset && samePlace(x, y)), left = D().scenes.filter((x) => !x.place.asset), got = left.filter(has).length; if (got) editScenes((all) => all.forEach((x) => { const y = !x.place.asset && has(x); if (y) Object.assign(x.place, { asset: y.place.asset }, !x.place.desc.trim() && { desc: y.place.desc }) }))
    const n = left.length - got, one = D().scenes.filter((x) => !x.place.asset).filter((x, i, o) => !o.slice(0, i).some((y) => samePlace(x, y))); if (!n) return toast(`${got} 场和别的场在同一处，用上了那张图，没有再画。`)
    return drawBatch('画齐场景图', [[one.length < n ? `${n} 场还没有场景图。在同一处的共用一张，画 ${one.length} 张就够。` : `${n} 场还没有场景图，各画一张。`, one.map((x) => ({ type: 'scene', scene_id: x.id }))]], '按每场写的地点、天气和光线来画，没写的请先补上。')
  }, 's'))(D().scenes.filter((x) => !x.place.asset)), D().scenes.length > 1 && badge(`第 ${i + 1} 场`)], body: h('div', { class: 'g2', 'data-id': s.id }, ((row, box = monitor(s.place.asset ? img(s.place.asset, s.place.name) : h('div', { class: 'loading' }, '挑一张、上传，或生成'), { tag: s.place.name, under: [D().scenes.length > 1 && sceneLane(D().scenes, s.id, (x) => { G.ui.scene = x.id; render() }), takes(s.env, putEnv, { loose: 1, empty: `从${beside()}挑天气和光线` }), shelf(row, 'place')] })) => (tryOn(row, box.querySelector('.media'), box.querySelector('.media>.tag')), sky(box, s.env.map((x) => x.id))))(h('div', { class: 'g4 three' }, h('button', { type: 'button', class: 'pick make', onclick: act(async () => { const v = await pickImage('选择场景图', { target: { type: 'scene', scene_id: s.id }, lib: C().places, used: [s.place.asset].filter(Boolean) }); if (v) { const p = C().places.find((x) => 'lib:' + x.img === v); await setImg(v, p ? fromLib(p) : {}) } }) }, icon('plus', 20), h('b', {}, '上传或生成')), C().places.map((p) => card(p, s.place.asset === 'lib:' + p.img || (!s.place.asset && s.place.name === p.name), () => setImg('lib:' + p.img, fromLib(p)))))),
    h('div', { class: 'card' }, crown('place', s.place.name || '还没定地点', D().scenes.length > 1 ? `第 ${i + 1} 场　${s.title}` : s.title),
      h('div', { class: 'g2' }, field('地点', s.place.name, (v) => set({ name: v }, false), { ph: '巷口的小面馆' }), field('场次名', s.title, (v) => editScene(s.id, (x) => (x.title = v), false))),
      hd('时段、天气和光线', 'sun'), lexPanel(['env'], s.env, putEnv, 'env', { bare: 1 }), field('画面描述', s.place.desc, (v) => set({ desc: v }, false), { area: 1, rows: 2, mic: 1 }), field('空间位置（谁在哪一侧、往哪边走）', s.place.note, (v) => set({ note: v }, false), { ph: '门在右侧，人从左边走进来' }), details(s))),
    back: ['上一步', () => go(D().scenes.length > 1 ? (peopled() ? 'changes' : 'scenes') : 'ending')], next: ((to) => [`下一步：${{ lines: '台词', fight: '动作运镜', emotion: '表演' }[to]}`, () => go(to)])(!full() ? 'lines' : isAction() ? 'fight' : peopled() ? 'emotion' : 'lines') }
}
S.emotion = () => {
  const d = D(); if (!d.actors.length) return { title: '细化表演', body: hollow('这部片没有人物，这一步可以跳过。'), back: ['去添加人物', () => go('people')], next: ['台词与声音', () => go('lines')] }
  if (!d.shots.length) return { title: '细化表演', body: hollow('先排出分镜，再给每个人安排表情和动作。'), back: ['跳过', () => go('lines')], next: ['去排分镜', () => go('ending')] }
  if (!find(d.shots, G.ui.shot)) G.ui.shot = d.shots[0].id
  const n = d.shots.findIndex((s) => s.id === G.ui.shot), s = d.shots[n], cast = d.actors.filter((a) => s.actors.includes(a.id)), a = cast.find((x) => x.id === G.ui.actor) || cast[0], ac = s.acting.find((x) => x.actor_id === a?.id) || { actor_id: a?.id, picks: [], note: '', strength: '', cue: '', gaze: '', reply: '' }
  const set = (p, re) => { amend('shots', s.id, (x) => ({ ...x, still_ok: false, acting: x.acting.some((y) => y.actor_id === a.id) ? x.acting.map((y) => (y.actor_id === a.id ? { ...y, ...p } : y)) : [...x.acting, { ...ac, ...p }] })); if (re) render() }
  const hue = a ? hueOf(a.id) : {}, others = cast.filter((x) => x.id !== a?.id), LV = [['', '不指定', 0], ['克制', '克制', 1], ['适中', '适中', 2], ['外放', '外放', 3]]
  const mon = rig(monitor(shotPic(s), { tag: shotTag(s), over: a && face(a) && h('span', { class: 'closeup', ...hue, 'aria-hidden': 'true' }, img(face(a), '', '', 640)), under: [a && h('div', { class: 'act-line', 'data-id': `${s.id}/${a.id}`, ...hue }, takes(ac.picks, (v) => set({ picks: v }, true), { empty: `从${beside()}挑表情和动作`, lead: [slot('ear', '听见、看见什么', ac.cue, (v) => set({ cue: v }), '身后的快门声')], tail: [slot('eye', '眼睛看着', ac.gaze, (v) => set({ gaze: v }), others[0]?.name || '开远的船'), others.length > 0 && slot('users', '对方怎么回应', ac.reply, (v) => set({ reply: v }), '把相机递给他')] })), strip(d.shots, { on: n, pick: (i, x) => { G.ui.shot = x.id; render() } })] }))
  return { title: a ? `${a.name || '这个角色'}在这一镜怎么演？` : '这一镜没有人物', head: [badge(`第 ${n + 1} 镜　${tc(s.start_ms)}–${tc(s.end_ms)}`)], body: h('div', { class: 'g12' }, mon, h('div', { class: 'card', 'data-id': `${s.id}/${a?.id || ''}` },
    crown('emotion', a?.name || '空镜', s.action), hd('谁在画面里', 'users'), mugs(d.actors, s.actors, (id) => { const now = find(D().shots, s.id).actors; amend('shots', s.id, { actors: now.includes(id) ? now.filter((x) => x !== id) : D().actors.filter((x) => x.id === id || now.includes(x.id)).map((x) => x.id) }); render() }, { multi: true, label: '谁在画面里' }),
    a && [cast.length > 1 && [hd('先写谁', 'edit'), mugs(cast, a.id, (v) => { G.ui.actor = v; render() }, { label: '先写谁' })], hd('情绪和动作', 'smile'), lexPanel(['emotion', 'face', 'body', 'voice'], ac.picks, (v) => set({ picks: v }, true), 'emotion', { bare: 1 }),
      hd('演到几分', 'bars'), h('div', { class: 'levels', role: 'radiogroup', 'aria-label': '演到几分' }, LV.map(([k, t, l]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String((ac.strength || '') === k), class: (ac.strength || '') === k ? 'on' : null, onclick: act(() => set({ strength: k }, true)) }, h('i', { 'aria-hidden': 'true' }, [1, 2, 3].map((x) => h('u', { class: x <= l ? 'on' : null }))), t))),
      field('再补一句', ac.note, (v) => set({ note: v }), { area: 1, rows: 2, ph: '别哭出声，眼泪不要落下来', mic: 1 })])), back: ['上一步', () => go('place')], next: n + 1 < d.shots.length ? ['下一镜', () => { G.ui.shot = d.shots[n + 1].id; render() }] : ['下一步：动作运镜', () => go('fight')], more: n + 1 < d.shots.length && ['去写台词', () => go('lines')] }
}
S.fight = (dv) => {
  const d = D(); if (!d.scenes.length) return { title: '选择招式、破坏和运镜', body: hollow('先定下场景，再给每一场选招式和运镜。'), back: ['上一步', () => go('place')], next: ['去定场景', () => go('place')] }
  if (!find(d.scenes, G.ui.scene)) G.ui.scene = d.scenes[0].id
  const i = d.scenes.findIndex((s) => s.id === G.ui.scene), s = d.scenes[i], shots = d.shots.filter((x) => x.scene_id === s.id), at = shots.find((x) => x.id === G.ui.fshot)
  const picks = at ? at.picks : s.picks
  const set = (v) => { if (!at) return editScene(s.id, (x) => (x.picks = v)); amend('shots', at.id, { picks: v }); render() }
  const names = d.actors.map((a) => a.name || '未命名')
  const after = !isAction() ? 'lines' : names.length ? 'positions' : 'timing'
  // 每一格底下：谁出招、对谁；运镜从哪到哪
  const who2 = (p, put, k, l) => select([['', '不指定', { ic: 'users', c: 'sand' }], ...d.actors.map((a) => [a.id, a.name || '未命名', { img: face(a), ic: 'user', c: G.who(a.id) || 'red' }])], p[k] || '', (v) => put({ [k]: v }), 'sm', `${p.name}：${l}`)
  const bind = (p, put) => (p.id.startsWith('fight.') && !p.id.startsWith('fight.rule.') && names.length > 1 ? h('div', { class: 'vs' }, h('small', { 'aria-hidden': 'true' }, '出招'), who2(p, put, 'by', '谁出招'), h('small', { 'aria-hidden': 'true' }, '对谁'), who2(p, put, 'to', '对谁')) : SPAN(p) ? h('input', { type: 'text', class: 'sm span', value: p.span || '', maxlength: 40, placeholder: SPAN(p), 'aria-label': `${p.name}　${SPAN(p)}`, onchange: (e) => put({ span: e.target.value.trim() }) }) : null)
  const act1 = picks.map((p) => p.id).filter(moves), mon = rig(monitor(img(at?.still || shots.find((x) => x.still)?.still || s.place.asset || 'lib:act-cloud', ''), { cls: 'rigged', tag: at ? at.title : s.title, over: [h('i', { class: 'corners', 'aria-hidden': 'true' }), way(act1.at(-1)), !act1.length && h('i', { class: 'cross', 'aria-hidden': 'true' }), act1.length > 0 && h('button', { class: 'demo', type: 'button', onclick: act(() => reel(mon, act1)) }, icon('play', 14), '连着看一遍')], under: [takes(picks, set, { bind, empty: `从${beside()}挑招式和运镜` }), d.shots.length ? strip(d.shots, { on: at ? d.shots.indexOf(at) : -1, lit: (x) => x.scene_id === s.id, over: d.scenes.length > 1 && sceneLane(d.scenes, s.id, (x) => { G.ui.scene = x.id; G.ui.fshot = ''; render() }), pick: (k, x) => { G.ui.scene = x.scene_id; G.ui.fshot = x.id === at?.id ? '' : x.id; render() } }) : d.scenes.length > 1 && sceneLane(d.scenes, s.id, (x) => { G.ui.scene = x.id; render() })] }))
  return { title: at ? '这一镜怎么打、怎么拍？' : '这一场怎么打、怎么拍？', head: [d.scenes.length > 1 && badge(`第 ${i + 1} 场　${s.title}`)], body: h('div', { class: 'g12' }, mon, h('div', { class: 'card' }, crown('fight', at ? `第 ${d.shots.indexOf(at) + 1} 镜` : '整场', at ? at.title : '选好的按先后落到各镜'),
    issues(dv, (x) => ['conflict', 'needs', 'pick'].includes(x.kind)), shots.length > 0 && h('div', { class: 'levels two', role: 'radiogroup', 'aria-label': '写到哪里' }, [['整场都用', '', 'film'], [at ? '只写这一镜' : '只写一镜', at?.id || shots[0].id, 'crop']].map(([n, v, ic]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(!v === !at), class: !v === !at ? 'on' : null, onclick: act(() => { G.ui.fshot = v; render() }) }, icon(ic, 16), n))),
    at && names.length > 1 && [hd('谁出镜', 'users'), mugs(d.actors, at.actors, (id) => { const now = find(D().shots, at.id).actors; amend('shots', at.id, { actors: now.includes(id) ? now.filter((x) => x !== id) : D().actors.filter((x) => x.id === id || now.includes(x.id)).map((x) => x.id) }); render() }, { multi: true, label: '谁出镜' })], hd('挑动作和镜头', 'bolt'), lexPanel(['fight', 'cam', 'impact', 'fx'], picks, set, 'fight', { bare: 1 }))), back: ['上一步', () => go(full() && D().actors.length ? 'emotion' : 'place')], next: d.shots.length ? [`下一步：${{ lines: '台词', positions: '站位', timing: '时间' }[after]}`, () => go(after)] : ['排出分镜', () => replan({ to: after })] }
}
/** 检查项：标题、原因、可选处理。确认前不改原稿 */
export function issues(dv, f = () => true) {
  const l = (dv?.issues || []).filter(f); if (!l.length) return null
  return h('div', { class: 'issues' }, l.map((x) => banner(h('span', {}, h('b', {}, x.title), h('span', {}, `　${x.detail}`)), x.level !== 'info', x.options.length ? link('处理', () => resolve(x)) : x.step && link('去看看', () => look(x)))))
}
/** 去处理这一条：换到那一页，停在说的那一句、那一镜，亮一下。人就在那一页的，直接滚过去 */
function look(x) {
  const to = `#/p/${G.p.id}/${{ outline: 'shots', looks: 'people', length: 'length', type: 'type', medium: 'medium', style: 'style', place: 'place', fight: 'fight', emotion: 'emotion', lines: 'lines', timing: 'timing', paste: 'paste', story: 'ending', sound: 'sound' }[x.step] || 'shots'}`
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
    const l = y.options, box = h('div', {}), draw = () => box.replaceChildren(...(again ? [banner('刚才内容又变过，下面是按现在的内容重新算的，请再看一遍。')] : []), banner(y.detail, true), ...l.map((o, i) => opt(o.label, o.hint, i === k, () => { k = i; draw() })), l[k] ? l[k].preview && h('div', { class: 'kv' }, h('span', {}, '变更预览'), h('span', { class: 'gold' }, l[k].preview)) : h('p', { class: 'dim small' }, '选一个，下面会写出改完是什么样。')); draw()
    if (!(await modal(y.title, box, [['暂不修改', false], [l.length === 1 && !l[0].preview ? l[0].label : '确认替换', () => (l[k] ? true : (toast('先选一个。', true), false)), 'p']]))) return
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
/** 同一句“你怎么在这儿？”，各说各的：选哪种话，一看就知道听起来什么样 */
const SAMPLE = { 'zh-CN': '“你怎么在这儿？”', 'zh-shandong': '“你咋在这儿来？”', 'zh-dongbei': '“你咋搁这儿呢？”', 'zh-sichuan': '“你咋个在这儿喃？”', yue: '“你做乜喺度呀？”', en: '“What are you doing here?”', ja: '“どうしてここに？”' }
const PLACE1 = { 'zh-CN': '/img/term/talk.5.webp', 'zh-shandong': '/img/term/env.time.3.webp', 'zh-dongbei': '/img/term/env.weather.4.webp', 'zh-sichuan': 'lib:scene-bridge', yue: 'lib:style-hkneon', en: 'lib:style-noir', ja: 'lib:style-fresh' }
const TONE = { 自然: ['平常说话', 'talk.2'], 轻声: ['压低了说', 'voice.tone.5'], 惊喜: ['又惊又喜，音往上走', 'emotion.surprise.3'], 急切: ['赶着要说完', 'emotion.hope.1'], 低沉: ['沉在胸口里', 'env.light.5'], 温柔: ['放软了说', 'persona.warm.2'], 哽咽: ['带着哭腔', 'voice.cry.1'], 喊: ['用足了力气', 'emotion.high.3'] }
S.lines = (dv, ex) => {
  let voices = ex.voices; const d = D(), zh = d.language.default === 'zh', langs = [...C().dialects.map((x) => [x.id, x.name, { g: '汉语', say: SAMPLE[x.id], img: PLACE1[x.id] }]), ...C().langs.filter((x) => x.id !== 'zh').map((x) => [x.id, x.name, { ic: 'globe', c: 'blue', say: SAMPLE[x.id], img: PLACE1[x.id] }])], speak = { 汉语: { img: 'lib:scene-oldstreet', say: '普通话和四种方言' } }, tongue = (id) => (find(C().dialects, id) || find(C().langs, id))?.name
  const est = (id) => dv.lines.find((x) => x.id === id)
  const actorsList = [...d.actors.map((a) => [a.id, a.name || '未命名', { img: face(a), ic: 'user', c: G.who(a.id) || 'red', say: a.relation || '' }]), ['narrator', '旁白', { ic: 'mic', c: 'sand', say: '画面外的声音' }]]
  const listen = async (l) => {
    if (l.audio) { await play(l.audio); return setLine(l.id, { heard: true }) }
    const lg = est(l.id)?.est.lang || 'zh-CN', bcp = [...C().dialects, ...C().langs].find((x) => x.id === lg)?.bcp || 'zh-CN'; if (!window.speechSynthesis) return toast('这个浏览器不能试读。', true)
    const v = speechSynthesis.getVoices().find((x) => x.lang.toLowerCase() === bcp.toLowerCase()); if (!v && lg !== 'zh-CN' && lg.startsWith('zh-')) toast('这台设备没有对应方言的声音，不会改用普通话冒充。请录一句，或接入配音音色。', true)
    else { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(l.text); u.lang = bcp; if (v) u.voice = v; u.rate = { slow: 0.8, fast: 1.2 }[l.speed] || 1; speechSynthesis.speak(u); toast('这是浏览器试读，只用来听停顿，不会用在成片里。') }
  }
  // 单句 > 角色 > 旁白；模型服务已经没有的音色当作没选
  const has = (v) => (voices.voices.some((x) => x.id === v) ? v : ''), voiceOf = (l) => has(l.voice) || has(l.actor_id === 'narrator' ? D().language.voice : find(D().actors, l.actor_id)?.voice), vname = (v, none) => find(voices.voices, v)?.name || none
  const setVoice = (who, v) => who === 'narrator' ? save({ language: { ...D().language, voice: v } }) : setActor(who, { voice: v })
  const voiceBtn = (label, cur, none, f) => btn(vname(has(cur), none), async () => { const v = await pickVoice(voices.voices, has(cur), '先不指定'); if (v !== null) { f(v); render() } }, 's')
  const stale = (l) => l.audio && !l.original_voice && est(l.id)?.key !== l.audio_for
  // 还没配的。上次说不准扣没扣积分的（odd）不放进整批里：先到模型服务后台核对，再一句句配
  const none = L().filter((l) => l.text.trim() && !(l.actor_id === 'narrator' && d.language.narrator === 'off') && (!l.audio || stale(l))), odd = none.filter((l) => est(l.id)?.doubt), todo = none.filter((l) => !odd.includes(l)), hid = d.language.narrator === 'off' ? L().filter((l) => l.actor_id === 'narrator' && l.text.trim() && (!l.audio || stale(l))).length : 0
  /** 打开这一页时没取到音色的，要用时再取一次；还是取不到就说原因 */
  const got = async () => { if (voices.lost) voices = await voiceList(); if (voices.lost) toast(`没有取到音色：${voices.lost}`, true); return !voices.lost }
  /** 一次把没配的都配好：先给每个说话的人定音色，再一句句做；中途失败的留着，说明是哪几句 */
  /** 配这一句要多少积分：服务端按估出来的长度算好的 */
  const priceOf = (l) => find(dv.lines, l.id)?.points || 1
  const dubAll = async () => {
    await flush(); if (!(await got())) return; const me = (await get('/me').catch(() => ({}))).user; if (me) G.me = me; const who = [...new Set(todo.filter((l) => !has(l.voice)).map((l) => l.actor_id))], box = h('div'), nm = (id) => find(d.actors, id)?.name || (id === 'narrator' ? '旁白' : id ? '未命名' : '没写是谁说的'), now = (id) => has(id === 'narrator' ? D().language.voice : find(D().actors, id)?.voice)
    const draw = () => box.replaceChildren(h('p', {}, `${todo.length} 句，共 ${todo.reduce((n, l) => n + [...l.text].length, 0)} 个字。录好的原声不会动。${odd.length ? `另外 ${odd.length} 句上次说不准扣没扣积分，这次先不配。` : ''}`), ...who.map((id) => h('div', { class: 'kv says' }, h('span', { class: 'who2', ...hueOf(id) }, id === 'narrator' ? h('i', { 'aria-hidden': 'true' }, icon('mic', 17)) : ((p) => (p ? small2(p) : h('i', { 'aria-hidden': 'true' }, icon('user', 17))))(((a) => a && face(a))(find(d.actors, id))), h('b', { class: 'nmx', title: nm(id) }, nm(id)), h('small', {}, `${todo.filter((l) => l.actor_id === id).length} 句`)), btn(vname(now(id), '选音色'), async () => { const v = await pickVoice(voices.voices, now(id)); if (v) { setVoice(id, v); draw() } }, 's'))), h('p', { class: 'dim small' }, `共 ${todo.reduce((n, l) => n + priceOf(l), 0)} 积分（余 ${G.me.points.toLocaleString()} 积分），没配成的会退回。`)); draw()
    if (!(await modal('配好剩下的台词', box, [['取消', false], ['开始配音', () => { const no = who.filter((id) => !now(id)); if (no.length) { toast(`先给${no.map(nm).join('、')}选音色。`, true); return false } return true }, 'p']]))) return
    await flush(); const p = G.p, bad = []; let ok = 0, gone = 0, own = 0
    await waiting('正在配音…', async (say) => { for (const [i, l] of todo.entries()) { if (G.p?.id !== p.id) return; if (!find(L(), l.id)) { gone++; continue } say(`正在配音 ${i + 1}/${todo.length}　${l.text.slice(0, 12)}`); try { await flush(); const v = await post(`/lines/${l.id}/speak`, { project_id: p.id, voice_id: voiceOf(find(L(), l.id) || l), missing: true }); find(v.doc.lines, l.id)?.original_voice ? own++ : ok++; if (!(await settle(v))) return } catch (e) { bad.push(`“${l.text.slice(0, 10)}”${e.net ? LATE : e.message}`); if (e.net || e.status === 402 || (e.code === 'unsure' && e.status === 422) || bad.length > 2) break } } })
    const left = todo.length - ok - own - bad.length - gone, kept = own ? `，${own} 句这会儿录了原声，没有动它` : ''
    if (moved(p, `配好了 ${ok} 句${kept}${left > 0 ? `，还有 ${left} 句没有配` : ''}`, '。')) return
    refresh(); toast(bad.length ? `配好 ${ok} 句${kept}，没有成功的：${bad.join('；')}${left > 0 ? `　后面 ${left} 句先没有配。` : ''}` : own ? `配好 ${ok} 句${kept}。` : `${ok} 句都配好了，请试听。`, bad.length > 0)
  }
  const dub = async (l) => { await flush(); if (!(await got())) return; const now = find(L(), l.id); if (!now) return render(); if (!voices.ready) return modal('还没有配音模型', h('div', {}, h('p', {}, '可以先录自己的声音，或上传音频。'), h('p', { class: 'dim' }, G.me.admin ? ['在 ', h('a', { href: '#/settings' }, '设置'), ' 里接入模型服务并选用配音模型后，这里就能用。'] : ODD))); if (now.audio && now.original_voice && !(await confirm('换掉你录的原声？', '这一句现在用的是录的声音。配音做好会换上去，原来录的留在“素材”里。', '用配音换掉', '留着原声'))) return; let v = voiceOf(now); if (!v) { v = await pickVoice(voices.voices); if (!v) return; setVoice(now.actor_id, v); await flush() }
    const p = G.p, r = await sure((again) => waiting('正在配音，通常要几秒到一分钟…', post(`/lines/${l.id}/speak`, { project_id: p.id, voice_id: v, again }))).catch((e) => { if (e.net) e.message = LATE; throw e })
    if (!r || moved(p, '的这一句配好了', '。') || !(await settle(r))) return
    refresh(); const paid = r.paid ?? priceOf(l); const line = find(L(), l.id); if (!line || line.original_voice) return toast(`配音做好了，用了 ${paid} 积分。${line ? '等的这会儿这一句换成了你自己的声音，没有动它' : '这一句已经删了'}，配音放在“素材”里。`)
    toast(`配音好了，用了 ${paid} 积分，请试听确认。`); await tune(l.id, line.audio_ms) }
  /** 把一段声音放进这一句，放进去了返回 true。was 是录完的时候这一句用着的声音：后来又换过，就先问；t 说的是哪一段，at 是什么时候录的 */
  const setAudio = async (l, v, was, t = '这一段', at = 0) => {
    const p = G.p, now = () => G.p === p && find(L(), l.id), left = '放在“素材”里，在那一句上点“上传或选择音频”就能选它。'; let told = false
    if (!now()) return void toast(`那一句已经删了，${t}放在“素材”里。`)
    if (was !== undefined && now().audio && now().audio !== was && !(took.get(now().audio) < at)) { await lull(); if (!now() || !(await confirm(`换成${t.replace(/（.*/, '')}吗？`, `${now().text.trim() ? `“${now().text.trim().slice(0, 20)}”` : '这一句'}后来又有了${now().original_voice ? '新的录音' : '配音'}（${sec(now().audio_ms)} 秒）。换成${t}以后，现在的那一段留在“素材”里。`, '换上', '留着现在的', true)) || !now()) return void toast(`没有换。${t}${left}`); told = true }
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
    const ok = await modal('正在录音…', h('div', { class: 'recs' }, h('i', { 'aria-hidden': 'true' }, Array.from({ length: 9 }, () => h('u'))), h('p', {}, l.text)), [['放弃', 'drop'], ['录好了', true, 'p']], false, false, () => r.state === 'recording' && Date.now() - t0 > 800, { firm: true, lose: ['不要这一段录音了？', '还在录着。现在关掉，刚才录的就没有了。', '不要了，关掉', '接着录'] }), long = Date.now() - t0; r.stop(); await done; speaking(false); st.getTracks().forEach((t) => t.stop()); if (ok !== true) return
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
  const nameOf = (l) => (l.actor_id === 'narrator' ? '旁白' : find(d.actors, l.actor_id)?.name || (l.actor_id ? '未命名' : '没写是谁说的'))
  /** 这个人的颜色和脸：旁白是一支话筒 */
  const whose = (id) => (id === 'narrator' ? { style: `--who:${GEL.sand}` } : hueOf(id)), mug = (id) => { const a = find(d.actors, id); return h('i', { class: 'mugf', 'aria-hidden': 'true' }, a && face(a) ? img(face(a), '', '', 320) : icon(id === 'narrator' ? 'mic' : 'user', 15)) }
  /** 图标在前的小药丸：里面是一个下拉、一个按钮，或者一个开关 */
  const pill = (ic, title, ...more) => h('label', { class: 'pl', title }, icon(ic, 14), more), tog = (ic, t, on, f) => h('button', { type: 'button', class: `pl tog${on ? ' on' : ''}`, 'aria-pressed': String(!!on), onclick: act(() => f(!on)) }, icon(ic, 14), t)
  const row = (l) => {
    const e = est(l.id)?.est, a = find(d.actors, l.actor_id), over = h('div', { class: 'room' })
    // 说得完说不完：一条槽是留给这一句的时间，亮着的是念完要用的时间，超出来的变成提醒色
    const info = (e) => over.replaceChildren(...(e.units ? [h('div', { class: `wv${e.over_ms ? ' w' : ''}${l.audio && !stale(l) ? ' real' : ''}`, title: `${e.units} ${e.unit}，这段时间最多放 ${e.fits_units} ${e.unit}`, style: `--p:${Math.min(100, (e.ms / Math.max(1, e.over_ms ? e.ms : e.window_ms)) * 100).toFixed(1)}%;--q:${e.over_ms ? ((e.window_ms / e.ms) * 100).toFixed(1) : 100}%`, 'aria-hidden': 'true' }, wave(find(L(), l.id)?.text || l.text)), h('span', {}, `${e.measured ? '实测' : '约'} ${(e.ms / 1000).toFixed(1)} 秒说完`, !e.calibrated && '，方言先按普通话估'), h('span', { class: e.over_ms ? 'gold right' : 'right' }, e.over_ms ? `比留的时间多 ${(e.over_ms / 1000).toFixed(1)} 秒` : `留了 ${sec(e.window_ms)} 秒`), e.over_ms && link('去处理', async () => { const x = await issueNow(`line-${l.id}`); if (x?.options.length) await resolve(x); else toast('可以缩短文字、延长窗口，或移到下一镜。') })] : [h('div', { class: 'wv idle', 'aria-hidden': 'true' }), h('span', {}, '还没有台词')]).filter(Boolean))
    if (e) info(e)
    let t; const live = () => { clearTimeout(t); t = setTimeout(async () => { try { const v = await post('/lines/estimate', { project_id: G.p.id, line: find(L(), l.id) }); info(v.est) } catch { /* 保存后再算 */ } }, 350) }
    const num = (k, t2) => h('input', { type: 'number', step: 0.1, min: 0, value: +(l[k] / 1000).toFixed(1), 'aria-label': t2, onchange: secs(0, (ms) => setLine(l.id, { [k]: ms }, true)) })
    const old = stale(l), at = d.shots.find((x) => x.start_ms <= l.start_ms && x.end_ms > l.start_ms)
    const words = h('textarea', { rows: 1, class: 'words', value: l.text, 'aria-label': '台词', placeholder: '这一句说什么', oninput: (x) => { setLine(l.id, { text: x.target.value }); live(); const b = document.querySelector(`.sayb[data-line="${CSS.escape(l.id)}"]`); if (b) { b.querySelector('span').textContent = x.target.value || '还没写'; b.classList.toggle('none', !x.target.value.trim()) } } })
    const el = h('article', { class: 'say-row', 'data-id': l.id, ...whose(l.actor_id) }, h('div', { class: 'at' }, at?.still ? img(at.still, at.title, '', 640) : h('div', { class: 'ph' }), h('span', {}, tc(l.start_ms))),
      h('div', { class: 'flex when' }, select(l.actor_id ? actorsList : [['', '没写是谁说的', { ic: 'alert', c: 'orange' }], ...actorsList], l.actor_id, (v) => { const on = aloud(v); setLine(l.id, { actor_id: v }); if (on.language) { save(on); toast(TOLD) } render() }, 'sm who', '说话人'), h('span', { class: 'span2' }, num('start_ms', '从'), h('i', {}, '–'), num('end_ms', '到'), h('i', {}, '秒')), h('span', { class: 'right' }, link([icon('wave', 15), '配音', voices.ready && l.text.trim() && h('small', { class: 'dim', title: '配这一句要的积分，没配成会退回' }, `${priceOf(l)} 积分`)], () => dub(l)), link([icon('mic', 15), '录原声'], () => record(l)), ib('upload', '上传或从素材里选一段音频', async () => { const v = await pickSound('给这一句放一段声音', true); if (v) await setAudio(l, v) }), ib('trash', '删除这句', async () => { const n = find(L(), l.id) || l; return (await confirm('删除这句台词？', h('div', {}, h('p', { class: 'toll-say' }, n.text ? `“${n.text}”` : '（空）'), [n.text, n.quote].some((t) => t?.trim() && D().shots.some((s) => `${s.action || ''}${s.prompt || ''}`.includes(t.trim()))) && h('p', { class: 'dim', style: 'margin-top:8px' }, '镜头文字里写着的这一句，也会一起去掉。')), '删除', '取消', false, a && face(a) ? { pic: face(a) } : null)) && redraw({ lines: L().filter((x) => x.id !== l.id) }) }))), words,
      h('div', { class: 'playr' }, h('button', { type: 'button', class: 'pp', 'aria-label': '试听', title: l.audio ? '试听' : '还没有配音，先用浏览器的声音试读', onclick: act(() => listen(find(L(), l.id) || l)) }, icon('play', 17)), over),
      h('div', { class: 'flex how' }, pill('globe', '说什么话', select([['', `跟随${a?.lang ? '角色' : '全片'}（${tongue(a?.lang) || tongue(zh ? d.language.dialect : d.language.default) || '普通话'}）`, a?.lang && face(a) ? { img: face(a) } : { ic: 'film', c: 'sand' }], ...langs], l.lang, (v) => setLine(l.id, { lang: v }, true), 'sm', '说什么话', speak)), pill('smile', '用什么语气', select(C().tones.map((x) => [x, x === '自然' ? '语气自然' : x, { img: termPic({ id: TONE[x]?.[1] || '' }), ic: 'wave', c: 'green', say: TONE[x]?.[0] }]), l.tone || '自然', (v) => setLine(l.id, { tone: v }, true), 'sm', '语气')), pill('timer', '说得多快', select([['slow', '慢速', { ic: 'hourglass', c: 'blue', say: '一字一顿，约慢两成' }], ['natural', '语速正常', { ic: 'timer', c: 'green', say: '平常说话' }], ['fast', '稍快', { ic: 'bolt', c: 'orange', say: '赶着说，约快两成' }]], l.speed || 'natural', (v) => setLine(l.id, { speed: v }, true), 'sm', '语速')), voices.ready && voiceBtn('音色', l.voice, `音色跟随${l.actor_id === 'narrator' ? '旁白' : '角色'}`, (v) => setLine(l.id, { voice: v })), tog('key', '锁定原句', l.locked, (v) => setLine(l.id, { locked: v }, true)), l.actor_id !== 'narrator' && tog('ear', '画外音', l.off, (v) => setLine(l.id, { off: v }, true)), h('span', { class: 'right' }, mic(words), l.audio && link(l.original_voice ? '去掉录音' : '去掉配音', () => setLine(l.id, { audio: '', audio_ms: 0, audio_for: '', original_voice: false }, true)))), est(l.id)?.doubt && banner(`上一次配音：${est(l.id).doubt}`, true), old && banner('文字、语言或音色改过了，这段配音对不上，请重新配音。', true))
    // 指到哪一句，底下轨道上那一块就亮
    const glow = (on) => document.querySelector(`.sayb[data-line="${CSS.escape(l.id)}"]`)?.classList.toggle('hint', on); el.addEventListener('pointerenter', () => glow(true)); el.addEventListener('pointerleave', () => glow(false)); return el
  }
  const line = (n, who, text, [a, b], locked) => ({ id: nid(n, 'D'), actor_id: who, text, start_ms: a, end_ms: b, lang: '', tone: '自然', speed: 'natural', locked, audio: '', audio_ms: 0, audio_for: '' })
  const add = () => { const d = D(), who = d.actors[0]?.id || 'narrator', on = aloud(who), x = line(L(), who, '', free(d, [3000])[0], false); G.ui.mark = G.ui.type = x.id; redraw({ lines: [...L(), x], ...on }); if (on.language) toast(TOLD) }
  /** 导入多句：写了名字的归那个人，名单里没有的先问；没写名字的归旁白。排在空着的时间里 */
  const bring = async () => {
    // 换页把框关掉的（手机上常用后退关弹窗）：不往下问，更不能写进换到的那一部；写的字留成草稿，下次打开还在
    const pid = G.p.id; let t = jot('bring'); const bare = (x) => x.trim().replace(/^[“"「『](.*)[”"」』]$/s, '$1').trim(), of = (n) => (/^(旁白|画外音|解说)$/.test(n) ? 'narrator' : D().actors.find((a) => [a.name, ...(a.alias || [])].some((x) => (x || '').trim() === n))?.id)
    const split = (t) => t.split('\n').map((x) => x.trim()).filter(Boolean).map((x) => { const m = x.match(/^([^：:“”"「」，。！？!?…\s]{1,12})\s*[：:]\s*(.+)$/); return m ? { name: m[1], text: bare(m[2]), raw: x } : { name: '', text: bare(x), raw: x } }).filter((x) => x.text)
    const heard = h('div', { class: 'heard', 'aria-live': 'off' }), hear = () => { const l = split(t); heard.replaceChildren(...l.slice(0, 40).map((x) => { const id = x.name ? of(x.name) : 'narrator'; return h('p', id ? hueOf(id) : { style: '--who:#cfcfcf' }, h('b', {}, x.name || '旁白'), x.text, x.name && !id && h('small', {}, '还不在角色里')) })) }; hear()
    const r = await modal('导入台词', h('div', { class: 'bring2' }, field('每行一句，前面写上谁说的', t, (v) => { jot('bring', (t = v), pid); hear() }, { area: 1, rows: 8, focus: 1, ph: '林川：我以为你不回来了。\n阿禾：船还没开。' }), heard), [['取消', false], ['导入', true, 'p']], false, false, () => t.trim()); if (r === 'left' || G.p?.id !== pid) return; if (!r) return void jot('bring', '', pid)
    const rows = split(t); if (!rows.length) return
    const news = [...new Set(rows.map((x) => x.name).filter((n) => n && !of(n)))], pick = new Map(news.map((n) => [n, '+']))
    const r2 = !news.length || (await modal(news.length > 1 ? '这几位还不在角色里' : `“${news[0]}”还不在角色里`, h('div', {}, h('p', { class: 'dim' }, '他们说的话记在谁名下？'), news.map((n) => h('div', { class: 'kv' }, h('span', {}, n), select([['+', '新加这个人', { ic: 'plus', c: 'violet' }], ...D().actors.map((a) => [a.id, `就是${a.name || '未命名'}`, { img: face(a), ic: 'user', c: G.who(a.id) || 'red' }]), ['narrator', '归旁白念', { ic: 'mic', c: 'green' }], ['', '不是人名，整行都要念', { ic: 'page', c: 'sand' }]], '+', (v) => pick.set(n, v), 'sm', `${n}是谁`)))), [['取消', false], ['导入', true, 'p']])); if (!r2 || r2 === 'left' || G.p?.id !== pid) return
    const d = D(), actors = [...d.actors], who = (x) => { if (!x.name) return 'narrator'; const id = of(x.name) ?? pick.get(x.name); if (id !== '+') return id || 'narrator'; const a = newActor({ ...d, actors }, { name: x.name }); actors.push(a); pick.set(x.name, a.id); return a.id }
    const say = rows.map((x) => (x.name && pick.get(x.name) === '' ? x.raw : x.text)), at = free(d, say.map(long)), n = [...d.lines]; rows.forEach((x, i) => n.push(line(n, who(x), say[i], at[i], true)))
    const on = n.slice(d.lines.length).some((l) => l.actor_id === 'narrator') ? aloud('narrator') : {}, more = actors.length - d.actors.length
    jot('bring', '', pid); G.ui.mark = n[d.lines.length].id; redraw({ lines: n, ...(more > 0 && { actors }), ...on }); toast([`导入了 ${rows.length} 句。`, more > 0 && `加上了${actors.slice(-more).map((a) => a.name).join('、')}。`, on.language && TOLD].filter(Boolean).join(''))
  }
  /** 翻到这一句，闪一下，接着就能改字 */
  const goLine = (l) => { const e = document.querySelector(`.say-row[data-id="${CSS.escape(l.id)}"]`); e?.scrollIntoView({ block: 'center', behavior: 'smooth' }); e?.querySelector('.words')?.focus({ preventScroll: true }) }
  return { title: '谁在什么时候说什么？', head: [gated(todo.length ? `配好剩下 ${todo.length} 句` : '一次配好台词', !voices.ready && !voices.lost ? G.me.admin ? '配音还没有接通，请在设置里接入模型服务并选好配音模型。' : ODD : !L().length ? '先写台词，再配音。' : !todo.length && (odd.length ? `剩下的 ${odd.length} 句上次说不准扣没扣积分。${ASK()}，再在那一句上点“配音”。` : hid ? `剩下的 ${hid} 句是旁白。现在选的是“不加旁白”，要加就先在${beside()}打开。` : '每一句都配好了。'), dubAll, 's'), !L().length && link('没有对白，跳过', () => go('brief'))], body: h('div', { class: 'g21' }, h('div', { class: 'script' }, issues(dv, (x) => ['line', 'say'].includes(x.kind)), h('div', { class: 'sides' }, [...L()].sort((a, b) => a.start_ms - b.start_ms).map(row)), L().length ? h('p', { class: 'flex add-l' }, btn('＋ 添加一句', single(add), 's'), link([icon('page', 15), '导入多句'], bring)) : ((e) => (e.append(h('div', { class: 'flex' }, btn('导入多句', bring), btn('＋ 添加一句', single(add), 'p'))), e))(hollow('这部片还没有台词。没有对白也能继续。')), d.shots.length > 0 && h('div', { class: 'deck stick' }, strip(d.shots, { lit: () => true, pick: (i, s) => { const l = [...L()].sort((a, b) => a.start_ms - b.start_ms).find((x) => x.end_ms > s.start_ms && x.start_ms < s.end_ms); if (l) goLine(l); else toast('这一镜里没有台词。') }, under: L().length > 0 && lineTrack(L(), Math.max(d.shots.at(-1).end_ms, ...L().map((l) => l.end_ms)), d.shots, { hue: whose, name: nameOf, pick: goLine, set: (l, a, b) => setLine(l.id, { start_ms: a, end_ms: b }, true) }) }))),
    h('div', { class: 'card' }, crown('lines', L().length ? `${L().length} 句台词` : '还没有台词', L().length ? `一共约 ${sec(L().reduce((n, l) => n + (est(l.id)?.est.ms || 0), 0))} 秒` : !d.shots.length && (/“[^”]+”/.test(d.ask || '') || d.form.talk?.script) && !d.chat.some((m) => m.role === 'user') ? `写过的台词在“故事”那一步里，排好分镜就到这里来` : '没有对白也能继续'), hd('全片说什么话', 'globe'), chips(C().langs.map((x) => [x.id, x.name]), d.language.default, (v) => redraw({ language: { ...d.language, default: v } })), zh && h('div', { style: 'margin-top:9px' }, chips(C().dialects.map((x) => [x.id, x.name]), d.language.dialect, (v) => redraw({ language: { ...d.language, dialect: v } }))),
      hd('谁的声音', 'users'), h('div', { class: 'vlist' }, d.actors.map((a) => h('div', { class: 'voice', 'data-id': a.id, ...whose(a.id) }, mug(a.id), h('b', {}, a.name || '未命名'), h('small', {}, `${L().filter((l) => l.actor_id === a.id).length} 句`), h('span', { class: 'flex' }, pill('globe', `${a.name || '他'}说什么话`, select([['', '跟随全片', { ic: 'film', c: 'sand' }], ...langs], a.lang, (v) => setActor(a.id, { lang: v }, true), 'sm', `${a.name}说什么话`, speak)), voices.ready && voiceBtn(a.name, a.voice, '选音色', (v) => setActor(a.id, { voice: v }))))), !d.actors.length && h('p', { class: 'dim' }, '还没有角色。'),
        h('div', { class: `voice${d.language.narrator === 'off' ? ' mute' : ''}`, ...whose('narrator') }, mug('narrator'), h('b', {}, '旁白'), h('small', {}, d.language.narrator === 'off' ? '不进成片' : `${L().filter((l) => l.actor_id === 'narrator').length} 句`), h('span', { class: 'flex' }, chips([['off', '不加旁白'], ['on', '加旁白']], d.language.narrator, (v) => redraw({ language: { ...d.language, narrator: v } })), d.language.narrator !== 'off' && voices.ready && voiceBtn('旁白', d.language.voice, '选音色', (v) => setVoice('narrator', v))))), voices.ready && h('p', { class: 'dim small' }, '每一句要多少积分写在“配音”旁边，没配成会退回。'))), back: ['上一步', () => go(isAction() ? 'fight' : peopled() ? 'emotion' : 'place')], next: ['下一步：创作要求', () => go('brief')] }
}

// ---------- 创作要求 ----------
/** 摘要里的“故事”：各类影片最要紧的那一两格，长了就截 */
const gist = (d) => {
  const f = d.form[d.video_type] || {}, k = { drama: ['conflict', 'twist'], commerce: ['product', 'demo'], visit: ['shop', 'follow'], product: ['product', 'must'], bio: ['keep', 'era'], talk: ['topic', 'script'], action: ['first', 'final'], docu: ['subject', 'question'], custom: ['idea', 'must'] }[d.video_type] || [], two = ['commerce', 'visit', 'product', 'docu'].includes(d.video_type)
  const l = d.video_type === 'film' ? ['moment', 'goal', 'ending'].map((x) => d.story[x] || f[x]) : k.map((x) => f[x]), t = l.map((x) => (x || '').replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, two ? 2 : 1).join('：'); return [...t].length > 60 ? `${[...t].slice(0, 58).join('')}…` : t
}
/** 把“【标题】＋几行字”排成一份文稿：标题一栏，内容一栏；“名字：……”的名字加重 */
const DOC = [[/画风|风格|成片/, 'palette', 'violet'], [/角色|人物|道具/, 'user', 'red'], [/场景|环境|地点/, 'pin', 'teal'], [/故事|剧情|主线|结局/, 'pen', 'amber'], [/台词|对白|旁白/, 'quote', 'green'], [/声音|音乐|配乐/, 'ear', 'green'], [/动作|打斗|顺序/, 'bolt', 'violet'], [/镜头|分镜|画面/, 'frames', 'teal'], [/时间|节奏|时长/, 'timer', 'orange'], [/站位|开场/, 'marks', 'amber'], [/要求|注意|不|禁/, 'shield', 'rose']], docOf = (k) => DOC.find(([re]) => re.test(k))?.slice(1) || ['page', 'sand']
/** 这一行说的是哪个人、哪一场，就把他的脸、那一场的画面找出来 */
const seenIn = (k, x) => {
  const d = D(), scene = (s) => s && (d.shots.find((y) => y.scene_id === s.id && y.still)?.still || s.place.asset), who = d.actors.find((a) => a.name && x.startsWith(a.name)), st = /画风/.test(k) && find(C().styles, d.style_id)
  if (/分场/.test(k)) return ['wide', scene(d.scenes[+(x.match(/^第 (\d+) 场/)?.[1] || 0) - 1])]
  if (/场景|环境/.test(k)) { const s = d.scenes.find((y) => y.title && x.startsWith(`${y.title}：`)); return ['wide', s && (s.place.asset || scene(s))] }
  return st ? ['wide', /^(\/|ast_|lib:)/.test(st.img) ? st.img : `lib:${st.img}`] : /角色|台词/.test(k) && who ? ['face', face(who)] : ['']
}
export const paper = (t) => {
  const parts = []; for (const x of t.split('\n')) { const m = x.match(/^【(.+)】$/); if (m) parts.push([m[1], []]); else if (x.trim()) (parts.length ? parts : (parts.push(['', []]), parts)).at(-1)[1].push(x.trim()) }
  return h('div', { class: 'doc' }, parts.map(([k, l]) => h('section', { style: `--c:${GEL[docOf(k)[1]]}` }, h('h4', {}, k && icon(docOf(k)[0], 16), k), h('div', {}, l.map((x) => { const m = x.match(/^([^：；，。]{1,9}|第 \d+ 场[^：]{1,40})：(.+)$/s), [as, a] = seenIn(k, x), p = m ? h('p', {}, h('b', {}, m[1]), m[2]) : h('p', {}, x); return a ? h('div', { class: `seen ${as}` }, small2(a), p) : p })))))
}
S.brief = (dv, ai) => {
  const d = D(), b = d.brief, block = dv.issues.filter((i) => i.level === 'block'), own = b.edited, ed = own || !!G.ui.briefEdit /* 点了“编辑全文”，还没改字：不存，改了字才算改写 */
  /** 通告单上的六格：一格一件事，摆着它现在的样子，点了去改 */
  const said = L().filter((l) => l.text), looks = d.actors.filter(face), place = d.scenes.find((s) => s.place.asset || s.place.name)?.place, st = find(C().styles, d.style_id), [aw, ah] = d.aspect.split(':').map(Number)
  const sum = [['类型和画风', [kindName(d, '自定义'), st?.name || catName('mediums', d.medium)].filter(Boolean).join(' · ') || '未选', 'style', st && img(/^(\/|ast_|lib:)/.test(st.img) ? st.img : `lib:${st.img}`, '', '', 640), 'palette'],
    ['时长', `${sec(d.duration_ms)} 秒 · ${d.one_take ? '一镜到底' : '可切镜'}`, 'length', h('i', { class: 'ratio', style: `aspect-ratio:${aw}/${ah};${aw >= ah ? 'width:64px' : 'height:58px'}` }, d.aspect), 'ruler'],
    ['人物', d.actors.map((a) => a.name || '未命名').join('、') || '无', 'people', looks.length > 0 && h('span', { class: 'faces' }, looks.slice(0, 4).map((a) => img(face(a), '', '', 320))), 'user'],
    ['环境', place?.name || (!d.shots.length && d.facts.find((f) => f.label === '地点' && f.status === 'confirmed')?.value) || '未选', 'place', place?.asset && img(place.asset, '', '', 640), 'pin'],
    ['故事', gist(d) || '未填', d.video_type === 'film' ? 'story' : 'ending', null, 'pen'], ['声音', said.length ? `${said.length} 句台词` : '无对白，保留环境声', 'lines', null, 'quote']]
  const sug = d.facts.filter((f) => f.status === 'suggested')
  const resetB = async () => { if (D().brief.edited && !(await confirm('换回自动整理的那一份？', '你在全文里改过的字会去掉，换成按现在的内容整理的。', '换回去', '留着我改的'))) return; G.ui.briefEdit = false; redraw({ brief: { ...D().brief, edited: false, text: '', from: '' } }) }
  const next = async (out) => { const on = stay(); await flush(); if (block.length) return toast('还有必须先处理的问题。', true); if (!D().shots.length && !(await replan({ ask: false, to: 'brief' }))) return; save({ output: out }); await flush(); const id = G.p.id, v = await post(`/projects/${id}/versions`, { note: '确认创作要求', confirm_brief: true }); if (G.p?.id !== id) return; take(v); on(`#/p/${id}/${out === 'text' ? 'prompts' : out === 'video' ? 'models' : 'shots'}`, '创作要求确认了。') || refresh() }
  return { title: '这是你要拍的影片吗？', head: [badge(`第 ${G.p.version} 版`), b.confirmed_version > 0 && badge(dv.brief_stale ? `第 ${b.confirmed_version} 版确认后有改动` : `第 ${b.confirmed_version} 版已确认`)], body: h('div', { class: 'g2' }, h('div', { class: 'card' }, crown('brief', d.title, b.confirmed_version > 0 && !dv.brief_stale ? `第 ${b.confirmed_version} 版已确认` : '开拍前最后看一遍'), hd('通告单', 'board', '点一格去改'), h('div', { class: 'call' }, sum.map(([k, v, s, pic, ic]) => h('a', { href: `#/p/${G.p.id}/${s}`, class: `cs-${s}${pic?.matches?.('img') ? ' pic' : ''}`, 'aria-label': `${k}：${v}，去修改` }, pic || h('span', { class: 'big' }, icon(ic, 30)), h('small', {}, icon(ic, 13), k), h('b', {}, v)))),
      sug.length > 0 && [hd('助手的建议', 'spark', '采用后才写进影片'), h('div', { class: 'facts' }, sug.map((f) => h('div', { class: 'fact maybe', style: `--c:${noteOf(f.label).c}` }, h('i', { class: 'fp', 'aria-hidden': 'true' }, icon(noteOf(f.label).ic, 18)), h('span', {}, h('small', {}, f.label), h('b', {}, f.value)), h('span', { class: 'acts' }, ib('check', '采用', () => redraw({ facts: D().facts.map((x) => (x.id === f.id ? { ...x, status: 'confirmed' } : x)) }))))))],
      hd('先拿到什么', 'flag'), h('div', { class: 'ways3', role: 'radiogroup' }, [['text', '镜头提示词', '复制到别的工具里用', 'finder'], ['stills', '关键帧', '每镜一张图，看过再决定', 'frames'], ['video', '视频', '选模型、看报价，直接开拍', 'film']].map(([k, t, x, ic]) => { const on = (d.output || 'stills') === k; return h('button', { type: 'button', class: on ? 'on' : null, role: 'radio', 'aria-checked': String(on), onclick: act(() => redraw({ output: k })) }, h('i', { 'aria-hidden': 'true' }, icon(ic, 20)), h('b', {}, t), h('span', {}, x)) })), h('p', { class: 'dim small' }, d.shots.length ? '确认这一步不扣积分，会存成一个版本。' : `还没有分镜，确认时会先排出来${ai ? '，由文本模型来写，不扣积分' : ''}。`)),
    h('div', {}, issues(dv, (x) => x.kind !== 'line' || x.level === 'block'), monitor(img(d.shots.find((x) => x.still)?.still || d.scenes[0]?.place.asset || `lib:${find(C().styles, d.style_id)?.img || 'cover'}`, ''), { ar: '21:9', cls: 'banner', over: h('div', { class: 'close' }, h('p', {}, d.title), h('small', {}, [kindName(d, '自定义'), catName('mediums', d.medium), `${sec(d.duration_ms)} 秒`, d.aspect, d.shots.length && `${d.shots.length} 镜`].filter(Boolean).join('　'))), under: d.shots.length > 0 && strip(d.shots, { lit: () => true, pick: () => go('shots') }) }),
      h('div', { class: 'flex doc-h' }, hd('完整创作要求', 'page'), h('span', { class: 'right' }, ed ? link(own ? '恢复自动整理' : '不改了', resetB) : link('编辑全文', () => { G.ui.briefEdit = true; render() }), link('复制', async () => copy((await derive()).brief)))), dv.brief_old && banner('后来改过的内容没有写进这份全文。', true, h('span', { class: 'bacts' }, link('换成最新整理的', resetB), link('核对过了，就用这份', () => redraw({ brief: { ...D().brief, from: dv.brief_key } })))), ed ? h('textarea', { rows: 22, class: 'doc-e', value: own ? b.text : dv.brief_auto, 'aria-label': '创作要求', oninput: (e) => { const v = e.target.value, was = D().brief; save({ brief: !v.trim() || v.trim() === dv.brief_auto.trim() ? { ...was, edited: false, text: '', from: '' } : { ...was, edited: true, text: v, from: was.edited ? was.from : dv.brief_key } }) } }) : paper(dv.brief))), status: block.length ? `${block.length} 处需要先处理` : '', back: ['继续修改', () => go('story')], next: ['确认要求', () => next(D().output || 'stills'), block.length > 0] }
}
export async function copy(t) { try { await navigator.clipboard.writeText(t) } catch { const a = h('textarea', { value: t }); (document.querySelector('dialog[open]') || document.body).append(a); a.select(); document.execCommand('copy'); a.remove() } toast('已复制。') }
