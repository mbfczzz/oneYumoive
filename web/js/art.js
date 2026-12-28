// 片场：每一步有自己的颜色、图标和一样道具；词有实拍小图；人物和场景的颜色从它们自己的图里取
import { G, h, icon, ICON, img, src, thumb, find, act, link, PIC } from './core.js'

// ---------- 图标 ----------
// 和 core.js 里那套同一种画法：16 格、1.5 线宽、圆头。这里补的是片场里的东西
Object.assign(ICON, {
  reel: '<circle cx="8" cy="8" r="5.7"/><circle cx="8" cy="5.1" r=".9"/><circle cx="5.5" cy="9.5" r=".9"/><circle cx="10.5" cy="9.5" r=".9"/>',
  layers: '<path d="M8 2.5 13.7 5.6 8 8.7 2.3 5.6z"/><path d="M2.6 8.4 8 11.3l5.4-2.9M2.6 10.9 8 13.8l5.4-2.9"/>',
  palette: '<path d="M8 2.4a5.6 5.6 0 1 0 0 11.2c1.100 0 1.500-.8 1.200-1.600-.4-1 .2-1.900 1.300-1.900h1.200c1.100 0 1.900-.8 1.900-2A5.700 5.700 0 0 0 8 2.400z"/><path d="M5.100 8.300v.01M6.400 5.500v.01M9.700 5.300v.01" stroke-width="1.900"/>',
  ruler: '<path d="M2.200 5.300h11.600v5.400H2.200zM5.100 5.300v2.100M8 5.300v2.900M10.900 5.300v2.100"/>',
  pen: '<path d="M13.300 2.700C8 3 4.700 6 4.200 11.100c5.200.1 8.600-2.700 9.100-8.400zM2.700 13.400l6-6.200"/>',
  page: '<path d="M4 2.500h5.300L12.200 5.300v8.200H4z"/><path d="M6.100 7.200h4M6.100 9.300h4M6.100 11.300h2.200"/>',
  mask: '<path d="M2.900 3.500c3.400 1.200 6.800 1.200 10.200 0v4.700c0 3.100-2.100 5.300-5.100 5.300S2.900 11.300 2.900 8.200z"/><path d="M5.200 7.100c.5-.6 1.300-.6 1.800 0M9 7.100c.5-.6 1.300-.6 1.800 0M6 10.100c1.200 1.100 2.800 1.100 4 0"/>',
  curve: '<path d="M2.200 11.300C4 11.300 4 5.700 6 5.700s1.900 4.700 3.700 4.700c1.900 0 1.900-6.300 4.100-7"/><circle cx="6" cy="5.700" r=".9" fill="currentColor"/><circle cx="9.700" cy="10.400" r=".9" fill="currentColor"/>',
  slate: '<path d="M2.700 6.900h10.600v6.500H2.700z"/><path d="M2.700 6.900 2.200 4.500l10.400-2.200.5 2.400zM5.300 3.900l1.600 2.100M8.800 3.100l1.600 2.200"/>',
  fork: '<circle cx="4.300" cy="3.900" r="1.600"/><circle cx="4.300" cy="12.100" r="1.600"/><circle cx="11.700" cy="5.900" r="1.600"/><path d="M4.300 5.500v5M11.700 7.500c0 2.700-5.200 1.500-6.900 3.200"/>',
  pin: '<path d="M8 13.800c3-3 4.700-5.300 4.700-7.200a4.700 4.700 0 0 0-9.400 0c0 1.900 1.700 4.200 4.700 7.200z"/><circle cx="8" cy="6.600" r="1.700"/>',
  smile: '<circle cx="8" cy="8" r="5.700"/><path d="M5.500 9.500c1.300 1.700 3.700 1.700 5 0"/><path d="M6 6.400v.01M10 6.400v.01" stroke-width="1.900"/>',
  bolt: '<path d="M8.900 2.200 3.900 9h3.500l-.6 4.800 5.300-6.900H8.500z"/>',
  quote: '<path d="M2.800 3.200h10.400v7.500H7.600L4.500 13.200v-2.500H2.800z"/><path d="M5.400 5.900h5.200M5.400 8h3.200"/>',
  board: '<path d="M3.500 3.600h9v9.800h-9z"/><path d="M6 3.600V2.400h4v1.200M5.700 7l.9.900 1.500-1.700M10 7.200h.5M5.700 10.700h4.800"/>',
  marks: '<path d="M2.700 2.800 5.500 5.600M5.500 2.800 2.700 5.600M10.500 10.400l2.800 2.800M13.300 10.400l-2.800 2.800"/><path d="M7.100 4.500c3.200 0 4.800 1.300 4.800 3.700" stroke-dasharray="1.500 2.200"/>',
  timer: '<circle cx="8" cy="9" r="4.900"/><path d="M8 9V6.300M6.300 2.300h3.400M8 2.300v1.800M11.900 5.100l.9-.9"/>',
  frames: '<rect x="2.300" y="3" width="5" height="4.200" rx=".9"/><rect x="8.700" y="3" width="5" height="4.200" rx=".9"/><rect x="2.300" y="8.800" width="5" height="4.200" rx=".9"/><rect x="8.700" y="8.800" width="5" height="4.200" rx=".9"/>',
  finder: '<path d="M2.500 5.500V3.100h2.400M11.100 3.100h2.400v2.400M13.500 10.500v2.400h-2.400M4.900 12.900H2.500v-2.400"/><circle cx="8" cy="8" r="2.100"/>',
  lens: '<circle cx="8" cy="8" r="5.700"/><path d="M9.700 2.600 6.500 8.100M13.500 6.500H7.100M11.800 12.200 8.600 6.700M6.300 13.400l3.200-5.500M2.500 9.500h6.400M4.200 3.800l3.200 5.500"/>',
  ticket: '<path d="M2.300 4.800h11.400v2a1.200 1.200 0 0 0 0 2.400v2H2.300v-2a1.200 1.200 0 0 0 0-2.400z"/><path d="M9.700 5.700v1M9.700 7.700v.6M9.700 9.400v1"/>',
  flask: '<path d="M6.300 2.500v3.700L3.300 11.500a1.300 1.300 0 0 0 1.100 2h7.200a1.300 1.300 0 0 0 1.100-2L9.700 6.200V2.500M5.300 2.500h5.400M4.800 9.400h6.400"/>',
  scissors: '<circle cx="4.300" cy="4.500" r="1.800"/><circle cx="4.300" cy="11.500" r="1.800"/><path d="M5.900 5.400 13.300 11.600M5.900 10.600l7.400-6.200"/>',
  faders: '<path d="M3.900 2.700v10.600M8 2.700v10.600M12.100 2.700v10.600"/><path d="M2.400 9.900h3M6.500 5.700h3M10.600 10.700h3" stroke-width="2.200"/>',
  screen: '<rect x="2.200" y="3" width="11.600" height="7.700" rx="1.300"/><path d="M5.500 13.300h5M7 5.300v3.100l2.700-1.550z"/>',
  star: '<path d="M8 2.400l1.700 3.500 3.900.5-2.800 2.700.7 3.800L8 11.100l-3.500 1.800.7-3.800-2.800-2.700 3.900-.5z"/>',
  users: '<circle cx="6" cy="5.900" r="2.300"/><path d="M1.900 12.900c.4-2.300 2-3.500 4.100-3.500s3.700 1.200 4.100 3.500M10.300 3.900a2.200 2.200 0 0 1 0 4M11.500 9.700c1.500.4 2.400 1.500 2.700 3.200"/>',
  heart: '<path d="M8 13.300C4.600 10.800 2.500 8.800 2.500 6.500a2.800 2.800 0 0 1 5.500-.9 2.800 2.800 0 0 1 5.500.9c0 2.300-2.100 4.300-5.500 6.800z"/>',
  scale: '<path d="M8 2.600v10.800M4.900 13.400h6.200M3 4.500h10M3 4.500 1.500 8.700h3zM13 4.500l-1.500 4.200h3z"/>',
  bag: '<path d="M3.300 5.800h9.400l.6 7.500H2.700z"/><path d="M5.600 7.500V4.700a2.400 2.400 0 0 1 4.800 0v2.800"/>',
  hanger: '<path d="M8 6.700V5.900c1-.3 1.500-.9 1.500-1.700A1.500 1.500 0 0 0 6.500 4M8 6.700l5.700 4.200c.6.500.3 1.300-.4 1.300H2.700c-.7 0-1-.8-.4-1.300z"/>',
  compass: '<circle cx="8" cy="8" r="5.700"/><path d="M10.500 5.500 9.100 9.100 5.500 10.500l1.400-3.600z"/>',
  sun: '<circle cx="8" cy="8" r="2.800"/><path d="M8 1.900v1.300M8 12.800v1.300M1.900 8h1.300M12.800 8h1.300M3.700 3.700l.9.9M11.400 11.400l.9.900M12.300 3.700l-.9.9M4.600 11.400l-.9.9"/>',
  moon: '<path d="M13.300 9.600A5.700 5.700 0 0 1 6.400 2.700a5.700 5.700 0 1 0 6.900 6.900z"/>',
  cloud: '<path d="M4.700 12.300a2.800 2.800 0 0 1-.3-5.600 3.800 3.800 0 0 1 7.200.8 2.400 2.400 0 0 1-.1 4.800z"/>',
  rain: '<path d="M4.700 9.500a2.700 2.700 0 0 1-.3-5.400 3.700 3.700 0 0 1 7 .8 2.300 2.300 0 0 1 0 4.600M5.700 11.400l-.7 1.900M8.300 10.600l-1 2.900M10.900 11.400l-.7 1.900"/>',
  lamp: '<path d="M8 2.300a4.200 4.200 0 0 0-2.500 7.600c.5.400.7.800.7 1.400h3.600c0-.6.2-1 .7-1.400A4.200 4.200 0 0 0 8 2.300zM6.500 13.600h3"/>',
  ear: '<path d="M4.700 6.300a3.500 3.500 0 1 1 6.700 1.400c-.6 1.200-1.800 1.600-2.100 2.900-.3 1.400-1 2.600-2.300 2.600-1 0-1.700-.6-1.900-1.400"/><path d="M6.700 6.600a1.500 1.500 0 1 1 2.700.9c-.4.500-1 .7-1 1.300"/>',
  target: '<circle cx="8" cy="8" r="5.700"/><circle cx="8" cy="8" r="2.700"/><path d="M8 8v.01" stroke-width="1.900"/>',
  wall: '<path d="M2.300 3.700h11.400v8.600H2.300zM2.300 6.600h11.400M2.300 9.400h11.400M6.100 3.700v2.900M10.300 3.700v2.900M8.200 6.600v2.800M4.400 6.600v2.800M12 6.600v2.800M6.100 9.400v2.900M10.300 9.400v2.900"/>',
  flag: '<path d="M4 13.700V2.700M4 3.300c3-1.500 5 1.500 8.700 0v5.500c-3.700 1.500-5.700-1.500-8.700 0"/>',
  key: '<circle cx="5.300" cy="10.700" r="2.800"/><path d="M7.300 8.700 13 3M10.800 5.200l1.900 1.900M9.200 6.800l1.300 1.300"/>',
  chain: '<path d="M6.600 9.400 9.400 6.600M7.100 4.700 8.500 3.300a2.900 2.900 0 0 1 4.200 4.200l-1.400 1.400M8.900 11.300l-1.400 1.400a2.900 2.900 0 0 1-4.200-4.200l1.400-1.400"/>',
  camera: '<path d="M2.300 5.400h2.600l1-1.700h4.200l1 1.700h2.600v7.300H2.300z"/><circle cx="8" cy="8.900" r="2.300"/>',
  bars: '<path d="M3.200 13V9.700M6.400 13V7.200M9.600 13V4.900M12.800 13V2.700" stroke-width="1.900"/>',
  music: '<path d="M6 11.700V3.900l6.700-1.300v7.600"/><circle cx="4.500" cy="11.700" r="1.500"/><circle cx="11.200" cy="10.200" r="1.500"/>',
  bell: '<path d="M4.300 11V7.200a3.700 3.700 0 0 1 7.400 0V11l1.100 1H3.200zM6.900 13.700h2.200"/>',
  caption: '<rect x="2.200" y="3.300" width="11.600" height="9.400" rx="1.500"/><path d="M4.600 10h3.900M10.200 10h1.200"/>',
  globe: '<circle cx="8" cy="8" r="5.700"/><path d="M2.300 8h11.400M8 2.300c1.700 1.600 2.500 3.500 2.500 5.700S9.700 12.100 8 13.700M8 2.300C6.300 3.900 5.500 5.800 5.500 8s.8 4.100 2.500 5.700"/>',
  folder: '<path d="M2.300 4h4l1.400 1.700h6v6.900H2.300z"/>',
  film: '<rect x="2.300" y="3" width="11.400" height="10" rx="1.200"/><path d="M5 3v10M11 3v10M2.300 6.300H5M2.300 9.700H5M11 6.300h2.700M11 9.700h2.700"/>',
  coins: '<ellipse cx="6.300" cy="4.700" rx="3.900" ry="1.800"/><path d="M2.400 4.700v3.100c0 1 1.700 1.800 3.900 1.800M2.400 7.800v3.100c0 1 1.700 1.800 3.900 1.800M10.200 4.700v1.500"/><ellipse cx="10" cy="9" rx="3.600" ry="1.700"/><path d="M6.400 9v2.900c0 .9 1.600 1.700 3.600 1.700s3.600-.8 3.600-1.700V9"/>',
  help: '<circle cx="8" cy="8" r="5.700"/><path d="M6.300 6.500c0-1.100.7-1.800 1.700-1.800s1.700.6 1.700 1.600c0 1.200-1.700 1.300-1.700 2.700"/><path d="M8 11.100v.01" stroke-width="1.900"/>',
  search: '<circle cx="7" cy="7" r="4.200"/><path d="M10.200 10.200l3.100 3.100"/>',
  gear: '<circle cx="8" cy="8" r="2"/><path d="M8 1.900l.6 1.900 1.700.7 1.800-.9 1.200 1.200-.9 1.800.7 1.700 1.900.6-1.900.6-.7 1.700.9 1.800-1.200 1.200-1.800-.9-1.700.7-.6 1.900-.6-1.900-1.700-.7-1.800.9-1.200-1.200.9-1.800-.7-1.700L1.900 8l1.900-.6.7-1.700-.9-1.800 1.200-1.200 1.800.9 1.700-.7z" stroke-width="1.200"/>',
  hand: '<path d="M5 8.700V4.200a1 1 0 0 1 2 0v3.300M7 7.300V3.100a1 1 0 0 1 2 0v4.200M9 7.400V3.900a1 1 0 0 1 2 0v5.200M11 7a1 1 0 0 1 2 0v2.600c0 2.500-1.700 4.200-4.200 4.200-1.900 0-3-.8-4-2.400L3.100 8.800a1 1 0 0 1 1.600-1.200L5.700 9"/>',
  height: '<path d="M8 2.500v11M5.700 4.800 8 2.500l2.300 2.300M5.700 11.200 8 13.500l2.300-2.300"/>',
  sword: '<path d="M13.300 2.700 6.500 9.500M13.300 2.700l-.4 2.600-5.300 5.300M13.300 2.700l-2.600.4-5.300 5.300M4 8.300l3.700 3.700M5.700 10.300l-3 3"/>',
  spark: '<path d="M8 2.300v3.200M8 10.500v3.200M2.300 8h3.200M10.500 8h3.200M4 4l2 2M10 10l2 2M12 4l-2 2M6 10l-2 2"/>',
  wind: '<path d="M2.300 6h7.400a1.800 1.800 0 1 0-1.700-2.400M2.300 8.500h10a1.700 1.700 0 1 1-1.600 2.300M2.300 11h4.900a1.500 1.500 0 1 1-1.400 2"/>',
  door: '<path d="M4 13.500V2.700h8v10.800M2.300 13.500h11.400"/><path d="M9.700 8.200v.01" stroke-width="1.900"/>',
  chart: '<path d="M2.600 2.700v10.700h10.800"/><path d="M4.900 10.500 7.300 7.300l2 1.900L13 4.500"/>',
  list: '<path d="M5.800 4.300h7.500M5.800 8h7.500M5.800 11.700h7.500"/><path d="M3 4.300v.01M3 8v.01M3 11.700v.01" stroke-width="1.900"/>',
  link: '<path d="M6.700 3.300H3.300v9.400h9.400V9.300M9.300 2.700h4v4M13.200 2.800 7.700 8.300"/>',
  wand: '<path d="M2.700 13.300 10 6M11.700 2.300v2.400M10.500 3.500h2.400M5.300 2.700v1.600M4.500 3.500h1.600M13 8v1.600M12.200 8.800h1.600"/>',
  crop: '<path d="M4.500 1.900v9.600h9.600M1.900 4.500h9.600v9.600"/>',
  split: '<path d="M8 2.300v11.400M5.700 5.300 2.700 8l3 2.700M10.300 5.300l3 2.700-3 2.700"/>',
  join: '<path d="M8 2.300v11.400M2.300 8h4M4.700 5.700 6.700 8l-2 2.300M13.700 8h-4M11.300 5.700 9.300 8l2 2.300"/>',
  shield: '<path d="M8 2.200 13 4v4c0 3-2 4.900-5 5.900C5 12.900 3 11 3 8V4z"/>',
  hourglass: '<path d="M4 2.500h8M4 13.500h8M4.800 2.500c0 3 3.200 3.700 3.200 5.500s-3.200 2.500-3.200 5.500M11.200 2.500c0 3-3.200 3.700-3.200 5.500s3.200 2.500 3.200 5.500"/>',
  walk: '<circle cx="9" cy="3.300" r="1.300"/><path d="M8.700 5.900 6.900 9l2 1.800.5 3M6.900 9l-.6 2.200-2 2.500M8.500 6.200 5.800 7.300l-.6 1.900M9.100 6.300l1.500 1.900 1.900.4"/>',
  turnl: '<path d="M10.500 3.600 5.300 8l5.200 4.400z" fill="currentColor"/>', turnr: '<path d="M5.500 3.600 10.700 8l-5.200 4.400z" fill="currentColor"/>', turnf: '<path d="M3.600 5.500 8 10.700l4.400-5.200z" fill="currentColor"/>', turnb: '<path d="M3.600 10.500 8 5.300l4.400 5.200z" fill="currentColor"/>',
})

