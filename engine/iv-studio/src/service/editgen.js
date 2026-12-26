// Making new footage from inside an edit, through the relay. Each is an ordinary IV Studio job (a shot project, so it
// also shows in Shots and the Library), tracked on the edit as edit.gens until its result lands on the timeline:
//   extend  - carry a clip on past its end (a new shot that starts on the clip's last frame)
//   bridge  - fill a gap, or a new shot between two touching clips (clip A's last frame to clip B's first frame)
//   retake  - redo a stretch of a clip: the relay's video editor changes what the person describes and keeps the rest
//   change  - the whole clip changed: other people, another place, night, rain… (relaytools.js VIDEO_EDITS)
// A gen: { id, kind, status, name, track, at, length, ... jobs }. status: rendering -> done, or error / cancelled.
// advance() moves every open gen on; the window and the MCP server both call it.
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { needsYes } from './failures.js'
import { ASPECTS } from './plan.js'
import { editPrompt, relayTools, VIDEO_EDITS } from './relaytools.js'
import { shotName } from './studio.js'
import { applyOps, clipEnd, tracksOf } from './timeline.js'

export const GEN_KINDS = ['extend', 'bridge', 'retake', 'change']
const OPEN = ['rendering']
const FPS = 24
const round = (x) => Math.round(x * 1000) / 1000

// The aspect of IV Studio's list closest to a width x height.
export function nearestAspect(width, height) {
  if (!width || !height) return '16:9'
  const r = width / height
  return Object.keys(ASPECTS).reduce((best, k) => {
    const [a, b] = k.split(':').map(Number)
    const [x, y] = best.split(':').map(Number)
    return Math.abs(Math.log(a / b / r)) < Math.abs(Math.log(x / y / r)) ? k : best
  }, '16:9')
}

// The video a job made: the finished file, else its take.
function videoOut(job) {
  const outs = job?.outputs || []
  for (const k of ['final', 'preview']) {
    const o = outs.find((x) => x.kind === k)
    if (o) return o
  }
  return outs.find((x) => /\.(mp4|webm|mov)$/i.test(x.filename || '')) || null
}

// Where a gen lands now: it follows the clip it was made from (anchor), so footage that lands first and pushes
// clips along doesn't send it to the wrong place. Without its clip it keeps the time it was started at.
export function where(e, g) {
  const a = g.anchor && e.clips.find((x) => x.id === g.anchor)
  if (!a) return { track: g.track, at: g.at }
  return { track: a.track, at: round((g.pos === 'end' ? clipEnd(a) : a.start) + (g.rel || 0)) }
}

export class EditGen {
  // studio: () => the current Studio (the app makes a new one when it switches to the cloud). localCopy(file):
  // the output as a file on this PC (cloud renders download). onChange(editId): an edit's gens changed.
  constructor({ edits, studio, localCopy, onChange = () => {} }) {
    this.edits = edits
    this.studio = studio
    this.localCopy = localCopy
    this.onChange = onChange
    this.busy = new Set() // edit ids being advanced, so two loops never place the same gen twice
    this.live = new Map() // gen id -> { progress, queuePosition }, kept in memory (not written to the edit)
  }

  // An edit's gens as the window shows them: what's saved plus the live step progress.
  view(editId) {
    const e = this.edits.get(editId)
    return (e.gens || []).map((g) => ({ ...g, ...(OPEN.includes(g.status) ? { ...this.live.get(g.id), ...where(e, g) } : {}) }))
  }

  dir = () => path.join(this.edits.dir, 'gen')
  ffmpeg = (args) => this.edits.run(['-hide_banner', '-loglevel', 'error', '-y', ...args])

  // ---------- making the inputs ----------
  // One frame of a media file (or the picture itself) as a PNG.
  async still(m, t, name) {
    if (m.kind === 'image') return { file: m.path, width: m.width, height: m.height }
    fs.mkdirSync(this.dir(), { recursive: true })
    const out = path.join(this.dir(), `${name}.png`)
    await this.ffmpeg(['-ss', String(Math.max(0, round(t))), '-i', m.path, '-frames:v', '1', out])
    return { file: out, width: m.width, height: m.height }
  }

