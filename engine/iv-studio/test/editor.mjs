// The editor (agentic co-creating, phase 2, Matthew 2026-12-01): trims from the reviewer's notes, cuts on the beat,
// the music fitted to the cut's length, colour matched, captions that fit the frame, and its own look at the export
// with up to two rounds of fixes. Stand-ins for the studio, the edits, ffmpeg's reads and the writer's look: nothing
// renders, exports or asks a writer.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { applyTrim, blackStretches, captionCues, colorGrades, fitMusic, MIN_SHOT, snapToBeats, tidyWatch, trimOf, watchBrief, watchFrames, WATCH_SYSTEM } from '../src/service/editor.js'
import { Productions } from '../src/service/productions.js'
import { Edits } from '../src/service/edits.js'
import { applyOps, gradeCss, gradeFilter, titleLines } from '../src/service/timeline.js'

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
const close = (a, b, d = 0.002) => Math.abs(a - b) <= d

await ok('trims: the clean stretch wins; a problem running to the end is cut off; a spoken shot keeps its words', () => {
  // the reviewer's MAGI-2 take: usable with fixes, clean from 1.3 s
  assert.deepEqual(trimOf({ fix: { kind: 'clean_stretch', from: 1.3, to: 5.2 }, issues: [] }, 5.2), { in: 1.3, out: 5.2, why: "the reviewer's clean stretch, 1.3 to 5.2 s" })
  // the Seedance door: Tess's head leaves the frame from 3.8 s to the end
  const door = { fix: { kind: 'change_reference' }, issues: [{ from: 1, to: 4.5, kind: 'contact', what: 'the door changes shape' }, { from: 3.8, to: 5.04, kind: 'space', what: "Tess's head leaves the frame" }] }
  const t = trimOf(door, 5.04)
  assert.deepEqual([t.in, t.out], [0, 3.8])
  assert.match(t.why, /cut off from 3\.8 s \(Tess's head leaves the frame\)/)
  // a spoken line: only a clean stretch moves it
  assert.deepEqual([trimOf(door, 5.04, { spoken: true }).in, trimOf(door, 5.04, { spoken: true }).out], [0, 5.04])
  assert.equal(trimOf({ fix: {}, issues: [{ from: 2.1, to: 5, kind: 'contact', what: "The door's parts aren't stable again. The hinges are drawn on the right edge." }] }, 5).why, "cut off from 2.1 s (The door's parts aren't stable again)", 'the first sentence only')
  // a problem at the start
  const head = trimOf({ fix: {}, issues: [{ from: 0, to: 0.9, kind: 'anatomy', what: 'a blurred hand' }] }, 5)
  assert.deepEqual([head.in, head.out], [0.9, 5])
  // too little would be left, or it's about the words or the sound: left alone
  assert.equal(trimOf({ fix: {}, issues: [{ from: 1, to: 5, kind: 'space', what: 'x' }] }, 5).out, 5)
  assert.equal(trimOf({ fix: {}, issues: [{ from: 3, to: 5, kind: 'sound', what: 'x' }] }, 5).out, 5)
  assert.equal(trimOf({ fix: { kind: 'clean_stretch', from: 4, to: 4.6 } }, 5).out, 5, 'a clean stretch under the minimum is not used')
  assert.deepEqual(trimOf(null, 5), { in: 0, out: 5, why: null })
})

await ok('cuts on the beat: each cut moves a little earlier onto a beat, never stretched, a spoken shot at most 0.25 s', () => {
  const beats = Array.from({ length: 60 }, (_, i) => i * 0.5)
  const segs = snapToBeats(
    [
      { in: 0, out: 5.04 },
      { in: 1.3, out: 6.5 },
      { in: 0, out: 4.2, spoken: true }
    ],
    beats
  )
  assert.equal(segs[0].out, 5)
  assert.equal(segs[1].out, 6.3, 'second cut at 5 + 5.2 = 10.2 moves to 10')
  assert.equal(segs[2].out, 4, 'spoken: 14.2 -> 14 (0.2 s)')
  assert.ok(segs.every((s) => s.onBeat))
  const spoken = snapToBeats([{ in: 0, out: 4.4, spoken: true }], [0, 4])
  assert.equal(spoken[0].out, 4.4, 'a spoken shot gives up no more than 0.25 s')
  assert.equal(snapToBeats([{ in: 0, out: 1.6 }], [0, 1])[0].out, 1.6, 'never under the shortest shot')
  assert.deepEqual(snapToBeats([{ in: 0, out: 5 }], []).map((s) => [s.out, s.onBeat]), [[5, false]])
})

await ok('the music fits the cut: a longer song fades over its last bar; a shorter one carries on from a later bar on the beat', () => {
  const beats = Array.from({ length: 24 }, (_, i) => i * 0.5) // 120 BPM
  const bars = [0, 2, 4, 6, 8, 10]
  const long = fitMusic({ duration: 30, beats, bars }, 18.3)
  assert.equal(long.pieces.length, 1)
  assert.deepEqual([long.pieces[0].out, long.pieces[0].fadeOut, long.looped], [18.3, 2, 0])
  // the 12 s Kiln Morning under the 18.3 s film
  const m = fitMusic({ duration: 12, beats, bars, sections: [{ start: 0 }, { start: 8 }] }, 18.3)
  assert.equal(m.looped, 1)
  assert.deepEqual(m.pieces.map((p) => [p.track, p.start, p.in, p.out]), [
    ['A1', 0, 0, 10.25],
    ['A2', 10, 2, 10.3]
  ])
  assert.ok(m.pieces[1].fadeIn === 0.25 && m.pieces[0].fadeOut === 0.25, 'crossfaded')
  const end = m.pieces.at(-1)
  assert.ok(close(end.start + end.out - end.in, 18.3), 'covers the cut exactly')
  // the beat goes on through the join: every half second
  const gaps = m.beats.slice(1).map((b, i) => +(b - m.beats[i]).toFixed(3))
  assert.ok(gaps.every((g) => g === 0.5), gaps.join(','))
  assert.ok(m.beats.at(-1) >= 18)
  // a song with no usable bars loops plainly
  const plain = fitMusic({ duration: 5, beats: [], bars: [] }, 12)
  assert.equal(plain.pieces[1].in, 0)
  assert.ok(close(plain.pieces.at(-1).start + plain.pieces.at(-1).out - plain.pieces.at(-1).in, 12))
  assert.deepEqual(fitMusic({ duration: 0 }, 10).pieces, [])
})

await ok('colour: shots move toward the film’s middle, gently; small differences and unmeasured shots are left', () => {
  const g = colorGrades([{ y: 90, sat: 40 }, { y: 120, sat: 60 }, { y: 118, sat: 55 }, null])
  assert.deepEqual(g[0], { brightness: 0.08, saturation: 1.25 }, 'the dark, flat Seedance shot: brightened and coloured, within bounds')
  assert.deepEqual(g[1], { brightness: -0.008, saturation: 0.917 })
  assert.equal(g[2], null)
  assert.equal(g[3], null)
  assert.deepEqual(colorGrades([{ y: 100, sat: 50 }]), [null], 'one shot has nothing to match')
})

await ok('a clip grade is checked, kept, cleared, and drawn by the export and the preview', () => {
  const media = { m: { id: 'm', kind: 'video', duration: 5, path: 'a.mp4' } }
  let r = applyOps({ clips: [], media }, [{ op: 'add_clip', media: 'm', grade: { brightness: 0.05, saturation: 1.1 } }])
  assert.deepEqual(r.clips[0].grade, { brightness: 0.05, saturation: 1.1 })
  assert.throws(() => applyOps({ clips: [], media }, [{ op: 'add_clip', media: 'm', grade: { brightness: 0.9 } }]), /brightness runs from -0.3 to 0.3/)
  r = applyOps({ clips: r.clips, media }, [{ op: 'update_clip', clip: r.clips[0].id, grade: null }])
  assert.equal(r.clips[0].grade, undefined)
  assert.equal(gradeFilter({ brightness: 0.05, saturation: 1.1 }), 'eq=brightness=0.05:saturation=1.1')
  assert.equal(gradeFilter(null), '')
  assert.equal(gradeCss({ brightness: 0.05, saturation: 1.1 }), 'brightness(1.100) saturate(1.1)')
  assert.equal(gradeCss(undefined), 'none')
  assert.match(read('../src/renderer/src/components/edit/Preview.jsx'), /g\.filter = gradeCss\(c\.grade\)[\s\S]*g\.filter = 'none'/)
})

await ok('titles fit the frame: a long vertical caption wraps, each line centred, in the export and the preview alike', () => {
  const cta = 'Fired by hand in our studio. Find yours at kilnclub.example'
  const lines = titleLines(cta, 5, 1080, 1920)
  assert.ok(lines.length >= 2 && lines.every((l) => l.length <= 20), lines.join(' | '))
  assert.equal(lines.join(' '), cta)
  assert.deepEqual(titleLines('THE END', 8, 1920, 1080), ['THE END'])
  assert.deepEqual(titleLines('One\nTwo', 8, 1920, 1080), ['One', 'Two'])
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-editor-'))
  const edits = new Edits({ dataDir: dir, ffmpeg: 'ffmpeg', fontFile: path.join(dir, 'font.ttf') })
  const e = {
    settings: { format: 'vertical', fps: 24 },
    media: { m: { id: 'm', kind: 'video', duration: 5, path: path.join(dir, 'a.mp4') } },
    clips: [
      { id: 'v', track: 'V1', media: 'm', start: 0, in: 0, out: 5, fadeIn: 0, fadeOut: 0, volume: 1, grade: { brightness: 0.04, saturation: 1.2 } },
      { id: 't', track: 'T1', media: null, start: 0, in: 0, out: 3, fadeIn: 0.1, fadeOut: 0.1, text: { content: cta, size: 5, position: 'lower', color: '#ffffff', box: true } },
      { id: 'u', track: 'T1', media: null, start: 3, in: 0, out: 2, fadeIn: 0.1, fadeOut: 0.1, text: { content: 'Short', size: 5, position: 'lower', color: '#ffffff', box: true } }
    ]
  }
  edits.exportArgs(e, path.join(dir, 'out.mp4'), dir)
  const graph = fs.readFileSync(path.join(dir, 'graph.txt'), 'utf8')
  assert.match(graph, /fps=24,eq=brightness=0\.04:saturation=1\.2,scale=/)
  assert.equal((graph.match(/drawtext=/g) || []).length, lines.length + 1, 'one drawtext per wrapped line, one for the short title')
  assert.match(graph, /\[t0_0\][\s\S]*\[t0_1\][\s\S]*y=h\*0\.74-text_h[\s\S]*\[t1\]/)
  for (let j = 0; j < lines.length; j++) assert.equal(fs.readFileSync(path.join(dir, `title0_${j}.txt`), 'utf8'), lines[j])
  assert.match(read('../src/renderer/src/components/edit/Preview.jsx'), /const lines = titleLines\(tx\.content, tx\.size, W, H\)/)
  // a commercial's spoken line becomes short timed captions
  const cues = captionCues('I made this bowl by hand, and every one is different.', 2, 5)
  assert.ok(cues.length >= 2 && cues.every((c) => c.content.split(' ').length <= 7))
  assert.ok(close(cues.at(-1).start + cues.at(-1).duration, 7))
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('its own look: the frames around each cut, the brief, and the writer’s fixes kept to what an editor can do', () => {
  const segs = [
    { in: 0, out: 3.8 },
    { in: 1.3, out: 5.2 }
  ]
  const f = watchFrames(segs, { endCard: 3 })
  assert.deepEqual(
    f.map((x) => [x.at, x.label]),
    [
      [1.9, 'shot 1, middle'],
      [3.72, 'shot 1, last frame'],
      [3.88, 'shot 2, first frame'],
      [5.75, 'shot 2, middle'],
      [7.62, 'shot 2, last frame'],
      [7.78, 'end card, first frame']
    ]
  )
  assert.match(watchBrief({ shots: [{ label: 'Yard · door', seconds: 3.8, trim: 'cut off from 3.8 s' }, { label: 'Yard · bowl', seconds: 3.9, line: 'Morning.', others: true }], cuts: [3.8], length: 10.7, round: 1 }), /10\.7 seconds, 2 shots, cut at 3\.80 s\. This is look 2\.\nShot 1: Yard · door \(3\.8 s, cut off from 3\.8 s; no other take\)\nShot 2: Yard · bowl \(3\.9 s, says: "Morning\."; another take can be used\)/)
  // the paid take has no other: a swap asked for it is reported, not tried
  const paid = tidyWatch({ notes: [], fixes: [{ shot: 1, kind: 'other_take', seconds: 0, why: 'the kiln differs' }, { shot: 2, kind: 'other_take', seconds: 0, why: 'x' }] }, 2, { canSwap: [false, true] })
  assert.deepEqual(paid.fixes.map((f) => f.shot), [2])
  assert.deepEqual(paid.skipped, ['Shot 1: no other take to use (the kiln differs)'])
  assert.match(WATCH_SYSTEM, /Never ask to film again/)
  // without an end card, the film's last frame is shown too
  assert.deepEqual(watchFrames(segs).at(-1), { at: 7.62, label: "shot 2, the film's last frame" })
  const w = tidyWatch({ verdict: 'fix', notes: ['Shot 2 starts on a blur.'], fixes: [{ shot: 2, kind: 'trim_head', seconds: 3, why: 'blur' }, { shot: 9, kind: 'trim_tail', seconds: 0.5, why: 'x' }, { shot: 1, kind: 'reshoot', seconds: 0, why: 'x' }, { shot: 1, kind: 'trim_tail', seconds: 0.02, why: 'x' }] }, 2)
  assert.deepEqual(w.fixes, [{ shot: 2, kind: 'trim_head', seconds: 1.5, why: 'blur' }])
  assert.equal(w.verdict, 'fix')
  assert.equal(tidyWatch({ verdict: 'fix', notes: [], fixes: [] }, 2).verdict, 'good')
  assert.deepEqual(applyTrim({ in: 0, out: 3.8 }, { kind: 'trim_tail', seconds: 0.5 }), { in: 0, out: 3.3 })
  assert.deepEqual(applyTrim({ in: 1.3, out: 5.2 }, { kind: 'trim_head', seconds: 1.5 }), { in: 2.8, out: 5.2 })
  assert.equal(applyTrim({ in: 0, out: MIN_SHOT }, { kind: 'trim_tail', seconds: 1 }), null, 'nothing left to trim')
  assert.deepEqual(blackStretches([0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875].map((t, i) => ({ t, y: i >= 2 && i <= 5 ? 4 : 90 }))), [{ from: 0.25, to: 0.625 }])
  assert.deepEqual(blackStretches([{ t: 0, y: 2 }, { t: 0.1, y: 2 }, { t: 0.2, y: 90 }]), [], 'a fade up from black at the very start is fine')
})

// A film of three filmed shots with reviews, a 12 s song, and stand-ins for ffmpeg's reads, the export, its checks
// and the writer's look.
function film() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-editor-'))
  const file = (name) => (fs.writeFileSync(path.join(dir, name), 'x'), path.join(dir, name))
  const jobs = {}
  const byId = (id) => Object.values(jobs).flat().find((j) => j.id === id)
  const studio = { characters: () => [], listJobs: (pid) => jobs[pid] || [], refreshJob: async () => {}, gpuBusy: async () => false, getJob: (id) => byId(id), updateJob: (id, p) => Object.assign(byId(id), p), resourcesDir: dir }
  const films = new Productions({ dataDir: dir, studio: () => studio, writer: () => ({ engine: 'claude', model: 'opus' }) })
  let p = films.create({ name: 'Morning Kiln', script: 'EXT. POTTERY YARD - DAWN\n\nTess opens the kiln.\n' })
  const sc = p.scenes[0]
  let prev = null
  for (const [action, line] of [
    ['Tess hauls the kiln door open.', ''],
    ['Close on her hands turning the bowl.', ''],
    ['Tess smiles at the bowl.', 'Morning.']
  ]) {
    p = films.editShot(p.id, sc.id, prev, { add: true, action, line, seconds: 5, prompt: 'x' })
    prev = p.scenes[0].shots.at(-1).id
  }
  films.patch(p.id, (q) => q.scenes[0].shots.forEach((sh, i) => (sh.projectId = `pj${i}`)))
  // shot 1: a paid take, finished as it is; shot 2: two previews, the reviewer picked 2 (clean from 1.3 s); shot 3: a finished H3 take
  const len = { s0: 5.04, s1c1: 5.2, s1c2: 5.2, s2: 5 }
  jobs.pj0 = [
    { id: 'p0', kind: 'previews', status: 'success', createdAt: '1', plan: { engine: 'seedance' }, outputs: [{ kind: 'preview', candidate: 1, path: file('s0.mp4') }], reviews: { 1: { verdict: 'redo', fix: { kind: 'change_reference' }, issues: [{ from: 3.8, to: 5.04, kind: 'space', what: "Tess's head leaves the frame" }] } } },
    { id: 'f0', kind: 'finish', parent: 'p0', status: 'success', createdAt: '2', plan: { finish: { candidate: 1 } }, outputs: [{ kind: 'final', path: path.join(dir, 's0.mp4') }] }
  ]
  jobs.pj1 = [{ id: 'p1', kind: 'previews', status: 'success', createdAt: '1', outputs: [1, 2].map((c) => ({ kind: 'preview', candidate: c, path: file(`s1c${c}.mp4`) })), reviews: { 1: { verdict: 'redo', fix: {}, issues: [] }, 2: { verdict: 'usable_with_fixes', fix: { kind: 'clean_stretch', from: 1.3, to: 5.2 }, issues: [] } } }]
  jobs.pj2 = [
    { id: 'p2', kind: 'previews', status: 'success', createdAt: '1', outputs: [{ kind: 'preview', candidate: 1, path: file('s2p.mp4') }], reviews: { 1: { verdict: 'usable', fix: { kind: 'clean_stretch', from: 4, to: 4.6 }, issues: [{ from: 3, to: 5, kind: 'space', what: 'x' }] } } },
    { id: 'f2', kind: 'finish', parent: 'p2', status: 'success', createdAt: '2', plan: { finish: { candidate: 1 } }, outputs: [{ kind: 'final', path: file('s2.mp4') }] }
  ]
  films.patch(p.id, (q) => (q.scenes[0].shots[1].crew = { job: 'p1', best: 2, verdict: 'usable_with_fixes' }))
  const song = file('song.wav')
  films.update(p.id, { music: { file: song, name: 'Kiln Morning', volume: 0.4 } })
  // a 12 s click track at 120 BPM, as ffmpeg would read it
  const RATE = 11025
  const clicks = new Float32Array(RATE * 12)
  for (let b = 0; b < 24; b++) for (let i = 0; i < 300; i++) clicks[Math.round(b * 0.5 * RATE) + i] = Math.sin(i / 3) * (1 - i / 300) * (b % 4 ? 0.6 : 1)
  const exported = []
  const runs = []
  films.edits = {
    saved: {},
    ffprobe: null,
    create(name) {
      return (this.saved.e1 = { id: 'e1', name, clips: [], media: {}, settings: {} })
    },
    get(eid) {
      return JSON.parse(JSON.stringify(this.saved[eid]))
    },
    addMedia: async (f) => ({ id: path.basename(f).replace(/\W/g, ''), path: f, kind: /\.wav$/.test(f) ? 'audio' : 'video', duration: /\.wav$/.test(f) ? 12 : len[path.basename(f, '.mp4')] || 5 }),
    write(e) {
      this.saved[e.id] = JSON.parse(JSON.stringify(e))
      return e
    },
    run: async (args) => {
      runs.push(args)
      if (args.includes('f32le')) return Buffer.from(clicks.buffer)
      // the Seedance shot is darker and flatter than the H3 ones
      const f = path.basename(args[args.indexOf('-i') + 1])
      const [y, sat] = f === 's0.mp4' ? [80, 35] : [118, 55]
      return Buffer.from(`frame:0 pts:0 pts_time:0\nlavfi.signalstats.YAVG=${y}\nlavfi.signalstats.SATAVG=${sat}\n`)
    },
    export: async (eid, dir2) => {
      const out = path.join(dir2, `cut-${exported.length + 1}.mp4`)
      exported.push({ eid, out, edit: JSON.parse(JSON.stringify(films.edits.saved[eid])) })
      return out
    }
  }
  films.localCopy = async (o) => o.path
  films.mediaSeconds = async (f) => len[path.basename(f, '.mp4')] || 5
  films.checkExport = async () => ({ errors: 0, black: [], titles: 0, wrapped: 0, tooTall: 0, loudness: null, ok: true })
  return { dir, films, id: p.id, jobs, exported, runs }
}

await ok('the editor cuts the film: reviewer trims, cuts on the beat, the song carried on to fit, colour matched; one look, nothing to fix', async () => {
  const { dir, films, id, exported } = film()
  let looks = 0
  films.watchCut = async () => (looks++, { verdict: 'good', notes: ['The cuts read cleanly.'], fixes: [] })
  const states = []
  films.onChange = () => states.push(films.editing.get(id)?.stage)
  const ed = await films.editCut(id)
  assert.equal(looks, 1)
  assert.equal(exported.length, 1)
  const e = exported[0].edit
  const v1 = e.clips.filter((c) => c.track === 'V1').sort((a, b) => a.start - b.start)
  // shot 1 cut off at 3.8 s (Tess's head), then onto the beat the song map finds just before; shot 2 the reviewer's
  // take 2 from 1.3 s; shot 3 whole (it speaks)
  assert.deepEqual(v1.map((c) => e.media[c.media].path.split(/[\\/]/).pop()), ['s0.mp4', 's1c2.mp4', 's2.mp4'])
  const map = await films.songMap('song.wav')
  assert.equal(map.bpm, 120)
  const onBeat = (t) => map.beats.some((b) => close(b, t))
  assert.ok(v1[0].out < 3.8 && v1[0].out > 3.8 - 0.36 && onBeat(v1[0].out), `shot 1 ends ${v1[0].out}`)
  assert.equal(ed.shots[0].onBeat, true)
  assert.equal(v1[1].in, 1.3)
  assert.ok(v1[1].out <= 5.2 && v1[1].out >= 5.2 - 0.36)
  assert.equal(ed.shots[1].onBeat, onBeat(v1[1].start + v1[1].out - v1[1].in))
  assert.deepEqual([v1[2].in, v1[2].out], [0, 5], 'the spoken shot whole')
  assert.ok(close(v1[1].start, v1[0].out) && close(v1[2].start, v1[1].start + v1[1].out - v1[1].in), 'end to end')
  // the dark Seedance shot is graded up; the H3 ones match the middle and are left alone
  assert.deepEqual(v1[0].grade, { brightness: 0.08, saturation: 1.25 })
  assert.equal(v1[1].grade, undefined)
  // the 12 s song under the 12.4 s cut: it carries on once from a later bar, on A2; the edit says the editor made it
  const music = e.clips.filter((c) => c.track[0] === 'A')
  assert.deepEqual(music.map((c) => c.track).sort(), ['A1', 'A2'])
  assert.deepEqual(e.cutMusic, music.map((c) => c.id))
  assert.equal(e.cutBy, 'editor')
  assert.deepEqual([ed.music.bpm, ed.music.clearBeat, ed.music.looped], [120, true, 1])
  assert.equal(ed.rounds.length, 1)
  assert.equal(ed.file, exported[0].out)
  assert.ok(close(films.get(id).editor.seconds, v1[2].start + 5, 0.01))
  assert.ok(['planning', 'grading', 'cutting', 'exporting', 'checking', 'watching'].every((s) => states.includes(s)), states.join(','))
  assert.equal(films.editing.size, 0)
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('the editor fixes what it saw, up to twice, then stops; another take only for a shot not finished', async () => {
  const { dir, films, id, exported } = film()
  let looks = 0
  films.watchCut = async () => {
    looks++
    return tidyWatch({ notes: [`look ${looks}`], fixes: [{ shot: 3, kind: 'trim_head', seconds: 0.5, why: 'a blink' }, { shot: 2, kind: 'other_take', seconds: 0, why: 'the bowl tilts' }, { shot: 1, kind: 'other_take', seconds: 0, why: 'x' }] }, 3)
  }
  const ed = await films.editCut(id)
  assert.equal(looks, 3, 'the first look and two after fixes')
  assert.equal(exported.length, 3)
  assert.deepEqual(ed.rounds[0].applied, ['Shot 3: start trimmed 0.50 s', 'Shot 2: take 1 instead of take 2'])
  assert.deepEqual(ed.rounds[1].applied, ['Shot 3: start trimmed 0.50 s'], 'never back to a take it left; the paid final has no other')
  assert.deepEqual(ed.rounds[0].skipped, ['Shot 1: no other take to use'], 'what it could not do is said')
  assert.deepEqual(ed.rounds[2].applied, [], 'the last look is reported, not acted on')
  const e = exported.at(-1).edit
  const v1 = e.clips.filter((c) => c.track === 'V1').sort((a, b) => a.start - b.start)
  assert.equal(e.media[v1[1].media].path.split(/[\\/]/).pop(), 's1c1.mp4', 'shot 2 swapped to take 1')
  assert.equal(e.media[v1[0].media].path.split(/[\\/]/).pop(), 's0.mp4', 'the finished paid take is never swapped')
  assert.ok(v1[2].in >= 0.5, 'shot 3 trimmed at its head')
  assert.match(ed.shots[2].why, /start trimmed 0\.50 s by the editor/)
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('a short song loops on the bar under a longer cut; a failed look is reported, and the cut still stands', async () => {
  const { dir, films, id, exported, jobs } = film()
  // longer takes: the cut runs past the 12 s song
  jobs.pj2[1].outputs[0].path = path.join(dir, 's2.mp4')
  films.edits.addMedia = async (f) => ({ id: path.basename(f).replace(/\W/g, ''), path: f, kind: /\.wav$/.test(f) ? 'audio' : 'video', duration: /\.wav$/.test(f) ? 12 : 9 })
  films.mediaSeconds = async () => 9
  films.watchCut = async () => {
    throw new Error('the writer has no eyes')
  }
  const ed = await films.editCut(id)
  const e = exported[0].edit
  const music = e.clips.filter((c) => c.track[0] === 'A').sort((a, b) => a.start - b.start)
  assert.ok(music.length >= 2 && music[0].track === 'A1' && music[1].track === 'A2', music.map((c) => c.track).join(','))
  assert.ok(ed.music.looped >= 1)
  assert.equal(ed.rounds[0].failed, true)
  assert.match(ed.rounds[0].notes[0], /couldn't watch the cut: the writer has no eyes/)
  // a rebuild by the plain rough cut takes every music piece away and lays one again
  await films.roughCut(id)
  assert.equal(films.edits.saved.e1.clips.filter((c) => c.track[0] === 'A').length, 1)
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('nothing filmed: the editor says so; one at a time; an error is kept on the film', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-editor-'))
  const studio = { characters: () => [], listJobs: () => [], refreshJob: async () => {}, gpuBusy: async () => false }
  const films = new Productions({ dataDir: dir, studio: () => studio })
  const p = films.create({ name: 'Empty', script: 'INT. ROOM - DAY\n\nNothing.\n' })
  films.edits = { ffprobe: null }
  await assert.rejects(() => films.editCut(p.id), /Film the shots first/)
  assert.match(films.get(p.id).editor.error, /Film the shots first/)
  films.editing.set(p.id, { round: 0, stage: 'cutting' })
  await assert.rejects(() => films.editCut(p.id), /already cutting/)
  fs.rmSync(dir, { recursive: true, force: true })
})

await ok('the window: the editor on Watch and on the crew card, its cut saved as it is, and the call through to the service', () => {
  const ui = read('../src/renderer/src/components/Projects.jsx')
  assert.match(ui, /<EditorCard v=\{v\} act=\{act\} \/>/, 'on Watch')
  assert.match(ui, /<EditorCard v=\{v\} act=\{act\} compact onWatch=\{onWatch\} \/>/, 'on the crew card')
  assert.match(ui, /const r = ed \? \{ editId: ed\.editId \} : await P\(\)\.roughCut\(v\.id\)/, 'Save the film uses the editor’s cut')
  assert.match(ui, /The editor's cut[\s\S]*The takes in order/)
  assert.match(ui, /v\.writing \|\| v\.filming \|\| v\.editing \|\|/, 'the page looks again while the editor works')
  assert.match(read('../src/preload/index.js'), /editCut: call\('productions:editCut'\)/)
  assert.match(read('../src/main/index.js'), /handle\('productions:editCut', async \(id\) => \{\n?\s*await voices\.release\(\)\n?\s*return productions\.editCut\(id\)/)
  assert.doesNotMatch(ui.slice(ui.indexOf('// The editor (agentic'), ui.indexOf('function FilmSettings')), /—/, 'no em dashes')
})

console.log(`\npassed ${n - failed}, failed ${failed}`)
process.exit(failed ? 1 : 0)
