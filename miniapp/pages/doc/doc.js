const docs = require('../../lib/docs'), app = getApp()
Page({
  data: { title: '', at: '', list: [] },
  async onLoad(q) { const show = (o) => { const d = docs(q.k === 'privacy' ? 'privacy' : 'terms', o); wx.setNavigationBarTitle({ title: d.title }); this.setData(d) }; show({}); try { show((await app.boot()).owner) } catch (e) { /* 没连上就先看没有联系方式的那一份 */ } }
})
