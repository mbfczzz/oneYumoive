import Gated from './Gated'
import { useAgentDone } from '../agentFollow'
import { askTool, useRelayTools } from '../relayRun'
import { SIZES } from '../../../service/videoedits'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { setSelection } from '../selection'
import { media } from '../media'
import Hero from './Hero'
import Findings from './Findings'
import Failure from './Failure'
import { CompareViewer, PromptDiff, runChanges } from './Compare'
import { runTime } from '../runTime'
import { askAgent, useAgentName } from './ChatPanel'
import { lintSeedance } from '../../../service/seedlint'
import { deleteMany, SelectBar, SelectButton, selectProps, Tick, useMultiSelect } from './MultiSelect'
import { Group, InOut, RunsDot, StatusPill } from './PageKit'

const DONE = ['success', 'error', 'cancelled']

// What a finish is called on its card and in Compare
export function finalLabel(f) {
  const n = f.plan?.finish?.candidate
  const engine = ONLINE[f.plan?.engine]
  return ['成片', `备选 ${n}`, engine].filter(Boolean).join(' · ')
}
// The same, short, for Compare: "备选 1 成片 · Seedance"
export function shortLabel(f) {
  const n = f.plan?.finish?.candidate
  return finalLabel(f).replace(/^成片 · 备选 \d+/, `备选 ${n} 成片`)
}
// the online engines, by name, for the shot's strip
const ONLINE = { seedance: 'Seedance', happywan: 'HappyWan', kling45: 'Kling 4.5' }
const aspectWords = (w, h) => {
  if (!w || !h) return null
  const r = w / h
  return Math.abs(r - 16 / 9) < 0.03 ? '16:9' : Math.abs(r - 9 / 16) < 0.03 ? '9:16' : Math.abs(r - 1) < 0.03 ? '1:1' : Math.abs(r - 4 / 3) < 0.03 ? '4:3' : `${w} × ${h}`
}
const MODE_NAME = { text: 'Text', reference: 'References', frames: 'First / last frame', continue: 'Continue' }

