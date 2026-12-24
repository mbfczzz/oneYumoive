// The main process's side of Settings → Incognito: clean exports (cleanexport.js), Shred Incognito and auto-delete
// (incogshred.js). index.js makes one with incognitoData(...) and calls setup() once the app is ready.
import fs from 'node:fs'
import path from 'node:path'
import { cleanCopy, cleanExportsOn, cleanerFor } from '../service/cleanexport'
import { AUTO_DELETE_DAYS, SHRED_WORD, autoDelete, autoDeleteNotice, clearSettingsKeys, shred, shredPlan } from '../service/incogshred'

const PICTURE_OR_MEDIA = /\.(png|jpe?g|webp|mp4|m4v|mov|mkv|webm|avi|mp3|m4a|aac|wav|flac|ogg|opus)$/i
const MARKER = 'incognito-shred.json'
const mb = (b) => (b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(1)} GB` : b >= 1024 ** 2 ? `${Math.round(b / 1024 ** 2)} MB` : `${Math.max(b ? 1 : 0, Math.round(b / 1024))} KB`)

export function incognitoData({ BASE, DATA, INCOGNITO, readSettings, handle, send, ffmpeg, videosDir, busy, restartNormal }) {
  const settings = () => readSettings(BASE)
  const cleanExport = cleanerFor({ settings, incognito: INCOGNITO, ffmpeg })
  let notice = null
  const tell = (text) => {
    if (!text) return
    notice = text
    send('incogdata:notice', text)
  }

  // Show in folder from Incognito (or everywhere, when asked): a clean copy is shown, the kept file stays as it is
  async function revealable(p) {
    if (!p || !PICTURE_OR_MEDIA.test(p) || !cleanExportsOn(settings(), INCOGNITO)) return p
    const dest = path.join(videosDir(), 'Clean copies', path.basename(p))
    if (path.resolve(dest).toLowerCase() === path.resolve(p).toLowerCase()) return p
    return cleanCopy(p, dest, { ffmpeg })
  }

  const plan = () => ({ ...shredPlan({ base: BASE }), lock: !!settings().incognitoPin, inIncognito: INCOGNITO, word: SHRED_WORD })

  // Everything Incognito: its folder and the lock settings
  function doShred() {
    const r = shred(plan())
    // the Incognito lock (incognitoguard.js): its PIN hash, wrong tries, Windows Hello choice and open marker
    clearSettingsKeys(BASE, 'incognitoLock', { incognito: false, incognitoTicket: null, incognitoPin: null, incognitoPinTries: null, incognitoHello: false, incognitoOpen: null })
    return r
  }

  function setup() {
    handle('incogdata:status', () => {
      const s = settings()
      return {
        incognito: INCOGNITO,
        settings: { incognitoCleanExports: s.incognitoCleanExports !== false, cleanExportsEverywhere: !!s.cleanExportsEverywhere, incognitoAutoDelete: s.incognitoAutoDelete || 0 },
        rendersDir: path.join(BASE, 'incognito', 'renders'),
        autoDeleteDays: AUTO_DELETE_DAYS
      }
    })
    handle('incogdata:notice', () => {
      const n = notice
      notice = null
      return n
    })
    handle('incogdata:shredPlan', () => plan())
    handle('incogdata:shred', async (word) => {
      if (String(word || '').trim() !== SHRED_WORD) throw new Error(`Type ${SHRED_WORD} to shred Incognito.`)
      const waits = busy()
      if (waits.length) throw new Error(`Shred when it's done: ${waits.join(' and ')}.`)
      const r = doShred()
      const said = `Shredded ${r.files} file${r.files === 1 ? '' : 's'} (${mb(r.bytes)}).`
      if (INCOGNITO) {
        // what this run still held is finished at the next start, in the normal space
        try {
          fs.writeFileSync(path.join(BASE, MARKER), JSON.stringify({ at: new Date().toISOString(), said }))
        } catch {}
        setTimeout(restartNormal, 300)
        return { ...r, said, restarting: true }
      }
      return { ...r, said }
    })

    // started after a Shred from inside Incognito: whatever was still held then goes now
    const marker = path.join(BASE, MARKER)
    if (!INCOGNITO && fs.existsSync(marker)) {
      let said = ''
      try {
        said = JSON.parse(fs.readFileSync(marker, 'utf8')).said || ''
      } catch {}
      let r = null
      try {
        r = doShred()
      } catch {}
      fs.rmSync(marker, { force: true })
      tell(`Incognito was shredded. ${said}${r?.failed ? ` ${r.failed} file${r.failed === 1 ? '' : 's'} couldn’t be removed.` : ''}`.trim())
    }
    // auto-delete at each start of Incognito
    const days = Number(settings().incognitoAutoDelete) || 0
    if (INCOGNITO && days) tell(autoDeleteNotice(autoDelete({ dataDir: DATA, days }), days))
  }

  return { setup, cleanExport, revealable }
}
