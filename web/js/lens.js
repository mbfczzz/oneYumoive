// 模型柜：已开通的模型，一个系列一层，每个带着它自家的标识。拍片、试拍、重做、画图、设置，要挑模型都从这里挑
import { G, h, icon, modal, act, toast, link, find, tierName as big } from './core.js'
import { GEL } from './art.js'

// ---------- 是哪一家的 ----------
/** [认名字的规则, 系列名, 它自家的标识（web/img/brand 里的文件）, 这一层打什么颜色的光]。前面的先认。拍片的和画图的分开认：画图的 SD 不是 Seedance */
const FILM = [
  [/kling|可灵/i, '可灵 Kling', 'kling.svg', 'green'], [/happy[ _-]?wan/i, 'HappyWan', 'happywan.svg', 'sand'], [/seedance|\bsd[ ._-]?\d|即梦/i, 'Seedance', 'bytedance.svg', 'teal'], [/(^|[^a-z])wan|万相/i, '万相 Wan', 'wan.webp', 'violet'], [/minimax|hailuo|海螺/i, 'MiniMax', 'minimax.svg', 'rose'], [/pixverse/i, 'PixVerse', 'pixverse.svg', 'orange'],
  [/vidu/i, 'Vidu', 'vidu.svg', 'blue'], [/runway|\bgen-?\d/i, 'Runway', 'runway.svg', 'sand'], [/\bveo/i, 'Veo', 'google.svg', 'blue'], [/sora/i, 'Sora', 'sora.svg', 'blue'], [/luma/i, 'Luma', 'luma.svg', 'teal'], [/\bpika/i, 'Pika', 'pika.svg', 'sand'], [/hunyuan|混元/i, '混元', 'hunyuan.svg', 'blue'], [/grok/i, 'Grok', 'grok.svg', 'sand'],
], PIC = [
  [/gpt|dall-?e|openai/i, 'GPT Image', 'openai.svg', 'green'], [/banana|gemini|imagen/i, 'Nano Banana', 'nanobanana.svg', 'amber'], [/seedream|即梦/i, 'Seedream', 'bytedance.svg', 'teal'], [/midjourney/i, 'Midjourney', 'midjourney.svg', 'sand'], [/qwen|千问/i, '千问', 'qwen.svg', 'blue'], [/flux/i, 'FLUX', 'flux.svg', 'sand'], [/ideogram/i, 'Ideogram', 'ideogram.svg', 'sand'],
  [/kling|可灵/i, '可灵 Kling', 'kling.svg', 'green'], [/(^|[^a-z])wan|万相/i, '万相 Wan', 'wan.webp', 'violet'], [/recraft/i, 'Recraft', 'recraft.svg', 'sand'], [/stable|\bsd[ ._-]?\d|sdxl/i, 'Stable Diffusion', 'stability.svg', 'violet'], [/hunyuan|混元/i, '混元', 'hunyuan.svg', 'blue'], [/grok/i, 'Grok', 'grok.svg', 'sand'],
]
const DYE = ['blue', 'orange', 'violet', 'teal', 'rose']
/** 没见过的也有归处：拿名字的头一个词当系列名，颜色按这个词定下来，标识的位置写它的头一个字 */
export function famOf(m) {
  if (m.id === 'preview') return { name: '不用模型', c: 'sand' }
  const t = `${m.id} ${m.name}`, f = (m.max_ms != null ? FILM : m.max_refs != null || m.kind === 'image' ? PIC : [...FILM, ...PIC]).find(([re]) => re.test(t)); if (f) return { name: f[1], pic: f[2], c: f[3] }
  const w = String(m.name || m.id).trim().split(/[\s\d(（_-]+/)[0] || '其他'; return { name: w, c: DYE[[...w].reduce((n, x) => (n * 31 + x.codePointAt(0)) % 997, 7) % DYE.length] }
}
/** 它自家的标识 */
export const mlogo = (m) => { const f = famOf(m); return h('i', { class: 'mlogo', 'aria-hidden': 'true', style: `--b:${GEL[f.c]}` }, f.pic ? h('img', { src: `/img/brand/${f.pic}?v=1`, alt: '' }) : m.id === 'preview' ? icon('frames', 24) : [...f.name][0].toUpperCase()) }

// ---------- 一张卡上写什么 ----------
const n0 = (x) => (Math.round(x * 100) / 100).toLocaleString()
/** 能做什么：单次最长、收几张参考图（新手版说的是能不能带图）、最高清晰度（新手版选不了清晰度，不写）。生图的没有长短。每样是 [图标, 小格里写的, 停在上面看的整句, 连成一行时写的] */
const facts = (m, entry) => {
  if (m.id === 'preview') return []; const video = m.max_ms != null, refs = m.refs ?? m.max_refs, top = (m.tiers || []).filter((t) => t !== 'auto'), k = (t) => parseFloat(t) * (/k$/i.test(t) ? 1000 : 1), best = [...top].sort((a, b) => k(b) - k(a))[0]
  const one = video && m.mode === 'frames', none = !one && !(refs > 0 && m.mode !== 'text'), pics = entry ? (m.pics > 0 ? ['能带图', '能照着你放的图拍'] : ['只用文字', '带不了图']) : one ? ['首尾帧', '收两张图，当开头和结尾用'] : none ? ['只用文字', '不收参考图'] : [video ? `${refs} 张图` : `参考 ${refs} 张`, `最多带 ${refs} 张参考图`, `能带 ${refs} 张参考图`]
  return [video && ['timer', `最长 ${m.max_ms / 1000} 秒`, `一次最多能拍 ${m.max_ms / 1000} 秒`], ['image', ...pics], best && !entry && ['screen', big(best), m.max_refs != null ? `画出来是 ${big(best)}` : `最高 ${big(best)}`, m.max_refs == null && top.length > 1 && `最高 ${big(best)}`]].filter(Boolean)
}
const spec = (m, entry) => h('span', { class: 'spec' }, facts(m, entry).map(([ic, t, x]) => h('i', { title: x }, icon(ic, 13), t)))
/** 要扣减多少积分：[数, 牌子上写的, 全话]。视频按这部片子算；给了 ms 就按这么长的一段算；生图按张 */
const fee = (m, ms) => {
  const c = m.cost; if (!c) return null; if (typeof c === 'string') return [parseFloat(c.replace(/^\D+/, '')), c.replace(/^每\S+ /, '').replace(/ 积分$/, ''), c]
  const each = c.each && `每${c.by} ${n0(c.each)} 积分`, n = ms ? c.each && c.each * (c.by === '条' ? 1 : Math.max(Math.ceil(ms / 1000), m.min_ms / 1000)) : c.all; if (!n) return each ? [c.each * 1e4, null, each] : null
  const whole = Math.max(1, Math.ceil(n - 0.01)); return [whole, whole.toLocaleString(), `${ms ? '这一段' : '这部片子'}按 ${big(m.tier)} 拍，大约扣减 ${whole} 积分。${each}`]
}
/** ask 是影片选的那一档：它没有这一档、按别的档算的，价钱旁边写明 */
const price = (m, ms, ask) => { const f = fee(m, ms); return f?.[1] && h('span', { class: 'fee', title: f[2] }, icon('coins', 14), h('b', {}, f[1]), h('small', {}, other(m, ask) ? `按 ${big(m.tier)}` : '积分')) }
const other = (m, ask) => !!ask && !!m.tier && m.id !== 'preview' && m.tier !== ask
/** 新的在前：先比名字里的版本号，再比名字 */
const ver = (m) => parseFloat(`${m.name}`.match(/\d+(\.\d+)?/)?.[0] || 0), fresh = (a, b) => ver(b) - ver(a) || a.name.localeCompare(b.name, 'zh', { numeric: true })
/** 按系列分好层，层的先后照它们在单子里头一次出现的次序。推荐的、能用的排在各层最前 */
const layers = (l) => { const m = new Map(); for (const x of l) { const f = famOf(x); if (!m.has(f.name)) m.set(f.name, { ...f, l: [] }); m.get(f.name).l.push(x) } for (const f of m.values()) f.l.sort((a, b) => !!b.recommended - !!a.recommended || (b.usable !== false) - (a.usable !== false) || fresh(a, b)); return [...m.values()] }
const shelf = (f, ...x) => h('section', { class: 'cabi-s', style: `--c:${GEL[f.c]};--n:${f.l.length}` }, h('h3', {}, h('span', {}, f.name), h('small', {}, `${f.l.length} 个`), x), h('div', { class: 'cabi-r' }, f.show || f.l))
const match = (m, q, entry) => { const t = `${m.name} ${m.id} ${famOf(m).name} ${facts(m, entry).map((x) => x[1]).join(' ') /* 只认小格里写的：停在上面看的那句里有“带不了图”这样的反话 */} ${entry ? '' : (m.tiers || []).join(' ')}`.toLowerCase(); return q.toLowerCase().split(/\s+/).every((w) => t.includes(w)) }
const seek = (l, f, entry) => h('input', { type: 'search', class: 'cabi-q', placeholder: l.some((m) => m.max_ms != null) ? `找模型，比如 2.5、${entry ? 'Seedance' : '1080p'}` : '找模型，比如 Pro、低价', 'aria-label': '找模型', autocomplete: 'off', oninput: (e) => f(e.target.value.trim()), onkeydown: (e) => { const c = e.key === 'ArrowDown' && e.target.closest('dialog').querySelector('.cabi [data-m]:not(:disabled)'); if (c) { e.preventDefault(); c.focus() } } })
/** 方向键在卡片之间走，点不了的跳过：左右是前一个、后一个，上下是隔壁那一排里离得最近的。标题上整系列的开关不算，用 Tab 去 */
const steps = (box) => box.addEventListener('keydown', (e) => {
  const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key], l = [...box.querySelectorAll('.lensc[data-m]:not(:disabled),.lensc [data-m]')], i = l.indexOf(e.target); if (!d || i < 0) return; e.preventDefault()
  if (/Left|Right/.test(e.key)) return l[(i + d + l.length) % l.length].focus()
  const at = (x) => { const r = (x.closest('.lensc') || x).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2] }, [x0, y0] = at(l[i]), near = l.map((b) => { const [x, y] = at(b); return [Math.round(((y - y0) * d) / 24), Math.abs(x - x0), b] }).filter((n) => n[0] > 0).sort((a, b) => a[0] - b[0] || a[1] - b[1])[0]; near?.[2].focus()
})
/** 没几个的时候，弹窗收窄，不摆一大片空的 */
const roomy = (l) => (l.length > 4 ? 'cabi' : 'cabi few')
const nothing = (q) => h('p', { class: 'dim cabi-0' }, `没有和“${q}”对得上的模型。`)

