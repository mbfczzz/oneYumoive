// Create -> Image: pictures made by the picture models of the person's own relay (fal.js FAL_FAMILIES; the server's
// bridge.rs sends each request to the same model there). Generate makes pictures from a prompt; Edit changes a picture
// with an instruction; Reference makes a new picture from reference pictures in the shape asked for (imagerefs.js);
// Tools are one-step fixes (picturetools.js).
//
// A set's pictures are copied into the app data's images/ folder as they land, where the Library, the MCP server and
// Create's gallery find them. Every set is paid, so it only starts with a spend agreed in the window.
import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import ffmpegStatic from 'ffmpeg-ffprobe-static'
import { picturePrompt } from './bible.js'
import { FAL_FAMILIES, falDownload as fetchTo, falFamilyOf, falImagesOf, falPicturePrice, falPictureRequests } from './fal.js'
import { REFERENCE_FAMILIES, cardsFor, maxRefsFor, withReference } from './imagerefs.js'
import { probe } from './media.js'
import { INPAINT_WAYS, PICTURE_TOOLS, RELIGHT, TOOL_MODELS, UPSCALE_TIERS, inpaintBox, inpaintPrompt, inpaintWork, relightText, removeBgText, upscaleText } from './picturetools.js'
import { relayTools } from './relaytools.js'

const FFPROBE = ffmpegStatic.ffprobePath
const FFMPEG = ffmpegStatic.ffmpegPath
const AT_ONCE = 2 // requests of one set at the same time
const PATIENCE = 15 * 60000

export const IMAGE_ASPECTS = { '1:1': 1, '16:9': 16 / 9, '9:16': 9 / 16, '4:3': 4 / 3, '3:4': 3 / 4, '3:2': 3 / 2, '2:3': 2 / 3, '21:9': 21 / 9 }
export const IMAGE_DEFAULTS = { aspect: '1:1', count: 1 }
const NO_KEY = '还没有接入中转站，请先到设置里填写。'

const now = () => new Date().toISOString()
const slug = (s) => String(s || 'image').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'image'
const readJson = (file, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
}
const writeJson = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(value, null, 2))
}
const DONE = ['success', 'error', 'cancelled']
const alive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return e.code === 'EPERM'
  }
}
const ffmpeg = (args, { read = false } = {}) =>
  new Promise((resolve, reject) => {
    const p = spawn(FFMPEG, ['-v', 'error', '-y', ...args], { windowsHide: true })
    const [out, err] = [[], []]
    p.stdout.on('data', (d) => read && out.push(d))
    p.stderr.on('data', (d) => err.push(d))
    p.on('error', reject)
    p.on('close', (code) => (code === 0 ? resolve(Buffer.concat(out)) : reject(new Error(`图片处理失败：${String(Buffer.concat(err)).trim().split('\n').pop() || code}`))))
  })

// The picture models as the window and agents see them. pictures: relayTools().pictures, the ones the relay really has,
// by the endpoint they answer; a model it doesn't have is listed as not ready.
export function pictureFamilies(hasKey, pictures = {}) {
  return FAL_FAMILIES.map((f) => {
    const have = Object.entries(pictures || {}).find(([ep]) => f.generate.startsWith(ep))?.[1] || null
    const ready = !!hasKey && !!have
    const tier = String(f.resolution || '1k').toLowerCase()
    return {
      id: f.id,
      label: f.label,
      engine: 'fal',
      maker: f.maker,
      models: [f.id],
      ready,
      missing: ready ? [] : [hasKey ? `中转站里没有 ${f.label}` : NO_KEY],
      edit: !!f.edit && ready,
      canEdit: !!f.edit,
      editNote: f.edit ? null : `${f.label} 只能画新图，不能改图。`,
      maxRefs: f.maxRefs,
      note: f.note,
      tips: f.tips,
      licence: '按你的中转站扣费',
      // points a picture costs, from the relay's own price list; null when it doesn't publish one
      points: have?.points?.[tier] ?? Object.values(have?.points || {}).find(Number.isFinite) ?? null,
      tiers: have?.tiers || [],
      tierPoints: have?.points || {},
      price: f.price,
      editPrice: f.editPrice || null,
      editPerRef: f.editPerRef || 0,
      about: !!f.about,
      noNegative: true
    }
  }).map(withReference)
}

