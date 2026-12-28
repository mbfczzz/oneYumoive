// Voices, lines, music and sounds on the relay's Seed Audio. The server (server/src/bridge.rs) answers
// in fal's format on this machine, so IV Studio's own fal client is used.
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { inDoubt, needsYes, STILL } from './failures.js'
import { Fal, falDownload, orderNo } from './fal.js'
import { inTurn } from './inturn.js'
import { alive, ME } from './owner.js'

const fal = new Fal(() => process.env.YY_ENGINE_TOKEN)
const ENDPOINT = 'yy/audio'
export const AUDIO_MODEL = 'Seed Audio 1.5'
const DAY = 24 * 3600 * 1000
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
const inputOf = (prompt, seconds, refs = []) => ({ prompt, max_duration_seconds: Math.min(360, Math.max(1, Math.ceil(seconds))), ...(refs.length ? { audio_urls: refs } : {}) })
const failed = (s) => new Error(s.error || '模型服务没有做成，也没有说明原因。')
export const upload = (file) => fal.upload(file)
const extOf = (url) => (/\.(mp3|wav|m4a|ogg|flac|aac)(?:$|\?)/i.exec(url)?.[1] || 'mp3').toLowerCase()

// ---------- voices and lines ----------
const wav = (ffmpeg, from, to) =>
  new Promise((resolve, reject) => {
    const p = spawn(ffmpeg, ['-y', '-v', 'error', '-i', from, '-vn', '-ac', '1', '-ar', '24000', '-c:a', 'pcm_s16le', to])
    p.on('error', reject)
    p.on('close', (c) => (c === 0 ? resolve(to) : reject(new Error('模型服务给的声音文件读不出来，这次的积分已经花了。再做一次会另外扣。'))))
  })
const CLEAN = '只要这一个人的干净人声，不要音乐、音效和旁白，不要增减字词。'
const secondsFor = (text) => Math.min(360, 6 + Math.ceil(String(text).length / 2))
// marks a failure that ends the order: asking once more is a new one
const over = (err) => Object.assign(err, { over: true })
// waits for a request to finish; its file's address
async function settled(t, minutes = 25) {
  for (const end = Date.now() + minutes * 60000; ; await sleep(2000)) {
    const s = await fal.status(t).catch((e) => (e.code === 'offline' ? { status: 'in_progress' } : Promise.reject(e)))
    if (s.status === 'failed') throw over(failed(s))
    if (s.status === 'completed') return s.result.audio[0].url
    if (Date.now() > end) throw new Error(`模型服务超过 ${minutes} 分钟还没做完，请先到模型服务后台查看这一单。`)
  }
}
// an answer, made and charged for by now, as a WAV at out
async function fetchWav(ffmpeg, url, out) {
  const raw = `${out}.${randomUUID().slice(0, 6)}.${extOf(url)}`
  try {
    await falDownload(url, raw).catch((err) => Promise.reject(err.status >= 400 && err.status < 500 ? over(new Error(`已经做好了，但成品取不回来（${err.message.replace(/。$/, '')}）。积分已经花了，请先到模型服务后台查看这一单，成品可能还在那里。`)) : err))
    await wav(ffmpeg, raw, `${raw}.wav`).catch((err) => Promise.reject(over(err)))
    fs.renameSync(`${raw}.wav`, out)
  } finally {
    for (const f of [raw, `${raw}.wav`]) fs.rmSync(f, { force: true })
  }
  return out
}
/** a line in the voice of ref, or (no ref) in a voice as described, made at out as a WAV. What is there is neither asked for
 *  nor paid for again. Asked for meanwhile, it is the same one; and its order number is written down beside it before the order
 *  goes out, so that asking again after a restart, or after its file wouldn't come down, brings the one that was paid for. One
 *  the relay may have charged for although it failed says so each time, and costs nothing more until it is asked for anew
 *  (again) */
