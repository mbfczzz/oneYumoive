import { useEffect, useRef, useState } from 'react'
import { fileUrl } from './edit/model'
import { againRequest, imageState, isQuiet, isRunning, jobsState, jobTitle, nextSteps, noSet, publishRenders, readyWords, renderPopupOn as popupOn, revealMedia, setRenderPrefs, startRender, videoState } from '../renders'
import { ask } from './Confirm'
import { confirmSpend } from './Spend'
import { askPictures } from '../relayRun'
import { confirmPlan, LANES, modelWords, stageTone, statusTone, statusWords } from '../../../service/queuemath'
import { pointsWords } from '../../../service/videoedits'
import { queuedPoints, relayApi } from '../relayRun'
import Help from './Help'

// quiet now: Settings → Accessibility → Quiet hours, or editing full screen (the app's focus mode)
const quietNow = () => isQuiet(new Date(), !!document.querySelector('.app.app-focus'))

// The render hub, mounted once in App: a pop-up when a render starts (startRender in renders.js), a "ready" drop in the
// corner when it's done, on any page, and the reveal when that drop is clicked.
export default function RenderHub({ openShot, openImage, openTarget, notify, hideTray }) {
  const [renders, setRenders] = useState([]) // [{ key, kind, name, projectId, job, set, state, at }]
  const [popup, setPopup] = useState(null) // the key of the render the pop-up shows
  const [drops, setDrops] = useState([]) // keys ready to open
  const [opening, setOpening] = useState(null)
  const jobs = useRef({})
  const live = useRef([])
  live.current = renders
  // the queue (service/queue.js): what's lined up across this PC and the person's providers, shown in the tray
  const [queue, setQueue] = useState({ items: [], lanes: {} })
  useEffect(() => {
    const q = window.ivstudio.runQueue
    if (!q) return
    q.list().then(setQueue, () => {})
    const offUpdate = q.onUpdate((next) => setQueue(next))
    // a queued run that starts is followed like any render, without a pop-up for each
    const offStarted = q.onStarted((job) => startRender({ kind: 'video', job, projectId: job.projectId, quiet: true }))
    // a provider set up again (Settings → Providers): its held runs may start
    const resume = () => q.resume('fal').catch(() => {})
    window.addEventListener('iv:providers', resume)
    return () => (offUpdate(), offStarted(), window.removeEventListener('iv:providers', resume))
  }, [])

  // a render starts: follow it, and show the pop-up
  useEffect(() => {
    const start = (e) => {
      const d = e.detail || {}
      const ids = (d.jobs || []).map((j) => (typeof j === 'string' ? j : j?.id)).filter(Boolean)
      for (const j of d.jobs || []) if (j && typeof j === 'object' && j.id) jobs.current[j.id] = { ...j, ...(jobs.current[j.id] || {}) }
      const key = d.kind === 'image' ? `image:${d.set?.id}` : d.kind === 'jobs' ? `jobs:${ids.join(',')}` : d.kind === 'task' || d.kind === 'poll' ? `${d.kind}:${d.id || Date.now()}` : `video:${d.job?.id}`
      if (d.kind === 'image' ? !d.set?.id : d.kind === 'jobs' ? !ids.length : d.kind === 'task' ? !d.promise : d.kind === 'poll' ? !d.poll : !d.job?.id) return
      const watch = d.job?.id ? [d.job.id] : ids
      if (watch.length) window.ivstudio.jobs.watch(watch).catch(() => {})
      const r = { key, kind: d.kind, what: d.what || null, open: d.open || null, ids, poll: d.poll || null, name: d.name || d.set?.name || jobTitle((d.jobs || []).find((j) => j && typeof j === 'object')?.name || d.job?.name) || 'Your render', unnamed: !d.name && !d.set?.name, projectId: d.projectId || d.job?.projectId || null, job: d.job || null, set: d.set || null, quiet: !!d.quiet, at: Date.now() }
      r.state = stateOf(r)
      // a call that returns when it's done (Effects): done, or failed, when it does
      if (d.kind === 'task')
        Promise.resolve(d.promise).then(
          (result) => setRenders((all) => all.map((x) => (x.key === key ? { ...x, state: { stage: 'done', pct: 100, media: d.media?.(result) || null } } : x))),
          (err) => setRenders((all) => all.map((x) => (x.key === key ? { ...x, state: { stage: 'failed', error: err?.message || 'It stopped.' } } : x)))
        )
      setRenders((all) => [r, ...all.filter((x) => x.key !== key)].slice(0, 16))
      if (popupOn() && !quietNow() && !d.quiet) setPopup(key)
      // a shot without a name of its own takes its project's (made from the prompt)
      if (!d.name && r.projectId)
        window.ivstudio.projects
          .get(r.projectId)
          .then((p) => {
            const name = p?.project?.name || p?.name
            if (name) setRenders((all) => all.map((x) => (x.key === key ? { ...x, name } : x)))
          })
          .catch(() => {})
    }
    window.addEventListener('iv:render', start)
    return () => window.removeEventListener('iv:render', start)
  }, [])

  // Off the list, the corner and the pop-up: a render that was deleted, or that the person stopped (GitHub #63)
  const forget = (keys) => {
    if (!keys.length) return
    setRenders((all) => all.filter((x) => !keys.includes(x.key)))
    setDrops((d) => d.filter((k) => !keys.includes(k)))
    setPopup((p) => (keys.includes(p) ? null : p))
    setOpening((o) => (keys.includes(o) ? null : o))
  }
  const usesJob = (r, id) => (r.kind === 'video' ? r.job?.id === id : r.kind === 'jobs' && r.ids.includes(id))

  // the jobs it follows, as the app hears about them
  useEffect(
    () =>
      window.ivstudio.jobs.onUpdate((j) => {
        // its job was deleted (the shot, or the picture set it made)
        if (j.status === 'gone') return forget(live.current.filter((r) => usesJob(r, j.id)).map((r) => r.key))
        jobs.current[j.id] = j
        // a One final's finish: watch it too
        setRenders((all) =>
          all.map((r) =>
            r.kind === 'video' && (r.job?.id === j.id)
              ? update(r, r.job?.id === j.id ? j : r.job)
              : r.kind === 'jobs' && r.ids.includes(j.id)
                ? { ...r, state: stateOf(r), ...(r.unnamed && r.name === 'Your render' && jobTitle(j.name) ? { name: jobTitle(j.name) } : {}) }
                : r
          )
        )
      }),
    []
  )
  // a tool that runs its own steps (Rebuild, Sizzle): asked every three seconds until it says done
  const asking = renders.some((r) => r.kind === 'poll' && !['done', 'failed'].includes(r.state.stage))
  useEffect(() => {
    if (!asking) return
    const t = setInterval(async () => {
      for (const r of live.current.filter((x) => x.kind === 'poll' && !['done', 'failed'].includes(x.state.stage))) {
        const s = await Promise.resolve(r.poll()).catch(() => null)
        if (s) setRenders((all) => all.map((x) => (x.key === r.key ? { ...x, state: s } : x)))
      }
    }, 3000)
    return () => clearInterval(t)
  }, [asking])
  // picture sets: asked every two seconds while one is being made
  const making = renders.some((r) => r.kind === 'image' && !['done', 'failed'].includes(r.state.stage))
  useEffect(() => {
    if (!making) return
    const t = setInterval(async () => {
      for (const r of live.current.filter((x) => x.kind === 'image' && !['done', 'failed'].includes(x.state.stage))) {
        let gone = false
        const set = await window.ivstudio.images.get(r.set.id).catch((err) => ((gone = noSet(err)), null))
        if (gone) forget([r.key])
        else if (set) setRenders((all) => all.map((x) => (x.key === r.key ? update(x, null, set) : x)))
      }
    }, 2000)
    return () => clearInterval(t)
  }, [making])
  // finished and stopped renders: still there? A picture set or shot deleted on its page leaves the list, and its
  // "ready" drop the corner, instead of opening onto a blank picture (GitHub #63). Asked every eight seconds.
  const settled = renders.some((r) => !isRunning(r) && (r.kind === 'image' || r.kind === 'video' || r.kind === 'jobs'))
  useEffect(() => {
    if (!settled) return
    const t = setInterval(async () => {
      const ids = []
      for (const r of live.current.filter((x) => !isRunning(x))) {
        if (r.kind === 'image') {
          let gone = false
          await window.ivstudio.images.get(r.set.id).catch((err) => (gone = noSet(err)))
          if (gone) forget([r.key])
        } else if (r.kind === 'video' && r.job?.id) ids.push(r.job.id)
        else if (r.kind === 'jobs') ids.push(...r.ids)
      }
      const gone = ids.length ? await window.ivstudio.jobs.gone(ids).catch(() => []) : []
      if (gone.length) forget(live.current.filter((r) => gone.some((id) => usesJob(r, id))).map((r) => r.key))
    }, 8000)
    return () => clearInterval(t)
  }, [settled])
  const stateOf = (r) => (r.kind === 'image' ? imageState(r.set) : r.kind === 'jobs' ? jobsState(r.ids, jobs.current) : r.kind === 'task' || r.kind === 'poll' ? r.state || { stage: 'running', pct: 0 } : videoState(r.job, jobs.current))
  const update = (r, job, set) => {
    const next = { ...r, ...(job ? { job } : {}), ...(set ? { set } : {}) }
    next.state = stateOf(next)
    return next
  }

  // done: the drop in the corner (and the pop-up says so); failed: the pop-up says so, no drop. In quiet hours (or
  // while editing full screen) they wait, and come together when it's over.
  const seen = useRef(new Set())
  const held = useRef([])
  const announce = (r) => {
    // Just a notice (Settings → Accessibility): a short message, no drop. A run the queue started says so the same way:
    // many can finish together, and the tray lists them all as ready
    if (r.quiet) notify?.(`${readyWords(r)}: ${r.name}.`, 'ok')
    else setDrops((d) => [r.key, ...d.filter((k) => k !== r.key)].slice(0, 4))
  }
  useEffect(() => {
    publishRenders(renders)
    for (const r of renders) {
      if (r.state.stage === 'done' && !seen.current.has(r.key)) {
        seen.current.add(r.key)
        if (quietNow()) held.current.push(r.key)
        else announce(r)
      }
    }
  }, [renders])
  useEffect(() => {
    const t = setInterval(() => {
      if (!held.current.length || quietNow()) return
      const keys = held.current.splice(0)
      for (const k of keys) {
        const r = live.current.find((x) => x.key === k)
        if (r) announce(r)
      }
      if (keys.length > 1) notify?.(`${keys.length} renders finished while it was quiet.`, 'ok')
    }, 20000)
    return () => clearInterval(t)
  }, [])

  // the tray: stop a render, or take a finished one off the list
  const [hidden, setHidden] = useState(() => new Set())
  // Stop: the render is stopped and leaves the list (GitHub #63: a stopped render stayed, with Watch opening onto
  // nothing); one that finished meanwhile stays, ready, and so does one the relay already has: it is made and charged for
  // all the same, and that is said
  async function cancel(r) {
    try {
      let finished = false
      if (r.kind === 'image') {
        let gone = false
        const out = await window.ivstudio.images.cancel(r.set.id).catch((err) => {
          if (!(gone = noSet(err))) throw err
          return null
        })
        finished = !gone && (out?.status === 'success' || !!out?.going)
        if (out?.say) notify?.(out.say, 'info')
      } else {
        const ids = r.kind === 'video' ? [r.job?.id] : r.ids
        // a stop that didn't go through keeps the render on the list: it may well still be running
        let problem = null
        let say = null
        for (const id of ids.filter(Boolean)) if (isRunning({ state: videoState(jobs.current[id] || { status: 'queued' }) })) await window.ivstudio.jobs.cancel(id).then((x) => x?.going && (say = x.result), (err) => (problem ||= err))
        if (say) return void notify?.(say, 'info')
        if (problem) throw new Error(`Couldn't stop ${r.name}: ${problem.message}`)
        finished = stateOf(live.current.find((x) => x.key === r.key) || r).stage === 'done'
      }
      if (!finished) forget([r.key])
    } catch (err) {
      notify?.(err.message)
    }
  }
  // the reveal's next step: Again (a new seed). Its card waits under the cost question and goes once that's a yes: a no
  // comes back to it
  async function again(r) {
    const off = (k) => (k === r.key ? null : k)
    const gone = () => (setOpening(off), setPopup(off), setDrops((d) => d.filter((k) => k !== r.key)))
    try {
      if (r.kind === 'image') {
        const s = (await window.ivstudio.images.get(r.set.id).catch(() => null)) || r.set
        const fam = (await window.ivstudio.images.status().catch(() => null))?.families?.find((f) => (f.models || []).some((m) => (m?.name || m) === s.model))
        const spend = await askPictures({ title: `再生成 ${s.count || 1} 张图片？`, model: fam || { id: s.model, label: s.familyLabel || s.model }, n: s.count || 1, refs: s.refs?.length || 0 })
        if (!spend) return
        gone()
        const rec = await window.ivstudio.images.create({ mode: s.mode, model: s.model, prompt: s.prompt, aspect: s.aspect, megapixels: s.megapixels, count: s.count, refs: s.refs || [], cards: s.cards || [], seed: null, spend })
        startRender({ kind: 'image', set: rec, name: rec.name })
      } else {
        const request = againRequest(jobs.current[r.job.id] || r.job)
        const spend = await confirmSpend(await window.ivstudio.render.price(request))
        if (!spend) return
        gone()
        const job = await window.ivstudio.render.previews({ ...request, spend })
        startRender({ kind: 'video', job, projectId: job.projectId, name: r.name })
      }
    } catch (err) {
      notify?.(err.message)
    }
  }
  const byKey = (k) => renders.find((r) => r.key === k)
  const go = (r) => {
    setOpening(null)
    setDrops((d) => d.filter((k) => k !== r.key))
    setPopup(null)
    if (r.open) openTarget(r.open)
    else if (r.kind === 'image') openImage(r.set?.id)
    else openShot(r.projectId)
  }
  const shown = popup && byKey(popup)
  return (
    <>
      {shown && shown.state.stage !== 'done' && <RenderPopup r={shown} onClose={() => setPopup(null)} onAgain={() => again(shown)} />}
      {/* the pop-up left open turns into what was made */}
      {shown?.state.stage === 'done' && !opening && <ReadyCard r={shown} onClose={() => (setPopup(null), setDrops((d) => d.filter((k) => k !== shown.key)))} onGo={() => go(shown)} onAgain={() => again(shown)} />}
      {drops.length > 0 && !opening && !popup && (
        <div className="ready-drops" aria-live="polite">
          {drops.map((k) => {
            const r = byKey(k)
            return r && <ReadyDrop key={k} r={r} onOpen={() => (setPopup(null), setOpening(k))} onClose={() => setDrops((d) => d.filter((x) => x !== k))} />
          })}
        </div>
      )}
      {opening && byKey(opening) && <ReadyCard r={byKey(opening)} onClose={() => (setOpening(null), setDrops((d) => d.filter((k) => k !== opening)))} onGo={() => go(byKey(opening))} onAgain={() => again(byKey(opening))} />}
      <RenderTray hideTray={hideTray}
        queue={queue}
        setQueue={setQueue}
        notify={notify}
        renders={renders.filter((r) => !hidden.has(r.key))}
        onOpen={(r) => (r.state.stage === 'done' ? (setPopup(null), setOpening(r.key)) : setPopup(r.key))}
        onCancel={cancel}
        onDismiss={(r) => setHidden((h) => new Set([...h, r.key]))}
      />
    </>
  )
}

