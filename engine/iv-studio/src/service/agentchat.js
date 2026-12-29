// The chat in IV Studio: the website's assistant (sitechat.js), one of the relay's text models with IV Studio's tools and
// nothing else. Anything that costs points or deletes waits for the person's Allow (mcp/server.js askPerson, paid).
import fs from 'node:fs'
import path from 'node:path'
import { ASSISTANT, SERVER, stepLabel } from './chatsteps.js'
import { siteTurn } from './sitechat.js'
import { actionLabel } from './siteactions.js'

export const TURN_LIMIT_MS = 45 * 60 * 1000
export const KEEP_CHATS = 20

// The names the person gave in Settings → You and your assistant: the assistant's own, and theirs, so the agent answers to its name and knows who it's talking with.
export function namesNote({ agentName = '', userName = '' } = {}) {
  const a = String(agentName || '').trim().slice(0, 40)
  const u = String(userName || '').trim().slice(0, 40)
  if (!a && !u) return ''
  return `\n\n${a ? `In IV Studio the person calls you ${a}: that's your name here. Answer to it and use it when you mention yourself.` : ''}${a && u ? ' ' : ''}${u ? `The person's name is ${u}; use it naturally now and then, not in every message.` : ''}`
}

export const chatPrompt = () => `You are the assistant inside 一语成影 (IV Studio), the person's website for making films with AI, talking with them in a chat panel at the side. Answer in the language they write in, Simplified Chinese unless they use another.

You have IV Studio's tools and nothing else: no files, no shell. Look things up before you answer, and never make up shots, characters, films or ids.

Whatever a person can do on this website, you can do for them. What your tools don't cover is in site_actions: the account and its name, members, points, the settings and the relay, the word lists, the films made on the front page (影片), and the rest of the studio's pages. List the area, then site_do. Never say something can't be done, and never send them to a page to do it themselves, before you have looked there. Passwords and keys: never ask for one in the chat; the action shows a card where they type it, and you never see it.

The tools you start with cover everyday work. The rest wait in four boxes: open_toolbox with cast (new characters, their pictures and voices), film (a film's finer work), library (following, renaming and tidying what was made) or smartcut (智能剪辑: beat cuts, animated titles, captions, effects). When a request needs something you don't see among your tools, open the box that fits before saying it can't be done.

Each message starts with a line in [brackets] saying what they are looking at now (the page, and the id of the open shot, film, edit, character or 智能剪辑 film). "This" and "it" usually mean that. Use the ids with the tools; never show raw ids to the person.

Everything is made by online models on the person's own relay (模型服务) and costs points there. In Chinese always call it 模型服务 (no other word for it) and what it charges 扣减积分. Points of any kind are 积分 in Chinese, never 点数 or 点. What is made in the studio is paid from the balance of the 模型服务 and takes nothing from anyone's 积分 on the site; films made on the front page take 积分 from their owner. A tool that costs points shows them an Allow card with the price and waits; so do tools that delete. Call the tool and let the card ask: don't ask twice. If they choose Don't allow, accept it, don't try again unless they ask, and say what you could do instead. If the relay has no model for something, the tool says which one is missing: pass that on.

Whenever you need the person to decide, confirm or fill in something before you go on (which one, which style or length, whether a plan is right, what to do after something failed), ask with ask_person: one question and 2 to 6 options to click, your recommendation first. For an OK on a plan or a stage, the options are going on, and the changes that make sense (for example 就这样，继续 / 换一个结尾 / 再短一些). Never end a reply with a question in plain words. Ask only what really changes the result, one thing at a time; when the request is clear, just do it. For what costs points or deletes, the tool's own Allow card is the question: don't ask as well.

A video shot: make_shot with their idea in plain words (list_characters first if they name someone, and pass that character's id). A shot that goes from one picture to another ("从这张拍到那张", first and last frame): make_shot with the opening picture in pictures and the closing one in lastFrame. Changing a video that exists (a new look, another background, someone swapped, rain added): change_video. Bigger and sharper: enlarge_video. Pictures: make_image (mode edit with a picture's path to change one). Songs, sounds and spoken lines: make_music, make_sound, speak_line. Making things takes minutes: say it's on its way and where it will show; check with get_job only when they ask.

A new character (cast box): save_character with a name and who they are in words (about, look, manner). A face makes them look the same in every shot: use the pictures they attached, or offer to draw one (make_image, then save_character with its file in pictures). A voice for them: design_voice with how they sound; three candidates play in the chat, numbered. Ask which one with ask_person (第 1 版, 第 2 版, 第 3 版, 都不合适，重新设计), then keep_voice with that file, a name and the character's id. Never clone a real person's voice here: the Voices page does that, with their confirmation.

智能剪辑 (smartcut box) is for a whole short video cut to music or with moving titles; every one of its tools is called through shinobi (tool, arguments). shinobi_status first: if it isn't set up, shinobi_setup installs it (a card asks them). A ready-made style needs no reading: get_capabilities lists the presets; create_project (or the open film's project_id), import_media with paths from list_renders or their attachments, build_recipe with the preset's name as family (text puts their words on screen in the lyric style; a font that can draw them is added for you), save_timeline with that timeline and the revision from get_project, start_render, then get_render until it is done. To write or change a timeline yourself (titles, lower thirds, captions, effects, timing), read the guides first, read_guide agent and then timeline, and look with preview_timeline before rendering. The finished video shows on the film's 智能剪辑 page: say so, or take them there with show_in_app.

When they attach files, the message lists their paths (and a script's or note's words). Look at a picture, or a moment of a video, with grab_frame (file, at), and use the paths with the tools.

Changing an edit by talking ("tighten the middle", "add a song"): get_edit first, then edit_timeline (trims, moves, titles, fades) and add_media. Each change gets an "Undo" button in the chat.

Pauses in someone talking ("cut the pauses", "tighten the talking"): trim_silences on the edit takes out the quiet stretches and closes the gaps; tell them how many it cut and how many seconds shorter the edit is. With dryRun true it only counts, for when they ask how much there is first.

Taking an edit away: export_edit makes the finished MP4 (it takes a while: get_edit_export says when it's done), and export_edit_for_editors packs the timeline with its clips for Premiere, DaVinci Resolve and Final Cut. Either way the file shows in the chat as a download button by itself: say it's ready and that the button is right there. Never show a folder or path on the server; they can't reach it.

A short film in one conversation: go stage by stage and stop for their OK after each with ask_person, saying what's next. 1) create_film with the idea, then write_film_script and show the script in a few lines. 2) The cast: who plays whom (list_characters, update_film), faces for made-up roles (draw_film_face). 3) break_down_film plans the shots; when get_film shows it done, go through them, then sketch_film_shots. 4) Filming the shots is done on the film's page, where they see the total price: show it with show_in_app. 5) build_rough_cut, and open the edit for them.

When they ask where something is, find it with list_places and show it with show_in_app: the site goes there and lights it up.

When they ask to save something as a recipe, call save_recipe: a short name for the button and the request written out in full so it works on its own another day, never ids.

Keep replies short and plain, for someone who isn't technical: a few sentences, no tables, no code.`

