// Timeline maths shared by the editor's parts. Times are seconds; a clip plays media[in..out] from
// `start` on the timeline.
import { clipEnd, clipKind, tracksOf } from '../../../../service/timeline'

export { FRAME, clipLength, clipEnd, newId, fits, clipKind, clipFor, titleClip, split, remove, insert, overwrite, tracksOf, videoLayers, shown, audible, nextTrackId, titleLines, gradeCss } from '../../../../service/timeline'
export const editLength = (clips) => clips.reduce((m, c) => Math.max(m, clipEnd(c)), 0)
export { HOLD_MS, holdFrame, mediaBroken, mediaReady } from './hold'
export const fileUrl = (p) => `ivfile://local/?p=${encodeURIComponent(p)}`

// 0..1 visibility/loudness of a clip at timeline time t (its fades).
export function fadeGain(c, t) {
  const into = t - c.start
  const left = clipEnd(c) - t
  let g = 1
  if (c.fadeIn > 0 && into < c.fadeIn) g = Math.min(g, Math.max(0, into / c.fadeIn))
  if (c.fadeOut > 0 && left < c.fadeOut) g = Math.min(g, Math.max(0, left / c.fadeOut))
  return g
}

export const active = (clips, track, t) => clips.filter((c) => c.track === track && t >= c.start && t < clipEnd(c)).sort((a, b) => a.start - b.start)

export function timecode(t) {
  const s = Math.max(0, t)
  const m = Math.floor(s / 60)
  const sec = Math.floor(s % 60)
  const f = Math.floor((s % 1) * 24)
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}:${String(f).padStart(2, '0')}`
}

// Nearest snap point (clip edges on every track, the playhead, markers, zero) within `tolerance` seconds.
export function snap(value, points, tolerance) {
  let best = value
  let dist = tolerance
  for (const p of points) {
    const d = Math.abs(p - value)
    if (d < dist) {
      dist = d
      best = p
    }
  }
  return best
}

// Every clip start and end, sorted: where ↑ and ↓ jump to.
export const editPoints = (clips) => [...new Set([0, ...clips.flatMap((c) => [c.start, clipEnd(c)])].map((v) => Math.round(v * 1000) / 1000))].sort((a, b) => a - b)

// What an agent's change did, in a few words: "在 V1 加了 2 个片段，改了 V1 上的 1 个片段，加了 1 个标记".
export function describeChange(before, after) {
  const parts = []
  const byId = (list) => new Map((list || []).map((x) => [x.id, x]))
  const a = byId(before.clips)
  const b = byId(after.clips)
  const added = [...b.values()].filter((c) => !a.has(c.id))
  const removed = [...a.values()].filter((c) => !b.has(c.id))
  const changed = [...b.values()].filter((c) => a.has(c.id) && JSON.stringify(a.get(c.id)) !== JSON.stringify(c))
  const where = (list) => [...new Set(list.map((c) => c.track))].join('、')
  if (added.length) parts.push(added.every((c) => clipKind(c, after.media) === 'text') ? `加了 ${added.length} 个标题` : `在 ${where(added)} 加了 ${added.length} 个片段`)
  if (removed.length) parts.push(`去掉了 ${removed.length} 个片段`)
  if (changed.length) parts.push(`改了 ${where(changed)} 上的 ${changed.length} 个片段`)
  const mediaAdded = Object.keys(after.media || {}).filter((k) => !before.media?.[k]).length
  if (mediaAdded) parts.push(`素材库里加了 ${mediaAdded} 个文件`)
  const ma = byId(before.markers)
  const mb = byId(after.markers)
  const mAdded = [...mb.keys()].filter((k) => !ma.has(k)).length
  const mGone = [...ma.keys()].filter((k) => !mb.has(k)).length
  if (mAdded) parts.push(`加了 ${mAdded} 个标记`)
  if (mGone) parts.push(`去掉了 ${mGone} 个标记`)
  const state = (e) => tracksOf(e).map(({ id, label, hidden, locked, muted, solo }) => ({ id, label, hidden: !!hidden, locked: !!locked, muted: !!muted, solo: !!solo }))
  const ta = state(before)
  const tb = state(after)
  if (JSON.stringify(ta) !== JSON.stringify(tb)) {
    const old = new Set(ta.map((t) => t.id))
    const now = new Set(tb.map((t) => t.id))
    const added = tb.filter((t) => !old.has(t.id)).map((t) => t.id)
    const gone = ta.filter((t) => !now.has(t.id)).map((t) => t.id)
    if (added.length) parts.push(`加了轨道 ${added.join('、')}`)
    if (gone.length) parts.push(`去掉了轨道 ${gone.join('、')}`)
    if (!added.length && !gone.length) parts.push('改了轨道设置')
  }
  if (before.name !== after.name) parts.push(`改名为“${after.name}”`)
  if (JSON.stringify(before.settings) !== JSON.stringify(after.settings)) parts.push('改了格式')
  return parts.join('，') || '改了这条剪辑'
}
