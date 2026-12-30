// 和服务器说话。登录凭证放在自己的请求头里（小程序存不住 cookie）；出了错，message 是能直接给人看的一句话
const { BASE } = require('../config')
const ODD = '系统异常，请联系客服。', NET = '网络断开了，请检查网络后再试。'
let token = wx.getStorageSync('token') || ''
const heads = () => ({ 'x-yy': '1', ...(token ? { 'x-yy-token': token } : {}) })
const lost = [] // 登录过期了告诉谁
const onLost = (f) => lost.push(f)
function setToken(t) { token = t || ''; if (token) wx.setStorageSync('token', token); else wx.removeStorageSync('token') }
const hasToken = () => !!token
/** 现在用的是哪一份凭证：问的时候和答的时候不是同一个人了，答案就不算 */
const key = () => token

/** 服务器给的地址都是从根写起的，前面拼上域名 */
const full = (u) => (!u || /^(https?:|wxfile:|http:\/\/tmp|data:)/.test(u) ? u || '' : BASE + u)

function answer(status, data, ok, no, used) {
  if (status >= 200 && status < 300) return ok(data)
  const d = data && typeof data === 'object' ? data : {}, e = Object.assign(new Error(d.error || ODD), { status, code: d.code || '', data: d })
  if (status === 401 && d.code === 'login' && token && token === used) { setToken(''); lost.forEach((f) => f()) }
  no(e)
}
const broken = (e) => Object.assign(new Error(/timeout/.test((e && e.errMsg) || '') ? '等太久了，请再试一次。' : NET), { code: 'net' })
function call(method, path, data) {
  const used = token; return new Promise((ok, no) => wx.request({ url: `${BASE}/api/${path}`, method, data, header: { ...heads(), 'content-type': 'application/json' }, success: (r) => answer(r.statusCode, r.data, ok, no, used), fail: (e) => no(broken(e)) }))
}
const get = (path, q) => call('GET', path + (q ? '?' + Object.keys(q).filter((k) => q[k] !== undefined && q[k] !== '').map((k) => `${k}=${encodeURIComponent(q[k])}`).join('&') : ''))
const post = (path, data) => call('POST', path, data || {})
/** 传一个文件。uploadFile 的答复是一段文字，自己拆 */
function send(path, filePath, formData) {
  const used = token; return new Promise((ok, no) => wx.uploadFile({ url: `${BASE}/api/${path}`, filePath, name: 'file', formData: formData || {}, header: heads(), success: (r) => { let d = null; try { d = JSON.parse(r.data) } catch (e) { d = null } answer(r.statusCode, d, ok, no, used) }, fail: (e) => no(broken(e)) }))
}
/** 每一次“确认”一个编号：断网重试用同一个，不会拍两遍、扣两次 */
const uuid = () => 'xxxxxxxxxxxxxxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16))
module.exports = { get, post, send, full, uuid, setToken, hasToken, key, onLost, ODD }
