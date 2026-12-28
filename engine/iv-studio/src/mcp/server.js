// IV Studio MCP server (stdio). The same service, data folder and job records as the window, so an agent and a person see
// the same projects and results. The website's assistant (sitechat.js) starts it for every message.
// Everything that makes something runs on the person's relay and costs points: those tools (paid) only run in the
// website's own chat, after the person pressed Allow on a card that says what it costs.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import ffmpegStatic from 'ffmpeg-ffprobe-static'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { z } from 'zod'
import { INSTRUCTIONS, readGuide } from '../service/agent'
import { chatAsk, chatDescription, READ_ONLY_TOOLS, startedJobId } from '../service/chatsteps'
import { TOUR_PAGES, TOURS, placesToShow } from '../renderer/src/tours'
import { exportInterchange } from '../service/interchange'
import { estimatePack } from '../service/projectfile'
import { cleanerFor } from '../service/cleanexport'
import { Reviewer } from '../service/review'
import { Previs } from '../service/previs'
import { setWriterSource } from '../service/writer'
import { loadSlate, PROMPT_TOOLS, setupSnippets, withSetups } from '../service/filmcraft'
import { CAMERA_MOVES, lineCheck } from '../service/staging'
import { DIRECTING, DIRECTING_SOURCE } from '../service/directing'
import { menuMessage, START_MENU } from '../service/startmenu'
import { Edits, editLength, FORMATS, LOUDNESS } from '../service/edits'
import { Productions } from '../service/productions'
import { contentDir, dataLocation, readSettings, resourcesDir, videosFolderOf } from '../service/paths'
import { MCP_LOCKED, mcpLockedOut } from '../service/incognitoguard'
import { processAlive } from '../service/incognitopin'
import { ASPECTS } from '../service/plan'
import { actionLabel, AREAS, doAction, listArea } from '../service/siteactions'
import { askCard, siteApi, studioIpc } from '../service/sitecall'
import { keepUndo, readActivity, record as activityRecord, whoOf } from '../service/activity'
import { Studio } from '../service/studio'
import { listRecipes, removeRecipe, saveRecipe } from '../service/recipes'
import { applyOps, clipEnd, TRACK_ID, tracksOf, videoLayers } from '../service/timeline'
import { listensTo, SILENCE, trimSilences } from '../service/silence'
import { Shinobi } from '../service/shinobi'
import { SCENE_KINDS, SIZZLE_FORMATS, Sizzles } from '../service/sizzle'
import { Batches, batchReport, batchState, MAX_BATCH } from '../service/batches'
import { MAX_OPEN, Queue } from '../service/queue'
import { Reels } from '../service/reel'
import { CharacterCatalog } from '../service/characters'
import { Voices } from '../service/voices'
import { monoDecoder, Music } from '../service/music'
import { SOUND_KINDS, SOUND_LIMITS, Sounds } from '../service/sounds'
import { landPlaced } from '../service/soundhere'
import { filmPicturePoints, picturePoints } from '../service/imagerefs'
import { IMAGE_ASPECTS, Images } from '../service/images'
import { inChinese, ROLES, showFor } from '../service/bible'
import { LENGTH } from '../service/filmmodels'
import { inDoubt } from '../service/failures'
import { editPoints, editPrompt, filmModel, filmPoints, lengthsOf, NO_FILM, pointsWords, relayTools, upscalePoints, VIDEO_EDITS } from '../service/relaytools'

// Settings in BASE; what's made in DATA (BASE/incognito while the app is in Incognito; see contentDir).
const LOCATION = dataLocation()
if (LOCATION.missing) {
  console.error(`IV Studio's data folder was moved to ${LOCATION.dir}, which isn't there. Connect its drive, or open IV Studio to choose.`)
  process.exit(1)
}
const BASE = LOCATION.dir
const INCOGNITO = !!readSettings(BASE).incognito
const DATA = contentDir(BASE)
// the text model that writes, as the site's settings pick it
setWriterSource(() => readSettings(BASE))
const studio = new Studio({ dataDir: DATA, resourcesDir: resourcesDir() })
// runs go through the website's own bridge to the relay, which knows this engine by its token
studio.falKey = () => process.env.YY_ENGINE_TOKEN || null
const server = new McpServer({ name: 'iv-studio', version: '0.1.0' }, { instructions: INSTRUCTIONS })
// every tool that only looks is marked read-only
const registerTool = server.registerTool.bind(server)
// While IV Studio's Incognito is locked (or its app isn't running unlocked), no tool answers from Incognito's data, so an
// agent can't get what the lock screen keeps from a person (incognitoguard.js mcpLockedOut). Every tool comes through here.
const unlessLocked = (cb) => (...a) => (mcpLockedOut(readSettings(BASE), { incognito: INCOGNITO, alive: processAlive }) ? { isError: true, content: [{ type: 'text', text: MCP_LOCKED }] } : cb(...a))
server.registerTool = (name, config, cb) =>
  registerTool(name, READ_ONLY_TOOLS.test(name) ? { ...config, annotations: { readOnlyHint: true, ...config.annotations } } : config, unlessLocked(cb))
// Where downloads and exports go: the same folder the app uses. The app names its Videos folder in IV_STUDIO_VIDEOS
// (on the website that is inside the data folder, the only place a file can be downloaded from and the only one kept).
const VIDEOS = () => videosFolderOf(readSettings(BASE), { incognito: INCOGNITO, dataDir: DATA, videos: process.env.IV_STUDIO_VIDEOS || path.join(process.env.USERPROFILE || os.homedir(), 'Videos') })
// Packaged, the ffmpeg binaries sit outside the asar archive.
const unpacked = (p) => p.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`)
// Clean exports (Settings → Incognito, cleanexport.js): no prompt or settings in files leaving Incognito
const cleanExport = cleanerFor({ settings: () => readSettings(BASE), incognito: INCOGNITO, ffmpeg: unpacked(ffmpegStatic.ffmpegPath) })

// MCP structured results must be objects, so lists go out as { items }.
const ok = (value) => {
  if (value?.image) return { content: [{ type: 'image', data: value.image, mimeType: 'image/png' }, { type: 'text', text: value.caption }] }
  const structured = value && typeof value === 'object' && !Array.isArray(value) ? value : { items: value }
  return { content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }], structuredContent: structured }
}
const fail = (err) => ({ isError: true, content: [{ type: 'text', text: err.message }] })
// The website's chat (IV_STUDIO_AGENT_RUN=chat, agentchat.js): anything that deletes, installs or costs points waits for
// the person's Allow: an ask file in IV_STUDIO_AGENT_ASK, which the app shows as a card, and the answer file it writes back.
const AGENT_CHAT = process.env.IV_STUDIO_AGENT_RUN === 'chat'
const AGENT_JOBS = process.env.IV_STUDIO_AGENT_JOBS || null
const AGENT_ASK = process.env.IV_STUDIO_AGENT_ASK || null
const ASK_WAIT_MS = Number(process.env.IV_STUDIO_AGENT_ASK_MS) || 10 * 60 * 1000
const agentStarted = new Set()
// Everything here is done in the name of the administrator who is chatting. Before each step, and again when a card was
// allowed: they may have been switched off, or made an ordinary member, since this turn began.
const WHO = { token: process.env.YY_ENGINE_TOKEN || '', user: process.env.YY_ACT_USER || '' }
const siteDo = siteApi(process.env.YY_SITE || '', WHO)
async function stillAdmin() {
  if (!AGENT_CHAT || !process.env.YY_SITE || !WHO.user) return
  const { user } = await siteDo('GET', '/me')
  if (!user?.admin) throw new Error('This person is no longer an administrator, so nothing was done.')
}
async function askPerson(name, args, why, { fields = null, label = null } = {}) {
  if (!AGENT_ASK) throw new Error(`${why} There's no one to ask here, so it didn't run.`)
  return askCard({ dir: AGENT_ASK, name, args, why, fields, label, waitMs: ASK_WAIT_MS, still: stillAdmin })
}
// What a delete is about to remove, by the name the person knows it by ('' when it has none)
async function nameToDelete(tool, a) {
  const by = {
    delete_project: () => studio.getProject(a.projectId),
    delete_edit: () => edits.get(a.editId),
    delete_character: () => studio.characters().find((c) => c.id === a.id),
    delete_line: () => voices.lines().find((l) => l.id === a.id),
    delete_music: () => music.list().find((m) => m.id === a.songId),
    delete_sound: async () => (await sounds.list()).find((s) => s.id === a.soundId),
    delete_image: () => images.list().find((m) => m.id === a.imageId),
    delete_sizzle: () => sizzles.get(a.sizzleId),
    delete_recipe: () => listRecipes(BASE).find((r) => r.id === a.id)
  }[tool]
  try {
    const it = await by?.()
    const s = String(it?.name || it?.title || it?.label || it?.text || it?.prompt || it?.description || '').trim()
    return s.length > 40 ? `${s.slice(0, 40)}…` : s
  } catch {
    return ''
  }
}
const EDIT_CHANGERS = new Set(['edit_timeline', 'add_media', 'set_edit_settings', 'trim_silences'])
const EDIT_FIELDS = ['name', 'settings', 'media', 'clips', 'tracks', 'markers']
function editSnapshot(editId) {
  try {
    const e = edits.get(editId)
    return { editId, name: e.name, fields: Object.fromEntries(EDIT_FIELDS.map((k) => [k, e[k] ?? null])) }
  } catch {
    return null
  }
}
function writeUndo(tool, before) {
  try {
    const after = editSnapshot(before.editId)
    if (after && JSON.stringify(after.fields) === JSON.stringify(before.fields)) return
    fs.mkdirSync(AGENT_ASK, { recursive: true })
    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    const file = path.join(AGENT_ASK, `${id}.undo.json`)
    fs.writeFileSync(`${file}.tmp`, JSON.stringify({ id, tool, ...before, at: new Date().toISOString() }))
    fs.renameSync(`${file}.tmp`, file)
  } catch {
    /* an undo point is a help, not a reason to fail the change */
  }
}
// trim_silences listens for a while before it changes the edit: what it was before is taken again right before the change
const lateSnapshots = new Map() // edit id -> snapshot
// Every step an agent takes that changes, spends or fails goes into the activity log (activity.js), with who took it:
// the chat, or the outside agent that connected (its MCP client name).
const who = () => whoOf({ env: process.env, client: server.server.getClientVersion?.() || null })
function logStep(name, args, { value = null, error = null, t0, undo = null }) {
  try {
    activityRecord(DATA, { tool: name, args, value, error: error?.message || error || null, ms: Date.now() - t0, who: who(), undo })
  } catch {
    /* never a reason for the step to fail */
  }
}
const tool = (name, description, shape, fn, price = null) =>
  server.registerTool(name, { description: AGENT_CHAT ? chatDescription(name, description) : description, inputSchema: shape }, async (args) => {
    const t0 = Date.now()
    let undoId = null
    try {
      // the app switched Incognito on or off after this server started: its data is somewhere else now
      const s = readSettings(BASE)
      if (!!s.incognito !== INCOGNITO) throw new Error(`IV Studio switched Incognito ${INCOGNITO ? 'off' : 'on'} since this MCP server started. Restart the server (reconnect the iv-studio MCP) to work in the ${INCOGNITO ? 'normal' : 'Incognito'} space.`)
      await stillAdmin()
      let spend = null
      if (price) {
        const why = await price(args)
        if (!AGENT_CHAT) throw new Error('This costs points on the relay, so it only runs in the chat on the website, where the person sees the price first.')
        await askPerson(name, args, why)
        spend = { approved: true, approvedUsd: 1e9 }
      } else if (AGENT_CHAT) {
        const why = chatAsk(name, name.startsWith('delete_') ? await nameToDelete(name, args) : '')
        if (why) await askPerson(name, args, why)
      }
      // an edit the chat's agent changes: what it was before, so the chat can offer "Undo this change" even when
      // the edit isn't open (an open one also puts it on the editor's own Ctrl+Z)
      let before = EDIT_CHANGERS.has(name) && args.editId && !args.dryRun ? editSnapshot(args.editId) : null
      const value = await fn(args, spend)
      if (before && name === 'trim_silences') {
        before = lateSnapshots.get(args.editId) || null
        lateSnapshots.delete(args.editId)
      }
      if (before && AGENT_CHAT && AGENT_ASK) writeUndo(name, before)
      // the activity log's own undo point, for any agent's change to an edit
      if (before) {
        const after = editSnapshot(before.editId)
        if (!after || JSON.stringify(after.fields) !== JSON.stringify(before.fields)) undoId = keepUndo(DATA, before)
      }
      logStep(name, args, { value, t0, undo: undoId })
      const started = AGENT_CHAT && startedJobId(name, value)
      if (started && !agentStarted.has(started)) {
        agentStarted.add(started)
        if (AGENT_JOBS) fs.appendFileSync(AGENT_JOBS, `${started}\n`)
      }
      return ok(value)
    } catch (err) {
      logStep(name, args, { error: err, t0 })
      return fail(err)
    }
  })
// A tool that costs points: price(args) says on the Allow card what it makes and about what it costs.
const paid = (name, description, shape, price, fn) => tool(name, `${description} Costs points on the person's relay: an Allow card shows them the price first.`, shape, fn, price)
// one piece of sound is one call to the relay's sound model
const soundCost = async (what, n = 1) => cost(what, (await relayTools({ fresh: true })).audio?.points * n)
const cost = (what, n) => (Number.isFinite(n) && n > 0 ? `${what}，${pointsWords(n)}，确认后扣减。` : `${what}，${pointsWords(n)}。`)

