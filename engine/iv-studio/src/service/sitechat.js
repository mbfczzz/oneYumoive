// The website's own assistant: one of the relay's text models, working IV Studio's tools. It starts IV Studio's MCP
// server (so Allow cards, undo points and the activity log work), offers the model its everyday tools, and goes round:
// the model answers or asks for tools, the tools run, their results go back, until it answers in words or reaches the
// step limit. The conversation is kept in the chat's folder between messages.
import fs from 'node:fs'
import path from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { chatRound } from './writer.js'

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
  'add_media',
  'set_edit_settings',
  'export_edit',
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
  'show_in_app'
]
const MAX_STEPS = 30
const MAX_RESULT = 6000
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
export function toolResult(result) {
  const parts = []
  const images = []
  for (const c of result?.content || []) {
    if (c.type === 'text') parts.push(c.text)
    else if (c.type === 'image' && c.data) (images.push(c.data), parts.push('[a picture, shown to you below]'))
    else parts.push(`[${c.type}]`)
  }
  if (!parts.length && result?.structuredContent) parts.push(JSON.stringify(result.structuredContent))
  let text = parts.join('\n').trim() || '(no result)'
  text = shorten(text) || text
  if (text.length > MAX_RESULT) text = `${text.slice(0, MAX_RESULT)}\n… (cut here; ask a narrower question for the rest)`
  return { text: result?.isError ? `Error: ${text}` : text, images, error: !!result?.isError }
}

// Tool-call arguments arrive as a JSON string, or now and then as an object.
export function argsOf(call) {
  const a = call?.function?.arguments
  if (!a) return {}
  if (typeof a === 'string') {
    try {
      return JSON.parse(a)
    } catch {
      return {}
    }
  }
  return a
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
  let out = h.slice(-keep)
  const first = out.findIndex((m) => m.role === 'user' && !m.fromTool)
  out = first > 0 ? out.slice(first) : out
  return out.map((m, i) => (i < out.length - 4 && m.images ? { ...m, images: undefined } : m))
}

// One message's turn. server: { command, args, env } for IV Studio's MCP server. emit(e): the chat's events
// (step, stepError, say, end, usage). see: the model takes pictures. round and connect are for tests.
// Returns { done: Promise<{ ok, error }>, cancel() }.
export function siteTurn({ server, dir, system, text, model, see = false, emit = () => {}, round = chatRound, connect = null, maxSteps = MAX_STEPS }) {
  const ctl = new AbortController()
  let client = null
  const done = (async () => {
    const totals = { input: 0, output: 0, cached: 0 }
    try {
      client = connect ? await connect() : await openServer(server)
      const offered = new Set(SITE_TOOLS)
      const tools = (await client.listTools()).tools.filter((t) => offered.has(t.name)).map(toFunction)
      const history = trimHistory(readHistory(dir))
      history.push({ role: 'user', content: text })
      const failed = new Set() // tool calls that failed this turn, as tool + arguments
      let n = 0
      for (let step = 0; ; step++) {
        if (ctl.signal.aborted) return { ok: false, error: '已停止。' }
        const j = await round({ model, messages: openaiMessages(system, history, { model, see }), tools, signal: ctl.signal })
        const m = j.choices?.[0]?.message || {}
        const u = j.usage || {}
        totals.input += u.prompt_tokens || 0
        totals.output += u.completion_tokens || 0
        totals.cached += u.prompt_tokens_details?.cached_tokens || 0
        emit({ type: 'usage', context: u.prompt_tokens || 0, model })
        const calls = (m.tool_calls || []).filter((c) => c.function?.name)
        const said = typeof m.content === 'string' ? m.content.replace(/<think>[\s\S]*?<\/think>/gi, '').trim() : ''
        history.push({ role: 'assistant', content: said, ...(calls.length ? { tool_calls: calls } : {}), ...(m.reasoning_details ? { reasoning_details: m.reasoning_details, by: model } : {}) })
        if (said && calls.length) emit({ type: 'say', text: said })
        if (!calls.length || step >= maxSteps) {
          if (calls.length) history.pop() // calls nobody answered can't be sent back
          save(dir, history)
          emit({ type: 'usage', turn: totals })
          if (calls.length) return { ok: false, error: `做了 ${maxSteps} 步还没有做完，先停下了。可以把事情拆开，一次说一件。` }
          emit({ type: 'end', ok: true, text: said || '好了。' })
          return { ok: true, error: null }
        }
        const pictures = [] // after all of this answer's results: a picture between two results is refused
        for (const call of calls) {
          const tool = call.function.name
          const id = `step-${++n}`
          emit({ type: 'step', tool, id })
          let out
          const key = `${tool} ${JSON.stringify(argsOf(call))}`
          if (!offered.has(tool)) out = { text: `Error: there's no tool called ${tool} here. Use one of the tools you were given.`, images: [], error: true }
          else if (failed.has(key)) out = { text: 'Error: you already tried exactly this and it failed. Change what you send, or answer the person in words now.', images: [], error: true }
          else {
            try {
              out = toolResult(await client.callTool({ name: tool, arguments: argsOf(call) }, undefined, { timeout: 15 * 60 * 1000 }))
            } catch (e) {
              out = { text: `Error: ${e.message}`, images: [], error: true }
            }
          }
          if (out.error) (failed.add(key), emit({ type: 'stepError', id, text: out.text.replace(/^Error:\s*/, '') }))
          history.push({ role: 'tool', content: out.text, tool_name: tool })
          if (out.images.length) pictures.push({ role: 'user', content: `(The picture from ${tool}.)`, images: out.images.slice(0, 2), fromTool: true })
        }
        history.push(...pictures)
      }
    } catch (e) {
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
