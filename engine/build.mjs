// Builds the vendored IV Studio for the web: its main process and MCP server for Node, its window for a browser.
// Nothing under iv-studio/src is edited; what differs is swapped here at build time.
import { build } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const here = path.dirname(fileURLToPath(import.meta.url))
const iv = path.join(here, 'iv-studio')
const at = (...p) => path.join(here, ...p)

const main = build({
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

const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://*.civitai.com; media-src 'self' blob: https://*.civitai.com; font-src 'self' data:; connect-src 'self'"
const web = {
  name: 'iv-studio-for-web',
  enforce: 'pre',
  transform(code, id) {
    if (!id.includes('/iv-studio/src/')) return
    const out = code.replaceAll('ivfile://', '/studio/proto/ivfile/').replaceAll('ivmedia://', '/studio/proto/ivmedia/')
    if (id.endsWith('/renderer/src/main.jsx')) return `import ${JSON.stringify(path.join(iv, 'src/preload/index.js'))}\n${out}`
    return out === code ? undefined : out
  },
  transformIndexHtml: (html) => html.replace(/content="default-src[^"]*"/, `content="${CSP}"`).replace('</head>', '<script src="/studio/boot.js"></script></head>')
}
const page = build({
  root: path.join(iv, 'src/renderer'),
  base: '/studio/',
  configFile: false,
  logLevel: 'warn',
  plugins: [web, react()],
  resolve: { alias: [{ find: /^electron$/, replacement: at('shim/web-electron.js') }], dedupe: ['react', 'react-dom'] },
  build: { outDir: path.join(iv, 'out/renderer'), emptyOutDir: true, chunkSizeWarningLimit: 5000 }
})
await Promise.all([main, page])
