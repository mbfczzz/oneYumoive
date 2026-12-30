// 几个页面共用的工具：做完提醒、批量出图、单镜试拍、音色试听、音效配乐、预览、分享
import { shotPick, picOf, wave } from './deck.js'
import { heap, tix, rest, small2, egs, still, forks, keepit, ava, hd, GEL } from './art.js'
import { hit } from './gel.js'
import { lensField, lensSome } from './lens.js'
import { qr } from './qr.js'
import { G, h, get, post, api, save, flush, render, refresh, toast, modal, confirm, link, ib, act, banner, kv, chips, select, field, img, src, sec, find, uuid, waiting, pull, imageModels, icon, moved, when, nap, outdated, following, drawn, ASK, ODD, btn, upload, pickFile, ACCEPT, KEPT, tierName, requote, forPage } from './core.js'
const D = () => G.p.doc
export const mins = (ms) => (ms < 90000 ? `${Math.max(5, Math.round(ms / 5000) * 5)} 秒` : `${Math.round(ms / 60000)} 分钟`)
let playing
export const hear = (url) => { playing?.pause(); playing = new Audio(url); return playing.play() }
/** 选完或关掉框，正在试听的那一段跟着停 */
const hush = () => playing?.pause()
/** 一段声音的样子：绿纸上一条黑的声波，走到哪儿哪儿实；左下一个键，点了放、再点停；右下写多长 */
export function tune(url, ms, name) {
  // 声音放在卡片里头：关掉弹窗、换到别的分类，卡片拿走了它跟着停。停下再点，接着停下的地方放
  const a = h('audio', { src: url, preload: 'none' }), b = h('button', { type: 'button' }), box = h('div', { class: 'tune' }, h('div', { class: 'tw', 'aria-hidden': 'true' }, wave(name), wave(name)), b, h('em', {}, ms ? `${sec(ms)} 秒` : ''), a)
  const face = () => { const on = !a.paused; b.replaceChildren(icon(on ? 'pause' : 'play', 18)); b.setAttribute('aria-label', `${on ? '停下' : '听一下'} ${name}`); box.classList.toggle('on', on) }, at = () => box.style.setProperty('--at', `${((a.currentTime / (a.duration || 1)) * 100).toFixed(1)}%`); face()
  for (const t of ['play', 'pause', 'ended']) a.addEventListener(t, face); a.addEventListener('timeupdate', at); a.addEventListener('ended', () => box.style.removeProperty('--at'))
  b.addEventListener('click', act(async () => { if (!a.paused) return a.pause(); playing?.pause(); playing = a; for (const x of box.closest('dialog')?.querySelectorAll('video') || []) x.pause(); try { await a.play() } catch (e) { if (e.name !== 'AbortError') throw new Error('这段声音放不出来。') } }))
  return box
}

/** 上次说不准扣没扣积分的，服务端先不做，来问人：到模型服务核对过了还是要做，才带着 again 再来。go(again) 是真正去做的那一步；不做就返回 null */
export async function sure(go) { try { return await go(false) } catch (e) { if (e.code !== 'unsure' || e.status !== 409) throw e; return (await confirm(G.me.admin ? '先核对积分' : '先联系客服', e.message, '核对过了，照样做', '先不做')) ? go(true) : null } }
/** 几样东西的名字连成一句，太多就只说前几个 */
const some = (l) => l.slice(0, 6).join('、') + (l.length > 6 ? ' 等' : '')

// ---------- 等片子 ----------
/** 等片子的时候，把分镜图当预告轮着放：每张慢慢推近，隔几秒叠化到下一张，银幕的光跟着换。放在监看器（deck.js 的 monitor）里用 */
export function reel(shots) {
  const pics = shots.map((s, i) => h('img', { src: src(s.still), alt: i ? '' : '分镜图', class: i ? '' : 'on' })), tag = h('span', { class: 'tag' }), box = h('div', { class: 'media reel' }, pics, tag)
  let i = 0, t = 0, away = 0
  const n2 = (n) => String(n).padStart(2, '0'), name = () => { tag.textContent = `正在生成，先看分镜　${n2(i + 1)} / ${n2(pics.length)}　${shots[i].title || ''}`.trim() }
  const next = () => {
    // 离开页面一阵子就停，回来时监看器会再叫醒
    if (!box.isConnected) { if (++away > 12) { clearInterval(t); t = 0 } return } away = 0
    pics[i].classList.remove('on'); i = (i + 1) % pics.length; pics[i].classList.add('on'); name(); box.closest('.mon')?.light?.(pics[i], true)
  }
  box.wake = () => { if (!t && pics.length > 1 && !matchMedia('(prefers-reduced-motion:reduce)').matches) t = setInterval(next, 4600) }
  name(); box.wake(); return box
}

