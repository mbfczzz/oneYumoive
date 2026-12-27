// 入门级：两步出片。第一步定画面（质感、视频风格、人物图、场景图），第二步写提示词、选拍法、定时长和模型，点“生成视频”确认点数就开拍；拍好了在“成片”里看、下载、再来一次
import { G, h, api, get, post, take, save, flush, render, toast, modal, confirm, btn, badge, banner, hollow, link, check, chips, chip, card, kv, img, src, thumb, sec, nid, uuid, find, catName, pickImage, upload, act, icon, mic, amend, outdated, MAX, syncMax } from './core.js'
import { issues } from './create.js'
import { began, askNotice, leftOut, mins, noteOf } from './kit.js'
import { monitor, backing, tryOn, shelf } from './deck.js'
import { tix, rest, crown, hd, kvi, small2, termPic, spools, shapes, keepit, act2, pilled, prop } from './art.js'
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
  const [, cur, tier] = modelOf(ex, D()); if (!cur) return toast(!ex.relay ? (G.me.admin ? '还没有接入中转站。先到“设置”里接上，才能生成视频。' : '还没有接入中转站，请联系管理员。') : '现在的时长和画幅，接着的模型都拍不了。把时长改短一点，或者换个画幅。', true)
  const price = async () => { try { return await post('/quotes', { project_id: p.id, model: cur.id, tier, no_refs: !!G.ui.plain }) } catch (e) { if (e.alternatives?.length) e.message += ` 可以换成：${e.alternatives.join('、')}。`; throw e } }
  let q = await price(), r = null
  while (q && G.p?.id === p.id) {
    const { id } = q, rid = uuid(), refs = [...new Map(q.segments.flatMap((s) => s.refs || []).map((x) => [x[0], x[1]]))]
    r = await modal('这张票，确认就开拍', h('div', {}, q.unsure && banner(`上一次：${q.unsure}`, true), tix(p.doc.title ? `《${p.doc.title}》` : '这一条', q.points, '', rest(q.balance, q.points), [`${sec(q.ms)}″`, q.aspect, q.tier]), h('div', { class: 'kvs' }, kvi('lens', 'blue', '模型', q.model), refs.length > 0 && kvi('image', 'rose', '参考图', h('span', { class: 'pile' }, refs.map(([a, w]) => h('span', { title: w }, small2(a))))), q.usual_ms > 0 && kvi('hourglass', 'teal', '平常要等', mins(q.usual_ms)), G.me.admin && kvi('coins', 'orange', '中转站另收', (q.provider || '').replace(/^中转站\s*/, ''))), leftOut(q), h('details', { style: 'margin-top:16px' }, h('summary', { class: 'dim' }, '查看将发送的文字'), q.segments.map((s) => h('div', { class: 'pre small', style: 'margin-top:10px' }, s.prompt))), h('p', { class: 'dim small' }, '没有拍成会退回点数。', G.me.admin && '中转站已经扣的积分以它的账单为准。')), [['取消', null], [`确认生成（${q.points} 点）`, () => post('/jobs', { quote_id: id, request_id: rid, confirmed: true }).catch((e) => (e.code === 'same' ? e : outdated(e))), 'p']])
    if (!r?.outdated) break; q = await price()
  }
  if (!r || r.outdated || G.p?.id !== p.id) return
  G.ui.job = r.id || ''; began(p); toast(r.code === 'same' ? r.message : '已经开始生成，做好会自动显示在这里。'); if (location.hash.endsWith('/film')) render(); else go('film')
}
/** 场景图：头一张是这一场的主图，再放的记在 more 里，名字写在 note 上 */
const spotsOf = (d) => { const s = d.scenes[0], p = s?.place || {}, n = p.name || s?.title || '场景'; return p.asset ? [{ asset: p.asset, name: n }, ...(p.more || []).map((m) => ({ id: m.id, asset: m.asset, name: m.note || n }))] : [] }
/** 右上角写放了几张、能放几张（管理员在设置里定，默认各 1 张）。管理员点它，当场就能改 */
const tally = (n, max) => { const t = n > max ? `${n} 张` : max === 1 ? (n ? '放好了' : '一张') : n ? `${n} / ${max}` : `最多 ${max} 张`; return G.me.admin ? h('button', { type: 'button', class: 'lim', title: '改这里能放几张', 'aria-label': `${t}，改这里能放几张`, onclick: act(howMany) }, t, icon('gear', 13)) : h('small', {}, t) }
async function howMany() {
  const v = { faces: MAX.faces, places: MAX.places }, box = h('div'), draw = () => box.replaceChildren(...[['faces', '人物图', 'users'], ['places', '场景图', 'pin']].flatMap(([k, t, ic], i) => [hd(t, ic, `最多 ${v[k]} 张`), chips(Array.from({ length: MAX.top[i] }, (_, n) => [n + 1, String(n + 1)]), v[k], (x) => { v[k] = x; draw() })]), h('p', { class: 'dim small', style: 'margin-top:16px' }, '对整个网站的入门级生效，在“设置”里也能改。放得越多，模型越难分清谁是谁；有的模型一次只收一两张，带不上的会在报价时说明。')); draw()
  if (!(await modal('这里能放几张参考图？', box, [['取消', null], ['保存', true, 'p']]))) return
  syncMax(await api('PUT', '/easy', v)); toast('改好了，现在就生效。'); render()
}
/** 图库里现成的人物：两位示例片的主角，加上几套换过衣服的 */
const PEOPLE = () => [{ img: 'actor-ahe', name: '短发姑娘' }, { img: 'actor-linchuan', name: '蓝雨衣青年' }, ...C().looks]
/** 入门级一次生成整段，能选这几种时长 */
const SECS = [5, 10, 15, 30, 45]
const fits = (s, m) => find(C().styles, s)?.mediums.includes(m)
const tails = () => G.cat.terms.filter((t) => t.group === 'tail')
/** 空着的一格：里面叠着三张样片，看得出这里放什么；点一下去选图，也可以把图直接拖进来 */
const slot = (pics, name, hint, f, drop, wide, span) => h('button', { class: 'ref add' + (wide ? ' land' : ''), type: 'button', 'data-span': span || null, onclick: act(f),
  ondragover: (e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); e.currentTarget.classList.add('over') } }, ondragleave: (e) => e.currentTarget.classList.remove('over'),
  ondrop: (e) => { e.preventDefault(); e.currentTarget.classList.remove('over'); const file = e.dataTransfer.files[0]; if (file) act(() => drop(file))(e) } }, h('span', { class: 'deal3', 'aria-hidden': 'true' }, pics.map((x) => h('span', {}, small2(x))), h('i', {}, icon('plus', 17))), h('b', {}, name), h('small', {}, hint))
