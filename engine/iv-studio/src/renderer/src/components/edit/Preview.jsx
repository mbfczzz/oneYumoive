import { useEffect, useRef } from 'react'
import { HOLD_MS, active, audible, clipEnd, fadeGain, fileUrl, gradeCss, holdFrame, mediaBroken, mediaReady, shown, titleLines, videoLayers } from './model'

// The live preview: one hidden <video>/<audio>/<img> per clip, kept in step with the playhead, and a
// canvas that draws the visible video tracks bottom up (V1, then V2 over it, ...), then titles, each with its
// fade. Sound comes from the media elements themselves (volume x fade), for tracks that are heard. Playing
// drives the playhead at `rate` (J/K/L: 1, 2, 4, 8 forward; negative runs backward by seeking, silently);
// when paused it shows the frame.
export default function Preview({ clips, media, tracks, format, time, playing, rate = 1, length, onTime, onEnd }) {
  const canvas = useRef(null)
  const els = useRef(new Map()) // clip id -> element
  const clock = useRef({ base: 0, t0: 0 })
  const state = useRef({ clips, media, tracks, time, playing, rate })
  state.current = { clips, media, tracks, time, playing, rate }

  const W = 960
  const H = Math.round((W * format.height) / format.width)

  // One element per clip that has media.
  useEffect(() => {
    const map = els.current
    // first drop elements whose clip is gone or now shows another file (a reframe swaps a clip's media in place),
    // so the loop below makes the new one at once
    for (const [id, el] of map) {
      if (!clips.some((c) => c.id === id && media[c.media]?.path && fileUrl(media[c.media].path) === el.src)) {
        el.pause?.()
        el.removeAttribute('src')
        map.delete(id)
      }
    }
    for (const c of clips) {
      const m = media[c.media]
      if (!m || map.has(c.id)) continue
      const el = m.kind === 'image' ? new Image() : document.createElement(m.kind === 'audio' ? 'audio' : 'video')
      el.src = fileUrl(m.path)
      if (m.kind !== 'image') {
        el.preload = 'auto'
        el.playsInline = true
        el.addEventListener('seeked', () => !state.current.playing && draw(state.current.time))
        el.addEventListener('loadeddata', () => !state.current.playing && draw(state.current.time))
      } else el.onload = () => draw(state.current.time)
      map.set(c.id, el)
    }
  }, [clips, media])

  // Pausing seeks each video to the exact frame, and a split gives its halves new elements that load their file; for
  // those few frames a clip isn't ready. Rather than clear to black and blink (1.2.0), keep the last frame up to
  // HOLD_MS and draw again once it is ready (seeked / loadeddata / onload, the play loop, or the timer below).
  const drawn = useRef(0) // the canvas height last drawn at: a new format resizes (and wipes) the canvas, so nothing to keep
  const hold = useRef({ since: 0, timer: 0 })
  function draw(t) {
    const cv = canvas.current
    if (!cv) return
    const tr = state.current.tracks
    const layers = videoLayers(tr).filter((x) => !x.hidden)
    const waiting = layers.some((track) =>
      active(state.current.clips, track.id, t).some((c) => {
        const el = els.current.get(c.id)
        return el && !mediaReady(el) && !mediaBroken(el)
      })
    )
    const h = holdFrame({ waiting, drawn: drawn.current === H, since: hold.current.since, now: performance.now() })
    clearTimeout(hold.current.timer)
    hold.current.since = h.since
    if (h.hold) {
      hold.current.timer = setTimeout(() => !state.current.playing && draw(state.current.time), HOLD_MS + 20)
      return
    }
    drawn.current = H
    const g = cv.getContext('2d')
    g.globalAlpha = 1
    g.fillStyle = '#000'
    g.fillRect(0, 0, W, H)
    for (const track of layers) {
      for (const c of active(state.current.clips, track.id, t)) {
        const el = els.current.get(c.id)
        if (!el || !mediaReady(el)) continue
        const sw = el.videoWidth || el.naturalWidth
        const sh = el.videoHeight || el.naturalHeight
        const s = Math.min(W / sw, H / sh)
        g.globalAlpha = fadeGain(c, t)
        g.filter = gradeCss(c.grade)
        g.drawImage(el, (W - sw * s) / 2, (H - sh * s) / 2, sw * s, sh * s)
        g.filter = 'none'
      }
    }
    for (const c of shown(tr, 'T1') ? active(state.current.clips, 'T1', t) : []) {
      const tx = c.text || {}
      if (!tx.content) continue
      const size = ((tx.size || 8) * H) / 100
      g.globalAlpha = fadeGain(c, t)
      g.font = `600 ${size}px "Barlow Condensed", "Barlow", Impact, sans-serif`
      g.textAlign = 'center'
      g.textBaseline = 'top'
      const lines = titleLines(tx.content, tx.size, W, H)
      const lh = size * 1.15
      const block = lh * lines.length
      const y0 = { top: H * 0.08, center: (H - block) / 2, lower: H * 0.74 - block, bottom: H * 0.92 - block }[tx.position || 'bottom']
      if (tx.box) {
        const w = Math.max(...lines.map((l) => g.measureText(l).width)) + size * 0.7
        g.fillStyle = 'rgba(0,0,0,0.55)'
        g.fillRect((W - w) / 2, y0 - size * 0.25, w, block + size * 0.4)
      }
      g.fillStyle = tx.color || '#f4ecdc'
      lines.forEach((l, i) => g.fillText(l, W / 2, y0 + i * lh))
    }
    g.globalAlpha = 1
  }

  // Puts every media element where it should be at time t (playing or not).
  function sync(t, play) {
    const { tracks: tr, rate: r } = state.current
    for (const c of state.current.clips) {
      const el = els.current.get(c.id)
      if (!el || el instanceof HTMLImageElement) continue
      const on = t >= c.start && t < clipEnd(c)
      if (!on) {
        if (!el.paused) el.pause()
        continue
      }
      const want = c.in + (t - c.start)
      el.muted = !!c.muted || !audible(tr, c.track) || (play && r < 0)
      el.volume = Math.max(0, Math.min(1, (c.volume ?? 1) * fadeGain(c, t)))
      if (play && r > 0) {
        if (el.playbackRate !== r) el.playbackRate = r
        // not while it is still seeking: a fresh element (a split's new half) seeks slowly, and seeking it again on
        // every frame kept it from ever showing a picture (1.2.0: seconds of black after a split)
        if (!el.seeking && Math.abs(el.currentTime - want) > 0.25 * r) el.currentTime = want
        if (el.paused) el.play().catch(() => {})
      } else {
        if (!el.paused) el.pause()
        if (Math.abs(el.currentTime - want) > (play ? 0.08 : 0.02)) el.currentTime = want
      }
    }
  }

  // Playing: the clock drives time; every frame syncs the elements and draws.
  useEffect(() => {
    if (!playing) {
      sync(time, false)
      draw(time)
      return
    }
    clock.current = { base: time, t0: performance.now() }
    let raf
    let lastReport = 0
    const tick = (now) => {
      const t = clock.current.base + ((now - clock.current.t0) / 1000) * rate
      if (t >= length || (rate < 0 && t <= 0)) {
        const stop = t <= 0 ? 0 : length
        sync(stop, false)
        onTime(stop)
        onEnd()
        return
      }
      sync(t, true)
      draw(t)
      if (now - lastReport > 33) {
        lastReport = now
        onTime(t)
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      for (const el of els.current.values()) el.pause?.()
    }
  }, [playing, rate])

  // Paused: redraw whenever the time or the edit changes.
  useEffect(() => {
    if (!playing) {
      sync(time, false)
      draw(time)
    }
  }, [time, clips, media, format, tracks])

  useEffect(
    () => () => {
      clearTimeout(hold.current.timer)
      for (const el of els.current.values()) {
        el.pause?.()
        el.removeAttribute('src')
      }
    },
    []
  )

  return <canvas ref={canvas} className="ed-canvas" width={W} height={H} />
}
