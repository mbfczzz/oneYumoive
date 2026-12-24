import { ask } from './components/Confirm'
import { shortLabel, modelWords } from '../../service/queuemath'
import { queuedPoints, relayApi } from './relayRun'
import { pointsWords } from '../../service/videoedits'

// One confirm for a builder's shots or scenes, once they are lined up in the queue (productions.js / musicvideo.js
// queuePaid). Yes gives each its OK. Cancel takes them off the queue again, so nothing is left waiting.
// Resolves to true on yes.
export async function confirmPaid(items, { held = [], noun = 'shot' } = {}) {
  if (!items?.length) return true
  const what = noun === 'scene' ? '场' : '个镜头'
  const seconds = items.map((i) => Number(i.input?.seconds) || 5)
  const tools = await relayApi().tools().catch(() => null)
  const each = items.map((i) => queuedPoints(tools, i))
  const points = each.every((n) => Number.isFinite(n)) ? each.reduce((a, b) => a + b, 0) : null
  const yes = await ask({
    title: `拍这 ${items.length} ${what}？`,
    message: `共 ${Math.round(seconds.reduce((a, b) => a + b, 0))} 秒，${pointsWords(points)}，由中转站扣除。`,
    details: [...items.map((i, k) => [`${k + 1} · ${modelWords(i)}`, `${shortLabel(i.label)}${i.input?.seconds ? ` · ${i.input.seconds} 秒` : ''}`]), ...held.map((h) => [`先不拍 · ${shortLabel(h.label, 30)}`, h.why])],
    confirm: '开始拍摄'
  })
  if (yes) {
    await window.ivstudio.runQueue.approve(items.map((i) => ({ id: i.id, spend: { approved: true, approvedUsd: 1e9 } })))
    return true
  }
  for (const it of items) await window.ivstudio.runQueue.remove(it.id).catch(() => {})
  return false
}
