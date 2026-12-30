// 首页：先选做什么视频；底下是“做同款”，点一张就替你填好
const api = require('../../lib/api'), ui = require('../../lib/ui'), draft = require('../../lib/draft'), app = getApp()
/** 底下三格窄，说明写短一点，不折成两行 */
const BRIEF = { visit: '带镜头逛一家店', talk: '对着镜头说话', action: '拳脚兵器' }
Page({
  data: { far: false, top: { bar: 20, h: 44 }, kinds: [], tabs: [], tab: '', cols: [[], []], now: null, bad: '' },
  onLoad() { this.setData({ top: ui.top() }); this.off = app.listen((w) => { if (w === 'boot') this.draw() }); app.boot().then(() => this.draw()).catch((e) => this.setData({ bad: e.message })) },
  onUnload() { this.off() },
  onShow() { ui.bar(); this.on = true; this.last() }, onHide() { this.on = false; clearTimeout(this.p) },
  /** 正拍着的那一条放在上面，回来一眼看得到 */
  async last() {
    clearTimeout(this.p); if (!api.hasToken()) return this.setData({ now: null })
    try { const f = (await api.get('mini/films')).list.find((x) => ['wait', 'make', 'finish'].includes(x.state)); this.setData({ now: f ? { id: f.id, title: f.title, ai: f.ai !== false, m: ui.fit(f.r, 0.74), url: api.full(f.pic), say: f.state === 'finish' ? '拍好了，正在收尾' : f.left_ms > 0 ? `正在拍，大约还要 ${ui.spell(f.left_ms)}` : '正在拍，快好了' } : null }) } catch (e) { /* 首页照看，不拿这个打扰人；一次没问到，隔几秒接着问 */ } if (this.data.now && this.on) this.p = setTimeout(() => this.last(), 8000)
  },
  draw() {
    const b = app.globalData.boot; if (!b) return; const styles = [].concat(...b.styles.map((g) => g.list)), l = b.cards.filter((c) => !this.data.tab || c.kind === this.data.tab).map((c) => ({ id: c.id, title: c.title, tone: c.tone, url: api.full(c.pic), by: [(b.kinds.find((x) => x.id === c.kind) || {}).name, (styles.find((x) => x.id === c.style) || {}).name].filter(Boolean).join('，') }))
    this.setData({ bad: '', kinds: b.kinds.map((k, i) => ({ id: k.id, name: k.name, sub: i < 2 ? k.sub : BRIEF[k.id] || k.sub, url: api.full(k.pic) })), tabs: [{ id: '', name: '全部' }].concat(b.kinds.map((k) => ({ id: k.id, name: k.name.slice(0, 2) /* 六个排得下 */ }))), cols: [l.filter((_, i) => i % 2 === 0), l.filter((_, i) => i % 2)] })
  },
  turn(e) { this.setData({ tab: e.currentTarget.dataset.k }); this.draw() },
  again() { this.setData({ bad: '' }); app.refresh().catch((e) => this.setData({ bad: e.message })) },
  /** 选一种，去创作页填。同一种的，上次填到一半的接着填；换了一种的，填过的带不带过去问一声；海报替他填的、一样都没动的不算 */
  async pick(e) {
    const b = app.globalData.boot, id = e.currentTarget.dataset.id, had = draft.loses(b)
    if (draft.get().kind === id && !draft.lent(b)) { if (had) app.globalData.filled = '上次填的还在，接着改' } else if (had) { const i = await ui.menu('上次那条还没拍', [{ t: '带过来接着填', s: `${had}都留着`, i: 'i-edit' }, { t: '从头填一条', s: '上次填的不要了', i: 'i-plus' }]); if (i < 0) return; if (i === 0) draft.kind(b, id); else draft.start(b, id) } else draft.start(b, id)
    wx.switchTab({ url: '/pages/create/create' })
  },
  async same(e) { const b = app.globalData.boot, c = b.cards.find((x) => x.id === e.currentTarget.dataset.id); if (!c) return; const lose = draft.loses(b); if (lose && !(await ui.ask(`换成《${c.title}》？`, `创作页上${lose}会换掉。`, '换掉', '留着', { pic: api.full(c.pic) }))) return; draft.card(b, c); app.globalData.filled = '填好了，改一改就能拍'; wx.switchTab({ url: '/pages/create/create' }) },
  open(e) { ui.go(`/pages/film/film?id=${e.currentTarget.dataset.id}`) },
  onPageScroll(e) { const far = e.scrollTop > 10; if (far !== this.data.far) this.setData({ far }) },
  onShareAppMessage() { return ui.share() },
  onShareTimeline() { return { title: '一语成影：写个故事，就能拍成短片', imageUrl: api.full('/img/mini/share1.jpg') } }
})