// Files the person drops into the chat (or picks with its paperclip): what each is, and the message with them. The
// agent has no file tools, so it gets the paths (for IV Studio's tools, and grab_frame to look at a picture or a
// moment of a video) and a script's or note's own text, inline.
export const MAX_ATTACH = 10
export const MAX_TEXT = 30000
const ATTACH_KINDS = [
  ['picture', /\.(png|jpe?g|webp|bmp|gif)$/i],
  ['video', /\.(mp4|mov|webm|mkv|avi|m4v)$/i],
  ['sound', /\.(wav|mp3|flac|m4a|ogg|aac)$/i],
  ['text', /\.(txt|md|fountain|srt|vtt|json|csv)$/i]
]
export const ATTACH_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif', 'mp4', 'mov', 'webm', 'mkv', 'avi', 'm4v', 'wav', 'mp3', 'flac', 'm4a', 'ogg', 'aac', 'txt', 'md', 'fountain', 'srt', 'vtt', 'json', 'csv']
export function attachmentOf(file) {
  const kind = ATTACH_KINDS.find(([, re]) => re.test(file))?.[0] || null
  return { path: file, name: path.basename(file), kind }
}
export function withAttachments(message, files = [], readText = (f) => fs.readFileSync(f, 'utf8')) {
  const list = files.slice(0, MAX_ATTACH).map((f) => (typeof f === 'string' ? attachmentOf(f) : f)).filter((f) => f.kind)
  if (!list.length) return message
  const how = { picture: 'look at it with grab_frame (file, at 0)', video: 'see a moment with grab_frame (file, at seconds)', sound: 'use its path with the audio tools' }
  const lines = ['The person attached:']
  for (const f of list) {
    if (f.kind !== 'text') {
      lines.push(`- ${f.kind}: ${f.path} (${how[f.kind]})`)
      continue
    }
    let text = ''
    try {
      text = readText(f.path)
    } catch (e) {
      lines.push(`- text file ${f.path}: couldn't be read (${e.message})`)
      continue
    }
    const cut = text.length > MAX_TEXT
    lines.push(`- text file ${f.name} (${f.path}), its words${cut ? ` (the first ${MAX_TEXT} characters)` : ''}:`, '<<<', cut ? text.slice(0, MAX_TEXT) : text, '>>>')
  }
  return `${lines.join('\n')}\n\n${message}`
}

