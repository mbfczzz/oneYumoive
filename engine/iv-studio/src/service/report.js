// Report a problem: a small text file about what went wrong that the person reads, then saves or copies. Nothing is sent.
// It never holds prompts, names, addresses, keys, or the person's user name and home folder: every value goes through
// scrub() before it reaches the text, and a failed render's settings are choices and numbers only.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { explainFailure } from './failures.js'
import { NAMES } from './filmmodels.js'
import { filmModel, NO_FILM, relayTools } from './relaytools.js'

// ---------- scrubbing ----------

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// A word that is short could be part of an ordinary word ("Al" in "Also"), so it is only taken out on its own.
const wordRe = (w) => new RegExp(`(?<![A-Za-z0-9])${esc(w)}(?![A-Za-z0-9])`, 'gi')

// Settings keys whose values are private: keys, tokens, addresses, folders and names. Nested ones too (cloud.url).
const PRIVATE_SETTING = /key|token|secret|password|passwd|pin|url|address|host|name|folder|dir|path|launcher|headers|email|account|cookie|session/i
// Settings that hold no typed or private words, only IV Studio's own records: walking them would take ordinary words
// out of the report (a saved PC scan names the graphics card under "name").
const NOT_PRIVATE = new Set(['hardware', 'usage', 'h3Terms', 'window', 'chatWindow', 'topBar', 'onboarded', 'quietHours', 'setupNotUsed', 'comfycloud', 'shotPrefs'])

// The exact private words for one report: what the settings, characters, projects and the failed render hold.
// Values only: scrub() takes each out wherever it shows up (an error that repeats the prompt, a path with a name).
export function privateValues({ settings = {}, characters = [], projects = [], job = null, extra = [] } = {}) {
  const out = new Set()
  const add = (v) => {
    if (typeof v !== 'string') return
    const s = v.trim()
    if (s.length < 3) return
    out.add(s)
    // an address also hides as its host alone ("ComfyUI is not running at 10.0.0.5:8188")
    try {
      const u = new URL(s)
      if (u.host) out.add(u.host)
      if (u.hostname && u.hostname.length >= 3) out.add(u.hostname)
    } catch {}
  }
  const walk = (o, priv, depth = 0) => {
    if (depth > 6 || o == null) return
    if (typeof o === 'string') return priv && add(o)
    if (Array.isArray(o)) return o.forEach((x) => walk(x, priv, depth + 1))
    if (typeof o === 'object') for (const [k, v] of Object.entries(o)) walk(v, priv || PRIVATE_SETTING.test(k), depth + 1)
  }
  for (const [k, v] of Object.entries(settings || {})) if (!NOT_PRIVATE.has(k)) walk(v, PRIVATE_SETTING.test(k))
  for (const c of characters || []) for (const k of ['name', 'trigger', 'lora', 'refmod', 'id']) add(c?.[k])
  for (const p of projects || []) add(p?.name)
  if (job) {
    add(job.name)
    add(job.server)
    // every word the person typed for this render: whatever string the request holds that isn't a choice from a list
    const typed = (o, key = '', depth = 0) => {
      if (depth > 6 || o == null) return
      if (typeof o === 'string') return CHOICE_KEYS.has(key) || SAFE_STRINGS.has(key) ? null : add(o)
      if (Array.isArray(o)) return o.forEach((x) => typed(x, key, depth + 1))
      if (typeof o === 'object') for (const [k, v] of Object.entries(o)) typed(v, k, depth + 1)
    }
    typed(job.plan?.request)
    for (const v of promptPieces(job.plan?.request)) add(v)
  }
  for (const v of extra) add(v)
  return [...out]
}

// Long prompts also show up cut short in ComfyUI's messages ("CLIPTextEncode: 'A woman walks into the...'"), so each
// sentence of 24 characters or more and every three words in a row are taken out on their own.
function promptPieces(request) {
  const out = []
  for (const [k, v] of Object.entries(request || {})) {
    if (typeof v !== 'string' || !TEXT_KEYS.test(k)) continue
    for (const s of v.split(/[.!?;\n\r]+/)) if (s.trim().length >= 24) out.push(s.trim())
    // every three words in a row (12 characters or more), so a piece cut anywhere still goes
    const words = v.split(/\s+/).filter(Boolean)
    for (let i = 0; i + 3 <= words.length && i < 400; i++) {
      const w = words.slice(i, i + 3).join(' ')
      if (w.length >= 12) out.push(w)
    }
  }
  return out
}
// a picture's or clip's kind ('image', 'video') is IV Studio's word, not the person's
const CHOICE_KEYS = new Set(['kind', 'type', 'audio_mode', 'mime', 'ext'])
const TEXT_KEYS = /prompt|text|line|story|idea|negative|caption|description|note|lyrics|script/i

