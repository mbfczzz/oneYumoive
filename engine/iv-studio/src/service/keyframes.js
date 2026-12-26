// Keyframes: pictures in order become one video that moves from each picture to the next (and, looped, back to the
// first). Every move is its own shot on the relay, first frame one picture and last frame the next, so neighbouring
// moves meet on the same picture and join back to back in Edit without a jump.
// The pure parts (the moves, timing, prompts, keys) need no relay.
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { writeWhole } from './listfile.js'
import { inDoubt, STILL } from './failures.js'
import { inTurn } from './inturn.js'
import { applyOps } from './timeline.js'

export const KF_SOUNDS = ['song', 'h3', 'silent'] // h3: the moves' own sound
export const KF_ASPECTS = ['16:9', '9:16', '1:1']
export const KF_PICTURES = 24
export const KF_MIN = 4 // seconds a move takes, at least
export const KF_MAX = 15
export const KF_DEFAULTS = { loop: false, pace: 4, sound: 'silent', aspect: '16:9' }
const PICTURE = /\.(png|jpe?g|webp|bmp)$/i
const round3 = (n) => +n.toFixed(3)
const now = () => new Date().toISOString()
const newId = () => randomUUID().slice(0, 6)
const readJson = (file, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
}

// The moves: picture n -> n+1, and with loop the last back to the first. Each keeps its own seconds and line
// (kf.moveSet, by "fromId>toId", so they follow the pictures through a reorder).
export function movesOf(kf) {
  const pics = kf.pictures || []
  const pairs = pics.slice(0, -1).map((p, i) => [p, pics[i + 1]])
  if (kf.loop && pics.length >= 2) pairs.push([pics.at(-1), pics[0]])
  return pairs.map(([from, to], i) => {
    const key = `${from.id}>${to.id}`
    const set = kf.moveSet?.[key] || {}
    const seconds = Math.min(KF_MAX, Math.max(KF_MIN, Number(set.seconds) || Number(kf.pace) || KF_DEFAULTS.pace))
    return { index: i, key, from, to, seconds: round3(seconds), line: set.line || '', loopBack: kf.loop && i === pairs.length - 1 }
  })
}

export const totalSeconds = (moves) => round3(moves.reduce((s, m) => s + m.seconds, 0))

// The prompt of a move: the whole video's idea and the move's own line.
export function movePrompt(kf, move) {
  const parts = [kf.idea?.trim(), move?.line?.trim()].filter(Boolean)
  return parts.join(' ') || 'The picture comes to life with gentle, natural motion and a slow camera move, flowing smoothly into the next picture.'
}

// What a move depends on: change any of it and the move is changed since it was filmed.
export const moveKey = (kf, move) => JSON.stringify([move.from.file, move.to.file, move.seconds, movePrompt(kf, move), kf.aspect])

const clean = (kf) => ({
  ...kf,
  sound: KF_SOUNDS.includes(kf.sound) ? kf.sound : KF_DEFAULTS.sound,
  aspect: KF_ASPECTS.includes(kf.aspect) ? kf.aspect : KF_DEFAULTS.aspect,
  pace: Math.min(KF_MAX, Math.max(KF_MIN, Number(kf.pace) || KF_DEFAULTS.pace)),
  loop: !!kf.loop
})

export class Keyframes {
  // studio: Studio, or a function returning the current one; edits: Edits (create, addMedia, write)
  constructor({ dataDir, studio, edits }) {
    this.dir = path.join(dataDir, 'keyframes')
    this.studioOf = typeof studio === 'function' ? studio : () => studio
    this.edits = edits
  }
  get studio() {
    return this.studioOf()
  }
  file = (id) => path.join(this.dir, `${id}.json`)
  work = (id) => path.join(this.dir, id)

  list() {
    if (!fs.existsSync(this.dir)) return []
    return fs
      .readdirSync(this.dir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => readJson(path.join(this.dir, f), null))
      .filter(Boolean)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((k) => ({ id: k.id, name: k.name, pictures: k.pictures.length, cover: k.pictures[0]?.file || null, loop: k.loop, updatedAt: k.updatedAt }))
  }
  get(id) {
    const k = readJson(this.file(id), null)
    if (!k) throw new Error(`No keyframes video ${id}`)
    return k
  }
  write(k) {
    k.updatedAt = now()
    writeWhole(this.file(k.id), clean(k))
    return k
  }

