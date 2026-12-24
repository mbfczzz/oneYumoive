// 全站通用的下拉列表和悬停提示，主站和工作台共用这一份。
// 页面里照常写 <select> 和 title，这里只接管“展开后的样子”：选中以后仍由原来的 <select> 发出 input 和 change。
// 手机和平板保留系统自带的选择器，手指操作更顺手。
import './depth.js' // 卡片的纵深和光也跟着这一份走，主站和工作台都有
import './play.js' // 视频、音频的播放条也是
import './live.js' // 图背后有短片时让它活起来，也是
if (!window.__yyPop) {
  window.__yyPop = true
  const CSS = `
:host{all:initial;position:fixed;inset:auto;margin:0;padding:0;border:0;background:none;overflow:visible;color:#fff;font:15px/1.5 "YY Sign","Noto Sans SC","PingFang SC","Microsoft YaHei","Noto Sans CJK SC",system-ui,sans-serif;-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale}
*{box-sizing:border-box}
.p{display:flex;flex-direction:column;max-height:inherit;border-radius:12px;background:#1c1c1c;box-shadow:0 0 0 1px #ffffff14,0 24px 60px -12px #000;overflow:hidden;transform-origin:top;animation:in .16s cubic-bezier(.2,.9,.25,1)}
.up .p{transform-origin:bottom}
@keyframes in{from{opacity:0;transform:scale(.97) translateY(-4px)}}
.up .p{animation-name:inup}@keyframes inup{from{opacity:0;transform:scale(.97) translateY(4px)}}
.q{display:flex;align-items:center;gap:10px;padding:0 15px;height:46px;border-bottom:1px solid #ffffff12;color:#8a8a8a;flex:none}
.q input{all:unset;flex:1;min-width:0;color:#fff;font:inherit}.q input::placeholder{color:#7a7a7a}
.l{overflow:auto;padding:6px;outline:0;scrollbar-width:thin;scrollbar-color:#444 transparent;overscroll-behavior:contain}
.g{padding:12px 11px 5px;font-size:13px;color:#8a8a8a}.g:first-child{padding-top:6px}
.o{display:flex;align-items:center;gap:12px;min-height:38px;padding:7px 11px;border-radius:8px;color:#d6d6d6;cursor:pointer;user-select:none}
.o span:first-child{min-width:0;overflow-wrap:anywhere}.o small{margin-left:auto;padding-left:14px;font-size:13px;color:#8a8a8a;white-space:nowrap}
.o svg{flex:none;margin-left:auto;color:#fff;visibility:hidden}.o small+svg{margin-left:0}
.o.a{background:#ffffff14;color:#fff}.o.s{color:#fff}.o.s svg{visibility:visible}.o.d{color:#666;cursor:default}
.n{padding:18px 12px;color:#8a8a8a;text-align:center}
@media(prefers-reduced-motion:reduce){.p{animation:none}}`
  const el = (t, c, text) => { const e = document.createElement(t); if (c) e.className = c; if (text != null) e.textContent = text; return e }
  const svg = (d, s) => { const e = el('span'); e.innerHTML = `<svg viewBox="0 0 16 16" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`; return e.firstChild }
  const touch = matchMedia('(pointer:coarse)')
  const mine = (e) => e.target?.closest?.('select:not([multiple])')
  let now = null

  function close(back = true) {
    const o = now; if (!o) return
    now = null; clearInterval(o.t); o.host.remove(); o.sel.removeAttribute('data-open')
    if (back && o.sel.isConnected) o.sel.focus({ preventScroll: true })
  }
  function place() {
    const { sel, host, box } = now, r = sel.getBoundingClientRect(), W = innerWidth, H = innerHeight
    if (r.bottom < 0 || r.top > H || !r.width) return close(false)
    const below = H - r.bottom - 14, above = r.top - 14, up = below < Math.min(260, box.scrollHeight) && above > below
    host.style.maxHeight = `${Math.min(380, up ? above : below)}px`; box.parentNode.className = up ? 'up' : ''
    host.style.minWidth = `${Math.max(r.width, 168)}px`; host.style.maxWidth = `${Math.min(440, W - 16)}px`
    const w = host.offsetWidth
    host.style.left = `${Math.max(8, Math.min(r.left + w > W - 8 ? r.right - w : r.left, W - w - 8))}px`
    host.style.top = up ? 'auto' : `${r.bottom + 6}px`; host.style.bottom = up ? `${H - r.top + 6}px` : 'auto'
  }
  function aim(i, scroll = true) {
    const o = now; o.rows.forEach((r, k) => r.e.classList.toggle('a', k === i)); o.at = i
    const e = o.rows[i]?.e; o.list.setAttribute('aria-activedescendant', e?.id || ''); o.find?.setAttribute('aria-activedescendant', e?.id || '')
    if (scroll) e?.scrollIntoView({ block: 'nearest' })
  }
  function pick(i) {
    const o = now, r = o.rows[i]; if (!r || r.off) return
    const { sel } = o, changed = sel.selectedIndex !== r.i
    close()
    if (changed) { sel.selectedIndex = r.i; for (const t of ['input', 'change']) sel.dispatchEvent(new Event(t, { bubbles: true })) }
  }
  function fill(q = '') {
    const o = now, { sel, list } = o, words = q.trim().toLowerCase(); list.replaceChildren(); o.rows = []; let group = null
    for (const x of sel.options) {
      const text = x.label.trim(); if (x.hidden || (!text && !x.value)) continue
      if (words && !text.toLowerCase().includes(words)) continue
      const g = x.parentNode.tagName === 'OPTGROUP' ? x.parentNode : null
      if (g && g !== group) list.append(el('div', 'g', g.label)); group = g
      const off = x.disabled || !!g?.disabled, k = o.rows.length, cut = /^\d+ · /.test(text) ? -1 : text.indexOf(' · ')
      const e = el('div', `o${x.index === sel.selectedIndex ? ' s' : ''}${off ? ' d' : ''}`)
      e.id = `o${k}`; e.setAttribute('role', 'option'); e.setAttribute('aria-selected', x.index === sel.selectedIndex); if (off) e.setAttribute('aria-disabled', 'true')
      e.append(el('span', '', cut > 0 ? text.slice(0, cut) : text)); if (cut > 0) e.append(el('small', '', text.slice(cut + 3)))
      e.append(svg('M3.4 8.5l3 3 6.2-7', 16))
      e.addEventListener('pointermove', () => now?.at !== k && !off && aim(k, false)); e.addEventListener('click', () => pick(k))
      o.rows.push({ e, i: x.index, off }); list.append(e)
    }
    if (!o.rows.length) list.append(el('div', 'n', words ? '没有匹配的选项' : '还没有可选的内容'))
    const s = o.rows.findIndex((r) => r.i === sel.selectedIndex && !words); aim(s >= 0 ? s : o.rows.findIndex((r) => !r.off))
  }
  function open(sel) {
    if (now) { const same = now.sel === sel; close(); if (same) return }
    if (sel.disabled || sel.closest('fieldset:disabled')) return
    hide()
    const host = el('yy-pop'), root = host.attachShadow({ mode: 'open' }), wrap = el('div'), box = el('div', 'p'), list = el('div', 'l')
    host.setAttribute('popover', 'manual'); root.append(el('style', '', CSS), wrap); wrap.style.cssText = 'display:flex;flex-direction:column;max-height:inherit'; wrap.append(box)
    list.setAttribute('role', 'listbox'); list.tabIndex = -1; list.setAttribute('aria-label', sel.getAttribute('aria-label') || sel.labels?.[0]?.textContent.trim().slice(0, 40) || '选项')
    now = { sel, host, box, list, rows: [], at: -1 }
    if (sel.options.length > 12) {
      const q = el('div', 'q'), f = now.find = el('input'); f.placeholder = '搜索'; f.setAttribute('aria-label', '搜索选项'); f.setAttribute('role', 'combobox'); f.setAttribute('aria-expanded', 'true')
      f.addEventListener('input', () => { fill(f.value); place() }); q.append(svg('M7 12A5 5 0 107 2a5 5 0 000 10zM10.6 10.6L14 14', 15), f); box.append(q)
    }
    box.append(list); sel.parentNode.append(host); host.showPopover(); sel.setAttribute('data-open', '')
    // 列表可能放在 <label> 里：点它不该再触发一次原控件
    host.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation() })
    fill(); place(); if (!now) return
    aim(now.at); (now.find || list).focus({ preventScroll: true })
    now.t = setInterval(() => { if (now && (!now.sel.isConnected || !now.host.isConnected)) close(false) }, 300)
  }
  addEventListener('mousedown', (e) => {
    if (now && e.composedPath().includes(now.host)) return
    const s = mine(e)
    if (now && now.sel !== s) close(false)
    if (!s || e.button || touch.matches || s.size > 1) return
    e.preventDefault(); open(s)
  }, true)
  addEventListener('keydown', (e) => {
    if (e.isComposing) return
    if (!now) { const s = mine(e); if (s && s.size <= 1 && [' ', 'Enter', 'ArrowDown', 'ArrowUp'].includes(e.key) && !e.ctrlKey && !e.metaKey) { e.preventDefault(); e.stopImmediatePropagation(); open(s) } return }
    if (!e.composedPath().includes(now.host)) return
    e.stopImmediatePropagation()
    const n = now.rows.length, step = (d) => { let i = now.at; for (let k = 0; k < n; k++) { i = (i + d + n) % n; if (!now.rows[i].off) return aim(i) } }
    const act = { ArrowDown: () => step(1), ArrowUp: () => step(-1), PageDown: () => aim(Math.min(n - 1, now.at + 8)), PageUp: () => aim(Math.max(0, now.at - 8)), Enter: () => pick(now.at), Escape: () => close(), Tab: () => close() }[e.key]
    if (act) { e.preventDefault(); return act() }
    if (now.find) return
    if (e.key === ' ') { e.preventDefault(); return pick(now.at) }
    if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); return aim(e.key === 'Home' ? 0 : n - 1) }
    if (e.key.length === 1) { const k = e.key.toLowerCase(), i = now.rows.findIndex((r, j) => j > now.at && r.e.textContent.trim().toLowerCase().startsWith(k)), j = i >= 0 ? i : now.rows.findIndex((r) => r.e.textContent.trim().toLowerCase().startsWith(k)); if (j >= 0) aim(j) }
  }, true)
  addEventListener('scroll', (e) => now && !e.composedPath().includes(now.host) && place(), true)
  addEventListener('resize', () => now && place())
  addEventListener('blur', () => now && document.activeElement?.tagName === 'IFRAME' && close(false))

  // ---------- 悬停提示 ----------
  const TIP = `:host{all:initial;position:fixed;inset:auto;margin:0;padding:0;border:0;background:none;pointer-events:none;overflow:visible}div{max-width:280px;padding:7px 11px;border-radius:8px;background:#2c2c2c;-webkit-font-smoothing:antialiased;box-shadow:0 0 0 1px #ffffff17,0 10px 28px -8px #000;color:#f2f2f2;font:13px/1.5 "YY Sign","Noto Sans SC","PingFang SC","Microsoft YaHei","Noto Sans CJK SC",system-ui,sans-serif;white-space:pre-line;overflow-wrap:anywhere;animation:in .12s ease-out}@keyframes in{from{opacity:0;transform:translateY(3px)}}@media(prefers-reduced-motion:reduce){div{animation:none}}`
  let tip = null, held = null, wait = 0, still = false // 刚点过、鼠标还没动：页面在光标底下换了，不弹提示
  function hide() {
    clearTimeout(wait); tip?.remove(); tip = null
    if (held) { if (!held.e.hasAttribute('title')) held.e.setAttribute('title', held.t); held = null }
  }
  function show(e, t) {
    if (!e.isConnected || !t.trim()) return
    const r = e.getBoundingClientRect(), root = (tip = el('yy-tip')).attachShadow({ mode: 'open' })
    tip.setAttribute('popover', 'manual'); tip.setAttribute('aria-hidden', 'true'); root.append(el('style', '', TIP), el('div', '', t)); document.body.append(tip); tip.showPopover()
    const w = tip.offsetWidth, h = tip.offsetHeight, up = r.bottom + h + 14 > innerHeight
    tip.style.left = `${Math.max(8, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 8))}px`; tip.style.top = `${up ? Math.max(8, r.top - h - 8) : r.bottom + 8}px`
  }
  function over(e, ms) {
    const t = e.target.closest?.('[title]'); if (held && held.e.contains(e.target)) return
    hide(); if (!t || still || touch.matches || /^(IFRAME|OPTION)$/.test(t.tagName) || !(t instanceof HTMLElement)) return
    const text = t.getAttribute('title'); if (!text) return
    held = { e: t, t: text }; t.removeAttribute('title'); wait = setTimeout(() => held?.e === t && show(t, text), ms)
  }
  addEventListener('pointerover', (e) => over(e, 420), true)
  document.documentElement.addEventListener('pointerleave', hide)
  addEventListener('pointermove', (e) => { if (still && (e.movementX || e.movementY)) { still = false; over(e, 420) } }, true)
  addEventListener('pointerdown', () => { still = true; clearTimeout(wait); tip?.remove(); tip = null }, true)
  addEventListener('scroll', hide, true); addEventListener('blur', hide)
}
