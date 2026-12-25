import { reducedMotion } from '../a11y'
import { fileUrl as exampleUrl } from './WorkflowExample'
import { useEffect, useRef, useState } from 'react'
import Stage from './Stage'
import { ToolShelf, ShelfTile, Step, Choices, Summary, SummaryDock, SummaryFrame, ToolFlow, WorkflowNeeds } from './FlowKit'
import { RunsDot } from './PageKit'
import { AspectTiles } from './CreateKit'
import TileDelete from './TileDelete'
import { fileUrl } from './edit/model'
import { askAgent, useAgentName } from './ChatPanel'

const ASPECTS = [
  ['16:9', 1280, 720],
  ['9:16', 1080, 1920],
  ['1:1', 1080, 1080]
]
const RUNNING = ['running', 'queued']
// a film's status as one pill (PageKit's STATUS colours), from what the list knows: a finished render, renders that
// haven't finished, media in, or nothing yet
const pill = (p) => (p.cover ? ['done', 'Rendered'] : p.renders ? ['next', 'No finished render'] : p.assets ? ['next', `${p.assets} media in`] : ['next', 'No media yet'])
// The engine's ready-made styles in Chinese (their names and words come from the engine in English). A style it adds
// later shows in its own words until it gets a line here.
const STYLE_ZH = {
  'beat-montage': ['卡点混剪', '跟着音乐的节拍切镜头，重拍处推近，高潮处加音效。', '要有音乐；3 段以上素材'],
  'neon-beat': ['霓虹卡点', '卡点混剪，加上冷色霓虹调色、辉光和色散。', '要有音乐；3 段以上素材；夜景最合适'],
  'photocopy-zine': ['复印小报', '按小节切镜头，高反差的复印机质感，带颗粒。', '2 段以上素材；音乐可有可无'],
  'noir-portrait': ['黑白人像', '黑白画面缓慢推近，上下加遮幅，最后闪白收尾。', '1 段以上素材；有人脸的最合适'],
  'travel-diary': ['旅行日记', '暖金色调缓慢推近，带一点漏光，满画幅。', '2 段以上拍地方的素材'],
  'tape-memories': ['录像带回忆', '家用录像带的质感，缓慢推近。', '2 段以上素材；随手拍的最合适'],
  'split-collage': ['分屏拼贴', '两段素材并排贴在纸上，再接抠出来的镜头。', '2 段素材'],
  'ramp-freeze': ['变速定格', '速度慢下来，定格在一帧上，闪一下，再缓慢推近。', '1 段有动作的素材'],
  'dreamy-slowmo': ['梦幻慢动作', '变速定格，加上柔光和桃色漏光。', '1 段有动作的素材'],
  'face-strobe': ['人脸频闪', '镜头锁定人脸，来回倒放，加一下频闪。', '1 段拍到人脸的素材'],
  'lyric-type': ['歌词字幕', '把你写的字三个词一组，跟着镜头逐字打在画面上。', '要写屏幕上的字；1 段以上素材'],
  'glitch-drop': ['故障转场', '半小节一切，转场带故障效果和红蓝错位。', '2 段以上素材；音乐可有可无']
}
const styleName = (x) => STYLE_ZH[x.name]?.[0] || x.title
// a style that puts the person's words on screen (the others ignore them)
const usesWords = (x) => x?.family === 'timed_type'
const FLOW = { input: 'Pictures, clips and sound', output: 'A finished edit, cut on the beat', runs: 'agent', runsLabel: '一键风格不花钱' }

