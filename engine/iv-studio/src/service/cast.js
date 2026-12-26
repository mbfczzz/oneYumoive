// @ mentions: the person's cast (character presets) and places, written @Name in any prompt. At render time a mention
// becomes the shot's {char} (the picked character, whose LoRA carries them) or a <Subject N> with that member's
// picture attached as a reference, in the full-reference format of MiniMax's H3 guide. Places live in the app data's
// places.json (with their pictures in places\); the places of every film with a picture are offered too.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { wordsFor } from './bible.js'

const readJson = (file, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
}
// The name a member is mentioned by: a character's first name, a place's name without spaces ("Bus Stop" -> BusStop).
// Letters of any script: 阿木 is @阿木.
export const handleOf = (name, kind) => (kind === 'character' ? String(name).trim().split(/\s+/)[0].replace(/[^\p{L}\p{N}_-]/gu, '') : String(name).replace(/[^\p{L}\p{N}-]+(.)?/gu, (_, c) => (c ? c.toUpperCase() : ''))).replace(/^[^\p{L}]+/u, '')

export class Cast {
  // characters: () => presets; facePicture: (preset) => a face picture file or null (Projects' lookup, with the catalogue)
  constructor({ dataDir, characters, facePicture }) {
    this.dataDir = dataDir
    this.characters = characters
    this.facePicture = facePicture
  }
  placesFile = () => path.join(this.dataDir, 'places.json')
  places() {
    return readJson(this.placesFile(), [])
  }
  savePlace({ id, name, description = '', picture }) {
    if (!String(name || '').trim()) throw new Error('Give the place a name.')
    const list = this.places()
    const place = list.find((p) => p.id === id) || { id: crypto.randomUUID().slice(0, 8) }
    place.name = name.trim()
    place.description = description.trim()
    if (picture && picture !== place.picture) {
      if (!fs.existsSync(picture)) throw new Error("That picture isn't there.")
      const dir = path.join(this.dataDir, 'places')
      fs.mkdirSync(dir, { recursive: true })
      const copy = path.join(dir, `${place.id}-${Date.now()}${path.extname(picture).toLowerCase() || '.png'}`)
      fs.copyFileSync(picture, copy)
      place.picture = copy
    }
    if (!place.picture) throw new Error('A place needs a picture, so the shot can keep it.')
    const taken = this.members().find((m) => m.handle.toLowerCase() === handleOf(place.name, 'place').toLowerCase() && m.id !== place.id)
    if (taken) throw new Error(`@${taken.handle} is already ${taken.kind === 'character' ? 'a character' : 'a place'}. Give this place another name.`)
    fs.writeFileSync(this.placesFile(), JSON.stringify([...list.filter((p) => p.id !== place.id), place], null, 2))
    return place
  }
  deletePlace(id) {
    fs.writeFileSync(this.placesFile(), JSON.stringify(this.places().filter((p) => p.id !== id), null, 2))
  }
  // Places from the person's films (Projects) that have a picture, as read-only members.
  filmPlaces() {
    const dir = path.join(this.dataDir, 'productions')
    if (!fs.existsSync(dir)) return []
    const out = []
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json'))) {
      const film = readJson(path.join(dir, f), null)
      for (const l of film?.locations || []) if (l.pictures?.[0] && fs.existsSync(l.pictures[0])) out.push({ id: `${film.id}:${l.id}`, name: l.name, description: l.description || '', picture: l.pictures[0], film: film.name })
    }
    return out
  }
  // Everyone and everywhere that can be mentioned: [{ handle, kind, id, name, picture, description, film? }]. description:
  // what a place is, or how a character looks, in words.
  members() {
    const seen = new Set()
    const out = []
    const push = (m) => {
      const key = m.handle.toLowerCase()
      if (!m.handle || seen.has(key)) return
      seen.add(key)
      out.push(m)
    }
    for (const c of this.characters()) push({ handle: handleOf(c.name, 'character'), kind: 'character', id: c.id, name: c.name, picture: this.facePicture(c), description: wordsFor(c) })
    for (const p of this.places()) push({ handle: handleOf(p.name, 'place'), kind: 'place', id: p.id, name: p.name, picture: p.picture, description: p.description })
    for (const p of this.filmPlaces()) push({ handle: handleOf(p.name, 'place'), kind: 'place', id: p.id, name: p.name, picture: p.picture, description: p.description, film: p.film })
    return out
  }
}

