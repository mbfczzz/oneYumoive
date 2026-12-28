// IV Studio service: the one place both the studio window and the MCP server go through.
// Projects, jobs and characters live as JSON in the data folder, so either process can pick up the other's work.
// The person's own relay (模型服务) makes every take; this records what was asked, what ran and what came out.
import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import ffmpegStatic from 'ffmpeg-ffprobe-static'
import { changeFile, writeWhole } from './listfile.js'
import { ANIME_ENGINES, animeFfmpegArgs, animeFileOf, animeIdea, animeLook, animePrompt } from './anime.js'
import { faceOf, needsMove, normalize, pictureId, seedancePictures, wordsFor } from './bible.js'
import { runFamily } from './bulkrules.js'
import { Cast } from './cast.js'
import { newPartArgs, newPartPath, newPartStart } from './contonly.js'
import { checkCover } from './covers.js'
import { explainFailure, STILL } from './failures.js'
import { LENGTH } from './filmmodels.js'
import { Fal, falDownload, falVideoOf, orderNo, seedanceFalInput, seedanceFalPrice } from './fal.js'
import { HAPPYWAN, HAPPYWAN_LABEL, happyWanFalInput, happyWanQuote, planHappyWan } from './happywan.js'
import { KLING, KLING_LABEL, klingFalInput, klingQuote, klingRoom, planKling } from './kling.js'
import { probe } from './media.js'
import { alive, ME } from './owner.js'
import { writeStory } from './writer.js'
import { cardText, hasCard } from './refcards.js'
import { AUDIO_ENDPOINT, clipForRelay, EDIT_ENDPOINT, partOf, RELAY, relayLength, relayMost, relayTools, settleClip, silence, UPSCALE_ENDPOINT } from './relaytools.js'
import { planSeedance, SEEDANCE, SEEDANCE_LABEL, seedanceMentions } from './seedance.js'
import { writeVideoPrompt } from './seedwriter.js'

// A video run with no seed gets a new one each time (as pictures do); the run keeps the seed it used, so a take
// can be made again. 4242 was everyone's seed until 1.1.26, so every shot started from the same noise.
export const newSeed = () => Math.floor(Math.random() * 2 ** 31)
export const withSeed = (r) => (r.seed == null || r.seed === '' ? { ...r, seed: newSeed() } : r)

const SHOT_BOILERPLATE = [/^there is no (?:writing|text|lettering)/i, /^no (?:signs|text|labels|captions|writing|lettering)\b/i, /^(?:one|a single) (?:continuous|unbroken)\b/i, /^(?:filmed|shot) (?:on|with)\b/i, /^the camera\b/i, /^(?:handheld|static|locked[- ]off)\b/i]
// A new shot's name from its prompt: the first words of [Shot 1] (not "subject_definitions" or the frames line),
// without the style opener, with {char} as the character's first name.
export function shotName(prompt, character) {
  const text = String(prompt || '')
  // where the shot itself starts, not "(appears in [Shot 1])"
  const first = text.match(/(?:^|\n|description:)\s*\[Shot 1\]\s*([^\n]+)/)?.[1] ?? text.replace(/^[a-z_]+:\s*/gim, '')
  let s = first.replace(/\{char\}/g, character?.name?.split(/\s+/)[0] || 'Someone').replace(/<[^>]+>|\s*\(S\d+\)/g, '').replace(/\s+/g, ' ').trim()
  for (let i = 0; i < 4; i++) s = s.replace(/^(?:3d\s+)?(?:live-action|cinematic|realistic|photorealistic|animated|documentary|film(?:ic)?|natural)[^,.;]*[,.;]\s*/i, '')
  // then the first sentence that says what happens, past the house rules ("There is no writing…", "One continuous
  // take", "Filmed on a smartphone", a sentence only about the camera)
  const sentences = s.split(/(?<=[.!?])\s+/).filter(Boolean)
  const said = sentences.find((x) => !SHOT_BOILERPLATE.some((rx) => rx.test(x)))
  if (said) s = said
  s = s.charAt(0).toUpperCase() + s.slice(1)
  return s.length > 40 ? `${s.slice(0, 40).replace(/\s+\S*$/, '')}…` : s || 'Untitled shot'
}

// the bundled ffprobe, outside the asar in a packaged app
const FFPROBE = ffmpegStatic.ffprobePath?.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`)
const FFMPEG = ffmpegStatic.ffmpegPath?.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`)

const DEFAULT_CHARACTERS = [{ id: 'tess', name: 'Tess Marlow' }]

const readJson = (file, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
}
const slug = (s) => (s || 'shot').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40) || 'shot'
const now = () => new Date().toISOString()
// a file in IV Studio's own data folder, as the window plays it (main's ivfile:// protocol; edit/model.js fileUrl)
const localFileUrl = (p) => `ivfile://local/?p=${encodeURIComponent(p)}`

// What each model needs from here: its name, the folder its takes are kept in, the plan of a request, its price (a
// guide: the relay's own ledger is what counts), and one take as the relay is asked for it.
const urlsNone = { pictures: [], videos: [], audios: [] }
export const ENGINES = {
  [SEEDANCE]: {
    label: SEEDANCE_LABEL, folder: 'seedance', plan: planSeedance, take: seedanceFalInput,
    quote(plan, refSeconds) {
      const { usd, about } = seedanceFalPrice(plan, refSeconds)
      const { previews, seconds } = plan.resolved
      return { paid: true, provider: 'fal', model: SEEDANCE_LABEL, min: usd, max: usd, perTake: usd / previews, about, label: '扣减积分', nodes: [{ title: `${SEEDANCE_LABEL} · ${plan.request.tier} · ${seconds} s × ${previews} take${previews > 1 ? 's' : ''}`, min: usd, max: usd }], unknown: [] }
    }
  },
  [HAPPYWAN]: { label: HAPPYWAN_LABEL, folder: 'happywan', plan: planHappyWan, take: (plan, n, urls) => happyWanFalInput(plan, urls), quote: (plan, refSeconds) => happyWanQuote(plan, { refSeconds }) },
  [KLING]: { label: KLING_LABEL, folder: 'kling', plan: planKling, take: (plan, n, urls) => klingFalInput(plan, urls), quote: (plan) => klingQuote(plan) }
}
const engineOf = (id) => ENGINES[id] || ENGINES[SEEDANCE]
// how many reference pictures a model takes on the relay; null when that isn't known yet
const roomFor = (id) => (id === KLING ? klingRoom(relayMost(KLING)) : relayMost(id)?.picture ?? null)
const FREE = { paid: false, label: 'Free', min: 0, max: 0, nodes: [], unknown: [] }
const ENDED = ['success', 'error', 'cancelled']
const DAY = 24 * 3600 * 1000
// a finished file that wouldn't come down is fetched again after this long, not at every look
const GAP = 60 * 1000
const HANDING = new Set() // the jobs whose takes are going out from here now, by their file
const LOOKING = new Map() // the jobs being looked at from here now, and the look
const agreed = (spend, usd) => spend?.approved || Number(spend?.approvedUsd) + 1e-9 >= usd
const notAgreed = () => Object.assign(new Error('这一步要扣减积分，还没有确认。'), { code: 'spend_not_approved' })

// A job from its takes: still going while any take is; finished if at least one take came back.
export function jobStatusOf(takes) {
  if (takes.some((t) => !['completed', 'failed', 'cancelled'].includes(t.status))) return takes.some((t) => t.status === 'in_progress') ? 'running' : 'queued'
  if (takes.some((t) => t.status === 'completed')) return 'success'
  return takes.length && takes.every((t) => t.status === 'cancelled') ? 'cancelled' : 'error'
}

const WRITER_WORDS = { local: 'Local writer', openai: 'Your own server', openrouter: 'OpenRouter', claude: 'Claude Code', codex: 'Codex', hermes: 'Hermes' }
const MODES = { text: 'Text', reference: 'References', frames: 'First / last frame', continue: 'Continue a video' }