  create({ name = '', pictures = [], idea = '', ...settings } = {}) {
    const k = clean({ ...KF_DEFAULTS, ...settings, id: randomUUID().slice(0, 8), name: name.trim() || 'Keyframes', idea, pictures: [], moveSet: {}, jobs: {}, song: null, projectId: null, edits: [], createdAt: now() })
    this.write(k)
    if (pictures.length) this.addPictures(k.id, pictures)
    if (settings.song) this.setSong(k.id, settings.song)
    return this.get(k.id)
  }
  // Pictures are copied into the keyframes folder, so they stay when the originals move.
  addPictures(id, files) {
    const k = this.get(id)
    for (const f of files) {
      if (k.pictures.length >= KF_PICTURES) throw new Error(`${KF_PICTURES} pictures at most.`)
      if (!f || !fs.existsSync(f)) throw new Error(`Not found: ${f}`)
      if (!PICTURE.test(f)) throw new Error(`Not a picture: ${path.basename(f)}`)
      const pid = newId()
      const dir = path.join(this.work(id), 'pictures')
      fs.mkdirSync(dir, { recursive: true })
      const copy = path.join(dir, `${pid}${path.extname(f).toLowerCase()}`)
      fs.copyFileSync(f, copy)
      k.pictures.push({ id: pid, file: copy, name: path.basename(f).replace(/\.[^.]+$/, '') })
    }
    return this.write(k)
  }
  removePicture(id, pid) {
    const k = this.get(id)
    const p = k.pictures.find((x) => x.id === pid)
    if (!p) return k
    k.pictures = k.pictures.filter((x) => x.id !== pid)
    if (p.file.startsWith(this.work(id))) fs.rmSync(p.file, { force: true })
    return this.write(k)
  }
  // order: picture ids in their new order (all of them)
  reorder(id, order) {
    const k = this.get(id)
    const byId = new Map(k.pictures.map((p) => [p.id, p]))
    if (order.length !== k.pictures.length || !order.every((x) => byId.has(x))) throw new Error('Give every picture once, in the new order.')
    k.pictures = order.map((x) => byId.get(x))
    return this.write(k)
  }
  setSong(id, song) {
    const k = this.get(id)
    if (song && (!song.file || !fs.existsSync(song.file))) throw new Error('Pick a song.')
    k.song = song ? { file: song.file, name: song.name || path.basename(song.file) } : null
    if (song && k.sound === 'silent') k.sound = 'song'
    if (!song && k.sound === 'song') k.sound = 'silent'
    return this.write(k)
  }
  // name, idea, loop, pace, sound, aspect; move: { key, seconds, line }
  save(id, { move, ...patch } = {}) {
    const k = this.get(id)
    for (const f of ['name', 'idea', 'loop', 'pace', 'sound', 'aspect']) if (f in patch) k[f] = patch[f]
    if (move?.key) {
      const cur = k.moveSet[move.key] || {}
      k.moveSet[move.key] = { ...cur, ...('seconds' in move ? { seconds: move.seconds == null ? undefined : Math.min(KF_MAX, Math.max(KF_MIN, Number(move.seconds))) } : {}), ...('line' in move ? { line: String(move.line || '') } : {}) }
    }
    return this.write(k)
  }
  delete(id) {
    const k = readJson(this.file(id), null)
    if (this.studio.going(k?.projectId)) throw new Error(STILL)
    if (k?.projectId) {
      try {
        this.studio.deleteProject(k.projectId)
      } catch {}
    }
    fs.rmSync(this.file(id), { force: true })
    fs.rmSync(this.work(id), { recursive: true, force: true })
    return true
  }

  project(k) {
    if (!k.projectId) k.projectId = this.studio.createProject(`${k.name}（关键帧）`, null, null, 'keyframes').id
    return k.projectId
  }

  // Films one move, or with index null every move that isn't filmed from its current pictures (one the relay may have
  // charged for although it failed is only filmed when it is asked for by itself). spend: agreed in the
  // window, which showed the price of just these moves. One filming of a video at a time: a second press (another tab,
  // the assistant) waits for the first and films only what that one left.
  film(id, index = null, opts = {}) {
    return inTurn(`keyframes:${id}`, () => this.filmNow(id, index, opts))
  }
  async filmNow(id, index, { spend = null } = {}) {
    const v = this.view(id)
    if (v.pictures.length < 2) throw new Error('Add at least two pictures.')
    if (index != null && !v.moves[index]) throw new Error(`No move ${Number(index) + 1}.`)
    if (index != null && v.moves[index].state.busy) throw new Error('这一段正在生成，做完再重拍。')
    const want = index != null ? [v.moves[index]] : v.moves.filter((m) => !m.state.fresh && !m.state.busy && !m.state.doubt)
    const started = []
    for (const move of want) {
      const k = this.get(id)
      if (!k.projectId) this.write((this.project(k), k))
      const was = k.jobs[move.key]
      // noted before it goes out: a restart, or an answer that never came, doesn't leave it looking unfilmed
      let mine = null
      const note = (job, entry) => {
        const now = this.get(id)
        if (entry) now.jobs[move.key] = entry
        else delete now.jobs[move.key]
        now.jobLog = [...(now.jobLog || []).filter((x) => x !== job), ...(entry === was ? [] : [job])]
        this.write(now)
      }
      const onJob = (j) => note((mine = j.id), { previews: j.id, finish: null, key: moveKey(k, move), ...(was?.finish ? { before: { finish: was.finish, key: was.key } } : {}) })
      try {
        await this.studio.generatePreviews({ projectId: k.projectId, aspect: k.aspect, character: 'none', mode: 'frames', prompt: movePrompt(k, move), seconds: move.seconds, previews: 1, media: [{ kind: 'picture', file: move.from.file }, { kind: 'picture', file: move.to.file }], audio: k.sound === 'h3', spend, onJob })
      } catch (err) {
        // refused: the move is as it was. One that may have been charged for stays on it, failed, and says so
        if (mine && !err.job && this.get(id).jobs[move.key]?.previews === mine) note(mine, was)
        throw err
      }
      started.push({ index: move.index, jobId: mine })
    }
    return { started }
  }

