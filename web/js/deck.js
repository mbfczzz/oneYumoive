// 剪辑台：左边一块大画面（监看器），底下永远是这部片的时间。胶片轴能划着看，片长是一把能拨的刻度盘，故事的起伏是一条线
import { G, h, act, img, src, thumb, sec, secs, tc, frame1, find, icon, full, liveUrl } from './core.js'
import { ambient } from './depth.js'
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), n2 = (i) => String(i + 1).padStart(2, '0')
const CALM = matchMedia('(prefers-reduced-motion:reduce)')
/** 这一镜放哪张图：有分镜图用分镜图，没有就用这一场的场景 */
export const picOf = (s) => s.still || find(G.p.doc.scenes, s.scene_id)?.place.asset || ''
/** 这一镜的大画面：还没画的先放这一场的场景，角上说清楚 */
export const shotPic = (s) => (picOf(s) ? img(picOf(s), s.still ? s.title : '') : h('div', { class: 'loading' }, '还没有画面'))
export const shotTag = (s, t = '') => (!s.still && picOf(s) ? `${t}${t ? '　' : ''}这一镜还没画，先看场景` : t)
/** 0:05 这样的时刻 */
export const mark = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`

// ---------- 监看器 ----------
let held = null
/** 一块按影片画幅摆的大画面，它的光落在后面的墙上；under 是底下那条轴。胶片轴划到哪一镜，这里临时放哪一镜（peek），移开回到原来那张。
 *  key：写了就留着这块画面，页面重画时只换底下那条轴，正在放的视频不会从头来。pic 可以是现成的一块 .media，也可以是一个到用时才做的函数 */
export function monitor(pic, { ar = G.p.doc.aspect, tag = '', over, under, cls = '', kind = '', key = '' } = {}) {
  const deck = under && h('div', { class: 'deck' }, under), k = key && [key, ar, cls, kind, tag].join('|')
  if (k && held?.k === k) { const old = held.box.querySelector(':scope>.deck'); if (old) deck ? old.replaceWith(deck) : old.remove(); else if (deck) held.box.append(deck); held.box.peek(); held.box.querySelector('.reel')?.wake?.(); return held.box }
  const [w, t] = String(ar).split(':').map(Number), m = typeof pic === 'function' ? pic() : pic, whole = m?.classList?.contains('media'), say = h('span', { class: 'tag', hidden: !tag }, tag), face = whole ? m : h('div', { class: `media ${kind}`.trim() }, m, over)
  face.append(say); const box = h('div', { class: `mon ${cls}`.trim(), style: `--ar:${(w / t || 16 / 9).toFixed(4)}` }, h('canvas', { class: 'glow', 'aria-hidden': 'true' }), h('div', { class: 'mon-stage' }, face), deck)
  let peek = null, id = ''
  box.peek = (s, ms, i) => {
    if (!s) { if (!peek) return; peek.remove(); peek = null; id = ''; say.textContent = tag; say.hidden = !tag; const m = face.querySelector('.on:is(img),img,video'); if (m) box.light?.(m, true); return }
    say.hidden = false; say.textContent = `${tc(ms)}　${n2(i)}　${s.title}`; if (id === s.id) return; id = s.id
    const p = picOf(s), big = p && ready.get(p); if (!peek) face.insertBefore(peek = h('div', { class: 'peek', 'aria-hidden': 'true' }), say)
    const m = p ? h('img', { src: big?.complete ? big.src : thumb(p, 320), alt: '' }) : h('div', { class: 'loading' }, s.action.slice(0, 80) || '还没有画面')
    if (p && big && !big.complete) big.addEventListener('load', () => { if (m.isConnected) m.src = big.src }, { once: true })
    peek.replaceChildren(m); if (p) box.light?.(m, true)
  }
  ambient(box); held = k ? { k, box } : null; return box
}
/** 划着看要用的大图：指针一碰到胶片轴就先取好 */
const ready = new Map()
const warm = (shots) => { for (const s of shots.slice(0, 40)) { const p = picOf(s); if (p && !ready.has(p)) { const m = new Image(); m.src = thumb(p, 1280); ready.set(p, m) } } if (ready.size > 120) ready.clear() }

// ---------- 铺满的大画面和底下那排卡片 ----------
let shown = ''
/** 铺满的大画面：换一张的时候从上一张叠化过去。随附的图配了短片，看得见就放 */
export function backing(pic) {
  const id = full(pic), was = shown, clip = id.startsWith('lib:') ? liveUrl(id.slice(4)) : ''; shown = id
  return [was && was !== id && h('img', { src: src(was), alt: '' }), h('img', { class: was !== id ? 'in' : null, src: src(id), alt: '', decoding: 'sync', 'data-live': clip || null, 'data-live-on': clip ? 'view' : null, 'data-live-loop': clip ? '' : null })]
}
/** 指针划过一排卡片，大画面先换成那一张看看，大字跟着换；移开回到选中的那一张，点下去才算选。stage：大画面那一层；name、words：大字和它底下那一句 */
export function tryOn(row, stage, name, words) {
  if (!row || !stage) return row
  const own = shown, wordy = [...row.children].some((c) => c.dataset.words); let t = 0, now = null, was = [], put = false
  if (words) { words.hidden = !wordy; words.classList.add('hold') } // 有的有一句说明、有的没有：给它留着位置，大字不上下跳
  const say = (a, b) => { if (name && name.textContent !== a) { name.textContent = a; if (!CALM.matches) name.animate([{ opacity: 0, translate: '0 .12em' }, { opacity: 1, translate: '0 0' }], { duration: 360, easing: 'cubic-bezier(.2,.8,.2,1)' }) } if (words) words.textContent = b }
  const clear = (l) => l.forEach((m) => { m.classList.remove('in'); setTimeout(() => m.remove(), 420) })
  const show = (c) => {
    if (now === c) return; if (!now) was = [name?.textContent || '', words?.textContent || '']; /* 每回从眼下的字换起：中间可能刚改过 */ now = c; const old = [...stage.querySelectorAll('img.try')]
    if (!c || c.classList.contains('on')) { clear(old); shown = own; if (put) say(...was); put = false; return } /* 没换过字就不去动它：这会儿可能正在边上改 */
    const pic = c.dataset.pic, m = h('img', { class: 'try', src: src(pic), alt: '', decoding: 'async' }), go = () => { if (now !== c || !stage.isConnected) return m.remove(); m.classList.add('in'); shown = pic; setTimeout(() => old.forEach((x) => x.remove()), 420) }
    stage.append(m); m.decode().then(go, () => m.remove()); put = true; say(c.querySelector('.cap')?.textContent || '', c.dataset.words || '')
  }
  row.addEventListener('pointerover', (e) => { if (e.pointerType !== 'mouse') return; const c = e.target.closest('[data-pic]'); if (!c) return; clearTimeout(t); t = setTimeout(show, now ? 60 : 130, c) })
  row.addEventListener('pointerleave', () => { clearTimeout(t); t = setTimeout(show, 90, null) })
  return row
}
const rolled = new Map()
/** 一排能左右翻的卡片：放不下的那一头淡出去，浮着一个翻页的箭头，滚轮也能翻。页面重画以后停在原来的地方，选中的那张总是看得见。key：记位置用的名字 */
export function shelf(row, key) {
  const turn = (d) => row.scrollBy({ left: d * row.clientWidth * 0.82, behavior: CALM.matches ? 'auto' : 'smooth' }), room = () => row.scrollWidth - row.clientWidth
  const box = h('div', { class: 'shelf' }, row, [[-1, 'left', '往前翻'], [1, 'right', '往后翻']].map(([d, k, t]) => h('button', { class: `flip ${k}`, type: 'button', tabindex: -1, title: t, 'aria-label': t, onclick: () => turn(d) }, icon(k, 18))))
  const see = () => { const end = room(); box.classList.toggle('l', row.scrollLeft > 6); box.classList.toggle('r', row.scrollLeft < end - 6) }; let set = false
  row.addEventListener('scroll', () => { if (set && row.isConnected) rolled.set(key, row.scrollLeft); see() }, { passive: true })
  row.addEventListener('wheel', (e) => { const end = room(), by = e.deltaY; if (e.ctrlKey || end < 2 || Math.abs(e.deltaX) >= Math.abs(by) || (by < 0 ? row.scrollLeft <= 0 : row.scrollLeft >= end - 1)) return; e.preventDefault(); row.scrollLeft += by }, { passive: false })
  new ResizeObserver(() => { if (!set && row.isConnected) { row.scrollLeft = rolled.get(key) || 0; const on = row.querySelector('.on'); if (on) { const a = on.offsetLeft - row.offsetLeft, b = a + on.offsetWidth; if (a < row.scrollLeft + 30) row.scrollLeft = a - 60; else if (b > row.scrollLeft + row.clientWidth - 30) row.scrollLeft = b - row.clientWidth + 60 } set = true } see() }).observe(row)
  return box
}

// ---------- 时间尺和胶片轴 ----------
const rolls = new Map()
/** 时间轴上的格子多得一格不到一指宽：整条撑开，左右划着看，鼠标滚轮也行；尺子、场次、胶片和台词一起走，哪一头还有就从哪一头淡出去。重画以后停在原来的地方，选中的那一格总是看得见。
 *  count：一共几格；key：记位置用的名字；now：选中的是哪一格；gut：左边那一栏字占的宽 */
export function roll(el, count, key, now, gut = 0) {
  const on = () => el.classList.contains('roll'), room = () => (on() ? el.scrollWidth - el.clientWidth : 0), see = () => { const r = room(); el.classList.toggle('l', r > 4 && el.scrollLeft > 4); el.classList.toggle('r', r > 4 && el.scrollLeft < r - 4) }; let set = false
  const fit = () => {
    const c = getComputedStyle(el), w = el.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight), need = count * (w < 600 ? 44 : 26); if (!(w > 0) || !el.isConnected) return
    el.classList.toggle('roll', need > w - gut); el.style.setProperty('--w', `${need}px`)
    if (!set) { set = true; const f = on() && now?.(); if (on()) el.scrollLeft = rolls.get(key) || 0; if (f) { const b = f.getBoundingClientRect(), a = el.getBoundingClientRect(); if (b.left < a.left + 24) el.scrollLeft += b.left - a.left - 60; else if (b.right > a.right - 24) el.scrollLeft += b.right - a.right + 60 } }
    see()
  }
  el.addEventListener('scroll', () => { if (set && el.isConnected) rolls.set(key, el.scrollLeft); see() }, { passive: true })
  el.addEventListener('wheel', (e) => { const end = room(), by = e.deltaY; if (e.ctrlKey || end < 2 || Math.abs(e.deltaX) >= Math.abs(by) || (by < 0 ? el.scrollLeft <= 0 : el.scrollLeft >= end - 1)) return; e.preventDefault(); el.scrollLeft += by }, { passive: false })
  new ResizeObserver(fit).observe(el)
}
const EVERY = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600].map((x) => x * 1000)
/** 时间尺：隔几秒一个数，中间分几小格 */
export function ruler(total) {
  const big = EVERY.find((x) => total / x <= 9) || 600000, small = big / 5, out = []
  for (let t = 0; t <= total + 1; t += small) out.push(h('i', { class: t % big ? null : 'n', style: `left:${(t / total) * 100}%` }, t % big === 0 && t < total * 0.965 && mark(t)))
  return h('div', { class: 'ruler', 'aria-hidden': 'true' }, out)
}
/** 场次条：一段多宽就是这一场多长，点哪段就看哪一场 */
export const sceneLane = (scenes, on, pick, { unit = '场', cls } = {}) => h('div', { class: 'scn', role: 'radiogroup', 'aria-label': `选一${unit}` }, scenes.map((s, i) => h('button', { type: 'button', role: 'radio', class: [s.id === on && 'on', cls?.(s, i)].filter(Boolean).join(' ') || null, 'aria-checked': String(s.id === on), title: `第 ${i + 1} ${unit}　${s.title}`, style: `flex-grow:${Math.max(1, (s.end_ms - s.start_ms) / 1000)}`, onclick: act(() => pick(s, i)) }, h('b', {}, String(i + 1)), h('span', {}, s.title))))
/** 分场条：和时间尺对齐的一排场次，中间的界线能拖：时间从这一场挪到旁边那一场，总长不变。least(s)：这一场最短多长；done(i, ms)：第 i 场改到第几毫秒结束；hue(s)：这一段的底色 */
export function sceneBar(scenes, { least, pick, done, hue }) {
  const end = scenes.at(-1).end_ms || 1, cuts = scenes.map((s) => s.end_ms), box = h('div', { class: 'scn bar' }), from = (i) => (i ? cuts[i - 1] : 0)
  const segs = scenes.map((s, i) => h('button', { type: 'button', title: `第 ${i + 1} 场　${s.title}`, ...hue?.(s), onclick: () => pick(s, i) }, h('b', {}, String(i + 1)), h('span', {}, s.title), h('em'))), knobs = scenes.slice(0, -1).map((s, i) => h('i', { class: 'knob', role: 'separator', tabindex: 0, 'aria-orientation': 'vertical', 'aria-label': `第 ${i + 1} 场和第 ${i + 2} 场的界线，左右方向键挪 1 秒`, title: '拖动，把时间挪给旁边那一场' }))
  const lay = () => { segs.forEach((e, i) => { e.style.left = `${(from(i) / end) * 100}%`; e.style.width = `calc(${((cuts[i] - from(i)) / end) * 100}% - ${i < scenes.length - 1 ? 3 : 0}px)`; e.lastChild.textContent = `${sec(cuts[i] - from(i))}″` }); knobs.forEach((e, i) => { e.style.left = `${(cuts[i] / end) * 100}%`; e.setAttribute('aria-valuenow', sec(cuts[i])) }) }
  const fit = (i, t) => clamp(Math.round(t / 500) * 500, from(i) + least(scenes[i]), cuts[i + 1] - least(scenes[i + 1]))
  knobs.forEach((k, i) => {
    k.addEventListener('pointerdown', (e) => { if (e.button) return; e.preventDefault(); k.setPointerCapture(e.pointerId); k.classList.add('held'); const b = box.getBoundingClientRect(), was = cuts[i]; const go = (m) => { cuts[i] = fit(i, ((m.clientX - b.left) / b.width) * end); lay() }, up = () => { k.removeEventListener('pointermove', go); k.removeEventListener('pointerup', up); k.removeEventListener('pointercancel', up); k.classList.remove('held'); if (cuts[i] !== was) done(i, cuts[i]) }; k.addEventListener('pointermove', go); k.addEventListener('pointerup', up); k.addEventListener('pointercancel', up) })
    k.addEventListener('keydown', (e) => { const by = { ArrowLeft: -1000, ArrowRight: 1000 }[e.key]; if (!by) return; e.preventDefault(); const t = fit(i, cuts[i] + by); if (t !== cuts[i]) done(i, t) })
  })
  box.append(...segs, ...knobs); lay(); return box
}
/** 胶片轴：一格多宽就是这一镜多长。指针划过，上面的大画面跟着走。lit：哪几格是亮的（不写就只亮选中的），也可以给出一个状态名；over：尺子和胶片之间再放一条；end：整条代表多长（比分镜长的时候） */
export function strip(shots, { on = -1, pick, lit, over, under, end = shots.at(-1)?.end_ms || 1 } = {}) {
  const own = shots.at(-1)?.end_ms || 1, at = h('span'), needle = h('b', { class: 'needle', 'aria-hidden': 'true' }, at)
  const row = h('div', { class: 'frames', style: own < end ? `width:${((own / end) * 100).toFixed(3)}%` : null }, shots.map((s, i) => frame1(s, i, i === on, () => pick?.(i, s)))), lane = h('div', { class: 'lane' }, row, needle), el = h('div', { class: 'strip' }, ruler(end), over, lane, under)
  if (lit) [...row.children].forEach((f, i) => { const c = lit(shots[i], i); if (c) f.classList.add(c === true ? 'in' : c) })
  const off = () => { if (!el.classList.contains('skim')) return; el.classList.remove('skim'); el.closest('.mon')?.peek?.() }
  lane.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') warm(shots) })
  lane.addEventListener('pointermove', (e) => {
    const f = e.pointerType === 'mouse' && e.target.closest?.('.fr'), i = f ? [...row.children].indexOf(f) : -1; if (i < 0) return
    const b = f.getBoundingClientRect(), s = shots[i], ms = s.start_ms + clamp((e.clientX - b.left) / b.width) * (s.end_ms - s.start_ms), box = el.closest('.mon')
    needle.style.left = `${e.clientX - lane.getBoundingClientRect().left}px`; at.textContent = mark(ms); el.classList.add('skim'); if (box?.peek) i === on ? box.peek() : box.peek(s, ms, i)
  })
  lane.addEventListener('pointerleave', off)
  el.addEventListener('scroll', off, { passive: true })
  // 选中的那一镜；没有单选哪一镜、只亮了几镜的，看亮着的头一镜
  roll(el, shots.length, `${shots[0]?.id}|${shots.length}`, () => { const l = [...row.children]; return l[on] || (l.some((x) => !x.classList.contains('in')) && l.find((x) => x.classList.contains('in'))) })
  return el
}

/** 框里挑一镜：上面是那一镜的大画面，下面一条胶片轴，点哪格就是哪一镜。f(镜头)：换了以后叫 */
export function shotPick(shots, id, f) {
  const box = h('div', { class: 'shotpick' }), draw = (cur) => { const i = Math.max(0, shots.findIndex((s) => s.id === cur)), s = shots[i]; box.replaceChildren(h('div', { class: 'media' }, shotPic(s), h('span', { class: 'tag' }, `${n2(i)}　${s.title}　${sec(s.end_ms - s.start_ms)} 秒`)), strip(shots, { on: i, pick: (_, x) => { draw(x.id); box.querySelector('.fr.on')?.focus({ preventScroll: true }); f(x) } })) }
  draw(id); return box
}

// 没在打字的时候，← → 换到前一镜、后一镜（剪辑页是前一段、后一段）；剪辑页上按空格就放、再按就停
addEventListener('keydown', (e) => {
  const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key], t = e.target, me = t.closest?.('.strip .fr,.tl .clips button'); if ((!d && e.key !== ' ') || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || (t !== document.body && !me) || document.querySelector('dialog[open]')) return
  const l = [...document.querySelectorAll('main .strip .fr,main .tl .clips>button')], i = l.findIndex((f) => f.classList.contains('on')), to = i < 0 ? null : l[i + d]
  if (!d) { const v = document.querySelector('main:has(.tl) .mon video'); if (!v || e.repeat || (me && me !== l[i])) return; e.preventDefault(); return void (v.paused ? v.play().catch(() => {}) : v.pause()) }
  if (!to) return; e.preventDefault(); if (t !== document.body) to.focus(); to.click()
})

// ---------- 片长刻度盘 ----------
/** 几格一跳：一分钟以内一秒一格，越长跳得越大 */
const SCALE = [[5, 60, 1], [65, 180, 5], [190, 600, 10], [660, 3600, 60]]
/** 大字：45 秒、2 分 30 秒 */
const spell = (ms) => { const m = Math.floor(ms / 60000), s = Math.round((ms % 60000) / 100) / 10; return [m > 0 && [h('b', {}, String(m)), h('em', {}, '分')], (s > 0 || !m) && [h('b', {}, String(s)), h('em', {}, '秒')]] }
/** 像调焦环一样拨：拖、点、滚轮、方向键都行。动的时候只改字，停下来才算数（done） */
export function dial(ms, { cap = 3600000, note, live, done }) {
  const T = SCALE.flatMap(([a, b, by]) => Array.from({ length: (b - a) / by + 1 }, (_, k) => (a + k * by) * 1000)).filter((t) => t <= cap), last = T.length - 1, GAP = 11
  const at = (v) => { const k = T.findIndex((t) => t >= v); return k < 0 ? last : k ? k - (T[k] - v) / (T[k] - T[k - 1]) : 0 }, on = (x) => clamp(Math.round(x), 0, last)
  const big = h('div', { class: 'dial-n' }), say = h('p', { class: 'dim' }), cv = h('canvas', { 'aria-hidden': 'true' })
  const band = h('div', { class: 'dial-b', role: 'slider', tabindex: 0, 'aria-label': '片长', 'aria-valuemin': 5, 'aria-valuemax': T[last] / 1000 }, cv, h('i', { class: 'pin', 'aria-hidden': 'true' }))
  const el = h('div', { class: 'dial' }, h('div', { class: 'dial-t' }, big, say), band)
  let x = at(ms), v = ms, raf = 0, idle = 0, aim = -1 // aim：方向键正滑向哪一格，连按几下就从那一格接着数
  const label = (t) => { const s = t / 1000; return s < 60 ? (s % 5 ? '' : String(s)) : s <= 180 ? (s % 30 ? '' : s % 60 ? mark(t) : `${s / 60} 分`) : s <= 600 ? (s % 60 ? '' : `${s / 60} 分`) : s % 300 ? '' : `${s / 60} 分` }
  const draw = () => {
    const w = band.clientWidth, t = band.clientHeight, r = Math.min(3, devicePixelRatio || 1); if (!w) return; if (cv.width !== Math.round(w * r) || cv.height !== Math.round(t * r)) { cv.width = Math.round(w * r); cv.height = Math.round(t * r) }
    const g = cv.getContext('2d'), mid = w / 2; g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, w, t); g.textAlign = 'center'; g.font = `12px ${getComputedStyle(band).fontFamily}`
    for (let k = Math.max(0, Math.floor(x - mid / GAP - 4)); k <= Math.min(last, x + mid / GAP + 4); k++) {
      const p = mid + (k - x) * GAP, far = Math.abs(p - mid) / mid, near = Math.exp(-(((k - x) / 3.2) ** 2)), name = label(T[k]), fade = clamp(1.12 - far) ** 0.8, tall = (name ? 20 : 11) + near * 14
      g.fillStyle = `rgba(255,255,255,${(fade * (name ? 0.72 : 0.3) + near * 0.24).toFixed(3)})`; g.fillRect(p - 0.75, t - 30 - tall, 1.5, tall)
      if (name) { g.fillStyle = `rgba(255,255,255,${(fade * 0.5 + near * 0.5).toFixed(3)})`; g.fillText(name, p, t - 9) }
    }
  }
  const show = (n) => { v = n; big.replaceChildren(...spell(v).flat(2).filter(Boolean)); say.textContent = note ? note(v) : ''; band.setAttribute('aria-valuenow', v / 1000); band.setAttribute('aria-valuetext', big.textContent) }
  const tell = () => { const n = T[on(x)]; if (n !== v) { show(n); live?.(n) } }
  const glide = (to, then) => {
    cancelAnimationFrame(raf); if (CALM.matches) { x = to; tell(); draw(); return then?.() }
    const from = x, t0 = performance.now(), len = clamp(180 + Math.abs(to - from) * 14, 180, 620)
    aim = -1; const step = (now) => { const k = clamp((now - t0) / len); x = from + (to - from) * (1 - (1 - k) ** 3); tell(); draw(); if (k < 1 && band.isConnected) raf = requestAnimationFrame(step); else if (k >= 1) then?.() }; raf = requestAnimationFrame(step)
  }
  const settle = () => { clearTimeout(idle); if (band.isConnected && v !== ms) done(v) }, soon = () => { clearTimeout(idle); idle = setTimeout(settle, 700) }
  band.addEventListener('pointerdown', (e) => {
    if (e.button) return; band.setPointerCapture(e.pointerId); cancelAnimationFrame(raf); clearTimeout(idle); aim = -1; band.classList.add('held'); const x0 = x, p0 = e.clientX; let p = p0, t = e.timeStamp, fast = 0, far = 0
    const go = (m) => { const dt = Math.max(1, m.timeStamp - t); fast = fast * 0.6 + ((m.clientX - p) / dt) * 0.4; p = m.clientX; t = m.timeStamp; far = Math.max(far, Math.abs(p - p0)); x = clamp(x0 - (p - p0) / GAP, 0, last); tell(); draw() }
    const up = (m) => { for (const k of ['pointermove', 'pointerup', 'pointercancel']) band.removeEventListener(k, k === 'pointermove' ? go : up); band.classList.remove('held'); if (m.timeStamp - t > 90) fast = 0; const b = band.getBoundingClientRect(); glide(on(far < 4 ? x + (m.clientX - b.left - b.width / 2) / GAP : x - (fast * 170) / GAP), settle) }
    band.addEventListener('pointermove', go); band.addEventListener('pointerup', up); band.addEventListener('pointercancel', up)
  })
  band.addEventListener('wheel', (e) => { const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY; if (e.ctrlKey || !d) return; e.preventDefault(); cancelAnimationFrame(raf); aim = -1; x = clamp(x + d / 60, 0, last); tell(); draw(); clearTimeout(idle); idle = setTimeout(() => glide(on(x), settle), 420) }, { passive: false })
  band.addEventListener('keydown', (e) => { const to = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 5, PageDown: -5, Home: -1e4, End: 1e4 }[e.key]; if (!to || e.altKey || e.ctrlKey || e.metaKey) return; e.preventDefault(); clearTimeout(idle); const k = on(aim >= 0 ? aim + to : Math.abs(x - Math.round(x)) < 0.01 ? x + to : to > 0 ? Math.ceil(x) : Math.floor(x)); glide(k, () => { aim = -1; soon() }); aim = k })
  new ResizeObserver(draw).observe(band); show(ms); return el
}
/** 片长写成大字时读起来的样子，给别处用 */
export const lenOf = (ms) => { const m = Math.floor(ms / 60000), s = (ms % 60000) / 1000; return [m && `${m} 分`, (s || !m) && `${sec(s * 1000)} 秒`].filter(Boolean).join(' ') }
/** 换画幅：画框从原来的大小慢慢变过去，不是一下子跳过去。先记下现在多大，等页面重画完再动 */
export function morph(q = '.mon .media') {
  const a = document.querySelector(q), r = a?.getBoundingClientRect(); if (!r || CALM.matches) return
  let n = 0; const look = () => { const b = document.querySelector(q); if (!b || b === a) return void (++n < 90 && requestAnimationFrame(look)); const to = b.getBoundingClientRect(); b.animate([{ width: `${r.width}px`, height: `${r.height}px` }, { width: `${to.width}px`, height: `${to.height}px` }], { duration: 620, easing: 'cubic-bezier(.2,.85,.2,1)' }) }; requestAnimationFrame(look)
}

// ---------- 故事的起伏 ----------
/** 几张照片夹在一条起伏的绳子上：越高越紧张，颜色从冷到热。照片底下就是这一处写的字，点了直接改。
 *  list：[{ k, name, ic, text, ph, y, pic, more }]，y 是 0（松）到 1（紧）；write(k, 字)：边打边存 */
export function arc(list, write) {
  const n = list.length, P = [[0, list[0].y * 0.8], ...list.map((b, i) => [((i + 0.5) / n) * 100, b.y]), [100, list[n - 1].y * 0.86]].map(([x, y]) => [x, 96 - y * 88]), f = (v) => v.toFixed(2)
  const line = P.map((p, i) => { if (!i) return `M${f(p[0])} ${f(p[1])}`; const a = P[Math.max(0, i - 2)], b = P[i - 1], c = P[Math.min(P.length - 1, i + 1)]; return `C${f(b[0] + (p[0] - a[0]) / 6)} ${f(b[1] + (p[1] - a[1]) / 6)} ${f(p[0] - (c[0] - b[0]) / 6)} ${f(p[1] - (c[1] - b[1]) / 6)} ${f(p[0])} ${f(p[1])}` }).join('')
  const rope = h('div', { class: 'arc-l', 'aria-hidden': 'true' }); rope.innerHTML = `<svg viewBox="0 0 100 100" preserveAspectRatio="none"><defs><linearGradient id="arcg" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="6" y2="96"><stop offset="0" stop-color="#f47c6e"/><stop offset=".45" stop-color="#f3b45e"/><stop offset="1" stop-color="#79b8ed"/></linearGradient></defs><path d="${line}" fill="none" stroke="url(#arcg)" stroke-width="2.5" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>`
  return h('div', { class: 'arc' }, rope, list.map((b, i) => { const box = h('textarea', { rows: 1, value: b.text || '', placeholder: b.ph, 'aria-label': b.name, oninput: (e) => { write(b.k, e.target.value); e.target.closest('.beat').classList.toggle('none', !e.target.value.trim()) } }); return h('div', { class: `beat${b.text ? '' : ' none'}`, 'data-k': b.k, style: `--k:${(P[i + 1][1] / 100).toFixed(3)};--c:color-mix(in oklab,#f47c6e ${Math.round(Math.max(0, b.y * 2 - 1) * 100)}%,color-mix(in oklab,#f3b45e ${Math.round(Math.min(1, b.y * 2) * 100)}%,#79b8ed))` }, h('div', { class: 'hang', onclick: () => box.focus() }, h('i', { class: 'peg', 'aria-hidden': 'true' }), b.pic ? img(b.pic, '', '', 320) : h('span', { class: 'noimg' }, icon(b.ic, 24))), h('b', {}, icon(b.ic, 14), b.name, b.more?.(box)), box) }))
}

