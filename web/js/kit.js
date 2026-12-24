// 几个页面共用的工具：做完提醒、批量出图、单镜试拍、音色试听、音效配乐、预览、分享
import { G, h, get, post, api, save, flush, take, render, toast, modal, confirm, btn, link, ib, banner, kv, chips, select, field, img, src, sec, find, uuid, waiting, pull, imageModels, icon } from './core.js'
import { ambient } from './depth.js'
const D = () => G.p.doc
const nap = (ms) => new Promise((r) => setTimeout(r, ms))
export const mins = (ms) => (ms < 90000 ? `${Math.max(5, Math.round(ms / 5000) * 5)} 秒` : `${Math.round(ms / 60000)} 分钟`)
let playing
export const hear = (url) => { playing?.pause(); playing = new Audio(url); return playing.play() }

// ---------- 大银幕 ----------
let held = null
/** 大银幕：画面带着自己的光，脚下一层倒影（样式见 app.css 的 .screen）。key 没变时接着用原来那一块：页面重画，视频不会从头放，光也不会闪一下 */
export function screen(key, make, cls = '', style = '') {
  const k = `${key}|${cls}|${style}`; if (held?.k === k) { held.el.querySelector('.reel')?.wake?.(); return held.el }
  const el = ambient(h('div', { class: `screen ${cls}`.trim(), 'data-depth': '', style }, h('canvas', { class: 'glow', 'aria-hidden': 'true' }), make(), h('canvas', { class: 'floor', 'aria-hidden': 'true' })))
  held = { k, el }; return el
}

/** 等片子的时候，把分镜图当预告轮着放：每张慢慢推近，隔几秒叠化到下一张，银幕的光跟着换。放在 screen 里用 */
export function reel(shots) {
  const pics = shots.map((s, i) => h('img', { src: src(s.still), alt: i ? '' : '分镜图', class: i ? '' : 'on' })), tag = h('span', { class: 'tag' }), box = h('div', { class: 'media reel' }, pics, tag)
  let i = 0, t = 0, away = 0
  const n2 = (n) => String(n).padStart(2, '0'), name = () => { tag.textContent = `正在生成，先看分镜　${n2(i + 1)} / ${n2(pics.length)}　${shots[i].title || ''}`.trim() }
  const next = () => {
    // 离开页面一阵子就停，回来时 screen 会再叫醒
    if (!box.isConnected) { if (++away > 12) { clearInterval(t); t = 0 } return } away = 0
    pics[i].classList.remove('on'); i = (i + 1) % pics.length; pics[i].classList.add('on'); name(); box.closest('.screen')?.light?.(pics[i], true)
  }
  box.wake = () => { if (!t && pics.length > 1 && !matchMedia('(prefers-reduced-motion:reduce)').matches) t = setInterval(next, 4600) }
  name(); box.wake(); return box
}

// ---------- 做完提醒 ----------
/** 人在别的窗口时用系统通知；在本站别的页面时用底部提示 */
const tell = (id, title, t) => { const go = () => { location.hash = `#/p/${id}/progress` }; if (document.hidden && window.Notification?.permission === 'granted') { const n = new Notification(`《${title}》`, { body: t, icon: '/icon.png', tag: id }); n.onclick = () => { focus(); go(); n.close() } } if (G.p?.id !== id) toast(`《${title}》${t}`, false, ['去看看', go]) }
const busy = new Map(); let timer = 0
/** 记住哪些影片有任务在跑，跑完提醒一次 */
export function noteBusy(list) { for (const p of list) if (p.active) busy.set(p.id, p.title); if (busy.size && !timer) timer = setInterval(async () => { if (!G.me) return stop(); let l; try { l = await get('/projects') } catch (e) { if (!e.net) stop(); return } for (const [id, title] of busy) { const p = find(l, id); if (p?.active) continue; busy.delete(id); if (p) tell(id, title, '的任务结束了，可以来看结果。') } if (!busy.size) stop() }, 12000) }
function stop() { clearInterval(timer); timer = 0; busy.clear() }
export const began = () => G.p && noteBusy([{ id: G.p.id, title: D().title, active: 1 }])
export const askNotice = () => window.Notification?.permission === 'default' && link('做好后通知我', async () => { const r = await Notification.requestPermission(); toast(r === 'granted' ? '好，做完会弹出系统通知。请别关掉这个网页。' : '浏览器没有允许通知。留在本站时，仍会在底部提示。'); render() })

