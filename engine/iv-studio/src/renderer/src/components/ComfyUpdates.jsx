import { useEffect, useState } from 'react'
import { ask } from './Confirm'
import StartComfy, { RestartComfy } from './StartComfy'
import { SetCard, Pill } from './SettingsKit'

// ComfyUI updates: one card for this PC's ComfyUI, ComfyUI-Manager, every custom node pack and IV Studio's own node
// packs. It shows the last check at once (IV Studio checks by itself a little after launch and every 12 hours, while
// ComfyUI is idle: appupdate.js ComfyChecker), and Update all does the lot with one restart and checks again
// (studio.js updateComfy). The same card sits in Settings (card) and in Setup → ComfyUI and GPU.

// The last check, the switch and the last update, kept current by the main process (comfy:updates).
export function useComfyUpdates() {
  const [view, setView] = useState(null)
  useEffect(() => {
    window.ivstudio.setup.updates.state().then(setView, () => {})
    return window.ivstudio.setup.updates.onChange(setView)
  }, [])
  return view
}
export const hasComfyUpdates = (v) => v?.summary?.kind === 'updates'

// Beside Settings in the sidebar: a small Updates chip when ComfyUI or its node packs have updates. It shows
// beside Setup's red "to fix" dot too, so a missing piece never hides an update.
export function UpdatesChip() {
  const view = useComfyUpdates()
  if (!hasComfyUpdates(view)) return null
  return (
    <span className="nav-chip mono" title={`${view.summary.text} Update them in Settings → ComfyUI updates.`}>
      Updates
    </span>
  )
}

