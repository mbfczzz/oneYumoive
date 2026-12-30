// 助手：停在页面右侧的一栏对话，宽屏上默认开着，收起来折成右边一条窄边，点一下又展开。它能做的就是这个人自己在网站上做影片能做的事；做到哪部影片，旁边的页面就跟到哪
import { G, $, h, api, get, post, toast, act, icon, ib, confirm, dirty, pull, out, when, ODD } from './core.js'
import { GEL, ava, prop } from './art.js'

/** 它的样子：导演椅上搁着喇叭 */
const LOGO = () => h('span', { class: 'm-av', 'aria-hidden': 'true', style: `background-image:url(${prop('chair')})` })
/** 做的是哪一类事：各有各的图标和颜色 */
const DID = [[/导出|分享|播放|成片/, 'screen', 'amber'], [/配音|音色|录音/, 'mic', 'green'], [/声音|音乐|配乐|音效/, 'music', 'green'], [/台词|旁白|字幕/, 'quote', 'green'], [/剪|片段/, 'scissors', 'violet'], [/角色|演员|人物|成员|用户|名字|密码/, 'user', 'red'], [/生成|拍|视频|提交/, 'lens', 'blue'], [/图|画/, 'image', 'teal'], [/镜头|分镜|分场/, 'frames', 'teal'], [/积分|余额|价/, 'coins', 'amber'], [/时长|片长|秒/, 'timer', 'orange'], [/删|清空|回收站/, 'trash', 'red'], [/故事|剧本|结局|标题|写/, 'pen', 'amber'], [/看|查|读|打开|列/, 'eye', 'sand']]
const did = (t) => DID.find(([re]) => re.test(t)) || [0, 'check', 'sand'], chip = (ic, c, s = 15) => h('i', { class: 'm-ic', style: `--c:${GEL[c]}`, 'aria-hidden': 'true' }, icon(ic, s)), stepIc = (s, n) => (s.error ? chip('alert', 'orange', n) : ((d) => chip(d[1], d[2], n))(did(s.label)))
let el = null, body = null, input = null, line = null, chat = null, info = null, busy = false, files = [], view = 'chat', nodes = [], hooks = {}, stale = false, changed = false, from = ''
// 这一轮是不是从这个标签页发出去的：只有它跟着走，别的标签页不动
let rev = 0, mine = false, led = false, going = ''
/** 收着的时候它又说了话，还没看 */
let unread = false
const FOLLOW = 'yy_mate_follow', OPEN = 'yy_mate_open'
const follows = () => localStorage.getItem(FOLLOW) !== '0'
const narrow = () => matchMedia('(max-width:860px)').matches
/** 宽屏上默认开着，收起过就记着，下次来还是那条窄边；窄一些的屏幕上它会盖住页面，收起就是关掉，只接着这一次打开过的 */
const wide = () => matchMedia('(min-width:1000px)').matches, wants = () => (wide() ? localStorage.getItem(OPEN) !== '0' : !!sessionStorage[OPEN])
const asking = () => !!chat?.busy && chat.entries.some((e) => e.kind === 'ask' && !e.answer)
/** 登录的人都有这一栏。管理员另有工作室里那个助手，管用户、积分、模型服务和工作室里的事 */
export const on = () => !!G.me
export const opened = () => !!el && !el.hidden && !el.classList.contains('fold')

