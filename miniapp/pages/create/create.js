// 创作：先选做什么视频，再在一页里选风格、放图、写故事，点“生成视频”看票、点头就开拍。和网页的新手版一样
const api = require('../../lib/api'), ui = require('../../lib/ui'), draft = require('../../lib/draft'), take = require('../../lib/take'), app = getApp()
/** 放了两个人的，故事框里的例子把两个名字都写上 */
const PAIR = { commerce: (a, b) => `${a}把东西递给${b}，${b}一用就笑了`, visit: (a, b) => `${a}带着${b}推开小店的门`, action: (a, b) => `${a}拦住${b}，两人过了三招` }, pair = (k, a, b) => (PAIR[k] || ((x, y) => `${x}把信塞给${y}，转身就走`))(a, b)
/** 台词框里的例子：谁、说什么 */
const LINE = { film: ['她', '你怎么才来？'], commerce: ['老板娘', '早上倒的水，晚上还烫嘴。'], visit: ['老板', '趁热吃，凉了就不香了。'], action: ['黑衣人', '你走不掉了。'] }
const BUSY = { up: '正在传', wait: '正在检查' }, MAX = { text: 4000, say: 2000 }, count = (t) => Array.from(t.trim()).length
/** 有没有还没好的图 */
const late = (l) => l.filter(Boolean).find((x) => x.state !== 'ok')
/** 用不了的沉到最下面，头一个上面写一行 */
const sink = (l) => { const off = l.filter((x) => x.off); if (off.length && off.length < l.length) off[0].cut = true; return [...l.filter((x) => !x.off), ...off] }
Page({
  data: { still: false, locked: false, top: { bar: 20, h: 44 }, far: false, ready: false, bad: '', kinds: [], choosing: true, d: { talk: {} }, text: '', say: '', focus: '', cursor: -1, typing: false, head: {}, styles: [], goods: null, people: [], place: null, room: 0, tuck: '', back: null, tabs: [], tiles: [], full: false, solo: false, long: null, secs: [], shapes: [], models: [], more: 0, note: '', st: {}, miss: '', fee: 0, tier: '', why: '', busy: '', lit: '', faces: [], places: [], used: [], all: [] },
  onLoad() { this.setData({ top: ui.top() }); this.typed = { text: '', say: '' }; this.off = app.listen((w) => { if (w === 'boot') this.shelf(); if (w === 'user') this.price() /* 登录了：清晰度先照他有多少积分给 */ }); this.net = (r) => { if (r.isConnected && this.cry && this.on) this.price(0) } /* 没网时没算成的，网回来自己补上 */; wx.onNetworkStatusChange(this.net) },
  onUnload() { this.off(); wx.offNetworkStatusChange(this.net) },
  onShow() {
    ui.bar(); ui.calm(this); this.on = true; if (!this.data.ready) this.again(); /* 头一次打开没有网的，回来再取 */ const g = app.globalData
    if (g.filled || g.mark || this.kind !== draft.get().kind) { this.tab = ''; this.gone = null; this.setData({ back: null }); wx.pageScrollTo({ scrollTop: 0, duration: 0 }) } this.page(!!g.choose || !draft.get().kind); g.choose = false
    this.draw(); this.price(0); draft.all().forEach((x) => { this.watch(x.key); this.fresh(x.key) }); if (g.filled) { ui.note(g.filled); g.filled = '' } if (g.mark) { const k = g.mark; g.mark = ''; setTimeout(() => this.jump(k), 400) }
    const half = draft.get().kind && draft.unsent(); if (half) { ui.toast('有一张图上次没有传完，再放一次', 2600); setTimeout(() => this.jump(half), 400) }
  },
  onHide() { this.on = false; this.turn = (this.turn || 0) + 1; this.setData({ focus: '', typing: false, busy: '' }) },
  /** 选做什么视频、填一条，两个样子来回换。框是重新做出来的，里面的字跟着草稿 */
  page(choosing) { const d = draft.get(); this.last = '' /* 里面的字可能整段换过了，上次的光标不能再用 */; this.typed = { text: d.text, say: d.talk.text }; this.setData({ choosing, text: d.text, say: d.talk.text }) },
  /** 能选什么取不到就说一声，留一个“再试一次” */
  again() { this.setData({ bad: '' }); app.boot().then(() => this.shelf()).catch((e) => this.setData({ bad: e.message })) },
  shelf() { const b = app.globalData.boot; if (!b) return; this.setData({ ready: true, bad: '', faces: b.faces.slice(0, 3).map((x) => api.full(x.url)) }); this.draw(); this.price(0) },

  // ---------- 画 ----------
  /** 改了哪几样：先存下来，再照着画。每一栏名目旁边都写着选没选 */
  draw(x) {
    const d = x ? draft.set(x) : draft.get(), b = app.globalData.boot; if (!b) return; const k = draft.kindOf(b, d), pic = (v) => ({ key: v.key, name: v.name, url: v.local || api.full(v.url), busy: BUSY[v.state] || '', m1: ui.fit(v.r, 0.97) /* 大一点的格子 */, m2: ui.fit(v.r, 1) /* 名字旁边的小方块 */ }); this.kind = d.kind
    const kinds = b.kinds.map((v) => ({ id: v.id, name: v.name, sub: v.sub, url: api.full(v.pic), on: v.id === d.kind })); if (!k) { if (!this.data.choosing) this.page(true); return this.paint({ kinds, d: { talk: {} } }) }
    const people = draft.shown(b, d), spare = d.people.filter((v) => v.aside).length, styles = [].concat(...b.styles.map((g) => g.list)).map((v) => ({ id: v.id, name: v.name, url: api.full(v.pic), on: v.id === d.style })), style = styles.find((v) => v.on)
    const groups = draft.groups(b, d), g = groups.find((v) => v.id === this.tab) || groups[0], tiles = g.list.map((v) => ({ id: v.id, name: v.name, url: api.full(v.pic), on: d.words.includes(v.id) })), lines = draft.lines(d).length, solo = d.kind === 'talk', n = count(d.text), miss = draft.lacks(d), sells = d.kind === 'commerce', put = people.length + (sells && d.goods ? 1 : 0), words = draft.picked(b, d).length, shape = b.aspects.find((v) => v.id === d.aspect) || {}
    const c = this.cost, his = c && d.model ? c.models.find((v) => v.id === d.model) : null, m = c && (his && !his.why ? his : c.models.find((v) => v.id === c.model)) /* 他刚点的那个能用就是它，不等算完才亮 */, out = c ? c.models.filter((v) => v.front) : [], wait = late([sells && d.goods, ...people]), wait2 = late([d.place]); if (m && out.length && !out.includes(m)) out[out.length - 1] = m
    const st = {
      style: style ? [style.name, 'on'] : ['还没选', 'need'], people: wait ? [BUSY[wait.state], ''] : put ? [`放了 ${put} 张`, 'on'] : ['可以不放', ''], place: wait2 ? [BUSY[wait2.state], ''] : d.place ? ['放好了', 'on'] : ['可以不放', ''], text: n ? [n > 3600 ? `${n} / 4000 字` : `已写 ${n} 字`, 'on'] : ['还没写', 'need'], words: words ? [`选了 ${words} 个`, 'on'] : ['可以不选', ''],
      talk: !d.talk.on ? [solo ? '照故事替你说' : '没有台词', 'on'] : lines ? [count(d.talk.text) > 1800 ? `${count(d.talk.text)} / 2000 字` : `已写 ${count(d.talk.text)} 字`, 'on'] : ['还没写', 'need'], secs: [`${d.secs} 秒`, 'on'], shape: [`${shape.name || ''} ${d.aspect}`, 'on'], model: m ? [m.name, 'on'] : c ? ['没有能用的', 'need'] : this.cry ? ['没有取到', 'need'] : ['正在看', '']
    }
    this.paint({
      places: b.places.filter((v) => v.kinds.includes(d.kind)).slice(0, 3).map((v) => api.full(v.url)), kinds, d: { kind: d.kind, talk: { on: d.talk.on } }, head: { name: k.name, url: api.full(k.top || k.pic) }, styles, some: !!style, solo, sells, st: Object.keys(st).reduce((o, v) => ({ ...o, [v]: { t: st[v][0], s: st[v][1] } }), {}),
      people: people.map((v) => ({ ...pic(v), told: d.text.includes(v.name) })), goods: sells && d.goods ? pic(d.goods) : null, place: d.place ? pic(d.place) : null, room: k.most - people.length, more1: spare > 0 && people.length < k.most, tuck: [spare && `${spare} 张人物图先收着：${k.name}最多用 ${k.most} 张。`, d.goods && !sells && '商品图先收着，换回带货短片还在。'].filter(Boolean).join(''), tabs: groups.map((v) => ({ id: v.id, name: v.name, n: v.list.filter((w) => d.words.includes(w.id)).length, on: v === g })), tiles, full: tiles.every((v) => v.on),
      ph: `比如：${people.length > 1 ? `${pair(d.kind, people[0].name, people[1].name)}。写上名字，才对得上图` : solo && d.talk.on ? '坐在书桌前，像跟朋友聊天那样说' : k.hint}`, ph2: solo ? '要说的话写在这里，一行一句' : `一行一句，写明谁说的，比如：\n${people.length ? people[0].name : (LINE[d.kind] || LINE.film)[0]}：${(LINE[d.kind] || LINE.film)[1]}`, long: d.talk.on && c && c.long ? c.long : null,
      secs: [...new Set(b.secs.concat(d.secs))].sort((p, q) => p - q).map((v) => ({ v, on: v === d.secs })), shapes: b.aspects.map((v) => ({ id: v.id, name: v.name, on: v.id === d.aspect, w: { '16:9': 52, '9:16': 26, '1:1': 38 }[v.id] || 38, h: { '16:9': 30, '9:16': 46, '1:1': 38 }[v.id] || 38 })),
      models: out.map((v) => this.lens(v, m)), all: c ? sink(c.models.map((v) => this.lens(v, m))) : [], more: c ? c.models.length - out.length : 0, note: this.cry || (his && his.why && m ? `${his.name} ${his.why}，先用 ${m.name}。` : c && ((d.model && !his && c.note) || (!m && c.why))) || '',
      miss: miss.length ? `还差：${miss.map((v) => v[1]).join('、')}` : '', fee: m && !this.cry ? m.points : 0, ...this.purse(c, m, miss.length > 0), why: this.cry || (c && c.why) || ''
    }); this.write('text', d.text); this.write('say', d.talk.text)
  },
  /** 底下那行小字：按哪一档拍；积分不够的直说有多少。没登录的，头一次登录会送一些，先告诉他 */
  purse(c, m, less) {
    if (!m || this.cry) return { sub: '确认以后才扣', poor: false }; const poor = c.have != null && m.points > c.have
    return { poor, sub: poor ? `你只有 ${c.have} 积分` : `${less ? `约 ${m.points} 积分，` : ''}${m.low && c.have != null ? '积分只够' : ''}${m.tier_name}${c.gift ? `，新用户送 ${c.gift} 积分` : less ? '' : '，确认以后才扣'}` }
  },
  /** 只把变了的几样交给页面：打字的时候一秒要画好几次 */
  paint(v) { const o = {}; this.seen = this.seen || {}; for (const k of Object.keys(v)) { const j = JSON.stringify(v[k]); if (j !== this.seen[k]) { this.seen[k] = j; o[k] = v[k] } } if (Object.keys(o).length) this.setData(o) },
  lens(v, m) { return { id: v.id, name: v.name, logo: api.full(v.logo), one: v.name.slice(0, 1), sub: v.why || `最长 ${v.max} 秒　${v.tier_name} ${v.points} 积分${v.flat ? '一条' : ''}`, off: !!v.why, on: !!m && v.id === m.id } },
  /** 框里的字由程序换掉：先对齐到他正写着的，再换，不然值没变，框里不会更新。他自己打的字不往回写，打得快的时候才不会丢字 */
  write(k, v) { if (this.typed[k] === v) return; const old = this.typed[k]; this.typed[k] = v; this.setData({ [k]: old }, () => this.setData({ [k]: v })) },
  /** 每个模型多少积分、拍不拍得了、台词念不念得完：和报价单上的一样，改一样问一次。正在传的图也算上 */
  price(ms = 220) { clearTimeout(this.pt); this.no = (this.no || 0) + 1; this.pt = setTimeout(() => this.ask(), ms) },
  async ask() {
    clearTimeout(this.pt); const no = (this.no = (this.no || 0) + 1), b = app.globalData.boot; if (!b || !draft.get().kind) return; let c = null, cry = '', odd = false
    try { c = await api.post('mini/cost', draft.body(b)) } catch (e) { cry = e.message; odd = e.code === 'net' || e.status >= 500 } if (no !== this.no) return
    // 他挑的那个拍不了、先换成了别的：眼前说一句，说明写在最底下的模型那一栏，他多半看不到
    if (c && c.note && c.note !== this.told && this.on && !this.data.choosing) ui.toast(c.note, 3000); if (c) { this.cost = c; this.told = c.note } this.cry = cry; this.draw(); if (odd && this.on) this.pt = setTimeout(() => this.ask(), 5000) // 没连上、服务器正在重启：过几秒自己再算
  },
  onPageScroll(e) { const far = e.scrollTop > 10; if (far !== this.data.far) this.setData({ far }) },

  // ---------- 选 ----------
  pickKind(e) { ui.calm(this); const id = e.currentTarget.dataset.id, b = app.globalData.boot; if (id !== draft.get().kind) { this.tab = ''; this.gone = null; draft.kind(b, id) } this.setData({ back: null }); this.page(false); this.draw(); this.price(0); wx.pageScrollTo({ scrollTop: 0, duration: 0 }) },
  swapKind() { ui.calm(this); this.page(true); wx.pageScrollTo({ scrollTop: 0, duration: 0 }) }, keep() { ui.calm(this); this.page(false); wx.pageScrollTo({ scrollTop: 0, duration: 0 }) },
  pickStyle(e) { this.draw({ style: e.currentTarget.dataset.id }) },
  turnTab(e) { this.tab = e.currentTarget.dataset.id; this.draw() },
  pickWord(e) { const id = e.currentTarget.dataset.id, l = draft.get().words; this.draw({ words: l.includes(id) ? l.filter((x) => x !== id) : [...l, id] }) },
  /** 一键全选、全部去掉：只管眼前这一组 */
  allWords() { ui.calm(this); const ids = this.data.tiles.map((x) => x.id), l = draft.get().words; this.draw({ words: this.data.full ? l.filter((x) => !ids.includes(x)) : [...l, ...ids.filter((x) => !l.includes(x))] }) },
  pickTalk(e) { const on = e.currentTarget.dataset.v === '1', t = draft.get().talk; if (t.on === on) return; this.typed.say = t.text; this.setData({ say: t.text }); this.draw({ talk: { ...t, on } }); this.price(); if (on && !t.text) setTimeout(() => this.setData({ focus: 'say' }), 120) },
  pickSecs(e) { this.draw({ secs: +e.currentTarget.dataset.v }); this.price() }, longer() { const n = this.data.long && this.data.long.secs; if (n) { this.draw({ secs: n }); this.price(0) } },
  pickShape(e) { this.draw({ aspect: e.currentTarget.dataset.id, turned: true }); this.price() },
  pickModel(e) { const id = e.detail.id || e.currentTarget.dataset.id, m = this.data.all.find((x) => x.id === id); if (!m) return; if (m.off) return ui.toast(`${m.name} ${m.sub}`); this.draw({ model: id }); this.price(0) },
  allModels() { this.selectComponent('#models').open() },

  // ---------- 写 ----------
  onText(e) { this.type('text', e) }, onSay(e) { this.type('say', e); this.price(900) },
  type(k, e) { const t = e.detail.value, full = t.length >= MAX[k]; if (full && !this.brim) ui.toast(`${k === 'text' ? '故事' : '台词'}最多 ${MAX[k]} 字，后面的没有放进来`, 2600); this.brim = full; this.typed[k] = t; this.at = e.detail.cursor; if (k === 'text') draft.set({ text: t, title: '' }) /* 故事改了，片名跟着重新取 */; else draft.set({ talk: { ...draft.get().talk, text: t } }); this.draw() },
  onFocus(e) { this.last = e.currentTarget.dataset.k; this.setData({ typing: true }) }, onBlur(e) { const k = e.currentTarget.dataset.k; this.at = e.detail.cursor; this.setData({ typing: false, focus: '', cursor: -1, [k]: this.typed[k] }) },
  /** 点名字：写到光标那里。没点过框的，写在最后 */
  say(e) { const n = e.currentTarget.dataset.n, t = draft.get().text, at = this.last === 'text' && this.at >= 0 && this.at <= t.length ? this.at : t.length, s = t.slice(0, at) + n + t.slice(at); if (s.length > 4000) return; this.at = at + n.length; this.last = 'text'; this.draw({ text: s, title: '' }) },
  async wipe() { const t = draft.get().text; if (t.trim().length > 20 && !app.globalData.boot.cards.some((c) => c.text === t) && !(await ui.ask('清空故事？', '清掉以后找不回来。', '清空', '留着', { tone: 'red', ic: 'i-trash' }))) return; this.at = 0; this.draw({ text: '', title: '' }); setTimeout(() => this.setData({ focus: 'text' }), 120) },
  /** 交给 Agent：选好的、写好的都写进那段话；自己放的图也带过去，叫什么名字就是哪一张 */
  help() {
    const d = draft.get(), b = app.globalData.boot, t = d.text.trim(), style = this.data.styles.find((x) => x.on), who = draft.shown(b), goods = d.kind === 'commerce' && d.goods, names = (l) => l.map((x) => x.name).join('、'), say = draft.lines(), words = [].concat(...draft.groups(b).map((g) => g.list)).filter((x) => d.words.includes(x.id)), all = [goods, ...who, d.place].filter(Boolean), wait = late(all), own = all.filter(draft.own), m = this.data.all.find((x) => x.on)
    if (wait) { ui.toast(wait.state === 'up' ? '图片还在传，等几秒再交' : '图片还在检查，等几秒再交', 2400); return this.jump(wait === d.place ? 'place' : 'people') }
    // 图是谁带的写清楚：名字和图库里的人一样，用的是他自己的脸
    const from = (x) => { const n = (b.faces.find((y) => y.id === x.id) || {}).name; return `${x.name}${draft.own(x) ? '（我带的图）' : n && n !== x.name ? `（图库里的${n}）` : ''}` }
    app.globalData.pics = own.length ? own.map((x) => ({ id: x.id, name: x.name, url: x.url })) : null
    app.globalData.say = [t ? `帮我把这条${this.data.head.name}拍出来，故事你来想细一点。` : `帮我想一条${this.data.head.name}，再拍出来。`, style && `风格：${style.name}`, who.length && `人物：${who.map(from).join('、')}`, d.place && `地方：${draft.own(d.place) ? '我带的环境图' : d.place.name}`, goods && '商品：我带的商品图', t && `故事：${t}`, words.length && `提示词：${names(words)}`, say.length && `台词：\n${say.join('\n')}`, `${d.secs} 秒，${ui.SHAPE[d.aspect]}${d.model && m ? `，模型用 ${m.name}` : ''}`].filter(Boolean).join('\n'); wx.switchTab({ url: '/pages/agent/agent' })
  },

  // ---------- 图 ----------
  /** 放一张、换一张。k 是哪一栏，key 是换掉哪一张。商品图没有图库可挑 */
  async add(e) { this.own(e.currentTarget.dataset.k) }, lib(e) { this.open(e.currentTarget.dataset.k) },
  async swap(e) {
    const { k, key } = e.currentTarget.dataset, x = draft.find(key); if (!x || x.state === 'up') return; const l = [{ t: '从手机里换一张', i: 'i-upload' }, ...(k === 'goods' ? [] : [{ t: '从图库里换一张', i: 'i-image' }]), { t: '去掉', i: 'i-trash', red: true }]
    const i = await ui.menu(x.name, l, { pic: x.local || api.full(x.url), r: x.r }); if (i < 0) return; if (l[i].red) return this.drop(e); if (i === 0) this.own(k, key); else this.open(k, key)
  },
  open(k, key) { const b = app.globalData.boot, d = draft.get(), kind = d.kind, l = k === 'people' ? b.faces : b.places.filter((x) => x.kinds.includes(kind)).concat(b.places.filter((x) => !x.kinds.includes(kind))); this.into = { k, key }; this.selectComponent('#shelf').open({ title: k === 'people' ? '选一张人物图' : '选一张环境图', tall: k === 'people', list: l.map((x) => ({ id: x.id, name: x.name, url: api.full(x.url), on: k === 'people' ? draft.shown(b).some((y) => y.id === x.id) : !!d.place && d.place.id === x.id })) }) },
  onShelf(e) {
    const { k, key } = this.into, b = app.globalData.boot, x = draft.shelf(b, e.detail.id), d = draft.get(), old = key && draft.find(key) /* 要换掉的那一张；已经不在了的，就当新放一张 */, had = k === 'people' && d.people.find((y) => y.key === x.key); if (key === x.key || (had && !had.aside)) return ui.toast('这张已经放上了')
    if (k !== 'people') this.draw({ [k]: x }); else {
      // 挑的正好是先收着的那一位：把他请回来，不另建一个人；换下来的那一位先收着
      const l = d.people.filter((y) => y !== had), one = had || { ...x, name: old ? draft.rename(old, x.name) : draft.call(l, x.name) }; l.splice(old ? l.indexOf(old) : l.filter((y) => !y.aside).length, old ? 1 : 0, { ...one, aside: false }); if (had && old) l.push({ ...old, aside: true }); this.draw({ people: draft.cap(b, l) })
    }
    this.forget(); this.price(0)
  },
  /** 自己的图。传上去以后微信要检查几秒，过了才能用 */
  async own(k, key) {
    this.into = { k, key }
    if (!wx.getStorageSync('mayUse')) { if (!(await ui.ask('放一张自己的图', '生成的时候，这张图会发给拍片的 AI，照着它拍。图里有真人的话，请确认是你本人，或者已经得到对方同意。', '可以用', '', { ic: 'i-image' }))) return; wx.setStorageSync('mayUse', true) }
    const room = k === 'people' && !key ? Math.max(1, this.data.room) : 1, l = await new Promise((ok) => wx.chooseMedia({ count: room, mediaType: ['image'], sourceType: ['album', 'camera'], sizeType: ['compressed'], success: (r) => ok(r.tempFiles.slice(0, room)), fail: () => ok([]) })); if (!l.length) return
    if (!(await this.selectComponent('#login').open())) return; this.forget()
    for (const f of l) {
      const old = this.into.key && draft.find(this.into.key) /* 挑照片的工夫，要换掉的那一张可能没过检查、已经不在了：就当新放一张 */, local = f.tempFilePath, d = draft.get(), x = { id: '', key: `${local}#${(this.nth = (this.nth || 0) + 1)}`, local, url: '', name: k === 'people' ? (old ? draft.rename(old) : draft.call(d.people)) : k === 'goods' ? '商品' : '环境', state: 'up', ...(old ? { was: { ...old, was: null } } : {}) }
      if (old) draft.put(old.key, x); else if (k === 'people') { const p = d.people.slice(); p.splice(p.filter((y) => !y.aside).length, 0, x); draft.set({ people: draft.cap(app.globalData.boot, p) }) } else draft.set({ [k]: x }); this.send(x.key, local) // 一张一张传：第一张开好了片子，后面的放进同一条
    } this.draw(); this.price(0)
  },
  send(key, path) { this.queue = (this.queue || Promise.resolve()).then(() => this.ship(key, path)) },
  /** 传着的时候可能已经被他去掉了：传好的记在“放回去”那一张上，放回来接着用；没传成的，换下来的那一张还放回去 */
  async ship(key, path) {
    if (!draft.find(key)) return; const gone = () => (this.gone && this.gone.x.key === key ? this.gone : null); this.flying = key
    try { const r = await api.send('mini/pic', path, { film: draft.get().film }), v = { id: r.id, url: r.url, state: r.state, r: r.w ? Math.round((r.h / r.w) * 100) / 100 : 0 }, x = draft.find(key), g = gone(); if (g) g.x = { ...g.x, ...v }; if (x || g) draft.set({ film: r.film }); if (x) { draft.put(key, { ...x, ...v }); this.draw(); this.price(0); this.watch(key) } } catch (e) { const x = draft.find(key); if (x) { this.revert(key, x); ui.oops(e) } }
    this.flying = ''
  },
  /** 微信还在检查的那一张：隔一会儿问一次，过了才能用。一般几秒，慢的时候要几分钟（微信说最多半小时）。离开这一页就不问了，回来接着问 */
  async watch(key) {
    const mine = () => { const x = draft.find(key); return !!x && x.state === 'wait' }; this.asking = this.asking || {}; if (!mine() || this.asking[key]) return; this.asking[key] = true
    for (let n = 0; n < 320 && mine() && this.on; n++) {
      if (n === 20) ui.toast('微信检查图片有时要几分钟，先填别的也行', 2600); await new Promise((ok) => setTimeout(ok, n < 20 ? 1500 : 6000)); if (!mine()) break; const x = draft.find(key), c = await api.get(`mini/pic/${x.id}`).catch(() => ({ state: 'wait' })); if (!mine()) break
      if (c.state === 'bad') { this.revert(key, x); ui.tell(c.sys ? '' : '换一张吧', x.was ? `${c.why}原来那张还在。` : c.why) } else if (c.state === 'ok') { draft.put(key, { ...draft.find(key), state: 'ok', url: c.url || x.url, was: null }); this.draw() }
    } this.asking[key] = false
  },
  /** 新换的那张没成：换下来的放回去，它自己还在检查的接着问结果。等结果的工夫他又从图库里把这一位放上了的，不放第二个 */
  revert(key, x) { const was = x.was && !draft.find(x.was.key) ? x.was : null; this.lose(key, was); if (was) this.watch(was.key) },
  /** 这一张没了。他正要换掉它的，改成换掉放回去的那一张 */
  lose(key, was) { draft.put(key, was || null); if (this.into && this.into.key === key) this.into.key = was ? was.key : ''; this.draw(); this.price(0) },
  /** 自己放的图，回到这一页时看一眼：地址只管两三天，换一个新的；图已经没有了的（原来那条删了、草稿过了七天）拿掉，说一声 */
  async fresh(key) {
    const x = draft.find(key); if (!draft.own(x) || !x.id || x.state !== 'ok' || !api.hasToken()) return
    try { const c = await api.get(`mini/pic/${x.id}`), y = draft.find(key); if (y && c.url !== y.url) { draft.put(key, { ...y, url: c.url, local: '' }); this.draw() } } catch (e) { if (e.status === 404 && draft.find(key)) { this.lose(key); ui.toast(`之前放的“${x.name}”已经删掉了，再放一张`, 2600) } }
  },
  /** 去掉一张：旁边留一句“放回去”，过几秒收起来 */
  drop(e) { ui.calm(this); const { k, key } = e.currentTarget.dataset, x = draft.find(key), at = draft.get().people.findIndex((y) => y.key === key); if (!x) return; this.gone = { k, x, at }; draft.put(key, null); this.draw(); this.price(0); this.setData({ back: { k, t: `“${x.name}”去掉了` } }); clearTimeout(this.bt); this.bt = setTimeout(() => this.forget(), 8000) },
  undo() {
    ui.calm(this)
    const g = this.gone, d = draft.get(); this.forget(); if (!g) return
    if (g.k === 'people') { if (this.data.room < 1) return ui.toast('已经放满了，先去掉一张'); if (d.people.some((y) => y.key === g.x.key)) return; const l = d.people.slice(), free = !l.some((y) => y.name === g.x.name); l.splice(g.at, 0, { ...g.x, name: free ? g.x.name : draft.call(l), aside: false }); draft.set({ people: l }) } else if (!d[g.k]) draft.set({ [g.k]: g.x }); this.draw(); this.price(0); if (g.x.state === 'up' && this.flying !== g.x.key) this.send(g.x.key, g.x.local); else this.watch(g.x.key)
  },
  /** 空出位置来了：先收着的那一位放上来 */
  bring() { ui.calm(this); draft.refill(app.globalData.boot); this.forget(); this.draw(); this.price(0) },
  forget() { this.gone = null; clearTimeout(this.bt); if (this.data.back) this.setData({ back: null }) },

  // ---------- 开拍 ----------
  /** 停在他要改的那一栏上，亮一下 */
  jump(k) { const q = wx.createSelectorQuery().in(this); q.select(`#s-${k}`).boundingClientRect(); q.selectViewport().scrollOffset(); q.exec(([r, v]) => { if (!r) return; wx.pageScrollTo({ scrollTop: Math.max(0, r.top + v.scrollTop - this.data.top.bar - this.data.top.h - 16), duration: 220 }); this.setData({ lit: k }); clearTimeout(this.lt); this.lt = setTimeout(() => this.setData({ lit: '' }), 1800) }) },
  /** 缺的、图还没好的，说清楚，停在那一栏 */
  short() {
    const miss = draft.lacks()[0]; if (miss) { ui.toast(`先${miss[1]}`); this.jump(miss[0]); return true }
    const d = draft.get(), pics = [d.kind === 'commerce' && d.goods, ...draft.shown(app.globalData.boot), d.place].filter(Boolean), wait = late(pics); if (wait) { ui.toast(pics.some((x) => x.state === 'up') ? '图片还在传，传好就能生成' : '图片还在检查，等几秒再点', 2400); this.jump(wait === d.place ? 'place' : 'people') } return !!wait
  },
  /** 没登录的先登录，看过票、点了头才下单 */
  async shoot() {
    if (this.data.busy || this.short()) return; const b = app.globalData.boot
    // 上一次没算成（断网）：现在再算一次，还不行才说
    if (this.cry || !this.cost) { this.setData({ busy: '正在算' }); await this.ask(); this.setData({ busy: '' }); if (this.cry) return ui.oops(new Error(this.cry)) } if (!this.data.fee && this.data.why) { ui.oops(new Error(this.data.why)); return this.jump('model') }
    const seen = this.cost ? this.cost.tier || '' : '', was = api.hasToken(); if (!(await this.selectComponent('#login').open())) return; const alive = take.turn(this); this.setData({ busy: '正在算' })
    try { const id = await take(this, { ...draft.body(b), seen: was ? '' : seen /* 刚登录的，积分和刚才想的不一样，清晰度换了一档：票上说一声 */ }, (film, fit) => { draft.set(fit ? { film, secs: fit.secs, model: fit.model } : { film }); if (fit) { this.draw(); this.price(0) } }, alive, () => (this.data.choosing || this.short() ? null : draft.body(b))); if (id) { draft.done(); this.cost = null; this.page(true); this.draw(); wx.pageScrollTo({ scrollTop: 0, duration: 0 }); wx.navigateTo({ url: `/pages/film/film?id=${id}` }) } } catch (e) { if (alive() || e.sure) { await ui.oops(e); if (e.data && e.data.at) this.jump(e.data.at) } } // 没过检查的是哪一栏，停在那里
    if (alive()) this.setData({ busy: '' })
  },
  onShareAppMessage() { return ui.share() }
})
