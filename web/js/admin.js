// 管理后台：概览、普通用户、平台用户、生成记录、积分流水、充值订单、模型、日志。词库也归在这一栏里，页面本身在 main.js
import { G, h, api, get, post, toast, modal, confirm, btn, link, badge, kv, chips, select, field, act, loading, icon, bytes } from './core.js'
import { copy as toClip } from './create.js'
import { GEL, topper, stat, ava, ktag, coin, hd, prop, kvi } from './art.js'
import { mlogo } from './lens.js'
/** 每一页：名字、颜色、图标、页头上的实物、归在哪一组、实物放多大（不写就铺满）。最前面的也是权限的名字；“平台用户”只有管理员能进 */
const NAV = [['overview', '概览', 'blue', 'chart', 'sheet', ''], ['users', '普通用户', 'red', 'users', 'seats', '用户', 'auto 170%'], ['staff', '平台用户', 'rose', 'shield', 'chair', '用户', 'auto 146%'], ['records', '生成记录', 'teal', 'film', 'cabinet', '记录'], ['points', '积分流水', 'amber', 'coins', 'tokens', '记录'], ['pays', '充值订单', 'green', 'ticket', 'ticket', '记录', 'auto 160%'], ['models', '模型', 'violet', 'lens', 'camera', '平台'], ['lexicon', '词库', 'orange', 'marks', 'marks', '平台'], ['logs', '日志', 'sand', 'page', 'paste', '平台']]
/** 不是看哪一页，而是能做哪件事的两项 */
const DO = [['manage', '管账号', 'blue', 'key', '添加、停用、改名、写备注、重设密码'], ['grant', '调整积分', 'amber', 'coins', '给普通用户加减积分']]
/** 有没有这一项权限：管理员什么都有 */
export const can = (k) => !!G.me?.admin || !!G.me?.desk?.includes(k)
const addr = (k) => (k === 'lexicon' ? '#/lexicon' : `#/admin/${k}`)
/** 这个人在后台能进的几页：[名字, 标题, 地址]。一页也没有的，菜单里不出现管理后台 */
export const pages = () => NAV.filter(([k]) => can(k)).map(([k, n]) => [k, n, addr(k)])
/** 后台一页的页头 */
export const cover = (k, ...ops) => { const [, n, c, ic, p, , fit] = NAV.find((x) => x[0] === k), e = topper(c, ic, n, p, '', ...ops); if (fit) e.style.setProperty('--fit', fit); return e }
/** main.js 给的：外框、菜单、改名和改密码的弹窗、重画本页 */
let M = {}
export const setup = (m) => (M = m)
/** 每一页选过的筛选和页码：刷新、点进去再回来都还在，退出登录时清掉。~ 开头的是一个人的页面里那几张表 */
let F = {}; try { F = JSON.parse(sessionStorage.yy_desk || '{}') } catch { /* 存坏了就当没有 */ }
const mind = (k, v) => { if (v) F[k] = v; sessionStorage.yy_desk = JSON.stringify(F); return F[k] ||= {} }
/** 选中的人：编号和那一行。翻到别的页也还选着 */
const picked = new Map()
export const drop = () => { F = {}; picked.clear(); sessionStorage.removeItem('yy_desk') }
/** 去一页，带上筛选；已经在那一页的，重画一遍 */
const visit = (hash) => { if (location.hash === hash) M.again(); else location.hash = hash }
const go = (page, f) => { mind(page, { page: 1, ...f }); visit(`#/admin/${page}`) }
const goto = (id, tab, f) => { mind('one', id); mind(`~${tab}`, { page: 1, ...f }); visit(`#/admin/users/${id}/${tab}`) }
/** 重画一块之后，键盘焦点回到原来那个位置；那个按钮不能按了就落到旁边的 */
function keep(box, paint) {
  const at = (e) => e.getAttribute('aria-label') || e.textContent, a = document.activeElement, has = a && a !== document.body && box().contains(a), k = has && at(a), tag = has && a.tagName, all = () => [...box().querySelectorAll('button,a,input,tr[tabindex]')], i = has ? all().filter((e) => at(e) === k).indexOf(a) : -1
  paint(); if (!has || a.isConnected) return
  const l = all().filter((e) => e.tagName === tag && at(e) === k), e = l[i] || l[0], to = e?.disabled ? [...e.parentNode.querySelectorAll('button')].find((x) => !x.disabled) : e; to?.focus({ preventScroll: true })
}
/** 一批人挨个做：一个没成不耽误后面的，最后把没成的人和原因说清楚 */
async function each(l, f, done) {
  const bad = []; for (const u of l) try { await f(u) } catch (e) { if (e.status === 401) throw e; bad.push([u, e.message]) }
  picked.clear(); if (!bad.length) return again(done(l.length))
  for (const [u] of bad) picked.set(u.id, u); await again()
  await modal(bad.length === l.length ? '都没有成功' : `${bad.length} 个人没有成功`, h('div', {}, l.length > bad.length && h('p', { class: 'dim' }, done(l.length - bad.length)), bad.map(([u, m]) => kv(u.name, m)), h('p', { class: 'dim small', style: 'margin-top:14px' }, '没成功的人还选着，可以改一下再试。')), [['知道了', null, 'p']])
}
/** 一个人的页面分成几页：地址、名字、图标、颜色、要哪一项权限 */
const TABS = [['', '概况', 'chart', 'blue', 'users'], ['records', '生成记录', 'film', 'teal', 'records'], ['points', '积分', 'coins', 'amber', 'points'], ['pays', '充值', 'ticket', 'green', 'pays'], ['films', '影片', 'slate', 'violet', 'users'], ['logs', '日志', 'page', 'sand', 'logs']]
export const knows = (p) => p.length === 1 || (NAV.some(([k]) => k === p[1] && k !== 'lexicon') && (p.length === 2 || (p[1] === 'users' && (p.length === 3 || (p.length === 4 && TABS.some(([k]) => k === p[3]))))))
/** 后台页面的外框：左边一列按组分的菜单，右边是内容 */
export const desk = (at, body) => { const me = NAV.find(([k]) => k === at) || NAV[0], l = NAV.filter(([k]) => can(k)), e = h('div', { class: 'desk gel', style: `--gel:${GEL[me[2]]};--pic:url(${prop(me[4])})` }, h('nav', { class: 'desk-nav', 'aria-label': '管理后台' }, [...new Set(l.map((x) => x[5]))].map((g) => [h('b', { 'aria-hidden': 'true' }, g || '管理后台'), l.filter((x) => x[5] === g).map(([k, n, c, ic]) => h('a', { href: addr(k), style: `--c:${GEL[c]}`, 'aria-current': k === at ? 'page' : null }, h('i', { 'aria-hidden': 'true' }, icon(ic, 16)), n))])), h('div', { class: 'desk-body' }, body)); /* 窄屏上菜单和页签是横着的一排：现在这一项滚到中间 */ requestAnimationFrame(() => { for (const n of e.querySelectorAll('.desk-nav,.tabs3')) { const a = n.querySelector('[aria-current]'); if (a) n.scrollLeft += a.getBoundingClientRect().left - n.getBoundingClientRect().left - (n.clientWidth - a.offsetWidth) / 2 } }); return e }

const num = (n) => Number(n || 0).toLocaleString()
const tz = () => new Date().getTimezoneOffset()
const pad = (n) => String(n).padStart(2, '0')
const clock = (t, s) => { const d = new Date(t), y = d.getFullYear() === new Date().getFullYear() ? '' : `${d.getFullYear()}-`; return `${y}${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}${s ? ':' + pad(d.getSeconds()) : ''}` }
const ago = (t) => { if (!t) return '还没来过'; const m = (Date.now() - t) / 60000; return m < 6 ? '刚刚' : m < 60 ? `${Math.floor(m)} 分钟前` : m < 1440 ? `${Math.floor(m / 60)} 小时前` : m < 43200 ? `${Math.floor(m / 1440)} 天前` : new Date(t).toLocaleDateString('zh-CN') }
const took = (r) => { const s = Math.round((r.updated - r.at) / 1000); return r.status === 'running' || r.kind === 'export' || s < 1 ? '' : s < 60 ? `${s} 秒` : `${Math.floor(s / 60)} 分 ${s % 60} 秒` }
const state = (s, t) => h('span', { class: `st-${s}` }, h('i', { 'aria-hidden': 'true' }), t)
const STAGE = { queued: '排队中', submitting: '正在提交', running: '生成中', unknown: '正在核对', done: '完成', failed: '失败', cancelled: '已取消' }
const nobody = (r) => r.name || (/^s_/.test(r.kind) ? '工作室' : '已删除的用户')
/** 表格。窄屏上每行变成一张卡片，列名写在前面 */
function table(cols, rows, open) {
  return h('div', { class: 'tb' }, h('table', {}, h('thead', {}, h('tr', {}, cols.map((c) => h('th', { class: c.c || null, scope: 'col' }, c.t)))), h('tbody', {}, rows.map((r) => h('tr', { class: open ? 'go' : null, tabindex: open ? '0' : null, onkeydown: open && ((e) => { if (e.key === 'Enter' && e.target === e.currentTarget) { e.preventDefault(); open(r) } }), onclick: open && ((e) => { if (e.detail > 1 || performance.now() - (G.shut || -999) < 300) return /* 双击的第二下，或者对话框刚关上那一下，不算点了这一行 */; if (!e.target.closest('button,a,input,.menu') && !String(getSelection())) open(r) }) }, cols.map((c) => h('td', { class: c.c || null, 'data-t': typeof c.t === 'string' ? c.t : null }, c.f(r))))))))
}
const query = (o) => new URLSearchParams(Object.entries({ ...o, tz: tz() }).filter(([, v]) => v !== '' && v != null)).toString()
const RANGE = [['', '全部时间'], ['1', '今天'], ['7', '最近 7 天'], ['30', '最近 30 天'], ['90', '最近 90 天']]

