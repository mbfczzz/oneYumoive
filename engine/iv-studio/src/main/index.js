import { CreateMemory } from '../service/createmem'
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, powerSaveBlocker, protocol, safeStorage, screen, shell } from 'electron'
import { attachContextMenu } from './contextmenu'
import { Posters } from '../service/posters.js'
import fs from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import { writeImagePrompt } from '../service/imagewriter'
import { guessCard } from '../service/refguess'
import { dataLocation, incognitoArgs, incognitoDir, newIncognitoTicket, readSettings, startIncognito, resourcesDir, videosFolderOf, writeSettings } from '../service/paths'
import { cleanTopBar } from '../renderer/src/topbar'
// the Incognito guard: hidden from screen capture, the lock, the panic key, leaving when idle (incognitoguard.js)
import { createGuard } from './incognitoguard'
import { GUARD_KEYS, publicGuard } from '../service/incognitoguard'
import { ACTIVITY_FOLDER, markUndone, pruneActivity, readActivity } from '../service/activity'
import { setupChat } from './chat'
import { setupMates } from './mate'
import { ATTACH_EXTENSIONS, undoEditChange } from '../service/agentchat'
import { Edits, FORMATS, LOUDNESS, titleFont } from '../service/edits'
import { EditGen } from '../service/editgen'
import { relayTools } from '../service/relaytools'
import { frameOf } from '../service/covers.js'
import { Productions } from '../service/productions'
import { Reels } from '../service/reel'
import { MusicVideos } from '../service/musicvideo'
import { TEXT_SIZES, UI_SIZES, zoomFor } from '../service/uisize'
import { Keyframes } from '../service/keyframes'
import { AnimalCams } from '../service/animalcam'
import { FrameRepair } from '../service/framerepair'

import { DEFAULT_TRACKS } from '../service/timeline'
import { captureSite } from '../service/sitecapture'
import { incognitoData } from './incognitodata'
import { MediaTools } from '../service/media'
import ffmpegStatic from 'ffmpeg-ffprobe-static'
import { askWriter, setWriterSource, writerChat, writerNow } from '../service/writer'
import { loadSlate, lookbook, promptVariants } from '../service/filmcraft'
import { Studio, jobInFlight } from '../service/studio'
import { cleanStretchFile, Ranker } from '../service/ranking'
import { exportInterchange } from '../service/interchange'
import { EXT as PROJECT_EXT, estimatePack, openProjectFile, pack as packProject } from '../service/projectfile'
import { Turnarounds } from '../service/turnaround'
import { Describer } from '../service/describe'
import { Reviewer } from '../service/review'
import { Previs } from '../service/previs'
import { Shinobi } from '../service/shinobi'
import { CharacterCatalog } from '../service/characters'
import { Sequences } from '../service/sequence'
import { Reader } from '../service/reader'
import { Rebuilds } from '../service/rebuild'
import { Sizzles } from '../service/sizzle'
import { Batches, batchReport, batchState, follow } from '../service/batches'
import { makeDailies } from '../service/dailies'
import { Voices } from '../service/voices'
import { MUSIC_KEYS, monoDecoder, Music, MUSIC_DEFAULTS, MUSIC_ENGINES, REMIX } from '../service/music'
import { SOUND_ENGINE, SOUND_KINDS, SOUND_LIMITS, Sounds } from '../service/sounds'
import { STRETCH, STRETCH_KIND_WORDS, checkStretch, landPlaced, placeSound, promptForMedia, soundForStretch, soundWordsFromPrompt } from '../service/soundhere'
import { Images } from '../service/images'
import { lineFacts, pictureFacts, songFacts, soundFacts } from '../service/libraryfacts'
import { listRecipes, removeRecipe } from '../service/recipes'
import { Queue } from '../service/queue'
import { OPEN as QUEUE_OPEN } from '../service/queuemath'
import { bulkDeleter, trashTo } from '../service/bulkdelete'
import { Space } from '../service/space'
import { makeReport, reportFileName } from '../service/report'

// Where the data folder is (paths.js): IV_STUDIO_DATA, a "data" folder beside IV Studio.exe (the portable zip),
// the folder it was moved to in Settings, or the default. A portable copy keeps the window's own files there too,
// so it leaves nothing behind in %APPDATA%.
const LOCATION = dataLocation()
const PORTABLE = LOCATION.source === 'portable'
if (process.env.IV_STUDIO_USER_DATA) app.setPath('userData', process.env.IV_STUDIO_USER_DATA)
else if (PORTABLE) app.setPath('userData', path.join(LOCATION.dir, 'browser'))
if (!app.requestSingleInstanceLock()) {
  console.error('IV Studio is already running; this copy quits.')
  app.quit()
}
// The window plays local media through ivfile://local/?p=<path> (seekable, any media file in the data folder); a small
// still of a video through ivfile://poster/?p=<path> (posters.js).
protocol.registerSchemesAsPrivileged([
  { scheme: 'ivfile', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, corsEnabled: true } }
])
const MEDIA_FILE = /\.(mp4|mov|webm|mkv|m4v|wav|mp3|m4a|flac|ogg|aac|png|jpe?g|webp|bmp)$/i
const MIME = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska', wav: 'audio/wav', mp3: 'audio/mpeg', m4a: 'audio/mp4', flac: 'audio/flac', ogg: 'audio/ogg', aac: 'audio/aac', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', bmp: 'image/bmp' }
function serveFile(req) {
  const file = new URL(req.url).searchParams.get('p')
  if (!file || !MEDIA_FILE.test(file) || !fs.existsSync(file)) return new Response('Not found', { status: 404 })
  const size = fs.statSync(file).size
  const type = MIME[file.split('.').pop().toLowerCase()] || 'application/octet-stream'
  // The window's page is another origin; it reads files with fetch() too (the media editor's waveform).
  const cors = { 'Access-Control-Allow-Origin': '*' }
  const range = /bytes=(\d*)-(\d*)/.exec(req.headers.get('range') || '')
  if (!range) return new Response(Readable.toWeb(fs.createReadStream(file)), { headers: { ...cors, 'Content-Type': type, 'Content-Length': String(size), 'Accept-Ranges': 'bytes' } })
  const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]))
  const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1
  return new Response(Readable.toWeb(fs.createReadStream(file, { start, end })), {
    status: 206,
    headers: { ...cors, 'Content-Type': type, 'Content-Length': String(end - start + 1), 'Content-Range': `bytes ${start}-${end}/${size}`, 'Accept-Ranges': 'bytes' }
  })
}

const BG = '#100c0e'
// A copy started with its own user data (testing beside the installed app) says so everywhere.
const TEST_COPY = !!process.env.IV_STUDIO_USER_DATA
// Settings and keys live in BASE. Everything made lives in DATA: BASE itself, or BASE\incognito while
// Incognito is on (see incognitoDir). The switch takes a restart, so one run never mixes the two.
// IV Studio always opens in the normal space: only the switch's own restart, carrying its one-use ticket, opens
// in Incognito (startIncognito), so nobody opening the app sees what was made in private.
// A moved data folder that isn't there (its drive unplugged) is asked about first thing (below); until then
// this run reads the default folder and writes nothing.
const BASE = LOCATION.missing ? LOCATION.defaultDir : LOCATION.dir
// everything written goes to the relay's text model picked in the site's settings (writer.js)
setWriterSource(() => readSettings(BASE))
const INCOGNITO = startIncognito(BASE, process.argv, { write: !LOCATION.missing })
const DATA = INCOGNITO ? incognitoDir(BASE) : BASE
// Downloads and exports: Videos\IV Studio, or a folder inside the Incognito data
const videosDir = () => videosFolderOf(readSettings(BASE), { incognito: INCOGNITO, dataDir: DATA, videos: app.getPath('videos') })
let win = null
let studio = null
let guard = null // the Incognito guard (incognitoguard.js), made just before the main window
// Settings → Incognito: clean exports, Shred and auto-delete (incognitodata.js)
let incogData = null
let busyNow = () => []
// Settings → Accessibility → Text size and Interface size: the whole window scales, like browser zoom (uisize.js)
let refitZoom = () => {}
let turnarounds = null // turnaround sheets (turnaround.js)
let describer = null // Library search by what's in a file (describe.js)
let catalog = null
let voices = null
let music = null
let sounds = null
let images = null
const pending = new Set() // job ids the window is waiting on
let ranker = null // ranks finished previews (ranking.js), set up with the services it reads
let reviewer = null // reviews a take against its brief (review.js)

function send(channel, payload) {
  // a locked Incognito window hears nothing but the guard's own events
  if (guard?.sendBlocked(channel)) return
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload)
  // the chat popped out into its own window (openChatWindow) hears everything too; it only listens for the chat's
  if (chatWin && !chatWin.isDestroyed()) chatWin.webContents.send(channel, payload)
}

// ---------- the chat in its own window ----------
// The same renderer, opened at #chat, shows only the chat (ChatWindow.jsx). The chat itself lives here in the main
// process, so both windows show the same conversation. The main window keeps telling this process what page and
// selection it's on (chat:setContext), which a message from the popped-out window is sent with.
let chatWin = null
let chatContext = null
// set by Put back in the app: once the chat's window has really closed, the main window opens its panel
let dockAfterClose = false
function openChatWindow() {
  if (chatWin && !chatWin.isDestroyed()) {
    chatWin.show()
    chatWin.focus()
    return
  }
  const b = readSettings(BASE).chatWindow || {}
  chatWin = new BrowserWindow({
    width: b.width || 460,
    height: b.height || 780,
    ...(Number.isFinite(b.x) && Number.isFinite(b.y) ? { x: b.x, y: b.y } : {}),
    minWidth: 360,
    minHeight: 480,
    show: false,
    backgroundColor: BG,
    title: 'IV Studio · Chat',
    icon: path.join(resourcesDir(path.join(app.getAppPath(), 'resources')), 'icon.png'),
    titleBarStyle: 'hidden',
    ...(process.platform === 'darwin' ? { trafficLightPosition: { x: 14, y: 13 } } : { titleBarOverlay: { color: BG, symbolColor: '#f1ede5', height: 39 } }),
    webPreferences: { preload: path.join(__dirname, '../preload/index.js'), contextIsolation: true, sandbox: true, nodeIntegration: false }
  })
  attachContextMenu(chatWin.webContents, { Menu, clipboard, shell })
  // put it back exactly where it was: setBounds mirrors the getBounds saved on close (the constructor's size reads
  // the frame differently on Windows, so the window crept a little each time), and only on a screen that's still there
  if (Number.isFinite(b.x) && Number.isFinite(b.y) && b.width && b.height) {
    const area = screen.getDisplayMatching(b).workArea
    const visible = b.x < area.x + area.width - 80 && b.x + b.width > area.x + 80 && b.y >= area.y - 10 && b.y < area.y + area.height - 80
    if (visible) chatWin.setBounds(b)
  }
  chatWin.webContents.on('will-navigate', (e, url) => {
    if (url !== chatWin.webContents.getURL()) e.preventDefault()
  })
  chatWin.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  chatWin.once('ready-to-show', () => chatWin?.show())
  chatWin.on('close', () => {
    try {
      writeSettings({ chatWindow: chatWin.getBounds() }, BASE)
    } catch {}
  })
  chatWin.on('closed', () => {
    chatWin = null
    send('chat:popped', false)
    if (dockAfterClose && win && !win.isDestroyed()) {
      win.webContents.send('chat:docked', true)
      win.show()
      win.focus()
    }
    dockAfterClose = false
  })
  if (process.env.ELECTRON_RENDERER_URL) chatWin.loadURL(`${process.env.ELECTRON_RENDERER_URL}#chat`)
  else chatWin.loadFile(path.join(__dirname, '../renderer/index.html'), { hash: 'chat' })
  send('chat:popped', true)
}

// Secrets at rest (the relay's key) are encrypted with Windows' per-user key.
const seal = (text) => (text ? safeStorage.encryptString(text).toString('base64') : null)
const unseal = (enc) => {
  if (!enc) return null
  try {
    return safeStorage.decryptString(Buffer.from(enc, 'base64'))
  } catch {
    return null
  }
}

