// The website's own pages as actions for the assistant (src/service/siteactions-main.js), against a stand-in website:
// nothing changes before the person has agreed, a password never comes back to the model, a film is changed by path.
//   node test/siteactions-main.mjs
import assert from 'node:assert/strict'
import { MAIN_AREAS, applyChanges, mustAgree } from '../src/service/siteactions-main.js'
import { actionOf, allActions, AREAS, doAction, listArea } from '../src/service/siteactions.js'

let n = 0
const ok = async (label, fn) => (await fn(), console.log(`ok  ${label}`), n++)
const users = [{ id: 'u1', name: 'admin', admin: true, off: false, points: 10, films: 1 }, { id: 'u2', name: '小林', admin: false, off: false, points: 1000, films: 2 }]
const doc = { title: '雨夜', video_type: 'film', duration_ms: 9000, aspect: '16:9', form: {}, chat: [], actors: [{ id: 'C01', name: '林川', looks: [] }], scenes: [{ id: 'S01', title: '码头', edited: false, place: { name: '码头' } }], shots: [{ id: 'SH01', title: '一', action: '走', edited: false, still: '', start_ms: 0, end_ms: 9000 }], lines: [{ id: 'L1', text: '走吧', audio: '', actor_id: 'C01' }], timeline: [], audio: { music: '', fx: [] }, language: { narrator: 'on' }, story: { ending: '' }, brief: {}, parent: '' }
const answers = (method, path) => {
  if (path === '/me') return { user: users[0] }
  if (path === '/users') return method === 'GET' ? users : { id: 'u3' }
  if (path === '/relay') return { on: true, url: 'https://r', has_key: true, public: '', videos: ['v1'], images: [], text: 't1', tts: '', voices: [], models: [{ id: 'v1', name: 'V1', kind: 'video' }, { id: 'v2', name: 'V2', kind: 'video' }, { id: 't1', name: 'T1', kind: 'text' }], studio: [] }
  if (path.startsWith('/live')) return { items: [{ name: 'cover', v: 1 }], todo: { wall: 2, all: 5 }, failed: [], tiers: [], each: 2, model: 'V1' }
  if (path === '/terms') return method === 'GET' ? { terms: [{ id: 'a.b.c', group: 'a', cat: 'b', cat_name: '走路', name: '快走', text: '快步', aliases: [], conflicts: [] }], drafts: { 'a.b.c': { id: 'a.b.c', name: '快走', text: '快步' } } } : { id: 'a.b.c' }
  if (path === '/catalog') return { catalog: { styles: [{ id: 's1', name: '冷', words: 'x', mediums: ['live'] }], mediums: [{ id: 'live', name: '真人' }] } }
  if (path === '/quotes') return { id: 'q1', points: 7, balance: 100, provider: '中转站 3 积分', model: 'V1', count: 1, ms: 9000, segments: [{}] }
  if (path === '/jobs' && method === 'POST') return { id: 'j1' }
  if (path.startsWith('/projects?deleted')) return [{ id: 'p9', title: '旧片' }]
  if (path === '/projects/p1' || path.endsWith('/cut') || path.endsWith('/restore')) return { id: 'p1', seq: 4, version: 1, doc }
  if (path.startsWith('/assets/')) return { used: [], deleted: path.includes('confirm') }
  return {}
}
const site = ({ allow = true, values = {} } = {}) => {
  const log = []
  const no = () => {
    throw new Error("The person chose Don't allow")
  }
  return { log, api: async (m, p, b) => (log.push([m, p, b]), answers(m, p)), ipc: async (...a) => (log.push(['IPC', ...a]), null), show: (to) => log.push(['SHOW', to]), mayRead: () => false, ok: async (why, show) => (log.push(['OK', why, show]), allow || no()), secret: async (why, fields) => (log.push(['SECRET', why, fields]), allow ? values : no()) }
}
const changes = (log) => log.filter(([m, p]) => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(m) && p !== '/quotes' && !(m === 'DELETE' && /^\/assets\/[^?]*$/.test(p)))
// good arguments for each action that asks first
const ARGS = {
  stop_record: { record: 's1' }, sign_out_member: { member: '小林' }, rename_me: { name: '新名' }, change_my_password: {}, add_member: { name: '阿禾' }, rename_member: { member: '小林', name: '林' }, reset_member_password: { member: '小林' }, set_member_role: { member: '小林', admin: true }, switch_member: { member: '小林', on: false }, change_member_points: { member: '小林', points: 5 }, delete_member: { member: '小林' },
  connect_relay: {}, pick_models: { video: ['v2'] }, disconnect_relay: {}, make_live_pictures: { which: 'wall' }, remove_live_pictures: {}, save_word: { id: 'a.b.c', text: '更快' }, publish_word: { id: 'a.b.c' }, save_look: { id: 's1', name: '暖' }, log_out: {},
  delete_movie: { movie: 'p1' }, purge_movie: { movie: 'p9' }, empty_movie_bin: {}, restore_movie_version: { movie: 'p1', version: 1 }, delete_movie_file: { asset: 'ast_1' }, cancel_movie_job: { job: 'j1' }, draw_movie_pictures: { movie: 'p1', all: true }, make_movie_video: { movie: 'p1', model: 'v1' }, dub_movie_lines: { movie: 'p1' }, make_movie_sound: { movie: 'p1', kind: 'music', text: '安静' }, movie_rough_cut: { movie: 'p1', job: 'j1' }, share_movie: { export: 'e1' }
}
const main = Object.values(MAIN_AREAS).flatMap((a) => a.actions)

