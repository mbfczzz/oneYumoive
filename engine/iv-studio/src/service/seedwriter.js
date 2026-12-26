// Writes a prompt from a plain-words idea for the model that will film it, with the relay's text model (writer.js):
// Seedance, HappyWan and Kling 4.5 each have rules of their own, from what their makers publish.
import fs from 'node:fs'
import { jpegOf, writerChat, writerModel } from './writer.js'
import { lintSeedance, toSeedanceTags, noDashes, missingWords, requote, wordCount } from './seedlint.js'

// Matthew Hollis's playbook, distilled from ByteDance/Dreamina's public guides: its core.
export const CORE_RULES = `Seedance (2.6 and 2.5) executes what is written, literally. Under-specified prompts fail, not the model.
- Formula: Subject + Action/Event + Scene & Environment + Visual Style + Camera Movement + Audio. Plain sentences, no field names.
- Every attached reference gets one line giving its role AND an exclusion, e.g. "@image1 defines Mara's face, hair and clothing. Do not use the image background." or "@video1 defines the camera path only. Do not use its people or place." or "@audio1 is Mara's voice."
- Bind each person, prop and place to its own reference, one line each. Never "@image1 to @image3 are the characters".
- One main change per stage. For anything longer than about 6 seconds, use stages or one-second ranges ("0-3 seconds: … End state: …"), consecutive and within the shot's length, each ending on a visible end state.
- Translate feelings into visible cues ("her shoulders drop, she looks at the floor"), and name the camera move plainly ("slow push in", "handheld, gentle sway").
- Spoken lines: name the language and the speaker, then the words in double quotes: Dialogue language: American English. Mara says quietly: "I thought you weren't coming." Short lines, few per shot.
- Hold consistency: number of people, clothing, who holds what, screen direction. Keep each subject one continuous instance.
- Control cutting: say "one continuous take" or name each cut. End with what you don't want, e.g. "No subtitles, no on-screen text, no background music."`

// HappyWan (Alibaba), from Alibaba's HappyWan API reference and model page (reference naming, no negative field, no
// prompt rewriting), Alibaba's Wan 3.0 prompt guide (its predecessor: shots, dialogue, sound, exclusions) and fal's
// HappyWan guide (order: format, characters, look and camera, timed beats, sound, rules). Alibaba has published no
// guide for HappyWan itself (checked 2026-12-08). IV Studio writes @image1 here; happywan.js wanPrompt sends "Image 1".
export const HAPPYWAN_RULES = `HappyWan reads plain English sentences, does exactly what is written, and never rewrites the prompt. Write it in this order:
- First line: what kind of film it is and its look ("A live-action film on 35mm, warm dusk light."), then "One continuous shot, no cuts." unless the idea asks for cuts.
- References: name each attached one once, by kind and attach order (@image1, @video1, @audio1, numbered per kind), and give it one job, e.g. "The woman is @image1: use her face, hair and clothes, not the background." or "@audio1 is her voice." After that, call them by name.
- Characters: name each one once, with apparent age and the details that must not change (face, hair, clothes).
- Look and camera: the light, the lens and plain camera moves (fixed camera, slow push in, pull out, orbit, handheld follow).
- Action in the present tense, in the order it happens, each beat a visible change; feelings only as visible cues. For several beats, one line per beat with its time range ("0-4s: ...") running to the shot's full length; with cuts, put "Hard cut." between those lines.
- Speech: the speaker, a speaking verb with the tone and accent, a colon, then the exact words in double quotes: The woman says quietly, in American English: "I thought you weren't coming." One speaker per line. Only the words the idea gives; if nobody speaks, write "No dialogue."
- Sound effects and music in their own sentences, tied to what makes them. HappyWan adds music unless told: say the music, or "No background music."
- End with the rules: "Keep every character identical throughout. No subtitles, no captions, no on-screen text, no watermarks."`

