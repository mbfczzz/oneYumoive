// 小程序用的图标：从网页的两套图标里取出 miniapp 里写到的那几个（class="i i-名字"），做成 miniapp/icons.wxss。
// 小程序的 wxml 里不能写 svg，所以用遮罩：颜色跟着文字走，大小跟着字号走。加了新图标以后跑一遍：node scripts/mini-icons.mjs
import fs from 'node:fs'
import path from 'node:path'
const root = path.join(path.dirname(new URL(import.meta.url).pathname), '..'), read = (f) => fs.readFileSync(path.join(root, f), 'utf8')
const all = {}
for (const f of ['web/js/core.js', 'web/js/art.js']) for (const m of read(f).matchAll(/([a-z]+): '(<(?:path|circle|rect|ellipse|line|polyline|polygon|g)\b[^']*)'/g)) all[m[1]] = m[2]
const used = new Set(), walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.(wxml|js|wxs)$/.test(e.name)) for (const m of fs.readFileSync(p, 'utf8').matchAll(/\bi-([a-z]+)\b/g)) used.add(m[1]) } }
walk(path.join(root, 'miniapp'))
const miss = [...used].filter((n) => !all[n]); if (miss.length) { console.error(`没有这几个图标：${miss.join('、')}`); process.exit(1) }
const css = [...used].sort().map((n) => { const u = `url("data:image/svg+xml;base64,${Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="48" height="48" fill="none" stroke="#000" color="#000" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${all[n]}</svg>`).toString('base64')}")`; return `.i-${n}{-webkit-mask-image:${u};mask-image:${u}}` })
fs.writeFileSync(path.join(root, 'miniapp/icons.wxss'), `/* 由 scripts/mini-icons.mjs 生成，不要手改 */\n.i{display:inline-block;width:1em;height:1em;background-color:currentColor;-webkit-mask-size:100% 100%;mask-size:100% 100%;-webkit-mask-repeat:no-repeat;mask-repeat:no-repeat;flex:none;vertical-align:-.14em}\n${css.join('\n')}\n`)
console.log(`${used.size} 个图标`)
