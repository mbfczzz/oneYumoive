// 入门级：两步出片。第一步定画面（质感、视频风格），第二步写提示词、放首帧和尾帧、定时长和模型，点“生成视频”确认积分就开拍；拍好了在“成片”里看、下载、再来一次
import { G, h, get, post, take, save, flush, render, toast, modal, confirm, badge, banner, hollow, link, chips, card, img, src, thumb, sec, uuid, find, catName, pickImage, upload, act, icon, mic, outdated, ODD, ASK, tierName, requote } from './core.js'
import { issues } from './create.js'
import { began, askNotice, mins, noteOf, instead, allShut } from './kit.js'
import { monitor, shelf } from './deck.js'
import { tix, rest, crown, hd, kvi, small2, spools, shapes, pilled, prop } from './art.js'
import { lensNow, swapped, apart } from './lens.js'
const D = () => G.p.doc
const C = () => G.cat.catalog
const go = (s) => { location.hash = `#/p/${G.p.id}/${s}` }
const redraw = (p) => { save(p); render() }
const S = {}
export default S
/** 现在能用的模型里用哪一个：他选过的、推荐的、头一个能用的；连同清晰度 */
const modelOf = (ex, d) => { const l = ex?.models || [], cur = l.find((m) => m.id === d.model && m.usable) || l.find((m) => m.usable && m.recommended) || l.find((m) => m.usable); return [l, cur, cur && (cur.tiers.includes(d.resolution) ? d.resolution : cur.tier || cur.tiers[0])] }
/** 报价、请他确认、下单，然后去“成片”等。价格或内容在确认前变了，重新报一次价再问 */
async function shoot(ex) {
  const p = G.p; if (!(D().ask || '').trim()) return toast('先写一句想拍的画面。', true)
  await flush(); ex ||= await get(`/projects/${p.id}/models`); if (G.p?.id !== p.id) return
  const [, cur, tier] = modelOf(ex, D()); if (!cur) return toast(!ex.relay ? (G.me.admin ? '还没有接入模型服务。先到“设置”里接上，才能生成视频。' : ODD) : ex.models.length ? stuck(ex.models) : G.me.admin ? '现在没有能拍片的模型。先到“设置 → 用哪些模型”里打开。' : ODD, true)
  const price = async () => { try { return await post('/quotes', { project_id: p.id, model: cur.id, tier }) } catch (e) { if (e.code === 'model_gone') render(); e.message += instead(e); throw e } }
  // 720p 是新片子自带的，不算他挑的：没挑过的人看到“拍不了 720p”只会糊涂
  const low = !['', '720p'].includes(D().resolution || '') && cur.tiers.length > 0 && !cur.tiers.includes(D().resolution), note = [swapped(ex, D().model, cur), low && `${apart(cur.name).trimStart()}现在拍不了 ${tierName(D().resolution)}，这次按 ${tierName(tier)} 拍。`].filter(Boolean).join(''); let q = await price(), r = null
  while (q && G.p?.id === p.id) {
    const { id } = q, rid = uuid(), refs = q.segments.flatMap((s) => s.refs || [])
    r = await modal('这张票，确认就开拍', h('div', {}, q.unsure && banner(`上一次：${q.unsure}`, true), note && banner(note, true), q.moved && banner(q.moved, true), tix(p.doc.title ? `《${p.doc.title}》` : '这一条', q.points, '', rest(q.balance, q.points), [`${sec(q.ms)}″`, q.aspect, tierName(q.tier)]), h('div', { class: 'kvs' }, kvi('lens', 'blue', '模型', q.model), refs.length > 0 && kvi('image', 'rose', refs.map((x) => x[1]).join('、'), h('span', { class: 'pile' }, refs.map(([a, w]) => h('span', { title: w }, small2(a))))), q.usual_ms > 0 && kvi('hourglass', 'teal', '平常要等', mins(q.usual_ms))), h('p', { class: 'dim small' }, '没有拍成会退回积分。')), [['取消', null], [`确认生成（${q.points} 积分）`, () => post('/jobs', { quote_id: id, request_id: rid, confirmed: true }).catch((e) => (e.code === 'same' ? e : outdated(e))), 'p']])
    if (!r?.outdated) break; render() /* 模型能拍什么可能刚变过，页面上也跟着变 */; q = await requote(price)
  }
  if (!r || r.outdated || G.p?.id !== p.id) return
  G.ui.job = r.id || ''; began(p); toast(r.code === 'same' ? r.message : '已经开始生成，做好会自动显示在这里。'); if (location.hash.endsWith('/film')) render(); else go('film')
}
/** 图库里现成的，拿来当首帧、尾帧：几处地方，两位示例片的主角，几套换过衣服的 */
const LIB = () => [...C().places, { img: 'actor-ahe', name: '短发姑娘' }, { img: 'actor-linchuan', name: '蓝雨衣青年' }, ...C().looks].map((o) => ({ img: o.img, name: o.name }))
/** 入门级一次生成整段，能选这几种时长 */
const SECS = [5, 10, 15, 30, 45]
const fits = (s, m) => find(C().styles, s)?.mediums.includes(m)
/** 放着的首帧、尾帧。都没放的时候，存下来的片子里没有这一项 */
const ends = () => ({ first: '', last: '', ...D().frames })
/** 现在的样子，接着的模型都拍不了：说说能改哪几样 */
const stuck = (l) => {
  const why = (l || []).filter((m) => m.id !== 'preview').map((m) => m.limit || ''), all = (r) => why.length > 0 && why.every((x) => r.test(x))
  if (all(/^现在用不了/)) return ODD; if (all(/^(不收首帧|现在用不了)/)) return '现在接着的模型都不收首帧和尾帧。把图去掉，就能拍。'; if (all(/^(要先放首帧|现在用不了)/)) return '现在接着的模型都要有首帧才能拍。先放一张首帧。'
  return ends().last ? '现在的时长、画幅和尾帧，接着的模型都拍不了。把时长改短一点，或者去掉尾帧。' : '这个时长和画幅，现在接着的模型都拍不了。把时长改短一点，或者换个画幅。'
}

