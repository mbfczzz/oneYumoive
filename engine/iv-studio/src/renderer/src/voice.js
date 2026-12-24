// Talking instead of typing: the browser's own speech recognition writes into a text box, one box at a time. The relay
// has no speech-to-text model, so nothing goes through it. Permission is asked once, with the website's own answer.
import { ask } from './components/Confirm'

let now = null // { el, rec }
const watchers = new Set()
const tell = () => watchers.forEach((fn) => fn(now?.el || null))
export const watchVoice = (fn) => (watchers.add(fn), () => watchers.delete(fn))
export const hearing = () => now?.el || null

// Puts words into a box the way typing would, so React and saving on leaving both notice
export function typeInto(el, words) {
  const a = el.selectionStart ?? el.value.length
  const b = el.selectionEnd ?? a
  const before = el.value.slice(0, a)
  const gap = /[A-Za-z0-9,.!?]$/.test(before) && /^[A-Za-z0-9]/.test(words) ? ' ' : ''
  const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement : HTMLInputElement
  Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, before + gap + words + el.value.slice(b))
  const at = a + gap.length + words.length
  el.setSelectionRange?.(at, at)
  el.dispatchEvent(new Event('input', { bubbles: true }))
}
export const stopVoice = () => now?.rec.stop()
export async function talk(el, notify) {
  if (now) {
    const same = now.el === el
    stopVoice()
    if (same) return
  }
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition
  if (!Rec) return notify('这个浏览器不能把说话转成文字，请用 Chrome、Edge 或 Safari，也可以用输入法自带的话筒。')
  if (!localStorage.yy_mic) {
    if (!(await ask({ title: '用麦克风转成文字', message: '只把声音转成文字，不保存录音，也不会用作配音。转写由你的浏览器完成，部分浏览器会把声音发给它的厂商处理。', confirm: '开始转写' }))) return
    localStorage.yy_mic = 1
  }
  const rec = new Rec()
  Object.assign(rec, { lang: 'zh-CN', continuous: true, interimResults: false })
  rec.onresult = (e) => {
    let said = ''
    for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) said += e.results[i][0].transcript
    if (said && el.isConnected) typeInto(el, said)
  }
  rec.onerror = (e) => e.error !== 'aborted' && notify(['not-allowed', 'service-not-allowed'].includes(e.error) ? '没有麦克风权限，请在浏览器里允许，或者直接打字。' : '没有听清，请再试一次或直接打字。')
  rec.onend = () => {
    if (now?.rec === rec) now = null
    tell()
  }
  el.focus() // the question took the cursor away
  now = { el, rec }
  try {
    rec.start()
  } catch {
    now = null
  }
  tell()
}

// ---------- reading aloud with the browser's own voice ----------
export const canRead = () => 'speechSynthesis' in window
export function readAloud(text, onEnd) {
  const u = new SpeechSynthesisUtterance(text)
  u.lang = /[\u4e00-\u9fff]/.test(text) ? 'zh-CN' : 'en-US'
  u.voice = speechSynthesis.getVoices().find((v) => v.lang.replace('_', '-').startsWith(u.lang.slice(0, 2))) || null
  u.onend = u.onerror = onEnd
  speechSynthesis.cancel()
  speechSynthesis.speak(u)
}
export const stopReading = () => canRead() && speechSynthesis.cancel()