// The bracketed line at the top of each message: what IV Studio is showing. ctx from the app (App.jsx).
const PAGE_NAMES = {
  home: 'the Dashboard',
  create: 'Create',
  shot: 'a shot',
  library: 'Shots',
  media: 'the Library',
  projects: 'Projects (films)',
  project: 'a film project',
  sequences: 'Sequences',
  sequence: 'a sequence',
  edits: 'Edits',
  edit: 'the editor',
  characters: 'Characters',
  workflows: 'Workflows',
  rebuild: 'Rebuilds',
  'rebuild-project': 'a rebuild',
  audio: 'the Audio front page',
  voices: 'Voices',
  lines: 'Voice lines',
  music: 'Music',
  sounds: 'Sounds',
  settings: 'Settings'
}
const CONTEXT_IDS = [
  ['projectId', 'shot id'],
  ['productionId', 'film id'],
  ['sequenceId', 'sequence id'],
  ['editId', 'edit id'],
  ['characterId', 'character id (their page is open)'],
  ['rebuildId', 'rebuild id'],
  ['shinobiId', 'Smart Cut (智能剪辑) film, its project_id for the shinobi tool']
]
export function contextLine(ctx = {}) {
  const parts = [`IV Studio is showing ${PAGE_NAMES[ctx.page] || ctx.page || 'a page'}`]
  if (ctx.section) parts[0] += ` (${ctx.section === 'audio' ? 'audio' : 'visual'} side)`
  for (const [key, label] of CONTEXT_IDS) if (ctx[key]) parts.push(`${label} ${ctx[key]}`)
  const lines = [`[${parts.join('; ')}]`]
  // what's picked on that page (selection.js): the version, the clip and playhead, the Library item, Create's setup
  const sel = ctx.selection && typeof ctx.selection === 'object' ? ctx.selection : null
  if (sel) {
    const said = Object.entries(sel)
      .filter(([, v]) => v !== null && v !== undefined && v !== '')
      .slice(0, 8)
      .map(([k, v]) => `${k}: ${String(v).slice(0, 300)}`)
    if (said.length) lines.push(`[Selected: ${said.join('; ')}]`)
  }
  // what's being made now and what's waiting (not only this chat's)
  if (Array.isArray(ctx.renders)) {
    const r = ctx.renders.map((x) => `${x.name || x.kind || 'a render'} ${x.state === 'running' ? `rendering${x.percent != null ? ` ${x.percent}%` : ''}` : 'waiting'}`)
    lines.push(r.length ? `[Renders: ${r.join('; ')}]` : '[Renders: nothing rendering or waiting]')
  }
  // the newest failed render in the last half hour, so "why did that fail" has an answer
  if (ctx.problem?.jobId) lines.push(`[Last failed render: ${ctx.problem.name || ctx.problem.kind || 'a render'} (job ${ctx.problem.jobId}), ${ctx.problem.minutesAgo} min ago: ${ctx.problem.reason}]`)
  return lines.join('\n')
}