// Kling 4.5 Preview (Kling): what its two providers document (2026-12-17): Higgsfield's catalog ("The prompt is
// required and names the N-th image as <<<image_N>>>, counted from 1"; references can't go with a start or end
// frame; prompt_mode director or precision) and fal's pages (a 22,000-character prompt, length read from the prompt
// when none is set). Neither explains the two prompt modes, so the two variants below are IV Studio's reading of the
// names: Director leaves Kling the staging, Precision spells every beat out. Kling has no negative field and no sound
// switch. IV Studio writes @image1 here; kling.js klingPrompt sends <<<image_1>>> (Higgsfield) or @image_1 (fal).
const KLING_BASE = `- References: name each attached picture once, in attach order (@image1, @image2 ... up to six), and give it one job, e.g. "@image1 is the woman: keep her face, hair and coat, not the background." After that, call them by name. Pictures only: Kling takes no clips or sounds.
- People: apparent age, build, hair and clothes, and the details that must not change. Feelings only as visible cues.
- Speech, if the idea has any: the speaker, how they say it, then the exact words in double quotes. Only the words the idea gives; if nobody speaks, write "No dialogue."
- Sound in its own sentence, tied to what makes it.
- End with the rules: "Keep every character identical throughout. No subtitles, no on-screen text, no watermark."`
export const KLING_RULES = {
  director: `Kling 4.5 in director mode stages the shot itself from a clear brief. Write it like a director's note, in this order:
- One line on the film and its look ("A live-action film on 35mm, cold morning light."), then the scene in two or three plain sentences: who, where, what happens and how it ends.
- The camera in plain words (fixed, slow push in, handheld follow, orbit), and whether it is one continuous take or has cuts.
${KLING_BASE}`,
  precision: `Kling 4.5 in precision mode follows the prompt literally. Spell out every beat, in this order:
- One line on the film and its look, then "One continuous shot, no cuts." unless the idea asks for cuts (then name each cut at its time).
- A timed plan covering the whole shot with no gaps: one line per beat with its time range ("0-3 seconds: ..."), each with one main action (its start, its weight and direction, its end state) and one camera job (where it is, how it moves, where it ends).
${KLING_BASE}`
}

const MODE_RULES = {
  text: 'Text to video: no references unless listed below. Describe the people fully (age, build, hair, clothes).',
  reference: 'Reference to video: a NEW scene. A person’s picture gives the person, not their background; the idea gives the place unless a picture of a place is given for it.',
  frames: 'First / last frame: @image1 is the exact first frame (the video opens on it); @image2, if given, is the exact last frame. Describe the motion between them and say the first line plainly: "The input images are the first and last frames: @image1 … @image2 …".',
  edit: 'Edit: @video1 is the clip to change. Say exactly what changes (who is swapped in from which picture, what is restyled, added or taken out) and that everything else in @video1 stays as it is: the camera, framing, cuts, setting, light, every movement and its timing, and the sound. Then describe the edited clip beat by beat, in the clip’s own timing.',
  continue: 'Extend: @video1 is the clip to carry on. Start with "Extend @video1 forward:" then describe only the new seconds, picking up exactly where the clip ends (same people, place, light, motion trend and sound).'
}
// HappyWan and Kling take first and last frames in a mode of their own, with no other references and no names for them
const FRAMES_UNNAMED = 'First / last frame: the attached first frame (and last frame, if given) already sets the people, place, light and framing. Never name them (no @image lines, no reference lines). Start from the first frame’s own framing and describe only what moves, what stays still, the camera and the sound; anything that leaves the shot leaves by a real exit. With a last frame, end exactly on it.'

const TARGETS = {
  // Seedance 2.6 (2026-12-18) takes the same prompt forms, references and timed beats as 2.5
  seedance: { name: 'ByteDance Seedance 2.6 / 2.5', rules: CORE_RULES },
  happywan: { name: 'Alibaba HappyWan', rules: HAPPYWAN_RULES },
  kling45: { name: 'Kling 4.5', rules: KLING_RULES.director, variants: KLING_RULES }
}

