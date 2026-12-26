// 几个页面共用的工具：做完提醒、批量出图、单镜试拍、音色试听、音效配乐、预览、分享
import { G, h, get, post, api, save, flush, render, refresh, toast, modal, confirm, link, ib, banner, kv, chips, select, field, img, src, sec, find, uuid, waiting, pull, imageModels, icon, moved, when, nap, outdated, following, drawn, ASK, btn, upload, pickFile, ACCEPT, KEPT } from './core.js'
import { ambient } from './depth.js'
const D = () => G.p.doc
export const mins = (ms) => (ms < 90000 ? `${Math.max(5, Math.round(ms / 5000) * 5)} 秒` : `${Math.round(ms / 60000)} 分钟`)
let playing
export const hear = (url) => { playing?.pause(); playing = new Audio(url); return playing.play() }
/** 选完或关掉框，正在试听的那一段跟着停 */
const hush = () => playing?.pause()

/** 上次说不准扣没扣积分的，服务端先不做，来问人：到中转站核对过了还是要做，才带着 again 再来。go(again) 是真正去做的那一步；不做就返回 null */
export async function sure(go) { try { return await go(false) } catch (e) { if (e.code !== 'unsure' || e.status !== 409) throw e; return (await confirm('先核对积分', e.message, '核对过了，照样做', '先不做')) ? go(true) : null } }
/** 几样东西的名字连成一句，太多就只说前几个 */
const some = (l) => l.slice(0, 6).join('、') + (l.length > 6 ? ' 等' : '')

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
export function noteBusy(list) { for (const p of list) if (p.active) busy.set(p.id, p.title); if (busy.size && !timer) timer = setInterval(async () => { if (!G.me) return stop(); let l; try { l = await get(`/projects?only=${[...busy.keys()]}`) } catch (e) { if (!e.net) stop(); return } for (const [id, title] of busy) { const p = find(l, id); if (p?.active) continue; busy.delete(id); if (p) tell(id, title, '的任务结束了，可以来看结果。') } if (!busy.size) stop() }, 12000) }
function stop() { clearInterval(timer); timer = 0; busy.clear() }
export const began = (p = G.p) => p && noteBusy([{ id: p.id, title: p.doc.title, active: 1 }])
export const askNotice = () => window.Notification?.permission === 'default' && link('做好后通知我', async () => { const r = await Notification.requestPermission(); toast(r === 'granted' ? '好，做完会弹出系统通知。请别关掉这个网页。' : '浏览器没有允许通知。留在本站时，仍会在底部提示。'); render() })

