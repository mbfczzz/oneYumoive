// Music: songs and instrumentals made by the relay's Seed Audio 1.5 (relayaudio.js). A song's record keeps its request;
// the finished file goes to the data folder's music/.
// Remix: a song the person brings (or one made here) goes up as reference sound, up to 3 minutes of it, and comes back in
// a new style; strength says how freely. Its tempo comes from Reel's beat finder and its key from musickey.js; the person
// can change both.
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { estimateKey } from './musickey.js'
import { findBeats } from './reel.js'
import { AUDIO_MODEL, audioProblem, begin, cancelled, now, refreshed, seedOf, upload } from './relayaudio.js'

export const MUSIC_ENGINES = [{ id: 'seed', label: AUDIO_MODEL, short: '中转站', maxSeconds: 300, note: '按描述生成配乐或歌曲，最长 5 分钟。', licence: '以中转站的条款为准。' }]
export const MUSIC_KEYS = ['C', 'C#', 'Db', 'D', 'D#', 'Eb', 'E', 'F', 'F#', 'Gb', 'G', 'G#', 'Ab', 'A', 'A#', 'Bb', 'B'].flatMap((k) => [`${k} major`, `${k} minor`])
export const MUSIC_DEFAULTS = { engine: 'seed', seconds: 60, bpm: 120, key: 'C major', timesignature: '4', language: 'en' }
// Remix strength: how freely the relay re-plays the song. Seed Audio reads up to six references of 30 s each.
export const REMIX = {
  min: 0.4,
  max: 0.9,
  default: 0.65,
  maxSeconds: 180,
  presets: [
    { id: 'subtle', label: 'Subtle', strength: 0.5, note: 'The same song with a new sound' },
    { id: 'remix', label: 'Remix', strength: 0.65, note: 'Same shape, clearly restyled' },
    { id: 'reimagine', label: 'Reimagine', strength: 0.8, note: 'A loose take on the original' }
  ]
}
const REF_SECONDS = 30
const keepWords = (n) => (n < 0.58 ? '旋律、和声、结构和速度都照原曲，只换编配和音色' : n < 0.75 ? '保留原曲的主旋律和段落结构，编配按新风格重做' : '只保留原曲主旋律的影子，其余按新风格自由发挥')
const AUDIO = /\.(mp3|wav|flac|m4a|aac|ogg|opus|wma)$/i
const RATE = 11025 // the rate songs are read at for their tempo and key

const readJson = (file, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
}
const writeJson = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(value, null, 2))
  fs.renameSync(`${file}.tmp`, file)
}

// decode() for Music from an ffmpeg runner (Edits.run): a file as mono Float32 samples at `rate`.
export const monoDecoder = (run) => async (file, rate) => {
  const pcm = await run(['-v', 'error', '-i', file, '-vn', '-ac', '1', '-ar', String(rate), '-f', 'f32le', 'pipe:1'])
  // (copied: a Buffer's bytes needn't start on a 4-byte boundary)
  return new Float32Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + (pcm.byteLength - (pcm.byteLength % 4))))
}


export class Music {
  // decode(file, rate): a file's sound as mono Float32 samples at that rate (ffmpeg); Remix reads tempo and key with it.
  constructor({ dataDir, probe, ffmpeg, decode = null }) {
    this.dir = path.join(dataDir, 'music')
    this.probe = probe
    this.ffmpeg = ffmpeg
    this.decode = decode
  }

  songsFile = () => path.join(this.dir, 'songs.json')
  all = () => readJson(this.songsFile(), [])
  saveAll = (list) => writeJson(this.songsFile(), list)

  async status() {
    const error = await audioProblem()
    return { ready: !error, ...(error && { error }), engines: MUSIC_ENGINES.map((e) => ({ ...e, ready: !error })) }
  }
  async create({ name, caption = '', lyrics = '', instrumental = false, seconds = MUSIC_DEFAULTS.seconds, seed = null } = {}) {
    const style = String(caption || '').trim()
    if (!style) throw new Error('先描述想要的音乐：类型、情绪、乐器、人声、快慢。')
    const secs = Math.round(Number(seconds) || 60)
    if (secs < 5 || secs > MUSIC_ENGINES[0].maxSeconds) throw new Error(`长度是 5 到 ${MUSIC_ENGINES[0].maxSeconds} 秒。`)
    const words = instrumental ? '' : String(lyrics || '').trim()
    const requests = await begin(words ? `一首约 ${secs} 秒的歌，由人声演唱。风格：${style}。歌词：\n${words}` : `一段约 ${secs} 秒的纯音乐，没有人声。风格：${style}。`, secs, 1)
    return this.add({ name: String(name || '').trim() || style.split(/[.,，。、\n]/)[0].slice(0, 48), caption: style, lyrics: words, instrumental: !words, seconds: secs, seed: seedOf(seed), requests })
  }
  add(song) {
    const s = { id: randomUUID().slice(0, 8), engine: 'seed', ...song, status: 'running', file: null, createdAt: now() }
    this.saveAll([s, ...this.all()])
    return s
  }

  // A song to remix: a sound file on this PC, or a finished song from the list (songId).
  sourceOf({ source, songId } = {}) {
    if (songId) {
      const s = this.all().find((x) => x.id === songId)
      if (!s) throw new Error(`No song ${songId}.`)
      if (!s.file || !fs.existsSync(s.file)) throw new Error(`"${s.name}" has no finished file to remix.`)
      return { file: s.file, name: s.name }
    }
    const file = String(source || '').trim()
    if (!file) throw new Error('Pick a song to remix.')
    if (!fs.existsSync(file)) throw new Error(`File not found: ${file}`)
    if (!AUDIO.test(file)) throw new Error('Remix takes a sound file: mp3, wav, flac, m4a, aac, ogg or opus.')
    const mine = this.all().find((x) => x.file && path.resolve(x.file) === path.resolve(file))
    return { file, name: mine?.name || path.basename(file).replace(/\.[^.]+$/, '') }
  }

