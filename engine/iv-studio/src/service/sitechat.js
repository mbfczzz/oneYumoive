// The website's own assistant: one of the relay's text models, working IV Studio's tools. It starts IV Studio's MCP
// server (so Allow cards, undo points and the activity log work), offers the model its everyday tools, and goes round:
// the model answers or asks for tools, the tools run, their results go back, until it answers in words or reaches the
// step limit. The conversation is kept in the chat's folder between messages.
import fs from 'node:fs'
import path from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { chatRound } from './writer.js'
import { placeOf, resultOf } from './follow.js'
import { CHAT_READS, stepProblem } from './chatsteps.js'
import { actionOf, actionReads } from './siteactions.js'

// The tools it is offered: looking things up, shots, pictures, sound, films, the editor and finding its way round the
// site. All of the server's tools at once would crowd the model's memory.
export const SITE_TOOLS = [
  'check_setup',
  'list_characters',
  'get_character',
  'list_projects',
  'list_renders',
  'get_job',
  'get_outputs',
  'cancel_job',
  'write_prompt',
  'make_shot',
  'change_video',
  'enlarge_video',
  'list_image_models',
  'make_image',
  'list_images',
  'make_music',
  'list_music',
  'make_sound',
  'list_voices',
  'speak_line',
  'list_edits',
  'get_edit',
  'create_edit',
  'edit_timeline',
  'trim_silences',
  'add_media',
  'set_edit_settings',
  'export_edit',
  'export_edit_for_editors',
  'get_edit_export',
  'grab_frame',
  'last_frame',
  'list_films',
  'create_film',
  'get_film',
  'update_film',
  'set_film_script',
  'write_film_script',
  'break_down_film',
  'edit_film_shot',
  'write_film_shot_prompt',
  'sketch_film_shots',
  'draw_film_face',
  'speak_film_line',
  'check_film_continuity',
  'make_animatic',
  'build_rough_cut',
  'delete_edit',
  'delete_image',
  'delete_music',
  'delete_project',
  'save_recipe',
  'start_batch',
  'get_batch',
  'sizzle_capture',
  'list_sizzles',
  'get_sizzle',
  'save_sizzle_plan',
  'approve_sizzle_plan',
  'make_sizzle_assets',
  'sizzle_first_cut',
  'list_places',
  'show_in_app',
  'site_actions',
  'site_do'
]
// The rest of what IV Studio's tools can do, in boxes the model opens when a request needs one (open_toolbox). The
// everyday tools above go out with every round of every chat; each box would cost the person points on every message
// if it went out too, so a box only joins the chat that asked for it, and stays in it.
export const TOOLBOXES = {
  cast: {
    label: '角色和声音',
    use: 'making a new character or changing one (name, who they are, look, pictures), the ready-made characters, designing a voice from a description and giving it to a character, places to mention in prompts',
    tools: ['save_character', 'add_character_pictures', 'remove_character_picture', 'delete_character', 'list_ready_characters', 'install_ready_character', 'design_voice', 'keep_voice', 'list_lines', 'delete_line', 'list_cast', 'save_place']
  },
  film: {
    label: '影片细节',
    use: "a film's finer work: a director's note on one shot's prompt, variants of a prompt, putting an older prompt back, costumes for the cast, cinematography and a scene's coverage, the shot list as a table, the person's own picture as a role's face or their own recording as a shot's line, a film's reference files, how big its project file would be",
    tools: ['rework_film_shot', 'film_shot_variants', 'restore_film_shot_prompt', 'write_film_outfits', 'list_cinematography', 'add_cinematography', 'set_film_cinematography', 'set_scene_coverage', 'export_shot_list', 'use_film_face', 'use_film_recording', 'list_project_files', 'add_project_files', 'use_project_file', 'remove_project_file', 'estimate_project_file']
  },
  library: {
    label: '整理素材',
    use: "following and tidying what was made: one song's, sound's or picture's progress, stopping a set of pictures before the rest of it is asked for, renaming a shot or a song, every sound made so far, deleting a sound, a recipe or a website film, the recipes on the Dashboard, and the record of what was done before (the activity log)",
    tools: ['get_music', 'rename_music', 'list_sounds', 'get_sound', 'delete_sound', 'get_image', 'cancel_image', 'cancel_edit_export', 'rename_project', 'list_recipes', 'delete_recipe', 'delete_sizzle', 'list_activity']
  },
  smartcut: {
    label: '智能剪辑',
    use: 'Smart Cut (智能剪辑), the editor you drive yourself and that renders a finished video on the server: cuts on the beat of a song, speed ramps, camera moves, animated titles and lower thirds, captions from timed words, effects, ready-made styles',
    tools: ['shinobi_status', 'shinobi_setup', 'shinobi_tools', 'shinobi', 'shinobi_project']
  }
}
const BOX_OF = new Map(Object.entries(TOOLBOXES).flatMap(([box, b]) => b.tools.map((t) => [t, box])))
const isBox = (box) => typeof box === 'string' && Object.hasOwn(TOOLBOXES, box)
export const OPEN_TOOLBOX = {
  type: 'function',
  function: {
    name: 'open_toolbox',
    description: `Get more tools into this chat when the request needs them. Boxes: ${Object.entries(TOOLBOXES).map(([k, b]) => `${k}: ${b.use}`).join('. ')}. A box stays open for the rest of the chat.`,
    parameters: { type: 'object', properties: { box: { type: 'string', enum: Object.keys(TOOLBOXES) } }, required: ['box'] }
  }
}
// A question with answers to click. The chat shows it as a card and the turn ends there: what the person picks (or
// types instead) comes as their next message, so a card can wait as long as it likes, also through a reload.
export const ASK_PERSON = {
  type: 'function',
  function: {
    name: 'ask_person',
    description: "Ask the person to decide something, with 2 to 6 answers they can click. Use it EVERY time you need their choice, their OK or a missing detail before going on; never put such a question in plain words only. The options must be real, different and ready to act on (each one a full answer, in their language, no ids), the one you recommend first. They can always type something else, so don't add an \"other\" option. Call it last and alone: your turn ends with it, and their answer comes as their next message. Not for steps that cost points or delete: those tools show their own Allow card.",
    parameters: {
      type: 'object',
      properties: {
        question: { type: 'string', description: 'One short question' },
        options: { type: 'array', minItems: 2, maxItems: 6, items: { type: 'object', properties: { label: { type: 'string', description: 'The answer, a few words' }, note: { type: 'string', description: 'What it means or leads to, one short line (optional)' } }, required: ['label'] } },
        several: { type: 'boolean', description: 'true when they may pick more than one' }
      },
      required: ['question', 'options']
    }
  }
}
// What a call to ask_person asks, tidied: { question, options: [{ label, note }], several }, or null when it is not a
// question with at least two different answers.
export function questionOf(args) {
  const text = (v, max) => (typeof v === 'string' || typeof v === 'number' ? String(v).replace(/\s+/g, ' ').trim().slice(0, max) : '')
  const question = text(args?.question, 400)
  const options = []
  for (const o of Array.isArray(args?.options) ? args.options : []) {
    const label = text(o && typeof o === 'object' ? o.label : o, 120)
    if (label && !options.some((x) => x.label === label)) options.push({ label, note: text(o?.note, 200) })
  }
  return question && options.length >= 2 ? { question, options: options.slice(0, 6), several: args.several === true } : null
}
// What the assistant reads when the person answers its question: the question comes along, so an answer of two words
// still means something when the conversation before it has been cut short. picked: the options they clicked, or null
// when they typed something (which may be an answer, or something else entirely).
export function answerWords(q, text, picked = null) {
  if (picked) return `[Their answer to your question “${q.question}”] ${picked.join('; ')}`
  return `[You had asked “${q.question}” (${q.options.map((o) => o.label).join(' / ')}); they typed this instead of clicking an option] ${text}`
}
// Does a reply end by asking the person something? Its last sentence is a question, or a question with only a list
// of answers or a few words after it. A friendly "anything else?" is not one.
export function endsAsking(text) {
  const lines = String(text || '').replace(/```[\s\S]*?```/g, ' ').split('\n').map((l) => l.replace(/[*_`~#>]+/g, '').trim()).filter(Boolean)
  while (lines.length > 1 && /^([-•·]|\d+[.、)）]|[A-Za-z][.、)）]|[（(]?[一二三四五六]?[)）、])\s*\S/.test(lines.at(-1)) && !/[?？]/.test(lines.at(-1))) lines.pop()
  const m = /([^。！？!?\n]*[?？])["'”’」』)）\s]*([^?？]{0,30})$/.exec(lines.at(-1) || '')
  if (!m) return false
  return !/(还有|还需要|还想).{0,12}[吗么嘛]\s*[?？]$|(有什么|有啥|需要我).{0,6}(帮|做)[^，,]{0,6}[吗么的]\s*[?？]$|anything else|help you with/i.test(m[1])
}
const boxesFile = (dir) => path.join(dir, 'toolboxes.json')
export function readBoxes(dir) {
  try {
    const b = JSON.parse(fs.readFileSync(boxesFile(dir), 'utf8'))
    return Array.isArray(b) ? b.filter(isBox) : []
  } catch {
    return []
  }
}
function saveBoxes(dir, open) {
  try {
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(boxesFile(dir), JSON.stringify([...open]))
  } catch {
    /* the box is open for this turn all the same */
  }
}

const MAX_STEPS = 30
const CARD_WAIT_MS = 25000 // the extra round that turns a question in words into a card
const MAX_RESULT = 6000
// Smart Cut's own guides and tool list are what the model writes a timeline from: cut short, it would guess. The
// longest guide (the timeline contract) is about 41,000 characters.
const MAX_LONG_RESULT = 48000
// its other answers (a project with its saved timeline) may be long too, but not that long
const MAX_MID_RESULT = 16000
const resultLimit = (tool, args) => (tool === 'shinobi_tools' || (tool === 'shinobi' && args?.tool === 'read_guide') ? MAX_LONG_RESULT : tool === 'shinobi' || tool === 'site_actions' || tool === 'site_do' ? MAX_MID_RESULT : MAX_RESULT)
// A long answer is worth its room while it is being worked from. Later on in the chat it would be sent again with
// every round of every message, so what the conversation keeps of it is its beginning and a note.
const KEEP_WHOLE = 8 // the newest messages keep their full text
const OLD_RESULT = 1500
const KEEP_MESSAGES = 40

// The conversation as OpenAI's chat API wants it: every tool call has an id its result names, and arguments are text.
// see: the model takes pictures. A model's own reasoning (Gemini and others need it back with their tool calls) only
// goes to the model that wrote it.
export function openaiMessages(system, history, { model = '', see = false } = {}) {
  const out = [{ role: 'system', content: system }]
  let waiting = []
  history.forEach((m, i) => {
    if (m.role === 'assistant') {
      const calls = (m.tool_calls || []).map((c, k) => ({ id: c.id || `call_${i}_${k}`, type: 'function', function: { name: c.function?.name || '', arguments: JSON.stringify(argsOf(c)) } }))
      waiting = calls.map((c) => c.id)
      out.push({ role: 'assistant', content: m.content || (calls.length ? null : ''), ...(calls.length ? { tool_calls: calls } : {}), ...(m.reasoning_details && m.by === model ? { reasoning_details: m.reasoning_details } : {}) })
    } else if (m.role === 'tool') out.push({ role: 'tool', tool_call_id: waiting.shift() || `call_${i}`, content: m.content })
    else if (m.images?.length && see) out.push({ role: 'user', content: [{ type: 'text', text: m.content }, ...m.images.map((d) => ({ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${d}` } }))] })
    // a picture for a model that can't see is only its note, which would puzzle it
    else if (!m.fromTool) out.push({ role: 'user', content: m.content })
  })
  return out
}

