// 大画面上的效果：选了天气、时段、光线，画面跟着变；指着一个运镜或冲击的词，画面照着动一次。只是给人看个意思，不改图，也不进成片
import { h, act, icon } from './core.js'
import { termOf } from './art.js'
const CALM = matchMedia('(prefers-reduced-motion:reduce)')

// ---------- 运镜和冲击：照着动一次 ----------
const S = (...l) => l.map(([o, s, x = 0, y = 0, r = 0, z = {}]) => ({ ...(o != null && { offset: o }), transform: `translate(${x}%,${y}%) scale(${s}) rotate(${r}deg)`, ...z }))
const P = (...l) => l.map(([o, t, z = {}]) => ({ ...(o != null && { offset: o }), transform: t, ...z }))
const SLOW = 'cubic-bezier(.45,.05,.3,1)', shake = (n, a) => Array.from({ length: n + 1 }, (_, i) => { const k = i === n ? 0 : (1 - i / n) * a; return { transform: `translate(${(i % 2 ? 1 : -1) * k}%,${(i % 3 ? -1 : 1) * k * 0.7}%) scale(1.06)` } })
/** 名字 → [关键帧, 毫秒, 快慢] */
const MOVE = {
  push: [S([0, 1], [1, 1.42]), 1700, SLOW], pull: [S([0, 1.45], [1, 1]), 1700, SLOW], zoom: [S([0, 1], [0.32, 1.6], [0.5, 1.6], [1, 1]), 1500, 'cubic-bezier(.7,0,.2,1)'], close: [S([0, 1], [0.28, 2.1], [1, 2.2]), 1700, 'cubic-bezier(.8,0,.1,1)'],
  truck: [S([0, 1.22, 9], [1, 1.22, -9]), 1700, 'linear'], truckl: [S([0, 1.22, -9], [1, 1.22, 9]), 1700, 'linear'], fast: [S([0, 1.3, 13, 0, 0, { filter: 'blur(0)' }], [0.18, 1.3, 7, 0, 0, { filter: 'blur(3px)' }], [0.8, 1.3, -9, 0, 0, { filter: 'blur(3px)' }], [1, 1.3, -13, 0, 0, { filter: 'blur(0)' }]), 1000, 'cubic-bezier(.6,0,.3,1)'],
  whip: [S([0, 1.3, 0, 0, 0, { filter: 'blur(0)' }], [0.3, 1.3, 0, 0, 0, { filter: 'blur(0)' }], [0.42, 1.3, -14, 0, 0, { filter: 'blur(14px)' }], [0.52, 1.3, 14, 0, 0, { filter: 'blur(14px)' }], [0.64, 1.3, 0, 0, 0, { filter: 'blur(0)' }], [1, 1.3]), 1500, 'linear'],
  surge: [S([0, 1], [0.45, 1.06], [0.62, 1.5, 0, 0, 0, { filter: 'blur(3px)' }], [1, 1.56]), 1700, 'cubic-bezier(.4,0,.4,1)'], stop: [S([0, 1.25, 11], [0.32, 1.25, 1], [0.6, 1.25, 0], [1, 1.25, -11]), 1800, 'cubic-bezier(.4,0,.2,1)'], steps: [S([0, 1], [0.3, 1.12], [0.55, 1.28], [0.76, 1.5], [1, 1.85]), 1700, 'cubic-bezier(.7,0,1,1)'], breathe: [S([0, 1], [0.4, 1.1], [0.55, 1.45], [0.62, 1.45], [1, 1.52]), 2000, 'ease-in-out'],
  low: [P([0, 'perspective(900px) rotateX(0) scale(1.02)'], [1, 'perspective(900px) rotateX(-20deg) translateY(-3%) scale(1.36)']), 1500, SLOW], top: [P([0, 'perspective(900px) rotateX(0) scale(1.02)'], [1, 'perspective(900px) rotateX(38deg) scale(1.34)']), 1600, SLOW], tilt: [S([0, 1], [0.45, 1.28, 0, 0, -9], [1, 1.28, 0, 0, -9]), 1500, SLOW], wide: [P([0, 'perspective(420px) translateZ(0)'], [1, 'perspective(420px) translateZ(120px)']), 1500, SLOW],
  rise: [S([0, 1.5, 0, -17], [1, 1.5, 0, 17]), 1700, SLOW], dive: [S([0, 1.1, 0, 12], [0.7, 1.7, 0, -8, 3], [1, 1.75, 0, -9]), 1300, 'cubic-bezier(.7,0,.3,1)'], fall: [S([0, 1.4, 0, 16], [0.75, 1.4, 0, -14], [0.84, 1.4, 0, -11], [1, 1.4, 0, -13]), 1200, 'cubic-bezier(.6,0,.8,1)'],
  orbit: [P([0, 'perspective(1100px) rotateY(-24deg) scale(1.22)'], [1, 'perspective(1100px) rotateY(24deg) scale(1.22)']), 2000, SLOW], orbitl: [P([0, 'perspective(1100px) rotateY(24deg) scale(1.22)'], [1, 'perspective(1100px) rotateY(-24deg) scale(1.22)']), 2000, SLOW], spiral: [S([0, 1.7, 0, 0, -14], [1, 1.12, 0, 5, 14]), 2100, SLOW],
  jump: [S([0, 1], [0.24, 1], [0.241, 1.5, 6, 4], [0.5, 1.5, 6, 4], [0.501, 2.1, -8, 10], [0.75, 2.1, -8, 10], [0.751, 1.2], [1, 1.2]), 1700, 'linear'], freeze: [S([0, 1.12, 5], [0.4, 1.12, 0], [0.41, 1.2, 0, 0, 0, { filter: 'contrast(1.35) brightness(1.15)' }], [1, 1.2, 0, 0, 0, { filter: 'contrast(1.35) brightness(1.15)' }]), 1700, 'linear'], invert: [S([0, 1], [0.3, 1], [0.31, 1.16, 0, 0, 0, { filter: 'invert(1) grayscale(1) contrast(2)' }], [0.46, 1.16, 0, 0, 0, { filter: 'invert(1) grayscale(1) contrast(2)' }], [0.47, 1.16, 0, 0, 0, { filter: 'grayscale(1) contrast(2)' }], [0.6, 1.16, 0, 0, 0, { filter: 'grayscale(1) contrast(2)' }], [0.61, 1.16], [1, 1]), 1500, 'linear'],
  inertia: [S([0, 1.25, 10], [0.55, 1.25, -11], [0.72, 1.25, -7], [0.86, 1.25, -8.6], [1, 1.25, -8]), 1500, 'cubic-bezier(.3,0,.3,1)'], bob: [S([0, 1.2, 0, 2], [0.2, 1.22, 1, -1.5], [0.4, 1.24, 0, 2], [0.6, 1.27, -1, -1.5], [0.8, 1.29, 0, 2], [1, 1.32]), 1500, 'ease-in-out'], swap: [P([0, 'perspective(1100px) rotateY(-16deg) translateX(7%) scale(1.25)'], [0.45, 'perspective(1100px) rotateY(-16deg) translateX(7%) scale(1.25)'], [0.62, 'perspective(1100px) rotateY(16deg) translateX(-7%) scale(1.25)'], [1, 'perspective(1100px) rotateY(16deg) translateX(-7%) scale(1.25)']), 1700, SLOW],
  quake: [shake(12, 2.6), 620, 'linear'], hit: [[{ transform: 'scale(1)', filter: 'brightness(1)' }, { offset: 0.1, transform: 'scale(1.14)', filter: 'brightness(2.6)' }, { offset: 0.2, transform: 'scale(1.1) translate(-1.6%,1%)', filter: 'brightness(1)' }, { offset: 0.34, transform: 'scale(1.1) translate(1.4%,-.8%)' }, { offset: 0.5, transform: 'scale(1.08) translate(-.8%,.4%)' }, { transform: 'scale(1)' }], 760, 'linear'], skew: [P([0, 'skewX(0) scale(1)'], [0.4, 'skewX(-13deg) scale(1.24)'], [0.6, 'skewX(9deg) scale(1.2)'], [1, 'skewX(0) scale(1)']), 1100, SLOW], stretch: [P([0, 'scale(1)'], [0.4, 'scale(1.75,1.02)'], [0.62, 'scale(1.04,1.3)'], [1, 'scale(1)']), 1000, SLOW], hush: [[{ filter: 'none' }, { offset: 0.25, filter: 'brightness(.35) saturate(.2)' }, { offset: 0.7, filter: 'brightness(.35) saturate(.2)' }, { filter: 'none' }], 1700, 'ease'], ring: [[{ filter: 'blur(9px) brightness(1.5)' }, { filter: 'blur(0) brightness(1)' }], 1700, 'ease-out'],
}
/** 哪个词照哪种动法 */
const HOW = { 'cam.speed': 'fast surge stop breathe steps whip zoom', 'cam.follow': 'bob truck push truckl pull bob bob swap', 'cam.depth': 'dive rise push push fall truck truckl', 'cam.orbit': 'orbit orbit spiral orbitl spiral', 'cam.frame': 'low top tilt close pull wide wide jump', 'cam.cut': 'jump truck swap freeze whip invert truck', 'cam.rule': 'inertia swap zoom jump truckl', 'impact.force': 'freeze hit hit quake quake', 'impact.ground': 'quake quake hit quake fall', 'impact.water': 'rise quake rise truck spiral', 'impact.city': 'quake fall hit quake truck', 'impact.sky': 'ring zoom quake quake truckl', 'impact.around': 'bob truck quake tilt hush', 'fx.move': 'rise surge truck spiral fall', 'fx.chase': 'dive swap whip fast close', 'fx.hit': 'tilt fast truck spiral fall', 'fx.exaggerate': 'zoom skew stretch wide fast', 'fx.energy': 'hit hit hit quake hit surge', 'fx.av': 'hit invert quake hush ring', 'tail.move': 'freeze push pull truck orbit bob' }
const moveOf = (id) => { const [g, c, n] = id.split('.'), l = HOW[`${g}.${c}`]?.split(' '); return l && MOVE[l[n - 1]] ? l[n - 1] : '' }
export const moves = (id) => !!moveOf(id)
/** 让大画面照着这个词动一次；正在动的先停。返回动完的承诺 */
const going = new WeakMap()
export function play(mon, id) {
  const m = moveOf(id), pic = mon?.querySelector('.media>:is(img,video)'); if (!m || !pic || CALM.matches) return Promise.resolve(); const [k, ms, easing] = MOVE[m]
  going.get(mon)?.cancel(); const a = pic.animate(k, { duration: ms, easing, fill: 'none' }); going.set(mon, a); return a.finished.catch(() => {})
}
/** 把选好的几个词按先后各演一遍 */
export async function reel(mon, ids) { for (const id of ids.filter(moves)) { if (!mon.isConnected) return; await play(mon, id); await new Promise((r) => setTimeout(r, 160)) } }
/** 镜头怎么走，画成一条线：推是四角往里收，拉是往外放，移、升、绕各是一条带箭头的线。160×90 的格子 */
const WAY = {
  in: 'M10 7 46 28M150 7 114 28M10 83 46 62M150 83 114 62', out: 'M46 28 10 7M114 28 150 7M46 62 10 83M114 62 150 83', right: 'M18 62H142', left: 'M142 62H18', up: 'M80 80V14', down: 'M80 10V76', orbit: 'M22 52C30 80 130 80 138 52', orbitl: 'M138 52C130 80 30 80 22 52',
  spiral: 'M80 47C86 42 92 50 84 55 72 62 58 50 66 38 78 22 108 30 108 52 106 78 60 84 38 62', whip: 'M12 34H66M94 34H148M12 56H52M108 56H148', roll: 'M34 70A56 56 0 0 1 126 70', hit: 'M80 30V12M80 60V78M58 45H34M102 45H126M64 31 50 19M96 31 110 19M64 59 50 71M96 59 110 71'
}
const LINE = { push: 'in', zoom: 'in', close: 'in', surge: 'in', steps: 'in', breathe: 'in', pull: 'out', wide: 'out', truck: 'right', fast: 'right', stop: 'right', inertia: 'right', swap: 'right', truckl: 'left', rise: 'up', low: 'up', dive: 'down', fall: 'down', top: 'down', orbit: 'orbit', orbitl: 'orbitl', spiral: 'spiral', whip: 'whip', jump: 'whip', tilt: 'roll', quake: 'hit', hit: 'hit', ring: 'hit', freeze: 'hit' }
const wayOf = (id) => WAY[LINE[moveOf(id || '')]] || ''
const trace = (e, id) => { const d = wayOf(id); e.dataset.now = id || ''; e.innerHTML = d ? `<svg viewBox="0 0 160 90" fill="none"><defs><marker id="wayend" viewBox="0 0 8 8" refX="5.5" refY="4" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M1.500 1 6.500 4 1.500 7" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></marker></defs><path d="${d}" marker-end="url(#wayend)"/></svg>` : '' }
/** 画面上那层路线：平时是选中的最后一个运镜，指着哪个词就换成哪个 */
export const way = (id) => { const e = h('span', { class: 'way2', 'data-own': id || '', 'aria-hidden': 'true' }); trace(e, id); return e }
/** 右边指着哪个词，这块大画面就照着动一次。能动的词都算 */
export function rig(mon) {
  const on = (e) => { if (!mon.isConnected) return document.removeEventListener('yy-try', on); const w = mon.querySelector('.way2'), id = e.detail && moves(e.detail) ? e.detail : w?.dataset.own; if (w && w.dataset.now !== id) trace(w, id); if (e.detail) play(mon, e.detail) }
  document.addEventListener('yy-try', on); return mon
}

