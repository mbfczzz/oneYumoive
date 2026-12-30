// 新手版：先选做什么视频，再在一页里选风格、放图、写故事，点“生成视频”确认积分就开拍；拍好了在“成片”里看、下载、再来一次。
// 每一栏名目底下都写着选没选；点一下只换变了的地方，不整页重画。样子在 easy.css
import { G, h, get, post, take, save, flush, render, toast, modal, confirm, link, btn, img, src, thumb, sec, uuid, find, pickImage, pickFile, ACCEPT, upload, act, icon, mic, outdated, derive, composing, drew, ODD, ASK, tierName, requote, PIC, single } from './core.js'
import { began, askNotice, mins, noteOf, instead, allShut, seen1 } from './kit.js'
import { monitor, shelf } from './deck.js'
import { tix, rest, kvi, small2, pilled } from './art.js'
import { mlogo, famOf, cabinet, swapped } from './lens.js'
const D = () => G.p.doc, C = () => G.cat.catalog, E = () => C().easy
const go = (s) => { location.hash = `#/p/${G.p.id}/${s}` }
const S = {}
export default S

// ---------- 目录 ----------
/** 新手版自己的一套图，竖的是视频和版本，横的是风格 */
export const pic = (n) => `/img/easy/${n}.webp?v=${PIC}`
const art = (n, alt = '') => h('img', { src: pic(n), alt, decoding: 'async', draggable: 'false' })
export const kindOf = (d) => find(E().kinds, d.video_type)
const STYLES = () => E().styles.flatMap((g) => g.list.map((x) => ({ ...x, medium: g.medium, group: g.name })))
/** 选的风格。以前的片子可能选过这里没有的，照原来的名字说 */
const styleOf = (d) => find(STYLES(), d.style_id) || (d.style_id && find(C().styles, d.style_id) ? { id: d.style_id, medium: d.medium, old: find(C().styles, d.style_id) } : null)
const styleName = (s) => (s.old ? s.old.name : s.name)
/** 这种视频用得上的几组提示词（目录里写着）。勾过的、换了视频以后看不到的那一组先不算，换回来还在 */
const groups = (d) => (kindOf(d)?.words || ['feel', 'fight']).map((k) => find(E().words, k))
const picked = (d) => { const l = groups(d).flatMap((g) => g.list.map((x) => x.id)); return (d.words || []).filter((x) => l.includes(x)) }
/** 放了两个人的，故事框里的例子把两个名字都写上 */
const PAIR = { commerce: (a, b) => `${a}把东西递给${b}，${b}一用就笑了`, visit: (a, b) => `${a}带着${b}推开小店的门`, action: (a, b) => `${a}拦住${b}，两人过了三招` }, pair = (k, a, b) => (PAIR[k] || ((x, y) => `${x}把信塞给${y}，转身就走`))(a, b)
/** 台词框里的例子：[谁, 说什么] */
const LINE = { film: ['她', '你怎么才来？'], commerce: ['老板娘', '早上倒的水，晚上还烫嘴。'], visit: ['老板', '趁热吃，凉了就不香了。'], action: ['黑衣人', '你走不掉了。'] }
/** 一次生成整段，能选这几种时长 */
const SECS = [5, 10, 15, 30, 45]
/** 人物图最多几张：带货的多一格商品图，少一张；口播只有一个人说话（服务端 plan::easy_most） */
const sells = (d) => d.video_type === 'commerce', most = (d) => ({ commerce: 2, talk: 1 })[d.video_type] || 3
const shapeName = (id) => (find(C().aspects, id)?.name || id).replace(`${id} `, '')

// ---------- 影片里的几样 ----------
const lookOf = (a) => a?.looks.find((l) => l.asset)?.asset, people = (d) => d.actors.filter((a) => lookOf(a) && !a.aside).map((a) => ({ id: a.id, name: a.name, asset: lookOf(a) })).slice(0, most(d))
/** 放过图、这种视频放不下先收着的那几位，换一种视频还会露出来（换的时候服务端重新排，plan::easy_seats） */
const spare = (d) => { const l = people(d).map((x) => x.id); return d.actors.filter((a) => lookOf(a) && !l.includes(a.id)) }
/** 挑的正好是收着的那一张：把那位请回来，不另建一个人 */
const face1 = (v) => { const a = spare(D()).find((x) => lookOf(x) === v); return a ? { id: a.id, name: a.name, asset: v } : { asset: v } }
const place = (d) => d.scenes[0]?.place.asset || ''
/** 人物图换成这几张：一张一个人。图库里挑的叫图库里的名字（“老板娘”），自己传的叫“人物 1”“人物 2”：故事里写了名字，才知道是哪张图。
 *  原来就在的留着名字，去掉一个，别人不改号；新来的补最小的空号。换了图的，故事里已经写过他的名字就不改。收着的跟在后面，不自己顶上来；park 是这次换下来、也收着的 */
const cast = (l, park = []) => {
  const d = D(), rest = [...park, ...spare(d)].filter((a) => !l.some((x) => x.id === a.id)).map((a) => ({ ...a, aside: true })), had = (x) => find(d.actors, x.id), pic0 = (x) => lookOf(had(x)), told = `${d.ask || ''}\n${d.talk?.text || ''}`, num = (a) => +(a.name.match(/^人物 (\d+)$/)?.[1] || 0)
  const stay = (x) => { const o = had(x); return o && (pic0(x) === x.asset || told.includes(o.name) || !libName(x.asset) && num(o)) ? o.name : '' }, used = new Set([...l.map(stay), ...rest.map((a) => a.name)].filter(Boolean)), take1 = (n) => (used.add(n), n), fresh = () => { let n = 1; while (used.has(`人物 ${n}`)) n++; return take1(`人物 ${n}`) }
  const name = (x) => stay(x) || take1([had(x) ? '' : x.name, libName(x.asset)].find((n) => n && !used.has(n)) || fresh()) /* 放回来的叫原来的名字，那个号已经给了别人就另起 */
  const all = l.map((x, i) => { const old = had(x); return old ? { ...old, aside: false, name: name(x), looks: old.looks.map((k) => (k.asset === pic0(x) ? { ...k, asset: x.asset } : k)) } : { id: nid([...l, ...rest], i), name: name(x), looks: [{ id: 'K1', name: '人物图', asset: x.asset }], consent: true } })
  return { actors: [...(all.every(num) ? all.sort((a, b) => num(a) - num(b)) : all), ...rest] }
}
const nid = (l, i) => { const used = l.filter((_, k) => k !== i).map((x) => x.id); for (let n = i + 1; ; n++) { const id = `C${String(n).padStart(2, '0')}`; if (!used.includes(id)) return id } }
const setPlace = (v) => ({ scenes: D().scenes.map((s, i) => (i ? s : { ...s, place: { ...s.place, asset: v } })) })
const spoken = (d) => (d.talk?.on ? String(d.talk.text || '').split('\n').filter((x) => x.trim()) : [])
/** 还差哪几样才能拍：[栏, 按钮上写的] */
const lacks = (d) => [!styleOf(d) && ['style', '选风格'], !(d.ask || '').trim() && ['ask', '写故事'], d.talk?.on && !spoken(d).length && ['talk', '写台词']].filter(Boolean)

/** 自己的图发给视频模型之前，头一次先问清楚能不能用 */
const may = async () => G.ui.mayUse || (G.ui.mayUse = await modal('用这张图', h('div', {}, h('p', {}, '生成的时候，这张图会发给视频模型，照着它拍。'), h('p', { class: 'dim' }, '图里是真人的话，请确认是你本人，或者已经得到对方许可。')), [['取消', null], ['确认，可以用', () => true, 'p']]))
/** 图库里现成的人和地方 */
const FACES = () => [...E().faces, { img: 'actor-ahe', name: '短发姑娘' }, { img: 'actor-linchuan', name: '蓝雨衣青年' }].map((o) => ({ img: o.img, name: o.name })), /* 这种视频常用的排在前面 */ PLACES = () => { const k = D().video_type, no = (o) => +!o.kinds?.includes(k); return [...E().places].sort((a, b) => no(a) - no(b)) }, libName = (a) => FACES().find((o) => `lib:${o.img}` === a)?.name || ''