// ---------- 色纸、图标、道具 ----------
/** 灯上夹的几张色纸。界面本身是黑的，颜色一次只打一种 */
export const GEL = { amber: '#eebb5e', orange: '#f39d5e', red: '#f47c6e', rose: '#ee9bb7', violet: '#b99ee9', blue: '#79b8ed', teal: '#72d0d0', green: '#8cd697', sand: '#e5d6b6' }
/** 每一步：打哪张色纸、用哪个图标、摆哪样道具（img/set 里的照片） */
export const SET = {
  look: ['rose', 'palette', 'rack'], say: ['amber', 'pen', 'story'], film: ['blue', 'film', 'reels'],
  type: ['amber', 'reel'], medium: ['rose', 'layers'], style: ['violet', 'palette'], length: ['blue', 'ruler'], story: ['amber', 'pen', 'story'], paste: ['sand', 'page', 'paste'], people: ['red', 'user', 'rack'], persona: ['violet', 'mask', 'persona'], ending: ['orange', 'curve', 'arc'], scenes: ['green', 'slate', 'slate'], changes: ['red', 'fork', 'thread'], place: ['teal', 'pin', 'fresnel'], emotion: ['rose', 'smile', 'chair'], fight: ['violet', 'bolt', 'dolly'], lines: ['green', 'quote', 'mic'], brief: ['blue', 'board', 'sheet'],
  positions: ['amber', 'marks', 'marks'], timing: ['orange', 'timer', 'watch'], shots: ['teal', 'frames', 'wall'], prompts: ['violet', 'finder', 'finder'],
  models: ['blue', 'lens', 'camera'], quote: ['amber', 'ticket', 'ticket'], progress: ['red', 'flask', 'dark'],
  cut: ['violet', 'scissors', 'splice'], sound: ['green', 'faders', 'mixer'], export: ['amber', 'screen', 'reels'],
}
export const gel = (step) => GEL[SET[step]?.[0]] || GEL.sand
/** 四个阶段各一个图标 */
export const STAGE = { 创作: 'pen', 分镜: 'frames', 生成: 'lens', 剪辑: 'scissors', 成片: 'screen' }
/** 道具的照片，透明底。换了照片把这里的版本号加一，set.css 和 engine/embed/look.css 里的 ?v= 跟着改 */
export const prop = (k) => `/img/set/${k}.webp?v=3`
/** 标题前的小场记板，板面是这一步的颜色和图标。换到这一步时拍杆合一下 */
export const clap = (step) => h('span', { class: 'clap', 'aria-hidden': 'true' }, h('i', { class: 'stick' }), h('i', { class: 'slab' }, icon(SET[step]?.[1] || 'slate', 19)))
/** 小标题：前面一个图标，后面可以跟一句说明 */
export const hd = (t, ic, note, ...more) => h('h3', { class: 'hd' }, ic && icon(ic, 17), h('span', {}, t), note && h('small', {}, note), more)
/** 说“右边”“左边”的地方：手机上右栏在下面、左边在上面 */
export const beside = (w = '右边') => (matchMedia('(max-width:860px)').matches ? { 右边: '下面', 左边: '上面' }[w] : w)
/** 一行字有多宽：汉字算 1，字母数字算半个 */
const wide = (s) => (typeof s === 'string' ? [...s].reduce((n, c) => n + (c > '\u2e80' ? 1 : 0.55), 0) : 0)
/** 右栏顶上的一截：左边是这一步现在怎么样，右边是道具 */
export const crown = (step, big, small, ...more) => h('header', { class: 'crown', style: `--prop:url(${prop(SET[step]?.[2] || 'slate')})` }, h('div', {}, h('b', { class: wide(big) > 7 ? 'long2' : null }, big), small && h('span', {}, small)), more)

