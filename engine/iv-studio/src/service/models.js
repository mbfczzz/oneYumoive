// Guided model install: downloads a manifest model from its upstream host straight into the ComfyUI
// models folder, one at a time. A download writes to <file>.part, resumes from it with an HTTP Range
// request, and is only renamed into place once its SHA-256 matches the one Hugging Face publishes
// (the X-Linked-ETag of an LFS/Xet file). Nothing is deleted except a .part that failed its check.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { Readable, Transform } from 'node:stream'

// The ComfyUI folder a model goes in: prefer the folder named exactly like the manifest's model type
// (ComfyUI lists unet before diffusion_models), from the first install ComfyUI reports.
export async function modelTarget(comfy, model) {
  const [kind, ...sub] = model.folder.split('/')
  const folders = await comfy.req('/experiment/models')
  const entry = folders.find((f) => f.name === kind)
  if (!entry?.folders?.length) throw new Error(`ComfyUI has no "${kind}" models folder.`)
  const dir = entry.folders.find((f) => path.basename(f) === kind) || entry.folders[0]
  return path.join(dir, ...sub, model.match)
}

// The person's own Hugging Face login, for gated models (LTX-2.5 and its LoRAs need their licence accepted on
// Hugging Face, then a logged-in download): HF_TOKEN, else the token `hf auth login` saved (HF_HOME, else
// ~/.cache/huggingface). Sent only to huggingface.co; never logged or kept by IV Studio.
// The token saved in IV Studio (Settings → Setup, or the Cloud page) comes first; the window sets it at start and
// whenever it changes.
let savedToken = null
export const setSavedHfToken = (t) => (savedToken = t || null)
export function hfLoginFrom(env = process.env, home = os.homedir()) {
  if (savedToken) return 'iv'
  if (env.HF_TOKEN || env.HUGGING_FACE_HUB_TOKEN) return 'env'
  try {
    return fs.readFileSync(path.join(env.HF_HOME || path.join(home, '.cache', 'huggingface'), 'token'), 'utf8').trim() ? 'hf' : null
  } catch {
    return null
  }
}
export function hfToken(env = process.env, home = os.homedir()) {
  if (savedToken) return savedToken
  const t = env.HF_TOKEN || env.HUGGING_FACE_HUB_TOKEN
  if (t) return t.trim()
  const file = path.join(env.HF_HOME || path.join(home, '.cache', 'huggingface'), 'token')
  try {
    return fs.readFileSync(file, 'utf8').trim() || null
  } catch {
    return null
  }
}
export const authFor = (url, token = hfToken()) => (token && /^https:\/\/huggingface\.co\//.test(url) ? { Authorization: `Bearer ${token}` } : {})
const GATED = (url) => `This model is gated: open ${url.replace(/\/resolve\/.*/, '')} while logged in to Hugging Face, accept its licence, then add a Read token in Settings → Setup → Optional tools (or run hf auth login) and try again.`

// Size and SHA-256 as Hugging Face publishes them, without downloading.
export async function upstreamInfo(url) {
  const res = await fetch(url, { method: 'HEAD', redirect: 'manual', headers: authFor(url) })
  const sha256 = res.headers.get('x-linked-etag')?.replace(/"/g, '')
  const size = Number(res.headers.get('x-linked-size') || res.headers.get('content-length')) || null
  if (res.status === 401 || res.status === 403) throw new Error(/huggingface\.co/.test(url) ? GATED(url) : 'The host refused the download. The model may need its licence accepted on its page first.')
  if (res.status >= 400) throw new Error(`The host answered ${res.status}.`)
  return { sha256: /^[0-9a-f]{64}$/.test(sha256 || '') ? sha256 : null, size }
}

async function hashFile(file, hash) {
  await pipeline(fs.createReadStream(file), new Transform({ transform: (chunk, _e, cb) => (hash.update(chunk), cb()) }))
}

export class ModelInstaller {
  // optInOk(name): has the person accepted that opt-in's terms (derope.js)? A model marked "optIn" in models.json is
  // refused until then, whoever asks for it (Setup, a bulk download, an agent).
  constructor({ comfy, manifest, onUpdate, optInOk = () => false }) {
    this.comfy = comfy
    this.manifest = manifest
    this.optInOk = optInOk
    this.onUpdate = onUpdate || (() => {})
    this.state = {} // id -> {status: queued|downloading|verifying|done|error|paused, received, total, error}
    this.queue = []
    this.running = null
  }

  set(id, patch) {
    this.state[id] = { ...this.state[id], ...patch }
    this.onUpdate({ id, ...this.state[id] })
  }

  status = () => this.state

  enqueue(ids) {
    for (const id of ids) {
      const m = this.manifest.models.find((x) => x.id === id)
      if (!m) throw new Error(`Unknown model "${id}".`)
      if (m.optIn && !this.optInOk(m.optIn)) throw Object.assign(new Error(`${m.label} has its own licence (${m.licence || 'see its page'}). Turn it on first, where IV Studio shows that licence (Shots → Finish → Deroping).`), { code: 'opt_in' })
      if (this.queue.includes(id) || this.running?.id === id) continue
      this.queue.push(id)
      this.set(id, { status: 'queued', error: null })
    }
    this.next()
    return this.state
  }

  cancel(id) {
    this.queue = this.queue.filter((q) => q !== id)
    if (this.running?.id === id) this.running.abort.abort()
    else if (this.state[id]) this.set(id, { status: 'paused' })
    return this.state
  }

  async next() {
    if (this.running || !this.queue.length) return
    const id = this.queue.shift()
    const abort = new AbortController()
    this.running = { id, abort }
    try {
      await this.download(this.manifest.models.find((m) => m.id === id), abort.signal)
    } catch (err) {
      this.set(id, abort.signal.aborted ? { status: 'paused' } : { status: 'error', error: err.message })
    } finally {
      this.running = null
      this.next()
    }
  }

  async download(model, signal) {
    const target = await modelTarget(this.comfy, model)
    if (fs.existsSync(target)) return this.set(model.id, { status: 'done', path: target })
    // a pinned SHA-256 in the manifest (the Recommended shelf) wins over the one the host publishes; one that isn't a
    // real hash (Hugging Face shows "****…" for a gated file to anyone without access: #32) is ignored
    const up = await upstreamInfo(model.url)
    const pinned = /^[0-9a-f]{64}$/.test(model.sha256 || '') ? model.sha256 : null
    const sha256 = pinned || up.sha256
    const size = up.size || model.size
    const part = `${target}.part`
    fs.mkdirSync(path.dirname(target), { recursive: true })

    const free = fs.statfsSync(path.dirname(target))
    const have = fs.existsSync(part) ? fs.statSync(part).size : 0
    if (size && free.bavail * free.bsize < size - have + 1024 ** 3) throw new Error(`Not enough free space on ${path.parse(target).root} for ${(size / 1024 ** 3).toFixed(1)} GB.`)

    // Resume: the bytes already on disk go into the hash first.
    const hash = createHash('sha256')
    let received = have
    if (have) {
      this.set(model.id, { status: 'verifying', received, total: size, path: target })
      await hashFile(part, hash)
    }
    if (!size || received < size) {
      const res = await fetch(model.url, { headers: { ...authFor(model.url), ...(received ? { Range: `bytes=${received}-` } : {}) }, signal })
      if (res.status === 401 || res.status === 403) throw new Error(/huggingface\.co/.test(model.url) ? GATED(model.url) : `Download failed: the host answered ${res.status}.`)
      if (!res.ok) throw new Error(`Download failed: the host answered ${res.status}.`)
      if (received && res.status !== 206) throw new Error('The host would not resume this download. Delete the .part file and try again.')
      let last = 0
      const counter = new Transform({
        transform: (chunk, _e, cb) => {
          hash.update(chunk)
          received += chunk.length
          if (Date.now() - last > 500) {
            last = Date.now()
            this.set(model.id, { status: 'downloading', received, total: size, path: target })
          }
          cb(null, chunk)
        }
      })
      await pipeline(Readable.fromWeb(res.body), counter, fs.createWriteStream(part, { flags: have ? 'a' : 'w' }), { signal })
    }

    this.set(model.id, { status: 'verifying', received, total: size })
    const digest = hash.digest('hex')
    if (sha256 && digest !== sha256) {
      fs.rmSync(part, { force: true })
      throw new Error('The download did not match its published checksum and was removed. Try again.')
    }
    fs.renameSync(part, target)
    this.set(model.id, { status: 'done', received, total: size, path: target, sha256: digest, verified: !!sha256 })
  }
}
