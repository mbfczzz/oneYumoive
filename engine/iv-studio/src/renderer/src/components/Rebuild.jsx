import { useAgentDone } from '../agentFollow'
import { useEffect, useState } from 'react'
import { fileUrl } from './edit/model'
import Stage from './Stage'
import { DropZone, ToolShelf, ShelfTile, Step, Summary, SummaryDock, SummaryFrame, ToolFlow } from './FlowKit'
import TileDelete from './TileDelete'
import { rebuildProgress, startRender } from '../renders'
import { askFilm, askTool } from '../relayRun'
import { Cover, PainterSelect, pick, SaveText, Segments, useItem, useOpenItem, usePainters } from './ToolItem'

// Rebuild (src/service/rebuild.js): a video you may rework, read into shots and made again. The text model looks at each
// shot and drafts the plan; you change and approve it, then the frames; the relay films the shots; a first cut lands in
// Edit with the original sound as a guide.
const api = () => window.ivstudio.rebuild
const VIDEO = /\.(mp4|mov|m4v|webm|mkv)$/i
const KIND = { ai_video: 'AI 视频', live: '实拍', code_graphics: '图形动画', screen: '录屏', still: '静态图', film_clip: '影视片段', unsure: '不确定' }
const ROUTES = [['h3', '重拍'], ['still', '静图慢推'], ['keep', '保留原片'], ['own', '用我的视频']]
const PILL = { reading: ['next', '等着看镜头'], planning: ['next', '定计划'], approved: ['next', '画首帧'], frames: ['next', '看首帧'], rendering: ['run', '生成中'], ready: ['next', '可以剪了'], editing: ['done', '已进剪辑'] }
const STAGES = ['拆镜头', '定计划', '画首帧', '重拍', '剪辑']
const secs = (n) => `${Number(n || 0).toFixed(1)} 秒`
const stageOf = (r) => (r.editId ? 4 : r.framesApprovedAt ? 3 : r.planApprovedAt ? 2 : r.plan ? 1 : 0)
const base = (p) => String(p || '').split(/[\\/]/).pop()

export default function Rebuild(props) {
  const [open, setOpen] = useOpenItem('rebuild')
  return open ? <Project key={open} id={open} back={() => setOpen(null)} {...props} /> : <List openOne={setOpen} {...props} />
}

function List({ openOne, notify, go }) {
  const [list, setList] = useState([])
  const [file, setFile] = useState(null)
  const [rights, setRights] = useState(false)
  const [change, setChange] = useState('')
  const [busy, setBusy] = useState(false)
  const [q, setQ] = useState('')
  const load = () => api().list().then(setList, (err) => notify(err.message))
  useAgentDone(load)
  useEffect(() => {
    load()
  }, [])
  const take = ([f]) => f && (VIDEO.test(f) ? setFile(f) : notify('这里收 MP4、MOV、WebM 视频。'))
  const choose = async () => take(await pick('video'))
  async function read() {
    setBusy(true)
    try {
      openOne((await api().read({ file, rights, swap: change.trim() ? { ask: change.trim() } : null })).id)
    } catch (err) {
      notify(err.message)
      setBusy(false)
    }
  }
  const why = !file ? '先选一段视频。' : !rights ? '先勾选你有权使用这段视频。' : null
  const facts = [
    ['视频', file ? base(file) : '还没有选'],
    ['要改的', change.trim() || '不改，照原样重拍'],
    ['原片', '不会改动']
  ]
  const action = { label: busy ? '正在拆镜头…' : '开始拆镜头', disabled: !!why || busy, onClick: read }
  const shown = list.filter((r) => r.name.toLowerCase().includes(q.trim().toLowerCase()))
  return (
    <div className="rebuild create-v2 flow-page">
      <Stage compact effect="film" art="rebuild" title="重制" kicker="把一段视频拆成镜头，再一个个重拍" back={{ label: '工具', onClick: () => go('workflows') }}>
        <ToolFlow runs="paid" />
      </Stage>
      <div className="create-layout">
        <div className="create-steps">
          <Step n={1} title="原片" sub="最长 2 分钟。拆镜头在本站完成，不扣积分。">
            <DropZone onFiles={take} filled={!!file} empty="把视频拖到这里">
              {file && <video className="tool-video" src={`${fileUrl(file)}#t=0.3`} controls preload="metadata" />}
              <div className="media-actions">
                <button className="btn btn-small" onClick={choose}>
                  {file ? '换一段' : '选视频'}
                </button>
              </div>
            </DropZone>
            <label className="tool-check">
              <input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} />
              <span>这段视频是我做的，或者我有权改编它</span>
            </label>
          </Step>
          <Step n={2} title="想改什么" sub="可以空着。写了的话，每个重拍镜头的首帧都会照着改。">
            <textarea className="prompt" rows={3} value={change} aria-label="想改什么" placeholder="把主持人换成穿红色毛衣的短发女生，其他不变。" onChange={(e) => setChange(e.target.value)} />
          </Step>
        </div>
        <Summary label="重制" frame={<SummaryFrame src={file && fileUrl(file)} video empty="还没有选" />} facts={facts} action={action} note={why} />
      </div>
      <SummaryDock facts={facts.slice(0, 1)} action={action} />
      <ToolShelf label="你的重制" count={shown.length} q={q} setQ={setQ} empty="还没有。拆好的视频会放在这里。">
        {shown.map((r) => (
          <ShelfTile key={r.id} onOpen={() => openOne(r.id)} media={<Cover file={r.cover} empty="重制" />} status={PILL[r.status]} name={r.name} meta={[`${r.shots} 个镜头`, secs(r.seconds)]} del={<TileDelete name={r.name} notify={notify} onDelete={async () => (await api().delete(r.id), load())} />} />
        ))}
      </ToolShelf>
    </div>
  )
}

