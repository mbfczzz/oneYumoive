// 入口：路由、外框、首页、登录、设置
import { G, $, h, api, get, post, save, flush, leave, forget, take, derive, setRender, onStatus, toast, modal, confirm, btn, link, banner, kv, chip, chips, card, select, check, field, img, src, sec, when, find, act, loading, clone, HOTKEY, jot, showMark, LEVELS, levelOf, levelName, myLevel, living } from './core.js'
import { all, setup as setupAll } from './all.js'
import Create, { isAction, llm } from './create.js'
import Make from './make.js'
import Easy from './easy.js'
import { icon, ib, upload, holdFocus, dirty, out, waiting, pickFile, ACCEPT, LINES, syncLive, LIVE, liveUrl, openFilm, refresh, fresh, settled, ASK, pinned, unpin } from './core.js'
import { stage } from './scene.js'
import * as studio from './studio.js'
import * as mate from './mate.js'
import * as admin from './admin.js'
import { noteBusy, resume, voiceList } from './kit.js'
const app = $('#app')
const STEP = { ...Create, ...Make, ...Easy }
const TABS = [
  ['创作', () => [['type', '类型'], ['medium', '呈现'], ['style', '画风'], ['length', '时长'], ['story', '故事'], ['paste', '长文'], ['people', '角色'], ['persona', '性格'], ['ending', '主线'], ['scenes', '分场'], ['changes', '变化'], ['place', '场景'], ['emotion', '表演'], ['fight', '动作运镜'], ['lines', '台词'], ['brief', '创作要求']]],
  ['分镜', () => [['positions', '站位'], ['timing', '时间'], ['shots', '画面'], ['prompts', '提示词']]],
  ['生成', () => [['models', '模型'], ['quote', '费用'], ['progress', '进度']]],
  ['剪辑', () => [['cut', '粗剪'], ['sound', '声音字幕'], ['export', '导出']]],
]
/** 入门级只有两步，写完直接生成；精品级不出现这几步精修的；大师级是全部 */
const EASY = [['创作', () => [['look', '画面'], ['say', '提示词']]], ['生成', () => [['models', '模型'], ['quote', '费用'], ['progress', '进度']]], ['成片', () => [['cut', '成片'], ['export', '导出']]]]
const PLUS_OFF = ['paste', 'persona', 'changes', 'emotion', 'fight', 'positions', 'timing']
const tabs = () => { const l = levelOf(G.p?.doc); return l === 'entry' ? EASY : l === 'plus' ? TABS.map(([n, f]) => [n, () => f().filter((s) => !PLUS_OFF.includes(s[0]))]) : TABS }
const tabOf = (s) => tabs().findIndex((t) => t[1]().some((x) => x[0] === s))
/** 所有步骤的先后。这一档没有的那一步：往前走的去它后面最近的一步，往回走的去它前面最近的一步 */
const ORDER = ['look', 'say', ...TABS.flatMap((t) => t[1]().map((x) => x[0]))]
const near = (step, from) => { const seen = tabs().flatMap((t) => t[1]().map((x) => x[0])); if (seen.includes(step)) return step; const i = ORDER.indexOf(step), back = i >= 0 && ORDER.indexOf(from) > i, after = ORDER.slice(i + 1).find((x) => seen.includes(x)), before = ORDER.slice(0, Math.max(i, 0)).reverse().find((x) => seen.includes(x)); return (back ? before || after : after || before) || seen[0] }
/** 每一档的那块银幕：放哪张画面、画面取哪一侧、一句话说它怎么拍、里面有什么、带着一句话来的时候怎么说 */
const SCREENS = { entry: ['scene-station', '50%', '定好画面，写一句提示词，一次生成整段', '质感 · 视频风格 · 人物图 · 场景图 · 提示词 · 后缀', '这句话就是提示词，再定一下画面就能生成'], plus: ['type-film', '50%', '讲一个故事，定下角色和场景，排好分镜再拍', '类型 · 故事 · 角色 · 场景 · 台词 · 分镜 · 剪辑', '从这句话讲起，定下角色和场景，排好分镜再拍'], master: ['act-cloud', '8%', '性格、表演、动作运镜，一镜一镜地磨', '比精品级多 7 步精修 · 短剧续集 · 动作短片', '从这句话讲起，性格、表演、动作运镜，一镜一镜地磨'] }
/** 选一档：三块并排的银幕，两边的朝中间收着；指到哪块，哪块转正、往前、亮起来，选哪一块就从哪一块进去。
 *  text：点开拍时写的那句话，带到这里来；cur：先停在哪一块；off：不能选的那几块和各自的原因。返回选的那一档，关掉的返回空 */
function pickLevel({ text = '', cur = myLevel() || 'entry', off = {}, title = text ? '这一句，拍到哪一档？' : '这一部，拍到哪一档？', note = '选了以后还能往上升，不能往下降。' } = {}) {
  // 这段话太长、哪一档放不下，那一块就不能选，上面写明为什么
  const n = [...text].length, why = { ...off, ...(n > 4000 ? { entry: `提示词最多 4000 字，这段有 ${n.toLocaleString()} 字` } : {}), ...(n > 8000 ? { plus: '超过 8000 字的稿子要用大师级' } : {}) }
  if (why[cur]) cur = LEVELS.map((l) => l[0]).find((k) => !why[k]) || cur
  return new Promise((done) => {
    // 按着回车开进来的，那一下回车不算选
    const born = performance.now(); let over = false
    const close = (v) => { if (over) return; over = true; dlg.close(); dlg.remove(); done(v) }
    const row = h('div', { class: 'lvrow' }, LEVELS.map(([k, n, a, b], i) => { const [pic, at, line, has, told] = SCREENS[k], counts = (k === 'entry' ? EASY : k === 'plus' ? TABS.map(([x, f]) => [x, () => f().filter((s) => !PLUS_OFF.includes(s[0]))]) : TABS).map((t) => t[1]().length), no = !!why[k]
      return h('button', { class: 'lvscreen' + (k === cur && !no ? ' cur' : ''), type: 'button', 'data-k': k, style: `--i:${i};--at:${at}`, disabled: no, onclick: () => performance.now() - born > 350 && close(k) },
        h('span', { class: 'spill', 'aria-hidden': 'true' }, img('lib:' + pic, '', '', 640)), h('span', { class: 'pic' }, living(img('lib:' + pic, '', '', 1280), pic)), h('span', { class: 'no' }, `0${i + 1}`, k === myLevel() && !no && h('span', {}, '上次选的')),
        h('span', { class: 't' }, h('b', {}, n), h('em', {}, a), h('span', { class: 'line' }, text ? told : line), h('span', { class: 'ticks', role: 'img', 'aria-label': `一共 ${counts.reduce((x, y) => x + y)} 步，其中创作 ${counts[0]} 步` }, counts.map((c, g) => h('span', { class: g ? '' : 'main' }, Array.from({ length: c }, () => h('i'))))), h('span', { class: 'spec' }, h('span', {}, b), h('span', {}, `创作 ${counts[0]} 步`)), h('span', { class: 'has' }, has.split(' · ').map((x, j) => [j > 0 && ' · ', h('span', {}, x)]))),
        h('span', { class: 'enter' }, no ? why[k] : '从这里进去', !no && icon('right', 16))) }))
    const move = (d) => { const l = [...row.querySelectorAll('button:not(:disabled)')], i = l.indexOf(document.activeElement); l[(i + d + l.length) % l.length]?.focus() }
    const dlg = h('dialog', { class: 'lvstage', 'aria-label': title, onclick: (e) => e.target === dlg && close(null), oncancel: (e) => { e.preventDefault(); close(null) }, onkeydown: (e) => { if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); move(1) } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); move(-1) } else if (e.key === 'Enter' && (e.repeat || performance.now() - born < 350)) e.preventDefault() } },
      h('div', { class: 'in' }, h('p', { class: 'kicker' }, '选一档'), h('h2', {}, title), text && h('p', { class: 'said' }, `“${text.replace(/\s+/g, ' ')}”`), row, h('p', { class: 'note' }, note, matchMedia('(hover:hover)').matches && h('span', {}, '← → 换一块　回车进去　Esc 关掉'))), h('button', { class: 'btn s ib shut', type: 'button', 'aria-label': '关掉', title: '关掉', onclick: () => close(null) }, icon('x', 18)))
    dlg.leave = () => close(null) /* 换了页面（包括按后退），core.js 来叫开着的框都关掉 */; document.body.append(dlg); dlg.showModal(); (row.querySelector('.cur') || row.querySelector('button:not(:disabled)'))?.focus({ preventScroll: true })
  })
}
/** 升档：步骤变多，已经填的都留着；只能往上升 */
const raise = async () => {
  const from = levelOf(G.p.doc), rank = (k) => LEVELS.findIndex((l) => l[0] === k); if (from === 'master') return toast('已经是大师级，全部步骤都在。')
  const id = G.p.id, to = await pickLevel({ cur: from === 'entry' ? 'plus' : 'master', off: Object.fromEntries(LEVELS.filter((l) => rank(l[0]) <= rank(from)).map((l) => [l[0], l[0] === from ? '现在就是这一档' : '已经在这一档以上'])), title: '升到哪一档？', note: `${from === 'entry' ? '写过的提示词、选的风格和参考图都留着，接下来从“类型”一步步往下做。' : '已经填的都留着。'}升上去以后不能直接降回来；想回到现在的样子，可以在“版本”里恢复。` })
  if (!to || rank(to) <= rank(from) || G.p?.id !== id) return; save({ level: to }); await flush(); if (G.p?.id !== id) return; if (from === 'entry') location.hash = `#/p/${id}/type`; else route()
}
const lvTag = () => { const l = levelOf(G.p.doc); return h('button', { class: 'lvtag', type: 'button', 'data-lv': l, title: l === 'master' ? '大师级：全部步骤都在' : '点一下可以升一档', onclick: act(raise) }, levelName(l)) }
/** 这些步骤跳过也能成片，列表里标出来，新手不会以为非填不可 */
const SKIP = () => ['paste', 'persona', 'changes', 'emotion', 'fight', ...(isAction() ? [] : ['positions', 'timing'])]
const device = () => (innerWidth < 860 ? '手机' : '电脑')
let token = 0, poll = 0
const logo = () => h('a', { class: 'logo', href: '/#/' }, h('i', {}, '影'), h('span', {}, '一语成影'))
/** “更多”菜单。每项是 [文字, 动作或地址, { red 会删东西, why 现在不能用的原因 }]，没有动作的是说明文字。
 *  同时只开一个；方向键移动，Esc 收起；靠近屏幕底部时往上开 */
