import { useEffect, useMemo, useState } from 'react'
import { fileUrl } from './edit/model'
import { media } from '../media'
import { ART } from './Hero'
import Stage from './Stage'
import QuickBar from './AudioQuick'
import { sendIdea } from './PromptWriter'
import { toSets, Viewer } from './MediaLibrary'
import { Poster, Rail } from './PosterRails'
import Loading from './Loading'
import { askAgent, useAgentName } from './ChatPanel'
import { ask } from './Confirm'
import { FlowCard, Group, RunsLegend, StartChips } from './PageKit'
import { suggestions } from '../suggest'

// The home page (all-pages redesign, Matthew 2026-12-21 "lets build these into the new 1.3 update"): Waiting for you
// first (takes to pick, renders running, a project's next step, tonight's finals, each with one button, and nothing at
// all when nothing waits), then Start something as cards filtered by "I'm starting with", each saying what goes in,
// what comes out and what it runs on, then Recent and Your cast side by side as rows of posters (PosterRails.jsx).
// Start something: id (start(id)), name, page art, what it takes, in, out, runs (PageKit RUNS), its own runs words
const PAID = { runs: 'paid', runsLabel: '走中转站，先显示价格' }
const QUICK = [
  { id: 'shot', name: 'Shot', art: 'shots', starts: ['idea', 'picture', 'video', 'character'], input: 'An idea in words', output: '一段有画面、有声音的镜头', ...PAID, about: '用自己的话写一个想法，补成镜头提示词，再由视频模型拍出来。也可以从照片或视频开始。' },
  { id: 'picture', name: 'Picture', art: 'library', starts: ['idea', 'picture', 'character'], input: 'Words, or a picture to edit', output: 'New pictures', ...PAID, about: '用文字生成图片，或者放进一张图片修改。' },
  { id: 'film', name: 'Short film', art: 'projects', starts: ['idea'], input: 'An idea or a script', output: 'Scenes, takes and a rough cut', ...PAID, about: '把剧本拆成场景和镜头，逐个拍完，拼成粗剪。' },
  { id: 'videofix', name: '改视频', art: 'replace', starts: ['video', 'picture'], input: '一段视频或一张照片', output: '改好的新视频', ...PAID, about: '换人、换场景、去掉东西、放大、翻译配音，照片也能动起来。' },
  { id: 'edit', name: 'Edit', art: 'edit', starts: ['video'], input: 'Your renders and a song', output: 'A cut on a timeline', runs: 'free', about: 'Your renders, music and titles on a timeline, exported as one film.' },
  { id: 'music', name: 'Song', art: 'music', starts: ['idea'], input: 'A mood or lyrics', output: 'A song or a score', ...PAID, about: '写下心情或歌词，得到一首歌或一段配乐。' },
  { id: 'line', name: 'Voice line', art: 'lines', starts: ['idea', 'character'], input: 'Words and a character', output: 'The line in their voice', ...PAID, about: '写一句台词，用角色自己的声音说出来。' },
  { id: 'character', name: 'Character', art: 'characters', starts: ['picture', 'character'], input: 'A face, or a few photos', output: 'An actor who looks the same in every shot', ...PAID, about: '用几张照片或一段描述定下一个角色，以后每个镜头都是同一个人。' }
]
const STARTS = [
  ['idea', 'An idea'],
  ['picture', 'A picture'],
  ['video', 'A video'],
  ['character', 'A character']
]
const DASH_RUNS = { paid: '走中转站，按量扣费', free: '不花钱' }


const RECENT = 12
// Recent's sounds have no picture: their page's art stands in
const SOUND_ART = { music: 'music', voice: 'lines' }
const TYPE_WORD = { video: 'Video', image: 'Picture', music: 'Song', voice: 'Voice line' }
const fileSrc = (file) => (file.path ? fileUrl(file.path) : media(file.url))
const secs = (d) => (d ? (d >= 60 ? `${Math.floor(d / 60)}:${String(Math.round(d % 60)).padStart(2, '0')}` : `${Math.round(d)}s`) : null)
const day = (at) => (at ? new Date(at).toLocaleDateString() : '')

// Your recipes (recipes.js): requests that worked in the chat, saved by its agent when you asked ("save this as a
// recipe"). A click sends it to the chat again; × takes the button away.
export function Recipes({ notify }) {
  const [list, setList] = useState([])
  const agent = useAgentName()
  useEffect(() => {
    window.ivstudio.recipes.list().then(setList, () => {})
    return window.ivstudio.recipes.onChange(setList)
  }, [])
  if (!list.length) return null
  async function remove(r) {
    if (!(await ask({ title: `Remove “${r.name}”?`, message: 'The button goes from the Dashboard. You can ask the chat to save it again.', confirm: 'Remove it' }))) return
    try {
      setList(await window.ivstudio.recipes.remove(r.id))
    } catch (err) {
      notify(err.message)
    }
  }
  return (
    <div className="dash-recipes">
      <p className="mono small dim">Your recipes{agent ? ` · ${agent} makes them again` : ''}</p>
      <div className="recipe-row">
        {list.map((r) => (
          <span key={r.id} className="recipe">
            <button className="recipe-go" disabled={!agent} title={agent ? r.instruction : 'Install Claude or ChatGPT to use recipes'} onClick={() => askAgent({ text: r.instruction, about: `the recipe “${r.name}”`, say: `Make the recipe “${r.name}” again`, send: true })}>
              <span className="recipe-name">{r.name}</span>
              {r.note && <span className="small dim">{r.note}</span>}
            </button>
            <button className="lora-chip-x recipe-x" aria-label={`Remove the recipe ${r.name}`} onClick={() => remove(r)}>
              ×
            </button>
          </span>
        ))}
      </div>
    </div>
  )
}

