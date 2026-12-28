// A website made into a short film. The site is captured (sitecapture.js: its screens, logo, pictures, words and
// colours); the text model writes a storyboard from what is really on it; the person changes and approves it; the relay
// makes the filmed shots, the pictures, the music and the spoken lines; and the film is cut here on the music's beat
// (sizzlecut.js) as an edit: the site's own screens with camera moves, titles in its own colours, its logo at the end.
//   sizzle/<id>/sizzle.json  the project; site/ the capture; cut/ the drawn pieces
// Nothing is made before the storyboard is approved, and what costs points only with the spend agreed in the window.
// Words on screen are the site's own: anything that isn't is shown as a warning (claimsOutside), never hidden.
import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { writeWhole } from './listfile.js'
import { claimsOutside } from './adbrief.js'
import { FORMATS } from './edits.js'
import { alive, ME } from './owner.js'
import { inDoubt, needsYes, STILL } from './failures.js'
import { noDashes } from './seedlint.js'
import { captureSite } from './sitecapture.js'
import { balance, END_CARD, mainCta, palette, timeScenes, titleSize } from './sizzlecut.js'
import { applyOps } from './timeline.js'
import { askWriter, jpegOf, writerSees } from './writer.js'

export const SIZZLE_FORMATS = { '16:9': '1080p', '9:16': 'vertical', '1:1': 'square' }
export const SCENE_KINDS = ['h3', 'image', 'screen', 'title']
export const SIZZLE_SECONDS = [15, 25, 40, 60]
const KIND_NAME = { h3: '实拍镜头', image: '画面', screen: '网站画面', title: '字幕' }
const FPS = 30
const FILM = [4, 15]
const DONE = ['success', 'error', 'cancelled']

const readJson = (file, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
}
const now = () => new Date().toISOString()
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const words = (t, n = 600) => String(t ?? '').replace(/\s+/g, ' ').trim().slice(0, n)
const host = (url) => new URL(url).hostname.replace(/^www\./, '')
const voiceKey = (id) => `voice:${id}`
const siteWords = (s) => [s.name, s.site.title, s.site.description, ...s.site.headings, ...s.site.ctas, ...s.site.paragraphs, s.ask?.idea].filter(Boolean).join(' ')

const PLAN_RULES = `你为一个真实的网站写一支宣传片的分镜。画面由四种镜头组成，按顺序播放：
- screen：网站自己的截图，慢慢推近。capture 填给你的截图名字。这是产品本来的样子，至少用两张。
- h3：视频模型拍的实景镜头，4 到 15 秒。prompt 用一段话写清楚谁、在哪、做什么、光线和镜头运动，贴合网站的行业和气质；画面里不能有任何文字和界面。
- image：图片模型画的画面，prompt 写清楚内容、光线和色调，画面里不能有文字。
- title：黑场或底色上的一句大字，text 不超过 16 个汉字或 8 个英文单词。
规则：
- 字幕和旁白只用网站上真有的说法，可以缩短，不能编造数字、价格、奖项、保证、好评和限时优惠。
- 字幕和旁白的语言跟网站正文一致；prompt 用中文写。
- 第一个镜头要抓人，中间讲清楚它是什么、能做什么，最后一个镜头收住。片尾的标志、按钮文字和网址会自动加上，不要写进分镜。
- 每个镜头 1.5 到 5 秒（h3 除外）。text 也可以加在 screen、h3、image 上，做一行小字幕，不需要就留空。
- music 用一句话写配乐：风格、情绪、乐器、快慢，不要人声。`
const PLAN_SCHEMA = {
  type: 'object',
  properties: {
    scenes: {
      type: 'array',
      minItems: 3,
      items: {
        type: 'object',
        properties: { kind: { type: 'string', enum: SCENE_KINDS }, seconds: { type: 'number' }, prompt: { type: 'string' }, capture: { type: 'string' }, text: { type: 'string' }, voice: { type: 'string' } },
        required: ['kind', 'seconds']
      }
    },
    music: { type: 'string' }
  },
  required: ['scenes', 'music']
}

export class Sizzles {
  // images, music, voices, reels, shinobi: the app's own. onLog(line): what is happening right now.
  constructor({ dataDir, studio, images, music, voices, edits, reels, shinobi, browser, onLog }) {
    this.dir = path.join(dataDir, 'sizzle')
    Object.assign(this, { studio, images, music, voices, edits, reels, shinobi, browser })
    this.onLog = onLog || (() => {})
  }

