import { useEffect, useRef, useState } from 'react'

// Following the assistant: the page beside the chat goes where the assistant is working and shows what it does
// (service/follow.js says where each step happens; components/AgentPresence.jsx draws its pointer).

const KEY = 'iv.follow'
const TOLD = 'iv.followTold'
export const followPref = () => {
  try {
    return localStorage.getItem(KEY) !== '0'
  } catch {
    return true
  }
}
// the switch in the chat's header; every part of the window hears it
export function setFollowPref(on) {
  try {
    localStorage.setItem(KEY, on ? '1' : '0')
  } catch {}
  window.dispatchEvent(new CustomEvent('iv:follow', { detail: !!on }))
}
export function useFollowPref() {
  const [on, setOn] = useState(followPref)
  useEffect(() => {
    const f = (e) => setOn(!!e.detail)
    window.addEventListener('iv:follow', f)
    return () => window.removeEventListener('iv:follow', f)
  }, [])
  return on
}

// A page reads its list again when the assistant has made or changed something: it works in another process, so the
// page would not know. fn(act) runs after any step that wasn't only a look, whatever it was: guessing from its name which
// lists it touches missed some, and an old list saved again would undo the assistant's work. Steps in a row count once.
export function useAgentDone(fn) {
  const ref = useRef(fn)
  ref.current = fn
  useEffect(() => {
    let t = 0
    const on = (e) => {
      if (e.detail?.look) return
      clearTimeout(t)
      t = setTimeout(() => ref.current(e.detail), 150)
    }
    window.addEventListener('iv:agent-done', on)
    return () => (clearTimeout(t), window.removeEventListener('iv:agent-done', on))
  }, [])
}

// A field the assistant has just written shows its words arriving, as if typed: only in a window that is following
// it, only for what it wrote in the last moments (thing: the field's name, "field:look"), never for the person's own
// typing. Returns what to show for value.
let wrote = { things: [], at: 0 }
const justWrote = (thing) => Date.now() - wrote.at < 2500 && wrote.things.includes(thing)
const quiet = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('rm')
export function useTyped(value, thing) {
  const text = typeof value === 'string' ? value : ''
  // the words arriving now: { text, n: how many of its letters show }. Anything else shows as it is, in the same draw
  // it changed in (a field that showed its old words for one draw more would throw the person's caret to the end)
  const [run, setRun] = useState(null)
  const seen = useRef(null) // the value last handled
  const arriving = !!text && text !== seen.current && justWrote(thing) && !quiet()
  useEffect(() => {
    if (text === seen.current) return
    seen.current = text
    if (!arriving) return void setRun(null)
    setRun({ text, n: 0 })
    // the whole of it in about half a second, however long it is
    const step = Math.max(1, Math.ceil(text.length / 24))
    let n = 0
    const timer = setInterval(() => {
      n += step
      setRun(n >= text.length ? null : { text, n })
      if (n >= text.length) clearInterval(timer)
    }, 22)
    return () => (clearInterval(timer), setRun(null))
  }, [text])
  return arriving ? '' : run?.text === text ? text.slice(0, run.n) : text
}

// wide enough for the chat to sit at the side with the page beside it (embed.css gives the page its margin from this
// width; narrower, the chat lies over the page)
const WIDE = 1100
function useWide() {
  const [wide, setWide] = useState(() => window.innerWidth >= WIDE)
  useEffect(() => {
    const on = () => setWide(window.innerWidth >= WIDE)
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  return wide
}
// The page can be seen right now: this tab is in front, the site is showing the studio (a hidden frame keeps its
// size but its parts have no box), and no dialog is open over the page.
// (on the assistant's own page the chat is the page and there is no <main> to see: the test is on the body)
const OVERLAYS = '.modal-backdrop, .gen-backdrop, .viewer-backdrop, .lora-picker-backdrop, .incog-backdrop, dialog[open]'
const showing = () => !document.hidden && document.body.getClientRects().length > 0
const inSight = () => showing() && !document.querySelector(OVERLAYS)
// this window's name to the assistant: each tab is followed, and answers, for itself
const WIN = window.__yyClient || Math.random().toString(36).slice(2, 10)
const TAIL = 6000 // after a turn's end, what its last steps did may still be playing out
const MODIFIER = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'ContextMenu', 'OS'])
// pages that save what is typed into them by themselves (the editor as it goes, a character's fields when they lose
// focus): leaving them loses nothing
const KEEPS = new Set(['edit', 'character'])
// fields that hold words: a tick, a slider or a list picked from is not something typed
const WORDS = 'textarea, [contenteditable="true"], input:not([type]), input[type="text"], input[type="search"], input[type="url"], input[type="number"], input[type="email"]'
const filled = (el) => el.isConnected && !!String(el.value ?? el.textContent ?? '').trim()