// ---------- the parts the tools work with ----------
// Films, website films and voices are worked on by the studio's running app alone, so one program draws, films, says and
// writes them however many are looking. From the chat they are asked for through the channels the page's buttons use
// (channels: this tool's word for it -> the page's); what only reads is read here.
const ipc = AGENT_CHAT && process.env.YY_ENGINE_PORT ? studioIpc(process.env.YY_ENGINE_PORT, WHO) : null
const through = (group, own, channels) => (ipc ? new Proxy(own, { get: (t, k) => (Object.hasOwn(channels, k) ? (...a) => ipc(`${group}:${channels[k]}`, ...a) : t[k]) }) : own)
const same = (...names) => Object.fromEntries(names.map((n) => [n, n]))
const edits = new Edits({ dataDir: DATA, ffmpeg: unpacked(ffmpegStatic.ffmpegPath), ffprobe: unpacked(ffmpegStatic.ffprobePath), fontFile: path.join(resourcesDir(), 'fonts', 'BarlowCondensed-SemiBold.ttf') })
const images = new Images({ studio, dataDir: DATA })
const voices = through('voices', new Voices({ dataDir: DATA, ffmpeg: edits.ffmpeg }), same('speak', 'design', 'create', 'update', 'delete', 'deleteLine'))
const music = new Music({ dataDir: DATA, ffmpeg: edits.ffmpeg, probe: (f) => edits.probe(f), decode: monoDecoder((a) => edits.run(a)) })
const sounds = new Sounds({ dataDir: DATA, probe: (f) => edits.probe(f) })
const catalog = new CharacterCatalog({ studio, voices, resourcesDir: resourcesDir() })
const shinobi = new Shinobi({ dataDir: DATA, ffmpegDir: path.dirname(edits.ffmpeg), fontFile: edits.fontFile })
const reels = new Reels({ dataDir: DATA, edits })
const previs = new Previs({ resourcesDir: resourcesDir(), dataDir: DATA, browser: () => shinobi.browser(), ffmpeg: edits.ffmpeg })
const reviewer = new Reviewer({ studio: () => studio, ffmpeg: edits.ffmpeg })
const slate = () => loadSlate(resourcesDir())
const exporting = new Map() // edit id -> { state, progress, file, error, startedAt }
const LIVE = 'If the edit is open in the IV Studio window, it reloads there and the person can undo your change with Ctrl+Z.'
const LIVE_FILM = 'The person sees it on the Projects page.'
const words = (t) => String(t || '').trim()

// ---------- looking round ----------
server.registerTool(
  'get_guide',
  { description: 'How to use IV Studio: shots, prompts, films, edits, characters and the house rules. Read it once before your first shot or edit. topic "directing" returns the directing method (reference map, staging and eyelines, action timeline, reviewing a take): follow it when you direct a scene.', inputSchema: { topic: z.enum(['iv-studio', 'directing']).optional() } },
  async ({ topic = 'iv-studio' }) => ({ content: [{ type: 'text', text: topic === 'directing' ? `${DIRECTING_SOURCE}\n\n${DIRECTING}` : readGuide(resourcesDir()) }] })
)
server.registerTool('get_menu', { description: 'The start menu: what the person can make with IV Studio. Offer it as one multiple-choice question when a chat starts and they have not said what they want; each choice comes with what to do.', inputSchema: {} }, () => ({
  content: [{ type: 'text', text: JSON.stringify({ ask: 'What would you like to make?', choices: START_MENU.map(({ id, title, blurb, brief }) => ({ id, title, blurb, then: brief })) }, null, 2) }]
}))
for (const entry of START_MENU)
  server.registerPrompt(entry.id, { title: entry.title, description: entry.blurb, argsSchema: Object.fromEntries(Object.entries(entry.args).map(([k, d]) => [k, z.string().optional().describe(d)])) }, (args) => ({
    messages: [{ role: 'user', content: { type: 'text', text: menuMessage(entry, args) } }]
  }))
tool('check_setup', "What the person's relay can do right now: the video models for new shots, changing and enlarging videos, picture models, voices and music, each with what to do when it is missing.", {}, async () => {
  const [tools, pics, voice, song, sound] = await Promise.all([relayTools({ fresh: true }), images.status(), voices.status(), music.status(), sounds.status()])
  return { newShots: filmModel(tools) ? { ready: true, model: filmModel(tools).model } : { ready: false, note: NO_FILM }, changeVideo: tools.edit, enlargeVideo: tools.upscale, pictures: pics.families.map((f) => ({ id: f.id, label: f.label, ready: f.ready, edit: !!f.edit })), voices: voice, music: song, sounds: sound }
})
tool('list_characters', 'Characters: name, who they are, their pictures and voice. get_character has the whole record.', {}, () => ({ items: studio.characters().map((c) => ({ id: c.id, name: c.name, about: c.about || '', hasPicture: !!studio.facePicture(c, resourcesDir()), pictures: (c.pictures || []).length, voiceId: c.voiceId || null })) }))
tool('get_character', "One character's whole record: who they are, their look and manner in words, voice, pictures (with ids and roles) and what a shot uses to show them (up to three pictures, face, three-quarter and full body first, plus their look in words).", { id: z.string() }, ({ id }) => {
  const c = studio.characters().find((x) => x.id === id)
  if (!c) throw new Error(`No character ${id}. list_characters shows them.`)
  return { ...c, shownBy: showFor(c) }
})
tool('list_projects', 'Projects in the IV Studio library, newest first.', {}, () => studio.listProjects())
tool('list_cast', 'Who and what a prompt can mention with @: character presets (@Tess: the picked character becomes {char}; anyone else with a face picture is attached as a reference) and places (@BusStop: attached as the place). A shot that mentions a member with a picture is filmed from references, with the pictures attached.', {}, () => ({ items: studio.cast.members().map(({ handle, kind, name, picture, description, film }) => ({ mention: `@${handle}`, kind, name, hasPicture: !!picture, description, film })) }))
tool('save_place', 'Save a place to mention as @Name in any prompt: a name, a picture (an image file path) and a short description of the room or setting.', { name: z.string(), picture: z.string().describe('An image file path'), description: z.string().default(''), id: z.string().optional().describe('To change a saved place') }, (args) => studio.cast.savePlace(args))
tool('get_job', AGENT_CHAT ? 'Status, progress and outputs of a job. While it is still queued or running this waits up to 25 seconds for it to finish before answering, so just call it again until it is done.' : 'Status, progress and outputs of a job.', { jobId: z.string() }, async ({ jobId }) => {
  let job = await studio.refreshJob(jobId)
  const until = Date.now() + (AGENT_CHAT ? 25000 : 0)
  while (['queued', 'running'].includes(job.status) && Date.now() < until) {
    await new Promise((r) => setTimeout(r, 3000))
    job = await studio.refreshJob(jobId)
  }
  return job
})
tool('cancel_job', 'Cancel an IV Studio job (removes it from the queue or interrupts it if running); never touches other work.', { jobId: z.string() }, ({ jobId }) => studio.cancelJob(jobId))
tool('get_outputs', 'Playable outputs (paths and URLs) with the settings that made them, for a job or a whole project.', { jobId: z.string().optional(), projectId: z.string().optional() }, async ({ jobId, projectId }) => {
  if (jobId) {
    const j = await studio.refreshJob(jobId)
    return { job: j.id, status: j.status, resolved: j.plan.resolved, outputs: j.outputs }
  }
  if (projectId) return studio.listJobs(projectId).map((j) => ({ job: j.id, kind: j.kind, status: j.status, resolved: j.plan.resolved, outputs: j.outputs }))
  throw new Error('Give jobId or projectId.')
})
tool('rename_project', 'Rename a project in the library.', { projectId: z.string(), name: z.string().min(1) }, ({ projectId, name }) => studio.renameProject(projectId, name))
// ---------- the rest of the website (siteactions.js) ----------
// The chat's own tools for everything else a person can do here. An action goes the way the page's button goes: to the
// website (as the person whose message this is: the Rust server takes the engine's word for who that is, and only for an
// administrator), or to the studio's running app.
if (AGENT_CHAT) {
  // files the assistant may put somewhere: what is in the studio's own data folder (attachments, things made there)
  const mayRead = (f) => {
    try {
      const root = fs.realpathSync(process.env.YY_ENGINE_DATA || DATA)
      const at = fs.realpathSync(String(f))
      return at.startsWith(root + path.sep) && !['user', 'mates'].some((d) => at.startsWith(path.join(root, d) + path.sep)) && fs.statSync(at).isFile()
    } catch {
      return false
    }
  }
  tool('site_actions', `Everything else a person can do on this website, beyond your other tools, as named actions for site_do. Areas: ${Object.entries(AREAS).map(([k, a]) => `${k}: ${a.about}`).join('; ')}. Returns the area's actions with their arguments. Look here before you say something can't be done.`, { area: z.enum(Object.keys(AREAS)) }, ({ area }) => listArea(area))
  tool('site_do', 'Do one action from site_actions (list its area first, unless you did in this chat). Those that delete, cost points or touch accounts show the person a card by themselves: just call them.', { action: z.string(), args: z.record(z.string(), z.any()).optional() }, ({ action, args }) =>
    doAction(action, args, {
      api: siteDo,
      ipc,
      mayRead,
      show: (site) => {
        const file = path.join(AGENT_ASK, `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}.show.json`)
        fs.writeFileSync(`${file}.tmp`, JSON.stringify({ site }))
        fs.renameSync(`${file}.tmp`, file)
      },
      ok: (why, show = {}) => askPerson('site_do', show, why, { label: actionLabel(action) }),
      secret: (why, fields, show = {}) => askPerson('site_do', show, why, { fields, label: actionLabel(action) })
    }))
}
tool('delete_project', "Delete a shot (project) and its run history. Its videos stay in the data folder. Ask the person first.", { projectId: z.string() }, ({ projectId }) => studio.deleteProject(projectId))
tool('list_renders', 'Every IV Studio render (shot finals and previews, sequence versions and finals), newest first. Pass a key to add_media to put one on a timeline.', { limit: z.number().int().min(1).max(500).default(50) }, ({ limit }) =>
  studio.library().slice(0, limit).map(({ key, label, group, at, file }) => ({ key, label, group, at, path: file.path || null, url: file.url || null }))
)
tool('list_places', "Places in IV Studio you can show the person with show_in_app: each page's parts, as where (the page), spot (the part) and what's there. Use it to answer \"where do I...\" questions.", {}, () => ({ items: placesToShow() }))
tool('show_in_app', "Take the person to a place in IV Studio and light it up, the way a page's tour does, with your words beside it (say: one or two short sentences on what to do there). where and spot come from list_places. Works in IV Studio's own chat.", { where: z.enum(Object.keys(TOUR_PAGES)), spot: z.string().optional(), say: z.string().max(300).optional() }, ({ where, spot: asked, say }) => {
  // the spot as listed, else one that matches loosely (any case, or the words inside it); none: the page's first part
  const steps = TOURS[where].steps.filter((s) => s.at)
  const want = String(asked || '').trim().toLowerCase()
  const step = !want ? steps[0] : steps.find((s) => s.title.toLowerCase() === want) || steps.find((s) => s.title.toLowerCase().includes(want) || want.includes(s.title.toLowerCase()))
  if (!step) throw new Error(`There's no "${asked}" on ${TOURS[where].title}. Its spots: ${steps.map((s) => `"${s.title}"`).join(', ')}. Or leave spot out to show the page.`)
  const spot = step.title
  if (!AGENT_CHAT || !AGENT_ASK) throw new Error("show_in_app works in IV Studio's own chat, where the app can move. Tell the person the page and what to click instead.")
  fs.mkdirSync(AGENT_ASK, { recursive: true })
  const file = path.join(AGENT_ASK, `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}.show.json`)
  fs.writeFileSync(`${file}.tmp`, JSON.stringify({ where, spot, say: say || null }))
  fs.renameSync(`${file}.tmp`, file)
  return { shown: true, page: TOURS[where].title, spot }
})

