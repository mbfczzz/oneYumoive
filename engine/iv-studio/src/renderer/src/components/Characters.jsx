import { useEffect, useRef, useState } from 'react'
import { useItemName } from './ToolItem'
import { ask } from './Confirm'
import Stage from './Stage'
import QuickBar from './AudioQuick'
import { fileUrl } from './edit/model'
import CharacterProfile from './CharacterProfile'
import { openProviders } from './Providers'
import { Group, RunsDot } from './PageKit'
import { pointsWords } from '../../../service/videoedits'
import { seedancePictures } from '../../../service/bible'

const DONE = ['success', 'error', 'cancelled']

// Make a new character: [id, what you have, one line]
const WAYS = [
  ['nothing', '现成的演员', '加进来就能用'],
  ['words', 'An idea of them', 'Describe them, get a face'],
  ['photos', 'Photos', 'Their face from a few sides']
]

// Every character in one place: the ones you can use now, and the ways to make another. Each is a portrait card; its
// page (CharacterProfile.jsx) opens from it. A profile to open from another page is kept until this page is there to
// open it, and sent at once in case it already is.
let pendingOpen = null
export function openCharacterProfile(id, tab = 'look') {
  pendingOpen = { id, tab }
  window.dispatchEvent(new CustomEvent('iv:character-open', { detail: pendingOpen }))
}