  folder = (id, ...rest) => path.join(this.dir, String(id).replace(/[^\w-]/g, ''), ...rest)
  file = (id) => this.folder(id, 'sizzle.json')
  get(id) {
    const s = readJson(this.file(id), null)
    if (!s) throw new Error(`No sizzle ${id}`)
    return s
  }
  write(s) {
    s.updatedAt = now()
    return writeWhole(this.file(s.id), s)
  }
  // one piece brought up to date, unless it was taken off or started again meanwhile
  put(id, key, piece) {
    const s = this.get(id)
    if (s.assets[key]?.ref !== piece.ref) return
    s.assets[key] = piece
    this.write(s)
  }
  list() {
    if (!fs.existsSync(this.dir)) return []
    return fs
      .readdirSync(this.dir)
      .map((id) => readJson(path.join(this.dir, id, 'sizzle.json'), null))
      .filter(Boolean)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((s) => ({ id: s.id, name: s.name, url: s.url, format: s.format, status: this.statusOf(s), scenes: s.plan?.scenes.length || 0, cover: this.capture(s, 'hero'), editId: s.editId, updatedAt: s.updatedAt }))
  }
  async remove(id) {
    if (fs.existsSync(this.file(id)) && this.statusOf(await this.refresh(id)) === 'rendering') throw new Error(STILL)
    fs.rmSync(this.folder(id), { recursive: true, force: true })
    return true
  }
  capture = (s, name) => s.site.captures.find((c) => c.name === name)?.file || s.site.images[Number(String(name).split('-')[1]) - 1]?.file || null
  captures = (s) => [...s.site.captures.filter((c) => c.name !== 'logo').map((c) => ({ name: c.name, what: c.what, file: c.file })), ...s.site.images.map((im, k) => ({ name: `image-${k + 1}`, what: im.alt || '', file: im.file }))]

  // ---------- 1 the site ----------
  async create({ url, name, format = '16:9' } = {}) {
    if (!SIZZLE_FORMATS[format]) throw new Error('画幅只能是 16:9、9:16 或 1:1。')
    if (!String(url || '').trim()) throw new Error('先填网址。')
    const id = randomUUID().slice(0, 8)
    try {
      const site = await captureSite({ url: String(url).trim(), browser: this.browser(), outDir: this.folder(id, 'site'), onLog: this.onLog })
      return this.write({ id, name: words(name, 60) || words(site.siteName, 60) || words(String(site.title || '').split(/\s*[|–—_·]\s*|\s+-\s+/)[0], 40) || host(site.url), url: site.url, format, createdAt: now(), site, ask: null, plan: null, approvedAt: null, assets: {}, editId: null })
    } catch (err) {
      fs.rmSync(this.folder(id), { recursive: true, force: true })
      throw err
    }
  }

