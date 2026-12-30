import Gated from './Gated'
import { useAgentDone } from '../agentFollow'
import { useEffect, useState } from 'react'
import { fileUrl } from './edit/model'
import { ask } from './Confirm'
import Stage from './Stage'
import { ToolShelf, ShelfTile, Step, Summary, SummaryDock, SummaryFrame, ToolFlow } from './FlowKit'
import TileDelete from './TileDelete'
import { sizzleProgress, startRender } from '../renders'
import { filmModel, filmPoints, NO_FILM, relayApi, soundPoints } from '../relayRun'
import { pointsWords } from '../../../service/videoedits'
import { inDoubt } from '../../../service/failures'
import { Cover, PainterSelect, SaveText, Segments, useItem, useOpenItem, usePainters } from './ToolItem'

// A website made into a film (src/service/sizzle.js): the site is captured, the text model writes a storyboard from what
// is on it, you change and approve it, the relay makes the pieces, and the film is cut on the music's beat into an edit.
const api = () => window.ivstudio.sizzle
const KIND = { h3: '实景镜头', image: '画面', screen: '网站截图', title: '大字' }
const KINDS = [['screen', '网站截图'], ['h3', '实景镜头'], ['image', '画面'], ['title', '大字']]
const PILL = { planning: ['next', '写分镜'], approved: ['next', '制作素材'], rendering: ['run', '正在制作'], ready: ['next', '可以剪了'], editing: ['done', '已进剪辑'] }
const STAGES = ['存下网站', '写分镜', '制作素材', '剪成片子']
const SHAPES = [['16:9', '横屏'], ['9:16', '竖屏'], ['1:1', '方形']]
const LENGTHS = [[15, '15 秒'], [25, '25 秒'], [40, '40 秒'], [60, '1 分钟']]
const hostOf = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}
const zh = (line) => (window.yyZh ? window.yyZh(line) : line)
const nth = (n) => (n.startsWith('screen-') ? `往下第 ${n.slice(7)} 屏` : n.startsWith('image-') ? `配图 ${n.slice(6)}` : { hero: '首屏', mobile: '手机版' }[n] || n)
const stageOf = (s) => (s.editId ? 4 : ['ready', 'editing'].includes(s.status) ? 3 : s.approvedAt ? 2 : 1)

export default function Sizzle(props) {
  const [open, setOpen] = useOpenItem('sizzle')
  return open ? <Project key={open} id={open} back={() => setOpen(null)} {...props} /> : <List openOne={setOpen} {...props} />
}

function List({ openOne, notify, go }) {
  const [list, setList] = useState([])
  const [url, setUrl] = useState('')
  const [format, setFormat] = useState('16:9')
  const [busy, setBusy] = useState('')
  const [q, setQ] = useState('')
  const load = () => api().list().then(setList, (err) => notify(err.message))
  useAgentDone(load)
  useEffect(() => {
    load()
    return api().onLog((line) => setBusy((b) => b && zh(line)))
  }, [])
  async function capture() {
    if (!url.trim() || busy) return
    setBusy('正在打开网站…')
    try {
      openOne((await api().create({ url: url.trim(), format })).id)
    } catch (err) {
      notify(err.message)
      setBusy('')
    }
  }
  const shown = list.filter((s) => `${s.name} ${s.url}`.toLowerCase().includes(q.trim().toLowerCase()))
  return (
    <div className="sizzle create-v2 flow-page">
      <Stage compact effect="film" art="sizzle" title="网站宣传片" kicker="填一个网址，按网站上真实的画面和文案做成一支短片" back={{ label: '工具', onClick: () => go('workflows') }}>
        <ToolFlow runs="paid" />
      </Stage>
      <section className="sz-capture">
        <div className="tool-start">
          <input value={url} type="url" inputMode="url" placeholder="你的网站地址，例如 www.example.com" aria-label="网站地址" disabled={!!busy} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && capture()} />
          <button className="btn btn-primary" disabled={!url.trim() || !!busy} onClick={capture}>
            {busy ? '正在读取…' : '读取网站'}
          </button>
        </div>
        <div className="tool-inline">
          <Segments label="画幅" items={SHAPES} value={format} disabled={!!busy} onPick={setFormat} />
          <span className="small dim" role="status">{busy || '大约一分钟，不花钱。只读公开的页面，要登录才能看的读不到。'}</span>
        </div>
      </section>
      <ToolShelf label="你的宣传片" count={shown.length} q={q} setQ={setQ} empty="还没有。读取过的网站会放在这里。">
        {shown.map((s) => (
          <ShelfTile key={s.id} onOpen={() => openOne(s.id)} media={<Cover file={s.cover} empty="宣传片" />} status={PILL[s.status]} name={s.name} meta={[hostOf(s.url), s.scenes ? `${s.scenes} 个镜头` : '还没有分镜']} del={<TileDelete name={s.name} keeps="剪辑、配乐和生成的镜头会留下。" notify={notify} onDelete={async () => (await api().delete(s.id), load())} />} />
        ))}
      </ToolShelf>
    </div>
  )
}

