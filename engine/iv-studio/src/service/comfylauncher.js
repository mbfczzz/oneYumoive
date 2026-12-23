// Starting ComfyUI from IV Studio (Settings → ComfyUI, the title bar's Start button, and on launch when
// "Start ComfyUI when IV Studio opens" is on). It starts the person's own launcher, the same thing they'd
// double-click, and waits until ComfyUI answers. (A PC with no ComfyUI can get the official portable build from
// Setup: comfyinstall.js. That one is then started the same way, from its run_nvidia_gpu.bat.)
// A launcher is a shortcut (.lnk), a portable install's .bat, or the ComfyUI Desktop app's .exe. On Linux it's a
// shell script beside ComfyUI, or ComfyUI's main.py, run with the venv's Python. On a Mac it's also the ComfyUI
// Desktop app (ComfyUI.app), opened as Finder would.
import { execFile, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const LAUNCHABLE = /\.(lnk|bat|cmd|exe)$/i
const LINUX_LAUNCHABLE = /\.(sh|py|AppImage)$/i
const MAC_LAUNCHABLE = /\.(sh|py|app)$/i
export const launchable = (platform = process.platform) => (platform === 'win32' ? LAUNCHABLE : platform === 'darwin' ? MAC_LAUNCHABLE : LINUX_LAUNCHABLE)

// Only a ComfyUI on this PC can be started from here.
export function isLocalUrl(url) {
  try {
    return ['localhost', '127.0.0.1', '[::1]', '::1'].includes(new URL(url).hostname)
  } catch {
    return false
  }
}

const list = (dir) => {
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return []
  }
}

