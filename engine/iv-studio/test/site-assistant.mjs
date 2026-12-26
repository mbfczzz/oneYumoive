// The website's assistant (src/service/sitechat.js): the boxes of extra tools it opens on demand, and what it hands the
// chat to play or download. Node only: the model and the tools are stood in for.
//   node test/site-assistant.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { answerWords, endsAsking, lessAttached, openaiMessages, roomy, SITE_TOOLS, TOOLBOXES, OPEN_TOOLBOX, madeFiles, readBoxes, siteTurn, toolResult, trimHistory } from '../src/service/sitechat.js'

import { chatDescription, openChoice } from '../src/service/chatsteps.js'
import { applyChatEvent, newChat } from '../src/service/agentchat.js'

let n = 0
const ok = async (label, fn) => {
  await fn()
  console.log(`ok  ${label}`)
  n++
}
const made = []
const tmp = () => (made.push(fs.mkdtempSync(path.join(os.tmpdir(), 'ivs-site-'))), made.at(-1))
const boxed = Object.values(TOOLBOXES).flatMap((b) => b.tools)
// a stand-in MCP server: every tool the site offers or keeps in a box, each answering with its own name
const fakeServer = (calls = []) => ({
  listTools: async () => ({ tools: [...SITE_TOOLS, ...boxed].map((name) => ({ name, description: `${name} does its thing`, inputSchema: { type: 'object', properties: {} } })) }),
  callTool: async ({ name, arguments: args }) => (calls.push([name, args]), { content: [{ type: 'text', text: JSON.stringify({ did: name, ...args }) }] }),
  close: async () => {}
})
// a stand-in model: says the scripted tool calls one round at a time, then answers in words; keeps what it was offered
const model = (script, seen = []) => async ({ tools, messages }) => {
  seen.push(tools.map((t) => t.function.name))
  const step = script.shift()
  if (!step) return { choices: [{ message: { role: 'assistant', content: `done: ${messages.filter((m) => m.role === 'tool').pop()?.content || ''}` } }], usage: {} }
  return { choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ id: `c${seen.length}`, type: 'function', function: { name: step[0], arguments: JSON.stringify(step[1] || {}) } }] } }], usage: {} }
}
const run = async ({ dir, script, calls = [], seen = [], events = [] }) => {
  const r = await siteTurn({ dir, system: 'sys', text: 'hello', model: 'm', connect: async () => fakeServer(calls), round: model(script, seen), emit: (e) => events.push(e) }).done
  return { r, calls, seen, events }
}