  // The keyframes video plus each move's state.
  view(id) {
    const k = this.get(id)
    const job = (jid) => {
      if (!jid) return null
      try {
        return this.studio.publicJob(this.studio.getJob(jid, { refresh: false }))
      } catch {
        return null
      }
    }
    const moves = movesOf(k).map((m) => {
      const rec = k.jobs[m.key]
      const take = job(rec?.previews)
      // a take that failed leaves the clip filmed before it
      const failed = take && ['error', 'cancelled'].includes(take.status)
      const used = failed && rec.before ? rec.before : rec
      const clip = job(used?.finish)?.outputs?.find((o) => o.kind === 'final') || null
      const keyNow = moveKey(k, m)
      return { ...m, state: { take, clip, fresh: !!(clip && used.key === keyNow), changed: !!used?.key && used.key !== keyNow, busy: !!(take && !['success', 'error', 'cancelled'].includes(take.status)), error: failed ? take.error || '这一段没有生成成功。' : null, doubt: !!failed && inDoubt(take.error) } }
    })
    return { ...k, moves, seconds: totalSeconds(moves), finished: moves.filter((m) => m.state.fresh).length, parts: moves.length }
  }
  // The view after asking the relay about the moves still being made; a move's one take is its final, free.
  async refresh(id) {
    for (const key of Object.keys(this.get(id).jobs)) {
      const rec = this.get(id).jobs[key]
      if (!rec?.previews || rec.finish) continue
      try {
        const j = await this.studio.refreshJob(rec.previews)
        if (j.status !== 'success') continue
        const f = await this.studio.finishCandidate({ jobId: j.id, candidate: 1, way: 'take' })
        const k = this.get(id)
        if (k.jobs[key]?.previews !== j.id) continue
        k.jobs[key].finish = f.id
        delete k.jobs[key].before
        this.write(k)
      } catch {}
    }
    return this.view(id)
  }

  // A new edit: the moves back to back on V1; the song on A1 from 0 (their own sound muted), or their own sound, or
  // silence.
  async assemble(id, { name = null } = {}) {
    const v = await this.refresh(id)
    if (!v.moves.length) throw new Error('Add at least two pictures.')
    const missing = v.moves.filter((m) => !m.state.fresh).map((m) => m.index + 1)
    if (missing.length) throw new Error(`第 ${missing.join('、')} 段还没拍好，先把它拍完。`)
    const files = v.moves.map((m) => m.state.clip.path)
    const e = this.edits.create(name || `${v.name}（关键帧）`)
    e.settings = { ...e.settings, format: v.aspect === '9:16' ? 'vertical' : v.aspect === '1:1' ? 'square' : '1080p', loudness: 'web' }
    const media = {}
    const ops = []
    let at = 0
    const mute = v.sound !== 'h3'
    for (const f of files) {
      const md = await this.edits.addMedia(f, { type: 'keyframes', from: v.id })
      media[md.id] = md
      ops.push({ op: 'add_clip', media: md.id, track: 'V1', start: round3(at), in: 0, out: md.duration, muted: mute })
      at += md.duration || 0
    }
    if (v.sound === 'song' && v.song?.file && fs.existsSync(v.song.file)) {
      const s = await this.edits.addMedia(v.song.file, { type: 'file' })
      media[s.id] = s
      ops.push({ op: 'add_clip', media: s.id, track: 'A1', start: 0, in: 0, out: Math.min(at, s.duration || at), fadeOut: Math.min(1.5, at / 4) })
    }
    const r = applyOps({ ...e, media }, ops)
    Object.assign(e, { clips: r.clips, media: r.media, tracks: r.tracks, markers: r.markers })
    this.edits.write(e)
    const k = this.get(id)
    k.edits = [...(k.edits || []), { id: e.id, createdAt: now() }]
    this.write(k)
    return { editId: e.id, seconds: round3(at) }
  }
}