// ---------- 挑 ----------
/** 打开柜子挑模型。cur 是正在用的编号（能挑几个时是一串）；max 大于 1 时能挑几个；entry 是新手版；shut 是在设置里关着的有几个；ms 是只拍这么长的一段；ask 是影片选的清晰度。返回挑中的，没挑返回空 */
export function cabinet(title, l, { cur = '', max = 1, entry, shut = 0, ms = 0, ask = '' } = {}) {
  let q = '', by = '', on = [].concat(cur).filter(Boolean); const many = max > 1, box = h('div', { class: roomy(l) + (entry ? ' ez' : ''), role: many ? 'group' : 'radiogroup', 'aria-label': title }), paid = l.some((m) => fee(m, ms)), video = l.some((m) => m.max_ms != null && m.id !== 'preview')
  const cost = (m) => fee(m, ms)?.[0] ?? 1e9
  return modal(title, (close) => {
    const at0 = innerWidth > 860 && find(l, on[0]) ? on[0] : layers(l)[0]?.l[0].id // 焦点落在正在用的那个上；手机上从头看起
    const take = (m) => { if (!many) return close(m.id); if (!on.includes(m.id) && on.length >= max) return toast(`一次最多 ${max} 个。先去掉一个。`); on = on.includes(m.id) ? on.filter((x) => x !== m.id) : [...on, m.id]; draw(m.id) }
    const one = (m) => { const is = on.includes(m.id), off = m.usable === false; return h('button', { type: 'button', class: `lensc in${is ? ' on' : ''}`, 'data-m': m.id, disabled: off, autofocus: m.id === at0, role: many ? 'checkbox' : 'radio', 'aria-checked': String(is), onclick: () => take(m) }, mlogo(m), h('span', { class: 'nm2' }, h('b', {}, m.name), m.recommended && h('em', {}, '推荐')), m.id === 'preview' && h('span', { class: 'fit' }, m.fit), off ? h('span', { class: 'gold small', title: m.limit }, m.limit.split(/[，。]/)[0]) : spec(m, entry), !off && price(m, ms, ask), many && h('i', { class: 'tick', 'aria-hidden': 'true' }, icon('check', 13))) }
    const draw = (at) => {
      const s = l.filter((m) => !q || match(m, q, entry)), flat = by && [...s].sort((a, b) => (b.usable !== false) - (a.usable !== false) || (by === 'fee' ? cost(a) - cost(b) : b.max_ms - a.max_ms) || fresh(a, b))
      box.replaceChildren(...(!s.length ? [nothing(q)] : flat ? [h('div', { class: 'cabi-r all3' }, flat.map(one))] : layers(s).map((f) => shelf({ ...f, show: f.l.map(one) })))); if (at) box.querySelector(`[data-m="${CSS.escape(at)}"]`)?.focus({ preventScroll: true })
    }
    const sorts = [['', '按系列'], paid && ['fee', '便宜在前'], video && ['len', '最长在前']].filter(Boolean), seg = h('div', { class: 'chips seg', role: 'radiogroup', 'aria-label': '怎么排' }, sorts.map(([k, t]) => h('button', { type: 'button', class: `chip${k === by ? ' on' : ''}`, role: 'radio', 'aria-checked': String(k === by), onclick: (e) => { by = k; for (const b of seg.children) { const y = b === e.currentTarget; b.classList.toggle('on', y); b.setAttribute('aria-checked', String(y)) } draw() } }, t)))
    draw(); steps(box); requestAnimationFrame(() => { box.closest('.db')?.scrollTo(0, 0); const at = entry && box.querySelector('.on'); if (at && at.getBoundingClientRect().bottom > innerHeight - 100) at.scrollIntoView({ block: 'center' }) /* 新手版：选着的那个一打开就看得到 */ }) // 焦点落在底下那几个上时，不要一打开就停在半截
    return h('div', {}, l.length > 6 && h('div', { class: 'cabi-bar' }, seek(l, (v) => { q = v; draw() }, entry), sorts.length > 1 && seg), box, paid && video && ask && h('p', { class: 'dim small cabi-n' }, `积分是拍${ms ? '这一段' : '这部片子'}大约扣减多少，按 ${big(ask)} 算。${l.some((m) => m.usable !== false && other(m, ask)) ? `没有 ${big(ask)} 的，价钱旁边写着按哪一档。` : ''}`), shut > 0 && G.me?.admin && h('p', { class: 'dim small cabi-n' }, `还有 ${shut} 个在 `, h('a', { href: '#/settings' }, '设置'), ' 里关着。'))
  }, many ? [['取消', null], ['就用这几个', () => { if (on.length) return on; toast('至少选一个模型。', true); return false }, 'p']] : [['关闭', null]], true)
}