export function CharacterList({ openShot, notify, characters, setCharacters, go, startShotWith }) {
  const [editing, setEditing] = useState(() => pendingOpen?.id || null)
  // the profile's first tab when it opens (a character made from photos opens on Pictures)
  const [editTab, setEditTab] = useState('look')
  const [ready, setReady] = useState([])
  const [progress, setProgress] = useState({})
  const [voices, setVoices] = useState([])
  // the new character's name, shared by the bar at the top, From a description and From photos
  const [name, setName] = useState('')
  // Make a new character: the way picked (none yet: the ready-made actors while there are some to add)
  const [start, setStart] = useState(null)
  const C = window.ivstudio.characters
  const loadReady = () => C.catalog().then(setReady, () => {})
  useEffect(() => {
    window.ivstudio.voices.list().then(setVoices, () => {})
    loadReady()
    return C.onProgress(({ id, progress: p }) => setProgress((x) => ({ ...x, [id]: p })))
  }, [])
  // the bar at the top: the name goes to the way below that describes them
  const describe = () => {
    setStart('words')
    document.getElementById('pk-group-make')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  const refresh = async () => setCharacters(await C.list())
  const openBible = (id, tab = 'look') => (setEditTab(tab), setEditing(id))
  useEffect(() => {
    const take = (d) => {
      if (!d) return
      pendingOpen = null
      openBible(d.id || null, d.tab || 'look')
    }
    take(pendingOpen)
    const on = (e) => take(e.detail)
    window.addEventListener('iv:character-open', on)
    return () => window.removeEventListener('iv:character-open', on)
  }, [])
  // a new character from photos: name it, pick the pictures, and its bible opens on Pictures
  async function fromPhotos(newName) {
    const files = await window.ivstudio.files.pick('picture')
    if (!files.length) return
    try {
      const made = await C.saveOne({ name: newName })
      await C.addPictures({ id: made.id, files })
      await refresh()
      setName('')
      openBible(made.id, 'pictures')
    } catch (err) {
      notify(err.message)
    }
  }
  // a character from a picked face: it's their face picture, and what was typed is their look in words
  async function fromFace({ name: newName, about, look, file }) {
    const made = await C.saveOne({ name: newName, about, look })
    await C.addPictures({ id: made.id, files: [file], role: 'face' })
    await refresh()
    setName('')
    openBible(made.id, 'pictures')
  }
  async function install(id) {
    setProgress((x) => ({ ...x, [id]: 0 }))
    try {
      await C.install(id)
      setCharacters(await C.list())
      window.ivstudio.voices.list().then(setVoices, () => {})
      notify(`${ready.find((r) => r.id === id)?.name} is ready: pick them in Create and write {char} in the prompt.`, 'info')
    } catch (err) {
      notify(err.message)
    } finally {
      setProgress((x) => ({ ...x, [id]: undefined }))
      loadReady()
    }
  }
  const offered = ready.filter((r) => !characters.some((c) => c.id === r.id))
  const face = (c) => c.picture || ready.find((r) => r.id === c.id)?.picture
  const voiceOf = (c) => voices.find((v) => v.id === c.voiceId)
  const open = characters.find((c) => c.id === editing)
  // the address and the tab's title follow the open page, like any other item
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('iv:item', { detail: { page: 'characters', id: editing } }))
  }, [editing])
  useEffect(() => () => void window.dispatchEvent(new CustomEvent('iv:item', { detail: { page: 'characters', id: null } })), [])
  useItemName('character', open?.id, open?.name)
  const wrong = editing && !open && characters.length > 0
  useEffect(() => {
    if (!wrong) return
    // a character made a moment ago is in the list after its refresh: only then is it really missing
    const t = setTimeout(() => (window.dispatchEvent(new CustomEvent('iv:item-gone', { detail: editing })), setEditing(null), notify('找不到这个角色，可能已经删除。')), 1200)
    return () => clearTimeout(t)
  }, [wrong])
  const way = start || (offered.length || !ready.length ? 'nothing' : 'words')

  return (
    <div className="characters">
      {!open && (
      <>
      <Stage compact effect="halo" art="characters" title="Characters" kicker="Your recurring actors">
        {/* the same name as From a description below: a new character to design */}
        <QuickBar label="A new character's name" placeholder="Name a new character, e.g. Maya Ortiz" value={name} onChange={setName} goLabel="Design them" disabled={!name.trim()} onGo={describe} />
      </Stage>
      <p className="small dim cast-lede">
        The same face and voice in every shot and every model. Pick one in Create and write <span className="mono">{'{char}'}</span> where they go.
      </p>

      <Group id="cast" title="Your cast" sub="Click one for their page." count={characters.length} className="pk-cast">
        <div className="pk-cast-grid">
          {characters.map((c) => {
            const v = voiceOf(c)
            const first = c.name.split(/\s+/)[0]
            const pics = seedancePictures(c).length
            const rows = [
              ['参考图', pics ? `${pics} 张` : '还没有', !pics],
              ['Voice', !v ? 'none yet' : v.name === c.name ? 'their own' : `${v.name} (borrowed)`, !v]
            ]
            return (
              <div key={c.id} className="pk-castcard" data-thing={`character:${c.id}`}>
                <button className="pk-castcard-open" onClick={() => openBible(c.id)} aria-label={`${c.name}: their page`}>
                  <span className="pk-castcard-face">
                    {face(c) ? <img src={fileUrl(face(c))} alt="" /> : <span className="portrait-initial">{c.name.slice(0, 1)}</span>}
                    <span className="pk-castcard-name">{c.name}</span>
                  </span>
                  <span className="pk-castcard-rows">
                    {rows.map(([k, val, warn]) => (
                      <span key={k} className="pk-castcard-row small">
                        <span>{k}</span>
                        <span className={warn ? 'pink' : 'dim'}>{val}</span>
                      </span>
                    ))}
                  </span>
                </button>
                {startShotWith && (
                  <button className="btn btn-primary pk-castcard-go" onClick={() => startShotWith(c.id)}>
                    {'用' + first + '拍镜头'}
                  </button>
                )}
              </div>
            )
          })}
          <button className="pk-castcard-add" onClick={() => document.getElementById('pk-group-make')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
            <span className="pk-castcard-plus" aria-hidden="true">
              +
            </span>
            <span className="pk-castcard-addname">New character</span>
            <span className="small dim">现成演员、文字描述或照片</span>
          </button>
        </div>
      </Group>

      <Group id="make" title="Make a new character" className="pk-make">
        <div className="pk-ways">
          <div className="pk-ways-list" role="tablist" aria-label="What you have" aria-orientation="vertical">
            {WAYS.map(([id, label, line]) => (
              <button
                key={id}
                role="tab"
                id={`pk-way-${id}`}
                aria-selected={way === id}
                aria-controls="pk-way-panel"
                tabIndex={way === id ? 0 : -1}
                className={`pk-way ${way === id ? 'on' : ''}`}
                onClick={() => setStart(id)}
                onKeyDown={(e) => {
                  const i = WAYS.findIndex(([w]) => w === id)
                  const to = { ArrowDown: i + 1, ArrowRight: i + 1, ArrowUp: i - 1, ArrowLeft: i - 1 }[e.key]
                  if (to == null) return
                  e.preventDefault()
                  const next = WAYS[(to + WAYS.length) % WAYS.length][0]
                  setStart(next)
                  document.getElementById(`pk-way-${next}`)?.focus()
                }}
              >
                <span className="pk-way-name">{label}</span>
                <span className="small">{line}</span>
              </button>
            ))}
          </div>
          <div className="pk-way-panel" id="pk-way-panel" role="tabpanel" aria-labelledby={`pk-way-${way}`}>
            {way === 'nothing' && (
              <>
                <h3>Ready-made actors</h3>
                <p>现成的虚构人物，带照片和声音，加进来就能用。</p>
                {ready.length === 0 && <p className="dim">None to show yet.</p>}
                <div className="pk-ready-list">
                  {ready.map((r) => {
                    const added = characters.some((c) => c.id === r.id)
                    return (
                      <div key={r.id} className={`pk-ready-card ${added ? 'added' : ''}`}>
                        <span className="pk-ready-face">{r.picture ? <img src={fileUrl(r.picture)} alt="" /> : <span className="portrait-initial">{r.name.slice(0, 1)}</span>}</span>
                        <span className="pk-ready-name">{r.name}</span>
                        {added ? (
                          <span className="small dim">In your cast</span>
                        ) : (
                          <button className="btn btn-primary" disabled={progress[r.id] != null} onClick={() => install(r.id)}>
                            加进来
                          </button>
                        )}
                      </div>
                    )
                  })}
                </div>
                <RunsDot runs="free" label="Free" />
              </>
            )}
            {way === 'words' && (
              <DescribeThem name={name} setName={setName} onFace={fromFace} notify={notify} go={go} />
            )}
            {way === 'photos' && (
              <>
                <h3>Use photos of them</h3>
                <p>同一张脸的几个角度效果最好，拍镜头时会当作参考图。只用虚构人物，或本人同意的照片。</p>
                <form
                  className="pk-make-form pk-make-photos"
                  onSubmit={(e) => {
                    e.preventDefault()
                    if (name.trim()) fromPhotos(name.trim())
                  }}
                >
                  <label>
                    <span className="small">Their name</span>
                    <input value={name} placeholder="June Park" onChange={(e) => setName(e.target.value)} />
                  </label>
                  <button className="btn btn-primary" type="submit" disabled={!name.trim()}>
                    Pick photos
                  </button>
                </form>
                <RunsDot runs="free" label="Free" />
              </>
            )}
          </div>
        </div>
      </Group>

      </>
      )}
      {open && (
        <CharacterProfile
          key={open.id}
          c={open}
          face={face(open)}
          voices={voices}
          newShot={startShotWith ? () => startShotWith(open.id) : null}
          openShot={openShot}
          refresh={refresh}
          notify={notify}
          startTab={editTab}
          remove={async () => {
            setEditing(null)
            setCharacters(await C.save(characters.filter((x) => x.id !== open.id)))
          }}
          onBack={() => setEditing(null)}
        />
      )}
    </div>
  )
}

