// Where IV Studio keeps its data and finds its bundled resources, for both the app and the MCP server.
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'

// Where the data folder is, in this order:
//   env       IV_STUDIO_DATA names it (tests, and anyone who wants to set it by hand)
//   portable  a folder called "data" sits next to IV Studio.exe (the portable zip ships with one)
//   moved     the person moved it in Settings → Data folder; the default folder keeps a small pointer to it
//   default   %APPDATA%\IV Studio (Windows), ~/Library/Application Support/IV Studio (Mac), ~/.config/IV Studio
// The default folder is also where Electron keeps the window's own files, so the pointer lives there.
// `missing` is set when the pointer names a folder that isn't there (a drive that isn't plugged in).
export const POINTER_FILE = 'data-folder.json'
export const PORTABLE_FOLDER = 'data'
// Only IV Studio's own binary counts for portable, so a dev copy (electron.exe) or a Node run never does.
const OWN_EXE = /^(IV Studio|iv-studio)(\.exe)?$/i
const isDir = (p) => {
  try {
    return fs.statSync(p).isDirectory()
  } catch {
    return false
  }
}

export function defaultDataDir({ env = process.env, platform = process.platform } = {}) {
  // a Mac keeps app data in ~/Library/Application Support (where Electron keeps the window's own)
  if (platform === 'darwin') return path.join(env.HOME || '.', 'Library', 'Application Support', 'IV Studio')
  const base = env.APPDATA || path.join(env.HOME || '.', '.config')
  return path.join(base, 'IV Studio')
}

export function portableDataDir({ execPath = process.execPath } = {}) {
  if (!execPath || !OWN_EXE.test(path.basename(execPath))) return null
  const dir = path.join(path.dirname(execPath), PORTABLE_FOLDER)
  return isDir(dir) ? dir : null
}

export function readPointer(defaultDir) {
  try {
    const p = JSON.parse(fs.readFileSync(path.join(defaultDir, POINTER_FILE), 'utf8'))
    return p && typeof p.dir === 'string' && path.isAbsolute(p.dir) ? p : null
  } catch {
    return null
  }
}

export function dataLocation({ env = process.env, execPath = process.execPath, platform = process.platform } = {}) {
  const defaultDir = defaultDataDir({ env, platform })
  if (env.IV_STUDIO_DATA) return { dir: env.IV_STUDIO_DATA, source: 'env', defaultDir }
  const portable = portableDataDir({ execPath })
  if (portable) return { dir: portable, source: 'portable', defaultDir }
  const pointer = readPointer(defaultDir)
  if (pointer) return { dir: pointer.dir, source: 'moved', defaultDir, pointer, missing: !isDir(pointer.dir) }
  return { dir: defaultDir, source: 'default', defaultDir }
}

export function dataDir(opts) {
  return dataLocation(opts).dir
}

// Packaged: <install>/resources/resources. Dev and the built MCP script: the repo's resources folder.
export function resourcesDir(hint) {
  // Built code sits in out/main or, when shared between entries, out/main/chunks.
  const candidates = [hint, process.resourcesPath && path.join(process.resourcesPath, 'resources'), path.resolve(__dirname, '../../resources'), path.resolve(__dirname, '../../../resources'), path.resolve('resources')]
  for (const c of candidates) if (c && fs.existsSync(path.join(c, 'characters', 'catalog.json'))) return c
  throw new Error('IV Studio resources not found')
}

// The settings. A key missing here is dropped on save.
// falKey: the engine's own pass to the relay bridge, stored encrypted by the app (Electron safeStorage); it's never sent
// to the window. textModel and textVision: the relay's text model that writes, and whether it sees pictures; the
// server puts them here from the site's settings. chatModel: the chat's own text model ('' = textModel).
// incognito: the app works in its private set of everything made (see incognitoDir); switched by a restart.
// incognitoTicket: the one-use pass the Incognito switch leaves for its own restart (startIncognito).
// incognitoHide, incognitoPin, incognitoPinTries, incognitoHello, incognitoHotkey, incognitoPanic, incognitoIdle,
// incognitoIdleDo, incognitoOpen: the Incognito guard (hiding from screen capture, the lock, the panic key, leaving
// when idle); what each means is in incognitoguard.js GUARD_DEFAULTS. The PIN is kept only as a salted hash.
// incognitoCleanExports strips prompts and settings from files leaving Incognito (on), and cleanExportsEverywhere does
// it in the normal space too (off); incognitoAutoDelete: 0 (off), 1, 7 or 30 days (cleanexport.js, incogshred.js).
const DEFAULT_SETTINGS = {
  window: null, chatWindow: null, falKey: null, textModel: '', textVision: false, textRoom: 0, chatModel: '',
  videosFolder: '', describeOnline: false, usage: null, agentName: '', userName: '',
  highContrast: false, textSize: 'normal', uiSize: 'auto', reduceMotion: false, focusRings: false, underlineLinks: false,
  accent: 'red', topBar: null, renderPopup: true, readyFx: 'full', quietHours: null,
  incognito: false, incognitoTicket: null, incognitoHide: true, incognitoPin: null, incognitoPinTries: null, incognitoHello: false,
  incognitoHotkey: 'Ctrl+Alt+H', incognitoPanic: 'hide', incognitoIdle: 0, incognitoIdleDo: 'leave', incognitoOpen: null,
  incognitoCleanExports: true, cleanExportsEverywhere: false, incognitoAutoDelete: 0
}
const known = (o) => Object.fromEntries(Object.entries(o || {}).filter(([k]) => k in DEFAULT_SETTINGS))

