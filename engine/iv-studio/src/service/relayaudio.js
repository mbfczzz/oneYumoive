// Voices, lines, music, sounds and voice splitting on the relay's Seed Audio. The server (server/src/bridge.rs) answers
// in fal's format on this machine, so IV Studio's own fal client is used.
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { Fal, falDownload } from './fal.js'

const fal = new Fal(() => process.env.YY_ENGINE_TOKEN)
const ENDPOINT = 'yy/audio'
export const AUDIO_MODEL = 'Seed Audio 1.5'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
/** null when the relay can make sound, else why not */
export async function audioProblem() {
  try {
    const r = await fetch(`${process.env.IV_STUDIO_FAL_QUEUE}/${ENDPOINT}`, { headers: { Authorization: `Key ${process.env.YY_ENGINE_TOKEN}` }, signal: AbortSignal.timeout(30000) })
    const v = await r.json()
    return v.ready ? null : v.detail || '声音服务还没有准备好。'
  } catch {
    return '连不上主站，请稍后再试。'
  }
}
const start = (prompt, seconds, refs = []) => fal.submit(ENDPOINT, { prompt, max_duration_seconds: Math.min(360, Math.max(1, Math.ceil(seconds))), ...(refs.length ? { audio_urls: refs } : {}) })
const failed = (s) => new Error(String(s.error || '').replace(/^fal\.ai didn’t accept the request:?\s*/, '') || '中转站没有做成，也没有说明原因。')
export const upload = (file) => fal.upload(file)
const extOf = (url) => (/\.(mp3|wav|m4a|ogg|flac|aac)(?:$|\?)/i.exec(url)?.[1] || 'mp3').toLowerCase()

// ---------- voices and lines ----------
const FULL = ['-ac', '2', '-ar', '44100']
const wav = (ffmpeg, from, to, opts = ['-ac', '1', '-ar', '24000']) =>
  new Promise((resolve, reject) => {
    const p = spawn(ffmpeg, ['-y', '-v', 'error', '-i', from, '-vn', ...opts, '-c:a', 'pcm_s16le', to])
    p.on('error', reject)
    p.on('close', (c) => (c === 0 ? resolve(to) : reject(new Error('中转站给的声音文件读不出来。'))))
  })
const CLEAN = '只要这一个人的干净人声，不要音乐、音效和旁白，不要增减字词。'
const secondsFor = (text) => Math.min(360, 6 + Math.ceil(String(text).length / 2))
// waits for a request to finish; its file addresses
async function settled(t, minutes = 10) {
  for (const end = Date.now() + minutes * 60000; ; await sleep(2000)) {
    const s = await fal.status(t).catch((e) => (e.code === 'offline' ? { status: 'in_progress' } : Promise.reject(e)))
    if (s.status === 'failed') throw failed(s)
    if (s.status === 'completed') return s.result.audio.map((x) => x.url)
    if (Date.now() > end) throw new Error(`中转站超过 ${minutes} 分钟还没做完，请到中转站后台查看这笔任务。`)
  }
}
// an answer as a WAV at out
async function fetchWav(ffmpeg, url, out, opts) {
  const raw = `${out}.${randomUUID().slice(0, 6)}.${extOf(url)}`
  fs.mkdirSync(path.dirname(out), { recursive: true })
  try {
    await falDownload(url, raw)
    await wav(ffmpeg, raw, `${raw}.wav`, opts)
    fs.renameSync(`${raw}.wav`, out)
  } finally {
    for (const f of [raw, `${raw}.wav`]) fs.rmSync(f, { force: true })
  }
  return out
}
/** a line in the voice of ref, or (no ref) in a voice as described, written to out as a WAV */
export async function sayLine({ ffmpeg, text, ref = null, description = '', control = '', out }) {
  const refs = ref ? [await fal.upload(ref)] : []
  const prompt = ref ? `用 @audio_file_1 的音色说出下面这句台词。${control ? `说话方式：${control}。` : ''}${CLEAN}台词：“${text}”` : `一个人的说话声。声音特点：${description}。${CLEAN}台词：“${text}”`
  const [url] = await settled(await start(prompt, secondsFor(text), refs))
  return fetchWav(ffmpeg, url, out)
}
/** voice and everything else of an MP3 or WAV apart: two answers, so neither has to be guessed from a list of tracks */
export async function splitVoice({ ffmpeg, file, vocals, background }) {
  const audio_urls = [await fal.upload(file)]
  const ask = (prompt) => fal.submit(ENDPOINT, { mode: 'audio_separation', prompt, audio_urls })
  const [a, b] = await Promise.all([ask('只提取人说话和唱歌的声音，去掉音乐、环境声和音效，输出一条音轨。'), ask('去掉所有人声，只保留音乐、环境声和音效，输出一条音轨。')])
  const [[v], [bg]] = await Promise.all([settled(a), settled(b)])
  await Promise.all([fetchWav(ffmpeg, v, vocals, FULL), fetchWav(ffmpeg, bg, background, FULL)])
  return { vocals, background }
}