/** 不在影片里的那些页，顶上的一截：图标、名字、一句说明，右边是一样实物的照片 */
export const topper = (c, ic, title, pic, sub, ...ops) => h('header', { class: 'topper gel', style: `--gel:${GEL[c]};--pic:url(${prop(pic)})` }, h('i', { class: 'mark2', 'aria-hidden': 'true' }, icon(ic, 23)), h('div', { class: 'tt' }, h('h1', {}, title), sub && h('p', {}, sub)), ops.some(Boolean) && h('div', { class: 'ops' }, ops))
/** 一个数：图标、名字、大数字、一句说明；ring 是 0 到 1，画成一圈 */
export const stat = (ic, c, name, n, sub, go, ring) => h(go ? 'button' : 'div', { class: `stat3${ring != null ? ' has-ring' : ''}`, type: go ? 'button' : null, onclick: go || null, style: `--c:${GEL[c]}` }, h('span', { class: 'sn' }, h('i', { 'aria-hidden': 'true' }, icon(ic, 17)), name), h('strong', {}, n), h('small', {}, sub), ring != null && h('i', { class: 'ring3', 'aria-hidden': 'true', style: `--v:${ring}` }))
const DYE = ['amber', 'orange', 'red', 'rose', 'violet', 'blue', 'teal', 'green']
/** 没有头像的人：名字的头一个字，底色按名字固定下来 */
export const ava = (name) => { const s = [...(name || '？')]; return h('i', { class: 'ava', 'aria-hidden': 'true', style: `--c:${GEL[DYE[s.reduce((n, x) => (n * 31 + x.codePointAt(0)) % 997, 7) % DYE.length]]}` }, s[0].toUpperCase()) }
/** 小标签：图标加颜色，一眼分得出是哪一类 */
export const ktag = (ic, c, t) => h('span', { class: 'ktag', style: `--c:${GEL[c]}` }, h('i', { 'aria-hidden': 'true' }, icon(ic, 14)), t)
/** 一笔点数是哪来的 */
export const coin = (reason, delta) => (/退回/.test(reason) ? ['again', 'teal'] : /配音|音效|配乐|声音/.test(reason) ? ['ear', 'green'] : /图|画/.test(reason) && delta < 0 ? ['image', 'rose'] : delta > 0 ? ['coins', 'amber'] : ['film', 'blue'])

