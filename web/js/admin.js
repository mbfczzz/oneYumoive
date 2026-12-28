// 管理后台：概览、用户、生成记录、积分流水、日志。词库也归在这一栏里，页面本身在 main.js
import { G, h, api, get, post, toast, modal, confirm, btn, link, badge, kv, chips, select, check, field, act, loading, icon, bytes } from './core.js'
import { copy as toClip } from './create.js'
import { GEL, topper, stat, ava, ktag, coin, hd, prop, kvi } from './art.js'
import { mlogo } from './lens.js'
/** 每一页：名字、颜色、图标、页头上的实物 */
const NAV = [['overview', '概览', 'blue', 'chart', 'sheet'], ['users', '用户', 'red', 'users', 'rack'], ['records', '生成记录', 'teal', 'film', 'cabinet'], ['models', '模型', 'violet', 'lens', 'camera'], ['points', '积分流水', 'amber', 'coins', 'tokens'], ['pays', '充值订单', 'green', 'ticket', 'tokens'], ['logs', '日志', 'sand', 'page', 'paste'], ['lexicon', '词库', 'orange', 'marks', 'marks']]
/** 后台一页的页头 */
export const cover = (k, ...ops) => { const [, n, c, ic, p] = NAV.find((x) => x[0] === k); return topper(c, ic, n, p, '', ...ops) }
/** main.js 给的：外框、菜单、改名和改密码的弹窗、重画本页 */
let M = {}
export const setup = (m) => (M = m)
/** 每一页选过的筛选和页码：刷新、点进去再回来都还在，退出登录时清掉 */
let F = {}; try { F = JSON.parse(sessionStorage.yy_adm || '{}') } catch { /* 存坏了就当没有 */ }
const mind = (k, v) => { if (v) F[k] = v; sessionStorage.yy_adm = JSON.stringify(F); return F[k] ||= {} }
const picked = new Set()
export const drop = () => { F = {}; picked.clear(); sessionStorage.removeItem('yy_adm') }
const go = (page, f) => { mind(page, { page: 1, ...f }); location.hash = `#/admin/${page}` }
/** 重画一块之后，键盘焦点回到原来那个位置；那个按钮不能按了就落到旁边的 */
function keep(box, paint) {
  const at = (e) => e.getAttribute('aria-label') || e.textContent, a = document.activeElement, has = a && a !== document.body && box().contains(a), k = has && at(a), tag = has && a.tagName, all = () => [...box().querySelectorAll('button,a,input,tr[tabindex]')], i = has ? all().filter((e) => at(e) === k).indexOf(a) : -1
  paint(); if (!has || a.isConnected) return
  const l = all().filter((e) => e.tagName === tag && at(e) === k), e = l[i] || l[0], to = e?.disabled ? [...e.parentNode.querySelectorAll('button')].find((x) => !x.disabled) : e; to?.focus({ preventScroll: true })
}
/** 一批人挨个做：一个没成不耽误后面的，最后把没成的人和原因说清楚 */
async function each(l, f, done) {
  const bad = []; for (const u of l) try { await f(u) } catch (e) { if (e.status === 401) throw e; bad.push([u, e.message]) }
  if (!bad.length) { picked.clear(); return again(done(l.length)) }
  picked.clear(); for (const [u] of bad) picked.add(u.id); await again()
  await modal(bad.length === l.length ? '都没有成功' : `${bad.length} 个人没有成功`, h('div', {}, l.length > bad.length && h('p', { class: 'dim' }, done(l.length - bad.length)), bad.map(([u, m]) => kv(u.name, m)), h('p', { class: 'dim small', style: 'margin-top:14px' }, '没成功的人还选着，可以改一下再试。')), [['知道了', null, 'p']])
}
export const knows = (p) => p.length === 1 || (p.length === 2 && NAV.some(([k]) => k === p[1] && k !== 'lexicon')) || (p.length === 3 && p[1] === 'users')
/** 后台页面的外框：左边一列分页，右边是内容 */
export const desk = (at, body) => { const me = NAV.find(([k]) => k === at) || NAV[0], e = h('div', { class: 'desk gel', style: `--gel:${GEL[me[2]]};--pic:url(${prop(me[4])})` }, h('nav', { class: 'desk-nav', 'aria-label': '管理后台' }, h('b', { 'aria-hidden': 'true' }, '管理后台'), NAV.map(([k, n, c, ic]) => h('a', { href: k === 'lexicon' ? '#/lexicon' : `#/admin/${k}`, style: `--c:${GEL[c]}`, 'aria-current': k === at ? 'page' : null }, h('i', { 'aria-hidden': 'true' }, icon(ic, 16)), n))), h('div', { class: 'desk-body' }, body)); requestAnimationFrame(() => { const n = e.firstChild, a = n.querySelector('[aria-current]'); if (a) n.scrollLeft = a.offsetLeft - (n.clientWidth - a.offsetWidth) / 2 }); return e }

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
  return h('div', { class: 'tb' }, h('table', {}, h('thead', {}, h('tr', {}, cols.map((c) => h('th', { class: c.c || null, scope: 'col' }, c.t)))), h('tbody', {}, rows.map((r) => h('tr', { class: open ? 'go' : null, tabindex: open ? '0' : null, onkeydown: open && ((e) => { if (e.key === 'Enter' && e.target === e.currentTarget) { e.preventDefault(); open(r) } }), onclick: open && ((e) => { if (!e.target.closest('button,a,input,.menu') && !String(getSelection())) open(r) }) }, cols.map((c) => h('td', { class: c.c || null, 'data-t': typeof c.t === 'string' ? c.t : null }, c.f(r))))))))
}
const query = (o) => new URLSearchParams(Object.entries({ ...o, tz: tz() }).filter(([, v]) => v !== '' && v != null)).toString()
const RANGE = [['', '全部时间'], ['1', '今天'], ['7', '最近 7 天'], ['30', '最近 30 天'], ['90', '最近 90 天']]

