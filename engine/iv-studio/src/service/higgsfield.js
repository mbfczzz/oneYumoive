// The Higgsfield API (open.higgsfield.ai), on the person's own API key: pay as you go, billed by Higgsfield. IV Studio
// uses it for MAGI-2 (magi.js). The key is "KEY_ID:KEY_SECRET", sealed in the app's settings and read only in the
// main process; it goes to api.higgsfield.ai and nowhere else, and never to the window or a log.
//
//   POST /<model endpoint>          the request's input as JSON -> { request_id, status }
//   GET  /requests/<id>/status      queued | in_progress | completed | failed | nsfw (+ video.url when completed)
//   POST /requests/<id>/cancel      only while it is still queued
//   POST /files/generate-upload-url { content_type } -> { upload_url, public_url }: a picture, clip or sound goes up
//                                   with a PUT to upload_url (no key), and the request names it by public_url
//
// Higgsfield refunds a failed or moderated (nsfw) request. IV_STUDIO_HIGGSFIELD_API points a test copy at a stand-in.
import fs from 'node:fs'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { Readable } from 'node:stream'

export const HIGGSFIELD_API = 'https://api.higgsfield.ai'
export const KEYS_PAGE = 'https://open.higgsfield.ai/api-keys'
const base = () => (process.env.IV_STUDIO_HIGGSFIELD_API || HIGGSFIELD_API).replace(/\/+$/, '')

// "KEY_ID:KEY_SECRET", trimmed; anything else is refused before it's kept.
export function normalizeKey(key) {
  const k = String(key || '').trim()
  if (!k) throw new Error('Paste your Higgsfield API key first.')
  const parts = k.split(':')
  if (parts.length !== 2 || !parts[0].trim() || !parts[1].trim()) throw new Error('A Higgsfield API key looks like KEY_ID:KEY_SECRET (both parts, with the colon between them). Copy it again from open.higgsfield.ai → API keys.')
  return `${parts[0].trim()}:${parts[1].trim()}`
}

const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.wav': 'audio/wav', '.mp3': 'audio/mpeg' }
export const mimeOf = (file) => MIME[path.extname(String(file || '')).toLowerCase()] || null

// An answer in words: what Higgsfield said, without the key.
function problem(status, body) {
  const detail = typeof body?.detail === 'string' ? body.detail : Array.isArray(body?.detail) ? body.detail.map((d) => d?.msg).filter(Boolean).join('; ') : typeof body?.message === 'string' ? body.message : ''
  if (status === 401) return Object.assign(new Error('Higgsfield refused the API key. Check it at open.higgsfield.ai → API keys, then paste it again in Settings → Providers.'), { code: 'bad_key' })
  // A model the account can't use: Higgsfield sends model_unavailable (seen with 4xx on MAGI-2, 2026-11-27) or
  // 404 / 423 / 503 depending on the model's state. Say so plainly, not "add credit".
  if (/model[_ ]unavailable|not available|disabled|not ready/i.test(detail) || status === 404 || status === 423 || status === 503) return Object.assign(new Error(`Higgsfield says this model isn't available on your API account right now${detail ? ` (${detail}, ${status})` : ` (${status})`}. No take was started. Check which models your key can use at open.higgsfield.ai.`), { code: 'model_unavailable' })
  if (status === 402 || status === 403) return Object.assign(new Error(`Higgsfield says there isn't enough on the account for this${detail ? ` (${detail})` : ''}. Add credit at open.higgsfield.ai, then try again.`), { code: 'no_credit' })
  if (status === 422 || status === 400) return Object.assign(new Error(`Higgsfield didn't accept the request${detail ? `: ${detail}` : '.'}`), { code: 'bad_input' })
  if (status === 429) return Object.assign(new Error('Higgsfield is busy for this account (too many requests). Try again in a minute.'), { code: 'busy' })
  return Object.assign(new Error(`Higgsfield answered ${status}${detail ? `: ${detail}` : '.'}`), { code: 'http' })
}

export class Higgsfield {
  // key: () => "KEY_ID:KEY_SECRET" (read when needed, so a key changed in Settings is used at once)
  constructor(key, { fetchImpl = fetch, timeout = 60000 } = {}) {
    this.key = typeof key === 'function' ? key : () => key
    this.fetch = fetchImpl
    this.timeout = timeout
  }

