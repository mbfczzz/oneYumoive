import { openChoice } from '../../service/chatsteps'
import { useCallback, useEffect, useRef, useState } from 'react'
import { selectionFor } from './selection'
import { applyA11y } from './a11y'
import ChatPanel, { ChatButton, useChat, askAgent } from './components/ChatPanel'
import AgentPresence from './components/AgentPresence'
import { useAgentDone, useFollow } from './agentFollow'
import { sendIdea } from './components/PromptWriter'
import { spotTour } from './tours'
import { CharacterList, openCharacterProfile } from './components/Characters'
import { openItem } from './components/ToolItem'
import Create from './components/Create'
import ivMark from './assets/iv-mark.png'
import ivMarkClosed from './assets/iv-mark-closed.png'
import { ConfirmHost, ask } from './components/Confirm'
import { watchModals } from './modalFocus'
import VoiceTyping from './components/VoiceTyping'
import { BulkConfirmHost } from './components/MultiSelect'
import IncognitoIntro from './components/IncognitoIntro'
import { IncognitoIdleNotice } from './components/IncognitoLock'
import { useIncognitoNotices } from './components/IncognitoData'
import Library from './components/Library'
import { EditEditor, EditList } from './components/Edit'
import Settings from './components/Settings'
import { ShinobiList, ShinobiProject } from './components/Shinobi'
import Reel from './components/Reel'
import FrameRepairPage from './components/FrameRepairPage'
import MusicVideo from './components/MusicVideo'
import Anime from './components/Anime'
import VideoFix from './components/VideoFix'
import Keyframes from './components/Keyframes'
import Sequences from './components/Sequences'
import AnimalCam from './components/AnimalCam'
import Rebuild from './components/Rebuild'
import Sizzle from './components/Sizzle'
import Workflows from './components/Workflows'
import { LinesPage, VoicesPage } from './components/Voices'
import { MusicPage } from './components/Music'
import { SoundsPage } from './components/Sounds'
import AudioHome from './components/AudioHome'
import MediaLibrary from './components/MediaLibrary'
import Dashboard from './components/Dashboard'
import TourHost from './components/Tour'
import { ProjectPage, ProjectsList } from './components/Projects'
import SpacePage from './components/Space'
import Images from './components/Images'
import { CreateKind } from './components/CreateKit'
import Shot from './components/Shot'
import { NavIcon } from './components/NavIcons'
import { onTopBar } from './topbar'
import { reuseKind, reuseRun, runOf } from './libraryactions'
import RenderHub from './components/RenderHub'
import { setQuietHours, setRenderPrefs } from './renders'

// The sidebar's two halves, switched at its foot (Visual | Audio; the visual half's id is still 'video').
// Characters and Settings are in both; the Library (everything made, page 'media') sits above the switch and
// belongs to neither. Setup is a tab of Settings.
const SECTIONS = {
  video: [
    ['home', 'Dashboard'],
    ['create', 'Create'],
    ['projects', 'Projects'],
    ['library', 'Shots'],
    ['edits', 'Edit'],
    ['workflows', 'Workflows'],
    ['characters', 'Characters'],
    ['settings', 'Settings']
  ],
  audio: [
    ['audio', 'Audio'],
    ['voices', 'Voices'],
    ['lines', 'Lines'],
    ['music', 'Music'],
    ['sounds', 'Sounds'],
    ['characters', 'Characters'],
    ['settings', 'Settings']
  ]
}
const SUBPAGES = { settings: ['space'], library: ['shot'], projects: ['project'], edits: ['edit'], workflows: ['videofix', 'keyframes', 'sequences', 'sequence', 'animalcam', 'rebuild', 'sizzle', 'framerepair', 'anime', 'shinobi', 'shinobi-film', 'reel', 'musicvideo'] }
// pages that are a list with one open item, which is part of their address
const WITH_ITEMS = ['characters', 'keyframes', 'sequences', 'animalcam', 'rebuild', 'sizzle', 'musicvideo']
const savedSection = () => {
  try {
    return localStorage.getItem('iv.section') === 'audio' ? 'audio' : 'video'
  } catch {
    return 'video'
  }
}

