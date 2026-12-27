// 放映厅：整部粗剪从头放到尾。画面、配音、配乐、音效和字幕都在，底下是整部片的时间，点哪从哪放
import { G, h, ib, icon, src, find, tc, modal } from './core.js'
import { monitor, strip } from './deck.js'
const D = () => G.p.doc, clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v))
/** 粗剪排成胶片轴的样子：一格就是一段，从它在成片里的那一刻到下一段开始 */
export const clipsOf = (d, dv) => d.timeline.map((x, k) => ({ id: x.id, title: x.title, still: x.asset, tile: true, action: '', start_ms: dv.clips_at[k] || 0, end_ms: dv.clips_at[k + 1] ?? dv.cut_ms }))
/** 音效落在成片的第几毫秒；所在的画面剪掉了就是 -1 */
export const fxAt = (d, dv) => (d.audio.fx || []).map((f) => { const s = find(d.shots, f.shot_id), t = s ? Math.min(s.start_ms + f.at_ms, s.end_ms - 1) : -1, i = s ? d.timeline.findIndex((c) => t - c.start_ms >= c.in_ms && t - c.start_ms < c.out_ms) : -1; return { ...f, at: i < 0 ? -1 : dv.clips_at[i] + t - d.timeline[i].start_ms - d.timeline[i].in_ms } })

