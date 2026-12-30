import { useEffect, useMemo, useRef, useState } from 'react'
import { fileUrl } from './edit/model'
import { CAMERA_MOVES, HEIGHTS, LENSES, ROOM, cameraZh, defaultStage, lineCheck, stagingZh } from '../../../service/staging'

// The staging board: a top-down floor (8 x 8 m) with the people and the camera. Drag a person or the camera to
// move them, the small dot in front of them to turn them, and a walker's hollow dot to set where they walk to.
// The words under it are what the shot's "Who stands where" and "Camera" become (staging.js).
//   stage: the shot's stage, or null (a default with start, else the first two names). names: who can be on it.
//   before: the scene's previous shot's stage, for the line check. onChange(stage): on each drop or choice.
const HALF = ROOM / 2
const first = (s) => String(s || '').trim().split(/\s+/)[0]
// one gel per person, as everywhere else on the site
const SHADES = ['#ee9bb7', '#eebb5e', '#8cd697', '#b99ee9']
// the boards of the floor: [x, width, tone], and where each has its butt joint
const PLANKS = Array.from({ length: 13 }, (_, k) => [k * (ROOM / 13) - HALF, ROOM / 13, ['#3f2d1e', '#35261a', '#463322', '#302217', '#3a2a1c'][(k * 3) % 5], ((k * 37) % 71) / 71])
const MOVES = Object.keys(CAMERA_MOVES)
const MOVE_LABEL = { static: 'Static', push: 'Push in', pull: 'Pull back', 'pan-left': 'Pan left', 'pan-right': 'Pan right', 'arc-left': 'Arc left', 'arc-right': 'Arc right', 'track-left': 'Track left', 'track-right': 'Track right', handheld: 'Handheld' }