// ---------- 按钮：顶栏、制作页左栏、手机顶栏各一个，状态一起变 ----------
const dress = (b) => { b.setAttribute('aria-expanded', String(opened())); const off = !opened(), a = asking() && off, n = unread && off && !a; b.toggleAttribute('data-asks', a); b.toggleAttribute('data-new', n); b.classList.toggle('busy', !!chat?.busy && off); b.setAttribute('aria-label', a ? '助手，在等你回答' : n ? '助手，有新回复' : '助手'); return b }
export const button = (small) => on() && dress(h('button', { class: `btn s mate-btn${small ? ' ib' : ''}`, type: 'button', title: small ? '助手' : null, onclick: () => toggle() }, icon('chat', 16), !small && '助手'))
const mark = () => {
  document.querySelectorAll('.mate-btn').forEach(dress); const t = el?.querySelector('.m-tab'); if (!t) return
  const [st, say] = asking() ? ['ask', '等你点头'] : chat?.busy ? ['run', '正在做'] : unread ? ['new', '有新回复'] : info?.off || (info && !info.ready) ? ['off', info.off ? '正在启动' : '还没接通'] : ['ok', '']
  t.dataset.st = st; t.querySelector('small').textContent = say; t.setAttribute('aria-label', `展开助手${say ? `，${say}` : ''}`)
}
/** 手机上它占满整屏，后面的页面这时不该被点到、被键盘走到 */
const veil = () => { const a = $('#app'); if (a) a.inert = opened() && narrow() }
/** 开着、折成窄边、关掉：宽屏上不会真的关掉，页面照着它现在多宽让位（mated、mfold） */
function shape(want) { const w = wide(), r = document.documentElement.classList; el.hidden = !want && !w; el.classList.toggle('fold', !want && w); r.toggle('mated', want); r.toggle('mfold', !want && w) }
export function toggle(want = !opened(), back, quiet) {
  if (!el) build()
  // 手机上开着时占一格历史：按返回键是收起它，不是离开这一页
  if (narrow()) { if (want && !opened() && !history.state?.mate) { from = location.hash; history.pushState({ mate: 1 }, '') } else if (!want && !back && history.state?.mate && from === location.hash) history.back() }
  shape(want); if (want) unread = false; if (wide()) want ? localStorage.removeItem(OPEN) : localStorage.setItem(OPEN, '0'); else want ? (sessionStorage[OPEN] = 1) : sessionStorage.removeItem(OPEN); mark(); veil(); dispatchEvent(new Event('resize')); $('.work.scene main>.grid .on')?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
  // 自己开着的（一进来就在）不抢光标：人可能正要在页面上打字
  if (want) { load(); if (!quiet && matchMedia('(hover:hover)').matches) input.focus() } else if (!quiet) (wide() ? el.querySelector('.m-tab') : [...document.querySelectorAll('.mate-btn')].find((b) => b.offsetParent))?.focus({ preventScroll: true })
}
/** 登录后：宽屏上直接开在右边（收起过的除外）；关着但还在干活，按钮上要看得出来 */
export async function wake(h) { hooks = h; if (!on() || info) return; info = { ready: true, chats: [] }; try { take(await get('/assistant')); if (chat?.busy) listen() } catch { info = null }
  // 助手用不了的时候（没接文本模型、引擎没起来）不自己开着占地方；点按钮还是能打开，里面写着原因
  if (info?.ready && !info.off && !opened()) { if (wants()) toggle(true, false, true); else if (wide()) toggle(false, false, true) } }
/** 退出登录或换了人：一点不留 */
export function drop() { line?.close(); line = null; clearTimeout(again); el?.remove(); el = body = input = chat = info = null; files = []; nodes = []; busy = mine = led = unread = false; rev = 0; stale = changed = false; document.documentElement.classList.remove('mated', 'mfold'); veil() }
// 被登出时留着没发的话，本人回来还在；主动退出时由 logout 清掉
addEventListener('popstate', () => { if (opened() && narrow() && !history.state?.mate) toggle(false, true) })
// 窗口变窄了，窄边收掉；又变宽了，它再出来
addEventListener('resize', () => { if (el && !opened()) shape(false); veil() })
// 不宽不窄的屏幕上它浮在页面上，点旁边就收起
addEventListener('pointerdown', (e) => { if (opened() && matchMedia('(min-width:861px) and (max-width:999px)').matches && !e.target.closest('.mate,dialog,#toast,.mate-btn,yy-pop')) toggle(false) })
/** 打开它，把这句话放进输入框；发不发由他 */
export function ask(text) { toggle(true); if (text && !input.value.trim()) { input.value = text; grow() } input.focus() }
/** 首页那句话直接交给它 */
export async function give(text) { toggle(true); await load(); if (chat?.entries.length && !chat.busy) await call('new'); text ? await send(text) : input.focus() }