// ---------- 批量出图 ----------
const following = new Set()
/** 盯着一批图：画好一张换上一张。离开页面也会在服务器上画完 */
export async function track(job) {
  if (following.has(job)) return; following.add(job)
  const t = h('span', {}, '正在画图…'), e = h('div', { role: 'status', class: 'long' }, h('i', { class: 'pulse' }), ' ', t, link('停下', async () => { const r = await post(`/jobs/${job}/cancel`); toast(r.kept ? `已经交给中转站的 ${r.kept} 张会画完，其余取消并退回点数。` : '已取消，点数已退回。') })); let n = 0
  try {
    for (;;) {
      let j = null; try { j = await get('/jobs/' + job) } catch (x) { if (!x.net) return }
      if (j) {
        const here = G.p?.id === j.project; if (here !== e.isConnected) here ? document.querySelector('#toast').append(e) : e.remove()
        t.textContent = `正在画图 ${j.done + j.failed}/${j.segments.length}${j.usual_ms ? `，平常一批约 ${mins(j.usual_ms)}` : ''}`
        if (j.done !== n && here) { n = j.done; await pull() }
        if (!j.active) { if (here) toast(j.failed ? `画好 ${j.done} 张，${j.failed} 张没有画成，点数已退回。${j.segments.find((s) => s.error)?.error || ''}` : `${j.done} 张都画好了。`, !!j.failed); return }
      }
      await nap(3000)
    }
  } finally { e.remove(); following.delete(job) }
}
/** 重新打开影片时，接着盯没画完的那一批 */
export async function resume(id) { const l = await get(`/projects/${id}/jobs`).catch(() => []); if (l.some((j) => j.active) && G.p?.id === id) began(); for (const j of l) if (j.active && j.kind === 'image' && j.segments.length > 1) track(j.id) }
/** groups：[说法, 目标列表]，多于一组时让用户选画哪些 */
export async function drawBatch(title, groups, hint) {
  await flush(); groups = groups.filter((g) => g[1].length); const models = groups.length && (await imageModels()); if (!models) return
  const s = { k: 0, model: models[0].id, note: '', plain: false }
  const q = await modal(title, h('div', {}, groups.length > 1 ? [h('h3', {}, '画哪些'), chips(groups.map((g, i) => [i, g[0]]), 0, function pick(v) { s.k = v; for (const [i, c] of [...document.querySelectorAll('dialog [role=radiogroup] .chip')].entries()) { c.classList.toggle('on', i === v); c.setAttribute('aria-checked', String(i === v)) } })] : h('p', {}, groups[0][0]), field('每一张都要注意的（可不填）', '', (v) => (s.note = v), { area: 1, rows: 2, ph: '例如：画面偏冷，人物不看镜头' }), h('label', { class: 'f' }, '生图模型'), select(models.map((m) => [m.id, m.name]), s.model, (v) => (s.model = v), '', '生图模型'), h('label', { class: 'chk' }, h('input', { type: 'checkbox', onchange: (e) => (s.plain = e.target.checked) }), h('span', {}, '只用文字生成（不发送参考图）')), hint && h('p', { class: 'dim small' }, hint)), [['取消', null], ['查看费用', () => post('/quotes', { kind: 'image', project_id: G.p.id, targets: groups[s.k][1], model: s.model, prompt: s.note, no_refs: s.plain }), 'p']])
  if (!q) return
  const rid = uuid(), j = await modal(`确认画这 ${q.count} 张`, h('div', {}, kv('模型', q.model), kv('费用', q.provider), kv('消耗点数', `${q.points} 点（余 ${q.balance} 点）`, 'gold'), q.usual_ms && kv('平常一批要等', mins(q.usual_ms)), h('p', { class: 'dim small' }, '画好一张换上一张，画的时候可以继续做别的。没画成的会退回点数。')), [['取消', null], ['确认生成', () => post('/jobs', { quote_id: q.id, request_id: rid, confirmed: true }), 'p']])
  if (j) { began(); track(j.id) }
}

