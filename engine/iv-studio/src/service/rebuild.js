// Rebuild: a video the person made (or may rework) taken apart and made again. The reader (reader.js) splits it into
// shots with frames, contact sheets, caption changes, beat and loudness; the writer says what each shot is and a plan
// is drafted from that; the person changes and approves the plan; the relay's picture model takes the writing out of
// the remade shots' frames (and paints anything swapped in); the person approves the frames; every shot is filmed
// between its frames; and the first cut puts every shot back in its slot in an Edit, captions as titles and the
// original sound as a guide.
//   rebuild/<id>/rebuild.json  the project; source.<ext>, shots/, reading.json, frames/, takes/, cut/
// Routes: h3 (film it again; the name is from older plans), still (a picture with a slow push), keep (the original
// footage), own (the person's own clip). Nothing is made before the plan is approved, no shot before the frames are,
// and pictures and shots only with the spend agreed in the window.
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { writeWhole } from './listfile.js'
import { FORMATS } from './edits.js'
import { askWriter, writerModel } from './writer.js'
import { IMAGE_ASPECTS } from './images.js'
import { inDoubt, STILL } from './failures.js'
import { inTurn } from './inturn.js'
import { probe } from './media.js'
import { applyOps } from './timeline.js'

export const KINDS = ['ai_video', 'live', 'code_graphics', 'screen', 'still', 'film_clip', 'unsure']
export const ROUTES = ['h3', 'still', 'keep', 'own']
export const WHERE = ['top', 'middle', 'bottom']
export const NO_TEXT = 'There is no writing anywhere in the picture.'
export const CLEAN_TEXT = 'Remove every caption, title, label, sticker and on-screen text. Keep everything else exactly as it is: people, objects, framing, light and colours.'
export const GUIDE_WARNING = "A1 is the reference video's own sound, as a guide. Replace it before you publish."
export const MAX_SECONDS = 120
const FILM_MIN = 4 // seconds, the shortest take every video model makes
const FILM_MAX = 15
const FILM_ASPECTS = ['16:9', '9:16', '1:1', '4:3', '3:4']
const DONE = ['success', 'error', 'cancelled']
const RIGHTS = 'Rebuild is for video you made or have the right to rework. Confirm that (rights: true) to go on.'

const r3 = (v) => Math.round(v * 1000) / 1000
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const now = () => new Date().toISOString()
const pad3 = (k) => String(k).padStart(3, '0')
// the takes the relay is still making: [[shot, take]]
const making = (r) => Object.entries(r.takes || {}).filter(([, t]) => t.job && !t.final && !DONE.includes(t.status))
const readJson = (file, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
}
const ratioOf = (key) => {
  const [a, b] = key.split(':').map(Number)
  return a / b
}
const nearestKey = (keys, r) => keys.reduce((best, k) => (Math.abs(Math.log(ratioOf(k) / r)) < Math.abs(Math.log(ratioOf(best) / r)) ? k : best), keys[0])

// ---------- rules ----------
export const defaultRoute = (kind) => (kind === 'ai_video' ? 'h3' : kind === 'still' ? 'still' : 'keep')

// How a shot of `duration` seconds is filmed: whole seconds, FILM_MIN at least. Long enough that the cut slows it down at
// most 1.25x: then it gets the first and the last frame. A shot so short that its take would need more than a 1.25x
// speed-up is filmed from the first frame only, with the action written to happen at once, and the cut keeps its first
// `trimTo` seconds.
export function takeLength(duration) {
  const seconds = Math.max(FILM_MIN, Math.ceil(duration / 1.25))
  const short = seconds / duration > 1.25
  return { seconds, short, useLast: !short, trimTo: short ? r3(duration) : null, tooLong: seconds > FILM_MAX }
}

// A take of takeSeconds played into a slot of slotSeconds: the speed (slowed at most 1.25x, sped up at most 3x),
// and whether it's then trimmed (true) or held on its last frame.
export function retime(takeSeconds, slotSeconds) {
  const speed = r3(clamp(takeSeconds / slotSeconds, 1 / 1.25, 3))
  return { speed, trim: takeSeconds / speed > slotSeconds + 0.001 }
}

// The captions the reading found, as titles on T1 at their place in the film (a caption's from/to are seconds
// into its shot).
export function captionsToTitles(shots) {
  const out = []
  for (const s of shots) {
    for (const c of s.reading?.captions || []) {
      const text = String(c.text || '').trim()
      if (!text) continue
      const from = clamp(Number(c.from) || 0, 0, s.duration)
      const to = clamp(Number(c.to) || s.duration, from, s.duration)
      out.push({ op: 'add_title', content: text, start: r3(s.start + from), duration: r3(Math.max(0.3, to - from)), position: c.where === 'middle' ? 'center' : c.where === 'top' ? 'top' : 'bottom', box: true, size: 5, fadeIn: 0, fadeOut: 0 })
    }
  }
  return out
}