// The launchers on this PC, best first: shortcuts on the desktop or in the Start menu (how most people
// start it, with their own flags), the ComfyUI Desktop app, then portable installs' run_nvidia_gpu.bat.
export function findLaunchers({ env = process.env, drives = ['C', 'D', 'E', 'F', 'G', 'H'], platform = process.platform, home: homeDir } = {}) {
  const found = []
  const add = (p, kind) => {
    if (fs.existsSync(p) && !found.some((f) => f.path.toLowerCase() === p.toLowerCase())) found.push({ path: p, kind, label: path.basename(p) })
  }
  if (platform !== 'win32') {
    const home = homeDir || env.HOME || os.homedir()
    // the ComfyUI Desktop app first on a Mac (most Mac installs)
    if (platform === 'darwin') for (const apps of ['/Applications', path.join(home, 'Applications')]) add(path.join(apps, 'ComfyUI.app'), 'desktop app')
    // ComfyUI folders in the home folder, Downloads or /opt, one level down: their best launcher each
    for (const root of [home, path.join(home, 'Downloads'), path.join(home, 'ai'), '/opt']) {
      for (const e of list(root)) {
        if (!e.isDirectory() || !/comfy/i.test(e.name)) continue
        const dir = path.join(root, e.name)
        if (isComfyFolder(dir)) for (const l of launchersIn(dir, platform).slice(0, 1)) add(l.path, 'portable')
      }
    }
    return found
  }
  const home = env.USERPROFILE || os.homedir()
  const desktops = [path.join(home, 'Desktop'), env.OneDrive && path.join(env.OneDrive, 'Desktop'), env.PUBLIC && path.join(env.PUBLIC, 'Desktop')].filter(Boolean)
  const startMenus = [env.APPDATA && path.join(env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs'), env.ProgramData && path.join(env.ProgramData, 'Microsoft', 'Windows', 'Start Menu', 'Programs')].filter(Boolean)
  for (const dir of desktops) for (const e of list(dir)) if (e.isFile() && /comfy/i.test(e.name) && LAUNCHABLE.test(e.name)) add(path.join(dir, e.name), 'shortcut')
  for (const dir of startMenus) {
    for (const e of list(dir)) {
      if (e.isFile() && /comfy/i.test(e.name) && LAUNCHABLE.test(e.name)) add(path.join(dir, e.name), 'shortcut')
      if (e.isDirectory() && /comfy/i.test(e.name)) for (const f of list(path.join(dir, e.name))) if (f.isFile() && /comfy/i.test(f.name) && /\.lnk$/i.test(f.name)) add(path.join(dir, e.name, f.name), 'shortcut')
    }
  }
  if (env.LOCALAPPDATA) for (const sub of ['@comfyorgcomfyui-electron', 'ComfyUI']) add(path.join(env.LOCALAPPDATA, 'Programs', sub, 'ComfyUI.exe'), 'desktop app')
  // portable installs: a ComfyUI folder at the top of a drive or in the home folder, one or two levels down
  const roots = [...drives.map((d) => `${d}:\\`), home, path.join(home, 'Downloads')]
  for (const root of roots) {
    for (const e of list(root)) {
      if (!e.isDirectory() || !/comfy/i.test(e.name)) continue
      const dir = path.join(root, e.name)
      for (const bat of ['run_nvidia_gpu.bat', 'run_cpu.bat']) add(path.join(dir, bat), 'portable')
    }
  }
  return found
}

// A ComfyUI folder the person picked (Settings → ComfyUI): a portable install (ComfyUI\main.py beside its
// run_*.bat files), a plain ComfyUI checkout (main.py), or the Desktop app's folder (ComfyUI.exe).
export function isComfyFolder(dir) {
  return ['ComfyUI/main.py', 'main.py', 'ComfyUI.exe'].some((f) => fs.existsSync(path.join(dir, f)))
}

// The things in that folder that start ComfyUI, best first: GPU .bat files (run_nvidia_gpu.bat before its
// variants), then other .bat/.cmd files, ComfyUI.exe, and CPU-only last.
export function launchersIn(dir, platform = process.platform) {
  if (platform !== 'win32') {
    // shell scripts first (they carry the person's own flags), GPU before CPU, then main.py itself
    const rank = (name) => (/gpu|nvidia|cuda/i.test(name) ? 0 : /cpu/i.test(name) ? 2 : 1)
    const scripts = list(dir)
      .filter((e) => e.isFile() && /\.sh$/i.test(e.name))
      .map((e) => e.name)
      .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
      .map((name) => ({ path: path.join(dir, name), kind: 'folder', label: name }))
    const main = ['main.py', 'ComfyUI/main.py'].map((f) => path.join(dir, f)).find((f) => fs.existsSync(f))
    return main ? [...scripts, { path: main, kind: 'folder', label: path.relative(dir, main) }] : scripts
  }
  const rank = (name) => (/^run_nvidia_gpu\.bat$/i.test(name) ? 0 : /gpu/i.test(name) ? 1 : /cpu/i.test(name) ? 4 : /\.exe$/i.test(name) ? 2 : 3)
  return list(dir)
    .filter((e) => e.isFile() && (/\.(bat|cmd)$/i.test(e.name) || /^ComfyUI\.exe$/i.test(e.name)))
    .map((e) => e.name)
    .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
    .map((name) => ({ path: path.join(dir, name), kind: 'folder', label: name }))
}

// The launcher IV Studio uses: the one picked in Settings, else the best one in the ComfyUI folder picked there,
// else the best one found on this PC. s: IV Studio's settings ({ comfyLauncher, comfyFolder }).
export function launcherFor(s = {}) {
  if (s.comfyLauncher && fs.existsSync(s.comfyLauncher)) return s.comfyLauncher
  if (s.comfyFolder && fs.existsSync(s.comfyFolder)) return launchersIn(s.comfyFolder)[0]?.path || null
  return findLaunchers()[0]?.path || null
}

// The folder a launcher's ComfyUI keeps its models in, to measure the right drive before ComfyUI is running.
// A shortcut is followed to its target (readLink: Electron's shell.readShortcutLink); the Desktop app keeps its
// ComfyUI wherever its installer was pointed (basePath in its config.json); a .bat, .sh or main.py lives in it.
export function comfyHome(file, { readLink = null, appData = process.env.APPDATA || '', home = os.homedir(), platform = process.platform } = {}) {
  if (!file) return null
  if (/\.lnk$/i.test(file)) {
    let target = null
    try {
      target = readLink?.(file)?.target || null
    } catch {}
    return target && !/\.lnk$/i.test(target) ? comfyHome(target, { readLink, appData, home, platform }) : null
  }
  if (isDesktopLauncher(file)) {
    const conf = platform === 'darwin' ? path.join(home, 'Library', 'Application Support', 'ComfyUI', 'config.json') : path.join(appData, 'ComfyUI', 'config.json')
    try {
      const base = JSON.parse(fs.readFileSync(conf, 'utf8')).basePath
      return base && fs.existsSync(base) ? base : null
    } catch {
      return null
    }
  }
  return path.dirname(file)
}

// The ComfyUI Desktop app updates ComfyUI and ComfyUI-Manager itself (comfyupdate.js updates only its node packs).
// the file name, whichever OS wrote the path (a Windows path read on Linux or a Mac keeps its backslashes)
export const isDesktopLauncher = (file) => !!file && /^ComfyUI\.(exe|app)$/i.test(String(file).split(/[\\/]/).pop())

// ---------- a ComfyUI that is already starting ----------
// ComfyUI answers only once it has loaded (often a minute or more), so "nothing answers" doesn't mean "not
// running". Before starting one, IV Studio looks for a ComfyUI of the same install that is already running but
// not answering yet (another IV Studio window, one closed and reopened while ComfyUI booted, or one started by
// hand), and waits for it instead of starting a second.

// The processes that could be a ComfyUI: Python running main.py, or the Desktop app. [{ pid, exe, cmd }]
export async function comfyProcesses({ platform = process.platform, run = execFileText } = {}) {
  try {
    if (platform === 'win32') {
      const ps = "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match 'main\\.py' -or $_.Name -eq 'ComfyUI.exe' } | Select-Object ProcessId,ExecutablePath,CommandLine,@{n='Started';e={([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds()}} | ConvertTo-Json -Compress"
      const out = (await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps])).trim()
      if (!out) return []
      const list = [].concat(JSON.parse(out))
      return list.map((p) => ({ pid: p.ProcessId, exe: p.ExecutablePath || '', cmd: p.CommandLine || '', ...(Number(p.Started) ? { startedAt: Number(p.Started) } : {}) }))
    }
    const out = await run('ps', ['-axo', 'pid=,etime=,command='])
    const now = Date.now()
    return out
      .split('\n')
      .map((l) => l.trim().match(/^(\d+)\s+(?:([\d:-]+)\s+)?(.*)$/))
      .filter(Boolean)
      .map(([, pid, etime, cmd]) => ({ pid: Number(pid), exe: cmd.split(/\s+/)[0], cmd, ...(elapsedMs(etime) == null ? {} : { startedAt: now - elapsedMs(etime) }) }))
      .filter((p) => /main\.py\b/.test(p.cmd) || /ComfyUI\.app\/Contents\/MacOS\//.test(p.cmd))
  } catch {
    return [] // can't tell: IV Studio starts ComfyUI as before
  }
}

// ps's etime ([[dd-]hh:]mm:ss) in milliseconds, or null
export function elapsedMs(etime) {
  const m = /^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)$/.exec(String(etime || '').trim())
  if (!m) return null
  const [, d = 0, h = 0, min, sec] = m
  return (((Number(d) * 24 + Number(h)) * 60 + Number(min)) * 60 + Number(sec)) * 1000
}

