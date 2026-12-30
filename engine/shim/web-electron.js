// The page side of the stand-in: IV Studio's own preload (../iv-studio/src/preload/index.js) runs in the page against
// this instead of Electron, so window.ivstudio is the same object with the same 360 calls.
const boot = window.__YY_ENGINE__ // { uploads } from /studio/boot.js
// opened by its own address: the main site shows it inside its frame. The chat's own window stays as it is.
if (window === top && !location.hash && !location.search) location.replace('/#/studio/home')
const client = crypto.randomUUID()
window.__yyClient = client // this tab's name on the server
const listeners = new Map()
const uploads = new Map() // server path -> promise of the upload that makes it

const toast = (text) => {
  const el = document.createElement('div')
  el.textContent = text
  el.style.cssText = 'position:fixed;left:50%;bottom:28px;transform:translateX(-50%);background:#1c1c1c;color:#fff;border:1px solid #333;border-radius:10px;padding:12px 18px;z-index:99999;max-width:80vw;font:15px/1.6 var(--body,sans-serif)'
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
  const body = pack(data)
  // the tab is closing or hidden: a small save still gets sent after the page is gone
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-yy': '1' }, body, keepalive: document.hidden && body.length < 20000 })
  // signed out: the main site shows its login page and comes back here afterwards, with this page kept as it is
  if (r.status === 401) parent !== window && parent.__yyOut ? parent.__yyOut() : (location.href = '/#/studio/home')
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
function pathOf(file, progress) {
  if (file.__yy) return file.__yy
  const id = crypto.randomUUID()
  const name = file.name.replace(/[/\\\0]/g, '_') || 'file'
  const p = `${boot.uploads}/${id}/${name}`
  const job = new Promise((ok, no) => {
    const x = new XMLHttpRequest()
    x.open('PUT', `/studio/upload/${id}/${encodeURIComponent(name)}`)
    x.setRequestHeader('x-yy', '1')
    if (progress) x.upload.onprogress = (e) => e.lengthComputable && progress(Math.min(99, Math.round((100 * e.loaded) / e.total)))
    x.onload = () => (x.status < 300 ? (progress?.(100), ok()) : no(new Error(`上传失败：${name}（${x.responseText || x.status}）`)))
    x.onerror = () => no(new Error(`上传失败：${name}（网络断开）`))
    x.send(file)
  })
  job.catch((e) => toast(e.message))
  uploads.set(p, job)
  file.__yy = p
  return p
}

const el = (tag, cls, text) => {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text != null) e.textContent = text
  return e
}
const modal = (title, build) =>
  new Promise((done) => {
    if (document.querySelector('dialog.yy-dlg[open]')) return done(null) // 连点两下：已经开着一个，第二下不算
    const d = el('dialog', 'yy-dlg')
    d.setAttribute('aria-label', title)
    const head = el('div', 'yy-head')
    const x = el('button', 'yy-x')
    x.type = 'button'
    x.setAttribute('aria-label', '关闭')
    x.innerHTML = '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>'
    head.append(el('h2', '', title), x)
    d.append(head)
    const end = (v) => (d.close(), d.remove(), done(v))
    x.onclick = () => end(null)
    d.addEventListener('cancel', (e) => (e.preventDefault(), end(null)))
    d.addEventListener('keydown', (e) => e.key === 'Escape' && e.stopPropagation()) // Esc 只关这一层：底下那个弹窗也在听
    build(d, end)
    document.body.append(d)
    d.showModal()
  })
