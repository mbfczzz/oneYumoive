// A stand-in for Electron's main-process API, so IV Studio's own main process (../iv-studio/src/main/index.js) runs
// unchanged under plain Node on a server. Windows become browser tabs: IPC arrives over HTTP, pushes leave over
// server-sent events, and file dialogs, links and downloads are asked of the tab that made the call.
// It listens on 127.0.0.1 only and answers nothing without the token the Rust server gives it.
const { EventEmitter } = require('node:events')
const { AsyncLocalStorage } = require('node:async_hooks')
const { Readable } = require('node:stream')
const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const crypto = require('node:crypto')

const ROOT = process.env.YY_ENGINE_APP
const DATA = process.env.YY_ENGINE_DATA
const TOKEN = process.env.YY_ENGINE_TOKEN
const PORT = Number(process.env.YY_ENGINE_PORT || 0)
if (!ROOT || !DATA || !TOKEN) throw new Error('YY_ENGINE_APP, YY_ENGINE_DATA and YY_ENGINE_TOKEN must be set (the Rust server does this).')
const USER = path.join(DATA, 'user')
const EXPORTS = path.join(DATA, 'exports')
for (const d of [USER, EXPORTS]) fs.mkdirSync(d, { recursive: true })

// ---------- tabs ----------
const BOOT = crypto.randomUUID() // a tab that meets a new one loads itself again: Incognito and updates restart the engine
const tabs = new Map() // client id -> SSE response
const caller = new AsyncLocalStorage() // { client, saves: [] } of the IPC call being answered
const waiting = new Map() // dialog id -> { resolve, client }
const encode = (v) =>
  JSON.stringify(v, (_k, x) => {
    if (x && x.type === 'Buffer' && Array.isArray(x.data)) return { __bin: Buffer.from(x.data).toString('base64') }
    if (ArrayBuffer.isView(x)) return { __bin: Buffer.from(x.buffer, x.byteOffset, x.byteLength).toString('base64') }
    if (x instanceof Map) return Object.fromEntries(x)
    if (x instanceof Set) return [...x]
    return x
  })
    ?.replaceAll('ivfile://', '/studio/proto/ivfile/')
    .replaceAll('ivmedia://', '/studio/proto/ivmedia/')
const decode = (text) =>
  JSON.parse(text.replaceAll('/studio/proto/ivfile/', 'ivfile://').replaceAll('/studio/proto/ivmedia/', 'ivmedia://'), (_k, x) =>
    x && typeof x === 'object' && typeof x.__bin === 'string' ? new Uint8Array(Buffer.from(x.__bin, 'base64')) : x
  )
const push = (msg, client) => {
  const line = `data: ${encode(msg)}\n\n`
  if (client && tabs.has(client)) return void tabs.get(client).write(line)
  if (client) return
  for (const res of tabs.values()) res.write(line)
}
// to the tab whose call is running, or to every tab for something that happened on its own
const toCaller = (msg) => push(msg, caller.getStore()?.client)
const offerFile = (file) => {
  if (fs.existsSync(file) && fs.statSync(file).isFile()) toCaller({ ui: 'download', path: file, name: path.basename(file) })
  else toCaller({ ui: 'toast', text: `服务器上的位置：${file}` })
}

// ---------- app ----------
const names = { home: os.homedir(), appData: path.join(DATA, 'appdata'), userData: USER, temp: os.tmpdir(), videos: path.join(DATA, 'videos'), documents: EXPORTS, downloads: EXPORTS, desktop: EXPORTS, music: EXPORTS, pictures: EXPORTS, logs: path.join(DATA, 'logs') }
const app = new EventEmitter()
let quitting = false
const leave = (code = 0) => {
  if (quitting) return
  quitting = true
  const e = { preventDefault() {}, defaultPrevented: false }
  for (const ev of ['before-quit', 'will-quit', 'quit']) try { app.emit(ev, e) } catch {}
  setTimeout(() => process.exit(code), 100)
}
const RELAUNCH = path.join(USER, 'relaunch-args.json')
Object.assign(app, {
  isPackaged: false,
  getVersion: () => JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version,
  getName: () => 'IV Studio',
  getAppPath: () => ROOT,
  getPath: (n) => names[n] || DATA,
  setPath: (n, p) => (fs.mkdirSync(p, { recursive: true }), (names[n] = p)),
  whenReady: () => Promise.resolve(),
  isReady: () => true,
  requestSingleInstanceLock: () => true,
  releaseSingleInstanceLock: () => {},
  setAsDefaultProtocolClient: () => false,
  setAppUserModelId: () => {},
  setLoginItemSettings: () => {},
  getLoginItemSettings: () => ({ openAtLogin: false }),
  getLocale: () => 'zh-CN',
  getGPUInfo: async () => ({ gpuDevice: [] }),
  // The Rust server starts this process again when it ends; the arguments wait in a file for that start (run.cjs).
  relaunch: (o = {}) => fs.writeFileSync(RELAUNCH, JSON.stringify(o.args || process.argv.slice(1)), { mode: 0o600 }),
  quit: () => leave(0),
  exit: (c) => leave(c),
  focus: () => {}
})
process.on('SIGTERM', () => leave(0))

