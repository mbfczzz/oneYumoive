// ComfyUI updates checked by IV Studio itself (src/service/appupdate.js ComfyChecker): when tick() checks (a little
// after launch, every 12 hours, after an update or undo, never while ComfyUI is busy, off or switched off), that the
// last answer is kept on disk for the card, and that IV Studio's update pop-up shares the same check.
// Stand-ins only: starts no ComfyUI and changes nothing outside temporary folders.
//   node test/comfy-check.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { AppUpdate, CHECK_EVERY_MS, checkPath, ComfyChecker, FIRST_CHECK_MS, TICK_MS } from '../src/service/appupdate.js'
import { writeRecord } from '../src/service/comfyupdate.js'

let n = 0
let failed = 0
const ok = async (name, fn) => {
  try {
    await fn()
    n++
    console.log(`ok   ${name}`)
  } catch (err) {
    failed++
    console.log(`FAIL ${name} - ${err.message}`)
  }
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'iv-comfy-check-'))
const H = 60 * 60 * 1000

const info = (o = {}) => ({
  manager: { present: true, version: 'V3.42', policy: 'stable-comfyui' },
  comfyui: { current: 'v0.45.0', latest: 'v0.46.0', behind: true },
  packs: { installed: 12, withUpdates: [{ id: 'a', title: 'Alpha Pack' }] },
  ivPacks: [],
  desktop: false,
  ...o
})

// a checker on stand-ins; clock: { t } moves time by hand
const make = ({ up = true, idle = true, auto = true, local = true, remote = false, dataDir = tmp(), answer = info, clock = { t: Date.parse('2026-12-05T10:00:00Z') } } = {}) => {
  const calls = []
  const views = []
  const env = { up, idle, auto, local, remote, answer }
  const studio = {
    comfy: { url: 'http://127.0.0.1:8199', get remote() { return env.remote } },
    comfyUpdates: async (o) => (calls.push(o), typeof env.answer === 'function' ? env.answer() : env.answer)
  }
  const checker = new ComfyChecker({
    studio,
    comfyUp: async () => env.up,
    isLocal: () => env.local,
    idle: async () => env.idle,
    auto: () => env.auto,
    folder: () => 'C:/ComfyUI',
    dataDir,
    now: () => clock.t,
    onChange: (v) => views.push(v)
  })
  return { checker, calls, views, env, clock, dataDir, studio }
}

await ok('the timings: first check two minutes after launch, every 12 hours, looked at every 15 minutes', () => {
  assert.equal(FIRST_CHECK_MS, 2 * 60 * 1000)
  assert.equal(CHECK_EVERY_MS, 12 * H)
  assert.equal(TICK_MS, 15 * 60 * 1000)
})

await ok('tick: never checked, so it checks, keeps the answer on disk and tells the window', async () => {
  const { checker, calls, views, dataDir } = make()
  const s = await checker.tick()
  assert.equal(s.status, 'done')
  assert.equal(s.summary.kind, 'updates')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].folder, 'C:/ComfyUI')
  const saved = JSON.parse(fs.readFileSync(checkPath(dataDir), 'utf8'))
  assert.equal(saved.status, 'done')
  assert.equal(saved.summary.text, 'ComfyUI v0.45.0 → v0.46.0 and 1 node pack have an update.')
  assert.ok(views.some((v) => v.status === 'checking'), 'the window hears the check start')
  assert.equal(views.at(-1).status, 'done')
  assert.equal(views.at(-1).auto, true)
})

await ok('tick: not again until 12 hours have passed', async () => {
  const { checker, calls, clock } = make()
  await checker.tick()
  clock.t += 11 * H
  assert.equal(await checker.tick(), null)
  assert.equal(calls.length, 1)
  clock.t += 1 * H
  await checker.tick()
  assert.equal(calls.length, 2)
})

await ok('tick: leaves ComfyUI alone while it renders, is off, is a cloud, or the switch is off; the last answer stays', async () => {
  const { checker, calls, env, clock } = make()
  await checker.tick()
  clock.t += 13 * H
  env.idle = false
  assert.equal(await checker.tick(), null, 'rendering or queued')
  env.idle = true
  env.up = false
  assert.equal(await checker.tick(), null, 'ComfyUI off')
  env.up = true
  env.remote = true
  assert.equal(await checker.tick(), null, 'cloud')
  env.remote = false
  env.local = false
  assert.equal(await checker.tick(), null, 'another PC')
  env.local = true
  env.auto = false
  assert.equal(await checker.tick(), null, 'switched off')
  assert.equal(calls.length, 1)
  assert.equal(checker.state.status, 'done', 'nothing above wiped the last answer')
  assert.equal(checker.view().auto, false)
  env.auto = true
  await checker.tick()
  assert.equal(calls.length, 2)
})

await ok('tick: while an update runs (hold), the timer waits', async () => {
  const { checker, calls } = make()
  let inside = null
  await checker.hold(async () => {
    inside = await checker.tick()
  })
  assert.equal(inside, null)
  assert.equal(calls.length, 0)
  await checker.tick()
  assert.equal(calls.length, 1)
})

