import { useEffect, useState } from 'react'
import { fileUrl } from './edit/model'
import { DropZone, Step, Summary, SummaryDock, SummaryFrame, ToolFlow, ToolShelf, ShelfTile } from './FlowKit'
import Stage from './Stage'
import TileDelete from './TileDelete'
import ChangeFields, { changeReady } from './ChangeFields'
import { track } from '../renders'
import { askFilm, askTool, filmModel, NO_FILM, relayApi, soundPoints, useRelayTools } from '../relayRun'

// 2k, 4k read as 2K, 4K
const big = (t) => (/^\d+k$/.test(t || '') ? t.toUpperCase() : t)
import { editPoints, editPrompt, PHOTO_MOVES, upscalePoints, VIDEO_EDITS } from '../../../service/videoedits'

// 改视频: a video (or a photo) you have, changed by the relay's models. Four jobs on one page: change what's in it,
// make it larger or smoother, give it new sound, or bring a photo to life. Results are kept below, in Shots and in the
// Library. The work is Studio.relayVideo (service/studio.js); photos are ordinary shots.
const JOBS = [
  ['change', '改画面', '换人、换场景、换物件、去掉东西、变夜晚'],
  ['upscale', '放大和补帧', '放大到 1080p、2K 或 4K，动作更顺'],
  ['sound', '换声音', '翻译成另一种语言，或配新的声音'],
  ['photo', '照片动起来', '一张照片变成一段视频，两张照片变成过渡']
]
const LANGS = [['zh', '中文'], ['en', '英语'], ['ja', '日语'], ['ko', '韩语'], ['es-MX', '西班牙语（拉美）'], ['es-ES', '西班牙语（欧洲）'], ['fr', '法语'], ['de', '德语'], ['pt-BR', '葡萄牙语（巴西）'], ['it', '意大利语'], ['ru', '俄语'], ['ar', '阿拉伯语'], ['hi', '印地语'], ['th', '泰语'], ['vi', '越南语'], ['id', '印尼语'], ['ms', '马来语'], ['tr', '土耳其语'], ['pl', '波兰语'], ['nl', '荷兰语']]
const VIDEO = /\.(mp4|mov|m4v|webm)$/i
const PICTURE = /\.(png|jpe?g|webp)$/i
const base = (p) => String(p || '').split(/[\\/]/).pop()
const pick = async (kind) => {
  const files = await window.ivstudio.files.pick(kind)
  return (Array.isArray(files) ? files : files ? [files] : []).map((f) => f.path || f)
}
const STATUS = { queued: ['run', '排队中'], running: ['run', '生成中'], in_progress: ['run', '生成中'], success: ['done', '已完成'], error: ['next', '没有做成'], cancelled: ['next', '已取消'] }

// a file handed over from another page ({ file, job }), read once when this page opens
let handed = null
export const openVideoFix = (go, next) => ((handed = next), go('videofix'), window.dispatchEvent(new CustomEvent('iv:videofix')))