/** 名单、记录、流水、日志共用：上面一排筛选，下面表格和翻页。只重画表格，正在输入的搜索不会丢。
 *  fix：只看一个人的；bare：放在一个人的页面里，不要页头；top：筛选上面的几块数字；bar：选中几行以后出来的那一条；turn：换了筛选；start：一条都没有时给的那个按钮 */
async function browse(key, title, path, { filters, columns, open, sum, empty, live, hint, noun = '记录', unit = '条', fix, bare, top, bar, turn, start, ops = [] }) {
  const f = mind(key); f.page ||= 1; const box = h('div', { class: 'tb-box' }, loading()), total = badge(''), save = h('a', { class: 'btn s', download: '' }, '导出表格'), head = top && h('div'); let seq = 0, timer = 0, last = null
  const paint = (v = last) => {
    last = v; const pages = Math.max(1, Math.ceil(v.total / v.size)), to = (n) => () => { f.page = n; return load().then(() => { if (box.getBoundingClientRect().top < 0) box.scrollIntoView({ block: 'start' }) }) }
    keep(() => box, () => box.replaceChildren(...[sum && sum(v), v.items.length ? table(typeof columns === 'function' ? columns(paint, v.items) : columns, v.items, open && ((r) => open(r, load))) : h('div', { class: 'none' }, h('p', {}, filtered() ? `没有符合条件的${noun}。` : empty), !filtered() && start, filtered() && btn('清除筛选', () => { for (const k in f) if (k !== 'sort') delete f[k]; f.page = 1; turn?.(); M.again() }, 's')),
      pages > 1 && h('div', { class: 'pages' }, h('button', { class: 'btn s', type: 'button', disabled: f.page <= 1, onclick: act(to(f.page - 1)) }, '上一页'), h('span', {}, `第 ${f.page} 页，共 ${num(pages)} 页`), h('button', { class: 'btn s', type: 'button', disabled: f.page >= pages, onclick: act(to(f.page + 1)) }, '下一页'))].filter(Boolean)))
  }
  const load = async (quiet) => {
    const my = ++seq; clearTimeout(timer); save.href = `/api${path}?csv&${query({ ...f, ...fix, page: '' })}`; if (!quiet) box.dataset.wait = 1
    let v; try { v = await get(`${path}?${query({ ...f, ...fix })}`) } catch (e) { if (my === seq && !quiet && e.status !== 401) total.textContent = '', save.hidden = true, e.net && addEventListener('online', () => my === seq && box.isConnected && load(), { once: true }), box.replaceChildren(h('div', { class: 'none' }, h('p', {}, e.message), btn('再试一次', () => load(), 's'))); return } finally { if (my === seq) delete box.dataset.wait }
    if (my !== seq) return; const pages = Math.max(1, Math.ceil(v.total / v.size)); if (f.page > pages) { f.page = pages; return load() } mind(key)
    total.textContent = `共 ${num(v.total)} ${unit}`; save.hidden = !v.total; if (head) keep(() => head, () => head.replaceChildren(top(v))); paint(v)
    if (live && v.items.some(live)) timer = setTimeout(() => { if (box.isConnected) document.hidden || document.querySelector('dialog[open]') ? (timer = setTimeout(() => box.isConnected && load(true), 5000)) : load(true) }, 5000)
  }
  const filtered = () => Object.entries(f).some(([k, v]) => k !== 'page' && k !== 'sort' && v), set = (k) => (v) => { f[k] = v; f.page = 1; turn?.(); load() }; let wait = 0
  const find = h('input', { type: 'search', placeholder: hint, 'aria-label': `搜索${title}`, value: f.q || '', oninput: (e) => { clearTimeout(wait); wait = setTimeout(() => set('q')(e.target.value.trim()), 300) } })
  await load(); return [!bare && cover(key, total, save, ...ops), head, h('div', { class: 'sift' }, find, filters(f, set, last || {}), bare && h('span', { class: 'tail' }, total, save)), bar, box]
}
/** 表格里的人：能看普通用户的，点名字进这个人的页面 */
const human = (id, name) => { const x = [ava(name), h('span', {}, name)]; return can('users') && id ? h('a', { class: 'whoc', href: `#/admin/users/${id}` }, x) : h('span', { class: 'whoc' }, x) }

// ---------- 概览 ----------
/** 每天的生成量：做成的在下，失败的接在上面。悬停看当天的数字 */
function chart(v, name = '每天的生成量') {
  const max = Math.max(4, ...v.chart.map((d) => d.done + d.failed)), step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500, 1000, 2000, 5000, 10000].find((s) => max / s <= 4) || Math.ceil(max / 4), top = Math.ceil(max / step) * step, day = (t) => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()}` }
  const tip = h('div', { class: 'bars-tip', hidden: true }), each = v.days > 7 ? 5 : 1
  const show = (d, e) => { const b = e.currentTarget; tip.hidden = false; tip.replaceChildren(h('b', {}, day(d.at)), h('span', {}, `做成 ${num(d.done)}`), h('span', {}, `失败 ${num(d.failed)}`), h('span', {}, `用掉 ${num(d.points)} 积分`)); const x = b.offsetLeft, side = x - tip.offsetWidth - 8; tip.style.left = `${side >= 0 ? side : x + b.offsetWidth + 8}px` }
  return h('figure', { class: 'bars' }, h('figcaption', {}, hd(name, 'bars'), h('span', {}, h('i', {}), '做成'), h('span', {}, h('i', { class: 'x' }), '失败')),
    h('div', { class: 'bars-in' }, h('div', { class: 'bars-y', 'aria-hidden': 'true' }, Array.from({ length: top / step + 1 }, (_, i) => h('span', { style: `bottom:${(i * step / top) * 100}%` }, num(i * step)))),
      h('div', { class: 'bars-x' }, v.chart.map((d, i) => h('div', { class: 'day', tabindex: '0', role: 'img', 'aria-label': `${day(d.at)}，做成 ${d.done}，失败 ${d.failed}，用掉 ${d.points} 积分`, onpointerenter: (e) => show(d, e), onfocus: (e) => show(d, e), onpointerleave: () => (tip.hidden = true), onblur: () => (tip.hidden = true) }, h('div', {}, d.failed > 0 && h('i', { class: 'x', style: `height:${(d.failed / top) * 100}%` }), d.done > 0 && h('i', { style: `height:${(d.done / top) * 100}%` })), h('small', { 'aria-hidden': 'true' }, (v.chart.length - 1 - i) % each === 0 ? day(d.at) : ''))), tip, !v.chart.some((d) => d.done + d.failed) && h('p', { class: 'bars-no' }, '这段时间没有生成。'))))
}
async function overview(ok) {
  const days = mind('overview').days || '7', v = await get(`/admin/overview?${query({ days })}`); if (!ok()) return
  // 点了去哪一页：没有那一页权限的，这块就只是个数
  const all = v.done + v.failed, rate = all ? `${Math.round((v.done / all) * 1000) / 10}%` : '还没有', to = (page, f) => (can(page) ? () => go(page, f) : null), see = can('records'), fail = (x) => [h('b', {}, x.title || x.kind), h('span', {}, x.error || '没有给出原因'), h('small', {}, `${x.name}，${x.kind}，${clock(x.at)}`)], count = (n, unit, page, f) => { const f2 = to(page, f); return !n ? '没有' : f2 ? h('button', { class: 'link', type: 'button', onclick: f2 }, `${num(n)} ${unit}，去看看`) : `${num(n)} ${unit}` }
  return [cover('overview', chips([['7', '最近 7 天'], ['30', '最近 30 天']], days, (x) => { mind('overview', { days: x }); M.again() })),
    h('div', { class: 'stats3' }, stat('users', 'red', '普通用户', num(v.users), `新来 ${num(v.new_users)}，来过 ${num(v.active)}`, to('users', {})), stat('film', 'blue', '生成', num(all), v.running ? `${num(v.running)} 条正在进行` : '现在没有在生成的', to('records', { days })), stat('check', 'green', '成功率', rate, `失败 ${num(v.failed)} 条`, to('records', { days, status: 'failed' }), all ? v.done / all : null), stat('coins', 'amber', '用掉的积分', num(v.spent), '已扣除退回的', to('points', { days, dir: 'out' }))),
    h('section', { class: 'card' }, chart(v)),
    h('div', { class: 'g2' }, h('section', { class: 'card' }, hd('最近失败', 'flag'), v.fails.length ? h('div', { class: 'mini' }, v.fails.map((x) => (see ? h('button', { type: 'button', onclick: act(() => detail(x.id, M.again)) }, fail(x)) : h('div', {}, fail(x))))) : h('p', { class: 'dim' }, '这段时间没有失败的生成。')),
      h('section', { class: 'card' }, hd('用得最多', 'star'), v.top.length ? h('div', { class: 'rank' }, v.top.map((x) => h('div', {}, x.user && can('users') ? h('a', { href: `#/admin/users/${x.user}` }, ava(x.name), x.name) : h('span', {}, ava(x.name), x.name), h('i', { 'aria-hidden': 'true' }, h('u', { style: `width:${(x.n / v.top[0].n) * 100}%` })), h('b', {}, `${num(x.n)} 次`), h('small', {}, `${num(x.points)} 积分`)))) : h('p', { class: 'dim' }, '这段时间还没有人生成。'))),
    h('section', { class: 'card' }, hd('系统状态', 'gear'), h('div', { class: 'sys' }, kv('模型服务', v.relay ? '已接入' : G.me.admin ? h('a', { class: 'link', href: '#/settings' }, '还没接入，去设置') : '还没接入', v.relay ? '' : 'red'), kv('工作室引擎', v.engine ? '正常' : '没有启动', v.engine ? '' : 'red'), kv('磁盘剩余', `${bytes(v.free)} / ${bytes(v.size)}`, v.size && v.free / v.size < 0.1 ? 'red' : ''), kv('今天的报错', count(v.errors, '条', 'logs', { level: 'error', days: '1' })), kv('今天登录失败', count(v.bad_logins, '次', 'logs', { kind: 'login', level: 'warn', days: '1' })), kv('影片总数', num(v.films)), kv('平台用户', G.me.admin ? h('a', { class: 'link', href: '#/admin/staff' }, `${num(v.staff)} 人，去看看`) : `${num(v.staff)} 人`)))]
}

