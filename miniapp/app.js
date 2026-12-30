const api = require('./lib/api'), draft = require('./lib/draft'), ui = require('./lib/ui')
const FRONT = 'front-2' // 首页存在手机里的那一份。里面的样子变了就换个名字，不拿旧的来画
App({
  globalData: { boot: null, user: null },
  onLaunch() {
    // 上次的首页先用着，一打开就有东西看；新的取回来再换
    this.globalData.boot = wx.getStorageSync(FRONT) || null
    draft.load(); api.onLost(() => this.setUser(null)); this.first()
    wx.onNetworkStatusChange((r) => { if (r.isConnected && !(this.fresh && this.globalData.boot)) this.refresh().catch(() => {}) }) // 打开时没网，网回来了自己补上：首页的东西、登录着的是谁
    const u = wx.getUpdateManager(); u.onUpdateReady(() => ui.ask('有新版本', '重新打开就能用上。', '重新打开', '等一会儿', { ic: 'i-again' }).then((ok) => ok && u.applyUpdate()))
  },
  /** 打开时没取到的，隔几秒再取：存着的首页是上次的，也还不知道登录着的是谁 */
  first(n = 0) { this.refresh().catch(() => { if (n < 12 && !this.fresh) setTimeout(() => { if (!this.fresh) this.first(n + 1) }, 3000 * (n + 1)) }) },
  /** 首页要的东西，连同现在登录的是谁 */
  async refresh() {
    const had = api.key(); if (!this.going) this.going = api.get('mini/boot').then((b) => { const { user, ...rest } = b; this.globalData.boot = rest; this.fresh = true; wx.setStorage({ key: FRONT, data: rest }); if (api.key() === had) this.setUser(user); /* 等的工夫登录了、退出了的，不拿旧的盖上去 */ this.tell('boot'); return rest }).finally(() => { this.going = null })
    return this.going
  },
  /** 有就直接给，没有就等它取回来 */
  async boot() { return this.globalData.boot || this.refresh() },
  setUser(u) { const was = this.globalData.user; this.globalData.user = u; if (u) draft.mine(u.name); if (JSON.stringify(was) !== JSON.stringify(u)) this.tell('user') },
  /** 积分会变：开拍、退回以后重新问一声 */
  async sync() { if (!api.hasToken()) return this.setUser(null); const had = api.key(); try { const m = await api.get('mini/me'); if (api.key() === had) this.setUser({ name: m.name, points: m.points, films: m.films, others: m.others, away: m.away, web: m.web }) } catch (e) { if (e.status !== 401) throw e } },
  /** 页面打开时登记，关掉时撤掉。what：boot 或 user */
  ears: [],
  listen(f) { this.ears.push(f); return () => { this.ears = this.ears.filter((x) => x !== f) } },
  tell(what) { this.ears.slice().forEach((f) => f(what)) }
})
