// 各页都要用的小东西
const { BASE } = require('../config')
/** 眼前这一页上的 pop 组件。对话框、菜单、短提示都由它画，不用微信自带的 */
const here = () => { const l = getCurrentPages(), p = l[l.length - 1]; return p && p.selectComponent && p.selectComponent('#pop') }
/** 键盘开着没有（Agent 那一页自己记着，别的页听微信说） */
let kb = 0; if (wx.onKeyboardHeightChange) wx.onKeyboardHeightChange((r) => { kb = r.height })
const typing = () => { const l = getCurrentPages(), p = l[l.length - 1]; return kb > 0 || !!(p && p.data && p.data.kb) }
/** 胶囊按钮的下沿：弹层、短提示都不钻到它底下 */
const roof = () => { const t = top(); return t.bar + t.h + 6 }
/** 短提示。说完就换了页的，跟到新的那一页上去，把剩下的时间说完。tone：ok 办好了，bad 出错了 */
let saying = 0
const toast = (title, ms, tone) => {
  const text = String(title), end = Date.now() + (ms || Math.min(4000, 1400 + text.length * 90)), my = ++saying
  const on = (was) => { const p = here(), left = end - Date.now(); if (my !== saying || left < 200) return; if (p && p !== was) p.hint(text, left, tone, layers.size || typing() ? roof() : 0); setTimeout(() => on(p || was), 120) }; on(null)
}
/** 问一句：确定返回 true。o：tone red 是删掉、停掉这类事；ic 图标；pic 说的就是哪一张 */
const ask = (title, content, yes, no, o) => { const p = here(); return p ? p.open({ title, content, yes: yes || '确定', no: no || '取消', ...(o || {}) }) : new Promise((ok) => wx.showModal({ title, content, confirmText: yes || '确定', cancelText: no || '取消', confirmColor: '#111111', cancelColor: '#666666', success: (r) => ok(!!r.confirm), fail: () => ok(false) })) /* 页面还没画出来 */ }
const tell = (title, content, o) => { const p = here(); return p ? p.open({ title, content, yes: '知道了', ...(o || {}) }) : new Promise((ok) => wx.showModal({ title, content, showCancel: false, confirmText: '知道了', confirmColor: '#111111', success: () => ok(), fail: () => ok() })) }
/** 一张菜单：list 是 [{ t 文字, s 说明, i 图标, red }]。返回点了第几个，没点是 -1 */
const menu = (title, list, o) => { const p = here(); return p ? p.open({ title, list, ...(o || {}) }) : Promise.resolve(-1) }
/** 等一等：盖住整页。传空的收起来：收的是当初盖上去的那一页，不是眼前这一页 */
let waiting = null
const busy = (text) => { const p = text ? here() : null; if (waiting && waiting !== p) waiting.busy(''); waiting = p; if (p) p.busy(text) }
/** 说得长的用对话框，短的闪一下：闪的那种最多两行，再长就看不全 */
const note = (m, tone) => (m.length > 18 ? tell(tone === 'bad' ? '没有成功' : '说一声', m, tone === 'bad' ? { ic: 'i-alert' } : {}) : toast(m, 0, tone))
/** 出错了 */
const oops = (e) => note((e && e.message) || String(e), 'bad')
/** 大约还要多久 */
const spell = (ms) => { const s = Math.max(1, Math.round(ms / 1000)); return s < 60 ? `${Math.ceil(s / 10) * 10} 秒` : `${Math.ceil(s / 60)} 分钟` }
const two = (n) => (n < 10 ? '0' + n : '' + n)
/** 什么时候。brief：地方窄的，不是今天的只写日子 */
const when = (t, brief) => { const d = new Date(t), gap = Date.now() - t; if (gap < 60000) return '刚刚'; if (gap < 3600000) return `${Math.floor(gap / 60000)} 分钟前`; if (gap < 86400000 && new Date().getDate() === d.getDate()) return `今天 ${two(d.getHours())}:${two(d.getMinutes())}`; return `${d.getMonth() + 1} 月 ${d.getDate()} 日${brief ? '' : ` ${two(d.getHours())}:${two(d.getMinutes())}`}` }
const SHAPE = { '9:16': '竖屏', '16:9': '横屏', '1:1': '方形' }
/** 顶上留多高：状态栏、右上角胶囊按钮。自己画标题的几页要用 */
function top() {
  const w = wx.getWindowInfo(), m = wx.getMenuButtonBoundingClientRect(), bar = w.statusBarHeight || 20
  const ok = m && m.height > 0 && m.top >= bar - 8
  return { bar, h: ok ? (m.top - bar) * 2 + m.height : 44, side: ok ? w.windowWidth - m.left : 96, width: w.windowWidth, height: w.windowHeight }
}
/** 标签栏盖在页面上面，弹层的遮罩压不住它：有弹层开着就收起来，最后一层关掉再放出来 */
const TABS = ['pages/home/home', 'pages/create/create', 'pages/agent/agent', 'pages/mine/mine'], tabbed = () => { const l = getCurrentPages(), p = l[l.length - 1]; return !!p && TABS.includes(p.route) }
const layers = new Set(); let under = null
const cover = (who, on) => { if (on) { wx.hideKeyboard({ fail() {} }) /* 键盘开着的话先收掉，不然弹层整个躲在它后面 */; layers.add(who); if (!under) { const l = getCurrentPages(); under = l[l.length - 1]; if (under) under.setData({ locked: true }) /* 页面上的 page-meta 认它：后面的不跟着滚 */ } } else { layers.delete(who); if (!layers.size && under) { under.setData({ locked: false }); under = null } } bar() }
/** 四个标签页每次露出来都对一遍：弹层关掉的那一下正好跳去了别的页，标签栏当时放不出来，回来时补上 */
const bar = () => { if (tabbed()) wx[layers.size ? 'hideTabBar' : 'showTabBar']({ animation: false, fail() {} }) }
/** 人物照片怎么放进格子：r 是照片的高是宽的几倍，box 是格子的。比格子瘦高的从顶上露起，别把头切掉；横的、矮的铺满，不留黑 */
const fit = (r, box) => (r && r >= box - 0.01 ? 'widthFix' : 'aspectFill')
/** 去下一页。手快连点两下的，只开一页 */
let left = 0
const go = (url) => { const t = Date.now(); if (t - left < 800) return; left = t; wx.navigateTo({ url }) }
/** 页面一下子换了样子：紧跟着的第二下不落在新出来的东西上（选了种类，第二下正好点中一种风格；去掉一张图，后面那张正好挪过来） */
const calm = (page) => {
  const off = () => { clearTimeout(page.ct); page.setData({ still: false }) }; clearTimeout(page.ct); page.setData({ still: true }); page.ct = setTimeout(off, 1500)
  setTimeout(() => page.setData({ still: true }, () => { clearTimeout(page.ct); page.ct = setTimeout(off, 350) }), 0) // 慢的手机上新样子要画一会儿：画出来了再开始数
}
/** 转发出去的那张卡 */
const share = (more) => ({ title: '写个故事，就能拍成短片', path: '/pages/home/home', imageUrl: `${BASE}/img/mini/share.jpg`, ...more })
module.exports = { go, calm, roof, fit, share, note, cover, bar, toast, ask, tell, menu, busy, oops, spell, when, top, SHAPE }