// ---------- 单镜试拍 ----------
/** 同一镜用几个模型各拍一次，比完再决定整片用哪个 */
export async function trial(models, tier) {
  const d = D(), s = { shot: d.shots.find((x) => x.still)?.id || d.shots[0].id, on: models.filter((m) => m.usable && m.id !== 'preview').slice(0, 2).map((m) => m.id) }, list = models.filter((m) => m.usable && m.id !== 'preview')
  if (!list.length) return modal('还没有能试拍的模型', h('p', {}, '接入中转站并选用视频模型之后，这里可以拿一镜比较效果。'))
  const box = h('div'), draw = () => box.replaceChildren(h('label', { class: 'f' }, '拿哪一镜试'), select(d.shots.map((x, i) => [x.id, `第 ${i + 1} 镜　${x.title}　${sec(x.end_ms - x.start_ms)} 秒`]), s.shot, (v) => (s.shot = v), '', '试拍的镜头'), h('h3', {}, `用哪些模型　最多 3 个`), chips(list.map((m) => [m.id, m.name]), s.on, (v) => { if (v.length > 3) return toast('一次最多比较 3 个模型。'); s.on = v; draw() }, true), h('p', { class: 'dim small', style: 'margin-top:14px' }, '每个模型只拍这一镜，费用按这一镜的时长算。试拍的片段留在本片素材里，不会进粗剪。')); draw()
  const qs = await modal('先拿一镜比一比', box, [['取消', null], ['查看费用', async () => { if (!s.on.length) { toast('至少选一个模型。', true); return false } await flush(); return Promise.all(s.on.map((id) => { const m = find(models, id); return post('/quotes', { project_id: G.p.id, model: id, tier: m.tiers.includes(tier) ? tier : m.tiers[0], only: s.shot, no_refs: !!G.ui.plain }) })) }, 'p']])
  if (!qs) return
  const ids = qs.map(uuid), sum = qs.reduce((n, q) => n + q.points, 0)
  if (await modal('确认试拍', h('div', {}, qs.map((q) => kv(q.model, `${sec(q.ms)} 秒　${q.tier}　${q.points} 点　${q.provider}`)), kv('合计', `${sum} 点（余 ${qs[0].balance} 点）`, 'gold')), [['取消', null], ['确认试拍', async () => { for (const [i, q] of qs.entries()) await post('/jobs', { quote_id: q.id, request_id: ids[i], confirmed: true }) }, 'p']])) { began(); toast('已提交，拍好后会排在模型下面。'); render() }
}
/** 模型页下面的试拍结果，同一镜的排在一起 */
export function trials(jobs, models) {
  const l = jobs.filter((j) => j.kind === 'trial'); if (!l.length) return null
  return h('div', { class: 'trials' }, [...new Set(l.map((j) => j.spec.trial))].slice(0, 3).map((id) => { const i = D().shots.findIndex((s) => s.id === id), seen = new Set(); return h('section', {}, h('h3', {}, i < 0 ? '试拍（这一镜已经删掉）' : `试拍　第 ${i + 1} 镜 ${D().shots[i].title}`), h('div', { class: 'g3' }, l.filter((j) => j.spec.trial === id && !seen.has(j.model) && seen.add(j.model)).map((j) => { const s = j.segments[0], m = find(models, j.model_id); return h('div', { class: 'try' }, s.asset ? h('video', { src: `${src(s.asset)}#t=0.1`, controls: true, playsinline: true, preload: 'metadata', loop: true }) : h('div', { class: 'loading' }, s.status === 'failed' ? s.error || '没有拍成，点数已退回' : [h('i', { class: 'pulse' }), j.usual_ms ? `正在拍，平常约 ${mins(j.usual_ms)}` : '正在拍…']), h('div', { class: 'flex' }, h('b', {}, j.model), h('span', { class: 'right' }, m?.usable && (D().model === m.id ? h('span', { class: 'dim small' }, '整片用它') : link('整片用它', () => { save({ model: m.id }); render() }))))) }))) }))
}