let shut = null
function menu(items, name = '') {
  const m = h('div', { class: 'menu' }), t = name ? `更多：${name}` : '更多', b = h('button', { class: 'btn s ib', type: 'button', 'aria-label': t, title: '更多', 'aria-haspopup': 'true', 'aria-expanded': 'false', onclick: (e) => { e.stopPropagation(); m.children[1] ? close() : open(!e.detail) } }, icon('more', 18))
  const close = () => { m.children[1]?.remove(); b.setAttribute('aria-expanded', 'false'); if (shut === close) shut = null }
  const all = () => [...m.querySelectorAll(':scope>div>:is(a,button)')], move = (i) => { const l = all(); l[(i + l.length) % l.length]?.focus() }
  const open = (first) => {
    shut?.(); shut = close; b.setAttribute('aria-expanded', 'true')
    const box = h('div', {}, items.filter(Boolean).map(([t, f, o = {}]) => !f ? h('span', { class: 'me' }, t) : o.why ? h('button', { class: 'link no', type: 'button', 'aria-disabled': 'true', onclick: (e) => e.stopPropagation() }, t, h('small', {}, o.why)) : typeof f === 'string' ? h('a', { href: f, onclick: close }, t) : h('button', { class: `link${o.red ? ' red' : ''}`, type: 'button', onclick: (e) => { b.focus(); close(); act(f)(e) } }, t)))
    m.append(box); const r = box.getBoundingClientRect(), k = b.getBoundingClientRect(); if (r.bottom > innerHeight - 8 && k.top - r.height > 8) box.className = 'up'; if (first) move(0)
  }
  m.onkeydown = (e) => { const i = all().indexOf(document.activeElement); if (e.key === 'Escape' && m.children[1]) { e.stopPropagation(); close(); b.focus() } else if (e.key === 'ArrowDown') { e.preventDefault(); m.children[1] ? move(i + 1) : open(true) } else if (e.key === 'ArrowUp' && m.children[1]) { e.preventDefault(); move(i < 0 ? -1 : i - 1) } }
  m.addEventListener('focusout', (e) => { if (e.relatedTarget && !m.contains(e.relatedTarget)) close() })
  m.append(b); return m
}
addEventListener('click', () => shut?.())
/** 右上角的菜单，每一页都是同一份；影片页在最前面多出这部片子自己的几项 */
const mainMenu = (film) => menu([[G.me.name], ...(film || []), ['我的影片', () => toHome('films')], ['点数记录', '#/points'], ['回收站', '#/bin'], ['设置', '#/settings'], G.me.admin && ['无痕模式', () => studio.incognito()], G.me.admin && ['管理后台', '#/admin/overview'], ['退出登录', logout]])
/** “全部功能”：每一页的右上角都有，也可以按 Ctrl+K */
const allBtn = () => h('button', { class: 'btn s ib all-btn', type: 'button', 'aria-label': '全部功能', title: matchMedia('(hover:hover)').matches ? '全部功能（Ctrl+K）' : '全部功能', onclick: () => all().catch((e) => toast(e.message, true)) }, icon('grid', 16))
/** 助手按钮：成员用自己的助手，管理员的在工作室里 */
const talkTo = (small) => (G.me?.admin ? h('a', { class: `btn s mate-btn${small ? ' ib' : ''}`, href: '#/studio/chat', title: small ? '助手' : null, 'aria-label': '助手' }, icon('chat', 16), !small && '助手') : mate.button(small))
async function logout() { if (pinned() && !(await confirm('还有没处理的内容', '下面挂着的录音或稿子还没有放好，现在退出就没有了。', '仍然退出', '先去处理'))) return; await leave(); unpin(); studio.drop(); mate.drop(); await post('/logout'); forget(); admin.drop(); G.me = null; G.voices = null; G.ui = {}; for (const k of ['yy_back', 'yy_late', 'yy_who', 'yy_line', 'yy_mate_open', 'yy_mate_draft']) sessionStorage.removeItem(k); location.replace('#/login') }
/** 成员没有工作室，主导航只有自己用得上的几页 */
const own = (at) => h('nav', { class: 'site', 'aria-label': '主导航' }, [['', '首页'], ['points', '点数'], ['bin', '回收站'], ['settings', '设置']].map(([k, n]) => h('a', { href: `#/${k}`, 'aria-current': at === n || (!at && !k) ? 'page' : null }, n)))
const shell = (title, body, head = [], foot) => { document.title = title ? `${title} · 一语成影` : '一语成影'; app.replaceChildren(h('header', { class: 'top' }, logo(), G.me && (G.me.admin ? studio.bar(title ? 'none' : '') : own(title)), h('span', { class: 'right' }), G.me && talkTo(), G.me && allBtn(), G.me && h('span', { class: 'state', 'data-points': '' }, `${G.me.points.toLocaleString()} 点`), G.me && mainMenu()), title === '设置' && G.me?.admin ? studio.subs('#/settings') : '', h('main', {}, body), foot || '') }

/** 工作室页面的外框：只有主站的页头，内容在 studio.js 的框里 */
const frame = (at, subs) => { app.className = 'instudio'; app.replaceChildren(h('header', { class: 'top' }, logo(), studio.bar(at), h('span', { class: 'right' }), studio.tray(), at !== 'home' && studio.talkBtn(h('button', { class: 'btn s', type: 'button', onclick: act(studio.chat) }, icon('chat', 16), h('span', {}, '助手'))), allBtn(), h('span', { class: 'state', 'data-points': '' }, `${G.me.points.toLocaleString()} 点`), mainMenu()), subs || '') }

// ---------- 三维首页 ----------
let show = null
const curtain = () => { show?.stop(); show = null }
/** 放一块画布并开演；显卡或浏览器不支持时留一张剧照 */
/** 画面墙上哪些贴图有短片：随附图用管理员做好的，自己的片子用最近做好的那一段 */
const wallClips = (list = []) => { const m = {}; for (const k in LIVE) m[`/img/wall/${k}.webp`] = liveUrl(k, true); for (const p of list) if (p.cover && p.clip) m[src(p.cover)] ||= `/api/assets/${p.clip}?peek`; return m }
function open3d(el, o, tries = 0) {
  curtain()
  // 画布一旦试过三维就再也透不出底图，所以换成一块真的剧照；显卡中途重置（手机切后台常见）时先放剧照，再重开一次
  const still = () => { const d = h('div', { class: 'sky off', 'aria-hidden': 'true' }); el.replaceWith(d); return d }
  const lost = () => { show = null; if (!el.isConnected) return; const d = still(); if (tries < 2) setTimeout(() => { if (!d.isConnected || show) return; const cv = h('canvas', { class: 'sky', 'aria-hidden': 'true' }); d.replaceWith(cv); open3d(cv, { ...o, intro: false }, tries + 1) }, 1200) }
  const w = { stop: () => clearTimeout(t) }, t = setTimeout(() => { if (show !== w || !el.isConnected) return; show = stage(el, { ...o, lost }); if (!show) still() }, 60); show = w
} // 先让文字和输入框出来，再搭场景
/** 一句话开拍：建好影片，把这句话当成第一句回答交给对话 */
async function shoot(text) {
  const here = place(), n = [...text].length; if (n > 20000) { toast(`一次最多两万字，现在有 ${n.toLocaleString()} 个字，请分几次来。`, true); return false } // false：没有开成，人还在原来那一页
  // 对话里一次最多八千字；更长的建好影片，放进“粘贴长文”里一项项核对
  // 点了开拍再选一档：三块银幕里选哪一块，就从哪一块进去；上次选的那块带着标记
  const lv = await pickLevel({ text }); if (!lv) return false; localStorage.yy_level = lv
  // 入门级：这句话就是提示词，建好直接去定画面。精品级没有“粘贴长文”这一步
  if (lv === 'entry') { const v = await post('/projects', { level: lv, text }); sessionStorage.removeItem('yy_line'); return void enter(v, 'look', here) }
  const long = n > 8000, v = text && !long ? await waiting('正在听你想拍什么…', post('/start', { text, level: lv })) : await post('/projects', { level: lv })
  sessionStorage.removeItem('yy_line'); if (long) jot('paste', text, v.id); enter(v, long ? 'paste' : text ? 'story' : 'type', here)
}
const place = () => location.hash.replace(/^#\/?/, '')
/** 新建好的影片，直接进去。等的这会儿人已经去了别的地方，就只说一声 */
const enter = (v, step, here) => { const to = `#/p/${v.id}/${step}`; if (place() !== here) return toast(`《${v.doc.title}》建好了。`, false, ['去看看', () => (location.hash = to)]); openFilm(v); G.ui = {}; location.hash = to }
// 管理员的首页输入框有三种用法，去处不同，入口只有这一个
const MODES = [['film', '拍一部影片', '开拍', LINES, (t) => shoot(t)], ['shot', '拍一个镜头', '拍这个', ['黎明时分，一只狐狸走过结冰的湖面', '镜头慢慢推近，她在雨里回过头'], (t) => studio.give('create', t && { idea: t })], ['chat', '交给助手', '交给它', ['把上周拍的几个镜头剪成一条 30 秒的预告', '照这个角色再拍三个不同天气的镜头'], (t) => studio.give('chat', t && { text: t })]]
const MINE = [MODES[0], ['chat', '交给助手', '交给它', ['拍一条 30 秒的咖啡店短片，暖一点', '把我上一部影片另存一份竖屏版'], (t) => mate.give(t)]]
function ways() {
  const MODE = G.me.admin ? MODES : MINE, box = h('div', { class: 'ways' }), draw = (k) => { const m = MODE.find((x) => x[0] === k), old = box.querySelector('textarea')?.value; if (old !== undefined) sessionStorage.yy_line = old; G.ui.way = k; box.replaceChildren(chips(MODE.map((x) => [x[0], x[1]]), k, draw), say(k === 'film' ? m[4] : async (t) => { await m[4](t); const b = box.querySelector('textarea'); if (b) { b.value = ''; b.dispatchEvent(new Event('input')); sessionStorage.removeItem('yy_line') } }, m[3], m[2])) }
  draw(MODE.some((m) => m[0] === G.ui.way) ? G.ui.way : 'film'); return box
}
function say(go, LINE = LINES, label = '开拍') {
  // 一句话、整段故事、写好的脚本都行：写多了往下长，换行照样留着。打到一半去了别处，回来还在
  const i = h('textarea', { rows: 1, 'aria-label': '写一句话开始', placeholder: LINE[0], value: sessionStorage.yy_line || '', autocomplete: 'off', enterkeyhint: matchMedia('(pointer: coarse)').matches ? 'enter' : 'go', oninput: () => { sessionStorage.yy_line = i.value; grow() }, onkeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !matchMedia('(pointer: coarse)').matches) { e.preventDefault(); f.requestSubmit() } } }); let n = 0
  const f = h('form', { class: 'say', onsubmit: (e) => { e.preventDefault(); act(async () => { const x = i.value.trim(); await go(x) })(e) } }, i, h('button', { class: 'btn p' }, label)), grow = () => { i.style.height = ''; f.classList.remove('tall'); const tall = i.scrollHeight > i.clientHeight + 4 || i.value.includes('\n'); f.classList.toggle('tall', tall); if (tall) i.style.height = `${Math.min(innerHeight * 0.34, i.scrollHeight)}px` }
  const t = setInterval(() => { if (!i.isConnected) return clearInterval(t); if (!i.value) i.placeholder = LINE[++n % LINE.length] }, 4200); requestAnimationFrame(() => i.value && grow()); return f
}
/** 大标题逐字升起；句末标点往外挂，看起来才真正居中 */
const rise = (...rows) => { let n = 0; return rows.map((r) => h('span', { class: 'ln', 'aria-hidden': 'true' }, [...r].map((c) => h('span', { class: '，。？'.includes(c) ? 'c hang' : 'c' }, h('i', { style: `--n:${n++}` }, c))))) }
/** 滚到哪一幕，哪一幕的字才出来 */
const cue = (els) => { const io = new IntersectionObserver((l) => l.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('risen'); io.unobserve(e.target) } }), { threshold: 0.45 }); els.forEach((e) => io.observe(e)) }
const LINK = [['先看见它', '挑画风，定角色，选场景。每一帧都能单独改，改动会牵连哪些镜头，也会先告诉你。'], ['再让它动起来', '看清费用再确认生成。哪一段不满意，就只重做那一段，其余的留着。'], [['声音、字幕、剪辑，', '都在这里'], '电脑上开头，手机上接着做。做完导出成片，还能另存一份竖屏版。']]
function landing() {
  const go = async (x) => { if (x) { sessionStorage.yy_line = x; sessionStorage.yy_go = 1 } location.hash = '#/login' }, cv = h('canvas', { class: 'sky', 'aria-hidden': 'true' })
  const acts = [h('section', { class: 'act first' }, h('h1', { class: 'title rise risen', 'aria-label': '一句话，拍成一部电影。' }, rise('一句话，', '拍成一部电影。')), h('p', { class: 'lead' }, '写下一个念头。分镜、画面、配音和剪辑，一路做到成片。'), say(go)), ...LINK.map(([a, b], i) => h('section', { class: `act side s${i}` }, h('div', {}, h('h2', { class: 'title rise', 'aria-label': [a].flat().join('') }, rise(...[a].flat())), h('p', { class: 'lead' }, b)))), h('section', { class: 'act last' }, h('div', {}, h('h2', { class: 'title rise', 'aria-label': '下一部，是你的。' }, rise('下一部，', '是你的。')), btn('开始拍', () => go(''), 'p')))]
  app.className = 'show lp'; app.replaceChildren(cv, h('header', { class: 'top' }, logo(), h('span', { class: 'right' }), h('a', { class: 'btn s p', href: '#/login' }, '登录')), h('main', { class: 'reel' }, acts)); cue(app.querySelectorAll('.act .rise:not(.risen)'))
  // 滚动位置 → 第几幕
  open3d(cv, { at: () => { const y = scrollY; for (let i = acts.length - 1; i >= 0; i--) { const a = acts[i].offsetTop - 1; if (y >= a) { const z = i + 1 < acts.length ? acts[i + 1].offsetTop - 1 : 0; return i + (z ? Math.min(1, (y - a) / (z - a)) : 0) } } return 0 }, clips: wallClips() })
  document.title = '一语成影 · 一句话，拍成一部电影'
}

