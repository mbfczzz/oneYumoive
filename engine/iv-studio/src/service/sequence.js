// Sequences: several shots that play as one continuous video. Each shot after the first either carries on from the last
// frame of the shot before (the same camera, people, clothes and light, no cut) or starts fresh with a cut. Shots are
// filmed one after another on the relay, because a shot that carries on needs the one before it, and then they are laid
// back to back in an edit.
// Records: data/sequences/<id>.json, kept by Studio (listSequences, getSequence, saveSequence, deleteSequence).
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { inTurn } from './inturn.js'
import { applyOps } from './timeline.js'

export const SEQ_SHOTS = 12
export const SEQ_SECONDS = { min: 4, max: 15 }
export const SEQ_ASPECTS = ['16:9', '9:16', '1:1']
const now = () => new Date().toISOString()
const newId = () => randomUUID().slice(0, 8)
const round3 = (n) => +n.toFixed(3)
const DONE = ['success', 'error', 'cancelled']

const cleanShot = (s = {}, i = 0) => ({
  id: s.id || newId(),
  prompt: String(s.prompt || ''),
  seconds: Math.min(SEQ_SECONDS.max, Math.max(SEQ_SECONDS.min, Math.round(Number(s.seconds) || 5))),
  link: i > 0 && s.link !== 'cut' ? 'carry' : 'cut',
  picture: s.picture || null,
  job: s.job || null,
  key: s.key || null,
  clip: s.clip || null,
  clipKey: s.clipKey || null,
  error: s.error || null
})
const clean = (q) => ({
  ...q,
  name: String(q.name || '').trim() || '连续镜头',
  aspect: SEQ_ASPECTS.includes(q.aspect) ? q.aspect : '16:9',
  character: q.character || 'none',
  look: String(q.look || ''),
  shots: (q.shots?.length ? q.shots : [{}]).slice(0, SEQ_SHOTS).map(cleanShot)
})

// What a shot was filmed from: change any of it (or the clip it carries on from) and it is out of date.
export const shotKey = (q, i) => {
  const s = q.shots[i]
  return JSON.stringify([s.prompt, s.seconds, s.link, s.link === 'cut' ? s.picture : q.shots[i - 1]?.clip, q.aspect, q.character, q.look])
}

export class Sequences {
  constructor({ dataDir, studio, edits }) {
    this.dir = path.join(dataDir, 'sequences')
    this.studioOf = typeof studio === 'function' ? studio : () => studio
    this.edits = edits
  }
  get studio() {
    return this.studioOf()
  }
  work = (id) => path.join(this.dir, id)
  get = (id) => clean(this.studio.getSequence(id))
  write = (q) => this.studio.saveSequence(clean(q))

  list() {
    return this.studio.listSequences().map(clean).map((q) => ({ id: q.id, name: q.name, shots: q.shots.length, seconds: q.shots.reduce((n, s) => n + s.seconds, 0), filmed: q.shots.filter((s) => s.clip).length, video: q.shots.find((s) => s.clip)?.clip || null, updatedAt: q.updatedAt }))
  }
  create({ name = '', aspect, character, look } = {}) {
    return this.view(this.write({ id: newId(), name, aspect, character, look, shots: [{}, {}], createdAt: now() }).id)
  }
  // name, aspect, character, look, shots: [{ id?, prompt, seconds, link, picture }] (what was filmed stays with its shot)
  save(id, patch = {}) {
    const q = this.get(id)
    for (const k of ['name', 'aspect', 'character', 'look']) if (k in patch) q[k] = patch[k]
    if (Array.isArray(patch.shots)) {
      const had = new Map(q.shots.map((s) => [s.id, s]))
      q.shots = patch.shots.map((s) => ({ ...(had.get(s.id) || {}), id: s.id, prompt: s.prompt, seconds: s.seconds, link: s.link, picture: this.keep(id, s.picture) }))
    }
    this.write(q)
    return this.view(id)
  }
  // A shot's own opening picture, copied beside the sequence so it stays when the original goes.
  keep(id, file) {
    if (!file || file.startsWith(this.work(id))) return file || null
    if (!fs.existsSync(file)) throw new Error('那张图片已经不在了。')
    if (!/\.(png|jpe?g|webp)$/i.test(file)) throw new Error('请选 PNG、JPG 或 WebP 图片。')
    fs.mkdirSync(this.work(id), { recursive: true })
    const out = path.join(this.work(id), `open_${newId()}${path.extname(file).toLowerCase()}`)
    fs.copyFileSync(file, out)
    return out
  }
  delete(id) {
    this.studio.deleteSequence(id)
    fs.rmSync(this.work(id), { recursive: true, force: true })
    return true
  }

