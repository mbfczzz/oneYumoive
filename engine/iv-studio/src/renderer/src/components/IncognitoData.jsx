import { useEffect, useRef, useState } from 'react'
import { SetCard, SetField, SetSwitch, Pill, SetPath } from './SettingsKit'

// Settings → Incognito (src/main/incognitodata.js): clean exports, auto-delete and Shred Incognito. useIncognitoNotices
// shows the auto-delete and Shred notices.

const D = () => window.ivstudio.incogData
const size = (b) => (b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(1)} GB` : b >= 1024 ** 2 ? `${Math.round(b / 1024 ** 2)} MB` : b ? `${Math.max(1, Math.round(b / 1024))} KB` : '0 MB')
const AUTO = [
  [0, 'Off'],
  [1, '1 day'],
  [7, '7 days'],
  [30, '30 days']
]

export function IncognitoCard({ n, settings, setSettings, notify, incognito }) {
  const [status, setStatus] = useState(null)
  const [plan, setPlan] = useState(null)
  const [word, setWord] = useState('')
  const [shredding, setShredding] = useState(false)
  const load = () => D().status().then(setStatus, () => {})
  useEffect(() => {
    load()
  }, [])
  async function save(patch) {
    try {
      setSettings(await window.ivstudio.settings.set(patch))
      load()
      window.dispatchEvent(new Event('iv:incogdata'))
    } catch (err) {
      notify(err.message)
    }
  }
  async function preview() {
    setWord('')
    try {
      setPlan(await D().shredPlan())
    } catch (err) {
      notify(err.message)
    }
  }
  async function shred() {
    setShredding(true)
    try {
      const r = await D().shred(word)
      notify(r.restarting ? `${r.said} IV Studio restarts into your normal space.` : `${r.said} Incognito is empty now.`, 'info')
      setPlan(null)
      setWord('')
    } catch (err) {
      notify(err.message)
    }
    setShredding(false)
  }
  const s = settings
  const clean = s.incognitoCleanExports !== false
  const days = Number(s.incognitoAutoDelete) || 0
  const ready = plan && plan.targets.some((t) => t.exists && !t.refused)
  return (
    <SetCard
      id="incogdata"
      n={n}
      title="Incognito"
      sub="How Incognito keeps what you make private. These apply while you’re in Incognito, unless a line says otherwise."
      aside={incognito ? <Pill tone="warn">In Incognito now</Pill> : null}
    >
      {status?.rendersDir && (
        <SetField label="存放位置" hint="无痕空间里做的东西单独放在这里。">
          <SetPath path={status.rendersDir} />
        </SetField>
      )}

      <SetField label="Clean exports" hint="Files you save, download or export carry no prompt, workflow, seed or settings: picture text and EXIF are stripped and videos are copied without their tags (not re-encoded).">
        <SetSwitch checked={clean} onChange={(v) => save({ incognitoCleanExports: v })}>
          In Incognito
        </SetSwitch>
        <SetSwitch checked={!!s.cleanExportsEverywhere} onChange={(v) => save({ cleanExportsEverywhere: v })}>
          In the normal space too
        </SetSwitch>
      </SetField>

      <SetField label="Auto-delete" hint="Each time Incognito starts, renders, shots, edits, songs and other things you made that are older than this are deleted. Characters and voices stay.">
        <div className="set-seg" role="radiogroup" aria-label="Auto-delete">
          {AUTO.map(([d, label]) => (
            <button key={d} role="radio" aria-checked={days === d} className={`btn btn-small ${days === d ? 'btn-primary' : ''}`} onClick={() => save({ incognitoAutoDelete: d })}>
              {label}
            </button>
          ))}
        </div>
      </SetField>

      <SetField label="Shred Incognito" hint="Permanently deletes everything made in Incognito. Your normal space, and the characters and voices kept there, aren’t touched. This also removes the Incognito lock, if you set one.">
        {!plan ? (
          <button className="btn btn-small" onClick={preview}>
            Show what would be deleted…
          </button>
        ) : (
          <div className="incog-shred">
            <ul className="incog-shred-list">
              {plan.targets.map((t) => (
                <li key={t.path} className={t.refused ? 'refused' : ''}>
                  <b>{t.label}</b>
                  <SetPath path={t.path} />
                  <span className="small dim">{t.refused ? `Left alone: ${t.refused}` : t.exists ? `${t.files} file${t.files === 1 ? '' : 's'}, ${size(t.bytes)}${t.links ? `, ${t.links} shared link${t.links === 1 ? '' : 's'} (only the link goes)` : ''}` : 'Nothing there'}</span>
                </li>
              ))}
            </ul>
            {plan.lock && <p className="small">The Incognito lock is removed too.</p>}
            <p className="small">
              {ready ? (
                <>
                  {plan.files} file{plan.files === 1 ? '' : 's'}, {size(plan.bytes)} in all. This can’t be undone.{plan.inIncognito ? ' IV Studio then restarts into your normal space.' : ''}
                </>
              ) : (
                'There’s nothing to shred.'
              )}
            </p>
            <div className="set-inline">
              <input className="mono incog-shred-word" value={word} placeholder={`Type ${plan.word}`} aria-label={`Type ${plan.word} to confirm`} disabled={!ready || shredding} onChange={(e) => setWord(e.target.value)} />
              <button className="btn btn-small btn-danger" disabled={!ready || shredding || word.trim() !== plan.word} onClick={shred}>
                {shredding ? 'Shredding…' : 'Shred Incognito'}
              </button>
              <button className="link-btn" disabled={shredding} onClick={() => (setPlan(null), setWord(''))}>
                Cancel
              </button>
            </div>
          </div>
        )}
      </SetField>
    </SetCard>
  )
}

// Auto-delete and Shred notices (the same one at most every 8 s)
export function useIncognitoNotices(notify) {
  const last = useRef({})
  useEffect(() => {
    const api = D()
    if (!api) return
    const show = (text, kind) => {
      if (!text) return
      const now = Date.now()
      if (now - (last.current[text] || 0) < 8000) return
      last.current[text] = now
      notify(text, kind)
    }
    api.notice().then((t) => show(t, 'info'), () => {})
    return api.onNotice((t) => show(t, 'info'))
  }, [])
}
