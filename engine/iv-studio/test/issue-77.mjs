// GitHub #77's fixes, without Electron or ComfyUI:
//   no shot names the voice sample (H3 read that line aloud); silent ones are told nobody speaks and what is heard
//   instead, and writers start lines at once and fill the shot (sequence.js, prompter.js, server.js, agent-guide.md)
//   the writers are told the shot's length, and the agent's story tool uses the sequence's own (prompter.js, server.js)
//   a finish that names no enhancer uses the person's usual one, SeedVR2 where DLSS 5 can't run (speed.js, studio.js),
//   with an Enhancer choice in Settings → Your PC
//   sequences offer 4 or 8 steps
//   node test/issue-77.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { SILENT_LINE, silentTalk, speaks, takeScript } from '../src/service/sequence.js'
import { systemPrompt } from '../src/service/prompter.js'
import { ENHANCER_CHOICES, applyFinishSpeed, savedEnhancer, withEnhancer } from '../src/service/speed.js'
import { Studio } from '../src/service/studio.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const src = (p) => fs.readFileSync(path.join(here, '..', 'src', p), 'utf8')

let n = 0
const ok = async (name, fn) => {
  await fn()
  n++
  console.log(`ok  ${name}`)
}

// ---------- the voice sample on silent shots ----------
const seq = {
  character: 'tess',
  takeKind: 'refs',
  shots: [
    { prompt: '{char} walks into the kitchen and says: <d>[English] Morning.</d>' },
    { prompt: '{char} looks out of the window.' },
    { prompt: 'Rain on the glass. No one speaks.' },
    { prompt: '{char} turns and answers: <d>[English] Not today.</d>' }
  ]
}
await ok('the voice is never named in the text; silent shots are told no one speaks and what is heard', () => {
  const sent = takeScript(seq, { pictures: ['face.png'], voice: 'voice.wav', selfVoice: false })
  // 2026-12-04 real takes: H3 read "{char}'s voice is the voice in <Audio 1>." aloud, so no shot carries it
  assert.ok(sent.every((t) => !/<Audio 1>|voice is the voice/.test(t)))
  assert.match(sent[0], /^\{char\} looks like the person in <Picture 1>\.\n\n\{char\} walks/)
  assert.ok(sent[1].startsWith('{char} looks like the person in <Picture 1>. ' + SILENT_LINE))
  assert.match(SILENT_LINE, /lips stay pressed shut/)
  assert.match(SILENT_LINE, /sounds and quiet breathing are heard/)
  assert.match(sent[3], /^\{char\} looks like the person in <Picture 1>\.\n\n\{char\} turns/)
})
await ok('a voice sample alone: a speaking shot goes as written, with no binding line', () => {
  const sent = takeScript(seq, { pictures: [], voice: 'voice.wav', selfVoice: false })
  assert.equal(sent[0], seq.shots[0].prompt)
  assert.ok(sent[1].startsWith(SILENT_LINE))
})
await ok('a silent shot that already says nobody speaks is not told twice', () => {
  const sent = takeScript(seq, { pictures: [], voice: 'voice.wav', selfVoice: false })
  assert.doesNotMatch(sent[2], /<Audio 1>/)
  assert.equal(sent[2].split(/no one speaks/i).length, 2)
})
await ok("keeping shot 1's voice: later silent shots get no voice either", () => {
  const sent = takeScript(seq, { pictures: [], voice: null, selfVoice: true })
  assert.doesNotMatch(sent[0], /<Audio 1>|No one speaks in this shot/)
  assert.ok(sent[1].startsWith(SILENT_LINE))
  assert.doesNotMatch(sent[3], /<Audio 1>|No one speaks in this shot/)
})
await ok('pictures only, or a plain take: no voice line and no silent line', () => {
  const pics = takeScript(seq, { pictures: ['a.png'], voice: null, selfVoice: false })
  assert.ok(pics.every((t) => !/<Audio 1>|No one speaks in this shot/.test(t)))
  const plain = takeScript({ ...seq, takeKind: 'plain' }, null)
  assert.deepEqual(plain, seq.shots.map((s) => s.prompt))
})
await ok('sequence writers start lines at once and fill the shot; silent shots say what is heard', () => {
  const p = systemPrompt({ seconds: 10, sequence: true })
  assert.match(p, /for about one second/)
  assert.match(p, /line starts within the first second or two and the talking carries through most of the shot/)
  assert.match(p, /time left without words gets filled with stray speech/)
  assert.match(p, /write what is heard instead/)
  assert.doesNotMatch(p, /quiet for (about )?two seconds|two seconds to spare/)
  const guide = fs.readFileSync(path.join(here, '..', 'resources', 'agent-guide.md'), 'utf8')
  for (const text of [src('service/prompter.js'), src('mcp/server.js'), src('renderer/src/components/Sequences.jsx'), guide]) {
    assert.doesNotMatch(text, /stays? quiet (for )?(about |~)?(two seconds|2 s)|voice is the voice in <Audio 1>/)
  }
})
await ok('a silent shot that has someone talking is caught for the note', () => {
  assert.equal(speaks('<d>[English] Hi.</d>'), true)
  assert.equal(silentTalk('{char} talks quietly to herself at the sink.'), 'talks')
  assert.equal(silentTalk('Her lips move as she reads.'), 'lips move')
  assert.equal(silentTalk('{char} looks out of the window.'), null)
  assert.equal(silentTalk('No one speaks. She waits.'), null)
  assert.equal(silentTalk('She says: <d>[English] Hi.</d>'), null)
})
await ok('the sequence window shows the note under silent shots', () => {
  const s = src('renderer/src/components/Sequences.jsx')
  assert.match(s, /import \{ silentTalk, speaks \} from '\.\.\/\.\.\/\.\.\/service\/sequence'/)
  assert.match(s, /sent\?\.voiced && shot\.prompt\.trim\(\) && !speaks\(shot\.prompt\)/)
  assert.match(s, /voiced: view\.take\?\.kind === 'refs'/)
})