// Set up the engine once, then films: create one or open one.
export function ShinobiList({ openShinobi, notify, go }) {
  const [st, setSt] = useState(null)
  const [list, setList] = useState([])
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [log, setLog] = useState([])
  const [dir, setDir] = useState(null) // the example videos
  const load = () => window.ivstudio.shinobi.status().then((s) => (setSt(s), s.installed && window.ivstudio.shinobi.projects().then(setList)))
  useEffect(() => {
    load()
    window.ivstudio.app.info().then((i) => setDir(i.examplesDir || null), () => {})
    return window.ivstudio.shinobi.onLog((l) => setLog((x) => [...x.slice(-40), l]))
  }, [])
  async function install() {
    setBusy(true)
    try {
      await window.ivstudio.shinobi.install()
      await load()
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy(false)
    }
  }
  async function create() {
    try {
      openShinobi((await window.ivstudio.shinobi.create(name.trim())).project_id)
    } catch (err) {
      notify(err.message)
    }
  }
  if (!st) return null
  return (
    <div className="shinobi flow-page">
      <Stage compact effect="slash" art="shinobi" title="Shinobi" kicker="Workflows · Edits your agent cuts" back={go && { label: 'Workflows', onClick: () => go('workflows') }}>
        <ToolFlow {...FLOW} />
        {st.installed && (
          <div className="stage-panel">
            <input value={name} placeholder="Name your film, e.g. Theo teaser" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && name.trim() && create()} aria-label="Film name" />
            <button className="btn btn-primary" disabled={!name.trim()} onClick={create}>
              Start a film
            </button>
          </div>
        )}
        <WorkflowNeeds page="shinobi" />
      </Stage>

      {/* the engine, once, beside what it makes */}
      {!st.installed && (
        <section className="sh-setup">
          {dir && <video className="sh-setup-clip" src={exampleUrl(dir, 'shinobi.mp4')} poster={exampleUrl(dir, 'shinobi-3.webp')} muted loop playsInline autoPlay={!reducedMotion()} aria-hidden="true" />}
          <div className="sh-setup-words">
            <h2>素材放进来，直接出一条卡点成片</h2>
            <p className="dim">自动找节拍、切镜头、加变速和字幕动画，选一种风格就能出片，不花积分。</p>
            <button className="btn btn-primary" disabled={busy || !st.browser} onClick={install}>
              {busy ? '正在安装…' : '安装剪辑引擎'}
            </button>
            <p className="small dim">{st.browser ? '只装一次，约 440 MB，装在服务器上。' : '服务器上还没有 Chrome 或 Chromium，装好以后刷新这一页。'}</p>
          </div>
        </section>
      )}
      {busy && log.length > 0 && <pre className="code cloud-log">{log.join('\n')}</pre>}

      {st.installed && (
        <ToolShelf label="Your films" sub="Open one to carry on." count={list.length} empty="No films yet. Name one in the bar above.">
          {list.map((p) => (
            <ShelfTile
              key={p.id}
              onOpen={() => openShinobi(p.id)}
              media={p.cover ? <video src={`${fileUrl(p.cover)}#t=0.5`} muted preload="metadata" /> : <span className="shelf-empty-art">No render yet</span>}
              status={pill(p)}
              name={p.name}
              meta={[`${p.assets} media`, p.renders ? `${p.renders} render${p.renders === 1 ? '' : 's'}` : null].filter(Boolean)}
              del={<TileDelete name={p.name} keeps="Its renders go too (copy any you want to keep, or send them to Edit first). Your original files stay." notify={notify} onDelete={async () => (await window.ivstudio.shinobi.delete(p.id), setList(await window.ivstudio.shinobi.projects()))} />}
            />
          ))}
        </ToolShelf>
      )}
    </div>
  )
}

