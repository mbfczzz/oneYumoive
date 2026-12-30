// Keyboard focus for every pop-up: it goes in when one opens (unless the pop-up already put it somewhere), Tab stays
// inside, and it goes back to the button that opened it. One watcher, so no pop-up has to do this itself.
const OPEN = '.modal-backdrop,.gen-backdrop'
const CAN = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),summary,video[controls],audio[controls],[tabindex]:not([tabindex="-1"])'
const seen = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden'
const top = () => [...document.querySelectorAll(OPEN)].filter(seen).pop() || null
const face = (box) => box.querySelector('[role=dialog],[role=alertdialog]') || box.firstElementChild
// a native dialog (choosing a file) keeps its own focus
const native = () => document.querySelector('dialog[open]')

export function watchModals() {
  let stack = [] // { box, from }
  const trail = [] // what had the focus lately, the newest last: a pop-up over a pop-up goes back into the lower one
  const onFocus = (e) => (trail.push(e.target), trail.length > 12 && trail.shift())
  const into = (box) => {
    const d = face(box)
    if (!d) return
    d.setAttribute('tabindex', '-1')
    d.focus({ preventScroll: true })
  }
  const idle = () => !document.activeElement || document.activeElement === document.body
  // The button that opened it may still be grey while its work ends, so it is tried for a second. Gone for good:
  // the pop-up below takes the focus, never the page behind it.
  const back = (from, n = 0) => {
    if (!idle() || native()) return
    const box = top()
    if (from?.isConnected && !from.disabled && (!box || box.contains(from))) {
      from.focus({ preventScroll: true })
      // closed by a press beside it: the browser clears the focus a moment later, so once more
      if (n < 12) setTimeout(back, 120, from, 12)
      return
    }
    if (n < 12) setTimeout(back, 80, from, n + 1)
    else if (box) into(box)
  }
  const look = () => {
    const gone = stack.filter((s) => !s.box.isConnected)
    stack = stack.filter((s) => s.box.isConnected)
    const box = top()
    if (box && !stack.some((s) => s.box === box)) {
      const at = document.activeElement
      stack.push({ box, from: at && at !== document.body && !box.contains(at) ? at : trail.findLast((x) => x.isConnected && !box.contains(x)) })
      requestAnimationFrame(() => box.isConnected && !box.contains(document.activeElement) && !native() && into(box))
    }
    if (gone.length) back(gone[0].from)
  }
  const onTab = (e) => {
    if (e.key !== 'Tab' || e.defaultPrevented || native()) return
    const box = top()
    if (!box) return
    const list = [...box.querySelectorAll(CAN)].filter(seen)
    if (!list.length) return e.preventDefault()
    const i = list.indexOf(document.activeElement)
    if (e.shiftKey ? i <= 0 : i === list.length - 1 || !box.contains(document.activeElement)) {
      e.preventDefault()
      list[e.shiftKey ? list.length - 1 : 0].focus()
    }
  }
  const mo = new MutationObserver(look)
  mo.observe(document.body, { childList: true, subtree: true })
  document.addEventListener('focusin', onFocus)
  document.addEventListener('keydown', onTab)
  return () => {
    mo.disconnect()
    document.removeEventListener('focusin', onFocus)
    document.removeEventListener('keydown', onTab)
  }
}
