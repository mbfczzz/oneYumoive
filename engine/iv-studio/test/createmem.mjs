// Create's memory (src/service/createmem.js): the last setup per side, and saved templates.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { CreateMemory, cleanForm } from '../src/service/createmem.js'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ivcm-'))
const m = new CreateMemory({ dataDir: dir })
let n = 0
const ok = (name, fn) => (fn(), n++, console.log(`ok ${name}`))

ok('empty to start', () => assert.deepEqual(m.get('video'), { last: null, templates: [] }))
ok('unknown side refused', () => assert.throws(() => m.get('audio'), /Unknown side/))
ok('clean drops passing details', () => {
  const c = cleanForm({ projectId: 'p1', projectName: 'x', voiceItem: { info: 1 }, prompt: 'hi', media: [{ kind: 'picture', path: 'a.png', info: { w: 1 } }, { kind: 'video', file: 'b.mp4', softMouth: true }] })
  assert.deepEqual(c, { prompt: 'hi', media: [{ kind: 'picture', path: 'a.png' }, { kind: 'video', path: 'b.mp4', softMouth: true }] })
})
ok('a run is remembered as the last run', () => {
  const l = m.saveLast('video', { prompt: 'A', aspect: '9:16' }, { ran: true })
  assert.equal(l.isRun, true)
  assert.equal(m.get('video').last.form.aspect, '9:16')
})
ok('saving it again unchanged keeps it the last run', () => assert.equal(m.saveLast('video', { prompt: 'A', aspect: '9:16' }).isRun, true))
ok('a change makes it the setup as left', () => {
  const l = m.saveLast('video', { prompt: 'B', aspect: '9:16' })
  assert.equal(l.isRun, false)
  assert.ok(l.ranAt)
})
ok('sides are separate', () => assert.equal(m.get('image').last, null))
ok('templates save, replace by name and delete', () => {
  m.saveTemplate('video', { name: '  Tess  talking ', form: { aspect: '9:16' }, includes: { prompt: false } })
  let list = m.saveTemplate('video', { name: 'tess talking', form: { aspect: '1:1' } })
  assert.equal(list.length, 1)
  assert.equal(list[0].form.aspect, '1:1')
  list = m.saveTemplate('video', { name: 'Wide', form: { aspect: '21:9' } })
  assert.equal(list.length, 2)
  list = m.deleteTemplate('video', list[0].id)
  assert.deepEqual(list.map((t) => t.name), ['Wide'])
})
ok('a template needs a name', () => assert.throws(() => m.saveTemplate('image', { name: '  ', form: {} }), /name/))
ok('clear forgets the last setup', () => {
  m.clearLast('video')
  assert.equal(m.get('video').last, null)
  assert.equal(m.get('video').templates.length, 1)
})
fs.rmSync(dir, { recursive: true, force: true })

// Incognito (keepLast false): its own folder, the last setup only while open, templates still kept
const normal = fs.mkdtempSync(path.join(os.tmpdir(), 'ivcm-normal-'))
const priv = path.join(normal, 'incognito')
new CreateMemory({ dataDir: normal }).saveLast('image', { prompt: 'normal prompt', loras: [{ name: 'mine.safetensors' }] })
// an older version left a last setup in Incognito's file
fs.mkdirSync(priv, { recursive: true })
fs.writeFileSync(path.join(priv, 'create-memory.json'), JSON.stringify({ last: { image: { form: { prompt: 'old private' } } }, templates: { image: [{ id: 't1', name: 'Kept', form: {} }] } }))
const inc = new CreateMemory({ dataDir: priv, keepLast: false })
const onDisk = () => JSON.parse(fs.readFileSync(path.join(priv, 'create-memory.json'), 'utf8'))
ok('Incognito wipes a last setup left on disk, keeps its templates', () => {
  assert.deepEqual(onDisk().last, {})
  assert.equal(inc.get('image').last, null)
  assert.deepEqual(inc.get('image').templates.map((t) => t.name), ['Kept'])
})
ok('Incognito never sees the normal setup, nor the normal one Incognito’s', () => {
  inc.saveLast('image', { prompt: 'private prompt', loras: [{ name: 'secret.safetensors' }] })
  assert.equal(inc.get('image').last.form.prompt, 'private prompt')
  assert.equal(new CreateMemory({ dataDir: normal }).get('image').last.form.prompt, 'normal prompt')
})
ok('Incognito’s last setup is never written down, even when a template is saved', () => {
  inc.saveTemplate('image', { name: 'Another', form: { aspect: '1:1' } })
  assert.deepEqual(onDisk().last, {})
  assert.ok(!JSON.stringify(onDisk()).includes('private prompt'))
  assert.equal(inc.get('image').last.form.prompt, 'private prompt')
})
ok('reopening Incognito starts with no last setup', () => assert.equal(new CreateMemory({ dataDir: priv, keepLast: false }).get('image').last, null))
fs.rmSync(normal, { recursive: true, force: true })
console.log(`createmem: ${n}/${n} passed`)