// The Edit format nearest the video's shape (4K has 1080p's shape, so it's never picked).
export function formatFor(width, height) {
  const r = width && height ? width / height : 16 / 9
  const ratios = { '1080p': 16 / 9, vertical: 9 / 16, square: 1 }
  return Object.keys(ratios).reduce((best, k) => (Math.abs(Math.log(ratios[k] / r)) < Math.abs(Math.log(ratios[best] / r)) ? k : best), '1080p')
}

// ffmpeg's video filter for one shot's piece of the cut: the take's first trimTo seconds (when it's short),
// played at speed, fitted to the edit's frame, and held on its last frame or cut to exactly the slot.
export function segmentFilter({ trimTo = null, speed = 1, slot, width, height }) {
  return [
    trimTo && `trim=duration=${trimTo.toFixed(3)}`,
    `setpts=(PTS-STARTPTS)/${speed.toFixed(3)}`,
    'fps=24',
    `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:black,setsar=1`,
    `tpad=stop_mode=clone:stop_duration=${slot.toFixed(3)},trim=duration=${slot.toFixed(3)},setpts=PTS-STARTPTS`,
    'format=yuv420p'
  ].filter(Boolean).join(',')
}
// The same for its sound, so it lines up if someone unmutes it.
export function segmentAudio({ trimTo = null, speed = 1, slot }) {
  return [trimTo && `atrim=duration=${trimTo.toFixed(3)}`, 'asetpts=PTS-STARTPTS', Math.abs(speed - 1) > 0.001 && `atempo=${speed.toFixed(3)}`, `apad,atrim=duration=${slot.toFixed(3)}`, 'aresample=48000'].filter(Boolean).join(',')
}

const swapOf = (swap, exists, where = 'swap') => {
  if (!swap) return null
  const ask = String(swap.ask || '').trim()
  if (!ask) throw new Error(`${where}: say what changes (ask).`)
  if (swap.picture && !exists(swap.picture)) throw new Error(`${where}: picture not found: ${swap.picture}`)
  const out = { ask, picture: swap.picture || null }
  return out
}
// What the painter sees of a swap.
const paintKey = (swap) => JSON.stringify(swap ? { ask: swap.ask, picture: swap.picture || null } : null)

// Checks a plan against the rebuild's shots; returns it tidied, or throws naming the shot.
export function validatePlan(rebuild, plan, { exists = fs.existsSync } = {}) {
  const given = new Map()
  for (const p of plan?.shots || []) {
    const k = Number(p.index)
    if (!rebuild.shots.some((s) => s.index === k)) throw new Error(`There's no shot ${p.index}; the shots run 1 to ${rebuild.shots.length}.`)
    if (given.has(k)) throw new Error(`Shot ${k} is in the plan twice.`)
    given.set(k, p)
  }
  const shots = rebuild.shots.map((s) => {
    const p = given.get(s.index)
    const where = `Shot ${s.index}`
    if (!p) throw new Error(`${where} has no route in the plan (${ROUTES.join(', ')}).`)
    if (!ROUTES.includes(p.route)) throw new Error(`${where}: route is ${ROUTES.join(', ')}.`)
    const out = { index: s.index, route: p.route, prompt: null, file: null, h3: null, note: p.note || null }
    if (p.route === 'h3') {
      const L = takeLength(s.duration)
      if (L.tooLong) throw new Error(`${where} is too long for one take (about 18 s and up): split it, or keep it.`)
      const prompt = String(p.prompt || '').trim()
      if (!prompt) throw new Error(`${where}: a shot that is filmed again needs its prompt.`)
      Object.assign(out, { prompt: prompt.includes(NO_TEXT) ? prompt : `${prompt} ${NO_TEXT}`, h3: L })
    }
    if (p.route === 'own') {
      if (!p.file || !exists(p.file)) throw new Error(`${where}: your own clip wasn't found${p.file ? `: ${p.file}` : ' (file)'}.`)
      out.file = p.file
    }
    return out
  })
  return { swap: plan?.swap !== undefined ? swapOf(plan.swap, exists, 'plan.swap') : swapOf(rebuild.swap, exists), shots, notes: plan?.notes || '' }
}

