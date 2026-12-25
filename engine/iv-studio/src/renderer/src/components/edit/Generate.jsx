import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { fileUrl } from './model'
import ChangeFields, { changeReady } from '../ChangeFields'
import { askFilm, askTool, useRelayTools, filmModel, NO_FILM } from '../../relayRun'
import { editPoints, VIDEO_EDITS } from '../../../../service/videoedits'

// New footage from inside the edit, made by the relay: the right-click menu and the dialog for each kind. The work
// itself happens in the main process (src/service/editgen.js); a placeholder on the timeline shows it until the clip
// lands.

// A small right-click menu at the pointer. items: [{ label, hint, onClick, disabled }]
export function ContextMenu({ x, y, above, from, items, onClose }) {
  useEffect(() => {
    const close = (e) => !from?.contains(e.target) && onClose()
    const esc = (e) => e.key === 'Escape' && (onClose(), from?.focus())
    window.addEventListener('pointerdown', close)
    window.addEventListener('keydown', esc)
    return () => {
      window.removeEventListener('pointerdown', close)
      window.removeEventListener('keydown', esc)
    }
  }, [])
  // kept inside the window by its real size (a hint can wrap an item onto two lines)
  const ref = useRef(null)
  const [at, setAt] = useState({ left: x, top: y })
  useLayoutEffect(() => {
    const r = ref.current.getBoundingClientRect()
    setAt({ left: Math.max(8, Math.min(x, window.innerWidth - r.width - 8)), top: above != null && y + r.height > window.innerHeight - 8 ? Math.max(8, above - r.height) : Math.max(8, Math.min(y, window.innerHeight - r.height - 8)) })
    // opened from a button: the keyboard goes on in the menu
    if (from) ref.current.querySelector('button:not([aria-disabled])')?.focus()
  }, [x, y])
  const walk = (e) => {
    if (!['ArrowDown', 'ArrowUp', ' ', 'Enter'].includes(e.key)) return
    e.nativeEvent.stopPropagation()
    if (!e.key.startsWith('Arrow')) return
    e.preventDefault()
    const l = [...ref.current.querySelectorAll('button')]
    l[(l.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : -1) + l.length) % l.length]?.focus()
  }
  return (
    <div ref={ref} className="tl-menu" role="menu" style={at} onKeyDown={walk} onPointerDown={(e) => e.stopPropagation()}>
      {items.map((it, i) =>
        it === '-' ? (
          <div key={i} className="tl-menu-sep" />
        ) : (
          <button key={i} role="menuitem" className={`tl-menu-item${it.disabled ? ' off' : ''}`} aria-disabled={it.disabled || undefined} onClick={() => !it.disabled && (onClose(), it.onClick())}>
            <span>{it.label}</span>
            {it.hint && <span className="mono small dim">{it.hint}</span>}
          </button>
        )
      )}
    </div>
  )
}