// ---------- 音色 ----------
/** 选音色：每一行都能先听。返回音色编号；选“不指定”返回空字；取消返回 null */
export function pickVoice(voices, cur = '', none = '') {
  let q = ''
  return modal('选一个音色', (close) => { const box = h('div', { class: 'voices' }), draw = () => box.replaceChildren(...[none && !q && [none, ''], ...voices.filter((v) => !q || v.name.toLowerCase().includes(q)).map((v) => [v.name, v.id])].filter(Boolean).map(([n, id]) => h('div', { class: 'flex nw' }, h('button', { type: 'button', class: 'row' + (id === cur ? ' on' : ''), onclick: () => close(id) }, h('i', { class: 'dot', 'aria-hidden': 'true' }), h('span', {}, n)), id && ib('play', `试听 ${n}`, async () => { const v = await waiting('正在取试听…', post('/voices/sample', { voice: id })); await hear(v.url) })))); draw(); return h('div', {}, voices.length > 8 && h('input', { type: 'search', placeholder: '搜索音色', 'aria-label': '搜索音色', oninput: (e) => { q = e.target.value.trim().toLowerCase(); draw() } }), box, h('p', { class: 'dim small' }, '每个音色第一次试听会用掉少量中转站积分，之后直接播放存下的那一段。')) }, [['取消', null]])
}

// ---------- 音效和配乐 ----------
export const NOAUDIO = '中转站还没有能生成音效和配乐的模型，可以先上传音频文件。'
/** 用一句话生成声音，返回素材编号 */
export async function makeSound(kind, text = '', seconds = 5) {
  const s = { text, seconds }, music = kind === 'music'
  const v = await modal(music ? '生成配乐' : '生成音效', h('div', {}, field(music ? '想要什么感觉的音乐' : '想听到什么声音', s.text, (x) => (s.text = x), { area: 1, rows: 3, ph: music ? '钢琴和弦乐，前面克制，结尾慢慢打开' : '雨点打在铁皮雨棚上，远处一声船笛' }), field('大约几秒', s.seconds, (x) => (s.seconds = +x), { type: 'number' }), h('p', { class: 'dim small' }, '消耗 1 点，没有做成会退回。中转站按它的价格另扣积分。')), [['取消', null], ['生成', () => { if (!s.text.trim()) { toast('先写一句想要什么声音。', true); return false } return true }, 'p']])
  if (!v) return null; await flush()
  return (await waiting(music ? '正在生成配乐，一般要一两分钟…' : '正在生成音效…', post(`/projects/${G.p.id}/sound`, { kind, text: s.text.trim(), seconds: Math.round(s.seconds) || seconds, confirmed: true }))).id
}

