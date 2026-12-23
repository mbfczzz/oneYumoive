// A commercial in Projects (wizard plan W2, src/service/adbrief.js and productions.js): the brief, where it runs,
// the call to action, the ad writer's rules, and the check that an ad says nothing the person didn't. A stand-in writer;
// nothing is filmed or spent. node test/commercial.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { AD_BEATS, AD_RULES, adBrief, adLogline, adUser, beatsOf, ctaLine, inventedClaims, PLATFORMS } from '../src/service/adbrief.js'
import { Productions, withRoom } from '../src/service/productions.js'
import { referenceLabels, seedanceSystem } from '../src/service/seedwriter.js'
import { applyOps } from '../src/service/timeline.js'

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
const KILN = { product: { name: 'Kiln Club', what: 'pottery classes for beginners in Leeds' }, cta: { action: 'visit', words: 'Book a class at', link: 'kilnclub.co.uk' } }

await ok('the brief is tidied: platforms, calls to action, two brand colours, eight photos at most', () => {
  const a = adBrief({ platform: 'nope', cta: { action: 'nope' }, brand: { colors: ['#ff0000', 'red', '#00FF00', '#0000ff'] }, product: { pictures: Array.from({ length: 12 }, (_, i) => `p${i}.jpg`) } })
  assert.equal(a.platform, 'reels')
  assert.equal(a.cta.action, 'visit')
  assert.equal(a.cta.words, 'Find out more at')
  assert.deepEqual(a.brand.colors, ['#ff0000', '#00FF00'])
  assert.equal(a.product.pictures.length, 8)
  assert.equal(PLATFORMS.youtube.aspect, '16:9')
  assert.equal(PLATFORMS.feed.aspect, '1:1')
  assert.equal(adLogline(KILN), 'A commercial for Kiln Club: pottery classes for beginners in Leeds.')
  assert.equal(ctaLine(KILN), 'Book a class at kilnclub.co.uk')
})