// ---------- 登录 ----------
async function login() {
  const at = token, setup = (await get('/me')).setup, v = { name: '', password: '' }; if (at !== token) return
  const oops = h('p', { class: 'oops', role: 'alert', hidden: true }), say = (t) => { oops.textContent = t; oops.hidden = !t }, sure = h('button', { class: 'btn p', style: 'width:100%;margin-top:18px' }, setup ? '建立管理员并进入' : '登录')
  const late = sessionStorage.yy_late; let busy = false
  const go = async () => {
    if (busy) return; if (!v.name.trim() || !v.password) return say('请填写用户名和密码。')
    busy = sure.disabled = true; say('')
    try {
      await api('POST', setup ? '/setup' : '/login', v); const me = (await get('/me')).user
      // 换了个人登录，就不去上一个人的页面
      const other = sessionStorage.yy_who && sessionStorage.yy_who !== me.id, back = !other && sessionStorage.yy_back; if (other) studio.drop()
      G.me = null; for (const k of ['yy_back', 'yy_late']) sessionStorage.removeItem(k); location.replace(back || '#/')
    } catch (e) { say(e.message) } finally { busy = sure.disabled = false }
  }
  const f = h('form', { class: 'card auth glass', novalidate: true, onsubmit: (e) => { e.preventDefault(); go() } }, h('a', { class: 'logo', href: '/#/', style: 'margin-bottom:16px' }, h('i', {}, '影'), '一语成影'), late ? banner('登录已过期，重新登录后会回到刚才的页面。') : sessionStorage.yy_line && banner(`登录后接着拍：“${[...sessionStorage.yy_line.trim()].length > 40 ? [...sessionStorage.yy_line.trim()].slice(0, 40).join('') + '…' : sessionStorage.yy_line.trim()}”`), setup && [h('p', {}, '第一次使用，先建一个管理员。'), field('初始化码（在服务器的 data/setup-code.txt 里）', '', (x) => (v.code = x.trim()), { auto: 'off' })], field('用户名', '', (x) => (v.name = x), { max: 40, name: 'username', auto: 'username' }), field(setup ? '密码（至少 8 位）' : '密码', '', (x) => (v.password = x), { type: 'password', name: 'password', auto: setup ? 'new-password' : 'current-password' }), oops, sure, !setup && h('p', { class: 'dim small', style: 'margin:16px 0 0;text-align:center' }, '没有账号或忘了密码，请联系管理员。'))
  const cv = h('canvas', { class: 'sky', 'aria-hidden': 'true' }); app.className = 'show'; app.replaceChildren(cv, h('main', { class: 'door' }, f)); document.title = '登录 · 一语成影'; if (matchMedia('(hover:hover)').matches) f.querySelector('input').focus(); open3d(cv, { at: () => 0, dim: 0.7, need3d: true })
}

// ---------- 首页 ----------
/** 工作室里的项目和等着挑的镜头也放到首页，和影片排在一起 */
const KIND = { ad: '广告片', mv: '音乐视频', open: '自由项目' }
async function fromStudio(list, row, films, wait) {
  const none = () => [], [shots, made, mvs] = await Promise.all([studio.ipc('projects:list'), studio.ipc('productions:list'), studio.ipc('mv:list').catch(none)]); if (!films.isConnected) return
  const pic = (x) => x.coverPicture ? h('img', { src: studio.file(x.coverPicture), alt: '', loading: 'lazy' }) : x.cover ? h('video', { src: `${studio.media(x.cover)}#t=0.1`, muted: true, preload: 'metadata', playsinline: true }) : img('lib:still-1')
  const tile = (href, art, title, ...sub) => h('a', { class: 'pick mine', href }, art, h('div', { class: 'cap' }, title), h('p', { class: 'sub' }, sub))
  const todo = shots.filter((p) => p.running || (p.previews && !p.finals)).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
  if (todo.length) { wait.hidden = false; wait.replaceChildren(h('div', { class: 'head' }, h('h2', { class: 'title' }, '等你处理'), todo.length > 3 && h('a', { class: 'btn', href: '#/studio/library' }, `全部 ${todo.length} 个`)), h('div', { class: 'grid', style: 'margin-bottom:64px' }, todo.slice(0, 3).map((p) => tile(`#/studio/shot/${p.id}`, pic(p), p.name, h('span', { class: 'mint' }, p.running ? '正在生成' : `${p.previews} 条备选，挑一条`))))) }
  const other = [...made.map((p) => ({ ...p, page: 'project' })), ...mvs.map((p) => ({ ...p, kind: 'mv', page: 'musicvideo' }))].map((p) => ({ at: +new Date(p.updatedAt), el: () => tile(`#/studio/${p.page}/${p.id}`, p.cover ? h('img', { src: studio.file(p.cover), alt: '', loading: 'lazy' }) : img('lib:' + ({ ad: 'type-product', mv: 'style-hkneon', open: 'still-3' }[p.kind] || 'type-film')), p.name, KIND[p.kind] || '剧本短片', h('br'), when(+new Date(p.updatedAt))) }))
  if (other.length && !films.dataset.all) films.parentElement.querySelector('.blank')?.remove(), films.replaceChildren(...[...list.map((p) => ({ at: p.updated, el: () => row(p) })), ...other].sort((a, b) => b.at - a.at).slice(0, 6).map((x) => x.el()))
}
/** 自己的片子：最近做好的一段当“活的封面”。放的是服务端压好的小样，只在有指针的设备上放（手机上不替人花流量） */
const alive = (pic, clip) => { if (clip && !pic.dataset.live) { pic.dataset.live = `/api/assets/${clip}?peek`; pic.dataset.liveFine = '' } return pic }
/** 助手改了东西，正看着的这一页重取一遍：停在原来的位置；首页只换影片那一格，写了一半的话和背景都不动 */
let films2 = null
async function again() { if (location.hash.length < 3 && films2 && (await films2())) return; const y = scrollY; await route(); scrollTo(0, y) }
async function home() {
  G.p = null; const at = token, [list, bin] = await Promise.all([get('/projects'), get('/projects?deleted')]); if (at !== token) return; const last = list[0]; noteBusy(list)
  const open = (p) => { location.hash = `#/p/${p.id}/${p.last_step || 'type'}` }, make = async (b) => { const here = place(); enter(await post('/projects', b), b.sample ? 'brief' : b.level === 'entry' ? 'look' : 'type', here) }, blank = async () => { const lv = await pickLevel({ title: '空白开始，拍到哪一档？' }); if (!lv) return; localStorage.yy_level = lv; await make({ level: lv }) }, back = () => at === token && home()
  const row = (p) => h('div', { class: 'pick mine' }, h('a', { class: 'go', href: `#/p/${p.id}/${p.last_step || 'type'}` }, p.cover ? alive(img(p.cover, '', '', 640), p.clip) : h('div', { class: 'ph initial', 'aria-hidden': 'true' }, [...p.title][0]), h('div', { class: 'cap' }, p.title), h('p', { class: 'sub' }, [p.level === 'plus' && '精品级', p.type, p.medium, `${sec(p.duration_ms)} 秒`].filter(Boolean).join('　'), h('br'), p.active ? h('span', { class: 'mint' }, `${p.active} 段正在生成`) : `${when(p.updated)}${p.last_device ? `在${p.last_device}上编辑` : ''}`)), ib('trash', '移到回收站', async () => { await api('DELETE', `/projects/${p.id}`); back(); toast(`《${p.title}》已移到回收站。`, false, ['撤销', async () => { await api('DELETE', `/projects/${p.id}?restore`); if (location.hash.length < 3) home() }]) }))
  const cv = h('canvas', { class: 'sky', 'aria-hidden': 'true' }), hero = h('section', { class: 'hero' }, cv, h('div', { class: 'in' }, h('h1', { class: 'title rise risen', 'aria-label': '今天拍什么？' }, rise('今天拍什么？')), ways(), last && h('div', { class: 'resume' }, h('span', { class: 'dim' }, `上次做到《${last.title}》`), btn('接着做', () => open(last), 's'))))
  let rest = null; const every = () => { films.dataset.all = 1; films.replaceChildren(...list.map(row)); $('main h2.title').textContent = '我的影片'; seek.hidden = false; rest.remove() }
  const admin = G.me.admin, films = h('div', { class: 'grid' }, list.slice(0, admin ? 6 : undefined).map(row)), wait = h('div', { hidden: true })
  films2 = last ? async () => { const l = await get('/projects').catch(() => null); if (!l?.length || !films.isConnected) return false; list.splice(0, Infinity, ...l); const q = $('.seek'); q?.value ? q.dispatchEvent(new Event('input')) : films.replaceChildren(...l.slice(0, admin && !films.dataset.all ? 6 : undefined).map(row)); return true } : null
  const none = h('p', { class: 'dim', hidden: true }, '没有找到这个名字的影片。'), seek = list.length > 6 && h('input', { type: 'search', class: 'seek', placeholder: '搜索片名或类型', 'aria-label': '搜索影片', hidden: admin, oninput: (e) => { const q = e.target.value.trim().toLowerCase(), l = list.filter((p) => !q || `${p.title} ${p.type} ${p.medium}`.toLowerCase().includes(q)); films.replaceChildren(...l.map(row)); none.hidden = l.length > 0 } })
  shell('', [hero, h('div', { class: 'below' }, wait, h('div', { class: 'head' }, h('h2', { class: 'title' }, admin ? '最近的项目' : '我的影片'), seek, admin && list.length > 6 && (rest = btn(`全部影片（${list.length}）`, every)), admin && h('a', { class: 'btn', href: '#/studio/projects' }, '工作室项目'), last && btn('空白开始', blank)), last ? [films, none] : [films, h('div', { class: 'blank' }, h('p', {}, '还没有影片'), h('span', {}, '在上面写一句话就能开拍，也可以从下面挑一个示例改。'), btn('空白开始', blank))], h('h2', { class: 'title', style: 'margin-top:64px' }, '从示例开始'), h('div', { class: 'g4' }, G.cat.samples.map(([id, name, sub, i]) => card({ img: i, name, sub }, false, () => make({ sample: id })))), bin.length > 0 && h('p', { style: 'margin-top:34px' }, h('a', { class: 'btn s', href: '#/bin' }, `回收站（${bin.length}）`)))])
  if (admin) fromStudio(list, row, films, wait).catch((e) => console.warn(e))
  app.className = 'home'; open3d(cv, { at: () => 5, roof: () => { const t = hero.querySelector('.title'), r = cv.getBoundingClientRect(); return t && r.height ? 1 - 2 * (t.getBoundingClientRect().top - r.top) / r.height : null }, covers: [...new Set(list.map((p) => p.cover).filter(Boolean))].map((c) => src(c)), clips: wallClips(list), intro: !G.seen }); G.seen = true
}

