import { useEffect, useRef, useState } from 'react'

// IV Studio's own confirmation dialog, in place of the system box:
//   if (await ask({ title: 'Delete "Theo"?', message: 'Its videos stay on disk.', confirm: 'Delete', danger: true })) ...
// With input ({ value, placeholder }), it asks for a few words and resolves with them (false when cancelled or empty).
// With dismiss, the cancel button is a choice of its own (false) and leaving the question (Esc, a click beside it) is null.
// <ConfirmHost /> is mounted once in App and shows whatever ask() requests.
let open = null

// The press of Enter (or space) that brings a question up is still down when it opens, and the browser hands the rest of
// that press to whatever has the focus by then: the question's own button. Until it is let go, it answers nothing.
let down = false
const PRESS = (e) => e.key === 'Enter' || e.key === ' '
window.addEventListener('keydown', (e) => PRESS(e) && (down = true), true)
window.addEventListener('keyup', (e) => PRESS(e) && (down = false), true)
window.addEventListener('blur', () => (down = false))
export function holdPress() {
  let same = down
  const stop = (e) => same && PRESS(e) && (e.preventDefault(), e.stopImmediatePropagation())
  const free = (e) => (e.type === 'blur' || PRESS(e)) && (same = false)
  const on = [['keydown', stop, true], ['keypress', stop, true], ['keyup', free, true], ['blur', free, false]]
  on.forEach((x) => window.addEventListener(...x))
  return () => on.forEach((x) => window.removeEventListener(...x))
}

export function ask(options) {
  // one question at a time: a newer one takes the place of the one that is up, and that one is left unanswered
  return new Promise((resolve) => (open ? open((was) => (was?.resolve(was.dismiss ? null : false), { ...options, resolve })) : resolve(window.confirm([options.title, options.message].filter(Boolean).join('\n\n')))))
}

export function ConfirmHost() {
  const [req, setReq] = useState(null)
  const okRef = useRef(null)
  const noRef = useRef(null)
  const inputRef = useRef(null)
  const [text, setText] = useState('')
  const leave = () => answer(req.dismiss ? null : false)
  useEffect(() => {
    open = setReq
    window.yyAsk = ask // the site's dialog dressing (web/js/dress.js) asks with it before a half-filled dialog is closed
    return () => (open = null)
  }, [])
  useEffect(() => {
    if (!req) return
    const drop = holdPress()
    setText(req.input?.value || '')
    if (req.input) setTimeout(() => inputRef.current?.select(), 0)
    // a deletion waits on Cancel: a stray Enter must not delete
    else (req.danger ? noRef : okRef).current?.focus()
    const onKey = (e) => {
      // Escape and the arrows belong to this question, not to the viewer it was asked from
      if (e.key === 'Escape') (e.preventDefault(), e.stopPropagation(), leave())
      else if (e.key.startsWith('Arrow') && !req.input) e.stopPropagation()
      // Enter on Cancel is Cancel; anywhere else it's yes
      else if (e.key === 'Enter' && !(e.target.tagName === 'BUTTON' && e.target !== okRef.current)) (e.preventDefault(), e.stopPropagation(), answer(true))
    }
    window.addEventListener('keydown', onKey, true)
    return () => (drop(), window.removeEventListener('keydown', onKey, true))
  }, [req])
  function answer(yes) {
    const words = (inputRef.current?.value || '').trim()
    req.resolve(req.input ? (yes && words ? words : false) : yes)
    setReq(null)
  }
  if (!req) return null
  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && leave()}>
      {/* leave: the cross and a click outside (web/js/dress.js) leave the question, they don't answer it. The braces
          matter: a value returned from a ref is run by React as its clean-up */}
      <div
        ref={(e) => {
          if (e) e.leave = leave
        }}
        className={`modal confirm ${req.danger ? 'danger' : ''}`} role="alertdialog" aria-modal="true" aria-labelledby="confirm-title">
        <p className="mono label">{req.kicker || (req.danger ? 'Are you sure?' : 'Confirm')}</p>
        <h2 id="confirm-title">{req.title}</h2>
        {req.message && <p className="confirm-message">{req.message}</p>}
        {req.input && <input ref={inputRef} className="confirm-input" value={text} placeholder={req.input.placeholder || ''} onChange={(e) => setText(e.target.value)} />}
        {req.details && (
          <dl className="confirm-details">
            {req.details.map(([k, v]) => (
              <div key={k}>
                <dt className="mono">{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        )}
        <div className="modal-foot">
          <span className="spacer" />
          <button ref={noRef} className="btn btn-small" onClick={() => answer(false)}>
            {req.cancel || 'Cancel'}
          </button>
          <button ref={okRef} className={`btn btn-small ${req.danger ? 'btn-danger' : 'btn-primary'}`} onClick={() => answer(true)}>
            {req.confirm || 'OK'}
          </button>
        </div>
      </div>
    </div>
  )
}