function makeStudio() {
  studio = new Studio({ dataDir: DATA, resourcesDir: resourcesDir(path.join(app.getAppPath(), 'resources')) })
  // The stored pass is the one the site gave on its last start; after the site restarts, the new one only arrives with its first sync.
  // Work picked up right after a restart must not ask with the old pass (the site answers 401 and a paid result is written off as failed),
  // so whenever a pass is stored (the relay is on), use the one this process was started with.
  studio.falKey = () => { const k = unseal(readSettings(BASE).falKey); return k && process.env.YY_ENGINE_TOKEN ? process.env.YY_ENGINE_TOKEN : k }
}

// Refresh every job the window is watching and push the new state; finished jobs stop being watched.
let pumping = false
async function pump() {
  if (pumping) return
  pumping = true
  try {
    for (const id of [...pending]) {
      try {
        let before = null
        try {
          before = studio.getJob(id).status
        } catch {}
        const job = await studio.refreshJob(id)
        send('jobs:update', job)
        if (['success', 'error', 'cancelled'].includes(job.status)) pending.delete(id)
        // finished previews are ranked in the background (ranking.js); the window hears when it's done
        if (job.kind === 'previews' && job.status === 'success' && !job.ranking && ranker) ranker.rank(id).then((r) => r && send('jobs:update', studio.publicJob(studio.getJob(id))), () => {})
      } catch (err) {
        // its job file is gone (the shot or picture set was deleted): the window takes it off the Renders list
        // (GitHub #63) and it stops being asked about
        const gone = /^No job /.test(err.message)
        send('jobs:update', { id, status: gone ? 'gone' : 'unknown', note: err.message })
        if (gone) pending.delete(id)
      }
    }
  } finally {
    pumping = false
  }
}
setInterval(pump, 4000)
const resume = () => {
  if (!studio) return void setTimeout(resume, 2000)
  let names = []
  try { names = fs.readdirSync(path.join(studio.dataDir, 'jobs')).filter((n) => n.endsWith('.json')) } catch {}
  for (const n of names) try {
    const file = path.join(studio.dataDir, 'jobs', n)
    if (Date.now() - fs.statSync(file).mtimeMs > 3 * 864e5) continue
    const j = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (['queued', 'running'].includes(j.status) && j.plan?.takes?.some((t) => t.requestId || t.order)) pending.add(j.id)
  } catch {}
}
setTimeout(resume, 5000)


function savedBounds() {
  const b = readSettings(BASE).window
  if (!b) return { width: 1380, height: 900 }
  const visible = screen.getAllDisplays().some((d) => b.x < d.workArea.x + d.workArea.width - 100 && b.x + b.width > d.workArea.x + 100)
  return visible ? b : { width: b.width, height: b.height }
}

function createWindow() {
  win = new BrowserWindow({
    ...savedBounds(),
    minWidth: 1100,
    minHeight: 720,
    show: false,
    backgroundColor: BG,
    title: TEST_COPY ? 'IV Studio (TEST COPY)' : 'IV Studio',
    icon: path.join(resourcesDir(path.join(app.getAppPath(), 'resources')), 'icon.png'),
    titleBarStyle: 'hidden',
    // Windows and Linux draw their window buttons on the right over the bar; a Mac its traffic lights on the
    // left, centred in the 40 px bar (the bar leaves room for them)
    ...(process.platform === 'darwin' ? { trafficLightPosition: { x: 14, y: 13 } } : { titleBarOverlay: { color: BG, symbolColor: '#f1ede5', height: 39 } }),
    webPreferences: { preload: path.join(__dirname, '../preload/index.js'), contextIsolation: true, sandbox: true, nodeIntegration: false }
  })
  // right-click: Cut, Copy, Paste and the rest, as in any other program (contextmenu.js)
  attachContextMenu(win.webContents, { Menu, clipboard, shell })
  win.webContents.on('will-navigate', (e, url) => {
    if (url !== win.webContents.getURL()) e.preventDefault()
  })
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  win.once('ready-to-show', () => win.show())
  // A window whose page crashed, or whose graphics process did (seen as a blank window on a low-end PC), loads
  // itself again instead of staying blank; at most once in 30 s, so a crash that repeats doesn't loop. Each one is
  // noted in logs\window.log in the data folder.
  let reloadedAt = 0
  const note = (line) => {
    try {
      fs.mkdirSync(path.join(BASE, 'logs'), { recursive: true })
      fs.appendFileSync(path.join(BASE, 'logs', 'window.log'), `${new Date().toISOString()} ${line}\n`)
    } catch {}
  }
  const recover = (why) => {
    note(why)
    if (!win || win.isDestroyed() || Date.now() - reloadedAt < 30000) return
    reloadedAt = Date.now()
    setTimeout(() => win && !win.isDestroyed() && win.webContents.reload(), 600)
  }
  win.webContents.on('render-process-gone', (_e, d) => d.reason !== 'clean-exit' && recover(`page gone: ${d.reason} (exit ${d.exitCode}); reloading`))
  win.webContents.on('unresponsive', () => note('page not responding'))
  win.webContents.on('responsive', () => note('page responding again'))
  if (!createWindow.watching) {
    createWindow.watching = true
    app.on('child-process-gone', (_e, d) => d.type === 'GPU' && d.reason !== 'clean-exit' && recover(`graphics process gone: ${d.reason} (exit ${d.exitCode}); reloading`))
  }
  // A bigger window gets a bigger interface, so a full-screen window on a large monitor isn't a small laptop-sized
  // layout in one corner; Settings → Accessibility → Interface size can hold it at 100% or make it smaller instead
  // (GitHub #115, ultrawide screens), and Text size scales on top (uisize.js zoomFor).
  let zoomTimer = null
  const fitZoom = () => {
    if (!win || win.isDestroyed()) return
    const [w, h] = win.getContentSize()
    const { textSize, uiSize } = readSettings(BASE)
    const z = zoomFor({ w, h, textSize, uiSize })
    if (Math.abs(win.webContents.getZoomFactor() - z) < 0.01) return
    win.webContents.setZoomFactor(z)
    // the window buttons are drawn by the system over the 40 px bar: keep them the bar's (scaled) height less its
    // 1 px bottom line, so the line under the title bar runs under the buttons too (the buttons are a solid block)
    try {
      if (process.platform === 'darwin') win.setWindowButtonPosition({ x: 14, y: Math.round(20 * z - 7) })
      else win.setTitleBarOverlay({ color: BG, symbolColor: '#f1ede5', height: Math.round(39 * z) })
    } catch {}
  }
  for (const ev of ['resize', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen']) win.on(ev, () => (clearTimeout(zoomTimer), (zoomTimer = setTimeout(fitZoom, 120))))
  win.webContents.on('did-finish-load', fitZoom)
  refitZoom = fitZoom
  if (TEST_COPY) win.on('page-title-updated', (e) => e.preventDefault())
  win.on('close', () => {
    writeSettings({ window: win.getBounds() }, BASE)
  })
  if (process.env.IV_STUDIO_SMOKE) smokeTest(win, process.env.IV_STUDIO_SMOKE)
  loadPage(win, !!guard?.locked)
}

// The app's page, or the Incognito lock page (?guard=lock: a fresh page that loads nothing of Incognito). A new query is
// a new document, so going between the two never keeps the page that was there before.
// The lock page and the app page (the Incognito guard). The lock page also moves itself on once it hears the lock is
// gone, so two page changes can meet and cancel each other (ERR_ABORTED): look again a moment later and load the right
// page once more if the window was left on the wrong one.
const lastPage = new WeakMap() // window -> the page it was last sent to (lock or not), so an old retry never wins
function loadPage(w, lock, again = true) {
  lastPage.set(w, !!lock)
  const p = process.env.ELECTRON_RENDERER_URL
    ? w.loadURL(lock ? `${process.env.ELECTRON_RENDERER_URL}?guard=lock` : process.env.ELECTRON_RENDERER_URL)
    : w.loadFile(path.join(__dirname, '../renderer/index.html'), lock ? { query: { guard: 'lock' } } : {})
  p?.catch?.(() => {
    if (!again) return
    setTimeout(() => {
      if (w.isDestroyed() || lastPage.get(w) !== !!lock) return
      const onLock = /[?&]guard=lock/.test(w.webContents.getURL())
      if (onLock !== !!lock || w.webContents.getURL() === '') loadPage(w, lock, false)
    }, 400)
  })
}

// IV_STUDIO_SMOKE=<folder> (the Linux build check): once the window has loaded, opens each sidebar page, saves a
// picture of it and what the page said into the folder (smoke.json), then quits.
function smokeTest(w, dir) {
  fs.mkdirSync(dir, { recursive: true })
  const errors = []
  w.webContents.on('console-message', (e) => e.level === 'error' && errors.push(e.message))
  w.webContents.on('render-process-gone', (_e, d) => errors.push(`renderer gone: ${d.reason}`))
  w.webContents.once('did-finish-load', async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms))
    const pages = []
    try {
      await wait(4000)
      const names = await w.webContents.executeJavaScript(`[...document.querySelectorAll('.nav .nav-item')].map((b) => b.textContent.trim())`)
      for (let i = 0; i <= names.length; i++) {
        if (i > 0) await w.webContents.executeJavaScript(`document.querySelectorAll('.nav .nav-item')[${i - 1}].click()`)
        await wait(1500)
        const name = i === 0 ? 'start' : names[i - 1]
        const text = await w.webContents.executeJavaScript(`document.querySelector('#root')?.innerText.length || 0`)
        fs.writeFileSync(path.join(dir, `${String(i).padStart(2, '0')}-${name.replace(/[^\w]+/g, '-')}.png`), (await w.webContents.capturePage()).toPNG())
        pages.push({ name, text })
      }
    } catch (err) {
      errors.push(`smoke: ${err.message}`)
    }
    fs.writeFileSync(path.join(dir, 'smoke.json'), JSON.stringify({ platform: process.platform, version: app.getVersion(), dataDir: DATA, dataSource: LOCATION.source, userData: app.getPath('userData'), mcp: mcpCommand(), pages, errors }, null, 2))
    app.exit(0)
  })
}

const localCopy = (file) => studio.localCopy(file, videosDir())

// Errors cross IPC as plain messages so the window can show them.
function handle(channel, fn) {
  ipcMain.handle(channel, async (_e, ...args) => {
    // while Incognito is locked, only the guard's own calls (and the app's basics) are answered
    if (guard?.blocks(channel)) return { ok: false, error: 'Incognito is locked.' }
    try {
      return { ok: true, value: await fn(...args) }
    } catch (err) {
      return { ok: false, error: err.message, errors: err.errors }
    }
  })
}

const KEY_STORE_MISSING = process.platform === 'win32' ? 'Windows encryption is not available, so the key cannot be stored safely.' : process.platform === 'darwin' ? 'The macOS Keychain is not available to IV Studio, so the key cannot be stored safely.' : 'No system keyring (GNOME Keyring or KWallet) is available, so the key cannot be stored safely.'

// On Linux without a keyring Electron falls back to a fixed built-in password ('basic_text'), which isn't safe.
const keysSafe = () => safeStorage.isEncryptionAvailable() && !(process.platform === 'linux' && safeStorage.getSelectedStorageBackend?.() === 'basic_text')

