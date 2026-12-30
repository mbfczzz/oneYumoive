const api = require('../../lib/api'), ui = require('../../lib/ui')
Page({
  data: { v: {}, list: [], more: false, ready: false, bad: '' },
  onLoad() { this.back = (r) => { if (r.isConnected && this.data.bad) this.pull() }; wx.onNetworkStatusChange(this.back); this.pull() }, onUnload() { wx.offNetworkStatusChange(this.back) }, again() { this.setData({ bad: '' }); this.pull() }, onReachBottom() { if (this.data.more) this.pull() },
  async pull() { if (this.going) return; this.going = true; const l = this.data.list; try { const v = await api.get('mini/points', l.length ? { before: l[l.length - 1].id } : null); this.setData({ v: { points: v.points, got: v.got, used: v.used, taken: v.taken || 0 }, list: l.concat(v.items.map((x) => ({ id: x.id, delta: x.delta, reason: x.reason, when: ui.when(x.at) }))), more: v.more, ready: true, bad: '' }) } catch (e) { if (this.data.ready) ui.oops(e); else this.setData({ bad: e.message }) } this.going = false }
})
