// Ready-made characters (resources/characters/catalog.json): a face picture and a voice shipped with IV Studio, added to
// the person's own characters when they ask for one.
import fs from 'node:fs'
import path from 'node:path'

export class CharacterCatalog {
  constructor({ studio, resourcesDir, voices = null }) {
    this.studio = studio
    this.voices = voices
    this.dir = path.join(resourcesDir, 'characters')
  }

  entries() {
    return JSON.parse(fs.readFileSync(path.join(this.dir, 'catalog.json'), 'utf8')).characters
  }

  // Each ready-made character with its picture's path, and whether it's among the person's characters.
  async list() {
    const mine = this.studio.characters()
    return this.entries().map((c) => ({ ...c, picture: path.join(this.dir, c.picture), available: true, installed: mine.some((p) => p.id === c.id) }))
  }

  async install(id) {
    const c = this.entries().find((x) => x.id === id)
    if (!c) throw new Error(`No ready-made character ${id}.`)
    const list = this.studio.characters()
    if (!list.some((p) => p.id === c.id)) this.studio.saveCharacters([...list, { id: c.id, name: c.name, about: c.who || '', look: c.look || '', voiceNote: c.voice?.description || '', picture: path.join(this.dir, c.picture), catalog: true }])
    await this.attachVoices()
    return this.list()
  }

  // A ready-made character that was added gets its bundled voice on the Voices page, once. One run at a time: two
  // pages listing voices together each made the same voice (seen with Replace's voice picker, 2026-11-21).
  attachVoices() {
    this.attaching ||= this.attachVoicesOnce().finally(() => (this.attaching = null))
    return this.attaching
  }
  async attachVoicesOnce() {
    if (!this.voices) return
    const have = this.voices.list()
    let list = this.studio.characters()
    let changed = false
    for (const c of this.entries()) {
      const p = list.find((x) => x.id === c.id)
      if (!c.voice || !p || p.voiceId || p.voiceDeclined) continue
      let v = have.find((x) => x.catalogId === c.id)
      if (!v) {
        v = await this.voices.create({ name: c.name, file: path.join(this.dir, c.voice.file), text: c.voice.text, description: c.voice.description, seed: c.voice.seed, kind: 'ready' }).catch(() => null)
        if (!v) continue
        v = this.voices.write({ ...v, catalogId: c.id })
      }
      list = list.map((x) => (x.id === c.id ? { ...x, voiceId: v.id } : x))
      changed = true
    }
    if (changed) this.studio.saveCharacters(list)
  }
}