// ---------- making it fit ----------
// The relay turns down a request whose conversation is longer than it takes for the model (room: characters of the
// messages as JSON), and a conversation that is too long once would be turned down with every message after it. So
// what goes out is made to fit. What can be looked up again goes first (what older steps answered and were sent),
// then the oldest exchanges; the person's words and the newest steps go last. The history on disk is left as it is.
const LAST_BYTES = 60000 // the relay keeps the newest message in a place of 65,535 bytes, three to a Chinese character
const SPARE = 500
const TAKEN_OUT = '… (the rest was taken out to make room; call the tool again if you need it)'
const bytes = (t) => Buffer.byteLength(t, 'utf8')
const cutBytes = (t, max) => (bytes(t) <= max ? t : Buffer.from(t).subarray(0, Math.max(0, max)).toString('utf8').replace(/\uFFFD+$/, ''))
const byPerson = (m) => m.role === 'user' && !m.fromTool

// A message of the person's within max bytes: the words of the files they attached (agentchat.js withAttachments) are
// cut, the long ones alike and the short ones left whole; their own words only when that isn't enough.
const FILE_WORDS = /^<<<\n([\s\S]*?)\n>>>$/gm
export function lessAttached(text, max = LAST_BYTES) {
  if (bytes(text) <= max) return text
  const files = [...text.matchAll(FILE_WORDS)].map((m) => bytes(m[1])).sort((a, b) => a - b)
  let left = Math.max(0, max - (bytes(text) - files.reduce((n, x) => n + x, 0)) - files.length * 100)
  let most = 0
  files.forEach((n, i) => {
    most = Math.max(0, Math.floor(left / (files.length - i)))
    left -= Math.min(n, most)
  })
  const out = text.replace(FILE_WORDS, (all, t) => (bytes(t) > most ? `<<<\n${cutBytes(t, most)}\n… (cut here: too long to be sent whole; ask them for the part you need)\n>>>` : all))
  return bytes(out) > max ? `${cutBytes(out, max - 30)}\n… (cut here)` : out
}

