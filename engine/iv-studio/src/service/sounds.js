// Audio -> Sounds: sound effects, ambiences, one-shots and short loops from a description, made by the relay's Seed
// Audio 1.5 (relayaudio.js), one to four takes each; the finished files go to the data folder's sounds/.
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { AUDIO_MODEL, audioProblem, begin, cancelled, now, refreshed, seedOf } from './relayaudio.js'
import { askWriter } from './writer.js'

export const SOUND_KINDS = [
  { id: 'sfx', label: 'Sound effect', example: 'A heavy wooden door slams shut in a stone hallway, a short echo after.', seconds: 4 },
  { id: 'ambience', label: 'Ambience', example: 'Steady rain on a tin roof, distant rolling thunder, water dripping from a gutter close by.', seconds: 15 },
  { id: 'oneshot', label: 'One-shot', example: 'A deep cinematic boom with a long sub tail, dry and close.', seconds: 3 },
  { id: 'loop', label: 'Music loop', example: 'A warm Rhodes chord loop with soft tape saturation, laid-back, 84 BPM.', seconds: 10 }
]
export const SOUND_LIMITS = { min: 1, max: 120, takes: 4 }
export const SOUND_ENGINE = { label: AUDIO_MODEL, by: '中转站', licence: '以中转站的条款为准。' }
const KIND = { sfx: '一个音效', ambience: '一段环境声，可以循环播放', oneshot: '一个单独的短音', loop: '一段可以循环的纯音乐', both: '一段环境声，加上其中发生的音效' }

// How the writer expands a description, per kind (IV Studio's own wording).
const WRITE_RULES = {
  sfx: 'Describe one sound effect for a generative audio model: the source, what it is made of (metal, wood, glass, skin, water), the space it happens in (a small room, a hall, outdoors, underwater, close or far), and how it moves through time (the attack, what follows, how it ends). One or two dense sentences, no lists.',
  ambience: 'Describe a background ambience for a generative audio model: the place, the steady bed of sound, two or three details that come and go over it, and how near or far each one is. It should loop naturally. One or two dense sentences, no lists.',
  oneshot: 'Describe one short, isolated sample for music production: the instrument or source, how it is struck or played, its tone and texture, and how it is recorded (dry or roomy, close-miked). One sentence.',
  loop: 'Describe a short instrumental music loop for a generative audio model: the instrument or groove, how it is played, its tone, the style and mood, and its tempo in BPM. It should loop seamlessly. One or two sentences.',
  // Edit's Sound for this stretch only (soundhere.js): one sound that holds the place's bed and what happens over it
  both: 'Describe the sound of one moment in a film for a generative audio model: first the steady ambience of the place (its bed of sound and how near or far it is), then the sound effects that happen over it in the order they happen, each with its source, material and space. No music, no speech. One or two dense sentences, no lists.'
}
const WRITE_SCHEMA = { type: 'object', properties: { description: { type: 'string' }, seconds: { type: 'integer' } }, required: ['description', 'seconds'] }

const readJson = (f, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'))
  } catch {
    return fallback
  }
}

export class Sounds {
  constructor({ dataDir, probe }) {
    this.dir = path.join(dataDir, 'sounds')
    this.probe = probe
  }

  file = () => path.join(this.dir, 'sounds.json')
  all = () => readJson(this.file(), [])
  saveAll = (list) => (fs.mkdirSync(this.dir, { recursive: true }), fs.writeFileSync(this.file(), JSON.stringify(list, null, 1)))

  async status() {
    const error = await audioProblem()
    return { ready: !error, ...(error && { error }), engine: SOUND_ENGINE }
  }

  // The relay's text model turns a few words into a full description and a length.
  async write({ idea, kind = 'sfx' }) {
    const k = SOUND_KINDS.find((x) => x.id === kind) || SOUND_KINDS[0]
    const words = String(idea || '').trim()
    if (!words) throw new Error('Write a few words about the sound first.')
    const system = `${WRITE_RULES[kind === 'both' ? 'both' : k.id]}\nAlso give its length in whole seconds (${SOUND_LIMITS.min} to ${SOUND_LIMITS.max}): impacts and clicks 1-3, actions 3-6, ambiences 10-30, loops one or two bars.\nAnswer as JSON: {"description": "...", "seconds": n}.`
    const user = `The sound: ${words}`
    const out = await askWriter({ system, user, schema: WRITE_SCHEMA, maxTokens: 1500 })
    const description = String(out?.description || '').trim()
    if (!description) throw new Error('The writer gave nothing back. Try again.')
    const seconds = Math.min(SOUND_LIMITS.max, Math.max(SOUND_LIMITS.min, Math.round(Number(out.seconds) || k.seconds)))
    return { description, seconds }
  }

  // place: where in an edit it lands when it's done (Edit's "Sound for this stretch", soundhere.js), kept on the record so
  // it lands after a restart.
  async create({ description, kind = 'sfx', seconds = 5, takes = 1, seed = null, name, place = null } = {}) {
    const text = String(description || '').trim()
    if (!text) throw new Error('先描述这个声音：什么发出的、什么材质、在哪里。')
    const secs = Math.round(Number(seconds) * 10) / 10
    if (!(secs >= SOUND_LIMITS.min && secs <= SOUND_LIMITS.max)) throw new Error(`长度是 ${SOUND_LIMITS.min} 到 ${SOUND_LIMITS.max} 秒。`)
    const n = Math.min(SOUND_LIMITS.takes, Math.max(1, Math.round(Number(takes) || 1)))
    const requests = await begin(`${KIND[kind] || KIND.sfx}，约 ${secs} 秒，没有人说话。${text}`, secs, n)
    const sound = { id: randomUUID().slice(0, 8), name: String(name || '').trim() || text.split(/[.,;，。；\n]/)[0].slice(0, 48), kind, description: text, seconds: secs, takes: requests.length, seed: seedOf(seed), status: 'running', requests, files: [], createdAt: now(), ...(place && { place }) }
    this.saveAll([sound, ...this.all()])
    return sound
  }
  refresh = async (sound) => refreshed(this, sound)

  async list() {
    return Promise.all(this.all().map((s) => this.refresh(s)))
  }

  async get(id) {
    const s = this.all().find((x) => x.id === id)
    if (!s) throw new Error(`No sound ${id}.`)
    return this.refresh(s)
  }

  rename(id, name) {
    if (!String(name || '').trim()) throw new Error('Give the sound a name.')
    const list = this.all()
    const s = list.find((x) => x.id === id)
    if (!s) throw new Error(`No sound ${id}.`)
    s.name = String(name).trim()
    this.saveAll(list)
    return s
  }

  // Notes on a sound's place in an edit: { landed: clipId } or { error }.
  setPlace(id, patch) {
    const list = this.all()
    const s = list.find((x) => x.id === id)
    if (!s?.place) return null
    s.place = { ...s.place, ...patch }
    this.saveAll(list)
    return s
  }

  cancel = async (id) => cancelled(this, id)

  // Removes the sound and its files (one still being made is only forgotten).
  // files: false leaves the files to the caller (Select, then Delete, sends them to the Recycle Bin first: bulkdelete.js).
  async delete(id, { files = true } = {}) {
    const s = this.all().find((x) => x.id === id)
    if (!s) throw new Error(`No sound ${id}.`)
    if (files) for (const f of s.files || []) fs.rmSync(f.file, { force: true })
    this.saveAll(this.all().filter((x) => x.id !== id))
    return { deleted: id }
  }
}