// ---------- 批量出图 ----------
/** 盯着一批图：画好一张换上一张。离开页面也会在服务器上画完 */
export async function track(job) {
  if (following.has(job)) return; following.add(job)
  const t = h('span', {}, '正在画图…'), e = h('div', { role: 'status', class: 'long' }, h('i', { class: 'pulse' }), ' ', t, link('停下', async () => { const r = await post(`/jobs/${job}/cancel`); toast(r.kept ? `已经交给中转站的 ${r.kept} 张会画完，其余取消并退回点数。` : '已取消，点数已退回。') })); let n = 0
  try {
    for (;;) {
      let j = null; try { j = await get('/jobs/' + job) } catch (x) { if (!x.net) return }
      if (j) {
        const here = G.p?.id === j.project; if (here !== e.isConnected) here ? document.querySelector('#toast').append(e) : e.remove()
        t.textContent = `正在画图 ${j.done + j.failed}/${j.segments.length}${((w) => (w ? (/频繁/.test(w) ? '，中转站要歇一会儿，剩下的到时候接着画' : '，中转站那边满了，剩下的排着，空出来就画') : ''))(j.segments.find((s) => s.status === 'queued' && s.error)?.error) || (j.usual_ms ? `，平常一批约 ${mins(j.usual_ms)}` : '')}`
        if (j.done !== n && here) { n = j.done; await pull() }
        if (!j.active) { const more = j.segments.reduce((n, s) => n + (s.takes?.length || 0), 0), odd = j.segments.filter((s) => s.unsure), loose = j.segments.filter((s) => s.loose).length; if (here) toast((j.failed ? `画好 ${j.done} 张，${j.failed} 张没有画成，点数已退回。${odd.length ? `其中 ${odd.length} 张要先核对：${odd[0].error}` : j.segments.find((s) => s.error)?.error || ''}` : loose ? `画好 ${j.done} 张。` : `${j.done} 张都画好了。`) + (loose ? `${loose < j.done ? `其中 ${loose} 张` : ''}没有换上去：画的时候那${j.segments[0].target?.type === 'scene' ? '一场' : '一镜'}改过、换过或者确认过画面。图在“素材”里，换图时可以选它。` : '') + (more ? `这个模型一次出好几张，另外 ${more} 张放在“素材”里，换图时可以挑。` : ''), !!j.failed); return }
      }
      await nap(3000)
    }
  } finally { e.remove(); following.delete(job) }
}
/** 重新打开影片时，接着盯没画完的那一批 */
export async function resume(id) { const l = await get(`/projects/${id}/jobs`).catch(() => []); if (l.some((j) => j.active) && G.p?.id === id) began(); for (const j of l) if (j.active && j.kind === 'image') j.segments.length > 1 ? track(j.id) : late(j) }
/** 单张的，要它的那个页面已经关了（刷新过，或者换了设备）：画好了说一声，去哪儿用它也说清楚 */
async function late(j) {
  if (following.has(j.id)) return; const g = await drawn(j.id).catch(() => null); if (!g) return
  const here = G.p?.id === j.project, to = `#/p/${j.project}/${{ still: 'shots', look: 'people', scene: 'place', style: 'style' }[g.target?.type] || 'shots'}`
  if (g.status !== 'done') return toast(`上次要的那张图没有画成：${g.error || '点数已退回。'}`, true)
  if (here) await pull(); toast('上次要的那张图画好了，放在“素材”里，换图的时候可以选它。', false, location.hash === to ? null : ['去看看', () => { location.hash = to }])
}
/** groups：[说法, 目标列表]，多于一组时让用户选画哪些 */
export async function drawBatch(title, groups, hint) {
  await flush(); const p = G.p; groups = groups.filter((g) => g[1].length); const models = groups.length && (await imageModels()); if (!models) return
  const s = { k: 0, model: models[0].id, note: '', plain: false }
  // 上次说不准扣没扣积分的，服务端先留在外面（held）；整批都是这样就不报价，先问人
  const price = async (again) => { try { return await post('/quotes', { kind: 'image', project_id: p.id, targets: groups[s.k][1], model: s.model, prompt: s.note, no_refs: s.plain, again }) } catch (e) { if (e.code !== 'unsure') throw e; return (await confirm('先核对积分', e.message, '核对过了，照样画', '先不画')) ? price(true) : false } }
  let q = await modal(title, h('div', {}, groups.length > 1 ? [h('h3', {}, '画哪些'), chips(groups.map((g, i) => [i, g[0]]), 0, function pick(v) { s.k = v; for (const [i, c] of [...document.querySelectorAll('dialog [role=radiogroup] .chip')].entries()) { c.classList.toggle('on', i === v); c.setAttribute('aria-checked', String(i === v)) } })] : h('p', {}, groups[0][0]), field('每一张都要注意的（可不填）', '', (v) => (s.note = v), { area: 1, rows: 2, ph: '例如：画面偏冷，人物不看镜头' }), h('label', { class: 'f' }, '生图模型'), select(models.map((m) => [m.id, m.name]), s.model, (v) => (s.model = v), '', '生图模型'), h('label', { class: 'chk' }, h('input', { type: 'checkbox', onchange: (e) => (s.plain = e.target.checked) }), h('span', {}, '只用文字生成（不发送参考图）')), hint && h('p', { class: 'dim small' }, hint)), [['取消', null], ['查看费用', () => price(false), 'p']])
  for (;;) {
    if (!q) return
    const out = q.held || [], rid = uuid(), j = await modal(`确认画这 ${q.count} 张`, (close) => h('div', {}, out.length > 0 && banner(`另外 ${out.length} 张上次说不准扣没扣积分，这次先不画：${some(out.map((x) => x.title))}。${ASK()}。`, true, link('核对过了，一起画', () => close('all'))), kv('模型', q.model), G.me.admin && kv('中转站另收', q.provider), kv('消耗点数', `${q.points} 点（余 ${q.balance} 点）`, 'gold'), q.usual_ms && kv('平常一批要等', mins(q.usual_ms)), h('p', { class: 'dim small' }, '画好一张换上一张，画的时候可以继续做别的。没画成的会退回点数。')), [['取消', null], ['确认生成', () => post('/jobs', { quote_id: q.id, request_id: rid, confirmed: true }).catch(outdated), 'p']])
    if (j === 'all' || j?.outdated) { if (G.p?.id !== p.id) return; q = await price(j === 'all'); continue }
    if (j) { if (j.skipped) toast(`有 ${j.skipped} 张正在画，或者画面已经换过、确认过了，这次没有重复下单。`); began(p); track(j.id) }
    return
  }
}

