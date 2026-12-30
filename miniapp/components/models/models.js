// 全部模型：每个写着最长多少秒、这一条要多少积分；拍不了的写着差在哪
Component({
  options: { styleIsolation: 'isolated' },
  properties: { list: Array },
  data: { show: false },
  methods: { open() { this.setData({ show: true }) }, close() { this.setData({ show: false }) }, pick(e) { if (!this.data.show) return /* 选过了，表正在往下收 */; const x = this.data.list.find((v) => v.id === e.currentTarget.dataset.id); if (!x.off) this.setData({ show: false }); this.triggerEvent('pick', { id: x.id }) } }
})