export default function VideoFix({ notify, go, openEdit, openShot, characters = [], jobs: live = {} }) {
  const tools = useRelayTools()
  const [job, setJob] = useState('change')
  const [file, setFile] = useState(null)
  const [info, setInfo] = useState(null)
  const [from, setFrom] = useState(0)
  const [to, setTo] = useState(0)
  const [kind, setKind] = useState('person')
  const [words, setWords] = useState('')
  const [pictures, setPictures] = useState([])
  const [tier, setTier] = useState(null)
  const [fps, setFps] = useState('')
  const [way, setWay] = useState('translate')
  const [language, setLanguage] = useState('en')
  const [voice, setVoice] = useState(null)
  const [photos, setPhotos] = useState([])
  const [move, setMove] = useState('orbit')
  const [seconds, setSeconds] = useState(5)
  const [aspect, setAspect] = useState('16:9')
  const [runs, setRuns] = useState([])
  const [recent, setRecent] = useState([])
  const [busy, setBusy] = useState(false)
  const load = () => relayApi().runs().then(setRuns, () => {})
  useEffect(() => {
    load()
    window.ivstudio.library
      .all()
      .then((l) => setRecent((l || []).filter((i) => i.type === 'video' && VIDEO.test(i.file?.path || '')).sort((a, b) => String(b.at || '').localeCompare(String(a.at || ''))).slice(0, 8)))
      .catch(() => {})
    const take = () => {
      if (!handed) return
      if (handed.job) setJob(handed.job)
      if (handed.file) choose(handed.file)
      handed = null
    }
    take()
    window.addEventListener('iv:videofix', take)
    return () => window.removeEventListener('iv:videofix', take)
  }, [])
  // a run that finished elsewhere (the tray polls it) is read again here
  const going = runs.filter((r) => !['success', 'error', 'cancelled'].includes(r.status))
  useEffect(() => {
    if (!going.length) return
    const t = setInterval(load, 5000)
    return () => clearInterval(t)
  }, [going.length])
  const doneKey = going.map((r) => `${r.id}:${live[r.id]?.status || ''}`).join()
  useEffect(() => {
    if (going.some((r) => ['success', 'error', 'cancelled'].includes(live[r.id]?.status))) load()
  }, [doneKey])

  async function choose(f) {
    if (PICTURE.test(f)) return setJob('photo'), setPhotos((p) => [...p, f].slice(-2))
    if (!VIDEO.test(f)) return notify('这里收 MP4、MOV、WebM 视频，或者 PNG、JPG 照片。')
    if (job === 'photo') setJob('change')
    try {
      const i = await window.ivstudio.media.probe(f)
      setFile(f)
      setInfo(i)
      setFrom(0)
      setTo(+(i.duration || 0).toFixed(2))
    } catch (err) {
      notify(err.message)
    }
  }
  const dropped = (paths) => paths.slice(0, 2).forEach(choose)
  const add = async () => (await pick(job === 'photo' ? 'picture' : 'video')).slice(0, job === 'photo' ? 2 : 1).forEach(choose)

  const e = tools?.edit
  const u = tools?.upscale
  const len = Math.max(0, to - from)
  const size = (job === 'upscale' ? u : e)?.tiers || []
  const at = size.includes(tier) ? tier : job === 'upscale' ? (size.includes('1080p') ? '1080p' : size[0]) : size.includes('720p') ? '720p' : size[0]
  const problem = !tools
    ? '正在读取中转站的模型…'
    : job === 'photo'
      ? !filmModel(tools) ? NO_FILM : !photos.length ? '先加一张照片' : null
      : job === 'change' && !e.ready ? e.detail
        : job === 'upscale' && !u.ready ? u.detail
          : job === 'sound' && way === 'translate' && !tools.translate ? '中转站里没有能翻译配音的声音模型（Seed Audio 1.5）。'
            : !file ? '先选一段视频'
              : len < 0.5 ? '至少选半秒'
                : job === 'change' && len > e.max + 0.05 ? `${e.model} 一次最多改 ${e.max} 秒，把起止时间缩短一些`
                  : job === 'sound' && len > 360 ? '换声音一次最多 6 分钟'
                    : job === 'change' ? changeReady(kind, words, pictures)
                      : job === 'sound' && way === 'say' && !words.trim() ? '先写清楚要什么声音' : null

  async function run() {
    setBusy(true)
    try {
      let call
      if (job === 'photo') {
        const spend = await askFilm({ seconds: [seconds], what: '视频' })
        if (!spend) return
        const m = PHOTO_MOVES.find(([id]) => id === move)
        const prompt = photos.length > 1 ? `从第一张画面自然地变化到第二张画面，中间没有剪辑。${words.trim()}` : `${m[2]}人物长相、服装和场景跟照片一致。${words.trim()}`
        call = relayApi().photo({ projectName: `照片动起来 · ${base(photos[0]).replace(/\.[^.]+$/, '').slice(0, 30)}`, prompt, pictures: photos, seconds, aspect, spend })
      } else {
        const title = job === 'change' ? `${VIDEO_EDITS[kind].label}？` : job === 'upscale' ? `放大到 ${big(at)}？` : way === 'translate' ? '翻译配音？' : '换成新的声音？'
        const spend = await askTool({ title, model: job === 'change' ? e.model : job === 'upscale' ? u.model : 'Seed Audio 1.5', detail: `${base(file)}，${len.toFixed(1)} 秒`, points: job === 'change' ? editPoints(tools, at, len) : job === 'upscale' ? upscalePoints(u, at, len) : soundPoints(tools) })
        if (!spend) return
        const cut = { file, from: Number(from), to: Number(to), spend }
        call =
          job === 'change'
            ? relayApi().video({ ...cut, tool: 'edit', label: VIDEO_EDITS[kind].label, prompt: editPrompt(kind, words), pictures: VIDEO_EDITS[kind].picture ? pictures : [], tier: at })
            : job === 'upscale'
              ? relayApi().video({ ...cut, tool: 'upscale', label: `放大到 ${big(at)}`, tier: at, fps: fps || null })
              : relayApi().video({ ...cut, tool: 'dub', label: way === 'translate' ? `翻译成${LANGS.find(([id]) => id === language)[1]}` : '新的声音', ...(way === 'translate' ? { language } : { prompt: voice ? `${words}\n说话人用 @audio_file_1 的音色。` : words, sounds: voice ? [voice] : [] }) })
      }
      await track(call, { open: { page: 'videofix' }, what: 'video' })
      notify('已经提交，做好会出现在下面，也会进媒体库。', 'info')
      await load()
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy(false)
    }
  }
  const toEdit = async (r) => {
    try {
      const x = await window.ivstudio.library.toEdit({ file: { path: r.file }, label: r.name, type: 'video' })
      openEdit(x.id)
    } catch (err) {
      notify(err.message)
    }
  }
  const name = JOBS.find(([id]) => id === job)[1]
  const facts = [
    [job === 'photo' ? '照片' : '视频', job === 'photo' ? (photos.length ? photos.map(base).join('、') : '还没有选') : file ? base(file) : '还没有选'],
    ['时长', job === 'photo' ? `${seconds} 秒` : file ? `${len.toFixed(1)} 秒` : '—'],
    ['用', job === 'photo' ? filmModel(tools)?.model || '—' : job === 'change' ? e?.model || '—' : job === 'upscale' ? u?.model || '—' : 'Seed Audio 1.5'],
    ['原片', '不会改动']
  ]
  const action = { label: busy ? '正在提交…' : `开始${name}`, disabled: !!problem || busy, onClick: run }
  const picked = job === 'photo' ? photos[0] : file
  return (
    <div className="videofix create-v2 flow-page">
      <Stage compact effect="film" art="replace" title="改视频" kicker="换人、换场景、放大、换声音，照片也能动起来" back={{ label: '工具', onClick: () => go('workflows') }}>
        <ToolFlow input="一段视频或一张照片" output="改好的新视频，原片不动" runs="paid" />
      </Stage>
      <div className="create-layout">
        <div className="create-steps">
          <Step n={1} title="要做什么">
            <div className="change-kinds" role="radiogroup" aria-label="要做什么">
              {JOBS.map(([id, label, about]) => (
                <button key={id} role="radio" aria-checked={job === id} className={`change-kind ${job === id ? 'on' : ''}`} onClick={() => setJob(id)}>
                  <b>{label}</b>
                  <span className="small dim">{about}</span>
                </button>
              ))}
            </div>
          </Step>
          <Step n={2} title={job === 'photo' ? '照片' : '视频'} sub={job === 'photo' ? '一张：照片动起来。两张：从第一张变到第二张。' : '只处理选中的这几秒。'}>
            <DropZone onFiles={dropped} filled={!!picked} empty={job === 'photo' ? '把照片拖到这里' : '把视频拖到这里'}>
              {job === 'photo' && photos.length > 0 && (
                <div className="change-row">
                  {photos.map((p) => (
                    <span key={p} className="change-pic large">
                      <img src={fileUrl(p)} alt="" />
                      <button className="lora-chip-x" aria-label="拿掉这张照片" onClick={() => setPhotos(photos.filter((x) => x !== p))}>
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
              {job !== 'photo' && file && (
                <div className="fr-page-pick">
                  <video src={`${fileUrl(file)}#t=0.1`} controls preload="metadata" />
                  <div className="gen-range mono">
                    <input type="number" step="0.1" min={0} max={to} value={from} aria-label="从第几秒" onChange={(ev) => setFrom(ev.target.value)} />
                    <span>到</span>
                    <input type="number" step="0.1" min={from} max={info?.duration} value={to} aria-label="到第几秒" onChange={(ev) => setTo(ev.target.value)} />
                    <span className="dim">秒，共 {len.toFixed(1)} 秒</span>
                  </div>
                </div>
              )}
              <div className="media-actions">
                <button className="btn btn-small" onClick={add}>
                  {picked && job !== 'photo' ? 'Pick another video' : job === 'photo' ? '+ 照片' : '+ A video from this PC'}
                </button>
              </div>
            </DropZone>
            {job !== 'photo' && !file && recent.length > 0 && (
              <>
                <p className="small dim fr-page-recent-head">Or one of your newest renders:</p>
                <div className="fr-page-recent">
                  {recent.map((i) => (
                    <button key={i.key} className="fr-page-tile" onClick={() => choose(i.file.path)} title={i.label}>
                      <video src={`${fileUrl(i.file.path)}#t=0.5`} muted preload="metadata" />
                      <span className="small">{i.label}</span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </Step>
          <Step n={3} title={name}>
            {job === 'change' && <ChangeFields kind={kind} setKind={(k) => (setKind(k), setPictures([]))} words={words} setWords={setWords} pictures={pictures} setPictures={setPictures} characters={characters} />}
            {job === 'sound' && (
              <>
                <div className="segmented">
                  <button className={way === 'translate' ? 'on' : ''} onClick={() => setWay('translate')}>
                    翻译配音
                  </button>
                  <button className={way === 'say' ? 'on' : ''} onClick={() => setWay('say')}>
                    按描述配音
                  </button>
                </div>
                {way === 'translate' ? (
                  <label className="create-field">
                    <span className="create-label">翻译成</span>
                    <select value={language} onChange={(ev) => setLanguage(ev.target.value)}>
                      {LANGS.map(([id, label]) => (
                        <option key={id} value={id}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <>
                    <label className="create-field">
                      <span className="create-label">要什么声音：台词、语气、音乐、环境声</span>
                      <textarea className="prompt" rows={4} value={words} placeholder="女人小声说：“别回头。”远处有雨声，没有音乐。" onChange={(ev) => setWords(ev.target.value)} />
                    </label>
                    <div className="media-actions">
                      <button className="btn btn-small" onClick={async () => setVoice((await pick('audio'))[0] || voice)}>
                        {voice ? `音色参考：${base(voice)}` : '+ 音色参考录音（可选）'}
                      </button>
                      {voice && (
                        <button className="link-btn mono small" onClick={() => setVoice(null)}>
                          不用参考
                        </button>
                      )}
                    </div>
                  </>
                )}
              </>
            )}
            {job === 'photo' && (
              <>
                {photos.length < 2 && (
                  <div className="change-kinds small-kinds" role="radiogroup" aria-label="怎么动">
                    {PHOTO_MOVES.map(([id, label]) => (
                      <button key={id} role="radio" aria-checked={move === id} className={`change-kind ${move === id ? 'on' : ''}`} onClick={() => setMove(id)}>
                        <b>{label}</b>
                      </button>
                    ))}
                  </div>
                )}
                <label className="create-field">
                  <span className="create-label">还想发生什么（可选）</span>
                  <textarea className="prompt" rows={3} value={words} onChange={(ev) => setWords(ev.target.value)} />
                </label>
                <div className="row tight">
                  <span className="row-label">Length</span>
                  <div className="segmented">
                    {[4, 5, 8, 10].map((s) => (
                      <button key={s} className={seconds === s ? 'on' : ''} onClick={() => setSeconds(s)}>
                        {s} s
                      </button>
                    ))}
                  </div>
                  <span className="row-label">Shape</span>
                  <div className="segmented">
                    {['16:9', '9:16', '1:1'].map((a) => (
                      <button key={a} className={aspect === a ? 'on' : ''} onClick={() => setAspect(a)}>
                        {a}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}
            {['change', 'upscale'].includes(job) && size.length > 1 && (
              <div className="row tight">
                <span className="row-label">清晰度</span>
                <div className="segmented">
                  {size.map((t) => (
                    <button key={t} className={at === t ? 'on' : ''} onClick={() => setTier(t)}>
                      {big(t)}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {job === 'upscale' && u?.fps && (
              <div className="row tight">
                <span className="row-label">帧率</span>
                <div className="segmented">
                  {[['', '不变'], ['48', '48'], ['60', '60'], ['120', '120']].map(([id, label]) => (
                    <button key={id} className={fps === id ? 'on' : ''} onClick={() => setFps(id)}>
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </Step>
        </div>
        <Summary label={name} frame={<SummaryFrame src={picked ? fileUrl(picked) : null} video={job !== 'photo'} empty="还没有选" />} facts={facts} action={action} note={busy ? null : problem} />
      </div>
      <SummaryDock facts={facts} action={action} />
      <ToolShelf label="改过的视频" count={runs.length} empty="还没有。改好的视频会放在这里。">
        {runs.map((r) => (
          <ShelfTile
            key={r.id}
            onOpen={() => (r.file ? toEdit(r) : openShot(r.projectId))}
            media={r.file ? <video src={`${fileUrl(r.file)}#t=0.3`} muted preload="metadata" /> : <span className="shelf-empty-art">{(STATUS[r.status] || STATUS.running)[1]}</span>}
            status={STATUS[r.status] || STATUS.running}
            name={r.name}
            meta={[r.error ? r.error.slice(0, 80) : `${r.label || ''}${r.seconds ? ` · ${r.seconds} 秒` : ''}`, new Date(r.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })]}
            del={<TileDelete name={r.name} notify={notify} onDelete={async () => (await relayApi().remove(r.projectId), load())} />}
          />
        ))}
      </ToolShelf>
    </div>
  )
}
