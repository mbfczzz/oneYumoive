// A hung ComfyUI (Matthew, 2026-12-04: "make IV Studio offer a restart when ComfyUI hangs"): its process runs but its
// address refuses connections. comfylauncher.js hungComfy, elapsedMs, waitExit and comfyProcesses' start times; main
// asks it (comfy:hung), Start ComfyUI no longer waits on it, Restart stops it and starts it again; the window offers
// Restart ComfyUI where it offered Start ComfyUI.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { comfyProcesses, elapsedMs, HUNG_AFTER_MS, hungComfy, waitExit } from '../src/service/comfylauncher.js'

let n = 0
const ok = async (name, fn) => (await fn(), n++, console.log('ok ', name))
const now = 1_800_000_000_000
const proc = (ageMs) => ({ pid: 7, exe: 'python.exe', cmd: 'python.exe -s ComfyUI\\main.py', startedAt: now - ageMs })

await ok('running past the start-up time and not just launched: hung', () => {
  assert.equal(HUNG_AFTER_MS, 3 * 60 * 1000)
  assert.deepEqual(hungComfy(proc(10 * 60e3), { now }), { pid: 7, minutes: 10 })
  assert.deepEqual(hungComfy(proc(HUNG_AFTER_MS), { now }), { pid: 7, minutes: 3 })
})

await ok('still starting, just launched, no process or no start time: not hung', () => {
  assert.equal(hungComfy(proc(60e3), { now }), null, 'a ComfyUI a minute old is still loading its nodes')
  assert.equal(hungComfy(proc(10 * 60e3), { now, launchedAt: now - 30e3 }), null, 'IV Studio just launched one')
  assert.equal(hungComfy(null, { now }), null)
  assert.equal(hungComfy({ pid: 7, cmd: 'main.py' }, { now }), null, 'no start time: can’t tell')
  assert.deepEqual(hungComfy(proc(20e3), { now, after: 10e3 }), { pid: 7, minutes: 0 }, 'after can be shortened')
})

await ok('Windows process list carries each start time', async () => {
  const run = async (cmd, args) => {
    assert.equal(cmd, 'powershell.exe')
    assert.match(args.at(-1), /CreationDate/)
    return JSON.stringify([{ ProcessId: 7, ExecutablePath: 'F:\\ComfyUI\\python_embeded\\python.exe', CommandLine: 'python.exe -s ComfyUI\\main.py', Started: now - 5000 }])
  }
  const [p] = await comfyProcesses({ platform: 'win32', run })
  assert.equal(p.pid, 7)
  assert.equal(p.startedAt, now - 5000)
})

await ok('Mac and Linux read ps etime', async () => {
  assert.equal(elapsedMs('05:07'), 307000)
  assert.equal(elapsedMs('02:00:00'), 7200000)
  assert.equal(elapsedMs('1-00:00:01'), 86401000)
  assert.equal(elapsedMs('nope'), null)
  const run = async (cmd, args) => (assert.deepEqual(args, ['-axo', 'pid=,etime=,command=']), '  42   10:00 /usr/bin/python3 /home/me/ComfyUI/main.py --port 8188\n 43 00:01 bash\n')
  const list = await comfyProcesses({ platform: 'linux', run })
  assert.equal(list.length, 1)
  assert.equal(list[0].pid, 42)
  assert.ok(Math.abs(Date.now() - list[0].startedAt - 600000) < 5000)
})

await ok('waitExit: until the process is gone, or gives up', async () => {
  let k = 0
  assert.equal(await waitExit(7, { every: 1, list: async () => (++k < 3 ? [{ pid: 7 }] : []) }), true)
  assert.equal(await waitExit(7, { every: 1, timeoutMs: 20, list: async () => [{ pid: 7 }] }), false)
})

const main = fs.readFileSync(new URL('../src/main/index.js', import.meta.url), 'utf8')
const start = main.slice(main.indexOf('const startComfy = () =>'), main.indexOf("handle('comfy:stopWaiting'"))
const restart = main.slice(main.indexOf('const restartComfy = ('), main.indexOf("handle('comfy:restart'"))

await ok('main: Start ComfyUI never waits on a hung ComfyUI; it says so', () => {
  assert.ok(start.indexOf("code: 'hung'") > 0 && start.indexOf("code: 'hung'") < start.indexOf('const joining'), 'checked before joining the wait')
  assert.match(main, /if \(err\.code === 'hung'\) return \{ hung: true, message: err\.message \}/)
  assert.match(main, /handle\('comfy:hung'/)
})

await ok('main: Restart stops a hung ComfyUI and starts it again', () => {
  const h = restart.slice(restart.indexOf('const hung = await comfyHung(s)'))
  assert.ok(h.indexOf('await stopComfy(hung.proc)') > 0 && h.indexOf('waitExit(hung.pid)') > h.indexOf('stopComfy') && h.indexOf('await startComfy()', h.indexOf('waitExit')) > 0)
  assert.match(restart, /via: 'hung'/)
  assert.match(main, /comfyState\(s\.comfyUrl\)\) !== 'down'\) return null/, 'only when the address refuses (busy is not hung)')
})

await ok('window: where Start ComfyUI was, a hung ComfyUI gets Restart ComfyUI', () => {
  const ui = fs.readFileSync(new URL('../src/renderer/src/components/StartComfy.jsx', import.meta.url), 'utf8')
  const pre = fs.readFileSync(new URL('../src/preload/index.js', import.meta.url), 'utf8')
  assert.match(pre, /hung: call\('comfy:hung'\)/)
  assert.match(ui, /if \(r\?\.hung\) return setHung\(r\.message\)/)
  assert.match(ui, /ComfyUI stopped answering/)
  assert.match(ui, /<RestartComfy notify=\{notify\}/)
  assert.match(ui, /setInterval\(ask, 30000\)/)
})

console.log(`\n${n} passed`)
