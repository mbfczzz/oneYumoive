import { ContextMenu, GenDialog } from './Generate'
import { useCallback, useEffect, useRef, useState } from 'react'
import Inspector from './Inspector'
import { useSelection } from '../../selection'
import Preview from './Preview'
import ProjectBin from './ProjectBin'
import SourceMonitor from './SourceMonitor'
import Timeline from './Timeline'
import { SoundDialog } from './SoundHere'
import { stretchAround } from '../../../../service/soundhere'
import { trimSilences } from '../../../../service/silence'
import FrameRepair from './FrameRepair'
import { ask } from '../Confirm'
import Help from '../Help'
import { askAgent, useAgentName } from '../ChatPanel'
import { FRAME, clipEnd, clipFor, clipLength, describeChange, editLength, editPoints, insert, newId, nextTrackId, overwrite, remove, split, timecode, titleClip, tracksOf } from './model'
import { editGenProgress, soundHereProgress, startRender } from '../../renders'

// Panel sizes, remembered between sessions: bin and effect-controls widths, the source monitor's share
// of the two monitors, and the timeline's height.
const LAYOUT = { bin: 280, insp: 270, src: 0.5, tl: Math.round(Math.max(220, Math.min(330, window.innerHeight * 0.31))) }
function useLayout() {
  const [layout, setLayout] = useState(() => {
    try {
      return { ...LAYOUT, ...JSON.parse(localStorage.getItem('iv.editLayout') || '{}') }
    } catch {
      return LAYOUT
    }
  })
  const set = (patch) =>
    setLayout((prev) => {
      const next = { ...prev, ...patch }
      try {
        localStorage.setItem('iv.editLayout', JSON.stringify(next))
      } catch {}
      return next
    })
  return [layout, set]
}
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
function dragSplit(e, onMove) {
  e.preventDefault()
  const x0 = e.clientX
  const y0 = e.clientY
  const move = (ev) => onMove(ev.clientX - x0, ev.clientY - y0)
  const up = () => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    document.body.classList.remove('resizing')
  }
  document.body.classList.add('resizing')
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
}
// the razor's mark on its button: the same red katana as its cursor
const zh = (t) => window.yyZh?.(t) ?? t
const Katana = () => (
  <svg className="ed-razor-icon" viewBox="0 0 32 32" aria-hidden="true">
    <path d="M2.5 29.5C8 22.6 13.2 16.9 19.2 11.2L21 13C15.2 18.6 9.3 24.2 2.5 29.5Z" fill="var(--red)" />
    <path d="M22.2 10 29 3.2" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    <ellipse cx="20.6" cy="11.6" rx="3.4" ry="1.5" transform="rotate(-45 20.6 11.6)" fill="currentColor" />
  </svg>
)
// the other tools' marks, the same shapes as their cursors on the timeline
const TOOL_ICON = {
  select: <path className="red" d="M5 3v21l5.6-5.2 3.6 8.4 3.6-1.6-3.6-8.2h7.6Z" fill="var(--red)" />,
  ripple: (
    <>
      <path d="M14 6h3v20h-3" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinejoin="round" />
      <path className="red" d="M2.5 16 8.5 10.5V14h3.5v4H8.5v3.5Z M29.5 16 23.5 10.5V14H20v4h3.5v3.5Z" fill="var(--red)" />
    </>
  ),
  roll: (
    <>
      <path d="M13 6h-2v20h2 M19 6h2v20h-2" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinejoin="round" />
      <path className="red" d="M2.5 16 8.5 10.5V14h3.5v4H8.5v3.5Z M29.5 16 23.5 10.5V14H20v4h3.5v3.5Z" fill="var(--red)" />
    </>
  )
}
const ToolIcon = ({ id }) =>
  TOOL_ICON[id] ? (
    <svg className="ed-tool-icon" viewBox="0 0 32 32" aria-hidden="true">
      {TOOL_ICON[id]}
    </svg>
  ) : null
// The editor's icons (the visual upgrade, Matthew 2026-11-30: "the editor can use a visual upgrade with this new
// stuff like the other pages"): line icons in the current colour.
const ICON = {
  spark: 'M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6',
  full: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  shrink: 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5',
  out: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  down: 'M12 4v12M6 11l6 6 6-6M4 20h16',
  split: 'M12 3v18M6 7h3M6 17h3M15 7h3M15 17h3',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  ripple: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 12l-3 3 3 3M14 12l3 3-3 3',
  flag: 'M6 21V4h11l-2 4 2 4H6',
  undo: 'M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3',
  redo: 'm15 14 5-5-5-5M20 9H9a5 5 0 0 0 0 10h3',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  fit: 'M4 12h16M7 9l-3 3 3 3M17 9l3 3-3 3',
  magnet: 'M6 4v8a6 6 0 0 0 12 0V4h-4v8a2 2 0 0 1-4 0V4z',
  prev: 'M6 5v14M19 5 9 12l10 7z',
  next: 'M18 5v14M5 5l10 7-10 7z',
  back: 'M15 6 9 12l6 6',
  fwd: 'm9 6 6 6-6 6'
}
export const Icon = ({ name, size = 16 }) => (
  <svg className="ed-ico" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
    <path d={ICON[name]} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)
// Source and Program share one monitor (the visual upgrade: "One monitor, build it"); the tabs say which one shows.
function MonitorTabs({ panel, setPanel }) {
  return (
    <div className="ed-mon-tabs" role="tablist" aria-label="Monitor">
      {[
        ['source', 'Source'],
        ['program', 'Program']
      ].map(([id, label]) => (
        <button key={id} role="tab" aria-selected={panel === id} className={panel === id ? 'on' : ''} onClick={() => setPanel(id)}>
          {label}
        </button>
      ))}
    </div>
  )
}
const TOOLS = [
  ['select', 'Select', 'V'],
  ['razor', 'Razor', 'C'],
  ['ripple', 'Ripple', 'B'],
  ['roll', 'Roll', 'N']
]
const fitFades = (c) => {
  const len = clipLength(c)
  const fadeIn = Math.min(c.fadeIn || 0, len)
  return { ...c, fadeIn, fadeOut: Math.min(c.fadeOut || 0, len - fadeIn) }
}