function Project({ id, back, notify, openEdit }) {
  const { v: r, busy, run } = useItem({ id, notify, get: api().get, isIt: (x) => Array.isArray(x?.shots), busyOf: (x) => x.status === 'rendering', every: 8000 })
  const [said, setSaid] = useState('')
  const [model, setModel] = useState('')
  const painters = usePainters()?.filter((f) => f.edit)
  useEffect(() => api().onLog((line) => setSaid(window.yyZh ? window.yyZh(line) : line)), [])
  if (!r) return <div className="rebuild create-v2 flow-page"><p className="dim">正在打开…</p></div>
  const at = stageOf(r)
  const painter = painters?.find((f) => f.id === model) || painters?.[0]
  const remade = r.shots.filter((s) => s.route === 'h3')
  const unread = r.shots.filter((s) => !s.reading).length
  const unpainted = remade.filter((s) => !s.frames).length
  const done = remade.filter((s) => s.take?.final).length
  const left = r.toFilm.length
  const rendering = r.status === 'rendering'
  const read = () => run('read', () => api().readWithWriter(id))
  const paint = () =>
    run('paint', async () => {
      if (!r.toPaint) return api().makeFrames(id, {})
      if (!painter) throw new Error('中转站里还没有能改图的图片模型。先在设置里勾选一个。')
      const spend = await askTool({ title: `画 ${r.toPaint} 张首尾帧？`, model: painter.label, points: painter.points ? painter.points * r.toPaint : null })
      return spend ? api().makeFrames(id, { model: painter.id, spend }) : null
    })
  const film = () =>
    run('film', async () => {
      const spend = await askFilm({ seconds: r.toFilm })
      if (!spend) return null
      const next = await api().makeShots(id, { spend })
      startRender({ kind: 'poll', id: `rebuild:${id}`, poll: () => rebuildProgress(id), name: r.name, open: { page: 'rebuild', id }, what: 'video' })
      return next
    })
  const cut = async () => {
    const x = await run('cut', () => api().firstCut(id))
    if (x?.editId) openEdit(x.editId)
  }
  const action = unread
    ? { label: busy === 'read' ? '正在看镜头…' : '看懂镜头，写计划', disabled: !!busy, onClick: read }
    : !r.planApprovedAt
      ? { label: '计划没问题', disabled: !!busy || !r.plan, onClick: () => run('ok', () => api().approvePlan(id)) }
      : unpainted
        ? { label: busy === 'paint' ? '正在画…' : r.toPaint ? `画 ${r.toPaint} 张首尾帧` : '取出首尾帧', disabled: !!busy, onClick: paint }
        : !r.framesApprovedAt
          ? { label: '画面没问题', disabled: !!busy, onClick: () => run('ok', () => api().approveFrames(id)) }
          : rendering
            ? { label: `正在重拍，完成 ${done} / ${remade.length}`, disabled: true }
            : left
              ? { label: `重拍 ${left} 个镜头`, disabled: !!busy, onClick: film }
              : r.editId
                ? { label: '打开剪辑', disabled: !!busy, onClick: () => openEdit(r.editId) }
                : { label: busy === 'cut' ? '正在拼接…' : '拼成初剪', disabled: !!busy, onClick: cut }
  const facts = [
    ['镜头', `${r.shots.length} 个，${secs(r.source.duration)}`],
    ['要重拍', r.plan ? `${remade.length} 个` : '看完镜头再定'],
    ['已拍好', `${done} / ${remade.length}`],
    ['要改的', r.swap?.ask || '不改']
  ]
  const working = ['read', 'paint', 'cut'].includes(busy)
  return (
    <div className="rebuild create-v2 flow-page">
      <Stage compact effect="film" art="rebuild" help="rebuild-project" title={r.name} kicker={`重制 · ${r.shots.length} 个镜头，${secs(r.source.duration)}`} back={{ label: '重制', onClick: back }} />
      <ol className="wizard-steps flow-progress" aria-label="进度">
        {STAGES.map((label, i) => (
          <li key={label} className={`${i === at ? 'on' : ''} ${i <= at ? 'reached' : ''}`}>
            <span className="flow-progress-in">
              <span className="wizard-n">{i < at ? '✓' : i + 1}</span>
              <span className="wizard-label">{label}</span>
            </span>
          </li>
        ))}
      </ol>
      <div className="create-layout">
        <div className="create-steps">
          {r.framesApprovedAt && (
            <Step n={4} title="重拍的镜头" sub="不满意的拿掉，再拍一次。" right={<span className="mono small dim">{done} / {remade.length}</span>}>
              <div className="rb-takes">
                {remade.map((s) => (
                  <div key={s.index} className="rb-take">
                    <span className="small">
                      镜头 {s.index}，{secs(s.duration)}
                    </span>
                    {s.take?.final ? <video src={`${fileUrl(s.take.final)}#t=0.1`} controls preload="metadata" /> : <img src={fileUrl(s.frames?.first || s.first)} alt={`镜头 ${s.index} 的首帧`} />}
                    {s.take?.error && <span className="small err">{s.take.error}</span>}
                    {s.take && !['queued', 'running', 'in_progress'].includes(s.take.status) ? (
                      <button className="btn btn-small" disabled={!!busy} onClick={() => run('redo', () => api().redoShot(id, s.index))}>
                        拿掉重拍
                      </button>
                    ) : (
                      <span className="small dim">{s.take ? '正在生成…' : '还没拍'}</span>
                    )}
                  </div>
                ))}
              </div>
              {r.editId && (
                <button className="btn btn-small" disabled={!!busy || rendering} onClick={cut}>
                  重新拼一版初剪
                </button>
              )}
            </Step>
          )}
          {r.planApprovedAt && (
            <Step n={3} title="首帧" sub="左边是原片，右边是重拍用的：去掉画面上的字，换上你要改的。" done={r.framesApprovedAt ? '已确认' : false}>
              {!remade.length && <p className="dim">没有要重拍的镜头，可以直接去剪辑。</p>}
              {unpainted > 0 && r.toPaint > 0 && (
                <label className="create-field">
                  <span className="create-label">用哪个图片模型画</span>
                  <PainterSelect edit list={painters} value={painter?.id} onChange={setModel} />
                </label>
              )}
              <div className="rb-frames">
                {remade.map((s) => (
                  <div key={s.index} className="rb-frame">
                    <span className="small">镜头 {s.index}</span>
                    <div className="rb-frame-pair">
                      <img src={fileUrl(s.first)} alt="原片" />
                      {s.frames?.first ? <img src={fileUrl(s.frames.first)} alt="重拍用" /> : <span className="rb-wait small">还没画</span>}
                    </div>
                    {s.frames && !s.frames.edited && <span className="small dim">画面上没有字，直接用原来的。</span>}
                  </div>
                ))}
              </div>
            </Step>
          )}
          <Step n={r.plan ? 2 : 1} title={r.plan ? '每个镜头怎么做' : '镜头'} sub={r.plan ? '改了计划，要重新确认一遍。' : '文字模型会逐个看镜头，写出内容和重拍的说明。它要能看图。'} done={r.planApprovedAt ? '已确认' : false}>
            <div className="rb-rows">
              {r.shots.map((s) => (
                <Shot key={s.index} s={s} plan={!!r.plan} busy={busy || (rendering ? 'rendering' : '')} set={(patch) => run('shot', () => api().setShot(id, s.index, patch))} />
              ))}
            </div>
          </Step>
        </div>
        <Summary label="重制" frame={<SummaryFrame src={fileUrl(r.shots[0]?.middle || r.shots[0]?.first)} />} facts={facts} action={action} note={working && said ? said : at >= 3 ? '初剪会垫上原片的声音对节奏，发布前记得换掉。' : null} />
      </div>
      <SummaryDock facts={facts.slice(0, 2)} action={action} />
    </div>
  )
}

