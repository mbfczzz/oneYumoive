// 全站通用的下拉列表、菜单、日历和悬停提示，主站和工作台共用这一份。
// 页面里照常写 <select> 和 title，这里只接管“展开后的样子”：选中以后仍由原来的 <select> 发出 input 和 change。手指点的也一样，不弹手机自带的滚轮。
// 主站的“更多”菜单用 open()，选一段日期用 days()。
import './depth.js' // 卡片的纵深和光也跟着这一份走，主站和工作台都有
import './play.js' // 视频、音频的播放条也是
import './live.js' // 图背后有短片时让它活起来，也是
import { MARK, STAND, hit, whole } from './gel.js'
/** 手指点弹窗旁边：按下去弹窗就收了，松手那一下会落在底下的东西上，等于替人点了它；连点两下叉，第二下也一样。
 *  这一段要排在最前面（这份文件里别的监听都在它后头）。gone(e)：弹窗收了；press(host)：正按在弹窗旁边的暗处上 */
const hole = { t: -1e4, x: 0, y: 0, host: null, up: 0 }, down0 = { x: 0, y: 0 }
export const press = (host, e) => { hole.host = host; hole.up = 0; hole.x = e.clientX; hole.y = e.clientY }, gone = () => { hole.t = performance.now(); hole.x = down0.x; hole.y = down0.y }
for (const t of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'touchstart', 'touchend']) addEventListener(t, (e) => {
  const p = e.changedTouches?.[0] || e, now = performance.now(), near = Math.hypot(p.clientX - hole.x, p.clientY - hole.y) < 26
  if (t === 'pointerup' && hole.host) hole.up = now
  if (e.isTrusted && t !== 'pointerup' && t !== 'touchend' && near && ((hole.host && !hole.host.isConnected && (!hole.up || now - hole.up < 500)) || now - hole.t < 380 || (t === 'click' && e.detail > 1 && now - hole.t < 700))) { e.stopImmediatePropagation(); if (e.cancelable) e.preventDefault(); if (t === 'click') hole.host = null; return }
  if (t === 'pointerdown') { down0.x = p.clientX; down0.y = p.clientY; hole.host = null }
}, { capture: true, passive: false })
const el = (t, c, text) => { const e = document.createElement(t); if (c) e.className = c; if (text != null) e.textContent = text; return e }
const svg = (d, s = 16) => { const e = el('span', 'i'); e.innerHTML = `<svg viewBox="0 0 16 16" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`; return e }
const OK = 'M3.4 8.5l3 3 6.2-7', GO = 'M6 3.500 10.500 8 6 12.500', BACK = 'M10 3.500 5.500 8 10 12.500', SHUT = 'M4 4l8 8M12 4l-8 8', FIND = 'M7 12A5 5 0 107 2a5 5 0 000 10zM10.600 10.600L14 14'
const CSS = `
:host{all:initial;position:fixed;inset:0;width:auto;height:auto;margin:0;padding:0;border:0;background:none;overflow:visible;color:#fff;font:15px/1.4 "YY Sign","Noto Sans SC","PingFang SC","Microsoft YaHei","Noto Sans CJK SC",system-ui,sans-serif;-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale;
--k:var(--who,var(--gel,#e5d6b6));--ink:#0b0b0b;--s1:#1a1a1a;--s2:#2b2b2b;--go:cubic-bezier(.2,.8,.2,1);--drop:0 36px 70px -14px #000d,0 8px 22px #0007}
*{box-sizing:border-box;margin:0}button,input{font:inherit;color:inherit;background:none;border:0;padding:0;outline:0}button{cursor:pointer;text-align:inherit}.i,.ic{display:inline-flex;flex:none}
.dim{position:absolute;inset:0;background:#00000061;animation:fade .18s}@keyframes fade{from{opacity:0}}
/* 一条胶片：每行左边一格画面，贴边到底 */
.lv{--c:initial;position:absolute;isolation:isolate;display:flex;flex-direction:column;background:var(--s1);border-radius:8px;box-shadow:var(--drop);animation:pull .24s var(--go)}
@keyframes pull{from{clip-path:inset(var(--gt,0) 0 var(--gb,60%) 0 round 8px)}to{clip-path:inset(-90px -90px -140px -90px round 8px)}}
.ls{position:relative;flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;outline:0;border-radius:inherit;scrollbar-width:thin;scrollbar-color:#4a4a4a #0000}
.lv.more .ls{-webkit-mask:linear-gradient(#000 calc(100% - 54px),#0003);mask:linear-gradient(#000 calc(100% - 54px),#0003)}
.gl{position:absolute;z-index:0;left:0;right:0;top:0;height:0;background:#343434;transition:transform .16s var(--go),height .16s var(--go);pointer-events:none}.gl.red{background:#4a2420}
.o{--h:46px;--f:46px;scroll-margin-bottom:58px;position:relative;z-index:1;display:grid;grid-template-columns:var(--f) minmax(0,1fr) auto;align-items:center;min-height:var(--h);color:#e8e8e8;text-decoration:none;cursor:pointer;user-select:none;-webkit-user-select:none}
.lv:not(.pics) .o{grid-template-columns:minmax(0,1fr) auto}
.big .o{--h:64px;--f:86px;transition:grid-template-columns .2s var(--go)}.big .o.a:not(.s){--f:108px}
.mid .o{--h:50px;--f:84px;transition:grid-template-columns .2s var(--go)}.mid .o.a{--f:104px}
.v{align-self:stretch;position:relative;display:grid;place-items:center;margin:1px 0;overflow:hidden;background:#0d0d0d;color:var(--ink)}.o:first-of-type .v{margin-top:0}
.v .face{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:50% 25%}.v .logo{width:25px;height:25px;object-fit:contain}.big .v .logo{width:32px;height:32px}.v.ic{background:color-mix(in srgb,var(--c,#9a9a9a) 22%,#151515);color:var(--c,#cfcfcf);transition:background .14s,color .14s}:is(.o.a,.o.open) .v.ic{background:var(--c,var(--k));color:var(--ink)}.v .crop{position:absolute;inset:0;background-repeat:no-repeat;filter:brightness(1.35)}.v.tx{background:#2b2b2b;color:var(--c,#e5d6b6);font-size:17px;font-weight:700}
.t{min-width:0;padding:8px 14px}.t b{display:block;font-weight:500;overflow-wrap:anywhere}.t .q1{text-indent:-.42em}.t small{display:block;margin-top:1px;font-size:13px;color:#a6a6a6;overflow-wrap:anywhere}.thin .t{display:flex;align-items:baseline;gap:14px}.thin .t small{margin:0 0 0 auto;white-space:nowrap}
.x{display:grid;place-items:center;align-self:stretch;width:42px;color:#a6a6a6}.x:hover{background:#ff7161;color:#0b0b0b}.m{margin-right:14px;visibility:hidden}.o.s .m,.o.k .m{visibility:visible}
.o.a{color:#fff}
/* 选着的那一行整条变成色纸 */
.o.s{background:var(--sel,var(--c,var(--k)));color:var(--ink)}.o.s b{font-weight:700}.o.s small{color:#0b0b0bb8}.o.s .v{margin:0}.o.s :is(.v.ic,.v.tx){background:#0b0b0b;color:var(--sel,var(--c,var(--k)))}
.o.red{color:#ff8f80}.o.red .v.ic{background:#ff7161;color:var(--ink)}.o.d{color:#7d7d7d;cursor:default}.o.d .v{filter:grayscale(1) brightness(.6)}.o.note{background:#0f0f0f;color:var(--k)}.o.note small{color:#ccc}.o.note .v{filter:none}
.g{position:relative;z-index:1;padding:13px 14px 7px;font-size:13px;color:#a6a6a6}.hr{position:relative;z-index:1;height:7px;background:#0e0e0e}.n{padding:26px 18px;color:#a6a6a6;text-align:center}
/* 长的：现在用着的摆在最上面，底下先找 */
.gate{display:grid;grid-template-columns:62px minmax(0,1fr) 46px;align-items:center;min-height:66px;background:var(--k);color:var(--ink);border-radius:8px 8px 0 0}.gate.bare{grid-template-columns:minmax(0,1fr) 46px}.gate .v{align-self:stretch;margin:0;border-radius:8px 0 0 0;background:#0b0b0b;color:var(--k)}.gate .v .logo{width:32px;height:32px}.gate b{display:block;padding-left:15px;font-size:18px;line-height:1.3;font-weight:700}.gate small{display:block;padding-left:15px;font-size:13px;font-weight:500;color:#0b0b0bb8}.gate .i{justify-self:center;rotate:180deg}
.gate~.ls .o.s{background:none;color:var(--c,var(--k))}.gate~.ls .o.s.a{background:none}.gate~.ls .o.s small{color:#a6a6a6}.gate~.ls .o.s .v{margin:1px 0}.gate~.ls .o.s:not(.a) :is(.v.ic,.v.tx){background:color-mix(in srgb,var(--c,var(--k)) 22%,#151515)}
.q{display:flex;align-items:center;gap:11px;flex:none;height:48px;padding:0 15px;background:#101010;color:#a6a6a6}.lv>.q:first-child{border-radius:8px 8px 0 0}.q input{flex:1;min-width:0;height:100%;color:#fff;font-size:15px;caret-color:var(--k)}.q input::placeholder{color:#8f8f8f}.q small{font-size:13px}
/* 从哪一行接出去的，那一行和第二条是同一块料子，别的都退暗 */
.lv.back .o:not(.open) .v{filter:brightness(.7)}.lv.back .o:not(.open):not(.s){color:#8f8f8f}.lv.back .o.s:not(.open){filter:brightness(.72)}.lv.back .gl{opacity:0!important}
.o.open{background:var(--s2);color:#fff}.o.open.s{background:var(--s2);color:#fff}.o.open.s small{color:#c4c4c4}.o.open .v.ic{background:var(--c,var(--k));color:var(--ink)}
.sub{background:var(--s2);border-radius:0 8px 8px 8px;animation:out .22s var(--go)}.sub.amid{border-radius:8px}.sub .gl{background:#454545}.sub.lf{border-radius:8px 0 8px 8px;animation-name:outl}
@keyframes out{from{clip-path:inset(var(--y,0) 100% var(--yb,60%) 0)}to{clip-path:inset(-90px -90px -140px 0)}}@keyframes outl{from{clip-path:inset(var(--y,0) 0 var(--yb,60%) 100%)}to{clip-path:inset(-90px 0 -140px -90px)}}
.sub:not(.lf)::before,.sub:not(.lf)::after{content:"";position:absolute;right:100%;width:10px;height:10px}.sub:not(.lf)::before{top:calc(var(--y) - 10px);background:radial-gradient(circle at 0 0,#0000 9.500px,var(--s2) 10px)}.sub:not(.lf)::after{top:calc(var(--y) + var(--h));background:radial-gradient(circle at 0 100%,#0000 9.500px,var(--s2) 10px)}.sub.flush::before{display:none}
/* 菜单顶上的封面和三格 */
.cover{position:relative;display:flex;flex-direction:column;justify-content:flex-end;flex:none;min-height:118px;padding:0 16px 12px;background:#0d0d0d center 32%/cover;border-radius:8px 8px 0 0;overflow:hidden}.cover::before{content:"";position:absolute;inset:0;background:linear-gradient(#0000 15%,var(--s1))}.cover b,.cover small{position:relative}.cover b{font-size:18px;font-weight:700;line-height:1.35;overflow-wrap:anywhere}.cover small{font-size:13px;color:#ccc}.cover.plain{min-height:0;padding-top:16px;background:none}.cover.plain::before{display:none}
.trio{position:relative;z-index:1;display:grid;grid-template-columns:repeat(3,1fr);gap:2px;padding-bottom:7px;background:#0e0e0e}.trio .o{display:flex;flex-direction:column;align-items:stretch;min-height:0;background:var(--s1);text-align:center}.trio .v{height:62px;flex:none;margin:0}.trio .t{padding:8px 4px 10px}.trio .t b{font-size:14px}.trio .m{display:none}.trio .o.a .t{background:#343434}
.top{position:relative;display:flex;align-items:center;flex:none;height:60px;padding:0 6px 0 20px;border-radius:14px 14px 0 0;overflow:hidden;background:var(--k);color:var(--ink);font-size:20px}.top .crop{position:absolute;right:58px;top:50%;translate:0 -50%;background-repeat:no-repeat;filter:drop-shadow(-6px 3px 0 #0002)}.top b{position:relative}.top.plain{background:var(--s1);color:#fff;box-shadow:inset 0 -1px 0 #0e0e0e}.top.plain .nav{color:#ccc}.top b{flex:1;min-width:0;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.nav{display:grid;place-items:center;position:relative;width:48px;height:48px;color:var(--ink)}
/* 日历：左边一张小海报写着现成的几段，右边两个月 */
.cal{display:grid;grid-template-columns:210px auto;border-radius:8px;overflow:hidden;background:linear-gradient(90deg,#090909 0 150px,var(--s1) 330px)}.quick{position:relative;z-index:0;display:flex;flex-direction:column;padding:0 0 178px;min-height:404px}.quick button:first-child{height:44px}.quick::before{content:"";position:absolute;z-index:-2;inset:0 0 27%;background:var(--k)}.quick::after{content:"";position:absolute;z-index:-1;left:calc(210px + (-1.2 - .781*30)*11.500px);bottom:calc(27% - 4*11.500px - (.5625 - .465)*30*11.500px);width:calc(30*11.500px);aspect-ratio:16/9;background:url(/img/cut/watch.webp?v=1) center/100% 100% no-repeat;filter:drop-shadow(-14px 8px 0 #0003);pointer-events:none}
.quick button{display:flex;align-items:center;justify-content:space-between;height:36px;padding:0 14px 0 18px;color:var(--ink);font-size:15px;font-weight:600}.quick button:hover{background:#0b0b0b1f}.quick button .i{visibility:hidden}.quick button.on{background:linear-gradient(90deg,#0d0d0d,var(--s1));color:#fff}.quick button.on .i{visibility:visible}
.body{display:flex;flex-direction:column;min-width:0}.foot{order:-1;padding:20px 26px 0}.span{display:flex;align-items:baseline;gap:14px;font-size:21px;font-weight:700}.span small{margin-left:auto;font-size:14px;font-weight:400;color:#ccc}
.months{position:relative;display:flex;gap:30px;padding:16px 26px 22px}.month h4{height:36px;display:grid;place-items:center;font-size:16px;font-weight:600}.days{display:grid;grid-template-columns:repeat(7,43px)}.wk{height:30px;display:grid;place-items:center;font-size:13px;color:#a6a6a6}
.day{position:relative;height:44px;margin:1px 0;display:grid;place-items:center;font-variant-numeric:tabular-nums}.day:hover:not(:disabled){background:#3a3a3a}.day:disabled{color:#5e5e5e;cursor:default}.day.in{background:color-mix(in srgb,var(--k) 26%,#101010)}.day.in:hover{background:color-mix(in srgb,var(--k) 45%,#101010)}.day:is(.from,.to){background:var(--k)!important;color:var(--ink);font-weight:700}.day.now::after{content:"";position:absolute;bottom:5px;width:14px;height:2px;background:currentColor}
.turn{position:absolute;z-index:2;top:16px;display:grid;place-items:center;width:36px;height:36px;border-radius:4px;color:#ccc}.turn.l{left:26px}.turn.r{right:26px}.turn:hover:not(:disabled){background:#333;color:#fff}.turn:disabled{opacity:.3;cursor:default}
/* 取色 */
.tint{width:276px;padding:16px;outline:0}.chips2{display:grid;grid-template-columns:repeat(6,1fr);gap:4px}.chips2 button{aspect-ratio:1;display:grid;place-items:center;border-radius:4px;background:var(--c);color:#fff;transition:transform .12s}.chips2 button:hover{transform:scale(1.08)}.chips2 .i{visibility:hidden}.chips2 .pale{color:#0b0b0b}.chips2 .on{outline:2px solid #fff;outline-offset:2px}.chips2 .on .i{visibility:visible}
.pan{position:relative;height:130px;margin:14px 0 12px;border-radius:4px;background:linear-gradient(#0000,#000),linear-gradient(90deg,#fff,#0000),var(--hue);cursor:crosshair;touch-action:none}.pan .dot{position:absolute;width:16px;height:16px;margin:-8px;border:2px solid #fff;border-radius:50%;box-shadow:0 0 0 1px #0008;pointer-events:none}
.hue{appearance:none;display:block;width:100%;height:14px;border-radius:4px;background:linear-gradient(90deg,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)}.hue::-webkit-slider-thumb{appearance:none;width:8px;height:22px;border-radius:3px;background:#fff;box-shadow:0 0 0 2px #0b0b0b}.hue::-moz-range-thumb{width:8px;height:22px;border:0;border-radius:3px;background:#fff;box-shadow:0 0 0 2px #0b0b0b}.hexr{display:flex;align-items:center;gap:10px;margin-top:14px}.now2{width:40px;height:40px;border-radius:4px}.hex{flex:1;min-width:0;height:40px;padding:0 12px;border-radius:4px;background:#0d0d0d;font-variant-numeric:tabular-nums}
.w{display:block;position:absolute;inset:0;color:#fff;font:400 15px/1.4 "YY Sign","Noto Sans SC","PingFang SC","Microsoft YaHei","Noto Sans CJK SC",system-ui,sans-serif;text-align:left;text-indent:0;letter-spacing:normal;text-transform:none;white-space:normal;visibility:visible;cursor:default}.w.out{transition:opacity .11s;opacity:0;pointer-events:none}:is(.o,button,input):focus-visible{outline:2px solid #fff;outline-offset:-2px}.q input:focus-visible{outline:0}
/* 手机：从底下升起来，第二条从右边推进来 */
.sheet .dim{background:#000000a8}.sheet .lv{left:0!important;right:0;top:auto!important;bottom:0;width:100%!important;max-width:none!important;max-height:calc(100dvh - 60px)!important;border-radius:14px 14px 0 0;animation:lift .28s var(--go)}@keyframes lift{from{transform:translateY(100%)}}.sheet .sub .top{border-radius:14px 14px 0 0}.sheet .sub{animation:push .26s var(--go);background:#242424;min-height:var(--mh,0)}@keyframes push{from{transform:translateX(100%)}}.sheet .sub::before,.sheet .sub::after{display:none!important}.sheet .top .nav:first-child{margin:0 8px 0 -12px}
.sheet .o{--h:58px;--f:58px}.sheet .big .o,.sheet .big .o.a:not(.s){--h:76px;--f:112px}.sheet .ls{border-radius:0;padding-bottom:env(safe-area-inset-bottom)}.sheet .o b{font-size:16px}.sheet .gate{border-radius:14px 14px 0 0}.sheet .q input{font-size:16px}
.sheet.out{transition:none;opacity:1}.sheet.out .lv{transform:translateY(100%);transition:transform .2s ease-in}.sheet.out .dim{opacity:0;transition:opacity .2s}
.sheet .cal{grid-template-columns:1fr;border-radius:0}.sheet .quick{flex-direction:row;overflow-x:auto;min-height:0;padding:0;background:var(--k);scrollbar-width:none}.sheet .quick::before,.sheet .quick::after{display:none}.sheet .quick button{flex:none;gap:8px;height:46px}.sheet .quick button:not(.on) .i{display:none}.sheet .quick button.on{background:#0d0d0d}.sheet .months{justify-content:center;padding:10px 16px 26px}.sheet .days{grid-template-columns:repeat(7,minmax(40px,1fr))}.sheet .month{width:100%}.sheet .day{height:46px}.sheet .turn{top:10px}.sheet .turn.l{left:16px}.sheet .turn.r{right:16px}.sheet .tint{width:auto}
/* 大窗口里弹窗的内容是放大过的（popin.css），从里头打开的也大一档 */
.lg{font-size:17px}.lg .o{--h:54px;--f:54px}.lg .big .o{--h:74px;--f:100px}.lg .big .o.a:not(.s){--f:124px}.lg .mid .o{--h:58px;--f:98px}.lg .mid .o.a{--f:120px}.lg .t small{font-size:15px}.lg .q{height:54px}.lg .q input{font-size:17px}.lg .gate b{font-size:20px}
@media(prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}`
const coarse = matchMedia('(pointer:coarse)'), narrow = () => innerWidth < 600
/** 老一点的浏览器没有“浮在最上面”这一层：普通地方靠叠放次序盖住；弹窗里头盖不住，那里的下拉就用它自带的 */
const TOP = 'showPopover' in HTMLElement.prototype
let now = null, id = 0
/** 上一下是鼠标、手指点的：这样选完，原来那个框上不画焦点框；按了键、离开了再说 */
let hand = false
addEventListener('pointerdown', () => { hand = true }, true); addEventListener('keydown', (e) => { hand = false; delete e.target?.dataset?.quiet }, true); addEventListener('focusout', (e) => { delete e.target?.dataset?.quiet }, true)