/** 图库里现成的一排：点一下就用上，再点一下拿掉 */
const ready = (name, l, has, f) => h('div', { class: 'ready', role: 'group', 'aria-label': name }, l.map((o) => { const v = `lib:${o.img}`, on = has(v); return h('button', { type: 'button', class: on ? 'on' : null, 'aria-pressed': String(on), 'aria-label': o.name, title: o.name, onclick: act(() => f(v, on)) }, small2(v)) }))
/** 放好的一格：整格就是这张图，点图换一张；名字写在图上，直接改；右上角去掉 */
const filled = (pic, name, tag, ask, rename, swap, drop, wide) => h('div', { class: 'ref' + (wide ? ' land' : '') },
  h('button', { class: 'pic', type: 'button', style: `--src:url(${thumb(pic, 320)})`, title: '点一下换一张', 'aria-label': `${tag}：${name}，点一下换一张`, onclick: act(swap) }, img(pic, name, '', 640)), h('span', { class: 'shade', 'aria-hidden': 'true' }),
  h('label', { class: 'nm' }, h('input', { value: name, 'aria-label': ask, maxlength: 12, placeholder: ask, onchange: (e) => { const v = e.target.value.trim(); if (!v || rename(v) === false) e.target.value = name }, onkeydown: (e) => { if (e.key === 'Enter' && !e.isComposing) e.target.blur() } }), icon('edit', 13)),
  h('button', { class: 'x', type: 'button', 'aria-label': `去掉${name}`, title: '去掉', onclick: act(async () => { if (matchMedia('(hover:none)').matches && !(await confirm(`去掉“${name}”这张${tag}图？`, '去掉以后可以再加回来。', '去掉', '留着'))) return; await drop() }) }, icon('x', 14)))