// ---------- 做完提醒 ----------
/** 人在别的窗口时用系统通知；在本站别的页面时用底部提示 */
const tell = (id, title, t) => { const go = () => { location.hash = `#/p/${id}/progress` }; if (document.hidden && window.Notification?.permission === 'granted') { const n = new Notification(`《${title}》`, { body: t, icon: '/icon.png', tag: id }); n.onclick = () => { focus(); go(); n.close() } } if (G.p?.id !== id) toast(`《${title}》${t}`, false, ['去看看', go]) }
const busy = new Map(); let timer = 0
/** 记住哪些影片有任务在跑，跑完提醒一次 */
export function noteBusy(list) { for (const p of list) if (p.active) busy.set(p.id, p.title); if (busy.size && !timer) timer = setInterval(async () => { if (!G.me) return stop(); let l; try { l = await get(`/projects?only=${[...busy.keys()]}`) } catch (e) { if (!e.net) stop(); return } for (const [id, title] of busy) { const p = find(l, id); if (p?.active) continue; busy.delete(id); if (!p) continue; tell(id, title, (p.level === 'entry' && { done: '拍好了。', failed: '没有拍成，积分已经退回来了。' }[p.last]) || '的任务结束了，可以来看结果。'); dispatchEvent(new CustomEvent('yy:done', { detail: id })) } if (!busy.size) stop() }, 12000) }
/** 在成片页上已经看到结果的，不再提醒 */
export const seen1 = (id) => { busy.delete(id); if (!busy.size) stop() }
function stop() { clearInterval(timer); timer = 0; busy.clear() }
/** 一段片子做好以后记的话（黑帧、少取回几张） */
export const noteOf = (s) => (s.note || '').split('　').map((x) => x.trim()).filter(Boolean).map((x) => h('span', { class: 'gold' }, x))
export const began = (p = G.p) => p && noteBusy([{ id: p.id, title: p.doc.title, active: 1 }])
export const askNotice = () => window.Notification?.permission === 'default' && link('做好后通知我', async () => { const r = await Notification.requestPermission(); toast(r === 'granted' ? '好，做完会弹出系统通知。请别关掉这个网页。' : '浏览器没有允许通知。留在本站时，仍会在底部提示。'); render() })