// ---------- 两种人都用得上的 ----------
const again = async (m) => { G.me = (await get('/me')).user || G.me; M.again(); if (m) toast(m) }
/** 调整一个人或一批人的积分 */
async function grant(l) {
  let p = 0, raw = '', note = ''; const one = l.length === 1 && l[0], poor = () => l.filter((u) => u.points + p < 0), after = h('span', {}, one ? `${num(one.points)} 积分` : '')
  const say = () => { const x = poor(); after.className = x.length ? 'red' : ''; after.textContent = one ? (x.length ? `不够扣，最多能扣 ${num(one.points)} 积分` : `${num(one.points + p)} 积分`) : p && x.length ? `${x.length} 个人的积分不够扣` : '' }
  const f = field(one ? '增加多少（要扣减就填负数）' : '每人增加多少（要扣减就填负数）', '', (x) => { raw = x.trim(); p = /^[+-]?\d+$/.test(raw) ? +raw : 0; say() }, { type: 'text', focus: 1, ph: '0' }); f.classList.add('unit'); const i = f.querySelector('input'); i.setAttribute('inputmode', 'text'); i.after(h('span', { 'aria-hidden': 'true' }, '积分'))
  const no = (m) => (toast(m, true), i.focus(), false)
  const ok = () => !p ? no(raw && !/^[+-]?0+$/.test(raw) ? '积分要填整数。' : '先填要增加或扣减多少。') : Math.abs(p) > 1e6 ? no('一次最多调整 100 万积分。') : one && poor().length ? no(`“${one.name}”只有 ${num(one.points)} 积分，不够扣。`) : one ? post(`/users/${one.id}/points`, { points: p, note }) : true
  if (!(await modal(one ? `调整“${one.name}”的积分` : `调整 ${l.length} 个人的积分`, h('div', {}, one && kv('现在有', `${num(one.points)} 积分`), f, field('原因（选填，对方在积分记录里看得到）', '', (x) => (note = x), { max: 60, ph: '活动赠送' }), one ? kv('调整后', after) : h('p', { class: 'small' }, after)), [['取消', false], ['确认', ok, 'p']]))) return
  if (one) await again('积分已调整。'); else await each(l, (u) => post(`/users/${u.id}/points`, { points: p, note }), (n) => `${n} 个人的积分已调整。`)
}
const mine = (u) => u.id === G.me.id, crew = (u) => !!(u.admin || u.post)
/** 能不能替这个人办事：管理员都行，别的平台用户只动得了普通用户 */
const over = (u, k) => G.me.admin || (can(k) && !crew(u))
const set = async (u, b, m) => { await api('PATCH', `/users/${u.id}`, b); await again(m) }
const stop = async (u) => { if (await confirm(`停用“${u.name}”？`, '对方会立刻退出，不能再登录。影片和积分都留着，可以随时恢复。', '停用')) await set(u, { off: true }, '已停用。') }
const kill = async (u) => { if (await confirm(`删除“${u.name}”？`, `${u.films ? `对方的 ${u.films} 部影片，连同素材和成片` : '这个账号和它的记录'}都会从服务器删掉，不能恢复。只是不想让对方登录，可以改用“停用”。`, '删除')) { await api('DELETE', `/users/${u.id}`); picked.delete(u.id); if (location.hash.startsWith('#/admin/users/')) { toast('已删除。'); location.replace(crew(u) ? '#/admin/staff' : '#/admin/users') } else await again('已删除。') } }
const kick = async (u) => { if (await confirm(`让“${u.name}”退出登录？`, '对方在所有设备上都要重新登录，密码不变。', '退出登录')) { const r = await post(`/admin/users/${u.id}/logout`); await again(r.devices ? `已退出 ${r.devices} 台设备。` : '对方现在没有登录的设备。') } }
const jot = async (u) => { let t = u.note || ''; if (await modal(`给“${u.name}”写备注`, field('备注（只有管后台的人看得到）', t, (x) => (t = x), { max: 60, focus: 1, ph: '老客户，朋友介绍来的' }), [['取消', false], ['保存', () => api('PATCH', `/users/${u.id}`, { note: t }), 'p']])) await again(t.trim() ? '备注已保存。' : '备注已清空。') }
const demote = async (u) => { if (await confirm(`把“${u.name}”改为普通用户？`, '对方马上就进不了管理后台了，自己的影片和积分不受影响。', '改为普通用户')) { await api('PATCH', `/admin/staff/${u.id}`, { post: '' }); await again('已改为普通用户。') } }
/** “更多”里能替这个人做的事。不能做的不列 */
const actions = (u) => [over(u, 'grant') && ['调整积分', () => grant([u])], ...(mine(u) ? [['改用户名', () => M.rename(u)], ['修改密码', () => M.password(u)]] : over(u, 'manage') ? [['改用户名', () => M.rename(u)], ['写备注', () => jot(u)], ['重设密码', () => M.password(u)], ['让对方退出登录', () => kick(u)], u.off ? ['恢复使用', () => set(u, { off: false }, '已恢复，对方可以登录了。')] : ['停用', () => stop(u)]] : []), ...(G.me.admin && !mine(u) ? [[crew(u) ? '改岗位和权限' : '请来当平台用户', () => seat(u)], crew(u) && ['改为普通用户', () => demote(u)], ['删除', () => kill(u), { red: true }]] : [])].filter(Boolean)
const more = (u, l = actions(u)) => (l.length ? M.menu(l, u.name) : '')
/** 岗位的样子：颜色、图标 */
const POST = { admin: ['rose', 'shield'], ops: ['blue', 'chart'], money: ['amber', 'coins'], care: ['green', 'chat'] }
const rank = (id, name) => { const [c, ic] = POST[id] || POST.admin; return h('em', { class: 'rank2', style: `--c:${GEL[c]}` }, icon(ic, 13), name) }
const tags = (u) => [mine(u) && h('em', {}, '你'), u.post_name && rank(u.post, u.post_name), u.src === 'wx' && h('em', {}, '微信'), u.off ? h('em', { class: 'red' }, '已停用') : '']

