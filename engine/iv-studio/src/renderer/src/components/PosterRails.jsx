import { Children, useEffect, useRef, useState } from 'react'
import WizIcon from './WizIcons'
import Loading from './Loading'
import { fileUrl } from './edit/model'
import { poster } from '../media'

// "New game / load game" rows of posters (Matthew 2026-11-30: "a catalog up here ... netflix style that you can mouse
// wheel or arrow through"), shared by Projects, Shots and Edit: Start new (what you can make) and Continue (what you
// made last). Each row scrolls sideways with its arrows, the mouse wheel (only while it has further to go, so at its
// ends the page scrolls as usual) and the arrow keys (from poster to poster). more: [words, onClick], a link beside the
// row's name (the Dashboard's "Everything in the Library →").
export const POSTER_MIN = 260
export const POSTER_MIN_NEW = 290
// How many whole posters a row shows and how wide each is: { per, w }, or null when it can't fit two.
export function fitRow(el) {
  const cs = getComputedStyle(el)
  const gap = parseFloat(cs.columnGap) || 14
  const width = el.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0)
  return fitPosters(width, gap, el.querySelector('.proj-poster.new') ? POSTER_MIN_NEW : POSTER_MIN)
}
export function fitPosters(width, gap, min) {
  const per = Math.min(6, Math.floor((width + gap) / (min + gap)))
  return per >= 2 ? { per, w: Math.floor((width - (per - 1) * gap) / per) } : null
}

export function Rail({ label, more = null, className = '', children }) {
  const row = useRef(null)
  const [edge, setEdge] = useState({ left: false, right: false })
  // posters that arrive after the row first draws (the Dashboard's cast) would leave it snapped to the last one: until
  // the person scrolls it themselves, a row starts at its beginning whenever its posters change
  const touched = useRef(false)
  const count = Children.count(children)
  useEffect(() => {
    if (!touched.current && row.current) row.current.scrollLeft = 0
  }, [count])
  // Whole posters only (Matthew 2026-12-04: "the stuff gets cut off"): the row fits as many posters as its width
  // takes at their smallest (2 to 6) and sizes them to fill it exactly, so none is sliced at the edge; the arrows then
  // move one row's worth of whole posters. Too narrow for two, the old sizes stay (one poster and a peek).
  const [fit, setFit] = useState(null)
  const look = () => {
    const el = row.current
    if (!el) return
    setEdge({ left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 })
    setFit((old) => {
      const next = fitRow(el)
      return old?.per === next?.per && old?.w === next?.w ? old : next
    })
  }
  useEffect(look, [count])
  useEffect(() => {
    const el = row.current
    if (!el) return
    look()
    const wheel = (e) => {
      const d = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : 0
      if (!d) return
      if ((d > 0 && el.scrollLeft + el.clientWidth < el.scrollWidth - 2) || (d < 0 && el.scrollLeft > 2)) {
        e.preventDefault()
        touched.current = true
        el.scrollLeft += d
      }
    }
    el.addEventListener('wheel', wheel, { passive: false })
    const ro = new ResizeObserver(look)
    ro.observe(el)
    return () => (el.removeEventListener('wheel', wheel), ro.disconnect())
  }, [])
  // one row's worth of whole posters (with the gap after the last), else most of the row as before
  const by = (dir) => {
    touched.current = true
    const el = row.current
    if (!el) return
    const gap = parseFloat(getComputedStyle(el).columnGap) || 14
    el.scrollBy({ left: dir * (fit ? fit.per * (fit.w + gap) : el.clientWidth * 0.85), behavior: 'smooth' })
  }
  const key = (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
    touched.current = true
    const all = [...row.current.querySelectorAll('.proj-poster')]
    const i = all.indexOf(document.activeElement)
    if (i < 0) return
    const next = all[Math.max(0, Math.min(all.length - 1, i + (e.key === 'ArrowRight' ? 1 : -1)))]
    e.preventDefault()
    next.focus()
    next.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' })
  }
  return (
    <section className={`proj-rail ${className}`} aria-label={label}>
      {more ? (
        <div className="proj-rail-head">
          <h2 className="proj-rail-label mono">{label}</h2>
          <button type="button" className="link-btn mono proj-rail-more" onClick={more[1]}>
            {more[0]} →
          </button>
        </div>
      ) : (
        <h2 className="proj-rail-label mono">{label}</h2>
      )}
      <div className="proj-rail-wrap">
        <button className={`proj-rail-arrow left ${edge.left ? '' : 'off'}`} aria-label={`${label}: back`} tabIndex={-1} onClick={() => by(-1)}>
          ‹
        </button>
        <div className={`proj-rail-row ${fit ? 'sized' : ''}`} style={fit ? { '--poster-w': `${fit.w}px` } : undefined} ref={row} role="group" aria-label={label} onScroll={look} onKeyDown={key}>
          {children}
        </div>
        <button className={`proj-rail-arrow right ${edge.right ? '' : 'off'}`} aria-label={`${label}: more`} tabIndex={-1} onClick={() => by(1)}>
          ›
        </button>
      </div>
    </section>
  )
}

