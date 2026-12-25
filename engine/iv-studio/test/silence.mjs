// Trim silences (service/silence.js): reading ffmpeg's log, where one clip is cut, and how the timeline closes up.
// Run: node test/silence.mjs
import assert from 'node:assert/strict'
import { SILENCE, listensTo, parseSilences, quietCuts, trimSilences } from '../src/service/silence.js'
import { FRAME, applyOps, audible, clipEnd, clipKind, remove, tracksOf } from '../src/service/timeline.js'

let n = 0
const ok = (name, fn) => { fn(); n++; console.log('ok', name) }
const near = (a, b, why) => assert.ok(Math.abs(a - b) < 0.002, `${why}: ${a} vs ${b}`)

ok('ffmpeg log to ranges, an open last silence closed with the length', () => {
  const log = '[silencedetect @ 0x1] silence_start: 1.5\n[silencedetect @ 0x1] silence_end: 3.25 | silence_duration: 1.75\nframe= 10\n[silencedetect @ 0x1] silence_start: 8.1\n'
  assert.deepEqual(parseSilences(log, 10), [[1.5, 3.25], [8.1, 10]])
  assert.deepEqual(parseSilences(log), [[1.5, 3.25]])
  assert.deepEqual(parseSilences('nothing here'), [])
  // a click two samples long, then quiet: ffmpeg writes the tiny time with an exponent
  assert.deepEqual(parseSilences('silence_start: 4.16667e-05\nsilence_end: 3 | silence_duration: 2.99996\nsilence_start: 5\nsilence_end: 7'), [[0, 3], [5, 7]])
  assert.deepEqual(parseSilences('silence_start: -0.0125\nsilence_end: 1.5'), [[0, 1.5]], 'a start before zero is zero')
})

ok('air is kept inside, the edges are cut clean, tiny cuts are dropped', () => {
  const c = { in: 0, out: 10 }
  assert.deepEqual(quietCuts(c, [[2, 4]]), [[2.12, 3.88]])
  assert.deepEqual(quietCuts(c, [[0, 1.5], [9, 10]]), [[0, 1.38], [9.12, 10]])
  assert.deepEqual(quietCuts(c, [[5, 5.4]]), [], 'a 0.4 s pause leaves 0.16 s to cut: not worth a jump')
  assert.deepEqual(quietCuts({ in: 3, out: 6 }, [[2, 4], [5.5, 8]]), [[3, 3.88], [5.62, 6]], 'only the part inside the clip')
  assert.deepEqual(quietCuts(c, [[2, 4]], { keep: 0 }), [[2, 4]])
  assert.deepEqual(quietCuts({ in: 0, out: 5.04 }, [[3, 5]]), [[3.12, 5.04]], "the sound ends a frame before the picture: still cut to the clip's edge")
  assert.deepEqual(quietCuts(c, [[0.06, 2]]), [[0, 1.88]], 'a pause that starts just inside the clip is cut from its start')
  assert.deepEqual(quietCuts(c, [[2, 4], [4.05, 6]], { keep: 0 }), [[2, 6]], 'a sliver of sound between two pauses goes with them')
  assert.deepEqual(quietCuts(c, [[4.05, 6], [2, 4]], { keep: 0 }), [[2, 6]], 'in whatever order they come')
  assert.deepEqual(quietCuts(c, [[2, 4]], { keep: 5 }), [], 'more air than there is pause: nothing to cut')
  assert.deepEqual(quietCuts(c, null), [])
})

const media = { a: { id: 'a', kind: 'video', name: 'talk.mp4', duration: 10, hasAudio: true }, b: { id: 'b', kind: 'video', name: 'broll.mp4', duration: 4, hasAudio: true }, s: { id: 's', kind: 'audio', name: 'song.mp3', duration: 30 }, p: { id: 'p', kind: 'image', name: 'pic.png' } }
const quiet = { a: [[2, 4], [7, 8.5]], b: [[0, 4]], s: [] }
const edit = (clips, tracks) => ({ media, clips, tracks })