// How an agent starts the MCP server: this app's own binary in Node mode, on its bundled mcp.js. An AppImage runs
// from a new temporary folder each time, and its launcher may add --no-sandbox, which Node mode refuses, so its
// command is a small shell script in the data folder: it mounts the .AppImage, runs the binary inside in Node mode,
// and unmounts when the server ends. The app rewrites it on each start, so a moved AppImage is followed.
function mcpCommand() {
  if (process.env.APPIMAGE) {
    const starter = path.join(BASE, 'mcp-start.sh')
    const q = (s) => `'${s.replace(/'/g, `'\\''`)}'`
    const text = [
      '#!/bin/sh',
      '# Written by IV Studio: starts its MCP server from the AppImage.',
      `APP=${q(process.env.APPIMAGE)}`,
      'out=$(mktemp)',
      '"$APP" --appimage-mount >"$out" </dev/null &',
      'mounter=$!',
      'trap \'kill $mounter 2>/dev/null; rm -f "$out"\' EXIT INT TERM',
      'i=0',
      'while [ ! -s "$out" ] && [ $i -lt 150 ]; do sleep 0.1; i=$((i + 1)); done',
      'dir=$(head -n 1 "$out")',
      '[ -n "$dir" ] || { echo "IV Studio: could not open $APP" >&2; exit 1; }',
      `ELECTRON_RUN_AS_NODE=1 "$dir/iv-studio" "$dir/resources/app.asar/out/main/mcp.js"`,
      ''
    ].join('\n')
    try {
      if (!fs.existsSync(starter) || fs.readFileSync(starter, 'utf8') !== text) fs.writeFileSync(starter, text, { mode: 0o755 })
    } catch {}
    return { command: '/bin/sh', args: [starter], env: {} }
  }
  const exe = process.execPath
  const script = app.isPackaged ? path.join(process.resourcesPath, 'app.asar', 'out', 'main', 'mcp.js') : path.join(app.getAppPath(), 'out', 'main', 'mcp.js')
  return { command: exe, args: [script], env: { ELECTRON_RUN_AS_NODE: '1' } }
}

// The data folder was moved to a drive that isn't there: try again (after plugging it in), use the default
// folder for this run, or quit. Returns false when IV Studio is restarting or quitting.
function missingDataFolder() {
  if (!LOCATION.missing) return true
  const r = dialog.showMessageBoxSync({
    type: 'warning',
    title: 'IV Studio',
    message: 'IV Studio can’t find its data folder',
    detail: `Your projects, voices and settings were moved to\n${LOCATION.dir}\nbut that folder isn’t there. If it’s on a drive that isn’t plugged in, connect it and press Try again.\n\nUse the default folder opens IV Studio with the data in ${LOCATION.defaultDir} for now; your moved data isn’t touched.`,
    buttons: ['Try again', 'Use the default folder', 'Quit'],
    defaultId: 0,
    cancelId: 2,
    noLink: true
  })
  if (r === 1) return true
  if (r === 0) app.relaunch()
  app.exit(0)
  return false
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null)
  if (!missingDataFolder()) return
  incogData = incognitoData({
    BASE,
    DATA,
    INCOGNITO,
    readSettings,
    writeSettings,
    handle,
    send,
    studio: () => studio,
    ffmpeg: ffmpegStatic.ffmpegPath.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`),
    videosDir,
    busy: () => [...busyNow(), pending.size && 'a render is running'].filter(Boolean),
    restartNormal: () => (writeSettings({ incognito: false, incognitoTicket: null }, BASE), app.relaunch({ args: incognitoArgs(process.argv.slice(1), null) }), app.exit(0))
  })
  incogData.setup()
  makeStudio()
  const posters = new Posters({ ffmpeg: ffmpegStatic.ffmpegPath.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`) })
  protocol.handle('ivfile', async (req) => {
    const u = new URL(req.url)
    if (u.hostname !== 'poster') return serveFile(req)
    const file = u.searchParams.get('p')
    const jpg = file && MEDIA_FILE.test(file) && fs.existsSync(file) ? await posters.get(file) : null
    return jpg ? new Response(jpg, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' } }) : new Response('No still', { status: 404 })
  })

  // examplesDir: the example videos of the tools and the models (resources/examples), played through ivfile://
  const examplesDir = path.join(resourcesDir(path.join(app.getAppPath(), 'resources')), 'examples')
  handle('app:info', () => ({ examplesDir, version: app.getVersion(), platform: process.platform, dataDir: DATA, dataSource: LOCATION.missing ? 'default' : LOCATION.source, portable: PORTABLE, mcp: mcpCommand(), testCopy: TEST_COPY, incognito: INCOGNITO }))
  // The window never sees a key, only whether one is saved.
  const publicSettings = (s) => {
    const { falKey, incognitoTicket, ...rest } = s
    return publicGuard({ ...rest, hasFalKey: !!falKey })
  }
  handle('settings:get', () => publicSettings(readSettings(BASE)))
  // The relay's text model, put here by the site's settings (server/src/relay.rs sync)
  handle('settings:setText', ({ model = '', vision = false, room = 0 } = {}) => publicSettings(writeSettings({ textModel: String(model), textVision: !!vision, textRoom: Number(room) || 0 }, BASE)))
  // The engine's pass to the relay bridge, put here by the server. '' removes it.
  handle('settings:setFalKey', (key) => {
    const k = String(key || '').trim()
    if (k && !keysSafe()) throw new Error(KEY_STORE_MISSING)
    return publicSettings(writeSettings({ falKey: k ? seal(k) : null }, BASE))
  })
  // ---------- edits (the timeline editor) ----------
  const unpacked = (p) => p.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`)
  const edits = new Edits({
    dataDir: DATA,
    ffmpeg: unpacked(ffmpegStatic.ffmpegPath),
    ffprobe: unpacked(ffmpegStatic.ffprobePath),
    fontFile: path.join(resourcesDir(path.join(app.getAppPath(), 'resources')), 'fonts', 'BarlowCondensed-SemiBold.ttf')
  })
  // Reel: pictures and a song cut to the beat, as an edit (Workflows → Reel).
  const reels = new Reels({ dataDir: DATA, edits })
  handle('reels:make', (opts) => reels.make(opts))
  // Repair a small area of selected source frames: measured here, looked at and redrawn by the relay's models.
  const repairs = new FrameRepair(edits, DATA)
  handle('frameRepair:open', (opts) => repairs.open(opts))
  handle('frameRepair:scan', (id, opts) => repairs.scan(id, opts))
  handle('frameRepair:progress', (id) => repairs.progress(id))
  handle('frameRepair:stop', (id) => repairs.stop(id))
  handle('frameRepair:prepare', (id, plan) => repairs.prepare(id, plan))
  handle('frameRepair:apply', (id, choices) => repairs.apply(id, choices))
  handle('frameRepair:redraw', (id, request) => repairs.redraw(id, request, images))
  handle('frameRepair:close', (id) => repairs.close(id))
  // Crop and trim references before they go out (Create's media editor).
  const mediaTools = new MediaTools({ dataDir: DATA, ffmpeg: edits.ffmpeg, ffprobe: edits.ffprobe })
  // ---------- Audio: voices (Seed Audio 1.5 on the relay) ----------
  voices = new Voices({ dataDir: DATA, ffmpeg: edits.ffmpeg })
  handle('voices:status', () => voices.status())
  handle('voices:list', async () => (await catalog?.attachVoices().catch(() => {}), voices.list()))
  handle('voices:design', (opts) => voices.design(opts))
  handle('voices:create', (opts) => voices.create(opts))
  handle('voices:update', (id, patch) => voices.update(id, patch))
  handle('voices:delete', (id) => {
    const r = voices.delete(id)
    studio.saveCharacters((all) => all.map((c) => (c.voiceId === id ? { ...c, voiceId: null } : c)))
    return r
  })
  handle('voices:speak', (opts) => voices.speak(opts))
  handle('voices:lines', (voiceId) => voices.lines(voiceId))
  handle('voices:deleteLine', (id) => voices.deleteLine(id))
  // ---------- Audio: music (Seed Audio 1.5 on the relay) ----------
  music = new Music({ dataDir: DATA, ffmpeg: edits.ffmpeg, probe: (f) => edits.probe(f), decode: monoDecoder((a) => edits.run(a)) })
  handle('music:meta', () => ({ engines: MUSIC_ENGINES, defaults: MUSIC_DEFAULTS, keys: MUSIC_KEYS, remix: REMIX }))
  handle('music:status', () => music.status())
  handle('music:create', async (opts) => {
    return music.create(opts)
  })
  handle('music:analyse', (opts) => music.analyse(opts))
  handle('music:remix', async (opts) => {
    return music.remix(opts)
  })
  handle('music:pickSong', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'A song to remix', properties: ['openFile'], filters: [{ name: 'Sound', extensions: ['mp3', 'wav', 'flac', 'm4a', 'aac', 'ogg', 'opus', 'wma'] }] })
    return r.canceled ? null : r.filePaths[0]
  })
  handle('music:list', () => music.list())
  handle('music:get', (id) => music.get(id))
  handle('music:rename', (id, name) => music.rename(id, name))
  handle('music:delete', (id) => music.delete(id))
  // A file onto the end of a track of an edit (A1 for music and lines, A2 for sound effects, V1 for video); no edit
  // id makes a new edit.
  const putOnEdit = async (file, name, editId, type) => {
    const e = editId ? edits.get(editId) : edits.create(name)
    const m = await edits.addMedia(file, { type, label: name })
    // sound effects on A2, under a song on A1
    const track = m.kind === 'audio' ? (type === 'sound' ? 'A2' : 'A1') : 'V1'
    const start = Math.max(0, ...e.clips.filter((c) => c.track === track).map((c) => c.start + (c.out - c.in)))
    const clip = { id: `c${m.id}`, track, media: m.id, start, in: 0, out: m.duration || 4, fadeIn: 0, fadeOut: 0, volume: 1, muted: false }
    return edits.save(e.id, { media: { ...e.media, [m.id]: m }, clips: [...e.clips, clip] })
  }
  handle('music:toEdit', async (id, editId = null) => {
    const song = await music.get(id)
    if (!song.file) throw new Error('That song has not finished yet.')
    return putOnEdit(song.file, song.name, editId, 'music')
  })
  // ---------- Audio: sounds (Seed Audio 1.5 on the relay) ----------
  sounds = new Sounds({ dataDir: DATA, probe: (f) => edits.probe(f) })
  handle('sounds:meta', () => ({ kinds: SOUND_KINDS, limits: SOUND_LIMITS, engine: SOUND_ENGINE, stretch: { ...STRETCH, kinds: STRETCH_KIND_WORDS } }))
  handle('sounds:status', () => sounds.status())
  handle('sounds:write', (opts) => sounds.write(opts))
  handle('sounds:create', async (opts) => {
    return sounds.create(opts)
  })
  handle('sounds:list', () => sounds.list())
  handle('sounds:rename', (id, name) => sounds.rename(id, name))
  handle('sounds:delete', (id) => sounds.delete(id))
  handle('sounds:toEdit', async (id, take = 0, editId = null) => {
    const s = await sounds.get(id)
    const f = s.files?.[take]
    if (!f) throw new Error('That sound has not finished yet.')
    return putOnEdit(f.file, s.files.length > 1 ? `${s.name} (take ${take + 1})` : s.name, editId, 'sound')
  })
  handle('sounds:get', (id) => sounds.get(id))
  // Edit → right-click a clip → Sound for this stretch… (issue #60, soundhere.js): one take, made to the stretch's
  // length, that lands on a free audio track at the stretch's start when it's done, even if Edit is closed by then.
  const landSound = async (id) => {
    const { sound, clip, media } = await landPlaced({ sounds, edits }, id)
    // an open Edit window saves its own copy half a second after each change; if that copy, made before it saw
    // the sound, lands just after ours, the sound is put back once
    if (clip)
      setTimeout(() => {
        try {
          const now = edits.get(sound.place.editId)
          if (now.clips.some((c) => c.id === clip.id)) return
          const again = placeSound(now, media, { ...sound.place, soundId: sound.id, kind: sound.place.kind || sound.kind })
          edits.save(now.id, { media: { ...now.media, [media.id]: media }, clips: again.clips })
        } catch {}
      }, 2500)
    return sound
  }
  const landing = new Set()
  const watchLanding = (id) => {
    if (landing.has(id)) return
    landing.add(id)
    const t = setInterval(async () => {
      const s = await landSound(id).catch(() => null)
      if (!s || !s.place || s.place.landed || s.place.error) clearInterval(t), landing.delete(id)
    }, 4000)
  }
  // kind: sfx, ambience or both. The name says which and where ("Ambience: rain on a roof (at 12.0 s)"), so the clip
  // on the timeline and the sound on the Sounds page read as what they are. The clip's own sound stays as it is.
  const soundForEdit = async (opts) => {
    const s = await soundForStretch({ sounds, edits }, opts)
    watchLanding(s.id)
    return s
  }
  handle('sounds:forEdit', (opts) => soundForEdit(opts))
  // Sounds → For part of a video: the video goes on V1 of a new edit, and the sound lands under the stretch there
  handle('sounds:forVideo', async ({ file, from, to, ...opts } = {}) => {
    if (!file || !fs.existsSync(file)) throw new Error('Pick a video file first.')
    const { to: end } = checkStretch(from, to)
    const info = await edits.probe(file).catch(() => null)
    if (info?.duration && end > info.duration + 0.05) throw new Error(`The video is ${info.duration.toFixed(1)} s long, so the stretch has to end by then.`)
    const label = path.basename(file).replace(/\.[^.]+$/, '')
    const e = await edits.fromFiles(`${label} · 配好声音`, [{ file, label }])
    try {
      return { edit: { id: e.id, name: e.name }, sound: await soundForEdit({ ...opts, editId: e.id, from, to }) }
    } catch (err) {
      // no sound on its way (the engine isn't set up, an empty description): no empty edit left behind either
      edits.remove(e.id)
      throw err
    }
  })
  // What the clip's own render says it sounds like, to start the form from: a few words from its prompt for
  // Write it for me. Nothing for a file IV Studio didn't make.
  handle('sounds:wordsFor', async ({ editId, clip, file } = {}) => {
    let media = file ? { path: file } : null
    if (editId && clip) {
      const e = edits.get(editId)
      media = e.media[e.clips.find((c) => c.id === clip)?.media] || null
    }
    if (!media) return null
    const prompt = promptForMedia(studio.library(), media)
    return prompt ? soundWordsFromPrompt(prompt) : null
  })
  // sounds asked for in an edit that were still being made when IV Studio last closed
  for (const s of sounds.all()) if (s.place && !s.place.landed && !s.place.error) watchLanding(s.id)
  // ---------- Create -> Image: pictures from the relay's picture models ----------
  images = new Images({ studio, dataDir: DATA })
  // what was still being made when the site last closed is taken up at once, not when its page is next opened
  for (const made of [images, music, sounds]) void made.list().catch(() => {})
  handle('images:status', () => images.status())
  handle('images:create', async (opts) => {
    return images.create(opts)
  })
  handle('images:list', () => images.list())
  handle('images:get', (id) => images.get(id))
  handle('images:cancel', (id) => images.cancel(id))
  handle('images:delete', (id) => images.delete(id))
  handle('images:toEdit', async (file, name, editId = null) => putOnEdit(file, name, editId, 'iv'))
  handle('images:toolsStatus', () => images.toolsStatus())
  handle('images:tool', async (opts) => {
    return images.tool(opts)
  })
  handle('images:saveMask', (dataUrl) => images.saveMask(dataUrl))
  handle('images:lastFrame', (opts) => images.lastFrame(opts))
  // turnaround sheets: five views of a character from one picture
  turnarounds = new Turnarounds({ dataDir: DATA, studio: () => studio, images: () => images })
  handle('turnaround:list', (characterId) => turnarounds.list(characterId))
  handle('turnaround:make', (opts) => turnarounds.make(opts))
  handle('turnaround:delete', (id) => turnarounds.remove(id))
  // ---------- Library: everything made in IV Studio, in one place ----------
  // every Library item; each video and picture carries its description (describe.js) when it has one
  const libraryItems = () => {
    const items = studio.library().map((i) => ({ ...i, type: 'video' }))
    for (const e of edits.list()) {
      for (const x of edits.get(e.id).exports || []) if (x.file && fs.existsSync(x.file)) items.push({ key: `export:${x.file}`, type: 'video', group: 'Edit exports', label: `${e.name} · ${x.format || ''} ${x.fps || ''} fps`.trim(), at: x.at, file: { path: x.file }, set: `edit:${e.id}`, setName: e.name, variant: `${x.format || 'Export'} · ${x.fps || ''} fps`, rank: 0, editId: e.id })
    }
    for (const s of music.all()) if (s.file && fs.existsSync(s.file)) items.push({ key: `music:${s.id}`, type: 'music', group: 'Music', label: s.name, detail: `Seed Audio 1.5${s.instrumental ? ' · instrumental' : ''}`, duration: s.duration, at: s.finishedAt || s.createdAt, file: { path: s.file }, set: `music:${s.id}`, setName: s.name, variant: 'Song', rank: 0, ...songFacts(s) })
    for (const s of sounds.all()) (s.files || []).forEach((f, i) => fs.existsSync(f.file) && items.push({ key: `sound:${s.id}:${i}`, type: 'music', group: 'Sounds', label: s.name, detail: `Sound · ${SOUND_KINDS.find((k) => k.id === s.kind)?.label || 'Sound'}`, duration: f.duration, at: s.finishedAt || s.createdAt, file: { path: f.file }, set: `sound:${s.id}`, setName: s.name, variant: s.files.length > 1 ? `Take ${i + 1}` : 'Sound', rank: i, ...soundFacts(s, SOUND_KINDS.find((k) => k.id === s.kind)?.label) }))
    for (const r of images.all()) (r.files || []).forEach((f, i) => fs.existsSync(f) && items.push({ key: `image:${r.id}:${i}`, type: 'image', group: 'Images', label: r.name, detail: r.mode === 'frame' ? 'Last frame of a video' : `${r.familyLabel} · ${r.mode === 'edit' ? 'edit' : r.mode === 'reference' ? 'from references' : 'generate'}`, at: r.finishedAt || r.createdAt, file: { path: f }, set: `image:${r.id}`, setName: r.name, variant: `Picture ${i + 1}`, rank: i, imageId: r.id, imageMode: r.mode, ...pictureFacts(r, i) }))
    for (const l of voices.lines()) if (fs.existsSync(l.file)) items.push({ key: `line:${l.id}`, type: 'voice', group: 'Voice lines', label: l.text, detail: l.voice, duration: l.duration, at: l.createdAt, file: { path: l.file }, set: `line:${l.id}`, setName: l.text, variant: `Seed ${l.seed}`, rank: 0, ...lineFacts(l) })
    return items.sort((a, b) => String(b.at).localeCompare(String(a.at)))
  }
  handle('library:all', () => libraryItems().map((i) => (i.file?.path && describer ? { ...i, about: describer.about(i.file.path) } : i)))
  // Library search by what's in a file: the relay's text model describes new videos and pictures, when the person turned that on
  describer = new Describer({
    dataDir: DATA,
    ffmpeg: edits.ffmpeg,
    files: () => libraryItems().filter((i) => i.file?.path && fs.existsSync(i.file.path)).map((i) => ({ path: i.file.path, type: i.type })),
    enabled: () => !!readSettings(BASE).describeOnline,
    writer: () => writerNow(),
    chat: writerChat,
    onChange: (st) => send('library:describe', st)
  })
  describer.start()
  handle('library:describeStatus', () => describer.status())
  // Delete from the Library (the viewer's Delete): found again here by its key, so the window never names a file to
  // delete. all: the whole tile (every picture of a set) rather than just this version. A shot or a sequence goes the
  // way Shots and Sequences delete one: its video files stay in the data folder. Pictures,
  // songs, sounds, voice lines and edit exports take their files with them. Never while it renders.
  handle('library:delete', async ({ key, all = false } = {}) => {
    const item = libraryItems().find((i) => i.key === key)
    if (!item) throw new Error('That isn’t in your Library any more.')
    const [kind, id] = String(item.set || '').split(':')
    const busy = (jobs) => jobs.some((j) => j && ['queued', 'running'].includes(j.status) && jobInFlight(j))
    const jobsOf = (read) => {
      try {
        return read()
      } catch {
        return []
      }
    }
    if (kind === 'project') {
      if (busy(jobsOf(() => studio.listJobs(id)))) throw new Error('This shot is rendering. Delete it when it’s done.')
      studio.deleteProject(id)
    } else if (kind === 'sequence') {
      const sq = studio.getSequence(id)
      if (busy(sq.projectId ? jobsOf(() => studio.listJobs(sq.projectId)) : [])) throw new Error('This sequence is rendering. Delete it when it’s done.')
      studio.deleteSequence(id)
    } else if (kind === 'image') {
      if (all) await images.delete(id)
      else await images.deleteFile(id, item.file.path)
    } else if (kind === 'music') await music.delete(id)
    else if (kind === 'sound') await sounds.delete(id)
    else if (kind === 'line') voices.deleteLine(id)
    else if (kind === 'edit' && item.key.startsWith('export:')) edits.removeExport(id, item.file.path)
    else throw new Error('This can’t be deleted from the Library.')
    return { deleted: item.key }
  })
  handle('library:toEdit', async (item, editId = null) => putOnEdit(await localCopy(item.file), item.label.slice(0, 60), editId, item.type === 'video' ? 'iv' : item.type))
  // ---------- Shinobi: the agent-driven editor (OpenKatana engine), and face likeness ----------
  const shinobi = new Shinobi({ dataDir: DATA, ffmpegDir: path.dirname(edits.ffmpeg), fontFile: edits.fontFile, onLog: (line) => send('shinobi:log', line) })
  const briefFile = (id) => path.join(shinobi.projectDir(id), 'iv-brief.md')
  handle('shinobi:status', () => shinobi.status())
  handle('shinobi:install', () => shinobi.install())
  handle('shinobi:projects', () => shinobi.projects())
  handle('shinobi:delete', (id) => shinobi.deleteProject(id))
  handle('shinobi:project', (id) => ({ ...shinobi.project(id), brief: fs.existsSync(briefFile(id)) ? fs.readFileSync(briefFile(id), 'utf8') : '' }))
  handle('shinobi:create', (name) => shinobi.call('create_project', { name: name || 'Untitled film' }))
  handle('shinobi:saveBrief', (id, text) => fs.writeFileSync(briefFile(id), String(text)))
  // Files from a dialog, or IV Studio renders (library items); clips over 64 MB import fine through the engine.
  handle('shinobi:importFiles', async (id) => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters: [{ name: 'Media', extensions: ['mp4', 'mov', 'webm', 'mkv', 'm4v', 'wav', 'mp3', 'm4a', 'flac', 'ogg', 'png', 'jpg', 'jpeg', 'webp'] }] })
    for (const f of r.canceled ? [] : r.filePaths) await shinobi.call('import_media', { project_id: id, source: f, audio_only: false })
    return shinobi.project(id)
  })
  handle('shinobi:importRender', async (id, item) => {
    await shinobi.call('import_media', { project_id: id, source: await localCopy(item.file) })
    return shinobi.project(id)
  })
  handle('shinobi:importAudioOf', async (id, file) => {
    await shinobi.call('import_media', { project_id: id, source: file, audio_only: true })
    return shinobi.project(id)
  })
  handle('shinobi:presets', async () => (await shinobi.call('get_capabilities')).presets)
  handle('shinobi:call', (tool, args) => shinobi.call(tool, args))
  handle('shinobi:tools', () => shinobi.tools())
  // A new edit holding one video on V1 (a Shinobi or Replace result).
  const editWith = async (video, name, type) => {
    const e = edits.create(name || 'Untitled edit')
    const m = await edits.addMedia(video, { type, label: name })
    return edits.save(e.id, { media: { [m.id]: m }, clips: [{ id: 'c1', track: 'V1', media: m.id, start: 0, in: 0, out: m.duration || 4, fadeIn: 0, fadeOut: 0, volume: 1, muted: false }] })
  }
  handle('shinobi:addToEdit', (video, name) => editWith(video, name || 'Shinobi cut', 'shinobi'))

  // Rebuild (rebuild.js): a video read into shots and remade. The agent tools (MCP) drive the plan; this page starts
  // one, shows where it is and gives the person's OKs. Built the way the MCP server builds it.
  const rebuilds = new Rebuilds({ dataDir: DATA, reader: new Reader({ ffmpeg: edits.ffmpeg, ffprobe: edits.ffprobe, run: (a) => edits.run(a), runErr: (a) => edits.runErr(a), beatsOf: (f) => reels.beatsOf(f) }), studio, images, edits, onLog: (line) => send('rebuild:log', line) })
  const rebuildView = async (id) => rebuilds.view(await rebuilds.refresh(id))
  handle('rebuild:list', () => rebuilds.list())
  handle('rebuild:get', (id) => rebuildView(id))
  handle('rebuild:pickVideo', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'A video to rebuild', properties: ['openFile'], filters: [{ name: 'Video', extensions: ['mp4', 'mov', 'm4v', 'webm', 'mkv'] }] })
    return r.canceled ? null : r.filePaths[0]
  })
  handle('rebuild:read', async (opts) => rebuilds.view(await rebuilds.read(opts)))
  handle('rebuild:readWithWriter', async (id) => rebuilds.view(await rebuilds.readWithWriter(id)))
  handle('rebuild:approvePlan', (id) => rebuilds.view(rebuilds.approvePlan(id)))
  handle('rebuild:makeFrames', async (id, opts) => rebuilds.view(await rebuilds.makeFrames(id, opts)))
  handle('rebuild:approveFrames', (id) => rebuilds.view(rebuilds.approveFrames(id)))
  handle('rebuild:makeShots', async (id, opts) => rebuilds.view(await rebuilds.makeShots(id, opts)))
  handle('rebuild:setShot', (id, index, patch) => rebuilds.view(rebuilds.setShot(id, index, patch)))
  handle('rebuild:redoShot', (id, index) => rebuilds.view(rebuilds.redoShot(id, index)))
  handle('rebuild:firstCut', (id) => rebuilds.firstCut(id))
  handle('rebuild:delete', (id) => rebuilds.remove(id))

  // A website made into a film (sizzle.js): captured, storyboarded by the text model, made on the relay, cut into an edit.
  const sizzles = new Sizzles({ dataDir: DATA, studio, images, music, voices, edits, reels, shinobi, browser: () => shinobi.browser(), onLog: (line) => send('sizzle:log', line) })
  const sizzleView = (s) => sizzles.view(s)
  handle('sizzle:list', () => sizzles.list())
  handle('sizzle:create', async (opts) => sizzleView(await sizzles.create(opts)))
  handle('sizzle:get', async (id) => sizzleView(await sizzles.refresh(id)))
  handle('sizzle:write', async (id, ask) => sizzleView(await sizzles.writePlan(id, ask)))
  handle('sizzle:savePlan', (id, plan) => sizzleView(sizzles.savePlan(id, plan)))
  handle('sizzle:approve', (id) => sizzleView(sizzles.approve(id)))
  handle('sizzle:make', async (id, opts) => sizzleView(await sizzles.makeAssets(id, opts)))
  handle('sizzle:redo', (id, key) => sizzleView(sizzles.redo(id, key)))
  handle('sizzle:cut', async (id) => sizzleView(await sizzles.firstCut(id)))
  handle('sizzle:toShinobi', async (id) => sizzleView(await sizzles.toShinobi(id)))
  handle('sizzle:delete', (id) => sizzles.remove(id))


  handle('media:probe', (file) => mediaTools.probe(file))
  handle('media:prepare', (opts) => mediaTools.prepare(opts))
  handle('media:localCopy', (file) => studio.localCopy(file))
  handle('edits:meta', () => ({ tracks: DEFAULT_TRACKS, formats: FORMATS, loudness: LOUDNESS }))
  handle('edits:list', () => edits.list())
  handle('edits:get', (id) => edits.get(id))
  handle('edits:create', (name) => edits.create(name))
  // Edit's Continue row: a picked cover and the frames to pick from; Start new's "From your shots": each shot's
  // newest finished take (else its newest take) end to end
  handle('edits:setCover', (id, file) => edits.setCover(id, file))
  handle('edits:coverChoices', (id) => edits.coverChoices(id))
  handle('edits:fromShots', async (ids, name) => {
    const items = []
    for (const id of ids || []) {
      const p = studio.getProject(id)
      const outs = studio.listJobs(id).filter((j) => j.status === 'success').flatMap((j) => j.outputs || [])
      const o = outs.filter((x) => x.kind === 'final').at(-1) || outs.filter((x) => x.kind === 'preview').at(-1)
      if (o) items.push({ file: await localCopy(o), label: p.name })
    }
    return edits.fromFiles(name || 'Untitled edit', items)
  })
  // An agent (the MCP server) can change edits too: an open edit reloads in the window. Saves from the window
  // itself are not echoed back.
  const ownWrites = new Map() // edit id -> updatedAt of the window's last save
  handle('edits:save', (id, patch) => {
    const e = edits.save(id, patch)
    ownWrites.set(id, e.updatedAt)
    return e
  })
  const settle = new Map()
  const later = (key, fn) => {
    clearTimeout(settle.get(key))
    settle.set(key, setTimeout(fn, 200))
  }
  fs.mkdirSync(edits.dir, { recursive: true })
  fs.watch(edits.dir, (_, name) => {
    if (!name?.endsWith('.json')) return
    const id = name.slice(0, -5)
    later(id, () => {
      let e
      try {
        e = edits.get(id)
      } catch {
        return
      }
      if (e.updatedAt === ownWrites.get(id)) return
      ownWrites.set(id, e.updatedAt)
      send('edits:changed', { id, updatedAt: e.updatedAt })
    })
  })
  fs.watch(BASE, (_, name) => {
    // a recipe the chat's agent saved (recipes.js): the Dashboard's buttons change at once
    if (name === 'recipes.json') later('recipes', () => send('recipes:changed', listRecipes(BASE)))
  })
  handle('recipes:list', () => listRecipes(BASE))
  handle('recipes:remove', (id) => (removeRecipe(BASE, String(id || '')), listRecipes(BASE)))
  handle('edits:delete', (id) => edits.remove(id))
  handle('edits:pickFiles', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters: [{ name: 'Media', extensions: ['mp4', 'mov', 'webm', 'mkv', 'm4v', 'wav', 'mp3', 'm4a', 'flac', 'ogg', 'png', 'jpg', 'jpeg', 'webp'] }] })
    return Promise.all((r.canceled ? [] : r.filePaths).map((f) => edits.addMedia(f)))
  })
  handle('edits:library', () => studio.library())
  handle('edits:addOutput', async (item) => edits.addMedia(await localCopy(item.file), { type: 'iv', label: item.label }))
  handle('edits:export', async (id) => {
    const out = await edits.export(id, path.join(videosDir(), 'Edits'), (p) => send('edits:progress', { id, progress: p }))
    // Clean exports (Settings → Incognito): no prompt or settings left in the file
    await incogData.cleanExport(typeof out === 'string' ? out : out?.file)
    return out
  })
  handle('edits:cancelExport', (id) => edits.cancelExport(id))
  // the timeline for Premiere, Resolve and Final Cut: XML, FCPXML and an EDL, with the media copied beside them, zipped
  handle('edits:interchange', (id, opts = {}) => exportInterchange(edits.get(id), path.join(videosDir(), 'Edits'), { zip: opts.zip !== false, clean: incogData.cleanExport }))
  handle('edits:filmstrip', (file, duration) => edits.filmstrip(file, duration))
  handle('edits:peaks', (file) => edits.peaks(file))
  // the quiet stretches of a clip's file, for the editor's Trim silences (silence.js)
  handle('edits:silences', (file, opts) => edits.silences(file, opts))
  // New footage from inside an edit (extend, fill/bridge, retake): placeholders on the timeline until each lands.
  const editgen = new EditGen({ edits, studio: () => studio, localCopy, onChange: (id) => send('editgen:changed', { id, gens: editgen.view(id) }) })
  const genEdits = new Set(editgen.openEdits().map((x) => x.id))
  let genTick = 0
  setInterval(async () => {
    // an agent's MCP server can start generations too: look for edits with open ones every half minute
    if (++genTick % 8 === 0) for (const x of editgen.openEdits()) genEdits.add(x.id)
    for (const id of [...genEdits]) {
      try {
        await editgen.advance(id)
        send('editgen:changed', { id, gens: editgen.view(id) })
        if (!editgen.open(edits.get(id))) genEdits.delete(id)
      } catch {
        genEdits.delete(id)
      }
    }
  }, 4000)
  handle('editgen:list', (id) => (genEdits.add(id), editgen.view(id)))
  handle('editgen:prepare', (id, spec) => editgen.prepare(id, spec))
  handle('editgen:start', async (id, spec) => {
    const g = await editgen.start(id, spec)
    genEdits.add(id)
    return g
  })
  handle('editgen:cancel', (id, genId) => editgen.cancel(id, genId))
  // ---------- Projects (a short film from script to rough cut) ----------
  // the queue (runQueue, made further down) for paid shots and scenes; null until it exists
  const queueRef = { q: null }
  const productions = new Productions({ queue: () => queueRef.q, reviewer: () => reviewer, dataDir: DATA, studio: () => studio, voices: () => voices, images: () => images, previs: () => previs, catalog: () => catalog, edits, localCopy, onChange: (id) => send('productions:changed', { id }), capture: (url, outDir) => captureSite({ url, browser: shinobi.browser(), outDir }) })
  // a film whose director was on when the app closed carries on (agentic phase 3)
  setTimeout(() => productions.resumeDirectors(), 15000)
  handle('productions:list', () => productions.list())
  // the cover the person picks for a film (Projects' Continue posters)
  handle('productions:coverChoices', (id) => productions.coverChoices(id))
  handle('productions:setCover', (id, file) => productions.setCover(id, file))
  // a project's own files (Projects → Files): add from this PC or the Library, take out, use as cover, face, place...
  handle('productions:files', (id) => productions.files(id))
  handle('productions:addFiles', (id, items) => productions.addFiles(id, items))
  handle('productions:removeFile', (id, fileId) => productions.removeFile(id, fileId))
  handle('productions:useFile', (id, fileId, use) => productions.useFile(id, fileId, use))
  handle('productions:get', (id) => productions.view(id))
  handle('productions:create', async (opts) => productions.create({ ...opts, video: opts?.video || (await studio.filmEngine()) }))
  handle('productions:update', (id, patch) => productions.update(id, patch))
  handle('productions:delete', (id) => productions.remove(id))
  handle('productions:setScript', (id, text) => productions.setScript(id, text))
  handle('productions:writeScript', (id, opts) => productions.writeScript(id, opts))
  handle('productions:sketch', async (id, opts) => {
    return productions.sketch(id, opts)
  })
  handle('productions:breakDown', (id, opts) => productions.breakDown(id, opts))
  handle('productions:writePrompt', (id, sceneId, shotId) => productions.writeShotPrompt(id, sceneId, shotId))
  handle('productions:editShot', (id, sceneId, shotId, patch) => productions.editShot(id, sceneId, shotId, patch))
  handle('productions:fromWebsite', (id, url) => productions.fromWebsite(id, url))
  handle('productions:setVideos', (id, picks) => productions.setVideos(id, picks))
  handle('productions:speak', (id, shotId, opts) => productions.speak(id, shotId, opts))
  // Film it's paid shots, priced and lined up in the queue for the window's one confirm (nothing sent or spent here)
  handle('productions:queuePaid', (id, opts) => productions.queuePaid(id, opts))
  // GitHub #86: every failed shot of a scene (or the film) written up again and lined up for the window's OK
  handle('productions:retryFailed', (id, sceneId) => productions.retryFailed(id, sceneId))
  // the take the person picks becomes the shot's film (free: it is already made in full quality)
  handle('productions:finish', (id, shotId, candidate) => productions.finish(id, shotId, candidate))
  handle('productions:roughCut', (id) => productions.roughCut(id))
  handle('productions:animatic', (id, opts) => productions.animatic(id, opts))
  handle('productions:useRecording', (id, shotId, file) => productions.useRecording(id, shotId, file))
  handle('productions:useVoiceSample', (id, role, file) => productions.useVoiceSample(id, role, file))
  handle('productions:pickVoice', (id, role, voiceId) => productions.pickVoice(id, role, voiceId))
  handle('productions:drawFace', async (id, role, opts) => {
    return productions.drawFace(id, role, opts)
  })
  handle('productions:useFace', (id, role, file) => productions.useFace(id, role, file))
  handle('productions:leaveOut', (id, role) => productions.leaveOut(id, role))
  handle('productions:drawAngles', async (id, locationId, opts) => {
    return productions.drawAngles(id, locationId, opts)
  })
  // The editor's full-screen workspace: the window itself goes full screen too.
  // Film craft (filmcraft.js, after Sam Wasserman's Slate): the cinematography setups and coverage plans, and the
  // prompt tools, variants and lookbook with the relay's text model.
  const slate = () => loadSlate(resourcesDir(path.join(app.getAppPath(), 'resources')))
  handle('craft:slate', () => ({ setups: slate().setups, plans: slate().plans, writer: writerNow().model }))
  handle('craft:variants', async ({ prompt, context } = {}) => promptVariants({ prompt, context }))
  handle('craft:lookbook', async (source) => lookbook({ source }))
  handle('productions:coverage', (id, sceneId, planId) => productions.setCoverage(id, sceneId, planId ? slate().plans.find((p) => p.id === planId) || null : null))
  handle('productions:rework', (id, sceneId, shotId, opts) => productions.reworkShot(id, sceneId, shotId, opts))
  handle('productions:variants', (id, sceneId, shotId) => productions.shotVariants(id, sceneId, shotId))
  handle('productions:setPrompt', (id, sceneId, shotId, prompt, why) => productions.setShotPrompt(id, sceneId, shotId, prompt, why))
  handle('productions:restorePrompt', (id, sceneId, shotId, index) => productions.restoreShotPrompt(id, sceneId, shotId, index))
  handle('productions:continuity', (id, sceneId) => productions.checkContinuity(id, sceneId))
  // outfits (GitHub #37): the writer as costume designer, and shots written before an outfit changed written again
  handle('productions:writeOutfits', (id, opts) => productions.writeOutfits(id, opts))
  // the crew (agentic phase 1): the look book (places, props, outfits) and the take reviewer on one shot
  handle('productions:lookBook', async (id, opts) => {
    return productions.lookBook(id, opts)
  })
  handle('productions:review', (id, shotId) => productions.reviewShot(id, shotId, { force: true }))
  // the editor (agentic phase 2): cuts, exports, watches its own cut and fixes it
  // the director (agentic phase 3): runs the crew in order; paid shots only go to the queue for the person's OK
  handle('productions:direct', (id, opts) => productions.direct(id, opts))
  handle('productions:stopDirecting', (id) => productions.stopDirecting(id))
  handle('productions:ask', async (id, msg) => {
    return productions.ask(id, msg)
  })
  handle('productions:editCut', async (id) => {
    return productions.editCut(id)
  })
  // GitHub #35: a film shot's Film it request, for Create to open (its line said first, so the voice engine runs)
  handle('productions:createRequest', (id, shotId, opts) => productions.createRequest(id, shotId, opts))
  handle('productions:rewriteOutfitShots', (id) => productions.rewriteOutfitShots(id))
  // the shot list as Markdown or CSV, saved where the person picks
  handle('productions:shotList', async (id, format = 'md') => {
    const p = productions.get(id)
    const ext = format === 'csv' ? 'csv' : 'md'
    const safe = String(p.name || 'film').replace(/[<>:"/\\|?*\x00-\x1f]/g, '').trim() || 'film'
    const r = await dialog.showSaveDialog(win, { title: 'Save the shot list', defaultPath: path.join(app.getPath('documents'), `${safe} - shot list.${ext}`), filters: [ext === 'csv' ? { name: 'CSV (spreadsheets)', extensions: ['csv'] } : { name: 'Markdown', extensions: ['md'] }] })
    if (r.canceled || !r.filePath) return null
    fs.writeFileSync(r.filePath, (ext === 'csv' ? '\ufeff' : '') + productions.shotList(id, format))
    return r.filePath
  })
  // Take a project with you (projectfile.js): a film as one .ivproject file, and opening one as a new film
  const projectDeps = () => ({ dataDir: DATA, films: productions, edits, appVersion: app.getVersion() })
  handle('projectfile:estimate', (id, opts = {}) => estimatePack(id, projectDeps(), { previews: !!opts.previews, voices: !!opts.voices }))
  handle('projectfile:save', async (id, opts = {}) => {
    // Incognito's work stays in Incognito: a project file would carry its pictures and videos out
    if (INCOGNITO) throw new Error('Project files aren’t saved in Incognito. Leave Incognito to save this film as one file.')
    const p = productions.get(id)
    const safe = String(p.name || 'film').replace(/[<>:"/\\|?*\x00-\x1f]/g, '').trim() || 'film'
    const r = await dialog.showSaveDialog(win, { title: 'Save the project as one file', defaultPath: path.join(app.getPath('documents'), `${safe}.${PROJECT_EXT}`), filters: [{ name: 'IV Studio project', extensions: [PROJECT_EXT] }] })
    if (r.canceled || !r.filePath) return null
    return packProject(id, r.filePath, projectDeps(), { previews: !!opts.previews, voices: !!opts.voices })
  })
  handle('projectfile:open', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Open a project file', properties: ['openFile'], filters: [{ name: 'IV Studio project', extensions: [PROJECT_EXT] }] })
    if (r.canceled || !r.filePaths?.[0]) return null
    const out = openProjectFile(r.filePaths[0], projectDeps())
    send('productions:changed', { id: out.filmId })
    return out
  })
  handle('window:fullScreen', (on) => {
    win.setFullScreen(!!on)
    return win.isFullScreen()
  })

  // the text model that writes (the site's settings pick it), and whether it sees pictures
  handle('prompts:status', () => ({ ready: !!writerNow().model, ...writerNow() }))
  handle('prompts:write', (request) => studio.writePrompt(request))
  // Write it for me on the Images page: the picture model's own guide (imagewriter.js)
  handle('prompts:image', (request) => writeImagePrompt({ ...request, resourcesDir: studio.resourcesDir }))
  // Who's who on a reference card (refguess.js): the text model looks at one reference and suggests who or what it is
  handle('prompts:refcard', (request) => guessCard({ kind: request.kind, file: request.file }))
  handle('prompts:story', (request) => studio.writeStory(request))
  handle('settings:set', (patch) => {
    const safe = { ...(patch || {}) }
    // keys have their own call (settings:setFalKey), Incognito its own switch, and the site's settings pick the text model
    for (const k of ['falKey', 'textModel', 'textVision', 'textRoom', 'incognito', 'incognitoTicket']) delete safe[k]
    // the Incognito guard's settings change only through its own calls (guard:setOptions, guard:setPin ...)
    for (const k of GUARD_KEYS) delete safe[k]
    if ('textSize' in safe && !(safe.textSize in TEXT_SIZES)) delete safe.textSize
    if ('uiSize' in safe && !(safe.uiSize in UI_SIZES)) delete safe.uiSize
    // Settings → Top bar: true or false for the items topbar.js lists, nothing else
    if ('topBar' in safe) safe.topBar = cleanTopBar(safe.topBar)
    // Settings → Accessibility: the render pop-up, and how a finished render is announced (renders.js)
    if ('renderPopup' in safe) safe.renderPopup = safe.renderPopup !== false
    if ('readyFx' in safe && !['full', 'simple', 'off'].includes(safe.readyFx)) delete safe.readyFx
    // quiet hours: no pop-ups or celebrations between two times (Settings → Accessibility)
    if ('quietHours' in safe) {
      const q = safe.quietHours || {}
      const t = (v, d) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(v || '') ? v : d)
      safe.quietHours = { on: !!q.on, from: t(q.from, '22:00'), to: t(q.to, '07:00'), editor: q.editor !== false }
    }
    const s = publicSettings(writeSettings(safe, BASE))
    if ('textSize' in safe || 'uiSize' in safe) refitZoom()
    return s
  })

  // The tools the assistant works with run in their own process (mcp/server.js): tell it where this app's Videos
  // folder is, so what it exports lands beside what the editor exports and can be downloaded the same way
  try {
    process.env.IV_STUDIO_VIDEOS = app.getPath('videos')
  } catch {
    /* a computer without a Videos folder: the server finds its own */
  }
  // The chat assistant (chat.js)
  const chatRoom = setupChat({ handle, send, dataDir: DATA, settings: () => readSettings(BASE), saveSettings: (patch) => writeSettings(patch, BASE), mcp: mcpCommand, studio: () => studio, voices: () => voices, edits, pending, context: () => chatContext, onGone: (fn) => (ipcMain.gone = fn), person: () => ipcMain.person?.() || null, sendTo: ipcMain.sendTo ? (user, channel, payload) => guard?.sendBlocked(channel) || ipcMain.sendTo(user, channel, payload) : null })
  // The members' assistant (mate.js). It has nothing of the studio's, so Incognito and its lock are not its business.
  if (ipcMain.tellMate)
    setupMates({
      handle: (channel, fn) =>
        ipcMain.handle(channel, async (_e, ...args) => {
          try {
            return { ok: true, value: (await fn(...args)) ?? null }
          } catch (err) {
            return { ok: false, error: err.message }
          }
        }),
      person: () => ipcMain.person(),
      tell: (who, msg) => ipcMain.tellMate(who, msg),
      root: path.join(process.env.YY_ENGINE_DATA, 'mates'),
      settings: () => readSettings(BASE)
    })
  // Overnight batches (batches.js): when every shot of one is done its takes are checked, the reel is cut and the report
  // goes into the chat that asked for it
  const batches = new Batches({ dir: path.join(DATA, 'batches') })
  const batchJobs = async (b) => {
    const jobs = {}
    for (const { jobId } of b.shots) if (jobId) jobs[jobId] = await studio.refreshJob(jobId).catch(() => null)
    return jobs
  }
  const dailiesOf = (b, jobs) => makeDailies({ batch: b, jobs, outDir: path.join(videosDir(), 'Dailies'), edits, fontFor: (t) => titleFont(t, edits.fontFile), localCopy })
  let batchBusy = false
  const watchBatches = async () => {
    if (batchBusy || !queueRef.q) return
    batchBusy = true
    try {
      for (const was of batches.running()) {
        const b = follow(was, queueRef.q.list())
        if (b !== was) batches.save(b)
        const jobs = await batchJobs(b)
        if (!batchState(b, jobs).done) continue
        for (const [id, job] of Object.entries(jobs)) if (job?.status === 'success' && !job.ranking && ranker && (await ranker.rank(id).catch(() => null))) jobs[id] = studio.getJob(id)
        const report = batchReport(b, jobs)
        const dailies = await dailiesOf(b, jobs).catch(() => null)
        batches.save({ ...b, status: 'reported', reportedAt: new Date().toISOString(), text: report.text, dailies })
        chatRoom.post(b.chatId, { kind: 'report', batchId: b.id, ...report, dailies })
        send('batches:done', { title: report.title, text: report.text })
      }
    } finally {
      batchBusy = false
    }
  }
  setInterval(() => watchBatches().catch(() => {}), 10000)
  handle('batches:list', () => batches.list().slice(0, 20))
  handle('batches:dailies', async (id) => {
    const b = batches.get(id)
    const dailies = await dailiesOf(b, await batchJobs(b))
    batches.save({ ...batches.get(id), dailies })
    return dailies
  })
  handle('files:open', async (file) => {
    if (!file || !fs.existsSync(file)) throw new Error('That file is gone.')
    const err = await shell.openPath(file)
    if (err) throw new Error(err)
    return true
  })
  handle('chat:popout', () => (openChatWindow(), true))
  // back into the app: the popped-out window closes and the main window opens its panel
  // back into the app: the chat's window closes, and then the main window opens its panel (on 'closed', so the main
  // window no longer counts the chat as popped out)
  handle('chat:dock', () => {
    if (chatWin && !chatWin.isDestroyed()) {
      dockAfterClose = true
      chatWin.close()
    } else if (win && !win.isDestroyed()) win.webContents.send('chat:docked', true)
    return true
  })
  handle('chat:popped', () => !!(chatWin && !chatWin.isDestroyed()))
  // a question from a button in the main window ("Ask to fix it") while the chat is in its own window
  handle('chat:forwardAsk', (detail) => {
    if (!chatWin || chatWin.isDestroyed()) return false
    chatWin.webContents.send('chat:ask', detail)
    chatWin.show()
    chatWin.focus()
    return true
  })
  handle('chat:pin', (on) => {
    if (chatWin && !chatWin.isDestroyed()) chatWin.setAlwaysOnTop(!!on)
    return !!on
  })
  handle('chat:setContext', (ctx) => {
    chatContext = ctx && typeof ctx === 'object' ? ctx : null
    return true
  })
  // a link in the popped-out chat (a shot, an edit, a film): the main window goes there and comes to the front
  handle('chat:openInApp', (where) => {
    if (win && !win.isDestroyed()) win.webContents.send('app:open', where), win.show(), win.focus()
    return true
  })
  // ---------- the agents' activity log (activity.js): written by the MCP server, read here ----------
  try {
    pruneActivity(DATA)
  } catch {}
  handle('activity:list', (opts = {}) => readActivity(DATA, { days: Math.min(30, Number(opts.days) || 7), who: opts.who || null, problems: !!opts.problems, limit: 400 }))
  handle('activity:undo', (undoId) => {
    const r = undoEditChange(path.join(DATA, ACTIVITY_FOLDER), String(undoId || ''), (editId, fields) => edits.save(editId, fields))
    markUndone(DATA, String(undoId))
    send('activity:changed', { at: Date.now() })
    return r
  })
  let activityWatch = null
  let activityTick = null
  const watchActivity = () => {
    try {
      fs.mkdirSync(path.join(DATA, ACTIVITY_FOLDER), { recursive: true })
      activityWatch = fs.watch(path.join(DATA, ACTIVITY_FOLDER), () => {
        clearTimeout(activityTick)
        activityTick = setTimeout(() => send('activity:changed', { at: Date.now() }), 300)
      })
    } catch {
      /* no live updates: the tab still reads the log when opened */
    }
  }
  watchActivity()
  app.on('will-quit', () => activityWatch?.close())
  handle('characters:list', async () => (await catalog?.attachVoices().catch(() => {}), studio.characters()))
  // Ready-made characters: bundled picture, saved on request (resources/characters/catalog.json).
  catalog = new CharacterCatalog({ studio, voices, resourcesDir: resourcesDir(path.join(app.getAppPath(), 'resources')) })
  handle('characters:catalog', () => catalog.list())
  handle('characters:install', (id) => catalog.install(id, (cid, p) => send('characters:progress', { id: cid, progress: p })))
  // the character bible (bible.js): one character's changes, its pictures (copied into the data folder)
  handle('characters:saveOne', (patch) => studio.saveCharacter(patch))
  handle('characters:delete', (id) => studio.deleteCharacter(id))
  handle('characters:addPictures', ({ id, files, role }) => studio.addCharacterPictures(id, files, role || null))
  handle('characters:removePicture', ({ id, pictureId }) => studio.removeCharacterPicture(id, pictureId))
  handle('projects:list', () =>
    studio.listProjects().filter((p) => !p.sequenceId && !p.trainingId && !p.tool).map((p) => {
      const jobs = studio.listJobs(p.id)
      const finals = jobs.flatMap((j) => j.outputs.filter((o) => o.kind === 'final'))
      const previews = jobs.flatMap((j) => j.outputs.filter((o) => o.kind === 'preview'))
      // the latest run's request, for Shots' filters (kind of shot, who's in it, its shape)
      const req = [...jobs].reverse().find((j) => j.plan?.request)?.plan.request || {}
      // coverPicture: the cover the person picked (Shots' Continue row); cover is the newest take, the automatic one
      const picked = p.cover && fs.existsSync(p.cover) ? p.cover : null
      // Shots' Pick a take cards (all-pages redesign): the newest run's takes side by side, what made it and how long it is
      const lastRun = [...jobs].reverse().find((j) => j.outputs.some((o) => o.kind === 'preview'))
      const newest = [...jobs].reverse().find((j) => j.plan?.engine || j.plan?.request) || {}
      const engine = newest.plan?.engine || req.engine || null
      const takes = lastRun ? lastRun.outputs.filter((o) => o.kind === 'preview' && o.url).slice(0, 4).map((o) => ({ url: o.url, candidate: o.candidate })) : []
      return { ...p, jobCount: jobs.filter((j) => j.kind === 'previews').length || jobs.length, cover: (finals.at(-1) || previews.at(-1))?.url || null, coverPicture: picked, coverPicked: !!picked, finals: finals.length, previews: previews.length, running: jobs.some((j) => jobInFlight(j)), mode: req.mode || null, character: req.character || 'none', aspect: req.aspect || null, takes, engine, seconds: newest.plan?.resolved?.seconds || null }
    })
  )
  // Sequences: shots that carry on from each other, laid back to back in an edit (Workflows → Sequences; sequence.js)
  const sequences = new Sequences({ dataDir: DATA, studio: () => studio, edits })
  handle('sequences:list', () => sequences.list())
  handle('sequences:get', (id) => sequences.refresh(id))
  handle('sequences:create', (init) => sequences.create(init))
  handle('sequences:save', (id, patch) => sequences.save(id, patch))
  handle('sequences:delete', (id) => sequences.delete(id))
  handle('sequences:assemble', (id) => sequences.assemble(id))
  const track = async (p) => {
    const job = await p
    pending.add(job.id)
    return job
  }
  handle('sequences:film', (id, index, opts) => track(sequences.film(id, index, opts)))
  // Music video: a song cut into scenes on its bars, each a shot on its own stretch of the song, laid over the
  // song as an edit (Workflows → Music video; src/service/musicvideo.js)
  const musicVideos = new MusicVideos({ dataDir: DATA, studio: () => studio, edits, queue: () => queueRef.q, ask: askWriter })
  const mvWriter = (request) => studio.writePrompt(request)
  handle('mv:list', () => musicVideos.list())
  handle('mv:get', (id) => musicVideos.refresh(id))
  handle('mv:create', async (opts) => musicVideos.view((await musicVideos.create({ ...opts, video: opts?.video || (await studio.filmEngine()) })).id))
  handle('mv:save', (id, patch) => (musicVideos.save(id, patch), musicVideos.view(id)))
  handle('mv:edit', (id, change) => (musicVideos.edit(id, change), musicVideos.view(id)))
  handle('mv:map', async (id, opts) => (await musicVideos.map(id, opts), musicVideos.view(id)))
  handle('mv:delete', (id) => musicVideos.delete(id))
  handle('mv:queuePaid', (id, opts) => musicVideos.queuePaid(id, opts))
  handle('mv:write', (id, opts) => musicVideos.writePrompts(id, opts, mvWriter))
  handle('mv:assemble', (id, opts) => musicVideos.assemble(id, opts))
  handle('mv:addRef', (id, ref) => (musicVideos.addRef(id, ref), musicVideos.view(id)))
  handle('mv:updateRef', (id, refId, patch) => (musicVideos.updateRef(id, refId, patch), musicVideos.view(id)))
  handle('mv:removeRef', (id, refId) => (musicVideos.removeRef(id, refId), musicVideos.view(id)))
  // Keyframes: pictures in order become one video moving from each to the next (Workflows → Keyframes; keyframes.js)
  const keyframes = new Keyframes({ dataDir: DATA, studio: () => studio, edits })
  handle('kf:list', () => keyframes.list())
  handle('kf:get', (id) => keyframes.refresh(id))
  handle('kf:create', async (opts) => keyframes.refresh(keyframes.create(opts).id))
  handle('kf:save', async (id, patch) => (keyframes.save(id, patch), keyframes.refresh(id)))
  handle('kf:addPictures', async (id, files) => (keyframes.addPictures(id, files), keyframes.refresh(id)))
  handle('kf:removePicture', async (id, pid) => (keyframes.removePicture(id, pid), keyframes.refresh(id)))
  handle('kf:reorder', async (id, order) => (keyframes.reorder(id, order), keyframes.refresh(id)))
  handle('kf:setSong', async (id, song) => (keyframes.setSong(id, song), keyframes.refresh(id)))
  handle('kf:delete', (id) => keyframes.delete(id))
  handle('kf:film', async (id, index, opts) => {
    const r = await keyframes.film(id, index, opts)
    for (const s of r.started) pending.add(s.jobId)
    return r
  })
  handle('kf:assemble', (id, opts) => keyframes.assemble(id, opts))
  // Animal Cam: animal videos that look filmed on a phone, as a seven-step wizard (Workflows → Animal Cam; animalcam.js)
  const animalCams = new AnimalCams({ dataDir: DATA, studio: () => studio, edits, images: () => images, ask: askWriter })
  handle('ac:list', () => animalCams.list())
  handle('ac:get', (id) => animalCams.refresh(id))
  handle('ac:create', (opts) => animalCams.view(animalCams.create(opts).id))
  handle('ac:save', (id, patch) => (animalCams.save(id, patch), animalCams.view(id)))
  handle('ac:setPhoto', (id, file) => (animalCams.setPhoto(id, file), animalCams.view(id)))
  handle('ac:setSheet', (id, file) => (animalCams.setSheet(id, file), animalCams.view(id)))
  handle('ac:makeSheet', async (id, opts) => {
    await animalCams.makeSheet(id, opts)
    return animalCams.view(id)
  })
  handle('ac:draftBeats', async (id, opts) => (await animalCams.draftBeats(id, opts), animalCams.view(id)))
  handle('ac:ideas', (id) => animalCams.ideas(id))
  handle('ac:check', (id) => animalCams.check(id))
  handle('ac:hunt', (id, opts) => track(animalCams.hunt(id, opts)))
  handle('ac:finish', (id, opts) => track(animalCams.finish(id, opts)))
  handle('ac:phone', (id) => animalCams.phoneFinish(id))
  handle('ac:assemble', (id, opts) => animalCams.assemble(id, opts))
  handle('ac:saveCharacter', (id) => (animalCams.saveAsCharacter(id), animalCams.view(id)))
  handle('ac:delete', (id) => animalCams.delete(id))
  handle('projects:get', (id) => ({ project: studio.getProject(id), jobs: studio.listJobs(id) }))
  handle('projects:rename', (id, name) => studio.renameProject(id, name))
  // a shot's cover (Shots' Continue row): a frame from the middle of each of its takes and finals, newest first
  handle('projects:setCover', (id, file) => studio.setProjectCover(id, file))
  handle('projects:coverChoices', async (id) => {
    const out = []
    const jobs = studio.listJobs(id).filter((j) => j.status === 'success').reverse()
    for (const [k, j] of jobs.entries()) {
      for (const o of (j.outputs || []).filter((x) => ['preview', 'final'].includes(x.kind))) {
        if (out.length >= 16) break
        try {
          const file = await localCopy(o)
          const len = (await edits.probe(file).catch(() => null))?.duration || 4
          const frame = await frameOf((args) => edits.run(args), file, len / 2, path.join(DATA, 'covers', 'shots', id))
          out.push({ file: frame, label: `${o.kind === 'final' ? 'Finished' : `Take ${o.candidate}`}${jobs.length > 1 ? ` · run ${jobs.length - k}` : ''}`, kind: 'frame' })
        } catch {
          // a take that can't be read gives no frame
        }
      }
    }
    return out
  })
  handle('projects:delete', (id) => studio.deleteProject(id))
  // the plan follows what the relay's model takes, so that is read first (kept for half a minute)
  handle('render:plan', async (request, finish) => (await relayTools(), studio.planRender(request, finish)))
  handle('render:planFinish', (jobId, finish) => studio.planFinishJob(jobId, finish))
  // Take ranking: after a previews run finishes, and when asked; picks teach it
  ranker = new Ranker({ studio: () => studio, ffmpeg: edits.ffmpeg, dataDir: DATA })
  handle('rank:job', async (id) => (await ranker.rank(id), studio.publicJob(studio.getJob(id))))
  handle('rank:learn', (id, candidate) => ranker.learn(id, candidate))
  // a take's longest stretch without a cut, as its own file (to an edit, or to carry on from in Continue)
  handle('rank:clean', (id, candidate, opts = {}) => cleanStretchFile({ studio, mediaTools, dir: videosDir(), jobId: id, candidate, forContinue: !!opts.forContinue }))
  reviewer = new Reviewer({ studio: () => studio, ffmpeg: edits.ffmpeg })
  handle('review:take', async (id, candidate) => (await reviewer.review(id, candidate), studio.publicJob(studio.getJob(id))))
  // a staging board in motion: a grey previs clip for <Video n> (Edge or Chrome draws it, about 3 s)
  const previs = new Previs({ resourcesDir: resourcesDir(path.join(app.getAppPath(), 'resources')), dataDir: DATA, browser: () => shinobi.browser(), ffmpeg: edits.ffmpeg })
  handle('previs:make', (opts) => previs.make(opts))
  handle('render:continuationOnly', (opts) => studio.continuationOnly(opts || {}))
  // 改视频 (VideoFix.jsx): a video or a photo changed by the relay (Studio.relayVideo); its runs are the shot projects
  // made with the tool 'videoedit'
  const watched = (job) => (pending.add(job.id), job)
  handle('relay:tools', () => relayTools({ fresh: true }))
  handle('relay:video', async (opts) => watched(await studio.relayVideo(opts)))
  handle('relay:photo', async ({ pictures, seconds, aspect, prompt, projectName, spend }) => {
    const project = studio.createProject(projectName, null, null, 'videoedit')
    try {
      return watched(await studio.generatePreviews({ projectId: project.id, mode: 'frames', prompt, seconds, aspect, spend, media: pictures.map((file) => ({ kind: 'picture', file })) }))
    } catch (err) {
      // one that may have been charged for stays in the list, saying so
      if (!err.job) studio.deleteProject(project.id)
      throw err
    }
  })
  handle('relay:runs', () =>
    studio
      .listProjects()
      .filter((p) => p.tool === 'videoedit')
      .flatMap((p) => {
        const j = studio.listJobs(p.id).at(-1)
        const out = j?.outputs?.find((o) => ['final', 'preview'].includes(o.kind))
        return j ? [{ id: j.id, projectId: p.id, name: p.name, status: j.status, error: j.explain?.title || j.error || null, file: out?.path || null, seconds: j.plan?.resolved?.seconds || null, label: j.plan?.relay?.label || '照片动起来', at: j.createdAt }] : []
      })
      .sort((a, b) => b.at.localeCompare(a.at))
  )
  handle('relay:remove', (id) => studio.deleteProject(id))
  handle('render:enhance', async (opts) => {
    const job = await studio.enhanceFinal(opts)
    pending.add(job.id)
    return job
  })
  // @ mentions: the cast (characters) and places a prompt can name, and the places themselves
  // Create's memory (createmem.js): the last setup on each side, and saved templates; in DATA, so Incognito keeps its own,
  // and Incognito's last setup is never written down (only while it's open)
  const createMem = new CreateMemory({ dataDir: DATA, keepLast: !INCOGNITO })
  handle('createmem:get', (kind) => createMem.get(kind))
  handle('createmem:saveLast', (kind, form, opts) => (createMem.saveLast(kind, form, opts), true))
  handle('createmem:saveTemplate', (kind, t) => createMem.saveTemplate(kind, t))
  handle('createmem:deleteTemplate', (kind, id) => createMem.deleteTemplate(kind, id))
  handle('cast:list', () => studio.cast.members())
  handle('cast:places', () => studio.cast.places())
  handle('cast:savePlace', (place) => studio.cast.savePlace(place))
  handle('cast:deletePlace', (id) => studio.cast.deletePlace(id))
  // About what a render would cost, and what finishing a take would
  handle('render:price', (request) => studio.priceRender(request))
  handle('render:priceFinish', (opts) => studio.priceFinish(opts))
  handle('render:previews', async (request) => {
    const job = await studio.generatePreviews(request)
    pending.add(job.id)
    return job
  })
  let queueAwake = null
  let queueTicking = false
  const runQueue = new Queue({
    dir: path.join(DATA, 'queue'),
    start: async (input, onJob) => {
      const job = await studio.generatePreviews({ ...input, onJob })
      pending.add(job.id)
      // the window follows it like any render (RenderHub.jsx), without a pop-up for each
      send('runqueue:started', job)
      return job
    },
    // the pump keeps every started run fresh; the queue only reads where each one stands
    refresh: async (id) => studio.getJob(id),
    onChange: (items) => send('runqueue:update', { items, lanes: runQueue.lanes() }),
    settle: () => {
      for (const [all, one] of [[productions, (p) => productions.settleQueued(p.id)], [musicVideos, (m) => musicVideos.settleQueued(m.id)]])
        for (const x of all.list())
          try {
            one(x)
          } catch {} // one that can't be read isn't a reason to keep the others waiting
    }
  })
  queueRef.q = runQueue
  // Select, then Delete (the Library, Shots, Create → Image's pictures and a shot's runs): bulkdelete.js plans it (what
  // goes, what stays, what's left out and why) and does it as one batch here, finding each thing again by its key.
  // Files go to the Recycle Bin; a test copy's IV_STUDIO_TEST_TRASH folder stands in for it, so a check never
  // reaches the real one. The window asks first (MultiSelect.jsx) and the typed confirm is checked again here.
  let bulkBusy = false
  const bulkTrash = TEST_COPY && process.env.IV_STUDIO_TEST_TRASH ? trashTo(process.env.IV_STUDIO_TEST_TRASH) : (p) => shell.trashItem(p)
  const bulk = () => bulkDeleter({ dataDir: DATA, studio, images, music, sounds, voices, edits, productions, queue: runQueue, trash: bulkTrash })
  handle('bulk:plan', (keys) => bulk().plan(Array.isArray(keys) ? keys : []))
  handle('bulk:delete', async ({ keys, confirm = '' } = {}) => {
    if (bulkBusy) throw new Error('A delete is still going. Wait for it to finish.')
    bulkBusy = true
    try {
      return await bulk().run(Array.isArray(keys) ? keys : [], confirm)
    } finally {
      bulkBusy = false
    }
  })
  // Settings → Space (space.js): where the disk went, and its three clean-ups. Measuring walks the folders here in the
  // main process with async file calls, so the window never freezes, and tells the window how far it got; clearing
  // moves files to the Recycle Bin (bulkTrash: a test copy's stand-in folder) after the window has shown the exact list
  // and asked. Runs an open queue item still needs are left out.
  const space = new Space({
    studio: () => studio,
    baseDir: BASE,
    incognito: INCOGNITO,
    trash: bulkTrash,
    busyJobs: () => runQueue.list().filter((i) => QUEUE_OPEN.includes(i.status)).flatMap((i) => [i.jobId, i.input?.jobId, i.projectId, i.input?.projectId].filter(Boolean))
  })
  handle('space:measure', ({ days } = {}) => space.measure({ days, onProgress: (p) => send('space:progress', p) }))
  handle('space:stop', () => space.stop())
  handle('space:plan', ({ list, days, projectId } = {}) => space.plan(list, { days, projectId }))
  handle('space:clear', ({ list, days, projectId, keys } = {}) => space.clear(list, { days, projectId, keys }))
  // after a restart, the runs already started are followed again
  for (const it of runQueue.list()) if (it.status === 'sent' && it.jobId) pending.add(it.jobId)
  async function tickQueue() {
    if (queueTicking) return
    queueTicking = true
    try {
      // the PC stays up while anything waits or runs (the screen may still turn off)
      const busy = runQueue.busy()
      if (busy && queueAwake === null) queueAwake = powerSaveBlocker.start('prevent-app-suspension')
      if (!busy && queueAwake !== null) (powerSaveBlocker.stop(queueAwake), (queueAwake = null))
      if (!busy) return
      await runQueue.refreshAll()
      await runQueue.tick()
    } finally {
      queueTicking = false
    }
  }
  setInterval(() => tickQueue().catch(() => {}), 4000)
  const queueState = () => ({ items: runQueue.list(), lanes: runQueue.lanes() })
  handle('runqueue:list', () => queueState())
  // input: Create's request for one run; opts: { price (its quote), label }. No OK here: Start all gives it.
  handle('runqueue:add', (input, opts = {}) => {
    const item = runQueue.add(input, { price: opts.price || null, label: opts.label || null })
    tickQueue().catch(() => {})
    return item
  })
  // [{ id, spend }] from the window's combined confirm, each run's own OK
  handle('runqueue:approve', (list) => {
    for (const { id, spend } of list || []) runQueue.approve(id, spend)
    tickQueue().catch(() => {})
    return queueState()
  })
  handle('runqueue:remove', (id) => (runQueue.remove(id), queueState()))
  handle('runqueue:move', (id, by) => (runQueue.move(id, by), queueState()))
  // the relay's key fixed or its balance topped up: what was held may start again
  handle('runqueue:resume', () => (runQueue.resume(), tickQueue().catch(() => {}), queueState()))
  // finished and failed runs off the list (their shots stay)
  handle('runqueue:clear', () => (runQueue.clear(), queueState()))
  handle('render:finish', async (opts) => {
    const job = await studio.finishCandidate(opts)
    pending.add(job.id)
    return job
  })
  handle('jobs:watch', (ids) => {
    for (const id of ids || []) pending.add(id)
    pump()
    return true
  })
  handle('jobs:cancel', (id) => studio.cancelJob(id))
  // which of these jobs no longer have a file (their shot or picture set was deleted): the Renders list drops them
  handle('jobs:gone', (ids) => (ids || []).filter((id) => !fs.existsSync(studio.jobFile(id))))
  handle('files:pick', async (kind) => {
    const filters = {
      picture: [{ name: 'Pictures', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
      video: [{ name: 'Videos', extensions: ['mp4', 'mov', 'webm', 'mkv'] }],
      audio: [{ name: 'Audio', extensions: ['wav', 'mp3', 'flac', 'm4a', 'ogg'] }],
      // a project's files: any picture, video or sound, several at once
      media: [{ name: 'Pictures, videos and sounds', extensions: ['png', 'jpg', 'jpeg', 'webp', 'mp4', 'mov', 'webm', 'mkv', 'm4v', 'wav', 'mp3', 'flac', 'm4a', 'ogg'] }],
      // the chat's paperclip: anything it can pass on (agentchat.js attachmentOf)
      chat: [{ name: 'Pictures, videos, sound and scripts', extensions: ATTACH_EXTENSIONS }]
    }[kind]
    const r = await dialog.showOpenDialog(win, { properties: ['openFile', ...(kind === 'picture' || kind === 'chat' || kind === 'media' ? ['multiSelections'] : [])], filters })
    return r.canceled ? [] : r.filePaths
  })
  // A path on this PC opens in Explorer. 
  handle('files:reveal', async (file) => {
    // from Incognito (Settings → Incognito → Clean exports) a clean copy is shown, without the prompt or settings
    const p = await incogData.revealable(await localCopy(file))
    shell.showItemInFolder(p)
    return p
  })
  // Report a problem (src/service/report.js): one small text file, scrubbed of anything private. The
  // window shows the exact text first; Save and Copy use that same text, kept here, so what is saved is what was read.
  // None of these send anything.
  let lastReport = null
  handle('report:make', async ({ failure = null } = {}) => {
    const f = failure && typeof failure === 'object' ? { jobId: typeof failure.jobId === 'string' ? failure.jobId : null, kind: typeof failure.kind === 'string' ? failure.kind.slice(0, 40) : null, error: typeof failure.error === 'string' ? failure.error.slice(0, 20000) : '' } : null
    const { text } = await makeReport({ studio, settings: readSettings(BASE), failure: f })
    lastReport = text
    return { text, name: reportFileName() }
  })
  handle('report:save', async () => {
    if (!lastReport) throw new Error('Make the report first.')
    const r = await dialog.showSaveDialog(win, { title: '保存问题报告', defaultPath: path.join(app.getPath('documents'), reportFileName()), filters: [{ name: '文本', extensions: ['txt'] }] })
    if (r.canceled || !r.filePath) return null
    fs.writeFileSync(r.filePath, lastReport)
    shell.showItemInFolder(r.filePath)
    return path.basename(r.filePath)
  })
  handle('report:copy', () => {
    if (!lastReport) throw new Error('Make the report first.')
    clipboard.writeText(lastReport)
    return true
  })
  handle('links:open', (url) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url)
    return true
  })

  // work this process is doing itself, which a restart would stop
  const busy = () => (edits.exports.size ? ['剪辑正在导出'] : [])
  busyNow = busy

  // ---------- Incognito ----------
  // Switching restarts the app into the other set of data (see BASE / DATA). 
  const switchIncognito = async (on) => {
    if (!!on === INCOGNITO) return { on: INCOGNITO }
    const waits = [...busy(), pending.size && '还有画面正在生成'].filter(Boolean)
    if (waits.length) throw new Error(`${waits.join('，')}，等它做完再切换。`)
    // Into Incognito: a one-use ticket that only this restart carries (startIncognito). Out of it: a plain restart.
    const ticket = on ? newIncognitoTicket() : null
    writeSettings({ incognito: !!on, incognitoTicket: ticket, incognitoOpen: null }, BASE)
    setTimeout(() => (app.relaunch({ args: incognitoArgs(process.argv.slice(1), ticket) }), app.exit(0)), 200)
    return { on: !!on, restarting: true }
  }
  handle('incognito:set', switchIncognito)
  // The guard (incognitoguard.js), before the main window so that window is hidden from capture and opens on the lock
  // page when a lock is set. Idle never counts while IV Studio's own work runs.
  guard = createGuard({
    base: BASE,
    incognitoFolder: path.join(BASE, 'incognito'),
    incognito: INCOGNITO,
    testCopy: TEST_COPY,
    canWrite: !LOCATION.missing,
    readSettings,
    writeSettings,
    mainWindow: () => win,
    chatWindow: () => chatWin,
    loadPage,
    leave: () => switchIncognito(false),
    busy: () => [...busy(), pending.size && 'a render is running'].filter(Boolean),
    handle
  })
  createWindow()
})

app.on('second-instance', () => {
  // opening IV Studio again brings back windows the panic key hid (behind the lock, if one is set)
  guard?.reveal()
  if (win) {
    if (win.isMinimized()) win.restore()
    win.focus()
  }
})
app.on('window-all-closed', () => app.quit())
// Closing IV Studio while in Incognito turns it off in the settings, so the MCP server (and anything else that
// reads them) is back in the normal data until the person switches again from inside the app.
app.on('will-quit', () => {
  if (!INCOGNITO || LOCATION.missing) return
  try {
    writeSettings({ incognito: false, incognitoTicket: null, incognitoOpen: null }, BASE)
  } catch {}
})