await ok('no tool is in two places, and every box is described', () => {
  assert.equal(new Set(boxed).size, boxed.length, 'a tool sits in one box')
  assert.deepEqual(boxed.filter((t) => SITE_TOOLS.includes(t)), [], 'a boxed tool is not also an everyday tool')
  for (const [k, b] of Object.entries(TOOLBOXES)) assert.ok(b.label && b.use.length > 20 && b.tools.length, k)
  for (const k of Object.keys(TOOLBOXES)) assert.ok(OPEN_TOOLBOX.function.description.includes(`${k}: `), `the model is told what ${k} is for`)
  assert.deepEqual(OPEN_TOOLBOX.function.parameters.properties.box.enum, Object.keys(TOOLBOXES))
})
await ok('a chat starts with the everyday tools and the way to get more, nothing from a box', async () => {
  const { r, seen } = await run({ dir: tmp(), script: [] })
  assert.equal(r.ok, true)
  assert.equal(seen[0].length, SITE_TOOLS.length + 2)
  assert.ok(seen[0].includes('open_toolbox') && seen[0].includes('make_shot'))
  assert.deepEqual(seen[0].filter((t) => boxed.includes(t)), [])
})
await ok('opening a box: its tools are there from the next round, the step says which box, the server is not asked', async () => {
  const dir = tmp()
  const { r, calls, seen, events } = await run({ dir, script: [['open_toolbox', { box: 'cast' }], ['save_character', { name: '阿青' }]] })
  assert.equal(r.ok, true)
  assert.ok(!seen[0].includes('save_character') && seen[1].includes('save_character') && seen[1].includes('design_voice'))
  assert.ok(!seen[1].includes('shinobi'), 'only the box that was asked for')
  assert.deepEqual(calls, [['save_character', { name: '阿青' }]], 'open_toolbox never reaches the tools server')
  const step = events.find((e) => e.type === 'step' && e.tool === 'open_toolbox')
  assert.equal(step.box, '角色和声音')
  assert.deepEqual(readBoxes(dir), ['cast'])
  const told = JSON.parse(fs.readFileSync(path.join(dir, 'history.json'), 'utf8')).find((m) => m.role === 'tool' && m.tool_name === 'open_toolbox')
  assert.match(told.content, /cast box is open.*save_character.*keep_voice/)
})
await ok('the box stays open in the same chat, and only there', async () => {
  const dir = tmp()
  await run({ dir, script: [['open_toolbox', { box: 'smartcut' }]] })
  const again = await run({ dir, script: [] })
  assert.ok(again.seen[0].includes('shinobi') && again.seen[0].includes('shinobi_tools'))
  const other = await run({ dir: tmp(), script: [] })
  assert.ok(!other.seen[0].includes('shinobi'))
})
await ok('a boxed tool called by name before its box is open: the box opens and the call goes through', async () => {
  const dir = tmp()
  const { r, calls, seen, events } = await run({ dir, script: [['rename_project', { projectId: 'p1', name: '雨夜' }]] })
  assert.equal(r.ok, true)
  assert.deepEqual(calls, [['rename_project', { projectId: 'p1', name: '雨夜' }]])
  assert.ok(!events.some((e) => e.type === 'stepError'))
  assert.ok(seen[1].includes('rename_project') && seen[1].includes('list_sounds'), 'the rest of its box came with it')
  assert.deepEqual(readBoxes(dir), ['library'])
})
await ok('a box that does not exist and a tool that does not exist are said so, with the boxes named', async () => {
  const { events, calls } = await run({ dir: tmp(), script: [['open_toolbox', { box: 'everything' }], ['fly_to_the_moon', {}]] })
  const errs = events.filter((e) => e.type === 'stepError')
  assert.equal(errs.length, 2)
  // the model is told which boxes and tools there are; the person reads plain words
  assert.match(errs[0].detail, /no box called "everything".*cast, film, library, smartcut/)
  assert.match(errs[1].detail, /no tool called fly_to_the_moon.*open_toolbox for more \(cast, film, library, smartcut\)/)
  assert.deepEqual(errs.map((e) => e.text), ['助手想拿一组这里没有的工具。', '助手想用一个这里没有的功能，没有做。'])
  assert.deepEqual(calls, [])
})
await ok('what the chat can play or download: lines and candidate voices play, the zip and a finished export download', () => {
  assert.deepEqual(madeFiles('design_voice', JSON.stringify({ candidates: [{ number: 1, file: '/d/a.wav' }, { number: 2, file: '/d/b.wav' }], sampleLine: '嗨' })), [
    { path: '/d/a.wav', name: '第 1 版', kind: 'sound' },
    { path: '/d/b.wav', name: '第 2 版', kind: 'sound' }
  ])
  const line = '今天的雨下得真大，我们改天再去吧，好不好？你说呢，要不要等一等再走'
  assert.deepEqual(madeFiles('speak_line', JSON.stringify({ file: '/l/x.wav', text: line })), [{ path: '/l/x.wav', name: `“${line.slice(0, 28)}…”`, kind: 'sound' }], 'a long line is named by its first 28 characters')
  assert.deepEqual(madeFiles('speak_line', JSON.stringify({ file: '/l/z.wav', text: '走吧。' })), [{ path: '/l/z.wav', name: '“走吧。”', kind: 'sound' }])
  assert.deepEqual(madeFiles('speak_film_line', JSON.stringify({ file: '/l/y.wav', duration: 2 })), [{ path: '/l/y.wav', name: '这个镜头的台词', kind: 'sound' }])
  assert.deepEqual(madeFiles('export_edit_for_editors', JSON.stringify({ zip: '/v/Edits/片子 - 给剪辑软件 2026-12-24-14-49.zip' })), [{ path: '/v/Edits/片子 - 给剪辑软件 2026-12-24-14-49.zip', name: '片子 - 给剪辑软件 2026-12-24-14-49.zip', kind: 'file' }])
  assert.deepEqual(madeFiles('get_edit_export', JSON.stringify({ state: 'done', file: 'C:\\v\\Edits\\a.mp4' })), [{ path: 'C:\\v\\Edits\\a.mp4', name: 'a.mp4', kind: 'video' }])
  assert.deepEqual(madeFiles('get_edit_export', JSON.stringify({ state: 'running', file: null })), [])
  assert.deepEqual(madeFiles('export_edit', JSON.stringify({ state: 'done', file: '/v/Edits/b.mp4' })), [{ path: '/v/Edits/b.mp4', name: 'b.mp4', kind: 'video' }], 'in the chat an export answers when it is ready')
  assert.deepEqual(madeFiles('export_edit', JSON.stringify({ state: 'running', file: null })), [])
  assert.deepEqual(madeFiles('speak_line', 'Error: no voice'), [])
  assert.deepEqual(madeFiles('list_voices', JSON.stringify({ items: [{ file: '/x.wav' }] })), [], 'only the tools that make something to hand over')
})
await ok("Smart Cut's guides come through long; everything else keeps the short limit", () => {
  const long = 'guide '.repeat(3000) // 18,000 characters
  const res = { content: [{ type: 'text', text: long }] }
  assert.ok(toolResult(res).text.length < 6200 && toolResult(res).text.includes('cut here'))
  assert.equal(toolResult(res, 48000).text, long.trim())
})
await ok('a step that shows somewhere says where before it runs, waits for the window, then says what it made', async () => {
  const order = []
  const calls = []
  const server = fakeServer(calls)
  const callTool = server.callTool
  server.callTool = async (c) => (order.push(`run ${c.name}`), callTool(c))
  // the stand-in tools answer with their own arguments: create_edit's answer has no id, trim_silences names its edit
  const events = []
  const r = await siteTurn({
    dir: tmp(),
    system: 'sys',
    text: 'hello',
    model: 'm',
    connect: async () => server,
    round: model([['list_edits', {}], ['trim_silences', { editId: 'e1' }], ['export_edit_for_editors', { editId: 'e1' }]]),
    emit: (e) => (events.push(e), e.type === 'act' && order.push(`${e.phase} ${e.tool}`)),
    watch: async (id) => {
      order.push(`wait ${id}`)
      await new Promise((res) => setTimeout(res, 20))
      order.push(`there ${id}`)
    }
  }).done
  assert.equal(r.ok, true)
  assert.deepEqual(order, ['run list_edits', 'done list_edits', 'start trim_silences', 'wait step-2', 'there step-2', 'run trim_silences', 'done trim_silences', 'start export_edit_for_editors', 'wait step-3', 'there step-3', 'run export_edit_for_editors', 'done export_edit_for_editors'], 'a look-up of a list is not waited for; a change waits for the window first')
  const acts = events.filter((e) => e.type === 'act')
  assert.equal(acts[0].place, null, 'a finished step with no place still says it is done (lists are read again)')
  assert.deepEqual(acts[1].place, { page: 'edit', id: 'e1', things: ['timeline'] })
  assert.deepEqual(acts[3].place.things, ['handoff', 'timeline'])
  assert.equal(acts[1].id, 'step-2', 'an act carries its step')
})
await ok('nobody watching: nothing waits, and a failed step says so', async () => {
  const server = fakeServer([])
  server.callTool = async () => ({ isError: true, content: [{ type: 'text', text: 'No edit e404.' }] })
  const events = []
  const r = await siteTurn({ dir: tmp(), system: 'sys', text: 'hello', model: 'm', connect: async () => server, round: model([['trim_silences', { editId: 'e404' }]]), emit: (e) => events.push(e) }).done
  assert.equal(r.ok, true)
  assert.deepEqual(events.filter((e) => e.type === 'act').map((e) => e.phase), ['start', 'fail'])
})
await ok('stopped while a step waits for the window: the step says it was not done, the tool never runs, nothing more is started', async () => {
  const calls = []
  const events = []
  let turn = null
  turn = siteTurn({
    dir: tmp(),
    system: 'sys',
    text: 'hello',
    model: 'm',
    connect: async () => fakeServer(calls),
    round: async () => ({ choices: [{ message: { role: 'assistant', content: null, tool_calls: [['trim_silences', { editId: 'e1' }], ['export_edit', { editId: 'e2' }]].map(([name, a], i) => ({ id: `c${i}`, type: 'function', function: { name, arguments: JSON.stringify(a) } })) } }], usage: {} }),
    emit: (e) => events.push(e),
    watch: async () => {
      turn.cancel()
      await new Promise((res) => setTimeout(res, 10))
    }
  })
  const r = await turn.done
  assert.deepEqual([r.ok, r.error], [false, '已停止。'])
  assert.deepEqual(calls, [], 'no tool ran')
  assert.deepEqual(events.filter((e) => e.type === 'step').map((e) => e.tool), ['trim_silences'], 'the second call is not even shown as a step')
  assert.deepEqual(events.filter((e) => e.type === 'stepError').map((e) => [e.id, e.text]), [['step-1', '已停止，这一步没有做。']])
})
await ok('odd answers from a model do not break the turn: a box called "constructor", arguments that are null or a list', async () => {
  const { r, events, calls } = await run({ dir: tmp(), script: [['open_toolbox', { box: 'constructor' }], ['open_toolbox', { box: '__proto__' }], ['open_toolbox', null], ['list_edits', [1, 2]]] })
  assert.equal(r.ok, true)
  assert.equal(events.filter((e) => e.type === 'stepError').length, 3, 'three boxes that are not there')
  assert.deepEqual(calls, [['list_edits', {}]], 'a list is not a set of arguments: the tool gets none')
})
await ok('a file to hand over is read from the whole result, however much the model\'s copy was shortened', async () => {
  const media = Array.from({ length: 140 }, (_, i) => `/data/engine/videos/IV Studio/Edits/一部名字很长的片子的剪辑 - 给剪辑软件 2026-12-24-15-44/Media/shot ${i} with a long descriptive name.mp4`)
  const zip = '/data/engine/videos/IV Studio/Edits/一部名字很长的片子的剪辑 - 给剪辑软件 2026-12-24-15-44.zip'
  const server = fakeServer([])
  server.callTool = async () => ({ content: [{ type: 'text', text: JSON.stringify({ folder: zip.slice(0, -4), zip, media }) }] })
  const events = []
  await siteTurn({ dir: tmp(), system: 'sys', text: 'hello', model: 'm', connect: async () => server, round: model([['export_edit_for_editors', { editId: 'e1' }]]), emit: (e) => events.push(e) }).done
  assert.deepEqual(events.find((e) => e.type === 'file')?.files, [{ path: zip, name: zip.split('/').pop(), kind: 'file' }])
})
// a model that answers each round from a list of whole messages; keeps the tools and messages each round got
const talker = (script, seen = []) => async ({ tools, messages }) => {
  seen.push({ tools: tools.map((t) => t.function.name), messages })
  const m = script.shift()
  if (m instanceof Error) throw m
  return { choices: [{ message: { role: 'assistant', content: m?.say ?? null, ...(m?.calls ? { tool_calls: m.calls.map(([name, args], i) => ({ id: `t${seen.length}_${i}`, type: 'function', function: { name, arguments: JSON.stringify(args) } })) } : {}) } }], usage: { prompt_tokens: 10 } }
}
const talk = async (script, more = {}) => {
  const dir = more.dir || tmp()
  const [seen, calls, events] = [[], [], []]
  const r = await siteTurn({ dir, system: 'sys', text: 'hello', model: 'm', connect: async () => fakeServer(calls), round: talker(script, seen), emit: (e) => events.push(e), ...more }).done
  return { r, seen, calls, events, history: JSON.parse(fs.readFileSync(path.join(dir, 'history.json'), 'utf8')) }
}
const Q = { question: '要哪种？', options: ['冷', '暖'] }
// every call has its answer, in order: anything else is refused by the relay
const paired = (h) => h.forEach((m, i) => m.tool_calls && assert.deepEqual(h.slice(i + 1, i + 1 + m.tool_calls.length).map((x) => x.tool_name), m.tool_calls.map((c) => c.function.name)))
await ok('a question that was not shown: nothing that came after it is done, and it is asked again', async () => {
  const { calls, events, history } = await talk([{ calls: [['list_edits', {}], ['ask_person', { question: '要哪种？', options: ['冷'] }], ['create_edit', { name: 'x' }]] }, { calls: [['ask_person', Q]] }])
  assert.deepEqual(calls.map((c) => c[0]), ['list_edits'])
  assert.equal(events.filter((e) => e.type === 'choice').length, 1)
  paired(history)
})
await ok('a question at the step limit still reaches the person; other calls there do not', async () => {
  const at = await talk([{ calls: [['list_edits', {}]] }, { calls: [['ask_person', Q]] }], { maxSteps: 1 })
  assert.equal(at.r.ok, true)
  assert.ok(at.events.some((e) => e.type === 'choice'))
  const over = await talk([{ calls: [['list_edits', {}]] }, { calls: [['list_edits', {}]] }], { maxSteps: 1 })
  assert.equal(over.r.ok, false)
})
await ok('a question in plain words is turned into options, and not shown twice', async () => {
  const chat = newChat({ id: 'c' })
  const { r, seen, events, history } = await talk([{ say: '两种都能做。要哪种？' }, { calls: [['ask_person', Q]] }])
  assert.equal(r.ok, true)
  assert.deepEqual(seen[1].tools, ['ask_person'])
  events.forEach((e) => applyChatEvent(chat, e))
  assert.deepEqual(chat.entries.map((e) => [e.kind, e.text || e.question]), [['agent', '两种都能做。'], ['choice', '要哪种？']])
  assert.ok(!JSON.stringify(history).includes('note from the website'), 'the note is not kept')
  paired(history)
})
await ok('no card comes of it (the model says no, or the relay fails): the reply stays as it was, once', async () => {
  for (const second of [{ say: 'OK' }, new Error('502'), { calls: [['ask_person', { question: '？', options: [] }]] }]) {
    const chat = newChat({ id: 'c' })
    const { r, events, history } = await talk([{ say: '要哪种？' }, second])
    assert.equal(r.ok, true)
    events.forEach((e) => applyChatEvent(chat, e))
    assert.deepEqual(chat.entries.map((e) => [e.kind, e.text]), [['agent', '要哪种？']])
    assert.deepEqual(history.map((m) => m.content), ['hello', '要哪种？'])
  }
})
await ok('which replies end by asking', () => {
  for (const t of ['要哪种？', '**你想要多长？**', '选哪个？\n1. 冷\n2. 暖', '要继续吗？告诉我就行。', 'Which one do you want?', '你看这样可以吗？😊', '选哪个？\n- 冷\n- 暖\n告诉我编号就行？']) assert.ok(endsAsking(t), t)
  for (const t of ['做好了。', '还有什么需要帮忙的吗？', '台词是“你来吗？”，已经放进第 3 个镜头，时长 5 秒，画面在雨夜的站台上，她没有回头，一直往前走。', '', 'Anything else?', '你问为什么慢？\n因为队列里有三条。']) assert.ok(!endsAsking(t), t)
})
await ok('an answer carries its question, and the conversation is cut at the request before it, not at the answer', () => {
  const q = { ...Q, options: [{ label: '冷' }, { label: '暖' }] }
  assert.match(answerWords(q, '冷', ['冷']), /要哪种？.*冷/)
  assert.match(answerWords(q, '第二个'), /要哪种？.*冷 \/ 暖.*第二个/)
  const u = (content, answer) => ({ role: 'user', content, ...(answer ? { answer } : {}) })
  const a = (k) => Array.from({ length: k }, () => ({ role: 'assistant', content: '…' }))
  const h = [u('旧的'), ...a(3), u('做个片子'), ...a(10), u('冷', true), ...a(35)]
  assert.equal(trimHistory(h)[0].content, '做个片子')
  assert.equal(trimHistory([u('做个片子'), ...a(60), u('冷', true), ...a(35)])[0].content, '冷', 'too far back: from the answer')
  assert.equal(trimHistory([u('一'), ...a(30), u('二'), ...a(20)])[0].content, '二', 'as before without answers')
})
await ok('the open question of a chat, and what the tools say about asking', () => {
  const c = { kind: 'choice', question: 'q' }
  assert.equal(openChoice([c, { kind: 'report' }]), c)
  assert.equal(openChoice([c, { kind: 'you' }, { kind: 'agent' }]), null)
  assert.equal(openChoice(undefined), null)
  assert.equal(chatDescription('delete_edit', 'Delete it. Ask the person first.'), 'Delete it.')
  assert.equal(chatDescription('remove_character_picture', 'Take it out. Ask the person first.'), 'Take it out. Ask the person (ask_person) first.')
})
await ok('a long answer is kept whole while it is worked from, and as its beginning once the chat has moved on', () => {
  const guide = 'guide '.repeat(5000)
  const h = [{ role: 'user', content: 'cut it' }, { role: 'assistant', content: '' }, { role: 'tool', content: guide, tool_name: 'shinobi' }, ...Array.from({ length: 4 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `m${i}` }))]
  assert.equal(trimHistory(h)[2].content, guide, 'still among the newest: whole')
  const later = trimHistory([...h, ...Array.from({ length: 6 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `n${i}` }))])
  assert.ok(later[2].content.length < 1700 && later[2].content.startsWith('guide guide') && /no longer kept in the conversation/.test(later[2].content))
  assert.equal(later.at(-1).content, 'n5')
})

