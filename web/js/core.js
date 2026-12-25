// 公共部分：元素、请求、自动保存、对话框、语音输入
export const G = { me: null, cat: null, p: null, d: null, ui: {} }
export const $ = (s, e = document) => e.querySelector(s)
export function h(tag, props, ...kids) {
  const e = document.createElement(tag)
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v)
    else if (k === 'class') e.className = v
    else if (k === 'style') e.style.cssText = v
    else if (k === 'value') queueMicrotask(() => (e.value = v))
    else if (['checked', 'disabled', 'selected', 'hidden', 'muted', 'controls', 'autofocus'].includes(k)) e[k] = !!v
    else e.setAttribute(k, v === true ? '' : v)
  }
  if ('value' in (props || {}) && tag !== 'select') e.value = props.value ?? ''
  for (const c of kids.flat(9)) if (c != null && c !== false) e.append(c.nodeType ? c : String(c))
  return e
}
export const src = (id, dl) => !id ? '' : id[0] === '/' ? id : id.startsWith('lib:') ? `/img/hd/${id.slice(4)}.jpg` : `/api/assets/${id}${dl ? '?download' : ''}`
/** 缩略图地址：随附图有现成的小图，自己的素材让服务端缩到指定宽度（320、640、1280）；视频素材得到的是开头一帧。大画面仍用 src() 的原图 */
export const thumb = (id, w = 640) => !id ? '' : id[0] === '/' ? id : id.startsWith('lib:') ? `/img/md/${id.slice(4)}.webp` : `/api/assets/${id}?w=${w}`
/** 一张图。w 给了就用缩略图（列表、卡片、胶片条），不给就是原图（大画面）；带 thumb 样式的小图自动用最小一档。
 *  640 这一档同时给出 1280 的大一号，高分屏和超宽屏上浏览器会自己挑清楚的那张。
 *  第一次见到的图先不显示，载好了淡入；这次打开网站以来载入过的直接出现，页面重画时不会闪 */
const SEEN = new Set()
/** 随附图里哪些已经配了短片（管理员在“设置 → 活的画面”里做的）：名字 → 版本号。当装饰用的图（选项卡片、满屏背景、首页画面墙）标上以后，
 *  live.js 让它动起来；分镜图、封面这些“用户自己的内容”不标，免得让人以为那个镜头已经拍出来了 */
export const LIVE = {}
export const syncLive = (m) => { for (const k in LIVE) delete LIVE[k]; Object.assign(LIVE, m || {}) }
/** 短片地址。small：640 宽的小样（卡片、画面墙）；不带就是大的（铺满整屏的背景） */
export const liveUrl = (name, small) => (LIVE[name] ? `/live/${name}${small ? '.s' : ''}.mp4?v=${LIVE[name]}` : '')
export const living = (e, name, small) => { if (name && LIVE[name]) { e.dataset.live = liveUrl(name, small); e.dataset.liveLoop = '' } return e }
export const img = (id, alt = '', cls = '', w = 0) => {
  if (!id) return h('div', { class: 'ph ' + cls })
  const t = w || /\bthumb\b/.test(cls) ? w || 320 : 0, url = t ? thumb(id, t) : src(id), big = t === 640 && id[0] !== '/' ? (id.startsWith('lib:') ? `${src(id)} 1600w` : `${thumb(id, 1280)} 1280w`) : ''
  const e = h('img', { src: url, srcset: big ? `${url} 640w, ${big}` : null, sizes: big ? '(min-width:900px) 30vw, 46vw' : null, alt, class: cls, loading: 'lazy', decoding: 'async' })
  if (!SEEN.has(url)) { e.classList.add('yet'); e.addEventListener('load', () => { SEEN.add(url); e.classList.remove('yet'); e.classList.add('came') }, { once: true }); e.addEventListener('error', () => e.classList.remove('yet'), { once: true }) }
  return e
}
export const tc = (ms) => `${String(Math.floor(ms / 60000)).padStart(2, '0')}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`
export const sec = (ms) => String(Math.round(ms / 100) / 10)
export const when = (t) => { const m = (Date.now() - t) / 60000; return m < 1 ? '刚刚' : m < 60 ? `${Math.floor(m)} 分钟前` : m < 1440 ? `${Math.floor(m / 60)} 小时前` : new Date(t).toLocaleDateString('zh-CN') }
export const nid = (list, p) => p + String(Math.max(0, ...list.map((x) => +(x.id?.startsWith(p) && x.id.slice(p.length)) || 0)) + 1).padStart(2, '0')
export const clone = (x) => JSON.parse(JSON.stringify(x))
export const find = (l, id) => (l || []).find((x) => x.id === id)
export const catName = (list, id) => find(G.cat.catalog[list], id)?.name || ''