// ---------- 和服务器说话 ----------
const call = async (what, b = {}) => { const v = await post(`/assistant/${what}`, b); if (v?.entries) got(v, v.rev); return v }
/** 点一下的回应和推送是两条路，谁先到不一定：只认更新的那份 */
function got(c, n) { if (n && n < rev) return draw(); rev = n || rev; chat = c; draw() }
function take(v) { info = v; got(v.chat, v.rev) }
let again = 0, soon = 0
/** 还没启动好、或一时连不上：说明白，并且自己再试 */
async function load() { clearTimeout(soon); listen(); try { take(await get('/assistant')) } catch (e) { if (e.status === 401 || !el) return; info = { chats: [], ...info, ready: false, off: true }; draw() } if (info?.off) soon = setTimeout(() => { if (opened() && on()) load() }, 4000) }
function listen() {
  if (line) return
  line = new EventSource('/api/assistant/events'); let first = true
  line.onmessage = (e) => {
    const m = JSON.parse(e.data)
    // 断线又接上：中间漏掉的一次取回来
    if (m.type === 'hello') { if (!first) get('/assistant').then(take, () => {}); first = false } else if (m.type === 'chat') got(m.chat, m.rev); else if (m.type === 'act') step(m); else if (m.type === 'show') shown(m.to); else if (m.type === 'end') { if (!opened()) unread = true; mark(); mine = led = false; if (stale || changed) refresh(); changed = false }
  }
  line.onerror = () => { if (line?.readyState === EventSource.CLOSED) { line = null; clearTimeout(again); again = setTimeout(() => { if (on() && el) load() }, 4000) } }
}