// The plan the readings suggest: AI video and animated pictures are filmed again, everything else stays; with a swap,
// every shot with people or places in it is filmed again, so the change shows all through. A shot too long for one take
// stays as it is.
export function draftPlan(r) {
  const swap = r.plan ? r.plan.swap : r.swap
  return {
    swap,
    shots: r.shots.map((s) => {
      const x = s.reading || {}
      let route = swap && ['ai_video', 'live', 'film_clip', 'unsure'].includes(x.kind) ? 'h3' : defaultRoute(x.kind)
      const L = takeLength(s.duration)
      if (route === 'h3' && L.tooLong) route = 'keep'
      return { index: s.index, route, ...(route === 'h3' ? { prompt: draftPrompt(s, swap) } : {}) }
    }),
    notes: ''
  }
}
export function draftPrompt(s, swap = null) {
  const x = s.reading || {}
  const end = (t) => (t && !/[.!?。！？]$/.test(t) ? `${t}.` : t)
  return [end(String(x.description || '').trim() || 'The shot carries on from its first frame'), swap && end(`Changed from the original: ${swap.ask}`), x.camera && end(`Camera: ${x.camera}`), x.light && end(`Light: ${x.light}`), takeLength(s.duration).short && 'The action happens at once, in the first second.', NO_TEXT].filter(Boolean).join(' ')
}

// ---------- the writer: what each shot is ----------
const answerSchema = () => ({
  type: 'object',
  properties: {
    kind: { type: 'string', enum: KINDS },
    why: { type: 'string' },
    description: { type: 'string' },
    captions: { type: 'array', items: { type: 'object', properties: { text: { type: 'string' }, from: { type: 'number' }, to: { type: 'number' }, where: { type: 'string', enum: WHERE } }, required: ['text', 'from', 'to', 'where'], additionalProperties: false } },
    stickers: { type: 'array', items: { type: 'string' } },
    camera: { type: 'string' },
    light: { type: 'string' }
  },
  required: ['kind', 'why', 'description', 'captions', 'stickers', 'camera', 'light'],
  additionalProperties: false
})
const WRITER_SYSTEM = `You look at one shot of a short video and say what it is, so it can be made again.
kind: ai_video (made with an AI video model: smooth, dreamlike, too-perfect skin, morphing details), live (filmed with a camera), code_graphics (animated text, shapes or charts made in software), screen (a screen recording), still (one picture, perhaps with a slow push), film_clip (from a film or show), unsure (you can't tell; say so rather than guess).
why: the signs you saw. description: in English, concretely, what's in the picture and what moves: subject, clothes, place, framing, the action from start to end. It is the raw material for a video prompt, so leave the writing out of it.
captions: every piece of writing laid over the picture, word for word, with when it shows (seconds into the shot) and where (top, middle, bottom). stickers: emoji, arrows, logos laid on top. camera: how the camera moves (static, push in, pan left...). light: the light in a few words.`

// ---------- the service ----------
export class Rebuilds {
  constructor({ dataDir, reader, studio, images, edits, onLog }) {
    this.dir = path.join(dataDir, 'rebuild')
    Object.assign(this, { reader, studio, images, edits })
    this.onLog = onLog || (() => {})
  }

  file = (id) => path.join(this.dir, id, 'rebuild.json')
  folder = (id, ...more) => path.join(this.dir, id, ...more)
  list() {
    if (!fs.existsSync(this.dir)) return []
    return fs
      .readdirSync(this.dir)
      .map((id) => readJson(this.file(id), null))
      .filter(Boolean)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((r) => ({ id: r.id, name: r.name, status: r.status, shots: r.shots.length, seconds: r3(r.source.duration), cover: r.shots[0]?.middle || null, editId: r.editId, updatedAt: r.updatedAt }))
  }
  get(id) {
    const r = readJson(this.file(id), null)
    if (!r) throw new Error(`No rebuild ${id}`)
    return r
  }
  write(r) {
    r.updatedAt = now()
    return writeWhole(this.file(r.id), r)
  }
  async remove(id) {
    if (fs.existsSync(this.file(id)) && (making(await this.refresh(id)).length || this.images?.going(`rebuild:${id}`))) throw new Error(STILL)
    fs.rmSync(this.folder(id), { recursive: true, force: true })
    return true
  }
  shot(r, index) {
    const s = r.shots.find((x) => x.index === Number(index))
    if (!s) throw new Error(`There's no shot ${index}; the shots run 1 to ${r.shots.length}.`)
    return s
  }