ok('one clip becomes its spoken pieces and everything later closes up', () => {
  const e = edit([
    { id: 'c1', track: 'V1', media: 'a', start: 0, in: 0, out: 10, fadeIn: 0.3, fadeOut: 0.5, volume: 1 },
    { id: 'c2', track: 'V1', media: 'b', start: 10, in: 0, out: 4 },
    { id: 't1', track: 'T1', start: 5, in: 0, out: 2, text: { content: 'hi', position: 'lower' } },
    { id: 't0', track: 'T1', start: 1, in: 0, out: 1, text: { content: 'early', position: 'lower' } },
    { id: 'm1', track: 'A2', media: 's', start: 0, in: 0, out: 14 }
  ])
  const r = trimSilences(e, ['c1'], (m) => quiet[m.id])
  const pieces = r.clips.filter((c) => c.media === 'a')
  assert.equal(pieces.length, 3)
  assert.deepEqual(pieces.map((c) => [c.in, c.out]), [[0, 2.12], [3.88, 7.12], [8.38, 10]])
  near(pieces[1].start, 2.12, 'second piece follows the first'); near(pieces[2].start, 2.12 + 3.24, 'third follows the second')
  assert.equal(pieces[0].id, 'c1', 'the first piece keeps the clip id'); assert.equal(new Set(pieces.map((c) => c.id)).size, 3)
  assert.deepEqual([pieces[0].fadeIn, pieces[0].fadeOut, pieces[1].fadeIn, pieces[2].fadeOut], [0.3, 0, 0, 0.5], 'fades stay at the two ends')
  near(r.seconds, 1.76 + 1.26, 'what was removed'); near(r.clips.find((c) => c.id === 'c2').start, 10 - 3.02, 'the next clip moves up')
  near(r.clips.find((c) => c.id === 't1').start, 5 - 1.76, 'a title after the first cut moves with the speech'); assert.equal(r.clips.find((c) => c.id === 't0').start, 1, 'a title before it stays')
  const bed = r.clips.find((c) => c.id === 'm1')
  assert.equal(bed.start, 0, 'the music bed that started earlier starts where it did'); near(bed.out, 14 - 3.02, 'and ends that much sooner, in one piece'); assert.equal(r.clips.filter((c) => c.media === 's').length, 1)
  assert.deepEqual(r.done, [{ id: 'c1', name: 'talk.mp4', cuts: 2, pieces: 3, parts: pieces.map((c) => c.id), seconds: 3.02 }]); near(r.length, 14 - 3.02, 'the whole edit is that much shorter')
  assert.deepEqual(r.cuts, [[2.12, 3.88], [7.12, 8.38]], 'the stretches that went, on the timeline as it was')
  assert.equal(r.kept, 0)
  assert.equal(e.clips.length, 5, 'the edit handed in is untouched')
})

ok('by default every video clip with sound; b-roll that is quiet throughout, pictures and locked tracks are left alone', () => {
  const e = edit([
    { id: 'c1', track: 'V1', media: 'a', start: 0, in: 0, out: 10 },
    { id: 'c2', track: 'V1', media: 'b', start: 10, in: 0, out: 4 },
    { id: 'c3', track: 'V2', media: 'p', start: 0, in: 0, out: 3 },
    { id: 'c4', track: 'V3', media: 'a', start: 20, in: 0, out: 10 }
  ], [{ id: 'T1', kind: 'text' }, { id: 'V1', kind: 'video' }, { id: 'V2', kind: 'video' }, { id: 'V3', kind: 'video', locked: true }, { id: 'A1', kind: 'audio' }])
  const r = trimSilences(e, null, (m) => quiet[m.id])
  assert.deepEqual(r.done.map((d) => d.id), ['c1'])
  assert.deepEqual(r.skipped.map((s) => [s.id, s.why]).sort(), [['c2', 'quiet throughout'], ['c4', 'locked']])
  assert.equal(r.clips.find((c) => c.id === 'c4').start, 20, 'nothing on a locked track moves')
  assert.equal(r.clips.find((c) => c.id === 'c3').start, 0)
})

ok('a clip with no pauses reports so and changes nothing', () => {
  const e = edit([{ id: 'm1', track: 'A1', media: 's', start: 0, in: 0, out: 14 }])
  const r = trimSilences(e, ['m1'], (m) => quiet[m.id])
  assert.deepEqual(r.done, []); assert.deepEqual(r.skipped, [{ id: 'm1', name: 'song.mp3', why: 'no pauses' }]); assert.deepEqual(r.clips, e.clips)
  assert.equal(SILENCE.noise, -35)
})

// no two clips on one track may overlap, whatever was cut
const noOverlap = (clips) => {
  const by = {}
  for (const c of clips) (by[c.track] ||= []).push(c)
  for (const [track, list] of Object.entries(by)) {
    list.sort((a, b) => a.start - b.start)
    for (let i = 1; i < list.length; i++) assert.ok(list[i].start >= list[i - 1].start + (list[i - 1].out - list[i - 1].in) - 0.002, `${track}: ${list[i - 1].id} runs into ${list[i].id}`)
  }
}

ok('other tracks: what runs across a pause is shortened, what follows moves, nothing ends up on top of anything', () => {
  const e = edit([
    { id: 'talk', track: 'V1', media: 'a', start: 0, in: 0, out: 10 },
    { id: 'cap1', track: 'T1', start: 0, in: 0, out: 5, text: { content: 'one' } },
    { id: 'cap2', track: 'T1', start: 5, in: 0, out: 5, text: { content: 'two' } },
    { id: 'mus1', track: 'A1', media: 's', start: 0, in: 0, out: 6, fadeOut: 1 },
    { id: 'mus2', track: 'A1', media: 's', start: 6, in: 6, out: 10 }
  ])
  // markers as the editor and edit_timeline's add_marker write them: { id, t, label, color }
  e.markers = applyOps({ media, clips: [], tracks: [] }, [{ op: 'add_marker', at: 1 }, { op: 'add_marker', at: 3, label: 'in the pause' }, { op: 'add_marker', at: 9 }]).markers
  assert.deepEqual(e.markers.map((m) => m.t), [1, 3, 9], 'the real shape: the time is in t')
  const r = trimSilences(e, ['talk'], () => [[2, 4]])
  noOverlap(r.clips)
  const at = (id) => r.clips.find((c) => c.id === id)
  near(at('cap1').out, 5 - 1.76, 'the caption over the pause is that much shorter'); near(at('cap2').start, 5 - 1.76, 'and the next one follows it')
  near(at('mus1').out, 6 - 1.76, 'the music under the pause too'); near(at('mus2').start, 6 - 1.76, 'with what follows right behind it'); assert.equal(at('mus1').fadeOut, 1, 'its fade is still at its end')
  near(r.length, 10 - 1.76, 'the edit is shorter by what was cut')
  assert.deepEqual(r.markers.map((m) => m.t), [1, 2.12, 9 - 1.76], 'markers move with what they mark; one inside the pause goes to the cut')
  assert.deepEqual(r.markers.map((m) => m.label), ['', 'in the pause', ''], 'and stay what they were')
  assert.deepEqual(e.markers.map((m) => m.t), [1, 3, 9], "the edit's own markers are untouched")
})

