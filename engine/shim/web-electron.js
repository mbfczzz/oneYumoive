// The page side of the stand-in: IV Studio's own preload (../iv-studio/src/preload/index.js) runs in the page against
// this instead of Electron, so window.ivstudio is the same object with the same 360 calls.
const boot = window.__YY_ENGINE__ // { uploads } from /studio/boot.js
const client = crypto.randomUUID()
const listeners = new Map()
const uploads = new Map() // server path -> promise of the upload that makes it

const toast = (text) => {
  const el = document.createElement('div')
  el.textContent = text
  el.style.cssText = 'position:fixed;left:50%;bottom:28px;transform:translateX(-50%);background:#17292f;color:#fff;border:1px solid #ffc875;border-radius:8px;padding:12px 18px;z-index:99999;max-width:80vw;font:14px sans-serif'
  document.body.append(el)
  setTimeout(() => el.remove(), 8000)
}
const b64 = (bytes) => {
  let s = ''
  for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768))
  return btoa(s)
}
const pack = (v) => JSON.stringify(v, (_k, x) => (x instanceof ArrayBuffer ? { __bin: b64(new Uint8Array(x)) } : ArrayBuffer.isView(x) ? { __bin: b64(new Uint8Array(x.buffer, x.byteOffset, x.byteLength)) } : x))
const unpack = (t) => JSON.parse(t, (_k, x) => (x && typeof x === 'object' && typeof x.__bin === 'string' ? Uint8Array.from(atob(x.__bin), (c) => c.charCodeAt(0)) : x))
const post = async (url, data) => {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-yy': '1' }, body: pack(data) })
  if (r.status === 401) location.href = '/?next=/studio/'
  const t = await r.text()
  if (!r.ok) {
    let msg = t
    try { msg = JSON.parse(t).error || t } catch {}
    throw new Error(msg || `HTTP ${r.status}`)
  }
  return unpack(t)
}

// A File gets its place on the server at once (IV Studio reads paths synchronously); the bytes follow, and any call
// that names the path waits for them.
function pathOf(file) {
  if (file.__yy) return file.__yy
  const id = crypto.randomUUID()
  const name = file.name.replace(/[/\\\0]/g, '_') || 'file'
  const p = `${boot.uploads}/${id}/${name}`
  const job = fetch(`/studio/upload/${id}/${encodeURIComponent(name)}`, { method: 'PUT', headers: { 'x-yy': '1' }, body: file }).then(async (r) => {
    if (!r.ok) throw new Error(`上传失败：${name}（${(await r.text()) || r.status}）`)
  })
  job.catch((e) => toast(e.message))
  uploads.set(p, job)
  file.__yy = p
  return p
}

const modal = (title, build) =>
  new Promise((done) => {
    const d = document.createElement('dialog')
    d.style.cssText = 'background:#14242a;color:#eef3f2;border:1px solid #36505a;border-radius:12px;padding:22px;width:min(520px,90vw);font:15px sans-serif'
    const h = document.createElement('h3')
    h.textContent = title
    h.style.margin = '0 0 14px'
    d.append(h)
    const end = (v) => (d.close(), d.remove(), done(v))
    d.addEventListener('cancel', () => end(null))
    build(d, end)
    document.body.append(d)
    d.showModal()
  })
const button = (label, fn, main) => {
  const b = document.createElement('button')
  b.textContent = label
  b.style.cssText = `padding:9px 16px;border-radius:8px;margin:14px 8px 0 0;cursor:pointer;border:1px solid #36505a;background:${main ? '#ffc875' : '#1d3239'};color:${main ? '#1a1408' : '#fff'}`
  b.onclick = fn
  return b
}
// The browser opens its file chooser only from a click, so the person presses the button here.
const pick = (m) =>
  modal(m.title || (m.folder ? '服务器上的文件夹' : '选择文件'), (d, end) => {
    const input = document.createElement('input')
    input.style.cssText = 'width:100%;box-sizing:border-box;padding:10px;background:#0b1519;color:#fff;border:1px solid #36505a;border-radius:8px'
    if (m.folder) {
      input.placeholder = '/home/…（这是服务器上的路径）'
      input.value = m.start || ''
      d.append(input, button('确定', () => end(input.value.trim() ? [input.value.trim()] : null), true), button('取消', () => end(null)))
      return
    }
    input.type = 'file'
    input.multiple = m.multiple
    input.accept = (m.extensions || []).map((x) => `.${x}`).join(',')
    const go = button('上传并使用', async () => {
      if (!input.files.length) return
      go.disabled = true
      go.textContent = '正在上传…'
      const paths = [...input.files].map(pathOf)
      try {
        await Promise.all(paths.map((p) => uploads.get(p)))
        end(paths)
      } catch {
        go.disabled = false
        go.textContent = '重试'
        for (const f of input.files) delete f.__yy
      }
    }, true)
    d.append(input, go, button('取消', () => end(null)))
  })