const button = (label, fn, main) => {
  const b = el('button', `btn${main ? ' btn-primary' : ''}`, label)
  b.type = 'button'
  b.onclick = fn
  return b
}
const foot = (...b) => {
  const f = el('div', 'yy-foot')
  f.append(...b)
  return f
}
const KINDS = [['图片', /^(png|jpe?g|webp|bmp|gif|avif|heic)$/i], ['视频', /^(mp4|mov|m4v|webm|mkv|avi)$/i], ['声音', /^(mp3|wav|m4a|flac|ogg|aac|opus|wma)$/i]]
const size = (b) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`)
// The browser opens its file chooser only from a click, so the person presses here, or drops the files in. They go up
// at once, and the dialog closes by itself when they are there.
const pick = (m) =>
  modal(m.title || (m.folder ? '服务器上的文件夹' : (() => { const k = KINDS.filter(([, re]) => (m.extensions || []).some((x) => re.test(x))).map(([n]) => n); return k.length === 1 ? `添加${k[0]}` : '添加文件' })()), (d, end) => {
    if (m.folder) {
      const input = el('input')
      input.type = 'text'
      input.placeholder = '/home/…'
      input.value = m.start || ''
      input.setAttribute('aria-label', '服务器上的路径')
      const ok = () => end(input.value.trim() ? [input.value.trim()] : null)
      input.onkeydown = (e) => e.key === 'Enter' && ok()
      d.append(el('p', 'yy-dim', '填写服务器上的完整路径。'), input, foot(button('取消', () => end(null)), button('用这个文件夹', ok, true)))
      return
    }
    const exts = m.extensions || []
    const allowed = (f) => !exts.length || exts.some((x) => f.name.toLowerCase().endsWith(`.${x.toLowerCase()}`))
    const kinds = KINDS.filter(([, re]) => exts.some((x) => re.test(x))).map(([k]) => k)
    const zone = el('label', 'yy-drop')
    const input = el('input')
    input.type = 'file'
    input.multiple = m.multiple
    input.accept = exts.map((x) => `.${x}`).join(',')
    zone.innerHTML = '<svg viewBox="0 0 32 32" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21V6M10 11.500l6-6 6 6M5 20v4a3 3 0 003 3h16a3 3 0 003-3v-4"/></svg>'
    // 格式写成一句话：常见的几种用习惯的写法（MP4、WebM），生僻的带上点号（.ivproject）
    const nice = (x) => ({ webm: 'WebM', webp: 'WebP', jpeg: 'JPEG' })[x.toLowerCase()] || (x.length > 4 ? `.${x.toLowerCase()}` : x.toUpperCase())
    zone.append(input, el('b', '', `把${kinds.length === 1 ? kinds[0] : '文件'}拖到这里，或点击选择`), el('span', '', exts.length ? `支持 ${exts.slice(0, 6).map(nice).join('、')}${exts.length > 6 ? ' 等格式' : ''}` : '不限格式'))
    const list = el('div', 'yy-files')
    const note = el('p', 'yy-dim')
    note.setAttribute('role', 'status')
    note.hidden = true
    const send = async (files) => {
      const ok = files.filter(allowed).slice(0, m.multiple ? undefined : 1)
      if (!ok.length) {
        note.hidden = false
        note.textContent = '这种格式用不了，请换一个文件。'
        return
      }
      note.hidden = zone.hidden = true
      list.replaceChildren()
      const jobs = ok.map((f) => {
        const row = el('div', 'yy-file')
        const bar = el('i')
        const pct = el('em', '', '0%')
        row.append(el('b', '', f.name), el('span', '', size(f.size)), pct, bar)
        list.append(row)
        const p = pathOf(f, (v) => ((bar.style.width = `${v}%`), (pct.textContent = v < 100 ? `${v}%` : '完成')))
        return uploads.get(p).then(() => p, (e) => {
          delete f.__yy
          pct.textContent = '失败'
          throw e
        })
      })
      const r = await Promise.allSettled(jobs)
      if (!d.isConnected) return
      if (r.every((x) => x.status === 'fulfilled')) return end(r.map((x) => x.value))
      zone.hidden = note.hidden = false
      note.textContent = '有文件没有传上去，请再选一次。'
    }
    input.onchange = () => input.files.length && send([...input.files])
    for (const t of ['dragenter', 'dragover']) d.addEventListener(t, (e) => (e.preventDefault(), zone.classList.add('over')))
    d.addEventListener('dragleave', (e) => !d.contains(e.relatedTarget) && zone.classList.remove('over'))
    d.addEventListener('drop', (e) => (e.preventDefault(), e.stopPropagation(), zone.classList.remove('over'), !zone.hidden && e.dataTransfer.files.length && send([...e.dataTransfer.files])))
    d.append(zone, list, note)
  })
const askBox = (m) =>
  modal(m.message, (d, end) => {
    const p = el('p', 'yy-dim', m.detail)
    p.style.whiteSpace = 'pre-wrap'
    d.append(p, foot(...m.buttons.map((b, i) => button(b, () => end(i), i === 0)).reverse()))
  })

const ui = {
  pick: async (m) => post('/studio/reply', { id: m.id, value: await pick(m) }),
  ask: async (m) => post('/studio/reply', { id: m.id, value: await askBox(m) }),
  toast: (m) => toast(m.text),
  reload: () => location.reload(),
  goto: (m) => location.assign(m.url),
  copy: (m) => navigator.clipboard?.writeText(m.text).catch(() => modal('复制下面的内容', (d, end) => { const t = document.createElement('textarea'); t.value = m.text; t.style.height = '240px'; t.setAttribute('aria-label', '内容'); d.append(t, foot(button('关闭', () => end(null)))) })),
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
let engine
const connect = () => {
  const es = new EventSource(`/studio/events?client=${client}`)
  es.onopen = opened
  es.onerror = () => {
    opened() // calls still work without the event stream
    // while the engine restarts the server answers with an error, and the browser gives up on its own
    if (es.readyState === EventSource.CLOSED) setTimeout(connect, 1500)
  }
  es.onmessage = (e) => {
    const m = unpack(e.data)
    if (m.ui === 'boot') {
      if (engine && engine !== m.id) location.reload()
      engine = m.id
      return
    }
    if (m.ui) return ui[m.ui]?.(m)
    for (const cb of listeners.get(m.channel) || []) cb({}, m.payload)
  }
}
connect()

// A double-click on a "new" button is one new thing: the same request again within a second gets the first one's answer
const MAKES = /^(edits|productions|sequences|kf|ac|mv|sizzle|shinobi):create$/
const made = new Map()
export const ipcRenderer = {
  invoke(channel, ...args) {
    if (!MAKES.test(channel)) return this.send(channel, args)
    const key = channel + JSON.stringify(args)
    const had = made.get(key)
    if (had) return had
    const job = this.send(channel, args)
    made.set(key, job)
    const drop = () => setTimeout(() => made.delete(key), 1000)
    job.then(drop, () => made.delete(key))
    return job
  },
  async send(channel, args) {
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