ok('something put inside a pause keeps that pause; something that starts or ends in one keeps its edge', () => {
  const base = [{ id: 'talk', track: 'V1', media: 'a', start: 0, in: 0, out: 10 }]
  // a sound right in the first pause: that pause stays, the second still goes
  let r = trimSilences(edit([...base, { id: 'ding', track: 'A1', media: 's', start: 2.5, in: 0, out: 1 }]), ['talk'], (m) => quiet[m.id])
  assert.equal(r.kept, 1); near(r.seconds, 1.26, 'only the second pause'); near(r.clips.find((c) => c.id === 'ding').start, 2.5, 'the sound is where it was')
  assert.deepEqual(r.done.map((d) => [d.id, d.cuts, d.pieces, d.parts.length, d.seconds]), [['talk', 1, 2, 2, 1.26]])
  // a caption that lingers 0.3 s into the pause and one that comes in 0.4 s before the next words: the cut is between them
  r = trimSilences(edit([...base, { id: 'out', track: 'T1', start: 1, in: 0, out: 1.3, text: { content: 'a' } }, { id: 'in', track: 'T1', start: 3.6, in: 0, out: 2, text: { content: 'b' } }]), ['talk'], () => [[2, 4]])
  noOverlap(r.clips)
  near(r.seconds, 3.6 - 2.3, 'from where the first ends to where the second starts'); near(r.clips.find((c) => c.id === 'out').out, 1.3, 'the first keeps its length'); near(r.clips.find((c) => c.id === 'in').start, 2.3, 'the second starts right at the cut'); near(r.clips.find((c) => c.id === 'in').out, 2, 'whole')
  // every pause has something in it: the clip is reported as held, nothing changes
  r = trimSilences(edit([...base, { id: 'd1', track: 'A1', media: 's', start: 2.5, in: 0, out: 1 }, { id: 'd2', track: 'A1', media: 's', start: 7.3, in: 0, out: 0.5 }]), ['talk'], (m) => quiet[m.id])
  assert.deepEqual(r.done, []); assert.deepEqual(r.skipped.map((x) => x.why), ['pauses held by other clips']); assert.equal(r.kept, 2); assert.equal(r.seconds, 0); assert.equal(r.clips.length, 3)
  // on a locked track nothing has a say and nothing moves
  r = trimSilences(edit([...base, { id: 'ding', track: 'A1', media: 's', start: 2.5, in: 0, out: 1 }], [{ id: 'V1', kind: 'video' }, { id: 'A1', kind: 'audio', locked: true }]), ['talk'], () => [[2, 4]])
  assert.equal(r.kept, 0); near(r.seconds, 1.76, 'the pause goes'); assert.equal(r.clips.find((c) => c.id === 'ding').start, 2.5)
})

ok('two clips that play at once (two microphones): only what is quiet in both goes, and both stay in step', () => {
  const two = { x: { id: 'x', kind: 'video', name: 'cam.mp4', hasAudio: true }, y: { id: 'y', kind: 'video', name: 'guest.mp4', hasAudio: true } }
  const e = { media: two, clips: [{ id: 'cam', track: 'V1', media: 'x', start: 0, in: 0, out: 10 }, { id: 'guest', track: 'V2', media: 'y', start: 0, in: 0, out: 10 }] }
  // cam is quiet 2-6, the guest 4-8: both are quiet 4-6 only
  const r = trimSilences(e, null, (m) => ({ x: [[2, 6]], y: [[4, 8]] })[m.id])
  noOverlap(r.clips)
  near(r.seconds, 5.88 - 4.12, 'what is quiet in both, with its air')
  for (const media of ['x', 'y']) {
    const parts = r.clips.filter((c) => c.media === media).sort((a, b) => a.start - b.start)
    assert.deepEqual(parts.map((c) => [c.in, c.out]), [[0, 4.12], [5.88, 10]], `${media}: the same stretch out of each`)
    near(parts[1].start, 4.12, 'closed up')
  }
  assert.deepEqual(r.done.map((d) => [d.id, d.cuts, d.pieces, d.seconds]), [['cam', 1, 2, 1.76], ['guest', 1, 2, 1.76]])
  // and with no pause in common, nothing is cut
  const none = trimSilences(e, null, (m) => ({ x: [[2, 4]], y: [[6, 8]] })[m.id])
  assert.equal(none.seconds, 0); assert.deepEqual(none.skipped.map((x) => x.why), ['pauses held by other clips', 'pauses held by other clips'])
})