/** 回收站：放进来的影片一直留着，直到本人恢复或彻底删除 */
let binShown = 24
async function bin() {
  const at = token, l = await get('/projects?deleted'); if (at !== token) return
  const kill = async (list) => { if (!(await confirm(list.length > 1 ? `彻底删除这 ${list.length} 部影片？` : `彻底删除《${list[0].title}》？`, '影片、历史版本、素材和导出的成片都会从服务器删掉，不能恢复。', '彻底删除'))) return; let bad = 0; for (const p of list) await api('DELETE', `/projects/${p.id}?purge`).catch((e) => { bad++; toast(`《${p.title}》没有删掉：${e.message}`, true) }); if (bad < list.length) toast('已彻底删除。'); if (at === token) bin() }
  const grid = h('div', { class: 'grid' }), more = h('p', { style: 'margin-top:28px;text-align:center' })
  shell('回收站', [h('div', { class: 'head' }, h('h1', {}, '回收站'), l.length > 1 && btn('清空回收站', () => kill(l))), !l.length ? h('div', { class: 'blank' }, h('p', {}, '回收站是空的'), h('span', {}, '在首页移走的影片会放在这里，可以随时恢复。'), h('a', { class: 'btn', href: '#/' }, '回到首页')) : [h('p', { class: 'dim', style: 'margin:-12px 0 24px' }, '影片会一直留在这里，直到你恢复或彻底删除。'), grid, more]])
  // 一次放 24 部，多的往下再要：几百部一口气铺开，页面又长又慢
  function draw() { grid.replaceChildren(...l.slice(0, binShown).map((p) => h('div', { class: 'pick mine still' }, p.cover ? img(p.cover, '', '', 640) : h('div', { class: 'ph initial', 'aria-hidden': 'true' }, [...p.title][0]), h('div', { class: 'cap' }, p.title), h('p', { class: 'sub' }, `${when(p.updated)}移走`), h('div', { class: 'flex' }, btn('恢复', async () => { await api('DELETE', `/projects/${p.id}?restore`); toast(`《${p.title}》已恢复。`, false, ['打开', () => (location.hash = `#/p/${p.id}/${p.last_step || 'type'}`)]); if (at === token) bin() }, 's'), btn('彻底删除', () => kill([p]), 's'))))); more.replaceChildren(l.length > binShown ? btn(`再显示 ${Math.min(24, l.length - binShown)} 部（共 ${l.length} 部）`, () => { binShown += 24; draw() }) : '') }
  draw()
}

// ---------- 项目 ----------
const versions = async () => { await flush(); const l = await get(`/projects/${G.p.id}/versions`); await modal('版本', (close) => h('div', {}, h('p', { class: 'dim' }, `正在编辑第 ${G.p.version} 版。恢复旧版前，会先把现在的内容存下来。`), l.map((v) => h('div', { class: 'kv' }, h('span', { style: 'color:var(--text)' }, `第 ${v.version} 版　${v.note}`), h('span', {}, h('span', { class: 'dim small' }, when(v.at) + '　'), link('恢复', async () => { const id = G.p.id, x = await post(`/projects/${id}/versions/${v.version}/restore`); take(x); close(); if (G.p?.id === id) { route(); toast('已恢复。') } })))), !l.length && h('p', {}, '还没有保存过版本。')), [['关闭', null], [`存为第 ${G.p.version} 版`, async () => { take(await post(`/projects/${G.p.id}/versions`, { note: '手动保存' })); toast('已保存。'); route() }, 'p']]) }
/** 另存一份：接着在新的那份里做，步骤不变 */
const copyFilm = async () => { await flush(); const here = place(), step = G.p.doc.last_step || 'type', n = await post(`/projects/${G.p.id}/fork`, {}), go = () => { location.hash = `#/p/${n.id}/${step}` }, off = place() !== here; if (!off) go(); toast(`已另存一份，原片没有改动。${G.p?.doc.timeline.length ? '做好的视频、配音和粗剪也在新的那份里。' : ''}`, false, off ? ['去看看', go] : null) }
async function materials() {
  await flush(); const l = await get(`/projects/${G.p.id}/assets`)
  const drop = async (a, close) => {
    const u = await api('DELETE', `/assets/${a.id}`)
    if (!(await confirm('删除这个素材？', h('div', {}, u.used.length ? [banner('下面这些地方正在使用，删除后会空出来。', true), u.used.map((x) => kv(x.title, x.where.join('；')))] : h('p', {}, '没有地方在使用。'), h('p', { class: 'dim' }, '文件会从服务器删除，不能恢复。已经导出的成片不受影响。')), '删除'))) return
    const id = G.p.id; await api('DELETE', `/assets/${a.id}?confirm`); if (G.p?.id !== id) return; take(await get(`/projects/${id}`)); close(); if (G.p?.id !== id) return; route(); materials()
  }
  const size = (n) => (n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1)} MB`), KIND = { image: '图片', clip: '视频', audio: '声音' }
  const see = (a) => (a.kind === 'image' ? img(a.id, a.name) : a.kind === 'clip' ? h('video', { src: `${src(a.id)}#t=0.1`, controls: true, preload: 'metadata', playsinline: true }) : h('audio', { src: src(a.id), controls: true, preload: 'none' }))
  const add = async (close) => { const f = await pickFile(Object.values(ACCEPT).join(',')); if (!f) return; const kind = /^image/.test(f.type) ? 'image' : /^audio/.test(f.type) ? 'audio' : 'clip'; if (await upload(kind, f)) { close(); materials() } }
  await modal('本片素材', (close) => {
    const put = h('div', { class: 'flex', style: 'margin-bottom:16px' }, btn('上传', () => add(close), 's'), h('span', { class: 'dim small' }, '图片、视频或声音'))
    if (!l.length) return h('div', {}, put, h('p', { class: 'dim' }, '还没有素材。上传或生成的图片、视频和声音都会放在这里。'))
    const box = h('div', { class: 'mats' }), kinds = Object.keys(KIND).filter((k) => l.some((a) => a.kind === k))
    const show = (k) => box.replaceChildren(...l.filter((a) => !k || a.kind === k).map((a) => h('article', { class: 'mat' }, h('div', { class: `see ${a.kind}` }, see(a)), h('div', { class: 'who' }, h('b', { title: a.name }, a.name), h('span', { class: 'dim small' }, size(a.size))), h('div', { class: 'flex nw' }, h('a', { class: 'link', href: src(a.id, 1) }, '下载'), link('删除', () => drop(a, close))))))
    const tabs = kinds.length > 1 && h('div', { class: 'chips', style: 'margin-bottom:18px' }, [['', '全部'], ...kinds.map((k) => [k, KIND[k]])].map(([k, n], i) => chip(n, !i, (e) => { for (const c of tabs.children) c.classList.toggle('on', c === e.currentTarget); show(k) })))
    show(''); return h('div', {}, put, tabs, box)
  }, [['关闭', null]], true)
}
/** 目录里的图：内置的用小图，管理员上传的直接用地址 */
const small = (p) => (p[0] === '/' ? p : `/img/md/${p}.webp`), big = (p) => (/^(\/|ast_|lib:)/.test(p) ? p : 'lib:' + p)
async function project(id, step) {
  const my = token
  if (G.p?.id !== id) {
    await leave(); if (my !== token) return
    // 上一部已经存好，从这里起它就关上了：这会儿才做完的东西不会写进新打开的这一部
    G.p = G.d = null; G.ui = {}; delete app.dataset.step; app.replaceChildren(loading())
    const v = await get(`/projects/${id}`); if (my !== token) return; openFilm(v); resume(id)
  }
  // 没写步骤或写错了：回到上次做到的那一步，地址也改对
  // 这一档没有这一步的（入门级点到了“角色”，升档以后还是旧地址），去离它最近的那一步
  { const asked = step; if (!STEP[step]) step = STEP[G.p.doc.last_step] ? G.p.doc.last_step : 'type'; step = near(step, G.p.doc.last_step); if (step !== asked) history.replaceState(null, '', `#/p/${id}/${step}`) }
  const d = G.p.doc; if (d.last_step !== step && step !== 'quote') save({ last_step: step, last_device: device() }, 1500)
  let ex = null, dv = null
  const probe = NEEDS[step] || {}
  if (probe.extra || probe.derive) { if (app.dataset.step !== step + id) { const m = $('main'); if (m) m.replaceChildren(loading()) } ;[dv, ex] = await Promise.all([probe.derive ? derive() : null, probe.extra ? probe.extra() : null]); if (my !== token) return }
  await settled(); if (my !== token) return // 拼音选到一半，等它落定再换
  const v = STEP[step](dv, ex), t = tabOf(step), same = app.dataset.step === step + id, y = same ? scrollY : 0, log0 = same && $('.chatlog'), logY = log0 && log0.scrollHeight - log0.scrollTop - log0.clientHeight > 60 ? log0.scrollTop : 1e9
  const sts = [h('span', { class: 'state', role: 'status' }), h('span', { class: 'state' })], [st, st2] = sts
  const foot = h('footer', { class: 'bar' }, h('span', { class: 'st' }, v.status || ''), v.more && btn(v.more[0], v.more[1]), v.back && btn(v.back[0], v.back[1]), v.next && h('button', { class: 'btn p', type: 'button', disabled: v.next[2], title: matchMedia('(hover:hover)').matches ? `也可以按 ${HOTKEY}` : null, onclick: act(v.next[1]) }, v.next[0]))
  const first = (i) => tabs()[i][1]()[0][0]
  const href = (i) => `#/p/${id}/${tabs()[i][0] === '分镜' ? 'shots' : tabs()[i][0] === '生成' && G.ui.job ? 'progress' : first(i)}`, more = () => mainMenu([['保存与恢复版本', versions], ['本片素材', materials], ['另存一份', copyFilm], levelOf(G.p.doc) !== 'master' && ['升一档', raise]].filter(Boolean))
  const lay = LAY[step] || '', inspY = same ? $('.insp')?.scrollTop || 0 : 0
  const unfolded = same ? [...app.querySelectorAll('main details[open]>summary')].map((e) => e.textContent) : []
  const back = holdFocus()
  const railY = $('.rail .list')?.scrollTop || 0
  // 换步骤走整页转场（见 turn）；同一步里的重画直接换，不动画
  const turned = !same && canTurn(); fresh(true)
  await turn(turned, () => {
    if (my !== token) return
    app.replaceChildren(h('div', { class: `work ${lay}`, 'data-tall': ((w, t) => t > w)(...String(d.aspect || '16:9').split(':').map(Number)) ? '1' : null, style: `--mood:url(${small((find(G.cat.catalog.styles, d.style_id) || find(G.cat.catalog.mediums, d.medium) || {}).img || 'cover')})` }, rail(d, id, t, step, href, st2, more()), h('header', { class: 'top' }, logo(), h('span', { class: 'dim slash' }, '/'), h('input', { class: 'ptitle', value: d.title, 'aria-label': '片名', maxlength: 60, onchange: rename }), lvTag(), h('nav', { class: 'tabs' }, tabs().map((x, i) => h('a', { href: href(i), 'aria-current': i === t ? 'page' : null }, x[0]))), st, talkTo(true), allBtn(), more()), h('div', { class: 'steps' }, tabs()[t][1]().map(([k, n]) => h('a', { href: `#/p/${id}/${k}`, 'aria-current': k === step ? 'step' : null }, n))), h('main', lay === 'scene' ? { 'data-depth': '' } : {}, h('div', { class: 'head' }, h('h1', { class: v.title[0] === '“' ? 'q' : '' }, v.title), v.head && h('div', { class: 'ops' }, v.head)), lay === 'scene' && backdrop(step, d), v.body), foot))
    const two = lay.startsWith('split') && [...$('main').children].find((e) => e.matches('.g12,.g21,.g2')); if (two) { const i = lay.endsWith('rev') ? two.firstElementChild : two.lastElementChild; i.classList.add('insp'); i.scrollTop = inspY } else if (lay.startsWith('split')) $('.work').className = 'work'
    app.className = 'hastabs'; app.dataset.step = step + id; if (!same && !turned && !matchMedia('(prefers-reduced-motion:reduce)').matches) $('main').animate([{ opacity: 0 }, { opacity: 1 }], { duration: 380, easing: 'cubic-bezier(.2,.8,.2,1)' })
    onStatus((s) => { for (const e of sts) if (e.isConnected || !e.dataset.on) { e.dataset.on = 1; e.dataset.s = s; e.replaceChildren(h('b', {}, s === 'saving' ? h('i', { class: 'pulse' }) : icon(s === 'ok' ? 'check' : 'alert', 14)), h('span', {}, { ok: '草稿已保存', saving: '正在保存', bad: '还没保存，正在重试' }[s])) } })
    if (lay === 'scene') $('main>.grid .on')?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
    for (const e of app.querySelectorAll('main details>summary')) if (unfolded.includes(e.textContent)) e.parentElement.open = true // 展开着的那几处，重画以后还展开
    back(); scrollTo(0, y); const rn = $('.rail .list'); if (rn) { rn.scrollTop = railY; $('.rail [aria-current=step]')?.scrollIntoView({ block: 'nearest' }) } const log = $('.chatlog'); if (log) log.scrollTop = logY; const bar = $('.steps'), cur = bar?.querySelector('[aria-current]'); if (cur) bar.scrollLeft += cur.getBoundingClientRect().left - bar.getBoundingClientRect().left - (bar.clientWidth - cur.offsetWidth) / 2 /* 只挪这一条，整页不动 */; document.title = `${v.title} · ${d.title}`
  })
  if (my !== token) return; showMark()
  clearTimeout(poll); if (v.poll) poll = setTimeout(() => refresh(true), v.poll)
}
/** 换步骤时的转场：左栏和操作坞原地不动，画布旧的退后变虚、新的从近处落定（样式见 app.css 的 view-transition）。
 *  只在电脑上、浏览器支持、没有要求减少动态效果时用；别的情况直接换 */