// ---------- 从 <select> 里看出有哪些可选的 ----------
/** 一行：t 文字，s 后半截的说明，v 画面（图、标识、图标，要用的时候才做），c 颜色，off 不能选，kids 第二层，x {t, f} 右头那个小叉（比如删掉这一条），i 第几个选项 */
const rowOf = (x, sel, deep) => { const text = (deep && x.dataset.short) || x.label.trim(), cut = /^\d+ · /.test(text) ? -1 : text.indexOf(' · '); return { t: cut > 0 ? text.slice(0, cut) : text, s: x.dataset.say || (cut > 0 ? text.slice(cut + 3) : ''), v: lead(text, x) || x.lead, c: x.dataset.c, ff: x.dataset.ff, off: x.disabled || !!x.parentNode.disabled, on: x.index === sel.selectedIndex, i: x.index } }
function rowsOf(sel) {
  const live = (x) => !x.hidden && (x.label.trim() || x.value), all = [...sel.options].filter(live), groups = [...sel.children].filter((x) => x.tagName === 'OPTGROUP'), deep = groups.length > 0 && (sel.dataset.deep != null || all.length > 10), out = []
  for (const x of sel.children) {
    if (x.tagName !== 'OPTGROUP') { if (live(x)) out.push(rowOf(x, sel)); continue }
    const kids = [...x.children].filter(live).map((y) => rowOf(y, sel, deep)); if (!kids.length) continue; for (const y of kids) if (!y.v && (y.v = lead('', x) || x.lead)) y.c ||= x.dataset.c // 自己没有画面的，用上一层的
    if (deep) out.push({ t: x.label, s: kids.find((y) => y.on)?.t || x.dataset.say || '', v: lead('', x) || x.lead, c: x.dataset.c, on: kids.some((y) => y.on), kids }); else out.push({ g: x.label }, ...kids)
  }
  return out
}
/** 没有另外给画面的：认得出是哪一家的模型，用它自己的标识 */
const BRAND = [[/happy\s?wan/i, 'happywan.svg'], [/kling|可灵/i, 'kling.svg'], [/seedance|seedream|seed[ -]?audio|\bsd[ ._-]?\d|doubao|豆包|即梦/i, 'bytedance.svg'], [/pixverse/i, 'pixverse.svg'], [/\bwan\b|万相/i, 'wan.webp'], [/hailuo|minimax|海螺/i, 'minimax.svg'], [/vidu/i, 'vidu.svg'], [/hunyuan|混元/i, 'hunyuan.svg'], [/qwen|千问/i, 'qwen.svg'], [/sora|gpt|openai|dall/i, 'openai.svg'], [/veo|imagen|gemini/i, 'google.svg'], [/nano\s?banana/i, 'nanobanana.svg'], [/flux/i, 'flux.svg'], [/grok/i, 'grok.svg'], [/runway/i, 'runway.svg'], [/luma/i, 'luma.svg'], [/pika/i, 'pika.svg'], [/midjourney/i, 'midjourney.svg'], [/recraft/i, 'recraft.svg'], [/ideogram/i, 'ideogram.svg'], [/stable|stability/i, 'stability.svg']]
const pic = (src, c) => () => { const e = el('img', c); e.src = src; e.alt = ''; return e }
/** 名字里认得出是哪一家的：它的标识在哪 */
export const brand = (t) => ((m) => (m ? `/img/brand/${m[1]}` : ''))(BRAND.find(([re]) => re.test(t)))
const lead = (t, x) => (x?.dataset.img ? pic(x.dataset.img, 'face') : x?.dataset.logo ? pic(x.dataset.logo, 'logo') : ((u) => u && pic(u, 'logo'))(brand(t) || (x?.dataset.ic ? '' : brand(x?.value || ''))))

