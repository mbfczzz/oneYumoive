// The site assistant's turn (src/service/sitechat.js) when things go wrong: a model that answers oddly, and a turn that
// is cut short.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
const { madeFiles, trimHistory, SITE_TOOLS, TOOLBOXES, siteTurn, readHistory, openaiMessages } = await import('../src/service/sitechat.js')
const { applyChatEvent, newChat } = await import('../src/service/agentchat.js')

let n = 0
const ok = async (label, fn) => {
  await fn()
  console.log(`ok  ${label}`)
  n++
}
const made = []
const tmp = () => (made.push(fs.mkdtempSync(path.join(os.tmpdir(), 'ivs-site-'))), made.at(-1))
const boxed = Object.values(TOOLBOXES).flatMap((b) => b.tools)
const fakeServer = (calls = [], how = {}) => ({
  listTools: async () => ({ tools: [...SITE_TOOLS, ...boxed].map((name) => ({ name, description: `${name} does its thing`, inputSchema: { type: 'object', properties: {} } })) }),
  callTool: async ({ name, arguments: args }) => {
    calls.push([name, args])
    if (how[name]) return how[name](args)
    return { content: [{ type: 'text', text: JSON.stringify({ did: name, ...args }) }] }
  },
  close: async () => {}
})
const say = (content, more = {}) => ({ choices: [{ message: { role: 'assistant', content }, ...more }], usage: {} })
const call = (name, args, id = 'c1') => ({ choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ id, type: 'function', function: { name, arguments: typeof args === 'string' ? args : JSON.stringify(args || {}) } }] } }], usage: {} })
// rounds: a list of answers (or functions giving one), one per round
const turn = ({ dir, rounds, calls = [], events = [], how = {}, text = 'hello', sent = [] }) =>
  siteTurn({
    dir,
    system: 'sys',
    text,
    model: 'm',
    connect: async () => fakeServer(calls, how),
    round: async (q) => {
      sent.push(q.messages)
      const r = rounds.shift()
      if (!r) return say('done')
      return typeof r === 'function' ? r(q) : r
    },
    emit: (e) => events.push(e)
  })
const chatOf = (events) => events.reduce((c, e) => applyChatEvent(c, e.type === 'step' ? { ...e, label: e.tool } : e), newChat({ id: 'x' }))