// ---------- edits (the timeline editor) ----------
// An edit as an agent reads it: media by id, each track's clips in time order with the media name, the
// tracks' states (top to bottom, as the timeline shows them) and the markers.
function describe(e) {
  const list = tracksOf(e)
  const tracks = Object.fromEntries(
    list.map((t) => [
      t.id,
      e.clips
        .filter((c) => c.track === t.id)
        .sort((a, b) => a.start - b.start)
        .map((c) => ({ clip: c.id, ...(c.text ? { title: c.text } : { media: c.media, name: e.media[c.media]?.name }), start: c.start, end: +clipEnd(c).toFixed(3), in: c.in, out: c.out, fadeIn: c.fadeIn, fadeOut: c.fadeOut, ...(c.text ? {} : { volume: c.volume ?? 1, muted: !!c.muted }) }))
    ])
  )
  return { id: e.id, name: e.name, settings: e.settings, seconds: +editLength(e).toFixed(3), media: Object.values(e.media).map(({ id, name, kind, duration, width, height, hasAudio, path: p }) => ({ id, name, kind, duration, width, height, hasAudio, path: p })), tracks, trackList: list.map(({ id, kind, label, hidden, locked, muted, solo }) => ({ id, kind, label, hidden: !!hidden, locked: !!locked, muted: !!muted, solo: !!solo })), markers: e.markers || [], exports: e.exports || [] }
}
tool('list_edits', 'Edits (timelines in the Edit page), newest first.', {}, () => edits.list())
tool('get_edit', 'An edit: its media (with ids), each track\'s clips in order (clip ids, start/end on the timeline, in/out in the media, fades, volume), settings, markers and past exports. Tracks: a higher V track is drawn over a lower one (V2 over V1); T1 holds titles; A tracks are sound; add_track adds more. trackList gives each track\'s state: hidden tracks are left out of the picture, muted ones out of the sound (and when any track is soloed, only soloed tracks are heard), and locked tracks can\'t be changed. Video clips play their own sound too unless muted.', { editId: z.string() }, ({ editId }) => describe(edits.get(editId)))
tool('create_edit', 'Create an empty edit.', { name: z.string().default('Untitled edit'), format: z.enum(Object.keys(FORMATS)).default('1080p'), fps: z.number().int().min(12).max(60).default(24) }, ({ name, format, fps }) => {
  const e = edits.create(name)
  return describe(edits.save(e.id, { settings: { format, fps } }))
})
tool('set_edit_settings', `Rename an edit or change its export format (${Object.entries(FORMATS).map(([k, f]) => `${k} = ${f.label}`).join(', ')}), frame rate or loudness: web (the default) brings the sound to about -14 LUFS for phones and the web, tv to -23 LUFS, off leaves it as mixed. A film whose loud parts already touch the ceiling stops a little short rather than being crushed; each export records its loudness before and after. ${LIVE}`, {
  editId: z.string(),
  name: z.string().min(1).optional(),
  format: z.enum(Object.keys(FORMATS)).optional(),
  fps: z.number().int().min(12).max(60).optional(),
  loudness: z.enum(Object.keys(LOUDNESS)).optional()
}, ({ editId, name, format, fps, loudness }) => {
  const e = edits.get(editId)
  return describe(edits.save(editId, { name, settings: { ...e.settings, ...(format && { format }), ...(fps && { fps }), ...(loudness && { loudness }) } }))
})
tool('delete_edit', 'Delete an edit (the timeline only: its media files and exported videos stay). Ask the person first.', { editId: z.string() }, ({ editId }) => edits.remove(editId))
tool('add_media', `Add files to an edit's media bin: local video, picture or audio paths, and/or IV Studio renders by key (list_renders). Returns the new media ids. With append, each also goes on the end of V1 (video, pictures) or A1 (sound), in the order given. ${LIVE}`, {
  editId: z.string(),
  files: z.array(z.string()).optional().describe('Absolute file paths'),
  renders: z.array(z.string()).optional().describe('Keys from list_renders'),
  append: z.boolean().default(false)
}, async ({ editId, files = [], renders = [], append }) => {
  const e = edits.get(editId)
  const lib = renders.length ? studio.library() : []
  const added = []
  for (const f of files) added.push(await edits.addMedia(f))
  for (const key of renders) {
    const item = lib.find((i) => i.key === key)
    if (!item) throw new Error(`No render ${key}. list_renders gives the keys.`)
    added.push(await edits.addMedia(await studio.localCopy(item.file, VIDEOS()), { type: 'iv', label: item.label }))
  }
  if (!added.length) throw new Error('Give files or renders.')
  const media = { ...e.media, ...Object.fromEntries(added.map((m) => [m.id, m])) }
  const { clips, results } = append ? applyOps({ ...e, media }, added.map((m) => ({ op: 'add_clip', media: m.id }))) : { clips: e.clips, results: [] }
  edits.save(editId, { media, clips })
  return { media: added.map(({ id, name, kind, duration, width, height, hasAudio }) => ({ id, name, kind, duration, width, height, hasAudio })), placed: results }
})
const trackId = z.string().regex(TRACK_ID, 'Tracks are T1, V1, V2, ... or A1, A2, ...')
const op = {
  add_clip: z.object({ op: z.literal('add_clip'), media: z.string().describe('Media id'), track: trackId.optional().describe('Default V1, or A1 for sound'), start: z.number().min(0).optional().describe('Timeline seconds; default = the end of that track'), in: z.number().min(0).optional().describe('Where in the media to start (default 0)'), out: z.number().optional().describe('Where in the media to stop (default its end; pictures 4 s)'), duration: z.number().optional().describe('Instead of out: how long the clip plays'), fadeIn: z.number().min(0).optional(), fadeOut: z.number().min(0).optional(), volume: z.number().min(0).max(4).optional(), muted: z.boolean().optional() }),
  add_title: z.object({ op: z.literal('add_title'), content: z.string(), start: z.number().min(0).default(0), duration: z.number().min(0.1).default(3), size: z.number().min(2).max(30).optional().describe('Text height as % of the frame (default 8)'), position: z.enum(['top', 'center', 'lower', 'bottom']).optional(), color: z.string().optional().describe('#rrggbb'), box: z.boolean().optional().describe('Dark box behind the text'), fadeIn: z.number().min(0).optional(), fadeOut: z.number().min(0).optional() }),
  insert_clip: z.object({ op: z.literal('insert_clip'), media: z.string().describe('Media id'), track: trackId.optional().describe('Default V1, or A1 for sound'), at: z.number().min(0).describe('Timeline seconds. Everything on that track from here on moves right to make room; a clip it lands in is cut in two'), in: z.number().min(0).optional().describe('Media in point (default 0)'), out: z.number().optional().describe('Media out point (default its end; pictures 4 s)'), duration: z.number().optional(), volume: z.number().min(0).max(4).optional() }),
  overwrite_clip: z.object({ op: z.literal('overwrite_clip'), media: z.string().describe('Media id'), track: trackId.optional().describe('Default V1, or A1 for sound'), at: z.number().min(0).describe('Timeline seconds. Replaces whatever is on that track for the clip\'s length; nothing moves'), in: z.number().min(0).optional(), out: z.number().optional(), duration: z.number().optional(), volume: z.number().min(0).max(4).optional() }),
  add_track: z.object({ op: z.literal('add_track'), kind: z.enum(['video', 'audio']), label: z.string().optional().describe('Default its id, e.g. V3') }),
  update_track: z.object({ op: z.literal('update_track'), track: trackId, label: z.string().optional(), hidden: z.boolean().optional().describe('Video and titles: leave it out of the picture'), muted: z.boolean().optional().describe('Leave its sound out'), solo: z.boolean().optional().describe('Hear only soloed tracks'), locked: z.boolean().optional().describe('Usually the person\'s call: a locked track refuses changes') }),
  remove_track: z.object({ op: z.literal('remove_track'), track: trackId.describe('An empty track (not V1, A1 or T1)') }),
  add_marker: z.object({ op: z.literal('add_marker'), at: z.number().min(0).describe('Timeline seconds'), label: z.string().optional(), color: z.string().optional().describe('#rrggbb') }),
  update_marker: z.object({ op: z.literal('update_marker'), marker: z.string(), at: z.number().min(0).optional(), label: z.string().optional(), color: z.string().optional() }),
  remove_marker: z.object({ op: z.literal('remove_marker'), marker: z.string() }),
  update_clip: z.object({ op: z.literal('update_clip'), clip: z.string(), track: trackId.optional(), start: z.number().min(0).optional().describe('Move it on the timeline'), in: z.number().min(0).optional().describe('Trim the head (media seconds)'), out: z.number().optional().describe('Trim the tail (media seconds)'), duration: z.number().optional(), fadeIn: z.number().min(0).optional(), fadeOut: z.number().min(0).optional(), volume: z.number().min(0).max(4).optional(), muted: z.boolean().optional(), content: z.string().optional().describe('Titles only, as are size, position, color, box'), size: z.number().optional(), position: z.enum(['top', 'center', 'lower', 'bottom']).optional(), color: z.string().optional(), box: z.boolean().optional() }),
  split_clip: z.object({ op: z.literal('split_clip'), clip: z.string(), at: z.number().describe('Timeline seconds, inside the clip') }),
  remove_clip: z.object({ op: z.literal('remove_clip'), clip: z.string(), ripple: z.boolean().default(false).describe('Close the gap: later clips on the same track move left') }),
  remove_media: z.object({ op: z.literal('remove_media'), media: z.string().describe('Takes it out of the bin with all its clips (the file stays)') }),
  clear: z.object({ op: z.literal('clear'), track: trackId.optional().describe('One track, or every clip on unlocked tracks when left out') })
}
tool('edit_timeline', `Change an edit's timeline with a list of operations, applied in order: add_clip, insert_clip and overwrite_clip (Premiere's insert and overwrite edits), add_title, update_clip (move, trim, change track, fades, volume, mute, title text), split_clip, remove_clip (optionally ripple), remove_media, clear, add_track / update_track (label, hide, mute, solo, lock) / remove_track, and add_marker / update_marker / remove_marker. Locked tracks refuse changes. All are checked first; if one fails, nothing changes. Returns what each did and the edit afterwards. ${LIVE}`, {
  editId: z.string(),
  ops: z.array(z.discriminatedUnion('op', Object.values(op))).min(1)
}, ({ editId, ops }) => {
  const e = edits.get(editId)
  const { clips, media, tracks, markers, results } = applyOps(e, ops)
  return { results, edit: describe(edits.save(editId, { clips, media, tracks, markers })) }
})
tool('trim_silences', `Cut the pauses out of clips: wherever a clip's sound stays quiet for a while, that stretch is taken out and the whole timeline closes up over it, with a little air left on each side of a cut. Found by loudness on this machine; nothing is transcribed and nothing costs points. clipIds: which clips; without it, every video clip whose sound is heard. Other tracks stay in step: what follows a cut moves with it, a clip that runs right across a pause (music, a long title) ends that much sooner, a pause with another clip sitting inside it is kept (pausesKept), and locked tracks are not touched. dryRun true only reports what would go. A clip that is quiet nearly all the way through (b-roll, a held pause) is left alone. ${LIVE}`, {
  editId: z.string(),
  clipIds: z.array(z.string()).optional().describe('Clip ids from get_edit; default: every video clip whose sound is heard'),
  quieterThan: z.number().min(-70).max(-10).default(SILENCE.noise).describe('dB. -35 suits speech in a room; -45 a quiet studio; -28 a noisy place'),
  longerThan: z.number().min(0.2).max(5).default(SILENCE.min).describe('Seconds of quiet before it counts as a pause'),
  keep: z.number().min(0).max(1).default(SILENCE.keep).describe('Seconds of air left on each side of a cut'),
  dryRun: z.boolean().default(false).describe('Report what would be cut without changing the edit')
}, async ({ editId, clipIds, quieterThan, longerThan, keep, dryRun }) => {
  const first = edits.get(editId)
  const missing = (clipIds || []).filter((id) => !first.clips.some((c) => c.id === id))
  if (missing.length) throw new Error(`No clip ${missing.join(', ')} in this edit. get_edit lists the clips.`)
  // listening comes first and takes a while: the edit is read again after it, so a change the person made meanwhile
  // is trimmed, not overwritten
  const quiet = new Map()
  const listen = async (edit, ids) => {
    for (const m of listensTo(edit, ids)) if (!quiet.has(m.path)) quiet.set(m.path, await edits.silences(m.path, { noise: quieterThan, min: longerThan }).catch((err) => ({ error: err.message })))
  }
  await listen(first, clipIds)
  let e = edits.get(editId)
  // a clip that came in meanwhile has a say too: its sound is read before anything is cut
  for (let i = 0; i < 3 && listensTo(e, clipIds?.filter((id) => e.clips.some((c) => c.id === id))).some((m) => !quiet.has(m.path)); i++) {
    await listen(e, clipIds)
    e = edits.get(editId)
  }
  const ids = clipIds?.length ? clipIds.filter((id) => e.clips.some((c) => c.id === id)) : null
  if (ids && !ids.length) throw new Error('Those clips are no longer in this edit: it changed while their sound was being read. get_edit lists the clips.')
  const media = Object.fromEntries(Object.entries(e.media).map(([id, m]) => [id, { ...m, id }]))
  const r = trimSilences({ ...e, media }, ids, (m) => quiet.get(m.path) || { error: 'its sound has not been read yet' }, { keep })
  if (!dryRun && r.done.length) {
    lateSnapshots.set(editId, editSnapshot(editId))
    edits.save(editId, { clips: r.clips, markers: r.markers })
  }
  return { removedSeconds: r.seconds, cut: r.done, leftAlone: r.skipped.map((x) => (x.why === 'making' ? { ...x, why: 'new footage is being made for it; trim it once that has landed' } : x)), pausesKept: r.kept, lengthBefore: +editLength(e).toFixed(2), lengthAfter: r.length, ...(dryRun ? { dryRun: true, note: 'Nothing was changed.' } : {}) }
})
tool('grab_frame', 'A picture of one moment, to check an edit or a render by eye: either an edit at a timeline time (the top visible video clip, without titles), any video file at a time, or a picture file (at 0) to see it.', {
  editId: z.string().optional(),
  file: z.string().optional().describe('Instead of editId: an absolute video or picture path'),
  at: z.number().min(0).describe('Seconds'),
  width: z.number().int().min(160).max(1920).default(640)
}, async ({ editId, file, at, width }) => {
  let src = file
  let t = at
  if (editId) {
    const e = edits.get(editId)
    const layers = videoLayers(tracksOf(e)).filter((t) => !t.hidden).reverse()
    const c = layers.flatMap((tr) => e.clips.filter((x) => x.track === tr.id && at >= x.start && at < clipEnd(x)))[0]
    if (!c) throw new Error(`Nothing on a visible video track at ${at} s.`)
    src = e.media[c.media].path
    t = e.media[c.media].kind === 'image' ? 0 : c.in + (at - c.start)
  }
  if (!src || !fs.existsSync(src)) throw new Error('Give editId or an existing file.')
  const png = await new Promise((resolve, reject) => {
    const p = spawn(edits.ffmpeg, ['-v', 'error', '-ss', t.toFixed(3), '-i', src, '-frames:v', '1', '-vf', `scale=${width}:-2`, '-f', 'image2pipe', '-c:v', 'png', 'pipe:1'], { windowsHide: true })
    const out = []
    p.stdout.on('data', (d) => out.push(d))
    p.on('error', reject)
    p.on('close', (code) => (code === 0 && out.length ? resolve(Buffer.concat(out)) : reject(new Error(`No frame at ${t.toFixed(2)} s in ${path.basename(src)}.`))))
  })
  return { image: png.toString('base64'), caption: `${path.basename(src)} at ${t.toFixed(2)} s` }
})
// In the website's chat the tools process lives for one message: an export left running when the assistant has answered
// would be stopped with it. So there it answers when the file is ready (or after EXPORT_WAIT with it still running, for
// get_edit_export to wait on), and the files always go where the site can hand them over.
const EXPORT_WAIT = 12 * 60 * 1000
const exportsDir = (outDir) => (!AGENT_CHAT && outDir) || path.join(VIDEOS(), 'Edits')
tool('export_edit', AGENT_CHAT ? 'Render the whole edit to one MP4 (H.264 + AAC). It answers when the file is ready (state done, with the file), which takes about as long as the edit plays; a very long one answers after twelve minutes still running, and get_edit_export then waits for the rest. Stay in this turn until it is done: an export left running when you answer is stopped.' : `Render the whole edit to one MP4 (H.264 + AAC) in Videos\\IV Studio\\Edits, or outDir. Returns at once; follow with get_edit_export. The export runs inside this MCP server, so it stops if the server stops.`, {
  editId: z.string(),
  outDir: z.string().optional()
}, async ({ editId, outDir }) => {
  if (exporting.get(editId)?.state === 'running') throw new Error('This edit is already exporting.')
  const e = edits.get(editId)
  if (!e.clips.length) throw new Error('The timeline is empty.')
  const st = { state: 'running', progress: 0, file: null, error: null, startedAt: new Date().toISOString(), seconds: +editLength(e).toFixed(2) }
  exporting.set(editId, st)
  const run = edits
    .export(editId, exportsDir(outDir), (p) => (st.progress = +p.toFixed(3)))
    .then(async (f) => (await cleanExport(f), Object.assign(st, { state: 'done', progress: 1, file: f })))
    .catch((err) => Object.assign(st, { state: /cancel/i.test(err.message) ? 'cancelled' : 'failed', error: err.message }))
  if (AGENT_CHAT) {
    let timer
    await Promise.race([run, new Promise((r) => (timer = setTimeout(r, EXPORT_WAIT)))])
    clearTimeout(timer)
  }
  return st
})
tool('export_edit_for_editors', "Hand an edit to a real editor: writes the timeline as FCP 7 XML (Premiere Pro and DaVinci Resolve import it), FCPXML 1.10 (Resolve, Final Cut Pro) and a CMX3600 EDL of V1, with every file it uses copied into a Media folder beside them and the folder zipped to send (zip false to skip). Carries every track, clip timing and trims, pictures, clip volume, hidden, muted and locked tracks, markers, and titles (as markers, and as text in the FCPXML). Fades and title styling don't carry over. Into Videos\\IV Studio\\Edits, or outDir.", { editId: z.string(), outDir: z.string().optional(), zip: z.boolean().optional() }, ({ editId, outDir, zip }) =>
  exportInterchange(edits.get(editId), exportsDir(outDir), { zip: zip !== false, clean: cleanExport })
)
tool('get_edit_export', AGENT_CHAT ? 'How an export started with export_edit is doing (state running, done, failed or cancelled; the file when done). While it is still running this waits up to 25 seconds before answering, so call it again until it is done. With none started, state none, and the last finished export of the edit with the time it was made (it may be older than the latest changes).' : 'Progress of an export started with export_edit (state running, done, failed or cancelled; file when done).', { editId: z.string() }, async ({ editId }) => {
  const st = exporting.get(editId)
  if (!st) {
    // nothing running here: what the edit itself remembers (the editor's own exports, or one from an earlier message)
    const last = AGENT_CHAT ? (edits.get(editId).exports || []).filter((x) => x.file && fs.existsSync(x.file)).at(-1) : null
    if (last) return { state: 'none', note: 'No export is running. This is the last one that finished; changes made after it are not in it.', lastFinished: { file: last.file, finishedAt: last.at } }
    throw new Error(AGENT_CHAT ? 'This edit has no export running and none finished. export_edit makes one.' : 'No export started for this edit from this MCP server. Past exports are in get_edit.')
  }
  const until = Date.now() + (AGENT_CHAT ? 25000 : 0)
  while (st.state === 'running' && Date.now() < until) await new Promise((r) => setTimeout(r, 1000))
  return st
})
tool('cancel_edit_export', 'Stop an export started with export_edit.', { editId: z.string() }, ({ editId }) => ({ cancelled: edits.cancelExport(editId) }))

