// What a shot costs and what comes back must be what the page said: its shape, its number of takes, its length, silence;
// and what may have been charged is never sent again on its own.   node test/paid-shots.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import ffmpegStatic from 'ffmpeg-ffprobe-static'
import { inChinese } from '../src/service/bible.js'
import { explainFailure, inDoubt } from '../src/service/failures.js'
import { Fal, seedanceFalInput, whole } from '../src/service/fal.js'
import { happyWanFalInput, planHappyWan } from '../src/service/happywan.js'
import { maxRefsFor } from '../src/service/imagerefs.js'
import { klingFalInput, planKling } from '../src/service/kling.js'
import { probe } from '../src/service/media.js'
import { MusicVideos } from '../src/service/musicvideo.js'
import { Productions } from '../src/service/productions.js'
import { Rebuilds } from '../src/service/rebuild.js'
import { relayLength, relayTools, silence } from '../src/service/relaytools.js'
import { mentionsIn, planSeedance, seedanceMentions } from '../src/service/seedance.js'
import { CLIP_MOST, sendable } from '../src/service/sendable.js'
import { withSetups } from '../src/service/setuptext.js'
import { Sizzles } from '../src/service/sizzle.js'
import { fitLength, fitTier, lengthsOf } from '../src/service/videoedits.js'

let n = 0
const test = async (name, f) => {
  await f()
  n++
  console.log(`  ok  ${name}`)
}
const FF = ffmpegStatic.ffmpegPath
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yy-paid-'))
const make = (file, ...args) => {
  const r = spawnSync(FF, ['-y', '-v', 'error', ...args, path.join(dir, file)])
  assert.equal(r.status, 0, String(r.stderr))
  return path.join(dir, file)
}
const pic = (...files) => files.map((file) => ({ kind: 'picture', file }))
const urls = { pictures: ['u1'], videos: [], audios: [] }

