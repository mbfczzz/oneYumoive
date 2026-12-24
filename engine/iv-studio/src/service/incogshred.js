// Shred Incognito and auto-delete (Settings → Incognito).
//
// Shred: permanently deletes the whole Incognito data folder (<data>/incognito), after the person has seen what will go
// and typed SHRED. It is checked first: it must be exactly that folder inside its parent, not the parent itself and not a
// link (one leading elsewhere is refused). Inside, links are never followed: Incognito keeps links back to the shared
// Shinobi folders (paths.js incognitoDir), and only the link itself goes, never what it points at. It also clears the
// Incognito lock settings (keys starting incognitoLock), so a forgotten PIN can be escaped this way.
//
// Auto-delete: Off / 1 / 7 / 30 days. Each time Incognito starts, made things older than that go (renders, shots,
// edits, songs, pictures, exports...) from the Incognito data folder, with the same checks.
// Characters, voices and the shared links stay.
import fs from 'node:fs'
import path from 'node:path'

// whether child is inside parent (not parent itself)
export function insideDir(child, parent) {
  if (!child || !parent) return false
  const rel = path.relative(path.resolve(parent), path.resolve(child))
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel)
}

export const SHRED_WORD = 'SHRED'
export const AUTO_DELETE_DAYS = [0, 1, 7, 30]
const DAY = 24 * 60 * 60 * 1000

const lstat = (p) => {
  try {
    return fs.lstatSync(p)
  } catch {
    return null
  }
}
const same = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase()
// a link or a junction (Node reports junctions as symbolic links)
const isLink = (st) => !!st && st.isSymbolicLink()

// Why a folder can't be shredded, or null. dir: the folder; parent: the folder it must sit directly or deeper inside.
export function unsafeTarget(dir, parent) {
  if (!dir || !parent) return 'No folder.'
  if (!path.isAbsolute(dir) || !path.isAbsolute(parent)) return 'Not a full path.'
  if (same(dir, parent) || !insideDir(dir, parent)) return 'Not inside its own folder.'
  if (path.parse(path.resolve(dir)).root === path.resolve(dir)) return 'A whole drive.'
  // every step from the parent down must be a real folder, not a link that leads somewhere else
  let p = path.resolve(dir)
  while (!same(p, parent)) {
    if (isLink(lstat(p))) return 'It’s a link to another folder, so it’s left alone.'
    p = path.dirname(p)
  }
  return null
}

// What's in a folder without following links: { files, bytes, links }
export function measure(dir) {
  const out = { files: 0, bytes: 0, links: 0 }
  const walk = (d) => {
    let names = []
    try {
      names = fs.readdirSync(d)
    } catch {
      return
    }
    for (const n of names) {
      const p = path.join(d, n)
      const st = lstat(p)
      if (!st) continue
      if (isLink(st)) out.links++
      else if (st.isDirectory()) walk(p)
      else (out.files++, (out.bytes += st.size))
    }
  }
  if (lstat(dir)?.isDirectory()) walk(dir)
  return out
}

// Removes a link or junction itself, never its target
function unlinkOnly(p) {
  try {
    fs.rmdirSync(p) // a directory junction or link: removes the link
  } catch {
    fs.unlinkSync(p) // a file link (or a POSIX link to a folder)
  }
}

// Deletes everything in dir, then dir, without following links. keep(p, st): true to leave an entry (auto-delete's
// age rule). Returns { files, bytes, links, failed }.
export function removeTree(dir, { keep = null } = {}) {
  const out = { files: 0, bytes: 0, links: 0, failed: 0 }
  const walk = (d) => {
    let names = []
    try {
      names = fs.readdirSync(d)
    } catch {
      return
    }
    for (const n of names) {
      const p = path.join(d, n)
      const st = lstat(p)
      if (!st) continue
      if (keep?.(p, st)) continue
      try {
        if (isLink(st)) (unlinkOnly(p), out.links++)
        else if (st.isDirectory()) {
          walk(p)
          if (!fs.readdirSync(p).length) fs.rmdirSync(p)
        } else (fs.rmSync(p, { force: true }), out.files++, (out.bytes += st.size))
      } catch {
        out.failed++
      }
    }
  }
  const st = lstat(dir)
  if (!st || isLink(st) || !st.isDirectory()) return out
  walk(dir)
  if (!keep) {
    try {
      fs.rmdirSync(dir)
    } catch {
      if (fs.existsSync(dir)) out.failed++
    }
  }
  return out
}