// ---------- 旁边的页面 ----------
const typing = () => { const a = document.activeElement; return !!$('dialog[open]') || (!!a && !a.closest('.mate') && /INPUT|TEXTAREA|SELECT|YY-POP/.test(a.tagName) && !['checkbox', 'radio', 'button'].includes(a.type)) }
const STEP = { answer_movie_question: 'story', start_movie: 'story', read_script_into_movie: 'paste', decide_movie_items: 'paste', plan_movie_shots: 'shots', split_movie_shots: 'shots', draw_movie_pictures: 'shots', write_movie_prompts: 'prompts', set_movie_actor: 'people', set_novice_pictures: 'make', make_movie_video: 'progress', cancel_movie_job: 'progress', choose_movie_take: 'progress', dub_movie_lines: 'lines', make_movie_sound: 'sound', movie_rough_cut: 'cut', export_movie: 'export', retry_movie_export: 'export', share_movie: 'export', unshare_movie: 'export' }
const PART = { video_type: 'type', medium: 'medium', style_id: 'style', aspect: 'length', duration_ms: 'length', form: 'story', story: 'ending', actors: 'people', scenes: 'scenes', shots: 'shots', lines: 'lines', timeline: 'cut', audio: 'sound', prompts: 'prompts', ask: 'make', words: 'make', talk: 'make' }
const SPOT = { delete_movie: '#/', restore_movie: '#/bin', purge_movie: '#/bin', empty_movie_bin: '#/bin', rename_me: '#/settings', change_my_password: '#/settings', my_points_history: '#/points' }
const film = () => /^#\/p\/([^/?]+)(?:\/([^/?]+))?/.exec(location.hash)
function go(to) { if (location.hash === to || typing() || dirty()) return; going = to; to_(to) }
/** 手机上换掉当前这一格，返回键仍然是收起助手 */
const to_ = (to) => { if (!(narrow() && opened())) return void (location.hash = to); history.replaceState(history.state, '', to); dispatchEvent(new HashChangeEvent('hashchange')) }
function step({ phase, action, movie, part, reads }) {
  if (phase === 'done' && action === 'change_my_password') return void setTimeout(out, 1200)
  if (mine && led && follows()) {
    if (SPOT[action] && phase === (SPOT[action] === '#/settings' || reads ? 'start' : 'done')) go(SPOT[action])
    else if (movie && !reads && !SPOT[action] && phase !== 'fail') { const at = action === 'change_movie' ? PART[part] : STEP[action], now = film(); if (at ? !(now?.[1] === movie && now[2] === at) : now?.[1] !== movie) { if (phase === 'done' || action !== 'copy_movie') go(`#/p/${movie}${at ? `/${at}` : ''}`) } }
  }
  if (phase === 'done' && !reads) { changed = true; refresh(action) }
}
let fresh = 0
/** 做完一步，正看着的这一页跟着更新；人正在填东西就不动，等这一轮结束再补 */
function refresh(action) { clearTimeout(fresh); fresh = setTimeout(async () => { dispatchEvent(new CustomEvent('yy:did', { detail: action })); stale = typing() || dirty(); if (stale) return; const now = film(); if (now && G.p?.id === now[1]) await pull(); hooks.render?.() }, 250) }
addEventListener('focusout', () => setTimeout(() => { if (stale && el && !typing()) refresh() }, 300))
function shown(to) { if (!mine) return; if (to === 'logout') return hooks.logout?.(); if (/^#\/(p\/|points$|bin$|settings$|$)/.test(to)) { going = to; to_(to); if (narrow()) toggle(false) } }
// 人自己换了页：这一轮不再带着走
addEventListener('hashchange', () => { if (location.hash === going) going = ''; else led = false; hint() })
// 还没说过话的时候，建议跟着眼前这一页换：首页、影片、新手版的影片各是一套
const hint = () => { if (el && view === 'chat' && !chat?.entries?.length) draw() }
addEventListener('yy:film', () => hint())

// ---------- 对话 ----------
const words = (t) => t.split(/(\*\*[^*\n]+\*\*)/).map((x) => (/^\*\*[^*]+\*\*$/.test(x) ? h('strong', {}, x.slice(2, -2)) : x.replace(/`([^`\n]+)`/g, '$1').replace(/\[([^\]\n]+)\]\([^)\n]*\)/g, '$1')))
const prose = (t) => h('div', { class: 'm-text' }, String(t).split('\n').map((l) => { const b = /^\s*(?:[-*•]|(\d+)[.、)])\s+(.*)$/.exec(l), t = l.replace(/^#{1,6}\s+/, ''); return b ? h('div', { class: 'm-li' }, h('span', {}, b[1] ? `${b[1]}.` : '·'), h('span', {}, words(b[2]))) : t.trim() ? h('p', {}, words(t)) : null }))
function steps(list) {
  if (list.length === 1) { const [s] = list; return h('div', { class: `m-steps one${s.error ? ' bad' : ''}` }, stepIc(s), h('span', {}, s.label, s.error && h('small', {}, s.error))) }
  const bad = list.some((s) => s.error), said = list.length > 3 ? `${list.slice(0, 2).map((s) => s.label).join('，')}，还有 ${list.length - 2} 步` : list.map((s) => s.label).join('，')
  return h('details', { class: `m-steps${bad ? ' bad' : ''}`, open: bad }, h('summary', {}, h('span', { class: 'm-run', 'aria-hidden': 'true' }, list.slice(0, 5).map((s) => stepIc(s))), h('span', {}, said)), h('ul', {}, list.map((s) => h('li', { class: s.error ? 'bad' : '' }, stepIc(s, 13), h('span', {}, s.label, s.error && h('small', {}, s.error))))))
}
function askCard(e) {
  const v = {}, rows = Object.entries(e.args || {}).filter(([, x]) => x != null && x !== '' && typeof x !== 'object').slice(0, 6), top = [h('small', {}, icon('hand', 15), '需要你点头'), h('b', {}, e.label), h('p', {}, e.why), rows.length > 0 && h('dl', {}, rows.map(([k, x]) => h('div', {}, h('dt', {}, k), h('dd', {}, String(x)))))]
  if (e.answer) return h('div', { class: 'm-card done' }, top.slice(1), h('p', { class: 'm-was' }, { allow: '已允许', deny: '没有允许', moot: '没有回答，已作废' }[e.answer]))
  const yes = h('button', { class: 'btn p', disabled: !!e.fields?.some((f) => !f.optional) }, e.fields ? '确定' : '允许')
  const reply = (allow) => act(async (ev) => { ev?.preventDefault?.(); await call('answer', { id: e.id, allow, ...(allow && e.fields ? { values: v } : {}) }); if (!narrow()) input?.focus() })
  return h('form', { class: 'm-card', autocomplete: 'off', role: 'group', 'aria-label': e.label, onsubmit: reply(true) }, top,
    e.fields?.map((f) => h('label', {}, h('span', {}, f.label), h('input', { type: f.open ? 'text' : 'password', autocomplete: f.open ? 'off' : 'new-password', oninput: (x) => { v[f.name] = x.target.value; yes.disabled = !e.fields.every((g) => g.optional || v[g.name]) } }))), e.fields?.some((f) => !f.open) && h('p', { class: 'm-safe' }, icon('lock', 13), '只交给服务器，助手看不到，也不会留在对话里。'),
    h('div', { class: 'm-acts' }, yes, h('button', { class: 'btn', type: 'button', onclick: reply(false) }, e.fields ? '取消' : '不允许')))
}
function choice(e, answer, idle) {
  const open = !answer, on = new Set(answer ? answer.picked || [answer.text.trim()] : []), go = h('button', { class: 'btn p', type: 'button', disabled: true, onclick: () => send(e.options.map((o) => o.label).filter((l) => on.has(l))) }, '先选几项')
  return h('div', { class: `m-choice${open ? '' : ' done'}`, role: 'group', 'aria-label': e.question }, h('p', {}, e.question), e.options.map((o, n) => h('button', { type: 'button', style: `--c:${GEL[['amber', 'blue', 'rose', 'green', 'violet', 'orange'][n % 6]]}`, class: on.has(o.label) ? 'on' : '', disabled: !open || !idle, 'aria-pressed': e.several || !open ? String(on.has(o.label)) : null, onclick: (x) => { if (!e.several) return send([o.label]); const b = x.currentTarget, y = !on.has(o.label); y ? on.add(o.label) : on.delete(o.label); b.classList.toggle('on', y); b.setAttribute('aria-pressed', String(y)); go.disabled = !on.size; go.textContent = on.size ? `就选这 ${on.size} 项` : '先选几项' } }, h('i', { 'aria-hidden': 'true' }, String.fromCharCode(65 + n)), h('b', {}, o.label), o.note && h('span', {}, o.note))), open && e.several && go, open && h('small', {}, '都不合适，就在下面直接打字。'))
}
/** 在手机上让助手拍的那一条（job）：打开它的成片页，那里看得到进度，也放得了 */
const toFilm = (f) => act(async () => { const j = await get(f.url.replace(/^\/api/, '')); location.hash = `#/p/${j.project}/film` })
const made = (e) => h('div', { class: 'm-made' }, e.files.filter((f) => /^\/(?!\/)/.test(f.url || '')).map((f) => (f.kind === 'sound' ? h('audio', { controls: true, preload: 'none', src: f.url }) : f.kind === 'job' ? h('a', { href: '#', role: 'button', onclick: (x) => { x.preventDefault(); return toFilm(f)(x) } }, chip('film', 'blue', 16), h('span', {}, f.name), h('em', {}, '去看')) : h('a', { href: f.url, ...(f.kind === 'link' ? { target: '_blank', rel: 'noreferrer' } : { download: f.name }) }, chip(f.kind === 'link' ? 'globe' : /\.(mp4|mov|webm)$/i.test(f.name || '') ? 'film' : /\.(png|jpe?g|webp)$/i.test(f.name || '') ? 'image' : 'down', f.kind === 'link' ? 'blue' : 'amber', 16), h('span', {}, f.kind === 'link' ? new URL(f.url, location.href).href : f.name), h('em', {}, f.kind === 'link' ? '打开' : '下载')))))
const one = (e, answer, idle) => e.kind === 'you' ? h('div', { class: 'm-you' }, e.files?.length > 0 && h('div', { class: 'm-files' }, e.files.map((f) => h('span', {}, f.name))), e.text) : e.kind === 'agent' ? prose(e.text) : e.kind === 'steps' ? steps(e.items) : e.kind === 'ask' ? askCard(e) : e.kind === 'choice' ? choice(e, answer, idle) : e.kind === 'made' ? made(e) : e.kind === 'problem' ? h('p', { class: 'm-bad', role: 'alert' }, icon('alert', 14), h('span', {}, e.text)) : null
/** 连着的几步并成一行；正等着点头、或者没让做的那一步不算做过，卡片上已经写明 */
function fold(entries) { const l = []; for (const [i, e] of entries.entries()) { if (e.kind !== 'step') { l.push(e); continue } const next = entries[i + 1]; if (next?.kind === 'ask' && next.answer !== 'allow') continue; const last = l.at(-1); last?.kind === 'steps' ? last.items.push(e) : l.push({ kind: 'steps', items: [e] }) } return l }
const IDEAS = { film: [['target', 'red', '看看这部片子还缺什么'], ['image', 'teal', '给没有画面的镜头都画上图'], ['curve', 'orange', '把结尾改得更有余味'], ['screen', 'amber', '导出成片']], entry: [['pen', 'amber', '帮我把故事写得更有画面感'], ['palette', 'rose', '帮我挑一个合适的风格'], ['quote', 'orange', '帮我写两句台词'], ['ticket', 'teal', '拍这一条要多少积分']], '': [['slate', 'green', '拍一条 30 秒的咖啡店短片'], ['reel', 'orange', '接着做我上次那部影片'], ['copy', 'violet', '把上一部影片另存一份竖屏版'], ['coins', 'amber', '我还有多少积分']] }
const blank = () => h('div', { class: 'm-blank' }, LOGO(), h('h3', {}, '想做什么，直接说'), h('p', {}, info?.off ? '助手正在启动，过一会儿再来。' : info && !info.ready ? (G.me?.admin ? '还没有接入文本模型：到“设置”里填好模型服务，助手就能用了。' : ODD) : '你能做的都可以交给我。花积分、删东西之前会先问你。'), G.me?.admin && h('p', { class: 'm-also' }, '管理用户、积分、模型服务和工作室里的事，交给', h('a', { href: '#/studio/chat' }, '工作室的助手'), '。'), info?.ready && h('div', {}, IDEAS[film() ? (G.p?.doc?.level === 'entry' ? 'entry' : 'film') : ''].map(([ic, c, t]) => h('button', { type: 'button', onclick: () => { input.value = t; grow(); input.focus() } }, chip(ic, c, 17), h('span', {}, t)))))
function past() {
  const l = info?.chats || []
  return h('div', { class: 'm-past' }, h('h3', {}, icon('clock', 17), '以前的对话'), l.length ? l.map((c) => h('div', { class: c.id === chat?.id ? 'on' : '' }, h('button', { type: 'button', disabled: !!chat?.busy && c.id !== chat.id, onclick: act(async () => { if (c.id !== chat?.id) await call('open', { id: c.id }); view = 'chat'; draw() }) }, ava(c.title || '新'), h('b', {}, c.title || '还没有说话'), h('small', {}, when(Date.parse(c.updatedAt)))), ib('trash', '删除这段对话', async () => { if (!(await confirm('删除这段对话？', '只删对话，影片都还在。', '删除'))) return; await call('remove', { id: c.id }); take(await get('/assistant')) }))) : h('p', { class: 'dim' }, '还没有对话。'))
}
const flat = (x) => (Array.isArray(x) ? x.map(flat) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, flat(x[k])])) : x)
function draw() {
  mark(); if (!el) return
  busy = !!chat?.busy; el.classList.toggle('busy', busy); el.querySelector('.m-send').hidden = busy; el.querySelector('.m-stop').hidden = !busy; el.querySelector('.m-send').disabled = !info?.ready
  input.placeholder = asking() ? '先回答上面的卡片' : busy ? '正在做，做完再说下一件' : '说说想做什么'
  const now = el.querySelector('.m-now'), st = asking() ? ['ask', '等你点头'] : busy ? ['run', '正在做'] : info?.off || (info && !info.ready) ? ['off', info.off ? '正在启动' : '还没接通'] : ['ok', '随时可以说']; now.dataset.st = st[0]; now.textContent = st[1]
  const hist = el.querySelector('.m-hist'); hist.setAttribute('aria-pressed', String(view === 'past'))
  if (view === 'past') { return body.replaceChildren(past()) }
  const list = fold(chat?.entries || []); if (!list.length) { nodes = []; return body.replaceChildren(blank()) }
  // 没变的条目不重画：卡片上打了一半的字、展开的步骤都留着
  const low = body.scrollHeight - body.scrollTop - body.clientHeight < 80 || !nodes.length
  const next = list.map((e, i) => { const answer = e.kind === 'choice' ? list.slice(i + 1).find((x) => x.kind === 'you') : null, key = JSON.stringify(flat([chat.id, e, answer?.text, answer?.picked, e.kind === 'choice' && !answer && busy])); return nodes[i]?.key === key ? nodes[i] : { key, el: one(e, answer, !busy) || h('i', { hidden: true }) } })
  const wait = busy && !asking() ? [h('div', { class: 'm-wait', role: 'status', 'aria-label': '正在做' }, h('i'), h('i'), h('i'))] : []
  const same = next.length >= nodes.length && nodes.every((x, i) => x.el.parentNode === body && x === next[i])
  if (same && nodes.length) { body.querySelector('.m-wait')?.remove(); body.append(...next.slice(nodes.length).map((x) => x.el), ...wait) } else { for (const x of [...body.children]) if (!next.some((n) => n.el === x)) x.remove(); next.forEach((x, i) => { if (body.children[i] !== x.el) body.insertBefore(x.el, body.children[i] || null) }); body.append(...wait) }
  nodes = next; if (low) body.scrollTop = body.scrollHeight
}
async function send(said) {
  const picked = Array.isArray(said) ? said : null, text = picked ? picked.join('、') : (said ?? input.value).trim()
  if (!text && !files.length) return
  if (busy) return toast(asking() ? '先回答上面的卡片，或者点停止。' : '等它做完再发，或者先点停止。')
  if (!info?.ready) return toast('助手现在用不了，字先留着，能用了再发。', true)
  if (files.some((f) => !f.file)) return toast('文件还在上传，传完再发。', true)
  const at = film(), page = at ? { page: 'film', movie: at[1], step: at[2] } : { page: location.hash.slice(2) || 'home' }, kept = files, own = said === undefined
  busy = mine = led = true; view = 'chat'; if (own) { input.value = ''; grow() } if (!picked) { files = []; chips() }
  try { listen(); await call('send', { text, picked, page, files: picked ? [] : kept.map((f) => f.file) }) } catch (e) { mine = led = false; busy = !!chat?.busy; if (own && !input.value) { input.value = text; grow() } if (!picked) { files = kept; chips() } if (e.status !== 401) toast(e.message, true); draw() }
}

