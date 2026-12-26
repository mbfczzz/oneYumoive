// The studio's pages as named actions (the contract is in siteactions.js): everything a person can press there that
// isn't already a tool of its own in mcp/server.js. Each goes through the channel its button uses, asks the question the
// page asks (the price worked out the same way), and gives the model back only what it needs.
import { editPoints, editPrompt, enginePoints, filmModel, filmPoints, NO_FILM, PHOTO_MOVES, pointsWords, VIDEO_EDITS } from './videoedits.js'
import { modelWords, shortLabel, statusWords, takesOf } from './queuemath.js'
import { RELIGHT, TOOL_MODELS, UPSCALE_TIERS } from './picturetools.js'
import { filmPicturePoints, picturePoints } from './imagerefs.js'
import { filmPictureModels } from './sketchplan.js'

// ---------- small things ----------
const SPEND = { approved: true, approvedUsd: 1e9 }
const ROOM = 5500 // characters of a list the model gets at once
const text = (v, n = 300) => (String(v ?? '').length > n ? `${String(v).slice(0, n)}…` : String(v ?? ''))
const base = (p) => String(p || '').split(/[\\/]/).pop()
const yes = (v) => v === true || v === 'true'
const nothing = (note) => ({ nothingToDo: true, note })
const sum = (list) => list.reduce((a, b) => a + b, 0)
const size = (b) => (b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(1)} GB` : b >= 1024 ** 2 ? `${Math.round(b / 1024 ** 2)} MB` : `${Math.max(b ? 1 : 0, Math.round((b || 0) / 1024))} KB`)
const listOf = (v) => (Array.isArray(v) ? v : v == null || v === '' ? [] : [v])
// the fields that are there, without the empty ones
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o?.[k] !== undefined && o[k] !== null && o[k] !== '').map((k) => [k, o[k]]))
// as many as fit, and how many there are
const some = (list, map = (x) => x, room = ROOM) => {
  const items = []
  let used = 0
  for (const x of list || []) {
    const it = map(x)
    used += JSON.stringify(it)?.length || 0
    if (items.length && used > room) break
    items.push(it)
  }
  const total = (list || []).length
  return items.length < total ? { items, total, note: `Only the first ${items.length} of ${total} are shown.` } : { items, total }
}
const nth = (v, n, what) => {
  const i = Math.round(Number(v)) - 1
  if (!(i >= 0 && i < n)) throw new Error(`There is no ${what} ${v}: they run from 1 to ${n}.`)
  return i
}
const one = (list, id, what) => {
  const it = (list || []).find((x) => x.id === id)
  if (!it) throw new Error(`There is no ${what} with the id ${id}. List them first.`)
  return it
}
const kindOf = (file) => (/\.(mp4|m4v|mov|mkv|webm|avi)$/i.test(file || '') ? 'video' : /\.(mp3|wav|flac|m4a|aac|ogg|opus)$/i.test(file || '') ? 'sound' : 'file')
const give = (path, name = base(path)) => [{ path, name, kind: kindOf(path) }]
const job = (j) => (j ? { ...pick(j, ['id', 'name', 'kind', 'status', 'error', 'projectId']), ...(j.outputs?.length ? { files: j.outputs.slice(0, 6).map((o) => pick(o, ['kind', 'candidate', 'path'])) } : {}) } : null)
const picture = (r) => pick(r || {}, ['id', 'name', 'status', 'files', 'error'])
// a patch of only what was given; '' stays, it clears a field
const given = (a, keys) => Object.fromEntries(keys.filter((k) => a[k] !== undefined && a[k] !== null).map((k) => [k, a[k]]))
const change = (patch) => {
  if (!Object.keys(patch).length) throw new Error('Nothing was changed: say what to change.')
  return patch
}

// ---------- the questions ----------
const taken = (price) => (price.startsWith('约') ? `${price}，由中转站扣除` : price)
// Before something goes for good: its own name on the card
const agreeDelete = (c, what, name, lost = '删除后不能恢复。') => c.ok(`删除${what}“${text(name, 60)}”。${lost}`, { [what]: text(name, 80) })
// Before new shots of these lengths (relayRun.js askFilm)
async function agreeFilm(c, seconds, what = '镜头', name = '') {
  const tools = await c.ipc('relay:tools')
  const m = filmModel(tools)
  if (!m) throw new Error(NO_FILM)
  const total = Math.round(sum(seconds.map((s) => Math.max(4, Math.ceil(s)))))
  const price = pointsWords(filmPoints(tools, seconds, '720p'))
  await c.ok(`生成 ${seconds.length} 个${what}，共 ${total} 秒，${taken(price)}。`, { ...(name && { 作品: text(name, 60) }), 模型: m.model, 画质: '720p', 时长: `${total} 秒`, 价格: price })
  return SPEND
}
// The picture model a step runs on: the one asked for, or the one the page would pick
const byOrder = (list) => TOOL_MODELS.map((id) => list.find((f) => f.id === id)).find(Boolean) || list[0]
async function painterOf(c, { model = null, edit = false, tier = null } = {}) {
  const { families } = await c.ipc('images:status')
  const fits = (families || []).filter((f) => f.ready && (!edit || f.edit) && (!tier || f.tiers?.includes(tier)))
  const f = model ? fits.find((x) => x.id === model) : byOrder(fits)
  if (!f) throw new Error(model ? `“${model}”现在不能用来做这一步。list_image_models 里有能用的图片模型。` : '中转站里还没有能做这一步的图片模型。')
  return f
}
// Before n pictures are drawn, refs reference pictures going along with each
async function agreePictures(c, n, what, f, { refs = 1, tier = null, points = picturePoints(f, { refs, tier }), name = '' } = {}) {
  const price = pointsWords(Number.isFinite(points) ? points * n : null)
  await c.ok(`${what}，共 ${n} 张图片，${taken(price)}。`, { ...(name && { 作品: text(name, 60) }), 图片模型: f?.label || '自动', 张数: `${n} 张`, 价格: price })
  return SPEND
}
// Before shots lined up in the queue start (paidConfirm.js). Refused, or anything going wrong: they come off again.
async function agreeQueue(c, { items = [], held = [] } = {}, what = '个镜头') {
  const left = held.map((h) => ({ label: h.label, why: h.why }))
  if (!items.length) return { ...nothing('Nothing was lined up.'), held: left }
  try {
    const tools = await c.ipc('relay:tools').catch(() => null)
    const each = items.map((i) => queuedPoints(tools, i))
    const price = pointsWords(each.every((n) => Number.isFinite(n)) ? sum(each) : null)
    const total = Math.round(sum(items.map((i) => (Number(i.input?.seconds) || 5) * takesOf(i.input))))
    await c.ok(`拍 ${items.length} ${what}，共 ${total} 秒，${taken(price)}。`, {
      ...Object.fromEntries(items.slice(0, 8).map((i, k) => [`${k + 1} · ${modelWords(i)}`, `${shortLabel(i.label)}${i.input?.seconds ? `，${i.input.seconds} 秒` : ''}`])),
      ...(items.length > 8 ? { 其余: `${items.length - 8} ${what}` } : {}),
      价格: price
    })
  } catch (err) {
    for (const it of items) await c.ipc('runqueue:remove', it.id).catch(() => {})
    throw err
  }
  await c.ipc('runqueue:approve', items.map((i) => ({ id: i.id, spend: SPEND })))
  return { queued: items.map((i) => ({ id: i.id, label: i.label })), held: left, note: 'They film one after another from the queue.' }
}
export const queuedPoints = (tools, it) => {
  const s = Array(takesOf(it.input)).fill(Number(it.input?.seconds) || 5)
  return it.input?.engine ? enginePoints(tools, it.input.engine, s, it.input.tier) : filmPoints(tools, s, it.input?.tier)
}
// Before a tool of the relay runs on something that exists
async function agreeTool(c, title, model, points, show = {}) {
  const price = pointsWords(points)
  await c.ok(`${title}，${taken(price)}。`, { ...show, ...(model && { 模型: model }), 价格: price })
  return SPEND
}
// Before something the relay prices only afterwards
async function agreeCost(c, title, show = {}) {
  await c.ok(`${title}，按中转站的价格扣费。`, show)
}
// Before a piece of sound: one call to the relay's sound model. Returns the yes to pass on.
async function agreeSound(c, title, show) {
  const each = (await c.ipc('relay:tools').catch(() => null))?.audio?.points
  if (each > 0) await c.ok(`${title}，${pointsWords(each)}，由中转站扣除。`, show)
  else await agreeCost(c, title, show)
  return { approved: true, approvedUsd: 1e9 }
}

// ---------- what the model gets of each thing ----------
const mvView = (m) => ({
  ...pick(m, ['id', 'name', 'idea', 'aspect', 'cast', 'cover', 'finished']),
  song: pick(m.song, ['name', 'duration', 'bpm']),
  references: (m.refs || []).map((r) => pick(r, ['id', 'name', 'kind', 'description'])),
  scenes: some((m.scenes || []).map((s, i) => [s, i]), ([s, i]) => ({ number: i + 1, start: s.start, end: s.end, prompt: text(s.prompt, 160), sings: s.sings, state: s.state?.fresh ? 'finished' : s.state?.busy ? s.state.queued?.why || 'filming' : s.state?.queueError || (s.state?.changed ? 'changed since filmed' : 'not filmed'), ...pick({ file: s.state?.clip?.path }, ['file']) }), 4200)
})
const kfView = (k) => ({
  ...pick(k, ['id', 'name', 'idea', 'loop', 'pace', 'sound', 'aspect']),
  song: k.song?.name || null,
  pictures: (k.pictures || []).map((p) => pick(p, ['id', 'name'])),
  moves: (k.moves || []).map((m) => ({ number: m.index + 1, key: m.key, seconds: m.seconds, line: text(m.line, 120), state: m.state?.busy ? 'filming' : m.state?.error ? text(m.state.error, 120) : m.state?.fresh ? 'finished' : m.state?.changed ? 'changed since filmed' : 'not filmed' }))
})
const seqView = (q) => ({
  ...pick(q, ['id', 'name', 'aspect', 'character', 'look']),
  shots: (q.shots || []).map((s, i) => ({ number: i + 1, id: s.id, prompt: text(s.prompt, 300), seconds: s.seconds, link: s.link, ...pick(s, ['picture', 'clip', 'error']), state: s.busy ? 'filming' : s.fresh ? 'finished' : s.clip ? 'changed since filmed' : s.ready ? 'not filmed' : 'waits for the shot before it' }))
})
const camView = (v) => ({
  ...pick(v, ['id', 'name', 'genre', 'idea', 'seconds', 'animal', 'filmer', 'scene', 'action', 'beats', 'sound', 'phone', 'phoneFile']),
  sheets: (v.sheets || []).map((s) => pick(s, ['id', 'status', 'files', 'error'])),
  missing: (v.check?.items || []).filter((x) => !x.ok).map((x) => text(x.why, 120)),
  takes: job(v.state?.previews),
  state: v.state?.busy ? 'filming' : v.state?.clip ? (v.state.fresh ? 'finished' : 'changed since filmed') : v.state?.previews ? 'pick a take' : 'not filmed',
  ...pick({ file: v.state?.clip?.path }, ['file'])
})
const rebuildView = (r) => ({
  ...pick(r, ['id', 'name', 'status', 'editId', 'toPaint']),
  change: r.swap?.ask || null,
  planApproved: !!r.planApprovedAt,
  framesApproved: !!r.framesApprovedAt,
  secondsToFilm: sum(r.toFilm || []),
  shots: some(r.shots, (s) => ({ number: s.index, seconds: s.duration, route: s.route || s.suggested, prompt: text(s.prompt, 160), framesReady: !!s.frames, ...(s.take ? { take: s.take.status, ...pick(s.take, ['final', 'error']) } : {}) }), 4200)
})
const sizzleView = (s) => ({ ...pick(s, ['id', 'name', 'url', 'format', 'status', 'editId', 'shinobiId']), ask: s.ask || null, scenes: some(s.scenes || s.plan?.scenes || [], (x) => ({ ...pick(x, ['id', 'kind', 'seconds']), prompt: text(x.prompt || x.capture, 120), voice: text(x.voice, 120) }), 3500) })
const filmView = (v) => ({ ...pick(v, ['id', 'name', 'step', 'totals']), director: v.director ? pick(v.director, ['on', 'stage', 'waiting']) : null })
const itemView = (i) => ({ id: i.id, label: shortLabel(i.label), state: statusWords(i), status: i.status, seconds: i.input?.seconds || null, ...pick(i, ['error', 'jobId', 'projectId']) })
const coverView = (list) => some(list, (x) => pick(x, ['file', 'label']))
const shotIn = (v, id) => {
  for (const [i, sc] of (v.scenes || []).entries()) {
    const k = sc.shots.findIndex((x) => x.id === id)
    if (k >= 0) return { sc, sh: sc.shots[k], name: `场景 ${i + 1} · 镜头 ${k + 1}` }
  }
  throw new Error(`There is no shot ${id} in this film. get_film lists them.`)
}
const film = (c, id) => c.ipc('productions:get', id)
// the picture model a film draws with (productions.js pictureModels)
async function filmPainter(c, v, edit) {
  const { families = [] } = await c.ipc('images:status')
  const { editor, drawer } = filmPictureModels(families, v.settings?.picture)
  return edit ? editor : drawer
}
const agreeLook = async (c, v, title, redo) => {
  const f = await filmPainter(c, v)
  const has = (x) => x.pictures?.length
  const used = (v.locations || []).filter((l) => (v.scenes || []).some((s) => (s.location || '').toLowerCase() === l.name.toLowerCase()))
  const n = used.filter((l) => redo || !has(l)).length + (v.props || []).filter((x) => redo || !has(x)).length
  const each = pointsWords(filmPicturePoints(f))
  await c.ok(`${title}。场景和道具各画一张图，目前要画约 ${n} 张，每张${taken(each)}。实际张数以剧本里的场景和道具为准。`, { 影片: text(v.name, 60), 图片模型: f?.label || '自动', 每张: each })
  return SPEND
}
const deleting = (channel, what, list, lost) => async (a, c, id = a.id) => {
  const it = one(await c.ipc(list), id, what)
  await agreeDelete(c, what, it.name, lost)
  await c.ipc(channel, id)
  return { deleted: it.name }
}
const STUDIO_LOST = '里面拍好的备选也会一起从工作室里拿掉，不能恢复。'

// ---------- music video ----------
const musicvideo = {
  about: 'Music videos: a song cut into scenes on its bars, each scene filmed, then laid over the song as an edit',
  note: 'Order: create_music_video, map_music_video, write_music_video_scenes, film_music_video, assemble_music_video. Scene numbers count from 1.',
  actions: [
    { id: 'list_music_videos', label: '查看音乐视频', does: 'Every music video.', args: {}, asks: null, reads: true, run: async (a, c) => some(await c.ipc('mv:list'), (m) => pick(m, ['id', 'name', 'song', 'seconds', 'scenes', 'aspect'])) },
    { id: 'get_music_video', label: '打开音乐视频', does: 'One music video: song, cast, references, scenes and where each scene is.', args: { id: 'the music video' }, asks: null, reads: true, run: async (a, c) => mvView(await c.ipc('mv:get', a.id)) },
    {
      id: 'create_music_video', label: '新建音乐视频', does: 'A new music video from a song.',
      args: { song: "the sound file's path (list_music, or an attached file)", 'name?': 'its name', 'songName?': "the song's name", 'idea?': 'what it shows', 'aspect?': '16:9 or 9:16', 'cast?': 'up to 4: [{character: character id, part, singer: true for the one who sings}]' }, asks: null,
      run: async (a, c) => mvView(await c.ipc('mv:create', { ...given(a, ['song', 'name', 'songName', 'idea', 'aspect']), cast: listOf(a.cast) }))
    },
    {
      id: 'change_music_video', label: '修改音乐视频', does: 'Change its name, idea, shape, cast or cover.', args: { id: 'the music video', 'name?': 'new name', 'idea?': 'new idea', 'aspect?': '16:9 or 9:16', 'cast?': 'the whole cast: [{character, part, singer, outfit}]', 'cover?': "a picture's path, or '' for none" }, asks: null,
      run: async (a, c) => {
        const patch = change(given(a, ['name', 'idea', 'aspect', 'cast', 'cover']))
        if ('cover' in patch) patch.cover = patch.cover || null
        return mvView(await c.ipc('mv:save', a.id, patch))
      }
    },
    {
      id: 'map_music_video', label: '听歌并分场', does: "Find the song's beat and parts and cut it into scenes. again makes a fresh cut and drops the scenes there are.", args: { id: 'the music video', 'again?': 'true to replace the scenes' }, asks: 'change',
      run: async (a, c) => {
        const m = await c.ipc('mv:get', a.id)
        const had = m.scenes?.length || 0
        if (had && yes(a.again)) await c.ok(`把“${text(m.name, 60)}”重新分场，现在的 ${had} 场和它们的提示词会被换掉。`, { 音乐视频: m.name, 现在: `${had} 场` })
        const v = mvView(await c.ipc('mv:map', a.id, { replan: yes(a.again) }))
        return had && yes(a.again) ? v : { ...v, noCard: true }
      }
    },
    {
      id: 'change_music_video_scene', label: '修改音乐视频的场景', does: 'Split a scene, merge it with the next, move the cut after it, or set what is in it.',
      args: { id: 'the music video', scene: 'scene number', op: 'split, merge, move (by steps bars), cut (at a time) or set', 'at?': 'split and cut: seconds into the song', 'steps?': 'move: bars, negative is earlier', 'prompt?': 'set: what happens', 'sings?': 'set: true or false', 'cast?': 'set: character ids in it, or null for everyone', 'refs?': 'set: reference ids shown (up to 4)', 'engine?': "set: seedance or happywan for this scene, '' for the video's own" }, asks: null,
      run: async (a, c) => {
        const m = await c.ipc('mv:get', a.id)
        const index = nth(a.scene, m.scenes.length, 'scene')
        const set = a.op === 'set' ? { ...given(a, ['prompt', 'sings', 'cast', 'refs']), ...(a.engine !== undefined ? { video: a.engine ? { engine: a.engine, payer: 'fal' } : null } : {}) } : {}
        if (a.op === 'set') change(set)
        return mvView(await c.ipc('mv:edit', a.id, { op: a.op, index, ...given(a, ['steps', 'at']), ...set }))
      }
    },
    {
      id: 'write_music_video_scenes', label: '写音乐视频的提示词', does: 'Write the prompts of the scenes without one, or of the given scenes. Takes a while.', args: { id: 'the music video', 'scenes?': 'scene numbers', 'overwrite?': 'true to write over prompts there are' }, asks: null,
      run: async (a, c) => {
        const m = await c.ipc('mv:get', a.id)
        const only = a.scenes == null ? null : listOf(a.scenes).map((n) => nth(n, m.scenes.length, 'scene'))
        const r = await c.ipc('mv:write', a.id, { only, overwrite: yes(a.overwrite) })
        return { written: r.written.map((i) => i + 1), video: mvView(r.video) }
      }
    },
    {
      id: 'film_music_video', label: '拍音乐视频', does: 'Film every scene with a prompt that is not finished, or the given scenes (again).', args: { id: 'the music video', 'scenes?': 'scene numbers' }, asks: 'paid',
      run: async (a, c) => {
        const m = await c.ipc('mv:get', a.id)
        const only = a.scenes == null ? null : listOf(a.scenes).map((n) => nth(n, m.scenes.length, 'scene'))
        return agreeQueue(c, await c.ipc('mv:queuePaid', a.id, only ? { only } : {}), '场')
      }
    },
    { id: 'assemble_music_video', label: '拼成音乐视频', does: 'Lay the finished scenes over the song as a new edit.', args: { id: 'the music video', 'name?': "the edit's name" }, asks: null, run: async (a, c) => c.ipc('mv:assemble', a.id, given(a, ['name'])) },
    { id: 'add_music_video_reference', label: '添加参考图', does: 'Add a picture of a person, product, place or thing the scenes can show (up to 8).', args: { id: 'the music video', picture: "the picture's path", 'name?': 'what it is called', 'kind?': 'person, product, place or thing', 'description?': 'what it is' }, asks: null, run: async (a, c) => mvView(await c.ipc('mv:addRef', a.id, given(a, ['picture', 'name', 'kind', 'description']))) },
    { id: 'change_music_video_reference', label: '修改参考图', does: "Change a reference's name, kind or description.", args: { id: 'the music video', refId: 'the reference', 'name?': 'new name', 'kind?': 'person, product, place or thing', 'description?': 'what it is' }, asks: null, run: async (a, c) => mvView(await c.ipc('mv:updateRef', a.id, a.refId, change(given(a, ['name', 'kind', 'description'])))) },
    {
      id: 'remove_music_video_reference', label: '删除参考图', does: 'Take a reference out of the music video and its scenes.', args: { id: 'the music video', refId: 'the reference' }, asks: 'delete',
      run: async (a, c) => {
        const r = one((await c.ipc('mv:get', a.id)).refs, a.refId, 'reference')
        await agreeDelete(c, '参考图', r.name, '用到它的场景里也会拿掉。')
        return mvView(await c.ipc('mv:removeRef', a.id, a.refId))
      }
    },
    { id: 'delete_music_video', label: '删除音乐视频', does: 'Delete a music video. The song and its edits stay.', args: { id: 'the music video' }, asks: 'delete', run: deleting('mv:delete', '音乐视频', 'mv:list', STUDIO_LOST) }
  ]
}

// ---------- keyframes ----------
const keyframes = {
  about: 'Keyframes: pictures in order become one video that moves from each to the next',
  note: 'Moves count from 1: move 1 goes from picture 1 to picture 2.',
  actions: [
    { id: 'list_keyframe_videos', label: '查看关键帧视频', does: 'Every keyframes video.', args: {}, asks: null, reads: true, run: async (a, c) => some(await c.ipc('kf:list'), (k) => pick(k, ['id', 'name', 'pictures', 'loop'])) },
    { id: 'get_keyframe_video', label: '打开关键帧视频', does: 'One keyframes video: its pictures, moves and where each move is.', args: { id: 'the keyframes video' }, asks: null, reads: true, run: async (a, c) => kfView(await c.ipc('kf:get', a.id)) },
    {
      id: 'create_keyframe_video', label: '新建关键帧视频', does: 'A new keyframes video from pictures in order.',
      args: { pictures: 'picture paths in order (2 to 24)', 'name?': 'its name', 'idea?': 'what connects them', 'loop?': 'true to come back to the first', 'pace?': 'seconds a move (4 to 15)', 'sound?': "silent, song, or h3 for the shots' own sound", 'aspect?': '16:9, 9:16 or 1:1', 'song?': "sound song: the sound file's path" }, asks: null,
      run: async (a, c) => kfView(await c.ipc('kf:create', { ...given(a, ['name', 'idea', 'loop', 'pace', 'sound', 'aspect']), pictures: listOf(a.pictures), ...(a.song ? { song: { file: a.song, name: base(a.song) } } : {}) }))
    },
    {
      id: 'change_keyframe_video', label: '修改关键帧视频', does: 'Change its settings, or one move (its seconds and what happens in it).',
      args: { id: 'the keyframes video', 'name?': 'new name', 'idea?': 'new idea', 'loop?': 'true or false', 'pace?': 'seconds a move', 'sound?': 'silent, song or h3', 'aspect?': '16:9, 9:16 or 1:1', 'move?': 'the number of the move to change', 'seconds?': 'that move: 4 to 15', 'line?': 'that move: what happens' }, asks: null,
      run: async (a, c) => {
        const patch = given(a, ['name', 'idea', 'loop', 'pace', 'sound', 'aspect'])
        if (a.move != null) {
          const k = await c.ipc('kf:get', a.id)
          patch.move = { key: k.moves[nth(a.move, k.moves.length, 'move')].key, ...given(a, ['seconds', 'line']) }
        }
        return kfView(await c.ipc('kf:save', a.id, change(patch)))
      }
    },
    { id: 'add_keyframe_pictures', label: '添加关键帧图片', does: 'Add pictures at the end.', args: { id: 'the keyframes video', pictures: 'picture paths' }, asks: null, run: async (a, c) => kfView(await c.ipc('kf:addPictures', a.id, listOf(a.pictures))) },
    { id: 'reorder_keyframe_pictures', label: '调整关键帧顺序', does: 'Put the pictures in a new order.', args: { id: 'the keyframes video', order: 'every picture id, in the new order' }, asks: null, run: async (a, c) => kfView(await c.ipc('kf:reorder', a.id, listOf(a.order))) },
    {
      id: 'remove_keyframe_picture', label: '拿掉关键帧图片', does: 'Take a picture out of the video.', args: { id: 'the keyframes video', pictureId: 'the picture' }, asks: 'delete',
      run: async (a, c) => {
        const p = one((await c.ipc('kf:get', a.id)).pictures, a.pictureId, 'picture')
        await agreeDelete(c, '关键帧图片', p.name || base(p.file), '它前后的两段会合成一段，需要重新拍。')
        return kfView(await c.ipc('kf:removePicture', a.id, a.pictureId))
      }
    },
    { id: 'set_keyframe_song', label: '设置关键帧视频的歌', does: 'Set the song under it, or take it off by leaving song out.', args: { id: 'the keyframes video', 'song?': "the sound file's path" }, asks: null, run: async (a, c) => kfView(await c.ipc('kf:setSong', a.id, a.song ? { file: a.song, name: base(a.song) } : null)) },
    {
      id: 'film_keyframe_video', label: '拍关键帧视频', does: 'Film the moves that are not finished, or one move (again).', args: { id: 'the keyframes video', 'move?': 'one move number' }, asks: 'paid',
      run: async (a, c) => {
        const k = await c.ipc('kf:get', a.id)
        const index = a.move == null ? null : nth(a.move, k.moves.length, 'move')
        const want = index == null ? k.moves.filter((m) => !m.state.fresh && !m.state.busy && !m.state.doubt) : [k.moves[index]]
        const doubts = k.moves.filter((m) => m.state.doubt).map((m) => m.index + 1)
        if (!want.length) return nothing(doubts.length ? `Move ${doubts.join(', ')} failed, but the relay may have charged for it: the relay’s records have to be checked first. Then film it by its number.` : 'Every move is finished or being filmed.')
        const spend = await agreeFilm(c, want.map((m) => m.seconds), '镜头', k.name)
        const r = await c.ipc('kf:film', a.id, index, { spend })
        return { started: (r.started || []).map((x) => ({ move: x.index + 1, jobId: x.jobId })) }
      }
    },
    { id: 'assemble_keyframe_video', label: '拼成关键帧视频', does: 'Join the finished moves as a new edit.', args: { id: 'the keyframes video', 'name?': "the edit's name" }, asks: null, run: async (a, c) => c.ipc('kf:assemble', a.id, given(a, ['name'])) },
    { id: 'delete_keyframe_video', label: '删除关键帧视频', does: 'Delete a keyframes video. Its edits stay.', args: { id: 'the keyframes video' }, asks: 'delete', run: deleting('kf:delete', '关键帧视频', 'kf:list', STUDIO_LOST) }
  ]
}

// ---------- animal cam ----------
const animalcam = {
  about: 'Animal cam: one phone-style vertical clip of an animal doing something people do',
  note: 'It needs an animal (a reference sheet or a character with a picture), an idea and its beats; get_animal_cam lists what is still missing.',
  actions: [
    { id: 'list_animal_cams', label: '查看动物镜头', does: 'Every animal cam.', args: {}, asks: null, reads: true, run: async (a, c) => some(await c.ipc('ac:list'), (x) => pick(x, ['id', 'name', 'animal', 'species', 'genre', 'seconds', 'finished'])) },
    { id: 'get_animal_cam', label: '打开动物镜头', does: 'One animal cam: every field, its sheets, what is missing and its takes.', args: { id: 'the animal cam' }, asks: null, reads: true, run: async (a, c) => camView(await c.ipc('ac:get', a.id)) },
    {
      id: 'create_animal_cam', label: '新建动物镜头', does: 'A new animal cam.', args: { idea: 'what the animal does, in one line', 'name?': 'its name', 'genre?': 'gym, comedy, secret, horror or wholesome', 'animal?': '{name, species: cat|dog|rabbit|hamster|parrot|horse|pig|goat|duck|other, characterId, describe, outfit: [..]}', 'seconds?': '5, 10 or 15' }, asks: null,
      run: async (a, c) => camView(await c.ipc('ac:create', given(a, ['idea', 'name', 'genre', 'animal', 'seconds'])))
    },
    {
      id: 'change_animal_cam', label: '修改动物镜头', does: 'Change any part; only the fields given inside a part change.',
      args: { id: 'the animal cam', 'name?': 'new name', 'idea?': 'new idea', 'genre?': 'gym, comedy, secret, horror or wholesome', 'seconds?': '5, 10 or 15', 'animal?': '{name, species, characterId, describe, outfit, cm, state: dry|soaked|muddy|snowy|dusty}', 'filmer?': '{distance: close|audience|secret, side, facing, move: none|flinch|whip|zoom|focus, trigger, at}', 'scene?': '{place, floor, light, time, anchor, extras: [{who, task, thing}], bystander, reactor, reactAt}', 'action?': '{what, equipment, paws, object, load: none|light|heavy}', 'beats?': '{hook, build, progress, payoff, ending}', 'sound?': '{hook, hookAt, room, animal, animalAt, random, randomAt, more, breathing}', 'phone?': 'true for the look of a phone video' }, asks: null,
      run: async (a, c) => camView(await c.ipc('ac:save', a.id, change(given(a, ['name', 'idea', 'genre', 'seconds', 'animal', 'filmer', 'scene', 'action', 'beats', 'sound', 'phone']))))
    },
    { id: 'set_animal_photo', label: '设置动物的照片', does: "Set the animal's photo (the reference sheet is drawn from it), or take it off by leaving it out.", args: { id: 'the animal cam', 'photo?': "the picture's path" }, asks: null, run: async (a, c) => camView(await c.ipc('ac:setPhoto', a.id, a.photo || null)) },
    { id: 'set_animal_sheet', label: '选用动物参考图', does: "Use a picture as the animal's reference sheet (one of get_animal_cam's sheets, or any picture), or take it off by leaving it out.", args: { id: 'the animal cam', 'sheet?': "the picture's path" }, asks: null, run: async (a, c) => camView(await c.ipc('ac:setSheet', a.id, a.sheet || null)) },
    {
      id: 'draw_animal_sheets', label: '画动物参考图', does: 'Draw reference sheets from the photo, or from the description. The person then picks one (set_animal_sheet).', args: { id: 'the animal cam', 'count?': '1 to 4 (2)', 'model?': 'a list_image_models id' }, asks: 'paid',
      run: async (a, c) => {
        const v = await c.ipc('ac:get', a.id)
        if (!v.animal.photo && !v.animal.describe) throw new Error('Add a photo of the animal, or describe it, first.')
        const f = await painterOf(c, { model: a.model, edit: !!v.animal.photo })
        const count = Math.max(1, Math.min(4, Math.round(Number(a.count)) || 2))
        const spend = await agreePictures(c, count, '画动物参考图', f, { name: v.name, refs: v.animal.photo ? 1 : 0 })
        return picture(await c.ipc('ac:makeSheet', a.id, { model: f.id, count, spend }))
      }
    },
    { id: 'animal_cam_ideas', label: '想动物镜头的点子', does: 'A few ideas for this animal and genre.', args: { id: 'the animal cam' }, asks: null, reads: true, run: async (a, c) => ({ ideas: await c.ipc('ac:ideas', a.id) }) },
    { id: 'write_animal_beats', label: '写动物镜头的节奏', does: 'Write its scene, action, beats and sounds from the idea; what is filled in stays unless overwrite.', args: { id: 'the animal cam', 'overwrite?': 'true to write over them' }, asks: null, run: async (a, c) => camView(await c.ipc('ac:draftBeats', a.id, { overwrite: yes(a.overwrite) })) },
    {
      id: 'film_animal_cam', label: '拍动物镜头', does: 'Film 1 to 4 takes to pick from.', args: { id: 'the animal cam', 'takes?': '1 to 4 (1)', 'anyway?': 'true to film although something is missing' }, asks: 'paid',
      run: async (a, c) => {
        const v = await c.ipc('ac:get', a.id)
        if (v.state.busy) return nothing('It is being filmed already.')
        const misses = v.check.items.filter((x) => !x.ok)
        if (misses.length && !yes(a.anyway)) throw new Error(`Not filmed yet: ${misses.length} things are missing. ${misses.map((x) => x.why).join(' ')}`)
        const takes = Math.max(1, Math.min(4, Math.round(Number(a.takes)) || 1))
        const spend = await agreeFilm(c, Array(takes).fill(v.seconds), takes > 1 ? '备选' : '视频', v.name)
        return job(await c.ipc('ac:hunt', a.id, { previews: takes, anyway: yes(a.anyway), spend }))
      }
    },
    { id: 'pick_animal_take', label: '选定动物镜头', does: 'Make a take the finished clip. Free.', args: { id: 'the animal cam', take: 'the take number' }, asks: null, run: async (a, c) => job(await c.ipc('ac:finish', a.id, { candidate: Number(a.take) })) },
    {
      id: 'animal_phone_look', label: '做成手机拍的样子', does: 'A copy of the finished clip that looks filmed on a phone. Free.', args: { id: 'the animal cam' }, asks: null,
      run: async (a, c) => {
        const r = await c.ipc('ac:phone', a.id)
        return { file: r.file, handOver: give(r.file) }
      }
    },
    { id: 'animal_cam_to_edit', label: '动物镜头放进剪辑', does: 'Put the finished clip in a new edit.', args: { id: 'the animal cam', 'name?': "the edit's name" }, asks: null, run: async (a, c) => c.ipc('ac:assemble', a.id, given(a, ['name'])) },
    { id: 'save_animal_as_character', label: '把动物存成角色', does: 'Save the animal with its sheet as a character.', args: { id: 'the animal cam' }, asks: null, run: async (a, c) => camView(await c.ipc('ac:saveCharacter', a.id)) },
    { id: 'delete_animal_cam', label: '删除动物镜头', does: 'Delete an animal cam. Its edits stay.', args: { id: 'the animal cam' }, asks: 'delete', run: deleting('ac:delete', '动物镜头', 'ac:list', STUDIO_LOST) }
  ]
}

// ---------- rebuild ----------
const rebuild = {
  about: 'Rebuild: a video taken apart into shots and filmed again, with a change',
  note: 'Order: read_video_to_rebuild, plan_rebuild, approve_rebuild_plan, draw_rebuild_frames, approve_rebuild_frames, film_rebuild, rebuild_first_cut. Approve a step only when the person has seen it and said yes.',
  actions: [
    { id: 'list_rebuilds', label: '查看重制', does: 'Every rebuild.', args: {}, asks: null, reads: true, run: async (a, c) => some(await c.ipc('rebuild:list'), (r) => pick(r, ['id', 'name', 'status', 'shots', 'seconds'])) },
    { id: 'get_rebuild', label: '打开重制', does: 'One rebuild: its plan, frames and shots.', args: { id: 'the rebuild' }, asks: null, reads: true, run: async (a, c) => rebuildView(await c.ipc('rebuild:get', a.id)) },
    {
      id: 'read_video_to_rebuild', label: '拆解原片', does: 'Take a video (up to 2 minutes) apart into shots. The person confirms it is theirs to rework.', args: { file: "the video's path", 'change?': 'what should be different in the new version', 'name?': 'its name' }, asks: 'account',
      run: async (a, c) => {
        await c.ok(`重制“${text(base(a.file), 60)}”。请确认这段视频是你做的，或者你有权改编它。`, { 原片: base(a.file), 想改什么: text(a.change || '不改', 200) })
        return rebuildView(await c.ipc('rebuild:read', { file: a.file, rights: true, ...given(a, ['name']), swap: a.change ? { ask: String(a.change) } : null }))
      }
    },
    { id: 'plan_rebuild', label: '看懂镜头并写计划', does: 'Look at every shot and write the plan. Takes a while.', args: { id: 'the rebuild' }, asks: null, run: async (a, c) => rebuildView(await c.ipc('rebuild:readWithWriter', a.id)) },
    {
      id: 'change_rebuild_shot', label: '修改重制的镜头', does: "Change a shot's plan. The plan then needs approving again.", args: { id: 'the rebuild', shot: 'the shot number', 'route?': 'h3 (film again), still (a still picture), keep (the original) or own (another clip)', 'prompt?': 'what to film', 'file?': "route own: the clip's path" }, asks: null,
      run: async (a, c) => rebuildView(await c.ipc('rebuild:setShot', a.id, Number(a.shot), change(given(a, ['route', 'prompt', 'file']))))
    },
    { id: 'approve_rebuild_plan', label: '确认重制计划', does: 'Approve the plan, once the person has said it is right.', args: { id: 'the rebuild' }, asks: null, run: async (a, c) => rebuildView(await c.ipc('rebuild:approvePlan', a.id)) },
    {
      id: 'draw_rebuild_frames', label: '画重制的首尾帧', does: 'Make the first and last frame of each shot to film again.', args: { id: 'the rebuild', 'model?': 'a list_image_models id' }, asks: 'paid',
      run: async (a, c) => {
        const r = await c.ipc('rebuild:get', a.id)
        // frames with nothing to change are taken from the video, free
        if (!r.toPaint) return { ...rebuildView(await c.ipc('rebuild:makeFrames', a.id, {})), noCard: true }
        const f = await painterOf(c, { model: a.model, edit: true })
        const spend = await agreePictures(c, r.toPaint, '画重制的首尾帧', f, { name: r.name, refs: r.swap?.picture ? 2 : 1 })
        return rebuildView(await c.ipc('rebuild:makeFrames', a.id, { model: f.id, spend }))
      }
    },
    { id: 'approve_rebuild_frames', label: '确认重制的画面', does: 'Approve the frames, once the person has said they are right.', args: { id: 'the rebuild' }, asks: null, run: async (a, c) => rebuildView(await c.ipc('rebuild:approveFrames', a.id)) },
    {
      id: 'film_rebuild', label: '重拍镜头', does: 'Film the shots that are not filmed yet.', args: { id: 'the rebuild' }, asks: 'paid',
      run: async (a, c) => {
        const r = await c.ipc('rebuild:get', a.id)
        if (!r.toFilm.length) return nothing('No shot is waiting to be filmed.')
        if (!r.framesApprovedAt) throw new Error('The frames need approving first.')
        const spend = await agreeFilm(c, r.toFilm, '镜头', r.name)
        return rebuildView(await c.ipc('rebuild:makeShots', a.id, { spend }))
      }
    },
    {
      id: 'redo_rebuild_shot', label: '拿掉重拍的镜头', does: "Drop a shot's take so film_rebuild films it again.", args: { id: 'the rebuild', shot: 'the shot number' }, asks: 'delete',
      run: async (a, c) => {
        const r = await c.ipc('rebuild:get', a.id)
        const s = r.shots.find((x) => x.index === Number(a.shot))
        if (!s?.take) return nothing('That shot has no take.')
        await c.ok(`拿掉“${text(r.name, 60)}”第 ${s.index} 个镜头拍好的画面，之后可以再拍一次，会另外扣费。`, { 重制: r.name, 镜头: `第 ${s.index} 个` })
        return rebuildView(await c.ipc('rebuild:redoShot', a.id, s.index))
      }
    },
    { id: 'rebuild_first_cut', label: '拼成重制初剪', does: 'Put the shots together as a new edit.', args: { id: 'the rebuild' }, asks: null, run: async (a, c) => pick(await c.ipc('rebuild:firstCut', a.id), ['editId', 'placed', 'kept', 'missing', 'warnings']) },
    { id: 'delete_rebuild', label: '删除重制', does: 'Delete a rebuild. The original video and its edits stay.', args: { id: 'the rebuild' }, asks: 'delete', run: deleting('rebuild:delete', '重制', 'rebuild:list') }
  ]
}

// ---------- sequences ----------
const sequences = {
  about: 'Sequences: a row of shots where each can carry on from the last frame of the one before',
  actions: [
    { id: 'list_sequences', label: '查看连续镜头', does: 'Every sequence.', args: {}, asks: null, reads: true, run: async (a, c) => some(await c.ipc('sequences:list'), (q) => pick(q, ['id', 'name', 'shots', 'seconds', 'filmed'])) },
    { id: 'get_sequence', label: '打开连续镜头', does: 'One sequence and its shots.', args: { id: 'the sequence' }, asks: null, reads: true, run: async (a, c) => seqView(await c.ipc('sequences:get', a.id)) },
    { id: 'create_sequence', label: '新建连续镜头', does: 'A new sequence with two empty shots.', args: { 'name?': 'its name', 'aspect?': '16:9, 9:16 or 1:1', 'character?': 'a character id, or none', 'look?': 'the look every shot shares' }, asks: null, run: async (a, c) => seqView(await c.ipc('sequences:create', given(a, ['name', 'aspect', 'character', 'look']))) },
    {
      id: 'change_sequence', label: '修改连续镜头', does: 'Change a sequence. shots replaces the whole list: keep the id of each shot that stays.', args: { id: 'the sequence', 'name?': 'new name', 'aspect?': '16:9, 9:16 or 1:1', 'character?': 'a character id, or none', 'look?': 'the look', 'shots?': 'up to 12: [{id, prompt, seconds: 4 to 15, link: carry (from the last frame) or cut, picture: opening picture path of a cut}]' }, asks: 'delete',
      run: async (a, c) => {
        const patch = change(given(a, ['name', 'aspect', 'character', 'look', 'shots']))
        const old = await c.ipc('sequences:get', a.id)
        const keep = new Set(listOf(a.shots).map((s) => s?.id).filter(Boolean))
        const lost = a.shots === undefined ? [] : old.shots.filter((s) => s.clip && !keep.has(s.id))
        if (lost.length) await c.ok(`从“${text(old.name, 60)}”里拿掉 ${lost.length} 个已经拍好的镜头。`, Object.fromEntries(lost.map((s) => [`镜头 ${old.shots.indexOf(s) + 1}`, text(s.prompt, 60)])))
        // a shot keeps what isn't said about it: the page always sends every field
        const was = new Map(old.shots.map((s) => [s.id, s]))
        if (patch.shots) patch.shots = listOf(patch.shots).map((s) => ({ ...pick(was.get(s?.id) || {}, ['id', 'prompt', 'seconds', 'link', 'picture']), ...s }))
        return { ...seqView(await c.ipc('sequences:save', a.id, patch)), ...(lost.length ? {} : { noCard: true }) }
      }
    },
    {
      id: 'film_sequence_shot', label: '拍连续镜头', does: 'Film one shot (again). A shot that carries on needs the one before it finished.', args: { id: 'the sequence', shot: 'the shot number' }, asks: 'paid',
      run: async (a, c) => {
        const q = await c.ipc('sequences:get', a.id)
        const i = nth(a.shot, q.shots.length, 'shot')
        const s = q.shots[i]
        if (s.busy) return nothing('It is being filmed already.')
        if (!String(s.prompt || '').trim()) throw new Error(`Shot ${i + 1} has no prompt yet.`)
        if (!s.ready) throw new Error(`Shot ${i + 1} carries on from shot ${i}: film that one first.`)
        const spend = await agreeFilm(c, [s.seconds], '镜头', `${q.name} · 第 ${i + 1} 个镜头`)
        return job(await c.ipc('sequences:film', a.id, i, { spend }))
      }
    },
    { id: 'assemble_sequence', label: '拼成连续镜头', does: 'Join the filmed shots as a new edit.', args: { id: 'the sequence' }, asks: null, run: async (a, c) => c.ipc('sequences:assemble', a.id) },
    { id: 'delete_sequence', label: '删除连续镜头', does: 'Delete a sequence. Its edits stay.', args: { id: 'the sequence' }, asks: 'delete', run: deleting('sequences:delete', '连续镜头', 'sequences:list', STUDIO_LOST) }
  ]
}

// ---------- repair frames ----------
const settle = async (c, id) => {
  const end = Date.now() + 45000
  let p = await c.ipc('frameRepair:progress', id)
  while (p.running && Date.now() < end) {
    await new Promise((r) => setTimeout(r, 700))
    p = await c.ipc('frameRepair:progress', id)
  }
  return p
}
const scanView = (p) => ({ ...pick(p, ['running', 'done', 'total', 'error', 'poses']), found: some(p.results, (h) => pick(h, ['kind', 'start', 'count', 'x', 'y', 'size', 'reason'])) })
const framerepair = {
  about: 'Repair frames: redraw a small damaged patch (a face, a hand, a flicker) in up to 9 frames of a video',
  note: 'Order: open_frame_repair, prepare_frame_repair, redraw_frame_repair, wait with get_image, apply_frame_repair. Frame numbers are the ones open_frame_repair returns. Placing the patch by eye is easier on the page.',
  actions: [
    {
      id: 'open_frame_repair', label: '打开画面修复', does: 'Open a video (MP4 or MOV, up to 3 minutes) and scan it for flickers and glitches. Returns the session and what it found.', args: { file: "the video's path", from: 'start second', to: 'end second' }, asks: null,
      run: async (a, c) => {
        const s = await c.ipc('frameRepair:open', { file: a.file, from: Number(a.from), to: Number(a.to) })
        await c.ipc('frameRepair:scan', s.id, { mode: 'quick' })
        return { session: s.id, ...pick(s, ['width', 'height', 'first', 'last', 'fps']), scan: scanView(await settle(c, s.id)) }
      }
    },
    { id: 'frame_repair_progress', label: '查看画面检查', does: 'How far the scan is, and what it found.', args: { session: 'from open_frame_repair' }, asks: null, reads: true, run: async (a, c) => scanView(await settle(c, a.session)) },
    {
      id: 'check_faces_and_hands', label: '检查脸和手', does: 'Have the text model look at faces and hands frame by frame.', args: { session: 'from open_frame_repair', 'start?': 'first frame', 'count?': 'how many frames' }, asks: 'paid',
      run: async (a, c) => {
        const p = await c.ipc('frameRepair:progress', a.session)
        if (p.running) return nothing('A scan is still running. Ask for its progress first.')
        await agreeCost(c, `文本模型逐个看画面里的脸和手${a.count ? '' : `，共 ${p.poses ?? '若干'} 个画面`}`, { 检查: '脸和手' })
        await c.ipc('frameRepair:scan', a.session, { mode: 'vision', ...(a.start != null ? { start: Number(a.start) } : {}), ...(a.count != null ? { count: Number(a.count) } : {}) })
        return scanView(await settle(c, a.session))
      }
    },
    { id: 'stop_frame_check', label: '停止画面检查', does: 'Stop the scan; what it found stays.', args: { session: 'from open_frame_repair' }, asks: null, run: async (a, c) => (await c.ipc('frameRepair:stop', a.session), { stopped: true }) },
    {
      id: 'prepare_frame_repair', label: '选定要修的画面', does: 'Cut the patch out of 1 to 9 frames in a row. Returns the grid picture that will be redrawn.', args: { session: 'from open_frame_repair', start: 'first frame', count: '1 to 9 frames', x: "the patch's centre, 0 to 1 across", y: 'its centre, 0 to 1 down', size: "the patch's side in pixels, even, 32 or more" }, asks: null,
      run: async (a, c) => {
        const n = Math.max(1, Math.min(9, Math.round(Number(a.count)) || 1))
        const r = await c.ipc('frameRepair:prepare', a.session, { start: Number(a.start), size: Number(a.size), points: Array(n).fill({ x: Number(a.x), y: Number(a.y) }), autoReuse: true })
        return { grid: r.grid, frames: n, neighbour: r.neighbour?.file || null }
      }
    },
    {
      id: 'redraw_frame_repair', label: '重画要修的画面', does: 'Redraw the grid as asked. Returns a picture set; its file goes to apply_frame_repair.', args: { session: 'from open_frame_repair', grid: 'from prepare_frame_repair', prompt: 'what to fix', 'reference?': "a picture's path showing how it should look", 'model?': 'a list_image_models id' }, asks: 'paid',
      run: async (a, c) => {
        const f = await painterOf(c, { model: a.model, edit: true })
        const spend = await agreePictures(c, 1, '重画这组画面', f, { refs: a.reference ? 3 : 2 })
        return picture(await c.ipc('frameRepair:redraw', a.session, { grid: a.grid, prompt: a.prompt, reference: a.reference || null, neighbour: true, model: f.id, spend }))
      }
    },
    {
      id: 'apply_frame_repair', label: '把修好的画面放回去', does: 'Put the redrawn patches back. Saves a new video; the original stays.', args: { session: 'from open_frame_repair', grid: 'from prepare_frame_repair', picture: "the redrawn picture's path", frames: 'how many frames were prepared' }, asks: null,
      run: async (a, c) => {
        const m = await c.ipc('frameRepair:apply', a.session, { grid: a.grid, picture: a.picture, use: Array(Number(a.frames)).fill(true) })
        return { file: m.path, handOver: give(m.path) }
      }
    },
    { id: 'close_frame_repair', label: '关闭画面修复', does: 'Close the session when done.', args: { session: 'from open_frame_repair' }, asks: null, run: async (a, c) => (await c.ipc('frameRepair:close', a.session), { closed: true }) }
  ]
}

// ---------- website films ----------
const sizzle_more = {
  about: 'Films made from a website: the steps the sizzle tools leave out',
  note: 'The rest is in list_sizzles, get_sizzle, save_sizzle_plan, approve_sizzle_plan, make_sizzle_assets, sizzle_first_cut and delete_sizzle.',
  actions: [
    { id: 'create_sizzle', label: '从网址新建宣传片', does: 'Open a website, take its pictures and start a film from it.', args: { url: 'the address', 'name?': 'its name', 'format?': '16:9, 9:16 or 1:1' }, asks: null, run: async (a, c) => sizzleView(await c.ipc('sizzle:create', given(a, ['url', 'name', 'format']))) },
    {
      id: 'write_sizzle_plan', label: '写宣传片分镜', does: 'Have the text model write the storyboard. Replaces the one there is.', args: { id: 'the website film', 'idea?': 'what it should say', 'seconds?': '10 to 90 (25)', 'voiceId?': 'a voice from list_voices for the narration; leave out for none' }, asks: 'change',
      run: async (a, c) => {
        const s = await c.ipc('sizzle:get', a.id)
        if (s.plan) await c.ok(`给“${text(s.name, 60)}”重新写一份分镜。现在的分镜会被换掉，用不上的素材也会拿掉。`, { 宣传片: s.name })
        const v = sizzleView(await c.ipc('sizzle:write', a.id, { idea: a.idea ?? s.ask?.idea ?? '', seconds: Number(a.seconds) || s.ask?.seconds || 25, voiceId: a.voiceId ?? s.ask?.voiceId ?? null }))
        return s.plan ? v : { ...v, noCard: true }
      }
    },
    {
      id: 'redo_sizzle_piece', label: '拿掉一件宣传片素材', does: "Drop one made piece so make_sizzle_assets makes it again: a scene id, 'music', or voice:<scene id> for its narration.", args: { id: 'the website film', piece: 'which piece' }, asks: 'delete',
      run: async (a, c) => {
        const s = await c.ipc('sizzle:get', a.id)
        await c.ok(`拿掉“${text(s.name, 60)}”里的一件素材，之后可以重做，会另外扣费。`, { 宣传片: s.name, 素材: a.piece === 'music' ? '配乐' : String(a.piece) })
        return sizzleView(await c.ipc('sizzle:redo', a.id, a.piece))
      }
    },
    { id: 'sizzle_to_shinobi', label: '宣传片交给智能剪辑', does: 'Send the finished pieces to the smart editor as a project.', args: { id: 'the website film' }, asks: null, run: async (a, c) => sizzleView(await c.ipc('sizzle:toShinobi', a.id)) },
    { id: 'delete_shinobi_film', label: '删除智能剪辑项目', does: 'Delete a project of the smart editor, with its renders.', args: { id: 'the project, from shinobi_status' }, asks: 'delete', run: deleting('shinobi:delete', '智能剪辑项目', 'shinobi:projects', '里面的素材和渲染好的视频会一起删掉，不能恢复。') }
  ]
}

// ---------- films ----------
const film_more = {
  about: 'Films (Projects): filming, retakes, the crew, covers, voices, a website brief, music, saving as one file',
  note: "Script, storyboard, prompts, faces and the rough cut have tools of their own. Opening a saved project file can only be done on the page (项目 → 打开项目文件), because the person picks the file there.",
  actions: [
    {
      id: 'film_shots', label: '拍影片的镜头', does: "Film the film's shots that have a prompt and aren't filmed; a scene's; or the given shots (again).", args: { filmId: 'the film', 'sceneId?': 'only this scene', 'shotIds?': 'only these shots, filmed again if they were' }, asks: 'paid',
      run: async (a, c) => agreeQueue(c, await c.ipc('productions:queuePaid', a.filmId, { sceneId: a.sceneId || null, shotIds: a.shotIds == null ? null : listOf(a.shotIds) }))
    },
    { id: 'retry_failed_shots', label: '重拍失败的镜头', does: 'Film the shots that failed once more, in the film or one scene.', args: { filmId: 'the film', 'sceneId?': 'only this scene' }, asks: 'paid', run: async (a, c) => agreeQueue(c, await c.ipc('productions:retryFailed', a.filmId, a.sceneId || null)) },
    { id: 'pick_film_take', label: '选定镜头的备选', does: "Make a take the shot's finished version. Free.", args: { filmId: 'the film', shotId: 'the shot', take: 'the take number' }, asks: null, run: async (a, c) => job(await c.ipc('productions:finish', a.filmId, a.shotId, Number(a.take))) },
    {
      id: 'review_film_take', label: '让审片员看备选', does: "Have the reviewer watch a shot's takes and say which is best.", args: { filmId: 'the film', shotId: 'the shot' }, asks: null,
      run: async (a, c) => {
        await c.ipc('productions:review', a.filmId, a.shotId)
        return shotIn(await film(c, a.filmId), a.shotId).sh.crew || { reviewed: true }
      }
    },
    {
      id: 'direct_film', label: '让导演接手影片', does: 'The director runs the crew: look, prompts, filming, review, cut. Shots line up in the queue and wait for approve_queue.', args: { filmId: 'the film' }, asks: 'paid',
      run: async (a, c) => {
        const v = await film(c, a.filmId)
        if (v.director?.on) return { ...nothing('The director is on it already.'), director: v.director.stage }
        const spend = v.lookbook?.at ? (await c.ok('导演接手这部影片：写提示词、审片、剪辑。每个镜头开拍前还会再请你确认价格。', { 影片: text(v.name, 60) }), SPEND) : await agreeLook(c, v, '导演接手这部影片，先定风格。镜头开拍前还会再请你确认价格', false)
        return { director: pick(await c.ipc('productions:direct', a.filmId, { spend }), ['on', 'stage']) }
      }
    },
    { id: 'stop_directing', label: '让导演停下', does: 'Stop the director. Everything made so far stays.', args: { filmId: 'the film' }, asks: null, run: async (a, c) => ({ director: pick((await c.ipc('productions:stopDirecting', a.filmId)) || {}, ['on', 'stage']) }) },
    {
      id: 'tell_film_crew', label: '给剧组提意见', does: 'Give the crew a note: art (look of places, props, clothes: draws them again), reviewer (rewrite a shot and line it up again), editor (recut). director decides who. Takes minutes.', args: { filmId: 'the film', note: 'what to change', 'who?': 'director, art, reviewer or editor', 'shotId?': 'the shot it is about' }, asks: 'paid',
      run: async (a, c) => {
        const v = await film(c, a.filmId)
        const who = a.who || 'director'
        let spend = SPEND
        if (['director', 'art'].includes(who)) spend = await agreeLook(c, v, `把意见“${text(a.note, 60)}”交给剧组。如果要改风格`, true)
        else await c.ok(`把意见“${text(a.note, 60)}”交给${who === 'editor' ? '剪辑师，重新剪一版' : '审片员，重写并重新排队这个镜头，开拍前还会再请你确认价格'}。`, { 影片: text(v.name, 60) })
        await c.ipc('productions:ask', a.filmId, { who, text: a.note, shotId: a.shotId || null, spend })
        const q = (await c.ipc('runqueue:list')).items.filter((i) => i.status === 'needs_ok')
        return { told: who, ...(q.length ? { waitingForApproval: some(q, itemView, 2500) } : {}) }
      }
    },
    {
      id: 'draw_look_book', label: '定影片的风格', does: "Draw the film's places and props and write the outfits. redo draws them all again. Takes minutes.", args: { filmId: 'the film', 'redo?': 'true to draw them all again', 'note?': 'what it should look like' }, asks: 'paid',
      run: async (a, c) => {
        const v = await film(c, a.filmId)
        const spend = await agreeLook(c, v, yes(a.redo) ? '重新定这部影片的风格，现在的场景和道具图会被换掉' : '定这部影片的风格', yes(a.redo))
        return c.ipc('productions:lookBook', a.filmId, { redo: yes(a.redo), note: a.note || '', spend })
      }
    },
    {
      id: 'draw_place_angles', label: '画场景的其他角度', does: "Draw other views of a film's place from its picture.", args: { filmId: 'the film', placeId: 'the place (get_film locations)', 'views?': 'any of quarter, side, wide (all)' }, asks: 'paid',
      run: async (a, c) => {
        const v = await film(c, a.filmId)
        const loc = one(v.locations, a.placeId, 'place')
        if (!loc.pictures?.length) throw new Error('That place has no picture yet: the angles are drawn from it.')
        const all = ['quarter', 'side', 'wide']
        const views = a.views == null ? all : listOf(a.views).filter((x) => all.includes(x))
        if (!views.length) throw new Error('views: quarter, side or wide.')
        const spend = await agreePictures(c, views.length, `画“${text(loc.name, 40)}”的其他角度`, await filmPainter(c, v, true), { name: v.name })
        await c.ipc('productions:drawAngles', a.filmId, a.placeId, { views, spend })
        return pick(one((await film(c, a.filmId)).locations, a.placeId, 'place'), ['id', 'name', 'angles'])
      }
    },
    { id: 'recut_film', label: '重新剪影片', does: 'The editor cuts the film, watches its cut and fixes it. Takes minutes.', args: { filmId: 'the film' }, asks: null, run: async (a, c) => pick(await c.ipc('productions:editCut', a.filmId), ['editId', 'seconds', 'file']) },
    { id: 'set_film_shot_prompt', label: '改镜头的提示词', does: "Replace a shot's prompt with these words. The old one can be restored.", args: { filmId: 'the film', shotId: 'the shot', prompt: 'the whole new prompt' }, asks: null, run: async (a, c) => (await c.ipc('productions:setPrompt', a.filmId, shotIn(await film(c, a.filmId), a.shotId).sc.id, a.shotId, a.prompt, 'the assistant'), { saved: true }) },
    { id: 'rewrite_outfit_shots', label: '按新造型重写提示词', does: 'Write again the prompts made for old outfits or another video model.', args: { filmId: 'the film' }, asks: null, run: async (a, c) => c.ipc('productions:rewriteOutfitShots', a.filmId) },
    {
      id: 'set_shot_models', label: '选镜头用的视频模型', does: "Pick the video model of some shots, or put them back on the film's own.", args: { filmId: 'the film', shotIds: 'the shots', 'engine?': "seedance or happywan; leave out for the film's own" }, asks: null,
      run: async (a, c) => {
        const v = await film(c, a.filmId)
        const r = await c.ipc('productions:setVideos', a.filmId, listOf(a.shotIds).map((id) => ({ sceneId: shotIn(v, id).sc.id, shotId: id, video: a.engine ? { engine: a.engine, payer: 'fal' } : null })))
        return { changed: listOf(a.shotIds).length - r.skipped.length, skipped: r.skipped }
      }
    },
    {
      id: 'set_film_extras', label: '修改影片的配乐和设置', does: "Set the cut's music, turn the take reviewer on or off, how lines are filmed, or a commercial's brief.", args: { filmId: 'the film', 'music?': "a song file's path, or '' for none", 'volume?': 'music volume, 0 to 1', 'review?': 'true or false: the reviewer watches every take', 'lineMode?': 'locked (the recorded line) or sample (the voice only)', 'ad?': 'commercials: {product: {name, what, pictures}, cta: {action, words, link}, platform, brand: {logo, colors, font}}' }, asks: null,
      run: async (a, c) => {
        const patch = { ...(a.review !== undefined ? { crew: { review: yes(a.review) } } : {}), ...(a.lineMode ? { settings: { lineMode: a.lineMode } } : {}), ...given(a, ['ad']) }
        if (a.music !== undefined || a.volume !== undefined) {
          const was = (await film(c, a.filmId)).music
          const file = a.music !== undefined ? a.music : was?.file
          patch.music = file ? { file, name: file === was?.file ? was.name : base(file), volume: a.volume != null ? Number(a.volume) : was?.volume ?? 0.4 } : null
        }
        const p = await c.ipc('productions:update', a.filmId, change(patch))
        return pick(p || {}, ['id', 'name', 'music', 'crew', 'settings', 'ad'])
      }
    },
    { id: 'film_from_website', label: '从网站读广告信息', does: "Fill a commercial's brief from its website: name, words, pictures, logo, colours.", args: { filmId: 'the film (kind ad)', url: 'the address' }, asks: null, run: async (a, c) => pick(await c.ipc('productions:fromWebsite', a.filmId, a.url), ['id', 'name', 'ad']) },
    { id: 'use_role_voice', label: '选角色的声音', does: "Give a made-up role a saved voice, or take it off by leaving voiceId out.", args: { filmId: 'the film', role: "the role's name", 'voiceId?': 'from list_voices' }, asks: null, run: async (a, c) => (await c.ipc('productions:pickVoice', a.filmId, a.role, a.voiceId || null), { role: a.role, voiceId: a.voiceId || null }) },
    {
      id: 'use_role_recording', label: '用录音当角色的声音', does: "Use a recording as the sample of a made-up role's voice. The person confirms they may use it.", args: { filmId: 'the film', role: "the role's name", file: "the recording's path" }, asks: 'account',
      run: async (a, c) => {
        await c.ok(`用这段录音当“${text(a.role, 40)}”的声音。请确认这是你自己的声音，或者说话的人同意你这样用。`, { 角色: a.role, 录音: base(a.file) })
        await c.ipc('productions:useVoiceSample', a.filmId, a.role, a.file)
        return { role: a.role, sample: base(a.file) }
      }
    },
    {
      id: 'leave_role_out', label: '把角色拿出影片', does: 'Take someone who never speaks out of the film and its shots.', args: { filmId: 'the film', role: "the role's name" }, asks: 'delete',
      run: async (a, c) => {
        const v = await film(c, a.filmId)
        await c.ok(`把“${text(a.role, 40)}”从影片里拿掉，有这个人的镜头都会去掉，分镜图要重画。`, { 影片: text(v.name, 60), 角色: a.role })
        await c.ipc('productions:leaveOut', a.filmId, a.role)
        return { leftOut: a.role }
      }
    },
    { id: 'film_cover_choices', label: '查看影片的封面', does: 'Pictures that can be the cover.', args: { filmId: 'the film' }, asks: null, reads: true, run: async (a, c) => coverView(await c.ipc('productions:coverChoices', a.filmId)) },
    { id: 'set_film_cover', label: '设置影片封面', does: 'Set the cover, or go back to the automatic one by leaving file out.', args: { filmId: 'the film', 'file?': "a picture's path" }, asks: null, run: async (a, c) => filmView(await c.ipc('productions:setCover', a.filmId, a.file || null)) },
    {
      id: 'save_project_file', label: '保存成项目文件', does: 'Save the film with its pictures, takes and sounds as one file the person can keep or open elsewhere.', args: { filmId: 'the film', 'takes?': 'true to pack the takes that were not picked too', 'voices?': 'true to pack the voices too' }, asks: null,
      run: async (a, c) => {
        const r = await c.ipc('projectfile:save', a.filmId, { previews: yes(a.takes), voices: yes(a.voices) })
        if (!r?.file) return { saved: false }
        return { saved: true, size: size(r.bytes), notes: r.notes, handOver: give(r.file) }
      }
    },
    {
      id: 'delete_film', label: '删除影片', does: 'Delete a film with its script and storyboard. Its shots and edits stay.', args: { filmId: 'the film' }, asks: 'delete',
      run: async (a, c) => deleting('productions:delete', '影片', 'productions:list', '剧本、分镜和角色安排会一起删掉，不能恢复。拍好的镜头和剪辑还在。')(a, c, a.filmId)
    }
  ]
}

// ---------- shots ----------
const templatesOf = async (c, kind) => (await c.ipc('createmem:get', kind)) || { templates: [] }
const shots_more = {
  about: 'Shots: picking and checking takes, covers, turnaround sheets, camera previews, saved setups, places, photo to video',
  note: 'jobId is a run (get_outputs with projectId lists them).',
  actions: [
    { id: 'pick_take', label: '选定备选', does: "Make a run's take the shot's finished version. Free.", args: { jobId: 'the run', take: 'the take number' }, asks: null, run: async (a, c) => job(await c.ipc('render:finish', { jobId: a.jobId, candidate: Number(a.take) })) },
    {
      id: 'rank_takes', label: '给备选排名', does: "Check a run's takes for glitches and rank them.", args: { jobId: 'the run' }, asks: null, reads: true,
      run: async (a, c) => {
        const j = await c.ipc('rank:job', a.jobId)
        return { ...job(j), ranking: some(j.ranking?.takes, (t) => ({ take: t.candidate, ...pick(t, ['score', 'best', 'reasons', 'notes']) }), 2500) }
      }
    },
    { id: 'prefer_take', label: '记住喜欢的备选', does: 'Tell the ranking which take the person liked best, so it learns.', args: { jobId: 'the run', take: 'the take number' }, asks: null, run: async (a, c) => (await c.ipc('rank:learn', a.jobId, Number(a.take)), { learned: true }) },
    {
      id: 'review_take', label: '审看备选', does: 'Have the text model watch a take and say what is right and wrong with it.', args: { jobId: 'the run', take: 'the take number' }, asks: null, reads: true,
      run: async (a, c) => {
        const j = await c.ipc('review:take', a.jobId, Number(a.take))
        const r = j.reviews?.[a.take] ?? j.review ?? null
        return { ...job(j), review: r && JSON.stringify(r).length > 3000 ? text(JSON.stringify(r), 3000) : r }
      }
    },
    {
      id: 'cut_clean_stretch', label: '截出没有跳切的一段', does: 'Save the longest part of a take without a cut as its own file. Rank the takes first.', args: { jobId: 'the run', take: 'the take number', 'forContinue?': 'true to carry on from it in a new shot' }, asks: null,
      run: async (a, c) => {
        const r = await c.ipc('rank:clean', a.jobId, Number(a.take), { forContinue: yes(a.forContinue) })
        return { ...pick(r, ['path', 'from', 'to', 'seconds']), handOver: give(r.path) }
      }
    },
    {
      id: 'cut_new_part', label: '只留新拍的部分', does: 'From a finished continued shot, save only the new part as its own file.', args: { jobId: 'the finished version' }, asks: null,
      run: async (a, c) => {
        const r = await c.ipc('render:continuationOnly', { jobId: a.jobId })
        return { ...pick(r, ['path', 'seconds']), handOver: give(r.path, r.filename) }
      }
    },
    {
      id: 'enlarge_shot', label: '放大成片', does: "Make a larger version of a shot's finished video, kept with the shot.", args: { jobId: 'the finished version', 'tier?': '1080p, 2k or 4k' }, asks: 'paid',
      run: async (a, c) => {
        const up = (await c.ipc('relay:tools')).upscale
        if (!up?.ready) throw new Error(up?.detail || '中转站里没有能放大视频的模型。')
        const tier = a.tier || '1080p'
        if (up.tiers && !up.tiers.includes(tier)) throw new Error(`tier: ${up.tiers.join(', ')}.`)
        // billed by the second on some relays: how long this take is isn't known here, so the price of a second is said
        const each = up.rates?.[tier] ?? up.rates?.['*']
        const spend = each ? (await c.ok(`把成片放大到 ${tier}，按成片的长度算，每秒约 ${each} 积分。`, { 大小: tier, 模型: up.model, 价格: `每秒约 ${each} 积分` }), SPEND) : await agreeTool(c, `把成片放大到 ${tier}`, up.model, up.about, { 大小: tier })
        return job(await c.ipc('render:enhance', { jobId: a.jobId, tier, spend }))
      }
    },
    { id: 'shot_cover_choices', label: '查看镜头的封面', does: 'Pictures that can be the cover.', args: { projectId: 'the shot' }, asks: null, reads: true, run: async (a, c) => coverView(await c.ipc('projects:coverChoices', a.projectId)) },
    { id: 'set_shot_cover', label: '设置镜头封面', does: 'Set the cover, or go back to the automatic one by leaving file out.', args: { projectId: 'the shot', 'file?': "a picture's path" }, asks: null, run: async (a, c) => pick(await c.ipc('projects:setCover', a.projectId, a.file || null), ['id', 'name', 'cover']) },
    {
      id: 'delete_shot_runs', label: '删除镜头的生成', does: "Delete some of a shot's runs, with the versions made from them. The files stay in the data folder.", args: { projectId: 'the shot', jobIds: 'the runs' }, asks: 'delete',
      run: async (a, c) => bulkDelete(c, listOf(a.jobIds).map((id) => `run:${a.projectId}:${id}`))
    },
    {
      id: 'animate_photo', label: '让照片动起来', does: `Turn one photo (or a first and a last one) into a video. The page's moves: ${PHOTO_MOVES.map(([id]) => id).join(', ')}, or say it in words.`, args: { pictures: '1 or 2 picture paths', 'move?': 'one of the moves', 'words?': 'what happens', 'seconds?': '4 to 15 (5)', 'aspect?': '16:9, 9:16 or 1:1' }, asks: 'paid',
      run: async (a, c) => {
        const pictures = listOf(a.pictures).slice(0, 2)
        const m = a.move ? PHOTO_MOVES.find(([id]) => id === a.move) : null
        if (a.move && !m) throw new Error(`move: ${PHOTO_MOVES.map(([id]) => id).join(', ')}.`)
        const prompt = [m?.[2], a.words].filter(Boolean).join(' ')
        if (!prompt) throw new Error('Give a move, or words.')
        const seconds = Math.max(4, Math.min(15, Math.round(Number(a.seconds)) || 5))
        const spend = await agreeFilm(c, [seconds], '视频', base(pictures[0]))
        return job(await c.ipc('relay:photo', { projectName: `照片动起来 · ${base(pictures[0]).replace(/\.[^.]+$/, '').slice(0, 30)}`, prompt, pictures, seconds, aspect: a.aspect || '16:9', spend }))
      }
    },
    { id: 'list_video_changes', label: '查看改视频的记录', does: 'Every changed or enlarged video and animated photo.', args: {}, asks: null, reads: true, run: async (a, c) => some(await c.ipc('relay:runs'), (r) => pick(r, ['id', 'projectId', 'name', 'label', 'status', 'error', 'file'])) },
    {
      id: 'delete_video_change', label: '删除改视频的记录', does: 'Take one off the list.', args: { projectId: 'its projectId, from list_video_changes' }, asks: 'delete',
      run: async (a, c) => {
        const r = (await c.ipc('relay:runs')).find((x) => x.projectId === a.projectId)
        if (!r) throw new Error('That is not on the list. List them first.')
        await agreeDelete(c, '改视频的记录', r.name)
        await c.ipc('relay:remove', a.projectId)
        return { deleted: r.name }
      }
    },
    {
      id: 'draw_turnaround', label: '画转身图', does: 'Draw five views of a character, front to back.', args: { 'characterId?': 'a character with a picture', 'picture?': 'or any picture of them', 'note?': 'anything to keep in mind', 'model?': 'a list_image_models id' }, asks: 'paid',
      run: async (a, c) => {
        if (!a.characterId && !a.picture) throw new Error('Give characterId or picture.')
        const f = await painterOf(c, { model: a.model, edit: true })
        const spend = await agreePictures(c, 5, '画角色的转身图', f)
        return pick(await c.ipc('turnaround:make', { characterId: a.characterId || null, picture: a.picture || null, note: a.note || '', model: f.id, spend }), ['id', 'status', 'name'])
      }
    },
    { id: 'list_turnarounds', label: '查看转身图', does: 'Turnaround sheets, of one character or all.', args: { 'characterId?': 'a character' }, asks: null, reads: true, run: async (a, c) => some(await c.ipc('turnaround:list', a.characterId || null), (s) => ({ ...pick(s, ['id', 'name', 'characterId', 'status', 'strip', 'error']), views: (s.views || []).map((v) => pick(v, ['view', 'file'])) })) },
    {
      id: 'delete_turnaround', label: '删除转身图', does: 'Delete a turnaround sheet and its pictures.', args: { id: 'the sheet' }, asks: 'delete',
      run: async (a, c) => {
        const s = one(await c.ipc('turnaround:list', null), a.id, 'sheet')
        await agreeDelete(c, '转身图', s.name || s.id)
        await c.ipc('turnaround:delete', a.id)
        return { deleted: a.id }
      }
    },
    {
      id: 'preview_film_camera', label: '预演镜头的走位', does: "Draw a film shot's staging board in motion as a grey clip. Free.", args: { filmId: 'the film', shotId: 'the shot (it needs a staging plan)' }, asks: null,
      run: async (a, c) => {
        const v = await film(c, a.filmId)
        const { sh, name } = shotIn(v, a.shotId)
        if (!sh.stage?.camera) throw new Error('That shot has no staging plan yet.')
        const { file } = await c.ipc('previs:make', { stage: sh.stage, seconds: sh.seconds, aspect: v.aspect, name: text(name, 30) })
        return { file, handOver: give(file) }
      }
    },
    { id: 'list_setups', label: '查看保存的设置', does: "Create's saved setups.", args: { kind: 'video or image' }, asks: null, reads: true, run: async (a, c) => some((await templatesOf(c, a.kind)).templates, (t) => ({ id: t.id, name: t.name, prompt: text(t.form?.prompt, 160) })) },
    {
      id: 'save_setup', label: '保存当前设置', does: 'Save the setup Create was last left with under a name.', args: { kind: 'video or image', name: 'its name', 'prompt?': 'true to keep the prompt too' }, asks: null,
      run: async (a, c) => {
        const { last } = await templatesOf(c, a.kind)
        if (!last?.form) throw new Error('Create has no setup to save yet.')
        const { prompt, media, refs, ...form } = last.form
        await c.ipc('createmem:saveTemplate', a.kind, { name: a.name, form: yes(a.prompt) ? { ...form, prompt } : form, includes: { prompt: yes(a.prompt), media: false } })
        return { saved: a.name }
      }
    },
    {
      id: 'delete_setup', label: '删除保存的设置', does: 'Delete a saved setup.', args: { kind: 'video or image', id: 'the setup' }, asks: 'delete',
      run: async (a, c) => {
        const t = one((await templatesOf(c, a.kind)).templates, a.id, 'setup')
        await agreeDelete(c, '保存的设置', t.name)
        await c.ipc('createmem:deleteTemplate', a.kind, a.id)
        return { deleted: t.name }
      }
    },
    {
      id: 'delete_place', label: '删除地点', does: 'Delete a saved place (list_places).', args: { id: 'the place' }, asks: 'delete',
      run: async (a, c) => {
        const p = one(await c.ipc('cast:places'), a.id, 'place')
        await agreeDelete(c, '地点', p.name)
        await c.ipc('cast:deletePlace', a.id)
        return { deleted: p.name }
      }
    },
    { id: 'list_batches', label: '查看批量任务', does: 'Batches of shots, newest first.', args: {}, asks: null, reads: true, run: async (a, c) => some(await c.ipc('batches:list'), (b) => ({ ...pick(b, ['id', 'name', 'status', 'createdAt']), shots: b.shots?.length || 0 })) },
    {
      id: 'cut_batch_dailies', label: '拼出批量任务的样片', does: "Join a batch's finished takes into one reel to watch.", args: { id: 'the batch' }, asks: null,
      run: async (a, c) => {
        const r = await c.ipc('batches:dailies', a.id)
        return { ...pick(r || {}, ['reel', 'takes']), ...(r?.reel ? { handOver: give(r.reel) } : {}) }
      }
    }
  ]
}

