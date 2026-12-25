import { confirmSpend, costOf } from './Spend'
import { useRelayTools } from '../relayRun'
import { enginePoints, pointsWords } from '../../../service/videoedits'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useSelection } from '../selection'
import Stage from './Stage'
import QuickBar, { showBelow } from './AudioQuick'
import { sendIdea, useKeptText } from './PromptWriter'
import { MediaEditor, MediaTile } from './MediaEditor'
import { RefCard } from './RefCard'
import { hasCard } from '../../../service/refcards'
import PromptWriter from './PromptWriter'
import Findings from './Findings'
import { MentionBox, MentionNotes, PlaceDialog } from './Mentions'
import { blocking } from '../../../service/lint'
import { fileUrl } from './edit/model'
import { AspectGlyph, DropIcon, showStep, StepHead, StepJump, useFolds } from './CreateKit'
import { lintSeedance } from '../../../service/seedlint'
import { SEEDANCE_26_ON } from '../../../service/seedance'
import { runLabel } from '../../../service/queuemath'
import { openProviders } from './Providers'
import { characterLine, hasRoute, modelOf, orList, PROVIDERS, pickRoute, providersFor, routeLine, stillChecking } from '../providers'
import { CinemaPicker } from './CraftKit'
import { withSetups, withoutSetups } from '../../../service/setuptext'
import TemplateBar from './Templates'
import { showFor } from '../../../service/bible'
import { renderPopupOn, startRender } from '../renders'
import { nearestAspect, photoRatio } from '../../../service/plan'
import { InOut } from './PageKit'
import StartTiles from './StartTiles'
import ModelPicker from './ModelPicker'

// [id, label, hint, the hint in plain words (Simple words)]
const MODES = [
  ['text', 'Text', 'Just the prompt.', 'Describe it in words; nothing else needed.'],
  ['reference', 'References', 'Pictures, videos or audio guide the shot. Name them <Picture 1>, <Video 1>, <Audio 1>.', 'Your own pictures, clips or sounds steer the shot. Call them <Picture 1>, <Video 1>, <Audio 1> in your words.'],
  ['frames', 'First / last frame', 'The clip opens on picture 1 and, optionally, ends on picture 2.', 'The video starts on your picture, and can end on a second one.'],
  ['continue', 'Continue a video', 'Carries a clip on from its last frames. Hunt takes, then finish the whole video at full size.', 'Picks up where a video ends and keeps it going.']
]
const ASPECTS = ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9']
const TEMPLATE = `integrated_multimodal_description: [Shot 1] Live-action, filmed on a smartphone. There is no writing anywhere in the picture: no signs, no labels, no captions. A medium close-up of {char}, a woman wearing ___, ___. The camera is handheld, a gentle sway. {char} (S1) ___, then says: <d>[English] ___</d>

overall_soundscape: ___. Her voice is close and natural.

non_diegetic_music: N/A`

const REF_TEMPLATE = `subject_definitions: <Subject 1> is {char}, a woman. <Subject 2> is the ___ from <Picture 1>.

retention_analysis: <Picture 1>: reference - the location keeps ___; the camera position follows the description.

detailed_description: [Shot 1] Live-action, filmed on a smartphone. There is no writing anywhere in the picture: no signs, no labels, no captions. In the ___ from <Picture 1>. {char} is wearing ___. {char} (S1) ___ and says: <d>[English] ___</d>

overall_soundscape: ___. Her voice is close and natural.

non_diegetic_music: N/A`

// Seedance 2.5: references are @image1, @video1, @audio1 in attach order; plain sentences.
const SEEDANCE_TEMPLATE = `{char}, a woman in her late twenties wearing ___, ___ in ___. Cinematic and realistic, ___ light.

One continuous medium shot, ___ camera.
0-2 seconds: ___. End state: ___.
2-5 seconds: ___. Dialogue language: American English. {char} says quietly: "___" End state: ___.

Audio: ___.

Pure video, no subtitles, no on-screen text, no background music.`
const ALL_TIERS = [
  ['480p', '480p', '最省积分，适合先试想法。'],
  ['720p', '720p', '成片画质，适合大多数镜头。'],
  ['1080p', '1080p', '全高清成片。'],
  ['s26_720', '720p', '成片画质。'],
  ['s26_1080', '1080p', '全高清成片。'],
  ['s26_4k', '4K', '细节最多，价格也最高。']
]
// Seedance 2.6 only while it's switched on (seedance.js SEEDANCE_26_ON)
const TIERS = SEEDANCE_26_ON ? ALL_TIERS : ALL_TIERS.filter(([id]) => !id.startsWith('s26_'))
// Seedance 2.6 (out 2026-12-18) or 2.5: the version is in the quality's id (s26_...); 2.5 keeps Draft and Flash
const sdVersionOf = (tier) => (String(tier || '').startsWith('s26_') ? '2.6' : '2.5')
const HW_TIERS = ALL_TIERS.slice(0, 3)
const KL_TIERS = [['1080p', '1080p', '全高清成片。']]
// The all-pages redesign (docs/iv-studio-all-pages-redesign in the IVAI workspace): Create asks what you start with
// first; that sets the shot's mode and which models can take it. from: the words after "from" in the model picker
const START = [
  { id: 'text', name: 'Words', art: 'vid-words', from: 'words alone', line: 'Say what happens, and it films it.' },
  { id: 'frames', name: 'A picture to bring to life', art: 'vid-frames', from: 'a first picture', line: 'Your picture is the first frame, and it moves from there. Add a last one to land on.' },
  { id: 'reference', name: 'Pictures of who and where', art: 'vid-refs', from: 'pictures of who and where', line: 'Show it the person, the place or the product, and it films a new shot with them.' },
  { id: 'continue', name: 'A video to carry on', art: 'vid-continue', from: 'a video to carry on', line: 'It picks up where your video stops, with the same motion.' },
]
// which starts each model takes (the *_HINTS above, and switchEngine's rules)
const MODE_OK = {
  seedance: ['text', 'reference', 'frames', 'continue'],
  happywan: ['text', 'reference', 'frames'],
  kling45: ['text', 'frames']
}
// each model's row in the picker: what it makes
const MODEL_CARD = {
  kling45: { line: '1080p，动作连贯' },
  seedance: { line: '最高 1080p，自带声音' },
  happywan: { line: '最长 45 秒，自带声音' }
}
const ONLINE_ORDER = ['seedance', 'happywan', 'kling45']

const base = (p) => p.split(/[\\/]/).pop()
// A new shot's form (New, and what Create opens on before anything is remembered)
const FRESH_FORM = {
  projectId: null, // set when editing a shot's run: the new run joins that shot
  projectName: '',
  engine: 'seedance',
  tier: '720p',
  audio: true,
  mode: 'text',
  character: 'none',
  with: [], // others in the shot (GitHub #30): they come along as their face pictures (cast.js withCast)
  prompt: '',
  aspect: '16:9',
  seconds: 5,
  previews: 1,
  seed: '', // '' is a new seed every run (studio.js withSeed); a number keeps that one
  media: [],
  voiceLine: null,
  // First / last frame: the shot takes the first frame's own shape instead of the aspect tile
  matchPhoto: false,
  // which writer wrote the prompt (Write it for me), kept with the run for its history; null when typed
  writtenBy: null
}
const setupOf = (f) => JSON.stringify(Object.fromEntries(Object.entries(f).filter(([k]) => !['projectId', 'projectName', 'voiceItem', 'previews'].includes(k)).map(([k, v]) => [k, k === 'media' ? (v || []).map((m) => m.path) : v])))
const FRESH_SETUP = setupOf(FRESH_FORM)
// The first <d>[Language] …</d> in a prompt takes the spoken words; a prompt without one is left alone.
const DIALOGUE = /<d>\[([^\]]+)\][^<]*<\/d>/
const withLine = (prompt, text) => {
  const m = DIALOGUE.exec(prompt)
  return m ? prompt.replace(m[0], `<d>[${m[1]}] ${text}</d>`) : prompt
}

