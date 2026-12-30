const api = require('../../lib/api'), ui = require('../../lib/ui'), app = getApp()
const TIPS = ['拍一条小猫追蝴蝶的短片', '一杯橙色的咖啡，做成产品广告', '江南下雨的早晨，安静一点'], AGAIN = '把我上一条片子改成横屏', NEW = '冬天的早市，热气腾腾的包子铺' /* 还没有作品的人，没有上一条可改 */
const BUSY = ['wait', 'make', 'finish'], WORD = { wait: '排队中', make: '正在拍', finish: '快好了', done: '点开看', fail: '没有拍成，积分已退回', stop: '取消了，积分已退回', gone: '视频删掉了' }
/** 助手的话里只认加粗和短横线，别的记号去掉 */
const parts = (t) => String(t).replace(/^#+ */gm, '').replace(/^\s*[-*] +/gm, '· ').replace(/`([^`]*)`/g, '$1').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').split(/(\*\*[^*]+\*\*)/).filter(Boolean).map((x) => (/^\*\*.+\*\*$/.test(x) ? { b: true, t: x.slice(2, -2) } : { t: x }))
const num = (s) => Number(String(s).replace(/,/g, ''))
/** 汉字后面接数字才空一格 */
const gap = (t) => (/^[\dA-Za-z]/.test(t) ? ' ' : '') + t
Page({
  data: { still: false, top: { bar: 20, h: 44 }, high: 700, chair: '', tips: TIPS.concat(NEW), list: [], to: '', text: '', files: [], busy: false, waiting: false, off: false, bad: '', kb: 0, had: false },
  onLoad() { const top = ui.top(), w = wx.getWindowInfo(); this.tabH = Math.max(0, w.screenHeight - w.windowHeight) /* 键盘的高度从屏幕最底下算，标签栏那一截不用再让 */; this.setData({ top, high: w.windowHeight, chair: api.full('/img/set/chair.webp?v=3') }); this.films = {}; this.picked = {}; this.pics = {}; this.off = app.listen((w) => { if (w === 'user' && !app.globalData.user) { this.entries = []; this.setData({ list: [], busy: false, text: '', files: [] /* 没发出去的话和图也不留给下一个人看 */ }) } }) },
  onUnload() { this.off() },
  onShow() { ui.bar(); this.on = true; const u = app.globalData.user; this.setData({ tips: TIPS.concat(u && u.films > 0 ? AGAIN : NEW) }); wx.onKeyboardHeightChange((this.kbf = (r) => this.lift(r.height))); const g = app.globalData; if (g.say) { this.setData({ text: g.say, files: [] /* 上一条带来还没发的图不跟着走 */ }); g.say = ''; if (g.pics) this.carry(g.pics) } g.pics = null; this.setData({ high: wx.getWindowInfo().windowHeight }); this.pull() },
  onHide() { this.on = false; clearTimeout(this.t); clearTimeout(this.ft); wx.offKeyboardHeightChange(this.kbf); this.setData({ kb: 0 }) },
  onResize() { this.setData({ high: wx.getWindowInfo().windowHeight }) },

  async pull() {
    clearTimeout(this.t); if (!api.hasToken()) return
    try { const v = await api.get('mini/agent'); if (v.off) { if (!this.data.off) this.offAt = Date.now(); this.setData({ off: true }) } else { this.setData({ off: false }); this.checking = !!v.checking; this.setData({ bad: '' }); this.chat(v.chat, v.rev); this.olds(v); this.say() } } catch (e) { if (e.status === 401) return; if (!this.entries || !this.entries.length) this.setData({ bad: e.message }) /* 聊过的没取到，不能当成从没聊过 */ }
    if (this.on && (this.data.busy || this.data.off || this.checking || this.data.bad)) this.t = setTimeout(() => this.pull(), this.data.off ? 4000 : this.data.waiting ? 4000 : 1500)
  },
  /** 整段对话每次都是全的：换算成要画的几行，和屏幕上一样的不重画 */
  chat(c, rev) {
    if (rev && this.rev && rev < this.rev) return; this.rev = rev || this.rev; this.id = (c && c.id) || ''; this.entries = (c && c.entries) || []; this.live = !!(c && c.busy); this.draw(); this.watch()
  },
  draw() {
    const l = this.entries, out = [], lastYou = l.map((x) => x.kind).lastIndexOf('you'), seen = {}
    l.forEach((x, i) => {
      const k = `${x.kind}${i}`, end = i === l.length - 1
      if (x.kind === 'you') out.push({ k, t: 'you', text: x.text, files: (x.files || []).map((f, n) => ({ n: /^(商品|环境|人物 \d+|[\u4e00-\u9fa5]{2,8})\./.test(f.name) ? f.name.split('.')[0] : `图片 ${n + 1}`, pic: f.pic ? api.full(f.pic) : this.pics[f.name] || '' /* 名字会重：先看服务器说的是哪一张 */ })) })
      else if (x.kind === 'agent') { if (String(x.text).trim()) out.push({ k, t: 'agent', parts: parts(x.text) }) }
      else if (x.kind === 'step') { const next = l.slice(i + 1), till = next.findIndex((y) => y.kind === 'you'), mended = (till < 0 ? next : next.slice(0, till)).some((y) => ['ask', 'made'].includes(y.kind)); if (x.error && !mended && !/没有允许|已停止/.test(x.error)) out.push({ k, t: 'bad', text: x.error }); else if (!x.error && this.live && end) out.push({ k, t: 'doing', text: '正在做' }) }
      else if (x.kind === 'ask') { const m = /消耗 ([\d,]+) 积分（还有 ([\d,]+) 积分）/.exec(x.why || ''), p = m ? num(m[1]) : 0, open = !x.answer && this.live, short = !!m && num(m[2]) < p, f = short && /改成 (.+?)，只要 ([\d,]+) 积分。/.exec(x.why), l3 = String(x.why || '').split('\n'), three = !!m && l3.length === 3, scene = three ? l3[1] : '', head = three ? l3[0] : m ? x.why.replace(m[0], '').replace(f ? f[0] : '', '').replace(/。。/g, '。') : x.why, yours = three ? l3[2].slice(0, l3[2].indexOf('消耗')) : ''
        out.push({ k, t: 'ask', id: x.id, points: p, short, fit: f ? gap(f[1]) : '', scene, why: head, tail: !m || x.answer || !open ? '' : short ? `你有 ${m[2]} 积分，还差 ${p - num(m[2])} 积分。${f ? `改成${gap(f[1])}就够，只要 ${f[2]} 积分。` : ''}` : `${yours}你有 ${m[2]} 积分，拍完还剩 ${num(m[2]) - p} 积分。没拍成会退回。`, open, done: { allow: '你点了头', deny: '没有拍' }[x.answer] || '过了时间，没有拍' }) }
      else if (x.kind === 'choice') { const open = !this.live && i > lastYou, on = this.picked[k] || (l[i + 1] && l[i + 1].picked) || []; out.push({ k, t: 'choice', question: x.question, several: x.several, open, options: x.options.map((o) => ({ label: o.label, note: o.note, on: on.includes(o.label) })) }) }
      else if (x.kind === 'made') x.files.forEach((f, n) => { if (!f.film || seen[f.film] === i) return; seen[f.film] = i; const s = this.films[f.film] || {}, r = (s.aspect || '9:16').split(':'), q = r[0] / r[1], h = q > 1.2 ? 300 : 540; out.push({ k: `${k}-${n}`, t: 'film', film: f.film, name: s.title || f.name, pic: s.pic || (f.pic ? api.full(f.pic) : ''), ai: s.ai !== false, word: s.word || '正在打开', busy: BUSY.includes(s.state), ok: s.state === 'done', w: Math.round(h * q), h, m: ui.fit(s.r, h / Math.round(h * q)) }) })
      else if (x.kind === 'problem') out.push({ k, t: 'bad', text: x.text })
    })
    const last = l[l.length - 1], waiting = !!(last && last.kind === 'ask' && !last.answer && this.live)
    if (this.live && last && ['you', 'agent'].includes(last.kind)) out.push({ k: 'doing', t: 'doing', text: last.kind === 'you' ? '正在想' : '接着做' }); if (!this.live && last && last.kind === 'you') out.push({ k: 'lost', t: 'bad', text: '没有收到回答，再说一次试试。' })
    // 同一部片子后面又交了一次的，前面那张不再重复
    const films = out.filter((x) => x.t === 'film').map((x) => x.film), list = out.filter((x, i) => x.t !== 'film' || !out.slice(i + 1).some((y) => y.t === 'film' && y.film === x.film)); this.want = [...new Set(films)]
    const s = JSON.stringify([list, this.live, waiting]); if (s === this.was) return; this.was = s; this.setData({ list, busy: this.live, waiting })
    // 来了新的一句、一个问题、一张票，就滚到看得见的地方；只是片子的进度变了，不动他正在看的
    const tail = `${l.length} ${last ? last.kind + (last.text || last.question || last.id || '') + (last.answer || '') : ''}`; if (tail !== this.tail) { this.tail = tail; this.bottom() }
  },
  bottom() { this.setData({ to: '' }); setTimeout(() => this.setData({ to: 'end' }), 60) },
  /** 对话里的片子：在拍的隔几秒看一眼，拍好了自己换成能点开的 */
  async watch() {
    clearTimeout(this.ft); const need = (this.want || []).filter((id) => !this.films[id] || BUSY.includes(this.films[id].state)); if (!need.length || !this.on) return
    for (const id of need.slice(-4)) { try { const f = await api.get(`mini/films/${id}`), t = f.take || { state: 'gone' }; this.films[id] = { title: f.title, aspect: t.aspect || f.aspect, state: t.state, pic: api.full(t.pic || f.pic), r: t.pic ? 0 : f.r, ai: !!t.pic || f.ai !== false, word: BUSY.includes(t.state) && t.state !== 'finish' && t.left_ms > 0 ? `正在拍，大约还要 ${ui.spell(t.left_ms)}` : WORD[t.state] || '' } } catch (e) { if (e.status === 404 || e.code === 'web') this.films[id] = { state: 'gone', title: '', word: e.code === 'web' ? '在网页上升了档，到电脑上看' : '这条片子删掉了', pic: '', aspect: '9:16' } } }
    this.was = ''; this.draw(); if (this.on && this.want.some((id) => !this.films[id] /* 没问到 */ || BUSY.includes(this.films[id].state))) this.ft = setTimeout(() => this.watch(), 4000); else app.sync().catch(() => {})
  },

  onText(e) { this.setData({ text: e.detail.value }) }, 
  /** 键盘升起来，输入框跟着抬到它上面 */
  lift(h) { const kb = h > 0 ? Math.max(0, h - this.tabH) : 0; if (kb === this.data.kb) return; this.setData({ kb }); if (kb) this.bottom() },
  down() { wx.hideKeyboard({ fail() {} }) },
  tip(e) { this.go(e.currentTarget.dataset.t) }, send() { this.go(this.data.text) },
  async go(said, picked) {
    const text = String(said || '').trim(), files = this.data.files.filter((f) => f.file).map((f) => f.file); if (!text && !files.length) return; if (this.data.busy) return ui.toast(this.data.waiting ? '先点上面票上的按钮' : '等它说完再说下一句'); if (this.data.files.some((f) => f.up)) return ui.toast(this.data.files.some((f) => f.up && !f.file) ? '图片还在传' : '图片还在检查，等几秒'); if (this.sending) return
    // 站点刚重启时助手要几秒才起来：先留住这句话。一分钟还没起来就照常发，让服务端说清楚
    if (this.data.off && Date.now() - this.offAt < 60000) { if (!picked) this.setData({ text }); return ui.toast('还在准备，过几秒再发') }
    if (!(await this.selectComponent('#login').open())) return; this.sending = true; const had = this.data.text; this.setData({ text: '' })
    try { const c = await api.post('mini/agent/send', { text, files, ...(picked ? { picked } : {}) }); this.setData({ files: [] }); this.chat(c, c.rev); this.pull() } catch (e) { this.setData({ text: picked ? '' : had || text }); ui.oops(e) } this.sending = false
  },
  choose(e) { const { k, v } = e.currentTarget.dataset, c = this.data.list.find((x) => x.k === k); if (!c || !c.open) return; if (!c.several) return this.go(v, [v]); const on = this.picked[k] || []; this.picked[k] = on.includes(v) ? on.filter((x) => x !== v) : on.concat(v); this.was = ''; this.draw() },
  chosen(e) { const on = this.picked[e.currentTarget.dataset.k] || []; if (!on.length) return ui.toast('至少选一个'); this.go(on.join('、'), on) },
  yes(e) { this.answer(e.currentTarget.dataset.id, true) },
  /** 积分不够，改成够得着的：先把这张票退了，再替他说一句 */
  async fit(e) { const { id, t } = e.currentTarget.dataset; this.wish = `就改成${t}来拍`; await this.answer(id, false) },
  /** 等着替他说的那一句：助手说完了才发得出去，不管要多久 */
  say() { if (!this.wish || this.data.busy) return; const t = this.wish; this.wish = ''; this.go(t) },
  no(e) { this.wish = ''; this.answer(e.currentTarget.dataset.id, false) },
  async answer(id, allow) { if (this.sending) return; this.sending = true; try { await api.post('mini/agent/answer', { id, allow }) } catch (e) { ui.oops(e) } this.sending = false; await this.pull(); app.sync().catch(() => {}) },
  async stop() { this.wish = ''; try { const c = await api.post('mini/agent/stop'); this.chat(c, c.rev) } catch (e) { ui.oops(e) } },
  /** 以前的那几段：现在开着的不算 */
  olds(v) { this.chats = v.chats || []; const had = this.older().length > 0; if (had !== this.data.had) this.setData({ had }) },
  older() { return (this.chats || []).filter((c) => c.id !== this.id) },
  /** 挑一段以前的接着聊 */
  async past() {
    const l = this.older(); if (!l.length) return; const n = await ui.menu('接着哪一段聊', l.map((c) => ({ t: String(c.title || '没有写字的一段').replace(/\s+/g, ' ').slice(0, 24), i: 'i-chat' }))); if (n < 0) return
    try { const c = await api.post('mini/agent/open', { id: l[n].id }); this.picked = {}; this.was = ''; this.tail = ''; this.chat(c, c.rev); await this.pull() } catch (e) { ui.oops(e) }
  },
  /** 开一段新的；也可以回到以前的一段，或者把这一段删掉 */
  async fresh() {
    if (this.data.busy) return ui.toast('等它说完再开新的'); const n = await ui.menu('这段对话', [{ t: '开一段新对话', i: 'i-plus' }, { t: '删掉这段对话', i: 'i-trash', red: true }].concat(this.older().length ? [{ t: '以前的对话', i: 'i-clock' }] : [])); if (n < 0) return; if (n === 2) return this.past(); if (n === 1 && !(await ui.ask('删掉这段对话？', '删掉以后找不回来。拍好的片子都在“我的”里，不受影响。', '删掉', '留着', { tone: 'red', ic: 'i-trash' }))) return
    try { if (n === 1 && this.id) { await api.post('mini/agent/remove', { id: this.id }); ui.toast('删掉了') } await api.post('mini/agent/new'); this.id = ''; this.entries = []; this.picked = {}; this.was = ''; this.live = false; this.draw(); await this.pull() } catch (e) { ui.oops(e) }
  },
  /** 创作页上自己放的图：都是查过的，让服务器直接抄一份过去，用的是原来那张。名字就是它的用处（商品、人物 1、环境），Agent 照名字认 */
  async carry(l) {
    const put = (x) => this.setData({ files: x }); put(l.map((x) => ({ key: api.full(x.url), name: x.name, up: true, file: '' })))
    for (const x of l) { const key = api.full(x.url); try { const r = await api.post('mini/agent/carry', { id: x.id, name: x.name }); this.pics[r.name] = key; put(this.data.files.map((y) => (y.key === key ? { ...y, up: false, file: r.file } : y))) } catch (e) { put(this.data.files.filter((y) => y.key !== key)); ui.oops(e) } }
  },
  /** 微信检查新带的那一张：过了才能发 */
  async sure(key, id) {
    for (let n = 0; n < 320 && this.data.files.some((x) => x.key === key); n++) { const c = await api.get(`mini/pic/${id}`).catch(() => ({ state: 'wait' })), put = (f) => this.setData({ files: this.data.files.map((x) => (x.key === key ? f(x) : x)).filter(Boolean) }); if (c.state === 'ok') return put((x) => ({ ...x, up: false })); if (c.state === 'bad') { put(() => null); return ui.tell(c.sys ? '' : '换一张吧', c.why) } await new Promise((ok) => setTimeout(ok, n < 20 ? 1500 : 6000)) }
  },
  async attach() {
    if (this.data.files.length >= 4) return ui.toast('一次最多带四张'); if (!wx.getStorageSync('mayUse')) { if (!(await ui.ask('带一张自己的图', '拍的时候，这张图会发给拍片的 AI。图里有真人的话，请确认是你本人，或者已经得到对方同意。', '可以用'))) return; wx.setStorageSync('mayUse', true) }
    const f = await new Promise((ok) => wx.chooseMedia({ count: 1, mediaType: ['image'], sourceType: ['album', 'camera'], sizeType: ['compressed'], success: (r) => ok(r.tempFiles[0]), fail: () => ok(null) })); if (!f || !(await this.selectComponent('#login').open())) return
    const key = f.tempFilePath, put = (x) => this.setData({ files: x }); put(this.data.files.concat({ key, up: true, file: '' })); try { const r = await api.send('mini/agent/file', key); this.pics[r.name || String(r.file).split('/').pop()] = key; put(this.data.files.map((x) => (x.key === key ? { ...x, up: r.state === 'wait', word: '正在检查', file: r.file } : x))); if (r.state === 'wait') this.sure(key, r.id) } catch (e) { put(this.data.files.filter((x) => x.key !== key)); ui.oops(e) }
  },
  drop(e) { ui.calm(this); this.setData({ files: this.data.files.filter((_, i) => i !== e.currentTarget.dataset.i) }) }, open(e) { const id = e.currentTarget.dataset.id; if ((this.films[id] || {}).state === 'gone') return ui.toast(this.films[id].word); ui.go(`/pages/film/film?id=${id}`) },
  onShareAppMessage() { return ui.share() }
})
