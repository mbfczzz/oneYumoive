// Reviews one take against its brief, the last step of Matthew Hollis's directing method (directing.js): the relay's
// text model (one that sees pictures) looks at frames from the take, names each problem with the stretch it happens
// in, says what worked, and picks the fix: revise the prompt, change a reference, split the action, use a clean
// stretch or solve it in the edit. A revised prompt goes back to Create as "Edit and run again". Saved on the job as
// job.reviews[candidate].
//   The reviewer sees the shot's earlier reviews: a problem that came back after the prompt was revised is a habit of
//   the model that more words won't move, so it's marked "again" and the fix moves on from rewriting. Nobody hears the
//   take (the relay has no speech-to-text), so spoken words are left alone unless the frames show a problem.
import fs from 'node:fs'
import { spawn } from 'node:child_process'
import { DIRECTING, DIRECTING_SOURCE } from './directing.js'
import { cleanPrompt, writerChat, writerModel } from './writer.js'

export const ISSUE_KINDS = ['identity', 'wardrobe', 'logo', 'anatomy', 'contact', 'space', 'order', 'emotion', 'words', 'sound', 'other']
export const FIX_KINDS = ['none', 'revise_prompt', 'change_reference', 'split_action', 'clean_stretch', 'edit']
export const FIX_WORDS = {
  none: 'Use it as it is',
  revise_prompt: '改提示词',
  change_reference: 'Change a reference',
  split_action: 'Split the action into shots',
  clean_stretch: 'Use the clean stretch',
  edit: 'Solve it in the edit'
}
const FRAMES = 6

export function reviewSchema() {
  const text = { type: 'string' }
  return {
    type: 'object',
    properties: {
      verdict: { type: 'string', enum: ['usable', 'usable_with_fixes', 'redo'] },
      works: { type: 'array', items: text, maxItems: 5 },
      issues: {
        type: 'array',
        maxItems: 6,
        items: {
          type: 'object',
          properties: { from: { type: 'number' }, to: { type: 'number' }, kind: { type: 'string', enum: ISSUE_KINDS }, what: text, unmet: { type: 'boolean' } },
          required: ['from', 'to', 'kind', 'what', 'unmet']
        }
      },
      fix: {
        type: 'object',
        properties: { kind: { type: 'string', enum: FIX_KINDS }, why: text, clean_from: { type: 'number' }, clean_to: { type: 'number' } },
        required: ['kind', 'why', 'clean_from', 'clean_to']
      },
      revised_prompt: text
    },
    required: ['verdict', 'works', 'issues', 'fix', 'revised_prompt']
  }
}

const SHORT = `- Check what the brief asks for against what the frames show: identity, wardrobe and logos, anatomy (hands, faces), contact with objects, who stands where and faces which way, the order of the actions, whether the feeling reads, and the spoken words.
- Name each problem with the seconds it happens in (from, to). unmet is true when the brief already asked for the thing the take got wrong: that's an instruction the model didn't follow, not a missing phrase.
- Say what works, so a revision keeps it.
- Pick ONE fix: none (the take is good), revise_prompt, change_reference, split_action (too much for one shot), clean_stretch (a usable part: give clean_from and clean_to), or edit (solve it in the edit). Use 0 for clean_from and clean_to unless the fix is clean_stretch.
- revised_prompt: when the fix is revise_prompt, the whole prompt again in the same form and language as the brief, keeping everything that works and changing only what fixes the problems; otherwise "". Don't add dialogue, people, props or camera moves to make it longer.
- Earlier reviews of this shot, when given, say how each run was made and what went wrong. A problem that came back after the prompt was revised is a habit of the model that more words won't move: don't pick revise_prompt for it again. Pick change_reference (start from a picture that already shows it, such as a first frame with the right eyeline or pose), split_action, clean_stretch or edit, and say which in why. If it also came back after the references changed, don't pick change_reference either.
- You can't hear the take: leave the spoken words alone unless the frames show a problem, such as a closed mouth through the line.`

// target: the model the take is from
const MODEL_WORDS = { seedance: 'ByteDance Seedance (a model that makes short videos with sound)', happywan: 'Alibaba HappyWan (a model that makes short videos with sound)', kling45: 'Kling 4.5 (a model that makes short videos)' }
export const reviewSystem = ({ target = '' } = {}) => `You review one take from ${MODEL_WORDS[target] || 'an online video model'} against the prompt it was made from, as a practical director would. You see frames from the take at the times given. Answer with JSON only, in the shape you are given. Write briefly, in Simplified Chinese; revised_prompt stays in the brief's own language.
${SHORT}

THE DIRECTING METHOD
${DIRECTING_SOURCE}. Review the take as its "Inspect, revise and assemble" part says.

${DIRECTING}`

