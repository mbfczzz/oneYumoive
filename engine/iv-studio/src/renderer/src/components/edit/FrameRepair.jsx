import { useEffect, useRef, useState } from 'react'
import { fileUrl } from './model'
import { ask } from '../Confirm'
import { askPictures } from '../../relayRun'
import { picturePoints } from '../../../../service/imagerefs'
import { pointsWords } from '../../../../service/videoedits'
import './FrameRepair.css'

const api = () => window.ivstudio
const center = { x: .5, y: .5 }
// what the scan calls an issue (service/repairscan.js), as shown
const KIND = { Flicker: '闪烁', 'Detail loss': '细节丢了', Face: '脸', Hand: '手' }
const WHY = { 'Abrupt change between similar frames': '前后两帧差不多，中间这一下突然变了。', 'Fine detail disappears and returns': '细小的东西忽然没了，又回来。' }
const clamp = (n, lo, hi) => Math.max(lo, Math.min(n, hi))

function Sheet({ file, title, poses }) {
  const side = Math.ceil(Math.sqrt(poses))
  return <div className="fr-sheet">
    <span className="mono small dim">{title}</span>
    <div className="fr-tiles">
      <img src={fileUrl(file)} alt={title} />
      <div className="fr-labels" style={{ gridTemplateColumns: `repeat(${side}, 1fr)` }}>
        {Array.from({ length: side * side }, (_, i) => <span key={i} className={i < poses ? '' : 'unused'}>
          <b>{i < poses ? String.fromCharCode(65 + i) : 'Unused'}</b>
        </span>)}
      </div>
    </div>
  </div>
}

