// Started by the Rust server. Arguments a restart asked for (Incognito's one-use ticket) are read once and removed.
const fs = require('node:fs')
const path = require('node:path')
const file = path.join(process.env.YY_ENGINE_DATA, 'user', 'relaunch-args.json')
try {
  const args = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.unlinkSync(file)
  process.argv.push(...args.filter((a) => String(a).startsWith('--iv-')))
} catch {}
process.on('unhandledRejection', (e) => console.error('unhandled:', e?.stack || e))
require('./iv-studio/out/main/index.js')