// ---------- 附件 ----------
const TAKES = '.png,.jpg,.jpeg,.webp,.mp4,.mov,.webm,.wav,.mp3,.m4a,.flac,.ogg,.aac,.txt,.md,.srt,.csv'
/** 没发出去的话和传好的文件：刷新也不丢 */
const DRAFT = 'yy_mate_draft', jot = () => { const l = files.filter((f) => f.file); input.value || l.length ? (sessionStorage[DRAFT] = JSON.stringify({ who: G.me?.id, text: input.value, files: l })) : sessionStorage.removeItem(DRAFT) }
const chips = () => { jot(); el.querySelector('.m-ready').replaceChildren(...files.map((f) => h('span', { class: f.file ? '' : 'up', title: f.name }, h('b', {}, f.name), h('button', { type: 'button', 'aria-label': `去掉 ${f.name}`, onclick: () => { files = files.filter((x) => x !== f); chips() } }, '×')))) }
async function attach(list) { for (const file of [...list].slice(0, 10 - files.length)) { const f = { name: file.name }; files.push(f); chips(); api('PUT', `/assistant/file?name=${encodeURIComponent(file.name)}`, undefined, file).then((v) => { f.file = v.file; if (el) chips() }, (e) => { files = files.filter((x) => x !== f); if (el) chips(); if (e.status !== 401) toast(`${file.name}：${e.message}`, true) }) } }
const grow = () => { jot(); input.style.height = 'auto'; input.style.height = `${Math.min(168, input.scrollHeight)}px` }