// ---------- the shot's length ----------
await ok('a 15 s shot is said to be 15 s, against the 10 s example', () => {
  const p = systemPrompt({ seconds: 15, sequence: true })
  assert.match(p, /The video is 15 seconds long\./)
  assert.match(p, /The example above is 10 seconds; only its shape carries over\. Fill all 15 seconds\./)
  assert.match(p, /This shot is exactly 15 seconds: budget about 27 spoken words at most\./)
  const ten = systemPrompt({ seconds: 10, sequence: true })
  assert.doesNotMatch(ten, /The example above is 10 seconds/)
  assert.match(ten, /budget about 15 spoken words/)
  assert.doesNotMatch(systemPrompt({ seconds: 5 }), /This shot is exactly/)
})
await ok('every writer request carries the length', () => {
  const p = src('service/prompter.js')
  assert.match(p, /let user = `Idea: \$\{withName\(idea, character\)\}\\n\\n\$\{lengthLine\(seconds\)\}`/)
  assert.match(p, /each \$\{Math\.round\(seconds\)\} seconds long\./)
})
await ok("the agent's story tool writes for the sequence's own length", () => {
  const s = src('mcp/server.js')
  const tool = s.slice(s.indexOf("tool('write_shots_from_story'"), s.indexOf("tool('get_job'"))
  assert.match(tool, /sequenceId: z\.string\(\)\.optional\(\)/)
  assert.doesNotMatch(tool, /\.default\(10\)/)
  assert.match(tool, /seconds: args\.seconds \?\? seq\?\.shotSeconds \?\? 10/)
  assert.match(tool, /character: args\.character \?\? seq\?\.character \?\? 'tess'/)
})