export default function Dashboard(ctx) {
  const { characters, start, startShotWith, go, notify, info, openProject } = ctx
  const [idea, setIdea] = useState('')
  const [from, setFrom] = useState('any')
  const [items, setItems] = useState(null)
  const [edits, setEdits] = useState([])
  const [voices, setVoices] = useState([])
  const [work, setWork] = useState(null) // the shots' cast and the projects, for the box's ideas
  const [ready, setReady] = useState([])
  const [open, setOpen] = useState(null)
  useEffect(() => {
    window.ivstudio.library.all().then(setItems, (err) => (notify(err.message), setItems([])))
    window.ivstudio.edits.list().then(setEdits, () => {})
    window.ivstudio.voices.list().then(setVoices, () => {})
    window.ivstudio.characters.catalog().then(setReady, () => {})
    Promise.all([window.ivstudio.projects.list(), window.ivstudio.productions.list()]).then(([shots, films]) => setWork({ shots, films }), () => setWork({}))
  }, [])
  // what the empty box types: from the cast and the projects on this PC (suggest.js), nothing personal in Incognito
  const ideas = useMemo(() => (work ? suggestions({ characters: characters || [], ...work, incognito: !!info?.incognito }) : null), [work, characters, info?.incognito])
  const sets = items ? toSets(items).slice(0, RECENT) : []
  const face = (c) => c.picture || ready.find((r) => r.id === c.id)?.picture
  const voiceOf = (c) => voices.find((v) => v.id === c.voiceId)
  const startChips = [['any', 'Anything', QUICK.length], ...STARTS.map(([id, text]) => [id, text, QUICK.filter((q) => q.starts.includes(id)).length])]

  return (
    <div className="dashboard">
      <Stage effect="pulse" art="eye" title="助手" kicker="说出想做什么，助手替你写提示词、拍镜头、剪片子。" help="home">
        {/* straight into Create, where the prompt writer turns the words into a shot (PromptWriter sendIdea) */}
        <QuickBar
          label="What do you want to make?"
          placeholder="What do you want to make? A fox crossing a frozen lake at dawn…"
          value={idea}
          onChange={setIdea}
          typing={ideas}
          onTry={(s) => (s.film ? openProject(s.film) : setIdea(s.text))}
          goLabel="Make it"
          disabled={!idea.trim()}
          onGo={() => (start('shot'), sendIdea(idea, true), setIdea(''))}
        />
      </Stage>
      <Group id="dash-start" title="Start something" sub="Pick what you have. Each card says what goes in, what comes out and what it runs on." className="dash-start-group">
        <StartChips chips={startChips} value={from} onChange={setFrom} />
        <RunsLegend runs={DASH_RUNS} />
        <div className={`wf-cards ${from === 'any' ? 'look-bento' : 'look-rows'}`}>
          {QUICK.filter((q) => from === 'any' || q.starts.includes(from)).map((q) => (
            <FlowCard key={q.id} id={`dash-${q.id}`} art={ART[q.art]} name={q.name} input={q.input} output={q.output} runs={q.runs} runsLabel={q.runsLabel || DASH_RUNS[q.runs]} about={q.about} onOpen={() => start(q.id)} />
          ))}
        </div>
      </Group>

      <div className="proj-rails dash-rails">
        <Recipes notify={notify} />

        <div className="dash-two">
        <Rail label="Recent" className="dash-recent" more={['Everything in the Library', () => go('media')]}>
          {items === null && <Loading label="Loading your renders" />}
          {items && sets.length === 0 && <p className="dim dash-rail-empty">Nothing made yet. Start with a shot or a picture above.</p>}
          {sets.map((s, n) => {
            const c = s.cover
            const count = s.items.length
            return (
              <Poster
                key={s.key}
                n={n}
                video={c.type === 'video' ? fileSrc(c.file) : null}
                art={c.type === 'image' ? fileSrc(c.file) : SOUND_ART[c.type] ? ART[SOUND_ART[c.type]] : null}
                cover={c.type === 'image'}
                plus={[s.group || TYPE_WORD[c.type], count > 1 && `${count} ${c.type === 'image' ? 'pictures' : 'versions'}`].filter(Boolean).join(' · ')}
                name={s.name}
                sub={[c.tile || [c.detail, secs(c.duration)].filter(Boolean).join(' · ') || c.variant, day(s.at)].filter(Boolean).join(' · ')}
                title={s.name}
                onClick={() => setOpen([n, 0])}
              />
            )
          })}
        </Rail>
        {open && sets[open[0]] && <Viewer sets={sets} at={open} setAt={setOpen} onClose={() => setOpen(null)} onDeleted={() => (setOpen(null), notify('Deleted.', 'ok'), window.ivstudio.library.all().then(setItems, () => {}))} edits={edits} {...ctx} />}

        <Rail label="Your cast" className="dash-cast" more={['All characters', () => go('characters')]}>
          {characters.map((c, n) => {
            const v = voiceOf(c)
            return (
              <Poster
                key={c.id}
                n={n}
                art={face(c) ? fileUrl(face(c)) : ART.characters}
                cover={!!face(c)}
                aspect="3:4"
                plus={v ? `Voice · ${v.name}` : 'No voice yet'}
                name={c.name}
                sub="New shot with them"
                title={`A new shot with ${c.name}`}
                onClick={() => startShotWith(c.id)}
                corner={v ? { label: 'Say a line', icon: 'tune', onClick: () => start('line') } : null}
              />
            )
          })}
          <Poster n={characters.length} kind="new" art={ART.characters} icon="cast" plus="+ New" name="A character" sub={characters.length ? 'Design another actor.' : '用照片或描述做一个角色。'} onClick={() => start('character')} />
        </Rail>
        </div>
      </div>
    </div>
  )
}
