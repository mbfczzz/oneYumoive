// The director and the crew's notes (agentic co-creating, phase 3, Matthew 2026-11-30): the director runs the crew in
// order (the look, the prompts, the free shots filmed, the paid ones only queued for the person's OK, the reviews, one
// free retake, the picks finished, the editor), says what it did in the feed, and passes the person's notes on to the
// right crew member. Stand-ins for every step: nothing renders, writes, reviews, cuts or spends.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { CREW, Productions } from '../src/service/productions.js'
import { watchBrief } from '../src/service/editor.js'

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
const read = (f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8')
const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 2))
}

// A three-shot film: shots 1 and 3 on H3 (free), shot 2 on Seedance (paid). Each step is a stand-in that records what
// it was asked and moves the film on the way the real one would.
function film() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-director-'))
  const studio = { characters: () => [], listJobs: () => [], refreshJob: async () => {}, gpuBusy: async () => false }
  const films = new Productions({ dataDir: dir, studio: () => studio, writer: () => ({ engine: 'claude' }), reviewer: () => ({}) })
  films.directorEvery = 60000
  let p = films.create({ name: 'Morning Kiln', script: 'EXT. POTTERY YARD - DAWN\n\nTess opens the kiln.\n' })
  const sc = p.scenes[0]
  let prev = null
  for (const action of ['Tess hauls the kiln door open.', 'Close on her hands turning the bowl.', 'Tess smiles at the bowl.']) {
    p = films.editShot(p.id, sc.id, prev, { add: true, action, seconds: 5, prompt: '' })
    prev = p.scenes[0].shots.at(-1).id
  }
  const ids = films.get(p.id).scenes[0].shots.map((s) => s.id)
  films.patch(p.id, (q) => (q.scenes[0].shots[1].video = { engine: 'seedance', payer: 'plan', by: 'person' }))
  const st = Object.fromEntries(ids.map((x) => [x, { status: 'draft' }]))
  const queued = {}
  const did = []
  films.shotState = (sh) => st[sh.id]
  films.queuedState = (sh) => queued[sh.id] || null
  films.lookBook = async (id, opts = {}) => {
    did.push(['look', opts])
    films.patch(id, (q) => (q.lookbook = { at: 'now' }))
    return { places: 1, props: 1, outfits: 1 }
  }
  films.writeShotPrompt = async (id, scId, shotId) => {
    did.push(['prompt', shotId])
    films.patch(id, (q) => (films.find(q, shotId).sh.prompt = 'a prompt'))
    st[shotId] = { status: 'ready' }
  }
  films.filmShots = async (id, shotIds) => {
    did.push(['film', shotIds])
    for (const x of shotIds) st[x] = { status: 'rendering' }
    return shotIds.map((x) => ({ id: `job-${x}` }))
  }
  films.queuePaid = async (id, { shotIds }) => {
    did.push(['queue', shotIds])
    for (const x of shotIds) queued[x] = { status: 'queued', queue: 'needs_ok' }
    return { items: shotIds.map((x) => ({ id: `q-${x}` })), held: [] }
  }
  films.reworkShot = async (id, scId, shotId, opts) => {
    did.push(['rework', shotId, opts.note])
    return { prompt: 'better' }
  }
  films.finish = async (id, shotId, cand) => {
    did.push(['finish', shotId, cand])
    st[shotId] = { ...st[shotId], status: 'finishing' }
    return { id: `fin-${shotId}` }
  }
  films.editCut = async (id, opts = {}) => {
    did.push(['cut', opts])
    return { seconds: 14.7, rounds: [] }
  }
  const started = []
  films.jobStarted = (j) => started.push(j.id)
  const tick = async () => {
    films.directorTick(films.get(p.id))
    await settle()
  }
  // a take lands: previews done (shot 2's paid take lands finished)
  const lands = (shotId, extra = {}) => (st[shotId] = { status: 'pick', previewsStatus: 'success', previewsJob: `pv-${shotId}`, candidates: [{ n: 1 }, { n: 2 }], ...extra })
  const reviewed = (shotId, crew) => films.patch(p.id, (q) => (films.find(q, shotId).sh.crew = { job: st[shotId].previewsJob, ...crew }))
  return { dir, films, id: p.id, ids, st, queued, did, started, tick, lands, reviewed, sc }
}
const said = (films, id, who = 'director') => films.get(id).feed.filter((f) => f.who === who).map((f) => f.text)