/** 生成记录、积分流水、日志共用：上面一排筛选，下面表格和翻页。只重画表格，正在输入的搜索不会丢 */
function browse(key, title, path, { filters, columns, open, sum, empty, live, hint }) {
  const f = mind(key); f.page ||= 1; const box = h('div', { class: 'tb-box' }, loading()), total = badge(''), save = h('a', { class: 'btn s', download: '' }, '导出表格'); let seq = 0, timer = 0
  const load = async (quiet) => {
    const my = ++seq; clearTimeout(timer); save.href = `/api${path}?csv&${query({ ...f, page: '' })}`; if (!quiet) box.dataset.wait = 1
    let v; try { v = await get(`${path}?${query(f)}`) } catch (e) { if (my === seq && !quiet && e.status !== 401) total.textContent = '', save.hidden = true, e.net && addEventListener('online', () => my === seq && box.isConnected && load(), { once: true }), box.replaceChildren(h('div', { class: 'none' }, h('p', {}, e.message), btn('再试一次', () => load(), 's'))); return } finally { if (my === seq) delete box.dataset.wait }
    if (my !== seq) return; const pages = Math.max(1, Math.ceil(v.total / v.size)); if (f.page > pages) { f.page = pages; return load() } mind(key)
    total.textContent = `共 ${num(v.total)} 条`; save.hidden = !v.total; const to = (n) => () => { f.page = n; return load().then(() => { if (box.getBoundingClientRect().top < 0) box.scrollIntoView({ block: 'start' }) }) }
    keep(() => box, () => box.replaceChildren(...[sum && sum(v), v.items.length ? table(columns, v.items, open && ((r) => open(r, load))) : h('div', { class: 'none' }, h('p', {}, filtered() ? '没有符合条件的记录。' : empty), filtered() && btn('清除筛选', () => { for (const k in f) delete f[k]; f.page = 1; M.again() }, 's')),
      pages > 1 && h('div', { class: 'pages' }, h('button', { class: 'btn s', type: 'button', disabled: f.page <= 1, onclick: act(to(f.page - 1)) }, '上一页'), h('span', {}, `第 ${f.page} 页，共 ${pages} 页`), h('button', { class: 'btn s', type: 'button', disabled: f.page >= pages, onclick: act(to(f.page + 1)) }, '下一页'))].filter(Boolean)))
    if (live && v.items.some(live)) timer = setTimeout(() => { if (box.isConnected) document.hidden || document.querySelector('dialog[open]') ? (timer = setTimeout(() => box.isConnected && load(true), 5000)) : load(true) }, 5000)
  }
  const filtered = () => Object.entries(f).some(([k, v]) => k !== 'page' && v), set = (k) => (v) => { f[k] = v; f.page = 1; load() }; let wait = 0
  const find = h('input', { type: 'search', placeholder: hint, 'aria-label': `搜索${title}`, value: f.q || '', oninput: (e) => { clearTimeout(wait); wait = setTimeout(() => set('q')(e.target.value.trim()), 300) } })
  load(); return [cover(key, total, save), h('div', { class: 'sift' }, find, filters(f, set)), box]
}
/** 用户筛选的选项。名单取不到也不耽误看记录；筛着的人已经删掉时，也照样列着他 */
const people = async (key) => { const l = await get('/users').catch((e) => { if (e.status === 401) throw e; return [] }), id = F[key]?.user; return [['', '所有用户'], ...l.map((u) => [u.id, u.name]), ...(id && !l.some((u) => u.id === id) ? [[id, l.length ? '已删除的用户' : '选中的用户']] : [])] }