const canTurn = () => !!document.startViewTransition && !document.hidden && matchMedia('(min-width:861px) and (prefers-reduced-motion:no-preference)').matches
async function turn(on, paint) {
  if (!on) return paint()
  const root = document.documentElement; root.classList.add('vt')
  const t = document.startViewTransition(() => { paint(); going = { t, at: performance.now() } })
  t.ready.catch(() => {}) // 被下一次换页或一次点击打断不算出错
  t.finished.catch(() => {}).finally(() => { if (going?.t === t) going = null; root.classList.remove('vt') })
  await t.updateCallbackDone.catch((e) => { root.classList.remove('vt'); throw e })
}
/** 转场进行中浏览器不让点页面里的东西。人一动手就立刻收场，落定后把这一下补点在指的地方；刚换页的头 150 毫秒不补，那多半是连点 */
let going = null
function hurry(e) {
  if (!going) return
  const { t, at } = going; going = null; t.skipTransition()
  if (e.type !== 'pointerdown' || e.button || performance.now() - at < 150) return
  const { clientX: x, clientY: y } = e
  t.finished.catch(() => {}).then(() => requestAnimationFrame(() => { const el = document.elementFromPoint(x, y); if (!el || el === document.documentElement || el === document.body) return; el.closest('input,textarea,select,[contenteditable]')?.focus(); el.click() }))
}
addEventListener('pointerdown', hurry, true); addEventListener('wheel', hurry, { capture: true, passive: true })
/** 改片名：存下来，页面上的两处片名和浏览器标签页的标题跟着变（空着就叫“未命名影片”） */
const rename = (e) => { const t = e.target.value.trim() || '未命名影片'; save({ title: t }); for (const i of document.querySelectorAll('input.ptitle, .rail .film input')) i.value = t; document.title = document.title.replace(/ · [^·]*$/, ` · ${t}`) }
/** 左侧片子导航：封面、片名、四个阶段；当前阶段展开成步骤，填过的打勾 */
const DONE = { look: (d) => d.medium && d.style_id, say: (d) => (d.ask || '').trim(), type: (d) => d.video_type, medium: (d) => d.medium, style: (d) => d.style_id, length: (d) => d.style_id && d.duration_ms, story: (d) => d.facts.length || Object.keys(d.form).length, people: (d) => d.actors.length, persona: (d) => d.actors.some((a) => a.traits.length || a.goal), ending: (d) => d.story.ending, scenes: (d) => d.scenes.some((s) => s.event), place: (d) => d.scenes.length && d.scenes.every((s) => s.place.name), emotion: (d) => d.shots.some((s) => s.acting.length), lines: (d) => d.lines.length, brief: (d) => d.brief.confirmed_seq > 0, shots: (d) => d.shots.length && d.shots.every((s) => s.still_ok), prompts: (d) => d.prompts.confirmed, cut: (d) => d.timeline.length && d.timeline.every((c) => c.asset) }
function rail(d, id, t, step, href, state, more) {
  const cover = d.shots.find((s) => s.still)?.still || d.scenes.find((s) => s.place.asset)?.place.asset
  const done = (k) => { if (!DONE[k]?.(d)) return null; return h('i', { title: '已填写' }, icon('check', 14)) }
  return h('aside', { class: 'rail' }, h('div', { class: 'flex nw' }, logo(), h('span', { class: 'right' }), talkTo(true), allBtn(), more), h('div', { class: 'film' }, cover && img(cover, '', '', 640), h('div', {}, h('input', { value: d.title, 'aria-label': '片名', maxlength: 60, onchange: rename }), h('p', {}, [d.duration_ms && `${sec(d.duration_ms)} 秒`, d.aspect, levelOf(d) !== 'entry' && d.shots.length > 0 && `${d.shots.length} 镜`].filter(Boolean).join('　'), lvTag()))),
    h('nav', { class: 'stages', 'aria-label': '制作阶段' }, tabs().map((x, i) => h('a', { href: href(i), 'aria-current': i === t ? 'page' : null }, x[0]))), h('nav', { class: 'list', 'aria-label': '制作步骤' }, tabs()[t][1]().map(([k, n]) => h('a', { href: `#/p/${id}/${k}`, 'aria-current': k === step ? 'step' : null }, n, done(k) || (SKIP().includes(k) && h('small', {}, '可选'))))), h('div', { class: 'keep' }, [['版本', versions], ['素材', materials], ['另存一份', copyFilm]].map(([n, f]) => h('button', { type: 'button', onclick: act(f) }, n))), state)
}
/** 每一步用哪种版面：scene 满屏画面加胶片条；split 画布加右侧检查器；rev 检查器在前 */
const LAY = { say: 'split', type: 'scene', medium: 'scene', style: 'scene', length: 'split', story: 'split', people: 'split', persona: 'split', ending: 'split', place: 'split', emotion: 'split', lines: 'split', brief: 'split rev', prompts: 'split', models: 'split', quote: 'split', cut: 'split', sound: 'split', export: 'split', positions: 'split', fight: 'split' }
/** 满屏画面：选中的那一项铺满画布，换选项时叠化过去 */
let lastPic = ''
function backdrop(step, d) {
  const c = G.cat.catalog, [l, id] = { type: [c.types, d.video_type], medium: [c.mediums, d.medium], style: [c.styles, d.style_id] }[step], o = find(l, id), pic = (step === 'style' && G.ui.tried?.[id]) || o?.img || { type: 'cover', medium: 'still-1', style: 'still-6' }[step], was = lastPic; lastPic = pic
  // 这张图配了短片的话，铺满的背景就是活的：看得见就放
  const clip = big(pic).startsWith('lib:') ? liveUrl(big(pic).slice(4)) : ''
  return [h('div', { class: 'show-pic' }, was && was !== pic && img(big(was)), h('img', { class: was !== pic ? 'in' : '', src: src(big(pic)), alt: '', 'data-live': clip || null, 'data-live-on': clip ? 'view' : null, 'data-live-loop': clip ? '' : null })), o && h('div', { class: 'show-name' }, h('b', {}, o.name), o.words && o.words !== o.name && h('p', {}, o.words))]
}
// 每一步要先取的数据
const P = (x) => () => get(`/projects/${G.p.id}/${x}`)
const NEEDS = { say: { derive: 1 }, ending: { derive: 1 }, scenes: { derive: 1 }, fight: { derive: 1 }, lines: { derive: 1, extra: async () => ({ voices: await voiceList() }) }, brief: { derive: 1, extra: () => (G.p.doc.shots.length ? false : llm()) }, timing: { derive: 1 }, shots: { derive: 1 }, prompts: { derive: 1 }, models: { derive: 1, extra: async () => { const [m, jobs] = await Promise.all([P('models')(), P('jobs')()]); return { ...m, jobs } } }, progress: { extra: P('jobs') }, cut: { derive: 1 }, sound: { derive: 1, extra: () => get('/audio-ready').catch(() => ({})) }, export: { derive: 1, extra: P('exports') } }