// The editor, laid out like Premiere: project bin, source and program monitors and effect controls on top,
// the timeline below, every border draggable. A full-screen workspace hides IV Studio's own sidebar.
// An agent edits the same file through the MCP server: its changes appear here with a one-click undo.
export default function EditEditor({ named, missing, editId, notify, go, focus, setFocus, characters = [], remakeClip }) {
  // For Premiere / Resolve (interchange.js): busy, then what was written
  const [handing, setHanding] = useState(null)
  const [meta, setMeta] = useState(null)
  const [edit, setEdit] = useState(null)
  const chatAgent = useAgentName()
  const [gens, setGens] = useState([]) // new footage on its way (src/service/editgen.js)
  const [menu, setMenu] = useState(null) // { x, y, items }
  const [repair, setRepair] = useState(null)
  const [genSpec, setGenSpec] = useState(null) // the generate dialog's { kind, clip, next, gap, from, to }
  const [soundSpec, setSoundSpec] = useState(null) // Sound for this stretch: { clip, from, to }
  const [hist, setHist] = useState({ past: [], future: [] })
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [rate, setRate] = useState(1)
  const [selected, setSelected] = useState(null)
  const [selMarker, setSelMarker] = useState(null)
  const [zoom, setZoom] = useState(40)
  const [snapOn, setSnapOn] = useState(true)
  const [tool, setTool] = useState('select')
  const [targets, setTargets] = useState({ video: 'V1', audio: 'A1' })
  const [sourceId, setSourceId] = useState(null)
  const [marks, setMarks] = useState({}) // media id -> { in, out } in the source monitor
  const [panel, setPanel] = useState('program') // which monitor the keys drive
  const [agent, setAgent] = useState(null) // { text, at, mark, log }
  const [showLog, setShowLog] = useState(false)
  const [exp, setExp] = useState(null) // {progress} | {file} | null
  const [layout, setLayout] = useLayout()
  const [tlWidth, setTlWidth] = useState(800)
  const saveTimer = useRef(null)
  const listening = useRef(false) // a clip's sound is being read for its pauses
  const gensRef = useRef([])
  gensRef.current = gens
  const alive = useRef(true)
  useEffect(() => ((alive.current = true), () => (alive.current = false)), [])
  const editRef = useRef(null)
  const source = useRef(null)
  const panels = useRef(null)
  const keyRef = useRef(null)
  editRef.current = edit
  // a mouse button is down (a clip being dragged or trimmed): an assistant's change that lands then doesn't slide
  // anything under the person's hand
  const dragging = useRef(false)
  const slide = useRef(null)
  useEffect(() => {
    const down = () => (dragging.current = true)
    const up = () => (dragging.current = false)
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('pointerup', up, true)
    window.addEventListener('pointercancel', up, true)
    return () => {
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('pointerup', up, true)
      window.removeEventListener('pointercancel', up, true)
      clearTimeout(slide.current)
      document.documentElement.classList.remove('agent-moving')
    }
  }, [])

  useEffect(() => {
    window.ivstudio.edits.meta().then(setMeta)
    window.ivstudio.edits.get(editId).then(setEdit, () => missing(editId))
    window.ivstudio.edits.gens(editId).then(setGens, () => {})
    const offGens = window.ivstudio.edits.onGens((u) => u.id === editId && setGens(u.gens))
    const offProgress = window.ivstudio.edits.onProgress((p) => p.id === editId && setExp((x) => (x && !x.file ? { progress: p.progress } : x)))
    return () => (offGens(), offProgress())
  }, [editId])

  const persist = useCallback((e) => {
    clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(() => (saveTimer.current = null, window.ivstudio.edits.save(e.id, { name: e.name, settings: e.settings, media: e.media, clips: e.clips, tracks: e.tracks, markers: e.markers || [] }).catch((err) => notify(err.message))), 500)
  }, [])
  // Leaving the editor: what the person changed here in the last half second is written now. Only that: an edit the
  // assistant has just changed (this window hears of it a moment later) must not be written back as it was, and what
  // only the app writes (finished exports, new footage on its way) is not this window's to save.
  useEffect(
    () => () => {
      const e = editRef.current
      if (!e || !saveTimer.current) return
      clearTimeout(saveTimer.current)
      saveTimer.current = null
      window.ivstudio.edits.save(e.id, { name: e.name, settings: e.settings, media: e.media, clips: e.clips, tracks: e.tracks, markers: e.markers || [] }).catch(() => {})
    },
    []
  )
  useEffect(() => named('edit', editId, edit?.name), [edit?.name])
  // switching tabs or closing the page right after a change: don't wait for the half second
  useEffect(() => {
    const now = () => {
      const e = editRef.current
      if (!document.hidden || !saveTimer.current || !e) return
      clearTimeout(saveTimer.current)
      saveTimer.current = null
      window.ivstudio.edits.save(e.id, { name: e.name, settings: e.settings, media: e.media, clips: e.clips, tracks: e.tracks, markers: e.markers || [] }).catch(() => {})
    }
    document.addEventListener('visibilitychange', now)
    return () => document.removeEventListener('visibilitychange', now)
  }, [])

  // Every change to the timeline goes through here, so it can be undone. The undo stacks live in a ref
  // (hist is only mirrored into state to enable the buttons).
  const snapshot = (e) => ({ clips: e.clips, media: e.media, tracks: e.tracks, markers: e.markers || [] })
  const histRef = useRef({ past: [], future: [] })
  const apply = (next) => {
    editRef.current = next
    setEdit(next)
    persist(next)
  }
  // same: one drag of a slider or the hue bar, or one run of typing, is one step back, however many times it changed
  // on the way (a drag used to push every earlier step out of the hundred that are kept). A drag is one press of the
  // pointer, from down to up, however long it rests on the way; typing is a run without a pause of 0.9 seconds.
  const burst = useRef({ same: '', at: 0, press: 0 })
  const press = useRef({ n: 0, on: 0 })
  useEffect(() => {
    const down = () => (press.current.on = ++press.current.n)
    // the window's own blur (another window came in front), not a field's
    const up = (e) => (e.type !== 'blur' || e.target === window) && (press.current.on = 0)
    const ends = ['pointerup', 'pointercancel', 'blur']
    window.addEventListener('pointerdown', down, true)
    for (const t of ends) window.addEventListener(t, up, true)
    return () => {
      window.removeEventListener('pointerdown', down, true)
      for (const t of ends) window.removeEventListener(t, up, true)
    }
  }, [])
  const commit = (patch, same = '') => {
    const e = editRef.current
    const now = performance.now()
    const on = press.current.on
    const more = same && burst.current.same === same && burst.current.press === on && (on || now - burst.current.at < 900)
    burst.current = { same, at: now, press: on }
    if (!more) histRef.current = { past: [...histRef.current.past.slice(-99), snapshot(e)], future: [] }
    setHist(histRef.current)
    apply({ ...e, ...patch })
  }
  // one clip changed in the inspector: what changed in it says which run it belongs to
  const changeClip = (c) => {
    const was = editRef.current.clips.find((x) => x.id === c.id) || {}
    const diff = (a, b, at) => Object.keys({ ...a, ...b }).flatMap((k) => (JSON.stringify(a[k]) === JSON.stringify(b[k]) ? [] : k === 'text' && a[k] && b[k] ? diff(a[k], b[k], 'text.') : [at + k]))
    commit({ clips: editRef.current.clips.map((x) => (x.id === c.id ? c : x)) }, `${c.id}:${diff(was, c, '').join()}`)
  }
  const undo = () => {
    const h = histRef.current
    burst.current = { same: '', at: 0, press: 0 }
    if (!h.past.length) return
    const e = editRef.current
    histRef.current = { past: h.past.slice(0, -1), future: [snapshot(e), ...h.future] }
    setHist(histRef.current)
    apply({ ...e, ...h.past.at(-1) })
  }
  const redo = () => {
    const h = histRef.current
    if (!h.future.length) return
    const e = editRef.current
    histRef.current = { past: [...h.past, snapshot(e)], future: h.future.slice(1) }
    setHist(histRef.current)
    apply({ ...e, ...h.future[0] })
  }

  // An agent changed this edit through the MCP server: show its version, say what it did, and keep ours
  // one undo away.
  useEffect(
    () =>
      window.ivstudio.edits.onChanged(async ({ id }) => {
        if (id !== editId) return
        const fresh = await window.ivstudio.edits.get(id)
        const e = editRef.current
        const same = (k) => JSON.stringify(fresh[k] ?? null) === JSON.stringify(e?.[k] ?? null)
        if (!e || ['clips', 'media', 'name', 'settings', 'tracks', 'markers'].every(same)) return
        clearTimeout(saveTimer.current)
        saveTimer.current = null
        histRef.current = { past: [...histRef.current.past.slice(-99), snapshot(e)], future: [] }
        setHist(histRef.current)
        // new footage the person asked for (Extend, Fill, Retake) landing is not an agent's doing
        const landed = (fresh.gens || []).filter((g) => g.placedClip && fresh.clips.some((c) => c.id === g.placedClip) && !e.clips.some((c) => c.id === g.placedClip))
        // and a sound made for a stretch (Sound for this stretch…, its clip id starts snd)
        const sounds = fresh.clips.filter((c) => c.id.startsWith('snd') && !e.clips.some((x) => x.id === c.id))
        // An agent's change, for a window following the assistant (AgentPresence.jsx): the clips that are new or sit
        // somewhere else now slide into place and are ringed. Not while the person is dragging something themselves.
        if (!landed.length && !sounds.length) {
          const was = new Map(e.clips.map((c) => [c.id, c]))
          const touched = fresh.clips.filter((c) => { const o = was.get(c.id); return !o || o.start !== c.start || o.in !== c.in || o.out !== c.out || o.track !== c.track || JSON.stringify(o.text || null) !== JSON.stringify(c.text || null) }).map((c) => `clip:${c.id}`)
          if (!dragging.current) {
            clearTimeout(slide.current)
            document.documentElement.classList.add('agent-moving')
            slide.current = setTimeout(() => document.documentElement.classList.remove('agent-moving'), 520)
          }
          if (touched.length) setTimeout(() => window.dispatchEvent(new CustomEvent('iv:agent-touched', { detail: { things: touched } })), 60)
        }
        editRef.current = fresh
        setEdit(fresh)
        const text = landed.length ? `${landed.map((g) => g.name).join(', ')}: landed on the timeline` : sounds.length ? `${sounds.map((c) => `${fresh.media[c.media]?.name || 'A sound'} on ${c.track}`).join(', ')}: landed on the timeline` : describeChange(e, fresh)
        const who = landed.length ? 'New footage' : sounds.length ? 'New sound' : 'Agent'
        const at = new Date()
        setAgent((a) => ({ text, who, at, mark: histRef.current.past.length, undone: false, log: [{ text, at }, ...(a?.log || [])].slice(0, 12) }))
      }),
    [editId]
  )

  const toggleFocus = (on = !focus) => {
    setFocus(on)
    window.ivstudio.edits.fullScreen(on).catch(() => {})
  }

  // for the chat: the selected clip and where the playhead is (selection.js)
  const chatClip = edit?.clips?.find((c) => c.id === selected) || null
  const chatMedia = chatClip?.media ? edit?.media?.[chatClip.media] : null
  useSelection(
    'edit',
    edit
      ? {
          playhead: `${time.toFixed(1)} s`,
          ...(chatClip
            ? { clip: `${chatClip.text?.content ? `title "${chatClip.text.content.slice(0, 60)}"` : chatMedia?.name || 'a clip'} on ${chatClip.track}, ${chatClip.start.toFixed(1)} to ${(chatClip.start + (chatClip.out - chatClip.in)).toFixed(1)} s`, ...(chatMedia?.file ? { clipFile: chatMedia.file } : {}) }
            : {})
        }
      : null,
    [edit?.id, selected, Math.round(time * 2), edit?.clips?.length]
  )
  // the side panel's tab follows the selection: a clip opens its own settings, and the person can switch either way
  const [side, setSide] = useState('edit')
  useEffect(() => setSide(selected ? 'clip' : 'edit'), [selected])
  if (!edit || !meta) return null
  const tracks = tracksOf(edit)
  const markers = edit.markers || []
  const isLocked = (id) => !!tracks.find((t) => t.id === id)?.locked
  const length = editLength(edit.clips)
  const seek = (t) => {
    setPlaying(false)
    setTime(Math.max(0, Math.min(t, Math.max(length, 0))))
  }
  const selClip = edit.clips.find((c) => c.id === selected)
  const format = meta.formats[edit.settings.format] || meta.formats['1080p']
  const srcMedia = edit.media[sourceId]

  const play = () => {
    if (time >= length) setTime(0)
    setRate(1)
    setPlaying(!playing)
  }
  const shuttle = (dir) => {
    if (dir === 0) return setPlaying(false), setRate(1)
    const r = playing ? rate : 0
    const next = dir > 0 ? (r > 0 ? Math.min(8, r * 2) : 1) : r < 0 ? Math.max(-8, r * 2) : -1
    if (next > 0 && time >= length) setTime(0)
    setRate(next)
    setPlaying(true)
  }

  // what a cut at the playhead would touch, and why there is nothing to cut
  const midClip = (edge = 0) => edit.clips.filter((c) => time > c.start + edge && time < clipEnd(c) - edge)
  const noCut = (edge) => {
    const on = midClip(edge)
    return !edit.clips.length ? '时间线上还没有片段' : !on.length ? '先把播放头移到片段中间' : on.every((c) => isLocked(c.track)) ? `${on[0].track} 轨锁着，先解锁` : ''
  }
  function doSplit() {
    const under = (c) => time > c.start && time < clipEnd(c) && !isLocked(c.track)
    const target = selClip && under(selClip) ? selClip : edit.clips.find((c) => under(c) && c.track === targets.video) || edit.clips.find((c) => under(c) && c.track[0] === 'V')
    const next = target && split(edit.clips, target.id, time)
    if (next) commit({ clips: next })
    else notify(noCut(0) || '播放头下面没有画面片段；要切声音，先点中它', 'info')
  }
  function splitAll() {
    let next = edit.clips
    for (const c of edit.clips) if (!isLocked(c.track)) next = split(next, c.id, time) || next
    if (next !== edit.clips) commit({ clips: next })
    else notify(noCut(0) || '这里切不开', 'info')
  }
  function doDelete(ripple) {
    if (selMarker && !selected) {
      commit({ markers: markers.filter((m) => m.id !== selMarker) })
      return setSelMarker(null)
    }
    if (!selClip) return
    if (isLocked(selClip.track)) return notify(`${selClip.track} is locked.`)
    commit({ clips: remove(edit.clips, selected, ripple) })
    setSelected(null)
  }
  // Q and W: cut the clip under the playhead from its start (or to its end) and close the gap.
  function rippleTrim(side) {
    const under = (c) => time > c.start + FRAME && time < clipEnd(c) - FRAME && !isLocked(c.track)
    const c = (selClip && under(selClip) && selClip) || edit.clips.find((x) => x.track === targets.video && under(x)) || edit.clips.find((x) => x.track === targets.audio && under(x)) || edit.clips.find(under)
    if (!c) return notify(noCut(FRAME) || '这里没有可以剪的片段', 'info')
    const cut = side === 'start' ? time - c.start : clipEnd(c) - time
    const trimmed = fitFades(side === 'start' ? { ...c, in: c.in + cut } : { ...c, out: c.out - cut })
    commit({ clips: edit.clips.map((x) => (x.id === c.id ? trimmed : x.track === c.track && x.start >= clipEnd(c) - 1e-6 ? { ...x, start: x.start - cut } : x)) })
    if (side === 'start') seek(c.start)
  }
  function place(kind, range = source.current?.range()) {
    if (!srcMedia || !range) return notify('Open something in the source monitor first: click it in the bin.')
    const track = srcMedia.kind === 'audio' ? targets.audio : targets.video
    if (!tracks.some((t) => t.id === track)) return notify(`Pick a target track: click a ${srcMedia.kind === 'audio' ? 'A' : 'V'} track's name.`)
    if (isLocked(track)) return notify(`${track} is locked.`)
    const c = { ...clipFor(srcMedia, track, time), in: range.in, out: range.out }
    commit({ clips: (kind === 'insert' ? insert : overwrite)(edit.clips, c) })
    setSelected(c.id)
    setTime(time + clipLength(c))
  }
  function addMarker() {
    const near = markers.find((m) => Math.abs(m.t - time) < FRAME)
    if (near) return setSelMarker(near.id)
    const m = { id: newId(), t: Math.round(time * 1000) / 1000, label: '', color: null }
    commit({ markers: [...markers, m].sort((a, b) => a.t - b.t) })
    setSelMarker(m.id)
  }
  const jumpMarker = (dir) => {
    const m = dir > 0 ? markers.find((x) => x.t > time + 1e-3) : [...markers].reverse().find((x) => x.t < time - 1e-3)
    if (m) seek(m.t), setSelMarker(m.id)
  }
  const jumpEdit = (dir) => {
    const pts = editPoints(edit.clips)
    const t = dir > 0 ? pts.find((p) => p > time + 1e-3) : [...pts].reverse().find((p) => p < time - 1e-3)
    if (t != null) seek(t)
  }
  const fit = () => setZoom(clamp((tlWidth - 40) / Math.max(length, 1), 2, 300))
  const zoomBy = (f) => setZoom((z) => clamp(z * f, 2, 300))
  const setTracks = (next) => commit({ tracks: next })
  const addTrack = (kind) => {
    const id = nextTrackId(tracks, kind)
    setTracks([...tracks, { id, kind, label: id }])
  }

  // Premiere's keys, except while typing in a field. The source monitor takes the transport keys while
  // it's the active panel (click it); the program monitor and timeline take them otherwise.
  const onKey = (e) => {
    // a dialog, a menu or the colour picker is open: the keys are its own, not the timeline's behind it
    if (repair || document.querySelector('.modal-backdrop,.gen-backdrop,.viewer-backdrop,dialog[open],yy-pop')) return
    if (/input|textarea|select/i.test(e.target.tagName) || e.target.isContentEditable) return
    const k = e.key
    const lower = k.toLowerCase()
    const src = panel === 'source' && source.current?.loaded()
    let done = true
    if (k === 'F11' || k === '`') toggleFocus()
    else if (k === 'Escape' && focus) toggleFocus(false)
    else if (e.ctrlKey && lower === 'z') (e.shiftKey ? redo : undo)()
    else if (e.ctrlKey && lower === 'y') redo()
    else if (e.ctrlKey && lower === 'k') splitAll()
    else if (e.ctrlKey && e.shiftKey && lower === 'm') jumpMarker(-1)
    else if (e.ctrlKey || e.altKey || e.metaKey) done = false
    else if (k === ',') place('insert')
    else if (k === '.') place('overwrite')
    else if (src && k === ' ') source.current.toggle()
    else if (src && lower === 'j') source.current.shuttle(-1)
    else if (src && lower === 'k') source.current.shuttle(0)
    else if (src && lower === 'l') source.current.shuttle(1)
    else if (src && lower === 'i') source.current.markIn()
    else if (src && lower === 'o') source.current.markOut()
    else if (src && k === 'ArrowLeft') source.current.step(e.shiftKey ? -24 : -1)
    else if (src && k === 'ArrowRight') source.current.step(e.shiftKey ? 24 : 1)
    else if (src && k === 'Home') source.current.home()
    else if (src && k === 'End') source.current.end()
    else if (k === ' ') play()
    else if (lower === 'j') shuttle(-1)
    else if (lower === 'k') shuttle(0)
    else if (lower === 'l') shuttle(1)
    else if (k === 'ArrowLeft') seek(time - (e.shiftKey ? 1 : FRAME))
    else if (k === 'ArrowRight') seek(time + (e.shiftKey ? 1 : FRAME))
    else if (k === 'ArrowUp') jumpEdit(-1)
    else if (k === 'ArrowDown') jumpEdit(1)
    else if (k === 'Home') seek(0)
    else if (k === 'End') seek(length)
    else if (lower === 'v') setTool('select')
    else if (lower === 'c') setTool('razor')
    else if (lower === 'b') setTool('ripple')
    else if (lower === 'n') setTool('roll')
    else if (lower === 's') doSplit()
    else if (lower === 'q') rippleTrim('start')
    else if (lower === 'w') rippleTrim('end')
    else if (lower === 'm') (e.shiftKey ? jumpMarker(1) : addMarker())
    else if (k === 'Delete' || k === 'Backspace') doDelete(e.shiftKey)
    else if (k === '\\') fit()
    else if (k === '=' || k === '+') zoomBy(1.25)
    else if (k === '-' || k === '_') zoomBy(0.8)
    else done = false
    if (done) e.preventDefault()
  }
  keyRef.current = onKey

  // Trim silences (silence.js): the pauses in this clip's sound are cut out and what follows closes up. It says what
  // would go first, and it is one change, so one Undo puts it back.
  async function trimQuiet(clip) {
    if (listening.current) return notify('正在听这一段的声音，请稍等。', 'info')
    setPlaying(false)
    const m = editRef.current.media[clip.media]
    if (!m?.path) return notify('这一段的素材找不到了，听不了它的声音。')
    listening.current = true
    // a long clip takes a while to listen to: say so, instead of a click that seems to do nothing
    const slow = setTimeout(() => notify('正在听这一段的声音，找停顿…', 'info'), 700)
    try {
      const quiet = await window.ivstudio.edits.silences(m.path).finally(() => clearTimeout(slow))
      if (!alive.current) return
      // listening took a moment, and the question waits for an answer: both times the edit may have changed (the
      // person went on working, the assistant cut something), so the cut is worked out on the edit as it is now
      const plan = () => {
        const e = editRef.current
        return e?.id === edit.id && e.clips.some((c) => c.id === clip.id) ? trimSilences({ ...e, gens: gensRef.current }, [clip.id], (x) => (x.path === m.path ? quiet : { error: 'replaced' })) : null
      }
      let r = plan()
      if (!r) return notify('这一段已经不在时间线上了。', 'info')
      if (!r.done.length) {
        const why = r.skipped[0]?.why
        return notify(why === 'quiet throughout' ? '这一段几乎从头到尾都很安静，没有动它。' : why === 'pauses held by other clips' ? '这一段的停顿里都放着别的片段（字幕、音效），没有动它。把那些片段挪开再试。' : why === 'locked' ? '这条轨道锁着，先解锁再剪。' : why === 'making' ? '这一段正在做新画面，等它落到时间线上再剪。' : why === 'unreadable' ? '这一段的素材刚换过，请再点一次。' : '这一段里没有超过半秒的停顿。', 'info')
      }
      const d = r.done[0]
      const held = `${r.shortened ? `有 ${r.shortened} 处停顿里正好有别的片段（标题、音效）开头或结尾，只剪到它为止。` : ''}${r.kept ? `另有 ${r.kept} 处停顿里放着别的片段，保留不动。` : ''}`
      if (!(await ask({ title: `剪掉这一段里的 ${d.cuts} 处停顿？`, message: `一共 ${d.seconds.toFixed(1)} 秒。后面的内容会跟着往前接上，跨过停顿的配乐和标题会相应缩短，锁住的轨道不动。${held}按 Ctrl+Z 可以撤销。`, confirm: '剪掉' }))) return
      r = plan()
      if (!r?.done.length) return notify('时间线刚才变了，这一段现在没有可剪的停顿。', 'info')
      commit({ clips: r.clips, markers: r.markers })
      notify(`剪掉了 ${r.done[0].cuts} 处停顿，短了 ${r.done[0].seconds.toFixed(1)} 秒。`, 'info')
    } catch (err) {
      notify(err.message)
    } finally {
      listening.current = false
    }
  }

  // ---------- new footage from inside the edit ----------
  // Everything AI can do to a clip. Every item is always listed; one that can't be used now says why. The same list
  // opens from the "AI 处理" button in the toolbar and from a right-click on the timeline.
  function aiItems({ track, at, clip, gap }) {
    const m = clip && edit.media[clip.media]
    const next = clip && edit.clips.find((x) => x.track === clip.track && x.id !== clip.id && Math.abs(x.start - clipEnd(clip)) < FRAME + 1e-3)
    // the empty stretch: the one that was clicked, or the one right after the chosen clip
    const after = clip && !next && edit.clips.filter((x) => x.track === clip.track && x.start > clipEnd(clip)).sort((a, b) => a.start - b.start)[0]
    const hole = gap?.to != null ? { track: track.id, ...gap } : after ? { track: clip.track, from: clipEnd(clip), to: after.start } : null
    const none = !clip && '先在时间线上点一个片段'
    const locked = track?.locked && `${track.id} 轨锁着，先解锁`
    const moving = none || locked || (m?.kind !== 'video' && '只能用在视频片段上') || (m?.alpha && '透明底的片段用不了')
    const seen = none || locked || (!['video', 'image'].includes(m?.kind) && '只能用在视频或图片片段上')
    const item = (label, hint, why, onClick) => ({ label, hint: why && why !== none ? why : hint, disabled: !!why, onClick }) // nothing chosen: said once, at the top
    const len = clip ? clipLength(clip) : 0
    const where = clip ? Math.min(Math.max(at, clip.start), clipEnd(clip)) : 0
    return [
      ...(none ? [{ label: none, hint: '点中一段画面，下面这些就能用了', disabled: true, note: true }, '-'] : []),
      item('改画面…', '换人、换场景、去掉东西、变夜晚', moving, () => setGenSpec({ kind: 'change', clip: clip.id })),
      item('重拍这一段…', '只重做几秒，其余不动', moving, () => setGenSpec({ kind: 'retake', clip: clip.id, from: +Math.max(clip.start, Math.min(where - 1, clipEnd(clip) - Math.min(2, len))).toFixed(1), to: +Math.min(clipEnd(clip), Math.max(clip.start, where - 1) + Math.min(2, len)).toFixed(1) })),
      item('Repair frames…', 'redraw a small area in up to 9 frames', moving, () => {
        setPlaying(false)
        setRepair({ clip, file: m.path, time: clip.in + Math.max(0, where - clip.start) })
      }),
      '-',
      item('接着往下拍…', '从最后一帧开始', seen, () => setGenSpec({ kind: 'extend', clip: clip.id })),
      item('接到下一个片段…', '中间补一个过渡镜头', seen || (!next && '后面要紧挨着另一个片段'), () => setGenSpec({ kind: 'bridge', clip: clip.id, next: next.id })),
      item('补上这段空隙…', hole && `${(hole.to - hole.from).toFixed(1)} 秒，接上前后两个片段`, locked || (!hole && '两个片段中间要有空隙') || (hole.to - hole.from > 15 && `空了 ${(hole.to - hole.from).toFixed(1)} 秒，最多补 15 秒`), () => setGenSpec({ kind: 'bridge', gap: hole })),
      '-',
      item('Sound for this stretch…', '特效音、环境音或两样都要', none || locked || (track.kind !== 'video' && '只能用在画面片段上'), () => setSoundSpec({ clip: clip.id, ...stretchAround(clip, at) })),
      item('剪掉停顿…', '把这一段里超过半秒的安静处剪掉', none || locked || (m?.kind === 'audio' || (m?.kind === 'video' && m.hasAudio !== false) ? '' : '这个片段没有声音'), () => trimQuiet(clip))
    ]
  }
  function openMenu(e, on) {
    if (on.track.kind === 'text') return
    setMenu({ x: e.clientX, y: e.clientY, items: aiItems(on) })
  }
  // from the toolbar: the chosen clip, else the picture under the playhead, else the empty stretch it stands in
  function openAi(e) {
    const video = tracks.filter((t) => t.kind === 'video')
    const clip = edit.clips.find((c) => c.id === selected) || video.map((t) => edit.clips.find((c) => c.track === t.id && c.start <= time && clipEnd(c) > time)).find(Boolean) || null
    const track = clip ? tracks.find((t) => t.id === clip.track) : video.find((t) => t.id === targets.video) || video[0]
    let gap = null
    if (!clip && track) {
      const on = edit.clips.filter((c) => c.track === track.id)
      const before = on.filter((c) => clipEnd(c) <= time).sort((a, b) => clipEnd(b) - clipEnd(a))[0]
      const after = on.filter((c) => c.start >= time).sort((a, b) => a.start - b.start)[0]
      if (before && after) gap = { from: clipEnd(before), to: after.start }
    }
    if (clip && clip.id !== selected) setSelected(clip.id)
    openAt(e, aiItems({ track, at: time, clip, gap }))
  }
  // cuts that were only on the keyboard
  function openCuts(e) {
    const cut = noCut(0)
    const trim = noCut(FRAME)
    const picture = cut || (!midClip().some((c) => !isLocked(c.track) && (c.id === selected || c.track[0] === 'V')) && '要切声音或字幕，先点中它')
    const item = (label, key, why, onClick) => ({ label, hint: why || key, disabled: !!why, onClick })
    openAt(e, [
      item('在播放头处切开片段', 'S', picture, doSplit),
      item('在播放头处切开所有轨道', 'Ctrl+K', cut, splitAll),
      '-',
      item('剪掉播放头之前的部分，后面接上', 'Q', trim, () => rippleTrim('start')),
      item('剪掉播放头之后的部分，后面接上', 'W', trim, () => rippleTrim('end')),
      '-',
      item('跳到上一个标记', 'Ctrl+Shift+M', !markers.length && '还没有标记', () => jumpMarker(-1)),
      item('跳到下一个标记', 'Shift+M', !markers.length && '还没有标记', () => jumpMarker(1))
    ])
  }
  function openAt(e, items) {
    setMenu({ from: e.currentTarget, items })
  }
  async function startGen(spec) {
    clearTimeout(saveTimer.current)
    saveTimer.current = null
    await window.ivstudio.edits.save(edit.id, { name: edit.name, settings: edit.settings, media: edit.media, clips: edit.clips, tracks: edit.tracks, markers: edit.markers || [] })
    const g = await window.ivstudio.edits.generate(edit.id, spec)
    setGens((all) => [...all.filter((x) => x.id !== g.id), g])
    startRender({ kind: 'poll', id: `gen:${g.id}`, poll: () => editGenProgress(edit.id, g.id), name: g.name, open: { page: 'edit', id: edit.id }, what: 'shot' })
    notify(`${g.name}: rendering. It shows on the timeline and lands there when it's done.`, 'info')
  }
  // Sound for this stretch: made in the main process, which lands it on the timeline when it's done
  async function startSound(opts) {
    const s = await window.ivstudio.sounds.forEdit({ editId: edit.id, ...opts })
    startRender({ kind: 'poll', id: `sound:${s.id}`, poll: () => soundHereProgress(s.id), name: s.name, open: { page: 'edit', id: edit.id }, what: 'sound' })
    notify(`${s.name}: making it. It lands on the timeline at ${opts.from.toFixed(1)} s when it's done.`, 'info')
  }
  async function genClicked(g) {
    const ok = await ask(
      g.status === 'error'
        ? { title: 'This generation failed', message: g.error || 'The render stopped with an error.', confirm: 'Remove it' }
        : { title: '从时间线上拿掉？', message: `“${g.name}”已经交给模型服务，停不下来，也会照样扣积分。拿掉以后，做好的片子不会放进这条时间线，可以到“${g.kind === 'extend' || g.kind === 'bridge' ? '全部镜头' : '改视频'}”里找到它。`, confirm: '拿掉' }
    )
    if (ok) await window.ivstudio.edits.cancelGen(edit.id, g.id).then(() => setGens((all) => all.filter((x) => x.id !== g.id)), (err) => notify(err.message))
  }

  async function exportEdit() {
    setPlaying(false)
    clearTimeout(saveTimer.current)
    saveTimer.current = null
    await window.ivstudio.edits.save(edit.id, edit)
    setExp({ progress: 0 })
    try {
      const file = await window.ivstudio.edits.export(edit.id)
      setExp({ file })
      // the film is made on the server: it comes down to the person's computer by itself, as the editors' package does
      Promise.resolve(window.ivstudio.files.reveal(file)).then(() => notify('成片导好了，正在下载。', 'info'), (err) => notify(`成片导好了，但没能开始下载：${zh(err.message)}。点“再次下载”再试一次。`))
    } catch (err) {
      setExp(null)
      notify(err.message)
    }
  }

  // the timeline for Premiere, Resolve and Final Cut (interchange.js), with its media, zipped
  async function exportForEditors() {
    setPlaying(false)
    clearTimeout(saveTimer.current)
    saveTimer.current = null
    await window.ivstudio.edits.save(edit.id, edit)
    setHanding({ busy: true })
    try {
      const r = await window.ivstudio.edits.interchange(edit.id, { zip: true })
      setHanding(r)
      // the package is made on the server; the zip is what the person takes away, so it starts downloading right away
      if (r.zip) Promise.resolve(window.ivstudio.files.reveal(r.zip)).catch((err) => notify(`压缩包打好了，但没能开始下载：${zh(err.message)}`))
      notify(`打包好了：${r.media.length} 个素材和时间线文件在一个压缩包里，正在下载。解压后看里面的“说明.txt”。`, 'info')
    } catch (err) {
      setHanding(null)
      notify(err.message)
    }
  }

  const addMedia = (m, { place: put = true } = {}) => {
    const e = editRef.current
    // the first file of an empty edit goes straight onto the timeline, so one click is enough to start
    const track = m.kind === 'audio' ? targets.audio : targets.video
    const first = put && !e.clips.length && !isLocked(track)
    commit({ media: { ...e.media, [m.id]: m }, clips: first ? [...e.clips, clipFor(m, track, editLength(e.clips.filter((c) => c.track === track)))] : e.clips })
    setSourceId(m.id)
  }

  return (
    <div className={`ed ed-v2 ${focus ? 'ed-focus' : ''}`} style={{ gridTemplateRows: `auto minmax(150px, 1fr) 6px auto ${layout.tl}px` }}>
      <KeyListener handler={keyRef} />
      <div className="ed-top">
        <button className="link-btn mono ed-back" onClick={() => (focus && toggleFocus(false), go('edits'))}>
          ‹ All edits
        </button>
        <input className="ed-name" value={edit.name} aria-label="The edit's name" onChange={(e) => (setEdit({ ...edit, name: e.target.value }), persist({ ...edit, name: e.target.value }))} />
        <span className="ed-chips">
          <span className="ed-chip mono">{format.label}</span>
          <span className="ed-chip mono">{edit.settings.fps} fps</span>
          <span className="ed-chip mono" title={timecode(length)}>{`${Math.floor(length / 60)}:${String(Math.floor(length % 60)).padStart(2, '0')}`}</span>
        </span>
        <div className="ed-export">
          <span className="ed-help">
            <Help page="editor" compact />
          </span>
          {chatAgent && (
            <button className="btn btn-small ed-ask" onClick={() => (focus && toggleFocus(false), askAgent({ about: `the edit “${edit.name}” (edit ${edit.id})`, show: `the edit “${edit.name}”` }))} title={`Tell ${chatAgent} what to change: “tighten the middle”, “add a song”. Each change can be undone.`}>
              <Icon name="spark" /> <span className="ed-btn-word">问助手</span>
            </button>
          )}
          <button className="btn btn-small" onClick={() => toggleFocus()} title={focus ? 'Back to IV Studio (Esc)' : 'Full-screen workspace (F11)'}>
            <Icon name={focus ? 'shrink' : 'full'} /> <span className="ed-btn-word">{focus ? 'Exit full screen' : 'Full screen'}</span>
          </button>
          {exp?.progress != null && (
            <>
              <div className="bar">
                <span style={{ width: `${Math.round(exp.progress * 100)}%` }} />
              </div>
              <button className="link-btn mono" onClick={() => window.ivstudio.edits.cancelExport(edit.id)}>
                Cancel
              </button>
            </>
          )}
          {exp?.file && (
            <button className="link-btn mono" onClick={() => window.ivstudio.files.reveal(exp.file)}>
              已导出 · 再次下载
            </button>
          )}
          {handing?.folder && (
            <button className="link-btn mono" onClick={() => window.ivstudio.files.reveal(handing.zip || handing.xml)}>
              已打包 · 再次下载
            </button>
          )}
          <button
            className="btn btn-small ed-handoff"
            data-thing="handoff"
            disabled={!edit.clips.length || !!handing?.busy}
            onClick={exportForEditors}
            title="The timeline as files Premiere Pro, DaVinci Resolve and Final Cut Pro open (XML, FCPXML and an EDL), with every clip copied beside them and zipped to send. Fades and title styling stay behind."
          >
            <Icon name="out" /> <span className="ed-btn-word">{handing?.busy ? 'Packing…' : 'Premiere / Resolve'}</span>
          </button>
          <button className="btn btn-primary ed-export-btn" data-thing="export" disabled={!edit.clips.length || exp?.progress != null} onClick={exportEdit}>
            <Icon name="down" /> {exp?.progress != null ? `Exporting ${Math.round(exp.progress * 100)}%` : 'Export MP4'}
          </button>
        </div>
      </div>

      <div className="ed-panels" ref={panels} style={{ gridTemplateColumns: `${layout.bin}px 6px minmax(0, 1fr) 6px ${layout.insp}px` }}>
        <ProjectBin media={edit.media} sourceId={sourceId} onSource={(id) => (setSourceId(id), setPanel('source'))} onAdd={addMedia} onTitle={() => (isLocked('T1') ? notify('Titles are locked.') : commit({ clips: [...edit.clips, titleClip(time)] }))} notify={notify} />
        <div className="ed-split v" onPointerDown={(e) => dragSplit(e, (dx) => setLayout({ bin: clamp(layout.bin + dx, 180, 520) }))} />
        <div className={`ed-monitors on-${panel}`}>
        <SourceMonitor
          ref={source}
          tabs={<MonitorTabs panel={panel} setPanel={setPanel} />}
          m={srcMedia}
          marks={marks[sourceId]}
          onMarks={(mk) => setMarks({ ...marks, [sourceId]: mk })}
          onInsert={(r) => place('insert', r)}
          onOverwrite={(r) => place('overwrite', r)}
          active={panel === 'source'}
          onFocus={() => setPanel('source')}
        />
        <section className={`ed-panel ed-monitor ed-program ${panel === 'program' ? 'active' : ''}`} onPointerDown={() => setPanel('program')}>
          <header className="ed-panel-head">
            <MonitorTabs panel={panel} setPanel={setPanel} />
            <span className="small dim ed-monitor-name">{edit.name}</span>
            {playing && rate !== 1 && <span className="mono ed-rate">{rate > 0 ? `${rate}×` : `◀ ${-rate}×`}</span>}
          </header>
          <div className="ed-screen">
            <Preview clips={edit.clips} media={edit.media} tracks={tracks} format={format} time={time} playing={playing} rate={rate} length={length} onTime={setTime} onEnd={() => (setPlaying(false), setRate(1))} />
          </div>
          <div className="ed-transport">
            <span className="mono ed-tc">
              {timecode(time)} <span className="dim">/ {timecode(length)}</span>
            </span>
            <span className="ed-transport-btns">
              <button className="ed-round" onClick={() => jumpEdit(-1)} title="Previous edit (↑)" aria-label="Previous edit">
                <Icon name="prev" />
              </button>
              <button className="ed-round" onClick={() => seek(time - FRAME)} title="Back one frame (←)" aria-label="Back one frame">
                <Icon name="back" />
              </button>
              <button className="ed-round ed-play" onClick={play} disabled={!length} title="Play (Space, J K L)" aria-label={playing ? 'Pause' : 'Play'}>
                {playing ? '❚❚' : '▶'}
              </button>
              <button className="ed-round" onClick={() => seek(time + FRAME)} title="Forward one frame (→)" aria-label="Forward one frame">
                <Icon name="fwd" />
              </button>
              <button className="ed-round" onClick={() => jumpEdit(1)} title="Next edit (↓)" aria-label="Next edit">
                <Icon name="next" />
              </button>
            </span>
          </div>
        </section>
        </div>
        <div className="ed-split v" onPointerDown={(e) => dragSplit(e, (dx) => setLayout({ insp: clamp(layout.insp - dx, 200, 480) }))} />
        <section className="ed-panel ed-effects">
          <header className="ed-panel-head">
            <div className="ed-side-tabs" role="tablist" aria-label="右侧面板">
              {[['clip', '片段'], ['edit', '剪辑设置']].map(([id, name]) => (
                <button key={id} role="tab" aria-selected={side === id} className={side === id ? 'on' : ''} onClick={() => setSide(id)}>
                  {name}
                </button>
              ))}
            </div>
          </header>
          <Inspector
            clip={side === 'clip' ? selClip : null}
            wantsClip={side === 'clip'}
            media={edit.media}
            meta={meta}
            settings={edit.settings}
            markers={markers}
            selMarker={selMarker}
            onSeek={seek}
            onMarkers={(next) => commit({ markers: next })}
            onClip={(c) => (isLocked(c.track) ? notify(`${c.track} is locked.`) : changeClip(c))}
            onSettings={(s) => {
              const next = { ...edit, settings: { ...edit.settings, ...s } }
              setEdit(next)
              persist(next)
            }}
          />
        </section>
      </div>
      <div className="ed-split h" onPointerDown={(e) => dragSplit(e, (_, dy) => setLayout({ tl: clamp(layout.tl - dy, 160, window.innerHeight - 260) }))} />

      <div className="ed-toolbar">
        <div className="ed-tools">
          <button className="btn btn-small ed-ai" aria-haspopup="menu" onClick={openAi} title="改画面、重拍、续拍、补空隙、配声音、剪停顿：对选中的片段做">
            <Icon name="spark" /> AI 处理
          </button>
          <div className="segmented ed-seg ed-toolset" role="radiogroup" aria-label="Tool">
            {TOOLS.map(([id, label, key]) => (
              <button key={id} role="radio" aria-checked={tool === id} className={tool === id ? 'on' : ''} onClick={() => setTool(id)} title={`${window.yyZh ? window.yyZh(label) : label}（${key}）`}>
                {id === 'razor' ? <Katana /> : <ToolIcon id={id} />}
                <span className="ed-tool-word">{label}</span> <span className="ed-key mono">{key}</span>
              </button>
            ))}
          </div>
          <span className="ed-sep" />
          <button className="ed-icon-btn" disabled={!edit.clips.length} onClick={doSplit} title="Split at the playhead (S); every track: Ctrl+K" aria-label="Split">
            <Icon name="split" />
          </button>
          <button className="ed-icon-btn ed-cuts" aria-haspopup="menu" onClick={openCuts} title="更多剪法：切开所有轨道、剪到播放头、跳到标记" aria-label="更多剪法">
            ▾
          </button>
          <button className="ed-icon-btn" disabled={!selected} onClick={() => doDelete(false)} title="Delete" aria-label="Delete">
            <Icon name="trash" />
          </button>
          <button className="ed-icon-btn" disabled={!selected} onClick={() => doDelete(true)} title="Ripple delete: close the gap (Shift+Delete)" aria-label="Ripple delete">
            <Icon name="ripple" />
          </button>
          <button className="ed-icon-btn" onClick={addMarker} title="Add a marker at the playhead (M)" aria-label="Marker">
            <Icon name="flag" />
          </button>
          <span className="ed-sep" />
          <button className="ed-icon-btn" disabled={!hist.past.length} onClick={undo} title="Undo (Ctrl+Z)" aria-label="Undo">
            <Icon name="undo" />
          </button>
          <button className="ed-icon-btn" disabled={!hist.future.length} onClick={redo} title="Redo (Ctrl+Y)" aria-label="Redo">
            <Icon name="redo" />
          </button>
          <span className="ed-grow" />
          <button className="btn btn-small ed-addtrack" aria-haspopup="menu" title="Add a track" onClick={(e) => window.yyPop?.menu(e.currentTarget, [{ label: 'Video track', hint: 'Add a video track on top', onClick: () => addTrack('video') }, { label: 'Sound track', hint: 'Add a sound track', onClick: () => addTrack('audio') }], 'Add a track')}>
            <Icon name="plus" /> Track
          </button>
          <button className={`ed-icon-btn ${snapOn ? 'on' : ''}`} aria-pressed={snapOn} onClick={() => setSnapOn(!snapOn)} title={snapOn ? 'Snap is on: clips snap to edits and the playhead' : 'Snap is off'} aria-label="Snap">
            <Icon name="magnet" />
          </button>
          <span className="ed-zoomer">
            <button className="ed-icon-btn small" onClick={() => zoomBy(0.8)} title="Zoom out (−)" aria-label="Zoom out">
              <Icon name="minus" />
            </button>
            <input type="range" min={2} max={300} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} className="ed-zoom" aria-label="Zoom" />
            <button className="ed-icon-btn small" onClick={() => zoomBy(1.25)} title="Zoom in (=)" aria-label="Zoom in">
              <Icon name="plus" />
            </button>
            <button className="btn btn-small ed-fit" onClick={fit} title="Fit the whole edit (\)">
              Fit
            </button>
          </span>
        </div>
        {agent && (
          <div className={`ed-agent ${agent.undone ? 'undone' : ''}`} role="status">
            <span className="ed-agent-dot" />
            <span className="mono label">{agent.who || 'Agent'}</span>
            <span className="ed-agent-text">{agent.undone ? `已撤销：${agent.text}` : agent.text}</span>
            <span className="mono dim small">{agent.at.toLocaleTimeString()}</span>
            {agent.log.length > 1 && (
              <button className="link-btn mono" onClick={() => setShowLog(!showLog)}>
                {showLog ? 'Hide' : `History (${agent.log.length})`}
              </button>
            )}
            {!agent.undone && (
              <button className="btn btn-small" disabled={hist.past.length !== agent.mark} title={hist.past.length !== agent.mark ? 'You have changed things since; use Undo in the toolbar' : 'Put back what was there before'} onClick={() => (undo(), setAgent({ ...agent, undone: true }))}>
                Undo
              </button>
            )}
            <button className="link-btn ed-agent-close" title="Dismiss" onClick={() => (setAgent(null), setShowLog(false))}>
              ×
            </button>
            {showLog && (
              <ol className="ed-agent-log small">
                {agent.log.map((x, i) => (
                  <li key={i}>
                    <span className="mono dim">{x.at.toLocaleTimeString()}</span> {x.text}
                  </li>
                ))}
              </ol>
            )}
          </div>
        )}
      </div>
      <div className="ed-tl-wrap" onPointerDownCapture={() => setPanel('program')}>
        <Timeline
          tracks={tracks}
          clips={edit.clips}
          media={edit.media}
          markers={markers}
          time={time}
          zoom={zoom}
          selected={selected}
          selectedMarker={selMarker}
          snapOn={snapOn}
          tool={tool}
          targets={targets}
          length={length}
          height={layout.tl}
          onSeek={seek}
          onSelect={(id) => (setSelected(id), id && setSelMarker(null))}
          onSelectMarker={(id) => (setSelMarker(id), setSelected(null))}
          onCommit={(clips) => commit({ clips })}
          onMarkers={(next) => commit({ markers: next })}
          onTrack={(id, patch) => setTracks(tracks.map((t) => (t.id === id ? { ...t, ...patch } : t)))}
          onTarget={(t) => setTargets({ ...targets, [t.kind]: t.id })}
          onRemoveTrack={(id) => setTracks(tracks.filter((t) => t.id !== id))}
          onWidth={setTlWidth}
          notify={notify}
          gens={gens}
          onMenu={openMenu}
          onGen={genClicked}
        />
        {menu && <ContextMenu {...menu} onClose={() => setMenu(null)} />}
        {repair && <FrameRepair {...repair} onClose={() => setRepair(null)} onApply={media => {
          const e = editRef.current
          const c = e.clips.find(x => x.id === repair.clip.id)
          if (!c || c.media !== repair.clip.media || c.in !== repair.clip.in || c.out !== repair.clip.out ||
              e.tracks?.some(t => t.id === c.track && t.locked)) throw new Error('The timeline changed. Reopen frame repair.')
          commit({ media: { ...e.media, [media.id]: media }, clips: e.clips.map(x => x.id === c.id ? { ...x, media: media.id } : x) })
          setRepair(null)
          notify('Repair applied to this clip. Undo restores the original.', 'info')
        }} />}
        {soundSpec && <SoundDialog edit={edit} spec={soundSpec} notify={notify} onStart={startSound} onClose={() => setSoundSpec(null)} />}
        {genSpec && <GenDialog edit={edit} spec={genSpec} characters={characters} notify={notify} onStart={startGen} onClose={() => setGenSpec(null)} />}
      </div>
    </div>
  )
}

// One window keydown listener for the editor's lifetime; it always calls the latest handler.
function KeyListener({ handler }) {
  useEffect(() => {
    const on = (e) => handler.current(e)
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [])
  return null
}
