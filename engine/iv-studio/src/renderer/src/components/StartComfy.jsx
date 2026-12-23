import { useEffect, useState } from 'react'

// "Start ComfyUI": runs the person's own ComfyUI launcher (Settings → ComfyUI) and rechecks once it answers.
// Shown in the title bar and on Setup while ComfyUI on this PC isn't running. While it waits for ComfyUI to answer,
// "Stop waiting" ends the wait (GitHub #50: a launcher that asks something first kept the button greyed out for up
// to 6 minutes); nothing is closed, and Start ComfyUI can be pressed again.
// A ComfyUI that is running but stopped answering (hung: main's comfy:hung) gets Restart ComfyUI instead, which stops
// that process and starts it again; it's asked about when this shows and every 30 s while it does.
export default function StartComfy({ notify, recheck, className = 'btn btn-small' }) {
  const [state, setState] = useState(null)
  const [hung, setHung] = useState(null) // null, or the message
  useEffect(() => {
    window.ivstudio.comfy.launcher().then((l) => l.starting && setState('starting')).catch(() => {})
    let live = true
    const ask = () => window.ivstudio.comfy.hung?.().then((h) => live && setHung(h?.hung ? h.message : null), () => {})
    ask()
    const t = setInterval(ask, 30000)
    const off = window.ivstudio.comfy.onState((s) => {
      setState(s.state === 'starting' ? 'starting' : null)
      if (s.state === 'up') (setHung(null), recheck?.())
      if (s.state === 'failed') notify?.(s.detail)
    })
    return () => ((live = false), clearInterval(t), off?.())
  }, [])
  async function start() {
    setState('starting')
    try {
      const r = await window.ivstudio.comfy.start()
      if (r?.hung) return setHung(r.message)
      if (!r?.stopped) recheck?.()
    } catch (err) {
      notify?.(err.message)
    } finally {
      setState(null)
    }
  }
  async function stopWaiting() {
    try {
      const r = await window.ivstudio.comfy.stopWaiting()
      if (r?.stopped) notify?.(r.message)
      else if (r?.up) recheck?.()
      else setState(null)
    } catch (err) {
      notify?.(err.message)
    }
  }
  if (hung)
    return (
      <span className="comfy-hung">
        <span className="small pink comfy-hung-note" title={hung}>
          ComfyUI stopped answering
        </span>
        <RestartComfy notify={notify} recheck={() => (setHung(null), recheck?.())} className={className} />
      </span>
    )
  return (
    <>
      <button className={className} disabled={state === 'starting'} onClick={start} title="Start ComfyUI with your own launcher (Settings → ComfyUI)">
        {state === 'starting' ? 'Starting ComfyUI…' : 'Start ComfyUI'}
      </button>
      {state === 'starting' && (
        <button className={`${className} comfy-stop-wait`} onClick={stopWaiting} title="Stop waiting for ComfyUI to answer, e.g. when its launcher is asking you something first. Nothing is closed.">
          Stop waiting
        </button>
      )}
    </>
  )
}

// "Restart ComfyUI": after installing node packs or models, or when ComfyUI misbehaves. ComfyUI-Manager's own
// restart when it's there, else IV Studio stops this ComfyUI and starts it again with your launcher
// (main: comfy:restart). When ComfyUI is rendering it asks first: the button turns into "Restart anyway".
export function RestartComfy({ notify, recheck, className = 'btn btn-small', label = 'Restart ComfyUI' }) {
  const [state, setState] = useState(null) // null | 'restarting' | { busy: message }
  useEffect(
    () =>
      window.ivstudio.comfy.onState((s) => {
        if (s.state === 'restarting') setState('restarting')
        if (s.state === 'up' || s.state === 'failed') setState((x) => (x === 'restarting' ? null : x))
      }),
    []
  )
  async function restart(force = false) {
    setState('restarting')
    try {
      const r = await window.ivstudio.comfy.restart({ force })
      if (r?.busy) return setState({ busy: r.message })
      setState(null)
      notify?.(r?.restarted ? `ComfyUI restarted in ${r.seconds} s.` : 'ComfyUI started.', 'info')
      recheck?.()
    } catch (err) {
      setState(null)
      notify?.(err.message)
    }
  }
  if (state?.busy)
    return (
      <span className="restart-ask">
        <span className="small pink">{state.busy}</span>
        <button className={`${className} danger`} onClick={() => restart(true)}>
          Restart anyway
        </button>
        <button className="link-btn mono small" onClick={() => setState(null)}>
          Wait
        </button>
      </span>
    )
  return (
    <button className={className} disabled={state === 'restarting'} onClick={() => restart(false)} title="Restart this PC’s ComfyUI, e.g. after installing node packs or models">
      {state === 'restarting' ? 'Restarting ComfyUI…' : label}
    </button>
  )
}
