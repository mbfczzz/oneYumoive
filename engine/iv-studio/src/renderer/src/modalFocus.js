// Keyboard focus for every pop-up: it goes in when one opens (unless the pop-up already put it somewhere), Tab stays
// inside, and it goes back to the button that opened it. One watcher, so no pop-up has to do this itself.
const OPEN = '.modal-backdrop'
const CAN = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),summary,video[controls],audio[controls],[tabindex]:not([tabindex="-1"])'
const seen = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden'
const top = () => [...document.querySelectorAll(OPEN)].filter(seen).pop() || null

export function watchModals() {
  let stack = [] // { box, from }
  let last = null
  const onFocus = (e) => !e.target.closest?.(OPEN) && (last = e.target)
  const look = () => {
    const gone = stack.filter((s) => !s.box.isConnected)
    stack = stack.filter((s) => s.box.isConnected)
    const box = top()
    if (box && !stack.some((s) => s.box === box)) {
      stack.push({ box, from: box.contains(document.activeElement) ? last : document.activeElement === document.body ? last : document.activeElement })
      requestAnimationFrame(() => {
        if (!box.isConnected || box.contains(document.activeElement)) return
        const d = box.querySelector('[role=dialog],[role=alertdialog]') || box.firstElementChild
        if (!d) return
        d.setAttribute('tabindex', '-1')
        d.focus({ preventScroll: true })
      })
    }
    const back = gone[0]?.from
    if (gone.length && back?.isConnected && (document.activeElement === document.body || !document.activeElement)) back.focus({ preventScroll: true })
  }
  const onTab = (e) => {
    if (e.key !== 'Tab' || e.defaultPrevented) return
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