  // ---------- 1 read ----------
  async read({ file, name, rights, swap = null }) {
    if (rights !== true) throw new Error(RIGHTS)
    if (!file || !fs.existsSync(file)) throw new Error(`File not found: ${file}`)
    const ffprobe = this.reader.ffprobe || this.edits?.ffprobe
    if (ffprobe) {
      const info = await probe(ffprobe, file)
      if (info.kind !== 'video') throw new Error(`${path.basename(file)} isn't a video.`)
      if (info.duration > MAX_SECONDS) throw new Error(`Rebuild takes videos up to ${MAX_SECONDS / 60} minutes; this one is ${Math.round(info.duration)} s. Trim it first.`)
    }
    const swapped = swapOf(swap, fs.existsSync)
    const id = randomUUID().slice(0, 8)
    const dir = this.folder(id)
    fs.mkdirSync(dir, { recursive: true })
    const source = path.join(dir, `source${path.extname(file).toLowerCase() || '.mp4'}`)
    fs.copyFileSync(file, source)
    let reading
    try {
      reading = await this.reader.read(source, dir)
    } catch (err) {
      fs.rmSync(dir, { recursive: true, force: true })
      throw err
    }
    if (reading.source.duration > MAX_SECONDS) {
      fs.rmSync(dir, { recursive: true, force: true })
      throw new Error(`Rebuild takes videos up to ${MAX_SECONDS / 60} minutes.`)
    }
    return this.write({
      id,
      name: String(name || '').trim() || path.parse(file).name,
      createdAt: now(),
      rightsConfirmedAt: now(),
      original: file,
      swap: swapped,
      source: reading.source,
      music: reading.music,
      loudness: reading.loudness,
      silences: reading.silences,
      shots: reading.shots.map((s) => ({ ...s, reading: null })),
      status: 'reading',
      plan: null,
      planApprovedAt: null,
      framesApprovedAt: null,
      frames: {},
      takes: {},
      editId: null
    })
  }

  // ---------- 2 what each shot is ----------
  // answers: [{ index, kind, why, description, captions: [{ text, from, to, where }], stickers, camera, light }]
  saveReading(id, answers) {
    const r = this.get(id)
    if (r.status === 'rendering') throw new Error('The shots are rendering from the approved plan. Wait for them first.')
    for (const a of answers || []) {
      const s = this.shot(r, a.index)
      if (!KINDS.includes(a.kind)) throw new Error(`Shot ${s.index}: kind is ${KINDS.join(', ')}.`)
      const captions = (a.captions || []).map((c) => {
        const text = String(c.text || '').trim()
        const from = r3(clamp(Number(c.from) || 0, 0, s.duration))
        return { text, from, to: r3(clamp(c.to == null ? s.duration : Number(c.to), from, s.duration)), where: WHERE.includes(c.where) ? c.where : 'bottom' }
      }).filter((c) => c.text)
      const stickers = (Array.isArray(a.stickers) ? a.stickers : a.stickers ? [a.stickers] : []).map(String).filter((x) => x.trim())
      s.reading = { kind: a.kind, why: String(a.why || ''), description: String(a.description || ''), captions, stickers, camera: String(a.camera || ''), light: String(a.light || '') }
    }
    if (r.shots.every((s) => s.reading) && r.status === 'reading') r.status = 'planning'
    return this.write(r)
  }