await ok('the crew as the feed names it', () => {
  assert.deepEqual(Object.keys(CREW), ['director', 'art', 'reviewer', 'editor', 'you'])
})

await ok('the director needs a storyboard; starting it says what it will do, and a second start is the same run', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-director-'))
  const empty = new Productions({ dataDir: dir, studio: () => ({ listJobs: () => [], characters: () => [] }) })
  const p = empty.create({ name: 'Empty', script: 'INT. ROOM - DAY\n\nNothing.\n' })
  assert.throws(() => empty.direct(p.id), /Plan the shots first/)
  const f = film()
  f.films.view = async () => f.films.get(f.id)
  const d = f.films.direct(f.id)
  assert.equal(d.on, true)
  assert.match(said(f.films, f.id)[0], /Paid shots wait in the queue for your OK/)
  f.films.direct(f.id)
  assert.equal(said(f.films, f.id).length, 1)
  f.films.stopDirecting(f.id)
  assert.equal(f.films.directors.size, 0)
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('in order: the look, the prompts, the free shots filmed, the paid shot only queued, then it waits for your OK', async () => {
  const { dir, films, id, ids, did, started, tick, st } = film()
  films.patch(id, (q) => (q.director = { on: true, stage: 'starting', retakes: {} }))
  await tick()
  assert.deepEqual(did.shift(), ['look', {}])
  await tick()
  assert.deepEqual(did.map((x) => x.slice(0, 2)), ids.map((x) => ['prompt', x]))
  assert.match(said(films, id).at(-1), /Wrote the prompts for shots 1, 2, 3\./)
  did.length = 0
  await tick()
  assert.deepEqual(did, [
    ['film', [ids[0], ids[2]]],
    ['queue', [ids[1]]]
  ])
  assert.deepEqual(started, [`job-${ids[0]}`, `job-${ids[2]}`], 'the window hears of the jobs it started')
  assert.match(said(films, id).at(-1), /Filming shots 1, 3 on this PC\. Shot 2 is a paid shot: it waits in the queue for your OK, with the price shown first\./)
  // waiting: said once, however often it looks
  await tick()
  await tick()
  assert.equal(said(films, id).filter((t) => /Waiting for your OK on shot 2/.test(t)).length, 1)
  assert.equal(films.get(id).director.stage, 'film')
  assert.ok(!did.some((x) => x[0] === 'film' && x[1].includes(ids[1])), 'a paid shot is never filmed by the director')
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('then the reviews, one free retake where every take failed (never a paid one), the picks finished, and the edit', async () => {
  const { dir, films, id, ids, st, queued, did, tick, lands, reviewed } = film()
  films.patch(id, (q) => {
    q.lookbook = { at: 'x' }
    q.scenes[0].shots.forEach((s) => (s.prompt = 'p'))
    q.director = { on: true, stage: 'film', retakes: {} }
  })
  // all three landed: shot 2 (paid) final as it is
  lands(ids[0])
  lands(ids[1], { status: 'finished', final: { path: 'paid.mp4' }, candidates: [{ n: 1 }] })
  lands(ids[2])
  // the reviews aren't in yet: it waits
  await tick()
  assert.equal(films.get(id).director.stage, 'review')
  assert.equal(did.length, 0)
  reviewed(ids[0], { best: 2, verdict: 'redo', allRedo: true })
  reviewed(ids[1], { best: 1, verdict: 'redo', allRedo: true })
  reviewed(ids[2], { best: 1, verdict: 'usable' })
  st[ids[0]].reviews = { 2: { fix: { why: 'Her head leaves the frame.' }, issues: [{ unmet: true, what: 'The door changes shape.' }] } }
  await tick()
  assert.deepEqual(did, [
    ['rework', ids[0], 'Her head leaves the frame. The door changes shape.'],
    ['film', [ids[0]]]
  ], 'only the free shot is retaken, with the reviewer’s notes')
  assert.match(said(films, id).at(-1), /Every take of shot 1 failed review.*\(once\)/)
  // the retake lands and fails again: not retaken a second time; the picks are finished
  did.length = 0
  lands(ids[0], { previewsJob: 'pv2' })
  reviewed(ids[0], { best: 1, verdict: 'redo', allRedo: true })
  await tick()
  assert.deepEqual(did, [
    ['finish', ids[0], 1],
    ['finish', ids[2], 1]
  ])
  // finishing: it waits; then the edit, and it's done
  await tick()
  assert.equal(films.get(id).director.stage, 'finish')
  st[ids[0]] = { ...st[ids[0]], status: 'finished', final: { path: 'a.mp4' } }
  st[ids[2]] = { ...st[ids[2]], status: 'finished', final: { path: 'c.mp4' } }
  did.length = 0
  await tick()
  assert.deepEqual(did, [['cut', {}]])
  const d = films.get(id).director
  assert.deepEqual([d.on, d.stage], [false, 'done'])
  assert.match(said(films, id).at(-1), /Done: the cut is ready on Watch \(14\.7 s\)\. The reviewer rated shot 2 redo; it is a paid shot, so a reshoot is your call\./)
  // done stays done
  did.length = 0
  await tick()
  assert.equal(did.length, 0)
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('a step that fails stops the director and says why; the reviewer turned off is not waited for', async () => {
  const { dir, films, id, ids, did, tick, lands } = film()
  films.patch(id, (q) => (q.director = { on: true, stage: 'starting', retakes: {} }))
  films.lookBook = async () => {
    throw new Error('No picture model is set up.')
  }
  await tick()
  assert.equal(films.get(id).director.on, false)
  assert.match(said(films, id).at(-1), /Stopped at the look: No picture model is set up\./)
  const g = film()
  g.films.patch(g.id, (q) => {
    q.lookbook = { at: 'x' }
    q.crew = { review: false }
    q.scenes[0].shots.forEach((s) => (s.prompt = 'p'))
    q.director = { on: true, stage: 'film', retakes: {} }
  })
  for (const x of g.ids) g.lands(x, { status: 'finished', final: { path: 'f.mp4' } })
  await g.tick()
  assert.deepEqual(g.did, [['cut', {}]])
  fs.rmSync(dir, { recursive: true, force: true })
  fs.rmSync(g.dir, { recursive: true, force: true })
})

await ok('talk to the crew: the art department makes the look again with the note, and says shots were filmed with the old one', async () => {
  const { dir, films, id, did } = film()
  films.patch(id, (q) => (q.scenes[0].shots[0].projectId = 'pj1'))
  await films.ask(id, { who: 'art', text: 'make the kiln brick' })
  assert.deepEqual(did, [['look', { redo: true, note: 'make the kiln brick' }]])
  const feed = films.get(id).feed
  assert.deepEqual([feed[0].who, feed[0].text, feed[0].to], ['you', 'make the kiln brick', 'art'])
  assert.match(feed.at(-1).text, /The look changed\. One filmed shot was made with the old one: film it again/)
  await assert.rejects(() => films.ask(id, { who: 'art', text: '  ' }), /Say what you want changed/)
  await assert.rejects(() => films.ask(id, { who: 'you', text: 'x' }), /Pick who it is for/)
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('talk to the crew: a shot note rewrites that shot and films it again (free), or queues it for your OK (paid)', async () => {
  const { dir, films, id, ids, did } = film()
  await films.ask(id, { who: 'reviewer', text: 'she turns the bowl slowly', shotId: ids[2] })
  assert.deepEqual(did, [
    ['rework', ids[2], 'she turns the bowl slowly'],
    ['film', [ids[2]]]
  ])
  assert.match(said(films, id, 'reviewer').at(-1), /Shot 3: its prompt is written again with your note, and it's filming again on this PC/)
  did.length = 0
  await films.ask(id, { who: 'reviewer', text: 'no copies of the mug', shotId: ids[1] })
  assert.deepEqual(did.map((x) => x[0]), ['rework', 'queue'])
  assert.match(said(films, id, 'reviewer').at(-1), /Shot 2: .* waits in the queue for your OK \(a paid shot\)/)
  await assert.rejects(() => films.ask(id, { who: 'reviewer', text: 'x' }), /Pick the shot/)
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('talk to the crew: the editor cuts again with the note in its brief; the director passes a note on', async () => {
  const { dir, films, id, ids, did } = film()
  await films.ask(id, { who: 'editor', text: 'end on her smile' })
  assert.deepEqual(did, [['cut', { note: 'end on her smile' }]])
  assert.match(watchBrief({ shots: [{ label: 'a', seconds: 2 }], cuts: [], length: 2, round: 0, note: 'end on her smile' }), /The director's note for this cut: "end on her smile"\. Follow it with trims or another take/)
  // the director reads the note and passes it on
  const asked = []
  films.askWriter = async (w, req) => (asked.push(req), { who: 'reviewer', shot: 2, why: 'It is about what happens in shot 2.' })
  did.length = 0
  await films.ask(id, { who: 'director', text: 'in shot 2 she turns the bowl' })
  assert.match(asked[0].user, /Shot 2: Close on her hands turning the bowl\.[\s\S]*The note: in shot 2 she turns the bowl/)
  assert.deepEqual(did.map((x) => x.slice(0, 2)), [
    ['rework', ids[1]],
    ['queue', [ids[1]]]
  ])
  assert.match(said(films, id).at(-1), /That's for the take reviewer \(shot 2\): It is about what happens in shot 2\./)
  // a shot note with no shot named goes to the editor; a writer that fails does too
  films.askWriter = async () => ({ who: 'reviewer', shot: 0, why: 'x' })
  assert.equal((await films.route(films.get(id), 'shorter')).who, 'editor')
  films.askWriter = async () => {
    throw new Error('offline')
  }
  assert.equal((await films.route(films.get(id), 'shorter')).who, 'editor')
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('the feed keeps the latest 200 notes, and a blank one is not kept', () => {
  const { dir, films, id } = film()
  for (let i = 0; i < 205; i++) films.note(id, 'editor', `note ${i}`)
  films.note(id, 'editor', '   ')
  const feed = films.get(id).feed
  assert.equal(feed.length, 200)
  assert.equal(feed[0].text, 'note 5')
  assert.ok(feed.every((f) => f.id && f.at))
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('the crew writes to the feed: the art department, the reviewer and the editor each say what they did', () => {
  const src = read('../src/service/productions.js')
  assert.match(src, /this\.note\(id, 'art', `\$\{redo \? 'Made the look again' : 'Made the look'\}/)
  assert.match(src, /this\.note\(id, 'art', `Couldn't make the look/)
  assert.match(src, /this\.note\(id, 'reviewer', best\.allRedo \? `Shot \$\{n\}: every take needs redoing/)
  assert.match(src, /this\.note\(p\.id, 'reviewer', `Shot \$\{this\.shotNumber\(p, sh\.id\)\}: couldn't review it/)
  assert.match(src, /this\.note\(id, 'editor', `\$\{note \? 'Cut it again with your note' : 'Cut it'\}/)
  assert.match(src, /this\.note\(id, 'editor', `Couldn't cut it/)
  assert.match(src, /this\.crewTick\(this\.get\(id\)\)\r?\n\s*this\.directorTick\(this\.get\(id\)\)/, 'every look at the film moves the director on')
})

await ok('the window: the director row and the crew notes on the crew card, the calls through, and it carries on after a restart', () => {
  const ui = read('../src/renderer/src/components/Projects.jsx')
  assert.match(ui, /<DirectorRow v=\{v\} act=\{act\} \/>/)
  assert.match(ui, /<CrewFeed v=\{v\} act=\{act\} \/>/)
  assert.match(ui, /P\(\)\.ask\(v\.id, \{ who, text, shotId/)
  assert.match(ui, /v\.director\?\.on \|\| v\.looking/, 'the page looks again while the director works')
  const pre = read('../src/preload/index.js')
  for (const c of ['direct', 'stopDirecting', 'ask']) assert.match(pre, new RegExp(`${c}: call\\('productions:${c}'\\)`))
  const main = read('../src/main/index.js')
  assert.match(main, /jobStarted: \(j\) => j\?\.id && pending\.add\(j\.id\)/)
  assert.match(main, /productions\.resumeDirectors\(\)/)
  const block = ui.slice(ui.indexOf('// The director (agentic'), ui.indexOf('function CrewCard'))
  assert.doesNotMatch(block, /—/, 'no em dashes')
})

console.log(`\npassed ${n - failed}, failed ${failed}`)
process.exit(failed ? 1 : 0)
