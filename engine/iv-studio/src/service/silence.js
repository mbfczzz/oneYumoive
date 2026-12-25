// Trimming silences: where a clip's sound stays quiet for a while (a pause, a breath before a retake), that stretch is
// cut out and everything after it closes up. The quiet stretches are found with ffmpeg's silencedetect, so no model
// is needed; this file is the part with no I/O (reading ffmpeg's log, planning the cuts), shared by the editor
// window, the MCP server and the tests. Edits.silences() in edits.js runs ffmpeg.
//
//   SILENCE                       the defaults: quieter than -35 dB for 0.5 s or more, 0.12 s of air kept each side
//   parseSilences(log, duration)  ffmpeg's log -> [[from, to], ...] in the file's own seconds
//   quietCuts(clip, silences, o)  the stretches of one clip to take out, in the file's seconds
//   listensTo(edit, ids)          the media whose sound trimSilences will ask about
//   trimSilences(edit, ids, silencesOf, o) -> { clips, markers, done, skipped, kept, shortened, cuts, seconds, length }
//
// Times are kept as they are (a clip dropped in the editor ends at 7.033333 s, a razor cut lands on a frame): nothing
// is rounded on the way, so pieces end exactly where the next begins, as timeline.js's own cuts do. Only what is
// reported is rounded.
import { FRAME, audible, clipEnd, clipKind, newId, tracksOf } from './timeline.js'

export const SILENCE = { noise: -35, min: 0.5, keep: 0.12 }
const round = (v) => Math.round(v * 1000) / 1000 // what is reported
const tidy = (v) => Math.round(v * 1e9) / 1e9 // what is written: arithmetic's last-digit noise off, nothing moved
const EDGE = 0.1 // a pause that comes this close to a clip's own edge is cut right to the edge
const MIN_CUT = 0.2 // a cut under this isn't worth a jump
const MIN_PIECE = FRAME * 2 // a sliver of sound shorter than this goes with the pause beside it
const EPS = 1e-6

export function parseSilences(log, duration = Infinity) {
  const out = []
  let from = null
  // ffmpeg writes very small times with an exponent (4.16667e-05)
  for (const m of String(log).matchAll(/silence_(start|end):\s*(-?[\d.]+(?:e[-+]?\d+)?)/gi)) {
    const t = Math.max(0, Number(m[2]))
    if (!Number.isFinite(t)) continue
    if (m[1].toLowerCase() === 'start') from = t
    else if (from != null) {
      if (t > from) out.push([round(from), round(t)])
      from = null
    }
  }
  // quiet to the very end: ffmpeg doesn't always close the last one
  if (from != null && Number.isFinite(duration) && duration > from) out.push([round(from), round(duration)])
  return out
}

// A clip's pauses, in its file's seconds: { a, b } is what goes, { A, B } the whole quiet stretch it is cut from.
// A silence in the middle keeps `keep` seconds of air on both sides, so words aren't clipped and the cut breathes;
// one that runs to the clip's own edge (or within a tenth of a second of it: a file's sound often ends a frame before
// its picture) is cut right to the edge. A sliver of sound between two pauses, or between a pause and the edge, goes
// with them, so what is taken out is exactly what the pieces don't cover. A cut under 0.2 s isn't worth a jump.
function pausesOf(c, silences, { keep = SILENCE.keep } = {}) {
  const cuts = []
  const quiet = (Array.isArray(silences) ? silences : []).filter((s) => Array.isArray(s) && Number.isFinite(s[0]) && Number.isFinite(s[1]) && s[1] > s[0])
  for (const [a, b] of [...quiet].sort((x, y) => x[0] - y[0])) {
    if (b <= c.in || a >= c.out) continue
    const from = a <= c.in + EDGE ? c.in : Math.max(c.in, tidy(a + keep))
    const to = b >= c.out - EDGE ? c.out : Math.min(c.out, tidy(b - keep))
    if (to - from <= 0) continue
    const A = Math.max(c.in, Math.min(a, from))
    const B = Math.min(c.out, Math.max(b, to))
    const last = cuts.at(-1)
    if (last && from - last.b < MIN_PIECE) {
      last.b = Math.max(last.b, to)
      last.B = Math.max(last.B, B)
    } else cuts.push({ a: from, b: to, A, B })
  }
  for (const cut of cuts) {
    if (cut.a - c.in < MIN_PIECE) cut.a = cut.A = c.in
    if (c.out - cut.b < MIN_PIECE) cut.b = cut.B = c.out
  }
  return cuts.filter((x) => x.b - x.a >= MIN_CUT)
}
export const quietCuts = (c, silences, opts) => pausesOf(c, silences, opts).map((x) => [x.a, x.b])