  // The writer from Settings looks at each shot still unread (or the ones in only) and answers for it.
  async readWithWriter(id, { only = null } = {}) {
    const r = this.get(id)
    // the shots are read from pictures: a writer that can't see says so before anything is sent
    writerModel({ eyes: '看懂原片' })
    const todo = r.shots.filter((s) => (only ? only.includes(s.index) : !s.reading))
    const answers = []
    for (const s of todo) {
      this.onLog(`Reading shot ${s.index}…`)
      const images = [['sheet.jpg', s.sheet], ['first.jpg', s.first], ['last.jpg', s.last]].map(([name, f]) => ({ name, data: fs.readFileSync(f).toString('base64') }))
      const user = [
        `Shot ${s.index} of ${r.shots.length}: ${s.start.toFixed(2)} to ${s.end.toFixed(2)} s (${s.duration.toFixed(2)} s) of a ${r.source.width}x${r.source.height} video.`,
        'Pictures: sheet.jpg (its first, middle and last frame side by side), first.jpg, last.jpg.',
        s.bandTop.length && `Something changes in the top band at ${s.bandTop.map((t) => (t - s.start).toFixed(2)).join(', ')} s into the shot (a caption coming or going?).`,
        s.bandBottom.length && `Something changes in the bottom band at ${s.bandBottom.map((t) => (t - s.start).toFixed(2)).join(', ')} s into the shot.`,
        'Answer as JSON.'
      ].filter(Boolean).join('\n')
      const a = await askWriter({ system: WRITER_SYSTEM, user, schema: answerSchema(), images, temperature: 0.2 })
      answers.push({ ...a, index: s.index })
    }
    const saved = this.saveReading(id, answers)
    return saved.shots.every((s) => s.reading) && !saved.plan ? this.savePlan(id, draftPlan(saved)) : saved
  }
  // ---------- 3 the plan ----------
  // plan: { swap?: { ask, picture? } | null, shots: [{ index, route, prompt?, file? }], notes? }
  savePlan(id, plan) {
    const r = this.get(id)
    if (r.status === 'rendering') throw new Error('The shots are rendering from the approved plan. Wait for them (get_rebuild), then change the plan.')
    const next = validatePlan(r, plan)
    const before = new Map((r.plan?.shots || []).map((p) => [p.index, p]))
    // a changed swap repaints every frame; a shot whose route or prompt changed loses its take
    if (paintKey(next.swap) !== paintKey(r.plan ? r.plan.swap : r.swap)) r.frames = {}
    for (const p of next.shots) {
      const b = before.get(p.index)
      if (p.route !== 'h3') delete r.frames[p.index]
      if (!b || b.route !== p.route || b.prompt !== p.prompt || !r.frames[p.index]) delete r.takes[p.index]
    }
    r.plan = { ...next, savedAt: now() }
    r.swap = next.swap
    r.planApprovedAt = null
    r.framesApprovedAt = null
    r.status = 'planning'
    return this.write(r)
  }
  // One shot of the plan changed in the window: its route, prompt or clip.
  setShot(id, index, patch = {}) {
    const r = this.get(id)
    if (!r.plan) throw new Error('Write the plan first.')
    const s = this.shot(r, index)
    const shots = r.plan.shots.map((p) => {
      if (p.index !== s.index) return p
      const next = { ...p, ...('route' in patch ? { route: patch.route } : {}), ...('prompt' in patch ? { prompt: patch.prompt } : {}), ...('file' in patch ? { file: patch.file } : {}) }
      if (next.route === 'h3' && !String(next.prompt || '').trim()) next.prompt = draftPrompt(s, r.plan.swap)
      return next
    })
    return this.savePlan(id, { ...r.plan, shots })
  }
  approvePlan(id) {
    const r = this.get(id)
    if (!r.plan) throw new Error('Write the plan first.')
    r.planApprovedAt = now()
    r.status = 'approved'
    return this.write(r)
  }
  h3Shots = (r) => (r.plan?.shots || []).filter((p) => p.route === 'h3')

