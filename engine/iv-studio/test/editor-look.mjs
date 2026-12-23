// The editor's visual upgrade (Matthew 2026-11-30: "the editor can use a visual upgrade with this new stuff like the
// other pages", then "One monitor, build it"), the bolder + New under the search ("can we make this more visible"),
// and pages that use an ultrawide window ("all this dead space on every page on the right"). Only the look changes:
// the same tools, keys and panels, and the same edit files and export.
import assert from 'node:assert/strict'
import fs from 'node:fs'

let n = 0
let failed = 0
async function ok(name, fn) {
  n++
  try {
    await fn()
    console.log(`ok ${name}`)
  } catch (err) {
    failed++
    console.log(`FAIL ${name} - ${err.stack || err.message}`)
  }
}
const read = (f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8')
const E = '../src/renderer/src/components/edit/'
const editor = read(`${E}Editor.jsx`)
const css = read('../src/renderer/src/studio.css')

await ok('one monitor: Source and Program share the middle, with tabs; the bin opens Source, the timeline Program', () => {
  assert.match(editor, /className=\{`ed ed-v2 \$\{focus \? 'ed-focus' : ''\}`\}/)
  assert.match(editor, /gridTemplateColumns: `\$\{layout\.bin\}px 6px minmax\(0, 1fr\) 6px \$\{layout\.insp\}px`/, 'three columns: bin, monitor, right panel')
  assert.match(editor, /<div className=\{`ed-monitors on-\$\{panel\}`\}>/)
  assert.equal((editor.match(/<MonitorTabs panel=\{panel\} setPanel=\{setPanel\} \/>/g) || []).length, 2, 'tabs on both monitors')
  assert.match(editor, /onSource=\{\(id\) => \(setSourceId\(id\), setPanel\('source'\)\)\}/)
  assert.match(editor, /<div className="ed-tl-wrap" onPointerDownCapture=\{\(\) => setPanel\('program'\)\}>/)
  assert.match(css, /\.ed-monitors\.on-program > \.ed-source,\s*\.ed-monitors\.on-source > \.ed-program \{\s*visibility: hidden;/, 'the hidden one stays loaded, so its keys and marks keep working')
  assert.match(read(`${E}SourceMonitor.jsx`), /\{tabs \|\| <span className="mono label">Source<\/span>\}/)
})

await ok('the toolbar: the same tools and keys, each action an icon button with its name for screen readers', () => {
  assert.match(editor, /\['select', 'Select', 'V'\],\s*\['razor', 'Razor', 'C'\],\s*\['ripple', 'Ripple', 'B'\],\s*\['roll', 'Roll', 'N'\]/)
  for (const label of ['Split', 'Delete', 'Ripple delete', 'Marker', 'Undo', 'Redo', 'Snap', 'Zoom out', 'Zoom in']) assert.match(editor, new RegExp(`aria-label="${label}"`), label)
  assert.match(editor, /addTrack\('video'\)[\s\S]*?addTrack\('audio'\)/, 'one + Track menu with both kinds')
  for (const label of ['Previous edit', 'Back one frame', 'Next edit', 'Forward one frame']) assert.match(editor, new RegExp(`aria-label="${label}"`), label)
  assert.match(editor, /<span className="ed-key mono">\{key\}<\/span>/)
})

await ok('the timeline: a tall V1, shot names and lengths on clips, icons for mute and solo, empty tracks say so', () => {
  const tl = read(`${E}Timeline.jsx`)
  assert.match(tl, /const laneHeight = \(t\) => \(t\.kind === 'text' \? 36 : t\.kind === 'video' \? \(t\.id === 'V1' \? 104 : 60\) : 48\)/)
  assert.match(tl, /const label = kind === 'text' \? c\.text\?\.content \|\| 'Title' : m \? m\.source\?\.label \|\| m\.label \|\| m\.name : 'Missing media'/)
  assert.match(tl, /className="tl-clip-dur mono"/)
  assert.match(tl, /sw\('muted', 'M', [^)]*\(M\)' : 'Mute \(M\)', <Speaker \/>\)/)
  assert.match(tl, /sw\('solo', 'S', 'Solo: hear only soloed tracks \(S\)', <Phones \/>\)/)
  assert.match(tl, /className="tl-drop small"/)
  assert.match(css, /\.ed-v2 \.tl-playhead::before \{/)
})

await ok('the bin and the right panel: shot names, the clip’s card, and the colour match on or off', () => {
  const bin = read(`${E}ProjectBin.jsx`)
  assert.match(bin, /export const nameOf = \(m\) => m\?\.source\?\.label \|\| m\?\.label \|\| m\?\.name \|\| 'Clip'/)
  assert.match(bin, /`\$\{nameOf\(m\)\} \$\{m\.name\}`\.toLowerCase\(\)/, 'search finds either name')
  const insp = read(`${E}Inspector.jsx`)
  assert.match(insp, /className="ed-clip-card"/)
  assert.match(insp, /\(clip\.grade \|\| clip\.gradeKept\) &&/, 'only for a clip the editor matched')
  assert.match(insp, /set\(\{ grade: undefined, gradeKept: clip\.grade \}\)/, 'As shot keeps the match to put back')
  assert.match(insp, /set\(\{ grade: clip\.gradeKept, gradeKept: undefined \}\)/)
  assert.match(editor, /\{selClip \? 'Clip' : 'Edit settings'\}/)
})

await ok('+ New under the search is a bold red button on every page that has one', () => {
  assert.match(css, /\.stage-alt \.btn \{\s*min-height: 46px;[\s\S]*?background: var\(--red\);/)
  assert.match(read('../src/renderer/src/components/AudioQuick.jsx'), /<div className="stage-alt">/)
})

await ok('wide and ultrawide: pages use the width; a render in Live preview at the right keeps its own room, the idle pill doesn’t', () => {
  assert.match(css, /^\.page > div \{\s*max-width: 2600px;\s*\}/m)
  assert.doesNotMatch(css, /\.page > div \{\s*max-width: 1(180|440)px;/, 'no narrower cap between 1180 and 2100')
  assert.match(css, /@media \(min-width: 2100px\) \{\s*body\.pip-right \.page > div \{\s*max-width: min\(2600px, calc\(100% - var\(--pip-room, 400px\)\)\);/)
  const pip = read('../src/renderer/src/components/LivePip.jsx')
  assert.match(pip, /document\.body\.classList\.toggle\('pip-right', busy && corner\.endsWith\('r'\)\)/)
  assert.match(pip, /const busy = !!item/)
  assert.ok(pip.indexOf('const busy = !!item') > pip.indexOf('const shown ='), 'the hook sits after what it reads')
})

await ok('no em dashes in the new words', () => {
  const block = css.slice(css.indexOf("/* ---------- The editor's visual upgrade"))
  assert.doesNotMatch(block, /—/)
  assert.doesNotMatch(editor.slice(editor.indexOf("// The editor's icons"), editor.indexOf('const TOOLS = [')), /—/)
})

console.log(`\npassed ${n - failed}, failed ${failed}`)
process.exit(failed ? 1 : 0)