export default function StageBoard({ stage, names = [], start = null, before = null, onChange }) {
  const [s, setS] = useState(() => stage || defaultStage((start?.length ? start : names).slice(0, 2)))
  const svg = useRef(null)
  const drag = useRef(null)
  // the faces of the cast, by first name (cast.list has the built-in people's too)
  const [faces, setFaces] = useState({})
  useEffect(() => {
    let live = true
    window.ivstudio.cast?.list?.().then((l) => live && setFaces(Object.fromEntries(l.filter((m) => m.kind === 'character' && m.picture).map((m) => [first(m.name).toLowerCase(), fileUrl(m.picture)]))), () => {})
    return () => (live = false)
  }, [])
  const commit = (next) => (setS(next), onChange?.(next))
  const floor = (e) => {
    const p = svg.current.createSVGPoint()
    p.x = e.clientX
    p.y = e.clientY
    const q = p.matrixTransform(svg.current.getScreenCTM().inverse())
    const clamp = (v) => Math.max(-HALF, Math.min(HALF, v))
    return { x: clamp(q.x), y: clamp(-q.y) }
  }
  // where the dot that turns someone sits: ahead of them, or, when that is past the wall, at the nearest angle still on
  // the floor — it can always be reached
  const grip = (p, facing, len) => {
    const at = (a) => ({ x: p.x + Math.sin((a * Math.PI) / 180) * len, y: p.y + Math.cos((a * Math.PI) / 180) * len })
    const on = (h) => Math.max(Math.abs(h.x), Math.abs(h.y)) <= HALF - 0.18
    for (let k = 0; k <= 180; k += 5) for (const h of [at(facing + k), at(facing - k)]) if (on(h)) return h
    return at(facing)
  }
  const angle = (from, to) => Math.round((Math.atan2(to.x - from.x, to.y - from.y) * 180) / Math.PI / 5) * 5
  const down = (what) => (e) => {
    e.stopPropagation()
    e.preventDefault()
    window.getSelection()?.removeAllRanges()
    e.currentTarget.setPointerCapture?.(e.pointerId)
    drag.current = what
  }
  const move = (e) => {
    const d = drag.current
    if (!d) return
    const at = floor(e)
    const round = (v) => Math.max(-HALF + 0.4, Math.min(HALF - 0.4, Math.round(v * 10) / 10)) // whole, not half behind the wall
    setS((cur) => {
      const next = { ...cur, camera: { ...cur.camera }, people: cur.people.map((p) => ({ ...p })) }
      if (d.kind === 'cam') Object.assign(next.camera, { x: round(at.x), y: round(at.y) })
      else if (d.kind === 'cam-turn') next.camera.facing = angle(next.camera, at)
      else {
        const p = next.people[d.i]
        if (d.kind === 'person') Object.assign(p, { x: round(at.x), y: round(at.y) })
        else if (d.kind === 'turn') p.facing = angle(p, at)
        else if (d.kind === 'walk') p.to = { x: round(at.x), y: round(at.y) }
      }
      return next
    })
  }
  const up = () => {
    if (!drag.current) return
    drag.current = null
    onChange?.(s)
  }
  const setPerson = (i, patch) => commit({ ...s, people: s.people.map((p, k) => (k === i ? { ...p, ...patch } : p)) })
  const setCam = (patch) => commit({ ...s, camera: { ...s.camera, ...patch } })
  // someone new stands in the first free place beside the others, turned to them
  const add = (name) => {
    const x = [0, 1, -1, 2, -2, 3, -3].find((v) => !s.people.some((p) => Math.abs(p.x - v) < 0.6 && Math.abs(p.y - 1) < 0.6)) ?? 0
    const others = s.people.length ? s.people.reduce((a, p) => a + p.x, 0) / s.people.length : x
    const facing = s.people.length ? (others < x ? -90 : 90) : 180
    // someone alone and still facing the camera turns to the newcomer
    const people = s.people.map((p) => (s.people.length === 1 && p.facing === 180 && !p.to ? { ...p, facing: p.x < x ? 90 : -90, lookAt: name } : p))
    commit({ ...s, people: [...people, { name, x, y: 1, facing, to: null, lookAt: s.people.length === 1 ? s.people[0].name : null }] })
  }
  const remove = (i) => commit({ ...s, people: s.people.filter((_, k) => k !== i).map((p) => (p.lookAt === s.people[i].name ? { ...p, lookAt: null } : p)) })
  // shown in Chinese; the writer and the shot get the English (stagingWords, cameraWords)
  const words = useMemo(() => stagingZh(s), [s])
  const cam = useMemo(() => cameraZh(s), [s])
  const warnings = useMemo(() => lineCheck(before, s), [before, s])
  const free = names.filter((n) => !s.people.some((p) => first(p.name) === first(n)))
  const fov = LENSES[s.camera.lens] || LENSES.normal
  const ray = (a, len) => ({ x: s.camera.x + Math.sin((a * Math.PI) / 180) * len, y: s.camera.y + Math.cos((a * Math.PI) / 180) * len })
  const [l, r] = [ray(s.camera.facing - fov, 4 * ROOM), ray(s.camera.facing + fov, 4 * ROOM)] // well past the walls: whoever is in the picture stands inside it
  const lens = grip(s.camera, s.camera.facing, 1)

  return (
    <div className="stage-board">
      <svg ref={svg} className="stage-floor" viewBox={`${-HALF} ${-HALF} ${ROOM} ${ROOM}`} onPointerMove={move} onPointerUp={up} onPointerLeave={up} onPointerCancel={up} onMouseDown={(e) => e.preventDefault()} onDragStart={(e) => e.preventDefault()}>
        <defs>
          <clipPath id="stage-clip">
            <rect x={-HALF} y={-HALF} width={ROOM} height={ROOM} />
          </clipPath>
        </defs>
        <rect x={-HALF} y={-HALF} width={ROOM} height={ROOM} className="stage-bg" />
        <g clipPath="url(#stage-clip)" aria-hidden="true">
          {PLANKS.map(([x, w, tone, j], k) => (
            <g key={k}>
              <rect x={x} y={-HALF} width={w - 0.012} height={ROOM} fill={tone} />
              <path className="stage-joint" d={`M${x} ${j * ROOM - HALF}h${w}M${x} ${((j + 0.52) % 1) * ROOM - HALF}h${w}`} />
            </g>
          ))}
        </g>
        {/* a metre between the marks: little crosses of tape, like on a set */}
        <path className="stage-marks" aria-hidden="true" d={Array.from({ length: ROOM - 1 }, (_, a) => Array.from({ length: ROOM - 1 }, (_, b) => ((a + b) % 2 ? '' : `M${a - HALF + 0.93} ${b - HALF + 1}h.14M${a - HALF + 1} ${b - HALF + 0.93}v.14`)).join('')).join('')} />
        <polygon clipPath="url(#stage-clip)" className="stage-fov" points={`${s.camera.x},${-s.camera.y} ${l.x},${-l.y} ${r.x},${-r.y}`} />
        {s.people.map((p, i) =>
          p.to ? (
            <g key={`w${i}`}>
              <line className="stage-path" x1={p.x} y1={-p.y} x2={p.to.x} y2={-p.to.y} stroke={SHADES[i % 4]} />
              <circle className="stage-walk" cx={p.to.x} cy={-p.to.y} r={0.2} stroke={SHADES[i % 4]} onPointerDown={down({ kind: 'walk', i })}>
                <title>{`Where ${first(p.name)} walks to`}</title>
              </circle>
            </g>
          ) : null
        )}
        {s.people.map((p, i) => {
          const h = grip(p, p.facing, 0.72)
          const face = faces[first(p.name).toLowerCase()]
          return (
            <g key={i}>
              {/* the way they face: a wedge of the same gel, out to the dot that turns them */}
              <path d={`M-.2 -.3 0 -.72 .2 -.3z`} fill={SHADES[i % 4]} transform={`translate(${p.x} ${-p.y}) rotate(${p.facing})`} />
              <circle className="stage-person" cx={p.x} cy={-p.y} r={0.4} fill={SHADES[i % 4]} onPointerDown={down({ kind: 'person', i })}>
                <title>{`${first(p.name)}: drag to move`}</title>
              </circle>
              {face ? (
                <>
                  <clipPath id={`stage-face-${i}`}>
                    <circle cx={p.x} cy={-p.y} r={0.33} />
                  </clipPath>
                  <image href={face} x={p.x - 0.36} y={-p.y - 0.34} width={0.72} height={0.72} preserveAspectRatio="xMidYMin slice" clipPath={`url(#stage-face-${i})`} pointerEvents="none" />
                </>
              ) : (
                <text className="stage-initial" x={p.x} y={-p.y + 0.13}>
                  {(window.yyZh?.(first(p.name)) || first(p.name)).slice(0, 1)}
                </text>
              )}
              <circle className="stage-turn" cx={h.x} cy={-h.y} r={0.13} fill="#fff" stroke={SHADES[i % 4]} strokeWidth={0.05} onPointerDown={down({ kind: 'turn', i })}>
                <title>{`Turn ${first(p.name)}`}</title>
              </circle>
              <text className="stage-name" x={p.x} y={-p.y + ((Math.cos((p.facing * Math.PI) / 180) < -0.4 && -p.y > 0.8 - HALF) || -p.y > HALF - 0.8 ? -0.56 : 0.76)}>
                {first(p.name)}
              </text>
            </g>
          )
        })}
        <g>
          <line className="stage-cam-aim" x1={s.camera.x} y1={-s.camera.y} x2={lens.x} y2={-lens.y} />
          {/* a camera from above: hood, lens, body with its handle, the grip and the finder at its sides, the battery behind */}
          <g className="stage-cam" transform={`translate(${s.camera.x} ${-s.camera.y}) rotate(${s.camera.facing})`} onPointerDown={down({ kind: 'cam' })}>
            <title>Camera: drag to move</title>
            <rect x={-0.15} y={0.27} width={0.3} height={0.14} rx={0.03} fill="#8f8a7e" />
            <rect x={0.17} y={-0.14} width={0.18} height={0.3} rx={0.05} fill="#bdb7aa" />
            <rect x={-0.36} y={-0.02} width={0.2} height={0.17} rx={0.04} fill="#bdb7aa" />
            <rect x={-0.13} y={-0.62} width={0.26} height={0.34} rx={0.02} fill="#0b0b0b" stroke="#72d0d0" strokeWidth={0.03} />
            <path d="M-.17 -.6 -.29 -.8h.58L.17 -.6z" fill="#0b0b0b" stroke="#72d0d0" strokeWidth={0.03} strokeLinejoin="round" />
            <rect x={-0.21} y={-0.36} width={0.42} height={0.65} rx={0.06} fill="#f3f0e9" />
            <rect x={-0.05} y={-0.25} width={0.1} height={0.44} rx={0.05} fill="#0b0b0b" />
          </g>
          <circle className="stage-cam-turn" cx={lens.x} cy={-lens.y} r={0.13} onPointerDown={down({ kind: 'cam-turn' })}>
            <title>Turn the camera</title>
          </circle>
        </g>
      </svg>

      <div className="stage-side">
        {s.people.map((p, i) => (
          <div key={i} className="stage-who" style={{ '--who': SHADES[i % 4] }}>
            <span className="stage-dot" style={{ background: faces[first(p.name).toLowerCase()] ? `url("${faces[first(p.name).toLowerCase()]}") 50% 20% / cover` : SHADES[i % 4], '--who': SHADES[i % 4] }} />
            <span className="mono small">{first(p.name)}</span>
            <select className="small" value={p.lookAt || ''} onChange={(e) => setPerson(i, { lookAt: e.target.value || null })} aria-label={`Who ${first(p.name)} looks at`}>
              <option value="">Looks ahead</option>
              {s.people
                .filter((o) => o !== p)
                .map((o) => (
                  <option key={o.name} value={o.name}>
                    Looks at {first(o.name)}
                  </option>
                ))}
            </select>
            <button className={`link-btn mono small ${p.to ? 'pink' : ''}`} onClick={() => setPerson(i, { to: p.to ? null : { x: Math.max(-HALF, Math.min(HALF, p.x + (p.x > 0 ? -2 : 2))), y: p.y } })}>
              {p.to ? 'Stands still' : 'Walks'}
            </button>
            <button className="lora-chip-x" aria-label={`Take ${first(p.name)} off the board`} onClick={() => remove(i)}>
              ×
            </button>
          </div>
        ))}
        {free.length > 0 && s.people.length < 4 && (
          <select className="small" value="" onChange={(e) => e.target.value && add(e.target.value)} aria-label="Put someone on the board">
            <option value="">再放一个人</option>
            {free.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        )}
        <div className="row tight">
          <span className="row-label">Lens</span>
          <div className="segmented">
            {[
              ['wide', 'Wide'],
              ['normal', 'Normal'],
              ['long', 'Long']
            ].map(([k, t]) => (
              <button key={k} className={s.camera.lens === k ? 'on' : ''} onClick={() => setCam({ lens: k })}>
                {t}
              </button>
            ))}
          </div>
        </div>
        <div className="row tight">
          <span className="row-label">Height</span>
          <div className="segmented">
            {Object.keys(HEIGHTS).map((k) => (
              <button key={k} className={(s.camera.height || 'eye') === k ? 'on' : ''} onClick={() => setCam({ height: k })}>
                {k === 'eye' ? 'Eye' : k === 'low' ? 'Low' : 'High'}
              </button>
            ))}
          </div>
        </div>
        <label className="row tight">
          <span className="row-label">运镜</span>
          <select value={s.camera.move} onChange={(e) => setCam({ move: e.target.value })}>
            {MOVES.map((m) => (
              <option key={m} value={m}>
                {MOVE_LABEL[m]}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="stage-words">
        <p className="small">{words.length ? words.join('') : <span className="dim">Put someone on the board.</span>}</p>
        <p className="small dim">{cam}</p>
        {warnings.map((w) => (
          <p key={w} className="notice small">
            {w}
          </p>
        ))}
      </div>
    </div>
  )
}