// ---------- 设置与管理 ----------
/** 改自己的密码，或由管理员替成员重设 */
async function password(u) {
  const own = u.id === G.me.id, v = { old: '', password: '' }
  if (await modal(own ? '修改密码' : `重设“${u.name}”的密码`, h('div', {}, own && field('现在的密码', '', (x) => (v.old = x), { type: 'password', auto: 'current-password' }), field('新密码（至少 8 位）', '', (x) => (v.password = x), { type: 'password' }), h('p', { class: 'dim small' }, own ? '改完后，其他设备需要重新登录。' : '改完后请把新密码告诉对方，对方已登录的设备会退出。')), [['取消', false], ['保存', () => post(`/users/${u.id}/password`, v), 'p']])) toast('密码已更新。')
}
async function renameUser(u) {
  const own = u.id === G.me.id; let v = u.name
  if (await modal(own ? '修改用户名' : `给“${u.name}”改名`, h('div', {}, field('用户名', u.name, (x) => (v = x), { max: 40, auto: 'off', focus: 1 }), h('p', { class: 'dim small' }, own ? '以后要用新名字登录。' : '改完后请告诉对方，以后要用新名字登录。')), [['取消', false], ['保存', () => (v.trim() ? api('PATCH', `/users/${u.id}`, { name: v.trim() }) : (toast('请填写用户名。', true), false)), 'p']])) { toast('用户名已更新。'); G.me = (await get('/me')).user || G.me; route() }
}
/** 从中转站目录里挑一组模型，按勾选先后排序 */
async function pickModels(title, list, val) {
  let v = [...(val || [])], q = ''; const box = h('div', { style: 'max-height:52vh;overflow:auto' })
  const many = list.length > 6
  const draw = () => { const l = list.filter((m) => !q || (m.name + m.id).toLowerCase().includes(q)); box.replaceChildren(...(l.length ? l.map((m) => h('button', { type: 'button', role: 'checkbox', 'aria-checked': String(v.includes(m.id)), class: 'row pickm' + (v.includes(m.id) ? ' on' : ''), title: m.id, onclick: () => { v = v.includes(m.id) ? v.filter((x) => x !== m.id) : [...v, m.id]; draw() } }, h('i', { class: 'dot sq', 'aria-hidden': 'true' }), h('span', {}, m.name, h('span', { class: 'dim small' }, m.note || m.id)), m.cost && h('span', { class: 'hint' }, m.cost))) : [h('p', { class: 'dim', style: 'margin:18px 2px' }, list.length ? '没有名字对得上的模型。' : '中转站里还没有这一类模型。')])) }
  draw(); return await modal(`选${title}模型`, h('div', {}, many && h('input', { type: 'search', placeholder: '搜索模型', 'aria-label': '搜索模型', style: 'margin-bottom:10px', oninput: (e) => { q = e.target.value.trim().toLowerCase(); draw() } }), box, h('p', { class: 'dim small', style: 'margin:12px 2px 0' }, '可以选几个，生成时再从里面挑。')), [['取消', null], ['确定', () => { val.splice(0, val.length, ...v); return true }, 'p']], many)
}
// 工作室那几项里，按用途列的（其余是按模型名列的）
const USE = /^(配音|改视频|放大)/
/** 设置页里“活的画面”那张卡：随附图各配一段短片，做不做、做多少由管理员定，先看价格。
 *  它自己取状态、自己刷新，制作过程中不会把页面上别处正在填的东西冲掉 */