// ---------- 模型和开拍 ----------
/** 现在能用的模型里用哪一个：他选过的、推荐的、头一个能用的；连同清晰度 */
const modelOf = (ex, d) => { const l = (ex?.models || []).filter((m) => m.id !== 'preview'), cur = l.find((m) => m.id === d.model && m.usable) || l.find((m) => m.usable && m.recommended) || l.find((m) => m.usable); return [l, cur, cur && (cur.tiers.includes(d.resolution) ? d.resolution : cur.tier || cur.tiers[0])] }
const cost = (m) => m?.cost?.all || 0
/** 用不了的模型，小格子里写得下的那几个字；整句话停在上面看 */
const brief = (t = '') => (/^不支持/.test(t) ? '没有这个比例' : t.split(/[，。]/)[0])
/** 现在的样子，接着的模型都拍不了：说说能改哪几样 */
const stuck = (l) => {
  const why = (l || []).map((m) => m.limit || ''), all = (r) => why.length > 0 && why.every((x) => r.test(x))
  if (all(/^现在用不了/)) return ODD; if (all(/^(带不了图|最多带|现在用不了)/)) return '现在接着的模型都收不了这些图。去掉几张，就能拍。'; if (all(/^(要照着图|现在用不了)/)) return '现在接着的模型都要照着图才能拍。先放一张人物图或环境图。'
  return '这个时长和比例，现在接着的模型都拍不了。把时长改短一点，或者换个比例。'
}
/** 两份影片在拍的时候用得上的那几样是不是一样。没写的、空着的算一样 */
const KEEP = ['video_type', 'style_id', 'medium', 'ask', 'words', 'talk', 'goods', 'aspect', 'duration_ms', 'actors', 'scenes'], plain = (v) => (Array.isArray(v) ? v.map(plain) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, plain(v[k])]).filter(([, x]) => x != null && x !== '' && x !== false && (typeof x !== 'object' || Object.keys(x).length))) : v), alike = (a, b) => KEEP.every((k) => JSON.stringify(plain({ v: a[k] })) === JSON.stringify(plain({ v: b[k] })))
/** 哪部片有几张图正在传。没传完就开拍，片子里会没有这张图 */
const sending = {}; let redraw = null
const purse = () => get('/me').then((m) => { if (m.user) G.me = m.user }).catch(() => {})
/** 报价、请他确认、下单，然后去“成片”等。价格或内容在确认前变了，重新报一次价再问；积分不够的，确认那一格换成去充值 */
async function shoot(ex) {
  if (sending[G.p.id]) return toast('图片还在传，传好就能生成。')
  const p = G.p, miss = lacks(D()); if (!kindOf(D())) return go('kind'); if (miss.length) { G.ui.mark = miss[0][0]; return location.hash.endsWith('/make') ? spotlight() : go('make') }
  await flush(); ex ||= await get(`/projects/${p.id}/models`); if (G.p?.id !== p.id) return
  const [l, cur, tier] = modelOf(ex, D()); if (!cur) return toast(!ex.relay ? (G.me.admin ? '还没有接入模型服务。先到“设置”里接上，才能生成视频。' : ODD) : l.length ? stuck(l) : G.me.admin ? '现在没有能拍片的模型。先到“设置 → 用哪些模型”里打开。' : ODD, true)
  const price = async () => { try { const q = await post('/quotes', { project_id: p.id, model: cur.id, tier }); if (G.p?.id !== p.id || q.seq <= p.seq) return q; const was = { ...p.doc }; take(await get(`/projects/${p.id}`)); if (alike(was, p.doc)) return q /* 只是另一个窗口翻了一页 */; render(); toast('这部片子刚在别处改过。先看一眼，再点生成。', true); return null /* 照着报价的那一份和眼前的不是一份 */ } catch (e) { if (e.code === 'model_gone') render(); e.message += instead(e); throw e } }
  const note = swapped(ex, D().model, cur); let q = await price(), r = null
  while (q && G.p?.id === p.id) {
    const { id } = q, rid = uuid(), short = q.points - q.balance, refs = q.segments.flatMap((s) => s.refs || [])
    r = await modal('这张票，确认就开拍', (close) => h('div', {}, q.unsure && h('div', { class: 'banner w' }, `上一次：${q.unsure}`), note && h('div', { class: 'banner w' }, note), q.moved && h('div', { class: 'banner w' }, q.moved), tix(p.doc.title ? `《${p.doc.title}》` : '这一条', q.points, '', rest(q.balance, q.points, '拍', () => close('paid')), [`${sec(q.ms)}″`, q.aspect, tierName(q.tier)], /* 票面印他自己放的图；都没放，才印风格的样图 */ people(p.doc)[0]?.asset || place(p.doc) || ((x) => (x ? pic(x) : ''))(styleOf(p.doc)?.img), !!people(p.doc)[0]), h('div', { class: 'kvs' }, kvi('lens', 'blue', '模型', q.model), refs.length > 0 && kvi('image', 'rose', '放的图', h('span', { class: 'pile' }, h('span', { class: 'pn' }, refs.map((x) => x[1]).join('、')), refs.map(([a, w]) => h('span', { title: w }, small2(a))))), q.usual_ms > 0 && kvi('hourglass', 'teal', '平常要等', mins(q.usual_ms))), h('p', { class: 'dim small' }, '没有拍成会退回积分。')), [['取消', null], short > 0 ? ['去充值', async () => ((await G.topup(short)) ? 'paid' : false), 'p'] : [`确认生成（${q.points} 积分）`, () => post('/jobs', { quote_id: id, request_id: rid, confirmed: true }).catch((e) => (e.code === 'same' ? e : outdated(e))), 'p']])
    if (r === 'paid') { r = null; await purse(); q = await price(); continue }
    if (!r?.outdated) break; render() /* 模型能拍什么可能刚变过，页面上也跟着变 */; q = await requote(price)
  }
  if (!r || r.outdated || G.p?.id !== p.id) return
  G.ui.job = r.id || ''; began(p); purse(); toast(r.code === 'same' ? r.message : '已经开始生成，做好会自动显示在这里。'); if (location.hash.endsWith('/film')) render(); else go('film')
}