// One message's turn. dir: the chat's own folder, where the conversation is kept. model: the relay's text model; see:
// it takes pictures. system and connect: another assistant's own words and tools (memberchat.js). onEvent(e) gets the turn's events plus { type: 'ask', ask } and { type: 'asked', id, allow }.
// Resolves { ok, error, jobs } when the turn ends.
export function startChatTurn({ dir, message, context = null, mcp = {}, model, see = false, room = 0, system = null, connect = null, names = {}, extraEnv = {}, onEvent = () => {}, watch = null, answer = false, limitMs = TURN_LIMIT_MS, pollMs = 400 }) {
  const askDir = path.join(dir, 'asks')
  const undoDir = path.join(dir, 'undo')
  const jobsFile = path.join(dir, 'jobs.txt')
  fs.mkdirSync(askDir, { recursive: true })
  for (const f of fs.readdirSync(askDir)) fs.rmSync(path.join(askDir, f), { force: true })
  fs.writeFileSync(jobsFile, '')
  const server = { name: SERVER, command: mcp.command, args: mcp.args, env: { ...mcp.env, ...extraEnv, IV_STUDIO_AGENT_RUN: 'chat', IV_STUDIO_CHAT_ID: path.basename(dir), IV_STUDIO_AGENT_JOBS: jobsFile, IV_STUDIO_AGENT_ASK: askDir } }
  const text = `${context ? `${contextLine(context)}\n` : ''}${message}`

  const jobs = () => {
    try {
      return [...new Set(fs.readFileSync(jobsFile, 'utf8').split('\n').map((s) => s.trim()).filter(Boolean))]
    } catch {
      return []
    }
  }
  let ended = false
  let closed = false // the turn has said its last word: what a loop still winding down says after that is not heard
  const seen = new Set()
  let resolveTurn
  const promise = new Promise((r) => (resolveTurn = r))
  const emit = (e) => {
    if (closed) return
    try {
      onEvent(e)
    } catch {
      /* a listener's problem isn't the turn's */
    }
  }

  // the agent's MCP server asks by writing a file; the card shows it until the person answers
  const pollAsks = () => {
    let names = []
    try {
      names = fs.readdirSync(askDir).filter((n) => n.endsWith('.ask.json'))
    } catch {
      return
    }
    // show_in_app: a place to show the person (the app goes there and lights it up)
    let shows = []
    try {
      shows = fs.readdirSync(askDir).filter((n) => n.endsWith('.show.json'))
    } catch {}
    for (const n of shows) {
      try {
        const show = JSON.parse(fs.readFileSync(path.join(askDir, n), 'utf8'))
        fs.rmSync(path.join(askDir, n), { force: true })
        emit({ type: 'show', show })
      } catch {
        /* still being written */
      }
    }
    // an edit the agent changed: the edit as it was, kept in the chat's undo folder for "Undo this change"
    let undos = []
    try {
      undos = fs.readdirSync(askDir).filter((n) => n.endsWith('.undo.json'))
    } catch {}
    for (const n of undos) {
      try {
        const u = JSON.parse(fs.readFileSync(path.join(askDir, n), 'utf8'))
        if (!/^[a-z0-9-]+$/i.test(u.id || '')) throw new Error('bad id')
        fs.mkdirSync(undoDir, { recursive: true })
        fs.writeFileSync(path.join(undoDir, `${u.id}.json`), JSON.stringify(u))
        fs.rmSync(path.join(askDir, n), { force: true })
        pruneUndo(undoDir)
        emit({ type: 'undo', undo: { id: u.id, editId: u.editId, name: u.name, tool: u.tool, label: stepLabel(u.tool) } })
      } catch {
        /* still being written */
      }
    }
    for (const n of names) {
      const id = n.slice(0, -'.ask.json'.length)
      if (seen.has(id)) continue
      try {
        const ask = JSON.parse(fs.readFileSync(path.join(askDir, n), 'utf8'))
        seen.add(id)
        emit({ type: 'ask', ask: { ...ask, label: ask.label || stepLabel(ask.tool) } })
      } catch {
        /* still being written */
      }
    }
  }
  const answered = new Set()
  // a card nobody answered in time is taken back by the server that asked: it stops being a card here too
  const expire = () => {
    for (const id of seen)
      if (!answered.has(id) && !fs.existsSync(path.join(askDir, `${id}.ask.json`))) {
        answered.add(id)
        emit({ type: 'asked', id, allow: null, moot: true })
      }
  }
  const poller = setInterval(() => (pollAsks(), expire()), pollMs)

  const finish = (ok, error) => {
    if (ended) return
    ended = true
    clearInterval(poller)
    // anything written in the turn's last moments (an undo point, a place to show)
    try {
      pollAsks()
    } catch {}
    clearTimeout(timer)
    // an unanswered card is moot once the turn is over
    for (const id of seen) emit({ type: 'asked', id, allow: null, moot: true })
    // an answer given in the last moment that nobody read may hold a password
    for (const id of seen) for (const x of ['ask', 'answer']) fs.rmSync(path.join(askDir, `${id}.${x}.json`), { force: true })
    closed = true
    resolveTurn({ ok, error, jobs: jobs() })
  }
  // out of time: the turn is stopped, and what it says while it winds down (the step it was on was cut short) is
  // still heard before the turn is closed
  let outOfTime = null
  const timer = setTimeout(() => {
    outOfTime = `助手已经做了 ${Math.round(limitMs / 60000)} 分钟，到了一条消息的上限，先停下了。`
    turn.cancel()
    setTimeout(() => finish(false, outOfTime), 6000).unref?.()
  }, limitMs)
  // a call that is waiting for the person's Allow: its card is there, and no answer to it yet
  const asking = () => {
    try {
      const names = fs.readdirSync(askDir)
      return names.some((n) => n.endsWith('.ask.json') && !names.includes(`${n.slice(0, -'.ask.json'.length)}.answer.json`))
    } catch {
      return false
    }
  }
  const turn = siteTurn({ server, connect, dir, system: system || chatPrompt() + namesNote(names), text, model, see, room, watch, asking, answer, emit: (e) => emit(e.type === 'step' ? { ...e, label: e.box ? `拿来了“${e.box}”的工具` : e.unknown ? '想用一个这里没有的功能' : actionLabel(e.action) || stepLabel(e.tool) } : e.type === 'act' ? { ...e, label: stepLabel(e.tool) } : e) })
  turn.done.then((r) => finish(r.ok, r.ok ? null : outOfTime || r.error))

  return {
    promise,
    jobs,
    asking,
    // the person's click on a card: the server waiting on this answer goes ahead, or tells the agent no
    // values: what they typed on it (a password): written for the server alone, and gone when it has read it
    answer(id, allow, values = null) {
      // nobody is waiting for it any more (it ran out of time): what was typed is not written down
      if (ended || !seen.has(id) || !fs.existsSync(path.join(askDir, `${id}.ask.json`))) return false
      const file = path.join(askDir, `${id}.answer.json`)
      fs.writeFileSync(`${file}.tmp`, JSON.stringify({ allow: !!allow, ...(allow && values ? { values } : {}) }), { mode: 0o600 })
      fs.renameSync(`${file}.tmp`, file)
      answered.add(id)
      emit({ type: 'asked', id, allow: !!allow })
      return true
    },
    stop() {
      if (!ended) turn.cancel()
    }
  }
}

