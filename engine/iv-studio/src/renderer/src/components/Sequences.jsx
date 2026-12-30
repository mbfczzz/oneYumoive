import { useAgentDone } from '../agentFollow'
import { useEffect, useState } from 'react'
import { useFaceUrls } from '../faces'
import { fileUrl } from './edit/model'
import Stage from './Stage'
import { ToolShelf, ShelfTile, Step, Summary, SummaryDock, SummaryFrame, ToolFlow } from './FlowKit'
import TileDelete from './TileDelete'
import { track } from '../renders'
import { askFilm } from '../relayRun'
import { Cover, pick, SaveText, Segments, useItem, useOpenItem, when } from './ToolItem'
import { ask } from './Confirm'

// Sequences (src/service/sequence.js): a scene as several shots that play as one unbroken video. A shot that carries on
// opens on the last frame of the one before, so shots are filmed one after another.
const api = () => window.ivstudio.sequences
const MAX = 12
const LENGTHS = [4, 5, 6, 8, 10, 12, 15]

export default function Sequences(props) {
  const [open, setOpen] = useOpenItem('sequences', 'sequence')
  return open ? <Editor key={open} id={open} back={() => setOpen(null)} {...props} /> : <List openOne={setOpen} {...props} />
}

function List({ openOne, notify, go }) {
  const [list, setList] = useState([])
  const [q, setQ] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const load = () => api().list().then(setList, (err) => notify(err.message))
  useAgentDone(load)
  useEffect(() => {
    load()
  }, [])
  async function create(e) {
    e.preventDefault()
    setBusy(true)
    try {
      openOne((await api().create({ name })).id)
    } catch (err) {
      notify(err.message)
      setBusy(false)
    }
  }
  const shown = list.filter((x) => x.name.toLowerCase().includes(q.trim().toLowerCase()))
  return (
    <div className="sequences flow-page">
      <Stage compact effect="film" art="sequences" title="连续镜头" kicker="几个镜头接着拍，看起来是一镜到底" back={{ label: '工具', onClick: () => go('workflows') }}>
        <ToolFlow runs="paid" />
        <form className="stage-panel tool-start" onSubmit={create}>
          <input value={name} maxLength={60} placeholder="给这场戏起个名字，比如：雨夜追车" aria-label="名字" onChange={(e) => setName(e.target.value)} />
          <button className="btn btn-primary" disabled={busy}>
            新建
          </button>
        </form>
      </Stage>
      <ToolShelf label="你的连续镜头" sub="后一个镜头从前一个的最后一帧接着拍，哪一段不满意就只重拍那一段。" count={shown.length} q={q} setQ={setQ} empty="还没有。写个名字就能开始。">
        {shown.map((x) => (
          <ShelfTile key={x.id} onOpen={() => openOne(x.id)} media={<Cover file={x.video} video empty={`${x.shots} 个镜头`} />} status={x.filmed === x.shots ? ['done', '全部拍好'] : ['next', `拍好 ${x.filmed} / ${x.shots}`]} name={x.name} meta={[`${x.shots} 个镜头，${x.seconds} 秒`, x.updatedAt && when(x.updatedAt)].filter(Boolean)} del={<TileDelete name={x.name} notify={notify} onDelete={async () => (await api().delete(x.id), load())} />} />
        ))}
      </ToolShelf>
    </div>
  )
}