  // A song's length, tempo and key, read on this machine. The tempo is Reel's beat finder; the key a guess.
  async analyse(opts) {
    const { file, name } = this.sourceOf(typeof opts === 'string' ? { source: opts } : opts)
    const duration = (await this.probe(file).catch(() => null))?.duration
    if (!duration) throw new Error("Couldn't read that file's length. Is it a song?")
    const out = { file, name, duration: +duration.toFixed(2) }
    if (this.decode) {
      const samples = await this.decode(file, RATE)
      const beat = findBeats(samples, RATE)
      const k = estimateKey(samples, RATE)
      Object.assign(out, { bpm: beat.bpm ? Math.round(beat.bpm) : null, beatStrength: beat.strength, key: k.key, keyScore: k.score })
    }
    return out
  }

  // The song as reference sound: MP3 pieces of at most 30 s, all of them sent up.
  async pieces(file, seconds) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yy-remix-'))
    try {
      const n = Math.max(1, Math.ceil(seconds / REF_SECONDS))
      const each = seconds / n
      const urls = []
      for (let i = 0; i < n; i++) {
        const out = path.join(dir, `${i + 1}.mp3`)
        await new Promise((resolve, reject) => {
          const p = spawn(this.ffmpeg, ['-v', 'error', '-y', '-ss', String(i * each), '-t', String(each), '-i', file, '-vn', '-ac', '2', '-ar', '44100', '-b:a', '192k', out])
          p.on('error', reject)
          p.on('close', (c) => (c === 0 ? resolve() : reject(new Error('这首歌读不出来。'))))
        })
        urls.push(await upload(out))
      }
      return urls
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }

  // A song in a new style. strength 0.4..0.9 (REMIX.presets); the tempo and key are read from the song unless given.
  async remix({ source, songId, name, caption = '', strength = REMIX.default, seed = null, bpm = null, key = null } = {}) {
    const style = String(caption || '').trim()
    if (!style) throw new Error('先描述新的风格：类型、情绪、乐器、快慢。')
    const amount = Number(strength)
    if (!(amount >= REMIX.min && amount <= REMIX.max)) throw new Error(`Strength is ${REMIX.min} to ${REMIX.max}.`)
    if (key && !MUSIC_KEYS.includes(key)) throw new Error(`Key must be one of: ${MUSIC_KEYS.join(', ')}.`)
    if (bpm != null && bpm !== '' && !(Number(bpm) >= 30 && Number(bpm) <= 300)) throw new Error('Tempo is 30 to 300 BPM.')
    const from = this.sourceOf({ source, songId })
    const read = await this.analyse({ source: from.file })
    if (read.duration < 5 || read.duration > REMIX.maxSeconds + 0.5) throw new Error(`改编的歌要在 5 秒到 ${REMIX.maxSeconds / 60} 分钟之间，这首有 ${Math.round(read.duration)} 秒，请先剪短。`)
    const secs = Math.min(REMIX.maxSeconds, read.duration)
    const tempo = Math.round(Number(bpm || read.bpm || 0)) || null
    const tone = key || read.key || null
    const refs = await this.pieces(from.file, secs)
    const names = refs.map((_, i) => `@audio_file_${i + 1}`).join('、')
    const prompt = `把参考音频里的这首曲子改编成新的风格。参考音频：${names}${refs.length > 1 ? '，按顺序接起来是一整首' : ''}。${keepWords(amount)}。新风格：${style}。${tempo ? `速度约 ${tempo} BPM。` : ''}${tone ? `调性 ${tone}。` : ''}成品约 ${Math.round(secs)} 秒，是完整的一段音乐，不要说话。`
    const requests = await begin(prompt, secs, 1, refs)
    return this.add({ name: String(name || '').trim() || `${from.name} (remix)`.slice(0, 60), caption: style, lyrics: '', instrumental: true, seconds: Math.round(secs), seed: seedOf(seed), bpm: tempo, key: tone, remix: { source: from.file, sourceName: from.name, strength: amount }, requests })
  }

  refresh = async (song) => refreshed(this, song)
  async list() {
    return Promise.all(this.all().map((s) => this.refresh(s)))
  }

  async get(id) {
    const s = this.all().find((x) => x.id === id)
    if (!s) throw new Error(`No song ${id}.`)
    return this.refresh(s)
  }

  rename(id, name) {
    if (!String(name || '').trim()) throw new Error('Give the song a name.')
    const list = this.all()
    const s = list.find((x) => x.id === id)
    if (!s) throw new Error(`No song ${id}.`)
    s.name = String(name).trim()
    this.saveAll(list)
    return s
  }

  cancel = async (id) => cancelled(this, id)

  // Removes the song and its file (a song still being made is only forgotten).
  // files: false leaves the file to the caller (Select, then Delete, sends it to the Recycle Bin first: bulkdelete.js).
  async delete(id, { files = true } = {}) {
    const s = this.all().find((x) => x.id === id)
    if (!s) throw new Error(`No song ${id}.`)
    if (files && s.file) fs.rmSync(s.file, { force: true })
    this.saveAll(this.all().filter((x) => x.id !== id))
    return { deleted: id }
  }
}
