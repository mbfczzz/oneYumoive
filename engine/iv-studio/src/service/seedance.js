// Seedance 2.5 as a video engine for Create and Film it. Every take is made by the person's own relay (fal.js sends it;
// the server's bridge.rs turns it into the relay's request), and confirmed in the window first.
//
//   text       just the words (a character's pictures or a voice line make it a references take)
//   reference  up to 30 pictures, 10 videos, 10 sounds
//   frames     the first frame, and optionally the last
//   continue   the clip carries on for `seconds`
//
// Prompts name references as @image1, @video1, @audio1, in the order they're attached.
import { seedanceRole, wordsFor } from './bible.js'

export const SEEDANCE = 'seedance'
export const SEEDANCE_LABEL = 'Seedance 2.5'
export const SEEDANCE_TIERS = {
  '480p': { model: 'Seedance 2.5', resolution: '480p', label: '480p', short: 480 },
  '720p': { model: 'Seedance 2.5', resolution: '720p', label: '720p', short: 720 },
  '1080p': { model: 'Seedance 2.5', resolution: '1080p', label: '1080p', short: 1080 },
  // Seedance 2.6: the same modes and references as 2.5, 4 to 30 s, at 720p, 1080p or 4K, with no Draft.
  s26_720: { model: 'Seedance 2.6', resolution: '720p', label: '720p', short: 720, v26: true },
  s26_1080: { model: 'Seedance 2.6', resolution: '1080p', label: '1080p', short: 1080, v26: true },
  s26_4k: { model: 'Seedance 2.6', resolution: '4k', label: '4K', short: 2160, v26: true }
}
// Qualities older shots and saved forms were made with, as the relay makes them now (it takes no draft-then-finish)
export const seedanceTier = (tier) => ({ draft: '480p', flash480: '480p', flash720: '720p' })[tier] || tier
// Off: Create, Credits and the agents' tier list show Seedance 2.5 only. Turn on here.
export const SEEDANCE_26_ON = false
export const SEEDANCE_RATIOS = ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9']
export const SEEDANCE_SECONDS = { min: 4, max: 30 }
export const SEEDANCE_LIMITS = { picture: 30, video: 10, audio: 10 }
// How a request goes out: from words, from references, or from frames (fal.js SEEDANCE_FAL has the same names).
export const NODES = { text: 'text', reference: 'reference', frames: 'frames' }
export const TAGS = { picture: 'image', video: 'video', audio: 'audio' }
export const tagOf = (kind, n) => `@${TAGS[kind]}${n}`

const RATIO = { '16:9': [16, 9], '9:16': [9, 16], '1:1': [1, 1], '4:3': [4, 3], '3:4': [3, 4], '21:9': [21, 9] }
// The size a tier makes at a ratio (the short side is the tier's lines, the long side to the nearest even pixel).
export function sizeOf(short, ratio) {
  const [a, b] = RATIO[ratio] || RATIO['16:9']
  const long = Math.round(((short * Math.max(a, b)) / Math.min(a, b)) / 2) * 2
  return a >= b ? { width: long, height: short } : { width: short, height: long }
}

// How a request goes out, and the task when it has references.
export function nodeFor(mode, { extraRefs = false } = {}) {
  if (mode === 'frames') return { cls: NODES.frames }
  if (mode === 'continue') return { cls: NODES.reference, task: 'extend' }
  if (mode === 'reference' || extraRefs) return { cls: NODES.reference, task: 'reference' }
  return { cls: NODES.text }
}