// ---------- 单镜试拍 ----------
/** 模型一次带不下的参考图、还没有图的首帧：下单前说清楚 */
export const leftOut = (q) => { const l = [...new Set(q.segments.flatMap((s) => s.left || []))]; return l.length > 0 && banner(h('span', {}, h('b', {}, `有 ${l.length} 张参考图这次没带上：`), `${l.join('；')}。`, l.some((x) => /^首帧/.test(x)) ? '先画好那一镜的分镜图，开头才接得上。' : '超过了这个模型一次能收的张数，这几样只按文字来拍。想都带上，可以分段生成，或换一个能多收几张的模型。')) }
/** 同一镜用几个模型各拍一次，比完再决定整片用哪个 */
export async function trial(models, tier) {
  const d = D(), s = { shot: d.shots.find((x) => x.still)?.id || d.shots[0].id, on: models.filter((m) => m.usable && m.id !== 'preview').slice(0, 2).map((m) => m.id) }, list = models.filter((m) => m.usable && m.id !== 'preview')
  if (!list.length) return modal('还没有能试拍的模型', h('p', {}, '接入中转站并选用视频模型之后，这里可以拿一镜比较效果。'))
  const box = h('div'), draw = () => box.replaceChildren(h('label', { class: 'f' }, '拿哪一镜试'), select(d.shots.map((x, i) => [x.id, `第 ${i + 1} 镜　${x.title}　${sec(x.end_ms - x.start_ms)} 秒`]), s.shot, (v) => (s.shot = v), '', '试拍的镜头'), h('h3', {}, `用哪些模型　最多 3 个`), chips(list.map((m) => [m.id, m.name]), s.on, (v) => { if (v.length > 3) return toast('一次最多比较 3 个模型。'); s.on = v; draw() }, true), h('p', { class: 'dim small', style: 'margin-top:14px' }, '每个模型只拍这一镜，费用按这一镜的时长算。试拍的片段留在本片素材里，不会进粗剪。')); draw()
  const qs = await modal('先拿一镜比一比', box, [['取消', null], ['查看费用', async () => { if (!s.on.length) { toast('至少选一个模型。', true); return false } await flush(); return Promise.all(s.on.map((id) => { const m = find(models, id); return post('/quotes', { project_id: G.p.id, model: id, tier: m.tiers.includes(tier) ? tier : m.tier || m.tiers[0], only: s.shot, no_refs: !!G.ui.plain }) })) }, 'p']])
  if (!qs) return
  const p = G.p, ids = qs.map(uuid), sum = qs.reduce((n, q) => n + q.points, 0), dup = [], old = []
  // 有一个模型正拍着一模一样的，或者报价以后情况变了，不耽误别的
  const sent = new Set(), order = async () => { dup.length = old.length = 0; for (const [i, q] of qs.entries()) try { await post('/jobs', { quote_id: q.id, request_id: ids[i], confirmed: true }); sent.add(q.model) } catch (e) { if (e.code === 'same') dup.push(q.model); else if (['quote_expired', 'quote_stale'].includes(e.code)) old.push(`${q.model}：${e.message}`); else throw e } }
  if (await modal('确认试拍', h('div', {}, qs.map((q) => [q.unsure && banner(`${q.model}上一次：${q.unsure}`, true), kv(q.model, `${sec(q.ms)} 秒　${q.tier}　${q.points} 点　${q.provider}`), leftOut(q)]), kv('合计', `${sum} 点（余 ${qs[0].balance} 点）`, 'gold')), [['取消', null], ['确认试拍', order, 'p']])) { const said = `${dup.length + old.length < qs.length ? '已提交，拍好后会排在模型下面。' : ''}${dup.length ? `${dup.join('、')}正在拍一模一样的，没有重复下单。` : ''}`; if (said) { began(p); toast(said) } for (const x of old) toast(x, true); refresh() }
  // 有的下成了、后面的报了错，人点了取消：下成的照样在拍，说一声
  else if (sent.size) { began(p); toast(`${[...sent].join('、')}已经提交，拍好后会排在模型下面。`); refresh() }
}
/** 试拍的片子：别的模型还在拍时，这一页隔几秒重画一次。已经拍好的接着用原来那个播放器，正在看的不会断、不会回到开头 */
const tried = new Map()
/** 模型页下面的试拍结果，同一镜的排在一起。重新排过分镜，编号一样也不是同一镜：按当时拍的是哪一镜分开 */
export function trials(jobs, models) {
  const l = jobs.filter((j) => j.kind === 'trial'); if (!l.length) { tried.clear(); return null } const used = new Set()
  const player = (a) => { used.add(a); if (!tried.has(a)) tried.set(a, h('video', { src: `${src(a)}#t=0.1`, controls: true, playsinline: true, preload: 'metadata', loop: true })); return tried.get(a) }, tidy = (x) => { for (const k of [...tried.keys()]) if (!used.has(k)) tried.delete(k); return x }
  const name = (j) => (j.segments[0]?.title || '').replace(/^试拍 /, ''), which = (j) => `${j.spec.trial}|${name(j)}`
  return tidy(h('div', { class: 'trials' }, [...new Set(l.map(which))].slice(0, 3).map((id) => { const t = id.slice(id.indexOf('|') + 1), i = D().shots.findIndex((s) => `${s.id}|${s.title}` === id), seen = new Set(); return h('section', {}, h('h3', {}, i < 0 ? `试拍　${t}（这一镜后来改过或删了）` : `试拍　第 ${i + 1} 镜 ${t}`), h('div', { class: 'g3' }, l.filter((j) => which(j) === id && !seen.has(j.model) && seen.add(j.model)).map((j) => { const s = j.segments[0], m = find(models, j.model_id); return h('div', { class: 'try' }, s.asset ? player(s.asset) : h('div', { class: 'loading' }, s.status === 'failed' ? s.error || '没有拍成，点数已退回' : [h('i', { class: 'pulse' }), j.usual_ms ? `正在拍，平常约 ${mins(j.usual_ms)}` : '正在拍…']), h('div', { class: 'flex' }, h('b', {}, j.model), h('span', { class: 'right' }, m?.usable && (D().model === m.id ? h('span', { class: 'dim small' }, '整片用它') : link('整片用它', () => { save({ model: m.id }); render() }))))) }))) })))
}