/** from：从第几段放起 */
export function preview(dv, from = 0) {
  const d = D(), tl = d.timeline, at = dv.clips_at, total = Math.max(1, dv.cut_ms), a = d.audio, dub = a.source === 'dub', lines = new Map(d.lines.map((l) => [l.id, l])), len = (k) => tl[k].out_ms - tl[k].in_ms
  /** 两个播放器轮着用：这一段放着，下一段先读好，换过去不会黑一下；叠化就是后一个慢慢盖上来 */
  const vs = [0, 1].map(() => h('video', { playsinline: true, preload: 'auto' })), cap = h('p', { class: a.sub_pos === 'top' ? 'top' : '', hidden: true })
  let live = true, on = true, k = -1, w = vs[0], held = 0, z = 1, last = 0, lit = 0, mute = false, head = 0, fade = 0, stuck = 0, tuned = 0
  const au = (id, vol, loop) => { const x = new Audio(src(id)); x.preload = 'auto'; x.volume = clamp(vol); x.loop = !!loop; return x }
  const spots = [...(dub ? dv.subs.filter((s) => lines.get(s.line_id)?.audio).map((s) => ({ t: s.start_ms, x: au(lines.get(s.line_id).audio, 1), talk: 1 })) : []), ...fxAt(d, dv).filter((f) => f.at >= 0).map((f) => ({ t: f.at, x: au(f.asset, f.volume / 100) }))], music = a.music && au(a.music, a.music_volume / 100, true), all = [...spots.map((s) => s.x), music].filter(Boolean)
  const next = (n) => { while (n < tl.length && !tl[n].asset) n++; return n < tl.length ? n : -1 }
  /** 放到这段视频的第几毫秒。还没读到长短的先记着，读到了再去：网慢时连着点几处，算最后点的那一处 */
  const seek = (v, ms) => { v.to = ms; if (!v.readyState) return; v.currentTime = Math.min(ms / 1000, v.duration || 1e9); if (v === w) held = v.duration ? Math.max(0, ms - v.duration * 1000) : 0 }
  const load = (v, n, ms = tl[n].in_ms) => { const s = src(tl[n].asset); v.dataset.k = n; v.classList.toggle('fill', !!tl[n].fill); v.to = ms; if (v.dataset.src === s && v.readyState) return seek(v, ms); v.dataset.src = s; v.onloadedmetadata = () => seek(v, v.to); v.src = s }
  /** 声音全停下；接着放的时候各自从该在的地方起 */
  const hush = () => { for (const x of all) if (!x.paused) x.pause() }
  const over = () => w.duration > 0 && w.currentTime >= w.duration - 0.04 // 视频放完了，停在最后一帧；这时候再叫它放，它会从头来
  const play = (v) => v.play().catch((e) => { if (e.name === 'NotAllowedError') { on = false; paint() } })
  /** 换到第 n 段：读好了的那个播放器顶上来；melt 是叠化的毫秒数 */
  const cut = (n, ms, melt = 0) => {
    const old = w, v = vs.find((x) => x !== w && +x.dataset.k === n) || (k < 0 ? w : vs.find((x) => x !== w)); const ready = +v.dataset.k === n && ms == null; k = n; w = v; held = 0; fade = melt ? performance.now() + melt + 60 : 0; if (!melt && old !== v) old.pause(); if (!ready) load(v, n, ms ?? undefined)
    v.style.transition = 'none'; v.style.zIndex = ++z; v.style.opacity = melt ? 0 : 1; if (melt) { void v.offsetWidth; v.style.transition = `opacity ${melt}ms linear`; v.style.opacity = 1 } if (on) play(v)
    const rest = () => { if (old !== w && old !== v) { old.pause(); const m = next(k + 1); if (m > 0) { old.style.opacity = 0; load(old, m) } } }; melt ? setTimeout(rest, melt + 60) : v.readyState > 1 ? rest() : v.addEventListener('loadeddata', rest, { once: true }); paint()
  }
  const now = () => (k < 0 ? 0 : clamp((at[k] || 0) + w.currentTime * 1000 - tl[k].in_ms + held, 0, total))
  const jump = (t) => { t = clamp(t, 0, total - 60); let n = tl.findLastIndex((x, i) => (at[i] || 0) <= t && x.asset); if (n < 0) n = next(0); const to = clamp(t - (at[n] || 0), 0, len(n) - 40) + tl[n].in_ms; hush(); if (n === k) { seek(w, to); if (on && !over()) play(w) } else cut(n, to); show(t) }
  const flip = (v = !on) => { on = v; if (on) { if (head >= total - 90) jump(0); else if (!over()) play(w) } else { for (const v of vs) v.pause(); hush() } paint() }
  // 控制条：放、停，走到哪，静音，全屏
  const pp = ib('play', '播放', () => flip()), clock = h('b'), name = h('span', { class: 'dim' }), loud = ib('sound', '静音', () => { mute = !mute; for (const x of [...vs, ...all]) x.muted = mute; loud.replaceChildren(icon(mute ? 'mute' : 'sound', 18)); loud.title = mute ? '打开声音' : '静音' }), big = ib('full', '全屏', () => (document.fullscreenElement ? document.exitFullscreen() : room.requestFullscreen?.()))
  const paint = () => { pp.replaceChildren(icon(on ? 'pause' : head >= total - 90 ? 'again' : 'play', 20)); pp.title = on ? '暂停' : '播放'; pp.setAttribute('aria-label', pp.title); room.classList.toggle('off', !on); if (k >= 0) name.textContent = `第 ${k + 1} 段　${tl[k].title}`; [...axis.querySelectorAll('.fr')].forEach((f, i) => f.classList.toggle('in', i === k)) }
  const show = (t) => { head = t; axis.style.setProperty('--at', t / total); clock.firstChild ? (clock.firstChild.textContent = tc(t)) : clock.append(tc(t)); if (axis.classList.contains('roll')) { const x = 14 + (t / total) * lane.offsetWidth, a = axis.scrollLeft, r = axis.clientWidth, was = axis.was ?? x; axis.was = x; if (Math.abs(x - was) > 40 || (was >= a && was <= a + r)) if (x > a + r - 28 || x < a + 14) axis.scrollLeft = x - r * 0.3 } }
  const axis = strip(clipsOf(d, dv), { end: total }), lane = axis.querySelector('.lane'); lane.append(h('b', { class: 'play-at', 'aria-hidden': 'true' }))
  // 点哪从哪放，按住能拖着找；拖的时候先停着，松手接着放
  const slides = (e) => e.pointerType !== 'mouse' && axis.classList.contains('roll'), goto = (m) => { const b = lane.getBoundingClientRect(); jump(clamp((m.clientX - b.left) / b.width) * total) }
  let tap = false; lane.addEventListener('click', (e) => { if (!tap) return; tap = false; goto(e); if (on && head >= total - 90) flip(false); else paint() })
  lane.addEventListener('pointerdown', (e) => {
    if (e.button) return; tap = slides(e); if (tap) return; e.preventDefault(); lane.setPointerCapture(e.pointerId); const was = on; on = false; w.pause()
    const go = goto, up = () => { for (const x of ['pointermove', 'pointerup', 'pointercancel']) lane.removeEventListener(x, x === 'pointermove' ? go : up); flip(was && head < total - 90) }
    go(e); lane.addEventListener('pointermove', go); lane.addEventListener('pointerup', up); lane.addEventListener('pointercancel', up)
  })
  const tick = (ms) => {
    if (!live) return; requestAnimationFrame(tick); const dt = Math.min(200, ms - (last || ms)); last = ms; if (ms > fade) for (const v of vs) if (v !== w && !v.paused) v.pause()
    // 画面还没读到（跳过去了、网慢）：声音也等着，不自顾自往下说
    const wait = k < 0 || w.seeking || w.readyState < (on && !over() ? 3 : 1); if (!wait) stuck = 0; else { stuck ||= ms; if (ms - stuck > 160) hush(); if (k < 0 || w.seeking || w.readyState < 1) return }
    // 视频比留给它的时间短：停在最后一帧，时间照走，和导出来的一样
    const c = tl[k], end = over(); if (end && on) held += dt; const t = now(), go = on && (!w.paused || end) && !(wait && ms - stuck > 160), n = next(k + 1), melt = n > 0 && tl[n].transition === 'dissolve' ? tl[n].overlap_ms || 0 : 0; let talk = false; show(t)
    for (const s of spots) { const m = (s.x.duration || 0) * 1000, y = t >= s.t && (!m || t < s.t + m - 40); if (y && s.talk) talk = true; if (y && go) { const to = Math.max(0, (t - s.t) / 1000); if (s.x.paused) { s.x.currentTime = to; s.x.play().catch(() => {}) } else if (!s.x.seeking && s.x.readyState > 2 && Math.abs(s.x.currentTime - to) > 0.4) s.x.currentTime = to } else if (!s.x.paused) s.x.pause(); s.x.muted = mute }
    const word = dv.subs.find((s) => s.start_ms <= t && t < s.end_ms); cap.hidden = !word; if (word && cap.textContent !== word.text) cap.textContent = word.text
    for (const v of vs) { v.volume = dub && (talk || !a.keep_fx) ? 0 : 1; v.muted = mute }
    if (music) { music.muted = mute; music.volume = Math.min(1, (a.music_volume / 100) * (a.duck && (talk || (!dub && word)) ? 0.35 : 1)); const to = music.duration > 0 ? (t / 1000) % music.duration : 0
      if (go && music.paused) { music.currentTime = to; music.play().catch(() => {}); tuned = ms } else if (!go && !music.paused) music.pause()
      else if (go && !music.seeking && ms - tuned > 1500 && Math.abs(music.currentTime - to) > 0.6 && Math.abs(music.currentTime - to) < (music.duration || 0) - 0.6) { tuned = ms; music.currentTime = to } } // 跳过去读得慢，落后了就赶上
    if (ms - lit > 110) { lit = ms; box.light?.(w) }
    if (go && w.currentTime * 1000 - c.in_ms + held >= len(k) - melt - (melt ? 0 : 24)) { if (n > 0) cut(n, null, melt); else { on = false; w.pause(); held += total - t; show(total); paint() } }
  }
  const face = h('div', { class: 'media sub-view run' }, vs, cap, h('button', { class: 'tap', type: 'button', tabindex: -1, 'aria-label': '播放或暂停', onclick: () => flip() }, icon('play', 34)))
  const box = monitor(face, { cls: 'cinema', under: [h('div', { class: 'ctl' }, pp, h('span', { class: 'clock' }, clock, ` / ${tc(total)}`), name, h('span', { class: 'right' }), loud, big), axis] }), room = h('div', { class: 'hall' }, box, h('p', { class: 'dim small' }, `声音先入和音量平衡以导出的成片为准。${matchMedia('(hover:hover)').matches ? '　空格暂停，← → 前后 5 秒' : ''}`))
  room.addEventListener('keydown', (e) => { const by = { ArrowLeft: -5000, ArrowRight: 5000 }[e.key]; if (e.altKey || e.ctrlKey || e.metaKey) return; if (e.key === ' ') { e.preventDefault(); flip() } else if (by) { e.preventDefault(); jump(head + by) } })
  let idle = 0; const wake = () => { room.classList.add('wake'); clearTimeout(idle); idle = setTimeout(() => room.classList.remove('wake'), 2400) }; for (const x of ['pointermove', 'pointerdown', 'keydown']) room.addEventListener(x, wake); wake()
  show(at[from] || 0); const done = modal(`《${d.title}》`, room, [['关闭', null]], true); room.tabIndex = -1; room.focus({ preventScroll: true }); { const n = next(from); if (n >= 0) { cut(n); const m = next(n + 1); if (m > 0) load(vs.find((v) => v !== w), m) } } requestAnimationFrame(tick)
  return done.then(() => { live = false; if (document.fullscreenElement) document.exitFullscreen(); for (const v of vs) { v.pause(); v.removeAttribute('src'); v.load() } all.forEach((x) => x.pause()) })
}

