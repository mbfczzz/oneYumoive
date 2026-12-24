import { useEffect, useRef, useState } from 'react'
import eyeOpen from '../assets/eye.webp'
import eyeClosed from '../assets/eye-closed.webp'
import Help from './Help'

// Going into Incognito: in place of a plain confirm, a themed window that says what Incognito is, with the IV eye
// closing as it opens. App.jsx shows it for the switch into Incognito only; leaving keeps the plain confirm.
export default function IncognitoIntro({ open, onClose, onGo }) {
  const [going, setGoing] = useState(false)
  const goRef = useRef(null)

  useEffect(() => {
    if (!open) return
    setGoing(false)
    setTimeout(() => goRef.current?.focus(), 0)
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
    <div className="incog-backdrop" onPointerDown={(e) => e.target === e.currentTarget && !going && onClose()}>
      <div className="incog-intro" role="dialog" aria-modal="true" aria-labelledby="incog-title" aria-describedby="incog-lead">
        <div className="incog-art" aria-hidden="true">
          <img className="incog-eye incog-eye-open" src={eyeOpen} alt="" />
          <img className="incog-eye incog-eye-closed" src={eyeClosed} alt="" />
          <span className="incog-lid" />
        </div>

        <div className="incog-body">
          <div className="incog-kicker-row">
            <p className="mono incog-kicker">Incognito</p>
            <Help page="incognito" compact />
          </div>
          <h2 id="incog-title">Go incognito</h2>
          <p id="incog-lead" className="incog-lead">
            A separate, private IV Studio. What you make there stays there, and nothing from your normal space shows up.
          </p>

          <ul className="incog-points">
            <li style={{ '--i': 0 }}>
              <b>Private</b>
              <span>Shots, sequences, edits, songs, voices, characters and exports made in Incognito never show in the normal app. It’s never counted in usage stats.</span>
            </li>
            <li style={{ '--i': 1 }}>
              <b>Comes along</b>
              <span>Your characters and voices. Settings and models are shared, so nothing needs setting up again.</span>
            </li>
            <li style={{ '--i': 2 }}>
              <b>Saved apart</b>
              <span>
                Everything is kept in Incognito’s own data folder. Closing IV Studio turns Incognito off.
              </span>
            </li>
          </ul>

          <div className="incog-foot">
            <span className="small dim">IV Studio restarts into Incognito.</span>
            <span className="spacer" />
            <button className="btn btn-small" disabled={going} onClick={onClose}>
              Not now
            </button>
            <button ref={goRef} className="btn btn-small btn-primary incog-go" disabled={going} onClick={go}>
              {going ? 'Restarting…' : 'Go incognito'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
