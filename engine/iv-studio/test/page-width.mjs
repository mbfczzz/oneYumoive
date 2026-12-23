// Page width and whole posters (Matthew 2026-12-04: "We also still have a lot of blank space and the stuff gets cut
// off"): every page's column uses the window's width (no 1180/1440 cap below ultrawide), and a row of posters shows a
// whole number of them, sized to fill it, with the arrows moving one row's worth (PosterRails.jsx fitPosters/fitRow).
import assert from 'node:assert/strict'
import fs from 'node:fs'

let n = 0
const ok = async (name, fn) => (await fn(), n++, console.log('ok ', name))
const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8')
const rails = read('../src/renderer/src/components/PosterRails.jsx')
const css = read('../src/renderer/src/studio.css')

// fitPosters is plain arithmetic: lift it out of the component file and run it here
const src = rails.slice(rails.indexOf('export function fitPosters('), rails.indexOf('export function Rail('))
const fitPosters = new Function(`${src.replace('export ', '')}; return fitPosters`)()

await ok('a row fits whole posters, 2 to 6, at least the smallest size, filling it exactly', () => {
  for (const width of [600, 800, 1126, 1300, 1596, 2000, 2600]) {
    for (const min of [260, 290]) {
      const f = fitPosters(width, 14, min)
      assert.ok(f, `${width} fits two`)
      assert.ok(f.per >= 2 && f.per <= 6)
      assert.ok(f.w >= min || f.per === 6, `${width}/${min}: ${f.w} not under the smallest`)
      const used = f.per * f.w + (f.per - 1) * 14
      assert.ok(used <= width && width - used < f.per, `${width}/${min}: fills the row (${used})`)
    }
  }
  assert.equal(fitPosters(500, 14, 260), null, 'too narrow for two: the old one-and-a-peek sizes stay')
  assert.deepEqual(fitPosters(1596, 14, 260), { per: 5, w: 308 })
})

await ok('the row uses it: --poster-w on .sized, posters and slots take it, arrows move whole posters', () => {
  assert.match(rails, /className=\{`proj-rail-row \$\{fit \? 'sized' : ''\}`\} style=\{fit \? \{ '--poster-w': `\$\{fit\.w\}px` \} : undefined\}/)
  assert.match(rails, /fit\.per \* \(fit\.w \+ gap\)/)
  assert.match(rails, /useEffect\(look, \[count\]\)/, 'refits when posters arrive')
  assert.match(css, /\.proj-rail-row\.sized > \.proj-poster,\s*\.proj-rail-row\.sized > \.proj-poster-slot \{\s*flex: 0 0 var\(--poster-w\);/)
})

await ok('pages use the window width from 1180 up', () => {
  assert.match(css, /^\.page > div \{\s*max-width: 2600px;\s*\}/m)
  assert.doesNotMatch(css, /\.page > div \{\s*max-width: 1(180|440)px;/)
})

console.log(`\n${n} passed`)
