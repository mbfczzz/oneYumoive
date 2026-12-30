// 色纸、道具和海报：弹窗、菜单共用的一张表。网站（art.js）和工作台（dress.js）都用它，这里不引别的文件
const tag = (c, css) => { const e = document.createElement('i'); e.className = c; if (css) e.style.cssText = css; return e }

/** 灯上夹的几张色纸。界面本身是黑的，颜色一次只打一种 */
export const GEL = { amber: '#eebb5e', orange: '#f39d5e', red: '#f47c6e', rose: '#ee9bb7', violet: '#b99ee9', blue: '#79b8ed', teal: '#72d0d0', green: '#8cd697', sand: '#e5d6b6' }
/** 道具的照片，透明底。换了照片把这里的版本号加一，set.css 和 engine/embed/look.css 里的 ?v= 跟着改 */
export const prop = (k) => `/img/set/${k}.webp?v=3`

// ---------- 弹窗 ----------
/** 弹窗的海报上摆的那样东西：抠好的图在 img/cut，地面和影子用 img/set 里的原照片（1200×675）。
 *  w 整张图放多宽（单位见 gel.css 的 --r）；xr 东西的右边在图里几成；by 脚底在图里几成（按宽算）；o 右边越出色纸多少，负的在里面；sink 脚底落在地面线下多少；flip 左右翻过来；tail 右边还拖着一截的，出了海报就淡掉 */
