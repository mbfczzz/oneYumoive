// 小程序弹层上摆的道具：从 web/img/cut 裁小，存到 miniapp/images/cut；摆在哪算好了写进 miniapp/lib/props.js（尺寸的来处是 web/js/gel.js 的 STAND）。
// 随包带着，断了网弹出来的提示也有画面。要用 sharp：SHARP=/哪里/node_modules/sharp node scripts/mini-cuts.mjs
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import fs from 'node:fs'
import path from 'node:path'
import { STAND } from '../web/js/gel.js'
const here = path.dirname(fileURLToPath(import.meta.url)), sharp = createRequire(import.meta.url)(process.env.SHARP || 'sharp'), from = path.join(here, '../web/img/cut'), to = path.join(here, '../miniapp/images/cut')
const KEYS = ['waste', 'ask-wall', 'ask-end', 'ticket', 'tokens', 'camera', 'slate', 'reels', 'story', 'chair', 'thread', 'fresnel']
/** 头上那一条高 208rpx，色纸占 154；一个单位 11.52rpx（和网页手机上一样大） */
const H = 208, PAPER = 154, U = 11.52, out = {}
fs.rmSync(to, { recursive: true, force: true }); fs.mkdirSync(to, { recursive: true })
for (const k of KEYS) {
  const [w, xr, by, o, sink, flip] = STAND[k], src = path.join(from, `${k}.webp`), { width: W0, height: H0 } = await sharp(src).metadata()
  const full = flip ? await sharp(src).flop().toBuffer() : fs.readFileSync(src), { data, info } = await sharp(full).trim().png().toBuffer({ resolveWithObject: true })
  const x1 = (info.width - info.trimOffsetLeft) / W0, y1 = (info.height - info.trimOffsetTop) / H0, full2 = w * U, wide = (info.width / W0) * full2, high = (info.height / H0) * full2 * (H0 / W0)
  out[k] = [wide, high, 92 - o * U + (xr - x1) * full2, H - (PAPER + (sink - by * w) * U + y1 * full2 * (H0 / W0))].map(Math.round)
  await sharp(data).resize({ width: Math.round(wide * 1.35) }).png({ palette: true, quality: 85, effort: 10, colours: 200, dither: 0.8 }).toFile(path.join(to, `${k}.png`))
}
fs.writeFileSync(path.join(here, '../miniapp/lib/props.js'), `// 由 scripts/mini-cuts.mjs 生成，不要手改。每样道具：[宽, 高, 离右边, 离这一条的底边]，单位 rpx\nmodule.exports = ${JSON.stringify(out).replace(/"([a-z]+)":/g, '$1:').replace(/"/g, "'").replace(/,(?=[a-z'])/g, ', ')}\n`)
console.log(out, fs.readdirSync(to).reduce((s, f) => s + fs.statSync(path.join(to, f)).size, 0) / 1024)