// ---------- a hung ComfyUI ----------
// Its process is running but nothing answers at its address (connection refused), and it isn't one still starting:
// it has run for HUNG_AFTER_MS and IV Studio didn't just launch it. Seen on Windows when ComfyUI's server stops
// taking new connections (Python's "Accept failed on a socket") while the program keeps running; Start ComfyUI then
// waited 6 minutes on it as if it were starting. proc: sameComfy's process; launchedAt: recentLaunch's answer.
// Returns { pid, minutes } or null.
export const HUNG_AFTER_MS = 3 * 60 * 1000
export function hungComfy(proc, { now = Date.now(), launchedAt = null, after = HUNG_AFTER_MS } = {}) {
  if (!proc?.pid || !proc.startedAt || launchedAt) return null
  const age = now - proc.startedAt
  return age >= after ? { pid: proc.pid, minutes: Math.floor(age / 60000) } : null
}
export const HUNG_MESSAGE = 'ComfyUI is running but has stopped answering. Restart it to fix that; anything it was rendering stops.'

// Until that process has ended (true), or false after timeoutMs. list: stands in for comfyProcesses in tests.
export async function waitExit(pid, { timeoutMs = 30000, every = 1000, list = comfyProcesses } = {}) {
  const t0 = Date.now()
  while (Date.now() - t0 < timeoutMs) {
    if (!(await list()).some((p) => p.pid === pid)) return true
    await new Promise((r) => setTimeout(r, every))
  }
  return false
}

