// 公共部分：元素、请求、自动保存、对话框、语音输入
import { brand } from './pop.js'
export const G = { me: null, cat: null, p: null, d: null, ui: {} }
export const $ = (s, e = document) => e.querySelector(s)
export function h(tag, props, ...kids) {
  const e = document.createElement(tag)
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue
    if (k === 'oninput' && props.type === 'search') { e.addEventListener('input', (x) => x.isComposing || v(x)); e.addEventListener('compositionend', v) } // 搜索框：拼音还没选成字的时候先不找，不然打“秦”字的一路上都在说没有这个人
    else if (k.startsWith('on')) { e.addEventListener(k.slice(2), v); if (k === 'oninput') e.saves = true } // 边打边存的框，见下面的 typing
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
/** 随附图的版本号：图的地址不变、浏览器会把旧图存上一天，所以换过图就把它加一，访客看到的才是新图 */
export const PIC = '?v=2'
/** 随附图的大图多数是 1672 宽；这几张不是 16:9 的窄一些，告诉浏览器实际的宽度 */
const WIDE = { 'act-desert': 1536, 'act-punch': 1536, 'look-origin': 1536, 'actor-ahe': 1254, 'actor-linchuan': 1254, 'actor-swordsman': 1086, 'actor-swordswoman': 1086, 'actor-suit': 1086, 'actor-longhair': 1086, 'actor-chef': 1086, 'actor-uncle': 1086, 'actor-granny': 1086, 'actor-hero3d': 1086 }
/** 目录里写的图名补成能用的编号：随附的带上 lib:，管理员上传的、自己画的原样 */
export const full = (p) => (/^(\/|ast_|lib:)/.test(p) ? p : 'lib:' + p)
export const src = (id, dl) => !id ? '' : id[0] === '/' ? id : id.startsWith('lib:') ? `/img/hd/${id.slice(4)}.jpg${PIC}` : `/api/assets/${id}${dl ? `?download${typeof dl === 'string' ? `&as=${encodeURIComponent(dl)}` : ''}` : ''}`
/** 缩略图地址：随附图有两档，960 宽的小图和原尺寸的大图，要 900 以上的就给大图；自己的素材让服务端缩到指定宽度（320、640、1280）；
 *  视频素材得到的是开头一帧。大画面仍用 src() 的原图 */
export const thumb = (id, w = 640) => !id ? '' : id[0] === '/' ? id : id.startsWith('lib:') ? (w > 900 ? src(id) : `/img/md/${id.slice(4)}.webp${PIC}`) : `/api/assets/${id}?w=${w}`
/** 这部片自己的画面：分镜图、场景图，都没有就用第一段片子开头那一帧。还没有画面就是空：说的是这部片，不拿示例图充数 */
export const ownPic = (d) => { const a = d.shots.find((s) => s.still)?.still || d.scenes.find((s) => s.place.asset)?.place.asset, c = d.timeline.find((x) => x.asset); return a ? src(a) : c ? thumb(c.asset, 1280) : '' }
/** 一张图。w 给了就用缩略图（列表、卡片、胶片条），不给就是原图（大画面）；带 thumb 样式的小图自动用最小一档。
 *  640 这一档同时给出 1280 的大一号，高分屏和超宽屏上浏览器会自己挑清楚的那张。
 *  第一次见到的图先不显示，载好了淡入；这次打开网站以来载入过的直接出现，页面重画时不会闪 */
const SEEN = new Set()
/** 哪些图的格子比估的大、要用大的那张（地址 → 实际宽度）：页面重画时直接按它挑，不再先下小的又换一次 */
const ROOMY = new Map()
/** 随附图里哪些已经配了短片（管理员在“设置 → 活的画面”里做的）：名字 → 版本号。当装饰用的图（选项卡片、满屏背景、首页画面墙）标上以后，
 *  live.js 让它动起来；分镜图、封面这些“用户自己的内容”不标，免得让人以为那个镜头已经拍出来了 */
export const LIVE = {}
export const syncLive = (m) => { for (const k in LIVE) delete LIVE[k]; Object.assign(LIVE, m || {}) }
/** 短片地址。small：640 宽的小样（卡片、画面墙）；不带就是大的（铺满整屏的背景） */
export const liveUrl = (name, small) => (LIVE[name] ? `/live/${name}${small ? '.s' : ''}.mp4?v=${LIVE[name]}` : '')
export const living = (e, name, small) => { if (name && LIVE[name]) { e.dataset.live = liveUrl(name, small); e.dataset.liveLoop = '' } return e }
export const img = (id, alt = '', cls = '', w = 0) => {
  if (!id) return h('div', { class: 'ph ' + cls })
  const lib = id.startsWith('lib:'), t = w || /\bthumb\b/.test(cls) ? w || 320 : 0, url = t ? thumb(id, t) : src(id), big = t === 640 && id[0] !== '/' ? (lib ? `${src(id)} ${WIDE[id.slice(4)] || 1672}w` : `${thumb(id, 1280)} 1280w`) : ''
  // 卡片最宽也就五百来像素：窗口再宽也按 480 算，两倍屏上正好用小图，不会一页十几张都去下大图
  const e = h('img', { src: url, srcset: big ? `${url} ${lib ? 960 : 640}w, ${big}` : null, sizes: big ? ROOMY.get(url) || '(min-width:1600px) 480px, (min-width:900px) 30vw, 46vw' : null, alt, class: cls, loading: 'lazy', decoding: 'async' })
  // sizes 只是估的。格子实际比小图大出一截时（很宽的高分屏、手机上占满一行的场景图），照实际宽度再挑一次，浏览器会换成大的那张
  if (big && !ROOMY.has(url)) e.addEventListener('load', () => { if (e.currentSrc.endsWith(url) && e.clientWidth * (window.devicePixelRatio || 1) > (lib ? 960 : 640) * 1.25) { ROOMY.set(url, `${Math.ceil(e.clientWidth)}px`); e.sizes = ROOMY.get(url) } }, { once: true })
  if (!SEEN.has(url)) { e.classList.add('yet'); e.addEventListener('load', () => { SEEN.add(url); e.classList.remove('yet'); e.classList.add('came') }, { once: true }); e.addEventListener('error', () => e.classList.remove('yet'), { once: true }) }
  return e
}
export const tc = (ms) => `${String(Math.floor(ms / 60000)).padStart(2, '0')}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`
export const sec = (ms) => String(Math.round(ms / 100) / 10)
/** 清晰度给人看的写法：4k 写成 4K，1080p 照旧 */
export const tierName = (t) => String(t || '').toUpperCase().replace('P', 'p')
/** 文件多大 */
export const bytes = (n) => (n >= 1 << 30 ? `${(n / 2 ** 30).toFixed(1)} GB` : n >= 1 << 20 ? `${(n / 2 ** 20).toFixed(1)} MB` : n ? `${Math.max(1, Math.round(n / 1024))} KB` : '0')
export const when = (t) => { const m = (Date.now() - t) / 60000; return m < 1 ? '刚刚' : m < 60 ? `${Math.floor(m)} 分钟前` : m < 1440 ? `${Math.floor(m / 60)} 小时前` : new Date(t).toLocaleDateString('zh-CN') }
/** 新的一条取个编号。不接着最大的号往下排：两台设备同时各加一条会撞成同一个，只能留下一条；删掉的号又用回来，晚到的配音、画面会挂错地方 */
export const nid = (list, p) => { for (;;) { const id = p + Math.random().toString(16).slice(2, 8).padEnd(6, '0'); if (!find(list, id)) return id } }
export const clone = (x) => JSON.parse(JSON.stringify(x))
export const find = (l, id) => (l || []).find((x) => x.id === id)
export const catName = (list, id) => find(G.cat.catalog[list], id)?.name || ''
/** 这部片是哪一类：自定义的用他自己起的名字，还没起的给 none */
export const kindName = (d, none = '') => (d.video_type === 'custom' ? (d.custom_type || '').trim() || none : catName('types', d.video_type))

/** 提示放进浏览器的顶层，每来一条就重新抬到最上面，开着对话框也看得见 */
/** 底下摆着胶片、台词轨、选项条的，提示停在它们上面：刚点过的那一格不盖住。开着对话框的，它上头有空就停在那里，没有空就停在它那排按钮上面 */
const perch = (t) => {
  t.style.bottom = ''; const box = [...document.querySelectorAll('dialog[open]')].pop(), acts = box && [...box.children].filter((e) => e.matches('.acts')); if (!box && innerWidth < 860) return
  const at = t.getBoundingClientRect(), hits = (r) => r.height && r.top < at.bottom && r.bottom > at.top && r.left < at.right && r.right > at.left, room = box?.getBoundingClientRect()
  const y = room && hits(room) && room.top > at.height + 20 ? room.top : Math.min(...(acts || [...document.querySelectorAll('main :is(.deck,.tl)')]).map((e) => e.getBoundingClientRect()).filter(hits).map((r) => r.top)); if (y < innerHeight && y > (box ? t.offsetHeight + 16 : 200)) t.style.bottom = `${Math.round(innerHeight - y + 10)}px`
}
const lift = () => { const t = $('#toast'); if (!t?.showPopover) return; t.popover = 'manual'; if (t.matches(':popover-open')) t.hidePopover(); if (t.childElementCount) { t.showPopover(); perch(t) } }
new MutationObserver((l) => { if (l.some((x) => x.addedNodes.length) || !$('#toast').childElementCount) lift() }).observe($('#toast'), { childList: true })
/** 底部提示；undo = [文字, 动作] 时多一个可以点的按钮，停留久一点 */
/** 同一句话还在的时候又说一遍，只留新的那条 */
/** 出错时，凡是用户自己改不了的，一律这一句（服务端的规矩见 calm.rs） */
export const ODD = '系统异常，请联系客服。'
export function toast(m, bad, undo) { if (bad && typeof m === 'string' && !/\p{Script=Han}/u.test(m)) m = ODD; const e = h('div', { class: bad ? 'bad' : '', 'data-undo': undo ? '' : null }, m, undo && h('button', { type: 'button', class: 'link', onclick: () => { e.remove(); act(undo[1])() } }, undo[0])), box = $('#toast'); if (!undo) for (const x of [...box.children]) if (!x.matches('[data-undo],.busy') && x.textContent === m) x.remove(); e.at = performance.now(); box.append(e); setTimeout(() => e.remove(), bad || undo ? 6000 : 3200) }
/** 要等一会儿的事：一直挂着提示，做完才收起。say(文字) 可以改提示 */
export async function waiting(t, job) { const w = h('span', {}, t), n = h('span', { class: 'dim', 'aria-hidden': 'true' }), e = h('div', { role: 'status', class: 'busy' }, h('i', { class: 'pulse' }), ' ', w, n), t0 = Date.now(), tick = setInterval(() => { const s = Math.round((Date.now() - t0) / 1000); if (s >= 4) n.textContent = s < 60 ? `${s} 秒` : `${Math.floor(s / 60)} 分 ${String(s % 60).padStart(2, '0')} 秒` }, 1000); $('#toast').append(e); try { return await (typeof job === 'function' ? job((x) => (w.textContent = x)) : job) } finally { clearInterval(tick); e.remove() } }
/** 登录过期：记下现在的位置去登录，登录后回到原处。后退键不会再撞回登录页 */
export function out() { if (location.hash.startsWith('#/login')) return; const late = !!G.me; G.me = null; $('#toast').classList.add('shut'); /* 底下挂着的先收起来，登录的是同一个人才再露出来 */ if (location.hash.length > 2) sessionStorage.yy_back = location.hash; if (late) sessionStorage.yy_late = 1; location.replace('/#/login') } // 从框里调用时，相对地址会按框的地址算，所以写全
window.__yyOut = out // 工作室的框里发现登录过期时也走这里
export async function api(method, path, body, raw) {
  let r
  try { r = await fetch('/api' + path, { method, headers: { 'x-yy': '1', ...(raw || body === undefined ? {} : { 'content-type': 'application/json' }) }, body: raw || (body === undefined ? undefined : JSON.stringify(body)) }) } catch { throw Object.assign(new Error(method === 'GET' ? '网络断开了，请检查网络后再试。' : '网络断开了，没有收到结果。这一步可能已经送到，网络恢复后先看看有没有生效，再决定要不要重做。'), { net: true }) }
  const v = await r.json().catch(() => ({}))
  if (!r.ok) {
    if (r.status === 401 && !/^\/(login|setup)/.test(path)) out()
    // 没有带说法的 502、503、504 是网站前面的网关替它答的：刚才那一步有没有生效，谁也说不准，和断网一样对待
    if (!v.error && r.status >= 502 && r.status <= 504) throw Object.assign(new Error(method === 'GET' ? ODD : ODD + '这一步可能已经送到，稍后先看看有没有生效，再决定要不要重做。'), { net: true, status: r.status })
    throw Object.assign(new Error(v.error || ODD), { status: r.status }, v)
  }
  return v
}
export const get = (p) => api('GET', p)
export const post = (p, b = {}) => api('POST', p, b)
// 点按钮时跑的异步动作：防连点、统一报错。按钮一变灰，浏览器就把焦点丢了：是用键盘按的，做完再还给它
export const act = (f) => async (ev) => { const b = ev?.currentTarget; if (b?.dataset?.busy) return; const back = ev?.detail === 0 && b === document.activeElement ? holdFocus() : null; if (b?.dataset) { b.dataset.busy = 1; b.disabled = true } try { return await f(ev) } catch (e) { if (e.quiet) return; if (e.issues?.length) missing(e.issues); else if (e.status !== 401 || /^#\/login/.test(location.hash) === false) toast(e.message, true) } finally { if (b?.dataset) { delete b.dataset.busy; b.disabled = false } back?.() } }
export const nap = (ms) => new Promise((r) => setTimeout(r, ms))

/** 缺设定时说清楚缺什么，点一下就到那一步 */
function missing(l) { modal(`还差 ${l.length} 项`, (close) => h('div', {}, l.map((x) => h('button', { type: 'button', class: 'row', onclick: () => { close(); if (x.step) location.hash = `#/p/${G.p.id}/${x.step}` } }, h('span', {}, h('b', {}, x.title), x.detail && h('span', { class: 'dim small', style: 'display:block' }, x.detail)), x.step && h('span', { class: 'hint' }, '去填')))), [['关闭', null]]) }

// ---------- 自动保存 ----------
// pending：改了还没存的几栏；under：这几栏动之前的样子；tried：送出去没等到回应、说不准存没存上的几批，各有编号
// seen：别处改的已经合进来了，页面还没重画，屏幕上仍是这一份；blind：人照着这旧样子改了别处也改过的地方（from 是他看见的，them 是别处的；mine 是页面重画那一刻手上的样子，再往后改的都是看着新内容改的，不用问），存之前先问
let pending = {}, under = {}, tried = [], seen = null, blind = null, timer = 0, flying = null, status = 'ok', listeners = new Set()
/** 只是记一笔看到哪一步了，不算人的改动：不说“正在保存” */
const aside = (o) => Object.keys(o).every((k) => k.startsWith('last_'))
export const onStatus = (f) => { listeners = new Set([f]); f(status) }
const mark = (s) => { status = s; listeners.forEach((f) => f(s)) }
let draw = () => {}
export const setRender = (f) => (draw = f)
/** 重画。按下鼠标的那一刻，正在改的框会先失去焦点、存下来、要求重画——按钮要是这时候换掉，这一下就白点了：先欠着，等这一下点完再画 */
export const render = (beat) => { if (!pressing()) return draw(beat); if (!owed) { owed = { beat, at: location.hash }; owed.p = new Promise((f) => (owed.done = f)); wait() } return owed.p }
/** 同样的道理：要把眼前的东西换掉的，等这一下点完再做 */
export const lifted = (f) => { if (!pressing()) return f(); held0.push(f); wait() }
/** 从按下到 click 发出来都算按着（手机上抬手以后才轮到失去焦点和 click）。最多等 1.2 秒 */
let press = 0, owed = null, hold = 0; const held0 = [], pressing = () => press > 0 && Date.now() - press < 15000, wait = () => (hold ||= setTimeout(pay, 1200))
function pay() { clearTimeout(hold); hold = press = 0; for (const f of held0.splice(0)) f(); const o = owed; owed = null; if (o) o.done(o.at === location.hash ? draw(o.beat) : undefined) }
const letgo = (ms) => { const my = press; if (my) setTimeout(() => { if (press === my) pay() }, ms) }
addEventListener('pointerdown', (e) => { press = e.button ? 0 : Date.now() }, true); addEventListener('pointerup', (e) => letgo(e.pointerType === 'mouse' ? 0 : 250), true); addEventListener('click', () => letgo(0), true)
for (const t of ['pointercancel', 'contextmenu', 'blur']) addEventListener(t, (e) => { if (t !== 'blur' || e.target === window) letgo(0) }, true)
addEventListener('change', (e) => { if (e.target.matches?.('select')) press = 0 }, true) // 系统自带的下拉会吃掉抬手那一下

// ---------- 什么时候重画 ----------
// 人自己点出来的重画马上画（render）。后台来的（别处改了、图画好了、定时看进度）走 refresh：手上正有事就先记着，停手了再画，不把打了一半的字、选了一半的拼音冲掉
let late = false, behind = false, later = 0, down = 0, ime = null, typed = null, touched = 0, keyed = 0, talking = 0
const BOX = 'textarea,select,input:not([type=checkbox],[type=radio],[type=button],[type=range])', isBox = (e) => !!e?.matches?.(BOX), inApp = (e) => isBox(e) && !!e.closest('#app')
export const composing = () => !!ime && ime === document.activeElement
/** 手机的键盘还开着：这时候重画，有的手机会把键盘收回去 */
const keys = () => !!window.visualViewport && visualViewport.height * visualViewport.scale < document.documentElement.clientHeight - 120
/** 字打到一半。边打边存的框，停手 8 秒就不算了：重画不会丢字，光标也放得回去；要按回车或离开才存的框，还有手机键盘开着的时候，一直等到离开 */
const typing = () => !!typed && typed === document.activeElement && !(typed.saves && Date.now() - touched > 8000 && !keys())
/** 手上正有事：拼音选到一半，字打到一半，对着话筒说话，鼠标还按着，手机键盘开着，开着弹窗、下拉或菜单 */
const mid = () => composing() || talking > 0 || Date.now() - down < 15000 || !!$('dialog[open],[data-open],#app .menu [aria-expanded=true],#app .fact.edit') || typing() || (keys() && inApp(document.activeElement))
/** beat：定时来看一眼的，人刚点进输入框、还没开始打字，也先让着 */
export function refresh(beat) { if (!G.p) return; if (!mid() && !(beat === true && inApp(document.activeElement) && Date.now() - touched < 8000)) return render(beat === true); late = true; soon(2000, beat) }
/** 欠着的（late 是没画的，behind 是没去看别处改了什么）等手停了补上 */
const soon = (ms = 120, beat) => { clearTimeout(later); if (late || behind) later = setTimeout(() => (behind ? pull() : refresh(beat)), ms) }
/** 屏幕上已经是最新的内容：接着改，就是看着新内容改的，不用问 */
export const drew = () => { seen = null; if (blind) blind.mine ||= { ...G.p.doc } }
/** 正要按最新的内容画：欠着的那一次重画不用补了。drawn：影片这一页已经画上了 */
export const fresh = (drawn) => { late = false; if (owed) { const o = owed; owed = null; o.done() } if (drawn) drew(); soon() }
/** 拼音选到一半时整页不能换掉，等它落定 */
export const settled = async () => { while (composing()) await nap(60) }
/** 要弹出来打断人的东西，等他把手上这几个字打完、话说完：页面上的、弹窗里的输入框都算 */
export const lull = async () => { while (composing() || talking > 0 || (isBox(document.activeElement) && Date.now() - keyed < 2000)) await nap(300) }
/** 正对着话筒说话（说话输入、录原声）：说完再重画，也先不弹别的 */
export const speaking = (on) => { talking += on ? 1 : -1; if (!on) soon() }
for (const t of ['focusin', 'keydown', 'input', 'pointerdown', 'change']) addEventListener(t, (e) => { if (!inApp(e.target)) return; touched = Date.now(); if (t === 'input') typed = e.target; else if (t === 'change') typed = null }, true)
for (const t of ['keydown', 'input']) addEventListener(t, (e) => { if (isBox(e.target)) keyed = Date.now() }, true)
addEventListener('compositionstart', (e) => (ime = isBox(e.target) ? e.target : null), true); addEventListener('compositionend', () => (ime = null), true)
addEventListener('focusout', (e) => { if (e.target === typed) typed = null; soon() }, true)
addEventListener('pointerdown', (e) => (down = e.button ? 0 : Date.now()), true); for (const t of ['pointerup', 'pointercancel']) addEventListener(t, () => { down = 0; soon() }, true); addEventListener('blur', (e) => { if (e.target === window) down = 0 })

// ---------- 合并 ----------
const plain = (o) => o && typeof o === 'object' && !Array.isArray(o)
/** 空的等于没写：页面上新加的一条常常没写全，服务端存的时候才补齐，那不算别处改过 */
const bare = (x) => x == null || x === '' || x === 0 || x === false || (typeof x === 'object' && Object.values(x).every(bare))
/** 两处内容一样：没写和空着算一样，各栏谁先谁后不管 */
const same = (a, b) => a === b || (bare(a) ? bare(b) : Array.isArray(a) ? Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i])) : plain(a) && plain(b) && Object.keys({ ...a, ...b }).every((k) => same(a[k], b[k])))
/** 有编号、编号也不重的，才一条条合 */
const listed = (l) => Array.isArray(l) && l.every((x) => x?.id) && new Set(l.map((x) => x.id)).size === l.length
/** 先后（三份里的编号）。两边各挪过的都算数：哪一边把后面的挪到了前面，合完也在前面，其余的照原来的先后。加一条、删一条不算挪；各自新加的，跟在它那边前一条的后面 */
const queue = (o, m, t) => {
  const at = [m, t].map((l) => new Map(l.map((x, i) => [x, i]))), rest = o.filter((x) => at.some((p) => p.has(x))), moved = at.filter((p) => { const l = rest.filter((x) => p.has(x)); return l.some((x, i) => i && p.get(x) < p.get(l[i - 1])) }), all = moved.length ? [] : rest
  while (moved.length && rest.length) all.push(...rest.splice(rest.findIndex((x, i) => !rest.slice(i + 1).some((y) => moved.some((p) => p.get(y) < p.get(x)))), 1))
  for (const l of [t, m]) l.forEach((id, i) => { if (all.includes(id)) return; const p = l.slice(0, i).reverse().find((x) => all.includes(x)); all.splice(p === undefined ? 0 : all.indexOf(p) + 1, 0, id) })
  return all
}
/** 三方合并，规则和服务端一样：只有一边动过，就取动过的那边；有编号的列表一条条合。两边动了同一处：pick（位置 → mine、server）里选过的照选的，没选过的以这边刚改的为准，位置记进 hit */
function blend(old, mine, their, pick, hit, path = '') {
  if (pick[path]) return pick[path] === 'mine' ? mine : their
  // 只有一边动过，用不着往下看；里面有选过的，还得一处处看下去
  const one = same(mine, old) || same(mine, their) ? [their] : same(their, old) && [mine]; if (one && !Object.keys(pick).some((p) => p.startsWith(`${path}/`))) return one[0]
  if (listed(mine) && listed(their) && listed(old)) return queue(...[old, mine, their].map((l) => l.map((x) => x.id))).map((id) => blend(find(old, id), find(mine, id), find(their, id), pick, hit, `${path}/${id}`)).filter((x) => x !== undefined)
  // 两边各加了一条，正好同一个编号：不拼成一条
  if (!plain(mine) || !plain(their) || (old == null ? mine.id || their.id : !plain(old))) { if (one) return one[0]; hit.push(path); return mine }
  const r = Object.fromEntries([...new Set([...Object.keys(their), ...Object.keys(mine)])].map((k) => [k, blend(old?.[k], mine[k], their[k], pick, hit, `${path}/${k}`)]).filter((x) => x[1] !== undefined))
  // 确认只对看过的那一张算数：一边确认了旧图，一边换上了新图，新图还没有人确认过
  if (r.still_ok && ![mine, their].some((x) => x.still_ok && x.still === r.still)) r.still_ok = false
  return r
}
// 起止时间是照先后和长短推出来的。两边各动过一处（一边加了一镜，一边改了长短），照起止时间去合会留下空当、叠在一起。所以先换成“多长”（len）和“在哪一镜的第几毫秒”（pos），合完再照先后排回去
const AUTO = '\0', endOf = (l) => l.at(-1)?.end_ms || 0 // AUTO：开场接着上一镜的结尾，没有另写
/** 换掉几栏，别的栏和先后不动 */
const turn = (y, f) => Object.fromEntries(Object.entries(y).flatMap(([k, v]) => (k in f ? f[k] : [[k, v]])))
/** 第 t 毫秒是哪一镜的第几毫秒，往后这一镜还剩多久。在所有镜头后面的从片尾算起 */
const spot = (l, t) => { const s = l.find((s) => s.start_ms <= t && t < s.end_ms); return s ? [s.id, t - s.start_ms, s.end_ms - t] : l.length && t >= endOf(l) ? ['>', t - endOf(l)] : ['', t] }
/** 反过来。那一镜已经不在了，就从它前面还在的那一镜的末尾算起，先后看 from */
const land = (l, [id, by], from) => {
  if (!id) return by; if (id === '>') return endOf(l) + by; const s = find(l, id); if (s) return s.start_ms + by
  const o = from.find((o) => find(o, id)) || [], p = o.slice(0, o.findIndex((x) => x.id === id)).reverse().map((x) => find(l, x.id)).find(Boolean); return (p ? p.end_ms : 0) + by
}
/** 一镜里的几句台词（照先后排好），这一镜变成 ms 这么长以后各从哪里说起。放得下的不动；变短了、末尾说不完的往前让；让到头还说不完，就从头一句接一句说；连开口都轮不到的，按比例挤在里面 */
const pack = (l, ms) => {
  const out = []; let end = ms
  for (let i = l.length - 1; i >= 0; i--) { const [, by, room] = l[i].pos; end = out[i] = Math.min(by, end - Math.min(l[i].len, room, i + 1 < l.length ? l[i + 1].pos[1] - by : room)) }
  if (!(out[0] < 0)) return out; const up = out.map((x) => x - out[0]); return up.at(-1) < ms ? up : l.map(({ pos: [, by, room] }) => Math.floor((by * ms) / (by + room) / 100) * 100)
}
/** 每句台词从第几毫秒说起。l：带着 pos（在哪里）和 len（多长）的台词 */
const seats = (l, shots, from) => { const to = new Map(l.map((x) => [x.id, Math.max(0, land(shots, x.pos, from))])); for (const s of shots) { const own = l.filter((x) => x.pos[0] === s.id).sort((a, b) => a.pos[1] - b.pos[1]); pack(own, s.end_ms - s.start_ms).forEach((t, i) => to.set(own[i].id, s.start_ms + t)) } return to }
const seated = (lines, was, now) => seats(lines.map((l) => ({ id: l.id, pos: spot(was, l.start_ms), len: l.end_ms - l.start_ms })), now, [was])
/** 镜头换了起止、先后（was → now），台词跟着自己那一镜走 */
export const along = (lines, was, now) => { const to = seated(lines, was, now); return lines.map((l) => { const by = to.get(l.id) - l.start_ms; return by ? { ...l, start_ms: l.start_ms + by, end_ms: l.end_ms + by } : l }) }
/** 先后变了、删掉了，开场接的上一镜也换了：原来就是自动接来的换成新的，自己另写过的不动 */
export const relink = (now, was) => now.reduce((l, s, i) => { const k = was.findIndex((x) => x.id === s.id), v = i ? l[i - 1].state_out || '' : ''; return [...l, k >= 0 && (was[k].state_in || '') === (k ? was[k - 1].state_out || '' : '') && (s.state_in || '') !== v ? { ...s, state_in: v } : s] }, [])
/** 换成“多长”“在哪里”。o 是两边都从它改起的那一份：跟着镜头挪的台词不算动过 */
const loosen = (x, o) => {
  const S = x.shots || [], O = o.shots || [], len = (y) => ['len', y.end_ms - y.start_ms], to = seated(o.lines || [], O, S)
  return { ...x,
    shots: S.map((s, i) => turn(s, { start_ms: [len(s)], end_ms: [], state_in: [['state_in', s.state_in === (i ? S[i - 1].state_out : '') ? AUTO : s.state_in]] })),
    scenes: (x.scenes || []).map((s) => { const was = find(o.scenes, s.id); return turn(s, { start_ms: [len(was && S.some((y) => y.scene_id === s.id) ? was : s)], end_ms: [] }) }),
    lines: (x.lines || []).map((l) => { const was = find(o.lines, l.id); return turn(l, { start_ms: [['pos', was && l.start_ms === to.get(l.id) ? spot(O, was.start_ms) : spot(S, l.start_ms)], len(l)], end_ms: [] }) }) }
}
/** 照先后和长短排回起止时间 */
const lay = (r, from) => {
  const scenes = [...r.scenes], nth = (l, id) => l.findIndex((x) => x.id === id); let t = 0, e = 0; const shots = []
  // 一边删了这一场，另一边正好往里加了一镜：这一场留着，放在留着它的那一边的位置上
  for (const { scene_id: id } of r.shots) { const l = id && nth(scenes, id) < 0 && from.map((d) => d.scenes).reverse().find((l) => nth(l, id) >= 0); if (!l) continue; const i = nth(l, id), p = l.slice(0, i).reverse().find((x) => nth(scenes, x.id) >= 0); scenes.splice(p ? nth(scenes, p.id) + 1 : 0, 0, l[i]) }
  // 同一场的镜头挨在一起，照场次的先后；本来就不是这样排的不动
  const tidy = (d) => d.shots.every((s, i) => !i || nth(d.scenes, d.shots[i - 1].scene_id) <= nth(d.scenes, s.scene_id)), list = from.every(tidy) ? [...r.shots].sort((a, b) => nth(scenes, a.scene_id) - nth(scenes, b.scene_id)) : r.shots
  for (const s of list) { const a = t; t += s.len; shots.push(turn(s, { len: [['start_ms', a], ['end_ms', t]], state_in: [['state_in', s.state_in === AUTO ? shots.at(-1)?.state_out || '' : s.state_in]] })) }
  const to = seats(r.lines, shots, from.map((d) => d.shots))
  return { ...r, shots,
    scenes: scenes.map((s) => { const own = shots.filter((x) => x.scene_id === s.id), a = own.length ? own[0].start_ms : e; e = own.length ? endOf(own) : e + s.len; return turn(s, { len: [['start_ms', a], ['end_ms', e]] }) }),
    lines: r.lines.map((l) => { const a = to.get(l.id); return turn(l, { pos: [['start_ms', a], ['end_ms', a + l.len]], len: [] }) }) }
}
// 删一个人物，他的道具、台词、出镜、演法、变化都跟着走。一边删了他，另一边还在改他，不能一处一处地合：会只剩一个空壳，或者留下找不到人的台词。先定下留不留，几份稿子在这件事上弄成一样的，再合别的
/** 和人物有关的几处：[列表, 哪一栏记着他的编号]。没有栏名的，列表里就是编号 */
const HIS = { film: [['actors', 'id'], ['props', 'owner'], ['lines', 'actor_id']], shots: [['actors'], ['acting', 'actor_id']], scenes: [['changes', 'actor_id'], ['knows', 'who']] }, his = (x, f, id) => (f ? x[f] : x) === id, tag = (x) => x.id || x.actor_id || x
/** 去掉一个人物的所有东西，left 里的几条除外。给了 old 就反过来，照它把这些放回去（跟在原来前一条的后面） */
export function without(d, id, old, left = []) {
  const apart = (x) => { const s = x.pos && find(old.shots, x.pos[0]); return s && !find(d.scenes, s.scene_id) } // 那句台词是跟着整场删掉的，不是跟着他
  const list = (l, was = [], f) => { if (!old) return l.filter((x) => !his(x, f, id) || left.includes(x.id)); const out = [...l]; was.forEach((x, i) => { if (!his(x, f, id) || apart(x) || out.some((y) => tag(y) === tag(x))) return; const p = was.slice(0, i).reverse().map((y) => out.findIndex((z) => tag(z) === tag(y))).find((n) => n >= 0) ?? -1; out.splice(p + 1, 0, x) }); return out }
  const tie = (x, w, ...ks) => ks.reduce((y, k) => ((old ? !y[k] && w?.[k] === id : y[k] === id) ? { ...y, [k]: old ? id : '' } : y), x) // 招式由谁出、对谁用，特效从谁那里来
  const at = (x, w, part) => ({ ...x, ...Object.fromEntries(HIS[part].filter(([k]) => Array.isArray(x[k])).map(([k, f]) => [k, list(x[k], w?.[k], f)])), ...(Array.isArray(x.picks) && { picks: x.picks.map((p) => tie(p, find(w?.picks, p.id), 'by', 'to')) }) })
  const r = at(d, old, 'film'); for (const k of ['shots', 'scenes']) if (Array.isArray(r[k])) r[k] = r[k].map((x) => at(x, find(old?.[k], x.id), k))
  if (Array.isArray(r.actors)) r.actors = r.actors.map((a) => tie(a, find(old?.actors, a.id), 'fx_source')); return r
}
/** 留着他的那一边（k）动过他没有：他自己、道具、台词、演法、变化。台词挪了时刻、只是多了一镜的不算 */
const altered = (o, k, id) => {
  const all = (d) => [...HIS.film.flatMap(([n, f]) => (d[n] || []).filter((x) => his(x, f, id)).map(({ pos, ...x }) => [`${n}/${tag(x)}`, x])), ...['shots', 'scenes'].flatMap((p) => (d[p] || []).filter((s) => p !== 'shots' || find(o.shots, s.id)).flatMap((s) => HIS[p].filter((x) => x[1]).flatMap(([n, f]) => (s[n] || []).filter((x) => his(x, f, id)).map((x) => [`${p}/${s.id}/${n}/${tag(x)}`, x]))))]
  const was = new Map(all(o)); return all(k).some(([p, x]) => !same(was.get(p), x))
}
/** 原来是他的，有一边已经交给了别人的台词和道具（两边都还留着它）：不跟着他走，另一边改的字才不会丢 */
const passed = (o, m, t, id) => HIS.film.slice(1).flatMap(([k, f]) => (o[k] || []).filter((x) => { const l = [m, t].map((d) => find(d[k], x.id)); return his(x, f, id) && l[0] && l[1] && l.some((y) => !his(y, f, id)) }).map((x) => x.id))
/** 只有一边删掉的人物：选过的照选的；另一边没动过他，就删；动过（ask），这一遍先按 way 来 */
const agree = ([o, m, t], gone, pick, ask, way) => {
  for (const id of gone) {
    const here = !!find(m.actors, id), who = pick[`/actors/${id}`] || (ask.includes(id) ? way : here ? 'server' : 'mine')
    if ((who === 'mine') !== here) { const left = passed(o, m, t, id); [o, m, t] = [o, m, t].map((d) => without(d, id, null, left)) } else if (here) t = without(t, id, o); else m = without(m, id, o)
  }
  return [o, m, t]
}
const shape = (d) => JSON.stringify(['scenes', 'shots', 'lines'].map((k) => (d[k] || []).map((x) => [x.id, x.start_ms, x.end_ms]))), TIMED = /^\/(scenes|shots|lines)\/[^/]+(\/(start_ms|end_ms|state_in|len|pos))?$/
/** 合并整份片子。只有一边动过先后和时间、合完也就是那一边的，不用重新排。out：两边撞上、pick 里还没有选过的位置，和服务端列出来的一样 */
export function merge(old, mine, their, pick = {}, out = []) {
  const hit = [], r = blend(old, mine, their, pick, hit), picked = Object.keys(pick), note = (l) => l.forEach((p) => out.includes(p) || out.push(p)); if (!picked.length && (same(mine, old) || same(their, old) || same(mine, their))) return r
  const gone = (old.actors || []).map((x) => x.id).filter((id) => !find(mine.actors, id) !== !find(their.actors, id)), [a, b, c, x] = [old, mine, their, r].map(shape); if (!gone.length && ![...hit, ...picked].some((p) => TIMED.test(p)) && ((x === c && (b === a || b === c)) || (x === b && c === a))) return note(hit), r
  const loose = [old, mine, their].map((d) => loosen(d, old)), ask = gone.filter((id) => !pick[`/actors/${id}`] && altered(loose[0], loose[find(mine.actors, id) ? 1 : 2], id)); note(ask.map((id) => `/actors/${id}`))
  // 他留还是删还没有问过：两种都合一遍，撞上的都列出来，一次问完。先按我这边的来
  const [all] = (ask.length ? ['mine', 'server'] : ['mine']).map((way) => { const [o, m, t] = agree(loose, gone, pick, ask, way), l = []; const d = lay(blend(o, m, t, pick, l), [o, t, m]); note(l); return d }); return all
}
/** 按位置找到文档里的一处（/lines/D01/text），列表里按编号找 */
const dig = (o, path) => path.split('/').slice(1).reduce((x, k) => (x == null ? undefined : Array.isArray(x) ? find(x, k) : x[k]), o)
/** 手上还没存的：动之前的样子和现在的样子 */
const mine = () => { if (!Object.keys(pending).length) return null; const now = { ...G.p.doc, ...pending }; return [{ ...now, ...under }, now] }
/** 服务端来了更新的一份（配好的录音、画好的图、别的设备改的）：把手上还没存的合到它上面，两边都不丢。pick 是冲突框里选过的 */
const upon = (doc, pick) => {
  const m = mine(); if (!m) return doc
  const r = merge(...m, doc, pick); pending = {}; under = {}
  for (const k in r) if (!same(r[k], doc[k])) { pending[k] = clone(r[k]); under[k] = clone(doc[k] ?? null) }
  return clone(r)
}
/** 从 from 改起的这一份和 their 在哪几处撞上了，要问人的 */
const clash = (from, mine, their, pick) => { const out = []; merge(from, mine, their, pick, out); return out.filter((p) => !QUIET.test(p)) }
/** 换成更新的一份，外壳还是原来那个对象：页面上的按钮手里拿着的就是它，重画之前点下去，读到的也是最新的 */
const swap = (v, pick) => { const d = G.p.doc, was = { ...d }, n = upon(v.doc, pick); if (!seen && !same(n, was)) seen = was; for (const k in d) if (!(k in n)) delete d[k]; Object.assign(d, n); Object.assign(G.p, { seq: v.seq, version: v.version, updated: v.updated }); G.d = null }
/** 一直问到都有答案为止：等回答的时候又改了别的、又撞上了，接着问。hits 照选过的再算还剩哪几处。返回选了什么；人已经去了别的影片是 null */
async function answers(hits, their) {
  const id = G.p.id, pick = {}
  for (;;) {
    if (G.p?.id !== id) return null; if (!hits(pick).length) return pick
    await lull(); if (G.p?.id !== id) return null; const l = hits(pick); if (l.length) Object.assign(pick, Object.fromEntries(l.map((p) => [p, 'mine'])), await askConflict(l, their))
  }
}
/** 照着屏幕上的旧样子改了别处也改过的地方：先问，选了别处的就换回别处的 */
async function recall() {
  const ask = blind, { from, them } = ask, at = () => ask.mine || { ...G.p.doc }, pick = await answers((x) => clash(from, at(), them, x), them); if (!pick) return; blind = null
  const d = G.p.doc, m = at(), r = merge(m, { ...d }, merge(from, m, them, pick), pick), l = Object.keys(r).filter((k) => !same(r[k], d[k])); for (const k of l) { if (!(k in pending)) under[k] = clone(d[k] ?? null); pending[k] = clone(r[k]); d[k] = r[k] }
  if (l.length) { G.d = null; render() }
}
/** 上次存的时候没等到回应：先问清楚那几批存上没有，存上了的，手上这些就算是从它接着改起的。不然会拿自己刚打的字来问自己，改回原样的也会被顶掉 */
async function catchUp() {
  const id = G.p.id, v = await get(`/projects/${id}?tried=${tried.map((t) => t.id)}`); if (G.p?.id !== id) return
  for (const t of tried) if (v.saved?.includes(t.id)) for (const k in t.patch) if (k in pending) under[k] = t.patch[k]
  tried = []; return onto(v)
}
/** 换成更新的一份。没存的改动和它撞上了，先问（等回应、等回答的时候又改过的也算）。返回问过没有；人已经去了别的影片是 undefined */
async function onto(v) {
  if (blind) await recall(); if (G.p?.id !== v.id) return
  const pick = await answers((x) => { const m = v.seq < G.p.seq ? null : mine(); return m ? clash(...m, v.doc, x) : [] }, v.doc)
  if (!pick) return; if (v.seq >= G.p.seq) swap(v, pick); return Object.keys(pick).length > 0 // 等回答的这会儿可能已经换上了更新的一份，那就不倒退
}
/** 改文档：先改本地，再合并成一次保存。known：刚拿最新的内容给人看过、问过，不用再问一遍 */
export function save(patch, delay = 500, known) {
  if (!G.p) return; const d = G.p.doc
  if (seen) { const hit = [], now = merge(d, { ...d, ...patch }, seen, {}, hit); if (!known && hit.some((p) => !QUIET.test(p))) blind ||= { from: seen, them: { ...d } }; seen = now }
  for (const k in patch) if (!(k in pending)) under[k] = clone(d[k] ?? null)
  Object.assign(d, patch); Object.assign(pending, clone(patch)); G.d = null; if (!aside(pending)) mark('saving'); clearTimeout(timer); timer = setTimeout(() => flush().catch(() => {}), delay)
}
/** 改一条：k 是哪一栏（lines、shots…），f 是要换的几栏，或者照原来那条给出新的一条（第二个参数是整张列表）。
 *  别处刚把它删了、屏幕上还看得见的，当作在屏幕上那一份里改的：连它的镜头、台词一起放回来，存之前会问留不留。屏幕上也没有了，返回 false */
export function amend(k, id, f, delay, known) {
  const d = G.p?.doc, from = find(d?.[k], id) || !seen ? d : seen; if (!find(from?.[k], id)) return false
  const now = { ...from, [k]: from[k].map((x) => (x.id !== id ? x : typeof f === 'function' ? f(x, from[k]) : { ...x, ...f })) }; if (from === d) { save({ [k]: now[k] }, delay, known); return true }
  const pick = {}; let r, l; do { l = []; r = merge(from, now, d, pick, l); for (const p of l) for (const q of [p, ...kin(p, [p], [d, now])]) pick[q] = 'mine' } while (l.length)
  save(Object.fromEntries(Object.keys(r).filter((x) => !same(r[x], d[x])).map((x) => [x, r[x]])), delay); return true
}
export async function flush() {
  clearTimeout(timer)
  while (flying) await flying // 几处一起等的，前一个会接着存下一批，也要等它存完
  if (!G.p) return; if (!Object.keys(pending).length) { tried = []; if (status !== 'ok') mark('ok'); return } // 没等到回应的那一批，已经跟着更新的内容回来了
  const id = G.p.id, key = uuid(); let sent = null, was, batch; const put = () => { if (sent) { pending = { ...sent, ...pending }; under = { ...under, ...was } } sent = null } // 送出去的这一批，没存上就放回手里，只放一次
  flying = (async () => {
    try {
      if (blind) { await recall(); if (G.p?.id !== id) return }
      if (tried.length) { const asked = await catchUp(); if (asked === undefined) return; if (asked) render(); else refresh(); if (!Object.keys(pending).length) return mark('ok') }
      let v, own = true; batch = sent = pending; was = under; pending = {}; under = {}; const quiet = aside(sent)
      try { v = await api('PATCH', `/projects/${id}`, { id: key, base: G.p.seq, patch: batch, choices: { '/last_step': 'mine', '/last_device': 'mine' } }); sent = null } catch (e) {
        // 两边改了同一处；或者离开太久，服务端已经没有那一份旧稿可比。都在这边合到最新的一份上，跟着再存一次。再存的时候断了网，选过的也已经在手上了，不会重问
        if (!['conflict', 'too_old'].includes(e.code) || !e.project?.doc) throw e
        if (G.p?.id !== id) return; put(); v = { ...e.project, merged: true }; own = false
      }
      // 等回应的这会儿可能已经换上了更新的一份，那就不倒退
      // 改了台词，镜头里写着的那一句也跟着变：服务端把整份带回来，照着换上，不算别处改的
      if (G.p?.id === id && v.seq >= G.p.seq) { if (v.doc) { const asked = await onto(v); if (asked === undefined) return; if (v.merged && (!own || asked || !quiet)) toast('已合并别处刚做的改动。'); if (asked) render(); else refresh() } else Object.assign(G.p, { seq: v.seq, version: v.version }) }
      mark(aside(pending) ? 'ok' : 'saving')
    } catch (e) {
      const no = e.status >= 400 && e.status < 500 && ![401, 408, 429].includes(e.status); if (G.p?.id !== id) throw e; put(); mark(aside(pending) ? 'ok' : 'bad'); if (batch && (!e.status || e.status >= 500 || e.status === 408)) tried.push({ id: key, patch: batch })
      // 只有服务端明说不收的（内容不对、影片不在了）才放下手上的改动；断网、服务端忙、页面自己出错，都留着再存。401 等重新登录
      if (no) { toast(e.message, true); pending = {}; under = {}; tried = []; blind = null; const v = await get(`/projects/${id}`); if (G.p?.id === id) { swap(v); mark('ok'); refresh() } } else if (e.status !== 401) timer = setTimeout(() => flush().catch(() => {}), 4000)
      throw e
    } finally { flying = null }
  })()
  await flying
  if (Object.keys(pending).length) await flush()
}
/** 打了一半、还没发出去的字，按影片和输入框记在这个标签页里：换了页、刷新了都还在。只给名字是读，给了内容是记，给空是清掉 */
export const jot = (k, v, id = G.p?.id || '') => { const at = `yy_d:${id}:${k}`; try { if (v === undefined) return sessionStorage.getItem(at) || ''; if (v) sessionStorage.setItem(at, v); else sessionStorage.removeItem(at) } catch { /* 放不下就只留在页面上 */ } return '' }
/** 点了“去看看”：停在说的那一句、那一镜，亮一下。换了页的，新的一页画好再找 */
export const showMark = () => { const id = G.ui.mark, type = G.ui.type; if (!id) return; const e = document.querySelector(`main [data-id="${CSS.escape(id)}"]`); G.ui.mark = G.ui.type = ''; if (!e) return; if (type) e.querySelector('textarea')?.focus({ preventScroll: true }) /* 新加的一句，直接就能打字 */; e.scrollIntoView({ block: 'center', behavior: 'smooth' }); e.classList.remove('lit-up'); void e.offsetWidth; e.classList.add('lit-up'); setTimeout(() => e.classList.remove('lit-up'), 2600) }
/** 离开影片前必须存好；存不上就留在原处，免得改动写进别的影片 */
export async function leave() { if (!G.p) return; try { await flush() } catch { /* 下面统一判断 */ } if (Object.keys(pending).length) throw new Error('刚才的改动还没有保存成功，请等网络恢复后再离开这部影片。'); clearTimeout(timer) }
export function forget() { clearTimeout(timer); clean(); G.p = null; G.d = null; mark('ok') }
const clean = () => { pending = {}; under = {}; tried = []; seen = blind = null }
export const dirty = () => !!flying || Object.keys(pending).length > 0
/** 等一件事做完的这会儿，人可能已经去了别的影片：做好的东西留在原来那部（p）的素材里，不往眼前这一部里放。t 是对人说的话 */
export const moved = (p, t, tail = '，放在它的“素材”里。') => { if (G.p?.id === p.id) return false; toast(`《${p.doc.title}》${t}${tail}`, false, ['去看看', () => { location.hash = `#/p/${p.id}` }]); return true }
/** 先取东西、取回来才弹窗的，取这一步包一层：等的这一会儿人换了页（按了后退、点了别处），或者又点了别的，前面那个就不弹了，也不报错（见 act） */
const lastAsk = new Map()
export const forPage = async (p, key = 'pop') => { const at = location.hash, n = (lastAsk.get(key) || 0) + 1; lastAsk.set(key, n); const late = () => location.hash !== at || lastAsk.get(key) !== n, no = () => Object.assign(new Error('换了页'), { quiet: true }); let v; try { v = await p } catch (e) { throw late() ? no() : e } if (late()) throw no(); return v }
/** 等一件事做完再换页：人还在按下去的那一页，就带他过去；等的这会儿自己去了别的页，只说一声（said），不把他拉走。在按下去的时候调 stay()，做完再用它返回的那个换页；换了返回 true */
export const stay = () => { const at = location.hash; return (to, said) => { const on = location.hash === at; if (on) location.hash = to; else if (said) toast(said, false, ['去看看', () => { location.hash = to }]); return on } }
/** 人已经离开的那一部，把做好的东西替他放进去。f 照最新的一份给出要存的几栏，给空就是不放 */
export async function putIn(id, f) { const v = await get(`/projects/${id}`), patch = f(v.doc); if (patch) await api('PATCH', `/projects/${id}`, { base: v.seq, patch, choices: {} }); return !!patch }
/** 打开一部影片。打开之前要先离开上一部（leave） */
export function openFilm(v) { clean(); G.p = { id: v.id, seq: v.seq, version: v.version, updated: v.updated, doc: v.doc }; G.d = null; dispatchEvent(new Event('yy:film')) }
/** 服务端返回整份项目时换上。等回应的这会儿人可能已经去了别的影片，那就不动眼前这一部；手上又改了几处，和它撞上了，先不换，存的时候一起问 */
export function take(v) {
  if (!v?.doc || G.p?.id !== v.id || v.seq < G.p.seq) return v; if (v.seq === G.p.seq) { Object.assign(G.p, { version: v.version, updated: v.updated }); return v }
  // 有一批改动正在路上：这一份里算没算上它，要等到回应才知道，那时再换
  if (flying) { const again = () => { const n = G.p?.seq; take(v); if (G.p && G.p.seq !== n) refresh() }; flying.then(again, again); return v }
  const m = mine(); if (blind || tried.length || (m && clash(...m, v.doc).length)) flush().catch(() => {}); else swap(v); return v
}
/** 等了一阵子才回来的整份项目：人可能去了别的影片（那就不换，返回 false），手上也可能又有没存的改动——先存，服务端会把两边合好，存完的比这一份更新 */
export async function settle(v) { if (G.p?.id !== v.id) return false; if (dirty()) await flush().catch(() => {}); if (G.p?.id !== v.id) return false; if (!dirty() && v.seq > G.p.seq) take(v); return true }
export async function derive() { await flush(); const p = G.p; if (!p || (G.d && G.d.seq === p.seq)) return G.d; const v = await get(`/projects/${p.id}/derived`); if (G.p === p) G.d = v; return v }
addEventListener('beforeunload', (e) => { if (dirty() || pins.size || [...held].some((f) => f())) e.preventDefault() })
addEventListener('visibilitychange', () => { if (document.hidden) flush().catch(() => {}); else pull() })
/** 看看别处有没有改过。手上正有事就先记着，停手了再看 */
export async function pull() {
  if (!G.p || document.hidden) return
  if (dirty() || mid()) { behind = true; return soon(2000) }
  behind = false; const id = G.p.id
  try { const v = await get(`/projects/${id}`); if (G.p?.id === id && v.seq > G.p.seq && !dirty()) { take(v); return refresh() } } catch { /* 下次再看 */ }
  soon()
}
setInterval(pull, 12000)

/** 几句现成的想法：首页输入框里轮着放，对话还空着的时候也拿来当示例 */
export const LINES = ['雨夜，末班船开走前，他终于把相机还给了她。', '剑客在云海之上，等一个不会来的对手。', '外婆的面馆明天关门，今晚来了最后一位客人。', '一只橘猫走失三天，回家时带着一座城市的秘密。']

// ---------- 对话框 ----------
/** 开着的框里，哪些有改过还没存的：刷新、关标签页之前提醒 */
const held = new Set()
/** 开着的几层，底下的在前 */
const deck = [], still = matchMedia('(prefers-reduced-motion:reduce)')
/** 上一下是用鼠标、手指点的：这样打开的弹窗，先不给按钮画焦点框（苹果的浏览器会画），等他按了键再画 */
let hand = false, poke = null, shutAt = null, homeward = null /* 刚关掉的那个弹窗，焦点该还给谁：翻到上一镜、下一镜是关一个再开一个，接着用它 */
/** 内容跟着大窗口放大（popin.css 的 zoom）：只有照新规矩量位置的浏览器才放大，老的量出来会偏 */
if ('currentCSSZoom' in Element.prototype) document.documentElement.dataset.zoom = ''
addEventListener('pointerdown', (e) => { hand = true; poke = { x: e.clientX, y: e.clientY, t: performance.now(), b: e.target.closest?.('button,a') } }, true); addEventListener('keydown', () => { hand = false }, true)
/** 用鼠标点开的：开着的时候那个按钮是灰的，浏览器没法把焦点还给它。等它亮回来再还，接着按 Tab 不用从头走。页面重画过的，找回同一个；没有了就算了，不挪到旁边那个上 */
const homing = (b) => {
  const k = tagOf(b), seek = b.closest('#app') ? trace(b) : () => null; let n = 0
  const go = () => { const a = document.activeElement, top = deck.at(-1); if (a && a !== document.body && a.tagName !== 'DIALOG') return; const s = b.isConnected ? b : seek(), e = s && (s === b || tagOf(s) === k) ? s : null; if (e && !e.disabled && (!top || top.contains(e))) return e.focus({ preventScroll: true }); if (++n < 12) setTimeout(go, 80) }
  return () => { n = 0; go() }
}
/** 摆位置：最前面那层居中，后面每一层小一点、往左让开，露出的那一条刚好够看完它的标题。手机上是底下几层从上边各露一条。样子在 pop.css，data-up 是它上面还有几层 */
const restack = () => {
  const n = deck.length, W = innerWidth, R = Math.max(16, Math.min(20, 10.8 + W * 0.0036)), whole = (d) => !!d.querySelector('.all-in,.hall'), SC = [1, 0.9, 0.81]
  const put = (d, up, x, y, k) => { if (up) d.dataset.up = Math.min(up, 2); else delete d.dataset.up; for (const [a, v] of [['--tx', `${x}px`], ['--ty', `${y}px`], ['--sc', k]]) d.style.setProperty(a, whole(d) ? (a === '--sc' ? 1 : '0px') : v) }
  for (const d of deck) d.style.maxWidth = '' // 上一回收窄过的，先放回来
  for (const d of deck) d.classList.toggle('band', W > 640 && !whole(d) && !d.classList.contains('small') && (W < 1000 || !!d.querySelector('.shotbox,.cabi,.g4,.takes-g,.mats') /* 挑图、挑片段的：画面多，海报让到顶上去 */))
  if (n < 2) return deck.forEach((d) => { d.style.setProperty('--room', '0px'); put(d, 0, 0, 0, 1) })
  if (W <= 640) { const band = 52; deck.forEach((d) => d.style.setProperty('--room', `${band * (n - 1)}px`)); for (const [i, d] of deck.entries()) if (i < n - 1) d.dataset.up = Math.min(n - 1 - i, 2); else delete d.dataset.up; const top = innerHeight - deck[n - 1].offsetHeight; return deck.forEach((d, i) => { const up = n - 1 - i; put(d, up, 0, up ? top - band * up - (innerHeight - d.offsetHeight) : 0, 1 - 0.05 * up) }) }
  const show = deck.map((d, i) => { const up = Math.min(2, n - 1 - i); if (!up || whole(d)) return up ? 0 : d.offsetWidth; const t = document.createRange(); t.selectNodeContents(d.querySelector('h2')); const at = d.getBoundingClientRect(), w = ((t.getBoundingClientRect().right - at.left) * d.offsetWidth) / at.width; return Math.max(11 * R, (w + 1.75 * R) * SC[up]) })
  // 窗口不够宽：最前面那层收窄一点，让底下几层的标题露得完整
  const need = show.slice(0, -1).reduce((a, b) => a + b, 0), room = W - 3 * R - need; if (room < show[n - 1] && room > 34 * R) { deck[n - 1].style.maxWidth = `${room}px`; show[n - 1] = room }
  const all = need + show[n - 1], fit = Math.min(1, (W - 3 * R - show[n - 1]) / Math.max(1, need)), at = []; let x = Math.max(1.5 * R, (W - all) / 2)
  deck.forEach((d, i) => { const up = n - 1 - i, k = SC[Math.min(2, up)], most = (W - 1.5 * R - x) / k; if (up && !whole(d) && d.offsetWidth > most) d.style.maxWidth = `${most}px` /* 让到左边以后，右头别伸出窗口 */; put(d, up, x - (W - d.offsetWidth) / 2, 0, k); at.push({ l: x, r: x + d.offsetWidth * k, t: (innerHeight - d.offsetHeight * k) / 2, b: d.matches('.band') ? (d.querySelector('.ps-paper')?.offsetHeight || 0) * k : 0 }); x += up ? show[i] * Math.max(0, fit) : 0 })
  // 前后两层的边差一点点就对齐的，看着像没摆好：往上、往右错开得明显一些
  const f = at[n - 1], p = at[n - 2], dy = p.b && Math.abs(f.t - p.t - p.b) < 26 ? -Math.min(38, Math.max(0, f.t - 12)) : 0, dx = Math.abs(f.r - p.r) < 22 ? Math.min(46, Math.max(0, W - 12 - f.r)) : 0; if ((dx || dy) && !whole(deck[n - 1])) put(deck[n - 1], 0, f.l + dx - (W - deck[n - 1].offsetWidth) / 2, dy, 1)
}
addEventListener('resize', () => { if (!deck.length) return; deck.forEach(clearOf) /* 转屏以后标题折的行数变了，那样东西重新让位 */; restack() })
/** 标题折行的时候断在词和词之间，不把“用来”“说话”拆开，“的、了、吗”不落到下一行开头（pop.css 的 keep-all 配着用）。GLUE 是它自己分错的几个，和引号里的名字 */
const cutter = window.Intl?.Segmenter && new Intl.Segmenter('zh', { granularity: 'word' }), GLUE = /第\u00a0[\d、]+\u00a0.|\d\u00a0.|[写做画拍配录传选]好了?|[说写做画拍配录传放]完|用来|这[一张部段几个]|哪[一几]|几[句位处段场镜]|一[个份段张]|那一份|浏览器|麦克风|短片|生图|原声|人脸|剪辑台|试拍|换[回上成]|改[为成]|转成|还没有?|还不[在能是]|没处理|压到|分镜|重做|送进|“[^”]{1,6}”|《[^》]{1,6}》/g
const phrase = (t) => {
  t = t.replace(/第 (?=\d)/g, '第\u00a0').replace(/(\d) (?=[镜场句段版张次集条秒分个人部项位幅页天种格组处行帧])/g, '$1\u00a0') /* “第 12 镜”“15 秒”不拆成两行 */; if (!cutter) return t; const l = [...cutter.segment(t)], at = new Set(l.filter((x, i) => i && x.isWordLike && !/^[的了吗过里呢吧们着上下]$/.test(x.segment) && !/[“‘《「（(]$|^[给把让被在和跟为第但就也还不]$/.test(l[i - 1].segment)).map((x) => x.index))
  for (const m of t.matchAll(GLUE)) for (let i = 1; i < m[0].length; i++) at.delete(m.index + i); const cuts = [0, ...at, t.length]; return cuts.slice(1).flatMap((b, i) => (i ? [h('wbr'), t.slice(cuts[i], b)] : [t.slice(0, b)]))
}
/** 内容只有一两格的：弹窗矮一点，不在底下空一大片（.short）。标题折了几行，落到相片上了：相片往下让。长得四行也放不下的，海报上只写前三行，整句写在右边 */
const clearOf = (d) => {
  const t = d.querySelector('.dh h2'), box = document.createRange(), db = d.querySelector('.db'); if (!t) return
  if (innerWidth > 640 && !d.matches('.band,.small') && !d.querySelector('.ps-print,.all-in,.hall') && db.lastElementChild) { const r = parseFloat(getComputedStyle(d).borderTopLeftRadius) / 0.625 || 16, k = d.offsetWidth / d.getBoundingClientRect().width || 1; if ((db.lastElementChild.getBoundingClientRect().bottom - d.getBoundingClientRect().top) * k < r * 17) d.classList.add('short') }
  box.selectNodeContents(t); const at = d.getBoundingClientRect(), k = d.offsetWidth / at.width || 1, end = () => (box.getBoundingClientRect().bottom - at.top) * k, line = parseFloat(getComputedStyle(t).lineHeight) || 30
  if (innerWidth > 640 && !d.classList.contains('band') && box.getBoundingClientRect().height * k > line * 3.4) { t.classList.add('over'); if (!d.querySelector('.whole')) d.querySelector('.db').prepend(h('p', { class: 'whole' }, t.textContent)) }
  const th = t.classList.contains('over') ? parseFloat(getComputedStyle(t).paddingTop) + line * 3 : end(); d.style.setProperty('--th', `${Math.round(th)}px`)
  G.clear?.(d, innerWidth > 640 && !d.matches('.band') ? [...box.getClientRects()].map((r) => ({ right: (r.right - at.left) * k, bottom: (r.bottom - at.top) * k })).filter((r) => r.bottom < th + 4) : [])
}
/** 指着、点着的是退在后面的哪一层 */
const under1 = (e) => { const on = (d) => { const r = d.getBoundingClientRect(); return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom }; return e.target === deck.at(-1) && !on(e.target) ? deck.slice(0, -1).reverse().find(on) : null }
addEventListener('pointermove', (e) => { if (deck.length < 2) return; const d = under1(e); for (const x of deck) x.classList.toggle('hot', x === d); deck.at(-1).style.cursor = d ? 'pointer' : '' })
/** 点弹窗旁边的暗处，和点叉一样：有没存的照样先问。按下和抬起都在外面才算（框里拖着选字、拖到外面才松手的不算）；look.firm 的（正在录音、扫码付款）不收，免得手滑 */
let out0 = null; const beside = (e) => { const d = deck.at(-1); if (!d || e.target !== d || under1(e)) return null; const r = d.getBoundingClientRect(); return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom ? d : null }
addEventListener('pointerdown', (e) => { out0 = beside(e) }, true); addEventListener('click', (e) => { const d = beside(e); if (d && d === out0 && !d.firm) d.back() })
/** 点了退在后面的那一层：把它上面的都收走。有没存的，照样先问 */
addEventListener('click', async (e) => { const d = deck.length > 1 && under1(e); if (!d) return; e.stopPropagation(); while (deck.length && deck.at(-1) !== d) { for (let i = 0; i < 20 && deck.at(-1).busy(); i++) await nap(40) /* 上面那层刚取消，这一层等着它回话的那一步还没收尾 */; if (!(await deck.at(-1).back())) return } }, true)
/** acts：[文字, 值或动作, 样式]。动作跑着的时候关不掉：这会儿关了，人会以为没有做，其实已经送出去了。换了页面，框先收起，结果照样等到再交回去。
 *  calm：等了一阵子自己弹出来的（先等人停手，见 lull），焦点放在标题上，正打着字的人按下的空格和回车就不会替他作答
 *  unsaved：框里有没有改过还没存的。有的话，按 Esc、点“取消”先问一句；换了页、按了后退问不了，关掉以后返回 'left'，由打开它的那边存上
 *  look：{ lose } 关之前那一问怎么说：[标题, 说明, 关掉, 接着做]；{ firm } 点旁边不收；{ must } 非答不可的（两边改了同一处，留哪一份）：不画叉，按 Esc、按后退只说这一句；{ still } 翻到上一镜、下一镜换出来的，直接出现，不再从旁边滑进来；{ pic } 说的就是某个人、某一镜的，头上摆它的图；没有的，按标题说的是什么事，摆一样片场里的东西（见 art.js 的 MARK、STAND） */
export function modal(title, body, acts, wide, calm, unsaved, look) {
  look ||= {} /* 没有图的，那边会传 null 过来 */; return new Promise((ok) => {
    const [, gel, prop] = G.mark?.(title) || [], room = G.wide?.(title) || 0 /* 差一点放得下一行的，字收小一点排成一行（pop.css 的 .fit） */, next = deck.length > 0, was = prop === 'waste' && body?.matches?.('.whichp') && body.querySelector('img'), own = look.pic ? thumb(look.pic) : was ? was.src : '' /* 删的是哪一张：不摆在旁边，扔进纸篓里 */; if (was && !look.pic) body = body.lastChild; const d = h('dialog', { class: `gel${wide ? ' wide' : ''}${next ? ' next' : ''}${look.still ? ' still' : ''}`, style: gel ? `--gel:${gel}` : null, 'aria-label': title }), from = document.activeElement, via = from && from !== document.body ? (from.disabled ? from : null) : poke?.b && (poke.b.disabled || performance.now() - poke.t < 1500) ? poke.b : null, home = look.still ? homeward : via ? homing(via) : from && from !== document.body && from.closest('#app') ? homing(from) : null, caret = isBox(from) && /text|search/.test(from.type) && [from.selectionStart, from.selectionEnd]; let busy = false, left = false, asking = false; if (unsaved) held.add(unsaved)
    // 浏览器会把焦点还给原来那一格，光标却落在最前面：放回打到的地方
    const shut = () => { if (d.off) return; d.off = true; held.delete(unsaved); deck.splice(deck.indexOf(d), 1); restack(); d.close(); if (d.contains(document.activeElement)) document.activeElement.blur() /* 收起的那一小会儿它还在页面上，焦点不能留在里头，不然还不回原来的按钮 */; if (still.matches) d.remove(); else setTimeout(() => d.remove(), 300) /* 收尾的动作做完再拿走 */; G.shut = performance.now(); shutAt = poke && G.shut - poke.t < 700 ? poke : null; if (caret && document.activeElement === from) from.setSelectionRange(...caret); homeward = home; home?.(); soon() }, close = (v) => { const on = !d.off; shut(); ok(v); return on }, wait = () => toast('正在处理，稍等一下。')
    const quit = async (v) => { if (look.must) return void toast(look.must, true); if (!unsaved?.()) return close(v); if (asking) return; asking = true; const [t2, p2, no2, yes2] = look.lose || ['刚才改的还没有保存', '现在关掉，这次改的内容就没有了。', '不保存，关掉', '接着改'], off = await modal(t2, h('p', {}, p2), [[no2, 'off'], [yes2, null, 'p']]); asking = false; if (off) close(v) }
    const born = keyDown ? keyNo : -1
    const run = async (e, v) => {
      if (e.detail === 0 && keyDown && born === keyNo) return // 打开这个框的那一下回车
      if (busy) return wait(); if (typeof v !== 'function') return v ? close(v) : quit(v)
      const b = e.currentTarget, back = e.detail === 0 && b === document.activeElement ? holdFocus() : null; let r = false; for (const x of document.querySelectorAll('#toast>.bad:not([data-undo])')) if (x.at > up) x.remove() /* 上一次按下去说的“没填对”，再按就过时了，不挂到下一个弹窗上 */; busy = b.disabled = true; d.setAttribute('aria-busy', 'true')
      try { r = await v() } catch (x) { if (!x.quiet) toast(x.message, true) }
      busy = b.disabled = false; d.removeAttribute('aria-busy'); if (r !== false) close(r ?? true); else if (left) ok(null); else back?.()
    }
    d.leave = () => { if (!busy) return close(unsaved?.() ? 'left' : null); left = true; shut() }
    const leave = () => (busy ? wait() : quit(null))
    d.append(h('header', { class: 'dh' }, G.poster?.(prop, own), h('h2', { class: `${[...title].length > 13 ? 'long' : room > 7.2 && room < 9.7 ? 'fit' : ''}${room > 6.6 ? ' w7' : ''}`.trim() || null, style: `--em:${room.toFixed(2)}`, ...(calm ? { tabindex: -1, autofocus: true } : {}) }, phrase(title))), h('div', { class: 'db' }, typeof body === 'function' ? body((v) => (busy ? wait() : close(v))) : body), h('div', { class: 'acts' }, (acts || [['关闭', null]]).map(([t, v, c]) => h('button', { class: `btn ${c || ''}${c === 'p' && (gel === G.gel?.('red') || /^(彻底|全部)?删除|^清空|^不要了/.test(t)) ? ' del' : ''}`, type: 'button', autofocus: c === 'p' && v == null ? true : null, onclick: (e) => run(e, v) }, t))),
      // 放在最后面：打开时焦点先落在要填的、要点的那一个上
      ...(look.must ? [] : [h('button', { class: 'dx', type: 'button', 'aria-label': '关掉', onclick: leave }, icon('x', 17))]))
    d.firm = !!look.firm; d.busy = () => busy; d.back = async () => { if (busy) return wait(); await quit(null); return d.off }
    // 刚升起来、手指还在原处的那一下不算：手机上连点两下“生成视频”“删除”，第二下正好落在“确认”那个按钮上
    const up = performance.now(), knock = poke && up - poke.t < 1500 && up - (G.shut || -999) > 500 /* 一个接一个翻的（上一镜、下一镜）不拦 */ ? poke : null; if (knock) d.addEventListener('click', (e) => { if (e.detail && performance.now() - up < 700 && Math.hypot(e.clientX - knock.x, e.clientY - knock.y) < 40) { e.stopPropagation(); e.preventDefault() } }, true)
    // 只问一句的，小一点
    const db = d.querySelector('.db'); if (db.textContent.length < 240 && [...db.querySelectorAll('*')].every((e) => e.matches('p,b,i,em,strong,small,span,br,div:not([class]),.kv,.kv *,.ic,.ic *'))) d.classList.add('small')
    // Esc 在这儿就接住：让浏览器去关的话，中间没有点过、打过字，第二下它不问页面直接就关了，没存的字跟着丢
    d.addEventListener('keydown', (e) => { if (e.key !== 'Escape' || e.isComposing || e.defaultPrevented) return; e.preventDefault(); e.stopPropagation(); if (!e.repeat) leave() })
    d.addEventListener('cancel', (e) => { e.preventDefault(); leave() }); d.addEventListener('close', () => { if (d.off) return; if (!unsaved?.()) return d.leave(); d.showModal(); restack(); leave() /* 还是被关掉了（手机上的返回手势）：重新打开，问过再说 */ })
    // 只有一行的输入框里按回车，等于点主按钮
    d.addEventListener('keydown', (e) => { if (e.key !== 'Enter' || e.isComposing || !e.target.matches('input:not([type=checkbox],[type=radio],[type=search],[type=range])') || e.target.closest('form')) return; const b = d.querySelector('.acts .btn.p'); if (b && !b.disabled) { e.preventDefault(); b.click() } })
    if (hand) { d.dataset.quiet = ''; d.addEventListener('keydown', () => delete d.dataset.quiet, { once: true, capture: true }) }
    const more = () => d.toggleAttribute('data-more', db.scrollHeight - db.scrollTop - db.clientHeight > 14 && getComputedStyle(db).overflowY !== 'visible'); db.addEventListener('scroll', more, { passive: true }); const eye = new ResizeObserver(more); eye.observe(db); for (const e of db.children) eye.observe(e)
    // 手机上：前面这层开着的时候变高了（二维码底下多出一行、字写多了），后面几层跟着让
    new ResizeObserver(() => { if (innerWidth <= 640 && deck.length > 1 && deck.at(-1) === d) requestAnimationFrame(() => deck.at(-1) === d && restack()) }).observe(d)
    document.body.append(d); deck.push(d); d.showModal(); restack(); clearOf(d); if (deck.length > 1) restack() /* 量过以后矮了的，再摆一次 */; if ($('#toast').childElementCount) lift() /* 还挂着的提示抬到它上面，不被盖住 */
  })
}
// 双击了对话框里的按钮：第一下已经把它关掉，第二下会落在底下的东西上，等于替人点了它。这一下不算
addEventListener('click', (e) => { if (e.target.closest?.('.turns')) return /* 上一镜、下一镜：点几下就翻几镜 */; const ago = performance.now() - (G.shut || -999); if ((e.detail > 1 && ago < 700) || (e.detail === 1 && ago < 350 && shutAt && matchMedia('(pointer:coarse)').matches /* 苹果手机上连点两下，第二下也算一下 */ && Math.hypot(e.clientX - shutAt.x, e.clientY - shutAt.y) < 26)) { e.stopPropagation(); e.preventDefault() } }, true)
// 回车还按着的时候弹出来的对话框：同一下回车接着落在刚拿到焦点的按钮上，等于替人点了它（在数字框里按回车改片长，框一闪就被“取消”了）。keyNo 记是第几下，同一下里的不算
let keyNo = 0, keyDown = false
addEventListener('keydown', (e) => { if (e.key === 'Enter') { if (!e.repeat) keyNo++; keyDown = true } }, true); addEventListener('keyup', (e) => { if (e.key === 'Enter') keyDown = false }, true); addEventListener('blur', () => (keyDown = false))
// 换了页面（包括按后退键），开着的对话框和“撤销”提示跟着关掉
/** 开着弹窗、菜单时按后退：先收最上面那一层，没存的照样先问，人留在这一页；再按一次才真的后退。每一条历史都编了号，走到编过号的，就是按了后退或前进 */
let nth = Math.floor(Date.now() / 1000); const stamp = () => { if (!history.state?.yy) history.replaceState({ ...history.state, yy: ++nth }, '') }; stamp()
const topmost = () => (document.querySelector('yy-pop') ? () => dispatchEvent(new Event('yy:shut')) : deck.length ? () => deck.at(-1).back() : G.inner?.())
addEventListener('hashchange', (e) => {
  const shut = history.state?.yy && e.isTrusted && e.oldURL !== e.newURL && topmost(); if (!shut) return stamp()
  e.stopImmediatePropagation(); history.pushState({ yy: ++nth }, '', e.oldURL); shut()
})
addEventListener('hashchange', () => { document.querySelectorAll('#toast [data-undo]').forEach((e) => e.remove()); for (const d of document.querySelectorAll('dialog[open]')) d.leave() })
/** 问一句。只有点了“确认”才是 true；取消、按 Esc、点叉都是 false（叠在别的弹窗上面时，底下那层看到 false 才会留着） */
export const confirm = async (t, m, yes = '确认', no = '取消', calm, look) => (await modal(t, typeof m === 'string' ? h('p', {}, m) : m, [[no, false], [yes, true, 'p']], false, calm, null, look)) === true
/** 要人来定、又不能丢的事，挂在底部等他点：不挡手上的活，换到哪一页都在，点了才收。acts：[文字, 值]，返回点的那个值；bad 是出了错的 */
const pins = new Map()
export const pin = (m, acts, bad) => new Promise((ok) => { const done = (v) => { e.remove(); pins.delete(e); ok(v) }, e = h('div', { class: bad ? 'bad pin' : 'pin', role: 'alert' }, h('span', {}, m), h('span', { class: 'flex' }, acts.map(([t, v]) => h('button', { type: 'button', class: 'link', onclick: () => done(v) }, t)))); pins.set(e, done); $('#toast').append(e) })
/** 还有几件挂着。退出登录、换了人登录就都收掉：那是上一个人的东西 */
export const pinned = () => pins.size
export const unpin = () => { for (const done of [...pins.values()]) done(null) }

// ---------- 两边改了同一处 ----------
/** 一处叫什么：FIELD 是整部片的几栏，PART 是一条里面的几栏 */
const FIELD = { level: '哪一版', ask: '故事', words: '提示词', talk: '台词', film: '哪一次当成片', title: '片名', video_type: '影片类型', custom_type: '影片类型', medium: '呈现方式', mix: '混合方式', style_id: '画风', duration_ms: '片长', aspect: '画幅', one_take: '一镜到底', segmented: '分段', output: '先拿到什么', platform: '目标平台', resolution: '清晰度', checks: '要做到的', chat: '对话', facts: '已记下的内容', story: '故事主线', actors: '角色', props: '道具', scenes: '场次', shots: '镜头', lines: '台词', language: '语言和旁白', raw: '原文', parse: '原文核对', events: '动作', constraints: '时间要求', brief: '创作要求', prompts: '镜头提示词', model: '视频模型', timeline: '粗剪', audio: '声音', sheets: '交付物', prev: '上一集' }
const PART = { on: '有没有台词', aside: '收着', title: '名称', name: '名称', label: '名称', text: '文字', value: '内容', desc: '描述', note: '说明', people: '人物', scene: '场景', fx: '音效', goal: '目标', obstacle: '阻碍', low: '低点', turn: '转折', moment: '最想拍好的瞬间', ending: '结局', ending_title: '结局名称', relation: '关系', features: '外形特征', photo: '参考照片', consent: '使用许可', role: '叙事身份', stance: '立场', traits: '性格', behavior: '性格怎么演', worry: '顾虑', history: '经历', bottom_line: '底线', ability: '能力与限制', looks: '造型', wear: '穿哪套', trial: '试画', position: '位置', distance: '远近', facing: '朝向', scale: '大小', weapon: '武器', weapon_follows: '武器跟随本人', fx_source: '特效从哪里来', fx_note: '特效说明', keep_injury: '保留受伤', owner: '由谁拿着', purpose: '作用', event: '发生的事', carry: '下一场接住', place: '场景', asset: '画面', more: '局部图', env: '天气和光线', picks: '动作和运镜', changes: '人物变化', knows: '谁知道了什么', before: '之前', after: '之后', who: '谁', actor_id: '说话人', actors: '出镜的人', action: '动作', camera: '运镜', light: '光线', sound: '声音', state_in: '开场衔接', state_out: '结束时的状态', still: '画面', acting: '表演', prompt: '自己写的提示词', locked: '锁定', edited: '亲手改过', lang: '语言', tone: '语气', speed: '语速', voice: '音色', audio: '声音', off: '画外音', default: '全片语言', dialect: '方言', narrator: '旁白', rates: '语速校准', status: '是否采用', result: '结果', effect: '效果', at_ms: '固定时刻', ms: '时间', duration_ms: '固定时长', est_ms: '预计几秒', must_keep: '必须保留', start_ms: '开始', end_ms: '结束', in_ms: '从', out_ms: '到', transition: '接法', overlap_ms: '重叠', lead_ms: '声音先入', source: '来源', duck: '说话时降低音乐', keep_fx: '保留环境声', music: '配乐', music_volume: '配乐音量', volume: '音量', sub_pos: '字幕位置', sub_check: '检查字幕', subs: '字幕', shot_id: '放在哪一镜', scene_id: '哪一场', by: '谁出招', to: '对谁', span: '从哪里到哪里', actor: '谁做的', target: '对谁', quote: '原话', kind: '哪一种' }
const CODE = { speed: { slow: '慢速', natural: '自然', fast: '稍快' }, transition: { cut: '硬切', dissolve: '叠化' }, source: { orig: '保留原声', dub: '单独配音' }, sub_pos: { top: '顶部', bottom: '底部' }, narrator: { on: '加旁白', off: '不加旁白' }, output: { text: '只要镜头提示词', stills: '先看关键帧', video: '继续制作视频' }, status: { confirmed: '采用', rejected: '不采用', suggested: '还没定' }, scope: { all: '全片', from: '从这一场起', only: '只这一场' } }
/** 新手版的几栏，照它页面上的叫法 */
const EASY = { video_type: '做什么视频', custom_type: '做什么视频', style_id: '风格', duration_ms: '时长', aspect: '比例', model: '模型', goods: '商品图', actors: '人物图片', scenes: '环境图片' }, easy = () => levelOf(G.p?.doc) === 'entry'
/** 存的是编号的几栏：换成它的名字 */
const ID = /^(video_type|medium|style_id|lang|default|dialect|voice|owner|who|by|to|fx_source|(actor|scene|shot|look)_id)$/, SORT = { lines: '句', shots: '镜', scenes: '场', timeline: '段' }, FILE = /^(ast_|lib:)/
const called = (id) => { const d = G.p?.doc || {}, c = G.cat?.catalog || {}; return id === 'narrator' ? '旁白' : id === 'scene' ? '场景中心' : ((x) => x?.name || x?.title)([...(easy() ? [c.easy?.kinds, c.easy?.styles.flatMap((g) => g.list)] : []), d.actors, d.scenes, d.shots, (d.actors || []).flatMap((a) => a.looks), c.types, c.mediums, c.styles, c.langs, c.dialects, G.voices?.voices].map((l) => find(l, id)).find(Boolean)) || id }
/** 一处的内容，用人看得懂的话说。整条的只说它是哪一条 */
const words = (path, v) => {
  const k = path.split('/').pop(); if (v == null) return '（已删除）'; if (v === '') return '（空）'; if (v === true || v === false) return v ? '是' : '否'
  if (typeof v === 'number') return /ms$/.test(k) ? `${sec(v)} 秒` : String(v); if (typeof v === 'string') return FILE.test(v) ? '一个文件' : CODE[k]?.[v] || (ID.test(k) ? called(v) : v)
  if (Array.isArray(v)) return !v.length ? '（空）' : v.every((x) => FILE.test(x)) ? `${v.length} 个文件` : v.slice(0, 6).map((x) => (typeof x === 'string' ? called(x) : words('', x))).join(typeof v[0] === 'string' ? '、' : '；') + (v.length > 6 ? ` 等 ${v.length} 项` : '')
  if (v.action) return `${v.title}：${v.action}`.slice(0, 200); const main = [v.text, v.name, v.title, v.label, ...(v.picks ? [] : [v.event, v.note, v.value])].find((x) => x && typeof x === 'string'); if (main) return main.slice(0, 200)
  // 没有一句现成的话（谁怎么演、穿哪套）：把填了的几栏连起来说
  const nth = (n) => ['actor_id', 'look_id', 'picks', 'scope'].indexOf(n) + 1 || 9
  return Object.entries(v).filter(([n, x]) => n !== 'id' && x && (typeof x !== 'object' || Object.keys(x).length)).sort(([a], [b]) => nth(a) - nth(b) || (a < b ? -1 : 1)).map(([n, x]) => words('/' + n, x)).join('，').slice(0, 200) || '（还没有内容）'
}
const where = (path) => {
  const l = path.split('/').slice(1), type = l[0] === 'form' && find(G.cat?.catalog.types, l[1]); if (l[0] === 'form') return `故事 › ${type?.fields.find((x) => x.k === l[2])?.l || type?.radio?.k === l[2] ? type.fields.find((x) => x.k === l[2])?.l || '方式' : '表单'}`
  const out = []; let o = G.p?.doc
  l.forEach((k, i) => { if (!Array.isArray(o)) { out.push(i ? PART[k] : FIELD[k]); o = o?.[k]; return } const up = l[i - 1], x = find(o, k), n = (up === 'lines' ? [...o].sort((a, b) => a.start_ms - b.start_ms) : o).indexOf(x) + 1; out.push(!n ? `删掉的那一${up === 'actors' ? '位' : SORT[up] || '项'}` : SORT[up] ? `第 ${n} ${SORT[up]}` : x.name || x.title || x.label || `第 ${n} 项`); o = x })
  return out.filter(Boolean).join(' › ')
}
/** 网站自己记的几栏，不拿来问人：跟着手上这一份走 */
const QUIET = /\/(origin|planned|hash|confirmed(_seq|_version)?|v|trial|from|raw_id|event_id|job_id|still_prev)$|^\/facts\/[^/]+\/source$|^\/timeline\/[^/]+\/prev$|^\/film(\/|$)|^\/last_/
/** 几栏算一处的：一句的声音和它的时长、来历，一镜的画面和它确认过没有。选了哪一边，这几栏就都用那一边的，不会一半用这边、一半用那边。[在哪里, 拿哪一栏说话, 有哪几栏] */
const SETS = [['lines/*', 'audio', 'audio audio_ms audio_for original_voice heard'], ['shots/*', 'still', 'still still_ok still_prev'], ['scenes/*/place', 'asset', 'name desc asset'], ['timeline/*', 'asset', 'asset prev in_ms out_ms start_ms end_ms job_id title'], ['brief', 'text', 'text edited from hash confirmed_seq confirmed_version'], ['prompts', 'edited', 'edited hash confirmed']].map(([at, main, l]) => [RegExp(`^(/${at.replace(/\*/g, '[^/]+')}/)(${l.replace(/ /g, '|')})$`), main, l.split(' ')])
/** 这一栏归哪一处。撞上的长短、时刻和片长一起问；一边把整场删了的，里面撞上的镜头和台词都归这一场。docs 是两边的稿子 */
const knot = (p, docs) => {
  const [, k, id, f] = p.split('/'); if (p === '/medium' && easy()) return '/style_id' /* 新手版的真人、2D、3D 跟着风格走，不单独问 */; if (p === '/duration_ms' || (/^(scenes|shots|lines)$/.test(k) && /^(len|pos)$/.test(f))) return 'time'
  for (const [r, main] of SETS) { const m = p.match(r); if (m) return m[1] + main }
  if (f || !/^(shots|lines)$/.test(k)) return p
  const d = docs.find((d) => find(d[k], id)), x = d && find(d[k], id), sid = k === 'shots' ? x?.scene_id : x && sceneAt(d, x)?.id; return sid && docs.some((d) => !find(d.scenes, sid)) ? `/scenes/${sid}` : p
}
const sceneAt = (d, l) => d.scenes.find((s) => s.start_ms <= l.start_ms && l.start_ms < s.end_ms)
/** 这一处一共有哪几栏。l 是其中撞上的。整场留还是删，它的镜头和台词跟着一起 */
const kin = (k, l, docs) => {
  if (k === 'time') return l; if (k === '/style_id' && easy()) return [k, '/medium']; const s = SETS.find(([r, main]) => k.match(r)?.[2] === main); if (s) return s[2].map((f) => k.replace(/[^/]+$/, f)); const [, up, id, f, one] = k.split('/')
  if (up === 'actors' && f === 'looks' && one && docs.some((d) => !dig(d, k))) return [k, `/actors/${id}/wear`]
  if (up !== 'scenes' || f || docs.every((d) => find(d.scenes, id))) return [k]
  return [...new Set([k, ...docs.flatMap((d) => [...d.shots.filter((x) => x.scene_id === id).map((x) => `/shots/${x.id}`), ...d.lines.filter((x) => sceneAt(d, x)?.id === id && docs.some((o) => !find(o.lines, x.id))).map((x) => `/lines/${x.id}`)])])]
}
/** 撞上的长短和时刻怎么说：片长、每一场每一镜多长、每一句从几秒到几秒。d 是说的这一边 */
const clock = (l, d) => {
  const out = [...new Set(l.map((p) => { const [, k, id] = p.split('/'); if (k === 'duration_ms') return `${easy() ? '' : '片长 '}${sec(d.duration_ms)} 秒`; const x = find(d[k], id), n = where(`/${k}/${id}`).split(' › ').pop(); return !x ? `${n}（已删除）` : k === 'lines' ? `${n}从 ${sec(x.start_ms)} 到 ${sec(x.end_ms)} 秒` : `${n} ${sec(x.end_ms - x.start_ms)} 秒` }))]
  return out.slice(0, 5).join('\n') + (out.length > 5 ? `\n一共 ${out.length} 处` : '')
}
/** 别处不一定是另一台设备：助手改的、刚配好的录音、刚画好的图也算。list 是撞上的几个位置，theirs 是别处那一份。返回选了什么：位置 → mine、server */
async function askConflict(list, theirs) {
  const docs = [theirs, G.p?.doc || theirs], pick = {}, sets = new Map(); for (const p of list) { const k = knot(p, docs); pick[k] = 'mine'; sets.set(k, [...(sets.get(k) || []), p]) }
  // 等回应的这会儿可能又接着打了字：给他看的是手上最新的这一份
  const side = (who) => (who === 'server' ? theirs : G.p?.doc || theirs), at = (p, who) => dig(side(who), p)
  const show = (k, l, who) => {
    const say = (t) => h('div', { class: 'small pre' }, t); if (k === 'time') return say(clock(l, side(who)))
    const v = at(k, who), has = typeof v === 'string' && v, also = (n) => at(k.replace(/[^/]+$/, n), who), odd = (n) => at(k.replace(/[^/]+$/, n), 'mine') !== at(k.replace(/[^/]+$/, n), 'server')
    if (/^\/lines\/[^/]+\/audio$/.test(k)) return say(v == null ? '（已删除）' : has ? `${also('original_voice') ? '录的原声' : '配音'}，${sec(also('audio_ms') || 0)} 秒` : '没有声音')
    if (has && (/\/music$/.test(k) || /^\/audio\/fx\/.*\/asset$/.test(k))) return say('一段声音')
    if (k === '/words') { const all = G.cat.catalog.easy.words.flatMap((g) => g.list); return say((v || []).map((x) => find(all, x)?.name).filter(Boolean).join('、') || '一个都没选') }
    if (k === '/talk') return say(v?.on ? v.text || '有台词，还没写' : '没有台词')
    if (/\/(still|asset|photo|goods)$/.test(k)) return h('div', {}, has ? img(v, '', 'thumb') : say('没有画面'), /\/place\/asset$/.test(k) && !easy() && say([also('name') || '（还没有名字）', odd('desc') && (also('desc') || '（没有写画面描述）')].filter(Boolean).join('\n')), /^\/timeline\//.test(k) && say(`用第 ${sec(also('in_ms') || 0)} 到 ${sec(also('out_ms') || 0)} 秒`), /\/still$/.test(k) && also('still_ok') && say('已经确认过'))
    // 整段的长文字：两份只差几处，只摆出不一样的那一段，前后各带几个字
    const o = at(k, who === 'mine' ? 'server' : 'mine'); if (has && typeof o === 'string' && v.length > 160 && o.length > 160) { let i = 0, j = 0; while (i < v.length && v[i] === o[i]) i++; while (j < v.length - i && j < o.length - i && v[v.length - 1 - j] === o[o.length - 1 - j]) j++; const mid = v.slice(i, v.length - j); return h('div', { class: 'small pre' }, i > 0 && `…${v.slice(Math.max(0, i - 24), i)}`, h('mark', { class: 'diff' }, mid.length > 400 ? `${mid.slice(0, 400)}…` : mid || '（这里删掉了）'), j > 0 && `${v.slice(v.length - j, v.length - j + 24)}…`) }
    const d = side(who), one = v && k.match(/^\/(scenes|actors)\/[^/]+$/)?.[1], n = one ? d.shots.filter((x) => (one === 'scenes' ? x.scene_id === v.id : x.actors.includes(v.id))).length : 0, m = one === 'actors' ? d.lines.filter((x) => x.actor_id === v.id).length : 0, plus = [m && `${m} 句台词`, n && `${n} 个镜头`].filter(Boolean).join('、')
    return say(words(k, v) + (plus ? `（${plus}）` : ''))
  }
  const name = (k, l) => { if (easy()) { const top = k === 'time' ? 'duration_ms' : k.split('/')[1], who = top === 'actors' && docs.map((d) => dig(d, k.split('/').slice(0, 3).join('/'))).find(Boolean)?.name; return `${EASY[top] || FIELD[top] || where(k)}${who ? ` › ${who}` : ''}` } if (k !== 'time') { const x = docs.map((d) => dig(d, k.split('/').slice(0, 3).join('/'))).find(Boolean), t = x?.name || x?.title; return where(kin(k, l, docs).length > 1 ? k.replace(/^(\/brief|\/prompts|\/scenes\/[^/]+\/place)\/[^/]+$/, '$1') : k).replace(/删掉的那一[位场镜]/, (s) => (t ? `“${t}”` : s)) } const on = (r) => l.some((p) => r.test(p)); return [on(/^\/duration_ms/) && '片长', on(/^\/(shots|scenes)/) && '镜头长短', on(/^\/lines/) && '台词时刻'].filter(Boolean).join('、') }
  // 按 Esc 不算选过，要点了才走
  while (!(await modal('别处也改了同一个地方', () => h('div', {}, h('p', { class: 'dim', style: 'margin-bottom:16px' }, '可能是另一台设备、助手，或者刚做好的图和配音。其他不冲突的改动已经合并，下面几处请选择留哪一份。'), [...sets].map(([k, l]) => { const box = h('div', { class: 'card' }); const draw = () => box.replaceChildren(G.hd(name(k, l), 'layers'), ...[['mine', '我刚改的'], ['server', '别处改的']].map(([who, t]) => h('button', { type: 'button', class: 'row ' + (pick[k] === who ? 'on' : ''), onclick: () => { pick[k] = who; draw() } }, h('i', { class: 'dot', 'aria-hidden': 'true' }), h('div', {}, h('b', {}, t), show(k, l, who))))); draw(); return box })), [['按选择保存', true, 'p']], false, true, null, { must: '先选好留哪一份，再点“按选择保存”。' }))) await nap(200)
  return Object.fromEntries([...sets].flatMap(([k, l]) => kin(k, l, docs).map((p) => [p, pick[k]])))
}

// ---------- 图标 ----------
// 一套线性图标：16 格、1.5 线宽、圆头，跟着文字颜色走
export const ICON = { fold: '<path d="M2.6 3.4h10.8v9.2H2.6zM9.6 3.4v9.2M4.9 6.3 6.7 8l-1.800 1.700"/>', share: '<path d="M8 10V2.4M5.1 5 8 2.2 10.9 5M4.4 7.4H3.2v6.4h9.6V7.4h-1.2"/>', pause: '<path d="M5.7 3.6v8.8M10.3 3.6v8.8"/>', again: '<path d="M12.9 8a4.9 4.9 0 1 1-1.6-3.6M12.9 2.7v2.8h-2.8"/>', sound: '<path d="M2.7 6.3h2.1L8 3.7v8.6L4.8 9.7H2.7z"/><path d="M10.4 6.1a2.7 2.7 0 0 1 0 3.8M12.3 4.3a5.2 5.2 0 0 1 0 7.4"/>', mute: '<path d="M2.7 6.3h2.1L8 3.7v8.6L4.8 9.7H2.7z"/><path d="M10.6 6.4l3.1 3.2M13.7 6.4l-3.1 3.2"/>', full: '<path d="M3 6.1V3h3.1M9.9 3H13v3.1M13 9.9V13H9.9M6.1 13H3V9.9"/>', user: '<circle cx="8" cy="5.5" r="2.7"/><path d="M2.9 13.3c.6-2.6 2.6-4 5.1-4s4.5 1.4 5.1 4"/>', image: '<rect x="2.3" y="3.1" width="11.4" height="9.8" rx="1.9"/><path d="M2.6 10.9l3.2-3.1 2.5 2.3 1.9-1.7 3.3 3"/><circle cx="10.5" cy="6.2" r=".95"/>', x: '<path d="M4 4l8 8M12 4l-8 8"/>', up: '<path d="M8 12.8V3.4M4.2 7 8 3.2 11.8 7"/>', dn: '<path d="M8 3.2v9.4M4.2 9 8 12.8 11.8 9"/>', down: '<path d="M8 2.9v7.4M5 7.5l3 2.9 3-2.9M2.9 13h10.2"/>', clock: '<circle cx="8" cy="8" r="5.4"/><path d="M8 4.9V8l2.1 1.4"/>', grid: '<path d="M2.9 2.9h4v4h-4zM9.1 2.9h4v4h-4zM2.9 9.1h4v4h-4zM9.1 9.1h4v4h-4z"/>', clip: '<path d="M12.9 7.6 8 12.5a3 3 0 0 1-4.3-4.3l5-5a2 2 0 0 1 2.9 2.9l-5 5a1 1 0 0 1-1.4-1.4l4.6-4.6"/>', eye: '<path d="M1.8 8S4 3.9 8 3.9 14.2 8 14.2 8 12 12.1 8 12.1 1.8 8 1.8 8z"/><circle cx="8" cy="8" r="1.9"/>', eyeoff: '<path d="M1.8 8S4 3.9 8 3.9 14.2 8 14.2 8 12 12.1 8 12.1 1.8 8 1.8 8zM3 3l10 10"/>', chat: '<path d="M3 3.4h10v7.2H7.4L4.4 13v-2.4H3z"/>', plus: '<path d="M8 3.2v9.6M3.2 8h9.6"/>', play: '<path d="M5.2 3.4v9.2L12.6 8z" fill="currentColor"/>', more: '<g fill="currentColor" stroke="none"><circle cx="3.2" cy="8" r="1.35"/><circle cx="8" cy="8" r="1.35"/><circle cx="12.8" cy="8" r="1.35"/></g>', check: '<path d="M3.4 8.5l3 3 6.2-7"/>', left: '<path d="M9.8 3.6 5.4 8l4.4 4.4"/>', right: '<path d="M6.2 3.6 10.6 8l-4.4 4.4"/>', trash: '<path d="M2.8 4.4h10.4M6.2 4.4V2.9h3.6v1.5M4.3 4.4l.6 8.7h6.2l.6-8.7M6.8 7v3.6M9.2 7v3.6"/>', edit: '<path d="M3 13l.6-2.8 7-7a1.4 1.4 0 0 1 2.1 2.1l-7 7z"/>', mic: '<rect x="6" y="2.2" width="4" height="7" rx="2"/><path d="M3.6 7.6a4.4 4.4 0 0 0 8.8 0M8 12v1.9"/>', upload: '<path d="M8 10.4V3M5 5.8 8 2.9l3 2.9M2.9 10.6v2.5h10.2v-2.5"/>', copy: '<rect x="5.6" y="5.6" width="7.6" height="7.6" rx="1.6"/><path d="M10.4 5.6V4.2a1.4 1.4 0 0 0-1.4-1.4H4.2a1.4 1.4 0 0 0-1.4 1.4V9a1.4 1.4 0 0 0 1.4 1.4h1.4"/>', lock: '<rect x="3.4" y="7" width="9.2" height="6.4" rx="1.5"/><path d="M5.4 7V5.2a2.6 2.6 0 0 1 5.2 0V7"/>', alert: '<path d="M8 4.6v4M8 11.2v.1"/><circle cx="8" cy="8" r="5.8"/>', wave: '<path d="M2.6 6.8v2.4M5.3 4.6v6.8M8 2.8v10.4M10.7 4.6v6.8M13.4 6.8v2.4"/>' }
export const icon = (n, s = 16) => { const e = document.createElement('span'); e.className = 'ic'; e.setAttribute('aria-hidden', 'true'); e.innerHTML = `<svg viewBox="0 0 16 16" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${ICON[n]}</svg>`; return e }
const LEAD = [[/^＋\s*/, 'plus', 1], [/^▶\s*/, 'play', 1], [/^上传(?!或)/, 'upload'], [/^上传或/, 'upload'], [/^复制/, 'copy'], [/^录原声/, 'mic'], [/^配音$/, 'wave'], [/^编辑全文/, 'edit']]
/** 按钮文字：开头的符号换成图标，常见动作带上对应图标 */
const face = (t) => { if (typeof t !== 'string') return t; const m = LEAD.find(([r]) => r.test(t)); return m ? [icon(m[1]), m[2] ? t.replace(m[0], '') : t] : t }
/** 只有图标的按钮：鼠标停留和读屏都有名字 */
export const ib = (n, label, f) => h('button', { class: 'link ib', type: 'button', 'aria-label': label, title: label, onclick: act(f) }, icon(n))
// 拼音还没选完时按的键是给输入法的（Safari 只在 keyCode 上写 229）：回车、方向键、Esc 都不当成页面的操作
addEventListener('keydown', (e) => { if (e.isComposing || e.keyCode === 229) e.stopImmediatePropagation() }, true)
// Ctrl 或 ⌘ 加回车：等于点当前的主按钮（弹窗开着就点弹窗里的）。输入框自己用掉这个键的时候不抢
export const HOTKEY = /Mac|iPhone|iPad/.test(navigator.platform || '') ? '⌘ + 回车' : 'Ctrl + 回车'
addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey) || e.defaultPrevented || e.isComposing) return
  const d = [...document.querySelectorAll('dialog[open]')].pop(), b = d ? [...d.querySelectorAll('.acts .btn.p')].pop() : [...document.querySelectorAll('footer.bar .btn.p, .hollow>.flex .btn.p, .nv .btn.p.nv-go')].filter((x) => x.offsetParent).pop()
  if (b && !b.disabled) { e.preventDefault(); b.click() }
})
// 单选组用方向键切换。自己管方向键的（一点就关掉弹窗的那种，方向键只走不选）先拦下来
addEventListener('keydown', (e) => {
  const g = e.target.closest?.('[role=radiogroup]'), k = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!g || !k || e.defaultPrevented || e.target.getAttribute('role') !== 'radio') return
  const l = [...g.querySelectorAll('[role=radio]:not(:disabled)')], n = l[(l.indexOf(e.target) + k + l.length) % l.length]; if (n) { e.preventDefault(); n.focus(); n.click() }
})
/** “添加一句”“加一场”这类一点就多出一条的：手快连点了两下，只算一下 */
let added = -1e4
export const single = (f) => (...a) => { const t = performance.now(); if (t - added < 450) return; added = t; return f(...a) }
/** 一个控件是哪一个：在哪一条里（data-id，从里往外）、叫什么。名字里带着时间、序号这些会变的，用 data-key 给一个不变的 */
const rowOf = (e) => { const l = []; for (let x = e.closest('[data-id]'); x; x = x.parentElement?.closest('[data-id]')) l.push(x.dataset.id); return l.join('/') }
const tagOf = (e) => `${rowOf(e)}|${e.getAttribute('role') || ''}|${e.dataset.key || e.getAttribute('aria-label') || e.dataset.n || e.textContent.slice(0, 40)}`
/** 记下这个控件，重画以后照着把它找回来：同一条里叫这个名字的第几个。不在哪一条里的，边打边存的框还要对一对字，免得前面多了一个就错到别的格；字也被别处改了，个数没变就还是原来那个位置 */
const trace = (a) => {
  const k = tagOf(a), all = () => [...document.querySelectorAll(`#app ${a.tagName}`)], same = () => all().filter((e) => tagOf(e) === k), l0 = same(), i = l0.indexOf(a)
  // 按钮和选项自己不见了、变灰了：那一条还在，就落在它旁边那个上（“后移”到了头，落在“前移”上，不落在“删除”上）；那一条也不在了（换了个人、删掉了），就落在同名的、原来那个位置上。打字的框不这样，免得把字写进别的格
  const row = k.slice(0, k.indexOf('|')), name = k.slice(row.length), alike = () => all().filter((e) => { const t = tagOf(e); return t.slice(t.indexOf('|')) === name }), n = alike().indexOf(a), taps = (e) => [...(e?.querySelectorAll('button:not(:disabled),[role=radio],input[type=checkbox]') || [])], j = taps(a.closest('[data-id]')).indexOf(a)
  const near = () => { if (!row || isBox(a)) return; const r = [...document.querySelectorAll('#app [data-id]')].find((e) => rowOf(e) === row), l = r ? taps(r) : alike(), i = r ? j : n; return l.slice(Math.max(0, i - 1), i + 1).find((e) => r && tagOf(e).slice(-1) === k.slice(-1)) || l[Math.min(i, l.length - 1)] }
  return () => { if (i < 0) return; const l = same(), e = k[0] !== '|' || !a.saves || l[i]?.value === a.value ? l[i] : l.find((x) => x.value === a.value) || (l.length === l0.length ? l[i] : undefined); return e && !e.disabled ? e : near() }
}
/** 重画页面后把焦点放回原来的控件，键盘和读屏用户不会每点一下就跳回开头 */
export function holdFocus() {
  const a = document.activeElement, idle = () => { const x = document.activeElement; return !x || x === document.body || x.tagName === 'DIALOG' }, back = (f) => () => { ear?.sync(); if (idle()) f() }
  if (!a || a === document.body) return back(() => {}); if (!a.closest('#app')) return back(() => a.isConnected && a.focus({ preventScroll: true }))
  const at = trace(a), s = /INPUT|TEXTAREA/.test(a.tagName) && /text|search|textarea/.test(a.type) ? [a.selectionStart, a.selectionEnd] : null, y = a.scrollTop
  // 光标原来在最后的，字变了也还放在最后
  return back(() => { const e = at(); if (!e) return; e.focus({ preventScroll: true }); if (s) try { s[0] === a.value.length ? e.setSelectionRange(e.value.length, e.value.length) : e.setSelectionRange(...s) } catch { /* 不支持就算了 */ } if (y) e.scrollTop = y })
}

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
/** 三个版本，第一页就选；选了哪一版，后面出现的步骤就不一样。每条：[编号, 名字, 一句话, 能做多长]。以前的片子没有这一项，算大师版 */
export const LEVELS = [['entry', '新手版', '选一选，写句话，就出片', '45 秒以内'], ['plus', '进阶版', '讲一个故事，定角色和场景，排好分镜再拍', '2 分钟以内'], ['master', '大师版', '性格、表演、动作运镜，一镜一镜地磨', '长片、短剧']]
export const levelOf = (d) => (d?.level === 'entry' || d?.level === 'plus' ? d.level : 'master')
export const levelName = (k) => LEVELS.find((l) => l[0] === k)?.[1] || '大师版'
/** 每一档最长能拍多久 */
export const levelCap = (k) => ({ entry: 45000, plus: 120000 })[k] || 3600000
export const banner = (t, w, ...x) => h('div', { class: 'banner' + (w ? ' w' : '') }, t, ...x)
export const kv = (k, v, c = '') => h('div', { class: 'kv' }, h('span', {}, G.glyph?.(k), k), h('span', { class: c }, v))
export const chip = (t, on, f, multi, dis) => h('button', { class: 'chip' + (on ? ' on' : ''), type: 'button', role: multi ? 'checkbox' : 'radio', 'aria-checked': String(!!on), disabled: dis, onclick: act(f) }, t)
export const chips = (list, val, f, multi) => h('div', { class: 'chips' + (multi ? '' : ' seg'), role: multi ? 'group' : 'radiogroup' }, list.map((o) => { const [v, t] = Array.isArray(o) ? o : [o, o]; const on = multi ? (val || []).includes(v) : val === v; return chip(t, on, () => f(multi ? (on ? val.filter((x) => x !== v) : [...(val || []), v]) : v), multi) }))
export const card = (o, on, f, extra) => h('button', { class: 'pick' + (o.img !== undefined ? ' poster' : '') + (on ? ' on' : ''), type: 'button', role: 'radio', 'aria-checked': String(!!on), title: o.title || null, 'data-pic': o.img ? full(o.img) : null, 'data-words': o.words && o.words !== o.name ? o.words : null, onclick: act(f) }, o.img !== undefined && (o.img && !/^(lib:|ast_|\/)/.test(o.img) ? living(img('lib:' + o.img, '', '', 640), o.img, true) : img(o.img, '', '', 640)), o.tag && h('span', { class: 'tag' }, o.tag), h('div', { class: 'cap' }, h('i', { class: 'dot', 'aria-hidden': 'true' }), o.name), o.sub && h('p', { class: 'sub' }, o.sub), extra)
export const opt = (t, hint, on, f) => h('button', { class: 'row' + (on ? ' on' : ''), type: 'button', role: 'radio', 'aria-checked': String(!!on), onclick: act(f) }, h('i', { class: 'dot', 'aria-hidden': 'true' }), h('span', {}, t), hint && h('span', { class: 'hint' }, hint))
/** 下拉。list 里一项：'字'，[值, 字]，或者 [值, 字, { img 图, logo 哪家的标识, ic 图标, c 颜色, say 一句说明, off 不能选, g 归在哪一组, short 在组里怎么叫 }]。有分组的，选的时候分两层展开（样子在 pop.js）；
 *  groups：{ 组名: { ic, c, say } }。关着的时候，框里也带着选中那一项的图 */