// ---------- 普通用户 ----------
async function add() {
  const n = { name: '', password: '', note: '', points: '' }, give = can('grant'), left = []
  const ok = async () => {
    const p = n.points.trim() ? Number(n.points) : 0; if (!n.name.trim()) return toast('请填写用户名。', true), false; if (!Number.isInteger(p) || p < 0 || p > 1e6) return toast('积分要填 0 到 100 万之间的整数。', true), false
    const { id } = await post('/users', { name: n.name.trim(), password: n.password })
    // 账号已经开好了：备注、积分没加上也不算没开成，说清楚就行
    if (n.note.trim()) await api('PATCH', `/users/${id}`, { note: n.note }).catch(() => left.push('备注')); if (p) await post(`/users/${id}/points`, { points: p, note: '开户' }).catch(() => left.push('积分'))
  }
  if (await modal('添加普通用户', h('div', {}, field('用户名', '', (x) => (n.name = x), { max: 40, auto: 'off', focus: 1 }), field('初始密码（至少 8 位）', '', (x) => (n.password = x), { type: 'password' }), give && field('先给多少积分（选填）', '', (x) => (n.points = x), { ph: '0' }), field('备注（选填，只有管后台的人看得到）', '', (x) => (n.note = x), { max: 60, ph: '老客户，朋友介绍来的' }), G.me.admin && h('p', { class: 'dim small' }, '请人帮着管这个平台，要到“平台用户”里添加。')), [['取消', false], ['添加', ok, 'p']])) {
    mind('users', { page: 1 }); picked.clear() // 回到第一页，新加的人就在最前面
    await again(left.length ? `账号开好了，${left.join('和')}没有加上，请在这个人的页面里再加一次。` : `已添加“${n.name.trim()}”。把用户名和初始密码告诉对方就能登录。`)
  }
}
const yuan = (n) => `¥${(n / 100).toLocaleString()}`
const STATE = [['', '所有人'], ['new', '7 天内新来的'], ['seen', '7 天内来过的'], ['idle', '30 天没来的'], ['rich', '还有积分的'], ['paid', '充过值的'], ['never', '还没生成过的'], ['off', '已停用的']]
async function users() {
  const bar = h('div', { class: 'picked', hidden: true }), touch = can('manage') || can('grant'), only = (is) => () => { picked.clear(); go('users', { ...F.users, is, page: 1 }) }
  const flip = (off) => async () => { const t = [...picked.values()].filter((u) => !!u.off !== off); if (off && !(await confirm(`停用 ${t.length} 个人？`, `${t.slice(0, 8).map((u) => u.name).join('、')}${t.length > 8 ? '等' : ''}会立刻退出，不能再登录。影片和积分都留着，可以随时恢复。`, '停用'))) return; await each(t, (u) => api('PATCH', `/users/${u.id}`, { off }), (n) => (off ? `已停用 ${n} 人。` : `已恢复 ${n} 人，可以登录了。`)) }
  let redo = () => {}
  const draw = () => { const p = [...picked.values()], some = (off) => can('manage') && p.some((u) => !!u.off !== off); bar.hidden = !p.length; keep(() => bar, () => bar.replaceChildren(...[h('span', {}, `选中 ${p.length} 人`), can('grant') && btn('调整积分', () => grant(p), 's'), some(true) && btn('停用', flip(true), 's'), some(false) && btn('恢复使用', flip(false), 's'), link('取消选择', () => { picked.clear(); draw(); redo() })].filter(Boolean))) }
  const v = await browse('users', '普通用户', '/admin/people', { noun: '用户', unit: '人', hint: '搜索用户名、备注', empty: '还没有普通用户。开一个账号，把用户名和密码告诉对方，就能来拍片。', start: can('manage') && btn('添加用户', add, 's'), ops: [can('manage') && btn('添加用户', add, 'p s')], turn: () => { picked.clear(); draw() }, bar,
    top: (v) => h('div', { class: 'stats3' }, stat('users', 'red', '普通用户', num(v.all), v.wx ? `网页 ${num(v.all - v.wx)}，微信 ${num(v.wx)}` : v.off ? `停用了 ${num(v.off)} 人` : '来拍片的人', only('')), stat('spark', 'violet', '7 天新来', num(v.fresh), v.all ? `占 ${Math.round((v.fresh / v.all) * 100)}%` : '还没有人', only('new')), stat('eye', 'teal', '7 天来过', num(v.seen), v.all ? `占 ${Math.round((v.seen / v.all) * 100)}%` : '还没有人', only('seen'), v.all ? v.seen / v.all : null), stat('coins', 'amber', '大家手里的积分', num(v.points), '加起来还没用掉的', only('rich'))),
    filters: (f, set, v) => [(v.wx > 0 || f.src) && select([['', '所有来源'], ['web', '网页'], ['wx', '微信']], f.src || '', set('src'), '', '来源'), select(STATE, f.is || '', set('is'), '', '哪些人'), select([['', '最近加入'], ['seen', '最近来过'], ['points', '积分最多'], ['used', '用得最多'], ['made', '生成最多'], ['fen', '充值最多']], f.sort || '', set('sort'), '', '排序')],
    columns: (paint, l) => { redo = paint; for (const u of l) if (picked.has(u.id)) picked.set(u.id, u); return [touch && { t: h('input', { type: 'checkbox', 'aria-label': '全选这一页', checked: l.length > 0 && l.every((u) => picked.has(u.id)), onchange: (e) => { for (const u of l) e.target.checked ? picked.set(u.id, u) : picked.delete(u.id); draw(); paint() } }), c: 'pickbox', f: (u) => h('input', { type: 'checkbox', 'aria-label': `选中 ${u.name}`, checked: picked.has(u.id), onchange: (e) => { e.target.checked ? picked.set(u.id, u) : picked.delete(u.id); draw(); paint() } }) },
      { t: '用户', c: 'who big', f: (u) => h('div', { class: 'whoc' }, ava(u.name), h('span', {}, h('a', { href: `#/admin/users/${u.id}` }, u.name), u.note && h('small', {}, u.note)), u.src === 'wx' && h('em', {}, '微信'), u.off ? h('em', { class: 'red' }, '已停用') : '') },
      { t: '积分', c: 'n', f: (u) => h('b', {}, num(u.points)) }, { t: '用掉', c: 'n', f: (u) => num(u.used) }, { t: '充值', c: 'n', f: (u) => (u.fen ? yuan(u.fen) : '—') }, { t: '生成', c: 'n', f: (u) => [num(u.made), u.failed ? h('small', {}, `失败 ${num(u.failed)}`) : ''] }, { t: '影片', c: 'n', f: (u) => num(u.films) }, { t: '占用空间', c: 'n opt', f: (u) => bytes(u.bytes) }, { t: '上次来', c: 'lab nw', f: (u) => ago(u.seen) }, { t: '加入时间', c: 'opt nw', f: (u) => new Date(u.created).toLocaleDateString('zh-CN') }, { t: '', c: 'more', f: (u) => more(u) }].filter(Boolean) },
    open: (u) => (location.hash = `#/admin/users/${u.id}`) }); draw(); return v
}

