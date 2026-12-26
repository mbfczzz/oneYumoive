// The writer: every text job (prompts, scripts, storyboards, reviews, reading a picture) and the chat's model go to the
// person's own relay (中转站), through the address the website's server gives this process (IV_STUDIO_TEXT) and its
// own pass (YY_ENGINE_TOKEN). Which text model writes, and whether it sees pictures, is the website's 设置 (settings
// textModel, textVision, textRoom, kept by the server). Also here: reading a JSON answer, and a picture or video frame as a JPEG.
import { spawn } from 'node:child_process'
import path from 'node:path'
import ffmpegStatic from 'ffmpeg-ffprobe-static'
import { whole } from './fal.js'
import { noDashes } from './seedlint.js'

const env = (k) => globalThis.process?.env?.[k] || ''
const unpacked = (p) => p && p.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`)
const FFMPEG = unpacked(ffmpegStatic.ffmpegPath)
const FFPROBE = unpacked(ffmpegStatic.ffprobePath)

export const NO_WRITER = '还没有选好写文字的模型。请在网站的「设置」里接入中转站，并选一个文本模型。'
const BLIND = (what) => `${what}需要能看图片的文本模型。请在网站的「设置」里换一个能看图的模型。`

// The main process and the MCP server each say where the settings are read from
let source = () => ({})
export const setWriterSource = (fn) => (source = typeof fn === 'function' ? fn : () => ({}))
export function writerNow() {
  const s = source() || {}
  return { model: String(s.textModel || '').trim(), vision: !!s.textVision }
}
export const writerSees = () => writerNow().vision

// The writer, ready to use: { model, vision }. eyes: what the job is called when it can't be done without pictures.
export function writerModel({ eyes = '' } = {}) {
  const w = writerNow()
  if (!w.model || !env('IV_STUDIO_TEXT')) throw new Error(NO_WRITER)
  if (eyes && !w.vision) throw new Error(BLIND(eyes))
  return w
}

async function call(route, { body = null, signal, fetchFn = fetch }) {
  let r
  try {
    r = await fetchFn(`${env('IV_STUDIO_TEXT')}${route}`, {
      method: body ? 'POST' : 'GET',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${env('YY_ENGINE_TOKEN')}` },
      ...(body ? { body: whole(body) } : {}),
      signal
    })
  } catch (err) {
    if (err?.name === 'TimeoutError') throw new Error('中转站的文本模型太久没有回答，请再试一次。')
    if (err?.name === 'AbortError') throw err
    throw new Error('连不上中转站，请稍后再试。')
  }
  const text = await r.text()
  let j = {}
  try {
    j = JSON.parse(text)
  } catch {}
  if (r.ok && !j.error) return j
  throw Object.assign(new Error(String(j.error?.message || j.error || text || `中转站返回了 ${r.status}`).slice(0, 300)), { status: r.status })
}

// The relay's text models: [{ id, name, vision, room }] (room: the longest conversation it takes, in characters; 0: any)
export async function textModels({ fetchFn } = {}) {
  if (!env('IV_STUDIO_TEXT')) return []
  const j = await call('/models', { signal: AbortSignal.timeout(15000), fetchFn })
  return (j.data || []).filter((m) => m?.id).map((m) => ({ id: m.id, name: m.name || m.id, vision: !!m.vision, room: Number(m.room) || 0 }))
}
// What a text model takes, for the chat: { see, room }. The one that writes is in the settings, any other in the list.
export async function modelTakes(model, s = source() || {}) {
  if (model && model === s.textModel) return { see: !!s.textVision, room: Number(s.textRoom) || 0 }
  const m = (await textModels().catch(() => [])).find((x) => x.id === model)
  return { see: !!m?.vision, room: m?.room || 0 }
}

// One round of a conversation in OpenAI's shape, with tools: the relay's answer as it came (the chat, sitechat.js).
export const chatRound = ({ model, messages, tools, maxTokens = 8000, signal, fetchFn }) =>
  call('/chat/completions', { body: { model, messages, stream: false, max_tokens: maxTokens, ...(tools?.length ? { tools } : {}) }, signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(600000)]) : AbortSignal.timeout(600000), fetchFn })