// What the Library tells about one render (a shot's take, its final or a larger copy), from its job and the jobs above
// it: facts as [label, value] rows for the viewer, a short line for its tile, the prompt as asked, and its size, length,
// model and the time it took. Nothing is guessed: a fact the job didn't record is left out.
export function renderFacts({ job, jobs = [], output = {}, request = {}, characters = [] }) {
  const up = (x) => jobs.find((y) => y.id === x?.parent)
  const run = job.kind === 'previews' ? job : job.kind === 'finish' ? up(job) : up(up(job)) || up(job)
  const fin = job.kind === 'finish' ? job : job.kind === 'enhance' ? up(job) : null
  const r = job.plan?.resolved || {}
  const rr = run?.plan?.resolved || {}
  const engine = job.plan?.engine === RELAY ? run?.plan?.engine || RELAY : job.plan?.engine || run?.plan?.engine || request.engine
  const label = ENGINES[engine]?.label || r.model || '模型服务'
  const candidate = output.candidate || fin?.plan?.finish?.candidate || null
  const facts = []
  const add = (k, v) => v != null && v !== '' && facts.push([k, String(v)])
  const width = output.width || r.width || rr.width
  const height = output.height || r.height || rr.height
  const seconds = r.seconds || rr.seconds
  const fps = r.fps || rr.fps
  add('Model', rr.model || r.model || label)
  add('Kind', job.plan?.relay?.label || MODES[request.mode] || request.mode)
  add('Size', width && height ? `${width} × ${height}` : null)
  add('Length', seconds ? `${Math.round(seconds * 10) / 10} s${fps ? ` at ${fps} fps` : ''}` : null)
  const ch = request.character && request.character !== 'none' ? characters.find((c) => c.id === request.character) : null
  add('Character', ch?.name || null)
  add('Prompt by', request.writtenBy ? WRITER_WORDS[request.writtenBy] || request.writtenBy : null)
  if (job.kind === 'previews') add('Take', candidate ? `Preview ${candidate} of ${rr.previews || '?'}` : null)
  if (fin?.plan?.finish) add('Finish', fin.plan.finish.way === 'take' ? 'The take, as it is' : `${label} 1080p`)
  if (job.kind === 'enhance') add('Enhanced', String(job.plan?.enhance?.resolution || '').toUpperCase())
  if (job.seconds) add('Render time', job.seconds >= 90 ? `${Math.floor(job.seconds / 60)} min ${job.seconds % 60} s` : `${job.seconds} s`)
  const prompt = run?.plan?.asked?.prompt || request.prompt || null
  const tile = [width && height ? `${width}×${height}` : null, seconds ? `${Math.round(seconds)} s` : null, label].filter(Boolean).join(' · ')
  return { facts, tile, prompt, model: ENGINES[engine] ? engine : RELAY, width: width || null, height: height || null, duration: seconds || null, renderSeconds: job.seconds || null, cost: null }
}

// Whether a render still counts as being made, for the shot lists (Shots' Rendering group, the Dashboard's Waiting for
// you): after a day an unfinished one no longer does. Only what the lists show: the record itself is left as it is.
export const STALE_JOB_MS = 24 * 3600 * 1000
export function jobInFlight(job, nowMs = Date.now()) {
  if (!job || ENDED.includes(job.status)) return false
  const t = Date.parse(job.createdAt || '')
  return !Number.isFinite(t) || nowMs - t < STALE_JOB_MS
}

// Retry failed shots: the request that sends a failed run again exactly as it was asked: its words, pictures and clips,
// character, voice line, size, takes and seed. A length its model no longer makes goes to the nearest it does. null for
// a run that didn't keep what was asked.
const RETRY_KEEPS = ['engine', 'tier', 'aspect', 'seconds', 'previews', 'audio', 'anime', 'writtenBy', 'seed']
export function retryRequest(job) {
  const q = job?.plan?.request
  const a = job?.plan?.asked
  if (job?.kind !== 'previews' || !q || !a || !ENGINES[job.plan.engine]) return null
  const [least, longest] = LENGTH[job.plan.engine]
  return {
    ...Object.fromEntries(RETRY_KEEPS.filter((k) => q[k] !== undefined && q[k] !== null).map((k) => [k, q[k]])),
    ...(Number(q.seconds) ? { seconds: Math.min(longest, Math.max(least, Math.round(q.seconds))) } : {}),
    engine: job.plan.engine, prompt: a.prompt ?? q.prompt, mode: a.mode || q.mode, character: a.character ?? q.character ?? 'none',
    media: (a.media || []).map((m) => ({ kind: m.kind, file: m.file })), voiceLine: a.voiceLine || null, projectId: job.projectId
  }
}

export class Studio {
  // falKey: () => the key the relay bridge takes; set by the app and the MCP server.
  constructor({ dataDir, resourcesDir }) {
    this.dataDir = dataDir
    this.resourcesDir = resourcesDir
    this.cast = new Cast({ dataDir, characters: () => this.characters(), facePicture: (c) => this.facePicture(c, resourcesDir) })
  }

  // A character's face picture: its own, else the ready-made catalogue's (resources/characters).
  facePicture(ch, resourcesDir) {
    if (ch?.picture && fs.existsSync(ch.picture)) return ch.picture
    try {
      const dir = path.join(resourcesDir, 'characters')
      const ready = JSON.parse(fs.readFileSync(path.join(dir, 'catalog.json'), 'utf8')).characters.find((c) => c.id === ch?.id)
      const file = ready?.picture && path.join(dir, ready.picture)
      return file && fs.existsSync(file) ? file : null
    } catch {
      return null
    }
  }

  // ---------- characters ----------
  // Character bibles (bible.js). Reading never writes: an old characters.json (presets) is read as bibles, and
  // moved over the first time something saves, its original kept beside it (characters.v1-<time>.json); every old
  // field stays where the rest of IV Studio reads it.
  characters() {
    const list = readJson(path.join(this.dataDir, 'characters.json'), null)
    return (Array.isArray(list) ? list : DEFAULT_CHARACTERS).map(normalize)
  }
  // list: all of them, or what to make of the ones there are now (list -> list)
  saveCharacters(list) {
    const file = path.join(this.dataDir, 'characters.json')
    return changeFile(file, () => this.characters(), (now) => {
      if (needsMove(readJson(file, null))) fs.copyFileSync(file, path.join(this.dataDir, `characters.v1-${new Date().toISOString().replace(/[:.]/g, '-')}.json`))
      return (typeof list === 'function' ? list(now) : list).map(normalize)
    })
  }
  // One character, changed (a bible patch) or new (no id). Returns the saved character.
  saveCharacter(patch) {
    if (!patch.id) {
      if (!String(patch.name || '').trim()) throw new Error('Give the character a name.')
      const id = `char${Date.now().toString(36)}`
      return this.saveCharacters((list) => [...list, { trigger: '', strength: 0.8, ...patch, id }]).find((c) => c.id === id)
    }
    if (!this.characters().some((c) => c.id === patch.id)) throw new Error(`No character ${patch.id}.`)
    return this.saveCharacters((list) => list.map((c) => (c.id === patch.id ? { ...c, ...patch } : c))).find((c) => c.id === patch.id)
  }
  // A character out of the list, with the pictures copied in for it (its own folder; pictures elsewhere are left alone).
  // Returns the ones that are left.
  deleteCharacter(id) {
    if (!this.characters().some((c) => c.id === id)) throw new Error(`No character ${id}.`)
    const left = this.saveCharacters((list) => list.filter((c) => c.id !== id))
    const home = path.resolve(this.dataDir, 'characters'), dir = path.resolve(home, String(id))
    if (path.dirname(dir) === home) fs.rmSync(dir, { recursive: true, force: true })
    return left
  }
  // Pictures into a character's own folder in the data folder (characters/<id>/), so moving or deleting the
  // originals doesn't lose them. files: paths; role: one of bible.js ROLES for all of them (else 'face' for the first
  // picture of a character without one, 'other' after).
  addCharacterPictures(id, files, role = null) {
    const c = this.characters().find((x) => x.id === id)
    if (!c) throw new Error(`No character ${id}.`)
    const dir = path.join(this.dataDir, 'characters', id)
    fs.mkdirSync(dir, { recursive: true })
    const pictures = [...c.pictures]
    for (const f of files || []) {
      if (!f || !fs.existsSync(f)) throw new Error(`That picture isn't there: ${f}`)
      if (!/\.(png|jpe?g|webp|bmp)$/i.test(f)) throw new Error(`${path.basename(f)} isn't a picture IV Studio can use (PNG, JPEG, WebP).`)
      const pid = pictureId()
      const copy = path.join(dir, `${pid}${path.extname(f).toLowerCase()}`)
      fs.copyFileSync(f, copy)
      pictures.push({ id: pid, file: copy, role: role || (pictures.some((p) => p.role === 'face') ? 'other' : 'face') })
    }
    return this.saveCharacter({ id, pictures, picture: faceOf(pictures) })
  }
  // A picture out of a character (its copy in the character's folder goes too; pictures elsewhere are left alone).
  removeCharacterPicture(id, pid) {
    const c = this.characters().find((x) => x.id === id)
    if (!c) throw new Error(`No character ${id}.`)
    const p = c.pictures.find((x) => x.id === pid)
    if (!p) return c
    const pictures = c.pictures.filter((x) => x !== p)
    const saved = this.saveCharacter({ id, pictures, picture: faceOf(pictures) })
    if (path.resolve(path.dirname(p.file)).toLowerCase() === path.resolve(this.dataDir, 'characters', id).toLowerCase()) fs.rmSync(p.file, { force: true })
    return saved
  }