/** 这个下拉框叫什么：它自己的名字，或者外面那行字（去掉里头的选项，不然会把一项项全念出来） */
const called = (s) => { const a = s.getAttribute('aria-label'); if (a) return a; const l = s.labels?.[0]?.cloneNode(true); if (l) for (const e of l.querySelectorAll('select,input,button')) e.remove(); return l?.textContent.trim().slice(0, 40) || '选项' }

// ---------- 开、关、摆 ----------
/** 刚选完、刚收起来：双击的第二下会落在它底下的东西上（底下可能正好是“配音”），等于替人点了它。半秒里、同一个地方的不算；点旁边收起来的短一点，人家也许就是要接着点那儿 */
let tap = null, spot = null
const hush = (e) => { if (spot && performance.now() - spot.t < spot.ms && (e.detail > 1 || Math.hypot(e.clientX - spot.x, e.clientY - spot.y) < 26)) { e.stopImmediatePropagation(); e.preventDefault() } }
for (const t of ['pointerdown', 'mousedown', 'click', 'dblclick']) addEventListener(t, hush, true)
addEventListener('pointerdown', (e) => { tap = { x: e.clientX, y: e.clientY, t: performance.now() } }, true)
export function close(back = true) {
  const o = now; if (!o) return; now = null; tell(false); if (tap && performance.now() - tap.t < 700) spot = { ...tap, t: performance.now(), ms: o.chose ? 500 : 330 }; clearInterval(o.t); clearTimeout(o.wait); o.at.removeAttribute('data-open'); if (o.at.tagName !== 'SELECT') o.at.setAttribute('aria-expanded', 'false')
  const gone = () => o.host.remove(), quiet = matchMedia('(prefers-reduced-motion:reduce)').matches; if (quiet) gone(); else { o.wrap.classList.add('out'); setTimeout(gone, o.sheet ? 200 : 110) }
  if (back && o.at.isConnected) { if (hand) o.at.dataset.quiet = ''; o.at.focus({ preventScroll: true }) } o.gone?.()
}
/** o：at 挂在谁下面；rows 有哪些，none 一个都没有时说什么；name 叫什么；role listbox 或 menu；pick(哪一行) 点了以后；gone 收起来以后；body 不是一列字的（日历），直接给一块内容 */
export function open(o) {
  if (now) { const same = now.at === o.at; close(); if (same) return }
  const host = el('yy-pop'), root = host.attachShadow({ mode: 'open' }), wrap = el('div', 'w'); wrap.lang = 'zh-CN' /* 上面 all:initial 把语言也清了，不写回来“户”“角”会用日文的字形 */; host.setAttribute('popover', 'manual'); root.append(el('style', '', CSS), wrap)
  now = { ...o, role: o.role || 'listbox', host, root, wrap, lv: [], sheet: coarse.matches || narrow(), open: Date.now() }; if (now.sheet) wrap.classList.add('sheet'); else if (innerWidth >= 2100 && o.at.closest?.('dialog')) wrap.classList.add('lg'); const dim = el('div', 'dim'); dim.addEventListener('pointerdown', (e) => e.preventDefault()); dim.addEventListener('click', () => Date.now() - now?.open > 250 && close(false)); dim.addEventListener('contextmenu', (e) => (e.preventDefault(), close(false))); wrap.append(dim) // 点外面只是收起来，不落到底下的东西上
  if (TOP) { (o.at.closest('dialog[open]') || o.at.parentNode).append(host); const z = host.currentCSSZoom || 1; if (z !== 1) host.style.zoom = 1 / z /* 挂在放大了的一块里：位置是照窗口量的，自己不能再放大一遍 */; host.showPopover() } else { host.removeAttribute('popover'); host.style.zIndex = 2147483647; document.body.append(host) } o.at.setAttribute('data-open', ''); if (o.at.tagName !== 'SELECT') o.at.setAttribute('aria-expanded', 'true')
  host.addEventListener('click', (e) => { if ((e.ctrlKey || e.metaKey) && e.composedPath().some((x) => x.href)) return close(false); e.preventDefault(); e.stopPropagation() }) // 可能放在 <label> 里：点它不该再触发一次原控件
  const who = o.at.closest?.('.pl') && getComputedStyle(o.at).getPropertyValue('--who').trim(); if (who) wrap.style.setProperty('--sel', who) // 台词里的语言、语气、语速：选着的那行用这个说话人的颜色
  host.addEventListener('pointermove', track); for (const t of ['keydown', 'keypress', 'keyup']) host.addEventListener(t, (e) => e.stopPropagation()) // 在里头打字，页面的快捷键不算（剪辑台上按退格会删掉片段）
  add(o.rows, null); if (!now) return
  now.t = setInterval(() => { if (now && (!now.at.isConnected || !now.host.isConnected)) close(false) }, 300); tell(true)
}
/** 工作台在框里：开着菜单，告诉外面的顶栏、助手一起暗一点（studio.js） */
const tell = (on) => { if (window !== window.top) { window.__yyDim = on; dispatchEvent(new Event('yy:veil')) } }
/** 摆在哪。选一项的：选着的那一行正好留在原来那个框的位置上，胶片从这一格往上下展开；菜单、日历挂在按钮下面，放不下就往上。第二层从那一行旁边接出去，右边放不下就放左边。手机上由样式管 */
function place(L) {
  const o = now; if (!o) return; const W = innerWidth, H = innerHeight, e = L.e, M = 10; if (o.sheet) { if (L.n) e.style.setProperty('--mh', `${o.lv[0].e.offsetHeight}px`); return }
  if (!L.n) {
    const r = (o.at.closest?.('.pl') || o.at).getBoundingClientRect() /* 带图标的小框，从图标那一格算起 */, hang = o.role === 'menu' || !!o.body; if (r.bottom < 0 || r.top > H || !r.width) return close(false); e.style.maxHeight = ''; e.style.minWidth = `${Math.max(o.body ? 0 : r.width + (L.big ? 12 : 0), o.body ? 0 : L.big ? 250 : 190)}px`; e.style.maxWidth = `${Math.min(o.body ? 900 : 460, W - 2 * M)}px`
    const top = L.find ? r.top + r.height / 2 - 33 : 0, on = L.rows.find((x) => x.on), max = hang ? H - 2 * M : Math.min(720, H - 2 * M), all = e.scrollHeight; let y, h = Math.min(all, max)
    if (hang) { const below = H - r.bottom - M - 6, above = r.top - M - 6, up = below < Math.min(h, 320) && above > below; y = Math.max(M, Math.min(!o.body && up ? r.top - h - 6 : r.bottom + 6, H - M - h)); e.style.setProperty('--gt', up ? '60%' : 0); e.style.setProperty('--gb', up ? 0 : '60%') } else {
      const at = L.find ? 0 : on ? on.e.offsetTop + on.e.offsetHeight / 2 : 23, mid = r.top + r.height / 2; const end = on && !L.find ? on.e.offsetTop + on.e.offsetHeight : 0, s = Math.max(0, Math.min(end + (end > all - 4 ? 0 : 58) - h, all - h)) /* 选着的那一行要整行露出来，底下的渐变也不盖它 */; y = L.find ? top : mid - at + s; const lift = Math.max(M, Math.min(y, H - M - h)); if (!L.find && on) L.ls.scrollTop = s + Math.max(0, lift - y); y = lift; const g = Math.max(0, r.top - y); e.style.setProperty('--gt', `${g}px`); e.style.setProperty('--gb', `${Math.max(0, h - g - r.height)}px`)
    }
    e.style.maxHeight = `${h}px`; const w = e.offsetWidth, x = o.right || (!hang && w > r.width + 40 && r.left + r.width / 2 > W * 0.62) ? r.right - w + (L.big && !hang ? 6 : 0) : L.big && !hang ? r.left - 6 : r.left; e.style.left = `${Math.max(M, Math.min(x, W - M - w))}px`; e.style.top = `${y}px`; return
  }
  const p = o.lv[L.n - 1].e.getBoundingClientRect(), r = L.up.e.getBoundingClientRect(), on = L.rows.find((x) => x.on); e.style.maxHeight = `${Math.min(560, H - 2 * M)}px`; e.style.minWidth = `${L.big ? 240 : 180}px`; e.style.maxWidth = `${Math.min(420, W - 2 * M)}px`; const w = e.offsetWidth, h = e.offsetHeight, right = p.right + w <= W - M, top = Math.max(M, Math.min(r.top - (on ? Math.min(on.e.offsetTop, h - r.height) : 0), H - M - h)), y = r.top - top
  e.style.left = `${right ? p.right : Math.max(M, p.left - w)}px`; e.style.top = `${top}px`; e.classList.toggle('lf', !right); e.classList.toggle('flush', y < 9); e.classList.toggle('amid', y > 9); for (const [k, v] of [['--y', y], ['--h', r.height], ['--yb', Math.max(0, h - y - r.height)]]) e.style.setProperty(k, `${v}px`)
}
/** 加一层。up 是从哪一行展开的 */
function add(rows, up) {
  const o = now, n = o.lv.length, e = el('div', `lv${n ? ' sub' : ''}`), L = { e, up, n, rows: [], i: -1, all: rows }; if (n) o.lv[n - 1].e.classList.add('back'); o.lv.push(L); if (up?.c) e.style.setProperty('--k', up.c)
  if (o.sheet) head(L); if (!n && o.body) { e.append(o.body(e)); o.wrap.append(e); place(L); e.querySelector('[autofocus]')?.focus(); return }
  if (!n && o.cover) { const c = el('div', `cover${o.cover.img ? '' : ' plain'}`); if (o.cover.img) c.style.backgroundImage = `url(${o.cover.img})`; c.append(el('b', '', o.cover.t)); if (o.cover.s) c.append(el('small', '', o.cover.s)); e.append(c) }
  if (!n && o.role === 'listbox' && (rows.length > 12 || flat(rows).length > 30)) finder(L)
  const ls = (L.ls = el('div', 'ls')); ls.tabIndex = -1; ls.setAttribute('role', o.role); ls.setAttribute('aria-label', up ? up.t : o.name || '选项'); ls.addEventListener('scroll', () => more(L), { passive: true }); e.append(ls); o.wrap.append(e); fill(L); place(L); if (now !== o) return
  aim(L, Math.max(L.rows.findIndex((r) => r.on), (up ? !hand : o.role !== 'menu') ? L.rows.findIndex((r) => !r.off) : -1), !!L.find || n > 0 || o.sheet); focus(L)
}
/** 左边那一格画面：图、标识、图标（图标那一格是整块色纸） */
const cell = (r) => { const v = r.v && r.v(); if (!v) return null; const p = el('span', `v${v.classList.contains('ic') || v.tagName === 'svg' ? ' ic' : v.classList.contains('tx') ? ' tx' : ''}`); if (r.c) p.style.setProperty('--c', r.c); p.append(v); return p }
const flat = (rows) => rows.flatMap((r) => (r.kids ? r.kids.map((k) => ({ ...k, s: k.s || r.t })) : r.t ? [r] : []))
const focus = (L) => (L.find || L.ls)?.focus({ preventScroll: true })
/** 问的是什么，抬头上摆哪样道具（弹窗那张表里没有的） */
const ASK = [[/语气|说什么话|方言|语言|谁来说|说话人/, 0, 0, 'mic'], [/时间|日期|语速|多长|几点/, 0, 0, 'watch'], [/排序|先后|顺序/, 0, 0, 'splice'], [/类型|种类/, 0, 0, 'shelf'], [/结果|状态/, 0, 0, 'sheet'], [/运镜|机位/, 0, 0, 'arc'], [/字体/, 0, 0, 'story']]
/** 手机上：每一层头上写着在选什么，第二层有返回 */
function head(L) {
  const h = el('header', 'top'), b = el('button', 'nav'); b.type = 'button'; b.setAttribute('aria-label', L.up ? '返回' : '关闭'); b.append(svg(L.up ? BACK : SHUT, 18)); b.addEventListener('click', () => (L.up ? drop(L.n) : close(false))); const s = flat(L.all).find((r) => r.on), hue = now.wrap.style.getPropertyValue('--sel') || s?.c, m = !L.up && (hit(ASK, now.name || '') || hit(MARK, now.name || '')), p = !L.up && now.role !== 'menu' && (m?.[3] || 'slate'); if (now.role === 'menu') h.classList.add('plain'); else if (hue && !L.up) L.e.style.setProperty('--k', hue); if (p) h.append(whole(STAND[p] ? p : 'slate', 118, 48)); h.append(...(L.up ? [b, el('b', '', L.up.t)] : [el('b', '', now.name || '选一个'), b])); L.e.append(h)
}
function finder(L) {
  const all = flat(L.all), on = all.find((r) => r.on); if (on && !now.sheet) { const g = el('div', 'gate'), own = on.v ? on : { ...on, v: now.at.lead, c: now.at.leadc }, v = cell(own), t = el('div'); if (own.c) g.style.setProperty('--k', own.c); t.append(el('b', '', on.t), el('small', '', on.s ? `现在用着，${on.s}` : '现在用着')); g.append(...(v ? [v] : []), t, svg('M4 6 8 10 12 6', 18)); g.classList.toggle('bare', !v); g.addEventListener('click', () => close()); L.e.append(g) }
  const q = el('div', 'q'), f = (L.find = el('input')); f.placeholder = `在 ${all.length} 个里找`; f.setAttribute('aria-label', '搜索选项'); f.setAttribute('role', 'combobox'); f.setAttribute('aria-expanded', 'true')
  const hunt = () => { drop(1); fill(L, f.value); place(L); aim(L, L.rows.findIndex((r) => !r.off), true) }; f.addEventListener('input', (e) => e.isComposing || hunt()); f.addEventListener('compositionend', hunt) // 拼音没选成字的时候不找
  q.append(svg(FIND, 16), f); L.e.append(q)
}
function fill(L, q = '') {
  const o = now, words = q.trim().toLowerCase(), near = (r) => { const t = r.t.toLowerCase(); return t === words ? 0 : t.startsWith(words) ? 1 : t.includes(words) ? 2 : (r.s || '').toLowerCase().includes(words) ? 3 : 9 }, rows = words ? flat(L.all).map((r) => [near(r), r]).filter(([n]) => n < 9).sort((a, b) => a[0] - b[0]).map(([, r]) => r) : L.all, menu = o.role === 'menu', glide = el('i', 'gl'), bare = new Map() /* 没有画面的那几行 */; L.ls.replaceChildren(glide); L.glide = glide; L.rows = []; let trio = null
  for (const r of rows) {
    if (r.hr) { L.ls.append(el('div', 'hr')); continue } if (r.g) { L.ls.append(el('div', 'g', r.g)); continue }
    const k = L.rows.length, e = el(r.href ? 'a' : 'div', `o${r.on ? ' s' : ''}${r.off ? ' d' : ''}${r.red ? ' red' : ''}${r.kids ? ' k' : ''}${r.note ? ' note' : ''}`), t = el('span', 't'), v = cell(r); e.id = `o${++id}`; e.setAttribute('role', menu ? 'menuitem' : 'option'); if (!menu) e.setAttribute('aria-selected', String(!!r.on)); if (r.off) e.setAttribute('aria-disabled', 'true'); if (r.kids) { e.setAttribute('aria-haspopup', o.role); e.setAttribute('aria-expanded', 'false') } if (r.c) e.style.setProperty('--c', r.c); if (r.href) { e.href = r.href; e.tabIndex = -1 }
    if (v) e.append(v); else bare.set(e, r.t)
    t.append(el('b', '', r.t)); if (r.ff) t.firstChild.style.fontFamily = r.ff; if (r.s) t.append(el('small', /^[“「]/.test(r.s) ? 'q1' : '', r.s)) /* 引号打头的往左挂出半个字，字才对得齐 */; e.append(t); if (r.x) { const b = el('button', 'x'); b.type = 'button'; b.tabIndex = -1; b.setAttribute('aria-label', r.x.t); b.append(svg(SHUT, 14)); b.addEventListener('click', (x) => { x.stopPropagation(); x.preventDefault(); close(); r.x.f() }); e.append(b) } else { e.append(svg(r.kids ? GO : OK)); e.lastChild.classList.add('m') }
    e.addEventListener('click', (x) => !(r.href && (x.ctrlKey || x.metaKey)) && (r.kids && !words ? enter(L, k) : choose(L, k))); L.rows.push({ ...r, e }); if (r.tile) { if (!trio) L.ls.append((trio = el('div', 'trio'))); trio.append(e) } else { trio = null; L.ls.append(e) }
  }
  if (!L.rows.length) L.ls.append(el('div', 'n', words ? '没有找到，换个词试试' : o.none || '还没有可选的内容'))
  more(L); const pics = L.rows.some((r) => r.v); if (pics) for (const [e, t] of bare) e.prepend(el('span', 'v tx', [...t][0])); /* 别人都有画面，它写第一个字，不空着 */ L.big = !words && L.rows.some((r) => !r.tile && r.e.querySelector('.face,.crop')); L.e.classList.toggle('pics', pics); L.e.classList.toggle('big', L.big && !menu); L.e.classList.toggle('mid', L.big && menu); L.e.classList.toggle('thin', !L.big && !!L.find)
}
/** 底下还有没露出来的：那一头淡下去，看得出能滚 */
const more = (L) => requestAnimationFrame(() => L.e.classList.toggle('more', L.ls.scrollHeight - L.ls.scrollTop - L.ls.clientHeight > 10))
/** 指着哪一行：底色滑过去。展开着第二层的，换到别的行就收起来 */
function aim(L, i, scroll) {
  const o = now, r = L.rows[i]; L.i = r ? i : -1; L.rows.forEach((x, k) => x.e.classList.toggle('a', k === i)); (L.find || L.ls).setAttribute('aria-activedescendant', r?.e.id || '')
  if (r) { if (scroll) r.e.scrollIntoView({ block: 'nearest' }); L.glide.style.cssText = r.tile ? 'opacity:0' : `transform:translateY(${r.e.offsetTop}px);height:${r.e.offsetHeight}px`; L.glide.classList.toggle('red', !!r.red) } else L.glide.style.height = 0
}
/** 收掉第 n 层往后的 */
function drop(n) { const o = now; if (!o) return; while (o.lv.length > n) { const L = o.lv.pop(); L.e.remove(); if (L.n) o.lv[L.n - 1].e.classList.remove('back'); L.up?.e.setAttribute('aria-expanded', 'false'); L.up?.e.classList.remove('open') } if (n > 0 && o.lv[n - 1]) focus(o.lv[n - 1]) }
function enter(L, i) { const o = now, r = L.rows[i]; if (!r?.kids || r.off) return; if (o.lv[L.n + 1]?.up === r) return; drop(L.n + 1); aim(L, i); r.e.setAttribute('aria-expanded', 'true'); r.e.classList.add('open'); add(r.kids, r) }
function choose(L, i) { const o = now, r = L.rows[i]; if (!r || r.off || (o.sheet && Date.now() - o.open < 420) /* 手机上刚升起来：连点两下，第二下不替他选 */) return; if (r.kids) return enter(L, i); o.chose = true; close(); o.pick(r) }

