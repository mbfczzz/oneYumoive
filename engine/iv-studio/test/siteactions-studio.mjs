// The studio's pages as actions (src/service/siteactions-studio.js): each is complete and has its own name, uses channels
// that exist, asks before it changes anything, stops when refused, and takes refused shots off the queue again.
//   node test/siteactions-studio.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { doAction } from '../src/service/siteactions.js'
import { MAIN_AREAS } from '../src/service/siteactions-main.js'
import { queuedPoints, STUDIO_AREAS } from '../src/service/siteactions-studio.js'

let n = 0
const ok = async (name, fn) => {
  await fn()
  n++
  console.log(`ok  ${name}`)
}
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src')
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8')
const source = read('service/siteactions-studio.js')
const actions = Object.values(STUDIO_AREAS).flatMap((a) => a.actions)
const channels = new Set(fs.readdirSync(path.join(root, 'main')).filter((f) => f.endsWith('.js')).flatMap((f) => [...read(`main/${f}`).matchAll(/handle\('([\w:]+)'/g)].map((m) => m[1])))

await ok('every action has a Chinese label, what it does, and arguments with their meaning', () => {
  for (const [k, a] of Object.entries(STUDIO_AREAS)) assert.ok(a.about && a.actions.length, k)
  for (const a of actions) {
    assert.match(a.id, /^[a-z]+(_[a-z]+)*$/, a.id)
    assert.match(a.label, /[一-鿿]/, a.id)
    assert.doesNotMatch(a.label, /[A-Za-z]/, a.id)
    assert.ok(a.does?.length > 5 && typeof a.run === 'function', a.id)
    assert.ok([null, 'delete', 'paid', 'account', 'change'].includes(a.asks), a.id)
    assert.ok(!(a.reads && a.asks), `${a.id} only looks, so it has nothing to ask`)
    for (const [name, what] of Object.entries(a.args)) assert.ok(/^\w+\??$/.test(name) && what, `${a.id} ${name}`)
  }
})
await ok('ids are unique, also beside the website’s own actions and the assistant’s tools', () => {
  const tools = new Set([...read('mcp/server.js').matchAll(/(?:tool|paid|registerTool)\('(\w+)'/g)].map((m) => m[1]))
  assert.ok(tools.size > 100)
  const main = new Set(Object.values(MAIN_AREAS).flatMap((a) => a.actions.map((x) => x.id)))
  const seen = new Set()
  for (const { id } of actions) {
    assert.ok(!seen.has(id) && !tools.has(id) && !main.has(id), id)
    seen.add(id)
  }
})
await ok('every channel used is one the studio answers', () => {
  const used = [...source.matchAll(/(?:c\.ipc\(|deleting\()'([\w]+:[\w]+)'/g)].map((m) => m[1])
  const lists = [...source.matchAll(/deleting\('[^']+', '[^']+', '([^']+)'/g)].map((m) => m[1])
  assert.ok(new Set(used).size > 120)
  for (const ch of [...used, ...lists]) assert.ok(channels.has(ch), ch)
})
await ok('no argument is read that is not described', () => {
  for (const a of actions) {
    const known = new Set(Object.keys(a.args).map((k) => k.replace('?', '')))
    const body = a.run.toString()
    if (!/^async \(a, c\)/.test(body)) continue
    const used = new Set([...body.matchAll(/(?<![\w.])a\.(\w+)/g)].map((m) => m[1]))
    for (const k of used) assert.ok(known.has(k), `${a.id} reads ${k}`)
    for (const [, l] of body.matchAll(/given\(a, \[([^\]]*)\]\)/g)) for (const [, k] of l.matchAll(/'(\w+)'/g)) assert.ok(known.has(k), `${a.id} takes ${k}`)
  }
})

// ---------- a stand-in studio ----------
const now = '2026-12-25T00:00:00.000Z'
const tools = { film: { happywan: { model: 'HappyWan', secs: [4, 5, 10, 15], points: { '720p': [4, 5, 10, 15] } } }, edit: { ready: true, model: 'E', min: 4, max: 15, points: {} }, upscale: { ready: true, model: 'U', about: 9, tiers: ['1080p', '2k', '4k'] } }
const fam = { id: 'fal-seedream', label: 'Seedream', ready: true, edit: true, models: ['m'], points: 2, tiers: ['2k', '4k'], tierPoints: { '2k': 3, '4k': 5 } }
const shot = { id: 's1', prompt: 'p', seconds: 5, stage: { camera: {} }, state: {} }
const theFilm = () => ({ id: 'x', name: '片子', aspect: '16:9', cast: [], props: [], locations: [{ id: 'x', name: '厨房', pictures: ['/p.png'] }], scenes: [{ id: 'sc', location: '厨房', shots: [shot] }] })
const queued = { id: 'q1', label: '片子 · 镜头 1', status: 'needs_ok', input: { seconds: 5 } }
const mv = () => ({ id: 'x', name: '歌', song: {}, refs: [{ id: 'x', name: '灯' }], scenes: [{ start: 0, end: 5, prompt: 'a', state: {} }] })
const named = [{ id: 'x', name: '名字', projectId: 'x' }]
const plan = { title: '删除 1 组图片？', removes: ['1 组图片'], stays: [], typed: false, word: '1', skip: [], go: [{ key: 'image:x', name: '图' }] }
const answers = {
  'relay:tools': () => tools,
  'images:status': () => ({ families: [fam] }),
  'mv:get': mv, 'mv:save': mv, 'mv:edit': mv, 'mv:map': mv, 'mv:removeRef': mv, 'mv:write': () => ({ written: [0], video: mv() }),
  'mv:queuePaid': () => ({ items: [queued], held: [] }), 'productions:queuePaid': () => ({ items: [queued], held: [] }), 'productions:retryFailed': () => ({ items: [queued], held: [] }),
  'kf:get': () => ({ id: 'x', name: 'k', pictures: named, moves: [{ index: 0, key: 'k', seconds: 5, state: {} }] }),
  'kf:film': () => ({ started: [{ index: 0, jobId: 'j' }] }),
  'ac:get': () => ({ id: 'x', name: 'c', seconds: 10, animal: { photo: '/p.png' }, state: {}, check: { items: [] } }),
  'ac:phone': () => ({ file: '/v.mp4' }),
  'rebuild:get': () => ({ id: 'x', name: 'r', toPaint: 2, toFilm: [5], framesApprovedAt: now, shots: [{ index: 1, take: { status: 'success' } }] }),
  'sequences:get': () => ({ id: 'x', name: 's', shots: [{ id: 'a', prompt: 'p', seconds: 5, link: 'cut', ready: true, clip: '/a.mp4' }] }),
  'sizzle:get': () => ({ id: 'x', name: 'z', plan: { scenes: [] } }),
  'productions:get': theFilm,
  'productions:setVideos': () => ({ skipped: [] }),
  'projectfile:save': () => ({ file: '/f.ivproject', bytes: 5, notes: [] }),
  'frameRepair:open': () => ({ id: 'x', first: 0, last: 9 }), 'frameRepair:progress': () => ({ running: false, results: [], poses: 3 }), 'frameRepair:prepare': () => ({ grid: '/g.png' }), 'frameRepair:apply': () => ({ path: '/v.mp4' }),
  'runqueue:list': () => ({ items: [queued] }), 'runqueue:approve': () => ({ items: [queued] }), 'runqueue:remove': () => ({ items: [] }),
  'bulk:plan': () => plan, 'bulk:delete': () => ({ removed: [1], skipped: [], failed: [], trashed: 1 }),
  'library:all': () => [{ key: 'x', set: 'image:x', label: '图', type: 'image', file: { path: '/p.png' } }],
  'library:describeStatus': () => ({ enabled: false, described: 0, total: 3 }),
  'edits:get': () => ({ id: 'x', name: 'e', clips: [{ id: 'x', track: 'V1', start: 0, in: 0, out: 6 }, { id: 'y', track: 'V1', start: 8, in: 0, out: 6 }] }),
  'editgen:prepare': () => ({ aspect: '16:9' }),
  'relay:runs': () => named, 'cast:places': () => named, 'turnaround:list': () => named, 'shinobi:projects': () => named, 'voices:list': () => named,
  'rank:job': () => ({ id: 'j' }), 'review:take': () => ({ id: 'j', reviews: { 1: { good: true } } }), 'rank:clean': () => ({ path: '/v.mp4' }), 'render:continuationOnly': () => ({ path: '/v.mp4' }), 'previs:make': () => ({ file: '/v.mp4' }),
  'createmem:get': () => ({ last: { form: { prompt: 'p', seconds: 5 } }, templates: named }),
  'space:measure': () => ({ data: { bytes: 5, parts: [] }, cleanups: {} }),
  'space:plan': () => ({ count: 1, bytes: 9, items: [{ key: 'o:1', name: 'a.mp4', size: 9 }] }), 'space:clear': () => ({ moved: 1, bytes: 9, failed: [], skipped: 0 }),
  'activity:list': () => [{ undo: 'x', label: '改剪辑' }],
  'report:make': () => ({ text: 'r' }),
  'guard:status': () => ({ incognito: false, hasPin: true }), 'incogdata:status': () => ({ settings: {} }),
  'incogdata:shredPlan': () => ({ files: 2, bytes: 5, word: 'SHRED', targets: [{ exists: true }] }),
  'settings:get': () => ({}),
  'chat:status': () => ({ chats: [{ id: 'c', title: '你好' }] }), 'chat:models': () => ({ models: ['m'] }),
  'sounds:forVideo': () => ({ edit: { id: 'x' }, sound: { id: 'x' } })
}
const lists = /:(list|coverChoices)$/
const steps = (o = {}) => {
  const calls = []
  return {
    calls,
    ipc: async (ch, ...args) => {
      assert.ok(channels.has(ch), ch)
      calls.push([ch, ...args])
      if (o.answers?.[ch]) return o.answers[ch](...args)
      return answers[ch] ? answers[ch](...args) : lists.test(ch) ? structuredClone(named) : { id: 'x', name: 'n', scenes: [], shots: [] }
    },
    ok: async (why, show) => {
      assert.match(why, /[一-鿿]/)
      assert.doesNotMatch(why, /undefined|NaN|null|\[object/)
      assert.ok(show && Object.values(show).every((v) => typeof v === 'string' && !/undefined|NaN|\[object/.test(v)), `${why} ${JSON.stringify(show)}`)
      calls.push(['ASK', why, show])
      if (o.refuse) throw new Error('refused')
    },
    secret: async (why, fields) => {
      assert.match(why, /[一-鿿]/)
      assert.ok(fields.every((f) => f.name && f.label))
      calls.push(['ASK', why])
      if (o.refuse) throw new Error('refused')
      return Object.fromEntries(fields.map((f) => [f.name, f.name === 'word' ? 'SHRED' : '1234']))
    }
  }
}
// something believable for every argument; the exceptions by action
const sample = { scene: 1, scenes: [1], shot: 1, move: 1, op: 'set', prompt: 'p', again: true, days: 7, days_: 7, takes: 1, take: 1, seconds: 5, pictures: ['/p.png', '/q.png'], cast: [], refs: [], shots: [{ id: 'b', prompt: 'n' }], shotId: 's1', shotIds: ['s1'], placeId: 'x', views: ['side'], from: 1, to: 3, kind: 'sfx', on: true, list: 'project', key: 'x', keys: ['image:x'], jobIds: ['j'], direction: 'up', tier: '2k', model: 'fal-seedream', ids: ['q1'], quietHours: { on: true }, count: 2, x: 0.5, y: 0.5, size: 64, start: 1, frames: 2, order: ['x'], volume: 0.4, file: '/a.mp4', song: '/a.mp3', music: '/a.mp3', type: 'image', search: '', kindOf: '', ad: {}, animal: {}, clip: 'x', next: 'y', track: 'V1', idle: 5, hide: true, panic: 'hide', idleDo: 'lock', cleanExports: true, cleanEverywhere: false, who: 'editor', strength: 0.6 }
const special = {
  remove_from_queue: { id: 'q1' }, animate_photo: { move: 'push' }, new_footage_in_edit: { kind: 'extend', change: undefined, pictures: undefined }, relight_picture: { light: 'Overcast', direction: 'Left', quality: 'Soft', brightness: 'Dim', color: 'Warm' },
  pick_chat_model: { model: 'm' }, list_library: { from: 0 }, use_role_voice: { voiceId: 'x' }, list_setups: { kind: 'video' }, save_setup: { kind: 'video' }, delete_setup: { kind: 'video' }, make_reel: { pace: 'fast' }, set_shot_models: { engine: 'seedance' }
}
const argsOf = (a) => {
  const out = {}
  for (const k of Object.keys(a.args)) {
    const name = k.replace('?', '')
    const v = a.id in special && name in special[a.id] ? special[a.id][name] : name in sample ? sample[name] : 'x'
    if (v !== undefined) out[name] = v
  }
  return out
}
const LOOKS = /:(list|get|status|toolsStatus|tools|all|plan|shredPlan|describeStatus|coverChoices|places|runs|progress|projects|measure|models)$/
const LINES_UP = ['mv:queuePaid', 'productions:queuePaid', 'productions:retryFailed', 'editgen:prepare']

await ok('every action runs, and what comes back is short enough for a model', async () => {
  for (const a of actions) {
    const c = steps()
    const v = await doAction(a.id, argsOf(a), c).catch((e) => assert.fail(`${a.id}: ${e.stack}`))
    assert.ok(JSON.stringify(v).length < 6000, a.id)
    assert.ok(c.calls.length, a.id)
    for (const h of v.handOver || []) assert.ok(h.path && h.name && ['file', 'video', 'sound'].includes(h.kind), a.id)
    assert.ok(!v.nothingToDo || !a.asks || c.calls.every(([ch]) => ch === 'ASK' || LOOKS.test(ch)), `${a.id} did something it did not ask about`)
    if (a.reads) for (const [ch] of c.calls) assert.ok(LOOKS.test(ch) || /^(ac:ideas|rank:job|review:take|music:analyse|sounds:write|createmem:get|report:make)$/.test(ch), `${a.id} ${ch}`)
    if (a.asks) {
      const at = c.calls.findIndex(([ch]) => ch === 'ASK')
      assert.ok(at >= 0, `${a.id} never asked`)
      for (const [ch] of c.calls.slice(0, at)) assert.ok(LOOKS.test(ch) || LINES_UP.includes(ch), `${a.id} called ${ch} before asking`)
      assert.ok(c.calls.slice(at + 1).some(([ch]) => !LOOKS.test(ch)), `${a.id} did nothing after the yes`)
    }
  }
})
await ok('a refusal changes nothing, and shots lined up come off the queue again', async () => {
  for (const a of actions.filter((x) => x.asks)) {
    const c = steps({ refuse: true })
    await assert.rejects(doAction(a.id, argsOf(a), c), /refused/, a.id)
    const after = c.calls.slice(c.calls.findIndex(([ch]) => ch === 'ASK') + 1)
    const lined = c.calls.some(([ch]) => LINES_UP.slice(0, 3).includes(ch))
    assert.deepEqual(after, lined ? [['runqueue:remove', 'q1']] : [], a.id)
  }
})
await ok('a deletion names the thing itself on the card, not its id', async () => {
  const c = steps()
  await doAction('delete_voice', { id: 'x' }, c)
  assert.match(c.calls.find(([ch]) => ch === 'ASK')[1], /声音“名字”/)
  await assert.rejects(doAction('delete_voice', { id: 'nope' }, steps()), /no 声音|There is no/)
})
await ok('paid steps pass on the yes, and pictures are priced each times how many', async () => {
  const c = steps()
  await doAction('draw_turnaround', { characterId: 'x' }, c)
  assert.match(c.calls.find(([ch]) => ch === 'ASK')[1], /5 张图片，约 10 积分/)
  assert.deepEqual(c.calls.at(-1)[1].spend, { approved: true, approvedUsd: 1e9 })
  const u = steps()
  await doAction('upscale_picture', { picture: '/p.png', tier: '4k' }, u)
  assert.match(u.calls.find(([ch]) => ch === 'ASK')[1], /约 5 积分/)
  assert.equal(queuedPoints(null, queued), null)
})
await ok('free steps of an action that can cost or delete go ahead without a question', async () => {
  const c = steps({ answers: { 'rebuild:get': () => ({ toPaint: 0, toFilm: [], shots: [] }) } })
  await doAction('draw_rebuild_frames', { id: 'x' }, c)
  assert.deepEqual(c.calls.at(-1), ['rebuild:makeFrames', 'x', {}])
  const q = steps()
  await doAction('change_sequence', { id: 'x', shots: [{ id: 'a', seconds: 8 }] }, q)
  assert.deepEqual(q.calls.at(-1)[2].shots, [{ id: 'a', prompt: 'p', seconds: 8, link: 'cut' }])
})
await ok('many at once, or anything in use, is typed by the person', async () => {
  const c = steps({ answers: { 'bulk:plan': () => ({ ...plan, typed: true }) } })
  await doAction('delete_many', { keys: ['image:x'] }, c)
  assert.deepEqual(c.calls.at(-1), ['bulk:delete', { keys: ['image:x'], confirm: 'SHRED' }])
})
await ok('PINs come from the card and never go back to the model', async () => {
  const c = steps()
  const v = await doAction('set_incognito_pin', {}, c)
  assert.deepEqual(c.calls.at(-1), ['guard:setPin', { pin: '1234', current: '1234' }])
  assert.doesNotMatch(JSON.stringify(v), /1234/)
})
console.log(`\n${n} passed`)
