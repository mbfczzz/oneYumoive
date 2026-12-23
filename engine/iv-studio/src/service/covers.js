// Covers for the Continue rows on Projects, Shots and Edit (Matthew 2026-11-30: "lets have it auto pick a cover but
// they can edit it and set their own"). Each page picks one by itself (a take, a sketch, a frame from the timeline);
// the person can pick another: a frame from the thing itself, or a picture from this PC.
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'

export const isPicture = (f) => /\.(png|jpe?g|webp)$/i.test(String(f || ''))

// A picked cover must be a picture on this PC.
export function checkCover(file) {
  if (file != null && (!isPicture(file) || !fs.existsSync(file))) throw new Error('Pick a picture (PNG, JPG or WebP) on this PC.')
}

// A picked cover still there, else null (a deleted one falls back to the automatic cover).
export const pickedCover = (file) => (file && fs.existsSync(file) ? file : null)

// Where a video's frame at `at` seconds is kept: by the video's path, size and date, so a changed video is cut again.
export function framePath(dir, file, at) {
  const st = fs.statSync(file)
  const key = createHash('sha1').update(`${file}|${st.size}|${st.mtimeMs}|${(+at).toFixed(2)}`).digest('hex').slice(0, 12)
  return path.join(dir, `${key}.jpg`)
}

// A frame from a video, cut once with ffmpeg (run: ffmpeg's arguments -> a promise) and kept in dir.
export async function frameOf(run, file, at, dir) {
  const out = framePath(dir, file, at)
  if (!fs.existsSync(out)) {
    fs.mkdirSync(dir, { recursive: true })
    await run(['-v', 'error', '-y', '-ss', String(Math.max(0, +(+at).toFixed(2))), '-i', file, '-frames:v', '1', '-vf', 'scale=1280:-2', '-q:v', '3', out])
  }
  return out
}