// request (Create's form, with engine: 'seedance'): mode, prompt, character, aspect, seconds, previews, seed, media,
// voiceLine, tier (a SEEDANCE_TIERS key), audio (true). face: the picked character's face picture (a path), if it has
// one; pictures: the character's pictures from their bible ([{ file, role }], bible.js seedancePictures), used in place
// of face. Returns { request, refs, node, resolved } or throws with every problem.
export function planSeedance(request, characters = [], { face = null, pictures: own = null } = {}) {
  const r = { mode: 'text', prompt: '', character: 'none', aspect: '16:9', seconds: 5, previews: 2, seed: 4242, media: [], voiceLine: null, tier: '720p', audio: true, ...request }
  r.tier = seedanceTier(r.tier)
  const errors = []
  const tier = SEEDANCE_TIERS[r.tier]
  if (!tier) errors.push(`Seedance 没有“${r.tier}”这种清晰度。`)
  if (!['text', 'reference', 'frames', 'continue'].includes(r.mode)) errors.push(`没有“${r.mode}”这种拍法。`)
  if (!SEEDANCE_RATIOS.includes(r.aspect)) errors.push(`Seedance 只支持 ${SEEDANCE_RATIOS.join('、')}。`)
  const seconds = Math.round(Number(r.seconds))
  if (!(seconds >= SEEDANCE_SECONDS.min && seconds <= SEEDANCE_SECONDS.max)) errors.push(`Seedance 只能拍 ${SEEDANCE_SECONDS.min} 到 ${SEEDANCE_SECONDS.max} 秒。`)
  if (!r.prompt?.trim()) errors.push('先写画面里发生什么。')
  const character = r.character === 'none' ? null : characters.find((c) => c.id === r.character)
  if (r.character !== 'none' && !character) errors.push(`找不到角色“${r.character}”。`)

  const pictures = r.media.filter((m) => m.kind === 'picture').map((m) => m.file || m.path)
  const videos = r.media.filter((m) => m.kind === 'video').map((m) => m.file || m.path)
  const audios = r.media.filter((m) => m.kind === 'audio').map((m) => m.file || m.path)
  const notes = []
  // a character comes in as their pictures from the bible (face, three-quarter, full body...),
  // after the person's own pictures
  const theirs = own?.length ? own : face ? [{ file: face, role: 'face' }] : []
  const charTags = []
  if (character && theirs.length && r.mode !== 'frames') {
    for (const p of theirs) {
      if (!pictures.includes(p.file)) pictures.push(p.file)
      charTags.push({ tag: tagOf('picture', pictures.indexOf(p.file) + 1), role: p.role })
    }
  } else if (character && r.mode !== 'frames') notes.push(`${character.name} has no pictures, so Seedance only reads ${wordsFor(character) ? 'their description' : 'the name'}.`)
  else if (character) notes.push('First / last frame takes no other pictures, so the character is only named.')
  const faceTag = charTags[0]?.tag || null
  if (r.voiceLine && r.mode !== 'frames') audios.push(r.voiceLine)
  else if (r.voiceLine) notes.push('First / last frame takes no sound, so the voice line is left out.')

  if (r.mode === 'frames' && (pictures.length < 1 || pictures.length > 2)) errors.push('先放一张首帧图片，也可以再加一张尾帧。')
  if (r.mode === 'frames' && (videos.length || audios.length)) errors.push('首尾帧只能放图片。')
  if (r.mode === 'continue' && videos.length !== 1) errors.push('续拍需要一段原视频。')
  if (r.mode === 'reference' && !pictures.length && !videos.length && !audios.length) errors.push('先放一份参考素材，或选一个有图片的角色。')
  for (const [kind, list] of [['picture', pictures], ['video', videos], ['audio', audios]]) if (list.length > SEEDANCE_LIMITS[kind]) errors.push(`Seedance 最多放 ${SEEDANCE_LIMITS[kind]} ${{ picture: '张图片', video: '段视频', audio: '段声音' }[kind]}。`)
  if (errors.length) throw Object.assign(new Error(errors.join(' ')), { errors })

  const extraRefs = r.mode === 'text' && (pictures.length || audios.length)
  const node = nodeFor(r.mode, { extraRefs })
  const previews = r.mode === 'continue' ? 1 : Math.min(3, Math.max(1, Math.round(r.previews)))
  const size = sizeOf(tier.short, r.aspect)
  // Seedance doesn't infer what a reference is for, so the character's face and the voice line get their role
  // written in when the prompt doesn't name them itself.
  const who = character?.name?.split(/\s+/)[0] || 'The person'
  const roles = []
  for (const t of charTags) if (!r.prompt.includes(t.tag)) roles.push(seedanceRole(t.tag, t.role, who))
  // their look in words (the bible), when the prompt doesn't already carry it
  const words = character ? wordsFor(character) : ''
  if (words && !r.prompt.includes(words)) roles.push(words)
  const voiceTag = r.voiceLine && r.mode !== 'frames' ? tagOf('audio', audios.length) : null
  if (voiceTag && !r.prompt.includes(voiceTag)) roles.push(`${voiceTag} is ${who}'s voice: ${who} says exactly these words, in this voice.`)
  const prompt = (roles.length ? `${roles.join('\n')}\n\n` : '') + withName(r.prompt, character)
  return {
    engine: SEEDANCE,
    request: { ...r, seconds, prompt, character: r.character },
    refs: { pictures, videos, audios, faceTag, characterTags: charTags.map((t) => t.tag) },
    node,
    notes,
    resolved: {
      ...size,
      seconds,
      frames: seconds * 24 + 1,
      fps: 24,
      previews,
      model: tier.model,
      tier: r.tier,
      draft: false,
      seeds: Array.from({ length: previews }, (_, i) => r.seed + i * 1000),
      engine: SEEDANCE
    }
  }
}

