// 设置里的“小程序”（管理员）：接微信登录和内容检查，填协议里要写的公司名和联系方式
import { h, api, get, toast, btn, field, banner } from './core.js'
import { fi } from './art.js'

export async function miniset(sect, lamp, redraw) {
  const c = await get('/admin/mini').catch((e) => { if (e.status === 401) throw e; return null }); if (!c) return sect('小程序', '现在读不出来，过一会儿再试。', null)
  const on = new Set(c.models.filter((m) => m.on).map((m) => m.id)), v = {}, set = (k) => (x) => { v[k] = x.trim() }, put = async (b, say) => { await api('PUT', '/admin/mini', b); toast(say); await redraw() }
  // 这一节只有一个“保存”：改过的都存上。只发改过的几样，别人可能刚改过别的
  const odd = [['Agent ', c.talk], ['拍之前润色故事', c.polish]].filter(([, m]) => m && !m.known) // 国内没有备案的
  const lit = () => c.models.length > 0 && (on.size !== c.models.filter((m) => m.on).length || c.models.some((m) => m.on !== on.has(m.id)))
  const save = async () => {
    const b = Object.fromEntries(Object.entries(v).filter(([k, x]) => (k === 'secret' ? x : x !== String(c[k] ?? ''))))
    if ('gift' in b) { if (!/^\d{1,5}$/.test(b.gift)) throw new Error('新用户试用积分要填数字，0 是不送。'); b.gift = +b.gift } if (lit()) b.models = [...on]
    if (!Object.keys(b).length) throw new Error('没有改动。'); await put(b, b.models && !on.size ? '已保存。一个模型都没点亮，手机上现在拍不了片。' : b.app || b.secret ? '已保存，微信那边认得。' : '已保存。')
  }
  return sect('小程序', '和网页同一套账号、积分和作品。这里填好以后，手机上就能用微信登录。', lamp(c.on && !!c.token, c.on ? (c.token ? '微信已经接上' : '还差消息推送的 Token') : c.app ? '还差 AppSecret' : '还没有填'),
    c.on && !c.token && banner('没有填消息推送的 Token，收不到微信检查图片的结果：手机上放不了自己的图，只能从图库里挑。', true),
    h('div', { class: 'fine' }, fi('link', 'teal', field('AppID', c.app, set('app'), { ph: 'wx 开头' })), fi('key', 'amber', field(`AppSecret${c.has_secret ? '（已保存，不改就留空）' : ''}`, '', set('secret'), { type: 'password', ph: c.has_secret ? '••••••••••••' : '' })), fi('lock', 'red', field('消息推送的 Token', c.token, set('token'), { ph: '自己起一个，3 到 32 位字母和数字' }))),
    h('p', { class: 'dim small', style: 'margin-top:14px' }, '都在微信公众平台的“开发管理”里。消息推送选“明文模式”和 JSON，', c.push ? ['地址填 ', h('code', {}, c.push), '。'] : '地址要先在上面填好“本站公网地址”才有。', '图片有没有通过检查，微信靠它告诉我们。'),
    h('div', { class: 'fine', style: 'margin-top:22px' }, fi('user', 'blue', field('谁在运营（营业执照上的全称）', c.owner, set('owner'), { max: 60 })), fi('page', 'sand', field('统一社会信用代码（写进成片的 AI 标识里）', c.code, set('code'), { max: 18 })), fi('chat', 'green', field('联系方式（写在协议里）', c.contact, set('contact'), { max: 120, ph: '客服电话或邮箱' })), fi('coins', 'amber', field(`新用户试用积分（每个微信号送一次，0 是不送${c.cost ? `；拍一条 10 秒的，${c.cost.name} ${c.cost.tier} ${c.cost.points} 积分` : ''}）`, c.gift, set('gift'), { max: 5 })),
      fi('shield', 'violet', field('用到的模型和备案号（写在“关于”里）', c.filing, set('filing'), { area: 1, rows: 3, max: 1000, ph: '一行一个' }))),
    h('h4', { style: 'margin:26px 0 6px' }, '小程序里用哪几个模型'), h('p', { class: 'dim small' }, '手机上能挑的就是点亮的这几个，先后照上面“用哪些模型”里排的，没挑过的先用头一个。微信要求只能用在国内备过案的模型，合同和备案材料要对得上，对不上的别点。'),
    c.models.length ? h('div', { class: 'flex', style: 'flex-wrap:wrap;gap:9px;margin-top:12px' }, c.models.map((m) => h('button', { type: 'button', class: `chip${m.on ? ' on' : ''}`, 'aria-pressed': String(m.on), title: m.known ? '' : '看名字认不出是哪家原厂的', onclick: (e) => { const y = !on.has(m.id); y ? on.add(m.id) : on.delete(m.id); e.currentTarget.classList.toggle('on', y); e.currentTarget.setAttribute('aria-pressed', String(y)) } }, m.name))) : banner('现在没有开着的拍片模型，手机上拍不了片。', true), c.models.length > 0 && !c.models.some((m) => m.on) && banner('一个都没有点亮：手机上现在拍不了片。', true),
    odd.length > 0 && banner(`${odd.map(([k, m]) => `${k}用的文本模型是 ${m.name}`).join('，')}，不是国内备过案的。先试用没有关系；提交微信审核之前，要在模型服务里开通通义千问、DeepSeek、豆包这一类：拍之前润色故事会自动换过去，Agent 用的到上面换。`, true),
    h('div', { class: 'flex acts' }, btn('保存', save, c.on ? '' : 'p')),
    h('h4', { style: 'margin:30px 0 6px' }, '意见和投诉'), h('p', { class: 'dim small' }, c.heard?.n ? `最近 30 天收到 ${c.heard.n} 条，答应过用户 3 个工作日内处理。下面是最近的几条，全部在“管理后台 → 日志”里，搜“投诉”。` : '用户在手机上“我的 → 意见和投诉”里写的话会列在这里。最近 30 天还没有。'),
    c.heard?.last?.length > 0 && h('div', { class: 'gripes' }, c.heard.last.map((x) => h('div', {}, h('b', {}, x.who || '用户'), h('small', {}, new Date(x.at).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })), h('p', {}, x.text)))))
}