// ---------- sound ----------
const audio_more = {
  about: 'Audio: cloning and renaming voices, remixing songs, putting music and sounds on edits, sound for part of a video',
  note: 'The microphone is on the page only; a recording the person attached works here.',
  actions: [
    {
      id: 'clone_voice', label: '复刻声音', does: 'Make a voice from a recording the person attached. They confirm it is theirs or that the speaker agreed.', args: { name: "the voice's name", file: "the recording's path", 'words?': 'what is said in it' }, asks: 'account',
      run: async (a, c) => {
        await c.ok(`用这段录音复刻一个声音，存为“${text(a.name, 40)}”。请确认这是你自己的声音，或者说话的人已经同意你复刻。`, { 名字: a.name, 录音: base(a.file) })
        return pick(await c.ipc('voices:create', { name: a.name, file: a.file, text: a.words || '', kind: 'clone', consent: true }), ['id', 'name', 'kind', 'text'])
      }
    },
    { id: 'change_voice', label: '修改声音', does: "Rename a voice, or change its description or the words in its recording.", args: { id: 'the voice', 'name?': 'new name', 'description?': 'how it sounds', 'text?': 'the words said in its recording' }, asks: null, run: async (a, c) => pick(await c.ipc('voices:update', a.id, change(given(a, ['name', 'description', 'text']))), ['id', 'name', 'description', 'text']) },
    { id: 'delete_voice', label: '删除声音', does: 'Delete a voice and every line said in it. Characters using it are left without one.', args: { id: 'the voice' }, asks: 'delete', run: deleting('voices:delete', '声音', 'voices:list', '用它念过的台词会从列表里拿掉，用它的角色也会没有声音，不能恢复。') },
    { id: 'analyse_song', label: '分析歌曲', does: "A song's length, tempo and key.", args: { file: "the sound file's path" }, asks: null, reads: true, run: async (a, c) => c.ipc('music:analyse', { source: a.file }) },
    {
      id: 'remix_song', label: '改编歌曲', does: 'Play a song again in another style.', args: { file: "the sound file's path (5 seconds or more)", style: 'the new style: kind, mood, instruments, pace', 'name?': 'its name', 'strength?': 'how freely, 0.4 to 0.9 (0.65)', 'bpm?': 'tempo', 'key?': 'such as A minor' }, asks: 'paid',
      run: async (a, c) => {
        const spend = await agreeSound(c, `把“${text(base(a.file), 60)}”改编成新的风格`, { 歌曲: base(a.file), 风格: text(a.style, 120) })
        return pick(await c.ipc('music:remix', { spend, source: a.file, caption: a.style, strength: a.strength == null ? 0.65 : Number(a.strength), name: a.name || '', bpm: a.bpm ? Number(a.bpm) : null, key: a.key || null }), ['id', 'name', 'status'])
      }
    },
    { id: 'song_to_edit', label: '把歌放进剪辑', does: 'Put a song at the end of an edit, or in a new one.', args: { id: 'the song', 'editId?': 'the edit' }, asks: null, run: async (a, c) => editOf(await c.ipc('music:toEdit', a.id, a.editId || null)) },
    { id: 'rename_sound', label: '重命名音效', does: 'Rename a sound.', args: { id: 'the sound', name: 'new name' }, asks: null, run: async (a, c) => pick(await c.ipc('sounds:rename', a.id, a.name), ['id', 'name']) },
    { id: 'sound_to_edit', label: '把音效放进剪辑', does: 'Put a sound at the end of an edit, or in a new one.', args: { id: 'the sound', 'take?': 'the take number (1)', 'editId?': 'the edit' }, asks: null, run: async (a, c) => editOf(await c.ipc('sounds:toEdit', a.id, Math.max(0, (Number(a.take) || 1) - 1), a.editId || null)) },
    { id: 'describe_sound', label: '写音效描述', does: 'Turn a few words into a full description and a length for make_sound.', args: { idea: 'a few words', 'kind?': 'sfx, ambience or both' }, asks: null, reads: true, run: async (a, c) => c.ipc('sounds:write', { idea: a.idea, kind: a.kind || 'sfx' }) },
    {
      id: 'sound_for_edit', label: '给剪辑配一段音效', does: 'Make a sound for a stretch of an edit (1 to 30 seconds). It lands there when done.', args: { editId: 'the edit', from: 'start second on the timeline', to: 'end second', description: 'what is heard', 'kind?': 'sfx, ambience or both', 'name?': 'its name' }, asks: 'paid',
      run: async (a, c) => {
        const e = await c.ipc('edits:get', a.editId)
        const spend = await agreeSound(c, `给剪辑“${text(e.name, 60)}”的 ${a.from} 到 ${a.to} 秒配音效`, { 剪辑: e.name, 声音: text(a.description, 120) })
        return pick(await c.ipc('sounds:forEdit', { spend, editId: a.editId, from: Number(a.from), to: Number(a.to), description: a.description, kind: a.kind || 'sfx', ...given(a, ['name']) }), ['id', 'name', 'status'])
      }
    },
    {
      id: 'sound_for_video', label: '给视频配一段音效', does: 'Make a sound for a stretch of a video file (1 to 30 seconds), in a new edit.', args: { file: "the video's path", from: 'start second', to: 'end second', description: 'what is heard', 'kind?': 'sfx, ambience or both', 'name?': 'its name' }, asks: 'paid',
      run: async (a, c) => {
        const spend = await agreeSound(c, `给“${text(base(a.file), 60)}”的 ${a.from} 到 ${a.to} 秒配音效`, { 视频: base(a.file), 声音: text(a.description, 120) })
        const r = await c.ipc('sounds:forVideo', { spend, file: a.file, from: Number(a.from), to: Number(a.to), description: a.description, kind: a.kind || 'sfx', ...given(a, ['name']) })
        return { edit: r.edit, sound: pick(r.sound, ['id', 'name', 'status']) }
      }
    }
  ]
}
// what comes back when something lands on an edit
const editOf = (e) => ({ editId: e.id, name: e.name })