// Where a poster aims in its picture (Matthew 2026-11-30: "make an attempt to have the visual not be a head cut off"):
// a tall picture (a 9:16 take) shows its top part, where faces usually are, and a wide one a little above the middle;
// the poster's text sits over the bottom.
export const TALL = ['9:16', '3:4', '4:5', '2:3', 'vertical']
export const focusOf = (aspect) => (TALL.includes(aspect) ? '12%' : aspect === '1:1' || aspect === 'square' ? '25%' : '38%')

// One poster. art: a picture's address behind it; video: a video's address that stands for it instead and plays,
// silent, while the pointer is on it (a shot's take). aspect: the picture's shape, for where it aims (focusOf).
// onCover: shows a Cover button that picks its cover. corner: { label, icon, onClick } puts another button in that
// corner instead (the Dashboard's cast: Say a line); null keeps the same wrapper with no button, so a button that
// appears later (once voices load) doesn't swap the poster out and make its row snap to the end.
export function Poster({ n = 0, kind = 'go', art, video, cover = false, aspect = null, icon, plus, name, sub, title, disabled, onClick, onCover, corner }) {
  const vid = useRef(null)
  const play = (on) => {
    const v = vid.current
    if (!v) return
    if (on) v.play().catch(() => {})
    else {
      v.pause()
      v.currentTime = 0.3
    }
  }
  const poster = (
    <button type="button" className={`proj-poster ${kind}`} style={{ '--n': n, '--focus': focusOf(aspect), ...(art && !video ? { '--art': `url("${art}")` } : {}) }} disabled={disabled} onClick={onClick} title={title} onMouseEnter={() => play(true)} onMouseLeave={() => play(false)} onFocus={() => play(true)} onBlur={() => play(false)}>
      {video ? <video ref={vid} className="proj-poster-video" src={`${video}#t=0.3`} muted loop playsInline preload="metadata" aria-hidden="true" /> : <span className={`proj-poster-art ${cover ? 'cover' : ''}`} aria-hidden="true" />}
      {video && <span className="proj-poster-shade" aria-hidden="true" />}
      {icon && (
        <span className="proj-poster-icon" aria-hidden="true">
          <WizIcon name={icon} size={22} />
        </span>
      )}
      <span className="proj-poster-body">
        {plus && <span className="proj-poster-plus mono">{plus}</span>}
        <span className="proj-poster-name">{name}</span>
        {sub && <span className="proj-poster-sub small">{sub}</span>}
      </span>
    </button>
  )
  if (!onCover && corner === undefined) return poster
  return (
    <div className="proj-poster-slot" style={{ '--n': n }}>
      {poster}
      {onCover ? (
        <button type="button" className="proj-poster-cover-btn mono" aria-label={`Pick the cover for ${name}`} title="Pick the cover" onClick={onCover}>
          <WizIcon name="look" size={16} /> <span className="proj-cover-word">Cover</span>
        </button>
      ) : (
        corner && <button type="button" className="proj-poster-cover-btn mono" aria-label={`${corner.label}: ${name}`} title={corner.label} onClick={corner.onClick}>
          <WizIcon name={corner.icon} size={16} /> <span className="proj-cover-word">{corner.label}</span>
        </button>
      )}
    </div>
  )
}

