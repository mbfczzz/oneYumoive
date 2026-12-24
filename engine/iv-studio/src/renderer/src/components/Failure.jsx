import { useState } from 'react'
import { askAgent, useAgentName } from './ChatPanel'
import ReportProblem from './ReportProblem'

// A failed render, said plainly (src/service/failures.js): what happened, why, and a button for each thing that
// fixes it. ComfyUI's own message stays under Details. A job without an explanation shows its message as before.
//
// job: a job as the window sees it ({ status, error, explain }). go(page): the app's navigation.
// onRetry: run it again (only offered where the page can).
// Report a problem (ReportProblem.jsx) is on every box, explained or not: it makes the file for a GitHub issue.

export default function Failure({ job, error, explain, go, notify, onRetry }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(null)
  const [report, setReport] = useState(false)
  // the person's own Claude Code or Codex can look into it from the chat (ChatPanel.jsx)
  const agent = useAgentName()
  // a page that wasn't handed the app's navigation still gets there (App.jsx listens for iv:go)
  const to = (page) => (go ? go(page) : window.dispatchEvent(new CustomEvent('iv:go', { detail: { page } })))
  const x = explain ?? job?.explain
  const raw = error ?? job?.error
  const reportBox = report && <ReportProblem failure={{ jobId: job?.id, kind: job?.kind, error: raw }} onClose={() => setReport(false)} />
  const reportBtn = (
    <button className="link-btn small failure-report" onClick={() => setReport(true)} title="Makes a small text file about what went wrong. You read it first, then send it to us or save it.">
      Report a problem
    </button>
  )
  if (!x)
    return raw ? (
      <div className="failure-plain">
        <p className="notice">{raw}</p>
        {reportBtn}
        {reportBox}
      </div>
    ) : null

  const act = async (fix) => {
    setBusy(fix.id)
    try {
      if (fix.id === 'free-space') to('space')
      else if (fix.id === 'relay-settings') window.top.location.hash = '#/settings'
      else if (fix.id === 'try-again') await onRetry?.()
    } catch (err) {
      notify?.(err.message)
    }
    setBusy(null)
  }
  // "Try again" only where the page gave a way to
  const fixes = x.fixes.filter((f) => f.id !== 'try-again' || onRetry)
  const askFix = () =>
    askAgent({
      send: true,
      about: `the failed render (job ${job.id})`,
      show: 'the failed render',
      say: 'This render failed. Find out what went wrong and fix what you can.',
      text: `This render failed. IV Studio says: ${x.title} ${x.why}\nFind out what went wrong (check_setup, get_job) and fix what you can. Tell me in plain words what it was and what you did.`
    })

  return (
    <div className="failure" role="alert">
      <strong className="failure-title">{x.title}</strong>
      <p className="failure-why">{x.why}</p>
      {(fixes.length > 0 || (agent && job?.id)) && (
        <div className="failure-fixes">
          {fixes.map((f, i) => (
            <button key={f.id} className={`btn btn-small ${i === 0 ? 'btn-primary' : ''}`} disabled={!!busy} onClick={() => act(f)}>
              {busy === f.id ? 'Working…' : f.label}
            </button>
          ))}
          {agent && job?.id && (
            <button className={`btn btn-small failure-ask ${fixes.length ? '' : 'btn-primary'}`} onClick={askFix} title={`${agent} looks into it in the chat, and asks before it installs or changes anything`}>
              {`Ask ${agent} to fix it`}
            </button>
          )}
        </div>
      )}
      <div className="failure-links">
        <button className="link-btn small" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          {open ? 'Hide details' : 'Details'}
        </button>
        {reportBtn}
      </div>
      {open && <pre className="failure-raw mono small">{x.raw}</pre>}
      {reportBox}
    </div>
  )
}
