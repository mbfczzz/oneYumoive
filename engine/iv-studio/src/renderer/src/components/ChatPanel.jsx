import { canRead, readAloud, stopReading, stopVoice, talk } from '../voice'
import { MIC, useHearing } from './VoiceTyping'
import { useEffect, useRef, useState } from 'react'
import ActivityLog from './ActivityLog'
import { selectionFor } from '../selection'
import { chatLines } from '../chatText'
import Help from './Help'
import ChatModelPicker from './ChatModelPicker'
import { Recipes } from './Dashboard'
import { setFollowPref, useFollowPref } from '../agentFollow'
import { pointsWords } from '../../../service/videoedits'
import { relayApi, soundPoints } from '../relayRun'

const fileUrl = (p) => `ivfile://local/?p=${encodeURIComponent(p)}`
const tokens = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n || 0))
const timeOf = (at) => (at ? new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : '')

// The assistant (src/main/chat.js): a panel down the right side, over whatever page is open. It runs on the relay's text
// model with IV Studio's tools; anything that deletes or costs points shows an Allow card first.
const ASSISTANT = '助手'
const openSettings = () => (window.top.location.hash = '#/settings')
const RENDER = { queued: 'waiting', running: 'rendering', success: 'done', error: 'failed', cancelled: 'cancelled', unknown: '' }
const KIND = { previews: 'Previews', finish: 'Finish', enhance: 'Enhance' }
const zh = (t) => window.yyZh?.(t) ?? t
const IDEAS = ['Make a 5 second shot of a fox crossing a frozen lake at dawn', 'Which of my shots aren’t finished yet?', 'What can you do in IV Studio?']
// what to suggest on a page that's about one thing
const PAGE_IDEAS = {
  edit: ['Tighten the middle', 'Cut out the pauses', 'Add a calm song under it', 'Export it as an MP4'],
  characters: ['Make a new character with me', 'Design a voice for a character', 'Which characters have no voice yet?'],
  character: ['Design a voice for this character', 'Draw a face for this character', 'Make a shot with this character'],
  voices: ['Design a voice from a description', 'Which characters have no voice yet?', 'Say a line in one of my voices'],
  'shinobi-film': ['Cut this film to the beat of its song', 'Put a title on screen at the start', 'What styles can you cut it in?'],
  projects: ['Let’s make a short film together, one step at a time', 'Which of my films aren’t finished?', 'Start a music video from a song', 'What can you do in IV Studio?'],
  project: ['Take this film to a rough cut, one step at a time', 'Write the script for this film', 'Sketch the shots for this film', 'What’s left to do on this film?'],
  home: ['Make a 5 second shot of a fox crossing a frozen lake at dawn', 'Which of my shots aren’t finished yet?', 'What can you do in IV Studio?']
}
export const ideasFor = (page) => PAGE_IDEAS[page] || IDEAS
// a small picture on each starter, by what it asks for
const IDEA_ICONS = [
  [/overnight|variations|takes of/i, 'M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z'],
  [/finished|left to do|which of/i, 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01'],
  [/voice|say a line|pauses/i, 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3'],
  [/character|face/i, 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 20c0-3.3 3.6-6 8-6s8 2.7 8 6'],
  [/song|music/i, 'M9 18V5l12-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM21 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z'],
  [/caption|script|write/i, 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4'],
  [/shot|film|cut|sketch|export|tighten/i, 'M3 5h18v14H3zM7 5v14M17 5v14M3 9h4M3 15h4M17 9h4M17 15h4'],
  [/./, 'M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6']
]
const ideaIcon = (t) => IDEA_ICONS.find(([re]) => re.test(t))[1]
// What an Allow card is about to use, in words: [name, value] pairs. Ids and switches say nothing to a person, so they
// stay out (the card's own sentence names the thing); a list of shots is numbered, a file is its name.
const ARG_NAMES = { name: '名称', idea: '想法', prompt: '画面', description: '声音', caption: '曲风', lyrics: '歌词', text: '台词', control: '语气', words: '要求', shots: '镜头', takes: '每个做几条', count: '张数', seconds: '时长', aspect: '画幅', tier: '清晰度', file: '视频', pictures: '参考图', role: '人物', again: '重做', lastFrame: '结尾画面', about: '是谁', look: '长相', manner: '举止' }
const fileName = (f) => String(f).split(/[\\/]/).pop()
const ASPECT_WORDS = { '16:9': '横屏 16:9', '9:16': '竖屏 9:16', '1:1': '方形 1:1' }
function argWords(k, v) {
  if (k === 'shots') return v.map((s, i) => `${i + 1}. ${[s.label, s.prompt].filter(Boolean).join('：')}`).join('\n')
  if (k === 'file' || k === 'lastFrame') return fileName(v)
  if (k === 'pictures') return `${v.length} 张`
  if (k === 'takes') return `${v} 条`
  if (k === 'count') return `${v} 张`
  if (k === 'seconds') return `${v} 秒`
  if (k === 'aspect') return ASPECT_WORDS[v] || String(v)
  if (Array.isArray(v)) return v.map((x) => (typeof x === 'object' ? Object.values(x).join('，') : x)).join('、')
  return v === true ? '是' : String(v)
}
const askArgs = (args) =>
  Object.entries(args || {})
    .filter(([k, v]) => (ARG_NAMES[k] || /[\u4e00-\u9fff]/.test(k)) && v !== undefined && v !== null && v !== '' && v !== false && v !== 'none' && v !== 'auto' && !(Array.isArray(v) && !v.length))
    .map(([k, v]) => [ARG_NAMES[k] || k, argWords(k, v)])
// Steps in a row fold into one line (StepsLine)
function foldSteps(entries) {
  const out = []
  entries.forEach((e, i) => {
    const last = out[out.length - 1]
    if (e.kind === 'step' && last?.kind === 'steps') last.items.push(e)
    else out.push(e.kind === 'step' ? { kind: 'steps', items: [e], key: i } : { ...e, key: i })
  })
  return out
}
const AGENT_SIDE = new Set(['agent', 'steps', 'ask', 'choice', 'undo', 'problem', 'report', 'made'])

// Anywhere in the app can hand the chat a question (App.jsx listens for iv:ask and opens the panel): about is what
// it's about (a run, a failed render, a picture), shown above the message box and sent with the message; send: send
// it at once (a button that says what it asks, like "Ask Claude Code to fix it"), or leave it typed for the person.
// show: what the person reads above the message box; about (ids, file paths) is what goes to the agent.
// say: what the person's own bubble reads when the question is sent for them; text (tool names and all) goes to the agent
// say: what the person's bubble reads instead of text (text may carry ids and directions for the assistant only);
// raw: say is already in the person's own words and language, so it is shown as it is
export const askAgent = ({ text = '', about = null, show = null, say = null, send = false, raw = false } = {}) => window.dispatchEvent(new CustomEvent('iv:ask', { detail: { text, about, show, say, send, raw } }))

// The assistant's name for a button, or null while no text model is set up (the button then doesn't
// show); undefined until that is known. One look per window, shared by every button on the page.
let agentLook = null
export function useAgentName() {
  const [name, setName] = useState(undefined)
  useEffect(() => {
    let live = true
    if (!agentLook) agentLook = window.ivstudio.chat.status().then((s) => (s.ready ? s.agentName || ASSISTANT : null), () => null)
    agentLook.then((n) => live && setName(n))
    // look again after a while: the relay may have been set up since
    const t = setTimeout(() => (agentLook = null), 15000)
    return () => ((live = false), clearTimeout(t))
  }, [])
  return name
}

export function useChat() {
  const [status, setStatus] = useState(null)
  useEffect(() => {
    let live = true
    const load = () => window.ivstudio.chat.status().then((s) => live && setStatus(s), () => {})
    load()
    const off = window.ivstudio.chat.onChange((chat) => live && setStatus((s) => (s ? { ...s, chat } : s)))
    return () => ((live = false), off())
  }, [])
  const reload = () => window.ivstudio.chat.status().then(setStatus, () => {})
  return [status, reload]
}

export function ChatButton({ open, popped = false, busy, waiting = false, onClick }) {
  return (
    <button className={`chat-open mono ${open ? 'on' : ''}`} onClick={onClick} aria-expanded={open} title={popped ? 'The chat is in its own window: bring it forward' : open ? 'Close the chat' : waiting ? '助手在等你回答' : '和助手聊'}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 5h16v11H9l-5 4z" />
      </svg>
      <span className="chat-open-label">Chat</span>
      {(busy || waiting) && <span className={`chat-open-dot ${waiting ? 'waiting' : ''}`} role="img" aria-label={waiting ? '在等你回答' : 'working'} />}
    </button>
  )
}

// a dropped or picked file, by its kind (agentchat.js attachmentOf decides for the agent; this is for the chips)
const FILE_KIND = [
  ['picture', /\.(png|jpe?g|webp|bmp|gif)$/i, '▣'],
  ['video', /\.(mp4|mov|webm|mkv|avi|m4v)$/i, '▶'],
  ['sound', /\.(wav|mp3|flac|m4a|ogg|aac)$/i, '♪'],
  ['text', /\.(txt|md|fountain|srt|vtt|json|csv)$/i, '¶']
]
const fileOf = (p) => {
  const k = FILE_KIND.find(([, re]) => re.test(p))
  return k ? { path: p, name: p.split(/[\\/]/).pop(), kind: k[0], icon: k[2] } : null
}
const FileChip = ({ f, onRemove }) => (
  <span className={`chat-file ${f.kind}`} title={f.path}>
    <span aria-hidden="true">{f.icon || FILE_KIND.find(([k]) => k === f.kind)?.[2]}</span>
    <span className="chat-file-name">{f.name}</span>
    {onRemove && (
      <button className="lora-chip-x" aria-label={`Take ${f.name} off`} onClick={onRemove}>
        ×
      </button>
    )}
  </span>
)

// the agent's markdown shown as formatting (chatText.js), built from React elements, never HTML
const Parts = ({ parts }) =>
  parts.map((p, i) => (p.b ? <strong key={i}>{p.t}</strong> : p.i ? <em key={i}>{p.t}</em> : p.code ? <code key={i} className="ct-code">{p.t}</code> : <span key={i}>{p.t}</span>))

function ChatText({ text }) {
  return (
    <div className="chat-text md">
      {chatLines(text).map((l, i) =>
        l.kind === 'rule' ? (
          <hr key={i} className="ct-rule" />
        ) : l.kind === 'head' ? (
          <div key={i} className="ct-head">
            <Parts parts={l.parts} />
          </div>
        ) : l.kind === 'bullet' ? (
          <div key={i} className="ct-bullet" style={l.indent ? { marginLeft: Math.min(l.indent, 8) * 6 } : undefined}>
            <span className="ct-mark">{l.mark}</span>
            <span>
              <Parts parts={l.parts} />
            </span>
          </div>
        ) : l.parts.length ? (
          <div key={i}>
            <Parts parts={l.parts} />
          </div>
        ) : (
          <div key={i} className="ct-gap" />
        )
      )}
    </div>
  )
}

// Copy on each of the agent's replies (GitHub #66): the whole reply as written, Markdown and all, for another
// assistant or a document.
function CopyReply({ text }) {
  const [done, setDone] = useState(false)
  if (!text) return null
  const copy = () =>
    navigator.clipboard?.writeText(text).then(
      () => (setDone(true), setTimeout(() => setDone(false), 1500)),
      () => {}
    )
  return (
    <button type="button" className={`chat-copy mono ${done ? 'done' : ''}`} onClick={copy} aria-label="Copy this reply" title="Copy this reply, with its Markdown">
      <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
        {done ? <path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /> : <path d="M5.5 5.5V3.2c0-.4.3-.7.7-.7h6.6c.4 0 .7.3.7.7v6.6c0 .4-.3.7-.7.7h-2.3M3.2 5.5h6.6c.4 0 .7.3.7.7v6.6c0 .4-.3.7-.7.7H3.2c-.4 0-.7-.3-.7-.7V6.2c0-.4.3-.7.7-.7z" fill="none" stroke="currentColor" strokeWidth="1.3" />}
      </svg>
      {done ? 'Copied' : 'Copy'}
    </button>
  )
}

// The assistant's question with answers to click (sitechat.js ask_person). reply: the person's next message, picked
// here or typed; until then the options can be clicked, also after a reload.
function Choice({ e, reply, busy, onChoose }) {
  const [on, setOn] = useState([])
  const picked = reply == null ? on : e.options.map((o) => o.label).filter((l) => (reply.picked ? reply.picked.includes(l) : l === reply.text.trim()))
  const open = reply == null
  return (
    <div className={`chat-choice ${open ? '' : 'answered'}`} role="group" aria-label={e.question}>
      <p className="chat-choice-q">{e.question}</p>
      <div className="chat-choice-list">
        {e.options.map((o) => {
          const lit = picked.includes(o.label)
          return (
            <button key={o.label} type="button" className={`chat-choice-opt ${lit ? 'on' : ''}`} disabled={!open || busy} aria-pressed={e.several || !open ? lit : undefined} onClick={() => (e.several ? setOn((l) => (l.includes(o.label) ? l.filter((x) => x !== o.label) : [...l, o.label])) : onChoose([o.label]))}>
              <span className="chat-choice-mark" aria-hidden="true">{lit ? '✓' : ''}</span>
              <span className="chat-choice-words">
                <b>{o.label}</b>
                {o.note && <span>{o.note}</span>}
              </span>
            </button>
          )
        })}
      </div>
      {open && e.several && (
        <button type="button" className="btn btn-primary chat-choice-go" disabled={!on.length || busy} onClick={() => onChoose(e.options.map((o) => o.label).filter((l) => on.includes(l)))}>
          {on.length ? `就选这 ${on.length} 项` : '先选几项'}
        </button>
      )}
      {open && <p className="chat-choice-hint">{e.several ? '可以多选。' : ''}都不合适的话，直接在下面打字告诉它。</p>}
    </div>
  )
}

// The card of a step that waits for the person. fields: what they type on it (a password, a key); it goes to the server
// with their Allow and to nobody else, the assistant included.
function AskButtons({ e, onAnswer }) {
  const [v, setV] = useState({})
  const [sent, setSent] = useState(false)
  const ready = !sent && (e.fields || []).every((f) => f.optional || v[f.name])
  const yes = () => {
    if (!ready) return
    if (e.fields) setSent(true)
    // it did not get there (the line dropped, the card is out of date): it can be sent again
    Promise.resolve(onAnswer(e.id, true, e.fields ? v : undefined)).then((r) => r || setSent(false))
  }
  return (
    <form
      className="chat-ask-form"
      autoComplete="off"
      onSubmit={(ev) => {
        ev.preventDefault()
        yes()
      }}
    >
      {e.fields?.map((f) => (
        <label key={f.name} className="chat-ask-field">
          <span>{f.label}</span>
          <input type={f.open ? 'text' : 'password'} autoComplete={f.open ? 'off' : 'new-password'} value={v[f.name] || ''} onChange={(ev) => setV((x) => ({ ...x, [f.name]: ev.target.value }))} />
        </label>
      ))}
      {e.fields?.some((f) => !f.open) && <p className="chat-ask-safe">你填的内容只交给服务器，助手看不到，也不会留在对话里。</p>}
      <div className="chat-ask-btns">
        <button type="submit" className="btn btn-primary chat-ask-yes" disabled={!ready}>
          {e.fields ? '确定' : '允许'}
        </button>
        <button type="button" className="btn chat-ask-no" onClick={() => onAnswer(e.id, false)}>
          {e.fields ? '取消' : '不允许'}
        </button>
      </div>
    </form>
  )
}

function Entry({ reply, busy, onChoose, e, onAnswer, onUndo, onOpenShot, agentName, userName, first, waiting, notify }) {
  if (e.kind === 'you')
    return (
      <div className="chat-row you">
        {first && userName && <span className="chat-name chat-name-you mono">{userName}</span>}
        <div className="chat-bubble you">
          {e.files?.length > 0 && (
            <div className="chat-files">
              {e.files.map((f) => (
                <FileChip key={f.path} f={f} />
              ))}
            </div>
          )}
          <span className="chat-text">{e.text}</span>
          {e.at && <span className="chat-time mono">{timeOf(e.at)}</span>}
        </div>
      </div>
    )
  // the agent's words: plain text under its name (TurnHead), not in a box
  if (e.kind === 'agent')
    return (
      <div className="chat-row agent">
        <div className="chat-bubble agent" title={e.at ? timeOf(e.at) : undefined}>
          <ChatText text={e.text} />
          <CopyReply text={e.text} />
        </div>
      </div>
    )
  if (e.kind === 'steps') {
    // the step an Allow card is still asking about hasn't been done yet
    const items = waiting ? e.items.slice(0, -1) : e.items
    return items.length ? <StepsLine items={items} /> : null
  }
  if (e.kind === 'problem') return <div className="chat-problem small" role="alert">{e.text}</div>
  // what the assistant made that can be had right here (sitechat.js madeFiles): a sound plays, a file downloads
  if (e.kind === 'made')
    return (
      <div className="chat-made">
        {e.files.map((f) =>
          f.kind === 'sound' ? (
            <div key={f.path} className="chat-made-sound">
              <span className="chat-made-name" title={f.name}>{f.name}</span>
              <audio controls preload="none" src={fileUrl(f.path)} aria-label={f.name} />
            </div>
          ) : f.url ? (
            // something of the website's own: an exported film, a share link
            <a key={f.url} className="chat-made-file" href={f.url} target={f.kind === 'link' ? '_blank' : undefined} rel="noreferrer" download={f.kind === 'link' ? undefined : f.name}>
              <span className="chat-made-name">{f.kind === 'link' ? new URL(f.url, window.location.href).href : f.name}</span>
              <span className="chat-made-do mono">{f.kind === 'link' ? '打开' : '下载'}</span>
            </a>
          ) : (
            <button key={f.path} className="chat-made-file" onClick={() => window.ivstudio.files.open(f.path).catch((err) => notify?.(`这个文件现在取不到：${zh(err.message)}`))} title={`下载 ${f.name}`}>
              <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                <path d="M12 4v12M6 11l6 6 6-6M4 20h16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span className="chat-made-name">{f.name}</span>
              <span className="chat-made-do mono">下载</span>
            </button>
          )
        )}
      </div>
    )
  // a batch that was made while nobody was looking (batches.js): what came out, the takes to see first, the reel
  if (e.kind === 'report')
    return (
      <div className="chat-report" role="group" aria-label={`“${e.title}”做完了`}>
        <p>{e.text}</p>
        {e.picks?.length > 0 && (
          <div className="chat-report-picks">
            {e.picks.map((p) => (
              <button key={p.jobId} className="btn btn-small" disabled={!p.projectId} onClick={() => onOpenShot?.(p.projectId)}>
                {p.label}
              </button>
            ))}
          </div>
        )}
        <Dailies entry={e} />
      </div>
    )
  // an edit the agent changed: put it back as it was
  if (e.kind === 'undo')
    return (
      <div className="chat-undo mono small">
        <span>Changed “{e.name}”</span>
        {e.done ? (
          <span className="dim">· undone</span>
        ) : (
          <button className="link-btn mono small" onClick={() => onUndo?.(e.id)}>
            Undo this change
          </button>
        )}
      </div>
    )
  if (e.kind === 'step')
    return (
      <div className={`chat-step mono small ${e.error ? 'err' : ''}`} title={e.detail || e.error || undefined}>
        <span aria-hidden="true">{e.error ? '!' : '✓'}</span> {e.label}
        {e.count > 1 && <span className="dim"> ×{e.count}</span>}
        {e.error && <span className="chat-step-why">{e.error}</span>}
      </div>
    )
  if (e.kind === 'choice') return <Choice e={e} reply={reply} busy={busy} onChoose={onChoose} />
  if (e.kind === 'ask') {
    const args = askArgs(e.args)
    return (
      <div className={`chat-ask ${e.answer ? 'answered' : ''}`} role={e.answer ? undefined : 'group'} aria-label={`Allow ${agentName}: ${e.label}?`}>
        <div className="chat-ask-top">
          <div className="chat-ask-title">{`允许${agentName}继续吗？`}</div>
          <div className="chat-ask-what">{e.label}</div>
          <p className="chat-ask-why small">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 7.5v5.5M12 16.5h.01" />
            </svg>
            <span>{e.why}</span>
          </p>
        </div>
        {args.length > 0 && (
          <dl className="chat-ask-args small">
            {args.slice(0, 6).map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        )}
        {e.answer ? (
          <p className="small chat-ask-answer">{e.answer === 'allow' ? '✓ Allowed' : e.answer === 'deny' ? 'Not allowed' : 'Not answered'}</p>
        ) : (
          <AskButtons e={e} onAnswer={onAnswer} />
        )}
      </div>
    )
  }
  return null
}

// The steps the agent took in a row, as one line that opens: "Checked your setup, wrote the prompt". A step that
// went wrong shows the line open, with why.
function StepsLine({ items }) {
  const bad = items.some((s) => s.error)
  const [open, setOpen] = useState(bad)
  const words = items.map((s, i) => (i ? s.label.charAt(0).toLowerCase() + s.label.slice(1) : s.label))
  const said = items.length > 3 ? `${words.slice(0, 2).join('，')}，还有 ${items.length - 2} 步` : words.join('，')
  return (
    <div className={`chat-steps ${bad ? 'err' : ''} ${open ? 'open' : ''}`}>
      <button className="chat-steps-line small" onClick={() => setOpen(!open)} aria-expanded={open} title={open ? 'Hide the steps' : 'Show each step'}>
        {/* the pill is drawn inside a 44 px tall button */}
        <span className="chat-steps-pill">
          <span className="chat-steps-tick" aria-hidden="true">
            {bad ? '!' : '✓'}
          </span>
          <span className="chat-steps-said">{said}</span>
          <span className="chat-steps-chev" aria-hidden="true">
            ›
          </span>
        </span>
      </button>
      {open && (
        <ul className="chat-steps-list small">
          {items.map((s, i) => (
            <li key={i} className={`chat-step ${s.error ? 'err' : ''}`} title={s.detail || s.error || undefined}>
              <span aria-hidden="true">{s.error ? '!' : '✓'}</span> {s.label}
              {s.count > 1 && <span className="dim"> ×{s.count}</span>}
              {s.error && <span className="chat-step-why">{s.error}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

// Who's talking, once at the start of each of the agent's turns: its first letter, its name and the time
const TurnHead = ({ name, at }) => (
  <div className="chat-turn-head">
    <span className="chat-av" aria-hidden="true">
      {(name || '?').trim().charAt(0).toUpperCase()}
    </span>
    <span className="chat-turn-name">{name}</span>
    {at && <span className="chat-turn-time">{timeOf(at)}</span>}
  </div>
)

// The History tab: every saved conversation (the newest 20), newest first, with its agent, and New chat at the top.
function when(at) {
  const d = new Date(at)
  if (Number.isNaN(d.getTime())) return ''
  const days = Math.floor((Date.now() - d.getTime()) / 86400000)
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  if (days < 1 && new Date().toDateString() === d.toDateString()) return `Today, ${time}`
  if (days < 2) return `Yesterday, ${time}`
  if (days < 7) return d.toLocaleDateString([], { weekday: 'long' })
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' })
}
function ChatList({ chats, current, busy, canStart, onOpen, onNew }) {
  return (
    <div className="chat-body chat-list">
      <div className="chat-list-top">
        <p className="small dim">{chats.length ? 'Your conversations, newest first. Open one to carry on where you left off.' : 'No conversations yet. They show up here once you send a message.'}</p>
        {canStart && (
          <button className="btn btn-small" disabled={busy} onClick={onNew} title="Start a new conversation">
            New chat
          </button>
        )}
      </div>
      {chats.length > 0 && (
        <ul className="chat-list-items">
          {chats.map((c) => (
            <li key={c.id}>
              <button className={`chat-list-item ${c.id === current ? 'on' : ''}`} disabled={busy && c.id !== current} onClick={() => onOpen(c.id)} aria-current={c.id === current ? 'true' : undefined}>
                <span className="chat-list-title">{c.title || 'Untitled'}</span>
                <span className="chat-list-meta mono small">
                  <span className="chat-list-dot" aria-hidden="true" /> {when(c.updatedAt)}
                  {c.id === current && <span className="chat-list-now"> · Open now</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

// How much this chat has read and written so far
function ContextMeter({ usage }) {
  const [open, setOpen] = useState(false)
  const box = useRef(null)
  useEffect(() => {
    if (!open) return
    const out = (e) => {
      if (e.type === 'keydown' ? e.key !== 'Escape' : box.current?.contains(e.target)) return
      if (e.type === 'keydown') e.stopImmediatePropagation()
      setOpen(false)
    }
    for (const t of ['pointerdown', 'keydown']) window.addEventListener(t, out, true)
    return () => ['pointerdown', 'keydown'].forEach((t) => window.removeEventListener(t, out, true))
  }, [open])
  if (!usage?.turns) return null
  return (
    <span className="chat-meter" ref={box}>
      <button className="chat-context" onClick={() => setOpen(!open)} aria-expanded={open} title="这段对话用了多少">
        <span className="mono">{tokens(usage.context || usage.input)}</span>
      </button>
      {open && (
        <div className="chat-usage" role="note">
          <b>这段对话用了多少</b>
          <dl>
            {[['读了', tokens(usage.input)], ['写了', tokens(usage.output)], ['来回', `${usage.turns} 次`]].map(([k, n]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{n}</dd>
              </div>
            ))}
          </dl>
          <p>前两个数是 token，文本模型按它算价，扣减积分。</p>
        </div>
      )}
    </span>
  )
}

// A batch's reel of every take, and the notes on what to look at first
function Dailies({ entry }) {
  const [d, setD] = useState(entry.dailies || null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const make = async () => {
    setBusy(true)
    setErr('')
    await window.ivstudio.batches.dailies(entry.batchId).then(setD, (x) => setErr(x.message))
    setBusy(false)
  }
  const save = (f) => window.ivstudio.files.open(f).catch((x) => setErr(x.message))
  return (
    <div className="chat-report-dailies">
      {d?.reel && <video src={`${fileUrl(d.reel)}#t=0.5`} controls preload="metadata" aria-label="合集：每条前面有一张说明卡" />}
      <div className="chat-report-picks">
        {d?.reel && (
          <button className="btn btn-small" onClick={() => save(d.reel)}>
            下载合集
          </button>
        )}
        {d?.notes && (
          <button className="btn btn-small" onClick={() => save(d.notes)}>
            下载说明
          </button>
        )}
        {!d && (
          <button className="btn btn-small" disabled={busy} onClick={make}>
            {busy ? '正在拼合集…' : '拼一条合集'}
          </button>
        )}
      </div>
      {err && <span className="small err">{err}</span>}
    </div>
  )
}

// Read aloud: on or off and which voice, kept on this PC (the chat's own choice, not the app's settings)
const SPEAK_KEY = 'iv.chatSpeak'
// the small print under the message box, once closed with its ×, stays closed on this PC
const FOOT_KEY = 'iv.chatFootHidden'
const footHidden = () => {
  try {
    return localStorage.getItem(FOOT_KEY) === '1'
  } catch {
    return false
  }
}
const readSpeak = () => {
  try {
    return { on: false, voiceId: null, ...JSON.parse(localStorage.getItem(SPEAK_KEY) || '{}') }
  } catch {
    return { on: false, voiceId: null }
  }
}

export default function ChatPanel({ status, reload, onClose, context, go, notify, ask, clearAsk, openShot, openRef, popped = false }) {
  const [tab, setTab] = useState('chat')
  const [text, setText] = useState('')
  const [about, setAbout] = useState(null)
  const [aboutShow, setAboutShow] = useState(null)
  const [files, setFiles] = useState([])
  const [dropping, setDropping] = useState(false)
  const [speak, setSpeakState] = useState(readSpeak)
  const [sayPoints, setSayPoints] = useState(null) // what one reply read in a voice of theirs costs
  // "Follow the assistant" (agentFollow.js): the page beside the chat goes where it works
  const following = useFollowPref()
  // said once, from the switch itself: the first time the page follows (what is happening, how to stop it), and
  // when it didn't follow because the person had typed something on the page that leaving would lose
  const [followTip, setFollowTip] = useState(null)
  const eyeRef = useRef(null)
  useEffect(() => {
    let timer = null
    const on = (e) => {
      setFollowTip(e.detail === 'typed' ? 'typed' : 'first')
      clearTimeout(timer)
      timer = setTimeout(() => setFollowTip(null), 12000)
    }
    window.addEventListener('iv:follow-told', on)
    return () => (window.removeEventListener('iv:follow-told', on), clearTimeout(timer))
  }, [])
  // its little arrow points at the eye
  const tipX = () => {
    const eye = eyeRef.current?.getBoundingClientRect()
    const head = eyeRef.current?.closest('.chat-head')?.getBoundingClientRect()
    return eye && head ? Math.max(12, Math.round(head.right - 16 - (eye.left + eye.width / 2) - 5)) : 96
  }
  const [voices, setVoices] = useState(null)
  const [pinned, setPinned] = useState(false)
  const [noFoot, setNoFoot] = useState(footHidden)
  const hideFoot = () => {
    setNoFoot(true)
    try {
      localStorage.setItem(FOOT_KEY, '1')
    } catch {}
  }
  const setSpeak = (patch) =>
    setSpeakState((s) => {
      const next = { ...s, ...patch }
      try {
        localStorage.setItem(SPEAK_KEY, JSON.stringify(next))
      } catch {}
      return next
    })
  // files dropped on the panel or picked with the paperclip: up to 10, of the kinds the agent can use
  const addFiles = (paths) => {
    const add = (paths || []).map(fileOf)
    const skipped = add.filter((f) => !f).length
    if (skipped) notify?.('Only pictures, videos, sound and text files (scripts, notes) can go in the chat.')
    setFiles((now) => [...now, ...add.filter((f) => f && !now.some((x) => x.path === f.path))].slice(0, 10))
  }
  const bodyRef = useRef(null)
  const inputRef = useRef(null)
  const audioRef = useRef(null)
  const chat = status?.chat
  const pick = !!status?.ready
  const called = status?.agentName || ASSISTANT
  const busy = !!chat?.busy
  const act = (fn) => async (...a) => {
    try {
      await fn(...a)
    } catch (err) {
      notify?.(err.message)
    }
  }
  // follow the conversation as it grows
  const count = chat?.entries?.length || 0
  const lastText = chat?.entries?.[count - 1]?.text
  useEffect(() => {
    const b = bodyRef.current
    if (b) b.scrollTop = b.scrollHeight
  }, [count, lastText, busy, chat?.id, tab])
  useEffect(() => {
    inputRef.current?.focus()
  }, [chat?.id])
  // the message box grows with what's typed, up to about six lines
  useEffect(() => {
    const t = inputRef.current
    if (!t) return
    t.style.height = 'auto'
    t.style.height = `${Math.min(t.scrollHeight, 160)}px`
  }, [text])
  // the voices to read replies in (Audio → Voices), once Read aloud is on
  useEffect(() => {
    if (speak.on && !voices) {
      window.ivstudio.voices.list().then(setVoices, () => setVoices([]))
      relayApi().tools().then((t) => setSayPoints(soundPoints(t)), () => {})
    }
  }, [speak.on])

  // reading: 'making' while the voice is made (a few seconds), 'playing' while it plays. readTurn drops a read that's finished after a newer message was sent.
  const [reading, setReading] = useState(null)
  const hearingEl = useHearing()
  const readTurn = useRef(0)
  const stopSpeaking = () => {
    readTurn.current += 1
    const a = audioRef.current
    audioRef.current = null
    if (a) a.pause()
    stopReading()
    setReading(null)
  }
  // with the chat in its own window, the main window's page and selection come from there (App.jsx chat:setContext)
  const contextNow = () => (popped ? null : { ...(context || {}), selection: selectionFor(context?.page) })
  const sendWords = async (t, aboutNow = about, withFiles = files, shown = null) => {
    stopSpeaking()
    stopVoice()
    setText('')
    setAbout(null)
    setFiles([])
    // the bubble reads what the person would say; ids and paths stay in what the agent gets
    const seen = shown || (aboutNow ? `${zh('About')}${zh(aboutShow || aboutNow)}：\n${t}` : null)
    await window.ivstudio.chat.send({ text: aboutNow ? `About ${aboutNow}:\n${t}` : t, ...(seen ? { shown: seen } : {}), context: contextNow(), files: withFiles.map((f) => f.path) })
  }
  const send = act(async (words, aboutNow = about, shown = null) => {
    const t = (words ?? text).trim()
    if ((!t && !files.length) || busy) return
    const w = waiting.current
    waiting.current = null
    if (words === undefined && w && t === w.said.trim()) return void (await sendWords(w.text, w.about, files, w.said))
    await sendWords(t, aboutNow, files, shown)
  })
  // an answer clicked on the assistant's question: sent as the person's words. The message box is left alone: what they
  // are writing meanwhile, and the files they had ready, are for their next message.
  const choosing = useRef(false)
  const choose = act(async (picked) => {
    if (busy || choosing.current) return
    choosing.current = true
    try {
      stopSpeaking()
      await window.ivstudio.chat.send({ text: picked.join('、'), picked, context: contextNow(), files: [] })
    } finally {
      choosing.current = false
    }
  })
  // Read aloud: when a turn ends, its words are read in the chosen voice (chat:say)
  const wasBusy = useRef(busy)
  useEffect(() => {
    const ended = wasBusy.current && !busy
    wasBusy.current = busy
    if (!ended || !speak.on || !chat?.entries?.length) return
    const lastYou = chat.entries.map((e) => e.kind).lastIndexOf('you')
    const now = chat.entries.slice(lastYou + 1)
    const browser = !speak.voiceId && canRead()
    // a question at the end is always read whole: the words before it make room (chat:say reads 600 characters)
    const q = now.find((e) => e.kind === 'choice')
    const asks = q ? [`${q.question} ${q.options.map((o) => o.label).join('，')}。`, q.question].find((t) => t.length <= 500) : ''
    const room = (browser ? 1200 : 600) - asks.length - 1
    let words = now.filter((e) => e.kind === 'agent').map((e) => e.text).join(' ')
    if (words.length > room) {
      const cut = words.slice(0, room)
      words = cut.slice(0, Math.max(...['。', '！', '？', '. ', '\n'].map((x) => cut.lastIndexOf(x))) + 1) || cut
    }
    const said = [words, asks].filter(Boolean).join(' ')
    if (!said.trim()) return
    const mine = (readTurn.current += 1)
    // no voice picked: the browser's own, free; else the person's voice on the relay
    if (browser) {
      setReading('playing')
      return readAloud(said.replace(/[*_`#>|]+/g, ' ').replace(/https?:\S+/g, '').slice(0, 1200), () => readTurn.current === mine && setReading(null))
    }
    setReading('making')
    window.ivstudio.chat
      .say({ text: said, voiceId: speak.voiceId })
      .then((r) => {
        if (readTurn.current !== mine) return
        const a = new Audio(fileUrl(r.file))
        audioRef.current = a
        a.onended = () => audioRef.current === a && setReading(null)
        setReading('playing')
        a.play().catch(() => setReading(null))
      })
      .catch((err) => {
        if (readTurn.current === mine) setReading(null)
        notify?.(err.message)
      })
  }, [busy])
  useEffect(() => () => stopSpeaking(), [])

  // one handed over while the assistant is still answering: the box shows the person's words, what the assistant needs
  // to know with them (ids, files) is kept here and goes along, as long as those words are sent as they are
  const waiting = useRef(null) // { said, text, about }
  // a question handed over from elsewhere in the app (askAgent): sent at once when it says so and the agent is free,
  // otherwise left in the box with what it's about
  useEffect(() => {
    if (!ask || !status) return
    clearAsk?.()
    setTab('chat')
    const said = ask.say ? (ask.raw ? ask.say : zh(ask.say)) : null
    if (ask.send && pick && !busy && ask.text) send(ask.text, ask.about, said || (ask.about ? `${zh('About')}${zh(ask.show || ask.about)}：\n${zh(ask.text)}` : zh(ask.text)))
    else {
      setAbout(ask.about || null)
      setAboutShow(ask.show || null)
      // what waits in the box is what the person would say themselves, never the directions meant for the assistant
      if (said || ask.text) setText(said || zh(ask.text))
      waiting.current = said && ask.text ? { said, text: ask.text, about: ask.about || null } : null
      if (ask.send && busy) notify?.('助手还在回答。你的问题已经放在输入框里，等它说完再发。')
      inputRef.current?.focus()
    }
  }, [ask, !!status])
  const fresh = act(async () => {
    await window.ivstudio.chat.new()
    reload?.()
  })
  const openChat = act(async (id) => {
    await window.ivstudio.chat.open(id)
    reload?.()
  })
  const answer = act((id, allow, values) => window.ivstudio.chat.answer({ id, allow, ...(values ? { values } : {}) }))
  const undo = act((id) => window.ivstudio.chat.undo(id))
  const stop = act(async () => {
    stopSpeaking()
    await window.ivstudio.chat.stop()
  })
  const popOut = act(() => window.ivstudio.chat.popout())
  const dock = act(() => window.ivstudio.chat.dock())
  const pin = act(async () => setPinned(await window.ivstudio.chat.pin(!pinned)))
  const sendIcon = (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 12l14-7-5 14-2-6z" />
    </svg>
  )

  return (
    <aside
      className={`chat-panel ${dropping ? 'dropping' : ''} ${popped ? 'popped' : ''}`}
      aria-label="Chat"
      onDragOver={(ev) => {
        if (!pick || ![...(ev.dataTransfer?.types || [])].includes('Files')) return
        ev.preventDefault()
        setDropping(true)
      }}
      onDragLeave={(ev) => !ev.currentTarget.contains(ev.relatedTarget) && setDropping(false)}
      onDrop={(ev) => {
        if (!pick) return
        ev.preventDefault()
        setDropping(false)
        addFiles([...(ev.dataTransfer?.files || [])].map((f) => window.ivstudio.media.pathFor(f)).filter(Boolean))
      }}
    >
      <header className="chat-head">
        <h2>Chat</h2>
        <span className="spacer" />
        {pick && (
          <button className="chat-icon chat-new-icon" disabled={busy || !chat?.entries?.length} onClick={async () => (await fresh(), setTab('chat'))} title="Start a new chat" aria-label="Start a new chat">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6M17.5 3.5a2.1 2.1 0 0 1 3 3L12 15l-4 1 1-4z" />
            </svg>
          </button>
        )}
        <div className="chat-tabs" role="tablist" aria-label="Chat, history or activity">
          <button role="tab" aria-selected={tab === 'chat'} className={tab === 'chat' ? 'on' : ''} onClick={() => setTab('chat')}>
            对话
          </button>
          <button role="tab" aria-selected={tab === 'chats'} className={`chat-tab-chats ${tab === 'chats' ? 'on' : ''}`} onClick={() => setTab('chats')} title="Your earlier conversations">
            History
          </button>
          <button role="tab" aria-selected={tab === 'activity'} className={`chat-tab-activity ${tab === 'activity' ? 'on' : ''}`} onClick={() => setTab('activity')} title="Everything agents did in IV Studio">
            Activity
          </button>
        </div>
        {pick && !popped && (
          <button
            ref={eyeRef}
            className={`chat-icon chat-follow ${following ? 'on' : ''}`}
            onClick={() => (setFollowTip(null), setFollowPref(!following))}
            aria-pressed={following}
            title={following ? '跟着助手看：开着。助手做到哪，旁边的页面就跟到哪。点一下关掉' : '跟着助手看：关着。点一下打开，助手做到哪，旁边的页面就跟到哪'}
            aria-label="跟着助手看"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z" />
              <path d="M12 14.8a2.8 2.8 0 1 0 0-5.6 2.8 2.8 0 0 0 0 5.6z" />
              {!following && <path d="M4.5 4.5l15 15" />}
            </svg>
          </button>
        )}
        {followTip && pick && !popped && (
          <div className="chat-follow-tip" role="status" style={{ '--tip-x': `${tipX()}px` }}>
            {followTip === 'typed'
              ? '这一页上有你刚打的字，离开会丢，所以这一轮没有带你跳转。助手照常在做，做完会在对话里告诉你。'
              : '页面在跟着助手走：它做到哪，旁边就跟到哪。不想跟，点这个眼睛图标；你自己一动手，这一轮它也不再带你跳转。'}
            <button type="button" onClick={() => setFollowTip(null)}>
              知道了
            </button>
          </div>
        )}
        <Help page="chat" compact />
        {pick && tab === 'chat' && (
          <button
            className={`chat-icon chat-speak ${speak.on ? 'on' : ''}`}
            onClick={() => {
              if (speak.on) stopSpeaking()
              setSpeak({ on: !speak.on })
            }}
            aria-pressed={speak.on}
            title={speak.on ? 'Reading replies aloud: click to stop' : '把回答读出来'}
            aria-label="Read replies aloud"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 9h4l5-4v14l-5-4H4z" />
              {speak.on ? <path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" /> : <path d="M17 9l5 6M22 9l-5 6" />}
            </svg>
          </button>
        )}
        {popped ? (
          <>
            <button className={`chat-icon ${pinned ? 'on' : ''}`} onClick={pin} aria-pressed={pinned} title={pinned ? 'Stop keeping the chat on top' : 'Keep the chat on top of other windows'} aria-label="Keep on top">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M9 3h6l-1 6 4 4H6l4-4zM12 13v8" />
              </svg>
            </button>
            <button className="chat-icon chat-dock" onClick={dock} title="Put the chat back in the app" aria-label="Put the chat back in the app">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M3 4h18v16H3zM15 4v16M11 9l-3 3 3 3" />
              </svg>
            </button>
          </>
        ) : (
          <>
            <button className="chat-icon chat-popout" onClick={popOut} title="Open the chat in its own window" aria-label="Open the chat in its own window">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6" />
              </svg>
            </button>
            <button className="chat-icon" aria-label="Close the chat" title="Close the chat" onClick={onClose}>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </>
        )}
      </header>

      {tab === 'activity' ? (
        <ActivityLog notify={notify} openRef={openRef} />
      ) : tab === 'chats' ? (
        <ChatList
          chats={status?.chats || []}
          current={chat?.id}
          busy={busy}
          canStart={!!pick}
          onOpen={async (id) => {
            if (id !== chat?.id) await openChat(id)
            setTab('chat')
          }}
          onNew={async () => {
            await fresh()
            setTab('chat')
          }}
        />
      ) : (
        <>
          {/* reading aloud: what's happening and the voice, only while it's on (the agent and model are in the message box) */}
          {(reading || speak.on) && (
          <div className="chat-subhead">
            {reading && (
              <button className="chat-reading mono small" onClick={stopSpeaking} title="Stop reading aloud">
                <span className="agent-dot live" aria-hidden="true" /> {reading === 'making' ? 'Getting the voice ready…' : 'Reading aloud'} ×
              </button>
            )}
            {speak.on && (
              <select className="chat-voice-pick small" value={speak.voiceId || ''} onChange={(ev) => setSpeak({ voiceId: ev.target.value || null })} aria-label="Voice that reads replies" title="The voice that reads replies">
                <option value="">浏览器自带的声音，不花钱</option>
                {(voices || []).map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}（每条回答{pointsWords(sayPoints)}）
                  </option>
                ))}
              </select>
            )}
          </div>
          )}
          {!pick ? (
            <div className="chat-body chat-setup">
              <span className="chat-av big" aria-hidden="true">
                助
              </span>
              <h3 className="chat-hello">先接入模型服务</h3>
              <p className="small">助手要用文本模型。接入后，它能替你写提示词、拍镜头、配音和剪辑，花钱之前都会先问你。</p>
              <button className="btn btn-primary" onClick={openSettings}>
                去设置
              </button>
            </div>
          ) : (
            <>
              <div className="chat-body" ref={bodyRef} aria-live="polite">
                {!chat?.entries?.length ? (
                  <div className="chat-empty">
                    <span className="chat-av big" aria-hidden="true">
                      {called.trim().charAt(0).toUpperCase()}
                    </span>
                    <h3 className="chat-hello">{status?.userName ? `Hi ${status.userName}. What are we making?` : 'What are we making?'}</h3>
                    <p className="small">问片子的事，或者直接说想做什么：写提示词、拍镜头、配音、剪辑都可以。要花钱或删东西之前，会先问你。</p>
                    <div className="chat-ideas">
                      {ideasFor(context?.characterId ? 'character' : context?.page).map((i) => (
                        <button key={i} className="chat-idea small" onClick={() => (setText(zh(i)), inputRef.current?.focus())}>
                          <span className="chat-idea-icon" aria-hidden="true">
                            <svg viewBox="0 0 24 24">
                              <path d={ideaIcon(i)} />
                            </svg>
                          </span>
                          <span>{i}</span>
                        </button>
                      ))}
                    </div>
                    <Recipes notify={notify} />
                  </div>
                ) : (
                  foldSteps(chat.entries).map((e, i, all) => {
                    const name = called
                    // the agent's name and the time once, where its turn starts
                    const starts = AGENT_SIDE.has(e.kind) && !AGENT_SIDE.has(all[i - 1]?.kind)
                    const turn = starts ? all.slice(i) : []
                    const end = turn.findIndex((x) => x.kind === 'you')
                    const at = (end < 0 ? turn : turn.slice(0, end)).find((x) => (x.kind === 'agent' || x.kind === 'choice') && x.at)?.at
                    return (
                      <div key={e.key} className={`chat-item ${AGENT_SIDE.has(e.kind) ? 'side-agent' : ''}`}>
                        {starts && <TurnHead name={name} at={at} />}
                        <Entry reply={e.kind === 'choice' ? all.slice(i + 1).find((x) => x.kind === 'you') || null : null} busy={busy} onChoose={choose} notify={notify} waiting={all[i + 1]?.kind === 'ask' && !all[i + 1].answer} onOpenShot={openShot} e={e} onAnswer={answer} onUndo={undo} agentName={name} userName={status?.userName} first={e.kind !== all[i - 1]?.kind} />
                      </div>
                    )
                  })
                )}
                {busy && (
                  <div className="chat-row agent chat-working">
                    {!AGENT_SIDE.has(chat.entries[chat.entries.length - 1]?.kind) && <TurnHead name={called} />}
                    <div className="chat-bubble agent chat-typing" aria-label={`${chat.name} is working`}>
                      <span />
                      <span />
                      <span />
                    </div>
                  </div>
                )}
              </div>
              {chat?.renders?.length > 0 && (
                <div className="chat-renders">
                  {chat.renders.map((r) => (
                    <div key={r.id} className="chat-render small">
                      <span className="mono">{KIND[r.kind] || r.kind || 'Render'}</span>
                      <span className="dim">{RENDER[r.status] || r.status}</span>
                      {r.status === 'running' && r.progress != null && (
                        <span className="agent-bar" aria-label={`${r.progress}%`}>
                          <span style={{ width: `${r.progress}%` }} />
                        </span>
                      )}
                    </div>
                  ))}
                  <button className="link-btn small" onClick={() => (popped ? openRef?.('shots') : go?.('library'))}>
                    Open Shots →
                  </button>
                </div>
              )}
              <div className="chat-dock-area">
                {about && (
                  <div className="chat-about small">
                    <span className="dim">About</span> <span className="chat-about-what">{aboutShow || about}</span>
                    <button className="lora-chip-x" aria-label="Not about this any more" onClick={() => setAbout(null)}>
                      ×
                    </button>
                  </div>
                )}
                {files.length > 0 && (
                  <div className="chat-files chat-files-ready">
                    {files.map((f) => (
                      <FileChip key={f.path} f={f} onRemove={() => setFiles((now) => now.filter((x) => x.path !== f.path))} />
                    ))}
                  </div>
                )}
                <div className={`chat-composer`}>
                  {
                    <>
                      <textarea
                        ref={inputRef}
                        rows={1}
                        value={text}
                        placeholder={`Message ${called}…`}
                        aria-label={`Message ${called}`}
                        onChange={(ev) => setText(ev.target.value)}
                        onKeyDown={(ev) => {
                          if (ev.key === 'Enter' && !ev.shiftKey && !ev.nativeEvent.isComposing) {
                            ev.preventDefault()
                            send()
                          }
                        }}
                      />
                      <div className="chat-composer-row">
                      <button className="chat-icon chat-attach" disabled={busy || files.length >= 10} onClick={act(async () => addFiles(await window.ivstudio.files.pick('chat')))} title="Add pictures, videos, sound or a script (or drop them on the chat)" aria-label="Add files">
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                          <path d="M20 11.5l-7.8 7.8a5 5 0 0 1-7.1-7.1l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4l7.8-7.8" />
                        </svg>
                      </button>
                      <button className={`chat-icon chat-mic ${hearingEl && hearingEl === inputRef.current ? 'on' : ''}`} onClick={() => (inputRef.current?.focus(), talk(inputRef.current, notify))} aria-pressed={!!hearingEl && hearingEl === inputRef.current} aria-label="说话输入" title={hearingEl && hearingEl === inputRef.current ? '停止听写' : '说话输入'}>
                        {hearingEl && hearingEl === inputRef.current ? <i aria-hidden="true" /> : MIC}
                      </button>
                      <ChatModelPicker model={status?.model} busy={busy} notify={notify} />
                      <ContextMeter usage={chat?.usage} />
                      <span className="spacer" />
                      {busy ? (
                        <button className="chat-send-round stop" onClick={stop} title="Stop the answer (and the renders it started)" aria-label="Stop">
                          <svg viewBox="0 0 24 24" aria-hidden="true">
                            <rect x="7" y="7" width="10" height="10" rx="1.5" />
                          </svg>
                        </button>
                      ) : (
                        <button className="chat-send-round" disabled={!text.trim() && !files.length} onClick={() => send()} title="Send (Enter)" aria-label="Send">
                          {sendIcon}
                        </button>
                      )}
                      </div>
                    </>
                  }
                </div>
                {/* the small print, with an × that closes it for good on this PC */}
                {!noFoot && (
                <div className="chat-foot small dim">
                  <svg className="chat-foot-shield" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6z" />
                  </svg>
                  <p>
                  助手用文本模型，这个网站里你能做的事它都能替你做。要花积分或删东西时，会先让你点头。
                  </p>
                  <button className="chat-foot-x" onClick={hideFoot} aria-label="不再显示这一行" title="不再显示这一行">
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M7 7l10 10M17 7L7 17" />
                    </svg>
                  </button>
                </div>
                )}
              </div>
            </>
          )}
        </>
      )}
    </aside>
  )
}