// ---------- 音色 ----------
/** 音色表取一次就够；没取到的不记下来，下次再取。lost 是没取到的原因 */
export const voiceList = async () => { if (!G.voices) try { G.voices = await get('/voices') } catch (e) { return { voices: [], lost: e.message } } return G.voices }
/** 选音色：每一行都能先听。返回音色编号；选“不指定”返回空字；取消返回 null */
export function pickVoice(voices, cur = '', none = '') {
  let q = ''
  return modal('选一个音色', (close) => { const box = h('div', { class: 'voices' }), draw = () => box.replaceChildren(...[none && !q && [none, ''], ...voices.filter((v) => !q || `${v.name}${v.hint || ''}`.toLowerCase().includes(q)).map((v) => [v.name, v.id, v.hint])].filter(Boolean).map(([n, id, hint]) => h('div', { class: 'flex nw' }, h('button', { type: 'button', class: 'row' + (id === cur ? ' on' : ''), onclick: () => close(id) }, h('i', { class: 'dot', 'aria-hidden': 'true' }), h('span', {}, n, hint && h('span', { class: 'dim small', style: 'display:block' }, hint))), id && ib('play', `试听 ${n}`, async () => { const v = await sure((again) => waiting('正在取试听…', post('/voices/sample', { voice: id, again }))); if (v) await hear(v.url) })))); draw(); return h('div', {}, voices.length > 8 && h('input', { type: 'search', placeholder: '搜索音色', 'aria-label': '搜索音色', oninput: (e) => { q = e.target.value.trim().toLowerCase(); draw() } }), box, h('p', { class: 'dim small' }, '每个音色第一次试听会用掉少量中转站积分，之后直接播放存下的那一段。')) }, [['取消', null]]).finally(hush)
}

