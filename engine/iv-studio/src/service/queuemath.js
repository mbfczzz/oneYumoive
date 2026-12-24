// The queue's rules that need no files: how much runs at once, an OK, and the words for the tray. Everything goes to
// the person's own relay. Shared by the service (queue.js) and the window (RenderHub.jsx).

export const MAX_OPEN = 30
export const OPEN = ['needs_ok', 'waiting', 'sending', 'sent']
export const IN_FLIGHT = ['sending', 'sent']
export const LANES = { fal: { name: '中转站' } }
export const LIMIT = 2 // shots at once
export const takesOf = (input) => Math.max(1, Math.round(Number(input?.previews) || 1))
export const spendFits = (spend) => !!spend && typeof spend === 'object' && (spend.approved === true || Number(spend.approvedUsd) > 0)

export const MODEL_NAMES = { seedance: 'Seedance 2.5', happywan: 'HappyWan', kling45: 'Kling 4.5' }
export const modelWords = (item) => MODEL_NAMES[item.input?.engine] || '自动'
// Where it stands, in a few words
export function statusWords(item) {
  switch (item.status) {
    case 'needs_ok':
      return '等你确认'
    case 'waiting':
      return '排队中'
    case 'sending':
      return '正在提交…'
    case 'sent':
      return '已开始'
    case 'done':
      return '完成'
    case 'unsure':
      return '不确定有没有提交成功，请先到中转站查看记录，再决定要不要重试'
    default:
      return '没有成功'
  }
}
// Its tag's colour in the tray: ok (done), busy (going), ask (waiting on the person), idle (waiting its turn), bad
export function statusTone(item) {
  return { done: 'ok', sending: 'busy', sent: 'busy', needs_ok: 'ask', waiting: 'idle' }[item.status] || 'bad'
}
// The same for a render's stage
export const stageTone = (stage) => (stage === 'done' ? 'ok' : stage === 'failed' ? 'bad' : stage === 'running' || stage === 'finishing' ? 'busy' : 'idle')

// A run's name in the tray when no shot name was given: the prompt as a person reads it. Section names,
// [Shot N] labels, {char}, (S1) and the reference role line come out.
export function runLabel(prompt, { name, character } = {}) {
  if (String(name || '').trim()) return String(name).trim()
  const t = String(prompt || '')
    .split(/\n\s*(?:overall_soundscape|non_diegetic_music|subject_definitions|summary|retention_analysis)\s*:/i)[0]
    .replace(/^\s*(?:integrated_multimodal_description|detailed_description)\s*:\s*/i, '')
    .replace(/\[Shot \d+\]\s*/gi, '')
    .replace(/@image\d+ defines[^.]*\.\s*(?:Do not use the image background\.\s*)?/gi, '')
    .replace(/\{char\}/g, character || 'The character')
    .replace(/\s*\(S\d+\)/g, '')
    .replace(/<\/?d>/g, '"')
  return shortLabel(t, 80) || 'A run'
}

// A run's name for the confirm: whole words, about 60 characters
export function shortLabel(label, max = 60) {
  const t = String(label || '').replace(/\s+/g, ' ').trim()
  if (t.length <= max) return t
  const cut = t.slice(0, max)
  return `${cut.slice(0, cut.lastIndexOf(' ') > max / 2 ? cut.lastIndexOf(' ') : max).replace(/[,.;:]$/, '')}…`
}

// The confirm for the runs waiting for an OK (Start all): one row per run.
// cost(item): its points on the relay's price list, or null. words(points): how a cost reads.
// Returns { title, message, details: [[label, value]], approve: [{ id, spend }], confirm }.
export function confirmPlan(items = [], cost = () => null, words = () => '按中转站的价格扣费') {
  const waiting = items.filter((i) => i.status === 'needs_ok')
  const each = waiting.map(cost)
  const all = each.every((n) => Number.isFinite(n)) ? each.reduce((a, b) => a + b, 0) : null
  return {
    title: waiting.length > 1 ? `开始这 ${waiting.length} 个镜头？` : '开始这个镜头？',
    message: `${words(all)}，由中转站扣除。没有做成的不会自动重试。`,
    details: waiting.map((it, k) => [`${k + 1} · ${shortLabel(it.label, 40)}`, `${modelWords(it)}，${words(each[k])}`]),
    approve: waiting.map((it) => ({ id: it.id, spend: { approved: true, approvedUsd: 1e9 } })),
    confirm: waiting.length > 1 ? '全部开始' : '开始'
  }
}