export function roomy(system, history, { model = '', see = false, room = 0 } = {}) {
  let h = history.map((m) => (byPerson(m) && typeof m.content === 'string' ? { ...m, content: lessAttached(m.content) } : m))
  const build = () => openaiMessages(system, h, { model, see })
  // a picture goes out as a link where there is a limit (server/src/relay.rs pack), so it counts as one
  const size = () => JSON.stringify(build(), (k, v) => (k === 'url' && typeof v === 'string' && v.startsWith('data:') ? 'x'.repeat(200) : v)).length
  const fits = () => !room || size() <= room - SPARE
  if (fits()) return build()
  const each = (pick, change) => {
    for (let i = 0; i < h.length && !fits(); i++) if (pick(h[i], i)) h[i] = change(h[i])
  }
  const old = (i) => i < h.length - KEEP_WHOLE
  const told = (m) => m.role === 'tool' && typeof m.content === 'string'
  // what a timeline is written from (Smart Cut's guides): given up after everything else that can be looked up again
  const guide = (m) => told(m) && /^shinobi/.test(m.tool_name || '') && m.content.length > MAX_MID_RESULT
  const cut = (n) => (m) => (m.content.length > n + 200 ? { ...m, content: `${m.content.slice(0, n)}\n${TAKEN_OUT}` } : m)
  // what a finished call was sent with (a whole timeline, a script)
  const bare = (n) => (m) => ({ ...m, tool_calls: m.tool_calls.map((c) => (JSON.stringify(argsOf(c)).length > n ? { ...c, function: { ...c.function, arguments: '{"left_out":"what this call was sent with was taken out to make room"}' } } : c)) })
  each((m, i) => told(m) && old(i) && !guide(m), cut(OLD_RESULT))
  each((m, i) => old(i) && m.tool_calls?.length, bare(800))
  each((m, i) => told(m) && old(i), cut(OLD_RESULT))
  each((m, i) => told(m) && old(i), cut(300))
  each((m, i) => told(m) && i < h.length - 3 && !guide(m), cut(OLD_RESULT))
  // the oldest exchanges, each from the message that began it
  while (!fits()) {
    const next = h.findIndex((m, i) => i > 0 && byPerson(m))
    if (next < 0) break
    h = h.slice(next)
  }
  each((m, i) => told(m) && i < h.length - 1 && !guide(m), cut(OLD_RESULT))
  if (fits()) return build()
  // one message's own turn fills it: the oldest steps of it as a line saying what was done, so nothing is done (and
  // paid for) a second time; then whatever is left, all cut alike
  const start = h
  const even = (n) => start.map((m) => (told(m) ? cut(n)(m) : byPerson(m) ? { ...m, content: lessAttached(m.content, Math.max(3000, n * 3)) } : m.role === 'assistant' ? { ...(m.tool_calls?.length ? bare(Math.max(200, n))(m) : m), content: String(m.content || '').slice(0, Math.max(400, n)) } : m))
  let [lo, hi] = [200, 48000]
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    h = even(mid)
    if (fits()) lo = mid
    else hi = mid - 1
  }
  h = even(lo)
  const done = []
  while (!fits()) {
    const from = h.findIndex((m) => m.role === 'assistant')
    const to = h.findIndex((m, i) => i > from && m.role === 'assistant')
    if (from < 0 || to < 0) break
    done.push(...(h[from].tool_calls || []).map((c) => c.function?.name))
    h = [...h.slice(0, from), ...h.slice(to)]
    const p = h.findLastIndex((m, i) => i < from && byPerson(m))
    if (p >= 0) h[p] = { ...h[p], content: `${String(h[p].content).replace(/\n\n\[Already done for this message[^\]]*\]$/, '')}\n\n[Already done for this message, so don't do it again: ${done.join(', ')}. What came of it was taken out to make room; look with get or list if you need it.]` }
  }
  return build()
}

