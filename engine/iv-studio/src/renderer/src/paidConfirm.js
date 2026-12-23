import { confirmPlan, confirmTotals, MODEL_NAMES, priceWords } from '../../service/queuemath'
import { askPaid } from './components/PaidConfirm'

// One confirm for a builder's paid shots or scenes (builders plan B3), once they are priced and lined up in the queue
// (productions.js / musicvideo.js queuePaid). Which ones may go is queuemath.js confirmPlan's answer, as for the
// render tray's Start all (a money whose total is more than its balance stays waiting); the pop-up itself is
// PaidConfirm.jsx. Yes gives each its own OK. Cancel takes them off the queue again, so nothing is left waiting.
// Resolves to true on yes.
const plural = (k, w) => `${k} ${w}${k === 1 ? '' : 's'}`
const credits = (n) => `${(Math.round(Number(n) * 10) / 10).toLocaleString('en-US', { maximumFractionDigits: 1 })} credits`
const dollars = (n) => `$${(Math.round(Number(n) * 100) / 100).toFixed(2)}`
// "The Harbour · Scene 1 · Shot 2" -> the film and the shot
const split = (label) => {
  const i = String(label).indexOf(' · ')
  return i < 0 ? { film: '', name: label } : { film: label.slice(0, i), name: label.slice(i + 3) }
}

export async function confirmPaid(items, { free = 0, held = [], noun = 'shot' } = {}) {
  if (!items?.length) return true
  const balances = {}
  if (items.some((i) => i.lane === 'comfyui')) {
    const a = await window.ivstudio.account.state().catch(() => null)
    if (Number.isFinite(a?.balance?.usd)) balances.comfyUsd = a.balance.usd
  }
  if (items.some((i) => i.lane === 'hf-plan')) {
    const p = await window.ivstudio.settings.higgsfieldPlan().catch(() => null)
    if (Number.isFinite(p?.credits)) balances.hfCredits = p.credits
  }
  const plan = confirmPlan(items, balances)
  const films = [...new Set([...items.map((i) => split(i.label).film), ...held.map((h) => split(h.label).film)])]
  const oneFilm = films.length === 1 && films[0] ? films[0] : ''
  const named = (label) => (oneFilm ? split(label).name : label)
  const MONEY = [
    { lane: 'comfyui', money: 'Comfy credits', total: (t) => `up to ${dollars(t.comfyUsd)}`, sum: (t) => t.comfyUsd, balance: balances.comfyUsd, words: dollars },
    { lane: 'hf-plan', money: 'Higgsfield plan', total: (t) => credits(t.hfCredits), sum: (t) => t.hfCredits, balance: balances.hfCredits, words: credits },
    { lane: 'hf-key', money: 'Higgsfield key', total: (t) => dollars(t.hfKeyUsd), sum: (t) => t.hfKeyUsd, balance: null, words: dollars },
    { lane: 'fal', money: 'fal.ai key', total: (t) => dollars(t.falUsd), sum: (t) => t.falUsd, balance: null, words: dollars }
  ]
  const groups = MONEY.map((m) => ({ ...m, items: items.filter((i) => i.lane === m.lane) }))
    .filter((m) => m.items.length)
    .map((m) => {
      const t = confirmTotals(m.items)
      const sum = m.sum(t)
      const known = Number.isFinite(m.balance)
      return {
        money: m.money,
        total: m.total(t),
        short: m.items.some((i) => plan.held.includes(i.id)),
        share: known && m.balance > 0 ? Math.max(3, Math.min(100, (100 * sum) / m.balance)) : 0,
        left: known ? `${m.words(m.balance)} left now · ${m.words(Math.max(0, m.balance - sum))} after` : null,
        rows: m.items.map((i) => ({ id: i.id, model: i.input?.engine || 'h3', modelName: MODEL_NAMES[i.input?.engine] || 'MiniMax H3', name: named(i.label), meta: [plural(i.takes, 'take'), i.input?.seconds ? `${i.input.seconds} s` : '', i.input?.tier ? i.input.tier : ''].filter(Boolean).join(' · '), price: priceWords(i) }))
      }
    })
  const n = plan.approve.length
  const go = groups.filter((g) => !g.short).map((g) => g.total)
  const yes = await askPaid({
    noun,
    kicker: `Paid ${noun}s`,
    title: n ? `Film ${plural(n, `paid ${noun}`)}?` : 'Not enough left to film these',
    film: oneFilm,
    groups,
    free,
    freeWords: `${plural(free, `free ${noun}`)} on this PC start${free === 1 ? 's' : ''} too.`,
    held: held.map((h) => ({ label: h.label, name: named(h.label), why: h.why })),
    canGo: n > 0,
    confirm: n ? `Film ${n === 1 ? 'it' : 'them'} · ${go.join(' + ')}` : 'Film them'
  })
  if (yes && n) {
    await window.ivstudio.runQueue.approve(plan.approve)
    return true
  }
  // cancelled, or not enough left for any of them: off the queue again
  for (const it of items) await window.ivstudio.runQueue.remove(it.id).catch(() => {})
  return false
}