export function Progress({ job }) {
  if (!job || DONE.includes(job.status)) return null
  const p = job.progress
  const pct = p ? Math.round((p.value / p.max) * 100) : null
  return (
    <div className="progress">
      <div className="bar">
        <span style={{ width: `${pct ?? 6}%` }} className={pct == null ? 'indeterminate' : ''} />
      </div>
      <span className="mono dim">
        {job.status === 'queued' ? `Queued${job.queuePosition ? ` · #${job.queuePosition}` : ''}` : p ? `Step ${p.value}/${p.max}` : 'Working…'}
      </span>
      <button className="link-btn mono" onClick={() => window.ivstudio.jobs.cancel(job.id)}>
        Cancel
      </button>
    </div>
  )
}

// A take reviewed against its prompt (review.js): the verdict, what works, each problem at its seconds (a click
// plays the take from there), the fix, and the revised prompt to run again.
const VERDICT = { usable: 'Usable as it is', usable_with_fixes: 'Usable, with fixes', redo: 'Redo it' }
const ENGINE = { claude: 'Claude', codex: 'ChatGPT', hermes: 'Hermes', local: 'the local writer' }
function ReviewCard({ review, title, videoKey, before, onRun }) {
  const seek = (t) => {
    const v = document.querySelector(`video[data-take="${videoKey}"]`)
    if (v) (v.currentTime = t, v.play().catch(() => {}))
  }
  return (
    <div className={`review-card ${review.verdict}`}>
      <div className="review-head">
        <span className="mono small">{title}</span>
        <span className="mono pink small">{VERDICT[review.verdict]}</span>
        {(ENGINE[review.engine] || review.engine) && <span className="dim small">{`Reviewed by ${ENGINE[review.engine] || review.engine}`}</span>}
      </div>
      {review.engine === 'local' && <p className="dim small">The local writer only reviews roughly. Claude or ChatGPT (Settings → Prompt writer) see far more.</p>}
      {review.works?.length > 0 && <p className="small"><span className="dim">Works: </span>{review.works.join(' · ')}</p>}
      {review.issues?.length > 0 && (
        <ul className="review-issues">
          {review.issues.map((x, i) => (
            <li key={i}>
              <button className="link-btn mono small" onClick={() => seek(x.from)}>
                {x.from}–{x.to} s
              </button>{' '}
              <span className="mono dim small">{x.kind}</span> {x.what}
              {x.again ? <span className="pink small"> (came back after a revision)</span> : x.unmet && <span className="dim small"> (the prompt asked for this)</span>}
            </li>
          ))}
        </ul>
      )}
      <p className="small">
        <span className="mono">{review.fix?.label}</span>
        {review.fix?.kind === 'clean_stretch' && (
          <>
            {' '}
            <button className="link-btn mono small" onClick={() => seek(review.fix.from)}>
              {review.fix.from}–{review.fix.to} s
            </button>
          </>
        )}
        {review.fix?.why ? `: ${review.fix.why}` : ''}
      </p>
      {review.repeat && <p className="notice small">{review.repeat}</p>}
      {review.revisedPrompt && (
        <div className="review-actions">
          <button className="btn btn-small" onClick={() => onRun(review.revisedPrompt)}>
            Edit and run again with this prompt
          </button>
          {review.revisedErrors?.length > 0 && <span className="notice small">The checker still finds: {review.revisedErrors.join(' ')}</span>}
          <details>
            <summary className="mono dim small">What it changes</summary>
            <PromptDiff before={before} after={review.revisedPrompt} />
          </details>
        </div>
      )}
    </div>
  )
}

// A take is final at the quality it was made at: keeping it costs nothing. Larger comes after, on the versions card.
function KeepPanel({ job, candidate, onStart, notify }) {
  const r = job.plan.resolved || {}
  const [busy, setBusy] = useState(false)
  async function go() {
    setBusy(true)
    try {
      onStart(await window.ivstudio.render.finish({ jobId: job.id, candidate }))
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="finish-panel">
      <p className="dim small">把备选 {candidate} 定为成片，不再扣费。之后还能放大到 2K 或 4K。</p>
      <div className="finish-go">
        <span className="mono">{r.width} × {r.height} · {r.seconds} 秒</span>
        <button className="btn btn-primary" disabled={busy} onClick={go}>
          {busy ? '正在保存…' : '用这条'}
        </button>
      </div>
    </div>
  )
}

// A run's finished versions in one card: a chip for every final, one player for the chosen one, its actions in one row.
function VersionsCard({ run, finishes, notify, marks, onMark, onCompare, review, reviewing, written, editRun, project, versionOf, shotFromVersion, pictureToEdit }) {
  const list = finishes.map((f) => ({ key: f.id, job: f, finish: f, out: f.outputs.find((o) => o.kind === 'final'), label: shortLabel(f) }))
  const ready = list.filter((v) => v.out?.url)
  // a chip's words: how the final was made; the take number only when several takes were finished
  const takes = new Set(finishes.map((f) => f.plan?.finish?.candidate))
  const how = (f) => {
    const w = finalLabel(f).split(' · ').slice(2).join(' · ')
    return w || 'final'
  }
  const chipOf = (x) => `${takes.size > 1 ? `Take ${x.finish.plan?.finish?.candidate} · ` : ''}${how(x.finish)}`
  const tools = useRelayTools()
  const [chosen, setChosen] = useState(null)
  const [frameMenu, setFrameMenu] = useState(false)
  const [carrying, setCarrying] = useState(null) // 'continue' | 'frame' while the file is fetched or read
  // the newest version that has a video, unless one was chosen
  const v = list.find((x) => x.key === chosen) || [...ready].reverse()[0] || list[list.length - 1]
  if (!v) return null
  const f = v.finish
  const res = f.plan.resolved || {}
  const chips = [res?.width && `${res.width}×${res.height}`, (res?.fps || 24) && `${res?.fps || 24} fps`, v.job.seconds && `${v.job.seconds} s render`].filter(Boolean)
  const markKey = `${run.id}:${v.key}`
  const state = (x) => (x.out?.url ? '' : x.job.status === 'error' ? 'error' : 'busy')
  // the sizes above this version's own that the relay's upscaler makes
  const upscaler = tools?.upscale
  const notYet = v.job.status === 'error' ? '这一版没有做成，换一版再用。' : '等这一版做好就能用。'
  const short = Math.min(res.width || 0, res.height || 0)
  const larger = upscaler?.ready ? (upscaler.tiers || []).filter((t) => SIZES[t] > (SIZES[v.job.plan?.enhance?.resolution] || short)) : []
  async function enlarge(tier) {
    const spend = await askTool({ title: `放大到 ${tier}？`, model: upscaler.model, points: upscaler.about, detail: '做好后作为新版本放在这个镜头里' })
    if (!spend) return
    try {
      await window.ivstudio.render.enhance({ jobId: v.job.id, tier, spend })
      notify('开始放大，做好后会出现在这里。', 'info')
    } catch (err) {
      notify(err.message)
    }
  }
  // Continue from this: the version as a Continue shot's source video (a cloud render is downloaded first)
  async function carryOn() {
    setCarrying('continue')
    try {
      const file = await window.ivstudio.media.localCopy({ path: v.out.path || null, url: v.out.url })
      shotFromVersion(run, 'continue', file)
    } catch (err) {
      notify(err.message)
    } finally {
      setCarrying(null)
    }
  }
  // New part only (contonly.js): the continued final's new part, the overlap cut, saved next to it
  async function newPartOnly() {
    setCarrying('newpart')
    try {
      const r = await window.ivstudio.render.continuationOnly({ jobId: v.job.id })
      notify(`Saved the new part (${r.seconds} s) as ${r.filename}.`)
      window.ivstudio.files.reveal(r).catch(() => {})
    } catch (err) {
      notify(err.message)
    } finally {
      setCarrying(null)
    }
  }
  // Use the last frame: saved as a picture (Library, Create -> Image), then a first frame, a picture to edit, or kept
  async function takeFrame(then) {
    setCarrying('frame')
    try {
      const rec = await window.ivstudio.images.lastFrame({ file: { path: v.out.path || null, url: v.out.url }, name: `${project?.name || 'Shot'} · last frame` })
      const file = rec.files[0]
      setFrameMenu(false)
      if (then === 'shot') shotFromVersion(run, 'frames', file)
      else if (then === 'edit') pictureToEdit(file)
      else notify(`Saved "${rec.name}" to the Library (Images).`, 'ok')
    } catch (err) {
      notify(err.message)
    } finally {
      setCarrying(null)
    }
  }
  return (
    <div className="versions-card">
      <div className="versions-head">
        <h3 className="versions-title">成片</h3>
        {ready.length > 1 && (
          <button className="btn btn-small" onClick={() => onCompare(ready.slice(-4).map((x) => versionOf(run, x.key, x.out.url, x.label)))}>
            Compare {Math.min(ready.length, 4)} versions
          </button>
        )}
      </div>
      {list.length > 1 && <div className="version-chips" role="tablist" aria-label="Finished versions">
        {list.map((x) => (
          <button key={x.key} role="tab" aria-selected={x.key === v.key} className={`version-chip ${x.key === v.key ? 'on' : ''} ${state(x)}`} onClick={() => (setChosen(x.key), setSelection('shot', { version: `${project?.name ? `${project.name}: ` : ''}${x.label}`, ...(x.out?.path ? { file: x.out.path } : {}) }))} title={x.job.status === 'error' ? x.job.error : ''}>
            {chipOf(x)}
            {state(x) === 'busy' && <span className="version-dot" aria-label="rendering" />}
            {state(x) === 'error' && <span className="version-err">!</span>}
          </button>
        ))}
      </div>}
      <div className="version-main">
        <div className="version-meta">
          <span className="mono">{v.label}</span>
          <span className="run-chips mono">
            {chips.map((c) => (
              <span key={c}>{c}</span>
            ))}
          </span>
        </div>
        <Progress job={v.job} />
        {v.job.status === 'error' && <Failure job={v.job} notify={notify} />}
        {v.out?.url && <video key={v.key} className="final-video" data-take={`${f.id}:final`} src={media(v.out.url)} controls preload="metadata" />}
        <div className="version-actions">
          {v.out?.path && (
            <button className="btn btn-small" onClick={() => window.ivstudio.files.reveal(v.out).catch((err) => notify(err.message))}>
              下载
            </button>
          )}
          <Gated notify={notify} why={!v.out?.url && notYet} className={`btn btn-small ${marks(markKey) ? 'on' : ''}`} onClick={() => onMark(versionOf(run, v.key, v.out.url, v.label))}>
            {marks(markKey) ? '已加入对比' : '加入对比'}
          </Gated>
          {v.out?.path && (
            <button className="btn btn-small" disabled={!!reviewing[`${f.id}:0`]} onClick={() => review(f, 0)}>
              {reviewing[`${f.id}:0`] ? 'Reviewing…' : 'Review'}
            </button>
          )}
          {v.out?.path && f.plan?.resolved?.continued && (
            <button className="btn btn-small version-newpart" disabled={!!carrying} onClick={() => newPartOnly()} title="Save just the new part, without the source or the overlap, next to this file: for laying continuations end to end in an editor">
              {carrying === 'newpart' ? 'Cutting…' : 'New part only'}
            </button>
          )}
          {!(v.out?.path && larger.length > 0) && (
            <Gated notify={notify} why={!v.out?.path ? notYet : !upscaler?.ready ? '中转站里还没有放大用的模型。' : '这一版已经是能做的最大尺寸。'}>
              放大到…
            </Gated>
          )}
          {v.out?.path && larger.length > 0 && (
            <select className="version-larger" value="" aria-label="放大" onChange={(e) => e.target.value && enlarge(e.target.value)}>
              <option value="">放大到…</option>
              {larger.map((t) => (
                <option key={t} value={t}>
                  {t.toUpperCase().replace('P', 'p')}
                </option>
              ))}
            </select>
          )}
          {shotFromVersion && (
            <Gated notify={notify} why={!v.out?.url && notYet} className="btn btn-small version-carry" disabled={!!carrying} onClick={() => carryOn()} title="A new shot that picks up where this version ends">
              {carrying === 'continue' ? 'Opening…' : 'Continue from this'}
            </Gated>
          )}
          <Gated notify={notify} why={!v.out?.url && notYet} className={`btn btn-small version-lastframe ${frameMenu ? 'on' : ''}`} disabled={!!carrying} onClick={() => setFrameMenu(!frameMenu)} aria-expanded={frameMenu}>
            {carrying === 'frame' ? 'Reading the frame…' : '使用尾帧'}
          </Gated>
        </div>
        {frameMenu && v.out?.url && (
          <div className="lastframe-drawer">
            <span className="dim small">The final frame of this version, saved as a picture in the Library.</span>
            <div className="lastframe-actions">
              {shotFromVersion && (
                <button className="btn btn-small" disabled={!!carrying} onClick={() => takeFrame('shot')}>
                  Start a shot from it
                </button>
              )}
              {pictureToEdit && (
                <button className="btn btn-small" disabled={!!carrying} onClick={() => takeFrame('edit')}>
                  Edit it as a picture
                </button>
              )}
              <button className="btn btn-small" disabled={!!carrying} onClick={() => takeFrame('save')}>
                Just save it
              </button>
            </div>
          </div>
        )}
        {f.reviews?.final && <ReviewCard review={f.reviews.final} title="Review of the final" videoKey={`${f.id}:final`} before={written} onRun={(p) => editRun?.(run, project, p)} />}
      </div>
    </div>
  )
}

export default function Shot({ named, missing, projectId, jobs: live, setJobs, notify, go, editRun, openEdit, shotFromVersion, pictureToEdit, characters = [] }) {
  // the version picked for the chat goes when the shot page does (selection.js)
  useEffect(() => () => setSelection('shot', null), [])
  const [project, setProject] = useState(null)
  // the person's own Claude Code or Codex, for "Ask" and "pick the best take" on a run (ChatPanel.jsx)
  const agent = useAgentName()
  const [jobIds, setJobIds] = useState([])
  const [picked, setPicked] = useState({})
  const [name, setName] = useState('')
  // versions marked for Compare (up to four: takes, finals, enhanced copies): { key, url, label, prompt }; the
  // Compare button opens them once two are marked
  const [marked, setMarked] = useState([])
  const [comparing, setComparing] = useState(false)
  const mark = (take) => setMarked((m) => (m.some((x) => x.key === take.key) ? m.filter((x) => x.key !== take.key) : [...m, take].slice(-4)))
  const compareNow = (list) => (setMarked(list), setComparing(true))
  const isMarked = (key) => marked.some((m) => m.key === key)
  // take ranking (ranking.js): runs as they finish are ranked by the app; older ones on request
  const [ranking, setRanking] = useState({})
  async function rank(run) {
    setRanking((r) => ({ ...r, [run.id]: true }))
    try {
      const job = await window.ivstudio.rank.job(run.id)
      setJobs((all) => ({ ...all, [job.id]: job }))
    } catch (err) {
      notify(err.message)
    } finally {
      setRanking((r) => ({ ...r, [run.id]: false }))
    }
  }
  // a take that cuts away mid-shot (ranking.js): its longest stretch without the cut, to an edit or to carry on from
  const [cleaning, setCleaning] = useState({})
  async function useClean(run, candidate, forContinue) {
    const key = `${run.id}:${candidate}`
    setCleaning((c) => ({ ...c, [key]: true }))
    try {
      const part = await window.ivstudio.rank.clean(run.id, candidate, { forContinue })
      if (forContinue) {
        const asked = run.plan.asked || {}
        editRun?.({ ...run, plan: { ...run.plan, request: { ...run.plan.request, mode: 'continue' }, asked: { ...asked, mode: 'continue', media: [{ kind: 'video', file: part.path }] } } }, project)
        notify(`The part ${part.from === 0 ? 'before' : 'after'} the cut (${part.seconds} s, ${part.frames} frames) is the source. Write what happens next.`, 'info')
      } else {
        const e = await window.ivstudio.library.toEdit({ file: { path: part.path }, label: `${project.name} #${candidate} without the cut`, type: 'video' })
        openEdit?.(e.id)
      }
    } catch (err) {
      notify(err.message)
    } finally {
      setCleaning((c) => ({ ...c, [key]: false }))
    }
  }
  // a take reviewed against its prompt by the person's writer (review.js)
  const [reviewing, setReviewing] = useState({})
  async function review(job, candidate) {
    const key = `${job.id}:${candidate}`
    setReviewing((r) => ({ ...r, [key]: true }))
    try {
      const next = await window.ivstudio.review.take(job.id, candidate)
      setJobs((all) => ({ ...all, [next.id]: next }))
    } catch (err) {
      notify(err.message)
    } finally {
      setReviewing((r) => ({ ...r, [key]: false }))
    }
  }
  // the take being finished: { runId, candidate } while the Finish dialog is open
  const [finishing, setFinishing] = useState(null)
  const pick = (run, candidate) => {
    if (picked[run.id] !== candidate && run.ranking) window.ivstudio.rank.learn(run.id, candidate).catch(() => {})
    setPicked({ ...picked, [run.id]: candidate })
    setFinishing({ runId: run.id, candidate })
  }

  const load = useCallback(async () => {
    const { project, jobs } = await window.ivstudio.projects.get(projectId)
    setProject(project)
    setName(project.name)
    setJobIds(jobs.map((j) => j.id))
    setJobs((all) => ({ ...all, ...Object.fromEntries(jobs.map((j) => [j.id, all[j.id] && !DONE.includes(j.status) ? all[j.id] : j])) }))
    const open = jobs.filter((j) => !DONE.includes(j.status)).map((j) => j.id)
    if (open.length) window.ivstudio.jobs.watch(open)
  }, [projectId, setJobs])

  useEffect(() => {
    load().catch(() => missing(projectId))
  }, [load])
  useAgentDone(() => load().catch(() => missing(projectId)))
  useEffect(() => named('shot', projectId, project?.name), [project?.name])

  const jobs = useMemo(() => jobIds.map((id) => live[id]).filter(Boolean), [jobIds, live])
  const runs = jobs.filter((j) => j.kind === 'previews').reverse()
  const finishesOf = (id) => jobs.filter((j) => j.parent === id).reverse()
  // Select, then Delete on this shot's runs (MultiSelect.jsx): the takes Create made, each run with its finals; the
  // videos stay on disk.
  const runKey = (id) => `run:${projectId}:${id}`
  const ms = useMultiSelect(useMemo(() => runs.map((r) => runKey(r.id)), [runs.map((r) => r.id).join(',')]))
  const [deleting, setDeleting] = useState(false)
  async function deletePicked() {
    await deleteMany(ms.keys(), { notify, onStart: () => setDeleting(true), after: () => (ms.stop(), load()) })
    setDeleting(false)
  }

  // older runs fold into Earlier runs; the ones opened there show in full
  const [openRuns, setOpenRuns] = useState([])
  const runStatus = (run) => {
    const fins = finishesOf(run.id)
    if (!DONE.includes(run.status) || fins.some((f) => !DONE.includes(f.status))) return ['run', 'Rendering']
    if (fins.some((f) => f.status === 'success')) return ['done', 'Finished']
    if (run.status === 'success' && run.outputs.some((o) => o.kind === 'preview')) return ['pick', 'Pick a take']
    return ['next', run.status === 'error' ? 'Didn’t finish' : 'Stopped']
  }
  const onStart = (job) => {
    setJobIds((ids) => [...ids, job.id])
    setJobs((all) => ({ ...all, [job.id]: job }))
  }

  // Every version of the shot (takes, finals, enhanced copies), for Compare's slot menus
  const versionOf = (run, key, url, label) => ({ key: `${run.id}:${key}`, url: media(url), label: runs.length > 1 ? `第 ${runs.length - runs.indexOf(run)} 次 · ${label}` : label, prompt: run.plan.asked?.prompt ?? run.plan.request?.prompt })
  const versions = []
  for (const run of runs) {
    for (const o of run.outputs.filter((x) => x.kind === 'preview' && x.url)) versions.push(versionOf(run, o.candidate, o.url, `#${o.candidate}`))
    for (const f of finishesOf(run.id)) {
      const fin = f.outputs.find((o) => o.kind === 'final')
      if (fin?.url) versions.push(versionOf(run, f.id, fin.url, shortLabel(f)))
    }
  }

  if (!project) return null
  // a run in full: its head, prompt, takes, the Finish row for the picked take and its finished versions
  const fullRun = (run, i) => {
    const previews = run.outputs.filter((o) => o.kind === 'preview')
    const req = run.plan.request || {}
    const written = run.plan.asked?.prompt ?? req.prompt
    const before = runs[i + 1]
    const changes = runChanges(req, before?.plan.request)
    const ch = characters.find((c) => c.id === req.character)
    const findings = req.prompt ? lintSeedance(req.prompt, { mode: req.mode, seconds: req.seconds, refs: run.plan.refs || {}, model: run.plan.engine }) : []
    const notes = findings.filter((f) => f.level !== 'info').length
    return (
      <section key={run.id} className={`run run-card ${ms.has(runKey(run.id)) ? 'ms-on' : ''}`}>
        <div className="run-head">
          {ms.on && (
            <button className="ms-row-tick" {...selectProps(ms, runKey(run.id), `run ${runs.length - i}`)}>
              <Tick ms={ms} on={ms.has(runKey(run.id))} />
            </button>
          )}
          <span className="run-badge">
            <span className="mono">第</span>
            <span className="run-n">{String(runs.length - i).padStart(2, '0')}</span>
            <span className="mono">次</span>
          </span>
          {i > 0 && openRuns.includes(run.id) && (
            <button className="btn btn-small run-fold" onClick={() => setOpenRuns((o) => o.filter((x) => x !== run.id))}>
              Fold it
            </button>
          )}
          <span className="run-chips mono">
            {[run.plan?.engine === 'happywan' && `HappyWan ${run.plan.resolved?.tier || ''}`.trim(), run.plan?.engine === 'kling45' && (run.plan.resolved?.draft ? 'Kling 4.5 draft 480p' : 'Kling 4.5 1080p'), run.plan?.engine === 'seedance' && `${run.plan.resolved?.model || 'Seedance 2.5'}${run.plan.resolved?.draft ? '' : ` ${String(run.plan.resolved?.tier || '').replace(/^flash/, '').replace(/^s26_(\d+)$/, '$1p').replace(/^s26_4k$/, '4K')}${/^flash/.test(run.plan.resolved?.tier) ? 'p' : ''}`}`, MODE_NAME[req.mode] || req.mode, `${run.plan.resolved?.width}×${run.plan.resolved?.height}`, `${run.plan.resolved?.seconds} s`, ch?.name, run.seconds && `${run.seconds} s render`]
              .filter(Boolean)
              .map((c) => (
                <span key={c}>{c}</span>
              ))}
          </span>
          {/* the latest run is edited from the button at the top of the page; older runs have their own */}
          {editRun && i > 0 && (
            <button className="btn btn-small run-edit" onClick={() => editRun(run, project)}>
              Edit and run again
            </button>
          )}
          {(() => {
            const t = runTime(run)
            return t && (
              <time className="run-time mono small dim" dateTime={t.at} title={t.title}>
                {t.label}
              </time>
            )
          })()}
          {changes.length > 0 && <span className="run-changes mono small">Changed: {changes.join(' · ')}</span>}
          {agent && (
            <button className="btn btn-small run-ask" onClick={() => askAgent({ about: `run ${runs.length - i} of this shot (previews job ${run.id})`, show: `run ${runs.length - i} of this shot` })} title={`Ask ${agent} about this run in the chat`}>
              问助手
            </button>
          )}
        </div>
        <Progress job={run} />
        {run.status === 'error' && <Failure job={run} notify={notify} />}
        {req.prompt && (
          <details className="run-prompt">
            <summary className="mono dim">
              提示词{req.writtenBy ? ' · 由文本模型撰写' : ''}{notes ? ` · ${notes} 条检查提示` : ''}
            </summary>
            <pre>{written}</pre>
            {written !== req.prompt && (
              <details className="run-resolved">
                <summary className="mono dim small">As rendered (with the @ mentions resolved)</summary>
                <pre>{req.prompt}</pre>
              </details>
            )}
            {before?.plan.request?.prompt && before.plan.request.prompt !== req.prompt && (
              <details className="run-resolved">
                <summary className="mono dim small">What changed since run {runs.length - i - 1}</summary>
                <PromptDiff before={before.plan.asked?.prompt ?? before.plan.request.prompt} after={written} />
              </details>
            )}
            <Findings findings={findings} compact />
            <button className="link-btn small" onClick={() => navigator.clipboard.writeText(written).then(() => notify('Prompt copied.', 'info'), () => notify('Could not copy the prompt.'))}>
              Copy the prompt
            </button>
          </details>
        )}
        {previews.length > 1 && (!run.ranking || (agent && run.status === 'success')) && (
          <div className="run-pick">
            {!run.ranking && (
              <button className="link-btn mono small rank-btn" disabled={!!ranking[run.id]} onClick={() => rank(run)}>
                {ranking[run.id] ? '正在比较…' : '比较这些镜头，挑出最好的'}
              </button>
            )}
            {agent && run.status === 'success' && (
              <button
                className="btn btn-small run-pick-ask"
                onClick={() =>
                  askAgent({
                    send: true,
                    about: `run ${runs.length - i} of this shot (previews job ${run.id}, ${previews.length} takes)`,
                    show: `run ${runs.length - i} of this shot`,
                    say: 'Which of these takes would you finish, and why?',
                    text: 'Which of these takes would you finish, and why? Use rank_takes, then review_take on the two best, and answer in a few short sentences. Don’t finish or render anything until I say so.'
                  })
                }
                title={`${agent} ranks the takes, looks closely at the best two and says which it would finish. It doesn't finish anything until you say so.`}
              >
                {`让${agent}挑一条最好的`}
              </button>
            )}
          </div>
        )}
        {previews.length > 0 && (
          <div className={`candidates n${previews.length}`}>
            {previews.map((o) => {
              const r = run.ranking?.takes?.find((t) => t.candidate === o.candidate)
              return (
              <figure key={o.candidate} className={`candidate ${picked[run.id] === o.candidate ? 'on' : ''} ${r?.best ? 'best' : ''}`}>
                {r && (
                  <div className="take-rank" title={Object.entries(r.parts).filter(([, v]) => v != null).map(([k, v]) => `${k} ${Math.round(v * 100)}%`).join(' · ')}>
                    <span className="mono small">{r.best ? '最佳备选' : `Score ${Math.round((r.score ?? 0) * 100)}`}</span>
                    {r.reasons?.length > 0 && <span className="small dim">{r.reasons.join(' · ')}</span>}
                    {r.raw?.cuts?.length > 0 && r.raw.clean && (
                      <span className="take-clean" title="IV Studio looks for hard cuts in a take whose prompt asks for one shot. It doesn't catch slow dissolves.">
                        <button className="link-btn mono small" disabled={!!cleaning[`${run.id}:${o.candidate}`]} onClick={() => useClean(run, o.candidate, false)}>
                          {cleaning[`${run.id}:${o.candidate}`] ? 'Cutting…' : `Use ${r.raw.clean.from.toFixed(1)} to ${r.raw.clean.to.toFixed(1)} s (${r.raw.clean.start === 0 ? 'before' : 'after'} the cut)`}
                        </button>
                      </span>
                    )}
                  </div>
                )}
                <video src={media(o.url)} data-take={`${run.id}:${o.candidate}`} controls loop preload="metadata" />
                <figcaption>
                  <span className="take-id">
                    <span className="take-n">Take {o.candidate}</span>
                  </span>
                  <button className="link-btn mono small" disabled={!!reviewing[`${run.id}:${o.candidate}`]} onClick={() => review(run, o.candidate)}>
                    {reviewing[`${run.id}:${o.candidate}`] ? 'Reviewing…' : 'Review'}
                  </button>
                  <button className={`link-btn mono small ${isMarked(`${run.id}:${o.candidate}`) ? 'pink' : ''}`} onClick={() => mark(versionOf(run, o.candidate, o.url, `#${o.candidate}`))}>
                    {isMarked(`${run.id}:${o.candidate}`) ? '已加入对比' : '加入对比'}
                  </button>
                  <button className={`btn btn-small take-pick ${picked[run.id] === o.candidate ? 'btn-primary' : ''}`} onClick={() => pick(run, o.candidate)}>
                    {picked[run.id] === o.candidate ? 'Picked' : 'Pick'}
                  </button>
                </figcaption>
              </figure>
              )
            })}
          </div>
        )}
        {previews
          .filter((o) => run.reviews?.[o.candidate])
          .map((o) => (
            <ReviewCard key={`rv${o.candidate}`} review={run.reviews[o.candidate]} title={`Review of #${o.candidate}`} videoKey={`${run.id}:${o.candidate}`} before={written} onRun={(p) => editRun?.(run, project, p)} />
          ))}
        {finishing?.runId === run.id && finishPanel(run)}
        {finishesOf(run.id).length > 0 && (
          <VersionsCard
            key={`v${run.id}`}
            run={run}
            finishes={finishesOf(run.id).slice().reverse()}
            notify={notify}
            marks={isMarked}
            onMark={mark}
            onCompare={compareNow}
            review={review}
            reviewing={reviewing}
            written={written}
            editRun={editRun}
            project={project}
            versionOf={versionOf}
            shotFromVersion={shotFromVersion}
            pictureToEdit={pictureToEdit}
          />
        )}
      </section>
    )
  }
  // an older run, folded: a frame, how many takes, when, where it stands, Open
  const earlierRow = (run, i) => {
    const previews = run.outputs.filter((o) => o.kind === 'preview')
    const fin = finishesOf(run.id).find((f) => f.status === 'success')
    const cover = (fin?.outputs.find((o) => o.kind === 'final') || previews[0])?.url
    const st = runStatus(run)
    const tm = runTime(run)
    return (
      <div key={run.id} className="pk-earlier-row">
        <span className="pk-earlier-media">{cover ? <video src={`${media(cover)}#t=0.5`} muted preload="metadata" /> : <span className="mono small dim">No take</span>}</span>
        <span className="pk-earlier-body">
          <b>
            Run {runs.length - i} · {previews.length} take{previews.length === 1 ? '' : 's'}
          </b>
          <span className="small dim">{[tm?.label, fin && 'finished'].filter(Boolean).join(' · ')}</span>
        </span>
        <StatusPill status={st[0]}>{st[1]}</StatusPill>
        <button className="btn" onClick={() => setOpenRuns((o) => [...o, run.id])}>
          Open
        </button>
      </div>
    )
  }
  // the picked take's Finish row, under its takes: each engine's own panel
  const finishPanel = (run) => {
    const started = (job) => (onStart(job), setFinishing(null))
    return (
      <div className="pk-finish-wrap">
        <button className="link-btn mono small pk-finish-close" onClick={() => setFinishing(null)}>
          Close the finish
        </button>
        {['seedance', 'happywan', 'kling45'].includes(run.plan?.engine) ? (
          <KeepPanel job={run} candidate={finishing.candidate} onStart={started} notify={notify} />
        ) : (
          <p className="dim small">这条是用已经停用的模型做的，只能查看和下载。</p>
        )}
      </div>
    )
  }


  return (
    <div className="shot shot-v2">
      <Hero art="shots" help="shot" back={{ label: 'All shots', onClick: () => go('library') }} kicker={`Shot · ${runs.length} run${runs.length === 1 ? '' : 's'}`}>
        <input className="shot-name" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => (!name.trim() ? setName(project.name) : name !== project.name && window.ivstudio.projects.rename(projectId, name).then(() => setProject((p) => (p?.id === projectId ? { ...p, name } : p)), (err) => notify(err.message)))} />
      </Hero>
      {runs[0] &&
        (() => {
          const r = runs[0]
          const req = r.plan.request || {}
          const res = r.plan.resolved || {}
          const ch = characters.find((c) => c.id === req.character)
          const pics = (req.media || []).filter((m) => m.kind !== 'video' && m.kind !== 'audio').length
          const vids = (req.media || []).filter((m) => m.kind === 'video').length
          const input = [pics && (pics === 1 ? 'A picture' : `${pics} pictures`), vids && (vids === 1 ? 'A video' : `${vids} videos`), ch?.name, req.prompt && 'your words'].filter(Boolean).join(', ') || 'Your words'
          const n = r.outputs.filter((o) => o.kind === 'preview').length || res.previews || 1
          const output = [`${n} 条预览`, res.seconds && `${res.seconds} 秒`, aspectWords(res.width, res.height)].filter(Boolean).join('，')
          const st = runStatus(r)
          const online = ONLINE[r.plan?.engine]
          return (
            <div className="pk-shot-strip">
              <InOut input={input} output={output} />
              <StatusPill status={st[0]}>{st[1]}</StatusPill>
              {online && <RunsDot runs="paid" label={`${online} online, price shown first`} />}
            </div>
          )
        })()}
      <div className="shot-actions">
        {runs[0] && editRun ? (
          <button className="btn btn-primary" onClick={() => editRun(runs[0], project)}>
            ↻ Edit the latest and run again
          </button>
        ) : (
          <button className="btn btn-small" onClick={() => go('create')}>
            New run
          </button>
        )}
        {runs.length > 0 && <SelectButton ms={ms} label="Select runs" />}
        {marked.length < 2 && (
          <Gated notify={notify} why={marked.length ? '已加入 1 条，再给另一条点“加入对比”。' : '先给两条视频点“加入对比”，就能并排看。'}>
            Compare
          </Gated>
        )}
        {marked.length >= 2 && (
          <span className="compare-bar">
            <button className="btn btn-small btn-primary" onClick={() => setComparing(true)}>
              Compare {marked.length}
            </button>
            <button className="link-btn mono small" onClick={() => setMarked([])}>
              Clear
            </button>
          </span>
        )}
      </div>
      {comparing && marked.length >= 2 && (
        <CompareViewer
          items={marked}
          pool={versions}
          onClose={() => {
            setComparing(false)
            setMarked([])
          }}
        />
      )}

      {runs.length === 0 && <p className="dim">No runs yet.</p>}
      {runs.slice(0, 1).map((run) => fullRun(run, 0))}
      {runs.length > 1 && (
        <Group id="shot-earlier" title="Earlier runs" sub="The same shot made before. Open one to see its takes." count={runs.length - 1} className="pk-earlier">
          <div className="pk-earlier-rows">{runs.slice(1).map((run, j) => (ms.on || openRuns.includes(run.id) || finishing?.runId === run.id ? fullRun(run, j + 1) : earlierRow(run, j + 1)))}</div>
        </Group>
      )}
      <SelectBar ms={ms} matching={runs.length} onDelete={deletePicked} busy={deleting} />
    </div>
  )
}
