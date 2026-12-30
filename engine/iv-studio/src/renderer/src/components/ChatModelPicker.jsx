import { useEffect, useState } from 'react'

// Which of the relay's text models the assistant runs on. '' is the one everything else is written with.
// The list is the site's own (web/js/pop.js, through dress.js): each model with its maker's mark, a search when it is long.
export default function ChatModelPicker({ model, busy, notify }) {
  const [data, setData] = useState(null)
  const load = () => window.ivstudio.chat.models().then((d) => (setData(d), d), (err) => ({ models: [], error: err.message }))
  useEffect(() => void load(), [])
  const nameIn = (d, id) => d?.models?.find((m) => m.id === id)?.name || id
  const choose = async (id) => {
    try {
      await window.ivstudio.chat.setModel(id)
      setData((d) => ({ ...d, picked: id }))
    } catch (err) {
      notify?.(err.message)
    }
  }
  const show = async (at) => {
    const d = await load()
    const pop = window.yyPop
    if (!at.isConnected) return
    if (!d.models?.length) return notify?.(d.error || '还没有开通文本模型。', 'info')
    const row = (id, t, s, on, name = t) => ({ id, t, s, on, v: pop.logo(name) })
    pop.open({ at, name: '文本模型', rows: [...(d.standard ? [row('', '和写提示词用同一个', nameIn(d, d.standard), !d.picked, nameIn(d, d.standard))] : []), ...d.models.map((m) => row(m.id, m.name, m.vision ? '能看图' : '', d.picked === m.id))], pick: (r) => choose(r.id) })
  }
  const now = data ? data.picked || data.standard : model
  return (
    <div className="cmp">
      <button type="button" className="cmp-button" disabled={busy} onClick={(ev) => show(ev.currentTarget)} aria-haspopup="listbox" aria-expanded="false" title="换一个文本模型">
        <span className="cmp-name">{nameIn(data, now) || '选模型'}</span>
        <svg className="cmp-caret" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M4.5 6.5L8 10l3.5-3.5" />
        </svg>
      </button>
    </div>
  )
}