function Project({ id, back, notify, go, openEdit }) {
  const { v: s, busy, run, now } = useItem({ id, notify, get: api().get, isIt: (x) => Array.isArray(x?.scenes) && !!x.captures, busyOf: (x) => x.status === 'rendering', every: 5000 })
  const [said, setSaid] = useState('')
  const [model, setModel] = useState('')
  const [voices, setVoices] = useState([])
  const [form, setForm] = useState(null)
  const painters = usePainters()
  useEffect(() => {
    window.ivstudio.voices.list().then((l) => setVoices(Array.isArray(l) ? l : l?.voices || []), () => {})
    return api().onLog((line) => setSaid(zh(line)))
  }, [])
  if (!s) return <div className="sizzle create-v2 flow-page"><p className="dim">正在打开…</p></div>
  const want = form || { idea: s.ask?.idea || '', seconds: s.ask?.seconds || 25, voiceId: s.plan?.voiceId || s.ask?.voiceId || '' }
  const set = (patch) => setForm({ ...want, ...patch })
  const at = stageOf(s)
  const painter = painters?.find((f) => f.id === model) || painters?.[0]
  const { todo, status } = s
  const [done, count] = s.made
  const locked = !!busy || status === 'rendering'
  const save = (next) =>
    run('save', () => {
      const p = now().plan
      return api().savePlan(id, { scenes: p.scenes, music: p.music, voiceId: p.voiceId, ...(typeof next === 'function' ? next(p) : next) })
    })
  const scenes = (fn) => save((p) => ({ scenes: fn([...p.scenes]) }))
  const write = async () => {
    if (s.plan && !(await ask({ title: '重新写一份分镜？', message: '现在的分镜会被换掉，用不上的素材也会拿掉。', confirm: '重新写' }))) return
    run('write', () => api().write(id, { ...want, voiceId: want.voiceId || null }))
  }
  const left = todo.shots.length + todo.images + todo.voices + (todo.music ? 1 : 0)
  const make = () =>
    run('make', async () => {
      const tools = await relayApi().tools()
      const film = filmModel(tools)
      if (todo.shots.length && !film) throw new Error(NO_FILM)
      if (todo.images && !painter) throw new Error('还没有开通能用的图片模型。先在设置里勾选一个。')
      const sounds = todo.voices + (todo.music ? 1 : 0)
      const points = [todo.shots.length ? filmPoints(tools, todo.shots, '720p') : 0, todo.images ? (painter.points ? painter.points * todo.images : null) : 0, sounds ? soundPoints(tools, sounds) : 0]
      const lines = [todo.shots.length && `${todo.shots.length} 个实景镜头（${film.model}，共 ${todo.shots.reduce((a, b) => a + b, 0)} 秒）`, todo.images && `${todo.images} 张画面（${painter.label}）`, todo.music && '1 段配乐', todo.voices && `${todo.voices} 句旁白`].filter(Boolean).join('、')
      const sum = points.every((n) => Number.isFinite(n)) ? points.reduce((a, b) => a + b, 0) : null
      if (!(await ask({ title: `制作 ${left} 件素材？`, message: `${lines}。${pointsWords(sum)}，确认后扣减。`, confirm: '开始制作' }))) return null
      const next = await api().make(id, { model: painter?.id, spend: { approved: true, approvedUsd: 1e9 } })
      startRender({ kind: 'poll', id: `sizzle:${id}`, poll: () => sizzleProgress(id), name: s.name, open: { page: 'sizzle', id }, what: 'pieces' })
      return next
    })
  const cut = async () => {
    const x = await run('cut', () => api().cut(id))
    if (x?.editId) openEdit(x.editId)
  }
  const shinobi = async () => {
    const x = await run('shinobi', () => api().toShinobi(id))
    if (x?.shinobiId) (notify('素材和剪辑要求都放进智能剪辑了。', 'info'), go('shinobi'))
  }
  const action = !s.plan
    ? { label: busy === 'write' ? '正在写分镜…' : '写分镜', disabled: !!busy, onClick: write }
    : !s.approvedAt
      ? { label: '分镜没问题', disabled: locked, onClick: () => run('ok', () => api().approve(id)) }
      : status === 'rendering'
        ? { label: `正在制作，完成 ${done} / ${count}`, disabled: true }
        : status === 'approved'
          ? { label: !left && s.doubts ? `有 ${s.doubts} 件要先核对积分` : done ? `制作剩下的 ${left} 件` : `制作 ${left} 件素材`, disabled: !!busy || !left, onClick: make }
          : s.editId
            ? { label: '打开剪辑', disabled: !!busy, onClick: () => openEdit(s.editId) }
            : { label: busy === 'cut' ? '正在剪…' : '剪成片子', disabled: !!busy, onClick: cut }
  const voice = voices.find((v) => v.id === s.plan?.voiceId)
  const facts = [
    ['网站', hostOf(s.url)],
    ['分镜', s.plan ? `${s.scenes.length} 个镜头，约 ${Math.round(s.plan.seconds)} 秒` : '还没有写'],
    ['旁白', s.plan ? voice?.name || '没有' : voices.find((v) => v.id === want.voiceId)?.name || '没有'],
    ['素材', s.plan ? `${done} / ${count}` : '写完分镜再定']
  ]
  const working = ['write', 'cut', 'shinobi'].includes(busy)
  return (
    <div className="sizzle create-v2 flow-page">
      <Stage compact effect="film" art="sizzle" help="sizzle-project" title={s.name} kicker={`网站宣传片 · ${SHAPES.find(([k]) => k === s.format)[1]} ${s.format}`} back={{ label: '网站宣传片', onClick: back }} />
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
          {s.plan && (
            <Step n={3} title="分镜" sub="按顺序播放，都能改。改过之后要重新确认，没改的素材会留着。片尾的标志、按钮文字和网址会自动加上。" done={s.approvedAt ? '已确认' : false}>
              <div className="sz-scenes">
                {s.scenes.map((sc, i) => (
                  <Scene key={sc.id} sc={sc} i={i} n={s.scenes.length} s={s} voice={!!s.plan.voiceId} locked={locked} set={(patch) => scenes((l) => l.map((x) => (x.id === sc.id ? { ...x, ...patch } : x)))} move={(d) => scenes((l) => (l.splice(i + d, 0, ...l.splice(i, 1)), l))} remove={() => scenes((l) => l.filter((x) => x.id !== sc.id))} redo={(key) => run('redo', () => api().redo(id, key))} />
                ))}
              </div>
              <div className="sz-add">
                <span className="small dim">再加一个</span>
                {KINDS.map(([k, label]) => (
                  <button key={k} className="btn btn-small" disabled={locked} onClick={() => scenes((l) => [...l, k === 'screen' ? { kind: k, seconds: 2.5, capture: s.captures[0].name } : k === 'title' ? { kind: k, seconds: 2, text: s.name } : { kind: k, seconds: k === 'h3' ? 5 : 3, prompt: '写一写这个画面里有什么' }])}>
                    {label}
                  </button>
                ))}
              </div>
              <div className="sz-music">
                <label className="create-field">
                  <span className="create-label">配乐</span>
                  <SaveText rows={2} className="prompt" value={s.plan.music.caption} disabled={locked} onSave={(caption) => save({ music: { caption } })} />
                </label>
                {s.music.piece?.file && <audio controls preload="none" src={fileUrl(s.music.piece.file)} />}
                <Said piece={s.music.piece} redo={() => run('redo', () => api().redo(id, 'music'))} locked={locked} />
              </div>
              {todo.images > 0 && s.approvedAt && (
                <label className="create-field">
                  <span className="create-label">画面用哪个图片模型</span>
                  <PainterSelect list={painters} value={painter?.id} onChange={setModel} />
                </label>
              )}
              {(
                <div className="row-actions">
                  {s.editId && ['ready', 'editing'].includes(status) && (
                    <button className="btn btn-small" disabled={!!busy} onClick={cut}>
                      {busy === 'cut' ? '正在剪…' : '重新剪一版'}
                    </button>
                  )}
                  <Gated notify={notify} why={!['ready', 'editing'].includes(status) && '等上面的画面、旁白和配乐都做好，才能交给它剪。'} disabled={!!busy} onClick={s.shinobiId ? () => go('shinobi') : shinobi}>
                    {s.shinobiId ? '到智能剪辑里看' : '交给智能剪辑来剪'}
                  </Gated>
                </div>
              )}
            </Step>
          )}
          <Step n={2} title="想要什么样的片子" sub="文字模型只用网站上真有的说法来写，不编数字和好评。" done={s.plan ? '已写好' : false}>
            <textarea className="prompt" rows={3} value={want.idea} disabled={locked} aria-label="想突出什么" placeholder="可以空着。例如：突出上手快，给第一次创业的人看，节奏轻快一些。" onChange={(e) => set({ idea: e.target.value })} />
            <div className="tool-rows">
              <span className="row-label">时长</span>
              <Segments label="时长" items={LENGTHS} value={want.seconds} disabled={locked} onPick={(seconds) => set({ seconds })} />
              <span className="row-label">旁白</span>
              <select value={want.voiceId} disabled={locked} aria-label="谁来念旁白" onChange={(e) => (set({ voiceId: e.target.value }), s.plan?.voiceId && e.target.value && save({ voiceId: e.target.value }))}>
                <option value="">不要旁白</option>
                {voices.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </div>
            {!voices.length && <p className="small dim">想要旁白，先到“声音 → 音色”里做一个声音。</p>}
            {s.plan && (
              <button className="btn btn-small sz-again" disabled={locked} onClick={write}>
                {busy === 'write' ? '正在写…' : '重新写分镜'}
              </button>
            )}
          </Step>
          <Step n={1} title="你的网站" sub="片子用的都是这里存下的真实画面、颜色和文案。" done="已存下">
            <div className="sz-site">
              <img className="sz-hero" src={fileUrl(s.captures[0].file)} alt="网站首屏" />
              <div className="sz-kit">
                <h3>{s.site.title || s.name}</h3>
                {s.site.description && <p className="small dim">{s.site.description}</p>}
                <div className="sz-swatches" aria-label="网站的颜色">
                  {s.site.colors.map((c) => (
                    <span key={c} className="sz-swatch" style={{ background: c }} title={c} />
                  ))}
                </div>
                {s.logo && <img className="sz-logo" src={fileUrl(s.logo)} alt="标志" />}
              </div>
            </div>
            <div className="sz-strip">
              {s.captures.slice(1).map((c) => (
                <figure key={c.name}>
                  <img src={fileUrl(c.file)} alt={c.what} loading="lazy" />
                  <figcaption className="small dim">{nth(c.name)}</figcaption>
                </figure>
              ))}
            </div>
          </Step>
        </div>
        <Summary label="宣传片" kind={s.format} frame={<SummaryFrame aspect={s.format} src={fileUrl(s.captures[0].file)} />} facts={facts} action={action} note={working && said ? said : status === 'rendering' ? '可以先去做别的，做好了会提醒你。' : s.cut ? `剪好了，${s.cut.seconds} 秒${s.cut.bpm ? `，按每分钟 ${s.cut.bpm} 拍切换` : ''}。` : null} />
      </div>
      <SummaryDock facts={facts.slice(0, 2)} action={action} />
    </div>
  )
}

// What a piece says about itself: being made, or why it wasn't; one that's there can be made again
function Said({ piece, redo, locked, what = '这一件' }) {
  if (!piece) return null
  if (inDoubt(piece.error))
    return (
      <span className="small err">
        {piece.error}{' '}
        <button className="link-btn small" disabled={locked} onClick={redo}>
          核对过了，下次重做
        </button>
      </span>
    )
  if (piece.status === 'error' || piece.status === 'cancelled') return <span className="small err">{piece.error || '没有做成。'}点右边的按钮可以重新制作。</span>
  if (piece.status !== 'success') return <span className="small dim">正在制作…</span>
  return (
    <button className="link-btn small" disabled={locked} onClick={redo} title={`拿掉${what}，下次制作时重做`}>
      不满意，重做{what === '这一件' ? '' : what}
    </button>
  )
}

function Scene({ sc, i, n, s, voice, locked, set, move, remove, redo }) {
  const pic = sc.picture || (sc.kind === 'image' && sc.piece?.file)
  return (
    <article className="sz-scene">
      <div className="sz-media" style={{ '--ar': s.format.replace(':', ' / '), background: sc.kind === 'title' ? s.site.colors[0] && '#0b0b0b' : undefined }}>
        {sc.kind === 'title' ? <span className="sz-title">{sc.text}</span> : pic ? <img src={fileUrl(pic)} alt="" loading="lazy" /> : sc.piece?.file ? <video src={`${fileUrl(sc.piece.file)}#t=0.3`} controls preload="metadata" /> : <span className="sq-n">{i + 1}</span>}
      </div>
      <div className="sz-text">
        <header>
          <b>
            {i + 1}. {KIND[sc.kind]}
          </b>
          <label className="sz-secs small dim">
            <SaveText type="number" className="tool-num" min={sc.kind === 'h3' ? 4 : 1} max={15} step={sc.kind === 'h3' ? 1 : 0.5} value={sc.seconds} aria-label={`第 ${i + 1} 个镜头多少秒`} disabled={locked} onSave={(v) => set({ seconds: Number(v) })} /> 秒
          </label>
          <span className="sq-tools">
            <button className="mv-nav" disabled={locked || i === 0} onClick={() => move(-1)} aria-label="往前移">
              ↑
            </button>
            <button className="mv-nav" disabled={locked || i === n - 1} onClick={() => move(1)} aria-label="往后移">
              ↓
            </button>
            <button className="mv-nav" disabled={locked || n < 3} onClick={remove} aria-label="删掉这个镜头">
              ×
            </button>
          </span>
        </header>
        {sc.kind === 'screen' && (
          <select value={sc.capture} disabled={locked} aria-label="用哪张截图" onChange={(e) => set({ capture: e.target.value })}>
            {s.captures.map((c) => (
              <option key={c.name} value={c.name}>
                {nth(c.name)}
              </option>
            ))}
          </select>
        )}
        {(sc.kind === 'h3' || sc.kind === 'image') && <SaveText rows={3} className="prompt" value={sc.prompt} aria-label="画面" disabled={locked} onSave={(prompt) => set({ prompt })} />}
        <SaveText value={sc.text} placeholder={sc.kind === 'title' ? '大字写什么' : '配一行小字，可以空着'} aria-label="字幕" disabled={locked} onSave={(text) => set({ text })} />
        {voice && <SaveText value={sc.voice} placeholder="旁白，可以空着" aria-label="旁白" disabled={locked} onSave={(v) => set({ voice: v })} />}
        {sc.doubts.length > 0 && <span className="small err">网站上没有这样说：{sc.doubts.join('、')}。请核对。</span>}
        {(sc.kind === 'h3' || sc.kind === 'image') && <Said piece={sc.piece} locked={locked} redo={() => redo(sc.id)} />}
        {sc.said?.file && <audio controls preload="none" src={fileUrl(sc.said.file)} />}
        {sc.voice && <Said piece={sc.said} locked={locked} what="旁白" redo={() => redo(`voice:${sc.id}`)} />}
      </div>
    </article>
  )
}
