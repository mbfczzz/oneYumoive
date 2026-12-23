// The editor's Program monitor no longer blinks black on pause or split (1.2.0: about four black frames each time,
// found while recording the trailer on 2026-12-01). Pausing seeks each video to the exact frame and a split gives its
// halves new elements that load their file; while a clip isn't ready the monitor keeps its last frame, for at most
// HOLD_MS, so a file that never loads still shows black.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { HOLD_MS, holdFrame, mediaBroken, mediaReady } from '../src/renderer/src/components/edit/hold.js'

let n = 0
let failed = 0
async function ok(name, fn) {
  n++
  try {
    await fn()
    console.log(`ok ${name}`)
  } catch (err) {
    failed++
    console.log(`FAIL ${name} - ${err.stack || err.message}`)
  }
}

await ok('a clip that is ready, or nothing waiting: draw now', () => {
  assert.deepEqual(holdFrame({ waiting: false, drawn: true, since: 0, now: 1000 }), { hold: false, since: 0 })
  assert.deepEqual(holdFrame({ waiting: false, drawn: true, since: 900, now: 1000 }), { hold: false, since: 0 }, 'a hold ends once ready')
})

await ok('a clip seeking or loading: keep the last frame, from the first moment it waits', () => {
  assert.deepEqual(holdFrame({ waiting: true, drawn: true, since: 0, now: 1000 }), { hold: true, since: 1000 })
  assert.deepEqual(holdFrame({ waiting: true, drawn: true, since: 1000, now: 1000 + HOLD_MS - 1 }), { hold: true, since: 1000 })
})

await ok('never longer than HOLD_MS: a file that never loads shows black, not an old picture', () => {
  assert.ok(HOLD_MS >= 300 && HOLD_MS <= 1000, HOLD_MS)
  assert.deepEqual(holdFrame({ waiting: true, drawn: true, since: 1000, now: 1000 + HOLD_MS }), { hold: false, since: 0 })
})

await ok('nothing drawn yet (or the canvas was resized by a new format): nothing to keep, so draw', () => {
  assert.deepEqual(holdFrame({ waiting: true, drawn: false, since: 0, now: 1000 }), { hold: false, since: 0 })
})

await ok('ready and broken, for videos and pictures', () => {
  assert.equal(mediaReady({ readyState: 4 }), true)
  assert.equal(mediaReady({ readyState: 2 }), true)
  assert.equal(mediaReady({ readyState: 1 }), false, 'seeking: metadata only')
  assert.equal(mediaBroken({ readyState: 0, error: { code: 4 } }), true)
  assert.equal(mediaBroken({ readyState: 1, error: null }), false)
  assert.equal(mediaReady({ complete: true, naturalWidth: 640 }), true)
  assert.equal(mediaReady({ complete: false, naturalWidth: 0 }), false)
  assert.equal(mediaBroken({ complete: true, naturalWidth: 0 }), true, 'a picture that failed')
  assert.equal(mediaBroken({ complete: false, naturalWidth: 0 }), false)
})

await ok('Preview holds instead of clearing: waits on unready, unbroken clips, redraws when the hold runs out, clears on unmount', () => {
  const p = fs.readFileSync(new URL('../src/renderer/src/components/edit/Preview.jsx', import.meta.url), 'utf8')
  assert.match(p, /return el && !mediaReady\(el\) && !mediaBroken\(el\)/)
  assert.match(p, /holdFrame\(\{ waiting, drawn: drawn\.current === H, since: hold\.current\.since, now: performance\.now\(\) \}\)/)
  assert.match(p, /if \(h\.hold\) \{\s*hold\.current\.timer = setTimeout\(\(\) => !state\.current\.playing && draw\(state\.current\.time\), HOLD_MS \+ 20\)\s*return\s*\}/)
  const hold = p.indexOf('if (h.hold)')
  const clear = p.indexOf("g.fillRect(0, 0, W, H)")
  assert.ok(hold > 0 && clear > hold, 'the black fill comes only after the hold check')
  assert.match(p, /if \(!el \|\| !mediaReady\(el\)\) continue/)
  assert.match(p, /clearTimeout\(hold\.current\.timer\)\s*for \(const el of els\.current\.values\(\)\)/)
})

await ok('playing: a video still seeking is not sent to a new spot every frame (it never caught up after a split)', () => {
  const p = fs.readFileSync(new URL('../src/renderer/src/components/edit/Preview.jsx', import.meta.url), 'utf8')
  assert.match(p, /if \(!el\.seeking && Math\.abs\(el\.currentTime - want\) > 0\.25 \* r\) el\.currentTime = want/)
})

console.log(`\n${n - failed}/${n} passed`)
if (failed) process.exit(1)