// Shapes that are a key or token wherever they appear
const TOKEN_SHAPES = [
  /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{16,}/g, // OpenAI, Anthropic
  /\bhf_[A-Za-z0-9]{16,}/g, // Hugging Face
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}/g, // GitHub
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\brpa_[A-Za-z0-9]{16,}/g, // RunPod
  /\bcomfyui-[A-Za-z0-9]{16,}/g, // Comfy.org API keys
  /\bAKIA[0-9A-Z]{16}\b/g, // AWS
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g, // Slack
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, // JWT
  /\b[a-fA-F0-9]{32,}\b/g, // hex keys (Civitai's are 32), long hashes
  // 40 or more letters and digits in one run, with a digit in it: nothing but a key is that long
  /(?<![A-Za-z0-9])(?=[A-Za-z0-9]*\d)(?=[A-Za-z0-9]*[A-Za-z])[A-Za-z0-9+/]{40,}={0,2}(?![A-Za-z0-9])/g
]
// A run of 20 or more letters and digits that jumps between them often is a random key. Node and model names jump
// rarely ("MiniMaxH3MediaLoader" twice), and split into short words with _ and -, so they stay.
const RANDOM_RUN = /(?<![A-Za-z0-9])[A-Za-z0-9+/]{20,}={0,2}(?![A-Za-z0-9])/g
const looksRandom = (run) => (run.match(/\d/g) || []).length >= 3 && (run.match(/[A-Za-z]\d|\d[A-Za-z]/g) || []).length >= 4