ok('by default only what is heard; a named clip is trimmed even if muted; a file that could not be read says so', () => {
  const clips = [
    { id: 'c1', track: 'V1', media: 'a', start: 0, in: 0, out: 10, muted: true },
    { id: 'c2', track: 'V2', media: 'a', start: 20, in: 0, out: 10, volume: 0 },
    { id: 'c3', track: 'V3', media: 'a', start: 40, in: 0, out: 10 }
  ]
  const tracks = [{ id: 'V1', kind: 'video' }, { id: 'V2', kind: 'video' }, { id: 'V3', kind: 'video', muted: true }]
  let r = trimSilences(edit(clips, tracks), null, (m) => quiet[m.id])
  assert.deepEqual(r.done, []); assert.deepEqual(r.skipped, [], 'nothing heard: nothing to do, and nothing to report'); assert.deepEqual(r.clips, clips)
  r = trimSilences(edit(clips, tracks), ['c1'], (m) => quiet[m.id])
  assert.deepEqual(r.done.map((d) => d.id), ['c1'], 'asked for by name')
  r = trimSilences(edit([{ id: 'c1', track: 'V1', media: 'a', start: 0, in: 0, out: 10 }]), null, () => ({ error: 'No such file' }))
  assert.deepEqual(r.skipped, [{ id: 'c1', name: 'talk.mp4', why: 'unreadable', error: 'No such file' }]); assert.deepEqual(r.done, [])
})

ok('times that are not whole milliseconds (a dropped file, a razor cut on a frame): edges still meet exactly', () => {
  const md = { a: { id: 'a', kind: 'video', name: 'take.mp4', hasAudio: true }, b: { id: 'b', kind: 'video', name: 'take2.mp4', hasAudio: true }, s: { id: 's', kind: 'audio', name: 'ding.wav' } }
  // a 211-frame 30 fps file as the editor drops it: it ends at 7.0333…, its last three seconds quiet (ffmpeg says 7.033)
  let r = trimSilences({ media: md, clips: [{ id: 'c', track: 'V1', media: 'a', start: 0, in: 0, out: 211 / 30 }] }, null, () => [[4.033, 7.033]])
  assert.deepEqual(r.done.map((d) => [d.id, d.cuts, d.pieces]), [['c', 1, 1]], 'the pause at its end is cut')
  assert.deepEqual(r.clips.map((c) => [c.in, c.out]), [[0, 4.153]])
  // two clips on two tracks, both on frames: no piece without length
  r = trimSilences({ media: md, clips: [{ id: 'x', track: 'V1', media: 'a', start: 239 / 24, in: 98 / 24, out: 311 / 24 }, { id: 'y', track: 'V2', media: 'b', start: 377 / 24, in: 0, out: 203 / 24 }] }, null, (m) => ({ a: [[12.424, 13.173]], b: [[2.388, 4.484]] })[m.id])
  for (const c of r.clips) assert.ok(c.out - c.in >= FRAME * 2 - 1e-9, `a piece of ${c.id} is ${c.out - c.in} s long`)
  // two takes back to back, quiet on both sides of the join: the second keeps its id and its fade in
  const join = 49 / 24
  r = trimSilences({ media: md, clips: [{ id: 't1', track: 'V1', media: 'a', start: 0, in: 0, out: join }, { id: 't2', track: 'V1', media: 'b', start: join, in: 28 / 24, out: 28 / 24 + 4, fadeIn: 0.5 }] }, null, (m) => ({ a: [[1.2, 2.2]], b: [[1.0, 2.0]] })[m.id])
  const t2 = r.clips.find((c) => c.id === 't2')
  assert.ok(t2, 'the second take is still t2'); assert.equal(t2.fadeIn, 0.5); assert.equal(r.clips.length, 2)
  assert.ok(Math.abs(t2.start - clipEnd(r.clips.find((c) => c.id === 't1'))) < 1e-6, 'and starts where the first now ends')
  // a talk clip that starts on a frame inside its file, with a pause at its head, and two sounds back to back under it
  r = trimSilences({ media: md, clips: [{ id: 'talk', track: 'V1', media: 'a', start: 0, in: 31 / 24, out: 31 / 24 + 8 }, { id: 's1', track: 'A1', media: 's', start: 0, in: 0, out: 7 / 24 }, { id: 's2', track: 'A1', media: 's', start: 7 / 24, in: 0, out: 1 }] }, ['talk'], () => [[1.2, 2.9]])
  const [s1, s2] = ['s1', 's2'].map((id) => r.clips.find((c) => c.id === id))
  assert.ok(s2.start >= clipEnd(s1) - 1e-6, `the second sound is still behind the first (${s1.start}..${clipEnd(s1)}, ${s2.start})`)
  // what the cut leaves is exactly end to end: the timeline's own ripple delete still works on the pieces
  r = trimSilences({ media: md, clips: [{ id: 'c', track: 'V1', media: 'a', start: 5 / 24, in: 7 / 24, out: 7 / 24 + 211 / 30 }] }, null, () => [[1.5, 2.6], [4.1, 5.3]])
  assert.equal(r.clips.length, 3)
  const after = remove(r.clips, r.clips[0].id, true).sort((p, q) => p.start - q.start)
  assert.ok(Math.abs(after[0].start - 5 / 24) < 1e-6 && Math.abs(after[1].start - clipEnd(after[0])) < 1e-6, 'taking the first piece out closes the rest up, each behind the other')
})

