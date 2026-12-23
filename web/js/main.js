// 入口：路由、外框、首页、登录、设置
import { G, $, h, api, get, post, save, flush, leave, forget, take, derive, setRender, onStatus, toast, modal, confirm, btn, link, badge, banner, kv, chips, card, select, check, field, img, src, sec, when, find, act, loading, clone } from './core.js'
import Create, { isAction } from './create.js'
import Make from './make.js'
import { icon, ib, holdFocus } from './core.js'
import { stage } from './scene.js'
const app = $('#app')
const STEP = { ...Create, ...Make }
const TABS = [
  ['创作', () => [['type', '类型'], ['medium', '呈现'], ['style', '画风'], ['length', '时长'], ['story', '故事'], ['paste', '长文'], ['people', '角色'], ['persona', '性格'], ['ending', '主线'], ['scenes', '分场'], ['changes', '变化'], ['place', '场景'], ['emotion', '表演'], ['fight', '动作运镜'], ['lines', '台词'], ['brief', '创作要求']]],
  ['分镜', () => [...(isAction() ? [['positions', '站位'], ['timing', '时间']] : []), ['shots', '画面'], ['prompts', '提示词']]],
  ['生成', () => [['models', '模型'], ['quote', '费用'], ['progress', '进度']]],
  ['剪辑', () => [['cut', '粗剪'], ['sound', '声音字幕'], ['export', '导出']]],
]
const tabOf = (s) => TABS.findIndex((t) => t[1]().some((x) => x[0] === s) || (['positions', 'timing'].includes(s) && t[0] === '分镜'))
const device = () => (innerWidth < 860 ? '手机' : '电脑')
let token = 0, poll = 0
const logo = () => h('a', { class: 'logo', href: '#/' }, h('i', {}, '影'), h('span', {}, '一语成影'))
function menu(items) { const m = h('div', { class: 'menu' }), b = h('button', { class: 'btn s ib', type: 'button', 'aria-label': '更多', title: '更多', 'aria-haspopup': 'true', 'aria-expanded': 'false', onclick: (e) => { e.stopPropagation(); const open = m.children[1]; if (open) { b.setAttribute('aria-expanded', 'false'); return open.remove() } b.setAttribute('aria-expanded', 'true'); m.append(h('div', {}, items.filter(Boolean).map(([t, f]) => typeof f === 'string' ? h('a', { href: f }, t) : link(t, f)))); addEventListener('click', () => { m.children[1]?.remove(); b.setAttribute('aria-expanded', 'false') }, { once: true }) } }, icon('more', 18)); m.onkeydown = (e) => { if (e.key === 'Escape' && m.children[1]) { m.children[1].remove(); b.setAttribute('aria-expanded', 'false'); b.focus() } }; m.append(b); return m }
const mainMenu = () => menu([['点数记录', '#/points'], ['设置', '#/settings'], G.me.admin && ['词库管理', '#/lexicon'], G.me.admin && ['成员', '#/members'], G.me.admin && ['IV Studio 工作室', '/studio/'], ['退出登录', async () => { await leave(); await post('/logout'); forget(); G.me = null; G.ui = {}; location.hash = '#/login' }]])
const shell = (title, body, head = [], foot) => app.replaceChildren(h('header', { class: 'top' }, logo(), title && h('span', { class: 'ptitle' }, title), h('span', { class: 'right' }), G.me && h('span', { class: 'state' }, `${G.me.points} 点`), G.me && mainMenu()), h('main', {}, body), foot || '')

