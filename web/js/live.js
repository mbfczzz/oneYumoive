// 活的画面：一张图背后有一段短片时，图在合适的时候变成正在放的画面。主站和工作室共用（pop.js 带进来）。
// 标法（写在页面上，这里自动接管，后加进来的也认）：
//   <div data-live="/x.mp4">     盒子就是画面（背景图或铺满的图当封面），短片铺满盒子
//   <img data-live="/x.mp4">     图只占盒子的一块，短片盖在图上，跟着图的位置和大小走
//   data-live-on="view"          这是一幅大画面（整屏背景、大海报）：位置不够时先放它
//   data-live-loop               这一段首尾是接好的，直接循环。不写：每一遍放完先化回封面，再从头放，看不到跳
//   data-live-fine               只在有指针的设备上放（片子比较大，手机上不替人花流量）
// 放法：看得见就自己放，不用去碰。同一屏最多同时放 6 段（手机 2 段），多出来的轮着放；指针移到哪张、键盘聚焦到哪张，哪张优先。
// 讲究：图一直在下面，短片真的出了画面才淡入；滚出去就淡出、停下，过一会儿把文件放掉；
//       标签页不在前台、系统或工作室要求减少动态、浏览器开了省流量时都不放；放不出来就一直是图，不留黑块。
if (!window.__yyLive) {
  window.__yyLive = true
  const CALM = matchMedia('(prefers-reduced-motion:reduce)'), FINE = matchMedia('(hover:hover) and (pointer:fine)')
  const quiet = () => CALM.matches || document.documentElement.classList.contains('rm') || navigator.connection?.saveData === true
  const S = new Map()
  const css = document.createElement('style')
  css.textContent = 'video.yy-live{position:absolute;left:0;top:0;width:100%;height:100%;object-fit:cover;opacity:0;transition:opacity .7s cubic-bezier(.2,.7,.2,1);pointer-events:none;border-radius:inherit;background:none}video.yy-live.on{opacity:1}'
  document.head.append(css)

  /** 图只占盒子一块时，短片对齐到图上 */
  const solo = (el) => el.tagName === 'IMG' || el.tagName === 'VIDEO'
  const fit = (st) => { const { el, v } = st; if (!v || !solo(el)) return; Object.assign(v.style, { left: el.offsetLeft + 'px', top: el.offsetTop + 'px', width: el.offsetWidth + 'px', height: el.offsetHeight + 'px', borderRadius: getComputedStyle(el).borderRadius }) }
  /** 真的画出一帧以后才露出来 */
  const show = (st) => { const v = st.v, go = () => { if (st.on && v === st.v) v.classList.add('on') }; if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(go); else requestAnimationFrame(() => requestAnimationFrame(go)) }
  const drop = (st) => { const v = st.v; if (!v) return; st.v = null; v.removeAttribute('src'); try { v.load() } catch {} v.remove() }
  function make(st) {
    const v = st.v = document.createElement('video'); v.className = 'yy-live'; v.muted = v.defaultMuted = true; v.playsInline = true; v.setAttribute('muted', ''); v.setAttribute('playsinline', ''); v.preload = 'auto'; v.loop = st.el.hasAttribute('data-live-loop')
    v.disablePictureInPicture = true; v.disableRemotePlayback = true; v.tabIndex = -1; v.setAttribute('aria-hidden', 'true')
    v.addEventListener('playing', () => show(st))
    v.addEventListener('error', () => { st.bad = true; st.on = false; drop(st) })
    // 不是为循环做的短片：放完先化回封面（封面就是第一帧），再从头放。同屏的位置不够时，放完一遍的先让给还没放的
    v.addEventListener('ended', () => {
      st.last = Date.now(); v.classList.remove('on'); clearTimeout(st.again)
      st.again = setTimeout(() => { if (st.on && v === st.v) { stop(st); rank() } }, 760)
    })
    v.src = st.url
    if (getComputedStyle(st.box).position === 'static') st.box.style.position = 'relative'
    if (solo(st.el)) st.el.after(v); else st.box.prepend(v)
  }
  function start(st) {
    if (st.on || st.bad || quiet() || document.hidden || !st.el.isConnected) return
    st.on = true; st.since = Date.now(); clearTimeout(st.halt); clearTimeout(st.free); if (!st.v) make(st); fit(st)
    const v = st.v; if (v.ended) try { v.currentTime = 0 } catch {}
    v.play().catch(() => { st.on = false })
  }
  function stop(st) {
    if (!st.on) return
    st.on = false; clearTimeout(st.again); const v = st.v; if (!v) return
    v.classList.remove('on'); st.halt = setTimeout(() => { if (!st.on && v === st.v) { v.pause(); try { v.currentTime = 0 } catch {} } }, 720)
    st.free = setTimeout(() => { if (!st.on && v === st.v) drop(st) }, 20000)
  }

  // 看得见的都算上，按“指针在不在上面、是不是大画面、露出多少、离屏幕中间多近”排，前几名放，其余歇着；
  // 位置不够时轮着来：放完一遍的、循环了八秒以上的排到后面
  let due = 0, turn = 0
  const rank = () => {
    clearTimeout(due); clearTimeout(turn); due = 0; const mid = innerHeight / 2, fine = FINE.matches, n = fine ? 6 : 2, now = Date.now(), l = []
    for (const st of S.values()) { if (st.ratio >= (st.big ? .3 : .5) && !st.bad && (fine || !st.fine)) { const r = st.el.getBoundingClientRect(); st.mid = r.top + r.height / 2; l.push(st) } else stop(st) }
    const turns = l.length > n; if (turns) { for (const st of l) if (st.on && st.v?.loop && now - st.since > 8000) st.last = now; turn = setTimeout(rank, 3000) }
    l.sort((a, b) => (b.hot - a.hot) || (b.big - a.big) || (turns ? (a.last || 0) - (b.last || 0) : 0) || (Math.abs(a.mid - mid) - Math.abs(b.mid - mid)))
    l.forEach((st, i) => (i < n ? start(st) : stop(st)))
  }
  const soon = () => { if (!due) due = setTimeout(rank, 140) }
  const io = new IntersectionObserver((list) => { for (const e of list) { const st = S.get(e.target); if (st) { st.ratio = e.intersectionRatio; st.mid = e.boundingClientRect.top + e.boundingClientRect.height / 2 } } soon() }, { threshold: [0, .2, .35, .5, .6, .8, 1] })
  const sized = new ResizeObserver((list) => { for (const e of list) { const st = S.get(e.target); if (st) fit(st) } })
  addEventListener('scroll', soon, { passive: true, capture: true })

  function adopt(el) {
    const url = el.getAttribute('data-live'), had = S.get(el)
    if (had) { if (had.url === url) return; forget(had) }
    if (!url) return
    const st = { el, url, box: solo(el) ? el.parentElement : el, big: el.getAttribute('data-live-on') === 'view', fine: el.hasAttribute('data-live-fine'), hot: false, ratio: 0, mid: 0, on: false, bad: false, v: null }
    if (!st.box) return
    S.set(el, st); io.observe(el); if (solo(el)) sized.observe(el)
    // 指针移上去、键盘聚焦过来：这一张优先（稍停一下才算数，划过一排卡片不会一路抢位置）
    const hit = st.hit = el.closest('a,button,[role=button],[role=radio],.pick,.workflow-card') || st.box
    st.enter = () => { if (!FINE.matches) return; clearTimeout(st.wait); st.wait = setTimeout(() => { st.hot = true; rank() }, 90) }
    st.leave = () => { clearTimeout(st.wait); if (st.hot) { st.hot = false; soon() } }
    st.focus = () => { if (FINE.matches && hit.matches(':focus-visible, :has(:focus-visible)')) { st.hot = true; rank() } }
    hit.addEventListener('pointerenter', st.enter); hit.addEventListener('pointerleave', st.leave); hit.addEventListener('focusin', st.focus); hit.addEventListener('focusout', st.leave)
  }
  function forget(st) {
    S.delete(st.el); io.unobserve(st.el); sized.unobserve(st.el); for (const k of ['wait', 'halt', 'free', 'again']) clearTimeout(st[k]); st.on = false; drop(st)
    if (st.hit) { st.hit.removeEventListener('pointerenter', st.enter); st.hit.removeEventListener('pointerleave', st.leave); st.hit.removeEventListener('focusin', st.focus); st.hit.removeEventListener('focusout', st.leave) }
  }
  const scan = (root) => { if (root.nodeType !== 1) return; if (root.hasAttribute('data-live')) adopt(root); for (const e of root.querySelectorAll('[data-live]')) adopt(e) }
  let sweep = 0
  new MutationObserver((list) => {
    let gone = false
    for (const m of list) { if (m.type === 'attributes') adopt(m.target); else { m.addedNodes.forEach(scan); if (m.removedNodes.length) gone = true } }
    // 页面换掉了一块：不在页面上的就放手（稍等一下，挪位置的不算）
    if (gone && S.size && !sweep) sweep = setTimeout(() => { sweep = 0; for (const st of [...S.values()]) if (!st.el.isConnected) forget(st) }, 300)
  }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-live'] })
  scan(document.documentElement)
  const hush = () => { if (document.hidden || quiet()) { clearTimeout(turn); for (const st of S.values()) stop(st) } else soon() }
  document.addEventListener('visibilitychange', hush); CALM.addEventListener('change', hush); FINE.addEventListener('change', hush)
}
