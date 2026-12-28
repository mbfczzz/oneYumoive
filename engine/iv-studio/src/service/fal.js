// The queue the online models answer on. In 一语成影 every address below is the app's own server (IV_STUDIO_FAL_QUEUE and
// IV_STUDIO_FAL_REST), which passes each request to the same model on the person's own relay; nothing goes anywhere else.
//
//   POST <queue>/<endpoint>      the input as JSON -> { request_id, status_url, response_url }
//   GET  status_url              IN_QUEUE | IN_PROGRESS | COMPLETED
//   GET  response_url            the result ({ video: { url } } / { images: [{ url }] }), or the error when it failed
//   POST <rest>/storage/upload/initiate  { content_type, file_name } -> { upload_url, file_url }: a reference goes up
//                                with a PUT, and the request names it by file_url
//
// Prices below are the makers' published ones, used for limits and totals; the relay's own price is what's charged.
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { Readable } from 'node:stream'
import { inDoubt } from './failures.js'
import { picturePrice } from './imagerefs.js'
import { sendable } from './sendable.js'

const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.wav': 'audio/wav', '.mp3': 'audio/mpeg' }
export const mimeOf = (file) => MIME[path.extname(String(file || '')).toLowerCase()] || null
const here = (u) => String(u).replace(/^http:\/\/127\.0\.0\.1:\d+(?=\/req\/)/, () => new URL(QUEUE()).origin)
const QUEUE = () => String(process.env.IV_STUDIO_FAL_QUEUE || '').replace(/\/+$/, '')
const REST = () => String(process.env.IV_STUDIO_FAL_REST || '').replace(/\/+$/, '')

function problem(status, body) {
  const d = body?.detail
  const detail = typeof d === 'string' ? d : Array.isArray(d) ? d.map((x) => x?.msg || x?.message).filter(Boolean).join('; ') : typeof body?.message === 'string' ? body.message : typeof body?.error === 'string' ? body.error : ''
  const say = (code, message) => Object.assign(new Error(message), { code })
  if (status === 401) return say('bad_key', '主站没有认出这次请求，请重启后再试。')
  // The site's bridge says these with 422 or 403 and its own words. Nothing was started: the queue holds what is waiting and says why,
  // instead of sending every shot to be turned down one after another.
  if (status === 402 || (status === 403 && /balance|credit|billing|payment|locked|积分|余额/i.test(detail)) || ((status === 422 || status === 400) && /余额不足|积分不够|积分不足/.test(detail))) return say('no_credit', detail || '积分不够，请充值后再试。')
  if (status === 403 && /没有接入(中转站|模型服务)/.test(detail)) return say('no_key', detail)
  if (status === 403) return say('model_unavailable', detail || '模型服务不允许使用这个模型。')
  if (status === 404) return say('not_found', detail || '没有找到这个模型或这次请求。')
  if (status === 422 || status === 400) return say('bad_input', detail || '模型服务没有接受这次请求。')
  if (status === 429) return say('busy', detail || '模型服务正忙，请过一分钟再试。')
  return say('http', detail || `模型服务返回了 ${status}。`)
}

// The number an order goes by, made here and written down before the order goes out. The site gives the same order back
// for the same number, however often it comes, so an answer that got lost can be asked for again and nothing is bought twice.
export const orderNo = () => randomUUID().replace(/-/g, '').slice(0, 24)

// A text cut in the middle of an emoji is no valid JSON for the site: the half that is left is written as �.
export const whole = (body) => JSON.stringify(body, (_, v) => (typeof v === 'string' ? v.toWellFormed() : v))

export class Fal {
  // key: () => the key (read when needed, so a key changed in Settings is used at once)
  constructor(key, { fetchImpl = fetch, timeout = 60000 } = {}) {
    this.key = typeof key === 'function' ? key : () => key
    this.fetch = fetchImpl
    this.timeout = timeout
  }

