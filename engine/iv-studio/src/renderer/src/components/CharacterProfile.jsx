// A character's bible on its own page (bible.js): who they are and their look in words, their pictures with roles,
// and the shots they're in. Opened from a card on Characters.
import { useEffect, useState } from 'react'
import { useTyped } from '../agentFollow'
import { ask } from './Confirm'
import Help from './Help'
import { fileUrl } from './edit/model'
import { faceOf, ROLE_SHORT, ROLE_TEXT, ROLES, seedancePictures, wordsFor } from '../../../service/bible'

const TABS = [
  ['look', '外貌'],
  ['pictures', 'Pictures'],
  ['shots', 'Shots']
]

export default function CharacterProfile({ c, face, voices, newShot, openShot, remove, onBack, refresh, notify, startTab = 'look' }) {
  const [tab, setTab] = useState(startTab)
  const C = window.ivstudio.characters
  const first = c.name.split(/\s+/)[0]
  // text fields keep their own copy while typed and save when they lose focus
  const [draft, setDraft] = useState({})
  useEffect(() => setDraft({}), [c.id])
  // what the assistant has just written here arrives as if typed (agentFollow.js useTyped); the person's own typing
  // is the draft and is shown as it is
  const typed = { name: useTyped(c.name ?? '', 'field:name'), about: useTyped(c.about ?? '', 'field:about'), look: useTyped(c.look ?? '', 'field:look'), manner: useTyped(c.manner ?? '', 'field:manner') }
  const val = (k) => (k in draft ? draft[k] : k in typed ? typed[k] : c[k] ?? '')
  const type = (k) => (e) => setDraft((d) => ({ ...d, [k]: e.target.value }))
  async function save(patch) {
    try {
      await C.saveOne({ id: c.id, ...patch })
      await refresh()
      return true
    } catch (err) {
      notify(err.message)
      return false
    }
  }
  // A field's own copy is only for while it is being typed in. Once it is saved (or left as it was), the field shows
  // the character's text again: otherwise what the assistant writes there later would never show, and the next time
  // the field lost focus the old words would be saved over the assistant's.
  const drop = (k, only) => setDraft((d) => (k in d && (only === undefined || d[k] === only) ? (({ [k]: _gone, ...rest }) => rest)(d) : d))
  const commit = (k) => async () => {
    if (!(k in draft)) return
    const text = draft[k]
    if (text === (c[k] ?? '') || (k === 'name' && !String(text).trim())) return drop(k)
    // two people with one name are allowed (a twin, a second look), but not by accident
    if (k === 'name' && (await C.list().catch(() => [])).some((x) => x.id !== c.id && x.name.trim() === String(text).trim())) notify(`演员表里已经有一个“${String(text).trim()}”了，现在有两个同名的角色。`, 'info')
    // saved: unless more was typed meanwhile, the field is the character's again (a failed save keeps what was typed)
    if (await save({ [k]: text })) drop(k, text)
  }
  useEffect(() => {
    const esc = (e) => e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('.modal-backdrop') && onBack()
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [])
  const words = wordsFor({ ...c, ...draft })

  return (
    <div className="bible">
      <div className="bible-top">
        <button className="link-btn mono" onClick={onBack}>
          ← All characters
        </button>
        <Help page="character-profile" compact />
      </div>
      <header className="bible-head" data-thing={`character:${c.id}`}>
        <div className="bible-face">{face ? <img src={fileUrl(face)} alt="" /> : <span className="portrait-initial">{c.name.slice(0, 1)}</span>}</div>
        <div className="bible-head-body">
          <input className="bible-name" data-thing="field:name" value={val('name')} aria-label="Name" onChange={type('name')} onBlur={commit('name')} />
          <input className="bible-about" data-thing="field:about" value={val('about')} placeholder="Who they are, e.g. a jazz singer in her thirties" aria-label="Who they are" onChange={type('about')} onBlur={commit('about')} />
        </div>
        <div className="bible-head-actions">
          {newShot && (
            <button className="btn btn-primary" onClick={newShot}>
              {'用' + first + '拍镜头'}
            </button>
          )}
        </div>
      </header>

      <nav className="bible-tabs segmented" role="tablist" aria-label={`${c.name}'s bible`}>
        {TABS.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>
            {label}
            {id === 'pictures' && c.pictures.length > 0 && <span className="bible-count mono">{c.pictures.length}</span>}
          </button>
        ))}
      </nav>

      {tab === 'look' && (
        <section className="bible-panel bible-look">
          <label className="bible-field">
            <span className="mono label">Their look, in words</span>
            <textarea rows={4} data-thing="field:look" value={val('look')} placeholder="Face, hair, skin, build, marks. e.g. shoulder-length black hair, a small scar over the left eyebrow, slim build." onChange={type('look')} onBlur={commit('look')} />
            <span className="small dim">拍镜头时，这段话会和参考图一起发给模型。写陌生人一眼能看到的东西。</span>
          </label>
          <label className="bible-field">
            <span className="mono label">How they move and talk</span>
            <textarea rows={2} data-thing="field:manner" value={val('manner')} placeholder="e.g. quick, restless hands; speaks softly and smiles before she answers." onChange={type('manner')} onBlur={commit('manner')} />
          </label>
          <div className="bible-row">
            <label className="bible-field">
              <span className="mono label">Voice</span>
              <select data-thing="field:voice" value={c.voiceId || ''} onChange={(e) => save({ voiceId: e.target.value || null, voiceDeclined: !e.target.value })}>
                <option value="">No voice</option>
                {voices.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="bible-field">
              <span className="mono label">Their voice, in words</span>
              <input value={val('voiceNote')} placeholder="e.g. soft Bristol West Country voice" onChange={type('voiceNote')} onBlur={commit('voiceNote')} />
            </label>
          </div>
          <div className="bible-preview">
            <span className="mono label">Prompts get</span>
            <p className="small">{words || <span className="dim">Nothing yet: only the name. Add who they are and their look above.</span>}</p>
          </div>
        </section>
      )}

      {tab === 'pictures' && <Pictures c={c} save={save} refresh={refresh} notify={notify} />}

      {tab === 'shots' && <Shots c={c} openShot={openShot} />}

      <footer className="bible-foot">
        <button
          className="link-btn mono danger"
          onClick={async () =>
            (await ask({ title: `Delete “${c.name}”?`, message: `${c.name}'s bible and the pictures copied into IV Studio go. Shots already made with ${first} keep working.`, confirm: 'Delete', danger: true })) && remove()
          }
        >
          Delete character
        </button>
      </footer>
    </div>
  )
}