S.look = () => {
  const d = D(), list = C().styles.filter((s) => (!s.off || s.id === d.style_id) && (d.medium ? s.mediums.includes(d.medium) : s.mediums.some((m) => m !== 'mix')))
  const setMedium = (id) => { if (id !== d.medium) redraw({ medium: id, ...(d.style_id && !fits(d.style_id, id) ? { style_id: '' } : {}) }) }
  // 先挑了风格的，质感跟着它来
  const setStyle = (s) => redraw({ style_id: s.id, ...(d.medium && s.mediums.includes(d.medium) ? {} : { medium: s.mediums.find((m) => m !== 'mix') }) })
  // 选中的风格铺满整页，名字写得很大；划过别的先看看，点下去才换。先挑质感，再挑风格
  const mats = h('div', { class: 'feels', role: 'radiogroup', 'aria-label': '质感' }, C().mediums.filter((x) => x.id !== 'mix').map((x) => h('button', { type: 'button', role: 'radio', class: x.id === d.medium ? 'on' : null, 'aria-checked': String(x.id === d.medium), onclick: () => setMedium(x.id) }, small2(`lib:${x.img}`), h('b', {}, x.name))))
  const row = h('div', { class: 'grid', role: 'radiogroup', 'aria-label': '视频风格' }, list.map((x) => card({ ...x, tag: d.medium ? '' : x.tag }, d.style_id === x.id, () => setStyle(x))))
  return { title: '想拍成什么样子？', head: [badge('第 1 步，共 2 步')], body: [mats, shelf(row, 'look')], status: [catName('mediums', d.medium), catName('styles', d.style_id)].filter(Boolean).join('　') || '先选质感和风格', next: ['下一步：提示词', () => go('say'), !d.medium || !d.style_id] }
}

