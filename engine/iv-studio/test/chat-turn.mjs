// One message of the chat from end to end (src/service/agentchat.js startChatTurn): a real tools process (a stand-in,
// fixtures/chat-turn-server.mjs) and a stand-in relay. What happens when the turn is cut short: stopped at an Allow card,
// stopped while a step runs, and out of time. And that the next message goes on from what was done.
//   node test/chat-turn.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { applyChatEvent, newChat, startChatTurn } from '../src/service/agentchat.js'
import { readHistory } from '../src/service/sitechat.js'

const here = path.dirname(fileURLToPath(import.meta.url))
let n = 0
const ok = async (label, fn) => {
  await fn()
  console.log(`ok  ${label}`)
  n++
}
const made = []
const tmp = () => (made.push(fs.mkdtempSync(path.join(os.tmpdir(), 'ivs-turn-'))), made.at(-1))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const until = async (what, ms = 8000) => {
  for (const t0 = Date.now(); Date.now() - t0 < ms; ) {
    const v = await what()
    if (v) return v
    await sleep(40)
  }
  throw new Error('waited too long')
}

// the relay: answers each round with the next scripted message, and keeps what it was sent
const script = []
const sent = []
const relay = http.createServer((q, s) => {
  let body = ''
  q.on('data', (c) => (body += c))
  q.on('end', () => {
    sent.push(JSON.parse(body || '{}'))
    const m = script.shift() || { content: '好了。' }
    s.setHeader('content-type', 'application/json')
    s.end(JSON.stringify({ choices: [{ message: { role: 'assistant', ...m } }], usage: { prompt_tokens: 10, completion_tokens: 2 } }))
  })
})
await new Promise((r) => relay.listen(0, '127.0.0.1', r))
process.env.IV_STUDIO_TEXT = `http://127.0.0.1:${relay.address().port}`
process.env.YY_ENGINE_TOKEN = 'test'
const call = (name, args = {}, id = 'c1') => ({ content: null, tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] })

const start = ({ dir, message = '做吧', limitMs, log }) => {
  const events = []
  const chat = newChat({ id: 'x' })
  const turn = startChatTurn({
    dir,
    message,
    mcp: { command: process.execPath, args: [path.join(here, 'fixtures/chat-turn-server.mjs')], env: { FAKE_LOG: log || '' } },
    model: 'm',
    pollMs: 40,
    ...(limitMs ? { limitMs } : {}),
    onEvent: (e) => (events.push(e), applyChatEvent(chat, e))
  })
  return { turn, events, chat }
}
const steps = (chat) => chat.entries.filter((e) => e.kind === 'step')

await ok('stopped while its Allow card is up: the step says it was not done, the card is closed, and it never ran', async () => {
  const dir = tmp()
  const log = path.join(dir, 'ran.log')
  script.push(call('make_image', { prompt: '猫' }))
  const { turn, events, chat } = start({ dir, log })
  await until(() => events.some((e) => e.type === 'ask'))
  turn.stop()
  const r = await turn.promise
  assert.equal(r.ok, false)
  assert.equal(r.error, '已停止。')
  assert.equal(steps(chat)[0].error, '已停止，这一步没有做。')
  assert.equal(chat.entries.find((e) => e.kind === 'ask').answer, 'moot')
  assert.ok(!fs.existsSync(log), 'the tool never got to its work')
  assert.match(readHistory(dir).at(-1).content, /was not done/)
})
await ok('stopped after Allow, while the step runs: it may have been done, and both the person and the model are told so', async () => {
  const dir = tmp()
  const log = path.join(dir, 'ran.log')
  script.push(call('make_image', { prompt: '猫' }))
  const { turn, events, chat } = start({ dir, log })
  const ask = await until(() => events.find((e) => e.type === 'ask'))
  assert.equal(turn.answer(ask.ask.id, true), true)
  await until(() => fs.existsSync(log))
  turn.stop()
  const r = await turn.promise
  assert.equal(r.error, '已停止。')
  assert.match(steps(chat)[0].error, /可能已经做了/)
  assert.match(readHistory(dir).at(-1).content, /may have been done/)
  assert.equal(chat.entries.find((e) => e.kind === 'ask').answer, 'allow')
})
await ok('the message after a stopped one goes on from what was done', async () => {
  const dir = tmp()
  script.push(call('create_edit', { name: '片子' }), call('create_edit', { name: '第二个', ms: 5000 }, 'c2'))
  const { turn, events } = start({ dir })
  await until(() => events.filter((e) => e.type === 'step').length === 2)
  turn.stop()
  await turn.promise
  sent.length = 0
  script.push({ content: '接着做完了。' })
  const next = start({ dir, message: '继续' })
  const r = await next.turn.promise
  assert.equal(r.ok, true)
  const roles = sent[0].messages.map((m) => m.role)
  assert.deepEqual(roles, ['system', 'user', 'assistant', 'tool', 'assistant', 'tool', 'user'])
  assert.match(sent[0].messages[3].content, /"id":"e1"/, 'the edit that was made is still known')
  assert.match(sent[0].messages[5].content, /Stop/)
  for (const m of sent[0].messages.filter((x) => x.role === 'assistant')) assert.equal(m.tool_calls.length, 1)
})
await ok('out of time: the step it was on is marked, and the person is told why it stopped', async () => {
  const dir = tmp()
  script.push(call('create_edit', { name: '慢', ms: 5000 }))
  const { turn, chat } = start({ dir, limitMs: 700 })
  const r = await turn.promise
  assert.equal(r.ok, false)
  assert.match(r.error, /到了一条消息的上限/)
  assert.match(steps(chat)[0].error, /已停止/)
})
await ok('a step the person did not allow says so plainly, and the turn goes on', async () => {
  const dir = tmp()
  script.push(call('make_image', { prompt: '猫', ms: 0 }), { content: '那就不画了。' })
  const { turn, events, chat } = start({ dir })
  const ask = await until(() => events.find((e) => e.type === 'ask'))
  turn.answer(ask.ask.id, false)
  const r = await turn.promise
  assert.equal(r.ok, true)
  assert.equal(steps(chat)[0].error, '你没有允许，这一步没有做。')
  assert.match(steps(chat)[0].detail, /Don't allow/)
  assert.equal(chat.entries.at(-1).text, '那就不画了。')
})

relay.close()
for (const d of made) fs.rmSync(d, { recursive: true, force: true })
console.log(`${n} checks passed`)
