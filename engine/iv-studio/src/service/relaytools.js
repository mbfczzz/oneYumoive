// What used to need a graphics card and now runs through the person's own relay: changing a video that exists (people,
// place, weather, one stretch of it), making it larger or smoother, and new sound for it. The server's bridge.rs says
// which of the relay's models does each (GET /tools) and passes the requests on; the rest here is ffmpeg on this machine.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

export * from './videoedits.js'

export const EDIT_ENDPOINT = 'yy/video-edit'
export const UPSCALE_ENDPOINT = 'yy/upscale'
export const AUDIO_ENDPOINT = 'yy/audio'
export const RELAY = 'relay' // plan.engine of the jobs made here

const even = (n) => Math.max(2, Math.round(n / 2) * 2)
const round = (n) => Math.round(n * 1000) / 1000

// ---------- what the relay has ----------
let kept = null
export async function relayTools({ fresh = false } = {}) {
  if (!fresh && kept && Date.now() - kept.at < 30000) return kept.tools
  const base = String(process.env.IV_STUDIO_FAL_QUEUE || '').replace(/\/queue\/?$/, '')
  const no = (detail) => ({ edit: { ready: false, detail }, upscale: { ready: false, detail }, split: false, translate: false })
  try {
    const r = await fetch(`${base}/tools`, { headers: { Authorization: `Key ${process.env.YY_ENGINE_TOKEN}` }, signal: AbortSignal.timeout(30000) })
    if (!r.ok) return no('主站没有回应，请稍后再试。')
    const tools = await r.json()
    kept = { at: Date.now(), tools }
    return tools
  } catch {
    return no('连不上主站，请稍后再试。')
  }
}

// ---------- the clip as the relay takes it ----------
const run = (ffmpeg, args) =>
  new Promise((resolve, reject) => {
    const p = spawn(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { windowsHide: true })
    let err = ''
    p.stderr.on('data', (d) => (err += d))
    p.on('error', reject)
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`视频处理失败：${err.trim().split('\n').pop() || code}`))))
  })
// An H.264 copy the models take: 1080p at most, even sides, whole seconds' worth of frames. A clip shorter than least
// holds its last frame until then (cut off again afterwards).
export async function clipForRelay(ffmpeg, file, out, { info, from = 0, to = null, least = 0, longest = 1920 }) {
  const seconds = round((to ?? info.duration) - from)
  const pad = Math.max(0, least + 0.05 - seconds)
  const k = Math.min(1, longest / Math.max(info.width, info.height))
  const vf = [`scale=${even(info.width * k)}:${even(info.height * k)}:flags=lanczos`, ...(pad ? [`tpad=stop_mode=clone:stop_duration=${pad.toFixed(3)}`] : []), 'format=yuv420p'].join(',')
  fs.mkdirSync(path.dirname(out), { recursive: true })
  const len = round(seconds + pad)
  await run(ffmpeg, ['-ss', String(from), '-t', String(seconds), '-i', file, '-map', '0:v:0', '-map', '0:a:0?', '-vf', vf, ...(pad ? ['-af', 'apad'] : []), '-t', String(len), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '17', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', out])
  return { file: out, seconds, sent: len }
}
// The model's video at the source's length, with the source's own sound put back (sound: a file with sound, from its
// second `from`) or the model's kept.
export async function settleClip(ffmpeg, made, out, { seconds = null, sound = null, from = 0 } = {}) {
  const cut = seconds ? ['-t', String(seconds)] : []
  if (sound) await run(ffmpeg, ['-i', made, '-ss', String(from), '-i', sound, '-map', '0:v:0', '-map', '1:a:0?', ...cut, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', out])
  else await run(ffmpeg, ['-i', made, ...cut, '-map', '0:v:0', '-map', '0:a:0?', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', out])
  return out
}