await ok('every action is described, named once, and named in Chinese for the person', () => {
  assert.equal(new Set(allActions().map((x) => x.id)).size, Object.values(AREAS).reduce((k, a) => k + a.actions.length, 0))
  for (const x of allActions()) assert.ok(/^[a-z_0-9]+$/.test(x.id) && /[\u4e00-\u9fff]/.test(x.label) && x.does && typeof x.run === 'function' && !(x.asks && x.reads), x.id)
  for (const k of Object.keys(AREAS)) assert.ok(listArea(k).length < 15500, `${k}: ${listArea(k).length}`)
})
await ok('what asks first really does: refused, nothing was changed; allowed, it is done once', async () => {
  for (const x of main.filter((y) => y.asks)) {
    assert.ok(ARGS[x.id], `arguments for ${x.id}`)
    const no = site({ allow: false })
    await assert.rejects(doAction(x.id, ARGS[x.id], no), /Don't allow/, x.id)
    assert.deepEqual([...changes(no.log), ...no.log.filter((l) => l[0] === 'SHOW')], [], `${x.id} waited`)
    const yes = site({ values: { password: 'secret-word-1', old: 'secret-word-0', key: 'secret-word-2' } })
    const v = await doAction(x.id, ARGS[x.id], yes)
    assert.ok(changes(yes.log).length + yes.log.filter((l) => l[0] === 'SHOW').length >= 1, `${x.id} did it`)
    assert.ok(!JSON.stringify(v).includes('secret-word'), `${x.id} keeps what was typed to itself`)
  }
})
await ok('the ones that only look change nothing', async () => {
  const look = { get_movie: { movie: 'p1' }, movie_exports: { movie: 'p1' }, find_words: { find: '走' }, read_record: { record: 's1' }, read_member: { member: '小林' }, list_records: { user: '小林', search: '雨' } }
  for (const x of main.filter((y) => y.reads && (Object.keys(y.args).every((k) => k.endsWith('?')) || look[y.id]))) {
    const c = site()
    await doAction(x.id, look[x.id] || {}, c).catch((e) => assert.match(e.message, /is not a function|undefined|null/, x.id))
    assert.deepEqual(changes(c.log), [], x.id)
  }
})
await ok('a wrong name or wrong arguments: nothing is done, and it says how', async () => {
  const c = site()
  await assert.rejects(doAction('member_delete', {}, c), /no action called.*delete_member/s)
  await assert.rejects(doAction('delete_member', {}, c), /Missing: member/)
  await assert.rejects(doAction('delete_member', { member: '小林', force: true }, c), /Not an argument here: force/)
  await assert.rejects(doAction('delete_member', { member: '没有' }, c), /Members: admin, 小林/)
  assert.deepEqual(changes(c.log), [])
  assert.equal(actionOf('constructor'), null)
  assert.throws(() => listArea('constructor'), /no area/)
})
await ok('picking one kind of model keeps the others', async () => {
  const c = site()
  await doAction('pick_models', { video: ['v2'] }, c)
  const put = c.log.find((l) => l[0] === 'PUT')[2]
  assert.deepEqual([put.videos, put.text, put.key], [['v2'], 't1', ''])
  await assert.rejects(doAction('pick_models', { text: 'v1' }, site()), /Not a text model/)
})
await ok('a film is changed by path: set, add, remove; ids, its own bookkeeping and what is not there are refused', () => {
  const p = applyChanges(doc, [{ path: 'shots/SH01/action', value: '跑' }, { path: 'lines', add: { text: '等等' } }, { path: 'actors/C01', remove: true }, { path: 'form/film/goal', value: '赶船' }])
  assert.equal(p.shots[0].action, '跑')
  assert.equal(p.shots[0].edited, true, 'a new plan leaves it as it is')
  assert.ok(p.lines.length === 1 && p.lines[0].id && p.lines[0].text === '等等', 'their line went with them')
  assert.deepEqual([p.actors, p.form], [[], { film: { goal: '赶船' } }])
  assert.equal(doc.shots[0].action, '走')
  for (const bad of [{ path: 'shots/SH09/action', value: 1 }, { path: 'nothing', value: 1 }, { path: 'brief/text', value: 1 }, { path: 'shots/SH01/id', value: 'x' }, { path: '__proto__/x', value: 1 }, { path: 'shots/SH01/acton', value: 'x' }, { path: 'title' }]) assert.throws(() => applyChanges(doc, [bad]), undefined, bad.path)
})
await ok('taking something out of a film tidies what belongs to it and asks first; so do a face and a new length', async () => {
  const d = { ...doc, duration_ms: 9000, props: [{ id: 'P1', owner: 'C01' }], actors: [{ id: 'C01', name: '林川', photo: 'a1', consent: false }, { id: 'C02', name: '小秋' }], scenes: [{ id: 'S01', title: '码头', start_ms: 0, end_ms: 5000 }, { id: 'S02', title: '船上', start_ms: 5000, end_ms: 9000 }], shots: [{ id: 'A', action: '走', scene_id: 'S01', actors: ['C01', 'C02'], start_ms: 0, end_ms: 2000 }, { id: 'B', scene_id: 'S01', start_ms: 2000, end_ms: 5000 }, { id: 'C', scene_id: 'S02', start_ms: 5000, end_ms: 9000 }], lines: [{ id: 'L1', text: '走吧', actor_id: 'C01', start_ms: 100, end_ms: 900 }, { id: 'L2', text: '到了', actor_id: 'C02', start_ms: 6000, end_ms: 7000 }] }
  const noActor = applyChanges(d, [{ path: 'actors/C01', remove: true }])
  assert.deepEqual([noActor.shots[0].actors, noActor.lines.map((l) => l.id), noActor.props], [['C02'], ['L2'], []])
  const noScene = applyChanges(d, [{ path: 'scenes/S01', remove: true }])
  assert.deepEqual([noScene.scenes, noScene.shots, noScene.lines].map((l) => l.map((x) => [x.id, x.start_ms, x.end_ms])), [[['S02', 0, 4000]], [['C', 0, 4000]], [['L2', 1000, 2000]]])
  const noShot = applyChanges(d, [{ path: 'shots/A', remove: true }])
  assert.deepEqual([noShot.scenes, noShot.shots].map((l) => l.map((x) => [x.id, x.start_ms, x.end_ms])), [[['S01', 0, 3000], ['S02', 3000, 7000]], [['B', 0, 3000], ['C', 3000, 7000]]])
  assert.deepEqual(noShot.lines.map((l) => [l.id, l.start_ms]), [['L1', 100], ['L2', 4000]], 'later lines move up with their shots')
  const dressed = { ...d, actors: [{ id: 'C01', name: '林川', looks: [{ id: 'K1', name: '雨衣' }] }] }
  assert.deepEqual(mustAgree(dressed, applyChanges(dressed, [{ path: 'actors/C01/looks/K1', remove: true }])).show, { 林川的造型: '雨衣' })
  assert.equal(applyChanges({ ...d, shots: [{ ...d.shots[0], edited: false }] }, [{ path: 'shots/A', value: { action: '跑' } }]).shots[0].edited, true)
  await assert.rejects(doAction('make_movie_video', { movie: 'p1', model: 'v1', redo: { job: 'j1' } }, site()), /redo.part/)
  assert.match(mustAgree(d, { shots: [] }).show['镜头'], /未命名/)
  assert.match(mustAgree(d, applyChanges(d, [{ path: 'actors/C01/consent', value: true }])).why, /使用许可/)
  assert.match(mustAgree(d, { duration_ms: 5000 }).why, /片长/)
  assert.equal(mustAgree(d, applyChanges(d, [{ path: 'shots/A/action', value: '跑' }])), null)
  const no = site({ allow: false })
  await assert.rejects(doAction('change_movie', { movie: 'p1', changes: [{ path: 'actors/C01', remove: true }] }, no), /Don't allow/)
  assert.deepEqual(changes(no.log), [])
})
console.log(`${n} checks passed`)
