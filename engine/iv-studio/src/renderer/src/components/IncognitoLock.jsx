import { useEffect, useRef, useState } from 'react'
import './IncognitoGuard.css'

// The Incognito lock screen: the whole window while Incognito is locked (main.jsx shows it for ?guard=lock, which the
// main process loads in place of the app; src/main/incognitoguard.js). It's a page of its own, so nothing made in
// Incognito is loaded behind it, and the main process answers it nothing but the guard's own calls.
// Back to the normal space needs no PIN: the normal space shows nothing private.
export default function IncognitoLock() {
  const [st, setSt] = useState(null)
  const [pin, setPin] = useState('')
  const [err, setErr] = useState('')
  const [working, setWorking] = useState(false)
  const [forgot, setForgot] = useState(false)
  const [fresh, setFresh] = useState('')
  const [again, setAgain] = useState('')
  const [waitUntil, setWaitUntil] = useState(0)
  const [now, setNow] = useState(Date.now())
  const pinRef = useRef(null)
  const g = window.ivstudio.guard

  const refresh = () =>
    g.status().then(
      (s) => (setSt(s), setWaitUntil(s.wait ? Date.now() + s.wait : 0)),
      () => {}
    )
  useEffect(() => {
    refresh()
    return g.onChange(refresh)
  }, [])
  useEffect(() => {
    if (!waitUntil) return
    const t = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(t)
  }, [waitUntil])
  useEffect(() => {
    if (st && !forgot) setTimeout(() => pinRef.current?.focus(), 0)
  }, [st?.locked, forgot])
  // opened somehow without a lock (unlocked in the meantime): the app's own page
  useEffect(() => {
    if (st && !st.locked && st.incognito !== undefined) window.location.replace(window.location.href.split('?')[0])
  }, [st])

  const wait = Math.max(0, waitUntil - now)
  const helloName = st?.hello?.name || 'Windows Hello'
  const digits = (v) => v.replace(/\D/g, '').slice(0, 12)

  async function run(fn) {
    setWorking(true)
    setErr('')
    try {
      await fn()
    } catch (x) {
      setErr(x.message)
      refresh()
      setWorking(false)
    }
  }
  const unlock = (e) => {
    e?.preventDefault()
    if (!pin || working || wait) return
    run(async () => {
      try {
        await g.unlock(pin)
      } finally {
        setPin('')
        setTimeout(() => pinRef.current?.focus(), 0)
      }
    })
  }
  const hello = () => run(() => g.hello())
  const back = () => run(() => g.leave())
  const reset = (e) => {
    e?.preventDefault()
    if (fresh !== again) return setErr('The two PINs aren’t the same.')
    run(() => g.resetPin(fresh))
  }

  // the site's own dialog (web/js/dress.js dresses it): the title on its paper, what to do beside it, the buttons below
  const s = Math.ceil(wait / 1000)
  const note = wait ? `输错太多次，${s < 60 ? `${s} 秒` : `${Math.ceil(s / 60)} 分钟`}后再试。` : err
  return (
    <div className="guard-lock">
      <main className="modal guard-card" role="dialog" aria-modal="true" aria-labelledby="guard-title" aria-describedby="guard-lead">
        {!forgot ? (
          <>
            <h1 id="guard-title">无痕上着锁</h1>
            <p id="guard-lead">输入 PIN 才能打开。在这之前，里面做的东西一样也不显示。</p>
            <form id="guard-form" onSubmit={unlock}>
              <input ref={pinRef} type="password" className="confirm-input" inputMode="numeric" autoComplete="off" placeholder="PIN" aria-label="PIN" value={pin} disabled={!st || working || !!wait} onChange={(e) => setPin(digits(e.target.value))} />
            </form>
            {st?.hello?.on && (
              <button className="btn" disabled={working} onClick={hello}>
                Use {helloName}
              </button>
            )}
          </>
        ) : (
          <>
            <h1 id="guard-title">忘了 PIN？</h1>
            {st?.hello?.available ? (
              <>
                <p id="guard-lead">Type a new PIN, then confirm it’s you with {helloName}. Everything in Incognito stays as it is.</p>
                <form id="guard-form" onSubmit={reset}>
                  <input type="password" className="confirm-input" inputMode="numeric" autoComplete="off" placeholder="New PIN" aria-label="New PIN" value={fresh} disabled={working} onChange={(e) => setFresh(digits(e.target.value))} />
                  <input type="password" className="confirm-input" inputMode="numeric" autoComplete="off" placeholder="New PIN again" aria-label="New PIN again" value={again} disabled={working} onChange={(e) => setAgain(digits(e.target.value))} />
                </form>
              </>
            ) : (
              <p id="guard-lead">没有 PIN 就打不开了。想重新开始，先回普通空间，在设置里用“粉碎无痕数据”：里面做的所有东西会删掉，锁也一起去掉。</p>
            )}
          </>
        )}
        {note && (
          <p className="guard-note" role="alert">
            {note}
          </p>
        )}
        <button type="button" className="link-btn guard-turn" disabled={working} onClick={() => (setForgot(!forgot), setErr(''), setFresh(''), setAgain(''))}>
          {forgot ? '返回输入 PIN' : '忘了 PIN？'}
        </button>
        <div className="modal-foot">
          <button className="btn" disabled={working} onClick={back}>
            Back to the normal space
          </button>
          {!forgot ? (
            <button type="submit" form="guard-form" className="btn btn-primary" disabled={!pin || working || !!wait}>
              {working ? 'Checking…' : 'Unlock'}
            </button>
          ) : (
            st?.hello?.available && (
              <button type="submit" form="guard-form" className="btn btn-primary" disabled={working || fresh.length < 4 || !again}>
                {working ? `Waiting for ${helloName}…` : `Confirm with ${helloName}`}
              </button>
            )
          )}
        </div>
      </main>
      <IncognitoIdleNotice />
    </div>
  )
}

// The 30 second "Leaving Incognito" notice before leave-when-idle acts, with Stay. Shown in the app (App.jsx, in
// Incognito) and on the lock page; the main process says when (guard:notice).
export function IncognitoIdleNotice() {
  const [n, setN] = useState(null)
  const [now, setNow] = useState(Date.now())
  useEffect(() => window.ivstudio.guard.onNotice((p) => setN(p?.show ? { until: Date.now() + (p.seconds || 30) * 1000, action: p.action } : null)), [])
  useEffect(() => {
    if (!n) return
    const t = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(t)
  }, [n])
  if (!n) return null
  const left = Math.max(0, Math.ceil((n.until - now) / 1000))
  return (
    <div className="guard-notice" role="alertdialog" aria-labelledby="guard-notice-title" aria-describedby="guard-notice-why">
      <div className="guard-notice-text">
        <b id="guard-notice-title">
          {left} 秒后{n.action === 'lock' ? '锁上' : '退出'}无痕
        </b>
        <span id="guard-notice-why" className="small dim">
          有一阵子没有人在用了。
        </span>
      </div>
      <button className="btn btn-small btn-primary" autoFocus onClick={() => (window.ivstudio.guard.stay().catch(() => {}), setN(null))}>
        我还在用
      </button>
    </div>
  )
}
