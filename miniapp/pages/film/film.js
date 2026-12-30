const api = require('../../lib/api'), ui = require('../../lib/ui'), draft = require('../../lib/draft'), take = require('../../lib/take'), app = getApp()
const BUSY = ['wait', 'make', 'finish'], /* 没拍成是因为哪一样：按钮上写什么、停在创作页哪一栏 */ MEND = { pic: '去换图', text: '去改故事', model: '去换模型', secs: '去换时长' }, WORD = { wait: '排队中', make: '正在拍', finish: '快好了', done: '', fail: '没拍成', stop: '取消了', gone: '已删掉' }
Page({
  data: { locked: false, f: null, t: {}, busy: false, head: '', sub: '', pct: 8, pic: '', facts: [], s: {}, fix: [], box: { w: 420, h: 747 }, saving: '', which: '', going: '', bad: '', moved: false, before: false, ghost: '', rolling: false },
  onLoad(q) { this.id = q.id || ''; this.job = ''; this.good = !!q.good; this.setData({ ghost: api.full('/img/set/ghost.webp?v=3') }) },
  onShow() { this.on = true; this.pull() }, onHide() { this.on = false; this.turn = (this.turn || 0) + 1; clearTimeout(this.timer); if (this.data.going) this.setData({ going: '' }) }, onUnload() { this.on = false; clearTimeout(this.timer) },
  async pull() {
    clearTimeout(this.timer); if (!api.hasToken()) { if (!(await this.selectComponent('#login').open())) return this.setData({ bad: '登录以后才看得到自己的作品。' }) }
    try { let f = await api.get(`mini/films/${this.id}`, { job: this.job }); if (this.good && !this.job) { const g = f.takes.find((x) => ['done', 'finish'].includes(x.state)); if (g) { this.job = g.job; f = await api.get(`mini/films/${this.id}`, { job: g.job }) } } this.take(f) } catch (e) { if (!this.data.f || e.code === 'web') this.setData({ f: null, bad: e.message, moved: e.code === 'web' }); if (e.code === 'web' || [401, 403, 404].includes(e.status)) return /* 别的都是一时的：服务器正在重启、网断了一下，隔几秒接着问 */ }
    if (this.on && (!this.data.f || this.data.busy)) this.timer = setTimeout(() => this.pull(), 3000)
  },
  take(f) {
    const was = this.data.busy, t = f.takes.find((x) => x.job === this.job) || f.take || { state: 'gone' }, busy = BUSY.includes(t.state), r = (t.aspect || f.aspect).split(':'), k = r[0] / r[1], h = k > 1.2 ? 750 / k : Math.min(860, this.tall(), 750 / k), w = Math.min(750, h * k)
    // 已经等了多久和平常要多久：没拍过的模型不知道要多久，条就慢慢走
    const spent = t.at ? Date.now() - t.at : 0, all = t.usual_ms || 0, pct = t.state === 'finish' ? 96 : all ? Math.min(94, Math.max(6, Math.round((spent / all) * 100))) : Math.min(80, 12 + Math.round(spent / 6000)), left = all ? all - spent : 0
    const head = { wait: '排上队了', make: '正在拍', finish: '拍好了，正在收尾', fail: '这一次没有拍成', stop: '取消了', gone: '这一次的视频删掉了' }[t.state] || ''
    const sub = busy ? (t.state === 'finish' ? '正在加上“AI 生成”的标记，很快就好' : left > 0 ? `大约还要 ${ui.spell(left)}` : all ? '比平常久一点，还在拍' : '一般几分钟就好') : t.state === 'fail' ? `${(t.error || '没有拿到视频').replace(/[。]?$/, '。')}积分已经退回。` : t.state === 'stop' ? '积分已经退回。' : t.state === 'gone' ? '删掉的找不回来，可以照原样再拍一次。' : ''
    const same = this.data.t.job === t.job && this.data.t.state === t.state, s = (this.now = t.sheet || f.sheet) // 看着哪一次，写的就是那一次用的故事和选择
    this.setData({ before: f.takes.some((x) => x.state === 'done'), f: { ...f, takes: f.takes.map((x, i) => ({ job: x.job, state: x.state, cover: x.pic ? api.full(x.pic) : '', word: WORD[x.state] || `第 ${f.takes.length - i} 次` })) }, busy, head, sub, pct, bad: '', pic: api.full(f.pic), pm: ui.fit(f.r, h / w), box: { w: Math.round(w), h: Math.round(h) }, s: this.sheet(s), fix: (t.mend || []).map((k) => ({ k, t: MEND[k] })), facts: [['时长', `${t.secs || f.secs} 秒`], ['比例', ui.SHAPE[t.aspect || f.aspect]], ['清晰度', t.tier_name], ['风格', s.style_name], ['模型', t.model_name], !t.points ? [] : ['fail', 'stop'].includes(t.state) ? ['积分', '已经退回'] : [busy ? '积分' : '用了', `${t.points} 积分`]].filter((x) => x[1]).map(([k, v]) => ({ k, v })), ...(same ? {} : { rolling: false, t: { ...t, src: api.full(t.url), cover: api.full(t.pic) } }) })
    if (was && !busy) { app.sync().catch(() => {}); if (t.state === 'done') wx.vibrateShort({ type: 'light', fail() {} }) }
  },
  /** 那一次填了什么 */
  sheet(s) { return { kind: s.kind_name, text: s.text, lines: s.lines, words: s.word_names.join('、'), pics: [s.goods, ...s.people, s.place].filter(Boolean).map((x) => ({ n: x.name, m: ui.fit(s.people.includes(x) ? x.r : 0, 1), url: api.full(x.url) })) } },
  /** 屏幕矮的手机：画面矮一点，底下那排按钮上的字不用往下滑就看得到 */
  tall() { const w = wx.getWindowInfo(); return Math.max(520, (w.windowHeight * 750) / w.windowWidth - 452) },
  look(e) { if (this.data.going) return; this.job = e.currentTarget.dataset.job; this.pull() },
  onFull(e) { this.full = e.detail.fullScreen }, onVideo() { this.setData({ rolling: false }); ui.toast('放不出来，过一会儿再点一次') },
  play() { wx.createVideoContext('v', this).play() }, onRoll() { this.setData({ rolling: true }) }, onRest() { this.setData({ rolling: false }) },

  /** 存到相册：先下载，再写进去。以前拒绝过相册权限的，告诉他去哪里打开 */
  async bring() {
    const { t } = this.data; if (this.file && this.file.job === t.job) return this.file.path
    // 自己起名、带上 .mp4：有的安卓手机不认没有后缀的临时文件。每次都写同一个，不越攒越多
    const filePath = `${wx.env.USER_DATA_PATH}/film.mp4`, path = await new Promise((ok, no) => { const d = wx.downloadFile({ url: t.src, filePath, timeout: 300000, success: (r) => (r.statusCode === 200 ? ok(r.filePath || r.tempFilePath) : no(new Error('下载没有成功，请再试一次。'))), fail: () => no(new Error('网络不好，请再试一次。')) }); d.onProgressUpdate((p) => this.setData({ saving: `正在取 ${p.progress}%` })) })
    this.file = { job: t.job, path }; return path
  },
  async save() {
    if (this.data.saving) return ui.toast('正在取片子，稍等一下'); this.setData({ saving: '正在取', which: 'save' })
    // 存好以前按钮一直是忙的：连点几下不会存好几份
    try { const filePath = await this.bring(); this.setData({ saving: '正在存' }); await new Promise((ok, no) => wx.saveVideoToPhotosAlbum({ filePath, success: ok, fail: no })); this.setData({ saving: '' }); ui.toast('存到相册了', 0, 'ok') } catch (e) {
      this.setData({ saving: '' }); if (e instanceof Error) return ui.oops(e); if (/cancel/.test(e.errMsg || '')) return
      const s = await new Promise((ok) => wx.getSetting({ success: (r) => ok(r.authSetting), fail: () => ok({}) })); if (s['scope.writePhotosAlbum'] === false) { if (await ui.ask('还不能存到相册', '在设置里打开“添加到相册”，再点一次就行。', '去打开', '', { ic: 'i-image' })) wx.openSetting({}) } else ui.toast('没有存成功，请再试一次')
    }
  },
  /** 发给朋友要先把视频下到手机里；点一下的工夫下不完，下好了再请他点一次 */
  async send() {
    if (this.data.saving) return ui.toast('正在取片子，稍等一下'); const had = this.file && this.file.job === this.data.t.job; if (!had) this.setData({ saving: '正在取', which: 'send' })
    try { const videoPath = await this.bring(); this.setData({ saving: '' }); if (!had && !(await ui.ask('准备好了', '选一位朋友，把片子发过去。', '去选', '', { ic: 'i-share', pic: this.data.t.cover }))) return; wx.shareVideoMessage({ videoPath, fail: (x) => { if (!/cancel/.test(x.errMsg || '')) ui.toast('没有发出去，可以先存到手机再发') } }) } catch (e) { this.setData({ saving: '' }); ui.oops(e) }
  },
  /** 改一改：把眼前这一次填的拿回创作页。带着 k 的，停在要改的那一栏 */
  async edit(e) {
    let b; try { b = await app.boot() } catch (x) { return ui.oops(x) } const f = this.data.f, s = this.now, k = e && e.currentTarget.dataset.k, lose = draft.loses(b, s); if (lose && !(await ui.ask(`改《${f.title}》？`, `创作页上${lose}会换掉。`, '换掉', '留着', { pic: this.data.pic }))) return
    const d = draft.film(b, f.id, { ...s, model: this.data.t.model || s.model }), g = app.globalData; const odd = [!s.kind && '先选做什么视频', s.style && !d.style && '风格要重新选一种', d.secs !== s.secs && `时长先改成 ${d.secs} 秒`].filter(Boolean); if (k && s.kind) g.mark = k === 'pic' ? (s.people.length || s.goods ? 'people' : 'place') : k; else g.filled = odd.length ? `${odd.join('，')}。别的都还在。` : f.takes.some((t) => t.state === 'done') ? '原来那条留着，改好是新的一条' : '改好再拍'
    wx.switchTab({ url: '/pages/create/create' })
  },
  fresh() { app.globalData.choose = true; wx.switchTab({ url: '/pages/create/create' }) },
  async more() {
    if (this.data.going) return; let b; try { b = await app.boot() } catch (x) { return ui.oops(x) } const f = this.data.f, s = this.now; if (!s.kind) return this.edit(); const alive = take.turn(this); this.setData({ going: '正在算' })
    try { const id = await take(this, { ...draft.body(b, { ...s, film: f.id, title: '' /* 片名留着这部片子现在的 */, model: this.data.t.model || s.model }), tier: this.data.t.tier || '' /* 和上一次一样；积分不够的，票上给得出换成哪一档就够 */ }, null, alive); if (id && id !== this.id) return wx.redirectTo({ url: `/pages/film/film?id=${id}` }); /* 积分不够换了时长的，是另一条 */ if (id) { this.job = ''; wx.pageScrollTo({ scrollTop: 0, duration: 200 }); await this.pull() } } catch (e) { if (alive() || e.sure) ui.oops(e) }
    if (alive()) this.setData({ going: '' })
  },
  async stop() { if (!(await ui.ask('不拍了？', '还在排队的可以取消，积分全部退回。', '不拍了', '接着拍', { ic: 'i-alert' }))) return; try { const r = await api.post(`mini/films/${this.id}/stop`, { job: this.data.t.job }); ui.toast(r.stopped ? '取消了，积分已经退回' : '已经开拍了，停不下来。拍好了在“我的”里等你', 2600); this.pull() } catch (e) { ui.oops(e) } },
  async toss() { const n = this.data.f.takes.length; if (!(await ui.ask('删掉这条片子？', `${n > 1 ? `拍过的 ${n} 次会一起删掉。` : ''}${this.data.busy ? '正在拍的也会一起删掉，积分照常扣。' : ''}删掉以后找不回来，存到手机里的不受影响。`, '删掉', '留着', { tone: 'red', ic: 'i-trash', pic: this.data.pic }))) return; try { const keep = draft.all().filter(draft.own).map((x) => x.id), r = await api.post(`mini/films/${this.id}/drop`, { keep }); if (r.film) draft.set({ film: r.film }); /* 创作页上正用着的图留着 */ app.sync().catch(() => {}); wx.navigateBack({ fail: () => wx.switchTab({ url: '/pages/mine/mine' }) }) } catch (e) { ui.oops(e) } },
  wrong() { ui.go(`/pages/report/report?film=${this.id}`) },
  onShareAppMessage() { return ui.share({ title: '我写了个故事，拍成了短片，你也试试' }) }
})