// ---------- 能用画面说的就不用字 ----------
/** 一排带小画面的选项。l：[值, 名字, 小画面] */
export const optic = (name, l, val, f) => h('div', { class: 'optic', role: 'radiogroup', 'aria-label': name, style: `--n:${l.length}` }, l.map(([k, t, v]) => h('button', { type: 'button', role: 'radio', class: k === val ? 'on' : null, 'aria-checked': String(k === val), onclick: act(() => k !== val && f(k)) }, h('span', { class: 'v', 'aria-hidden': 'true' }, v), h('b', {}, t))))
/** 一排胶片盘：片子越长，盘越大。l：[毫秒, 名字]；tail 是跟在后面的那一格 */
export const spools = (l, now, f, tail) => { const lo = Math.log2(l[0][0]), up = Math.log2(l.at(-1)[0]) - lo || 1; return h('div', { class: 'spools', role: 'radiogroup', 'aria-label': '时长', style: `--n:${l.length + (tail ? 1 : 0)}` }, l.map(([ms, t]) => h('button', { type: 'button', role: 'radio', class: ms === now ? 'on' : null, 'aria-checked': String(ms === now), onclick: act(() => f(ms)) }, h('i', { 'aria-hidden': 'true', style: `--z:${(0.5 + (0.5 * (Math.log2(ms) - lo)) / up).toFixed(3)}` }), h('b', {}, t))), tail) }
/** 画幅：照那个比例把画面真的裁出来 */
export const shapes = (l, now, pic, f) => h('div', { class: 'optic arv', role: 'radiogroup', 'aria-label': '画幅', style: `--n:${l.length}` }, l.map((a) => h('button', { type: 'button', role: 'radio', class: now === a.id ? 'on' : null, 'aria-checked': String(now === a.id), onclick: act(() => f(a.id)) }, h('span', { class: 'v', 'aria-hidden': 'true' }, h('span', { style: `aspect-ratio:${a.id.replace(':', '/')}` }, small2(pic))), h('b', {}, a.name))))
/** 小画面里的一张图 */
export const small2 = (id, c = '') => (id ? h('img', { class: c, src: thumb(id, 320), alt: '', loading: 'lazy' }) : h('i', { class: `blank ${c}`.trim() }))
/** 一条时间线左边的名字：图标带着这条线的颜色 */
export const lane2 = (ic, c, t) => h('span', { class: 'tk', style: `--c:${GEL[c]}` }, icon(ic, 14), t)
/** 现成的一个链接，改成带图标的小按钮 */
export const pilled = (e, ic) => { if (e) { e.className = 'link pill2'; e.prepend(icon(ic, 15)) } return e }
/** 一个带图标的小按钮 */
export const act2 = (ic, t, f, c = '') => Object.assign(link([icon(ic, 15), t], f), { className: `link pill2 ${c}`.trim() })
/** 一行事实：图标、名目、内容。名目短，图标带颜色，扫一眼就知道是哪一项 */
export const kvi = (ic, c, k, v) => h('div', { class: 'kvi', style: `--c:${GEL[c]}` }, icon(ic, 17), h('span', {}, k), h('b', {}, v))
/** 一张票：片名、要用多少点、怎么算的、还剩多少；副券上是规格 */
export const tix = (title, points, calc, foot, cells) => h('div', { class: 'price tkt' }, h('div', { class: 'l' }, h('small', {}, title), h('p', {}, h('b', {}, String(points)), '点', calc && h('i', {}, calc)), h('small', {}, foot)), h('div', { class: 'r' }, cells.filter(Boolean).map((x) => h('span', {}, x)), h('i', { class: 'code', 'aria-hidden': 'true' })))
export const rest = (have, use, did = '拍') => (have < use ? `有 ${have} 点，还差 ${use - have} 点，请充值` : `现在有 ${have} 点，${did}完还剩 ${have - use} 点`)
/** 表单里的一行：左边一枚带颜色的图标，右边是名目和要填的，字写在线上。外面那层加上 fine */
export const fi = (ic, c, e) => h('div', { class: 'fi', style: `--c:${GEL[c]}` }, h('i', { 'aria-hidden': 'true' }, icon(ic, 17)), e)
/** 一格开关：图标、名字、一句说明 */
export const keepit = (ic, t, x, on, f) => h('button', { type: 'button', class: `keepit${on ? ' on' : ''}`, 'aria-pressed': String(!!on), onclick: act(() => f(!on)) }, icon(ic, 20), h('span', {}, t, x && h('small', {}, x)))

