// Kling 4.5 as a video engine for Create, beside Seedance 2.5 and HappyWan. Every take is made by the person's own relay
// (fal.js sends it; the server's bridge.rs turns it into the relay's request), and confirmed in the window first.
//
//   text       just the words (a character's pictures make it a references take, where the relay's Kling takes references)
//   reference  up to 6 pictures, and only as many as the relay's Kling takes. Many relays offer it with frames only: one or
//              two pictures sent as references would silently become the first and last frame, so none are sent then.
//   frames     a first frame, and optionally a last (no other references)
//
// 480p or 1080p, 4 to 45 seconds, six shapes. No seed and no sound switch, and pictures only: no clips or sounds.
import { inChinese, roleLine, someone, wordsFor } from './bible.js'
import { namedOnly, noPictures, noRoom, sizeOf, tagOf, withName } from './seedance.js'

export const KLING = 'kling45'
export const KLING_LABEL = 'Kling 4.5'
export const KLING_MODES = ['text', 'reference', 'frames']
export const KLING_RATIOS = ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9']
export const KLING_SECONDS = { min: 4, max: 45 }
export const KLING_PICTURES = 6
export const KLING_TIERS = ['480p', '1080p']
export const KLING_TAKES = { min: 1, max: 3 }
// how many reference pictures the relay's Kling takes, when that is known; none until then
export const klingRoom = (most) => Math.min(KLING_PICTURES, most?.picture ?? 0)
const PROMPT_MAX = 22000
const SHORT = { '480p': 480, '1080p': 1080 }

// A list price a second of video, for limits and totals; what a run really costs is the relay's own price.
export const KLING_FAL_USD_PER_SECOND = { '480p': 0.1, '1080p': 0.197 }

export const KLING_FAL = { text: 'kling/v4.5-preview/text-to-video', frames: 'kling/v4.5-preview/image-to-video', reference: 'kling/v4.5-preview/reference-to-video' }

const cents = (usd) => Math.round(usd * 1000) / 1000
const money = (usd) => Math.round(usd * 100) / 100

// @image1 -> @image_1, Kling's own form
export const klingPrompt = (prompt) => String(prompt || '').replace(/@image_?(\d+)\b/gi, '@image_$1')

