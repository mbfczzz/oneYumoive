// A small still of a video, for walls of tiles (Dashboard, Shots, the Library): one 640 px frame from ffmpeg in place
// of a whole <video> per tile (Matthew 2026-12-21, "it takes a bit to load": eight waiting takes took 7 seconds).
// Stills live in memory only and go when IV Studio closes, so nothing about a render is written anywhere new, and
// Incognito's stay as private as its renders.
import { spawn } from 'node:child_process'

export class Posters {
  // max: stills kept; atOnce: ffmpeg runs side by side; grab(input): Promise<Buffer | null> (tests)
  constructor({ ffmpeg, max = 400, atOnce = 4, timeoutMs = 15000, grab = null }) {
    Object.assign(this, { ffmpeg, max, atOnce, timeoutMs, kept: new Map(), going: new Map(), waiting: [], busy: 0 })
    this.grab = grab || ((input) => this.frame(input))
  }

  // The still for a video's address, made once. Null when it can't be made; that isn't kept, so it's tried again.
  get(input) {
    const hit = this.kept.get(input)
    if (hit) {
      this.kept.delete(input) // the ones looked at last stay
      this.kept.set(input, hit)
      return Promise.resolve(hit)
    }
    if (this.going.has(input)) return this.going.get(input)
    const job = this.slot()
      .then(() => this.grab(input))
      .catch(() => null)
      .then((jpg) => {
        this.busy--
        this.waiting.shift()?.()
        this.going.delete(input)
        if (jpg) this.kept.set(input, jpg)
        while (this.kept.size > this.max) this.kept.delete(this.kept.keys().next().value)
        return jpg
      })
    this.going.set(input, job)
    return job
  }
  slot() {
    const take = () => void this.busy++
    return this.busy < this.atOnce ? Promise.resolve(take()) : new Promise((r) => this.waiting.push(() => r(take())))
  }
  frame(input) {
    const at = (s) =>
      new Promise((resolve) => {
        const p = spawn(this.ffmpeg, ['-hide_banner', '-v', 'error', ...(s ? ['-ss', String(s)] : []), '-i', input, '-an', '-vf', "scale='min(640,iw)':-2", '-frames:v', '1', '-f', 'image2pipe', '-c:v', 'mjpeg', '-q:v', '4', '-'], { windowsHide: true })
        const out = []
        const stop = setTimeout(() => p.kill(), this.timeoutMs)
        p.stdout.on('data', (d) => out.push(d))
        p.on('error', () => (clearTimeout(stop), resolve(null)))
        p.on('close', () => (clearTimeout(stop), resolve(out.length ? Buffer.concat(out) : null)))
      })
    // a third of a second in, like the tiles; the first frame when it's shorter than that
    return at(0.3).then((f) => f || at(0))
  }
}