// ---------- windows ----------
// Anything a real window can do that a tab can't (capture protection, title bar colours) is accepted and ignored.
const loose = (target) => new Proxy(target, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : typeof k === 'string' ? () => undefined : undefined) })
const windows = new Set()
class Window extends EventEmitter {
  constructor(opts = {}) {
    super()
    this.opts = opts
    this.gone = false
    this.url = ''
    const contents = new EventEmitter()
    Object.assign(contents, {
      send: (channel, payload) => push({ channel, payload }),
      getURL: () => this.url,
      getZoomFactor: () => 1,
      isAudioMuted: () => false,
      isDestroyed: () => this.gone,
      setWindowOpenHandler: () => {},
      // the lock page and the app page are two documents: every tab loads itself again
      reload: () => push({ ui: 'reload' }),
      executeJavaScript: async () => undefined
    })
    this.webContents = loose(contents)
    windows.add(this)
    const self = loose(this)
    setImmediate(() => (app.emit('browser-window-created', {}, self), this.emit('ready-to-show')))
    return self
  }
  async loadFile(_f, { hash, query } = {}) {
    const before = this.url
    const lock = query?.guard === 'lock'
    this.url = `app:///index.html${lock ? '?guard=lock' : ''}${hash ? `#${hash}` : ''}`
    if (hash) toCaller({ ui: 'open', url: `/studio/#${hash}` })
    else if (before && before !== this.url) push({ ui: 'goto', url: `/studio/${lock ? '?guard=lock' : ''}` })
  }
  async loadURL(u) { this.url = u }
  isDestroyed() { return this.gone }
  isVisible() { return tabs.size > 0 }
  isFocused() { return tabs.size > 0 }
  isMinimized() { return false }
  isMaximized() { return false }
  isFullScreen() { return false }
  isContentProtected() { return false }
  getBounds() { return { x: 0, y: 0, width: 1380, height: 900 } }
  getNormalBounds() { return this.getBounds() }
  getContentSize() { return [1380, 900] }
  getSize() { return [1380, 900] }
  getTitle() { return this.opts.title || 'IV Studio' }
  setFullScreen(on) { toCaller({ ui: 'fullscreen', on: !!on }) }
  close() { this.destroy() }
  destroy() {
    if (this.gone) return
    this.gone = true
    windows.delete(this)
    this.emit('closed')
  }
  static getAllWindows() { return [...windows].map(loose) }
  static getFocusedWindow() { return [...windows].map(loose)[0] || null }
  static fromWebContents() { return [...windows].map(loose)[0] || null }
}

// ---------- IPC ----------
const handlers = new Map()
const ipcMain = Object.assign(new EventEmitter(), { handle: (c, fn) => handlers.set(c, fn), removeHandler: (c) => handlers.delete(c) })
// who makes the call being answered (the Rust server says so, after its own login check)
ipcMain.person = () => caller.getStore()?.user || null
// to that person's own tabs, and nobody else's
ipcMain.sendTo = (user, channel, payload) => { for (const [id, res] of tabs) if (res.person === user) push({ channel, payload }, id) }
// The members' assistant (iv-studio/src/main/mate.js) is heard on a line of its own: nothing that is said to the studio's
// tabs is ever written to it, and each member gets only what is told to them.
const mates = new Set() // SSE responses, each with its .person
ipcMain.tellMate = (user, msg) => { for (const res of mates) if (res.person === user) res.write(`data: ${JSON.stringify(msg)}\n\n`) }
async function invoke(client, channel, args, user = null) {
  const fn = handlers.get(channel)
  if (!fn) return { ok: false, error: `No handler for ${channel}` }
  const ctx = { client, user, saves: [] }
  return caller.run(ctx, async () => {
    const r = await fn({ sender: null }, ...args)
    // a file saved through a Save dialog in this call goes to the person's own computer as a download
    for (const f of ctx.saves) if (fs.existsSync(f)) push({ ui: 'download', path: f, name: path.basename(f) }, client)
    return r
  })
}

// ---------- dialogs ----------
const askTab = (msg) =>
  new Promise((resolve) => {
    const client = caller.getStore()?.client
    if (!client || !tabs.has(client)) return resolve(null)
    const id = crypto.randomUUID()
    waiting.set(id, { resolve, client })
    push({ ...msg, id }, client)
  })