function Shot({ s, plan, busy, set }) {
  const [open, setOpen] = useState(false)
  const route = async (to) => {
    if (to !== 'own') return set({ route: to })
    const [f] = await pick('video')
    if (f) set({ route: 'own', file: f })
  }
  return (
    <article className="rb-row">
      <img src={fileUrl(s.middle || s.first)} alt={`镜头 ${s.index}`} loading="lazy" />
      <div className="rb-row-body">
        <header>
          <b>镜头 {s.index}</b>
          <span className="small dim">
            {secs(s.duration)}
            {s.reading ? `，${KIND[s.reading.kind] || s.reading.kind}` : ''}
          </span>
        </header>
        {s.reading?.description && <p className="small">{s.reading.description}</p>}
        {plan && <Segments label={`镜头 ${s.index} 怎么做`} items={ROUTES} value={s.route} disabled={!!busy} onPick={route} />}
        {s.route === 'own' && s.clip && <span className="small dim">{base(s.clip)}</span>}
        {s.route === 'h3' && (
          <>
            <button className="link-btn small" aria-expanded={open} onClick={() => setOpen(!open)}>
              {open ? '收起重拍说明' : '看重拍说明'}
            </button>
            {open && <SaveText className="prompt" rows={5} value={s.prompt} aria-label="重拍说明" disabled={!!busy} onSave={(prompt) => set({ prompt })} />}
          </>
        )}
      </div>
    </article>
  )
}