export const sayLine = ({ ffmpeg, text, ref = null, description = '', control = '', out, spend, again = false }) =>
  inTurn(`file:${out}`, async () => {
    if (fs.existsSync(out)) return out
    needsYes(spend)
    const slip = `${out}.order`
    fs.mkdirSync(path.dirname(out), { recursive: true })
    let had = null
    try {
      had = again ? null : JSON.parse(fs.readFileSync(slip, 'utf8'))
    } catch {}
    if (had?.doubt) throw new Error(had.doubt)
    const note = had && Date.now() - had.at < DAY ? had : { order: orderNo(), at: Date.now() }
    fs.writeFileSync(slip, JSON.stringify(note))
    try {
      const prompt = ref ? `用 @audio_file_1 的音色说出下面这句台词。${control ? `说话方式：${control}。` : ''}${CLEAN}台词：“${text}”` : `一个人的说话声。声音特点：${description}。${CLEAN}台词：“${text}”`
      const input = inputOf(prompt, secondsFor(text), ref ? [await fal.upload(ref)] : [])
      const sent = await fal.submit(ENDPOINT, input, { order: note.order }).catch((err) => Promise.reject(err.code === 'offline' ? err : over(err)))
      await fetchWav(ffmpeg, await settled(sent), out)
      fs.rmSync(slip, { force: true })
      return out
    } catch (err) {
      if (err.over && inDoubt(err.message)) fs.writeFileSync(slip, JSON.stringify({ ...note, doubt: err.message }))
      else if (err.over) fs.rmSync(slip, { force: true })
      throw err
    }
  })

// ---------- music and sounds: a record with its requests, brought up to date when the page asks ----------
export const now = () => new Date().toISOString()
const DONE = ['success', 'error', 'cancelled']
export const slug = (s) => String(s || '').replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_|_$/g, '').slice(0, 40) || 'audio'
const busy = new Map()
// one refresh of a record at a time, so a finished file isn't fetched twice
const once = (id, f) => {
  if (!busy.has(id)) busy.set(id, f().finally(() => busy.delete(id)))
  return busy.get(id)
}
const worst = (errors) => errors.find(inDoubt) || errors[0]
const find = (self, id) => self.all().find((x) => x.id === id) || null
const patch = (self, id, f) => void self.change((list) => list.map((x) => (x.id === id ? { ...x, ...f(x) } : x)))
const handing = new Set() // the records whose requests are going out from here now

/** a record with n requests for the same sound. It is written down first, each request under an order number of its own, and
 *  then handed over: a restart in between neither loses nor repeats one. When none was taken the reason is thrown, and the
 *  record goes again unless the relay may have charged for it. When some were refused the rest still count */