// request: Create's form, as studio.js passes it (media as { kind, file }). tier: 480p or 1080p. own: the character's
// pictures from their bible, face first ({ file, role }); face: their face picture when there are none. most: how many
// references the relay's Kling takes ({ picture }, relaytools.js relayMost); none until that is known.
export function planKling(request, characters = [], { face = null, pictures: own = null, most = null } = {}) {
  const room = klingRoom(most)
  const r = { mode: 'text', prompt: '', character: 'none', aspect: '16:9', seconds: 5, previews: 1, seed: 4242, media: [], voiceLine: null, tier: '1080p', ...request }
  r.payer = 'fal'
  if (r.tier === 'draft') r.tier = '480p' // what older shots called it
  if (!KLING_TIERS.includes(r.tier)) r.tier = '1080p' // kept from another model's shot
  const errors = []
  if (r.mode === 'continue') errors.push('Kling 4.5 不能续拍，请改用 Seedance。')
  else if (!KLING_MODES.includes(r.mode)) errors.push(`没有“${r.mode}”这种拍法。`)
  if (!KLING_RATIOS.includes(r.aspect)) errors.push(`Kling 4.5 只支持 ${KLING_RATIOS.join('、')}。`)
  const seconds = Math.round(Number(r.seconds))
  if (!(seconds >= KLING_SECONDS.min && seconds <= KLING_SECONDS.max)) errors.push(`Kling 4.5 只能拍 ${KLING_SECONDS.min} 到 ${KLING_SECONDS.max} 秒。`)
  if (!r.prompt?.trim()) errors.push('先写画面里发生什么。')
  const character = r.character === 'none' || !r.character ? null : characters.find((c) => c.id === r.character)
  if (r.character && r.character !== 'none' && !character) errors.push(`找不到角色“${r.character}”。`)

  const pictures = r.media.filter((m) => m.kind === 'picture').map((m) => m.file || m.path)
  const others = r.media.filter((m) => m.kind !== 'picture')
  const notes = []
  if (others.length) errors.push('Kling 4.5 只能参考图片，不能放视频和声音。')
  if (r.voiceLine) notes.push('Kling 4.5 不收声音，这段台词录音不会带上。')
  // a character comes in as their pictures as the other online models take them
  const theirs = own?.length ? own : face ? [{ file: face, role: 'face' }] : []
  const charTags = []
  if (character && theirs.length && r.mode !== 'frames' && !room) notes.push(`中转站里的 Kling 4.5 不收参考图，${character.name} 只按${wordsFor(character) ? '文字描述' : '名字'}来拍。想要长得像，请换 HappyWan 或 Seedance。`)
  else if (character && theirs.length && r.mode !== 'frames') {
    for (const p of theirs) {
      if (pictures.length >= room) break
      if (!pictures.includes(p.file)) pictures.push(p.file)
      charTags.push({ tag: tagOf('picture', pictures.indexOf(p.file) + 1), role: p.role })
    }
    if (!charTags.length) notes.push(noRoom(character, room))
  } else if (character && r.mode !== 'frames') notes.push(noPictures(character, 'Kling 4.5'))
  else if (character) notes.push(namedOnly(character))

  if (r.mode === 'frames' && (pictures.length < 1 || pictures.length > 2)) errors.push('先放一张首帧图片，也可以再加一张尾帧。')
  if (r.mode !== 'frames' && !room && (r.mode === 'reference' || pictures.length)) errors.push('中转站里的 Kling 4.5 不收参考图，只能从首帧开始拍（也可以加一张尾帧）。要照着参考图拍，请换 HappyWan 或 Seedance。')
  else if (r.mode === 'reference' && !pictures.length) errors.push('先放一张参考图，或选一个有图片的角色。')
  else if (r.mode !== 'frames' && pictures.length > room) errors.push(`Kling 4.5 最多 ${room} 张参考图。`)
  if (errors.length) throw Object.assign(new Error(errors.join(' ')), { errors })

  const zh = inChinese(r.prompt)
  const who = character?.name?.split(/\s+/)[0] || someone(zh)
  const roles = []
  for (const t of charTags) if (!r.prompt.includes(t.tag)) roles.push(roleLine(t.tag, t.role, who, zh))
  const words = character ? wordsFor(character) : ''
  if (words && !r.prompt.includes(words)) roles.push(words)
  const prompt = ((roles.length ? `${roles.join('\n')}\n\n` : '') + withName(r.prompt, character)).trim()
  if (prompt.length > PROMPT_MAX) throw new Error(`Kling 4.5 的提示词最多 ${PROMPT_MAX} 个字，这一段有 ${prompt.length} 个。`)

  const route = r.mode === 'frames' ? 'frames' : pictures.length ? 'reference' : 'text'
  const previews = Math.min(KLING_TAKES.max, Math.max(KLING_TAKES.min, Math.round(Number(r.previews) || 1)))
  const seed = Number.isInteger(Number(r.seed)) ? Number(r.seed) : 4242
  return {
    engine: KLING,
    request: { ...r, seconds, prompt, character: r.character || 'none', previews, seed },
    route,
    refs: { pictures, videos: [], audios: [], faceTag: charTags[0]?.tag || null, characterTags: charTags.map((t) => t.tag) },
    notes,
    cost: klingCost(r.tier, seconds, previews),
    resolved: {
      ...sizeOf(SHORT[r.tier], r.aspect),
      seconds,
      fps: 24,
      previews,
      tier: r.tier,
      draft: false,
      model: `${KLING_LABEL} ${r.tier}`,
      // Kling takes no seed; these only number the takes, like HappyWan's
      seeds: Array.from({ length: previews }, (_, i) => (seed + i * 1000) % 2147483647),
      engine: KLING
    }
  }
}

// What the takes cost by the list price.
export function klingCost(tier, seconds, takes = 1) {
  const perTake = cents(KLING_FAL_USD_PER_SECOND[tier] * Math.round(seconds))
  return { usd: money(perTake * takes), perTake }
}

// The endpoint and input for one take on fal. urls: the frames' fal addresses, { pictures }.
export function klingFalInput(plan, urls = { pictures: [] }) {
  const { request: q, resolved } = plan
  const base = { prompt: klingPrompt(q.prompt), duration: resolved.seconds, resolution: q.tier }
  if (plan.route === 'frames') return { endpoint: KLING_FAL.frames, input: { ...base, aspect_ratio: q.aspect, start_image_url: urls.pictures[0], ...(urls.pictures[1] ? { end_image_url: urls.pictures[1] } : {}) } }
  if (plan.route === 'reference') return { endpoint: KLING_FAL.reference, input: { ...base, aspect_ratio: q.aspect, reference_image_urls: urls.pictures } }
  return { endpoint: KLING_FAL.text, input: { ...base, aspect_ratio: q.aspect } }
}

// What Create shows and the window confirms.
export function klingQuote(plan) {
  const { previews, seconds, tier } = plan.resolved
  const title = `${KLING_LABEL} · ${tier} · ${seconds} s × ${previews} take${previews > 1 ? 's' : ''}`
  const c = plan.cost
  return { paid: true, provider: 'fal', model: KLING_LABEL, min: c.usd, max: c.usd, perTake: c.perTake, about: true, label: '由中转站扣费', nodes: [{ title, min: c.usd, max: c.usd }], unknown: [] }
}

