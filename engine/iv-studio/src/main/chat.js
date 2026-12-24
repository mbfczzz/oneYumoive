// The chat assistant, main-process side (agentchat.js runs a turn): the relay's text model with IV Studio's tools,
// asking first for anything that deletes or costs money. One open chat, one message at a time; chats are kept under the
// data folder's chats.
import fs from 'node:fs'
import path from 'node:path'
import { applyChatEvent, attachmentOf, listChats, loadChat, MAX_ATTACH, newChat, pruneChats, saveChat, spokenText, startChatTurn, undoEditChange, withAttachments } from '../service/agentchat'
import { ASSISTANT } from '../service/chatsteps'
import { jobInFlight } from '../service/studio'
import { NO_WRITER, textModels } from '../service/writer'

const RUNNING = ['queued', 'running']

export function setupChat({ handle, send, dataDir, settings, saveSettings, mcp, studio, voices, edits, pending, context }) {
  const root = path.join(dataDir, 'chats')
  let chat = null
  let turnNow = null
  let renders = []
  let poll = null

  const answering = () => {
    if (turnNow) throw new Error('助手还在回答，等它说完，或先点停止。')
  }
  // the model a chat runs on: its own (chatModel), else the one that writes everything else
  const modelNow = () => {
    const s = settings()
    return s.chatModel || s.textModel || ''
  }
  const seesPictures = async (model) => {
    const s = settings()
    if (model === s.textModel) return !!s.textVision
    return !!(await textModels().catch(() => [])).find((m) => m.id === model)?.vision
  }
  // what's being made now, for the chat's context
  const openJobs = () =>
    [...pending].flatMap((id) => {
      try {
        const j = studio().getJob(id)
        return jobInFlight(j) ? [{ state: j.status, name: j.name, kind: j.kind, ours: true }] : []
      } catch {
        return []
      }
    })
  const view = () => (chat ? { ...chat, busy: !!turnNow, renders } : null)
  const push = () => send('chat:changed', view())
  const refreshRenders = async () => {
    const out = []
    for (const id of [...new Set([...(chat?.jobs || []), ...(turnNow?.jobs() || [])])].slice(-4)) {
      try {
        const j = await studio().refreshJob(id)
        out.push({ id, name: j.name, kind: j.kind, status: j.status, projectId: j.projectId || null })
      } catch {
        out.push({ id, status: 'unknown' })
      }
    }
    renders = out
    push()
    if (!turnNow && !out.some((r) => RUNNING.includes(r.status))) clearInterval(poll), (poll = null)
  }
  const watchRenders = () => {
    if (!poll) poll = setInterval(refreshRenders, 3000)
  }
  const fresh = () => newChat({ id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}` })

  handle('chat:status', () => {
    const s = settings()
    return { ready: !!modelNow(), model: modelNow(), chat: view(), chats: listChats(root), agentName: s.agentName || '', userName: s.userName || '' }
  })
  // the relay's text models, and the one picked ('' = the same as everything else is written with)
  handle('chat:models', async () => ({ models: await textModels(), picked: settings().chatModel || '', standard: settings().textModel || '' }))
  handle('chat:setModel', (id) => {
    saveSettings({ chatModel: String(id || '') })
    return modelNow()
  })
  handle('chat:new', () => {
    answering()
    chat = fresh()
    renders = []
    push()
    return view()
  })
  handle('chat:open', (id) => {
    answering()
    const c = loadChat(root, String(id || ''))
    if (!c) throw new Error('这段对话已经不在了。')
    // a chat from before the relay's assistant keeps its words; it goes on with the new one
    chat = { ...c, name: ASSISTANT }
    renders = []
    push()
    refreshRenders()
    return view()
  })
  // shown: what the person's bubble reads when the page asked for them (the words, without ids, paths or tool names)
  handle('chat:send', async ({ text, shown, context: page, files = [] } = {}) => {
    const attached = (Array.isArray(files) ? files : []).filter((p) => typeof p === 'string' && fs.existsSync(p)).map(attachmentOf).filter((a) => a.kind).slice(0, MAX_ATTACH)
    const message = String(text || '').trim().slice(0, 8000) || (attached.length ? '这里有一些文件。' : '')
    if (!message) throw new Error('先写一句话。')
    answering()
    const model = modelNow()
    if (!model) throw new Error(NO_WRITER)
    // no waiting from here to the turn's start, so two messages at once can't both begin
    const claim = { jobs: () => [] }
    turnNow = claim
    let turn
    let current
    try {
      const see = await seesPictures(model)
      if (!chat) chat = fresh()
      current = chat
      const said = typeof shown === 'string' && shown.trim() ? shown.trim().slice(0, 2000) : message
      current.entries.push({ kind: 'you', text: said, at: new Date().toISOString(), ...(attached.length ? { files: attached.map((a) => ({ name: a.name, kind: a.kind, path: a.path })) } : {}) })
      if (!current.title) current.title = said.slice(0, 80)
      saveChat(root, current)
      const s = settings()
      const extraEnv = { IV_STUDIO_AGENT_NAME: ASSISTANT }
      for (const k of ['IV_STUDIO_DATA', 'IV_STUDIO_USER_DATA']) if (process.env[k]) extraEnv[k] = process.env[k]
      // what the assistant should know without asking: the page and what's picked on it, what's being made, and the
      // newest failure
      const about = { ...((page && typeof page === 'object' ? page : context()) || {}), renders: openJobs().slice(0, 6) }
      try {
        about.problem = studio().recentProblem()
      } catch {}
      turn = startChatTurn({
        dir: path.join(root, current.id),
        message: withAttachments(message, attached),
        context: about,
        mcp: mcp(),
        model,
        see,
        names: { agentName: s.agentName, userName: s.userName },
        extraEnv,
        onEvent: (e) => {
          // show_in_app: the window goes there and lights it up (App.jsx)
          if (e.type === 'show') send('chat:show', e.show)
          applyChatEvent(current, e)
          if (chat === current) push()
          if (turn?.jobs().length) watchRenders()
        }
      })
      turnNow = turn
    } catch (err) {
      if (turnNow === claim) turnNow = null
      throw err
    }
    push()
    turn.promise.then((r) => {
      current.jobs = [...new Set([...current.jobs, ...r.jobs])]
      const last = current.entries.at(-1)
      if (!r.ok && r.error && !(last?.kind === 'problem' && last.text === r.error)) current.entries.push({ kind: 'problem', text: r.error })
      current.updatedAt = new Date().toISOString()
      if (turnNow === turn) turnNow = null
      try {
        saveChat(root, current)
        pruneChats(root)
      } catch {
        /* a full drive shouldn't take the chat down */
      }
      if (current.jobs.length) watchRenders()
      refreshRenders()
    })
    return view()
  })
  // "Undo this change" on an edit the assistant changed: the edit goes back as it was (an open edit reloads, and the
  // editor's own Ctrl+Z can still step back over it)
  handle('chat:undo', (undoId) => {
    const entry = chat?.entries.find((x) => x.kind === 'undo' && x.id === undoId)
    if (!entry) throw new Error('这段对话里没有这处改动。')
    const r = undoEditChange(path.join(root, chat.id), undoId, (editId, fields) => edits.save(editId, fields))
    entry.done = true
    saveChat(root, chat)
    push()
    return r
  })
  handle('chat:answer', ({ id, allow } = {}) => !!turnNow?.answer?.(String(id || ''), !!allow))
  handle('chat:stop', async () => {
    const turn = turnNow
    if (!turn?.stop) return view()
    turn.stop()
    // wait (briefly) for the turn to end, so a message sent next isn't refused as still answering
    await Promise.race([turn.promise.catch(() => {}), new Promise((r) => setTimeout(r, 8000))])
    return view()
  })
  // something the app did for a chat while nobody was asking (a batch's report): written into it, open or not
  const post = (chatId, entry) => {
    const target = chat?.id === chatId ? chat : chatId ? loadChat(root, chatId) : null
    if (!target) return false
    target.entries.push({ ...entry, at: new Date().toISOString() })
    target.updatedAt = new Date().toISOString()
    saveChat(root, target)
    if (target === chat) push()
    return true
  }

  // A reply read aloud in one of the person's voices, not kept in Lines.
  handle('chat:say', async ({ text, voiceId } = {}) => {
    const list = voices().list()
    const v = list.find((x) => x.id === voiceId) || list[0]
    if (!v) throw new Error('先在「音频 → 声音」里做一个声音，再用它来读回答。')
    return voices().speak({ voiceId: v.id, text: spokenText(text), keep: false })
  })
  return { post }
}