  async req(url, { method = 'GET', body, timeout, headers = {} } = {}) {
    const key = this.key()
    if (!key) throw Object.assign(new Error('还没有接入模型服务，请先到设置里填写。'), { code: 'no_key' })
    let res
    try {
      res = await this.fetch(url, {
        method,
        headers: { Authorization: `Key ${key}`, 'Content-Type': 'application/json', Accept: 'application/json', ...headers },
        body: body === undefined ? undefined : whole(body),
        signal: AbortSignal.timeout(timeout || this.timeout)
      })
    } catch (err) {
      throw Object.assign(new Error(err.name === 'TimeoutError' ? '模型服务没有回应，请稍后再试。' : `连不上主站（${err.message}）。`), { code: 'offline' })
    }
    const text = await res.text()
    let json = null
    try {
      json = text ? JSON.parse(text) : null
    } catch {}
    if (!res.ok && res.status !== 202) throw Object.assign(problem(res.status, json), { status: res.status })
    return json ?? {}
  }

  // A local file up to fal's storage, in a form every model takes (sendable.js); returns the address a request names it by.
  // longest: a clip's longest side, when more than the usual is wanted.
  async upload(file, { longest } = {}) {
    if (!fs.existsSync(file)) throw new Error(`找不到文件 ${path.basename(String(file))}，可能已经删掉了。`)
    const ready = await sendable(file, { longest })
    try {
      return await this.put(ready.file)
    } finally {
      ready.done()
    }
  }
  async put(file) {
    const type = mimeOf(file)
    if (!type) throw new Error(`只能用图片、视频和声音，不能用 ${path.basename(file)}。`)
    const link = await this.req(`${REST()}/storage/upload/initiate?storage_type=fal-cdn-v3`, { method: 'POST', body: { content_type: type, file_name: path.basename(file) } })
    if (!link?.upload_url || !link?.file_url) throw new Error('主站没有给出上传地址。')
    let res
    try {
      res = await this.fetch(link.upload_url, { method: 'PUT', headers: { 'Content-Type': type }, body: fs.readFileSync(file), signal: AbortSignal.timeout(Math.max(this.timeout, 300000)) })
    } catch (err) {
      throw new Error(`${path.basename(file)} 没有传上去（${err.message}）。`)
    }
    if (!res.ok) throw new Error(`${path.basename(file)} 没有传上去（${res.status}）。`)
    return link.file_url
  }

  // Starts a request; returns { requestId, statusUrl, responseUrl } (fal's own addresses: its status and
  // result live under the model's owner/app, not the full endpoint, so they're kept rather than rebuilt). order: its
  // number (orderNo); with one, an answer that didn't arrive is asked for again. Without one nothing is retried: a second
  // try could be a second charge. A failure that isn't the relay refusing the request may still have started it:
  // err.sendState = 'maybe'.
  async submit(endpoint, input, { order = null, waits = [1000, 4000] } = {}) {
    const send = () => this.req(`${QUEUE()}/${String(endpoint).replace(/^\/+/, '')}`, { method: 'POST', body: input, ...(order ? { headers: { 'x-order': order } } : {}) })
    let r
    for (let n = 0; !r; n++) {
      try {
        r = await send()
      } catch (err) {
        if (order && err.code === 'offline' && n < waits.length) {
          await new Promise((done) => setTimeout(done, waits[n]))
          continue
        }
        if ((err.status >= 400 && err.status < 500) || err.code === 'no_key') throw err
        if (!inDoubt(err.message)) err.message = `${err.message.replace(/。$/, '')}。说不准这一单有没有送到，请先到模型服务后台查看，再决定要不要重做。`
        throw Object.assign(err, { sendState: 'maybe' })
      }
    }
    if (!r?.request_id) throw Object.assign(new Error('模型服务没有返回任务编号，请先到模型服务查看有没有扣费。'), { sendState: 'maybe' })
    return { requestId: r.request_id, statusUrl: r.status_url || null, responseUrl: r.response_url || null }
  }

