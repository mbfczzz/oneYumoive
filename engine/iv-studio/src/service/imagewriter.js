// “帮我写” for pictures: a plain-words idea in, a prompt written the way the chosen picture model reads prompts out.
// Every model has its own guide (resources/guides/images/<name>.md); the relay's text model gets the whole guide.
import fs from 'node:fs'
import path from 'node:path'
import { askWriter, jpegOf } from './writer.js'
import { noDashes } from './seedlint.js'
import { cardText } from './refcards.js'
import { referenceIdea, referenceLine } from './imagerefs.js'

// each picture family (fal.js), what it is called and the guide it reads
const FAMILIES = {
  'fal-nano-banana': ['Nano Banana 2.1 (Google)', 'nanobanana'],
  'fal-nano-banana-3': ['Nano Banana 3 (Google)', 'nanobanana'],
  'fal-seedream': ['Seedream 5.5 (ByteDance)', 'seedream'],
  'fal-flux3': ['FLUX 3 (Black Forest Labs)', 'flux3pro'],
  'fal-gpt-image': ['GPT Image 2.6 (OpenAI)', 'chatgpt'],
  'fal-ideogram': ['Ideogram 4.6', 'ideogram']
}
const NANO_BANANA = ['fal-nano-banana', 'fal-nano-banana-3']
const label = (family) => FAMILIES[family]?.[0] || family
export const guideFile = (family) => `${FAMILIES[family][1]}.md`