// ---------- Projects: a short film from script to rough cut (the app's Projects page; "films" here, because
// list_projects already means shots). Filming the shots is the person's: every shot waits for their OK in the window. ----------
const queue = new Queue({ dir: path.join(DATA, 'queue'), owner: false })
const ownFilms = new Productions({ engine: false, queue: () => queue, dataDir: DATA, studio: () => studio, voices: () => voices, images: () => images, previs: () => previs, reviewer: () => reviewer, catalog: () => catalog, edits, localCopy: (f) => studio.localCopy(f, VIDEOS()) })
const films = through('productions', ownFilms, {
  ...same('create', 'update', 'addFiles', 'useFile', 'removeFile', 'setScript', 'writeScript', 'breakDown', 'writeOutfits', 'rewriteOutfitShots', 'editShot', 'animatic', 'useFace', 'useRecording', 'roughCut', 'sketch', 'drawFace', 'speak'),
  view: 'get',
  setCoverage: 'coverage',
  reworkShot: 'rework',
  shotVariants: 'variants',
  restoreShotPrompt: 'restorePrompt',
  checkContinuity: 'continuity',
  writeShotPrompt: 'writePrompt'
})
const stageSchema = z
  .object({
    people: z.array(z.object({ name: z.string(), x: z.number(), y: z.number(), facing: z.number().describe('degrees on the floor: 0 into the room (away from a camera at the front), 90 to the room\'s right, 180 toward the front'), to: z.object({ x: z.number(), y: z.number() }).nullable().optional().describe('where they walk to'), lookAt: z.string().nullable().optional() })).max(4),
    camera: z.object({ x: z.number(), y: z.number(), facing: z.number(), lens: z.enum(['wide', 'normal', 'long']).default('normal'), move: z.enum(Object.keys(CAMERA_MOVES)).default('static'), height: z.enum(['eye', 'low', 'high']).default('eye') })
  })
  .describe('A staging board plan in metres on an 8 x 8 m floor centred on 0,0 (x to the right, y into the room; the camera usually at y -3 facing 0). Its words fill staging and camera unless those are given too.')
