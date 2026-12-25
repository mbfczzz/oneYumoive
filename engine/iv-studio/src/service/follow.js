// Following the assistant: where in the app a tool's work shows, so the window can go there and point at it while the
// assistant works (the chat sits at the side, the page beside it moves as if the assistant were using it).
// placeOf(tool, args, result) → null for something there is nothing to show for (a look-up of a whole list, a thought),
// or { page, id, things } :
//   page, id   the place, in the words App.jsx's openTarget and __yyOpen take ('edit' + its id, 'character' + id,
//              'voices', 'project' + a film's id, 'shot' + a project's id, 'shinobi-film' + id ...)
//   things     what to point at there, most telling first: 'clip:c1', 'character:tess', 'voice:ab12', 'field:look'.
//              The page marks its parts with data-thing; the first one on screen gets the pointer, all of them the ring.
// Before a tool runs, only its arguments are known (result null): a place then means "go there first, then do it".
// After, the result names what was made (a new edit, a new character), and the place may be a new one.

const has = (v) => typeof v === 'string' && v.length > 0
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {})

// a film's tools: the film's page, and the shot when one is named
const FILM = new Set([
  'get_film', 'update_film', 'set_film_script', 'write_film_script', 'break_down_film', 'edit_film_shot', 'write_film_shot_prompt', 'sketch_film_shots', 'draw_film_face', 'speak_film_line',
  'check_film_continuity', 'make_animatic', 'rework_film_shot', 'film_shot_variants', 'restore_film_shot_prompt', 'write_film_outfits', 'set_film_cinematography', 'set_scene_coverage',
  'use_film_face', 'use_film_recording', 'export_shot_list'
])
// an edit's tools: the editor with that edit open
const EDIT = new Set(['get_edit', 'edit_timeline', 'trim_silences', 'add_media', 'set_edit_settings', 'export_edit', 'export_edit_for_editors', 'cancel_edit_export'])
// the part of the editor a step uses, when it is not the timeline itself: the same button a person would press
const EDIT_SPOT = { export_edit: 'export', cancel_edit_export: 'export', export_edit_for_editors: 'handoff', add_media: 'bin' }
const SIZZLE = new Set(['get_sizzle', 'save_sizzle_plan', 'approve_sizzle_plan', 'make_sizzle_assets', 'sizzle_first_cut'])

// The clips an edit_timeline call names, for the pointer to go to before they change.
function clipsOf(args) {
  const ids = []
  const take = (v) => {
    if (has(v) && !ids.includes(v)) ids.push(v)
  }
  for (const op of Array.isArray(args.ops) ? args.ops : Array.isArray(args.operations) ? args.operations : []) {
    const o = obj(op)
    take(o.clip)
    take(o.clipId)
    for (const c of Array.isArray(o.clipIds) ? o.clipIds : []) take(c)
  }
  for (const c of Array.isArray(args.clipIds) ? args.clipIds : []) take(c)
  return ids.slice(0, 8).map((id) => `clip:${id}`)
}