// ---------- 鼠标 ----------
/** 斜着往第二层去的时候，会擦过别的行：朝着它走就先不换，等一小会儿 */
let last = [0, 0]
function track(e) {
  const o = now; if (!o || o.sheet || e.pointerType === 'touch') return; const p = [e.clientX, e.clientY], hit = e.composedPath().find((x) => x.classList?.contains('o')), L = o.lv.find((x) => x.rows.some((r) => r.e === hit)), was = last; last = p; if (!hit || !L) return
  const i = L.rows.findIndex((r) => r.e === hit), next = o.lv[L.n + 1]; if (i === L.i && (!L.rows[i].kids || next)) { clearTimeout(o.wait); o.aim = null; return }
  const go = () => { o.aim = null; if (now !== o) return; if (next && next.up !== L.rows[i]) drop(L.n + 1); if (L.rows[i].off) return aim(L, -1); aim(L, i); if (L.rows[i].kids) o.wait = setTimeout(() => now === o && L.i === i && enter(L, i), 70) }
  clearTimeout(o.wait); if (next && toward(was, p, next.e.getBoundingClientRect())) o.wait = setTimeout(go, 260); else go()
}
const toward = (a, b, r) => { const right = r.left >= a[0] - 4, x = right ? r.left : r.right, dx = b[0] - a[0]; if (right ? dx <= 0 : dx >= 0) return false; const at = (y) => (y - a[1]) / (x - a[0] || 1), k = (b[1] - a[1]) / dx; return k >= Math.min(at(r.top - 12), at(r.bottom + 12)) && k <= Math.max(at(r.top - 12), at(r.bottom + 12)) }