const execFileText = (cmd, args) =>
  new Promise((resolve, reject) => execFile(cmd, args, { windowsHide: true, timeout: 20000, maxBuffer: 8 << 20 }, (err, out) => (err ? reject(err) : resolve(String(out)))))

// The port a ComfyUI command line listens on: its --port, else ComfyUI's default.
export const portOf = (cmd) => Number((/--port[=\s]+(\d+)/.exec(cmd || '') || [])[1]) || 8188

// The ComfyUI process that would answer at this address, or null: a main.py on the same port that is this install's
// (its Python or path is in the launcher's folder, from comfyHome) or mentions ComfyUI. Two ComfyUIs can't share a
// port, so starting another there would fail anyway. The Desktop app is matched by its own program, whatever its port.
export function sameComfy(procs, { home = null, url = 'http://127.0.0.1:8188', launcher = null } = {}) {
  const norm = (p) => String(p || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
  const h = norm(home)
  let port = 8188
  try {
    port = Number(new URL(url).port) || 8188
  } catch {}
  const desktop = isDesktopLauncher(launcher)
  const app = (p) => desktop && /(^|\/)comfyui\.(exe|app)/.test(norm(p.exe) + ' ' + norm(p.cmd)) && !/main\.py/.test(norm(p.cmd))
  const onPort = (p) => /main\.py/.test(norm(p.cmd)) && (desktop || portOf(p.cmd) === port)
  const mine = (p) => !!h && (norm(p.exe).startsWith(h + '/') || norm(p.cmd).includes(h + '/'))
  // this install's own first, then any ComfyUI on that port
  return procs.find(app) || procs.find((p) => onPort(p) && mine(p)) || procs.find((p) => onPort(p) && /comfy/.test(norm(p.exe) + ' ' + norm(p.cmd))) || null
}

// IV Studio notes when it last started ComfyUI (a launcher's Python takes a moment to appear), so a window
// opened straight after doesn't start another in that gap.
export const LAUNCH_GRACE_MS = 90 * 1000
export function recentLaunch(file, now = Date.now()) {
  try {
    const at = JSON.parse(fs.readFileSync(file, 'utf8')).at
    return now - at < LAUNCH_GRACE_MS ? at : null
  } catch {
    return null
  }
}
export function noteLaunch(file, launcher, now = Date.now()) {
  try {
    fs.writeFileSync(file, JSON.stringify({ at: now, launcher }))
  } catch {}
}

// Starts a launcher as a double-click would, in its own window, so ComfyUI keeps running when IV Studio
// closes. Through PowerShell's Start-Process (the Windows shell), not as IV Studio's child: a child process
// inherits IV Studio's open sockets and keeps them after IV Studio quits. A .bat or .exe starts in its own
// folder (portable installs use paths relative to it); a shortcut keeps its own "Start in" folder.
// (explorer.exe <file> is not an option: it starts a .bat in C:\Windows\System32.)
// On Linux it starts in its own session (setsid), so it outlives IV Studio, with its output in a log file.
export function launch(file, { platform = process.platform, logFile = path.join(os.tmpdir(), 'iv-studio-comfyui.log') } = {}) {
  if (!file || !fs.existsSync(file)) throw new Error('That ComfyUI launcher no longer exists. Pick it again in Settings → ComfyUI.')
  if (platform === 'darwin' && /\.app$/i.test(file)) {
    // an app bundle opens through Launch Services, as a double-click in Finder does, and outlives IV Studio
    spawn('open', ['-a', file], { detached: true, stdio: 'ignore' }).unref()
    return { command: 'open', args: ['-a', file] }
  }
  if (platform !== 'win32') {
    if (!launchable(platform).test(file)) throw new Error(platform === 'darwin' ? 'Pick ComfyUI.app, a .sh script or ComfyUI’s main.py to start ComfyUI with.' : 'Pick a .sh script or ComfyUI’s main.py to start ComfyUI with.')
    const [cmd, args] = linuxCommand(file)
    const log = fs.openSync(logFile, 'a')
    spawn(cmd, args, { cwd: path.dirname(file), detached: true, stdio: ['ignore', log, log] }).unref()
    fs.closeSync(log)
    return { command: cmd, args, log: logFile }
  }
  if (!LAUNCHABLE.test(file)) throw new Error('Pick a shortcut, a .bat file or ComfyUI.exe to start ComfyUI with.')
  const q = (s) => `'${s.replace(/'/g, "''")}'`
  const where = /\.lnk$/i.test(file) ? '' : ` -WorkingDirectory ${q(path.dirname(file))}`
  // not detached: a detached (console-less) PowerShell starts nothing. It exits as soon as Start-Process
  // returns, and ComfyUI, started by the shell, outlives it and IV Studio.
  spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `Start-Process -FilePath ${q(file)}${where}`], { stdio: 'ignore', windowsHide: true }).unref()
}