/** 提示放进浏览器的顶层，每来一条就重新抬到最上面，开着对话框也看得见 */
const lift = () => { const t = $('#toast'); if (!t?.showPopover) return; t.popover = 'manual'; if (t.matches(':popover-open')) t.hidePopover(); if (t.childElementCount) t.showPopover() }
new MutationObserver((l) => { if (l.some((x) => x.addedNodes.length) || !$('#toast').childElementCount) lift() }).observe($('#toast'), { childList: true })
/** 底部提示；undo = [文字, 动作] 时多一个可以点的按钮，停留久一点 */
export function toast(m, bad, undo) { const e = h('div', { class: bad ? 'bad' : '', 'data-undo': undo ? '' : null }, m, undo && h('button', { type: 'button', class: 'link', onclick: () => { e.remove(); act(undo[1])() } }, undo[0])); $('#toast').append(e); setTimeout(() => e.remove(), bad || undo ? 6000 : 3200) }
/** 要等一会儿的事：一直挂着提示，做完才收起。say(文字) 可以改提示 */
export async function waiting(t, job) { const w = h('span', {}, t), n = h('span', { class: 'dim', 'aria-hidden': 'true' }), e = h('div', { role: 'status', class: 'busy' }, h('i', { class: 'pulse' }), ' ', w, n), t0 = Date.now(), tick = setInterval(() => { const s = Math.round((Date.now() - t0) / 1000); if (s >= 4) n.textContent = s < 60 ? `${s} 秒` : `${Math.floor(s / 60)} 分 ${String(s % 60).padStart(2, '0')} 秒` }, 1000); $('#toast').append(e); try { return await (typeof job === 'function' ? job((x) => (w.textContent = x)) : job) } finally { clearInterval(tick); e.remove() } }
/** 登录过期：记下现在的位置去登录，登录后回到原处。后退键不会再撞回登录页 */
export function out() { if (location.hash.startsWith('#/login')) return; const late = !!G.me; G.me = null; if (location.hash.length > 2) sessionStorage.yy_back = location.hash; if (late) sessionStorage.yy_late = 1; location.replace('/#/login') } // 从框里调用时，相对地址会按框的地址算，所以写全
window.__yyOut = out // 工作室的框里发现登录过期时也走这里
export async function api(method, path, body, raw) {
  let r
  try { r = await fetch('/api' + path, { method, headers: { 'x-yy': '1', ...(raw || body === undefined ? {} : { 'content-type': 'application/json' }) }, body: raw || (body === undefined ? undefined : JSON.stringify(body)) }) } catch { throw Object.assign(new Error('网络断开了，稍后会自动重试。'), { net: true }) }
  const v = await r.json().catch(() => ({}))
  if (!r.ok) { if (r.status === 401 && !/^\/(login|setup)/.test(path)) out(); throw Object.assign(new Error(v.error || '请求没有成功。'), { status: r.status }, v) }
  return v
}
export const get = (p) => api('GET', p)
export const post = (p, b = {}) => api('POST', p, b)
// 点按钮时跑的异步动作：防连点、统一报错
export const act = (f) => async (ev) => { const b = ev?.currentTarget; if (b?.dataset?.busy) return; if (b?.dataset) { b.dataset.busy = 1; b.disabled = true } try { return await f(ev) } catch (e) { if (e.issues?.length) missing(e.issues); else if (e.status !== 401 || /^#\/login/.test(location.hash) === false) toast(e.message, true) } finally { if (b?.dataset) { delete b.dataset.busy; b.disabled = false } } }

/** 缺设定时说清楚缺什么，点一下就到那一步 */
function missing(l) { modal(`还差 ${l.length} 项`, (close) => h('div', {}, l.map((x) => h('button', { type: 'button', class: 'row', onclick: () => { close(); if (x.step) location.hash = `#/p/${G.p.id}/${x.step}` } }, h('span', {}, h('b', {}, x.title), x.detail && h('span', { class: 'dim small', style: 'display:block' }, x.detail)), x.step && h('span', { class: 'hint' }, '去填')))), [['关闭', null]]) }

// ---------- 自动保存 ----------
let pending = {}, timer = 0, flying = null, status = 'ok', listeners = new Set()
export const onStatus = (f) => { listeners = new Set([f]); f(status) }
const mark = (s) => { status = s; listeners.forEach((f) => f(s)) }
export let render = () => {}
export const setRender = (f) => (render = f)
/** 改文档：先改本地，再合并成一次保存 */
export function save(patch, delay = 500) { Object.assign(G.p.doc, patch); Object.assign(pending, clone(patch)); G.d = null; mark('saving'); clearTimeout(timer); timer = setTimeout(() => flush().catch(() => {}), delay) }
export async function flush() {
  clearTimeout(timer)
  if (flying) { await flying; }
  if (!Object.keys(pending).length || !G.p) return
  const sent = pending, id = G.p.id; pending = {}
  flying = (async () => {
    try {
      let v
      const base = G.p.seq, choices = { '/last_step': 'mine', '/last_device': 'mine' }
      for (;;) {
        try { v = await api('PATCH', `/projects/${id}`, { base, patch: sent, choices }); break } catch (e) {
          if (e.code === 'conflict') { Object.assign(choices, await askConflict(e.conflicts)); continue }
          if (e.code === 'too_old') { toast('这份草稿离开太久，已载入最新内容。刚才的改动请再做一次。', true); v = { ...e.project, merged: true }; break }
          throw e
        }
      }
      if (G.p?.id === id) { G.p.seq = v.seq; G.p.version = v.version; if (v.merged) { const nav = Object.keys(sent).every((k) => k.startsWith('last_')); G.p.doc = Object.assign(v.doc, clone(pending)); if (!nav) toast('已合并另一台设备上的修改。'); if (!$('dialog[open]')) render() } }
      mark(Object.keys(pending).length ? 'saving' : 'ok')
    } catch (e) {
      if (G.p?.id === id) pending = { ...sent, ...pending }
      mark('bad')
      if (e.net || e.status >= 500) timer = setTimeout(() => flush().catch(() => {}), 4000); else if (e.status === 401) mark('bad') /* 重新登录后再存 */; else { toast(e.message, true); pending = {}; G.p = await get(`/projects/${id}`); mark('ok'); render() }
      throw e
    } finally { flying = null }
  })()
  await flying
  if (Object.keys(pending).length) await flush()
}
/** 离开影片前必须存好；存不上就留在原处，免得改动写进别的影片 */
export async function leave() { if (!G.p) return; try { await flush() } catch { /* 下面统一判断 */ } if (Object.keys(pending).length) throw new Error('刚才的改动还没有保存成功，请等网络恢复后再离开这部影片。'); clearTimeout(timer) }
export function forget() { clearTimeout(timer); pending = {}; G.p = null; G.d = null; mark('ok') }
export const dirty = () => !!flying || Object.keys(pending).length > 0
/** 服务端返回整份项目时换上 */
export function take(v) { if (v?.doc) { G.p = { id: v.id, seq: v.seq, version: v.version, updated: v.updated, doc: v.doc }; G.d = null } return v }
export async function derive() { await flush(); if (!G.d || G.d.seq !== G.p.seq) G.d = await get(`/projects/${G.p.id}/derived`); return G.d }
addEventListener('beforeunload', (e) => { if (dirty()) e.preventDefault() })
addEventListener('visibilitychange', () => { if (document.hidden) flush().catch(() => {}); else pull() })
export async function pull() { if (!G.p || dirty() || document.hidden || $('dialog[open]')) return; const a = document.activeElement; if (a && !a.closest('.mate') && /INPUT|TEXTAREA|SELECT|YY-POP/.test(a.tagName)) return; const id = G.p.id; try { const v = await get(`/projects/${id}`); if (G.p?.id === id && v.seq > G.p.seq && !dirty()) { take(v); render() } } catch { /* 下次再看 */ } }
setInterval(pull, 12000)

/** 几句现成的想法：首页输入框里轮着放，对话还空着的时候也拿来当示例 */
export const LINES = ['雨夜，末班船开走前，他终于把相机还给了她。', '剑客在云海之上，等一个不会来的对手。', '外婆的面馆明天关门，今晚来了最后一位客人。', '一只橘猫走失三天，回家时带着一座城市的秘密。']

// ---------- 对话框 ----------
export function modal(title, body, acts, wide) {
  return new Promise((ok) => {
    const d = h('dialog', { class: wide ? 'wide' : '', 'aria-label': title })
    const close = (v) => { d.close(); d.remove(); ok(v) }
    d.append(h('h2', {}, title), h('div', {}, typeof body === 'function' ? body(close) : body), h('div', { class: 'acts' }, (acts || [['关闭', null]]).map(([t, v, c]) => h('button', { class: 'btn ' + (c || ''), type: 'button', onclick: async (e) => { if (typeof v !== 'function') return close(v); const b = e.currentTarget; b.disabled = true; try { const r = await v(); if (r !== false) close(r ?? true) } catch (x) { toast(x.message, true) } finally { b.disabled = false } } }, t))))
    d.addEventListener('cancel', (e) => { e.preventDefault(); close(null) })
    // 只有一行的输入框里按回车，等于点主按钮
    d.addEventListener('keydown', (e) => { if (e.key !== 'Enter' || e.isComposing || !e.target.matches('input:not([type=checkbox],[type=radio],[type=search],[type=range])') || e.target.closest('form')) return; const b = d.querySelector('.acts .btn.p'); if (b && !b.disabled) { e.preventDefault(); b.click() } })
    document.body.append(d); d.showModal()
  })
}
// 换了页面（包括按后退键），开着的对话框和“撤销”提示跟着关掉
addEventListener('hashchange', () => { document.querySelectorAll('#toast [data-undo]').forEach((e) => e.remove()); for (const d of document.querySelectorAll('dialog[open]')) d.dispatchEvent(new Event('cancel', { cancelable: true })) })
export const confirm = (t, m, yes = '确认', no = '取消') => modal(t, typeof m === 'string' ? h('p', {}, m) : m, [[no, false], [yes, true, 'p']])
const words = (v) => v == null ? '（已删除）' : typeof v === 'string' ? v || '（空）' : JSON.stringify(v, null, 1).slice(0, 300)
const FIELD = { title: '片名', actors: '角色', scenes: '场次', shots: '镜头', lines: '台词', duration_ms: '片长', aspect: '画幅', medium: '呈现方式', style_id: '画风', video_type: '影片类型', text: '台词文字', action: '动作', goal: '目标', name: '名称', timeline: '时间轴', audio: '声音', language: '语言' }
const where = (p) => p.split('/').filter(Boolean).map((k) => FIELD[k] || k).join(' › ')
async function askConflict(list) {
  const pick = {}; list.forEach((c) => (pick[c.path] = 'mine'))
  await modal('另一台设备也改了这里', () => h('div', {}, h('p', { class: 'dim' }, '其他不冲突的改动已经合并。下面几处请选择保留哪一份。'), list.map((c) => { const box = h('div', { class: 'card' }); const draw = () => box.replaceChildren(h('h3', {}, where(c.path)), ...[['mine', '这台设备', c.mine], ['server', '另一台设备', c.server]].map(([k, t, v]) => h('button', { type: 'button', class: 'row ' + (pick[c.path] === k ? 'on' : ''), onclick: () => { pick[c.path] = k; draw() } }, h('i', { class: 'dot', 'aria-hidden': 'true' }), h('div', {}, h('b', {}, t), h('div', { class: 'small pre' }, words(v)))))); draw(); return box })), [['按选择保存', true, 'p']])
  return pick
}

// ---------- 图标 ----------
// 一套线性图标：16 格、1.5 线宽、圆头，跟着文字颜色走
const ICON = { x: '<path d="M4 4l8 8M12 4l-8 8"/>', up: '<path d="M8 12.8V3.4M4.2 7 8 3.2 11.8 7"/>', down: '<path d="M8 2.9v7.4M5 7.5l3 2.9 3-2.9M2.9 13h10.2"/>', clock: '<circle cx="8" cy="8" r="5.4"/><path d="M8 4.9V8l2.1 1.4"/>', grid: '<path d="M2.9 2.9h4v4h-4zM9.1 2.9h4v4h-4zM2.9 9.1h4v4h-4zM9.1 9.1h4v4h-4z"/>', clip: '<path d="M12.9 7.6 8 12.5a3 3 0 0 1-4.3-4.3l5-5a2 2 0 0 1 2.9 2.9l-5 5a1 1 0 0 1-1.4-1.4l4.6-4.6"/>', eye: '<path d="M1.8 8S4 3.9 8 3.9 14.2 8 14.2 8 12 12.1 8 12.1 1.8 8 1.8 8z"/><circle cx="8" cy="8" r="1.9"/>', eyeoff: '<path d="M1.8 8S4 3.9 8 3.9 14.2 8 14.2 8 12 12.1 8 12.1 1.8 8 1.8 8zM3 3l10 10"/>', chat: '<path d="M3 3.4h10v7.2H7.4L4.4 13v-2.4H3z"/>', plus: '<path d="M8 3.2v9.6M3.2 8h9.6"/>', play: '<path d="M5.2 3.4v9.2L12.6 8z" fill="currentColor"/>', more: '<g fill="currentColor" stroke="none"><circle cx="3.2" cy="8" r="1.35"/><circle cx="8" cy="8" r="1.35"/><circle cx="12.8" cy="8" r="1.35"/></g>', check: '<path d="M3.4 8.5l3 3 6.2-7"/>', left: '<path d="M9.8 3.6 5.4 8l4.4 4.4"/>', right: '<path d="M6.2 3.6 10.6 8l-4.4 4.4"/>', trash: '<path d="M2.8 4.4h10.4M6.2 4.4V2.9h3.6v1.5M4.3 4.4l.6 8.7h6.2l.6-8.7M6.8 7v3.6M9.2 7v3.6"/>', edit: '<path d="M3 13l.6-2.8 7-7a1.4 1.4 0 0 1 2.1 2.1l-7 7z"/>', mic: '<rect x="6" y="2.2" width="4" height="7" rx="2"/><path d="M3.6 7.6a4.4 4.4 0 0 0 8.8 0M8 12v1.9"/>', upload: '<path d="M8 10.4V3M5 5.8 8 2.9l3 2.9M2.9 10.6v2.5h10.2v-2.5"/>', copy: '<rect x="5.6" y="5.6" width="7.6" height="7.6" rx="1.6"/><path d="M10.4 5.6V4.2a1.4 1.4 0 0 0-1.4-1.4H4.2a1.4 1.4 0 0 0-1.4 1.4V9a1.4 1.4 0 0 0 1.4 1.4h1.4"/>', lock: '<rect x="3.4" y="7" width="9.2" height="6.4" rx="1.5"/><path d="M5.4 7V5.2a2.6 2.6 0 0 1 5.2 0V7"/>', alert: '<path d="M8 4.6v4M8 11.2v.1"/><circle cx="8" cy="8" r="5.8"/>', wave: '<path d="M2.6 6.8v2.4M5.3 4.6v6.8M8 2.8v10.4M10.7 4.6v6.8M13.4 6.8v2.4"/>' }
export const icon = (n, s = 16) => { const e = document.createElement('span'); e.className = 'ic'; e.setAttribute('aria-hidden', 'true'); e.innerHTML = `<svg viewBox="0 0 16 16" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${ICON[n]}</svg>`; return e }
const LEAD = [[/^＋\s*/, 'plus', 1], [/^▶\s*/, 'play', 1], [/^上传(?!或)/, 'upload'], [/^上传或/, 'upload'], [/^复制/, 'copy'], [/^录原声/, 'mic'], [/^配音$/, 'wave'], [/^编辑全文/, 'edit']]
/** 按钮文字：开头的符号换成图标，常见动作带上对应图标 */
const face = (t) => { if (typeof t !== 'string') return t; const m = LEAD.find(([r]) => r.test(t)); return m ? [icon(m[1]), m[2] ? t.replace(m[0], '') : t] : t }
/** 只有图标的按钮：鼠标停留和读屏都有名字 */
export const ib = (n, label, f) => h('button', { class: 'link ib', type: 'button', 'aria-label': label, title: label, onclick: act(f) }, icon(n))
// Ctrl 或 ⌘ 加回车：等于点当前的主按钮（弹窗开着就点弹窗里的）。输入框自己用掉这个键的时候不抢
export const HOTKEY = /Mac|iPhone|iPad/.test(navigator.platform || '') ? '⌘ + 回车' : 'Ctrl + 回车'
addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey) || e.defaultPrevented || e.isComposing) return
  const d = [...document.querySelectorAll('dialog[open]')].pop(), b = d ? [...d.querySelectorAll('.acts .btn.p')].pop() : [...document.querySelectorAll('footer.bar .btn.p')].filter((x) => x.offsetParent).pop()
  if (b && !b.disabled) { e.preventDefault(); b.click() }
})
// 单选组用方向键切换
addEventListener('keydown', (e) => {
  const g = e.target.closest?.('[role=radiogroup]'), k = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!g || !k || e.target.getAttribute('role') !== 'radio') return
  const l = [...g.querySelectorAll('[role=radio]:not(:disabled)')], n = l[(l.indexOf(e.target) + k + l.length) % l.length]; if (n) { e.preventDefault(); n.focus(); n.click() }
})
/** 重画页面后把焦点放回原来的控件，键盘和读屏用户不会每点一下就跳回开头 */
const tagOf = (e) => `${e.tagName}|${e.getAttribute('role') || ''}|${e.getAttribute('aria-label') || e.textContent.slice(0, 40)}`
export function holdFocus() { const a = document.activeElement; if (!a || a === document.body || !a.closest('#app')) return () => {}; const k = tagOf(a), same = () => [...document.querySelectorAll('#app :is(button,a,input,select,textarea)')].filter((e) => tagOf(e) === k), i = same().indexOf(a), s = /INPUT|TEXTAREA/.test(a.tagName) && /text|search|textarea/.test(a.type) ? [a.selectionStart, a.selectionEnd] : null; return () => { if (document.activeElement && document.activeElement !== document.body) return; const e = same()[i]; if (!e) return; e.focus({ preventScroll: true }); if (s) try { e.setSelectionRange(...s) } catch { /* 不支持就算了 */ } } }

