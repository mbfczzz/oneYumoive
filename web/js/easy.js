// 入门级：两步出片。第一步定画面（质感、视频风格、人物图、场景图），第二步写提示词、选后缀、定时长
import { G, h, save, flush, render, toast, modal, badge, chips, chip, card, kv, img, sec, nid, find, catName, pickImage, act, icon, amend } from './core.js'
import { issues } from './create.js'
const D = () => G.p.doc
const C = () => G.cat.catalog
const go = (s) => { location.hash = `#/p/${G.p.id}/${s}` }
const redraw = (p) => { save(p); render() }
const S = {}
export default S
/** 人物图最多放几张：再多，模型分不清谁是谁 */
const FACES = 3
/** 入门级一次生成整段，能选这几种时长 */
const SECS = [5, 10, 15, 30, 45]
const fits = (s, m) => find(C().styles, s)?.mediums.includes(m)
const tails = () => G.cat.terms.filter((t) => t.group === 'tail')
/** 空着的一格：点一下去选图 */
const slot = (name, hint, f, wide) => h('button', { class: 'ref add' + (wide ? ' land' : ''), type: 'button', onclick: act(f) }, h('span', { class: 'pic' }, icon('plus', 20)), h('b', {}, name), h('small', {}, hint))
/** 放好的一格：图、名字、去掉 */
const filled = (pic, name, ask, rename, drop, wide) => h('div', { class: 'ref' + (wide ? ' land' : '') }, h('span', { class: 'pic' }, img(pic, name, '', 640)), h('input', { value: name, 'aria-label': ask, maxlength: 12, placeholder: ask, onchange: (e) => { const v = e.target.value.trim(); if (!v || rename(v) === false) e.target.value = name } }), h('button', { class: 'x', type: 'button', 'aria-label': `去掉${name}`, title: '去掉', onclick: act(drop) }, icon('x', 14)))

S.look = () => {
  const d = D(), sc = d.scenes[0], place = sc?.place || {}, list = C().styles.filter((s) => (!s.off || s.id === d.style_id) && (d.medium ? s.mediums.includes(d.medium) : s.mediums.some((m) => m !== 'mix')))
  const setMedium = (id) => { if (id !== d.medium) redraw({ medium: id, ...(d.style_id && !fits(d.style_id, id) ? { style_id: '' } : {}) }) }
  // 先挑了风格的，质感跟着它来
  const setStyle = (s) => redraw({ style_id: s.id, ...(d.medium && s.mediums.includes(d.medium) ? {} : { medium: s.mediums.find((m) => m !== 'mix') }) })
  // 人物图要发给视频模型：头一次先问清楚能不能用
  const may = async () => G.ui.mayUse || (G.ui.mayUse = await modal('用这张图里的人', h('div', {}, h('p', {}, '人物图会当作长相和服装的参考，在确认生成时发给你选的视频模型。'), h('p', { class: 'dim' }, '图里是真人的话，请确认是你本人，或者已经得到对方许可。')), [['取消', null], ['确认，可以用', () => true, 'p']]))
  const addFace = async () => {
    const p = G.p; if (!(await may())) return
    const v = await pickImage('选一张人物图', { lib: C().looks.map((o) => ({ img: o.img, name: o.name })) }); if (!v || G.p?.id !== p.id) return
    const l = D().actors; if (l.length >= FACES) return
    redraw({ actors: [...l, { id: nid(l, 'C'), name: (() => { for (let n = 1; ; n++) if (!l.some((x) => x.name === `人物 ${n}`)) return `人物 ${n}` })(), relation: '', features: '', looks: [{ id: nid([], 'K'), name: '人物图', desc: '', asset: v, trial: '' }], wear: [], traits: [], weapon_follows: true, origin: 'upload', consent: true }] })
  }
  const setPlace = async () => {
    const p = G.p, v = await pickImage('选一张场景图', { lib: C().places }); if (!v || G.p?.id !== p.id || !D().scenes[0]) return
    const o = C().places.find((x) => 'lib:' + x.img === v), s = D().scenes[0]; amend('scenes', s.id, { place: { ...s.place, asset: v, name: o ? o.name : s.place.name || '场景' } }); render()
  }
  const face = (a, i) => filled(a.looks.find((l) => l.asset)?.asset || a.photo, a.name, `第 ${i + 1} 个人物叫什么`, (v) => { if (D().actors.some((x) => x.id !== a.id && x.name === v)) { toast('已经有人叫这个名字了。换一个，提示词里才分得清谁是谁。', true); return false } amend('actors', a.id, { name: v }) }, () => redraw({ actors: D().actors.filter((x) => x.id !== a.id) }))
  const spot = () => filled(place.asset, place.name, '这是哪里', (v) => amend('scenes', sc.id, { place: { ...D().scenes[0].place, name: v } }), () => { amend('scenes', sc.id, { place: { ...D().scenes[0].place, asset: '' } }); render() }, true)
  return { title: '想拍成什么样子？', head: [badge('第 1 步，共 2 步')], body: [
    h('section', { class: 'easy' }, h('h2', {}, '质感'), chips(C().mediums.filter((m) => m.id !== 'mix').map((m) => [m.id, m.name]), d.medium, setMedium)),
    h('section', { class: 'easy' }, h('h2', {}, '视频风格'), h('div', { class: 'grid', role: 'radiogroup' }, list.map((s) => card({ ...s, sub: s.words }, d.style_id === s.id, () => setStyle(s))))),
    h('section', { class: 'easy' }, h('h2', {}, '参考图', h('small', {}, '可以不放。放了，人物和场景会照着它来')), h('div', { class: 'refs' }, d.actors.map(face), d.actors.length < FACES && slot('人物图', d.actors.length ? '再加一个人' : '上传，或从图库里选', addFace), place.asset ? spot() : slot('场景图', '上传，或从图库里选', setPlace, true)))],
  status: [catName('mediums', d.medium), catName('styles', d.style_id), d.actors.length > 0 && `${d.actors.length} 张人物图`, place.asset && '1 张场景图'].filter(Boolean).join('　') || '先选质感和风格', next: ['下一步，写提示词', () => go('say'), !d.medium || !d.style_id] }
}

