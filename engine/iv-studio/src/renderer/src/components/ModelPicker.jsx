import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { reducedMotion } from '../a11y'
import { posterOf } from './WorkflowExample'
import { RunsDot } from './PageKit'

// The one model picker (2026-12-21, Matthew: "We need a model picker instead of these"), used by Create's video and
// picture sides and by Anime. Closed it is one bar: what's picked, what it does and what it costs. Open it is a list
// on the left (search, filters, On this PC and Online) beside a big preview of whichever model you're on: a real take
// or picture from it, what it's good at, its limits and its price. A click uses a model. One that isn't set up, or
// can't take what you're starting with, stays open in the preview and says why.
//
// models: [{ id, name, tag, line, good, group: 'pc' | 'online', runs, cost, facts: [[label, words]],
//            sample: { file, what } (a loop in resources/examples) or { picture, what } (a picture's URL),
//            why (can't be picked now, in words), unset (not set up yet), setup: () => node }]
const exampleUrl = (dir, name) => `ivfile://local/?p=${encodeURIComponent(`${dir}/${name}`)}`

export const MODEL_GROUPS = [
  ['online', '已开通的模型', '先看到价格，确认以后才扣费']
]
const FILTERS = [
  ['all', 'All', () => true],
  ['ready', 'Ready to use', (m) => !m.unset && !m.why]
]
// what a search looks through
export const matches = (m, q) => {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const text = [m.name, m.tag, m.line, m.good, m.cost, ...(m.facts || []).flat()].filter((x) => typeof x === 'string').join(' ').toLowerCase()
  return words.every((w) => text.includes(w))
}

function useExamplesDir() {
  const [dir, setDir] = useState(null)
  useEffect(() => {
    let live = true
    window.ivstudio.app.info().then((i) => live && setDir(i.examplesDir || null), () => {})
    return () => (live = false)
  }, [])
  return dir
}

// A model's picture: a still of its loop, a picture it made, or its first letter when there's neither yet
function Still({ m, dir }) {
  const src = m.sample?.picture || (m.sample?.file && dir ? exampleUrl(dir, posterOf(m.sample.file)) : null)
  const logo = window.yyPop?.brand?.(m.name)
  return <span className="mp-still">{src ? <img src={src} alt="" loading="lazy" /> : <span className="mp-letter">{m.name.slice(0, 1)}</span>}{logo && <img className="mp-logo" src={logo} alt="" />}</span>
}

export default function ModelPicker({ title = 'Pick a model', starting, models, value, onPick, loading, onOpen, footer }) {
  const [open, setOpen] = useState(false)
  const bar = useRef(null)
  const dir = useExamplesDir()
  const now = models.find((m) => m.id === value)
  const close = () => {
    setOpen(false)
    setTimeout(() => bar.current?.focus(), 0)
  }
  return (
    <div className="mp">
      <button ref={bar} className={`mp-bar ${now?.unset || now?.why ? 'warn' : ''}`} aria-haspopup="dialog" aria-expanded={open} disabled={loading && !models.length} onClick={() => (onOpen?.(), setOpen(true))}>
        {now ? <Still m={now} dir={dir} /> : <span className="mp-still" />}
        <span className="mp-bar-text">
          <span className="mp-kicker mono">Model</span>
          <span className="mp-bar-name">{now?.name || (loading ? 'Checking your models…' : 'Pick a model')}</span>
          <span className="mp-bar-line small">{now ? now.why || now.line : loading ? '' : 'See what each one makes and what it costs.'}</span>
        </span>
        {now && <RunsDot runs={now.runs} label={now.cost} className="mp-bar-cost small" />}
        <span className="mp-bar-go">
          Change <i aria-hidden="true">▾</i>
        </span>
      </button>
      {open && createPortal(<PickerDialog title={title} starting={starting} models={models} value={value} dir={dir} footer={footer} onClose={close} onPick={(id) => (onPick(id), close())} />, document.body)}
    </div>
  )
}