  // ---------- 4 the frames ----------
  // The first (and, for longer shots, the last) frame of each remade shot, with any writing painted out and the swap
  // painted in. A shot with no writing and no swap keeps its frames. model: a picture model that edits; spend: agreed in
  // the window (framesToPaint is how many pictures that is).
  framesToPaint(r, only = null) {
    const swap = r.plan?.swap
    return this.h3Shots(r).filter((p) => (only ? only.includes(p.index) : !r.frames[p.index])).reduce((n, p) => {
      const s = this.shot(r, p.index)
      return n + (swap || s.reading?.captions?.length || s.reading?.stickers?.length ? (p.h3.useLast ? 2 : 1) : 0)
    }, 0)
  }
  // One painting or filming of a rebuild at a time: a second press (another tab, the assistant) waits for the first and
  // does only what that one left.
  makeFrames(id, opts = {}) {
    return inTurn(`rebuild:${id}`, () => this.paintFrames(id, opts))
  }
  async paintFrames(id, { only = null, model = null, spend = null }) {
    let r = this.get(id)
    if (!r.planApprovedAt) throw new Error("The plan needs the person's OK first (approve_rebuild_plan once they say yes).")
    if (r.status === 'rendering') throw new Error('The shots are rendering. Wait for them first.')
    const todo = this.h3Shots(r).filter((p) => (only ? only.includes(p.index) : !r.frames[p.index]))
    const aspect = nearestKey(Object.keys(IMAGE_ASPECTS), r.source.width / r.source.height)
    const images = typeof this.images === 'function' ? this.images() : this.images
    if (this.framesToPaint(r, only) && !model) throw new Error('先选一个能改图的图片模型。')
    const failed = [] // one that can't be painted doesn't keep the others waiting
    for (const p of todo)
      try {
        await this.paintShot(r.id, p, { images, model, spend, aspect })
      } catch (err) {
        failed.push(`镜头 ${p.index}：${err.message}`)
      }
    if (failed.length) throw new Error(failed.join(' '))
    return this.get(id)
  }
  // One shot's first frame, and its last when the take lands on it: painted when something in them changes
  async paintShot(id, p, { images, model, spend, aspect }) {
    let r = this.get(id)
    const s = this.shot(r, p.index)
    const ends = p.h3.useLast ? ['first', 'last'] : ['first']
    const swap = r.plan.swap
    const edit = !!swap || !!s.reading?.captions?.length || !!s.reading?.stickers?.length
    const seed = Math.floor(Math.random() * 1e9)
    const got = { first: null, last: null, original: { first: s.first, last: p.h3.useLast ? s.last : null }, edited: edit, seed: edit ? seed : null }
    const sets = []
    for (const end of ends) {
      let file = s[end]
      if (edit) {
        this.onLog(`Painting shot ${s.index}'s ${end} frame…`)
        const set = await images.create({ mode: 'edit', model, spend, prompt: swap ? `${CLEAN_TEXT} Then: ${swap.ask}` : CLEAN_TEXT, refs: [s[end], swap?.picture].filter(Boolean), count: 1, seed, keepAspect: true, aspect, name: `重制 · 镜头 ${s.index} ${end === 'first' ? '首帧' : '尾帧'}`, tag: `rebuild:${id}`, once: `rebuild:${id}:${s.index}:${end}` })
        const made = await images.settled(set.id)
        const done = made.files?.[0]
        if (!done) throw new Error(made.error || '图片模型没有交回画面。')
        sets.push(set.id)
        fs.mkdirSync(this.folder(id, 'frames'), { recursive: true })
        file = this.folder(id, 'frames', `shot_${pad3(s.index)}_${end}_${Date.now()}${path.extname(done) || '.png'}`)
        fs.copyFileSync(done, file)
      }
      got[end] = await this.fitFrame(id, r, file, s.index, end)
    }
    r = this.get(id)
    r.frames[p.index] = got
    delete r.takes[p.index]
    r.framesApprovedAt = null
    r.status = 'frames'
    this.write(r)
    for (const x of sets) images.use(x)
  }
  // A frame that isn't the take's own shape gets stretched: one that differs by more than 1% is cropped to it (the middle).
  async fitFrame(id, r, file, index, end) {
    const want = ratioOf(this.h3Aspect(r))
    const have = r.source.width / r.source.height
    if (Math.abs(Math.log(want / have)) < 0.01 || !this.edits) return file
    const out = this.folder(id, 'frames', `shot_${pad3(index)}_${end}_fit_${Date.now()}.png`)
    fs.mkdirSync(path.dirname(out), { recursive: true })
    await this.edits.run(['-y', '-v', 'error', '-i', file, '-vf', `crop='min(iw,ih*${want.toFixed(5)})':'min(ih,iw/${want.toFixed(5)})'`, out])
    return out
  }
  h3Aspect = (r) => nearestKey(FILM_ASPECTS, r.source.width / r.source.height)
  approveFrames(id) {
    const r = this.get(id)
    if (!r.planApprovedAt) throw new Error("The plan needs the person's OK first.")
    const missing = this.h3Shots(r).filter((p) => !r.frames[p.index]).map((p) => p.index)
    if (missing.length) throw new Error(`Make the frames first (shot ${missing.join(', ')}).`)
    r.framesApprovedAt = now()
    return this.write(r)
  }