// Which clips are asked about: the ones named, or with none named every video clip whose sound is heard.
function candidates(edit, ids) {
  const tracks = tracksOf(edit)
  const wanted = ids?.length ? new Set(ids) : null
  const heard = (c) => !c.muted && c.volume !== 0 && audible(tracks, c.track)
  return edit.clips.filter((c) => {
    const m = edit.media?.[c.media]
    return wanted ? wanted.has(c.id) : clipKind(c, edit.media || {}) === 'video' && m && m.hasAudio !== false && heard(c)
  })
}
// The media trimSilences will ask silencesOf about (each once), so the caller can listen to exactly those files.
export function listensTo(edit, ids) {
  const locked = new Set(tracksOf(edit).filter((t) => t.locked).map((t) => t.id))
  const seen = new Set()
  const out = []
  for (const c of candidates(edit, ids)) {
    const m = edit.media?.[c.media]
    if (!m || !['video', 'audio'].includes(clipKind(c, edit.media)) || m.hasAudio === false || locked.has(c.track) || seen.has(c.media)) continue
    seen.add(c.media)
    out.push(m)
  }
  return out
}

// in a list of { a, b } in order and not overlapping: the ones that reach into (lo, hi)
function between(list, lo, hi) {
  let i = 0
  let j = list.length
  while (i < j) {
    const mid = (i + j) >> 1
    if (list[mid].b > lo + EPS) j = mid
    else i = mid + 1
  }
  const out = []
  for (; i < list.length && list[i].a < hi - EPS; i++) out.push(list[i])
  return out
}