function liveBox() {
  const box = h('div', { class: 'card' }, h('h2', {}, '活的画面'), h('p', { class: 'dim' }, '正在读取…')), grid = h('div', { class: 'lv-grid' }); let lv = null, tier = '', timer = 0, was = false
  const load = async () => { try { lv = await get('/live') } catch { return } if (was && !box.isConnected) return; was = true; tier ||= lv.tier || ''; draw(); clearTimeout(timer); const busy = lv.queued + lv.running > 0; if (busy) timer = setTimeout(load, 4000); if (busy || box.dataset.busy) get('/me').then((m) => syncLive(m.live), () => {}); box.dataset.busy = busy ? '1' : '' }
  const send = async (m, path, body) => { lv = await api(m, path, body); load() }
  const each = () => (lv.tiers.find((t) => t.id === tier) || { each: lv.each }).each
  /** 按页面上写的这个价去做；价格刚变过的话服务端不会开始，把新价格取回来再让人看一遍 */
  const start = (what, e, t) => send('POST', '/live', { ...what, tier: t, each: e ?? undefined }).catch((x) => { if (x.code === 'price') load(); throw x })
  // 逐张查看：每张图现在的样子（有短片的会自己放），哪张动得不满意就单独重做
  const redo = async (it) => { const e = each(), t = tier; if (await confirm(it.v ? '重做这一张？' : '做这一张？', `${it.unsure ? `上一次可能已经扣了积分，${ASK()}。` : ''}${e != null ? `约 ${e} 积分` : '价格以中转站结算为准'}，由中转站扣除。${it.v ? '新的做好以后才会换掉现在这一段。' : ''}`, it.v ? '重做' : '开始做')) await start({ names: [it.name] }, e, t) }
  const fill = () => grid.replaceChildren(...lv.items.map((it) => h('div', { class: 'lv-tile' }, h('img', { src: `/img/md/${it.name}.webp`, alt: '', loading: 'lazy', 'data-live': it.v ? `/live/${it.name}.s.mp4?v=${it.v}` : null, 'data-live-loop': it.v ? '' : null }),
    (it.st || !it.v) && h('span', { class: 'tag', title: it.error || null }, { running: '正在做', queued: '排队中', failed: it.unsure ? '要先核对' : '没做成' }[it.st] || '还没做'), !lv.why && !['running', 'queued'].includes(it.st) && btn(it.v ? '重做' : '做这一张', () => redo(it), 's'))))
  const draw = () => {
    fill()
    const bad = lv.failed.filter((x) => !x.unsure), odd = lv.failed.filter((x) => x.unsure)
    const busy = lv.queued + lv.running > 0, price = h('span', {}), cost = () => price.replaceChildren(each() != null ? `每段约 ${each()} 积分` : '以中转站结算为准')
    const make = (which, n) => async () => { const e = each(), t = tier; if (await confirm(`做 ${n} 段短片？`, `用 ${lv.model}${t ? `（${t}）` : ''}，照着每张图生成一段。${e != null ? `每段约 ${e} 积分，共约 ${Math.round(e * n * 100) / 100} 积分` : '价格以中转站结算为准'}，由中转站扣除。做的时候可以离开这个页面。`, '开始做')) await start({ which }, e, t) }
    // replaceChildren 会把 false、null 当成字写到页面上，所以先滤掉没有的那几行
    box.replaceChildren(...[h('h2', {}, '活的画面'), h('p', { class: 'dim' }, '首页的画面墙、挑类型和画风的卡片和它们铺满整屏的背景，可以各配一段几秒的短片：由中转站里的视频模型照着原图生成，做好以后这些地方就是会动的画面，所有访客都看得到。'),
      kv('已经做好', `${lv.ready} / ${lv.total} 张`), busy && kv('正在做', [lv.running && `${lv.running} 段在中转站`, lv.queued && `${lv.queued} 段排队`].filter(Boolean).join('，')), lv.model && kv('用的模型', lv.model),
      lv.model && lv.tiers.length > 1 && h('div', { class: 'kv' }, h('span', {}, '清晰度'), select(lv.tiers.map((t) => [t.id, t.id === '720p' ? '720p（铺满整屏也清楚）' : t.id]), tier, (x) => { tier = x; cost() }, '', '短片清晰度')), lv.model && (cost(), kv('价格', price)),
      lv.why && h('p', { class: 'dim small', style: 'margin-top:12px' }, lv.why), odd.length > 0 && h('p', { class: 'oops' }, `${odd.length} 张要先核对积分：${odd[0].error}成批做的时候会跳过，核对过了在“逐张查看”里单独做。`), bad.length > 0 && h('p', { class: 'oops' }, `${bad.length} 张没做成：${bad[0].error}`),
      h('div', { class: 'flex', style: 'margin-top:14px' }, !lv.why && !busy && lv.ready === 0 && lv.todo.wall > 1 && btn('先做一张看看', make('one', 1), 'p'), !lv.why && lv.todo.wall > 0 && btn(`做首页的 ${lv.todo.wall} 张`, make('wall', lv.todo.wall), !busy && lv.ready === 0 && lv.todo.wall > 1 ? '' : 'p'), !lv.why && lv.todo.all > lv.todo.wall && btn(lv.todo.wall ? `全部 ${lv.todo.all} 张` : `做剩下的 ${lv.todo.all} 张`, make('all', lv.todo.all), lv.todo.wall ? '' : 'p'),
        !lv.why && bad.length > 0 && btn('重做没成的', make('failed', bad.length)), lv.queued > 0 && btn('排队的不做了', () => send('DELETE', '/live')),
        btn('逐张查看', () => modal('逐张查看', h('div', {}, h('p', { class: 'dim small', style: 'margin:0 0 12px' }, '有短片的会自己放。哪一张动得不满意，可以单独重做。'), grid), [['关闭', null]], true)),
        lv.ready > 0 && !busy && btn('全部撤掉', async () => { if (await confirm('撤掉所有短片？', '画面会变回静态图。已经花掉的积分不会退回，以后想要得重新做。', '撤掉')) await send('DELETE', '/live?clips') }))].filter(Boolean))
  }
  load(); return box
}
async function settings() {
  const at = token, [r, me] = await Promise.all([get('/relay'), get('/me')]); if (at !== token || !me.user) return; G.me = me.user; syncLive(me.live)
  const v = { url: r.url || r.home || '', key: '', public: r.public || '', text: r.text ?? null, tts: r.tts ?? null, voices: r.voices || [], videos: r.videos || [], images: r.images || [] }, of = (k) => (r.models || []).filter((m) => m.kind === k), name = (id) => find(r.models, id)?.name || `${id}（中转站已下架）`
  const priced = (m) => (m.cost ? `${m.name}　${m.cost}` : m.name)
  const put = async (x, m) => { const o = await api('PUT', '/relay', x); G.voices = G.llm = null; const auto = [['text', '文本模型'], ['tts', '配音模型']].filter(([k]) => x[k] === null && o[k]).map(([k, n]) => { const m2 = find(o.models, o[k]); return `${n}先用了 ${m2 ? priced(m2) : o[k]}` }); toast((m || (o.on ? `已保存，中转站里有 ${o.models.length} 个模型可用。` : '已断开中转站。')) + (auto.length ? `${auto.join('，')}，不想用可以在下面改成不用。` : '')); if (at === token) settings() }
  const group = (t, k, kind) => h('div', { class: 'pickrow' }, h('h3', {}, t), h('span', { class: v[k].length ? '' : 'dim' }, v[k].map(name).join('、') || '还没有选'), btn('更换', async () => { if (await pickModels(t, of(kind), v[k])) await put(v) }, 's'))
  const lack = (r.studio || []).filter((x) => !x[1]).map((x) => x[0])
  const account = h('div', { class: 'card' }, h('h2', {}, '账号'), kv('用户名', G.me.name), kv('身份', G.me.admin ? '管理员' : '成员'), kv('可用点数', h('a', { href: '#/points' }, `${G.me.points.toLocaleString()} 点`)), h('div', { class: 'flex', style: 'margin-top:16px' }, btn('修改用户名', () => renameUser(G.me), 's'), btn('修改密码', () => password(G.me), 's')))
  const liveCard = G.me.admin && liveBox()
  if (!G.me.admin) return shell('设置', [h('div', { class: 'head' }, h('h1', {}, '设置')), h('div', { class: 'g2' }, account, h('div', { class: 'card' }, h('h2', {}, '模型服务'), h('p', { class: 'dim' }, r.on ? '视频、生图和配音已经接通，由管理员维护。' : '还没有接通。剧本、分镜、分镜预演、剪辑和导出可以照常使用；想生成视频请联系管理员。')))])
  shell('设置', [h('div', { class: 'head' }, h('h1', {}, '设置')), h('div', { class: 'g2' },
    h('div', { class: 'card' }, h('h2', {}, '中转站'), h('p', { class: 'dim' }, '视频、生图、配音和文本都走这里，服务器不需要显卡。'), field('中转站地址', v.url, (x) => (v.url = x.trim())), r.balance != null && kv('中转站余额', `${r.balance} 积分`, 'gold'), field(r.has_key ? '密钥（已保存，不改就留空）' : '密钥', '', (x) => (v.key = x.trim()), { type: 'password' }), field('本站公网地址', v.public, (x) => (v.public = x.trim()), { ph: 'https://film.example.com' }), h('p', { class: 'dim small' }, '中转站要从这个地址下载参考图。不填也能用，但只能靠文字生成：不能参考定妆图和分镜图，同一个角色每句配音的声音也会有出入。链接随机生成，三天后删除。'),
      h('div', { class: 'flex', style: 'margin-top:14px' }, btn(r.on ? '保存并刷新模型' : '接入', () => { if (!v.url) throw new Error('请先填写中转站地址。'); return put(v) }, 'p'), r.on && btn('断开', async () => { if (await confirm('断开中转站？', '会删除保存的密钥。正在生成的任务会查不到结果，已完成的作品不受影响。', '断开')) await put({ url: '' }) }))),
    r.on ? h('div', { class: 'card' }, h('h2', {}, '选用的模型'), group('视频', 'videos', 'video'), group('生图', 'images', 'image'),
      h('h3', {}, '文本'), select([['', '不用，按内置规则理解'], ...of('text').map((m) => [m.id, priced(m)])], v.text || '', (x) => { v.text = x; act(() => put(v))() }, '', '文本模型'), h('p', { class: 'dim small' }, '用于对话追问、结局、分镜描述和助手。助手办一件事要调用好几次，步骤多的能到二三十次；按次收费的模型，每次都会扣。', !v.text && of('text').length > 0 && h('b', { class: 'gold' }, '现在没有选，助手用不了。')),
      h('h3', {}, '配音'), select([['', '不用'], ...of('audio').map((m) => [m.id, priced(m)])], v.tts || '', (x) => { v.tts = x; act(() => put(v))() }, '', '配音模型'), !v.tts && of('audio').length > 0 && h('p', { class: 'dim small' }, h('b', { class: 'gold' }, '现在没有选，影片里的台词配不了音。')), v.tts && [field('另外可用的音色名（用顿号分开）', v.voices.join('、'), (x) => (v.voices = x.split(/[、,，]/).map((y) => y.trim()).filter(Boolean))), h('p', { class: 'dim small' }, find(r.models, v.tts)?.voice?.length ? `模型自带：${find(r.models, v.tts).voice.join('、')}` : '中转站没有列出这个模型的音色，可以把知道的音色名填在上面。'), btn('保存音色', () => put(v), 's')]) : h('div', { class: 'card' }, h('h2', {}, '没有接入时'), h('p', { class: 'dim' }, '剧本、分镜、提示词、分镜预演、剪辑和导出都能照常使用。')),
    account, liveCard,
    h('div', { class: 'card' }, h('h2', {}, '工作室用的模型'), !r.on && h('p', { class: 'dim' }, '接入中转站以后，这里会列出镜头、剪辑、声音、工具和助手各用哪个模型。'), r.on && [h('p', { class: 'dim small' }, '镜头、剪辑、声音、工具和助手都走中转站，用下面这些模型。扣费以中转站为准。'), kv('镜头和图片', (r.studio || []).filter((x) => x[1] && !USE.test(x[0])).map(([a, b]) => (a === b ? a : `${a}（用 ${b}）`).replace(/ /g, '\u00a0')).join('、') || '还没有'), (r.studio || []).filter((x) => x[1] && USE.test(x[0])).map(([a, b]) => kv(a, String(b).replace(/ /g, '\u00a0'))), lack.length > 0 && h('p', { class: 'dim small', style: 'margin-top:16px' }, `中转站里还没有：${lack.join('、')}。在中转站开通后，回来点“保存并刷新模型”。`)]))])
}
async function points() {
  const at = token, v = await get('/ledger'); if (at !== token) return
  const now = new Date().getFullYear(), day = (t) => { const d = new Date(t); return d.toLocaleDateString('zh-CN', { ...(d.getFullYear() === now ? {} : { year: 'numeric' }), month: 'long', day: 'numeric', weekday: 'short' }) }, box = h('div')
  const draw = () => box.replaceChildren(...[...new Set(v.items.map((x) => day(x.at)))].map((d) => h('section', { class: 'ledger' }, h('h2', {}, d), v.items.filter((x) => day(x.at) === d).map((x) => h('div', {}, h('span', {}, x.reason), h('time', {}, new Date(x.at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })), h('b', { class: x.delta > 0 ? 'in' : '' }, `${x.delta > 0 ? '+' : '−'}${Math.abs(x.delta).toLocaleString()}`))))), v.more ? h('p', { style: 'margin-top:26px;text-align:center' }, btn('更早的记录', async () => { const m = await get(`/ledger?before=${v.items.at(-1).id}`); v.items.push(...m.items); v.more = m.more; draw() })) : '')
  draw()
  shell('点数', [h('div', { class: 'purse' }, h('div', {}, h('h1', {}, '可用点数'), h('strong', {}, v.points.toLocaleString())), h('dl', {}, [['累计获得', v.got], ['累计使用', v.used]].map(([k, n]) => h('div', {}, h('dt', {}, k), h('dd', {}, n.toLocaleString()))))), box, h('p', { class: 'dim small', style: 'margin-top:26px' }, '没有做成的会自动退回点数。', G.me.admin ? '点数是本站给成员的额度；工作室里写的“积分”由中转站扣，在设置里看余额。' : '点数不够时，请联系管理员添加。')])
}
/** 画风管理：改名称、画面描述、适用形式和封面，或新增自己的画风 */
async function looks(sel) {
  const at = token, c = (G.cat = await get('/catalog')).catalog; if (at !== token) return
  const l = c.styles, base = sel === 'new' ? { id: '', name: '', words: '', mediums: [], img: '', custom: true } : find(l, sel) || l[0], t = clone(base)
  const was = JSON.stringify(t), to = async (x) => { if (JSON.stringify(t) !== was && !(await confirm('不保存刚才的修改？', `“${t.name || '新画风'}”改过的内容还没有保存。`, '不保存', '继续编辑'))) return; looks(x) }
  const put = async () => { const v = await api('PUT', '/styles', t); toast('已保存，创作时马上能选到。旧影片里选过它的，也会用新的描述。'); return v }
  shell('词库', admin.desk('lexicon', [lexHead('looks'), h('div', { class: 'g12' }, h('div', { class: 'card' }, l.map((x) => h('button', { type: 'button', class: 'row look' + (x.id === t.id ? ' on' : ''), onclick: () => to(x.id) }, img(big(x.img), '', 'thumb'), h('span', {}, x.name, h('span', { class: 'dim small', style: 'display:block' }, x.tag)), h('span', { class: 'hint' }, [x.custom && '自己加的', x.off && '已停用'].filter(Boolean).join('　')))), btn('＋ 新画风', () => to('new'), 's')),
    h('div', { class: 'card' }, t.img && h('div', { class: 'media' }, img(big(t.img), t.name)), h('div', { class: 'flex', style: 'margin-top:12px' }, t.id ? btn('换封面图', async () => { const f = await pickFile(ACCEPT.image); if (!f) return; const dirty2 = JSON.stringify(t) !== was; if (dirty2) await put(); const r = await fetch(`/api/styles/${t.id}/image`, { method: 'POST', headers: { 'x-yy': '1' }, body: f }), v = await r.json().catch(() => ({})); if (!r.ok) throw new Error(v.error || '图片没有传上去，请再试一次。'); toast('封面换好了。'); looks(t.id) }, 's') : h('span', { class: 'dim small' }, '先保存，再上传封面图。')), field('名称', t.name, (v) => (t.name = v), { max: 12, ph: '冷调写实' }), field('画面描述（会写进每个镜头）', t.words, (v) => (t.words = v), { area: 1, rows: 3, max: 120, ph: '低饱和，冷色调，自然光，轻微颗粒' }), h('h3', {}, '适合哪些呈现方式'), chips(c.mediums.filter((m) => m.id !== 'mix').map((m) => [m.id, m.name]), t.mediums, function pick(v) { t.mediums = v; const g = document.querySelectorAll('main .g12 .chips .chip'); c.mediums.filter((m) => m.id !== 'mix').forEach((m, i) => { g[i]?.classList.toggle('on', v.includes(m.id)); g[i]?.setAttribute('aria-checked', String(v.includes(m.id))) }) }, true), check('创作时可以选到', !t.off, (v) => (t.off = !v)), h('div', { class: 'flex', style: 'margin-top:14px' }, btn('保存', async () => looks((await put()).id), 'p'))))]))
}
const lexHead = (at) => h('div', { class: 'head' }, h('h1', {}, '词库'), chips([['terms', '动作和运镜'], ['looks', '画风']], at, (v) => { G.ui.lexTab = v; v === 'looks' ? looks() : lexicon() }))
async function lexicon(sel) {
  if (G.ui.lexTab === 'looks') return looks()
  const at = token, { terms, drafts } = await get('/terms'); if (at !== token) return; const cat = G.cat.groups.flatMap((g) => g.cats.map((c) => [`${g.id}.${c.id}`, `${g.name} › ${c.name}`])); const q = G.ui.lq || '', gc = G.ui.lc || cat[0][0]
  const list = terms.filter((t) => (q ? t.name.includes(q) || t.aliases.some((a) => a.includes(q)) : `${t.group}.${t.cat}` === gc)); for (const x of Object.values(drafts)) if (!terms.some((t) => t.id === x.id) && `${x.group}.${x.cat}` === gc) list.push(x)
  const base = sel === 'new' ? { id: '', v: 0, group: gc.split('.')[0], cat: gc.split('.')[1], cat_name: '', name: '', text: '', aliases: [], scope: '当前角色，当前镜头', conflicts: [], stackable: true, status: 'on', custom: true } : list.find((t) => t.id === sel) || list[0], t = base && clone(drafts[base.id] || base)
  const put = () => api('PUT', '/terms', t)
  const was = JSON.stringify(t), leaveTerm = async (to) => { if (t && JSON.stringify(t) !== was && !(await confirm('不保存刚才的修改？', `“${t.name || '新词条'}”改过的内容还没有保存成草稿。`, '不保存', '继续编辑'))) return; lexicon(to) }
  shell('词库', admin.desk('lexicon', [lexHead('terms'), h('div', { class: 'g12' }, h('div', { class: 'card' }, h('input', { type: 'search', placeholder: '搜索名称或别名', value: q, 'aria-label': '搜索', onchange: (e) => { G.ui.lq = e.target.value; lexicon() } }), h('div', { style: 'margin:10px 0' }, select(cat, gc, (v) => { G.ui.lc = v; G.ui.lq = ''; lexicon() }, '', '分类')), list.map((x) => h('button', { type: 'button', class: 'row tight' + (x.id === t?.id ? ' on' : ''), onclick: () => leaveTerm(x.id) }, x.name, h('span', { class: 'hint' }, [drafts[x.id] && '有草稿', x.status === 'off' && '已停用', `v${x.v}`].filter(Boolean).join('　')))), btn('＋ 新词条', () => leaveTerm('new'), 's')),
    t && h('div', { class: 'card' }, field('用户看到的名称', t.name, (v) => (t.name = v), { max: 20 }), kv('固定编号与版本', t.id ? `${t.id}　v${t.v}` : '保存后生成，不再改变'), h('label', { class: 'f' }, '所属分类'), select(cat, `${t.group}.${t.cat}`, (v) => ([t.group, t.cat] = v.split('.'))), field('写入镜头的动作描述', t.text, (v) => (t.text = v), { area: 1, max: 200 }), field('适用范围', t.scope, (v) => (t.scope = v)), field('别名（用顿号分开）', t.aliases.join('、'), (v) => (t.aliases = v.split(/[、,，]/).map((x) => x.trim()).filter(Boolean))), field('不能同时使用的词（用顿号分开）', t.conflicts.join('、'), (v) => (t.conflicts = v.split(/[、,，]/).map((x) => x.trim()).filter(Boolean))), check('允许和其他词一起选', t.stackable, (v) => (t.stackable = v)), check('在选词面板里显示', t.status !== 'off', (v) => (t.status = v ? 'on' : 'off')), h('div', { class: 'flex', style: 'margin-top:14px' }, btn('保存草稿', async () => { const v = await put(); toast('草稿已保存，还没有发布。'); lexicon(v.id) }), btn('预览并发布', async () => { const v = await put(); const other = terms.find((x) => x.group === v.group && x.id !== v.id); if (await confirm('发布这个词条？', h('div', {}, h('p', { class: 'dim' }, '写进镜头稿时会是这样：'), banner(`角色先${other ? other.text : '站稳'}。随后${v.text}。`), h('p', {}, '新项目用新描述。旧项目保留选词时的原文，用户自己点更新后才会改变。')), '发布')) { await post(`/terms/${v.id}/publish`); G.cat = await get('/catalog'); toast('已发布。') } lexicon(v.id) }, 'p'))))]))
}