const TITLE = { extend: '接着往下拍', bridge: '接到下一个片段', fill: '补上这段空隙', retake: '重拍这一段', change: '改画面' }
// The dialog for one generation. spec: { kind: 'extend' | 'bridge' | 'retake' | 'change', clip, next, gap, from, to }
export function GenDialog({ edit, spec, characters, notify, onStart, onClose }) {
  const kind = spec.gap ? 'fill' : spec.kind
  const editing = kind === 'retake' || kind === 'change'
  const c = spec.clip ? edit.clips.find((x) => x.id === spec.clip) : null
  const tools = useRelayTools()
  const [prep, setPrep] = useState(null)
  const [prompt, setPrompt] = useState('')
  const [change, setChange] = useState('person')
  const [pictures, setPictures] = useState([])
  const [seconds, setSeconds] = useState(kind === 'extend' ? 5 : 4)
  const [from, setFrom] = useState(spec.from ?? 0)
  const [to, setTo] = useState(spec.to ?? 0)
  const [busy, setBusy] = useState(null)

  useEffect(() => {
    if (editing) return setPrep({})
    const clip = spec.clip || edit.clips.filter((x) => x.track === spec.gap?.track && x.start + (x.out - x.in) <= spec.gap.from + 1e-3).sort((a, b) => b.start - a.start)[0]?.id
    const next = spec.next || (spec.gap && edit.clips.filter((x) => x.track === spec.gap.track && x.start >= spec.gap.to - 1e-3).sort((a, b) => a.start - b.start)[0]?.id)
    if (!clip) return
    window.ivstudio.edits
      .prepareGen(edit.id, { kind: 'bridge', clip, next })
      .then(setPrep)
      .catch((err) => notify(err.message))
  }, [])
  useEffect(() => {
    const esc = (e) => e.key === 'Escape' && !document.querySelector('.modal-backdrop') && (e.stopImmediatePropagation(), onClose())
    window.addEventListener('keydown', esc, true)
    return () => window.removeEventListener('keydown', esc, true)
  }, [])

  // "Write it for me": the writer looks at the frames the new shot starts from and lands on
  async function write() {
    setBusy('正在写…')
    try {
      const pics = [prep?.first, prep?.last].filter(Boolean).map((file) => ({ kind: 'picture', file }))
      setPrompt(await window.ivstudio.prompts.write({ mode: 'frames', media: pics, idea: prompt, seconds, aspect: prep?.aspect || '16:9', character: 'none', engine: 'happywan' }))
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy(null)
    }
  }

  const gapLen = spec.gap ? spec.gap.to - spec.gap.from : 0
  const length = kind === 'fill' ? gapLen : kind === 'retake' ? Math.max(0, to - from) : kind === 'change' && c ? c.out - c.in : seconds
  const e = tools?.edit
  const problem = !tools ? '正在读取中转站的模型…' : editing ? (!e?.ready ? e?.detail : length > e.max + 0.05 ? `${e.model} 一次最多改 ${e.max} 秒。先用刀片把片段切短。` : kind === 'change' ? changeReady(change, prompt, pictures) : !prompt.trim() ? '先写这一段要怎么改' : null) : !filmModel(tools) ? NO_FILM : !prompt.trim() ? '先写这个镜头里发生什么' : null
  async function go() {
    try {
      const secs = Math.max(length, 4)
      const spend = editing ? await askTool({ title: `${kind === 'change' ? VIDEO_EDITS[change].label : '重拍这一段'}？`, model: e.model, detail: `${length.toFixed(1)} 秒`, points: editPoints(tools, '720p', secs) }) : await askFilm({ seconds: [length] })
      if (!spend) return
      setBusy('正在提交…')
      await onStart({ ...spec, prompt, idea: kind === 'change' ? VIDEO_EDITS[change].label : prompt.trim(), seconds, change, pictures: editing ? pictures : [], from: Number(from), to: Number(to), aspect: prep?.aspect, spend })
      onClose()
    } catch (err) {
      notify(err.message)
      setBusy(null)
    }
  }

  const what = {
    extend: '从这个片段的最后一帧接着拍。',
    bridge: spec.next ? '新镜头从这个片段的最后一帧开始，落在下一个片段的第一帧。' : '新镜头从这个片段的最后一帧开始。',
    fill: `新镜头接上空隙前后的两个片段，长 ${gapLen.toFixed(2)} 秒。`,
    retake: '只重做选中的这几秒，片段其余部分不动。',
    change: '改完的画面放回原来的位置，声音保留原片的。撤销可以恢复原片。'
  }[kind]
  return (
    <div className="gen-backdrop" onPointerDown={onClose}>
      <div className={`gen-dialog ${kind === 'change' ? 'wide' : ''}`} onPointerDown={(ev) => ev.stopPropagation()} role="dialog" aria-label={TITLE[kind]}>
        <div className="gen-head">
          <h2>{TITLE[kind]}</h2>
          <button className="link-btn mono" onClick={onClose}>
            Close ×
          </button>
        </div>
        <p className="small dim">{what}</p>

        {(prep?.first || prep?.last) && (
          <div className="gen-frames">
            {prep.first && (
              <figure>
                <img src={fileUrl(prep.first)} alt="" />
                <figcaption className="mono small dim">Opens on</figcaption>
              </figure>
            )}
            {prep.last && (
              <figure>
                <img src={fileUrl(prep.last)} alt="" />
                <figcaption className="mono small dim">Lands on</figcaption>
              </figure>
            )}
          </div>
        )}
        {(kind === 'extend' || kind === 'bridge') && (
          <div className="row tight">
            <span className="row-label">Length</span>
            <div className="segmented">
              {(kind === 'extend' ? [5, 10, 15] : [4, 6, 8, 10]).map((s) => (
                <button key={s} className={seconds === s ? 'on' : ''} onClick={() => setSeconds(s)}>
                  {s} s
                </button>
              ))}
            </div>
          </div>
        )}
        {kind === 'retake' && (
          <div className="row tight">
            <span className="row-label">Stretch</span>
            <div className="gen-range mono">
              <input type="number" step="0.1" value={from} min={c?.start} max={to} onChange={(ev) => setFrom(ev.target.value)} />
              <span>到</span>
              <input type="number" step="0.1" value={to} min={from} onChange={(ev) => setTo(ev.target.value)} />
              <span className="dim">秒（时间轴），共 {Math.max(0, to - from).toFixed(1)} 秒</span>
            </div>
          </div>
        )}

        {kind === 'change' ? (
          <ChangeFields kind={change} setKind={(k) => (setChange(k), setPictures([]))} words={prompt} setWords={setPrompt} pictures={pictures} setPictures={setPictures} characters={characters} />
        ) : (
          <>
            <textarea className="prompt" rows={5} value={prompt} placeholder={kind === 'retake' ? '这几秒要改成什么样：比如，他不回头，直接推门出去。' : '这个镜头里发生什么，镜头怎么动。'} onChange={(ev) => setPrompt(ev.target.value)} />
            {!editing && (
              <div className="media-actions">
                <button className="btn btn-small" disabled={!!busy || !prep?.first} onClick={write}>
                  Write it for me
                </button>
              </div>
            )}
          </>
        )}

        <div className="gen-foot">
          <span className="small dim">{problem || '开始前会先给你看价格。做的时候可以继续剪辑。'}</span>
          <button className="btn btn-primary" disabled={!!problem || !!busy || !prep} onClick={go}>
            {busy || 'Generate'}
          </button>
        </div>
      </div>
    </div>
  )
}
