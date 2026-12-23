// Text encoder and VAE picks: Create → Advanced for H3 shots (plan.js, studio.js) and Create → Image → More for
// picture models (images.js), without ComfyUI. Left on the default, every graph is what it was; a pick lands on the
// loader nodes (and an H3 finish keeps the take's VAE); names this ComfyUI doesn't list are refused.
//   node test/loader-picks.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { IMAGE_FAMILIES, Images, imageGraph } from '../src/service/images.js'
import { fitsH3TextEncoder, fitsH3Vae, planFinish, planPreviews } from '../src/service/plan.js'
import { buildPrompt, checkPrompt } from '../src/service/graph.js'
import { Studio } from '../src/service/studio.js'
import { keepFiles, renameFiles } from '../src/service/comfy.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const workflows = path.join(here, '..', 'resources', 'workflows')
const template = JSON.parse(fs.readFileSync(path.join(workflows, 'iv_studio_api.json'), 'utf8'))
const meta = JSON.parse(fs.readFileSync(path.join(workflows, 'iv_studio_api.groups.json'), 'utf8'))

let n = 0
const ok = async (name, fn) => {
  await fn()
  n++
  console.log(`ok  ${name}`)
}
const loaders = (g) => ({
  te: Object.values(g).filter((x) => x.class_type === 'CLIPLoader').map((x) => x.inputs.clip_name),
  vae: Object.values(g).filter((x) => x.class_type === 'VAELoader').map((x) => x.inputs.vae_name)
})

// ---------- H3 shots (Create → Advanced) ----------
const shot = { prompt: 'A fox runs through snow.', character: 'none' }

await ok('H3: which files fit', () => {
  for (const te of ['qwen3vl_32b_minimax_h3_int4_convrot.safetensors', 'text_encoders/qwen3vl_32b_minimax_h3_bf16.safetensors', 'Qwen3VL_32B_minimax_h3_nvfp4_awq.safetensors']) assert.ok(fitsH3TextEncoder(te), te)
  for (const te of ['qwen_3_8b.safetensors', 'umt5_xxl_fp8.safetensors', '']) assert.ok(!fitsH3TextEncoder(te), te)
  for (const v of ['minimax_h3_video_vae_int8_convrot.safetensors', 'H3\\minimax_h3_video_vae_fp16.safetensors']) assert.ok(fitsH3Vae(v), v)
  for (const v of ['minimax_h3_audio_vae_fp32.safetensors', 'minimax_h3_image_vae_fp16.safetensors', 'flux2-vae.safetensors']) assert.ok(!fitsH3Vae(v), v)
})

await ok('H3: left on the default (null or ""), the graph keeps the workflow’s own files', () => {
  for (const pick of [{}, { textEncoder: null, vae: null }, { textEncoder: '', vae: '' }]) {
    const plan = planPreviews({ ...shot, ...pick }, [])
    assert.ok(!('2.clip_name' in plan.values) && !('3.vae_name' in plan.values))
    assert.equal(plan.request.textEncoder, null)
    assert.equal(plan.request.vae, null)
    const g = buildPrompt(template, meta, plan.groups, plan.values)
    assert.equal(g['2'].inputs.clip_name, template['2'].inputs.clip_name)
    assert.equal(g['3'].inputs.vae_name, template['3'].inputs.vae_name)
    assert.equal(g['4'].inputs.vae_name, template['4'].inputs.vae_name)
  }
})

await ok('H3: a pick lands on nodes 2 and 3 in every mode, and the audio VAE stays', () => {
  const pick = { textEncoder: 'text_encoders\\qwen3vl_32b_minimax_h3_int8_convrot.safetensors', vae: 'minimax_h3_video_vae_fp16.safetensors' }
  const modes = [
    { mode: 'text' },
    { mode: 'frames', media: [{ kind: 'picture', file: 'a.png' }] },
    { mode: 'reference', media: [{ kind: 'picture', file: 'a.png' }] },
    { mode: 'continue', media: [{ kind: 'video', file: 'a.mp4', hasAudio: true }] }
  ]
  for (const m of modes) {
    const plan = planPreviews({ ...shot, ...m, ...pick }, [])
    const g = buildPrompt(template, meta, plan.groups, plan.values)
    assert.deepEqual(checkPrompt(g), [], m.mode)
    assert.equal(g['2'].inputs.clip_name, pick.textEncoder, m.mode)
    assert.equal(g['3'].inputs.vae_name, pick.vae, m.mode)
    assert.equal(g['4'].inputs.vae_name, template['4'].inputs.vae_name, `${m.mode} audio VAE`)
  }
})