// ---------- 能选的东西，都是同一个样子 ----------
const OK = () => h('i', { class: 'nv-ok', 'aria-hidden': 'true' }, icon('check', 16))
/** 单选的一组：方向键在里面走，点了换。pick(编号)；list 是 [编号, 按钮]，draw(编号) 把选中的标出来 */
function radios(label, cls, list, pick) {
  const box = h('div', { class: cls, role: 'radiogroup', 'aria-label': label })
  const all = () => [...box.querySelectorAll('[role=radio]:not(:disabled)')], mark = (id) => { let any = false; for (const b of box.querySelectorAll('[role=radio]')) { const on = b.dataset.v === String(id); any ||= on; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1 } box.classList.toggle('some', any); if (!any) { const b = all()[0]; if (b) b.tabIndex = 0 } }
  box.addEventListener('click', (e) => { const b = e.target.closest('[role=radio]'); if (b && box.contains(b) && !b.disabled) pick(b.dataset.v) })
  box.addEventListener('keydown', (e) => { const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key], l = all(), i = l.indexOf(e.target); if (!d || i < 0) return; e.preventDefault(); const b = l[(i + d + l.length) % l.length]; b.focus(); pick(b.dataset.v) })
  box.append(...list); return { box, mark }
}
const radio = (v, cls, ...x) => h('button', { type: 'button', role: 'radio', class: cls, 'data-v': String(v), 'aria-checked': 'false' }, x)
/** 一张大卡：上面是画面，底下一条是名字；选中了那一条整条变色、打勾 */
const poster = (v, n, name, sub, cls = '') => radio(v, `nv-card ${cls}`.trim(), h('span', { class: 'im' }, art(n)), h('span', { class: 'cap' }, h('b', {}, name), sub && h('small', {}, sub), OK()))
/** 一栏：左边是名目和选没选，右边是能选的。say(d) 回 [写什么, 选好了没有, 是不是非选不可] */
function row(id, name, say, ...x) {
  const st = h('span', { class: 'nv-st' }), e = h('section', { class: 'nv-r', 'data-id': id }, h('header', {}, h('h2', {}, name), st), h('div', { class: 'nv-b' }, x))
  e.tell = (d) => { const [t, on, need] = say(d); e.dataset.s = on ? 'on' : need ? 'need' : 'free'; st.replaceChildren(...[on && icon('check', 14), h('span', {}, t)].filter(Boolean)) }; return e
}
/** 停在他要改的那一栏上，亮一下 */
function spotlight() {
  const e = document.querySelector(`.nv [data-id="${G.ui.mark}"]`); G.ui.mark = ''; if (!e) return
  e.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }); e.classList.remove('nv-lit'); void e.offsetWidth; e.classList.add('nv-lit'); setTimeout(() => e.classList.remove('nv-lit'), 1800); e.querySelector('textarea,[role=radio][tabindex="0"],button')?.focus({ preventScroll: true })
}

// ---------- 第一步：做什么视频 ----------
/** 换了一种：比例跟着换成这种常用的，自己改过的不动 */
const setKind = (k) => {
  const d = D(), was = kindOf(d), now = find(E().kinds, k); if (!now || was === now) return null
  return { video_type: k, custom_type: '', ...(d.aspect === (was?.aspect || '16:9') ? { aspect: now.aspect } : {}) }
}
S.kind = () => {
  const next = btn('下一步', () => go('make'), 'p nv-go'), st = h('p', { class: 'nv-st big' })
  const r = radios('做什么视频', 'nv-kinds', E().kinds.map((k) => poster(k.id, k.img, k.name, k.sub)), (v) => { const p = setKind(v); if (p) save(p, 200); draw() })
  const draw = () => { const k = kindOf(D()); r.mark(k?.id); st.dataset.s = k ? 'on' : 'need'; st.replaceChildren(...(k ? [icon('check', 18), h('span', {}, k.name)] : [h('span', {}, '五种里选一种')])); next.disabled = !k }
  draw(); return { key: 'kind', title: '做什么视频？', cls: 'one', main: [h('div', { class: 'nv-ask' }, h('h1', {}, '做什么视频？'), st), r.box, h('div', { class: 'nv-foot' }, next)], sync: draw }
}