// ---------- 三维首页 ----------
let show = null
const curtain = () => { show?.stop(); show = null }
/** 放一块画布并开演；显卡或浏览器不支持时留一张剧照 */
function open3d(el, o) { curtain(); const w = { stop: () => clearTimeout(t) }, t = setTimeout(() => { if (show !== w || !el.isConnected) return; show = stage(el, o); if (!show) el.classList.add('off') }, 60); show = w } // 先让文字和输入框出来，再搭场景
/** 一句话开拍：建好影片，把这句话当成第一句回答交给对话 */
async function shoot(text) { sessionStorage.removeItem('yy_line'); const v = await post('/projects', text ? { fields: { title: text.replace(/[，。！？,.!?\n].*$/s, '').slice(0, 14) || '未命名影片', video_type: 'film' } } : {}); take(v); G.ui = {}; if (text) take(await post('/chat', { project_id: v.id, text })); location.hash = `#/p/${v.id}/${text ? 'story' : 'type'}` }
const LINES = ['雨夜，末班船开走前，他终于把相机还给了她。', '剑客在云海之上，等一个不会来的对手。', '外婆的面馆明天关门，今晚来了最后一位客人。', '一只橘猫走失三天，回家时带着一座城市的秘密。']
function say(go) {
  const i = h('input', { type: 'text', maxlength: 200, 'aria-label': '写一句话开始拍片', placeholder: LINES[0], value: sessionStorage.yy_line || '', autocomplete: 'off' }); let n = 0
  const t = setInterval(() => { if (!i.isConnected) return clearInterval(t); if (!i.value) i.placeholder = LINES[++n % LINES.length] }, 4200)
  return h('form', { class: 'say', onsubmit: (e) => { e.preventDefault(); act(() => go(i.value.trim()))(e) } }, i, h('button', { class: 'btn p' }, '开拍'))
}
const LINK = [['先看见它', '挑画风，定角色，选场景。每一帧都能单独改，改动会牵连哪些镜头，也会先告诉你。'], ['再让它动起来', '看清费用再确认生成。哪一段不满意，就只重做那一段，其余的留着。'], [['声音、字幕、剪辑，', h('br'), '都在这里'], '电脑上开头，手机上接着做。做完导出成片，还能另存一份竖屏版。']]
function landing() {
  const go = async (x) => { if (x) sessionStorage.yy_line = x; location.hash = '#/login' }, cv = h('canvas', { class: 'sky', 'aria-hidden': 'true' })
  const acts = [h('section', { class: 'act first' }, h('h1', { class: 'title' }, '一句话，', h('br'), '拍成一部电影。'), h('p', { class: 'lead' }, '写下一个念头。分镜、画面、配音和剪辑，一路做到成片。'), say(go)), ...LINK.map(([a, b], i) => h('section', { class: `act side s${i}` }, h('div', {}, h('h2', { class: 'title' }, a), h('p', { class: 'lead' }, b)))), h('section', { class: 'act last' }, h('div', {}, h('h2', { class: 'title' }, '下一部，', h('br'), '是你的。'), btn('开始拍', () => go(''), 'p')))]
  app.className = 'show'; app.replaceChildren(cv, h('header', { class: 'top' }, logo(), h('span', { class: 'right' }), h('a', { class: 'btn s p', href: '#/login' }, '登录')), h('main', { class: 'reel' }, acts))
  // 滚动位置 → 第几幕
  open3d(cv, { at: () => { const y = scrollY; for (let i = acts.length - 1; i >= 0; i--) { const a = acts[i].offsetTop - 1; if (y >= a) { const z = i + 1 < acts.length ? acts[i + 1].offsetTop - 1 : 0; return i + (z ? Math.min(1, (y - a) / (z - a)) : 0) } } return 0 } })
  document.title = '一语成影 · 一句话，拍成一部电影'
}

// ---------- 登录 ----------
async function login() {
  const setup = (await get('/me')).setup, v = {}
  const go = act(async () => { await api('POST', setup ? '/setup' : '/login', v); G.me = null; location.hash = new URLSearchParams(location.search).get('next') ? '' : '#/'; const n = new URLSearchParams(location.search).get('next'); if (n === '/studio/') location.href = n; else route() })
  const f = h('form', { class: 'card auth glass', onsubmit: (e) => { e.preventDefault(); go() } }, h('a', { class: 'logo', href: '#/', style: 'margin-bottom:16px' }, h('i', {}, '影'), '一语成影'), sessionStorage.yy_line && banner(`登录后接着拍：“${sessionStorage.yy_line}”`), setup && [h('p', {}, '第一次使用，先建一个管理员。'), field('初始化码（在服务器的 data/setup-code.txt 里）', '', (x) => (v.code = x.trim()))], field('用户名', '', (x) => (v.name = x), { max: 40 }), field(setup ? '密码（至少 8 位）' : '密码', '', (x) => (v.password = x), { type: 'password' }), h('button', { class: 'btn p', style: 'width:100%;margin-top:18px' }, setup ? '建立管理员并进入' : '登录'))
  const cv = h('canvas', { class: 'sky', 'aria-hidden': 'true' }); app.className = 'show'; app.replaceChildren(cv, h('main', { class: 'door' }, f)); open3d(cv, { at: () => 0, dim: 0.7, need3d: true })
}

