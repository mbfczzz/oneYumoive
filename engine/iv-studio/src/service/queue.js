// The queue: many shots lined up at once, started a few at a time on the person's relay, each landing in its own project
// like a run from Create. Items are kept on disk (queue/<id>.json), so closing the app loses nothing.
//
// - An item starts only with an OK (item.spend, from the window's confirm). After a restart the ones not yet sent wait
//   for a new OK.
// - Nothing is sent twice. An item is written 'sending' before the call, and its job is noted on it before anything goes
//   out (onJob): when the app stops in between it is followed from there like any other. A failure that may have started
//   the work (err.sendState 'maybe') makes it 'unsure', never sent again. Any other failure is 'failed'.
// - The relay without a key or refusing it: nothing was started, so everything stays waiting and the lane holds with the
//   reason until resume().
//
// Statuses: needs_ok · waiting · sending · sent · done · failed · unsure
import fs from 'node:fs'
import path from 'node:path'
import { writeWhole } from './listfile.js'
import { inDoubt } from './failures.js'
import { MAX_OPEN, OPEN, IN_FLIGHT, LIMIT, takesOf, spendFits } from './queuemath.js'
export { MAX_OPEN, OPEN, IN_FLIGHT, takesOf, spendFits } from './queuemath.js'
// codes an engine throws before anything is sent: not agreed, or the relay isn't set up
const PRICE_CODES = ['spend_not_approved', 'needs_confirm']
const SETUP_CODES = ['no_key', 'bad_key', 'no_credit']

export class Queue {
  // start(input, onJob) -> the job a run makes (Studio.generatePreviews); refresh(jobId) -> that job now (Studio.refreshJob).
  // ready() -> null, or why nothing can start now. onChange(list) after every change. settle(): before anything leaves the
  // list, the films and music videos take their runs from it (a page nobody has opened since doesn't know them yet).
  constructor({ dir, start, refresh, ready = () => null, onChange = null, settle = null, clock = () => new Date(), owner = true }) {
    Object.assign(this, { dir, start, refresh, ready, onChange, settle, clock })
    this.held = null // why the relay stopped it, until resume()
    this.ticking = null
    fs.mkdirSync(dir, { recursive: true })
    // owner: the program that sends the queue. The assistant's tools only add to it.
    if (owner) this.recover()
  }

  file = (id) => path.join(this.dir, `${id}.json`)
  now = () => this.clock().toISOString()

  save(item, { quiet = false } = {}) {
    writeWhole(this.file(item.id), item)
    if (!quiet) this.changed()
    return item
  }
  changed() {
    try {
      this.onChange?.(this.list())
    } catch {}
  }

  list() {
    let names = []
    try {
      names = fs.readdirSync(this.dir).filter((n) => n.endsWith('.json'))
    } catch {}
    return names
      .map((n) => {
        try {
          return JSON.parse(fs.readFileSync(path.join(this.dir, n), 'utf8'))
        } catch {
          return null
        }
      })
      .filter(Boolean)
      .sort((a, b) => a.order - b.order)
  }
  get(id) {
    if (!/^q[a-z0-9]+$/i.test(String(id || ''))) throw new Error('No such queue item.')
    try {
      return JSON.parse(fs.readFileSync(this.file(id), 'utf8'))
    } catch {
      throw new Error('No such queue item.')
    }
  }
  open = () => this.list().filter((i) => OPEN.includes(i.status))
  busy = () => this.open().some((i) => i.status !== 'needs_ok')

  // After a restart: a run whose job was noted is followed from there (Studio hands over what hadn't gone yet), one that
  // hadn't got that far was never sent, and an OK is asked for again. noted: false is only on items of this version.
  recover() {
    for (const it of this.list()) {
      if (it.status === 'sending' && it.jobId) this.save({ ...it, status: 'sent' }, { quiet: true })
      else if (it.status === 'sending' && it.noted === undefined) this.save({ ...it, status: 'unsure', error: '提交的时候服务重启了，可能已经开始生成。请先到模型服务查看记录，再决定要不要重试。' }, { quiet: true })
      else if (['sending', 'waiting'].includes(it.status)) this.save({ ...it, status: 'needs_ok', spend: null, note: '服务重启过，请重新确认。' }, { quiet: true })
    }
  }

