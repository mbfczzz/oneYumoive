import { useEffect, useState } from 'react'
import { media } from '../media'
import { Progress } from './Shot'
import Failure from './Failure'
import Stage from './Stage'
import { ToolShelf, ShelfTile, Step, Summary, SummaryDock, SummaryFrame, ToolFlow } from './FlowKit'
import { Group, StartChips } from './PageKit'
import { fileUrl } from './edit/model'
import TileDelete from './TileDelete'
import './animalcam.css'
import { track } from '../renders'
import { askFilm, askTool } from '../relayRun'
import { DONE, PainterSelect, pick, Segments, useItem, useOpenItem, usePainters, when } from './ToolItem'

// Animal Cam (src/service/animalcam.js): animal videos that look filmed on a phone. The service keeps seven parts;
// the page shows three as steps (your animal, the idea, check and film) beside a Your clip card, and the other four
// (who's filming, place and people, what happens, sound), filled in from the genre, under More. Each part saves as
// you go; the checklist points back at the part that controls each miss and opens it. The parts borrow the Music
// video and Keyframes editors' styles (studio.css .mv-*, .kf-*) plus .ac-* (animalcam.css).
const api = () => window.ivstudio.animalcam
const STEPS = [
  ['Your animal', 'Who it is, how big, what it wears'],
  ['The idea', 'One line, a genre, a length'],
  ['Who’s filming', 'The unseen person holding the phone'],
  ['Place and people', 'Where, a size anchor, everyone else'],
  ['What happens', 'The action, in timed beats'],
  ['Sound', 'Only these sounds'],
  ['Check and film', 'The checklist, then takes']
]
const SPECIES = [['cat', 'Cat'], ['dog', 'Dog'], ['rabbit', 'Rabbit'], ['hamster', 'Hamster'], ['parrot', 'Parrot'], ['horse', 'Horse'], ['pig', 'Pig'], ['goat', 'Goat'], ['duck', 'Duck'], ['other', 'Other']]
const SIZE = { cat: 30, dog: 50, rabbit: 20, hamster: 6, parrot: 30, horse: 160, pig: 60, goat: 70, duck: 35 }
const PITCH = { cat: 'a short low strained meow', dog: 'one short deep bark', rabbit: 'a soft short grunt', hamster: 'a tiny high squeak', parrot: 'one sharp loud squawk', horse: 'a short high whinny', pig: 'a low throaty grunt', goat: 'a short wavering bleat', duck: 'two short quacks' }
const STATES = [['dry', 'Dry'], ['soaked', 'Soaked'], ['muddy', 'Muddy'], ['snowy', 'Snowy'], ['dusty', 'Dusty']]
const GENRES = [
  ['gym', 'Gym and sport', 'A tiny animal against a load far too big for it.'],
  ['comedy', 'Everyday comedy', 'Played straight; people react a beat late; a deadpan ending.'],
  ['secret', 'Caught on camera', 'Filmed through a door gap; nobody looks at the lens.'],
  ['horror', 'Horror', 'Long true quiet, then one loud sound exactly at the scare.'],
  ['wholesome', 'Wholesome', 'A small warm moment that feels like it really happened.']
]
const DISTANCES = [
  ['close', '站在近处', 'About 2 m away, no zoom. Home, street, kitchen.'],
  ['audience', '在人群里', 'Further back in a crowd. The only one that zooms, like a phone does.'],
  ['secret', '躲着偷拍', 'Peeking from behind a door; the door edge soft in the foreground.']
]
const MOVES = [
  ['none', 'No special move', 'Just handheld drift. The safest choice.'],
  ['flinch', 'Flinch', 'A crash: the filmer flinches, the frame tilts, one correction.'],
  ['whip', 'Whip pan', 'A sound to one side: one fast pan, a slight overshoot.'],
  ['zoom', 'Phone zoom', 'The peak, seen from far away: the zoom snaps in.'],
  ['focus', 'Focus grab', 'Someone walks past the lens: focus jumps, then back.']
]
const LOADS = [['none', 'Nothing heavy'], ['light', 'Light for it'], ['heavy', 'Far too heavy']]
export default function AnimalCam(props) {
  const [open, setOpen] = useOpenItem('animalcam')
  return open ? <Wizard key={open} id={open} back={() => setOpen(null)} {...props} /> : <List openOne={setOpen} {...props} />
}

const FLOW = { runs: 'paid' }

// One status per animal cam, from its real state: filmed, takes to pick, rendering, or the first step with a miss.
function statusOf(x, v) {
  if (x.finished) return ['done', `拍好了，${x.seconds} 秒`]
  if (!v) return ['next', 'In progress']
  if (v.state?.busy) return ['run', 'Rendering']
  if (v.state?.previews?.status === 'success') return ['pick', 'Pick a take']
  const miss = v.check?.items?.filter((i) => !i.ok).map((i) => i.step)
  if (miss?.length) return ['next', `还差 ${miss.length} 项`]
  return ['next', 'Ready to film']
}