const PHASE = {
  starting: 'Getting ready…',
  snapshot: 'Saving a snapshot, so Undo can put it back…',
  packs: 'Adding IV Studio’s node packs…',
  restoring: 'Putting the snapshot back…',
  restarting: 'Restarting ComfyUI…',
  checking: 'Checking again…'
}
const count = (results = [], status) => results.filter((r) => r.status === status && r.pack !== 'comfyui').length
const when = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '')
const clean = (msg) => String(msg || '').replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
function ago(iso) {
  if (!iso) return null
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m} minute${m === 1 ? '' : 's'} ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} hour${h === 1 ? '' : 's'} ago`
  return when(iso)
}
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

export default function ComfyUpdates({ notify, recheck, comfyUp = true, remote = false, card = false, n }) {
  const view = useComfyUpdates()
  const [busy, setBusy] = useState(null) // 'check' | 'update' | 'undo' | 'manager'
  const [progress, setProgress] = useState(null)
  const [result, setResult] = useState(null)
  const [stuck, setStuck] = useState(false) // ComfyUI didn't come back: offer Start and Undo
  const [showPacks, setShowPacks] = useState(false)
  const [, tick] = useState(0)
  useEffect(() => window.ivstudio.setup.updates.onProgress(setProgress), [])
  useEffect(() => {
    const t = setInterval(() => tick((x) => x + 1), 60000) // "Checked 5 minutes ago" stays true
    return () => clearInterval(t)
  }, [])

  const sum = view?.summary
  const checking = busy === 'check' || view?.status === 'checking'
  const managerMissing = sum?.reason === 'manager'
  const canUpdate = comfyUp && !remote && sum?.kind === 'updates' && !busy && !checking

  async function check() {
    setBusy('check')
    setResult(null)
    try {
      await window.ivstudio.setup.updates.check()
    } catch (err) {
      notify(clean(err.message))
    } finally {
      setBusy(null)
    }
  }

  async function run() {
    const yes = await ask({
      title: 'Update ComfyUI and its node packs?',
      message: `${sum.text} IV Studio saves a snapshot first, updates it all, then restarts ComfyUI once and checks again. Renders can’t run meanwhile. Undo last update puts it all back.`,
      confirm: 'Update all'
    })
    if (!yes) return
    setBusy('update')
    setResult(null)
    setStuck(false)
    setProgress({ phase: 'starting' })
    try {
      setResult({ kind: 'update', ...(await window.ivstudio.setup.updates.run()) })
      recheck?.()
    } catch (err) {
      notify(clean(err.message))
      setStuck(true)
    } finally {
      setBusy(null)
      setProgress(null)
    }
  }

  async function undoLast() {
    const yes = await ask({ title: 'Undo the last update?', message: `ComfyUI and its node packs go back to the snapshot from ${when(view?.last?.at)}, then ComfyUI restarts.`, confirm: 'Undo', danger: true })
    if (!yes) return
    setBusy('undo')
    setResult(null)
    setProgress(null)
    try {
      setResult({ kind: 'undo', ...(await window.ivstudio.setup.updates.undo()) })
      setStuck(false)
      recheck?.()
    } catch (err) {
      notify(clean(err.message))
    } finally {
      setBusy(null)
      setProgress(null)
    }
  }

  async function addManager() {
    setBusy('manager')
    setResult(null)
    try {
      const r = await window.ivstudio.setup.updates.installManager()
      const failed = r.results.find((x) => x.status === 'failed')
      if (failed) notify(failed.detail)
      else setResult({ kind: 'manager', ...r })
      recheck?.()
    } catch (err) {
      notify(clean(err.message))
    } finally {
      setBusy(null)
      setProgress(null)
    }
  }

  async function setAuto(on) {
    try {
      await window.ivstudio.setup.updates.auto(on)
    } catch (err) {
      notify(clean(err.message))
    }
  }

  // ---------- what the card says ----------
  let headline
  if (remote) headline = 'Your renders run on a cloud ComfyUI, which IV Studio doesn’t update from here.'
  else if (!view) headline = '…'
  else if (checking) headline = 'Checking ComfyUI and your node packs for updates… This takes a minute or two.'
  else if (view.status === 'error') headline = `Couldn’t check: ${view.error}`
  else if (!sum) headline = comfyUp ? 'Not checked yet.' : 'Not checked yet. Start ComfyUI to check it.'
  else if (sum.kind === 'current') headline = `Everything is up to date: ComfyUI ${sum.comfyui?.current || ''} and your ${plural(sum.installed, 'node pack')}.`.replace('  ', ' ')
  else if (sum.kind === 'updates') headline = null // the lines below say it
  else if (result?.kind === 'manager' && !result.restarted) headline = null // the result says Manager is in, and what's next
  else headline = sum.text
  const core = sum?.kind === 'updates' ? sum.comfyui : null
  const line = progress && (progress.phase === 'updating' ? `Updating ${progress.done ?? 0} of ${progress.total ?? '?'}…` : progress.phase === 'packs' && progress.label ? `Adding IV Studio’s node packs: ${progress.label}…` : PHASE[progress.phase])
  const failed = result?.kind === 'update' ? [...(result.results || []), ...(result.ivPacks || [])].filter((r) => !r.ok) : []
  const after = result?.after?.summary
  const pill = remote ? null : checking ? <Pill>Checking</Pill> : sum?.kind === 'updates' ? <Pill tone="warn">Updates</Pill> : sum?.kind === 'current' ? <Pill tone="ok">Up to date</Pill> : null
  const updated = result?.kind === 'update' ? count(result.results, 'updated') : 0
  const added = result?.kind === 'update' ? count(result.ivPacks, 'added') : 0

  const body = (
    <div className="comfy-updates">
      {headline && <p className="small">{headline}</p>}
      {sum?.kind === 'updates' && !checking && (
        <ul className="comfy-updates-list small">
          {sum.desktop ? (
            <li>The ComfyUI Desktop app updates ComfyUI and ComfyUI-Manager itself; this updates the node packs.</li>
          ) : core?.behind ? (
            <li>
              <strong className="mono">
                ComfyUI {core.current} → {core.latest}
              </strong>
            </li>
          ) : (
            core?.current && <li className="dim">ComfyUI {core.current} is {core.current === 'nightly' ? 'on nightly' : 'the newest stable release'}</li>
          )}
          {sum.packs?.length > 0 && (
            <li>
              <strong>{sum.packs.length === 1 ? '1 node pack has an update' : `${sum.packs.length} node packs have updates`}</strong>{' '}
              <button className="link-btn mono small" aria-expanded={showPacks} onClick={() => setShowPacks((v) => !v)}>
                {showPacks ? 'Hide' : `Show the ${sum.packs.length}`}
              </button>
              {showPacks && <div className="dim small comfy-updates-packs">{sum.packs.join(', ')}</div>}
            </li>
          )}
          {sum.ivText && <li>{sum.ivText}</li>}
          {sum.policy?.startsWith('nightly') && <li className="dim">ComfyUI-Manager is set to nightly, so ComfyUI follows that.</li>}
        </ul>
      )}
      {managerMissing && !checking && sum.ivText && <p className="small dim">{sum.ivText} Setup → Node packs adds them.</p>}
      {!remote && view && (view.at || view.last) && !checking && (
        <p className="dim small comfy-updates-meta">{[view.at && `Checked ${ago(view.at)}`, view.last && !view.last.undoneAt && `Last update ${when(view.last.at)}`].filter(Boolean).join(' · ')}</p>
      )}
      {!remote && (
        <div className="row-actions">
          {managerMissing ? (
            <button className="btn btn-small btn-primary" disabled={!!busy || !comfyUp} onClick={addManager}>
              {busy === 'manager' ? 'Installing…' : 'Install ComfyUI-Manager'}
            </button>
          ) : (
            <button className="btn btn-small btn-primary" disabled={!canUpdate} onClick={run} title={sum?.kind === 'updates' ? undefined : 'Nothing to update'}>
              {busy === 'update' ? 'Updating…' : 'Update all'}
            </button>
          )}
          <button className="btn btn-small" disabled={!!busy || checking || !comfyUp} onClick={check}>
            {checking ? 'Checking…' : 'Check now'}
          </button>
          {view?.last && !view.last.undoneAt && (
            <button className="link-btn mono" disabled={!!busy || checking} onClick={undoLast}>
              {busy === 'undo' ? 'Undoing…' : 'Undo last update'}
            </button>
          )}
          {!comfyUp && <StartComfy notify={notify} recheck={recheck} />}
        </div>
      )}
      {line && (
        <p className="small comfy-updates-progress" role="status">
          {line}
        </p>
      )}
      {result?.kind === 'update' && (
        <p className="small">
          {'Done. '}
          {result.comfyuiBefore && result.comfyuiAfter && result.comfyuiBefore !== result.comfyuiAfter ? `ComfyUI ${result.comfyuiBefore} → ${result.comfyuiAfter}. ` : result.comfyuiAfter ? `ComfyUI ${result.comfyuiAfter}. ` : ''}
          {[updated && `${plural(updated, 'node pack')} updated`, added && `${added} of IV Studio’s added`].filter(Boolean).join(', ')}
          {updated || added ? '. ' : ''}
          {after?.kind === 'current' ? 'Everything is up to date.' : after?.kind === 'updates' ? `Still to update: ${after.text}` : ''}
          {!result.reported && <span className="dim"> ComfyUI-Manager didn’t report each pack; its console has the details.</span>}
        </p>
      )}
      {failed.length > 0 && (
        <ul className="checks node-lines">
          {failed.map((f) => (
            <li key={f.pack} className="missing">
              <span className="check-icon">✕</span>
              <div>
                <div>{f.pack}</div>
                <div className="dim small">{f.message}</div>
              </div>
              <span />
            </li>
          ))}
        </ul>
      )}
      {result?.kind === 'undo' && (
        <p className="small">
          {result.startNeeded
            ? 'The snapshot is set to restore: start ComfyUI, then press Undo last update again to finish.'
            : `Put back the snapshot${result.version ? `, ComfyUI ${result.version}` : ''}, and restarted ComfyUI.`}
          {result.reenabled?.length > 0 && <span className="dim"> Switched back on {result.reenabled.join(', ')} (ComfyUI-Manager’s restore switches off packs a snapshot can’t track).</span>}
        </p>
      )}
      {result?.kind === 'manager' &&
        (result.restarted ? (
          <p className="small">ComfyUI-Manager is in, and ComfyUI restarted to load it.</p>
        ) : (
          <p className="notice">
            ComfyUI-Manager is in. ComfyUI loads it when it restarts{result.why ? `: ${result.why}` : '.'} <RestartComfy notify={notify} recheck={recheck} />
          </p>
        ))}
      {stuck && (
        <p className="notice">
          If ComfyUI didn’t come back, start it again, or Undo last update. ComfyUI’s own window shows what went wrong. <StartComfy notify={notify} recheck={recheck} />
        </p>
      )}
      {!remote && view && (
        <label className="switch-toggle small comfy-updates-auto">
          <input type="checkbox" checked={!!view.auto} onChange={(e) => setAuto(e.target.checked)} />
          <span className="switch-track">
            <span className="switch-knob" />
          </span>
          Check by itself after launch and every 12 hours, while ComfyUI is idle
        </label>
      )}
    </div>
  )

  if (card)
    return (
      <SetCard id="comfyupdates" n={n} title="ComfyUI updates" sub="ComfyUI, ComfyUI-Manager and every node pack, IV Studio’s own included, updated in one go. Undo puts it all back." aside={pill}>
        {body}
      </SetCard>
    )
  return (
    <div className="node-install">
      <div className="dim small comfy-updates-head">Updates {pill}</div>
      {body}
    </div>
  )
}
