// What goes up to the relay: phone photos and clips upright, nothing too large, clips as MP4 and sounds as MP3, and the
// sizes the app reads being the ones people see. Files are made here with the bundled ffmpeg.
// Run: node test/sendable.mjs
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import ffmpegStatic from 'ffmpeg-ffprobe-static'

process.env.IV_STUDIO_FAL_QUEUE = 'http://127.0.0.1:9/queue'
process.env.IV_STUDIO_FAL_REST = 'http://127.0.0.1:9/rest'
const { MediaTools, probe } = await import('../src/service/media.js')
const { CLIP_MOST, PICTURE_MOST, sendable } = await import('../src/service/sendable.js')
const { Fal } = await import('../src/service/fal.js')
const { clipForRelay } = await import('../src/service/relaytools.js')

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-send-'))
const at = (n) => path.join(dir, n)
const ff = (...a) => execFileSync(ffmpegStatic.ffmpegPath, ['-v', 'error', '-y', ...a])
const see = (f) => probe(ffmpegStatic.ffprobePath, f)
const px = (f, x, y) => [...execFileSync(ffmpegStatic.ffmpegPath, ['-v', 'error', '-i', f, '-frames:v', '1', '-vf', `crop=2:2:${x}:${y},scale=1:1,format=rgb24`, '-f', 'rawvideo', '-'])]
const red = ([r, g, b]) => r > 180 && g < 90 && b < 90
let n = 0
const ok = (what) => (n++, console.log(`ok  ${what}`))

// a photo as a phone writes it: the pixels lying down, and a note (EXIF orientation) to turn them
function noted(src, out, orientation) {
  const jpg = fs.readFileSync(src)
  const tiff = Buffer.from([0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, 0, 0, 0, 0])
  const body = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff])
  fs.writeFileSync(out, Buffer.concat([jpg.subarray(0, 2), Buffer.from([0xff, 0xe1, 0, body.length + 2]), body, jpg.subarray(2)]))
}
// 640x480 with a red block at the left edge: turned a quarter clockwise, the block is at the top
ff('-f', 'lavfi', '-i', 'color=c=blue:s=640x480', '-frames:v', '1', '-vf', 'drawbox=0:0:80:480:red:fill', '-q:v', '2', at('flat.jpg'))
noted(at('flat.jpg'), at('手机 照片.jpg'), 6)
noted(at('flat.jpg'), at('upside.jpg'), 3)

