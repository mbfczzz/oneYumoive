// A stand-in for IV Studio's tools server, for test/chat-turn.mjs: a few tools by their real names that answer the way
// the real ones do (one asks the person first, through the same ask files; one takes a while).
import fs from 'node:fs'
import path from 'node:path'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'

const ASK = process.env.IV_STUDIO_AGENT_ASK
const LOG = process.env.FAKE_LOG
const note = (line) => LOG && fs.appendFileSync(LOG, `${line}\n`)
const text = (value) => ({ content: [{ type: 'text', text: JSON.stringify(value) }] })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function allow(tool) {
  const id = `ask-${Date.now().toString(36)}`
  fs.mkdirSync(ASK, { recursive: true })
  fs.writeFileSync(path.join(ASK, `${id}.ask.json`), JSON.stringify({ id, tool, why: '要花 5 点。', args: {} }))
  for (;;) {
    try {
      const a = JSON.parse(fs.readFileSync(path.join(ASK, `${id}.answer.json`), 'utf8'))
      for (const f of ['ask', 'answer']) fs.rmSync(path.join(ASK, `${id}.${f}.json`), { force: true })
      if (!a.allow) throw new Error(`The person chose Don't allow for ${tool}, so it didn't run.`)
      return
    } catch (e) {
      if (/Don't allow/.test(e.message)) throw e
    }
    await sleep(60)
  }
}
const TOOLS = {
  list_edits: async () => text({ items: [] }),
  create_edit: async (a) => (await sleep(a.ms || 0), note('create_edit ran'), text({ id: 'e1', name: a.name || '' })),
  make_image: async (a) => (await allow('make_image'), note('make_image ran'), await sleep(a.ms ?? 5000), text({ id: 'img1', status: 'queued', kind: 'image' }))
}
const server = new Server({ name: 'fake', version: '1' }, { capabilities: { tools: {} } })
server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: Object.keys(TOOLS).map((name) => ({ name, description: name, inputSchema: { type: 'object', properties: {} } })) }))
server.setRequestHandler(CallToolRequestSchema, async (q) => {
  try {
    return await TOOLS[q.params.name](q.params.arguments || {})
  } catch (e) {
    return { isError: true, content: [{ type: 'text', text: e.message }] }
  }
})
await server.connect(new StdioServerTransport())