// ---------- 词的小图 ----------
// 每个内置的词都有一张 480×360 的参考小图，按编号放在 img/term。后台新加的、改写过的词没有对应的图，用图标代替
const PLACE = ['scene-dock', 'scene-camera', 'scene-bridge', 'scene-seacity', 'scene-station'], ALIAS = { 'fight.deflect.side': 'fight.deflect.1' }
export const termPic = (t) => {
  if (!t || t.custom || t.v > 1) return ''; const id = ALIAS[t.id] || t.id, [g, c, n] = id.split('.'); if (!n || g === 'own') return ''
  // 入门级的拍法：动作、打斗的在 img/term；景别、光线、节奏用取景器里那几张大图；运镜、调色是取景器里演出来的，没有图，用图标
  if (g === 'tail' && !['action', 'fight'].includes(c)) return ['shot', 'light', 'pace'].includes(c) ? thumb(`lib:tail-${c}-${n}`) : ''
  return g === 'env' && c === 'place' ? thumb(`lib:${PLACE[n - 1]}`) : `/img/term/${id}.webp?v=3`
}
export const termOf = (id) => G.cat?.terms.find((t) => t.id === id)
/** 每一组词的图标 */
export const TERM = { fight: 'bolt', cam: 'camera', impact: 'spark', fx: 'wind', emotion: 'heart', face: 'smile', body: 'hand', voice: 'wave', env: 'pin', persona: 'mask', tail: 'film', own: 'edit' }
/** 一个词的画面：有小图放小图，没有的放图标 */
export const termImg = (t, id = t?.id || '') => { const p = termPic(t); return p ? h('img', { src: p, alt: '', loading: 'lazy', decoding: 'async' }) : h('span', { class: 'noimg' }, icon(TERM[id.split('.')[0]] || 'edit', 22)) }

