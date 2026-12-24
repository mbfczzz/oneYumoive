// The relay's text model looks at one reference and suggests its card (refcards.js): a short "who or what" and what to
// take from it. "What they do" stays the person's: a picture can't say what happens in the shot. A model that can't see
// pictures answers null, and the card waits for the person.
import { askWriter, jpegOf, writerSees } from './writer.js'
import { DEFAULT_ROLE, cardFromGuess, rolesFor } from './refcards.js'

export const GUESS_SYSTEM = `You help someone new to video making label a reference they attached to a shot.
Look at the picture and answer with JSON: "name" is who or what it shows in 2 to 6 plain words, by how it looks (a woman in a dark top, a ginger cat, a harbour with coloured houses, a red sports car). Never guess a person's real name, age in years, ethnicity or job. "role" is what the shot most likely takes from it.`

export function guessSchema(kind) {
  return {
    type: 'object',
    properties: { name: { type: 'string', description: 'Who or what it shows, 2 to 6 plain words.' }, role: { type: 'string', enum: rolesFor(kind).map((r) => r.id) } },
    required: ['name', 'role'],
    additionalProperties: false
  }
}

// { kind, file } -> card or null. ask, frame and sees are for tests.
export async function guessCard({ kind, file, ask = askWriter, frame = jpegOf, sees = writerSees }) {
  if (kind === 'audio') return { name: '', role: DEFAULT_ROLE.audio, does: '', auto: true }
  if (!rolesFor(kind).length || !file) return null
  if (!sees()) return null
  const data = await frame({ file, at: kind === 'video' ? 0.3 : undefined })
  const roles = rolesFor(kind).map((r) => `${r.id}: take ${r.take}`).join('\n')
  const user = `This is a ${kind === 'video' ? 'frame from a video clip' : 'picture'} attached as a reference.\nRoles it can have:\n${roles}\n\nAnswer as JSON: { "name": "...", "role": "..." }.`
  const out = await ask({ system: GUESS_SYSTEM, user, schema: guessSchema(kind), temperature: 0.2, maxTokens: 400, images: [{ name: 'reference.jpg', data }], timeoutMs: 120000 })
  const card = cardFromGuess(kind, out)
  return card.name ? card : null
}