const uniqueIn = (dir, name) => {
  const { name: n, ext } = path.parse(path.basename(name || 'export'))
  let f = path.join(dir, n + ext)
  for (let i = 2; fs.existsSync(f); i++) f = path.join(dir, `${n} (${i})${ext}`)
  return f
}
const optsOf = (a, b) => (b === undefined ? a : b) || {}
const dialog = {
  async showOpenDialog(a, b) {
    const o = optsOf(a, b)
    const props = o.properties || ['openFile']
    const paths = await askTab({ ui: 'pick', title: o.title || null, folder: props.includes('openDirectory'), multiple: props.includes('multiSelections'), start: o.defaultPath || null, extensions: (o.filters || []).flatMap((f) => f.extensions || []).filter((x) => x !== '*') })
    return paths?.length ? { canceled: false, filePaths: paths } : { canceled: true, filePaths: [] }
  },
  async showSaveDialog(a, b) {
    const f = uniqueIn(EXPORTS, optsOf(a, b).defaultPath)
    caller.getStore()?.saves.push(f)
    return { canceled: false, filePath: f }
  },
  async showMessageBox(a, b) {
    const o = optsOf(a, b)
    const n = await askTab({ ui: 'ask', message: o.message, detail: o.detail || '', buttons: o.buttons || ['OK'] })
    return { response: Number.isInteger(n) ? n : o.cancelId ?? 0, checkboxChecked: false }
  },
  // nobody can be asked synchronously here: the safe (cancel) answer
  showMessageBoxSync: (a, b) => optsOf(a, b).cancelId ?? 0,
  showErrorBox: (t, m) => toCaller({ ui: 'toast', text: `${t}: ${m}` })
}

// ---------- shell, clipboard, notifications ----------
const TRASH = path.join(DATA, 'trash')
const shell = {
  openExternal: async (url) => /^(https?|mailto):/i.test(url) && toCaller({ ui: 'open', url }),
  openPath: async (p) => (fs.existsSync(p) ? (offerFile(p), '') : 'File not found'),
  showItemInFolder: (p) => {
    const ctx = caller.getStore()
    if (!ctx?.saves.includes(p)) offerFile(p) // a saved file is already on its way
  },
  async trashItem(p) {
    const to = path.join(TRASH, `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`)
    await fs.promises.mkdir(to, { recursive: true })
    const dest = path.join(to, path.basename(p))
    await fs.promises.rename(p, dest).catch(async (e) => {
      if (e.code !== 'EXDEV') throw e
      await fs.promises.cp(p, dest, { recursive: true })
      await fs.promises.rm(p, { recursive: true })
    })
  },
  readShortcutLink: () => { throw new Error('No shortcuts here') }
}
const clipboard = { writeText: (text) => toCaller({ ui: 'copy', text }), readText: () => '' }
class Notification extends EventEmitter {
  constructor(o) { super(); this.o = o }
  static isSupported() { return true }
  show() { push({ ui: 'toast', text: [this.o.title, this.o.body].filter(Boolean).join(' · ') }) }
  close() {}
}

// ---------- secrets ----------
// API keys are sealed with AES-256-GCM. The key is the server's own (0600, beside its database), so a copied IV Studio
// data folder alone doesn't give them away; someone who can read the whole server account can.
const KEY = crypto.createHash('sha256').update(String(process.env.YY_ENGINE_SECRET || '')).digest()
const safeStorage = {
  isEncryptionAvailable: () => !!process.env.YY_ENGINE_SECRET,
  getSelectedStorageBackend: () => 'yyccy_server_key',
  encryptString(text) {
    const iv = crypto.randomBytes(12)
    const c = crypto.createCipheriv('aes-256-gcm', KEY, iv)
    const body = Buffer.concat([c.update(text, 'utf8'), c.final()])
    return Buffer.concat([iv, c.getAuthTag(), body])
  },
  decryptString(buf) {
    const d = crypto.createDecipheriv('aes-256-gcm', KEY, buf.subarray(0, 12))
    d.setAuthTag(buf.subarray(12, 28))
    return Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString('utf8')
  }
}

const protocols = new Map()
const protocol = { registerSchemesAsPrivileged() {}, handle: (s, fn) => protocols.set(s, fn), unhandle: (s) => protocols.delete(s) }
const area = { x: 0, y: 0, width: 1920, height: 1080 }
const display = { id: 1, bounds: area, workArea: area, scaleFactor: 1 }
const screen = Object.assign(new EventEmitter(), { getAllDisplays: () => [display], getPrimaryDisplay: () => display, getDisplayMatching: () => display, getCursorScreenPoint: () => ({ x: 0, y: 0 }) })
let blockers = 0
const powerSaveBlocker = { start: () => ++blockers, stop: () => {}, isStarted: () => false }
const Menu = { setApplicationMenu() {}, buildFromTemplate: () => ({ popup() {} }) }
// Local only: IV Studio also guards its own fetch; the browser's side is held by the page's Content-Security-Policy
const session = { defaultSession: { webRequest: { onBeforeRequest() {} } } }
const globalShortcut = { register: () => false, unregister() {}, unregisterAll() {}, isRegistered: () => false }
const systemPreferences = loose({ canPromptTouchID: () => false })

