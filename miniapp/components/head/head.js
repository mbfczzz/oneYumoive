// 弹层头上那一条：一张平的色纸写着标题，说的那样东西站在色纸和黑地面之间。pop 和 sheet 都用它
const PROPS = require('../../lib/props')
const GEL = { amber: '#eebb5e', orange: '#f39d5e', red: '#f47c6e', rose: '#ee9bb7', violet: '#b99ee9', blue: '#79b8ed', teal: '#72d0d0', green: '#8cd697', sand: '#e5d6b6' }
Component({
  options: { styleIsolation: 'isolated' },
  properties: { title: String, k: String, c: String, pic: String, r: Number /* pic 的高是宽的几倍 */, x: Boolean, on: Boolean, low: Boolean /* 键盘开着、地方小：只留标题那一条 */ },
  data: { gel: GEL.sand, at: '', say: '', shift: '' },
  observers: {
    r(r) { this.setData({ shift: r > 0.62 ? `margin-top: -${Math.round((750 * r - 300) * 0.17)}rpx` : '' }) },
    /** 字写在道具左边剩下的地方：先用大字，两行写不下就小一号；小一号正好排成一行的，也小一号，别折下去一个字 */
    'k, c, title'(k, c, title) {
      const p = PROPS[k], side = p ? p[0] + p[2] + 14 : 110, room = 750 - 40 - side, wide = [...title].reduce((n, x) => n + (x > '\u2e80' ? 1 : 0.58), 0), SIZE = [[44, 55, 30], [37, 49, 28], [31, 42, 24]], lines = (f) => Math.ceil((wide * f) / room - 0.01), [size, high, top] = SIZE.slice(0, 2).find(([f]) => lines(f) === 1) || SIZE.find(([f], i) => lines(f) <= (i > 1 ? 9 : 2))
      this.setData({ gel: GEL[c] || GEL.sand, at: p ? `width: ${p[0]}rpx; height: ${p[1]}rpx; right: ${p[2]}rpx; bottom: ${p[3]}rpx` : '', say: `padding: ${top}rpx ${side}rpx 72rpx 40rpx; font-size: ${size}rpx; line-height: ${high}rpx` })
    }
  },
  methods: { close() { this.triggerEvent('close') } }
})
