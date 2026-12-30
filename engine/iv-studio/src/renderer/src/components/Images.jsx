import { useAgentDone } from '../agentFollow'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useFaceUrls } from '../faces'
import { renderPopupOn, startRender } from '../renders'
import Stage from './Stage'
import ModelPicker from './ModelPicker'
import { modelCover } from '../modelCovers'
import { askPictures } from '../relayRun'
import { pointsWords } from '../../../service/videoedits'
import { InOut, usePages } from './PageKit'
import StartTiles from './StartTiles'
import { fileUrl } from './edit/model'
import { ask } from './Confirm'
import { AspectTiles, DropIcon, StepHead } from './CreateKit'
import TemplateBar from './Templates'
import { ImageWriter } from './PromptWriter'
import { RefCard } from './RefCard'
import { hasCard } from '../../../service/refcards'
import { QUICK_ROLES, maxRefsFor, picturePoints, saysSomething, takesRefs } from '../../../service/imagerefs'
import { deleteMany, SelectBar, SelectButton, selectProps, Tick, useMultiSelect } from './MultiSelect'

const I = () => window.ivstudio.images
// a mode's name in a template's summary ('edit' and 'reference' both live on the Edit / Reference card)
const MODE_LABEL = { generate: '文字生成', edit: '修改图片', reference: '参考图片' }
// Edit / Reference: the two ways to use the pictures (imagerefs.js)
const REF_WAYS = [
  ['edit', '修改第一张图', '改第一张，其他图片用来带入内容。画幅跟第一张一样。'],
  ['reference', 'Make a new picture from these', 'Every picture is a reference: a person, an object, a place or a look. You pick the shape.']
]
const ASPECTS = ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '21:9']
// What you start with, each a picture tile (StartTiles.jsx).
const PIC_START = [
  {
    label: 'Make a new picture',
    tiles: [
      { id: 'generate', name: 'From words', art: 'pic-words', line: 'Describe it, and a picture model makes it.' },
      { id: 'reference', name: 'From your pictures', art: 'pic-refs', line: 'Bring a person, an object, a place or a look into a brand new picture.' }
    ]
  },
  {
    label: 'Change a picture you have',
    tiles: [
      { id: 'edit', name: 'Say what to change', art: 'pic-edit', line: 'Describe the change to the whole picture. Nothing to paint.' }
    ]
  }
]
// what one picture costs with a model, on its card; refs: how many pictures go along
const familyCost = (f, refs) => ['paid', pointsWords(picturePoints(f, { refs }))]
const DONE = ['success', 'error', 'cancelled']
// where 1.2 and earlier kept the form: in the window, shared by the normal app and Incognito. It's now Create's memory
// (createmem.js, per data folder; Incognito's isn't written down). The old copy may hold an Incognito prompt, so it's
// thrown away, never carried over.
const OLD_FORM_KEY = 'iv.imageForm'
const fresh = () => ({ mode: 'generate', family: null, model: null, prompt: '', aspect: '1:1', count: 1, refs: [], cards: {}, character: '' })
const FRESH = JSON.stringify(fresh())
// a saved form keeps only what the form still has
const keepOf = (saved) => {
  const base = fresh()
  const out = { ...base, ...Object.fromEntries(Object.keys(base).filter((k) => k in saved).map((k) => [k, saved[k]])) }
  return MODE_LABEL[out.mode] ? out : { ...out, mode: 'generate' }
}
async function rememberedForm() {
  try {
    localStorage.removeItem(OLD_FORM_KEY)
  } catch {}
  const m = await window.ivstudio.createMemory.get('image').catch(() => null)
  return m?.last?.form || null
}


// Who's in the picture: one of the characters. Their face picture goes along as a reference, else their look in words
// (service/images.js does the same when the set is made).
function CharacterPick({ form, set, fam, characters }) {
  const face1 = useFaceUrls()
  const c = characters.find((x) => x.id === form.character) || null
  return (<div className="create-field image-character">
      <span className="create-label mono">Character</span>
      <select value={c ? c.id : ''} onChange={(e) => set({ character: e.target.value })} aria-label="Character in the picture">
        <option value="">No one</option>
        {characters.map((x) => (<option key={x.id} value={x.id} data-img={face1(x)}>
            {x.name}
          </option>))}
      </select>
      {c && fam && <p className="small dim image-character-note">{c.picture && fam.edit ? `会照着${c.name}的形象图画。` : `${fam.label} 只会读到${c.name}的外貌描述。想更像本人，${c.picture ? '换一个能改图的模型。' : `先给${c.name}配一张形象图。`}`}</p>}
    </div>)
}

