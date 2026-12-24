// Select, then Delete, in the main process (index.js bulk:plan and bulk:delete): many things deleted as one batch,
// each found again here by its key so the window never names a file, each checked first (nothing rendering, queued or
// exporting goes; it is left out with the reason), files moved to the Recycle Bin (trash(), Electron's shell.trashItem)
// rather than deleted outright, and every single failure reported while the rest carry on.
//
// What goes and what stays is what each page's own Delete does:
//   shot, sequence, a shot's run   leaves IV Studio; its videos stay in the data folder (Settings → Space clears them).
//   picture set, song, sound,      take their files with them (to the Recycle Bin here).
//   voice line
//   an edit's exports              the exported videos (to the Recycle Bin); the edit itself stays.
// A file an edit, a film or a sequence still names stays on disk, and anything in use asks for the typed confirm. A
// file outside IV Studio's data folder is never moved (an edit's own exports aside, which the single Delete removes).
//
// Keys: kind:id as the Library's tiles are keyed (project, sequence, image, music, sound, line, edit), and
// run:<shot id>:<job id> for a shot's runs (the Shot page).
import fs from 'node:fs'
import path from 'node:path'
import { OPEN } from './queuemath.js'
import { runFamily, typedConfirm, typedOk } from './bulkrules.js'

const DONE = ['success', 'error', 'cancelled']
export const NOUNS = {
  project: '个镜头',
  sequence: '场连续镜头',
  run: '次生成',
  image: '组图片',
  music: '首歌',
  sound: '个音效',
  line: '条台词',
  edit: '条剪辑的导出文件'
}
const SHOTLIKE = ['project', 'sequence', 'run']
const VIDEO = /\.(mp4|m4v|mov|mkv|webm|avi)$/i
const IMAGE = /\.(png|jpe?g|webp|gif|bmp)$/i
const kindOfFile = (p) => (VIDEO.test(p || '') ? 'video' : IMAGE.test(p || '') ? 'image' : 'sound')
const isAbs = (s) => typeof s === 'string' && /^(?:[a-zA-Z]:[\\/]|\\\\|\/)/.test(s)
const WIN = process.platform === 'win32'
export const normPath = (p) => (WIN ? path.resolve(p).toLowerCase() : path.resolve(p))
const exists = (p) => {
  try {
    return !!p && fs.existsSync(p)
  } catch {
    return false
  }
}
const safe = (read, fallback = null) => {
  try {
    return read()
  } catch {
    return fallback
  }
}
// child is inside parent (not parent itself), by path
export function insideDir(child, parent) {
  if (!child || !parent) return false
  const rel = path.relative(normPath(parent), normPath(child))
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel)
}

// Every file path and id that an edit, a film or a sequence names, and which of them names it. A source is
// { label: 'the edit “Trailer”', owner: 'edit:e1', record }; owner keeps a thing from counting as using itself.
export function usesIndex(sources) {
  const files = new Map()
  const ids = new Map()
  const add = (map, k, src) => (map.get(k) || map.set(k, new Set()).get(k)).add(src)
  const walk = (v, src, depth = 0) => {
    if (depth > 40 || v == null) return
    if (typeof v === 'string') {
      let s = v
      if (s.startsWith('ivfile://')) s = safe(() => new URL(s).searchParams.get('p'), '') || ''
      if (isAbs(s)) add(files, normPath(s), src)
      else if (/^[A-Za-z0-9_-]{6,64}$/.test(s)) add(ids, s, src)
      return
    }
    if (Array.isArray(v)) for (const x of v) walk(x, src, depth + 1)
    else if (typeof v === 'object') for (const x of Object.values(v)) walk(x, src, depth + 1)
  }
  for (const s of sources || []) if (s?.record) walk(s.record, { label: s.label, owner: s.owner || null })
  return { files, ids }
}