// ---------- 平台用户 ----------
/** 一个人能用的几样：有的亮着，没有的暗着 */
const lamps = (has, all) => h('ul', { class: 'lamps' }, [...NAV.filter(([k]) => k !== 'staff').map(([k, n, c, ic]) => [k, n, c, ic]), ...DO].filter(([k]) => all || has.includes(k)).map(([k, n, c, ic]) => h('li', { class: has.includes(k) ? 'on' : null, style: `--c:${GEL[c]}`, title: has.includes(k) ? n : `${n}：没有开通` }, icon(ic, 14), h('span', {}, n))))
const ALLOW = [...NAV.map((x) => x[0]).filter((k) => k !== 'staff'), 'manage', 'grant']
async function staff(ok) {
  const v = await get('/admin/staff'); if (!ok()) return
  const seen = (id) => v.items.filter((x) => x.post === id && !x.off).length, kinds = [['admin', '管理员', null], ...v.posts.map((p) => [p.id, p.name, p.can])]
  return [cover('staff', badge(`共 ${v.items.length} 人`), btn('添加平台用户', () => seat(), 'p s')),
    h('div', { class: 'posts' }, kinds.map(([id, n, c]) => { const [k, ic] = POST[id]; return h('section', { class: 'post3', style: `--c:${GEL[k]}` }, h('header', {}, h('i', { 'aria-hidden': 'true' }, icon(ic, 17)), h('h2', {}, n), h('b', {}, seen(id) ? `${seen(id)} 人` : '还没有人')), h('p', {}, c ? c.map(called).join('、') : '什么都能做：平台用户、设置、工作室也归管理员管'), link('添加一位', () => seat(null, id))) })),
    h('div', { class: 'crew' }, v.items.map((u) => { const [k] = POST[u.post] || POST.admin, name = u.admin ? '管理员' : v.posts.find((p) => p.id === u.post)?.name || '平台用户'
      return h('section', { class: `card mate3${u.off ? ' off' : ''}`, style: `--c:${GEL[k]}` }, h('header', {}, ava(u.name), h('div', {}, h('h2', {}, h('a', { href: `#/admin/users/${u.id}` }, u.name)), h('span', { class: 'tags' }, tags({ ...u, post_name: name }))), !mine(u) && btn('改权限', () => seat(u), 's'), more(u)),
        u.admin ? h('p', { class: 'dim' }, '什么都能做。') : lamps(u.can, true), u.note && h('p', { class: 'jot' }, icon('pen', 14), u.note),
        h('footer', {}, h('span', {}, `上次来：${ago(u.seen)}`), h('span', {}, `30 天里操作 ${num(u.acts)} 次`), h('span', {}, u.devices ? `${u.devices} 台设备登录着` : '现在没有登录'), u.ip && h('span', {}, `上次登录 IP ${u.ip}`))) }))]
}
const called = (k) => (NAV.find((x) => x[0] === k) || DO.find((x) => x[0] === k) || [k, k])[1]
/** 定一个人的岗位和权限。没给人：新开一个账号，或者从普通用户里请一位；给了普通用户：请这一位；给了平台用户：改他的 */
async function seat(u, want) {
  const v = await get('/admin/staff'), now = u && v.items.find((x) => x.id === u.id), usual = (k) => v.posts.find((p) => p.id === k)?.can || [], t = { how: 'new', name: '', password: '', user: u && !now ? u : null, post: now?.post || want || 'care' }; t.can = new Set(now?.can?.length ? now.can : usual(t.post))
  const who = h('div', { class: 'seat-who' }), what = h('div'), info = { admin: '什么都能做', ops: '看数据、管用户、改词库', money: '充值、积分、对账', care: '帮用户查记录、处理账号' }
  const fill = () => keep(() => who, () => {
    if (now || u) return who.replaceChildren(h('div', { class: 'seat-one' }, ava(u.name), h('b', {}, u.name), h('span', { class: 'dim' }, now ? '' : '现在是普通用户')))
    const box = h('div', { class: 'seat-l' }); let no = 0, wait = 0
    const seek = async (q) => { const my = ++no, l = (await get(`/admin/people?${query({ q, sort: 'seen' })}`)).items.slice(0, 6); if (my === no) box.replaceChildren(...(l.length ? l.map((x) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(t.user?.id === x.id), class: t.user?.id === x.id ? 'on' : null, disabled: x.src === 'wx', onclick: () => { t.user = x; for (const b of box.children) { const on = b.dataset.id === x.id; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)) } }, 'data-id': x.id }, ava(x.name), h('span', {}, h('b', {}, x.name), h('small', {}, x.src === 'wx' ? '微信来的，没有网页密码' : x.note || `上次来：${ago(x.seen)}`)))) : [h('p', { class: 'dim small' }, '没有找到这个人。')])) }
    who.replaceChildren(chips([['new', '新开一个账号'], ['old', '从普通用户里请一位']], t.how, (k) => { t.how = k; t.user = null; fill() }), ...(t.how === 'new' ? [h('div', { class: 'seat-new' }, field('用户名', t.name, (x) => (t.name = x), { max: 40, auto: 'off', focus: 1 }), field('初始密码（至少 8 位）', t.password, (x) => (t.password = x), { type: 'password' }))] : [h('input', { type: 'search', class: 'seat-q', placeholder: '搜索用户名、备注', 'aria-label': '搜索普通用户', oninput: (e) => { clearTimeout(wait); wait = setTimeout(() => act(() => seek(e.target.value.trim()))(), 250) } }), box]))
    if (t.how === 'old') { box.setAttribute('role', 'radiogroup'); box.setAttribute('aria-label', '选一位'); act(() => seek(''))() }
  })
  const tick = ([k, n, c, ic, d]) => { const need = k === 'users' && (t.can.has('manage') || t.can.has('grant')); return h('label', { class: 'tick3', style: `--c:${GEL[c]}`, title: need ? '管账号、调整积分的，要看得到人' : null }, h('input', { type: 'checkbox', checked: t.can.has(k) || need, disabled: need, onchange: (e) => { e.target.checked ? t.can.add(k) : t.can.delete(k); draw() } }), h('i', { 'aria-hidden': 'true' }, icon(ic, 15)), h('span', {}, n, d && h('small', {}, d))) }
  const draw = () => keep(() => what, () => what.replaceChildren(h('h3', { class: 'hd' }, h('span', {}, '岗位')), h('div', { class: 'seat-p', role: 'radiogroup', 'aria-label': '岗位' }, [['admin', '管理员'], ...v.posts.map((p) => [p.id, p.name])].map(([id, n]) => { const [c, ic] = POST[id], on = t.post === id; return h('button', { type: 'button', role: 'radio', 'aria-checked': String(on), class: on ? 'on' : null, style: `--c:${GEL[c]}`, onclick: () => { t.post = id; t.can = new Set(now?.post === id && now.can.length ? now.can : usual(id)); draw() } }, h('i', { 'aria-hidden': 'true' }, icon(ic, 18)), h('b', {}, n), h('small', {}, info[id])) })),
    ...(t.post === 'admin' ? [h('p', { class: 'seat-warn' }, icon('shield', 16), '管理员能管平台用户、改设置、进工作室，也能删用户。只给信得过的人。')] : [h('h3', { class: 'hd' }, h('span', {}, '能看哪几页')), h('div', { class: 'ticks3' }, NAV.filter(([k]) => k !== 'staff').map(([k, n, c, ic]) => tick([k, n, c, ic]))), h('h3', { class: 'hd' }, h('span', {}, '能做哪些事')), h('div', { class: 'ticks3 two' }, DO.map(tick))])))
  const save = async () => {
    const b = { post: t.post, ...(t.post === 'admin' ? {} : { can: ALLOW.filter((k) => t.can.has(k)) }) }; if (b.can && !b.can.length) return toast('至少给一项，不然对方进不了管理后台。', true), false
    if (now) return api('PATCH', `/admin/staff/${u.id}`, b); if (u || t.how === 'old') return t.user ? post('/admin/staff', { ...b, user: t.user.id }) : (toast('先选一位普通用户。', true), false)
    if (!t.name.trim()) return toast('请填写用户名。', true), false; return post('/admin/staff', { ...b, name: t.name.trim(), password: t.password })
  }
  fill(); draw(); const name = () => (t.post === 'admin' ? '管理员' : v.posts.find((p) => p.id === t.post).name)
  if (await modal(now ? '改岗位和权限' : u ? '请来当平台用户' : '添加平台用户', h('div', { class: 'seat' }, who, what), [['取消', false], [now ? '保存' : '添加', save, 'p']], true)) await again(now ? `已保存，“${u.name}”的权限马上生效。` : t.user ? `“${t.user.name}”现在是${name()}了，对方右上角的菜单里会多出“管理后台”。` : `已添加${name()}“${t.name.trim()}”。把用户名和初始密码告诉对方，登录后菜单里有“管理后台”。`)
}