export const STAND = {
  waste: [38, 0.789, 0.494, -1.2, 5.6], 'ask-end': [43, 0.715, 0.434, -2.4, 2.4], wall: [41, 0.904, 0.518, -1, 5.6], camera: [44, 0.728, 0.418, -1.3, 3, 1], tokens: [41, 0.935, 0.398, -1, 3.4], watch: [27, 0.781, 0.465, -1, 4.6], slate: [33, 0.794, 0.468, -1.2, 4], 'ask-wall': [33, 0.91, 0.43, -0.8, 3], mic: [38, 0.795, 0.465, -2, 3.6], reels: [33, 0.814, 0.432, -1, 3.6], shelf: [39, 0.955, 0.446, -1.2, 3.4],
  chair: [34, 0.855, 0.483, -0.8, 4.4], sheet: [36, 0.855, 0.455, -0.8, 3.6], persona: [37, 0.902, 0.41, -0.9, 3], ticket: [36, 0.918, 0.39, -0.8, 3], cabinet: [30, 0.935, 0.486, -1, 4.6], story: [36, 0.887, 0.445, -1, 3.6], paste: [35, 0.955, 0.455, -0.8, 3.6], patch: [38, 0.92, 0.37, -1, 2.2], rack: [40, 0.879, 0.47, -1, 4.4], mixer: [32, 0.94, 0.452, -1, 3.6], splice: [38, 0.816, 0.442, -0.6, 3.2, 0, 1],
  thread: [35, 0.958, 0.4, -0.8, 1.6], arc: [40, 0.982, 0.4, 1.2, -2.4], finder: [34, 0.812, 0.425, -0.8, 3], fresnel: [33, 0.882, 0.468, -0.8, 3.6], 'ask-goal': [34, 0.89, 0.458, -0.8, 3.6], dark: [35, 0.865, 0.495, -0.8, 4],
}
/** 小格子里露那样东西的哪儿：看哪一点（横、竖），放多大 */
const LOOKAT = { waste: [0.617, 0.55, 168], 'ask-end': [0.6, 0.5, 144], wall: [0.6, 0.42, 176], camera: [0.42, 0.53, 208], tokens: [0.6, 0.5, 200], watch: [0.61, 0.53, 160], slate: [0.55, 0.42, 144], 'ask-wall': [0.64, 0.46, 208], mic: [0.615, 0.4, 208], reels: [0.5, 0.48, 176], shelf: [0.5, 0.52, 208], chair: [0.55, 0.42, 152], sheet: [0.575, 0.5, 160], persona: [0.623, 0.51, 208], ticket: [0.76, 0.5, 208], cabinet: [0.52, 0.52, 160], story: [0.65, 0.52, 176], paste: [0.62, 0.5, 200], patch: [0.5, 0.52, 192], rack: [0.64, 0.48, 184], mixer: [0.53, 0.5, 176], splice: [0.57, 0.47, 176], seats: [0.5, 0.6, 224], thread: [0.55, 0.53, 192], arc: [0.35, 0.42, 224], finder: [0.3, 0.5, 224], dark: [0.5, 0.45, 192], 'ask-goal': [0.62, 0.45, 208], ghost: [0.52, 0.5, 200], dolly: [0.55, 0.5, 208], marks: [0.5, 0.52, 200], fresnel: [0.55, 0.5, 200] }
const cut = (k) => `/img/cut/${k}.webp?v=1`
/** 最常用的几样先取回来，弹窗一开就有画面。省流量的时候不取 */
export const warm = () => { if (!navigator.connection?.saveData) for (const k of ['waste', 'ask-wall', 'ticket', 'tokens', 'camera']) new Image().src = cut(k) }
/** 只露那样东西的一小块。bare：抠好的那张，底下是什么颜色就是什么颜色 */
export const crop = (k, z = 1, bare) => { const [x, y, w] = LOOKAT[k] || [0.5, 0.5, 192], W = w * z; return tag('crop', `background-image:url(${bare ? cut(k) : prop(k)});background-size:${W}px auto;background-position:calc(50% + ${(W * (0.5 - x)).toFixed(1)}px) calc(50% + ${(W * 0.5625 * (0.5 - y)).toFixed(1)}px)`) }
/** 抠好的图里，那样东西占哪一块：[左, 上, 宽, 高]，整张 1200×675 */
const BOX = { arc: [0, 177, 1200, 279], 'ask-end': [616, 123, 244, 399], 'ask-goal': [522, 116, 543, 444], 'ask-wall': [303, 203, 790, 314], cabinet: [254, 139, 869, 444], camera: [329, 173, 727, 343], chair: [465, 122, 591, 460], dark: [222, 132, 978, 469], finder: [269, 191, 789, 336], fresnel: [374, 109, 679, 460], mic: [402, 133, 557, 424], mixer: [248, 207, 877, 344], paste: [223, 183, 924, 363], patch: [114, 229, 990, 446], persona: [408, 196, 675, 293], rack: [475, 144, 580, 424], reels: [221, 123, 757, 393], sheet: [149, 124, 879, 433], shelf: [217, 187, 928, 350], slate: [403, 114, 553, 446], splice: [115, 131, 1085, 400], story: [124, 165, 941, 372], thread: [245, 238, 905, 248], ticket: [96, 215, 1007, 255], tokens: [248, 182, 876, 298], wall: [363, 116, 721, 508], waste: [535, 168, 413, 420], watch: [168, 104, 771, 452] }
/** 把那样东西整个摆进一格里，不切边。wide：很长的那几样（票卷、滑轨）可以比格子宽出几成，不然小得看不清 */
export const whole = (k, W, H, wide = 1) => { const [x, y, w, h] = BOX[k], z = Math.min((W * wide) / w, H / h); return tag('crop whole', `width:${W}px;height:${H}px;background-image:url(${cut(k)});background-size:${(1200 * z).toFixed(1)}px auto;background-position:${((W - w * z) / 2 - x * z).toFixed(1)}px ${((H - h * z) / 2 - y * z).toFixed(1)}px`) }
/** 弹窗标题说的是什么事：图标、颜色、海报上摆什么，头一条对上的算数。红纸只给删掉、断开这些找不回来的，能恢复的用橙，人物用玫 */
export const MARK = [
  [/^彻底删除|^清空回收站/, 'trash', 'red', 'waste'], [/没有成功|没有保存|不保存|放弃/, 'alert', 'orange', 'ask-wall'], [/^(删除|删掉|撤掉|去掉|不要这份)|去掉“/, 'trash', 'red', 'waste'], [/^断开/, 'link', 'orange', 'patch'], [/停用|退出登录|停止|停下|取消|暂停/, 'hand', 'orange', 'ask-wall'], [/别处也改了/, 'fork', 'violet', 'paste'], [/^还差|还没处理|没处理/, 'flag', 'orange', 'sheet'], [/这张票|费用|^确认(画|试拍|重做|生成)/, 'ticket', 'blue', 'ticket'] /* 凡是要扣积分的那一步：蓝纸、红票卷 */, [/积分|微信支付|充值/, 'coins', 'amber', 'tokens'],
  [/录音|原声|麦克风|说话/, 'mic', 'green', 'mic'], [/音色/, 'wave', 'green', 'mic'], [/配乐|音乐/, 'music', 'green', 'mixer'], [/音效|声音/, 'ear', 'green', 'mixer'], [/台词|口播|念|谁说的/, 'quote', 'green', 'paste'], [/字幕/, 'caption', 'green', 'paste'], [/平台用户|岗位|改为普通用户/, 'shield', 'violet', 'chair'], [/备注/, 'pen', 'amber', 'story'], [/管理员|密码/, 'key', 'violet', 'cabinet'], [/用户|改名/, 'user', 'blue', 'ask-end'],
  [/试拍|比一比|模型/, 'lens', 'blue', 'camera'], [/造型|想穿|换成“|换装/, 'hanger', 'rose', 'rack'], [/角色|人物图|的人|这几位|这一个人|照片/, 'users', 'rose', 'thread'], [/场景|环境图|局部图/, 'pin', 'teal', 'fresnel'], [/重新生成|重做|另做/, 'again', 'sand', 'dark'], [/片段|粗剪|剪辑台|动作重复|对比|其他版本/, 'scissors', 'violet', 'splice'], [/版本/, 'layers', 'violet', 'reels'], [/素材/, 'folder', 'sand', 'shelf'], [/分享/, 'link', 'blue', 'ask-goal'],
  [/片长/, 'ruler', 'blue', 'watch'], [/竖屏|横屏|方形|画幅/, 'crop', 'teal', 'finder'], [/哪一集|短剧/, 'film', 'amber', 'reels'], [/重写|改写|重新写|写好了|写法|写一份|故事改过/, 'pen', 'amber', 'story'], [/镜头|分镜|镜/, 'frames', 'teal', 'wall'], [/图|画|短片|逐张/, 'image', 'teal', 'camera'], [/^(改成|换成)|是.*(画风|风格)|大师版|哪一版/, 'palette', 'rose', 'rack'], [/生成记录|对话/, 'list', 'blue', 'cabinet'], [/词条|这一项/, 'page', 'sand', 'cabinet'],
]
/** 一行字有多宽：汉字算 1，字母数字算半个 */
export const wide = (s) => (typeof s === 'string' ? [...s].reduce((n, c) => n + (c > '\u2e80' ? 1 : 0.55), 0) : 0)
export const hit = (l, t) => l.find(([re]) => re.test(t))
/** 海报：上面一整张平的色纸，下面是黑地面，那样东西站在两者之间。pic 是说到的那张图，印成相片靠在后面 */
export const poster = (k, pic) => {
  const [w, xr, by, o, sink, flip, tail] = STAND[k] || STAND.slate, c = `${flip ? ' ps-flip' : ''}${tail ? ' ps-tail' : ''}`, e = document.createElement('div'), floor = tag('ps-floor'); e.className = `ps${k === 'dark' ? ' ps-wide' : ''}` /* 绳子一直拉到图的右边，叉在右上角的那几种样子要让开（gel.css） */; e.dataset.prop = k; e.setAttribute('aria-hidden', 'true')
  e.style.cssText = `${k === 'wall' ? '--bk:.82;' : ''}--w:${w};--xr:${xr};--by:${by};--o:${o};--sink:${sink};--set:url(${prop(k)});--cut:url(${cut(k)})`; const paper = tag('ps-paper'); floor.append(tag(`ps-pic${c}`)); paper.append(tag(`ps-sh${c}`)) /* 影子只落在色纸上 */; e.append(floor, paper, ...(pic ? [tag('ps-print', `background-image:url(${pic})`)] : []), tag(`ps-cut${c}`)); return e
}
/** 标题折了几行，落到底下那样东西上了：先把那样东西缩小一点；还压着，弹窗就高一点，两样错开。lines 是标题每一行在弹窗里的位置（没缩放过的尺寸） */
export const clear = (d, lines) => {
  const ps = d.querySelector('.ps'), paper = ps?.querySelector('.ps-paper'), k = ps?.dataset.prop, b = BOX[k]; for (const p of ['--k', '--min']) d.style.removeProperty(p); if (!b || !lines.length) return
  const s = getComputedStyle(d), num = (p, or) => parseFloat(s.getPropertyValue(p)) || or, r = parseFloat(s.borderTopLeftRadius) / 0.625 || 16, k0 = num('--k', 1), H = d.offsetHeight, h = paper.offsetHeight, [w, xr, by, o, sink, flip] = STAND[k], px = num('--ps', 16) * r, x = ((flip ? 1200 - b[0] - b[2] : b[0]) / 1200) * w, y = (b[1] / 1200) * w
  const hit = (z, hh) => { const u = r * z, top = hh + (sink - by * w + y) * u, left = px + (o - xr * w + x) * u; return lines.some((l) => l.bottom + r * 0.1 > top && l.right + r * 0.3 > left) }
  for (let z = k0; z > k0 * 0.72; z -= 0.02) if (!hit(z, h)) return z < k0 && d.style.setProperty('--k', z.toFixed(2))
  const z = k0 * 0.72; let g = 0.5; while (g < 9 && hit(z, (H + g * r) * (h / H))) g += 0.5; d.style.setProperty('--k', z.toFixed(2)); d.style.setProperty('--min', (H / r + g).toFixed(1))
}