  // ---------- 5 the shots ----------
  // Every remade shot that has no take yet (or whose take failed) is sent to the relay. spend: agreed in the window.
  // One the relay may have charged for all the same waits for its own 再拍一次.
  shotsToFilm = (r) => this.h3Shots(r).filter((p) => !r.takes[p.index] || (['error', 'cancelled'].includes(r.takes[p.index].status) && !inDoubt(r.takes[p.index].error)))
  makeShots(id, opts = {}) {
    return inTurn(`rebuild:${id}`, () => this.filmShots(id, opts))
  }
  async filmShots(id, { spend = null }) {
    const start = this.get(id)
    if (!start.framesApprovedAt) throw new Error("The frames need the person's OK first.")
    const aspect = this.h3Aspect(start)
    for (const p of this.shotsToFilm(start)) {
      const f = start.frames[p.index]
      const media = [{ kind: 'picture', file: f.first }, ...(p.h3.useLast ? [{ kind: 'picture', file: f.last }] : [])]
      const { status, takes } = this.get(id)
      const was = takes[p.index]
      let mine = null
      // noted before it goes out: a restart, or an answer that never came, doesn't leave it looking unfilmed
      const onJob = (job) => {
        const r = this.get(id)
        if (!r.framesApprovedAt) throw new Error('计划刚刚改过。请先确认新的画面，再重拍。')
        mine = job.id
        r.takes[p.index] = { job: job.id, status: job.status, final: null, error: null }
        r.status = 'rendering'
        this.write(r)
      }
      try {
        await this.studio.generatePreviews({ mode: 'frames', prompt: p.prompt, character: 'none', aspect, seconds: p.h3.seconds, previews: 1, audio: false, media, spend, projectName: `重制 · ${start.name} · 镜头 ${p.index}`, onJob })
      } catch (err) {
        // refused: the shot is as it was. One that may have been charged for stays on it, failed, and says so
        const r = mine && !err.job && this.get(id)
        if (r && r.takes[p.index]?.job === mine) {
          if (was) r.takes[p.index] = was
          else delete r.takes[p.index]
          r.status = status
          this.write(r)
        }
        throw err
      }
    }
    return this.get(id)
  }
  // A shot filmed once more: its take is taken off, and the next makeShots films it.
  redoShot(id, index) {
    const r = this.get(id)
    const t = r.takes[Number(index)]
    if (t && !t.final && !DONE.includes(t.status)) throw new Error('这个镜头正在拍，拍完再拿掉。')
    delete r.takes[Number(index)]
    return this.write(r)
  }
  // Brings the takes up to date: a finished take is copied in.
  async refresh(id) {
    const r = this.get(id)
    if (r.status !== 'rendering' && !making(r).length) return r
    for (const [index, t] of making(r)) {
      const j = await this.studio.followJob(t.job)
      if (!j) continue
      t.status = j.status
      t.error = j.error || null
      if (j.status === 'success') {
        const out = (j.outputs || []).find((o) => o.kind === 'preview')
        fs.mkdirSync(this.folder(id, 'takes'), { recursive: true })
        const file = out && (await this.studio.localCopy(out))
        if (file) {
          t.final = this.folder(id, 'takes', `shot_${pad3(index)}_${t.job}${path.extname(file) || '.mp4'}`)
          fs.copyFileSync(file, `${t.final}.part`)
          fs.renameSync(`${t.final}.part`, t.final)
        } else Object.assign(t, { status: 'error', error: '这一条没有交回视频。' })
      }
      this.onLog(`Shot ${index}: ${t.status}`)
    }
    // what changed while asking the relay (a plan edit, another shot) stays
    const fresh = this.get(id)
    for (const [index, t] of Object.entries(r.takes)) if (fresh.takes[index]?.job === t.job) fresh.takes[index] = t
    // every take has ended: when a filming broke off (the balance ran out, say) the shots it didn't get to can go now
    const takes = this.h3Shots(fresh).map((p) => fresh.takes[p.index])
    if (fresh.status === 'rendering' && takes.every((t) => !t || t.final || DONE.includes(t.status))) fresh.status = takes.every(Boolean) ? 'ready' : 'frames'
    return this.write(fresh)
  }