function Pictures({ c, save, refresh, notify }) {
  const C = window.ivstudio.characters
  const [busy, setBusy] = useState(false)
  const [over, setOver] = useState(false)
  async function add(files, role = null) {
    if (!files?.length) return
    setBusy(true)
    try {
      await C.addPictures({ id: c.id, files, role })
      await refresh()
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy(false)
    }
  }
  const setRole = (pid, role) => {
    const pictures = c.pictures.map((p) => (p.id === pid ? { ...p, role } : p))
    save({ pictures, picture: faceOf(pictures) })
  }
  async function drop(e) {
    e.preventDefault()
    setOver(false)
    const files = [...(e.dataTransfer?.files || [])].map((f) => window.ivstudio.media.pathFor(f)).filter((f) => /\.(png|jpe?g|webp|bmp)$/i.test(f || ''))
    if (!files.length) return notify('Drop pictures: PNG, JPEG or WebP.')
    add(files)
  }
  const seed = seedancePictures(c).map((p) => p.file)
  return (
    <section className="bible-panel">
      <p className="small dim bible-lede">
        {'放几张不同角度的照片，标明用途。拍镜头时，脸部、四分之三侧面和全身照会当作参考图。只用虚构人物，或本人同意的照片。'}
      </p>
      <div className={`bible-pics ${over ? 'over' : ''}`} onDragOver={(e) => (e.preventDefault(), setOver(true))} onDragLeave={() => setOver(false)} onDrop={drop}>
        {c.pictures.map((p) => (
          <figure key={p.id} className={`bible-pic ${p.file === c.picture ? 'is-face' : ''}`}>
            <img src={fileUrl(p.file)} alt={`${c.name}: ${ROLE_TEXT[p.role]}`} />
            <button
              className="bible-pic-x"
              aria-label="Remove this picture"
              onClick={async () => {
                if (!(await ask({ title: 'Remove this picture?', message: `It comes out of ${c.name}'s bible; its copy in IV Studio's data folder goes too.`, confirm: 'Remove', danger: true }))) return
                try {
                  await C.removePicture({ id: c.id, pictureId: p.id })
                  await refresh()
                } catch (err) {
                  notify(err.message)
                }
              }}
            >
              ✕
            </button>
            <figcaption>
              <select value={p.role} aria-label="What this picture shows" onChange={(e) => setRole(p.id, e.target.value)}>
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_SHORT[r]}
                  </option>
                ))}
              </select>
              <span className="bible-pic-tags mono">
                {p.file === c.picture && <span>Face picture</span>}
                {seed.includes(p.file) && <span>Seedance</span>}
              </span>
            </figcaption>
          </figure>
        ))}
        <button className="bible-pic bible-pic-add" disabled={busy} onClick={async () => add(await window.ivstudio.files.pick('picture'))}>
          <span className="portrait-plus">+</span>
          <span>{busy ? 'Adding…' : 'Add pictures'}</span>
          <span className="small dim">or drop them here</span>
        </button>
      </div>
    </section>
  )
}

function Shots({ c, openShot }) {
  const [shots, setShots] = useState(null)
  useEffect(() => {
    window.ivstudio.projects.list().then((list) => setShots(list.filter((p) => p.character === c.id)), () => setShots([]))
  }, [c.id])
  if (!shots) return <section className="bible-panel small dim">Looking…</section>
  return (
    <section className="bible-panel">
      {shots.length === 0 && <p className="small dim">No shots with {c.name.split(/\s+/)[0]} as the main character yet.</p>}
      <div className="bible-shots">
        {shots.map((p) => (
          <button key={p.id} className="bible-shot" onClick={() => openShot?.(p.id)}>
            <span className="bible-shot-cover">{p.cover ? /\.(mp4|webm|mov)(\?|$)/i.test(p.cover) ? <video src={p.cover} muted preload="metadata" /> : <img src={p.cover} alt="" /> : null}</span>
            <span className="bible-shot-name">{p.name}</span>
            <span className="mono small dim">
              {p.finals} finished · {p.jobCount} run{p.jobCount === 1 ? '' : 's'}
            </span>
          </button>
        ))}
      </div>
    </section>
  )
}