export function bulkDeleter({ dataDir, studio, images, music, sounds, voices, edits, productions, queue, trash }) {
  let busy = false
  const sources = () => [
    ...safe(() => edits.list(), []).map((e) => ({ label: `剪辑“${e.name}”`, owner: `edit:${e.id}`, record: safe(() => edits.get(e.id)) })),
    ...safe(() => productions?.list() || [], []).map((p) => ({ label: `影片“${p.name}”`, owner: `film:${p.id}`, record: safe(() => productions.get(p.id)) })),
    ...safe(() => studio.listSequences(), []).map((s) => ({ label: `连续镜头“${s.name}”`, owner: `sequence:${s.id}`, record: safe(() => studio.getSequence(s.id)) }))
  ]
  const openQueue = () => safe(() => queue?.list?.() || [], []).filter((i) => OPEN.includes(i.status))
  const queueWhy = () => 'waiting in the queue'
  const rawJobs = (ids) => (ids || []).map((id) => safe(() => studio.getJob(id, { refresh: false }))).filter(Boolean)
  const rendering = (jobs) => jobs.some((j) => !DONE.includes(j.status))
  // the queue item that still needs any of these jobs or this shot
  const queuedFor = (jobIds, projectId) => openQueue().find((it) => (projectId && (it.projectId === projectId || it.input?.projectId === projectId)) || jobIds.includes(it.input?.jobId) || jobIds.includes(it.jobId))
  const outputsOf = (jobs) => jobs.flatMap((j) => (j.outputs || []).filter((o) => ['final', 'preview'].includes(o.kind)))
  const coverOf = (jobs) => {
    const outs = outputsOf(jobs)
    const o = outs.filter((x) => x.kind === 'final').at(-1) || outs.at(-1)
    return o ? { type: 'video', path: o.path || null, url: o.url || null } : null
  }
  const pic = (f) => (f ? { type: kindOfFile(f), path: f } : null)

  // One thing to delete: { key, kind, name, thumb, why (left out when set), files (to move to the Recycle Bin),
  // refs (its files that stay, to see who uses them), ids, remove() }
  function unitOf(key) {
    const k = String(key || '')
    const at = k.indexOf(':')
    const kind = at > 0 ? k.slice(0, at) : ''
    const id = at > 0 ? k.slice(at + 1) : ''
    const gone = (name = '未知项目') => ({ key: k, kind, name, why: '已经不在了' })
    if (!NOUNS[kind] || !id) return { key: k, kind, name: '未知项目', why: '不能在这里删除' }
    if (kind === 'project') {
      const p = safe(() => studio.getProject(id))
      if (!p || p.trainingId || p.tool) return gone()
      const jobs = rawJobs(p.jobs)
      const q = queuedFor(jobs.map((j) => j.id), id)
      return { key: k, kind, name: p.name, thumb: coverOf(jobs), why: rendering(jobs) ? '正在生成' : q ? queueWhy(q) : null, files: [], refs: outputsOf(jobs).map((o) => o.path), ids: [id], remove: () => studio.deleteProject(id) }
    }
    if (kind === 'sequence') {
      const s = safe(() => studio.getSequence(id))
      if (!s) return gone()
      const own = s.projectId ? safe(() => studio.getProject(s.projectId)) : null
      const jobs = rawJobs([...(s.jobs || []), ...(own?.jobs || [])])
      const q = queuedFor(jobs.map((j) => j.id), s.projectId)
      return { key: k, kind, name: s.name, thumb: coverOf(jobs), why: rendering(jobs) ? '正在生成' : q ? queueWhy(q) : null, files: [], refs: outputsOf(jobs).map((o) => o.path), ids: [id], remove: () => studio.deleteSequence(id) }
    }
    if (kind === 'run') {
      const [pid, jid] = id.split(':')
      const p = safe(() => studio.getProject(pid))
      if (!p || !jid || !p.jobs.includes(jid)) return gone()
      const all = rawJobs(p.jobs)
      const run = all.find((j) => j.id === jid)
      if (!run) return gone()
      const fam = runFamily(all, [jid])
      const jobs = all.filter((j) => fam.includes(j.id))
      const runs = all.filter((j) => j.kind === 'previews').sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))
      const n = runs.findIndex((j) => j.id === jid) + 1
      const q = queuedFor(fam, null)
      const preview = (run.outputs || []).find((o) => o.kind === 'preview')
      return {
        key: k,
        kind,
        name: `${p.name} · run ${n || 1}`,
        thumb: preview ? { type: 'video', path: preview.path || null, url: preview.url || null } : coverOf(jobs),
        why: p.sequenceId ? '属于一场连续镜头' : rendering(jobs) ? '正在生成' : q ? queueWhy(q) : null,
        files: [],
        refs: outputsOf(jobs).map((o) => o.path),
        ids: fam,
        strict: true, // a film or a sequence that names one of these runs would lose it: left out, not asked
        remove: () => studio.deleteRuns(pid, [jid])
      }
    }
    if (kind === 'image') {
      const r = safe(() => images.all(), []).find((x) => x.id === id)
      if (!r) return gone()
      return { key: k, kind, name: r.name, thumb: pic((r.files || [])[0]), why: DONE.includes(r.status) ? null : '还在生成', files: r.files || [], refs: [], ids: [id], remove: () => images.delete(id, { files: false }) }
    }
    if (kind === 'music') {
      const s = safe(() => music.all(), []).find((x) => x.id === id)
      if (!s) return gone()
      return { key: k, kind, name: s.name, thumb: { type: 'sound', path: s.file || null }, why: DONE.includes(s.status) ? null : '还在生成', files: s.file ? [s.file] : [], refs: [], ids: [id], remove: () => music.delete(id, { files: false }) }
    }
    if (kind === 'sound') {
      const s = safe(() => sounds.all(), []).find((x) => x.id === id)
      if (!s) return gone()
      const files = (s.files || []).map((f) => f.file).filter(Boolean)
      return { key: k, kind, name: s.name, thumb: { type: 'sound', path: files[0] || null }, why: DONE.includes(s.status) ? null : '还在生成', files, refs: [], ids: [id], remove: () => sounds.delete(id, { files: false }) }
    }
    if (kind === 'line') {
      const lines = safe(() => voices.allLines(), [])
      const l = lines.find((x) => x.id === id)
      if (!l) return gone()
      // another line said the same words into the same file: it keeps it
      const shared = lines.some((x) => x.id !== id && x.file === l.file)
      return { key: k, kind, name: l.text, thumb: { type: 'sound', path: l.file || null }, why: null, files: shared || !l.file ? [] : [l.file], refs: [], ids: [id], remove: () => voices.deleteLine(id, { files: false }) }
    }
    {
      // an edit's exports
      const e = safe(() => edits.get(id))
      if (!e) return gone()
      const files = (e.exports || []).map((x) => x.file).filter(Boolean)
      if (!files.length) return gone(e.name)
      return {
        key: k,
        kind,
        name: `${e.name} exports`,
        thumb: pic(files.find(exists) || files[0]),
        why: edits.exports?.has?.(id) ? '正在导出' : null,
        files,
        anywhere: true, // an edit's exports sit where the person exported them; its own Delete removes them there
        refs: [],
        ids: [],
        remove: () => {
          for (const f of files) edits.removeExport(id, f, { files: false })
        }
      }
    }
  }

  // What would happen, without touching anything. units: the inner list (with remove), for run().
  function plan(keys) {
    const uses = usesIndex(sources())
    const units = [...new Set((keys || []).map(String))].map(unitOf)
    const go = []
    const skip = []
    for (const u of units) {
      if (u.why) {
        skip.push({ key: u.key, name: u.name, why: u.why })
        continue
      }
      const by = new Set()
      const note = (srcs) => srcs && [...srcs].filter((s) => s.owner !== u.key).forEach((s) => by.add(s.label))
      for (const f of [...u.files, ...(u.refs || [])]) if (f) note(uses.files.get(normPath(f)))
      const byId = new Set()
      for (const id of u.ids || []) uses.ids.get(id) && [...uses.ids.get(id)].filter((s) => s.owner !== u.key).forEach((s) => (byId.add(s.label), by.add(s.label)))
      if (u.strict && byId.size) {
        skip.push({ key: u.key, name: u.name, why: `${[...byId][0]}正在用` })
        continue
      }
      const trashFiles = []
      const kept = []
      const outside = []
      for (const f of [...new Set(u.files)]) {
        if (!exists(f)) continue
        const users = uses.files.get(normPath(f))
        if (users && [...users].some((s) => s.owner !== u.key)) kept.push(f)
        else if (!u.anywhere && !insideDir(f, dataDir)) outside.push(f)
        else trashFiles.push(f)
      }
      go.push({ ...u, trashFiles, kept, outside, usedBy: [...by] })
    }
    const nouns = new Map()
    for (const u of go) nouns.set(u.kind, (nouns.get(u.kind) || 0) + 1)
    const counts = [...nouns].map(([kind, n]) => `${n} ${NOUNS[kind]}`)
    const kinds = [...nouns.keys()]
    const noun = kinds.length === 1 ? NOUNS[kinds[0]] : '项'
    const files = go.reduce((n, u) => n + u.trashFiles.length, 0)
    const kept = go.reduce((n, u) => n + u.kept.length, 0)
    const outside = go.reduce((n, u) => n + u.outside.length, 0)
    const inUse = go.filter((u) => u.usedBy.length).length
    const usedBy = [...new Set(go.flatMap((u) => u.usedBy))]
    const removes = []
    const stays = []
    if (go.length) {
      removes.push(`${counts.join('、')}`)
      if (nouns.has('project') || nouns.has('sequence')) removes.push('镜头里的每次生成和全部备选')
      if (nouns.has('run')) removes.push('由这些备选放大出来的成片')
      if (files) removes.push(`${files} 个文件会移到回收站，还能找回来`)
      const who = `${usedBy.slice(0, 3).join('、')}${usedBy.length > 3 ? ` 等 ${usedBy.length} 处` : ''}`
      if (kinds.some((x) => SHOTLIKE.includes(x))) stays.push('视频文件还在数据目录里，可以到“设置 → 存储空间”清理', '已经导出的成片')
      if (kinds.includes('edit')) stays.push('剪辑本身')
      if (kept) stays.push(`${kept} 个文件，${who}还在用`)
      else if (inUse) stays.push(`${who}正在用的文件`)
      if (outside) stays.push(`${outside} 个数据目录以外的文件`)
    }
    const typed = typedConfirm({ count: go.length, inUse })
    return {
      count: units.length,
      go: go.map((u) => ({ key: u.key, kind: u.kind, name: u.name, thumb: u.thumb || null, usedBy: u.usedBy })),
      skip,
      title: go.length ? `删除 ${go.length} ${noun}？` : '这里没有可以删除的',
      removes,
      stays,
      files,
      kept,
      inUse,
      usedBy,
      typed,
      word: String(go.length),
      units: go
    }
  }

  // The batch: plan again (never what the window says), check the typed confirm, then each in turn, files to the
  // Recycle Bin first and the record after, so nothing is deleted outright. One failure doesn't stop the rest.
  async function run(keys, confirmText = '') {
    if (busy) throw new Error('A delete is still going. Wait for it to finish.')
    busy = true
    try {
      const p = plan(keys)
      if (p.typed && !typedOk(confirmText, p.go.length)) throw new Error(`Type ${p.go.length} (or DELETE) to confirm.`)
      const removed = []
      const failed = []
      let trashed = 0
      for (const u of p.units) {
        try {
          for (const f of u.trashFiles) {
            if (!exists(f)) continue
            await trash(f)
            trashed++
          }
          await u.remove()
          removed.push({ key: u.key, name: u.name })
        } catch (err) {
          failed.push({ key: u.key, name: u.name, error: err?.message || String(err) })
        }
      }
      return { removed, skipped: p.skip, failed, trashed }
    } finally {
      busy = false
    }
  }

  return { plan: (keys) => { const { units, ...rest } = plan(keys); return rest }, run, usesIndex }
}

// The Recycle Bin, or a stand-in folder for test copies (IV_STUDIO_TEST_TRASH): a file moved there keeps its name.
export function trashTo(folder) {
  return async (p) => {
    fs.mkdirSync(folder, { recursive: true })
    let to = path.join(folder, path.basename(p))
    for (let k = 2; fs.existsSync(to); k++) to = path.join(folder, `${k}-${path.basename(p)}`)
    fs.renameSync(p, to)
  }
}
