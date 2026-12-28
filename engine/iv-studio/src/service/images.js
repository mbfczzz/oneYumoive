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
import { inDoubt, STILL } from './failures.js'
import { changeList, readList } from './listfile.js'
import { alive, ME } from './owner.js'
import { FAL_FAMILIES, falDownload as fetchTo, falFamilyOf, falImagesOf, falPicturePrice, falPictureRequests, orderNo } from './fal.js'
import { REFERENCE_FAMILIES, cardsFor, maxRefsFor, picturePoints, withReference } from './imagerefs.js'
import { probe } from './media.js'
import { INPAINT_WAYS, PICTURE_TOOLS, RELIGHT, TOOL_MODELS, UPSCALE_TIERS, inpaintBox, inpaintPrompt, inpaintWork, relightText, removeBgText, upscaleText } from './picturetools.js'
import { relayTools } from './relaytools.js'

const FFPROBE = ffmpegStatic.ffprobePath
const FFMPEG = ffmpegStatic.ffmpegPath
const AT_ONCE = 2 // requests of one set at the same time
const PATIENCE = 45 * 60000
const DAY = 24 * 3600000
// a finished picture is paid for: when it won't come down it is fetched again for about a quarter of an hour
const FETCH = [1500, 4000, 10000, 60000, 180000, 600000]

export const IMAGE_ASPECTS = { '1:1': 1, '16:9': 16 / 9, '9:16': 9 / 16, '4:3': 4 / 3, '3:4': 3 / 4, '3:2': 3 / 2, '2:3': 2 / 3, '21:9': 21 / 9 }
export const IMAGE_DEFAULTS = { aspect: '1:1', count: 1 }
const NO_KEY = '还没有接入模型服务，请先到设置里填写。'

const now = () => new Date().toISOString()
const slug = (s) => String(s || 'image').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'image'
const DONE = ['success', 'error', 'cancelled']
// why some of a set wasn't made: what the relay may have charged for all the same comes first
const worst = (errors) => errors.find(inDoubt) || errors[0]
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
    const priced = Object.entries(have?.points || {}).filter(([, n]) => Number.isFinite(n))
    const usual = String(f.resolution || '1k').toLowerCase()
    const [tier, points] = priced.find(([t]) => t === usual) || priced[0] || [usual, null]
    return {
      id: f.id,
      label: f.label,
      engine: 'fal',
      maker: f.maker,
      models: [f.id],
      ready,
      missing: ready ? [] : [hasKey ? `还没有开通 ${f.label}` : NO_KEY],
      edit: !!f.edit && ready && have?.refs !== 0,
      canEdit: !!f.edit,
      editNote: f.edit && have?.refs !== 0 ? null : `${f.label} 只能画新图，不能改图。`,
      // no more than the relay takes for this model, when it says
      maxRefs: Math.min(f.maxRefs, have?.refs ?? f.maxRefs),
      note: f.note,
      tips: f.tips,
      licence: '按所用模型扣减积分',
      // points a picture costs, from the relay's own price list; null when it doesn't publish one. refPoints: by how many
      // references go along, for the sizes where that changes it (imagerefs.js picturePoints)
      points,
      tier,
      tiers: have?.tiers || [],
      tierPoints: have?.points || {},
      refPoints: have?.with || {},
      price: f.price,
      editPrice: f.editPrice || null,
      editPerRef: f.editPerRef || 0,
      about: !!f.about,
      noNegative: true
    }
  }).map(withReference)
}

