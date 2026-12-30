import { useMemo, useEffect, useRef, useState } from 'react'
import { useAgentDone } from '../agentFollow'
import { media, poster } from '../media'
import Stage from './Stage'
import QuickBar from './AudioQuick'
import TileDelete from './TileDelete'
import { deleteMany, SelectBar, SelectButton, selectProps, Tick, useMultiSelect } from './MultiSelect'
import Loading from './Loading'
import { dayGroup, groupBy, WHEN, inWhen, Chips, Near, useMore, Groups } from './ShelfKit'
import { CoverPicker } from './PosterRails'
import { fileUrl } from './edit/model'
import { FiltersButton, Group, StartChips, StatusPill, renderWords, usePages } from './PageKit'
import { isRunning, watchRenders } from '../renders'

// Shots (all-pages redesign, docs/iv-studio-all-pages-redesign in the IVAI workspace): grouped by what each shot needs
// from you. Pick a take shows the newest run's takes side by side with one button; Rendering says how far each one
// is; Finals tonight are the ones on the overnight list; Finished keeps the days. Show chips use the five status words,
// with counts; When, Kind, Who and Shape sit in one Filters button. Tiles load their video only near the screen, and
// more arrive as you scroll, so a long history opens at once.

export { groupBy }
export const whenGroup = dayGroup

const when = (at) => new Date(at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
const MODES = [
  ['text', 'Text'],
  ['reference', 'References'],
  ['frames', 'Frames'],
  ['continue', 'Continue']
]
// what went in, in the words of "New shot from"
const MODE_IN = { text: 'Words', reference: 'Pictures of who and where', frames: 'A picture', continue: 'A video' }
const ENGINE = { seedance: 'Seedance 2.5', happywan: 'HappyWan', kling45: 'Kling 4.5', relay: '模型服务' }
const madeOn = (p) => ENGINE[p.engine] || '旧版镜头'
const SORTS = [
  ['new', 'Newest'],
  ['old', 'Oldest'],
  ['name', 'Name'],
  ['runs', 'Most runs']
]
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
// one take is the video itself; there is something to pick only between several
const finished = (p) => p.finals > 0 || p.previews === 1
const outWords = (p) => (p.finals > 0 ? (p.finals === 1 ? 'A final' : `${p.finals} finals`) : p.previews ? (p.previews === 1 ? '一段视频' : plural(p.previews, 'take')) : 'Nothing yet')
const madeWith = (p) => [madeOn(p), plural(p.jobCount, 'run'), when(p.updatedAt)].join(' · ')


// waiting for a pick first, then rendering, then the rest; newest first within each (the Dashboard's Waiting for you
// and the order inside each group)
export const shotRank = (p) => (p.previews && !finished(p) && !p.running ? 0 : p.running ? 1 : 2)
// which group a shot sits in
const statusOf = (p) => (p.running ? 'run' : finished(p) ? 'done' : p.previews ? 'pick' : 'empty')
const GROUPS = [
  ['pick', 'Pick a take', '拍了好几条，打开挑一条最好的。'],
  ['run', 'Rendering', 'Running now. You can close this page.'],
  ['done', 'Finished', 'Open one to watch it, try again from the same settings, or put it in an edit.'],
  ['empty', 'Nothing to pick', 'These runs stopped or never started. Open one to try again.']
]

// ms: Select mode (MultiSelect.jsx): the tile is a checkbox then
function ShotTile({ p, status, onOpen, onDelete, onCover, ms }) {
  const ref = useRef(null)
  const key = `project:${p.id}`
  const pill = status === 'done' ? (p.finals < 2 ? 'Finished' : `${p.finals} finals`) : status === 'empty' ? 'No take yet' : null
  return (
    <div className="tile-wrap shelf-item" data-thing={`shot:${p.id}`}>
      <button className="shelf-tile pk-shot" onClick={onOpen} onMouseEnter={() => ref.current?.play?.().catch(() => {})} onMouseLeave={() => ref.current && (ref.current.pause(), (ref.current.currentTime = 0.3))} {...selectProps(ms, key, p.name)}>
        <Tick ms={ms} on={ms.has(key)} />
        <span className="shelf-media">
          {p.coverPicture ? (
            <img src={fileUrl(p.coverPicture)} alt="" loading="lazy" />
          ) : p.cover ? (
            <Near className="shelf-near">
              <video ref={ref} src={`${media(p.cover)}#t=0.3`} poster={poster(p.cover)} muted loop playsInline preload="metadata" />
            </Near>
          ) : (
            <span className="shelf-empty mono">No take yet</span>
          )}
          {pill && <StatusPill status={status === 'empty' ? 'next' : status}>{pill}</StatusPill>}
          {(p.aspect || p.seconds) && <span className="shelf-format mono">{[p.aspect, p.seconds && `${p.seconds} s`].filter(Boolean).join(' · ')}</span>}
          {p.cover && (
            <span className="shelf-play" aria-hidden="true">
              ▶
            </span>
          )}
        </span>
        <span className="shelf-body">
          <span className="shelf-name">{p.name}</span>
          <span className="pk-shot-io small">
            {MODE_IN[p.mode] || 'Words'} <span aria-hidden="true">→</span> {outWords(p)}
          </span>
          <span className="pk-shot-meta small">
            {madeWith(p)}
          </span>
        </span>
      </button>
      {!ms.on && onCover && (
        <button className="tile-cover mono" onClick={onCover} aria-label={`Change the cover of ${p.name}`} title="Change its cover">
          Cover
        </button>
      )}
      {!ms.on && onDelete}
    </div>
  )
}

// A shot waiting for a pick: its newest takes side by side and one button
function PickCard({ p, onOpen, ms }) {
  const key = `project:${p.id}`
  const takes = (p.takes || []).slice(0, 3)
  return (
    <article className={`pk-pick ${ms.has(key) ? 'picked' : ''}`} data-thing={`shot:${p.id}`}>
      {ms.on && <button className="pk-pick-select" {...selectProps(ms, key, p.name)} />}
      <Tick ms={ms} on={ms.has(key)} />
      <div className="pk-pick-head">
        <h3 className="pk-pick-name">{p.name}</h3>
        {p.previews > 1 && <StatusPill status="pick">{plural(p.previews, 'take')}</StatusPill>}
      </div>
      <div className="pk-takes" style={{ '--n': takes.length || 1 }}>
        {takes.map((t, i) => (
          <button key={t.url} className="pk-take" onClick={onOpen} tabIndex={-1} aria-label={`“${p.name}”的第 ${t.candidate || i + 1} 条备选`}>
            <Near className="shelf-near">
              <video src={`${media(t.url)}#t=0.3`} poster={poster(t.url)} muted playsInline preload="metadata" />
            </Near>
            <span className="pk-take-n mono">{t.candidate || i + 1}</span>
          </button>
        ))}
      </div>
      <div className="pk-pick-foot">
        <span className="small pk-pick-meta">
          {[`${MODE_IN[p.mode] || 'Words'} → ${p.seconds ? `${Math.round(p.seconds * 10) / 10} s` : 'takes'}`, madeOn(p), new Date(p.updatedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })].join(' · ')}
        </span>
        <button className="btn pk-pick-go" onClick={onOpen}>
          Pick a take
        </button>
      </div>
    </article>
  )
}

