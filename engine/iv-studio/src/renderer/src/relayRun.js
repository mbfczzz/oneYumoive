import { useEffect, useState } from 'react'
import { ask } from './components/Confirm'
import { takesOf } from '../../service/queuemath'
import { autoPictureModels } from '../../service/sketchplan'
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
// Asks before a tool runs on a video that exists. points: the estimate, when known.
export async function askTool({ title, model, points = null, detail = '' }) {
  const ok = await ask({ title, message: `${[model, detail].filter(Boolean).join('，')}。${pointsWords(points)}，由中转站扣除。`, confirm: '开始' })
  return ok ? { approved: true, approvedUsd: 1e9 } : null
}

// Asks before a film's pictures are drawn (sketches, faces, places, props), with the model the film draws with. count: about
// how many, 0 when only the work itself will tell. Resolves to the spend to pass on, or null on no
// (false for the cancel button when it has words of its own: then it is a second way to go on). With no picture
// model there is nothing to price: the step itself then says what is missing.
export async function askDrawing({ picture = 'auto', title, count = 0, detail = '', confirm = '开始画', cancel }) {
  const { families = [] } = await window.ivstudio.images.status()
  const auto = autoPictureModels(families)
  const f = (picture && picture !== 'auto' && families.find((x) => x.id === picture)) || auto.drawer || auto.editor
  if (!f) return {}
  const priced = Number.isFinite(f.points)
  const price = priced ? `每张${pointsWords(f.points)}${count > 1 ? `，共约 ${count} 张、${pointsWords(f.points * count)}` : ''}` : `${count > 1 ? `约 ${count} 张，` : ''}${pointsWords(null)}`
  const ok = await ask({ title, message: `${detail}用 ${f.label}，${price}，由中转站扣除。`, confirm, ...(cancel ? { cancel, dismiss: true } : {}) })
  return ok ? { approved: true, approvedUsd: 1e9 } : ok === false && cancel ? false : null
}
