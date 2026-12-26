// How the assistant reaches the website and the person: the website's own interface, called as the person who is talking,
// and the Allow card. Both kinds of assistant use it: the administrators' (mcp/server.js, a process of its own for each
// message) and the members' (memberchat.js, inside the app).
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'

const JSON_BODY = { 'content-type': 'application/json' }

// One call to a local server. The Rust server takes the engine's word (its token) for who the person is, and then holds
// them to what they may do. By node:http and not fetch, which gives up after five minutes without a word: a look book or
// a recut takes longer. signal: aborted, the call is dropped. What it answers when it won't (status, code, held) comes
// with the error: 'unsure' means the last order for this may have been charged, and nothing was ordered now.
export function sendTo(url, method, body, { token, user, what, headers = {}, signal }) {
  return new Promise((resolve, reject) => {
    const failed = (e) => reject(new Error(`${what}: ${e.message}`))
    if (signal?.aborted) return failed(new Error('stopped'))
    const req = http.request(url, { method, headers: { 'x-engine-token': token || '', 'x-yy-user': user || '', ...headers }, timeout: 16 * 60 * 1000, signal }, (r) => {
      const got = []
      r.on('data', (d) => got.push(d)).on('error', failed).on('end', () => {
        let v = null
        try {
          v = JSON.parse(Buffer.concat(got).toString('utf8'))
        } catch {
          /* said below */
        }
        if (r.statusCode < 300 && v !== null) return resolve(v)
        reject(Object.assign(new Error([v?.error || `${what} (${r.statusCode})`, ...(v?.issues || []).slice(0, 12).map((i) => `- ${i.text || i.title || JSON.stringify(i)}`)].join('\n')), { status: r.statusCode, code: v?.code, held: v?.held }))
      })
    })
    req.on('error', failed).on('timeout', () => req.destroy(new Error('it took too long')))
    if (body && typeof body.pipe === 'function') body.on('error', (e) => req.destroy(e)).pipe(req)
    else req.end(body)
  })
}
export const siteApi = (base, who) => (method, where, body) => {
  const raw = body === undefined || typeof body?.pipe === 'function'
  return sendTo(`${base}${where}`, method, raw ? body : JSON.stringify(body), { ...who, headers: { 'x-yy': '1', ...(raw ? {} : JSON_BODY) }, what: "The website didn't answer" })
}
export const studioIpc = (port, who) => async (channel, ...args) => {
  const v = await sendTo(`http://127.0.0.1:${port}/ipc`, 'POST', JSON.stringify({ client: 'assistant', channel, args }), { ...who, headers: JSON_BODY, what: "The studio didn't answer" })
  if (!v.ok) throw new Error(v.error || 'The studio could not do that.')
  return v.value
}

const shortArgs = (args) => Object.fromEntries(Object.entries(args || {}).map(([k, v]) => [k, typeof v === 'string' && v.length > 300 ? `${v.slice(0, 300)}…` : v]))
// Asks with a file in dir, which the app shows as a card, and waits for the answer file it writes back (agentchat.js).
// fields: what the person types on the card and the assistant must not see (a password, the relay's key); returned here,
// kept nowhere else. label: the card's own name for the step. still(): is the person still allowed, once they said yes.
export async function askCard({ dir, name, args, why, fields = null, label = null, waitMs = 10 * 60 * 1000, still = async () => {}, signal = null }) {
  fs.mkdirSync(dir, { recursive: true })
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  const askFile = path.join(dir, `${id}.ask.json`)
  const answerFile = path.join(dir, `${id}.answer.json`)
  fs.writeFileSync(`${askFile}.tmp`, JSON.stringify({ id, tool: name, ...(label ? { label } : {}), why, ...(fields ? { fields } : {}), args: shortArgs(args), at: new Date().toISOString() }))
  fs.renameSync(`${askFile}.tmp`, askFile)
  const until = Date.now() + waitMs
  try {
    while (Date.now() < until) {
      if (signal?.aborted) throw new Error('The person pressed Stop, so it was not done.')
      let answer = null
      try {
        answer = JSON.parse(fs.readFileSync(answerFile, 'utf8'))
      } catch {
        /* not answered yet */
      }
      if (answer) {
        if (answer.allow) {
          await still()
          if (signal?.aborted) throw new Error('The person pressed Stop, so it was not done.')
          return answer.values || {}
        }
        throw new Error(`The person chose Don't allow for ${label || name}, so it didn't run. Don't try it again unless they ask; tell them what you'd do instead.`)
      }
      await new Promise((r) => setTimeout(r, 400))
    }
    throw new Error(`The person didn't answer the Allow card for ${label || name}, so it didn't run.`)
  } finally {
    for (const f of [askFile, answerFile]) fs.rmSync(f, { force: true })
  }
}
