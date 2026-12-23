// The DevTools client when the browser goes away: a browser that closes its connection without answering (as Chrome
// can on Browser.close, which made the Mac Intel site-capture check stop dead in the 1.2.1 and 1.2.3 releases) must
// end every waiting call with an error, and a call after that must fail at once, never wait forever.
//   node test/devtools-close.mjs
import http from 'node:http'
import crypto from 'node:crypto'
import { devtools } from '../src/service/sitecapture.js'

let failures = 0
const expect = (label, cond, detail = '') => {
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${label}${detail ? ` - ${detail}` : ''}`)
  if (!cond) failures++
}
// if a call below never settles, fail after 15 s instead of waiting forever
const watchdog = setTimeout(() => (console.log('FAIL a call never settled (the client waited on a closed connection)'), process.exit(1)), 15000)

// A tiny WebSocket server that answers every call except Browser.close, where it drops the connection unanswered.
const frame = (text) => {
  const body = Buffer.from(text)
  const head = body.length < 126 ? Buffer.from([0x81, body.length]) : Buffer.from([0x81, 126, body.length >> 8, body.length & 255])
  return Buffer.concat([head, body])
}
const server = http.createServer()
server.on('upgrade', (req, socket) => {
  const accept = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`)
  let buf = Buffer.alloc(0)
  socket.on('data', (d) => {
    buf = Buffer.concat([buf, d])
    while (buf.length >= 2) {
      let len = buf[1] & 127
      let off = 2
      if (len === 126) (len = buf.readUInt16BE(2), (off = 4))
      if (buf.length < off + 4 + len) return
      const mask = buf.subarray(off, off + 4)
      const data = Buffer.from(buf.subarray(off + 4, off + 4 + len).map((b, i) => b ^ mask[i % 4]))
      const op = buf[0] & 15
      buf = buf.subarray(off + 4 + len)
      if (op !== 1) continue
      const m = JSON.parse(data.toString())
      if (m.method === 'Browser.close') return socket.destroy()
      socket.write(frame(JSON.stringify({ id: m.id, result: { echoed: m.method } })))
    }
  })
  socket.on('error', () => {})
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const url = `ws://127.0.0.1:${server.address().port}/devtools/page/test`

const cdp = await devtools(url)
const r = await cdp.send('Page.enable')
expect('a call is answered', r?.echoed === 'Page.enable')

const t0 = Date.now()
const closing = await cdp.send('Browser.close').then(
  () => 'answered',
  (e) => `error: ${e.message}`
)
expect('Browser.close on a dropped connection ends with an error', closing.startsWith('error'), `${closing} after ${Date.now() - t0} ms`)

const after = await Promise.race([
  cdp.send('Page.enable').then(() => 'answered', (e) => `error: ${e.message}`),
  new Promise((r) => setTimeout(() => r('still waiting after 2 s'), 2000))
])
expect('a call after the connection closed fails at once', after.startsWith('error'), after)

const waited = await Promise.race([cdp.once('Page.loadEventFired', 1000).then(() => 'ended'), new Promise((r) => setTimeout(() => r('still waiting'), 3000))])
expect('waiting for an event still ends', waited === 'ended', waited)

cdp.close()
server.close()
clearTimeout(watchdog)
console.log(failures ? `${failures} failed` : 'all passed')
process.exit(failures ? 1 : 0)