// A chat as the app keeps it (chat.json in the chat's folder): what was said and done.
//   entries: { kind: 'you', text } | { kind: 'agent', text } | { kind: 'step', tool, label, error, count }
//            | { kind: 'ask', id, tool, label, why, args, answer: 'allow' | 'deny' | 'moot' | null }
//            | { kind: 'choice', question, options: [{ label, note }], several } (answered by the next 'you', whose picked
//              names the options that were clicked)
//            | { kind: 'problem', text }
export function newChat({ id }) {
  return { id, name: ASSISTANT, title: null, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), entries: [], jobs: [] }
}

// A turn's event into the chat's entries (the folding the Dashboard panel does, kept as a conversation).
export function applyChatEvent(chat, e) {
  const last = chat.entries[chat.entries.length - 1]
  if (e.type === 'say') {
    // the last words come again with the end of the turn: don't show them twice
    if (!(last?.kind === 'agent' && last.text === e.text)) chat.entries.push({ kind: 'agent', text: e.text, at: new Date().toISOString() })
  } else if (e.type === 'end') {
    if (!e.ok && e.text) chat.entries.push({ kind: 'problem', text: e.text.slice(0, 600) })
    // only what was said since their last message: the same words answering another message are an answer, not a repeat
    else if (e.text && !chat.entries.slice(chat.entries.map((x) => x.kind).lastIndexOf('you') + 1).slice(-6).some((x) => x.kind === 'agent' && x.text === e.text)) chat.entries.push({ kind: 'agent', text: e.text, at: new Date().toISOString() })
  } else if (e.type === 'step') {
    if (last?.kind === 'step' && last.tool === e.tool && e.tool === 'get_job') last.count = (last.count || 1) + 1
    else chat.entries.push({ kind: 'step', tool: e.tool, label: e.label, id: e.id, error: null })
  } else if (e.type === 'stepError') {
    const s = [...chat.entries].reverse().find((x) => x.kind === 'step' && (x.id === e.id || !e.id))
    if (s) {
      s.error = (e.text || '没有做成。').slice(0, 300)
      // what the model was told, when the person reads something plainer (the step's tooltip)
      if (e.detail) s.detail = String(e.detail).slice(0, 400)
    }
  } else if (e.type === 'ask') {
    chat.entries.push({ kind: 'ask', id: e.ask.id, tool: e.ask.tool, label: e.ask.label, why: e.ask.why, args: e.ask.args || {}, ...(e.ask.fields ? { fields: e.ask.fields } : {}), answer: null })
  } else if (e.type === 'choice') {
    // the question said in words right before its card is not shown twice
    if (last?.kind === 'agent' && last.text.trimEnd().replace(/[*_]+$/, '').endsWith(e.question)) {
      last.text = last.text.trimEnd().replace(/[*_]+$/, '').slice(0, -e.question.length).replace(/[*_\s]+$/, '')
      if (!last.text) chat.entries.pop()
    }
    chat.entries.push({ kind: 'choice', question: e.question, options: e.options, several: !!e.several, at: new Date().toISOString() })
  } else if (e.type === 'asked') {
    const a = chat.entries.find((x) => x.kind === 'ask' && x.id === e.id)
    if (a && !a.answer) a.answer = e.moot ? 'moot' : e.allow ? 'allow' : 'deny'
  } else if (e.type === 'undo') {
    chat.entries.push({ kind: 'undo', id: e.undo.id, editId: e.undo.editId, name: e.undo.name, label: e.undo.label, done: false })
  } else if (e.type === 'file') {
    // something to take away or to hear (sitechat.js madeFiles). The same file reported again within one message (an
    // export asked about twice) shows once; asked for again in a later message (the same line said again), it shows again
    const since = chat.entries.slice(chat.entries.map((x) => x.kind).lastIndexOf('you') + 1)
    const fresh = (e.files || []).filter((f) => !since.some((x) => x.kind === 'made' && x.files.some((y) => (y.path || y.url) === (f.path || f.url))))
    if (fresh.length) chat.entries.push({ kind: 'made', files: fresh, at: new Date().toISOString() })
  } else if (e.type === 'usage') applyUsage(chat, e)
  chat.updatedAt = new Date().toISOString()
  return chat
}

