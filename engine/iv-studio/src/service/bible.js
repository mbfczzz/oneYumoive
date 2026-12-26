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

// How a shot shows a character: { way: 'pictures' | 'words', label, pictures?, words, note? }. takes: whether the model
// takes their pictures at all.
export function showFor(c, takes = true) {
  if (!c) return null
  const words = wordsFor(c)
  const first = c.name.split(/\s+/)[0]
  const pictures = seedancePictures(c)
  if (!takes) return { way: 'words', label: `${first} · 仅文字`, words }
  if (pictures.length) return { way: 'pictures', label: `${first} · ${pictures.length} 张图片`, pictures, words }
  return { way: 'words', label: `${first} · 仅文字`, words, note: `${c.name} 还没有图片，模型只能参考${words ? '文字描述' : '名字'}。加一张照片，长相才会一致。` }
}

// A picture prompt with the character in it: {char} becomes their name, and their look in words is added, once.
export function picturePrompt(prompt, c, { words = wordsFor(c) } = {}) {
  const text = String(prompt || '').trim().replace(/\{char\}/g, c.name.split(/\s+/)[0])
  return words && !text.includes(words) ? `${text}${/[.!?。！？]$/.test(text) ? '' : inChinese(text) ? '。' : '.'}${inChinese(words) ? '' : ' '}${words}` : text
}

// Written in Chinese? What IV Studio adds to a shot follows the shot's own language: the one most of it is in, so a
// Chinese name in an English shot (or an English word in a Chinese one) doesn't turn it.
export const inChinese = (text) => {
  const t = String(text || '').replace(/@(image|video|audio)_?\d+|\{char\}/gi, ' ')
  const zh = (t.match(/[\u3400-\u9fff]/g) || []).length
  return zh > 0 && zh >= (t.match(/[A-Za-z]+(['’][A-Za-z]+)?/g) || []).length
}

// Their look in one prompt sentence: "Tess: a woman in her thirties; shoulder-length auburn hair, freckles."
export function wordsFor(c) {
  const parts = [c.about, c.look].map(clean).filter(Boolean).map((s) => s.replace(/[.。\s]+$/, ''))
  const name = c.name.split(/\s+/)[0]
  if (!parts.length) return ''
  return inChinese(parts.join('')) ? `${name}：${parts.join('；')}。` : `${name}: ${parts.join('; ')}.`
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

// The line that tells the model what a reference is for, in the shot's language (zh). role: one of ROLES for a
// character's picture, or place, product, thing, opening (the first frame) and voice; anything else is a face.
const ROLE_LINES = {
  face: [(t, n) => `${t} defines ${n}'s face, hair and build. Do not use the image background.`, (t, n) => `${t} 是${n}的长相、发型和体型，不要用图里的背景。`],
  'full body': [(t, n) => `${t} shows ${n}'s full body, build and clothes. Do not use the image background.`, (t, n) => `${t} 是${n}的全身、体型和穿着，不要用图里的背景。`],
  outfit: [(t, n) => `${t} shows ${n}'s outfit. Do not use the image background.`, (t, n) => `${t} 是${n}的服装，不要用图里的背景。`],
  expression: [(t, n) => `${t} is ${n} with a different expression; keep the face.`, (t, n) => `${t} 是${n}的另一种表情，脸保持一样。`],
  profile: [(t, n) => `${t} is ${n} in profile; keep the face.`, (t, n) => `${t} 是${n}的侧脸，脸保持一样。`],
  place: [(t, n) => `${t} defines the place: ${n}. Keep its layout, light and colours.`, (t, n) => `${t} 是地点“${n}”，布局、光线和颜色照它来。`],
  product: [(t, n) => `${t} is the product ${n}: keep its shape, colours, label and logo exactly.`, (t, n) => `${t} 是产品“${n}”，外形、颜色、标签和商标都要一模一样。`],
  thing: [(t, n) => `${t} is ${n}: keep it exactly as in the picture.`, (t, n) => `${t} 是“${n}”，要和图里一模一样。`],
  opening: [(t) => `${t} is the first frame: the shot opens exactly on this picture.`, (t) => `${t} 是首帧，镜头就从这张图开始。`],
  voice: [(t, n) => `${t} is ${n}'s voice: ${n} says exactly these words, in this voice.`, (t, n) => `${t} 是${n}的声音：${n}就用这个声音，一字不差地说出里面的话。`]
}
export const roleLine = (tag, role, name, zh = false) => (ROLE_LINES[role] || ROLE_LINES.face)[zh ? 1 : 0](tag, name)
// Whoever a line is about when nobody is picked.
export const someone = (zh) => (zh ? '画面里的人' : 'The person')