// ---------- 组件 ----------
export const btn = (t, f, c = '') => h('button', { class: 'btn ' + c, type: 'button', onclick: act(f) }, face(t))
/** 位置固定的按钮：现在用不了就变灰，点了说原因，不会忽然消失。why 为空就是能用 */
export const gated = (t, why, f, c = '') => { const e = btn(t, why ? () => toast(why) : f, `${c}${why ? ' is-off' : ''}`); if (why) { e.setAttribute('aria-disabled', 'true'); e.title = why } return e }
/** 前移、后移这类图标按钮：到头了就不能按，但位置留着 */
export const only = (ok, e) => { e.disabled = !ok; if (!ok) e.title = /前|上/.test(e.title || e.textContent) ? '已经在最前面' : /后|下/.test(e.title || e.textContent) ? '已经在最后面' : '至少要留一个'; return e }
export const link = (t, f) => h('button', { class: 'link', type: 'button', onclick: act(f) }, face(t))
/** 数字框里填的秒数：空着、比 min 小或比 max 大，就说一声并把框恢复成原来的数；合理才交给 f(毫秒) */
export const secs = (min, f, max = Infinity) => (e) => { const v = e.target.value === '' ? NaN : +e.target.value; if (!(v >= min && v <= max)) { toast(max < Infinity ? `这里要填 ${min} 到 ${max} 之间的秒数。` : min > 0 ? `这里要填不小于 ${min} 的秒数。` : '这里的秒数不能是负数。', true); return render() } return f(Math.round(v * 1000), e) }
export const badge = (t) => h('span', { class: 'badge' }, t)
export const banner = (t, w, ...x) => h('div', { class: 'banner' + (w ? ' w' : '') }, t, ...x)
export const kv = (k, v, c = '') => h('div', { class: 'kv' }, h('span', {}, k), h('span', { class: c }, v))
export const chip = (t, on, f, multi, dis) => h('button', { class: 'chip' + (on ? ' on' : ''), type: 'button', role: multi ? 'checkbox' : 'radio', 'aria-checked': String(!!on), disabled: dis, onclick: act(f) }, t)
export const chips = (list, val, f, multi) => h('div', { class: 'chips' + (multi ? '' : ' seg'), role: multi ? 'group' : 'radiogroup' }, list.map((o) => { const [v, t] = Array.isArray(o) ? o : [o, o]; const on = multi ? (val || []).includes(v) : val === v; return chip(t, on, () => f(multi ? (on ? val.filter((x) => x !== v) : [...(val || []), v]) : v), multi) }))
export const card = (o, on, f, extra) => h('button', { class: 'pick' + (o.img !== undefined ? ' poster' : '') + (on ? ' on' : ''), type: 'button', role: 'radio', 'aria-checked': String(!!on), onclick: act(f) }, o.img !== undefined && (o.img && !/^(lib:|ast_|\/)/.test(o.img) ? living(img('lib:' + o.img, '', '', 640), o.img, true) : img(o.img, '', '', 640)), o.tag && h('span', { class: 'tag' }, o.tag), h('div', { class: 'cap' }, h('i', { class: 'dot', 'aria-hidden': 'true' }), o.name), o.sub && h('p', { class: 'sub' }, o.sub), extra)
export const opt = (t, hint, on, f) => h('button', { class: 'row' + (on ? ' on' : ''), type: 'button', role: 'radio', 'aria-checked': String(!!on), onclick: act(f) }, h('i', { class: 'dot', 'aria-hidden': 'true' }), h('span', {}, t), hint && h('span', { class: 'hint' }, hint))
export const select = (list, val, f, cls = '', label = '') => h('select', { class: cls, 'aria-label': label, onchange: (e) => f(e.target.value) }, list.map((o) => { const [v, t] = Array.isArray(o) ? o : [o, o]; return h('option', { value: v, selected: v === val }, t) }))
export const check = (t, on, f) => h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: on, onchange: (e) => f(e.target.checked) }), h('span', {}, t))
export const field = (label, val, f, o = {}) => { const id = 'f' + Math.random().toString(36).slice(2, 9); const e = h(o.area ? 'textarea' : 'input', { id, ...(o.area ? { rows: o.rows || 3 } : { type: o.type || 'text' }), value: val ?? '', placeholder: o.ph || '', maxlength: o.max, name: o.name, autocomplete: o.auto || (o.type === 'password' ? 'new-password' : null), required: o.req, autofocus: o.focus, oninput: (x) => f(x.target.value) }); const eye = o.type === 'password' && h('button', { class: 'link', type: 'button', 'aria-pressed': 'false', onclick: () => { const on = e.type === 'password'; e.type = on ? 'text' : 'password'; eye.textContent = on ? '隐藏' : '显示'; eye.setAttribute('aria-pressed', String(on)) } }, '显示'); return h('div', { class: 'fld' }, label && h('label', { class: 'f', for: id }, label, o.mic && h('span', { class: 'right', style: 'float:right' }, mic(e))), eye ? h('div', { class: 'secret' }, e, eye) : e) }
/** 空页面：把片子里现成的画面叠成一小摞，再说一句话 */
export const hollow = (t) => { const d = G.p?.doc, own = [...new Set([...(d?.shots || []).map((s) => s.still), ...(d?.scenes || []).map((s) => s.place?.asset)].filter(Boolean))]; return h('div', { class: 'hollow' }, h('div', { class: 'fan', 'aria-hidden': 'true', 'data-depth': '' }, [...own, 'lib:scene-station', 'lib:still-1', 'lib:scene-dock'].slice(0, 3).map((x) => img(x, '', '', 640))), h('p', {}, t)) }
/** 胶片条里的一格：宽度按时长 */
export const frame1 = (s, i, on, f) => h('button', { type: 'button', class: 'fr' + (on ? ' on' : ''), style: `flex-grow:${Math.max(1, (s.end_ms - s.start_ms) / 1000)}`, title: s.title, 'aria-label': `镜头 ${i + 1} ${s.title}`, 'aria-pressed': String(!!on), onclick: act(f) }, ((p) => p && img(p, '', '', 320))(s.still || find(G.p.doc.scenes, s.scene_id)?.place.asset), h('span', {}, String(i + 1).padStart(2, '0'), h('i', {}, `${sec(s.end_ms - s.start_ms)}″`)))
export const loading = (t = '正在载入…') => h('div', { class: 'loading ing', role: 'status' }, t)