function PickerDialog({ title, starting, models, value, dir, footer, onPick, onClose }) {
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState('all')
  const [at, setAt] = useState(value || models[0]?.id)
  // a model whose setup or reason is being read: pointing at another row leaves it alone until one is clicked
  const [held, setHeld] = useState(false)
  const box = useRef(null)
  const search = useRef(null)
  const wait = useRef(null)
  const shown = useMemo(() => {
    const test = FILTERS.find(([id]) => id === filter)[2]
    const hit = models.filter((m) => test(m) && matches(m, q))
    return MODEL_GROUPS.flatMap(([g]) => hit.filter((m) => m.group === g))
  }, [models, q, filter])
  const cur = shown.find((m) => m.id === at) || shown[0] || null

  useEffect(() => {
    search.current?.focus()
    box.current?.querySelector('.mp-row.on')?.scrollIntoView({ block: 'nearest' })
    return () => clearTimeout(wait.current)
  }, [])
  // the one on show, since when, and the one that was looked at for a while before it
  const seen = useRef({ id: at, t: 0, kept: at })
  const show = (id) => {
    const s = seen.current
    const now = performance.now()
    seen.current = { id, t: now, kept: now - s.t > 400 ? s.id : s.kept }
    setAt(id)
  }
  const move = (id) => {
    setHeld(false)
    show(id)
    box.current?.querySelector(`[data-model="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest' })
  }
  const use = (m) => {
    if (!m) return
    if (!m.why && !m.unset) return onPick(m.id)
    show(m.id)
    setHeld(true)
  }
  // a row shows once the pointer comes to rest on it: a hand on its way to the buttons below, or to the preview, crosses
  // other rows without changing what is shown and what the button says
  const point = (e, id) => {
    clearTimeout(wait.current)
    if (!held && e.pointerType !== 'touch' && id !== cur?.id) wait.current = setTimeout(() => show(id), 120)
  }
  // the hand leaves a row it only brushed past: it's still the one looked at before
  const leave = () => {
    clearTimeout(wait.current)
    const { id, t, kept } = seen.current
    if (!held && kept !== id && performance.now() - t < 260 && shown.some((m) => m.id === kept)) show(kept)
  }
  const clear = () => (setHeld(false), setQ(''), setFilter('all'), search.current?.focus())
  function keys(e) {
    if (e.key === 'Escape') return e.stopPropagation(), onClose()
    if (e.key === 'Tab') {
      const all = [...box.current.querySelectorAll('button:not(:disabled):not([tabindex="-1"]), input, select, a[href], textarea')].filter((x) => x.offsetParent)
      const [first, last] = [all[0], all.at(-1)]
      if (e.shiftKey && document.activeElement === first) return e.preventDefault(), last.focus()
      if (!e.shiftKey && document.activeElement === last) return e.preventDefault(), first.focus()
    }
  }
  function searchKeys(e) {
    const i = shown.indexOf(cur)
    const to = e.key === 'ArrowDown' ? Math.min(shown.length - 1, i + 1) : e.key === 'ArrowUp' ? Math.max(0, i - 1) : null
    if (to != null && shown[to]) return e.preventDefault(), move(shown[to].id)
    if (e.key === 'Enter') return e.preventDefault(), use(cur)
  }
  return (
    <div className="modal-backdrop mp-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} className={`modal mp-dialog ${held ? 'mp-held' : ''} ${models.length < 7 ? 'few' : ''}`} role="dialog" aria-modal="true" aria-labelledby="mp-title" onKeyDown={keys}>
        <div className="mp-head">
          <h2 id="mp-title">{title}</h2>
          {starting && <span className="mp-starting small">从{starting}开始，能用这些</span>}
          <button className="mp-x" aria-label="Close the model picker" onClick={onClose}>
            ×
          </button>
        </div>
        <div className="mp-tools">
          <input ref={search} type="search" className="mp-search" placeholder="Search models" aria-label="Search models" role="combobox" aria-expanded="true" aria-controls="mp-list" aria-activedescendant={cur ? `mp-row-${cur.id}` : undefined} value={q} onChange={(e) => (setHeld(false), setQ(e.target.value))} onKeyDown={searchKeys} />
          <div className="mp-filters" role="radiogroup" aria-label="Show">
            {FILTERS.map(([id, label, test]) => {
              const n = models.filter(test).length
              return (
                <button key={id} role="radio" aria-checked={filter === id} className={`wf-chip ${filter === id ? 'on' : ''}`} onClick={() => (setHeld(false), setFilter(id))}>
                  {label} <span className="wf-chip-n mono">{n}</span>
                </button>
              )
            })}
          </div>
        </div>
        <div className="mp-body">
          <div className="mp-list" id="mp-list" role="listbox" aria-label="Models" onPointerLeave={() => clearTimeout(wait.current)}>
            {MODEL_GROUPS.map(([g, name, sub]) => {
              const list = shown.filter((m) => m.group === g)
              if (!list.length) return null
              return (
                <div key={g} role="group" aria-label={name} className="mp-group">
                  <p className="mp-group-head">
                    <b>{name}</b> <span className="small dim">{sub}</span>
                  </p>
                  {list.map((m) => (
                    <button
                      key={m.id}
                      id={`mp-row-${m.id}`}
                      data-model={m.id}
                      role="option"
                      tabIndex={-1}
                      aria-selected={m.id === value}
                      className={`mp-row ${m.id === value ? 'on' : ''} ${cur?.id === m.id ? 'at' : ''} ${m.why ? 'off' : ''} ${m.unset ? 'unset' : ''}`}
                      onPointerEnter={(e) => point(e, m.id)}
                      onPointerMove={(e) => point(e, m.id)}
                      onPointerLeave={leave}
                      onClick={() => use(m)}
                    >
                      <Still m={m} dir={dir} />
                      <span className="mp-row-text">
                        <span className="mp-row-name">
                          {m.name}
                          {m.tag && <span className="mp-tag mono">{m.tag}</span>}
                        </span>
                        <span className="mp-row-line small">{m.why || m.line}</span>
                      </span>
                      <span className="mp-row-end small">{m.id === value ? <span className="mp-now mono">In use</span> : m.unset ? <span className="mp-need mono">未上架</span> : <i className={`wf-dot wf-dot-${m.runs}`} title={m.cost} />}</span>
                    </button>
                  ))}
                </div>
              )
            })}
            {!shown.length && (
              <div className="mp-none">
                <b>没有对得上的模型</b>
                <span>换个词试试，或者把条件清掉。</span>
                <button className="btn" onClick={clear}>
                  看全部模型
                </button>
              </div>
            )}
          </div>
          {cur ? <Preview key={cur.id} m={cur} dir={dir} /> : <div className="mp-preview" />}
        </div>
        {footer && <div className="mp-foot small">{footer(onClose)}</div>}
        <div className="modal-foot">
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary mp-use" disabled={!cur || !!cur.why || !!cur.unset} onClick={() => use(cur)}>
            {!cur ? '用这个模型' : cur.id === value ? `Keep ${cur.name}` : `Use ${cur.name}`}
          </button>
        </div>
      </div>
    </div>
  )
}

function Preview({ m, dir }) {
  const still = reducedMotion()
  const video = useRef(null)
  const [playing, setPlaying] = useState(!still)
  useEffect(() => {
    const v = video.current
    return () => v && (v.pause(), v.removeAttribute('src'), v.load())
  }, [])
  const loop = m.sample?.file && dir
  const toggle = () => {
    const v = video.current
    if (!v) return
    v.paused ? v.play().catch(() => {}) : v.pause()
    setPlaying(!v.paused)
  }
  return (
    <div className="mp-preview">
      <div className="mp-media">
        {loop ? (
          <>
            <video ref={video} src={exampleUrl(dir, m.sample.file)} poster={exampleUrl(dir, posterOf(m.sample.file))} muted loop playsInline autoPlay={!still} preload="metadata" aria-hidden="true" />
            <button className="mp-play" onClick={toggle} aria-label={playing ? '暂停' : '播放'}>
              <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                <path d={playing ? 'M7 5h3.500v14H7zM13.500 5H17v14h-3.500z' : 'M7 4.600v14.800L19.400 12z'} fill="currentColor" />
              </svg>
            </button>
          </>
        ) : m.sample?.picture ? (
          <img src={m.sample.picture} alt="" />
        ) : (
          <span className="mp-media-none">
            <b>{m.name}</b>
            <span className="small">Your first picture with it shows here.</span>
          </span>
        )}
        {m.sample?.what && (loop || m.sample.picture) && <span className="mp-what small">{m.sample.what}</span>}
      </div>
      <div className="mp-about">
        <h3>{m.name}</h3>
        {m.why && <p className="mp-why">{m.why}. Change what you’re starting with to use it.</p>}
        {m.good && <p className="mp-good">{m.good}</p>}
        <p className="mp-cost">
          <RunsDot runs={m.runs} label={m.cost} className="wf-runs" />
        </p>
        {m.unset && m.setup && <div className="mp-setup">{m.setup()}</div>}
        {m.facts?.length > 0 && (
          <dl className="mp-facts small">
            {m.facts.filter(([, v]) => v).map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </div>
  )
}