// ---------- music and sounds: a record with its requests, brought up to date when the page asks ----------
export const now = () => new Date().toISOString()
const DONE = ['success', 'error', 'cancelled']
export const slug = (s) => String(s || '').replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_|_$/g, '').slice(0, 40) || 'audio'
export const seedOf = (seed) => (seed == null || seed === '' ? Math.floor(Math.random() * 2 ** 31) : Math.floor(Number(seed)))
const busy = new Map()
// one refresh of a record at a time, so a finished file isn't fetched twice
const once = (id, f) => {
  if (!busy.has(id)) busy.set(id, f().finally(() => busy.delete(id)))
  return busy.get(id)
}
/** starts n requests; when some are refused the rest still count */
export async function begin(prompt, seconds, n, refs = []) {
  const all = await Promise.allSettled(Array.from({ length: n }, () => start(prompt, seconds, refs)))
  const ok = all.filter((r) => r.status === 'fulfilled').map((r) => r.value)
  if (!ok.length) throw failed({ error: all[0].reason.message })
  return ok
}
/** the record with its finished files, or as it was */
async function advance(rec, dir, probe) {
  const next = { ...rec, requests: rec.requests.map((r) => ({ ...r })) }
  await Promise.all(
    next.requests.map(async (r, i) => {
      if (r.file || r.error) return
      try {
        const s = await fal.status(r)
        if (s.status === 'failed') return void (r.error = failed(s).message)
        if (s.status !== 'completed') return
        const url = s.result.audio[0].url
        const file = path.join(dir, `${slug(rec.name)}_${rec.id}${rec.requests.length > 1 ? `_${i + 1}` : ''}.${extOf(url)}`)
        if (!fs.existsSync(file)) await falDownload(url, file)
        r.file = file
        r.duration = (await probe(file).catch(() => null))?.duration ?? null
      } catch (e) {
        next.note = e.message // tried again on the next look
      }
    })
  )
  const waiting = next.requests.some((r) => !r.file && !r.error)
  const made = next.requests.filter((r) => r.file)
  if (waiting) next.status = 'running'
  else if (made.length) Object.assign(next, { status: 'success', finishedAt: now(), files: made.map(({ file, duration }) => ({ file, duration })) })
  else Object.assign(next, { status: 'error', error: next.requests[0]?.error })
  if (!waiting) delete next.note
  return next
}
export const refreshed = (self, rec) => {
  if (DONE.includes(rec.status)) return rec
  if (!rec.requests) return { ...rec, status: 'error', error: '这一条是旧版本留下的，没有做完，请重新生成。' }
  return once(rec.id, async () => {
    const next = await advance(rec, self.dir, self.probe)
    if (next.files?.length) Object.assign(next, { file: next.files[0].file, duration: next.files[0].duration })
    // renamed, placed, cancelled or deleted meanwhile: only what this look found is written
    const { status, requests, files, file, duration, finishedAt, error } = next
    self.saveAll(self.all().map((x) => (x.id === rec.id && !DONE.includes(x.status) ? { ...x, status, requests, files, file, duration, finishedAt, error } : x)))
    return self.all().find((x) => x.id === rec.id) || next
  })
}
export const cancelled = (self, id) => {
  const rec = self.all().find((x) => x.id === id)
  if (!rec) throw new Error('找不到这一条。')
  if (!DONE.includes(rec.status)) self.saveAll(self.all().map((x) => (x.id === id ? { ...x, status: 'cancelled' } : x)))
  return self.all().find((x) => x.id === id)
}