  // A take's state as IV Studio's jobs see it: { status: queued | in_progress | completed | failed, result, error }.
  // A finished request's result is read at once (the video or pictures, or why it failed).
  async status(t) {
    const s = await this.req(here(t.statusUrl))
    const st = String(s?.status || '').toUpperCase()
    if (st === 'IN_QUEUE') return { status: 'queued' }
    if (st !== 'COMPLETED') return { status: 'in_progress' }
    try {
      const result = await this.req(here(t.responseUrl), { timeout: 120000 })
      if (result?.error || result?.detail) return { status: 'failed', error: String(result.error?.message || result.error || JSON.stringify(result.detail)).slice(0, 400) }
      return { status: 'completed', result }
    } catch (err) {
      if (err.code === 'offline') throw err
      // the site looks once more before it answers: 503 is "still being made" after all, so it is asked again
      if (err.status === 503) return { status: 'in_progress' }
      return { status: 'failed', error: err.message }
    }
  }
}

// ---------- Seedance 2.5 on fal (seedance.js plans it; studio.js runs it) ----------
export const SEEDANCE_FAL = {
  text: 'bytedance/seedance-2.5/text-to-video',
  frames: 'bytedance/seedance-2.5/image-to-video',
  reference: 'bytedance/seedance-2.5/reference-to-video'
}
// Seedance 2.6 on fal (2026-12-18): the same inputs as 2.5, no Draft, 720p / 1080p / 4K
export const SEEDANCE26_FAL = {
  text: 'bytedance/seedance-2.6/text-to-video',
  frames: 'bytedance/seedance-2.6/image-to-video',
  reference: 'bytedance/seedance-2.6/reference-to-video'
}
// fal's price per second of video without a reference clip (its model pages, 2026-11-30). With a reference clip fal
// bills the clip's seconds too, at a lower rate, so those takes are quoted as "about".
// Seedance 2.6 (fal's pages, 2026-12-18) bills tokens: (height x width x seconds x 24) / 1024, at $0.0226 per 1,000
// tokens at 720p, $0.0248 at 1080p, $0.0100 at 4K: for 16:9, 1280x720 / 1920x1080 / 3840x2160 a second.
const SEEDANCE26_PER_KTOKEN = { s26_720: 0.0226, s26_1080: 0.0248, s26_4k: 0.01 }
const SEEDANCE26_PIXELS = { s26_720: 1280 * 720, s26_1080: 1920 * 1080, s26_4k: 3840 * 2160 }
const per26 = (t) => (SEEDANCE26_PIXELS[t] * 24) / 1024 / 1000 * SEEDANCE26_PER_KTOKEN[t]
export const SEEDANCE_FAL_USD_PER_SECOND = { '480p': 0.2205, '720p': 0.473, '1080p': 1.164, s26_720: per26('s26_720'), s26_1080: per26('s26_1080'), s26_4k: per26('s26_4k') }
// with reference clips: fal's token rate drops (0.0128 / 0.0214 at 480p and 720p, 0.0140 / 0.0234 at 1080p) and the
// clips' own seconds are billed
const WITH_VIDEO = { '480p': 0.0128 / 0.0214, '720p': 0.0128 / 0.0214, '1080p': 0.014 / 0.0234, s26_720: 0.0136 / 0.0226, s26_1080: 0.0148 / 0.0248, s26_4k: 0.0062 / 0.01 }

const usd = (v) => Math.round(v * 100) / 100

// A plan's price on fal: { usd, perTake, about } (about when reference clips make it depend on their length).
// refSeconds: the reference clips' seconds, in all.
export function seedanceFalPrice(plan, refSeconds = 0) {
  const { tier } = plan.request
  const rate = SEEDANCE_FAL_USD_PER_SECOND[tier]
  const clips = plan.refs.videos.length > 0
  const perTake = clips ? rate * WITH_VIDEO[tier] * (plan.resolved.seconds + Math.min(30.2, refSeconds || 0)) : rate * plan.resolved.seconds
  return { usd: usd(perTake * plan.resolved.previews), perTake: usd(perTake), about: clips }
}