// ---------- 台词轨 ----------
/** 一块就是一句，多宽就是说多久。拖中间挪时间，拖两头改长短，0.1 秒一格，靠近换镜的地方会吸住；同时说话的排成两行。
 *  name：这一句谁说；pick：点了一下；set：拖完了，写回起止；cls：这一块另外的样子 */
export function lineTrack(lines, end, shots, { on = '', name, pick, set, cls, hue }) {
  const rows = [], cuts = [0, ...shots.map((s) => s.end_ms)], box = h('div', { class: 'says' }), at = (l, r) => `${l.actor_id && hue ? `${hue(l.actor_id).style};` : ''}left:${(l.start_ms / end) * 100}%;width:${(Math.max(200, l.end_ms - l.start_ms) / end) * 100}%;--r:${r}`
  for (const l of [...lines].sort((a, b) => a.start_ms - b.start_ms)) {
    let r = rows.findIndex((t) => t <= l.start_ms); if (r < 0) r = rows.length; rows[r] = l.end_ms
    const tip = h('em', { 'aria-hidden': 'true' }), span = (a, b) => `${sec(a)}–${sec(b)} 秒`, b = h('button', { type: 'button', class: `sayb${l.id === on ? ' on' : ''}${l.text.trim() ? '' : ' none'}${cls?.(l) ? ` ${cls(l)}` : ''}`, 'data-line': l.id, 'data-key': `line:${l.id}`, 'data-who': hue && l.actor_id !== 'narrator' ? l.actor_id : null, 'aria-label': `${name(l)}：${l.text || '还没写'}，${span(l.start_ms, l.end_ms)}。左右方向键挪 0.1 秒`, title: `${name(l)}：${l.text || '还没写'}`, style: at(l, r) }, h('i', { class: 'l' }), h('b', {}, name(l)), h('span', {}, l.text || '还没写'), h('i', { class: 'r' }), tip)
    const near = (t) => { const c = cuts.find((x) => Math.abs(x - t) <= Math.max(120, end / 180)); return c ?? Math.round(t / 100) * 100 }
    b.addEventListener('pointerdown', (e) => {
      if (e.button) return; e.preventDefault(); b.focus({ preventScroll: true }); b.setPointerCapture(e.pointerId); const side = e.target.matches('.l,.r') ? e.target.className : '', per = end / box.clientWidth, x0 = e.clientX, len = l.end_ms - l.start_ms; let now = null
      const go = (m) => {
        const by = (m.clientX - x0) * per; if (!now && Math.abs(m.clientX - x0) < 4) return
        if (side === 'l') now = [Math.min(Math.max(0, near(l.start_ms + by)), l.end_ms - 300), l.end_ms]; else if (side === 'r') now = [l.start_ms, Math.max(Math.min(end, near(l.end_ms + by)), l.start_ms + 300)]; else { const a = Math.min(Math.max(0, near(l.start_ms + by)), Math.max(0, end - len)); now = [a, a + len] }
        b.classList.add('held'); b.style.cssText = at({ ...l, start_ms: now[0], end_ms: now[1] }, r); tip.textContent = span(...now)
      }
      const up = (m) => { b.removeEventListener('pointermove', go); b.removeEventListener('pointerup', up); b.removeEventListener('pointercancel', up); b.classList.remove('held'); if (m.type === 'pointercancel') return void (b.style.cssText = at(l, r)); if (!now) return pick(l); if (now[0] !== l.start_ms || now[1] !== l.end_ms) set(l, now[0], now[1]) }
      b.addEventListener('pointermove', go); b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up)
    })
    b.addEventListener('click', (e) => { if (e.detail === 0) pick(l) })
    b.addEventListener('keydown', (e) => { const by = { ArrowLeft: -100, ArrowRight: 100 }[e.key]; if (!by || e.altKey || e.ctrlKey || e.metaKey) return; e.preventDefault(); const a = Math.min(Math.max(0, l.start_ms + by * (e.shiftKey ? 10 : 1)), Math.max(0, end - (l.end_ms - l.start_ms))); if (a !== l.start_ms) set(l, a, a + l.end_ms - l.start_ms) })
    box.append(b)
  }
  box.style.setProperty('--rows', Math.max(1, rows.length)); return box
}