  // What IV Studio knows about the render a media file came from: its shot's request (prompt, character, aspect), so new footage for it starts the same way.
  origin(m) {
    const base = path.basename(m.path || '').toLowerCase()
    if (!base) return null
    const dir = path.join(this.studio().dataDir, 'jobs')
    let files = []
    try {
      files = fs.readdirSync(dir)
    } catch {
      return null
    }
    for (const f of files) {
      try {
        const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))
        if ((j.outputs || []).some((o) => String(o.filename || '').toLowerCase() === base)) {
          const r = j.plan?.request || j.previewPlan?.request
          if (r) return { projectId: j.projectId, prompt: r.prompt, character: r.character, aspect: r.aspect }
        }
      } catch {}
    }
    return null
  }

  // For the window's dialog: what a gen of this kind would start from (the clip's shot, the frames it would use).
  async prepare(editId, { kind, clip, next }) {
    const e = this.edits.get(editId)
    const c = e.clips.find((x) => x.id === clip)
    const m = c && e.media[c.media]
    if (!m) throw new Error('Pick a video clip.')
    const o = this.origin(m)
    const out = { origin: o, aspect: o?.aspect || nearestAspect(m.width, m.height) }
    if (kind === 'bridge') {
      const b = next && e.clips.find((x) => x.id === next)
      const mb = b && e.media[b.media]
      out.first = (await this.still(m, c.out - 1 / FPS, `${c.id}_last`)).file
      if (mb) out.last = (await this.still(mb, b.in, `${b.id}_first`)).file
    }
    return out
  }

  // ---------- starting ----------
  // spec: { kind, clip, prompt, character, seconds, next (bridge: the clip after), gap: {track, from, to} (bridge: a gap
  // instead of a clip), from, to (retake: timeline seconds inside the clip), change (which of VIDEO_EDITS), pictures,
  // spend: { approved } }
  async start(editId, spec) {
    const e = this.edits.get(editId)
    const studio = this.studio()
    if (!GEN_KINDS.includes(spec.kind)) throw new Error(`kind must be ${GEN_KINDS.join(', ')}.`)
    needsYes(spec.spend)
    const wanted = spec.kind === 'change' ? editPrompt(spec.change, spec.prompt) : spec.prompt
    if (!wanted?.trim()) throw new Error('Describe what should happen.')
    const id = randomUUID().slice(0, 8)
    const character = spec.character || 'none'
    const spend = { ...spec.spend, approvedUsd: Number.MAX_SAFE_INTEGER }
    let gen, film

    if (spec.kind === 'extend' || spec.kind === 'bridge') {
      let first, last, track, at, length, insert, anchor
      if (spec.gap) {
        // a gap on a track: from the clip before it to the clip after it
        const { track: t, from, to } = spec.gap
        const before = e.clips.filter((x) => x.track === t && clipEnd(x) <= from + 1e-3).sort((a, b) => clipEnd(b) - clipEnd(a))[0]
        const after = e.clips.filter((x) => x.track === t && x.start >= to - 1e-3).sort((a, b) => a.start - b.start)[0]
        if (!before) throw new Error('A gap needs a clip before it.')
        first = await this.still(this.video(e, before), before.out - 1 / FPS, `${id}_first`)
        if (after) last = await this.still(this.video(e, after), after.in, `${id}_last`)
        track = t
        at = from
        anchor = before.id
        length = round(to - from)
        insert = false
        if (length > 15) throw new Error('A gap is filled up to 15 seconds at a time. Shorten it, or fill part of it.')
        if (length < 1 / FPS) throw new Error('There is no gap there.')
      } else {
        const a = this.clip(e, spec.clip)
        const b = spec.kind === 'bridge' && spec.next ? this.clip(e, spec.next) : null
        first = await this.still(this.video(e, a), a.out - 1 / FPS, `${id}_first`)
        if (b) last = await this.still(this.video(e, b), b.in, `${id}_last`)
        track = a.track
        at = clipEnd(a)
        anchor = a.id
        length = Number(spec.seconds) || (spec.kind === 'extend' ? 5 : 3)
        if (!(length >= 1 && length <= 30)) throw new Error('新镜头是 1 到 30 秒。')
        insert = true
      }
      const request = {
        projectName: `${e.name} · ${spec.kind === 'extend' ? '接着拍' : spec.gap ? '补空隙' : '过渡镜头'}`,
        mode: 'frames',
        prompt: spec.kind === 'extend' ? `紧接着第一帧往下拍，人物、光线、镜头运动保持连续。${wanted}` : wanted,
        character,
        seconds: length,
        aspect: spec.aspect || nearestAspect(first.width, first.height),
        spend,
        media: [{ kind: 'picture', file: first.file, width: first.width, height: first.height }, ...(last ? [{ kind: 'picture', file: last.file, width: last.width, height: last.height }] : [])]
      }
      film = (onJob) => studio.generatePreviews({ ...request, onJob })
      // the first frame repeats the clip before it, so it is left out
      gen = { kind: spec.kind, track, at, anchor, pos: 'end', rel: 0, length, insert, gap: !!spec.gap, trimStart: 1 / FPS }
    } else {
      const c = this.clip(e, spec.clip)
      const m = this.video(e, c)
      if (m.kind !== 'video') throw new Error('That clip has no video.')
      const whole = spec.kind === 'change'
      const from = whole ? c.start : Math.max(c.start, Number(spec.from))
      const to = whole ? clipEnd(c) : Math.min(clipEnd(c), Number(spec.to))
      if (!(to - from >= 0.5)) throw new Error('Retake at least half a second, inside the clip.')
      // the source's own seconds of that stretch. A stretch shorter than the model takes goes with what's around it, and
      // the prompt says which seconds change
      const a = c.in + (from - c.start)
      const b = c.in + (to - c.start)
      const least = ((await relayTools()).edit?.min || 4) + 0.1
      const total = m.duration || c.out
      let srcFrom = a
      let srcTo = b
      if (b - a < least) {
        srcFrom = Math.max(0, a - (least - (b - a)) / 2)
        srcTo = Math.min(total, srcFrom + least)
        srcFrom = Math.max(0, srcTo - least)
      }
      const part = srcTo - srcFrom > b - a + 0.05 ? `只修改视频第 ${(a - srcFrom).toFixed(1)} 秒到第 ${(b - srcFrom).toFixed(1)} 秒，前后保持原样。` : ''
      const label = whole ? VIDEO_EDITS[spec.change].label : '重拍一段'
      const request = { tool: 'edit', file: m.path, from: round(srcFrom), to: round(srcTo), prompt: part + (whole ? wanted : `重拍这一段：${wanted}。人物长相、服装、场景和光线跟原来一致，开头和结尾的画面跟原片接得上。`), pictures: spec.pictures || [], sound: spec.newSound ? 'new' : 'keep', projectName: `${e.name}: ${label}`, label, spend: spec.spend }
      film = (onJob) => studio.relayVideo({ ...request, onJob })
      gen = { kind: spec.kind, track: c.track, at: round(from), anchor: c.id, pos: 'start', rel: round(from - c.start), length: round(to - from), clip: c.id, insert: false, trimStart: round(a - srcFrom), change: spec.change || null }
    }

    // named from the idea the person typed, else from the shot's own words (not the prompt's field names)
    const idea = String(spec.idea || '').replace(/\s+/g, ' ').trim()
    const words = idea ? (idea.length > 40 ? `${idea.slice(0, 40).replace(/\s+\S*$/, '')}…` : idea) : shotName(spec.prompt, studio.characters().find((x) => x.id === character))
    // on the edit before it goes out, so a restart doesn't lose sight of it. Refused, it comes off again; one that may have
    // been charged for stays, failed, and says so (advance)
    const put = (job) => this.saveGens(editId, (gens) => [...gens, (gen = { ...gen, job: job.id })])
    gen = { id, ...gen, status: 'rendering', prompt: wanted, character, name: spec.name || `${{ extend: '接着拍', bridge: spec.gap ? '补空隙' : '过渡镜头', retake: '重拍', change: VIDEO_EDITS[spec.change]?.label }[spec.kind]}: ${words}`, createdAt: new Date().toISOString() }
    try {
      await film(put)
    } catch (err) {
      if (gen.job && !err.job) this.saveGens(editId, (gens) => gens.filter((g) => g.id !== id))
      throw err
    }
    return gen
  }

  clip(e, id) {
    const c = e.clips.find((x) => x.id === id)
    if (!c) throw new Error(`No clip ${id}. get_edit lists the clip ids.`)
    if (tracksOf(e).find((t) => t.id === c.track)?.locked) throw new Error(`Track ${c.track} is locked. Unlock it first.`)
    return c
  }
  video(e, c) {
    const m = e.media[c.media]
    if (!m || !['video', 'image'].includes(m.kind)) throw new Error('That clip has no video.')
    return m
  }

  // ---------- moving on ----------
  saveGens(editId, fn) {
    const e = this.edits.get(editId)
    e.gens = fn(e.gens || [])
    this.edits.write(e)
    this.onChange(editId)
    return e
  }
  open(e) {
    return (e.gens || []).some((g) => OPEN.includes(g.status))
  }

  // Checks every open gen's job; a finished one goes on the timeline. Returns the edit's gens.
  async advance(editId) {
    if (this.busy.has(editId)) return this.view(editId)
    // the app and an agent's MCP server can both be advancing: a lock file lets only one at a time
    const lock = path.join(this.dir(), `${editId}.lock`)
    fs.mkdirSync(this.dir(), { recursive: true })
    try {
      if (Date.now() - fs.statSync(lock).mtimeMs > 120000) fs.rmSync(lock, { force: true })
    } catch {}
    let fd
    try {
      fd = fs.openSync(lock, 'wx')
    } catch {
      return this.view(editId)
    }
    this.busy.add(editId)
    try {
      const studio = this.studio()
      for (const g of this.edits.get(editId).gens || []) {
        if (!OPEN.includes(g.status)) continue
        try {
          const j = await studio.refreshJob(g.job)
          if (j.status === 'error' || j.status === 'cancelled') this.update(editId, g.id, { status: j.status === 'cancelled' ? 'cancelled' : 'error', error: j.error || null })
          else if (j.status === 'success') await this.place(editId, g, j)
          else this.live.set(g.id, { jobStatus: j.status, progress: j.progress || null, queuePosition: j.queuePosition || null })
        } catch (err) {
          this.update(editId, g.id, { status: 'error', error: err.message })
        }
      }
      return this.view(editId)
    } finally {
      this.busy.delete(editId)
      fs.closeSync(fd)
      fs.rmSync(lock, { force: true })
    }
  }

  update(editId, genId, patch) {
    const e = this.edits.get(editId)
    e.gens = (e.gens || []).map((g) => (g.id === genId ? { ...g, ...patch } : g))
    this.edits.write(e)
    this.onChange(editId)
  }

  // The finished video goes on the timeline where the placeholder was: inserted (extend, bridge between clips)
  // or over what's there (fill a gap, retake).
  async place(editId, g, job) {
    const out = videoOut(job)
    if (!out) throw new Error('The render finished without a video.')
    const file = await this.localCopy(out)
    const m = await this.edits.addMedia(file, { type: 'iv', label: g.name, gen: g.kind })
    const e = this.edits.get(editId)
    if (!(e.gens || []).some((x) => x.id === g.id && OPEN.includes(x.status))) return
    const inn = Math.min(g.trimStart || 0, Math.max(0, (m.duration || 0) - 1 / FPS))
    const out2 = Math.min(m.duration || inn + g.length, inn + g.length)
    const { track, at } = where(e, g)
    const ops = [{ op: g.insert ? 'insert_clip' : 'overwrite_clip', media: m.id, track, at, in: round(inn), out: round(out2) }]
    const r = applyOps({ ...e, media: { ...e.media, [m.id]: m } }, ops)
    Object.assign(e, { clips: r.clips, media: r.media, tracks: r.tracks, markers: r.markers })
    e.gens = e.gens.map((x) => (x.id === g.id ? { ...x, status: 'done', media: m.id, placedClip: r.results[0]?.clip || null, doneAt: new Date().toISOString() } : x))
    this.edits.write(e)
    this.onChange(editId)
  }

  // Takes a gen off the edit: its placeholder goes, and takes that haven't gone out aren't sent. What the relay is making
  // already is made all the same and stays with its own shot.
  async cancel(editId, genId) {
    const g = (this.edits.get(editId).gens || []).find((x) => x.id === genId)
    if (!g) throw new Error('No such generation.')
    if (OPEN.includes(g.status)) {
      for (const jid of [g.job].filter(Boolean)) {
        try {
          await this.studio().cancelJob(jid)
        } catch {}
      }
    }
    this.saveGens(editId, (gens) => gens.filter((x) => x.id !== genId))
    return true
  }

  // Every edit with an open gen (the app checks them on a timer).
  openEdits() {
    return this.edits.list().filter((x) => {
      try {
        return this.open(this.edits.get(x.id))
      } catch {
        return false
      }
    })
  }
}
