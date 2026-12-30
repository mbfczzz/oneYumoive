// 工作台（engine 那边的 React 页面）里的弹窗、菜单、下拉框也用网站这一套：
// 弹窗一出现，按标题配好颜色和道具，摆上海报；菜单交给 pop.js；关着的下拉框左边放上画面。样式在 engine/embed/pop.css 和 gel.css
import { GEL, STAND, MARK, hit, crop, poster, wide, warm } from './gel.js'
import { open, close, brand, press, gone } from './pop.js'
if ('currentCSSZoom' in Element.prototype) document.documentElement.dataset.zoom = '' // 大窗口里弹窗的内容跟着放大（pop.css）
const zh = (t) => (t && window.yyZh?.(t)) || t || '', $$ = (s, r = document) => [...r.querySelectorAll(s)]

// ---------- 弹窗 ----------
/** 工作台自己的事：标题对上哪条，用哪张色纸、哪样道具。对不上的看 gel.js 那张表，再不行看现在在哪一页 */
const MINE = [
  [/^(删除|拿掉|移除|从时间线上拿掉)|回收站|没选的|留下的|旧预览/, 'red', 'waste'], [/没有成功|失败|报告|出错/, 'orange', 'ask-wall'], [/无痕|锁/, 'violet', 'cabinet'], [/模板/, 'violet', 'shelf'], [/存成一个文件|文件夹|文件/, 'sand', 'shelf'], [/选择模型|示例/, 'blue', 'camera'], [/封面/, 'rose', 'finder'], [/挑一|选一条|评审/, 'violet', 'splice'], [/动态分镜|预演/, 'blue', 'reels'],
  [/想做什么|想怎么做/, 'amber', 'slate'], [/音乐|歌|MV/i, 'violet', 'mixer'], [/配上声音|音效/, 'teal', 'mixer'], [/念|台词|音色|声音/, 'green', 'mic'], [/停顿/, 'violet', 'splice'], [/脸|手|人物|角色/, 'red', 'thread'], [/首尾帧|几帧|修.*帧/, 'orange', 'watch'], [/改画面|放大|画面|草图|图片|参考图/, 'teal', 'camera'], [/重拍|重做|往下拍|下一个片段|空隙|拍这/, 'blue', 'slate'],
  [/站位|布景|地点|调度/, 'teal', 'fresnel'], [/摄影|镜头语言/, 'amber', 'arc'], [/规划|剧本|分镜/, 'amber', 'story'], [/致谢/, 'sand', 'cabinet'], [/素材库|素材/, 'sand', 'cabinet'], [/场|镜头/, 'teal', 'wall'],
]
const PAGE = { projects: ['orange', 'reels'], project: ['orange', 'slate'], create: ['blue', 'camera'], library: ['teal', 'wall'], shot: ['teal', 'wall'], edits: ['violet', 'splice'], edit: ['violet', 'splice'], characters: ['red', 'rack'], character: ['red', 'rack'], audio: ['green', 'mixer'], voices: ['amber', 'mic'], lines: ['rose', 'sheet'], music: ['violet', 'reels'], sounds: ['teal', 'patch'], workflows: ['amber', 'ask-goal'], media: ['sand', 'cabinet'], settings: ['blue', 'patch'] }
const TITLE = 'h1,h2,h3,.wiz-q,.wiz-scene-n', HEAD = '.modal-head,.shot-pop-head,.mp-head,.craft-picker-head,.source-head,.gen-head', BOX = '.modal,.shot-pop,.gen-dialog,.ready-card,.guard-card,dialog.way,dialog.yy-dlg'
/** 只问一句、只填几格的：左边海报，右边操作。其余自带一条头的：海报压成顶上一条 */
const SMALL = '.confirm,.template-save,.place-dialog,.report-problem,.render-popup,.proj-file,.guard-card,.incog-ask,.way,.yy-dlg', narrow = matchMedia('(max-width:700px)')
const kind = (d) => (d.matches('.ready-card') ? 'r' : d.matches('.compare') ? 'c' : d.matches(SMALL) ? (narrow.matches ? 't' : 's') : 'b')
/** 标题多长，用多大的字；一整句的写到右边去。开着的时候标题换了（“正在生成”先是短名字、后来换成长的），重算一遍 */
function size(d) {
  const e = d.querySelector('[data-title]'), k = d.dataset.gel; if (!e) return; const t = zh(e.textContent.trim()); if (d.sized === k + t) return; d.sized = k + t
  const em = wide(t), long = em > (k === 'b' ? 19 : 9.7) ? (k !== 'b' && em > 19 ? 2 : 1) : 0; if (long) d.dataset.long = long; else delete d.dataset.long
  if (k === 'b') d.toggleAttribute('data-wide', em > 8.4) // 手机上：标题长的，那样东西小一点
  if (!long && k !== 'b' && em > 7.6) { d.dataset.fit = ''; d.style.setProperty('--em', em.toFixed(2)) } else delete d.dataset.fit
}
/** 没有叉的弹窗补一个：点了等于点“取消”。有自己那条头的（裁剪素材），叉放进那条头里 */
const crossIn = (d, head) => {
  if (head.querySelector('.lora-chip-x,.mp-x,.yy-x,.link-btn[aria-label]')) return; const no = feet(d)[0]; if (!no) return
  const x = document.createElement('button'); x.type = 'button'; x.className = 'lora-chip-x'; x.setAttribute('aria-label', '关闭'); x.textContent = '×'; x.addEventListener('click', () => (d.leave ? d.leave() : no.click())); head.append(x)
}
const cross = (d) => {
  if (d.querySelector('.lora-chip-x,.mp-x,.yy-x') || !d.matches('.modal:not(.guard-card),dialog.way') /* 上锁的那一页后面什么都没有，没有可关的 */) return; const no = [...d.querySelectorAll('.modal-foot .btn,.modal-actions .btn,.yy-foot .btn')].find((b) => !b.matches('.btn-primary,.btn-danger')); if (!no) return
  const x = document.createElement('button'); x.type = 'button'; x.className = 'yy-x solo'; x.setAttribute('aria-label', '关闭'); x.textContent = '×'; x.addEventListener('click', () => (d.leave ? d.leave() : no.click())); d.append(x) // 问一句的那一层自己知道“没有回答”怎么算（Confirm.jsx）
}
/** 点旁边等于点叉，回到底下那层。按下和抬起都在外面才算（框里拖着选字拖出去的不算），正在传文件的时候不关 */
const beside = (d) => {
  let on = false; const out = (e) => { const r = d.getBoundingClientRect(); return e.target === d && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) }
  d.addEventListener('pointerdown', (e) => { on = out(e) }); d.addEventListener('click', (e) => { if (on && out(e) && !d.querySelector('.yy-drop[hidden]')) d.querySelector('.yy-x')?.click() })
}
/** 刚弹出来、手还在原处的那一下不算：连点两下“删除”，第二下别落在确认的那个按钮上 */
let poke = null; addEventListener('pointerdown', (e) => { poke = { x: e.clientX, y: e.clientY, t: performance.now() } }, true)
addEventListener('click', (e) => { const d = e.detail && e.target.closest?.('[data-gel]'), k = d?.knock; if (k && performance.now() - d.up < 700 && Math.hypot(e.clientX - k.x, e.clientY - k.y) < 40) { e.stopImmediatePropagation(); e.preventDefault() } }, true)
// ---------- 关之前 ----------
/** 工作台的弹窗是 React 的，怎么关写在各自里面。这里在最外头先看一眼：
 *  刚弹出来的一小会儿、手还在原处的那一下落在旁边的暗处，不算点旁边（连点两下“存为模板”，弹窗会一闪就没）；
 *  填过东西还没用上的（框上有 data-unsaved），按 Esc、点叉、点取消、点旁边，都先问一句 */