// ---------- 一个人的页面 ----------
/** 一张表的名字：图标和颜色跟着左边那一栏 */
const named = (t, page) => { const [, , c, ic] = NAV.find((x) => x[0] === page); return h('h2', { style: `--c:${GEL[c]}` }, icon(ic, 18), t) }
/** 积分从哪来、到哪去：两条一样长的，上面是得到的，下面是用掉的、扣回的和还剩的 */
function flow(u) {
  const m = u.money, got = m.paid + m.gift + m.granted, line = (t, n, l) => h('div', { class: 'flow-l' }, h('p', {}, t, h('b', {}, num(n))), h('div', { class: 'flow-b', role: 'img', 'aria-label': `${t} ${n} 积分：${l.filter((x) => x[1] > 0).map((x) => `${x[0]} ${x[1]}`).join('，')}` }, l.filter((x) => x[1] > 0).map(([k, x, c]) => h('i', { style: `flex-grow:${x};--c:${c}`, title: `${k} ${num(x)} 积分` }))), h('ul', {}, l.filter((x) => x[1] > 0 || x[3]).map(([k, x, c]) => h('li', { style: `--c:${c}` }, h('i', { 'aria-hidden': 'true' }), k, h('b', {}, num(x))))))
  return h('section', { class: 'card flow' }, hd('积分从哪来、到哪去', 'coins'), got > 0 ? [line('一共得到', got, [['充值', m.paid, '#4fa764', 1], ['开户送的', m.gift, '#9877d8'], ['管理员加', m.granted, '#c08a25', 1]]), line('去了哪里', got, [['生成用掉', m.used, '#3987d6', 1], ['管理员扣', m.taken, '#d0743a'], ['还剩', u.points, '#5a5a5a', 1]]), h('p', { class: 'dim small' }, [m.orders ? `充值 ${num(m.orders)} 次，一共 ${yuan(m.fen)}。` : '还没有充过值。', m.back > 0 && `没做成退回的 ${num(m.back)} 积分，已经从“用掉”里减去了。`].filter(Boolean).join(''))] : h('p', { class: 'dim' }, '还没有得到过积分。'))
}
/** 最近做成的几个画面，点开看这一条的详情 */
const works = (l, id) => h('section', { class: 'card' }, h('div', { class: 'head sm' }, named('最近做成的', 'records'), h('button', { class: 'link', type: 'button', onclick: () => goto(id, 'records', {}) }, '查看全部')), l.length ? h('div', { class: 'works' }, l.map((r) => h('button', { type: 'button', onclick: act(() => detail(r.id, M.again)) }, h('span', { class: 'work-p' }, icon('play', 20), h('img', { src: `/api/admin/records/${r.id}/file?w=640`, alt: '', loading: 'lazy', onerror: (e) => e.target.remove() })), h('b', {}, r.film ? `《${r.film}》` : r.title || r.kind_name), h('small', {}, `${r.kind_name}，${clock(r.at)}`)))) : h('p', { class: 'dim' }, '还没有做成的画面。'))
/** 一个人的概况：积分、生成、影片、设备，积分的来去，最近 30 天的用量，做成的画面，用过的模型 */
async function sight(u) {
  const ask = (k, p) => (can(k) ? get(p) : null), [use, rec] = await Promise.all([ask('models', `/admin/models?user=${u.id}`), ask('records', `/admin/records?user=${u.id}&status=done`)]), r = u.records, all = Object.values(r).reduce((a, b) => a + b, 0), end = (r.done || 0) + (r.failed || 0), to = (k, tab, f) => (can(k) ? () => goto(u.id, tab, f || {}) : null)
  return [h('div', { class: 'stats3' }, stat('coins', 'amber', '可用积分', num(u.points), `生成一共用掉 ${num(u.used)}`, to('points', 'points')), stat('film', 'teal', '生成', num(all), `做成 ${num(r.done)}，失败 ${num(r.failed)}`, to('records', 'records'), end ? r.done / end : null), stat('slate', 'violet', '影片', num(u.films), u.binned ? `回收站里还有 ${num(u.binned)} 部` : `素材占用 ${bytes(u.bytes)}`, to('users', 'films')), stat('screen', 'blue', '登录着的设备', num(u.devices), `上次来：${ago(u.seen)}`)),
    h('div', { class: 'g2 sight' }, h('section', { class: 'card' }, chart(u, '最近 30 天的生成')), flow(u)),
    rec && works(rec.items.filter((x) => x.file && !/^(export|voice|music|fx|text|s_audio)$/.test(x.kind)).slice(0, 6), u.id),
    use && h('section', { class: 'card' }, h('div', { class: 'head sm' }, named('用过的模型', 'models')), use.length ? uses(use, can('records') ? (m) => goto(u.id, 'records', { model: m.id }) : null) : h('p', { class: 'dim' }, '还没有用过模型。'))]
}
async function person(id, tab, ok) {
  const u = await get(`/admin/users/${id}?${query({})}`); if (!ok()) return
  if (F.one !== id) { for (const k in F) if (k[0] === '~') delete F[k]; mind('one', id) } // 换了一个人，上一位的筛选不带过来
  const team = crew(u), sum = Object.values(u.records).reduce((a, b) => a + b, 0), n = { records: sum, pays: u.money.orders, films: u.films }, fix = { user: id }, one = { fix, bare: true }, no = (l) => l.filter((c) => c.t !== '用户')
  const body = await { '': () => sight(u), records: () => listRecords('~records', { ...one, columns: no(RECORD()), empty: '还没有生成过。' }), points: () => listPoints('~points', { ...one, columns: no(POINTS), empty: '没有积分记录。' }), pays: () => listPays('~pays', { ...one, columns: no(PAYS), empty: '还没有充过值。' }), films: () => films(u), logs: () => listLogs('~logs', { ...one, empty: '还没有操作记录。' }) }[tab](); if (!ok()) return
  return [team, [h('a', { class: 'back', href: team && G.me.admin ? '#/admin/staff' : '#/admin/users' }, team && G.me.admin ? '‹ 平台用户' : '‹ 普通用户'),
    h('div', { class: 'head person' }, ava(u.name), h('div', { class: 'per' }, h('h1', {}, u.name, h('span', { class: 'tags' }, tags(u))), h('p', {}, h('span', {}, `${new Date(u.created).toLocaleDateString('zh-CN')} 加入`), h('span', {}, `上次来：${ago(u.seen)}`), u.note && h('span', { class: 'jot' }, icon('pen', 13), u.note), over(u, 'manage') && !mine(u) && link(u.note ? '改备注' : '写备注', () => jot(u)))), over(u, 'grant') && btn('调整积分', () => grant([u]), 'p s'), more(u, actions(u).filter((x) => x[0] !== '调整积分'))),
    team && h('div', { class: 'card lamp3' }, h('p', {}, u.admin ? '管理员，什么都能做。' : '在后台能用的'), !u.admin && lamps(u.can, true), G.me.admin && !mine(u) && btn('改权限', () => seat(u), 's')),
    h('nav', { class: 'tabs3', 'aria-label': `${u.name}的几页` }, TABS.filter((t) => can(t[4])).map(([k, t, ic, c]) => h('a', { href: `#/admin/users/${id}${k && `/${k}`}`, style: `--c:${GEL[c]}`, 'aria-current': k === tab ? 'page' : null }, icon(ic, 16), t, n[k] > 0 && h('small', {}, num(n[k]))))), body]]
}
/** 一个人的影片：看得到片名、档位和拍了几段，不打开内容。点一部，看它的生成记录 */
const films = (u) => browse('~films', '影片', '/admin/films', { fix: { user: u.id }, bare: true, noun: '影片', unit: '部', hint: '搜索片名', empty: '还没有影片。', filters: (f, set) => [(u.binned > 0 || f.is) && select([['', '没有删的'], ['bin', '回收站里的'], ['all', '全部']], f.is || '', set('is'), '', '哪些影片'), select(RANGE, f.days || '', set('days'), '', '时间')], open: can('records') ? (r) => goto(u.id, 'records', { q: `《${r.title}》` }) : null,
  columns: [{ t: '最近改动', c: 'when', f: (r) => clock(r.at) }, { t: '影片', c: 'wide', f: (r) => h('div', { class: 'has-thumb' }, h('span', { class: 'thumb', 'aria-hidden': 'true' }, icon('slate'), r.pic && h('img', { src: `/api/admin/records/${r.pic}/file?w=320`, alt: '', loading: 'lazy', onerror: (e) => e.target.remove() })), h('div', {}, h('b', {}, r.title), h('small', {}, [r.state, `${clock(r.born)} 建的`].filter(Boolean).join('　')))) }, { t: '档位', c: 'nw lab', f: (r) => r.level }, { t: '时长', c: 'n', f: (r) => `${r.secs} 秒` }, { t: '画幅', c: 'nw lab', f: (r) => r.aspect }, { t: '拍成', c: 'n', f: (r) => `${num(r.made)} 段` }, { t: '用掉积分', c: 'n', f: (r) => num(r.points) }] })