/** 指着一张小图：旁边亮出大一点的参考和它的意思，不挡着要点的地方；同时喊一声 yy-try，大画面照着动一次（见 fx.js）。只在有鼠标的电脑上出现 */
let card = null
export function refer(box) {
  let t = 0, now = ''; const say = (id) => { if (now === id) return; now = id; document.dispatchEvent(new CustomEvent('yy-try', { detail: id })) }, hide = () => { clearTimeout(t); if (card) card.hidden = true; say('') }
  const show = (e) => {
    const x = termOf(e.dataset.term); if (!x || !e.isConnected) return; say(x.id); const p = termPic(x); if (!p) return
    if (!card?.isConnected) { card = h('div', { class: 'refcard gel', hidden: true, 'aria-hidden': 'true' }); (document.querySelector('.work') || document.body).append(card) }
    card.replaceChildren(h('img', { src: p, alt: '' }), h('div', {}, h('b', {}, x.name), h('p', {}, x.text)))
    const a = e.closest('.insp,.card,dialog')?.getBoundingClientRect() || box.getBoundingClientRect(), b = e.getBoundingClientRect(), H = card.offsetHeight || 330; card.style.right = `${innerWidth - a.left + 18}px`; card.style.top = `${Math.max(16, Math.min(innerHeight - H - 16, b.top + b.height / 2 - H / 2))}px`; card.hidden = false
  }
  box.addEventListener('pointerover', (e) => { if (e.pointerType !== 'mouse') return; const b = e.target.closest('[data-term]'); if (!b) return hide(); clearTimeout(t); t = setTimeout(show, card && !card.hidden ? 40 : 220, b) })
  box.addEventListener('pointerleave', hide); box.addEventListener('pointerdown', hide); return box
}

