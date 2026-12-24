import { useEffect, useMemo, useRef, useState } from 'react'
import { CREDITS } from '../credits'

const open = (url) => url && window.ivstudio.links.open(url)

// 设置 → 关于 → 开源致谢（credits.js），可搜索。按 Esc 或点空白处关闭。
export default function Credits({ onClose }) {
  const [q, setQ] = useState('')
  const searchRef = useRef(null)
  useEffect(() => {
    searchRef.current?.focus()
    const key = (e) => e.key === 'Escape' && (e.preventDefault(), onClose())
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [onClose])
  const groups = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
    const hit = (i) => words.every((w) => [i.name, i.by, i.use, i.licence, i.note].filter(Boolean).join(' ').toLowerCase().includes(w))
    return CREDITS.map((g) => ({ ...g, items: g.items.filter(hit) })).filter((g) => g.items.length)
  }, [q])
  const total = CREDITS.reduce((n, g) => n + g.items.length, 0)
  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal credits" role="dialog" aria-modal="true" aria-labelledby="credits-title">
        <div className="modal-head">
          <h2 id="credits-title">开源致谢</h2>
          <span className="small dim">这里用到了 {total} 项别人的作品，谢谢他们。</span>
          <span className="spacer" />
          <button className="lora-chip-x" aria-label="关闭" onClick={onClose}>
            ×
          </button>
        </div>
        <input ref={searchRef} className="credits-search" placeholder="搜索名称、作者或许可" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="credits-body">
          {groups.map((g) => (
            <section key={g.group} className="credits-group">
              <h3 className="mono">{g.group}</h3>
              {g.note && <p className="small dim">{g.note}</p>}
              <ul>
                {g.items.map((i) => (
                  <li key={i.name}>
                    <div className="credits-name" data-raw="">
                      {i.url ? (
                        <button className="link-btn" onClick={() => open(i.url)}>
                          {i.name} ↗
                        </button>
                      ) : (
                        <span>{i.name}</span>
                      )}
                      {i.by && <span className="dim"> · {i.by}</span>}
                    </div>
                    <div className="credits-use small">{i.use}</div>
                    {(i.licence || i.note) && (
                      <div className="credits-meta small dim">
                        {i.licence && <span className="credits-licence mono">{i.licence}</span>}
                        {i.note && <span>{i.note}</span>}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {!groups.length && <p className="small dim">没有找到“{q}”。</p>}
        </div>
        <p className="small dim credits-foot">
          每一项都沿用它自己的许可，完整的许可文本随程序一起提供，也可以看{' '}
          <button className="link-btn" onClick={() => open('https://github.com/hollisorg/iv-studio/blob/main/THIRD_PARTY_NOTICES.md')}>
            第三方声明
          </button>
          。
        </p>
      </div>
    </div>
  )
}
