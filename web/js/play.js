// 全站通用的播放条，主站和工作台共用这一份（和 pop.js 一个思路）。
// 页面里照常写 <video controls> 和 <audio controls>，这里只接管“播放条的样子”：
// 各家浏览器自带的那条长得都不一样，和黑白灰的界面也不是一套。播放、暂停、拖动、音量、全屏仍然作用在原来那个元素上。
if (!window.__yyPlay) {
  window.__yyPlay = true
  const CSS = `
:host{all:initial;position:absolute;display:block;pointer-events:none;overflow:hidden;border-radius:inherit;color:#fff;font:13px/1 "YY Sign","Noto Sans SC","PingFang SC","Microsoft YaHei","Noto Sans CJK SC",system-ui,sans-serif;-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale;z-index:2;contain:layout style}
:host([audio]){position:static;display:flex;align-items:center;pointer-events:auto;overflow:visible;height:40px;min-width:180px;max-width:100%;border-radius:10px;background:#1a1a1a;box-shadow:inset 0 0 0 1px #ffffff12;contain:none}
*{box-sizing:border-box}
button{all:unset;display:grid;place-items:center;flex:none;width:36px;height:36px;border-radius:8px;cursor:pointer;color:#fff;-webkit-tap-highlight-color:transparent;transition:background .15s,scale .12s}
button:hover{background:#ffffff1f}button:active{scale:.94}
button:focus-visible{outline:2px solid #fff;outline-offset:-2px}
svg{display:block}
.shade{position:absolute;inset:auto 0 0;height:96px;background:linear-gradient(#0000,#000000a6);opacity:0;transition:opacity .22s}
.bar{position:absolute;inset:auto 0 0;display:flex;align-items:center;gap:2px;padding:0 8px 6px;pointer-events:auto;opacity:0;translate:0 6px;transition:opacity .22s,translate .22s cubic-bezier(.2,.8,.2,1)}
:host([audio]) .bar{position:static;flex:1;min-width:0;padding:0 4px;opacity:1;translate:none}
:host([on]) .bar,:host([on]) .shade{opacity:1;translate:none}
.time{flex:none;padding:0 8px 0 4px;color:#ffffffd9;font-variant-numeric:tabular-nums;white-space:nowrap;user-select:none}
.time i{font-style:normal;color:#ffffff80}
.seek{position:relative;flex:1;min-width:32px;height:36px;cursor:pointer;touch-action:none;outline:0}
.seek::before{content:"";position:absolute;inset:50% 0 auto;height:3px;margin-top:-1.5px;border-radius:3px;background:#ffffff38;transition:height .15s,margin .15s}
.seek .got,.seek .now{position:absolute;left:0;top:50%;height:3px;margin-top:-1.5px;border-radius:3px;transition:height .15s,margin .15s;pointer-events:none}
.seek .got{background:#ffffff40}.seek .now{background:#fff}
.seek .dot{position:absolute;top:50%;width:12px;height:12px;margin:-6px 0 0 -6px;border-radius:50%;background:#fff;scale:0;transition:scale .15s;pointer-events:none}
.seek:hover::before,.seek:hover .got,.seek:hover .now,.seek.drag::before,.seek.drag .got,.seek.drag .now,.seek:focus-visible::before,.seek:focus-visible .got,.seek:focus-visible .now{height:5px;margin-top:-2.5px}
.seek:hover .dot,.seek.drag .dot,.seek:focus-visible .dot{scale:1}
.seek:focus-visible .dot{box-shadow:0 0 0 3px #ffffff59}
.vol{display:flex;align-items:center;flex:none}
.vol .seek{flex:none;width:0;min-width:0;opacity:0;transition:width .2s,opacity .2s,margin .2s}
.vol:hover .seek,.vol:focus-within .seek,.vol .seek.drag{width:56px;opacity:1;margin-right:8px}
.big{position:absolute;left:50%;top:50%;width:64px;height:64px;margin:-32px 0 0 -32px;border-radius:50%;background:#000000a6;-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);pointer-events:auto;opacity:0;scale:.9;visibility:hidden;transition:opacity .2s,scale .2s cubic-bezier(.2,.8,.2,1),visibility .2s,background .15s}
.big:hover{background:#000000d9}
:host([idle]) .big{opacity:1;scale:1;visibility:visible}
.spin{position:absolute;left:50%;top:50%;width:36px;height:36px;margin:-18px 0 0 -18px;border-radius:50%;border:2px solid #ffffff33;border-top-color:#fff;opacity:0;animation:spin .8s linear infinite;animation-play-state:paused}
:host([wait]) .spin{opacity:1;animation-play-state:running}:host([wait]) .big{opacity:0;visibility:hidden}
@keyframes spin{to{rotate:360deg}}
.bad{position:absolute;inset:0;display:none;place-items:center;padding:16px;background:#000000b3;color:#ffffffb3;font-size:14px;line-height:1.5;text-align:center}
:host([bad]) .bad{display:grid}:host([bad]) .bar,:host([bad]) .shade,:host([bad]) .big{display:none}
:host([audio]) .shade,:host([audio]) .big,:host([audio]) .spin,:host([audio]) .full{display:none}
:host([audio][bad]) .bad{position:static;display:block;flex:1;padding:0 14px;background:none;font-size:13px;text-align:left}
:host([small]) .vol,:host([small]) .time i{display:none}
:host([tiny]) .bar,:host([tiny]) .shade{display:none}
:host([tiny]) .big{width:40px;height:40px;margin:-20px 0 0 -20px}:host([tiny]) .big svg{width:18px;height:18px}
:host([flat]){border-radius:0}:host([flat]) button{border-radius:4px}:host([flat]) .now{background:var(--gel,#fff)}:host([flat]) .dot{border-radius:3px;width:6px;height:16px;margin:-8px 0 0 -3px}
:host([flat]) .big{border-radius:6px;background:#0b0b0b;-webkit-backdrop-filter:none;backdrop-filter:none}:host([flat]) .big:hover{background:#fff;color:#000}
:host([flat][small]:not([audio])) :is(.big,.full,.vol,.shade){display:none}:host([flat][small]:not([audio])) .bar{display:block;inset:0;padding:0;opacity:1;translate:none;pointer-events:none}
:host([flat][small]:not([audio])) .pp{position:absolute;left:0;bottom:0;width:46px;height:44px;border-radius:0 6px 0 0;background:#0b0b0b;pointer-events:auto}:host([flat][small]:not([audio])) .pp:hover{background:#fff;color:#000}:host([flat][small]:not([audio])) .pp:active{scale:none}
:host([flat][small]:not([audio])) .time{position:absolute;right:0;bottom:0;padding:7px 11px 9px;border-radius:6px 0 0;background:#0b0b0bd1;color:#fff;font-size:14px;font-weight:600}:host([flat][small]) .time i{display:inline;color:inherit}:host([flat][small]) .time s{display:none}:host([flat][small][idle]) .time b,:host([flat][small]:not([idle])) .time i{display:none}
:host([flat][small]:not([audio])) .seek.main{position:absolute;left:46px;right:0;bottom:0;height:14px;pointer-events:auto}:host([flat][small]:not([audio])) .seek.main::before{display:none}:host([flat][small]:not([audio])) .seek :is(.got,.now){top:auto;bottom:0;margin:0;height:4px;border-radius:0}:host([flat][small]) .got{display:none}:host([flat][small]:not([audio])) .seek .dot{display:none}
:host([flat][tiny]) .time{display:none}
:host([audio][flat]){height:52px;border-radius:6px;background:#242424;box-shadow:none;overflow:hidden}:host([audio][flat]) .bar{align-self:stretch;align-items:stretch;padding:0 6px 0 0;gap:6px}:host([audio][flat]) .pp{width:52px;height:auto;border-radius:0;background:var(--gel,#fff);color:#0b0b0b}:host([audio][flat]) .pp:hover{background:#fff}:host([audio][flat]) :is(.time,.vol,.seek){align-self:center}:host([audio][flat]) .time{padding-left:8px;font-size:14px}
@media(pointer:coarse){button{width:40px;height:40px}.vol .seek{display:none}}
@media(prefers-reduced-motion:reduce){*,.bar{transition:none!important}.spin{animation-duration:1.6s}}`
  const ICON = {
    play: '<path d="M7 4.6v14.8L19.4 12z" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>',
    pause: '<path d="M8.2 5v14M15.8 5v14" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"/>',
    sound: '<path d="M4 9.4h3.4L12 5.6v12.8l-4.6-3.8H4z" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M15.6 9.2a4 4 0 0 1 0 5.6M18.2 6.6a7.6 7.6 0 0 1 0 10.8" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
    mute: '<path d="M4 9.4h3.4L12 5.6v12.8l-4.6-3.8H4z" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M15.8 9.6l4.8 4.8M20.6 9.6l-4.8 4.8" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
    full: '<path d="M4.6 9.4V4.6h4.8M14.6 4.6h4.8v4.8M19.4 14.6v4.8h-4.8M9.4 19.4H4.6v-4.8" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
  }
  const svg = (k, s = 20) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" aria-hidden="true">${ICON[k]}</svg>`
  const clock = (t) => { if (!isFinite(t) || t < 0) return '–:––'; t = Math.floor(t); const m = Math.floor(t / 60), s = String(t % 60).padStart(2, '0'); return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${s}` : `${m}:${s}` }
  const hosts = new WeakMap()
  let ours = null // 全屏时暂时交还给浏览器自带的播放条

  /** 一条能拖的线：进度和音量都用它 */
  function slider(el, read, write, label) {
    const now = el.querySelector('.now'), dot = el.querySelector('.dot')
    el.tabIndex = 0; el.setAttribute('role', 'slider'); el.setAttribute('aria-label', label); el.setAttribute('aria-valuemin', '0'); el.setAttribute('aria-valuemax', '100')
    const paint = () => { const v = Math.max(0, Math.min(1, read() || 0)); now.style.width = dot.style.left = `${v * 100}%`; el.setAttribute('aria-valuenow', String(Math.round(v * 100))) }
    const at = (e) => { const r = el.getBoundingClientRect(); return r.width ? Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) : 0 }
    el.addEventListener('pointerdown', (e) => { if (e.button) return; e.preventDefault(); el.setPointerCapture(e.pointerId); el.classList.add('drag'); write(at(e)); paint() })
    el.addEventListener('pointermove', (e) => { if (el.classList.contains('drag')) { write(at(e)); paint() } })
    const up = () => el.classList.remove('drag'); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('lostpointercapture', up)
    el.addEventListener('keydown', (e) => { const d = { ArrowRight: .05, ArrowUp: .05, ArrowLeft: -.05, ArrowDown: -.05, PageUp: .2, PageDown: -.2 }[e.key]; if (e.key === 'Home') write(0); else if (e.key === 'End') write(1); else if (d) write(Math.max(0, Math.min(1, (read() || 0) + d))); else return; e.preventDefault(); e.stopPropagation(); paint() })
    return paint
  }

  function adopt(m) {
    if (hosts.has(m) || !m.isConnected) return
    const audio = m.tagName === 'AUDIO', wide = audio && m.offsetWidth ? (m.parentElement && m.offsetWidth >= m.parentElement.clientWidth * .9 ? '100%' : `${m.offsetWidth}px`) : ''
    m.controls = false
    const host = document.createElement('yy-play'), root = host.attachShadow({ mode: 'open' })
    if (audio) { host.setAttribute('audio', ''); if (wide) host.style.width = wide }
    const flat = !!m.closest('dialog,.modal,.shot-pop,.gen-dialog,.ready-card,[role=dialog]'); host.toggleAttribute('flat', flat) // 弹窗里用平的那一种
    root.innerHTML = `<style>${CSS}</style><div class="shade"></div><div class="spin"></div><button class="big" type="button" aria-label="播放" tabindex="-1">${svg('play', 28)}</button>
<div class="bar"><button class="pp" type="button" aria-label="播放">${svg('play')}</button><span class="time"><b style="font-weight:400">0:00</b><i><s style="text-decoration:none"> / </s><u style="text-decoration:none">–:––</u></i></span>
<div class="seek main"><span class="got"></span><span class="now"></span><span class="dot"></span></div>
<span class="vol"><button class="mu" type="button" aria-label="静音">${svg('sound')}</button><div class="seek"><span class="now"></span><span class="dot"></span></div></span>
<button class="full" type="button" aria-label="全屏">${svg('full')}</button></div><div class="bad">播放不了，文件可能已经不在或格式不支持。</div>`
    const $ = (s) => root.querySelector(s), pp = $('.pp'), big = $('.big'), mu = $('.mu'), cur = $('.time b'), all = $('.time u'), got = $('.got')
    const dur = () => (isFinite(m.duration) ? m.duration : 0)
    const seek = slider($('.seek.main'), () => (dur() ? m.currentTime / dur() : 0), (v) => { if (dur()) m.currentTime = v * dur() }, '进度')
    const vol = slider($('.vol .seek'), () => (m.muted ? 0 : m.volume), (v) => { m.volume = v; m.muted = v === 0 }, '音量')
    let timer = 0
    const wake = (stay) => { host.setAttribute('on', ''); clearTimeout(timer); if (!stay && !audio && !m.paused) timer = setTimeout(() => { if (!m.paused && !root.querySelector('.drag') && !root.activeElement) host.removeAttribute('on') }, 2400) }
    const state = () => {
      const p = m.paused || m.ended
      pp.innerHTML = svg(p ? 'play' : 'pause'); pp.setAttribute('aria-label', p ? '播放' : '暂停')
      host.toggleAttribute('idle', p && !audio); if (p) wake(true); else wake()
    }
    const tick = () => { cur.textContent = clock(m.currentTime); all.textContent = clock(dur() || +m.dataset.ms / 1000 || NaN) /* 还没取来的，用页面写好的那个长度 */; seek(); const b = m.buffered; got.style.width = dur() && b.length ? `${Math.min(100, (b.end(b.length - 1) / dur()) * 100)}%` : '0' }
    const loud = () => { const off = m.muted || m.volume === 0; mu.innerHTML = svg(off ? 'mute' : 'sound'); mu.setAttribute('aria-label', off ? '打开声音' : '静音'); vol() }
    const toggle = () => { if (m.paused || m.ended) { const r = m.play(); r && r.catch(() => {}) } else m.pause() }
    const full = () => {
      const d = m.ownerDocument
      if (d.fullscreenElement || d.webkitFullscreenElement) return void (d.exitFullscreen || d.webkitExitFullscreen).call(d)
      // 全屏时把浏览器自带的那条请回来：只放大视频这一块，不把整张卡片一起放大
      ours = m; m.controls = true
      const go = m.requestFullscreen || m.webkitRequestFullscreen || m.webkitEnterFullscreen
      try { const r = go && go.call(m); r && r.catch && r.catch(() => { m.controls = false; ours = null }) } catch { m.controls = false; ours = null }
    }
    pp.onclick = big.onclick = (e) => { e.stopPropagation(); toggle() }
    mu.onclick = (e) => { e.stopPropagation(); m.muted = !(m.muted || m.volume === 0); if (!m.muted && m.volume === 0) m.volume = .6 }
    $('.full').onclick = (e) => { e.stopPropagation(); full() }
    // 条上的点按不往外传：外面的卡片、弹窗不该因为拖了一下进度就跟着动
    for (const t of ['click', 'dblclick', 'pointerdown', 'mousedown', 'touchstart']) $('.bar').addEventListener(t, (e) => e.stopPropagation())
    const on = (t, f) => m.addEventListener(t, f)
    for (const t of ['play', 'pause', 'ended', 'emptied']) on(t, state)
    if (flat) on('play', () => { if (!m.muted) for (const x of m.closest('dialog,[role=dialog],.modal')?.querySelectorAll('video,audio') || []) if (x !== m && !x.paused && !x.muted) x.pause() })
    for (const t of ['timeupdate', 'durationchange', 'loadedmetadata', 'progress', 'seeked', 'emptied']) on(t, tick)
    on('volumechange', loud)
    for (const t of ['waiting', 'seeking']) on(t, () => { if (!m.paused) host.setAttribute('wait', '') })
    for (const t of ['playing', 'canplay', 'seeked', 'pause', 'error', 'emptied']) on(t, () => host.removeAttribute('wait'))
    on('error', () => { if (m.error && (m.currentSrc || m.src)) host.setAttribute('bad', '') })
    for (const t of ['loadstart', 'loadeddata']) on(t, () => host.removeAttribute('bad'))
    if (!audio) {
      on('click', (e) => { if (e.defaultPrevented) return; toggle() })
      on('dblclick', full)
      for (const t of ['pointermove', 'pointerdown']) { on(t, () => wake()); $('.bar').addEventListener(t, () => wake()) }
      on('pointerleave', () => { if (!m.paused) { clearTimeout(timer); timer = setTimeout(() => { if (!m.paused && !root.querySelector('.drag')) host.removeAttribute('on') }, 500) } })
      if (!m.hasAttribute('tabindex')) m.tabIndex = 0
      on('keydown', (e) => {
        if (e.ctrlKey || e.metaKey || e.altKey) return
        const k = e.key.toLowerCase()
        if (k === ' ' || k === 'k') toggle(); else if (k === 'arrowright') m.currentTime = Math.min(dur(), m.currentTime + 5); else if (k === 'arrowleft') m.currentTime = Math.max(0, m.currentTime - 5)
        else if (k === 'm') m.muted = !m.muted; else if (k === 'f') full(); else return
        e.preventDefault(); wake()
      })
      // 盖在画面上的那一层要一直和画面一样大、在同一个位置
      // 位置按“画面在它外面那一层里的偏移”来定：外面那一层得是定位过的，偏移和绝对定位才是同一个原点
      // （卡片带倾斜等变形时，不这样做播放条会整个错位）
      const fit = () => { if (!m.isConnected) return; const up = m.parentElement; if (up && up !== host._up) { host._up = up; if (getComputedStyle(up).position === 'static') up.style.position = 'relative' } const w = m.offsetWidth, hh = m.offsetHeight; host.style.cssText = `left:${m.offsetLeft}px;top:${m.offsetTop}px;width:${w}px;height:${hh}px;border-radius:${getComputedStyle(m).borderRadius}`; host.toggleAttribute('small', w < (flat ? 340 : 300)); host.toggleAttribute('tiny', w < (flat ? 170 : 230)); host.style.display = w < 110 || hh < 70 ? 'none' : '' }
      const ro = new ResizeObserver(fit); ro.observe(m); if (m.parentElement) ro.observe(m.parentElement); host._ro = ro; host._fit = fit
      m.after(host); fit(); requestAnimationFrame(fit)
    } else m.after(host)
    hosts.set(m, host); state(); tick(); loud()
    if (m.error && (m.currentSrc || m.src)) host.setAttribute('bad', '')
  }
  // 页面重画时原来的元素可能被原样挪到新位置：播放条跟过去
  const settle = (m) => { const h = hosts.get(m); if (h && m.isConnected && (h.parentNode !== m.parentNode || h.previousSibling !== m)) { m.after(h); h._fit?.() } else h?._fit?.() }
  const each = (n, f) => { if (n.nodeType !== 1) return; if (n.matches('video,audio')) f(n); else if (n.firstElementChild) n.querySelectorAll('video,audio').forEach(f) }
  const scan = (root) => root.querySelectorAll('video[controls],audio[controls]').forEach(adopt)
  new MutationObserver((list) => {
    for (const x of list) {
      if (x.type === 'attributes') { const m = x.target; if (m.controls && m !== ours && /^(VIDEO|AUDIO)$/.test(m.tagName)) { if (hosts.has(m)) m.controls = false; else adopt(m) } continue }
      // 只把视频自己拿走的，播放条成了孤儿，收掉；连同外面一整块拿走的，播放条本来就跟着，不用管（那一块之后可能原样放回来）
      x.removedNodes.forEach((n) => { if (n.nodeType === 1 && n.matches('video,audio') && !n.isConnected) hosts.get(n)?.remove() })
      x.addedNodes.forEach((n) => each(n, (m) => { if (m.controls && m !== ours) adopt(m); else settle(m) }))
    }
  }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['controls'] })
  for (const t of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(t, () => { if (ours && !(document.fullscreenElement || document.webkitFullscreenElement)) { ours.controls = false; ours = null } })
  scan(document)
}