export default function Create({ characters, notify, openShot, go, incomingLine, clearIncomingLine, incomingPicture, clearIncomingPicture, incomingCharacter, clearIncomingCharacter, incomingRun, clearIncomingRun, kindSwitch }) {
  const [form, setForm] = useState(() => structuredClone(FRESH_FORM))

  // faces: a character's own picture, else its ready-made picture from the catalog (as on Characters)
  const [catalog, setCatalog] = useState([])
  useEffect(() => {
    window.ivstudio.characters.catalog?.().then(setCatalog, () => {})
  }, [])
  const faceOf = (c) => c?.picture || catalog.find((x) => x.id === c?.id)?.picture || null
  // @ mentions: the cast and places a prompt can name (cast.js), and the new-place dialog with what to do after it
  const [members, setMembers] = useState([])
  const [newPlace, setNewPlace] = useState(null)
  // the Cinematography picker (CraftKit): the setups whose phrases are in the prompt
  const [cinema, setCinema] = useState([])
  const [cinemaOpen, setCinemaOpen] = useState(false)
  useEffect(() => {
    window.ivstudio.cast.list().then(setMembers, () => setMembers([]))
  }, [characters])
  const [plan, setPlan] = useState(null)
  const [planError, setPlanError] = useState(null)
  const [busy, setBusy] = useState(false)
  const set = (patch) => setForm((f) => ({ ...f, ...patch }))

  // Create's memory (src/service/createmem.js): Create opens set up as it was last left or run, unless something
  // was sent here to start from (a run to edit, a line, a starter...). Every change is kept; New empties the form.
  const [last, setLast] = useState(null) // the remembered setup's note, while the form is still that setup
  const memReady = useRef(false)
  const openedOn = useRef(null)
  const formNow = useRef(form)
  formNow.current = form
  // files probed again for their tiles; ones that are gone are left out
  const withInfo = async (list) =>
    (await Promise.all(
        (list || []).map((m) =>
          window.ivstudio.media.probe(m.path).then(
            (info) => ({ ...m, info }),
            () => null
          )
        )
      )).filter(Boolean)
  const filled = async (saved) => {
    const media = saved.media ? await withInfo(saved.media) : undefined
    const voice = saved.voiceLine ? (await withInfo([{ kind: 'audio', path: saved.voiceLine }]))[0] || null : saved.voiceLine === undefined ? undefined : null
    const known = (id) => !characters?.length || characters.some((c) => c.id === id)
    return {
      ...saved,
      ...(saved.engine && !['seedance', 'happywan', 'kling45'].includes(saved.engine) ? { engine: 'seedance', tier: '720p', previews: 1 } : {}),
      ...(media ? { media } : {}),
      ...(voice !== undefined ? { voiceLine: voice?.path || null, voiceItem: voice } : {}),
      ...(saved.character && !known(saved.character) ? { character: 'none' } : {}),
      // 4242 was everyone's fixed seed before 1.1.26: a setup remembered or saved with it goes random
      ...(saved.seed === 4242 ? { seed: '' } : {}),
      ...(saved.with ? { with: saved.with.filter(known) } : {})
    }
  }
  useEffect(() => {
    let live = true
    window.ivstudio.createMemory
      .get('video')
      .then(async (m) => {
        const saved = m.last?.form
        if (saved && setupOf({ ...FRESH_FORM, ...saved }) !== FRESH_SETUP) {
          const patch = await filled(saved)
          if (live && setupOf(formNow.current) === FRESH_SETUP && !formNow.current.projectId) {
            const next = { ...structuredClone(FRESH_FORM), ...patch, projectId: null, projectName: '' }
            openedOn.current = setupOf(next)
            setForm(next)
            setLast(m.last)
          }
        }
      })
      .catch(() => {})
      .finally(() => (memReady.current = true))
    return () => (live = false)
  }, [])
  useEffect(() => {
    if (!memReady.current) return
    if (last && setupOf(form) !== openedOn.current) setLast(null)
    const t = setTimeout(() => window.ivstudio.createMemory.saveLast('video', form).catch(() => {}), 600)
    return () => clearTimeout(t)
  }, [form])
  function startNew() {
    setForm(structuredClone(FRESH_FORM))
    setLast(null)
  }
  // a template: everything set up, with the prompt and the media only when asked for
  const pickTemplate = (f, { prompt, media }) => {
    const { projectId, projectName, voiceItem, ...rest } = f
    if (!prompt) delete rest.prompt
    if (!media) (delete rest.media, delete rest.voiceLine)
    return rest
  }
  async function applyTemplate(t) {
    const patch = await filled(t.form)
    setForm((f) => ({ ...f, ...patch, ...(!t.form.media && patch.mode !== f.mode ? { media: [] } : {}) }))
  }
  const engineName = (id) => modelOf(id).name
  const templateSummary = (f) =>
    [engineName(f.engine), MODES.find(([id]) => id === f.mode)?.[1], characters?.find?.((c) => c.id === f.character)?.name, f.aspect, f.seconds && `${f.seconds} s`].filter(Boolean).join(' · ')
  // an iv:go with a mode (App.jsx) can open Create on that mode
  useEffect(() => {
    const go = (e) => e.detail?.create === 'video' && e.detail.mode && setForm((f) => ({ ...f, mode: e.detail.mode, media: [] }))
    window.addEventListener('iv:learn', go)
    return () => window.removeEventListener('iv:learn', go)
  }, [])

  useEffect(() => {
    // a picked character that was deleted falls back to None (the default)
    if (form.character !== 'none' && !characters.some((c) => c.id === form.character)) set({ character: 'none' })
    if (form.with?.some((id) => !characters.some((c) => c.id === id))) set({ with: form.with.filter((id) => characters.some((c) => c.id === id)) })
  }, [characters])

  // the first frame's own size, when the shot takes its shape ("Same as photo")
  const firstPic = form.mode === 'frames' ? form.media.find((m) => m.kind === 'picture') : null
  const picShape = photoRatio(firstPic?.info) ? { width: firstPic.info.width, height: firstPic.info.height } : null
  const photo = form.matchPhoto ? picShape : null
  const request = useMemo(() => {
    const { projectId, projectName, voiceItem, matchPhoto, ...r } = form
    // "Same as photo": the picture's size, and the standard aspect nearest it for everything that files shots by aspect
    const shape = photo ? { photoSize: photo, aspect: nearestAspect(photo) } : {}
    return { ...r, seed: r.seed === '' || r.seed == null ? undefined : r.seed, ...shape, character: r.character ?? 'none', payer: 'fal', with: undefined, media: r.media.map((m) => ({ kind: m.kind, file: m.path })) }
  }, [form, photo?.width, photo?.height])

  const sd = form.engine === 'seedance'
  const hw = form.engine === 'happywan'
  const kl = form.engine === 'kling45'
  // its name in sentences
  const webName = sd ? 'Seedance' : (hw ? 'HappyWan' : kl ? 'Kling 4.5' : '')
  // the length each model makes: Seedance 4-30 s, HappyWan 2-45 s, Kling 3-45 s
  const lenMin = hw ? 2 : kl ? 3 : 4
  const lenMax = hw || kl ? 45 : 30
  // Every model runs through the relay; falKey says whether it is set up (null while asking)
  const [falKey, setFalKey] = useState(null)
  useEffect(() => {
    let live = true
    const read = () => window.ivstudio.settings.get().then((st) => live && setFalKey(!!st?.hasFalKey), () => live && setFalKey(false))
    read()
    window.addEventListener('iv:providers', read)
    return () => ((live = false), window.removeEventListener('iv:providers', read))
  }, [])
  const provStatus = { falKey }
  const route = pickRoute(form.engine, provStatus, 'fal')
  const checkingProviders = stillChecking(form.engine, provStatus)
  const relay = useRelayTools()
  const missing = !!(relay && !relay.film?.[form.engine])
  const noRoute = (!checkingProviders && !route) || missing
  // a relay without this model: the first one it has that can start the same way
  useEffect(() => {
    if (!missing) return
    const other = ONLINE_ORDER.find((id) => relay.film?.[id] && MODE_OK[id].includes(form.mode))
    if (other) switchEngine(other)
  }, [missing, form.engine, form.mode])
  // the qualities the relay really makes this model in; one it doesn't have goes to 720p, or the nearest it has
  const made = relay?.film?.[form.engine]?.tiers
  const offered = (all) => (made?.length ? all.filter(([id]) => made.includes(id)) : all)
  useEffect(() => {
    const list = offered(kl ? KL_TIERS : hw ? HW_TIERS : TIERS).map(([id]) => id)
    if (list.length && !list.includes(form.tier)) set({ tier: form.tier === 'draft' || form.tier === 'flash480' ? list[0] : list.includes('720p') ? '720p' : list.at(-1) })
  }, [form.engine, form.tier, made?.join()])
  // a Seedance 2.6 quality left over while 2.6 is switched off (seedance.js SEEDANCE_26_ON) goes back to 2.5's
  useEffect(() => {
    if (!SEEDANCE_26_ON && String(form.tier || '').startsWith('s26_')) set({ tier: '720p' })
  }, [form.tier])
  // for the chat: how this shot is set up so far (selection.js); the prompt's own words stay here
  const charName = characters?.find?.((c) => c.id === form.character)?.name
  useSelection(
    'create',
    { setup: `${sd ? `Seedance ${sdVersionOf(form.tier)}` : webName}, ${form.mode} mode, ${charName || 'no character'}, ${form.aspect}, ${form.seconds} s, ${form.media.length} reference${form.media.length === 1 ? '' : 's'}, prompt ${form.prompt.trim() ? `${form.prompt.trim().split(/\s+/).length} words` : 'empty'}` },
    [form.engine, form.mode, form.character, (form.with || []).join(','), form.aspect, form.seconds, form.media.length, form.prompt.length > 0, Math.round(form.prompt.length / 40)]
  )
  // what the hunt would cost, kept with the model it was for
  const [quoted, setPrice] = useState(null)
  const priceFor = form.engine
  const price = quoted?.for === priceFor ? quoted.price : null
  // the banner bar's idea, handed to the prompt writer below when Write it for me is pressed
  // kept when switching to Image and back (GitHub #62)
  const [quickIdea, setQuickIdea] = useKeptText('create:quick')
  useEffect(() => {
    if (!route) return setPrice(null)
    let live = true
    const t = setTimeout(() => {
      window.ivstudio.render
        .price({ ...request, prompt: request.prompt || 'x' })
        .then((p) => live && setPrice(p ? { for: priceFor, price: p } : null))
        .catch(() => live && setPrice(null))
    }, 250)
    return () => ((live = false), clearTimeout(t))
  }, [request, !!route, priceFor])

  useEffect(() => {
    let live = true
    const probe = { ...request, prompt: request.prompt || 'x' }
    window.ivstudio.render
      .plan(probe)
      .then((p) => live && (setPlan(p), setPlanError(null)))
      .catch((err) => live && (setPlan(null), setPlanError(err.message)))
    return () => {
      live = false
    }
  }, [request])

  async function addMedia(kind) {
    addFiles((await window.ivstudio.files.pick(kind)).map((path) => ({ kind, path })))
  }
  // Adds [{kind, path}] in one update (so several kinds dropped at once all land), each probed for the tile.
  async function addFiles(list) {
    if (!list.length) return
    const added = await Promise.all(list.map(async (m) => ({ ...m, info: await window.ivstudio.media.probe(m.path).catch(() => null) })))
    setForm((f) => {
      const limit = f.mode === 'frames' ? 2 : f.mode === 'continue' ? 1 : 12
      return { ...f, media: [...(f.mode === 'continue' ? [] : f.media), ...added].slice(0, limit) }
    })
  }

  // A line spoken in the character's voice (here, or from Audio > Lines) becomes the voice line, and its
  // words go into the prompt's dialogue so H3 says what it lip-syncs. A song from Audio > Music becomes the
  // voice line as it is.
  const [say, setSay] = useState('')
  const [speaking, setSpeaking] = useState(false)
  async function takeLine(line) {
    const info = await window.ivstudio.media.probe(line.file).catch(() => null)
    // a song (Music): it becomes what the character sings to; the prompt is the person's to write
    if (line.kind === 'music') {
      set({ voiceLine: line.file, voiceItem: { kind: 'audio', path: line.file, info } })
      notify(`"${line.name}" is the voice line now. Click its tile to trim it to the shot, and say in the prompt that they sing.`, 'info')
      return
    }
    const prompt = withLine(form.prompt.trim() ? form.prompt : form.mode === 'reference' ? REF_TEMPLATE : TEMPLATE, line.text)
    set({ voiceLine: line.file, voiceItem: { kind: 'audio', path: line.file, info }, prompt })
    if (!DIALOGUE.test(prompt)) notify('The line is the voice line now. Put the same words in the prompt, inside <d>[English] …</d>.', 'info')
  }
  async function speakLine() {
    setSpeaking(true)
    try {
      await takeLine(await window.ivstudio.voices.speak({ voiceId: char.voiceId, text: say }))
      setSay('')
    } catch (err) {
      notify(err.message)
    } finally {
      setSpeaking(false)
    }
  }
  useEffect(() => {
    if (!incomingLine) return
    takeLine(incomingLine)
    clearIncomingLine?.()
  }, [incomingLine])
  // "Edit and run again" from a shot: its run as written (mentions and local files), to change and render into that shot
  useEffect(() => {
    if (!incomingRun) return
    const { request: q, asked, projectId, projectName } = incomingRun
    const media = (asked?.media || q.media || []).map((m) => ({ kind: m.kind, path: m.file || m.path, ...(m.softMouth ? { softMouth: true } : {}), ...(m.card ? { card: m.card } : {}) }))
    setForm((f) => ({
      ...f,
      projectId,
      projectName,
      mode: asked?.mode || q.mode,
      engine: ['seedance', 'happywan', 'kling45'].includes(asked?.engine || q.engine) ? asked?.engine || q.engine : 'seedance',
      tier: asked?.tier || q.tier || '720p',
      audio: asked?.audio ?? q.audio ?? true,
      character: q.character ?? 'none',
      with: asked?.with || q.with || [],
      prompt: asked?.prompt ?? q.prompt,
      aspect: q.aspect || f.aspect,
      seconds: q.seconds || f.seconds,
      previews: q.previews || f.previews,
      seed: q.seed ?? f.seed,
      voiceLine: asked?.voiceLine || null,
      voiceItem: asked?.voiceLine ? { kind: 'audio', path: asked.voiceLine } : null,
      media
    }))
    media.forEach((m, i) => window.ivstudio.media.probe(m.path).then((info) => setForm((f) => ({ ...f, media: f.media.map((x, j) => (j === i && x.path === m.path ? { ...x, info } : x)) })), () => {}))
    // from a finished version (Continue from this, or its last frame): a new shot that starts where it ended
    if (incomingRun.from === 'continue') notify('A new shot that carries the finished version on. Say what happens next, or let Write it for me look at its last frame.', 'info')
else if (incomingRun.from === 'frames') notify('A new shot that opens on the last frame. Say what happens next, or let Write it for me look at it.', 'info')
else if (incomingRun.from === 'film' && incomingRun.film) notify(`Scene ${incomingRun.film.scene}, shot ${incomingRun.film.shot} of ${incomingRun.film.name}, with everything Film it would use. Change anything and hunt: the takes go back to the film's storyboard.`, 'info')
    clearIncomingRun?.()
  }, [incomingRun])
  // "New shot" with a character from the dashboard
  useEffect(() => {
    if (!incomingCharacter) return
    set({ character: incomingCharacter, with: [] })
    clearIncomingCharacter?.()
  }, [incomingCharacter])

  // a picture from Create -> Image (Use in a shot): the shot opens on it, as its first frame
  useEffect(() => {
    if (!incomingPicture) return
    set({ mode: 'frames', media: [] })
    addFiles([{ kind: 'picture', path: incomingPicture }])
    clearIncomingPicture?.()
  }, [incomingPicture])

  async function pickVoice() {
    const [file] = await window.ivstudio.files.pick('audio')
    if (file) set({ voiceLine: file, voiceItem: { kind: 'audio', path: file, info: await window.ivstudio.media.probe(file).catch(() => null) } })
  }

  // Files dropped on the references area, sorted by kind; the mode decides which kinds it takes.
  const [dragOver, setDragOver] = useState(false)
  function dropMedia(e) {
    e.preventDefault()
    setDragOver(false)
    const kindOf = (p) => (/\.(png|jpe?g|webp|bmp)$/i.test(p) ? 'picture' : /\.(mp4|mov|webm|mkv|m4v)$/i.test(p) ? 'video' : /\.(wav|mp3|flac|m4a|ogg|aac)$/i.test(p) ? 'audio' : null)
    const allowed = form.mode === 'frames' ? ['picture'] : form.mode === 'continue' ? ['video'] : form.mode === 'edit' ? ['video', 'picture'] : ['picture', 'video', 'audio']
    const paths = [...e.dataTransfer.files].map((f) => window.ivstudio.media.pathFor(f)).filter(Boolean)
    const fit = paths.filter((p) => allowed.includes(kindOf(p)))
    if (fit.length < paths.length) notify(`This mode takes ${allowed.map((k) => `${k}s`).join(', ')}; the other files were left out.`)
    addFiles(fit.map((path) => ({ kind: kindOf(path), path })))
  }

  // The media editor: which reference is open (an index into media, or 'voice').
  const [editing, setEditing] = useState(null)
  const editItem = editing === 'voice' ? form.voiceItem || { kind: 'audio', path: form.voiceLine } : form.media[editing]
  const editHint = {
    frames: photo ? 'The shot takes the first frame’s own shape (Same as photo), so nothing is squashed. Crop it to change the shape.' : `Frames are stretched to the shot's size (${form.aspect}). Crop to "Shot" so nothing gets squashed.`,
    continue: 'The shot carries on from the last frames you keep: trim where the clip should hand over.',
    reference: 'Keep only what the shot should use. Shorter references are quicker.'
  }
  function applyEdit(next) {
    if (editing === 'voice') set({ voiceLine: next.path, voiceItem: next })
else set({ media: form.media.map((m, j) => (j === editing ? next : m)) })
    setEditing(null)
  }
  // Who's who (RefCard, refguess.js): each new reference in reference mode is looked at once, by the person's
  // writer, to suggest who or what it is. "Fill this in from the
  // picture" on the card's back does (boot). A card the person has changed is never overwritten.
  const [guessing, setGuessing] = useState({})
  const guessed = useRef(new Set())
  async function guessCard(m, boot = false) {
    guessed.current.add(m.path)
    setGuessing((g) => ({ ...g, [m.path]: true }))
    try {
      const card = await window.ivstudio.prompts.refcard({ kind: m.kind, file: m.path, boot })
      if (card) setForm((f) => ({ ...f, media: f.media.map((x) => (x.path === m.path && (boot || !x.card || x.card.auto) ? { ...x, card: { ...card, does: x.card?.does || '' } } : x)) }))
else if (boot) notify('The writer couldn’t look at this one. Type who or what it is instead.', 'info')
    } catch (err) {
      if (boot) notify(err.message)
    } finally {
      setGuessing((g) => ({ ...g, [m.path]: false }))
    }
  }
  useEffect(() => {
    if (form.mode !== 'reference') return
    for (const m of form.media) if ((m.kind === 'picture' || m.kind === 'video') && !m.card && !guessed.current.has(m.path)) guessCard(m)
  }, [form.mode, form.media])
  const mediaLabel = (m, i) => (form.mode === 'frames' ? (i === 0 ? 'First frame' : 'Last frame') : form.mode === 'continue' ? 'Source video' : form.mode === 'edit' && m.kind === 'video' ? 'Clip to edit' : `<${m.kind[0].toUpperCase() + m.kind.slice(1)} ${form.media.filter((x, j) => x.kind === m.kind && j <= i).length}>`)

  // Seedance makes 4 to 30 seconds, HappyWan 2 to 45, Kling 3 to 45: the length is kept inside the new engine's range
  function switchEngine(engine) {
    setForm((f) => {
      const mode = (MODE_OK[engine] || MODE_OK.seedance).includes(f.mode) ? f.mode : 'text'
      const seconds = engine === 'happywan' ? Math.min(45, Math.max(2, Math.round(f.seconds))) : engine === 'kling45' ? Math.min(45, Math.max(3, Math.round(f.seconds))) : Math.min(30, Math.max(4, Math.round(f.seconds)))
      // takes are paid: one take unless more are asked for
      const takes = engine !== 'seedance' && f.engine !== engine ? { previews: 1 } : {}
      return { ...f, engine, mode, seconds, ...takes, ...(mode !== f.mode ? { media: [] } : {}) }
    })
  }

  // I'm starting with: the shot's mode. A model that can't take it gives way to the first that can, this PC's first,
  // then one with a provider set up.
  function pickStart(mode) {
    if (mode === form.mode) return
    set({ mode, media: [] })
    const order = ONLINE_ORDER.filter((id) => MODE_OK[id].includes(mode))
    if (!(MODE_OK[form.engine] || MODE_OK.seedance).includes(mode)) switchEngine(order.find((id) => hasRoute(id, provStatus)) || order[0])
  }
  const startWords = START.find((s) => s.id === form.mode)?.from || 'words alone'
  // the picker's rows (ModelPicker.jsx): this PC's first, then the online ones
  const pickerModels = ONLINE_ORDER.map((id) => {
    const m = modelOf(id)
    const none = (!hasRoute(id, provStatus) && !stillChecking(id, provStatus)) || !!(relay && !relay.film?.[id])
    return {
      id,
      name: m.name,
      tag: MODEL_CARD[id]?.tag,
      line: MODEL_CARD[id]?.line || m.note,
      good: m.good,
      group: 'online',
      runs: 'paid',
      cost: none ? '中转站里还没有' : `${pointsWords(enginePoints(relay, id, [5], id === 'kling45' ? '1080p' : '720p'))} / 5 秒`,
      sample: m.sample,
      facts: [
        ['Starts from', orList(START.filter((s) => MODE_OK[id].includes(s.id)).map((s) => s.from))],
        ['Makes', m.note],
        ['People', characterLine(id)],
        ['Runs on', routeLine(id, provStatus)]
      ],
      why: MODE_OK[id].includes(form.mode) ? null : `Can’t start from ${startWords}`,
      unset: none,
      setup: () => <AddProvider model={id} go={go} />
    }
  })

  // Add to queue (service/queue.js): the same run, lined up to start when its lane has room, so the next idea can be
  // written now. A paid one is quoted now and waits for its OK in the render tray (Start all); nothing is spent here.
  const [queuing, setQueuing] = useState(false)
  async function addToQueue() {
    setQueuing(true)
    try {
      const quote = await window.ivstudio.render.price(request)
      const label = runLabel(form.prompt, { name: form.projectName, character: charName?.split(' ')[0] })
      const item = await window.ivstudio.runQueue.add({ ...request, projectId: form.projectId || undefined, projectName: form.projectName || undefined }, { price: quote, label })
      window.ivstudio.createMemory.saveLast('video', form).catch(() => {})
      notify('已加入队列。点右下角的“等你确认”，看过费用再开始。', 'info')
    } catch (err) {
      notify(err.message)
    } finally {
      setQueuing(false)
    }
  }

  async function hunt() {
    setBusy(true)
    try {
      let spend
      {
        const p = await window.ivstudio.render.price(request)
        spend = await confirmSpend(p)
        if (!spend) return
      }
      const job = await window.ivstudio.render.previews({ ...request, projectId: form.projectId || undefined, projectName: form.projectName || undefined, ...(spend ? { spend } : {}) })
      // the last run: Create opens on it next time
      window.ivstudio.createMemory.saveLast('video', form, { ran: true }).catch(() => {})
      openShot(job.projectId)
      // the render pop-up, and the ready drop when it's done (RenderHub.jsx)
      startRender({ kind: 'video', job, projectId: job.projectId, name: form.projectName.trim() || null })
      if (!renderPopupOn()) notify('Previews started. You can keep working; they appear here as they finish.', 'info')
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy(false)
    }
  }

  const char = characters.find((c) => c.id === form.character)
  // "Who's in it" (GitHub #30): the first one picked leads (their LoRA carries them); clicking more adds them to the
  // shot, and clicking a picked one takes them out (the next one picked leads). Seedance takes one character.
  const pickCast = (id) => {
    return set({ character: id, with: [] })
    const others = form.with || []
    if (form.character === id) return set({ character: others[0] || 'none', with: others.slice(1) })
    if (others.includes(id)) return set({ with: others.filter((x) => x !== id) })
    if (form.character === 'none' || !characters.some((c) => c.id === form.character)) return set({ character: id })
    set({ with: [...others, id] })
  }
  // The prompt checker (src/service/lint.js) on every edit; its errors hold back the hunt unless rendered anyway.
  // Seedance's references, in the order the graph attaches them (seedance.js): the person's own, then the
  // character's face, then the voice line
  const sdRefs = useMemo(() => {
    const face = form.mode !== 'frames' && char && faceOf(char) ? 1 : 0
    const n = (k) => form.media.filter((m) => m.kind === k).length
    const voice = form.voiceLine && form.mode !== 'frames' ? 1 : 0
    // the face and the voice line get their role lines from IV Studio when the prompt leaves them out
    const auto = [face && `@image${n('picture') + 1}`, voice && `@audio${n('audio') + 1}`].filter(Boolean)
    return { pictures: Array(n('picture') + face).fill(0), videos: Array(n('video')).fill(0), audios: Array(n('audio') + voice).fill(0), auto }
  }, [form.media, form.mode, form.voiceLine, char, catalog])
  const findings = useMemo(
    () => (!form.prompt.trim() ? [] : lintSeedance(form.prompt, { mode: form.mode, seconds: form.seconds, refs: sdRefs, auto: sdRefs.auto, model: form.engine })),
    [form.prompt, form.mode, form.seconds, form.media, form.voiceLine, char, members, true, sdRefs]
  )
  const errors = blocking(findings)
  const [anyway, setAnyway] = useState(false)
  useEffect(() => setAnyway(false), [form.prompt])
  const r = plan?.resolved
  const blocked = (!route)

  // the step numbers: "What it builds on" only shows for modes that take media
  const steps = form.mode === 'text' ? { who: 1, what: 2, shape: 3 } : { who: 1, media: 2, what: 3, shape: 4 }
  const modeLabel = MODES.find(([id]) => id === form.mode)?.[1]
  const counts = ['picture', 'video', 'audio'].map((k) => [k, form.media.filter((m) => m.kind === k).length]).filter(([, n]) => n)
  const priceText = price?.paid ? costOf(relay, price) : ''
  const huntLabel = busy ? '正在开始…' : errors.length && !anyway ? `先修正 ${errors.length} 处问题` : `生成${r?.previews ? ` ${r.previews} 条` : ''}备选${/^约/.test(priceText) ? ` · ${priceText}` : ''}`
  const canHunt = !(busy || !form.prompt.trim() || !r || blocked || (errors.length > 0 && !anyway))

  // Folding steps and the jump bar: each step's one-line summary, for its folded head and its chip
  const folds = useFolds()
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`
  const others = []
  const promptLine = form.prompt.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
  const stepList = [
    {
      id: 'who',
      n: steps.who,
      short: 'Who',
      summary: [(char?.name || 'No character'), others.length && `with ${others.join(', ')}`].filter(Boolean).join(' · ')
    },
    steps.media && {
      id: 'media',
      n: steps.media,
      short: form.mode === 'frames' ? 'Frames' : form.mode === 'continue' ? 'The video' : 'Builds on',
      summary: counts.length ? counts.map(([k, n]) => plural(n, k)).join(', ') : 'Nothing added yet',
      warn: !form.media.length
    },
    {
      id: 'what',
      n: steps.what,
      short: 'What happens',
      summary: !promptLine ? 'No prompt yet' : `${errors.length ? `${plural(errors.length, 'error')} to fix · ` : ''}${promptLine.length > 90 ? `${promptLine.slice(0, 90)}…` : promptLine}`,
      warn: !promptLine || errors.length > 0
    },
    {
      id: 'shape',
      n: steps.shape,
      short: 'Shape',
      summary: [
        form.mode === 'frames' && form.matchPhoto ? 'Photo shape' : form.aspect,
        `${form.seconds} s`,
        sd ? TIERS.find(([id]) => id === form.tier)?.[1] : (hw ? `${form.tier} · ${plural(form.previews, 'take')}` : kl ? `1080p · ${plural(form.previews, 'take')}` : (plural(form.previews, 'preview')))
      ]
        .filter(Boolean)
        .join(' · ')
    }
  ]
    .filter(Boolean)
    .map((s) => ({ ...s, folded: folds.isFolded(s.id) }))
  const stepBox = (id) => ({ id: `create-step-${id}`, className: `create-step${folds.isFolded(id) ? ' folded' : ''}` })
  const foldOf = (id) => {
    const s = stepList.find((x) => x.id === id)
    return { folded: s?.folded, summary: s?.summary, warn: s?.warn, onToggle: () => folds.toggle(id) }
  }
  const jumpTo = (id) => (folds.open(id), showStep(id))

  return (<div className="create create-v2">
      <Stage compact effect="sparks" art="create" title="Create" kicker="New shot">
        {/* the idea goes to the prompt writer under What happens, which writes the shot's prompt */}
        <QuickBar
          label="Your idea"
          placeholder="Your idea in plain words: who, where, what happens…"
          value={quickIdea}
          onChange={setQuickIdea}
          goLabel="Write it for me"
          disabled={!quickIdea.trim()}
          onGo={() => (sendIdea(quickIdea, true), setQuickIdea(''), folds.open('what'), showBelow('.create .writer'))}
        />
      </Stage>
      <div className="pk-create-top">
      {kindSwitch}

      <TemplateBar
        kind="video"
        form={form}
        pick={pickTemplate}
        apply={applyTemplate}
        onNew={startNew}
        fresh={setupOf(form) === FRESH_SETUP && !form.projectId}
        last={last}
        summary={templateSummary}
        hasPrompt={!!form.prompt.trim()}
        hasMedia={form.media.length > 0 || !!form.voiceLine}
        mediaWord="the pictures, clips and voice line"
        notify={notify}
      />
      </div>

      {form.projectId && (<p className="notice editing-run">
          Editing a run of <b>{form.projectName}</b>: the new run joins that shot, next to the others.{' '}
          <button className="link-btn" onClick={() => set({ projectId: null, projectName: '' })}>
            Make it a new shot instead
          </button>
        </p>)}

      <div className="pk-create-start">
        <StartTiles title="What are you starting with?" groups={[{ tiles: START }]} value={form.mode} onChange={pickStart} />
        <ModelPicker
          title="Pick a model"
          starting={startWords}
          models={pickerModels}
          value={form.engine}
          onPick={switchEngine}
        />
        {noRoute && <AddProvider model={form.engine} go={go} />}
      </div>

      <StepJump steps={stepList} onJump={jumpTo} onAll={(fold) => folds.setAll(stepList.map((s) => s.id), fold)} />

      <div className="create-layout">
        <div className="create-steps">
          <section {...stepBox('who')}>
            <StepHead n={steps.who} fold={foldOf('who')} title="Who's in it" sub={`A character comes along as their pictures, so ${webName} keeps their look.`} subPlain={'Pick a character and their face comes along, so they look the same.'} />
            {(<div className="cast-picker" role="group" aria-label="Characters">
              {characters.map((c) => {
                const main = form.character === c.id
                return (<button key={c.id} aria-pressed={main} className={`cast-chip ${main ? 'on' : ''} ${''}`}  onClick={() => pickCast(c.id)}>
                    <span className="cast-chip-face">{faceOf(c) ? <img src={fileUrl(faceOf(c))} alt="" /> : c.name.slice(0, 1)}</span>
                    <span className="cast-chip-name">{c.name.split(' ')[0]}</span>
                    {main && false && form.with?.length > 0 && <span className="cast-chip-tag mono">lead</span>}
                  </button>)
              })}
              <button aria-pressed={form.character === 'none' && !form.with?.length} className={`cast-chip none ${form.character === 'none' && !form.with?.length ? 'on' : ''}`} onClick={() => set({ character: 'none', with: [] })}>
                <span className="cast-chip-face">∅</span>
                <span className="cast-chip-name">Nobody</span>
              </button>
            </div>)}
            <p className="dim small engine-note">{webName} takes a character as their pictures (face, three-quarter and full body) and their look in words.</p>
            {/* what the picked model gets of the character, from their bible (bible.js) */}
            {char && (() => {
              const s = showFor(char)
              return (<p className={`small engine-note bible-uses ${s.way === 'words' ? 'pink' : ''}`}>
                  <span className="mono">Uses: {s.label}</span>
                  {s.note && <span className="dim"> · {s.note}</span>}
                </p>)
            })()}
          </section>

          {form.mode === 'text' && <p className="dim small create-text-hint">现在是“只用文字”，所以没有放素材这一步。想用图片、视频或声音，在最上面换一种开头。</p>}
          {form.mode !== 'text' && (<section {...stepBox('media')}>
              <StepHead
                n={steps.media}
                fold={foldOf('media')}
                title={form.mode === 'frames' ? 'The frames' : form.mode === 'continue' ? 'The video to carry on' : 'What it builds on'}
                sub={form.mode === 'frames' ? 'The first frame, and a last frame if the clip should land on one.' : form.mode === 'continue' ? 'The clip to continue. 24 fps works best.' : `A person, a place, an outfit, a voice, a camera move. Click a card to say who or what it is and what they do: Write it for me names each one as @image1, @video1, @audio1.${(hw ? ' Clips and sounds are 2 to 45 seconds each, 45 seconds in all.' : kl ? ' Kling 4.5 takes up to 6 pictures, no clips or sounds.' : '')}`}
              />
              <div className={`media create-drop ${dragOver ? 'drag-over' : ''} ${form.media.length ? 'filled' : ''}`} onDragOver={(e) => (e.preventDefault(), setDragOver(true))} onDragLeave={() => setDragOver(false)} onDrop={dropMedia}>
                {form.media.length > 0 ? (<div className="media-tiles">
                    {form.media.map((m, i) => {
                      const Tile = form.mode === 'reference' ? RefCard : MediaTile
                      return (<Tile
                        key={`${i}:${m.path}`}
                        item={m}
                        label={mediaLabel(m, i)}
                        tag={`@${m.kind === 'picture' ? 'image' : m.kind}${form.media.filter((x, j) => x.kind === m.kind && j <= i).length}`}
                        onCard={(card) => setForm((f) => ({ ...f, media: f.media.map((x) => (x.path === m.path ? { ...x, card } : x)) }))}
                        guessing={!!guessing[m.path]}
                        onGuess={() => guessCard(m, true)}
                        onEdit={() => setEditing(i)}
                        onRemove={() => set({ media: form.media.filter((_, j) => j !== i) })}
                        
                      />)
                    })}
                  </div>) : (<div className="create-drop-empty">
                    <DropIcon />
                    <span>把{form.mode === 'frames' ? '图片' : form.mode === 'continue' ? '一段视频' : '图片、视频或声音'}拖到这里</span>
                  </div>)}
                <div className="media-actions">
                  {(form.mode === 'frames' || form.mode === 'reference') && (<button className="btn btn-small" onClick={() => addMedia('picture')}>
                      + Picture
                    </button>)}
                  {(form.mode === 'continue' || form.mode === 'reference') && (<button className="btn btn-small" onClick={() => addMedia('video')}>
                      + Video
                    </button>)}
                  {form.mode === 'reference' && (<button className="btn btn-small" onClick={() => addMedia('audio')}>
                      + Audio
                    </button>)}
                  {form.media.length > 0 && <span className="dim small">{form.mode === 'reference' ? 'Click one to flip it: say who it is, or crop or trim it. The original isn’t changed.' : 'Click one to crop or trim it; the original isn’t changed.'}</span>}
                </div>
              </div>
              <p className="dim small mode-writer-hint">
                先放素材，再点“帮我写提示词”，模型会照着{form.mode === 'continue' ? '最后一帧' : '素材'}来写。
              </p>
            </section>)}

          <section {...stepBox('what')}>
            <StepHead n={steps.what} fold={foldOf('what')} title="What happens" sub={'Who, what happens, where, the camera and the sound, in plain sentences. Give every reference a job.'} subPlain={'Say who is there, what happens, where, how the camera moves and what we hear. Say what each of your pictures is for.'} />
            <PromptWriter
              listen
              keep="create:writer"
              context={{ engine: form.engine, mode: form.mode, seconds: form.seconds, aspect: form.aspect, character: form.character ?? 'none', with: [], media: form.media.map((m) => ({ kind: m.kind, file: m.path, ...(form.mode === 'reference' && hasCard(m.card) ? { card: m.card } : {}) })), voiceLine: form.voiceLine || null, ...(kl && form.promptMode ? { promptMode: form.promptMode } : {}) }}
              current={form.prompt}
              names={char ? [char.name, ...characters.filter((c) => c.id !== char.id).map((c) => c.name), 'Someone'] : ['Someone', ...characters.map((c) => c.name)]}
              onPrevis={(clip) => {
                // a previs is a video reference: References mode keeps the pictures (Text has none)
                if (form.mode !== 'reference') set({ mode: 'reference', media: form.media.filter((m) => m.kind === 'picture') })
                addFiles([{ kind: 'video', path: clip.file }])
              }}
              onWritten={(prompt, by) => set({ prompt: prompt, writtenBy: by || null })}
              notify={notify}
              go={go}
            />
            <div className="prompt-head">
              <span className="create-label mono">
                Prompt {char && <span className="dim">· 用 <code>{'{char}'}</code> 代表 {char.name.split(' ')[0]}</span>}
              </span>
              <span className="prompt-head-acts">
                <button className="link-btn mono" onClick={() => setCinemaOpen(true)}>
                  Choose the cinematography{cinema.length > 0 ? `（${cinema.length}）` : ''}
                </button>
                <button className="link-btn mono" onClick={() => set({ prompt: SEEDANCE_TEMPLATE })}>
                  Insert template
                </button>
              </span>
            </div>
            <MentionBox
              className="prompt"
              rows={9}
              value={form.prompt}
              members={members}
              onNewPlace={(then) => setNewPlace(() => then)}
              placeholder="Describe the shot: clothes, place, camera, action and the lines. Type @ for your cast and places."
              onChange={(prompt) => set({ prompt })}
            />
            <MentionNotes notes={plan?.notes} />
            {form.prompt.trim() && <Findings findings={findings} onFix={(prompt) => set({ prompt })} />}
            {cinemaOpen && (<CinemaPicker
                value={cinema}
                onChange={(next) => (set({ prompt: withSetups(withoutSetups(form.prompt, cinema.filter((c) => !next.some((n) => n.id === c.id))), next) }), setCinema(next))}
                onClose={() => setCinemaOpen(false)}
              />)}
            {newPlace && (<PlaceDialog
                notify={notify}
                onClose={() => setNewPlace(null)}
                onSaved={(place, list) => {
                  setMembers(list)
                  setNewPlace(null)
                  if (place) newPlace(place)
                }}
              />)}

            {(<div className="create-voice">
              <div className="create-voice-head">
                <span className="create-label mono">Voice line</span>
                <span className="dim small">
                  {kl ? 'Kling 4.5 takes no sound, so a voice line is left out.' : `Optional. A recording ${webName} uses as the voice and the words (it goes along as an @audio reference${(hw ? ', 2 to 45 seconds' : '')}).`}
                </span>
              </div>
              <div className="voice-control">
                {form.voiceLine ? (<MediaTile item={form.voiceItem || { kind: 'audio', path: form.voiceLine }} label="Lip-sync" onEdit={() => setEditing('voice')} onRemove={() => set({ voiceLine: null, voiceItem: null })} />) : (<>
                    {(<div className="speak-line">
                        <input value={say} placeholder={char?.voiceId ? `What ${char.name.split(' ')[0]} says` : char ? '这个角色还没有音色，先在角色页里给一个' : '先在上面选一个有音色的角色，就能打字配音'} disabled={!char?.voiceId} onChange={(e) => setSay(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && say.trim() && !speaking && speakLine()} />
                        <button className="btn btn-small btn-primary" disabled={!char?.voiceId || !say.trim() || speaking} onClick={speakLine}>
                          {speaking ? 'Speaking… (up to a minute the first time)' : 'Speak it'}
                        </button>
                      </div>)}
                    <button className="btn btn-small" onClick={pickVoice}>
                      {'+ Voice recording'}
                    </button>
                  </>)}
              </div>
            </div>)}
          </section>

          <section {...stepBox('shape')}>
            <StepHead n={steps.shape} fold={foldOf('shape')} title="Shape and size" sub="每条都是成片。可以先用低清晰度试想法，满意了再出高清。" />
            <div className="aspect-tiles" role="radiogroup" aria-label="Aspect ratio">
              {form.mode === 'frames' && (<button role="radio" aria-checked={!!form.matchPhoto} disabled={!picShape} title={picShape ? `Same as photo: the first frame's own shape, ${picShape.width} × ${picShape.height}` : 'Same as photo: add a first frame to use its shape'} className={`aspect-tile photo-tile ${form.matchPhoto ? 'on' : ''}`} onClick={() => set({ matchPhoto: true })}>
                  <AspectGlyph a={picShape ? `${picShape.width}:${picShape.height}` : '4:3'} />
                  <span className="mono">Photo</span>
                </button>)}
              {ASPECTS.map((a) => {
                const on = form.aspect === a && !photo
                return (<button key={a} role="radio" aria-checked={on} className={`aspect-tile ${on ? 'on' : ''}`} onClick={() => set({ aspect: a, matchPhoto: false })}>
                    <AspectGlyph a={a} />
                    <span className="mono">{a}</span>
                  </button>)
              })}
            </div>
            {form.mode === 'frames' && form.matchPhoto && (<p className="dim small engine-note">
                {photo ? `Same as photo: ${photo.width} × ${photo.height}${r ? `, made at ${r.width} × ${r.height}` : ''}.${Math.max(photo.width, photo.height) / Math.min(photo.width, photo.height) > 21 / 9 + 0.01 ? ' Wider than 21:9, so it is made at 21:9.' : ''}` : 'Same as photo: add a first frame and the shot takes its shape.'}
              </p>)}
            <div className="create-field">
              <span className="create-label mono">
                Length <span className="create-value">{form.seconds} s</span>
              </span>
              <div className="length-slider">
                <input type="range" min={lenMin} max={lenMax} step={1} value={form.seconds} onChange={(e) => set({ seconds: Number(e.target.value) })} aria-label="Length in seconds" />
                <div className="length-marks mono" aria-hidden="true">
                  {(hw ? [2, 10, 20, 30, 45] : kl ? [3, 10, 20, 30, 45] : [4, 10, 20, 30]).map((s) => (<span key={s} style={{ left: `${((s - lenMin) / (lenMax - lenMin)) * 100}%` }}>
                      {`${s} s`}
                    </span>))}
                </div>
              </div>
            </div>
            {(<div className="create-grid">
                {sd && (<div className="create-field">
                  {SEEDANCE_26_ON && (<>
                  <span className="create-label mono">Version</span>
                  <div className="segmented">
                    {['2.6', '2.5'].map((v) => (<button key={v} className={sdVersionOf(form.tier) === v ? 'on' : ''} onClick={() => sdVersionOf(form.tier) !== v && set({ tier: v === '2.6' ? 's26_720' : 'draft' })}>
                        Seedance {v}
                      </button>))}
                  </div>
                  </>)}
                  <span className="create-label mono">Quality</span>
                  <div className="segmented">
                    {offered(TIERS).filter(([id]) => sdVersionOf(id) === sdVersionOf(form.tier)).map(([id, label, hint]) => (<button key={id} className={form.tier === id ? 'on' : ''} onClick={() => set({ tier: id })} title={hint}>
                        {label}
                      </button>))}
                  </div>
                  <span className="dim small">
                    {TIERS.find(([id]) => id === form.tier)?.[2]}
                  </span>
                </div>)}
                {hw && (<div className="create-field">
                  <span className="create-label mono">Quality</span>
                  <div className="segmented">
                    {offered(HW_TIERS).map(([id, label, hint]) => (<button key={id} className={form.tier === id ? 'on' : ''} onClick={() => set({ tier: id })} title={hint}>
                        {label}
                      </button>))}
                  </div>
                  <span className="dim small">{HW_TIERS.find(([id]) => id === form.tier)?.[2]}</span>
                </div>)}
                {kl && (<div className="create-field">
                  <span className="create-label mono">Quality</span>
                  <div className="segmented">
                    {KL_TIERS.map(([id, label, hint]) => (<button key={id} className={form.tier === id ? 'on' : ''} onClick={() => set({ tier: id })} title={hint}>
                        {label}
                      </button>))}
                  </div>
                  <span className="dim small">{KL_TIERS.find(([id]) => id === form.tier)?.[2]}</span>
                </div>)}
                {(<div className="create-field">
                    <span className="create-label mono">Takes</span>
                    <div className="segmented">
                      {[1, 2, 3].map((n) => (<button key={n} disabled={form.mode === 'continue' && n > 1} className={(form.mode === 'continue' ? 1 : form.previews) === n ? 'on' : ''} onClick={() => set({ previews: n })}>
                          {n}
                        </button>))}
                    </div>
                    {form.mode === 'continue' && <span className="dim small">续拍一次只做一条。</span>}
                  </div>)}
                {(<div className="create-field">
                  <span className="create-label mono">Sound</span>
                  <div className="segmented">
                    {[
                      [true, 'With sound'],
                      [false, 'Silent']
                    ].map(([v, l]) => (<button key={l} disabled={kl} className={form.audio === v && !kl ? 'on' : ''} onClick={() => set({ audio: v })}>
                        {l}
                      </button>))}
                  </div>
                  {kl && <span className="dim small">{webName} 不能选有没有声音，换一个模型才行。</span>}
                </div>)}
                <div className="create-field">
                  <span className="create-label mono">Price</span>
                  <span className="sd-price">{noRoute ? '中转站里还没有这个模型' : (price ? costOf(relay, price) : '正在计算…')}</span>
                  <span className="dim small">确认以后才开始。{form.mode === 'reference' || form.mode === 'continue' ? '参考视频的秒数也会计费。' : ''}</span>
                </div>
              </div>)}
            <div className="create-field">
              <span className="create-label mono">
                Shot name <span className="dim">· optional</span>
              </span>
              <input className="shot-name-input" value={form.projectName} placeholder="e.g. Tess car rant" onChange={(e) => set({ projectName: e.target.value })} />
            </div>

          </section>
        </div>

        {/* Your shot: the frame in its shape, what will render, and the button. Pinned while the steps scroll. */}
        <aside className="shot-card" aria-label="Your shot">
          <div className="shot-card-head mono">
            <span>Your shot</span>
            <span className="dim">{`${webName} · ${modeLabel}`}</span>
          </div>
          <InOut input={`${START.find((s) => s.id === form.mode)?.name || 'Words'}${form.mode === 'text' ? '' : '，加上你的文字'}`} output={r ? `${r.previews} ${'take'}${r.previews > 1 ? 's' : ''}, ${form.seconds} s, ${form.aspect}` : '…'} />
          <p className="small pk-shot-runs">
            <i className={`wf-dot wf-dot-${'paid'}`} aria-hidden="true" /> {engineName(form.engine)} · {(route ? `${PROVIDERS[route.provider]?.short || 'online'}, price first` : 'add a provider')}
          </p>
          <ShotFrame aspect={photo ? `${photo.width}:${photo.height}` : form.aspect} media={form.media} mode={form.mode} char={char} face={faceOf(char)} seconds={form.seconds} />
          <div className="shot-time" aria-hidden="true">
            {Array.from({ length: 15 }, (_, i) => (<span key={i} className={i < Math.ceil((form.seconds * 15) / 30) ? 'on' : ''} />))}
          </div>
          <dl className="shot-facts">
            <div>
              <dt>Who</dt>
              <dd>
                {char ? char.name : 'Nobody in particular'}
                {''}
              </dd>
            </div>
            {form.mode !== 'text' && (<div>
                <dt>{form.mode === 'frames' ? 'Frames' : form.mode === 'continue' ? 'Source' : 'References'}</dt>
                <dd>{counts.length ? counts.map(([k, n]) => `${n} ${k}${n > 1 ? 's' : ''}`).join(', ') : <span className="pink">none yet</span>}</dd>
              </div>)}
            <div>
              <dt>Voice line</dt>
              <dd>{form.voiceLine ? base(form.voiceLine) : 'None'}</dd>
            </div>
            {r ? (<>
                <div>
                  <dt>{'Takes'}</dt>
                  <dd>
                    {r.previews} × {r.width}×{r.height} · {r.seconds} s
                  </dd>
                </div>
                {(<div>
                    <dt>Price</dt>
                    <dd>{noRoute ? '中转站里还没有这个模型' : (price ? costOf(relay, price) : '…')}</dd>
                  </div>)}
              </>) : null}
            <div>
              <dt>Quality</dt>
              <dd>{kl ? '1080p' : (hw ? `${form.tier} · ${form.audio ? 'with sound' : 'silent'}` : `${TIERS.find(([id]) => id === form.tier)?.[1]} · ${form.audio ? 'with sound' : 'silent'}`)}</dd>
            </div>
          </dl>
          {!r && planError && <p className="shot-card-error small">{planError}</p>}
          {errors.length > 0 && !anyway && (<button className="link-btn mono small go-anyway" onClick={() => setAnyway(true)}>
              Render anyway
            </button>)}
          {noRoute ? (<button className="btn btn-primary shot-card-go" onClick={() => openProviders(go, providersFor(form.engine)[0].id)}>
              去设置
            </button>) : (<>
              <button className="btn btn-primary shot-card-go" disabled={!canHunt} onClick={hunt}>
                {huntLabel}
              </button>
              <button className="btn shot-card-queue" disabled={!canHunt || queuing} onClick={addToQueue} title="Line it up: it starts when its turn comes, and you can write the next one now">
                {queuing ? 'Queuing…' : 'Add to queue'}
              </button>
            </>)}
        </aside>
      </div>

      {/* Narrow windows: the same, as a bar at the bottom of the window. */}
      <section className="go-dock create-dock">
        <div className="go-info">
          {r ? (<>
              <span className="mono">
                {`${r.previews} 条${'备选'}`} · {r.width} × {r.height} · {r.seconds} s · {sd ? `Seedance ${sdVersionOf(form.tier)}` : r.model}
                {''}
              </span>
              <span className="mono dim">{(noRoute ? '中转站里还没有这个模型' : (price ? costOf(relay, price) : '正在计算…'))}</span>
            </>) : (<span className="mono pink">{planError}</span>)}
        </div>
        {errors.length > 0 && !anyway && (<button className="link-btn mono small go-anyway" onClick={() => setAnyway(true)}>
            Render anyway
          </button>)}
        {noRoute ? (<button className="btn btn-primary" onClick={() => openProviders(go, providersFor(form.engine)[0].id)}>
            去设置
          </button>) : (<>
            <button className="btn btn-primary" disabled={!canHunt} onClick={hunt}>
              {huntLabel.split(' · ')[0]}
            </button>
            <button className="btn create-dock-queue" disabled={!canHunt || queuing} onClick={addToQueue} title="Line it up: it starts when its turn comes">
              {queuing ? 'Queuing…' : 'Add to queue'}
            </button>
          </>)}
      </section>
      {editItem && <MediaEditor item={editItem} shotAspect={form.aspect} hint={editing === 'voice' ? 'Keep just the line to lip-sync. Write the same words in the prompt.' : editHint[form.mode]} onApply={applyEdit} onClose={() => setEditing(null)} notify={notify} />}
    </div>)
}