await ok('an answer that comes as a list of parts is read as its text', async () => {
  const events = []
  const r = await turn({ dir: tmp(), events, rounds: [say([{ type: 'text', text: '你好' }, { type: 'text', text: '，在的。' }])] }).done
  assert.equal(r.ok, true)
  assert.equal(events.find((e) => e.type === 'end').text, '你好，在的。')
})
await ok('a model that says nothing and does nothing: the person is told so, and nothing empty is kept', async () => {
  const dir = tmp()
  const events = []
  const r = await turn({ dir, events, rounds: [say('')] }).done
  assert.equal(r.ok, false)
  assert.match(r.error, /没有回答/)
  assert.ok(!events.some((e) => e.type === 'end' && e.ok), 'not shown as done')
  assert.ok(!readHistory(dir).some((m) => m.role === 'assistant' && !m.content && !m.tool_calls), 'no empty answer in the saved conversation')
  // and the next message still goes out as a well-formed conversation
  const sent = []
  const r2 = await turn({ dir, sent, rounds: [say('在')] }).done
  assert.equal(r2.ok, true)
  assert.ok(sent[0].every((m) => m.role !== 'assistant' || m.content || m.tool_calls))
})
await ok('nothing said after steps were done is still a plain "done"', async () => {
  const events = []
  const r = await turn({ dir: tmp(), events, rounds: [call('list_edits', {}), say('')] }).done
  assert.equal(r.ok, true)
  assert.equal(events.find((e) => e.type === 'end').text, '好了。')
})
await ok('arguments that were cut off are not run as an empty call: the model is told, the person reads plain words', async () => {
  const calls = []
  const events = []
  const sent = []
  const r = await turn({ dir: tmp(), calls, events, sent, rounds: [call('edit_timeline', '{"editId":"e1","ops":[{"op":"add_title","content":"很长的'), call('edit_timeline', { editId: 'e1', ops: [] }, 'c2')] }).done
  assert.equal(r.ok, true)
  assert.deepEqual(calls, [['edit_timeline', { editId: 'e1', ops: [] }]], 'the cut-off call never reached the tool')
  const told = sent[1].filter((m) => m.role === 'tool').pop().content
  assert.match(told, /cut off|not complete/i)
  const err = events.find((e) => e.type === 'stepError')
  assert.match(err.text, /没有传完整/)
  assert.ok(!/[A-Za-z]{4,}/.test(err.text), `plain words for the person: ${err.text}`)
  // what goes back to the model is still valid JSON
  for (const m of sent[1]) for (const c of m.tool_calls || []) JSON.parse(c.function.arguments)
})
await ok('a tool that does not exist: the step is marked as such and explained plainly; the model gets the names', async () => {
  const events = []
  const sent = []
  await turn({ dir: tmp(), events, sent, rounds: [call('fly_to_the_moon', {})] }).done
  const step = events.find((e) => e.type === 'step')
  assert.equal(step.unknown, true)
  const err = events.find((e) => e.type === 'stepError')
  assert.match(err.text, /没有的功能/)
  assert.match(err.detail, /no tool called fly_to_the_moon/)
  assert.match(sent[1].filter((m) => m.role === 'tool').pop().content, /open_toolbox/)
})
await ok('the same failing call again is not run twice, and reads plainly', async () => {
  const calls = []
  const events = []
  const how = { get_edit: () => ({ isError: true, content: [{ type: 'text', text: 'No edit nope' }] }) }
  await turn({ dir: tmp(), calls, events, how, rounds: [call('get_edit', { editId: 'nope' }), call('get_edit', { editId: 'nope' }, 'c2')] }).done
  assert.equal(calls.length, 1)
  const errs = events.filter((e) => e.type === 'stepError')
  assert.equal(errs.length, 2)
  assert.equal(errs[0].text, 'No edit nope', "a tool's own words are shown as they are")
  assert.match(errs[1].text, /已经失败过/)
  const chat = chatOf(events)
  const steps = chat.entries.filter((e) => e.kind === 'step')
  assert.equal(steps[1].error, errs[1].text)
  assert.match(steps[1].detail, /already tried/)
})
await ok('a call that failed may be made again once something was changed since: what was missing may be there now', async () => {
  const calls = []
  const events = []
  let missing = true
  const how = { site_do: ({ action }) => (action === 'change_movie' ? ((missing = false), { content: [{ type: 'text', text: '{"ok":true}' }] }) : missing ? { isError: true, content: [{ type: 'text', text: '还有 1 处需要先处理' }] } : { content: [{ type: 'text', text: '{"id":"j1"}' }] }) }
  const film = { action: 'make_movie_video', args: { movie: 'p1' } }
  await turn({ dir: tmp(), calls, events, how, rounds: [call('site_do', film), call('site_do', { action: 'change_movie', args: { movie: 'p1' } }, 'c2'), call('site_do', film, 'c3')] }).done
  assert.equal(calls.length, 3)
  assert.equal(events.filter((e) => e.type === 'stepError').length, 1)
})
await ok('arguments the tool refuses read plainly, with the detail kept', async () => {
  const events = []
  const how = { edit_timeline: () => { throw new Error('MCP error -32602: Input validation error: Invalid arguments for tool edit_timeline: [{"code":"invalid_type","expected":"array","path":["ops"]}]') } }
  await turn({ dir: tmp(), events, how, rounds: [call('edit_timeline', { editId: 'e1', ops: 'x' })] }).done
  const err = events.find((e) => e.type === 'stepError')
  assert.match(err.text, /内容不对/)
  assert.match(err.detail, /invalid_type/)
})
await ok('a turn that breaks off (the relay fails mid-way) keeps what was done, so the next message goes on from there', async () => {
  const dir = tmp()
  const calls = []
  const r = await turn({ dir, calls, rounds: [call('create_edit', { name: '片子' }), () => { throw Object.assign(new Error('模型服务暂时出了问题'), { status: 502 }) }] }).done
  assert.equal(r.ok, false)
  const h = readHistory(dir)
  assert.deepEqual(h.map((m) => m.role), ['user', 'assistant', 'tool'])
  assert.match(h[2].content, /create_edit/)
  const sent = []
  await turn({ dir, sent, text: '继续', rounds: [say('接着做')] }).done
  const roles = sent[0].map((m) => m.role)
  assert.deepEqual(roles, ['system', 'user', 'assistant', 'tool', 'user'])
  assert.equal(sent[0][2].tool_calls[0].id, sent[0][3].tool_call_id, 'the result still answers its call')
})
await ok('stopped in the middle of two calls: the first is kept as done, the second is told as not done', async () => {
  const dir = tmp()
  const calls = []
  let t = null
  const two = { choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ id: 'a', type: 'function', function: { name: 'create_edit', arguments: '{"name":"片子"}' } }, { id: 'b', type: 'function', function: { name: 'list_edits', arguments: '{}' } }] } }], usage: {} }
  const how = { create_edit: (args) => (t.cancel(), { content: [{ type: 'text', text: JSON.stringify({ id: 'e9', ...args }) }] }) }
  t = turn({ dir, calls, how, rounds: [two] })
  const r = await t.done
  assert.equal(r.ok, false)
  assert.equal(r.error, '已停止。')
  assert.deepEqual(calls.map((c) => c[0]), ['create_edit'])
  const h = readHistory(dir)
  assert.deepEqual(h.map((m) => m.role), ['user', 'assistant', 'tool', 'tool'])
  assert.match(h[2].content, /e9/)
  assert.match(h[3].content, /not done|stopped/i)
  // the conversation that goes out next pairs every call with its answer
  const msgs = openaiMessages('sys', [...h, { role: 'user', content: '继续' }])
  const ids = msgs.find((m) => m.tool_calls).tool_calls.map((c) => c.id)
  assert.deepEqual(msgs.filter((m) => m.role === 'tool').map((m) => m.tool_call_id), ids)
})
await ok('stopped while a tool is running: the model is told it may have gone through, the person is told it was stopped', async () => {
  const dir = tmp()
  const events = []
  let t = null
  const how = { make_shot: () => new Promise((_, no) => (t.cancel(), setTimeout(() => no(new Error('MCP error -32000: Connection closed')), 5))) }
  t = turn({ dir, events, how, rounds: [call('make_shot', { prompt: 'x' })] })
  const r = await t.done
  assert.equal(r.ok, false)
  const h = readHistory(dir)
  assert.match(h.at(-1).content, /may have (gone through|been done)/i)
  const err = events.find((e) => e.type === 'stepError')
  assert.match(err.text, /停止/)
  assert.ok(!/Connection closed/.test(err.text))
})
await ok('an answer cut off for length says so', async () => {
  const events = []
  await turn({ dir: tmp(), events, rounds: [say('说到一半', { finish_reason: 'length' })] }).done
  assert.match(events.find((e) => e.type === 'end').text, /^说到一半[\s\S]*截断/)
})
await ok('thinking left in the answer is not shown, in either shape', async () => {
  const events = []
  await turn({ dir: tmp(), events, rounds: [say('<think>想一想</think>好的。')] }).done
  assert.equal(events.find((e) => e.type === 'end').text, '好的。')
  const events2 = []
  await turn({ dir: tmp(), events: events2, rounds: [say([{ type: 'thinking', thinking: '想' }, { type: 'text', text: '好的。' }])] }).done
  assert.equal(events2.find((e) => e.type === 'end').text, '好的。')
})

