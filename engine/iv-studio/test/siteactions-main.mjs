// The website's own pages as actions for the assistant (src/service/siteactions-main.js), against a stand-in website:
// nothing changes before the person has agreed, a password never comes back to the model, a film is changed by path.
//   node test/siteactions-main.mjs
import fs from 'node:fs'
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
  if (path === '/admin/records/s1') return { id: 's1', kind: 'video', stage: 'queued', name: '小林', title: '第 1 段' }
  if (path === '/admin/staff' && method === 'GET') return { items: [{ id: 'u2', mark: 'care:users,records' }], posts: [{ id: 'care', name: '客服', can: ['users', 'records', 'points', 'manage'] }, { id: 'money', name: '财务', can: ['users', 'points', 'pays', 'grant'] }] }
  if (path === '/relay') return { on: true, url: 'https://r', has_key: true, public: '', videos: ['v1'], images: [], text: 't1', tts: '', voices: [], models: [{ id: 'v1', name: 'V1', kind: 'video' }, { id: 'v2', name: 'V2', kind: 'video' }, { id: 't1', name: 'T1', kind: 'text' }], studio: [] }
  if (path.startsWith('/live')) return { items: [{ name: 'cover', v: 1 }], todo: { wall: 2, all: 5 }, failed: [], tiers: [], each: 2, model: 'V1' }
  if (path === '/terms') return method === 'GET' ? { terms: [{ id: 'a.b.c', group: 'a', cat: 'b', cat_name: '走路', name: '快走', text: '快步', aliases: [], conflicts: [] }], drafts: { 'a.b.c': { id: 'a.b.c', name: '快走', text: '快步' } } } : { id: 'a.b.c' }
  if (path === '/catalog') return { catalog: { styles: [{ id: 's1', name: '冷', words: 'x', mediums: ['live'] }], mediums: [{ id: 'live', name: '真人' }] } }
  if (path === '/mini/boot') return { kinds: [{ id: 'film', name: '电影片段', aspect: '16:9', most: 3, words: [] }], styles: [{ name: '真人', list: [{ id: 's1', name: '冷' }] }], words: [], faces: [], places: [] }
  if (path === '/mini/price') return { film: 'p2', title: '小猫', quote: 'q2', points: 8, balance: 100, secs: 10, tier_name: '标清', aspect: '9:16', kind_name: '电影片段', style_name: '冷', model_name: 'V1', pics: [] }
  if (path === '/mini/shoot') return { film: 'p2', job: 'j2' }
  if (path === '/quotes') return { id: 'q1', points: 7, balance: 100, model: 'V1', count: 1, ms: 9000, segments: [{}] }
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
const changes = (log) => log.filter(([m, p]) => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(m) && !['/quotes', '/mini/price'].includes(p) && !(m === 'DELETE' && /^\/assets\/[^?]*$/.test(p)))
// good arguments for each action that asks first
const ARGS = {
  make_clip: { kind: '电影片段', story: '小猫追蝴蝶', style: '冷' },
  stop_record: { record: 's1' }, sign_out_member: { member: '小林' }, rename_me: { name: '新名' }, change_my_password: {}, add_member: { name: '阿禾' }, rename_member: { member: '小林', name: '林' }, reset_member_password: { member: '小林' }, set_member_role: { member: '小林', post: 'care' }, note_member: { member: '小林', note: '老客户' }, switch_member: { member: '小林', on: false }, change_member_points: { member: '小林', points: 5 }, delete_member: { member: '小林' },
  connect_relay: {}, pick_models: { video: ['v2'] }, disconnect_relay: {}, make_live_pictures: { which: 'wall' }, remove_live_pictures: {}, save_word: { id: 'a.b.c', text: '更快' }, publish_word: { id: 'a.b.c' }, discard_word: { id: 'a.b.c' }, save_look: { id: 's1', name: '暖' }, log_out: {},
  delete_movie: { movie: 'p1' }, purge_movie: { movie: 'p9' }, empty_movie_bin: {}, restore_movie_version: { movie: 'p1', version: 1 }, delete_movie_file: { asset: 'ast_1' }, cancel_movie_job: { job: 'j1' }, draw_movie_pictures: { movie: 'p1', all: true }, make_movie_video: { movie: 'p1', model: 'v1' }, dub_movie_lines: { movie: 'p1' }, make_movie_sound: { movie: 'p1', kind: 'music', text: '安静' }, movie_rough_cut: { movie: 'p1', job: 'j1' }, share_movie: { export: 'e1' }
}
const main = Object.values(MAIN_AREAS).flatMap((a) => a.actions)