// ---------- 页面上：正在用的那一个，和“换一个” ----------
const others = (m, l) => l.filter((x) => x.id !== m?.id && x.id !== 'preview')
/** 别的几家的标识叠成一排：正在用的那一家不重复 */
const stack = (l, me, n = 4) => h('span', { class: 'stackl', 'aria-hidden': 'true' }, layers(l).filter((f, _, all) => all.length < 2 || !me || f.name !== famOf(me).name).slice(0, n).map((f) => mlogo(f.l[0])))
/** 他选过的那个现在拍不了、关掉了，先换成了别的：说清楚为什么。影片里记着的还是他选的，改回去就又用上了 */
export const swapped = (ex, want, cur) => { const m = find(ex?.models || [], want); return !want || !cur || want === cur.id ? '' : m ? `你选的${apart(m.name)}${m.limit.split(/[，。]/)[0]}，先换成${apart(cur.name, true)}。` : ex?.gone ? `你选的${apart(ex.gone.name)}${ex.gone.why}，先换成${apart(cur.name, true)}。` : '' }
/** 英文名字夹在中文里，两边各空一格，后面是句号的（end）不空。名字拿汉字收尾的加引号：“Kling 4.5 按次”后面跟着“要”，不加会念成“次要” */
export const apart = (n, end) => (/[^!-~]$/.test(n) ? `“${n}”` : `${/^[!-~]/.test(n) ? ' ' : ''}${n}${end ? '' : ' '}`)
/** say 是名字底下那句话；note 是上面那样的一句提醒；pick(编号) 是换了以后做什么 */
export function lensNow(m, l, { say, entry, shut, ask, note, pick }) {
  const low = m && other(m, ask), much = low && fee(m, 0), rest = others(m, l), n = rest.filter((x) => x.usable !== false).length, open = act(async () => { const id = await cabinet('换一个模型', l.filter((x) => x.id !== 'preview'), { cur: m?.id, entry, shut, ask }); if (id && id !== m?.id) pick(id) })
  return h('div', { class: 'lensnow' }, m && h('div', { class: 'lensc', onclick: rest.length ? open : null }, mlogo(m), h('span', { class: 'nm2' }, h('b', {}, m.name), m.recommended && h('em', {}, '推荐')), h('span', { class: 'fit' }, say || m.fit), spec(m, entry), note && h('span', { class: 'gold small' }, note), m.limit && h('span', { class: 'gold small' }, m.limit), low ? h('span', { class: 'fit', title: much?.[2] }, `没有 ${big(ask)}，按 ${big(m.tier)} 拍${much?.[1] ? `，大约扣减 ${much[1]} 积分` : ''}。`) : price(m, 0, ask)),
    rest.length > 0 && h('button', { type: 'button', class: 'lensgo', 'data-key': 'lensgo', onclick: open }, stack(rest, m), h('span', {}, h('b', {}, m ? '换一个模型' : '看看有哪些模型'), h('small', {}, n ? `${m ? '还有' : '一共'} ${n} 个可选` : '别的现在都拍不了，点开看原因')), icon('right', 16)))
}
/** 表单里的一格：现在用哪个，点开换。f(编号) 是换了以后做什么；ms 是只拍这么长的一段，ask 是按哪一档清晰度。
 *  报价的时候才知道他选的那个刚被关掉：交给它的 lost(怎么重新取单子)，单子换成新的，先换成头一个能用的，话也说清楚 */