const ASPECTS = ['21:9', '16:9', '4:3', '1:1', '3:4', '9:16']
// The endpoint and input for take n (1-based) of a Seedance plan (seedance.js planSeedance). urls: the references'
// fal addresses, in the plan's order: { pictures, videos, audios }. fal names references @Image1, @Video1, @Audio1;
// IV Studio's prompts say @image1, so they're renamed here.
export function seedanceFalInput(plan, n = 1, urls = { pictures: [], videos: [], audios: [] }) {
  const { request: r, node, resolved } = plan
  const v26 = r.tier.startsWith('s26_')
  const resolution = v26 ? { s26_720: '720p', s26_1080: '1080p', s26_4k: '4k' }[r.tier] : r.tier
  const EP = v26 ? SEEDANCE26_FAL : null
  const prompt = String(r.prompt).replace(/@(image|video|audio)(\d+)/gi, (_, k, d) => `@${k[0].toUpperCase()}${k.slice(1).toLowerCase()}${d}`)
  const base = { prompt, resolution, duration: String(resolved.seconds), generate_audio: r.audio !== false }
  if (node.cls === 'frames') {
    return { endpoint: EP ? EP.frames : SEEDANCE_FAL.frames, input: { ...base, aspect_ratio: ASPECTS.includes(r.aspect) ? r.aspect : '16:9', image_url: urls.pictures[0], ...(urls.pictures[1] ? { end_image_url: urls.pictures[1] } : {}) } }
  }
  if (node.cls === 'reference') {
    const input = { ...base, aspect_ratio: ASPECTS.includes(r.aspect) ? r.aspect : '16:9', task: node.task === 'extend' ? 'extension' : 'reference' }
    input.seed = resolved.seeds[n - 1] % 2147483647
    if (urls.pictures.length) input.image_urls = urls.pictures
    if (urls.videos.length) input.video_urls = urls.videos
    if (urls.audios.length) input.audio_urls = urls.audios
    return { endpoint: EP ? EP.reference : SEEDANCE_FAL.reference, input }
  }
  return { endpoint: EP ? EP.text : SEEDANCE_FAL.text, input: { ...base, aspect_ratio: ASPECTS.includes(r.aspect) ? r.aspect : '16:9' } }
}

// A take's video and draft id from fal's result.
export const falVideoOf = (result) => ({ url: result?.video?.url || null, draftId: result?.draft_id || null })

