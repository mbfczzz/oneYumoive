import { useEffect, useRef, useState } from 'react'
import WizIcon from './WizIcons'

// The paid confirm (builders plan B3; Matthew, 2026-11-30: "make this popup way nicer also design wise"): what Film it
// is about to spend, before anything starts. A total per money with what it leaves, one card per shot with its model,
// length and price, the shots that weren't lined up and why, and how paying works folded away. paidConfirm.js builds
// the plan from the queued items; askPaid(plan) resolves true for Film them, false for Cancel (or Escape).
let open = null
export function askPaid(plan) {
  return new Promise((resolve) => (open ? open({ ...plan, resolve }) : resolve(window.confirm(plan.title))))
}

export function PaidConfirmHost() {
  const [req, setReq] = useState(null)
  const okRef = useRef(null)
  useEffect(() => {
    open = setReq
    return () => (open = null)
  }, [])
  useEffect(() => {
    if (!req) return
    okRef.current?.focus()
    const onKey = (e) => {
      if (e.key === 'Escape') answer(false)
      else if (e.key === 'Enter' && req.canGo) answer(true)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [req])
  if (!req) return null
  function answer(yes) {
    req.resolve(!!yes)
    setReq(null)
  }
  let k = 0
  return (
    <div className="modal-backdrop paid-backdrop" onPointerDown={(e) => e.target === e.currentTarget && answer(false)}>
      <div className="paid-pop" role="alertdialog" aria-modal="true" aria-labelledby="paid-title">
        <div className="paid-head">
          <span className="paid-head-icon">
            <WizIcon name={req.noun === 'scene' ? 'music' : 'clapper'} size={26} />
          </span>
          <div>
            <p className="mono paid-kicker">{req.kicker}</p>
            <h2 id="paid-title">{req.title}</h2>
            {req.film && <p className="paid-film">{req.film}</p>}
          </div>
          <button className="lora-chip-x paid-x" aria-label="Cancel" onClick={() => answer(false)}>
            ×
          </button>
        </div>

        {req.groups.map((g) => (
          <section key={g.money} className={`paid-group ${g.short ? 'short' : ''}`}>
            <div className="paid-total">
              <div>
                <span className="mono paid-money">
                  <WizIcon name="coin" size={15} /> {g.money}
                </span>
                <b className="paid-sum">{g.total}</b>
              </div>
              {g.left && (
                <div className="paid-left">
                  <span className="paid-meter" aria-hidden="true">
                    <span style={{ '--w': `${g.share}%` }} />
                  </span>
                  <span className="small">{g.short ? <b className="paid-short">Not enough: these stay waiting in the queue</b> : g.left}</span>
                </div>
              )}
            </div>
            <ul className="paid-rows">
              {g.rows.map((r) => (
                <li key={r.id} className={`paid-row m-${r.model}`} style={{ '--i': k++ }}>
                  <span className="paid-model mono">{r.modelName}</span>
                  <span className="paid-what">
                    <b>{r.name}</b>
                    <span className="small dim">{r.meta}</span>
                  </span>
                  <span className="paid-price mono">{r.price}</span>
                </li>
              ))}
            </ul>
          </section>
        ))}

        {req.free > 0 && (
          <p className="paid-free small">
            <WizIcon name="check" size={15} /> {req.freeWords}
          </p>
        )}
        {req.held.length > 0 && (
          <div className="paid-held">
            <span className="mono paid-held-head">
              <WizIcon name="alert" size={15} /> Not lined up
            </span>
            {req.held.map((h) => (
              <p key={h.label} className="small">
                <b>{h.name}</b> {h.why}
              </p>
            ))}
          </div>
        )}
        <details className="paid-how">
          <summary className="mono small">How paying works</summary>
          <ul className="small">
            <li>Each {req.noun} is agreed at its own price. IV Studio checks it again just before it starts, and one whose price went up stops and asks you again.</li>
            <li>Comfy credits and Higgsfield credits are counted apart, never added together.</li>
            <li>A take that has started can’t be stopped on Higgsfield’s plan. One that fails is never sent again by itself.</li>
            <li>Each take is final as it is: it lands in the {req.noun === 'scene' ? 'music video' : 'film'} finished, with no finishing render.</li>
          </ul>
        </details>

        <div className="paid-foot">
          <button className="btn" onClick={() => answer(false)}>
            Cancel
          </button>
          <button ref={okRef} className="btn btn-primary paid-go" disabled={!req.canGo} onClick={() => answer(true)}>
            {req.confirm}
          </button>
        </div>
      </div>
    </div>
  )
}