// A picture at exactly this aspect: kept when it's within 3% of it, otherwise cropped evenly from the middle.
// Always saved as PNG at out.
async function fitAspect(src, out, aspect) {
  const want = IMAGE_ASPECTS[aspect]
  const info = await probe(FFPROBE, src).catch(() => null)
  const w = info?.width
  const h = info?.height
  let vf = null
  if (want && w && h && Math.abs(w / h - want) / want > 0.03) {
    const cw = w / h > want ? Math.round(h * want) : w
    const ch = w / h > want ? h : Math.round(w / want)
    vf = `crop=${cw - (cw % 2)}:${ch - (ch % 2)}`
  }
  if (!vf && /\.png$/i.test(src)) return fs.copyFileSync(src, out)
  await ffmpeg(['-i', src, ...(vf ? ['-vf', vf] : []), '-frames:v', '1', out])
}

// Where a mask is painted: the picture's size as the window shows it (a phone photo turned upright), and the white
// part's edges there.
export async function paintedPart(mask, image) {
  const [m, i] = await Promise.all([probe(FFPROBE, mask), probe(FFPROBE, image)])
  if (!m?.width || !i?.width) throw new Error('That picture or its mask couldn’t be read.')
  const turned = m.width === i.height && m.height === i.width
  const size = turned ? { width: i.height, height: i.width } : { width: i.width, height: i.height }
  const grey = await ffmpeg(['-i', mask, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { read: true })
  let [x0, y0, x1, y1] = [m.width, m.height, -1, -1]
  for (let y = 0; y < m.height; y++)
    for (let x = 0; x < m.width; x++)
      if (grey[y * m.width + x] > 127) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
  if (x1 < 0) throw new Error('Paint over the part to change first.')
  const [kx, ky] = [size.width / m.width, size.height / m.height]
  return { size, part: { x0: x0 * kx, y0: y0 * ky, x1: (x1 + 1) * kx, y1: (y1 + 1) * ky } }
}

// The mask in the close-up, grown a little and softened so the join doesn't show.
const maskIn = (box, size) => {
  const soft = Math.max(2, Math.min(24, Math.round(Math.min(box.width, box.height) * 0.012)))
  return `scale=${size.width}:${size.height}:flags=bilinear,format=gray,crop=${box.width}:${box.height}:${box.x}:${box.y},gblur=sigma=${soft},lut=y='if(gt(val,24),255,0)',gblur=sigma=${soft / 2}`
}
// The close-up the model gets; way fill: the painted part is a flat grey patch.
export async function closeUp({ image, mask, size, box, work, way, out }) {
  const crop = `[0:v]scale=${size.width}:${size.height},crop=${box.width}:${box.height}:${box.x}:${box.y},format=gbrp`
  const end = `scale=${work.width}:${work.height}:flags=lanczos,format=rgb24[o]`
  if (way !== 'fill') return ffmpeg(['-i', image, '-filter_complex', `${crop},${end}`, '-map', '[o]', '-frames:v', '1', out])
  return ffmpeg(['-i', image, '-i', mask, '-f', 'lavfi', '-i', `color=c=0x808080:s=${box.width}x${box.height}`, '-filter_complex', `${crop}[b];[1:v]${maskIn(box, size)}[m];[2:v]format=gbrp[g];[g][m]alphamerge[p];[b][p]overlay=0:0:format=gbrp,${end}`, '-map', '[o]', '-frames:v', '1', out])
}
// Only the painted part of the model's answer goes back over the full-size picture.
export async function pasteBack({ image, mask, made, size, box, out }) {
  return ffmpeg(['-i', image, '-i', mask, '-i', made, '-filter_complex', `[0:v]scale=${size.width}:${size.height},format=gbrp[b];[1:v]${maskIn(box, size)}[m];[2:v]scale=${box.width}:${box.height}:flags=lanczos,format=gbrp[n];[n][m]alphamerge[p];[b][p]overlay=${box.x}:${box.y}:format=gbrp,format=rgb24[o]`, '-map', '[o]', '-frames:v', '1', out])
}

const small = async (file, n = 64) => ffmpeg(['-i', file, '-vf', `scale=${n}:${n}:flags=area,format=rgb24`, '-frames:v', '1', '-f', 'rawvideo', '-'], { read: true })
// The colour to put the subject on: green, unless the picture has more green in it than blue.
async function keyFor(file) {
  const px = await small(file)
  let [green, blue] = [0, 0]
  for (let p = 0; p + 2 < px.length; p += 3) {
    const [r, g, b] = [px[p], px[p + 1], px[p + 2]]
    if (g > r + 40 && g > b + 25) green++
    if (b > r + 40 && b > g + 25) blue++
  }
  return green > blue ? 'blue' : 'green'
}
// The flat colour the model really painted, read off the picture's edge; null when the edge isn't that colour.
export async function keyColour(file, key) {
  const n = 64
  const px = await small(file, n)
  const edge = []
  for (let i = 0; i < n; i++) for (const [x, y] of [[i, 0], [0, i], [n - 1, i], [i, n - 1]]) edge.push([0, 1, 2].map((c) => px[(y * n + x) * 3 + c]))
  const main = key === 'green' ? 1 : 2
  const like = edge.filter((c) => c[main] > 90 && c.every((v, i) => i === main || v < c[main] * 0.72))
  if (like.length < edge.length * 0.3) return null
  const mid = (i) => like.map((c) => c[i]).sort((a, b) => a - b)[like.length >> 1]
  return `0x${[0, 1, 2].map((i) => mid(i).toString(16).padStart(2, '0')).join('')}`
}
export async function keyOut(file, out, key, colour) {
  return ffmpeg(['-i', file, '-vf', `format=yuva444p,chromakey=${colour}:0.13:0.07,format=rgba,despill=type=${key}:mix=0.5:expand=0`, '-frames:v', '1', out])
}

export class Images {
  constructor({ studio, dataDir }) {
    this.studio = studio
    this.dir = path.join(dataDir, 'images')
  }

  file = () => path.join(this.dir, 'images.json')
  all = () => readJson(this.file(), [])
  saveAll = (list) => writeJson(this.file(), list)
  one = (id) => this.all().find((x) => x.id === id) || null
  need(id) {
    const r = this.one(id)
    if (!r) throw new Error(`No picture set ${id}.`)
    return r
  }
  saveRec(id, patch) {
    let out = null
    this.saveAll(this.all().map((x) => (x.id === id ? (out = { ...x, ...patch }) : x)))
    return out
  }

  // What each picture model of the relay can do.
  async status() {
    const tools = await relayTools()
    return { families: pictureFamilies(!!this.studio.falKey?.(), tools.pictures), aspects: Object.keys(IMAGE_ASPECTS), defaults: IMAGE_DEFAULTS }
  }
  // The model a set runs on: the one named, or the first that can do this mode.
  async pick(model, can = () => true) {
    const { families } = await this.status()
    const named = model ? families.find((f) => f.id === model) : null
    if (model && !named) throw new Error(`"${model}" isn't an image model IV Studio knows. Pick one from list_image_models.`)
    const fam = named || TOOL_MODELS.map((id) => families.find((f) => f.id === id)).find((f) => f?.ready && can(f)) || families.find((f) => f.ready && can(f))
    if (fam?.ready) return fam
    if (!this.studio.falKey?.()) throw Object.assign(new Error(NO_KEY), { code: 'no_key' })
    throw Object.assign(new Error(named ? `中转站里没有 ${named.label}。请换一个图片模型，或先在中转站上架。` : '中转站里没有能做这一步的图片模型。请先在中转站上架，再到设置里点“保存并刷新模型”。'), { code: 'no_model' })
  }
  agreed(spend, what, usd) {
    if (spend?.approved || Number(spend?.approvedUsd) + 1e-9 >= usd) return
    throw Object.assign(new Error(`${what}会扣中转站的积分，还没有确认。请在页面上点生成，确认后再开始。`), { code: 'spend_not_approved', price: { usd } })
  }

  // Makes a set of pictures. request: { mode: generate|edit|reference, model (a picture model's id; left out: the best
  // the relay has), prompt, aspect, count 1-4, seed, refs [local picture paths], cards (what each reference is, in order:
  // a role word such as 'place', or { name, role, does }), name, tag (keeps the set out of the gallery), keepAspect (an
  // edit comes out at aspect, not its picture's shape), character (their face picture is shown to the model, or their
  // look goes in words), prompts (one picture for each, all from the same refs: a turnaround's views), spend }.
  async create({ mode = 'generate', model = null, prompt = '', aspect = IMAGE_DEFAULTS.aspect, count = IMAGE_DEFAULTS.count, seed = null, refs = [], cards = null, name, tag = null, keepAspect = false, spend = null, character = null, projectId = null, prompts = null } = {}) {
    let text = String(prompt || prompts?.[0] || '').trim()
    if (!text) throw new Error(mode === 'edit' ? 'Say what to change in the picture.' : mode === 'reference' ? 'Describe the new picture first.' : 'Describe the picture first.')
    if (!['generate', 'edit', 'reference'].includes(mode)) throw new Error('Mode is generate, edit or reference.')
    const who = character && character !== 'none' ? this.studio.characters().find((c) => c.id === character) : null
    if (character && character !== 'none' && !who) throw new Error(`No character "${character}". Pick one from list_characters.`)
    const face = who?.picture && fs.existsSync(who.picture) ? who.picture : null
    const st = await this.pick(model, (f) => (mode === 'generate' && !face) || f.edit)
    const fam = falFamilyOf(st.id)
    let kept = cardsFor(refs, cards || [])
    let characterNote = null
    if (who) {
      const first = who.name.split(/\s+/)[0]
      // a Generate with someone who has a face picture becomes a Reference, so the model sees them
      if (face && fam.edit && mode === 'generate' && !refs.length) {
        mode = 'reference'
        refs = [face]
        kept = [{ name: who.name, role: 'person', does: '' }]
        const called = String(REFERENCE_FAMILIES[fam.id]?.names || 'image 1').split(',')[0].trim()
        text = `${picturePrompt(text, who)} ${first} is the person in ${called}.`
        characterNote = `${who.name}：参考了形象图。`
      } else {
        text = picturePrompt(text, who)
        characterNote = `${who.name}：只用了文字描述。`
      }
    }
    if (mode !== 'generate' && !fam.edit) throw new Error(`${fam.label} makes new pictures only.`)
    if (mode === 'edit' && !refs.length) throw new Error('Add the picture to edit.')
    if (mode === 'reference' && !refs.length) throw new Error('Add the pictures to make it from.')
    const most = maxRefsFor(st, mode)
    if (refs.length > most) throw new Error(`${fam.label} takes up to ${most} pictures.`)
    for (const r of refs) if (!fs.existsSync(r)) throw new Error(`No picture at ${r}.`)
    if (!IMAGE_ASPECTS[aspect]) aspect = IMAGE_DEFAULTS.aspect
    const n = prompts?.length || Math.max(1, Math.min(4, Math.round(Number(count) || 1)))
    this.agreed(spend, `${n} 张 ${fam.label} 图片`, falPicturePrice(fam, { count: n, refs: refs.length, mode }).usd)
    const title = String(name || '').trim() || text.split(/[.,\n。，]/)[0].slice(0, 48)
    const rec = this.begin({ name: title, mode, family: fam.id, familyLabel: fam.label, model: fam.id, prompt: text, aspect, count: n, seed: Number.isInteger(seed) ? seed : null, refs, ...(kept.some(Boolean) ? { cards: kept } : {}), ...(tag ? { tag } : {}), ...(keepAspect && mode === 'edit' ? { keepAspect: true } : {}), ...(prompts ? { prompts } : {}), ...(who ? { character: who.id, characterNote } : {}), ...(projectId ? { projectId } : {}), cost: { points: st.points == null ? null : Math.round(st.points * n * 100) / 100, provider: 'fal' } })
    this.run(rec, (add) => this.makeSet(rec, fam, add))
    return rec
  }
  // A record for a set this process is making (owner); another process sees it through images.json.
  begin(fields) {
    const rec = { id: randomUUID().slice(0, 8), engine: 'fal', width: null, height: null, refs: [], ...fields, owner: process.pid, status: 'running', progress: { value: 0, max: fields.count }, files: [], requests: [], createdAt: now() }
    this.saveAll([rec, ...this.all()])
    return rec
  }
  stopped = (id) => this.one(id)?.status === 'cancelled'
  // work(add): does the making, calls add(path) for each finished picture in images/, returns the errors it met.
  async run(rec, work) {
    const errors = []
    const add = (file) => {
      const cur = this.one(rec.id)
      if (cur) this.saveRec(rec.id, { files: [...(cur.files || []), file].sort(), progress: { value: Math.min(rec.count, (cur.files?.length || 0) + 1), max: rec.count } })
    }
    try {
      errors.push(...((await work(add)) || []))
    } catch (err) {
      errors.push(err.message)
    }
    const cur = this.one(rec.id)
    if (!cur || cur.status === 'cancelled') return
    const files = cur.files || []
    const first = files[0] && (await probe(FFPROBE, files[0]).catch(() => null))
    const finish = { status: files.length ? 'success' : 'error', finishedAt: now(), width: first?.width || null, height: first?.height || null }
    if (!files.length) finish.error = errors[0] || '中转站没有返回图片。'
    // a one-step tool keeps its one result, so what went wrong is said as it is; in a set it's how many are missing
    else if (errors.length) finish.note = rec.mode === 'tool' ? errors[0] : `有 ${errors.length} 张没有做成：${errors[0]}`
    this.saveRec(rec.id, { ...finish, progress: undefined })
  }
  nextFile(rec, no = null) {
    fs.mkdirSync(this.dir, { recursive: true })
    if (no) return path.join(this.dir, `${slug(rec.name)}_${rec.id}_${no}.png`)
    const k = (this.counts ||= new Map()).get(rec.id) || 0
    this.counts.set(rec.id, k + 1)
    return path.join(this.dir, `${slug(rec.name)}_${rec.id}_${k + 1}.png`)
  }
  // A picture sent up for the model to look at; anything but PNG, JPEG or WebP goes as a PNG.
  async upload(file) {
    if (/\.(png|jpe?g|webp)$/i.test(file)) return this.studio.fal().upload(file)
    const tmp = path.join(this.dir, `.up_${randomUUID().slice(0, 8)}.png`)
    fs.mkdirSync(this.dir, { recursive: true })
    try {
      await ffmpeg(['-i', file, '-frames:v', '1', tmp])
      return await this.studio.fal().upload(tmp)
    } finally {
      fs.rmSync(tmp, { force: true })
    }
  }
  // One request, watched to its end and never sent twice. Returns the pictures' local files (temporary ones), or null when stopped.
  async ask(rec, q) {
    const fal = this.studio.fal()
    const sent = await fal.submit(q.endpoint, q.input)
    this.saveRec(rec.id, { requests: [...(this.one(rec.id)?.requests || []), { ...sent, endpoint: q.endpoint }] })
    let s = { status: 'queued' }
    const t0 = Date.now()
    while (!['completed', 'failed'].includes(s.status)) {
      if (this.stopped(rec.id)) return (await fal.cancel(sent), null)
      if (Date.now() - t0 > PATIENCE) throw new Error('中转站超过 15 分钟没有完成。')
      await new Promise((r) => setTimeout(r, 2500))
      s = await fal.status(sent)
    }
    if (s.status === 'failed') throw new Error(s.error || '中转站没有做出来。')
    const urls = falImagesOf(s.result)
    if (!urls.length) throw new Error('中转站做完了，但没有返回图片。')
    fs.mkdirSync(this.dir, { recursive: true })
    const out = []
    for (const u of urls) {
      const tmp = path.join(this.dir, `.${rec.id}_${randomUUID().slice(0, 6)}.part.${(/\.(png|jpe?g|webp)(\?|$)/i.exec(u)?.[1] || 'png').toLowerCase()}`)
      await fetchTo(u, tmp)
      out.push(tmp)
    }
    return out
  }
  async makeSet(rec, fam, add) {
    const refUrls = []
    for (const r of rec.refs) refUrls.push(await this.upload(r))
    // an edit follows its picture's shape, unless it's kept to the shape asked for
    const shaped = rec.mode !== 'edit' || rec.keepAspect
    const ask = { mode: rec.mode === 'edit' && shaped ? 'reference' : rec.mode, aspect: rec.aspect, refUrls, seed: rec.seed }
    const reqs = rec.prompts ? rec.prompts.flatMap((prompt, i) => falPictureRequests(fam, { ...ask, prompt, count: 1 }).map((q) => ({ ...q, no: i + 1 }))) : falPictureRequests(fam, { ...ask, prompt: rec.prompt, count: rec.count })
    const errors = []
    let next = 0
    const worker = async () => {
      while (next < reqs.length && !this.stopped(rec.id)) {
        const q = reqs[next++]
        try {
          for (const tmp of (await this.ask(rec, q)) || []) {
            const file = this.nextFile(rec, q.no)
            await fitAspect(tmp, file, shaped ? rec.aspect : null)
            fs.rmSync(tmp, { force: true })
            add(file)
          }
        } catch (err) {
          errors.push(err.message)
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(AT_ONCE, reqs.length) }, worker))
    return errors
  }

  // A set as it is now. One whose process closed before it finished keeps what it had made.
  refresh(rec) {
    if (DONE.includes(rec.status) || (rec.owner && alive(rec.owner))) return rec
    return this.saveRec(rec.id, rec.files?.length ? { status: 'success', finishedAt: now(), note: 'IV Studio closed before every picture was made.', progress: undefined } : { status: 'error', error: '还没做完程序就关闭了。请先到中转站查看这次有没有扣费，再决定要不要重做。', finishedAt: now(), progress: undefined })
  }

  // Waits for a set to be done (a turnaround, a film's stills), looking every second.
  async settled(id) {
    for (;;) {
      const rec = await this.get(id)
      if (DONE.includes(rec.status)) return rec
      await new Promise((r) => setTimeout(r, 1000))
    }
  }

  // A video's last frame as a picture in the Library (a finished version's "Use the last frame"): read exactly,
  // not a seek near the end. ffmpeg writes every frame of the final second over the same file, so the file left
  // is the last one. Kept as its own set ("Last frame"), ready to be a shot's first frame or a picture to edit.
  async lastFrame({ file, name } = {}) {
    // the same video's frame, saved before and still there, is used again rather than saved twice
    const key = typeof file === 'string' ? file : file?.path || null
    const had = key && this.all().find((r) => r.mode === 'frame' && r.source === key && r.files?.[0] && fs.existsSync(r.files[0]))
    if (had) return had
    const src = await this.studio.localCopy(file)
    if (!src || !fs.existsSync(src)) throw new Error('That video is not on this PC.')
    const id = randomUUID().slice(0, 8)
    const title = String(name || '').trim() || `${path.basename(src, path.extname(src)).replace(/_\d+$/, '').replace(/[_-]+/g, ' ').slice(0, 40)} · last frame`
    fs.mkdirSync(this.dir, { recursive: true })
    const out = path.join(this.dir, `${slug(title)}_${id}.png`)
    await ffmpeg(['-sseof', '-1', '-i', src, '-map', '0:v:0', '-update', '1', '-c:v', 'png', out])
    if (!fs.existsSync(out)) throw new Error('Couldn’t read the last frame.')
    const info = await probe(FFPROBE, out).catch(() => null)
    const t = now()
    const record = { id, name: title, mode: 'frame', family: 'frame', familyLabel: 'Last frame', model: null, prompt: '', width: info?.width || null, height: info?.height || null, count: 1, seed: null, source: key, status: 'success', files: [out], createdAt: t, finishedAt: t }
    this.saveAll([record, ...this.all()])
    return record
  }

  // ---------- Tools: one-step fixes for a picture (picturetools.js) ----------
  // Which tools the relay's models can do now, and what each would cost.
  async toolsStatus() {
    const { families } = await this.status()
    const editors = TOOL_MODELS.map((id) => families.find((f) => f.id === id)).filter((f) => f?.ready && f.edit)
    const bigger = editors.filter((f) => UPSCALE_TIERS.some((t) => f.tiers.includes(t)))
    const none = this.studio.falKey?.() ? '中转站里没有能改图的模型。请先上架 Nano Banana 3、Seedream 5.5 或 GPT Image 2.6，再到设置里点“保存并刷新模型”。' : NO_KEY
    return {
      tools: PICTURE_TOOLS.map((t) => {
        const can = t.id === 'upscale' ? bigger : editors
        return { ...t, ready: can.length > 0, models: can.map((f) => f.id), note: can.length ? null : t.id === 'upscale' && editors.length ? '中转站里能改图的模型都没有 2K 或 4K 档。' : none }
      }),
      models: editors,
      inpaintWays: INPAINT_WAYS,
      relight: RELIGHT,
      tiers: UPSCALE_TIERS.filter((t) => bigger.some((f) => f.tiers.includes(t)))
    }
  }

  // Runs one tool on a picture. request: { tool, image (a local picture), mask (inpaint: a picture, white = change),
  // prompt and way 'change' | 'fill' (inpaint), light/direction/quality/brightness/color/details (relight), tier '2k' |
  // '4k' (upscale), model (a picture model's id), seed, name, spend }. The result joins the gallery like any set (mode 'tool').
  async tool({ tool, image, mask = null, prompt = '', model = null, way = 'change', light, direction, quality, brightness, color, details, tier = '2k', seed = null, name, spend = null } = {}) {
    const t = PICTURE_TOOLS.find((x) => x.id === tool)
    if (!t) throw new Error(`Tool is one of ${PICTURE_TOOLS.map((x) => x.id).join(', ')}.`)
    if (!image || !fs.existsSync(image)) throw new Error('Pick the picture first.')
    const said = String(prompt || '').trim()
    if (tool === 'inpaint' && !said) throw new Error('Say what the painted part should become.')
    if (tool === 'inpaint' && (!mask || !fs.existsSync(mask))) throw new Error('Paint over the part to change first.')
    if (tool === 'inpaint' && !INPAINT_WAYS.some(([id]) => id === way)) throw new Error(`Way is one of ${INPAINT_WAYS.map(([id]) => id).join(', ')}.`)
    if (tool === 'upscale' && !UPSCALE_TIERS.includes(tier)) throw new Error(`Tier is one of ${UPSCALE_TIERS.join(', ')}.`)
    const can = (f) => f.edit && (tool !== 'upscale' || f.tiers.includes(tier))
    const st = await this.pick(model, can)
    if (!can(st)) throw new Error(tool === 'upscale' ? `${st.label} 没有 ${tier.toUpperCase()} 档。` : `${st.label} makes new pictures only.`)
    const fam = falFamilyOf(st.id)
    this.agreed(spend, t.label, falPicturePrice(fam, { count: 1, refs: 1, mode: 'edit' }).usd)
    const key = tool === 'removebg' ? await keyFor(image) : null
    // the painted part is measured before anything is sent, so an empty mask costs nothing
    const spot = tool === 'inpaint' ? await paintedPart(mask, image) : null
    const words = tool === 'inpaint' ? inpaintPrompt({ text: said, way }) : tool === 'relight' ? relightText({ light, direction, quality, brightness, color, details }) : tool === 'removebg' ? removeBgText(key) : upscaleText()
    const title = String(name || '').trim() || `${t.label} · ${path.basename(image).replace(/\.[^.]+$/, '')}`.slice(0, 60)
    const points = tool === 'upscale' ? st.tierPoints[tier] : st.points
    const rec = this.begin({ name: title, mode: 'tool', tool, family: `tool-${tool}`, familyLabel: t.label, model: fam.id, prompt: tool === 'inpaint' ? said : tool === 'relight' ? words : '', request: { tool, model: fam.id, ...(tool === 'inpaint' ? { way } : {}), ...(tool === 'upscale' ? { tier } : {}) }, refs: [image], ...(mask ? { mask } : {}), count: 1, seed: Number.isInteger(seed) ? seed : null, cost: { points: points ?? null, provider: 'fal' } })
    this.run(rec, (add) => this.runTool(rec, fam, { tool, image, mask, way, tier, key, spot, words }, add))
    return rec
  }
  async runTool(rec, fam, { tool, image, mask, way, tier, key, spot, words }, add) {
    const temps = []
    const temp = () => {
      const f = path.join(this.dir, `.${rec.id}_${randomUUID().slice(0, 6)}.png`)
      temps.push(f)
      return f
    }
    try {
      let send = image
      let box = null
      if (tool === 'inpaint') {
        box = inpaintBox({ ...spot.size, part: spot.part, ratios: IMAGE_ASPECTS })
        send = temp()
        await closeUp({ image, mask, size: spot.size, box, work: inpaintWork(box), way, out: send })
      }
      const [q] = falPictureRequests(fam, { mode: box?.aspect ? 'reference' : 'edit', prompt: words, aspect: box?.aspect || '1:1', count: 1, refUrls: [await this.upload(send)], seed: rec.seed })
      if (tool === 'upscale') q.input.resolution = tier
      const made = await this.ask(rec, q)
      if (!made) return []
      temps.push(...made)
      const out = this.nextFile(rec)
      if (tool === 'inpaint') await pasteBack({ image, mask, made: made[0], size: spot.size, box, out })
      else if (tool === 'removebg') {
        const colour = await keyColour(made[0], key)
        if (colour) await keyOut(made[0], out, key, colour)
        else {
          // paid for, so it's kept as it came
          await fitAspect(made[0], out, null)
          add(out)
          return ['模型没有把背景换成纯色，没能抠出透明底，先保留了它返回的图。']
        }
      } else await fitAspect(made[0], out, null)
      add(out)
      return []
    } finally {
      for (const f of temps) fs.rmSync(f, { force: true })
    }
  }

  // A mask painted in the window (a PNG data URL), saved beside the gallery for an inpaint.
  saveMask(dataUrl) {
    const m = /^data:image\/png;base64,(.+)$/.exec(String(dataUrl || ''))
    if (!m) throw new Error('That mask isn’t a PNG picture.')
    const dir = path.join(this.dir, '_masks')
    fs.mkdirSync(dir, { recursive: true })
    const file = path.join(dir, `mask_${randomUUID().slice(0, 8)}.png`)
    fs.writeFileSync(file, Buffer.from(m[1], 'base64'))
    return file
  }

  // tagged sets (a film's storyboard sketches) belong to their page and stay out of the gallery
  list = async ({ all = false } = {}) => this.all().filter((r) => all || !r.tag).map((r) => this.refresh(r))
  get = async (id) => this.refresh(this.need(id))

  async cancel(id) {
    const rec = this.need(id)
    if (!DONE.includes(rec.status)) this.saveRec(id, { status: 'cancelled', finishedAt: now(), progress: undefined })
    for (const q of rec.requests || []) this.studio.fal?.().cancel(q).catch(() => {})
    return { ...this.one(id), result: 'stopped' }
  }

  // Removes the set and its files. files: false leaves the files to the caller (Select, then Delete, sends them to the
  // Recycle Bin first: bulkdelete.js).
  async delete(id, { files = true } = {}) {
    const r = this.need(id)
    if (!DONE.includes(r.status)) await this.cancel(id)
    if (files) for (const f of r.files || []) fs.rmSync(f, { force: true })
    this.saveAll(this.all().filter((x) => x.id !== id))
    return { deleted: id }
  }

  // One picture of a finished set (the Library's Delete this picture): its file goes and the set keeps the rest.
  // The last one takes the whole set with it.
  async deleteFile(id, file) {
    const r = this.need(id)
    if (!(r.files || []).includes(file)) throw new Error('That picture isn’t in this set.')
    if (r.files.length === 1) return this.delete(id)
    if (!DONE.includes(r.status)) throw new Error('Wait for this set to finish, then delete the picture.')
    fs.rmSync(file, { force: true })
    this.saveAll(this.all().map((x) => (x.id === id ? { ...x, files: x.files.filter((f) => f !== file) } : x)))
    return { deleted: id, file }
  }
}