// Takes the private parts out of any text. home: the person's home folder; user: their account name; secrets: exact
// values from privateValues(). Never throws; whatever it can't read becomes ''.
export function scrub(text, { home = '', user = '', secrets = [] } = {}) {
  let s = String(text ?? '')
  if (!s) return s
  // 1. the exact private values. Every place each one shows up is found in the text as it came, and places that
  // overlap or touch become one mark, so a prompt's pieces (every three words, cut anywhere) leave nothing between them.
  const spans = []
  for (const v of [...new Set(secrets)].filter((v) => typeof v === 'string' && v.length >= 3)) {
    const address = /^[a-z]+:\/\//i.test(v) || /^[\w.-]+:\d{2,5}$/.test(v) || /^\d{1,3}(\.\d{1,3}){3}$/.test(v)
    // and as JSON writes it (a path's backslashes doubled)
    for (const form of v.includes('\\') ? [v, v.replace(/\\/g, '\\\\')] : [v]) {
      const re = form.length < 6 ? wordRe(form) : new RegExp(esc(form), 'g')
      for (const m of s.matchAll(re)) spans.push([m.index, m.index + m[0].length, address])
    }
  }
  if (spans.length) {
    spans.sort((a, b) => a[0] - b[0])
    const merged = []
    for (const [a, b, addr] of spans) {
      const last = merged[merged.length - 1]
      // touching, or only spaces and punctuation between: one mark
      if (last && (a <= last[1] || /^[\s,.;:!?'’"-]*$/.test(s.slice(last[1], a)))) {
        last[1] = Math.max(last[1], b)
        last[2] = last[2] || addr
      } else merged.push([a, b, addr])
    }
    let out = ''
    let at = 0
    for (const [a, b, addr] of merged) {
      // a word cut in half at the edge goes with it ("Quil" from a prompt ComfyUI cut at 60 characters)
      let x = a
      let y = b
      if (!addr) {
        while (x > at && /[\p{L}\p{N}'’]/u.test(s[x - 1])) x--
        while (y < s.length && /[\p{L}\p{N}'’]/u.test(s[y])) y++
      }
      out += s.slice(at, x) + (addr ? '<address>' : '<left out>')
      at = y
    }
    s = out + s.slice(at)
  }
  // 2. the home folder, however it's written: C:\Users\x, C:/Users/x, C:\\Users\\x (JSON), any case
  if (home && home.length >= 3) {
    const parts = home.split(/[\\/]+/).filter(Boolean).map(esc)
    const lead = /^[\\/]/.test(home) ? '[\\\\/]+' : ''
    s = s.replace(new RegExp(lead + parts.join('[\\\\/]+'), 'gi'), '<home>')
  }
  // 3. anyone else's user folder (another drive, an older account, a path ComfyUI wrote on another PC)
  // (an account folder can have a space in it, "C:\Users\Jo Smith\", so a name with spaces counts when a folder follows)
  s = s.replace(/([A-Za-z]:[\\/]+(?:Users|Documents and Settings)[\\/]+)(?!<)(?:[^\\/"'<>:|*?\r\n]{1,64}?(?=[\\/])|[^\\/\s"'<>:|*?]+)/gi, '$1<user>')
  s = s.replace(/(^|[\s"'(=:[])(\/(?:Users|home)\/)(?!<)(?:[^/"'<>\r\n]{1,64}?(?=\/)|[^/\s"'<>]+)/g, '$1$2<user>')
  // 4. the account name on its own
  if (user && user.length >= 3) s = s.replace(wordRe(user), '<user>')
  // 5. addresses: web addresses (and their query strings), e-mail, IP addresses, host:port, cloud tunnels
  s = s.replace(/\b(?:https?|wss?|ftp):\/\/[^\s"'<>)\]]+/gi, '<address>')
  s = s.replace(/\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/g, '<email>')
  s = s.replace(/(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?::\d{2,5})?(?![\d.])/g, '<address>')
  s = s.replace(/\[?(?:[0-9a-f]{1,4}:){2,7}[0-9a-f]{0,4}\]?(?::\d{2,5})?(?=[\s,;)"']|$)/gi, (m) => (/^\[?::1\]?/.test(m) || m.split(':').length > 3 ? '<address>' : m))
  s = s.replace(/\blocalhost(?::\d{2,5})?\b/gi, '<address>')
  s = s.replace(/\b(?:[a-z0-9-]+\.)+(?:runpod\.net|modal\.run|modal\.com|trycloudflare\.com|ngrok(?:-free)?\.(?:io|app|dev)|loca\.lt|gradio\.live)\b/gi, '<address>')
  s = s.replace(/\b(?:[a-z0-9-]+\.){1,}[a-z]{2,}:\d{2,5}\b/gi, '<address>')
  // 6. a value given after a key's name ("api_key=...", "Authorization: Bearer ...")
  s = s.replace(/\b(bearer|basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, '$1 <redacted>')
  s = s.replace(/\b((?:x-)?api[_-]?key|apikey|access[_-]?token|auth[_-]?token|refresh[_-]?token|token|secret|client[_-]?secret|password|passwd|pwd|authorization|cookie|session[_-]?id)(["']?\s*[:=]\s*["']?)(?!<|bearer\s|basic\s)[^\s"',;&]+/gi, '$1$2<redacted>')
  // 7. anything shaped like a key
  for (const re of TOKEN_SHAPES) s = s.replace(re, '<redacted>')
  s = s.replace(RANDOM_RUN, (m) => (looksRandom(m) ? '<redacted>' : m))
  return s
}

// ---------- the settings of a failed render ----------

// String settings that are a choice from a list, never typed words. Anything else that is text stays out.
const SAFE_STRINGS = new Set([
  'mode', 'model', 'engine', 'aspect', 'sampler', 'scheduler', 'speed', 'preset', 'enhancer', 'dlssStyle', 'audio', 'route', 'payer', 'quality',
  'resolution', 'tier', 'photoSize', 'continueFinish', 'kind', 'textEncoder', 'vae', 'checkpoint'
])
// Strings that are model files: shown only when model names are in the report
const MODEL_STRINGS = new Set(['textEncoder', 'vae', 'checkpoint'])
// Lists counted, never shown (pictures, references, LoRAs): their names can say who or what is in them
const COUNTED = new Set(['media', 'refs', 'refmods', 'extraLoras', 'loras', 'keyframes', 'pictures', 'images', 'references', 'shots', 'lines'])
// Said as there or not (a character, a voice line), never what they are
const PRESENCE = /character|voice|trigger|lora|refmod|person|subject|name|prompt|text|story|idea|line|negative|caption|description|note|lyrics|script|picture|image|video|file|path|url|place|cast|outfit|face/i

function settingsOf(o, { prefix = '', models = true, out = [], hidden = new Set() } = {}) {
  for (const [k, v] of Object.entries(o || {})) {
    const key = prefix + k
    if (v == null || v === '') continue
    if (typeof v === 'number' && Number.isFinite(v) && !PRESENCE.test(k)) out.push([key, String(+v.toFixed(4))])
    else if (typeof v === 'boolean' && !PRESENCE.test(k)) out.push([key, v ? 'yes' : 'no'])
    // a choice looks like one: short, no sentence, no address (a model file may have one folder in front)
    else if (typeof v === 'string' && SAFE_STRINGS.has(k) && (MODEL_STRINGS.has(k) ? /^[\w .()+-]{1,60}([\\/][\w .()+-]{1,120})?$/ : /^[\w .:()+-]{1,40}$/).test(v)) {
      if (MODEL_STRINGS.has(k) && !models) out.push([key, '(model name left out)'])
      else out.push([key, v])
    } else if (Array.isArray(v) && COUNTED.has(k)) {
      const kinds = v.map((x) => (x && typeof x === 'object' && typeof x.kind === 'string' && /^[a-z]{1,12}$/.test(x.kind) ? x.kind : 'item'))
      const tally = Object.entries(kinds.reduce((m, x) => ((m[x] = (m[x] || 0) + 1), m), {})).map(([x, n]) => `${n} ${x}${n === 1 ? '' : 's'}`)
      out.push([key, v.length ? `${v.length} (${tally.join(', ')})` : '0'])
    } else if (Array.isArray(v) && v.length && v.length <= 12 && v.every((x) => typeof x === 'number') && !PRESENCE.test(k)) out.push([key, v.join(', ')])
    else if (v && typeof v === 'object' && !Array.isArray(v) && Number.isFinite(v.width) && Number.isFinite(v.height) && !PRESENCE.test(k)) out.push([key, `${v.width}x${v.height}`])
    else if (v && typeof v === 'object' && !Array.isArray(v) && !PRESENCE.test(k) && !prefix) settingsOf(v, { prefix: `${key}.`, models, out, hidden })
    else if (PRESENCE.test(k) || typeof v === 'string') hidden.add(k)
  }
  return { out, hidden }
}

// What a failed render was asked to do, as safe lines: [name, value] pairs and the names of what was left out.
export function jobSettings(job, { models = true } = {}) {
  const plan = job?.plan || {}
  const hidden = new Set()
  const lines = []
  for (const [k, v] of [['engine', plan.engine], ['payer', plan.payer], ['route', plan.route]]) if (typeof v === 'string' && /^[\w .:+-]{1,40}$/.test(v)) lines.push([k, v])
  lines.push(...settingsOf(plan.request, { models, hidden }).out)
  // what it would have made, worked out by IV Studio (sizes, frames, seeds)
  lines.push(...settingsOf(plan.resolved, { prefix: 'made: ', models, hidden }).out)
  if (plan.finish) lines.push(...settingsOf(plan.finish, { prefix: 'finish: ', models, hidden }).out)
  // there or not, never what: a character, a voice line, pictures
  const req = plan.request || {}
  const has = []
  if (req.character && req.character !== 'none') has.push('a character')
  if (req.voiceLine) has.push('a voice line')
  if (typeof req.prompt === 'string' && req.prompt.trim()) has.push('a prompt')
  return { lines, has, hidden: [...hidden].sort() }
}

// ---------- the text ----------

// The settings in the reader's words, each once. Who was paid and by which route are this program's own wiring and
// stay out; a setting with no words here comes last, as it is, for whoever looks into it.
const WORD = { model: '模型', mode: '从什么开始', aspect: '画幅', seconds: '几秒', previews: '一次拍几条', seed: '随机种子', media: '参考素材', audio: '自带声音', size: '画面大小', fps: '每秒几帧', frames: '一共几帧', resolution: '清晰度', tier: '清晰度', quality: '画质', speed: '速度', character: '角色', refs: '参考图', lines: '台词' }
const SAID = { yes: '是', no: '否', text: '只有文字', reference: '参考图', frames: '首帧、尾帧', continue: '接着一段视频', previews: '拍片段', image: '图片', video: '视频', voice: '声音' }
export function settingLines(lines) {
  const at = new Map(lines.map(([k, v]) => [k.replace(/^made: /, ''), v])) // what it worked out wins over what was asked
  for (const k of ['payer', 'route', 'seeds']) at.delete(k)
  if (at.has('model')) at.delete('engine')
  else if (at.has('engine')) at.set('model', at.get('engine')).delete('engine')
  if (at.has('width') && at.has('height')) at.set('size', `${at.get('width')}×${at.get('height')}`).delete('width'), at.delete('height')
  const zh = (v) => (SAID[v] || NAMES[v] || String(v).replace(/(\d+) (image|video|voice|item)s?\b/g, (m, n, k) => `${n} ${{ image: '张图片', video: '段视频', voice: '段声音', item: '样' }[k]}`))
  return [...Object.keys(WORD).filter((k) => at.has(k)).map((k) => [WORD[k], zh(at.get(k))]), ...[...at].filter(([k]) => !WORD[k])]
}

// a time as people here write it; anything that isn't one stays as it is
const CN = { hour12: false, timeZone: 'Asia/Shanghai' }
const when = (t) => (isNaN(new Date(t)) ? t : new Date(t).toLocaleString('zh-CN', CN))
const YES = (t) => (t?.ready ? `可以用${t.model ? `（${t.model}）` : ''}` : `用不了${t?.detail ? `：${t.detail}` : ''}`)

const MARK = { 'left out': '（已去掉）', address: '（地址）', home: '（用户文件夹）', user: '（用户名）', email: '（邮箱）', redacted: '（密钥）' }
// The report's text from what makeReport gathered. Every value from the facts is scrubbed.
export function buildReport(facts, { home = '', user = '', secrets = [] } = {}) {
  const clean = (v) => scrub(v, { home, user, secrets })
  const L = ['一语成影 问题报告', `生成时间：${facts.createdAt}`, '不包含：提示词、角色和项目的名字、地址、密钥、用户名和文件夹。', '', '== 模型服务 ==']
  if (facts.relayError) L.push(`没有连上：${clean(facts.relayError)}`)
  for (const [k, v] of facts.relay || []) L.push(`${k}：${clean(v)}`)
  L.push('', '== 失败的任务 ==')
  const j = facts.job
  if (!j) L.push('没有找到失败的任务。')
  else {
    if (j.createdAt) L.push(`开始：${when(j.createdAt)}`)
    if (j.finishedAt) L.push(`结束：${when(j.finishedAt)}`)
    if (j.settings.lines.length) L.push('设置：', ...settingLines(j.settings.lines).map(([k, v]) => `  ${clean(k)}：${clean(v)}`))
    if (j.explain) L.push(`说明：${j.explain.title}。${j.explain.why}`)
    L.push('', '原始消息：', ...clean(cut(j.error || '（没有留下消息）')).split(/\r?\n/).map((l) => `  ${l}`))
  }
  return [...L, ''].join('\n').replace(/<(left out|address|home|user|email|redacted)>/g, (m, k) => MARK[k])
}

// a long message keeps its start and its end
function cut(text, max = 6000) {
  const s = String(text)
  return s.length <= max ? s : `${s.slice(0, 4000)}\n[…]\n${s.slice(-1500)}`
}

// ---------- gathering ----------

// The newest failed render in the data folder's jobs (the newest 300 looked at), or the one named.
export function failedJob(dataDir, jobId = null) {
  const dir = path.join(dataDir, 'jobs')
  const read = (f) => {
    try {
      return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))
    } catch {
      return null
    }
  }
  if (jobId && /^[\w-]{1,64}$/.test(jobId)) {
    const j = read(`${jobId}.json`)
    if (j) return j
  }
  let files = []
  try {
    files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'))
  } catch {
    return null
  }
  const dated = files.map((f) => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs })).sort((a, b) => b.t - a.t).slice(0, 300)
  for (const { f } of dated) {
    const j = read(f)
    if (j?.status === 'error') return j
  }
  return null
}

// Gathers everything and returns { text }. failure: { jobId, kind, error } from a failed-render box, or null for the
// newest failed render.
export async function makeReport({ studio, settings = {}, failure = null, home = os.homedir(), user = safeUser(), now = new Date() }) {
  const facts = { createdAt: when(now) }
  try {
    const t = await relayTools()
    facts.relay = [['新镜头', YES(filmModel(t) ? { ready: true, model: filmModel(t).model } : { detail: NO_FILM })], ['改视频', YES(t.edit)], ['放大', YES(t.upscale)]]
  } catch (err) {
    facts.relayError = err?.message || String(err)
  }
  let job = failedJob(studio.dataDir, failure?.jobId || null)
  if (failure?.jobId && job && job.id !== failure.jobId) job = null
  if (!job && failure && (failure.error || failure.kind)) job = { kind: failure.kind || null, error: failure.error || '' }
  if (job) facts.job = { createdAt: job.createdAt, finishedAt: job.finishedAt, settings: jobSettings(job), explain: explainFailure(job.error), error: job.error }
  const list = (fn) => {
    try {
      return fn()
    } catch {
      return []
    }
  }
  const secrets = privateValues({ settings, characters: list(() => studio.characters()), projects: list(() => studio.listProjects()), job })
  return { text: buildReport(facts, { home, user, secrets }) }
}

function safeUser() {
  try {
    return os.userInfo().username
  } catch {
    return process.env.USERNAME || process.env.USER || ''
  }
}

export const reportFileName = (now = new Date()) => `一语成影 问题报告 ${now.toLocaleDateString('sv-SE', { timeZone: CN.timeZone })}.txt`