// The chat's usage (ChatPanel's meter): how much of the conversation the model read last, and the totals so far.
export function applyUsage(chat, e) {
  const u = (chat.usage ||= { context: null, input: 0, cached: 0, output: 0, turns: 0 })
  if (e.model) u.model = e.model
  if (e.context) u.context = e.context
  if (e.turn) {
    u.input += e.turn.input || 0
    u.cached += e.turn.cached || 0
    u.output += e.turn.output || 0
    u.turns += 1
  }
  return u
}

// The edit as it was before an agent's change (chat dir's undo folder): the newest KEEP_UNDO are kept.
export const KEEP_UNDO = 30
function pruneUndo(dir) {
  const files = fs.readdirSync(dir).filter((n) => n.endsWith('.json')).sort()
  for (const n of files.slice(0, Math.max(0, files.length - KEEP_UNDO))) fs.rmSync(path.join(dir, n), { force: true })
}
// Puts an edit back as it was before the agent's change. save(editId, fields) writes it; returns the edit's name.
export function undoEditChange(chatDir, undoId, save) {
  if (!/^[a-z0-9-]+$/i.test(String(undoId || ''))) throw new Error('No such change.')
  let u
  try {
    u = JSON.parse(fs.readFileSync(path.join(chatDir, 'undo', `${undoId}.json`), 'utf8'))
  } catch {
    throw new Error('That change is too old to undo here (the chat keeps the last 30).')
  }
  save(u.editId, u.fields)
  return { editId: u.editId, name: u.name }
}