// ---------- 首页 ----------
async function home() {
  G.p = null; const [list, bin] = await Promise.all([get('/projects'), get('/projects?deleted')]); const last = list[0]
  const open = (p) => { location.hash = `#/p/${p.id}/${p.last_step || 'type'}` }, make = async (b) => { const v = await post('/projects', b); take(v); G.ui = {}; location.hash = `#/p/${v.id}/${b.sample ? 'brief' : 'type'}` }
  const row = (p) => h('div', { class: 'pick mine' }, h('button', { type: 'button', style: 'display:block;width:100%;padding:0;border:0;background:none;text-align:left', onclick: () => open(p) }, img(p.cover), h('div', { class: 'cap' }, p.title), h('p', { class: 'sub' }, [p.type, p.medium, `${sec(p.duration_ms)} 秒`].filter(Boolean).join('　'), h('br'), p.active ? h('span', { class: 'mint' }, `${p.active} 段正在生成`) : `${when(p.updated)}${p.last_device ? `在${p.last_device}上编辑` : ''}`)), ib('trash', '移到回收站', async () => { if (await confirm(`移走“${p.title}”？`, '可以在回收站恢复。', '移走')) { await api('DELETE', `/projects/${p.id}`); home() } }))
  const cv = h('canvas', { class: 'sky', 'aria-hidden': 'true' }), hero = h('section', { class: 'hero' }, cv, h('div', { class: 'in' }, h('h1', { class: 'title' }, '今天拍什么？'), say(shoot), last && h('div', { class: 'resume' }, h('span', { class: 'dim' }, `上次做到《${last.title}》`), btn('接着做', () => open(last), 's'))))
  shell('', [hero, h('div', { class: 'below' }, h('div', { class: 'head' }, h('h2', { class: 'title' }, last ? '我的影片' : '还没有影片'), btn('空白开始', () => make({}))), list.length > 0 && h('div', { class: 'grid' }, list.map(row)), h('h2', { class: 'title', style: 'margin-top:64px' }, '从示例开始'), h('div', { class: 'g4' }, G.cat.samples.map(([id, name, sub, i]) => card({ img: i, name, sub }, false, () => make({ sample: id })))), bin.length > 0 && h('details', { style: 'margin-top:26px' }, h('summary', { class: 'dim' }, `回收站（${bin.length}）`), bin.map((p) => h('div', { class: 'kv' }, h('span', {}, p.title), link('恢复', async () => { await api('DELETE', `/projects/${p.id}?restore`); home() })))))])
  app.className = 'home'; open3d(cv, { at: () => 5, covers: [...new Set(list.map((p) => p.cover).filter(Boolean))].map((c) => src(c)), intro: !G.seen }); G.seen = true
}