// ---------- 批量出图 ----------
/** 盯着一批图：画好一张换上一张。离开页面也会在服务器上画完 */
export async function track(job) {
  if (following.has(job)) return; following.add(job)
  const t = h('span', {}, '正在画图…'), e = h('div', { role: 'status', class: 'long' }, h('i', { class: 'pulse' }), ' ', t, link('停下', async () => { const r = await post(`/jobs/${job}/cancel`); toast(r.kept ? `已经交给模型服务的 ${r.kept} 张会画完，其余取消并退回积分。` : '已取消，积分已退回。') })); let n = 0
  try {
    for (;;) {
      let j = null; try { j = await get('/jobs/' + job) } catch (x) { if (!x.net) return }
      if (j) {
        const here = G.p?.id === j.project; if (here !== e.isConnected) here ? document.querySelector('#toast').append(e) : e.remove()
        t.textContent = `正在画图 ${j.done + j.failed}/${j.segments.length}${((w) => (w ? (/频繁/.test(w) ? '，要歇一会儿，剩下的到时候接着画' : '，前面满了，剩下的排着，空出来就画') : ''))(j.segments.find((s) => s.status === 'queued' && s.error)?.error) || (j.usual_ms ? `，平常一批约 ${mins(j.usual_ms)}` : '')}`
        if (j.done !== n && here) { n = j.done; await pull() }
        if (!j.active) { const more = j.segments.reduce((n, s) => n + (s.takes?.length || 0), 0), odd = j.segments.filter((s) => s.unsure), loose = j.segments.filter((s) => s.loose).length; if (here) toast((j.failed ? `画好 ${j.done} 张，${j.failed} 张没有画成，积分已退回。${odd.length ? `其中 ${odd.length} 张要先核对：${odd[0].error}` : j.segments.find((s) => s.error)?.error || ''}` : loose ? `画好 ${j.done} 张。` : `${j.done} 张都画好了。`) + (loose ? `${loose < j.done ? `其中 ${loose} 张` : ''}没有换上去：画的时候那${j.segments[0].target?.type === 'scene' ? '一场' : '一镜'}改过、换过或者确认过画面。图在“素材”里，换图时可以选它。` : '') + (more ? `这个模型一次出好几张，另外 ${more} 张放在“素材”里，换图时可以挑。` : ''), !!j.failed); return }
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
  if (g.status !== 'done') return toast(`上次要的那张图没有画成：${g.error || '积分已退回。'}`, true)
  if (here) await pull(); toast('上次要的那张图画好了，放在“素材”里，换图的时候可以选它。', false, location.hash === to ? null : ['去看看', () => { location.hash = to }])
}
/** groups：[说法, 目标列表]，多于一组时让用户选画哪些 */
export async function drawBatch(title, groups, hint) {
  groups = groups.filter((g) => g[1].length); const [p, models] = await forPage((async () => { await flush(); return [G.p, groups.length && (await imageModels())] })()); if (!models) return
  const s = { k: 0, model: models[0].id, note: '', plain: false }, lens = lensField(models, s.model, (v) => (s.model = v), { title: '用哪个模型画' })
  // 上次说不准扣没扣积分的，服务端先留在外面（held）；整批都是这样就不报价，先问人
  const price = async (again) => { try { return await post('/quotes', { kind: 'image', project_id: p.id, targets: groups[s.k][1], model: s.model, prompt: s.note, no_refs: s.plain, again }) } catch (e) { if (e.code !== 'unsure') return lens.lost(() => get('/image-models'))(e); return (await confirm(G.me.admin ? '先核对积分' : '先联系客服', e.message, '核对过了，照样画', '先不画')) ? price(true) : false } }
  const d = D(), seen = h('div'), ofT = (x) => (x.type === 'still' ? picOf(find(d.shots, x.shot_id) || {}) : x.type === 'scene' ? find(d.scenes, x.scene_id)?.place.asset || d.shots.find((y) => y.scene_id === x.scene_id && y.still)?.still : find(d.actors, x.actor_id)?.photo) || '', show = () => seen.replaceChildren(heap(groups[s.k][1].map(ofT))); show()
  // 费用这一层叠在上面：退回来，刚才写的、挑的都还在
  const sure = async (q) => {
    for (;;) {
      if (!q) return false
      const out = q.held || [], rid = uuid(), j = await modal(`确认画这 ${q.count} 张`, (close) => h('div', {}, out.length > 0 && banner(`另外 ${out.length} 张上次说不准扣没扣积分，这次先不画：${some(out.map((x) => x.title))}。${ASK()}。`, true, link('核对过了，一起画', () => close('all'))), tix(`《${p.doc.title}》`, q.points, '', rest(q.balance, q.points, '画'), [`${q.count} 张`, p.doc.aspect], groups[s.k][1].map(ofT).find(Boolean)), kv('模型', q.model), q.usual_ms && kv('平常一批要等', mins(q.usual_ms)), h('p', { class: 'dim small' }, '画好一张换上一张，画的时候可以继续做别的。没画成的会退回积分。')), [['取消', null], ['确认生成', () => post('/jobs', { quote_id: q.id, request_id: rid, confirmed: true }).catch(outdated), 'p']])
      if (j !== 'all' && !j?.outdated) return j || false
      if (G.p?.id !== p.id) return false; q = await requote(() => price(j === 'all'))
    }
  }
  const j = await modal(title, h('div', {}, seen, groups.length > 1 ? [hd('画哪些', 'image'), chips(groups.map((g, i) => [i, g[0]]), 0, function pick(v) { s.k = v; show(); for (const [i, c] of [...document.querySelectorAll('dialog [role=radiogroup] .chip')].entries()) { c.classList.toggle('on', i === v); c.setAttribute('aria-checked', String(i === v)) } })] : h('p', { class: 'lead2' }, groups[0][0]), field('每一张都要注意的（可不填）', '', (v) => (s.note = v), { area: 1, rows: 2, ph: '例如：画面偏冷，人物不看镜头' }), h('label', { class: 'f' }, '生图模型'), lens, h('label', { class: 'chk' }, h('input', { type: 'checkbox', onchange: (e) => (s.plain = e.target.checked) }), h('span', {}, '只用文字生成，不发送参考图')), hint && h('p', { class: 'dim small' }, hint)), [['取消', null], ['查看费用', async () => sure(await price(false)), 'p']], false, false, () => s.note.trim())
  if (!j?.id) return
  if (j.skipped) toast(`有 ${j.skipped} 张正在画，或者画面已经换过、确认过了，这次没有重复下单。`); began(p); track(j.id)
}

// ---------- 单镜试拍 ----------
/** 模型一次带不下的参考图、还没有图的首帧：下单前说清楚 */
export const leftOut = (q) => { const l = [...new Set(q.segments.flatMap((s) => s.left || []))]; return l.length > 0 && banner(h('span', {}, h('b', {}, `有 ${l.length} 张参考图这次没带上：`), `${l.join('；')}。`, l.some((x) => /^首帧/.test(x)) ? '先画好那一镜的分镜图，开头才接得上。' : `超过了这个模型一次能收的张数，这几样只按文字来拍。想都带上，可以分段生成，或换一个能多收几张的模型。`)) }
/** 模型服务接着，拍片的模型却一个都没开（或者模型服务里就没有）：怎么办 */
export const allShut = (shut) => (G.me.admin ? (shut ? ['拍片的模型都关着。到 ', h('a', { href: '#/settings' }, '设置'), ' 的“用哪些模型”里打开。'] : '还没有开通能拍片的模型。先到模型服务后台上架，再回设置里点“保存并刷新模型”。') : ODD)
/** 这个模型拍不了，换哪几个行：只说前三个 */
export const instead = (e) => { const l = e.alternatives || []; return l.length ? ` 可以换成${l.slice(0, 3).join('、')}${l.length > 3 ? `，还有另外 ${l.length - 3} 个也行` : ''}。` : '' }
/** 同一镜用几个模型各拍一次，比完再决定整片用哪个 */
export async function trial(models, ex) {
  const d = D(), tier = ex.ask /* 影片选的那一档，不是眼下这个模型的 */, real = (m) => m.id !== 'preview', fit = (l) => l.filter((m) => real(m) && (m.usable || (d.one_take && !m.fits && !/^不支持/.test(m.limit || '')))).map((m) => (m.usable ? m : { ...m, usable: true, limit: '' })) /* 试拍只拍一镜：整片一镜到底、一次拍不下来的，这一镜照样拍得了 */, list = fit(models), s = { shot: d.shots.find((x) => x.still)?.id || d.shots[0].id, on: list.slice(0, 2).map((m) => m.id) }
  if (!list.length) return modal('还没有能试拍的模型', h('p', {}, models.some(real) ? `现在开着的模型都不支持 ${d.aspect} 画幅。换个画幅就能试。` : allShut(ex.shut)))
  const lens = lensSome(list, s.on, 3, () => { const x = find(d.shots, s.shot); return x ? x.end_ms - x.start_ms : 0 }, tier, (v) => (s.on = v))
  const opts = h('div', { class: 'put' }, hd('用哪些模型', 'lens', '最多 3 个'), lens, h('p', { class: 'dim small', style: 'margin-top:14px' }, '每个模型只拍这一镜，费用按这一镜的时长算。试拍的片段留在本片素材里，不会进粗剪。'))
  const box = h('div', { class: 'shotbox' }, h('div', { class: 'see' }, shotPick(d.shots, s.shot, (x) => (s.shot = x.id))), opts)
  // 费用这一层叠在上面：退回来，挑好的镜头和模型都还在
  const sure = async (qs) => {
  if (!qs) return false
  const p = G.p, ids = qs.map(uuid), sum = qs.reduce((n, q) => n + q.points, 0), dup = [], old = []
  // 有一个模型正拍着一模一样的，或者报价以后情况变了，不耽误别的
  const sent = new Set(), order = async () => { dup.length = old.length = 0; for (const [i, q] of qs.entries()) try { await post('/jobs', { quote_id: q.id, request_id: ids[i], confirmed: true }); sent.add(q.model) } catch (e) { if (e.code === 'same') dup.push(q.model); else if (['quote_expired', 'quote_stale'].includes(e.code)) old.push(`${q.model}：${e.message}`); else throw e } }
  if (await modal('确认试拍', h('div', {}, tix(D().shots.find((x) => x.id === s.shot)?.title || '这一镜', sum, '', rest(qs[0].balance, sum), [`${sec(qs[0].ms)}″`, `${qs.length} 个模型`], picOf(D().shots.find((x) => x.id === s.shot) || {})), qs.map((q) => [q.unsure && banner(`${q.model}上一次：${q.unsure}`, true), h('div', { class: 'kv' }, h('span', {}, q.model), h('span', {}, `${tierName(q.tier)}　${q.points} 积分`)), leftOut(q)])), [['取消', null], ['确认试拍', order, 'p']])) { const said = `${dup.length + old.length < qs.length ? '已提交，拍好后会排在模型下面。' : ''}${dup.length ? `${dup.join('、')}正在拍一模一样的，没有重复下单。` : ''}`; if (said) { began(p); toast(said) } for (const x of old) toast(x, true); refresh(); return true }
  // 有的下成了、后面的报了错，人点了取消：下成的照样在拍，说一声
  if (!sent.size) return false; began(p); toast(`${[...sent].join('、')}已经提交，拍好后会排在模型下面。`); refresh(); return true
  }
  await modal('先拿一镜比一比', box, [['取消', null], ['查看费用', async () => { if (!s.on.length) { toast('至少选一个模型。', true); return false } await flush(); return sure(await Promise.all(s.on.map((id) => post('/quotes', { project_id: G.p.id, model: id, tier, only: s.shot, no_refs: !!G.ui.plain }))).catch(lens.lost(async () => fit((await get(`/projects/${G.p.id}/models`)).models)))) }, 'p']], true)
}
/** 试拍的片子：别的模型还在拍时，这一页隔几秒重画一次。已经拍好的接着用原来那个播放器，正在看的不会断、不会回到开头 */
const tried = new Map()
/** 模型页下面的试拍结果，同一镜的排在一起。重新排过分镜，编号一样也不是同一镜：按当时拍的是哪一镜分开 */
export function trials(jobs, models) {
  const l = jobs.filter((j) => j.kind === 'trial'); if (!l.length) { tried.clear(); return null } const used = new Set()
  const player = (a) => { used.add(a); if (!tried.has(a)) tried.set(a, h('video', { src: `${src(a)}#t=0.1`, controls: true, playsinline: true, preload: 'metadata', loop: true })); return tried.get(a) }, tidy = (x) => { for (const k of [...tried.keys()]) if (!used.has(k)) tried.delete(k); return x }
  const name = (j) => (j.segments[0]?.title || '').replace(/^试拍 /, ''), which = (j) => `${j.spec.trial}|${name(j)}`
  return tidy(h('div', { class: 'trials' }, [...new Set(l.map(which))].slice(0, 3).map((id) => { const t = id.slice(id.indexOf('|') + 1), i = D().shots.findIndex((s) => `${s.id}|${s.title}` === id), seen = new Set(); return h('section', {}, hd(i < 0 ? `试拍　${t}（这一镜后来改过或删了）` : `试拍　第 ${i + 1} 镜 ${t}`, 'camera'), h('div', { class: 'g3' }, l.filter((j) => which(j) === id && !seen.has(j.model) && seen.add(j.model)).map((j) => { const s = j.segments[0], m = find(models, j.model_id); return h('div', { class: 'try' }, s.asset ? player(s.asset) : h('div', { class: 'loading' }, s.status === 'failed' ? s.error || '没有拍成，积分已退回' : [h('i', { class: 'pulse' }), j.usual_ms ? `正在拍，平常约 ${mins(j.usual_ms)}` : '正在拍…']), h('div', { class: 'flex' }, h('b', {}, j.model), h('span', { class: 'right' }, m?.usable && (D().model === m.id ? h('span', { class: 'dim small' }, '整片用它') : link('整片用它', () => { save({ model: m.id }); render() }))))) }))) })))
}

// ---------- 音色 ----------
/** 音色表取一次就够；没取到的不记下来，下次再取。lost 是没取到的原因 */
export const voiceList = async () => { if (!G.voices) try { G.voices = await get('/voices') } catch (e) { return { voices: [], lost: e.message } } return G.voices }
/** 每种音色配一张脸：没听之前先看得出是什么样的人。认不出的写名字的头一个字。
 *  后面三个数：脸在图里的哪儿（横、竖），图放到格子的几倍高，让每张脸在格子里差不多一样大。人像是 3:4 的，别的 4:3 */
const SOUNDS = [[/旁白.*女|女.*播音/, 'voice.pause.3'], [/旁白|播音|解说/, 'voice.pause.6'], [/小女孩|女童/, 'style-crayon'], [/小男孩|男童/, 'style-doodle'], [/(年长|老年|苍老).*男|大爷|爷爷/, 'emotion.ease.1', 0.42, 0.27, 1.75], [/(年长|老年).*女|奶奶|大妈/, 'actor-granny', 0.5, 0.22, 2.2], [/少年/, 'emotion.high.1', 0.53, 0.37, 1.4], [/沉稳/, 'actor-suit', 0.5, 0.21, 2.3], [/清朗/, 'face.gaze.2', 0.53, 0.46, 1], [/沙哑/, 'face.jaw.4', 0.64, 0.42, 1.05], [/温柔/, 'actor-longhair', 0.5, 0.21, 2.3], [/清亮|活泼/, 'voice.laugh.3', 0.6, 0.4, 1.3], [/成熟|干练|知性/, 'emotion.hold.3', 0.52, 0.34, 1.35]]
const faceOf = (n) => { const m = hit(SOUNDS, n); if (!m) return ava(n); const [, p, x, y, z] = m, w = z && z * (p.startsWith('actor-') ? 0.75 : 4 / 3), at = (f, k) => (k > 1.001 ? Math.max(0, Math.min(100, ((f * k - 0.5) / (k - 1)) * 100)) : 50).toFixed(1); return h('i', { class: 'ava', 'aria-hidden': 'true', style: `background-image:url(${still(p)})${z ? `;background-size:auto ${z * 100}%!important;background-position:${at(x, w)}% ${at(y, z)}%!important` : ''}` }) }
/** 选音色：每一行都能先听。返回音色编号；选“不指定”返回空字；取消返回 null */
export function pickVoice(voices, cur = '', none = '') {
  let q = '', typed = ''; const fits = () => [none && !q && [none, ''], ...voices.filter((v) => !q || `${v.name}${v.hint || ''}`.toLowerCase().includes(q)).map((v) => [v.name, v.id, v.hint])].filter(Boolean)
  return modal('选一个音色', (close) => { const box = h('div', { class: 'voices' }), draw = () => box.replaceChildren(...(!fits().length ? [h('p', { class: 'dim', style: 'margin:14px 2px' }, `没有和“${typed}”对得上的音色。换个说法试试，比如“温柔”“沉稳”“奶奶”。`)] : []), ...fits().map(([n, id, hint]) => h('div', { class: 'flex nw' }, h('button', { type: 'button', class: 'row' + (id === cur ? ' on' : ''), onclick: () => close(id) }, id ? faceOf(n) : h('i', { class: 'ava', 'aria-hidden': 'true' }, icon('mute', 17)), h('span', {}, n, hint && h('span', { class: 'dim small', style: 'display:block' }, hint))), id && ib('play', `试听 ${n}`, async () => { const v = await sure((again) => waiting('正在取试听…', post('/voices/sample', { voice: id, again }))); if (v) await hear(v.url) })))); draw(); return h('div', {}, voices.length > 8 && h('input', { type: 'search', placeholder: '搜索音色', 'aria-label': '搜索音色', oninput: (e) => { typed = e.target.value.trim(); q = typed.toLowerCase(); draw() } }), box, h('p', { class: 'dim small' }, '第一次试听要等一会儿，之后直接播放。试听不扣积分。')) }, [['取消', null]]).finally(hush)
}

// ---------- 拍过的片段叫什么 ----------
/** 拍出来的几段片名都一样：写明是第几次、第几段拍的。素材、换片段都用这个叫法。返回：素材编号 → 名字 */
export async function takeNames(p = G.p) {
  const jobs = await get(`/projects/${p.id}/jobs`).catch(() => []), shot = jobs.filter((j) => j.kind === 'video' && !j.parent), names = new Map(p.doc.film?.came ? [[p.doc.film.came, '从原片带过来的']] : [])
  shot.forEach((j, i) => j.segments.forEach((s) => s.asset && names.set(s.asset, `第 ${shot.length - i} 次拍的${j.segments.length > 1 ? `，第 ${s.idx + 1} 段` : ''}`))); for (const j of jobs) if (j.parent) for (const s of j.segments) if (s.asset && !names.has(s.asset)) names.set(s.asset, `重做的第 ${j.parent_idx + 1} 段`)
  return names
}

// ---------- 音效和配乐 ----------
export const NOAUDIO = '还没有开通能生成音效和配乐的模型，可以先上传音频文件。'
/** 现成的几句：点一下填进去，再自己改 */
const NOISES = [['rain', 'blue', '雨声', '雨点打在铁皮雨棚上，远处一声船笛', 'env.sound.1'], ['wind', 'teal', '风声', '山谷里的风，一阵紧一阵慢，衣摆被吹得作响', 'env.bg.5'], ['walk', 'sand', '脚步', '皮鞋踩在湿木板上，由远到近，停下', 'cam.follow.1'], ['door', 'orange', '开门', '老木门吱呀推开，门上的铃铛响了一下', 'scene-cafe'], ['bolt', 'violet', '打击', '一记重拳打在身上，闷响，接着碎石落地', 'cam.frame.4'], ['users', 'rose', '人群', '傍晚的夜市，人声嘈杂，锅铲碰着铁锅', 'persona.express.4']]
const TUNES = [['music', 'amber', '钢琴弦乐', '钢琴和弦乐，前面克制，结尾慢慢打开', 'env.sound.6'], ['bolt', 'red', '紧张', '低沉的鼓点和弦乐短音，越来越急', 'env.bg.3'], ['sun', 'orange', '温暖', '木吉他和口哨，轻快，像周末早晨', 'emotion.ease.4'], ['moon', 'blue', '夜晚', '慢板爵士，低音提琴和刷子鼓', 'env.time.5'], ['sword', 'violet', '国风', '古筝和笛子，开阔，中段加入大鼓', 'style-ink'], ['spark', 'teal', '电子', '合成器和电子鼓，干净，有推进感', 'env.bg.4']]
/** 做一段几秒的声音要多少积分 */
export const soundCost = async () => { const l = (await get('/audio-ready')).points || []; return (secs) => l[Math.min(360, Math.max(1, Math.round(secs) || 1)) - 1] || 1 }
/** 用一句话生成声音，返回素材编号 */
export async function makeSound(kind, text = '', seconds = 5) {
  const s = { text, seconds }, music = kind === 'music', due = h('span', {}), cost = await soundCost(), tell = () => { due.textContent = `${cost(s.seconds || seconds)} 积分，没做成会退` }; tell()
  const box = field(music ? '想要什么感觉的音乐' : '想听到什么声音', s.text, (x) => (s.text = x), { area: 1, rows: 3, ph: music ? '钢琴和弦乐，前面克制，结尾慢慢打开' : '雨点打在铁皮雨棚上，远处一声船笛' }), put = (x) => { const e = box.querySelector('textarea'); e.value = s.text = x; e.focus() }
  const v = await modal(music ? '生成配乐' : '生成音效', h('div', {}, box, egs('现成的几句', music ? TUNES : NOISES, put), field('大约几秒', s.seconds, (x) => { s.seconds = +x; tell() }, { type: 'number' }), kv('要用', due)), [['取消', null], ['生成', () => { if (!s.text.trim()) { toast('先写一句想要什么声音。', true); return false } return true }, 'p']], false, false, () => s.text.trim() !== text.trim())
  if (v !== true) return null; await flush(); const p = G.p, t = music ? '正在生成配乐，一般要一两分钟…' : '正在生成音效…'
  const r = await sure((again) => waiting(t, post(`/projects/${p.id}/sound`, { kind, text: s.text.trim(), seconds: Math.round(s.seconds) || seconds, confirmed: true, again }))).catch((e) => { if (e.net) e.message = STILL; throw e })
  return !r || moved(p, `的${music ? '配乐' : '音效'}做好了`) ? null : r.id
}
/** 等声音的时候断了：服务端那边照样做到底，做好的在素材里，不用再花一份钱 */
export const STILL = '没有等到结果，多半还在做。做好了会出现在本片素材里，过一会儿点“从素材里选”，不用重做。'
/** 从本片素材里挑一段声音：做得久的、换下来的、断网那会儿做好的都在。up：也可以在这里上传一段新的。now：现在用着的是哪一段。返回选中的素材 */
export async function pickSound(title, up, now) {
  await flush(); const p = G.p, l = (await get(`/projects/${p.id}/assets`)).filter((a) => a.kind === 'audio'); if (G.p !== p) return null; if (!l.length && !up) { toast('本片素材里还没有声音，先上传或者生成一段。'); return null }
  return modal(title, (close) => h('div', {}, up && forks([['up', 'upload', 'green', '上传一段声音', '录音、配乐都行，常见的格式都认得']], act(async () => { const v = await upload('audio', await pickFile(ACCEPT.audio)); if (v && !close(v)) toast(KEPT) })), up && l.length > 0 && hd('本片素材', 'folder'), l.length > 0 && h('div', { class: 'voices' }, l.map((a) => h('div', { class: 'flex nw' }, h('button', { type: 'button', class: `row${a.id === now ? ' on' : ''}`, 'aria-current': a.id === now ? 'true' : null, onclick: () => close(a) }, h('i', { class: 'ava snd', 'aria-hidden': 'true' }, wave(a.name.slice(0, 4))), h('span', {}, a.name, h('span', { class: 'dim small', style: 'display:block' }, `${sec(a.meta.ms || 0)} 秒　${when(a.at)}`))), ib('play', `听一下 ${a.name}`, () => hear(src(a.id))))))), [['取消', null]]).finally(hush)
}

// ---------- 分享 ----------
/** 一张电影票：左边是片子，右边票根上的码手机扫一下就能看。手机上已经在手里了，不放码，直接发给朋友 */
export async function share(e, copy) {
  const path = e.share || (await post(`/exports/${e.id}/share`)).path, url = location.origin + path, i = e.files.findIndex((x) => x.kind === 'video'), f = e.files[i] || {}, d = G.p.doc, hand = matchMedia('(pointer:coarse)').matches, code = !hand && qr(url)
  const copied = async (x) => { await copy(url); box.select(); const b = x || dlg()?.querySelector('.acts .btn.p'); if (b) b.textContent = '已复制'; return false }, dlg = () => box.closest('dialog'), box = h('input', { type: 'text', readonly: true, value: url, 'aria-label': '分享链接', onfocus: (x) => x.target.select() })
  const stop = async (shut) => { if (!(await confirm('停止分享？', '之前发出去的链接马上打不开。再分享会换一个新的链接。', '停止分享'))) return; await api('DELETE', `/exports/${e.id}/share`); toast('链接已经失效。'); shut('off') }
  await modal('分享这部成片', (shut) => h('div', { class: 'give-out' },
    h('div', { class: 'tix' }, h('div', { class: `ticket${code ? '' : ' slim'}` }, h('div', { class: 'face' }, h('video', { src: `/api/exports/${e.id}/files/${i}?view#t=0.1`, muted: true, playsinline: true, preload: 'metadata', tabindex: -1, 'aria-hidden': 'true' }), h('div', {}, h('b', {}, d.title), h('span', {}, `${sec(f.ms || 0)} 秒　${f.w}×${f.h}`))), code && h('div', { class: 'stub' }, code, h('span', {}, '手机扫一扫就能看')))),
    box, h('p', { class: 'dim small flex' }, h('span', {}, '拿到链接的人不用登录就能看，只能看到片名和成片。'), link('停止分享', () => stop(shut)))),
  [['关闭', null], hand && navigator.share ? ['复制链接', () => copied(dlg().querySelectorAll('.acts .btn')[1])] : null, hand && navigator.share ? ['发给朋友', async () => { try { await navigator.share({ title: d.title, url }) } catch { /* 人自己关掉的 */ } return false }, 'p'] : ['复制链接', () => copied(), 'p']].filter(Boolean), false, true)
  render()
}
