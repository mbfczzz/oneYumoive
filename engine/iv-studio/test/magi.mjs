// MAGI-2 on the person's Higgsfield API key (src/service/magi.js, higgsfield.js, Studio's magi2 engine), against a
// local stand-in for api.higgsfield.ai: nothing here reaches Higgsfield or spends anything.
//   node test/magi.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'

let n = 0
const ok = async (name, fn) => (await fn(), n++, console.log(`ok  ${name}`))

// ---- the stand-in: records what it was asked, answers like Higgsfield's queue API ----
const KEY = 'kid123:secret456'
const hf = { asked: [], uploads: [], requests: new Map(), next: 1, refuseSubmitAfter: Infinity }
const server = http.createServer((req, res) => {
  let body = ''
  req.on('data', (c) => (body += c))
  req.on('end', () => {
    const json = (code, v) => (res.writeHead(code, { 'Content-Type': 'application/json' }), res.end(JSON.stringify(v)))
    const u = new URL(req.url, 'http://x')
    hf.asked.push({ method: req.method, path: u.pathname, auth: req.headers.authorization || null, body: body && req.headers['content-type']?.includes('json') ? JSON.parse(body) : null })
    if (u.pathname.startsWith('/put/')) return hf.uploads.push({ path: u.pathname, type: req.headers['content-type'], bytes: body.length }), res.end()
    if (u.pathname.startsWith('/video/')) return res.writeHead(200, { 'Content-Type': 'video/mp4' }), res.end('fake mp4 bytes')
    if (req.headers.authorization !== `Key ${KEY}`) return json(401, { detail: 'Invalid credentials' })
    if (u.pathname === '/files/generate-upload-url') {
      const id = hf.uploads.length + hf.asked.length
      return json(200, { upload_url: `${base}/put/${id}`, public_url: `https://cdn.example/${id}` })
    }
    const st = u.pathname.match(/^\/requests\/([^/]+)\/status$/)
    if (st) {
      const r = hf.requests.get(st[1])
      if (!r) return json(404, { detail: 'Not found' })
      r.asks++
      const status = r.plan[Math.min(r.asks - 1, r.plan.length - 1)]
      return json(200, { status, request_id: st[1], ...(status === 'completed' ? { video: { url: `${base}/video/${st[1]}.mp4` } } : {}) })
    }
    const cancel = u.pathname.match(/^\/requests\/([^/]+)\/cancel$/)
    if (cancel) {
      const r = hf.requests.get(cancel[1])
      if (!r || r.plan[Math.min(r.asks, r.plan.length - 1)] !== 'queued') return json(400, { detail: 'Not cancellable' })
      return json(202, {})
    }
    if (req.method === 'POST' && u.pathname.startsWith('/sand/magi-2/')) {
      if (hf.unavailable) return json(403, { detail: 'model_unavailable' })
      if (hf.requests.size >= hf.refuseSubmitAfter) return json(403, { detail: 'Not enough credits' })
      const id = `req-${hf.next++}`
      hf.requests.set(id, { asks: 0, plan: hf.plan || ['queued', 'in_progress', 'completed'], endpoint: u.pathname })
      return json(200, { request_id: id, status: 'queued' })
    }
    json(404, { detail: 'No route' })
  })
})
const port = await new Promise((r) => server.listen(0, '127.0.0.1', () => r(server.address().port)))
const base = `http://127.0.0.1:${port}`
process.env.IV_STUDIO_HIGGSFIELD_API = base

const { ENDPOINTS, MAGI, jobStatusOf, magiInput, magiPrice, magiQuote, planMagi } = await import('../src/service/magi.js')
const { Higgsfield, normalizeKey } = await import('../src/service/higgsfield.js')
const { Studio, renderFacts } = await import('../src/service/studio.js')

const tess = { id: 'tess', name: 'Tess Marlow', about: 'a lighthouse keeper', look: 'short red hair, green coat' }