export default function App() {
  const [section, setSection] = useState(savedSection)
  // Create makes a video (a shot) or an image; the choice is remembered
  const [createKind, setCreateKind] = useState(() => {
    try {
      return localStorage.getItem('iv.createKind') === 'image' ? 'image' : 'video'
    } catch {
      return 'video'
    }
  })
  const pickCreateKind = (kind) => {
    setCreateKind(kind)
    try {
      localStorage.setItem('iv.createKind', kind)
    } catch {}
  }
  const [page, setPage] = useState(() => (savedSection() === 'audio' ? 'audio' : 'home'))
  // The page's own width without its scrollbar (--page-w), for the tall banners that run edge to edge: 100vw can't
  // know whether the page has a scrollbar, and was 15 px too wide when it did.
  const pageWatch = useRef(null)
  const watchPage = useCallback((el) => {
    pageWatch.current?.disconnect()
    pageWatch.current = null
    if (!el) return
    const set = () => document.documentElement.style.setProperty('--page-w', `${el.clientWidth}px`)
    set()
    pageWatch.current = new ResizeObserver(set)
    pageWatch.current.observe(el)
  }, [])
  // the chat panel with the person's own agent (ChatPanel.jsx); open or closed is remembered
  const [chatStatus, reloadChat] = useChat()
  const [chatOpen, setChatOpen] = useState(() => {
    try {
      return false
    } catch {
      return false
    }
  })
  // the chat popped out into its own window (ChatWindow.jsx): the title-bar button brings that window forward
  const [chatPopped, setChatPopped] = useState(false)
  const poppedRef = useRef(false)
  poppedRef.current = chatPopped
  useEffect(() => {
    window.ivstudio.chat.popped().then(setChatPopped, () => {})
    const offPop = window.ivstudio.chat.onPopped((on) => setChatPopped(!!on))
    // put back in the app from its own window: the panel opens here
    const offDock = window.ivstudio.chat.onDocked(() => {
      poppedRef.current = false
      setChatPopped(false)
      toggleChat(true)
    })
    return () => (offPop(), offDock())
  }, [])
  const toggleChat = (on) => {
    if (on && poppedRef.current) {
      window.ivstudio.chat.popout().catch(() => {})
      return
    }
    setChatOpen(on)
    try {
      localStorage.setItem('iv.chatOpen', on ? '1' : '0')
    } catch {}
    if (on) reloadChat()
  }
  useEffect(() => watchModals(), [])
  // on a phone the assistant covers the page: Escape closes it (a pop-up, a tour or a menu in front goes first)
  useEffect(() => {
    if (!chatOpen || page === 'home') return
    const onEsc = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented || window.innerWidth > 900) return
      if (document.querySelector('.modal-backdrop,.tour,.cmp-menu,[role=menu],[role=listbox]')) return
      toggleChat(false)
    }
    window.addEventListener('keydown', onEsc)
    return () => window.removeEventListener('keydown', onEsc)
  }, [chatOpen, page])
  // a question from a button elsewhere ("Ask Claude Code to fix it", ChatPanel askAgent): open the chat and hand it over
  // (not on the assistant's own page: the report has just appeared there)
  const pageNow = useRef(page)
  pageNow.current = page
  useEffect(() => window.ivstudio.batches.onDone((b) => pageNow.current !== 'home' && notify(`${b.text}详情在助手的对话里。`, 'info')), [])
  const [chatAsk, setChatAsk] = useState(null)
  useEffect(() => {
    const onAsk = (e) => {
      // with the chat in its own window, the question goes there
      if (poppedRef.current) return void window.ivstudio.chat.forwardAsk(e.detail).catch(() => {})
      setChatAsk({ ...e.detail, at: Date.now() })
      toggleChat(true)
    }
    window.addEventListener('iv:ask', onAsk)
    // "show me where" from the chat (show_in_app): a one-step tour that goes to the page and lights the part up
    const offShow = window.ivstudio.chat.onShow((show) => {
      // one of the website's own pages (siteactions-main.js open_page)
      if (show?.site === 'logout') return void fetch('/api/logout', { method: 'POST', headers: { 'x-yy': '1' } }).finally(() => window.top.location.reload())
      if (typeof show?.site === 'string' && show.site.startsWith('#/')) return void (window.top.location.hash = show.site)
      const tour = spotTour(show || {})
      if (tour) window.dispatchEvent(new CustomEvent('iv:tour', { detail: tour }))
    })
    return () => (window.removeEventListener('iv:ask', onAsk), offShow())
  }, [])
  // a spoken line or a song on its way to Create's voice line (Lines or Music > Use in a shot)
  const [lineForCreate, setLineForCreate] = useState(null)
  const [pictureForImage, setPictureForImage] = useState(null)
  // the Library's Use these settings / Re-roll for a picture set: { set, reroll } (Images.jsx)
  const [againForImage, setAgainForImage] = useState(null)
  // a picture from Create -> Image on its way to a shot's first frame (Use in a shot)
  const [pictureForCreate, setPictureForCreate] = useState(null)
  // a character picked on the dashboard (New shot with them)
  const [characterForCreate, setCharacterForCreate] = useState(null)
  // a shot's run on its way back to Create to be edited and run again in the same shot
  const [runForCreate, setRunForCreate] = useState(null)
  const [projectId, setProjectId] = useState(null)
  const [productionId, setProductionId] = useState(null) // the open Project
  const [editId, setEditId] = useState(null)
  const [shinobiId, setShinobiId] = useState(null)
  const [characters, setCharacters] = useState([])
  const [info, setInfo] = useState(null)
  const [toast, setToast] = useState(null)
  const [jobs, setJobs] = useState({})
  const toastTimer = useRef(null)
  // The editor's full-screen workspace hides the title bar and sidebar; leaving the editor ends it.
  const [focus, setFocus] = useState(false)
  useEffect(() => {
    if (page !== 'edit' && focus) {
      setFocus(false)
      window.ivstudio.edits.fullScreen(false).catch(() => {})
    }
  }, [page])

  // go: what a click on the notice opens (without it, a click just puts the notice away)
  const notify = useCallback((text, kind = 'error', go = null) => {
    setToast({ text, kind, go: typeof go === 'function' ? go : null })
    clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(null), 7000)
  }, [])
  // Settings → Incognito: auto-delete and Shred notices
  useIncognitoNotices(notify)
  useEffect(() => {
    window.ivstudio.characters.list().then(setCharacters)
    window.addEventListener('yy:show', () => window.ivstudio.characters.list().then(setCharacters, () => {}))
    window.ivstudio.app.info().then(setInfo)
    return window.ivstudio.jobs.onUpdate((job) => setJobs((all) => ({ ...all, [job.id]: job })))
  }, [])


  // what's open on a page with a list (a character, a keyframe piece, a music video...): part of the address
  const [item, setItem] = useState(null)
  const followNext = useRef(null) // { page, swap, at } the assistant is taking this window there (agentFollow.js)
  const swapNext = useRef(false) // the open item turned out not to exist: the list takes its place in the history
  useEffect(() => {
    const on = (e) => setItem((x) => (x?.page === e.detail.page || e.detail.id ? e.detail : x))
    const gone = () => (swapNext.current = true)
    window.addEventListener('iv:item', on)
    window.addEventListener('iv:item-gone', gone)
    return () => (window.removeEventListener('iv:item', on), window.removeEventListener('iv:item-gone', gone))
  }, [])
  const openShinobi = (id) => {
    setShinobiId(id)
    setPage('shinobi-film')
  }
  const openCharacter = (id) => {
    openCharacterProfile(id)
    setItem({ page: 'characters', id })
    learnGo({ page: 'characters' })
  }

  // Back and forward through the pages seen (the title bar's arrows, Alt+Left / Alt+Right, a mouse's side
  // buttons). Each step keeps the page, its sidebar half and what it had open (a shot, a film, an edit...).
  const here = { page, section, projectId, productionId, editId, shinobiId }
  const nav = useRef({ stack: [], at: -1, moving: false })
  const [navAt, setNavAt] = useState({ back: false, forward: false })
  const sameStep = (a, b) => !!a && !!b && Object.keys(here).every((k) => a[k] === b[k])
  useEffect(() => {
    const h = nav.current
    if (h.moving) h.moving = false
    else if (!sameStep(h.stack[h.at], here)) {
      h.stack = [...h.stack.slice(0, h.at + 1), here].slice(-60)
      h.at = h.stack.length - 1
    }
    setNavAt({ back: h.at > 0, forward: h.at < h.stack.length - 1 })
  }, [page, section, projectId, productionId, editId, shinobiId])
  const step = (by) => {
    const h = nav.current
    const to = h.stack[h.at + by]
    if (!to) return
    h.at += by
    h.moving = true
    if (to.section !== section) {
      setSection(to.section)
      try {
        localStorage.setItem('iv.section', to.section)
      } catch {}
    }
    setProjectId(to.projectId)
    setProductionId(to.productionId)
    setEditId(to.editId)
    setShinobiId(to.shinobiId)
    setPage(to.page)
    if (sameStep(to, here)) h.moving = false
  }
  // Alt+Left / Alt+Right and a mouse's side buttons are the browser's own back and forward: the address follows each page

  // The sidebar folds to a strip of page icons (the title bar's sidebar button); remembered.
  const [navSmall, setNavSmall] = useState(() => {
    try {
      return localStorage.getItem('iv.navCollapsed') === '1'
    } catch {
      return false
    }
  })
  const foldNav = () =>
    setNavSmall((v) => {
      try {
        localStorage.setItem('iv.navCollapsed', v ? '0' : '1')
      } catch {}
      return !v
    })

  const switchSection = (next) => {
    if (next === section) return
    setSection(next)
    try {
      localStorage.setItem('iv.section', next)
    } catch {}
    if (page !== 'media' && !SECTIONS[next].some(([id]) => id === page || SUBPAGES[id]?.includes(page))) setPage(SECTIONS[next][0][0])
  }
  // Shots, Sequences and Edit are on the Video side; the Library and Music open them from anywhere
  const openShot = (id) => {
    setProjectId(id)
    switchSection('video')
    setPage('shot')
  }
  // a picture set from the render hub's reveal: Create → Image, with that set open (Images.jsx iv:image-show)
  const openImage = (setId) => {
    pickCreateKind('image')
    switchSection('video')
    setPage('create')
    if (setId) setTimeout(() => window.dispatchEvent(new CustomEvent('iv:image-show', { detail: { id: setId } })), 150)
  }
  // where the render hub's Open it goes: a page, and the item on it (tools that list several listen for iv:open-item)
  const openTarget = (t = {}) => {
    if (!t.page) return
    if (t.page === 'shot') return openShot(t.id)
    if (t.page === 'image') return openImage(t.id)
    if (t.page === 'project') return openProject(t.id)
    if (t.page === 'edit') return openEdit(t.id)
    const to = t.page === 'sequence' ? 'sequences' : t.page
    openItem({ page: to, id: t.id })
    if (to === 'characters') openCharacterProfile(null)
    if (WITH_ITEMS.includes(to)) setItem({ page: to, id: t.id || null })
    learnGo({ page: to, section: ['music', 'sounds', 'lines', 'voices'].includes(to) ? 'audio' : 'video' })
  }
  const openSequence = (id) => openTarget({ page: 'sequences', id })
  const openProject = (id) => {
    setProductionId(id)
    switchSection('video')
    setPage('project')
  }
  // The dashboard's quick-start cards, and "New shot" with one of the cast.
  const startTool = (id) => {
    const to = (sect, pg) => (switchSection(sect), setPage(pg))
    if (id === 'shot' || id === 'picture') return (pickCreateKind(id === 'shot' ? 'video' : 'image'), to('video', 'create'))
    if (id === 'music') return to('audio', 'music')
    if (id === 'line') return to('audio', 'lines')
    if (id === 'film') return to('video', 'projects')
    if (id === 'edit') return to('video', 'edits')
    if (id === 'videofix') return to('video', 'videofix')
    if (id === 'character') return to('video', 'characters')
  }
  const startShotWith = (characterId) => {
    setCharacterForCreate(characterId)
    startTool('shot')
  }
  const openEdit = (id) => {
    setEditId(id)
    switchSection('video')
    setPage('edit')
  }
  const pictureToShot = (file) => {
    setPictureForCreate(file)
    pickCreateKind('video')
    switchSection('video')
    setPage('create')
  }
  // prompt: a revised prompt (a take review's) to start from instead of the run's own
  const editRun = (run, project, prompt) => {
    setRunForCreate({ request: run.plan.request, asked: prompt ? { ...(run.plan.asked || {}), prompt } : run.plan.asked, projectId: project.id, projectName: project.name })
    pickCreateKind('video')
    switchSection('video')
    setPage('create')
  }
  // The Library's Use these settings and Re-roll (MediaLibrary.jsx): Create opens with how a shot or a picture set was
  // made, the same seed or (reroll) a new one. A shot goes through Edit run, so its takes land on the same shot.
  const reuseInCreate = async (item, { reroll = false } = {}) => {
    if (reuseKind(item) === 'shot') {
      const { project, jobs } = await window.ivstudio.projects.get(item.projectId)
      const run = runOf(jobs, item.jobId)
      if (!run) throw new Error('This version doesn’t have the settings it was made with.')
      return editRun(reuseRun(run, reroll), project)
    }
    if (reuseKind(item) === 'image') {
      setAgainForImage({ set: await window.ivstudio.images.get(item.imageId), reroll })
      pickCreateKind('image')
      switchSection('video')
      return setPage('create')
    }
    throw new Error('This wasn’t made in Create.')
  }
  // GitHub #35: a film shot opened in Create with everything Film it would send; Create renders into the shot's
  // own project, so the takes land back on the film's storyboard
  const filmShotToCreate = (r) => {
    setRunForCreate(r)
    pickCreateKind('video')
    switchSection('video')
    setPage('create')
  }
  // A new shot that starts where a finished version ends: Continue mode with the version as its source video, or
  // Frames mode with its last frame as the first frame. The run's character, LoRAs, shape, size and length come
  // along; the prompt starts empty, because it says what happens next (Write it for me looks at the last frame).
  const shotFromVersion = (run, how, file) => {
    const q = run.plan?.request || {}
    const media = how === 'continue' ? [{ kind: 'video', path: file }] : [{ kind: 'picture', path: file }]
    setRunForCreate({ request: { ...q, mode: how === 'continue' ? 'continue' : 'frames', media, prompt: '' }, asked: null, projectId: null, projectName: '', from: how })
    pickCreateKind('video')
    switchSection('video')
    setPage('create')
  }
  // a picture (a version's last frame) to change in Create -> Image's Edit
  const pictureToEdit = (file) => {
    setPictureForImage(file)
    pickCreateKind('image')
    switchSection('video')
    setPage('create')
  }
  // Go to a page from outside App's props (an iv:go event): the page, its sidebar half, and Create's switch and
  // mode (which reach Create and Image through the iv:learn event, once they've opened).
  const learnGo = (to) => {
    // a bare page name ('cloud') is a page too: reading .page off a string set the page to nothing (a blank page)
    if (typeof to === 'string') to = { page: to }
    if (!to?.page) return
    switchSection(to.section || 'video')
    if (to.create) pickCreateKind(to.create)
    setPage(to.page)
    if (to.mode) setTimeout(() => window.dispatchEvent(new CustomEvent('iv:learn', { detail: to })), 250)
  }
  useEffect(() => {
    const go = (e) => learnGo(e.detail)
    window.addEventListener('iv:go', go)
    return () => window.removeEventListener('iv:go', go)
  })
  const sendToCreate = (line) => {
    setLineForCreate(line)
    switchSection('video')
    setPage('create')
  }

  // what the top bar shows (Settings → Top bar, topbar.js)
  const [topBar, setTopBar] = useState(null)
  const bar = (id) => onTopBar(topBar, id)
  useEffect(() => {
    window.ivstudio.settings.get().then((s) => (applyA11y(s), setTopBar(s.topBar || null), setRenderPrefs(s), setQuietHours(s.quietHours), null), () => {})
    // Simple words (words.js), Settings → Accessibility (a11y.js) and Settings → Top bar, whenever the settings change
    // (Settings, Check my PC)
    const words = () => window.ivstudio.settings.get().then((s) => (applyA11y(s), setTopBar(s.topBar || null), setRenderPrefs(s), setQuietHours(s.quietHours)), () => {})
    window.addEventListener('iv:settings', words)
    return () => window.removeEventListener('iv:settings', words)
  }, [])
  // an open item says what it's called (the tab's title), or that it isn't there any more
  const [gone, setGone] = useState(null)
  const named = useCallback((page, id, name) => {
    // no return value: pages call this straight from an effect, which would take it for a clean-up
    // kept as well as announced: the site around this window may start listening only after the name was said
    if (name) window.dispatchEvent(new CustomEvent('yy:name', { detail: (window.__yyName = { page, id, name }) }))
  }, [])
  const missing = useCallback((id) => setGone(id), [])
  const ctx = { named, missing, characters, setCharacters, notify, openShot, openSequence, editRun, reuseInCreate, filmShotToCreate, openProject, openEdit, openCharacter, openShinobi, jobs, setJobs, info, go: setPage, sendToCreate, pictureToShot, shotFromVersion, pictureToEdit, focus, setFocus }
  // Incognito: a private set of everything made, switched by restarting (see main's BASE / DATA). The eye
  // art closes while it's on.
  const incognito = !!info?.incognito
  // Into Incognito: the themed intro (IncognitoIntro.jsx), which says what it is and lets the prompt writer be picked;
  // out of it: a plain confirm.
  const [incogIntro, setIncogIntro] = useState(false)
  async function switchIncognito() {
    if (!incognito) return setIncogIntro(true)
    const ok = await ask({ title: 'Leave Incognito?', message: 'IV Studio restarts into your normal shots, edits, songs and voices. Everything made in Incognito stays where it is, hidden, until you switch back.', confirm: 'Leave Incognito' })
    if (!ok) return
    try {
      await window.ivstudio.incognito.set(false)
    } catch (err) {
      notify(err.message)
    }
  }
  async function goIncognito() {
    try {
      await window.ivstudio.incognito.set(true)
    } catch (err) {
      notify(err.message)
      throw err
    }
  }

  // what the chat is told about the page (agentchat.js contextLine); with the chat in its own window, this page and
  // the selection on it (selection.js) go to the main process as they change, for messages sent from there
  const chatContext = { page, section, projectId: page === 'shot' ? projectId : null, productionId: page === 'project' ? productionId : null, editId: page === 'edit' ? editId : null, shinobiId: page === 'shinobi-film' ? shinobiId : null, characterId: page === 'characters' && item?.page === 'characters' ? item.id || null : null }
  const ctxKey = JSON.stringify(chatContext)
  document.documentElement.dataset.page = page
  // the assistant waits for the person: a question with options, or an Allow card. With the chat closed they are told,
  // and the chat's button (here and in the site's header) keeps a dot until it is answered
  const entries = chatStatus?.chat?.entries
  const choice = openChoice(entries)
  const asksYou = choice || (chatStatus?.chat?.busy && entries?.some((x) => x.kind === 'ask' && !x.answer)) ? `${chatStatus.chat.id}:${choice ? entries.indexOf(choice) : entries.findLastIndex((x) => x.kind === 'ask' && !x.answer)}` : ''
  const askedBefore = useRef(null) // null until the chat is known: a question from before is not news
  useEffect(() => {
    if (!chatStatus) return
    const news = askedBefore.current !== null && asksYou && asksYou !== askedBefore.current
    askedBefore.current = asksYou
    window.__yyAsks = !!asksYou
    window.dispatchEvent(new CustomEvent('yy:asks'))
    if (news && !chatOpen && !chatPopped && page !== 'home') notify(choice ? `助手有个问题等你选：${choice.question}` : '助手有一步要你同意才能做。', 'info', () => toggleChat(true))
  }, [asksYou, !chatStatus])
  // the assistant's page is the chat itself; it closes again on the way out, unless it is working
  const chatPage = useRef(false)
  useEffect(() => {
    if (page === 'home') return (chatPage.current = true), toggleChat(true)
    // (on a phone the panel would cover the page they went to: a question waits behind the button's dot there)
    if (chatPage.current && !chatStatus?.chat?.busy && !(asksYou && window.innerWidth > 900)) toggleChat(false)
    chatPage.current = false
  }, [page])
  const firstPage = useRef(true)
  const itemId = (item?.page === page && item.id) || null
  // Following the assistant (agentFollow.js): while it works, this window goes where its steps happen
  const follow = useFollow({
    open: chatOpen && !chatPopped,
    busy: !!chatStatus?.chat?.busy,
    where: () => ({ page: page === 'characters' && itemId ? 'character' : page, id: { shot: projectId, project: productionId, edit: editId, 'shinobi-film': shinobiId }[page] || itemId }),
    // n: how many places the assistant has taken this window to in this turn so far. After the first, a new place
    // takes the last one's entry in the browser's history instead of adding one, so Back goes to where the person was.
    go: (place, n, still = () => true) => {
      const open = () => {
        if (!still()) return // the person took over while the list was read
        followNext.current = { page: place.page, swap: n > 0, at: Date.now() }
        if (place.page === 'character') openCharacter(place.id)
        else if (place.page === 'shinobi-film') openShinobi(place.id)
        else openTarget({ page: place.page, id: place.id })
      }
      // a character made a moment ago: the list is read first, so their page opens instead of "not found"
      if (place.page === 'character' && !characters.some((c) => c.id === place.id)) return void window.ivstudio.characters.list().then(setCharacters, () => {}).finally(open)
      open()
    }
  })
  // a character the assistant made or changed: the list in this window is read again
  useAgentDone(() => window.ivstudio.characters.list().then(setCharacters, () => {}))
  // a link in the chat (a shot, an edit, a page): the person went there themselves, so the assistant doesn't pull
  // them away again in this turn
  const byHand = (fn) => (...a) => (follow.took(), fn(...a))
  window.__yyIncognito = switchIncognito
  window.__yyOpen = (to) => {
    // the person went somewhere from the site's own menu while the assistant works: the window stops following it
    if (to.page !== 'chat') (follow.took(), (followNext.current = null))
    if (to.page === 'character') return openCharacter(to.id)
    if (to.page === 'shinobi-film') return openShinobi(to.id)
    if (to.page === 'home') return (switchSection('video'), setPage('home'))
    if (to.page === 'chat') return to.text ? askAgent({ text: to.text, send: true }) : toggleChat(to.flip ? !chatOpen : true)
    if (to.idea) return (startTool('shot'), sendIdea(to.idea, true))
    if (to.create) pickCreateKind(to.create)
    openTarget(to)
  }
  useEffect(() => {
    const id = Object.entries(chatContext).find(([k, v]) => k.endsWith('Id') && v)?.[1] || itemId
    // kept as well as announced, like the name: the site may start listening after the first page was reported
    const shown = page === 'characters' && id ? 'character' : page
    // the assistant's doing, if this is the place it was going to (a picture opens on the create page); the site keeps
    // its menu and the history in step
    const led = followNext.current
    const follows = led && Date.now() - led.at < 4000 && [shown, page, page === 'create' ? 'image' : ''].includes(led.page) ? (led.swap ? 'swap' : 'push') : null
    if (follows) followNext.current = null
    window.dispatchEvent(new CustomEvent('yy:page', { detail: (window.__yyPage = { page: shown, id, create: createKind, first: firstPage.current, swap: swapNext.current, follow: follows }) }))
    firstPage.current = swapNext.current = false
  }, [ctxKey, createKind, itemId])
  useEffect(() => {
    if (!chatPopped) return
    const push = () => window.ivstudio.chat.setContext({ ...chatContext, selection: selectionFor(chatContext.page) }).catch(() => {})
    push()
    window.addEventListener('iv:selection', push)
    return () => window.removeEventListener('iv:selection', push)
  }, [ctxKey, chatPopped])
  // a link in the chat or its Activity tab (ActivityLog.jsx openOf), here or from the chat's own window
  const openRef = (kind, id) => {
    if (kind === 'shot') return openShot(id)
    if (kind === 'edit') return openEdit(id)
    if (kind === 'film') return openProject(id)
    if (kind === 'shots') return (switchSection('video'), setPage('library'))
    if (kind === 'images') return (pickCreateKind('image'), switchSection('video'), setPage('create'))
    if (['music', 'lines', 'voices'].includes(kind)) return (switchSection('audio'), setPage(kind))
    // the chat's model picker: Agent settings…, or one card there (Providers, for an OpenRouter key)
    if (kind === 'settings') {
      setPage('settings')
      if (id) setTimeout(() => window.dispatchEvent(new CustomEvent('iv:set-open', { detail: id })), 500)
      return
    }
  }
  const openRefNow = useRef(openRef)
  openRefNow.current = openRef
  useEffect(() => window.ivstudio.chat.onOpenInApp((w) => w?.kind && openRefNow.current(w.kind, w.id)), [])
  const openId = Object.entries(chatContext).find(([k, v]) => k.endsWith('Id') && v)?.[1] || null
  const lost = gone && gone === openId
  const lostTo = { shot: ['library', '全部镜头'], project: ['projects', '全部项目'], edit: ['edits', '全部剪辑'], 'shinobi-film': ['shinobi', '全部短片'] }[page]
  return (
    <div className={`app ${incognito ? 'incognito' : ''} ${focus && page === 'edit' ? 'app-focus' : ''} ${info?.platform === 'darwin' ? 'mac' : ''} ${chatOpen && !chatPopped ? 'chat-on' : ''} ${navSmall ? 'nav-collapsed' : ''}`}>
      <header className="titlebar">
        <img className="brand-logo" src={incognito ? ivMarkClosed : ivMark} alt="" />
        <div className="nav-arrows">
          <button className="nav-arrow" onClick={foldNav} aria-label={navSmall ? 'Show the sidebar' : 'Collapse the sidebar'} aria-pressed={navSmall} title={navSmall ? 'Show the sidebar' : 'Collapse the sidebar'}>
            <NavIcon id="sidebar" className="nav-arrow-icon" />
          </button>
          {bar('arrows') && (
            <>
              <button className="nav-arrow" onClick={() => step(-1)} disabled={!navAt.back} aria-label="Back" title="Back (Alt+Left)">
                <NavIcon id="back" className="nav-arrow-icon" />
              </button>
              <button className="nav-arrow" onClick={() => step(1)} disabled={!navAt.forward} aria-label="Forward" title="Forward (Alt+Right)">
                <NavIcon id="forward" className="nav-arrow-icon" />
              </button>
            </>
          )}
        </div>
        {bar('brand') && (
          <>
            <span className="mono brand-text">Infinite Variance</span>
            <span className="mono dim brand-text">/ Studio</span>
          </>
        )}
        {info?.testCopy && (
          <span className="mono test-copy">
            Test copy<span className="test-copy-more"> · separate data</span>
          </span>
        )}
        {info && (bar('incognito') || incognito) && (
          <button className={`incognito-switch mono ${incognito ? 'on' : ''}`} aria-pressed={incognito} onClick={switchIncognito} title={incognito ? 'Leave Incognito (restarts IV Studio)' : 'Go Incognito: a private space (restarts IV Studio)'}>
            {/* the IV eye: open in the normal space, shut in Incognito */}
            <svg className="incognito-eye" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {incognito ? (
                <>
                  <path d="M2.5 10.5c2.6 3.4 5.8 5 9.5 5s6.9-1.6 9.5-5" />
                  <path d="M5.5 13.6l-1.6 2.2M9.4 15.2l-.7 2.6M14.6 15.2l.7 2.6M18.5 13.6l1.6 2.2" />
                </>
              ) : (
                <>
                  <path d="M2.5 12S6 5.8 12 5.8 21.5 12 21.5 12 18 18.2 12 18.2 2.5 12 2.5 12z" />
                  <circle cx="12" cy="12" r="3.2" />
                  <circle cx="12" cy="12" r="0.9" fill="currentColor" stroke="none" />
                </>
              )}
            </svg>
            <span className="incognito-label">Incognito</span>
            <span className="incognito-state">{incognito ? 'On' : 'Off'}</span>
          </button>
        )}
        {(bar('chat') || (chatOpen && !chatPopped)) && <ChatButton open={chatOpen && !chatPopped} popped={chatPopped} busy={!!chatStatus?.chat?.busy} waiting={!!asksYou && !chatOpen} onClick={() => toggleChat(!chatOpen)} />}
      </header>
      <nav className="nav">
        {SECTIONS[section].map(([id, label], i) => (
          <button key={id} className={`nav-item ${page === id || SUBPAGES[id]?.includes(page) ? 'on' : ''}`} onClick={() => setPage(id)} title={navSmall ? label : undefined} aria-label={navSmall ? label : undefined}>
            <NavIcon id={id} />
            <span className="mono dim nav-num">{String(i + 1).padStart(2, '0')}</span>
            <span className="nav-label">{label}</span>
          </button>
        ))}
        <div className="nav-foot mono">
          <button className={`nav-library ${page === 'media' ? 'on' : ''}`} onClick={() => setPage('media')} title={navSmall ? 'Library' : undefined} aria-label={navSmall ? 'Library' : undefined}>
            <NavIcon id="media" />
            <span className="nav-label">Library</span>
          </button>
          <div className="section-switch" role="tablist" aria-label="Visual or audio">
            {['video', 'audio'].map((id) => (
              <button key={id} role="tab" aria-selected={section === id} className={section === id ? 'on' : ''} onClick={() => switchSection(id)} title={navSmall ? (id === 'video' ? 'Visual' : 'Audio') : undefined} aria-label={id === 'video' ? 'Visual' : 'Audio'}>
                <NavIcon id={id === 'video' ? 'visual' : 'audio'} />
                <span className="nav-label">{id === 'video' ? 'Visual' : 'Audio'}</span>
              </button>
            ))}
          </div>
        </div>
      </nav>
      {/* keyed by page: each page change remounts it, so the themed page-in animation plays (studio.css .page-anim) */}
      <main key={page} ref={watchPage} className={`page page-anim ${page === 'edit' ? 'page-editor' : ''}`}>
        {lost && lostTo && (
          <div className="yy-lost">
            <h1>找不到这个内容</h1>
            <p>它可能已经删除，或者地址写错了。</p>
            <button className="btn btn-primary" onClick={() => setPage(lostTo[0])}>
              {lostTo[1]}
            </button>
          </div>
        )}
        {page === 'home' && <Dashboard {...ctx} start={startTool} startShotWith={startShotWith} />}
        {page === 'create' &&
          (createKind === 'image' ? (
            <Images {...ctx} kindSwitch={<CreateKind kind={createKind} onKind={pickCreateKind} />} incomingPicture={pictureForImage} clearIncomingPicture={() => setPictureForImage(null)} incomingAgain={againForImage} clearIncomingAgain={() => setAgainForImage(null)} />
          ) : (
            <Create {...ctx} kindSwitch={<CreateKind kind={createKind} onKind={pickCreateKind} />} incomingLine={lineForCreate} clearIncomingLine={() => setLineForCreate(null)} incomingPicture={pictureForCreate} clearIncomingPicture={() => setPictureForCreate(null)} incomingCharacter={characterForCreate} clearIncomingCharacter={() => setCharacterForCreate(null)} incomingRun={runForCreate} clearIncomingRun={() => setRunForCreate(null)} />
          ))}
        {page === 'audio' && <AudioHome {...ctx} />}
        {page === 'voices' && <VoicesPage {...ctx} />}
        {page === 'lines' && <LinesPage {...ctx} />}
        {page === 'music' && <MusicPage {...ctx} />}
        {page === 'sounds' && <SoundsPage {...ctx} />}
        {page === 'media' && <MediaLibrary {...ctx} />}
        {page === 'library' && <Library {...ctx} />}
        {!lost && page === 'shot' && projectId && <Shot key={projectId} projectId={projectId} {...ctx} />}
        {page === 'projects' && <ProjectsList {...ctx} />}
        {!lost && page === 'project' && productionId && <ProjectPage key={productionId} productionId={productionId} {...ctx} />}
        {page === 'edits' && <EditList {...ctx} />}
        {!lost && page === 'edit' && editId && <EditEditor key={editId} editId={editId} {...ctx} />}
        {page === 'workflows' && <Workflows {...ctx} />}
        {page === 'reel' && <Reel {...ctx} />}
        {page === 'framerepair' && <FrameRepairPage {...ctx} />}
        {page === 'musicvideo' && <MusicVideo {...ctx} />}
        {page === 'anime' && <Anime {...ctx} />}
        {page === 'keyframes' && <Keyframes {...ctx} />}
        {['sequences', 'sequence'].includes(page) && <Sequences {...ctx} />}
        {page === 'animalcam' && <AnimalCam {...ctx} />}
        {page === 'rebuild' && <Rebuild {...ctx} />}
        {page === 'sizzle' && <Sizzle {...ctx} />}
        {page === 'videofix' && <VideoFix {...ctx} />}
        {page === 'shinobi' && <ShinobiList {...ctx} />}
        {!lost && page === 'shinobi-film' && shinobiId && <ShinobiProject key={shinobiId} projectId={shinobiId} {...ctx} />}
        {page === 'characters' && <CharacterList {...ctx} startShotWith={startShotWith} />}
        {page === 'space' && <SpacePage {...ctx} />}
        {page === 'settings' && <Settings {...ctx} />}
      </main>
      <AgentPresence name={chatStatus?.agentName || '助手'} />
      {chatOpen && !chatPopped && (
        <ChatPanel
          status={chatStatus}
          reload={reloadChat}
          onClose={() => toggleChat(false)}
          context={chatContext}
          go={byHand(setPage)}
          notify={notify}
          ask={chatAsk}
          clearAsk={() => setChatAsk(null)}
          openShot={byHand(openShot)}
          openRef={byHand(openRef)}
        />
      )}
      <ConfirmHost />
      <VoiceTyping notify={notify} />
      <BulkConfirmHost />
      <IncognitoIntro open={incogIntro} onClose={() => setIncogIntro(false)} onGo={goIncognito} />
      {/* leave when idle: the 30 second notice with Stay (Settings → Incognito lock) */}
      {incognito && <IncognitoIdleNotice />}
      <TourHost />
      <RenderHub hideTray={page === 'home'} openShot={openShot} openImage={openImage} openTarget={openTarget} notify={notify} />
      {toast && (
        <div className={`toast ${toast.kind}`} role={toast.go ? 'button' : undefined} onClick={() => (toast.go?.(), setToast(null))}>
          {toast.text}
        </div>
      )}
    </div>
  )
}