S.look = () => {
  const d = D(), sc = d.scenes[0], list = C().styles.filter((s) => (!s.off || s.id === d.style_id) && (d.medium ? s.mediums.includes(d.medium) : s.mediums.some((m) => m !== 'mix')))
  const setMedium = (id) => { if (id !== d.medium) redraw({ medium: id, ...(d.style_id && !fits(d.style_id, id) ? { style_id: '' } : {}) }) }
  // 先挑了风格的，质感跟着它来
  const setStyle = (s) => redraw({ style_id: s.id, ...(d.medium && s.mediums.includes(d.medium) ? {} : { medium: s.mediums.find((m) => m !== 'mix') }) })
  // 自己传的人物图要发给视频模型：头一次先问清楚能不能用
  const may = async () => G.ui.mayUse || (G.ui.mayUse = await modal('用这张图里的人', h('div', {}, h('p', {}, '人物图会当作长相和服装的参考，在确认生成时发给你选的视频模型。'), h('p', { class: 'dim' }, '图里是真人的话，请确认是你本人，或者已经得到对方许可。')), [['取消', null], ['确认，可以用', () => true, 'p']]))
  const faces = () => pickImage('选一张人物图', { lib: PEOPLE().map((o) => ({ img: o.img, name: o.name })) })
  const setPic = (id, v) => { const x = find(D().actors, id); if (!x) return; const k = x.looks.findIndex((l) => l.asset); amend('actors', id, k < 0 ? { photo: v } : { looks: x.looks.map((l, i) => (i === k ? { ...l, asset: v } : l)) }); render() }
  // 只能放一张的时候，挑了别的就是换掉它；能放几张的，满了要先去掉一张
  const putFace = (v) => { const l = D().actors; if (MAX.faces === 1 && l.length === 1) return setPic(l[0].id, v); if (l.length >= MAX.faces) return toast(`人物图最多放 ${MAX.faces} 张。先去掉一张。`, true); redraw({ actors: [...l, { id: nid(l, 'C'), name: (() => { for (let n = 1; ; n++) if (!l.some((x) => x.name === `人物 ${n}`)) return `人物 ${n}` })(), relation: '', features: '', looks: [{ id: nid([], 'K'), name: '人物图', desc: '', asset: v, trial: '' }], wear: [], traits: [], weapon_follows: true, origin: 'upload', consent: true }] }) }
  const mine = (v) => v.startsWith('lib:') || may()
  const addFace = async () => { const p = G.p, v = await faces(); if (v && (await mine(v)) && G.p?.id === p.id) putFace(v) }
  // 把图直接拖到格子上：传上去就用它
  const dropFace = async (file) => { const p = G.p; if (!(await may())) return; const v = await upload('image', file); if (v && G.p?.id === p.id) putFace(v.id) }
  const swapFace = async (a) => { const p = G.p, v = await faces(); if (v && (await mine(v)) && G.p?.id === p.id) setPic(a.id, v) }
  // 场景图也一样：头一张是主图，去掉它后面的补上来
  const setSpots = (l) => { const [a, ...more] = l; amend('scenes', sc.id, { place: { ...D().scenes[0].place, asset: a?.asset || '', ...(a && { name: a.name }), more: more.reduce((o, x) => [...o, { id: x.id || nid([...o, ...more.filter((y) => y.id)], 'M'), asset: x.asset, note: x.name }], []) } }); render() }
  const nameOf = (v, n) => C().places.find((x) => 'lib:' + x.img === v)?.name || n, putPlace = (v) => { if (!D().scenes[0]) return; const l = spotsOf(D()), one = MAX.places === 1 && l.length < 2; if (!one && l.length >= MAX.places) return toast(`场景图最多放 ${MAX.places} 张。先去掉一张。`, true); setSpots(one ? [{ asset: v, name: nameOf(v, l[0]?.name || D().scenes[0].place.name || '场景') }] : [...l, { asset: v, name: nameOf(v, l.length ? `场景 ${l.length + 1}` : D().scenes[0].place.name || '场景') }]) }
  const setPlace = async () => { const p = G.p, v = await pickImage('选一张场景图', { lib: C().places }); if (v && G.p?.id === p.id) putPlace(v) }
  const swapSpot = async (i) => { const p = G.p, v = await pickImage('选一张场景图', { lib: C().places }); if (v && G.p?.id === p.id) setSpots(spotsOf(D()).map((x, k) => (k === i ? { ...x, asset: v, name: nameOf(v, x.name) } : x))) }
  const dropPlace = async (file) => { const p = G.p, v = await upload('image', file); if (v && G.p?.id === p.id) putPlace(v.id) }
  // 有鼠标的可以把图拖进来；手机上只有点
  const how = matchMedia('(hover:hover)').matches ? '点一下选，或拖进来' : '点一下上传或选图'
  const face = (a, i) => filled(a.looks.find((l) => l.asset)?.asset || a.photo, a.name, '人物', `第 ${i + 1} 个人物叫什么`, (v) => { if (D().actors.some((x) => x.id !== a.id && x.name === v)) { toast('已经有人叫这个名字了。换一个，提示词里才分得清谁是谁。', true); return false } amend('actors', a.id, { name: v }) }, () => swapFace(a), () => redraw({ actors: D().actors.filter((x) => x.id !== a.id) }))
  const spots = spotsOf(d), spot = (x, i) => filled(x.asset, x.name, '场景', i ? `第 ${i + 1} 张场景图是哪里` : '这是哪里', (v) => { const l = spotsOf(D()); l[i] = { ...l[i], name: v }; setSpots(l) }, () => swapSpot(i), () => setSpots(spotsOf(D()).filter((_, k) => k !== i)), true)
  // 一排放几格：能放一张的就一大格，两张、四张的两格，别的三格一排；没放满的那几格连成一块
  const total = Math.max(MAX.faces, d.actors.length), cf = total === 4 ? 2 : Math.min(3, total), cp = Math.min(2, Math.max(MAX.places, spots.length))
  // 选中的风格铺满整块画布，名字写得很大；划过别的先看看，点下去才换。底下先挑质感、再挑风格，右边放参考图
  const m = find(C().mediums, d.medium), s = find(C().styles, d.style_id), name = h('b', {}, (s || m)?.name || ''), words = h('p', {}, s?.words || ''), stage = h('div', { class: 'media' }, backing((s || m)?.img || 'cover'))
  const row = h('div', { class: 'grid', role: 'radiogroup', 'aria-label': '视频风格' }, list.map((x) => card({ ...x, tag: d.medium ? '' : x.tag }, d.style_id === x.id, () => setStyle(x))))
  const mats = h('div', { class: 'feels', role: 'radiogroup', 'aria-label': '质感' }, C().mediums.filter((x) => x.id !== 'mix').map((x) => h('button', { type: 'button', role: 'radio', class: x.id === d.medium ? 'on' : null, 'aria-checked': String(x.id === d.medium), onclick: () => setMedium(x.id) }, small2(`lib:${x.img}`), h('b', {}, x.name))))
  const show = monitor(stage, { cls: 'full look', under: [h('div', { class: 'bill' }, name, words), mats, shelf(row, 'look')] }); tryOn(row, stage, name, words)
  const worn = (v) => D().actors.find((a) => a.looks.some((l) => l.asset === v) || a.photo === v)
  return { title: '想拍成什么样子？', head: [badge('第 1 步，共 2 步')], body: h('div', { class: 'g21' }, show,
    h('div', { class: 'card' }, crown('look', '照着谁拍', '可以不放。放了，长相、衣服和环境都照着来'),
      hd('人物', 'users', '', tally(d.actors.length, MAX.faces)), h('div', { class: 'refbox' }, h('div', { class: 'refs', 'data-n': cf },
        d.actors.map(face), d.actors.length < MAX.faces && slot(['lib:actor-linchuan', 'lib:actor-ahe', 'lib:look-ancient'], d.actors.length ? '再加一个' : '放一张人物图', how, addFace, dropFace, false, cf - (d.actors.length % cf)))),
      ready('图库里的人物', PEOPLE(), (v) => !!worn(v), (v, on) => { if (on) return redraw({ actors: D().actors.filter((x) => x !== worn(v)) }); putFace(v) }),
      hd('场景', 'pin', '', tally(spots.length, MAX.places)), h('div', { class: 'refbox' }, h('div', { class: 'refs lands', 'data-n': cp }, spots.map(spot), spots.length < MAX.places && slot(C().places.slice(0, 3).map((x) => `lib:${x.img}`), spots.length ? '再加一处' : '放一张场景图', how, setPlace, dropPlace, true, cp - (spots.length % cp)))),
      ready('图库里的场景', C().places, (v) => spots.some((x) => x.asset === v), (v, on) => { if (on) return setSpots(spotsOf(D()).filter((x) => x.asset !== v)); putPlace(v) }))),
  status: [catName('mediums', d.medium), catName('styles', d.style_id), d.actors.length > 0 && `${d.actors.length} 张人物图`, spots.length > 0 && `${spots.length} 张场景图`].filter(Boolean).join('　') || '先选质感和风格', next: ['下一步：提示词', () => go('say'), !d.medium || !d.style_id] }
}