await test('a shot from a first frame says its shape, with every model', () => {
  const q = { mode: 'frames', prompt: 'she turns', aspect: '9:16', media: pic('a.png') }
  assert.equal(happyWanFalInput(planHappyWan(q), urls).input.aspect_ratio, '9:16')
  assert.equal(klingFalInput(planKling(q), urls).input.aspect_ratio, '9:16')
  assert.equal(seedanceFalInput(planSeedance(q), 1, urls).input.aspect_ratio, '9:16')
})
await test('carrying a video on is one take, however many the shot before had', () => {
  const q = { mode: 'continue', prompt: 'on she goes', previews: 3, media: [{ kind: 'video', file: 'v.mp4' }] }
  assert.equal(planHappyWan(q).resolved.previews, 1)
  assert.equal(planSeedance(q).resolved.previews, 1)
  assert.equal(planHappyWan({ mode: 'text', prompt: 'x', previews: 3 }).resolved.previews, 3)
})
await test('@图1, @图片2, @视频1 and @音频1 are the references, not people; a name nobody has is still refused', () => {
  const members = [{ kind: 'character', id: 'm', name: '阿木', handle: '阿木', picture: null, description: '' }]
  assert.deepEqual(mentionsIn('@图1 里的女孩跑过 @图片2，声音用 @音频1，动作照 @视频1', members), [])
  assert.deepEqual(mentionsIn('@图1里的@阿木跑过', members).map((x) => x.member?.id), ['m'])
  assert.equal(seedanceMentions({ prompt: '@图1 里的女孩', media: [] }, members).notes.length, 0)
  assert.match(seedanceMentions({ prompt: '@图书馆 里', media: [] }, members).notes[0].message, /没有“@图书馆/)
})
await test('a character whose pictures no longer fit is said so', () => {
  const c = { id: 'c', name: '阿木', about: '', look: '', pictures: [] }
  const own = [{ file: 'face.png', role: 'face' }]
  const q = { mode: 'reference', prompt: '走过去', character: 'c', media: pic('1.png', '2.png') }
  for (const plan of [planHappyWan(q, [c], { pictures: own, most: { picture: 2 } }), planSeedance(q, [c], { pictures: own, most: { picture: 2 } }), planKling(q, [c], { pictures: own, most: { picture: 2 } })]) assert.match(plan.notes.join(''), /参考图已经放满 2 张，阿木 的图片放不进去/)
  assert.doesNotMatch(planHappyWan(q, [c], { pictures: own, most: { picture: 3 } }).notes.join(''), /放不进去/)
})
await test('only lengths the relay makes are offered and sent', async () => {
  const film = { happywan: { model: 'HappyWan', secs: [5, 10, 15], tiers: ['720p'] }, seedance: { secs: [4, 5, 6, 7, 8] } }
  const r = lengthsOf({ film }, 'happywan', [4, 45])
  assert.deepEqual(r, [5, 15, [5, 10, 15]])
  assert.deepEqual(lengthsOf({ film }, 'seedance', [4, 30]), [4, 8])
  assert.deepEqual([7, 8, 12, 13, 99].map((s) => fitLength(s, null, r)[0]), [5, 10, 10, 15, 15])
  assert.deepEqual(fitLength(7, null, r), [5, 7], 'what was chosen comes back with another model')
  const real = globalThis.fetch
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ film }) })
  await relayTools({ fresh: true })
  globalThis.fetch = real
  assert.deepEqual([3, 5, 7, 15].map((s) => relayLength('happywan', s)), [5, 5, 10, 15], 'a take covers its shot')
  assert.throws(() => relayLength('happywan', 20), /一条最长 15 秒，这个镜头要 20 秒/)
  assert.equal(relayLength('kling45', 20), 20, 'a model it says nothing about')
})
await test('a quality old shots were saved with is today’s name for it', () => {
  assert.deepEqual(fitTier('flash720', null, ['480p', '720p', '1080p']), ['720p', null])
  assert.deepEqual(fitTier('4k', null, ['480p', '720p']), ['720p', '4k'])
})
await test('a model that takes no references is offered none', () => {
  assert.equal(maxRefsFor({ id: 'fal-nano-banana', referenceMax: 0, maxRefs: 0 }, 'reference'), 0)
  assert.equal(maxRefsFor({ id: 'fal-nano-banana', maxRefs: 0 }, 'edit'), 0)
  assert.equal(maxRefsFor({ id: 'x' }, 'edit'), 6)
})
await test('what may have been charged is never “top up and try again”', () => {
  const held = '没有做成：模型服务的上游渠道余额不足，请管理员到模型服务后台处理，和本站的积分无关。模型服务可能先扣着这一单的积分，要管理员到模型服务后台核对后才退。核对之前先别重做，免得再扣一份。'
  for (const t of [held, '提交结果不明，模型服务可能已经收单。请先到模型服务后台查看，再决定要不要重做。', '模型服务超过 45 分钟没有完成。这一单还在它那里。', '第 1 条没有做成：提交的时候服务重启了，可能已经开始生成。请先到模型服务查看记录，再决定要不要重试。']) {
    assert.ok(inDoubt(t), t)
    assert.equal(explainFailure(t).id, 'in-doubt')
    assert.deepEqual(explainFailure(t).fixes, [])
  }
  for (const t of ['模型服务余额不足，请充值。', '模型服务：内容未通过安全审核。', '', null]) assert.ok(!inDoubt(t), String(t))
  assert.equal(explainFailure('模型服务余额不足').id, 'credits')
})
await test('“still being made” after “ready” is asked again; a refusal is the end', async () => {
  process.env.IV_STUDIO_FAL_QUEUE = 'http://q/queue'
  const fal = (code) => new Fal('k', { fetchImpl: async (u) => (String(u).endsWith('/status') ? { ok: true, status: 200, text: async () => '{"status":"COMPLETED"}' } : { ok: code < 300, status: code, text: async () => JSON.stringify(code < 300 ? { video: { url: 'v' } } : { detail: '原因' }) }) })
  const t = { statusUrl: 'http://q/status', responseUrl: 'http://q/r' }
  assert.equal((await fal(503).status(t)).status, 'in_progress')
  assert.deepEqual(await fal(422).status(t), { status: 'failed', error: '原因' })
  assert.equal((await fal(200).status(t)).status, 'completed')
})
await test('one name doesn’t change a shot’s language', () => {
  for (const t of ['A boy @阿木 runs in the rain', 'She walks past 阿木 and waves', 'rain on a street']) assert.equal(inChinese(t), false, t)
  for (const t of ['@阿木走进来', '@image1 走过海边', '{char} 说话', '@Tess 走进来', '镜头 slow push in，女孩走过 neon 街道']) assert.equal(inChinese(t), true, t)
})
await test('half an emoji doesn’t break the request; a phrase after a comma reads right', () => {
  assert.doesNotThrow(() => JSON.parse(whole({ a: ['好😀'.slice(0, 2)] })))
  assert.doesNotMatch(whole({ a: '好😀'.slice(0, 2) }), /\\ud83d/)
  assert.equal(JSON.parse(whole({ a: '好😀' })).a, '好😀')
  assert.equal(withSetups('雨夜的街道，', ['镜头缓慢推进。']), '雨夜的街道。镜头缓慢推进。')
  assert.equal(withSetups('A street', ['Slow push in.']), 'A street Slow push in.')
})
await test('a take asked for without sound has none; its picture is untouched', async () => {
  const f = make('t.mp4', '-f', 'lavfi', '-i', 'testsrc=s=128x72:d=1:r=24', '-f', 'lavfi', '-i', 'sine=d=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac')
  assert.equal((await probe(ffmpegStatic.ffprobePath, f)).hasAudio, true)
  await silence(FF, f)
  const i = await probe(ffmpegStatic.ffprobePath, f)
  assert.deepEqual([i.hasAudio, i.width, i.height], [false, 128, 72])
  await silence(FF, path.join(dir, 'none.mp4'))
  assert.equal(fs.existsSync(path.join(dir, 'none.part.mp4')), false)
})
await test('a clip made smaller to go up is smaller, and one to be enlarged keeps its size', async () => {
  // noise can't be compressed: 1.5 s of it is far over what 50 MB would allow for a long clip
  const f = make('n.mov', '-f', 'lavfi', '-i', 'color=gray:s=1280x720:d=3:r=30,noise=alls=100:allf=t', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '4', '-pix_fmt', 'yuv420p')
  const big = fs.statSync(f).size
  assert.ok(big > CLIP_MOST, `only ${big}`)
  const s = await sendable(f)
  assert.ok(fs.statSync(s.file).size <= CLIP_MOST, `${fs.statSync(s.file).size}`)
  s.done()
  const w = make('w.mp4', '-f', 'lavfi', '-i', 'testsrc=s=2560x1440:d=0.2:r=10', '-c:v', 'libx264', '-pix_fmt', 'yuv420p')
  const whole2 = await sendable(w, { longest: 4096 })
  assert.equal(whole2.file, w)
  const small = await sendable(w)
  assert.equal((await probe(ffmpegStatic.ffprobePath, small.file)).width, 1920)
  small.done()
})
// what the relay's client says when nobody knows whether a run was charged, and a plain refusal
const DOUBT = '提交结果不明：模型服务可能已经收下了这一单'
const NO = '内容没有通过安全检查'
await test('making the rest of a promo leaves out a piece that may have been charged, until it is taken off', async () => {
  const asked = []
  const s = new Sizzles({
    dataDir: dir,
    studio: { generatePreviews: async (q) => (asked.push(`shot ${q.prompt}`), { id: 'j' }) },
    images: { create: async (q) => (asked.push(`image ${q.prompt}`), { id: 'i' }) },
    music: { create: async () => (asked.push('music'), { id: 'm' }) },
    voices: { speak: async () => ({}) }
  })
  const scenes = [{ id: 'a', kind: 'h3', prompt: '灯塔', seconds: 5 }, { id: 'b', kind: 'h3', prompt: '码头', seconds: 5 }, { id: 'c', kind: 'image', prompt: '海报', seconds: 3 }]
  s.write({ id: 's1', name: '宣传', format: '16:9', url: 'https://a.example', site: { colors: [], fonts: [], ctas: [], headings: [], paragraphs: [], captures: [], images: [] }, approvedAt: '2026-12-25', plan: { scenes, seconds: 13, music: { caption: '轻快' } }, assets: { a: { type: 'shot', status: 'error', error: DOUBT }, b: { type: 'shot', status: 'error', error: NO }, c: { type: 'image', status: 'error', error: DOUBT }, music: { type: 'music', status: 'success' } } })
  assert.deepEqual([s.view(s.get('s1')).doubts, s.view(s.get('s1')).todo.shots, s.view(s.get('s1')).todo.images], [2, [5], 0])
  await s.makeAssets('s1', { spend: { approved: true } })
  assert.deepEqual(asked, ['shot 码头'])
  assert.deepEqual([s.get('s1').assets.a.error, s.get('s1').assets.c.error], [DOUBT, DOUBT])
  s.redo('s1', 'a')
  await s.makeAssets('s1', { spend: { approved: true } })
  assert.deepEqual(asked, ['shot 码头', 'shot 灯塔'])
})
await test('retrying the failed shots of a film holds the ones that may have been charged, and says why', async () => {
  const line = []
  const shots = [['s1', DOUBT], ['s2', NO], ['s3', null]].map(([id, error]) => ({ id, projectId: 'p', error }))
  const p = Object.assign(Object.create(Productions.prototype), {
    settleQueued: () => ({ scenes: [{ id: 'one', shots }] }),
    queuedState: () => null,
    shotState: (sh) => (sh.error ? { status: 'error', previewsStatus: 'error', previewsJob: `j-${sh.id}`, error: sh.error } : { status: 'previewed' }),
    storyLabel: (_, __, sh) => sh.id,
    queuePaid: async (_, { shotIds }) => (line.push(...shotIds), { items: shotIds, held: [] })
  })
  const out = await p.retryFailed('f')
  assert.deepEqual([line, out.items, out.held.map((h) => h.label)], [['s2'], ['s2'], ['s1']])
  assert.match(out.held[0].why, /后台核对/)
})
await test('a remake and a music video film the rest without a take that may have been charged', async () => {
  const r = Object.assign(new Rebuilds({ dataDir: dir }), { h3Shots: () => [0, 1, 2, 3].map((index) => ({ index })) })
  assert.deepEqual(r.shotsToFilm({ takes: { 0: { status: 'error', error: DOUBT }, 1: { status: 'error', error: NO }, 2: { status: 'success' } } }).map((x) => x.index), [1, 3])
  const lined = []
  const scene = (doubt) => ({ id: `s${doubt}`, prompt: '海边', state: { doubt } })
  const m = Object.assign(new MusicVideos({ dataDir: dir, studio: () => ({ priceRender: async () => ({}) }), queue: () => ({ add: (_, { label }) => (lined.push(label), { id: label }) }) }), {
    refresh: async () => ({ name: '歌', scenes: [scene(true), scene(false)] }),
    get: () => ({ name: '歌', format: '16:9', scenes: [scene(true), scene(false)], sceneJobs: {} }),
    sceneRequest: async () => ({}),
    write: (x) => x
  })
  const all = await m.queuePaid('v')
  assert.deepEqual([lined.length, all.held.map((h) => h.index)], [1, [0]])
  // asked for by itself, after looking: filmed
  assert.deepEqual((await m.queuePaid('v', { only: [0] })).held, [])
  assert.equal(lined.length, 2)
})
fs.rmSync(dir, { recursive: true, force: true })
console.log(`${n} passed`)
