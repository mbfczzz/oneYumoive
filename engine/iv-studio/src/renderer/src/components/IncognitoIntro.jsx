import { useEffect, useState } from 'react'

// Going into Incognito: a window that says what Incognito is. App.jsx shows it for the switch into Incognito only; leaving keeps the plain confirm.
export default function IncognitoIntro({ open, onClose, onGo }) {
  const [going, setGoing] = useState(false)

  useEffect(() => {
    if (!open) return
    setGoing(false)
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (e) => {
      if (e.key === 'Escape' && !going) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, going])

  if (!open) return null
  async function go() {
    setGoing(true)
    try {
      await onGo()
    } catch {
      setGoing(false)
    }
  }

  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && !going && onClose()}>
      <div className="modal incog-ask" role="dialog" aria-modal="true" aria-labelledby="incog-title" aria-describedby="incog-lead">
        <h2 id="incog-title">Go incognito</h2>
        <p id="incog-lead">A separate, private IV Studio. What you make there stays there, and nothing from your normal space shows up.</p>
        <dl className="incog-rows">
          <div>
            <dt>Private</dt>
            <dd>Shots, sequences, edits, songs, voices, characters and exports made in Incognito never show in the normal app. It’s never counted in usage stats.</dd>
          </div>
          <div>
            <dt>Comes along</dt>
            <dd>Your characters and voices. Settings and models are shared, so nothing needs setting up again.</dd>
          </div>
          <div>
            <dt>Saved apart</dt>
            <dd>Everything is kept in Incognito’s own data folder. Closing IV Studio turns Incognito off.</dd>
          </div>
        </dl>
        <div className="modal-foot">
          <button className="btn" disabled={going} onClick={onClose}>
            Not now
          </button>
          <button className="btn btn-primary" disabled={going} onClick={go}>
            {going ? 'Restarting…' : 'Go incognito'}
          </button>
        </div>
      </div>
    </div>
  )
}
