// Everything that costs points is paid for once. Each order goes out under a number of its own that is written down first,
// so a lost answer, a restart, a second press or a second window neither makes it twice nor loses it; and what the relay
// may have charged for is never sent again on its own. The site is a stand-in on this machine.
//   node test/orders.mjs
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import ffmpegStatic from 'ffmpeg-ffprobe-static'

let n = 0
const test = async (name, f) => {
  const t = Date.now()
  await f()
  n++
  console.log(`  ok  ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)`)
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const until = async (ok, ms = 20000) => {
  for (const end = Date.now() + ms; !(await ok()); await sleep(50)) if (Date.now() > end) throw new Error('waited in vain')
}
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yy-orders-'))
const make = (name, ...args) => {
  const f = path.join(dir, name)
  const r = spawnSync(ffmpegStatic.ffmpegPath, ['-y', '-v', 'error', ...args, f])
  assert.equal(r.status, 0, String(r.stderr))
  return f
}

// ---- the site: takes an order once, whatever happens to its answer, and gives the same number the same ticket again
const site = { asked: [], taken: [], tickets: new Map(), files: {}, gets: [], say: null, done: () => null, down: false }
const reset = (say = null) => Object.assign(site, { asked: [], taken: [], gets: [], say, done: () => null, down: false })
const server = http.createServer(async (q, s) => {
  const p = new URL(q.url, 'http://x').pathname
  const json = (code, v) => (s.writeHead(code, { 'content-type': 'application/json' }), s.end(JSON.stringify(v)))
  let body = ''
  for await (const c of q) body += c.toString('latin1')
  if (site.down) return s.destroy()
  if (p === '/tools') return json(200, tools)
  if (p === '/rest/storage/upload/initiate') return json(200, { upload_url: `${base}/put/x`, file_url: `${base}/ref/${site.asked.length}` })
  if (p.startsWith('/put/')) return json(200, {})
  if (p.startsWith('/files/')) return site.gets.push(p.slice(7)), s.end(fs.readFileSync(site.files[p.slice(7)]))
  if (p.startsWith('/queue/')) {
    const no = q.headers['x-order']
    const one = { no, endpoint: p.slice(7), body: JSON.parse(body) }
    site.asked.push(one)
    const how = site.tickets.has(no) ? {} : ((await site.say?.(one, site.asked.length)) ?? {})
    if (how.code) return json(how.code, { detail: how.detail })
    if (!site.tickets.has(no)) site.tickets.set(no, `t_${no}`), site.taken.push(one)
    if (how.lost) return s.destroy()
    const u = `${base}/req/${site.tickets.get(no)}`
    return json(200, { request_id: site.tickets.get(no), status_url: `${u}/status`, response_url: u, cancel_url: `${u}/cancel` })
  }
  const [, id, tail] = /^\/req\/([^/]+)(\/status|\/cancel)?$/.exec(p) || []
  if (!id) return json(404, {})
  const end = site.done(id)
  if (tail === '/status') return json(200, { status: end ? 'COMPLETED' : 'IN_PROGRESS' })
  return tail ? json(400, {}) : end.code ? json(end.code, { detail: end.detail }) : json(200, end)
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${server.address().port}`
Object.assign(process.env, { IV_STUDIO_FAL_QUEUE: `${base}/queue`, IV_STUDIO_FAL_REST: `${base}/rest`, YY_ENGINE_TOKEN: 't' })
const film = (model, secs) => ({ model, secs, tiers: ['720p', '1080p'], most: { picture: 4, video: 1, audio: 1 } })
const tools = { edit: { ready: false }, upscale: { ready: false }, film: { happywan: film('HappyWan', [5, 10]), seedance: film('Seedance', [4, 5, 6, 7, 8]), kling45: film('Kling', [5, 10]) }, pictures: { 'blackforestlabs/flux-3': { points: { '1k': 4 }, tiers: ['1k', '2k'], refs: 10 } } }

const { inDoubt, STILL } = await import('../src/service/failures.js')
const { Fal, orderNo } = await import('../src/service/fal.js')
const { Images } = await import('../src/service/images.js')
const { Keyframes } = await import('../src/service/keyframes.js')
const { changeList, readList } = await import('../src/service/listfile.js')
const { Queue } = await import('../src/service/queue.js')
const { Productions } = await import('../src/service/productions.js')
const { Rebuilds } = await import('../src/service/rebuild.js')
const { sayLine } = await import('../src/service/relayaudio.js')
const { Sequences } = await import('../src/service/sequence.js')
const { Sizzles } = await import('../src/service/sizzle.js')
const { relayTools } = await import('../src/service/relaytools.js')
const { Sounds } = await import('../src/service/sounds.js')
const { Studio } = await import('../src/service/studio.js')
await relayTools({ fresh: true })

const GONE = '999999:5' // a program that was stopped
const HELD = '模型服务：上游返回错误。模型服务可能先扣着这一单的积分，要管理员到模型服务后台核对后才退。核对之前先别重做，免得再扣一份。'
const NO = '模型服务：上游没有做成。已经退了积分，可以再试一次。'
const spend = { approved: true }
const data = path.join(dir, 'data')
const studio = new Studio({ dataDir: data, resourcesDir: path.join(import.meta.dirname, '..', 'resources') })
studio.falKey = () => 'k'
const shot = (more = {}) => studio.generatePreviews({ mode: 'text', engine: 'seedance', prompt: 'a cat walks', seconds: 5, aspect: '16:9', previews: 1, audio: true, character: 'none', spend, ...more })
const jobFile = (id) => path.join(data, 'jobs', `${id}.json`)
const rewrite = (id, f) => fs.writeFileSync(jobFile(id), JSON.stringify(f(JSON.parse(fs.readFileSync(jobFile(id), 'utf8')))))
const runs = () => (fs.existsSync(path.join(data, 'jobs')) ? fs.readdirSync(path.join(data, 'jobs')).length : 0)
const numbers = (l) => new Set(l.map((x) => x.no)).size
const clip = (name, color) => make(name, '-f', 'lavfi', '-i', `color=c=${color}:s=640x360:r=24:d=5`, '-f', 'lavfi', '-i', 'sine=duration=5', '-pix_fmt', 'yuv420p', '-shortest')
site.files['a.mp4'] = clip('a.mp4', 'blue')
site.files['b.mp4'] = clip('b.mp4', 'red')
site.files['p.png'] = make('p.png', '-f', 'lavfi', '-i', 'color=c=gray:s=256x256', '-frames:v', '1')
site.files['s.mp3'] = make('s.mp3', '-f', 'lavfi', '-i', 'sine=duration=1')
const video = (f) => ({ video: { url: `${base}/files/${f}` } })
const picture = { images: [{ url: `${base}/files/p.png` }] }
const sound = { audio: [{ url: `${base}/files/s.mp3` }] }

await test('an answer that is lost on the way is asked for again under the same number; one in doubt is not', async () => {
  reset((_, k) => (k === 1 ? { lost: true } : null))
  const fal = new Fal('k')
  const got = await fal.submit('x', { prompt: 'p' }, { order: 'number000001', waits: [10] })
  assert.equal(got.requestId, 't_number000001')
  assert.deepEqual([site.asked.length, site.taken.length], [2, 1])
  reset(() => ({ code: 502, detail: HELD }))
  await assert.rejects(fal.submit('x', {}, { order: orderNo(), waits: [10] }), (e) => e.sendState === 'maybe' && inDoubt(e.message))
  assert.equal(site.asked.length, 1)
  // without a number of its own it can't be told apart from a new one, so it is not asked again, and says so
  reset()
  site.down = true
  await assert.rejects(fal.submit('x', {}), (e) => e.sendState === 'maybe' && inDoubt(e.message))
})

await test('a shot is on the books before it goes out, each take under a number of its own', async () => {
  let seen = null
  reset(() => void (seen ||= JSON.parse(fs.readFileSync(path.join(data, 'jobs', fs.readdirSync(path.join(data, 'jobs'))[0]), 'utf8'))))
  const job = await shot({ previews: 3 })
  assert.equal(seen.id, job.id)
  assert.equal(new Set(seen.plan.takes.map((t) => t.order)).size, 3)
  assert.ok(seen.plan.takes.every((t) => t.status === 'sending' && t.input))
  assert.deepEqual(studio.getJob(job.id).plan.takes.map((t) => t.requestId), seen.plan.takes.map((t) => `t_${t.order}`))
})
await test('stopped while its takes were going out: they go again under the numbers they had, so none is made twice', async () => {
  reset()
  const { id } = await shot({ previews: 3 })
  // the program was stopped after the site had two of them, and before it had written down the second
  site.tickets.delete(studio.getJob(id).plan.takes[2].order)
  site.taken.pop()
  const input = site.asked[0].body
  rewrite(id, (j) => ({ ...j, status: 'queued', owner: GONE, plan: { ...j.plan, takes: j.plan.takes.map((t, i) => (i ? { ...t, status: 'sending', requestId: null, input } : t)) } }))
  await studio.refreshJob(id)
  assert.equal(site.taken.length, 3)
  assert.equal(numbers(site.asked), 3)
  assert.ok(studio.getJob(id).plan.takes.every((t) => t.requestId && !t.input))
  // a day later nobody can say any more what became of it
  rewrite(id, (j) => ({ ...j, status: 'queued', owner: GONE, createdAt: '2026-01-01T00:00:00.000Z', plan: { ...j.plan, takes: j.plan.takes.map((t) => ({ ...t, status: 'sending', requestId: null, input })) } }))
  site.asked = []
  const late = await studio.refreshJob(id)
  assert.equal(late.status, 'error')
  assert.ok(inDoubt(late.error))
  assert.equal(site.asked.length, 0)
})
await test('the site is down: the shot waits with its number and goes when the site is back', async () => {
  reset()
  site.down = true
  const { id } = await shot()
  assert.equal(studio.getJob(id).plan.takes[0].status, 'sending')
  site.down = false
  await studio.refreshJob(id)
  assert.equal(site.taken.length, 1)
  assert.equal(studio.getJob(id).plan.takes[0].requestId, `t_${site.taken[0].no}`)
})
await test('refused: nothing is left behind; perhaps charged: it stays and says so', async () => {
  const [jobs, projects] = [runs(), studio.listProjects().length]
  reset(() => ({ code: 422, detail: NO }))
  await assert.rejects(shot(), (e) => !inDoubt(e.message) && !e.job)
  assert.deepEqual([runs(), studio.listProjects().length], [jobs, projects])
  reset(() => ({ code: 502, detail: HELD }))
  const e = await shot({ previews: 3 }).catch((x) => x)
  assert.ok(inDoubt(e.message))
  assert.equal(site.asked.length, 1, 'the other takes are not tried')
  assert.equal(studio.getJob(e.job.id).status, 'error')
  assert.ok(inDoubt(studio.getJob(e.job.id).error))
})
await test('two looks at once fetch a finished video once', async () => {
  reset()
  const { id } = await shot()
  site.done = () => video('a.mp4')
  const [a, b] = await Promise.all([studio.refreshJob(id), studio.refreshJob(id)])
  assert.deepEqual([a.status, b.status, site.gets.length], ['success', 'success', 1])
})
await test('a run deleted and filmed again shows the new video, not the one before', async () => {
  reset()
  site.done = () => video('a.mp4')
  const one = await shot({ projectName: 'again' })
  const was = (await studio.refreshJob(one.id)).outputs[0].path
  studio.deleteRuns(one.projectId, [one.id])
  site.done = () => video('b.mp4')
  const two = await shot({ projectId: one.projectId })
  const now = (await studio.refreshJob(two.id)).outputs[0].path
  assert.notEqual(now, was)
  assert.ok(fs.readFileSync(now).equals(fs.readFileSync(site.files['b.mp4'])))
})

await test('keyframes: a second press buys nothing twice; a move in doubt is not filmed again with the rest', async () => {
  const pics = [1, 2, 3, 4].map((i) => make(`k${i}.png`, '-f', 'lavfi', '-i', `color=c=0x${i}0${i}0${i}0:s=640x360`, '-frames:v', '1'))
  const kf = new Keyframes({ dataDir: data, studio, edits: {} })
  let k = kf.create({ name: 'A', pictures: pics, pace: 5 })
  reset(async () => void (await sleep(150)))
  await Promise.all([kf.film(k.id, null, { spend }), sleep(100).then(() => kf.film(k.id, null, { spend }))])
  assert.equal(site.taken.length, 3)
  k = kf.create({ name: 'B', pictures: pics, pace: 5 })
  reset((_, i) => (i === 2 ? { code: 502, detail: HELD } : null))
  await assert.rejects(kf.film(k.id, null, { spend }), (e) => inDoubt(e.message))
  assert.deepEqual((await kf.refresh(k.id)).moves.map((m) => !!m.state.doubt), [false, true, false])
  reset()
  assert.deepEqual((await kf.film(k.id, null, { spend })).started.map((s) => s.index), [2])
})
await test('rebuilding a video: a second press buys nothing twice; broken off, the shots left can still be filmed', async () => {
  const frame = make('fr.png', '-f', 'lavfi', '-i', 'color=c=gray:s=640x360', '-frames:v', '1')
  const cut = (index) => ({ index, start: index * 3 - 3, end: index * 3, duration: 3, first: frame, middle: frame, last: frame, sheet: frame, bandTop: [], bandBottom: [], words: null })
  const reader = { read: async (file, d) => (fs.mkdirSync(d, { recursive: true }), { source: { file, width: 640, height: 360, fps: 24, duration: 9, hasAudio: true }, shots: [1, 2, 3].map(cut), music: null, loudness: null, silences: [], speech: 'x' }) }
  const rb = new Rebuilds({ dataDir: data, reader, studio, images: null, edits: null })
  const start = async (name) => {
    const { id } = await rb.read({ file: site.files['a.mp4'], name, rights: true })
    rb.saveReading(id, [1, 2, 3].map((index) => ({ index, kind: 'ai_video', why: 'x', description: 'x', captions: [] })))
    rb.savePlan(id, { shots: [1, 2, 3].map((index) => ({ index, route: 'h3', prompt: 'A woman lifts her mug.' })) })
    rb.approvePlan(id)
    await rb.makeFrames(id)
    rb.approveFrames(id)
    return id
  }
  let id = await start('A')
  reset(async () => void (await sleep(150)))
  await Promise.all([rb.makeShots(id, { spend }), sleep(100).then(() => rb.makeShots(id, { spend }))])
  assert.equal(site.taken.length, 3)
  id = await start('B')
  reset((_, i) => (i === 2 ? { code: 502, detail: HELD } : null))
  await assert.rejects(rb.makeShots(id, { spend }), (e) => inDoubt(e.message))
  site.done = () => video('a.mp4')
  await until(async () => (await rb.refresh(id)).status !== 'rendering')
  assert.equal(rb.get(id).status, 'frames')
  assert.deepEqual(rb.shotsToFilm(rb.get(id)).map((s) => s.index), [3])
  reset()
  await rb.makeShots(id, { spend })
  assert.equal(site.taken.length, 1)
  // cut together meanwhile, it still takes in what is being filmed; and until then it can't be deleted
  rb.write({ ...rb.get(id), status: 'editing' })
  assert.equal(rb.view(rb.get(id)).filming, 1)
  await assert.rejects(rb.remove(id), (e) => e.message === STILL)
  site.done = () => video('a.mp4')
  await until(async () => rb.view(await rb.refresh(id)).filming === 0)
  assert.ok(rb.get(id).takes[3].final)
  await rb.remove(id)
  assert.ok(!rb.list().some((r) => r.id === id))
})
await test('rebuilding a video: a frame that fails does not lose the others, and one perhaps charged for is not painted again', async () => {
  const frame = make('fr2.png', '-f', 'lavfi', '-i', 'color=c=gray:s=640x360', '-frames:v', '1')
  const cut = (index) => ({ index, start: index * 3 - 3, end: index * 3, duration: 3, first: frame, middle: frame, last: frame, sheet: frame, bandTop: [], bandBottom: [], words: null })
  const reader = { read: async (file, d) => (fs.mkdirSync(d, { recursive: true }), { source: { file, width: 640, height: 360, fps: 24, duration: 9, hasAudio: true }, shots: [1, 2, 3].map(cut), music: null, loudness: null, silences: [], speech: 'x' }) }
  const im = new Images({ studio, dataDir: data })
  const rb = new Rebuilds({ dataDir: data, reader, studio, images: im, edits: null })
  const { id } = await rb.read({ file: site.files['a.mp4'], name: 'C', rights: true })
  rb.saveReading(id, [1, 2, 3].map((index) => ({ index, kind: 'ai_video', why: 'x', description: 'x', captions: [{ text: 'SALE', position: 'top' }] })))
  rb.savePlan(id, { shots: [1, 2, 3].map((index) => ({ index, route: 'h3', prompt: 'A woman lifts her mug.' })) })
  rb.approvePlan(id)
  reset((_, i) => (i === 2 ? { code: 502, detail: HELD } : null))
  site.done = () => picture
  await assert.rejects(rb.makeFrames(id, { model: 'fal-flux3', spend }), (e) => inDoubt(e.message))
  assert.deepEqual(Object.keys(rb.get(id).frames), ['1', '3'])
  assert.equal(site.asked.length, 3)
  await assert.rejects(rb.makeFrames(id, { model: 'fal-flux3', spend }), (e) => inDoubt(e.message))
  assert.equal(site.asked.length, 3)
})

await test('the queue after a restart: noted runs are followed, unsent ones ask again, those of the old version are in doubt', () => {
  const at = path.join(dir, 'queue')
  const q = new Queue({ dir: at, start: null, refresh: null })
  const [sent, unsent, old, waiting] = ['a', 'b', 'c', 'd'].map((prompt) => q.add({ prompt }, { spend }))
  q.save({ ...sent, status: 'sending', noted: true, jobId: 'j1' })
  q.save({ ...unsent, status: 'sending', noted: false })
  q.save({ ...old, status: 'sending' })
  const next = new Queue({ dir: at, start: null, refresh: null })
  assert.deepEqual([sent, unsent, old, waiting].map((x) => next.get(x.id).status), ['sent', 'needs_ok', 'unsure', 'needs_ok'])
  assert.equal(next.get(unsent.id).spend, null)
  next.save({ ...next.get(waiting.id), status: 'failed' })
  next.clear()
  assert.deepEqual(next.list().map((x) => x.status).sort(), ['needs_ok', 'sent', 'unsure'], 'clearing keeps what has to be looked into')
})

// a film whose shots are ready to be filmed, on a queue of its own
const board = (name) => {
  let films = null
  const q = new Queue({ dir: path.join(dir, `q-${name}`), start: (input, onJob) => studio.generatePreviews({ ...input, onJob }), refresh: (id) => studio.refreshJob(id), settle: () => films?.list().forEach((p) => films.settleQueued(p.id)) })
  const im = new Images({ studio, dataDir: data })
  const edits = { ffmpeg: ffmpegStatic.ffmpegPath, ffprobe: ffmpegStatic.ffprobePath, run: async () => {} }
  const made = (more) => new Productions({ dataDir: path.join(dir, name), studio: () => studio, queue: () => q, images: () => im, edits, localCopy: (f) => studio.localCopy(f), ...more })
  films = made()
  const p = films.create({ name })
  p.locations = [{ id: 'l1', name: 'kiln', description: 'an old brick kiln', pictures: [], angles: [] }]
  p.scenes = [{ id: 's1', heading: 'INT. KILN', location: 'kiln', time: 'day', elements: [], shots: ['a', 'b'].map((id) => ({ id, action: 'a pot turns', prompt: 'a pot turns on the wheel', promptFor: 'seedance', characters: [], character: 'none', seconds: 5 })) }]
  films.write(p)
  return { q, im, films, made, id: p.id, shots: () => films.get(p.id).scenes[0].shots, yes: async (ids) => ids.forEach((x) => q.approve(x, spend)) }
}
await test('a film: two presses line a shot up once; cleared off the queue it stays filmed; a look by another program changes nothing', async () => {
  const b = board('twice')
  reset()
  const [one, two] = await Promise.all([b.films.queuePaid(b.id), b.films.queuePaid(b.id)])
  assert.deepEqual([one.items.length, two.items.length, b.q.list().length], [2, 0, 2])
  await b.yes(one.items.map((x) => x.id))
  await b.q.tick()
  assert.equal(site.taken.length, 2)
  // the assistant's tools have the films open too, with a queue they only read
  const before = fs.readFileSync(b.films.file(b.id), 'utf8')
  await b.made({ engine: false }).view(b.id)
  assert.equal(fs.readFileSync(b.films.file(b.id), 'utf8'), before)
  site.done = () => video('a.mp4')
  for (const x of b.q.list()) await studio.refreshJob(x.jobId)
  await b.q.refreshAll()
  b.q.clear()
  assert.equal(b.q.list().length, 0)
  assert.deepEqual((await b.films.view(b.id)).scenes[0].shots.map((s) => s.state.status), ['finished', 'finished'])
  assert.equal((await b.films.queuePaid(b.id)).items.length, 0)
})
await test('taken off the queue while the one before it goes out, a run is not filmed; a film being filmed can not be deleted', async () => {
  const b = board('off')
  reset(async () => void (await sleep(300)))
  const { items } = await b.films.queuePaid(b.id)
  await b.yes(items.map((x) => x.id))
  const going = b.q.tick()
  await sleep(100)
  b.q.remove(items[1].id)
  await going
  assert.equal(site.taken.length, 1)
  assert.equal((await b.films.view(b.id)).scenes[0].shots[1].state.status, 'ready')
  assert.throws(() => b.films.remove(b.id), (e) => e.message === STILL)
  reset()
  assert.equal((await b.films.queuePaid(b.id)).items.length, 1)
  site.done = () => video('a.mp4')
  await studio.refreshJob(b.q.list().find((x) => x.jobId).jobId)
  await b.q.refreshAll()
  b.films.remove(b.id)
  assert.deepEqual(b.q.list().map((x) => x.status), ['done'], 'what was waiting for the film is not filmed any more')
})
await test('sketches: the place is drawn once for a press; what may have been charged for is left out until asked for by itself', async () => {
  const b = board('sketch')
  const isPlace = (o) => !/pot/.test(JSON.stringify(o.body))
  reset()
  site.done = (id) => (isPlace(site.taken.find((x) => `t_${x.no}` === id)) ? { code: 502, detail: HELD } : picture)
  await b.films.sketch(b.id, { spend })
  const settled = () => until(() => b.im.all().filter((r) => r.tag === `film:${b.id}`).every((r) => r.status !== 'running'))
  await settled()
  assert.deepEqual([site.taken.filter(isPlace).length, site.taken.length], [1, 3])
  const c = board('sketch2')
  reset((o) => (isPlace(o) ? null : { code: 502, detail: HELD }))
  site.done = () => picture
  await c.films.sketch(c.id, { spend })
  await until(() => c.im.all().filter((r) => r.tag === `film:${c.id}`).every((r) => r.status !== 'running'))
  await c.films.view(c.id)
  assert.ok(c.shots().every((s) => inDoubt(s.sketchError)))
  reset()
  site.done = () => picture
  await c.films.sketch(c.id, { spend }).catch(() => {})
  assert.equal(site.asked.length, 0)
  await c.films.sketch(c.id, { spend, shotIds: ['a'] })
  await until(() => c.im.all().filter((r) => r.tag === `film:${c.id}`).every((r) => r.status !== 'running'))
  assert.equal(site.taken.length, 1)
})

await test('shots that carry on: one taken out while it goes out is not filmed; its record deleted, it is not waited for', async () => {
  const sq = new Sequences({ studio, dataDir: data, edits: null })
  const mk = () => {
    const q = sq.create({ name: 'Q', aspect: '16:9', character: 'none', look: '' })
    return sq.save(q.id, { shots: [1, 2].map((i) => ({ prompt: `a pot turns ${i}`, seconds: 5, link: 'cut', picture: null })) })
  }
  let q = mk()
  reset()
  const was = studio.fal
  studio.fal = () => (sq.save(q.id, { shots: [{ ...q.shots[1] }] }), (studio.fal = was), studio.fal())
  await assert.rejects(sq.film(q.id, 0, { spend }))
  studio.fal = was
  assert.equal(site.taken.length, 0)
  q = mk()
  const job = await sq.film(q.id, 0, { spend })
  assert.throws(() => sq.delete(q.id), (e) => e.message === STILL)
  fs.rmSync(studio.jobFile(job.id))
  const now = await sq.refresh(q.id)
  assert.equal(now.shots[0].busy, false)
  assert.ok(now.shots[0].error)
})
await test('a website film: its clip deleted elsewhere is said, not waited for; while something is made it can not be deleted', async () => {
  const s = new Sizzles({ dataDir: data, studio, images: null, music: null, voices: null })
  const clip = { type: 'shot', made: 'm', ref: 'r', owner: null }
  const job = await (reset(), studio.generatePreviews({ mode: 'text', prompt: 'a kettle boils', character: 'none', aspect: '16:9', seconds: 5, previews: 1, spend, projectName: 'K' }))
  s.write({ id: 'w1', name: 'W', url: 'https://x.test/', format: '16:9', createdAt: '', site: { captures: [], images: [] }, plan: { scenes: [], music: {} }, approvedAt: 'x', assets: { a: { ...clip, status: 'running', jobId: job.id } } })
  await assert.rejects(s.remove('w1'), (e) => e.message === STILL)
  fs.rmSync(studio.jobFile(job.id))
  assert.equal((await s.refresh('w1')).assets.a.status, 'error')
  await s.remove('w1')
  assert.deepEqual(s.list(), [])
})
await test('a video the relay does not finish within a day has failed, and may have been charged for', async () => {
  reset()
  const job = await studio.generatePreviews({ mode: 'text', prompt: 'a kettle boils', character: 'none', aspect: '16:9', seconds: 5, previews: 1, spend, projectName: 'Late' })
  assert.throws(() => studio.deleteProject(job.projectId), (e) => e.message === STILL)
  const old = studio.getJob(job.id)
  fs.writeFileSync(studio.jobFile(job.id), JSON.stringify({ ...old, createdAt: new Date(Date.now() - 25 * 3600000).toISOString() }))
  const late = await studio.refreshJob(job.id)
  assert.equal(late.status, 'error')
  assert.ok(inDoubt(late.error))
  assert.equal(studio.deleteProject(job.projectId), true)
})

await test('pictures: written down before they go; in doubt is said first; one being made can not be deleted, stopped it orders no more', async () => {
  const im = new Images({ studio, dataDir: data })
  const start = (count) => im.create({ model: 'fal-flux3', prompt: 'a cat', count, spend }) // an order for each picture
  let booked = null
  reset((o) => void (booked ||= im.all()[0].requests.map((r) => r.order).includes(o.no)))
  site.done = () => picture
  let rec = await start(1)
  assert.equal((await im.settled(rec.id)).status, 'success')
  assert.equal(booked, true)
  // the first refused, the second perhaps charged for
  reset()
  site.done = (id) => (site.taken.findIndex((x) => `t_${x.no}` === id) ? { code: 502, detail: HELD } : { code: 422, detail: NO })
  rec = await start(2)
  const bad = await im.settled(rec.id)
  assert.equal(bad.status, 'error')
  assert.equal(site.taken.length, 2)
  assert.ok(inDoubt(bad.error), bad.error)
  reset()
  rec = await start(4)
  await until(() => site.taken.length === 2)
  await assert.rejects(im.delete(rec.id), (e) => e.message === STILL)
  assert.equal((await im.cancel(rec.id)).going, 2)
  site.done = () => picture
  assert.equal((await im.settled(rec.id)).files.length, 2, 'what the site was making is kept')
  assert.equal(site.taken.length, 2)
  await im.delete(rec.id)
  assert.equal(fs.readdirSync(im.dir).filter((f) => f.includes(rec.id)).length, 0)
})
await test('pictures: the same purpose is bought once, before and after a restart', async () => {
  let im = new Images({ studio, dataDir: data })
  const ask = () => im.create({ model: 'fal-flux3', prompt: 'the lighthouse', count: 1, spend, once: 'film:place:1' })
  reset()
  const a = await ask()
  await until(() => site.taken.length === 1)
  assert.equal((await ask()).id, a.id)
  // stopped before it had written down that the site has it
  const input = site.asked[0].body
  im.change((l) => l.map((r) => (r.id === a.id ? { ...r, owner: GONE, requests: r.requests.map((q) => ({ ...q, requestId: null, input })) } : r)))
  im = new Images({ studio, dataDir: data })
  assert.equal((await ask()).id, a.id)
  site.done = () => picture
  assert.ok(fs.existsSync(await im.result(a.id)))
  assert.equal(site.taken.length, 1)
  // its picture has been taken: the next one is a new order
  assert.notEqual((await ask()).id, a.id)
  await until(() => site.taken.length === 2)
  // perhaps charged for: not bought again until the person has taken it off the gallery, where it shows although it has a page
  const held = () => im.create({ model: 'fal-flux3', prompt: 'the pier', count: 1, spend, once: 'film:place:2', tag: 'film:1', name: '码头' })
  reset(() => ({ code: 502, detail: HELD }))
  const b = await held()
  await im.settled(b.id)
  await assert.rejects(held(), (e) => inDoubt(e.message) && e.message.includes('码头'))
  assert.equal(site.asked.length, 1)
  assert.ok((await im.list()).some((r) => r.id === b.id))
  await im.delete(b.id)
  reset()
  site.done = () => picture
  await im.settled((await held()).id)
  assert.equal(site.taken.length, 1)
  assert.ok(!(await im.list()).some((r) => r.tag === 'film:1'))
})

await test('sounds: written down first; after a restart they go again under the same numbers; refused ones leave nothing', async () => {
  const s = new Sounds({ dataDir: data, probe: async () => ({ duration: 1 }) })
  reset()
  await assert.rejects(s.create({ description: '雨声' }), { code: 'spend_not_approved' })
  assert.equal(site.asked.length + s.all().length, 0)
  const { id } = await s.create({ description: '雨声', takes: 2, spend })
  await assert.rejects(s.delete(id), (e) => e.message === STILL)
  assert.deepEqual([site.taken.length, numbers(site.taken)], [2, 2])
  const input = site.asked[0].body
  s.change((l) => l.map((x) => (x.id === id ? { ...x, owner: GONE, requests: x.requests.map((r) => ({ order: r.order, input })) } : x)))
  site.done = () => sound
  await until(async () => (await s.refresh(s.all().find((x) => x.id === id))).status === 'success')
  assert.equal(site.taken.length, 2)
  assert.equal(s.all().find((x) => x.id === id).files.length, 2)
  const had = s.all().length
  reset(() => ({ code: 422, detail: NO }))
  await assert.rejects(s.create({ description: '风声', spend }), (e) => !inDoubt(e.message))
  assert.equal(s.all().length, had)
  reset(() => ({ code: 502, detail: HELD }))
  await assert.rejects(s.create({ description: '风声', spend }), (e) => inDoubt(e.message))
  assert.equal(s.all()[0].status, 'error')
})
await test('a line keeps its number until its file is here, and two who want the same line get the same one', async () => {
  const ffmpeg = ffmpegStatic.ffmpegPath
  reset()
  site.done = () => sound
  const out = path.join(dir, 'lines', 'l1.wav')
  await assert.rejects(sayLine({ ffmpeg, text: '雨停了。', out }), { code: 'spend_not_approved' })
  await Promise.all([1, 2].map(() => sayLine({ ffmpeg, text: '雨停了。', out, spend })))
  assert.equal(site.taken.length, 1)
  assert.deepEqual(fs.readdirSync(path.dirname(out)), ['l1.wav'])
  // stopped after the site had the order
  const two = path.join(dir, 'lines', 'l2.wav')
  fs.writeFileSync(`${two}.order`, JSON.stringify({ order: site.taken[0].no, at: Date.now() }))
  await sayLine({ ffmpeg, text: '雨停了。', out: two, spend })
  assert.ok(fs.existsSync(two) && !fs.existsSync(`${two}.order`))
  assert.equal(site.taken.length, 1)
  // refused: the next time it is a new order
  site.say = () => ({ code: 422, detail: NO })
  const three = path.join(dir, 'lines', 'l3.wav')
  await assert.rejects(sayLine({ ffmpeg, text: '走吧。', out: three, spend }))
  assert.ok(!fs.existsSync(`${three}.order`))
  // perhaps charged for, or made and its file is gone: said again for free until it is asked for anew
  for (const [say, done] of [[() => ({ code: 502, detail: HELD }), () => null], [null, () => ({ audio: [{ url: `${base}/gone/x.mp3` }] })]]) {
    reset(say)
    site.done = done
    for (let i = 0; i < 2; i++) await assert.rejects(sayLine({ ffmpeg, text: '走吧。', out: three, spend }), (e) => inDoubt(e.message))
    assert.equal(site.asked.length, 1)
    reset()
    site.done = () => sound
    await sayLine({ ffmpeg, text: '走吧。', out: three, spend, again: true })
    assert.equal(site.taken.length, 1)
    fs.rmSync(three)
  }
})

await test('two programs writing the same list lose nothing', async () => {
  const file = path.join(dir, 'list.json')
  const code = `import { changeList } from ${JSON.stringify(new URL('../src/service/listfile.js', import.meta.url).href)}; for (let i = 0; i < 150; i++) changeList(${JSON.stringify(file)}, (l) => [...l, process.argv[1] + i])`
  await Promise.all(['a', 'b'].map((x) => new Promise((ok, no) => spawn(process.execPath, ['--input-type=module', '-e', code, x], { stdio: 'inherit' }).on('close', (c) => (c ? no(new Error(`stopped with ${c}`)) : ok())))))
  assert.equal(new Set(readList(file)).size, 300)
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f.startsWith('list.json')), ['list.json'])
  // a lock left by a program that was stopped doesn't hold the others up for ever
  fs.writeFileSync(`${file}.lock`, '')
  fs.utimesSync(`${file}.lock`, 1, 1)
  assert.equal(changeList(file, () => [1]).length, 1)
})

server.close()
fs.rmSync(dir, { recursive: true, force: true })
console.log(`${n} passed`)
process.exit(0)