export function lensField(l, val, f, { title = '换一个模型', ms = 0, ask = '' } = {}) {
  const box = h('div', { class: 'lensf' }), draw = (back) => {
    const m = find(l, val) || l[0], n = l.length - 1, can = l.filter((x) => x !== m && x.usable !== false).length, c = fee(m, ms), txt = [...facts(m).map((x) => x[3] || x[1]), c && (ms && c[1] ? `按 ${big(m.tier)} 约 ${c[1]} 积分` : typeof m.cost === 'string' ? m.cost : '')].filter(Boolean).map((x) => h('span', {}, x))
    const b = h('button', { type: 'button', disabled: n < 1, 'aria-label': `模型：${m.name}${n > 0 ? '，点开换一个' : ''}`, onclick: act(async () => { const id = await cabinet(title, l, { cur: m.id, ms, ask }); if (id) { val = id; f(id) } if (box.isConnected) draw(true) }) }, mlogo(m), h('span', {}, h('b', {}, m.name), h('small', {}, txt)), n > 0 && h('em', {}, can ? `换一个（${can}）` : '看看别的'), n > 0 && icon('right', 15)); box.replaceChildren(b); if (back) b.focus()
  }
  box.lost = (again) => async (e) => { if (e.code !== 'model_gone') throw e; const n = await again().catch(() => []), to = n.find((m) => m.usable !== false); if (to) { l = n; val = to.id; f(val); draw(); e.message = `${apart(e.who).trimStart()}${e.why}，先换成${apart(to.name, true)}。` } throw e }
  draw(); return box
}
/** 试拍：挑好的几个，一个一格，能去掉；下面一条是“再挑”。ms() 是要拍的那一镜有多长，ask 是影片选的清晰度 */
export function lensSome(l, on, max, ms, ask, f) {
  const box = h('div', { class: 'lensnow' }), draw = () => {
    const mine = on.map((id) => find(l, id)).filter(Boolean), rest = l.filter((m) => !on.includes(m.id))
    box.replaceChildren(...mine.map((m) => h('div', { class: 'lensc', 'data-m': m.id }, mlogo(m), h('span', { class: 'nm2' }, h('b', {}, m.name)), spec(m), h('button', { type: 'button', class: 'off2', 'aria-label': `去掉${m.name}`, title: '去掉', onclick: () => { on = on.filter((x) => x !== m.id); f(on); draw() } }, icon('x', 13)))),
      ...(rest.length ? [h('button', { type: 'button', class: 'lensgo', onclick: act(async () => { const v = await cabinet(`挑几个来比，最多 ${max} 个`, l, { cur: on, max, ms: ms(), ask }); if (v) { on = v; f(on); draw() } }) }, stack(rest), h('span', {}, h('b', {}, mine.length ? '换几个来比' : '挑几个来比'), h('small', {}, `还有 ${rest.length} 个可选`)), icon('right', 16))] : []))
  }
  box.lost = (again) => async (e) => { if (e.code !== 'model_gone') throw e; const n = await again().catch(() => []); if (n.length) { const out = on.filter((id) => !find(n, id)).map((id) => find(l, id)?.name || id); l = n; on = on.filter((id) => find(l, id)); f(on); draw(); e.message = out.length > 1 ? `${out.join('、')} 现在用不了，已经去掉。` : `${apart(e.who).trimStart()}${e.why}，已经去掉。` } throw e }
  draw(); return box
}

