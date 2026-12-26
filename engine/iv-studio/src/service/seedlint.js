// The prompt checker for Seedance 2.5 shots (lint.js is H3's). Pure, so the window runs it on every keystroke.
// Its words are in Chinese, as the site is; a writer that gets them back to fix a draft reads them as well.
// Seedance doesn't infer what a reference is for, so every attached reference should be named (@image1, @video1,
// @audio1, in attach order) and given a role; H3's markup (<d>, <Picture 1>, field names) means nothing to it.
//   lintSeedance(prompt, { mode, seconds, refs: { pictures, videos, audios }, auto, model }) -> [{ level, code, message, fix? }]
// auto: tags IV Studio writes a role line for itself when the prompt doesn't (a character's face, a voice line).

const H3_FIELDS = /\b(integrated_multimodal_description|detailed_description|subject_definitions|retention_analysis|overall_soundscape|non_diegetic_music)\s*:/i

// H3's tags in Seedance form: <Picture 2> -> @image2, <Video 1> -> @video1, <Audio 1> -> @audio1; <d>[English] hi</d> -> "hi".
export function toSeedanceTags(text) {
  return String(text || '')
    .replace(/<Picture (\d+)>/g, '@image$1')
    .replace(/<Video (\d+)>/g, '@video$1')
    .replace(/<Audio (\d+)>/g, '@audio$1')
    .replace(/<d>\s*(?:\[[^\]]*\])?\s*([^<]*)<\/d>/g, '"$1"')
}

// Writers sometimes answer with long dashes; IV Studio's words use commas instead. 6–8 becomes 6-8.
export function noDashes(text) {
  return String(text || '')
    .replace(/(\d)\s*[–—]\s*(\d)/g, '$1-$2')
    .replace(/\s*[–—]\s*/g, ', ')
    .replace(/,\s*([,.!?;:])/g, '$1')
    .replace(/^,\s*/, '')
}

// The words the idea puts in double quotes (the spoken lines): every writer must keep them as given (2026-12-08).
export function quotedWords(idea) {
  return [...String(idea || '').matchAll(/["“]([^"“”\n]{1,300})["”]/g)].map((m) => m[1].trim()).filter(Boolean)
}
const bare = (s) => String(s || '').toLowerCase().replace(/[’‘]/g, "'").replace(/[^\p{L}\p{N}\s']/gu, ' ').replace(/\s+/g, ' ').trim()
// the quoted words the prompt lost (punctuation and case don't count)
export function missingWords(prompt, idea) {
  const p = ` ${bare(prompt)} `
  return quotedWords(idea).filter((w) => bare(w) && !p.includes(` ${bare(w)} `))
}
// Small local writers sometimes put the idea's words in single quotes; the models read double quotes as speech.
export function requote(prompt, idea) {
  let p = String(prompt || '')
  for (const w of quotedWords(idea)) {
    const core = w.replace(/[.!?,;:]+$/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    if (core) p = p.replace(new RegExp(`(^|[\\s(])['‘](${core}[.!?,;:]*)['’](?=[\\s.,!?;:)]|$)`, 'g'), '$1"$2"')
  }
  return p
}

const MODEL_NAME = { seedance: 'Seedance', happywan: 'HappyWan', kling45: 'Kling 4.5' }
const UNIT = { image: '张图片', video: '段视频', audio: '段声音' }
const THING = { image: '图片', video: '视频', audio: '声音' }

// How much a prompt says, in words: Chinese has no spaces, so there every two characters count as one.
const HAN = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]/gu
export const wordCount = (text) => {
  const t = String(text || '')
  return Math.floor((t.match(HAN)?.length || 0) / 2) + t.replace(HAN, ' ').split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length
}

export function lintSeedance(prompt, { mode = 'text', seconds = 5, refs = {}, auto = [], model = 'seedance' } = {}) {
  const text = String(prompt || '')
  const out = []
  const name = MODEL_NAME[model] || MODEL_NAME.seedance
  if (!text.trim()) return [{ level: 'error', code: 'empty', message: '先写画面里发生什么。' }]
  const counts = { image: (refs.pictures || []).length, video: (refs.videos || []).length, audio: (refs.audios || []).length }

  if (/<Picture \d+>|<Video \d+>|<Audio \d+>|<d>/.test(text)) {
    out.push({ level: 'error', code: 'h3-tags', message: `<Picture 1>、<d>…</d> 是别的模型的写法。${name} 用 @image1、@video1、@audio1 来指参考素材，台词写在引号里。`, fix: toSeedanceTags(text) })
  }
  if (H3_FIELDS.test(text)) out.push({ level: 'warning', code: 'h3-fields', message: `detailed_description: 这类字段名 ${name} 看不懂，直接写成完整的句子最好。` })
  // HappyWan and Kling take first and last frames in a mode of their own, where the pictures have no names
  if (mode === 'frames' && model !== 'seedance' && /@image_?\d+\b/i.test(text)) {
    out.push({ level: 'warning', code: 'frame-named', message: `首帧和尾帧已经定好了画面，不用在提示词里再提 @image1。只写什么在动、镜头怎么走、有什么声音。` })
  }
  if (/\{char\}/.test(text)) out.push({ level: 'info', code: 'char', message: '生成时 {char} 会换成角色的名字。' })

  // named but not attached, and attached but never named
  for (const [kind, n] of Object.entries(counts)) {
    const named = [...new Set([...text.matchAll(new RegExp(`@${kind}_?(\\d+)\\b`, 'gi'))].map((m) => Number(m[1])))]
    for (const k of named.filter((k) => k > n)) out.push({ level: 'error', code: 'ref-missing', message: n ? `提示词里写了 @${kind}${k}，但这次只带了 ${n} ${UNIT[kind]}。` : `提示词里写了 @${kind}${k}，但这次没有带${THING[kind]}。` })
    const unnamed = Array.from({ length: n }, (_, i) => i + 1).filter((k) => !named.includes(k) && !auto.includes(`@${kind}${k}`))
    if (unnamed.length && !(mode === 'frames' && kind === 'image')) {
      out.push({ level: 'warning', code: 'ref-unused', message: `带上了 ${unnamed.map((k) => `@${kind}${k}`).join('、')}，提示词里却没提到。${name} 不会猜参考素材是干什么用的：写清要照着它的什么，不要它的什么。` })
    }
  }

  // timestamps past the end
  const stamps = [...text.matchAll(/\[?(\d+(?:\.\d+)?)\s*(?:-|–|~|～|to|到|至)\s*(\d+(?:\.\d+)?)\s*(?:s(?:ec(?:onds?)?)?|秒)\]?/gi)].map((m) => Number(m[2]))
  const late = stamps.filter((t) => t > seconds + 0.01)
  if (late.length) out.push({ level: 'warning', code: 'time-late', message: `有个时间写到了第 ${Math.max(...late)} 秒，这个镜头只有 ${seconds} 秒。` })

  if (mode === 'continue' && !/\b(extend|continue|carr(y|ies) on)\b|续|接着|延长|继续/i.test(text)) {
    out.push({ level: 'warning', code: 'extend-word', message: `续拍时要写明“接着这段视频往下拍”，${name} 才会当成续拍。` })
  }
  if (wordCount(text) < 12) out.push({ level: 'warning', code: 'thin', message: `太短了。${name} 只会照你写的做，不会多发挥：写明谁、发生了什么、在哪里、镜头怎么走、有什么声音。` })
  return out
}
