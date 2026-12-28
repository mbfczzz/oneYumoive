// A picture set whose program closed while it was being made, and a finished file whose download breaks off: paid for by
// then, so neither may be lost.   node test/after-restart.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { spawnSync } from 'node:child_process'
import ffmpegStatic from 'ffmpeg-ffprobe-static'
import { alive, ME } from '../src/service/owner.js'
import { falDownload } from '../src/service/fal.js'
import { Images } from '../src/service/images.js'
import { upscalePoints } from '../src/service/videoedits.js'

let n = 0
const test = async (name, f) => {
  await f()
  n++
  console.log(`  ok  ${name}`)
}
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yy-restart-'))
const png = path.join(dir, 'p.png')
spawnSync(ffmpegStatic.ffmpegPath || ffmpegStatic.ffmpeg || ffmpegStatic, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=gray:s=64x64', '-frames:v', '1', png])
const answer = () => ({ ok: true, body: Readable.toWeb(fs.createReadStream(png)) })

await test('a process is known by its number and when it started', () => {
  assert.equal(alive(ME), true)
  assert.equal(alive(`${process.pid}:1`), false, 'same number, another start')
  for (const x of [process.pid, null, undefined, '', '1', '999999:5']) assert.equal(alive(x), false, String(x))
})
await test('a download that breaks off is tried again; one that never works says why and leaves nothing behind', async () => {
  let tries = 0
  const file = path.join(dir, 'got.png')
  await falDownload('u', file, { waits: [1, 1, 1], fetchImpl: async () => (++tries < 3 ? { ok: false, status: 502 } : answer()) })
  assert.equal(tries, 3)
  assert.equal(fs.statSync(file).size, fs.statSync(png).size)
  tries = 0
  await assert.rejects(falDownload('u', path.join(dir, 'no.png'), { waits: [1, 1], fetchImpl: async () => (tries++, { ok: false, status: 404 }) }), /404/)
  assert.equal(tries, 3)
  assert.equal(fs.existsSync(path.join(dir, 'no.png.part')), false)
})
await test('upscaling is priced as the relay bills it', () => {
  assert.equal(upscalePoints({ about: 5 }, '1080p', 9), 5)
  const u = { about: 1, rates: { '720p': 0.5, '4k': 2 }, bill: { roundUpSeconds: true, minimumSeconds: 5, maximumSeconds: 60 } }
  assert.deepEqual([upscalePoints(u, '720p', 2.2), upscalePoints(u, '720p', 8.2), upscalePoints(u, '4k', 100)], [2.5, 4.5, 120])
  assert.equal(upscalePoints({ rates: { '*': 1.2 } }, '2k', 3.333), 4)
  assert.equal(upscalePoints(u, '1080p', 3), 1, 'no price for this size: the plain one')
})

// ---- a set taken up again
const realFetch = globalThis.fetch
globalThis.fetch = async (u, o) => (String(u).startsWith('http://made/') ? answer() : realFetch(u, o))
const states = {}
const fal = { status: async (q) => states[q.requestId] || { status: 'in_progress' }, cancel: async () => false }
const make = () => new Images({ dataDir: dir, studio: { fal: () => fal, characters: () => [] } })
let im
try {
  im = make()
} catch (e) {
  console.error('Images can’t be made here:', e.message)
  process.exit(1)
}
const put = (rec) => im.change(() => [{ id: rec.id, name: 'a set', mode: 'generate', aspect: '1:1', count: 4, files: [], status: 'running', createdAt: 'x', ...rec }, ...im.all()])
const done = (urls, missed = []) => ({ status: 'completed', result: { images: urls.map((url) => ({ url })), missed } })

await test('what the relay was given is fetched after a restart; what was already here is not made twice', async () => {
  fs.mkdirSync(im.dir, { recursive: true })
  const had = path.join(im.dir, 'a_set_s1_1.png')
  fs.copyFileSync(png, had)
  put({ id: 's1', owner: `${process.pid}:1`, files: [had], requests: [{ requestId: 'i_a', pictures: 1, done: true }, { requestId: 'i_b', pictures: 1 }, { requestId: 'i_c', pictures: 1 }] })
  states.i_b = done(['http://made/1.png'])
  states.i_c = { status: 'failed', error: '模型服务：内容未通过安全审核。' }
  assert.equal((await im.get('s1')).status, 'running')
  const r = await im.settled('s1')
  assert.equal(r.status, 'success')
  assert.deepEqual(r.files.map((f) => path.basename(f)), ['a_set_s1_1.png', 'a_set_s1_2.png'])
  assert.match(r.note, /^有 2 张没有做成：/)
  assert.ok(r.requests.find((q) => q.requestId === 'i_b').done)
})
await test('one request of several pictures counts as all of them, and says which weren’t made', async () => {
  put({ id: 's2', owner: '1:1', requests: [{ requestId: 'i_d', pictures: 4 }] })
  states.i_d = done(['http://made/1.png', 'http://made/2.png', 'http://made/3.png'], ['模型服务：上游没有做成。'])
  await im.get('s2')
  const r = await im.settled('s2')
  assert.equal(r.files.length, 3)
  assert.equal(r.note, '有 1 张没有做成：模型服务：上游没有做成。')
})
await test('nothing handed over: said at once; an old record keeps what it has', async () => {
  put({ id: 's3', owner: '1:1', requests: [] })
  assert.equal((await im.get('s3')).status, 'error')
  put({ id: 's4', owner: 7, files: [png], requests: [{ requestId: 'i_e' }] })
  const r = await im.get('s4')
  assert.equal(r.status, 'success')
  assert.match(r.note, /服务就重启了/)
})
await test('a set still being made here is left alone', async () => {
  put({ id: 's5', owner: ME, requests: [{ requestId: 'i_f' }] })
  assert.equal((await im.get('s5')).owner, ME)
  assert.equal((await im.get('s5')).status, 'running')
})
globalThis.fetch = realFetch
fs.rmSync(dir, { recursive: true, force: true })
console.log(`${n} passed`)
process.exit(0)