const shotPatch = { stage: stageSchema.optional(), action: z.string().optional(), staging: z.string().optional().describe('Who stands where by screen side at the start, facing, eyelines, distance, movement'), camera: z.string().optional(), ends: z.string().optional().describe('How the shot leaves things: positions, facing, hands and props, gaze, direction of travel; the next shot opens on it'), characters: z.array(z.string()).optional(), speaker: z.string().optional(), line: z.string().optional(), seconds: z.number().min(1).max(15).optional(), prompt: z.string().optional(), character: z.string().optional().describe('Character id or none'), continues: z.boolean().optional().describe("Film on from the end of the previous shot's take as one unbroken take (Continue mode); film and pick the previous shot first"), lineMode: z.enum(['locked', 'sample']).nullable().optional().describe("How the shot's line is used: locked (its recording is locked into the sound, the default), sample (the speaker's voice sample goes in as <Audio 1>, the line stays in the prompt and nothing is locked), null for the film's choice (settings.lineMode)"), sketchLoras: z.array(z.object({ name: z.string(), strength: z.number().default(1) })).nullable().optional().describe("This shot's own picture LoRAs for its sketch, instead of the film's settings.pictureLoras: [] draws it with none, null goes back to the film's. A change marks its sketch to redraw") }
tool('list_films', 'Film, commercial and empty projects (the app\'s Projects page): kind (short, ad or open), name, logline, aspect, scenes, shots and how many files each holds.', {}, () => ({ items: films.list() }))
tool('list_project_files', "A project's own files (the Files tab): pictures, videos and sounds added as files or from the Library, each with id, path, kind (picture, video, sound), source (pc, library, render), label, missing (moved or deleted) and uses (cover, face with role, place or prop with id and name, product, music, cut).", { filmId: z.string() }, ({ filmId }) => ({ files: films.files(filmId) }))
tool('add_project_files', "Add files to a project's Files tab: absolute file paths (a picture, video or sound each, for example from list_renders or the Library). Only the path is kept; nothing is copied or moved. A file already in the project is skipped. To start a project that is only a folder of files, create_film with kind open.", { filmId: z.string(), files: z.array(z.object({ path: z.string(), label: z.string().optional(), source: z.enum(['pc', 'library', 'render']).optional() })).min(1).max(50) }, ({ filmId, files }) => films.addFiles(filmId, files))
tool('use_project_file', "Use one of a project's files: as cover (a picture), face (a picture, for the made-up role named in role; copied into the film as its face), place or prop (a picture, for placeId/propId, or a new one called name), product (a commercial's product picture), music (a sound under the cut) or cut (into the cut's media, ready to drag onto the timeline in Edit). Ask the person before changing a face, place or the music they chose.", { filmId: z.string(), fileId: z.string(), as: z.enum(['cover', 'face', 'place', 'prop', 'product', 'music', 'cut']), role: z.string().optional(), placeId: z.string().optional(), propId: z.string().optional(), name: z.string().optional() }, ({ filmId, fileId, ...use }) => films.useFile(filmId, fileId, use))
tool('remove_project_file', "Take a file off a project's Files tab. The file stays where it is, and whatever it was used for keeps it.", { filmId: z.string(), fileId: z.string() }, ({ filmId, fileId }) => films.removeFile(filmId, fileId))
tool('create_film', `Start a short-film project. script (optional) is screenplay text: a scene starts with a heading like "INT. POTTERY STUDIO - DAY", a name in capitals on its own line with words under it is dialogue, other paragraphs are action. ${LIVE_FILM}`, {
  name: z.string().default('Untitled film'),
  logline: z.string().default(''),
  aspect: z.enum(Object.keys(ASPECTS)).default('16:9'),
  targetSeconds: z.number().min(10).max(3600).default(120),
  script: z.string().optional(),
  kind: z.enum(['short', 'open']).default('short').describe('open: an empty project, a folder of files (add_project_files) that becomes a film or commercial later with update_film kind')
}, ({ kind, ...args }) => films.create({ ...args, kind, ...(kind === 'open' && args.name === 'Untitled film' ? { name: 'Untitled project' } : {}) }))
tool('get_film', 'A short-film project with its brief, cast, locations, props, look, scenes and every shot (what we see, camera, speaker and line, seconds, prompt, character) and where each shot is: state.status draft, ready, rendering, pick (previews to choose from, in state.candidates), finishing, finished (state.final) or error. Totals add it up.', { filmId: z.string() }, ({ filmId }) => films.view(filmId))
tool('update_film', `Change a film's brief or assets: name, logline, aspect, targetSeconds, look {notes}, cast [{characterId, as, outfit}] (a made-up person no saved character plays is {characterId: null, as, description, face, outfit}; outfit is what they wear in every sketch and shot of the film, and changing it marks their sketches to redraw and their prompts to write again), locations and props [{name, description, pictures:[paths]}]. Lists replace the old ones whole. ${LIVE_FILM}`, {
  filmId: z.string(),
  name: z.string().optional(),
  logline: z.string().optional(),
  aspect: z.enum(Object.keys(ASPECTS)).optional(),
  targetSeconds: z.number().min(10).max(3600).optional(),
  step: z.enum(['idea', 'story', 'cast', 'board', 'film', 'watch']).optional().describe('The wizard step the person sees'),
  kind: z.enum(['short', 'ad']).optional().describe('Only for an empty project (kind open): make it a short film or a commercial; its files stay'),
  look: z.object({ notes: z.string().optional() }).optional(),
  cast: z.array(z.object({ characterId: z.string().nullable(), as: z.string().optional(), description: z.string().optional(), face: z.string().nullable().optional(), outfit: z.string().optional().describe('What they wear in this film: garments, colours, materials') })).optional(),
  locations: z.array(z.object({ id: z.string().optional(), name: z.string(), description: z.string().optional(), pictures: z.array(z.string()).optional() })).optional(),
  props: z.array(z.object({ name: z.string(), description: z.string().optional(), pictures: z.array(z.string()).optional() })).optional(),
  settings: z.object({ picture: z.string().optional().describe("The picture model that draws this film's sketches, places and faces (a list_image_models id), or auto"), video: z.enum(['seedance', 'happywan']).optional().describe('The video model that films every shot') }).optional().describe("The film's own models"),
}, ({ filmId, ...patch }) => films.update(filmId, patch))
tool('set_film_script', `Replace a film's script (screenplay text, see create_film). Scenes are read from it; scenes that didn't change keep their shots, changed ones are marked stale. Speakers who share a first name with a saved character join the cast, and the scene headings add locations. ${LIVE_FILM}`, { filmId: z.string(), script: z.string().min(1) }, ({ filmId, script }) => films.setScript(filmId, script))
tool('write_film_script', `Draft a film's script with the writer chosen in Settings → Prompt writer from its idea (idea, else the film's logline), its cast and its target length. It replaces the script, so it is only for an empty script or one the person agreed to replace. Ask the person before writing over one they wrote. Takes a minute or two. ${LIVE_FILM}`, { filmId: z.string(), idea: z.string().optional() }, ({ filmId, idea }) => films.writeScript(filmId, { idea }))
tool('break_down_film', 'Break the script into shots (scenes with a coverage plan get exactly its shots): each scene becomes 3-10 s shots (what we see, camera, who is on screen, at most one speaker and their exact words), then each shot gets its prompt. Runs in the background (minutes); get_film shows breakdown progress. By default only scenes without shots, or stale ones; redo does every scene. Then sketch_film_shots draws the storyboard. Show the person the board. Ask the person for their OK before filming.', {
  filmId: z.string(),
  redo: z.boolean().default(false),
  sceneIds: z.array(z.string()).optional()
}, ({ filmId, ...opts }) => films.breakDown(filmId, opts))
tool('list_cinematography', 'The Cinematography picker\'s setups: 165 ready phrases in 12 groups (photo, cinematic and commercial styles, film stocks, lenses, lighting setups, camera rigs, single-shot moves, mood, depth layers, frames within the frame, realism), and 12 coverage plans for a scene. Use setup ids with add_cinematography, plan ids with set_scene_coverage.', {
  group: z.string().optional().describe('Only this group id, e.g. film-stocks, lighting-setups, camera')
}, ({ group }) => ({
  setups: slate().setups.filter((g) => !group || g.id === group).map((g) => ({ id: g.id, label: g.label, items: g.items.map((i) => ({ id: i.id, label: i.label, snippet: i.snippet })) })),
  plans: group ? [] : slate().plans.map((p) => ({ id: p.id, label: p.label, description: p.description, shots: p.shots.map((x) => `${x.slot}: ${x.size}, ${x.angle}, ${x.movement}`) }))
}))
tool('add_cinematography', 'Add cinematography setups (ids from list_cinematography) to a prompt: each setup\'s phrase goes at the end of the description, once. Returns the new prompt.', {
  prompt: z.string(),
  setups: z.array(z.string()).min(1)
}, ({ prompt, setups }) => {
  const picked = setupSnippets(slate(), setups, inChinese(prompt))
  if (!picked.length) throw new Error('None of those setup ids exist. See list_cinematography.')
  return { prompt: withSetups(prompt, picked), added: picked.map((x) => x.label) }
})
tool('set_film_cinematography', "Set a film's cinematography: setup ids from list_cinematography, used in every shot prompt it writes (with its look notes and Lookbook). An empty list clears it.", {
  filmId: z.string(),
  setups: z.array(z.string())
}, ({ filmId, setups }) => films.update(filmId, { look: { ...(films.get(filmId).look || {}), setups: setupSnippets(slate(), setups, true).map((x) => ({ id: x.id, label: x.label, snippet: x.snippet })) } }))
tool('set_scene_coverage', "Cover a film's scene with one of the coverage plans (plan ids from list_cinematography): the storyboard planner then makes exactly the plan's shots, in its order, each named by its slot (Master, OTS A...). plan: '' for the planner's own choice. The scene is marked to plan again (break_down_film).", {
  filmId: z.string(),
  sceneId: z.string(),
  plan: z.string()
}, ({ filmId, sceneId, plan }) => {
  const found = plan ? slate().plans.find((p) => p.id === plan) : null
  if (plan && !found) throw new Error(`No coverage plan "${plan}". See list_cinematography.`)
  return films.setCoverage(filmId, sceneId, ipc ? plan || null : found)
})
tool('rework_film_shot', `A director's note (tool note) or ${Object.keys(PROMPT_TOOLS).join(', ')} on a Projects shot's prompt, with the writer chosen in Settings. The old prompt goes into the shot's history (restore_film_shot_prompt puts it back).`, {
  filmId: z.string(),
  sceneId: z.string(),
  shotId: z.string(),
  tool: z.enum(['note', ...Object.keys(PROMPT_TOOLS)]).default('note'),
  note: z.string().optional(),
  keep: z.array(z.string()).optional()
}, ({ filmId, sceneId, shotId, tool: t, note = '', keep = [] }) => films.reworkShot(filmId, sceneId, shotId, { tool: t, note, keep }))
tool('film_shot_variants', "Three variants of a Projects shot's prompt (not applied: pass one to edit_film_shot's prompt to use it; the old prompt goes into the shot's history).", {
  filmId: z.string(),
  sceneId: z.string(),
  shotId: z.string()
}, async ({ filmId, sceneId, shotId }) => ({ variants: await films.shotVariants(filmId, sceneId, shotId) }))
tool('restore_film_shot_prompt', "Put back a prompt from a Projects shot's history (index 0 is the newest); the current one goes into the history.", {
  filmId: z.string(),
  sceneId: z.string(),
  shotId: z.string(),
  index: z.number().int().min(0).default(0)
}, ({ filmId, sceneId, shotId, index }) => films.restoreShotPrompt(filmId, sceneId, shotId, index))
tool('write_film_outfits', "The text model, as the film's costume designer, gives everyone in the cast one outfit for the film from the script (garments, colours, materials), so the same clothes are drawn in every sketch and filmed in every shot. Fills only empty outfits unless redo. The storyboard does this by itself before writing prompts. With rewritePrompts, shots written before an outfit changed are written again with it (a little while each).", {
  filmId: z.string(),
  redo: z.boolean().default(false),
  rewritePrompts: z.boolean().default(false)
}, async ({ filmId, redo, rewritePrompts }) => ({ ...(await films.writeOutfits(filmId, { redo })), ...(rewritePrompts ? await films.rewriteOutfitShots(filmId) : {}) }))
tool('check_film_continuity', "A script supervisor's read of one scene's shot prompts: a person's look or wardrobe, props, light, time of day, weather, place, screen sides and eyelines, and where each shot ends against where the next begins. When the writer sees pictures it also looks at the shots' storyboard sketches (a changed shirt, a phone facing the wrong way, someone inside a table). Returns issues with a concrete fix each; kept on the scene.", {
  filmId: z.string(),
  sceneId: z.string()
}, async ({ filmId, sceneId }) => ({ issues: await films.checkContinuity(filmId, sceneId) }))
tool('export_shot_list', "A film's shot list: md (Markdown, a table per scene) or csv (one row per shot, for a spreadsheet; with each prompt). Returns the text.", {
  filmId: z.string(),
  format: z.enum(['md', 'csv']).default('md'),
  prompts: z.boolean().optional().describe('Include each shot prompt (csv has them unless false)')
}, ({ filmId, format, prompts }) => ({ text: films.shotList(filmId, format, { prompts }) }))
tool('estimate_project_file', "What saving a film as one .ivproject file would hold, without saving it: about how big it is, the files that go in (chosen finals, the edit's media, sketches, faces, place pictures, music; takes and voices only when asked) and anything left out. Saving and opening a project file are done in the IV Studio window (Projects), so the person picks where it goes and what it carries.", {
  filmId: z.string(),
  previews: z.boolean().optional().describe('Also each shot\'s newest takes'),
  voices: z.boolean().optional().describe('Also its voices and spoken lines (a voice is someone\'s own)')
}, ({ filmId, previews, voices }) => estimatePack(filmId, { dataDir: DATA, films: ownFilms, edits }, { previews: !!previews, voices: !!voices }))
tool('edit_film_shot', `Change a shot (any of action, staging, camera, ends, characters, speaker, line, seconds, prompt, character, stage), add one after it (add: true, with the new shot's fields), remove it (remove: true) or move it within its scene (move: -1 or 1). stage is the staging board's plan: its exact screen-side words become staging and camera, and lineWarnings says when two people swap sides from the scene's previous staged shot. After changing what happens, write_film_shot_prompt rewrites its prompt. A change to action, staging, camera or stage marks an existing sketch sketchStale: filming starts without it until sketch_film_shots redraws it. ${LIVE_FILM}`, {
  filmId: z.string(),
  sceneId: z.string(),
  shotId: z.string().optional().describe('Omit with add to add at the end of the scene'),
  add: z.boolean().optional(),
  remove: z.boolean().optional(),
  move: z.number().int().min(-1).max(1).optional(),
  ...shotPatch
}, async ({ filmId, sceneId, shotId, ...patch }) => {
  const out = await films.editShot(filmId, sceneId, shotId || null, patch)
  if (!patch.stage || !shotId) return out
  const shots = films.get(filmId).scenes.find((s) => s.id === sceneId)?.shots || []
  const before = shots.slice(0, shots.findIndex((s) => s.id === shotId)).reverse().find((s) => s.stage)
  return { ...out, lineWarnings: lineCheck(before?.stage, patch.stage) }
})
tool('write_film_shot_prompt', 'Write (or rewrite) one shot\'s prompt from its description (the old prompt goes into the shot history).', { filmId: z.string(), sceneId: z.string(), shotId: z.string() }, async ({ filmId, sceneId, shotId }) => ({ prompt: await films.writeShotPrompt(filmId, sceneId, shotId) }))
tool('make_animatic', `The storyboard as a film before anything is filmed: each sketch held for its shot's length with a slow push-in, the shot's spoken line where it has one, and the words on screen (a shot with no sketch shows its action on a dark card). A few seconds, free. Returns the file, its length and how many shots have sketches and spoken lines; show it to the person before filming. ${LIVE_FILM}`, { filmId: z.string() }, ({ filmId }) => films.animatic(filmId))
tool('use_film_face', `Use the person's own picture (a file: concept art, a reference sheet) as the face of someone in the film no saved character plays, instead of a drawn one. A picture cropped to their face and hair works best. It is kept on their cast entry like a drawn face, and every sketch and shot of them uses it. Their existing sketches are marked to redraw. ${LIVE_FILM}`, { filmId: z.string(), role: z.string(), file: z.string() }, ({ filmId, role, file }) => films.useFace(filmId, role, file))
tool('use_film_recording', `Use a recording (any sound file: the person's own voice, an actor, a take from elsewhere) as a shot's line, so the shot lip-syncs to it and its finish uses it; 14 s at most. Write the words that are said into the shot's line too (edit_film_shot). Film new takes to use it. ${LIVE_FILM}`, { filmId: z.string(), shotId: z.string(), file: z.string() }, ({ filmId, shotId, file }) => films.useRecording(filmId, shotId, file))
tool('build_rough_cut', `Put every shot of a film in script order on V1 of its edit (made the first time): the finished take, else the picked or first preview. Rebuilding replaces V1 only. Returns the edit id, how many shots went in, and which are missing; get_edit and export_edit take it from there. ${LIVE}`, { filmId: z.string() }, ({ filmId }) => films.roughCut(filmId))
// ---------- making things (each asks on a card first) ----------
// The relay's tools, once its film model is known to make shots of these lengths; said before anything is asked
async function filmTools(seconds) {
  const tools = await relayTools({ fresh: true })
  const model = filmModel(tools)
  if (!model) throw new Error(NO_FILM)
  const engine = await studio.filmEngine()
  const longest = lengthsOf(tools, engine, LENGTH[engine])[1]
  const over = Math.max(...seconds.map(Math.ceil))
  if (over > longest) throw new Error(`${model.model} 一次最长拍 ${longest} 秒，这里要 ${over} 秒。把它分成几个镜头，或缩短一些。`)
  return tools
}
tool('write_prompt', 'Write a shot prompt from a plain-words idea, without making anything. make_shot does this itself.', {
  idea: z.string(),
  seconds: z.number().min(4).max(45).default(5),
  aspect: z.enum(Object.keys(ASPECTS)).default('16:9'),
  character: z.string().default('none').describe('A character id, or "none"')
}, async ({ idea, ...request }) => {
  return { prompt: await studio.writePrompt({ ...request, idea, mode: 'text', engine: await studio.filmEngine(), payer: 'fal' }) }
})
paid('make_shot', "A video shot from a plain-words idea: the text model turns it into a full prompt, then the relay films it. pictures: up to 4 (the first is the opening frame when there is only one and no character). lastFrame: a picture the shot must end on, with pictures holding only the opening frame (first-and-last-frame filming: the model films the move between the two). Returns the job (follow with get_job) and the prompt.", {
  idea: z.string().describe('What happens, in plain words, with any spoken line in quotes'),
  character: z.string().default('none').describe('A character id from list_characters, or "none"'),
  seconds: z.number().min(4).max(45).default(5),
  aspect: z.enum(Object.keys(ASPECTS)).default('16:9'),
  pictures: z.array(z.string()).max(4).default([]).describe('Absolute picture paths'),
  lastFrame: z.string().optional().describe('Absolute path of the picture the shot ends on; needs exactly one picture in pictures (the opening frame) and no character'),
  name: z.string().optional().describe("The shot's name; leave it out to name it from the prompt")
}, async ({ seconds, pictures, lastFrame, character }) => {
  if (lastFrame && (pictures.length !== 1 || character !== 'none')) throw new Error('First-and-last-frame filming takes exactly one opening picture in pictures, the closing one in lastFrame, and no character.')
  const tools = await filmTools([seconds])
  return cost(`用 ${filmModel(tools).model} 生成一个 ${Math.ceil(seconds)} 秒的镜头${lastFrame ? '（从第一张图拍到最后一张图）' : ''}`, filmPoints(tools, [seconds]))
}, async ({ idea, character, seconds, aspect, pictures, lastFrame, name }, spend) => {
  if (character !== 'none' && !studio.characters().some((c) => c.id === character)) throw new Error(`There's no character "${character}". Use an id from list_characters, or "none".`)
  const frames = lastFrame ? [...pictures, lastFrame] : pictures
  const gone = frames.find((p) => !fs.existsSync(p))
  if (gone) throw new Error(`Picture not found: ${gone}`)
  const mode = !frames.length ? 'text' : lastFrame || (frames.length === 1 && character === 'none') ? 'frames' : 'reference'
  const shot = { mode, seconds, aspect, character, media: frames.map((file) => ({ kind: 'picture', file })), engine: await studio.filmEngine(), payer: 'fal' }
  const prompt = await studio.writePrompt({ ...shot, idea })
  const job = await studio.generatePreviews({ ...shot, prompt, tier: '720p', previews: 1, ...(name ? { projectName: name } : {}), spend })
  return { ...job, prompt }
})
// ---------- a batch while the person is away ----------
const batches = new Batches({ dir: path.join(DATA, 'batches') })
paid('start_batch', `Several shots at once while the person is away, like "做十个版本，每个拍两条". Write each variation as its own full prompt, varying only what they asked to vary. One card asks for all of them; then they are made a few at a time on the server, whether or not the page is open. When all are done, a report with the best takes and a reel comes into this chat by itself. At most ${MAX_BATCH} shots.`, {
  name: z.string().min(1).max(80),
  shots: z.array(z.object({ prompt: z.string().min(1), label: z.string().max(80).describe('A few words on what this one tries'), seconds: z.number().min(4).max(45).optional(), character: z.string().optional() })).min(1).max(MAX_BATCH),
  takes: z.number().int().min(1).max(3).default(1).describe('Takes of each shot'),
  seconds: z.number().min(4).max(45).default(5),
  aspect: z.enum(Object.keys(ASPECTS)).default('16:9'),
  character: z.string().default('none')
}, async ({ shots, takes, seconds }) => {
  const each = shots.flatMap((s) => Array(takes).fill(Math.ceil(s.seconds || seconds)))
  const tools = await filmTools(each)
  return cost(`用 ${filmModel(tools).model} 生成 ${shots.length} 个镜头${takes > 1 ? `，每个 ${takes} 条` : ''}，共 ${each.reduce((a, b) => a + b, 0)} 秒`, filmPoints(tools, each))
}, async ({ name, shots, takes, seconds, aspect, character }, spend) => {
  const known = new Set(['none', ...studio.characters().map((c) => c.id)])
  const odd = shots.map((s) => s.character || character).find((c) => !known.has(c))
  if (odd) throw new Error(`There's no character "${odd}". Use an id from list_characters, or "none".`)
  if (queue.open().length + shots.length > MAX_OPEN) throw new Error(`队列最多排 ${MAX_OPEN} 条，等前面的做完一些再来。`)
  const engine = await studio.filmEngine()
  const made = shots.map((s) => ({ label: s.label, queueId: queue.add({ engine, payer: 'fal', mode: 'text', prompt: s.prompt, character: s.character || character, aspect, seconds: s.seconds || seconds, tier: '720p', previews: takes, projectName: `${name} · ${s.label}` }, { spend, label: `${name} · ${s.label}` }).id }))
  const b = batches.create({ name, chatId: process.env.IV_STUDIO_CHAT_ID || null, takes, shots: made })
  return { batch: b.id, queued: made.length, takes, note: 'Queued. It goes on without the page, and the report comes into this chat when every shot is done.' }
})
tool('get_batch', 'Where a batch stands, and its report once it is done. Without batchId: the latest ones.', { batchId: z.string().optional() }, ({ batchId }) => {
  if (!batchId) return { items: batches.list().slice(0, 10).map((b) => ({ id: b.id, name: b.name, status: b.status, shots: b.shots.length, createdAt: b.createdAt })) }
  const b = batches.get(batchId)
  const jobs = Object.fromEntries(b.shots.filter((s) => s.jobId).map((s) => {
    try {
      return [s.jobId, studio.getJob(s.jobId)]
    } catch {
      return [s.jobId, null]
    }
  }))
  return { name: b.name, status: b.status, state: batchState(b, jobs), shots: b.shots.map((s, i) => ({ shot: i + 1, label: s.label, status: s.failed || jobs[s.jobId]?.status || 'waiting' })), ...(b.status === 'reported' ? { report: batchReport(b, jobs), dailies: b.dailies } : {}) }
})
paid('change_video', `Change a video that exists, keeping the rest of it as it is. kind: ${Object.entries(VIDEO_EDITS).map(([k, e]) => `${k} (${e.label})`).join(', ')}. words says what to change, in plain words.`, {
  file: z.string().describe('Absolute path of the video'),
  kind: z.enum(Object.keys(VIDEO_EDITS)).default('free'),
  words: z.string().default(''),
  pictures: z.array(z.string()).max(4).default([])
}, async ({ file, kind, words: said }) => {
  editPrompt(kind, said)
  const tools = await relayTools({ fresh: true })
  if (!tools.edit.ready) throw new Error(tools.edit.detail)
  const info = await edits.probe(file)
  return cost(`用 ${tools.edit.model} 改一段 ${Math.round(info.duration * 10) / 10} 秒的视频（${VIDEO_EDITS[kind].label}）`, editPoints(tools, '720p', info.duration))
}, ({ file, kind, words: said, pictures }, spend) => studio.relayVideo({ tool: 'edit', file, prompt: editPrompt(kind, said), pictures, label: VIDEO_EDITS[kind].label, spend }))
paid('enlarge_video', 'Make a video larger and cleaner: 1080p, 2k or 4k.', { file: z.string().describe('Absolute path of the video'), tier: z.enum(['1080p', '2k', '4k']).default('1080p') }, async ({ file, tier }) => {
  const tools = await relayTools({ fresh: true })
  if (!tools.upscale.ready) throw new Error(tools.upscale.detail)
  // the card must name what is bought: a size the relay doesn't have is said here, not quietly swapped for another, and the price is on it
  if (tools.upscale.tiers?.length && !tools.upscale.tiers.includes(tier)) throw new Error(`模型服务的放大模型没有 ${tier} 这一档，能选的是 ${tools.upscale.tiers.join('、')}。`)
  const info = await edits.probe(file)
  return cost(`把一段 ${Math.round(info.duration * 10) / 10} 秒的视频放大到 ${tier}`, upscalePoints(tools.upscale, tier, info.duration))
}, ({ file, tier }, spend) => studio.relayVideo({ tool: 'upscale', file, tier, label: '放大', spend }))
tool('list_image_models', "The relay's picture models: id, sizes, whether each edits pictures, and points a picture.", {}, async () => ({ items: (await images.status()).families.map((f) => ({ id: f.id, label: f.label, ready: f.ready, edits: !!f.edit, points: f.points ?? null, models: f.models })) }))
// What one picture of a film costs, by the picture model the film uses; null when the relay publishes no price
const filmPictureEach = async (p) => { try { const { editor, drawer } = await films.pictureModels('Sketches', p); return filmPicturePoints(editor || drawer) } catch { return null } }
const pictureModel = async (model, edit) => {
  const { families } = await images.status()
  const fits = families.filter((f) => f.ready && f.models?.length && (!edit || f.edit))
  const f = fits.find((x) => x.id === model || x.models.some((m) => (m.id || m) === model)) || (!model && fits[0])
  if (!f) throw new Error(fits.length ? `No picture model "${model}" that can do this. list_image_models shows them.` : '还没有开通能用的图片模型。请先在模型服务后台上架，再到设置里点“保存并刷新模型”。')
  const m = f.models.find((x) => (x.id || x) === model) || f.models[0]
  return { f, id: m.id || m }
}
paid('make_image', 'Pictures from words, or a picture changed with an instruction (give pictures).', {
  prompt: z.string(),
  pictures: z.array(z.string()).max(4).default([]).describe('Absolute paths of pictures to change or to use as references'),
  model: z.string().optional().describe('An id from list_image_models; left out, the first that fits'),
  aspect: z.enum(Object.keys(IMAGE_ASPECTS)).default('16:9'),
  count: z.number().int().min(1).max(4).default(1),
  name: z.string().optional()
}, async ({ model, pictures, count }) => {
  const { f } = await pictureModel(model, pictures.length > 0)
  return cost(`用 ${f.label} ${pictures.length ? '改' : '画'} ${count} 张图片`, picturePoints(f, { refs: pictures.length }) * count)
}, async ({ prompt, pictures, model, aspect, count, name }, spend) => {
  const { id } = await pictureModel(model, pictures.length > 0)
  return images.create({ mode: pictures.length ? 'edit' : 'generate', model: id, prompt, refs: pictures, aspect, count, name, spend })
})
paid('make_music', 'A song or a score. caption: style, mood, instruments, voice. lyrics: the words, with [Verse] and [Chorus]; leave them out for an instrumental.', {
  caption: z.string(),
  lyrics: z.string().default(''),
  seconds: z.number().min(10).max(300).default(60),
  name: z.string().optional()
}, ({ seconds }) => soundCost(`生成一首 ${seconds} 秒的音乐`), ({ caption, lyrics, seconds, name }, spend) => music.create({ name, caption, lyrics, instrumental: !words(lyrics), seconds, spend }))
paid('make_sound', `A sound effect, a room's ambience and the like (${SOUND_KINDS.map((k) => k.id).join(', ')}).`, {
  description: z.string(),
  kind: z.enum(SOUND_KINDS.map((k) => k.id)).default('sfx'),
  seconds: z.number().min(1).max(SOUND_LIMITS.seconds?.max || 30).default(5),
  name: z.string().optional()
}, ({ seconds }) => soundCost(`生成一段 ${seconds} 秒的音效`), (a, spend) => sounds.create({ ...a, spend }))
paid('speak_line', 'Say a line in a saved voice (list_voices). control: how it is said, in plain words. The line goes to Audio → Lines, ready for a shot or an edit.', {
  voiceId: z.string(),
  text: z.string().max(600),
  control: z.string().optional()
}, ({ text }) => soundCost(`念一句 ${words(text).length} 个字的台词`), async (a, spend) => {
  const { seed, engine, ...line } = await voices.speak({ ...a, spend })
  return line
})
paid('sketch_film_shots', `Draw a storyboard still for each shot of a film without one (or shotIds, or every shot with redo). A shot's faces and its place's picture are kept when the picture model can edit. ${LIVE_FILM}`, { filmId: z.string(), shotIds: z.array(z.string()).optional(), redo: z.boolean().default(false) }, async ({ filmId, shotIds, redo }) => {
  const p = films.get(filmId)
  const shots = p.scenes.flatMap((s) => s.shots).filter((s) => (shotIds ? shotIds.includes(s.id) : redo || !s.sketch))
  if (!shots.length) throw new Error('Every shot has a sketch already.')
  // a picture's price, by the film's own picture model, the way the page says it
  const each = await filmPictureEach(p)
  return cost(`画 ${shots.length} 张分镜图${each ? `，每张${pointsWords(each)}` : ''}（缺的人脸和场景也会各画一张，另算）`, each ? each * shots.length : null)
}, async ({ filmId, ...opts }, spend) => ({ items: await films.sketch(filmId, { ...opts, spend }) }))
paid('draw_film_face', `Draw a face for someone in the film no saved character plays, from their description in the cast. Every sketch and shot of them uses it. ${LIVE_FILM}`, { filmId: z.string(), role: z.string(), again: z.boolean().default(false) }, async ({ filmId, role }) => cost(`画 ${role} 的脸`, await filmPictureEach(films.get(filmId))), ({ filmId, role, again }, spend) => films.drawFace(filmId, role, { again, spend }))
paid('speak_film_line', "Say a shot's line in its character's voice; the shot is then filmed lip-syncing to it.", { filmId: z.string(), shotId: z.string(), again: z.boolean().default(false) }, ({ filmId, shotId }) => soundCost(`${inDoubt(films.find(films.get(filmId), shotId).sh.voiceError) ? '上一次说不准有没有扣积分，请先到模型服务后台核对。再' : ''}念这个镜头的台词`), async ({ filmId, shotId, again }, spend) => {
  await films.speak(filmId, shotId, { again: again || inDoubt(films.find(films.get(filmId), shotId).sh.voiceError), spend })
  const { sh } = films.find(films.get(filmId), shotId)
  return { file: sh.voiceLine.file, duration: sh.voiceLine.duration }
})