// Takes the quiet stretches out of the given clips (ids; none given: every video clip whose sound is heard) and
// closes the timeline up over them, on every unlocked track, so what was placed against the speech stays with it.
// silencesOf(media) -> [[from, to], ...] in that file's seconds, or { error } when its sound couldn't be read.
//
// What goes is decided on the timeline, not clip by clip:
//   - where two of the clips asked about play at once (two microphones), only what is quiet in both goes; one of
//     them that never pauses (or whose sound couldn't be read) is speaking all the way through, and holds every cut
//   - a clip on another track that sits inside a pause (its air included) was put there on purpose, a caption for the
//     pause, a sound: that pause stays (counted in `kept`); so does one a clip lies across that the cut would take
//     most of
//   - one that starts or ends inside a pause keeps its edge: the cut stops there
//   - one that runs right across a pause (music, a long title, a cutaway) ends that much sooner; its start never moves
//     within it, and it is never cut in two
//   - a clip that new footage is still being made for (edit.gens, editgen.js) keeps its shape until that lands
//   - markers ({ id, t, label }, t in timeline seconds) move with what they mark
// A clip that is quiet nearly all the way through (b-roll, a pause held on purpose) is left alone. The first piece of
// a trimmed clip keeps its id; its fade in stays on the first piece and its fade out on the last.
export function trimSilences(edit, ids, silencesOf, opts = {}) {
  const tracks = tracksOf(edit)
  const locked = new Set(tracks.filter((t) => t.locked).map((t) => t.id))
  const making = new Set((edit.gens || []).filter((g) => g?.status === 'rendering').flatMap((g) => [g.anchor, g.clip]).filter(Boolean))
  const skipped = []
  // 1. the clips asked about, and where each pauses on the timeline. plan: clip id -> its pauses ([] for one that
  // has a say but nothing to cut: it speaks all the way through)
  const plan = new Map()
  const asked = new Map() // media -> what silencesOf said, asked once each
  for (const c of candidates(edit, ids)) {
    const kind = clipKind(c, edit.media)
    const m = edit.media[c.media]
    const name = m?.name || c.id
    const skip = (why, more = {}) => skipped.push({ id: c.id, name, why, ...more })
    if (!m || !['video', 'audio'].includes(kind) || m.hasAudio === false) { skip('no sound'); continue }
    if (locked.has(c.track)) { skip('locked'); continue }
    if (!(clipEnd(c) > c.start)) { skip('no pauses'); continue }
    if (making.has(c.id)) { skip('making'); plan.set(c.id, []); continue }
    if (!asked.has(c.media)) asked.set(c.media, silencesOf(m))
    const quiet = asked.get(c.media)
    if (quiet && !Array.isArray(quiet)) { skip('unreadable', { error: String(quiet.error || 'its sound could not be read') }); plan.set(c.id, []); continue }
    const cuts = pausesOf(c, quiet || [], opts)
    if (!cuts.length) { skip('no pauses'); plan.set(c.id, []); continue }
    if (cuts.reduce((n, x) => n + (x.b - x.a), 0) > (c.out - c.in) * 0.9) { skip('quiet throughout'); continue }
    const at = (t) => c.start + (t - c.in)
    plan.set(c.id, cuts.map((x) => ({ a: at(x.a), b: at(x.b), A: at(x.A), B: at(x.B) })))
  }
  const voices = edit.clips.filter((c) => plan.has(c.id))
  const targets = voices.filter((c) => plan.get(c.id).length)
  const ours = new Set(targets.map((c) => c.id))
  // 2. where the clips asked about play at once, only what is quiet in all of them
  const ranges = []
  for (const c of targets) {
    for (const cut of plan.get(c.id)) {
      let parts = [cut]
      for (const o of voices) {
        if (o.id === c.id || clipEnd(o) <= cut.a + EPS || o.start >= cut.b - EPS) continue
        // where the other one isn't speaking: before it starts, in its own pauses, after it ends
        const free = [{ a: -Infinity, b: o.start, A: -Infinity, B: o.start }, ...between(plan.get(o.id), cut.a, cut.b), { a: clipEnd(o), b: Infinity, A: clipEnd(o), B: Infinity }]
        parts = parts.flatMap((p) => free.map((f) => ({ a: Math.max(p.a, f.a), b: Math.min(p.b, f.b), A: Math.max(p.A, f.A), B: Math.min(p.B, f.B) })).filter((x) => x.b - x.a > EPS))
        if (!parts.length) break
      }
      ranges.push(...parts)
    }
  }
  ranges.sort((p, q) => p.a - q.a)
  const pauses = []
  for (const r of ranges) {
    const last = pauses.at(-1)
    if (last && r.a <= last.b + EPS) {
      last.b = Math.max(last.b, r.b)
      last.A = Math.min(last.A, r.A)
      last.B = Math.max(last.B, r.B)
    } else pauses.push({ ...r })
  }
  // 3. what else is on the (unlocked) timeline has a say
  const others = edit.clips.filter((c) => !ours.has(c.id) && !locked.has(c.track) && clipEnd(c) > c.start)
  const lost = new Map() // a clip the cuts pass under -> how much they take from it so far
  let kept = 0
  let shortened = 0 // pauses cut only as far as another clip's edge
  let cuts = []
  for (const p of pauses) {
    let { a, b } = p
    if (b - a < MIN_CUT) continue
    const near = others.filter((x) => x.start < p.B - EPS && clipEnd(x) > p.A + EPS)
    // put there for the pause: it stays
    if (near.some((x) => x.start >= p.A - EPS && clipEnd(x) <= p.B + EPS)) { kept++; continue }
    // an edge inside the pause is kept: the cut stops at it
    for (const x of near) if (x.start > a + EPS && x.start < b - EPS) b = x.start
    for (const x of near) if (clipEnd(x) > a + EPS && clipEnd(x) < b - EPS) a = clipEnd(x)
    if (b - a < MIN_CUT) { kept++; continue }
    // right across it: it will end that much sooner. A cut that would take most of such a clip, or leave a flash
    // of it, is really a clip laid over the pause: the pause stays
    const across = near.filter((x) => x.start <= a + EPS && clipEnd(x) >= b - EPS)
    const crushed = (x) => {
      const len = clipEnd(x) - x.start
      return b - a > len * 0.5 + EPS || len - (lost.get(x.id) || 0) - (b - a) < MIN_PIECE
    }
    if (across.some(crushed)) { kept++; continue }
    for (const x of across) lost.set(x.id, (lost.get(x.id) || 0) + (b - a))
    if (b - a < p.b - p.a - EPS) shortened++
    cuts.push({ a, b })
  }
  // a cut that would leave a sliver of a trimmed clip beside it (under two frames: a flash) is given up, the smaller
  // of its two neighbours first. Giving a cut up only makes pieces longer, so one pass over the clips is enough.
  for (const c of targets) {
    for (;;) {
      const inside = between(cuts, c.start, clipEnd(c))
      if (!inside.length) break
      // the pieces between its cuts, each with the cuts on its two sides
      let at = c.start
      let bad = null
      for (let i = 0; i <= inside.length && !bad; i++) {
        const to = i < inside.length ? Math.max(c.start, inside[i].a) : clipEnd(c)
        const len = to - at
        if (len > EPS && len < MIN_PIECE) bad = [inside[i - 1], inside[i]].filter(Boolean).sort((p, q) => p.b - p.a - (q.b - q.a))[0]
        if (i < inside.length) at = Math.min(clipEnd(c), inside[i].b)
      }
      if (!bad) break
      cuts = cuts.filter((x) => x !== bad)
    }
  }
  // 4. the cuts come out of the timeline. shift(t): how much of them lies before t (continuous: a point inside a cut
  // lands where the cut closes)
  const before = [0]
  for (const x of cuts) before.push(before.at(-1) + (x.b - x.a))
  const shift = (t) => {
    let i = 0
    let j = cuts.length
    while (i < j) {
      const mid = (i + j) >> 1
      if (cuts[mid].a < t) i = mid + 1
      else j = mid
    }
    return i && cuts[i - 1].b > t ? before[i] - (cuts[i - 1].b - t) : before[i]
  }
  const place = (t) => tidy(t - shift(t))
  // a fade longer than the piece it ends up on is shortened to fit
  const fit = (x) => {
    const len = x.out - x.in
    const fi = x.fadeIn || 0
    const fo = x.fadeOut || 0
    return fi + fo > len + EPS ? { ...x, fadeIn: Math.min(fi, len / 2), fadeOut: Math.min(fo, len / 2) } : x
  }
  const parts = new Map(targets.map((c) => [c.id, []])) // a trimmed clip -> the ids of its pieces
  const clips = cuts.length
    ? edit.clips.flatMap((x) => {
        if (locked.has(x.track)) return [x]
        const s = x.start
        const e = clipEnd(x)
        const inside = e > s ? between(cuts, s, e) : []
        if (!inside.length) {
          if (ours.has(x.id)) parts.get(x.id).push(x.id)
          return shift(s) > 0 ? [{ ...x, start: place(s) }] : [x]
        }
        if (!ours.has(x.id)) {
          // anything else never loses its start, and is never cut in two: it ends sooner by what passed under it
          const gone = inside.reduce((n, cut) => n + (Math.min(cut.b, e) - Math.max(cut.a, s)), 0)
          return [fit({ ...x, start: place(s), out: Math.max(x.in + Math.min(e - s, FRAME), tidy(x.out - gone)) })]
        }
        // a trimmed clip: what is left of it between the cuts, piece by piece
        const left = []
        let at = s
        for (const cut of inside) {
          if (cut.a - at > EPS) left.push([at, cut.a])
          at = Math.max(at, Math.min(cut.b, e))
        }
        if (e - at > EPS) left.push([at, e])
        return left.map(([p, q], i) => {
          const piece = {
            ...x,
            id: i ? newId() : x.id,
            start: place(p),
            in: p === s ? x.in : tidy(x.in + (p - s)),
            out: q === e ? x.out : tidy(x.in + (q - s)),
            ...(i ? { fadeIn: 0 } : {}),
            ...(i < left.length - 1 ? { fadeOut: 0 } : {})
          }
          parts.get(x.id).push(piece.id)
          return fit(piece)
        })
      })
    : edit.clips.map((c) => ({ ...c }))
  const markers = (edit.markers || []).map((m) => (cuts.length && Number.isFinite(m.t) && shift(m.t) > 0 ? { ...m, t: place(m.t) } : { ...m }))
  // what was done to each clip that was trimmed, in timeline order
  const done = []
  for (const c of targets) {
    const mine = between(cuts, c.start, clipEnd(c)).map((cut) => Math.min(cut.b, clipEnd(c)) - Math.max(cut.a, c.start)).filter((n) => n > EPS)
    const name = edit.media[c.media]?.name || c.id
    if (!mine.length) { skipped.push({ id: c.id, name, why: 'pauses held by other clips' }); continue }
    done.push({ id: c.id, name, cuts: mine.length, pieces: parts.get(c.id).length, parts: parts.get(c.id), seconds: round(mine.reduce((n, v) => n + v, 0)) })
  }
  const order = new Map([...edit.clips].sort((p, q) => p.start - q.start).map((c, i) => [c.id, i])) // ties keep the edit's own order
  const byStart = (list) => list.sort((p, q) => order.get(p.id) - order.get(q.id))
  return {
    clips,
    markers,
    done: byStart(done),
    skipped: byStart(skipped),
    kept,
    shortened,
    cuts: cuts.map((x) => [x.a, x.b]), // the stretches taken out, in the timeline's seconds as it was
    seconds: round(before.at(-1)),
    length: round(clips.reduce((m, c) => Math.max(m, clipEnd(c)), 0))
  }
}
