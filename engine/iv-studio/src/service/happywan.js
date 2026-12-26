// HappyWan (Alibaba's Wan model after Wan 3.0) as a video engine for Create and Film it, beside Seedance 2.5 and
// Kling 4.5. Every take is made by the person's own relay (fal.js sends it; the server's bridge.rs turns it into the
// relay's request), and confirmed in the window first.
//
//   text       just the words (a character's pictures or a voice line make it a references take)
//   reference  up to 50 pictures, 10 clips and 10 sounds (each clip and sound 2 to 45 s, 45 s in all per kind); a sound
//              needs a picture or a clip beside it
//   frames     a first frame, and optionally a last (no other references)
//
//   continue   one clip, carried on from its last moment
//
// 480p, 720p or 1080p, 4 to 45 seconds, six shapes, with or without sound. A take is final as it is: there is no draft
// to finish.
//
// Prompts name references the way Create's Seedance and MAGI-2 shots do (@image1, @video1, @audio1, in the order they're
// attached). Alibaba's own wording is "Image 1", "Video 1", "Audio 1", so wanPrompt writes them that way before a take goes out.
import { inChinese, roleLine, someone, wordsFor } from './bible.js'
import { namedOnly, NO_VOICE, noPictures, noRoom, sizeOf, tagOf, withName } from './seedance.js'

export const HAPPYWAN = 'happywan'
export const HAPPYWAN_LABEL = 'HappyWan'
export const HAPPYWAN_MODES = ['text', 'reference', 'frames', 'continue']
export const HAPPYWAN_RATIOS = ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9']
export const HAPPYWAN_SECONDS = { min: 4, max: 45 }
export const HAPPYWAN_LIMITS = { picture: 50, video: 10, audio: 10 }
export const HAPPYWAN_REF_SECONDS = { min: 2, max: 45, total: 45 }
export const HAPPYWAN_TIERS = ['480p', '720p', '1080p']
export const HAPPYWAN_TAKES = { min: 1, max: 3 }
const SHORT = { '480p': 480, '720p': 720, '1080p': 1080 }
const PROMPT_MAX = 20000

// A list price a second of video, by quality, for limits and totals; what a run really costs is the relay's own price.
// Reference clips are billed too, at the take's rate a second.
export const HAPPYWAN_FAL_USD_PER_SECOND = { '480p': 0.05, '720p': 0.1, '1080p': 0.2 }

export const HAPPYWAN_FAL = { text: 'alibaba/happy-wan/text-to-video', frames: 'alibaba/happy-wan/image-to-video', reference: 'alibaba/happy-wan/reference-to-video' }
const cents = (usd) => Math.round(usd * 100) / 100

// @image1 -> "Image 1" (Alibaba's own names for the references, numbered per kind in attach order)
export const wanPrompt = (prompt) => String(prompt || '').replace(/@(image|video|audio)(\d+)\b/gi, (_, k, d) => `${k[0].toUpperCase()}${k.slice(1).toLowerCase()} ${d}`)