const slim = (s) => ({ id: s.id, prompt: s.prompt, seconds: s.seconds, link: s.link, picture: s.picture })
function Editor({ id, back, notify, openEdit, characters = [] }) {
  const face1 = useFaceUrls()
  const { v, busy, run, now } = useItem({ id, notify, get: api().get, isIt: (r) => Array.isArray(r?.shots), busyOf: (x) => x.shots.some((s) => s.busy) })
  if (!v) return <div className="sequences create-v2 flow-page"><p className="dim">正在打开…</p></div>
  const save = (patch) => run('save', () => api().save(id, patch))
  const shots = (fn) => run('save', () => api().save(id, { shots: fn(now().shots.map(slim)) }))
  const setShot = (i, patch) => shots((l) => l.map((s, k) => (k === i ? { ...s, ...patch } : s)))
  const swap = (i, j) => shots((l) => ([l[i], l[j]] = [l[j], l[i]], l))
  const film = (i) =>
    run('film', async () => {
      const spend = await askFilm({ seconds: [v.shots[i].seconds] })
      if (spend) await track(api().film(id, i, { spend }), { open: { page: 'sequences', id }, what: 'video', name: `${v.name}，镜头 ${i + 1}` })
    })
  const assemble = async () => {
    const r = await run('assemble', () => api().assemble(id))
    if (!r?.editId) return
    if (r.missing.length) notify(`镜头 ${r.missing.join('、')} 还没拍，先拼了拍好的。`, 'info')
    openEdit(r.editId)
  }
  const filmed = v.shots.filter((s) => s.clip).length
  const making = v.shots.some((s) => s.busy)
  const next = v.shots.findIndex((s) => !s.fresh && !s.busy)
  const total = v.shots.reduce((n, s) => n + s.seconds, 0)
  const stale = v.shots.filter((s) => s.clip && !s.fresh).length
  const facts = [
    ['镜头', `${v.shots.length} 个`],
    ['总长', `${total} 秒`],
    ['已拍好', `${filmed} / ${v.shots.length}`],
    ['画幅', v.aspect]
  ]
  const action =
    next < 0 && !making
      ? { label: busy === 'assemble' ? '正在拼接…' : '拼成一条，去剪辑', disabled: !!busy, onClick: assemble }
      : { label: making ? '正在拍…' : `拍镜头 ${next + 1}`, disabled: !!busy || making || !v.shots[next]?.prompt.trim(), onClick: () => film(next) }
  const cover = v.shots.find((s) => s.clip)?.clip
  return (
    <div className="sequences create-v2 flow-page">
      <Stage compact effect="film" art="sequences" help="sequence" title={v.name} kicker={`连续镜头 · ${v.shots.length} 个镜头，${total} 秒`} back={{ label: '连续镜头', onClick: back }} />
      <div className="create-layout">
        <div className="create-steps">
          <Step n={1} title="整场戏" sub="每个镜头都会带上这些，人物和光线才对得上。">
            <SaveText className="prompt" rows={3} value={v.look} aria-label="地点、光线和风格" placeholder="地点、光线和风格：深夜的老街，路面有积水，霓虹灯反光，手持镜头。" onSave={(look) => save({ look })} />
            <div className="tool-rows">
              <span className="row-label">名字</span>
              <SaveText value={v.name} maxLength={60} aria-label="名字" onSave={(name) => save({ name })} />
              <span className="row-label">角色</span>
              <select value={v.character} aria-label="角色" disabled={!!busy} onChange={(e) => save({ character: e.target.value })}>
                <option value="none">不指定</option>
                {characters.filter((c) => c.picture).map((c) => (
                  <option key={c.id} value={c.id} data-img={face1(c)}>
                    {c.name}
                  </option>
                ))}
              </select>
              <span className="row-label">画幅</span>
              <Segments label="画幅" items={['16:9', '9:16', '1:1'].map((a) => [a, a])} value={v.aspect} disabled={!!busy} onPick={(aspect) => save({ aspect })} />
            </div>
          </Step>
          <Step n={2} title="镜头" sub="按顺序拍。接着上一个拍的镜头，要等上一个拍好。">
            <ol className="sq-list">
              {v.shots.map((s, i) => (
                <SeqShot key={s.id} s={s} i={i} n={v.shots.length} aspect={v.aspect} busy={busy} making={making} set={(patch) => setShot(i, patch)} film={() => film(i)} up={() => swap(i, i - 1)} down={() => swap(i, i + 1)} remove={() => shots((l) => l.filter((_, k) => k !== i))} />
              ))}
            </ol>
            {v.shots.length < MAX && (
              <button className="btn sq-add" disabled={!!busy} onClick={() => shots((l) => [...l, { prompt: '', seconds: l.at(-1)?.seconds || 5, link: 'carry', picture: null }])}>
                + 再加一个镜头
              </button>
            )}
          </Step>
        </div>
        <Summary label="成片" frame={<SummaryFrame aspect={v.aspect} src={cover && fileUrl(cover)} video={!!cover} empty="还没有拍好的镜头" />} facts={facts} action={action} note={stale ? `有 ${stale} 个镜头改过或前面重拍过，画面可能接不上，建议重拍。` : '一次拍一个，拍之前先看价格。'} />
      </div>
      {filmed > 0 && next >= 0 && (
        <button className="link-btn small sq-partial" disabled={!!busy || making} onClick={assemble}>
          先用拍好的 {filmed} 个镜头去剪辑
        </button>
      )}
      <SummaryDock facts={facts.slice(0, 3)} action={action} />
    </div>
  )
}

