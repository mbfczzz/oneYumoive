// The character bible: who a character is (name, look in words, manner, voice) and their pictures with roles. The
// online models are shown the pictures; one with none reads their look in words (showFor).
//
// Stored in characters.json (Studio.characters):
//   version 2
//   about        one line: who they are ("a jazz singer in her thirties")
//   look         their look in words, written for prompts
//   manner       how they move and talk
//   voiceNote    their voice in words ("soft Bristol West Country voice")
//   pictures     [{ id, file, role }], role in ROLES; the first face picture is `picture`
// Pure (no files), so the window uses it too; Studio copies pictures and writes the file.

export const ROLES = ['face', 'three-quarter', 'profile', 'full body', 'expression', 'outfit', 'other']
// short names for menus and labels
export const ROLE_SHORT = { face: 'Face', 'three-quarter': 'Three-quarter', profile: 'Profile', 'full body': 'Full body', expression: 'Expression', outfit: 'Outfit', other: 'Other' }
export const ROLE_TEXT = {
  face: 'Face, from the front',
  'three-quarter': 'Face, three-quarter',
  profile: 'Profile',
  'full body': 'Full body',
  expression: 'An expression',
  outfit: 'An outfit',
  other: 'Other'
}
// What Seedance gets of a character, in this order, up to SEEDANCE_PICTURES (design decision 2: face, three-quarter,
// full body). The rest come after when a shot asks for more.
export const SEEDANCE_ORDER = ['face', 'three-quarter', 'full body', 'profile', 'outfit', 'expression', 'other']
export const SEEDANCE_PICTURES = 3

const clean = (s) => (typeof s === 'string' ? s.trim() : '')
const sameFile = (a, b) => !!a && !!b && String(a).replace(/\\/g, '/').toLowerCase() === String(b).replace(/\\/g, '/').toLowerCase()
let n = 0
export const pictureId = () => `p${Date.now().toString(36)}${(n++ % 1296).toString(36).padStart(2, '0')}`
// An old preset's picture gets an id from its path, so it's the same every time the preset is read (before it's saved).
const idFor = (file) => {
  let h = 5381
  for (const ch of String(file).toLowerCase()) h = ((h * 33) ^ ch.charCodeAt(0)) >>> 0
  return `pf${h.toString(36)}`
}

// The face picture of a set of pictures: the first face, else the first three-quarter, else the first picture.
export function faceOf(pictures = []) {
  return (pictures.find((p) => p.role === 'face') || pictures.find((p) => p.role === 'three-quarter') || pictures[0])?.file || null
}

// Any character (an old preset or a bible) as a bible, with the old fields kept in step. An old preset's picture
// becomes its face picture; nothing it had is dropped.
export function normalize(c) {
  if (!c || typeof c !== 'object') return c
  const pictures = (Array.isArray(c.pictures) ? c.pictures : [])
    .filter((p) => p && p.file)
    .map((p) => ({ id: p.id || idFor(p.file), file: p.file, role: ROLES.includes(p.role) ? p.role : 'other' }))
    .filter((p, i, all) => all.findIndex((q) => sameFile(q.file, p.file)) === i)
  if (c.picture && !pictures.some((p) => sameFile(p.file, c.picture))) pictures.unshift({ id: idFor(c.picture), file: c.picture, role: 'face' })
  return {
    ...c,
    version: 2,
    name: clean(c.name) || 'Unnamed',
    about: clean(c.about),
    look: clean(c.look),
    manner: clean(c.manner),
    voiceNote: clean(c.voiceNote),
    pictures,
    picture: faceOf(pictures)
  }
}

// An old characters.json (every entry a preset) needs moving over when any entry isn't version 2.
export const needsMove = (list) => Array.isArray(list) && list.some((c) => c && c.version !== 2)

// How a shot shows a character: { way: 'pictures' | 'words', label, pictures?, words, note? }.
export function showFor(c) {
  if (!c) return null
  const words = wordsFor(c)
  const first = c.name.split(/\s+/)[0]
  const pictures = seedancePictures(c)
  if (pictures.length) return { way: 'pictures', label: `${first} · ${pictures.length} 张图片`, pictures, words }
  return { way: 'words', label: `${first} · 仅文字`, words, note: `${c.name} 还没有图片，模型只能参考${words ? '文字描述' : '名字'}。加一张照片，长相才会一致。` }
}

// A picture prompt with the character in it: {char} becomes their name, and their look in words is added, once.
export function picturePrompt(prompt, c, { words = wordsFor(c) } = {}) {
  const text = String(prompt || '').trim().replace(/\{char\}/g, c.name.split(/\s+/)[0])
  return words && !text.includes(words) ? `${text}${/[.!?。！？]$/.test(text) ? '' : '.'} ${words}` : text
}

// Their look in one prompt sentence: "Tess: a woman in her thirties; shoulder-length auburn hair, freckles."
export function wordsFor(c) {
  const parts = [c.about, c.look].map(clean).filter(Boolean).map((s) => s.replace(/[.\s]+$/, ''))
  return parts.length ? `${c.name.split(/\s+/)[0]}: ${parts.join('; ')}.` : ''
}

// The pictures Seedance gets: by SEEDANCE_ORDER, one per role first, then the rest, up to `max`.
export function seedancePictures(c, max = SEEDANCE_PICTURES) {
  const pics = c?.pictures?.length ? c.pictures : c?.picture ? [{ file: c.picture, role: 'face' }] : []
  const out = []
  for (const role of SEEDANCE_ORDER) {
    const p = pics.find((x) => x.role === role && !out.includes(x))
    if (p) out.push(p)
  }
  for (const p of pics) if (!out.includes(p)) out.push(p)
  return out.slice(0, max)
}

// What a Seedance shot writes for each of a character's pictures, so the model knows what it's for.
export function seedanceRole(tag, role, first) {
  if (role === 'full body') return `${tag} shows ${first}'s full body, build and clothes. Do not use the image background.`
  if (role === 'outfit') return `${tag} shows ${first}'s outfit. Do not use the image background.`
  if (role === 'expression') return `${tag} is ${first} with a different expression; keep the face.`
  if (role === 'profile') return `${tag} is ${first} in profile; keep the face.`
  return `${tag} defines ${first}'s face, hair and build. Do not use the image background.`
}