/** 自己的画面：放了首帧就是它，没放就是选的风格 */
const ownPic = (d) => d.frames?.first || `lib:${(find(C().styles, d.style_id) || find(C().mediums, d.medium))?.img || 'cover'}`
/** 首帧、尾帧：[存在哪一项, 叫什么, 一句话, 空着的时候叠着的三张样片] */
const ENDS = [['first', '首帧', '片子从这张图开始', ['scene-station', 'actor-linchuan', 'scene-dock']], ['last', '尾帧', '片子停在这张图', ['scene-seacity', 'actor-ahe', 'scene-bridge']]]
/** 自己的图发给视频模型之前，头一次先问清楚能不能用 */
const may = async () => G.ui.mayUse || (G.ui.mayUse = await modal('用这张图', h('div', {}, h('p', {}, '确认生成的时候，这张图会发给你选的视频模型，当片子的开头或者结尾。'), h('p', { class: 'dim' }, '图里是真人的话，请确认是你本人，或者已经得到对方许可。')), [['取消', null], ['确认，可以用', () => true, 'p']]))
/** 这张图和哪种画幅最接近。不宽不窄正好在中间的，算横的、竖的，不算方的 */
const shapeOf = (r) => { const far = (x) => { const [w, t] = x.split(':'); return Math.abs(Math.log((r * t) / w)) * (x === '1:1' ? 1.05 : 1) }; return C().aspects.map((x) => x.id).sort((a, b) => far(a) - far(b))[0] }
const nearest = (v) => new Promise((ok) => { const m = new Image(); m.onerror = () => ok(''); m.onload = () => ok(shapeOf(m.naturalWidth / m.naturalHeight)); m.src = thumb(v, 320) })
/** 放上一张。首帧是自己的图，画幅就跟着它走，不然竖着拍的照片会被裁掉大半 */
async function putEnd(k, v) {
  const p = G.p, to = k === 'first' && v && !v.startsWith('lib:') ? await nearest(v) : ''; if (G.p?.id !== p.id) return
  const was = D().aspect, turn = to && to !== was; redraw({ frames: { ...ends(), [k]: v }, ...(turn && { aspect: to }) })
  if (turn) toast(`画幅跟着首帧改成${shapeName(to)}了。`, false, ['改回去', () => redraw({ aspect: was })])
}
const shapeName = (id) => (find(C().aspects, id)?.name || id).replace(`${id} `, '')
/** 两大格：左边从哪张图开始，右边停在哪张图。点一下选图或者换一张，也能把图直接拖进来。must：选的那个模型非要首帧不可，写它的名字 */
function twoEnds(must) {
  const e = ends(), d = D(), [w, t] = d.aspect.split(':'), alone = !e.first && !!e.last
  const choose = (k, n) => async () => { const p = G.p, v = await pickImage(`选一张${n}`, { lib: LIB() }); if (v && (v.startsWith('lib:') || (await may())) && G.p?.id === p.id) await putEnd(k, v) }
  const drop = (k) => async (file) => { const p = G.p; if (!(await may())) return; const v = await upload('image', file); if (v && G.p?.id === p.id) await putEnd(k, v.id) }
  const take = (f) => ({ ondragover: (x) => { if ([...x.dataTransfer.types].includes('Files')) { x.preventDefault(); x.currentTarget.classList.add('over') } }, ondragleave: (x) => x.currentTarget.classList.remove('over'), ondrop: (x) => { x.preventDefault(); x.currentTarget.classList.remove('over'); const file = x.dataTransfer.files[0]; if (file) act(() => f(file))(x) } })
  const how = matchMedia('(hover:hover)').matches ? '点一下选，或拖进来' : '点一下上传或选图'
  const cell = ([k, n, say, pics]) => h('figure', { class: 'ftc' }, e[k]
    ? h('div', { class: 'ref', ...take(drop(k)) }, h('button', { class: 'pic', type: 'button', title: '点一下换一张', 'aria-label': `${n}，点一下换一张`, onclick: act(choose(k, n)) }, img(e[k], n, '', 1280)), h('button', { class: 'x', type: 'button', 'aria-label': `去掉${n}`, title: '去掉', onclick: act(async () => { const p = G.p, v = e[k]; await putEnd(k, ''); toast(`${n}去掉了。`, false, ['放回去', () => { if (G.p?.id === p.id) redraw({ frames: { ...ends(), [k]: v } }) /* 画幅刚才是什么还是什么 */ }]) }) }, icon('x', 14)))
    : h('button', { class: 'ref add', type: 'button', onclick: act(choose(k, n)), ...take(drop(k)) }, h('span', { class: 'deal3', 'aria-hidden': 'true' }, pics.map((x) => h('span', {}, small2(`lib:${x}`))), h('i', {}, icon('plus', 17))), h('b', {}, `放一张${n}`), h('small', {}, how)),
  h('figcaption', {}, h('b', {}, n), h('span', { class: k === 'first' && (must || alone) ? 'gold' : null }, k === 'first' && must ? `${apart(must).trimStart()}要有首帧才能拍` : k === 'first' && alone ? '还差这一张，放上才能拍' : e[k] ? say : `${say}，可以不放`)))
  return monitor(() => h('div', { class: `media fromto${+w < +t ? ' tall' : +w > +t ? ' wide' : ''}`, 'data-id': 'ends', style: `--one:${(w / t).toFixed(4)}` }, cell(ENDS[0]), h('i', { class: 'to', 'aria-hidden': 'true' }, icon('right', 18)), cell(ENDS[1])), { key: `fromto:${G.p.id}:${e.first}:${e.last}:${must}` })
}