// ---------- 加减秒数 ----------
/** 减、数字、加：ms 现在多长，by 一次加减多少，least 最短；set(ms) 改成多长。name 给读屏的人听 */
export function stepper(ms, { by = 1000, least = by, name = '', set }) {
  const go = (v) => act(() => set(v))
  return h('span', { class: 'step' }, h('button', { type: 'button', 'aria-label': `${name}少 ${sec(by)} 秒`, disabled: ms - by < least, onclick: go(ms - by) }, '−'), h('input', { type: 'number', min: sec(Math.min(by, least)), step: 'any', value: sec(ms), 'aria-label': `${name}秒数`, onchange: secs(Math.min(by, least) / 1000, set) }), h('button', { type: 'button', 'aria-label': `${name}多 ${sec(by)} 秒`, onclick: go(ms + by) }, '＋'))
}

// ---------- 声波 ----------
/** 一句话的声波：照着字画出来的，标点处停一下。同一句话每次都一样 */
export function wave(text) {
  const c = [...(text || '')].slice(0, 80), p = []; let s = 7
  for (const x of c) { if (/[\s，。！？!?,.、…—“”"：:；;]/.test(x)) { p.push(2, 1.4); continue } for (let i = 0; i < 3; i++) { s = (s * 31 + x.codePointAt(0) + i * 17) % 997; p.push(3 + (s % 8) + (i === 1 ? 3 : 0)) } }
  while (p.length < 12) p.push(2); const box = h('span', { class: 'svgw' }); box.innerHTML = `<svg viewBox="0 0 ${p.length * 4} 30" preserveAspectRatio="none"><path d="${p.map((v, i) => `M${i * 4 + 2} ${(15 - v).toFixed(1)}V${(15 + v).toFixed(1)}`).join('')}" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>`; return box
}
