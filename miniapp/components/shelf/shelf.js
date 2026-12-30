// 图库：现成的人和地方，点一张就放上。open({title, tall 人物是竖的, list: [{id, name, url, on}]})
Component({
  options: { styleIsolation: 'isolated' },
  data: { show: false, title: '', tall: true, list: [] },
  methods: {
    open(o) { this.setData({ show: true, title: o.title, tall: !!o.tall, list: o.list, some: o.list.some((x) => x.on) }) }, close() { this.setData({ show: false }) },
    /** 刚升起来的一下不算：连点两下“图库”，第二下不能替他挑了 */
    pick(e) { if (!this.data.show) return; this.setData({ show: false }); this.triggerEvent('pick', { id: e.currentTarget.dataset.id }) }
  }
})
