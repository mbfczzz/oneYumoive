// Builds the vendored IV Studio for the web: its main process and MCP server for Node, its window for a browser.
// iv-studio/src is the vendored source, cut down to what runs through the relay and edited in place.
import { build } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { restyle } from './embed/restyle.mjs'
const here = path.dirname(fileURLToPath(import.meta.url))
const iv = path.join(here, 'iv-studio')
const at = (...p) => path.join(here, ...p)

// The names it gives to new things are saved, so they are Chinese from the start, in the window and in the service
const NAMES = { film: '影片', edit: '剪辑', project: '项目', commercial: '广告片', sequence: '连续镜头', shot: '镜头' }
const unnamed = (code) => code.replace(/\bUntitled (film|edit|project|commercial|sequence|shot)\b/g, (_a, k) => `未命名${NAMES[k]}`)
const names = { name: 'chinese-names', enforce: 'pre', transform: (code, id) => (id.includes('/iv-studio/src/') && /\bUntitled [a-z]/.test(code) ? unnamed(code) : undefined) }
const main = build({
  plugins: [names],
  root: iv,
  configFile: false,
  logLevel: 'warn',
  resolve: { alias: [{ find: /^electron$/, replacement: at('shim/electron.cjs') }, { find: /^electron-updater$/, replacement: at('shim/updater.cjs') }] },
  build: {
    outDir: path.join(iv, 'out/main'),
    emptyOutDir: true,
    ssr: true,
    target: 'node22',
    minify: false,
    rollupOptions: { input: { index: path.join(iv, 'src/main/index.js'), mcp: path.join(iv, 'src/mcp/server.js') }, output: { format: 'cjs', entryFileNames: '[name].js', chunkFileNames: '[name]-[hash].js' } }
  }
})

const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self' data:; connect-src 'self'"
// The original's red drawings, by name, replaced with the main site's own stills (web/img)
const ART = {
  anime: 'style-cel', audio: 'act-cloud', characters: 'actor-linchuan', cloud: 'scene-seacity', create: 'still-1', edit: 'scene-camera', effects: 'type-commerce', framerepair: 'still-4', learn: 'still-4', library: 'scene-bridge', lines: 'type-drama', loras: 'style-ink', music: 'scene-neon',
  'pc-card': 'look-cyber', 'pc-path': 'scene-station', 'pc-scan': 'look-origin', projects: 'type-film', rebuild: 'medium-3d', replace: 'actor-ahe', sequences: 'still-5', settings: 'scene-dock', shinobi: 'act-punch', shots: 'still-2', sizzle: 'type-product', sounds: 'end-water', voices: 'type-visit', workflows: 'medium-mix',
  animalcam: 'style-heal', keyframes: 'end-shutter', musicvideo: 'style-hkneon', reel: 'type-visit', videofix: 'actor-ahe'
}
const web = {
  name: 'iv-studio-for-web',
  enforce: 'pre',
  resolveId(source) {
    const name = /assets\/(?:pages|workflows|audio)\/([\w-]+)\.webp$/.exec(source)?.[1]
    if (!name) return
    if (!ART[name]) throw new Error(`IV Studio changed: no picture chosen for ${name}`)
    // the 960-wide copies: these sit in cards and page headers, the full-size ones made each page megabytes
    return path.join(here, '../web/img/md', `${ART[name]}.webp`)
  },
  transform(code, id) {
    if (!id.includes('/iv-studio/src/')) return
    // the red eye behind the pages goes
    if (id.endsWith('.css')) return restyle(code.replace(/url\('\.\/assets\/eye(?:-closed)?\.webp'\)/g, 'none'))
    const out = code.replaceAll('ivfile://', '/studio/proto/ivfile/').replaceAll('ivmedia://', '/studio/proto/ivmedia/')
    if (id.endsWith('/renderer/src/main.jsx')) return `import ${JSON.stringify(path.join(iv, 'src/preload/index.js'))}\n${out.replace("import App from './App'", `import ${JSON.stringify(at('embed/embed.css'))}\nimport ${JSON.stringify(at('embed/look.css'))}\nimport ${JSON.stringify(at('embed/pop.css'))}\nimport ${JSON.stringify(at('embed/zh.js'))}\nimport App from './App'`)}`
    return out === code ? undefined : out
  },
  transformIndexHtml: (html) => html.replace(/content="default-src[^"]*"/, `content="${CSP}"`).replace('</head>', '<script src="/studio/boot.js"></script><link rel="stylesheet" href="/gel.css"><script type="module" src="/js/dress.js"></script></head>')
}
const page = build({
  root: path.join(iv, 'src/renderer'),
  base: '/studio/',
  configFile: false,
  logLevel: 'warn',
  plugins: [names, web, react()],
  resolve: { alias: [{ find: /^electron$/, replacement: at('shim/web-electron.js') }], dedupe: ['react', 'react-dom'] },
  build: { outDir: path.join(iv, 'out/renderer'), emptyOutDir: true, chunkSizeWarningLimit: 5000 }
})
await Promise.all([main, page])