const NO = /^(取消|关闭|先不|Cancel|Close)$/, beside2 = (t) => (t?.matches?.('.modal-backdrop,.gen-backdrop') ? t.querySelector(':scope>[data-gel]') : null), stop = (e) => { e.stopImmediatePropagation(); e.preventDefault() }
const feet = (d) => $$(':scope>:is(.modal-foot,.modal-actions) .btn', d).filter((b) => NO.test(zh(b.textContent.trim()))), SHUT = ':is(.lora-chip-x,.mp-x,.yy-x,.link-btn):is([aria-label^="关"],[aria-label^="Close"])' /* 镜头弹窗头上的 ‹ › 也是这种小钮，那是挪镜头的，不算叉 */, shutter = (d) => d.querySelector(`:scope>:is(${HEAD},.yy-head) ${SHUT},:scope>.yy-x`) || feet(d)[0]
const unsaved = (d) => !d.sure && d.dataset.unsaved !== undefined && window.yyAsk
const leave = async (d) => { if (d.asking) return; d.asking = true; const stay = await window.yyAsk({ title: '刚才填的还没有保存', message: '现在关掉，写的字和放的图就没有了。', confirm: '接着填', cancel: '不保存，关掉', dismiss: true }); d.asking = false; if (!d.isConnected) return; if (stay === false) { d.sure = true; return shutter(d)?.click() } setTimeout(() => d.pen?.isConnected && !ranked().slice(-1).some((x) => x !== d) && d.pen.focus({ preventScroll: true }), 60) }
/** 有些格子是光标离开时才存的（镜头里发生什么、你的想法）：弹窗一收，格子跟着没了，光标算不上离开，字就悄悄丢了。收之前先让它离开 */
const rest = (d) => { const a = document.activeElement; if (a && d?.contains(a) && a.matches('input,textarea,[contenteditable=true]')) a.blur() }
/** 每个弹窗里，最后在哪一格写字 */
addEventListener('focusin', (e) => { if (e.target.matches?.('textarea,input:not([type=checkbox],[type=radio],[type=range],[type=color],[type=file]),[contenteditable=true]')) { const d = e.target.closest('[data-gel]'); if (d) d.pen = e.target } })
for (const t of ['pointerdown', 'mousedown', 'click']) addEventListener(t, (e) => {
  const d = beside2(e.target); if (d?.knock && performance.now() - d.up < 700 && Math.hypot(e.clientX - d.knock.x, e.clientY - d.knock.y) < 40) return stop(e)
  const top = ranked().at(-1); if (t === 'pointerdown' && (d || e.target.matches?.('.viewer-backdrop'))) { press(e.target, e); if (d === top && !unsaved(top)) rest(top) }
  if (!top || !unsaved(top)) return; const b = t === 'click' && e.target.closest?.('button')
  if (d === top) { stop(e); if (t === 'pointerdown') leave(top) } else if (b && (b === shutter(top) || feet(top).includes(b))) { stop(e); leave(top) }
}, true)
addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || e.isComposing) return; const all = ranked(), top = all.at(-1); if (!top) return
  if (top.tagName === 'DIALOG') return e.stopImmediatePropagation() // 选文件那一层，浏览器自己会关它；别让底下那层也听见
  if (document.querySelector('.voice-mic.on')) return; if (unsaved(top)) { stop(e); return leave(top) } if (top.querySelector('.mention-menu')) return /* 先收 @ 出来的单子 */; rest(top)
  if (all.length > 1 && (top.leave || shutter(top))) { stop(e); top.leave ? top.leave() : shutter(top).click() } // 每一层都在听 Esc：只收最上面这层，底下的留着
}, true)
function dress(d) {
  if (d.dataset.gel) return; d.up = performance.now(); d.knock = poke && d.up - poke.t < 1500 ? poke : null; const head = d.querySelector(`:scope>:is(${HEAD})`), k = kind(d), e = (k === 'b' && head?.querySelector(TITLE)) || d.querySelector(TITLE), t = zh((e?.textContent || d.getAttribute('aria-label') || '').trim()), at = PAGE[document.documentElement.dataset.page || document.body.dataset.page || document.querySelector('[data-page]')?.dataset.page] || ['sand', 'slate']
  const m = hit(MINE, t), n = !m && hit(MARK, t), fee = d.matches('.confirm:not(.danger)') && ((l) => l.find((x) => /费用|合计/.test(zh(x.firstElementChild?.textContent || ''))) || (l.length === 1 && l[0]))($$('.confirm-details>div', d).filter((x) => /费用|积分/.test(zh(x.textContent)))), [c, p] = d.matches('.danger') /* 找不回来的：红纸 */ ? ['red', m ? m[2] : 'ask-wall'] : fee || (d.matches('.confirm') && /用 .*积分|扣减/.test(zh(d.querySelector('.confirm-message')?.textContent || ''))) /* 要扣积分的那一步：蓝纸、红票卷，和网站一样 */ ? ['blue', 'ticket'] : d.matches('.render-popup') /* 正在做的和开拍的票一样是蓝纸，没做成的橙 */ ? (d.matches('.failed') ? ['orange', 'ask-wall'] : ['blue', 'reels']) : m ? [m[1], m[2]] : n ? [n[2], n[3]] : at
  if (fee) fee.dataset.fee = ''; d.dataset.gel = k; d.style.setProperty('--gel', GEL[c]); if (e && k !== 'c' && k !== 'r') { e.dataset.title = ''; size(d) }
  if (k === 'c') return d.querySelector('.compare-head')?.prepend(Object.assign(document.createElement('span'), { className: 'yy-tag', textContent: '对比' })); if (k === 'r') return
  if (k === 'b' && !head) d.dataset.bare = ''; (k === 'b' && head ? head : d).prepend(poster(STAND[p] ? p : 'slate')); if (k === 's' || k === 't') cross(d); else if (head) crossIn(d, head); if (d.tagName === 'DIALOG') beside(d)
}
/** 第二层推上来，底下那层退远一点；它露着的那条边上写着“回到这里”，点旁边就回去 */
const LIVE = '.modal-backdrop>:is(.modal,.shot-pop,.ready-card),.gen-backdrop>.gen-dialog,dialog[open]:is(.way,.yy-dlg)'
const ranked = () => { const z = (d) => (d.tagName === 'DIALOG' ? 1e6 : +getComputedStyle(d.parentElement).zIndex || 0); return $$(LIVE).map((d, i) => [d, z(d), i]).sort((a, b) => a[1] - b[1] || a[2] - b[2]).map((x) => x[0]) }
function stack() {
  const l = ranked(), n = l.length; veil(n > 0 || !!document.querySelector('.viewer-backdrop')); const W = innerWidth, R = Math.max(16, Math.min(20, 10.8 + W * 0.0036)), SC = [1, 0.94, 0.88]
  const slim = (d, w) => { if (w) { d.dataset.slim = ''; d.style.setProperty('--slim', `${w}px`) } else delete d.dataset.slim }; l.forEach((d) => slim(d))
  const put = (d, up, x, y) => { if (up) d.dataset.up = Math.min(up, 2); else delete d.dataset.up; d.style.setProperty('--st', `${up ? d.scrollTop : 0}px`) /* 滚动过的：压暗的那一层跟着挪 */; d.style.setProperty('--tx', `${x}px`); d.style.setProperty('--ty', `${y}px`); d.style.setProperty('--sc', SC[Math.min(up, 2)]) }
  l.forEach((d, i) => { const m = d.tagName === 'DIALOG' ? d : d.parentElement; if (i) m.dataset.next = ''; else delete m.dataset.next })
  if (n < 2) return l.forEach((d) => put(d, 0, 0, 0)); if (W <= 700) return l.forEach((d, i) => put(d, n - 1 - i, 0, (n - 1 - i) * -14))
  // 底下每一层露出来的那一条，刚好够看完它的标题（顶上一条那种，标题本来就露在上面）
  const show = l.map((d, i) => { const up = Math.min(2, n - 1 - i); if (!up) return d.offsetWidth; const t = d.querySelector('[data-title]'); if (!t || d.dataset.gel === 'b') return 9 * R; const g = document.createRange(); g.selectNodeContents(t); const at = d.getBoundingClientRect(); return Math.max(11 * R, (((g.getBoundingClientRect().right - at.left) * d.offsetWidth) / at.width + 1.75 * R) * SC[up]) })
  // 窗口不够宽：最前面那层收窄一点，让底下几层的标题露得完整；让到左边的几层，右头也别伸出窗口
  const need = show.slice(0, -1).reduce((a, b) => a + b, 0), room = W - 3 * R - need; if (room < show[n - 1] && room > 30 * R) { slim(l[n - 1], room); show[n - 1] = room }
  const fit = Math.min(1, (W - 3 * R - show[n - 1]) / Math.max(1, need)); let x = Math.max(1.5 * R, (W - need - show[n - 1]) / 2)
  l.forEach((d, i) => { const up = n - 1 - i, most = (W - 1.5 * R - x) / SC[Math.min(up, 2)]; if (up && d.offsetWidth > most) slim(d, most); put(d, up, x - (W - d.offsetWidth) / 2, 0); x += up ? show[i] * Math.max(0, fit) : 0 })
}
addEventListener('resize', stack)
/** 网站的顶栏和右边的助手在这个页面外头：弹窗开着时告诉它们一起暗下去；点了那边，等于点弹窗旁边（studio.js） */
const veil = (on) => { if (!!window.__yyVeil === on) return; window.__yyVeil = on; dispatchEvent(new Event('yy:veil')) }
window.__yyBeside = () => { const d = ranked().at(-1); if (d && !unsaved(d)) rest(d); if (!d) return document.querySelector('.viewer-close')?.click() /* 看大图的 */; if (performance.now() - d.up < 700 || d.querySelector('.yy-drop[hidden]') /* 正在传文件 */) return; unsaved(d) ? leave(d) : d.leave ? d.leave() : (shutter(d) || d.querySelector('.modal-foot .btn-primary'))?.click() }
narrow.addEventListener('change', () => { for (const d of $$('[data-gel=s],[data-gel=t]')) { d.dataset.gel = kind(d); size(d) } })

