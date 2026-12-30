import { useAgentDone } from '../agentFollow'
import { useEffect, useRef, useState } from 'react'
import { picturePoints } from '../../../service/imagerefs'
import { fileUrl } from './edit/model'
import './toolitem.css'

// What the tools with a list and one open item share (Keyframes, Animal Cam, Rebuild, Sequences): opening one from
// elsewhere, reading it again while something is being made, picking files and pictures.
export const DONE = ['success', 'error', 'cancelled']
export const when = (t) => new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
export const pick = async (kind) => {
  const files = await window.ivstudio.files.pick(kind)
  return (Array.isArray(files) ? files : files ? [files] : []).map((f) => f.path || f)
}

// [the open item's id, setOpen], for a page with a list and one open item. The address follows it (App.jsx openItem):
// opening from elsewhere, a refresh and the browser's back button all land on the same item. No id: the list.
let next = null
export function openItem(to) {
  next = to
  window.dispatchEvent(new CustomEvent('iv:open-item', { detail: to }))
}
export function useOpenItem(...pages) {
  const [open, setOpen] = useState(() => (next && pages.includes(next.page) ? next.id || null : null))
  useEffect(() => {
    next = null
    const take = (e) => {
      if (!pages.includes(e.detail?.page)) return
      next = null
      setOpen(e.detail.id || null)
    }
    // it was deleted, or the address is wrong: back to the list
    const gone = (e) => setOpen((id) => (id === e.detail ? null : id))
    window.addEventListener('iv:open-item', take)
    window.addEventListener('iv:item-gone', gone)
    return () => (window.removeEventListener('iv:open-item', take), window.removeEventListener('iv:item-gone', gone), said(pages[0], null))
  }, [])
  useEffect(() => said(pages[0], open), [open])
  return [open, setOpen]
}
const said = (page, id) => void window.dispatchEvent(new CustomEvent('iv:item', { detail: { page, id } }))
// An open item's name goes in the tab's title; one that can't be read says so and gives way to the list
export function useItemName(page, id, name) {
  useEffect(() => {
    if (id && name) window.dispatchEvent(new CustomEvent('yy:name', { detail: { page, id, name } }))
  }, [id, name])
}
export function itemGone(id, err, notify) {
  notify(/^No |not found|没有/i.test(err.message) ? '找不到这个内容，它可能已经删除。' : err.message)
  window.dispatchEvent(new CustomEvent('iv:item-gone', { detail: id }))
}

// Pressing a button takes the cursor out of the box being written in, and leaving the box saves it. If that saving greyed
// the button out before the finger is up, the press would come to nothing: the greying waits until it is let go.
let pressed = false
const waiting = []
window.addEventListener('pointerdown', () => (pressed = true), true)
for (const t of ['pointerup', 'pointercancel']) window.addEventListener(t, () => setTimeout(() => ((pressed = false), waiting.splice(0).forEach((f) => f())), 0), true)
const released = (f) => (pressed ? waiting.push(f) : f())

// Does one thing at a time: what is asked for meanwhile waits its turn. busy(label) greys the buttons while it goes on.
export function useTurns(busy) {
  const last = useRef(Promise.resolve())
  const going = useRef(0)
  return async (label, fn) => {
    let over = false
    let free = null
    const before = last.current
    last.current = new Promise((go) => (free = go))
    going.current++
    released(() => !over && busy(label))
    try {
      await before
      return await fn()
    } finally {
      over = true
      if (!--going.current) busy('')
      free()
    }
  }
}

// One open item. get: reads it; isIt: tells the item from a call's other answers; busyOf(v): something is being made,
// so read it again every few seconds. run(label, fn) does one thing at a time (what is asked for meanwhile waits its
// turn) and says what went wrong. now(): the item as last read, for a save that builds on the one just before it.
export function useItem({ get, isIt, busyOf, notify, id, every = 5000 }) {
  const [v, setV] = useState(null)
  const [busy, setBusy] = useState('')
  const had = useRef(false)
  const newest = useRef(null)
  const turn = useTurns(setBusy)
  const put = (x) => ((newest.current = x), setV(x))
  const load = () => get(id).then((x) => ((had.current = true), put(x)), (err) => (had.current ? notify(err.message) : itemGone(id, err, notify)))
  useItemName(document.documentElement.dataset.page, id, v?.name)
  // changed by the assistant, or deleted by it: then the list
  useAgentDone(() => get(id).then(put, (err) => /^No |not found|没有/i.test(err.message) && window.dispatchEvent(new CustomEvent('iv:item-gone', { detail: id }))))
  useEffect(() => {
    load()
  }, [id])
  const making = !!v && busyOf(v)
  useEffect(() => {
    if (!making) return
    const t = setInterval(load, every)
    return () => clearInterval(t)
  }, [making])
  const run = (label, fn) =>
    turn(label, async () => {
      try {
        const r = await fn()
        if (isIt(r)) put(r)
        else await load()
        return r
      } catch (err) {
        notify(err.message)
        // some of it may have gone through (two of five shots, say)
        if (had.current) load()
      }
    })
  return { v, busy, run, load, now: () => newest.current }
}

// The relay's picture models that can redraw a picture (edit) or paint one from words.
export function usePainters() {
  const [list, setList] = useState(null)
  useEffect(() => {
    window.ivstudio.images.status().then((s) => setList((s?.families || []).filter((f) => f.ready)), () => setList([]))
  }, [])
  return list
}
export function PainterSelect({ list, value, onChange, edit = false }) {
  return (
    <select value={value || ''} onChange={(e) => onChange(e.target.value)} disabled={!list?.length} aria-label="图片模型">
      {!list?.length && <option value="">{!list ? '正在读取…' : edit ? '还没有开通能改图的图片模型' : '还没有开通图片模型'}</option>}
      {(list || []).map((f) => (
        <option key={f.id} value={f.id}>
          {f.label}
          {picturePoints(f, { refs: edit ? 1 : 0 }) ? ` · 每张约 ${picturePoints(f, { refs: edit ? 1 : 0 })} 积分` : ''}
        </option>
      ))}
    </select>
  )
}

export const Cover = ({ file, video, empty }) => (file ? video ? <video src={`${fileUrl(file)}#t=0.3`} muted preload="metadata" /> : <img src={fileUrl(file)} alt="" loading="lazy" /> : <span className="shelf-empty-art">{empty}</span>)

// Buttons in one row where one is on: [[value, label]]
export function Segments({ items, value, onPick, disabled, label }) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {items.map(([k, text, off]) => (
        <button key={String(k)} role="radio" aria-checked={value === k} className={value === k ? 'on' : ''} disabled={disabled || !!off} title={off || undefined} onClick={() => k !== value && onPick(k)}>
          {text}
        </button>
      ))}
    </div>
  )
}

// A text field that saves when it's left, only when it changed.
export function SaveText({ value, onSave, onDraft, rows, ...props }) {
  const v = String(value ?? '')
  const Tag = rows ? 'textarea' : 'input'
  return <Tag key={v} rows={rows} defaultValue={v} onInput={onDraft && ((e) => onDraft(e.target.value))} onBlur={(e) => e.target.value !== v && onSave(e.target.value)} {...props} />
}