const SCHEMA = {
  type: 'object',
  properties: { prompt: { type: 'string', description: 'The whole video prompt: the reference lines, then the people, the place, the action, the camera and the sound, with any spoken words in double quotes.' } },
  required: ['prompt'],
  additionalProperties: false
}

// labels: [{ tag, what, file, at? }] for every reference, in attach order. A media item may say what it is (m.what:
// a film's place, a commercial's product); otherwise a picture or video is the person's.
export function referenceLabels({ mode, media = [], face = null, character = null, voiceLine = null }) {
  const out = []
  const n = { picture: 0, video: 0, audio: 0 }
  const who = character?.name?.split(/\s+/)[0]
  for (const m of media) {
    if (!(m.kind in n)) continue
    const k = ++n[m.kind]
    const file = m.file || m.path
    const tag = `@${m.kind === 'picture' ? 'image' : m.kind}${k}`
    const what = mode === 'frames' && m.kind === 'picture' ? (k === 1 ? 'the first frame' : 'the last frame') : mode === 'continue' && m.kind === 'video' ? 'the clip to carry on' : m.what || `the person's ${m.kind}`
    out.push({ tag, kind: m.kind, what, file })
  }
  if (face && mode !== 'frames') out.push({ tag: `@image${++n.picture}`, kind: 'picture', what: `${who || 'the character'}'s face (a portrait of them)`, file: face })
  if (voiceLine && mode !== 'frames') out.push({ tag: `@audio${++n.audio}`, kind: 'audio', what: `${who || 'the character'}'s voice line: the words they say, in their voice`, file: voiceLine })
  return out
}

// target: seedance, happywan or kling45. References are written @image1, @audio1; each engine sends its own form.
// variant: Kling 4.5's prompt mode (director or precision), for its rules; other targets have one set. looks: the
// character's look in words (bible.js wordsFor), for when no picture of them goes along.
export function seedanceSystem({ mode = 'text', seconds = 5, character = null, looks = '', labels = [], target = 'seedance', variant = null }) {
  const who = character?.name?.split(/\s+/)[0]
  const t = TARGETS[target] || TARGETS.seedance
  const seedance = t === TARGETS.seedance
  const unnamedFrames = !seedance && mode === 'frames'
  const named = unnamedFrames ? [] : labels
  // a reference card's words (refcards.js cardText) all say "take ..."
  const carded = named.some((l) => /: take /.test(l.what))
  return [
    `You write prompts for ${t.name} video generation. Answer with JSON: { prompt }, the whole prompt in that one field.`,
    t.variants?.[variant] || t.rules,
    `This shot: ${seconds} seconds. ${unnamedFrames ? FRAMES_UNNAMED : MODE_RULES[mode] || MODE_RULES.text} ${seedance ? 'Size and length are set outside the prompt: don’t write them.' : `The shape is set outside the prompt; any time ranges run from 0 to ${seconds} seconds.`}`,
    named.length ? `Attached references, in order (name each one in the prompt with its role and exclusion):\n${named.map((l) => `${l.tag}: ${l.what}`).join('\n')}${carded ? '\nThese are the person’s own words for each reference: follow them over your own reading of the pictures, call each one by the name given, and write what each one does into the action, in order.' : ''}` : unnamedFrames ? '' : 'No references are attached: do not write @image, @video or @audio.',
    who ? `The character is ${who}: write their name, never "{char}". ${named.some((l) => /face/.test(l.what)) ? 'Their face comes from their reference; describe their clothes and actions, not their face.' : looks && mode !== 'frames' ? `No picture of them goes along, so the words have to carry them. They look exactly like this: ${looks} Say so in the prompt, change nothing about it, and add what they wear and do.` : ''}` : '',
    `Names in these rules are examples only. Name people as the idea${carded ? ' or their reference' : ''} does, or by what they are (the fisherman, the man), never with a name ${carded ? 'neither gives' : 'the idea doesn’t give'}.`,
    'Write in English, except spoken words, which stay in the language they are spoken in. Use commas and full stops, not dashes. No markdown, no notes to the reader.'
  ]
    .filter(Boolean)
    .join('\n\n')
}