/** 自己的画面：放过的场景图、人物图，都没放就是选的风格 */
const ownPic = (d) => d.scenes[0]?.place.asset || d.actors.flatMap((a) => [...a.looks.map((l) => l.asset), a.photo]).find(Boolean) || `lib:${(find(C().styles, d.style_id) || find(C().mediums, d.medium))?.img || 'cover'}`
/** 看得见的拍法配了示意图：同一个人、同一个码头，换景别、换光线、换节奏。运镜和画面拿手头的画面当场演 */
const drawn = (t) => { const [, k, n] = /^tail\.(shot|light|pace)\.(\d)$/.exec(t.id) || []; return k ? `lib:tail-${k}-${n}` : '' }
/** 动作和打斗的几条规矩：每条一张小图，指着它的时候放在取景器角上 */
const posed = (t) => (MANY.includes(t.cat) ? termPic(t) : '')
const acted = (t) => /^tail\.(move|grade)\.([1-6])$/.exec(t.id)?.slice(1)
/** 取景器里垫底的那张：最近选的、有示意图的那一个；没有就用自己的画面 */
const basis = (l) => l.map(drawn).filter(Boolean).pop() || ownPic(D())
/** 这几类是几条规矩，互不冲突，可以多选；别的每一类只留一个 */
const MANY = ['action', 'fight']
/** 每一类拍法的图标 */
const TAIL = { shot: 'crop', move: 'camera', light: 'sun', pace: 'timer', grade: 'palette', action: 'bolt', fight: 'sword' }
/** 取景器：把选上的镜头、光线、节奏和画面演给人看。aim(选上的几个, 正在看哪一个) */
function finder() {
  const cam = h('div', { class: 'cam' }), say = h('p', {}), pip = h('div', { class: 'pip', 'aria-hidden': 'true' }), box = h('div', { class: 'media finder' }, h('div', { class: 'glass' }, cam, h('i', { class: 'veil' })), h('i', { class: 'corners', 'aria-hidden': 'true' }), pip, h('div', { class: 'hud' }, h('b', {}, '示意'), say)); let now = ''
  box.aim = (list, at) => {
    const all = at ? [...list.filter((t) => t.cat !== at.cat), at] : list, pic = (at && drawn(at)) || basis(all)
    for (const k of ['move', 'grade', 'pace']) { const t = all.find((x) => x.cat === k), n = t && (acted(t)?.[1] || (drawn(t) && t.id.slice(-1))); n ? (box.dataset[k] = n) : delete box.dataset[k] }
    say.textContent = at ? `${at.text.startsWith(at.name) ? '' : `${at.name}　`}${at.text.replace(/。$/, '')}` : all.length ? all.map((t) => t.name).join(' · ') : '划过下面的选项，先看看是什么感觉'
    const p = at && posed(at); pip.classList.toggle('in', !!p); if (p) pip.replaceChildren(h('img', { src: p, alt: '' }))
    if (pic === now) return; now = pic; const old = [...cam.children], m = h('img', { src: src(pic), alt: '', decoding: 'async' }), go = () => { if (now !== pic) return m.remove(); m.classList.add('on'); box.closest('.mon')?.light?.(m, true); setTimeout(() => old.forEach((x) => x.remove()), 460) }
    cam.append(m); m.decode().then(go, go)
  }
  return box
}

