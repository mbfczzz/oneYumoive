import { useEffect, useRef, useState } from 'react'
import { hearing, stopVoice, talk, watchVoice } from '../voice'

export const MIC = (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3" />
  </svg>
)
export function useHearing() {
  const [el, set] = useState(hearing)
  useEffect(() => watchVoice(set), [])
  return el
}

// A small mic on the corner of whichever big text box you're in (voice.js): click to talk, click again or press Esc to
// stop. One button for the whole studio, so every box has it. The chat has its own.
export default function VoiceTyping({ notify }) {
  const [box, setBox] = useState(null)
  const [at, setAt] = useState(null)
  const me = useRef(null)
  const heard = useHearing()
  const on = !!box && heard === box
  useEffect(() => {
    const fits = (el) => el?.tagName === 'TEXTAREA' && !el.readOnly && !el.disabled && !el.closest('.chat-composer')
    const enter = (e) => fits(e.target) && setBox(e.target)
    const leave = (e) => e.relatedTarget !== me.current && setTimeout(() => setBox((b) => (b && b !== document.activeElement && b !== hearing() ? null : b)), 0)
    const key = (e) => e.key === 'Escape' && hearing() && (e.stopPropagation(), stopVoice())
    document.addEventListener('focusin', enter)
    document.addEventListener('focusout', leave)
    window.addEventListener('keydown', key, true)
    return () => (document.removeEventListener('focusin', enter), document.removeEventListener('focusout', leave), window.removeEventListener('keydown', key, true))
  }, [])
  useEffect(() => {
    if (!box) return setAt(null)
    let frame = 0
    const place = () => {
      const r = box.getBoundingClientRect()
      // in a pop-up the box can run on under the bar at the bottom: the mic stays on the part that shows, never on the bar
      const bar = box.closest('[data-gel]')?.querySelector(':scope > :is(.modal-foot, .modal-actions, .shot-pop-foot, .gen-foot, .craft-picker-foot)')
      const y = Math.min(r.bottom, bar ? bar.getBoundingClientRect().top : Infinity)
      setAt((p) => (!box.isConnected || !r.width || y < 60 || y > innerHeight + 20 || y - r.top < 46 ? null : p?.x === r.right && p?.y === y ? p : { x: r.right, y }))
      frame = requestAnimationFrame(place)
    }
    place()
    return () => cancelAnimationFrame(frame)
  }, [box])
  if (!at) return null
  return (
    <button ref={me} type="button" className={`voice-mic ${on ? 'on' : ''}`} style={{ left: at.x - 42, top: at.y - 42 }} aria-pressed={on} aria-label={on ? '停止听写' : '说话输入'} title={on ? '停止（Esc）' : '说话输入'} onMouseDown={(e) => e.preventDefault()} onClick={() => talk(box, notify)}>
      {on ? <i aria-hidden="true" /> : MIC}
    </button>
  )
}