// ---------- 关着的下拉框 ----------
/** 没有脸也没有标识的选项：说的是什么事，配个图标和颜色。先看选项自己的字，再看这个框在问什么 */
const OPT = [
  [/^标准一套/, 'layers', 'violet'], [/^两人对话/, 'chat', 'rose'], [/^跟着动/, 'mover', 'teal'], [/^激烈动作/, 'spark', 'red'], [/^交代地点/, 'pin', 'teal'], [/^像被监视/, 'eye', 'blue'], [/^人物登场/, 'user', 'amber'], [/^两边同时/, 'frames', 'orange'], [/^舞蹈表演/, 'music', 'violet'], [/^六个角度/, 'camera', 'blue'], [/^绕着拍/, 'arcr', 'amber'], [/^故事六拍/, 'list', 'sand'], // 机位安排
  [/^固定/, 'tripod', 'sand'], [/^推近/, 'in', 'teal'], [/^拉远/, 'out', 'blue'], [/^左摇/, 'panl', 'violet'], [/^右摇/, 'panr', 'violet'], [/^左弧/, 'arcl', 'amber'], [/^右弧/, 'arcr', 'amber'], [/^左移/, 'movel', 'green'], [/^右移/, 'mover', 'green'], [/^手持/, 'hand', 'orange'],
  [/最新|最近/, 'clock', 'amber'], [/最早/, 'clock', 'blue'], [/名称|名字/, 'quote', 'green'], [/最多/, 'layers', 'violet'], [/最长/, 'timer', 'orange'], [/^(新建|新的|一条新|\+)|新剪辑|新项目/, 'plus', 'violet'], [/^(导演|director)/i, 'slate', 'amber'], [/美术/, 'palette', 'rose'], [/评审|审片/, 'eye', 'blue'], [/^剪辑/, 'scissors', 'violet'], [/锁定|录好/, 'lock', 'green'], [/样本|浏览器自带/, 'wave', 'teal'], [/脸和手|脸/, 'user', 'red'], [/^手 /, 'hand', 'red'], [/闪烁|细节/, 'target', 'orange'], [/建议/, 'layers', 'violet'], [/^\d+ 帧$/, 'timer', 'orange'],
  [/^\d+(\.\d+)? ?(秒|分钟|s)\b|^\d+ ?(秒|分钟)$/, 'timer', 'orange'], [/天$/, 'clock', 'blue'], [/^(中文|普通话|照原文|原文|.{1,6}语)(（.*）)?$|Mandarin/, 'globe', 'teal'],
]
const NAMED = [[/中的角色|哪个角色|谁/, 'user', 'red'], [/音色|声音|旁白|录音|voice/i, 'mic', 'amber'], [/歌|音乐|配乐|music|song/i, 'music', 'violet'], [/模型/, 'lens', 'blue'], [/字体|font/i, 'aa', 'sand'], [/运镜|机位|拍法|coverage/i, 'camera', 'teal'], [/语言|language/i, 'globe', 'teal'], [/免打扰/, 'moon', 'blue'], [/修复|问题/, 'target', 'orange'], [/项目/, 'film', 'orange'], [/剪辑/, 'scissors', 'violet'], [/镜头/, 'frames', 'teal'], [/截图|画面|图片/, 'image', 'rose'], [/时长|时间|几帧/, 'timer', 'orange'], [/步/, 'flag', 'amber'], [/谁|人|角色|演|属于/, 'user', 'red']]
const sign = (n) => () => { const e = document.createElement('i'), m = `var(--i-${n}) center/contain no-repeat`; e.className = 'ic'; e.style.cssText = `display:block;width:19px;height:19px;background:currentColor;-webkit-mask:${m};mask:${m}`; return e }
/** 字体：每一行用它自己写，左边一格写 Aa */
const KIN = { 'Playfair Display': 'Georgia,"Noto Serif SC",serif', Georgia: '"Noto Serif SC",serif', 'Bebas Neue': '"Barlow Condensed",Impact,sans-serif' }, type = (f) => `"${f}",${KIN[f] || 'system-ui,sans-serif'}`, aa = (f) => () => Object.assign(document.createElement('b'), { textContent: 'Aa', className: 'tx', style: `font-family:${type(f)};font-size:20px` })
const asks = (s) => zh(s.getAttribute('aria-label') || s.closest('label')?.firstChild?.textContent || s.previousElementSibling?.textContent || '')
const own = (x) => x.dataset.img || x.dataset.logo || brand(x.label)
/** 选中的那一项有画面的，框里左边也露着：人的脸、模型那家的标识、一格色纸加图标 */
function wear(s) {
  const l = [...s.options], by = hit(NAMED, asks(s)); for (const x of l) { if (own(x) || !x.label.trim()) continue; const m = hit(OPT, zh(x.label)) || (l.length < 15 && by); if (m?.[1] === 'aa') { if (!x.dataset.ff) { x.dataset.ff = type(x.value); x.dataset.ic = 'aa'; x.dataset.c = GEL.sand; x.lead = aa(x.value) } continue } if (m && x.dataset.ic !== m[1]) { x.dataset.ic = m[1]; x.dataset.c = GEL[m[2]]; x.lead = sign(m[1]) } }
  if (by) { s.lead = sign(by[1]); s.leadc = GEL[by[2]] } // 单子很长、一项项都没有画面的（48 个钟点）：只有框上和“现在用着”那一条放图标
  const x = s.selectedOptions[0], img = x?.dataset.img, logo = !img && (x?.dataset.logo || brand(x?.label || '')), ic = !img && !logo && x && !(s.offsetWidth && s.offsetWidth < 132) /* 窄的框先让字露全 */ && (x.dataset.ic || by?.[1]), face = img || logo || (ic ? `ic:${ic}` : ''); if ((s.dataset.face || '') === face) return; if (!face) { delete s.dataset.face; return } s.dataset.face = face
  const H = s.offsetHeight || 40, W = img ? Math.round(H * 1.2) : H, z = img ? 0 : Math.round(H * (ic ? 0.45 : 0.52)), put = (o) => { for (const k in o) s.style.setProperty(k, o[k]) }; put({ '--face': ic ? `var(--i-${ic})` : `url("${face}")`, '--fc': ic ? x.dataset.ic ? x.dataset.c : GEL[by[2]] : '#0d0d0d', '--cw': `${W}px`, '--fs': img ? `${W}px auto` : `${z}px`, '--fp': img ? '0 28%' : `${(H - z) / 2}px center` })
}