// ---------- 键盘 ----------
function key(e) {
  const o = now, L = o.lv.at(-1); if (o.body) { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close() } else o.key?.(e); return }
  e.stopImmediatePropagation(); const n = L.rows.length, step = (d) => { let i = L.i < 0 && d < 0 ? 0 : L.i; for (let k = 0; k < n; k++) { i = (i + d + n) % n; if (!L.rows[i].off) return aim(L, i, true) } }, side = !L.find || !L.find.value
  const act = { ArrowDown: () => step(1), ArrowUp: () => step(-1), PageDown: () => aim(L, Math.min(n - 1, L.i + 8), true), PageUp: () => aim(L, Math.max(0, L.i - 8), true), Enter: () => choose(L, L.i), Escape: () => (L.n ? drop(L.n) : close()), Tab: () => close(), ...(L.rows[L.i]?.x ? { Delete: () => { const { x } = L.rows[L.i]; close(); x.f() } } : {}), ...(side && L.rows[L.i]?.kids ? { ArrowRight: () => enter(L, L.i) } : {}), ...(L.n ? { ArrowLeft: () => drop(L.n) } : {}) }[e.key]
  if (act) { e.preventDefault(); return act() } if (L.find) return
  if (e.key === ' ') { e.preventDefault(); return choose(L, L.i) } if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); return aim(L, e.key === 'Home' ? 0 : n - 1, true) }
  if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) { const k = e.key.toLowerCase(), at = (f) => L.rows.findIndex((r, j) => f(j) && r.t.toLowerCase().startsWith(k)), i = at((j) => j > L.i), j = i >= 0 ? i : at(() => true); if (j >= 0) aim(L, j, true) }
}