const guides = new Map()
export function loadImageGuide(resourcesDir, family) {
  if (!FAMILIES[family]) throw new Error(`“${family}”还没有提示词写法指南。`)
  const file = path.join(resourcesDir, 'guides', 'images', guideFile(family))
  if (!guides.has(file)) {
    let text = ''
    try {
      text = fs.readFileSync(file, 'utf8')
    } catch {
      throw new Error(`缺少 ${label(family)} 的提示词写法指南（${guideFile(family)}）。`)
    }
    // the sources line is for people, not the writer
    guides.set(file, text.replace(/^Source:[\s\S]*?(?=\n##|\n\n)/m, '').trim())
  }
  return guides.get(file)
}

// How the model names the reference pictures in an edit, so the writer uses the model's own words.
// One picture on Nano Banana or Seedream gets no number: "the image".
const ORDINAL = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth', 'thirteenth', 'fourteenth']
export function refName(family, i) {
  if (NANO_BANANA.includes(family)) return `the ${ORDINAL[i - 1] || `number ${i}`} image`
  if (family === 'fal-seedream') return `Image ${i}`
  return `image ${i}`
}
export const untagged = (family, refs) => refs === 1 && ['fal-seedream', ...NANO_BANANA].includes(family)

const SCHEMA = { type: 'object', properties: { prompt: { type: 'string', description: 'The whole prompt, ready to paste.' } }, required: ['prompt'], additionalProperties: false }

// { family, model, mode, aspect, refs: n, triggers: [], current, full guide } -> the writer's instructions
export function imageSystem({ family, mode = 'generate', aspect = '1:1', refs = 0, guide }) {
  const edit = mode === 'edit'
  const reference = mode === 'reference'
  const names = Array.from({ length: refs }, (_, i) => refName(family, i + 1))
  return [
    `You write prompts for ${label(family)}. Answer with JSON: { prompt }.`,
    `Follow this guide for ${label(family)} exactly:\n\n${guide}`,
    reference
      ? `This is a NEW picture made from ${refs === 1 ? 'one reference picture' : `${refs} reference pictures`}${untagged(family, refs) ? ': call it "the image", with no number or tag' : refs ? `, in this order: ${names.join(', ')}. Name the pictures exactly like that` : ''}. It is not an edit of the first picture: describe the finished new scene, and bring each reference in for what it is (a person, an object, a place or a look), named the model's way, for example "the woman from ${names[0] || 'image 1'} wearing the jacket from ${names[1] || 'image 2'}, in the room from ${names[2] || 'image 3'}, in the look of ${names[3] || 'image 4'}". Take from each picture only its part, never its framing, and never describe the shape of any reference.`
      : edit
        ? `This is an EDIT of ${refs === 1 ? 'one picture' : `${refs} pictures`}${untagged(family, refs) ? ': call it "the image", with no number or tag' : refs ? `, in this order: ${names.join(', ')}. Name the pictures exactly like that` : ''}. Write the instruction the way the guide says this model reads edits: what changes, and what stays.`
        : 'This is a NEW picture from words only.',
    `The picture's shape is ${aspect}; size, steps, seed and the shape itself are set outside the prompt: never write them, and never write settings, parameters or weights the guide doesn't use.`,
    'Keep everything the person asked for: every subject, count, name, colour and any words to show. Add only what makes the picture clearer (framing, light, texture, medium); never invent new people, logos or story. Words printed in the picture are only the ones the person gave, exactly as given: never add slogans, opening hours, prices or taglines. Use commas and full stops, not dashes. Write in English unless the person asks for words in another language inside the picture. No markdown, no headings, no notes to the reader.'
  ]
    .filter(Boolean)
    .join('\n\n')
}

// Tidy what came back: no quotes round the whole thing, no "Prompt:" label.
export function cleanImagePrompt(text) {
  let p = String(text || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim()
  p = p.replace(/^```[a-z]*\s*|\s*```$/g, '').replace(/^(positive )?prompt\s*:\s*/i, '').trim()
  if (/^"[\s\S]*"$/.test(p) && !p.slice(1, -1).includes('"')) p = p.slice(1, -1).trim()
  p = noDashes(p)
  return p
}

// The person's own word on each picture to edit (its card on Images, refcards.js), named the model's way.
export function cardLines(family, n, cards = []) {
  const lines = Array.from({ length: n }, (_, i) => {
    const said = cardText('picture', cards[i], 'picture')
    return said ? `${untagged(family, n) ? 'The image' : refName(family, i + 1)}: ${said}` : ''
  }).filter(Boolean)
  return lines.length ? `What each picture is, in the person's own words (follow them, and take from each picture only what is listed):\n${lines.join('\n')}` : ''
}

// Reference (imagerefs.js): what each reference is for, from its card, role and all, named the model's way.
export function referenceLines(family, n, cards = []) {
  const lines = Array.from({ length: n }, (_, i) => {
    const said = referenceLine(cards[i])
    return said ? `${untagged(family, n) ? 'The image' : refName(family, i + 1)}: ${said}` : ''
  }).filter(Boolean)
  return lines.length ? `What each reference is, in the person's own words (use each only for this, and bring every one in):\n${lines.join('\n')}` : ''
}

// request: { family, model, mode (generate | edit | reference), aspect, idea, current, refs: [files], cards: [card|null],
// triggers }. writer: { engine, model }. Reference with no idea: the idea comes from the cards (imagerefs.js).
// -> { prompt, negative? }
export async function writeImagePrompt({ family, mode = 'generate', aspect = '1:1', idea, current = '', refs = [], cards = [], resourcesDir }) {
  const reference = mode === 'reference'
  if (reference && !String(idea || '').trim() && !String(current || '').trim()) idea = referenceIdea(cards)
  if (!String(idea || '').trim() && !String(current || '').trim()) throw new Error(reference ? '先写新图片里有什么，或在图片卡上注明每张图是谁、是什么。' : '先描述一下这张图片。')
  const guide = loadImageGuide(resourcesDir, family)
  const edit = mode === 'edit' || reference
  const files = edit ? refs.filter((f) => f && fs.existsSync(f)).slice(0, 6) : []
  const images = []
  for (const [i, f] of files.entries()) {
    try {
      images.push({ name: `picture-${i + 1}.jpg`, data: await jpegOf({ file: f }) })
    } catch {}
  }
  const system = imageSystem({ family, mode, aspect, refs: edit ? refs.length : 0, guide })
  const user = [
    String(idea || '').trim() ? `The idea: ${String(idea).trim()}` : '',
    String(current || '').trim() ? `${String(idea || '').trim() ? 'The prompt so far (keep what still fits the idea)' : 'Rewrite this prompt for this model, keeping what it shows'}: ${String(current).trim()}` : '',
    images.length ? `The ${images.length === 1 ? 'picture' : 'pictures'} ${reference ? 'to make it from' : 'to edit'} ${images.length === 1 ? 'is' : 'are'} attached${untagged(family, refs.length) ? '' : `, in order (${images.map((_, i) => refName(family, i + 1)).join(', ')})`}. Look at them and write only what is true of them.` : '',
    reference ? referenceLines(family, refs.length, cards) : edit ? cardLines(family, refs.length, cards) : '',
    'Answer as JSON: { "prompt": "..." }.'
  ]
    .filter(Boolean)
    .join('\n\n')
  const ask = (extra = '') => askWriter({ system, user: user + extra, schema: SCHEMA, temperature: 0.6, images })
  let out = await ask()
  let prompt = cleanImagePrompt(out?.prompt)
  if (!prompt) throw new Error('没有写出提示词，请再试一次。')
  // one more try when an edit doesn't name its pictures the model's way (a small local writer left out <Picture 1>,
  // 2026-12-08); the second answer is kept only when it names more of them
  const unnamed = (p) => (edit && !untagged(family, refs.length) ? Array.from({ length: refs.length }, (_, i) => refName(family, i + 1)).filter((n) => !p.toLowerCase().includes(n.toLowerCase())) : [])
  const missing = unnamed(prompt)
  if (missing.length) {
    try {
      const next = await ask(`\n\nYour previous prompt:\n${prompt}\n\nName the pictures exactly as ${label(family)} reads them: ${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} missing. Answer again.`)
      const again = cleanImagePrompt(next?.prompt)
      if (again && unnamed(again).length < missing.length) [out, prompt] = [next, again]
    } catch {}
  }
  return { prompt }
}