// ---------- library, pictures, edits ----------
async function libraryItem(c, key) {
  const it = (await c.ipc('library:all')).find((i) => i.key === key)
  if (!it) throw new Error('That is not in the Library. list_library shows the keys.')
  return it
}
// Select, then Delete. Many, or anything in use: the person types the number, as on the page.
async function bulkDelete(c, keys) {
  const p = await c.ipc('bulk:plan', keys)
  const skipped = (p.skip || []).map((s) => ({ name: text(s.name, 60), why: s.why }))
  if (!p.go?.length) return { ...nothing('Nothing here can be deleted.'), skipped }
  const why = `${p.title}${p.removes?.length ? `会删掉：${p.removes.join('；')}。` : ''}${p.stays?.length ? `会留下：${p.stays.join('；')}。` : ''}`
  const show = { ...Object.fromEntries(p.go.slice(0, 8).map((g, i) => [`${i + 1}`, text(g.name, 60)])), ...(p.go.length > 8 ? { 其余: `${p.go.length - 8} 项` } : {}) }
  let confirm = ''
  if (p.typed) confirm = (await c.secret(why, [{ name: 'word', open: true, label: `输入 ${p.word} 确认删除` }], show)).word
  else await c.ok(why, show)
  // exactly what the card showed: something that came free since stays
  const r = await c.ipc('bulk:delete', { keys: p.go.map((g) => g.key), confirm })
  return { deleted: r.removed.length, toRecycleBin: r.trashed, skipped, failed: r.failed.map((f) => ({ name: text(f.name, 60), error: f.error })) }
}
const lightOf = (list, v) => {
  if (!v) return undefined
  const hit = list.find(([words, label]) => label.toLowerCase() === String(v).toLowerCase() || words === v)
  if (!hit) throw new Error(`Not a choice: ${v}. ${list.map(([, l]) => l).join(', ')}.`)
  return hit[0]
}
const GEN_TITLE = { extend: '接着拍', bridge: '拍过渡镜头', fill: '补上空隙', retake: '重拍这一段', change: '改这个片段' }
const media_more = {
  about: 'Library, picture tools and edits: list and delete anything made here, relight or upscale a picture, covers, reels, new footage inside an edit',
  note: 'Painting over a part of a picture needs a brush: that is on the page (图片 → 局部重画). make_image can change a picture from words.',
  actions: [
    {
      id: 'list_library', label: '查看作品库', does: 'Everything made here, newest first, with the key each action below needs.', args: { 'type?': 'video, image, music or voice', 'search?': 'words in the name or description', 'from?': 'skip this many' }, asks: null, reads: true,
      run: async (a, c) => {
        const q = String(a.search || '').toLowerCase()
        const all = (await c.ipc('library:all')).filter((i) => (!a.type || i.type === a.type) && (!q || `${i.label} ${i.detail || ''} ${typeof i.about === 'string' ? i.about : JSON.stringify(i.about || '')}`.toLowerCase().includes(q)))
        return some(all.slice(Math.max(0, Number(a.from) || 0)), (i) => ({ ...pick(i, ['key', 'set', 'type', 'group', 'duration', 'at']), label: text(i.label, 80), file: i.file?.path || null }))
      }
    },
    {
      id: 'delete_from_library', label: '从作品库删除', does: 'Delete one thing from the Library. A shot or sequence goes whole; a picture goes alone unless whole.', args: { key: 'its key from list_library', 'whole?': 'true for every picture of its set' }, asks: 'delete',
      run: async (a, c) => {
        const it = await libraryItem(c, a.key)
        const kind = String(it.set || '').split(':')[0]
        const lost = kind === 'project' || kind === 'sequence' ? '会删掉整个镜头和它的全部备选，视频文件还留在数据目录里。' : '文件会一起删掉，不能恢复。'
        await agreeDelete(c, { project: '镜头', sequence: '连续镜头', image: yes(a.whole) ? '整组图片' : '图片', music: '歌曲', sound: '音效', line: '台词', edit: '导出的视频' }[kind] || '作品', it.label, lost)
        await c.ipc('library:delete', { key: a.key, all: yes(a.whole) })
        return { deleted: text(it.label, 80) }
      }
    },
    {
      id: 'delete_many', label: '批量删除', does: "Delete many at once. Keys are kind:id: a list_library item's set, such as project:…, sequence:…, image:…, music:…, sound:…, line:…, edit:… (an edit's exports).", args: { keys: 'the keys' }, asks: 'delete',
      run: async (a, c) => bulkDelete(c, [...new Set(listOf(a.keys).map(String))])
    },
    { id: 'library_to_edit', label: '把作品放进剪辑', does: 'Put a Library item at the end of an edit, or in a new one.', args: { key: 'its key from list_library', 'editId?': 'the edit' }, asks: null, run: async (a, c) => editOf(await c.ipc('library:toEdit', await libraryItem(c, a.key), a.editId || null)) },
    {
      id: 'relight_picture', label: '给图片换光', does: `New light for a picture. light: ${RELIGHT.light.map(([, l]) => l).join(', ')}, or your own words.`, args: { picture: "the picture's path", 'light?': 'one of those, or words', 'direction?': RELIGHT.direction.map(([, l]) => l).join(', '), 'quality?': RELIGHT.quality.map(([, l]) => l).join(', '), 'brightness?': RELIGHT.brightness.map(([, l]) => l).join(', '), 'color?': RELIGHT.color.map(([, l]) => l).join(', '), 'model?': 'a list_image_models id' }, asks: 'paid',
      run: async (a, c) => {
        const light = a.light ? RELIGHT.light.find(([, l]) => l.toLowerCase() === String(a.light).toLowerCase())?.[0] || String(a.light) : undefined
        const how = Object.fromEntries(['direction', 'quality', 'brightness', 'color'].map((k) => [k, lightOf(RELIGHT[k], a[k])]).filter(([, v]) => v !== undefined))
        const f = await painterOf(c, { model: a.model, edit: true })
        const spend = await agreePictures(c, 1, `给“${text(base(a.picture), 60)}”换光`, f)
        return picture(await c.ipc('images:tool', { tool: 'relight', image: a.picture, light, ...how, model: f.id, spend }))
      }
    },
    {
      id: 'remove_picture_background', label: '去掉图片背景', does: 'Cut the subject out onto transparency.', args: { picture: "the picture's path", 'model?': 'a list_image_models id' }, asks: 'paid',
      run: async (a, c) => {
        const f = await painterOf(c, { model: a.model, edit: true })
        const spend = await agreePictures(c, 1, `去掉“${text(base(a.picture), 60)}”的背景`, f)
        return picture(await c.ipc('images:tool', { tool: 'removebg', image: a.picture, model: f.id, spend }))
      }
    },
    {
      id: 'upscale_picture', label: '放大图片', does: 'Make a picture larger with finer detail.', args: { picture: "the picture's path", 'tier?': '2k or 4k', 'model?': 'a list_image_models id' }, asks: 'paid',
      run: async (a, c) => {
        const tier = a.tier || '2k'
        if (!UPSCALE_TIERS.includes(tier)) throw new Error(`tier: ${UPSCALE_TIERS.join(' or ')}.`)
        const f = await painterOf(c, { model: a.model, edit: true, tier })
        const spend = await agreePictures(c, 1, `把“${text(base(a.picture), 60)}”放大到 ${tier.toUpperCase()}`, f, { tier })
        return picture(await c.ipc('images:tool', { tool: 'upscale', image: a.picture, tier, model: f.id, spend }))
      }
    },
    { id: 'picture_to_edit', label: '把图片放进剪辑', does: 'Put a picture at the end of an edit, or in a new one.', args: { file: "the picture's path", 'name?': 'its name', 'editId?': 'the edit' }, asks: null, run: async (a, c) => editOf(await c.ipc('images:toEdit', a.file, a.name || base(a.file), a.editId || null)) },
    { id: 'edit_cover_choices', label: '查看剪辑的封面', does: 'Pictures that can be the cover.', args: { editId: 'the edit' }, asks: null, reads: true, run: async (a, c) => coverView(await c.ipc('edits:coverChoices', a.editId)) },
    { id: 'set_edit_cover', label: '设置剪辑封面', does: 'Set the cover, or go back to the automatic one by leaving file out.', args: { editId: 'the edit', 'file?': "a picture's path" }, asks: null, run: async (a, c) => pick((await c.ipc('edits:setCover', a.editId, a.file || null)) || {}, ['id', 'name', 'cover']) },
    { id: 'edit_from_shots', label: '用镜头新建剪辑', does: 'A new edit with the finished videos of these shots in a row.', args: { projectIds: 'the shots, in order', 'name?': "the edit's name" }, asks: null, run: async (a, c) => pick(await c.ipc('edits:fromShots', listOf(a.projectIds), a.name || '新剪辑'), ['id', 'name']) },
    { id: 'make_reel', label: '图片卡点成片', does: 'Cut pictures to the beat of a song as a new edit.', args: { pictures: 'picture paths in order', song: "the song file's path", 'name?': 'its name', 'pace?': 'calm, normal or fast', 'aspect?': '16:9, 9:16 or 1:1' }, asks: null, run: async (a, c) => pick(await c.ipc('reels:make', { name: a.name || '卡点', items: listOf(a.pictures), song: a.song, pace: a.pace || 'normal', format: { '16:9': '1080p', '9:16': 'vertical', '1:1': 'square' }[a.aspect || '16:9'] }), ['editId', 'used', 'left', 'bpm', 'seconds']) },
    {
      id: 'new_footage_in_edit', label: '在剪辑里生成画面', does: `Make new footage inside an edit; it lands on the timeline when done. kind: extend (carry on after a clip), bridge (a shot between a clip and the next), fill (a gap), retake (some seconds of a clip), change (the whole clip: ${Object.keys(VIDEO_EDITS).join(', ')}).`,
      args: { editId: 'the edit', kind: 'extend, bridge, fill, retake or change', 'clip?': 'the clip (get_edit); not for fill', 'next?': 'bridge: the clip it lands on', 'track?': 'fill: the track', 'from?': 'fill and retake: start second on the timeline', 'to?': 'fill and retake: end second', 'seconds?': 'extend and bridge: length', 'change?': 'change: what kind', 'words?': 'what happens, or what to change', 'pictures?': 'change: reference picture paths (up to 4)' }, asks: 'paid',
      run: async (a, c) => {
        if (!GEN_TITLE[a.kind]) throw new Error(`kind: ${Object.keys(GEN_TITLE).join(', ')}.`)
        const e = await c.ipc('edits:get', a.editId)
        const clip = a.clip ? one(e.clips, a.clip, 'clip') : null
        if (a.kind !== 'fill' && !clip) throw new Error('Say which clip: get_edit lists them.')
        if (a.kind === 'bridge' && !a.next) throw new Error('bridge needs next, the clip it lands on.')
        if (['fill', 'retake'].includes(a.kind) && !(Number(a.to) > Number(a.from))) throw new Error('Give from and to in seconds on the timeline.')
        if (a.kind === 'fill' && !a.track) throw new Error('fill needs the track.')
        const words = String(a.words || '').trim()
        const pictures = listOf(a.pictures)
        const how = a.kind === 'change' ? VIDEO_EDITS[a.change] : null
        if (a.kind === 'change') {
          if (!how) throw new Error(`change: ${Object.keys(VIDEO_EDITS).join(', ')}.`)
          if (how.picture && !how.pictureOptional && !pictures.length) throw new Error('That change needs a picture of the new person.')
          editPrompt(a.change, words)
        } else if (!words) throw new Error('Say what happens in words.')
        const from = Number(a.from) || 0
        const to = Number(a.to) || 0
        const seconds = a.kind === 'fill' || a.kind === 'retake' ? to - from : a.kind === 'change' ? clip.out - clip.in : Number(a.seconds) || (a.kind === 'extend' ? 5 : 4)
        const spec = { kind: a.kind === 'fill' ? 'bridge' : a.kind, prompt: words, idea: how ? how.label : words, seconds, from, to, ...(clip ? { clip: clip.id } : {}), ...(a.kind === 'bridge' ? { next: a.next } : {}), ...(a.kind === 'fill' ? { gap: { track: a.track, from, to } } : {}), ...(how ? { change: a.change, pictures } : { pictures: [] }) }
        let spend
        if (['retake', 'change'].includes(a.kind)) {
          const tools = await c.ipc('relay:tools')
          if (!tools.edit?.ready) throw new Error(tools.edit?.detail || '中转站里没有能改视频的模型。')
          if (seconds > tools.edit.max + 0.05) throw new Error(`${tools.edit.model} 一次最多改 ${tools.edit.max} 秒。先把片段切短。`)
          spend = await agreeTool(c, `${how ? how.label : GEN_TITLE[a.kind]}，${seconds.toFixed(1)} 秒`, tools.edit.model, editPoints(tools, '720p', Math.max(seconds, 4)), { 剪辑: text(e.name, 60) })
        } else {
          // the shape the page starts from: the clip's own
          const before = clip || e.clips.filter((x) => x.track === a.track && x.start + (x.out - x.in) <= from + 1e-3).sort((x, y) => y.start - x.start)[0]
          if (!before) throw new Error('A gap needs a clip before it.')
          spec.aspect = (await c.ipc('editgen:prepare', a.editId, { kind: 'bridge', clip: before.id, ...(spec.next ? { next: spec.next } : {}) })).aspect
          spend = await agreeFilm(c, [seconds], '镜头', e.name)
        }
        return pick(await c.ipc('editgen:start', a.editId, { ...spec, spend }), ['id', 'name', 'status', 'length', 'track', 'at'])
      }
    },
    { id: 'list_edit_footage', label: '查看剪辑里生成的画面', does: 'New footage being made in an edit, or that failed.', args: { editId: 'the edit' }, asks: null, reads: true, run: async (a, c) => some(await c.ipc('editgen:list', a.editId), (g) => pick(g, ['id', 'name', 'kind', 'status', 'progress', 'error', 'track', 'at', 'length'])) },
    { id: 'cancel_edit_footage', label: '取消剪辑里的生成', does: 'Stop new footage being made in an edit, or clear a failed one.', args: { editId: 'the edit', id: 'from list_edit_footage' }, asks: null, run: async (a, c) => (await c.ipc('editgen:cancel', a.editId, a.id), { cancelled: a.id }) }
  ]
}