S.say = (dv, ex) => {
  const d = D(), e = ends()
  // 模型就在这一页选：默认用推荐的那个；这个时长、画幅、首尾帧拍不了的点不了，写明为什么
  const lens = [...new Set([...SECS.map((x) => x * 1000), d.duration_ms])].sort((a, b) => a - b), [l, cur, tier] = modelOf(ex, d), want = find(l, d.model); if (cur && !d.model) save({ model: cur.id }, 500, true) // 选过的不覆盖：这会儿拍不了，先用别的顶着，改回去还是它
  const n = h('small', { class: 'dim' }), tell = () => { n.textContent = `${[...box.value].length} / 4000` }
  const box = h('textarea', { class: 'ask', rows: 2, 'aria-label': '提示词', 'data-n': '提示词', maxlength: 4000, placeholder: '例如：清晨的海边，浪花一层层拍在礁石上，一只海鸥从画面左边飞过。镜头贴着海面慢慢向前推', value: d.ask || '', oninput: () => { save({ ask: box.value }); tell() } }); tell()
  const blocked = dv.issues.some((x) => x.level === 'block' && x.id !== 'need-ask'), at = (id, e) => { e.dataset.id = id; return e } // 从“没有拍成”那一页过来，停在要改的那一样上（showMark）
  return { title: '写下想拍的画面', head: [badge('第 2 步，共 2 步')], body: h('div', { class: 'g21 say-p' },
    h('div', {}, issues(dv, (x) => x.level === 'block' && x.id !== 'need-ask'),
      h('section', { class: 'asking', 'data-id': 'ask' }, box, h('div', { class: 'under' }, h('span', { class: 'dim small' }, '镜头怎么走、要什么光线，也直接写在这里'), h('span', { class: 'right' }, n, mic(box)))),
      twoEnds(!e.first && want?.must && want.first ? want.name : '')),
    h('div', { class: 'card' }, crown('say', `${sec(d.duration_ms)} 秒，${shapeName(d.aspect)}`, cur ? `用 ${cur.name} 拍` : '还没有能用的模型'),
      at('timer', hd('多长', 'timer')), spools(lens.map((x) => [x, `${sec(x)} 秒`]), d.duration_ms, (v) => redraw({ duration_ms: v })),
      hd('画幅', 'crop'), shapes(C().aspects.map((a) => ({ ...a, name: a.name.replace(`${a.id} `, '') })), d.aspect, ownPic(d), (v) => redraw({ aspect: v })),
      at(G.ui.mark === 'screen' && !(cur?.tiers.length > 1) ? 'screen' : 'lens', hd('模型', 'lens')), l.length > 0 && lensNow(cur, l, { entry: true, shut: ex?.shut, ask: ex?.ask, note: swapped(ex, d.model, cur), pick: (id) => redraw({ model: id }) }),
      cur && cur.tiers.length > 1 && [at('screen', hd('清晰度', 'screen')), chips(cur.tiers.map((t) => [t, tierName(t)]), tier, (v) => redraw({ resolution: v }))],
      ex && !ex.relay && h('p', { class: 'dim' }, G.me.admin ? ['要用模型生成视频，先在 ', h('a', { href: '#/settings' }, '设置'), ' 里接入模型服务。'] : ODD),
      ex?.relay && !cur && banner(l.length ? stuck(l) : h('span', {}, allShut(ex.shut)), true),
      e.first && ex?.relay && !ex.public && banner(G.me.admin ? '还没有填本站公网地址，首帧和尾帧发不出去。请在设置里填写，或者先把图去掉。' : '现在发不了图，请联系客服，或者先把图去掉。', true))),
  status: '先报价，你确认了才开始', back: ['上一步', () => go('look')], next: ['生成视频', () => shoot(ex), blocked] }
}

