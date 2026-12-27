// 纵深和光：画面卡片朝指针微微倾斜，画面在框里有一点视差，光跟着指针走；大画面把自己的光洒到四周，脚下留一层虚化的倒影。
// 主站和工作室共用这一份（工作室由 pop.js 带进来）。触屏设备和“减少动态效果”时卡片不动，环境光照常。
const FINE = matchMedia('(hover:hover) and (pointer:fine)'), CALM = matchMedia('(prefers-reduced-motion:reduce)')
const live = () => FINE.matches && !CALM.matches
const clamp = (v) => Math.min(1, Math.max(0, v))

// ---------- 卡片：倾斜、视差、光 ----------
// tilt：整张卡片是一幅画面，可以整体倾斜；glint：卡片里还有输入框和按钮，只让画面那一块有视差和光，免得按钮跟着晃
const TILT = '.ticket,.lvscreen,.pick.poster,.pick.mine,.pick.blank,.start-tile,.anime-style,.shelf-tile,.lib-tile,.look-posters .wf-card'
const GLINT = '.pick.film>button:first-child,.proj-card-cover,.pk-castcard-face'
let el = null, tx = 0.5, ty = 0.5, x = 0.5, y = 0.5, raf = 0
const put = () => { el.style.setProperty('--px', x.toFixed(3)); el.style.setProperty('--py', y.toFixed(3)) }
const tick = () => { raf = 0; if (!el) return; if (!el.isConnected) return void (el = null); x += (tx - x) * 0.2; y += (ty - y) * 0.2; put(); if (Math.abs(tx - x) + Math.abs(ty - y) > 0.002) raf = requestAnimationFrame(tick) }
function leave() { if (!el) return; el.classList.remove('lit'); for (const k of ['--px', '--py', '--tilt']) el.style.removeProperty(k); el = null }
function over(e) {
  if (!live()) return leave()
  const c = e.target.closest?.(`${TILT},${GLINT}`)
  if (c !== el) {
    leave(); if (!c || c.disabled || c.closest('[aria-disabled=true],[inert]')) return
    el = c; x = y = 0.5; const w = c.getBoundingClientRect().width
    // 小卡片倾得多一点才看得出，大画面只要一点点
    c.style.setProperty('--tilt', `${Math.max(1.2, Math.min(6.5, 1400 / w)).toFixed(2)}deg`); put(); c.classList.add('lit')
  }
  if (!el) return
  const b = el.getBoundingClientRect(); tx = clamp((e.clientX - b.left) / b.width); ty = clamp((e.clientY - b.top) / b.height); raf ||= requestAnimationFrame(tick)
}

// ---------- 整幅画面：跟着指针有一点前后景的错位 ----------
// 带 data-depth 的元素得到 --vx、--vy（指针相对它中心的位置，-1 到 1），样式里拿去做视差或倾斜
let roots = [], seen = 0, vx = 0, vy = 0, wx = 0, wy = 0, raf2 = 0
const tick2 = () => {
  raf2 = 0; vx += (wx - vx) * 0.08; vy += (wy - vy) * 0.08
  for (const r of roots) if (r.isConnected) { r.style.setProperty('--vx', vx.toFixed(3)); r.style.setProperty('--vy', vy.toFixed(3)) }
  if (Math.abs(wx - vx) + Math.abs(wy - vy) > 0.002) raf2 = requestAnimationFrame(tick2)
}
function drift(e) {
  if (!live()) return
  const now = performance.now(); if (now - seen > 500 || roots.some((r) => !r.isConnected)) { roots = [...document.querySelectorAll('[data-depth]')]; seen = now }
  if (!roots.length) return
  wx = (e.clientX / innerWidth) * 2 - 1; wy = (e.clientY / innerHeight) * 2 - 1; raf2 ||= requestAnimationFrame(tick2)
}
addEventListener('pointermove', (e) => { over(e); drift(e) }, { passive: true })
document.addEventListener('pointerleave', leave)
addEventListener('blur', leave)
addEventListener('scroll', () => el && !el.matches(':hover') && leave(), { passive: true, capture: true })

// ---------- 大画面的环境光和倒影 ----------
/** 把正在放的画面缩成很小的一块，虚化后铺在画面四周（glow）和脚下（floor）。视频边放边取，图片取一次。
 *  box.light(el, soft) 可以换一个光源；soft 时分十几步慢慢换过去，光不会突然变色 */
export function ambient(box) {
  const cvs = [...box.querySelectorAll('canvas.glow, canvas.floor')]; if (!cvs.length) return box
  let fade = 0
  const draw = (m, alpha = 1) => {
    const w = m.videoWidth || m.naturalWidth, h = m.videoHeight || m.naturalHeight; if (!w || !h) return false
    for (const c of cvs) { const cw = 96, ch = Math.max(8, Math.round((96 * h) / w)); if (c.width !== cw || c.height !== ch) { c.width = cw; c.height = ch } try { const g = c.getContext('2d'); g.globalAlpha = c.dataset.on ? alpha : 1; g.drawImage(m, 0, 0, cw, ch); c.dataset.on = 1 } catch { return false } }
    return true
  }
  box.light = (m, soft) => {
    clearInterval(fade); if (!m) return
    if (!soft) return void (m.tagName === 'IMG' && !m.complete ? m.addEventListener('load', () => draw(m), { once: true }) : draw(m))
    let n = 0; fade = setInterval(() => { if (++n > 16 || !box.isConnected) return clearInterval(fade); draw(m, 0.16) }, 90)
  }
  const m = box.querySelector('.media video, .media img'); if (!m) return box
  if (m.tagName === 'IMG') box.light(m); else {
    let t = 0
    // 视频数据还没到之前，先用它的海报图把光点亮
    if (m.poster) { const im = new Image(); im.onload = () => { if (!cvs[0].dataset.on) draw(im) }; im.src = m.poster }
    const loop = () => { draw(m); t = m.paused || m.ended || !m.isConnected ? 0 : setTimeout(loop, 90) }
    for (const k of ['loadeddata', 'seeked', 'pause']) m.addEventListener(k, () => draw(m))
    m.addEventListener('play', () => { clearTimeout(t); loop() })
    if (m.readyState >= 2) draw(m)
  }
  return box
}