// What runs a Linux launcher: bash for a script, the install's own venv Python for main.py (python3 when it has none).
export function linuxCommand(file) {
  if (/\.sh$/i.test(file)) return ['bash', [file]]
  if (/\.py$/i.test(file)) {
    const dir = path.dirname(file)
    const venvs = [dir, path.dirname(dir)].flatMap((d) => ['venv', '.venv', 'env'].map((v) => path.join(d, v, 'bin', 'python')))
    return [venvs.find((p) => fs.existsSync(p)) || 'python3', [file]]
  }
  return [file, []]
}

// 'up' when ComfyUI answers at url, 'busy' when something there took the connection but didn't answer in time (a
// ComfyUI loading models, rendering or short on memory holds its server up for seconds), 'down' when nothing listens.
// A refused connection comes back at once, so a timeout means it's there: never start a second ComfyUI over it.
export async function comfyState(url, timeoutMs = 3000) {
  try {
    const res = await fetch(`${url.replace(/\/$/, '')}/system_stats`, { signal: AbortSignal.timeout(timeoutMs) })
    return res.ok ? 'up' : 'down'
  } catch (err) {
    return err.name === 'TimeoutError' || err.name === 'AbortError' ? 'busy' : 'down'
  }
}

// True when ComfyUI is at url, answering or busy.
export const comfyUp = async (url, timeoutMs = 3000) => (await comfyState(url, timeoutMs)) !== 'down'

// The ports a ComfyUI on this PC usually has: its own default, the ComfyUI Desktop app's, and the next few that
// launchers (and a second copy) pick.
export const COMFY_PORTS = [8188, 8000, 8189, 8190, 8001, 8288]

// When nothing answers at a local url: the address of a ComfyUI that answers on another usual port of this PC, or
// null. Only a reply that reads as ComfyUI's own /system_stats counts.
export async function findComfyElsewhere(url, { ports = COMFY_PORTS, timeoutMs = 2500 } = {}) {
  if (!isLocalUrl(url)) return null
  let u
  try {
    u = new URL(url)
  } catch {
    return null
  }
  const here = Number(u.port || (u.protocol === 'https:' ? 443 : 80))
  const tries = ports
    .filter((p) => p !== here)
    .map(async (p) => {
      const at = `http://127.0.0.1:${p}`
      const res = await fetch(`${at}/system_stats`, { signal: AbortSignal.timeout(timeoutMs) })
      const j = await res.json()
      if (!res.ok || !j?.system || !Array.isArray(j.devices)) throw new Error('not ComfyUI')
      return at
    })
  return Promise.any(tries).catch(() => null)
}