// ---------- pictures, sounds, voices and characters that are there ----------
tool('add_character_pictures', "Add pictures of a character to their bible (copied into IV Studio's data folder). role sets the role of all of them (face, three-quarter, profile, full body, expression, outfit, other); left out, the first picture of a character without a face picture is their face. Every shot of them uses these as references. Only invented characters, or real people who agreed to it.", {
  id: z.string(),
  files: z.array(z.string()).min(1).max(30).describe('Image file paths (PNG, JPEG, WebP)'),
  role: z.enum(ROLES).optional()
}, ({ id, files, role }) => studio.addCharacterPictures(id, files, role || null))
tool('save_character', "A new character, or changes to one (pass its id). Who they are goes in words: about (who they are in the story), look (face, hair, build, clothes) and manner (how they move and talk). pictures: image file paths added to their bible; the first becomes their face when they have none, and every shot of them uses the pictures as references, so a character without a picture is only described. voiceId gives them a saved voice (list_voices, keep_voice); an empty voiceId takes it away. Only invented characters, or real people who agreed to it.", {
  id: z.string().optional().describe('From list_characters, to change that character; left out, a new one is made'),
  name: z.string().min(1).max(60).optional(),
  about: z.string().max(600).optional(),
  look: z.string().max(600).optional(),
  manner: z.string().max(600).optional(),
  voiceId: z.string().optional(),
  pictures: z.array(z.string()).max(12).optional().describe('Image file paths (PNG, JPEG, WebP)')
}, ({ id, pictures = [], voiceId, ...words }) => {
  const patch = Object.fromEntries(Object.entries(words).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v).trim()]))
  if (voiceId !== undefined) patch.voiceId = voiceId ? voices.get(voiceId).id : null
  const all = studio.characters()
  if (id && !all.some((c) => c.id === id)) throw new Error(`No character ${id}. list_characters shows them.`)
  if (!id && !patch.name) throw new Error('Give the character a name.')
  const twin = !id && all.find((c) => c.name.trim().toLowerCase() === patch.name.toLowerCase())
  if (twin) throw new Error(`There is already a character called ${twin.name} (id ${twin.id}). Pass that id to change them, or pick another name.`)
  if (id && !Object.keys(patch).length && !pictures.length) throw new Error('Say what to change: name, about, look, manner, voiceId or pictures.')
  const gone = pictures.find((f) => !fs.existsSync(f))
  if (gone) throw new Error(`That picture isn't there: ${gone}`)
  // before anything is saved: a character made and then refused for its picture would be left behind, half made
  const odd = pictures.find((f) => !/\.(png|jpe?g|webp|bmp)$/i.test(f))
  if (odd) throw new Error(`${path.basename(odd)} isn't a picture that can be used here (PNG, JPEG or WebP). Leave it out, or use another.`)
  let c = studio.saveCharacter({ ...(id ? { id } : {}), ...patch })
  if (pictures.length) c = studio.addCharacterPictures(c.id, pictures)
  return { ...c, shownBy: showFor(c) }
})
// A voice from words: the candidates wait in voices/_drafts, each with a note of what made it, until one is kept
const DRAFTS = () => path.join(DATA, 'voices', '_drafts')
const draftNote = (file) => file.replace(/\.wav$/i, '.json')
paid('design_voice', "Three candidate voices from a description of how someone sounds (age, accent, pitch, pace, manner), each saying the same sample line. Nothing is saved yet: the candidates play in the chat, numbered. Ask the person which one to keep, then keep_voice with that candidate's file. again true makes three new ones for the same description.", {
  description: z.string().min(4).max(400).describe('How they sound, in plain words'),
  text: z.string().max(200).optional().describe('The sample line; left out, a neutral line in Chinese'),
  again: z.boolean().default(false)
}, () => soundCost('按描述设计三版音色，每版念一句试听', 3), async ({ description, text, again }, spend) => {
  const takes = await voices.design({ description, text, seed: again ? 1 + Math.floor(Math.random() * 100000) : 1, count: 3, spend })
  for (const t of takes) fs.writeFileSync(draftNote(t.file), JSON.stringify({ description: t.description, text: t.text }))
  return { candidates: takes.map((t, i) => ({ number: i + 1, file: t.file, seconds: t.duration })), sampleLine: takes[0]?.text || '' }
})
tool('keep_voice', "Keep one of design_voice's candidates as a saved voice, with a name. characterId gives it to that character straight away: their shots and spoken lines then use it. Cloning a real recording isn't done here: that is on the Voices page, where the person confirms they may use the voice.", {
  file: z.string().describe("The candidate's file, from design_voice"),
  name: z.string().min(1).max(60),
  characterId: z.string().optional().describe('From list_characters')
}, async ({ file, name, characterId }) => {
  const f = path.resolve(file)
  if (path.dirname(f) !== path.resolve(DRAFTS()) || !fs.existsSync(f)) throw new Error("That isn't one of design_voice's candidates. Design the voice first, then pass a candidate's file.")
  const who = characterId ? studio.characters().find((c) => c.id === characterId) : null
  if (characterId && !who) throw new Error(`No character ${characterId}. list_characters shows them.`)
  let note = {}
  try { note = JSON.parse(fs.readFileSync(draftNote(f), 'utf8')) } catch {}
  const v = await voices.create({ name, file: f, text: note.text || '', description: note.description || '', kind: 'designed' })
  if (who) studio.saveCharacter({ id: who.id, voiceId: v.id })
  const { seed, engine, ...kept } = v
  return { ...kept, givenTo: who ? who.name : null }
})
tool('remove_character_picture', "Take a picture out of a character's bible (picture id from get_character). Ask the person first.", { id: z.string(), pictureId: z.string() }, ({ id, pictureId }) => studio.removeCharacterPicture(id, pictureId))
tool('list_ready_characters', "IV Studio's ready-made characters (Tess, Theo…): who they are, their face picture's path, and whether they're added.", {}, () => catalog.list())
tool('install_ready_character', 'Add a ready-made character to the characters.', { id: z.string() }, async ({ id }) => (await catalog.install(id)).find((c) => c.id === id))
tool('delete_character', 'Remove a character. Ask the person first.', { id: z.string() }, ({ id }) => studio.deleteCharacter(id))
tool('list_voices', 'Every saved voice: id, name, kind (designed, clone, ready), its description, reference recording and the words in it, and which characters use it.', {}, async () => {
  const all = ipc ? await ipc('voices:list') : (await catalog.attachVoices().catch(() => {}), voices.list())
  const chars = studio.characters()
  return { items: all.map(({ seed, engine, ...v }) => ({ ...v, characters: chars.filter((c) => c.voiceId === v.id).map((c) => c.id) })) }
})
tool('list_lines', 'Lines spoken so far, newest first (optionally for one voice): text, how it was said, file and duration.', { voiceId: z.string().optional() }, ({ voiceId }) => ({ items: voices.lines(voiceId).map(({ seed, engine, ...l }) => l) }))
tool('delete_line', 'Delete a spoken line and its file.', { id: z.string() }, ({ id }) => voices.deleteLine(id))
tool('list_music', 'Every song made in IV Studio, newest first, with status, file (once finished), length, engine, style, lyrics, and remix (the song and strength it came from) for remixes.', {}, () => music.list())
tool('get_music', 'One song, brought up to date: status (queued, running, success, error), progress, and its file once finished.', { songId: z.string() }, ({ songId }) => music.get(songId))
tool('rename_music', 'Rename a song.', { songId: z.string(), name: z.string().min(1) }, ({ songId, name }) => music.rename(songId, name))
tool('delete_music', "Delete a song and its file in IV Studio's music folder. Ask the person first.", { songId: z.string() }, ({ songId }) => music.delete(songId))
tool('list_sounds', 'Every sound made in IV Studio, newest first: status, kind, description, length and its takes (files) once finished.', {}, async () => ({ items: await sounds.list() }))
tool('get_sound', 'One sound, brought up to date: status, progress, and its takes (files) once finished. A sound made for part of an edit lands on its audio track here once finished (place.landed is the clip id, place.track its track).', { soundId: z.string() }, async ({ soundId }) => (await landPlaced({ sounds, edits }, soundId)).sound)
tool('delete_sound', 'Delete a sound and its files (a sound still being made is stopped).', { soundId: z.string() }, ({ soundId }) => sounds.delete(soundId))
tool('last_frame', "Save the exact last frame of a video (a finished version's file from get_job, or any local video) as a picture in IV Studio's Library (Images). Returns the picture set; files[0] is the PNG. Use it as the opening frame of a new shot (make_shot with it as the only picture) or change it with make_image.", { file: z.string().describe('Absolute path to the video'), name: z.string().optional() }, ({ file, name }) => images.lastFrame({ file, name }))
tool('list_images', 'Every picture set made in IV Studio, newest first, with status, files (once finished), model and prompt.', {}, () => images.list())
tool('get_image', 'One picture set, brought up to date: status (queued, running, success, error), progress, and its files once finished.', { imageId: z.string() }, ({ imageId }) => images.get(imageId))
tool('cancel_image', "Stop a picture set that is still being made. Pictures the relay has already been given can't be called back: they are made and charged for all the same, and come in (say, when there are any, tells how many).", { imageId: z.string() }, ({ imageId }) => images.cancel(imageId))
tool('delete_image', "Delete a picture set and its files in IV Studio's images folder. Ask the person first.", { imageId: z.string() }, ({ imageId }) => images.delete(imageId))

