import { confirmSpend } from './Spend'
import { useEffect, useMemo, useState } from 'react'
import Stage from './Stage'
import { Step, Summary, SummaryDock, SummaryFrame, ToolFlow } from './FlowKit'
import ModelPicker from './ModelPicker'
import PromptWriter from './PromptWriter'
import { openProviders, useRelayKey } from './Providers'
import { modelOf, PROVIDERS, pickRoute, readyRoutes, routeLine, stillChecking, takesPictures } from '../providers'
import { renderPopupOn, startRender } from '../renders'
import { useRelayTools } from '../relayRun'
import { enginePoints, fitLength, fitTier, lengthsOf, pointsWords, priceAt } from '../../../service/videoedits'
import { LENGTH } from '../../../service/filmmodels'
import { fileUrl } from './edit/model'
import { inChinese, wordsFor } from '../../../service/bible'
import { ANIME_DEFAULT_LOOK, ANIME_DRAWINGS, ANIME_ENGINES, ANIME_LANGUAGES, ANIME_PALETTES, ANIME_STYLES, ANIME_TEMPOS, animeLookLines } from '../../../service/anime'

// Anime (anime.js): one look for every scene, on the relay's video models. A scene runs like any other paid take:
// priced first, confirmed once, its takes on the shot page, each take re-timed on this PC to the look's drawings per
// second.
// On the tool-page template (all-pages redesign, step 8): The look (the 8 pictured styles, the finer controls under
// More), The scene, Drawn by (the model picker, with each one's limits), What you get, and Your
// scene with the one button.

const KEEP = 'iv-anime'
// each style's sample picture (assets/anime/<style>.webp: the same original heroine drawn in that style, by Codex,
// docs/iv-studio-anime/art)
const STYLE_ART = Object.fromEntries(Object.entries(import.meta.glob('../assets/anime/*.webp', { eager: true, import: 'default' })).map(([f, url]) => [f.split('/').pop().replace('.webp', ''), url]))
// each model's lengths, its qualities and how many pictures it takes on this relay. framesOnly: it takes no reference
// pictures there, so its two are the first and the last frame
const TIERS = { seedance: ['480p', '720p', '1080p'], happywan: ['480p', '720p', '1080p'], kling45: ['480p', '1080p'] }
function limitsOf(id, tools) {
  const [min, max] = lengthsOf(tools, id, LENGTH[id])
  const made = tools?.film?.[id]?.tiers
  const tiers = made?.length ? TIERS[id].filter((t) => made.includes(t)) : TIERS[id]
  const framesOnly = !takesPictures(id, tools)
  return { min, max, tiers, framesOnly, pictures: framesOnly ? 2 : Math.min(9, tools?.film?.[id]?.most?.picture ?? 9) }
}
const SHAPES = ['16:9', '9:16', '1:1']
// pictures: what is in the scene; frames: the first and the last frame, for a model that takes nothing else (null: none
// chosen yet). seconds and tier are what the person chose, whatever the model picked now can do.
const START = { look: ANIME_DEFAULT_LOOK, engine: 'seedance', payer: null, seconds: 8, aspect: '16:9', previews: 1, tier: '720p', character: 'none', pictures: [], frames: null, opening: false, prompt: '', projectName: '' }

function load() {
  try {
    const kept = JSON.parse(localStorage.getItem(KEEP) || 'null')
    return kept ? { ...START, ...kept, ...(['seedance', 'happywan', 'kling45'].includes(kept.engine) ? {} : { engine: 'seedance' }), look: { ...ANIME_DEFAULT_LOOK, ...(kept.look || {}) } } : START
  } catch {
    return START
  }
}