// ---------- 设置里：哪些能用，默认先用哪个 ----------
/** l 是模型服务里这一类的全部；off 是关掉的编号；order 是存着的先后，头一个开着的就是默认先用的。
 *  返回这次改了什么：{ hide: 关掉的, show: 打开的, first: 改成默认的 }，别的管理员同时改的不受影响。没改返回 'same'，取消返回空，没确定就换了页返回 'left' */
export function manage(title, l, off, order) {
  let q = '', chose = ''; const shut = new Set(off), box = h('div', { class: roomy(l) }), live = () => l.filter((m) => !shut.has(m.id)), lead = () => find(live(), chose)?.id || order.find((i) => find(live(), i)) || live()[0]?.id, was = JSON.stringify([[...shut].sort(), lead()]), num = h('p', { class: 'cabi-n' })
  const flip = (ids, on) => { for (const id of ids) on ? shut.delete(id) : shut.add(id) }
  const draw = (at) => {
    const lea = lead(), s = l.filter((m) => !q || match(m, q)), s0 = layers(s)[0]?.l[0], n = live().length
    const one = (m) => { const on = !shut.has(m.id); return h('div', { class: `lensc in sw${on ? ' on' : ''}` }, h('button', { type: 'button', class: 'swb', role: 'switch', 'aria-checked': String(on), 'aria-label': m.name, 'data-m': m.id, autofocus: m === s0, onclick: () => { flip([m.id], !on); draw(m.id) } }), mlogo(m), h('span', { class: 'nm2' }, h('b', {}, m.name)), spec(m), m.gap && h('span', { class: 'gold small' }, m.gap), h('span', { class: 'under2' }, m.cost && h('small', {}, /\.\d/.test(m.cost) ? m.cost.replace(/\d+\.\d+/g, (x) => Math.round(+x)).replace(/秒 /, '秒约 ') : m.cost), on && (m.id === lea ? h('em', {}, '默认先用') : h('button', { type: 'button', class: 'link', onclick: () => { chose = m.id; draw(m.id) } }, '设为默认'))), h('i', { class: 'tgl', 'aria-hidden': 'true' })) }
    box.replaceChildren(...(s.length ? layers(s).map((f) => { const ids = f.l.map((m) => m.id), some = ids.some((i) => !shut.has(i)), all = ids.length > 1 && link(some ? '这一系列都关掉' : '这一系列都打开', () => { flip(ids, !some); draw(`*${f.name}`) }); if (all) all.dataset.m = `*${f.name}`; return shelf({ ...f, show: f.l.map(one) }, all) }) : [nothing(q)]))
    num.replaceChildren(!n ? '一个都没开，就没有模型可用了。' : l.length < 2 ? '只有这一个，开着。' : n < l.length ? `${l.length} 个里开着 ${n} 个，默认先用 ${find(l, lea).name}。` : `${n} 个都开着，默认先用 ${find(l, lea).name}。`, n < l.length ? link('全部打开', () => { flip(l.map((m) => m.id), true); draw(true) }) : ''); if (at) (at === true ? box.querySelector('.swb') : box.querySelector(`[data-m="${CSS.escape(at)}"]`))?.focus({ preventScroll: true })
  }
  draw(); steps(box); const now = () => JSON.stringify([[...shut].sort(), lead()]), out = () => ({ hide: [...shut].filter((i) => !off.includes(i)), show: off.filter((i) => !shut.has(i)), ...(chose && chose === lead() ? { first: chose } : {}) })
  return modal(title, h('div', {}, h('div', { class: 'cabi-bar' }, l.length > 6 && seek(l, (v) => { q = v; draw() }), num), box), [['取消', null], ['确定', () => (now() === was ? 'same' : out()), 'p']], true, false, () => now() !== was)
}
Object.assign(G, { lensField })
