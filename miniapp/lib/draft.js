// 正在填的那一条：存在手机里，关掉再来还在
// who 这份草稿是谁的；turned 比例是他自己挑的，换一种视频不跟着变
// 图：{ id, name, url, key, local, state, aside, was }。key 认是哪一张；state：up 正在传 wait 微信在检查 ok 能用；aside：这种视频放不下，先收着；was：换下来的那一张，新的没过检查就放回去
const KEY = 'draft', blank = () => ({ who: '', film: '', title: '', kind: '', style: '', text: '', words: [], talk: { on: false, text: '' }, secs: 10, aspect: '9:16', turned: false, model: '', goods: null, people: [], place: null, base: '' /* 从拍过的片子拿回来时的样子：没动过的，换掉也不丢什么 */ })
let now = blank()
const own = (x) => !!x && !/^lib:/.test(x.id)
/** 上次传到一半就关掉的图没有传上去，拿掉，记下是哪一栏，创作页请他重新放；传上去了、还在检查的留着，创作页接着问。
 *  手机上的临时文件关掉就没了，重开以后看服务器上的那一份 */
let half = ''
const load = () => {
  const old = wx.getStorageSync(KEY) || {}, sent = (k) => (x) => { if (!x) return null; if (x.state === 'up') { half = k; return x.was ? { ...x.was, local: '' } : null } return { ...x, local: '', ...(x.was ? { was: { ...x.was, local: '' } } : {}) } }; now = blank(); for (const k of Object.keys(now)) if (old[k] !== undefined) now[k] = old[k]
  now.goods = sent('people')(now.goods); now.place = sent('place')(now.place); now.people = now.people.map(sent('people')).filter(Boolean)
}
const unsent = () => { const k = half; half = ''; return k }
const get = () => now
const set = (x) => { now = { ...now, ...x }; wx.setStorage({ key: KEY, data: now }); return now }
/** 从头来一条。开拍以后也是。模型不留到下一条：上一条挑的多半是为了那一条，留着会让他不知不觉多花积分 */
const done = () => set({ ...blank(), who: now.who })
const start = (b, id) => { done(); return kind(b, id) }

// ---------- 选了什么 ----------
const kindOf = (b, d) => ((b && b.kinds) || []).find((k) => k.id === (d || now).kind)
/** 人物图露着的几张：带货的多一格商品图，少一张；口播只有一个人说话。几张是服务器说的 */
const shown = (b, d) => { const k = kindOf(b, d); return (d || now).people.filter((x) => !x.aside).slice(0, k ? k.most : 3) }
const seat = (l, most) => [...l.filter((x) => !x.aside), ...l.filter((x) => x.aside)].map((x, i) => ({ ...x, aside: i >= most }))
/** 多出来的先收着；已经收着的不往前提 */
const cap = (b, l) => { const { most } = kindOf(b); let n = 0; return l.map((x) => (x.aside || ++n <= most ? x : { ...x, aside: true })) }
/** 换一种视频：写的、放的都留着。人物图放得下几张跟着变，放不下的先收着；比例没有自己挑过的，换成这种常用的 */
const kind = (b, id) => { const k = b.kinds.find((x) => x.id === id); return set({ kind: id, people: seat(now.people, k.most), ...(now.turned ? {} : { aspect: k.aspect }) }) }
/** 这种视频用得上的几组提示词。勾过的、换了视频以后看不到的那一组先不算，换回来还在 */
const groups = (b, d) => { const k = kindOf(b, d); return k ? k.words.map((g) => b.words.find((x) => x.id === g)).filter(Boolean) : [] }
const picked = (b, d) => { const l = [].concat(...groups(b, d).map((g) => g.list.map((x) => x.id))); return (d || now).words.filter((x) => l.includes(x)) }
const lines = (d) => ((d || now).talk.on ? (d || now).talk.text.split('\n').filter((x) => x.trim()) : [])
/** 还差哪几样才能拍：[栏, 怎么说] */
const lacks = (d = now) => [!d.style && ['style', '选风格'], !d.text.trim() && ['text', '写故事'], d.talk.on && !lines(d).length && ['talk', '写台词']].filter(Boolean)
/** 发给服务器的：边填边算和报价用的是同一份 */
const body = (b, d = now) => ({ film: d.film, title: d.title, kind: d.kind, style: d.style, text: d.text, words: d.words, talk: d.talk, secs: d.secs, aspect: d.aspect, model: d.model, goods: d.kind === 'commerce' && d.goods ? d.goods.id || 'up' : '', people: shown(b, d).map((x) => ({ id: x.id || 'up', name: x.name })), place: d.place ? d.place.id || 'up' : '' })