// ---------- 语音输入 ----------
/** 只转文字。没有权限或浏览器不支持时照常打字，内容不受影响 */
export function mic(target, label = '说话输入') {
  let rec = null
  const b = h('button', { class: 'link', type: 'button', onclick: async () => {
    if (rec) return rec.stop()
    const R = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!R) return modal('这个浏览器不能把说话转成文字', h('div', {}, h('p', {}, '语音转文字由浏览器完成，目前 Chrome、Edge 和 Safari 支持。'), h('p', { class: 'dim' }, '手机上也可以点输入法键盘自带的话筒来说。已经填的内容都在。')))
    if (!localStorage.yy_mic) { if (!(await confirm('用麦克风转成文字', h('div', {}, h('p', {}, '这里只把声音转成文字，不保存录音，也不会用作配音。'), h('p', { class: 'dim' }, '转写由你的浏览器完成，部分浏览器会把声音发给它的厂商处理。想用自己的原声，请到“台词”里录音。')), '开始转写'))) return; localStorage.yy_mic = 1 }
    rec = new R(); rec.lang = 'zh-CN'; rec.continuous = true; rec.interimResults = false; b.replaceChildren(h('i', { class: 'pulse' }), '停止')
    rec.onresult = (e) => { let t = ''; for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) t += e.results[i][0].transcript; if (t) { target.value += t; target.dispatchEvent(new Event('input', { bubbles: true })) } }
    rec.onerror = (e) => toast(e.error === 'not-allowed' || e.error === 'service-not-allowed' ? '没有麦克风权限。可以继续打字，已填的内容都在。' : '没有听清，请再试一次或直接打字。')
    rec.onend = () => { rec = null; b.replaceChildren(icon('mic'), label) }
    try { rec.start() } catch { rec = null; b.replaceChildren(icon('mic'), label) }
  } }, icon('mic'), label)
  return b
}