function List({ openOne, notify, go }) {
  const [list, setList] = useState(null)
  const [views, setViews] = useState({})
  const [q, setQ] = useState('')
  const [genre, setGenre] = useState('gym')
  const [making, setMaking] = useState(false)
  const refresh = () =>
    api()
      .list()
      .then((l) => {
        setList(l)
        // the ones not filmed yet: read each one's state for its status
        Promise.all(l.filter((x) => !x.finished).map((x) => api().get(x.id).then((v) => [x.id, v], () => [x.id, null]))).then((pairs) => setViews(Object.fromEntries(pairs)))
      })
  useEffect(() => {
    refresh()
  }, [])
  // making one is its own button: the genre chips only pick
  async function create() {
    setMaking(true)
    try {
      openOne((await api().create({ genre })).id)
    } catch (err) {
      notify(err.message)
    } finally {
      setMaking(false)
    }
  }
  const g = GENRES.find((x) => x[0] === genre)
  const shown = (list || []).filter((x) => !q.trim() || `${x.name} ${x.animal}`.toLowerCase().includes(q.trim().toLowerCase()))
  return (
    <div className="animalcam flow-page">
      <Stage compact effect="film" art="animalcam" title="Animal Cam" kicker="Animal videos that look filmed on a phone" back={go && { label: 'Workflows', onClick: () => go('workflows') }}>
        <ToolFlow {...FLOW} />
      </Stage>
      <ToolShelf label="Your animal cams" sub="Open one to carry on where you left it." count={shown.length} q={q} setQ={setQ} empty="None yet. Start one below.">
        {shown.map((x) => (
          <ShelfTile
            key={x.id}
            onOpen={() => openOne(x.id)}
            media={x.cover ? <img src={fileUrl(x.cover)} alt="" /> : <span className="shelf-empty-art">{SPECIES.find(([k]) => k === x.species)?.[1]}</span>}
            status={statusOf(x, views[x.id])}
            name={x.name}
            meta={[x.animal, GENRES.find((k) => k[0] === x.genre)?.[1], when(x.updatedAt)].filter(Boolean)}
            del={<TileDelete name={x.name} notify={notify} onDelete={async () => (await api().remove(x.id), refresh())} />}
          />
        ))}
      </ToolShelf>
      <Group id="ac-new" title="New animal cam" sub="Pick a genre. It only picks: nothing is made until you start it." className="ac-new">
        <StartChips chips={GENRES.map(([k, label]) => [k, label])} value={genre} onChange={setGenre} />
        <div className="ac-new-go">
          <p className="small dim">
            <b className="ac-new-genre">{g[1]}:</b> {g[2]} The genre fills in the place and the sound where they’re empty. Make it look like a stranger filmed it on a phone, not like a movie: one handheld take at real speed, real sounds, and someone nearby who doesn’t care.
          </p>
          <button className="btn btn-primary" disabled={making} onClick={create}>
            {making ? 'Starting…' : 'Start this animal cam'}
          </button>
        </div>
      </Group>
    </div>
  )
}

// A text field that saves when it loses focus (only when it changed).
function Field({ label, value, onSave, rows = 0, placeholder = '', hint = null, type = 'text', wide = false }) {
  const v = value ?? ''
  const k = `${label}:${v}`
  const props = { defaultValue: v, placeholder, onBlur: (e) => e.target.value !== String(v) && onSave(type === 'number' ? (e.target.value === '' ? null : Number(e.target.value)) : e.target.value) }
  return (
    <label className={`ac-field ${wide ? 'wide' : ''}`}>
      <span className="mono small dim">{label}</span>
      {rows ? <textarea key={k} rows={rows} {...props} /> : <input key={k} type={type} step={type === 'number' ? 0.1 : undefined} {...props} />}
      {hint && <span className="small dim">{hint}</span>}
    </label>
  )
}
function Choice({ items, value, onPick, disabled }) {
  return (
    <div className="kf-joins ac-choices" role="radiogroup">
      {items.map(([k, label, about]) => (
        <button key={k} className={`kf-join ${value === k ? 'on' : ''}`} disabled={disabled} onClick={() => k !== value && onPick(k)} aria-pressed={value === k}>
          <strong>{label}</strong>
          {about && <span className="small dim">{about}</span>}
        </button>
      ))}
    </div>
  )
}
function Pills({ items, value, onPick, disabled }) {
  return (
    <div className="mv-shape ac-pills">
      {items.map(([k, label]) => (
        <button key={k} className={`mv-shape-btn ${value === k ? 'on' : ''}`} disabled={disabled} onClick={() => k !== value && onPick(k)} aria-pressed={value === k}>
          <span className="mono small">{label}</span>
        </button>
      ))}
    </div>
  )
}

// The four parts under More, filled in from the genre: [STEPS index, panel, one line of what's set now]
const MORE = [
  [2, 'Filmer', (v) => [DISTANCES.find((d) => d[0] === v.filmer.distance)?.[1], MOVES.find((m) => m[0] === v.filmer.move)?.[1]].filter(Boolean).map((x) => (window.yyZh ? window.yyZh(x) : x)).join('，')],
  [3, 'Scene', (v) => [v.scene.place, v.scene.bystander].filter(Boolean).join('，')],
  [4, 'Action', (v) => `${v.beatTimes.filter((b) => (v.beats[b.key] || '').trim()).length} of ${v.beatTimes.length} timed beats written`],
  [5, 'Sound', (v) => [v.sound.hook, v.sound.animal, v.sound.random].filter(Boolean).join(', ')]
]