// An MCP tool as a function definition (its description cut down; the schema as it is).
export const toFunction = (t) => ({ type: 'function', function: { name: t.name, description: String(t.description || '').replace(/\s+/g, ' ').slice(0, 700), parameters: t.inputSchema || { type: 'object', properties: {} } } })

// A long JSON result made shorter by leaving out detail, never whole entries: cut off at a length, a list of three
// characters read as two. Long texts are cut, then deep parts become a count, until it fits.
export function shorten(text, max = MAX_RESULT) {
  if (text.length <= max) return text
  let data
  try {
    data = JSON.parse(text)
  } catch {
    return null
  }
  const slim = (v, words, depth) => {
    if (typeof v === 'string') return v.length > words ? `${v.slice(0, words)}…` : v
    if (!v || typeof v !== 'object') return v
    if (depth <= 0) return Array.isArray(v) ? `(${v.length} items)` : '(details left out)'
    if (Array.isArray(v)) return v.map((x) => slim(x, words, depth - 1))
    return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null && x !== '' && !(Array.isArray(x) && !x.length)).map(([k, x]) => [k, slim(x, words, depth - 1)]))
  }
  for (const [words, depth] of [[240, 6], [120, 4], [80, 3], [50, 2]]) {
    const out = JSON.stringify(slim(data, words, depth))
    if (out.length <= max) return out
  }
  return null
}

// A tool's result as text for the model (and any pictures it returned, for a model that sees).
// What a tool left that the person can have right there in the chat: something to take away (the zip for other
// editors, a finished export: a download row, on the website the only way to get at a file made on the server) or
// something to hear (a spoken line, the candidate voices of a design: a player each).
const short = (t, n = 28) => (String(t || '').length > n ? `${String(t).slice(0, n)}…` : String(t || ''))
export function madeFiles(tool, text) {
  let r = null
  try { r = JSON.parse(text) } catch { return [] }
  if (!r || typeof r !== 'object') return []
  const named = (file) => String(file).split(/[\\/]/).pop()
  const sound = (file, name) => (typeof file === 'string' && file ? [{ path: file, name, kind: 'sound' }] : [])
  if (tool === 'design_voice') return (Array.isArray(r.candidates) ? r.candidates : []).flatMap((c) => sound(c.file, `第 ${c.number} 版`))
  if (tool === 'speak_line') return sound(r.file, `“${short(r.text)}”`)
  if (tool === 'speak_film_line') return sound(r.file, '这个镜头的台词')
  // an action of the site (siteactions.js) names what it has for the person
  if (tool === 'site_do') return (Array.isArray(r.handOver) ? r.handOver : []).filter((f) => typeof (f?.path || f?.url) === 'string').map((f) => ({ ...(f.path ? { path: f.path } : { url: f.url }), name: String(f.name || named(f.path || f.url)), kind: f.kind || 'file' })).slice(0, 8)
  const file = tool === 'export_edit_for_editors' ? r.zip : (tool === 'export_edit' || tool === 'get_edit_export') && r.state === 'done' ? r.file : tool === 'get_edit_export' ? r.lastFinished?.file : null // (or the last one that finished, when none is running)
  return typeof file === 'string' && file ? [{ path: file, name: named(file), kind: /\.zip$/i.test(file) ? 'file' : 'video' }] : []
}
// see: the model takes pictures. One that doesn't is told so, or it would make up what the picture shows.
export function toolResult(result, max = MAX_RESULT, see = true) {
  const parts = []
  const images = []
  for (const c of result?.content || []) {
    if (c.type === 'text') parts.push(c.text)
    else if (c.type === 'image' && c.data) (images.push(c.data), parts.push(see ? '[a picture, shown to you below]' : "[a picture. You can't look at pictures, so don't say what is in it]"))
    else parts.push(`[${c.type}]`)
  }
  if (!parts.length && result?.structuredContent) parts.push(JSON.stringify(result.structuredContent))
  let text = parts.join('\n').trim() || '(no result)'
  text = shorten(text, max) || text
  if (text.length > max) text = `${text.slice(0, max)}\n… (cut here; ask a narrower question for the rest)`
  return { text: result?.isError ? `Error: ${text}` : text, images, error: !!result?.isError }
}