// How a run was made, in words: its mode and references ("Text mode", "Frames mode from a first picture").
export function madeWith(r = {}) {
  const media = r.media || []
  const n = (kind) => media.filter((m) => m.kind === kind).length
  const count = (k, word) => (n(k) ? `${n(k)} ${word}${n(k) > 1 ? 's' : ''}` : '')
  if (r.mode === 'frames') return n('picture') > 1 ? 'in Frames mode from a first and last picture' : 'in Frames mode from a first picture'
  if (r.mode === 'continue') return 'in Continue mode from a video'
  if (r.mode === 'reference') return `in References mode with ${[count('picture', 'picture'), count('video', 'video'), count('audio', 'sound')].filter(Boolean).join(', ') || 'no files'}`
  return 'in Text mode'
}

const collect = (cmd, args) =>
  new Promise((resolve) => {
    const p = spawn(cmd, args, { windowsHide: true })
    const out = []
    let err = ''
    p.stdout.on('data', (d) => out.push(d))
    p.stderr.on('data', (d) => (err += d))
    p.on('error', () => resolve({ out: Buffer.alloc(0), err }))
    p.on('close', () => resolve({ out: Buffer.concat(out), err }))
  })

export class Reviewer {
  // studio: () => the Studio; ffmpeg: the bundled ffmpeg
  constructor({ studio, ffmpeg }) {
    this.studio = studio
    this.ffmpeg = ffmpeg
    this.busy = new Set()
  }

  // The take's file: a preview by its candidate number, or a finish job's final.
  take(job, candidate) {
    if (job.kind === 'finish') {
      const out = job.outputs.find((o) => o.kind === 'final') || job.outputs.find((o) => o.kind === 'master')
      return out?.path && fs.existsSync(out.path) ? { file: out.path, key: 'final', brief: this.studio().getJob(job.parent, { refresh: false }) } : null
    }
    const out = job.outputs.find((o) => o.kind === 'preview' && o.candidate === candidate)
    return out?.path && fs.existsSync(out.path) ? { file: out.path, key: String(candidate), brief: job } : null
  }

  // The shot's earlier reviewed runs (at most 3), oldest first: how each was made, whether it had another prompt
  // (revised) or other references (reref) than this one, and its takes' (and finals') unmet problems. brief is the
  // previews job this take came from (a final's parent).
  history(brief) {
    const studio = this.studio()
    const get = (id) => {
      try {
        return studio.getJob(id, { refresh: false })
      } catch {
        return null
      }
    }
    let ids = []
    try {
      ids = brief.projectId ? studio.getProject(brief.projectId).jobs : []
    } catch {
      return []
    }
    const jobs = ids.map(get).filter(Boolean)
    const prompt = (j) => String(j.plan?.asked?.prompt ?? j.plan?.request?.prompt ?? '').trim()
    const now = prompt(brief)
    const nowHow = madeWith(brief.plan?.request)
    const runs = []
    for (const j of jobs) {
      if (j.id === brief.id || j.kind !== 'previews' || (j.createdAt || '') > (brief.createdAt || '')) continue
      const reviewed = Object.entries(j.reviews || {}).filter(([, r]) => r?.issues)
      for (const f of jobs) if (f.kind === 'finish' && f.parent === j.id && f.reviews?.final) reviewed.push(['final', f.reviews.final])
      if (!reviewed.length) continue
      const how = madeWith(j.plan?.request)
      runs.push({ id: j.id, how, revised: prompt(j) !== now, reref: how !== nowHow, takes: reviewed.map(([key, r]) => ({ key, fix: r.fix?.kind, unmet: r.issues.filter((x) => x.unmet) })) })
    }
    return runs.slice(-3)
  }

  async frames(file) {
    const { err } = await collect(this.ffmpeg, ['-hide_banner', '-i', file])
    const dur = Number(/Duration: (\d+):(\d+):([\d.]+)/.exec(err)?.slice(1).reduce((s, x, i) => s + Number(x) * [3600, 60, 1][i], 0)) || 5
    const shots = []
    for (let i = 0; i < FRAMES; i++) {
      const at = +(((i + 0.5) * dur) / FRAMES).toFixed(2)
      const { out } = await collect(this.ffmpeg, ['-v', 'error', '-ss', String(at), '-i', file, '-frames:v', '1', '-vf', 'scale=768:-2', '-f', 'image2pipe', '-c:v', 'mjpeg', '-q:v', '4', 'pipe:1'])
      if (out.length) shots.push({ at, data: out.toString('base64') })
    }
    return { duration: +dur.toFixed(2), shots }
  }