// ---------- 概览 ----------
/** 每天的生成量：做成的在下，失败的接在上面。悬停看当天的数字 */
function chart(v) {
  const max = Math.max(4, ...v.chart.map((d) => d.done + d.failed)), step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500, 1000, 2000, 5000, 10000].find((s) => max / s <= 4) || Math.ceil(max / 4), top = Math.ceil(max / step) * step, day = (t) => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()}` }
  const tip = h('div', { class: 'bars-tip', hidden: true }), each = v.days > 7 ? 5 : 1
  const show = (d, e) => { const b = e.currentTarget; tip.hidden = false; tip.replaceChildren(h('b', {}, day(d.at)), h('span', {}, `做成 ${num(d.done)}`), h('span', {}, `失败 ${num(d.failed)}`), h('span', {}, `用掉 ${num(d.points)} 积分`)); const x = b.offsetLeft, side = x - tip.offsetWidth - 8; tip.style.left = `${side >= 0 ? side : x + b.offsetWidth + 8}px` }
  return h('figure', { class: 'bars' }, h('figcaption', {}, hd('每天的生成量', 'bars'), h('span', {}, h('i', {}), '做成'), h('span', {}, h('i', { class: 'x' }), '失败')),
    h('div', { class: 'bars-in' }, h('div', { class: 'bars-y', 'aria-hidden': 'true' }, Array.from({ length: top / step + 1 }, (_, i) => h('span', { style: `bottom:${(i * step / top) * 100}%` }, num(i * step)))),
      h('div', { class: 'bars-x' }, v.chart.map((d, i) => h('div', { class: 'day', tabindex: '0', role: 'img', 'aria-label': `${day(d.at)}，做成 ${d.done}，失败 ${d.failed}，用掉 ${d.points} 积分`, onpointerenter: (e) => show(d, e), onfocus: (e) => show(d, e), onpointerleave: () => (tip.hidden = true), onblur: () => (tip.hidden = true) }, h('div', {}, d.failed > 0 && h('i', { class: 'x', style: `height:${(d.failed / top) * 100}%` }), d.done > 0 && h('i', { style: `height:${(d.done / top) * 100}%` })), h('small', { 'aria-hidden': 'true' }, (v.chart.length - 1 - i) % each === 0 ? day(d.at) : ''))), tip)))
}
async function overview(ok) {
  const days = mind('overview').days || '7', v = await get(`/admin/overview?${query({ days })}`); if (!ok()) return
  const all = v.done + v.failed, rate = all ? `${Math.round((v.done / all) * 1000) / 10}%` : '还没有', to = (page, f) => () => go(page, f)
  return [cover('overview', chips([['7', '最近 7 天'], ['30', '最近 30 天']], days, (x) => { mind('overview', { days: x }); M.again() })),
    h('div', { class: 'stats3' }, stat('users', 'red', '用户', num(v.users), `新来 ${num(v.new_users)}，活跃 ${num(v.active)}`, to('users', {})), stat('film', 'blue', '生成', num(all), v.running ? `${num(v.running)} 条正在进行` : '现在没有在生成的', to('records', { days })), stat('check', 'green', '成功率', rate, `失败 ${num(v.failed)} 条`, to('records', { days, status: 'failed' }), all ? v.done / all : 0), stat('coins', 'amber', '用掉的积分', num(v.spent), '已扣除退回的', to('points', { days, dir: 'out' }))),
    h('section', { class: 'card' }, chart(v)),
    h('div', { class: 'g2' }, h('section', { class: 'card' }, hd('最近失败', 'flag'), v.fails.length ? h('div', { class: 'mini' }, v.fails.map((x) => h('button', { type: 'button', onclick: act(() => detail(x.id, M.again)) }, h('b', {}, x.title || x.kind), h('span', {}, x.error || '没有给出原因'), h('small', {}, `${x.name}，${x.kind}，${clock(x.at)}`)))) : h('p', { class: 'dim' }, '这段时间没有失败的生成。')),
      h('section', { class: 'card' }, hd('用得最多', 'star'), v.top.length ? h('div', { class: 'rank' }, v.top.map((x) => h('div', {}, x.user ? h('a', { href: `#/admin/users/${x.user}` }, ava(x.name), x.name) : h('span', {}, ava(x.name), x.name), h('i', { 'aria-hidden': 'true' }, h('u', { style: `width:${(x.n / v.top[0].n) * 100}%` })), h('b', {}, `${num(x.n)} 次`), h('small', {}, `${num(x.points)} 积分`)))) : h('p', { class: 'dim' }, '这段时间还没有人生成。'))),
    h('section', { class: 'card' }, hd('系统状态', 'gear'), h('div', { class: 'sys' }, kv('模型服务', v.relay ? '已接入' : h('a', { class: 'link', href: '#/settings' }, '还没接入，去设置')), kv('工作室引擎', v.engine ? '正常' : '没有启动', v.engine ? '' : 'red'), kv('磁盘剩余', `${bytes(v.free)} / ${bytes(v.size)}`, v.size && v.free / v.size < 0.1 ? 'red' : ''), kv('今天的报错', v.errors ? h('button', { class: 'link', type: 'button', onclick: to('logs', { level: 'error', days: '1' }) }, `${num(v.errors)} 条，去看看`) : '没有'), kv('今天登录失败', v.bad_logins ? h('button', { class: 'link', type: 'button', onclick: to('logs', { kind: 'login', level: 'warn', days: '1' }) }, `${num(v.bad_logins)} 次，去看看`) : '没有'), kv('影片总数', num(v.films))))]
}