  // ---------- 2 the storyboard ----------
  // ask: { idea, seconds, voiceId (null: nobody speaks) }. The text model sees the screens when it can.
  async writePlan(id, { idea = '', seconds = 25, voiceId = null } = {}) {
    let s = this.get(id)
    if (this.statusOf(s) === 'rendering') throw new Error('素材还在制作，等它做完再改分镜。')
    const target = clamp(Number(seconds) || 25, 10, 90)
    if (voiceId) this.voices.get(voiceId)
    s.ask = { idea: words(idea, 1000), seconds: target, voiceId: voiceId || null }
    this.write(s)
    this.onLog('正在写分镜…')
    const { site } = s
    const caps = this.captures(s)
    const user = [
      `网站：${site.url}`,
      `标题：${site.title}`,
      site.description && `简介：${site.description}`,
      `页面上的大字：${site.headings.slice(0, 20).join(' / ')}`,
      site.ctas.length && `按钮：${site.ctas.slice(0, 10).join(' / ')}`,
      site.paragraphs.length && `正文：${site.paragraphs.slice(0, 10).join('\n')}`,
      `主要颜色：${site.colors.join('、')}`,
      `可以用的截图：\n${caps.map((c) => `- ${c.name}${c.what ? `：${c.what}` : ''}`).join('\n')}`,
      s.ask.idea && `用户的要求（优先照做）：${s.ask.idea}`,
      `画幅 ${s.format}，所有镜头加起来约 ${target - END_CARD} 秒，实景镜头最多 ${Math.max(1, Math.round(target / 12))} 个。`,
      voiceId ? '要有旁白：在需要说话的镜头写 voice，一句 30 个字以内，念得完。' : '没有旁白，voice 一律留空。'
    ].filter(Boolean).join('\n')
    const pics = writerSees() ? await Promise.all([...caps.filter((c) => /^(hero|screen-|mobile)/.test(c.name)).slice(0, 6)].map(async (c) => ({ name: c.name, data: await jpegOf({ file: c.file }) }))).catch(() => []) : []
    const seen = pics.length ? `\n附图依次是：${pics.map((p) => p.name).join('、')}。` : ''
    const out = await askWriter({ system: PLAN_RULES, user: user + seen, schema: PLAN_SCHEMA, temperature: 0.6, images: pics, salvage: true })
    s = this.get(id)
    return this.savePlan(id, { scenes: this.fitScenes(s, out.scenes, voiceId), music: { caption: words(out.music) || '现代、干净的电子配乐，中速，有推进感，结尾收住' } })
  }
  // A written storyboard made to fit: a capture that isn't there becomes the next real one, an empty scene goes.
  fitScenes(s, scenes, voiceId) {
    const caps = this.captures(s)
    const taken = new Set((Array.isArray(scenes) ? scenes : []).map((x) => x?.capture))
    const spare = caps.filter((c) => !taken.has(c.name) && c.name !== 'mobile')
    let next = 0
    return (Array.isArray(scenes) ? scenes : [])
      .map((x) => {
        const kind = SCENE_KINDS.includes(x?.kind) ? x.kind : x?.capture ? 'screen' : 'title'
        const sc = { kind, seconds: Number(x?.seconds) || 3, prompt: noDashes(words(x?.prompt, 2000)), capture: x?.capture, text: noDashes(words(x?.text, 80)), voice: voiceId ? noDashes(words(x?.voice, 200)) : '' }
        if (kind === 'screen' && !caps.some((c) => c.name === sc.capture)) sc.capture = (spare[next++] || caps[next % caps.length]).name
        sc.seconds = kind === 'h3' ? clamp(Math.round(sc.seconds), ...FILM) : clamp(sc.seconds, 1.2, 8)
        return sc
      })
      .filter((x) => (x.kind === 'title' ? x.text : x.kind === 'screen' || x.prompt))
      .slice(0, 24)
  }
  // plan: { scenes: [{ id?, kind, seconds, prompt?, capture?, text?, voice? }], music: { caption } }. Saving asks for the
  // OK again; a scene that is made the same way keeps its piece.
  savePlan(id, plan) {
    const s = this.get(id)
    if (this.statusOf(s) === 'rendering') throw new Error('素材还在制作，等它做完再改分镜。')
    const caps = this.captures(s).map((c) => c.name)
    const used = new Set()
    const scenes = (plan?.scenes || []).map((sc, k) => {
      const at = `第 ${k + 1} 个镜头`
      const { kind } = sc
      if (!SCENE_KINDS.includes(kind)) throw new Error(`${at}：类型只能是 ${SCENE_KINDS.join('、')}。`)
      const seconds = kind === 'h3' ? Math.round(Number(sc.seconds)) : Math.round(Number(sc.seconds) * 10) / 10
      if (kind === 'h3' && !(seconds >= FILM[0] && seconds <= FILM[1])) throw new Error(`${at}：实拍镜头是 ${FILM[0]} 到 ${FILM[1]} 秒。`)
      if (!(seconds >= 1 && seconds <= 15)) throw new Error(`${at}：时长是 1 到 15 秒。`)
      const prompt = words(sc.prompt, 2000) || null
      const text = words(sc.text, 120) || null
      if ((kind === 'h3' || kind === 'image') && !prompt) throw new Error(`${at}：要写清楚画面。`)
      if (kind === 'screen' && !caps.includes(sc.capture)) throw new Error(`${at}：截图只能是 ${caps.join('、')}。`)
      if (kind === 'title' && !text) throw new Error(`${at}：要写上字幕的字。`)
      let sid = sc.id && !used.has(sc.id) ? sc.id : ''
      if (!sid) sid = `s${randomUUID().slice(0, 6)}`
      used.add(sid)
      return { id: sid, kind, seconds, prompt: kind === 'h3' || kind === 'image' ? prompt : null, capture: kind === 'screen' ? sc.capture : null, text, voice: words(sc.voice, 300) || null }
    })
    if (scenes.length < 2) throw new Error('分镜至少要有两个镜头。')
    const total = scenes.reduce((n, x) => n + x.seconds, 0)
    if (total > 170) throw new Error('全片最长 3 分钟，请删掉几个镜头。')
    const caption = words(plan.music?.caption || plan.music, 600)
    if (!caption) throw new Error('写一句想要的配乐。')
    const voiceId = plan.voiceId !== undefined ? plan.voiceId : s.ask?.voiceId || s.plan?.voiceId || null
    if (voiceId) this.voices.get(voiceId)
    if (scenes.some((x) => x.voice) && !voiceId) throw new Error('有旁白的话，先选一个声音。')
    s.plan = { scenes, music: { caption }, voiceId: voiceId || null, seconds: Math.round((total + END_CARD) * 10) / 10 }
    const wanted = this.pieces(s)
    for (const key of Object.keys(s.assets)) if (wanted.get(key)?.made !== s.assets[key].made) delete s.assets[key]
    // the music is kept through small changes; a film clearly longer than it gets a new one
    if (s.assets.music?.seconds < s.plan.seconds - 4) delete s.assets.music
    s.approvedAt = null
    return this.write(s)
  }
  approve(id) {
    const s = this.get(id)
    if (!s.plan) throw new Error('先写分镜。')
    s.approvedAt = now()
    return this.write(s)
  }