// A model the relay doesn't have yet
function AddProvider({ model, go }) {
  return (<div className="notice add-provider">
      <p>
        中转站里还没有 {modelOf(model).name}。先在中转站上架，再到设置里点“保存并刷新模型”。
      </p>
      <div className="speak-line">
        <button className="btn btn-small btn-primary" onClick={() => openProviders(go)}>
          去设置
        </button>
      </div>
    </div>)
}

// The shot in its shape, with what it starts from inside: the first frame or picture, the source clip, or the
// character's face; the shape changes as the aspect does.
function ShotFrame({ aspect, media, mode, char, face, seconds }) {
  const [w, h] = aspect.split(':').map(Number)
  const pic = media.find((m) => m.kind === 'picture')
  const vid = media.find((m) => m.kind === 'video')
  const src = pic ? fileUrl(pic.path) : null
  return (<div className="shot-frame-wrap">
      <div className="shot-frame" style={{ aspectRatio: `${w} / ${h}`, '--ar': w / h }}>
        {src ? (<img src={src} alt="" />) : vid ? (<video src={`${fileUrl(vid.path)}#t=1`} muted preload="metadata" />) : face ? (<img className="face" src={fileUrl(face)} alt="" />) : (<span className="shot-frame-empty mono">{aspect}</span>)}
        {(() => {
          const tag = mode === 'frames' && pic ? 'First frame' : mode === 'continue' && vid ? 'Carries on' : char ? char.name.split(' ')[0] : null
          return tag && <span className="shot-frame-tag mono">{tag}</span>
        })()}
        <span className="shot-frame-len mono">{seconds} s</span>
      </div>
    </div>)
}