// Pick a cover: frames from the thing itself (load: () => [{ file, label }]), or a picture from this PC; or back to
// the automatic one. save(file | null) saves it.
export function CoverPicker({ name, load, save, picked = false, current = null, empty, onClose, onSaved, notify }) {
  const [choices, setChoices] = useState(null)
  useEffect(() => {
    const key = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', key)
    ;(load ? load() : Promise.resolve([])).then(setChoices, (err) => (notify?.(err.message), setChoices([])))
    return () => window.removeEventListener('keydown', key)
  }, [])
  const use = async (file) => {
    try {
      await save(file)
      onSaved?.()
      onClose()
    } catch (err) {
      notify?.(err.message)
    }
  }
  const fromPc = async () => {
    const [file] = (await window.ivstudio.files.pick('picture').catch(() => [])) || []
    if (file) use(file)
  }
  return (
    <div className="modal-backdrop shot-pop-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="shot-pop proj-cover-pick" role="dialog" aria-modal="true" aria-label={`Cover for ${name}`}>
        <div className="shot-pop-head">
          <h2 className="wiz-q">Pick the cover</h2>
          <button className="lora-chip-x" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </div>
        <p className="small dim">{name}</p>
        {choices === null ? (
          <Loading label="Finding pictures" />
        ) : (
          <div className="proj-cover-grid">
            {choices.map((c) => (
              <button key={c.file} type="button" className={`proj-cover-choice ${picked && current === c.file ? 'on' : ''}`} onClick={() => use(c.file)} title={c.label}>
                <img src={fileUrl(c.file)} alt="" loading="lazy" />
                <span className="small">{c.label}</span>
              </button>
            ))}
            {!choices.length && <p className="small dim">{empty || 'Nothing to pick from yet: pick a picture from this PC.'}</p>}
          </div>
        )}
        <div className="proj-cover-acts">
          <button className="btn btn-primary" onClick={fromPc}>
            A picture from this PC…
          </button>
          {picked && (
            <button className="btn" onClick={() => use(null)}>
              Back to automatic
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

// A picker of things to start from (Edit's "From a film's cut" and "From your shots"): a grid of pictures; many: tick
// several, then go.
export function StartPicker({ title, items, many = false, goLabel = 'Start', onPick, onClose, empty }) {
  const [on, setOn] = useState([])
  useEffect(() => {
    const key = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  return (
    <div className="modal-backdrop shot-pop-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="shot-pop proj-cover-pick" role="dialog" aria-modal="true" aria-label={title}>
        <div className="shot-pop-head">
          <h2 className="wiz-q">{title}</h2>
          <button className="lora-chip-x" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </div>
        {items === null ? (
          <Loading label="Loading" />
        ) : (
          <div className="proj-cover-grid">
            {items.map((it) => {
              const k = on.indexOf(it.id)
              return (
                <button key={it.id} type="button" className={`proj-cover-choice ${k >= 0 ? 'on' : ''}`} aria-pressed={many ? k >= 0 : undefined} onClick={() => (many ? setOn((cur) => (cur.includes(it.id) ? cur.filter((x) => x !== it.id) : [...cur, it.id])) : onPick([it.id]))} title={it.sub || it.name}>
                  {it.video ? <video src={`${it.video}#t=0.3`} poster={poster(it.video)} muted preload="metadata" /> : it.art ? <img src={it.art} alt="" loading="lazy" /> : <span className="proj-cover-blank" aria-hidden="true"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.4"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M7 5v14M17 5v14M3 9.7h4M3 14.3h4M17 9.7h4M17 14.3h4" /></svg></span>}
                  <span className="small">
                    {many && k >= 0 ? `${k + 1}. ` : ''}
                    {it.name}
                  </span>
                </button>
              )
            })}
            {!items.length && <p className="small dim">{empty}</p>}
          </div>
        )}
        {many && (
          <div className="proj-cover-acts">
            <button className="btn btn-primary" disabled={!on.length} onClick={() => onPick(on)}>
              {goLabel}
              {on.length ? ` (${on.length})` : ''}
            </button>
            <span className="small dim">They go on the timeline in the order you tick them.</span>
          </div>
        )}
      </div>
    </div>
  )
}