// Tool-call arguments arrive as a JSON string, or now and then as an object.
export function argsOf(call) {
  let a = call?.function?.arguments
  if (typeof a === 'string') {
    try {
      a = JSON.parse(a)
    } catch {
      return {}
    }
  }
  // "null", a number or a list is not a set of arguments
  return a && typeof a === 'object' && !Array.isArray(a) ? a : {}
}
// Arguments that are text but not JSON: the answer ran out of room in the middle of them. What there is of them must
// not be run as if it were the whole call (argsOf reads them as no arguments at all).
export function argsBroken(call) {
  const a = call?.function?.arguments
  if (typeof a !== 'string' || !a.trim()) return false
  try {
    JSON.parse(a)
    return false
  } catch {
    return true
  }
}
// What the model said, as text. Usually a string; some models answer with a list of parts, their thinking among them,
// which isn't shown (nor is thinking left in the text between <think> marks).
export function saidOf(content) {
  const text = typeof content === 'string' ? content : Array.isArray(content) ? content.map((p) => (typeof p === 'string' ? p : p && (p.type === 'text' || p.type === 'output_text' || !p.type) && typeof p.text === 'string' ? p.text : '')).join('') : ''
  return text.replace(/<think>[\s\S]*?(<\/think>|$)/gi, '').trim()
}

const historyFile = (dir) => path.join(dir, 'history.json')
export function readHistory(dir) {
  try {
    const h = JSON.parse(fs.readFileSync(historyFile(dir), 'utf8'))
    return Array.isArray(h) ? h : []
  } catch {
    return []
  }
}
// The newest messages, starting at one of the person's (so a tool result never loses the call it answers);
// pictures are dropped from older messages.
export function trimHistory(h, keep = KEEP_MESSAGES) {
  const person = (m) => m.role === 'user' && !m.fromTool
  let out = h.slice(-keep)
  let first = out.findIndex(person)
  // one long turn fills all of it: it is kept whole, from the message that began it
  if (first < 0 && out.length < h.length) {
    out = h.slice(Math.max(0, h.findLastIndex(person)))
    first = out.findIndex(person)
  }
  // an answer to the assistant's question means little without the request it belongs to: back to that request, as
  // long as it isn't too far away (the answer carries its question either way)
  if (first >= 0 && out[first].answer) {
    const at = h.length - out.length + first
    const asked = h.slice(0, at).findLastIndex((m) => person(m) && !m.answer)
    if (asked >= 0 && h.length - asked <= keep * 2) {
      out = h.slice(asked)
      first = 0
    }
  }
  out = first > 0 ? out.slice(first) : first < 0 ? out.slice(Math.max(0, out.findIndex((m) => m.role !== 'tool' && !m.fromTool))) : out
  return out.map((m, i) => {
    if (i < out.length - 4 && m.images) m = { ...m, images: undefined }
    // a long tool answer from a while back (a guide that was read, a long list): its beginning, and how to get the rest
    if (i < out.length - KEEP_WHOLE && m.role === 'tool' && typeof m.content === 'string' && m.content.length > MAX_RESULT) m = { ...m, content: `${m.content.slice(0, OLD_RESULT)}\n… (the rest of this long answer is no longer kept in the conversation: call the tool again if you need it)` }
    // so with the words of a file the person attached (agentchat.js withAttachments)
    if (i < out.length - KEEP_WHOLE && m.role === 'user' && typeof m.content === 'string' && m.content.length > MAX_RESULT) m = { ...m, content: m.content.replace(/^<<<\n([\s\S]*?)\n>>>$/gm, (all, t) => (t.length > OLD_RESULT ? `<<<\n${t.slice(0, OLD_RESULT)}\n… (the rest of this file is no longer kept in the conversation: ask for it again if you need it)\n>>>` : all)) }
    return m
  })
}