// ---------- Shinobi: the agent-driven editor (OpenKatana engine) ----------
// Pictures a Shinobi tool made (preview frames, contact sheets), as small JPEGs for the agent to look at.
async function picturesOf(result, max = 4) {
  const paths = []
  const walk = (v) => {
    if (paths.length >= max) return
    if (typeof v === 'string' && /\.(png|jpe?g)$/i.test(v) && fs.existsSync(v)) paths.push(v)
    else if (Array.isArray(v)) v.forEach(walk)
    else if (v && typeof v === 'object') Object.values(v).forEach(walk)
  }
  walk(result)
  const out = []
  for (const p of paths) {
    const jpg = path.join(os.tmpdir(), `shinobi-${path.basename(p)}-${Date.now()}.jpg`)
    await new Promise((res) => spawn(edits.ffmpeg, ['-v', 'error', '-y', '-i', p, '-vf', 'scale=768:-2', '-q:v', '4', jpg], { windowsHide: true }).on('close', res))
    if (fs.existsSync(jpg)) out.push({ type: 'image', data: fs.readFileSync(jpg).toString('base64'), mimeType: 'image/jpeg' }), fs.rmSync(jpg, { force: true })
  }
  return out
}
// ---------- A website made into a film ----------
const ownSizzles = new Sizzles({ dataDir: DATA, studio, images, music, voices, edits, reels, shinobi, browser: () => shinobi.browser() })
const sizzles = through('sizzle', ownSizzles, { ...same('create', 'savePlan', 'approve'), refresh: 'get', makeAssets: 'make', firstCut: 'cut', remove: 'delete' })
const sizzleSaid = (s) => {
  const v = s.scenes ? s : ownSizzles.view(s) // the app answers with the view itself
  return { id: v.id, name: v.name, url: v.url, format: v.format, status: v.status, plan: v.plan, scenes: v.scenes.map(({ piece, said, ...x }) => ({ ...x, status: piece?.status, error: piece?.error, file: piece?.file, voiceStatus: said?.status })), music: v.music && { caption: v.music.caption, status: v.music.piece?.status }, captures: v.captures, editId: v.editId, site: { title: v.site.title, description: v.site.description, headings: v.site.headings, ctas: v.site.ctas, paragraphs: v.site.paragraphs, colors: v.site.colors } }
}
tool('sizzle_capture', "A website made into a promo film, step 1: opens the address and saves its real screens, logo, pictures, words and colours. Free, about a minute. Then write the storyboard (save_sizzle_plan).", { url: z.string(), name: z.string().optional(), format: z.enum(Object.keys(SIZZLE_FORMATS)).default('16:9') }, async (a) => sizzleSaid(await sizzles.create(a)))
server.registerTool('view_sizzle_capture', { description: 'One capture of a website film (hero, screen-3, mobile, image-2…) as a picture to look at.', inputSchema: { sizzleId: z.string(), name: z.string() } }, async ({ sizzleId, name }) => {
  try {
    const file = sizzles.capture(sizzles.get(sizzleId), name)
    if (!file) throw new Error(`No capture ${name}.`)
    return { content: [...(await picturesOf([file])), { type: 'text', text: JSON.stringify({ name, file }) }] }
  } catch (err) {
    return fail(err)
  }
})
tool('list_sizzles', 'Website films, newest first, and how far along each is.', {}, () => ({ items: sizzles.list() }))
tool('get_sizzle', 'A website film brought up to date: the capture, the storyboard and each piece.', { sizzleId: z.string() }, async ({ sizzleId }) => sizzleSaid(await sizzles.refresh(sizzleId)))
tool('save_sizzle_plan', "Step 2: the storyboard, scenes in order. kind: screen (one of its captures), h3 (a filmed shot, 4-15 s, from prompt), image (a picture from prompt), title (words on screen). text and voice (a spoken line) are optional on any scene; both only say what the website itself says. The logo, the button's words and the address are added at the end by itself. Saving asks for the person's OK again.", {
  sizzleId: z.string(),
  scenes: z.array(z.object({ id: z.string().optional(), kind: z.enum(SCENE_KINDS), seconds: z.number(), prompt: z.string().optional(), capture: z.string().optional(), text: z.string().optional(), voice: z.string().optional() })).min(2),
  music: z.string().describe('The music in a sentence, instrumental'),
  voiceId: z.string().nullable().optional().describe('Who speaks (list_voices), when a scene has voice')
}, async ({ sizzleId, scenes, music: caption, voiceId }) => sizzleSaid(await sizzles.savePlan(sizzleId, { scenes, music: { caption }, voiceId })))
tool('approve_sizzle_plan', 'Record that the person approved the storyboard. Only after they said yes to it.', { sizzleId: z.string() }, async ({ sizzleId }) => sizzleSaid(await sizzles.approve(sizzleId)))
paid('make_sizzle_assets', 'Step 3: makes everything the approved storyboard needs: filmed shots, pictures, music and spoken lines. Poll get_sizzle until status is ready.', { sizzleId: z.string(), model: z.string().optional().describe('A picture model from list_image_models') }, async ({ sizzleId, model }) => {
  const { todo } = sizzles.view(sizzles.get(sizzleId))
  const f = todo.images ? (await pictureModel(model, false)).f : null
  const tools = await relayTools({ fresh: true })
  const film = todo.shots.length ? filmPoints(tools, todo.shots, '720p') : 0
  const sounds = todo.voices + (todo.music ? 1 : 0)
  const what = [todo.shots.length && `${todo.shots.length} 个镜头`, todo.images && `${todo.images} 张画面`, todo.music && '1 段配乐', todo.voices && `${todo.voices} 句旁白`].filter(Boolean).join('、')
  // one part without a price and the whole card says "at the relay's price": a sum that leaves it out would read too low
  const pe = todo.images ? picturePoints(f) : 0
  const pics = todo.images ? (pe > 0 ? pe * todo.images : NaN) : 0
  const snd = sounds ? (tools.audio?.points > 0 ? sounds * tools.audio.points : NaN) : 0
  return cost(`制作宣传片的 ${what || '素材'}`, [film, pics, snd].every((x) => Number.isFinite(x)) ? film + pics + snd : null)
}, async ({ sizzleId, model }, spend) => {
  const { todo } = sizzles.view(sizzles.get(sizzleId))
  return sizzleSaid(await sizzles.makeAssets(sizzleId, { model: todo.images ? (await pictureModel(model, false)).id : null, spend }))
})
tool('sizzle_first_cut', 'Step 4: cuts the film from its pieces on the beat of the music and saves it as an edit (editId; export_edit renders it).', { sizzleId: z.string() }, async ({ sizzleId }) => sizzleSaid(await sizzles.firstCut(sizzleId)))
tool('delete_sizzle', 'Delete a website film and its capture. Its edit, song and shots stay.', { sizzleId: z.string() }, async ({ sizzleId }) => ({ deleted: await sizzles.remove(sizzleId) }))

