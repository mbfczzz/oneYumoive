import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { reducedMotion } from '../a11y'

// Following the assistant (agentFollow.js useFollow, service/follow.js): while it works, its pointer is on the page
// beside the chat. Before a step runs the page goes to where the step happens and the pointer goes to what it is
// about (a clip, a character, a button); then the assistant is told the window is there, and the step runs. When the
// step is done, what it touched is ringed for a moment.
// The page marks its parts with data-thing ("clip:c1", "character:tess", "timeline"); a step with nothing marked on
// screen points at the page itself. Nothing here can be clicked, and nothing here changes the page.

const GLIDE = 420 // the pointer's move, ms (embed.css: .agent-cursor)
const DWELL = 650 // what a step did stays in view this long before the page or the pointer leaves for the next step
const FIND = 1400 // the longest a part may take to show up on a page that is just opening
const STILL = 220 // a page that hasn't changed for this long has shown what it has
const LINGER = 1600 // after the last step of a turn, before the pointer goes
const RING = 1150 // a ring's life (embed.css: .agent-ring)
// a whole region is pointed at, not ringed: the ring is for the very things a step touched
const WHOLE = new Set(['timeline', 'bin'])
let ringN = 0

const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const main = () => document.querySelector('.app > main, main') || document.body
// where the page ends and the chat at its side begins
const pageRight = () => {
  const chat = document.querySelector('.chat-panel')?.getBoundingClientRect()
  return chat && chat.left > 200 ? chat.left : window.innerWidth
}
// The part of an element that can really be seen: inside every box that scrolls or clips it, inside the window,
// and not under the chat at the side. null when none of it shows. whole: (nearly) all of it shows.
function seen(el) {
  if (!el?.isConnected) return null
  const r = el.getBoundingClientRect()
  if (r.width < 4 || r.height < 4 || getComputedStyle(el).visibility === 'hidden') return null
  let { left, top, right, bottom } = r
  for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
    const s = getComputedStyle(a)
    if (!/(auto|scroll|hidden|clip)/.test(`${s.overflowX} ${s.overflowY}`)) continue
    const b = a.getBoundingClientRect()
    left = Math.max(left, b.left)
    top = Math.max(top, b.top)
    right = Math.min(right, b.right)
    bottom = Math.min(bottom, b.bottom)
  }
  left = Math.max(left, 0)
  top = Math.max(top, 0)
  right = Math.min(right, pageRight())
  bottom = Math.min(bottom, window.innerHeight)
  if (right - left <= 6 || bottom - top <= 6) return null
  return { left, top, width: right - left, height: bottom - top, whole: right - left >= Math.min(r.width, 120) - 1 && bottom - top >= Math.min(r.height, 60) - 1 }
}
// every part of the page a name stands for (not the chat's own), that has a box at all
const all = (name) => [...document.querySelectorAll(`[data-thing="${CSS.escape(name)}"]`)].filter((el) => !el.closest('.chat-panel') && el.getClientRects().length)
// the one to use: one that can be seen, else the first there is (it will be scrolled to)
const thingEl = (name) => {
  const els = all(name)
  return els.find((el) => seen(el)) || els[0] || null
}
// where the pointer goes for a name: a whole timeline is reached for at a clip that shows, not at its corner
const aimEl = (name) => {
  const el = thingEl(name)
  return (name === 'timeline' && el && [...el.querySelectorAll('[data-thing^="clip:"]')].find((c) => seen(c)?.whole)) || el
}
const firstOf = (things) => {
  for (const t of things || []) {
    const el = aimEl(t)
    if (el) return el
  }
  return null
}
// the page itself, when a step has nothing marked: its heading, else its top
const pageEl = () => [...main().querySelectorAll('.stage-title, h1, .page-title, h2')].find((el) => seen(el)) || main()
// where on a part the pointer rests: inside its top left corner, as a hand would reach for it
const restOn = (r) => ({ x: Math.round(r.left + Math.min(r.width * 0.5, 28)), y: Math.round(r.top + Math.min(r.height * 0.5, 22)) })
// A page that has just been opened shows its parts as it loads. Resolves with what find() gives once it gives
// something, or with null once the page has stopped changing (it has shown what it has), after `most` at the latest.
// patient: the page was only just opened and may still be reading its list, so quiet is not taken for finished.
function whenThere(find, most = FIND, patient = false) {
  return new Promise((resolve) => {
    const got = find()
    if (got) return resolve(got)
    let still = null
    let cap = null
    const obs = new MutationObserver(() => look())
    const end = (v) => (obs.disconnect(), clearTimeout(still), clearTimeout(cap), resolve(v || null))
    const look = () => {
      const v = find()
      if (v) return end(v)
      if (patient) return
      clearTimeout(still)
      still = setTimeout(() => end(find()), STILL)
    }
    obs.observe(main(), { childList: true, subtree: true, attributes: true, attributeFilter: ['data-thing', 'class', 'hidden'] })
    cap = setTimeout(() => end(find()), most)
    if (!patient) still = setTimeout(() => end(find()), STILL + 120)
  })
}
// a part brought into view is still moving for a moment (the page scrolls to it): wait until it rests
async function rested(el, most = 900) {
  const until = Date.now() + most
  let last = null
  while (el.isConnected && Date.now() < until) {
    const r = el.getBoundingClientRect()
    const now = `${Math.round(r.left)},${Math.round(r.top)}`
    if (now === last) return
    last = now
    await wait(70)
  }
}
// a ring round a part that holds other ringed parts would be a box round boxes: the inner ones say it better
const innermost = (els) => els.filter((el) => !els.some((other) => other !== el && el.contains(other)))