  // ---------- 3 the pieces ----------
  // Everything the storyboard needs made: key -> { type, made (what it is made from), ... }
  pieces(s) {
    const out = new Map()
    const add = (key, type, from) => out.set(key, { type, ...from, made: createHash('sha1').update(JSON.stringify([type, from])).digest('hex').slice(0, 12) })
    for (const sc of s.plan?.scenes || []) {
      if (sc.kind === 'h3') add(sc.id, 'shot', { prompt: sc.prompt, seconds: sc.seconds })
      if (sc.kind === 'image') add(sc.id, 'image', { prompt: sc.prompt })
      if (sc.voice) add(voiceKey(sc.id), 'voice', { text: sc.voice, voiceId: s.plan.voiceId })
    }
    if (s.plan) {
      add('music', 'music', { caption: s.plan.music.caption })
      out.get('music').seconds = clamp(Math.ceil((s.plan.seconds + 4) / 5) * 5, 10, 180)
    }
    return out
  }
  missing = (s) => [...this.pieces(s)].filter(([key]) => !s.assets[key] || ['error', 'cancelled'].includes(s.assets[key].status))
  // what the next making makes: not a piece the relay may have charged for although it failed; that one is taken off first
  todo = (s) => this.missing(s).filter(([key]) => !inDoubt(s.assets[key]?.error))
  statusOf(s) {
    if (!s.plan || !s.approvedAt) return 'planning'
    if (Object.values(s.assets).some((a) => !DONE.includes(a.status))) return 'rendering'
    if (this.missing(s).length) return 'approved'
    return s.editId ? 'editing' : 'ready'
  }
  // Starts every piece that isn't there or failed. model: the picture model; spend: agreed in the window.
  // One that can't start says why on its own row and the rest go on.
  async makeAssets(id, { model = null, spend = null } = {}) {
    const s = this.get(id)
    if (!s.approvedAt) throw new Error('先确认分镜，再开始制作。')
    needsYes(spend)
    const todo = this.todo(s)
    if (todo.some(([, p]) => p.type === 'image') && !model) throw new Error('先选一个图片模型。')
    for (const [key, p] of todo) s.assets[key] = { type: p.type, made: p.made, ref: randomUUID().slice(0, 8), status: 'queued', owner: ME }
    this.write(s)
    const refs = new Map(todo.map(([key]) => [key, s.assets[key].ref]))
    const go = async ([key, p]) => {
      const base = { type: p.type, made: p.made, ref: refs.get(key) }
      try {
        if (p.type === 'voice') {
          this.put(id, key, { ...base, status: 'running', owner: ME })
          const line = await this.voices.speak({ voiceId: p.voiceId, text: p.text, spend })
          this.put(id, key, { ...base, status: 'success', file: line.file, seconds: line.duration })
        } else if (p.type === 'music') {
          const song = await this.music.create({ name: `${s.name} 宣传片配乐`, caption: p.caption, instrumental: true, seconds: p.seconds, spend })
          this.put(id, key, { ...base, status: 'running', songId: song.id })
        } else if (p.type === 'image') {
          const set = await this.images.create({ mode: 'generate', model, prompt: p.prompt, aspect: s.format, count: 1, name: `${s.name} · 宣传片画面`, tag: `sizzle:${id}`, spend })
          this.put(id, key, { ...base, status: 'running', imageId: set.id })
        } else {
          // noted before it goes out, so a restart in between doesn't lose sight of it
          await this.studio.generatePreviews({ mode: 'text', prompt: p.prompt, character: 'none', aspect: s.format, seconds: p.seconds, previews: 1, audio: false, spend, projectName: `宣传片 · ${s.name}`, onJob: (job) => this.put(id, key, { ...base, status: 'running', jobId: job.id }) })
        }
      } catch (err) {
        this.put(id, key, { ...base, status: 'error', error: err.message, ...(err.job ? { jobId: err.job.id } : {}) })
      }
    }
    // the spoken lines take as long as they take: they carry on after this answers
    const lines = todo.filter(([, p]) => p.type === 'voice')
    void (async () => {
      for (const x of lines) await go(x)
    })()
    for (const x of todo.filter(([, p]) => p.type !== 'voice')) await go(x)
    return this.get(id)
  }
  // One piece taken off, so the next making makes it again.
  redo(id, key) {
    const s = this.get(id)
    if (s.assets[key] && !DONE.includes(s.assets[key].status)) throw new Error('这一件还在制作。')
    delete s.assets[key]
    return this.write(s)
  }
  async refresh(id) {
    const s = this.get(id)
    for (const [key, a] of Object.entries(s.assets)) {
      if (DONE.includes(a.status)) continue
      const next = await this.look(a).catch((err) => (/^No (song|picture set) /.test(err.message) ? { ...a, status: 'error', error: '这一件的记录已经删掉了。' } : null))
      if (next) this.put(id, key, next)
    }
    return this.get(id)
  }
  async look(a) {
    if (a.songId) {
      const song = await this.music.get(a.songId)
      return song.status === 'success' ? { ...a, status: 'success', file: song.file, seconds: song.duration } : DONE.includes(song.status) ? { ...a, status: 'error', error: song.error || '配乐没有做成。' } : null
    }
    if (a.imageId) {
      const set = await this.images.get(a.imageId)
      return set.status === 'success' ? { ...a, status: 'success', file: set.files[0] } : DONE.includes(set.status) ? { ...a, status: 'error', error: set.error || '画面没有做成。' } : null
    }
    if (a.jobId) {
      const j = await this.studio.followJob(a.jobId)
      if (!DONE.includes(j?.status)) return null
      const out = j.status === 'success' && (j.outputs || []).find((o) => o.kind === 'preview')
      return out ? { ...a, status: 'success', file: await this.studio.localCopy(out) } : { ...a, status: 'error', error: j.error || '这一条没有交回视频。' }
    }
    // started by a program that has closed since
    return a.owner && !alive(a.owner) ? { ...a, status: 'error', error: '还没做完程序就关闭了，请先到模型服务看这次有没有扣费，再决定要不要重做。' } : null
  }