// ---------- 生成记录 ----------
/** 每一类生成的图标和颜色 */
const SORT2 = { video: ['film', 'blue'], redo: ['again', 'blue'], trial: ['split', 'violet'], image: ['image', 'rose'], voice: ['mic', 'green'], music: ['music', 'rose'], fx: ['ear', 'teal'], text: ['page', 'sand'], preview: ['frames', 'teal'], export: ['screen', 'amber'], s_image: ['image', 'rose'], s_video: ['camera', 'blue'], s_edit: ['wand', 'violet'], s_upscale: ['crop', 'violet'], s_audio: ['ear', 'green'] }
const RECORD = () => [{ t: '时间', c: 'when', f: (r) => clock(r.at) }, { t: '用户', c: 'who', f: (r) => (r.name ? human(r.user, r.name) : nobody(r)) }, { t: '类型', c: 'nw', f: (r) => ktag(...(SORT2[r.kind] || ['spark', 'sand']), r.kind_name) }, { t: '内容', c: 'wide', f: (r) => h('div', { class: 'has-thumb' }, thumb(r), h('div', {}, h('b', {}, r.title || '没有标题'), h('small', {}, r.error || [r.film && `《${r.film}》`, r.model].filter(Boolean).join('　')))) }, { t: '结果', c: 'nw', f: (r) => state(r.status, STAGE[r.stage] || r.status_name) }, { t: '积分', c: 'n', f: (r) => num(r.points) }]
/** 列表里的小图：图片和视频放缩略图，声音放图标，还没有结果的留空 */
const thumb = (r) => h('span', { class: 'thumb', 'aria-hidden': 'true' }, r.file && !/^(export|voice|music|fx)$/.test(r.kind) ? h('img', { src: `/api/admin/records/${r.id}/file?w=320`, alt: '', loading: 'lazy', onerror: (e) => e.target.remove() }) : icon(/^(voice|music|fx|s_audio)$/.test(r.kind) ? 'wave' : 'play'))
const PARAM = { ratio: '画幅', aspect_ratio: '画幅', size: '尺寸', image_size: '尺寸', resolution: '清晰度', duration: '时长', seconds: '时长', max_duration_seconds: '最长', mode: '生成方式', n: '张数', num_images: '张数', quality: '质量', voice: '音色', speed: '语速', seed: '随机种子', audio: '同时出声音', generate_audio: '同时出声音', with_audio: '同时出声音', response_format: '格式', output_format: '格式', fps: '帧率', target_fps: '帧率', negative_prompt: '不要出现', scale: '放大倍数' }
const MODES = { text_to_video: '按文字生成', image_to_video: '从首帧图生成', keyframe: '首尾帧', keyframes: '首尾帧', reference_to_video: '参考图生成', omni_ref: '参考图生成', multi_ref: '参考图生成', first_last_frame: '首尾帧', omni_dubbing: '按描述生成声音', video_edit: '改视频', t2v: '按文字生成', i2v: '从首帧图生成' }
const said = (k, v) => (v === true ? '是' : v === false ? '否' : k === 'mode' ? MODES[v] || v : /^(duration|seconds|max_duration_seconds)$/.test(k) && !isNaN(v) ? `${v} 秒` : String(v))
const PART = { 生成结果: ['screen', 'orange'], 提示词: ['pen', 'amber'], 输入素材: ['image', 'rose'], 生成参数: ['gear', 'violet'], 模型调用: ['lens', 'blue'], 技术信息: ['key', 'sand'] }
const part = (t, n, ...x) => { const [ic, c] = PART[t] || ['page', 'sand']; return h('section', { class: 'gen' }, h('h3', { style: `--c:${GEL[c]}` }, icon(ic, 17), t, n ? h('small', {}, n) : ''), x) }
const gone = (t) => h('p', { class: 'gen-none' }, t)
const copy = (t) => link('复制', () => toClip(t))
/** 看一份素材或成品：图片点开看原图；打不开就说已经失效 */
function shown(type, src, name) {
  const lost = (e) => e.target.closest('.gen-it').replaceChildren(gone('文件已失效')), at = { src, onerror: lost }
  return h('div', { class: `gen-it ${type}` }, type === 'image' ? h('a', { href: src, target: '_blank', rel: 'noreferrer' }, h('img', { ...at, alt: name, loading: 'lazy' })) : type === 'video' ? h('video', { ...at, controls: true, playsinline: true, preload: 'metadata' }) : h('audio', { ...at, controls: true, preload: 'metadata' }))
}
const json = (t) => { try { return JSON.stringify(JSON.parse(t), null, 2) } catch { return t } }
/** 和模型服务的一次往来：发出去的参数、收到的返回 */
function wire(c, open) {
  const bad = c.error || c.status >= 400, body = (t, x) => h('div', { class: 'wire-b' }, h('div', {}, h('b', {}, t), copy(json(x))), h('pre', {}, json(x)))
  return h('details', { class: 'wire', open }, h('summary', {}, h('b', {}, c.method === 'POST' ? '提交生成' : '查询结果'), h('span', { class: bad ? 'red' : '' }, c.status || '没有回应'), h('span', {}, c.ms < 1000 ? `${c.ms} 毫秒` : `${(c.ms / 1000).toFixed(1)} 秒`), h('time', {}, clock(c.at, true))),
    h('code', {}, `${c.method} ${c.path}`), c.error && h('p', { class: 'oops' }, c.error), c.req && body('请求参数', c.req), c.res && body('返回结果', c.res), c.n > 1 && h('p', { class: 'dim small' }, c.method === 'POST' ? `没等到回话，拿同一个编号一共问了 ${num(c.n)} 次，模型服务只算一单。这里是最近一次。` : `一共查了 ${num(c.n)} 次，这里是最近一次。`))
}
async function detail(id, done) {
  const r = await get(`/admin/records/${id}`), src = `/api/admin/records/${id}`, wait = can('manage') && r.stage === 'queued' && /^(video|image|redo|trial|preview)$/.test(r.kind), fail = r.status === 'failed'
  const cells = [['模型', r.model], ...Object.entries(r.params || {}).filter(([k]) => PARAM[k]).map(([k, v]) => [PARAM[k], said(k, v)]), ['积分', num(r.points)], ['用时', took(r)]].filter(([, v]) => v)
  const v = await modal('生成记录', h('div', { class: 'rec' },
    h('div', { class: 'rec-top' }, r.name && can('users') ? h('a', { href: `#/admin/users/${r.user}` }, r.name) : h('span', {}, nobody(r)), h('span', {}, r.kind_name), r.film && h('span', {}, `《${r.film}》`), h('time', {}, clock(r.at, true)), state(r.status, STAGE[r.stage] || r.stage)),
    fail && h('p', { class: 'gen-bad' }, r.error || '没有给出原因。'),
    part('生成结果', r.media.length > 1 && r.media.length, r.media.length ? h('div', { class: 'gen-out' + (r.media.length > 1 ? ' many' : '') }, r.media.map((t, n) => shown(t, `${src}/file?n=${n}`, '生成的结果'))) : gone(fail ? '没有做成，没有结果' : r.status === 'cancelled' ? '已取消，没有结果' : r.status === 'done' ? '文件已失效，或已经被删掉' : '还在生成')),
    r.kind !== 'export' && part('提示词', '', r.prompt ? [h('p', { class: 'gen-say' }, r.prompt), copy(r.prompt)] : gone(r.title || '没有提示词')),
    r.kind !== 'export' && part('输入素材', r.inputs.length, r.inputs.length ? h('div', { class: 'gen-in' }, r.inputs.map((x, n) => h('figure', {}, x.type ? shown(x.type, `${src}/input/${n}`, x.name || `素材 ${n + 1}`) : gone('素材已失效'), h('figcaption', {}, x.name || `素材 ${n + 1}`)))) : gone(/^s_/.test(r.kind) && !r.wired ? '没有留下素材记录' : '只用了文字，没有上传素材')),
    part('生成参数', '', h('dl', { class: 'gen-set' }, cells.map(([k, x]) => h('div', {}, h('dt', {}, k), h('dd', {}, x))))),
    G.me.admin && r.model_id && r.model_id !== 'preview' && part('模型调用', '请求和返回', r.calls.length ? r.calls.map((c, i) => wire(c, c.method === 'POST' && i === 0)) : gone(r.stage === 'queued' ? '还没有提交' : '没有留下调用记录：这条早于这个版本，或已超过 90 天')),
    part('技术信息', '', kv('记录编号', h('code', {}, r.id)), r.task && kv('模型服务任务号', h('code', {}, r.task)), r.model_id && kv('模型编号', h('code', {}, r.model_id)), r.note && kv('备注', r.note)),
    G.me.admin && h('p', { class: 'dim small' }, '密钥已隐藏，太长的内容截短了。')), [wait && ['停下，不生成了', 'stop'], ['关闭', null]].filter(Boolean), true)
  if (v === 'stop' && (await confirm('停下这一条？', `“${r.title}”还在排队。停下后不会生成，积分会退回给对方。`, '停下'))) { await post(`/admin/records/${id}/stop`); toast('已停下，积分退回了。'); await done?.() }
}

// ---------- 按模型统计 ----------
/** 一个模型一行：成功、失败、进行中的比例，次数和积分。to：点一行去看它的生成记录 */
const uses = (l, to, who) => h('div', { class: 'uses' }, l.map((m) => { const w = (n) => `width:${(n / m.calls) * 100}%`; return h(to ? 'button' : 'div', { type: to ? 'button' : null, onclick: to && (() => to(m)) }, h('span', { class: 'use-n' }, mlogo(m), h('b', {}, m.name), h('small', {}, m.kinds.join('、'))),
  h('span', { class: 'use-b', role: 'img', 'aria-label': `成功 ${m.done}，失败 ${m.failed}，进行中 ${m.running}` }, h('i', { style: w(m.done) }), h('i', { class: 'x', style: w(m.failed) }), h('i', { class: 'r', style: w(m.running) })),
  h('span', { class: 'use-s' }, [`成功 ${num(m.done)}`, `失败 ${num(m.failed)}`, m.running && `进行中 ${num(m.running)}`, m.ms && `平均等 ${Math.max(1, Math.round(m.ms / 1000))} 秒`, who && m.users && `${num(m.users)} 人用过`, `最近 ${clock(m.last)}`].filter(Boolean).map((t) => h('span', {}, t))),
  h('span', { class: 'use-f' }, h('b', {}, `${num(m.calls)} 次`), h('small', {}, `${num(m.points)} 积分`))) }))
async function models(ok) {
  const f = mind('models'), l = await get(`/admin/models?${query({ days: f.days })}`); if (!ok()) return
  const sum = (k) => l.reduce((a, m) => a + m[k], 0), end = sum('done') + sum('failed'), set = (v) => { mind('models', { days: v }); M.again() }
  return [cover('models', badge(`用过 ${num(l.length)} 个`), G.me.admin && h('a', { class: 'btn s', href: '#/settings' }, '用哪些模型')), h('div', { class: 'sift' }, select(RANGE, f.days || '', set, '', '时间')),
    l.length ? [h('div', { class: 'stats3' }, stat('lens', 'violet', '用过的模型', num(l.length), can('records') ? '点一个看它的记录' : ''), stat('film', 'blue', '生成', num(sum('calls')), sum('running') ? `${num(sum('running'))} 条正在进行` : '现在没有在生成的'), stat('check', 'green', '成功率', end ? `${Math.round((sum('done') / end) * 1000) / 10}%` : '还没有', `失败 ${num(sum('failed'))} 条`, null, end ? sum('done') / end : null), stat('coins', 'amber', '用掉的积分', num(sum('points')), '已扣除退回的')), h('section', { class: 'card' }, uses(l, can('records') ? (m) => go('records', { model: m.id, days: f.days || '' }) : null, true))]
      : h('div', { class: 'none' }, h('p', {}, f.days ? '这个范围里还没有用过模型。' : '还没有人用过模型。生成图片、视频或声音后，会按模型统计在这里。'), f.days && btn('清除筛选', () => set(''), 's'))]
}
/** 生成记录：所有人的，或者放在一个人的页面里只看他的（o.fix） */
async function listRecords(key, o) {
  const ms = can('models') ? await get(`/admin/models${o.fix ? `?user=${o.fix.user}` : ''}`).catch((e) => { if (e.status === 401) throw e; return [] }) : [], at = F[key]?.model, all = [['', '所有模型'], ...ms.map((m) => [m.id, m.name]), ...(at && !ms.some((m) => m.id === at) ? [[at, at]] : [])]
  return browse(key, '生成记录', '/admin/records', { hint: o.fix ? '搜索内容、影片、原因' : '搜索内容、影片、用户、原因', filters: (f, set) => [select([['', '所有类型'], ['video', '视频'], ['redo', '重做片段'], ['trial', '试拍'], ['image', '图片'], ['voice', '配音'], ['music', '配乐'], ['fx', '音效'], ['text', '文本'], ['preview', '分镜预演'], ['export', '导出'], ['s_image', '工作室图片'], ['s_video', '工作室视频'], ['s_edit', '工作室改视频'], ['s_upscale', '工作室放大'], ['s_audio', '工作室声音']], f.kind || '', set('kind'), '', '类型'), all.length > 1 && select(all, f.model || '', set('model'), '', '模型'), select([['', '所有结果'], ['running', '进行中'], ['done', '完成'], ['failed', '失败'], ['cancelled', '已取消']], f.status || '', set('status'), '', '结果'), select(RANGE, f.days || '', set('days'), '', '时间')],
    open: (r, load) => act(() => detail(r.id, load))(), live: (r) => r.status === 'running', ...o })
}
const records = () => listRecords('records', { columns: RECORD(), empty: '还没有人生成过。用户生成图片、视频、声音或导出成片后，会出现在这里。' })