export default function FrameRepair({ clip, file, time, onClose, onApply, model: startModel = null }) {
  const [info, setInfo] = useState(null)
  const [start, setStart] = useState(0)
  const [count, setCount] = useState(9)
  const [index, setIndex] = useState(0)
  const [size, setSize] = useState(100)
  const [points, setPoints] = useState(Array(9).fill(center))
  const [grid, setGrid] = useState('')
  const [picture, setPicture] = useState('')
  const [reference, setReference] = useState('')
  const [match, setMatch] = useState(true) // send the clean frame next to the damage too
  const [use, setUse] = useState([])
  const [prompt, setPrompt] = useState('')
  const [model, setModel] = useState(startModel)
  const [pics, setPics] = useState([]) // the relay's picture models that can edit
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [job, setJob] = useState(null)
  const [scan, setScan] = useState(null)
  const [quick, setQuick] = useState(null)
  const [vision, setVision] = useState(null)
  const [scanError, setScanError] = useState('')
  const [reuse, setReuse] = useState(true)
  const [mapping, setMapping] = useState(null)
  const [whole, setWhole] = useState(true)
  const [choice, setChoice] = useState('')
  const [reviewType, setReviewType] = useState('all')

  useEffect(() => {
    api().images.status().then(s => setPics(s.families.filter(f => f.ready && f.edit))).catch(() => {})
  }, [])
  async function scanFrames(data, mode) {
    const deep = mode === 'vision'
    const range = deep && !whole ? { start, count } : {}
    if (deep && whole && data.last - data.first > 30) {
      const ok = await ask({ title: '检查整段里的脸和手？',
        message: `文本模型会逐个看 ${quick.poses} 个画面，按用量扣减积分。随时可以停下，已经找到的会留着。`,
        confirm: '开始检查' })
      if (!ok || !active.current) return
    }
    setScanError('')
    setScan({ mode, done: 0, total: 0 })
    try {
      let state = await api().frameRepair.scan(data.id, { mode, ...range })
      while (state.running && active.current) {
        setScan({ ...state, mode })
        await new Promise(resolve => setTimeout(resolve, 350))
        if (!active.current) return
        state = await api().frameRepair.progress(data.id)
      }
      if (!active.current) return
      if (deep) {
        setChoice('')
        setVision({ ...state, range })
        setReviewType('vision')
      } else if (!state.stopped && !state.error) setQuick(state)
      if (state.error) setScanError(state.error)
    } catch (err) {
      setScanError(err.message)
    } finally { setScan(null) }
  }

  function chooseHit(hit) {
    if (!hit) return
    setStart(hit.start)
    setCount(hit.count)
    setIndex(0)
    setPoints(Array(9).fill({ x: hit.x, y: hit.y }))
    setSize(hit.size)
    setChoice(hit.key)
    setError('')
    // Suggested language is local, editable, and never forwarded without confirmation.
    setPrompt(hit.kind === 'Face' ? '把缺掉、变形的五官补好。眼神、表情和光线不变。' :
      hit.kind === 'Hand' ? '把手指和关节改对。手的位置、怎么握、拿着的东西都不变。' :
        '补回丢掉的细节，去掉突然跳变的那一下。动作和光线不变。')
  }
  const video = useRef(null)
  const active = useRef(false)
  const quit = useRef(false) // no longer waiting for the redraw: the relay makes it all the same

  useEffect(() => {
    let id, closed = false
    active.current = true
    api().frameRepair.open({ file, from: clip.in, to: clip.out }).then(data => {
      id = data.id
      if (closed) return api().frameRepair.close(id)
      const n = clamp(Math.floor(time * data.fps), data.first, data.last)
      setStart(n)
      setCount(Math.min(9, data.last - n + 1))
      setSize(Math.max(32, Math.round(Math.min(data.width, data.height) / 6) * 2))
      setInfo(data)
      scanFrames(data, 'quick')
    }).catch(err => !closed && setError(err.message))
    return () => {
      closed = true
      active.current = false
      if (id) api().frameRepair.close(id).catch(() => {})
    }
  }, [file, clip.in, clip.out, time])

  const frame = start + index
  function seek() {
    if (video.current?.readyState && info) video.current.currentTime = (frame + .5) / info.fps
  }
  useEffect(seek, [frame, info, grid])
  function moveStart(n) {
    setStart(n)
    setChoice('')
    setIndex(0)
    setCount(Math.min(count, info.last - n + 1))
    setError('')
  }
  function place(e) {
    const r = e.currentTarget.getBoundingClientRect()
    const point = { x: clamp((e.clientX - r.left) / r.width, 0, 1), y: clamp((e.clientY - r.top) / r.height, 0, 1) }
    setPoints(old => old.map((p, i) => i >= index ? point : p))
  }
  async function task(label, work) {
    setError('')
    setBusy(label)
    try { await work() }
    catch (e) { setError(e.message) }
    finally { setBusy(''); setJob(null) }
  }
  function prepare() {
    task('Cropping on this computer…', async () => {
      const result = await api().frameRepair.prepare(info.id, { start, size, points: points.slice(0, count), autoReuse: reuse })
      setGrid(result.grid)
      setMapping(result)
      setUse(Array(count).fill(true))
    })
  }
  const painter = pics.find(m => m.id === model) || pics[0]
  const beside = match ? mapping?.neighbour : null
  const refs = 1 + !!beside + !!reference
  function redraw() {
    task('正在准备…', async () => {
      if (!painter) throw new Error('还没有开通能改图的图片模型。请先在模型服务后台上架，再到设置里点“保存并刷新模型”。')
      const yes = await askPictures({ title: '重画这组画面？', model: painter, refs, detail: ['只发送标出的那一小块', beside && `和第 ${beside.frame + 1} 帧的同一处`, reference && '参考图'].filter(Boolean).join('、') })
      if (!yes || !active.current) return
      setBusy('Redrawing the grid…')
      quit.current = false
      let rec = await api().frameRepair.redraw(info.id, { grid, prompt, reference, neighbour: !!beside, model: painter?.id, spend: yes })
      setJob(rec.id)
      while (active.current && !quit.current && !['success', 'error', 'cancelled'].includes(rec.status)) {
        await new Promise(resolve => setTimeout(resolve, 1300))
        if (!active.current) return
        rec = await api().images.get(rec.id)
      }
      if (quit.current) throw new Error('先不等了。这一张已经交给模型服务，会照样扣积分，画好以后在“图片”页里能找到。')
      if (rec.status !== 'success' || !rec.files?.[0]) throw new Error(rec.error || 'Redraw stopped.')
      setPicture(rec.files[0])
      setUse(Array(count).fill(true))
    })
  }
  function pick(set) {
    task('Choosing a picture…', async () => {
      const [path] = await api().files.pick('picture')
      if (path) set(path)
    })
  }
  const allHits = [...(vision?.results || []), ...(quick?.results || [])].map((h, i) => ({
    ...h, key: [h.kind, h.start, i].join('-'), type: h.kind === 'Face' || h.kind === 'Hand' ? 'vision' : 'quick'
  })).sort((a, b) => a.start - b.start)
  const hits = allHits.filter(h => reviewType === 'all' || h.type === reviewType)
  const poses = mapping?.representatives.length ?? count
  const selected = use.filter(Boolean).length
  const max = info && Math.min(info.width, info.height)
  const p = points[index]
  const percent = n => `${100 * n}%`
  const axis = (v, span) => percent(clamp(v - size / (2 * span), 0, 1 - size / span))
  const steps = Array.from({ length: count }, (_, i) => i)

  // Esc and the × leave; with a redraw on the table they ask first, and while something runs they wait
  const leave = async () => {
    if (busy) return
    // Enter stays: leaving is the button on the left, Esc and a click beside it stay too
    if ((grid || picture) && (await ask({ title: '关掉修帧？', message: picture ? '重画好的这几帧还没有用上，关掉就没有了。' : '框好的位置和写好的话会丢掉，片段不会变。', confirm: '接着修', cancel: '关掉', dismiss: true })) !== false) return
    onClose()
  }
  useEffect(() => {
    const key = (e) => e.key === 'Escape' && leave()
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })

  return <div className="modal-backdrop">
    <div className="modal frame-repair" role="dialog" aria-label="Repair frames" aria-modal="true">
      <div className="modal-head">
        <h2>Repair frames</h2>
        <span className="mono small dim">{picture ? '03 / Review' : grid ? '02 / Redraw' : '01 / Place patch'}</span>
        <span className="spacer" />
        {info && <span className="mono small dim">{info.width} × {info.height} · {info.fps.toFixed(2)} fps</span>}
        <button className="lora-chip-x" aria-label="Close" disabled={!!busy} onClick={leave}>×</button>
      </div>
      {info && !grid && <section className="fr-detect" aria-label="Frame detection">
        <div className="fr-line">
          <strong>Check this clip</strong>
          <span className="small dim" role="status">{scan ?
            `${scan.mode === 'quick' ? '正在快速扫描' : '正在检查脸和手'} · ${scan.done} / ${scan.total || '…'}${scan.matches ? ` · 发现 ${scan.matches} 处可疑` : ''}` :
            quick ? `扫描了 ${quick.done} 帧` : '也可以自己挑画面'}</span>
          <span className="spacer" />
          {scan ? <button className="btn btn-small" onClick={() => api().frameRepair.stop(info.id).catch(e => setScanError(e.message))}>Stop scan</button> :
            quick ? <>
              <label className="fr-toggle"><input type="checkbox" checked={whole} onChange={e => setWhole(e.target.checked)} />整段</label>
              <button className="btn btn-small" onClick={() => scanFrames(info, 'vision')}>检查脸和手</button>
            </> : <button className="btn btn-small" onClick={() => scanFrames(info, 'quick')}>Scan again</button>}
        </div>
        {scan && <progress value={scan.done} max={scan.total || 1} />}
        {quick && !scan && <>
          <div className="fr-line">
            <select aria-label="Issue type" value={reviewType} onChange={e => { setReviewType(e.target.value); setChoice('') }}>
              <option value="all">{`全部建议（${allHits.length}）`}</option>
              <option value="quick">{`闪烁和细节（${quick.results.length}）`}</option>
              {vision && <option value="vision">{`脸和手（${vision.results.length}）`}</option>}
            </select>
            <select aria-label="Suggested repair" value={choice} disabled={!hits.length || !!busy} onChange={e => chooseHit(hits.find(h => h.key === e.target.value))}>
              <option value="">{hits.length ? 'Jump to a possible issue…' : 'No suggestions in this scan'}</option>
              {hits.map(hit => <option key={hit.key} value={hit.key}>{`${KIND[hit.kind] || hit.kind} · 第 ${hit.start + 1}${hit.count > 1 ? `–${hit.start + hit.count}` : ''} 帧 · ${(hit.start / info.fps).toFixed(2)} 秒`}</option>)}
            </select>
            <button className="btn btn-small" disabled={!hits.length || !!busy} onClick={() => chooseHit(hits[(hits.findIndex(h => h.key === choice) + 1) % hits.length])}>Next issue</button>
          </div>
          <div className="small dim">{((r) => WHY[r] || r)(hits.find(h => h.key === choice)?.reason) ||
            (vision && reviewType === 'vision' ? `${vision.range.count ? `第 ${vision.range.start + 1} 到 ${vision.range.start + vision.range.count} 帧` : '整段片子'}里${vision.stopped ? '中途停下，已看' : '看了'} ${vision.done} / ${vision.total} 个画面。采用前请自己核对一下建议。` :
            '快速扫描会标出画面突变和闪烁。“检查脸和手”会让文本模型逐个画面看一遍。')}</div>
        </>}
        {scanError && <div role="alert">{scanError}</div>}
      </section>}
      {info && !grid && <div className="fr-columns">
        <div className="fr-stage">
          <div className="fr-shot" style={{ aspectRatio: `${info.width}/${info.height}`, width: `min(100%, ${49 * info.width / info.height}vh)` }}
            onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); place(e) }}
            onPointerMove={e => e.currentTarget.hasPointerCapture(e.pointerId) && place(e)}>
            <video ref={video} src={fileUrl(file)} onLoadedMetadata={seek} preload="auto" muted onError={() => setError('This video cannot be previewed. Try an H.264 MP4.')} />
            <span style={{ left: axis(p.x, info.width), top: axis(p.y, info.height), width: percent(size / info.width), height: percent(size / info.height) }} />
          </div>
        </div>
        <fieldset disabled={!!busy || scan?.mode === 'vision'}>
          <label className="fr-number">First source frame
            <input aria-label="Source frame number" type="number" min={info.first + 1} max={info.last + 1}
              key={start} defaultValue={start + 1} onBlur={e => {
                const n = clamp(Math.round(Number(e.target.value)) - 1, info.first, info.last)
                if (e.target.value && n !== start) moveStart(n)
                else e.target.value = start + 1
              }} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} />
            <input type="range" min={info.first} max={info.last} value={start} onChange={e => moveStart(+e.target.value)} />
          </label>
          <label>Frames to repair
            <select value={count} onChange={e => { setCount(+e.target.value); setIndex(0) }}>
              {Array.from({ length: Math.min(9, info.last - start + 1) }, (_, i) => <option key={i} value={i + 1}>{`${i + 1} 帧`}</option>)}
            </select>
          </label>
          <label>Patch width · {size} px<input type="range" min="32" max={max} step="2" value={size} onChange={e => setSize(+e.target.value)} /></label>
          <div className="small dim">Click the damaged area. Step through these frames and reposition the box as the subject moves. Each change carries forward.</div>
          <div className="fr-steps">{steps.map(i => <button key={i} aria-pressed={i === index} onClick={() => setIndex(i)}>{start + i + 1}</button>)}</div>
          <label className="fr-toggle"><input type="checkbox" checked={reuse} onChange={e => setReuse(e.target.checked)} />Reuse matching poses automatically</label>
        </fieldset>
      </div>}
      {grid && <div className="fr-map">
        <strong>{`${count} 帧 · ${poses} 个姿势`}</strong>
        {mapping.representatives.map((i, cell) => {
          const a = start + mapping.cells.indexOf(cell) + 1
          const b = start + mapping.cells.lastIndexOf(cell) + 1
          return <span className="mono small" key={cell}>{String.fromCharCode(65 + cell)} · {a}{a !== b ? '–' + b : ''}</span>
        })}
        {poses < count && <small>One grid covers all poses. Go back to turn reuse off.</small>}
      </div>}
      {grid && <div className="fr-columns">
        <Sheet title="Original patches" file={grid} poses={poses} />
        {picture ? <Sheet title="Redraw · check alignment" file={picture} poses={poses} /> :
          <fieldset disabled={!!busy}>
            <label>重画用的模型<select value={painter?.id || ''} onChange={e => setModel(e.target.value)}>
              {pics.map(m => <option key={m.id} value={m.id}>{m.label}{m.points != null ? ` · ${pointsWords(picturePoints(m, { refs }))}` : ''}</option>)}
            </select></label>
            <label>What needs fixing?<textarea rows={3} value={prompt} placeholder="Restore the missing eyes. Keep the gaze and motion blur." onChange={e => setPrompt(e.target.value)} /></label>
            {mapping?.neighbour ? <label className="fr-beside">
              <img src={fileUrl(mapping.neighbour.file)} alt={`第 ${mapping.neighbour.frame + 1} 帧的同一处`} />
              <span><b>{`照着第 ${mapping.neighbour.frame + 1} 帧`}</b><small>{`紧挨着的${mapping.neighbour.side === 'after' ? '后' : '前'}一张干净画面，会一起发过去，重画时照着它的样子。`}</small></span>
              <input type="checkbox" checked={match} onChange={e => setMatch(e.target.checked)} />
            </label> : <span className="small dim">No clean frame of this shot next to these. A reference picture helps the redraw match.</span>}
            <button className="btn btn-small" onClick={() => reference ? setReference('') : pick(setReference)}>{reference ? 'Remove reference · ' + reference.split(/[\\/]/).pop() : 'Add a reference picture'}</button>
            <span className="small dim">{pics.length ? '先显示价格，确认以后才重画。' : '还没有开通能改图的模型。'} {poses < Math.ceil(Math.sqrt(poses)) ** 2 && 'Repeated cells at the end are ignored.'}</span>
            <button className="link-btn small" onClick={() => pick(setPicture)}>Load a completed grid from disk</button>
          </fieldset>}
      </div>}
      {picture && <div className="fr-steps"><span className="small">Apply highlighted frames only</span>{steps.map(i => <button key={i} disabled={!!busy} aria-pressed={use[i]} onClick={() => setUse(use.map((b, k) => k === i ? !b : b))}>{start + i + 1} · {String.fromCharCode(65 + mapping.cells[i])}</button>)}</div>}
      {error && <div role="alert">{error}</div>}
      <div className="modal-foot">
        <button className="btn btn-small" disabled={!!busy} onClick={leave}>Close</button>
        {grid && <button className="btn btn-small" disabled={!!busy} onClick={() => { setError(''); picture ? setPicture('') : setGrid('') }}>Back</button>}
        <span className="spacer" />
        {busy ? <><span role="status">{busy}</span>{job && <button className="btn btn-small" onClick={() => (quit.current = true)}>先不等</button>}</> :
          !grid ? <button className="btn btn-small btn-primary" disabled={!info || !!scan || (!!error && !video.current?.readyState)} onClick={prepare}>Preview grid</button> :
          !picture ? <button className="btn btn-small btn-primary" disabled={!prompt.trim() || !painter} onClick={redraw}>重画</button> :
          <button className="btn btn-small btn-primary" disabled={!selected} onClick={() => task('Blending into a new copy…', async () => {
            const media = await api().frameRepair.apply(info.id, { picture, grid, use })
            if (active.current) onApply(media)
          })}>Apply {selected} {selected === 1 ? 'frame' : 'frames'}</button>}
      </div>
    </div>
  </div>
}