S.say = (dv) => {
  // 没写、没选的时候，存下来的片子里没有这两项
  const d = D(), ask = d.ask || '', mine = d.tails || [], all = tails(), cats = [...new Map(all.map((t) => [t.cat, t.cat_name]))], on = (t) => mine.some((x) => x.id === t.id)
  // 每一类只留一个：点另一个就换过去，再点一次去掉
  const pick = (t) => redraw({ tails: on(t) ? mine.filter((x) => x.id !== t.id) : [...mine.filter((x) => all.find((y) => y.id === x.id)?.cat !== t.cat), { id: t.id, v: t.v, name: t.name, text: t.text, by: '', to: '', span: '' }] })
  const m = find(C().mediums, d.medium), s = find(C().styles, d.style_id), shape = find(C().aspects, d.aspect)?.name || d.aspect
  const refs = [...d.actors.filter((a) => a.looks.some((l) => l.asset) || a.photo).map((a) => a.name), d.scenes[0]?.place.asset && (d.scenes[0].place.name || '场景')].filter(Boolean)
  const none = '（还没写）', told = h('span', { class: 'pre' }, ask.trim() || none), n = h('small', {}, `${[...ask].length} / 4000`)
  const box = h('textarea', { class: 'ask', rows: 6, 'aria-label': '提示词', maxlength: 4000, placeholder: '例如：清晨的海边，浪花一层层拍在礁石上，一只海鸥从画面左边飞过。镜头贴着海面慢慢向前推', value: ask, oninput: () => { save({ ask: box.value }); told.textContent = box.value.trim() || none; n.textContent = `${[...box.value].length} / 4000` } })
  const lens = [...new Set([...SECS.map((x) => x * 1000), d.duration_ms])].sort((a, b) => a - b)
  return { title: '写下想拍的画面', head: [badge('第 2 步，共 2 步')], body: [issues(dv, (x) => x.level === 'block' && x.id !== 'need-ask'), h('div', { class: 'g21' },
    h('div', {},
      h('section', { class: 'easy' }, h('h2', {}, '提示词', n), box, d.actors.length > 0 && h('p', { class: 'dim small' }, `写到人物时用他们的名字：${d.actors.map((a) => a.name).join('、')}。`)),
      h('section', { class: 'easy' }, h('h2', {}, '后缀', h('small', {}, '每一类选一个，会接在提示词后面')), cats.map(([c, name]) => h('div', { class: 'tailrow' }, h('span', {}, name), h('div', { class: 'chips' }, all.filter((t) => t.cat === c).map((t) => chip(t.name, on(t), () => pick(t))))))),
      h('section', { class: 'easy' }, h('h2', {}, '时长和画幅'), h('div', { class: 'tailrow' }, h('span', {}, '时长'), chips(lens.map((x) => [x, `${sec(x)} 秒`]), d.duration_ms, (v) => redraw({ duration_ms: v }))), h('div', { class: 'tailrow' }, h('span', {}, '画幅'), chips(C().aspects.map((a) => [a.id, a.name]), d.aspect, (v) => redraw({ aspect: v }))))),
    h('div', { class: 'card sent' }, h('h3', {}, '会这样告诉模型'), kv('开头', [`${sec(d.duration_ms)} 秒`, m?.words, s?.words, shape].filter(Boolean).join('，')), kv('提示词', told), kv('后缀', mine.length ? mine.map((t) => t.text).join('，') : '没有选'), kv('参考图', refs.length ? refs.join('、') : '没有放'), h('p', { class: 'dim small' }, '完整的文字在确认费用时能看到。')))],
  status: `${sec(d.duration_ms)} 秒　${shape}　一次生成整段`, back: ['上一步', () => go('look')], next: ['选模型，看费用', async () => { if (!(D().ask || '').trim()) return toast('先写一句想拍的画面。', true); await flush(); go('models') }] }
}