// One "ready" drop. It leaves by itself after a while (the list in the header keeps it), but not while the pointer or the
// keyboard is on it, nor while the page is out of sight.
const DROP_MS = 12000
function ReadyDrop({ r, onOpen, onClose }) {
  const [held, setHeld] = useState(false)
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    let t
    const count = () => {
      clearTimeout(t)
      if (!held && !document.hidden) t = setTimeout(() => close.current(), DROP_MS)
    }
    count()
    document.addEventListener('visibilitychange', count)
    return () => (clearTimeout(t), document.removeEventListener('visibilitychange', count))
  }, [held])
  return (
    <div className="ready-drop" onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
      <button className="ready-drop-open" onClick={onOpen}>
        <ReadyThumb r={r} />
        <span className="ready-drop-text">
          <span className="mono ready-drop-kicker">{readyWords(r)}</span>
          <span className="ready-drop-name">{r.name}</span>
          <span className="mono small dim">Click to open it</span>
        </span>
      </button>
      <button className="ready-drop-x" aria-label="Dismiss" title="Dismiss (it stays on its page)" onClick={onClose}>
        ×
      </button>
    </div>
  )
}

// The pop-up while a render runs: where it is, and that the person can leave
function RenderPopup({ r, onClose, onAgain }) {
  const [off, setOff] = useState(!popupOn())
  useEffect(() => {
    const key = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onClose])
  const s = r.state
  const bad = s.stage === 'failed'
  // the big number says how far it is; this line only adds what the number can't
  const words = s.stage === 'finishing' ? '正在放大到成片尺寸' : s.stage === 'running' ? (s.count > 1 ? `做好了 ${s.done} 条，一共 ${s.count} 条` : s.label || '') : s.position ? `正在排队，前面还有 ${s.position} 个` : '正在排队，轮到了就开始'
  const pct = s.pct
  // the same switch as Settings → Accessibility → Render pop-up
  const keep = async (v) => {
    setOff(v)
    try {
      setRenderPrefs(await window.ivstudio.settings.set({ renderPopup: !v }))
      window.dispatchEvent(new CustomEvent('iv:settings'))
    } catch {}
  }
  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div key={bad ? 'bad' : 'going'} className={`modal render-popup ${s.stage}`} role="dialog" aria-modal="true" aria-labelledby="render-popup-title">
        <div className="modal-head">
          <span className="mono render-popup-kicker">{bad ? r.name : r.kind === 'image' ? 'Making pictures' : r.what === 'song' ? 'Making your song' : r.what === 'sound' ? 'Making your sound' : 'Rendering'}</span>
          <span className="spacer" />
          <button className="lora-chip-x" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </div>
        <h2 id="render-popup-title" className="render-popup-name">
          {bad ? '没有做成' : r.name}
        </h2>
        {bad && <p className="render-popup-why">{s.error}</p>}
        {s.stage !== 'failed' && (
          <p className="render-popup-pct" aria-hidden="true">
            <b>{Math.round(pct) || 0}</b>%
          </p>
        )}
        {s.stage !== 'failed' && (
          <div className="render-popup-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}>
            <span style={{ width: `${Math.max(4, pct)}%` }} />
          </div>
        )}
        {!bad && words && <p className="mono small render-popup-state">{words}</p>}
        {s.stage !== 'failed' && <p className="render-popup-note">You can close this and keep exploring. When it’s ready, it shows up in the corner, on any page.</p>}
        <div className="modal-foot">
          {!bad && (
            <label className="small dim render-popup-off">
              <input type="checkbox" checked={off} onChange={(e) => keep(e.target.checked)} /> Don’t open this when a render starts
            </label>
          )}
          <span className="spacer" />
          <button className={`btn btn-small ${bad && nextSteps(r, s).again ? '' : 'btn-primary'}`} onClick={onClose}>
            {bad ? 'Close' : 'Keep exploring'}
          </button>
          {bad && nextSteps(r, s).again && (
            <button className="btn btn-small btn-primary" onClick={onAgain}>
              再来一次
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

// What was made, shown large, with where to go next
function ReadyCard({ r, onClose, onGo, onAgain }) {
  useEffect(() => {
    const key = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onClose])
  const media = revealMedia(r, r.state, r.set)
  const next = nextSteps(r, r.state)
  const src = media?.file ? fileUrl(media.file) : media?.url
  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={(e) => {
          if (e) e.leave = onClose // no value returned: React would run it as the clean-up
        }}
        className="ready-card" role="dialog" aria-modal="true" aria-label={`${r.name} is ready`}>
        {src && <div className={`ready-media ${media.kind}`}>{media.kind === 'image' ? <img src={src} alt="" /> : media.kind === 'audio' ? <audio src={src} controls autoPlay /> : <video src={src} muted autoPlay loop playsInline controls />}</div>}
        <div className="ready-words">
          <div>
            <span className="small dim">{readyWords(r)}</span>
            <h2>{r.name}</h2>
            {(media?.more > 0 || r.state?.note) && <span className="small dim">{media?.more > 0 ? `另外还有 ${media.more} 个` : r.state.note}</span>}
          </div>
          <div className="ready-actions">
            <button className="btn" onClick={onClose}>
              稍后
            </button>
            {next.again && (
              <button className="btn" onClick={onAgain}>
                再做一次
              </button>
            )}
            <button className="btn btn-primary" onClick={onGo} autoFocus>
              Open it
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

// A finished thing's own picture, small, for the corner message
function ReadyThumb({ r }) {
  const m = revealMedia(r, r.state, r.set)
  const src = m?.file ? fileUrl(m.file) : m?.url
  return (
    <span className="ready-drop-thumb" aria-hidden="true">
      {src && m.kind === 'image' ? <img src={src} alt="" /> : src && m.kind !== 'audio' ? <video src={`${src}#t=0.3`} muted preload="metadata" /> : '✓'}
    </span>
  )
}

// The tray: everything rendering and ready, across every tool, in one place. A pill in the corner; open, a list with
// each render's progress, Open, Stop and a way to take finished ones off the list.
function RenderTray({ queue, setQueue, notify, renders, onOpen, onCancel, onDismiss, hideTray }) {
  const [open, setOpen] = useState(false)
  // the Dashboard's Waiting for you opens it (Open the list, Open the tray)
  useEffect(() => {
    const show = () => setOpen(true)
    window.addEventListener('iv:open-tray', show)
    return () => window.removeEventListener('iv:open-tray', show)
  }, [])
  const box = useRef(null)
  // open, it closes with ×, Escape, a click anywhere else, or by opening a render from it
  useEffect(() => {
    if (!open) return
    const key = (e) => e.key === 'Escape' && setOpen(false)
    // a click on the tray's own How it works tour (Tour.jsx) isn't a click away
    const away = (e) => box.current && !box.current.contains(e.target) && !e.target.closest?.('.tour') && setOpen(false)
    window.addEventListener('keydown', key)
    document.addEventListener('pointerdown', away)
    return () => (window.removeEventListener('keydown', key), document.removeEventListener('pointerdown', away))
  }, [open])
  const running = renders.filter(isRunning)
  const ready = renders.filter((r) => r.state.stage === 'done')
  const lined = queue.items.filter((i) => i.status === 'waiting').length
  const asks = queue.items.filter((i) => i.status === 'needs_ok').length // held until the person says yes: nothing is charged before that
  const none = !renders.length && !queue.items.length
  const label = none ? '任务' : [asks && `${asks} 个等你确认`, running.length && `${running.length} 个生成中`, lined && `${lined} 个排队中`, ready.length && `${ready.length} 个已完成`, !running.length && !ready.length && renders.length && `${renders.length} 个已停止`].filter(Boolean).join(' · ') || `${queue.items.length} 条记录`
  // 状态胶囊放在主站顶栏里（web/js/studio.js 的 tray），这里只管把文字报出去
  useEffect(() => {
    window.__yyTray = { label, busy: running.length > 0, open, toggle: () => setOpen((o) => !o) }
    window.dispatchEvent(new CustomEvent('yy:tray'))
  }, [label, running.length, open])
  if (none) return open ? (
    <div className="render-tray open" ref={box}>
      <div className="render-tray-list" role="list" aria-label="Your renders">
        <p className="small dim render-tray-none">现在没有正在做的，也没有排队的。生成图片、视频、声音或导出时，进度都在这里看。</p>
      </div>
    </div>
  ) : null
  const canStop = (r) => isRunning(r) && (r.kind === 'image' || r.kind === 'video' || r.kind === 'jobs')
  const words = (s) => (s.stage === 'done' ? 'Ready' : s.stage === 'failed' ? 'Stopped' : s.stage === 'running' ? `${s.count > 1 ? `${s.done} of ${s.count} · ` : ''}${s.pct ? `${s.pct}%` : 'Rendering'}` : `Waiting${s.position ? ` · ${s.position} in line` : ''}`)
  return (
    <div className={`render-tray ${open ? 'open' : ''}`} ref={box} hidden={hideTray && !open}>
      {open && (
        <div className="render-tray-list" role="list" aria-label="Your renders">
          <div className="render-tray-head mono small">
            <span>{queue.items.length ? 'Queue and renders' : 'Renders'}</span>
            <span className="spacer" />
            {ready.length > 0 && (
              <button className="link-btn mono small" onClick={() => ready.forEach(onDismiss)}>
                Clear finished
              </button>
            )}
            <Help page="tray" compact />
            <button className="lora-chip-x render-tray-close" aria-label="Close the list" title="Close (Esc)" onClick={() => setOpen(false)}>
              ×
            </button>
          </div>
          {queue.items.length > 0 && <QueueList queue={queue} setQueue={setQueue} notify={notify} />}
          {renders.length > 0 && queue.items.length > 0 && <div className="render-tray-head mono small">Renders</div>}
          {renders.map((r) => (
            <div key={r.key} className={`render-tray-row ${r.state.stage}`} role="listitem">
              <div className="render-tray-text">
                <span className="render-tray-name" title={r.name}>
                  {r.name}
                </span>
                <span className={`tray-tag ${stageTone(r.state.stage)}`}>{words(r.state)}</span>
                {isRunning(r) && (
                  <span className="render-tray-bar">
                    <span style={{ width: `${Math.max(4, r.state.pct || 0)}%` }} />
                  </span>
                )}
              </div>
              <div className="render-tray-actions">
                {r.state.stage !== 'failed' && (
                  <button className="btn btn-small" onClick={() => (setOpen(false), onOpen(r))}>
                    {r.state.stage === 'done' ? 'Open' : 'Watch'}
                  </button>
                )}
                {canStop(r) && (
                  <button className="link-btn mono small" onClick={() => onCancel(r)}>
                    Stop
                  </button>
                )}
                {!isRunning(r) && (
                  <button className="lora-chip-x" aria-label={`Take ${r.name} off the list`} onClick={() => onDismiss(r)}>
                    ×
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      <button className={`render-tray-pill mono ${running.length ? 'busy' : ''}`} aria-expanded={open} onClick={() => setOpen(!open)} title="Everything rendering and ready">
        <span className="render-tray-dot" />
        {label}
      </button>
    </div>
  )
}

// The queue in the tray: each lane with what runs and waits there, every run with its model, where it runs, its own
// price and where it stands, and Start all for the paid ones (one confirm, each money apart: queuemath.js confirmPlan)
function QueueList({ queue, setQueue, notify }) {
  const q = window.ivstudio.runQueue
  const act = (p) => p.then(setQueue, (err) => notify?.(err.message))
  const needOk = queue.items.filter((i) => i.status === 'needs_ok')
  const finished = queue.items.filter((i) => ['done', 'failed'].includes(i.status))
  async function startAll() {
    const tools = await relayApi().tools().catch(() => null)
    const plan = confirmPlan(queue.items, (it) => queuedPoints(tools, it), pointsWords)
    if (!plan.details.length) return
    const yes = await ask({ title: plan.title, message: plan.message, details: plan.details, confirm: plan.confirm, cancel: '取消' })
    if (yes && plan.approve.length) act(q.approve(plan.approve))
  }
  return (
    <div className="render-tray-queue">
      <div className="render-tray-head mono small">
        <span>Queue</span>
        <span className="spacer" />
        {finished.length > 0 && (
          <button className="link-btn mono small" onClick={() => act(q.clear())}>
            Clear finished
          </button>
        )}
      </div>
      {needOk.length > 0 && (
        <div className="render-tray-queue-ok">
          <span className="small">
            {needOk.length} 个要扣积分，确认后才开始
          </span>
          <button className="btn btn-small btn-primary" onClick={startAll}>
            查看并确认
          </button>
        </div>
      )}
      {Object.keys(LANES).map((lane) => {
        // what still needs something comes first, what is over after it
        const over = (i) => ['done', 'failed', 'unsure'].includes(i.status)
        const all = queue.items.filter((i) => i.lane === lane)
        const items = [...all.filter((i) => !over(i)), ...all.filter(over).reverse()]
        if (!items.length) return null
        const info = queue.lanes?.[lane] || {}
        const going = items.filter((i) => ['sending', 'sent'].includes(i.status)).length
        const waiting = items.filter((i) => ['needs_ok', 'waiting'].includes(i.status)).length
        return (
          <div key={lane} className="render-tray-lane" role="list" aria-label={LANES[lane].name}>
            <div className="render-tray-lane-head mono small">
              <span>{LANES[lane].name}</span>
              <span className="dim">{[going && `${going} 个已开始`, waiting && `${waiting} 个还没开始`].filter(Boolean).join(' · ')}</span>
            </div>
            {info.held && (
              <div className="render-tray-held small">
                <span>{info.held}</span>
                <button className="link-btn mono small" onClick={() => act(q.resume(lane))}>
                  Try again
                </button>
              </div>
            )}
            {items.map((it) => {
              const lined = ['needs_ok', 'waiting'].includes(it.status)
              return (
                <div key={it.id} className={`render-tray-row queue-${it.status}`} role="listitem">
                  <div className="render-tray-text">
                    <span className="render-tray-name" title={it.label}>
                      {it.label}
                    </span>
                    <span className="mono small dim">
                      {modelWords(it)}
                    </span>
                    <span className={`tray-tag render-tray-status ${statusTone(it)}`}>{statusWords(it)}</span>
                  </div>
                  <div className="render-tray-actions">
                    {lined && (
                      <>
                        <button className="lora-chip-x" aria-label={`Move ${it.label} up`} title="Earlier" onClick={() => act(q.move(it.id, -1))}>
                          ↑
                        </button>
                        <button className="lora-chip-x" aria-label={`Move ${it.label} down`} title="Later" onClick={() => act(q.move(it.id, 1))}>
                          ↓
                        </button>
                      </>
                    )}
                    {!['sending', 'sent'].includes(it.status) && (
                      <button className="lora-chip-x" aria-label={`Take ${it.label} off the queue`} title={it.status === 'unsure' ? '核对过积分以后，从列表里拿掉' : 'Off the queue (nothing is spent)'} onClick={() => act(q.remove(it.id))}>
                        ×
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )
      })}
    </div>
  )
}