// {char} becomes the character's name (Seedance has no trigger words).
export const withName = (prompt, character) => String(prompt || '').replace(/\{char\}/g, character?.name?.split(/\s+/)[0] || 'the person')

// @ mentions for Seedance: a cast member or place with a picture is attached as the next @imageN, with a role line
// first; one without a picture is written as their name. Seedance's own tags (@image1 …) aren't mentions.
export const OWN_TAG = /^(image|video|audio|asset)_?\d+$/i
export function seedanceMentions(request, members) {
  const handles = [...new Set([...String(request.prompt || '').matchAll(/(^|[^\w@<])@([A-Za-z][\w-]*)/g)].map((m) => m[2]))].filter((h) => !OWN_TAG.test(h))
  if (!handles.length) return { request, notes: [] }
  const notes = []
  let prompt = request.prompt
  const media = [...(request.media || [])]
  const roles = []
  const replace = (text, h, by) => text.replace(new RegExp(`(^|[^\\w@<])@${h}\\b`, 'gi'), `$1${by}`)
  for (const h of handles) {
    const m = members.find((x) => x.handle.toLowerCase() === h.toLowerCase())
    if (!m) {
      notes.push({ level: 'error', message: `@${h} isn't in your cast or places.` })
      continue
    }
    const word = m.kind === 'character' ? m.name.split(/\s+/)[0] : m.name
    if (m.kind === 'character' && m.id === request.character) {
      prompt = replace(prompt, h, '{char}')
      continue
    }
    if (!m.picture || request.mode === 'frames') {
      prompt = replace(prompt, h, word)
      if (m.picture) notes.push({ level: 'warning', message: `First / last frame takes no other pictures, so @${h} is written as "${word}".` })
      continue
    }
    if (!media.some((x) => (x.file || x.path) === m.picture)) media.push({ kind: 'picture', file: m.picture })
    const n = media.filter((x) => x.kind === 'picture').findIndex((x) => (x.file || x.path) === m.picture) + 1
    prompt = replace(prompt, h, word)
    roles.push(m.kind === 'character' ? `@image${n} defines ${word}'s face, hair and build. Do not use the image background.` : `@image${n} defines the place: ${m.name}. Keep its layout, light and colours.`)
  }
  if (roles.length) prompt = `${roles.join('\n')}\n\n${prompt}`
  const mode = roles.length && request.mode === 'text' ? 'reference' : request.mode
  return { request: { ...request, prompt, media, mode }, notes }
}
