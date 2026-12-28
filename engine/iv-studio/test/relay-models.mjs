// What the relay's models take, across Create, Anime, the writer and the checker: names after an @, characters in words
// where no picture goes along, lengths and qualities that move with the model and come back, and a retry of an old length.
// Run: node test/relay-models.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-models-'))
process.env.IV_STUDIO_FAL_QUEUE = 'http://127.0.0.1:9/queue'
const { handleOf } = await import('../src/service/cast.js')
const { mentionsIn, planSeedance, seedanceMentions } = await import('../src/service/seedance.js')
const { planHappyWan } = await import('../src/service/happywan.js')
const { klingRoom, planKling } = await import('../src/service/kling.js')
const { seedanceSystem } = await import('../src/service/seedwriter.js')
const { lintSeedance, wordCount } = await import('../src/service/seedlint.js')
const { fitLength, fitTier, priceAt } = await import('../src/service/videoedits.js')
const { filmPicturePoints, picturePoints } = await import('../src/service/imagerefs.js')
const { retryRequest, Studio } = await import('../src/service/studio.js')
let n = 0
const ok = (what) => (n++, console.log(`ok  ${what}`))

const people = [
  { handle: 'Tess', kind: 'character', id: 'tess', name: 'Tess Marlow', picture: '/p/tess.png', description: 'Tess: a woman in her thirties; auburn hair.' },
  { handle: '阿木', kind: 'character', id: 'amu', name: '阿木', picture: '/p/amu.png', description: '阿木: 二十岁的男生; 寸头.' },
  { handle: '阿木头', kind: 'character', id: 'amutou', name: '阿木头', picture: null, description: '' },
  { handle: 'BusStop', kind: 'place', id: 'bus', name: 'Bus Stop', picture: '/p/bus.png', description: 'a wet shelter' }
]
{
  assert.equal(handleOf('Tess Marlow', 'character'), 'Tess')
  assert.equal(handleOf('Bus Stop', 'place'), 'BusStop')
  assert.equal(handleOf('阿木', 'character'), '阿木')
  assert.equal(handleOf('雨夜 站台', 'place'), '雨夜站台')
  assert.equal(handleOf('  小红 (主角)', 'character'), '小红')
  assert.equal(handleOf("O'Brien", 'character'), 'OBrien')
  assert.equal(handleOf('123', 'place'), '')
  ok('a name in any script can be mentioned')
}
{
  const named = (t) => mentionsIn(t, people).map((x) => [x.text, x.member?.id || null])
  assert.deepEqual(named('@阿木走进来，@Tess在等他'), [['阿木', 'amu'], ['Tess', 'tess']])
  assert.deepEqual(named('@阿木头挥手'), [['阿木头', 'amutou']], 'the longest name wins')
  assert.deepEqual(named('@阿木@Tess@阿木'), [['阿木', 'amu'], ['Tess', 'tess']], 'side by side')
  assert.deepEqual(named('mail a@Tess.com, @image1 and @audio_2'), [])
  assert.deepEqual(named('@Tessa waves'), [['Tessa', null]], 'another name isn’t hers')
  assert.deepEqual(named('@小明走了'), [['小明走了', null]])
  // a long name next to a short one it starts with, one of them the lead
  const mixed = seedanceMentions({ prompt: '@阿木头看着@阿木，@阿木头笑了', mode: 'text', media: [], character: 'amu' }, people).request.prompt
  assert.equal(mixed, '阿木头看着{char}，阿木头笑了')
  ok('who an @ means, with and without spaces')
}
{
  const { request, notes } = seedanceMentions({ prompt: '@阿木走进来，@Tess 在 @BusStop 等他', mode: 'text', media: [], character: 'none' }, people)
  assert.deepEqual(request.media.map((m) => m.file), ['/p/amu.png', '/p/tess.png', '/p/bus.png'], 'in the order they are named')
  assert.equal(request.mode, 'reference')
  assert.match(request.prompt, /阿木走进来，Tess 在 Bus Stop 等他$/)
  assert.ok(!request.prompt.includes('@阿木') && !request.prompt.includes('@Tess'))
  assert.deepEqual(notes, [])
  // each role line names the picture that is really there
  const lines = [...request.prompt.matchAll(/@image(\d) (?:defines (Tess|阿木)'s face|是(Tess|阿木)的长相)/g)]
  assert.equal(lines.length, 2, request.prompt)
  for (const [, k, en, zh] of lines) assert.equal(request.media[k - 1].file, (en || zh) === 'Tess' ? '/p/tess.png' : '/p/amu.png')
  ok('a mention brings its picture and a line saying whose it is')
}
{
  const kling = { room: klingRoom({ picture: 0 }), name: 'Kling 4.5' }
  const { request, notes } = seedanceMentions({ prompt: '@Tess walks to @BusStop, @阿木头 follows', mode: 'text', media: [], character: 'none' }, people, kling)
  assert.deepEqual(request.media, [])
  assert.equal(request.mode, 'text')
  assert.match(request.prompt, /^Tess: a woman in her thirties; auburn hair\.\nBus Stop: a wet shelter\n\nTess walks to Bus Stop, 阿木头 follows$/m)
  assert.equal(notes.length, 2, 'said for the two whose pictures stay behind')
  assert.ok(notes.every((x) => x.level === 'warning' && /不收参考图/.test(x.message) && /文字描述/.test(x.message)))
  assert.equal(planKling({ ...request, engine: 'kling45' }, [], { most: { picture: 0 } }).route, 'text')
  const same = seedanceMentions({ prompt: '@Tess waves', mode: 'text', media: [], character: 'tess' }, people, kling)
  assert.equal(same.request.prompt, '{char} waves')
  const gone = seedanceMentions({ prompt: '@Nobody waves', mode: 'text', media: [], character: 'none' }, people, kling)
  assert.ok(gone.notes[0].level === 'error' && /Nobody/.test(gone.notes[0].message))
  ok('Kling without references: names and looks in words, never blocked')
}
{
  const frames = seedanceMentions({ prompt: '@Tess turns', mode: 'frames', media: [{ kind: 'picture', file: '/a.png' }], character: 'none' }, people)
  assert.equal(frames.request.media.length, 1)
  assert.match(frames.notes[0].message, /首尾帧/)
  ok('first and last frame: nobody’s picture is added')
}
{
  const cast = [{ id: 'tess', name: 'Tess Marlow', about: 'a woman in her thirties', look: 'auburn hair', pictures: [] }]
  const base = { prompt: '{char}走进来', character: 'tess', mode: 'text', seconds: 5, aspect: '16:9' }
  for (const [plan, name] of [[planSeedance, 'Seedance'], [planHappyWan, 'HappyWan']]) {
    const p = plan(base, cast, {})
    assert.ok(p.notes[0].includes('还没有图片') && p.notes[0].includes(name) && !/[a-z]{4} [a-z]{3}/.test(p.notes[0].replace('Tess Marlow', '')), p.notes[0])
  }
  const k = planKling({ ...base, voiceLine: '/v.wav' }, [{ ...cast[0] }], { face: '/p/tess.png', most: { picture: 0 } })
  assert.equal(k.refs.pictures.length, 0)
  assert.ok(k.notes.every((x) => /[\u4e00-\u9fff]/.test(x)))
  assert.ok(k.request.prompt.includes('auburn hair'))
  ok('what a plan says is in Chinese, and the look goes along in words')
}
{
  const who = { name: 'Tess Marlow' }
  const words = 'Tess: a woman in her thirties; auburn hair.'
  const none = seedanceSystem({ target: 'kling45', character: who, looks: words, labels: [] })
  assert.ok(none.includes(words) && !none.includes('Their face comes from their reference'))
  const seen = seedanceSystem({ target: 'happywan', character: who, looks: words, labels: [{ tag: '@image1', kind: 'picture', what: 'Tess\'s face (a portrait of them)' }] })
  assert.ok(seen.includes('Their face comes from their reference') && !seen.includes(words))
  assert.ok(!seedanceSystem({ target: 'happywan', mode: 'frames', character: who, looks: words, labels: [] }).includes(words), 'the first frame shows them')
  ok('the writer knows the look when no picture goes along')
}
{
  assert.equal(wordCount('a cat walks in the rain'), 6)
  assert.equal(wordCount('一只猫在雨里走'), 3)
  assert.equal(wordCount('Tess 走进咖啡馆，坐下'), 4)
  const long = '一只橘猫在雨夜的老街上慢慢走，镜头低低地跟在它身后，路灯的倒影在水洼里晃，只有雨声和远处的车声。'
  assert.deepEqual(lintSeedance(long, { model: 'happywan' }), [])
  assert.equal(lintSeedance('一只猫', { model: 'happywan' })[0].code, 'thin')
  const missing = lintSeedance(`@image1 是阿木。${long}`, { model: 'kling45', refs: { pictures: [] } })
  assert.ok(missing[0].code === 'ref-missing' && missing[0].message === '提示词里写了 @image1，但这次没有带图片。', missing[0].message)
  assert.match(lintSeedance(`@image3 ${long}`, { refs: { pictures: [1] } }).find((f) => f.code === 'ref-missing').message, /只带了 1 张图片/)
  assert.equal(lintSeedance(`0-2 秒：走路。2到8秒：停下。${long}`, { seconds: 5 })[0].code, 'time-late')
  ok('the checker counts Chinese and says what is missing in Chinese')
}
{
  assert.deepEqual(fitTier('720p', null, ['480p', '1080p']), ['1080p', '720p'])
  assert.deepEqual(fitTier('1080p', '720p', ['480p', '720p', '1080p']), ['720p', null], 'back where it was')
  assert.deepEqual(fitTier('1080p', '720p', ['480p', '1080p']), ['1080p', '720p'], 'stays put')
  assert.deepEqual(fitTier('480p', null, ['480p', '1080p']), ['480p', null], 'a pick of one’s own')
  assert.deepEqual(fitTier('4k', null, ['480p', '720p']), ['720p', '4k'])
  assert.deepEqual(fitTier('draft', null, ['480p', '720p']), ['480p', null], 'an old name is no choice of its own')
  assert.deepEqual(fitTier('720p', null, []), ['720p', null])
  assert.deepEqual(fitLength(45, null, [4, 30]), [30, 45])
  assert.deepEqual(fitLength(30, 45, [4, 45]), [45, null])
  assert.deepEqual(fitLength(2, null, [4, 45]), [4, 2])
  assert.deepEqual(fitLength(NaN, null, [4, 45])[0], 4)
  // from one model to the next and back, over and over, nothing drifts
  const models = [[[4, 30], ['480p', '720p', '1080p']], [[4, 45], ['480p', '1080p']], [[5, 15], ['720p']]]
  for (const want of ['480p', '720p', '1080p'])
    for (const sec of [4, 12, 45]) {
      let f = { seconds: sec, tier: want, s: null, t: null }
      for (const k of [0, 1, 2, 1, 0, 2, 0]) {
        ;[f.seconds, f.s] = fitLength(f.seconds, f.s, models[k][0])
        ;[f.tier, f.t] = fitTier(f.tier, f.t, models[k][1])
        assert.ok(models[k][1].includes(f.tier) && f.seconds >= models[k][0][0] && f.seconds <= models[k][0][1])
      }
      assert.deepEqual([f.tier, f.seconds], [want, Math.min(30, sec)])
    }
  const tools = { film: { kling45: { secs: [4, 5, 6], points: { '480p': [19.2, 24, 28.8], '1080p': [36, 45, 54] } } } }
  assert.equal(priceAt(tools, 'kling45', '480p'), '480p 5 秒约 24 积分')
  assert.equal(priceAt(null, 'kling45', '480p'), '按模型的价格扣减积分')
  ok('lengths and qualities move with the model and come back')
}
{
  const job = { kind: 'previews', projectId: 'p', plan: { engine: 'happywan', request: { engine: 'happywan', prompt: 'x', seconds: 2, tier: '720p' }, asked: { prompt: 'x', mode: 'text', media: [] } } }
  assert.equal(retryRequest(job).seconds, 4)
  assert.equal(retryRequest({ ...job, plan: { ...job.plan, request: { ...job.plan.request, seconds: 45 } } }).seconds, 45)
  assert.equal(retryRequest({ ...job, plan: { ...job.plan, engine: 'seedance', request: { ...job.plan.request, seconds: 45 } } }).seconds, 30)
  const st = new Studio({ dataDir: dir, resourcesDir: dir })
  assert.doesNotThrow(() => st.planRender(retryRequest(job)))
  assert.throws(() => st.planRender({ ...retryRequest(job), prompt: '@Nobody x' }), /没有“@Nobody”/)
  ok('an old two-second shot can be tried again')
}
fs.rmSync(dir, { recursive: true, force: true })
{
  // what is added to a shot is in the shot's own language
  const { wordsFor, picturePrompt, roleLine } = await import('../src/service/bible.js')
  const amu = { id: 'amu', name: '阿木', about: '二十岁的男生。', look: '寸头，左眉有道疤', pictures: [{ file: '/p/amu.png', role: 'face' }] }
  assert.equal(wordsFor(amu), '阿木：二十岁的男生；寸头，左眉有道疤。')
  assert.equal(wordsFor({ name: 'June Lee', about: 'a singer in her thirties.', look: 'black hair' }), 'June: a singer in her thirties; black hair.')
  assert.equal(picturePrompt('{char}在站台上', amu), '阿木在站台上。阿木：二十岁的男生；寸头，左眉有道疤。')
  assert.equal(picturePrompt('June on a platform', { name: 'June Lee', look: 'black hair' }), 'June on a platform. June: black hair.')
  const shot = (prompt, extra = {}) => planSeedance({ mode: 'reference', prompt, character: 'amu', media: [], tier: '480p', seconds: 4, previews: 1, ...extra }, [amu], { pictures: amu.pictures }).request.prompt
  assert.equal(shot('{char}在站台上等车。'), '@image1 是阿木的长相、发型和体型，不要用图里的背景。\n阿木：二十岁的男生；寸头，左眉有道疤。\n\n阿木在站台上等车。')
  assert.match(shot('{char} waits for the bus.'), /^@image1 defines 阿木's face, hair and build\./)
  assert.match(shot('{char}说：“走吧。”', { voiceLine: '/v/line.wav' }), /@audio1 是阿木的声音：阿木就用这个声音，一字不差地说出里面的话。/)
  assert.match(planHappyWan({ mode: 'reference', prompt: '{char}说：“走吧。”', media: [{ kind: 'picture', file: '/p/a.png' }], voiceLine: '/v/line.wav', tier: '480p', seconds: 4, previews: 1 }, []).request.prompt, /@audio1 是画面里的人的声音[\s\S]*这个人说/)
  const { request } = seedanceMentions({ mode: 'text', prompt: '@阿木在@BusStop等车', media: [] }, people)
  assert.equal(request.prompt, '@image1 是阿木的长相、发型和体型，不要用图里的背景。\n@image2 是地点“Bus Stop”，布局、光线和颜色照它来。\n\n阿木在Bus Stop等车')
  assert.equal(roleLine('@image1', 'three-quarter', 'June'), "@image1 defines June's face, hair and build. Do not use the image background.")
  ok('what is added to a shot is in the shot’s own language')
}
{
  // what the relay's list says for 0, 1, 2… references (relay.rs tools), only for the sizes where that changes the price
  const fam = { tier: '1k', points: 1, tierPoints: { '1k': 1, '2k': 2 }, refPoints: { '1k': [1, 1, 3] } }
  assert.deepEqual([0, 1, 2, 5].map((refs) => picturePoints(fam, { refs })), [1, 1, 3, 3])
  assert.equal(picturePoints(fam, { refs: 5, tier: '2k' }), 2)
  assert.equal(filmPicturePoints(fam), 1)
  assert.equal(filmPicturePoints({ ...fam, refPoints: { '1k': [1, 4] } }), 4, 'a film is told the dearer of its two kinds of picture')
  assert.deepEqual([picturePoints({}), filmPicturePoints(null)], [null, null], 'no price is said, rather than nought')
  ok('a picture costs what the relay takes for that many references')
}
console.log(`${n} checks passed`)