// ---------- 用户 ----------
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
const set = async (u, b, m) => { await api('PATCH', `/users/${u.id}`, b); await again(m) }
const stop = async (u) => { if (await confirm(`停用“${u.name}”？`, '对方会立刻退出，不能再登录。影片和积分都留着，可以随时恢复。', '停用')) await set(u, { off: true }, '已停用。') }
const kill = async (u) => { if (await confirm(`删除“${u.name}”？`, `${u.films ? `对方的 ${u.films} 部影片，连同素材和成片` : '这个账号和它的记录'}都会从服务器删掉，不能恢复。只是不想让对方登录，可以改用“停用”。`, '删除')) { await api('DELETE', `/users/${u.id}`); if (location.hash.startsWith('#/admin/users/')) { toast('已删除。'); location.replace('#/admin/users') } else await again('已删除。') } }
const role = async (u) => { if (u.admin || (await confirm(`把“${u.name}”设为管理员？`, '管理员能进工作室和管理后台、改模型服务设置、管理其他用户。', '设为管理员'))) await set(u, { admin: !u.admin }, u.admin ? '已改为普通成员。' : '已设为管理员。') }
const kick = async (u) => { if (await confirm(`让“${u.name}”退出登录？`, '对方在所有设备上都要重新登录，密码不变。', '退出登录')) { const r = await post(`/admin/users/${u.id}/logout`); await again(r.devices ? `已退出 ${r.devices} 台设备。` : '对方现在没有登录的设备。') } }
const actions = (u) => [['调整积分', () => grant([u])], ['改用户名', () => M.rename(u)], [u.id === G.me.id ? '修改密码' : '重设密码', () => M.password(u)], ...(u.id === G.me.id ? [] : [['让对方退出登录', () => kick(u)], [u.admin ? '改为普通成员' : '设为管理员', () => role(u)], u.off ? ['恢复使用', () => set(u, { off: false }, '已恢复，对方可以登录了。')] : ['停用', () => stop(u)], ['删除', () => kill(u), { red: true }]])]
const tags = (u) => [u.id === G.me.id && h('em', {}, '你'), u.admin && h('em', {}, '管理员'), u.off && h('em', { class: 'red' }, '已停用')]
async function add() {
  const n = { name: '', password: '', admin: false }
  if (await modal('添加用户', h('div', {}, field('用户名', '', (x) => (n.name = x), { max: 40, auto: 'off', focus: 1 }), field('初始密码（至少 8 位）', '', (x) => (n.password = x), { type: 'password' }), check('设为管理员（能进工作室和管理后台）', false, (x) => (n.admin = x)), h('p', { class: 'dim small' }, '新用户没有积分，添加以后点“调整积分”给对方加。')), [['取消', false], ['添加', async () => { if (!n.name.trim()) return toast('请填写用户名。', true), false; await post('/users', n) }, 'p']])) await again(`已添加“${n.name.trim()}”。把用户名和初始密码告诉对方就能登录。`)
}
async function users(ok) {
  const l = await get('/users'); if (!ok()) return
  const f = mind('users'), box = h('div', { class: 'tb-box' }), bar = h('div', { class: 'picked', hidden: true }), n = badge(''), on = picked, SORT = { new: (a, b) => b.created - a.created, seen: (a, b) => b.seen - a.seen, points: (a, b) => b.points - a.points, used: (a, b) => b.used - a.used, bytes: (a, b) => b.bytes - a.bytes }
  const seen = () => { const s = (f.q || '').toLowerCase(); return l.filter((u) => (!s || u.name.toLowerCase().includes(s)) && (!f.role || (f.role === 'admin') === u.admin) && (!f.off || (f.off === '1') === u.off)).sort(SORT[f.sort] || SORT.new) }
  const flip = (off) => async () => { const t = l.filter((u) => on.has(u.id) && u.id !== G.me.id && u.off !== off); if (off && !(await confirm(`停用 ${t.length} 个人？`, `${t.slice(0, 8).map((u) => u.name).join('、')}${t.length > 8 ? '等' : ''}会立刻退出，不能再登录。影片和积分都留着，可以随时恢复。`, '停用'))) return; await each(t, (u) => api('PATCH', `/users/${u.id}`, { off }), (n) => (off ? `已停用 ${n} 人。` : `已恢复 ${n} 人，可以登录了。`)) }
  const save = () => { const cell = (x) => `"${String(x).replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`, day = (t) => (t ? new Date(t).toLocaleString('zh-CN') : ''), rows = [['用户名', '身份', '状态', '积分', '用掉', '影片', '占用（MB）', '上次来', '加入时间'], ...seen().map((u) => [u.name, u.admin ? '管理员' : '普通成员', u.off ? '已停用' : '正常', u.points, u.used, u.films, Math.round(u.bytes / 2 ** 20), day(u.seen), day(u.created)])], a = h('a', { href: URL.createObjectURL(new Blob(['\ufeff' + rows.map((r) => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv' })), download: 'users.csv' }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 9000) }
  const draw = () => {
    mind('users'); const v = seen(); for (const id of on) if (!v.some((u) => u.id === id)) on.delete(id)
    const tick = (label, yes, go) => h('input', { type: 'checkbox', 'aria-label': label, checked: yes, onchange: (e) => { go(e.target.checked); draw() } }), wide = f.q || f.role || f.off
    n.textContent = v.length === l.length ? `共 ${num(l.length)} 人` : `${num(v.length)} / ${num(l.length)} 人`
    keep(() => box, () => box.replaceChildren(v.length ? table([{ t: tick('全选', v.every((u) => on.has(u.id)), (y) => v.forEach((u) => (y ? on.add(u.id) : on.delete(u.id)))), c: 'pickbox', f: (u) => tick(`选中 ${u.name}`, on.has(u.id), (y) => (y ? on.add(u.id) : on.delete(u.id))) },
      { t: '用户', c: 'who', f: (u) => h('div', { class: 'whoc' }, ava(u.name), h('a', { href: `#/admin/users/${u.id}` }, u.name), tags(u)) }, { t: '积分', c: 'n', f: (u) => num(u.points) }, { t: '用掉', c: 'n', f: (u) => num(u.used) }, { t: '影片', c: 'n', f: (u) => num(u.films) }, { t: '占用空间', c: 'n', f: (u) => bytes(u.bytes) }, { t: '上次来', c: 'lab nw', f: (u) => ago(u.seen) }, { t: '加入时间', c: 'opt nw', f: (u) => new Date(u.created).toLocaleDateString('zh-CN') }, { t: '', c: 'more', f: (u) => M.menu(actions(u), u.name) }], v, (u) => (location.hash = `#/admin/users/${u.id}`)) : h('div', { class: 'none' }, h('p', {}, '没有符合条件的用户。'), wide && btn('清除筛选', () => { mind('users', { sort: f.sort }); M.again() }, 's'))))
    const p = l.filter((u) => on.has(u.id)), can = (off) => p.some((u) => u.id !== G.me.id && u.off !== off); bar.hidden = !p.length
    keep(() => bar, () => bar.replaceChildren(...[h('span', {}, `选中 ${p.length} 人`), btn('调整积分', () => grant(p), 's'), can(true) && btn('停用', flip(true), 's'), can(false) && btn('恢复使用', flip(false), 's'), link('取消选择', () => { on.clear(); draw() })].filter(Boolean)))
  }
  const by = (k, list, label) => select(list, f[k] || list[0][0], (x) => { f[k] = x; draw() }, '', label)
  draw(); return [cover('users', n, btn('导出表格', save, 's'), btn('添加用户', add, 'p s')), h('div', { class: 'sift' }, h('input', { type: 'search', placeholder: '搜索用户名', 'aria-label': '搜索用户名', value: f.q || '', oninput: (e) => { f.q = e.target.value.trim(); draw() } }), by('role', [['', '所有身份'], ['admin', '管理员'], ['member', '普通成员']], '身份'), by('off', [['', '所有状态'], ['0', '正常'], ['1', '已停用']], '状态'), by('sort', [['new', '最近加入'], ['seen', '最近来过'], ['points', '积分最多'], ['used', '用得最多'], ['bytes', '占用最多']], '排序')), bar, box]
}
/** 一张表的名字：图标和颜色跟着左边那一栏 */
const named = (t, page) => { const [, , c, ic] = NAV.find((x) => x[0] === page); return h('h2', { style: `--c:${GEL[c]}` }, icon(ic, 18), t) }
async function person(id, ok) {
  const [u, use, rec, led, log] = await Promise.all([get(`/admin/users/${id}`), get(`/admin/models?user=${id}`), get(`/admin/records?user=${id}`), get(`/admin/ledger?user=${id}`), get(`/admin/logs?user=${id}`)]); if (!ok()) return
  const more = (page) => h('button', { class: 'link', type: 'button', onclick: () => go(page, { user: id }) }, '查看全部'), sec = (t, page, v, cols, none, open) => h('section', { class: 'card' }, h('div', { class: 'head sm' }, named(t, page), v.total > 5 && more(page)), v.items.length ? table(cols, v.items.slice(0, 5), open) : h('p', { class: 'dim' }, none)), r = u.records
  return [h('a', { class: 'back', href: '#/admin/users' }, '‹ 所有用户'), h('div', { class: 'head person' }, ava(u.name), h('h1', {}, u.name), h('span', { class: 'tags' }, tags(u)), btn('调整积分', () => grant([u]), 'p s'), M.menu(actions(u).slice(1), u.name)),
    h('div', { class: 'stats3' }, stat('coins', 'amber', '可用积分', num(u.points), `生成一共用掉 ${num(u.used)}`), stat('film', 'blue', '生成', num(Object.values(r).reduce((a, b) => a + b, 0)), `做成 ${num(r.done)}，失败 ${num(r.failed)}`), stat('slate', 'violet', '影片', num(u.films), u.binned ? `回收站里还有 ${num(u.binned)} 部` : `素材占用 ${bytes(u.bytes)}`), stat('screen', 'teal', '登录中的设备', num(u.devices), `上次来：${ago(u.seen)}`)),
    h('section', { class: 'card' }, h('div', { class: 'head sm' }, named('用过的模型', 'models')), use.length ? uses(use, { user: id }) : h('p', { class: 'dim' }, '还没有用过模型。')),
    sec('最近生成', 'records', rec, RECORD().filter((c) => c.t !== '用户'), '还没有生成过。', (x) => detail(x.id, M.again)), sec('积分流水', 'points', led, POINTS.filter((c) => c.t !== '用户'), '没有积分记录。'), sec('操作日志', 'logs', log, LOGS().filter((c) => c.t !== '用户'), '还没有操作记录。'),
    h('p', { class: 'dim small' }, `${new Date(u.created).toLocaleDateString('zh-CN')} 加入`)]
}

// ---------- 生成记录 ----------
/** 每一类生成的图标和颜色 */
const SORT2 = { video: ['film', 'blue'], redo: ['again', 'blue'], trial: ['split', 'violet'], image: ['image', 'rose'], voice: ['mic', 'green'], music: ['music', 'rose'], fx: ['ear', 'teal'], text: ['page', 'sand'], preview: ['frames', 'teal'], export: ['screen', 'amber'], s_image: ['image', 'rose'], s_video: ['camera', 'blue'], s_edit: ['wand', 'violet'], s_upscale: ['crop', 'violet'], s_audio: ['ear', 'green'] }
const RECORD = () => [{ t: '时间', c: 'when', f: (r) => clock(r.at) }, { t: '用户', c: 'who', f: (r) => (r.name ? h('a', { class: 'whoc', href: `#/admin/users/${r.user}` }, ava(r.name), h('span', {}, r.name)) : nobody(r)) }, { t: '类型', c: 'nw', f: (r) => ktag(...(SORT2[r.kind] || ['spark', 'sand']), r.kind_name) }, { t: '内容', c: 'wide', f: (r) => h('div', { class: 'has-thumb' }, thumb(r), h('div', {}, h('b', {}, r.title || '没有标题'), h('small', {}, r.error || [r.film && `《${r.film}》`, r.model].filter(Boolean).join('　')))) }, { t: '结果', c: 'nw', f: (r) => state(r.status, STAGE[r.stage] || r.status_name) }, { t: '积分', c: 'n', f: (r) => num(r.points) }]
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
  const r = await get(`/admin/records/${id}`), src = `/api/admin/records/${id}`, wait = r.stage === 'queued' && /^(video|image|redo|trial|preview)$/.test(r.kind), fail = r.status === 'failed'
  const cells = [['模型', r.model], ...Object.entries(r.params || {}).filter(([k]) => PARAM[k]).map(([k, v]) => [PARAM[k], said(k, v)]), ['积分', num(r.points)], ['用时', took(r)]].filter(([, v]) => v)
  const v = await modal('生成记录', h('div', { class: 'rec' },
    h('div', { class: 'rec-top' }, r.name ? h('a', { href: `#/admin/users/${r.user}` }, r.name) : h('span', {}, nobody(r)), h('span', {}, r.kind_name), r.film && h('span', {}, `《${r.film}》`), h('time', {}, clock(r.at, true)), state(r.status, STAGE[r.stage] || r.stage)),
    fail && h('p', { class: 'gen-bad' }, r.error || '没有给出原因。'),
    part('生成结果', r.media.length > 1 && r.media.length, r.media.length ? h('div', { class: 'gen-out' + (r.media.length > 1 ? ' many' : '') }, r.media.map((t, n) => shown(t, `${src}/file?n=${n}`, '生成的结果'))) : gone(fail ? '没有做成，没有结果' : r.status === 'cancelled' ? '已取消，没有结果' : r.status === 'done' ? '文件已失效，或已经被删掉' : '还在生成')),
    r.kind !== 'export' && part('提示词', '', r.prompt ? [h('p', { class: 'gen-say' }, r.prompt), copy(r.prompt)] : gone(r.title || '没有提示词')),
    r.kind !== 'export' && part('输入素材', r.inputs.length, r.inputs.length ? h('div', { class: 'gen-in' }, r.inputs.map((x, n) => h('figure', {}, x.type ? shown(x.type, `${src}/input/${n}`, x.name || `素材 ${n + 1}`) : gone('素材已失效'), h('figcaption', {}, x.name || `素材 ${n + 1}`)))) : gone(/^s_/.test(r.kind) && !r.calls.length ? '没有留下素材记录' : '只用了文字，没有上传素材')),
    part('生成参数', '', h('dl', { class: 'gen-set' }, cells.map(([k, x]) => h('div', {}, h('dt', {}, k), h('dd', {}, x))))),
    r.model_id && r.model_id !== 'preview' && part('模型调用', '请求和返回', r.calls.length ? r.calls.map((c, i) => wire(c, c.method === 'POST' && i === 0)) : gone(wait ? '还没有提交' : '没有留下调用记录：这条早于这个版本，或已超过 90 天')),
    part('技术信息', '', kv('记录编号', h('code', {}, r.id)), r.task && kv('模型服务任务号', h('code', {}, r.task)), r.model_id && kv('模型编号', h('code', {}, r.model_id)), r.note && kv('备注', r.note)),
    h('p', { class: 'dim small' }, '密钥已隐藏，太长的内容截短了。')), [wait && ['停下，不生成了', 'stop'], ['关闭', null]].filter(Boolean), true)
  if (v === 'stop' && (await confirm('停下这一条？', `“${r.title}”还在排队。停下后不会生成，积分会退回给对方。`, '停下'))) { await post(`/admin/records/${id}/stop`); toast('已停下，积分退回了。'); await done?.() }
}

// ---------- 按模型统计 ----------
/** 一个模型一行：成功、失败、进行中的比例，次数和积分。点一行看它的生成记录 */
const uses = (l, f, who) => h('div', { class: 'uses' }, l.map((m) => { const w = (n) => `width:${(n / m.calls) * 100}%`; return h('button', { type: 'button', onclick: () => go('records', { ...f, model: m.id }) }, h('span', { class: 'use-n' }, mlogo(m), h('b', {}, m.name), h('small', {}, m.kinds.join('、'))),
  h('span', { class: 'use-b', role: 'img', 'aria-label': `成功 ${m.done}，失败 ${m.failed}，进行中 ${m.running}` }, h('i', { style: w(m.done) }), h('i', { class: 'x', style: w(m.failed) }), h('i', { class: 'r', style: w(m.running) })),
  h('span', { class: 'use-s' }, [`成功 ${num(m.done)}`, `失败 ${num(m.failed)}`, m.running && `进行中 ${num(m.running)}`, m.ms && `平均等 ${Math.max(1, Math.round(m.ms / 1000))} 秒`, who && m.users && `${num(m.users)} 人用过`, `最近 ${clock(m.last)}`].filter(Boolean).map((t) => h('span', {}, t))),
  h('span', { class: 'use-f' }, h('b', {}, `${num(m.calls)} 次`), h('small', {}, `${num(m.points)} 积分`))) }))
async function models(ok) {
  const f = mind('models'), l = await get(`/admin/models?${query({ days: f.days, user: f.user })}`), us = await people('models'); if (!ok()) return
  const sum = (k) => l.reduce((a, m) => a + m[k], 0), end = sum('done') + sum('failed'), set = (k) => (v) => { mind('models', { ...f, [k]: v }); M.again() }
  return [cover('models', badge(`用过 ${num(l.length)} 个`), h('a', { class: 'btn s', href: '#/settings' }, '用哪些模型')), h('div', { class: 'sift' }, select(us, f.user || '', set('user'), '', '用户'), select(RANGE, f.days || '', set('days'), '', '时间')),
    l.length ? [h('div', { class: 'stats3' }, stat('lens', 'violet', '用过的模型', num(l.length), '点一个看它的记录'), stat('film', 'blue', '生成', num(sum('calls')), sum('running') ? `${num(sum('running'))} 条正在进行` : '现在没有在生成的'), stat('check', 'green', '成功率', end ? `${Math.round((sum('done') / end) * 1000) / 10}%` : '还没有', `失败 ${num(sum('failed'))} 条`, null, end ? sum('done') / end : 0), stat('coins', 'amber', '用掉的积分', num(sum('points')), '已扣除退回的')), h('section', { class: 'card' }, uses(l, { user: f.user || '', days: f.days || '' }, !f.user))]
      : h('div', { class: 'none' }, h('p', {}, f.user || f.days ? '这个范围里还没有用过模型。' : '还没有人用过模型。生成图片、视频或声音后，会按模型统计在这里。'), (f.user || f.days) && btn('清除筛选', () => { mind('models', { user: '', days: '' }); M.again() }, 's'))]
}
async function records(ok) {
  const [us, ms] = await Promise.all([people('records'), get('/admin/models').catch((e) => { if (e.status === 401) throw e; return [] })]); if (!ok()) return
  const at = F.records?.model, all = [['', '所有模型'], ...ms.map((m) => [m.id, m.name]), ...(at && !ms.some((m) => m.id === at) ? [[at, at]] : [])]
  return browse('records', '生成记录', '/admin/records', { hint: '搜索内容、影片、用户、原因', filters: (f, set) => [select(us, f.user || '', set('user'), '', '用户'), select([['', '所有类型'], ['video', '视频'], ['redo', '重做片段'], ['trial', '试拍'], ['image', '图片'], ['voice', '配音'], ['music', '配乐'], ['fx', '音效'], ['text', '文本'], ['preview', '分镜预演'], ['export', '导出'], ['s_image', '工作室图片'], ['s_video', '工作室视频'], ['s_edit', '工作室改视频'], ['s_upscale', '工作室放大'], ['s_audio', '工作室声音']], f.kind || '', set('kind'), '', '类型'), select(all, f.model || '', set('model'), '', '模型'), select([['', '所有结果'], ['running', '进行中'], ['done', '完成'], ['failed', '失败'], ['cancelled', '已取消']], f.status || '', set('status'), '', '结果'), select(RANGE, f.days || '', set('days'), '', '时间')],
    columns: RECORD(), open: (r, load) => act(() => detail(r.id, load))(), empty: '还没有人生成过。用户生成图片、视频、声音或导出成片后，会出现在这里。', live: (r) => r.status === 'running' })
}

// ---------- 积分流水 ----------
const POINTS = [{ t: '时间', c: 'when', f: (r) => clock(r.at) }, { t: '用户', c: 'who', f: (r) => (r.name ? h('a', { class: 'whoc', href: `#/admin/users/${r.user}` }, ava(r.name), h('span', {}, r.name)) : '已删除的用户') }, { t: '原因', c: 'wide', f: (r) => ktag(...coin(r.reason, r.delta), r.reason) }, { t: '积分', c: 'n', f: (r) => h('b', { class: r.delta > 0 ? 'plus3' : null }, `${r.delta > 0 ? '+' : '−'}${num(Math.abs(r.delta))}`) }]
async function points(ok) {
  const us = await people('points'); if (!ok()) return
  return browse('points', '积分流水', '/admin/ledger', { hint: '搜索原因、用户', filters: (f, set) => [select(us, f.user || '', set('user'), '', '用户'), select([['', '增加和扣减'], ['in', '只看增加'], ['out', '只看扣减']], f.dir || '', set('dir'), '', '方向'), select(RANGE, f.days || '', set('days'), '', '时间')], columns: POINTS, empty: '还没有积分记录。', sum: (v) => h('p', { class: 'sum' }, '合计增加 ', h('b', {}, num(v.got)), '，扣减 ', h('b', {}, num(v.used))) })
}

// ---------- 充值订单 ----------
const PAID = { paid: ['done', '已到账'], owed: ['failed', '要退款'], new: ['warn', '等付款'], closed: ['failed', '没有付'] }, yuan = (n) => `¥${(n / 100).toLocaleString()}`
const PAYS = [{ t: '时间', c: 'when', f: (r) => clock(r.at) }, POINTS[1], { t: '金额', c: 'n', f: (r) => h('b', {}, yuan(r.fen)) }, { t: '积分', c: 'n', f: (r) => num(r.points) }, { t: '状态', c: 'nw', f: (r) => state(...PAID[r.status]) }, { t: '商户订单号', c: 'wide', f: (r) => h('code', {}, r.id) }]
async function pays(ok) {
  const us = await people('pays'); if (!ok()) return
  return browse('pays', '充值订单', '/admin/pays', { hint: '搜索订单号、用户', filters: (f, set) => [select(us, f.user || '', set('user'), '', '用户'), select([['', '所有状态'], ['paid', '已到账'], ['new', '等付款'], ['closed', '没有付'], ['owed', '要退款']], f.status || '', set('status'), '', '状态'), select(RANGE, f.days || '', set('days'), '', '时间')], columns: PAYS, empty: '还没有人充值。', sum: (v) => h('p', { class: 'sum' }, '到账 ', h('b', {}, num(v.paid)), ' 笔，共 ', h('b', {}, yuan(v.fen)), `，${num(v.points)} 积分`),
    open: (r, load) => modal('充值订单', h('div', { class: 'rec' }, h('div', { class: 'kvs' }, kvi('user', 'red', '用户', r.name || '已删除的用户'), kvi('ticket', 'green', '金额', yuan(r.fen)), kvi('coins', 'amber', '积分', num(r.points)), kvi('timer', 'orange', '下单', clock(r.at, true)), r.paid > 0 && kvi('check', 'green', '到账', clock(r.paid, true)), kvi('screen', 'blue', '付款方式', r.way === 'h5' ? '手机跳转微信' : '扫码'), kv('商户订单号', h('code', {}, r.id)), r.tx && kv('微信支付单号', h('code', {}, r.tx))), h('p', { class: 'dim small' }, r.status === 'owed' ? '付款的时候这个用户已经删除，积分没有地方加。请到微信支付商户平台把钱退给对方。' : r.status === 'paid' ? '要退款，请到微信支付商户平台退，再到“用户”里把积分扣回来。' : '用户说付了却没有到账，点“去微信查一下”，查到付了会马上补上。')), [['关闭', null], ...(['paid', 'owed'].includes(r.status) ? [] : [['去微信查一下', async () => { const v = await post(`/admin/pays/${r.id}/check`); toast(v.added ? '查到已经付款，积分补上了。' : v.state === 'paid' ? '已经到账了。' : '微信那边没有付款。'); await load() }, 'p']])]) })
}

// ---------- 日志 ----------
const LEVEL = { info: ['done', '正常'], warn: ['warn', '提醒'], error: ['failed', '报错'] }
const KINDOF = { login: ['key', 'amber'], admin: ['shield', 'red'], work: ['slate', 'blue'], system: ['gear', 'sand'] }
const LOGS = () => [{ t: '时间', c: 'when', f: (r) => clock(r.at, true) }, { t: '类别', c: 'nw', f: (r) => ktag(...(KINDOF[r.kind] || KINDOF.system), r.kind_name) }, { t: '级别', c: 'nw', f: (r) => state(...(LEVEL[r.level] || LEVEL.info)) }, { t: '用户', c: 'who', f: (r) => r.name || (r.kind === 'system' ? '系统' : '未知') }, { t: '操作', c: 'wide', f: (r) => [h('b', {}, r.act, r.via && h('em', {}, `经${r.via}`)), h('small', {}, [r.detail, r.n > 1 && `${num(r.n)} 次`].filter(Boolean).join('，'))] }, { t: 'IP', c: 'nw opt', f: (r) => r.ip || '' }]
async function logs(ok) {
  const us = await people('logs'); if (!ok()) return
  return browse('logs', '日志', '/admin/logs', { hint: '搜索操作、详情、用户', filters: (f, set) => [select([['', '所有类别'], ['login', '登录'], ['admin', '管理操作'], ['work', '创作操作'], ['system', '系统']], f.kind || '', set('kind'), '', '类别'), select([['', '所有级别'], ['info', '正常'], ['warn', '提醒'], ['error', '报错']], f.level || '', set('level'), '', '级别'), select(us, f.user || '', set('user'), '', '用户'), select(RANGE, f.days || '', set('days'), '', '时间')], columns: LOGS(), empty: '还没有日志。从这个版本开始记录。', sum: (v) => h('p', { class: 'sum' }, `日志保留 ${v.days} 天。`),
    open: (r) => modal(r.act, h('div', { class: 'rec' }, h('div', { class: 'kvs' }, kvi('timer', 'orange', '时间', clock(r.at, true)), kvi(...(KINDOF[r.kind] || KINDOF.system), '类别', r.kind_name), kvi('flag', { warn: 'amber', error: 'red' }[r.level] || 'green', '级别', (LEVEL[r.level] || LEVEL.info)[1]), kvi('user', 'rose', '用户', r.name ? h('span', { class: 'whoc' }, ava(r.name), r.name) : r.kind === 'system' ? '系统' : '未知'), r.via && kvi('chat', 'green', '经由', r.via), r.n > 1 && kvi('list', 'violet', '次数', `${num(r.n)} 次`), r.ip && kvi('globe', 'blue', 'IP', r.ip)), r.detail && h('p', { class: 'pre small' }, r.detail)), [['关闭', null]]) })
}

/** 打开后台的一页。ok 说明人还停在这一页 */
export async function open(p, ok) {
  const at = p[1] || 'overview'; const show = (t, k, v) => keep(() => document.querySelector('#app'), () => M.shell(t, desk(k, v)))
  if (at === 'users' && p[2]) {
    let v; try { v = await person(p[2], ok) } catch (e) { if (e.status !== 404) throw e; v = [h('a', { class: 'back', href: '#/admin/users' }, '‹ 所有用户'), h('div', { class: 'none' }, h('p', {}, '没有这位用户，可能已经删除了。'))] }
    return ok() && show('用户', 'users', v)
  }
  const v = await { overview, users, records, models, points, pays, logs }[at](ok); if (ok()) show(NAV.find((x) => x[0] === at)[1], at, v)
}