await ok('every action is described, named once, and named in Chinese for the person', () => {
  assert.equal(new Set(allActions().map((x) => x.id)).size, Object.values(AREAS).reduce((k, a) => k + a.actions.length, 0))
  for (const x of allActions()) assert.ok(/^[a-z_0-9]+$/.test(x.id) && /[\u4e00-\u9fff]/.test(x.label) && x.does && typeof x.run === 'function' && !(x.asks && x.reads), x.id)
  for (const k of Object.keys(AREAS)) assert.ok(listArea(k).length < 15500, `${k}: ${listArea(k).length}`)
})
await ok('posts: a new colleague, other rights than usual, back to an ordinary user; the card says what they will be able to do', async () => {
  const run = async (id, a, who = users) => { const s = site({ values: { password: '12345678' } }), was = s.api; s.api = async (m, p, b) => (p === '/users' && m === 'GET' ? who : was(m, p, b)); const r = await actionOf(id).run(a, s); return [changes(s.log), s.log.find(([m]) => m === 'OK' || m === 'SECRET')?.[1] || '', r] }
  let [l, card] = await run('add_member', { name: '阿禾', post: 'care' })
  assert.deepEqual(l, [['POST', '/admin/staff', { name: '阿禾', password: '12345678', post: 'care' }]]); assert.match(card, /平台用户“阿禾”，岗位是客服。能用的是：普通用户、生成记录、积分流水、管账号。/)
  ;[l, card] = await run('add_member', { name: '阿禾' }); assert.deepEqual(l, [['POST', '/users', { name: '阿禾', password: '12345678' }]]); assert.match(card, /普通用户“阿禾”/)
  ;[l, card] = await run('set_member_role', { member: '小林', post: 'money', can: ['users', 'pays'] }); assert.deepEqual(l, [['POST', '/admin/staff', { user: 'u2', post: 'money', can: ['users', 'pays'] }]]); assert.match(card, /设为财务。能用的是：普通用户、充值订单。/)
  const lin = [users[0], { ...users[1], post: 'care' }]
  ;[l, card] = await run('set_member_role', { member: '小林', post: 'none' }, lin); assert.deepEqual(l, [['PATCH', '/admin/staff/u2', { post: '' }]]); assert.match(card, /改为普通用户/)
  ;[l, card] = await run('set_member_role', { member: '小林', post: 'admin' }, lin); assert.deepEqual(l, [['PATCH', '/admin/staff/u2', { post: 'admin', was: 'care:users,records' }]]); assert.match(card, /什么都能做/) // was: refused by the site if somebody changed it while the card was open
  for (const [a, who] of [[{ post: 'care' }, lin], [{ post: 'none' }, users]]) { const [x, , r] = await run('set_member_role', { member: '小林', ...a }, who); assert.deepEqual([x, r.nothingToDo], [[], true]) }
  await assert.rejects(run('set_member_role', { member: '小林', post: 'king' }), /post must be one of/); await assert.rejects(run('set_member_role', { member: '小林', post: 'care', can: ['fly'] }), /can has no fly/)
  // what can't be done is said before the card, not after they agreed
  const off = [users[0], { ...users[1], off: true }], none = async (id, a, who, re) => { const s = site(), was = s.api; s.api = async (m, p, b) => (p === '/users' && m === 'GET' ? who : was(m, p, b)); await assert.rejects(actionOf(id).run(a, s), re); assert.ok(!s.log.some(([m]) => m === 'OK') && !changes(s.log).length, id) }
  for (const [id, a, re] of [['delete_member', {}, /delete themselves/], ['switch_member', { on: false }, /switch themselves off/], ['sign_out_member', {}, /退出登录/], ['reset_member_password', {}, /change_my_password/]]) await none(id, { member: 'admin', ...a }, users, re)
  await none('set_member_role', { member: '小林', post: 'care' }, [users[0], { ...users[1], nopass: true }], /came from WeChat/); await none('stop_record', { record: 's2' }, users, /can't be stopped any more/)
  for (const [id, a, re] of [['add_member', { name: '小林' }, /already called/], ['add_member', { name: '  ' }, /1 to 40/], ['add_member', { name: '长'.repeat(41), post: 'care' }, /1 to 40/], ['rename_member', { member: '小林', name: 'admin' }, /already called/], ['change_member_points', { member: '小林', points: 1000001 }, /1,000,000/], ['change_member_points', { member: '小林', points: 5, note: '长'.repeat(61) }, /at most 60/], ['note_member', { member: '小林', note: '长'.repeat(501) }, /at most 500/]]) await none(id, a, users, re)
  { const s = site(), was = s.api; s.api = async (m, p, b) => { const v = await was(m, p, b); return m === 'GET' && p === '/admin/users/u2' ? { id: 'u2', note: '老客户' } : v }; await doAction('note_member', { member: '小林' }, s); assert.deepEqual(changes(s.log), [['PATCH', '/users/u2', { note: '', was: '老客户' }]]); assert.match(s.log.find(([m]) => m === 'OK')[1], /清空.*老客户/) }
  { const s = site(), was = s.api; s.api = async (m, p, b) => { const v = await was(m, p, b); return m === 'GET' && p === '/admin/users/u2' ? { id: 'u2', note: '老客户' } : v }; await actionOf('note_member').run({ member: '小林', note: '大客户' }, s); assert.match(s.log.find(([m]) => m === 'OK')[1], /原来的“老客户”会被换掉/); assert.deepEqual(changes(s.log), [['PATCH', '/users/u2', { note: '大客户', was: '老客户' }]]) }
  { const [x, , r] = await run('rename_member', { member: '小林', name: ' 小林 ' }); assert.deepEqual([x, r.nothingToDo], [[], true]) }
  await none('set_member_role', { member: 'admin', post: 'care' }, users, /their own post/); await none('set_member_role', { member: '小林', post: 'care' }, off, /switched off/); await none('set_member_role', { member: '小林', post: 'care', can: [] }, users, /can is empty/); await none('change_member_points', { member: '小林', points: -1001 }, users, /only has 1,000 points/)
  ;[l, card] = await run('set_member_role', { member: '小林', post: 'care', can: 'manage, records' }); assert.deepEqual(l, [['POST', '/admin/staff', { user: 'u2', post: 'care', can: ['users', 'records', 'manage'] }]]); assert.match(card, /能用的是：普通用户、生成记录、管账号。/)
  // a long list of names is never handed to the model
  const many = Array.from({ length: 200 }, (_, i) => ({ id: `m${i}`, name: `用户${i}` })); await assert.rejects(run('note_member', { member: '不在', note: 'x' }, many), (e) => e.message.length < 200 && /list_members/.test(e.message))
  const s = site(); await actionOf('list_members').run({ search: '小', is: 'idle' }, s); assert.equal(s.log[0][1], `/admin/people?q=${encodeURIComponent('小')}&is=idle`)
})
await ok('a novice film: words and talk can be set though the document leaves them out while empty; its length needs no asking', async () => {
  const novice = { title: '海边', level: 'entry', ask: '海边日出', video_type: '', medium: '', style_id: '', model: '', duration_ms: 10000, aspect: '16:9', form: {}, chat: [], actors: [], scenes: [{ id: 'S01', title: '画面', place: { name: '', asset: '' } }], shots: [{ id: 'H1', start_ms: 0, end_ms: 10000, actors: [] }], lines: [], timeline: [] }
  const catalog = JSON.parse(fs.readFileSync(new URL('../../../server/data/catalog.json', import.meta.url), 'utf8'))
  const act = async (id, args, d = novice, o) => { const s = site(o); s.api = async (m, p, b) => (s.log.push([m, p, b]), p === '/catalog' ? { catalog } : p.endsWith('/models') ? { models: [{ id: 'm1', name: 'M1' }] } : { id: 'p1', seq: 4, version: 1, doc: d }); await actionOf(id).run({ movie: 'p1', ...args }, s); return [s.log.find(([m]) => m === 'PATCH')?.[2].patch, s.log.find(([m]) => m === 'OK')?.[1]] }
  const put = (changes, d) => act('change_movie', { changes }, d)
  assert.deepEqual(await put([{ path: 'words', value: ['impact.force.2'] }, { path: 'talk', value: { on: true, text: '走吧' } }, { path: 'duration_ms', value: 5000 }]), [{ words: ['impact.force.2'], talk: { on: true, text: '走吧' }, duration_ms: 5000 }, undefined])
  // what is not on its lists is said at once, with what there is; the way of showing goes with the look
  assert.deepEqual((await put([{ path: 'style_id', value: 'cel' }]))[0], { style_id: 'cel', medium: '2d' }); assert.deepEqual((await put([{ path: 'model', value: 'm1' }, { path: 'video_type', value: 'visit' }]))[0], { model: 'm1', video_type: 'visit' })
  for (const [path, value, why] of [['style_id', 'guoman', /no look "guoman".*guoman3d \(国漫 3D\)/], ['video_type', 'drama', /no kind of film.*film \(电影片段\)/], ['aspect', '4:3', /no shape.*9:16/], ['duration_ms', 90000, /1 to 45 seconds/], ['model', 'nope', /no model "nope".*m1/], ['words', ['nope.1'], /no phrases nope\.1/], ['medium', 'live', /set style_id/]]) await assert.rejects(put([{ path, value }]), why, path)
  for (const k of ['title', 'aspect', 'level', 'ask', 'scenes/S01/title']) await assert.rejects(put([{ path: k, remove: true }]), /can't be empty/, k)
  await assert.rejects(put([{ path: 'words', value: ['a'] }], { ...novice, level: '' }), /There's no "words"/)
  // the pictures it goes by: one person each, in order; their own are asked about, the site's are not, and what was there is replaced
  const pics = (args, d, o) => act('set_novice_pictures', args, d, o)
  const [own, card] = await pics({ people: ['ast_1', 'lib:actor-ahe'], place: 'lib:scene-dock' })
  assert.deepEqual([own.actors.map((x) => [x.id, x.name, x.looks[0].asset]), own.scenes[0].place], [[['C01', '人物 1', 'ast_1'], ['C02', '短发姑娘', 'lib:actor-ahe']], { name: '', asset: 'lib:scene-dock' }])
  assert.match(card, /这 1 张图会当作人物和环境的参考.*使用许可/)
  const had = { ...novice, actors: own.actors, scenes: own.scenes }
  assert.equal((await pics({ place: 'lib:scene-neon' }, had))[1], undefined)
  // one is taken off: the others keep what the story calls them, the card names the one that goes, and a new one takes the free number
  const three = (await pics({ people: ['ast_1', 'ast_2', 'ast_3'] }))[0].actors; assert.deepEqual(three.map((x) => x.name), ['人物 1', '人物 2', '人物 3'])
  const [left, said] = await act('set_novice_pictures', { people: ['ast_1', 'ast_3'] }, { ...novice, actors: three }); assert.deepEqual(left.actors.map((x) => [x.id, x.name]), [['C01', '人物 1'], ['C03', '人物 3']]); assert.match(said, /会从影片里删掉/)
  assert.deepEqual((await pics({ people: ['ast_1', 'ast_3', 'ast_4'] }, { ...novice, actors: left.actors }))[0].actors.map((x) => [x.id, x.name]), [['C01', '人物 1'], ['C03', '人物 3'], ['C02', '人物 2']])
  // those set aside for want of room stay aside, keep their names and numbers, and come back when one of them is asked for; the assistant is told only of those shown
  const talk = { ...novice, video_type: 'talk', actors: three.map((x, i) => ({ ...x, aside: i > 0 })) }; assert.deepEqual((await pics({ people: ['ast_9'] }, talk))[0].actors.map((x) => [x.id, x.name, !!x.aside]), [['C01', '人物 1', false], ['C02', '人物 2', true], ['C03', '人物 3', true]]); assert.deepEqual((await pics({ people: ['ast_3'] }, talk))[0].actors.map((x) => [x.name, !!x.aside]), [['人物 3', false], ['人物 2', true]])
  const [off, gone] = await pics({ people: [], place: '' }, had); assert.deepEqual([off.actors, off.scenes[0].place.asset], [[], '']); assert.match(gone, /会从影片里删掉/)
  await assert.rejects(pics({ people: ['ast_1'] }, novice, { allow: false })); await assert.rejects(pics({ people: ['x.png'] }), /asset id/); await assert.rejects(pics({ people: ['lib:a', 'lib:b', 'lib:c', 'lib:d'] }), /At most 3/); await assert.rejects(pics({ people: ['lib:a', 'lib:b', 'lib:c'] }, { ...novice, video_type: 'commerce' }), /At most 2/); await assert.rejects(pics({ people: ['lib:a', 'lib:b'] }, { ...novice, video_type: 'talk' }), /At most 1/); await assert.rejects(pics({ people: ['lib:actor-nobody'] }), /no picture lib:actor-nobody/); assert.equal((await pics({ people: ['lib:actor-suit'], place: 'lib:scene-dock' }))[1], undefined, 'the site’s own pictures need no asking'); await assert.rejects(pics({}), /Give people/); await assert.rejects(pics({ place: 'lib:a' }, { ...novice, level: 'plus' }), /not a 新手版 film/)
})
await ok('what a novice film chooses from is listed on its own', async () => {
  const s = site(), was = s.api; s.api = async (m, p, b) => (p === '/catalog' ? { catalog: { styles: [], mediums: [], easy: { faces: [{ img: 'actor-suit', name: '西装男士' }], places: [{ img: 'scene-dock', name: '雨夜码头' }], kinds: [{ id: 'film', name: '电影片段', aspect: '16:9' }], styles: [{ name: '2D 动画', medium: '2d', list: [{ id: 'cel', name: '赛璐璐', words: '线稿' }] }], words: [{ id: 'fight', name: '打斗', list: [{ id: 'fight.fist.1', name: '拳拳到肉', text: '打实' }] }] } } } : was(m, p, b))
  assert.deepEqual(await actionOf('list_looks').run({ part: 'novice' }, s), { kinds: [{ video_type: 'film', name: '电影片段', aspect: '16:9' }], looks: [{ style_id: 'cel', medium: '2d', name: '赛璐璐' }], words: [{ group: '打斗', list: [{ id: 'fight.fist.1', name: '拳拳到肉' }] }], people: [{ id: 'lib:actor-suit', name: '西装男士' }], places: [{ id: 'lib:scene-dock', name: '雨夜码头' }] })
})
await ok('the mini-program: one clip, one card with what it takes, filled in, priced and started the way its own page does; changing one keeps what was not named', async () => {
  const boot = {
    kinds: [{ id: 'film', name: '电影片段', sub: '一段戏', aspect: '16:9', most: 3, words: ['feel'] }, { id: 'commerce', name: '带货短片', sub: '卖东西', aspect: '9:16', most: 2, words: ['sell'] }, { id: 'talk', name: '口播视频', sub: '说话', aspect: '9:16', most: 1, words: ['feel'] }],
    styles: [{ name: '真人', list: [{ id: 'hollywood', name: '超写实真人' }] }, { name: '2D 动画', list: [{ id: 'cel', name: '赛璐璐' }] }],
    words: [{ id: 'feel', name: '感情戏', list: [{ id: 'f1', name: '目光停留' }, { id: 'f2', name: '释然' }] }, { id: 'sell', name: '带货', list: [{ id: 's1', name: '商品亮相' }] }],
    faces: [{ id: 'lib:actor-chef', name: '老板娘' }, { id: 'lib:actor-uncle', name: '和气大叔' }], places: [{ id: 'lib:scene-kitchen', name: '厨房台面' }]
  }
  const sheet = { title: '狐狸', kind: 'film', kind_name: '电影片段', style: 'cel', style_name: '赛璐璐', text: '一只狐狸', words: ['f1'], word_names: ['目光停留'], talk: { on: true, text: '狐狸：走吧。' }, lines: ['狐狸：走吧。'], goods: null, people: [{ id: 'ast_9', name: '人物 1' }], place: { id: 'lib:scene-kitchen', name: '厨房台面' }, aspect: '1:1', secs: 20 }
  const film = { id: 'prj_1', title: '小狐狸', sheet, take: { job: 'job_9', state: 'fail', error: '内容没有通过审核，改一改再试。', model: 'm1', model_name: 'V1', sheet }, takes: [{ state: 'fail' }] }
  const run = async (id, args, { allow = true, over = {}, cost = {} } = {}) => {
    const s = site({ allow })
    let nth = 0
    s.fileAt = () => new URL(import.meta.url).pathname
    s.mayRead = (f) => f.startsWith('0123456789abcdef/')
    s.api = async (m, p, b) => {
      s.log.push([m, p, b])
      if (p === '/mini/boot') return boot
      if (p === '/mini/films') return { list: [{ id: 'prj_1', title: '狐狸', kind_name: '电影片段', secs: 15, state: 'fail' }] }
      if (p === '/mini/films/prj_1') return { ...film, ...over }
      if (p.startsWith('/mini/pic?')) return b.destroy(), { id: `ast_${++nth}`, film: 'prj_7', state: 'ok' }
      if (p === '/mini/cost') return { models: [{ id: 'm1', name: 'V1', why: '' }, { id: 'm2', name: 'V2', why: '带不了图' }, { id: 'm3', name: 'V3', why: '' }] }
      if (p === '/mini/price') return { film: b.film || 'prj_2', title: b.title || '小猫', quote: 'quo_1', points: 8, balance: 492, secs: b.secs, tier: '480p', tier_name: '标清', aspect: b.aspect, kind_name: '电影片段', style_name: '赛璐璐', model: 'm1', model_name: 'V1', pics: [...(b.goods ? [{ name: '商品' }] : []), ...b.people, ...(b.place ? [{ name: '环境' }] : [])], unsure: null, ...cost }
      if (p === '/mini/shoot') return { film: 'prj_2', job: 'job_1' }
      throw new Error(p)
    }
    const v = await doAction(id, args, s, { member: true, mini: true }).catch((e) => ({ error: e.message }))
    return [v, s.log.find(([m, p]) => m === 'POST' && p === '/mini/price')?.[2], s.log.find(([m]) => m === 'OK')?.[1], s.log.some(([, p]) => p === '/mini/shoot')]
  }
  const cat = { kind: '电影片段', story: '小猫追蝴蝶', style: '赛璐璐' }
  assert.deepEqual((await run('clip_choices', {}))[0], { kinds: [{ kind: '电影片段', for: '一段戏', shape: '16:9', people: 3, phrases: '感情戏' }, { kind: '带货短片', for: '卖东西', shape: '9:16', people: 2, phrases: '带货' }, { kind: '口播视频', for: '说话', shape: '9:16', people: 1, phrases: '感情戏' }], styles: '超写实真人、赛璐璐', phrases: { 感情戏: '目光停留、释然', 带货: '商品亮相' }, people: '老板娘、和气大叔', places: '厨房台面' })
  const [v, b, card] = await run('make_clip', { ...cat, seconds: 12, phrases: ['释然'], lines: ['小猫：喵。', '蝴蝶：再见。'] })
  assert.deepEqual([v.handOver, b], [[{ url: '/api/jobs/job_1', name: '小猫', kind: 'job' }], { film: '', from: '', kind: 'film', style: 'cel', text: '小猫追蝴蝶', title: '', words: ['f2'], talk: { on: true, text: '小猫：喵。\n蝴蝶：再见。' }, secs: 15, aspect: '16:9', model: '', tier: '', goods: '', people: [], place: '' }])
  assert.equal(card, '《小猫》，电影片段，赛璐璐，15 秒，横屏，标清，用 V1 拍。\n画面：小猫追蝴蝶（2 句台词）\n消耗 8 积分（还有 492 积分）。没拍成会退回。')
  assert.equal((await run('make_clip', cat, { allow: false }))[3], false)
  // pictures: the library's by name, theirs as attached; each kind of clip takes only so many people, and only one of them sells something
  const [, sell, said] = await run('make_clip', { ...cat, kind: '带货短片', goods: '0123456789abcdef/杯子.jpg', people: ['老板娘', '0123456789abcdef/我.jpg'], place: '厨房台面' })
  assert.deepEqual([sell.goods, sell.people, sell.place, sell.film, sell.aspect], ['ast_2', [{ id: 'lib:actor-chef', name: '老板娘' }, { id: 'ast_1', name: '人物 1' }], 'lib:scene-kitchen', 'prj_7', '9:16'])
  assert.match(said, /（照着商品、老板娘、人物 1（你的图）、厨房台面的图拍）\n你给的图里有真人的话，点“确认开拍”表示/)
  assert.equal((await run('make_clip', { ...cat, goods: '0123456789abcdef/杯子.jpg' }))[1].goods, '')
  assert.match((await run('make_clip', { ...cat, kind: '口播视频', people: ['老板娘', '和气大叔'] }))[0].error, /At most 1 people in 口播视频/)
  // too few points: the card says what would fit, that one can be asked for, and a no is told apart from a change of mind
  const poor = { points: 34, balance: 20, secs: 10, tier: '720p', tier_name: '高清', fit: { secs: 5, model: 'm3', model_name: 'V3', tier: '480p', tier_name: '标清', points: 8 } }
  const [no, , short] = await run('make_clip', cat, { allow: false, cost: poor })
  assert.match(short, /消耗 34 积分（还有 20 积分）。改成 V3、5 秒、标清，只要 8 积分。/)
  assert.match(no.error, /^The person chose Don't allow: this clip costs 34 积分 and they have 20\. V3、5 秒、标清 would cost 8\.$/)
  // no button to press yet: the sentence about whose picture it is waits for the ticket that has one
  assert.ok(!(await run('make_clip', { ...cat, people: ['0123456789abcdef/猫.jpg'] }, { cost: poor }))[2].includes('图里有真人'))
  assert.deepEqual((await run('make_clip', { ...cat, seconds: 5, quality: '标清', shape: '1:1', model: 'V3' }))[1].model, 'm3'); assert.match((await run('make_clip', { ...cat, model: 'V2' }))[0].error, /V2 can't make this one: 带不了图/)
  assert.match((await run('make_clip', { ...cat, people: ['/etc/passwd'] }))[0].error, /Only a picture they attached/)
  for (const [x, why] of [[{ style: '没有的' }, /There's no style called/], [{ kind: '短剧' }, /There's no kind called/], [{ phrases: ['商品亮相'] }, /There's no phrase called/]]) assert.match((await run('make_clip', { ...cat, ...x }))[0].error, why); assert.match((await run('make_clip', { story: '小猫' }))[0].error, /needs kind, style and story/)
  // again: everything as it was filled in that time, but for what is named
  const [, again] = await run('make_clip', { movie: 'prj_1', style: '超写实真人' })
  assert.deepEqual(again, { film: 'prj_1', from: 'prj_1', kind: 'film', style: 'hollywood', text: '一只狐狸', title: '小狐狸', words: ['f1'], talk: sheet.talk, secs: 20, aspect: '1:1', model: 'm1', tier: '', goods: '', people: [{ id: 'ast_9', name: '人物 1' }], place: 'lib:scene-kitchen' })
  const [, bare] = await run('make_clip', { movie: 'prj_1', story: '一碗牛肉面', people: [], place: 'none', lines: [], phrases: [] }); assert.deepEqual([bare.title, bare.people, bare.place, bare.talk, bare.words], ['', [], '', { on: false, text: '' }, []])
  assert.equal((await run('make_clip', { movie: 'prj_1', kind: '口播视频' }))[1].aspect, '9:16'); assert.equal((await run('make_clip', { movie: 'prj_1', kind: '电影片段', story: '一只猫' }))[1].aspect, '1:1', 'the same kind said again changes nothing')
  // who is in it already is known by name: one can stay, go, or be joined by another; a new picture keeps the name its file came with
  const two = { ...sheet, people: [{ id: 'ast_8', name: '人物 1' }, { id: 'ast_9', name: '人物 2' }], place: { id: 'ast_7', name: '环境' } }, over = { sheet: two, take: { ...film.take, sheet: two } }, cast = async (people, more = {}) => (await run('make_clip', { movie: 'prj_1', people, ...more }, { over }))[1].people.map((x) => `${x.id} ${x.name}`)
  assert.deepEqual(await cast(['人物 2']), ['ast_9 人物 2']); assert.deepEqual(await cast(['人物 1', '人物 2', '老板娘']), ['ast_8 人物 1', 'ast_9 人物 2', 'lib:actor-chef 老板娘']); assert.deepEqual(await cast(['人物 2', '0123456789abcdef/a1b2.jpg']), ['ast_9 人物 2', 'ast_1 人物 1']); assert.deepEqual(await cast(['0123456789abcdef/人物 3.jpg', '人物 1']), ['ast_1 人物 3', 'ast_8 人物 1'])
  assert.equal((await run('make_clip', { movie: 'prj_1', place: '环境' }, { over }))[1].place, 'ast_7')
  // a picture handed over from the create page keeps the name it had there, even when the library has someone of that name; the card says it is theirs
  const [, own2, told2] = await run('make_clip', { ...cat, story: '老板娘推开门', people: ['0123456789abcdef/老板娘.jpg', '0123456789abcdef/IMG_2024.jpg'] }); assert.deepEqual(own2.people, [{ id: 'ast_1', name: '老板娘' }, { id: 'ast_2', name: '人物 1' }]); assert.match(told2, /照着老板娘（你的图）、人物 1（你的图）的图拍/)
  // what was swapped, and lines that will not fit, are on the card here as on the page's ticket; the assistant hears of them too
  const [heard, , card2] = await run('make_clip', { ...cat, lines: ['小猫：喵喵喵。'] }, { cost: { note: 'V2 最长 30 秒，这次用 V1 拍。', long: '这些话大约要说 20 秒，视频只有 5 秒' } }); assert.match(card2, /用 V1 拍。V2 最长 30 秒，这次用 V1 拍。\n画面：小猫追蝴蝶（1 句台词，这些话大约要说 20 秒，视频只有 5 秒，说不完）/); assert.match(heard.told_them, /V2 最长 30 秒.*20 秒/)
  // made again without a word about quality or name: the quality of last time, the name in full
  const long = { title: '一只海鸥飞过礁石的那个很长很长的清晨日出', sheet, take: { ...film.take, tier: '1080p' } }; assert.deepEqual((await run('make_clip', { movie: 'prj_1', seconds: 5 }, { over: long })).slice(1, 2).map((x) => [x.tier, x.title]), [['1080p', long.title]]); assert.equal((await run('make_clip', { movie: 'prj_1', quality: '标清' }, { over: long }))[1].tier, '480p')
  const [shown] = await run('show_clip', {}); assert.match(shown.state, /not made: 内容没有通过审核，改一改再试。/); assert.deepEqual([shown.style, shown.lines, shown.people, shown.model], ['赛璐璐', ['狐狸：走吧。'], '人物 1', 'V1'])
  assert.equal((await run('show_clip', { movie: 'prj_1' }, { over: { take: { ...film.take, state: 'done' } } }))[0].handOver[0].url, '/api/jobs/job_9')
  // nothing of the website's own can be reached from here
  for (const x of ['plan_movie_shots', 'open_page', 'draw_movie_pictures', 'make_movie_video']) assert.match((await run(x, {}))[0].error, /There's no action called/)
})
await ok('which models people can use: only what changes is sent, so nobody else’s change is undone', async () => {
  const relay = { on: true, url: 'https://r', has_key: true, public: 'https://me', videos: ['v1', 'v2', 'v3'], images: ['p1'], off: ['v4', 'p2'], text: 't1', tts: '', voices: [], models: [...['v1', 'v2', 'v3', 'v4', 'v5'].map((id) => ({ id, name: id.toUpperCase(), kind: 'video', cost: '5 秒 8 积分' })), { id: 'p1', name: 'P1', kind: 'image' }, { id: 'p2', name: 'P2', kind: 'image' }, { id: 't1', name: 'T1', kind: 'text' }] }
  const pick = async (args) => { const s = site(); s.api = async (m, p, b) => (s.log.push([m, p, b]), relay); await actionOf('pick_models').run(args, s); return [s.log.find(([m]) => m === 'PUT')[2], s.log.find(([m]) => m === 'OK')[2]] }
  const put = async (args, want, card) => { const [b, c] = await pick(args); assert.deepEqual(b, want, JSON.stringify(args)); if (card) assert.deepEqual(c, card) }
  await put({ hide: ['v2'] }, { hide: ['v2'] })
  await put({ show: 'v4' }, { show: ['v4'] })
  await put({ first: 'v3' }, { first: ['v3'] })
  await put({ hide: ['v1'], first: 'v3', show: ['p2'] }, { hide: ['v1'], show: ['p2'], first: ['v3'] })
  await put({ video: ['v4', 'v1'] }, { hide: ['v2', 'v3', 'v5'], show: ['v1', 'v4'], videos: ['v4', 'v1'] })
  // a hidden one made the default is brought back, and the card says so
  await put({ first: 'v4' }, { show: ['v4'], first: ['v4'] }, { 重新打开: 'V4', 默认先用: 'V4' })
  await put({ text: '', voices: ['阿沉'] }, { text: '', voices: ['阿沉'] })
  for (const x of [{ first: 'v1', hide: ['v1'] }, { first: 'v3', video: ['v1'] }]) await assert.rejects(pick(x), /Which is it/)
  await assert.rejects(pick({ hide: ['t1'] }), /Not a video or picture model/)
  await assert.rejects(pick({}), /Say what to change/)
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
await ok('the card says what it takes: one number, with what they have', async () => {
  const c = site()
  await doAction('make_movie_video', ARGS.make_movie_video, c)
  const said = c.log.find(([m]) => m === 'OK')[1]
  assert.ok(said.endsWith('消耗 7 积分（还有 100 积分）。没做成的会退回。'), said)
  // the resolution they chose is gone: the card says which one the price is for
  const d = site(), was = d.api
  d.api = async (m, p, b) => ({ ...(await was(m, p, b)), ...(p === '/quotes' ? { moved: 'V1 现在没有 480p，这是按 1080p 报的价。' } : {}) })
  await doAction('make_movie_video', ARGS.make_movie_video, d)
  assert.match(d.log.find(([m]) => m === 'OK')[1], /^V1 现在没有 480p，这是按 1080p 报的价。.*消耗 7 积分/)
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
  await assert.rejects(doAction('delete_member', { member: '没有' }, c), /The people here: admin, 小林/)
  assert.deepEqual(changes(c.log), [])
  assert.equal(actionOf('constructor'), null)
  assert.throws(() => listArea('constructor'), /no area/)
})
await ok('picking one kind of model keeps the others', async () => {
  const c = site()
  await doAction('pick_models', { video: ['v2'] }, c)
  const put = c.log.find((l) => l[0] === 'PUT')[2]
  assert.deepEqual(put, { hide: ['v1'], show: ['v2'], videos: ['v2'] })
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
  const d = { ...doc, duration_ms: 9000, props: [{ id: 'P1', owner: 'C01' }], actors: [{ id: 'C01', name: '林川', photo: 'a1', consent: false }, { id: 'C02', name: '小秋', fx_source: 'C01' }], scenes: [{ id: 'S01', title: '码头', start_ms: 0, end_ms: 5000 }, { id: 'S02', title: '船上', start_ms: 5000, end_ms: 9000 }], shots: [{ id: 'A', action: '走', scene_id: 'S01', actors: ['C01', 'C02'], picks: [{ id: 'hit', by: 'C01', to: 'C02' }], start_ms: 0, end_ms: 2000 }, { id: 'B', scene_id: 'S01', start_ms: 2000, end_ms: 5000 }, { id: 'C', scene_id: 'S02', start_ms: 5000, end_ms: 9000 }], lines: [{ id: 'L1', text: '走吧', actor_id: 'C01', start_ms: 100, end_ms: 900 }, { id: 'L2', text: '到了', actor_id: 'C02', start_ms: 6000, end_ms: 7000 }] }
  const noActor = applyChanges(d, [{ path: 'actors/C01', remove: true }])
  assert.deepEqual([noActor.shots[0].actors, noActor.lines.map((l) => l.id), noActor.props], [['C02'], ['L2'], []])
  assert.deepEqual([noActor.shots[0].picks, noActor.actors.map((a) => a.fx_source)], [[{ id: 'hit', by: '', to: 'C02' }], ['']], 'a move or an effect no longer names someone who is gone')
  const noScene = applyChanges(d, [{ path: 'scenes/S01', remove: true }])
  assert.deepEqual([noScene.scenes, noScene.shots, noScene.lines].map((l) => l.map((x) => [x.id, x.start_ms, x.end_ms])), [[['S02', 0, 4000]], [['C', 0, 4000]], [['L2', 1000, 2000]]])
  const noShot = applyChanges(d, [{ path: 'shots/A', remove: true }])
  assert.deepEqual([noShot.scenes, noShot.shots].map((l) => l.map((x) => [x.id, x.start_ms, x.end_ms])), [[['S01', 0, 3000], ['S02', 3000, 7000]], [['B', 0, 3000], ['C', 3000, 7000]]])
  assert.deepEqual(noShot.lines.map((l) => [l.id, l.start_ms]), [['L1', 100], ['L2', 4000]], 'later lines move up with their shots')
  // lengths: the later ones move, a line stays in its own shot and comes forward only when it no longer fits; an opening
  // that went on from the shot before goes on from the new one, one written by hand stays
  const k = { ...d, shots: [{ ...d.shots[0], state_out: '扶栏' }, { ...d.shots[1], state_in: '扶栏', state_out: '低头' }, { ...d.shots[2], state_in: '低头' }], lines: [{ id: 'L1', text: '走吧', start_ms: 100, end_ms: 900 }, { id: 'L2', text: '好', start_ms: 3500, end_ms: 4500 }, { id: 'L3', text: '嗯', start_ms: 6000, end_ms: 7000 }] }
  const at = (p) => [p.shots, p.scenes, p.lines].map((l) => (l || []).map((x) => `${x.id} ${x.start_ms}-${x.end_ms}`).join(', '))
  assert.deepEqual(at(applyChanges(k, [{ path: 'shots/B/end_ms', value: 4000 }])), ['A 0-2000, B 2000-4000, C 4000-8000', 'S01 0-4000, S02 4000-8000', 'L1 100-900, L2 3000-4000, L3 5000-6000'])
  assert.deepEqual(at(applyChanges(k, [{ path: 'scenes/S01/end_ms', value: 10000 }])), ['A 0-4000, B 4000-10000, C 10000-14000', 'S01 0-10000, S02 10000-14000', 'L1 100-900, L2 5500-6500, L3 11000-12000'])
  assert.deepEqual(at(applyChanges(k, [{ path: 'shots/A/end_ms', value: 3000 }, { path: 'lines/L3/start_ms', value: 8000 }, { path: 'lines/L3/end_ms', value: 9000 }]))[2], 'L1 100-900, L2 4500-5500, L3 8000-9000')
  assert.deepEqual(applyChanges(k, [{ path: 'shots/B', remove: true }]).shots.map((s) => [s.id, s.state_in]), [['A', undefined], ['C', '扶栏']])
  assert.deepEqual(applyChanges(k, [{ path: 'shots/A/state_out', value: '松开手' }]).shots.map((s) => s.state_in), [undefined, '松开手', '低头'])
  assert.deepEqual(applyChanges({ ...k, shots: k.shots.map((s) => (s.id === 'C' ? { ...s, state_in: '抬头' } : s)) }, [{ path: 'shots/B', remove: true }]).shots[1].state_in, '抬头')
  assert.deepEqual(Object.keys(applyChanges(k, [{ path: 'shots/A/action', value: '跑' }])), ['shots'])
  const added = applyChanges(k, [{ path: 'shots', add: { title: '补一镜', scene_id: 'S01', action: '回头' } }]); assert.deepEqual(added.shots.map((s) => s.title || s.id), ['A', 'B', '补一镜', 'C']); assert.equal(added.shots[3].start_ms, 8000)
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
// a website that answers some things its own way: more(method, path, body) → an answer, or undefined for the usual one
const told = (more, o) => {
  const c = site(o)
  const usual = c.api
  c.api = async (m, p, b) => {
    const v = await usual(m, p, b)
    const mine = more(m, p, b)
    if (mine instanceof Error) throw mine
    return mine === undefined ? v : mine
  }
  c.cards = () => c.log.filter((l) => l[0] === 'OK').map((l) => l[1])
  c.sent = (p) => c.log.filter((l) => l[0] === 'POST' && l[1] === p).map((l) => l[2])
  return c
}
const no = (status, code, more = {}) => Object.assign(new Error(`答复 ${code}`), { status, code, ...more })
const quote = { id: 'q1', points: 2, balance: 100, model: 'P1', count: 2 }
await ok('pictures whose last order may have been charged: left out and said so, drawn only once the person has looked', async () => {
  const held = [{ title: '镜头 02 分镜图', error: '说不准' }]
  const site1 = () => told((m, p, b) => (p === '/quotes' ? { ...quote, held: b.again ? [] : held, count: b.again ? 3 : 2 } : undefined))
  const targets = ['a', 'b', 'c'].map((x) => ({ type: 'still', shot_id: x }))
  const c = site1()
  const v = await doAction('draw_movie_pictures', { movie: 'p1', targets }, c)
  assert.match(c.cards()[0], /另外 1 张上次说不准扣没扣积分，这次先不画。画 2 张图/)
  assert.deepEqual([v.leftOut, c.sent('/jobs').length], [['镜头 02 分镜图'], 1])
  const c2 = site1()
  const v2 = await doAction('draw_movie_pictures', { movie: 'p1', targets, again: true }, c2)
  assert.match(c2.cards()[0], /其中 1 张上次说不准扣没扣积分。点允许，表示你已经到模型服务后台核对过，照样做。画 3 张图/)
  assert.deepEqual([c2.sent('/quotes').map((b) => b.again === true), c2.cards().length, v2.leftOut], [[false, true], 1, undefined])
  // all of them: asked at once; refused, nothing is ordered
  for (const allow of [true, false]) {
    const c3 = told((m, p, b) => (p === '/quotes' ? (b.again ? { ...quote, held: [], count: 1 } : no(409, 'unsure', { held })) : undefined), { allow })
    const go = doAction('draw_movie_pictures', { movie: 'p1', targets: targets.slice(0, 1) }, c3)
    if (allow) await go
    else await assert.rejects(go, /Don't allow/)
    assert.match(c3.cards()[0], /其中 1 张上次说不准/)
    assert.equal(c3.sent('/jobs').length, allow ? 1 : 0)
  }
  // a film: said on the card; anything else that is wrong with a quote is still an error
  const c4 = told((m, p) => (p === '/quotes' ? { ...quote, ms: 9000, segments: [{}], unsure: '模型服务没有给出结果。' } : undefined))
  await doAction('make_movie_video', { movie: 'p1', model: 'v1' }, c4)
  assert.match(c4.cards()[0], /^上一次：模型服务没有给出结果。点允许，表示你已经/)
  await assert.rejects(doAction('make_movie_video', { movie: 'p1', model: 'v1' }, told((m, p) => (p === '/quotes' ? no(422, 'blocked') : undefined))), /blocked/)
})
await ok('lines whose last order may have been charged are left out; a changed line is spoken again; a doubtful answer stops the rest', async () => {
  const lines = ['L1', 'L2', 'L3', 'L4'].map((id) => ({ id, text: id, audio: '', actor_id: 'C01' }))
  Object.assign(lines[2], { audio: 'x', audio_for: 'old' })
  Object.assign(lines[3], { audio: 'x', audio_for: 'k4' })
  const now = { lines: [{ id: 'L1', key: 'k1', doubt: null }, { id: 'L2', key: 'k2', doubt: '说不准' }, { id: 'L3', key: 'k3', doubt: null }, { id: 'L4', key: 'k4', doubt: null }] }
  const film = (speak = () => undefined) => told((m, p, b) => (p === '/projects/p1' ? { id: 'p1', seq: 4, doc: { ...doc, lines } } : p === '/projects/p1/derived' ? now : p.endsWith('/speak') ? speak(p, b) : undefined))
  const spoken = (c) => c.log.filter((l) => /speak$/.test(l[1])).map((l) => [l[1].split('/')[2], l[2].again === true, l[2].missing === true])
  const c = film()
  const v = await doAction('dub_movie_lines', { movie: 'p1' }, c)
  assert.deepEqual(spoken(c), [['L1', false, true], ['L3', false, true]])
  assert.match(c.cards()[0], /^另外 1 句上次说不准扣没扣积分，这次先不配。给 2 句台词配音，消耗 2 积分/)
  assert.ok(v.at(-1).line === 'L2' && /look at the relay/.test(v.at(-1).leftOut))
  const c2 = film()
  await doAction('dub_movie_lines', { movie: 'p1', again: true }, c2)
  assert.deepEqual(spoken(c2).map((x) => x[0] + x[1]), ['L1true', 'L2true', 'L3true'])
  assert.match(c2.cards()[0], /^其中 1 句上次说不准扣没扣积分。点允许，表示你已经/)
  const c3 = film()
  await doAction('dub_movie_lines', { movie: 'p1', lines: ['L2'] }, c3)
  assert.deepEqual([spoken(c3), c3.cards().length], [[['L2', true, false]], 1])
  assert.ok(!/自己录的/.test(c3.cards()[0]))
  // a member can't look at the relay: the card speaks of the administrator
  const c5 = Object.assign(film(), { member: true })
  await doAction('dub_movie_lines', { movie: 'p1', lines: ['L2'] }, c5, { member: true })
  assert.match(c5.cards()[0], /点允许，表示管理员已经到模型服务后台核对过/)
  // a recording of their own is only replaced when that line is named, and the card says so
  const mine = lines.map((l) => (l.id === 'L4' ? { ...l, original_voice: true, audio_for: '' } : l))
  const rec = () => told((m, p) => (p === '/projects/p1' ? { id: 'p1', seq: 4, doc: { ...doc, lines: mine } } : p === '/projects/p1/derived' ? now : undefined))
  const c6 = rec()
  await doAction('dub_movie_lines', { movie: 'p1' }, c6)
  assert.deepEqual([spoken(c6).map((x) => x[0]), /自己录的/.test(c6.cards()[0])], [['L1', 'L3'], false])
  const c7 = rec()
  await doAction('dub_movie_lines', { movie: 'p1', lines: ['L4', 'L1'] }, c7)
  assert.match(c7.cards()[0], /给 2 句台词配音.*其中 1 句现在用的是自己录的声音，配好会换上去/)
  assert.match(c3.cards()[0], /^其中 1 句上次说不准/)
  const c4 = film(() => no(422, 'unsure'))
  await assert.rejects(doAction('dub_movie_lines', { movie: 'p1' }, c4), /unsure/)
  assert.equal(spoken(c4).length, 1, 'the next one was not tried')
})
await ok('a sound whose last order may have been charged is asked about once more; living pictures: the price on the card is the price agreed', async () => {
  const c = told((m, p, b) => (p.endsWith('/sound') ? (b.again ? { id: 'ast_9', meta: { ms: 5000 } } : no(409, 'unsure')) : undefined))
  assert.deepEqual(await doAction('make_movie_sound', { movie: 'p1', kind: 'fx', text: '雨声' }, c), { asset: 'ast_9', seconds: 5 })
  assert.ok(c.cards().length === 2 && /核对过/.test(c.cards()[1]))
  await assert.rejects(doAction('make_movie_sound', { movie: 'p1', kind: 'fx', text: '雨声' }, told((m, p) => (p.endsWith('/sound') ? no(409, 'busy') : undefined))), /busy/)
  const live = { items: [{ name: 'a', st: 'failed' }, { name: 'b', st: 'failed', unsure: true }, { name: 'c', v: 2, st: 'failed' }], todo: { wall: 1, all: 1 }, failed: [], tiers: [{ id: '720p', each: 6.6 }], each: 5, model: 'V1' }
  const l = told((m, p) => (p === '/live' ? live : undefined))
  await doAction('make_live_pictures', { which: 'failed', tier: '720p' }, l)
  assert.match(l.cards()[0], /做 2 段短片，每段约 6.6 积分，共约 13.2 积分/)
  assert.deepEqual(l.sent('/live'), [{ which: 'failed', tier: '720p', each: 6.6 }])
  const l2 = told((m, p) => (p === '/live' ? live : undefined))
  await doAction('make_live_pictures', { names: ['a', 'b'] }, l2)
  assert.match(l2.cards()[0], /^其中 1 张上一次可能已经扣了积分，请先到模型服务后台核对。用 V1 做 2 段/)
})
console.log(`${n} checks passed`)