// ---------- 路由 ----------
/** 没有这个页面、没有权限、打不开：说清楚，并给出去处 */
function nowhere(title, text, retry) {
  const body = h('div', { class: 'lost' }, h('h1', {}, title), h('p', {}, text), h('div', { class: 'flex' }, retry && btn('再试一次', route, 'p'), h('a', { class: retry ? 'btn' : 'btn p', href: '/#/' }, '回到首页')))
  studio.hide(); app.className = ''; delete app.dataset.step; if (G.me) shell(title, body); else { document.title = `${title} · 一语成影`; app.replaceChildren(body) }
}
/** 首页的两个去处：上面的输入框，下面的影片列表。人已经在首页时也要有反应 */
let spot = ''
const toHome = (at) => { spot = at; if (location.hash.length > 2) location.hash = '#/'; else land() }
const land = () => { const at = spot; spot = ''; if (at === 'say') { scrollTo({ top: 0, behavior: 'smooth' }); $('.say textarea')?.focus({ preventScroll: true }) } else if (at === 'films') $('.below')?.scrollIntoView({ behavior: 'smooth' }) }
const PAGE = { points, settings, bin, lexicon }, ADMIN = ['studio', 'admin', 'members', 'lexicon']
setupAll({ steps: () => tabs().map((t) => [t[0], t[1]()]), versions, materials, copyFilm, logout, start: () => toHome('say'), films: () => toHome('films'), load: async (id) => { if (G.p?.id !== id) { location.hash = `#/p/${id}`; for (let i = 0; i < 80 && G.p?.id !== id; i++) await new Promise((r) => setTimeout(r, 100)); if (G.p?.id !== id) throw new Error('这部影片没有打开，请再试一次。') } }, password: () => password(G.me), rename: () => renameUser(G.me), incognito: () => studio.incognito(), mate: () => (G.me.admin ? (location.hash = '#/studio/chat') : mate.toggle(true)) })
addEventListener('keydown', (e) => { if (studio.allKey(e) && G.me) { e.preventDefault(); all() } }); addEventListener('yy:all', () => all())
admin.setup({ shell, menu, password, rename: renameUser, again: () => route() })
let lastPage = null
async function route(beat) {
  const my = ++token; let slow = 0
  try {
    curtain(); clearTimeout(poll); fresh(); const p = location.hash.slice(2).split('/').filter(Boolean); if (p[0] !== 'studio') studio.hide()
    if (!['/', '/index.html'].includes(location.pathname)) return nowhere('没有这个页面', '地址可能写错了，或者内容已经移走。')
    if (p[0] === 'login') { if (!G.me) mate.drop(); if (G.me) return void location.replace('#/'); return await login() }
    if (!G.me) {
      const m = await get('/me'); if (my !== token) return; syncLive(m.live)
      if (!m.user) { if (!p.length) { landing(); return void scrollTo(0, 0) } return out() }
      if (G.uid && G.uid !== m.user.id) { forget(); unpin(); studio.drop(); mate.drop() } G.cat ||= await get('/catalog'); G.uid = sessionStorage.yy_who = m.user.id; G.me = m.user; $('#toast').classList.remove('shut'); mate.wake({ render: again, logout }); if (my !== token) return
      if (dirty()) flush().catch(() => {}) // 登录过期时没存上的改动，回来接着存
    }
    if (p[0] === 'p' && p[1]) return await project(p[1], p[2])
    await leave(); G.p = null
    if (ADMIN.includes(p[0]) && !G.me.admin) return nowhere('这里只有管理员能用', '需要的话，请让管理员在管理后台里给你开通。')
    if (p[0] === 'members') return void location.replace('#/admin/users') // 旧地址
    if (p.length && !(p[0] === 'admin' ? admin.knows(p) : p[0] === 'studio' ? studio.knows(p[1] || 'projects') : PAGE[p[0]] && p.length === 1)) return nowhere('没有这个页面', '地址可能写错了，或者内容已经移走。')
    app.className = ''; delete app.dataset.step
    if (p[0] === 'studio') { let id = p[2]; try { id = id && decodeURIComponent(id) } catch { /* 地址里的编号写坏了，照原样去找 */ } if (!p[1]) history.replaceState(null, '', '#/studio/projects'); return await studio.open(frame, p[1] || 'projects', id) }
    slow = setTimeout(() => { if (my === token) ($('main') || ($('#app>header.top') && app.appendChild(h('main', {}))))?.replaceChildren(loading()) }, 350) // 从工作室出来时页面上没有正文区，补一个，不然数据慢的时候是一片空白
    G.me = (await get('/me')).user || G.me; if (my !== token) return
    if (!p.length && sessionStorage.yy_go) { sessionStorage.removeItem('yy_go'); if (sessionStorage.yy_line) try { if ((await shoot(sessionStorage.yy_line)) !== false) return } catch (e) { if (e.status === 401) throw e; toast(e.message, true) } } // 登录前写好的那句话，接着开拍；没成的，字还在首页的框里
    const here = p[0] === 'admin' ? p.join('/') : p[0] || '', turned = here !== lastPage; await (p[0] === 'admin' ? admin.open(p, () => my === token) : (PAGE[p[0]] || home)()); if (my === token) { if (turned || p[0] !== 'admin') scrollTo(0, 0); lastPage = here; if (spot && !p.length) land(); if (turned && p[0] && !matchMedia('(prefers-reduced-motion:reduce)').matches) $('main')?.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 360, easing: 'cubic-bezier(.2,.8,.2,1)' }) }
  } catch (e) { if (e.status !== 401 && my === token) { if (beat === true && G.p && $('.work') && (e.net || !e.status || e.status >= 500)) { clearTimeout(poll); poll = setTimeout(() => refresh(true), 5000); return } /* 定时来看一眼的没看成：页面留着，过几秒再看 */ if (e.status !== 404 && !e.net) console.error(e); e.status === 404 ? nowhere('找不到这个内容', '它可能已经删除，或者你没有权限查看。') : nowhere('暂时打不开', e.message, true) } } finally { clearTimeout(slow) }
}
addEventListener('online', () => { if ($('.lost')) route() })
setRender(route)
addEventListener('hashchange', route)
// 助手在对话里做完一步：点数、名字可能变了，顶栏跟着更新
let did = 0
addEventListener('yy:did', (e) => { if (/_(look|word)$/.test(e.detail || '') && G.cat) get('/catalog').then((c) => (G.cat = c), () => {}); clearTimeout(did); did = setTimeout(async () => { try { const u = (await get('/me')).user; if (!u || u.id !== G.me?.id) return; G.me = u; const s = $('header.top > [data-points]'); if (s) s.textContent = `${u.points.toLocaleString()} 点` } catch { /* 下次换页会再取 */ } }, 400) })
route()