// ---------- the queue ----------
const queueView = (s) => some(s.items, itemView)
const queue = {
  about: 'The run queue: shots waiting for the person’s yes, waiting their turn, filming or failed',
  actions: [
    { id: 'list_queue', label: '查看生成队列', does: 'What is in the queue and where each is.', args: {}, asks: null, reads: true, run: async (a, c) => queueView(await c.ipc('runqueue:list')) },
    {
      id: 'approve_queue', label: '确认队列里的镜头', does: 'Start the shots waiting for a yes: all of them, or the given ones. Refused, they stay waiting.', args: { 'ids?': 'only these' }, asks: 'paid',
      run: async (a, c) => {
        const only = a.ids == null ? null : new Set(listOf(a.ids))
        const items = (await c.ipc('runqueue:list')).items.filter((i) => i.status === 'needs_ok' && (!only || only.has(i.id)))
        if (!items.length) return nothing('Nothing is waiting for a yes.')
        const tools = await c.ipc('relay:tools').catch(() => null)
        const each = items.map((i) => queuedPoints(tools, i))
        const price = pointsWords(each.every((n) => Number.isFinite(n)) ? sum(each) : null)
        await c.ok(`开始队列里的 ${items.length} 个镜头，${taken(price)}。`, { ...Object.fromEntries(items.slice(0, 8).map((i, k) => [`${k + 1} · ${modelWords(i)}`, shortLabel(i.label)])), 价格: price })
        return queueView(await c.ipc('runqueue:approve', items.map((i) => ({ id: i.id, spend: SPEND }))))
      }
    },
    {
      id: 'remove_from_queue', label: '移出队列', does: 'Take a run that has not started off the queue.', args: { id: 'the queue item' }, asks: 'delete',
      run: async (a, c) => {
        const it = one((await c.ipc('runqueue:list')).items, a.id, 'queue item')
        await c.ok(`把“${shortLabel(it.label)}”移出队列，它不会再开始。`, { 镜头: shortLabel(it.label) })
        return queueView(await c.ipc('runqueue:remove', a.id))
      }
    },
    { id: 'move_in_queue', label: '调整队列顺序', does: 'Move a waiting run up or down by one.', args: { id: 'the queue item', direction: 'up or down' }, asks: null, run: async (a, c) => queueView(await c.ipc('runqueue:move', a.id, a.direction === 'up' ? -1 : 1)) },
    { id: 'clear_finished_queue', label: '清掉跑完的队列', does: 'Take finished and failed runs off the list. Their shots stay. One that may have been charged for all the same stays until the person has checked it: remove_from_queue.', args: {}, asks: null, run: async (a, c) => queueView(await c.ipc('runqueue:clear')) },
    { id: 'resume_queue', label: '继续队列', does: 'Let held runs start again, after the relay was fixed or topped up.', args: {}, asks: null, run: async (a, c) => queueView(await c.ipc('runqueue:resume')) }
  ]
}