// The window follows the assistant (App.jsx).
//   where()         the place showing now, { page, id }
//   go(place, n, still)  opens a place; n is how many places it has opened in this turn so far (after the first, App
//                   swaps the browser's history entry instead of adding one, so Back goes to where the person was).
//                   still(): may it still go there? Asked again when opening takes a moment
//   open            the chat is open in this window (at the side, or as its own page)
//   busy            a turn is running
// Returns { took(): the person went somewhere themselves (the site's menu, a link in the chat) }.
//
// The person always comes first. A click or a key in the page while a turn runs, going somewhere themselves, or
// something they typed on the page that leaving would lose: the window stops following until the turn is over (or
// until they switch following off and on again), and the step that was waiting for this window goes ahead at once.
export function useFollow({ where, go, open, busy }) {
  const pref = useFollowPref()
  const wide = useWide()
  const watching = pref && open && wide
  const took = useRef(false)
  const typed = useRef({ at: '', els: new Set() }) // where the person typed something into the page, and the fields
  const jumps = useRef(0)
  const told = useRef(false) // this window told the assistant it is watching
  const born = useRef(Date.now())
  const now = useRef({})
  now.current = { where, go, watching, busy }
  const endedAt = useRef(0)
  const ran = useRef(false) // a turn has run in this window
  const placeKey = (p) => `${p?.page || ''}:${p?.id || ''}`
  const hereKey = placeKey(where())
  useEffect(() => {
    if (typed.current.at !== hereKey) typed.current = { at: '', els: new Set() }
  }, [hereKey])
  // what was typed is still there (not sent, not emptied again)
  const unsaved = (key) => typed.current.at === key && [...typed.current.els].some(filled)
  // a turn is running, or its last steps are still being shown
  const acting = () => now.current.busy || Date.now() - endedAt.current < TAIL
  const answer = (id) => window.ivstudio.chat.seen(id, WIN).catch(() => {})
  const say = (detail) => window.dispatchEvent(new CustomEvent('iv:agent', { detail }))
  const tell = (on) => {
    // only a window that said it is watching takes it back: a second tab with the chat closed has nothing to say
    if (!on && !told.current) return
    told.current = on
    window.ivstudio.chat.follow(on, WIN).catch(() => {})
  }
  const takeOver = () => {
    if (took.current) return
    took.current = true
    jumps.current = 0 // where the person goes now is where Back should lead, should following start again
    // nothing waits for this window any more (a step that is waiting now goes ahead), and the pointer goes
    tell(false)
    say({ phase: 'off' })
  }
  // each turn starts afresh (before the assistant is told, below)
  useEffect(() => {
    if (!busy) return void (ran.current && (endedAt.current = Date.now()))
    ran.current = true
    took.current = false
    jumps.current = 0
  }, [busy])
  // the assistant is told whether a window is watching: only then does it wait for the window before each step
  // (said again as each turn starts: after a wait nobody answered, it stops waiting until told)
  useEffect(() => {
    tell(watching && !took.current && showing())
    if (!watching) say({ phase: 'off' })
  }, [watching, busy])
  // switched on by hand: following starts again, also in a turn the person had taken over
  useEffect(() => {
    if (!pref) return
    took.current = false
    if (now.current.watching && busy && showing()) tell(true)
  }, [pref])
  useEffect(() => {
    // a click, a real key or a scroll in the page itself (not the chat, not a message that popped up, not Shift on
    // its own). A key with nothing focused is the page's too: Space plays, Ctrl+Z takes back
    const inPage = (e) => e.isTrusted && acting() && !!e.target?.closest?.('main') && !e.target.closest('.chat-panel')
    const down = (e) => inPage(e) && takeOver()
    // copying the assistant's words is not working on the page
    const copying = (e) => (e.ctrlKey || e.metaKey) && ['c', 'a'].includes(e.key.toLowerCase())
    const key = (e) => (inPage(e) || (e.isTrusted && acting() && e.target === document.body)) && !MODIFIER.has(e.key) && !copying(e) && takeOver()
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('wheel', down, { capture: true, passive: true })
    window.addEventListener('keydown', key, true)
    return () => (window.removeEventListener('pointerdown', down, true), window.removeEventListener('wheel', down, true), window.removeEventListener('keydown', key, true))
  }, [])
  // what the person typed into the page: leaving the page would lose it (most pages keep no draft)
  useEffect(() => {
    const on = (e) => {
      const here = now.current.where()
      if (!e.isTrusted || !e.target?.closest?.('main') || e.target.closest('.chat-panel') || KEEPS.has(here.page)) return
      const field = e.target.closest(WORDS)
      if (!field) return
      const key = placeKey(here)
      if (typed.current.at !== key) typed.current = { at: key, els: new Set() }
      typed.current.els.add(field)
    }
    window.addEventListener('input', on, true)
    return () => window.removeEventListener('input', on, true)
  }, [])
  // the tab went behind another, or the site shows another page: the pointer has nobody to show to, and the assistant
  // doesn't wait for this window until it is back
  useEffect(() => {
    const on = () => {
      if (showing()) return void (now.current.watching && !took.current && tell(true))
      tell(false)
      say({ phase: 'off' })
    }
    document.addEventListener('visibilitychange', on)
    window.addEventListener('yy:show', on)
    return () => (document.removeEventListener('visibilitychange', on), window.removeEventListener('yy:show', on))
  }, [])
  useEffect(
    () =>
      window.ivstudio.chat.onAct((act) => {
        const s = now.current
        // lists are read again whether or not the window follows
        if (act.phase === 'done') window.dispatchEvent(new CustomEvent('iv:agent-done', { detail: act }))
        // the turn is over: the pointer goes, wherever it was left
        if (act.phase === 'end') return say(s.watching && !took.current && inSight() ? act : { phase: 'off' })
        if (s.watching && !took.current && !showing()) tell(false)
        // not watching (the switch is off, the person took over, the page can't be seen): the step is not kept
        // waiting, and nothing moves
        if (!s.watching || took.current || !inSight()) {
          if (act.phase === 'start') answer(act.id)
          return
        }
        if (!act.place) return
        // what the assistant just wrote, for a field that shows it arriving (useTyped)
        if (act.phase === 'done') wrote = { things: act.place.things || [], at: Date.now() }
        let move = null
        if (act.phase === 'start' || act.phase === 'done') {
          const here = s.where()
          if (placeKey(here) !== placeKey(act.place)) {
            // the person typed something on this page: it stays, and so do they
            if (unsaved(placeKey(here))) {
              if (act.phase === 'start') answer(act.id)
              takeOver()
              window.dispatchEvent(new CustomEvent('iv:follow-told', { detail: 'typed' }))
              return
            }
            // the pointer makes the move (after what the last step did has had its moment), not this handler
            move = () => {
              const still = () => now.current.watching && !took.current && acting() && inSight()
              const from = placeKey(now.current.where())
              if (!still() || from === placeKey(act.place)) return
              // typed since this move was asked for
              if (unsaved(from)) return void (takeOver(), window.dispatchEvent(new CustomEvent('iv:follow-told', { detail: 'typed' })))
              now.current.go(act.place, jumps.current++, still)
              try {
                if (!localStorage.getItem(TOLD)) {
                  localStorage.setItem(TOLD, '1')
                  window.dispatchEvent(new CustomEvent('iv:follow-told', { detail: 'first' }))
                }
              } catch {}
            }
          }
        }
        say({ ...act, move, answer: () => answer(act.id) })
      }),
    []
  )
  return {
    pref,
    watching,
    // the site's menu, a link in the chat: the person went somewhere. Not in this window's first moments, when the
    // site is only putting back the page that was open before a reload.
    took: () => busy && Date.now() - born.current > 3000 && takeOver()
  }
}