  // input: the form for one run (engine, prompt, projectId or projectName...), without its OK. spend: its OK, if given.
  add(input, { spend = null, label = null } = {}) {
    if (!input || typeof input !== 'object') throw new Error('Nothing to queue.')
    if (this.open().length >= MAX_OPEN) throw new Error(`The queue holds ${MAX_OPEN} runs at most. Let some finish first.`)
    const { spend: _ignored, ...clean } = input
    const at = this.clock()
    // after everything already queued, even when added within the same millisecond
    const last = this.list().reduce((m, i) => Math.max(m, i.order), 0)
    const item = {
      id: `q${at.getTime().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      order: Math.max(at.getTime(), last + 1),
      label: String(label || clean.prompt || 'Queued run').replace(/\s+/g, ' ').trim().slice(0, 120),
      input: clean,
      lane: 'fal',
      takes: takesOf(clean),
      spend: null,
      status: 'needs_ok',
      jobId: null,
      projectId: clean.projectId || null,
      error: null,
      note: null,
      createdAt: at.toISOString()
    }
    if (spendFits(spend)) Object.assign(item, { spend: { ...spend }, status: 'waiting', okAt: this.now() })
    return this.save(item)
  }

  // The window's OK for one item. Only before it is sent.
  approve(id, spend) {
    const it = this.get(id)
    if (!['needs_ok', 'waiting'].includes(it.status)) throw new Error('That run has already gone.')
    if (!spendFits(spend)) throw new Error('这一条还没有确认扣费。')
    return this.save({ ...it, spend: { ...spend }, status: 'waiting', okAt: this.now(), note: null, error: null })
  }

  // Off the list. A run already sent stays until it finishes (Stop it from the render tray).
  remove(id) {
    const it = this.get(id)
    if (IN_FLIGHT.includes(it.status)) throw new Error('这一条已经交给模型服务了，停不下来，也会照样扣积分，做好了会自己放进来。')
    this.settle?.()
    fs.rmSync(this.file(id), { force: true })
    this.changed()
  }

  // Up (-1) or down (+1) among the items still waiting
  move(id, by) {
    const it = this.get(id)
    const peers = this.list().filter((x) => ['needs_ok', 'waiting'].includes(x.status))
    const i = peers.findIndex((x) => x.id === id)
    const j = i + Math.sign(by)
    if (i < 0 || j < 0 || j >= peers.length) return it
    const other = peers[j]
    this.save({ ...other, order: it.order }, { quiet: true })
    return this.save({ ...it, order: other.order })
  }

  // The relay is set up again: things may start.
  resume() {
    this.held = null
    this.changed()
  }

  lanes() {
    const items = this.list()
    return { fal: { inFlight: this.used(items), limit: LIMIT, waiting: items.filter((i) => i.status === 'waiting').length, held: this.held || this.ready() || null } }
  }
  used = (items) => items.filter((i) => IN_FLIGHT.includes(i.status)).reduce((n, i) => n + i.takes, 0)

  // Starts what fits, in order. Returns the ids it started. One tick at a time.
  tick() {
    this.ticking ||= this.run().finally(() => (this.ticking = null))
    return this.ticking
  }
  async run() {
    const started = []
    const tried = new Set()
    while (!this.held && !this.ready()) {
      // read afresh each time: handing one over takes a while, and one behind it may have been taken off or moved
      const items = this.list()
      const it = items.find((i) => i.status === 'waiting' && !tried.has(i.id))
      // in order: one too big for the room left waits, and so does everything behind it (alone it may go)
      const inFlight = this.used(items)
      if (!it || (inFlight > 0 && inFlight + it.takes > LIMIT)) break
      tried.add(it.id)
      const r = await this.send(it)
      if (r === 'held') break
      if (r === 'sent') started.push(it.id)
    }
    return started
  }

  async send(item) {
    if (!spendFits(item.spend)) {
      this.save({ ...item, status: 'needs_ok', spend: null })
      return 'needs_ok'
    }
    const was = { ...item, sentAt: this.now() }
    let it = this.save({ ...was, status: 'sending', noted: false })
    const onJob = (job) => (it = this.save({ ...it, noted: true, jobId: job.id, projectId: job.projectId || it.projectId }))
    try {
      const job = await this.start({ ...it.input, spend: it.spend }, onJob)
      this.save({ ...it, status: 'sent', jobId: job.id, projectId: job.projectId || it.projectId, error: null })
      return 'sent'
    } catch (err) {
      const message = String(err?.message || err).slice(0, 600)
      // refused: its job is off the books again, and the shot that was made for it
      if (!err?.job) it = was
      if (err?.sendState === 'maybe') {
        this.save({ ...it, status: 'unsure', error: /先到(中转站|模型服务)|先别重做/.test(message) ? message : `${message} 可能已经开始生成，请先到模型服务查看记录。` })
        return 'unsure'
      }
      if (PRICE_CODES.includes(err?.code)) {
        this.save({ ...it, status: 'needs_ok', spend: null, error: message })
        return 'needs_ok'
      }
      if (SETUP_CODES.includes(err?.code)) {
        this.held = message
        this.save({ ...it, status: 'waiting', sentAt: null, error: message })
        return 'held'
      }
      this.save({ ...it, status: 'failed', error: message, doneAt: this.now() })
      return 'failed'
    }
  }

  // What is over goes off the list. One that may have been charged for stays until the person has checked it and takes it
  // off by itself (remove).
  clear() {
    this.settle?.()
    for (const it of this.list()) if (['done', 'failed'].includes(it.status)) fs.rmSync(this.file(it.id), { force: true })
    this.changed()
  }

  // Asks after every sent run; a finished one is done, failed or, when it may have been charged for all the same, unsure
  // (never sent again).
  async refreshAll() {
    for (const it of this.list().filter((i) => i.status === 'sent')) {
      let job
      try {
        job = await this.refresh(it.jobId)
      } catch (err) {
        if (/^No job |no such|not found|deleted/i.test(err?.message || '')) this.save({ ...it, status: 'failed', error: 'Its run was deleted.', doneAt: this.now() })
        continue
      }
      if (job?.status === 'success') this.save({ ...it, status: 'done', note: job.note || null, doneAt: this.now() })
      else if (['error', 'cancelled'].includes(job?.status)) this.save({ ...it, status: inDoubt(job.error) ? 'unsure' : 'failed', error: job.error || (job.status === 'cancelled' ? 'Stopped.' : 'It didn’t render.'), doneAt: this.now() })
    }
  }
}