// ---------- 天气、时段、光线 ----------
/** 时段和光线：画面的调子 [图的滤镜, 盖在上面的一层, 混合方式] */
const TONE = {
  'env.time.1': ['brightness(.78) saturate(.82) hue-rotate(6deg)', 'linear-gradient(#16264f,#5a5f8f 58%,#e5a08a)', 'soft-light'], 'env.time.2': ['brightness(1.12) saturate(.92)', 'linear-gradient(160deg,#ffe2b0,#ffd9a000 60%)', 'soft-light'], 'env.time.3': ['brightness(1.3) contrast(1.05)', 'linear-gradient(#fff6e0,#ffffff00)', 'overlay'], 'env.time.4': ['brightness(1.02) saturate(1.2) sepia(.18)', 'linear-gradient(#ff8a3c,#b7472a80 60%,#3a1c3a)', 'overlay'], 'env.time.5': ['brightness(.56) saturate(.72)', 'linear-gradient(#0a1b46,#04070f)', 'overlay'],
  'env.light.1': ['saturate(.8) brightness(.96) hue-rotate(4deg)', 'linear-gradient(#3f74b8,#1d3a63)', 'soft-light'], 'env.light.2': ['brightness(.8) sepia(.12)', 'radial-gradient(60% 90% at 24% 0,#ffc067,#ff9d3c55 42%,transparent 72%)', 'screen'], 'env.light.3': ['brightness(.82) saturate(1.2)', 'linear-gradient(90deg,#ff2f8e66,transparent 36%,transparent 62%,#1fd6e066)', 'screen'], 'env.light.4': ['brightness(.42) contrast(1.35)', 'radial-gradient(46% 60% at 52% 40%,#fff1d0b8,#ffd89040 46%,transparent 74%)', 'screen'], 'env.light.5': ['brightness(1.04) contrast(.92)', 'linear-gradient(100deg,#fff4dccc,#fff4dc22 44%,transparent 60%)', 'soft-light'],
  'env.weather.2': ['contrast(.82) brightness(1.06) saturate(.7)', 'linear-gradient(#cfd8de66,#cfd8dea6)', 'normal'], 'env.weather.3': ['saturate(.55) brightness(.84) contrast(.94)', 'linear-gradient(#5b6672,#39414a)', 'soft-light'], 'env.weather.4': ['saturate(.7) brightness(1.08)', 'linear-gradient(#b9cbe0,#e8eef500)', 'soft-light'], 'env.weather.5': ['brightness(1.14) saturate(1.14)', 'linear-gradient(118deg,#ffeab8b0,#ffeab800 52%)', 'screen'], 'env.weather.1': ['brightness(.8) saturate(.8)', 'linear-gradient(#1f2c3d,#0f1722)', 'soft-light'],
}
const DROP = { 'env.weather.1': 'rain', 'env.weather.4': 'snow', 'env.weather.2': 'fog', 'env.weather.5': 'sun', 'env.time.2': 'dust', 'env.light.5': 'dust', 'env.bg.5': 'wind' }
const R = Math.random
/** 画面前面飘着的东西。c 是盖在画面上的画布 */
const AIR = {
  rain: (n = 170) => { const l = Array.from({ length: n }, () => [R(), R(), 0.5 + R() * 0.9, R()]), sp = []; return (x, w, h2, dt) => { x.lineCap = 'round'; for (const d of l) { d[1] += dt * (1.5 + d[2] * 1.2); d[0] -= dt * 0.16; if (d[1] > 1.05) { if (d[2] > 1) sp.push([d[0] * w, h2 * (0.8 + R() * 0.2), 0]); d[1] = -0.1 * R(); d[0] = R() * 1.15 } const X = d[0] * w, Y = d[1] * h2, L = h2 * 0.055 * d[2]; x.strokeStyle = `rgba(214,226,242,${0.14 + 0.2 * d[3]})`; x.lineWidth = 0.7 + d[2] * 0.7; x.beginPath(); x.moveTo(X, Y); x.lineTo(X - L * 0.11, Y + L); x.stroke() } for (let i = sp.length; i--;) { const s = sp[i]; s[2] += dt * 3.4; if (s[2] > 1) { sp.splice(i, 1); continue } x.strokeStyle = `rgba(220,232,246,${0.34 * (1 - s[2])})`; x.lineWidth = 1; x.beginPath(); x.ellipse(s[0], s[1], 2 + s[2] * 11, 1 + s[2] * 3, 0, 0, 7); x.stroke() } } },
  snow: (n = 110) => { const l = Array.from({ length: n }, () => [R(), R(), 0.8 + R() * 2.6, R() * 7]); return (x, w, h2, dt, t) => { for (const d of l) { d[1] += dt * (0.045 + d[2] * 0.03); d[0] += Math.sin(t * 0.7 + d[3]) * dt * 0.022; if (d[1] > 1.03) { d[1] = -0.03; d[0] = R() } x.fillStyle = `rgba(255,255,255,${0.34 + d[2] * 0.17})`; x.beginPath(); x.arc(d[0] * w, d[1] * h2, d[2] * Math.max(0.7, h2 / 480), 0, 7); x.fill() } } },
  fog: () => { const l = Array.from({ length: 7 }, (_, i) => [R(), 0.42 + R() * 0.5, 0.34 + R() * 0.3, i % 2 ? 1 : -1]); return (x, w, h2, dt) => { for (const d of l) { d[0] += dt * 0.018 * d[3]; if (d[0] > 1.4) d[0] = -0.4; if (d[0] < -0.4) d[0] = 1.4; const g = x.createRadialGradient(d[0] * w, d[1] * h2, 0, d[0] * w, d[1] * h2, d[2] * w); g.addColorStop(0, 'rgba(226,232,236,.24)'); g.addColorStop(1, 'rgba(226,232,236,0)'); x.fillStyle = g; x.fillRect(0, 0, w, h2) } } },
  sun: () => { const d = AIR.dust(34); return (x, w, h2, dt, t) => { x.save(); x.globalCompositeOperation = 'screen'; for (let i = 0; i < 5; i++) { const a = 0.1 + 0.055 * Math.sin(t * 0.5 + i * 1.7), X = w * (0.02 + i * 0.13), g = x.createLinearGradient(X, 0, X + w * 0.42, h2); g.addColorStop(0, `rgba(255,232,180,${a})`); g.addColorStop(1, 'rgba(255,232,180,0)'); x.fillStyle = g; x.beginPath(); x.moveTo(X, -4); x.lineTo(X + w * 0.05, -4); x.lineTo(X + w * 0.5, h2); x.lineTo(X + w * 0.36, h2); x.fill() } x.restore(); d(x, w, h2, dt, t) } },
  dust: (n = 46) => { const l = Array.from({ length: n }, () => [R(), R(), 0.5 + R() * 1.5, R() * 7]); return (x, w, h2, dt, t) => { for (const d of l) { d[1] -= dt * 0.012; d[0] += Math.sin(t * 0.3 + d[3]) * dt * 0.014; if (d[1] < -0.02) d[1] = 1.02; x.fillStyle = `rgba(255,240,206,${(0.2 + 0.24 * Math.sin(t + d[3])) * 0.9})`; x.beginPath(); x.arc(d[0] * w, d[1] * h2, d[2], 0, 7); x.fill() } } },
  wind: (n = 20) => { const l = Array.from({ length: n }, () => [R(), R(), 3 + R() * 5, R() * 7]); return (x, w, h2, dt, t) => { for (const d of l) { d[0] += dt * (0.22 + d[2] * 0.03); d[1] += Math.sin(t * 2 + d[3]) * dt * 0.07; if (d[0] > 1.06) { d[0] = -0.06; d[1] = R() } x.save(); x.translate(d[0] * w, d[1] * h2); x.rotate(t * 2.4 + d[3]); x.fillStyle = 'rgba(150,178,112,.72)'; x.beginPath(); x.ellipse(0, 0, d[2], d[2] * 0.4, 0, 0, 7); x.fill(); x.restore() } } },
}
/** 给一块大画面配上天气、时段和光线。ids 是选中的词；set(ids) 换一批，try(id) 先试一个、空着就回到选中的 */
export function sky(mon, ids = []) {
  const face = mon.querySelector('.media'); if (!face) return mon; const c = h('canvas', { class: 'fx-air', 'aria-hidden': 'true' }), a = h('div', { class: 'fx-tone', 'aria-hidden': 'true' }), b = h('div', { class: 'fx-tone', 'aria-hidden': 'true' }), x = c.getContext('2d'); face.insertBefore(c, face.querySelector('.tag')); face.insertBefore(b, c); face.insertBefore(a, b)
  let kind = '', draw = null, raf = 0, last = 0, own = ids, k = ''
  const loop = (t) => {
    raf = 0; if (!c.isConnected || !draw) return; const w = c.clientWidth, hh = c.clientHeight; if (!w) { raf = requestAnimationFrame(loop); return }
    const q = Math.min(devicePixelRatio || 1, 1.5); if (c.width !== Math.round(w * q)) { c.width = Math.round(w * q); c.height = Math.round(hh * q) }
    const dt = Math.min(0.05, (t - last) / 1000 || 0.016); last = t; x.setTransform(q, 0, 0, q, 0, 0); x.clearRect(0, 0, w, hh); if (CALM.matches) for (let i = 0; i < 40; i++) { if (i < 39) { x.clearRect(0, 0, w, hh) } draw(x, w, hh, 0.03, i * 0.03) } else { draw(x, w, hh, dt, t / 1000); raf = requestAnimationFrame(loop) }
  }
  const wear = (l) => {
    const n = l.map((i) => DROP[i]).filter(Boolean).sort((p, q) => (q === 'rain') - (p === 'rain'))[0] || '', id = l.join(); if (id === k) return; k = id
    if (n !== kind) { kind = n; draw = n ? AIR[n]() : null; c.style.opacity = n ? 1 : 0; if (n && !raf) { last = performance.now(); raf = requestAnimationFrame(loop) } }
    const t = l.map((i) => TONE[i]).filter(Boolean), pic = face.querySelector(':scope>img,:scope>video'); if (pic) pic.style.filter = t.map((y) => y[0]).slice(-2).join(' ') || ''
    ;[a, b].forEach((e, i) => { const y = t.slice(-2)[i]; e.style.opacity = y ? 1 : 0; if (y) { e.style.background = y[1]; e.style.mixBlendMode = y[2] } })
  }
  mon.sky = { set: (l) => { own = l; wear(l) }, try: (i) => wear(i ? [...own.filter((o) => o.split('.')[1] !== i.split('.')[1]), i] : own) }
  const on = (e) => { if (!mon.isConnected) return document.removeEventListener('yy-try', on); if (!e.detail || TONE[e.detail] || DROP[e.detail]) mon.sky.try(e.detail) }; document.addEventListener('yy-try', on); wear(ids); return mon
}
