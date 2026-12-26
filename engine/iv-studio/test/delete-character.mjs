// Deleting a character (studio.js deleteCharacter): the character and the pictures copied in for it go, nothing else does.
// Also that every call the pages make on window.ivstudio is one the preload really has.
//   node test/delete-character.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Studio } from '../src/service/studio.js'

let n = 0
let failed = 0
const ok = async (name, fn) => {
  n++
  try {
    await fn()
    console.log('ok  ', name)
  } catch (err) {
    failed++
    console.log('FAIL', name, '-', err.message)
  }
}
const made = []
const tmp = () => (made.push(fs.mkdtempSync(path.join(os.tmpdir(), 'ivs-char-'))), made.at(-1))
const png = (dir, name) => {
  const f = path.join(dir, name)
  fs.writeFileSync(f, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'))
  return f
}

await ok('a deleted character goes with the pictures copied in for it, and nothing else', () => {
  const dataDir = tmp()
  const from = png(tmp(), 'f.png')
  const studio = new Studio({ dataDir, resourcesDir: path.resolve('resources'), comfyUrl: 'http://127.0.0.1:9' })
  const june = studio.saveCharacter({ name: 'June Park' })
  const kept = studio.addCharacterPictures(june.id, [from])
  studio.saveCharacters((all) => [...all, { ...june, id: 'other', name: 'Noor' }])
  const noor = studio.addCharacterPictures('other', [from])
  const before = studio.characters().map((c) => c.id)
  assert.deepEqual(studio.deleteCharacter(june.id).map((c) => c.id), before.filter((id) => id !== june.id))
  assert.deepEqual(studio.characters().map((c) => c.id), before.filter((id) => id !== june.id))
  assert.ok(kept.picture && !fs.existsSync(kept.picture) && !fs.existsSync(path.dirname(kept.picture)))
  assert.ok(fs.existsSync(noor.picture) && fs.existsSync(from))
  assert.throws(() => studio.deleteCharacter(june.id), /No character/)
  // an id that points somewhere else deletes no folder
  studio.saveCharacters((all) => [...all, { ...june, id: '..', name: 'Odd' }])
  studio.deleteCharacter('..')
  assert.ok(fs.existsSync(noor.picture) && fs.existsSync(path.join(dataDir, 'characters.json')))
})

await ok('every call the pages make on window.ivstudio is there, also through a short name (const C = window.ivstudio.characters)', () => {
  const src = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src')
  let api = null
  const electron = { contextBridge: { exposeInMainWorld: (name, o) => name === 'ivstudio' && (api = o) }, ipcRenderer: { invoke: async () => {}, on() {}, removeListener() {}, send() {} }, webUtils: { getPathForFile: () => '' } }
  const code = fs.readFileSync(path.join(src, 'preload', 'index.js'), 'utf8').replace(/^import\s+(\{[^}]*\})\s+from\s+'electron'.*$/m, 'const $1 = electron').replace(/^import .*$/gm, '')
  new Function('electron', 'window', code)(electron, { addEventListener() {}, location: {} })
  const at = (keys) => keys.reduce((o, k) => (o == null ? undefined : o[k]), api)
  const keysOf = (s) => (s || '').replace(/\?/g, '').split('.').filter(Boolean)
  const missing = []
  let calls = 0
  const look = (dir) => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, f.name)
      if (f.isDirectory()) { look(file); continue }
      if (!/\.jsx?$/.test(f.name)) continue
      const text = fs.readFileSync(file, 'utf8').replace(/^\s*\/\/.*$/gm, '')
      const short = {}
      for (const m of text.matchAll(/([A-Za-z_$][\w$]*)\s*=\s*window\.ivstudio((?:\??\.[A-Za-z_$][\w$]*)*)\s*(?=[\n;,)}]|$)/g)) short[m[1]] ??= keysOf(m[2])
      for (const m of text.matchAll(/\{([^{}]*)\}\s*=\s*window\.ivstudio((?:\??\.[A-Za-z_$][\w$]*)*)/g))
        for (const one of m[1].split(',')) {
          const [name, as] = one.split(':').map((x) => x.trim())
          if (name) short[as || name] ??= [...keysOf(m[2]), name]
        }
      const check = (keys, raw) => {
        // a namespace of the preload and what is called on it; what comes after that is the answer's own
        const to = typeof at(keys.slice(0, 1)) === 'function' ? keys.slice(0, 1) : keys.slice(0, 2)
        calls++
        if (at(to) === undefined) missing.push(`${path.relative(src, file)}: ${raw}`)
      }
      for (const m of text.matchAll(/window\.ivstudio((?:\??\.[A-Za-z_$][\w$]*)+)/g)) check(keysOf(m[1]), m[0])
      for (const [name, base] of Object.entries(short)) {
        if (typeof at(base) === 'function') continue
        for (const m of text.matchAll(new RegExp(`(?<![\\w$.])${name.replace(/\$/g, '\\$')}((?:\\??\\.[A-Za-z_$][\\w$]*)+)`, 'g'))) check([...base, ...keysOf(m[1])], m[0])
      }
    }
  }
  look(path.join(src, 'renderer', 'src'))
  assert.ok(calls > 300, `only ${calls} calls found`)
  assert.deepEqual(missing, [])
})

for (const d of made) fs.rmSync(d, { recursive: true, force: true })
console.log(`\n${n - failed} of ${n} passed`)
if (failed) process.exit(1)
