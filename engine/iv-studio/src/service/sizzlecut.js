// A website film's first cut, worked out before anything is drawn: how long each scene runs (its spoken line fits, cuts
// land on the music's beat, the film ends where the music does), the site's own colours, its main button's words and how
// big a title can be. Pure, so it is tested without ffmpeg; sizzle.js draws the pieces and puts them in an edit.
import { widthOf } from './timeline.js'

// ---------- the site's palette ----------
const hexRgb = (h) => {
  const m = String(h).trim().match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i)
  if (!m) return null
  const s = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1]
  return [0, 2, 4].map((k) => parseInt(s.slice(k, k + 2), 16))
}
const rgbHex = (c) => `#${c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`
const luma = ([r, g, b]) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
const chroma = (c) => (Math.max(...c) - Math.min(...c)) / 255
const mix = (a, b, t) => a.map((v, k) => v + (b[k] - v) * t)

// bg: the darkest of the site's near-neutral colours; ink: the neutral furthest from it (or near-black or off-white when
// none is far enough); accent: the most colourful of the rest, eased toward the ink so words in it read on bg.
// back: the background to use when there is one already (the logo's own).
export function palette(colors = [], back = null) {
  const cs = colors.map(hexRgb).filter(Boolean)
  const neutral = cs.filter((c) => chroma(c) <= 0.25)
  const byLuma = [...(neutral.length ? neutral : cs)].sort((a, b) => luma(a) - luma(b))
  const bg = (back && hexRgb(back)) || byLuma[0] || [16, 16, 16]
  let ink = [...byLuma].sort((a, b) => Math.abs(luma(b) - luma(bg)) - Math.abs(luma(a) - luma(bg)))[0] || [242, 242, 242]
  if (Math.abs(luma(ink) - luma(bg)) < 0.45) ink = luma(bg) > 0.55 ? [17, 17, 17] : [245, 245, 245]
  const dark = luma(bg) < 0.5
  const rest = cs.filter((c) => c !== bg && c !== ink && chroma(c) > 0.25).sort((a, b) => chroma(b) - chroma(a))[0]
  return { bg: rgbHex(bg), ink: rgbHex(ink), accent: rgbHex(rest ? mix(rest, dark ? [255, 255, 255] : [0, 0, 0], dark ? 0.45 : 0.2) : ink), dark }
}

// The main button's words: the first call to action that isn't page furniture, without its arrow.
export function mainCta(ctas = []) {
  const furniture = /skip|pause|play|menu|close|cookie|accept|reject|search|sign ?in|log ?in|toggle|open nav|back to top|关闭|菜单|搜索|登录|接受|拒绝|返回顶部|播放|暂停/i
  return ctas.map((x) => String(x).replace(/[\s↗→›»↓↘➜➔]+$/u, '').replace(/^[\s↗→›»]+/u, '').trim()).find((x) => x && x.length <= 34 && !furniture.test(x)) || null
}

// ---------- titles ----------
// A long title as two lines of about the same length, broken after punctuation or between words where it can be.
export function balance(text) {
  const t = String(text).trim()
  const all = widthOf(t)
  if (all <= 16 || t.includes('\n')) return t
  let best = null
  const chars = [...t]
  let at = 0
  chars.forEach((c, k) => {
    at += widthOf(c)
    const next = chars[k + 1]
    if (!next || /[，。！？、；：,.!?;:”’）》」』…]/.test(next)) return
    const stop = /[，。！？；：,.!?;:]/.test(c)
    const gap = /\s/.test(next) || /\s/.test(c)
    if (!stop && !gap && !(widthOf(c) === 2 && widthOf(next) === 2)) return
    const off = Math.abs(at - all / 2) - (stop ? all * 0.22 : gap ? all * 0.08 : 0)
    if (!best || off < best.off) best = { off, k }
  })
  if (!best) return t
  return `${chars.slice(0, best.k + 1).join('').trim().replace(/[，,、；;]$/, '')}\n${chars.slice(best.k + 1).join('').trim()}`
}
// A title's size (percent of the picture's height): its longest line fills 80% of the width at most.
export function titleSize(text, { width, height }, most = 15) {
  const line = Math.max(1, ...String(text).split('\n').map(widthOf))
  return Math.round(Math.max(4, Math.min(most, ((0.8 * width) / (line * 0.5) / height) * 100)) * 10) / 10
}

// ---------- the times ----------
export const END_CARD = 2.6
const HOLD = 1.2 // seconds, the least a scene that isn't a filmed shot stays up
// scenes: [{ kind, seconds, spoken? (its line's length) }]; music: { end } or null; beats: seconds.
// Returns [{ start, seconds }], the end card last.
export function timeScenes({ scenes, music = null, beats = [] }) {
  const least = scenes.map((s) => (s.spoken ? s.spoken + 0.35 : s.kind === 'h3' ? Math.min(s.seconds, 3) : HOLD))
  const lengths = scenes.map((s, k) => Math.max(s.seconds, s.spoken ? least[k] : 0))
  // the music stops before the scenes do: the time comes out of the scenes that have some to give
  const over = music?.end ? lengths.reduce((a, b) => a + b, 0) + END_CARD - (music.end + 0.2) : 0
  if (over > 0.05) {
    const give = lengths.map((n, k) => Math.max(0, n - least[k]))
    const room = give.reduce((a, b) => a + b, 0)
    if (room > 0) lengths.forEach((_, k) => (lengths[k] -= give[k] * Math.min(1, over / room)))
  }
  // each cut moves to the nearest beat when one is close, unless that would cut a line off
  const out = []
  let at = 0
  let planned = 0
  lengths.forEach((n, k) => {
    planned += n
    const near = beats.length ? beats.reduce((b, x) => (Math.abs(x - planned) < Math.abs(b - planned) ? x : b), beats[0]) : planned
    const cut = Math.abs(near - planned) < 0.35 && near - at >= least[k] - 0.01 ? near : Math.max(planned, at + least[k])
    out.push({ start: r3(at), seconds: r3(cut - at) })
    at = cut
  })
  return [...out, { start: r3(at), seconds: END_CARD }]
}
const r3 = (v) => Math.round(v * 1000) / 1000