// Saved chats: one folder each under root (the data folder's chats), newest first, the oldest beyond KEEP_CHATS removed.
export function saveChat(root, chat) {
  const dir = path.join(root, chat.id)
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, 'chat.json')
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(chat, null, 1))
  fs.renameSync(`${file}.tmp`, file)
}
export function loadChat(root, id) {
  if (!/^[a-z0-9-]+$/i.test(id)) return null
  try {
    return JSON.parse(fs.readFileSync(path.join(root, id, 'chat.json'), 'utf8'))
  } catch {
    return null
  }
}
export function listChats(root) {
  let ids = []
  try {
    ids = fs.readdirSync(root)
  } catch {
    return []
  }
  return ids
    .map((id) => loadChat(root, id))
    .filter(Boolean)
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
    .map(({ id, name, title, updatedAt }) => ({ id, name, title, updatedAt }))
}
export function pruneChats(root, keep = KEEP_CHATS) {
  for (const c of listChats(root).slice(keep)) fs.rmSync(path.join(root, c.id), { recursive: true, force: true, maxRetries: 3 })
}

// A reply as it should be read aloud: no code, no markdown marks, links as their words, and no longer than about
// 600 characters (it stops at the end of a sentence), so a long answer doesn't keep talking.
export function spokenText(text, max = 600) {
  let t = String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/[*~]+|(?<![A-Za-z0-9])_+|_+(?![A-Za-z0-9])/g, '')
    .replace(/[>|#]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (t.length <= max) return t
  const cut = t.slice(0, max)
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '))
  return end > max * 0.4 ? cut.slice(0, end + 1) : `${cut.replace(/\s+\S*$/, '')}…`
}