// ---------- 预览 ----------
/** 连着放一遍：画面、配音、配乐、音效和字幕都在。合成效果以导出为准 */
export function preview(dv, from = 0) {
  const d = D(), tl = d.timeline, at = dv.clips_at, a = d.audio, dub = a.source === 'dub', lines = new Map(d.lines.map((l) => [l.id, l])); let k = from, live = true
  const w = h('video', { controls: true, playsinline: true, autoplay: true }), cap = h('p', { class: a.sub_pos === 'top' ? 'top' : '', hidden: true }), lb = h('p', { class: 'dim' })
  const au = (id, vol, loop) => { const x = new Audio(src(id)); x.preload = 'auto'; x.volume = Math.min(1, Math.max(0, vol)); x.loop = !!loop; return x }
  const spots = [...(dub ? dv.subs.filter((s) => lines.get(s.line_id)?.audio).map((s) => ({ t: s.start_ms, x: au(lines.get(s.line_id).audio, 1), talk: 1 })) : []), ...fxAt(d, dv).filter((f) => f.at >= 0).map((f) => ({ t: f.at, x: au(f.asset, f.volume / 100) }))], music = a.music && au(a.music, a.music_volume / 100, true)
  const all = [...spots.map((s) => s.x), music].filter(Boolean), open = () => { while (k < tl.length && !tl[k].asset) k++; if (k >= tl.length) { w.pause(); return } lb.textContent = `第 ${k + 1} 段　${tl[k].title}`; w.src = src(tl[k].asset); w.onloadedmetadata = () => { w.currentTime = tl[k].in_ms / 1000; w.play().catch(() => {}) } }
  const step = () => { if (k < tl.length - 1) { k++; open() } else w.pause() }; w.onended = step
  const tick = () => {
    if (!live) return; requestAnimationFrame(tick); const c = tl[k]; if (!c || w.readyState < 1 || w.seeking) return
    const t = at[k] + w.currentTime * 1000 - c.in_ms, go = !w.paused && !w.ended; let talk = false
    for (const s of spots) { const len = (s.x.duration || 0) * 1000, on = t >= s.t && (!len || t < s.t + len - 40); if (on && s.talk) talk = true; if (on && go) { if (s.x.paused) { s.x.currentTime = Math.max(0, (t - s.t) / 1000); s.x.play().catch(() => {}) } } else if (!s.x.paused) s.x.pause() }
    const now = dv.subs.find((s) => s.start_ms <= t && t < s.end_ms); cap.hidden = !now; if (now && cap.textContent !== now.text) cap.textContent = now.text
    w.volume = dub && (talk || !a.keep_fx) ? 0 : 1
    if (music) { music.volume = Math.min(1, (a.music_volume / 100) * (a.duck && (talk || (!dub && now)) ? 0.35 : 1)); if (go && music.paused) music.play().catch(() => {}); else if (!go && !music.paused) music.pause() }
    if (w.currentTime * 1000 >= c.out_ms - 30 && go) step()
  }
  open(); requestAnimationFrame(tick)
  return modal('预览', h('div', {}, h('div', { class: 'media sub-view run' }, w, cap), lb, h('p', { class: 'dim small' }, '叠化、声音先入和音量平衡以导出的成片为准。')), [['关闭', null]], true).then(() => { live = false; w.pause(); all.forEach((x) => x.pause()) })
}
/** 音效落在成片的第几毫秒；所在的画面剪掉了就是 -1 */
export const fxAt = (d, dv) => (d.audio.fx || []).map((f) => { const s = find(d.shots, f.shot_id), t = s ? Math.min(s.start_ms + f.at_ms, s.end_ms - 1) : -1, i = s ? d.timeline.findIndex((c) => t - c.start_ms >= c.in_ms && t - c.start_ms < c.out_ms) : -1; return { ...f, at: i < 0 ? -1 : dv.clips_at[i] + t - d.timeline[i].start_ms - d.timeline[i].in_ms } })

// ---------- 分享 ----------
export async function share(e, copy) {
  const path = e.share || (await post(`/exports/${e.id}/share`)).path, url = location.origin + path
  const r = await modal('分享这部成片', h('div', {}, h('p', {}, '拿到链接的人不用登录就能看，只能看到片名和成片。'), h('input', { type: 'text', readonly: true, value: url, 'aria-label': '分享链接', onfocus: (x) => x.target.select() })), [['关闭', null], ['停止分享', 'off', 'bad'], ['复制链接', 'copy', 'p']])
  if (r === 'copy') await copy(url)
  if (r === 'off') { await api('DELETE', `/exports/${e.id}/share`); toast('链接已经失效。') }
  render()
}