// ---------- 从图里取颜色 ----------
// 人物用自己衣服的颜色，场景和镜头用画面的颜色。取过一次就记着，先用排队的颜色画出来，取到了再换
let tone = {}; try { tone = JSON.parse(sessionStorage.yy_tone || '{}') } catch { /* 隐私模式里没有也行 */ }
const busy = new Map()
const rgb = (x) => [1, 3, 5].map((i) => parseInt(x.slice(i, i + 2), 16))
const hsl = ([r, g, b]) => { r /= 255; g /= 255; b /= 255; const a = Math.max(r, g, b), z = Math.min(r, g, b), d = a - z, l = (a + z) / 2; return [d ? (a === r ? ((g - b) / d + 6) % 6 : a === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60 : 0, d ? d / (1 - Math.abs(2 * l - 1)) : 0, l] }
const HUE = Object.entries(GEL).map(([k, v]) => [k, hsl(rgb(v))[0]])
const apart = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d }
/** 读一张图：衣服是什么色相，从左到右几段各是什么颜色 */
const read = (id) => busy.get(id) || busy.set(id, (async () => {
  const m = new Image(); m.src = thumb(id, 320); await m.decode(); const W = 40, H = 24, c = h('canvas', { width: W, height: H }), x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(m, 0, 0, W, H); const p = x.getImageData(0, 0, W, H).data
  const bins = new Array(24).fill(0); let vivid = 0, all = 0
  for (let j = Math.round(H * 0.62); j < H; j++) for (let i = Math.round(W * 0.18); i < W * 0.82; i++) { const k = (j * W + i) * 4, [hu, s, l] = hsl([p[k], p[k + 1], p[k + 2]]), w = s * Math.min(l * 2.2, 1); bins[Math.floor(hu / 15) % 24] += w; vivid += w; all++ }
  const top = bins.indexOf(Math.max(...bins)), n = 5, bar = []
  for (let b = 0; b < n; b++) { let r = 0, g = 0, z = 0, t = 0; for (let j = 0; j < H; j++) for (let i = Math.floor(b * W / n); i < (b + 1) * W / n; i++) { const k = (j * W + i) * 4, [, s, l] = hsl([p[k], p[k + 1], p[k + 2]]), w = 0.15 + s * l; r += p[k] * w; g += p[k + 1] * w; z += p[k + 2] * w; t += w } const [hu, s, l] = hsl([r / t, g / t, z / t]); bar.push(`hsl(${Math.round(hu)} ${Math.round(Math.min(0.82, s * 1.5) * 100)}% ${Math.round(Math.min(0.62, Math.max(0.24, l * 1.35)) * 100)}%)`) }
  tone[id] = { h: vivid / all < 0.05 ? -1 : top * 15 + 7, bar }; try { sessionStorage.yy_tone = JSON.stringify(tone) } catch { /* 存不下就算了 */ } return tone[id]
})().catch(() => null)).get(id)
const QUEUE = ['blue', 'amber', 'red', 'green', 'violet', 'orange', 'teal', 'rose', 'sand']
const faceOf = (a) => { const w = a.wear.find((x) => x.scope === 'all') || a.wear[0], l = find(a.looks, w?.look_id) || a.looks.find((x) => x.asset && !x.trial); return l?.asset || a.photo || '' }
/** 这部片子里每个人的颜色：照衣服取，撞上了就换下一个最近的 */
export function hues(d = G.p?.doc) {
  const out = {}, used = new Set(['narrator'])
  d?.actors.forEach((a, i) => { const f = faceOf(a), t = f && tone[f]; let k; if (t && t.h >= 0) k = HUE.filter(([n]) => n !== 'sand' && !used.has(n)).sort((x, y) => apart(x[1], t.h) - apart(y[1], t.h))[0]?.[0]; k ||= [t ? 'sand' : '', ...QUEUE.slice(i % 9), ...QUEUE].find((n) => n && !used.has(n)) || QUEUE[i % 9]; used.add(k); out[a.id] = GEL[k]; if (f && !tone[f]) read(f).then((r) => r && repaint()) })
  return out
}
/** 给一个元素标上它是谁的：颜色取到以后，页面上所有标过的一起换 */
export const hueOf = (id) => ({ 'data-who': id, style: `--who:${hues()[id] || '#cfcfcf'}` })
let later = 0
const repaint = () => { cancelAnimationFrame(later); later = requestAnimationFrame(() => { const l = hues(); for (const e of document.querySelectorAll('[data-who]')) if (l[e.dataset.who]) e.style.setProperty('--who', l[e.dataset.who]); for (const e of document.querySelectorAll('[data-bar]')) { const b = tone[e.dataset.bar]?.bar; if (b) e.style.setProperty('--bar', `linear-gradient(90deg,${b.join(',')})`) } }) }
/** 一张图从左到右的颜色，做成一条：场次和镜头用它当底色 */
export const barOf = (asset) => { const b = tone[asset]?.bar; if (asset && !b) read(asset).then((r) => r && repaint()); return { 'data-bar': asset || null, style: `--bar:${b ? `linear-gradient(90deg,${b.join(',')})` : '#3a3a3a'}` } }

