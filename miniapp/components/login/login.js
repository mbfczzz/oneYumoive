// 登录：点了要用账号的事才升起来，随时能不登。open() 返回登上了没有
const api = require('../../lib/api'), ui = require('../../lib/ui'), { VERSION } = require('../../lib/docs'), app = getApp()
const code = () => new Promise((ok) => wx.login({ success: (r) => ok(r.code || ''), fail: () => ok('') }))
Component({
  options: { styleIsolation: 'isolated' },
  data: { show: false, form: false, wx: false, again: false, agree: false, busy: false, name: '', pass: '', shake: false, kb: 0, room: 0 },
  methods: {
    async open() {
      // 登录着，只是打开时没连上，还不知道是谁：先问清楚，不叫他再登录一次
      if (api.hasToken() && !app.globalData.user) { ui.busy('请稍等'); const e = await app.sync().then(() => null, (x) => x); ui.busy(''); if (e) { ui.oops(e); return false } }
      const again = !!app.globalData.user && api.hasToken(); if (again && wx.getStorageSync('agreed') === VERSION) return true // 登录着，协议也没有改过
      // 头一次打开就没有网：还不知道能不能用微信登录，先问到再说
      let b = app.globalData.boot; if (!b) { try { b = await app.boot() } catch (e) { ui.oops(e); return false } } const w = !!b.wx; this.setData({ show: true, again, wx: w, form: !w, busy: false, pass: '', agree: false }); return new Promise((ok) => { this.done = ok })
    },
    end(v) { this.setData({ show: false, pass: '', kb: 0 }); const f = this.done; this.done = null; if (f) f(v) },
    no() { if (!this.data.busy) this.end(false) },
    /** 键盘开着：剩下的地方减去标题和底下的按钮，才是填的那一块能有多高 */
    onKb(e) { const kb = e.detail.height || 0, w = wx.getWindowInfo(); this.setData({ kb, room: Math.max(90, Math.round(w.windowHeight - kb - ui.roof() - (116 + 118) * w.windowWidth / 750)) }) }, offKb() { this.setData({ kb: 0 }) },
    turn() { this.setData({ form: !this.data.form }) },
    tick() { this.setData({ agree: !this.data.agree }) },
    onName(e) { this.data.name = e.detail.value }, onPass(e) { this.data.pass = e.detail.value },
    read(e) { ui.go(`/pages/doc/doc?k=${e.currentTarget.dataset.k}`) },
    ticked() { if (!this.data.agree) { this.setData({ shake: true }); setTimeout(() => this.setData({ shake: false }), 500); ui.toast('先勾选同意协议') } return this.data.agree },
    /** 协议改过了，登录着的再同意一次 */
    async renew() { if (this.data.busy || !this.ticked()) return; this.setData({ busy: true }); try { await api.post('mini/agree', { agree: VERSION }); wx.setStorageSync('agreed', VERSION); this.setData({ busy: false }); this.end(true) } catch (e) { this.setData({ busy: false }); ui.oops(e) } },
    async go(more) {
      if (this.data.busy || !this.ticked()) return
      this.setData({ busy: true })
      try { const r = await api.post('mini/login', { ...more, code: await code(), agree: VERSION }); api.setToken(r.token); wx.setStorageSync('agreed', VERSION); app.setUser(r.user); this.setData({ busy: false, name: '' }); this.end(true); if (r.gift) ui.toast(`送你 ${r.gift} 积分试拍`, 2800); app.sync().catch(() => {}) } catch (e) { this.setData({ busy: false }); ui.oops(e) }
    },
    byWx() { return this.go({}) },
    byName() { const { name, pass } = this.data; if (!name.trim() || !pass) return ui.toast('账号和密码都要填'); return this.go({ name: name.trim(), password: pass }) }
  }
})