  // Films shot i. A shot that carries on opens on the last frame of the clip before it. spend: agreed in the window.
  // One at a time: a second press (another tab, the assistant) finds the shot busy.
  film(id, i, opts = {}) {
    return inTurn(`sequence:${id}`, () => this.filmNow(id, i, opts))
  }
  async filmNow(id, i, { spend = null }) {
    const q = this.get(id)
    const s = q.shots[i]
    if (!s) throw new Error(`没有第 ${Number(i) + 1} 个镜头。`)
    if (s.job) throw new Error(`第 ${Number(i) + 1} 个镜头正在拍，拍完再重拍。`)
    if (!s.prompt.trim()) throw new Error(`先写第 ${Number(i) + 1} 个镜头里发生了什么。`)
    if (s.link === 'carry' && !q.shots[i - 1].clip) throw new Error(`先拍好第 ${i} 个镜头：这个镜头要从它的最后一帧接着拍。`)
    const opening = s.link === 'carry' ? await this.lastFrame(id, q.shots[i - 1].clip) : s.picture
    const someone = q.character !== 'none'
    const prompt = [q.look.trim(), s.prompt.trim()].filter(Boolean).join('\n')
    const role = s.link === 'carry' ? '@image1 is the last frame of the shot before: this shot opens exactly on it and carries straight on, the same camera, people, clothes and light, with no cut.' : '@image1 is the first frame: the shot opens exactly on this picture.'
    if (!q.projectId) {
      q.projectId = this.studio.createProject(`${q.name} · 连续镜头`, id).id
      this.write(q)
    }
    // gone meanwhile (the shot was taken out, or the whole sequence): thrown before anything goes out
    const note = (patch) => {
      const now = this.get(id)
      const at = now.shots.findIndex((x) => x.id === s.id)
      if (at < 0) throw new Error('这个镜头已经从连续镜头里去掉了，所以没有拍。')
      Object.assign(now.shots[at], patch(now, at))
      this.write(now)
    }
    // noted before it goes out: a restart, or an answer that never came, doesn't leave it looking unfilmed
    let noted = false
    const onJob = (job) => (note((now, at) => ({ job: job.id, key: shotKey(now, at), error: null })), (noted = true))
    try {
      return await this.studio.generatePreviews({ projectId: q.projectId, mode: opening ? (someone ? 'reference' : 'frames') : 'text', prompt: opening && someone ? `${role}\n\n${prompt}` : prompt, media: opening ? [{ kind: 'picture', file: opening }] : [], character: q.character, aspect: q.aspect, seconds: s.seconds, previews: 1, spend, onJob })
    } catch (err) {
      // refused: the shot is as it was. One that may have been charged for stays on it, failed, and says so (refresh)
      if (noted && !err.job)
        try {
          note(() => ({ job: s.job, key: s.key, error: s.error }))
        } catch {} // gone meanwhile: nothing to put back
      throw err
    }
  }
  async lastFrame(id, clip) {
    fs.mkdirSync(this.work(id), { recursive: true })
    const out = path.join(this.work(id), `${path.basename(clip, path.extname(clip))}_last.png`)
    if (!fs.existsSync(out)) await this.edits.run(['-y', '-v', 'error', '-sseof', '-1', '-i', clip, '-map', '0:v:0', '-update', '1', '-c:v', 'png', out])
    return out
  }

  view(id) {
    const q = this.get(id)
    return { ...q, shots: q.shots.map((s, i) => ({ ...s, busy: !!s.job, fresh: !!s.clip && s.clipKey === shotKey(q, i), ready: s.link === 'cut' || !!q.shots[i - 1]?.clip })) }
  }
  // The view after asking the relay about the shot being made: its one take becomes the shot's clip.
  async refresh(id) {
    for (const s of this.get(id).shots) {
      if (!s.job) continue
      const j = await this.studio.followJob(s.job)
      if (!j || !DONE.includes(j.status)) continue
      const out = j.status === 'success' ? (j.outputs || []).find((o) => o.kind === 'preview') : null
      const file = out ? await this.studio.localCopy(out).catch(() => null) : null
      const q = this.get(id)
      const mine = q.shots.find((x) => x.id === s.id && x.job === s.job)
      if (!mine) continue
      Object.assign(mine, { job: null }, file ? { clip: file, clipKey: mine.key, error: null } : { error: j.error || (j.status === 'cancelled' ? '已取消。' : '这个镜头没有生成成功。') })
      this.write(q)
    }
    return this.view(id)
  }

  // A new edit: every filmed shot back to back, each with its own sound. A shot that carries on skips its first frame,
  // which is the last frame of the one before.
  async assemble(id) {
    const q = await this.refresh(id)
    const missing = q.shots.map((s, i) => (s.clip ? null : i + 1)).filter(Boolean)
    if (missing.length === q.shots.length) throw new Error('还没有拍好的镜头。')
    const e = this.edits.create(q.name)
    e.settings = { ...e.settings, format: q.aspect === '9:16' ? 'vertical' : q.aspect === '1:1' ? 'square' : '1080p', loudness: 'web' }
    const media = {}
    const ops = []
    let at = 0
    for (const s of q.shots) {
      if (!s.clip) continue
      const m = await this.edits.addMedia(s.clip, { type: 'sequence', from: id, shot: s.id })
      media[m.id] = m
      const from = s.link === 'carry' && at > 0 ? round3(1 / 24) : 0
      ops.push({ op: 'add_clip', media: m.id, track: 'V1', start: round3(at), in: from, out: m.duration })
      at += m.duration - from
    }
    const r = applyOps({ ...e, media }, ops)
    Object.assign(e, { clips: r.clips, media: r.media, tracks: r.tracks, markers: r.markers })
    this.edits.write(e)
    return { editId: e.id, missing }
  }
}