// request: Create's form, as studio.js passes it (media as { kind, file }, voiceLine a file or null). tier: 480p,
// 720p or 1080p. own: the character's pictures from their bible, face first ({ file, role }); face: their face picture
// when there are none. durations: seconds of each video and sound reference, by file (from ffprobe), when known.
// most: how many references the relay's model takes ({ picture, video, audio }, relaytools.js relayMost), when known.
export function planHappyWan(request, characters = [], { face = null, pictures: own = null, durations = {}, most = null } = {}) {
  const LIMITS = Object.fromEntries(Object.entries(HAPPYWAN_LIMITS).map(([k, n]) => [k, Math.min(n, most?.[k] ?? n)]))
  const r = { mode: 'text', prompt: '', character: 'none', aspect: '16:9', seconds: 5, previews: 1, seed: 4242, media: [], voiceLine: null, audio: true, tier: '720p', ...request }
  r.payer = 'fal'
  const errors = []
  if (!HAPPYWAN_MODES.includes(r.mode)) errors.push(`没有“${r.mode}”这种拍法。`)
  if (!HAPPYWAN_TIERS.includes(r.tier)) errors.push(`HappyWan 只支持 ${HAPPYWAN_TIERS.join('、')}。`)
  if (!HAPPYWAN_RATIOS.includes(r.aspect)) errors.push(`HappyWan 只支持 ${HAPPYWAN_RATIOS.join('、')}。`)
  const seconds = Math.round(Number(r.seconds))
  if (!(seconds >= HAPPYWAN_SECONDS.min && seconds <= HAPPYWAN_SECONDS.max)) errors.push(`HappyWan 只能拍 ${HAPPYWAN_SECONDS.min} 到 ${HAPPYWAN_SECONDS.max} 秒。`)
  if (!r.prompt?.trim()) errors.push('先写画面里发生什么。')
  const character = r.character === 'none' || !r.character ? null : characters.find((c) => c.id === r.character)
  if (r.character && r.character !== 'none' && !character) errors.push(`找不到角色“${r.character}”。`)

  const pictures = r.media.filter((m) => m.kind === 'picture').map((m) => m.file || m.path)
  const videos = r.media.filter((m) => m.kind === 'video').map((m) => m.file || m.path)
  const audios = r.media.filter((m) => m.kind === 'audio').map((m) => m.file || m.path)
  const notes = []
  // a character comes in as their pictures (face, three-quarter, full body...), after the person's own pictures,
  // as Seedance 2.5 takes them
  const theirs = own?.length ? own : face ? [{ file: face, role: 'face' }] : []
  const charTags = []
  if (character && theirs.length && r.mode !== 'frames') {
    for (const p of theirs) {
      if (pictures.length >= LIMITS.picture) break
      if (!pictures.includes(p.file)) pictures.push(p.file)
      charTags.push({ tag: tagOf('picture', pictures.indexOf(p.file) + 1), role: p.role })
    }
    if (!charTags.length) notes.push(noRoom(character, LIMITS.picture))
  } else if (character && r.mode !== 'frames') notes.push(noPictures(character, 'HappyWan'))
  else if (character) notes.push(namedOnly(character))
  if (r.voiceLine && r.mode !== 'frames') audios.push(r.voiceLine)
  else if (r.voiceLine) notes.push(NO_VOICE)

  if (r.mode === 'frames' && (pictures.length < 1 || pictures.length > 2)) errors.push('先放一张首帧图片，也可以再加一张尾帧。')
  if (r.mode === 'frames' && (videos.length || audios.length)) errors.push('首尾帧只能放图片。')
  if (r.mode === 'continue' && videos.length !== 1) errors.push('续拍需要一段原视频。')
  if (r.mode === 'reference' && !pictures.length && !videos.length && !audios.length) errors.push('先放一份参考素材，或选一个有图片的角色。')
  for (const [kind, list] of [['picture', pictures], ['video', videos], ['audio', audios]]) if (list.length > LIMITS[kind]) errors.push(`HappyWan 最多放 ${LIMITS[kind]} ${{ picture: '张图片', video: '段视频', audio: '段声音' }[kind]}。`)
  if (audios.length && !pictures.length && !videos.length) errors.push('HappyWan 要有一张图片或一段视频，才能带上声音。请放一张参考图，或选一个有图片的角色。')
  for (const [kind, list] of [['clip', videos], ['audio', audios]]) {
    const known = list.map((f) => durations[f]).filter((d) => Number.isFinite(d))
    if (known.some((d) => d < HAPPYWAN_REF_SECONDS.min - 0.05 || d > HAPPYWAN_REF_SECONDS.max + 0.05)) errors.push(`每段参考${kind === 'audio' ? '声音' : '视频'}要在 ${HAPPYWAN_REF_SECONDS.min} 到 ${HAPPYWAN_REF_SECONDS.max} 秒之间。`)
    else if (known.reduce((a, b) => a + b, 0) > HAPPYWAN_REF_SECONDS.total + 0.05) errors.push(`参考${kind === 'audio' ? '声音' : '视频'}加起来不能超过 ${HAPPYWAN_REF_SECONDS.total} 秒。`)
  }
  if (errors.length) throw Object.assign(new Error(errors.join(' ')), { errors })

  // their pictures, their look in words and the voice line get their job written in when the prompt doesn't say it
  const zh = inChinese(r.prompt)
  const who = character?.name?.split(/\s+/)[0] || someone(zh)
  const roles = []
  for (const t of charTags) if (!r.prompt.includes(t.tag)) roles.push(roleLine(t.tag, t.role, who, zh))
  const words = character ? wordsFor(character) : ''
  if (words && !r.prompt.includes(words)) roles.push(words)
  const voiceTag = r.voiceLine && r.mode !== 'frames' ? tagOf('audio', audios.length) : null
  if (voiceTag && !r.prompt.includes(voiceTag)) roles.push(roleLine(voiceTag, 'voice', who, zh))
  const prompt = ((roles.length ? `${roles.join('\n')}\n\n` : '') + withName(r.prompt, character)).trim()
  if (prompt.length > PROMPT_MAX) throw new Error(`HappyWan 的提示词最多 ${PROMPT_MAX} 个字，这一段有 ${prompt.length} 个。`)

  const route = r.mode === 'frames' ? 'frames' : r.mode === 'continue' || r.mode === 'reference' || pictures.length || videos.length || audios.length ? 'reference' : 'text'
  const previews = r.mode === 'continue' ? 1 : Math.min(HAPPYWAN_TAKES.max, Math.max(HAPPYWAN_TAKES.min, Math.round(Number(r.previews) || 1)))
  const seed = Number.isInteger(Number(r.seed)) ? Number(r.seed) : 4242
  return {
    engine: HAPPYWAN,
    request: { ...r, seconds, prompt, character: r.character || 'none', previews, seed },
    route,
    refs: { pictures, videos, audios, faceTag: charTags[0]?.tag || null, characterTags: charTags.map((t) => t.tag) },
    notes,
    cost: happyWanCost(r.tier, seconds, previews),
    resolved: {
      ...sizeOf(SHORT[r.tier], r.aspect),
      seconds,
      fps: 24,
      previews,
      tier: r.tier,
      model: `${HAPPYWAN_LABEL} ${r.tier}`,
      seeds: Array.from({ length: previews }, (_, i) => (seed + i * 1000) % 2147483647),
      engine: HAPPYWAN
    }
  }
}