// From a description: who they are and what their face looks like, four faces from an online picture model (paid
// through the relay, the price agreed first), and the one picked becomes the character's face picture.
function DescribeThem({ name, setName, onFace, notify, go }) {
  const I = window.ivstudio.images
  const [who, setWho] = useState('')
  const [face, setFace] = useState('')
  const [models, setModels] = useState(null)
  const [model, setModel] = useState('')
  const [set, setSet] = useState(null)
  const [busy, setBusy] = useState(false)
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    I.status().then(
      (st) => {
        const ready = (st.families || []).filter((f) => f.ready)
        if (!live.current) return
        setModels(ready)
        setModel(ready[0]?.id || '')
      },
      () => live.current && setModels([])
    )
    return () => (live.current = false)
  }, [])
  // the four faces, as they land
  const running = set && !DONE.includes(set.status)
  useEffect(() => {
    if (!running) return
    const t = setInterval(() => I.get(set.id).then((s) => live.current && setSet(s), () => {}), 2000)
    return () => clearInterval(t)
  }, [running, set?.id])
  const fam = models?.find((f) => f.id === model)
  const count = 4
  const cost = pointsWords(fam?.points == null ? null : fam.points * count)
  const about = who.trim()
  const look = face.trim()
  async function draw() {
    const yes = await ask({ kicker: '付费生成', title: `画 ${count} 张脸？`, message: `用${fam.label}画，费用走你的中转站，没画出来的不会自动重画。`, details: [[fam.label, cost]], confirm: `开始画 · ${cost}` })
    if (!yes) return
    setBusy(true)
    try {
      const prompt = [about, look, 'close-up portrait looking at the camera, soft natural window light, a plain wall behind, candid photo'].filter(Boolean).join(', ')
      setSet(await I.create({ mode: 'generate', family: fam.id, model: fam.models[0], prompt, aspect: '3:4', count, refs: [], name: `${name.trim()} 的脸`, spend: { approved: true, approvedUsd: 1e9 } }))
    } catch (err) {
      notify(err.message)
    } finally {
      if (live.current) setBusy(false)
    }
  }
  async function pick(file) {
    setBusy(true)
    try {
      await onFace({ name: name.trim(), about, look, file })
    } catch (err) {
      notify(err.message)
      if (live.current) setBusy(false)
    }
  }
  return (
    <>
      <h3>Describe them</h3>
      <p>写清楚年龄、脸型、发型和特征，先画 {count} 张脸，挑一张就成了角色。</p>
      <form
        className="pk-make-form pk-make-words"
        onSubmit={(e) => {
          e.preventDefault()
          if (fam && name.trim() && look && !busy && !running) draw()
        }}
      >
        <label>
          <span className="small">Their name</span>
          <input value={name} placeholder="Maya Ortiz" onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          <span className="small">Who they are</span>
          <input value={who} placeholder="a woman in her fifties" onChange={(e) => setWho(e.target.value)} />
        </label>
        <label>
          <span className="small">长相</span>
          <input value={face} placeholder="鹅蛋脸，浅雀斑，黑色齐肩发，细眉" onChange={(e) => setFace(e.target.value)} />
        </label>
        {models?.length > 1 && (
          <label>
            <span className="small">用哪个模型画</span>
            <select value={model} onChange={(e) => setModel(e.target.value)}>
              {models.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>
        )}
        {models && !models.length ? (
          <button className="btn btn-primary" type="button" onClick={() => openProviders(go, 'fal')}>
            先接上中转站
          </button>
        ) : (
          <button className="btn btn-primary" type="submit" disabled={!fam || !name.trim() || !look || busy || running}>
            {running ? '正在画…' : set?.files?.length ? `再画 ${count} 张 · ${cost}` : `画 ${count} 张脸 · ${cost}`}
          </button>
        )}
      </form>
      {set?.status === 'error' && <p className="small pink">{set.error}</p>}
      {set?.files?.length > 0 && (
        <>
          <p className="small dim">点一张，用它建角色。其余的留在素材库。</p>
          <div className="char-grid">
            {set.files.map((x) => (
              <button key={x} className="char-img" disabled={busy || !name.trim()} onClick={() => pick(x)}>
                <img src={fileUrl(x)} alt="" />
              </button>
            ))}
          </div>
        </>
      )}
      <RunsDot runs="paid" label="开始前先看价格" />
    </>
  )
}