  // ---------- projects ----------
  projectFile = (id) => path.join(this.dataDir, 'projects', `${id}.json`)
  listProjects() {
    const dir = path.join(this.dataDir, 'projects')
    if (!fs.existsSync(dir)) return []
    return fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => readJson(path.join(dir, f), null))
      .filter(Boolean)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  }
  getProject(id) {
    const p = readJson(this.projectFile(id), null)
    if (!p) throw new Error(`No project ${id}`)
    return p
  }
  // sequenceId / trainingId / tool: the project holds a sequence's shots, a character training's renders or a
  // workflow's runs (tool 'replace'), and stays out of Shots.
  createProject(name, sequenceId = null, trainingId = null, tool = null) {
    const p = { id: randomUUID().slice(0, 8), name: name || 'Untitled shot', createdAt: now(), updatedAt: now(), jobs: [], sequenceId, ...(trainingId && { trainingId }), ...(tool && { tool }) }
    writeWhole(this.projectFile(p.id), p)
    return p
  }
  touchProject(id, jobId) {
    return this.changeProject(id, (p) => {
      if (jobId && !p.jobs.includes(jobId)) p.jobs.push(jobId)
      p.updatedAt = now()
    })
  }
  changeProject(id, fn) {
    return changeFile(this.projectFile(id), () => this.getProject(id), (p) => (fn(p), p))
  }
  // Whether the relay is still making something for it: made and charged for whatever happens here, so it isn't deleted
  going(id) {
    return !!id && !!readJson(this.projectFile(id), null)?.jobs.some((j) => jobInFlight(readJson(this.jobFile(j), null)))
  }
  // A shot and its run history. The videos stay in the data folder.
  deleteProject(id) {
    const p = this.getProject(id)
    if (this.going(id)) throw new Error(STILL)
    for (const j of p.jobs) fs.rmSync(this.jobFile(j), { force: true })
    fs.rmSync(this.projectFile(id), { force: true })
    return true
  }
  // Runs of a shot (the Shot page's Select, then Delete): each run leaves the shot with the finishes and enhanced
  // copies made from it, as deleting a shot does; the videos stay where they are. Returns the job ids that went.
  deleteRuns(projectId, jobIds) {
    const p = this.getProject(projectId)
    const jobs = p.jobs.map((id) => readJson(this.jobFile(id), null)).filter(Boolean)
    const gone = runFamily(jobs, (jobIds || []).filter((id) => p.jobs.includes(id)))
    for (const id of gone) fs.rmSync(this.jobFile(id), { force: true })
    this.changeProject(projectId, (x) => Object.assign(x, { jobs: x.jobs.filter((id) => !gone.includes(id)), updatedAt: now() }))
    return gone
  }
  // The cover the person picked for a shot (Shots' Continue row): a picture on this PC, or null for its take. A new
  // cover isn't work on the shot, so it keeps its place in the row.
  setProjectCover(id, file = null) {
    checkCover(file)
    return this.changeProject(id, (p) => (p.cover = file || null))
  }
  renameProject(id, name) {
    return this.changeProject(id, (p) => (p.name = name))
  }

  fal() {
    return new Fal(this.falKey)
  }

  // The builders (Keyframes, Animal Cam, Sequences, the editor's Extend and Bridge…) were written for a model on a
  // graphics card. A request that names no online model runs on the relay: HappyWan, or Seedance when the relay has only
  // that. What only the local model knew (steps, LoRAs, sizes in megapixels, pinned frames) is left out.
  async filmEngine() {
    const { film = {} } = await relayTools()
    return film.happywan || !film.seedance ? HAPPYWAN : SEEDANCE
  }
  async viaRelay(sent) {
    if (sent.engine) return sent
    const engine = await this.filmEngine()
    const keep = ['projectId', 'projectName', 'mode', 'prompt', 'character', 'aspect', 'seed', 'media', 'voiceLine', 'anime', 'members', 'audio', 'spend']
    const r = Object.fromEntries(keep.filter((k) => sent[k] !== undefined).map((k) => [k, sent[k]]))
    const longest = engine === HAPPYWAN ? 45 : 30
    return { ...r, engine, payer: 'fal', tier: sent.tier || '720p', previews: Math.max(1, sent.previews || 1), seconds: Math.min(longest, Math.max(4, Math.ceil(Number(sent.seconds) || 5))) }
  }

  // ---------- a video that exists, changed by the relay (relaytools.js) ----------
  // tool: 'edit' (prompt, pictures), 'upscale' (tier, fps) or 'dub' (prompt, sounds, language). from, to: the stretch of
  // the file it works on. sound: 'keep' puts the file's own sound back over the new picture. spend.approved: the window
  // asked first. The result is a job like any other, so it shows in Shots, the render tray and the Library.
  // onJob: told the job as soon as it is written down, before it is handed over (order).
  async relayVideo({ tool = 'edit', file, prompt = '', pictures = [], sounds = [], tier = null, fps = null, language = null, from = 0, to = null, sound = 'keep', projectId = null, projectName = null, parent = null, kind = null, label = null, spend = null, meta = {}, onJob = null }) {
    if (!spend?.approved) throw Object.assign(new Error('这一步要扣减积分，还没有确认。'), { code: 'spend_not_approved' })
    if (!file || !fs.existsSync(file)) throw new Error('找不到这段视频。')
    const info = await probe(FFPROBE, file)
    if (!info?.duration || !info.width) throw new Error('这个文件里没有能读出来的画面。')
    const tools = await relayTools({ fresh: true })
    const need = tool === 'edit' ? tools.edit : tool === 'upscale' ? tools.upscale : { ready: true }
    if (!need.ready) throw new Error(need.detail)
    const length = (to ?? info.duration) - from
    if (tool === 'edit' && length > need.max + 0.05) throw new Error(`${need.model} 一次最多改 ${need.max} 秒，这一段有 ${length.toFixed(1)} 秒。先剪短，或在剪辑里分段改。`)
    if (projectId) this.getProject(projectId)
    const dir = path.join(this.dataDir, 'relay')
    const longest = tool === 'upscale' ? 4096 : 1920
    const sent = await clipForRelay(FFMPEG, file, path.join(dir, 'sent', `${tool}_${randomUUID().slice(0, 12)}.mp4`), { info, from, to, least: tool === 'edit' ? need.min : 0, longest })
    const fal = this.fal()
    try {
      const video_url = await fal.upload(sent.file, { longest })
      const image_urls = []
      for (const p of pictures) image_urls.push(await fal.upload(p))
      const audio_urls = []
      for (const s of sounds) audio_urls.push(await fal.upload(s))
      // a size that was asked for and isn't there is said, not swapped for another one at another price
      if (tool === 'upscale' && tier && need.tiers?.length && !need.tiers.includes(tier)) throw Object.assign(new Error(`模型服务的放大模型没有 ${tier} 这一档，能选的是 ${need.tiers.join('、')}。`), { code: 'bad_input' })
      const size = tier && need.tiers?.includes(tier) ? tier : need.tiers?.includes('720p') && tool === 'edit' ? '720p' : need.tiers?.includes('1080p') ? '1080p' : need.tiers?.[0]
      const endpoint = { edit: EDIT_ENDPOINT, upscale: UPSCALE_ENDPOINT, dub: AUDIO_ENDPOINT }[tool]
      const input = tool === 'edit' ? { video_url, prompt, ...(image_urls.length ? { image_urls } : {}), resolution: size } : tool === 'upscale' ? { video_url, resolution: size, ...(fps && need.fps ? { output_fps: String(fps) } : {}) } : { video_url, ...(language ? { mode: 'video_translation', target_language: language } : { prompt, ...(audio_urls.length ? { audio_urls } : {}) }) }
      meta = { ...meta, tier: size }
      const resolved = { seconds: Math.round(sent.seconds * 100) / 100, width: info.width, height: info.height, fps: fps && need.fps ? Number(fps) || info.fps : info.fps || 24, model: need.model || 'Seed Audio 1.5' }
      const project = projectId ? this.getProject(projectId) : this.createProject(projectName || `${label || '改视频'} · ${path.basename(file).replace(/\.[^.]+$/, '').slice(0, 40)}`, null, null, 'videoedit')
      return await this.order(
        {
          kind: kind || (tool === 'upscale' ? 'enhance' : 'edit'), projectId: project.id, name: this.runName(project, tool, 'relay'), parent,
          plan: { engine: RELAY, payer: 'fal', relay: { tool, label, file, from, sound, sent: sent.file, seconds: sent.seconds, ...meta }, ...(tool === 'upscale' ? { enhance: { engine: RELAY, resolution: meta.tier, from: file } } : {}), request: { prompt, mode: tool, media: pictures.map((p) => ({ kind: 'picture', file: p })) }, resolved, takes: [{ candidate: 1, endpoint, input }] }
        },
        { fresh: !projectId, onJob }
      )
    } catch (err) {
      if (!err.job) fs.rmSync(sent.file, { force: true })
      throw err
    }
  }
  // The relay's answer as the finished file: the length of what was sent in, with the sound that was asked for.
  async relayFile(job, take, url, waits) {
    const { tool, file, from, sound, seconds } = job.plan.relay
    const dir = path.join(this.dataDir, 'relay')
    const raw = path.join(dir, `${job.name}_raw${tool === 'dub' ? `.${(/\.(mp3|wav|m4a|ogg|flac|aac|mp4)(?:$|\?)/i.exec(url)?.[1] || 'mp3').toLowerCase()}` : '.mp4'}`)
    const out = path.join(dir, `${job.name}.mp4`)
    if (fs.existsSync(out)) return out
    if (!fs.existsSync(raw)) await falDownload(url, raw, { waits })
    const had = (await probe(FFPROBE, file).catch(() => null))?.hasAudio
    const part = partOf(out)
    try {
      if (tool === 'dub') await settleClip(FFMPEG, job.plan.relay.sent, part, { seconds, sound: raw })
      else await settleClip(FFMPEG, raw, part, { seconds, ...(sound === 'keep' && had ? { sound: file, from } : {}) })
      fs.renameSync(part, out)
    } catch (err) {
      fs.rmSync(part, { force: true })
      // the assistant's tools, a program of their own, were at the same job and got there first
      if (fs.existsSync(out)) return out
      // it may have come down broken: fetched afresh next time
      fs.rmSync(raw, { force: true })
      throw err
    }
    fs.rmSync(raw, { force: true })
    fs.rmSync(job.plan.relay.sent, { force: true })
    return out
  }

  // ---------- a shot's takes ----------
  // The request as its model takes it: @ mentions resolved, the character's pictures from their bible attached.
  requestPlan(asked, durations = {}, extra = []) {
    // extra: members only this shot can mention (a music video's references: people, products, places, things)
    const model = engineOf(asked.engine)
    const { request, notes } = seedanceMentions(asked, [...this.cast.members(), ...extra.filter((m) => m?.handle && m.picture)], { room: roomFor(asked.engine || SEEDANCE), name: model.label })
    const unknown = notes.filter((n) => n.level === 'error')
    if (unknown.length) throw new Error(unknown.map((n) => n.message).join(' '))
    const character = request.character && request.character !== 'none' ? this.characters().find((c) => c.id === request.character) : null
    const own = character ? seedancePictures(character).filter((p) => fs.existsSync(p.file)) : []
    const seconds = relayLength(request.engine || SEEDANCE, request.seconds)
    if (seconds !== request.seconds) notes.push({ level: 'warning', message: `现在的 ${model.label} 没有 ${request.seconds} 秒这一档，这条按 ${seconds} 秒拍。` })
    const plan = model.plan({ ...request, ...(request.seconds === undefined ? {} : { seconds }), payer: 'fal' }, this.characters(), { face: character ? this.facePicture(character, this.resourcesDir) : null, pictures: own, durations, most: relayMost(request.engine || SEEDANCE) })
    plan.notes = [...notes.map((n) => n.message), ...plan.notes]
    return plan
  }

  planRender(given) {
    const asked = this.withAnime(given)
    const plan = this.requestPlan({ ...asked, prompt: asked.prompt || 'x' })
    const { request, resolved: r } = plan
    const finish = { width: r.width, height: r.height, seconds: r.seconds, fps: 24, way: 'take', engine: asked.engine }
    return { resolved: r, groups: [], notes: plan.notes.map((message) => ({ level: 'warning', message })), mode: request.mode, engine: asked.engine, finish, cost: plan.cost }
  }

  // The seconds of each reference clip and sound, by file.
  async refDurations(asked) {
    const durations = {}
    for (const m of [...(asked.media || []).filter((x) => x.kind !== 'picture'), ...(asked.voiceLine ? [{ file: asked.voiceLine }] : [])]) {
      const f = m.file || m.path
      if (f && fs.existsSync(f)) durations[f] = (await probe(FFPROBE, f).catch(() => null))?.duration ?? undefined
    }
    return durations
  }
  async refClipSeconds(plan) {
    let s = 0
    for (const f of plan.refs.videos) s += (await probe(FFPROBE, f).catch(() => null))?.duration || 0
    return s
  }

  // What a request (Create's form) is likely to cost: { paid, min, max, label, nodes, unknown }.
  async priceRender(given) {
    const asked = this.withAnime(given)
    await relayTools() // what the relay's model takes (requestPlan reads it)
    const plan = this.requestPlan({ ...asked, prompt: asked.prompt || 'x' })
    const q = engineOf(asked.engine).quote(plan, await this.refClipSeconds(plan))
    return { ...q, run: { engine: asked.engine || SEEDANCE, tier: plan.request?.tier || plan.resolved.tier || '720p', seconds: plan.resolved.seconds, takes: plan.resolved.previews } }
  }

  // Films a shot. spend: the window's confirm; without it nothing is sent. The references go up to the relay once and
  // every take names them; a take that won't start is recorded as failed, the ones already started go on. Nothing is
  // ever sent again on its own (that could be a second charge). onJob: told the job as soon as it is written down,
  // before anything is handed over, so whoever asked can note it (order says what is thrown when it doesn't go).
  async generatePreviews({ onJob = null, ...sent }) {
    // an Anime scene (anime.js): the look goes into the prompt, and each take is re-timed to its drawings per second
    const { projectId, projectName, spend, members = [], ...given } = this.withAnime(await this.viaRelay(sent))
    const asked = withSeed(given)
    const model = engineOf(asked.engine)
    if (!this.falKey?.()) throw Object.assign(new Error('还没有填模型服务密钥，请在网站的“设置 → 模型服务与账号”里填写。'), { code: 'no_key' })
    await relayTools()
    const plan = this.requestPlan(asked, await this.refDurations(asked), members)
    const quote = model.quote(plan, await this.refClipSeconds(plan))
    if (!agreed(spend, quote.max)) throw notAgreed()
    const character = this.characters().find((c) => c.id === plan.request.character)
    // an existing shot is checked first; a new one goes again when no take of it starts (no empty shots)
    if (projectId) this.getProject(projectId)
    const fal = this.fal()
    const urls = { ...urlsNone, pictures: [], videos: [], audios: [] }
    for (const k of Object.keys(urls)) for (const f of plan.refs[k] || []) urls[k].push(await fal.upload(f))
    const takes = Array.from({ length: plan.resolved.previews }, (_, i) => ({ candidate: i + 1, seed: plan.resolved.seeds?.[i], ...model.take(plan, i + 1, urls) }))
    const project = projectId ? this.getProject(projectId) : this.createProject(projectName || shotName(String(asked.prompt || '').replace(/@(image|video|audio)\d+/gi, ''), character))
    const rec = {
      kind: 'previews', projectId: project.id, name: this.runName(project, 'r', model.folder),
      plan: {
        engine: asked.engine, payer: 'fal', route: plan.route, request: { ...plan.request, ...(asked.anime ? { anime: asked.anime } : {}) }, resolved: plan.resolved, refs: plan.refs, notes: plan.notes, takes,
        // the run keeps what was asked as written (mentions and all), for "Edit and run again"
        asked: { prompt: asked.prompt, mode: asked.mode, character: asked.character ?? 'none', media: (asked.media || []).map((m) => ({ kind: m.kind, file: m.file || m.path })), voiceLine: asked.voiceLine || null, engine: asked.engine, tier: plan.request.tier, audio: asked.audio, payer: 'fal' },
        cost: { usd: Math.round(quote.perTake * takes.length * 100) / 100, each: quote.perTake, provider: 'fal', about: true }
      }
    }
    return this.order(rec, { fresh: !projectId, onJob })
  }

  // ---------- handing over ----------
  // A job is written down before anything is bought, each take under an order number of its own (fal.js orderNo), and only
  // then handed over. The site gives the same order back for the same number, so whatever stops the program in between,
  // nothing is bought twice and nothing that was paid for is lost: lookAt carries on. Refused outright before any take
  // started, the job goes again (fresh: and the shot that was made for it) and the reason is thrown. One that may have
  // been charged for all the same stays on record as failed, and is thrown with it (err.job).
  async order(rec, { fresh = false, onJob = null } = {}) {
    const takes = rec.plan.takes.map((t) => ({ ...t, order: orderNo(), requestId: null, status: 'sending' }))
    const job = this.recordJob({ ...rec, owner: ME, plan: { ...rec.plan, takes } })
    let err = null
    try {
      await onJob?.(job)
    } catch (e) {
      err = e // it couldn't be noted, so nothing goes out
    }
    // broken off while handing over (a full disk, say): the record stays, and lookAt carries on under the same numbers
    if (!err) err = await this.handOver(job.id).catch((e) => (fs.existsSync(this.jobFile(job.id)) ? null : e))
    const now = () => this.publicJob(this.getJob(job.id))
    if (!err) return now()
    if (err.sendState === 'maybe') throw Object.assign(err, { job: now() })
    fs.rmSync(this.jobFile(job.id), { force: true })
    const p = readJson(this.projectFile(rec.projectId), null)
    if (p && fresh && p.jobs.every((id) => id === job.id)) this.deleteProject(p.id)
    else if (p) this.changeProject(p.id, (x) => (x.jobs = x.jobs.filter((id) => id !== job.id)))
    throw err
  }
  // The takes that haven't gone yet, one after another; what comes back is written down at once. Returns why, when the
  // first one didn't go and so none did (the others aren't tried). While the site can't be reached they stay as they
  // are, and the next look hands them over under the same numbers.
  async handOver(id) {
    const file = this.jobFile(id)
    HANDING.add(file)
    try {
      const fal = this.fal()
      for (const n of this.getJob(id).plan.takes.filter((t) => t.status === 'sending').map((t) => t.candidate)) {
        const going = this.getJob(id)
        const at = going.plan.takes.find((t) => t.candidate === n)
        if (at.status !== 'sending') continue // stopped meanwhile
        // on its way from here on: it can't be called back any more (cancelFal)
        if (!at.out) (at.out = true), writeWhole(file, going)
        const got = await fal.submit(at.endpoint, at.input, { order: at.order }).then(
          (r) => ({ ...r, status: 'queued' }),
          (err) => ({ status: 'failed', error: err.message, err })
        )
        const { err, ...now } = got
        if (err?.code === 'offline') return null
        const job = this.getJob(id)
        const t = job.plan.takes.find((x) => x.candidate === n)
        if (t.status === 'sending') Object.assign(t, now)
        delete t.input
        delete t.out
        const none = !!err && !job.plan.takes.some((x) => x.requestId)
        if (none) job.plan.takes = job.plan.takes.filter((x) => x.status !== 'sending')
        if (!job.plan.takes.some((x) => x.status === 'sending')) delete job.owner
        if (job.plan.cost?.each) job.plan.cost.usd = Math.round(job.plan.cost.each * job.plan.takes.filter((x) => x.requestId || x.status === 'sending').length * 100) / 100
        writeWhole(file, this.stand(job))
        if (none) return err
      }
      return null
    } finally {
      HANDING.delete(file)
    }
  }
  // A new run's name, which its files go by: never one a file or another run here has (a run taken off a shot leaves its
  // videos where they are, and the next one must not be taken for it).
  runName(project, tail, folder) {
    const names = new Set(project.jobs.map((id) => readJson(this.jobFile(id), null)?.name))
    let files = []
    try {
      files = fs.readdirSync(path.join(this.dataDir, folder))
    } catch {}
    for (let n = project.jobs.length + 1; ; n++) {
      const name = `${slug(project.name)}_${project.id}_${tail}${n}`
      if (!names.has(name) && !files.some((f) => f.startsWith(`${name}_`) || f.startsWith(`${name}.`))) return name
    }
  }

  // The take a person picks becomes the shot's final, as it is and free. (The relay takes no draft-then-finish.)
  planFinishJob(jobId) {
    const source = this.getJob(jobId)
    if (source.kind !== 'previews') throw new Error('Needs a previews job id.')
    const { resolved: r, engine } = source.plan
    return { width: r.width, height: r.height, seconds: r.seconds, fps: 24, way: 'take', engine }
  }
  priceFinish() {
    return FREE
  }
  async finishCandidate({ jobId, candidate = 1 }) {
    const source = this.getJob(jobId)
    const resolved = this.planFinishJob(jobId)
    const { engine, request } = source.plan
    const n = Number(candidate)
    const take = (source.outputs || []).find((o) => o.kind === 'preview' && o.candidate === n)
    if (!take) throw new Error(`备选 ${n} 还没有做好。`)
    const final = { ...take, kind: 'final' }
    delete final.candidate
    return this.recordJob({ kind: 'finish', projectId: source.projectId, name: source.name, parent: source.id, status: 'success', outputs: [final], plan: { engine, finish: { candidate: n, way: 'take' }, request, resolved } })
  }

  // ---------- Anime (anime.js): one look for every scene, on every online model and provider ----------
  // The look checked and worded into the prompt (once). It runs on every model here.
  withAnime(input) {
    if (input) input = { ...input, ...(ENGINES[input.engine] ? {} : { engine: SEEDANCE }), payer: 'fal' }
    if (!input?.anime) return input
    if (!ANIME_ENGINES.includes(input.engine)) throw new Error('Anime scenes run on Kling 4.5, Seedance 2.5 or HappyWan.')
    const look = animeLook(input.anime)
    return { ...input, anime: look, ...(input.prompt ? { prompt: animePrompt(input.prompt, look) } : {}) }
  }

  // An anime job's look: its own request's, or (a finish) the job it finishes.
  animeOf(job) {
    const own = job?.plan?.request?.anime || job?.plan?.anime
    if (own) return own
    if (job?.parent) {
      try {
        return this.getJob(job.parent)?.plan?.request?.anime || null
      } catch {
        return null
      }
    }
    return null
  }

  // A take re-timed to the look's drawings per second (and its sound kept or dropped) on this PC: x.mp4 -> x_anime.mp4
  // beside it, the original kept. Returns the file to show; the original when there's nothing to do or ffmpeg fails.
  async animeTake(file, look) {
    if (!look || !file) return file
    const out = animeFileOf(file)
    const part = partOf(out)
    const args = animeFfmpegArgs(file, part, look)
    if (!args) return file
    if (fs.existsSync(out)) return out
    try {
      await new Promise((done, fail) => {
        const p = spawn(FFMPEG, args, { windowsHide: true })
        let err = ''
        p.stderr.on('data', (d) => (err += d))
        p.on('error', fail)
        p.on('close', (code) => (code === 0 ? done() : fail(new Error(err.trim().split('\n').pop() || String(code)))))
      })
      fs.renameSync(part, out)
      return out
    } catch (err) {
      fs.rmSync(part, { force: true })
      // the take stays as the model made it; the anime look is only missing its held drawings
      void err
      return file
    }
  }

  // A finished take's file in the data folder: whole and in its place at once, without sound when it was asked for so,
  // and re-timed for an anime look.
  async takeFile(job, t, url, waits) {
    const file = path.join(this.dataDir, engineOf(job.plan.engine).folder, `${job.name}_${job.kind === 'finish' ? 'final' : `c${t.candidate}`}.mp4`)
    if (!fs.existsSync(file)) {
      const came = partOf(file)
      try {
        await falDownload(url, came, { waits })
        if (job.plan.request?.audio === false) await silence(FFMPEG, came)
        fs.renameSync(came, file)
      } finally {
        fs.rmSync(came, { force: true })
      }
    }
    return this.animeTake(file, this.animeOf(job))
  }

  // Asks the relay about each take still going; a finished one is downloaded into the data folder, with
  // its draft id kept for the 1080p finish.
  async refreshFal(job) {
    const fal = this.fal()
    const takes = job.plan.takes || []
    let note = null
    for (const t of takes) {
      if (!t.requestId || ['completed', 'failed', 'cancelled'].includes(t.status)) continue
      // made, but its file wouldn't come down just now: the others aren't kept waiting for it
      if (t.again > Date.now()) {
        note = t.why
        continue
      }
      const waits = t.again ? [] : undefined
      try {
        const s = await fal.status(t)
        t.status = s.status
        if (s.error) t.error = String(s.error).slice(0, 500)
        if (!['completed', 'failed', 'cancelled'].includes(s.status) && Date.now() - Date.parse(job.createdAt) > DAY) Object.assign(t, { status: 'failed', error: '过了一天模型服务还没有做完，不再等了。积分可能已经扣了，请先到模型服务后台查看这一单，再决定要不要重做。' })
        if (s.status === 'completed') {
          const v = job.plan.relay?.tool === 'dub' ? { url: s.result?.audio?.[0]?.url || null } : falVideoOf(s.result)
          if (!v.url) throw new Error('模型服务说做好了，但没有给出文件地址。')
          if (job.plan.relay) t.file = await this.relayFile(job, t, v.url, waits)
          else t.file = await this.takeFile(job, t, v.url, waits)
          if (v.draftId) t.draftId = v.draftId
          for (const k of ['again', 'why', 'since']) delete t[k]
        }
      } catch (err) {
        note = err.message
        // paid for and made: its file is fetched again for a day, then it is said where to look for it
        if (t.status === 'completed' && !t.file) {
          t.since ||= Date.now()
          if (Date.now() - t.since > DAY) Object.assign(t, { status: 'failed', error: `已经做好了，但成品一直取不回来（${err.message.replace(/。$/, '')}）。积分已经花了，请先到模型服务后台查看这一单，成品可能还在那里。` })
          else Object.assign(t, { status: 'in_progress', again: Date.now() + GAP, why: (note = `已经做好了，成品暂时取不回来，过一会儿会自动再取（${err.message.replace(/。$/, '')}）。`) })
        }
      }
    }
    // the assistant's tools look from a program of their own: a job that one of them has finished stays finished, and one
    // that was deleted meanwhile isn't written again
    const cur = readJson(this.jobFile(job.id), null)
    if (cur && ENDED.includes(cur.status)) return this.publicJob(cur)
    const out = this.stand({ ...(cur || job), plan: { ...(cur || job).plan, takes } })
    if (cur) writeWhole(this.jobFile(job.id), out)
    return this.publicJob(note && !ENDED.includes(out.status) ? { ...out, note } : out)
  }
  // A job as its takes stand: its state, its files, and once it has ended how long it took and what went wrong (a job that
  // was stopped while it went out can turn out to be going after all).
  stand({ finishedAt, seconds, note, error, ...job }) {
    const takes = job.plan.takes || []
    const status = jobStatusOf(takes)
    const out = { ...job, status }
    out.outputs =
      job.kind === 'finish' || job.plan.relay
        ? takes.filter((t) => t.file).map((t) => ({ kind: 'final', path: t.file, filename: path.basename(t.file), url: localFileUrl(t.file) }))
        : takes.filter((t) => t.file).map((t) => ({ kind: 'preview', candidate: t.candidate, seed: t.seed, path: t.file, filename: path.basename(t.file), url: localFileUrl(t.file), draftTaskId: t.draftId || null }))
    if (ENDED.includes(status)) {
      // the copy that was sent in (改视频, 放大) has done its work
      if (job.plan.relay?.sent && !HANDING.has(this.jobFile(job.id))) fs.rmSync(job.plan.relay.sent, { force: true })
      out.finishedAt = now()
      out.seconds = Math.max(1, Math.round((Date.parse(out.finishedAt) - Date.parse(job.createdAt)) / 1000))
      const problems = takes.map((t) => (t.status === 'failed' ? `第 ${t.candidate} 条没有做成${t.error ? `：${t.error.slice(0, 300).replace(/。$/, '')}` : ''}。` : t.status === 'cancelled' ? `第 ${t.candidate} 条已取消。` : null)).filter(Boolean)
      if (problems.length) out[status === 'success' ? 'note' : 'error'] = problems.join(' ')
    }
    return out
  }

  // Takes that haven't gone out aren't sent any more. The relay can't take back what it has been given: that is made and
  // charged for all the same, so it is followed to its end and kept. going: how many those are.
  async cancelFal(id) {
    const job = this.getJob(id)
    const off = job.plan.takes.filter((t) => t.status === 'sending' && !t.out)
    const going = job.plan.takes.filter((t) => !off.includes(t) && ['sending', 'queued', 'in_progress'].includes(t.status)).length
    if (off.length && !ENDED.includes(job.status)) {
      for (const t of off) t.status = 'cancelled'
      writeWhole(this.jobFile(id), this.stand(job))
    }
    const result = !going ? '已经停下，没有扣积分。' : `有 ${going} 条已经交给模型服务，停不下来，也会照样扣积分，做好了会自己放进来。${off.length ? '没交出去的不再拍了。' : ''}`
    const shown = () => this.publicJob(this.getJob(id))
    return { job: going ? await this.refreshJob(id).catch(shown) : shown(), result, going }
  }

  // Saves a job record and returns it as the window sees it.
  recordJob({ kind, projectId, name, plan, parent = null, status = 'queued', outputs = [], owner = null }) {
    const job = { id: randomUUID().slice(0, 12), kind, projectId, parent, name, status, createdAt: now(), where: 'relay', plan, outputs, ...(owner ? { owner } : {}), ...(status === 'success' ? { finishedAt: now() } : {}) }
    writeWhole(this.jobFile(job.id), job)
    if (projectId) this.touchProject(projectId, job.id)
    return this.publicJob(job)
  }

  // Continuation only (contonly.js): the new part of a continued take whose file still starts with the clip it carries
  // on, saved next to it as <name>_new.mp4.
  async continuationOnly({ jobId }) {
    const job = this.getJob(jobId)
    const out = (job.outputs || []).find((o) => o.kind === 'final') || (job.outputs || []).find((o) => o.kind === 'preview')
    if (this.requestOf(job).mode !== 'continue') throw new Error('Pick a finished version of a continued shot.')
    if (!out?.path || !fs.existsSync(out.path)) throw new Error('这个文件已经不在了。')
    const seconds = job.plan?.resolved?.seconds
    const info = await probe(FFPROBE, out.path)
    const start = newPartStart({ duration: info.duration, seconds, fps: info.fps || 24 })
    if (start == null) throw new Error('这段视频里只有新拍的部分，不用再剪。')
    const file = newPartPath(out.path)
    await new Promise((done, fail) => {
      const p = spawn(FFMPEG, newPartArgs({ file: out.path, out: file, start }), { windowsHide: true })
      let err = ''
      p.stderr.on('data', (d) => (err += d))
      p.on('error', fail)
      p.on('close', (code) => (code === 0 ? done() : fail(new Error(`ffmpeg couldn’t cut the new part: ${err.trim().split('\n').pop() || code}`))))
    })
    return { kind: 'video', path: file, filename: path.basename(file), url: localFileUrl(file), seconds: Math.round(seconds * 100) / 100, start }
  }

  // A larger or smoother copy of a finished video, made by the relay's upscaler; its sound is kept. tier: 1080p, 2k, 4k.
  async enhanceFinal({ jobId, tier = '1080p', fps = null, spend = null }) {
    const source = this.getJob(jobId)
    const out = source.outputs.find((o) => o.kind === 'final') || source.outputs.find((o) => o.kind === 'master') || source.outputs.find((o) => o.kind === 'preview')
    if (!out?.path || !fs.existsSync(out.path)) throw new Error('这个镜头还没有能放大的成片。')
    return this.relayVideo({ tool: 'upscale', file: out.path, tier, fps, projectId: source.projectId || null, parent: source.id, label: '放大', spend })
  }

  // What a take was asked for: its own request, else its parent's (a finish's is its hunt's; an enhance's, its finish's).
  requestOf(job) {
    let j = job
    for (let k = 0; k < 4 && j; k++) {
      if (j.plan?.request) return j.plan.request
      try {
        j = j.parent ? this.getJob(j.parent, { refresh: false }) : null
      } catch {
        j = null
      }
    }
    return {}
  }
  // The file itself, by path or by the address the window plays it from.
  async localCopy(file) {
    const p = typeof file === 'string' ? file : file?.path
    if (p && fs.existsSync(p)) return p
    const q = file?.url && new URL(file.url).searchParams.get('p')
    if (q && fs.existsSync(q)) return q
    throw new Error('That file is not on this PC.')
  }

  // Every render, newest first: shot finals, takes and larger copies.
  library() {
    const items = []
    const chars = this.characters()
    for (const p of this.listProjects()) {
      if (p.trainingId) continue
      // a deleted sequence's shots: its sequence is gone, so they'd open a blank page
      if (p.sequenceId && !fs.existsSync(this.sequenceFile(p.sequenceId))) continue
      const jobs = this.listJobs(p.id)
      // a shot hunted more than once numbers its runs, so two takes never share the label "Preview 1"
      const byAge = (a, b) => String(a.createdAt).localeCompare(String(b.createdAt))
      const runs = new Map(jobs.filter((j) => j.kind === 'previews').sort(byAge).map((j, i) => [j.id, i + 1]))
      // several finishes of one run read Final, Final 2...; an enhanced final keeps its finish's name plus how
      const finishes = new Map()
      for (const j of jobs.filter((x) => x.kind === 'finish').sort(byAge)) {
        const n = jobs.filter((x) => x.kind === 'finish' && x.parent === j.parent && byAge(x, j) < 0).length + 1
        finishes.set(j.id, { run: j.parent, name: n > 1 ? `成片 ${n}` : '成片' })
      }
      const enhanced = (e) => `放大到 ${String(e?.resolution || '').toUpperCase()}`
      for (const j of jobs) {
        // what was asked for (a finish or an enhance asks through its run), for the Library's filters
        const up = (x) => jobs.find((y) => y.id === x?.parent)
        const req = j.plan?.request || up(j)?.plan?.request || up(up(j))?.plan?.request || {}
        for (const o of j.outputs || []) {
          if (!['final', 'preview'].includes(o.kind)) continue
          // a finish whose cached latent was dropped renders its preview again: the run already shows that take
          if (o.kind === 'preview' && j.kind !== 'previews' && runs.has(j.parent)) continue
          // set: the shot (or the sequence a shot render belongs to), so its takes show as one tile
          const fin = finishes.get(j.kind === 'enhance' ? j.parent : j.id)
          const runRaw = runs.size > 1 && runs.get(j.kind === 'previews' ? j.id : fin?.run ?? j.parent)
          const run = runRaw || 0
          const name = o.kind !== 'final' ? `备选 ${o.candidate}` : j.kind === 'enhance' ? `${fin?.name || '成片'} · ${enhanced(j.plan?.enhance)}` : fin?.name || '成片'
          const variant = `${run ? `第 ${run} 次 · ` : ''}${name}`
          const about = renderFacts({ job: j, jobs, output: o, request: req, characters: chars })
          items.push({ ...about, key: `${j.id}:${o.kind}:${o.candidate || ''}`, label: `${p.name} · ${variant}`, group: p.sequenceId ? '连续镜头里的镜头' : 'Shots', at: j.finishedAt || j.createdAt, file: { path: o.path, url: o.url, filename: o.filename }, set: p.sequenceId ? `sequence:${p.sequenceId}` : `project:${p.id}`, setName: p.name.replace(/ \(sequence\)$/, ''), variant: p.sequenceId ? `Shot ${variant.toLowerCase()}` : variant, rank: (o.kind === 'final' ? 0 : 10 + (o.candidate || 0)) + (run ? (runs.size - run) * 100 : 0), projectId: p.sequenceId ? null : p.id, sequenceId: p.sequenceId || null, jobId: j.id, mode: req.mode || null, character: req.character || null, aspect: req.aspect || null })
        }
      }
    }
    for (const sq of this.listSequences()) {
      for (const f of sq.films || []) if (fs.existsSync(f.path)) items.push({ key: `${sq.id}:${f.id}`, label: `${sq.name} · 成片`, group: 'Sequences', at: f.createdAt, file: { path: f.path, url: localFileUrl(f.path), filename: path.basename(f.path) }, set: `sequence:${sq.id}`, setName: sq.name, sequenceId: sq.id, projectId: null, variant: 'Final', rank: 0 })
    }
    const seen = new Set() // a finish job lists its picked preview again
    const out = items.filter((i) => !seen.has(i.file.path || i.file.url) && seen.add(i.file.path || i.file.url)).sort((a, b) => String(b.at).localeCompare(String(a.at)))
    const named = new Map() // the same version made twice (a SeedVR2 run repeated) reads "… (2)" for the newer one
    for (const i of [...out].reverse()) {
      const k = `${i.set}|${i.variant}`
      const n = (named.get(k) || 0) + 1
      named.set(k, n)
      if (n > 1) Object.assign(i, { variant: `${i.variant} (${n})`, label: `${i.label} (${n})` })
    }
    return out
  }
  // ---------- prompt writer ----------
  // request: {idea, mode, seconds, character, media, engine, anime, voiceLine, promptMode}. Each model has its own rules
  // (seedwriter.js) and reference names.
  async writePrompt(request) {
    let { idea, character: charId = 'none', mode = 'text', seconds = 5, media = [] } = request
    if (!idea?.trim()) throw new Error('Describe the idea first.')
    const target = ENGINES[request.engine] ? request.engine : HAPPYWAN
    const character = charId === 'none' ? null : this.characters().find((c) => c.id === charId) || null
    // a model that takes no reference pictures gets the character in words, and the writer must know that
    await relayTools()
    const seen = mode === 'frames' || roomFor(target) !== 0
    const files = media.filter((m) => seen || m.kind !== 'picture').map((m) => ({ kind: m.kind, file: m.file || m.path, ...(mode === 'reference' && hasCard(m.card) ? { what: cardText(m.kind, m.card) } : {}) }))
    // an Anime scene: the writer is told the look and weaves it into the model's own form; the look is checked after
    const look = request.anime ? animeLook(request.anime) : null
    if (look) idea = animeIdea(idea, look)
    const written = await writeVideoPrompt({ idea, mode, seconds, character, face: character && seen ? this.facePicture(character, this.resourcesDir) : null, looks: character ? wordsFor(character) : '', media: files, voiceLine: target === KLING ? null : request.voiceLine || null, target, variant: target === KLING ? request.promptMode || 'director' : null })
    return look && typeof written === 'string' ? animePrompt(written, look) : written
  }

  async writeStory({ story, shots = 3, seconds = 10, character: charId = 'none' }) {
    if (!story?.trim()) throw new Error('Write the story first.')
    const character = charId === 'none' ? null : this.characters().find((c) => c.id === charId) || null
    return writeStory({ story, shots: Math.min(8, Math.max(1, shots)), seconds, character })
  }

  // ---------- sequences (sequence.js): shots that carry on from each other and play as one film ----------
  sequenceFile = (id) => path.join(this.dataDir, 'sequences', `${id}.json`)
  listSequences() {
    const dir = path.join(this.dataDir, 'sequences')
    if (!fs.existsSync(dir)) return []
    return fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => readJson(path.join(dir, f), null)).filter((s) => s?.id && s.name).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
  }
  getSequence(id) {
    const s = readJson(this.sequenceFile(id), null)
    if (!s) throw new Error(`No sequence ${id}`)
    return s
  }
  saveSequence(seq) {
    const out = { ...seq, updatedAt: now() }
    writeWhole(this.sequenceFile(seq.id), out)
    return out
  }
  // The sequence and its hidden shot; the videos stay in the data folder.
  deleteSequence(id) {
    const s = this.getSequence(id)
    if (this.going(s.projectId)) throw new Error(STILL)
    for (const p of this.listProjects()) if (p.sequenceId === id) this.deleteProject(p.id)
    fs.rmSync(this.sequenceFile(id), { force: true })
    return s
  }

  // ---------- jobs ----------
  jobFile = (id) => path.join(this.dataDir, 'jobs', `${id}.json`)
  getJob(id) {
    const job = readJson(this.jobFile(id), null)
    if (!job) throw new Error(`No job ${id}`)
    return job
  }
  // The newest render that failed in the last `withinMs` (30 minutes), for the chat's context: its name, kind,
  // how long ago, and the reason in words (failures.js) or the relay's own first line. Looks at the 40 newest jobs.
  recentProblem({ withinMs = 30 * 60 * 1000, now = Date.now() } = {}) {
    const dir = path.join(this.dataDir, 'jobs')
    if (!fs.existsSync(dir)) return null
    const files = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs }))
      .filter((x) => x.t > now - withinMs)
      .sort((a, b) => b.t - a.t)
      .slice(0, 40)
    for (const { f, t } of files) {
      const job = readJson(path.join(dir, f), null)
      if (job?.status !== 'error') continue
      const ex = explainFailure(job.error, { where: job.where, kind: job.kind })
      return { jobId: job.id, name: job.name || null, kind: job.kind || null, minutesAgo: Math.max(0, Math.round((now - t) / 60000)), reason: ex?.title || String(job.error || 'it failed').split('\n')[0].slice(0, 200) }
    }
    return null
  }
  // Adds fields to a saved job (its take ranking); returns the job as the window sees it.
  updateJob(id, patch) {
    const job = { ...this.getJob(id), ...patch }
    writeWhole(this.jobFile(id), job)
    return this.publicJob(job)
  }

  // One look at a job at a time: two at once (the tray, the chat and a page all ask) would each fetch and cut its file.
  refreshJob(id) {
    const file = this.jobFile(id)
    if (!LOOKING.has(file)) LOOKING.set(file, this.lookAt(id).finally(() => LOOKING.delete(file)))
    return LOOKING.get(file)
  }
  // The same, for a page that keeps a job's id: one whose record was deleted has failed, one that couldn't be asked about
  // just now is null.
  async followJob(id) {
    return this.refreshJob(id).catch((err) => (/^No job/.test(err.message) ? { status: 'error', error: '这一条的拍摄记录已经删掉了。' } : null))
  }
  async lookAt(id) {
    let job = this.getJob(id)
    if (ENDED.includes(job.status)) return this.publicJob(job)
    // a record from before the relay, left waiting for a renderer that is gone
    if (!job.plan?.takes) return this.updateJob(id, { status: 'error', error: '这条任务是旧版本留下的，已经没有机器在做它。重新生成一次就好。', finishedAt: now() })
    if (job.plan.takes.some((t) => t.status === 'sending')) {
      // still being handed over, from here or by the program that wrote it down
      if (HANDING.has(this.jobFile(id)) || (job.owner !== ME && alive(job.owner))) return this.publicJob(job)
      // that program was stopped in between: the rest goes out under the same numbers, unless it's long ago
      if (Date.now() - Date.parse(job.createdAt) < DAY) await this.handOver(id)
      else {
        for (const t of job.plan.takes) if (t.status === 'sending') Object.assign(t, { status: 'failed', error: '提交的时候服务停了，隔了一天多才恢复，说不准模型服务有没有收单。请先到模型服务后台查看，再决定要不要重做。', input: undefined })
        writeWhole(this.jobFile(id), this.stand(job))
      }
      job = this.getJob(id)
      if (ENDED.includes(job.status)) return this.publicJob(job)
    }
    return this.refreshFal(job)
  }

  // Why a failed run can't be sent again (null when it can). It is paid again, so the window asks first.
  retryBlock(job) {
    if (job?.status !== 'error') return 'Only a render that failed can be sent again.'
    if (job.kind === 'previews') return retryRequest(job) ? null : 'It was made before IV Studio kept what a render was asked for: film it again from the shot.'
    if (job.kind !== 'finish') return 'Only a shot’s takes or its finish can be sent again.'
    const source = job.parent ? readJson(this.jobFile(job.parent), null) : null
    if (source?.kind !== 'previews' || source.status !== 'success') return 'The takes it was finishing are gone: film the shot again.'
    return job.plan?.finish?.candidate ? null : 'It doesn’t say which take it was finishing: pick the take again.'
  }
  // { kind: 'previews' | 'finish', input }; throws when it can't be sent again
  retryInput(id) {
    const job = this.getJob(id)
    const why = this.retryBlock(job)
    if (why) throw new Error(why)
    return job.kind === 'finish' ? { kind: 'finish', input: { jobId: job.parent, ...job.plan.finish } } : { kind: 'previews', input: retryRequest(job) }
  }
  retryPrice(id) {
    const { kind, input } = this.retryInput(id)
    return kind === 'finish' ? this.priceFinish(input) : this.priceRender(input)
  }
  async retryJob(id, spend) {
    const { kind, input } = this.retryInput(id)
    return kind === 'finish' ? this.finishCandidate({ ...input, spend }) : this.generatePreviews({ ...input, spend })
  }

  async cancelJob(id) {
    // a look that is under way writes down what it found first
    await LOOKING.get(this.jobFile(id))?.catch(() => {})
    const job = this.getJob(id)
    if (ENDED.includes(job.status)) return { job: this.publicJob(job), result: '已经做完了。' }
    if (job.plan?.takes) return this.cancelFal(id)
    return { job: this.updateJob(id, { status: 'cancelled', finishedAt: now() }), result: '已经停下，没有扣积分。' }
  }

  publicJob(job) {
    // a failed job also says what went wrong in plain words (failures.js); job.error stays as the relay wrote it
    const explain = job.status === 'error' && job.error ? explainFailure(job.error, { kind: job.kind }) : null
    const p = job.plan || {}
    return { ...job, ...(explain ? { explain } : {}), plan: { resolved: p.resolved, request: p.request, finish: p.finish, asked: p.asked, enhance: p.enhance, relay: p.relay && { tool: p.relay.tool, label: p.relay.label }, engine: p.engine, payer: p.payer, refs: p.refs, cost: p.cost } }
  }

  listJobs(projectId) {
    const ids = projectId ? this.getProject(projectId).jobs : []
    return ids.map((id) => readJson(this.jobFile(id), null)).filter(Boolean).map((j) => this.publicJob(j))
  }
}