// Create -> Image: Generate and Edit with the online picture models, and a gallery.
export default function Images({ kindSwitch, notify, go, pictureToShot, incomingPicture = null, clearIncomingPicture = () => {}, incomingAgain = null, clearIncomingAgain = () => {} }) {
  const [status, setStatus] = useState(null)
  const [form, setForm] = useState(fresh)
  const [memReady, setMemReady] = useState(false)
  const [sets, setSets] = useState([])
  const [busy, setBusy] = useState(false)
  const [viewing, setViewing] = useState(null) // { set, i }
  const [characters, setCharacters] = useState([])
  useEffect(() => {
    window.ivstudio.characters.list().then(setCharacters, () => {})
  }, [])
  const set = (patch) => setForm((f) => ({ ...f, ...patch }))
  // Templates and New (Templates.jsx; saved in the data folder). New keeps the model picked; the rest starts over.
  const imageSetup = (f) => JSON.stringify({ ...f, family: null, model: null })
  const pickTemplate = (f, { prompt, media }) => {
    const t = { ...f }
    if (!prompt) delete t.prompt
    if (!media) delete t.refs
    return t
  }
  async function applyTemplate(t) {
    const refs = t.form.refs ? (await Promise.all(t.form.refs.map((r) => window.ivstudio.media.probe(r).then(() => r, () => null)))).filter(Boolean) : undefined
    setForm((f) => ({ ...f, ...t.form, ...(refs ? { refs } : t.form.mode !== f.mode ? { refs: [] } : {}) }))
  }
  const templateSummary = (f) => [families.find((x) => x.id === f.family)?.label, MODE_LABEL[f.mode], f.aspect].filter(Boolean).join(' · ')
  // an iv:go with a mode (App.jsx) can open Image on Generate or Edit
  useEffect(() => {
    const go = (e) => e.detail?.create === 'image' && e.detail.mode && set({ mode: e.detail.mode })
    window.addEventListener('iv:learn', go)
    return () => window.removeEventListener('iv:learn', go)
  }, [])

  const loadStatus = () => I().status().then(setStatus, (err) => setStatus({ error: err.message, families: [] }))
  useAgentDone(() => I().list().then(setSets, () => {}))
  useEffect(() => {
    loadStatus()
    I().list().then(setSets, () => {})
  }, [])
  // the form as it was last left, from Create's memory (this mode's own); then every change is kept there
  useEffect(() => {
    let live = true
    rememberedForm()
      .then((saved) => live && saved && setForm((f) => (JSON.stringify(f) === FRESH ? { ...keepOf(saved), refs: [] } : f)))
      .finally(() => live && setMemReady(true))
    return () => (live = false)
  }, [])
  useEffect(() => {
    if (!memReady) return
    const t = setTimeout(() => window.ivstudio.createMemory.saveLast('image', { ...form, refs: [], cards: {} }).catch(() => {}), 600)
    return () => clearTimeout(t)
  }, [form, memReady])
  // while a set is being made, keep it up to date
  const running = sets.some((s) => !DONE.includes(s.status))
  useEffect(() => {
    if (!running) return
    const t = setInterval(() => I().list().then(setSets, () => {}), 2000)
    return () => clearInterval(t)
  }, [running])

  const families = status?.families || []
  const fits = (f) => (form.mode === 'edit' ? f.edit : form.mode === 'reference' ? f.reference : true)
  const usable = families.filter((f) => f.ready && fits(f))
  const fam = families.find((f) => f.id === form.family && f.ready) || null
  // a picture can cost more with references; someone from the cast brings their face picture along (images.js create)
  const refsNow = takesRefs(form.mode) ? form.refs.length : fam?.edit && characters.find((x) => x.id === form.character)?.picture ? 1 : 0
  const falWords = pointsWords(picturePoints(fam, { refs: refsNow }) * Math.max(1, form.count))
  // where it's paid from, in the summary lines
  const payWords = '模型服务'
  // Again (the viewer) and the Library's Use these settings / Re-roll: the form as a set was made.
  const againFrom = (v) => {
    if (v.mode === 'tool' || v.mode === 'frame') set({ mode: 'edit', refs: v.files || [] })
    // Edit and Reference sets bring their pictures back with their cards (who or what each is, its role)
    else set({ mode: v.mode, family: v.family, model: v.model, prompt: v.prompt, aspect: v.aspect || '1:1', count: v.count, character: v.character || '', refs: v.refs || [], cards: Object.fromEntries((v.refs || []).map((r, i) => [r, v.cards?.[i]]).filter(([, c]) => c)) })
  }
  useEffect(() => {
    if (!incomingAgain || !status || !memReady) return
    clearIncomingAgain()
    againFrom(incomingAgain.set)
    notify('Everything as it was made. Make it when you’re ready.', 'info')
  }, [incomingAgain, status, memReady])
  // a picture handed over to change (a finished version's last frame): Edit, with it as the picture to edit
  useEffect(() => {
    if (!incomingPicture || !status || !memReady) return
    clearIncomingPicture()
    I().list().then(setSets, () => {})
    editThis(incomingPicture)
    if (families.some((x) => x.ready && x.edit)) notify('The last frame is ready to edit. Say what to change, then make it.', 'info')
  }, [incomingPicture, status, memReady])
  // keep a family and checkpoint that fit the mode
  useEffect(() => {
    if (!status || !memReady) return
    let f = fam && fits(fam) ? fam : usable[0]
    if (!f) return
    const model = f.models.includes(form.model) ? form.model : f.models[0]
    if (f.id !== form.family || model !== form.model) set({ family: f.id, model })
  }, [status, memReady, form.mode, form.family])

  // Who's who on each picture to edit (RefCard, refguess.js), as on Create: looked at once when added, without
  // starting the local writer; "Fill this in from the picture" can start it.
  const [guessing, setGuessing] = useState({})
  const guessed = useRef(new Set())
  async function guessCard(r, boot = false) {
    guessed.current.add(r)
    setGuessing((g) => ({ ...g, [r]: true }))
    try {
      const card = await window.ivstudio.prompts.refcard({ kind: 'picture', file: r, boot, tool: 'images' })
      if (card) setForm((f) => (boot || !f.cards?.[r] || f.cards[r].auto ? { ...f, cards: { ...(f.cards || {}), [r]: { ...card, does: f.cards?.[r]?.does || '' } } } : f))
else if (boot) notify('The writer couldn’t look at this one. Type who or what it is instead.', 'info')
    } catch (err) {
      if (boot) notify(err.message)
    } finally {
      setGuessing((g) => ({ ...g, [r]: false }))
    }
  }
  useEffect(() => {
    if (!takesRefs(form.mode)) return
    for (const r of form.refs) if (!form.cards?.[r] && !guessed.current.has(r)) guessCard(r)
  }, [form.mode, form.refs])
  async function addRefs(paths) {
    const max = maxRefsFor(fam, form.mode)
    const next = [...form.refs, ...paths].slice(0, max)
    if (form.refs.length + paths.length > max) notify(`${fam?.label || '这个模型'}最多用 ${max} 张图片，多出来的没有加进来。`, 'info')
    set({ refs: next })
  }
  function drop(e) {
    e.preventDefault()
    const files = [...(e.dataTransfer?.files || [])].map((f) => window.ivstudio.media.pathFor(f)).filter((p) => /\.(png|jpe?g|webp|bmp)$/i.test(p || ''))
    if (files.length) addRefs(files)
  }

  // a set brought into view and lit for a moment: a new one being made, or one opened from the render hub's reveal
  const [lit, setLit] = useState(null)
  function showSet(id) {
    setLit(id)
    setTimeout(() => document.getElementById(`image-set-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60)
    setTimeout(() => setLit((x) => (x === id ? null : x)), 2600)
  }
  useEffect(() => {
    const show = (e) => {
      const id = e.detail?.id
      if (!id) return
      I()
        .get(id)
        .then((s) => {
          setSets((all) => (all.some((x) => x.id === id) ? all.map((x) => (x.id === id ? s : x)) : [s, ...all]))
          showSet(id)
          if (s?.files?.length) setViewing({ set: s, i: 0 })
        })
        .catch(() => {})
    }
    window.addEventListener('iv:image-show', show)
    return () => window.removeEventListener('iv:image-show', show)
  }, [])

  async function make() {
    const spend = await askPictures({ title: `生成 ${form.count} 张图片？`, model: fam, n: form.count, refs: refsNow })
    if (!spend) return
    setBusy(true)
    try {
      // each picture's card goes with it, in order (kept on the set for Use these settings and Re-roll)
      const rec = await I().create({ ...form, cards: form.refs.map((r) => form.cards?.[r] || null), spend })
      setSets((all) => [rec, ...all])
      // the render pop-up and the ready drop (RenderHub.jsx); and the new set, in view and lit, where it's being made
      startRender({ kind: 'image', set: rec, name: rec.name })
      if (!renderPopupOn()) notify('Making your pictures. They appear under Your pictures; you can keep working.', 'info')
      showSet(rec.id)
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy(false)
    }
  }
  function editThis(file) {
    const f = fam?.edit ? fam : families.find((x) => x.ready && x.edit)
    if (!f) return notify('None of your image models can edit pictures yet.')
    set({ mode: 'edit', family: f.id, model: f.models.includes(form.model) ? form.model : f.models[0], refs: [file], prompt: '' })
    setViewing(null)
    document.querySelector('.images-page')?.scrollIntoView({ behavior: 'smooth' })
  }
  // the viewer's Use as a reference: Reference, with this picture added to the ones already there
  function referThis(file) {
    const f = fam?.reference ? fam : families.find((x) => x.ready && x.reference)
    if (!f) return notify('None of your image models can make a picture from references yet.')
    const keep = form.mode === 'reference' && f.id === form.family ? form.refs.filter((r) => r !== file) : []
    const max = maxRefsFor(f, 'reference')
    if (keep.length >= max) notify(`${f.label} takes up to ${max} pictures, so the first one made room.`, 'info')
    set({ mode: 'reference', family: f.id, model: f.models.includes(form.model) ? form.model : f.models[0], refs: [...keep, file].slice(-max) })
    setViewing(null)
    document.querySelector('.images-page')?.scrollIntoView({ behavior: 'smooth' })
  }
  // Edit picture 1 or Make a new picture from these: the pictures stay, cut to what the model takes that way
  function refWay(mode) {
    if (mode === form.mode) return
    const f = fam && (mode === 'edit' ? fam.edit : fam.reference) ? fam : families.find((x) => x.ready && (mode === 'edit' ? x.edit : x.reference))
    const max = maxRefsFor(f, mode)
    if (f && form.refs.length > max) notify(`${f.label} 这样做最多用 ${max} 张图片，最后 ${form.refs.length - max} 张先拿下来了。`, 'info')
    set({ mode, refs: f ? form.refs.slice(0, max) : form.refs })
  }
  async function remove(s) {
    if (!(await ask({ title: 'Delete these pictures?', message: `“${s.name}” and its ${s.files?.length || 0} picture${s.files?.length === 1 ? '' : 's'} leave IV Studio.`, confirm: 'Delete', danger: true }))) return
    try {
      await I().delete(s.id)
      setSets((all) => all.filter((x) => x.id !== s.id))
      setViewing(null)
    } catch (err) {
      notify(err.message)
    }
  }
  // Select, then Delete on Your pictures (MultiSelect.jsx): sets still being made are left out
  const ms = useMultiSelect(useMemo(() => sets.map((s) => `image:${s.id}`), [sets]))
  const [deleting, setDeleting] = useState(false)
  const [setsShown, moreSets] = usePages(sets, 24, '', 'sets')
  async function deletePicked() {
    await deleteMany(ms.keys(), { notify, onStart: () => setDeleting(true), after: () => (ms.stop(), I().list().then(setSets, () => {})) })
    setDeleting(false)
  }

  const editMode = form.mode === 'edit'
  // Reference: every picture is a reference, and the new picture takes the shape picked (imagerefs.js)
  const refMode = form.mode === 'reference'
  const withRefs = editMode || refMode
  const maxRefs = maxRefsFor(fam, form.mode)
  const blocked = !fam || !form.model || (withRefs && !form.refs.length)
  const n = withRefs ? { model: 1, refs: 2, prompt: 3, shape: 4 } : { model: 1, prompt: 2, shape: 3 }
  const makeLabel = (busy ? '正在开始…' : editMode ? `修改${form.count > 1 ? ` · ${form.count} 个版本` : ''}` : `生成 ${form.count} 张图片`) + (busy ? '' : ` · ${falWords}`)
  const setCard = (r, card) => setForm((f) => ({ ...f, cards: { ...(f.cards || {}), [r]: card } }))
  const canMake = !(busy || blocked || !form.prompt.trim())
  // why the button is off, beside it
  const lacks = !fam || !form.model ? '' : withRefs && !form.refs.length ? (editMode ? '先放一张要改的图片。' : '先放一张参考图片。') : !form.prompt.trim() ? (editMode ? '先写要改什么。' : '先写画什么。') : ''
  // the start tiles: a new picture, a picture to change
  const modeStep = (<div className="pk-create-start">
      <StartTiles
        title="What do you want to do?"
        groups={PIC_START}
        value={form.mode}
        onChange={(id) => (id === 'generate' ? set({ mode: id }) : refWay(id))}
      />
    </div>)
  // the picker's rows: each says what it does and what one picture costs, with its cover photo (modelCovers.js)
  const pickFamily = (id) => {
    const f = families.find((x) => x.id === id)
    set({ family: f.id, model: f.models[0] })
  }
  const pickerModels = families.map((f) => {
    const off = (editMode && (f.ready ? !f.edit : !f.canEdit)) || (refMode && (f.ready ? !f.reference : !f.canReference))
    const [runs, cost] = familyCost(f, refsNow)
    const edits = f.ready ? f.edit : f.canEdit
    const refs = f.ready ? f.reference : f.canReference
    return {
      id: f.id,
      name: f.label,
      tag: edits ? 'Edits too' : '',
      line: edits ? 'Makes and edits pictures' : 'Makes pictures',
      good: f.note,
      group: 'online',
      runs,
      cost,
      sample: modelCover(f.id),
      facts: [
        ['Edits', edits ? `可以${f.maxRefs > 1 ? `，最多 ${f.maxRefs} 张` : ''}` : '不可以'],
        ['References', refs ? (f.referenceMax > 1 ? `Up to ${f.referenceMax} pictures` : 'Yes') : 'No']
      ],
      why: off ? (editMode ? f.editNote || 'Can’t edit a picture' : f.referenceNote || 'Takes no references').replace(/\.$/, '') : null,
      unset: !f.ready,
      setup: () => familySetup(f)
    }
  })
  // what a model that isn't there yet needs, in the picker's preview
  const familySetup = (f) => <p className="notice small">还没有开通 {f.label}。上架以后，到设置里点“保存并刷新模型”。</p>
  return (<div className="images-page create-v2">
      <Stage compact effect="sparks" art="create" title="新建图片" kicker="写一句话画一张，也能照着现成的图改" help="image" />
      <div className="pk-create-top">
      {kindSwitch}

      <TemplateBar
        kind="image"
        form={form}
        pick={pickTemplate}
        apply={applyTemplate}
        onNew={() => setForm((f) => ({ ...fresh(), family: f.family, model: f.model }))}
        fresh={imageSetup(form) === imageSetup(fresh())}
        summary={templateSummary}
        hasPrompt={!!form.prompt.trim()}
        hasMedia={form.refs.length > 0}
        mediaWord="the pictures to edit"
        notify={notify}
      />
      </div>
      {status?.error && <p className="notice">{status.error}</p>}

      {modeStep}
      <div className="create-layout">
        <div className="create-steps">

          <section className="create-step">
            <StepHead n={n.model} title="The model" sub="选一个来画的模型。" />
            <ModelPicker title="Pick a picture model" starting={editMode ? 'a picture to change' : refMode ? 'your references' : 'words'} models={pickerModels} value={form.family} onPick={pickFamily} loading={!status} />
            {fam && (<>
                <p className="small dim image-family-note">
                  {fam.note}
                </p>
              </>)}
            {characters.length > 0 && <CharacterPick form={form} set={set} fam={fam} characters={characters} />}
          </section>

          {withRefs && (<section className="create-step">
              <StepHead
                n={n.refs}
                title={refMode ? 'Your references' : 'The picture to edit'}
                sub={refMode ? `${fam ? `${fam.label} takes up to ${maxRefs} picture${maxRefs === 1 ? '' : 's'}. ` : ''}Say what each one is: a person, an object, a place or a style.` : (fam?.maxRefs || 0) > 1 ? 'Add more pictures to bring things in from them, e.g. “put the jacket from picture 2 on her”.' : 'The picture to change.'}
              />
              <p className="small dim image-ref-way-hint">{REF_WAYS.find(([id]) => id === form.mode)?.[2]}</p>
              <div className="image-refs create-drop" onDragOver={(e) => e.preventDefault()} onDrop={drop}>
                {form.refs.map((r, i) => (<RefCard
                    key={r + i}
                    item={{ kind: 'picture', path: r, card: form.cards?.[r] }}
                    tag={form.refs.length > 1 ? `Picture ${i + 1}` : refMode ? 'The reference' : 'The picture'}
                    onCard={(card) => setCard(r, card)}
                    guessing={!!guessing[r]}
                    onGuess={() => guessCard(r, true)}
                    onRemove={() => set({ refs: form.refs.filter((_, j) => j !== i) })}
                    extra={
                      refMode && (<span className="ref-quick-roles" role="radiogroup" aria-label={`What picture ${i + 1} is`}>
                          {QUICK_ROLES.map((q) => (<button key={q.id} role="radio" aria-checked={form.cards?.[r]?.role === q.id} className={`chip ${form.cards?.[r]?.role === q.id ? 'on' : ''}`} onClick={() => setCard(r, { name: '', does: '', ...(form.cards?.[r] || {}), role: q.id, auto: false })}>
                              {q.label}
                            </button>))}
                        </span>)
                    }
                  />))}
                {form.refs.length < maxRefs && (<button className="image-ref add" onClick={async () => addRefs(await window.ivstudio.files.pick('picture'))}>
                    <DropIcon />
                    <span>+ Picture</span>
                    <span className="small dim">or drop one here</span>
                  </button>)}
              </div>
            </section>)}

          <section className="create-step">
            <StepHead n={n.prompt} title={editMode ? 'What to change' : refMode ? 'What the new picture shows' : 'What it shows'} sub={editMode ? 'Say what to change, and what to keep.' : refMode ? 'Bring each picture in by name, e.g. “the woman from picture 1 in the room from picture 3”. Or let Write it for me use your cards.' : 'Subject, place, light and style.'} />
            {fam && (<ImageWriter
                family={fam.id}
                familyLabel={fam.label}
                model={form.model}
                mode={form.mode}
                aspect={form.aspect}
                refs={withRefs ? form.refs : []}
                cards={withRefs ? form.refs.map((r) => ((refMode ? saysSomething : hasCard)(form.cards?.[r]) ? form.cards[r] : null)) : []}
                current={form.prompt}
                notify={notify}
                go={go}
                onWritten={(out) => set({ prompt: out.prompt })}
              />)}
            <textarea className="prompt image-prompt" value={form.prompt} placeholder={editMode ? 'Make it night, keep her face and pose.' : refMode ? 'The woman from picture 1 wearing the jacket from picture 2, in the room from picture 3, in the look of picture 4.' : 'An old farmer kneeling in a golden field at sunset, a 3D animated film still.'} onChange={(e) => set({ prompt: e.target.value })} aria-label={editMode ? 'What to change' : refMode ? 'What the new picture shows' : 'Prompt'} />
            {fam?.tips && (<details className="image-tips small">
                <summary className="mono">How to write for {fam.label}</summary>
                <p className="dim">{fam.tips}</p>
              </details>)}
          </section>

          <section className="create-step">
            <StepHead n={n.shape} title={'Shape and how many'} sub={editMode ? 'An edit keeps the picture’s own shape.' : (!fam ? 'The shape and how many to make.' : refMode ? `The new picture’s shape and how many. ${fam.label} picks the size.` : `The shape and how many to make. ${fam.label} picks the size.`)} />
            {!editMode && <AspectTiles aspects={ASPECTS} value={form.aspect} onChange={(aspect) => set({ aspect })} />}
            <div className="create-grid">
              <div className="create-field">
                <span className="create-label mono">How many</span>
                <div className="segmented">
                  {[1, 2, 3, 4].map((k) => (<button key={k} className={form.count === k ? 'on' : ''} onClick={() => set({ count: k })}>
                      {k}
                    </button>))}
                </div>
              </div>
            </div>
          </section>
        </div>

        {/* Your picture: its shape, what will be made, and the button. Pinned while the steps scroll. */}
        <aside className="shot-card" aria-label="Your picture">
          <div className="shot-card-head mono">
            <span>Your picture</span>
            <span className="dim">{editMode ? '修改图片' : refMode ? '参考图片' : '文字生成'}</span>
          </div>
          <InOut input={editMode ? '你的图片和文字' : refMode ? '你的图片和文字' : '你的文字'} output={`${form.count} 张图片${editMode ? '' : `，${form.aspect}`}`} />
          {fam && (<p className="small pk-shot-runs">
              <i className={`wf-dot wf-dot-${familyCost(fam)[0]}`} aria-hidden="true" /> {fam.label} · 先显示价格
            </p>)}
          <PictureFrame aspect={editMode ? null : form.aspect} picture={editMode ? form.refs[0] : null} count={form.count} refs={refMode ? form.refs : []} />
          <dl className="shot-facts">
            <div>
              <dt>Model</dt>
              <dd>{fam ? (`${fam.label} · ${payWords}`) : status ? 'None ready' : 'Checking…'}</dd>
            </div>
            {withRefs && (<div>
                <dt>{refMode ? 'References' : 'Pictures'}</dt>
                <dd>{form.refs.length ? `${form.refs.length} 张` : <span className="pink">none yet</span>}</dd>
              </div>)}
            <div>
              <dt>Size</dt>
              <dd>{(editMode ? 'its own shape' : form.aspect)}</dd>
            </div>
            <div>
              <dt>Makes</dt>
              <dd>
                {`${form.count} 张 · ${falWords}`}
              </dd>
            </div>
          </dl>
          {lacks && <p className="small dim shot-card-lacks">{lacks}</p>}
          <button className="btn btn-primary shot-card-go" disabled={!canMake} onClick={make}>
            {makeLabel}
          </button>
        </aside>
      </div>

      {sets.length > 0 && (<section className={`audio-section image-gallery ${ms.on ? 'ms-picking' : ''}`}>
          <div className="audio-section-head">
            <h2>
              Your pictures <span className="count">{sets.length}</span>
            </h2>
            <SelectButton ms={ms} />
          </div>
          <div className="image-sets">
            {setsShown.map((s) => (<div key={s.id} id={`image-set-${s.id}`} data-thing={`image:${s.id}`} className={`image-set ${lit === s.id ? 'lit' : ''} ${ms.has(`image:${s.id}`) ? 'ms-on' : ''}`}>
                <div className="image-set-head">
                  {ms.on && (<button className="ms-row-tick" {...selectProps(ms, `image:${s.id}`, s.name)}>
                      <Tick ms={ms} on={ms.has(`image:${s.id}`)} />
                    </button>)}
                  <span className="image-set-name" title={s.prompt}>
                    {s.name}
                  </span>
                  <span className="mono small dim">
                    {s.mode === 'frame' ? 'Last frame of a video' : `${s.familyLabel} · ${s.mode === 'edit' ? '修改图片' : s.mode === 'reference' ? '参考图片' : '文字生成'}${s.cost?.usd != null ? ` · ${s.cost.about ? 'about ' : ''}$${s.cost.usd.toFixed(2)}` : ''}`}
                  </span>
                  {!ms.on && (<button className="link-btn small" onClick={() => remove(s)}>
                      Delete
                    </button>)}
                </div>
                {s.status === 'success' || (s.status === 'running' && s.files?.length > 0) ? (<>
                    <div className="image-thumbs">
                      {s.files.map((f, i) => (<button key={f} className="image-thumb" onClick={(e) => (ms.on ? ms.click(`image:${s.id}`, e) : setViewing({ set: s, i }))} tabIndex={ms.on ? -1 : undefined}>
                          <img src={fileUrl(f)} alt={`${s.name}，第 ${i + 1} 张`} loading="lazy" />
                        </button>))}
                    </div>
                    {s.status === 'running' && <div className="char-pending mono small dim">{`还在画剩下的，已完成 ${s.files.length} / ${s.count}`}</div>}
                    {s.note && <div className="mono small dim">{s.note}</div>}
                  </>) : (<div className="char-pending mono small dim">
                    {s.status === 'error' ? s.error : (s.status === 'running' && s.engine === 'fal' ? `fal.ai is making ${s.count > 1 ? `them · ${s.progress?.value || 0} of ${s.count} done` : 'it'}…` : (s.status === 'running' ? `Making it${s.progress?.max ? ` · ${Math.round((100 * s.progress.value) / s.progress.max)}%` : '…'}` : s.status === 'cancelled' ? 'Stopped' : `Queued${s.queuePosition ? ` · ${s.queuePosition}` : ''}`))}
                  </div>)}
              </div>))}
          </div>
          {moreSets}
          <SelectBar ms={ms} matching={sets.length} onDelete={deletePicked} busy={deleting} />
        </section>)}

      {/* Narrow windows: what will be made, and the button, as a bar at the bottom of the window. */}
      <section className="go-dock create-dock">
        <div className="go-info">
          <span className="mono">{fam ? `${form.count} 张图片 · ${editMode ? '画幅跟原图' : form.aspect} · ${fam.label}` : status ? 'No image model is ready' : 'Checking your image models…'}</span>
          {fam && <span className="mono dim">{lacks || falWords}</span>}
        </div>
        <button className="btn btn-primary" disabled={!canMake} onClick={make}>
          {makeLabel}
        </button>
      </section>

      {viewing && (<ImageViewer
          set={viewing.set}
          index={viewing.i}
          onIndex={(i) => setViewing({ ...viewing, i })}
          onClose={() => setViewing(null)}
          onEdit={editThis}
          onRefer={referThis}
          onShot={(f) => (setViewing(null), pictureToShot?.(f))}
          onEditTimeline={async (f) => {
            try {
              const e = await I().toEdit(f, viewing.set.name)
              notify(`Added to the edit “${e.name}”.`, 'info')
            } catch (err) {
              notify(err.message)
            }
          }}
          onAgain={() => {
            againFrom(viewing.set)
            setViewing(null)
          }}
        />)}
    </div>)
}

// The picture-to-be in its shape (or the picture being edited), with a stack for more than one. Reference: the shape
// picked, with the references it's made from in a row underneath.
function PictureFrame({ aspect, picture, count, refs = [] }) {
  // an edit keeps the picture's own shape: read it from the picture
  const [own, setOwn] = useState(null)
  useEffect(() => setOwn(null), [picture])
  const [w, h] = own || (aspect || '1:1').split(':').map(Number)
  return (<>
      <div className="shot-frame-wrap">
        <div className={`shot-frame ${count > 1 ? 'stacked' : ''}`} style={{ aspectRatio: `${w} / ${h}`, '--ar': w / h }}>
          {picture ? <img src={fileUrl(picture)} alt="" onLoad={(e) => setOwn([e.target.naturalWidth, e.target.naturalHeight])} /> : <span className="shot-frame-empty mono">{aspect}</span>}
          {count > 1 && <span className="shot-frame-len mono">× {count}</span>}
        </div>
      </div>
      {refs.length > 0 && (<div className="shot-frame-refs" aria-label={`Made from ${refs.length} reference${refs.length > 1 ? 's' : ''}`}>
          {refs.map((r, i) => (<img key={r + i} src={fileUrl(r)} alt="" title={`Picture ${i + 1}`} />))}
        </div>)}
    </>)
}

// A picture large, with what to do next. ← → move through the set, Esc closes.
function ImageViewer({ set, index, onIndex, onClose, onEdit, onRefer, onShot, onEditTimeline, onAgain }) {
  const file = set.files[index]
  useEffect(() => {
    const key = (e) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowRight') onIndex((index + 1) % set.files.length)
      if (e.key === 'ArrowLeft') onIndex((index + set.files.length - 1) % set.files.length)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [index, set])
  const [ar, setAr] = useState(null)
  const many = set.files.length > 1
  const step = (d) => onIndex((index + d + set.files.length) % set.files.length)
  return (
    <div className="viewer-backdrop" onClick={onClose}>
      <div className="viewer" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={set.name}>
        <div className="viewer-stage">
          <div className="viewer-frame" style={{ '--ar': ar || 1, visibility: ar ? 'visible' : 'hidden' }}>
            <img key={file} className="viewer-media" src={fileUrl(file)} alt={set.name} onLoad={(e) => setAr(e.target.naturalWidth / e.target.naturalHeight || 1)} />
          </div>
          {many && (
            <>
              <button className="viewer-nav prev" onClick={() => step(-1)} aria-label="Previous">
                ‹
              </button>
              <button className="viewer-nav next" onClick={() => step(1)} aria-label="Next">
                ›
              </button>
            </>
          )}
        </div>
        <aside className="viewer-side">
          <div className="viewer-head">
            <span className="small">{many ? `图片 · ${index + 1} / ${set.files.length}` : '图片'}</span>
            <span className="viewer-head-end">
              <button className="viewer-close" onClick={onClose} aria-label="Close" title="Close (Esc)">
                ×
              </button>
            </span>
          </div>
          <h2 className="viewer-name">{set.name}</h2>
          <div className="viewer-meta">
            <span className="small dim">{set.familyLabel}</span>
          </div>
          {set.prompt && set.prompt.trim() !== set.name.trim() && <p className="viewer-prompt">{set.prompt}</p>}
          {many && (
            <div className="viewer-strip viewer-strip-pics">
              {set.files.map((f, k) => (
                <button key={f} className={`viewer-thumb ${k === index ? 'on' : ''}`} onClick={() => onIndex(k)} aria-label={`第 ${k + 1} 张`} aria-current={k === index ? 'true' : undefined}>
                  <img src={fileUrl(f)} alt="" loading="lazy" />
                </button>
              ))}
            </div>
          )}
          <div className="viewer-actions">
            <button className="btn btn-primary" onClick={() => onShot(file)}>
              Use in a shot
            </button>
            <button className="btn" onClick={() => onEdit(file)}>
              Edit this
            </button>
            <button className="btn" onClick={() => onRefer(file)} title="Make a new picture with this one as a reference">
              Use as a reference
            </button>
            <button className="btn" onClick={() => onEditTimeline(file)}>
              Add to edit
            </button>
            <button className="btn" onClick={onAgain}>
              Make more like this
            </button>
            <button className="btn" onClick={() => window.ivstudio.files.reveal({ path: file })}>
              Show file
            </button>
          </div>
        </aside>
      </div>
    </div>
  )
}