export async function begin(self, rec, { prompt, seconds, n = 1, refs = [], spend }) {
  needsYes(spend)
  const input = inputOf(prompt, seconds, refs)
  const made = { id: randomUUID().slice(0, 8), ...rec, status: 'running', createdAt: now(), owner: ME, requests: Array.from({ length: n }, () => ({ order: orderNo(), input })) }
  self.change((list) => [made, ...list])
  await hand(self, made.id)
  const cur = find(self, made.id)
  if (!cur?.requests.every((r) => r.error)) return cur || made
  const why = worst(cur.requests.map((r) => r.error))
  if (inDoubt(why)) patch(self, made.id, () => ({ status: 'error', error: why, finishedAt: now() }))
  else self.change((list) => list.filter((x) => x.id !== made.id))
  throw new Error(why)
}
// The requests that haven't gone yet, together; what comes back is written down at once. While the site can't be reached
// they stay as they are, and the next look hands them over under the same numbers.
async function hand(self, id) {
  handing.add(id)
  try {
    await Promise.all(
      (find(self, id)?.requests || []).map(async (r) => {
        if (r.requestId || r.error) return
        const got = await fal.submit(ENDPOINT, r.input, { order: r.order }).catch((err) => (err.code === 'offline' ? null : { error: failed({ error: err.message }).message }))
        if (got) patch(self, id, (x) => ({ requests: x.requests.map((q) => (q.order === r.order ? { ...q, ...got, input: undefined } : q)) }))
      })
    )
  } finally {
    handing.delete(id)
  }
}
/** what there is to say about each of a record's requests now: a finished file, why there will be none, or nothing yet */
const look = (rec, dir, probe) =>
  Promise.all(
    rec.requests.map(async (r, i) => {
      if (r.file || r.error || !r.requestId || r.again > Date.now()) return {}
      try {
        const s = await fal.status(r)
        if (s.status === 'failed') return { error: failed(s).message }
        if (s.status !== 'completed') return Date.now() - Date.parse(rec.createdAt) > DAY ? { error: '过了一天模型服务还没有做完，不再等了。积分可能已经扣了，请先到模型服务后台查看这一单，再决定要不要重做。' } : {}
        const url = s.result.audio[0].url
        const file = path.join(dir, `${slug(rec.name)}_${rec.id}${rec.requests.length > 1 ? `_${i + 1}` : ''}.${extOf(url)}`)
        try {
          if (!fs.existsSync(file)) await falDownload(url, file, r.again ? { waits: [] } : {})
        } catch (err) {
          // paid for and made: its file is fetched again for a day, then it is said where to look for it
          const [since, why] = [r.since || Date.now(), err.message.replace(/。$/, '')]
          return Date.now() - since > DAY ? { error: `已经做好了，但成品一直取不回来（${why}）。积分已经花了，请先到模型服务后台查看这一单，成品可能还在那里。` } : { since, again: Date.now() + 60000, why: `已经做好了，成品暂时取不回来，过一会儿会自动再取（${why}）。` }
        }
        return { file, duration: (await probe(file).catch(() => null))?.duration ?? null, again: undefined, since: undefined, why: undefined }
      } catch {
        return {} // the site couldn't be asked: at the next look
      }
    })
  )
export const refreshed = (self, rec) => {
  if (DONE.includes(rec.status)) return rec
  if (!rec.requests) return { ...rec, status: 'error', error: '这一条是旧版本留下的，没有做完，请重新生成。' }
  return once(rec.id, async () => {
    // left on its way out by a program that was stopped, or while the site was down: unless that's long ago, it goes again
    if (rec.requests.some((r) => !r.requestId && !r.error) && !handing.has(rec.id) && (rec.owner === ME || !alive(rec.owner))) {
      if (Date.now() - Date.parse(rec.createdAt) < DAY) await hand(self, rec.id)
      else patch(self, rec.id, (x) => ({ requests: x.requests.map((r) => (r.requestId || r.error ? r : { ...r, input: undefined, error: '提交的时候服务停了，隔了一天多才恢复，说不准模型服务有没有收单。请先到模型服务后台查看，再决定要不要重做。' })) }))
    }
    const was = find(self, rec.id)
    if (!was || DONE.includes(was.status)) return was || rec
    const found = await look(was, self.dir, self.probe)
    // renamed, placed, cancelled or deleted meanwhile: only what this look found is written
    patch(self, rec.id, (x) => {
      const requests = x.requests.map((r, i) => ({ ...r, ...found[i] }))
      if (DONE.includes(x.status)) return { requests }
      const made = requests.filter((r) => r.file).map(({ file, duration }) => ({ file, duration }))
      const errors = requests.map((r) => r.error).filter(Boolean)
      const note = requests.find((r) => r.why)?.why || (made.length && errors.length ? `有 ${errors.length} 条没有做成：${worst(errors)}` : undefined)
      if (requests.some((r) => !r.file && !r.error)) return { requests, note }
      return made.length ? { requests, note, status: 'success', finishedAt: now(), files: made, file: made[0].file, duration: made[0].duration } : { requests, note, status: 'error', finishedAt: now(), error: worst(errors) }
    })
    return find(self, rec.id) || was
  })
}
/** Every take goes to the relay at once, which makes and charges for it whatever is pressed here: one still being made can't
 *  be deleted, so what was paid for isn't thrown away */
export const deletable = (self, id) => {
  const rec = find(self, id)
  if (!rec) throw new Error('找不到这一条。')
  if (rec.requests && !DONE.includes(rec.status)) throw new Error(STILL)
  return rec
}