const FORMATS = ['json_schema', 'json_object', 'none']
const formatFor = new Map() // which of them each model takes, once known
const responseFormat = (f, schema) => (f === 'json_schema' ? { type: 'json_schema', json_schema: { name: 'answer', schema, strict: false } } : f === 'json_object' ? { type: 'json_object' } : undefined)

// One structured answer. messages: [{ role, content, images?: [base64 JPEG] }]; the parsed JSON of `schema`'s shape out.
// raw: the reply's text instead. signal stops it early.
export async function writerChat({ system, messages, schema, temperature = 0.5, maxTokens = 6000, timeoutMs = 600000, raw = false, signal = null, fetchFn }) {
  const { model, vision } = writerModel()
  const jsonNote = schema ? `\n\nAnswer with one JSON object that matches this JSON schema, and nothing else:\n${JSON.stringify(schema)}` : ''
  const convert = (m) => {
    const imgs = vision ? m.images || [] : []
    if (!imgs.length) return { role: m.role, content: m.content }
    return { role: m.role, content: [{ type: 'text', text: m.content }, ...imgs.map((b) => ({ type: 'image_url', image_url: { url: String(b).startsWith('data:') ? b : `data:image/jpeg;base64,${b}` } }))] }
  }
  const stop = AbortSignal.timeout(timeoutMs)
  let last = null
  let guessed = false
  for (let i = schema ? Math.max(0, FORMATS.indexOf(formatFor.get(model) || 'json_schema')) : 2; i < FORMATS.length; i++) {
    const f = FORMATS[i]
    const rf = schema && responseFormat(f, schema)
    const body = {
      model,
      stream: false,
      temperature,
      max_tokens: maxTokens,
      messages: [{ role: 'system', content: `${system || ''}${f === 'json_schema' ? '' : jsonNote}`.trim() }, ...messages.map(convert)],
      ...(rf ? { response_format: rf } : {})
    }
    try {
      const j = await call('/chat/completions', { body, signal: signal ? AbortSignal.any([signal, stop]) : stop, fetchFn })
      const msg = j.choices?.[0]?.message || {}
      const text = typeof msg.content === 'string' ? msg.content : Array.isArray(msg.content) ? msg.content.map((p) => p.text || '').join('') : ''
      if (schema) formatFor.set(model, f)
      return raw ? text : parseJson(text)
    } catch (err) {
      last = err
      // A model that can't take the structured format refuses the request, which costs nothing: try the next, plainer one.
      // Some say 500 to it instead, and the relay may keep that call's points, so then only once, and only while this
      // model has never answered in a structured format
      const perhaps = [500, 501].includes(err.status) && !guessed && !formatFor.has(model)
      if (!perhaps && ![400, 404, 415, 422].includes(err.status)) throw err
      guessed ||= perhaps
    }
  }
  throw last
}

// system + user text in, an object of `schema`'s shape out. An unreadable answer is asked for once more, cooler; with
// salvage, a second answer that was cut off keeps what it finished. images: [base64 JPEG] or [{ name, data }].
export async function askWriter({ system, user, schema, temperature = 0.5, maxTokens = 8000, timeoutMs = 900000, salvage = false, images = [] }) {
  const pics = images.map((im) => (typeof im === 'string' ? im : im.data))
  const message = { role: 'user', content: `${user}\n\nAnswer with the JSON object only.`, ...(pics.length ? { images: pics } : {}) }
  let last = ''
  for (let i = 0; i < 2; i++) {
    last = await writerChat({ system, messages: [message], schema, temperature: i ? Math.min(temperature, 0.3) : temperature, maxTokens, timeoutMs, raw: true })
    try {
      return parseJson(last)
    } catch {}
  }
  const saved = salvage ? salvageJson(last) : null
  if (saved) return saved
  throw new Error(UNREADABLE)
}

const UNREADABLE = '模型的回答读不出来，请再试一次。'

