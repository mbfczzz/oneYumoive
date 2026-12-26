// A reference in a form every model takes, made just before it goes up (fal.js upload): a phone's photo or clip turned
// upright (its file holds it lying down, with a note saying which way is up that not every model reads), a picture or a
// clip no bigger than the relay's strictest source allows, any other clip as an MP4 and any other sound as an MP3.
// The original is never touched, and a file that is fine goes up as it is.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import ffmpegStatic from 'ffmpeg-ffprobe-static'
import { probe } from './media.js'

const MB = 1024 * 1024
const PICTURE = /\.(png|jpe?g|webp|bmp|gif)$/i
const CLIP = /\.(mp4|mov|m4v|webm|mkv|avi)$/i
const SOUND = /\.(m4a|flac|ogg|opus|aac)$/i // WAV and MP3 are taken as they are
export const PICTURE_MOST = 9.5 * MB
export const CLIP_MOST = 50 * MB
const SIDES = [3800, 3072, 2560, 2048, 1536] // tried in turn until the picture is small enough
// what a clip may take a second (bits) so that all of it stays inside CLIP_MOST; the encoder may run a second ahead
const flow = (seconds) => Math.floor((CLIP_MOST * 0.92 * 8) / (seconds + 1)) - 192000
const inside = (side) => `scale=w='min(${side},iw)':h='min(${side},ih)':force_original_aspect_ratio=decrease:flags=lanczos`

const ffmpeg = (args) =>
  new Promise((resolve, reject) => {
    const p = spawn(ffmpegStatic.ffmpegPath, ['-v', 'error', '-nostdin', '-y', ...args], { windowsHide: true })
    let err = ''
    p.stderr.on('data', (d) => (err += d))
    p.on('error', reject)
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(err.trim().split('\n').pop() || String(code)))))
  })

// → { file, done }: the file to send, and what clears the copy away afterwards. longest: a clip's longest side at most.
export async function sendable(file, { longest = 1920 } = {}) {
  const as = { file, done: () => {} }
  const kind = PICTURE.test(file) ? 'picture' : CLIP.test(file) ? 'clip' : SOUND.test(file) ? 'sound' : null
  if (!kind) return as
  const taken = /\.(png|jpe?g|webp|mp4|mov)$/i.test(file)
  const info = kind === 'sound' ? null : await probe(ffmpegStatic.ffprobePath, file).catch(() => null)
  const { size } = fs.statSync(file)
  const side = Math.max(info?.width || 0, info?.height || 0)
  // one that can't be read here goes as it is: the relay says what's wrong with it
  if (taken && (!side || (!info.turned && size <= (kind === 'clip' ? CLIP_MOST : PICTURE_MOST) && side <= (kind === 'clip' ? longest : 6000)))) return as
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yy-send-'))
  const done = () => fs.rmSync(dir, { recursive: true, force: true })
  const out = path.join(dir, `${path.basename(file).replace(/\.[^.]+$/, '')}.${kind === 'clip' ? 'mp4' : kind === 'sound' ? 'mp3' : /\.jpe?g$/i.test(file) ? 'jpg' : 'png'}`)
  try {
    if (kind === 'sound') await ffmpeg(['-i', file, '-vn', '-c:a', 'libmp3lame', '-b:a', '192k', out])
    else if (kind === 'clip') {
      const most = info?.duration > 0 ? flow(info.duration) : 0
      if (most < 0) throw new Error('这段视频太长')
      await ffmpeg(['-i', file, '-map', '0:v:0', '-map', '0:a:0?', '-vf', `${inside(longest)}:force_divisible_by=2,format=yuv420p`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', ...(most ? ['-maxrate', String(most), '-bufsize', String(most)] : []), '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', out])
    }
    else
      for (const most of SIDES) {
        await ffmpeg(['-i', file, '-vf', inside(most), '-frames:v', '1', ...(out.endsWith('.jpg') ? ['-q:v', '2'] : []), out])
        if (fs.statSync(out).size <= PICTURE_MOST) break
      }
    return { file: out, done }
  } catch (err) {
    done()
    if (taken) return as
    throw new Error(`${path.basename(file)} 打不开，可能已经损坏（${err.message.slice(0, 120)}）。`)
  }
}
