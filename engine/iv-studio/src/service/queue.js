// The queue: many shots lined up at once, started a few at a time on the person's relay, each landing in its own project
// like a run from Create. Items are kept on disk (queue/<id>.json), so closing the app loses nothing.
//
// - An item starts only with an OK (item.spend, from the window's confirm). After a restart the ones not yet sent wait
//   for a new OK.
// - Nothing is sent twice. An item is written 'sending' before the call. A failure that may have started the work
//   (err.sendState 'maybe'), or the app stopping mid-call, makes it 'unsure', never sent again. Any other failure is
//   'failed'.
// - The relay without a key or refusing it: nothing was started, so everything stays waiting and the lane holds with the
//   reason until resume().
//
// Statuses: needs_ok · waiting · sending · sent · done · failed · unsure
import fs from 'node:fs'
import path from 'node:path'
import { MAX_OPEN, OPEN, IN_FLIGHT, LIMIT, takesOf, spendFits } from './queuemath.js'
export { MAX_OPEN, OPEN, IN_FLIGHT, takesOf, spendFits } from './queuemath.js'
// codes an engine throws before anything is sent: not agreed, or the relay isn't set up
const PRICE_CODES = ['spend_not_approved', 'needs_confirm']
const SETUP_CODES = ['no_key', 'bad_key', 'no_credit']

export class Queue {
  // start(input) -> the job a run makes (Studio.generatePreviews); refresh(jobId) -> that job now (Studio.refreshJob).
  // ready() -> null, or why nothing can start now. onChange(list) after every change.
  constructor({ dir, start, refresh, ready = () => null, onChange = null, clock = () => new Date(), owner = true }) {
    Object.assign(this, { dir, start, refresh, ready, onChange, clock })
    this.held = null // why the relay stopped it, until resume()
    this.ticking = null
    fs.mkdirSync(dir, { recursive: true })
    // owner: the program that sends the queue. The assistant's tools only add to it.
    if (owner) this.recover()
  }

  file = (id) => path.join(this.dir, `${id}.json`)
  now = () => this.clock().toISOString()

  save(item, { quiet = false } = {}) {
    fs.writeFileSync(`${this.file(item.id)}.tmp`, JSON.stringify(item, null, 1))
    fs.renameSync(`${this.file(item.id)}.tmp`, this.file(item.id))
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

  // After a restart: a call that was going out may have started (unsure); an OK is asked for again.
  recover() {
    for (const it of this.list()) {
      if (it.status === 'sending') this.save({ ...it, status: 'unsure', error: '提交的时候服务重启了，可能已经开始生成。请先到中转站查看记录，再决定要不要重试。' }, { quiet: true })
      else if (it.status === 'waiting') this.save({ ...it, status: 'needs_ok', spend: null, note: '服务重启过，请重新确认。' }, { quiet: true })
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
    if (IN_FLIGHT.includes(it.status)) throw new Error('That run has started: stop it from the render tray instead.')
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
    if (this.held || this.ready()) return started
    let inFlight = this.used(this.list())
    for (const it of this.list().filter((i) => i.status === 'waiting')) {
      // in order: one too big for the room left waits, and so does everything behind it (alone it may go)
      if (inFlight > 0 && inFlight + it.takes > LIMIT) break
      const r = await this.send(it)
      if (r === 'held') break
      if (r === 'sent') (inFlight += it.takes), started.push(it.id)
    }
    return started
  }

  async send(item) {
    if (!spendFits(item.spend)) {
      this.save({ ...item, status: 'needs_ok', spend: null })
      return 'needs_ok'
    }
    const it = this.save({ ...item, status: 'sending', sentAt: this.now() })
    try {
      const job = await this.start({ ...it.input, spend: it.spend })
      this.save({ ...it, status: 'sent', jobId: job.id, projectId: job.projectId || it.projectId, error: null })
      return 'sent'
    } catch (err) {
      const message = String(err?.message || err).slice(0, 600)
      if (err?.sendState === 'maybe') {
        this.save({ ...it, status: 'unsure', error: `${message} 可能已经开始生成，请先到中转站查看记录。` })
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

  // Asks after every sent run; a finished one is done or failed (never sent again).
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
      else if (['error', 'cancelled'].includes(job?.status)) this.save({ ...it, status: 'failed', error: job.error || (job.status === 'cancelled' ? 'Stopped.' : 'It didn’t render.'), doneAt: this.now() })
    }
  }
}