// ---------- the enhancer ----------
await ok('the saved enhancer: the picked one, else DLSS 5 only on Windows with NVIDIA', () => {
  assert.deepEqual(ENHANCER_CHOICES, ['dlss', 'seedvr2'])
  assert.equal(savedEnhancer({ shotPrefs: { enhancer: 'seedvr2' }, hardware: { gpu: 'NVIDIA GeForce RTX 4090 · 24 GB' } }), 'seedvr2')
  assert.equal(savedEnhancer({ shotPrefs: { enhancer: 'dlss' } }), 'dlss')
  assert.equal(savedEnhancer({ hardware: { gpu: 'AMD Radeon RX 7900 XTX · 24 GB' } }), 'seedvr2')
  assert.equal(savedEnhancer({ hardware: { gpu: 'NVIDIA GeForce RTX 3060 · 12 GB' } }), 'dlss')
  assert.equal(savedEnhancer({}), 'dlss')
  assert.equal(savedEnhancer({}, 'darwin'), 'seedvr2')
  assert.equal(savedEnhancer({}, 'linux'), 'seedvr2')
  assert.equal(savedEnhancer({ shotPrefs: { enhancer: 'bogus' }, hardware: { gpu: 'Intel Arc A770' } }), 'seedvr2')
})
await ok('a finish naming its enhancer keeps it; one that names none gets the saved one', () => {
  assert.deepEqual(withEnhancer({ candidate: 2 }, 'seedvr2', { resolution: 1440 }), { candidate: 2, enhancer: 'seedvr2', enhanceResolution: 1440 })
  assert.deepEqual(withEnhancer({ enhancer: 'dlss' }, 'seedvr2'), { enhancer: 'dlss' })
  assert.deepEqual(withEnhancer({ enhancer: 'none' }, 'seedvr2'), { enhancer: 'none' })
  assert.deepEqual(withEnhancer({}, 'dlss'), { enhancer: 'dlss' })
  assert.deepEqual(withEnhancer({ enhanceResolution: 1080 }, 'seedvr2', { resolution: 1440 }), { enhanceResolution: 1080, enhancer: 'seedvr2' })
  // Comfy Cloud has no SeedVR2: left to the finish's own default
  assert.deepEqual(withEnhancer({ candidate: 1 }, 'seedvr2', { hosted: true }), { candidate: 1 })
  assert.deepEqual(withEnhancer(null, 'seedvr2'), { enhancer: 'seedvr2' })
})
await ok("Film mode's finish (no enhancer named) gets SeedVR2 on an AMD PC", () => {
  const studio = Object.create(Studio.prototype)
  studio.comfy = { hosted: false }
  studio.enhancerPrefs = () => ({ enhancer: savedEnhancer({ hardware: { gpu: 'AMD Radeon RX 7800 XT · 16 GB' } }, 'win32'), resolution: null })
  const film = { candidate: 1, megapixels: 2, upscale2x: false, fps: 0, audio: 'pass' }
  const f = studio.usualEnhancer(film)
  assert.equal(f.enhancer, 'seedvr2')
  // the speed preset then leaves a SeedVR2 finish's size alone, as Create's SeedVR2 finals are
  assert.equal(applyFinishSpeed(f, 'balanced').megapixels, 2)
  // without the hook (an older caller) nothing changes
  const bare = Object.create(Studio.prototype)
  bare.comfy = { hosted: false }
  assert.deepEqual(bare.usualEnhancer(film), film)
})
await ok('every H3 finish and finish estimate goes through the usual enhancer', () => {
  const s = src('service/studio.js')
  assert.match(s, /applyFinishSpeed\(this\.usualEnhancer\(given\), speed/)
  assert.match(s, /return planFinish\(source\.plan, this\.usualEnhancer\(finish\)\)\.resolved/)
  assert.match(s, /out\.finish = planFinish\(plan, this\.usualEnhancer\(\{ candidate: 1, \.\.\.\(finish \|\| \{\}\) \}\)\)\.resolved/)
  for (const f of ['main/index.js', 'mcp/server.js']) assert.match(src(f), /studio\.enhancerPrefs = \(\) => \{/, f)
  const tool = src('mcp/server.js')
  assert.match(tool, /enhancer: z\.enum\(\['dlss', 'seedvr2'\]\)\.optional\(\)/)
  assert.match(tool, /enhanceResolution: z\.union\(\[z\.literal\(1080\), z\.literal\(1440\), z\.literal\(2160\)\]\)\.optional\(\)/)
})
await ok('Settings → Your PC has the Enhancer choice, saved with the shot defaults', () => {
  const s = src('renderer/src/components/Settings.jsx')
  assert.match(s, /<SetField label="Enhancer"/)
  assert.match(s, /settings\.set\(\{ enhancer: id \}\)/)
  const m = src('main/index.js')
  assert.match(m, /if \('enhancer' in safe\) \{/)
  assert.match(m, /if \(ENHANCER_CHOICES\.includes\(e\)\) safe\.shotPrefs = \{ \.\.\.\(readSettings\(BASE\)\.shotPrefs \|\| \{\}\), enhancer: e \}/)
})

// ---------- 4 or 8 steps ----------
await ok('sequences offer 4 or 8 steps, and the estimate follows them', () => {
  const s = src('renderer/src/components/Sequences.jsx')
  assert.match(s, /<Seg value=\{seq\.steps\} options=\{\[\[8, '8 · best'\], \[4, '4 · quicker'\]\]\} onChange=\{\(steps\) => edit\(\{ steps \}\)\} \/>/)
  assert.match(s, /estimateMinutes\(total, seq\.megapixels, seq\.steps\)/)
  assert.match(src('service/studio.js'), /'shotSeconds', 'steps', 'seed'/)
})

console.log(`\n${n} passed`)