// ---------- 积分流水 ----------
const POINTS = [{ t: '时间', c: 'when', f: (r) => clock(r.at) }, { t: '用户', c: 'who', f: (r) => (r.name ? human(r.user, r.name) : '已删除的用户') }, { t: '原因', c: 'wide', f: (r) => ktag(...coin(r.reason, r.delta), r.reason) }, { t: '积分', c: 'n', f: (r) => h('b', { class: r.delta > 0 ? 'plus3' : null }, `${r.delta > 0 ? '+' : '−'}${num(Math.abs(r.delta))}`) }]
const listPoints = (key, o) => browse(key, '积分流水', '/admin/ledger', { hint: o.fix ? '搜索原因' : '搜索原因、用户', filters: (f, set) => [select([['', '增加和扣减'], ['in', '只看增加'], ['out', '只看扣减']], f.dir || '', set('dir'), '', '方向'), select(RANGE, f.days || '', set('days'), '', '时间')], sum: (v) => h('p', { class: 'sum' }, '合计增加 ', h('b', {}, num(v.got)), '，扣减 ', h('b', {}, num(v.used))), ...o })
const points = () => listPoints('points', { columns: POINTS, empty: '还没有积分记录。' })

// ---------- 充值订单 ----------
const PAID = { paid: ['done', '已到账'], owed: ['failed', '要退款'], new: ['warn', '等付款'], closed: ['failed', '没有付'] }
const PAYS = [{ t: '时间', c: 'when', f: (r) => clock(r.at) }, POINTS[1], { t: '金额', c: 'n', f: (r) => h('b', {}, yuan(r.fen)) }, { t: '积分', c: 'n', f: (r) => num(r.points) }, { t: '状态', c: 'nw', f: (r) => state(...PAID[r.status]) }, { t: '商户订单号', c: 'wide', f: (r) => h('code', {}, r.id) }]
const listPays = (key, o) => browse(key, '充值订单', '/admin/pays', { noun: '订单', unit: '单', hint: o.fix ? '搜索订单号' : '搜索订单号、用户', filters: (f, set) => [select([['', '所有状态'], ['paid', '已到账'], ['new', '等付款'], ['closed', '没有付'], ['owed', '要退款']], f.status || '', set('status'), '', '状态'), select(RANGE, f.days || '', set('days'), '', '时间')], sum: (v) => h('p', { class: 'sum' }, '到账 ', h('b', {}, num(v.paid)), ' 笔，共 ', h('b', {}, yuan(v.fen)), `，${num(v.points)} 积分`),
  open: (r, load) => modal('充值订单', h('div', { class: 'rec' }, h('div', { class: 'kvs' }, kvi('user', 'red', '用户', r.name || '已删除的用户'), kvi('ticket', 'green', '金额', yuan(r.fen)), kvi('coins', 'amber', '积分', num(r.points)), kvi('timer', 'orange', '下单', clock(r.at, true)), r.paid > 0 && kvi('check', 'green', '到账', clock(r.paid, true)), kvi('screen', 'blue', '付款方式', r.way === 'h5' ? '手机跳转微信' : '扫码'), kv('商户订单号', h('code', {}, r.id)), r.tx && kv('微信支付单号', h('code', {}, r.tx))), h('p', { class: 'dim small' }, r.status === 'owed' ? '付款的时候这个用户已经删除，积分没有地方加。请到微信支付商户平台把钱退给对方。' : r.status === 'paid' ? '要退款，请到微信支付商户平台退，再到“普通用户”里打开对方的页面，点“调整积分”扣回来。' : '用户说付了却没有到账，点“去微信查一下”，查到付了会马上补上。')), [['关闭', null], ...(['paid', 'owed'].includes(r.status) ? [] : [['去微信查一下', async () => { const v = await post(`/admin/pays/${r.id}/check`); toast(v.added ? '查到已经付款，积分补上了。' : v.state === 'paid' ? '已经到账了。' : '微信那边没有付款。'); await load() }, 'p']])]), ...o })
const pays = () => listPays('pays', { columns: PAYS, empty: '还没有人充值。' })

// ---------- 日志 ----------
const LEVEL = { info: ['done', '正常'], warn: ['warn', '提醒'], error: ['failed', '报错'] }
const KINDOF = { login: ['key', 'amber'], admin: ['shield', 'red'], work: ['slate', 'blue'], system: ['gear', 'sand'] }
const LOGS = [{ t: '时间', c: 'when', f: (r) => clock(r.at, true) }, { t: '类别', c: 'nw', f: (r) => ktag(...(KINDOF[r.kind] || KINDOF.system), r.kind_name) }, { t: '级别', c: 'nw', f: (r) => state(...(LEVEL[r.level] || LEVEL.info)) }, { t: '谁做的', c: 'who', f: (r) => (r.name ? human(r.user, r.name) : r.kind === 'system' ? '系统' : '未知') }, { t: '操作', c: 'wide', f: (r) => [h('b', {}, r.act, r.via && h('em', {}, `经${r.via}`)), h('small', {}, [r.detail, r.n > 1 && `${num(r.n)} 次`].filter(Boolean).join('，'))] }, { t: 'IP', c: 'nw opt', f: (r) => r.ip || '' }]
const listLogs = (key, o) => browse(key, '日志', '/admin/logs', { noun: '日志', hint: o.fix ? '搜索操作、详情' : '搜索操作、详情、用户', filters: (f, set) => [select([['', '所有类别'], ['login', '登录'], ['admin', '管理操作'], ['work', '创作操作'], ...(o.fix ? [] : [['system', '系统']])], f.kind || '', set('kind'), '', '类别'), select([['', '所有级别'], ['info', '正常'], ['warn', '提醒'], ['error', '报错']], f.level || '', set('level'), '', '级别'), select(RANGE, f.days || '', set('days'), '', '时间')], columns: LOGS, sum: (v) => h('p', { class: 'sum' }, `${o.fix ? '对方做过的，和别人替对方做的都在这里。' : ''}日志保留 ${v.days} 天。`),
  open: (r) => modal(r.act, h('div', { class: 'rec' }, h('div', { class: 'kvs' }, kvi('timer', 'orange', '时间', clock(r.at, true)), kvi(...(KINDOF[r.kind] || KINDOF.system), '类别', r.kind_name), kvi('flag', { warn: 'amber', error: 'red' }[r.level] || 'green', '级别', (LEVEL[r.level] || LEVEL.info)[1]), kvi('user', 'rose', '谁做的', r.name ? h('span', { class: 'whoc' }, ava(r.name), r.name) : r.kind === 'system' ? '系统' : '未知'), r.via && kvi('chat', 'green', '经由', r.via), r.n > 1 && kvi('list', 'violet', '次数', `${num(r.n)} 次`), r.ip && kvi('globe', 'blue', 'IP', r.ip)), r.detail && h('p', { class: 'pre small' }, r.detail)), [['关闭', null]]), ...o })
const logs = () => listLogs('logs', { empty: '还没有日志。从这个版本开始记录。' })

/** 这一页不在这个人的权限里：菜单照样在，说清楚找谁开 */
export const barred = (k) => desk(k, h('div', { class: 'none' }, h('p', {}, k === 'staff' ? '平台用户只有管理员能管。' : `你的岗位没有开通“${called(k)}”。需要的话，请管理员在“平台用户”里给你加上。`)))
/** 打开后台的一页。ok 说明人还停在这一页 */
export async function open(p, ok) {
  const at = p[1] || 'overview', one = at === 'users' && p[2], name = called(at), show = (t, v) => keep(() => document.querySelector('#app'), () => M.shell(t, v)); if (!pages().length) return M.again() /* 一项都不剩了：回到“只有管理员能用”那一页 */; if (!can(at)) return show(name, barred(at))
  try {
    if (!one) { const v = await { overview, users, staff, records, points, pays, models, logs }[at](ok); if (ok()) show(name, desk(at, v)); return }
    const v = await person(p[2], p[3] || '', ok); if (ok()) show(v[0] && G.me.admin ? '平台用户' : '普通用户', desk(v[0] && G.me.admin ? 'staff' : 'users', v[1]))
  } catch (e) {
    // 权限刚被收回：菜单跟着变；人删掉了：说清楚
    if (e.status === 403) { G.me = (await get('/me')).user || G.me; if (!pages().length) M.again(); else if (ok()) show(name, barred(at)) } else if (one && e.status === 404) { if (ok()) show('普通用户', desk('users', [h('a', { class: 'back', href: '#/admin/users' }, '‹ 普通用户'), h('div', { class: 'none' }, h('p', {}, '没有这位用户，可能已经删除了。'))])) } else throw e
  }
}