// ---------- 上传 ----------
export function pickFile(accept) { return new Promise((ok) => { const i = h('input', { type: 'file', accept }); i.onchange = () => ok(i.files[0] || null); i.oncancel = () => ok(null); i.click() }) }
/** 发文件，边发边报进度 */
const send = (path, file, on) => new Promise((ok, no) => {
  const x = new XMLHttpRequest(); x.open('POST', '/api' + path); x.setRequestHeader('x-yy', '1'); x.upload.onprogress = (e) => e.lengthComputable && on(Math.floor((e.loaded / e.total) * 100))
  x.onload = () => { let v = {}; try { v = JSON.parse(x.responseText) } catch { /* 不是 JSON 就按失败处理 */ } if (x.status < 300) return ok(v); if (x.status === 401) out(); no(Object.assign(new Error(v.error || (x.status === 413 ? '文件太大，请换一个小一点的。' : '上传没有成功，请再试一次。')), { status: x.status })) }
  x.onerror = () => no(Object.assign(new Error('网络断开了，文件没有传完。请再传一次。'), { net: true })); x.send(file)
})
export async function upload(kind, file, name = file?.name, more = '') {
  if (!file) return null
  const say = h('span', {}, '正在上传…'), e = h('div', {}, say); $('#toast').append(e); let v
  try { v = await send(`/projects/${G.p.id}/assets?kind=${kind}&name=${encodeURIComponent(name)}${more}`, file, (n) => (say.textContent = n < 100 ? `正在上传 ${n}%` : '传完了，正在检查文件…')) } finally { e.remove() }
  if (v.meta.warn) toast(v.meta.warn, true); return v }