  // ---------- 6 the first cut ----------
  // Every shot as a piece exactly its slot long (24 fps, the edit's frame), on V1 at its own start time; the
  // original sound on A1 as a guide. V1's own sound is muted. Captions go on T1 only over shots whose picture is
  // new and clean (a take from cleaned frames, the person's own clip): original footage and stills from it
  // already carry their writing, and a title over it would show every caption twice (seen on dual_role.mp4).
  async firstCut(id) {
    let r = this.get(id)
    if (!r.plan) throw new Error('Write and approve the plan first.')
    r = await this.refresh(id)
    const format = formatFor(r.source.width, r.source.height)
    const { width: W, height: H } = FORMATS[format]
    const cutDir = this.folder(id, 'cut')
    fs.mkdirSync(cutDir, { recursive: true })
    const sourceFile = r.source.file
    const placed = []
    const kept = []
    const missing = []
    const clean = new Set()
    const segs = []
    for (const s of r.shots) {
      const p = r.plan.shots.find((x) => x.index === s.index)
      const slot = s.duration
      const out = path.join(cutDir, `shot_${pad3(s.index)}.mp4`)
      const take = r.takes[s.index]?.final
      let args
      if (p.route === 'h3' && take && fs.existsSync(take)) {
        const info = await probe(this.edits.ffprobe, take)
        const L = p.h3
        const { speed } = L.trimTo ? { speed: 1 } : retime(info.duration || L.seconds, slot)
        args = ['-i', take, '-vf', segmentFilter({ trimTo: L.trimTo, speed, slot, width: W, height: H }), ...(info.hasAudio ? ['-af', segmentAudio({ trimTo: L.trimTo, speed, slot })] : ['-an'])]
        placed.push(s.index)
        clean.add(s.index)
      } else if (p.route === 'own' && p.file && fs.existsSync(p.file)) {
        const info = await probe(this.edits.ffprobe, p.file)
        const { speed } = retime(info.duration || slot, slot)
        args = ['-i', p.file, '-vf', segmentFilter({ speed, slot, width: W, height: H }), ...(info.hasAudio ? ['-af', segmentAudio({ speed, slot })] : ['-an'])]
        placed.push(s.index)
        clean.add(s.index)
      } else if (p.route === 'still') {
        const n = Math.max(1, Math.round(slot * 24))
        args = ['-loop', '1', '-i', s.first, '-vf', `scale=${W * 2}:${H * 2}:force_original_aspect_ratio=decrease,pad=${W * 2}:${H * 2}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,zoompan=z='1+0.03*on/${n}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${n}:s=${W}x${H}:fps=24,format=yuv420p`, '-frames:v', String(n), '-an']
        placed.push(s.index)
      } else {
        if (p.route === 'h3' || p.route === 'own') missing.push(s.index)
        else kept.push(s.index)
        args = ['-ss', s.start.toFixed(3), '-t', (slot + 0.2).toFixed(3), '-i', sourceFile, '-vf', segmentFilter({ speed: 1, slot, width: W, height: H }), ...(r.source.hasAudio ? ['-af', segmentAudio({ speed: 1, slot })] : ['-an'])]
      }
      await this.edits.run(['-y', '-v', 'error', ...args, '-r', '24', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-ac', '2', '-movflags', '+faststart', out])
      segs.push({ s, file: out })
    }
    let guide = null
    if (r.source.hasAudio) {
      guide = path.join(cutDir, 'guide.wav')
      await this.edits.run(['-y', '-v', 'error', '-i', sourceFile, '-vn', '-ac', '2', '-ar', '48000', guide])
    }
    const e = this.edits.create(`${r.name} · 重制`)
    e.settings = { ...e.settings, format, fps: 24 }
    const media = {}
    const ops = []
    for (const { s, file } of segs) {
      const m = await this.edits.addMedia(file, { type: 'rebuild', rebuildId: id, shot: s.index })
      media[m.id] = m
      ops.push({ op: 'add_clip', media: m.id, track: 'V1', start: s.start, in: 0, out: r3(Math.min(s.duration, m.duration || s.duration)), muted: true })
    }
    if (guide) {
      const m = await this.edits.addMedia(guide, { type: 'rebuild', rebuildId: id, guide: true })
      media[m.id] = m
      ops.push({ op: 'add_clip', media: m.id, track: 'A1', start: 0, in: 0, out: r3(Math.min(r.source.duration, m.duration || r.source.duration)) })
    }
    ops.push(...captionsToTitles(r.shots.filter((s) => clean.has(s.index))))
    const res = applyOps({ ...e, media }, ops)
    Object.assign(e, { clips: res.clips, media: res.media, tracks: res.tracks, markers: res.markers })
    this.edits.write(e)
    const warnings = guide ? [GUIDE_WARNING] : []
    if (kept.length) warnings.push(`Shot ${kept.join(', ')} ${kept.length === 1 ? 'is' : 'are'} still the original footage.`)
    if (missing.length) warnings.push(`Shot ${missing.join(', ')} ${missing.length === 1 ? 'has' : 'have'} no new take yet, so the original footage stands in.`)
    r = this.get(id)
    r.editId = e.id
    r.status = 'editing'
    this.write(r)
    return { editId: e.id, format, placed, kept, missing, warnings }
  }

  // ---------- views ----------
  // The rebuild with each shot's route (or the suggested one) and, for a remade shot, how long its take is.
  view(r) {
    const planned = new Map((r.plan?.shots || []).map((p) => [p.index, p]))
    return {
      ...r,
      filming: making(r).length,
      toPaint: r.plan ? this.framesToPaint(r) : 0,
      toFilm: r.plan ? this.shotsToFilm(r).map((p) => p.h3.seconds) : [],
      shots: r.shots.map((s) => {
        const p = planned.get(s.index)
        const suggested = s.reading ? defaultRoute(s.reading.kind) : null
        const route = p?.route || null
        return { ...s, route, suggested, prompt: p?.prompt || null, clip: p?.file || null, h3: takeLength(s.duration), frames: r.frames[s.index] || null, take: r.takes[s.index] || null }
      })
    }
  }
}