ok('a clip laid over a pause holds it; one that starts with the cut keeps its start and ends sooner', () => {
  const base = [{ id: 'talk', track: 'V1', media: 'a', start: 0, in: 0, out: 10 }]
  const over = (extra) => trimSilences(edit([...base, ...extra]), ['talk'], () => [[2, 4]])
  // the pause is 2 to 4 (the cut 2.12 to 3.88): a card over all of it, a sound a little inside it, two sounds end to end in it
  for (const [what, extra] of [
    ['a title over the whole pause', [{ id: 'card', track: 'T1', start: 2, in: 0, out: 2, text: { content: 'x' } }]],
    ['a sound just inside it', [{ id: 'fx', track: 'A1', media: 's', start: 2.1, in: 0, out: 1.8 }]],
    ['two sounds end to end in it', [{ id: 'f1', track: 'A1', media: 's', start: 2.1, in: 0, out: 0.9 }, { id: 'f2', track: 'A1', media: 's', start: 3, in: 0, out: 0.9 }]],
    ['a title a little wider than the pause', [{ id: 'card', track: 'T1', start: 1.9, in: 0, out: 2.2, text: { content: 'x' } }]]
  ]) {
    const r = over(extra)
    assert.equal(r.seconds, 0, `${what}: the pause stays`); assert.equal(r.kept, 1, what)
    for (const x of extra) assert.deepEqual(r.clips.find((c) => c.id === x.id), x, `${what}: untouched`)
  }
  // a long title across it is another matter: it ends that much sooner
  let r = over([{ id: 'long', track: 'T1', start: 1, in: 0, out: 8, text: { content: 'x' } }])
  near(r.seconds, 1.76, 'cut'); near(r.clips.find((c) => c.id === 'long').out, 8 - 1.76, 'the long title is shorter')
  // a pause at the very start, with a music bed, a title and b-roll all starting there too: none of them loses its head
  r = trimSilences(edit([...base, { id: 'bed', track: 'A1', media: 's', start: 0, in: 3, out: 13 }, { id: 'ttl', track: 'T1', start: 0, in: 0, out: 6, text: { content: 'x' } }, { id: 'pic', track: 'V2', media: 'p', start: 0, in: 0, out: 9 }]), ['talk'], () => [[0, 1.5]])
  near(r.seconds, 1.38, 'the opening pause goes')
  for (const [id, was] of [['bed', [3, 13]], ['ttl', [0, 6]], ['pic', [0, 9]]]) {
    const x = r.clips.find((c) => c.id === id)
    assert.equal(x.start, 0, `${id} still starts at 0`); assert.equal(x.in, was[0], `${id} keeps its opening`); near(x.out, was[1] - 1.38, `${id} ends that much sooner`)
  }
})

ok('one of the speakers never pauses: nothing is cut out from under them', () => {
  const two = { x: { id: 'x', kind: 'video', name: 'cam.mp4', hasAudio: true }, y: { id: 'y', kind: 'video', name: 'guest.mp4', hasAudio: true } }
  const clips = [{ id: 'cam', track: 'V1', media: 'x', start: 0, in: 0, out: 10 }, { id: 'guest', track: 'V2', media: 'y', start: 0, in: 0, out: 10 }]
  let r = trimSilences({ media: two, clips }, null, (m) => ({ x: [[2, 6]], y: [] })[m.id])
  assert.equal(r.seconds, 0); assert.deepEqual(r.clips, clips, 'neither is touched')
  assert.deepEqual(r.skipped.map((x) => [x.id, x.why]), [['cam', 'pauses held by other clips'], ['guest', 'no pauses']])
  // the same when the guest's sound could not be read: not knowing is not a reason to cut it
  r = trimSilences({ media: two, clips }, null, (m) => ({ x: [[2, 6]], y: { error: 'gone' } })[m.id])
  assert.equal(r.seconds, 0); assert.deepEqual(r.clips, clips)
  // the guest only joins at 5 s: before that the camera's pause is its own
  r = trimSilences({ media: two, clips: [clips[0], { ...clips[1], start: 5, out: 5 }] }, null, (m) => ({ x: [[2, 6]], y: [] })[m.id])
  near(r.seconds, 5 - 2.12, 'up to where the guest starts'); near(r.clips.find((c) => c.id === 'guest').start, 2.12, 'who moves up, whole'); assert.equal(r.clips.find((c) => c.id === 'guest').out, 5)
})

ok('a clip new footage is being made for keeps its shape; only the files that matter are listened to', () => {
  const clips = [{ id: 'c1', track: 'V1', media: 'a', start: 0, in: 0, out: 10 }, { id: 'c2', track: 'V1', media: 'a', start: 10, in: 0, out: 10 }, { id: 'bed', track: 'A1', media: 's', start: 0, in: 0, out: 20 }, { id: 'mute', track: 'V2', media: 'b', start: 0, in: 0, out: 4, muted: true }]
  const e = { ...edit(clips), gens: [{ id: 'g1', status: 'rendering', anchor: 'c1', pos: 'end' }, { id: 'g0', status: 'done', anchor: 'c2' }] }
  const r = trimSilences(e, null, (m) => quiet[m.id])
  assert.deepEqual(r.skipped.map((x) => [x.id, x.why]), [['c1', 'making']]); assert.deepEqual(r.done.map((d) => d.id), ['c2'])
  assert.deepEqual(r.clips.find((c) => c.id === 'c1'), clips[0], 'the one being worked on is as it was')
  // by default the heard video clips' files, each once; named clips, theirs
  assert.deepEqual(listensTo(e, null).map((m) => m.id), ['a'])
  assert.deepEqual(listensTo(e, ['bed', 'mute']).map((m) => m.id), ['s', 'b'])
  let asked = 0
  trimSilences(e, null, (m) => (asked++, quiet[m.id]))
  assert.equal(asked, 1, 'a file used by two clips is asked about once')
})