// ---------- the bridge ----------
const same = (a, b) => { const x = Buffer.from(String(a || '')), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y) }
const body = async (req) => { const parts = []; for await (const c of req) parts.push(c); return Buffer.concat(parts).toString('utf8') }
const json = (res, code, text) => (res.writeHead(code, { 'content-type': 'application/json' }), res.end(text))
const server = http.createServer(async (req, res) => {
  try {
    if (!same(req.headers['x-engine-token'], TOKEN)) return json(res, 403, '{"error":"forbidden"}')
    const u = new URL(req.url, 'http://engine')
    if (u.pathname === '/health') return json(res, 200, JSON.stringify({ ok: true, channels: handlers.size, tabs: tabs.size, version: app.getVersion() }))
    if (u.pathname === '/channels') return json(res, 200, JSON.stringify([...handlers.keys()].sort()))
    if (u.pathname === '/events') {
      const id = u.searchParams.get('client')
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' })
      res.write(`data: ${JSON.stringify({ ui: 'boot', id: BOOT })}\n\n`)
      tabs.get(id)?.end()
      tabs.set(id, res)
      res.person = req.headers['x-yy-user'] || null
      const beat = setInterval(() => res.write(': beat\n\n'), 20000)
      req.on('close', () => {
        clearInterval(beat)
        if (tabs.get(id) !== res) return
        tabs.delete(id)
        // whoever waits for this tab to do something need not (chat.js); a dropped line that comes back says so itself
        setTimeout(() => { if (!tabs.has(id)) ipcMain.gone?.(id) }, 2500)
        // a closed tab answers its open dialogs with Cancel (a reconnect within 5 s keeps them)
        setTimeout(() => { if (!tabs.has(id)) for (const [k, w] of waiting) if (w.client === id) (waiting.delete(k), w.resolve(null)) }, 5000)
      })
      return
    }
    if (u.pathname === '/mate/events') {
      res.person = req.headers['x-yy-user']
      if (!res.person) return json(res, 403, '{"error":"forbidden"}')
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' })
      res.write('retry: 1000\ndata: {"type":"hello"}\n\n')
      mates.add(res)
      const beat = setInterval(() => res.write(': beat\n\n'), 20000)
      // the browser opens it again by itself, and the login is looked at again
      const renew = setTimeout(() => res.end(), 10 * 60 * 1000)
      return void req.on('close', () => { clearInterval(beat); clearTimeout(renew); mates.delete(res) })
    }
    if (req.method === 'POST' && u.pathname === '/ipc') {
      const { client, channel, args } = decode(await body(req))
      return json(res, 200, encode(await invoke(client, channel, args || [], req.headers['x-yy-user'] || null)) ?? 'null')
    }
    if (req.method === 'POST' && u.pathname === '/reply') {
      const { id, value } = decode(await body(req))
      const w = waiting.get(id)
      if (w) (waiting.delete(id), w.resolve(value))
      return json(res, 200, '{"ok":true}')
    }
    const m = /^\/proto\/(ivfile|ivmedia)\/([a-z]+)\/$/.exec(u.pathname)
    if (m && protocols.has(m[1])) {
      const r = await protocols.get(m[1])(new Request(`${m[1]}://${m[2]}/${u.search}`, { headers: req.headers.range ? { range: req.headers.range } : {} }))
      const h = {}
      for (const k of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'cache-control']) if (r.headers.get(k)) h[k] = r.headers.get(k)
      res.writeHead(r.status, h)
      if (!r.body) return res.end()
      const stream = Readable.fromWeb(r.body)
      stream.on('error', () => res.destroy())
      res.on('close', () => stream.destroy())
      return stream.pipe(res)
    }
    json(res, 404, '{"error":"not found"}')
  } catch (err) {
    if (res.headersSent) return res.destroy()
    json(res, 500, JSON.stringify({ ok: false, error: err.message }))
  }
})
server.listen(PORT, '127.0.0.1', () => console.log(`engine ready on ${server.address().port}`))

module.exports = { app, BrowserWindow: Window, clipboard, dialog, ipcMain, Menu, Notification, powerSaveBlocker, protocol, safeStorage, screen, shell, session, globalShortcut, systemPreferences, nativeImage: { createFromPath: () => ({}) } }