// The folders Shred would delete, each with its size, or refused with the reason.
// base: IV Studio's data folder (settings live here).
export function shredPlan({ base }) {
  const dir = path.join(base, 'incognito')
  const why = unsafeTarget(dir, base)
  const st = lstat(dir)
  const targets = [{ label: 'Incognito data', path: dir, exists: !!st, ...(why ? { refused: why } : {}), ...(st && !why ? measure(dir) : { files: 0, bytes: 0, links: 0 }) }]
  const ok = targets.filter((t) => !t.refused && t.exists)
  return { targets, files: ok.reduce((a, t) => a + t.files, 0), bytes: ok.reduce((a, t) => a + t.bytes, 0) }
}

// Deletes what the plan lists (each target checked again first). Returns { removed: [{label, files, bytes}], failed }.
export function shred(plan) {
  const removed = []
  let failed = 0
  for (const t of plan.targets) {
    if (t.refused || !t.exists) continue
    const parent = path.dirname(t.path)
    // checked again right before deleting: nothing may have turned into a link since the preview
    if (isLink(lstat(t.path)) || isLink(lstat(parent))) {
      failed++
      continue
    }
    const r = removeTree(t.path)
    failed += r.failed
    removed.push({ label: t.label, files: r.files, bytes: r.bytes, links: r.links })
  }
  return { removed, failed, files: removed.reduce((a, r) => a + r.files, 0), bytes: removed.reduce((a, r) => a + r.bytes, 0) }
}

// Settings keys starting with prefix taken out of settings.json (the Incognito lock's, incognitoLock*), and any others
// named in also set to their given value.
export function clearSettingsKeys(base, prefix = 'incognitoLock', also = {}) {
  const file = path.join(base, 'settings.json')
  let s
  try {
    s = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return 0
  }
  const gone = Object.keys(s).filter((k) => k.startsWith(prefix))
  for (const k of gone) delete s[k]
  Object.assign(s, also)
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(s, null, 2))
  fs.renameSync(`${file}.tmp`, file)
  return gone.length
}

// ---------- auto-delete ----------
// What stays in the Incognito data folder whatever its age: characters and voices (they came along or were made on
// purpose), Create's saved templates, and the shared links.
export const KEEP_TOP = new Set(['characters.json', 'characters', 'voices', 'shinobi', 'create-memory.json'])

// Deletes made things older than days (0 = off). dataDir: the Incognito data folder. Returns { files, bytes, kinds:
// { name: count } } or null when off.
export function autoDelete({ dataDir, days, now = Date.now() }) {
  days = Number(days) || 0
  if (!AUTO_DELETE_DAYS.includes(days) || !days) return null
  const cutoff = now - days * DAY
  const out = { files: 0, bytes: 0, kinds: {}, failed: 0 }
  const keepNew = (p, st) => !isLink(st) && !st.isDirectory() && st.mtimeMs >= cutoff
  const sweep = (dir, kind) => {
    const r = removeTree(dir, { keep: keepNew })
    out.files += r.files
    out.bytes += r.bytes
    out.failed += r.failed
    if (r.files) out.kinds[kind] = (out.kinds[kind] || 0) + r.files
  }
  const st = lstat(dataDir)
  if (st && st.isDirectory() && !isLink(st)) {
    for (const name of fs.readdirSync(dataDir)) {
      if (KEEP_TOP.has(name.toLowerCase())) continue
      const p = path.join(dataDir, name)
      const e = lstat(p)
      if (!e || isLink(e)) continue
      if (e.isDirectory()) sweep(p, name)
      else if (e.mtimeMs < cutoff && !/^settings\.json$/i.test(name)) {
        try {
          fs.rmSync(p, { force: true })
          out.files++
          out.bytes += e.size
          out.kinds.records = (out.kinds.records || 0) + 1
        } catch {
          out.failed++
        }
      }
    }
  }
  return out
}

// A notice for the window, in plain words
export function autoDeleteNotice(r, days) {
  if (!r || !r.files) return null
  const mb = r.bytes / 1024 ** 2
  const size = mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.max(1, Math.round(mb))} MB`
  return `Auto-delete removed ${r.files} Incognito file${r.files === 1 ? '' : 's'} older than ${days} day${days === 1 ? '' : 's'} (${size}). Characters and voices stay.`
}