function Wizard({ id, back, notify, jobs: live = {}, openEdit, characters = [] }) {
  const { v, busy, run } = useItem({ id, notify, get: api().get, isIt: (r) => !!r?.animal && !!r.beatTimes, busyOf: (x) => x.state.busy || x.sheets.some((s) => !DONE.includes(s.status)), every: 4000 })
  const [moreOpen, setMoreOpen] = useState(false)
  const [part, setPart] = useState(null) // the open part under More (a STEPS index)
  const [takes, setTakes] = useState(1)
  if (!v) return <div className="animalcam flow-page"><p className="dim">Loading…</p></div>
  const save = (patch) => run('save', () => api().save(id, patch))
  const part_ = (k) => (patch) => save({ [k]: patch })
  const missesAt = (i) => v.check.items.filter((x) => !x.ok && x.step === i).length
  // Go to the part that controls a miss: one of the three steps, or open it under More
  const go = (i) => {
    const under = MORE.some(([k]) => k === i)
    if (under) {
      setMoreOpen(true)
      setPart(i)
    }
    requestAnimationFrame(() => document.querySelector(under ? `.ac-part-${i}` : `.ac-s${i}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }
  const s = v.state
  const misses = v.check.items.filter((x) => !x.ok)
  const genre = GENRES.find((g) => g[0] === v.genre)?.[1]
  const hunt = (anyway = false) =>
    run('hunt', async () => {
      const spend = await askFilm({ seconds: Array(takes).fill(v.seconds), what: takes > 1 ? '备选' : '视频' })
      if (spend) await track(api().hunt(id, { previews: takes, anyway, spend }), { open: { page: 'animalcam', id }, what: 'video', name: v.name })
    })
  const action = { label: s.busy ? '正在拍…' : s.previews ? '再拍一次' : '开始拍', disabled: !!busy || s.busy || !!misses.length, onClick: () => hunt() }
  const toFix = [...new Set(misses.map((x) => STEPS[x.step]?.[0]))].filter(Boolean)
  const facts = [
    ['时长', `${v.seconds} 秒，竖屏`],
    ['拍', takes > 1 ? `${takes} 条，挑一条` : '1 条'],
    ['待补', misses.length ? `${misses.length} 处` : '没有']
  ]
  const props = { v, id, save, part: part_, run, busy, notify, live, go, characters, openEdit, takes, setTakes, hunt }
  const look = s.clip ? { src: media(s.clip.url), video: true } : v.animal.sheet ? { src: fileUrl(v.animal.sheet) } : v.animal.photo ? { src: fileUrl(v.animal.photo) } : {}

  return (
    <div className="animalcam create-v2 flow-page">
      <Stage compact effect="film" art="animalcam" help="animalcam-project" title={v.name} kicker={`Animal Cam · ${genre} · ${v.seconds} 秒`} back={{ label: 'Animal Cam', onClick: back }}>
      </Stage>

      <div className="ac-top">
        <label className="ac-top-name">
          <span className="mono small dim">Name</span>
          <input className="ac-name" key={`name:${v.name}`} defaultValue={v.name} aria-label="Name" onBlur={(e) => e.target.value !== v.name && save({ name: e.target.value })} />
        </label>
        <span className="mono small dim ac-top-facts">
          {v.animal.name || 'Your animal'} · {genre} · {v.seconds} 秒 · 9:16
        </span>
        <div className="mv-progress">
          <span className="mv-progress-n">
            {v.check.items.length - v.check.misses}
            <span className="dim">/{v.check.items.length}</span>
          </span>
          <span className="small dim">项已符合</span>
          <span className="mv-meter">
            <span style={{ width: `${(100 * (v.check.items.length - v.check.misses)) / Math.max(1, v.check.items.length)}%` }} />
          </span>
        </div>
      </div>

      <div className="create-layout">
        <div className="create-steps">
          <Step n={1} title="你的动物" sub="它是谁，多大，穿什么。" className="ac-s0" done={v.animal.sheet ? 'Sheet ready' : v.animal.characterId ? 'Character picked' : false} right={missesAt(0) > 0 && <span className="ac-step-miss">{missesAt(0)}</span>}>
            <Animal {...props} />
          </Step>
          <Step n={2} title="想法" sub="The idea in one line, the genre and how long." className="ac-s1" right={missesAt(1) > 0 && <span className="ac-step-miss">{missesAt(1)}</span>}>
            <Idea {...props} />
          </Step>
          <Step n={3} title="检查和拍摄" sub="补齐下面几处，拍出来才像真的。" className="ac-s6">
            <Film {...props} />
          </Step>

          <details className="pk-fold ac-more" open={moreOpen} onToggle={(e) => setMoreOpen(e.target.open)}>
            <summary>
              <b>More</b> <span className="dim">· filled in from the genre. Open any to change it.</span>
              {MORE.reduce((n, [k]) => n + missesAt(k), 0) > 0 && <span className="ac-step-miss">{MORE.reduce((n, [k]) => n + missesAt(k), 0)}</span>}
            </summary>
            <div className="pk-fold-body">
              {MORE.map(([k, name, line]) => {
                const Panel = { Filmer, Scene, Action, Sound }[name]
                const isOpen = part === k
                return (
                  <section key={k} className={`ac-part ac-part-${k} ${isOpen ? 'on' : ''}`}>
                    <button className="ac-part-head" aria-expanded={isOpen} onClick={() => setPart(isOpen ? null : k)}>
                      <b>{STEPS[k][0]}</b>
                      <span className="small dim ac-part-line">{line(v) || STEPS[k][1]}</span>
                      {missesAt(k) > 0 && <span className="ac-step-miss" title={`还差 ${missesAt(k)} 项`}>{missesAt(k)}</span>}
                    </button>
                    {isOpen && (
                      <div className="ac-part-body">
                        <p className="small dim">{STEPS[k][1]}.</p>
                        <Panel {...props} />
                      </div>
                    )}
                  </section>
                )
              })}
            </div>
          </details>
        </div>

        <Summary label="Your clip" kind="9:16" frame={<SummaryFrame aspect="9:16" src={look.src} video={look.video} tag={s.clip ? (s.fresh ? 'Finished' : 'Changed since') : null} empty="No take yet" />} facts={facts} action={action} note={misses.length ? `还要补：${toFix.map((x) => (window.yyZh ? window.yyZh(x) : x)).join('、')}` : null} />
      </div>
      <SummaryDock facts={facts} action={action} />
    </div>
  )
}

// ---------- 1. Your animal ----------
function Animal({ v, id, save, part, run, busy, notify, characters }) {
  const a = v.animal
  const set = part('animal')
  const [model, setModel] = useState('')
  const all = usePainters()
  const options = all?.filter((f) => !a.photo || f.edit)
  const chosen = options?.find((f) => f.id === model) || options?.[0]
  const make = () =>
    run('make', async () => {
      const spend = await askTool({ title: '画两张参考图？', model: chosen.label, points: chosen.points ? chosen.points * 2 : null })
      if (spend) await api().makeSheet(id, { model: chosen.id, count: 2, spend })
    })
  const lookable = characters.filter((c) => c.picture)
  const sheetFiles = (v.sheets || []).flatMap((s) => s.files.map((f) => ({ f, set: s })))
  return (
    <div className="ac-step-body">
      <div className="ac-grid2">
        <Field label="Its name" value={a.name} placeholder="小黑" onSave={(name) => set({ name })} />
        <label className="ac-field">
          <span className="mono small dim">Or use a character</span>
          <select value={a.characterId || ''} onChange={(e) => set({ characterId: e.target.value || null })}>
            <option value="">None: use a reference sheet</option>
            {lookable.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <Pills items={SPECIES} value={a.species} onPick={(species) => set({ species })} disabled={!!busy} />

      <div className="ac-sheet">
        <div className="ac-sheet-now">
          <span className="mono small dim">Reference sheet</span>
          {a.sheet ? <img src={fileUrl(a.sheet)} alt="The reference sheet" /> : <span className="ac-empty small dim">No sheet yet. A sheet with the face, the front with its outfit and the back keeps it the same in every frame.</span>}
          <div className="ac-row">
            <button className="link-btn mono small" onClick={async () => {
              const [f] = await pick('picture')
              if (f) run('sheet', () => api().setSheet(id, f))
            }}>
              Use a sheet I have
            </button>
            {a.sheet && (
              <button className="link-btn mono small" disabled={!!busy} onClick={() => run('character', () => api().saveCharacter(id)).then((r) => r && notify(`${r.name || r.animal?.name || '它'}已存进角色。`, 'info'))}>
                Save as a character
              </button>
            )}
          </div>
        </div>
        <div className="ac-sheet-make">
          <span className="mono small dim">Make one here</span>
          <div className="ac-row">
            {a.photo ? <img className="ac-photo" src={fileUrl(a.photo)} alt="Your animal’s photo" /> : null}
            <button className="btn btn-small" onClick={async () => {
              const [f] = await pick('picture')
              if (f) run('photo', () => api().setPhoto(id, f))
            }}>
              {a.photo ? 'Another photo' : 'A photo of your pet'}
            </button>
            {a.photo && (
              <button className="link-btn mono small" onClick={() => run('photo', () => api().setPhoto(id, null))}>
                Use words instead
              </button>
            )}
          </div>
          {!a.photo && <Field label="Or describe it" value={a.describe} rows={2} placeholder="A grey British Shorthair with copper eyes" onSave={(describe) => set({ describe })} />}
          <label className="ac-field">
            <span className="mono small dim">Picture model</span>
            <PainterSelect list={options} value={chosen?.id} edit={!!a.photo} onChange={setModel} />
          </label>
          <button className="btn btn-small btn-primary" disabled={!!busy || !chosen || (!a.photo && !a.describe)} onClick={make}>
            {busy === 'make' ? 'Starting…' : 'Make two sheets'}
          </button>
        </div>
      </div>
      {(v.sheets || []).some((s) => !DONE.includes(s.status)) && <p className="small dim">Making sheets…</p>}
      {(v.sheets || []).filter((s) => s.error).slice(-1).map((s) => <p key={s.id} className="small pink">{s.error}</p>)}
      {sheetFiles.length > 0 && (
        <div className="ac-sheets">
          {sheetFiles.map(({ f, set: s }) => (
            <button key={f} className="ac-sheet-pick" onClick={() => run('sheet', () => api().setSheet(id, f))} title={`${s.family}，用这张`}>
              <img src={fileUrl(f)} alt="" />
              <span className="mono small">Use this</span>
            </button>
          ))}
        </div>
      )}

      <div className="ac-grid2">
        <Field label="Everything it wears (comma between items)" value={a.outfit.join('，')} placeholder="a straw hat, red suspenders, printed shorts" hint="Every item goes on the sheet too: anything not on the sheet drifts." onSave={(t) => set({ outfit: t.split(/[,，、]/).map((x) => x.trim()).filter(Boolean) })} />
        <Field label={`真实大小，${a.species === 'parrot' || a.species === 'duck' ? '站高' : '肩高'}（厘米）`} type="number" value={a.cm ?? ''} placeholder={SIZE[a.species] ? String(SIZE[a.species]) : ''} hint={SIZE[a.species] ? `不填就按 ${SIZE[a.species]} 厘米。` : 'Give its real size.'} onSave={(cm) => set({ cm })} />
      </div>
      <span className="mono small dim">In this scene it is</span>
      <Pills items={STATES} value={a.state} onPick={(state) => set({ state })} disabled={!!busy} />
    </div>
  )
}

// ---------- 2. The idea ----------
function Idea({ v, id, save, run, busy }) {
  const [ideas, setIdeas] = useState([])
  return (
    <div className="ac-step-body">
      <Field label="The idea, in one line" value={v.idea} rows={2} placeholder="My cat does one heavy rep on a leg press" wide onSave={(idea) => save({ idea })} />
      <div className="ac-row">
        <button className="btn btn-small" disabled={!!busy} onClick={async () => {
          const r = await run('ideas', () => api().ideas(id))
          if (Array.isArray(r)) setIdeas(r)
        }}>
          {busy === 'ideas' ? 'Thinking…' : 'Spark some ideas'}
        </button>
        <span className="small dim">The prompt writer in Settings suggests a few for this genre.</span>
      </div>
      {ideas.length > 0 && (
        <div className="ac-ideas">
          {ideas.map((x) => (
            <button key={x} className="ac-idea" onClick={() => (save({ idea: x }), setIdeas([]))}>
              {x}
            </button>
          ))}
        </div>
      )}
      <span className="mono small dim">Genre (fills in the place and sound where they’re empty)</span>
      <Choice items={GENRES} value={v.genre} onPick={(genre) => save({ genre })} disabled={!!busy} />
      <span className="mono small dim">Length</span>
      <Pills items={[[5, '5 秒'], [10, '10 秒'], [15, '15 秒']]} value={v.seconds} onPick={(seconds) => save({ seconds })} disabled={!!busy} />
    </div>
  )
}

// ---------- 3. Who’s filming ----------
function Filmer({ v, part, busy }) {
  const f = v.filmer
  const set = part('filmer')
  return (
    <div className="ac-step-body">
      <p className="small dim">Someone you never see is holding the phone. Decide who they are before anything happens.</p>
      <Choice items={DISTANCES} value={f.distance} onPick={(distance) => set({ distance })} disabled={!!busy} />
      <div className="ac-grid2">
        <Field label="Where the filmer stands" value={f.side} placeholder="on the machine’s right side" onSave={(side) => set({ side })} />
        <label className="ac-field">
          <span className="mono small dim">Which way the animal faces</span>
          <Pills items={[['frame left', 'Frame left'], ['frame right', 'Frame right'], ['the camera', 'The camera']]} value={f.facing} onPick={(facing) => set({ facing })} disabled={!!busy} />
        </label>
      </div>
      <span className="mono small dim">One special camera move, only with a reason in the scene</span>
      <Choice items={MOVES} value={f.move} onPick={(move) => set({ move })} disabled={!!busy} />
      {f.move !== 'none' && (
        <div className="ac-grid2">
          <Field label="What causes it" value={f.trigger} placeholder="a gym bag drops off the bench with a crash" onSave={(trigger) => set({ trigger })} />
          <Field label="At (seconds)" type="number" value={f.at ?? ''} placeholder={String(Math.round(v.seconds / 2))} onSave={(at) => set({ at })} />
        </div>
      )}
    </div>
  )
}

// ---------- 4. Place and people ----------
function Scene({ v, part, busy }) {
  const s = v.scene
  const set = part('scene')
  const extras = s.extras
  const setExtra = (i, patch) => set({ extras: extras.map((x, k) => (k === i ? { ...x, ...patch } : x)) })
  return (
    <div className="ac-step-body">
      <div className="ac-grid2">
        <Field label="The place" value={s.place} onSave={(place) => set({ place })} />
        <Field label="The floor" value={s.floor} onSave={(floor) => set({ floor })} />
        <Field label="The light" value={s.light} onSave={(light) => set({ light })} />
        <Field label="Time of day" value={s.time} onSave={(time) => set({ time })} />
      </div>
      <Field label="Size anchor: the animal against something in the shot" value={s.anchor} wide placeholder="the foot plate is wider than his whole body" hint="Without it the animal slowly grows or shrinks." onSave={(anchor) => set({ anchor })} />
      <span className="mono small dim">The people in the background: one task each, on one named thing (up to 3)</span>
      {extras.map((x, i) => (
        <div key={i} className="ac-extra">
          <Field label="Who" value={x.who} placeholder="a man in a grey T-shirt" onSave={(who) => setExtra(i, { who })} />
          <Field label="One task" value={x.task} placeholder="walks with both hands on the side rails" onSave={(task) => setExtra(i, { task })} />
          <Field label="On what" value={x.thing} placeholder="a treadmill" onSave={(thing) => setExtra(i, { thing })} />
          <button className="kf-pic-x ac-extra-x" onClick={() => set({ extras: extras.filter((_, k) => k !== i) })} aria-label={`去掉第 ${i + 1} 个人`}>
            ×
          </button>
        </div>
      ))}
      {extras.length < 3 && (
        <button className="link-btn mono small" disabled={!!busy} onClick={() => set({ extras: [...extras, { who: '', task: '', thing: '' }] })}>
          + A person in the background
        </button>
      )}
      <Field label="Someone who doesn’t care" value={s.bystander} wide placeholder="A woman by the water cooler keeps her eyes on her phone the whole time" hint="Every real clip has one." onSave={(bystander) => set({ bystander })} />
      <div className="ac-grid2">
        <Field label="Someone who notices late (optional)" value={s.reactor} placeholder="the woman at the rack freezes mid-curl, eyebrows up" onSave={(reactor) => set({ reactor })} />
        <Field label="At (seconds)" type="number" value={s.reactAt ?? ''} onSave={(reactAt) => set({ reactAt })} />
      </div>
    </div>
  )
}

// ---------- 5. What happens ----------
function Action({ v, id, part, run, busy }) {
  const a = v.action
  const set = part('action')
  const setBeat = part('beats')
  const feet = { parrot: 'feet', horse: 'hooves', pig: 'trotters', goat: 'hooves', duck: 'webbed feet' }[v.animal.species] || 'paws'
  return (
    <div className="ac-step-body">
      <Field label="What happens" value={a.what} rows={2} wide placeholder="one heavy rep on a 45-degree leg press" onSave={(what) => set({ what })} />
      <div className="ac-grid2">
        <Field label="The equipment and its parts" value={a.equipment} placeholder="a 45-degree leg press, two plates a side" onSave={(equipment) => set({ equipment })} />
        <Field label={`它的${FEET[feet]}放在哪`} value={a.paws} placeholder="hind paws flat on the foot plate, forepaws on the side handles" hint="写它按、推、钩，别写“抓住”，否则会长出手指。" onSave={(paws) => set({ paws })} />
        <Field label="What the object does back" value={a.object} placeholder="the sled slides down its rails, the cushion dips" onSave={(object) => set({ object })} />
        <label className="ac-field">
          <span className="mono small dim">How heavy for it</span>
          <Pills items={LOADS} value={a.load} onPick={(load) => set({ load })} disabled={!!busy} />
        </label>
      </div>
      <div className="ac-row">
        <button className="btn btn-small btn-primary" disabled={!!busy} onClick={() => run('beats', () => api().draftBeats(id, { overwrite: false }))}>
          {busy === 'beats' ? 'Writing…' : 'Draft the beats'}
        </button>
        <button className="link-btn mono small" disabled={!!busy} onClick={() => run('beats', () => api().draftBeats(id, { overwrite: true }))}>
          Rewrite them all
        </button>
        <span className="small dim">文字模型会按你前面填的内容把空着的节拍写好。只写看得见、听得见的，别写“没有什么”，写到的东西都可能出现在画面里。</span>
      </div>
      <div className="ac-beats">
        {v.beatTimes.map((b) => (
          <div key={b.key} className="ac-beat">
            <div className="ac-beat-head">
              <strong>{{ hook: 'Hook', build: 'Build', progress: 'Progress', check: 'Check', payoff: 'Payoff', ending: 'Ending' }[b.key]}</strong>
              <span className="mono small dim">
                {b.from.toFixed(1)}–{b.to.toFixed(1)} s
              </span>
            </div>
            {b.key === 'check' ? (
              <p className="small dim">IV Studio repeats the outfit, the size anchor and which way it faces here. Add anything else that must stay the same.</p>
            ) : null}
            <textarea rows={3} key={`${b.key}:${v.beats[b.key] || ''}`} defaultValue={v.beats[b.key] || ''} placeholder={BEAT_HINT[b.key]} onBlur={(e) => e.target.value !== (v.beats[b.key] || '') && setBeat({ [b.key]: e.target.value })} />
          </div>
        ))}
      </div>
    </div>
  )
}
const FEET = { paws: '爪子', feet: '脚', hooves: '蹄子', trotters: '蹄子', 'webbed feet': '脚蹼' }
const BEAT_HINT = {
  hook: 'A striking action with a sharp real sound, and where it’s looking.',
  build: 'Exact mechanics: where each paw is, what it presses, the effort starting.',
  progress: 'What the object or surface does back.',
  check: 'Optional: anything else that must stay the same.',
  payoff: 'The strongest moment, at normal speed.',
  ending: 'A lingering look, a late reaction, something still wobbling.'
}

// ---------- 6. Sound ----------
function Sound({ v, part, busy }) {
  const s = v.sound
  const set = part('sound')
  const pitch = PITCH[v.animal.species]
  return (
    <div className="ac-step-body">
      <p className="small dim">片子里只会有这里列出的声音，没有配乐。</p>
      <div className="ac-grid2">
        <Field label="Hook sound (first 1.5 s)" value={s.hook} placeholder="a sharp metallic clack" onSave={(hook) => set({ hook })} />
        <Field label="At (seconds)" type="number" value={s.hookAt ?? ''} onSave={(hookAt) => set({ hookAt })} />
        <Field label="The place’s room tone" value={s.room} onSave={(room) => set({ room })} />
        <span />
        <Field label="Its sound, with kind and pitch" value={s.animal} placeholder={pitch || 'a short low grunt'} hint="The payoff opens its mouth as this peaks." onSave={(animal) => set({ animal })} />
        <Field label="Peaks at (seconds)" type="number" value={s.animalAt ?? ''} onSave={(animalAt) => set({ animalAt })} />
        <Field label="One random real sound" value={s.random} placeholder="a distant phone chime" hint="No story purpose. Everyone ignores it." onSave={(random) => set({ random })} />
        <Field label="At (seconds)" type="number" value={s.randomAt ?? ''} onSave={(randomAt) => set({ randomAt })} />
      </div>
      {pitch && !s.animal && (
        <button className="link-btn mono small" onClick={() => set({ animal: pitch })}>
          Use “{pitch}”
        </button>
      )}
      <Field label="Other sounds (one per line): footsteps, the equipment, the floor" value={s.more.join('\n')} rows={3} wide onSave={(t) => set({ more: t.split('\n').map((x) => x.trim()).filter(Boolean) })} />
      <label className="kf-check">
        <input type="checkbox" checked={s.breathing} disabled={!!busy} onChange={() => set({ breathing: !s.breathing })} />
        The filmer’s quiet breathing and the phone being handled
      </label>
    </div>
  )
}

// ---------- 7. Check and film ----------
function Film({ v, id, save, run, busy, notify, live, go, openEdit, takes: count, setTakes, hunt }) {
  const [showPrompt, setShowPrompt] = useState(false)
  const [picked, setPicked] = useState(1)
  const [broke, setBroke] = useState(null)
  const s = v.state
  const pj = s.previews && (live[s.previews.id] || s.previews)
  const fj = s.finish && (live[s.finish.id] || s.finish)
  const takes = pj?.outputs?.filter((o) => o.kind === 'preview') || []
  const misses = v.check.items.filter((x) => !x.ok)
  async function assemble() {
    const r = await run('assemble', () => api().assemble(id))
    if (!r) return
    notify(`已放进剪辑：${r.seconds.toFixed(1)} 秒，竖屏。`, 'info')
    openEdit?.(r.editId)
  }
  return (
    <div className="ac-step-body">
      <ul className="ac-checklist">
        {misses.map((x) => (
          <li key={x.key} className="miss">
            <span className="ac-tick" aria-hidden="true">!</span>
            <span>
              {x.label}
              <br />
                  <span className="small dim">{x.why} </span>
                  <button className="link-btn mono small" onClick={() => go(x.step)}>
                    去改
                  </button>
            </span>
          </li>
        ))}
      </ul>
      <details className="pk-fold ac-passed">
        <summary>
          <b>{misses.length ? '已经符合的' : '全部符合，可以拍了'}</b> <span className="dim">{v.check.items.length - misses.length} 项</span>
        </summary>
        <ul className="ac-checklist">
          {v.check.items.filter((x) => x.ok).map((x) => (
            <li key={x.key} className="ok">
              <span className="ac-tick" aria-hidden="true">✓</span>
              <span>{x.label}</span>
            </li>
          ))}
        </ul>
      </details>
      <button className="link-btn mono small" onClick={() => setShowPrompt(!showPrompt)}>
        {showPrompt ? '收起提示词' : '看完整提示词'}
      </button>
      {showPrompt && <pre className="ac-prompt">{v.check.prompt || 'The prompt needs your animal first (step 1).'}</pre>}
      <label className="kf-check">
        <input type="checkbox" checked={v.phone} disabled={!!busy} onChange={() => save({ phone: !v.phone })} />
        Phone finish: the edit gets a 1080×1920 file with a phone-like bit rate and a faint grain
      </label>
      <div className="ac-row">
        <span className="small dim">一次拍</span>
        <Segments label="一次拍几条" items={[1, 2, 3, 4].map((n) => [n, `${n} 条`])} value={count} disabled={!!busy || s.busy} onPick={setTakes} />
        <span className="small dim">每条都单独扣积分，多拍几条挑最真的。</span>
      </div>
      <div className="ac-row">
        <button className="btn" disabled={!!busy || s.busy || !!misses.length} onClick={() => hunt()}>
          {s.busy ? '正在拍…' : s.previews ? '再拍一次' : '开始拍'}
        </button>
        {misses.length > 0 && (
          <button className="link-btn mono small" disabled={!!busy || s.busy} onClick={() => hunt(true)}>
            Film it anyway ({misses.length} to fix)
          </button>
        )}
        {s.changed && <span className="small pink">Changed since these takes.</span>}
      </div>
      <Progress job={pj} />
      <Progress job={fj} />
      {pj?.status === 'error' && <Failure job={pj} notify={notify} />}
      {fj?.status === 'error' && <Failure job={fj} notify={notify} />}
      {takes.length > 0 && !s.fresh && (
        <div className="mv-takes">
          <span className="mono small dim">像陌生人刷到一样看一遍，挑最像真的那条。</span>
          <div className={`candidates n${takes.length} ac-takes`}>
            {takes.map((o) => (
              <figure key={o.candidate} className={`candidate ${picked === o.candidate ? 'on' : ''}`} onClick={() => setPicked(o.candidate)}>
                <video src={media(o.url)} controls loop preload="metadata" />
                <figcaption>
                  <span className="mono">#{o.candidate}</span>
                  <span className="mono small">{picked === o.candidate ? 'Picked' : 'Pick'}</span>
                </figcaption>
              </figure>
            ))}
          </div>
          <button className="btn btn-primary" disabled={!!busy || (fj && !DONE.includes(fj.status))} onClick={() => run('finish', () => track(api().finish(id, { candidate: picked }), { open: { page: 'animalcam', id }, what: 'video' }))}>
            {`就用第 ${picked} 条`}
          </button>
        </div>
      )}
      {s.clip && (
        <div className="mv-final ac-final">
          <span className="mono small dim">{s.fresh ? 'Finished' : '之前拍的，设置改过了'}</span>
          <video src={media(s.clip.url)} controls preload="metadata" />
          <div className="ac-row">
            <button className="btn btn-primary" disabled={!!busy || !s.fresh} onClick={assemble}>
              {busy === 'assemble' ? 'Making the edit…' : 'Make the edit →'}
            </button>
            {v.phoneFile && (
              <button className="link-btn mono small" onClick={() => window.ivstudio.files.reveal(v.phoneFile)}>
                下载手机版
              </button>
            )}
          </div>
        </div>
      )}
      {(takes.length > 0 || s.clip) && (
        <div className="ac-broke">
          <span className="mono small dim">哪里不对？只改管它的那一项，再拍一次。</span>
          <div className="ac-ideas">
            {FIXES.map((f) => (
              <button key={f.key} className={`ac-idea ${broke === f.key ? 'on' : ''}`} onClick={() => setBroke(broke === f.key ? null : f.key)}>
                {f.label}
              </button>
            ))}
          </div>
          {broke && (() => {
            const f = FIXES.find((x) => x.key === broke)
            return (
              <p className="small">
                {f.tip}{' '}
                <button className="link-btn mono small" onClick={() => go(f.step)}>
                  Go to {STEPS[f.step][0]}
                </button>
              </p>
            )
          })()}
        </div>
      )}
    </div>
  )
}
// the same list as animalcam.js FIXES (the window doesn't import service code)
const FIXES = [
  { key: 'identity', label: 'It doesn’t look like my animal', step: 0, tip: 'Use a clearer reference sheet: the face close-up, the front with the outfit and the back, studio lit.' },
  { key: 'size', label: 'It grew or shrank', step: 3, tip: 'Make the size anchor more concrete: something next to it in every beat, like the foot plate or a person’s shin.' },
  { key: 'outfit', label: 'The outfit changed or vanished', step: 0, tip: 'Put every item it wears on the sheet and in the outfit list; IV Studio repeats them in the check beat.' },
  { key: 'fingers', label: 'It has fingers or holds things like a hand', step: 4, tip: 'Rewrite the contact as pads pressing, hooking or pushing; heavy things take both paws.' },
  { key: 'slow', label: 'It went into slow motion', step: 4, tip: 'Take out anything slow or dramatic from the beats; the payoff happens at normal speed.' },
  { key: 'sound', label: 'Music or made-up sounds', step: 5, tip: 'Keep the sound list short and concrete; every sound you want is listed, and the room tone fills the rest.' },
  { key: 'mouth', label: 'Its mouth doesn’t match its sound', step: 5, tip: 'Give the sound a time inside the payoff beat and a clear pitch.' },
  { key: 'camera', label: 'The camera moved like a film camera', step: 2, tip: 'Use no special move, or give the one move a trigger in the scene.' },
  { key: 'extras', label: 'The people in the background do too much', step: 3, tip: 'One task each on one named thing, and fewer of them.' },
  { key: 'cut', label: 'It cut to another shot', step: 4, tip: 'Shorten the beats so each is one visible action; the prompt keeps it one continuous take.' }
]