S.say = (dv, ex) => {
  // 没写、没选的时候，存下来的片子里没有这两项
  const d = D(), all = tails(), full = (x) => all.find((t) => t.id === x.id) || { cat: '', ...x }, mine = () => (D().tails || []).map(full), on = (t) => mine().some((x) => x.id === t.id)
  const cats = [...new Map(all.map((t) => [t.cat, t.cat_name]))]; if (!cats.some(([c]) => c === G.ui.tail)) G.ui.tail = mine().at(-1)?.cat || cats[0]?.[0] || ''
  const m = find(C().mediums, d.medium), s = find(C().styles, d.style_id), shape = find(C().aspects, d.aspect)?.name || d.aspect
  const refs = [...d.actors.map((a) => [a.looks.find((l) => l.asset)?.asset || a.photo, a.name]), ...spotsOf(d).map((x) => [x.asset, x.name])].filter((x) => x[0])
  // 模型就在这一页选：默认用推荐的那个；这个时长、画幅拍不了的点不了，写明为什么
  const lens = [...new Set([...SECS.map((x) => x * 1000), d.duration_ms])].sort((a, b) => a - b), [l, cur, tier] = modelOf(ex, d), takes = cur && ['multi', 'frames'].includes(cur.mode) && refs.length > 0; if (cur && d.model !== cur.id) save({ model: cur.id }, 500, true)
  // 会这样告诉模型：和真正发出去的一样。先说每张参考图是谁、是哪里（同一张图只发一次），再是服务端拼好的开头、他写的原话、选的拍法
  const told = h('p', { class: 'told' }), n = h('small', { class: 'dim' }), head = (dv.full || '').split('\n\n')[0]
  const intro = () => {
    if (cur?.mode !== 'multi' || G.ui.plain) return ''; const say = new Map(), put = (a, w) => a && (say.has(a) ? say.set(a, `${say.get(a)}，也是${w}`) : say.size < cur.refs && say.set(a, w))
    for (const a of d.actors) { const x = a.looks.find((k) => k.asset)?.asset; put(x || a.photo, x ? `${a.name}的人物图，全片保持这个长相和服装` : `${a.name}的长相参考${a.looks.length ? '，衣服按文字里写的' : ''}`) }
    for (const x of spotsOf(d)) put(x.asset, `“${x.name}”的场景图`); return [...say.values()].map((w, i) => `第 ${i + 1} 张参考图 @图${i + 1} 是${w}。`).join('\n')
  }
  const tell = () => { const t = (D().tails || []).map((x) => (x.text || x.name).trim().replace(/。+$/, '')).filter(Boolean).join('，') /* 用选的时候存下的那句：词库后来改过的，发出去的还是它 */, v = box.value.trim(), i = intro(); told.replaceChildren(...[i && `${i}\n\n`, head, '\n\n', h('b', { class: v ? null : 'none' }, v || '（还没写想拍的画面）'), t && `\n\n${t}。`].filter(Boolean)); n.textContent = `${[...box.value].length} / 4000` }
  const box = h('textarea', { class: 'ask', rows: 2, 'aria-label': '提示词', 'data-n': '提示词', maxlength: 4000, placeholder: '例如：清晨的海边，浪花一层层拍在礁石上，一只海鸥从画面左边飞过。镜头贴着海面慢慢向前推', value: d.ask || '', oninput: () => { save({ ask: box.value }); tell() } })
  // 点人物的名字，写到光标那里；还没点进去过就接在最后
  const names = d.actors.map((a) => a.name).filter(Boolean), put = (t) => { const seen = box.dataset.used, a = seen ? box.selectionStart : box.value.length, b = seen ? box.selectionEnd : a; box.setRangeText(t, a, b, 'end'); box.dispatchEvent(new Event('input', { bubbles: true })); box.focus() }; box.addEventListener('focus', () => { box.dataset.used = 1 })
  // 拍法：选上的跟在提示词后面，一个一个能去掉；下面按类别挑，划过先在取景器里看
  const cam = monitor(finder, { key: `finder:${G.p.id}`, cls: 'eye' }), view = cam.querySelector('.finder'), chosen = h('div', { class: 'tokens' }), deck = h('div', { class: 'deck' })
  const pick = (t) => { const l = D().tails || [], has = on(t); if (!has && l.length >= 12) return toast('拍法最多选 12 个。先去掉一个。', true); save({ tails: has ? l.filter((x) => x.id !== t.id) : [...l.filter((x) => MANY.includes(t.cat) || full(x).cat !== t.cat), { id: t.id, v: t.v, name: t.name, text: t.text, by: '', to: '', span: '' }] }); draw(has ? null : t) }
  const face = (t, under) => { const p = posed(t); if (p) return h('img', { src: p, alt: '', loading: 'lazy' }); const [k, n] = acted(t) || [], pic = drawn(t) || (k && under); return pic && h('span', { class: 'finder mini', ...(k && { [`data-${k}`]: n }) }, h('span', { class: 'cam' }, img(pic, '', 'on', 640)), h('i', { class: 'veil' })) }
  const opt = (t, under) => { const pic = face(t, under), yes = on(t), many = MANY.includes(t.cat); return h('button', { class: `pick opt${pic ? ' poster' : ' rule'}${yes ? ' on' : ''}`, type: 'button', role: many ? 'checkbox' : 'radio', 'aria-checked': String(yes), 'aria-label': `${t.name}：${t.text}`, 'data-tail': t.id, onclick: act(() => pick(t)) }, pic || null, h('div', { class: 'cap' }, t.name), !pic && h('p', {}, t.text), (many || !pic) && h('i', { class: 'dot sq', 'aria-hidden': 'true' })) }
  function draw(at) {
    const l = mine(), c = G.ui.tail, list = all.filter((t) => t.cat === c), row = h('div', { class: 'grid opts', role: MANY.includes(c) ? 'group' : 'radiogroup', 'aria-label': cats.find(([k]) => k === c)?.[1] || '' }, list.map((t) => opt(t, basis(l)))); let w = 0
    row.addEventListener('pointerover', (e) => { const t = e.pointerType === 'mouse' && list.find((x) => x.id === e.target.closest('[data-tail]')?.dataset.tail); if (!t) return; clearTimeout(w); w = setTimeout(() => view.aim(mine(), t), 110) }); row.addEventListener('pointerleave', () => { clearTimeout(w); view.aim(mine()) })
    const keep = document.activeElement?.closest?.('.opts,.cats') && deck.contains(document.activeElement) ? [...deck.querySelectorAll('button')].indexOf(document.activeElement) : -1
    deck.replaceChildren(h('div', { class: 'catline' }, h('div', { class: 'chips seg cats', role: 'radiogroup', 'aria-label': '拍法的类别' }, cats.map(([k, name]) => { const has = l.filter((t) => t.cat === k).map((t) => t.name); return chip([icon(TAIL[k] || 'film', 15), name, has.length > 0 && h('i', { class: 'has', title: has.join('、') })], k === c, () => { G.ui.tail = k; draw() }) })), h('span', { class: 'dim small' }, MANY.includes(c) ? '可以多选' : '选一个')), shelf(row, `tail-${c}`))
    if (keep >= 0) deck.querySelectorAll('button')[keep]?.focus({ preventScroll: true })
    chosen.replaceChildren(h('span', { class: 'dim small' }, '拍法'), ...(l.length ? l.map((t) => h('button', { class: 'token', type: 'button', title: t.text, 'aria-label': `去掉拍法：${t.name}`, onclick: () => pick(t) }, posed(t) ? h('img', { src: posed(t), alt: '' }) : drawn(t) ? small2(drawn(t)) : icon(TAIL[t.cat] || 'film', 14), t.name, icon('x', 11))) : [h('span', { class: 'dim small' }, '还没选。想怎么拍，在下面挑')])); view.aim(l, at); tell()
  }
  cam.append(deck); draw()
  /** 一个模型一颗镜头：能不能拍这个时长和画幅，拍不了的写明为什么 */
  const body = (x) => h('button', { type: 'button', class: `lensc${x === cur ? ' on' : ''}`, disabled: !x.usable, role: 'radio', 'aria-checked': String(x === cur), onclick: () => { G.ui.lens = false; redraw({ model: x.id }) } }, h('i', { class: `lensball g-${x.mode}`, 'aria-hidden': 'true' }), h('span', { class: 'nm2' }, h('b', {}, x.name), x.recommended && h('em', {}, '推荐')), h('span', { class: 'fit' }, x.fit), x.limit && h('span', { class: 'gold small' }, x.limit))
  const blocked = dv.issues.some((x) => x.level === 'block' && x.id !== 'need-ask')
  return { title: '写下想拍的画面', head: [badge('第 2 步，共 2 步')], body: h('div', { class: 'g21 say-p' },
    h('div', {}, issues(dv, (x) => x.level === 'block' && x.id !== 'need-ask'),
      h('section', { class: 'asking' }, box, h('div', { class: 'under' }, chosen, h('span', { class: 'right' }, n, mic(box)))),
      names.length > 0 && h('p', { class: 'names dim small' }, '写到人物时用他们的名字：', names.map((x) => h('button', { class: 'token add', type: 'button', title: `把“${x}”写进提示词`, onclick: () => put(x) }, x))), cam),
    h('div', { class: 'card' }, crown('say', `${sec(d.duration_ms)} 秒，${shape.replace(`${d.aspect} `, '')}`, cur ? `用 ${cur.name} 拍` : '还没有能用的模型'),
      hd('多长', 'timer'), spools(lens.map((x) => [x, `${sec(x)} 秒`]), d.duration_ms, (v) => redraw({ duration_ms: v })),
      hd('画幅', 'crop'), shapes(C().aspects.map((a) => ({ ...a, name: a.name.replace(`${a.id} `, '') })), d.aspect, ownPic(d), (v) => redraw({ aspect: v })),
      hd('模型', 'lens', '', cur && l.length > 1 && pilled(link(G.ui.lens ? '收起' : `换一个（${l.length - 1}）`, () => { G.ui.lens = !G.ui.lens; render() }), 'again')), cur && h('div', { class: 'lensbox', role: 'radiogroup', 'aria-label': '用哪个模型' }, body(cur), G.ui.lens && l.filter((x) => x !== cur).map(body)),
      !cur && l.length > 0 && h('div', { class: 'lensbox', role: 'radiogroup', 'aria-label': '用哪个模型' }, l.map(body)),
      cur && cur.tiers.length > 1 && [hd('清晰度', 'screen'), chips(cur.tiers.map((t) => [t, t]), tier, (v) => redraw({ resolution: v }))],
      ex && !ex.relay && h('p', { class: 'dim' }, G.me.admin ? ['要用模型生成视频，先在 ', h('a', { href: '#/settings' }, '设置'), ' 里接入中转站。'] : '还没有接入中转站，请联系管理员。'),
      ex?.relay && !cur && banner('这个时长和画幅，现在接着的模型都拍不了。把时长改短一点，或者换个画幅。', true),
      h('button', { type: 'button', class: 'tryrow', onclick: () => go('look') }, refs.length ? h('span', { class: 'pile' }, refs.slice(0, 4).map(([a, w]) => h('span', { title: w }, small2(a)))) : h('i', { class: 'th2', 'aria-hidden': 'true', style: `--pic:url(${prop('rack')})` }), h('span', {}, h('b', {}, refs.length ? `照着 ${refs.length} 张参考图拍` : '还可以放参考图'), h('small', {}, G.ui.plain ? '这次不发，只用文字' : refs.length ? '点这里换或者去掉' : '人物和场景会照着它拍')), icon('right', 16)),
      takes && keepit('page', '只用文字生成', '不发送参考图', !!G.ui.plain, (v) => { G.ui.plain = v; render() }),
      takes && ex && !ex.public && !G.ui.plain && banner('还没有填本站公网地址，参考图发不出去。请管理员在设置里填写，或打开“只用文字生成”。', true),
      h('details', { class: 'tells', open: !!G.ui.tells, ontoggle: (e) => (G.ui.tells = e.target.open) }, h('summary', {}, '会这样告诉模型'), told))),
  status: '先报价，你确认了才开始', back: ['上一步', () => go('look')], next: ['生成视频', () => shoot(ex), blocked] }
}