// Waits until ComfyUI answers (a first start with custom nodes can take a few minutes). signal: an AbortSignal
// that stops the wait (Stop waiting / Check again, GitHub #50: a launcher that asks something before it starts
// ComfyUI kept Start ComfyUI greyed out for the whole 6 minutes); it then throws an error with code 'stopped'.
// up: stands in for comfyUp in tests.
export const STOPPED_WAITING = 'Stopped waiting for ComfyUI. If its window is asking you something, answer it, then press Check again; or press Start ComfyUI to start it again.'
export async function waitUp(url, { timeoutMs = 6 * 60 * 1000, every = 2000, signal = null, up = comfyUp } = {}) {
  const t0 = Date.now()
  const stopped = () => Object.assign(new Error(STOPPED_WAITING), { code: 'stopped' })
  while (Date.now() - t0 < timeoutMs) {
    if (signal?.aborted) throw stopped()
    if (await up(url)) return { seconds: Math.round((Date.now() - t0) / 1000) }
    if (signal?.aborted) throw stopped()
    await new Promise((r) => {
      const done = () => {
        clearTimeout(t)
        signal?.removeEventListener('abort', done)
        r()
      }
      const t = setTimeout(done, every)
      signal?.addEventListener('abort', done)
    })
  }
  if (signal?.aborted) throw stopped()
  throw new Error('ComfyUI didn’t answer within 6 minutes. Check its window for errors.')
}

// ---------- restarting (Setup and Settings → Restart ComfyUI) ----------
// What to stop for a ComfyUI process: on Windows a portable ComfyUI runs inside the console of its .bat, which
// would sit on "Press any key" after Python ends, so the .bat's cmd.exe goes too (with everything under it).
// parent: { pid, name, cmd } of the process's parent, or null.
export function stopTarget(proc, parent = null, platform = process.platform) {
  if (!proc?.pid) return null
  if (platform === 'win32' && parent?.pid && /^cmd\.exe$/i.test(parent.name || '') && /\.(bat|cmd)\b/i.test(parent.cmd || '')) return parent.pid
  return proc.pid
}

// Stops one ComfyUI (a comfyProcesses entry) and its console. Resolves when the command ran.
export async function stopComfy(proc, { platform = process.platform, run = execFileText } = {}) {
  if (!proc?.pid) throw new Error('No ComfyUI process to stop.')
  if (platform === 'win32') {
    let parent = null
    try {
      const ps = `$p = Get-CimInstance Win32_Process -Filter "ProcessId=${Number(proc.pid)}"; if ($p) { Get-CimInstance Win32_Process -Filter "ProcessId=$($p.ParentProcessId)" | Select-Object ProcessId,Name,CommandLine | ConvertTo-Json -Compress }`
      const out = (await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps])).trim()
      if (out) {
        const j = JSON.parse(out)
        parent = { pid: j.ProcessId, name: j.Name || '', cmd: j.CommandLine || '' }
      }
    } catch {}
    const pid = stopTarget(proc, parent, platform)
    await run('taskkill', ['/PID', String(pid), '/T', '/F']).catch(() => {})
    return { pid, console: pid !== proc.pid }
  }
  try {
    process.kill(proc.pid, 'SIGTERM')
  } catch {}
  await new Promise((r) => setTimeout(r, 4000))
  try {
    process.kill(proc.pid, 'SIGKILL')
  } catch {}
  return { pid: proc.pid, console: false }
}

// Until nothing answers at the address (ComfyUI has stopped), or false after timeoutMs.
export async function waitDown(url, { timeoutMs = 30000, every = 1000, up = comfyUp } = {}) {
  const t0 = Date.now()
  while (Date.now() - t0 < timeoutMs) {
    if (!(await up(url, 2000))) return true
    await new Promise((r) => setTimeout(r, every))
  }
  return false
}