// ---------- 图 ----------
const lib = (b, id) => ((b && b.faces) || []).concat((b && b.places) || []).find((x) => x.id === id)
/** 图库里挑的一张。同一张人物图不会放两次，编号就能当 key */
const shelf = (b, id) => { const x = lib(b, id); return { id, key: id, name: x ? x.name : '', url: x ? x.url : '', state: 'ok', r: /^lib:actor-/.test(id) ? 1.33 : 0 } }
const all = (d = now) => [d.goods, ...d.people, d.place].filter(Boolean)
const find = (key) => all().find((x) => x.key === key)
/** 换掉、去掉其中一张：认 key，不认是第几格，传着的时候别的可能已经去掉了 */
const put = (key, x) => { const f = (v) => (v && v.key === key ? (x ? { ...x, aside: v.aside } : null) : v); return set({ goods: f(now.goods), place: f(now.place), people: now.people.map(f).filter(Boolean) }) }
/** 空出位置来了，先收着的顶上去 */
const refill = (b) => set({ people: seat(now.people, kindOf(b).most) })
/** 图库里挑的叫图库里的名字（“老板娘”），自己传的叫“人物 1”“人物 2”：故事里写了名字，才知道是哪张图。补最小的空号，去掉一个，别人不改号 */
const call = (l, want) => { const used = l.map((x) => x.name); if (want && !used.includes(want)) return want; let n = 1; while (used.includes(`人物 ${n}`)) n++; return `人物 ${n}` }
/** 换了图的那一位叫什么：故事、台词里已经写过他的名字，或者都是自己传的，就不改 */
const rename = (x, want) => (`${now.text}\n${now.talk.text}`.includes(x.name) || (/^人物 \d+$/.test(x.name) && !want) ? x.name : call(now.people.filter((y) => y.key !== x.key), want))

// ---------- 从别处拿来的 ----------
/** 做同款：海报上的那一套都填好 */
const poster = (b, c) => ({ ...blank(), kind: c.kind, style: c.style, title: c.title, text: c.text, words: c.words, talk: { on: !!c.talk, text: c.talk }, secs: c.secs, aspect: c.aspect, turned: (b.kinds.find((k) => k.id === c.kind) || {}).aspect !== c.aspect, people: c.people.map((p) => shelf(b, p.id)), place: c.place ? shelf(b, c.place) : null })
const card = (b, c) => set({ ...poster(b, c), who: now.who })
/** 改一改：把拍过的那一次拿回来。网页上能定任意几秒、早先还有别的风格，这里没有的，时长用最近的一档，风格请他重新选 */
const SECS = [5, 10, 15, 30, 45], near = (s) => SECS.slice().sort((a, b) => Math.abs(a - s) - Math.abs(b - s))[0]
const taken = (b, s) => { const pic = (x) => x && { ...x, key: x.id, state: 'ok' }, k = b.kinds.find((x) => x.id === s.kind); return { ...blank(), title: s.title, kind: s.kind, style: b.styles.some((g) => g.list.some((x) => x.id === s.style)) ? s.style : '', text: s.text, words: s.words, talk: s.talk, secs: near(s.secs), aspect: s.aspect, turned: !k || k.aspect !== s.aspect /* 比例照原来的，选了种类也不跟着变 */, model: s.model, goods: pic(s.goods), people: s.people.map(pic), place: pic(s.place) } }
const film = (b, id, s) => { set({ ...taken(b, s), who: now.who, film: id }); return set({ base: sign(now) }) }
/** 换了人登录、退出、注销：写的话留着，指着上一个人的片子和图拿掉 */
const mine = (who) => { if (who && (!now.who || now.who === who)) { if (now.who !== who) set({ who }); return } const keep = (x) => (own(x) ? null : x); wx.removeStorageSync('mayUse'); /* 换了人：放自己的图之前重新问一次 */ set({ who: who || '', film: '', goods: keep(now.goods), people: now.people.filter((x) => !own(x)), place: keep(now.place) }) }
/** 填了什么：两份一不一样，看这个 */
const sign = (d) => { const id = (x) => (x ? x.id || x.key : ''); return JSON.stringify([d.kind, d.style, d.text.trim(), d.words.slice().sort(), d.talk.on, d.talk.on ? d.talk.text.trim() : '', d.model, d.secs, d.aspect, id(d.goods), d.people.map(id), id(d.place)]) }
/** 眼前这一份正好是哪张海报替他填的，一样都没动 */
const lent = (b) => ((b && b.cards) || []).some((c) => sign(poster(b, c)) === sign(now))
/** 换成别的之前，会丢掉他自己的什么。没有就是空的。s 是正要拿回来的那一次，本来就是它的不算 */
const loses = (b, s) => {
  if (lent(b) || (now.base && now.base === sign(now)) || (s && sign(taken(b, s)) === sign(now))) return ''
  const t = now.text.trim(), say = now.talk.on ? now.talk.text.trim() : '', cards = (b && b.cards) || [], was = (v, k) => cards.some((c) => c[k].trim() === v), word = (!!t && !was(t, 'text') && t !== ((s && s.text) || '').trim()) || (!!say && !was(say, 'talk') && say !== ((s && s.talk.text) || '').trim()), had = s ? [s.goods, s.place, ...s.people].map((x) => x && x.id) : [], pic = all().some((x) => own(x) && !had.includes(x.id))
  return word || pic ? `${word ? '你写的话' : ''}${word && pic ? '和' : ''}${pic ? '你放的图' : ''}` : t || now.style || now.words.length || all().length ? '你选好的几样' : ''
}
module.exports = { load, unsent, refill, cap, get, set, done, start, lent, kindOf, shown, kind, groups, picked, lines, lacks, body, own, shelf, all, find, put, call, rename, card, film, mine, loses }