const STATE = { queued: '排队中', submitting: '正在提交', running: '正在生成', unknown: '正在核对原单', done: '拍好了', failed: '没有拍成', cancelled: '已取消' }
/** 等了多久：1 分 20 秒 */
const spell = (ms) => { const s = Math.max(1, Math.round(ms / 1000)), m = Math.floor(s / 60); return m ? [h('b', {}, String(m)), '分', h('b', {}, String(s % 60)), '秒'] : [h('b', {}, String(s)), '秒'] }
/** 成片：左边是片子，底下一排是每一次拍的；右边等的时候看进度，拍好了看这一条用了什么。入门级一次拍一整段，所以每次只有一段 */
S.film = (dv, ex) => {
  const d = D(), all = (ex || []).filter((x) => x.kind === 'video' && !x.parent), f = { ...d.film, came: d.film?.came || d.timeline.find((c) => c.asset && !c.job_id)?.asset /* 以前另存的没有记下来：没有生成编号的那一格就是 */ }, done = (x) => x.segments[0].status === 'done' && !!x.segments[0].asset, lost = (x) => x.segments[0].status === 'done' && !x.segments[0].asset
  // 另存来的：从原片带过来的那一段也算一次，排在最后；它是在原片里拍的，这里没有模型和积分
  if (f.came) { const c = d.timeline.find((x) => x.asset === f.came); all.push({ id: 'came', came: true, active: 0, turned: !!c?.fill, same: !!c && !c.fill, segments: [{ status: 'done', asset: f.came, start_ms: 0, end_ms: c ? c.out_ms - c.in_ms : 0 }] }) }
  // 哪一次当成片（服务端在排粗剪时记下）：挑过的就用挑的，挑完又拍好了新的用新的；没挑过用最新的。它排进粗剪，升到精品级以后还在，接着配音、剪辑
  const last = all.findIndex((x) => x.id === (f.last || 'came')), pick = find(all, f.job || (f.came ? 'came' : '')), film = all.slice(0, Math.max(0, last)).find(done) || (pick && done(pick) ? pick : all[0] && done(all[0]) ? all[0] : d.timeline.some((c) => c.asset) ? null : all.find(done))
  // 打开就是成片那一次，下载的也是它；正在拍的、他点开看的，先看那一次
  const j = find(all, G.ui.job) || (all[0]?.active ? all[0] : film) || all[0]
  if (!j) return { title: '还没有生成', body: hollow('写好提示词，点“生成视频”，拍好的片子会出现在这里。'), next: ['去写提示词', () => go('say')] }
  const s = j.segments[0], busy = j.active > 0, ok = done(j), gone = lost(j), own = ownPic(d), spent = Date.now() - j.created, day = (t) => new Date(t).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  const nth = (x) => (x.came ? '原片那次' : `第 ${all.length - all.indexOf(x) - (f.came ? 1 : 0)} 次`), cutTo = (p, x) => post(`/projects/${p.id}/cut`, x.came ? { came: true } : { job_id: x.id })
  if (film && G.ui.cutFor !== film.id && !d.timeline.some((c) => c.asset === film.segments[0].asset)) { G.ui.cutFor = film.id; const p = G.p; flush().then(() => cutTo(p, film)).then((v) => { if (G.p?.id === p.id) { take(v); G.cover?.() } }).catch(() => {}) }
  const mineRef = d.frames?.first ? '这是首帧' : '这是你选的风格', used = film ? film === j : d.timeline.some((c) => c.asset === s.asset)
  // 拍过不止一次：一次一格，点哪格看哪次
  const takes = all.length > 1 && shelf(h('div', { class: 'grid takes', role: 'radiogroup', 'aria-label': '看哪一次拍的' }, all.map((x) => h('button', { class: `pick poster${x === j ? ' on' : ''}${done(x) ? '' : x.active ? ' busy' : ' bad'}`, type: 'button', role: 'radio', 'aria-checked': String(x === j), title: x.came ? '从原片带过来的' : `${day(x.created)}　${x.model}`, onclick: () => { G.ui.job = x.id; render() } }, done(x) ? img(x.segments[0].asset, '', '', 320) : h('div', { class: 'ph' }, x.active ? h('i', { class: 'pulse' }) : icon(lost(x) ? 'trash' : 'alert', 18)), x === film && h('span', { class: 'tag' }, '成片'), h('div', { class: 'cap' }, nth(x)), h('small', {}, x.came ? '带过来的' : done(x) ? day(x.created) : lost(x) ? '已删掉' : STATE[x.segments[0].status])))), 'takes')
  const cancel = async () => { if (!(await confirm('取消这次生成？', '还没开始的会直接取消并退回积分。已经交给模型服务的不能取消，会继续做完并照常扣费。', '申请取消', '先不取消'))) return; const r = await post(`/jobs/${j.id}/cancel`); toast(r.kept ? '已经交给模型服务了，不能取消，会继续做完。' : '已申请取消。'); render() }
  const use = async () => { const p = G.p; await flush(); const v = await cutTo(p, j); if (G.p?.id !== p.id) return; take(v); toast('好，成片换成这一次拍的。'); render() }
  const why = gone ? '这一次拍的视频已经删掉了。' : s.error || (s.status === 'cancelled' ? '这一次取消了。' : '没有拿到视频。')
  // 没拍成是因为哪一样，下一步就带他去改那一样，改别的没有用。已经改过那一样、换过模型的，直接再拍。每条：原因里的话、按钮、停在哪一处、是不是改过了
  const long = s.end_ms - s.start_ms, pics = [d.frames?.first, d.frames?.last].filter(Boolean).join(), stuckAt = !busy && !ok && !gone && !s.unsure && d.model === j.model_id
  const fix = stuckAt && [[/放好首帧/, '去放首帧', 'ends', !!d.frames?.first], [/把图去掉/, '去改首帧和尾帧', 'ends', !pics], [/换一档清晰度/, '去换清晰度', 'screen', d.resolution !== j.spec?.tier], [/换一个模型/, '去换模型', 'lens'], [/图片不符合/, '去换图', 'ends', pics !== (s.refs || []).map((x) => x[0]).join()], [/换一个时长/, '去换时长', 'timer', d.duration_ms !== long], [/改短一些|调整提示词|没有?通过.*审核/, '去改提示词', 'ask', (s.prompt || '').split('\n\n').slice(1).join('\n\n') !== (d.ask || '').trim()]].filter(([r]) => r.test(why)).slice(0, 1).find((x) => !x[3])
  // 只剩一档能拍的，那一页没有清晰度可挑：已经换成它了，直接去看价钱
  const only = fix?.[2] === 'screen' && why.match(/只能拍 ([^、。]+)。/)?.[1]
  // 照这一次拍的时候的画幅放：后来在提示词那一页换过画幅的，以前拍的不能跟着被裁掉。带过来的那一段不知道画幅，等视频读出来再定
  const face = ok ? monitor(() => h('video', { src: `${src(s.asset)}#t=0.1`, poster: thumb(s.asset, 1280), controls: true, playsinline: true, preload: 'metadata', 'aria-label': d.title, onloadedmetadata: j.came && ((e) => { const v = e.target, ar = v.videoWidth && shapeOf(v.videoWidth / v.videoHeight); if (!ar) return; v.closest('.mon')?.style.setProperty('--ar', (v.videoWidth / v.videoHeight).toFixed(4)); if (G.ui.cameAr !== `${s.asset} ${ar}`) { G.ui.cameAr = `${s.asset} ${ar}`; if (ar !== d.aspect) render() } }) }), { key: `film:${s.asset}`, ar: j.spec?.aspect || d.aspect, under: takes })
    : busy ? monitor(() => h('div', { class: 'media wait' }, img(own, '', '', 1280), h('i', { class: 'sweep', 'aria-hidden': 'true' })), { key: `film:wait:${j.id}:${own}`, cls: 'dev', tag: `${mineRef}，片子做好会换成视频`, under: takes })
      : monitor(h('div', { class: 'media flop' }, img(own, '', '', 1280), h('div', { class: 'no' }, icon(gone ? 'trash' : 'alert', 26), h('p', {}, why), h('small', {}, gone ? '是在素材里删的，找不回来，积分也不退。' : '没有拍成的积分会退回。'))), { under: takes })
  const own2 = j.came && G.ui.cameAr?.startsWith(`${s.asset} `) ? G.ui.cameAr.split(' ')[1] : '', turned = j.turned || (!!own2 && own2 !== d.aspect)
  const facts = h('div', { class: 'kvs' }, long > 0 && kvi('timer', 'orange', '时长', `${sec(long)} 秒`), (!j.came || own2 || j.same) && kvi('crop', 'teal', '画幅', [own2 || j.spec?.aspect || d.aspect, tierName(j.spec?.tier)].filter(Boolean).join('，')), j.came ? kvi('copy', 'violet', '来自', '原片，不另收积分') : kvi('lens', 'blue', '模型', j.model), !j.came && kvi('coins', 'amber', ok || gone ? '用了' : '积分', ok || gone ? `${j.points} 积分` : busy ? `${j.points} 积分，没拍成会退` : '已退回'), !ok && kvi('camera', 'violet', '开拍', day(j.created))), late = j.usual_ms > 0 && spent > j.usual_ms * 1.15
  return { poll: busy ? 3000 : 0, title: busy ? (s.status === 'queued' ? '排上队了' : '正在生成') : ok ? '拍好了' : gone ? '这一次的视频删掉了' : s.status === 'cancelled' ? '这一次取消了' : '这一次没有拍成',
    body: h('div', { class: 'g21' }, face, h('div', { class: 'card' },
      crown('film', busy ? spell(spent) : ok ? d.title : gone ? '删掉了' : s.status === 'cancelled' ? '取消了' : '没有拍成', busy ? (late ? '比平常久一点，还在做' : j.usual_ms ? `平常要 ${mins(j.usual_ms)}` : '这个模型头一次用，还不知道要多久') : j.came ? '另存时从原片带过来的' : ok ? `${all.length > 1 ? `${nth(j)}拍的，` : ''}${day(j.created)}` : gone ? (all.some(done) ? '另外几次拍的都还在' : '可以照现在的提示词再拍一次') : '积分会退回'),
      busy && [h('div', { class: 'bar2 live' }, h('i', { style: `width:${j.usual_ms > 0 ? Math.min(95, Math.round((spent / j.usual_ms) * 100)) : 30}%` })), pilled(askNotice(), 'bell')],
      facts, noteOf(s).map((x) => h('p', { class: 'small', style: 'margin-top:10px' }, x)),
      turned && h('p', { class: 'dim' }, `这是换画幅之前拍的。想要 ${d.aspect} 的，点“再生成一次”。`),
      j === film && j !== all[0] && !all[0].active && !done(all[0]) && !lost(all[0]) && h('p', { class: 'dim' }, `${nth(all[0])}${all[0].segments[0].status === 'cancelled' ? '取消了' : '没有拍成'}，积分已退回。`, link('看原因', () => { G.ui.job = all[0].id; render() })),
      ok && all.length > 1 && (j !== all[0] || !used) && h('p', { class: 'dim' }, j === all[0] ? '这是最新拍的一次。' : j.came ? '' : '这是之前拍的一次。', used ? '现在的成片用的就是它。' : link('把它当成片', use)),
      ok && h('button', { type: 'button', class: 'nextup', style: `--pic:url(${prop('mixer')})`, onclick: () => G.raise?.() }, h('b', {}, '接着做成精品'), h('small', {}, '加台词、配音、字幕和剪辑，这一段会带过去'), h('span', { class: 'link pill2' }, icon('up', 15), '升到精品级')))),
    status: busy ? '关掉网页也不会停，做好了回来就能看到' : ok ? '之前拍的都留着' : s.unsure ? `${ASK()}，先别再拍` : only ? `点一下换成 ${only}，先看价钱` : fix ? '改好这一样，再点“生成视频”' : '改一改提示词，或者直接再试一次',
    ...(busy ? { back: ['申请取消', cancel], next: ['下载视频', () => {}, true] } : ok ? { more: ['再生成一次', () => shoot()], back: ['改提示词', () => go('say')], next: ['下载视频', () => { location.href = src(s.asset, true) }] } : s.unsure ? { more: ['再生成一次', () => shoot()], next: ['改提示词', () => go('say')] } : only ? { back: ['改提示词', () => go('say')], next: [`按 ${only} 再拍一次`, () => { save({ resolution: only }); return shoot() }] } : fix ? { more: ['再生成一次', () => shoot()], next: [fix[1], () => { G.ui.mark = fix[2]; go('say') }] } : { back: ['改提示词', () => go('say')], next: ['再生成一次', () => shoot()] }) }
}