await ok('the writer is told the five parts, the call to action word for word, and to invent nothing', () => {
  assert.match(AD_RULES, /the hook .*the moment or the problem, the product in use, the payoff, and the call to action/)
  assert.match(AD_RULES, /Use ONLY the facts the person gave about the product\. Never invent claims, numbers, percentages, prices, discounts/)
  assert.match(AD_RULES, /urgency and scarcity/)
  assert.match(AD_RULES, /The call to action is said exactly in the words given/)
  assert.match(AD_RULES, /No on-screen text, captions, logos or slogans in the beats/)
  const u = adUser({ ad: KILN, targetSeconds: 15 }, 4)
  assert.match(u, /^Product: Kiln Club\nWhat it is, in the person's words: pottery classes for beginners in Leeds\nCall to action, word for word: Book a class at kilnclub\.co\.uk\nWhere it runs: Instagram Reels \(9:16\)\nBeats: exactly 4 in all, for about 15 seconds\.$/)
})

await ok('an ad that says what you never told us is caught; your own words are not', () => {
  const bad = inventedClaims('The best class in town, 50% off today only! Rated 5 stars. Money-back guarantee. Trusted by thousands of potters.', KILN)
  assert.deepEqual(bad.map((c) => c.words), ['50%', '5 stars', '% off', 'best', 'Money-back', 'guarantee', 'Rated', 'Trusted by', 'thousands of', 'today only'])
  assert.deepEqual([...new Set(bad.map((c) => c.what))], ['a number or price', 'an offer', 'a superlative', 'a guarantee', 'proof or praise', 'urgency or scarcity'])
  assert.deepEqual(inventedClaims('Tess lifts her first bowl off the wheel and laughs. Book a class at kilnclub.co.uk', KILN), [])
  // the person's own facts are allowed: they said "free" and "best" themselves
  assert.deepEqual(inventedClaims('The best free tasting in York.', { product: { name: 'Bean', what: 'the best free tasting in York' } }), [])
})

await ok('a commercial is its own kind: its brief sets the shape and the idea; a film has no brief', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-ad-'))
  const films = new Productions({ dataDir: dir, studio: () => ({ characters: () => [], listJobs: () => [] }) })
  let p = films.create({ kind: 'ad' })
  assert.equal(p.kind, 'ad')
  assert.equal(p.name, 'Untitled commercial')
  assert.equal(p.aspect, '9:16')
  assert.equal(p.targetSeconds, 15)
  p = films.update(p.id, { ad: { ...KILN, platform: 'youtube' } })
  assert.equal(p.aspect, '16:9', 'YouTube makes it widescreen')
  assert.equal(p.logline, 'A commercial for Kiln Club: pottery classes for beginners in Leeds.')
  p = films.update(p.id, { ad: { brand: { colors: ['#112233'] } } })
  assert.deepEqual(p.ad.brand.colors, ['#112233'])
  assert.equal(p.ad.product.name, 'Kiln Club', 'a brand change keeps the product')
  assert.equal(films.list()[0].kind, 'ad')
  const f = films.create({ name: 'A film' })
  assert.equal(f.kind, 'short')
  assert.throws(() => films.update(f.id, { ad: KILN }), /Only a commercial has a product brief/)
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('Write it for me: the ad writer gets the brief; a draft with invented claims is asked again, and anything left is shown', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-ad-'))
  const films = new Productions({ dataDir: dir, studio: () => ({ characters: () => [], listJobs: () => [], gpuBusy: async () => false }) })
  const asked = []
  const script = (lines) => ({ title: 'X', scenes: [{ place: 'Pottery studio', time: 'DAY', inside: true, looks: 'Brick walls.', beats: lines.map((t) => ({ kind: 'action', action: t, speaker: '', delivery: '', words: '' })) }] })
  let p = films.create({ kind: 'ad' })
  await assert.rejects(films.draftScript(p.id), /Say what you’re selling and what it does first/)
  films.update(p.id, { ad: KILN })
  // first draft: "the best", "50% off"; second: only "the best"
  const drafts = [script(['The best class in town.', 'Half the price: 50% off.', 'Tess laughs.']), script(['The best class in town.', 'Tess lifts her first bowl.', 'Book a class at kilnclub.co.uk'])]
  films.askWriter = async (writer, a) => (asked.push(a), drafts.shift())
  p = await films.draftScript(p.id)
  assert.equal(asked.length, 2)
  assert.equal(asked[0].system, AD_RULES)
  assert.match(asked[0].user, /^Product: Kiln Club/)
  assert.match(asked[1].user, /Your last draft said things the person never told you: "50%" \(a number or price\), "% off" \(an offer\), "best" \(a superlative\)\. Write it again without them\./)
  assert.deepEqual(p.script.claims.map((c) => c.words), ['best'], 'what the writer kept is shown, not hidden')
  assert.equal(p.name, 'Untitled commercial', 'the writer’s title doesn’t rename it')
  // a hand edit is checked again on save
  p = films.setScript(p.id, 'INT. POTTERY STUDIO - DAY\n\nTess lifts her first bowl. Book a class at kilnclub.co.uk\n')
  assert.deepEqual(p.script.claims, [])
  fs.rmSync(dir, { recursive: true, force: true })
})

// a commercial with a product photo, a shot that shows it and one that doesn't, ready to film or cut
function adFilm() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-ad2-'))
  const photo = path.join(dir, 'kiln.jpg')
  const logo = path.join(dir, 'logo.png')
  fs.writeFileSync(photo, 'jpg')
  fs.writeFileSync(logo, 'png')
  const jobs = {}
  const studio = { characters: () => [], listJobs: (pid) => jobs[pid] || [], refreshJob: async () => {}, gpuBusy: async () => false, createProject: (name) => ({ id: `proj-${name.length}-${Object.keys(jobs).length}`, name }), getProject: (pid) => ({ id: pid }), resourcesDir: dir }
  const runs = []
  const edits = {
    ffmpeg: 'ffmpeg',
    saved: {},
    run: async (args) => (runs.push(args), fs.writeFileSync(args.at(-1), 'png')),
    create(name) {
      const e = { id: 'e1', name, clips: [], media: {}, settings: {} }
      this.saved.e1 = e
      return e
    },
    get(id) {
      if (!this.saved[id]) throw new Error('no edit')
      return JSON.parse(JSON.stringify(this.saved[id]))
    },
    addMedia: async (file) => ({ id: path.basename(file).replace(/\W/g, ''), path: file, kind: /\.png$/.test(file) ? 'image' : 'video', duration: /\.png$/.test(file) ? 0 : 5 }),
    write(e) {
      this.saved[e.id] = JSON.parse(JSON.stringify(e))
      return e
    }
  }
  const films = new Productions({ dataDir: dir, studio: () => studio, edits, localCopy: async (o) => o.path })
  let p = films.create({ kind: 'ad', ad: { ...KILN, product: { ...KILN.product, pictures: [photo] }, brand: { logo, colors: ['#1d3b5c', '#f4ecdc'] } } })
  const sc = p.scenes.length ? p.scenes[0] : null
  p = films.setScript(p.id, 'INT. POTTERY STUDIO - DAY\n\nTess works the wheel.\n')
  const sid = p.scenes[0].id
  p = films.editShot(p.id, sid, null, { add: true, action: 'Tess shapes a bowl on the wheel.', seconds: 5, prompt: 'integrated_multimodal_description: [Shot 1] Tess shapes a bowl.' })
  p = films.editShot(p.id, sid, p.scenes[0].shots[0].id, { add: true, action: 'A beginner proudly holds up her first Kiln Club bowl.', speaker: 'Tess', line: 'I made this.', seconds: 5, prompt: 'integrated_multimodal_description: [Shot 1] She holds up her bowl.' })
  p = films.editShot(p.id, sid, p.scenes[0].shots[1].id, { add: true, action: 'The studio at dusk, lights on.', seconds: 5, prompt: 'integrated_multimodal_description: [Shot 1] The studio at dusk.' })
  return { dir, films, p: films.get(p.id), sid, photo, logo, jobs, edits, runs, sc }
}

