const api = require('../../lib/api'), ui = require('../../lib/ui'), draft = require('../../lib/draft'), app = getApp()
const BUSY = ['wait', 'make', 'finish'], WORD = { wait: '排队中', make: '正在拍', finish: '快好了', fail: '没拍成', stop: '取消了', gone: '已删掉' }
Page({
  data: { locked: false, far: false, top: { bar: 20, h: 44 }, tokens: '', reels: '', user: null, lost: false, list: [], more: false, ready: false, bad: '', rows: [{ i: 'i-flag', t: '意见和投诉', u: '/pages/report/report' }, { i: 'i-page', t: '用户协议', u: '/pages/doc/doc?k=terms' }, { i: 'i-lock', t: '隐私政策', u: '/pages/doc/doc?k=privacy' }, { i: 'i-help', t: '关于一语成影', u: '/pages/about/about' }] },
  onLoad() { this.back = (r) => { if (r.isConnected && this.data.bad && this.on) this.pull() }; wx.onNetworkStatusChange(this.back); this.setData({ top: ui.top(), tokens: api.full('/img/set/tokens.webp?v=3'), reels: api.full('/img/set/reels.webp?v=3') }); this.off = app.listen((w) => { if (w === 'user') { const { bad } = this.data; this.who(); if (bad && this.on && app.globalData.user) this.pull() /* 刚才没连上的，连上了接着取 */ } }) },
  onUnload() { this.off(); wx.offNetworkStatusChange(this.back) }, onShow() { ui.bar(); this.on = true; this.who(); this.pull() }, onHide() { this.on = false; clearTimeout(this.t) },
  who() { const u = app.globalData.user; this.setData({ user: u, lost: !u && api.hasToken() /* 登录着，只是还没连上 */ }); if (!u) { this.no = (this.no || 0) + 1; /* 正在取的不要了：那是上一个人的 */ this.setData({ list: [], ready: false, bad: '' }) } }, again() { this.setData({ bad: '' }); this.pull() },
  row(x) { const busy = BUSY.includes(x.state); return { id: x.id, ai: x.ai !== false, title: x.title, m: ui.fit(x.r, 1.24), url: api.full(x.pic), at: x.at, busy, good: !!x.again, word: x.again === 'fail' ? '再拍的没成' : WORD[x.state] || '', by: busy && x.left_ms > 0 ? `大约还要 ${ui.spell(x.left_ms)}` : `${x.kind_name || `${x.secs} 秒`}，${ui.when(x.at, true)}` /* 一行放得下的，写种类和日子 */ } },
  /** 从头取到现在翻到的地方：删掉的不留着，又拍了一次的挪到最前面、不出现两回。有正在拍的隔几秒再看一眼，那时只看头一页（quick） */
  async pull(quick) {
    clearTimeout(this.t); if (!api.hasToken()) return; const no = (this.no = (this.no || 0) + 1), seen = this.data.list.length
    try { const me = app.sync(); if (app.globalData.user) me.catch(() => {}); else await me /* 还不知道是谁：先问到，问不到就说没有连上 */; let r, l = []; do { r = await api.get('mini/films', l.length ? { before: l[l.length - 1].at } : undefined); if (no !== this.no) return; l = this.join(l, r.list) } while (!quick && r.more && r.list.length && l.length < seen)
      const rest = quick && r.more && l.length ? this.data.list.filter((x) => x.at < l[l.length - 1].at && !l.some((y) => y.id === x.id)) : []; this.setData({ list: l.concat(rest), more: rest.length ? this.data.more : r.more, ready: true, bad: '' }) } catch (e) { if (e.status === 401) return this.who() /* 登录过期了 */; if (no !== this.no) return; if (!this.data.ready) this.setData({ bad: e.message }) /* 没取到就说没取到，不能说成“还没有作品” */; else if (!quick) ui.oops(e) /* 自己隔几秒看一眼的，一次没看到不打扰他 */ }
    if (this.on && this.data.list.some((x) => x.busy)) this.t = setTimeout(() => this.pull(true), 6000)
  },
  join(l, more) { return l.concat(more.filter((x) => !l.some((y) => y.id === x.id)).map((x) => this.row(x))) },
  async onReachBottom() { const l = this.data.list; if (!this.data.more || this.going || !l.length) return; this.going = true; const me = (this.data.user || {}).name; try { const r = await api.get('mini/films', { before: l[l.length - 1].at }); if (me === (this.data.user || {}).name) this.setData({ list: this.join(this.data.list, r.list), more: r.more }) } catch (e) { ui.oops(e) } this.going = false },
  async onPullDownRefresh() { await this.pull(); wx.stopPullDownRefresh() },
  async login() { if (await this.selectComponent('#login').open()) this.pull() },
  open(e) { const id = e.currentTarget.dataset.id, x = this.data.list.find((y) => y.id === id); ui.go(`/pages/film/film?id=${id}${x && x.good ? '&good=1' : ''}`) }, to(e) { ui.go(e.currentTarget.dataset.u) }, points() { ui.go('/pages/points/points') },
  write() { wx.switchTab({ url: '/pages/create/create' }) },
  async logout() { if (!(await ui.ask('退出登录？', '作品和积分都留在账号里，下次登录还在。', '退出', '', { ic: 'i-lock' }))) return; api.post('mini/logout').catch(() => {}); api.setToken(''); draft.mine(''); app.setUser(null); wx.pageScrollTo({ scrollTop: 0 }) },
  /** 注销：说清楚会没掉什么，再问一次。网页上用的是同一个账号，手机上看不到的那几部也会没，得说 */
  async leave() {
    await app.sync().catch(() => {}); const u = app.globalData.user || {}; if (!(await ui.ask('注销账号？', `你的作品、上传的图片、和 Agent 的聊天都会删掉${u.points > 0 ? `，剩下的 ${u.points} 积分也会清零` : ''}，不能恢复。${u.web ? `网页上用的也是这个账号：注销以后网页也登不上了${u.others > 0 ? `，网页上的另外 ${u.others} 部影片会一起删掉` : ''}。` : ''}`, '我要注销', '先不了', { tone: 'red', ic: 'i-x' })) || !(await ui.ask('最后确认一次', '注销以后找不回来。', '确认注销', '不注销', { tone: 'red', ic: 'i-x' }))) return
    try { ui.busy('正在注销'); await api.post('mini/leave', { sure: true }); ui.busy(''); api.setToken(''); draft.mine(''); app.setUser(null); wx.pageScrollTo({ scrollTop: 0 }); ui.toast('账号已经注销', 0, 'ok') } catch (e) { ui.busy(''); ui.oops(e) }
  },
  onPageScroll(e) { const far = e.scrollTop > 10; if (far !== this.data.far) this.setData({ far }) },
  onShareAppMessage() { return ui.share() }
})