  // notes: what else the take must show, from a builder's look book (who is on screen and what they wear, the place,
  // exactly one of each prop); target: the take's model.
  async review(jobId, candidate, { notes = [], target = null } = {}) {
    const key = `${jobId}:${candidate}`
    if (this.busy.has(key)) throw new Error('That take is already being reviewed.')
    this.busy.add(key)
    try {
      writerModel({ eyes: '看片' })
      const job = this.studio().getJob(jobId, { refresh: false })
      const t = this.take(job, candidate)
      if (!t) throw new Error('That take has no video on this PC to review.')
      const req = t.brief.plan?.request || {}
      const prompt = t.brief.plan?.asked?.prompt ?? req.prompt ?? ''
      const character = req.character && req.character !== 'none' ? this.studio().characters().find((c) => c.id === req.character) : null
      const past = this.history(t.brief)
      const { duration, shots } = await this.frames(t.file)
      if (!shots.length) throw new Error("Couldn't read frames from that take.")
      const named = character ? `{char} in the prompt is ${character.name.split(/\s+/)[0]}, the recurring character: judge their likeness by consistency between frames.\n` : ''
      const refs = (req.media || []).length ? `The take was made in ${req.mode || 'text'} mode with ${req.media.length} reference file(s), which you don't see.\n` : ''
      const take = (x) => (x.key === 'final' ? 'the final' : `take ${x.key}`)
      const before = past.length
        ? `\nEarlier reviews of this shot (problems the brief asked to avoid):\n${past
            .map((r, i) => `Run ${i + 1}, made ${r.how}, ${r.revised ? 'with an earlier prompt' : 'with this same prompt'}:\n${r.takes.map((x) => `  ${take(x)}: ${x.unmet.map((u) => `${u.kind}: ${u.what}`).join('; ') || 'nothing unmet'}${x.fix ? ` (fix chosen: ${x.fix})` : ''}`).join('\n')}`)
            .join('\n')}\n`
        : ''
      const book = notes.length ? `\nThe film's look book: check the take against it too, and name anything it breaks as a problem:\n${notes.map((n) => `- ${n}`).join('\n')}\n` : ''
      const brief = `The take is ${duration} seconds long, made ${madeWith(req)}.\n${named}${refs}${before}${book}\nThe prompt (the brief):\n${prompt}`
      const images = shots.map((s, i) => `${i + 1}. frame at ${s.at} s`)
      const model = target || req.engine || t.brief.plan?.engine || ''
      const data = await writerChat({
        system: reviewSystem({ target: model }),
        schema: reviewSchema(),
        temperature: 0.3,
        timeoutMs: 900000,
        messages: [{ role: 'user', content: `${brief}\n\nThe images attached are frames from the take, in order:\n${images.join('\n')}`, images: shots.map((s) => s.data) }]
      })
      return this.save(jobId, t.key, { ...this.tidy(data, { prompt, character, past }), ...(notes.length ? { notes } : {}), target: model })
    } finally {
      this.busy.delete(key)
    }
  }

  // Bounds and words tidied. past: history(). An unmet problem whose kind was also unmet in a run with another prompt or
  // other references is marked again; when every unmet problem came back and the fix is one already tried (a rewrite, or a
  // new reference), the review says so.
  tidy(data, { prompt, character, past = [] }) {
    const fix = data.fix || {}
    const kind = FIX_KINDS.includes(fix.kind) ? fix.kind : 'revise_prompt'
    const kinds = (runs) => new Set(runs.flatMap((r) => r.takes.flatMap((x) => x.unmet.map((u) => u.kind))))
    const before = kinds(past.filter((r) => r.revised || r.reref))
    const tried = { revise_prompt: kinds(past.filter((r) => r.revised)), change_reference: kinds(past.filter((r) => r.reref)) }
    let revised = kind === 'revise_prompt' ? String(data.revised_prompt || '').trim() : ''
    if (revised) revised = cleanPrompt(revised, character)
    if (revised === prompt.trim()) revised = ''
    const out = {
      verdict: ['usable', 'usable_with_fixes', 'redo'].includes(data.verdict) ? data.verdict : 'usable_with_fixes',
      works: (data.works || []).map(String).filter(Boolean).slice(0, 5),
      issues: (data.issues || [])
        .filter((x) => x.kind !== 'words')
        .slice(0, 6)
        .map((x) => {
          const k = ISSUE_KINDS.includes(x.kind) ? x.kind : 'other'
          return { from: Math.max(0, +Number(x.from || 0).toFixed(1)), to: Math.max(0, +Number(x.to || 0).toFixed(1)), kind: k, what: String(x.what || '').trim(), unmet: !!x.unmet, ...(x.unmet && before.has(k) && { again: true }) }
        }),
      fix: { kind, label: FIX_WORDS[kind], why: String(fix.why || '').trim(), ...(kind === 'clean_stretch' && { from: +Number(fix.clean_from || 0).toFixed(1), to: +Number(fix.clean_to || 0).toFixed(1) }) },
      revisedPrompt: revised
    }
    const unmet = out.issues.filter((x) => x.unmet)
    if (tried[kind] && unmet.length && unmet.every((x) => x.again && tried[kind].has(x.kind)))
      out.repeat =
        kind === 'revise_prompt'
          ? 'These came back after the prompt was revised, so another rewrite may not move them. Try a first-frame picture that already shows it, splitting the action, or the clean stretch.'
          : 'These came back after the references changed too. Splitting the action into shots, the clean stretch, or the edit is more likely to work.'
    return out
  }

  save(jobId, key, review) {
    const job = this.studio().getJob(jobId, { refresh: false })
    const reviews = { ...(job.reviews || {}), [key]: { ...review, at: new Date().toISOString() } }
    this.studio().updateJob(jobId, { reviews })
    return reviews[key]
  }
}