// ---------- settings ----------
const SWITCHES = ['userName', 'agentName', 'highContrast', 'reduceMotion', 'focusRings', 'underlineLinks', 'renderPopup', 'textSize', 'uiSize', 'readyFx']
const SPACE = { oldPreviews: '已有成片的镜头的旧备选', orphans: '已删除的镜头留下的文件', losingTakes: '没有选中的备选', project: '这个镜头用不上的备选' }
const spaceArgs = { list: 'oldPreviews (old takes of finished shots), orphans (left by deleted shots), losingTakes (takes not picked) or project (one shot)', 'days?': 'oldPreviews: older than this many days (14)', 'projectId?': 'project: the shot' }
const spaceOpts = (a) => {
  if (!SPACE[a.list]) throw new Error(`list: ${Object.keys(SPACE).join(', ')}.`)
  return { list: a.list, days: Number(a.days) || 14, projectId: a.projectId || null }
}
const guardView = (s) => pick(s, ['incognito', 'locked', 'hasPin', 'hide', 'hotkey', 'panic', 'idle', 'idleDo'])
const settingsView = (s) => pick(s, [...SWITCHES, 'quietHours', 'describeOnline', 'incognito', 'incognitoCleanExports', 'cleanExportsEverywhere', 'incognitoAutoDelete'])
// a PIN the person types twice; the assistant never sees it
async function newPin(c, why, change) {
  const f = [...(change ? [{ name: 'current', label: '现在的密码' }] : []), { name: 'pin', label: '新密码（4 到 12 位数字）' }, { name: 'again', label: '再输入一次新密码' }]
  const v = await c.secret(why, f, {})
  if (v.pin !== v.again) throw new Error('The two PINs were not the same, so nothing was changed. The person can try again.')
  return { pin: v.pin, ...(change ? { current: v.current } : {}) }
}
const studio_settings = {
  about: "The studio's own settings: names, accessibility, quiet hours, disk space, the assistants' activity log, Incognito",
  note: "Incognito is a separate, private set of work. Turning it on or off restarts the studio, so this conversation's turn ends there.",
  actions: [
    { id: 'get_studio_settings', label: '查看工作室设置', does: 'The settings as they are.', args: {}, asks: null, reads: true, run: async (a, c) => settingsView(await c.ipc('settings:get')) },
    {
      id: 'change_studio_settings', label: '修改工作室设置', does: 'Change any of these.', args: { 'userName?': "what the assistant calls the person, '' for nothing", 'agentName?': "the assistant's name, '' for the usual", 'highContrast?': 'true or false', 'reduceMotion?': 'true or false', 'focusRings?': 'true or false', 'underlineLinks?': 'true or false', 'renderPopup?': 'true to pop up when something is done', 'readyFx?': 'how a finished render is announced: full, simple or off', 'textSize?': 'normal, large or larger', 'uiSize?': 'auto, normal or compact', 'quietHours?': '{on, from: "22:00", to: "07:00", editor: also while editing full screen}' }, asks: null,
      run: async (a, c) => {
        const patch = given(a, SWITCHES)
        for (const k of ['highContrast', 'reduceMotion', 'focusRings', 'underlineLinks', 'renderPopup']) if (k in patch) patch[k] = yes(patch[k])
        for (const k of ['userName', 'agentName']) if (k in patch) patch[k] = String(patch[k]).trim().slice(0, 40)
        if (a.quietHours) patch.quietHours = { on: false, from: '22:00', to: '07:00', editor: true, ...((await c.ipc('settings:get')).quietHours || {}), ...a.quietHours }
        return settingsView(await c.ipc('settings:set', change(patch)))
      }
    },
    {
      id: 'describe_library', label: '开关作品库的内容搜索', does: 'Have the text model describe new videos and pictures so the Library can be searched by what is in them.', args: { on: 'true or false' }, asks: 'paid',
      run: async (a, c) => {
        if (yes(a.on)) {
          const st = await c.ipc('library:describeStatus')
          await agreeCost(c, `文本模型会看作品库里的视频和图片并写下内容，还有 ${Math.max(0, st.total - st.described)} 个没看过，以后的新作品也会看`, { 作品: `${st.total} 个` })
        }
        await c.ipc('settings:set', { describeOnline: yes(a.on) })
        const r = pick(await c.ipc('library:describeStatus'), ['enabled', 'described', 'total'])
        return yes(a.on) ? r : { ...r, noCard: true }
      }
    },
    {
      id: 'measure_space', label: '查看占用的空间', does: 'How much disk the studio uses, by part.', args: { 'days?': 'what counts as old (14)' }, asks: null, reads: true,
      run: async (a, c) => {
        const r = await c.ipc('space:measure', { days: Number(a.days) || 14 })
        return { total: size(r.data.bytes), canClear: Object.fromEntries(Object.entries(r.cleanups).map(([k, x]) => [k, `${x.count} files, ${size(x.bytes)}`])), parts: r.data.parts.slice(0, 20).map((p) => ({ name: p.label, size: size(p.bytes), files: p.files })) }
      }
    },
    {
      id: 'plan_space_cleanup', label: '查看可以清理的文件', does: 'What a clean-up would move to the recycle bin. Nothing is touched.', args: spaceArgs, asks: null, reads: true,
      run: async (a, c) => {
        const p = await c.ipc('space:plan', spaceOpts(a))
        return { count: p.count, size: size(p.bytes), files: some(p.items, (i) => ({ name: text(i.name, 80), shot: text(i.shot, 40), size: size(i.size), daysOld: i.age }), 4500) }
      }
    },
    {
      id: 'clear_space', label: '清理空间', does: 'Move those files to the recycle bin.', args: spaceArgs, asks: 'delete',
      run: async (a, c) => {
        const o = spaceOpts(a)
        const p = await c.ipc('space:plan', o)
        if (!p.count) return nothing('There is nothing to clear.')
        await c.ok(`把 ${p.count} 个文件（${size(p.bytes)}）移到回收站：${SPACE[a.list]}。`, { ...Object.fromEntries(p.items.slice(0, 6).map((i, k) => [`${k + 1} · ${size(i.size)}`, text(i.name, 60)])), ...(p.count > 6 ? { 其余: `${p.count - 6} 个文件` } : {}) })
        const r = await c.ipc('space:clear', { ...o, keys: p.items.map((i) => i.key) })
        return { moved: r.moved, size: size(r.bytes), failed: r.failed.slice(0, 10), skipped: r.skipped }
      }
    },
    {
      id: 'undo_activity', label: '撤销助手的改动', does: "Put an edit back as it was before one of the assistant's changes (list_activity shows the undo ids).", args: { undoId: 'the undo id' }, asks: 'change',
      run: async (a, c) => {
        const e = (await c.ipc('activity:list', { days: 30 })).find((x) => x.undo === a.undoId)
        if (!e) throw new Error('No change with that undo id in the last 30 days.')
        if (e.undone) return nothing('That change was undone already.')
        await c.ok('撤销助手的这处改动，这条剪辑会回到改动之前。之后做的修改也会一起退回。', { 改动: text([e.label, e.about].filter((x) => typeof x === 'string' && x).join('：') || '剪辑', 80) })
        const r = await c.ipc('activity:undo', a.undoId)
        return { undone: true, ...pick(r || {}, ['editId', 'id', 'name']) }
      }
    },
    { id: 'make_problem_report', label: '生成问题报告', does: 'A text report about this installation and a failure, for support. It holds no prompts and no keys.', args: { 'jobId?': 'the run that failed' }, asks: null, reads: true, run: async (a, c) => ({ report: text((await c.ipc('report:make', { failure: a.jobId ? { jobId: a.jobId } : null })).text, 5500) }) },
    {
      id: 'switch_incognito', label: '进入或离开无痕空间', does: 'Go into Incognito or leave it. The studio restarts and this turn ends.', args: { on: 'true to go in, false to leave' }, asks: 'change',
      run: async (a, c) => {
        const on = yes(a.on)
        if ((await c.ipc('guard:status')).incognito === on) return nothing(on ? 'Already in Incognito.' : 'Not in Incognito.')
        await c.ok(on ? '进入无痕空间。工作室会重新启动，这次对话到此结束。平时的作品会先藏起来，离开后都还在。' : '离开无痕空间。工作室会重新启动，这次对话到此结束。无痕空间里的作品会留在里面。', { 切换到: on ? '无痕空间' : '平时的空间' })
        return c.ipc('incognito:set', on)
      }
    },
    { id: 'get_incognito_settings', label: '查看无痕空间的设置', does: 'The lock, the hide key, idle time, clean exports and auto-delete.', args: {}, asks: null, reads: true, run: async (a, c) => ({ ...guardView(await c.ipc('guard:status')), ...((await c.ipc('incogdata:status')).settings || {}) }) },
    {
      id: 'change_incognito_settings', label: '修改无痕空间的设置', does: 'Change how Incognito hides and what exports carry.', args: { 'hide?': 'true to hide it from screen capture', 'hotkey?': 'the panic key, such as Ctrl+Alt+H', 'panic?': 'what the key does: hide or leave', 'idle?': 'minutes before it acts on its own: 0, 5, 15, 30 or 60', 'idleDo?': 'lock or leave', 'cleanExports?': 'true to strip hidden details from Incognito exports', 'cleanEverywhere?': 'true to strip them from every export' }, asks: 'change',
      run: async (a, c) => {
        const names = { hide: 'incognitoHide', hotkey: 'incognitoHotkey', panic: 'incognitoPanic', idle: 'incognitoIdle', idleDo: 'incognitoIdleDo' }
        const guard = Object.fromEntries(Object.entries(names).filter(([k]) => a[k] !== undefined && a[k] !== null).map(([k, to]) => [to, k === 'hide' ? yes(a[k]) : k === 'idle' ? Number(a[k]) : a[k]]))
        const clean = { ...(a.cleanExports !== undefined ? { incognitoCleanExports: yes(a.cleanExports) } : {}), ...(a.cleanEverywhere !== undefined ? { cleanExportsEverywhere: yes(a.cleanEverywhere) } : {}) }
        change({ ...guard, ...clean })
        const say = { hide: '截屏时隐藏', hotkey: '快速隐藏键', panic: '按键后', idle: '闲置几分钟后', idleDo: '闲置后', cleanExports: '清除无痕导出的附带信息', cleanEverywhere: '清除所有导出的附带信息' }
        await c.ok('修改无痕空间的隐私设置。', Object.fromEntries(Object.keys(say).filter((k) => a[k] !== undefined && a[k] !== null).map((k) => [say[k], a[k] === true || a[k] === 'true' ? '开' : a[k] === false || a[k] === 'false' ? '关' : { hide: '隐藏', leave: '离开', lock: '上锁' }[a[k]] || String(a[k])])))
        if (Object.keys(guard).length) await c.ipc('guard:setOptions', guard)
        if (Object.keys(clean).length) await c.ipc('settings:set', clean)
        return { ...guardView(await c.ipc('guard:status')), ...((await c.ipc('incogdata:status')).settings || {}) }
      }
    },
    {
      id: 'set_incognito_auto_delete', label: '设置无痕空间自动删除', does: 'Delete everything in Incognito that is older than this, on its own.', args: { days: '0 (off), 1, 7 or 30' }, asks: 'delete',
      run: async (a, c) => {
        const days = Number(a.days)
        if (![0, 1, 7, 30].includes(days)) throw new Error('days: 0, 1, 7 or 30.')
        await c.ok(days ? `无痕空间里超过 ${days} 天的作品会自动删除，不能恢复。` : '关掉无痕空间的自动删除。', { 自动删除: days ? `${days} 天后` : '关' })
        await c.ipc('settings:set', { incognitoAutoDelete: days })
        return (await c.ipc('incogdata:status')).settings
      }
    },
    {
      id: 'set_incognito_pin', label: '设置无痕空间的密码', does: 'Set or change the Incognito PIN. The person types it on a card; you never see it.', args: {}, asks: 'account',
      run: async (a, c) => {
        const { hasPin } = await c.ipc('guard:status')
        return guardView(await c.ipc('guard:setPin', await newPin(c, hasPin ? '更换无痕空间的密码。' : '给无痕空间设一个密码，以后打开时要先输入。', hasPin)))
      }
    },
    {
      id: 'remove_incognito_pin', label: '取消无痕空间的密码', does: 'Take the PIN off. The person types the current one on a card.', args: {}, asks: 'account',
      run: async (a, c) => {
        if (!(await c.ipc('guard:status')).hasPin) return nothing('No PIN is set.')
        const v = await c.secret('取消无痕空间的密码，以后打开时不用再输入。', [{ name: 'current', label: '现在的密码' }], {})
        return guardView(await c.ipc('guard:removePin', { current: v.current }))
      }
    },
    {
      id: 'shred_incognito', label: '清空无痕空间', does: 'Delete everything made in Incognito, and its lock, for good. From inside Incognito the studio restarts and this turn ends.', args: {}, asks: 'delete',
      run: async (a, c) => {
        const p = await c.ipc('incogdata:shredPlan')
        if (!p.targets?.some((t) => t.exists && !t.refused)) return nothing('Incognito is empty.')
        const v = await c.secret(`永久删除无痕空间里的全部作品和它的密码，共 ${p.files} 个文件（${size(p.bytes)}）。不进回收站，不能恢复。${p.inIncognito ? '工作室会重新启动，这次对话到此结束。' : ''}`, [{ name: 'word', open: true, label: `输入 ${p.word} 确认` }], { 文件: `${p.files} 个`, 大小: size(p.bytes) })
        return pick(await c.ipc('incogdata:shred', v.word), ['said', 'restarting', 'files', 'bytes'])
      }
    }
  ]
}