function SeqShot({ s, i, n, aspect, busy, making, set, film, up, down, remove }) {
  const state = s.busy ? ['busy', '正在拍'] : s.error ? ['error', '没有拍成'] : s.fresh ? ['done', '拍好了'] : s.clip ? ['changed', '建议重拍'] : s.ready ? ['ready', '可以拍'] : ['empty', `等镜头 ${i}`]
  const [draft, setDraft] = useState('') // written, not saved yet: the button is already there to press
  const why = making ? null : !(s.prompt.trim() || draft.trim()) ? '先写这个镜头里发生什么。' : !s.ready ? `先拍好镜头 ${i}。` : null
  return (
    <li className={`sq-shot t-${state[0]}`}>
      {i > 0 && (
        <div className="sq-join">
          <Segments label="和上一个镜头怎么接" items={[['carry', '接着上一个拍'], ['cut', '切到新画面']]} value={s.link} disabled={!!busy} onPick={(link) => set({ link })} />
        </div>
      )}
      <div className="sq-card">
        <div className="sq-view" style={{ aspectRatio: aspect.replace(':', ' / ') }}>
          {s.clip ? <video src={`${fileUrl(s.clip)}#t=0.1`} controls preload="metadata" /> : s.link === 'cut' && s.picture ? <img src={fileUrl(s.picture)} alt="开场画面" /> : <span className="sq-n">{i + 1}</span>}
        </div>
        <div className="sq-body">
          <header>
            <h3>镜头 {i + 1}</h3>
            <span className={`mv-pill t-${state[0]}`}>{state[1]}</span>
            <span className="sq-tools">
              <button className="mv-nav" disabled={!!busy || i === 0} onClick={up} aria-label="往前移">
                ↑
              </button>
              <button className="mv-nav" disabled={!!busy || i === n - 1} onClick={down} aria-label="往后移">
                ↓
              </button>
              <button className="mv-nav" disabled={!!busy || n < 2 || s.busy} onClick={async () => (!(s.prompt.trim() || s.clip || s.picture) || (await ask({ title: `删掉镜头 ${i + 1}？`, message: s.clip ? '写的内容会没有。拍好的那段还在“镜头”和素材库里。' : '写的内容会没有，找不回来。', confirm: '删掉', danger: true }))) && remove()} aria-label="删掉这个镜头">
                ×
              </button>
            </span>
          </header>
          <SaveText className="prompt" rows={3} value={s.prompt} aria-label={`镜头 ${i + 1} 发生什么`} placeholder={i ? '接下来发生什么：他推开门，镜头跟着他走进去。' : '发生什么，镜头怎么动：他撑着伞快步走过街角，镜头从背后跟拍。'} onDraft={setDraft} onSave={(prompt) => set({ prompt })} />
          <div className="tool-inline">
            <select value={s.seconds} aria-label="时长" disabled={!!busy} onChange={(e) => set({ seconds: Number(e.target.value) })}>
              {[...new Set([...LENGTHS, s.seconds])].sort((a, b) => a - b).map((x) => (
                <option key={x} value={x}>
                  {x} 秒
                </option>
              ))}
            </select>
            {s.link === 'cut' && (
              <button className="btn btn-small" disabled={!!busy} onClick={async () => {
                if (s.picture) return set({ picture: null })
                const [f] = await pick('picture')
                if (f) set({ picture: f })
              }}>
                {s.picture ? '不用开场画面' : '选开场画面'}
              </button>
            )}
            <button className="btn btn-small sq-film" disabled={!!busy || making || !!why} title={why || undefined} onClick={film}>
              {s.busy ? '正在拍…' : s.clip ? '重拍' : '拍这个镜头'}
            </button>
          </div>
          {s.error && <p className="small err">{s.error}</p>}
        </div>
      </div>
    </li>
  )
}