// ---------- 项目 ----------
const versions = async () => { await flush(); const l = await get(`/projects/${G.p.id}/versions`); await modal('版本', (close) => h('div', {}, h('p', { class: 'dim' }, `正在编辑第 ${G.p.version} 版。恢复旧版前，会先把现在的内容存下来。`), l.map((v) => h('div', { class: 'kv' }, h('span', { style: 'color:var(--text)' }, `第 ${v.version} 版　${v.note}`), h('span', {}, h('span', { class: 'dim small' }, when(v.at) + '　'), link('恢复', async () => { take(await post(`/projects/${G.p.id}/versions/${v.version}/restore`)); close(); route(); toast('已恢复。') })))), !l.length && h('p', {}, '还没有保存过版本。')), [['关闭', null], [`存为第 ${G.p.version} 版`, async () => { take(await post(`/projects/${G.p.id}/versions`, { note: '手动保存' })); toast('已保存。'); route() }, 'p']]) }
async function materials() {
  await flush(); const l = await get(`/projects/${G.p.id}/assets`)
  await modal('本片素材', (close) => h('div', {}, !l.length && h('p', { class: 'dim' }, '还没有上传或生成的素材。'), l.map((a) => h('div', { class: 'kv' }, h('span', { class: 'flex nw', style: 'color:var(--text)' }, a.kind === 'image' && img(a.id, '', 'thumb'), a.name), h('span', { class: 'flex' }, h('span', { class: 'dim small' }, `${(a.size / 1048576).toFixed(1)} MB`), h('a', { href: src(a.id, 1) }, '下载'), link('删除', async () => { const u = await api('DELETE', `/assets/${a.id}`); if (!(await confirm('删除这个素材？', h('div', {}, u.used.length ? [banner('下面这些地方正在使用，删除后会空出来。', true), u.used.map((x) => kv(x.title, x.where.join('；')))] : h('p', {}, '没有地方在使用。'), h('p', { class: 'dim' }, '文件会从服务器删除，不能恢复。已经导出的成片不受影响。')), '删除'))) return; await api('DELETE', `/assets/${a.id}?confirm`); take(await get(`/projects/${G.p.id}`)); close(); route(); materials() }))))), [['关闭', null]], true)
}
async function project(id, step) {
  const my = ++token
  if (G.p?.id !== id) { await leave(); G.ui = {}; app.replaceChildren(loading()); take(await get(`/projects/${id}`)); if (my !== token) return }
  if (!STEP[step]) step = 'type'
  const d = G.p.doc; if (d.last_step !== step && step !== 'quote') save({ last_step: step, last_device: device() }, 1500)
  let ex = null, dv = null
  const probe = NEEDS[step] || {}
  if (probe.extra || probe.derive) { if (app.dataset.step !== step) { const m = $('main'); if (m) m.replaceChildren(loading()) } ;[dv, ex] = await Promise.all([probe.derive ? derive() : null, probe.extra ? probe.extra() : null]); if (my !== token) return }
  const v = STEP[step](dv, ex), t = tabOf(step), same = app.dataset.step === step + id, y = same ? scrollY : 0, chat = $('.chatlog')?.scrollTop
  const sts = [h('span', { class: 'state', role: 'status' }), h('span', { class: 'state' })], [st, st2] = sts
  const foot = h('footer', { class: 'bar' }, h('span', { class: 'st' }, v.status || ''), v.more && btn(v.more[0], v.more[1]), v.back && btn(v.back[0], v.back[1]), v.next && h('button', { class: 'btn p', type: 'button', disabled: v.next[2], onclick: act(v.next[1]) }, v.next[0]))
  const first = (i) => TABS[i][1]()[0][0]
  const href = (i) => `#/p/${id}/${i === 1 ? 'shots' : i === 2 && G.ui.job ? 'progress' : first(i)}`, more = () => menu([['保存与恢复版本', versions], ['本片素材', materials], ['另存一份', async () => { await flush(); const n = await post(`/projects/${id}/fork`, {}); location.hash = `#/p/${n.id}/${step}`; toast('已另存一份，原片没有改动。') }], ['我的影片', '#/'], ['设置', '#/settings'], G.me.admin && ['IV Studio 工作室', '/studio/']])
  const lay = LAY[step] || '', inspY = same ? $('.insp')?.scrollTop || 0 : 0
  const back = holdFocus()
  const railY = $('.rail .list')?.scrollTop || 0
  app.replaceChildren(h('div', { class: `work ${lay}`, style: `--mood:url(/img/${(find(G.cat.catalog.styles, d.style_id) || find(G.cat.catalog.mediums, d.medium) || {}).img || 'cover'}.jpg)` }, rail(d, id, t, step, href, st2, more()), h('header', { class: 'top' }, logo(), h('span', { class: 'dim slash' }, '/'), h('input', { class: 'ptitle', value: d.title, 'aria-label': '片名', maxlength: 60, onchange: (e) => save({ title: e.target.value.trim() || '未命名影片' }) }), h('nav', { class: 'tabs' }, TABS.map((x, i) => h('a', { href: href(i), 'aria-current': i === t ? 'page' : null }, x[0]))), st, more()), h('div', { class: 'steps' }, TABS[t][1]().map(([k, n]) => h('a', { href: `#/p/${id}/${k}`, 'aria-current': k === step ? 'step' : null }, n))), h('main', {}, h('div', { class: 'head' }, h('h1', { class: v.title[0] === '“' ? 'q' : '' }, v.title), v.head), lay === 'scene' && backdrop(step, d), v.body), foot))
  const two = lay.startsWith('split') && [...$('main').children].find((e) => e.matches('.g12,.g21,.g2')); if (two) { const i = lay.endsWith('rev') ? two.firstElementChild : two.lastElementChild; i.classList.add('insp'); i.scrollTop = inspY } else if (lay.startsWith('split')) $('.work').className = 'work'
  app.className = 'hastabs'; app.dataset.step = step + id; if (!same && !matchMedia('(prefers-reduced-motion:reduce)').matches) $('main').animate([{ opacity: 0 }, { opacity: 1 }], { duration: 380, easing: 'cubic-bezier(.2,.8,.2,1)' })
  onStatus((s) => { for (const e of sts) if (e.isConnected || !e.dataset.on) { e.dataset.on = 1; e.dataset.s = s; e.replaceChildren(h('b', {}, s === 'saving' ? h('i', { class: 'pulse' }) : icon(s === 'ok' ? 'check' : 'alert', 14)), h('span', {}, { ok: '草稿已保存', saving: '正在保存', bad: '还没保存，正在重试' }[s])) } })
  back(); scrollTo(0, y); const rn = $('.rail .list'); if (rn) { rn.scrollTop = railY; $('.rail [aria-current=step]')?.scrollIntoView({ block: 'nearest' }) } const log = $('.chatlog'); if (log) log.scrollTop = 1e9; $('.steps [aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' }); document.title = `${v.title} · ${d.title}`
  clearTimeout(poll); if (v.poll) poll = setTimeout(() => { if (!$('dialog[open]')) route(); else poll = setTimeout(route, 3000) }, v.poll)
}
/** 左侧片子导航：封面、片名、四个阶段；当前阶段展开成步骤，填过的打勾 */
const DONE = { type: (d) => d.video_type, medium: (d) => d.medium, style: (d) => d.style_id, length: (d) => d.style_id && d.duration_ms, story: (d) => d.facts.length || Object.keys(d.form).length, people: (d) => d.actors.length, persona: (d) => d.actors.some((a) => a.traits.length || a.goal), ending: (d) => d.story.ending, scenes: (d) => d.scenes.some((s) => s.event), place: (d) => d.scenes.length && d.scenes.every((s) => s.place.name), emotion: (d) => d.shots.some((s) => s.acting.length), lines: (d) => d.lines.length, brief: (d) => d.brief.confirmed_seq > 0, shots: (d) => d.shots.length && d.shots.every((s) => s.still_ok), prompts: (d) => d.prompts.confirmed, cut: (d) => d.timeline.length && d.timeline.every((c) => c.asset) }
function rail(d, id, t, step, href, state, more) {
  const cover = d.shots.find((s) => s.still)?.still || d.scenes.find((s) => s.place.asset)?.place.asset
  const done = (k) => { if (!DONE[k]?.(d)) return null; return h('i', { title: '已填写' }, icon('check', 14)) }
  return h('aside', { class: 'rail' }, h('div', { class: 'flex nw' }, logo(), h('span', { class: 'right' }), more), h('div', { class: 'film' }, cover && img(cover, ''), h('div', {}, h('input', { value: d.title, 'aria-label': '片名', maxlength: 60, onchange: (e) => save({ title: e.target.value.trim() || '未命名影片' }) }), h('p', {}, [d.duration_ms && `${sec(d.duration_ms)} 秒`, d.aspect, d.shots.length > 0 && `${d.shots.length} 镜`].filter(Boolean).join('　')))),
    h('nav', { class: 'stages', 'aria-label': '制作阶段' }, TABS.map((x, i) => h('a', { href: href(i), 'aria-current': i === t ? 'page' : null }, x[0]))), h('nav', { class: 'list', 'aria-label': '制作步骤' }, TABS[t][1]().map(([k, n]) => h('a', { href: `#/p/${id}/${k}`, 'aria-current': k === step ? 'step' : null }, n, done(k)))), state)
}
/** 每一步用哪种版面：scene 满屏画面加胶片条；split 画布加右侧检查器；rev 检查器在前 */
const LAY = { type: 'scene', medium: 'scene', style: 'scene', length: 'split', story: 'split', people: 'split', persona: 'split', ending: 'split', place: 'split', emotion: 'split', lines: 'split', brief: 'split rev', prompts: 'split', models: 'split', quote: 'split', cut: 'split', sound: 'split', export: 'split', positions: 'split', fight: 'split' }
/** 满屏画面：选中的那一项铺满画布，换选项时叠化过去 */
let lastPic = ''
function backdrop(step, d) {
  const c = G.cat.catalog, [l, id] = { type: [c.types, d.video_type], medium: [c.mediums, d.medium], style: [c.styles, d.style_id] }[step], o = find(l, id), pic = o?.img || { type: 'cover', medium: 'still-1', style: 'still-6' }[step], was = lastPic; lastPic = pic
  return [h('div', { class: 'show-pic' }, was && was !== pic && img('lib:' + was), h('img', { class: was !== pic ? 'in' : '', src: src('lib:' + pic), alt: '' })), o && h('div', { class: 'show-name' }, h('b', {}, o.name), o.words && h('p', {}, o.words))]
}
// 每一步要先取的数据
const P = (x) => () => get(`/projects/${G.p.id}/${x}`)
const NEEDS = { fight: { derive: 1 }, lines: { derive: 1, extra: async () => ({ voices: (G.voices ||= await get('/voices').catch(() => ({ voices: [] }))) }) }, brief: { derive: 1 }, timing: { derive: 1 }, shots: { derive: 1 }, prompts: { derive: 1 }, models: { derive: 1, extra: P('models') }, progress: { extra: P('jobs') }, cut: { derive: 1 }, sound: { derive: 1 }, export: { derive: 1, extra: P('exports') } }

