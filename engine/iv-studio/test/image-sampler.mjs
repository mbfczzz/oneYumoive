// Create → Image → More: Sampler and Scheduler (src/service/images.js), without ComfyUI. Left on "its own", every
// family builds the graph it built before; a pick lands on every sampler in the graph (Flux.2 swaps its own schedule
// for the one picked); create() refuses names this ComfyUI doesn't have and keeps the pick on the set.
//   node test/image-sampler.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { IMAGE_FAMILIES, Images, familySampler, familyScheduler, imageGraph } from '../src/service/images.js'

let n = 0
const ok = async (name, fn) => {
  await fn()
  n++
  console.log(`ok  ${name}`)
}
const build = (f, extra = {}) =>
  imageGraph({ family: f.id, mode: 'generate', unet: 'x.safetensors', te: 't.safetensors', vae: 'v.safetensors', loras: [], prompt: 'a red fox', width: 1024, height: 1024, count: 2, seed: 1, steps: f.steps, cfg: f.cfg, megapixels: 1, prefix: 'p', ...extra })
// every sampler and scheduler name the graph uses, by node
const used = (g) => {
  const out = { samplers: new Set(), schedulers: new Set(), flux2Scheduler: false }
  for (const x of Object.values(g)) {
    if (x.class_type === 'KSampler') (out.samplers.add(x.inputs.sampler_name), out.schedulers.add(x.inputs.scheduler))
    if (x.class_type === 'KSamplerSelect') out.samplers.add(x.inputs.sampler_name)
    if (x.class_type === 'BasicScheduler') out.schedulers.add(x.inputs.scheduler)
    if (x.class_type === 'Flux2Scheduler') out.flux2Scheduler = true
  }
  return { samplers: [...out.samplers], schedulers: [...out.schedulers], flux2Scheduler: out.flux2Scheduler }
}

// what each family ran on before More had a sampler and scheduler
const BEFORE = {
  flux2: ['euler', null],
  flux3: ['er_sde', 'simple'],
  krea2: ['euler', 'simple'],
  moss: ['er_sde', 'simple'],
  qwen21: ['euler', 'simple'],
  zimage: ['res_multistep', 'simple'],
  sdxl: ['dpmpp_2m', 'karras'],
  h3image: ['euler', 'simple'],
  h3: ['er_sde', 'beta']
}

await ok('every family is in the table', () => assert.deepEqual(IMAGE_FAMILIES.map((f) => f.id).sort(), Object.keys(BEFORE).sort()))

await ok('left on its own, each family runs the sampler and scheduler it always did', () => {
  for (const f of IMAGE_FAMILIES) {
    const [s, sch] = BEFORE[f.id]
    assert.equal(familySampler(f), s, f.id)
    assert.equal(familyScheduler(f), sch, f.id)
    const u = used(build(f))
    assert.deepEqual(u.samplers, [s], `${f.id} sampler`)
    if (f.id === 'flux2') assert.ok(u.flux2Scheduler && !u.schedulers.length, 'flux2 keeps Flux2Scheduler')
    else assert.deepEqual(u.schedulers, [sch], `${f.id} scheduler`)
  }
})

await ok('a pick lands on every sampler in the graph, edits included', () => {
  for (const f of IMAGE_FAMILIES)
    for (const mode of ['generate', ...(f.edit ? ['edit'] : [])]) {
      const refs = mode === 'edit' ? ['iv_studio/images/a.png'] : []
      const u = used(build(f, { mode, refs, editLora: f.edit === 'lora' ? 'krea2_identity_edit.safetensors' : null, sampler: 'dpmpp_2m_sde', scheduler: 'karras' }))
      assert.deepEqual(u.samplers, ['dpmpp_2m_sde'], `${f.id} ${mode} sampler`)
      assert.deepEqual(u.schedulers, ['karras'], `${f.id} ${mode} scheduler`)
      assert.equal(u.flux2Scheduler, false, `${f.id} ${mode}: no Flux2Scheduler once a scheduler is picked`)
    }
})

await ok('a sampler alone keeps the family’s own schedule (Flux.2 too)', () => {
  const flux2 = IMAGE_FAMILIES.find((f) => f.id === 'flux2')
  const u = used(build(flux2, { sampler: 'heun' }))
  assert.deepEqual(u.samplers, ['heun'])
  assert.ok(u.flux2Scheduler)
  const sdxl = used(build(IMAGE_FAMILIES.find((f) => f.id === 'sdxl'), { sampler: 'euler_ancestral' }))
  assert.deepEqual(sdxl.schedulers, ['karras'])
})

await ok('Flux.2’s picked schedule reads the model after its LoRAs', () => {
  const g = build(IMAGE_FAMILIES.find((f) => f.id === 'flux2'), { loras: [{ name: 'a.safetensors', strength: 1 }], scheduler: 'beta' })
  const sched = Object.values(g).find((x) => x.class_type === 'BasicScheduler')
  assert.equal(g[sched.inputs.model[0]].class_type, 'LoraLoaderModelOnly')
  assert.equal(sched.inputs.steps, 4)
})

// create(), with ComfyUI stood in for: one ready Z-Image family and this ComfyUI's lists
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-image-sampler-'))
const graphs = []
const studio = {
  createProject: () => ({ id: 'proj' }),
  submitGraph: async ({ graph }) => (graphs.push(graph), { id: `job${graphs.length}`, status: 'queued' })
}
const images = new Images({ studio, dataDir })
images.status = async () => ({
  families: [{ id: 'zimage', label: 'Z-Image Turbo', models: ['z_image_turbo.safetensors'], te: 't.safetensors', vae: 'v.safetensors', ready: true, missing: [], edit: false }],
  samplers: ['euler', 'res_multistep', 'dpmpp_2m'],
  schedulers: ['simple', 'karras', 'beta']
})
const req = { model: 'z_image_turbo.safetensors', prompt: 'a red fox' }

await ok('create() refuses a sampler or scheduler this ComfyUI doesn’t have', async () => {
  await assert.rejects(images.create({ ...req, sampler: 'made_up' }), /no sampler "made_up"/)
  await assert.rejects(images.create({ ...req, scheduler: 'made_up' }), /no scheduler "made_up"/)
  assert.equal(graphs.length, 0)
})

await ok('create() sends the pick and keeps it on the set; empty means its own', async () => {
  const a = await images.create({ ...req, sampler: 'dpmpp_2m', scheduler: 'karras' })
  assert.equal(a.sampler, 'dpmpp_2m')
  assert.equal(a.scheduler, 'karras')
  assert.deepEqual(used(graphs[0]), { samplers: ['dpmpp_2m'], schedulers: ['karras'], flux2Scheduler: false })
  const b = await images.create({ ...req, sampler: '', scheduler: null })
  assert.ok(!('sampler' in b) && !('scheduler' in b))
  assert.deepEqual(used(graphs[1]), { samplers: ['res_multistep'], schedulers: ['simple'], flux2Scheduler: false })
  assert.equal(images.all().length, 2)
})

fs.rmSync(dataDir, { recursive: true, force: true })
console.log(`\n${n} passed`)