export const ACCEPT = { image: 'image/jpeg,image/png,image/webp', audio: 'audio/*', clip: 'video/mp4,video/quicktime,video/webm' }
/** 换图：图库、上传或用模型画。返回素材编号 */
export async function pickImage(title, { lib = [], target, note = '' } = {}) {
  await flush()
  const mine = (await get(`/projects/${G.p.id}/assets`)).filter((a) => a.kind === 'image')
  return modal(title, (close) => h('div', {},
    h('div', { class: 'flex' }, btn('上传图片', async () => { const v = await upload('image', await pickFile(ACCEPT.image)); if (v) close(v.id) }), target && btn('用模型画一张', async () => { const a = await drawImage(target, note); if (a) close(a) })),
    mine.length > 0 && [h('h3', {}, '本片素材'), h('div', { class: 'g4' }, mine.map((a) => card({ img: a.id, name: a.name.slice(0, 12) }, false, () => close(a.id))))],
    lib.length > 0 && [h('h3', {}, '图库'), h('div', { class: 'g4' }, lib.map((o) => card(o, false, () => close('lib:' + o.img))))]), [['取消', null]], true)
}
export const uuid = () => crypto.randomUUID ? crypto.randomUUID() : [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('')
/** 能用的生图模型；一个都没有时说明怎么办，返回空 */
export async function imageModels() {
  let models = []; try { models = await get('/image-models') } catch (e) { toast(e.message, true) }
  if (models.length) return models; { await modal('还没有可用的生图模型', h('div', {}, h('p', {}, '可以先上传图片，或只用文字分镜。'), G.me.admin ? h('p', { class: 'dim' }, '在 ', h('a', { href: '#/settings' }, '设置'), ' 里接入中转站并选用生图模型。') : h('p', { class: 'dim' }, '请联系管理员接入。'))); return null }
}
/** 画图：选模型 → 报价 → 确认 → 等结果 */
export async function drawImage(target, note = '', keep = false, yes = '采用这一张') {
  await flush(); const models = await imageModels(); if (!models) return null
  const s = { model: models[0].id, note, no_refs: false }
  const q = await modal('画一张图', h('div', {}, field('想要的画面或修改要求', s.note, (v) => (s.note = v), { area: 1, ph: '例如：先愣住，再笑' }), h('label', { class: 'f' }, '生图模型'), select(models.map((m) => [m.id, m.name]), s.model, (v) => (s.model = v)), check('只用文字生成（不发送参考图）', false, (v) => (s.no_refs = v))), [['取消', null], ['查看费用', () => post('/quotes', { kind: 'image', project_id: G.p.id, target, model: s.model, prompt: s.note, keep_layout: keep, no_refs: s.no_refs }), 'p']])
  if (!q) return null
  const rid = uuid()
  const j = await modal('确认画这一张', h('div', {}, kv('模型', q.model), kv('费用', q.provider), kv('消耗点数', `${q.points} 点（余 ${q.balance} 点）`, 'gold'), h('p', { class: 'dim small pre' }, q.prompt), q.refs.length > 0 && h('p', { class: 'small' }, `会把 ${q.refs.length} 张参考图发给这个模型。`)), [['取消', null], ['确认生成', () => post('/jobs', { quote_id: q.id, request_id: rid, confirmed: true }), 'p']])
  if (!j) return null
  toast('已提交，画好后会显示在这里。')
  for (;;) { await new Promise((r) => setTimeout(r, 2500)); const v = await get('/jobs/' + j.id); const g = v.segments[0]; if (g.status === 'done') { return (await modal('画好了', h('div', { class: 'media' }, img(g.asset)), [['先不用', null], [yes, g.asset, 'p']])) } if (['failed', 'cancelled'].includes(g.status)) { toast(g.error || '没有画成，点数已退回。', true); return null } }
}
