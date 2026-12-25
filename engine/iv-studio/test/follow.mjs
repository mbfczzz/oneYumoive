// Following the assistant (src/service/follow.js): where each tool's work shows, before it runs and after.
//   node test/follow.mjs
import assert from 'node:assert/strict'
import { placeOf, resultOf, samePlace } from '../src/service/follow.js'

let n = 0
const ok = (label, fn) => {
  fn()
  console.log(`ok  ${label}`)
  n++
}

ok('an edit is changed where it is open: the clips it names first, then the timeline', () => {
  assert.deepEqual(placeOf('edit_timeline', { editId: 'e1', ops: [{ op: 'split_clip', clip: 'c2', at: 3 }, { op: 'update_clip', clip: 'c1', start: 0 }, { op: 'add_title', content: 'Hi' }, { op: 'remove_clip', clip: 'c2' }] }), { page: 'edit', id: 'e1', things: ['clip:c2', 'clip:c1', 'timeline'] })
  assert.deepEqual(placeOf('trim_silences', { editId: 'e1' }), { page: 'edit', id: 'e1', things: ['timeline'] })
  assert.deepEqual(placeOf('trim_silences', { editId: 'e1', clipIds: ['c7'] }), { page: 'edit', id: 'e1', things: ['clip:c7', 'timeline'] })
  assert.deepEqual(placeOf('get_edit', { editId: 'e1' }).things, ['timeline'], 'looking at an edit opens it too')
})
ok('a step that a button does points at that button', () => {
  assert.deepEqual(placeOf('export_edit', { editId: 'e1' }).things, ['export', 'timeline'])
  assert.deepEqual(placeOf('export_edit_for_editors', { editId: 'e1' }).things, ['handoff', 'timeline'])
  assert.deepEqual(placeOf('add_media', { editId: 'e1', items: [] }).things, ['bin', 'timeline'])
})
ok('something new has no place until it exists, then its own page', () => {
  assert.deepEqual(placeOf('create_edit', { name: 'x' }), { page: 'edits', id: null, things: [] })
  assert.deepEqual(placeOf('create_edit', { name: 'x' }, { id: 'e9', name: 'x' }), { page: 'edit', id: 'e9', things: [] })
  assert.equal(placeOf('make_shot', { idea: 'a fox' }), null, 'nothing to show before a shot is started')
  assert.deepEqual(placeOf('make_shot', { idea: 'a fox' }, { id: 'j1', status: 'queued', kind: 'previews', projectId: 'p4', prompt: '…' }), { page: 'shot', id: 'p4', things: [] })
  assert.deepEqual(placeOf('change_video', {}, { job: { id: 'j2', projectId: 'p5' } }), { page: 'shot', id: 'p5', things: [] })
  assert.deepEqual(placeOf('build_rough_cut', { filmId: 'f1' }), { page: 'project', id: 'f1', things: [] }, 'before: the film')
  assert.deepEqual(placeOf('build_rough_cut', { filmId: 'f1' }, { editId: 'e3', placed: 4 }), { page: 'edit', id: 'e3', things: [] }, 'after: the cut it made')
  assert.deepEqual(placeOf('make_music', {}, { id: 's1', status: 'queued' }), { page: 'music', id: null, things: ['song:s1'] })
  assert.deepEqual(placeOf('make_sound', {}, { id: 'n1' }), { page: 'sounds', id: null, things: ['sound:n1'] })
  assert.deepEqual(placeOf('make_image', {}, { id: 'i1' }), { page: 'image', id: 'i1', things: ['image:i1'] })
})
ok('characters and voices: the fields that are written, the voice that is kept', () => {
  assert.deepEqual(placeOf('save_character', { name: '阿青', look: '短发' }), { page: 'characters', id: null, things: [] }, 'a new one: the cast, until she exists')
  assert.deepEqual(placeOf('save_character', { name: '阿青', look: '短发', manner: '爱笑' }, { id: 'ch1', name: '阿青' }), { page: 'character', id: 'ch1', things: ['field:look', 'field:manner', 'field:name', 'character:ch1'] })
  assert.deepEqual(placeOf('save_character', { id: 'ch1', voiceId: 'v2' }), { page: 'character', id: 'ch1', things: ['field:voice', 'character:ch1'] })
  assert.deepEqual(placeOf('design_voice', { description: '清亮' }), { page: 'voices', id: null, things: ['voice-design'] })
  assert.deepEqual(placeOf('keep_voice', { file: '/d/a.wav', name: 'x' }, { id: 'v9' }), { page: 'voices', id: null, things: ['voice:v9'] })
  assert.deepEqual(placeOf('speak_line', { voiceId: 'v9', text: '走吧' }), { page: 'lines', id: null, things: ['voice:v9'] })
  assert.deepEqual(placeOf('speak_line', { voiceId: 'v9', text: '走吧' }, { id: 'l3', file: '/l/x.wav' }), { page: 'lines', id: null, things: ['line:l3'] })
  assert.deepEqual(placeOf('delete_character', { id: 'ch1' }), { page: 'characters', id: null, things: ['character:ch1'] })
})
ok('films, Smart Cut and website films open on their own pages', () => {
  assert.deepEqual(placeOf('edit_film_shot', { filmId: 'f1', shotId: 's2', prompt: '…' }), { page: 'project', id: 'f1', things: ['filmshot:s2'] })
  assert.deepEqual(placeOf('write_film_script', { filmId: 'f1' }), { page: 'project', id: 'f1', things: [] })
  assert.deepEqual(placeOf('create_film', { idea: 'x' }, { id: 'f7' }), { page: 'project', id: 'f7', things: [] })
  assert.deepEqual(placeOf('shinobi', { tool: 'save_timeline', arguments: { project_id: 'k1', timeline: {} } }), { page: 'shinobi-film', id: 'k1', things: [] })
  assert.equal(placeOf('shinobi', { tool: 'read_guide', arguments: { topic: 'agent' } }), null, 'reading a guide happens nowhere')
  assert.deepEqual(placeOf('shinobi', { tool: 'create_project', arguments: { name: 'x' } }, { project_id: 'k2' }), { page: 'shinobi-film', id: 'k2', things: [] })
  assert.deepEqual(placeOf('save_sizzle_plan', { sizzleId: 'z1' }), { page: 'sizzle', id: 'z1', things: [] })
})
ok('look-ups of whole lists, thoughts and the toolbox show nowhere', () => {
  for (const t of ['list_characters', 'list_edits', 'list_projects', 'check_setup', 'write_prompt', 'open_toolbox', 'list_voices', 'get_job', 'list_places', 'show_in_app', 'save_recipe']) assert.equal(placeOf(t, { id: 'x', editId: undefined }), null, t)
  assert.equal(placeOf('edit_timeline', { ops: [] }), null, 'no edit named, no place')
  assert.equal(placeOf('anything', null, null), null)
})
ok('the same place twice is not a journey; a result is read as what it is', () => {
  assert.ok(samePlace({ page: 'edit', id: 'e1' }, { page: 'edit', id: 'e1', things: ['timeline'] }))
  assert.ok(samePlace({ page: 'voices', id: null }, { page: 'voices' }))
  assert.ok(!samePlace({ page: 'edit', id: 'e1' }, { page: 'edit', id: 'e2' }))
  assert.ok(!samePlace(null, { page: 'edit' }))
  assert.deepEqual(resultOf('{"id":"e9"}'), { id: 'e9' })
  assert.deepEqual(resultOf('Error: no such edit'), {})
  assert.deepEqual(resultOf('[1,2]'), [1, 2])
})
console.log(`${n} checks passed`)