{
  const a = await see(at('flat.jpg'))
  const b = await see(at('手机 照片.jpg'))
  const c = await see(at('upside.jpg'))
  assert.deepEqual([a.width, a.height, a.turned], [640, 480, undefined])
  assert.deepEqual([b.width, b.height, b.turned], [480, 640, true])
  assert.deepEqual([c.width, c.height, c.turned], [640, 480, true])
  ok('a phone photo is measured the way it is seen')
}
{
  const same = await sendable(at('flat.jpg'))
  assert.equal(same.file, at('flat.jpg'))
  same.done()
  assert.ok(fs.existsSync(at('flat.jpg')), 'the original must stay')
  const before = fs.readFileSync(at('手机 照片.jpg'))
  const { file, done } = await sendable(at('手机 照片.jpg'))
  assert.equal(path.basename(file), '手机 照片.jpg')
  const i = await see(file)
  assert.deepEqual([i.width, i.height, i.turned], [480, 640, undefined])
  assert.ok(red(px(file, 240, 10)) && !red(px(file, 240, 600)), 'the red block belongs at the top')
  done()
  assert.ok(!fs.existsSync(file) && !fs.existsSync(path.dirname(file)), 'the copy must be cleared away')
  assert.ok(before.equals(fs.readFileSync(at('手机 照片.jpg'))), 'the original must not change')
  const up = await sendable(at('upside.jpg'))
  assert.ok(red(px(up.file, 630, 240)) && !red(px(up.file, 10, 240)))
  up.done()
  ok('a phone photo goes up the right way round, the original untouched')
}
{
  ff('-f', 'lavfi', '-i', 'color=c=gray:s=3840x2160,noise=alls=60:allf=t', '-frames:v', '1', at('big.png'))
  assert.ok(fs.statSync(at('big.png')).size > PICTURE_MOST, 'the test picture must be too large to begin with')
  const { file, done } = await sendable(at('big.png'))
  const i = await see(file)
  assert.ok(fs.statSync(file).size <= PICTURE_MOST, `${fs.statSync(file).size}`)
  assert.ok(Math.abs(i.width / i.height - 16 / 9) < 0.01 && i.width >= 1536, `${i.width}x${i.height}`)
  assert.match(file, /big\.png$/)
  done()
  ff('-f', 'lavfi', '-i', 'color=c=red:s=7000x500', '-frames:v', '1', at('wide.jpg'))
  const w = await sendable(at('wide.jpg'))
  assert.equal((await see(w.file)).width, 3800)
  w.done()
  ff('-f', 'lavfi', '-i', 'color=c=red:s=320x200', '-frames:v', '1', at('old.bmp'))
  const b = await sendable(at('old.bmp'))
  assert.match(b.file, /old\.png$/)
  assert.equal((await see(b.file)).width, 320)
  b.done()
  ok('a picture too large for the relay is made smaller, and a BMP goes as a PNG')
}
{
  // a clip filmed upright: 640x360 in the file, 360x640 to look at
  ff('-f', 'lavfi', '-i', 'color=c=blue:s=640x360:r=24:d=1,drawbox=0:0:80:360:red:fill', '-f', 'lavfi', '-i', 'sine=d=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', at('flat.mp4'))
  ff('-display_rotation', '-90', '-i', at('flat.mp4'), '-c', 'copy', at('phone.mov'))
  const i = await see(at('phone.mov'))
  assert.deepEqual([i.width, i.height, i.turned, i.kind], [360, 640, true, 'video'])
  const same = await sendable(at('flat.mp4'))
  assert.equal(same.file, at('flat.mp4'))
  const { file, done } = await sendable(at('phone.mov'))
  const o = await see(file)
  assert.deepEqual([o.width, o.height, o.turned, o.hasAudio], [360, 640, undefined, true])
  assert.match(file, /phone\.mp4$/)
  const top = red(px(file, 180, 10))
  assert.notEqual(top, red(px(file, 180, 620)), 'the red block is at one end, not down a side')
  done()
  // what Change this video and Upscale send
  await clipForRelay(ffmpegStatic.ffmpegPath, at('phone.mov'), at('sent.mp4'), { info: i })
  const s = await see(at('sent.mp4'))
  assert.deepEqual([s.width, s.height], [360, 640], 'an upright clip must not be squashed flat')
  ff('-f', 'lavfi', '-i', 'testsrc2=s=2160x3840:r=5:d=0.4', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', at('4k.mp4'))
  const k = await sendable(at('4k.mp4'))
  const kk = await see(k.file)
  assert.deepEqual([kk.width, kk.height], [1080, 1920])
  k.done()
  ff('-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=10:d=0.5', '-c:v', 'libvpx', at('rec.webm'))
  const r = await sendable(at('rec.webm'))
  assert.match(r.file, /rec\.mp4$/)
  assert.equal((await see(r.file)).width, 320)
  r.done()
  assert.ok(CLIP_MOST >= 50 * 1024 * 1024)
  ok('an upright clip stays upright, 4K comes down to 1080p, and a WebM goes as an MP4')
}
{
  ff('-f', 'lavfi', '-i', 'sine=d=2', '-c:a', 'aac', at('语音备忘录.m4a'))
  ff('-f', 'lavfi', '-i', 'sine=d=2', at('line.wav'))
  const wav = await sendable(at('line.wav'))
  assert.equal(wav.file, at('line.wav'))
  const { file, done } = await sendable(at('语音备忘录.m4a'))
  assert.match(file, /语音备忘录\.mp3$/)
  const i = await see(file)
  assert.ok(i.kind === 'audio' && Math.abs(i.duration - 2) < 0.15, `${i.duration}`)
  done()
  ok('a voice memo goes as an MP3')
}
{
  fs.writeFileSync(at('broken.jpg'), 'not a picture')
  const same = await sendable(at('broken.jpg'))
  assert.equal(same.file, at('broken.jpg'))
  fs.writeFileSync(at('broken.m4a'), 'not a sound')
  await assert.rejects(sendable(at('broken.m4a')), /broken\.m4a 打不开/)
  const left = fs.readdirSync(os.tmpdir()).filter((x) => x.startsWith('yy-send-'))
  assert.deepEqual(left, [], 'nothing may be left behind')
  ok('a file that can’t be read is said so, or left to the relay')
}
{
  // the upload itself: the name, the type and the bytes are the copy's
  const calls = []
  const fal = new Fal(() => 'k', {
    fetchImpl: async (url, o) => {
      calls.push([o.method, url, o.headers?.['Content-Type'], o.body])
      return o.method === 'POST' ? new Response(JSON.stringify({ upload_url: 'http://127.0.0.1:9/put/x', file_url: 'https://site/ref/x' })) : new Response('{}')
    }
  })
  assert.equal(await fal.upload(at('手机 照片.jpg')), 'https://site/ref/x')
  assert.deepEqual(JSON.parse(calls[0][3]), { content_type: 'image/jpeg', file_name: '手机 照片.jpg' })
  fs.writeFileSync(at('got.jpg'), calls[1][3])
  const i = await see(at('got.jpg'))
  assert.deepEqual([i.width, i.height, i.turned], [480, 640, undefined])
  calls.length = 0
  await fal.upload(at('语音备忘录.m4a'))
  assert.deepEqual(JSON.parse(calls[0][3]), { content_type: 'audio/mpeg', file_name: '语音备忘录.mp3' })
  await assert.rejects(fal.upload(at('gone.png')), /找不到文件 gone\.png/)
  fs.writeFileSync(at('notes.txt'), 'x')
  await assert.rejects(fal.upload(at('notes.txt')), /不能用 notes\.txt/)
  ok('an upload names and sends the copy')
}
{
  // cropping in the reference editor: the window's coordinates are the upright picture's
  const tools = new MediaTools({ dataDir: dir, ffmpeg: ffmpegStatic.ffmpegPath, ffprobe: ffmpegStatic.ffprobePath })
  const p = await tools.prepare({ file: at('手机 照片.jpg'), crop: { x: 0, y: 300, w: 480, h: 340 } })
  assert.deepEqual([p.width, p.height], [480, 340])
  ok('a crop of a phone photo is the part that was chosen')
}
fs.rmSync(dir, { recursive: true, force: true })
console.log(`all ${n} passed`)
