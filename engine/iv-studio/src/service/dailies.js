// The reel after a batch (batches.js): every take after a card saying which shot it is and what the checks saw (ranking.js:
// cuts, frames held, stills, sharpness), each shot's best take first; and a page of notes saying what to look at first.
// Into Videos/IV Studio/Dailies/<batch> <date>/. The plan and the notes are pure; the reel is ffmpeg, a piece per take.
import fs from 'node:fs'
import path from 'node:path'
import { bestTake, whyFailed } from './batches.js'

export const isProblem = (r) => /切走|不一致|不动|最模糊/.test(r)

// Every take of every shot that was made: [{ shot, label, candidate, file, best, score, reasons }]
export function dailiesPlan(batch, jobs) {
  return batch.shots.flatMap((s, i) => {
    const job = jobs[s.jobId]
    if (job?.status !== 'success') return []
    const best = bestTake(job)
    const takes = (job.outputs || []).filter((o) => o.kind === 'preview')
    return [...takes]
      .sort((a, b) => (b.candidate === best?.candidate) - (a.candidate === best?.candidate) || a.candidate - b.candidate)
      .map((o) => {
        const r = job.ranking?.takes?.find((t) => t.candidate === o.candidate)
        return { shot: i + 1, label: s.label, candidate: o.candidate || 1, out: o, best: takes.length > 1 && o.candidate === best?.candidate, score: r?.score ?? null, reasons: r?.reasons || [] }
      })
  })
}
const named = (p, batch) => `第 ${p.shot} 个镜头${batch.takes > 1 ? `，第 ${p.candidate} 条` : ''}`

export function dailiesNotes(batch, jobs, plan = dailiesPlan(batch, jobs)) {
  const lead = plan.filter((p) => p.best || batch.takes === 1)
  const missed = batch.shots.map((s, i) => ({ n: i + 1, s, job: jobs[s.jobId] })).filter((r) => r.job?.status !== 'success')
  const line = (p) => `- ${named(p, batch)}${p.best ? '（这个镜头里最好的）' : ''}：${p.label}${p.reasons.length ? `。${p.reasons.join('；')}` : ''}`
  const part = (title, rows) => (rows.length ? ['', `## ${title}`, '', ...rows] : [])
  return `${[
    `# ${batch.name}`,
    '',
    `${batch.createdAt.slice(0, 10)} 开始，${batch.shots.length} 个镜头做好 ${batch.shots.length - missed.length} 个，一共 ${plan.length} 条。`,
    ...part('先看这几条', [...lead].sort((a, b) => (b.score ?? -1) - (a.score ?? -1)).slice(0, 3).map(line)),
    ...part('有地方要留意', lead.filter((p) => p.reasons.some(isProblem)).map((p) => `- ${named(p, batch)}：${p.reasons.filter(isProblem).join('；')}`)),
    ...part('全部', plan.map(line)),
    ...part('没有做成', missed.map((r) => `- 第 ${r.n} 个：${r.s.label}（${whyFailed(r.s, r.job)}）`)),
    '',
    '自动检查只看中途有没有切走、首尾帧对不对、有没有不动的画面和清晰度，好不好看还得你自己看。'
  ].join('\n')}\n`
}

const CARD = 1.6 // seconds
const safe = (s) => String(s || '').replace(/[^\p{L}\p{N} -]+/gu, '').replace(/\s+/g, ' ').trim().slice(0, 40) || '日报'

// { folder, reel, notes, takes }. edits: runs ffmpeg and probes; fontFor(text): a font file with its characters.
export async function makeDailies({ batch, jobs, outDir, edits, fontFor, localCopy, stamp = new Date() }) {
  const plan = dailiesPlan(batch, jobs)
  const folder = path.join(outDir, `${safe(batch.name)} ${stamp.toISOString().slice(0, 10)} ${batch.id.slice(-4)}`)
  const work = path.join(folder, '.work')
  fs.mkdirSync(work, { recursive: true })
  let reel = null
  try {
    const parts = []
    for (const [k, p] of plan.entries()) {
      const clip = await localCopy(p.out).catch(() => null)
      if (!clip) continue
      const info = await edits.probe(clip).catch(() => null)
      const write = (name, text, size, y, color) => {
        const file = path.join(work, `${k}_${name}.txt`)
        fs.writeFileSync(file, text || ' ')
        return `drawtext=fontfile='${fontFor(text)}':textfile='${file}':fontsize=${size}:fontcolor=${color}:${y}`
      }
      const card = [write('a', `${named(p, batch)}${p.best ? ' · 最好的一条' : ''}`, 56, 'x=90:y=240', '#f2f2f2'), write('b', p.label.slice(0, 44), 30, 'x=90:y=330', '#b5b5b5'), write('c', p.reasons.join('；').slice(0, 50), 26, 'x=90:y=384', p.reasons.some(isProblem) ? '#ff8a8a' : '#b5b5b5')].join(',')
      const corner = `${write('d', named(p, batch), 24, 'x=24:y=h-56', 'white@0.9')}:box=1:boxcolor=black@0.5:boxborderw=8`
      const out = path.join(work, `${String(k).padStart(3, '0')}.mp4`)
      const quiet = 'anullsrc=r=48000:cl=stereo'
      const n = (info?.duration || 5).toFixed(3)
      await edits.run(['-y', '-v', 'error', '-f', 'lavfi', '-i', `color=c=0x0a0a0a:s=1280x720:r=24:d=${CARD}`, '-f', 'lavfi', '-t', String(CARD), '-i', quiet, '-i', clip, ...(info?.hasAudio ? [] : ['-f', 'lavfi', '-t', n, '-i', quiet]),
        '-filter_complex', `[0:v]${card},format=yuv420p,setsar=1[cv];[2:v]fps=24,scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,setsar=1,${corner},format=yuv420p[tv];[${info?.hasAudio ? 2 : 3}:a]aresample=48000,aformat=channel_layouts=stereo,apad,atrim=0:${n}[ta];[1:a]aformat=channel_layouts=stereo[ca];[cv][ca][tv][ta]concat=n=2:v=1:a=1[v][a]`,
        '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-r', '24', '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', out])
      parts.push(out)
    }
    if (parts.length) {
      const list = path.join(work, 'list.txt')
      fs.writeFileSync(list, parts.map((f) => `file '${f.replace(/'/g, "'\\''")}'`).join('\n'))
      reel = path.join(folder, `${safe(batch.name)} 合集.mp4`)
      await edits.run(['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-movflags', '+faststart', reel])
    }
  } finally {
    fs.rmSync(work, { recursive: true, force: true })
  }
  const notes = path.join(folder, `${safe(batch.name)} 说明.md`)
  fs.writeFileSync(notes, dailiesNotes(batch, jobs, plan))
  return { folder, reel, notes, takes: plan.length }
}