// The shots waiting for a pick, a page at a time so they don't push everything else off the screen
function Picks({ list, ms, openShot, filter }) {
  const [part, more] = usePages(list, 6, filter, 'shots')
  return (
    <>
      <div className="pk-picks">
        {part.map((p) => (
          <PickCard key={p.id} p={p} ms={ms} onOpen={() => openShot(p.id)} />
        ))}
      </div>
      {more}
    </>
  )
}

// A shot rendering now: how far it is (the render hub's own figures), Watch, and the tray for Stop
function RenderRow({ p, render, onOpen }) {
  const st = render?.state || {}
  const pct = st.stage === 'running' || st.stage === 'finishing' ? Math.max(0, Math.min(100, st.pct || 0)) : 0
  return (
    <article className="pk-run" data-thing={`shot:${p.id}`}>
      <span className="pk-run-media">{p.cover ? <video src={`${media(p.cover)}#t=0.3`} muted playsInline preload="metadata" /> : <span className="shelf-empty mono">Rendering</span>}</span>
      <div className="pk-run-body">
        <h3 className="pk-run-name">{p.name}</h3>
        <span className="pk-run-bar" aria-hidden="true">
          <i style={{ width: `${pct}%` }} />
        </span>
        <span className="small dim">{[render ? renderWords(st) : 'Rendering', madeOn(p)].join(' · ')}</span>
      </div>
      <div className="pk-run-acts">
        <button className="btn" onClick={onOpen}>
          Watch
        </button>
        <button className="btn" onClick={() => window.dispatchEvent(new CustomEvent('iv:open-tray'))} title="The render tray: Stop is there">
          Open the tray
        </button>
      </div>
    </article>
  )
}