// A picture's width and height, null when it can't be read
const sizeOf = (file) => probe(FFPROBE, file).then((i) => (i?.width && i?.height ? { width: i.width, height: i.height } : null), () => null)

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
  all = () => readList(this.file())
  change = (fn) => changeList(this.file(), fn)
  one = (id) => this.all().find((x) => x.id === id) || null
  need(id) {
    const r = this.one(id)
    if (!r) throw new Error(`No picture set ${id}.`)
    return r
  }
  // patch: the fields that change, or what works them out from the record as it is
  saveRec(id, patch) {
    let out = null
    this.change((list) => list.map((x) => (x.id === id ? (out = { ...x, ...(typeof patch === 'function' ? patch(x) : patch) }) : x)))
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
    throw Object.assign(new Error(named ? `还没有开通 ${named.label}。请换一个图片模型，或先在模型服务后台上架。` : '还没有开通能做这一步的图片模型。请先在模型服务后台上架，再到设置里点“保存并刷新模型”。'), { code: 'no_model' })
  }
  agreed(spend, what, usd) {
    if (spend?.approved || Number(spend?.approvedUsd) + 1e-9 >= usd) return
    throw Object.assign(new Error(`${what}会扣减积分，还没有确认。请在页面上点生成，确认后再开始。`), { code: 'spend_not_approved', price: { usd } })
  }

  // Makes a set of pictures. request: { mode: generate|edit|reference, model (a picture model's id; left out: the best
  // the relay has), prompt, aspect, count 1-4, seed, refs [local picture paths], cards (what each reference is, in order:
  // a role word such as 'place', or { name, role, does }), name, tag (keeps the set out of the gallery), keepAspect (an
  // edit comes out at aspect, not its picture's shape), character (their face picture is shown to the model, or their
  // look goes in words), prompts (one picture for each, all from the same refs: a turnaround's views), spend, once }.
  // once: what the set is for (a film's place, a shot's frame). One that is still being made for it, or was made and
  // never used because the program was stopped while a film waited, is given back instead of paying again; use() says it
  // has been put to use.
  async create({ mode = 'generate', model = null, prompt = '', aspect = IMAGE_DEFAULTS.aspect, count = IMAGE_DEFAULTS.count, seed = null, refs = [], cards = null, name, tag = null, keepAspect = false, spend = null, character = null, projectId = null, prompts = null, once = null } = {}) {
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
    const had = once && this.all().find((r) => r.once === once && !r.used && r.model === fam.id && r.prompt === text && r.aspect === aspect && String(r.refs) === String(refs) && !['error', 'cancelled'].includes(this.refresh(r).status))
    if (had) return this.one(had.id)
    // the last one made for this may have been charged for although it failed: not bought again until the person, having
    // checked, takes that one out of Images
    const last = once && this.all().find((r) => r.once === once)
    if (last && inDoubt(last.error)) throw new Error(`${last.error.replace(/[。\s]*$/, '。')}核对过以后，到“图片”里删掉“${last.name}”，就能重新画。`)
    const each = picturePoints(st, { refs: refs.length })
    const rec = this.begin({ name: title, mode, family: fam.id, familyLabel: fam.label, model: fam.id, prompt: text, aspect, count: n, seed: Number.isInteger(seed) ? seed : null, refs, ...(kept.some(Boolean) ? { cards: kept } : {}), ...(tag ? { tag } : {}), ...(keepAspect && mode === 'edit' ? { keepAspect: true } : {}), ...(prompts ? { prompts } : {}), ...(who ? { character: who.id, characterNote } : {}), ...(projectId ? { projectId } : {}), ...(once ? { once } : {}), cost: { points: each == null ? null : Math.round(each * n * 100) / 100, provider: 'fal' } })
    this.run(rec, (add) => this.makeSet(rec, fam, add))
    return rec
  }
  // A record for a set this process is making (owner); another process sees it through images.json. booked: every request
  // is written down in it before it goes out, so what isn't there was never asked for.
  begin(fields) {
    const rec = { id: randomUUID().slice(0, 8), engine: 'fal', width: null, height: null, refs: [], ...fields, owner: ME, booked: true, status: 'running', progress: { value: 0, max: fields.count }, files: [], requests: [], createdAt: now() }
    this.change((list) => [rec, ...list])
    return rec
  }
  // The one picture of a set made for something, once it's done; throws why there is none. It is in use from then on.
  async result(id) {
    const rec = await this.settled(id)
    if (!rec.files?.length) throw new Error(rec.error || '图片模型没有交回画面。')
    this.use(id)
    return rec.files[0]
  }
  use = (id) => this.saveRec(id, { used: true })
  // Stop was pressed (or it is gone): nothing more is asked for. What the relay has been given it makes and charges for all
  // the same, so that is watched to its end and kept.
  stopped(id) {
    const rec = this.one(id)
    return !rec || rec.status === 'cancelled' || !!rec.halted
  }
  // work(add): does the making, calls add(path) for each finished picture in images/, returns the errors it met.
  async run(rec, work) {
    const errors = []
    const add = (file) => this.saveRec(rec.id, (cur) => ({ files: [...(cur.files || []), file].sort(), progress: { value: Math.min(rec.count, (cur.files?.length || 0) + 1), max: rec.count } }))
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
    if (!files.length) finish.error = worst(errors) || '模型服务没有返回图片。'
    // a one-step tool keeps its one result, so what went wrong is said as it is; in a set it's how many are missing
    else if (errors.length) finish.note = rec.mode === 'tool' ? errors[0] : `有 ${errors.length} 张没有做成：${worst(errors)}`
    else if (cur.halted && files.length < rec.count) finish.note = `按了停止，剩下的 ${rec.count - files.length} 张没有画，也没有扣积分。`
    // stopped before anything was asked for
    if (cur.halted && !files.length && !errors.length) Object.assign(finish, { status: 'cancelled', error: undefined })
    this.saveRec(rec.id, { ...finish, progress: undefined })
  }
  nextFile(rec, no = null) {
    fs.mkdirSync(this.dir, { recursive: true })
    if (no) return path.join(this.dir, `${slug(rec.name)}_${rec.id}_${no}.png`)
    // never over a picture that's already there (a set taken up again after a restart has some)
    let k = ((this.counts ||= new Map()).get(rec.id) || 0) + 1
    while (fs.existsSync(path.join(this.dir, `${slug(rec.name)}_${rec.id}_${k}.png`))) k++
    this.counts.set(rec.id, k)
    return path.join(this.dir, `${slug(rec.name)}_${rec.id}_${k}.png`)
  }
  // One request: written down under an order number of its own, then handed over, then watched to its end. Returns the
  // pictures' local files (temporary ones), or null when stopped.
  async ask(rec, q) {
    const req = { order: orderNo(), endpoint: q.endpoint, input: q.input, pictures: q.pictures || 1, ...(q.no ? { no: q.no } : {}) }
    if (this.stopped(rec.id)) return null
    this.saveRec(rec.id, (cur) => ({ requests: [...(cur.requests || []), req] }))
    return this.hand(rec, req)
  }
  // Handed over; after a restart in between, once more under the same number, which gives back the same order.
  async hand(rec, req) {
    const note = (found) => this.saveRec(rec.id, (cur) => ({ requests: (cur.requests || []).map((q) => (q.order === req.order ? { ...q, ...found, input: undefined } : q)) }))
    // nobody is kept waiting here, so while the site can't be reached (it is being restarted, say) it is asked for minutes
    const sent = await this.studio.fal().submit(req.endpoint, req.input, { order: req.order, waits: [1000, 4000, 15000, 30000, 60000, 120000] }).catch((err) => {
      note({ done: true, error: err.message })
      throw err
    })
    note(sent)
    return this.watch(rec, sent)
  }
  // out.id is the request (taken() notes that its pictures are safely here), out.missed why some of its pictures weren't made
  async watch(rec, sent) {
    const fal = this.studio.fal()
    let s = { status: 'queued' }
    const t0 = Date.now()
    while (!['completed', 'failed'].includes(s.status)) {
      if (!this.one(rec.id)) return null
      if (Date.now() - t0 > PATIENCE) throw new Error(`模型服务超过 ${PATIENCE / 60000} 分钟没有完成。这一单还在它那里，请先到模型服务后台查看，再决定要不要重做。`)
      await new Promise((r) => setTimeout(r, 2500))
      // looks that got no answer aren't the end of a paid picture: the site may be starting again
      s = await fal.status(sent).catch((err) => (err.code === 'offline' ? { status: 'in_progress' } : Promise.reject(err)))
    }
    if (s.status === 'failed') throw new Error(s.error || '模型服务没有做出来。')
    const urls = falImagesOf(s.result)
    if (!urls.length) throw new Error('模型服务做完了，但没有返回图片。')
    fs.mkdirSync(this.dir, { recursive: true })
    const out = []
    for (const u of urls) {
      const tmp = path.join(this.dir, `.${rec.id}_${randomUUID().slice(0, 6)}.part.${(/\.(png|jpe?g|webp)(\?|$)/i.exec(u)?.[1] || 'png').toLowerCase()}`)
      await fetchTo(u, tmp, { waits: FETCH }).catch((err) => {
        for (const f of out) fs.rmSync(f, { force: true })
        throw new Error(`已经画好了，但图片一直取不回来（${err.message.replace(/。$/, '')}）。积分已经花了，请先到模型服务后台查看这一单，图片可能还在那里。`)
      })
      out.push(tmp)
    }
    return Object.assign(out, { id: sent.requestId, missed: Array.isArray(s.result.missed) ? s.result.missed : [] })
  }
  taken(rec, id) {
    this.saveRec(rec.id, (cur) => ({ requests: (cur.requests || []).map((q) => (q.requestId === id ? { ...q, done: true } : q)) }))
  }
  // A request's pictures into the set, in the set's shape.
  async keep(rec, made, no, add) {
    // the set was deleted meanwhile: nobody is left to see them
    if (!this.one(rec.id)) return made.forEach((f) => fs.rmSync(f, { force: true }))
    const shaped = rec.mode === 'generate' || rec.mode === 'reference' || (rec.mode === 'edit' && rec.keepAspect)
    for (const tmp of made) {
      const file = this.nextFile(rec, no)
      await fitAspect(tmp, file, shaped ? rec.aspect : null)
      fs.rmSync(tmp, { force: true })
      add(file)
    }
    this.taken(rec, made.id)
  }
  // The rest of a set whose program closed while it was being made (the site was restarted): what the relay had been given
  // is watched to its end, so a paid picture isn't lost, and one that was on its way out goes again under its own number,
  // unless that's long ago. What hadn't got that far is counted as not made.
  async takeUp(rec, add) {
    const errors = []
    const asked = rec.requests.reduce((n, q) => n + (q.pictures || rec.count), 0)
    const late = Date.now() - Date.parse(rec.createdAt) > DAY
    await Promise.all(
      rec.requests.map(async (q) => {
        if (q.done) return q.error && errors.push(q.error)
        try {
          if (!q.requestId && late) throw new Error('提交的时候服务停了，隔了一天多才恢复，说不准模型服务有没有收单。请先到模型服务后台查看，再决定要不要重做。')
          const made = await (q.requestId ? this.watch(rec, q) : this.hand(rec, q))
          if (!made) return
          await this.keep(rec, made, q.no || null, add)
          errors.push(...made.missed)
          if (rec.mode === 'tool' && ['inpaint', 'removebg'].includes(rec.tool)) errors.push('制作中途服务重启过，这是模型服务返回的原图，没有再做后面的处理。')
        } catch (err) {
          errors.push(err.message)
        }
      })
    )
    if (!rec.halted) for (let i = asked; i < rec.count; i++) errors.push('服务重启时还没有交出去，没有扣费。')
    return errors
  }
  async makeSet(rec, fam, add) {
    const refUrls = []
    for (const r of rec.refs) refUrls.push(await this.studio.fal().upload(r))
    // an edit follows its picture's shape, unless it's kept to the shape asked for
    const shaped = rec.mode !== 'edit' || rec.keepAspect
    const ask = { mode: rec.mode === 'edit' && shaped ? 'reference' : rec.mode, aspect: rec.aspect, refUrls, seed: rec.seed, from: shaped ? null : await sizeOf(rec.refs[0]) }
    const reqs = rec.prompts ? rec.prompts.flatMap((prompt, i) => falPictureRequests(fam, { ...ask, prompt, count: 1 }).map((q) => ({ ...q, no: i + 1 }))) : falPictureRequests(fam, { ...ask, prompt: rec.prompt, count: rec.count })
    const errors = []
    let next = 0
    const worker = async () => {
      while (next < reqs.length && !this.stopped(rec.id)) {
        const q = reqs[next++]
        try {
          const made = await this.ask(rec, q)
          if (!made) continue
          await this.keep(rec, made, q.no || null, add)
          errors.push(...made.missed)
        } catch (err) {
          errors.push(err.message)
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(AT_ONCE, reqs.length) }, worker))
    return errors
  }

  // A set as it is now. One whose process closed before it finished is taken up again from what the relay was given; one
  // that hadn't been handed over keeps what it had made.
  refresh(rec) {
    if (DONE.includes(rec.status) || alive(rec.owner)) return rec
    // records from before requests were ticked off (their owner is only a number): which pictures are here can't be told
    if ((rec.requests || []).some((q) => !q.done) && !(typeof rec.owner === 'number' && rec.files?.length)) {
      const cur = this.saveRec(rec.id, { owner: ME })
      this.run(cur, (add) => this.takeUp(cur, add))
      return cur
    }
    const why = worst((rec.requests || []).map((q) => q.error).filter(Boolean)) || (rec.booked && !rec.requests?.length ? '服务重启时这一次还没有交出去，没有扣费，重新生成就好。' : '还没做完程序就关闭了。请先到模型服务查看这次有没有扣费，再决定要不要重做。')
    return this.saveRec(rec.id, rec.files?.length ? { status: 'success', finishedAt: now(), note: '还没全部画完服务就重启了，这里是已经画好的。', progress: undefined } : { status: 'error', error: why, finishedAt: now(), progress: undefined })
  }

  // Whether the relay is still drawing for this page (the tag its sets carry)
  going = (tag) => this.all().some((r) => r.tag === tag && !DONE.includes(this.refresh(r).status))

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
    this.change((list) => [record, ...list])
    return record
  }

  // ---------- Tools: one-step fixes for a picture (picturetools.js) ----------
  // Which tools the relay's models can do now, and what each would cost.
  async toolsStatus() {
    const { families } = await this.status()
    const editors = TOOL_MODELS.map((id) => families.find((f) => f.id === id)).filter((f) => f?.ready && f.edit)
    const bigger = editors.filter((f) => UPSCALE_TIERS.some((t) => f.tiers.includes(t)))
    const none = this.studio.falKey?.() ? '还没有开通能改图的模型。请先上架 Nano Banana 3、Seedream 5.5 或 GPT Image 2.6，再到设置里点“保存并刷新模型”。' : NO_KEY
    return {
      tools: PICTURE_TOOLS.map((t) => {
        const can = t.id === 'upscale' ? bigger : editors
        return { ...t, ready: can.length > 0, models: can.map((f) => f.id), note: can.length ? null : t.id === 'upscale' && editors.length ? '能改图的模型都没有 2K 或 4K 档。' : none }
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
    const points = picturePoints(st, { refs: 1, tier: tool === 'upscale' ? tier : null })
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
      const [q] = falPictureRequests(fam, { mode: box?.aspect ? 'reference' : 'edit', prompt: words, aspect: box?.aspect || '1:1', count: 1, refUrls: [await this.studio.fal().upload(send)], seed: rec.seed, from: await sizeOf(send) })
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

  // tagged sets (a film's storyboard sketches) belong to their page and stay out of the gallery, except one that has to be
  // looked into and taken off by hand (create); one that a restart cut short is taken up all the same
  list = async ({ all = false } = {}) => this.all().map((r) => this.refresh(r)).filter((r) => all || !r.tag || (r.once && r.status === 'error' && inDoubt(r.error)))
  get = async (id) => this.refresh(this.need(id))

  // Nothing more is asked for. going: how many pictures the relay is making already; they come in when they are done.
  async cancel(id) {
    const rec = this.need(id)
    if (DONE.includes(rec.status)) return { ...rec, going: 0 }
    const going = (rec.requests || []).filter((q) => !q.done).reduce((n, q) => n + (q.pictures || 1), 0)
    this.saveRec(id, going ? { halted: true } : { status: 'cancelled', finishedAt: now(), progress: undefined })
    return { ...this.one(id), going, ...(going ? { say: `有 ${going} 张已经交给模型服务，停不下来，也会照样扣积分，画好了会自己放进来。没交出去的不再画了。` } : {}) }
  }

  // Removes the set and its files. files: false leaves the files to the caller (Select, then Delete, sends them to the
  // Recycle Bin first: bulkdelete.js).
  async delete(id, { files = true } = {}) {
    const r = this.need(id)
    if (!DONE.includes(this.refresh(r).status)) throw new Error(STILL)
    if (files) for (const f of r.files || []) fs.rmSync(f, { force: true })
    this.change((list) => list.filter((x) => x.id !== id))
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
    this.saveRec(id, (cur) => ({ files: cur.files.filter((f) => f !== file) }))
    return { deleted: id, file }
  }
}
