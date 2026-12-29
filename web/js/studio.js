// 工作室页面：功能来自 IV Studio，外框、导航和地址由主站管。页面放在一个常驻的框里，切来切去不丢正在填的内容。
import { h, $, out, icon } from './core.js'
import { GEL, prop } from './art.js'
export const NAV = [['projects', '项目'], ['create', '镜头'], ['edits', '剪辑'], ['characters', '角色'], ['audio', '声音'], ['workflows', '工具'], ['media', '素材库']]
// 一个需求一个入口：相近的页面放在同一栏的分页里。带 # 的是主站自己的页面
const SUB = {
  create: [['create', '新建镜头'], ['library', '全部镜头']],
  audio: [['audio', '总览'], ['voices', '音色'], ['lines', '台词'], ['music', '音乐'], ['sounds', '音效']],
  settings: [['#/settings', '模型服务与账号'], ['settings', '工作室'], ['space', '存储空间']],
}
const UP = { shot: 'create', library: 'create', project: 'projects', edit: 'edits', character: 'characters', voices: 'audio', lines: 'audio', music: 'audio', sounds: 'audio', space: 'settings' }
/** 每一页的图标和颜色，和 engine/embed/look.css 里写的是同一套 */
const LOOK = { '': ['compass', 'sand'], projects: ['film', 'orange'], create: ['lens', 'blue'], library: ['frames', 'teal'], edits: ['scissors', 'violet'], characters: ['user', 'red'], audio: ['faders', 'green'], voices: ['mic', 'amber'], lines: ['quote', 'rose'], music: ['music', 'violet'], sounds: ['wave', 'teal'], workflows: ['wand', 'amber'], media: ['folder', 'sand'], settings: ['gear', 'blue'], space: ['layers', 'teal'], '#/settings': ['lens', 'blue'], points: ['coins', 'amber'], bin: ['trash', 'sand'], desk: ['chart', 'red'] }
export const tint = (k) => ({ style: `--c:${GEL[(LOOK[k] || LOOK[''])[1]]}` }), mark = (k, s = 16) => icon((LOOK[k] || LOOK[''])[0], s)
const PAGES = new Set([...NAV.map((x) => x[0]), ...Object.values(SUB).flat().map((x) => x[0]), 'home', 'space'])
const TOOLS = ['videofix', 'keyframes', 'sequences', 'sequence', 'animalcam', 'rebuild', 'sizzle', 'framerepair', 'anime', 'shinobi', 'shinobi-film', 'reel', 'musicvideo']
const tab = (p) => UP[p] || (TOOLS.includes(p) ? 'workflows' : p)
const name = (p) => p === 'home' ? '助手' : p === 'settings' ? '设置' : [...NAV, ...Object.values(SUB).flat()].find((x) => x[0] === p)?.[1] || name(tab(p) === p ? 'projects' : tab(p))
/** 主导航。at 是当前页；'' 表示首页 */
export const bar = (at) => h('nav', { class: 'site', 'aria-label': '主导航' }, [['', '首页'], ...NAV].map(([k, n]) => h('a', { href: k ? `#/studio/${k}` : '#/', ...tint(k), 'aria-current': (at === '' ? '' : tab(at)) === k ? 'page' : null }, mark(k), n)))
/** 同一栏里的分页 */
export const subs = (page) => { const t = page[0] === '#' ? 'settings' : tab(page), on = ({ shot: 'library' })[page] || page; return SUB[t] && h('nav', { class: 'subs', 'aria-label': name(t) }, SUB[t].map(([k, n]) => h('a', { href: k[0] === '#' ? k : `#/studio/${k}`, ...tint(k), 'aria-current': k === on ? 'page' : null }, mark(k, 15), n))) }
/** 直接调用工作室的功能 */
export async function ipc(channel, ...args) { const r = await fetch('/studio/ipc', { method: 'POST', headers: { 'content-type': 'application/json', 'x-yy': '1' }, body: JSON.stringify({ client: 'main', channel, args }) }), v = await r.json().catch(() => ({})); if (r.status === 401) out(); if (!v.ok) throw new Error(v.error || '工作室没有回应。'); return v.value }
/** 工作室里的图片、视频在主站上的地址 */
export const file = (p) => (p ? `/studio/proto/ivfile/local/?p=${encodeURIComponent(p)}` : '')
export const media = (u) => (u || '').replace(/^https?:\/\/[^/]+\/view\?/, '/studio/proto/ivmedia/view/?').replace(/^ivmedia:\/\//, '/studio/proto/ivmedia/').replace(/^ivfile:\/\//, '/studio/proto/ivfile/')
/** 在当前页面旁边打开或收起助手 */
export async function chat() { await ready(); frame.contentWindow.__yyOpen({ page: 'chat', flip: true }) }
/** 顶栏的“助手”按钮：助手在等人回答时带一个点 */
let talk = null
function drawAsks() { if (!talk) return; const on = !!frame?.contentWindow?.__yyAsks; talk.classList.toggle('asks', on); talk.title = on ? '助手在等你回答' : ''; talk.setAttribute('aria-label', on ? '助手，在等你回答' : '助手') }
/** 打开“全部功能”的快捷键 */
export const allKey = (e) => (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k'
export const talkBtn = (b) => { talk = b; drawAsks(); return b }
/** 无痕模式是工作室里的开关：人在别的页面时先带过去再开 */
export async function incognito() { if (!location.hash.startsWith('#/studio')) location.hash = '#/studio/home'; await ready(); frame.contentWindow.__yyIncognito?.() }
/** 打开一页并交给它一句话：{idea} 写成镜头，{text} 交给助手 */
let gift = null
export function give(page, what) { gift = what; const to = `#/studio/${page}`; if (location.hash === to) dispatchEvent(new HashChangeEvent('hashchange')); else location.hash = to }
let box = null, frame = null, now = null, off = 0, asked = 0, label = null
const inside = () => frame?.contentWindow?.__yyOpen
const same = (a, b) => a && b && a.page === b.page && (a.id || null) === (b.id || null)
const hash = (t) => `#/studio/${t.page}${t.id ? '/' + encodeURIComponent(t.id) : ''}`
/** 页面在框里自己换了，地址和导航跟着走 */
function moved(e) {
  now = { page: e.detail.page, id: e.detail.id }
  // 框刚打开时报的是它自己的起始页，不算用户换了页
  if (e.detail.first) return
  // 主站刚让它打开的那一页，或者发现内容已经不在、退回了列表
  const led = e.detail.follow, swap = led ? led === 'swap' : Date.now() - asked < 5000 || e.detail.swap; asked = 0
  if (!location.hash.startsWith('#/studio') || location.hash === hash(now)) return
  // 主站刚打开的那一页自己换了地址（编号不认识、只是个入口）：替掉原地址，后退键才不会在两页之间打转
  // 助手带着走的，导航和分页也要跟着换，所以再报一次“地址变了”
  if (swap) { history.replaceState(null, '', hash(now)); title(now.page, now.id); if (led) dispatchEvent(new HashChangeEvent('hashchange')) } else location.hash = hash(now)
}
const title = (page, id) => { document.title = `${label && label.page === page && label.id === (id || null) ? label.name : name(page)} · 一语成影` }
/** 打开的那部片子、那个镜头叫什么：写进标签页标题 */
/** 认的是地址栏里那一页，不靠“框里现在在哪页”的记录：框里的页面可能先报了名字，主站后来才开始听 */
function named(e) {
  label = { ...e.detail, id: e.detail.id || null }; const at = /^#\/studio\/([^/?]+)(?:\/([^?]+))?/.exec(location.hash); if (!at) return
  const id = at[2] ? decodeURIComponent(at[2]) : null; if (label.id ? label.id === id : label.page === at[1]) { label.page = at[1]; title(at[1], id) }
}
/** 等工作室打开：一样道具、一句话；过了十来秒还没好，给一个重新打开的按钮 */
function waitRoom() {
  const slow = h('div', { class: 'slow', hidden: true }, h('p', {}, '比平常慢。工作室可能正在启动，再等一会儿；一直不动就重新打开。'), h('button', { type: 'button', class: 'btn s', onclick: () => location.reload() }, '重新打开')), e = h('div', { class: 'loading' }, h('i', { class: 'propic', 'aria-hidden': 'true', style: `--pic:url(${prop('dolly')})` }), h('b', {}, '正在打开工作室'), slow)
  return e
}
const put = (to) => { asked = Date.now(); frame.contentWindow.__yyOpen(to) }
function build() {
  frame = h('iframe', { title: '工作室', src: '/studio/?in=1', allow: 'fullscreen; microphone; clipboard-write; autoplay' }); box = h('div', { class: 'studio', hidden: true }, waitRoom(), frame); document.body.append(box)
  frame.onload = () => { const w = frame.contentWindow; let up = false; try { up = !!w.document } catch {} if (!up) return; w.addEventListener('yy:page', moved); w.addEventListener('yy:name', named); w.addEventListener('yy:tray', drawTray); drawTray(); w.addEventListener('yy:asks', drawAsks); w.addEventListener('iv:agent-done', (e) => { if (!e.detail?.look) dispatchEvent(new CustomEvent('yy:did', { detail: e.detail?.tool })) }); drawAsks(); if (w.__yyPage) moved({ detail: { ...w.__yyPage, first: true } }); if (w.__yyName) named({ detail: w.__yyName }); w.addEventListener('keydown', (e) => { if (allKey(e) && now?.page !== 'edit') { e.preventDefault(); dispatchEvent(new Event('yy:all')) } }) /* 剪辑台里 Ctrl+K 是切开片段 */ }
}
export function hide() { if (box) box.hidden = true; clearTimeout(off) }
export function drop() { box?.remove(); box = frame = now = null }
/** 顶栏里的任务状态：几个在生成、几个等你确认。点开的列表在工作室页面里，从右上角展开 */
let pill = null
function drawTray() {
  const t = frame?.contentWindow?.__yyTray; if (!pill) return
  pill.hidden = !t?.label; if (!t?.label) return
  const [first, ...more] = t.label.split(' · '); pill.className = `btn s tray${t.busy ? ' busy' : ''}`; pill.setAttribute('aria-expanded', String(!!t.open)); pill.setAttribute('aria-label', `任务：${t.label.replaceAll(' · ', '，')}`)
  pill.replaceChildren(h('i', { 'aria-hidden': 'true' }), h('span', {}, first), more.length ? h('span', { class: 'more' }, ` · ${more.join(' · ')}`) : '')
}
// 点了顶栏之后焦点在主站这边：Esc、点顶栏其他地方，也要能收起列表
const shut = (e) => { const t = frame?.contentWindow?.__yyTray; if (t?.open && (e.key === 'Escape' || (e.type === 'pointerdown' && !pill?.contains(e.target)))) t.toggle() }
addEventListener('keydown', shut); addEventListener('pointerdown', shut)
export const tray = () => { pill = h('button', { type: 'button', class: 'btn s tray', hidden: true, onclick: () => frame?.contentWindow?.__yyTray?.toggle() }); drawTray(); return pill }
export const knows = (page) => page === 'chat' || PAGES.has(page) || TOOLS.includes(page) || !!UP[page]
export async function open(shell, page, id) {
  const g = gift; gift = null
  if (page === 'chat') { await show(shell, 'home'); history.replaceState(null, '', hash({ page: 'home' })); if (g?.text) { await ready(); frame.contentWindow.__yyOpen({ page: 'chat', ...g }) } return }
  if (g?.idea) { await show(shell, page); await ready(); return void frame.contentWindow.__yyOpen({ page, ...g }) }
  await show(shell, page, id)
}
const ready = async () => { for (let i = 0; i < 300 && !inside(); i++) await new Promise((r) => setTimeout(r, 100)); if (!inside()) throw new Error('工作室没有打开，请刷新页面再试。') }
async function show(shell, page, id) {
  shell(page, subs(page))
  if (!box) build()
  if (box.hidden) { box.hidden = false; frame.contentWindow?.dispatchEvent(new Event('yy:show')) } const top = $('header.top'), lay = () => { const s = $('.subs'); box.style.top = `${(s || $('nav.site') || top).getBoundingClientRect().bottom > top.getBoundingClientRect().bottom ? (s || $('nav.site')).getBoundingClientRect().bottom : top.getBoundingClientRect().bottom}px` }
  $('nav.site [aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' }); lay(); onresize = () => { if (!box?.hidden && $('header.top')) lay() }
  title(page, id)
  const want = { page, id: id || null }; if (same(now, want)) return
  const slow = box.querySelector('.slow'), late = setTimeout(() => (slow.hidden = false), 12000)
  box.classList.add('wait'); try { await ready() } finally { clearTimeout(late); slow.hidden = true; box?.classList.remove('wait') }
  // 具体的镜头、项目要有编号才打得开；没有就回到它所在的列表
  if (['shot', 'project', 'edit', 'character', 'shinobi-film'].includes(page) && !id) { page = { shot: 'library', project: 'projects', edit: 'edits', character: 'characters' }[page] || 'workflows'; history.replaceState(null, '', hash({ page })) }
  if (location.hash.startsWith('#/studio') && !same(now, { page, id: id || null })) put({ page, ...(id ? { id } : {}) })
}