  async req(route, { method = 'GET', body } = {}) {
    const key = this.key()
    if (!key) throw Object.assign(new Error('MAGI-2 runs on your Higgsfield API key: add it in Settings → Providers.'), { code: 'no_key' })
    let res
    try {
      res = await this.fetch(`${base()}${route}`, {
        method,
        headers: { Authorization: `Key ${key}`, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeout)
      })
    } catch (err) {
      throw Object.assign(new Error(`Couldn't reach Higgsfield (${err.name === 'TimeoutError' ? 'no answer' : err.message}).`), { code: 'offline' })
    }
    const text = await res.text()
    let json = null
    try {
      json = text ? JSON.parse(text) : null
    } catch {}
    if (!res.ok) throw Object.assign(problem(res.status, json), { status: res.status })
    return json
  }

  // A key is checked without spending: the status of a request that can't exist. A good key gets "not found" (404
  // or 422); a bad one 401. Returns true, or throws with code 'bad_key' / 'offline'.
  async check() {
    try {
      await this.req('/requests/00000000-0000-4000-8000-000000000000/status')
      return true
    } catch (err) {
      if (err.code === 'bad_key' || err.code === 'offline' || err.code === 'no_key') throw err
      if ([404, 400, 422].includes(err.status)) return true
      throw err
    }
  }

  // A local file up to Higgsfield's storage; returns the public HTTPS address a request names it by.
  async upload(file) {
    const type = mimeOf(file)
    if (!type) throw new Error(`Higgsfield takes PNG, JPEG or WebP pictures, MP4 or MOV clips and WAV or MP3 sounds, not ${path.basename(file)}.`)
    if (!fs.existsSync(file)) throw new Error(`File not found: ${file}`)
    const link = await this.req('/files/generate-upload-url', { method: 'POST', body: { content_type: type } })
    if (!link?.upload_url || !link?.public_url) throw new Error("Higgsfield didn't give an upload address.")
    const data = fs.readFileSync(file)
    let res
    try {
      res = await this.fetch(link.upload_url, { method: 'PUT', headers: { 'Content-Type': type }, body: data, signal: AbortSignal.timeout(Math.max(this.timeout, 300000)) })
    } catch (err) {
      throw new Error(`Couldn't upload ${path.basename(file)} to Higgsfield (${err.message}).`)
    }
    if (!res.ok) throw new Error(`Higgsfield's storage refused ${path.basename(file)} (${res.status}).`)
    return link.public_url
  }

  // Starts a request; returns its id. Nothing is retried here: a second try could be a second charge. A failure that
  // isn't Higgsfield refusing the request (no answer, a server error, no id back) may still have started it:
  // err.sendState = 'maybe', so nobody sends it again (queue.js).
  async submit(endpoint, input) {
    const r = await this.req(`/${String(endpoint).replace(/^\/+/, '')}`, { method: 'POST', body: input }).catch((err) => {
      if (!(err.status >= 400 && err.status < 500) && err.code !== 'no_key') err.sendState = 'maybe'
      throw err
    })
    if (!r?.request_id) throw Object.assign(new Error("Higgsfield didn't say which request it started."), { sendState: 'maybe' })
    return r.request_id
  }

  // { status, videoUrl, error }
  async status(id) {
    const r = await this.req(`/requests/${encodeURIComponent(id)}/status`)
    return { status: r?.status || 'queued', videoUrl: r?.video?.url || null, error: r?.error || r?.detail || null }
  }

  async cancel(id) {
    try {
      await this.req(`/requests/${encodeURIComponent(id)}/cancel`, { method: 'POST' })
      return true
    } catch {
      return false
    }
  }
}

// A finished video into IV Studio's data folder (its .part renamed into place once whole).
export async function download(url, file, { fetchImpl = fetch } = {}) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(600000) })
  if (!res.ok || !res.body) throw new Error(`Couldn't download the video from Higgsfield (${res.status}).`)
  const part = `${file}.part`
  await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(part))
  fs.renameSync(part, file)
  return file
}