// One message's turn. server: { command, args, env } for IV Studio's MCP server. emit(e): the chat's events
// (step, stepError, say, end, usage, and act: where a step happens, follow.js). see: the model takes pictures.
// watch(id): awaited before a step that shows somewhere runs, so a window following the assistant can get there first
// (it resolves at once when nobody is watching). asking(): is the call that is running waiting for the person's Allow
// (so, stopped now, it was certainly not done). answer: this message answers the assistant's question. round and connect are for tests.
// Returns { done: Promise<{ ok, error }>, cancel() }.
// what a model that takes no pictures is told (the rules above it speak of looking at them)
const NO_EYES = "The text model you run on takes no pictures. grab_frame still saves the frame as a file you can use, but you can't see it, nor any picture they attach. Never describe or judge a picture or a video by its looks: go by the words it was made from, or ask them. If they want you to look at something, say this text model can't, and that an administrator can pick one that can under 设置."
// one step may take this long: up to 10 minutes on its Allow card, then up to 15 at work
const STEP_MS = 28 * 60 * 1000
// room: the longest conversation the relay takes for this model, in characters (0: no limit).
export function siteTurn({ server, dir, system, text, model, see = false, room = 0, emit = () => {}, watch = null, asking = () => false, answer = false, round = chatRound, connect = null, maxSteps = MAX_STEPS }) {
  const ctl = new AbortController()
  let client = null
  const rules = see ? system : `${system}\n\n${NO_EYES}`
  const send = (extra = []) => roomy(rules, [...history, ...extra], { model, see, room })
  let history = null
  const done = (async () => {
    const totals = { input: 0, output: 0, cached: 0 }
    let pictures = [] // after all of an answer's results: a picture between two results is refused
    // The turn ends before the model's last word (stopped, the relay failed, out of time): what it did so far is
    // kept, so the next message goes on from there instead of doing it all again. Every call gets an answer (a
    // conversation with a call left open is refused), and the model is told which ones were never run.
    const cut = () => {
      if (!history) return
      const a = history.findLastIndex((m) => m.role === 'assistant')
      const open = a < 0 ? [] : (history[a].tool_calls || []).slice(history.slice(a + 1).filter((m) => m.role === 'tool').length)
      for (const c of open) history.push({ role: 'tool', content: 'Error: not done. The turn was stopped before this call was run.', tool_name: c.function?.name })
      history.push(...pictures.splice(0))
      save(dir, history)
    }
    const stopped = () => (cut(), { ok: false, error: '已停止。' })
    try {
      client = connect ? await connect() : await openServer(server)
      const all = new Map((await client.listTools()).tools.map((t) => [t.name, toFunction(t)]))
      // the everyday tools, and the boxes this chat has opened so far
      const open = new Set(readBoxes(dir))
      const offered = new Set(SITE_TOOLS)
      for (const box of open) for (const t of TOOLBOXES[box].tools) offered.add(t)
      // a member's assistant has no boxes to open
      const boxes = Object.values(TOOLBOXES).some((b) => b.tools.some((n) => all.has(n)))
      const offer = () => [...[...offered].filter((n) => all.has(n)).map((n) => all.get(n)), ...(boxes ? [OPEN_TOOLBOX] : []), ASK_PERSON]
      const openBox = (box) => {
        open.add(box)
        for (const t of TOOLBOXES[box].tools) offered.add(t)
        saveBoxes(dir, open)
        return TOOLBOXES[box].tools.filter((n) => all.has(n))
      }
      history = trimHistory(readHistory(dir))
      history.push({ role: 'user', content: text, ...(answer ? { answer: true } : {}) })
      const failed = new Set() // tool calls that failed this turn, as tool + arguments
      // a step that was not done. told: what the model reads. plain: what the person reads, when the model's words
      // are not for them (stepProblem knows the usual ones)
      const no = (told, plain = null) => ({ text: `Error: ${told}`, images: [], error: true, plain })
      let n = 0
      const questionIn = (c) => (c.function.name === 'ask_person' && !argsBroken(c) ? questionOf(argsOf(c)) : null)
      const usage = (j) => {
        const u = j.usage || {}
        totals.input += u.prompt_tokens || 0
        totals.output += u.completion_tokens || 0
        totals.cached += u.prompt_tokens_details?.cached_tokens || 0
        return u
      }
      const SHOWN = 'The question and its options are on their screen. Their next message is usually the answer; if it is about something else, deal with that first, then ask again if you still need to know.'
      // the turn ends with the question on the person's screen
      const askThem = (q) => {
        save(dir, history)
        emit({ type: 'choice', ...q })
        emit({ type: 'usage', turn: totals })
        emit({ type: 'end', ok: true, text: '' })
        return { ok: true, error: null }
      }
      // A reply that ends by asking in plain words: one short extra round to put that question on a card. The reply is
      // already on screen, so whatever goes wrong here (a slow relay, a model that won't) only leaves it as it is.
      const asCard = async (said) => {
        try {
          const messages = send([{ role: 'user', content: '[Not from the person: a note from the website. If your last reply asks them to choose, confirm or fill in something, call ask_person now with that same question, word for word, and the answers they can click, your recommendation first. If it does not, or it cannot be answered by picking, reply OK.]' }])
          const j = await round({ model, messages, tools: [ASK_PERSON], signal: AbortSignal.any([ctl.signal, AbortSignal.timeout(CARD_WAIT_MS)]) })
          usage(j)
          const m = j.choices?.[0]?.message || {}
          const call = (Array.isArray(m.tool_calls) ? m.tool_calls : []).find((c) => c?.function && questionIn(c))
          if (!call || ctl.signal.aborted) return null
          history[history.length - 1] = { role: 'assistant', content: said, tool_calls: [call], ...(m.reasoning_details ? { reasoning_details: m.reasoning_details, by: model } : {}) }
          history.push({ role: 'tool', content: SHOWN, tool_name: 'ask_person' })
          return questionIn(call)
        } catch {
          return null
        }
      }
      for (let step = 0; ; step++) {
        if (ctl.signal.aborted) return stopped()
        const j = await round({ model, messages: send(), tools: offer(), signal: ctl.signal })
        const m = j.choices?.[0]?.message || {}
        const u = usage(j)
        emit({ type: 'usage', context: u.prompt_tokens || 0, model })
        const calls = (Array.isArray(m.tool_calls) ? m.tool_calls : []).filter((c) => c?.function?.name && typeof c.function.name === 'string')
        const said = saidOf(m.content)
        history.push({ role: 'assistant', content: said, ...(calls.length ? { tool_calls: calls } : {}), ...(m.reasoning_details ? { reasoning_details: m.reasoning_details, by: model } : {}) })
        if (said && calls.length) emit({ type: 'say', text: said })
        // at the step limit a question still goes through: it ends the turn by itself
        if (!calls.length || (step >= maxSteps && !questionIn(calls[0]))) {
          if (calls.length) history.pop() // calls nobody answered can't be sent back
          // no words and nothing done: not an answer. It isn't kept (an empty message is refused by some models)
          const nothing = !calls.length && !said && !n
          if (nothing) history.pop()
          // no words after the work: what the person reads is what the conversation keeps
          else if (!calls.length && !said) history[history.length - 1].content = '好了。'
          save(dir, history)
          const cutOff = j.choices?.[0]?.finish_reason === 'length'
          if (!calls.length && said && !cutOff && endsAsking(said)) {
            emit({ type: 'say', text: said })
            const q = await asCard(said)
            if (q) return askThem(q)
          }
          emit({ type: 'usage', turn: totals })
          if (calls.length) return { ok: false, error: `做了 ${maxSteps} 步还没有做完，先停下了。可以把事情拆开，一次说一件。` }
          if (nothing) return { ok: false, error: '模型这次没有回答。请再说一遍；总是这样的话，在聊天框下面换一个模型。' }
          // out of room in the middle of its answer
          const short = said && cutOff
          emit({ type: 'end', ok: true, text: said ? `${said}${short ? '\n\n（回答太长，到这里被截断了。可以说“接着说”。）' : ''}` : '好了。' })
          return { ok: true, error: null }
        }
        pictures = []
        for (const call of calls) {
          const tool = call.function.name
          const id = `step-${++n}`
          // stopped: what was not started is not shown as a step
          if (ctl.signal.aborted) return stopped()
          const args = argsOf(call)
          if (tool === 'ask_person') {
            const q = questionIn(call)
            const rest = calls.slice(calls.indexOf(call) + 1)
            history.push({ role: 'tool', content: q ? SHOWN : 'Error: nothing was shown. ask_person needs a question and at least two different options, each with a label. Ask again.', tool_name: tool })
            // what was to follow the question waits for the answer, also when the question itself went wrong
            for (const c of rest) history.push({ role: 'tool', content: `Error: not done. ${q ? 'You asked the person first; do this after their answer, if it still fits.' : 'It came after a question that was not shown. Ask that question again first.'}`, tool_name: c.function.name })
            if (!q) break
            history.push(...pictures.splice(0))
            return askThem(q)
          }
          const box = tool === 'open_toolbox' ? String(args.box || '') : ''
          const known = tool === 'open_toolbox' || (all.has(tool) && (offered.has(tool) || BOX_OF.has(tool)))
          emit({ type: 'step', tool, id, ...(isBox(box) ? { box: TOOLBOXES[box].label } : {}), ...(known ? {} : { unknown: true }), ...(tool === 'site_do' && typeof args.action === 'string' ? { action: args.action } : {}) })
          let out
          let whole = '' // the tool's own text, before it was shortened for the model
          const key = `${tool} ${JSON.stringify(args)}`
          if (argsBroken(call)) out = no("this call's arguments were not complete JSON: your answer was cut off, most likely because it got too long. Nothing was run. Send the call again with less in it, or split the work into several smaller calls.", '这一步的内容太长，没有传完整，没有做。')
          else if (tool === 'open_toolbox' && boxes) {
            out = isBox(box)
              ? { text: `The ${box} box is open. You now also have: ${openBox(box).join(', ')}. Go on with what they asked.`, images: [], error: false }
              : no(`there's no box called "${box}". The boxes are ${Object.keys(TOOLBOXES).join(', ')}.`, '助手想拿一组这里没有的工具。')
          } else {
            // a tool from a box that isn't open yet, called by name: the box opens and the call goes through
            if (!offered.has(tool) && BOX_OF.has(tool) && all.has(tool)) openBox(BOX_OF.get(tool))
            if (!offered.has(tool) || !all.has(tool)) out = no(`there's no tool called ${tool} here. Use one of the tools you were given${boxes ? `, or open_toolbox for more (${Object.keys(TOOLBOXES).join(', ')})` : ''}.`, '助手想用一个这里没有的功能，没有做。')
            else if (failed.has(key)) out = no('you already tried exactly this and it failed. Change what you send, or answer the person in words now.', '同样的做法刚才已经失败过，没有再做一遍。')
            else {
              // where this step happens (follow.js): the window goes there and points at it, then the step runs
              // a website action is followed, and told to the pages, under its own name
              const what = tool === 'site_do' ? String(args.action || tool) : tool
              const given = tool === 'site_do' ? args.args || {} : args
              const before = placeOf(what, given, null)
              if (before) {
                emit({ type: 'act', phase: 'start', id, tool: what, place: before })
                if (watch) await watch(id)
                // stopped while the window was on its way: this step was never done, and says so
                if (ctl.signal.aborted) {
                  emit({ type: 'stepError', id, text: '已停止，这一步没有做。' })
                  emit({ type: 'act', phase: 'fail', id, tool: what, place: before })
                  return stopped()
                }
              }
              let raw = null
              try {
                raw = await client.callTool({ name: tool, arguments: args }, undefined, { timeout: STEP_MS })
                out = toolResult(raw, resultLimit(tool, args), see)
              } catch (e) {
                // stopped while it ran. Looking was simply cut short, and a step still waiting for its Allow was never
                // done. Anything else may have gone through all the same (a generation that was started goes on by
                // itself), and the model must not do it a second time without looking
                const looked = CHAT_READS.test(tool) || (tool === 'site_do' && actionReads(args.action))
                out = !ctl.signal.aborted
                  ? e.code === -32001 && !looked
                    ? no('this took too long and was not waited for any more. It may have been done, or still be going on: look (get or list) before you do it again, above all when it costs points.', '这一步等得太久，没有等到结果。它可能已经做了，也可能还在做。')
                    : no(e.message)
                  : CHAT_READS.test(tool) || (tool === 'site_do' && actionReads(args.action))
                    ? no('the person pressed Stop while this was running.', '已停止，这一步没有做完。')
                    : asking()
                      ? no('the person pressed Stop instead of answering the Allow card, so this was not done.', '已停止，这一步没有做。')
                      : no('the person pressed Stop while this was running. It may have been done all the same: look (get or list) before you do it again.', '已停止。这一步当时正在做，可能已经做了。')
              }
              // (what the person types on a card is no part of the call: a password they mistyped can be tried again)
              if (out.error && !(tool === 'site_do' && actionOf(args.action)?.asks === 'account')) failed.add(key)
              // something was changed since: what could not be done before may be possible now (a film that had things missing)
              else if (!out.error && tool === 'site_do' && !actionReads(args.action)) failed.clear()
              // the result as the tool gave it (what the model gets may have been shortened): what it made is known
              // now (a new edit, a new character), so the place may be a new one, and a file may be there to hand over
              whole = out.error ? '' : (raw?.content || []).find((c) => c.type === 'text')?.text || ''
              const after = out.error ? null : placeOf(what, given, resultOf(whole))
              // told for every step, with a place or without: a page that lists what was made reads its list again
              emit({ type: 'act', phase: out.error ? 'fail' : 'done', look: CHAT_READS.test(tool) || (tool === 'site_do' && actionReads(args.action)), id, tool: what, place: after || before || null })
            }
          }
          if (out.error) {
            // the tool's own words as they are; the plumbing's (arguments of the wrong shape, no such tool) said
            // plainly, with what the model was told kept as the step's detail
            const told = out.text.replace(/^Error:\s*/, '')
            const plain = out.plain || stepProblem(told)
            emit({ type: 'stepError', id, text: plain || told, ...(plain ? { detail: told } : {}) })
          } else {
            const made = madeFiles(tool, whole)
            if (made.length) emit({ type: 'file', files: made })
          }
          history.push({ role: 'tool', content: out.text, tool_name: tool })
          if (out.images.length && see) pictures.push({ role: 'user', content: `(The picture from ${tool}.)`, images: out.images.slice(0, 2), fromTool: true })
        }
        history.push(...pictures.splice(0))
      }
    } catch (e) {
      cut()
      if (ctl.signal.aborted) return { ok: false, error: '已停止。' }
      return { ok: false, error: /tool|function/i.test(e.message) && e.status ? `${model} 不能使用工具，做不了助手。请在聊天框下面换一个模型。（${e.message}）` : e.message }
    } finally {
      await client?.close?.().catch(() => {})
    }
  })()
  return {
    done,
    cancel() {
      ctl.abort()
      client?.close?.().catch(() => {})
    }
  }
}

function save(dir, history) {
  try {
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(historyFile(dir), JSON.stringify(trimHistory(history)))
  } catch {
    /* a full drive shouldn't end the turn */
  }
}

async function openServer(server) {
  const client = new Client({ name: 'yiyu-assistant', version: '1.0.0' })
  await client.connect(new StdioClientTransport({ command: server.command, args: server.args, env: { ...process.env, ...server.env }, stderr: 'ignore' }))
  return client
}