let later = 0
const sweep = () => { later = 0; for (const s of $$('select:not([multiple])')) wear(s) }
const soon = () => { later ||= setTimeout(sweep, 60) }
/** 提示条不盖住弹窗：上头有空就停在弹窗上面，没有空就停在那排按钮上面（网站的在 core.js 的 perch）。弹窗还在升上来的，停稳了再量一次 */
const FEET = ':is(.modal-foot,.modal-actions,.shot-pop-foot,.proj-cover-acts,.gen-foot,.craft-picker-foot,.wiz-ask-foot,.ready-actions)'; let still = 0
const perch = (again) => {
  const t = document.querySelector('.toast'); if (!t) return; if (again === true) { clearTimeout(still); still = setTimeout(perch, 360) }
  t.style.removeProperty('bottom'); const d = ranked().at(-1); if (!d) return; const a = t.getBoundingClientRect()
  const hits = (r) => r.height && r.top < a.bottom && r.bottom > a.top && r.left < a.right && r.right > a.left, box = d.getBoundingClientRect(), foot = $$(FEET, d).map((e) => e.getBoundingClientRect()).filter(hits)
  const y = hits(box) && box.top > a.height + 20 ? box.top : Math.min(...foot.map((r) => r.top)); if (y < innerHeight && y > a.height + 16) t.style.setProperty('bottom', `${Math.round(innerHeight - y + 10)}px`, 'important')
}
new MutationObserver((l) => {
  let box = false; for (const m of l) for (const n of [...m.addedNodes, ...m.removedNodes]) { if (n.nodeType !== 1) continue; if (n.matches('.toast')) queueMicrotask(perch); if (n.matches(BOX + ',.viewer-backdrop') || n.querySelector(BOX + ',.viewer-backdrop')) box = true; if (n.isConnected) { if (n.matches(BOX)) dress(n); for (const d of $$(BOX, n)) dress(d) } }
  if (l.some((m) => [...m.removedNodes].some((n) => n.nodeType === 1 && (n.matches(BOX + ',.modal-backdrop,.gen-backdrop,.viewer-backdrop') || n.querySelector(BOX))))) gone()
  for (const d of $$('[data-gel]')) size(d); if (box) { stack(); perch(true) } soon()
}).observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['data-img'] /* 人的脸晚一点才取到 */ })
for (const d of $$(BOX)) dress(d) /* 比这份脚本先出来的（无痕上锁的那一页，整页就这一张） */
document.addEventListener('change', soon, true); soon()
/** 换了页（多半是按了后退）：开着的弹窗、正问着的那一句跟着收，不留在别的页面上。刚弹出来的不算，那是跟着换页一起开的 */
let pageWas = document.documentElement.dataset.page; new MutationObserver(() => { const to = document.documentElement.dataset.page; if (to === pageWas) return /* 改窗口大小、转屏的时候也会把同一个页名重写一遍，不算换页 */; pageWas = to; const t = performance.now(); for (const d of ranked().reverse()) if (t - d.up > 400 && d.isConnected && !d.matches('.render-popup,.ready-card') /* 正在生成、做好了：不属于哪一页，开拍以后页面自己会跳 */) { d.sure = true; d.leave ? d.leave() : shutter(d)?.click() } }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-page'] })

// ---------- 菜单 ----------
/** 菜单里每一行左边的画面：这件事用哪样道具 */
const LOOK = [
  [/删除|拿掉|移除/, 'waste'], [/封面/, 'finder'], [/存成|文件/, 'shelf'], [/加到剪辑/, 'splice'], [/再做|照这个|做一个类似/, 'slate'], [/改编/, 'mixer'], [/念/, 'mic'], [/改画面/, 'rack'], [/重拍/, 'slate'], [/修.*帧|几帧/, 'watch'], [/往下拍/, 'reels'], [/下一个片段/, 'thread'], [/空隙/, 'patch'], [/配声音|声音/, 'mixer'], [/停顿/, 'mic'], [/画面轨|视频轨/, 'reels'],
]
/** 这几件小事用图标就够：在哪切、跳到哪儿 */
const SIGN = [[/所有轨道/, 'layers', 'violet'], [/切开/, 'scissors', 'violet'], [/剪掉播放头/, 'scissors', 'orange'], [/标记/, 'flag', 'amber'], [/新建剪辑|新剪辑/, 'plus', 'violet']]
const face = (t) => { const s = hit(SIGN, t), p = !s && hit(LOOK, t); return s ? { v: sign(s[1]), c: GEL[s[2]] } : p ? { v: () => crop(p[1]) } : {} }
/** 名字里认得出是哪家的模型：它的标识 */
const logo = (t) => ((u) => (u ? () => Object.assign(new Image(), { src: u, alt: '', className: 'logo' }) : sign('lens')))(brand(t))
/** at 是按钮，或者鼠标点的位置 {x, y}。items：[{label, hint, onClick, danger, disabled}]；'-' 是一道线；{divider, label} 后面那几项收进它的第二层；raw 是人自己起的名字，不翻译；x 是右头的小叉 */
function menu(at, items, name, gone, none) {
  const rows = []; let kids = null
  for (const it of items) {
    if (!it) continue; if (it === '-' || (it.divider && !it.label)) { kids = null; if (rows.length && !rows.at(-1).hr) rows.push({ hr: 1 }); continue }
    const t = it.raw ? it.label : zh(it.label).replace(/(…|\.{3})$/, ''); if (it.divider) { rows.push({ t, ...face(t), kids: (kids = []) }); continue }
    ;(kids || rows).push({ t, s: zh(it.hint || ''), red: it.danger, off: !!it.disabled, note: it.note, ...(it.raw ? { v: sign(it.x ? 'layers' : 'film'), c: GEL.violet } : it.note ? { v: sign('hand'), c: GEL.violet } : face(t)), f: it.onClick, ...(it.x ? { x: { t: zh(it.x.label), f: it.x.onClick } } : {}) })
  }
  let pin = null; if (!at.getBoundingClientRect) { pin = document.createElement('i'); pin.style.cssText = `position:fixed;left:${at.x}px;top:${at.y}px;width:1px;height:1px;pointer-events:none`; document.body.append(pin) }
  open({ at: pin || at, rows, role: 'menu', name: zh(name || ''), none: zh(none || ''), pick: (r) => r.f?.(), gone: () => { pin?.remove(); gone?.() } })
}
window.yyPop = { open, close, menu, logo, brand, sign }
setTimeout(() => (window.requestIdleCallback || setTimeout)(warm), 3000)
