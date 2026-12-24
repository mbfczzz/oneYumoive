import { useEffect, useRef, useState } from 'react'

// Which of the relay's text models the assistant runs on. '' is the one everything else is written with.
export default function ChatModelPicker({ model, busy, notify }) {
  const [open, setOpen] = useState(false)
  const [data, setData] = useState(null)
  const [query, setQuery] = useState('')
  const box = useRef(null)
  const load = () => window.ivstudio.chat.models().then(setData, (err) => setData({ models: [], error: err.message }))
  useEffect(() => void load(), [])
  useEffect(() => {
    if (!open) return
    load()
    const away = (ev) => !box.current?.contains(ev.target) && setOpen(false)
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [open])
  const models = data?.models || []
  const nameOf = (id) => models.find((m) => m.id === id)?.name || id
  const q = query.trim().toLowerCase()
  const shown = models.filter((m) => !q || `${m.name} ${m.id}`.toLowerCase().includes(q))
  const choose = async (id) => {
    try {
      await window.ivstudio.chat.setModel(id)
      setData((d) => ({ ...d, picked: id }))
      setOpen(false)
    } catch (err) {
      notify?.(err.message)
    }
  }
  const now = data ? data.picked || data.standard : model
  const Row = ({ id, name, side, on }) => (
    <button type="button" className={`cmp-row cmp-pick ${on ? 'on' : ''}`} role="menuitemradio" aria-checked={on} disabled={busy} onClick={() => choose(id)}>
      <span className="cmp-row-name">{name}</span>
      {side && <span className="cmp-row-side">{side}</span>}
      <svg className="cmp-check" viewBox="0 0 16 16" aria-hidden="true">
        {on && <path d="M3.5 8.5l3 3 6-7" />}
      </svg>
    </button>
  )
  return (
    <div className={`cmp ${open ? 'open' : ''}`} ref={box} onKeyDown={(ev) => ev.key === 'Escape' && open && (ev.stopPropagation(), setOpen(false))}>
      <button type="button" className="cmp-button" onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open} title="换一个文本模型">
        <span className="cmp-name">{nameOf(now) || '选模型'}</span>
        <svg className="cmp-caret" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M4.5 6.5L8 10l3.5-3.5" />
        </svg>
      </button>
      {open && (
        <div className="cmp-pop" role="menu" aria-label="文本模型">
          {models.length > 8 && (
            <div className="cmp-top">
              <input className="cmp-find" autoFocus value={query} onChange={(ev) => setQuery(ev.target.value)} placeholder="找模型" aria-label="找模型" />
            </div>
          )}
          <div className="cmp-list">
            {!data && <p className="cmp-empty">正在读取模型…</p>}
            {data && !models.length && <p className="cmp-empty">{data.error || '中转站里还没有文本模型。'}</p>}
            {data?.standard && !q && <Row id="" name="和写提示词用同一个" side={nameOf(data.standard)} on={!data.picked} />}
            {shown.map((m) => (
              <Row key={m.id} id={m.id} name={m.name} side={m.vision ? '能看图' : ''} on={data.picked === m.id} />
            ))}
            {q && !shown.length && <p className="cmp-empty">没有叫这个名字的模型。</p>}
          </div>
        </div>
      )}
    </div>
  )
}
