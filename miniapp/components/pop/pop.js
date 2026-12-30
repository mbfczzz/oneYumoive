// 自己的对话框、菜单、短提示、“等一等”：不用微信自带的那几样。每一页放一个 <pop id="pop" />，别处都走 lib/ui.js 的 ask、tell、menu、toast、busy
const { cover } = require('../../lib/ui')
/** 说的是什么事，头上就用哪张色纸、哪样道具。按图标认，没有图标的按要说的话认 */
const LOOK = { 'i-trash': ['waste', 'red'], 'i-x': ['ask-wall', 'red'], 'i-alert': ['ask-wall', 'orange'], 'i-lock': ['ask-end', 'blue'], 'i-again': ['reels', 'blue'], 'i-image': ['camera', 'teal'], 'i-share': ['ask-end', 'green'], 'i-chat': ['chair', 'green'], 'i-ticket': ['ticket', 'amber'], swap: ['slate', 'amber'] }
const SAID = [[/^(换成|改)《/, 'swap'], [/对话|聊/, 'i-chat'], [/价钱|积分/, 'i-ticket'], [/图|照片|相册/, 'i-image'], [/没有|不能|出错|失败|异常/, 'i-alert']]
/** 菜单里每一行左边那格的颜色 */
const HUE = { 'i-trash': '#f47c6e', 'i-plus': '#b99ee9', 'i-edit': '#eebb5e', 'i-chat': '#8cd697', 'i-image': '#72d0d0', 'i-again': '#f39d5e', 'i-upload': '#79b8ed' }
const dress = (o) => {
  const by = o.ic || (SAID.find(([re]) => re.test(`${o.title || ''}${o.content || ''}`)) || [])[1], [k, c] = LOOK[by] || ['slate', o.list ? 'amber' : 'sand']
  // 片名太长的，中间截短
  const title = (o.title || (o.list ? '' : by === 'i-alert' ? '没有成功' : '说一声')).replace(/《([^》]{13,})》/, (_, x) => `《${x.slice(0, 11)}…》`)
  return { ...o, title, k, c, list: o.list && o.list.map((x) => ({ ...x, bg: HUE[x.i] || '#e5d6b6' })) }
}
Component({
  options: { styleIsolation: 'isolated' },
  data: { box: null, live: false, on: false, firm: false, ripe: true, say: '', tone: '', high: 0, up: false, wait: '' },
  lifetimes: { created() { this.w = {} /* 等一等也算一层：标签栏跟着收起来，免得中途切走 */ }, detached() { this.gone = true; clearTimeout(this.t); clearTimeout(this.f); clearTimeout(this.rt); clearTimeout(this.st); clearTimeout(this.ct); cover(this, false); cover(this.w, false); for (const x of [this.now, ...(this.line || [])]) if (x) x.done(x.o.list ? -1 : false) } },
  methods: {
    none() {},
    /** 问一句、说一句（没有 no 就只有一个按钮）、一张菜单（list）。前一个还没答完的，排着队来 */
    open(o) {
      const same = [this.now, ...(this.line || [])].some((x) => x && x.o.title === o.title && x.o.content === o.content && !o.list); if (same) return Promise.resolve(false) // 连点两下的，同一句只问一次
      return new Promise((done) => { (this.line = this.line || []).push({ o, done }); this.next() })
    },
    next() {
      if (this.now || this.gone || !this.line.length) return; clearTimeout(this.t); clearTimeout(this.rt); this.now = this.line.shift(); cover(this, true); const red = this.now.o.tone === 'red'
      // 红按钮头一秒点不动：看得出来，底色从左边慢慢铺满，铺满了才亮、才算数
      this.setData({ box: dress(this.now.o), live: true, firm: false, ripe: !red }, () => { this.t = setTimeout(() => { this.setData({ on: true }); this.settle(900) /* 万一没等到“停稳了” */ }, 30); if (red) this.rt = setTimeout(() => this.setData({ ripe: true }), 1000) })
    },
    end(v) {
      const x = this.now; if (!x) return; this.now = null; clearTimeout(this.t); clearTimeout(this.f); this.setData({ on: false, firm: false }); x.done(v)
      this.t = setTimeout(() => { if (this.now) return; this.setData({ live: false, box: null }); cover(this, false); if (this.line.length) this.next() }, 290)
    },
    /** 升上来停稳之前，上面盖着一层看不见的：连点两下，第二下不能替他答了。找不回来的（删掉、停拍、注销）等得久一点（ripe）：红按钮正好升到手指底下 */
    land(e) { if (this.data.on && e.target.id === 'card') this.settle(120) },
    settle(ms) { clearTimeout(this.f); this.f = setTimeout(() => { if (!this.gone && this.now) this.setData({ firm: true }) }, ms) },
    yes() { if (this.data.ripe) this.end(true) }, no() { this.end(this.data.box && this.data.box.list ? -1 : false) },
    /** 点暗处等于“取消”；只有一个按钮的，点哪儿都是知道了 */
    out() { this.no() },
    pick(e) { this.end(+e.currentTarget.dataset.i) },
    /** 短提示：几秒自己收 */
    hint(say, ms, tone, high) { clearTimeout(this.st); clearTimeout(this.ct); this.setData({ say, tone: tone || '', high: high || 0, up: false }, () => { this.ct = setTimeout(() => this.setData({ up: true }), 20) }); this.st = setTimeout(() => { this.setData({ up: false }); this.ct = setTimeout(() => this.setData({ say: '' }), 220) }, ms) },
    /** 等一等：盖住整页，点不动 */
    busy(wait) { cover(this.w, !!wait); this.setData({ wait: wait || '' }) }
  }
})