// ---- the plan ----
await ok('text: 1080p at the shape asked, 4-30 s, priced at $0.08 a second per take', () => {
  const p = planMagi({ prompt: 'A storm over the sea', aspect: '9:16', seconds: 6, previews: 2, seed: 7 })
  assert.equal(p.endpoint, ENDPOINTS.text)
  assert.deepEqual([p.resolved.width, p.resolved.height], [1080, 1920])
  assert.equal(p.cost.usd, 0.96)
  assert.equal(p.cost.perTake, 0.48)
  assert.deepEqual(p.resolved.seeds, [7, 1007])
  assert.equal(magiPrice(30), 2.4)
  assert.throws(() => planMagi({ prompt: 'x', seconds: 3 }), /4 to 30 seconds/)
  assert.throws(() => planMagi({ prompt: 'x', seconds: 31 }), /4 to 30 seconds/)
  assert.throws(() => planMagi({ prompt: 'x', aspect: '2:1' }), /makes 16:9/)
  assert.throws(() => planMagi({ prompt: ' ' }), /prompt is required/)
})
await ok('continue is refused in words; takes are 1 to 3', () => {
  assert.throws(() => planMagi({ prompt: 'x', mode: 'continue', media: [{ kind: 'video', file: 'a.mp4' }] }), /can't carry a video on/)
  assert.equal(planMagi({ prompt: 'x', previews: 9 }).resolved.previews, 3)
  assert.equal(planMagi({ prompt: 'x', previews: 0 }).resolved.previews, 1)
})
await ok('a character in a text shot goes as their pictures, by reference, with their job written in', () => {
  const p = planMagi({ prompt: '{char} walks to the light', character: 'tess' }, [tess], { pictures: [{ file: 'face.png', role: 'face' }, { file: 'body.png', role: 'full body' }] })
  assert.equal(p.endpoint, ENDPOINTS.reference)
  assert.deepEqual(p.refs.pictures, ['face.png', 'body.png'])
  assert.match(p.request.prompt, /@image1 defines Tess's face/)
  assert.match(p.request.prompt, /@image2 shows Tess's full body/)
  assert.match(p.request.prompt, /Tess: a lighthouse keeper; short red hair, green coat\./)
  assert.match(p.request.prompt, /Tess walks to the light$/)
})
await ok('frames: image-to-video with the first and optional last frame; nothing else may come', () => {
  const p = planMagi({ mode: 'frames', prompt: '', media: [{ kind: 'picture', file: 'a.png' }, { kind: 'picture', file: 'b.png' }] })
  assert.equal(p.endpoint, ENDPOINTS.frames)
  const body = magiInput(p, 1, { pictures: ['https://cdn/a', 'https://cdn/b'] })
  assert.equal(body.image_url, 'https://cdn/a')
  assert.equal(body.end_image_url, 'https://cdn/b')
  assert.equal(body.prompt, undefined, 'an empty prompt is left out (optional for image-to-video)')
  assert.throws(() => planMagi({ mode: 'frames', media: [] }), /needs 1 picture/)
  assert.throws(() => planMagi({ mode: 'frames', prompt: 'x', media: [{ kind: 'picture', file: 'a.png' }, { kind: 'audio', file: 'b.wav' }] }), /pictures only/)
  const voiced = planMagi({ mode: 'frames', prompt: 'x', voiceLine: 'v.wav', media: [{ kind: 'picture', file: 'a.png' }] })
  assert.deepEqual(voiced.refs.audios, [], 'a voice line is left out of a frames shot')
  assert.match(voiced.notes.join(' '), /voice line is left out/)
})
await ok('references: limits and clip lengths as Higgsfield states them', () => {
  const pics = Array.from({ length: 11 }, (_, i) => ({ kind: 'picture', file: `${i}.png` }))
  assert.throws(() => planMagi({ mode: 'reference', prompt: 'x', media: pics }), /at most 10 pictures/)
  const clips = [{ kind: 'video', file: 'a.mp4' }, { kind: 'video', file: 'b.mp4' }]
  assert.throws(() => planMagi({ mode: 'reference', prompt: 'x', media: clips }, [], { durations: { 'a.mp4': 1.2, 'b.mp4': 5 } }), /2 to 30 seconds/)
  assert.throws(() => planMagi({ mode: 'reference', prompt: 'x', media: clips }, [], { durations: { 'a.mp4': 20, 'b.mp4': 15 } }), /add up to more than 30/)
  const p = planMagi({ mode: 'reference', prompt: '@video1 moves like this', media: clips, voiceLine: 'line.wav' }, [], { durations: { 'a.mp4': 10, 'b.mp4': 10, 'line.wav': 4 } })
  const body = magiInput(p, 1, { pictures: [], videos: ['https://v/1', 'https://v/2'], audios: ['https://a/1'] })
  assert.deepEqual(body.video_urls, ['https://v/1', 'https://v/2'])
  assert.deepEqual(body.audio_urls, ['https://a/1'])
  assert.equal(body.image_urls, undefined)
  assert.match(p.request.prompt, /@audio1 is The person's voice/)
})
await ok('the quote names Higgsfield and is a fixed price', () => {
  const q = magiQuote(planMagi({ prompt: 'x', seconds: 5, previews: 3 }))
  assert.equal(q.provider, 'higgsfield')
  assert.equal(q.min, 1.2)
  assert.equal(q.max, 1.2)
  assert.deepEqual(q.unknown, [])
})
await ok('job status from the takes', () => {
  assert.equal(jobStatusOf([{ status: 'queued' }, { status: 'queued' }]), 'queued')
  assert.equal(jobStatusOf([{ status: 'completed' }, { status: 'queued' }]), 'running')
  assert.equal(jobStatusOf([{ status: 'completed' }, { status: 'nsfw' }]), 'success')
  assert.equal(jobStatusOf([{ status: 'failed' }, { status: 'nsfw' }]), 'error')
  assert.equal(jobStatusOf([{ status: 'cancelled' }]), 'cancelled')
})

// ---- the key ----
await ok('a key must be KEY_ID:KEY_SECRET', () => {
  assert.equal(normalizeKey('  a:b '), 'a:b')
  assert.throws(() => normalizeKey('justone'), /KEY_ID:KEY_SECRET/)
  assert.throws(() => normalizeKey(''), /Paste/)
})
await ok('the key check spends nothing: a good key gets "not found", a bad one is refused', async () => {
  const before = hf.asked.length
  assert.equal(await new Higgsfield(KEY).check(), true)
  await assert.rejects(new Higgsfield('bad:key').check(), (e) => e.code === 'bad_key')
  const asked = hf.asked.slice(before)
  assert.ok(asked.every((a) => a.method === 'GET' && /^\/requests\/[^/]+\/status$/.test(a.path)), 'only status questions')
})

await ok('settings keep the sealed key (paths.js only keeps known fields)', async () => {
  const { readSettings, writeSettings } = await import('../src/service/paths.js')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-magi-settings-'))
  writeSettings({ higgsfieldKey: 'c2VhbGVk' }, dir)
  assert.equal(readSettings(dir).higgsfieldKey, 'c2VhbGVk')
  writeSettings({ higgsfieldKey: null }, dir)
  assert.equal(readSettings(dir).higgsfieldKey, null)
  fs.rmSync(dir, { recursive: true, force: true })
})

// ---- the engine in Studio ----
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-magi-'))
const studio = new Studio({ dataDir, resourcesDir: path.resolve('resources'), comfyUrl: 'http://127.0.0.1:9' })
const face = path.join(dataDir, 'face.png')
fs.writeFileSync(face, 'png bytes')

await ok('without a key, MAGI-2 says where to add one', async () => {
  await assert.rejects(studio.generatePreviews({ engine: MAGI, prompt: 'x', seconds: 5, spend: { approvedUsd: 5 } }), /Settings → Providers/)
})
studio.higgsfieldKey = () => KEY

await ok('a render that hasn’t been agreed (or costs more than agreed) never reaches Higgsfield', async () => {
  const before = hf.asked.length
  await assert.rejects(studio.generatePreviews({ engine: MAGI, prompt: 'A storm', seconds: 5, previews: 2 }), (e) => e.code === 'spend_not_approved')
  await assert.rejects(studio.generatePreviews({ engine: MAGI, prompt: 'A storm', seconds: 5, previews: 2, spend: { approvedUsd: 0.4 } }), (e) => e.code === 'spend_not_approved')
  assert.equal(hf.asked.length, before)
})

await ok('priceRender quotes MAGI-2 without the key or ComfyUI', async () => {
  const q = await studio.priceRender({ engine: MAGI, prompt: '', seconds: 10, previews: 1 })
  assert.equal(q.max, 0.8)
  assert.equal(q.provider, 'higgsfield')
})

let jobId
await ok('takes start, references go up once, and the key is sent only to the API', async () => {
  const before = hf.asked.length
  const job = await studio.generatePreviews({ engine: MAGI, mode: 'reference', prompt: '@image1 is the place. A storm rolls in.', seconds: 5, previews: 2, seed: 11, aspect: '16:9', media: [{ kind: 'picture', file: face }], spend: { approvedUsd: 0.8 } })
  jobId = job.id
  assert.equal(job.plan.engine, MAGI)
  assert.equal(job.status, 'queued')
  const asked = hf.asked.slice(before)
  const submits = asked.filter((a) => a.path === '/sand/magi-2/reference-to-video')
  assert.equal(submits.length, 2)
  assert.deepEqual(submits[0].body.image_urls, submits[1].body.image_urls)
  assert.equal(asked.filter((a) => a.path === '/files/generate-upload-url').length, 1, 'one upload for both takes')
  assert.deepEqual([submits[0].body.seed, submits[1].body.seed], [11, 1011])
  assert.equal(submits[0].body.duration, 5)
  assert.equal(submits[0].body.resolution, '1080p')
  for (const a of asked.filter((x) => x.path.startsWith('/put/'))) assert.equal(a.auth, null, 'the storage PUT carries no key')
  const saved = JSON.parse(fs.readFileSync(path.join(dataDir, 'jobs', `${job.id}.json`), 'utf8'))
  assert.ok(!JSON.stringify(saved).includes('secret456'), 'the job file never holds the key')
  assert.equal(saved.plan.cost.usd, 0.8)
})

await ok('refresh: running, then done, with each video downloaded into the data folder', async () => {
  let j = await studio.refreshJob(jobId)
  assert.equal(j.status, 'queued')
  j = await studio.refreshJob(jobId)
  assert.equal(j.status, 'running')
  j = await studio.refreshJob(jobId)
  assert.equal(j.status, 'success')
  assert.equal(j.outputs.length, 2)
  for (const o of j.outputs) {
    assert.equal(o.kind, 'preview')
    assert.ok(o.path.startsWith(path.join(dataDir, 'magi2')))
    assert.equal(fs.readFileSync(o.path, 'utf8'), 'fake mp4 bytes')
    assert.match(o.url, /^ivfile:\/\/local\/\?p=/)
  }
  assert.ok(!fs.readdirSync(path.join(dataDir, 'magi2')).some((f) => f.endsWith('.part')))
})

await ok('a take is kept as the final for free, and the Library calls it MAGI-2', async () => {
  const before = hf.asked.length
  const fin = await studio.finishCandidate({ jobId, candidate: 2 })
  assert.equal(fin.status, 'success')
  assert.equal(fin.outputs[0].kind, 'final')
  assert.equal(hf.asked.length, before, 'nothing asked of Higgsfield')
  const source = studio.getJob(jobId)
  const facts = renderFacts({ job: studio.getJob(fin.id), jobs: [source, studio.getJob(fin.id)], request: source.plan.request })
  assert.equal(facts.model, MAGI)
  assert.deepEqual(facts.facts.find(([k]) => k === 'Model'), ['Model', 'MAGI-2'])
  assert.deepEqual(facts.facts.find(([k]) => k === 'Finish'), ['Finish', 'The take, as it is'])
  assert.match(facts.tile, /MAGI-2/)
})

await ok('a moderated take is explained as not charged', async () => {
  hf.plan = ['nsfw']
  const a = await studio.generatePreviews({ engine: MAGI, prompt: 'x', seconds: 4, previews: 1, spend: { approvedUsd: 0.32 } })
  const ja = await studio.refreshJob(a.id)
  assert.equal(ja.status, 'error')
  assert.match(ja.error, /moderation stopped it \(no charge\)/)
  hf.plan = undefined
})

await ok('cancel: a waiting take is cancelled at Higgsfield', async () => {
  hf.plan = ['queued']
  const j = await studio.generatePreviews({ engine: MAGI, prompt: 'x', seconds: 4, previews: 1, spend: { approvedUsd: 0.32 } })
  await studio.refreshJob(j.id)
  const { job, result } = await studio.cancelJob(j.id)
  assert.equal(job.status, 'cancelled')
  assert.equal(result, 'removed from queue')
  hf.plan = undefined
})

await ok('a refusal on the first take stops the run; on a later one the started takes keep going', async () => {
  hf.refuseSubmitAfter = hf.requests.size
  const shots = () => (fs.existsSync(path.join(dataDir, 'projects')) ? fs.readdirSync(path.join(dataDir, 'projects')).length : 0)
  const before = shots()
  await assert.rejects(studio.generatePreviews({ engine: MAGI, prompt: 'x', seconds: 4, previews: 2, spend: { approvedUsd: 0.64 } }), (e) => e.code === 'no_credit')
  assert.equal(shots(), before, 'no empty shot is left behind')
  hf.refuseSubmitAfter = hf.requests.size + 1
  const j = await studio.generatePreviews({ engine: MAGI, prompt: 'x', seconds: 4, previews: 2, spend: { approvedUsd: 0.64 } })
  const saved = studio.getJob(j.id)
  assert.deepEqual(saved.plan.takes.map((t) => t.status), ['queued', 'failed'])
  assert.equal(saved.plan.cost.usd, 0.32, 'only the started take is counted')
  hf.refuseSubmitAfter = Infinity
})

await ok("a model the account can't use says so (not 'add credit') and leaves no shot", async () => {
  hf.unavailable = true
  const shots = () => (fs.existsSync(path.join(dataDir, 'projects')) ? fs.readdirSync(path.join(dataDir, 'projects')).length : 0)
  const before = shots()
  await assert.rejects(studio.generatePreviews({ engine: MAGI, prompt: 'x', seconds: 5, previews: 1, spend: { approvedUsd: 0.4 } }), (e) => e.code === 'model_unavailable' && /isn't available/.test(e.message) && !/credit/i.test(e.message))
  assert.equal(shots(), before)
  hf.unavailable = false
  assert.equal(await new Higgsfield(KEY).check(), true, 'the free key check still reads 404 as a good key')
})

server.close()
fs.rmSync(dataDir, { recursive: true, force: true })
console.log(`\n${n} passed`)
