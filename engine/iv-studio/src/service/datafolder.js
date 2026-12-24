// The data folder: what in it is IV Studio's own (Chromium's files are not), free space, and sizes in words.
import fs from 'node:fs'
import path from 'node:path'
import { POINTER_FILE } from './paths.js'

const WIN = process.platform === 'win32'
// Chromium's files in Electron's user data folder (the default data folder), lower case. They stay where they are.
const BROWSER = new Set(
  [
    'Cache', 'Code Cache', 'GPUCache', 'DawnCache', 'DawnGraphiteCache', 'DawnWebGPUCache', 'GPUPersistentCache', 'GrShaderCache', 'ShaderCache',
    'Local State', 'Local Storage', 'Session Storage', 'Network', 'Preferences', 'Shared Dictionary', 'SharedStorage', 'VideoDecodeStats',
    'blob_storage', 'shared_proto_db', 'DIPS', 'DIPS-wal', 'DIPS-journal', 'DevToolsActivePort', 'lockfile', 'IndexedDB', 'WebStorage',
    'Service Worker', 'databases', 'Partitions', 'Crashpad', 'Cookies', 'Cookies-journal', 'Trust Tokens', 'Trust Tokens-journal',
    'TransportSecurity', 'Dictionaries', 'Network Persistent State', 'Origin Trials', 'declarative_performance_observer.db',
    'declarative_performance_observer.db-journal', '.updaterId', POINTER_FILE
  ].map((n) => n.toLowerCase())
)

const norm = (p) => {
  const r = path.resolve(p)
  return WIN ? r.toLowerCase() : r
}
// Is `p` inside `dir` (or `dir` itself)?
export function inside(p, dir) {
  const rel = path.relative(norm(dir), norm(p))
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

// The top-level names in `dir` that belong to IV Studio (everything but Chromium's files and the pointer).
export function movableEntries(dir) {
  try {
    return fs.readdirSync(dir).filter((n) => !BROWSER.has(n.toLowerCase()))
  } catch {
    return []
  }
}

// Free bytes on the drive that will hold `dir` (null when the system won't say).
export function freeBytes(dir) {
  let p = path.resolve(dir)
  while (!fs.existsSync(p) && path.dirname(p) !== p) p = path.dirname(p)
  try {
    const s = fs.statfsSync(p)
    return Number(s.bavail) * Number(s.bsize)
  } catch {
    return null
  }
}

export const gb = (b) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(b / 1e6))} MB`)

