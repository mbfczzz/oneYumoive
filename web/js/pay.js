// 充值：选金额，微信付款，到账。管理员在设置里填商户号、定价格
import { G, h, api, get, post, toast, modal, confirm, btn, link, field, check, act, icon, banner, ODD, forPage } from './core.js'
import { fi, coin, ktag } from './art.js'

const yuan = (fen) => (fen / 100).toLocaleString(), num = (n) => n.toLocaleString()
/** 微信自己的标识 */
const wxlogo = () => h('img', { class: 'wxlogo', src: '/img/brand/wechat.svg?v=1', alt: '' })
const inWx = /MicroMessenger/i.test(navigator.userAgent), phone = /Android|iPhone|iPad|iPod|HarmonyOS|Mobile/i.test(navigator.userAgent)
/** 顶栏和本页上的余额跟着变 */
const have = (n) => { if (G.me) G.me.points = n; for (const e of document.querySelectorAll('[data-points]')) e.textContent = `${num(n)} 积分`; for (const e of document.querySelectorAll('[data-purse]')) e.textContent = num(n) }

/** 充值。need：还差多少积分，先替他挑好够用的那一档。到账返回 true */
export async function topup(need = 0) {
  const c = await forPage(get('/pay')); if (!c.on) return void modal('还不能在线充值', h('p', {}, G.me.admin ? ['微信支付还没有开通。到 ', h('a', { href: '#/settings' }, '设置'), ' 里填好商户号就能用；现在可以在“管理后台”里点开一个人，用“调整积分”直接加。'] : '请联系客服充值。'), [['知道了', null, 'p']])
  let n = c.packs.find((x) => x * c.rate >= need) || Math.min(c.max, Math.max(c.min, Math.ceil(need / c.rate))), own = !c.packs.includes(n), was = own ? c.packs[0] : n /* 刚才点的是哪一档 */
  for (;;) {
    const got = h('em', { role: 'status' }), box = h('div', { class: 'packs', role: 'radiogroup', 'aria-label': '充多少' })
    // 自己填的那一格：填了它就是选了它，右头马上写着能得多少
    const type = h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'off', value: own ? n : '', placeholder: '自己填', 'aria-label': `自己填（${c.min} 到 ${num(c.max)} 元）`, oninput: (e) => { const x = e.target.value.trim(); n = /^\d+$/.test(x) ? +x : 0; own = !!x; if (!x) n = was; draw() } }), other = h('label', { class: 'pack mine' }, type, h('i', {}, '元'), got)
    const draw = () => { box.replaceChildren(...c.packs.map((x) => h('button', { type: 'button', role: 'radio', class: `pack${!own && x === n ? ' on' : ''}`, 'aria-checked': String(!own && x === n), onclick: () => { n = was = x; own = false; type.value = ''; draw(); box.querySelector('.on')?.focus() } }, h('b', {}, num(x * c.rate)), h('small', {}, '积分'), h('span', {}, `${num(x)} 元`)))); const fits = n >= c.min && n <= c.max; other.classList.toggle('on', own && fits); other.classList.toggle('no', own && !fits); type.setAttribute('aria-invalid', String(own && !fits)); got.textContent = own && fits ? `得 ${num(n * c.rate)} 积分` : own && /\D/.test(type.value.trim()) ? '要填整数' : `${own ? '要填 ' : ''}${c.min} 到 ${num(c.max)}${own ? '' : ' 元'}` }
    draw()
    const o = await modal('充值积分', h('div', { class: 'pay' }, need > 0 && h('p', { class: 'dim' }, `还差 ${num(need)} 积分。`), box, other, h('p', { class: 'dim small' }, `1 元 = ${num(c.rate)} 积分。积分只能在本站使用。`)), [['取消', null], [[wxlogo(), '微信支付'], async () => {
      if (!(n >= c.min && n <= c.max)) { toast(`填 ${c.min} 到 ${num(c.max)} 之间的整数。`, true); return false }
      return post('/pay', { yuan: n, points: n * c.rate, way: phone && !inWx && c.h5 ? 'h5' : 'native' }).catch((e) => { if (e.code !== 'price') throw e; return { price: e.message } })
    }, 'p']])
    if (!o) return false
    if (o.price) { toast(o.price, true); Object.assign(c, await get('/pay')); own = !c.packs.includes(n); continue }
    const r = await wait(o); if (r !== 'again') return r
  }
}
/** 等他付。每两秒问一次；过了时间说清楚，可以重新来 */
function wait(o) {
  let over = false, timer = 0; const till = performance.now() + o.left, left = h('span', { class: 'dim small' }), h5 = o.way === 'h5'
  const go = h5 && h('a', { class: 'btn p big', href: `${o.url}&redirect_url=${encodeURIComponent(`${location.origin}/#/points`)}`, referrerpolicy: 'origin', onclick: () => { sessionStorage.yy_pay = JSON.stringify({ id: o.id, way: 'h5', url: o.url, fen: o.fen, points: o.points, till: Date.now() + till - performance.now(), who: G.me.id }) } }, o.back ? '还没付，再去微信' : '去微信付款')
  const pic = h5 ? h('div', { class: 'pay-go' }, icon('phone', 30) || '', go, h('p', { class: 'dim small' }, o.back ? '正在问微信有没有收到这笔钱，付过了一般几秒就到账。' : '付完回到这一页，积分会自动加上。')) : h('div', { class: 'pay-qr' }, h('img', { src: `data:image/svg+xml;utf8,${encodeURIComponent(o.qr)}`, alt: '微信付款码', width: 232, height: 232 }), h('p', { class: 'scan' }, wxlogo(), phone ? '用另一台手机的微信扫这个码付款' : '打开微信扫一扫'))
  return modal('微信支付', (close) => {
    const ask = async () => {
      if (over) return
      try { const v = await get(`/pay/${o.id}`); if (over) return; if (v.state === 'paid') { over = true; have(v.have); dispatchEvent(new CustomEvent('yy:paid')); toast(`充值到账，加了 ${num(v.points)} 积分。`); return close(true) } if (v.state === 'closed') { over = true; pic.replaceChildren(h('p', {}, '这一单已经过期，没有扣款。'), btn('重新来一次', () => close('again'), 'p')); left.textContent = ''; return } } catch (e) { if (e.status === 401) { over = true; return close(false) } }
      const s = Math.max(0, Math.round((till - performance.now()) / 1000)); left.textContent = s ? `${Math.floor(s / 60)} 分 ${String(s % 60).padStart(2, '0')} 秒内有效` : '正在确认有没有付款…'; timer = setTimeout(ask, 2000)
    }
    timer = setTimeout(ask, 600)
    return h('div', { class: 'pay pay-wait' }, h('p', { class: 'pay-sum' }, h('b', {}, `¥${yuan(o.fen)}`), h('span', { class: 'dim' }, `${num(o.points)} 积分`)), pic, left)
  }, [['关闭', false]], false, false, null, { firm: true } /* 正等着扫码，手滑点到旁边不收 */).finally(() => { over = true; clearTimeout(timer) })
}
/** 车票上差积分的那句话，后面跟着“去充值”；充完整句重说，或者由 paid 接着办（底下的按钮也要跟着变的） */
export function more(have, use, did, paid) {
  const e = h('span', {}), say = (n) => { e.className = n < use ? 'short' : ''; e.replaceChildren(...(n < use ? [`有 ${num(n)} 积分，还差 ${num(use - n)}，`, pay(n)] : [`现在有 ${num(n)} 积分，${did}完还剩 ${num(n - use)} 积分`])) }
  const pay = (n) => { const a = link('去充值', async () => { if (await topup(use - n)) paid ? paid() : say(G.me.points) }); a.classList.add('paylink'); return a }
  say(have); return e
}
/** 从微信付完跳回来的：页面是重新打开的，接着等那一单 */
export function back() { let o; try { o = JSON.parse(sessionStorage.yy_pay || 'null') } catch { /* 存坏了就算了 */ } sessionStorage.removeItem('yy_pay'); if (o?.who === G.me?.id && o.till > Date.now()) wait({ ...o, back: true, left: o.till - Date.now() }).then((r) => r === 'again' && topup()) }

// ---------- 设置里的“微信支付”（管理员） ----------
export async function payset(sect, lamp, redraw) {
  const c = await get('/admin/pay').catch((e) => { if (e.status === 401) throw e; return null }); if (!c) return sect('微信支付', '现在读不出来，过一会儿再试。', null)
  const v = {}, put = async (b, say) => { await api('PUT', '/admin/pay', b); toast(say); await redraw() }, set = (k) => (x) => { v[k] = x.trim() }, kept = (has) => (has ? '（已保存，不改就留空）' : '')
  const changed = () => Object.fromEntries(Object.entries(v).filter(([k, x]) => x && x !== c[k]))
  const save = () => { const b = changed(); if (!Object.keys(b).length) throw new Error('没有改动。'); return put(b, '已保存。') }
  let rate = c.rate, packs = c.packs.join('、')
  return sect('微信支付', '用户自己充值积分，钱直接进你的商户号。', lamp(c.on, c.on ? '已经开通' : c.ready ? '填好了，还没有开通' : '还没有接入'),
    !c.notify && banner('要先在上面填好“本站公网地址”，而且是 https 开头的，微信才能把付款结果通知过来。', true),
    h('div', { class: 'fine' }, fi('user', 'blue', field('商户号', c.mchid, set('mchid'), { ph: '10 位数字' })), fi('link', 'teal', field('AppID（和商户号绑定的公众号、小程序或开放平台应用）', c.appid, set('appid'), { ph: 'wx 开头' })), fi('page', 'sand', field('商户 API 证书序列号', c.serial, set('serial'))),
      fi('key', 'amber', field(`APIv3 密钥${kept(c.has_v3)}`, '', set('v3'), { type: 'password', ph: c.has_v3 ? '••••••••••••' : '32 位' })), fi('lock', 'red', field(`商户私钥 apiclient_key.pem${kept(c.has_key)}`, '', set('key'), { area: 1, rows: 3, ph: '-----BEGIN PRIVATE KEY-----' })),
      fi('shield', 'violet', field('微信支付公钥 ID', c.pubid, set('pubid'), { ph: 'PUB_KEY_ID_ 开头' })), fi('page', 'green', field(`微信支付公钥 pub_key.pem${kept(c.has_pub)}`, '', set('pub'), { area: 1, rows: 3, ph: '-----BEGIN PUBLIC KEY-----' }))),
    h('p', { class: 'dim small', style: 'margin-top:14px' }, '都在微信支付商户平台的“账户中心 → API 安全”里。私钥和 APIv3 密钥加密保存，填进来以后谁都看不到。还在用“平台证书”的老商户，要先在那里换成“微信支付公钥”。'),
    h('div', { class: 'flex acts' }, btn('保存', save, c.ready ? '' : 'p'), c.on ? btn('暂停充值', async () => { if (await confirm('暂停充值？', '用户不能再下新的充值单。已经付了款的照常到账，填好的资料都留着。', '暂停')) await put({ on: false }, '已暂停，用户暂时不能充值。') }) : btn('检查并开通', () => put({ ...changed(), on: true }, '微信那边认得，已经开通。'), 'p')),
    h('div', { class: 'fine', style: 'margin-top:22px' }, fi('coins', 'amber', field('1 元多少积分', rate, (x) => (rate = +x), { type: 'number' })), fi('spark', 'orange', field('充值档位（元，用顿号分开）', packs, (x) => (packs = x)))),
    h('div', { class: 'flex acts' }, btn('保存价格', () => put({ rate, packs: packs.split(/[、,，\s]+/).filter(Boolean).map(Number) }, '价格已保存，现在就生效。'), 's')),
    check('已在商户平台开通“H5 支付”，手机浏览器里直接跳到微信付款', c.h5, (x) => act(() => put({ h5: x }, x ? '手机上会直接跳到微信付款。' : '手机上改回扫码付款。'))()))
}