async function shown(labels) {
  const out = []
  for (const l of labels) {
    if (!l.file || !fs.existsSync(l.file) || l.kind === 'audio') continue
    try {
      out.push({ label: `${l.tag} (${l.what})`, data: await jpegOf({ file: l.file, at: l.kind === 'video' ? (l.what.includes('carry on') ? 'end' : 0.3) : undefined }) })
    } catch {}
    if (out.length >= 6) break
  }
  return out
}

// { idea, mode, seconds, character, face, media, voiceLine, target: seedance | happywan | kling45, variant: Kling's prompt
// mode } -> the prompt. One more try when the checker finds an error in the first draft.
export async function writeVideoPrompt({ idea, mode = 'text', seconds = 5, character = null, face = null, looks = '', media = [], voiceLine = null, target = 'seedance', variant = null }) {
  if (!idea?.trim()) throw new Error('Describe the idea first.')
  const { vision } = writerModel()
  const labels = referenceLabels({ mode, media, face, character, voiceLine })
  const system = seedanceSystem({ mode, seconds, character, looks, labels, target, variant })
  const pictures = vision ? await shown(labels) : []
  const look = pictures.length ? `\n\nThe images attached show the references, in this order:\n${pictures.map((p, i) => `Image ${i + 1}: ${p.label}`).join('\n')}\nWrite what you actually see (people, clothes, objects, place) into their reference lines.` : ''
  const user = `Idea: ${idea.replace(/\{char\}/g, character?.name?.split(/\s+/)[0] || 'the person')}${look}\n\nAnswer with the JSON object only.`
  const refs = { pictures: labels.filter((l) => l.kind === 'picture'), videos: labels.filter((l) => l.kind === 'video'), audios: labels.filter((l) => l.kind === 'audio') }

  const ask = async (extra = '') => writerChat({ system, messages: [{ role: 'user', content: user + extra, images: pictures.map((p) => p.data) }], schema: SCHEMA, temperature: 0.6, maxTokens: 3000 })
  const said = idea.replace(/\{char\}/g, character?.name?.split(/\s+/)[0] || 'the person')
  const clean = (p) => requote(noDashes(toSeedanceTags(String(p || '').trim())).replace(/\{char\}/g, character?.name?.split(/\s+/)[0] || 'the person'), said)
  // the checker's errors, plus the writer's own slips the checker can't see: a spoken line dropped, or a prompt that
  // is little more than its reference lines (real prompts run 60+ words)
  const problems = (p) => {
    const out = lintSeedance(p, { mode, seconds, refs, model: target }).filter((f) => f.level === 'error' || f.code === 'ref-unused' || f.code === 'frame-named')
    const lost = missingWords(p, said)
    if (lost.length) out.push({ level: 'error', code: 'words-lost', message: `Keep the spoken words exactly as given, in double quotes: ${lost.map((w) => `"${w}"`).join(', ')}.` })
    if (wordCount(p) < 30) out.push({ level: 'error', code: 'no-story', message: 'Beyond the reference lines, write what happens: the action, the place, the camera and the sound.' })
    return out
  }
  let prompt = clean((await ask()).prompt)
  const errors = problems(prompt)
  if (errors.length) {
    try {
      const again = clean((await ask(`\n\nYour previous prompt:\n${prompt}\n\nFix these and answer again:\n${errors.map((e) => `- ${e.message}`).join('\n')}`)).prompt)
      if (problems(again).filter((e) => e.level === 'error').length <= errors.filter((e) => e.level === 'error').length) prompt = again
    } catch {}
  }
  return prompt
}
