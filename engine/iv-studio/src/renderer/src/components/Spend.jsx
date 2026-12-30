import { ask } from './Confirm'
import { enginePoints, pointsWords } from '../../../service/videoedits'
import { relayApi } from '../relayRun'

const TIER = { s26_720: '720p', s26_1080: '1080p', s26_4k: '4K' }

// What a quote comes to in the relay's points
export function costOf(tools, price) {
  const { engine, tier, seconds, takes = 1 } = price?.run || {}
  return pointsWords(engine ? enginePoints(tools, engine, Array(takes).fill(seconds), tier) : null)
}

// Asks before a paid run. price: from render.price or priceFinish (run: its model, size, seconds and takes). Resolves
// with the spend OK to pass along, or null when the person says no. Free runs pass straight through.
export async function confirmSpend(price) {
  if (!price?.paid) return { approvedUsd: 0 }
  const { tier, seconds, takes = 1 } = price.run || {}
  const at = document.documentElement.dataset.page
  const cost = costOf(await relayApi().tools().catch(() => null), price)
  if (document.documentElement.dataset.page !== at) return null // gone to another page while the price was fetched: don't ask there
  const details = [['模型', price.model], tier && ['清晰度', TIER[tier] || tier], seconds && ['时长', takes > 1 ? `${seconds} 秒 × ${takes} 条` : `${seconds} 秒`], ['费用', cost]].filter(Boolean)
  const yes = await ask({ title: takes > 1 ? `生成 ${takes} 条备选？` : '生成这个镜头？', message: '费用从积分里扣减。已经开始生成的任务不能中途取消。', details, confirm: '开始生成' })
  return yes ? { approved: true, approvedUsd: price.max, provider: 'fal' } : null
}