// ---------- conversations ----------
const chats = {
  about: 'The conversations with the assistant and the model it answers with',
  note: 'Starting a new conversation or opening an old one ends this one’s turn: the person does that at the top of the chat. Conversations have no delete button.',
  actions: [
    {
      id: 'list_chats', label: '查看对话列表', does: 'The conversations kept, newest first.', args: {}, asks: null, reads: true,
      run: async (a, c) => some((await c.ipc('chat:status')).chats, (x) => ({ ...pick(x, ['id', 'updatedAt']), title: text(x.title, 80) }))
    },
    { id: 'list_chat_models', label: '查看助手的模型', does: 'The text models the assistant can answer with, and the one picked.', args: {}, asks: null, reads: true, run: async (a, c) => c.ipc('chat:models') },
    {
      id: 'pick_chat_model', label: '更换助手的模型', does: 'Answer with another text model from the next message on.', args: { 'model?': 'from list_chat_models; leave out for the standard one' }, asks: null,
      run: async (a, c) => {
        const { models } = await c.ipc('chat:models')
        if (a.model && !(models || []).some((m) => (m?.id ?? m) === a.model)) throw new Error('That model is not on the list. list_chat_models shows them.')
        return { model: await c.ipc('chat:setModel', a.model || '') }
      }
    }
  ]
}

export const STUDIO_AREAS = { musicvideo, keyframes, animalcam, rebuild, sequences, framerepair, sizzle_more, film_more, shots_more, audio_more, media_more, queue, studio_settings, chats }
