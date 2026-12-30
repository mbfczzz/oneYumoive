import { useEffect, useRef, useState } from 'react'
import { STRETCH, checkStretch } from '../../../../service/soundhere'
import { askSound } from '../../relayRun'

// Edit → right-click a clip → Sound for this stretch… (issue #60): sound effects, an ambience or both for 1 to 30 s
// of a clip, made by the relay's sound model. The main process makes it and lands it on a free audio track at the stretch's start (src/service/soundhere.js), even if the person has left Edit by then. The Sounds page
// opens the same dialog for part of a video file; that sound lands in a new edit with the video.

const KINDS = [
  ['sfx', 'Sound effects', 'Things that happen: a door, footsteps, a crash', 'cam.follow.1'],
  ['ambience', 'Ambience', 'The air of the place: rain, a crowd, wind', 'env.sound.1'],
  ['both', 'Both', 'The place and what happens in it, in one sound', 'persona.express.4']
]
const EXAMPLE = {
  sfx: 'A heavy wooden door slams shut in a stone hallway, a short echo after.',
  ambience: 'Steady rain on a tin roof, distant rolling thunder, water dripping from a gutter close by.',
  both: 'Steady rain on a tin roof with distant thunder; halfway through, a heavy wooden door slams shut close by.'
}

const fileName = (f) => String(f || '').split(/[\\/]/).pop()

// spec: { clip, from, to } (times on the timeline), or { file, from, to } (times in a video file, from the Sounds page)
export function SoundDialog({ edit, spec, notify, onStart, onClose }) {
  const c = edit?.clips.find((x) => x.id === spec.clip)
  const onFile = !!spec.file
  const [kind, setKind] = useState('sfx')
  const [from, setFrom] = useState(spec.from)
  const [to, setTo] = useState(spec.to)
  const [idea, setIdea] = useState('')
  const [description, setDescription] = useState('')
  const [filled, setFilled] = useState(null) // 'soundscape' | 'prompt': where the words it opened with came from
  const given = useRef('') // the words it opened with: closing doesn't ask about those
  const [status, setStatus] = useState(null)
  const [busy, setBusy] = useState(null)

  useEffect(() => {
    window.ivstudio.sounds.status().then(setStatus, (err) => setStatus({ ready: false, error: err.message }))
    // what the clip's own render says it sounds like: an H3 soundscape is already a sound description, so it opens
    // as one (effects and ambience together); any other prompt opens as a few words for Write it for me
    window.ivstudio.sounds
      .wordsFor(onFile ? { file: spec.file } : { editId: edit.id, clip: spec.clip })
      .then((w) => {
        given.current = w?.description || w?.idea || ''
        if (w?.description) setDescription((d) => d || w.description), setKind('both'), setFilled('soundscape')
        else if (w?.idea) setIdea((i) => i || w.idea), setFilled('prompt')
      })
      .catch(() => {})
    const esc = (e) => e.key === 'Escape' && !document.querySelector('.modal-backdrop') && (e.stopImmediatePropagation(), onClose())
    window.addEventListener('keydown', esc, true)
    return () => window.removeEventListener('keydown', esc, true)
  }, [])

  let length = 0
  let problem = null
  try {
    length = checkStretch(from, to).length
  } catch (err) {
    problem = err.message
  }
  const notReady = status && !status.ready ? status.error : null

  // "Write it for me": the person's writer (Settings → Prompt writer) turns a few words into a full description
  async function write() {
    setBusy('Writing…')
    try {
      const r = await window.ivstudio.sounds.write({ idea, kind })
      setDescription(r.description)
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy(null)
    }
  }

  async function goMake() {
    try {
      const spend = await askSound({ title: '给这一段配上声音？', detail: `约 ${length.toFixed(1)} 秒` })
      if (!spend) return
      setBusy('Starting…')
      await onStart({ spend, from: Number(from), to: Number(to), kind, description: description.trim(), name: idea.trim() || undefined })
      onClose()
    } catch (err) {
      notify(err.message)
      setBusy(null)
    }
  }

  return (
    <div className="gen-backdrop" onPointerDown={onClose}>
      <div className="gen-dialog" data-unsaved={!busy && [idea, description].some((t) => t.trim() && t !== given.current) ? '' : undefined} onPointerDown={(e) => e.stopPropagation()} role="dialog" aria-label="Sound for this stretch">
        <div className="gen-head">
          <h2>Sound for this stretch</h2>
          <button className="lora-chip-x" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </div>
        <p className="small dim">
          {onFile
            ? `给“${fileName(spec.file)}”的一段配声音，长短和这一段一样。视频会放进一个新剪辑，声音单独占一条音轨，对准这一段；视频原来的声音不动。`
            : '声音的长短和这一段一样，做好后放在这一段开头的空音轨上；片段原来的声音不动。'}
        </p>

        <div className="gen-modes">
          {KINDS.map(([id, label, hint, pic]) => (
            <button key={id} className={`mode-card ${kind === id ? 'on' : ''}`} onClick={() => setKind(id)}>
              <i className="mode-pic" aria-hidden="true" style={{ backgroundImage: `url(/img/term/${pic}.webp)` }} />
              <span className="mode-name">{label}</span>
              <span className="dim small">{hint}</span>
            </button>
          ))}
        </div>

        <div className="row tight">
          <span className="row-label">Stretch</span>
          <div className="gen-range mono">
            <input type="number" step="0.1" value={from} min={0} max={to} aria-label={onFile ? 'From, in seconds in the video' : 'From, in seconds on the timeline'} onChange={(e) => setFrom(e.target.value)} />
            <span>to</span>
            <input type="number" step="0.1" value={to} min={from} aria-label={onFile ? 'To, in seconds in the video' : 'To, in seconds on the timeline'} onChange={(e) => setTo(e.target.value)} />
            <span className="dim">{onFile ? 's in the video' : 's on the timeline'} · {problem ? '' : `${length.toFixed(1)} s`}</span>
          </div>
        </div>
        {problem && <p className="small error-text">{problem}</p>}

        <div className="gen-write">
          <input value={idea} placeholder="The sound, in a few words" onChange={(e) => setIdea(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && idea.trim() && !busy && write()} />
          <button className="btn btn-small" disabled={!idea.trim() || !!busy} onClick={write}>
            Write it for me
          </button>
        </div>
        <textarea className="prompt" rows={4} value={description} placeholder={EXAMPLE[kind]} aria-label="What the sound is" onChange={(e) => setDescription(e.target.value)} />
        {filled === 'soundscape' && <p className="small dim">From the sound the shot was rendered with. Change it as you like.</p>}
        {filled === 'prompt' && <p className="small dim">The few words are from the shot's prompt. Write it for me turns them into a sound, or write your own.</p>}

        {notReady && (
          <p className="small error-text">{notReady}</p>
        )}
        <div className="gen-foot">
          <span className="small dim">
            {STRETCH.min}–{STRETCH.max} 秒。{c ? '不满意可以撤销。' : ''}
          </span>
          <button className="btn btn-primary" disabled={!description.trim() || !!busy || !!problem || !status || !!notReady} onClick={goMake}>
            {busy || 'Make the sound'}
          </button>
        </div>
      </div>
    </div>
  )
}
