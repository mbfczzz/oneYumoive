import { useEffect, useRef, useState } from 'react'

// Report a problem (src/service/report.js): the exact text of the file, shown before anything is saved. Nothing is sent
// anywhere: the person copies it or saves it, and hands it to whoever looks after the site.
//
// failure: { jobId, kind, error } from a failed-render box, or null (Settings) for the newest failed render.
export default function ReportProblem({ failure = null, onClose }) {
  const [text, setText] = useState('')
  const [error, setError] = useState(null)
  const [note, setNote] = useState(null)
  const closeRef = useRef(null)

  useEffect(() => {
    let live = true
    window.ivstudio.report
      .make({ failure: failure ? { jobId: failure.jobId || null, kind: failure.kind || null, error: failure.error || '' } : null })
      .then((r) => live && setText(r.text))
      .catch((err) => live && setError(err.message))
    return () => {
      live = false
    }
    // the box's failure doesn't change while the dialog is open
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    closeRef.current?.focus()
    const key = (e) => e.key === 'Escape' && (e.preventDefault(), onClose())
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [onClose])

  const run = async (fn, said) => {
    setNote(null)
    try {
      if ((await fn()) !== null) setNote(said)
    } catch (err) {
      setNote(err.message)
    }
  }

  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal report-problem" role="dialog" aria-modal="true" aria-labelledby="report-title">
        <div className="modal-head">
          <h2 id="report-title">Report a problem</h2>
          <span className="spacer" />
          <button ref={closeRef} className="lora-chip-x" aria-label="关闭" onClick={onClose}>
            ×
          </button>
        </div>
        <p className="small report-lead">下面就是报告的全部内容，不会自动发给任何人。提示词、名字、地址和密钥已经去掉。复制后发给管理员，方便查原因。</p>
        <div className="report-body">
          {error ? <p className="notice">{error}</p> : text ? <pre className="report-text mono small" data-raw>{text}</pre> : <p className="small dim">正在整理…</p>}
        </div>
        <div className="modal-foot report-foot">
          {note && (
            <span className="small report-note" role="status">
              {note}
            </span>
          )}
          <span className="spacer" />
          <button className="btn btn-small" disabled={!text} onClick={() => run(() => window.ivstudio.report.save(), '已保存')}>
            保存文件
          </button>
          <button className="btn btn-small btn-primary" disabled={!text} onClick={() => run(() => window.ivstudio.report.copy(), '已复制')}>
            复制
          </button>
        </div>
      </div>
    </div>
  )
}