// ---------- 设置与管理 ----------
/** 改自己的密码，或由管理员替成员重设 */
async function password(u) {
  const own = u.id === G.me.id, v = { old: '', password: '' }
  if (await modal(own ? '修改密码' : `重设${u.name}的密码`, h('div', {}, own && field('现在的密码', '', (x) => (v.old = x), { type: 'password' }), field('新密码（至少 8 位）', '', (x) => (v.password = x), { type: 'password' }), h('p', { class: 'dim small' }, own ? '改完后，其他设备需要重新登录。' : '改完后请把新密码告诉对方，已登录的设备会退出。')), [['取消', false], ['保存', () => post(`/users/${u.id}/password`, v), 'p']])) toast('密码已更新。')
}
/** 从中转站目录里挑一组模型，按勾选先后排序 */
async function pickModels(title, list, val) {
  let v = [...(val || [])], q = ''; const box = h('div', { style: 'max-height:52vh;overflow:auto' })
  const draw = () => box.replaceChildren(...list.filter((m) => !q || (m.name + m.id).toLowerCase().includes(q)).map((m) => h('button', { type: 'button', role: 'checkbox', 'aria-checked': String(v.includes(m.id)), class: 'row' + (v.includes(m.id) ? ' on' : ''), onclick: () => { v = v.includes(m.id) ? v.filter((x) => x !== m.id) : [...v, m.id]; draw() } }, h('i', { class: 'dot sq', 'aria-hidden': 'true' }), h('span', {}, m.name, h('br'), h('span', { class: 'dim small' }, m.id)), h('span', { class: 'hint' }, m.note || '', m.cost > 0 && h('div', {}, `基础价 ${m.cost}`)))))
  draw(); return await modal(title, h('div', {}, h('input', { type: 'search', placeholder: '搜索模型', 'aria-label': '搜索模型', oninput: (e) => { q = e.target.value.trim().toLowerCase(); draw() } }), box), [['取消', null], ['确定', () => { val.splice(0, val.length, ...v); return true }, 'p']], true)
}
async function settings() {
  const [r, me] = await Promise.all([get('/relay'), get('/me')]); G.me = me.user
  const v = { url: r.url || r.home || '', key: '', public: r.public || '', text: r.text || '', tts: r.tts || '', voices: r.voices || [], videos: r.videos || [], images: r.images || [] }, of = (k) => (r.models || []).filter((m) => m.kind === k), name = (id) => find(r.models, id)?.name || `${id}（中转站已下架）`
  const put = async (x, m) => { const o = await api('PUT', '/relay', x); toast(m || (o.on ? `已保存，中转站里有 ${o.models.length} 个模型可用。` : '已断开中转站。')); G.voices = null; settings() }
  const group = (t, k, kind) => [h('h3', {}, t), h('div', { class: 'chips' }, v[k].map((i) => badge(name(i))), !v[k].length && h('span', { class: 'dim' }, '还没有选'), link('选择', async () => { if (await pickModels(t, of(kind), v[k])) await put(v) }))]
  const account = h('div', { class: 'card' }, h('h2', {}, '账号'), h('p', {}, G.me.name, '　', link('修改密码', () => password(G.me))))
  if (!G.me.admin) return shell('设置', [h('div', { class: 'head' }, h('h1', {}, '设置')), h('div', { class: 'card' }, h('h2', {}, '模型服务'), h('p', { class: 'dim' }, r.on ? '已接入中转站，由管理员维护。' : '还没有接入中转站，请联系管理员。')), account])
  shell('设置', [h('div', { class: 'head' }, h('h1', {}, '设置')), h('div', { class: 'g2' },
    h('div', { class: 'card' }, h('h2', {}, '中转站'), h('p', { class: 'dim' }, '视频、生图、配音和文本都走这里，服务器不需要显卡。'), field('中转站地址', v.url, (x) => (v.url = x.trim())), r.balance != null && kv('中转站余额', `${r.balance} 积分`, 'gold'), field(r.has_key ? '密钥（已保存，不改就留空）' : '密钥', '', (x) => (v.key = x.trim()), { type: 'password' }), field('本站公网地址', v.public, (x) => (v.public = x.trim()), { ph: 'https://film.example.com' }), h('p', { class: 'dim small' }, '中转站要从这个地址下载参考图。不填也能用，但只能靠文字生成，不能参考定妆图和分镜图。链接随机生成，三天后删除。'),
      h('div', { class: 'flex', style: 'margin-top:14px' }, btn(r.on ? '保存并刷新模型' : '接入', () => put(v), 'p'), r.on && btn('断开', async () => { if (await confirm('断开中转站？', '会删除保存的密钥。正在生成的任务会查不到结果，已完成的作品不受影响。', '断开')) await put({ url: '' }) }))),
    r.on ? h('div', { class: 'card' }, h('h2', {}, '选用的模型'), group('视频', 'videos', 'video'), group('生图', 'images', 'image'),
      h('h3', {}, '文本'), select([['', '不用，按内置规则理解'], ...of('text').map((m) => [m.id, m.name])], v.text, (x) => { v.text = x; act(() => put(v))() }, '', '文本模型'), h('p', { class: 'dim small' }, '用于对话追问、结局和分镜描述。'),
      h('h3', {}, '配音'), select([['', '不用'], ...of('audio').map((m) => [m.id, m.name])], v.tts, (x) => { v.tts = x; act(() => put(v))() }, '', '配音模型'), v.tts && [field('另外可用的音色名（用顿号分开）', v.voices.join('、'), (x) => (v.voices = x.split(/[、,，]/).map((y) => y.trim()).filter(Boolean))), h('p', { class: 'dim small' }, find(r.models, v.tts)?.voice?.length ? `模型自带：${find(r.models, v.tts).voice.join('、')}` : '中转站没有列出这个模型的音色，可以把知道的音色名填在上面。'), btn('保存音色', () => put(v), 's')]) : h('div', { class: 'card' }, h('h2', {}, '没有接入时'), h('p', { class: 'dim' }, '剧本、分镜、提示词、分镜预演、剪辑和导出都能照常使用。')),
    account,
    h('div', { class: 'card' }, h('h2', {}, 'IV Studio 工作室'), h('p', {}, h('a', { class: 'btn', href: '/studio/', target: '_blank' }, '打开工作室')), r.on && [h('p', { class: 'dim small' }, '工作室的云端生成也走中转站，用同型号的模型：'), (r.studio || []).map(([a, b]) => kv(a, b || '中转站没有，不能用', b ? '' : 'dim'))], h('p', { class: 'dim small' }, '本地模型、LoRA 训练和本地配音需要显卡，这里用不了。')))])
}
async function points() { const v = await get('/ledger'); shell('点数', [h('div', { class: 'head' }, h('h1', {}, `还有 ${v.points} 点`)), h('div', { class: 'card' }, v.items.map((x) => kv(`${new Date(x.at).toLocaleString('zh-CN')}　${x.reason}`, `${x.delta > 0 ? '+' : ''}${x.delta}`, x.delta > 0 ? 'mint' : '')))]) }
async function members() {
  const l = await get('/users'), n = { admin: false }
  shell('成员', [h('div', { class: 'head' }, h('h1', {}, '成员')), h('div', { class: 'g21' }, h('div', { class: 'card' }, l.map((u) => h('div', { class: 'kv' }, h('span', { style: 'color:var(--text)' }, u.name, u.admin && h('span', { class: 'badge', style: 'margin-left:8px' }, '管理员')), h('span', {}, `${u.points} 点　`, link('调整点数', async () => { let p = 0; if (await modal(`调整${u.name}的点数`, field('增加多少（负数为扣减）', '', (x) => (p = +x), { type: 'number' }), [['取消', false], ['确认', () => post(`/users/${u.id}/points`, { points: p }), 'p']])) members() }), '　', link(u.id === G.me.id ? '修改密码' : '重设密码', () => password(u)))))), h('div', { class: 'card' }, h('h2', {}, '添加成员'), field('用户名', '', (x) => (n.name = x)), field('初始密码（至少 8 位）', '', (x) => (n.password = x), { type: 'password' }), check('设为管理员（能进工作室、改中转站设置）', false, (x) => (n.admin = x)), btn('添加', async () => { await post('/users', n); toast('已添加。'); members() }, 'p')))])
}
async function lexicon(sel) {
  const { terms, drafts } = await get('/terms'), cat = G.cat.groups.flatMap((g) => g.cats.map((c) => [`${g.id}.${c.id}`, `${g.name} › ${c.name}`])); const q = G.ui.lq || '', gc = G.ui.lc || cat[0][0]
  const list = terms.filter((t) => (q ? t.name.includes(q) || t.aliases.some((a) => a.includes(q)) : `${t.group}.${t.cat}` === gc)); for (const x of Object.values(drafts)) if (!terms.some((t) => t.id === x.id) && `${x.group}.${x.cat}` === gc) list.push(x)
  const base = sel === 'new' ? { id: '', v: 0, group: gc.split('.')[0], cat: gc.split('.')[1], cat_name: '', name: '', text: '', aliases: [], scope: '当前角色，当前镜头', conflicts: [], stackable: true, status: 'on', custom: true } : list.find((t) => t.id === sel) || list[0], t = base && clone(drafts[base.id] || base)
  const put = () => api('PUT', '/terms', t)
  shell('词库管理', [h('div', { class: 'head' }, h('h1', {}, '维护可勾选的创作词'), badge('内容管理后台')), h('div', { class: 'g12' }, h('div', { class: 'card' }, h('input', { type: 'search', placeholder: '搜索名称或别名', value: q, 'aria-label': '搜索', onchange: (e) => { G.ui.lq = e.target.value; lexicon() } }), h('div', { style: 'margin:10px 0' }, select(cat, gc, (v) => { G.ui.lc = v; G.ui.lq = ''; lexicon() }, '', '分类')), list.map((x) => h('button', { type: 'button', class: 'row' + (x.id === t?.id ? ' on' : ''), onclick: () => lexicon(x.id) }, x.name, h('span', { class: 'hint' }, [drafts[x.id] && '有草稿', x.status === 'off' && '已停用', `v${x.v}`].filter(Boolean).join('　')))), btn('＋ 新词条', () => lexicon('new'), 's')),
    t && h('div', { class: 'card' }, field('用户看到的名称', t.name, (v) => (t.name = v), { max: 20 }), kv('固定编号与版本', t.id ? `${t.id}　v${t.v}` : '保存后生成，不再改变'), h('label', { class: 'f' }, '所属分类'), select(cat, `${t.group}.${t.cat}`, (v) => ([t.group, t.cat] = v.split('.'))), field('写入镜头的动作描述', t.text, (v) => (t.text = v), { area: 1, max: 200 }), field('适用范围', t.scope, (v) => (t.scope = v)), field('别名（用顿号分开）', t.aliases.join('、'), (v) => (t.aliases = v.split(/[、,，]/).map((x) => x.trim()).filter(Boolean))), field('不能同时使用的词（用顿号分开）', t.conflicts.join('、'), (v) => (t.conflicts = v.split(/[、,，]/).map((x) => x.trim()).filter(Boolean))), check('允许和其他词一起选', t.stackable, (v) => (t.stackable = v)), check('在选词面板里显示', t.status !== 'off', (v) => (t.status = v ? 'on' : 'off')), h('div', { class: 'flex', style: 'margin-top:14px' }, btn('保存草稿', async () => { const v = await put(); toast('草稿已保存，还没有发布。'); lexicon(v.id) }), btn('预览并发布', async () => { const v = await put(); const other = terms.find((x) => x.group === v.group && x.id !== v.id); if (await confirm('发布这个词条？', h('div', {}, h('p', { class: 'dim' }, '写进镜头稿时会是这样：'), banner(`角色先${other ? other.text : '站稳'}。随后${v.text}。`), h('p', {}, '新项目用新描述。旧项目保留选词时的原文，用户自己点更新后才会改变。')), '发布')) { await post(`/terms/${v.id}/publish`); G.cat = await get('/catalog'); toast('已发布。') } lexicon(v.id) }, 'p'))))])
}

