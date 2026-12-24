// A turnaround sheet: five views of a character, turning around, from one picture of them. Each view is one picture the
// relay's picture model makes from that picture (images.js, one set of five), then a strip of all five is put together
// here. A sheet is saved when it starts, so it's still there if the page or IV Studio closes while it's being made.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import ffmpegStatic from 'ffmpeg-ffprobe-static'

export const VIEWS = [
  ['front', '正面', 'seen straight from the front, looking at the camera'],
  ['three-quarter', '四分之三侧', 'turned about 45 degrees to their left, so the camera sees a three-quarter view'],
  ['profile', '侧面', 'turned a full 90 degrees, so the camera sees a clean side profile'],
  ['back three-quarter', '斜后方', 'turned about 135 degrees, so the camera sees them from behind and to the side'],
  ['back', '背面', 'turned completely away, seen straight from behind']
]
export const viewPrompt = (how, note = '') => `A character turnaround view of the person in the reference picture: the same face, hair, build, outfit, shoes and accessories, ${how}. Full body from head to feet, standing upright and relaxed, centred, plain light grey studio background, soft even light, natural photographic detail.${note ? ` ${note}` : ''}`

const DONE = ['success', 'error', 'cancelled']

export class Turnarounds {
  constructor({ dataDir, studio, images }) {
    this.dir = path.join(dataDir, 'turnarounds')
    this.studio = studio
    this.images = images
  }
  file = (id) => path.join(this.dir, id, 'sheet.json')
  save(sheet) {
    fs.mkdirSync(path.dirname(this.file(sheet.id)), { recursive: true })
    fs.writeFileSync(this.file(sheet.id), JSON.stringify(sheet, null, 2))
    return sheet
  }
  read(id) {
    try {
      return JSON.parse(fs.readFileSync(this.file(id), 'utf8'))
    } catch {
      return null
    }
  }
  // every sheet, newest first (characterId: only that character's)
  async list(characterId = null) {
    if (!fs.existsSync(this.dir)) return []
    const sheets = fs.readdirSync(this.dir).map((id) => this.read(id)).filter((s) => s && (!characterId || s.characterId === characterId))
    return (await Promise.all(sheets.map((s) => this.settle(s)))).sort((a, b) => String(b.at).localeCompare(String(a.at)))
  }
  async remove(id) {
    if (!/^[\w-]+$/.test(id)) throw new Error('No such sheet.')
    const sheet = this.read(id)
    if (sheet?.setId) await this.images().delete(sheet.setId).catch(() => {})
    fs.rmSync(path.join(this.dir, id), { recursive: true, force: true })
    return true
  }
  // characterId (its face picture) or picture; note: anything to keep in mind; spend: agreed in the window
  async make({ characterId = null, picture = null, note = '', model = null, spend = null } = {}) {
    const st = this.studio()
    const ch = characterId ? st.characters().find((c) => c.id === characterId) : null
    if (characterId && !ch) throw new Error('No such character.')
    const ref = picture || (ch && st.facePicture(ch, st.resourcesDir))
    if (!ref || !fs.existsSync(ref)) throw new Error(ch ? `${ch.name} has no face picture yet. Add one first.` : 'Pick a picture of the character.')
    const extra = [ch?.look, note].map((s) => String(s || '').trim()).filter(Boolean).join('. ')
    const set = await this.images().create({ mode: 'reference', model, prompts: VIEWS.map(([, , how]) => viewPrompt(how, extra)), refs: [ref], aspect: '2:3', name: `转身图${ch ? ` ${ch.name}` : ''}`, tag: 'turnaround', spend })
    const sheet = this.save({ id: `ta${Date.now().toString(36)}`, characterId, name: ch?.name || path.basename(ref), ref, setId: set.id, status: 'running', views: [], strip: null, at: new Date().toISOString() })
    this.images().settled(set.id).then(() => this.settle(sheet)).catch(() => {})
    return sheet
  }
  // A sheet as it is now: once its set is done, the views are copied beside it and the strip is made, once.
  settle(sheet) {
    if (DONE.includes(sheet.status) || !sheet.setId) return sheet
    const busy = (this.settling ||= new Map())
    if (!busy.has(sheet.id)) busy.set(sheet.id, this.settleOnce(sheet).finally(() => busy.delete(sheet.id)))
    return busy.get(sheet.id)
  }
  async settleOnce(sheet) {
    const set = await this.images().get(sheet.setId).catch(() => null)
    if (!set) return this.save({ ...sheet, status: 'error', error: '这组图片已经被删除。' })
    if (!DONE.includes(set.status)) return { ...sheet, progress: set.progress }
    const views = (set.files || []).map((f) => {
      const no = Number(/_(\d+)\.png$/.exec(f)?.[1]) - 1
      const to = path.join(this.dir, sheet.id, `view_${no + 1}.png`)
      fs.copyFileSync(f, to)
      return { file: to, view: VIEWS[no]?.[0] || 'other', label: VIEWS[no]?.[1] || '' }
    })
    if (!views.length) return this.save({ ...sheet, status: set.status === 'cancelled' ? 'cancelled' : 'error', error: set.error || null })
    const strip = views.length > 1 ? path.join(this.dir, sheet.id, 'strip.png') : null
    if (strip) await this.join(views.map((v) => v.file), strip).catch(() => {})
    return this.save({ ...sheet, status: 'success', views, strip: strip && fs.existsSync(strip) ? strip : null, ...(set.note ? { note: set.note } : {}) })
  }
  join(files, out) {
    const vf = `${files.map((_, i) => `[${i}:v]scale=-2:1024[v${i}]`).join(';')};${files.map((_, i) => `[v${i}]`).join('')}hstack=inputs=${files.length}[o]`
    return new Promise((resolve, reject) => {
      const p = spawn(ffmpegStatic.ffmpegPath, ['-v', 'error', '-y', ...files.flatMap((f) => ['-i', f]), '-filter_complex', vf, '-map', '[o]', '-frames:v', '1', out], { windowsHide: true })
      p.on('error', reject)
      p.on('close', (code) => (code === 0 ? resolve() : reject(new Error('Couldn’t put the views together.'))))
    })
  }
}