// ---- random timelines, checked against a model of the rules written apart from the code ----
const MIN_PIECE = FRAME * 2
function model(run, mode, { e, sil, ids, keep }, r) {
  const say = (what) => `${mode} run ${run}: ${what}`
  const tracks = tracksOf(e)
  const locked = new Set(tracks.filter((t) => t.locked).map((t) => t.id))
  const cuts = r.cuts
  cuts.forEach(([a, b], i) => {
    assert.ok(b - a >= 0.2 - 1e-9, say(`a cut of ${b - a} s`))
    assert.ok(a >= -1e-9 && (!i || a >= cuts[i - 1][1] - 1e-9), say('cuts in order, apart'))
  })
  const f = (t) => t - cuts.reduce((d, [a, b]) => d + (t >= b ? b - a : t > a ? t - a : 0), 0)
  const under = (s, x) => cuts.reduce((d, [a, b]) => d + Math.max(0, Math.min(b, x) - Math.max(a, s)), 0)
  // the shape of what comes back
  assert.equal(new Set(r.clips.map((c) => c.id)).size, r.clips.length, say('an id twice'))
  for (const c of r.clips) {
    assert.ok([c.start, c.in, c.out].every(Number.isFinite) && c.start >= -1e-9, say(`numbers of ${c.id}`))
    assert.ok((c.fadeIn || 0) >= 0 && (c.fadeOut || 0) >= 0, say('a negative fade'))
  }
  for (const c of e.clips.filter((x) => locked.has(x.track))) assert.deepEqual(r.clips.find((x) => x.id === c.id), c, say(`locked ${c.id} touched`))
  const by = {}
  for (const c of r.clips) if (!locked.has(c.track)) (by[c.track] ||= []).push(c)
  for (const [track, list] of Object.entries(by)) {
    list.sort((p, q) => p.start - q.start || clipEnd(p) - clipEnd(q))
    for (let i = 1; i < list.length; i++) assert.ok(clipEnd(list[i - 1]) - list[i].start <= 1e-6, say(`${track}: ${list[i - 1].id} runs ${clipEnd(list[i - 1]) - list[i].start} s into ${list[i].id}`))
  }
  const partOf = new Map(r.done.flatMap((d) => d.parts.map((id) => [id, d.id])))
  const cutIds = new Set(r.done.map((d) => d.id))
  const why = new Map(r.skipped.map((x) => [x.id, x.why]))
  for (const c of e.clips) {
    if (locked.has(c.track)) continue
    const s = c.start
    const end = clipEnd(c)
    if (!cutIds.has(c.id)) {
      // not trimmed: one clip still, its opening untouched, where the timeline now puts it, shorter by what passed under it
      const now = r.clips.filter((x) => x.id === c.id)
      assert.equal(now.length, 1, say(`${c.id} lost or doubled`))
      const x = now[0]
      assert.equal(x.in, c.in, say(`${c.id} lost its opening`))
      assert.ok(Math.abs(x.start - f(s)) <= 1e-6, say(`${c.id} starts at ${x.start}, the timeline says ${f(s)}`))
      if (!(end > s)) continue
      const gone = under(s, end)
      assert.ok(Math.abs(x.out - x.in - (end - s - gone)) <= 1e-6, say(`${c.id} is ${x.out - x.in} s long, not ${end - s - gone}`))
      for (const [a, b] of cuts) {
        if (b <= s + 1e-6 || a >= end - 1e-6) continue
        assert.ok(a >= s - 1e-6 && b <= end + 1e-6, say(`a cut ${a}..${b} crosses an edge of ${c.id} (${s}..${end})`))
        assert.ok(b - a <= (end - s) * 0.5 + 1e-6, say(`a cut takes most of ${c.id}`))
      }
      assert.ok(!gone || end - s - gone >= MIN_PIECE - 1e-6, say(`${c.id} is left a flash`))
      // one that was asked about and speaks throughout (or is being worked on) has nothing cut from under it
      if (['no pauses', 'unreadable', 'making'].includes(why.get(c.id))) assert.ok(gone <= 1e-6, say(`${gone} s cut out from under ${c.id}, which ${why.get(c.id)}`))
      if ((c.fadeIn || 0) + (c.fadeOut || 0) <= x.out - x.in + 1e-6) assert.deepEqual([x.fadeIn, x.fadeOut], [c.fadeIn, c.fadeOut], say(`${c.id}: a fade that fits was changed`))
      continue
    }
    // trimmed: its pieces are what the cuts leave of it, end to end, the first under its id
    const d = r.done.find((x) => x.id === c.id)
    const pieces = d.parts.map((id) => r.clips.find((x) => x.id === id))
    assert.ok(pieces.length && pieces.every(Boolean) && pieces[0].id === c.id, say(`${c.id}: its pieces`))
    const want = []
    let at = s
    for (const [a, b] of cuts) {
      if (b <= s + 1e-6 || a >= end - 1e-6) continue
      if (a - at > 1e-6) want.push([at, a])
      at = Math.max(at, Math.min(end, b))
    }
    if (end - at > 1e-6) want.push([at, end])
    assert.equal(pieces.length, want.length, say(`${c.id}: ${pieces.length} pieces, the cuts leave ${want.length}`))
    pieces.forEach((p, i) => {
      const [a, b] = want[i]
      assert.ok(Math.abs(p.start - f(a)) <= 1e-6 && Math.abs(p.in - (c.in + a - s)) <= 1e-6 && Math.abs(p.out - (c.in + b - s)) <= 1e-6, say(`${c.id} piece ${i}: ${p.start} ${p.in}..${p.out}, wanted ${f(a)} ${c.in + a - s}..${c.in + b - s}`))
      assert.ok(p.out - p.in >= Math.min(MIN_PIECE, end - s) - 1e-6, say(`${c.id}: a sliver of ${p.out - p.in} s`))
      assert.ok(p.track === c.track && p.media === c.media, say(`${c.id}: a piece went elsewhere`))
      if (i) assert.ok(Math.abs(p.start - clipEnd(pieces[i - 1])) <= 1e-6, say(`${c.id}: pieces ${i - 1} and ${i} don't meet`))
      const fi = i ? 0 : c.fadeIn || 0
      const fo = i < pieces.length - 1 ? 0 : c.fadeOut || 0
      if (fi + fo <= p.out - p.in + 1e-6) assert.deepEqual([p.fadeIn || 0, p.fadeOut || 0], [fi, fo], say(`${c.id} piece ${i}: fades`))
      else assert.ok((p.fadeIn || 0) + (p.fadeOut || 0) <= p.out - p.in + 1e-6, say(`${c.id} piece ${i}: fades longer than it`))
    })
    // nothing but quiet was taken from it: every stretch that went lies in a silence of its file (but for the tenth
    // of a second at its own edges and slivers of sound between two pauses)
    const quiet = (Array.isArray(sil[c.media]) ? sil[c.media] : []).filter(([a, b]) => b > a).sort((p, q) => p[0] - q[0])
    let t = c.in
    for (const g of [...pieces.map((p) => [p.in, p.out]), [c.out, c.out]]) {
      let x = t
      for (const [a, b] of quiet) {
        if (b <= x || a >= g[0]) continue
        const loud = Math.max(0, Math.min(a, g[0]) - x)
        assert.ok(loud <= (x <= c.in + 1e-6 || x >= c.out - 0.1 - 1e-6 ? 0.1 : MIN_PIECE) + 1e-6, say(`${c.id}: ${loud} s of sound cut out at ${x}`))
        x = Math.max(x, b)
      }
      assert.ok(g[0] - x <= (g[0] >= c.out - 1e-6 ? 0.1 : MIN_PIECE) + 1e-6 || g[0] - t <= 1e-6, say(`${c.id}: ${g[0] - x} s of sound cut out before ${g[0]}`))
      t = g[1]
    }
    assert.equal(d.pieces, pieces.length, say('pieces counted')); assert.ok(Math.abs(d.seconds - under(s, end)) <= 0.0011 && d.seconds > 0, say(`${c.id}: reported ${d.seconds} s, cut ${under(s, end)}`))
  }
  ;(e.markers || []).forEach((m, i) => assert.ok(Math.abs(r.markers[i].t - f(m.t)) <= 1e-6 && r.markers[i].id === m.id, say('a marker')))
  assert.ok(Math.abs(r.seconds - cuts.reduce((n, [a, b]) => n + b - a, 0)) <= 0.0011, say('seconds'))
  assert.ok(Math.abs(r.length - r.clips.reduce((m, c) => Math.max(m, clipEnd(c)), 0)) <= 0.0011, say('length'))
  // only clips that were asked about are trimmed
  const asked = new Set(ids?.length ? ids : e.clips.filter((c) => clipKind(c, e.media) === 'video' && e.media[c.media] && e.media[c.media].hasAudio !== false && !c.muted && c.volume !== 0 && audible(tracks, c.track)).map((c) => c.id))
  for (const d of r.done) assert.ok(asked.has(d.id), say(`${d.id} was trimmed unasked`))
  void keep
}
ok('thousands of random timelines in whole milliseconds, on frames and anywhere in between, each checked against the rules', () => {
  for (const mode of ['ms', 'frame', 'free']) {
    let seed = { ms: 11, frame: 23, free: 37 }[mode]
    const rnd = () => {
      seed = (seed + 0x6d2b79f5) | 0
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
    const q = (v) => (mode === 'ms' ? Math.round(v * 1000) / 1000 : mode === 'frame' ? Math.round(v * 24) / 24 : v)
    let trimmed = 0
    for (let run = 0; run < 1500; run++) {
      const ids0 = ['T1', 'V1', 'V2', 'A1', 'A2', ...(rnd() < 0.3 ? ['V3'] : [])]
      const tracks = rnd() < 0.2 ? undefined : ids0.map((id) => ({ id, ...(rnd() < 0.12 ? { locked: true } : {}), ...(rnd() < 0.1 ? { muted: true } : {}), ...(rnd() < 0.04 ? { solo: true } : {}) }))
      const total = 5 + rnd() * 40
      const media = {}
      const sil = {}
      const clips = []
      let n = 0
      for (const tr of ids0) {
        if (tr !== 'V1' && rnd() < 0.2) continue
        const dense = rnd()
        let t = rnd() < 0.4 ? 0 : q(rnd() * 5)
        while (t < total) {
          const len = Math.max(q(0.5), q(rnd() < 0.15 ? 0.1 + rnd() * 0.5 : 0.5 + rnd() * 12))
          const id = `c${n++}`
          if (tr === 'T1') clips.push({ id, track: tr, media: null, start: t, in: 0, out: len, fadeIn: rnd() < 0.5 ? Math.min(0.3, len / 2) : 0, fadeOut: rnd() < 0.5 ? Math.min(0.3, len / 2) : 0, text: { content: 'x' } })
          else {
            const kind = tr[0] === 'A' ? 'audio' : rnd() < 0.15 ? 'image' : 'video'
            const mid = `m${n}`
            const inn = kind === 'image' || rnd() < 0.5 ? 0 : q(rnd() * 6)
            const ha = rnd()
            if (rnd() >= 0.03) media[mid] = { id: mid, kind, name: mid, ...(ha < 0.7 ? { hasAudio: true } : ha < 0.85 ? {} : { hasAudio: false }) }
            clips.push({ id, track: tr, media: mid, start: t, in: inn, out: inn + len, fadeIn: rnd() < 0.3 ? Math.min(0.5, len / 2) : 0, fadeOut: rnd() < 0.3 ? Math.min(0.5, len / 2) : 0, volume: rnd() < 0.08 ? 0 : 1, muted: rnd() < 0.08 })
            const r = rnd()
            if (r < 0.08) sil[mid] = { error: 'nope' }
            else if (r < 0.12) sil[mid] = null
            else {
              const s = []
              for (let x = inn - 1 + rnd() * 2; x < inn + len + 1; ) {
                const d = 0.25 + rnd() * 2.5
                s.push(mode === 'free' ? [x, x + d] : [Math.round(x * 1000) / 1000, Math.round((x + d) * 1000) / 1000])
                x += d + (rnd() < 0.2 ? rnd() * 0.1 : 0.05 + rnd() * 4)
              }
              if (rnd() < 0.3) s.reverse()
              if (rnd() < 0.2) s.push([inn + len - 0.5 * rnd(), inn + len + rnd() * 0.2])
              if (rnd() < 0.2) s.push([Math.max(0, inn - rnd() * 0.2), inn + 0.3 + rnd()])
              sil[mid] = s.map(([a, b]) => [Math.max(0, a), b]).filter(([a, b]) => b > a)
            }
          }
          // the next one right behind it (exactly, as the editor snaps them), or after a gap
          t = clipEnd(clips.at(-1)) + (rnd() < dense ? 0 : q(0.04 + rnd() * 3))
          if (mode === 'ms') t = q(t)
        }
      }
      const markers = Array.from({ length: Math.floor(rnd() * 4) }, (_, i) => ({ id: `k${i}`, t: q(rnd() * total), label: '' }))
      const ids = rnd() < 0.5 ? clips.filter(() => rnd() < 0.4).map((c) => c.id) : null
      const gens = rnd() < 0.15 && clips.length ? [{ id: 'g', status: 'rendering', anchor: clips[Math.floor(rnd() * clips.length)].id }] : undefined
      const keep = [0, 0.05, 0.12, 0.3, 1][Math.floor(rnd() * 5)]
      const e = { media, clips, ...(tracks ? { tracks } : {}), markers, ...(gens ? { gens } : {}) }
      const was = JSON.stringify(e)
      const r = trimSilences(e, ids, (m) => sil[m.id], { keep })
      assert.equal(JSON.stringify(e), was, `${mode} run ${run}: the edit handed in was changed`)
      model(run, mode, { e, sil, ids, keep }, r)
      if (r.done.length) trimmed++
    }
    assert.ok(trimmed > 300, `${mode}: only ${trimmed} of 1500 timelines had anything trimmed, the test is not testing`)
  }
})

ok('many pauses are still quick', () => {
  const sil = []
  for (let t = 1; t < 9000; t += 1.8) sil.push([t, t + 0.9])
  const md = { a: { id: 'a', kind: 'video', name: 'a', hasAudio: true }, b: { id: 'b', kind: 'video', name: 'b', hasAudio: true } }
  const t0 = Date.now()
  const r = trimSilences({ media: md, clips: [{ id: 'x', track: 'V1', media: 'a', start: 0, in: 0, out: 9000 }, { id: 'y', track: 'V2', media: 'b', start: 0, in: 0, out: 9000 }] }, null, () => sil)
  assert.equal(r.done.length, 2); assert.ok(r.cuts.length > 4900, `${r.cuts.length} cuts`)
  assert.ok(Date.now() - t0 < 1500, `5000 pauses in two clips took ${Date.now() - t0} ms`)
})

console.log(`\n${n} passed`)