export default function Anime({ characters = [], notify, openShot, go }) {
  const [form, setForm] = useState(load)
  const set = (patch) => setForm((f) => ({ ...f, ...patch }))
  const setLook = (patch) => setForm((f) => ({ ...f, look: { ...f.look, ...patch } }))
  useEffect(() => {
    const { prompt, ...rest } = form
    localStorage.setItem(KEEP, JSON.stringify({ ...rest, prompt }))
  }, [form])

  // the providers set up in Settings → Providers, as Create reads them
  const status = { falKey: useRelayKey() }
  const route0 = pickRoute(form.engine, status)
  const routes = readyRoutes(form.engine, status)
  const checking = stillChecking(form.engine, status)
  const tools = useRelayTools()
  const missing = !!(tools && !tools.film?.[form.engine])
  useEffect(() => {
    const other = missing && ANIME_ENGINES.find((id) => tools.film?.[id])
    if (other) set({ engine: other, payer: null })
  }, [missing])
  const route = missing ? null : route0
  const payer = route?.payer || null
  const lim = limitsOf(form.engine, tools)

  // The scene as this model takes it: its own lengths, qualities and pictures. What it can't use stays in the form, so
  // picking another model brings it back.
  const [seconds] = fitLength(form.seconds, null, [lim.min, lim.max])
  const [tier] = fitTier(form.tier, null, lim.tiers)
  const opening = form.opening && form.pictures.length <= 2
  const pictures = (lim.framesOnly ? form.frames || (opening ? form.pictures : []) : form.pictures).slice(0, lim.pictures)
  const unused = lim.framesOnly ? (form.frames || !opening ? form.pictures.length : 0) : form.pictures.length - pictures.length
  const setPictures = (list) => set(lim.framesOnly ? { frames: list } : { pictures: [...list, ...form.pictures.slice(lim.pictures)] })

  const mode = !pictures.length ? 'text' : lim.framesOnly || opening ? 'frames' : 'reference'
  const media = pictures.map((file) => ({ kind: 'picture', file }))
  const request = useMemo(
    () => ({
      engine: form.engine,
      mode,
      prompt: form.prompt,
      seconds,
      aspect: form.aspect,
      previews: form.previews,
      character: form.character,
      media,
      payer: payer || undefined,
      tier,
      anime: form.look
    }),
    [form, mode, payer, seconds, tier, pictures.join('\n')]
  )

  const [busy, setBusy] = useState(false)
  const [typing, setTyping] = useState(null) // the length while it is being typed: "1" on the way to "12" stays as it is
  async function addPictures() {
    const files = await window.ivstudio.files.pick('picture')
    if (!files?.length) return
    const room = lim.pictures - pictures.length
    setPictures([...pictures, ...files.slice(0, room)])
    if (files.length > room) notify(`${modelOf(form.engine).name} ${lim.framesOnly ? '只收首帧和尾帧两张图' : `最多收 ${lim.pictures} 张图片`}，多出来的 ${files.length - room} 张没有放进来。`)
  }
  async function hunt() {
    if (!form.prompt.trim()) return notify('Write the scene first (or let Write it for me write it).')
    setBusy(true)
    try {
      const price = await window.ivstudio.render.price(request)
      const spend = await confirmSpend(price)
      if (!spend) return
      const job = await window.ivstudio.render.previews({ ...request, projectName: form.projectName.trim() || form.prompt.trim().slice(0, 40), spend })
      openShot(job.projectId)
      startRender({ kind: 'video', job, projectId: job.projectId, name: form.projectName.trim() || null })
      if (!renderPopupOn()) notify('Anime takes started. They appear on the shot page as they finish.', 'info')
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy(false)
    }
  }

  const char = characters.find((c) => c.id === form.character)
  const drawing = ANIME_DRAWINGS.find((d) => d.fps === Number(form.look.drawings))
  const style = ANIME_STYLES.find((x) => x.id === form.look.style)
  const palette = ANIME_PALETTES.find((x) => x.id === form.look.palette)
  const tempo = ANIME_TEMPOS.find((x) => x.id === form.look.tempo)
  const language = ANIME_LANGUAGES.find(([c]) => c === form.look.language)
  const engineModels = ANIME_ENGINES.map((id) => {
    const m = modelOf(id)
    const l = limitsOf(id, tools)
    const none = (!readyRoutes(id, status).length && !stillChecking(id, status)) || !!(tools && !tools.film?.[id])
    return {
      id,
      name: m.name,
      tag: id === START.engine ? 'Default' : null,
      line: l.framesOnly ? `${l.min} 到 ${l.max} 秒，图片只能当首帧和尾帧` : `${l.min} to ${l.max} s, up to ${l.pictures} pictures`,
      good: m.good,
      group: 'online',
      runs: 'paid',
      cost: none ? '中转站里还没有这个模型' : priceAt(tools, id, fitTier(form.tier, null, l.tiers)[0]),
      sample: m.sample,
      facts: [
        ['Length', `${l.min} to ${l.max} s`],
        ['Pictures', l.framesOnly ? '首帧和尾帧' : `Up to ${l.pictures}`],
        ['Quality', l.tiers.join('、')],
        ['Runs on', routeLine(id, status)]
      ],
      unset: none,
      setup: () => (
        <p className="small">
          先在中转站上架这个模型，再到设置里点“保存并刷新模型”。{' '}
          <button className="btn btn-small btn-primary" onClick={() => openProviders(go)}>
            去设置
          </button>
        </p>
      )
    }
  })
  const takes = `${form.previews} take${form.previews > 1 ? 's' : ''}`
  const cost = pointsWords(enginePoints(tools, form.engine, Array(form.previews).fill(seconds), tier))
  const facts = [
    ['Look', style?.name || form.look.style],
    ['Drawn by', modelOf(form.engine).name],
    ['通过', route ? PROVIDERS[route.provider].short : checking ? '正在检查…' : '未接入'],
    ['费用', cost],
    ['Then', 'Pick a take on the shot page']
  ]
  const inout = {
    input: [window.yyZh?.(style?.name || 'A look') ?? style?.name, char ? char.name : null, pictures.length ? `${pictures.length} 张图片` : null].filter(Boolean).join('、'),
    output: `${form.previews} 条备选，${seconds} 秒，${form.aspect}，${tier}`
  }
  const action = {
    label: busy ? 'Pricing…' : !route ? (checking ? '正在检查中转站…' : '中转站里没有这个模型') : !form.prompt.trim() ? 'Write the scene first' : `Make ${takes}`,
    disabled: busy || !route || !form.prompt.trim(),
    onClick: hunt
  }
  return (
    <div className="anime-page create-v2 flow-page">
      <Stage compact effect="petals" art="anime" help="anime" title="Anime" kicker="Hand-drawn scenes, one look for the whole story" back={go && { label: 'Workflows', onClick: () => go('workflows') }}>
        <ToolFlow input="A look and a scene in words" output="Drawn scenes that all match" runs="paid" />
      </Stage>

      <div className="create-layout">
        <div className="create-steps">
          <Step n={1} title="The look" sub="Pick it once. Every scene uses it." done={style?.name || false}>
            <div className="anime-styles" role="radiogroup" aria-label="Style">
              {ANIME_STYLES.map((s) => (
                <button key={s.id} role="radio" aria-checked={form.look.style === s.id} className={`anime-style ${form.look.style === s.id ? 'on' : ''}`} onClick={() => setLook({ style: s.id })}>
                  <span className="anime-style-pic" aria-hidden="true">{STYLE_ART[s.id] ? <img src={STYLE_ART[s.id]} alt="" loading="lazy" /> : null}</span>
                  <span className="anime-style-text">
                    <span className="anime-style-name">{s.name}</span>
                    <span className="small dim">{s.about}</span>
                  </span>
                </button>
              ))}
            </div>
            <details className="pk-fold anime-finer">
              <summary>
                <b>The look, finer</b>{' '}
                <span className="dim">
                  · {palette?.name || form.look.palette}, {drawing?.name || form.look.drawings} drawings a second, {tempo?.name || form.look.tempo} tempo, dialogue {language ? language[1].toLowerCase() : form.look.language}, {form.look.sound !== false ? 'sound kept' : 'no sound'}
                </span>
              </summary>
              <div className="pk-fold-body">
                <div className="create-grid">
                  <div className="create-field">
                    <span className="create-label mono">Palette</span>
                    <div className="segmented wrap">
                      {ANIME_PALETTES.map((p) => (
                        <button key={p.id} className={`anime-palette ${form.look.palette === p.id ? 'on' : ''}`} onClick={() => setLook({ palette: p.id })}>
                          {p.colors?.length ? (
                            <span className="anime-swatches" aria-hidden="true">
                              {p.colors.map((c) => (
                                <i key={c} style={{ background: c }} />
                              ))}
                            </span>
                          ) : null}
                          {p.name}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="create-field">
                    <span className="create-label mono">Drawings per second</span>
                    <div className="segmented">
                      {ANIME_DRAWINGS.map((d) => (
                        <button key={d.fps} className={Number(form.look.drawings) === d.fps ? 'on' : ''} onClick={() => setLook({ drawings: d.fps })} title={d.about}>
                          {d.name}
                        </button>
                      ))}
                    </div>
                    <div className="anime-fps-demo" aria-hidden="true">
                      <i key={form.look.drawings} style={{ animationTimingFunction: `steps(${Number(form.look.drawings)}, end)` }} />
                    </div>
                    <span className="dim small">{drawing?.about}. Applied on your PC after each take, free.</span>
                  </div>
                  <div className="create-field">
                    <span className="create-label mono">Tempo</span>
                    <div className="segmented wrap">
                      {ANIME_TEMPOS.map((t) => (
                        <button key={t.id} className={form.look.tempo === t.id ? 'on' : ''} onClick={() => setLook({ tempo: t.id })}>
                          {t.name}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="create-field">
                    <label className="create-label mono" htmlFor="anime-lang">
                      Dialogue in
                    </label>
                    <select id="anime-lang" value={form.look.language} onChange={(e) => setLook({ language: e.target.value })}>
                      {ANIME_LANGUAGES.map(([c, name]) => (
                        <option key={c} value={c}>
                          {name}
                        </option>
                      ))}
                    </select>
                    <label className="anime-check small">
                      <input type="checkbox" checked={form.look.sound !== false} onChange={(e) => setLook({ sound: e.target.checked })} /> Keep the sound
                    </label>
                  </div>
                </div>
                <details className="anime-words small dim">
                  <summary>What every scene’s prompt says about the look</summary>
                  <p>{animeLookLines(form.look, !form.prompt.trim() || inChinese(form.prompt))}</p>
                </details>
              </div>
            </details>
          </Step>

          <Step n={2} title="The scene" sub="Who’s in it and what happens. The look is added when it goes." done={form.prompt.trim() ? 'Written' : false}>
            <div className="create-field">
              <span className="create-label mono">Who’s in it</span>
              <div className="segmented wrap">
                <button className={form.character === 'none' ? 'on' : ''} onClick={() => set({ character: 'none' })}>
                  Nobody saved
                </button>
                {characters.map((c) => (
                  <button key={c.id} className={form.character === c.id ? 'on' : ''} onClick={() => set({ character: c.id })}>
                    {c.name}
                  </button>
                ))}
              </div>
              {char && (lim.framesOnly || mode === 'frames') && (
                <span className="dim small">{lim.framesOnly ? `你的中转站里，${modelOf(form.engine).name} 不收参考图` : '从首帧开始拍时不收别的图片'}，{char.name} 只按{wordsFor(char) ? '外貌描述' : '名字'}来画。{lim.framesOnly ? '想要长得像，换 HappyWan 或 Seedance。' : ''}</span>
              )}
            </div>
            <div className="create-field">
              <span className="create-label mono">
                Pictures <span className="dim">{lim.framesOnly ? `· ${modelOf(form.engine).name} 只收首帧和尾帧` : `· up to ${lim.pictures} for ${modelOf(form.engine).name}`}</span>
              </span>
              <div className="anime-pictures">
                {pictures.map((f) => (
                  <span key={f} className="anime-picture">
                    <img src={fileUrl(f)} alt="" />
                    <button className="link-btn small" aria-label="Remove picture" onClick={() => setPictures(pictures.filter((x) => x !== f))}>
                      ×
                    </button>
                  </span>
                ))}
                {pictures.length < lim.pictures && (
                  <button className="btn btn-small" onClick={addPictures}>
                    + Add pictures
                  </button>
                )}
              </div>
              {unused > 0 && (
                <span className="small pink">
                  {lim.framesOnly ? `前面放的 ${unused} 张参考图 ${modelOf(form.engine).name} 用不上，这次不会发送。` : `${modelOf(form.engine).name} 只收前 ${lim.pictures} 张，后面 ${unused} 张这次不会发送。`}先给你留着，换个模型还在。
                </span>
              )}
              {form.pictures.length > 0 && form.pictures.length <= 2 && !lim.framesOnly && (
                <label className="anime-check small">
                  <input type="checkbox" checked={form.opening} onChange={(e) => set({ opening: e.target.checked })} /> Open on the first picture{form.pictures.length === 2 ? ' and end on the second' : ''}
                </label>
              )}
              <span className="dim small">{mode === 'frames' ? 'The scene opens on that frame, redrawn in the look.' : pictures.length ? 'Characters, things or places to draw in the look.' : lim.framesOnly ? '可选：放一张图当开头的画面，再放一张当结尾的画面。' : 'Optional: characters, things or places to draw in the look.'}</span>
            </div>

            <PromptWriter
              keep="anime:writer"
              context={{ engine: form.engine, mode, seconds, aspect: form.aspect, character: form.character, with: [], media, voiceLine: null, anime: form.look }}
              current={form.prompt}
              names={char ? [char.name, 'Someone'] : ['Someone', ...characters.map((c) => c.name)]}
              onWritten={(prompt) => set({ prompt })}
              notify={notify}
              go={go}
            />
            <label className="create-label mono" htmlFor="anime-prompt">
              The scene’s prompt <span className="dim">· the look is added when it goes</span>
            </label>
            <textarea id="anime-prompt" className="anime-prompt" rows={6} value={form.prompt} placeholder="What happens, the camera, and any lines in quotes" onChange={(e) => set({ prompt: e.target.value })} />
            <div className="create-field">
              <label className="create-label mono" htmlFor="anime-name">
                Shot name <span className="dim">· optional</span>
              </label>
              <input id="anime-name" value={form.projectName} placeholder="e.g. Rooftop chase, scene 1" onChange={(e) => set({ projectName: e.target.value })} />
            </div>
          </Step>

          <Step n={3} title="Drawn by" sub="由中转站里的模型生成。">
            <ModelPicker title="Who draws it" models={engineModels} value={form.engine} onPick={(id) => set({ engine: id, payer: null })} />
            {routes.length > 1 && (
              <div className="create-field">
                <span className="create-label mono">通过</span>
                <div className="segmented">
                  {routes.map((r) => (
                    <button key={r.payer} className={payer === r.payer ? 'on' : ''} onClick={() => set({ payer: r.payer })}>
                      {PROVIDERS[r.provider].short}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {!route && !checking ? (
              <p className="small">
                中转站里还没有 {modelOf(form.engine).name}。<button className="link-btn" onClick={() => openProviders(go)}>去设置</button>
              </p>
            ) : (
              <p className="small dim">费用由你的中转站扣，开始前会先报价。</p>
            )}
          </Step>

          <Step n={4} title="What you get">
            <div className="create-grid">
              <div className="create-field">
                <label className="create-label mono" htmlFor="anime-seconds">
                  {`Length · ${lim.min} to ${lim.max} s`}
                </label>
                <input id="anime-seconds" type="number" min={lim.min} max={lim.max} value={typing ?? seconds} onChange={(e) => (setTyping(e.target.value), Number(e.target.value) >= lim.min && set({ seconds: Number(e.target.value) }))} onBlur={() => (Number(typing) > 0 && set({ seconds: Number(typing) }), setTyping(null))} />
              </div>
              <div className="create-field">
                <span className="create-label mono">Shape</span>
                <div className="segmented">
                  {SHAPES.map((a) => (
                    <button key={a} className={form.aspect === a ? 'on' : ''} onClick={() => set({ aspect: a })}>
                      {a}
                    </button>
                  ))}
                </div>
              </div>
              {lim.tiers.length > 1 && (
                <div className="create-field">
                  <span className="create-label mono">Quality</span>
                  <div className="segmented">
                    {lim.tiers.map((t) => (
                      <button key={t} className={tier === t ? 'on' : ''} onClick={() => set({ tier: t })}>
                        {t}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div className="create-field">
                <span className="create-label mono">Takes</span>
                <div className="segmented">
                  {[1, 2, 3].map((n) => (
                    <button key={n} className={form.previews === n ? 'on' : ''} onClick={() => set({ previews: n })}>
                      {n}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <p className="anime-run dim small">开始前会再确认一次费用。拍好的备选在镜头页里挑。</p>
          </Step>
        </div>

        <Summary label="Your scene" kind={style?.name} inout={inout} frame={<SummaryFrame aspect={form.aspect} src={STYLE_ART[form.look.style] || null} tag={modelOf(form.engine).name} />} facts={facts} action={action} />
      </div>
      <SummaryDock facts={facts} action={action} />
    </div>
  )
}