await ok('one very long turn keeps its beginning: the history never starts with a result nobody asked for', async () => {
  const h = [{ role: 'user', content: 'old' }, { role: 'assistant', content: 'yes' }, { role: 'user', content: 'do it all' }]
  for (let i = 0; i < 40; i++) h.push({ role: 'assistant', content: '', tool_calls: [{ id: `c${i}`, function: { name: 'get_edit', arguments: '{}' } }] }, { role: 'tool', content: `r${i}`, tool_name: 'get_edit' })
  const t = trimHistory(h)
  assert.equal(t[0].content, 'do it all')
  assert.equal(t.length, 81)
  assert.notEqual(trimHistory(h.slice(4))[0].role, 'tool', 'even with nobody in it')
})
await ok('an export asked about later is still handed over', () => {
  assert.equal(madeFiles('get_edit_export', JSON.stringify({ state: 'none', lastFinished: { file: '/v/a.mp4' } }))[0].path, '/v/a.mp4')
  assert.deepEqual(madeFiles('get_edit_export', JSON.stringify({ state: 'running', file: null })), [])
})
await ok('a question with options is shown as one, ends the turn, and the answer goes on from it', async () => {
  const dir = tmp()
  const events = []
  const calls = []
  const ask = { choices: [{ message: { role: 'assistant', content: null, tool_calls: [
    { id: 'a', type: 'function', function: { name: 'ask_person', arguments: JSON.stringify({ question: '用哪一版？', options: [{ label: '第 1 版', note: '更暖' }, '第 2 版', '第 2 版'] }) } },
    { id: 'b', type: 'function', function: { name: 'make_shot', arguments: '{}' } }
  ] } }], usage: {} }
  const r = await turn({ dir, events, calls, rounds: [ask] }).done
  assert.equal(r.ok, true)
  assert.deepEqual(events.find((e) => e.type === 'choice'), { type: 'choice', question: '用哪一版？', options: [{ label: '第 1 版', note: '更暖' }, { label: '第 2 版', note: '' }], several: false })
  assert.deepEqual(calls, [], 'what came after the question is not run')
  assert.equal(events.filter((e) => e.type === 'step').length, 0)
  const h = readHistory(dir)
  assert.deepEqual(h.map((m) => m.role), ['user', 'assistant', 'tool', 'tool'], 'every call is answered')
  const chat = newChat({ id: 'q' })
  for (const e of events) applyChatEvent(chat, e)
  assert.deepEqual(chat.entries.map((e) => e.kind), ['choice'])
})
await ok('a question without real options is sent back to the model, not shown', async () => {
  const events = []
  await turn({ dir: tmp(), events, rounds: [call('ask_person', { question: '好吗？', options: ['好'] }), say('那我继续。')] }).done
  assert.ok(!events.some((e) => e.type === 'choice'))
  assert.equal(events.find((e) => e.type === 'end').text, '那我继续。')
})
for (const d of made) fs.rmSync(d, { recursive: true, force: true })
console.log(`${n} checks passed`)