// ---------- 路由 ----------
async function route() {
  try {
    curtain(); const p = location.hash.slice(2).split('/').filter(Boolean)
    if (p[0] === 'login') { if (G.me) return void (location.hash = '#/'); return await login() }
    if (!G.me) { const m = await get('/me'); if (!m.user) { if (!p.length && !new URLSearchParams(location.search).get('next')) { token++; clearTimeout(poll); landing(); return void scrollTo(0, 0) } return void (location.hash = '#/login') } if (G.uid && G.uid !== m.user.id) forget(); G.uid = m.user.id; G.me = m.user; G.cat = await get('/catalog') }
    if (p[0] === 'p' && p[1]) return await project(p[1], p[2])
    token++; clearTimeout(poll); app.className = ''; delete app.dataset.step; await leave(); if (!p.length || p[0] === 'settings') G.me = (await get('/me')).user || G.me; G.p = null
    if (!p.length && sessionStorage.yy_line) return await shoot(sessionStorage.yy_line)
    await ({ points, settings, ...(G.me.admin ? { members, lexicon } : {}) }[p[0]] || home)(); scrollTo(0, 0); document.title = '一语成影'
  } catch (e) { if (e.status !== 401) { console.error(e); app.replaceChildren(h('div', { class: 'loading' }, h('p', {}, e.message), h('p', {}, h('a', { href: '#/' }, '回到首页'), '　', link('再试一次', route)))) } }
}
setRender(route)
// 卡片跟着指针微微倾斜
if (matchMedia('(hover:hover) and (prefers-reduced-motion:no-preference)').matches) { let on = null; addEventListener('pointermove', (e) => { const c = e.target.closest?.('.pick'); if (on && on !== c) { on.style.removeProperty('--rx'); on.style.removeProperty('--ry') } on = c; if (!c || c.disabled) return; const b = c.getBoundingClientRect(), x = (e.clientX - b.left) / b.width, y = (e.clientY - b.top) / b.height, k = Math.min(1, 260 / b.width) * 5; c.style.setProperty('--ry', `${(x - 0.5) * k}deg`); c.style.setProperty('--rx', `${(0.5 - y) * k}deg`) }, { passive: true }) }
addEventListener('hashchange', route)
route()