// ---------- 音效和配乐 ----------
export const NOAUDIO = '中转站还没有能生成音效和配乐的模型，可以先上传音频文件。'
/** 用一句话生成声音，返回素材编号 */
export async function makeSound(kind, text = '', seconds = 5) {
  const s = { text, seconds }, music = kind === 'music'
  const v = await modal(music ? '生成配乐' : '生成音效', h('div', {}, field(music ? '想要什么感觉的音乐' : '想听到什么声音', s.text, (x) => (s.text = x), { area: 1, rows: 3, ph: music ? '钢琴和弦乐，前面克制，结尾慢慢打开' : '雨点打在铁皮雨棚上，远处一声船笛' }), field('大约几秒', s.seconds, (x) => (s.seconds = +x), { type: 'number' }), h('p', { class: 'dim small' }, '消耗 1 点，没有做成会退回。中转站按它的价格另扣积分。')), [['取消', null], ['生成', () => { if (!s.text.trim()) { toast('先写一句想要什么声音。', true); return false } return true }, 'p']])
  if (!v) return null; await flush(); const p = G.p, t = music ? '正在生成配乐，一般要一两分钟…' : '正在生成音效…'
  const r = await sure((again) => waiting(t, post(`/projects/${p.id}/sound`, { kind, text: s.text.trim(), seconds: Math.round(s.seconds) || seconds, confirmed: true, again }))).catch((e) => { if (e.net) e.message = STILL; throw e })
  return !r || moved(p, `的${music ? '配乐' : '音效'}做好了`) ? null : r.id
}
/** 等声音的时候断了：服务端那边照样做到底，做好的在素材里，不用再花一份钱 */
export const STILL = '没有等到结果，多半还在做。做好了会出现在本片素材里，过一会儿点“从素材里选”，不用重做。'
/** 从本片素材里挑一段声音：做得久的、换下来的、断网那会儿做好的都在。up：也可以在这里上传一段新的。返回选中的素材 */
export async function pickSound(title, up) {
  await flush(); const p = G.p, l = (await get(`/projects/${p.id}/assets`)).filter((a) => a.kind === 'audio'); if (G.p !== p) return null; if (!l.length && !up) { toast('本片素材里还没有声音，先上传或者生成一段。'); return null }
  return modal(title, (close) => h('div', {}, up && btn('上传文件', async () => { const v = await upload('audio', await pickFile(ACCEPT.audio)); if (v && !close(v)) toast(KEPT) }), up && l.length > 0 && h('h3', {}, '本片素材'), l.length > 0 && h('div', { class: 'voices' }, l.map((a) => h('div', { class: 'flex nw' }, h('button', { type: 'button', class: 'row', onclick: () => close(a) }, h('i', { class: 'dot', 'aria-hidden': 'true' }), h('span', {}, a.name, h('span', { class: 'dim small', style: 'display:block' }, `${sec(a.meta.ms || 0)} 秒　${when(a.at)}`))), ib('play', `听一下 ${a.name}`, () => hear(src(a.id))))))), [['取消', null]]).finally(hush)
}

// ---------- 预览 ----------
/** 连着放一遍：画面、配音、配乐、音效和字幕都在。合成效果以导出为准 */
export function preview(dv, from = 0) {
  const d = D(), tl = d.timeline, at = dv.clips_at, a = d.audio, dub = a.source === 'dub', lines = new Map(d.lines.map((l) => [l.id, l])); let k = from, live = true
  const [aw, ah] = d.aspect.split(':').map(Number), w = h('video', { controls: true, playsinline: true, autoplay: true }), cap = h('p', { class: a.sub_pos === 'top' ? 'top' : '', hidden: true }), lb = h('p', { class: 'dim' })
  const au = (id, vol, loop) => { const x = new Audio(src(id)); x.preload = 'auto'; x.volume = Math.min(1, Math.max(0, vol)); x.loop = !!loop; return x }
  const spots = [...(dub ? dv.subs.filter((s) => lines.get(s.line_id)?.audio).map((s) => ({ t: s.start_ms, x: au(lines.get(s.line_id).audio, 1), talk: 1 })) : []), ...fxAt(d, dv).filter((f) => f.at >= 0).map((f) => ({ t: f.at, x: au(f.asset, f.volume / 100) }))], music = a.music && au(a.music, a.music_volume / 100, true)
  const all = [...spots.map((s) => s.x), music].filter(Boolean), open = () => { while (k < tl.length && !tl[k].asset) k++; if (k >= tl.length) { w.pause(); return } lb.textContent = `第 ${k + 1} 段　${tl[k].title}`; w.classList.toggle('fill', !!tl[k].fill); w.src = src(tl[k].asset); w.onloadedmetadata = () => { w.currentTime = tl[k].in_ms / 1000; w.play().catch(() => {}) } }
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
  return modal('预览', h('div', {}, h('div', { class: `media sub-view run${d.aspect === '9:16' ? ' tall' : ''}`, style: `--ar:${(aw / ah || 16 / 9).toFixed(4)}` }, w, cap), lb, h('p', { class: 'dim small' }, '叠化、声音先入和音量平衡以导出的成片为准。')), [['关闭', null]], true).then(() => { live = false; w.pause(); all.forEach((x) => x.pause()) })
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