await ok('H3: the finish decodes with the take’s VAE and reads with its text encoder', () => {
  const plan = planPreviews({ ...shot, textEncoder: 'qwen3vl_32b_minimax_h3_bf16.safetensors', vae: 'minimax_h3_video_vae_fp16.safetensors' }, [])
  const fin = planFinish(plan, { candidate: 1 })
  assert.equal(fin.values['2.clip_name'], 'qwen3vl_32b_minimax_h3_bf16.safetensors')
  assert.equal(fin.values['3.vae_name'], 'minimax_h3_video_vae_fp16.safetensors')
})

await ok('H3: only a model file name is taken', () => {
  for (const bad of ['../../etc/passwd', 'x.exe', 'a"b.safetensors', 'line\nbreak.safetensors']) {
    assert.throws(() => planPreviews({ ...shot, textEncoder: bad }, []), /isn't a text encoder file/, bad)
    assert.throws(() => planPreviews({ ...shot, vae: bad }, []), /isn't a VAE file/, bad)
  }
})

// the Studio's list and check, with this ComfyUI stood in for (the default sits in a subfolder here)
const comfyLists = {
  CLIPLoader: ['H3/qwen3vl_32b_minimax_h3_int4_convrot.safetensors', 'qwen3vl_32b_minimax_h3_bf16.safetensors', 'qwen_3_8b.safetensors'],
  VAELoader: ['minimax_h3_video_vae_int8_convrot.safetensors', 'minimax_h3_video_vae_fp16.safetensors', 'minimax_h3_audio_vae_fp32.safetensors', 'flux2-vae.safetensors']
}
const fake = {
  template,
  comfy: { objectInfo: async (node) => ({ [node]: { input: { required: { [node === 'CLIPLoader' ? 'clip_name' : 'vae_name']: [comfyLists[node]] } } } }) }
}
fake.h3Loaders = Studio.prototype.h3Loaders.bind(fake)
const check = Studio.prototype.checkLoaders.bind(fake)

await ok('H3: the lists, what fits, and the default as this ComfyUI lists it', async () => {
  const l = await fake.h3Loaders()
  assert.deepEqual(l.textEncoders, comfyLists.CLIPLoader)
  assert.deepEqual(l.vaes, comfyLists.VAELoader)
  assert.deepEqual(l.fits.textEncoders, comfyLists.CLIPLoader.slice(0, 2))
  assert.deepEqual(l.fits.vaes, comfyLists.VAELoader.slice(0, 2))
  assert.equal(l.defaults.textEncoder, 'H3/qwen3vl_32b_minimax_h3_int4_convrot.safetensors')
  assert.equal(l.defaults.vae, 'minimax_h3_video_vae_int8_convrot.safetensors')
})

await ok('H3: a pick this ComfyUI doesn’t list is refused; a listed one (fitting or not) goes', async () => {
  await assert.rejects(check({ textEncoder: 'made_up.safetensors' }), /no text encoder "made_up.safetensors"/)
  await assert.rejects(check({ vae: 'made_up.safetensors' }), /no VAE "made_up.safetensors"/)
  await check({ textEncoder: 'qwen3vl_32b_minimax_h3_bf16.safetensors', vae: 'minimax_h3_video_vae_fp16.safetensors' })
  await check({ textEncoder: 'qwen_3_8b.safetensors' })
  await check({})
  // ComfyUI not answering: nothing to check against, the render says what's wrong
  const down = { comfy: { objectInfo: async () => Promise.reject(new Error('down')) }, template }
  down.h3Loaders = Studio.prototype.h3Loaders.bind(down)
  await Studio.prototype.checkLoaders.call(down, { vae: 'anything.safetensors' })
})

await ok('H3: the default named is the version Settings chose (what a render really gets)', async () => {
  const chose = { ...fake, comfy: { ...fake.comfy, filesFor: async () => ({ 'qwen3vl_32b_minimax_h3_int4_convrot.safetensors': 'qwen3vl_32b_minimax_h3_bf16.safetensors', 'minimax_h3_video_vae_int8_convrot.safetensors': 'minimax_h3_video_vae_fp16.safetensors' }) } }
  const l = await Studio.prototype.h3Loaders.call(chose)
  assert.equal(l.defaults.textEncoder, 'qwen3vl_32b_minimax_h3_bf16.safetensors')
  assert.equal(l.defaults.vae, 'minimax_h3_video_vae_fp16.safetensors')
})

await ok('a picked file is never swapped for the version Settings chose; the rest still are', () => {
  const map = { 'qwen3vl_32b_minimax_h3_int4_convrot.safetensors': 'qwen3vl_32b_minimax_h3_bf16.safetensors', 'minimax_h3_video_vae_int8_convrot.safetensors': 'minimax_h3_video_vae_fp16.safetensors', 'minimax_h3_audio_vae_fp32.safetensors': 'H3/minimax_h3_audio_vae_fp32.safetensors' }
  // left on the default: swapped, as before
  const p0 = planPreviews(shot, [])
  const own = renameFiles(buildPrompt(template, meta, p0.groups, p0.values), map)
  assert.equal(own['2'].inputs.clip_name, 'qwen3vl_32b_minimax_h3_bf16.safetensors')
  assert.equal(own['3'].inputs.vae_name, 'minimax_h3_video_vae_fp16.safetensors')
  // picked (here the very file Settings would swap away): kept; the audio VAE still swapped
  const plan = planPreviews({ ...shot, textEncoder: 'qwen3vl_32b_minimax_h3_int4_convrot.safetensors', vae: 'minimax_h3_video_vae_int8_convrot.safetensors' }, [])
  const g = keepFiles(buildPrompt(template, meta, plan.groups, plan.values), [['2', 'clip_name'], ['3', 'vae_name']])
  renameFiles(g, map)
  assert.equal(g['2'].inputs.clip_name, 'qwen3vl_32b_minimax_h3_int4_convrot.safetensors')
  assert.equal(g['3'].inputs.vae_name, 'minimax_h3_video_vae_int8_convrot.safetensors')
  assert.equal(g['4'].inputs.vae_name, 'H3/minimax_h3_audio_vae_fp32.safetensors')
})

// ---------- Picture models (Create → Image → More) ----------
const build = (f, extra = {}) =>
  imageGraph({ family: f.id, mode: 'generate', unet: 'x.safetensors', te: 't.safetensors', vae: 'v.safetensors', loras: [], prompt: 'a red fox', width: 1024, height: 1024, count: 1, seed: 1, steps: f.steps, cfg: f.cfg, megapixels: 1, prefix: 'p', ...extra })

await ok('Pictures: every family loads the text encoder and VAE it is given', () => {
  for (const f of IMAGE_FAMILIES.filter((x) => !x.checkpoint)) {
    const l = loaders(build(f, { te: 'picked_te.safetensors', vae: 'picked_vae.safetensors' }))
    assert.deepEqual(l.te, ['picked_te.safetensors'], f.id)
    assert.deepEqual(l.vae, ['picked_vae.safetensors'], f.id)
  }
})

await ok('Pictures: SDXL decodes with its checkpoint’s VAE unless one is picked', () => {
  const sdxl = IMAGE_FAMILIES.find((f) => f.id === 'sdxl')
  const own = build(sdxl, { te: null, vae: null })
  assert.deepEqual(loaders(own).vae, [])
  const decode = Object.values(own).find((x) => x.class_type === 'VAEDecode')
  assert.equal(own[decode.inputs.vae[0]].class_type, 'CheckpointLoaderSimple')
  const picked = build(sdxl, { te: null, vae: 'sdxl_vae.safetensors' })
  assert.deepEqual(loaders(picked).vae, ['sdxl_vae.safetensors'])
  const d2 = Object.values(picked).find((x) => x.class_type === 'VAEDecode')
  assert.equal(picked[d2.inputs.vae[0]].class_type, 'VAELoader')
  assert.deepEqual(loaders(picked).te, [])
})

// create(), with ComfyUI stood in for
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-loader-picks-'))
const graphs = []
const studio = { createProject: () => ({ id: 'proj' }), submitGraph: async ({ graph }) => (graphs.push(graph), { id: `job${graphs.length}`, status: 'queued' }) }
const images = new Images({ studio, dataDir })
images.status = async () => ({
  families: [
    { id: 'zimage', label: 'Z-Image Turbo', models: ['z_image_turbo.safetensors'], te: 'qwen_3_4b.safetensors', vae: 'ae.safetensors', ready: true, missing: [], edit: false },
    { id: 'sdxl', label: 'SDXL', models: ['sdxl_base.safetensors'], te: null, vae: null, ready: true, missing: [], edit: false }
  ],
  samplers: ['res_multistep', 'dpmpp_2m'],
  schedulers: ['simple', 'karras'],
  textEncoders: ['qwen_3_4b.safetensors', 'qwen_3_4b_bf16.safetensors'],
  vaes: ['ae.safetensors', 'Z-ImageVAE.safetensors', 'sdxl_vae.safetensors']
})
const req = { model: 'z_image_turbo.safetensors', prompt: 'a red fox' }

await ok('Pictures: create() refuses files this ComfyUI doesn’t have, and a text encoder for SDXL', async () => {
  await assert.rejects(images.create({ ...req, textEncoder: 'made_up.safetensors' }), /no text encoder "made_up.safetensors"/)
  await assert.rejects(images.create({ ...req, vae: 'made_up.safetensors' }), /no VAE "made_up.safetensors"/)
  await assert.rejects(images.create({ model: 'sdxl_base.safetensors', prompt: 'x', textEncoder: 'qwen_3_4b.safetensors' }), /inside its checkpoint/)
  assert.equal(graphs.length, 0)
})

await ok('Pictures: create() sends the pick and keeps it on the set; empty means its own', async () => {
  const a = await images.create({ ...req, textEncoder: 'qwen_3_4b_bf16.safetensors', vae: 'Z-ImageVAE.safetensors' })
  assert.equal(a.textEncoder, 'qwen_3_4b_bf16.safetensors')
  assert.equal(a.vae, 'Z-ImageVAE.safetensors')
  assert.deepEqual(loaders(graphs[0]), { te: ['qwen_3_4b_bf16.safetensors'], vae: ['Z-ImageVAE.safetensors'] })
  const kept = (g) => Object.values(g).filter((x) => x._meta?.ivKeep).map((x) => `${x.class_type}.${x._meta.ivKeep.join()}`).sort()
  assert.deepEqual(kept(graphs[0]), ['CLIPLoader.clip_name', 'VAELoader.vae_name'])
  const b = await images.create({ ...req, textEncoder: '', vae: null })
  assert.ok(!('textEncoder' in b) && !('vae' in b))
  assert.deepEqual(loaders(graphs[1]), { te: ['qwen_3_4b.safetensors'], vae: ['ae.safetensors'] })
  assert.deepEqual(kept(graphs[1]), [])
  const c = await images.create({ model: 'sdxl_base.safetensors', prompt: 'x', vae: 'sdxl_vae.safetensors' })
  assert.equal(c.vae, 'sdxl_vae.safetensors')
  assert.deepEqual(loaders(graphs[2]).vae, ['sdxl_vae.safetensors'])
})

fs.rmSync(dataDir, { recursive: true, force: true })
console.log(`\n${n} passed`)