export default function AgentPresence({ name = '助手' }) {
  const [at, setAt] = useState(null) // { x, y } the pointer
  const [on, setOn] = useState(false)
  const [label, setLabel] = useState('')
  const [working, setWorking] = useState(false)
  const [rings, setRings] = useState([]) // { key, el, until } parts ringed now
  const [press, setPress] = useState(0)
  const [flip, setFlip] = useState(false) // the tag on the pointer's left: no room for it before the chat
  const queue = useRef(Promise.resolve())
  const doneAt = useRef(0)
  const hide = useRef(null)
  const live = useRef(false)
  const gen = useRef(0) // what is under way belongs to this; an "off" makes it stale
  const frame = useRef(0)
  const ringBox = useRef(null)
  const aim = useRef(null) // the part the pointer is on: it stays on it while the page scrolls or the part moves

  // the pointer keeps to its part: a list that scrolls, a clip that slides
  useEffect(() => {
    if (!on) return
    let raf = 0
    const tick = () => {
      const r = aim.current ? seen(aim.current) : null
      if (r) {
        const to = restOn(r)
        setAt((was) => (was && Math.abs(was.x - to.x) < 2 && Math.abs(was.y - to.y) < 2 ? was : to))
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [on])
  // the tag keeps clear of the chat: with no room to its right, it sits on the pointer's left
  useEffect(() => {
    if (at) setFlip(at.x + 190 > pageRight())
  }, [at])

  // rings follow their parts while they show (clips slide into place, a list scrolls); placed before they are drawn
  useLayoutEffect(() => {
    if (!rings.length) return
    const tick = () => {
      const box = ringBox.current
      if (box)
        rings.forEach((ring, i) => {
          const node = box.children[i]
          const r = seen(ring.el)
          if (!node) return
          if (!r) return void (node.style.display = 'none')
          node.style.display = ''
          node.style.left = `${r.left - 3}px`
          node.style.top = `${r.top - 3}px`
          node.style.width = `${r.width + 6}px`
          node.style.height = `${r.height + 6}px`
          node.style.borderRadius = `${Math.min(14, parseFloat(getComputedStyle(ring.el).borderRadius) || 8) + 3}px`
        })
      frame.current = requestAnimationFrame(tick)
    }
    tick()
    // each ring has its own life: a later one doesn't cut an earlier one short
    const next = Math.min(...rings.map((r) => r.until)) - Date.now()
    const off = setTimeout(() => setRings((list) => list.filter((r) => r.until > Date.now())), Math.max(30, next + 10))
    return () => (cancelAnimationFrame(frame.current), clearTimeout(off))
  }, [rings])

  useEffect(() => {
    // parts are ringed for a moment each; what a page reports and what a step names add up (the same part once)
    const ring = (els) => {
      const until = Date.now() + RING
      const these = innermost(els)
      setRings((list) => [...list.filter((r) => r.until > Date.now() && !these.includes(r.el)), ...these.map((el) => ({ key: ++ringN, el, until }))].slice(-10))
    }
    // the pointer comes in from the chat's side the first time, as if from the assistant
    const enter = () => {
      if (live.current) return
      live.current = true
      setPress(0) // the last turn's press is not shown again
      setAt({ x: Math.round(pageRight() - 60), y: Math.round(Math.min(window.innerHeight * 0.4, 320)) })
      setOn(true)
    }
    const leave = () => {
      live.current = false
      aim.current = null
      setOn(false)
      setWorking(false)
      setRings([])
    }
    // the pointer goes to a part and stays with it; a part with nothing to see gets no pointer
    const pointAt = (el) => {
      const r = seen(el)
      if (!r) return false
      aim.current = el === document.body || el.tagName === 'MAIN' ? null : el
      setAt(restOn(r))
      return true
    }
    // a part off screen (or under the chat, or scrolled out of its own box) is brought into view
    const reveal = async (el, quick) => {
      if (seen(el)?.whole) return
      el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: quick ? 'auto' : 'smooth' })
      await rested(el)
    }

    // Before a step: the page goes to its place, the pointer to its part; then (the caller) tells the assistant the
    // window is there. g: the generation this belongs to; once it is stale (the person took over), nothing more moves.
    const start = async (act, g) => {
      clearTimeout(hide.current)
      const quick = reducedMotion()
      const since = Date.now() - doneAt.current
      if (since < DWELL) await wait(DWELL - since)
      if (g !== gen.current) return
      act.move?.()
      enter()
      setLabel('')
      setWorking(true)
      const things = act.place?.things || []
      // the page may still be opening: its parts show up as it loads
      await wait(act.move ? 90 : 30)
      const el = things.length ? await whenThere(() => firstOf(things), FIND, !!act.move) : act.move ? await whenThere(() => null, 600) : null
      if (g !== gen.current) return
      if (el) await reveal(el, quick)
      if (g !== gen.current) return
      // a step with no part on this page points at the page itself
      if (!(el && pointAt(el))) pointAt(pageEl())
      await wait(quick ? 0 : GLIDE)
    }
    // After a step: what it touched (now that it exists) is ringed, and the pointer is on it
    const done = async (act, failed, g) => {
      if (g !== gen.current) return
      clearTimeout(hide.current)
      if (failed) return void setWorking(false)
      const quick = reducedMotion()
      // a step that had nowhere to go before it ran (a shot being started, a song) shows where its work is now, once
      // what the step before it did has had its moment
      const since = Date.now() - doneAt.current
      if (act.move && since < DWELL) await wait(DWELL - since)
      if (g !== gen.current) return
      act.move?.()
      if (act.place) enter()
      if (!live.current) return
      const things = (act.place?.things || []).filter((t) => !WHOLE.has(t))
      if (act.move) await wait(90)
      // something just made takes a moment to be drawn
      const find = () => {
        const els = things.map(thingEl).filter(Boolean)
        return els.length ? els : null
      }
      const els = (things.length ? await whenThere(find, act.move ? FIND : 900, !!act.move) : act.move ? await whenThere(() => null, 500) : null) || []
      if (g !== gen.current) return
      if (els.length) {
        await reveal(els[0], quick)
        if (g !== gen.current) return
        pointAt(els[0])
        ring(els.filter((el) => seen(el)))
      } else if (!aim.current?.isConnected) pointAt(pageEl())
      setPress((n) => n + 1)
      setLabel(act.label || '')
      setWorking(false)
      doneAt.current = Date.now()
    }

    const onAct = (e) => {
      const act = e.detail
      const g = gen.current
      if (act.phase === 'start') {
        // one after another: a step's pointing finishes before the next one's begins. The answer goes out whatever
        // happened to the pointing: the step must never be kept waiting by this window's troubles.
        queue.current = queue.current
          .then(() => start(act, g))
          .catch(() => {})
          .then(() => act.answer?.())
      } else if (act.phase === 'done' || act.phase === 'fail') {
        queue.current = queue.current.then(() => done(act, act.phase === 'fail', g)).catch(() => {})
      } else if (act.phase === 'end') {
        // the turn is over: what is still queued plays out, then the pointer goes
        queue.current = queue.current.then(() => {
          if (g !== gen.current) return
          setWorking(false)
          clearTimeout(hide.current)
          hide.current = setTimeout(leave, LINGER)
        })
      } else if (act.phase === 'off') {
        // the person took over, or nobody is watching: everything under way is dropped, now
        gen.current++
        clearTimeout(hide.current)
        leave()
      }
    }
    // what a page says changed on it (the editor: the clips that moved or are new): ringed, with the pointer on the
    // first of them that shows
    const onTouched = (e) => {
      if (!live.current) return
      const els = (e.detail?.things || []).map(thingEl).filter(Boolean)
      if (!els.length) return
      const shown = els.filter((el) => seen(el))
      if (shown.length) pointAt(shown[0])
      else {
        els[0].scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' })
        aim.current = els[0]
      }
      ring(els)
    }
    window.addEventListener('iv:agent', onAct)
    window.addEventListener('iv:agent-touched', onTouched)
    return () => (window.removeEventListener('iv:agent', onAct), window.removeEventListener('iv:agent-touched', onTouched), clearTimeout(hide.current))
  }, [])

  if (!at) return null
  return (
    <div className="agent-presence" aria-hidden="true">
      <div ref={ringBox}>
        {rings.map((r) => (
          <span key={r.key} className="agent-ring" />
        ))}
      </div>
      <div className={`agent-cursor ${on ? 'on' : ''} ${working ? 'working' : ''} ${flip ? 'flip' : ''}`} style={{ '--x': `${at.x}px`, '--y': `${at.y}px` }}>
        {press > 0 && <span key={press} className="agent-press" />}
        <svg width="20" height="22" viewBox="0 0 20 22">
          <path d="M2.2 1.6 17.4 12l-6.5 1.2-3.3 6.3z" fill="#fff" stroke="#000" strokeWidth="1.4" strokeLinejoin="round" />
        </svg>
        <span className="agent-tag">
          <b>{name}</b>
          {working ? (
            <i className="agent-dots">
              <i />
              <i />
              <i />
            </i>
          ) : (
            label && <span>{label}</span>
          )}
        </span>
      </div>
    </div>
  )
}
