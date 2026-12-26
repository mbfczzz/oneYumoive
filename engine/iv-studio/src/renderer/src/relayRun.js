import { useEffect, useState } from 'react'
import { ask } from './components/Confirm'
import { inDoubt } from '../../service/failures'
import { takesOf } from '../../service/queuemath'
import { filmPicturePoints, picturePoints } from '../../service/imagerefs'
import { filmPictureModels } from '../../service/sketchplan'
import { enginePoints, filmModel, filmPoints, NO_FILM, pointsWords } from '../../service/videoedits'
export { filmModel, filmPoints, NO_FILM }
// What shots of these lengths ([{ engine, seconds }]) cost, one take each, in the relay's points
export function FilmCost({ shots }) {
  const tools = useRelayTools()
  if (!tools) return '…'
  const each = shots.map((s) => enginePoints(tools, s.engine, [Number(s.seconds) || 5]))
  return pointsWords(each.every((n) => Number.isFinite(n)) ? each.reduce((a, b) => a + b, 0) : null)
}

// What the relay can do right now (service/relaytools.js relayTools), and the one question asked before anything that
// costs points starts. Nothing here starts a run.
export const relayApi = () => window.ivstudio.relay
export function useRelayTools() {
  const [tools, setTools] = useState(null)
  useEffect(() => {
    let live = true
    const read = () => relayApi().tools().then((t) => live && setTools(t), () => {})
    read()
    window.addEventListener('iv:providers', read)
    return () => {
      live = false
      window.removeEventListener('iv:providers', read)
    }
  }, [])
  return tools
}

// What one queued shot costs, every take of it, in points; null when the relay publishes no price
export const queuedPoints = (tools, it) => {
  const seconds = Array(takesOf(it.input)).fill(Number(it.input?.seconds) || 5)
  return it.input?.engine ? enginePoints(tools, it.input.engine, seconds, it.input.tier) : filmPoints(tools, seconds, it.input?.tier)
}

// Asks before n new shots are filmed. Resolves to { approvedUsd } to pass on as spend, or null.
export async function askFilm({ seconds, tier = '720p', what = '镜头' }) {
  const tools = await relayApi().tools()
  const m = filmModel(tools)
  if (!m) throw new Error(NO_FILM)
  const total = Math.round(seconds.reduce((a, b) => a + Math.max(4, Math.ceil(b)), 0))
  const ok = await ask({ title: seconds.length > 1 ? `生成 ${seconds.length} 个${what}？` : `生成这个${what}？`, message: `${m.model}，${tier}，共 ${total} 秒。${pointsWords(filmPoints(tools, seconds, tier))}，由中转站扣除。`, confirm: '开始生成' })
  return ok ? { approved: true, approvedUsd: 1e9 } : null
}
// Asks before a tool runs on a video that exists. points: the estimate, when known. more: what else to say.
export async function askTool({ title, model, points = null, detail = '', more = '' }) {
  const ok = await ask({ title, message: `${[model, detail].filter(Boolean).join('，')}。${pointsWords(points)}，由中转站扣除。${more}`, confirm: '开始' })
  return ok ? { approved: true, approvedUsd: 1e9 } : null
}

// What n pieces of sound cost (a line, a voice to try, a song, a sound: each is one call to the relay's sound model)
export const soundPoints = (tools, n = 1) => (Number.isFinite(tools?.audio?.points) ? tools.audio.points * n : null)
// Asks before they are made. again: the last one failed but may have been charged for, which this doesn't undo.
export async function askSound({ title, n = 1, detail = '', again = false }) {
  const tools = await relayApi().tools().catch(() => null)
  return askTool({ title, model: tools?.audio?.model || 'Seed Audio 1.5', points: soundPoints(tools, n), detail, more: again ? '上一次说不准有没有扣积分，请先到中转站后台核对；再做一次会另外扣。' : '' })
}
// Asks, then has something said: make({ spend, again }) -> what it made, or null on no. A line that may have been charged for
// although it failed isn't bought again by a second press alone: the question says so first (key: which line).
const doubted = new Set()
export async function saySound({ key, make, ...question }) {
  const again = doubted.has(key)
  const spend = await askSound({ ...question, again })
  if (!spend) return null
  try {
    const made = await make({ spend, again })
    doubted.delete(key)
    return made
  } catch (err) {
    if (inDoubt(err.message)) doubted.add(key)
    throw err
  }
}

// Asks before n pictures are drawn with a picture model (images.status), refs reference pictures going along with each. The
// price is read again first: the page may have been open since the relay changed it.
export async function askPictures({ title, model, n = 1, refs = 0, detail = '' }) {
  const { families = [] } = await window.ivstudio.images.status().catch(() => ({}))
  const each = picturePoints(families.find((f) => f.id === model.id) || model, { refs })
  return askTool({ title, model: model.label, points: each == null ? null : each * n, detail })
}

// Asks before a film's pictures are drawn (sketches, faces, places, props), with the models the film draws with: one for what
// is drawn after a picture, one for what is drawn from words. count: about how many, 0 when only the work itself will tell. Resolves to the spend to pass on, or null on no
// (false for the cancel button when it has words of its own: then it is a second way to go on). With no picture
// model there is nothing to price: the step itself then says what is missing.
export async function askDrawing({ picture = 'auto', title, count = 0, detail = '', confirm = '开始画', cancel }) {
  const { families = [] } = await window.ivstudio.images.status()
  const { editor, drawer } = filmPictureModels(families, picture)
  const used = [...new Set([drawer, editor].filter(Boolean))]
  if (!used.length) return {}
  const dearest = used.every((f) => filmPicturePoints(f)) ? Math.max(...used.map(filmPicturePoints)) : null
  const price = dearest ? `${used.length > 1 ? '最贵的' : ''}每张${pointsWords(dearest)}${count > 1 ? `，共约 ${count} 张、最多${pointsWords(dearest * count)}` : ''}` : `${count > 1 ? `约 ${count} 张，` : ''}${pointsWords(null)}`
  const ok = await ask({ title, message: `${detail}用 ${used.map((f) => f.label).join(' 和 ')}，${price}，由中转站扣除。`, confirm, ...(cancel ? { cancel, dismiss: true } : {}) })
  return ok ? { approved: true, approvedUsd: 1e9 } : ok === false && cancel ? false : null
}