// ---------- 日历 ----------
const two = (n) => String(n).padStart(2, '0'), ymd = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`, day = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d) }, plus = (s, n) => { const d = day(s); d.setDate(d.getDate() + n); return ymd(d) }, say = (s) => { const d = day(s); return `${d.getMonth() + 1} 月 ${d.getDate()} 日` }
/** 选一段日子：先点头一天，再点最后一天，点完就用上。o：at 挂在谁下面，from to 现在的，max 最晚到哪天，quick 现成的几段 [[名字, 代号, 是不是现在这一段]]，pick(从, 到, 代号) */
export function days(o) {
  const today = ymd(new Date()), max = o.max || today; let a = o.from || today, b = o.to || a, half = false /* 点了头一天，等最后一天 */, over = '', at = b
  const month = (d) => d.slice(0, 7), shift = (m, n) => ymd(new Date(+m.slice(0, 4), +m.slice(5) - 1 + n, 1)).slice(0, 7), wide = () => !(coarse.matches || narrow()); let view = wide() ? shift(month(b), -1) : month(b)
  const box = el('div', 'cal'), side = el('div', 'quick'), main = el('div', 'months'), line = el('div', 'span')
  const done = (x, y) => { close(); o.pick(x, y) }, tap = (s) => { at = s; if (!half) { a = b = s; half = true; over = ''; paint(); return } half = false; const [x, y] = s < a ? [s, a] : [a, s]; done(x, y) }
  const range = () => (half && over ? (over < a ? [over, a] : [a, over]) : [a, b])
  const paint = () => { const [x, y] = range(); for (const e of main.querySelectorAll('.day')) { const s = e.dataset.d; e.classList.toggle('in', s > x && s < y); const no = !o.from && !half; e.classList.toggle('from', s === x && !no); e.classList.toggle('to', s === y && !no); e.classList.toggle('one', x === y && s === x); e.setAttribute('aria-pressed', String(s === x || s === y)); e.tabIndex = s === at ? 0 : -1 } const n = Math.round((day(y) - day(x)) / 864e5) + 1; line.replaceChildren(el('b', '', !o.from && !half ? '先点第一天，再点最后一天' : x === y ? say(x) : `${say(x)} 到 ${say(y)}`), el('small', '', half ? '再点最后一天' : o.from ? `一共 ${n} 天` : '')) }
  const grid = (m) => {
    const e = el('div', 'month'), first = day(`${m}-01`), lead = (first.getDay() + 6) % 7, count = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate(), g = el('div', 'days'); e.append(el('h4', '', `${first.getFullYear()} 年 ${first.getMonth() + 1} 月`)); for (const w of '一二三四五六日') g.append(el('span', 'wk', w)); for (let i = 0; i < lead; i++) g.append(el('i'))
    for (let i = 1; i <= count; i++) { const s = `${m}-${two(i)}`, x = el('button', `day${s === today ? ' now' : ''}`, String(i)); x.type = 'button'; x.dataset.d = s; x.disabled = s > max; x.setAttribute('aria-label', say(s)); x.addEventListener('click', () => tap(s)); x.addEventListener('pointerenter', () => { if (half) { over = s; paint() } }); g.append(x) } e.append(g); return e
  }
  const draw = () => { const l = wide() ? [view, shift(view, 1)] : [view], nav = (d, dir) => { const x = el('button', `turn ${d}`); x.type = 'button'; x.setAttribute('aria-label', dir < 0 ? '上个月' : '下个月'); x.append(svg(dir < 0 ? BACK : GO, 18)); x.disabled = dir > 0 && l.at(-1) >= month(max); x.addEventListener('click', () => { view = shift(view, dir); draw() }); return x }; main.replaceChildren(nav('l', -1), ...l.map(grid), nav('r', 1)); paint() }
  const move = (n) => { const s = plus(at, n); if (s > max) return; at = s; const l = wide() ? [view, shift(view, 1)] : [view]; if (!l.includes(month(s))) { view = month(s) < l[0] ? month(s) : wide() ? shift(month(s), -1) : month(s); draw() } if (half) over = at; paint(); main.querySelector(`[data-d="${at}"]`)?.focus() }
  for (const [t, k, on] of o.quick || []) { const e = el('button', on ? 'on' : ''); e.type = 'button'; e.append(el('span', '', t), svg(OK)); e.addEventListener('click', () => { close(); o.pick('', '', k) }); side.append(e) }
  const foot = el('div', 'foot'); foot.append(line); const body = el('div', 'body'); body.append(main, foot); if (o.quick?.length) box.append(side); box.append(body); draw()
  open({ at: o.at, name: o.name || '选一段日期', rows: [], body: () => box, key: (e) => { const n = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, PageUp: -30, PageDown: 30 }[e.key]; if (n) { e.preventDefault(); e.stopImmediatePropagation(); move(n) } } }); main.querySelector(`[data-d="${at}"]`)?.focus({ preventScroll: true })
}

// ---------- 取色 ----------
const TINT = [['#ffffff', '#d9d9d9', '#a6a6a6', '#6b6b6b', '#2b2b2b', '#000000'], ['#eebb5e', '#f39d5e', '#f47c6e', '#ee9bb7', '#b99ee9', '#79b8ed'], ['#72d0d0', '#8cd697', '#e5d6b6', '#f4ecdc', '#f7e27a', '#ff7161'], ['#7a4a12', '#8a3b1e', '#8f2430', '#7b2a5c', '#4b2f8a', '#1f4e8c'], ['#17636b', '#24663a', '#5a5230', '#c81e1e', '#e8590c', '#1c7ed6']], hex = (v) => /^#?[\da-f]{6}$/i.test(v.trim()) && `#${v.trim().replace('#', '').toLowerCase()}`
const hsv = (c) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255), x = Math.max(r, g, b), d = x - Math.min(r, g, b), h = !d ? 0 : x === r ? ((g - b) / d + 6) % 6 : x === g ? (b - r) / d + 2 : (r - g) / d + 4; return [h * 60, x ? d / x : 0, x] }
const rgb = ([h, s, v]) => `#${[5, 3, 1].map((n) => { const k = (n + h / 60) % 6; return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255).toString(16).padStart(2, '0') }).join('')}`
/** 选一种颜色：现成的色纸，或者自己在色盘上点、填编号。边选边生效 */
function colors(at) {
  let c = hex(at.value) || '#ffffff', p = hsv(c); const box = el('div', 'tint'), chips = el('div', 'chips2'), pan = el('div', 'pan'), dot = el('i', 'dot'), hue = el('input', 'hue'), row = el('div', 'hexr'), now2 = el('i', 'now2'), f = el('input', 'hex')
  const write = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set // 工作台是 React 写的：直接写 at.value，它当没变过，选了不生效
  const put = (v, from) => { c = v; if (from !== 'pan') p = hsv(v); write.call(at, v); for (const t of ['input', 'change']) at.dispatchEvent(new Event(t, { bubbles: true })); draw(from) }
  const draw = (from) => { pan.style.setProperty('--hue', rgb([p[0], 1, 1])); dot.style.left = `${p[1] * 100}%`; dot.style.top = `${(1 - p[2]) * 100}%`; dot.style.background = now2.style.background = c; if (from !== 'hue') hue.value = p[0]; if (from !== 'hex') f.value = c; for (const b of chips.children) b.classList.toggle('on', b.dataset.c === c) }
  for (const x of TINT.flat()) { const b = el('button'); b.type = 'button'; b.dataset.c = x; b.style.setProperty('--c', x); if (hsv(x)[2] > 0.72 && hsv(x)[1] < 0.75) b.className = 'pale' /* 浅的格子，勾用黑的 */; b.setAttribute('aria-label', x); b.append(svg(OK)); b.addEventListener('click', () => put(x)); chips.append(b) }
  const drag = (e) => { const r = pan.getBoundingClientRect(), k = (v) => Math.max(0, Math.min(1, v)); p = [p[0], k((e.clientX - r.left) / r.width), 1 - k((e.clientY - r.top) / r.height)]; put(rgb(p), 'pan') }
  pan.append(dot); pan.addEventListener('pointerdown', (e) => { pan.setPointerCapture(e.pointerId); drag(e) }); pan.addEventListener('pointermove', (e) => e.buttons && drag(e)); hue.type = 'range'; hue.min = 0; hue.max = 359; hue.setAttribute('aria-label', '色相'); hue.addEventListener('input', () => { p = [+hue.value, p[1] || 0.6, p[2] || 0.8]; put(rgb(p), 'pan') })
  f.maxLength = 7; f.setAttribute('aria-label', '颜色编号'); f.addEventListener('input', () => { const v = hex(f.value); if (v) put(v, 'hex') }); f.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault() /* 不然同一下回车又把它点开 */; close() } }); row.append(now2, f); box.append(chips, pan, hue, row); box.tabIndex = -1; box.setAttribute('autofocus', '') /* 打开就进来：按 Esc 收得起来 */; draw()
  open({ at, name: at.getAttribute('aria-label') || '选一种颜色', rows: [], body: () => box })
}