await ok('the product comes along in the shots that show it: named, or the last shot', () => {
  const { dir, films, p, photo } = adFilm()
  const [a, b, c] = p.scenes[0].shots
  assert.deepEqual(films.productIn(p, a), [], 'a shot that doesn’t show it')
  assert.deepEqual(films.productIn(p, b), [{ name: 'Kiln Club', file: photo }], 'it names Kiln Club')
  assert.deepEqual(films.productIn(p, c).map((x) => x.file), [photo], 'the last shot carries the call to action')
  assert.deepEqual(films.productIn({ ...p, kind: 'short' }, b), [], 'only a commercial has a product')
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('an H3 shot names the product as its own subject, kept exactly, after the people', async () => {
  const text = withRoom('integrated_multimodal_description: [Shot 1] She holds up her bowl.', { place: 'Pottery studio', people: ['Theo'], sketch: true, room: true, things: [{ name: 'Kiln Club' }] })
  assert.match(text, /<Subject 2> is Theo, the person in <Picture 3>\.\n<Subject 3> is Kiln Club, the product in <Picture 4>\./)
  assert.match(text, /<Subject 3> \(appears in \[Shot 1\]\): fully_preserved - Kiln Club exactly as in the photo: its shape, colours, label and logo/)
  const { dir, films, p, photo } = adFilm()
  const { input } = await films.shotRequest(p.id, p.scenes[0].shots[1].id, { fromSketch: false, room: false, previs: false })
  assert.equal(input.mode, 'reference')
  assert.deepEqual(input.media.map((m) => m.file), [photo])
  assert.match(input.prompt, /<Subject 1> is Kiln Club, the product in <Picture 1>\./)
  const plain = await films.shotRequest(p.id, p.scenes[0].shots[0].id, { fromSketch: false, room: false, previs: false })
  assert.equal(plain.input.mode, 'text', 'a shot without the product stays as it was')
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('a MAGI-2 or Seedance shot gets the product photo as a named reference too', async () => {
  const { dir, films, p, photo, sid } = adFilm()
  const shot = p.scenes[0].shots[1]
  films.editShot(p.id, sid, shot.id, { video: { engine: 'seedance', payer: 'plan' } })
  const asked = []
  films.seedWriter = async (a) => (asked.push(a), 'prompt')
  films.writer = () => ({ engine: 'claude' })
  await films.writeShotPrompt(p.id, sid, shot.id)
  assert.deepEqual(asked[0].media, [{ kind: 'picture', file: photo, what: 'the product: Kiln Club, kept exactly as in the photo' }])
  // the writer is told the photo is the product, never the person (real run 2026-11-30: "@image1 defines Tess's body ...
  // and wardrobe" with @image1 the mug)
  const told = seedanceSystem({ ...asked[0], labels: referenceLabels(asked[0]) })
  assert.match(told, /@image1: the product: Kiln Club, kept exactly as in the photo/)
  assert.doesNotMatch(told, /the person's picture/)
  assert.match(asked[0].idea, /The product's photo shows Kiln Club: keep it exactly as it is\./)
  assert.deepEqual(films.get(p.id).scenes[0].shots[1].promptRefs.map((r) => r.what), ['the product: Kiln Club, kept exactly as in the photo'])
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('the cut: captions on a vertical commercial, then the end card with the call to action as real text; a rebuild keeps one of each', async () => {
  const { dir, films, p, jobs, edits, runs, logo } = adFilm()
  // every shot has a take
  films.patch(p.id, (q) => q.scenes[0].shots.forEach((sh, i) => (sh.projectId = `pj${i}`)))
  for (const i of [0, 1, 2]) jobs[`pj${i}`] = [{ id: `j${i}`, kind: 'previews', status: 'success', createdAt: '2026-11-30', outputs: [{ kind: 'preview', candidate: 1, path: path.join(dir, `take${i}.mp4`) }] }]
  const r = await films.roughCut(p.id)
  assert.equal(r.placed, 3)
  assert.equal(r.seconds, 18, 'three 5 s shots and a 3 s end card')
  const e = edits.saved.e1
  const v1 = e.clips.filter((c) => c.track === 'V1').sort((x, y) => x.start - y.start)
  assert.equal(v1.length, 4)
  assert.equal(e.media[v1[3].media].kind, 'image', 'the end card')
  assert.deepEqual([v1[3].start, v1[3].out], [15, 3])
  const card = runs.at(-1)
  assert.ok(card.includes('color=c=0x1d3b5c:s=1080x1920:d=1'), 'the brand colour, vertical')
  assert.ok(card.includes(logo), 'with the logo')
  const titles = e.clips.filter((c) => c.track === 'T1').sort((x, y) => x.start - y.start)
  assert.deepEqual(titles.map((t) => [t.text.content, t.start, t.text.position]), [['I made this.', 5, 'lower'], ['Book a class at kilnclub.co.uk', 15.3, 'lower']])
  assert.equal(titles[1].text.color, '#f4ecdc', 'the call to action in the second brand colour')
  assert.equal(titles[0].text.box, true)
  // the person adds a title of their own; a rebuild keeps theirs and doesn't double ours
  edits.saved.e1.clips.push({ id: 'mine', track: 'T1', media: null, start: 1, in: 0, out: 2, fadeIn: 0, fadeOut: 0, text: { content: 'Mine', size: 8, position: 'top', color: '#ffffff', box: false } })
  await films.roughCut(p.id)
  const after = edits.saved.e1.clips.filter((c) => c.track === 'T1').map((t) => t.text.content).sort()
  assert.deepEqual(after, ['Book a class at kilnclub.co.uk', 'I made this.', 'Mine'])
  // a film's cut has neither
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('Start from my website fills what’s still empty with the site’s own name, words, pictures, logo and colours', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-ad3-'))
  const seen = []
  const films = new Productions({
    dataDir: dir,
    studio: () => ({ characters: () => [], listJobs: () => [] }),
    capture: async (url, outDir) => (seen.push([url, outDir]), { url: 'https://www.kilnclub.co.uk/', siteName: 'Kiln Club | Pottery in Leeds', description: 'Friendly pottery classes for complete beginners.', images: [{ file: path.join(dir, 'logo-img.png'), src: 'https://kilnclub.co.uk/logo.png', alt: 'Kiln Club logo' }, { file: path.join(dir, 'a.jpg') }, { file: path.join(dir, 'b.jpg') }], captures: [{ name: 'hero', file: 'h.png' }, { name: 'logo', file: path.join(dir, 'logo.png') }], colors: ['rgb(29, 59, 92)', '#fff'], fonts: ['"Montserrat", sans-serif'], capturedAt: '2026-11-30T12:00:00Z' })
  })
  let p = films.create({ kind: 'ad' })
  p = films.update(p.id, { ad: { cta: { words: 'Book a class at' } } })
  p = await films.fromWebsite(p.id, 'kilnclub.co.uk')
  assert.deepEqual(seen[0], ['kilnclub.co.uk', path.join(dir, 'productions', p.id, 'site')])
  assert.equal(p.ad.product.name, 'Kiln Club')
  assert.equal(p.ad.product.what, 'Friendly pottery classes for complete beginners.')
  assert.deepEqual(p.ad.product.pictures, [path.join(dir, 'a.jpg'), path.join(dir, 'b.jpg')])
  assert.equal(p.ad.cta.link, 'kilnclub.co.uk')
  assert.equal(p.ad.cta.words, 'Book a class at', 'the person’s own words stay')
  assert.deepEqual(p.ad.brand, { logo: path.join(dir, 'logo.png'), colors: ['#1d3b5c', '#ffffff'], font: 'Montserrat' })
  assert.deepEqual(p.ad.site, { url: 'https://www.kilnclub.co.uk/', capturedAt: '2026-11-30T12:00:00Z' })
  assert.equal(p.logline, 'A commercial for Kiln Club: Friendly pottery classes for complete beginners.')
  // a later change keeps where it came from
  p = films.update(p.id, { ad: { platform: 'youtube' } })
  assert.equal(p.ad.site.url, 'https://www.kilnclub.co.uk/')
  const noWindow = new Productions({ dataDir: dir, studio: () => ({ characters: () => [], listJobs: () => [] }) })
  await assert.rejects(noWindow.fromWebsite(p.id, 'x.com'), /needs the IV Studio window/)
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('titles can sit "lower", above a vertical app’s buttons, in the editor, the export and for agents', () => {
  const r = applyOps({ clips: [], media: {} }, [{ op: 'add_title', content: 'Book now', position: 'lower' }])
  assert.equal(r.clips[0].text.position, 'lower')
  assert.throws(() => applyOps({ clips: [], media: {} }, [{ op: 'add_title', content: 'x', position: 'middle' }]), /top, center, lower or bottom/)
  const read = (f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8')
  assert.match(read('../src/service/edits.js'), /lower: `h\*0\.74-text_h`/)
  assert.match(read('../src/renderer/src/components/edit/Preview.jsx'), /lower: H \* 0\.74 - block/)
  assert.match(read('../src/renderer/src/components/edit/Inspector.jsx'), /\['top', 'center', 'lower', 'bottom'\]/)
  assert.equal(read('../src/mcp/server.js').match(/z\.enum\(\['top', 'center', 'lower', 'bottom'\]\)/g).length, 3)
})

await ok('the builder’s five lanes: each shot’s own, else the first is the hook, the last the call to action, the product where it shows', () => {
  assert.deepEqual(AD_BEATS.map((b) => b.id), ['hook', 'moment', 'product', 'payoff', 'cta'])
  const shots = [{ action: 'A muddy pair of hands.' }, { action: 'A beginner frowns at a lopsided pot.' }, { action: 'Kiln Club’s teacher shows her the wheel.' }, { action: 'She laughs at her first bowl.' }, { action: 'Bowls on a shelf.' }, { action: 'The studio door.' }]
  assert.deepEqual(beatsOf(shots, KILN), ['hook', 'moment', 'product', 'product', 'payoff', 'cta'])
  assert.deepEqual(beatsOf([{ action: 'x' }, { action: 'y', beat: 'payoff' }], KILN), ['hook', 'payoff'], 'a shot’s own lane wins')
  assert.deepEqual(beatsOf([{ action: 'x' }], KILN), ['hook'])
})

await ok('a shot keeps its lane, a new hook goes first, and a lane can be cleared', () => {
  const { dir, films, p, sid } = adFilm()
  const ids = p.scenes[0].shots.map((x) => x.id)
  let q = films.editShot(p.id, sid, ids[0], { beat: 'moment' })
  assert.equal(q.scenes[0].shots[0].beat, 'moment')
  q = films.editShot(p.id, sid, null, { add: true, first: true, action: 'Clay spins.', seconds: 3, beat: 'hook' })
  assert.deepEqual([q.scenes[0].shots[0].action, q.scenes[0].shots[0].beat], ['Clay spins.', 'hook'])
  q = films.editShot(p.id, sid, ids[0], { beat: null })
  assert.equal(q.scenes[0].shots.find((x) => x.id === ids[0]).beat, undefined)
  q = films.editShot(p.id, sid, ids[1], { beat: 'nope' })
  assert.equal(q.scenes[0].shots.find((x) => x.id === ids[1]).beat, undefined)
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('the commercial’s storyboard is its own builder: lanes, the end-card tile, the phone preview and the length bar', () => {
  const src = fs.readFileSync(new URL('../src/renderer/src/components/Projects.jsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
  assert.match(src, /\{v\.kind === 'ad' && v\.scenes\.length > 0 && <AdLanes /)
  assert.match(src, /\{v\.kind !== 'ad' && v\.scenes\.map\(\(sc, k\) => \(/)
  const lanes = src.slice(src.indexOf('function AdLanes('), src.indexOf('// ---------- 4 · Storyboard'))
  for (const want of [/AD_BEATS\.map\(\(bt, n\) =>/, /onDrop=\{drop\(bt\.id\)\}/, /className="ad-endcard"/, /className=\{`ad-phone /, /className="ad-length-goal"/, /<BrandKit v=\{v\} act=\{act\} \/>/]) assert.match(lanes, want)
  assert.match(src, /<span className="shot-q">Which part of the ad\?<\/span>/)
})

await ok('the window: Commercial makes one, its own questions and brand kit, and the claims warning', () => {
  const src = fs.readFileSync(new URL('../src/renderer/src/components/Projects.jsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
  assert.match(src, /onAd=\{\(\) => \(setChoosing\(false\), create\('ad'\)\)\}/)
  const adIdea = src.slice(src.indexOf('function AdIdea('), src.indexOf('// ---------- 2 · Story ----------'))
  assert.deepEqual([...adIdea.matchAll(/key: '(\w+)'/g)].map((m) => m[1]), ['product', 'cta', 'where', 'long'])
  assert.match(adIdea, /ready: !!name\.trim\(\) && !!what\.trim\(\)/)
  assert.match(src, /The script says things you didn’t tell us:/)
  assert.match(src, /function BrandKit\(/)
  assert.match(src, /aria-label="The end card, as it will look"/)
})

console.log(failed ? `${failed} of ${n} failed` : `${n} of ${n} passed`)
process.exit(failed ? 1 : 0)