/** 新旧对比：两版叠在一起同时放，中间一条线左右拖着比；声音只出一边 */
export function versus(a, b, names = ['现在用的', '新做的']) {
  const [w, t] = G.p.doc.aspect.split(':').map(Number), vs = [a, b].map((id) => h('video', { src: src(id), playsinline: true, preload: 'auto' })), [x, y] = vs; let on = true, ear = 1, lie = 0, grab = false
  const bar = h('i', { class: 'line', role: 'slider', tabindex: 0, 'aria-label': `左右拖动：左边是${names[0]}，右边是${names[1]}`, 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('b', {}, icon('left', 14), icon('right', 14)))
  const box = h('div', { class: 'media versus', style: `--ar:${(w / t || 16 / 9).toFixed(4)}` }, x, y, h('span', { class: 'tag' }, names[0]), h('span', { class: 'tag new' }, names[1]), bar), put = (v) => { lie = clamp(v); box.style.setProperty('--cut', lie); bar.setAttribute('aria-valuenow', Math.round(lie * 100)) }; put(0.5)
  box.addEventListener('pointerdown', (e) => {
    if (e.button) return; e.preventDefault(); bar.focus({ preventScroll: true }); box.setPointerCapture(e.pointerId); const go = (m) => { const r = box.getBoundingClientRect(); put((m.clientX - r.left) / r.width) }, up = () => { for (const k of ['pointermove', 'pointerup', 'pointercancel']) box.removeEventListener(k, k === 'pointermove' ? go : up) }
    go(e); box.addEventListener('pointermove', go); box.addEventListener('pointerup', up); box.addEventListener('pointercancel', up)
  })
  const over = (v) => v.ended || v.currentTime >= (v.duration || 0) - 0.03, go = (v) => { if (on && !over(v)) v.play().catch(() => {}) } // 放完了的再叫它放，它会从头来
  const flip = () => { on = !on; if (on && vs.every(over)) for (const v of vs) v.currentTime = 0; for (const v of vs) on ? go(v) : v.pause(); paint() }, len = () => Math.max(...vs.map((v) => v.duration || 0))
  const pp = ib('pause', '暂停', flip), at = h('input', { type: 'range', min: 0, max: 1000, value: 0, 'aria-label': '放到哪', onpointerdown: () => { grab = true; const up = () => { grab = false; for (const k of ['pointerup', 'pointercancel']) removeEventListener(k, up, true) }; for (const k of ['pointerup', 'pointercancel']) addEventListener(k, up, true) }, oninput: () => { const t = (at.value / 1000) * len(); for (const v of vs) { const d = v.duration || 0; v.currentTime = Math.min(t, d); if (on && t < d - 0.05) v.play().catch(() => {}) } } }), hear = h('button', { type: 'button', class: 'link', onclick: () => { ear = 1 - ear; paint() } })
  const paint = () => { pp.replaceChildren(icon(on ? 'pause' : 'play', 20)); pp.title = on ? '暂停' : '播放'; pp.setAttribute('aria-label', pp.title); hear.replaceChildren(icon('sound', 15), ` 在听${names[ear]}`); hear.title = '换一边听'; vs.forEach((v, i) => (v.muted = i !== ear)) }
  bar.addEventListener('keydown', (e) => { const by = { ArrowLeft: -0.03, ArrowRight: 0.03 }[e.key]; if (by) { e.preventDefault(); put(lie + by) } else if (e.key === ' ') { e.preventDefault(); flip() } })
  // 两边对着走：差得多了把右边拉回来；都放完了一起从头来
  const tick = () => { if (!box.isConnected) { if (seen) { for (const v of vs) v.pause(); return } } else seen = true; requestAnimationFrame(tick); const n = len(); if (!n) return; if (!grab) at.value = Math.round((Math.max(x.currentTime, y.currentTime) / n) * 1000); if (!on || grab) return; const done = vs.map(over); if (done.every(Boolean)) for (const v of vs) { v.currentTime = 0; v.play().catch(() => {}) } else if (!done.some(Boolean) && !x.seeking && !y.seeking && Math.abs(x.currentTime - y.currentTime) > 0.18) y.currentTime = x.currentTime }; let seen = false
  paint(); for (const v of vs) v.play().catch(() => { on = false; paint() }); requestAnimationFrame(tick)
  return h('div', { class: 'vs' }, box, h('div', { class: 'ctl' }, pp, at, hear))
}