// ---------- Pictures on fal (images.js) ----------
// Each is a picture "family" in Create's Image side. price: the maker's list price a picture; editPerRef: what each
// reference adds to an edit.
// shape: how the model takes the picture's shape ('aspect' → aspect_ratio, 'size' → image_size), count: the most
// pictures one request makes (1 = one request per picture). refMp: for a 'size' model, the megapixels a picture made
// from references (Reference) is asked for at, as width and height in the shape picked (fal's edit pages, 2026-12-13).
export const FAL_FAMILIES = [
  {
    id: 'fal-nano-banana',
    label: 'Nano Banana 2.1',
    maker: 'Google',
    generate: 'google/nano-banana-2.1',
    edit: 'google/nano-banana-2.1/edit',
    maxRefs: 10,
    shape: 'aspect',
    count: 4,
    price: 0.05,
    about: true,
    note: 'Google’s picture model: strong at keeping a face or product across pictures, and at lettering.',
    tips: '用平常的话写清主体、地点、光线和风格。要写进画面的字用引号括起来。改图时说清改哪里、保留哪里。'
  },
  {
    id: 'fal-nano-banana-3',
    label: 'Nano Banana 3',
    maker: 'Google',
    generate: 'google/nano-banana-3',
    edit: 'google/nano-banana-3/edit',
    maxRefs: 14,
    shape: 'aspect',
    resolution: '1K',
    extra: { background: 'opaque' },
    count: 4,
    price: 0.05,
    about: true,
    note: 'Google’s newest picture model (December 2026): up to 14 references, and lettering it reads before it draws.',
    tips: '写成一段描述，不要堆词：用在哪、主体是什么、在什么地方、光线和镜头怎样。参考图按顺序称呼（图 1、图 2）。只说想要什么，不说不要什么。'
  },
  {
    id: 'fal-seedream',
    label: 'Seedream 5.5',
    maker: 'ByteDance',
    generate: 'bytedance/seedream/v5.5/text-to-image',
    edit: 'bytedance/seedream/v5.5/edit',
    maxRefs: 10,
    shape: 'size',
    count: 4,
    price: 0.0405,
    // an edit is sent with no size, so fal makes it at its default 2K: $0.0525 a picture (fal's page, 2026-12-08)
    editPrice: 0.0525,
    editPerRef: 0.012,
    // Reference asks for its 2K too (about 4 MP; fal takes 0.92 to 8.3 MP as width and height), at the edit price
    refMp: 4,
    note: 'ByteDance’s picture model: sharp 2K pictures, good with several references at once.',
    tips: '先用一两句话写画面，再写风格。改图时只说改哪里，其余会照参考图保留。'
  },
  {
    id: 'fal-flux3',
    label: 'FLUX 3',
    maker: 'Black Forest Labs',
    generate: 'blackforestlabs/flux-3/text-to-image',
    edit: 'blackforestlabs/flux-3/edit-image',
    maxRefs: 10,
    shape: 'aspect',
    resolution: '1k',
    count: 1,
    price: 0.041,
    note: 'Black Forest Labs’ newest FLUX: photographic detail and natural light.',
    tips: '先写主体，再写环境、镜头和光线。改图时说清要改什么。'
  },
  {
    id: 'fal-gpt-image',
    label: 'GPT Image 2.6',
    maker: 'OpenAI',
    generate: 'openai/gpt-image-2.6/flare/text-to-image',
    edit: 'openai/gpt-image-2.6/flare/edit',
    maxRefs: 16,
    shape: 'size',
    count: 4,
    price: 0.06,
    about: true,
    refMp: 1,
    note: 'OpenAI’s picture model. Good at layouts and lettering.',
    tips: '像平时提要求那样，用完整的句子写。要印在画面里的字用引号括起来。'
  },
  {
    id: 'fal-ideogram',
    label: 'Ideogram 4.6',
    maker: 'Ideogram',
    generate: 'ideogram/v4.6',
    edit: null,
    maxRefs: 0,
    shape: 'size',
    count: 4,
    price: 0.06,
    note: 'Ideogram: posters, logos and anything with words in it.',
    tips: '把要印在画面里的字放进引号，再写版式和风格。'
  }
]
export const falFamilyOf = (id) => FAL_FAMILIES.find((f) => f.id === id) || null

const SIZES = { '1:1': 'square_hd', '16:9': 'landscape_16_9', '9:16': 'portrait_16_9', '4:3': 'landscape_4_3', '3:4': 'portrait_4_3' }
// fal's aspect_ratio choices for the 'aspect' models (IV Studio's 3:2, 2:3 and 21:9 included)
const FAL_ASPECTS = ['21:9', '16:9', '3:2', '4:3', '1:1', '3:4', '2:3', '9:16']

// The price of a picture set: { usd, perPicture, about }. Edit and Reference both pay the edit price and per reference
// (imagerefs.js picturePrice, which the window uses too).
export const falPicturePrice = (fam, opts = {}) => picturePrice(fam, opts)