// ---------- 弹窗 ----------
/** 弹窗标题前的图标和颜色：看标题说的是什么事，头一条对上的算数 */
const MARK = [
  [/^彻底删除|^清空回收站/, 'trash', 'red'],   [/没有成功|没有保存|不保存|放弃/, 'alert', 'orange'], [/^(删除|撤掉|去掉)|去掉“/, 'trash', 'red'], [/停用|退出登录|断开|停止|停下|取消/, 'hand', 'red'], [/别处也改了/, 'fork', 'violet'], [/^还差|还没处理|没处理/, 'flag', 'orange'], [/积分|这张票|费用/, 'ticket', 'amber'], [/点数/, 'coins', 'amber'],
  [/录音|原声|麦克风|说话/, 'mic', 'green'], [/音色/, 'wave', 'green'], [/配乐|音乐/, 'music', 'green'], [/音效|声音/, 'ear', 'green'], [/台词|口播|念|谁说的/, 'quote', 'green'], [/字幕/, 'caption', 'green'], [/管理员|密码/, 'key', 'violet'], [/用户|改名/, 'user', 'blue'],
  [/试拍|比一比|模型/, 'lens', 'blue'], [/造型|想穿|换成“|换装/, 'hanger', 'red'], [/角色|的人|这几位|这一个人|照片/, 'users', 'red'], [/场景|局部图/, 'pin', 'teal'], [/重新生成|重做|另做/, 'again', 'red'], [/片段|粗剪|剪辑台|动作重复|对比|其他版本/, 'scissors', 'violet'], [/版本/, 'layers', 'violet'], [/素材/, 'folder', 'sand'], [/分享/, 'link', 'blue'],
  [/片长/, 'ruler', 'blue'], [/竖屏|横屏|方形|画幅/, 'crop', 'teal'], [/哪一集|短剧/, 'film', 'amber'], [/重写|改写|重新写|写好了|写法|写一份/, 'pen', 'amber'], [/镜头|分镜|镜/, 'frames', 'teal'], [/图|画|短片|逐张/, 'image', 'teal'], [/^改成|是.*画风|大师级/, 'palette', 'rose'], [/生成记录|对话/, 'list', 'blue'], [/词条|这一项/, 'page', 'sand'],
]
/** 一行名目前面的图标。认不出来的不加 */
const KEY = [[/模型/, 'lens', 'blue'], [/点数|合计|积分|消耗|另收|要用/, 'coins', 'amber'], [/要等|时长|多久|时间|开始|片长/, 'timer', 'orange'], [/更新|重做|重新/, 'again', 'orange'], [/复查|核对/, 'search', 'amber'], [/沿用/, 'check', 'green'], [/保留|不变|不动/, 'lock', 'green'], [/画幅|规格|清晰度/, 'crop', 'teal'], [/编号|任务号/, 'key', 'sand'], [/版本/, 'layers', 'violet'], [/参考图|画面/, 'image', 'rose'], [/字幕/, 'caption', 'green'], [/台词|对白/, 'quote', 'green'], [/范围|内容/, 'page', 'violet'], [/用户|谁/, 'user', 'blue']]
const hit = (l, t) => l.find(([re]) => re.test(t))
/** core.js 先于这里载入，不能反过来引；它要用的几样挂在 G 上 */
Object.assign(G, {
  mark: (t) => { const m = hit(MARK, t), s = !m && SET[location.hash.split('/')[3]]; return m ? [m[1], GEL[m[2]]] : s ? [s[1], GEL[s[0]]] : ['slate', GEL.sand] },
  glyph: (t) => { const m = typeof t === 'string' && hit(KEY, t); return m && Object.assign(icon(m[1], 16), { style: `color:${GEL[m[2]]}` }) }, tix, rest, pile: (l) => h('span', { class: 'pile' }, l.map((a) => h('span', {}, small2(a)))), kvi, forks: (...x) => forks(...x), keepit, hd,
})
/** 问一句之前先让人看见说的是哪一张：左边是图，右边是话 */
export const askpic = (a, ...x) => h('div', { class: 'whichp' }, h('span', {}, small2(a)), h('div', {}, x.map((v) => (typeof v === 'string' ? h('p', {}, v) : v))))
/** 一小叠图：要画的、要重排的就是这几张 */
export const heap = (l, n = 7) => h('div', { class: 'heap' }, l.slice(0, n).map((a) => h('span', {}, small2(a))), l.length > n && h('b', {}, `+${l.length - n}`))
/** 从多长改到多长：两条胶片一上一下 */
export const longer = (a, b, say) => { const m = Math.max(a, b); return h('div', { class: 'longer', 'aria-hidden': 'true' }, [[a, '现在'], [b, '改成']].map(([v, t]) => h('div', {}, h('small', {}, t), h('i', { style: `width:${Math.max(6, (v / m) * 100).toFixed(1)}%` }), h('b', {}, say(v))))) }
/** 几条路选一条：一条一行，图标、做什么、会怎样，点了就走。l：[值, 图标, 颜色, 名字, 说明, 为什么现在不能选] */
export const forks = (l, f) => h('div', { class: 'forks' }, l.filter(Boolean).map(([k, ic, c, t, x, off]) => h('button', { type: 'button', class: 'tryrow', style: `--gel:${GEL[c]}`, disabled: !!off, onclick: () => f(k) }, h('i', { 'aria-hidden': 'true' }, icon(ic, 20)), h('span', {}, h('b', {}, t), (off || x) && h('small', {}, off || x)), icon('right', 16))))
/** 现成的几句，点一下就填进去。l：[图标, 颜色, 名字, 填进去的话] */
export const egs = (name, l, f) => h('div', { class: 'egs', role: 'group', 'aria-label': name }, l.map(([ic, c, t, x]) => h('button', { type: 'button', style: `--c:${GEL[c]}`, title: x, onclick: () => f(x) }, h('i', { 'aria-hidden': 'true' }, icon(ic, 18)), t)))
/** 几句要先知道的话：一句一个图标 */
export const tips2 = (l) => h('ul', { class: 'tips2' }, l.map(([ic, c, t]) => h('li', { style: `--c:${GEL[c]}` }, icon(ic, 18), h('span', {}, t))))