// ---------- a relay that takes only so much (server/src/relay.rs pack turns the rest down) ----------
const sizeOf = (m) => JSON.stringify(m).length
const you = (content, more = {}) => ({ role: 'user', content, ...more })
const step = (name, answer, args = {}) => [{ role: 'assistant', content: '', tool_calls: [{ id: `c-${name}`, type: 'function', function: { name, arguments: JSON.stringify(args) } }] }, { role: 'tool', content: answer, tool_name: name }]
// what OpenAI's chat API insists on: rules first, then the person; every result right after the call it answers
const sound = (msgs) => {
  assert.equal(msgs[0].role, 'system')
  assert.equal(msgs[1].role, 'user')
  let open = []
  for (const m of msgs.slice(1)) {
    if (m.role === 'tool') assert.equal(m.tool_call_id, open.shift(), 'a result answers the call before it')
    else {
      assert.deepEqual(open, [], 'no call is left open')
      open = (m.tool_calls || []).map((c) => (JSON.parse(c.function.arguments), c.id))
    }
  }
  assert.deepEqual(open, [])
}
await ok('without a limit, or while it fits, the conversation goes out as it is', () => {
  const h = [you('做个片子'), ...step('list_projects', 'x'.repeat(5900)), you('好')]
  assert.deepEqual(roomy('S', h), openaiMessages('S', h))
  assert.deepEqual(roomy('S', h, { room: 60000 }), openaiMessages('S', h))
})
await ok('a long chat fits: what can be looked up again goes first, the newest steps and the person’s words stay', () => {
  const h = Array.from({ length: 12 }, (_, i) => [you(`第 ${i} 件事`), ...step('get_film', `${i}:${'长'.repeat(5900)}`, { script: 'y'.repeat(3000) })]).flat()
  h.push(you('现在把第三镜改短一点'))
  const out = roomy('S'.repeat(7000), h, { room: 60000 })
  assert.ok(sizeOf(out) <= 60000, String(sizeOf(out)))
  sound(out)
  assert.equal(out.at(-1).content, '现在把第三镜改短一点')
  assert.equal(out.at(-2).content.length, 5903, 'the newest answer is whole')
  assert.ok(out.some((m) => m.content === '第 0 件事') && out.some((m) => /taken out to make room/.test(m.content || '')), 'older answers are cut before anything the person said is dropped')
  assert.equal(h[2].content.length, 5902, 'the conversation it was given is not touched')
})
await ok('a guide that is being worked from is kept whole as long as there is anything else to cut', () => {
  const guide = 'g'.repeat(41000)
  const h = [you('卡点剪一段'), ...step('get_edit', 'a'.repeat(6000)), ...step('shinobi', guide, { tool: 'read_guide' }), ...step('list_renders', 'b'.repeat(6000)), ...step('list_music', 'c'.repeat(6000))]
  const out = roomy('S'.repeat(7000), h, { room: 60000 })
  assert.ok(sizeOf(out) <= 60000)
  sound(out)
  assert.ok(out.some((m) => m.content === guide))
})
await ok('one message that takes very many steps still fits, and the model is told what is already done', () => {
  const h = [you('全部做完'), ...Array.from({ length: 150 }, (_, i) => step(i % 2 ? 'make_shot' : 'speak_line', 'r'.repeat(6000), { prompt: 'p'.repeat(2000) })).flat()]
  const out = roomy('S'.repeat(7000), h, { room: 60000 })
  assert.ok(sizeOf(out) <= 60000, String(sizeOf(out)))
  sound(out)
  assert.match(out[1].content, /^全部做完\n\n\[Already done for this message, so don't do it again: speak_line, make_shot/)
  assert.equal(out[1].content.match(/Already done/g).length, 1)
})
await ok('attached files: long ones are cut alike, short ones and the person’s own words are not', () => {
  const file = (name, words) => `- text file ${name}, its words:\n<<<\n${words}\n>>>`
  const text = `The person attached:\n${[file('短', '就一句'), ...Array.from({ length: 9 }, (_, i) => file(`长${i}`, '字'.repeat(30000)))].join('\n')}\n\n按这些写个剧本`
  const out = lessAttached(text)
  assert.ok(Buffer.byteLength(out) <= 60000 && out.endsWith('按这些写个剧本') && out.includes('<<<\n就一句\n>>>') && out.match(/cut here/g).length === 9 && !out.includes('\uFFFD'), String(Buffer.byteLength(out)))
  assert.equal(lessAttached('短'), '短')
  assert.ok(Buffer.byteLength(lessAttached('字'.repeat(40000))) <= 60000)
  assert.ok(Buffer.byteLength(roomy('S', [you(text)]).at(-1).content) <= 60000, 'also when the model has no limit of its own')
})
await ok('whatever the conversation, it fits and stays in order', () => {
  let seed = 7
  const r = (k) => (seed = (seed * 1103515245 + 12345) % 2147483648) % k
  for (let i = 0; i < 120; i++) {
    const h = []
    for (let k = 0; k < 1 + r(9); k++) {
      h.push(you('话'.repeat(1 + r(2600)), r(3) ? {} : { answer: true }))
      for (let s = 0; s < r(9); s++) h.push(...step(['shinobi', 'get_film', 'make_shot'][r(3)], '答"\n'.repeat(1 + r(r(5) ? 1500 : 14000)), { a: '参'.repeat(r(4000)) }))
      if (r(2)) h.push({ role: 'user', content: '(The picture from grab_frame.)', images: ['A'.repeat(200000)], fromTool: true })
      if (r(2)) h.push({ role: 'assistant', content: '说'.repeat(r(900)) })
    }
    const room = 30000 + r(40000)
    const out = roomy('S'.repeat(7000), h, { room, see: false })
    assert.ok(sizeOf(out) <= room, `${i}: ${sizeOf(out)} > ${room}`)
    sound(out)
    assert.ok(out.findLast((m) => m.role === 'user').content.startsWith(h.findLast((m) => m.role === 'user' && !m.fromTool).content.slice(0, 200)), 'the newest message is still there')
  }
})
await ok('a model that takes no pictures is told so and gets none; one that does counts a picture as a link', async () => {
  const pic = { content: [{ type: 'text', text: '{"file":"/a.jpg"}' }, { type: 'image', data: 'A'.repeat(90000) }] }
  assert.match(toolResult(pic, 6000, false).text, /can't look at pictures/)
  assert.match(toolResult(pic).text, /shown to you below/)
  for (const see of [false, true]) {
    const asked = []
    const dir = tmp()
    const round = async ({ messages }) => (asked.push(messages), { choices: [{ message: asked.length === 1 ? { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'grab_frame', arguments: '{}' } }] } : { role: 'assistant', content: '好了。' } }], usage: {} })
    const r = await siteTurn({ dir, system: 'sys', text: '看看这一帧', model: 'm', see, room: 60000, connect: async () => ({ ...fakeServer(), callTool: async () => pic }), round, emit: () => {} }).done
    assert.equal(r.ok, true)
    assert.equal(/takes no pictures/.test(asked[0][0].content), !see)
    assert.equal(asked[1].some((m) => Array.isArray(m.content)), see)
    assert.equal(fs.readFileSync(path.join(dir, 'history.json'), 'utf8').includes('AAAA'), see, 'pictures nobody will look at are not kept')
  }
})
for (const d of made) fs.rmSync(d, { recursive: true, force: true })
console.log(`${n} checks passed`)