export const select = (list, val, f, cls = '', label = '', groups = {}) => {
  const hue = (c) => G.gel?.(c) || '#ccc', dress = (e, x) => { if (x.c) e.dataset.c = hue(x.c); if (x.say) e.dataset.say = x.say; if (x.short) e.dataset.short = x.short; if (x.img || x.logo) { e.dataset[x.img ? 'img' : 'logo'] = x.img ? thumb(x.img, 320) : x.logo; e.face = `url(${x.img ? thumb(x.img, 320) : x.logo})` } else if (x.ic && ICON[x.ic]) { e.lead = () => icon(x.ic, 19); e.face = sign(x.ic); e.hue = hue(x.c) } return e }
  const one = (o) => { const [v, t, y = {}] = Array.isArray(o) ? o : [o, o], own = brand(String(t)) || (y.img || y.ic ? '' : brand(String(v))), x = own ? { ...y, logo: own } : y /* 是哪一家的模型，用它自己的标识 */; return dress(h('option', { value: v, selected: v === val, disabled: !!x.off }, t), x) }, out = []
  for (const o of list) { const g = Array.isArray(o) && o[2]?.g; if (!g) { out.push(one(o)); continue } let b = out.find((e) => e.tagName === 'OPTGROUP' && e.label === g); if (!b) out.push((b = dress(h('optgroup', { label: g }), groups[g] || {}))); b.append(one(o)) } // 组也能带图
  const s = h('select', { class: cls, 'aria-label': label, 'data-deep': out.some((e) => e.tagName === 'OPTGROUP') ? '' : null, onchange: (e) => { wear(e.target); f(e.target.value) } }, out), wear = (s) => {
    const it = s.selectedOptions[0], x = it?.face ? it : it?.parentNode?.face ? it.parentNode : it /* 第二层里的一项自己没有画面，用上一层的 */, put = (o) => { for (const k in o) s.style.setProperty(k, o[k]) }; s.classList.toggle('faced', !!x?.face); if (!x?.face) return; const H = /\bsm\b/.test(cls) ? 36 : 44
    if (!x.dataset.img) return put({ '--face': x.face, '--cw': `${H}px`, '--fc': x.hue || '#0d0d0d', '--fs': x.hue ? '19px' : '23px', '--fp': `${(H - (x.hue ? 19 : 23)) / 2}px center` })
    const W = Math.round(H * 1.25), i = new Image(); put({ '--face': x.face, '--cw': `${W}px`, '--fc': '#111', '--fs': `${W}px auto`, '--fp': '0 30%' }); i.onload = () => { const r = i.width / i.height; if (W / r < H) put({ '--fs': `auto ${H}px`, '--fp': `${Math.round((W - H * r) / 2)}px 0` }) }; i.src = x.dataset.img /* 横的图按高铺满，露中间 */
  }; wear(s); return s
}
/** 图标画成一张小图，给框里那一格色纸当底用 */
const sign = (n, c = '#0b0b0b') => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="${c}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${ICON[n]}</svg>`)}")`
export const check = (t, on, f) => h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: on, onchange: (e) => f(e.target.checked) }), h('span', {}, t))
/** 每一格的名目配什么图标。括号里的说明不算 */
const SIGN = { 用户名: 'user', 备注: 'pen', 先给多少积分: 'coins', 姓名: 'user', 名字或称呼: 'user', 名称: 'edit', 和其他人的关系: 'chain', 外形特征: 'smile', 造型描述: 'hanger', 特殊情况: 'alert', 武器: 'sword', 大小: 'height', 地点: 'pin', 场次名: 'slate', 画面描述: 'image', 画面里会看到什么: 'image', 空间位置: 'compass', 再补一句: 'edit', '性格怎么演出来？': 'mask', 目标: 'target', 顾虑: 'cloud', 底线和例外: 'shield', 能力与限制: 'bolt', 经历: 'hourglass', 目标平台: 'screen', 口播原稿: 'mic', 初始化码: 'key', 初始密码: 'lock', 密码: 'lock', 新密码: 'lock', 现在的密码: 'lock', 模型服务地址: 'link', 密钥: 'key', 本站公网地址: 'globe', 原因: 'edit', '拍的是什么？': 'camera', 大约几秒: 'clock', 适用范围: 'target', 用户看到的名称: 'eye', 写入镜头的动作描述: 'bolt', 另外可用的音色名: 'wave', 别名: 'quote', 不能同时使用的词: 'split', 每一张都要注意的: 'alert', 自己写整段提示词: 'edit', 用一个词说说是什么片子: 'film' }
const signOf = (label, ic) => { const n = ic || SIGN[String(Array.isArray(label) ? label[0] : label || '').replace(/（.*$/, '').trim()]; return n && ICON[n] ? icon(n, 15) : null }
export const field = (label, val, f, o = {}) => { const id = 'f' + Math.random().toString(36).slice(2, 9); const e = h(o.area ? 'textarea' : 'input', { id, 'data-n': Array.isArray(label) ? label[0] : label, ...(o.area ? { rows: o.rows || 3 } : { type: o.type || 'text' }), value: val ?? '', placeholder: o.ph || '', maxlength: o.max, name: o.name, autocomplete: o.auto || (o.type === 'password' ? 'new-password' : null), required: o.req, autofocus: o.focus, oninput: (x) => f(x.target.value) }); const eye = o.type === 'password' && h('button', { class: 'link', type: 'button', 'aria-pressed': 'false', onclick: () => { const on = e.type === 'password'; e.type = on ? 'text' : 'password'; eye.textContent = on ? '隐藏' : '显示'; eye.setAttribute('aria-pressed', String(on)) } }, '显示'); return h('div', { class: 'fld' }, label && h('label', { class: 'f', for: id }, signOf(label, o.ic), label, o.mic && h('span', { class: 'right', style: 'float:right' }, mic(e))), eye ? h('div', { class: 'secret' }, e, eye) : e, !label && o.mic && h('div', { style: 'margin-top:8px' }, mic(e))) }
/** 空页面：把片子里现成的画面叠成一小摞，再说一句话 */
export const hollow = (t) => h('div', { class: 'hollow' }, G.p ? h('i', { class: 'propic', 'aria-hidden': 'true' }) : fan(), h('p', {}, t))
/** 叠着的三张画面：有自己的片子就放自己的，没有的放随附的 */
export const fan = () => { const d = G.p?.doc, own = [...new Set([...(d?.shots || []).map((s) => s.still), ...(d?.scenes || []).map((s) => s.place?.asset)].filter(Boolean))]; return h('div', { class: 'fan', 'aria-hidden': 'true', 'data-depth': '' }, [...own, 'lib:scene-station', 'lib:still-1', 'lib:scene-dock'].slice(0, 3).map((x) => img(x, '', '', 640))) }
/** 胶片条里的一格：宽度按时长 */
export const frame1 = (s, i, on, f) => h('button', { type: 'button', class: 'fr' + (on ? ' on' : ''), style: `flex-grow:${Math.max(1, (s.end_ms - s.start_ms) / 1000)}`, title: s.title, 'aria-label': `镜头 ${i + 1} ${s.title}`, 'aria-pressed': String(!!on), onclick: act(f) }, ((p) => p && (s.tile ? h('b', { class: 'tile', style: `background-image:url(${thumb(p, 320)})` }) : img(p, '', '', 320)))(s.still || find(G.p.doc.scenes, s.scene_id)?.place.asset), h('span', {}, String(i + 1).padStart(2, '0'), h('i', {}, `${sec(s.end_ms - s.start_ms)}″`)))
export const loading = (t = '正在载入…') => h('div', { class: 'loading ing', role: 'status' }, t)

// ---------- 语音输入 ----------
/** 正在听的那一处，同时只听一处 */
let ear = null
/** 只转文字。没有权限或浏览器不支持时照常打字，内容不受影响。
 *  说着的时候点了别的选项，整页会重画：接着写进新画的同一格，按钮也跟过去。那一格不在了（换了步骤、关了弹窗）就停下，最后说的那几个字还是放进去 */
export function mic(target, label = '说话输入') {
  const b = h('button', { class: 'link', type: 'button', 'data-mic': '', title: label, onclick: async () => {
    if (ear?.b === b) return ear.rec.stop()
    const R = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!R) return modal('这个浏览器不能把说话转成文字', h('div', {}, h('p', {}, '语音转文字由浏览器完成，目前 Chrome、Edge 和 Safari 支持。'), h('p', { class: 'dim' }, '手机上也可以点输入法键盘自带的话筒来说。已经填的内容都在。')))
    if (!localStorage.yy_mic) { if (!(await confirm('用麦克风转成文字', h('div', {}, h('p', {}, '这里只把声音转成文字，不保存录音，也不会用作配音。'), h('p', { class: 'dim' }, `转写由你的浏览器完成，部分浏览器会把声音发给它的厂商处理。${G.p?.doc.level === 'entry' ? '' : '想用自己的原声，请到“台词”里录音。'}`)), '开始转写'))) return; localStorage.yy_mic = 1 }
    if (ear) { const was = ear; was.rec.stop(); await Promise.race([was.over, nap(1500)]); if (ear && ear !== was) return }
    const rec = new R(), film = G.p?.id, me = { rec, b, box: target, at: trace(target) }; me.over = new Promise((ok) => (me.end = ok)); rec.lang = 'zh-CN'; rec.continuous = true; rec.interimResults = false
    me.sync = () => { if (me.box.isConnected) return true; const e = G.p?.id === film && me.at(); if (!e) return false; me.box = e; me.at = trace(e); me.b = [...document.querySelectorAll('[data-mic]')].find((x) => x.box === e) || b; me.b.listen(true); return true }
    const tick = setInterval(() => { if (!me.sync()) { clearInterval(tick); rec.stop() } }, 300), over = () => { if (me.shut) return; me.shut = true; clearInterval(tick); me.b.listen(false); if (ear === me) ear = null; speaking(false); me.end() }
    rec.onresult = (e) => {
      let t = ''; for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) t += e.results[i][0].transcript; if (!t) return
      const on = me.sync(); if (!on && G.p?.id !== film) return toast(`刚才说的“${t.slice(0, 16)}”来晚了，没有放进去。`, true) // 已经去了别的影片：同样编号的那一句是别人的
      me.box.value += t; me.box.dispatchEvent(new Event('input', { bubbles: true })); if (!on) refresh()
    }
    rec.onerror = (e) => toast(e.error === 'not-allowed' || e.error === 'service-not-allowed' ? '没有麦克风权限。可以继续打字，已填的内容都在。' : '没有听清，请再试一次或直接打字。')
    rec.onend = over; ear = me; speaking(true); b.listen(true); try { rec.start() } catch { over() }
  } })
  b.box = target; b.listen = (on) => b.replaceChildren(...(on ? [h('i', { class: 'pulse' }), '停止'] : [icon('mic'), h('span', {}, label)])); b.listen(false); return b
}

// ---------- 上传 ----------
export function pickFile(accept) { return new Promise((ok) => { const i = h('input', { type: 'file', accept }); i.onchange = () => ok(i.files[0] || null); i.oncancel = () => ok(null); i.click() }) }
/** 发文件，边发边报进度 */
const send = (path, file, on) => new Promise((ok, no) => {
  const x = new XMLHttpRequest(); x.open('POST', '/api' + path); x.setRequestHeader('x-yy', '1'); x.upload.onprogress = (e) => e.lengthComputable && on(Math.floor((e.loaded / e.total) * 100))
  x.onload = () => { let v = {}; try { v = JSON.parse(x.responseText) } catch { /* 不是 JSON 就按失败处理 */ } if (x.status < 300) return ok(v); if (x.status === 401) out(); no(Object.assign(new Error(v.error || (x.status === 413 ? '文件太大，请换一个小一点的。' : ODD)), { status: x.status })) }
  x.onerror = () => no(Object.assign(new Error('网络断开了，文件没有传完。请再传一次。'), { net: true })); x.send(file)
})
/** 把文件传进这部影片（p）的素材，边传边报进度。传完人在哪一部，由调它的那边看 */
export async function carry(p, kind, file, name = file.name, more = '') {
  const say = h('span', {}, '正在上传…'), e = h('div', {}, say); $('#toast').append(e)
  try { return await send(`/projects/${p.id}/assets?kind=${kind}&name=${encodeURIComponent(name)}${more}`, file, (n) => (say.textContent = n < 100 ? `正在上传 ${n}%` : '传完了，正在检查文件…')) } finally { e.remove() }
}
export async function upload(kind, file, name = file?.name, more = '') {
  if (!file) return null
  const p = G.p, v = await carry(p, kind, file, name, more)
  if (moved(p, '的文件传好了')) return null
  if (v.meta.warn) toast(v.meta.warn, true); return v }
/** 传着的时候把框关了：传好的留在素材里 */
export const KEPT = '传好了，放在本片的“素材”里。'
export const ACCEPT = { image: 'image/jpeg,image/png,image/webp', audio: 'audio/*', clip: 'video/mp4,video/quicktime,video/webm' }
/** 换图：图库、上传或用模型画。返回素材编号。wanted：画好的时候还要不要；tall：挑的是人，用竖格子，别裁掉头；used：现在用着的几张，标出来 */
export async function pickImage(title, { lib = [], target, note = '', wanted = () => true, tall = false, used = null } = {}) {
  await flush(); const p = G.p
  const on = (id) => !!used?.includes(id), mark = (id) => on(id) && h('i', { class: 'used', title: '正在用' }, icon('check', 18)), grid = `g4${tall ? ' tall3' : ''}${used && easy() ? ' ez' : ''}`, mine = (await get(`/projects/${p.id}/assets`)).filter((a) => a.kind === 'image'); let drawing = null, chose = false; if (G.p?.id !== p.id) return null
  // 上传、用模型画，和现成的图排在一起，各占一格
  const tile = (ic, t, x, f) => h('button', { type: 'button', class: 'pick uptile', onclick: act(f) }, h('i', { 'aria-hidden': 'true' }, icon(ic, 22)), h('b', {}, t), h('small', {}, x))
  const v = await modal(title, (close) => { const ways = [tile('upload', '上传图片', 'JPG、PNG、WebP', async () => { const v = await upload('image', await pickFile(ACCEPT.image)); if (v && !close(v.id)) toast(KEPT) }), target && tile('wand', '用模型画一张', '画好先给你看', () => { drawing = drawImage(target, note, false, '采用这一张', () => !chose && wanted()); return drawing.then((a) => a && close(a)) })]; return h('div', {},
    mine.length > 0 && [G.hd('本片素材', 'folder'), h('div', { class: grid }, ways, mine.map((a) => card({ img: a.id, name: a.name, title: a.name }, on(a.id), () => close(a.id), mark(a.id))))],
    (lib.length > 0 || !mine.length) && [lib.length > 0 && mine.length > 0 && G.hd('图库', 'image'), h('div', { class: grid }, !mine.length && ways, lib.map((o) => card(o, on('lib:' + o.img), () => close('lib:' + o.img), mark('lib:' + o.img))))]) }, [['取消', null]], true)
  // 等图的时候把这个框关了，也不能白画：画好以后点“采用这一张”照样算数。等的时候已经挑了别的，那张画好了只说一声
  chose = !!v; return v || (drawing ? drawing.catch(() => null) : null)
}
export const uuid = () => crypto.randomUUID ? crypto.randomUUID() : [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('')
/** 能用的生图模型；一个都没有时说明怎么办，返回空 */
export async function imageModels() {
  let models = []; try { models = await get('/image-models') } catch (e) { toast(e.message, true) }
  if (models.length) return models; { await modal('还没有可用的生图模型', h('div', {}, h('p', {}, '可以先上传图片，或只用文字分镜。'), G.me.admin ? h('p', { class: 'dim' }, '在 ', h('a', { href: '#/settings' }, '设置'), ' 里接入模型服务，打开生图模型。') : h('p', { class: 'dim' }, ODD))); return null }
}
/** 报价过期了，或者报价以后情况变了：这一次没有下单。把原因说了，照原来选的重新报价 */
export const outdated = (e) => { if (!['quote_expired', 'quote_stale'].includes(e.code)) throw e; toast(e.message, true); return { outdated: true } }
/** 接着重新报价。那个模型就是刚才说的关掉了的，不再说第二遍，从头再挑 */
export const requote = (f) => f().catch((e) => { if (e.code === 'model_gone') return null; throw e })
/** 正盯着的出图任务：同一张不会有两处来报 */
export const following = new Set()
/** 等一张图画完，返回那一格的结果。为什么还在排队，第一次知道的时候说一声 */
export async function drawn(id) { let told = false; following.add(id); try { for (;;) { await nap(2500); let v; try { v = await get('/jobs/' + id) } catch (e) { if (e.net) continue; throw e } const g = v.segments[0]; if (g.status === 'queued' && g.error && !told) { told = true; toast(g.error) } if (['done', 'failed', 'cancelled'].includes(g.status)) return g } } finally { following.delete(id) } }
/** 要画的这一处，现在放着哪张图 */
const picNow = (d, t) => (t.type === 'still' ? find(d.shots, t.shot_id)?.still : t.type === 'scene' && !t.part ? find(d.scenes, t.scene_id)?.place.asset : '') || ''
/** 画图：选模型 → 报价 → 确认 → 等结果。wanted：画好的时候还要不要 */
export async function drawImage(target, note = '', keep = false, yes = '采用这一张', wanted = () => true) {
  const [p, models] = await forPage((async () => { await flush(); return [G.p, await imageModels()] })()); if (!models || G.p?.id !== p.id) return null
  const s = { model: models[0].id, note, no_refs: false }, lens = G.lensField(models, s.model, (v) => (s.model = v), { title: '用哪个模型画' }), price = () => post('/quotes', { kind: 'image', project_id: p.id, target, model: s.model, prompt: s.note, keep_layout: keep, no_refs: s.no_refs }).catch(lens.lost(() => get('/image-models')))
  // 费用这一层叠在上面：嫌贵退回来，写的字、挑的模型都还在
  const sure = async (q) => {
    while (q && G.p?.id === p.id) { const { id } = q, rid = uuid(), j = await modal('确认画这一张', h('div', {}, q.unsure && banner(`上一次：${q.unsure}`, true), G.tix(q.title || '一张图', q.points, '', G.rest(q.balance, q.points, '画'), ['1 张', p.doc.aspect], picNow(p.doc, target)), kv('模型', q.model), q.refs.length > 0 && kv('参考图', G.pile(q.refs))), [['取消', null], ['确认生成', () => post('/jobs', { quote_id: id, request_id: rid, confirmed: true }).catch(outdated), 'p']]); if (!j?.outdated) return j || false; q = await requote(price) }
    return false
  }
  const now = picNow(p.doc, target), j = await modal(now ? '重画这一张' : '画一张图', h('div', { class: now ? 'shotbox' : 'shotbox one' }, now && h('div', { class: 'see' }, h('div', { class: 'media' }, img(now), h('span', { class: 'tag' }, '现在这张'))), h('div', { class: 'put' }, field(now ? '想改成什么样' : '想要的画面', s.note, (v) => (s.note = v), { area: 1, rows: now ? 3 : 2, ph: `例如：${{ scene: '天再暗一点，窗里亮一盏灯', look: '换成藏蓝色，不要帽子', style: '颜色再浓一点，像老电影' }[target.type] || '先愣住，再笑'}` }), h('label', { class: 'f' }, '生图模型'), lens, check('只用文字生成，不发送参考图', false, (v) => (s.no_refs = v)), now && h('p', { class: 'dim small', style: 'margin-top:14px' }, '画好以后先给你看，点了采用才会换掉。'))), [['取消', null], ['查看费用', async () => sure(await price()), 'p']], !!now, false, () => s.note.trim() !== note.trim())
  if (!j?.id) return null
  toast('已提交，画好后会显示在这里。'); const g = await drawn(j.id)
  if (g.status !== 'done') { toast(`${G.p?.id === p.id ? '' : `《${p.doc.title}》`}${g.error || '没有画成，积分已退回。'}`, true); return null }
  await lull(); if (moved(p, '要的图画好了')) return null
  if (!wanted()) { toast('刚才要的那张图也画好了，放在“素材”里。'); return null }
  const all = [g.asset, ...(g.takes || [])].filter(Boolean); return all.length > 1 ? modal(`画好了 ${all.length} 张，点一张采用`, (close) => h('div', {}, h('div', { class: 'g2 some' }, all.map((x, i) => h('button', { type: 'button', class: 'pick', 'aria-label': `采用第 ${i + 1} 张`, onclick: () => close(x) }, h('div', { class: 'media' }, img(x))))), h('p', { class: 'dim small', style: 'margin-top:14px' }, '没选的留在本片素材里，以后还能用。')), [['先不用', null]], true, true) : modal('画好了', h('div', { class: 'media' }, img(g.asset)), [['先不用', null], [yes, g.asset, 'p']], false, true)
}
/** 说不准扣没扣积分的，要去模型服务后台对。成员进不去那里，得请管理员 */
export const ASK = () => (G.me?.admin ? '请先到模型服务后台核对' : '请先联系客服核对')