// What the takes cost by the list price. refSeconds: the reference clips' seconds in all, which are billed too.
export function happyWanCost(tier, seconds, takes = 1, refSeconds = 0) {
  const usd = cents(HAPPYWAN_FAL_USD_PER_SECOND[tier] * (Math.round(seconds) + Math.min(HAPPYWAN_REF_SECONDS.total, refSeconds || 0)))
  return { usd: cents(usd * takes), perTake: usd }
}

// The endpoint and input for one take on fal (the same for every take: fal's HappyWan has no seed). urls: the
// references' fal addresses, in the plan's order: { pictures, videos, audios }.
export function happyWanFalInput(plan, urls = { pictures: [], videos: [], audios: [] }) {
  const { request: q, resolved } = plan
  const base = { prompt: wanPrompt(q.prompt), resolution: q.tier, duration: resolved.seconds, audio: q.audio !== false }
  if (plan.route === 'frames') return { endpoint: HAPPYWAN_FAL.frames, input: { ...base, aspect_ratio: q.aspect, start_image_url: urls.pictures[0], ...(urls.pictures[1] ? { end_image_url: urls.pictures[1] } : {}) } }
  if (plan.route === 'reference') {
    const input = { ...base, aspect_ratio: q.aspect, ...(q.mode === 'continue' ? { task: 'extension' } : {}) }
    if (urls.pictures?.length) input.reference_image_urls = urls.pictures
    if (urls.videos?.length) input.reference_video_urls = urls.videos
    if (urls.audios?.length) input.reference_audio_urls = urls.audios
    return { endpoint: HAPPYWAN_FAL.reference, input }
  }
  return { endpoint: HAPPYWAN_FAL.text, input: { ...base, aspect_ratio: q.aspect } }
}

// What Create shows and the window confirms. refSeconds: the reference clips' seconds (billed too).
export function happyWanQuote(plan, { refSeconds = 0 } = {}) {
  const { previews, seconds, tier } = plan.resolved
  const title = `${HAPPYWAN_LABEL} · ${tier} · ${seconds} s × ${previews} take${previews > 1 ? 's' : ''}`
  const c = happyWanCost(tier, seconds, previews, refSeconds)
  return { paid: true, provider: 'fal', model: HAPPYWAN_LABEL, min: c.usd, max: c.usd, perTake: c.perTake, about: true, label: '由中转站扣费', nodes: [{ title, min: c.usd, max: c.usd }], unknown: [] }
}