export function placeOf(tool, args = {}, result = null) {
  const a = obj(args)
  const r = obj(result)
  const done = result !== null && result !== undefined

  // ---------- edits ----------
  // the clips it names, then the button a person would press for it, then the timeline
  if (EDIT.has(tool) && has(a.editId)) return { page: 'edit', id: a.editId, things: [...clipsOf(a), ...(EDIT_SPOT[tool] ? [EDIT_SPOT[tool]] : []), 'timeline'] }
  if (tool === 'create_edit') return done && has(r.id) ? { page: 'edit', id: r.id, things: [] } : { page: 'edits', id: null, things: [] }
  if (tool === 'delete_edit') return { page: 'edits', id: null, things: has(a.editId) ? [`edit:${a.editId}`] : [] }
  if (tool === 'build_rough_cut' || tool === 'sizzle_first_cut') {
    const editId = r.editId || obj(r.edit).id
    if (done && has(editId)) return { page: 'edit', id: editId, things: [] }
  }

  // ---------- films ----------
  if (tool === 'create_film') return done && has(r.id) ? { page: 'project', id: r.id, things: [] } : { page: 'projects', id: null, things: [] }
  if ((FILM.has(tool) || tool === 'build_rough_cut') && has(a.filmId)) return { page: 'project', id: a.filmId, things: has(a.shotId) ? [`filmshot:${a.shotId}`] : [] }

  // ---------- characters and voices ----------
  if (tool === 'save_character') {
    const id = r.id || a.id
    const fields = ['look', 'manner', 'about', 'name', 'voiceId'].filter((k) => a[k] !== undefined).map((k) => `field:${k === 'voiceId' ? 'voice' : k}`)
    return has(id) ? { page: 'character', id, things: [...fields, `character:${id}`] } : { page: 'characters', id: null, things: [] }
  }
  if (['get_character', 'add_character_pictures', 'remove_character_picture'].includes(tool) && has(a.id)) return { page: 'character', id: a.id, things: [`character:${a.id}`] }
  if (tool === 'install_ready_character' || tool === 'delete_character') return { page: 'characters', id: null, things: has(a.id) ? [`character:${a.id}`] : [] }
  if (tool === 'design_voice') return { page: 'voices', id: null, things: ['voice-design'] }
  if (tool === 'keep_voice') return { page: 'voices', id: null, things: done && has(r.id) ? [`voice:${r.id}`] : [] }
  if (tool === 'speak_line') return { page: 'lines', id: null, things: done && has(r.id) ? [`line:${r.id}`] : has(a.voiceId) ? [`voice:${a.voiceId}`] : [] }
  if (tool === 'delete_line') return { page: 'lines', id: null, things: has(a.id) ? [`line:${a.id}`] : [] }

  // ---------- things being made: the place they show once they are started ----------
  if (['make_shot', 'change_video', 'enlarge_video'].includes(tool)) {
    const job = obj(r.job).id ? obj(r.job) : r
    return done && has(job.projectId) ? { page: 'shot', id: job.projectId, things: [] } : null
  }
  if (tool === 'make_image') return done && has(r.id) ? { page: 'image', id: r.id, things: [`image:${r.id}`] } : null
  if (tool === 'make_music') return done ? { page: 'music', id: null, things: has(r.id) ? [`song:${r.id}`] : [] } : null
  if (tool === 'make_sound') return done ? { page: 'sounds', id: null, things: has(r.id) ? [`sound:${r.id}`] : [] } : null
  if (['delete_music', 'rename_music', 'get_music', 'cancel_music'].includes(tool)) return { page: 'music', id: null, things: has(a.songId) ? [`song:${a.songId}`] : [] }
  if (['delete_sound', 'get_sound'].includes(tool)) return { page: 'sounds', id: null, things: has(a.soundId) ? [`sound:${a.soundId}`] : [] }
  if (tool === 'rename_project' && has(a.projectId)) return { page: 'shot', id: a.projectId, things: [] }
  if (tool === 'delete_project') return { page: 'library', id: null, things: has(a.projectId) ? [`shot:${a.projectId}`] : [] }

  // ---------- 智能剪辑 ----------
  if (tool === 'shinobi') {
    const id = obj(a.arguments).project_id || r.project_id
    return has(id) ? { page: 'shinobi-film', id, things: [] } : null
  }
  if (tool === 'shinobi_project' && has(a.projectId)) return { page: 'shinobi-film', id: a.projectId, things: [] }
  if (tool === 'shinobi_setup') return { page: 'shinobi', id: null, things: [] }

  // ---------- a website's film ----------
  if (SIZZLE.has(tool) && has(a.sizzleId)) return { page: 'sizzle', id: a.sizzleId, things: [] }
  if (tool === 'sizzle_capture') return done && has(r.id) ? { page: 'sizzle', id: r.id, things: [] } : null

  return null
}

// The same place twice in a row is not a journey: the window stays where it is and only the pointer moves.
export const samePlace = (a, b) => !!a && !!b && a.page === b.page && (a.id || null) === (b.id || null)

// A tool's result as the model gets it (text), read back for placeOf: JSON when it is JSON.
export function resultOf(text) {
  try {
    const v = JSON.parse(text)
    return v && typeof v === 'object' ? v : {}
  } catch {
    return {}
  }
}