await ok('tick: an update or undo after the last check (here or by an agent) makes it check again at once', async () => {
  const { checker, calls, clock, dataDir } = make()
  await checker.tick()
  clock.t += 5 * 60 * 1000
  writeRecord(dataDir, { snapshot: 's1', at: new Date(clock.t).toISOString() })
  assert.equal(checker.view().last.at, new Date(clock.t).toISOString(), 'the window sees the last update, for Undo')
  assert.equal(checker.due(), true)
  await checker.tick()
  assert.equal(calls.length, 2)
  clock.t += 5 * 60 * 1000
  writeRecord(dataDir, { snapshot: 's1', at: new Date(clock.t - 10 * 60 * 1000).toISOString(), undoneAt: new Date(clock.t).toISOString() })
  assert.equal(checker.due(), true)
})

await ok('tick: ComfyUI was off at the last check, so it checks once it answers; a failed check waits an hour', async () => {
  const { checker, calls, env, clock } = make({ up: false })
  const down = await checker.check({ force: true })
  assert.equal(down.summary.reason, 'down')
  env.up = true
  clock.t += 60 * 1000
  await checker.tick()
  assert.equal(calls.length, 1)
  env.answer = () => {
    throw new Error('Manager timed out')
  }
  clock.t += 13 * H
  const bad = await checker.tick()
  assert.equal(bad.status, 'error')
  assert.equal(bad.error, 'Manager timed out')
  clock.t += 30 * 60 * 1000
  assert.equal(await checker.tick(), null)
  clock.t += 31 * 60 * 1000
  env.answer = info
  assert.equal((await checker.tick()).status, 'done')
})

await ok('the last answer comes back after IV Studio restarts; a check cut short reads as not running', () => {
  const dataDir = tmp()
  fs.writeFileSync(checkPath(dataDir), JSON.stringify({ status: 'done', summary: { kind: 'current', text: 'x' }, at: '2026-12-05T09:00:00.000Z' }))
  const { checker } = make({ dataDir })
  assert.equal(checker.state.status, 'done')
  assert.equal(checker.state.summary.kind, 'current')
  fs.writeFileSync(checkPath(dataDir), JSON.stringify({ status: 'checking', summary: null, at: null }))
  assert.equal(make({ dataDir }).checker.state.status, 'idle')
  fs.writeFileSync(checkPath(dataDir), 'not json')
  assert.equal(make({ dataDir }).checker.state.status, 'idle')
})

await ok('check: two at once share one; without force a fresh answer is reused', async () => {
  const { checker, calls, clock } = make()
  const [a, b] = await Promise.all([checker.check({ force: true }), checker.check({ force: true })])
  assert.equal(a, b)
  assert.equal(calls.length, 1)
  await checker.check({ maxAgeMs: H })
  assert.equal(calls.length, 1)
  clock.t += 2 * H
  await checker.check({ maxAgeMs: H })
  assert.equal(calls.length, 2)
})

await ok('check: only IV Studio’s own packs to add still counts as an update', async () => {
  const { checker } = make({ answer: info({ comfyui: { current: 'v0.46.0', latest: 'v0.46.0', behind: false }, packs: { installed: 12, withUpdates: [] }, ivPacks: [{ label: 'H3 Multishot', dir: 'comfyui-h3-multishot', why: 'missing' }, { label: 'IV', dir: 'ComfyUI-IV-Studio', why: 'older' }] }) })
  const s = await checker.check({ force: true })
  assert.equal(s.summary.kind, 'updates')
  assert.equal(s.summary.text, 'IV Studio adds 1 node pack it needs and brings its own nodes up to date.')
  assert.equal(s.summary.ivText, s.summary.text)
})

await ok('check: no ComfyUI-Manager is unavailable, with IV Studio’s packs still said', async () => {
  const { checker } = make({ answer: { manager: { present: false }, desktop: false, ivPacks: [{ label: 'x', dir: 'x', why: 'missing' }] } })
  const s = await checker.check({ force: true })
  assert.equal(s.status, 'unavailable')
  assert.equal(s.summary.reason, 'manager')
  assert.match(s.summary.text, /Install ComfyUI-Manager to turn updates on/)
  assert.equal(s.summary.ivText, 'IV Studio adds 1 node pack it needs.')
})

await ok('IV Studio’s update pop-up uses the same check, and passes the app’s restart to the update', async () => {
  const { checker, calls, views, studio } = make()
  let given = null
  studio.updateComfy = async (o) => ((given = o), { snapshot: 's', results: [], ivPacks: [] })
  const restartComfy = async () => {}
  const u = new AppUpdate({ studio, checker, restartComfy, comfyUp: async () => true, isLocal: () => true, install: async () => {}, dataDir: tmp() })
  const s = await u.check({ version: '1.2.3' })
  assert.equal(s.status, 'done')
  assert.equal(calls.length, 1)
  assert.equal(checker.state.status, 'done', 'the card sees the pop-up’s check')
  assert.ok(views.length > 0)
  await u.run({ withComfy: true, version: '1.2.3' })
  assert.equal(given.restartComfy, restartComfy)
})

console.log(`\n${n} of ${n + failed} passed`)
if (failed) process.exit(1)
