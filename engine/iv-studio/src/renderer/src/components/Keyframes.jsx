import { useAgentDone } from '../agentFollow'
import { useEffect, useState } from 'react'
import { media } from '../media'
import { Progress } from './Shot'
import Failure from './Failure'
import Stage from './Stage'
import { ToolShelf, ShelfTile, StageDrop, Step, Summary, SummaryDock, SummaryFrame, ToolFlow } from './FlowKit'
import { fileUrl } from './edit/model'
import TileDelete from './TileDelete'
import { track } from '../renders'
import { askFilm } from '../relayRun'
import { Cover, pick, SaveText, Segments, useItem, useOpenItem, when } from './ToolItem'

// Keyframes (src/service/keyframes.js): pictures in order become one video moving from each to the next. Every move is
// one shot on the relay, first frame one picture and last frame the next.
const IMAGE = /\.(png|jpe?g|webp|bmp)$/i
const api = () => window.ivstudio.keyframes
const base = (p) => String(p || '').split(/[\\/]/).pop()
const toMake = (v) => v.moves.filter((m) => !m.state.fresh && !m.state.busy && !m.state.doubt)
function status(s) {
  if (s.busy) return { tone: 'busy', word: '生成中' }
  if (s.doubt) return { tone: 'error', word: '要先核对' }
  if (s.error) return { tone: 'error', word: '没有做成' }
  if (s.fresh) return { tone: 'done', word: '已完成' }
  if (s.changed) return { tone: 'changed', word: '改过，要重做' }
  return { tone: 'ready', word: '还没生成' }
}

export default function Keyframes(props) {
  const [open, setOpen] = useOpenItem('keyframes')
  return open ? <Editor key={open} id={open} back={() => setOpen(null)} {...props} /> : <List openOne={setOpen} {...props} />
}

function List({ openOne, notify, go }) {
  const [list, setList] = useState([])
  const [q, setQ] = useState('')
  const [making, setMaking] = useState(false)
  const load = () => api().list().then(setList, (err) => notify(err.message))
  useAgentDone(load)
  useEffect(() => {
    load()
  }, [])
  async function create(files) {
    const pictures = files.filter((f) => IMAGE.test(f))
    if (pictures.length < 2) return files.length && notify('至少选两张图片。')
    setMaking(true)
    try {
      openOne((await api().create({ name: base(pictures[0]).replace(/\.[^.]+$/, ''), pictures })).id)
    } catch (err) {
      notify(err.message)
    } finally {
      setMaking(false)
    }
  }
  const shown = list.filter((x) => x.name.toLowerCase().includes(q.trim().toLowerCase()))
  return (
    <div className="keyframes flow-page">
      <Stage compact effect="film" art="keyframes" title="关键帧" kicker="几张图片，连成一条会动的视频" back={{ label: '工具', onClick: () => go('workflows') }}>
        <ToolFlow runs="paid" />
        <StageDrop onFiles={create}>
          <span className="stage-drop-text">把图片按顺序拖到这里，至少两张</span>
          <button className="btn btn-primary" disabled={making} onClick={async () => create(await pick('picture'))}>
            {making ? '正在打开…' : '选图片'}
          </button>
        </StageDrop>
      </Stage>
      <ToolShelf label="你的关键帧视频" sub="一组写真、几个姿势、产品的几个角度，从一张自然地动到下一张。" count={shown.length} q={q} setQ={setQ} empty="还没有。选好图片就会从这里开始。">
        {shown.map((x) => (
          <ShelfTile key={x.id} onOpen={() => openOne(x.id)} media={<Cover file={x.cover} empty={`${x.pictures} 张图片`} />} name={x.name} meta={[`${x.pictures} 张图片${x.loop ? '，首尾循环' : ''}`, when(x.updatedAt)]} del={<TileDelete name={x.name} notify={notify} onDelete={async () => (await api().remove(x.id), load())} />} />
        ))}
      </ToolShelf>
    </div>
  )
}