// ---------- 第二步：一页做完 ----------
/** 写多少就多高，到上限再在框里滚。新一点的浏览器自己会（样式里的 field-sizing），别的在这里量 */
const fits = window.CSS?.supports?.('field-sizing', 'content'), grow = (t) => { if (fits || !t.isConnected) return; t.style.height = 'auto'; t.style.height = `${t.scrollHeight}px` }
/** 贴进来的太长，框里装不下的那一截会悄悄没了：说一声 */
const full = (e, what) => { const t = e.target, n = (e.clipboardData?.getData('text') || '').length; if (t.value.length - (t.selectionEnd - t.selectionStart) + n > t.maxLength) toast(`${what}最多 ${t.maxLength} 字，后面的没有放进来。`, true) }
// 手机上弹出键盘（窗口一下矮了一大截）又正在打字：底下那条先让开，别盖住正在写的这一行（样式里的 typing）
let tall = innerHeight, wide = innerWidth
const typing = () => { if (innerWidth !== wide) { wide = innerWidth; tall = innerHeight } tall = Math.max(tall, innerHeight); document.documentElement.classList.toggle('typing', innerHeight < tall * 0.8 && matchMedia('(pointer:coarse)').matches && !!document.activeElement?.matches('.nv textarea')) }
addEventListener('resize', typing); for (const k of ['focusin', 'focusout']) addEventListener(k, () => setTimeout(typing))
/** 自己打的每个字都当场记下了，框里的字和存着的 v 不一样，就是别处改的（助手、另一个窗口）：换上新的，光标还在原来那几个字旁边。正在选拼音的先不动，返回 false */
const follow = (t, v) => {
  const a = t.value, b = (v || '').replace(/\r\n?/g, '\n'); if (a === b) return true; if (document.activeElement === t && composing()) return false
  const on = document.activeElement === t, at = [t.selectionStart, t.selectionEnd], y = t.scrollTop, n = Math.min(a.length, b.length); let i = 0, j = 0; while (i < n && a[i] === b[i]) i++; while (j < n - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++
  const near = (x) => { if (x <= i) return x; if (x >= a.length - j) return x + b.length - a.length; for (let k = Math.min(16, x); k > 1; k--) { const p = b.indexOf(a.slice(x - k, x)); if (p >= 0) return p + k } return b.length - j }
  t.value = b; if (on) { t.setSelectionRange(...at.map(near)); t.scrollTop = y } return true
}
const files = (e) => [...(e.dataTransfer?.types || [])].includes('Files')
// 图拖偏了，浏览器会离开这一页去显示那张图：拦下来，告诉他放哪里
for (const k of ['dragover', 'drop']) addEventListener(k, (e) => { if (e.defaultPrevented || !files(e) || !document.querySelector('.nv [data-id=faces]')) return; e.preventDefault(); if (k === 'drop') toast('把图拖到“人物图片”或“环境图片”那一栏里。') })
/** 摆在外面的四个：常用的几家各一个，挑新的、名字干净的那一款（不拿“fast”“特价”打头）。先后是定死的，不跟着他选的变，也不跟着能不能用变，不然点一下就换位置。正在用的不在里面，就顶掉最后一个 */
const HOME = ['HappyWan', '可灵 Kling', 'Seedance', '万相 Wan', 'PixVerse', 'MiniMax'], ver = (m) => parseFloat(`${m.name}`.match(/\d+(\.\d+)?/)?.[0] || 0), side = (m) => +/特价|低价|按次|fast|flash|mini|lite|prime|vip/i.test(m.name)
const front = (l, cur) => { const by = new Map(); for (const m of [...l].sort((a, b) => ver(b) - ver(a) || side(a) - side(b) || a.name.length - b.name.length)) { const f = famOf(m).name; if (!by.has(f)) by.set(f, m) } const out = [...HOME.filter((f) => by.has(f)), ...[...by.keys()].filter((f) => !HOME.includes(f))].slice(0, 4).map((f) => by.get(f)); if (cur && !out.includes(cur)) out[Math.min(out.length, 3)] = cur; return out }
S.make = () => {
  const pid = G.p.id; let ex = null, dv = null, asked = 0, timer = 0, tab = G.ui.nvTab
  const set = (p, wait = 300) => { save(p, wait); draw() }, look = (ms = 350) => { clearTimeout(timer); timer = setTimeout(ask, ms) }

  // 风格：三组排在一行，九选一。以前的片子选过别的，多摆一张在最前面
  const old = styleOf(D())?.old, sty = radios('风格', 'nv-styles', [old && h('div', { class: 'g' }, h('h3', {}, '以前选的'), h('div', {}, radio(D().style_id, 'nv-card', h('span', { class: 'im' }, img(`lib:${old.img}`, '', '', 640)), h('span', { class: 'cap' }, h('b', {}, old.name), OK())))), ...E().styles.map((g) => h('div', { class: 'g', style: `--n:${g.list.length}` }, h('h3', {}, g.name), h('div', {}, g.list.map((x) => poster(x.id, x.img, x.name)))))].filter(Boolean), (v) => { const s = find(STYLES(), v); if (s && v !== D().style_id) set({ style_id: s.id, medium: s.medium }); else draw() })

  // 图：人物最多三张，环境一张。上传和图库各一个按钮，拖进来也行
  const slot = (o) => Object.assign(h('div', { class: 'nv-pic on' }, h('button', { type: 'button', class: 'im', title: '点一下换一张', 'aria-label': `${o.name}，点一下换一张`, onclick: act(o.swap) }, img(o.asset, '', '', 640)), h('span', { class: 'cap' }, h('b', {}, o.name), OK()), h('button', { type: 'button', class: 'x', 'aria-label': `去掉${o.name}`, title: '去掉', onclick: single(o.drop) /* 双击只去掉一张：后面那张正好挪过来 */ }, icon('x', 14))), { put: o.put })
  const own = async (file) => { const p = G.p; if (!file || !(await may()) || G.p?.id !== p.id) return ''; sending[p.id] = (sending[p.id] || 0) + 1; redraw?.(); try { const v = await upload('image', file); return v && G.p?.id === p.id ? v.id : '' } finally { sending[p.id]--; redraw?.() } }
  const shelfOf = (title, lib, tall, used) => async () => { const p = G.p, v = await pickImage(title, { lib, tall, used: used() }); return v && (v.startsWith('lib:') || (await may())) && G.p?.id === p.id ? v : '' }
  const adder = (put, lib, three, say = '上传') => {
    const up = h('button', { type: 'button', class: 'nv-add', title: matchMedia('(hover:hover)').matches ? '点一下选图，或者直接拖进来' : null, onclick: act(async () => put(await own(await pickFile(ACCEPT.image)))) }, icon('upload', 20), h('span', {}, say)); up.put = put
    return [up, h('button', { type: 'button', class: 'nv-add lib', onclick: act(async () => put(await lib())) }, h('span', { class: 'three', 'aria-hidden': 'true' }, three.slice(0, 3).map((o) => img('lib:' + o.img, '', '', 320))), h('span', {}, '图库'))]
  }
  const tuck = h('p', { class: 'nv-tuck', hidden: true }), faces = h('div', { class: 'nv-pics' }), spot = h('div', { class: 'nv-pics' }), pickFace = shelfOf('选一张人物图', FACES(), true, () => people(D()).map((x) => x.asset)), pickPlace = shelfOf('选一张环境图', PLACES(), false, () => [place(D())])
  /** 图拖到这一栏哪里都行：落在哪一格就进哪一格，已经有图的换掉；落在空白处的进空着的那一格 */
  const droppable = (cell) => {
    const put = (x) => x.target.closest('.nv-pic,.nv-add:not(.lib)')?.put || cell.querySelector('.nv-add:not(.lib)')?.put || cell.querySelector('.nv-pic')?.put, light = (x) => { const f = x && put(x); for (const e of cell.querySelectorAll('.nv-pic,.nv-add')) e.classList.toggle('over', !!f && e.put === f) }
    cell.addEventListener('dragover', (x) => { if (files(x)) { x.preventDefault(); x.stopPropagation(); light(x) } }); cell.addEventListener('dragleave', (x) => { if (!cell.contains(x.relatedTarget)) light() }); cell.addEventListener('drop', (x) => { if (!files(x)) return; x.preventDefault(); x.stopPropagation(); const f = x.dataTransfer.files[0], to = put(x); light(); if (f) act(async () => { const v = await own(f); if (v) to(v) })(x) })
  }
  const setFaces = (l, park) => { set(cast(l, park)); look() }, setSpot = (v) => { set(setPlace(v)); look() }, setGoods = (v) => { set({ goods: v }); look() }
  /** 同一张人物图不放两次 */
  const twice = (v, but) => people(D()).some((x) => x.id !== but && x.asset === v) && (toast('这张已经放上了。'), true)
  const undo = (t, f) => toast(t, false, ['放回去', () => { if (G.p?.id === pid) f() }])
  let shown = ''
  const pics = (d) => {
    const l = people(d), at = place(d), n = spare(d).length, key = JSON.stringify([l, at, d.goods, n]); if (key === shown) return; shown = key
    const lone = !!d.goods && !sells(d); tuck.hidden = !n && !lone; tuck.textContent = [n && `${n} 张人物图先收着：${kindOf(d)?.name || '这种视频'}最多用 ${most(d)} 张。`, lone && '商品图先收着，换回带货短片还在。'].filter(Boolean).join('')
    const swap = async () => { const v = await own(await pickFile(ACCEPT.image)); if (v) setGoods(v) }, goods = !sells(d) ? [] : d.goods ? [slot({ name: '商品', asset: d.goods, put: setGoods, swap, drop: () => { const was = d.goods; setGoods(''); undo('商品图去掉了。', () => setGoods(was)) } })] : [h('button', { type: 'button', class: 'nv-add', title: '传一张商品的照片，拍出来的就是它', onclick: act(swap) }, icon('bag', 20), h('span', {}, '传商品图'))]; if (goods[0]?.matches('.nv-add')) goods[0].put = (v) => v && setGoods(v)
    faces.replaceChildren(...goods, ...l.map((x, i) => { const put = (v) => { if (twice(v, x.id)) return; const n = face1(v), l = (y) => people(D()).map((z) => (z.id === x.id ? y(z) : z)); n.id ? setFaces(l(() => n), [find(D().actors, x.id)]) : setFaces(l((z) => ({ ...z, asset: v }))) }; return slot({ ...x, put, swap: async () => { const v = await pickFace(); if (v) put(v) }, drop: () => { const was = D().actors, key = () => D().actors.map((a) => a.id + lookOf(a) + !!a.aside).join(); setFaces(people(D()).filter((y) => y.id !== x.id)); const now = key(); undo(`${x.name}去掉了。`, () => { if (key() === now) { set({ actors: was }); look() } else if (people(D()).length < most(D())) setFaces([...people(D()).slice(0, i), x, ...people(D()).slice(i)]); else toast('已经放满了，先去掉一张。') }) } }) }), ...(l.length < most(d) ? adder((v) => v && !twice(v) && setFaces([...people(D()), face1(v)].slice(0, most(D()))), pickFace, FACES(), sells(d) ? '传人物图' : undefined) : []))
    spot.replaceChildren(...(at ? [slot({ name: '环境', asset: at, put: setSpot, swap: async () => { const v = await pickPlace(); if (v) setSpot(v) }, drop: () => { setSpot(''); undo('环境图去掉了。', () => setSpot(at)) } })] : adder((v) => v && setSpot(v), pickPlace, PLACES())))
  }

  // 故事
  const box = h('textarea', { class: 'nv-text', rows: 2, 'aria-label': '故事', 'data-n': '故事', maxlength: 4000, value: D().ask || '', placeholder: `比如：${kindOf(D())?.hint || ''}`, oninput: () => { grow(box); set({ ask: box.value }, 600) }, onpaste: (e) => full(e, '故事') })
  // 放了人物图的，点一下把“人物 1”写到光标那里，故事才对得上图
  const who = h('div', { class: 'nv-who', hidden: true }), names = (d) => { const l = people(d), key = l.map((x) => x.id + x.name + x.asset).join(); who.hidden = !l.length; if (who.dataset.k === key) return; who.dataset.k = key; who.replaceChildren(...l.map((x) => h('button', { type: 'button', title: `把“${x.name}”写进故事`, onmousedown: (e) => e.preventDefault() /* 光标别跑。不拦 pointerdown：有的手机上连点击也没了 */, onclick: () => { const [a, b] = [box.selectionStart, box.selectionEnd]; box.focus({ preventScroll: true }); box.setRangeText(x.name, a, b, 'end'); grow(box); set({ ask: box.value }, 600) } }, img(x.asset, '', '', 320), x.name))) }
  // 提示词：一组一个签，点一个亮一个；整组一下全勾上、全去掉
  const tabs = h('div', { class: 'nv-tabs', role: 'tablist', 'aria-label': '哪一组提示词' }), tiles = h('div', { class: 'nv-words', role: 'group' }), all = h('button', { type: 'button', class: 'nv-all', onclick: () => { const g = now(), t = performance.now(); if (g.id === hit && t - hitAt < 350) return /* 双击：第二下会把刚全选上的又都去掉 */; hit = g.id; hitAt = t; const ids = g.list.map((x) => x.id), on = D().words || [], full = ids.every((i) => on.includes(i)); set({ words: full ? on.filter((i) => !ids.includes(i)) : [...on, ...ids.filter((i) => !on.includes(i))] }) } })
  const now = () => { const l = groups(D()); return find(l, tab) || l[0] }; let laid = '', hit = '', hitAt = 0
  const words = (d) => {
    const l = groups(d), g = now(), on = d.words || [], key = l.map((x) => x.id) + g.id
    if (key !== laid) { laid = key; tabs.hidden = l.length < 2; tabs.replaceChildren(...l.map((x) => h('button', { type: 'button', role: 'tab', 'data-g': x.id, 'aria-selected': String(x === g), onclick: () => { tab = G.ui.nvTab = x.id; draw() } }, h('span', {}, x.name), h('b', {})))); tiles.setAttribute('aria-label', g.name); tiles.replaceChildren(...g.list.map((x) => h('button', { type: 'button', role: 'checkbox', class: 'nv-word', 'data-w': x.id, title: x.text, onclick: () => { const c = D().words || []; set({ words: c.includes(x.id) ? c.filter((i) => i !== x.id) : [...c, x.id] }) } }, h('img', { src: `/img/term/${x.id}.webp?v=${PIC}`, alt: '', loading: 'lazy' }), h('span', {}, x.name), OK()))) }
    for (const b of tabs.children) { const n = find(l, b.dataset.g).list.filter((x) => on.includes(x.id)).length; b.querySelector('b').textContent = n || '' } for (const b of tiles.children) { const y = on.includes(b.dataset.w); b.classList.toggle('on', y); b.setAttribute('aria-checked', String(y)) }
    const n = g.list.filter((x) => on.includes(x.id)).length; all.replaceChildren(...(n === g.list.length ? [icon('x', 15), '全部去掉'] : ['一键全选']))
  }

  // 台词
  const kind0 = D().video_type, solo = kind0 === 'talk', talk = radios(solo ? '台词谁来写' : '有没有台词', 'nv-two', [radio('no', 'nv-opt', OK(), solo ? '照故事替我说' : '没有台词'), radio('yes', 'nv-opt', OK(), solo ? '我自己写' : '有台词')], (v) => { const on = v === 'yes'; if (!!D().talk?.on !== on) { set({ talk: { text: '', ...D().talk, on } }); look() } else draw(); if (on) lines.focus({ preventScroll: true }) })
  const lines = h('textarea', { class: 'nv-text', rows: 2, 'aria-label': '台词', 'data-n': '台词', maxlength: 2000, value: D().talk?.text || '', oninput: () => { grow(lines); set({ talk: { on: true, text: lines.value } }, 600); look(900) }, onpaste: (e) => full(e, '台词') }), long = h('p', { class: 'nv-warn', hidden: true })

  // 时长、比例
  const secs = radios('时长', 'nv-line', [...new Set([...SECS, D().duration_ms / 1000])].sort((a, b) => a - b).map((n) => radio(n * 1000, 'nv-opt', OK(), `${n} 秒`)), (v) => { if (+v !== D().duration_ms) { set({ duration_ms: +v }); look() } else draw() })
  const shapes = radios('比例', 'nv-line', C().aspects.map((a) => radio(a.id, 'nv-opt', OK(), h('i', { class: 'ar', 'aria-hidden': 'true', style: `aspect-ratio:${a.id.replace(':', '/')}` }), shapeName(a.id), h('small', {}, a.id))), (v) => { if (v !== D().aspect) { set({ aspect: v }); look() } else draw() })

  // 模型：外面摆几个常用的，其余在“全部模型”里
  const lens = radios('模型', 'nv-models', [], (v) => { if (v !== D().model) set({ model: v }); else draw() }), tell = h('p', { class: 'nv-warn', hidden: true }); let row0 = ''
  const models = (d) => {
    const [l, cur] = modelOf(ex, d); if (!ex) return lens.box.childElementCount || lens.box.replaceChildren(...Array.from({ length: 4 }, () => h('span', { class: 'nv-model wait', 'aria-hidden': 'true' })))
    const out = front(l, cur), more = l.length - out.length, key = JSON.stringify([out.map((m) => [m.id, m.usable, m.limit, m.max_ms, cost(m)]), l.length])
    if (key !== row0) { row0 = key; lens.box.replaceChildren(...out.map((m) => Object.assign(radio(m.id, 'nv-model', mlogo(m), h('span', { class: 't' }, h('b', {}, m.name), h('small', {}, m.usable ? [h('i', {}, `最长 ${m.max_ms / 1000} 秒　`), cost(m) > 0 && `${cost(m)} 积分`] : brief(m.limit))), OK()), { disabled: !m.usable, title: m.usable ? '' : m.limit })), ...(more > 0 ? [h('button', { type: 'button', class: 'nv-model more', onclick: act(async () => { const id = await cabinet('全部模型', l, { cur: modelOf(ex, D())[1]?.id, entry: true, shut: ex.shut }); if (id && G.p?.id === pid) set({ model: id }) }) }, h('span', { class: 't' }, h('b', {}, '全部模型'), h('small', {}, `还有 ${more} 个`)), icon('right', 16))] : [])) }
    lens.mark(cur?.id); const say = swapped(ex, d.model, cur) || (!ex.relay ? (G.me.admin ? '还没有接入模型服务。先到“设置”里接上，才能生成视频。' : ODD) : !cur ? (l.length ? stuck(l) : allShut(ex.shut)) : (people(d).length > 0 || place(d) || sells(d) && d.goods) && !ex.public ? (G.me.admin ? '还没有填本站公网地址，图发不出去。请在“设置”里填写，或者先把图去掉。' : '现在发不了图，请联系客服，或者先把图去掉。') : '')
    tell.hidden = !say; tell.replaceChildren(...[say].flat().filter(Boolean))
  }

  const R = [
    row('style', '风格', (d) => { const s = styleOf(d); return s ? [styleName(s), true] : ['还没选', false, true] }, sty.box),
    h('div', { class: 'nv-half' }, row('faces', sells(D()) ? '商品和人物' : '人物图片', (d) => { const n = people(d).length + (sells(d) && d.goods ? 1 : 0); return n ? [`放了 ${n} 张`, true] : ['可以不放'] }, faces, tuck), row('place', '环境图片', (d) => (place(d) ? ['放好了', true] : ['可以不放']), spot)),
    row('ask', '故事', (d) => { const n = [...(d.ask || '').trim()].length; return n ? [n > 3600 ? `${n} / 4000 字` : `已写 ${n} 字`, true] : ['还没写', false, true] }, h('div', { class: 'nv-in', onclick: (e) => { if (!e.target.closest('button,textarea')) box.focus() } }, box, h('div', { class: 'nv-tools' }, who, mic(box)))),
    row('words', '提示词', (d) => { const n = picked(d).length; return n ? [`选了 ${n} 个`, true] : ['可以不选'] }, h('div', { class: 'nv-bar' }, tabs, all), tiles),
    row('talk', '台词', (d) => { const n = spoken(d).length; return !d.talk?.on ? [solo ? '照故事替你说' : '没有台词', true] : n ? [`已写 ${[...d.talk.text.trim()].length} 字`, true] : ['还没写', false, true] }, h('div', { class: `nv-say${solo ? ' solo' : ''}` }, talk.box, lines), long),
    h('div', { class: 'nv-half' }, row('timer', '时长', (d) => [`${sec(d.duration_ms)} 秒`, true], secs.box), row('shape', '比例', (d) => [`${shapeName(d.aspect)} ${d.aspect}`, true], shapes.box)),
    row('lens', '模型', (d) => { const [, m] = modelOf(ex, d); return m ? [m.name, true] : ex ? ['没有能用的', false, true] : ['正在看'] }, lens.box, tell),
  ], cells = R.flatMap((e) => (e.tell ? [e] : [...e.children])); for (const e of cells) if (['faces', 'place'].includes(e.dataset.id)) droppable(e)

  // 右边：这部片子现在是什么样、还差什么、多少积分
  const face = h('div', { class: 'nv-face', 'aria-hidden': 'true' }), sum = h('p', { class: 'nv-sum' }), miss = h('div', { class: 'nv-miss' }), fee = h('p', { class: 'nv-fee' }), start = btn('生成视频', () => shoot(ex), 'p nv-go'); let faced = ''
  const side = (d) => {
    const k = kindOf(d), s = styleOf(d), l = people(d), at = place(d), [, cur] = modelOf(ex, d), n = spoken(d).length, less = lacks(d), good = sells(d) && d.goods, key = JSON.stringify([k?.id, s?.id, l, at, good])
    if (key !== faced) { faced = key; face.replaceChildren(...[k && art(k.img), h('span', { class: 'pile' }, [s && !s.old && art(s.img), good && img(good, '', '', 320), ...l.map((x) => img(x.asset, '', '', 320)), at && img(at, '', '', 320)].filter(Boolean))].filter(Boolean)) }
    const b = (t) => h('b', {}, t); sum.replaceChildren(b(`${sec(d.duration_ms)} 秒`), '的', ...(s ? [b(styleName(s)), /[!-~]$/.test(styleName(s)) ? ' ' : ''] : []), b(k?.name || '视频'), '，', b(shapeName(d.aspect)), ...(cur ? ['，用 ', b(cur.name), ' 拍'] : []), ...(good ? ['，', b('照你的商品图')] : []), ...(l.length ? ['，', b(`${l.length} 个人物`)] : []), ...(at ? ['，', b('1 张环境图')] : []), ...(n ? ['，', b('有台词')] : []), '。')
    miss.hidden = !less.length; miss.replaceChildren(h('span', {}, `还差 ${less.length} 样`), ...less.map(([id, t]) => h('button', { type: 'button', onclick: () => { G.ui.mark = id; spotlight() } }, t, icon('right', 15))))
    const c = cost(cur); fee.replaceChildren(h('b', {}, c ? `约 ${c.toLocaleString()} 积分` : ' '), h('span', {}, `余额 ${G.me.points.toLocaleString()}`)); start.disabled = sending[pid] > 0 || less.length > 0 || !!ex && !cur; start.replaceChildren(sending[pid] > 0 ? '图片还在传…' : '生成视频')
  }
  const draw = () => {
    const d = D(); sty.mark(d.style_id); pics(d); names(d); if ([follow(box, d.ask), follow(lines, d.talk?.text)].every(Boolean)) drew(); words(d)
    const on = !!d.talk?.on; talk.mark(on ? 'yes' : 'no'); lines.hidden = !on; const who2 = people(d).map((x) => x.name); box.placeholder = `比如：${who2.length > 1 ? `${pair(kind0, who2[0], who2[1])}。写上名字，才对得上图` : solo && on ? '坐在书桌前，像跟朋友聊天那样说' : kindOf(d)?.hint || ''}`; const [say0, line0] = LINE[kind0] || LINE.film; lines.placeholder = solo ? '要说的话写在这里，一行一句' : `一行一句，写明谁说的，比如：\n${who2[0] || say0}：${line0}`
    const w = on && dv?.issues.find((x) => x.id === 'talk-long'); long.hidden = !w; if (w) long.replaceChildren(h('span', {}, `${w.title}。`), ...w.options.map((o) => link(o.label, () => { set(o.patch); look(0) })), w.options.length ? '' : w.detail)
    secs.mark(d.duration_ms); shapes.mark(d.aspect); models(d); side(d); for (const e of cells) e.tell(d); grow(box); grow(lines)
  }
  /** 时长、比例、图、台词变了：能用哪些模型、要多少积分、台词念不念得完，都重新问一遍 */
  const ask = async () => { const n = ++asked; try { await flush(); if (G.p?.id !== pid) return; const [m, v] = await Promise.all([get(`/projects/${pid}/models`), derive()]); if (n !== asked || G.p?.id !== pid) return; ex = m; dv = v; const [, cur] = modelOf(m, D()); if (cur && !D().model) save({ model: cur.id }, 500, true) /* 选过的不覆盖：这会儿拍不了，先用别的顶着，改回去还是它 */; if (box.isConnected) draw() } catch (e) { if (e.status !== 401 && n === asked && box.isConnected) toast(e.message, true) } }
  // 拍过的、正在拍的：顶上有个按钮去成片；在这一页等着的，拍好了说一声
  const see = h('a', { class: 'btn nv-see', href: `#/p/${pid}/film`, hidden: true }); let going = false, beat = 0
  const peek = async () => {
    clearTimeout(beat); let l; try { l = (await get(`/projects/${pid}/jobs`)).filter((x) => x.kind === 'video' && !x.parent) } catch { l = null } if (G.p?.id !== pid) return; const now = l?.[0], on = now?.active > 0
    if (l) { see.hidden = !on && !l.some((x) => x.segments[0]?.status === 'done' && x.segments[0].asset) && !D().timeline.some((c) => c.asset); see.classList.toggle('on', on); see.replaceChildren(on ? '正在生成' : '看成片'); if (going && !on && see.isConnected) { const ok = now?.segments[0]?.status === 'done'; await purse(); toast(ok ? '拍好了。' : '这一次没有拍成，积分已经退回来了。', !ok, ['去看看', () => go('film')]); draw() } going = on }
    clearTimeout(beat); if (see.isConnected && (going || !l)) beat = setTimeout(peek, 4000)
  }
  redraw = () => { if (box.isConnected && G.p?.id === pid) draw() }; draw(); ask(); purse().then(redraw)
  return { key: 'make', title: kindOf(D())?.name || '新手版', cls: 'two', top: see, stale: () => D().video_type !== kind0, back: ['换一种视频', 'kind'], main: h('div', { class: 'nv-rows' }, R), side: [face, h('div', { class: 'nv-end' }, h('small', {}, '这部片子'), sum, miss, fee, start)], sync: () => { draw(); look(0) }, done: () => { draw(); peek(); if (G.ui.mark) spotlight() } }
}

// ---------- 成片 ----------
/** 程序照故事起的片名（服务端 story::named 也是这么起的）。和它不一样的，就是自己起的 */
const named = (ask = '') => { const l = ask.split(/[，。！？；\n,.!?]/).map((x) => x.trim()).filter(Boolean), t = l.slice(0, 4).find((x) => [...x].length >= 4) ?? l.slice(0, 2).join('，'), c = [...t]; return !c.length ? '未命名影片' : c.length > 14 ? `${c.slice(0, 13).join('')}…` : t }
const STATE = { queued: '排队中', submitting: '正在提交', running: '正在生成', unknown: '正在核对原单', done: '拍好了', failed: '没有拍成', cancelled: '已取消' }
/** 等了多久：1 分 20 秒 */
const spell = (ms) => { const s = Math.max(1, Math.round(ms / 1000)), m = Math.floor(s / 60); return m ? [h('b', {}, String(m)), '分', h('b', {}, String(s % 60)), '秒'] : [h('b', {}, String(s)), '秒'] }
/** 画幅最接近哪一种 */
const shapeOf = (r) => { const far = (x) => { const [w, t] = x.split(':'); return Math.abs(Math.log((r * t) / w)) * (x === '1:1' ? 1.05 : 1) }; return C().aspects.map((x) => x.id).sort((a, b) => far(a) - far(b))[0] }
/** 没拍好之前，拿什么当画面：他放的环境图、人物图，选的风格，哪种视频 */
const ownPic = (d) => { const x = sells(d) && d.goods || place(d), who = people(d)[0]?.asset, s = styleOf(d); return x || who ? img(x || who, '', x ? '' : 'nv-person' /* 是人的靠上放，别把头切掉 */, 1280) : s && !s.old ? art(s.img) : kindOf(d) ? art(kindOf(d).img) : img('lib:cover', '', '', 1280) }
/** 左边是片子，底下一排是每一次拍的；右边等的时候看进度，拍好了看这一条用了什么。新手版一次拍一整段，所以每次只有一段 */
S.film = (jobs) => {
  const d = D(), all = (jobs || []).filter((x) => x.kind === 'video' && !x.parent), f = { ...d.film, came: d.film?.came || d.timeline.find((c) => c.asset && !c.job_id)?.asset /* 以前另存的没有记下来：没有生成编号的那一格就是 */ }, done = (x) => x.segments[0].status === 'done' && !!x.segments[0].asset, lost = (x) => x.segments[0].status === 'done' && !x.segments[0].asset
  // 另存来的：从原片带过来的那一段也算一次，排在最后；它是在原片里拍的，这里没有模型和积分
  if (f.came) { const c = d.timeline.find((x) => x.asset === f.came); all.push({ id: 'came', came: true, active: 0, turned: !!c?.fill, same: !!c && !c.fill, segments: [{ status: 'done', asset: f.came, start_ms: 0, end_ms: c ? c.out_ms - c.in_ms : 0 }] }) }
  // 哪一次当成片（服务端在排粗剪时记下）：挑过的就用挑的，挑完又拍好了新的用新的；没挑过用最新的。它排进粗剪，升到进阶版以后还在，接着配音、剪辑
  const last = all.findIndex((x) => x.id === (f.last || 'came')), pick = find(all, f.job || (f.came ? 'came' : '')), film = all.slice(0, Math.max(0, last)).find(done) || (pick && done(pick) ? pick : all[0] && done(all[0]) ? all[0] : d.timeline.some((c) => c.asset) ? null : all.find(done))
  // 打开就是成片那一次，下载的也是它；正在拍的、他点开看的，先看那一次
  const j = find(all, G.ui.job) || (all[0]?.active ? all[0] : film) || all[0], back = ['改一改', kindOf(d) ? 'make' : 'kind'], end = (...x) => h('div', { class: 'nv-end' }, x)
  if (!j) return { key: 'film', title: '还没有生成', cls: 'two', back, main: monitor(h('div', { class: 'media flop' }, ownPic(d), h('div', { class: 'no' }, icon('film', 26), h('p', {}, '还没有生成'), h('small', {}, '选好、写好，点“生成视频”，拍好的片子会出现在这里。')))), side: end(btn('去写故事', () => go(back[1]), 'p nv-go')) }
  const s = j.segments[0], busy = j.active > 0, ok = done(j), gone = lost(j), spent = Date.now() - j.created, day = (t) => new Date(t).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  const nth = (x) => (x.came ? '原片那次' : `第 ${all.length - all.indexOf(x) - (f.came ? 1 : 0)} 次`), cutTo = (p, x) => post(`/projects/${p.id}/cut`, x.came ? { came: true } : { job_id: x.id })
  if (film && G.ui.cutFor !== film.id && !d.timeline.some((c) => c.asset === film.segments[0].asset)) { G.ui.cutFor = film.id; const p = G.p; flush().then(() => cutTo(p, film)).then((v) => { if (G.p?.id === p.id) take(v) }).catch(() => {}) }
  const used = film ? film === j : d.timeline.some((c) => c.asset === s.asset)
  // 拍过不止一次：一次一格，点哪格看哪次
  const takes = all.length > 1 && shelf(h('div', { class: 'grid takes', role: 'radiogroup', 'aria-label': '看哪一次拍的' }, all.map((x) => h('button', { class: `pick poster${x === j ? ' on' : ''}${done(x) ? '' : x.active ? ' busy' : ' bad'}`, type: 'button', role: 'radio', 'aria-checked': String(x === j), title: x.came ? '从原片带过来的' : `${day(x.created)}　${x.model}`, onclick: () => { G.ui.job = x.id; render() } }, done(x) ? img(x.segments[0].asset, '', '', 320) : h('div', { class: 'ph' }, x.active ? h('i', { class: 'pulse' }) : icon(lost(x) ? 'trash' : 'alert', 18)), x === film && h('span', { class: 'tag' }, '成片'), h('div', { class: 'cap' }, nth(x)), h('small', {}, x.came ? '带过来的' : done(x) ? day(x.created) : lost(x) ? '已删掉' : STATE[x.segments[0].status])))), 'takes')
  const cancel = async () => { if (!(await confirm('取消这次生成？', '还没开始的会直接取消并退回积分。已经交给模型服务的不能取消，会继续做完并照常扣费。', '申请取消', '先不取消'))) return; const r = await post(`/jobs/${j.id}/cancel`); toast(r.kept ? '已经交给模型服务了，不能取消，会继续做完。' : '已申请取消。'); render() }
  const use = async () => { const p = G.p; await flush(); const v = await cutTo(p, j); if (G.p?.id !== p.id) return; take(v); toast('好，成片换成这一次拍的。'); render() }
  const why = gone ? '这一次拍的视频已经删掉了。' : s.error || (s.status === 'cancelled' ? '这一次取消了。' : '没有拿到视频。')
  // 没拍成是因为哪一样，下一步就带他去改那一样，改别的没有用。已经改过那一样、换过模型的，直接再拍。每条：原因里的话、按钮、停在哪一栏、是不是改过了
  const long = s.end_ms - s.start_ms, pics = [sells(d) && d.goods, ...people(d).map((x) => x.asset), place(d)].filter(Boolean), stuckAt = !busy && !ok && !gone && !s.unsure && d.model === j.model_id
  const newPic = pics.join() !== (s.refs || []).map((x) => x[0]).join(), newAsk = (s.prompt || '') !== (d.ask || '').trim(), to = (k) => () => { G.ui.mark = k; go('make') }, maybe = /可能是图/.test(why), both = stuckAt && maybe && !newPic && !newAsk // 带了图又没过审的，说不准是图还是故事：两样都给去处，改过一样就直接再拍
  const fix = stuckAt && !maybe && [[/把图去掉|图片不符合/, '去改图', 'faces', newPic], [/换一个模型/, '去换模型', 'lens'], [/换一个时长/, '去换时长', 'timer', d.duration_ms !== long], [/改短一些|调整提示词|没有?通过.*审核/, '去改故事', 'ask', newAsk]].filter(([r]) => r.test(why)).slice(0, 1).find((x) => !x[3])
  // 这一档清晰度它拍不了，还有别的档：换成能拍的那一档，直接去看价钱
  const only = stuckAt && why.match(/只能拍 ([^、。]+)/)?.[1]
  // 照这一次拍的时候的画幅放：后来换过比例的，以前拍的不能跟着被裁掉。带过来的那一段不知道画幅，等视频读出来再定
  // 看着哪一次，“再生成一次”“改一改”说的就是哪一次：后来改过故事、换过选择的，先换回那一次的样子，现在写的存一版
  const was = s.pick, same = !was || alike(was, d), own = d.title !== named(d.ask), name = () => (same || own ? D().title : was.title) /* 自己起过的名字到哪都是它；程序照故事起的，跟着这一次的故事走。片名可能刚在这一页改过，用的时候再取 */
  /** 把影片换回拍这一次的时候的样子，现在写的先存一版。人已经去了别的影片返回 false */
  const turn = async (note) => { const p = G.p; await flush(); await post(`/projects/${p.id}/versions`, { note }); if (G.p?.id !== p.id) return false; save({ ...was, title: name(), custom_type: '', words: was.words || [], talk: was.talk || { on: false, text: '' }, goods: was.goods || '' }, 0); await flush(); return G.p?.id === p.id }
  // 后来又改过的：先问用哪一份。看着最新一次的，多半是要用刚写的；专门点开以前那次的，多半是要那一次的。now：不用问，就用现在写的
  const back1 = (f, now) => async () => { if (same || now) return f(); const p = G.p, how = await modal('故事改过了，用哪一份？', h('p', {}, '拍这一次以后，故事或选择又改过。换回这一次的，现在写的会先存一版，想找回来就在“版本”里。'), [['取消', null], ...(j === all[0] ? [['换回这一次的', 'old'], ['用现在写的', 'now', 'p']] : [['用现在写的', 'now'], ['换回这一次的', 'old', 'p']])]); if (how && G.p?.id === p.id && (how === 'now' || (await turn('换回以前拍的那一次之前')))) return f() }
  // 接着用进阶版做：带的是眼前这一次。它不是成片的先当成片，故事、比例、时长、台词也换成拍它的时候的，不然片子和计划对不上
  const carry = async () => { const p = G.p; if (!same && !(await turn('升上去之前写到一半的'))) return false; if (!used) { await flush(); const v = await cutTo(p, j); if (G.p?.id !== p.id) return false; take(v) } return true }
  if (!busy) seen1(G.p.id) // 已经在这里看到结果了，别处不用再提醒
  const main = ok ? monitor(() => h('video', { src: `${src(s.asset)}#t=0.1`, poster: thumb(s.asset, 1280), controls: true, playsinline: true, preload: 'metadata', 'aria-label': d.title, onloadedmetadata: j.came && ((e) => { const v = e.target, ar = v.videoWidth && shapeOf(v.videoWidth / v.videoHeight); if (!ar) return; v.closest('.mon')?.style.setProperty('--ar', (v.videoWidth / v.videoHeight).toFixed(4)); if (G.ui.cameAr !== `${s.asset} ${ar}`) { G.ui.cameAr = `${s.asset} ${ar}`; if (ar !== d.aspect) render() } }) }), { key: `film:${s.asset}`, ar: j.spec?.aspect || d.aspect, under: takes })
    : busy ? monitor(() => h('div', { class: 'media wait' }, ownPic(d), h('i', { class: 'sweep', 'aria-hidden': 'true' })), { key: `film:wait:${j.id}`, tag: '片子做好会换成视频', under: takes })
      : monitor(h('div', { class: 'media flop' }, ownPic(d), h('div', { class: 'no' }, icon(gone ? 'trash' : 'alert', 26), h('p', {}, why), gone && h('small', {}, '是在素材里删的，找不回来，积分也不退。'))), { under: takes })
  const own2 = j.came && G.ui.cameAr?.startsWith(`${s.asset} `) ? G.ui.cameAr.split(' ')[1] : '', turned = j.turned || (!!own2 && own2 !== d.aspect), late = j.usual_ms > 0 && spent > j.usual_ms * 1.15
  const facts = h('div', { class: 'kvs' }, long > 0 && kvi('timer', 'orange', '时长', `${sec(long)} 秒`), (!j.came || own2 || j.same) && kvi('crop', 'teal', '比例', [own2 || j.spec?.aspect || d.aspect, tierName(j.spec?.tier)].filter(Boolean).join('，')), j.came ? kvi('copy', 'violet', '来自', '原片，不另收积分') : kvi('lens', 'blue', '模型', j.model), !j.came && (ok || gone || busy) && kvi('coins', 'amber', busy ? '积分' : '用了', busy ? `${j.points} 积分，没拍成会退` : `${j.points} 积分`), !ok && kvi('camera', 'violet', '开拍', day(j.created)))
  const head = busy ? h('h1', { class: 'nv-big nv-clock' }, spell(spent)) : h('h1', { class: 'nv-big' }, ok && !same && !own ? name() : ok ? h('input', { class: 'nv-name', value: d.title, 'aria-label': '片名', title: '点一下改片名', maxlength: 60, onchange: (e) => { const t = e.target.value.trim() || '未命名影片'; e.target.value = t; save({ title: t }) } }) : gone ? (all.some(done) ? '另外几次拍的都还在' : '可以照现在的样子再拍一次') : s.unsure ? '先别再拍' : '积分已经退回来了')
  const small = busy ? (late ? '比平常久一点，还在做' : j.usual_ms ? `平常要 ${mins(j.usual_ms)}` : '这个模型头一次用，还不知道要多久') : j.came ? '另存时从原片带过来的' : ok ? `${all.length > 1 ? `${nth(j)}拍的，` : ''}${day(j.created)}` : gone ? '' : s.unsure ? `${ASK()}。` : ''
  const again = ['再生成一次', back1(() => shoot(), !ok)], edit = ['改一改', back1(() => go(back[1]), !ok || j === all[0])]
  const [p1, p2] = busy ? [null, s.status === 'queued' && ['取消', cancel] /* 交出去了就停不下来 */] : ok ? [['下载视频', () => { location.href = src(s.asset, name()) }], null] : s.unsure ? [edit, again] : only ? [[`按 ${only} 再拍一次`, () => { save({ resolution: only }); return shoot() }], edit] : both ? [['去换图', to(people(d).length || (sells(d) && d.goods) ? 'faces' : 'place')], ['去改故事', to('ask')]] : fix ? [[fix[1], to(fix[2])], again] : [again, edit]
  return { key: 'film', poll: busy ? 3000 : 0, title: busy ? '正在生成' : ok ? '拍好了' : gone ? '视频删掉了' : s.status === 'cancelled' ? '取消了' : '没有拍成', cls: 'two nv-film', back, main,
    side: end(head, small && h('p', { class: 'nv-sub' }, small), busy && [h('div', { class: 'bar2 live' }, h('i', { style: `width:${j.usual_ms > 0 ? Math.min(95, Math.round((spent / j.usual_ms) * 100)) : 30}%` }))], facts, busy && pilled(askNotice(), 'bell'), noteOf(s).map((x) => h('p', { class: 'small' }, x)),
      turned && h('p', { class: 'dim' }, `这是换比例之前拍的。想要 ${d.aspect} 的，点“再生成一次”。`),
      j === film && j !== all[0] && !all[0].active && !done(all[0]) && !lost(all[0]) && h('p', { class: 'dim' }, `${nth(all[0])}${all[0].segments[0].status === 'cancelled' ? '取消了' : '没有拍成'}，积分已退回。`, link('看原因', () => { G.ui.job = all[0].id; render() })),
      ok && all.length > 1 && (j !== all[0] || !used) && h('p', { class: 'dim' }, j === all[0] ? '这是最新拍的一次。' : j.came ? '' : '这是之前拍的一次。', used ? '现在的成片用的就是它。' : link('就用这一次', use)),
      h('i', { class: 'grow' }), ok && h('button', { type: 'button', class: 'nv-up', onclick: act(() => G.raise?.('plus', 'cut', carry)) }, h('span', {}, h('b', {}, `接着用${d.video_type === 'action' ? '大师版' : '进阶版'}做`), h('small', {}, '加配音、字幕和剪辑，这一段会带过去')), icon('right', 16)),
      busy && h('p', { class: 'nv-note' }, '关掉网页也不会停，做好了回来就能看到。'), p1 && btn(p1[0], p1[1], 'p nv-go'), ok ? h('div', { class: 'nv-pair' }, [edit, again].map((x) => btn(x[0], x[1], 'nv-go'))) : p2 && btn(p2[0], p2[1], 'nv-go')) }
}