// The JSON object in a writer's reply: <think> blocks, ```json fences and words around the object are dropped.
export function parseJson(text) {
  const t = String(text || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim()
    .replace(/^```(?:json)?\s*|\s*```$/g, '')
  try {
    return JSON.parse(t)
  } catch {
    const a = t.indexOf('{')
    const b = t.lastIndexOf('}')
    try {
      if (a >= 0 && b > a) return JSON.parse(t.slice(a, b + 1))
    } catch {}
    throw new Error(UNREADABLE)
  }
}

// An answer cut off before its end: closed after its last complete object, so a shot list keeps every shot that was
// finished ({ _cut: true }). null when nothing complete is left.
export function salvageJson(text) {
  const t = String(text || '').replace(/<think>[\s\S]*?<\/think>/gi, '')
  const start = t.indexOf('{')
  if (start < 0) return null
  const stack = []
  let inStr = false
  let esc = false
  let cut = null
  for (let i = start; i < t.length; i++) {
    const c = t[i]
    if (inStr) {
      if (esc) esc = false
      else if (c === '\\') esc = true
      else if (c === '"') inStr = false
      continue
    }
    if (c === '"') inStr = true
    else if (c === '{' || c === '[') stack.push(c)
    else if (c === '}' || c === ']') {
      stack.pop()
      if (!stack.length) break
      if (c === '}' && stack[stack.length - 1] === '[') cut = { at: i + 1, open: [...stack] }
    }
  }
  if (!cut) return null
  const close = cut.open.reverse().map((c) => (c === '{' ? '}' : ']')).join('')
  try {
    return { ...JSON.parse(t.slice(start, cut.at) + close), _cut: true }
  } catch {
    return null
  }
}

const firstName = (character) => character?.name?.split(/\s+/)[0] || null
// Writer output -> a prompt: the character's name back to {char}, fences and thinking removed.
export function cleanPrompt(text, character) {
  const t = String(text || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/^```[a-z]*\s*|```\s*$/gim, '')
    .trim()
  const name = firstName(character)
  return name ? t.replace(new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'g'), '{char}') : t
}

// A short story -> one prompt per shot, each opening where the last one ended.
export async function writeStory({ story, shots, seconds, character = null }) {
  const who = firstName(character)
  const system = `You split a short story into prompts for an online video model that makes one short clip per prompt, with sound. Write in the language of the story.
- Exactly ${shots} consecutive shots of about ${Math.round(seconds)} seconds each. Each prompt stands on its own: who is in it and what they wear, the place, the light, the camera, what happens in order, and the sound.
- Only what fits the seconds: one clear action, at most one or two short spoken lines, written in double quotes with who says them.
- The shots join up: each one opens in the place, pose and light the one before ended in, and says so in its first sentence.
- No background music, no captions, no shot numbers.${who ? `\n- The main character is ${who}: call them by that name in every shot they are in.` : ''}`
  const schema = { type: 'object', properties: { prompts: { type: 'array', items: { type: 'string' }, minItems: shots, maxItems: shots } }, required: ['prompts'] }
  const out = await askWriter({ system, user: `Story: ${String(story).replace(/\{char\}/g, who || 'the person')}`, schema, temperature: 0.6, salvage: false })
  const list = (Array.isArray(out.prompts) ? out.prompts : []).map((p) => cleanPrompt(noDashes(String(p || '')), character)).filter(Boolean)
  if (!list.length) throw new Error('没有拿到分镜，请再试一次。')
  return list.slice(0, shots)
}

const run = (cmd, args) =>
  new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { windowsHide: true })
    const out = []
    p.stdout.on('data', (d) => out.push(d))
    p.on('error', reject)
    p.on('close', (code) => (code === 0 ? resolve(Buffer.concat(out)) : reject(new Error(`${path.basename(cmd)} exited ${code}`))))
  })

// One picture or video frame as base64 JPEG. at: a fraction of the video's length, 'end', or none for a picture.
export async function jpegOf({ file, at }) {
  let seek = []
  if (at === 'end') seek = ['-sseof', '-0.1']
  else if (at != null) {
    const length = parseFloat(String(await run(FFPROBE, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]))) || 0
    seek = ['-ss', (length * at).toFixed(2)]
  }
  const jpg = await run(FFMPEG, ['-v', 'error', ...seek, '-i', file, '-frames:v', '1', '-vf', "scale='min(1024,iw)':'min(1024,ih)':force_original_aspect_ratio=decrease", '-q:v', '4', '-f', 'image2pipe', '-vcodec', 'mjpeg', '-'])
  if (!jpg.length) throw new Error('no frame')
  return jpg.toString('base64')
}