function Editor({ id, back, notify, jobs: live = {}, openEdit }) {
  const { v, busy, run } = useItem({ id, notify, get: api().get, isIt: (r) => !!r?.moves, busyOf: (x) => x.moves.some((m) => m.state.busy) })
  const [sel, setSel] = useState(0)
  const [drag, setDrag] = useState(null)
  const [songs, setSongs] = useState([])
  useEffect(() => {
    window.ivstudio.music.list().then((l) => setSongs((l || []).filter((s) => s.status === 'success' && s.file)), () => {})
  }, [])
  if (!v) return <div className="keyframes create-v2 flow-page"><p className="dim">正在打开…</p></div>

  const save = (patch) => run('save', () => api().save(id, patch))
  const add = (files) => {
    const pictures = files.filter((f) => IMAGE.test(f))
    if (pictures.length) run('add', () => api().addPictures(id, pictures))
  }
  const reorder = (from, to) => {
    if (from === to) return
    // dropped on a picture to its right it goes after it, to its left before it
    const ids = v.pictures.map((p) => p.id)
    const right = ids.indexOf(to) > ids.indexOf(from)
    ids.splice(ids.indexOf(from), 1)
    ids.splice(ids.indexOf(to) + (right ? 1 : 0), 0, from)
    run('order', () => api().reorder(id, ids))
  }
  const at = Math.min(sel, Math.max(0, v.moves.length - 1))
  const move = v.moves[at]
  const todo = toMake(v)
  const film = (index) =>
    run('film', async () => {
      const spend = await askFilm({ seconds: index == null ? todo.map((m) => m.seconds) : [v.moves[index].seconds], what: '过渡' })
      if (spend) await track(api().film(id, index, { spend }), { open: { page: 'keyframes', id }, what: 'video', name: v.name })
    })
  const assemble = async () => {
    const r = await run('assemble', () => api().assemble(id))
    if (r?.editId) openEdit(r.editId)
  }
  const making = v.moves.filter((m) => m.state.busy).length
  const doubts = v.moves.filter((m) => m.state.doubt).length
  const ready = v.parts > 0 && v.finished === v.parts
  const facts = [
    ['图片', `${v.pictures.length} 张`],
    ['总长', `${v.seconds} 秒${v.loop ? '，首尾循环' : ''}`],
    ['已完成', `${v.finished} / ${v.parts} 段`],
    ['声音', v.sound === 'song' && v.song ? v.song.name : v.sound === 'h3' ? '画面原声' : '无声']
  ]
  const action = ready
    ? { label: busy === 'assemble' ? '正在拼接…' : '拼成一条，去剪辑', disabled: !!busy, onClick: assemble }
    : { label: making && !todo.length ? `正在生成 ${making} 段…` : doubts && !todo.length ? `有 ${doubts} 段要先核对积分` : todo.length === v.parts ? '生成全部过渡' : `生成剩下的 ${todo.length} 段`, disabled: !!busy || !todo.length, onClick: () => film(null) }
  const lastPic = v.pictures.at(-1)

  return (
    <div className="keyframes kf-editor create-v2 flow-page">
      <Stage compact effect="film" art="keyframes" help="keyframes-project" title={v.name} kicker={`关键帧 · ${v.pictures.length} 张图片`} back={{ label: '关键帧', onClick: back }} />
      <div className="create-layout">
        <div className="create-steps">
          <Step n={1} title="图片" sub="拖动图片换顺序，点两张之间的箭头设置那一段。">
            <div className="kf-strip-wrap">
              <div className="kf-strip" onDragOver={(e) => e.preventDefault()} onDrop={(e) => !drag && (e.preventDefault(), add([...e.dataTransfer.files].map((f) => window.ivstudio.media.pathFor(f)).filter(Boolean)))}>
                {v.pictures.map((p, k) => (
                  <div key={p.id} className="kf-step">
                    <figure
                      className={`kf-pic ${drag === p.id ? 'dragging' : ''}`}
                      draggable
                      onDragStart={(e) => (setDrag(p.id), e.dataTransfer.setData('text/plain', p.id))}
                      onDragEnd={() => setDrag(null)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        if (!drag) return
                        e.preventDefault()
                        e.stopPropagation()
                        reorder(drag, p.id)
                        setDrag(null)
                      }}
                    >
                      <img src={fileUrl(p.file)} alt={`第 ${k + 1} 张`} />
                      <span className="kf-pic-n mono">{k + 1}</span>
                      <button className="kf-pic-x" onClick={() => run('remove', () => api().removePicture(id, p.id))} aria-label={`拿掉第 ${k + 1} 张`} disabled={!!busy}>
                        ×
                      </button>
                    </figure>
                    {(p !== lastPic || v.loop) && v.moves[k] && <MoveArrow m={v.moves[k]} on={k === at} onClick={() => setSel(k)} />}
                  </div>
                ))}
                {v.loop && v.moves.length > 0 && (
                  <figure className="kf-pic kf-pic-ghost">
                    <img src={fileUrl(v.pictures[0].file)} alt="回到第 1 张" />
                    <span className="kf-pic-n mono">1</span>
                  </figure>
                )}
                <button className="kf-add" onClick={async () => add(await pick('picture'))} disabled={!!busy}>
                  <span>+</span>
                  <span className="small">加图片</span>
                </button>
              </div>
            </div>
            <Segments label="结尾" items={[[false, '停在最后一张'], [true, '回到第一张，循环']]} value={!!v.loop} disabled={!!busy} onPick={(loop) => save({ loop })} />
          </Step>

          <Step n={2} title="怎么动" sub="一两句话说清整条视频的气氛和镜头，每一段都会照着来。">
            <SaveText className="prompt" rows={3} value={v.idea} aria-label="整条视频的想法" placeholder="清晨的海边，她慢慢走向镜头，镜头跟着后退，光线柔和。" onSave={(idea) => save({ idea })} />
            <div className="tool-rows">
              <span className="row-label">画幅</span>
              <Segments label="画幅" items={['16:9', '9:16', '1:1'].map((a) => [a, a])} value={v.aspect} disabled={!!busy} onPick={(aspect) => save({ aspect })} />
              <span className="row-label">每段</span>
              <Segments label="每段时长" items={[4, 5, 6, 8, 10].map((n) => [n, `${n} 秒`])} value={v.pace} disabled={!!busy} onPick={(pace) => save({ pace })} />
              <span className="row-label">声音</span>
              <div className="tool-inline">
                <Segments label="声音" items={[['silent', '无声'], ['h3', '画面原声'], ['song', '配一首歌', !v.song && '先在右边选一首歌']]} value={v.sound} disabled={!!busy} onPick={(sound) => save({ sound })} />
                <select
                  value={v.song?.file || ''}
                  aria-label="配乐"
                  onChange={(e) => {
                    const s = songs.find((x) => x.file === e.target.value)
                    run('song', () => api().setSong(id, e.target.value ? { file: e.target.value, name: s?.name } : null))
                  }}
                >
                  <option value="">{songs.length ? '选一首歌' : '音乐里还没有歌'}</option>
                  {songs.map((s) => (
                    <option key={s.file} value={s.file}>
                      {s.name}
                    </option>
                  ))}
                  {v.song && !songs.some((s) => s.file === v.song.file) && <option value={v.song.file}>{v.song.name}</option>}
                </select>
                <button className="btn btn-small" disabled={!!busy} onClick={async () => {
                  const [f] = await pick('audio')
                  if (f) run('song', () => api().setSong(id, { file: f, name: base(f) }))
                }}>
                  上传音乐
                </button>
              </div>
            </div>
          </Step>

          <Step n={3} title="每一段" sub="可以单独改时长和动作，不满意只重做这一段。">
            {move ? <Move key={move.key} v={v} m={move} n={v.moves.length} setSel={setSel} live={live} busy={busy} save={save} film={film} notify={notify} /> : <p className="dim">至少要两张图片，才有从一张到另一张的过渡。</p>}
          </Step>
        </div>
        <Summary label="成片" frame={<SummaryFrame aspect={v.aspect} src={v.pictures[0] && fileUrl(v.pictures[0].file)} empty="还没有图片" />} facts={facts} action={action} note={ready ? null : '每段先看价格，确认后才生成。'} />
      </div>
      <SummaryDock facts={facts.slice(1, 3)} action={action} />
    </div>
  )
}