const STATE = { queued: '排队中', submitting: '正在提交', running: '正在生成', unknown: '正在核对原单', done: '拍好了', failed: '没有拍成', cancelled: '已取消' }
/** 等了多久：1 分 20 秒 */
const spell = (ms) => { const s = Math.max(1, Math.round(ms / 1000)), m = Math.floor(s / 60); return m ? [h('b', {}, String(m)), '分', h('b', {}, String(s % 60)), '秒'] : [h('b', {}, String(s)), '秒'] }
/** 成片：左边是片子，底下一排是每一次拍的；右边等的时候看进度，拍好了看这一条用了什么。入门级一次拍一整段，所以每次只有一段 */
S.film = (dv, ex) => {
  const d = D(), all = (ex || []).filter((x) => x.kind === 'video' && !x.parent), f = { ...d.film, came: d.film?.came || d.timeline.find((c) => c.asset && !c.job_id)?.asset /* 以前另存的没有记下来：没有生成编号的那一格就是 */ }, done = (x) => x.segments[0].status === 'done' && !!x.segments[0].asset, lost = (x) => x.segments[0].status === 'done' && !x.segments[0].asset
  // 另存来的：从原片带过来的那一段也算一次，排在最后；它是在原片里拍的，这里没有模型和点数
  if (f.came) { const c = d.timeline.find((x) => x.asset === f.came); all.push({ id: 'came', came: true, active: 0, turned: !!c?.fill, same: !!c && !c.fill, segments: [{ status: 'done', asset: f.came, start_ms: 0, end_ms: c ? c.out_ms - c.in_ms : 0 }] }) }
  // 哪一次当成片（服务端在排粗剪时记下）：挑过的就用挑的，挑完又拍好了新的用新的；没挑过用最新的。它排进粗剪，升到精品级以后还在，接着配音、剪辑
  const last = all.findIndex((x) => x.id === (f.last || 'came')), pick = find(all, f.job || (f.came ? 'came' : '')), film = all.slice(0, Math.max(0, last)).find(done) || (pick && done(pick) ? pick : all[0] && done(all[0]) ? all[0] : d.timeline.some((c) => c.asset) ? null : all.find(done))
  // 打开就是成片那一次，下载的也是它；正在拍的、他点开看的，先看那一次
  const j = find(all, G.ui.job) || (all[0]?.active ? all[0] : film) || all[0]
  if (!j) return { title: '还没有生成', body: hollow('写好提示词，点“生成视频”，拍好的片子会出现在这里。'), next: ['去写提示词', () => go('say')] }
  const s = j.segments[0], busy = j.active > 0, ok = done(j), gone = lost(j), own = ownPic(d), spent = Date.now() - j.created, day = (t) => new Date(t).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  const nth = (x) => (x.came ? '原片那次' : `第 ${all.length - all.indexOf(x) - (f.came ? 1 : 0)} 次`), cutTo = (p, x) => post(`/projects/${p.id}/cut`, x.came ? { came: true } : { job_id: x.id })
  if (film && G.ui.cutFor !== film.id && !d.timeline.some((c) => c.asset === film.segments[0].asset)) { G.ui.cutFor = film.id; const p = G.p; flush().then(() => cutTo(p, film)).then((v) => { if (G.p?.id === p.id) take(v) }).catch(() => {}) }
  const mineRef = own.startsWith('lib:style') || own.startsWith('lib:medium') || !(d.scenes[0]?.place.asset || d.actors.length) ? '这是你选的风格' : '这是你放的参考图', used = film ? film === j : d.timeline.some((c) => c.asset === s.asset)
  // 拍过不止一次：一次一格，点哪格看哪次
  const takes = all.length > 1 && shelf(h('div', { class: 'grid takes', role: 'radiogroup', 'aria-label': '看哪一次拍的' }, all.map((x) => h('button', { class: `pick poster${x === j ? ' on' : ''}${done(x) ? '' : x.active ? ' busy' : ' bad'}`, type: 'button', role: 'radio', 'aria-checked': String(x === j), title: x.came ? '从原片带过来的' : `${day(x.created)}　${x.model}`, onclick: () => { G.ui.job = x.id; render() } }, done(x) ? img(x.segments[0].asset, '', '', 320) : h('div', { class: 'ph' }, x.active ? h('i', { class: 'pulse' }) : icon(lost(x) ? 'trash' : 'alert', 18)), x === film && h('span', { class: 'tag' }, '成片'), h('div', { class: 'cap' }, nth(x)), h('small', {}, x.came ? '带过来的' : done(x) ? day(x.created) : lost(x) ? '已删掉' : STATE[x.segments[0].status])))), 'takes')
  const cancel = async () => { if (!(await confirm('取消这次生成？', '还没开始的会直接取消并退回点数。已经交给中转站的不能取消，会继续做完并照常扣费。', '申请取消', '先不取消'))) return; const r = await post(`/jobs/${j.id}/cancel`); toast(r.kept ? '已经交给中转站了，不能取消，会继续做完。' : '已申请取消。'); render() }
  const use = async () => { const p = G.p; await flush(); const v = await cutTo(p, j); if (G.p?.id !== p.id) return; take(v); toast('好，成片换成这一次拍的。'); render() }
  const why = gone ? '这一次拍的视频已经删掉了。' : s.error || (s.status === 'cancelled' ? '这一次取消了。' : '没有拿到视频。')
  // 照这一次拍的时候的画幅放：后来在提示词那一页换过画幅的，以前拍的不能跟着被裁掉。带过来的那一段不知道画幅，等视频读出来再定
  const face = ok ? monitor(() => h('video', { src: `${src(s.asset)}#t=0.1`, poster: thumb(s.asset, 1280), controls: true, playsinline: true, preload: 'metadata', 'aria-label': d.title, onloadedmetadata: j.came && ((e) => { const v = e.target; if (v.videoWidth) v.closest('.mon')?.style.setProperty('--ar', (v.videoWidth / v.videoHeight).toFixed(4)) }) }), { key: `film:${s.asset}`, ar: j.spec?.aspect || d.aspect, under: takes })
    : busy ? monitor(() => h('div', { class: 'media wait' }, img(own, '', '', 1280), h('i', { class: 'sweep', 'aria-hidden': 'true' })), { key: `film:wait:${j.id}:${own}`, cls: 'dev', tag: `${mineRef}，片子做好会换成视频`, under: takes })
      : monitor(h('div', { class: 'media flop' }, img(own, '', '', 1280), h('div', { class: 'no' }, icon(gone ? 'trash' : 'alert', 26), h('p', {}, why), h('small', {}, gone ? '是在素材里删的，找不回来，点数也不退。' : '没有拍成的点数会退回。'))), { under: takes })
  const long = s.end_ms - s.start_ms, facts = h('div', { class: 'kvs' }, long > 0 && kvi('timer', 'orange', '时长', `${sec(long)} 秒`), (!j.came || j.same) && kvi('crop', 'teal', '画幅', [j.spec?.aspect || d.aspect, j.spec?.tier].filter(Boolean).join('，')), j.came ? kvi('copy', 'violet', '来自', '原片，不另收点数') : kvi('lens', 'blue', '模型', j.model), !j.came && kvi('coins', 'amber', ok || gone ? '用了' : '点数', ok || gone ? `${j.points} 点` : busy ? `${j.points} 点，没拍成会退` : '已退回'), !ok && kvi('camera', 'violet', '开拍', day(j.created))), late = j.usual_ms > 0 && spent > j.usual_ms * 1.15
  return { poll: busy ? 3000 : 0, title: busy ? (s.status === 'queued' ? '排上队了' : '正在生成') : ok ? '拍好了' : gone ? '这一次的视频删掉了' : s.status === 'cancelled' ? '这一次取消了' : '这一次没有拍成',
    body: h('div', { class: 'g21' }, face, h('div', { class: 'card' },
      crown('film', busy ? spell(spent) : ok ? d.title : gone ? '删掉了' : s.status === 'cancelled' ? '取消了' : '没有拍成', busy ? (late ? '比平常久一点，还在做' : j.usual_ms ? `平常要 ${mins(j.usual_ms)}` : '这个模型头一次用，还不知道要多久') : j.came ? '另存时从原片带过来的' : ok ? `${all.length > 1 ? `${nth(j)}拍的，` : ''}${day(j.created)}` : gone ? (all.some(done) ? '另外几次拍的都还在' : '可以照现在的提示词再拍一次') : '点数会退回'),
      busy && [h('div', { class: 'bar2 live' }, h('i', { style: `width:${j.usual_ms > 0 ? Math.min(95, Math.round((spent / j.usual_ms) * 100)) : 30}%` })), pilled(askNotice(), 'bell')],
      facts, noteOf(s).map((x) => h('p', { class: 'small', style: 'margin-top:10px' }, x)),
      j.turned && h('p', { class: 'dim' }, `这是换画幅之前拍的。想要 ${d.aspect} 的，点“再生成一次”。`),
      j === film && j !== all[0] && !all[0].active && !done(all[0]) && !lost(all[0]) && h('p', { class: 'dim' }, `${nth(all[0])}${all[0].segments[0].status === 'cancelled' ? '取消了' : '没有拍成'}，点数已退回。`, link('看原因', () => { G.ui.job = all[0].id; render() })),
      ok && all.length > 1 && (j !== all[0] || !used) && h('p', { class: 'dim' }, j === all[0] ? '这是最新拍的一次。' : j.came ? '' : '这是之前拍的一次。', used ? '现在的成片用的就是它。' : link('把它当成片', use)),
      ok && h('button', { type: 'button', class: 'nextup', style: `--pic:url(${prop('mixer')})`, onclick: () => G.raise?.() }, h('b', {}, '接着做成精品'), h('small', {}, '加台词、配音、字幕和剪辑，这一段会带过去'), h('span', { class: 'link pill2' }, icon('up', 15), '升到精品级')))),
    status: busy ? '关掉网页也不会停，做好了回来就能看到' : ok ? '之前拍的都留着' : '改一改提示词，或者直接再试一次',
    ...(busy ? { back: ['申请取消', cancel], next: ['下载视频', () => {}, true] } : ok ? { more: ['再生成一次', () => shoot()], back: ['改提示词', () => go('say')], next: ['下载视频', () => { location.href = src(s.asset, true) }] } : { back: ['改提示词', () => go('say')], next: ['再生成一次', () => shoot()] }) }
}