// ---------- Incognito ----------
// A second, private set of everything made (projects and their renders, sequences, edits, songs, voices and
// lines, characters, Shinobi films, media) in <data>/incognito. Nothing made there shows in the normal app, and nothing
// normal is made there. Settings and keys stay in <data>, and the big shared tools are linked in rather than copied.
const SHARED_DIRS = [path.join('shinobi', 'venv'), path.join('shinobi', 'models')]
const SHARED_FILES = [path.join('shinobi', 'installed.json')]

// The folder the app and the MCP server keep what they make in: <data>, or <data>/incognito.
export function contentDir(base = dataDir()) {
  return readSettings(base).incognito ? incognitoDir(base) : base
}

// IV Studio always opens in the normal space. Incognito starts only from the switch inside the running app:
// the switch saves a one-use ticket and restarts with --iv-incognito=<ticket>, and only that restart, within
// a couple of minutes, opens in Incognito. Opening IV Studio any other way (a shortcut, after a crash, an
// update, a copy of that command line later) opens it normally and turns Incognito off in the settings, so
// the MCP server follows. Returns whether this run is in Incognito.
export const INCOGNITO_ARG = '--iv-incognito='
export const INCOGNITO_TICKET_MS = 2 * 60 * 1000
export function newIncognitoTicket(now = Date.now()) {
  return { id: crypto.randomBytes(16).toString('hex'), at: now }
}
export function incognitoArgs(argv, ticket) {
  const rest = (argv || []).filter((a) => !String(a).startsWith(INCOGNITO_ARG))
  return ticket ? [...rest, INCOGNITO_ARG + ticket.id] : rest
}
export function startIncognito(base, argv, { now = Date.now(), write = true } = {}) {
  const s = readSettings(base)
  const given = (argv || []).map(String).find((a) => a.startsWith(INCOGNITO_ARG))
  const t = s.incognitoTicket
  const on = !!(s.incognito && given && t && typeof t.id === 'string' && t.id.length >= 16 && given.slice(INCOGNITO_ARG.length) === t.id && now >= t.at - 5000 && now - t.at <= INCOGNITO_TICKET_MS)
  if (write && (s.incognito !== on || t)) {
    try {
      writeSettings({ incognito: on, incognitoTicket: null }, base)
    } catch {}
  }
  return on
}

export function incognitoDir(base = dataDir()) {
  const dir = path.join(base, 'incognito')
  fs.mkdirSync(path.join(dir, 'shinobi'), { recursive: true })
  for (const rel of SHARED_DIRS) {
    const link = path.join(dir, rel)
    if (fs.existsSync(link)) continue
    fs.mkdirSync(path.join(base, rel), { recursive: true })
    fs.symlinkSync(path.join(base, rel), link, 'junction') // a junction needs no admin rights on Windows
  }
  for (const rel of SHARED_FILES) {
    const from = path.join(base, rel)
    if (fs.existsSync(from) && !fs.existsSync(path.join(dir, rel))) fs.copyFileSync(from, path.join(dir, rel))
  }
  // One way only: the normal characters and saved voices are there in Incognito too. Ones made in
  // Incognito never come back.
  try {
    const mine = JSON.parse(fs.readFileSync(path.join(base, 'characters.json'), 'utf8'))
    const file = path.join(dir, 'characters.json')
    const theirs = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : []
    const have = new Set(theirs.map((c) => c.id))
    const merged = [...theirs, ...mine.filter((c) => !have.has(c.id))]
    if (merged.length !== theirs.length) fs.writeFileSync(file, JSON.stringify(merged, null, 2))
  } catch {}
  const voices = path.join(base, 'voices')
  if (fs.existsSync(voices))
    for (const id of fs.readdirSync(voices)) {
      const to = path.join(dir, 'voices', id)
      if (id !== 'lines' && fs.statSync(path.join(voices, id)).isDirectory() && !fs.existsSync(to)) fs.cpSync(path.join(voices, id), to, { recursive: true })
    }
  return dir
}

// Where finished videos go (edit and film exports): Settings → Folders → Finished videos,
// else Videos\IV Studio. Incognito keeps its own inside its data folder.
export function videosFolderOf(settings, { incognito = false, dataDir: data = '', videos = path.join(os.homedir(), 'Videos') } = {}) {
  if (incognito) return path.join(data, 'videos')
  const v = String(settings?.videosFolder || '').trim()
  return v && path.isAbsolute(v) ? v : path.join(videos, 'IV Studio')
}

export function readSettings(dir = dataDir()) {
  try {
    return { ...DEFAULT_SETTINGS, ...known(JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'))) }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export function writeSettings(patch, dir = dataDir()) {
  const next = { ...readSettings(dir), ...known(patch) }
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify(next, null, 2))
  return next
}
