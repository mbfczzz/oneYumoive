// Overnight batches ("这个想法做十个版本，睡觉的时候拍"): the chat's assistant writes the variations, one card asks for all of
// them, and they go into the queue (queue.js), a few at a time on the relay. When every one is done the takes are checked
// (ranking.js), a reel is cut (dailies.js) and a report goes into the chat that asked. batches/<id>.json in the data folder.
import fs from 'node:fs'
import path from 'node:path'

export const MAX_BATCH = 12

export class Batches {
  constructor({ dir }) {
    this.dir = dir
  }
  file = (id) => path.join(this.dir, `${id}.json`)
  // shots: [{ queueId, label }]
  create({ name, chatId = null, takes, shots }, now = new Date()) {
    const b = { id: `b${now.getTime().toString(36)}${Math.random().toString(36).slice(2, 5)}`, name: String(name || '一批镜头').slice(0, 80), chatId, takes, shots: shots.map((s) => ({ ...s, jobId: null, failed: null })), status: 'running', createdAt: now.toISOString() }
    return this.save(b)
  }
  save(b) {
    fs.mkdirSync(this.dir, { recursive: true })
    fs.writeFileSync(`${this.file(b.id)}.tmp`, JSON.stringify(b, null, 1))
    fs.renameSync(`${this.file(b.id)}.tmp`, this.file(b.id))
    return b
  }
  get(id) {
    const b = /^[a-z0-9]+$/i.test(String(id || '')) && this.list().find((x) => x.id === id)
    if (!b) throw new Error('找不到这一批。')
    return b
  }
  list() {
    let names = []
    try {
      names = fs.readdirSync(this.dir).filter((n) => n.endsWith('.json'))
    } catch {}
    return names
      .flatMap((n) => {
        try {
          return [JSON.parse(fs.readFileSync(path.join(this.dir, n), 'utf8'))]
        } catch {
          return []
        }
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }
  running = () => this.list().filter((b) => b.status === 'running')
}

// What the queue says now, written into the batch: which job each shot became, or why it never will. A shot taken off
// the queue before it was sent counts as not made. Returns the batch (the same one when nothing changed).
export function follow(batch, items) {
  const by = new Map(items.map((i) => [i.id, i]))
  let changed = false
  const shots = batch.shots.map((s) => {
    if (s.failed) return s
    const it = by.get(s.queueId)
    if (it?.jobId && it.jobId !== s.jobId) return (changed = true), { ...s, jobId: it.jobId }
    if (s.jobId) return s
    const why = !it ? '开始之前从队列里拿掉了' : ['failed', 'unsure'].includes(it.status) ? it.error || '没有提交成功' : null
    return why ? ((changed = true), { ...s, failed: why }) : s
  })
  return changed ? { ...batch, shots } : batch
}

const BAD = ['error', 'cancelled', 'gone']
// jobs: { [jobId]: job or null }. waiting: still queued or being made; stuck: waiting for the person's OK again.
export function batchState(batch, jobs) {
  const at = batch.shots.map((s) => (s.failed ? 'failed' : !s.jobId ? 'waiting' : !jobs[s.jobId] || BAD.includes(jobs[s.jobId].status) ? 'failed' : jobs[s.jobId].status === 'success' ? 'finished' : 'waiting'))
  const count = (k) => at.filter((x) => x === k).length
  return { done: !count('waiting'), finished: count('finished'), failed: count('failed'), waiting: count('waiting'), total: at.length }
}
export const whyFailed = (shot, job) => shot.failed || job?.error || '没有做成'

// A shot's best take: the checks' clear winner, else the highest score, else the first.
export function bestTake(job) {
  const takes = job?.ranking?.takes || []
  const pick = takes.find((t) => t.best) || [...takes].filter((t) => t.score != null).sort((a, b) => b.score - a.score)[0]
  if (pick) return { candidate: pick.candidate, score: pick.score, reasons: pick.reasons || [], clear: !!pick.best }
  const first = (job?.outputs || []).find((o) => o.kind === 'preview')
  return first ? { candidate: first.candidate || 1, score: null, reasons: [], clear: false } : null
}

const short = (s, n) => {
  const t = String(s || '').replace(/\s+/g, ' ').trim()
  return t.length > n ? `${t.slice(0, n - 1)}…` : t
}
// The report: { title, text, picks: [{ jobId, projectId, label }] }, at most three picks
export function batchReport(batch, jobs) {
  const s = batchState(batch, jobs)
  const rows = batch.shots.map((x, i) => ({ n: i + 1, x, job: jobs[x.jobId] })).filter((r) => r.job?.status === 'success').map((r) => ({ ...r, best: bestTake(r.job) })).filter((r) => r.best)
  const top = [...rows].sort((a, b) => (b.best.score ?? -1) - (a.best.score ?? -1)).slice(0, 3)
  const scored = top.some((r) => r.best.score != null)
  const missed = batch.shots.map((x, i) => ({ n: i + 1, x, job: jobs[x.jobId] })).filter((r) => r.job?.status !== 'success')
  const text = [
    `“${batch.name}”做完了：${s.total} 个镜头做好 ${s.finished} 个${batch.takes > 1 ? `，每个 ${batch.takes} 条` : ''}。`,
    top.length ? `${scored ? '先看这几个' : '都在这里'}：${top.map((r) => `第 ${r.n} 个${batch.takes > 1 ? `的第 ${r.best.candidate} 条` : ''}${r.best.reasons[0] ? `（${r.best.reasons[0]}）` : ''}`).join('、')}。` : '',
    missed.length ? `没有做成的：${missed.map((r) => `第 ${r.n} 个（${short(whyFailed(r.x, r.job), 60)}）`).join('、')}。` : ''
  ].filter(Boolean).join('')
  return { title: batch.name, text, picks: top.map((r) => ({ jobId: r.x.jobId, projectId: r.job.projectId || null, label: `第 ${r.n} 个：${short(r.x.label, 24)}` })) }
}
