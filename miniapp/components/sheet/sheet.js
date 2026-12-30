const { cover, roof } = require('../../lib/ui')
Component({
  options: { multipleSlots: false },
  properties: { show: { type: Boolean, observer(v) { v ? this.open() : this.shut() } }, title: String, k: String, c: String /* 头上摆哪样道具、哪张色纸 */, kb: { type: Number, observer(v) { this.setData({ seat: v ? `bottom: ${v}px; max-height: ${Math.max(200, wx.getWindowInfo().windowHeight - v - roof())}px` : '' }) } } /* 键盘多高：坐在它上面，上头也不钻到胶囊底下 */ },
  data: { live: false, on: false, seat: '', firm: false },
  lifetimes: { detached() { this.gone = true; clearTimeout(this.t); clearTimeout(this.f); this.lift(false) } },
  methods: {
    none() {},
    lift(on) { cover(this, on) },
    /** 价钱算好的时候，他可能已经点了返回：页面不在了就不升，不然标签栏会一直收着 */
    open() { if (this.gone) return; clearTimeout(this.t); this.lift(true); this.setData({ live: true, firm: false }, () => { this.t = setTimeout(() => { this.setData({ on: true }); this.settle(900) /* 万一没等到“停稳了” */ }, 30) }) },
    shut() { if (!this.data.live) return; clearTimeout(this.t); clearTimeout(this.f); this.setData({ on: false, firm: false }); this.t = setTimeout(() => { this.setData({ live: false }); this.lift(false) }, 290) },
    /** 往上升、往下收的时候，手指底下的行一直在换：上面盖一层看不见的，停稳了才拿开。手机忙、处理得慢也一样，那时候点的根本落不到行上 */
    land(e) { if (this.data.on && e.target.id === 'card') this.settle(140) },
    settle(ms) { clearTimeout(this.f); this.f = setTimeout(() => { if (!this.gone && this.data.on) this.setData({ firm: true }) }, ms) },
    close() { this.triggerEvent('close') },
    /** 点暗处关掉 */
    out() { this.close() }
  }
})
