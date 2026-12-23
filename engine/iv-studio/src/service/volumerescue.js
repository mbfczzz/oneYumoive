// A render its ComfyUI forgot can still be on disk. ComfyUI keeps its history in memory, so a new cloud pod (RunPod)
// or container (Modal) starts with none, while the files it saved stay on the network volume. A queue that runs while
// the person is away makes that likely (docs/iv-studio-multi-queue in the IVAI workspace, phase 0).
//
// savesOf(graph) reads the files a graph will save when it is sent (comfy.js submit; the job keeps them as
// job.saves). fromVolume(saves, look, { since }) asks for each save's file through ComfyUI's own /view and returns
// outputs shaped like ComfyUI's history, for Studio.collectOutputs, or null unless every save is there. No change on
// the cloud side is needed: /view already reads the volume's output folder.

// Where each saver lists its files in ComfyUI's history, and the names it writes for a prefix's nth use (ComfyUI
// counts per prefix from 00001: VHS "name_00001.mp4" plus "name_00001-audio.mp4" when it has sound; core savers
// "name_00001_.mp4").
const SAVERS = {
  VHS_VideoCombine: { list: 'gifs', names: (b, n) => [`${b}_${pad(n)}.mp4`, `${b}_${pad(n)}-audio.mp4`] },
  SaveVideo: { list: 'images', names: (b, n) => [`${b}_${pad(n)}_.mp4`] },
  SaveImage: { list: 'images', names: (b, n) => [`${b}_${pad(n)}_.png`] },
  SaveAudio: { list: 'audio', names: (b, n) => [`${b}_${pad(n)}_.flac`] }
}
const pad = (n) => String(n).padStart(5, '0')
// a prefix used again (a run name reused after a deletion) writes the next number: the newest of the first few wins,
// and only if it was written after the job started (clocks may differ by a few minutes)
const MAX_COUNTER = 20
const SKEW_MS = 10 * 60 * 1000

// A node input that is a string, or a link to a StringConcatenate of strings (IV Studio's H3 graphs build their names
// so, remote.js too). Anything else can't be known before the run: null.
function textOf(graph, v) {
  if (typeof v === 'string') return v
  if (!Array.isArray(v)) return null
  const n = graph[v[0]]
  if (n?.class_type !== 'StringConcatenate') return null
  const a = textOf(graph, n.inputs?.string_a)
  const b = textOf(graph, n.inputs?.string_b)
  return a == null || b == null ? null : `${a}${n.inputs?.delimiter ?? ''}${b}`
}

// [{ node, saver, subfolder, base }] for every saver whose name is known
export function savesOf(graph = {}) {
  const out = []
  for (const [node, n] of Object.entries(graph || {})) {
    if (!SAVERS[n?.class_type] || n.inputs?.save_output === false) continue
    const prefix = textOf(graph, n.inputs?.filename_prefix)
    if (!prefix) continue
    const clean = prefix.replace(/\\/g, '/').replace(/^\/+/, '')
    const i = clean.lastIndexOf('/')
    out.push({ node, saver: n.class_type, subfolder: i >= 0 ? clean.slice(0, i) : '', base: i >= 0 ? clean.slice(i + 1) : clean })
  }
  return out
}

// look({ filename, subfolder, type }) -> { mtime: Date | null } when the file is there, else null.
// since: when the job was made (ISO); a file older than that (less the clock allowance) belongs to an earlier run.
export async function fromVolume(saves, look, { since = null } = {}) {
  if (!saves?.length) return null
  const after = since ? Date.parse(since) - SKEW_MS : null
  const outputs = {}
  for (const s of saves) {
    const saver = SAVERS[s.saver]
    let found = null
    for (let n = 1; n <= MAX_COUNTER; n++) {
      const [main] = saver.names(s.base, n)
      const hit = await look({ filename: main, subfolder: s.subfolder, type: 'output' })
      if (!hit) break
      found = { n, hit }
    }
    if (!found) return null
    if (after != null && found.hit.mtime && found.hit.mtime.getTime() < after) return null
    const files = []
    for (const [k, filename] of saver.names(s.base, found.n).entries()) {
      if (k > 0 && !(await look({ filename, subfolder: s.subfolder, type: 'output' }))) continue
      files.push({ filename, subfolder: s.subfolder, type: 'output' })
    }
    outputs[s.node] = { [saver.list]: files }
  }
  return outputs
}