  // ---------- 4 the cut ----------
  async firstCut(id) {
    const s = await this.refresh(id)
    const at = this.statusOf(s)
    if (!['ready', 'editing'].includes(at)) throw new Error(at === 'rendering' ? '素材还没做完。' : '还有素材没有做好。')
    const format = SIZZLE_FORMATS[s.format]
    const k = Math.min(1, 1080 / Math.min(FORMATS[format].width, FORMATS[format].height))
    const size = { width: Math.round((FORMATS[format].width * k) / 2) * 2, height: Math.round((FORMATS[format].height * k) / 2) * 2 }
    const music = s.assets.music
    this.onLog('正在找配乐的节拍…')
    const beat = await this.reels.beatsOf(music.file).catch(() => null)
    const end = await this.soundEnd(music.file, beat?.duration || music.seconds)
    const spoken = (sc) => (sc.voice ? s.assets[voiceKey(sc.id)].seconds : null)
    const times = timeScenes({ scenes: s.plan.scenes.map((sc) => ({ ...sc, spoken: spoken(sc) })), music: { end }, beats: beat?.strength >= 0.3 ? beat.beats : [] })
    const total = times.at(-1).start + times.at(-1).seconds
    const pal = palette(s.site.colors)
    const logo = this.capture(s, 'logo')
    const back = logo ? await this.cornerOf(logo) : null
    const last = palette(s.site.colors, back)
    const dir = this.folder(id, 'cut', randomUUID().slice(0, 6))
    fs.mkdirSync(dir, { recursive: true })
    const e = this.edits.create(`${s.name} · 宣传片`)
    e.settings = { ...e.settings, format, fps: FPS, loudness: 'web' }
    const media = {}
    const ops = []
    const place = async (file, track, start, seconds, more = {}) => {
      const m = await this.edits.addMedia(file, { type: 'sizzle', sizzleId: id })
      media[m.id] = m
      ops.push({ op: 'add_clip', media: m.id, track, start, in: 0, out: Math.min(seconds, m.duration || seconds), ...more })
    }
    const title = (content, start, duration, more) => ops.push({ op: 'add_title', content, start, duration, fadeIn: 0.12, fadeOut: 0.15, ...more })
    let screens = 0
    for (const [n, sc] of s.plan.scenes.entries()) {
      const t = times[n]
      this.onLog(`正在剪第 ${n + 1} / ${s.plan.scenes.length} 个镜头…`)
      const out = path.join(dir, `${String(n + 1).padStart(2, '0')}.mp4`)
      if (sc.kind === 'title') await this.drawColor(out, pal.bg, t.seconds, size)
      else if (sc.kind === 'h3') await this.drawShot(out, s.assets[sc.id].file, t.seconds, size)
      else await this.drawStill(out, sc.kind === 'screen' ? this.capture(s, sc.capture) : s.assets[sc.id].file, t.seconds, size, { bg: pal.bg, slide: sc.kind === 'screen' && n > 0 ? (screens++ % 2 ? -1 : 1) : 0, push: sc.kind === 'screen' ? 0.035 : 0.07 })
      await place(out, 'V1', t.start, t.seconds, { muted: true })
      if (sc.kind === 'title') title(balance(sc.text), t.start, t.seconds, { size: titleSize(balance(sc.text), size), position: 'center', color: n % 2 && pal.accent !== pal.ink ? pal.accent : pal.ink })
      else if (sc.text) title(s.format === '16:9' ? sc.text : balance(sc.text), t.start + 0.25, Math.max(0.8, t.seconds - 0.4), { size: titleSize(s.format === '16:9' ? sc.text : balance(sc.text), size, 5), position: 'bottom', color: '#ffffff', box: true })
      if (sc.voice) await place(s.assets[voiceKey(sc.id)].file, 'A2', t.start + 0.15, spoken(sc))
    }
    const card = times.at(-1)
    const out = path.join(dir, 'end.mp4')
    await this.drawEnd(out, logo, last.bg, card.seconds, size)
    await place(out, 'V1', card.start, card.seconds, { muted: true })
    if (!logo) title(s.name, card.start, card.seconds, { size: titleSize(s.name, size, 12), position: 'center', color: last.ink })
    const cta = mainCta(s.site.ctas)
    if (cta) title(cta, card.start + 0.2, card.seconds - 0.2, { size: titleSize(cta, size, 5), position: 'lower', color: last.ink })
    title(host(s.url), card.start + 0.35, card.seconds - 0.35, { size: titleSize(host(s.url), size, 3.8), position: 'bottom', color: last.accent })
    await place(music.file, 'A1', 0, Math.min(total, music.seconds || total), { fadeOut: 1.2, volume: s.plan.scenes.some((x) => x.voice) ? 0.4 : 1 })
    const r = applyOps({ ...e, media }, ops)
    Object.assign(e, { clips: r.clips, media: r.media, tracks: r.tracks, markers: r.markers })
    this.edits.write(e)
    const fresh = this.get(id)
    // the last cut's drawn pieces stay: the edit made from them still plays
    fresh.editId = e.id
    fresh.cut = { at: now(), seconds: Math.round(total * 10) / 10, bpm: beat?.strength >= 0.3 ? Math.round(beat.bpm) : null }
    return this.write(fresh)
  }
  encode = (input, vf, out, seconds) => this.edits.run(['-y', '-v', 'error', ...input, ...vf, '-r', String(FPS), '-t', seconds.toFixed(3), '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out])
  drawColor = (out, bg, seconds, { width: W, height: H }) => this.encode(['-f', 'lavfi', '-i', `color=c=${bg.replace('#', '0x')}:s=${W}x${H}:r=${FPS}:d=${(seconds + 0.2).toFixed(3)}`], [], out, seconds)
  // a filmed take: its first moments skipped, and held on its last frame if the scene runs longer than it does
  drawShot = (out, file, seconds, { width: W, height: H }) => this.encode(['-i', file], ['-vf', `scale=${W}:${H}:force_original_aspect_ratio=increase:flags=lanczos,crop=${W}:${H},setsar=1,fps=${FPS},tpad=stop_mode=clone:stop_duration=${seconds.toFixed(3)}`], out, seconds)
  // a picture with a slow push: it fills the frame when its shape is close to it, else it stands whole on the site's own
  // background. slide: it comes in from the right (1) or left (-1), as a page being turned.
  async drawStill(out, file, seconds, { width: W, height: H }, { bg, slide = 0, push = 0.05 }) {
    const p = await this.edits.probe(file)
    const cover = Math.abs(Math.log(p.width / p.height / (W / H))) < 0.25
    const n = Math.ceil(seconds * FPS) + 3
    const w = cover ? W : Math.round(Math.min(W * 0.86, (H * 0.86 * p.width) / p.height) / 2) * 2
    const h = cover ? H : Math.round((w * p.height) / p.width / 2) * 2
    const fit = cover ? `scale=${W * 2}:${H * 2}:force_original_aspect_ratio=increase:flags=lanczos,crop=${W * 2}:${H * 2}` : `scale=${w * 2}:${h * 2}:flags=lanczos`
    const move = `zoompan=z='1+${push}*on/${n}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${n}:s=${w}x${h}:fps=${FPS}`
    const x = slide ? `(W-w)/2${slide > 0 ? '+' : '-'}W*pow(max(0\\,1-t/0.32)\\,3)` : '(W-w)/2'
    await this.encode(['-i', file], ['-filter_complex', `[0:v]${fit},setsar=1,${move}[p];color=c=${bg.replace('#', '0x')}:s=${W}x${H}:r=${FPS}:d=${(seconds + 0.2).toFixed(3)}[b];[b][p]overlay=x='${x}':y='(H-h)/2':shortest=1,format=yuv420p[v]`, '-map', '[v]'], out, seconds)
  }
  async drawEnd(out, logo, bg, seconds, { width: W, height: H }) {
    if (!logo) return this.drawColor(out, bg, seconds, { width: W, height: H })
    const c = `color=c=${bg.replace('#', '0x')}:s=${W}x${H}:r=${FPS}:d=${(seconds + 0.2).toFixed(3)}`
    await this.encode(['-i', logo], ['-filter_complex', `[0:v]scale=${Math.round(W * 0.34)}:${Math.round(H * 0.24)}:force_original_aspect_ratio=decrease:flags=lanczos,setsar=1,format=rgba,loop=loop=-1:size=1,fps=${FPS},fade=t=in:st=0.05:d=0.35:alpha=1[l];${c}[b];[b][l]overlay=x='(W-w)/2':y='(H-h)/2-H*0.05':shortest=1,format=yuv420p[v]`, '-map', '[v]'], out, seconds)
  }
  // the colour around the logo, as the site has it: the end card is that colour, so the logo has no box round it
  async cornerOf(file) {
    const px = await this.edits.run(['-v', 'error', '-i', file, '-vf', 'crop=4:4:2:2,scale=1:1,format=rgb24', '-frames:v', '1', '-f', 'rawvideo', 'pipe:1']).catch(() => null)
    return px?.length >= 3 ? `#${[...px.subarray(0, 3)].map((v) => v.toString(16).padStart(2, '0')).join('')}` : null
  }
  // where the music falls silent for good, or its end
  async soundEnd(file, duration) {
    const said = await this.edits.runErr(['-hide_banner', '-nostats', '-i', file, '-af', 'silencedetect=noise=-45dB:d=0.4', '-f', 'null', '-']).catch(() => '')
    const starts = [...said.matchAll(/silence_start: ([\d.]+)/g)].map((m) => Number(m[1]))
    const ends = [...said.matchAll(/silence_end: ([\d.]+)/g)].map((m) => Number(m[1]))
    const tail = starts.at(-1)
    return tail > duration * 0.5 && (ends.length < starts.length || ends.at(-1) > duration - 0.1) ? tail : duration
  }

  // ---------- 5 or cut by Shinobi ----------
  // Every piece and a brief go into a Shinobi film, for the assistant or a style to cut.
  async toShinobi(id) {
    const s = await this.refresh(id)
    if (!['ready', 'editing'].includes(this.statusOf(s))) throw new Error('素材还没做完。')
    if (!this.shinobi.installed()) throw new Error('先到“工具 → 智能剪辑”里装好剪辑引擎。')
    if (s.shinobiId) return s
    const projectId = `sizzle-${s.id}`
    await this.shinobi.call('create_project', { name: `${s.name} · 宣传片`, project_id: projectId })
    const files = []
    const add = (file, what, audio = false) => file && fs.existsSync(file) && !files.some((f) => f.file === file) && files.push({ file, what, audio })
    s.plan.scenes.forEach((sc, n) => {
      const file = sc.kind === 'screen' ? this.capture(s, sc.capture) : s.assets[sc.id]?.file
      add(file, `${n + 1}. ${KIND_NAME[sc.kind]}：${sc.prompt || sc.capture || ''}`)
      add(s.assets[voiceKey(sc.id)]?.file, `${n + 1}. 旁白：${sc.voice}`, true)
    })
    add(this.capture(s, 'logo'), '标志')
    add(s.assets.music.file, `配乐：${s.plan.music.caption}`, true)
    for (const f of files) await this.shinobi.call('import_media', { project_id: projectId, source: f.file, ...(f.audio && { audio_only: true }) })
    fs.writeFileSync(path.join(this.shinobi.projectDir(projectId), 'iv-brief.md'), this.brief(s, files))
    const fresh = this.get(id)
    fresh.shinobiId = projectId
    return this.write(fresh)
  }
  brief(s, files) {
    const f = FORMATS[SIZZLE_FORMATS[s.format]]
    return `${[
      `# ${s.name} 宣传片`,
      `为 ${s.url} 做的宣传片，约 ${s.plan.seconds} 秒，${s.format}（${f.width}x${f.height}）。`,
      `## 分镜（已确认）\n${s.plan.scenes.map((sc, n) => `${n + 1}. ${KIND_NAME[sc.kind]}，${sc.seconds} 秒：${[sc.capture, sc.prompt, sc.text && `字幕“${sc.text}”`, sc.voice && `旁白“${sc.voice}”`].filter(Boolean).join('；')}`).join('\n')}`,
      `## 素材\n${files.map((x) => `- ${path.basename(x.file)}：${x.what}`).join('\n')}`,
      `## 网站\n- 颜色：${s.site.colors.join('、')}\n- 字体：${s.site.fonts.join('、')}\n- 按钮：${s.site.ctas.join('、')}`,
      '## 剪辑要求\n- 照分镜的顺序和长度，切点落在配乐的节拍上，配乐停的地方就是结尾。\n- 网站截图慢推或像翻页一样切换，保持清晰，不要拉伸。\n- 字幕用网站的颜色，每行至少停 1.2 秒。\n- 结尾停在标志、主按钮的文字和网址上。\n- 屏幕上的字只用网站自己的说法，不要编造数字、价格和保证。'
    ].join('\n\n')}\n`
  }

  // ---------- views ----------
  view(s) {
    const todo = this.todo(s).map(([, p]) => p)
    const lacking = this.missing(s)
    const known = siteWords(s)
    const doubt = (t) => claimsOutside(t, known).map((c) => c.words)
    return {
      ...s,
      status: this.statusOf(s),
      captures: this.captures(s),
      logo: this.capture(s, 'logo'),
      todo: { shots: todo.filter((p) => p.type === 'shot').map((p) => p.seconds), images: todo.filter((p) => p.type === 'image').length, voices: todo.filter((p) => p.type === 'voice').length, music: todo.some((p) => p.type === 'music') },
      doubts: lacking.length - todo.length,
      made: [this.pieces(s).size - lacking.length - Object.values(s.assets).filter((a) => !DONE.includes(a.status)).length, this.pieces(s).size],
      scenes: (s.plan?.scenes || []).map((sc) => ({ ...sc, piece: s.assets[sc.id] || null, said: s.assets[voiceKey(sc.id)] || null, picture: sc.kind === 'screen' ? this.capture(s, sc.capture) : null, doubts: doubt(`${sc.text || ''} ${sc.voice || ''}`) })),
      music: s.plan ? { ...s.plan.music, piece: s.assets.music || null } : null
    }
  }
}