// width and height at about mp megapixels in this shape, on a 32-pixel grid
const sizeAt = (aspect, mp) => {
  const [a, b] = String(aspect).split(':').map(Number)
  const ar = a && b ? a / b : 1
  const px = mp * 1024 * 1024
  return { width: Math.round(Math.sqrt(px * ar) / 32) * 32, height: Math.round(Math.sqrt(px / ar) / 32) * 32 }
}

// The requests for a picture set: [{ endpoint, input, pictures }] (one per request; a model that makes several at
// once gets one request for all of them). refUrls: the references' fal addresses (Edit and Reference).
// Edit follows picture 1: an aspect model gets aspect_ratio auto and a size model no image_size; from, that picture's
// { width, height }, lets the server name the nearest shape the relay's model makes (some make a square when none is
// named). The others make the shape picked: aspect_ratio, or image_size by its name or as width and height.
export function falPictureRequests(fam, { mode = 'generate', prompt, aspect = '1:1', count = 1, refUrls = [], seed = null, from = null }) {
  const n = Math.max(1, Math.min(4, Math.round(Number(count) || 1)))
  const withRefs = mode === 'edit' || mode === 'reference'
  const input = { prompt }
  if (fam.shape === 'aspect') input.aspect_ratio = mode === 'edit' ? 'auto' : FAL_ASPECTS.includes(aspect) ? aspect : '1:1'
  else if (mode === 'reference') input.image_size = sizeAt(FAL_ASPECTS.includes(aspect) ? aspect : '1:1', fam.refMp || 1)
  else if (mode !== 'edit') input.image_size = SIZES[aspect] || (FAL_ASPECTS.includes(aspect) ? sizeAt(aspect, fam.refMp || 1) : 'square_hd')
  if (mode === 'edit' && from?.width && from?.height) input.source_size = { width: from.width, height: from.height }
  if (fam.resolution) input.resolution = fam.resolution
  if (fam.extra) Object.assign(input, fam.extra)
  if (Number.isInteger(seed)) input.seed = seed
  if (withRefs) input.image_urls = refUrls
  const endpoint = withRefs ? fam.edit : fam.generate
  if (fam.count > 1) return [{ endpoint, input: { ...input, num_images: n }, pictures: n }]
  return Array.from({ length: n }, (_, i) => ({ endpoint, input: { ...input, ...(Number.isInteger(seed) ? { seed: seed + i } : {}) }, pictures: 1 }))
}
// A finished file from the relay's storage into IV Studio's data folder (its .part renamed into place once whole). It's
// made and paid for by now, so a download that breaks off is tried again before it counts as lost.
export async function falDownload(url, file, { fetchImpl = fetch, waits = [1500, 4000, 10000] } = {}) {
  const dir = path.dirname(file)
  fs.mkdirSync(dir, { recursive: true })
  // each download has a .part of its own (two programs can be after the same file); ones left by a program that was
  // stopped are cleared
  const part = `${file}.${randomUUID().slice(0, 6)}.part`
  for (const f of fs.readdirSync(dir)) if (f.startsWith(`${path.basename(file)}.`) && f.endsWith('.part') && Date.now() - (fs.statSync(path.join(dir, f), { throwIfNoEntry: false })?.mtimeMs ?? Infinity) > 900000) fs.rmSync(path.join(dir, f), { force: true })
  for (let n = 0; ; n++) {
    try {
      const res = await fetchImpl(url, { signal: AbortSignal.timeout(600000) })
      if (!res.ok || !res.body) throw Object.assign(new Error(`没有下载下来（${res.status}）。`), { status: res.status })
      await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(part))
      fs.renameSync(part, file)
      return file
    } catch (err) {
      fs.rmSync(part, { force: true })
      if (n >= waits.length) throw err
      await new Promise((r) => setTimeout(r, waits[n]))
    }
  }
}
export const falImagesOf = (result) => (Array.isArray(result?.images) ? result.images.map((i) => i?.url).filter(Boolean) : result?.image?.url ? [result.image.url] : [])