const askBox = (m) =>
  modal(m.message, (d, end) => {
    const p = document.createElement('p')
    p.textContent = m.detail
    p.style.whiteSpace = 'pre-wrap'
    d.append(p, ...m.buttons.map((b, i) => button(b, () => end(i), i === 0)))
  })

const ui = {
  pick: async (m) => post('/studio/reply', { id: m.id, value: await pick(m) }),
  ask: async (m) => post('/studio/reply', { id: m.id, value: await askBox(m) }),
  toast: (m) => toast(m.text),
  reload: () => location.reload(),
  goto: (m) => location.assign(m.url),
  copy: (m) => navigator.clipboard?.writeText(m.text).catch(() => modal('复制下面的内容', (d, end) => { const t = document.createElement('textarea'); t.value = m.text; t.style.cssText = 'width:100%;height:240px'; d.append(t, button('关闭', () => end(null))) })),
  fullscreen: (m) => (m.on ? document.documentElement.requestFullscreen?.() : document.fullscreenElement && document.exitFullscreen())?.catch?.(() => {}),
  open: (m) => {
    if (window.open(m.url, '_blank', m.url.startsWith('/') ? 'width=520,height=860' : 'noopener') || !m.url.startsWith('/')) return
    toast(`浏览器拦截了新窗口：${m.url}`)
  },
  download: (m) => {
    const a = document.createElement('a')
    a.href = `/studio/download?p=${encodeURIComponent(m.path)}`
    a.download = m.name
    a.click()
  }
}

let opened
const ready = new Promise((r) => (opened = r))
const es = new EventSource(`/studio/events?client=${client}`)
es.onopen = opened
es.onerror = () => opened() // calls still work without the event stream
es.onmessage = (e) => {
  const m = unpack(e.data)
  if (m.ui) return ui[m.ui]?.(m)
  for (const cb of listeners.get(m.channel) || []) cb({}, m.payload)
}

export const ipcRenderer = {
  async invoke(channel, ...args) {
    await ready
    if (uploads.size) {
      const text = JSON.stringify(args) || ''
      await Promise.all([...uploads].filter(([p]) => text.includes(JSON.stringify(p).slice(1, -1))).map(([, job]) => job))
    }
    return post('/studio/ipc', { client, channel, args })
  },
  on: (c, cb) => (listeners.has(c) || listeners.set(c, new Set()), listeners.get(c).add(cb)),
  removeListener: (c, cb) => listeners.get(c)?.delete(cb)
}
export const webUtils = { getPathForFile: pathOf }
export const contextBridge = { exposeInMainWorld: (name, api) => (window[name] = api) }

// The cloud models run through the operator's own relay (server/src/bridge.rs); IV Studio's own words still say fal.ai.
if (boot.relay && !localStorage.yy_relay_note) {
  const show = () => {
    const el = document.createElement('div')
    el.style.cssText = 'position:fixed;right:16px;bottom:16px;max-width:360px;background:#17292f;color:#fff;border:1px solid #ffc875;border-radius:10px;padding:14px 16px;z-index:99998;font:13px/1.6 sans-serif'
    const p = document.createElement('div')
    p.textContent = '云端生成走你的中转站。页面里的 fal.ai 字样和美元价格是原软件自带的，实际模型和扣费以中转站为准。本地模型、LoRA 训练和本地配音需要显卡，这台服务器上用不了。'
    el.append(p, button('知道了', () => { localStorage.yy_relay_note = 1; el.remove() }, true))
    document.body.append(el)
  }
  document.body ? show() : addEventListener('DOMContentLoaded', show)
}