function build() {
  const pick = h('input', { type: 'file', multiple: true, accept: TAKES, hidden: true, onchange: (e) => { attach(e.target.files); e.target.value = '' } })
  const eye = h('button', { class: 'link ib m-eye', type: 'button', onclick: () => { localStorage.setItem(FOLLOW, follows() ? '0' : '1'); lit() } }), lit = () => { const y = follows(); eye.replaceChildren(icon(y ? 'eye' : 'eyeoff')); eye.setAttribute('aria-pressed', String(y)); eye.title = y ? '页面跟着助手走：开着' : '页面跟着助手走：关着'; eye.setAttribute('aria-label', '页面跟着助手走') }; lit()
  input = h('textarea', { class: 'm-say', rows: 1, maxlength: 8000, placeholder: '说说想做什么', 'aria-label': '对助手说', oninput: grow, onkeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send() } } })
  body = h('div', { class: 'm-body', 'aria-live': 'polite' })
  el = h('aside', { class: 'mate', hidden: true, 'aria-label': '助手', onkeydown: (e) => { if (e.key === 'Escape' && !e.isComposing) toggle(false) }, ondragover: (e) => { if ([...e.dataTransfer.types].includes('Files')) e.preventDefault() }, ondrop: (e) => { if (e.dataTransfer.files.length) { e.preventDefault(); if (!opened()) toggle(true); attach(e.dataTransfer.files) } } }, h('div', { class: 'm-wrap' },
    h('header', {}, LOGO(), h('h2', {}, '助手', h('small', { class: 'm-now', role: 'status' })), G.me?.admin && h('a', { class: 'm-studio', href: '#/studio/chat', title: '管理用户、积分、模型服务和工作室里的事，交给工作室的助手' }, '工作室助手'), eye, h('button', { class: 'link ib m-hist', type: 'button', title: '以前的对话', 'aria-label': '以前的对话', onclick: act(async () => { view = view === 'past' ? 'chat' : 'past'; if (view === 'past') take(await get('/assistant')); draw() }) }, icon('clock')), ib('plus', '新对话', async () => { view = 'chat'; if (chat?.entries.length) await call('new'); draw(); input.focus() }), h('button', { class: 'link ib m-shut', type: 'button', title: '收起助手', 'aria-label': '收起助手', onclick: () => toggle(false) }, icon('fold'), icon('x'))),
    body, h('form', { class: 'm-in', onsubmit: (e) => { e.preventDefault(); send() } }, h('div', { class: 'm-ready' }), input, h('div', { class: 'm-row' }, pick, h('button', { class: 'link ib', type: 'button', title: '添加文件', 'aria-label': '添加文件', onclick: () => pick.click() }, icon('clip')), h('span', { class: 'right' }), h('button', { class: 'm-go m-send', 'aria-label': '发送', title: '发送（回车）' }, icon('up', 18)), h('button', { class: 'm-go m-stop', type: 'button', hidden: true, 'aria-label': '停止', title: '停止', onclick: act(() => call('stop')) }, h('i', { 'aria-hidden': 'true' }))))),
    // 左边沿上的把手：点一下收起；收起以后整条窄边都能点开
    h('button', { class: 'm-edge', type: 'button', tabindex: -1, title: '收起助手', 'aria-hidden': 'true', onclick: () => toggle(false) }, icon('right', 14)),
    h('button', { class: 'm-tab', type: 'button', title: '展开助手', 'aria-label': '展开助手', onclick: () => toggle(true) }, LOGO(), h('b', {}, '助手'), h('small', {}), h('i', { 'aria-hidden': 'true' }, icon('left', 15))))
  document.body.append(el)
  // 输入框长高、窗口变矮时，原来看着最后一句的还看着最后一句
  let low = true; body.addEventListener('scroll', () => (low = body.scrollHeight - body.scrollTop - body.clientHeight < 40)); const keep = body; new ResizeObserver(() => { if (low) keep.scrollTop = keep.scrollHeight }).observe(body)
  try { const d = JSON.parse(sessionStorage[DRAFT] || 'null'); if (d?.who === G.me?.id && d) { files = d.files || []; input.value = d.text; chips(); requestAnimationFrame(() => input && grow()) } } catch { /* 坏了就当没有 */ }
}
