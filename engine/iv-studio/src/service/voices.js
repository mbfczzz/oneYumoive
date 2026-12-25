// Voices: a voice for each character, and lines spoken in it. Every voice is kept here as a short reference recording
// plus the words in it (the data folder's voices/<id>/), so a voice belongs to the person, not to a model. The relay's
// Seed Audio 1.5 (relayaudio.js) designs voices, speaks lines in them, and takes a recording's voice and background apart.
import { spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { AUDIO_MODEL, audioProblem, sayLine, splitVoice } from './relayaudio.js'

export const VOICE_ENGINES = [{ id: 'seed', label: AUDIO_MODEL, design: true, maxRef: 30, note: '按描述设计音色，也能照录音的音色说话。' }]
// A reference longer than this only slows every line down.
const REF_SECONDS = 20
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
const now = () => new Date().toISOString()

// How a line is said, in words ("whispering, out of breath"). Kept only when given, so a line said without it keeps its file.
export const LINE_TUNING = { controlMax: 200 }
export function lineTuning({ control } = {}) {
  const c = String(control || '').replace(/[()\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, LINE_TUNING.controlMax)
  return c ? { control: c } : {}
}
const hash = (...parts) => createHash('sha1').update(parts.join('\u0000')).digest('hex').slice(0, 12)
const WAV_SECONDS = (buf) => {
  // RIFF header: byte rate at 28, the data chunk's size follows the "data" tag
  const rate = buf.readUInt32LE(28)
  const at = buf.indexOf('data', 12)
  return rate && at > 0 ? +(buf.readUInt32LE(at + 4) / rate).toFixed(2) : null
}

export class Voices {
  constructor({ dataDir, ffmpeg }) {
    this.dir = path.join(dataDir, 'voices')
    this.ffmpeg = ffmpeg
  }

  async status() {
    const problem = await audioProblem()
    return { ready: !problem, installed: !problem, problem, engines: VOICE_ENGINES.map((x) => ({ ...x, available: !problem })) }
  }

  // Voice and background of a recording apart: { vocals, background }, 44.1 kHz stereo WAVs. The relay takes MP3 or WAV of
  // 2 to 360 s.
  async separate(file, { vocals, background }) {
    const mp3 = path.join(os.tmpdir(), `yy-split-${randomUUID().slice(0, 8)}.mp3`)
    try {
      await this.ffmpegTo(file, mp3, ['-t', '360', '-ac', '2', '-ar', '44100'], ['-b:a', '192k'])
      return await splitVoice({ ffmpeg: this.ffmpeg, file: mp3, vocals, background })
    } finally {
      fs.rmSync(mp3, { force: true })
    }
  }

  // A line said in a voice, written to out (once: an existing file is used as it is). For a rebuild's voice swap.
  async sayTo({ voiceId, text, out, control }) {
    const say = String(text || '').trim()
    if (!say) throw new Error('No words to say.')
    const v = this.get(voiceId)
    if (!fs.existsSync(out)) await sayLine({ ffmpeg: this.ffmpeg, text: say, ref: v.reference, out, ...lineTuning({ control }) })
    return { file: out, duration: WAV_SECONDS(fs.readFileSync(out)) }
  }

  // ---------- the library ----------
  folder = (id) => path.join(this.dir, id)
  list() {
    if (!fs.existsSync(this.dir)) return []
    return fs
      .readdirSync(this.dir)
      .map((id) => readJson(path.join(this.dir, id, 'voice.json'), null))
      .filter(Boolean)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }
  get(id) {
    const v = readJson(path.join(this.folder(id), 'voice.json'), null)
    if (!v) throw new Error(`No voice ${id}.`)
    return v
  }
  write(v) {
    writeJson(path.join(this.folder(v.id), 'voice.json'), v)
    return v
  }
  update(id, patch) {
    const v = this.get(id)
    for (const k of ['name', 'text', 'description', 'engine', 'seed']) if (patch[k] !== undefined) v[k] = patch[k]
    return this.write(v)
  }
  delete(id) {
    this.get(id)
    fs.rmSync(this.folder(id), { recursive: true, force: true })
    writeJson(this.linesFile(), this.allLines().filter((l) => l.voiceId !== id))
    return { deleted: id }
  }

  // Up to `count` candidate voices from a written description each saying `text`.
  // They wait in voices/_drafts until one is kept with create().
  async design({ description, text, seed = 1, count = 3 }) {
    if (!String(description || '').trim()) throw new Error('Describe the voice first: age, accent, pitch, manner.')
    // the site is Chinese, and its field shows this line as the example of what they will say
    const say = String(text || '').trim() || '嗨。我平时说话就是这个声音，没有特意准备。你听听看，觉得怎么样？'
    const dir = path.join(this.dir, '_drafts')
    fs.mkdirSync(dir, { recursive: true })
    const out = []
    for (let i = 0; i < Math.min(Math.max(1, count), 4); i++) {
      const s = Number(seed) + i * 7
      const file = path.join(dir, `${hash(description, say, s)}.wav`)
      if (!fs.existsSync(file)) {
        await sayLine({ ffmpeg: this.ffmpeg, text: say, description, out: file })
      }
      out.push({ file, seed: s, text: say, description, duration: WAV_SECONDS(fs.readFileSync(file)) })
    }
    return out
  }

  // A voice from a recording: a design candidate, or someone's own recording (clone). The recording is cut
  // to its first 20 seconds, mono, as the voice's reference. text: the words in it.
  async create({ name, file, text = '', description = '', seed = null, kind = 'clone', consent = false }) {
    if (!name?.trim()) throw new Error('Give the voice a name.')
    if (!file || !fs.existsSync(file)) throw new Error('Pick the recording first.')
    if (kind === 'clone' && !consent) throw new Error("Only clone your own voice, an invented one, or someone who agreed to it: tick the box to confirm.")
    const id = randomUUID().slice(0, 8)
    const ref = path.join(this.folder(id), 'reference.wav')
    fs.mkdirSync(path.dirname(ref), { recursive: true })
    await this.convert(file, ref)
    return this.write({ id, name: name.trim(), kind, engine: 'seed', seed, description, text: String(text || '').trim(), reference: ref, source: file, duration: WAV_SECONDS(fs.readFileSync(ref)), createdAt: now() })
  }

  convert(from, to) {
    return this.ffmpegTo(from, to, ['-t', String(REF_SECONDS), '-ac', '1', '-ar', '24000'])
  }
  ffmpegTo(from, to, opts, codec = ['-c:a', 'pcm_s16le']) {
    return new Promise((resolve, reject) => {
      const p = spawn(this.ffmpeg, ['-y', '-v', 'error', '-i', from, ...opts, '-vn', ...codec, to], { windowsHide: true })
      let err = ''
      p.stderr.on('data', (d) => (err += d))
      p.on('error', reject)
      p.on('close', (code) => (code === 0 ? resolve(to) : reject(new Error(`Couldn't read that recording. ${err.trim().split('\n').pop() || ''}`))))
    })
  }

  // ---------- lines ----------
  linesFile = () => path.join(this.dir, 'lines.json')
  allLines() {
    return readJson(this.linesFile(), [])
  }
  lines(voiceId = null) {
    return this.allLines().filter((l) => !voiceId || l.voiceId === voiceId)
  }
  // files: false leaves the file to the caller (Select, then Delete, sends it to the Recycle Bin first: bulkdelete.js).
  deleteLine(id, { files = true } = {}) {
    const all = this.allLines()
    const line = all.find((l) => l.id === id)
    if (!line) throw new Error(`No line ${id}.`)
    writeJson(this.linesFile(), all.filter((l) => l.id !== id))
    if (files && !all.some((l) => l.id !== id && l.file === line.file)) fs.rmSync(line.file, { force: true })
    return { deleted: id }
  }

  // `text` said in a voice: a WAV in voices/lines, kept in the history. The same words, voice and
  // seed give back the same file without asking (or paying) again.
  // keep: false says it without adding it to Lines (the chat reading its replies aloud); those files sit in
  // lines/_said and are replaced as new ones come.
  // control: how it's said (lineTuning above).
  async speak({ voiceId, text, seed = null, keep = true, control }) {
    const say = String(text || '').trim()
    if (!say) throw new Error('Type the line first.')
    const v = this.get(voiceId)
    const eng = 'seed'
    const s = seed ?? v.seed ?? 41
    const tune = lineTuning({ control })
    const file = path.join(this.dir, 'lines', keep ? '' : '_said', `${v.id}_${hash(say, eng, s, tune.control || '')}.wav`)
    if (!keep) {
      fs.mkdirSync(path.dirname(file), { recursive: true })
      // only the last few read-alouds are kept
      const old = fs.readdirSync(path.dirname(file)).map((f) => path.join(path.dirname(file), f)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)
      for (const f of old.slice(20)) fs.rmSync(f, { force: true })
    }
    if (!fs.existsSync(file)) await sayLine({ ffmpeg: this.ffmpeg, text: say, ref: v.reference, out: file, ...tune })
    if (!keep) return { voiceId: v.id, voice: v.name, text: say, file, duration: WAV_SECONDS(fs.readFileSync(file)) }
    const line = { id: randomUUID().slice(0, 8), voiceId: v.id, voice: v.name, text: say, engine: eng, seed: s, ...tune, file, duration: WAV_SECONDS(fs.readFileSync(file)), createdAt: now() }
    writeJson(this.linesFile(), [line, ...this.allLines()].slice(0, 500))
    return line
  }
}
