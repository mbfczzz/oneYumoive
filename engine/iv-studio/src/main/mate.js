// The members' assistant, main-process side (service/memberchat.js): a chat of its own for every member, kept in a folder
// of its own, heard by that member's tabs alone. The Rust server is the only one that calls these channels, after its own
// login check, and says who the person is. The administrators' chat is chat.js.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { applyChatEvent, attachmentOf, listChats, loadChat, MAX_ATTACH, MAX_TEXT, newChat, pruneChats, saveChat, startChatTurn } from '../service/agentchat.js'
import { openChoice } from '../service/chatsteps.js'
import { answerWords } from '../service/sitechat.js'
import { memberFile, memberLine, memberPrompt, memberTools, miniPrompt } from '../service/memberchat.js'
import { modelTakes } from '../service/writer.js'

// how many members' turns run at the same time on the whole site
export const AT_ONCE = 4
// and how many messages one member may send in an hour: it costs them no points, but it costs the relay
export const PER_HOUR = 60
const NOT_READY = '系统异常，请联系客服。'
// how a turn ended without an answer: the website's own words stay, the relay's (names of models, its account) do not
const plain = (t) => (/^(已停止|助手已经做了|做了 \d+ 步)/.test(t) ? t : /审核|违规|敏感|moderation|safety/i.test(t) ? '内容没有通过审核，请换个说法再试。' : '系统异常，请联系客服。')
const readable = (t) => /[\u4e00-\u9fff]/.test(t) && !/[A-Za-z_]{2,}[\s'’]+[A-Za-z_]{2,}/.test(t)
const cardUp = (t) => t.asking?.()

// what the page gets of an entry: nothing that was said to the model only (a step's trouble in its English words)
const shown = ({ detail: _d, ...e }) => (e.kind === 'step' && e.error && !readable(e.error) ? { ...e, error: '这一步没有做成。' } : e)

export function setupMates({ handle, person, tell, root, settings, site = process.env.YY_SITE, token = process.env.YY_ENGINE_TOKEN }) {
  const rooms = new Map() // the member's id -> { chat, turn, gone }
  const running = new Set()
  const gone = new Set() // members deleted while the app runs: a message already on its way starts nothing
  const text = (v) => (typeof v === 'string' ? v : '')
  const room = () => {
    const who = person()
    if (!/^usr_[a-z0-9]+$/i.test(String(who || ''))) throw new Error('请先登录。')
    if (gone.has(who)) throw new Error('这个账号已经不能用了。')
    if (!rooms.has(who)) rooms.set(who, { who, dir: path.join(root, who), chat: null, turn: null, gone: false, rev: 0, sent: [] })
    return rooms.get(who)
  }
  const chatsOf = (r) => path.join(r.dir, 'chats')
  const filesOf = (r) => path.join(r.dir, 'files')
  // what the page gets: no totals, no models, no details meant for the assistant
  // rev: an answer to a click and the pushes on the events line travel separately; the page keeps the newer one
  const view = (r) => ((r.rev = Math.max(r.rev + 1, Date.now())), r.chat ? { rev: r.rev, id: r.chat.id, title: r.chat.title, busy: !!r.turn, entries: r.chat.entries.map(shown) } : null)
  const push = (r) => {
    const chat = view(r)
    tell(r.who, { type: 'chat', rev: r.rev, chat })
  }
  // What they attached goes with the conversation it was sent in: a file no conversation mentions any more is deleted.
  // had: what a conversation that was just deleted held, gone at once; one that was never sent gets a day, it may still be.
  // at names the file's folder; conversations from before it was noted down only know the file's name.
  const filesIn = (c) => (c?.entries || []).flatMap((e) => e.files || [])
  const sweepFiles = (r, had = []) => {
    const still = [...listChats(chatsOf(r)), r.chat].flatMap(filesIn)
    const holds = (l, dir, names) => l.some((f) => (f.at ? f.at.split('/')[0] === dir : names.includes(f.name)))
    let dirs = []
    try {
      dirs = fs.readdirSync(filesOf(r))
    } catch {
      return // nothing attached yet
    }
    for (const dir of dirs) {
      const at = path.join(filesOf(r), dir)
      try {
        const names = fs.readdirSync(at)
        if (holds(still, dir, names)) continue
        if (holds(had, dir, names) || Date.now() - fs.statSync(at).mtimeMs > 86400000) fs.rmSync(at, { recursive: true, force: true, maxRetries: 3 })
      } catch {
        /* next time */
      }
    }
  }
  const modelNow = () => settings().chatModel || settings().textModel || ''
  const idle = (r) => {
    if (r.turn) throw new Error('助手还在回答，等它说完，或先点停止。')
  }
  const keep = (r, chat) => {
    if (r.gone) return
    try {
      saveChat(chatsOf(r), chat)
    } catch {
      /* a full drive shouldn't take the chat down */
    }
  }
  // the newest conversation is still there after the server was started again; cards nobody can answer any more are not
  const recall = (r) => {
    if (r.chat || r.fresh) return
    r.fresh = true
    const [newest] = listChats(chatsOf(r))
    r.chat = newest ? loadChat(chatsOf(r), newest.id) : null
    for (const e of r.chat?.entries || []) if (e.kind === 'ask' && !e.answer) e.answer = 'moot'
  }
  handle('mate:status', () => {
    const r = room()
    const chats = listChats(chatsOf(r))
    recall(r)
    const chat = view(r)
    return { ready: !!modelNow(), rev: r.rev, chat, chats: chats.map(({ id, title, updatedAt }) => ({ id, title, updatedAt })) }
  })
  handle('mate:new', () => {
    const r = room()
    idle(r)
    r.fresh = true
    r.chat = newChat({ id: `${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}` })
    push(r)
    return view(r)
  })
  handle('mate:open', ({ id } = {}) => {
    const r = room()
    idle(r)
    const c = loadChat(chatsOf(r), String(id || ''))
    if (!c) throw new Error('这段对话已经不在了。')
    for (const e of c.entries) if (e.kind === 'ask' && !e.answer) e.answer = 'moot'
    r.chat = c
    push(r)
    return view(r)
  })
  handle('mate:remove', ({ id } = {}) => {
    const r = room()
    const had = filesIn(r.chat?.id === id ? r.chat : loadChat(chatsOf(r), String(id || '')))
    if (r.chat?.id === id) (idle(r), (r.chat = null))
    if (/^[a-z0-9-]+$/i.test(String(id || ''))) fs.rmSync(path.join(chatsOf(r), id), { recursive: true, force: true })
    sweepFiles(r, had)
    push(r)
    return true
  })
  handle('mate:send', async ({ text: said, picked = null, files = [], page = null, admin = false, mini = false } = {}) => {
    const r = room()
    recall(r)
    const attached = (Array.isArray(files) ? files : []).slice(0, MAX_ATTACH).flatMap((n) => {
      const f = memberFile(filesOf(r), n)
      const a = f && attachmentOf(f)
      return a?.kind ? [{ ...a, at: String(n) }] : []
    })
    const message = text(said).trim().slice(0, 8000) || (attached.length ? '这里有一些文件。' : '')
    if (!message) throw new Error('先写一句话。')
    idle(r)
    const asked = openChoice(r.chat?.entries)
    const clicked = Array.isArray(picked) && picked.length ? picked.map(String) : null
    if (clicked && !(asked && clicked.every((l) => asked.options.some((o) => o.label === l)))) throw new Error('这个问题已经回答过了。')
    const model = modelNow()
    if (!model) throw new Error(NOT_READY)
    const hour = Date.now() - 3600000
    r.sent = r.sent.filter((t) => t > hour)
    if (r.sent.length >= PER_HOUR) throw new Error(`一小时最多给助手发 ${PER_HOUR} 条消息，过一会儿再发。`)
    // a turn that waits for its person to press Allow is not at work
    if ([...running].filter((t) => !cardUp(t)).length >= AT_ONCE) throw new Error('现在用助手的人比较多，过一会儿再发。')
    // no waiting from here to the turn's start, so two messages at once can't both begin
    const claim = {}
    r.turn = claim
    r.sent.push(Date.now())
    running.add(claim)
    let current
    let turn
    try {
      const { see, room } = await modelTakes(model, settings())
      if (r.gone || r.turn !== claim) throw new Error('已停止。')
      r.chat ||= newChat({ id: `${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}` })
      current = r.chat
      current.entries.push({ kind: 'you', text: message, at: new Date().toISOString(), ...(clicked ? { picked: clicked } : {}), ...(attached.length ? { files: attached.map((a) => ({ name: a.name, kind: a.kind, at: a.at })) } : {}) })
      if (!current.title) current.title = message.slice(0, 80)
      keep(r, current)
      const dir = path.join(chatsOf(r), current.id)
      turn = startChatTurn({
        dir,
        message: `${memberLine(page || {}, { admin: admin === true, mini: mini === true })}\n${attachedWords(attached)}${asked ? answerWords(asked, message, clicked) : message}`,
        answer: !!asked,
        model,
        see,
        room,
        system: mini === true ? miniPrompt() : memberPrompt(),
        connect: async () =>
          memberTools({
            site,
            token,
            person: r.who,
            mini: mini === true,
            asks: path.join(dir, 'asks'),
            files: filesOf(r),
            onAct: (e) => tell(r.who, { type: 'act', ...e }),
            show: (to) => tell(r.who, { type: 'show', to })
          }),
        onEvent: (e) => {
          if (e.type === 'act' || e.type === 'usage') return
          applyChatEvent(current, e)
          if (r.chat === current) push(r)
        }
      })
    } catch (err) {
      if (r.turn === claim) r.turn = null
      running.delete(claim)
      throw err
    }
    r.turn = turn
    running.delete(claim)
    running.add(turn)
    push(r)
    turn.promise.then((v) => {
      const last = current.entries.at(-1)
      if (!v.ok && v.error && !(last?.kind === 'problem' && last.text === v.error)) current.entries.push({ kind: 'problem', text: plain(v.error) })
      current.updatedAt = new Date().toISOString()
      running.delete(turn)
      if (r.turn === turn) r.turn = null
      keep(r, current)
      if (!r.gone) {
        try {
          pruneChats(chatsOf(r))
          sweepFiles(r)
        } catch {
          /* next time */
        }
      }
      tell(r.who, { type: 'end' })
      if (r.chat === current) push(r)
    })
    return view(r)
  })
  handle('mate:answer', ({ id, allow, values = null } = {}) => {
    const r = room()
    const taken = !!r.turn?.answer?.(String(id || ''), !!allow, values && typeof values === 'object' ? Object.fromEntries(Object.entries(values).map(([k, v]) => [k, String(v)])) : null)
    if (!taken && allow) throw new Error('这张卡片已经过期了，没有执行。需要的话再让助手做一次。')
    return taken
  })
  handle('mate:stop', async () => {
    const r = room()
    const turn = r.turn
    // still being set up: it does not start (mate:send looks before it does)
    if (!turn?.stop) return (r.turn = null), push(r), view(r)
    turn.stop()
    await Promise.race([turn.promise.catch(() => {}), new Promise((ok) => setTimeout(ok, 8000))])
    return view(r)
  })
  // the member was deleted: what they said goes with them
  handle('mate:forget', async () => {
    const r = room()
    r.gone = true
    gone.add(r.who)
    rooms.delete(r.who)
    r.turn?.stop?.()
    await Promise.race([Promise.resolve(r.turn?.promise).catch(() => {}), new Promise((ok) => setTimeout(ok, 8000))])
    fs.rmSync(r.dir, { recursive: true, force: true, maxRetries: 3 })
    return true
  })
}

// the beginning of a text file, without reading all of it
function head(file) {
  const fd = fs.openSync(file, 'r')
  try {
    const b = Buffer.alloc(MAX_TEXT * 4)
    return b.subarray(0, fs.readSync(fd, b, 0, b.length, 0)).toString('utf8')
  } finally {
    fs.closeSync(fd)
  }
}
// What came with a message, by the names the tools take; a script's or note's own words with it
export function attachedWords(list) {
  if (!list.length) return ''
  const out = ['The person attached:']
  for (const a of list) {
    if (a.kind !== 'text') {
      out.push(`- ${a.kind}: ${a.at} (add_movie_file takes this name)`)
      continue
    }
    let t = ''
    try {
      t = head(a.path)
    } catch {
      out.push(`- text file ${a.name}: couldn't be read`)
      continue
    }
    out.push(`- text file ${a.name}, its words${t.length > MAX_TEXT ? ` (the first ${MAX_TEXT} characters)` : ''}:`, '<<<', t.slice(0, MAX_TEXT), '>>>')
  }
  return `${out.join('\n')}\n\n`
}
