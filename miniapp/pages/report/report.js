const api = require('../../lib/api'), ui = require('../../lib/ui')
Page({
  data: { film: '', text: '', contact: '', busy: false, mic: '' },
  onLoad(q) { this.setData({ film: q.film || '', mic: api.full('/img/set/mic.webp?v=3') }) }, onText(e) { this.setData({ text: e.detail.value }) }, onContact(e) { this.setData({ contact: e.detail.value }) },
  async go() { if (this.data.busy) return; const { film, text, contact } = this.data; if (!text.trim()) return ui.toast('先写几个字'); if (!(await this.selectComponent('#login').open())) return; this.setData({ busy: true }); try { await api.post('mini/report', { film, text, contact }); await ui.tell('收到了', '谢谢你告诉我们，3 个工作日内会处理。'); wx.navigateBack({ fail: () => wx.switchTab({ url: '/pages/mine/mine' }) }) } catch (e) { ui.oops(e) } this.setData({ busy: false }) }
})