export default function Library({ openShot, go, notify, characters = [] }) {
  const [projects, setProjects] = useState(null)
  const [q, setQ] = useState('')
  const [show, setShow] = useState('all')
  const [period, setPeriod] = useState('any')
  const [mode, setMode] = useState('all')
  const [who, setWho] = useState('all')
  const [shape, setShape] = useState('all')
  const [sort, setSort] = useState('new')
  const [covering, setCovering] = useState(null)

  const reload = () => window.ivstudio.projects.list().then(setProjects)
  // the assistant started, renamed or removed a shot: the list is read again
  useAgentDone(reload)
  useEffect(() => {
    reload()
  }, [])
  // renders now (the hub's), so Rendering shows how far each is and the list follows a render that finishes
  const [renders, setRenders] = useState([])
  const busy = renders.filter(isRunning).length
  useEffect(() => watchRenders((list) => setRenders(list.filter((r) => r.projectId))), [])
  useEffect(() => {
    if (projects) reload()
  }, [busy])
  const all = projects || []
  // who's in it: one of your characters, nobody, or a character that's since gone
  const whoOf = (p) => (p.character === 'none' || characters.some((c) => c.id === p.character) ? p.character : 'other')
  const now = Date.now()
  // each filter's own test, so the counts show what the other filters leave
  const tests = {
    show: (p) => show === 'all' || statusOf(p) === show,
    period: (p) => inWhen(period, p.updatedAt, now),
    mode: (p) => mode === 'all' || p.mode === mode,
    who: (p) => who === 'all' || whoOf(p) === who,
    shape: (p) => shape === 'all' || p.aspect === shape,
    q: (p) => !q.trim() || p.name.toLowerCase().includes(q.trim().toLowerCase())
  }
  const passing = (except) => all.filter((p) => Object.entries(tests).every(([k, t]) => k === except || t(p)))
  const count = (except, fn) => passing(except).filter(fn).length

  const key = `${q}|${show}|${period}|${mode}|${who}|${shape}|${sort}`
  const shown = useMemo(() => {
    const list = passing()
    if (sort === 'old') return [...list].reverse()
    if (sort === 'name') return [...list].sort((a, b) => a.name.localeCompare(b.name))
    if (sort === 'runs') return [...list].sort((a, b) => b.jobCount - a.jobCount)
    return list
  }, [projects, key])
  const byStatus = useMemo(() => GROUPS.map(([id, title, sub]) => [id, title, sub, shown.filter((p) => statusOf(p) === id)]).filter(([, , , list]) => list.length), [shown])
  const ended = byStatus.find(([id]) => id === 'done')?.[3] || []
  const days = sort === 'name' ? [['A to Z', ended]] : sort === 'runs' ? [['Most runs first', ended]] : groupBy(ended, (p) => dayGroup(p.updatedAt, now))
  const [limit, more] = useMore(ended.length, 36, key)
  // Select, then Delete (MultiSelect.jsx): Select all takes every shot the filters and search leave, in the order shown
  const order = useMemo(() => byStatus.flatMap(([, , , list]) => list.map((p) => `project:${p.id}`)), [byStatus])
  const ms = useMultiSelect(order)
  const [deleting, setDeleting] = useState(false)
  const deletePicked = async () => {
    await deleteMany(ms.keys(), { notify, onStart: () => setDeleting(true), after: () => (ms.stop(), reload()) })
    setDeleting(false)
  }

  const people = [...new Set(all.map(whoOf))]
  const shapes = [...new Set(all.map((p) => p.aspect).filter(Boolean))]
  const nameOf = (id) => (id === 'none' ? 'Nobody' : id === 'other' ? 'Someone else' : characters.find((c) => c.id === id)?.name?.split(' ')[0] || id)
  const clear = () => (setPeriod('any'), setMode('all'), setWho('all'), setShape('all'))
  const active = [period !== 'any' && WHEN.find(([w]) => w === period)[1], mode !== 'all' && MODES.find(([m]) => m === mode)?.[1], who !== 'all' && nameOf(who), shape !== 'all' && shape].filter(Boolean)
  const tile = (p, status) => (
    <ShotTile
      key={p.id}
      p={p}
      status={status}
      ms={ms}
      onOpen={() => openShot(p.id)}
      onCover={p.cover || p.coverPicture ? () => setCovering(p) : null}
      onDelete={<TileDelete name={p.name} keeps="这个镜头和它的每一条备选都会从列表里去掉，不能恢复。用在剪辑里的视频不受影响。" notify={notify} onDelete={async () => (await window.ivstudio.projects.delete(p.id), setProjects(await window.ivstudio.projects.list()))} />}
    />
  )

  return (
    <div className={`library shelf-page pk-page ${ms.on ? 'ms-picking' : ''}`}>
      <Stage compact effect="projector" art="shots" title="Shots" kicker="Every shot you've made">
        <QuickBar search label="Search shots" placeholder="Search your shots, even the words of a prompt" value={q} onChange={setQ} results=".shelf-tools" found={shown.length} noun="shot" alt={{ label: '+ New shot', onClick: () => go('create') }} />
      </Stage>
      <div className="shelf-tools pk-tools">
        <StartChips
          label="Show"
          value={show}
          onChange={setShow}
          chips={[
            ['all', 'Everything', count('show', () => true)],
            ...GROUPS.filter(([id]) => id !== 'empty').map(([id, title]) => [id, title, count('show', (p) => statusOf(p) === id), id])
          ]}
        />
        <div className="pk-bar">
          {all.length > 0 && (
            <FiltersButton id="shots" active={active} onClear={clear} shown={shown.length} total={all.length}>
              <Chips label="When" value={period} onChange={setPeriod} options={WHEN.map(([id, label]) => [id, label, id === 'any' ? undefined : count('period', (p) => inWhen(id, p.updatedAt, now))])} />
              <Chips label="Kind" value={mode} onChange={setMode} options={[['all', 'Any'], ...MODES.map(([id, label]) => [id, label, count('mode', (p) => p.mode === id)])]} />
              {people.length > 1 && <Chips label="Who" value={who} onChange={setWho} options={[['all', 'Anyone'], ...people.map((id) => [id, nameOf(id), count('who', (p) => whoOf(p) === id)])]} />}
              {shapes.length > 1 && <Chips label="Shape" value={shape} onChange={setShape} options={[['all', 'Any'], ...shapes.map((a) => [a, a, count('shape', (p) => p.aspect === a)])]} />}
            </FiltersButton>
          )}
          <label className="pk-sort">
            <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort">
              {SORTS.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <SelectButton ms={ms} disabled={!shown.length} />
        </div>
      </div>
      {projects === null && <Loading label="Loading your shots" />}
      {projects?.length === 0 && (
        <div className="shelf-blank">
          <p>Nothing yet.</p>
          <button className="btn btn-primary" onClick={() => go('create')}>
            Make your first shot
          </button>
        </div>
      )}
      {projects?.length > 0 && shown.length === 0 && (
        <p className="dim">
          No shots match.{' '}
          <button className="link-btn" onClick={() => (clear(), setQ(''), setShow('all'))}>
            Show them all
          </button>
        </p>
      )}
      {byStatus.map(([id, title, sub, list]) => (
        <Group key={id} id={`shots-${id}`} title={title} sub={sub} count={list.length} className={`pk-shots-${id}`}>
          {id === 'pick' && <Picks list={list} ms={ms} openShot={openShot} filter={`${q}|${show}|${active.join()}|${sort}`} />}
          {id === 'run' && (
            <div className="pk-runs">
              {list.map((p) => (
                <RenderRow key={p.id} p={p} render={renders.find((r) => r.projectId === p.id && isRunning(r))} onOpen={() => openShot(p.id)} />
              ))}
            </div>
          )}
          {id === 'done' && (
            <>
              <Groups groups={days} limit={limit} render={(p) => tile(p, 'done')} />
              {more}
            </>
          )}
          {id === 'empty' && <div className="shelf-grid">{list.map((p) => tile(p, id))}</div>}
        </Group>
      ))}
      <SelectBar ms={ms} matching={shown.length} shown={shown.length} onDelete={deletePicked} busy={deleting} />
      {covering && (
        <CoverPicker
          name={covering.name}
          picked={covering.coverPicked}
          current={covering.coverPicture}
          load={() => window.ivstudio.projects.coverChoices(covering.id)}
          save={(file) => window.ivstudio.projects.setCover(covering.id, file)}
          empty="No takes yet: pick a picture from this PC, or film it first."
          notify={notify}
          onSaved={reload}
          onClose={() => setCovering(null)}
        />
      )}
    </div>
  )
}
