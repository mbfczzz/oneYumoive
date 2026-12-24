// 分享出去的成片页（/s/…）：成片放在银幕上，带环境光和倒影。页面本身由服务端直接写出，这里只负责点亮那两块小画布
import { ambient } from './depth.js'
import './play.js'
const s = document.querySelector('.screen'); if (s) ambient(s)