// The arrow between two pictures: one move, its seconds and a dot for where it stands.
function MoveArrow({ m, on, onClick }) {
  const st = status(m.state)
  return (
    <button className={`kf-arrow ${on ? 'on' : ''} t-${st.tone}`} onClick={onClick} aria-label={`第 ${m.index + 1} 段，${st.word}`} title={st.word}>
      <span className="mono small">{m.seconds} 秒</span>
      <span className="kf-arrow-line" />
      <span className="mv-tl-dot" />
    </button>
  )
}

function Move({ v, m, n, setSel, live, busy, save, film, notify }) {
  const s = m.state
  const st = status(s)
  const job = s.take && (live[s.take.id] || s.take)
  return (
    <section className={`mv-scene2 t-${st.tone}`}>
      <header className="mv-scene2-head">
        <button className="mv-nav" disabled={m.index === 0} onClick={() => setSel(m.index - 1)} aria-label="上一段">
          ‹
        </button>
        <div className="mv-scene2-title">
          <h2>
            第 {m.index + 1} 段 <span className="dim">共 {n} 段</span>
          </h2>
          <span className="small dim">
            图片 {m.index + 1} 到{m.loopBack ? '图片 1' : `图片 ${m.index + 2}`}
          </span>
        </div>
        <span className={`mv-pill t-${st.tone}`}>{st.word}</span>
        <button className="mv-nav" disabled={m.index === n - 1} onClick={() => setSel(m.index + 1)} aria-label="下一段">
          ›
        </button>
      </header>
      <div className={`tool-move ${s.clip ? 'has-clip' : ''}`}>
        {s.clip ? (
          <video src={media(s.clip.url)} controls loop preload="metadata" />
        ) : (
          <div className="kf-pair">
            <img src={fileUrl(m.from.file)} alt="开头" />
            <span className="kf-pair-arrow">→</span>
            <img src={fileUrl(m.to.file)} alt="结尾" />
          </div>
        )}
        <div className="tool-move-words">
          <label className="create-field">
            <span className="create-label">这一段发生什么（可选）</span>
            <SaveText className="prompt" rows={3} value={m.line} placeholder="她从窗边转过身，对着镜头笑。" onSave={(line) => save({ move: { key: m.key, line } })} />
          </label>
          <div className="row tight">
            <span className="row-label">时长</span>
            <input className="tool-num" type="number" min={4} max={15} step={1} key={m.seconds} defaultValue={m.seconds} aria-label="这一段几秒" onBlur={(e) => Number(e.target.value) !== m.seconds && save({ move: { key: m.key, seconds: Number(e.target.value) } })} />
            <span className="small dim">秒，4 到 15</span>
          </div>
          <button className="btn" disabled={!!busy || s.busy} onClick={() => film(m.index)}>
            {s.busy ? '正在生成…' : s.clip ? '重做这一段' : '只生成这一段'}
          </button>
        </div>
      </div>
      {s.busy && <Progress job={job} />}
      {s.error && <Failure job={job} notify={notify} />}
    </section>
  )
}