// One film: brief and media, a first cut from a recipe, the hand-off to an agent, renders.
export function ShinobiProject({ named, missing, projectId, notify, go }) {
  const [p, setP] = useState(null)
  const [presets, setPresets] = useState([])
  const [lib, setLib] = useState(null)
  const [brief, setBrief] = useState('')
  const [preset, setPreset] = useState(null)
  const [aspect, setAspect] = useState('16:9')
  const [seconds, setSeconds] = useState(8)
  const [text, setText] = useState('')
  const [previews, setPreviews] = useState([])
  const [busy, setBusy] = useState(null)
  const S = window.ivstudio.shinobi
  const load = () => S.project(projectId).then((x) => (setP(x), x))
  useEffect(() => {
    load().then((x) => (setBrief(x.brief), named('shinobi-film', projectId, x.name || x.title)), () => missing(projectId))
    S.presets().then((list) => (setPresets(list), setPreset(list[0]?.name)))
  }, [projectId])
  const agent = useAgentName()
  // the assistant may be the one cutting this film: whenever its chat moves, look at the film again, so a saved edit
  // and a started render show here without a reload (a running render then keeps itself up to date, below)
  const busyNow = useRef(null)
  useEffect(() => {
    let t = null
    const off = window.ivstudio.chat.onChange(() => {
      clearTimeout(t)
      // not while something the person started here is under way: its own result is the newer one
      t = setTimeout(() => !busyNow.current && load().catch(() => {}), 600)
    })
    return () => (clearTimeout(t), off?.())
  }, [projectId])
  const rendering = p?.renders.some((r) => RUNNING.includes(r.state))
  useEffect(() => {
    if (!rendering) return
    const h = setInterval(load, 2500)
    return () => clearInterval(h)
  }, [rendering])

  async function act(label, fn) {
    busyNow.current = label
    setBusy(label)
    try {
      return await fn()
    } catch (err) {
      notify(err.message)
    } finally {
      busyNow.current = null
      setBusy(null)
    }
  }
  if (!p) return null
  const visual = p.assets.filter((a) => a.kind !== 'audio')
  const music = p.assets.find((a) => a.kind === 'audio')
  const chosen = presets.find((x) => x.name === preset)
  const [, W, H] = ASPECTS.find((a) => a[0] === aspect)
  // A style that needs music says so ("needs music; 3+ clips"); "music optional" doesn't count.
  const needsMusic = chosen && /\bmusic\b/i.test(chosen.needs) && !/music optional/i.test(chosen.needs)
  // the style that types words on screen has nothing to type without them
  const needsWords = usesWords(chosen) && !text.trim()

  const lastRender = p.renders.find((r) => r.video) // the newest finished render (renders come newest first)
  const cover = lastRender ? { path: lastRender.video, kind: 'video' } : visual[0] ? { path: visual[0].path, kind: visual[0].kind } : null
  const facts = [
    ['Media', `${visual.length} picture${visual.length === 1 ? '' : 's'} or clip${visual.length === 1 ? '' : 's'}`],
    ['Sound', music ? music.name : 'none yet'],
    ['Style', chosen ? styleName(chosen) : 'none yet'],
    ['Edit', p.timeline ? `${p.timeline.seconds} s · ${p.timeline.shots} shots` : 'not built yet'],
    ['Renders', String(p.renders.length)]
  ]
  async function firstCut() {
    await act('Building the first cut', async () => {
      const r = await S.call('build_recipe', { project_id: projectId, family: chosen.name, asset_ids: visual.map((a) => a.id), music_asset_id: music?.id ?? null, text: usesWords(chosen) ? text.trim() : null, seconds, width: W, height: H, fps: 30 })
      const cur = await S.call('get_project', { project_id: projectId })
      await S.call('save_timeline', { project_id: projectId, timeline: r.timeline || r, revision: cur.revision ?? null })
      // the cut's own length: a song shorter than the asked seconds ends it sooner
      const total = (r.timeline || r)?.canvas?.frames || seconds * 30
      const frames = [0.1, 0.35, 0.6, 0.85].map((f) => Math.round(f * total))
      setPreviews((await S.call('preview_timeline', { project_id: projectId, frames })).preview_images || [])
      await load()
    })
  }
  async function render() {
    await act('Starting the render', async () => {
      await S.call('start_render', { project_id: projectId, request_id: `iv-${Date.now().toString(36)}` })
      await load()
    })
  }
  // What the site's assistant is told when the film is handed to it (the chat shows the person a short line instead).
  const agentBrief = `Cut this film with Smart Cut (智能剪辑): open_toolbox smartcut, then its tools through shinobi.

Project: "${p.name}" (project_id ${p.id}).
Media already imported:
${p.assets.map((a) => `- ${a.id}: ${a.kind}, ${a.name}`).join('\n') || '- none yet'}
${p.timeline ? `There is a saved timeline (${p.timeline.seconds} s) you can build on.` : 'No timeline yet.'}

What I want:
${brief.trim()}

Read the guides first (shinobi read_guide: agent, then timeline). Look at the media with preview_source before choosing shots, preview the timeline before rendering, and render with start_render. Tell me when it's ready; I'll watch it on this page.`

  const action = !p.timeline
    ? { label: busy === 'Building the first cut' ? 'Building…' : 'Build the first cut', disabled: !visual.length || !chosen || !!busy || (needsMusic && !music) || needsWords, onClick: () => firstCut() }
    : { label: rendering ? 'Rendering…' : 'Render the saved edit', disabled: rendering || !!busy, onClick: () => render() }
  // hand the film to the assistant: it opens beside the page and starts on it
  const canHand = !!agent && p.assets.length > 0 && !!brief.trim()
  const handToAgent = () => {
    S.saveBrief(projectId, brief)
    askAgent({ text: agentBrief, say: `用智能剪辑把“${p.name}”剪出来。我想要的是：${brief.trim()}`, send: true, raw: true })
  }
  const renderTile = (r) => (
    <div key={r.id} className="char-clip">
      {r.video ? <video className="char-video" src={fileUrl(r.video)} controls preload="metadata" /> : <div className="char-pending mono small dim">{RUNNING.includes(r.state) ? 'Rendering…' : r.error || r.state}</div>}
      <div className="row-actions">
        <span className="mono small dim">{r.requestId}</span>
        {r.video && (
          <>
            <button className="link-btn mono" onClick={() => act('Making an edit', async () => (await window.ivstudio.shinobi.addToEdit(r.video, p.name), notify('Added to a new edit on the Edit page.', 'info')))}>
              To Edit
            </button>
            <button className="link-btn mono" onClick={() => window.ivstudio.files.reveal({ path: r.video })}>
              Show
            </button>
          </>
        )}
      </div>
    </div>
  )
  const [newest, ...earlier] = p.renders

  return (
    <div className="shinobi create-v2 flow-page">
      <Stage compact effect="slash" art="shinobi" help="shinobi-film" title={p.name} kicker="Shinobi film" back={go && { label: 'All films', onClick: () => go('shinobi') }}>
        <ToolFlow {...FLOW} />
      </Stage>
      {busy && <p className="mono small dim">{busy}…</p>}

      <div className="create-layout">
        <div className="create-steps">
          <Step n={1} title="What you bring" sub="What the film is, and the pictures, clips and sound it's cut from." done={p.assets.length ? `${p.assets.length} item${p.assets.length === 1 ? '' : 's'}` : false}>
            <textarea rows={4} value={brief} placeholder="What's the film? Mood, pace, length, aspect, music, the words on screen…" onChange={(e) => setBrief(e.target.value)} onBlur={() => S.saveBrief(projectId, brief)} />
            <div className="media-actions">
              <button className="btn btn-small" onClick={() => act('Importing', async () => setP({ ...(await S.importFiles(projectId)), brief }))}>
                + Files
              </button>
              <button className="btn btn-small" onClick={async () => setLib(lib ? null : await window.ivstudio.edits.library())}>
                + IV Studio render
              </button>
            </div>
            {lib && (
              <div className="ed-lib shinobi-lib">
                {lib.slice(0, 40).map((item) => (
                  <button key={item.key} className="ed-lib-item" onClick={() => act('Importing', async () => (setP({ ...(await S.importRender(projectId, item)), brief }), setLib(null)))}>
                    <span>{item.label}</span>
                    <span className="mono dim small">{item.group}</span>
                  </button>
                ))}
              </div>
            )}
            {p.assets.length > 0 && (
              <div className="media-tiles">
                {p.assets.map((a) => (
                  <div key={a.id} className={`media-tile ${a.kind}`}>
                    <div className="media-thumb">
                      {a.kind === 'image' && <img src={fileUrl(a.path)} alt="" />}
                      {a.kind === 'video' && <video src={`${fileUrl(a.path)}#t=0.3`} muted preload="metadata" />}
                      {a.kind === 'audio' && <span className="media-wave">♪</span>}
                    </div>
                    <div className="media-meta">
                      <span className="mono pink">{a.kind}</span>
                      <span className="media-name" title={a.name}>
                        {a.name}
                      </span>
                      {a.kind === 'video' && (
                        <button className="link-btn mono small" onClick={() => act('Taking its sound', async () => setP({ ...(await S.importAudioOf(projectId, a.path)), brief }))}>
                          Use its sound as the soundtrack
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Step>

          <Step n={2} title="How" sub="选一种风格一键出初剪；或者交给助手，按你写的要求来剪。">
            <Choices label="Style" className="shinobi-presets" value={preset} onChange={setPreset} options={presets.map((x) => ({ id: x.name, name: styleName(x), about: STYLE_ZH[x.name]?.[1] || x.about, extra: STYLE_ZH[x.name] ? `需要：${STYLE_ZH[x.name][2]}` : `Needs ${x.needs}`, runs: 'free', runsLabel: 'Renders on your PC' }))} />
            <div className="sh-or mono small dim" aria-hidden="true">
              或者
            </div>
            <div className="sh-agent">
              <RunsDot runs="agent" label="交给助手：它按第 1 步里写的要求挑镜头、排节奏、加字，剪好后在这一页出片。助手用的文字模型按中转站的价格扣费。" />
              <button className="btn" disabled={!canHand} onClick={handToAgent}>
                让助手来剪
              </button>
            </div>
            {!canHand && agent !== undefined && <p className="small dim">{!agent ? '先在设置里接好中转站并选一个文字模型，助手才能用。' : !p.assets.length ? '先在第 1 步放进图片或片段。' : '先在第 1 步写下你想要什么样的片子。'}</p>}
          </Step>

          <Step n={3} title="What you get" sub={p.timeline ? 'Shape, length and words on screen. Render the saved edit, then send it to Edit or show it in its folder.' : 'Shape, length and words on screen for the first cut.'} done={newest?.video ? 'Rendered' : p.timeline ? 'First cut' : false}>
            <AspectTiles aspects={ASPECTS.map(([a]) => a)} value={aspect} onChange={setAspect} />
            <div className="create-grid">
              <label className="create-field">
                <span className="create-label mono">Seconds</span>
                <input className="mini" type="number" min={3} max={60} value={seconds} onChange={(e) => setSeconds(Number(e.target.value))} />
              </label>
              {usesWords(chosen) && (
                <label className="create-field">
                  <span className="create-label mono">屏幕上的字</span>
                  <input value={text} placeholder="例如：雨夜 码头 等一个人" onChange={(e) => setText(e.target.value)} />
                </label>
              )}
            </div>
            <div className="media-actions flow-left">
              <button className={`btn ${p.timeline ? 'btn-small' : 'btn-primary'}`} disabled={!visual.length || !chosen || !!busy || (needsMusic && !music) || needsWords} onClick={firstCut}>
                {p.timeline ? 'Build the first cut again' : 'Build the first cut'}
              </button>
            </div>
            {!visual.length && <p className="small dim">Add some pictures or clips in step 1 first.</p>}
            {visual.length > 0 && needsWords && <p className="small pink">“歌词字幕”要先写好屏幕上的字（上面那一栏）。</p>}
            {visual.length > 0 && needsMusic && !music && <p className="small pink">{`“${styleName(chosen)}”要跟着音乐剪：先加一段配乐（放进一个声音文件，或者在某个片段上点“用它的声音做配乐”）。`}</p>}
            {previews.length > 0 && (
              <div className="shinobi-previews">
                {previews.map((f) => (
                  <img key={f} src={fileUrl(f)} alt="" />
                ))}
              </div>
            )}
            {newest && <div className="char-clips">{renderTile(newest)}</div>}
          </Step>

          {(p.timeline || earlier.length > 0) && (
            <details className="pk-fold sh-more">
              <summary>
                <b>More</b> <span className="dim">{`· ${[p.timeline ? '已保存剪辑的细节' : null, earlier.length ? `更早的 ${earlier.length} 条成片` : null].filter(Boolean).join('、')}`}</span>
              </summary>
              <div className="pk-fold-body">
                {p.timeline && <p className="mono small dim">{`已保存的剪辑：${p.timeline.seconds} 秒 · ${p.timeline.width}×${p.timeline.height} · 每秒 ${p.timeline.fps} 帧 · ${p.timeline.shots} 个镜头 · ${p.timeline.texts} 处文字`}</p>}
                {earlier.length > 0 && <div className="char-clips">{earlier.map(renderTile)}</div>}
              </div>
            </details>
          )}
        </div>

        <Summary label="Your film" kind={aspect} inout={{ input: `Your brief and ${p.assets.length} item${p.assets.length === 1 ? '' : 's'}`, output: p.timeline ? `A ${p.timeline.seconds} s edit, ${aspect}` : `A ${seconds} s first cut, ${aspect}` }} frame={<SummaryFrame aspect={aspect} src={cover && fileUrl(cover.path)} video={cover && cover.kind !== 'image'} tag={p.timeline ? `${p.timeline.seconds} s edit` : null} />} facts={facts} action={action} />
      </div>
      <SummaryDock facts={facts} action={action} />
    </div>
  )
}