// ---------- 接管页面里的 <select> 和取色框 ----------
const mine = (e) => { const s = e.target?.closest?.('select:not([multiple]),input[type=color]'); return s && (TOP || !s.closest('dialog')) ? s : null }, can = (s) => !(s.size > 1 && s.tagName === 'SELECT') && !s.disabled && !s.closest('fieldset:disabled')
function drop1(sel) {
  if (sel.tagName === 'INPUT') return colors(sel)
  open({ at: sel, name: called(sel), rows: rowsOf(sel), pick: (r) => { if (sel.selectedIndex === r.i) return; sel.selectedIndex = r.i; for (const t of ['input', 'change']) sel.dispatchEvent(new Event(t, { bubbles: true })) } })
}
addEventListener('mousedown', (e) => { if (now && e.composedPath().includes(now.host)) return; const s = mine(e); if (now) close(false); if (!s || e.button || !can(s)) return; e.preventDefault(); drop1(s); const t = Date.now(); if (s.closest('label')) addEventListener('click', (x) => { if (Date.now() - t < 700 && !x.composedPath().includes(now?.host)) x.preventDefault() }, { capture: true, once: true }) /* 放在 <label> 里的：抬手这一下，浏览器会把焦点又给回原来的框，搜索就打不进字 */ }, true)
addEventListener('click', (e) => { if (mine(e)?.type === 'color') { e.preventDefault(); if (!now && can(e.target)) colors(e.target) } }, true) // 点它旁边的字，浏览器也会去开自带的取色器
// 手指点的：在抬手那一下拦住，浏览器就不会再弹它自己的滚轮
let tapAt = null
addEventListener('touchstart', (e) => { const t = e.touches[0]; tapAt = e.touches.length === 1 && mine(e) ? [t.clientX, t.clientY] : null }, { passive: true, capture: true })
addEventListener('touchend', (e) => { const t = e.changedTouches[0], s = mine(e); if (s && tapAt && Math.hypot(t.clientX - tapAt[0], t.clientY - tapAt[1]) < 10) { e.preventDefault(); if (can(s)) drop1(s) } tapAt = null }, { passive: false, capture: true })
addEventListener('keydown', (e) => { if (e.isComposing) return; if (!now) { const s = mine(e); if (s && can(s) && [' ', 'Enter', 'ArrowDown', 'ArrowUp'].includes(e.key) && !e.ctrlKey && !e.metaKey) { e.preventDefault(); e.stopImmediatePropagation(); drop1(s) } return } if (e.composedPath().includes(now.host) || now.at === document.activeElement) key(e) }, true)
addEventListener('yy:shut', () => now && close()) // 按了后退：先收菜单
addEventListener('scroll', (e) => { if (now && !e.composedPath().includes(now.host)) now.lv.forEach(place) }, true); addEventListener('resize', () => now && (now.sheet ? 0 : now.lv.forEach(place))); addEventListener('blur', () => now && (window !== window.top || document.activeElement?.tagName === 'IFRAME') && close(false)) // 点到框外面去了（工作台嵌在网站里，或者反过来）