tool('shinobi_status', "Is Shinobi (IV Studio's agent-driven editor) set up here, which browser it renders with, and its projects folder.", {}, () => ({ ...shinobi.status(), projects: shinobi.status().installed ? shinobi.projects() : [] }))
tool('shinobi_setup', "Install Shinobi's engine into IV Studio's folder (about 440 MB, under a minute). Ask the person first.", {}, () => shinobi.install())
tool('shinobi_tools', 'Every Shinobi tool with its parameters: media inspection, timeline authoring, beat analysis, captions, effects, 3D, rendering and review. Call them with the shinobi tool. Start with read_guide (agent, timeline, effects).', {}, () => shinobi.tools())
server.registerTool('shinobi', {
  description: "Call one Shinobi tool (see shinobi_tools) with its arguments. get_render waits up to 25 seconds while a render is still running, so call it again until it is done. Projects live in IV Studio's Shinobi workspace and show on the Shinobi page. Typical flow: create_project, import_media (any IV Studio render path or file), preview_source, save_timeline (with the revision from get_project), preview_timeline, start_render, get_render. Preview pictures come back as images. Never call paid or hosted model tools without the person's OK.",
  inputSchema: { tool: z.string(), arguments: z.record(z.any()).default({}) }
}, async ({ tool: name, arguments: args }) => {
  try {
    let result = await shinobi.call(name, args)
    // in the chat a render that is still running is waited for (up to 25 s a call), like get_job: asking again at
    // once would only use up the assistant's steps
    for (const until = Date.now() + 25000; AGENT_CHAT && name === 'get_render' && result?.state === 'running' && Date.now() < until; ) {
      await new Promise((r) => setTimeout(r, 2500))
      result = await shinobi.call(name, args)
    }
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }, ...(await picturesOf(result))] }
  } catch (err) {
    return fail(err)
  }
})
tool('shinobi_project', "A Shinobi project as IV Studio sees it: media with file paths, the saved edit's length and shape, renders with their video files, and the person's brief.", { projectId: z.string() }, ({ projectId }) => {
  const p = shinobi.project(projectId)
  const brief = path.join(p.dir, 'iv-brief.md')
  return { ...p, brief: fs.existsSync(brief) ? fs.readFileSync(brief, 'utf8') : '' }
})

// ---------- recipes and the activity log ----------
tool('save_recipe', "Save something that worked as a recipe: a button on IV Studio's Dashboard that asks the chat for it again with one click. Only when the person asks (\"save this as a recipe\"). name: the button's few words. instruction: the request in full, as the person would type it, written so it works on its own another day: say \"my latest finished shot\" or \"the open edit\", never ids, and include the settings that made it work (length, shape, style, speed). The same name replaces an older recipe.", {
  name: z.string().min(1).max(60),
  instruction: z.string().min(10).max(2000),
  note: z.string().max(200).optional().describe('One line under the button: what it makes')
}, (args) => saveRecipe(BASE, args))
tool('list_recipes', 'The recipes on the Dashboard: name, instruction, note.', {}, () => ({ items: listRecipes(BASE) }))
tool('delete_recipe', 'Remove a recipe from the Dashboard. Ask the person first.', { id: z.string() }, ({ id }) => removeRecipe(BASE, id))
tool('list_activity', "What agents have done in IV Studio: every step that changed something, spent money or failed, newest first, from the chat inside IV Studio, Dashboard ideas and outside agents (Claude Desktop, Codex, Claude Code, Hermes). Each has who did it, the step, what it was about, the ids it touched (jobId, projectId, editId…), whether it worked and any spend. Looking things up isn't logged. Use it to answer \"what did you do\" or \"what changed\".", { days: z.number().int().min(1).max(30).default(2), who: z.enum(['chat', 'idea', 'outside']).optional().describe('Only the chat, Dashboard ideas, or outside agents'), problems: z.boolean().default(false).describe('Only failed steps'), limit: z.number().int().min(1).max(300).default(60) }, ({ days, who: kind, problems, limit }) => ({ items: readActivity(DATA, { days, who: kind || null, problems, limit }) }))

// Whoever started this server is gone: an export that is still encoding goes with it, not on by itself with nobody to
// hand the file to (the half-made file is removed, edits.js export).
const stopExports = () => {
  for (const p of edits.exports.values()) p.kill('SIGKILL') // at once: ffmpeg takes its time over a polite request
}
process.stdin.on('end', stopExports)
process.stdin.on('close', stopExports)
for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP'])
  process.on(sig, () => {
    const busy = edits.exports.size > 0
    stopExports()
    setTimeout(() => process.exit(0), busy ? 400 : 0)
  })

server.connect(new StdioServerTransport()).catch((err) => {
  console.error('IV Studio MCP server failed to start:', err)
  process.exit(1)
})