// ---------- 悬停提示 ----------
const TIP = `:host{all:initial;position:fixed;inset:auto;margin:0;padding:0;border:0;background:none;pointer-events:none;overflow:visible}div{position:relative;max-width:280px;padding:7px 12px;border-radius:4px;background:var(--t);-webkit-font-smoothing:antialiased;box-shadow:0 12px 28px -8px #000c;color:#0b0b0b;font:600 13.5px/1.5 "YY Sign","Noto Sans SC","PingFang SC","Microsoft YaHei","Noto Sans CJK SC",system-ui,sans-serif;white-space:pre-line;overflow-wrap:anywhere;animation:in .15s cubic-bezier(.2,.8,.2,1)}div::after{content:"";position:absolute;left:var(--x,50%);bottom:100%;border:6px solid #0000;border-bottom-color:var(--t);border-top:0;transform:translateX(-50%)}.up::after{bottom:auto;top:100%;border:6px solid #0000;border-top-color:var(--t);border-bottom:0}@keyframes in{from{opacity:0;transform:translateY(4px)}}@media(prefers-reduced-motion:reduce){div{animation:none}}`
let tip = null, held = null, wait = 0, still = false // 刚点过、鼠标还没动：页面在光标底下换了，不弹提示
function hide() {
  clearTimeout(wait); tip?.remove(); tip = null
  if (held) { if (!held.e.hasAttribute('title')) held.e.setAttribute('title', held.t); held = null }
}
function show(e, t) {
  if (!e.isConnected || !t.trim()) return
  const r = e.getBoundingClientRect(), root = (tip = el('yy-tip')).attachShadow({ mode: 'open' })
  tip.setAttribute('popover', 'manual'); tip.setAttribute('aria-hidden', 'true'); const box = el('div', '', t); box.lang = 'zh-CN'; const hue = getComputedStyle(e); tip.style.setProperty('--t', (hue.getPropertyValue('--who') || hue.getPropertyValue('--gel')).trim() || '#e5d6b6'); root.append(el('style', '', TIP), box); document.body.append(tip); if (TOP) tip.showPopover(); else { tip.removeAttribute('popover'); tip.style.zIndex = 2147483647 }
  const w = tip.offsetWidth, h = tip.offsetHeight, up = r.bottom + h + 14 > innerHeight
  const x = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 8)); tip.style.left = `${x}px`; tip.style.top = `${up ? Math.max(8, r.top - h - 9) : r.bottom + 9}px`; box.classList.toggle('up', up); box.style.setProperty('--x', `${Math.max(12, Math.min(w - 12, r.left + r.width / 2 - x))}px`)
}
function over(e, ms) {
  const t = e.target.closest?.('[title]'); if (held && held.e.contains(e.target)) return
  hide(); if (!t || still || coarse.matches || /^(IFRAME|OPTION)$/.test(t.tagName) || !(t instanceof HTMLElement)) return
  const text = t.getAttribute('title'); if (!text) return
  held = { e: t, t: text }; t.removeAttribute('title'); wait = setTimeout(() => held?.e === t && show(t, text), ms)
}
addEventListener('pointerover', (e) => over(e, 420), true)
document.documentElement.addEventListener('pointerleave', hide)
addEventListener('pointermove', (e) => { if (still && (e.movementX || e.movementY)) { still = false; over(e, 420) } }, true)
addEventListener('pointerdown', () => { still = true; clearTimeout(wait); tip?.remove(); tip = null }, true)
addEventListener('scroll', hide, true); addEventListener('blur', hide)
