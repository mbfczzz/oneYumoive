import { fileUrl } from './edit/model'
import { VIDEO_EDITS } from '../../../service/videoedits'

// What to change in a video (service/videoedits.js VIDEO_EDITS), as cards, then what that change asks for: a few words,
// a picture, or both. Used on 改视频 and in the editor's 改画面.
export const changeReady = (kind, words, pictures) => {
  const e = VIDEO_EDITS[kind]
  if (e.wordsNeeded && !words.trim()) return `先写：${e.words}`
  if (e.picture && !e.pictureOptional && !pictures.length) return '先加一张新的人的照片'
  return null
}
// an example in each box: what to write is clearer than what it is for
const SAY = { person: '左边那个穿灰衣服的人', scene: '换到海边的木栈道，傍晚，逆光', object: '把手里的雨伞换成一盏灯笼', remove: '去掉后面走过的路人和右上角的字', night: '路灯和店里的灯光', weather: '下起大雪，肩膀上慢慢落白', water: '海水从左边漫上来，没过脚踝', look: '水墨画，留白多一点', angle: '从她身后偏左，离远两步', removebg: '纯绿色', free: '把她的外套改成红色，别的都不变' }
const pickPictures = async () => {
  const files = await window.ivstudio.files.pick('picture')
  return (Array.isArray(files) ? files : files ? [files] : []).map((f) => f.path || f)
}
export default function ChangeFields({ kind, setKind, words, setWords, pictures, setPictures, characters = [] }) {
  const e = VIDEO_EDITS[kind]
  const people = characters.filter((c) => c.picture)
  return (
    <div className="change-fields">
      <div className="change-kinds" role="radiogroup" aria-label="改什么">
        {Object.entries(VIDEO_EDITS).map(([id, x]) => (
          <button key={id} role="radio" aria-checked={kind === id} className={`change-kind ${kind === id ? 'on' : ''}`} onClick={() => setKind(id)}>
            <b>{x.label}</b>
            <span className="small dim">{x.what}</span>
          </button>
        ))}
      </div>
      {e.picture && (
        <div className="change-pictures">
          <span className="create-label">{e.picture}</span>
          <div className="change-row">
            {pictures.map((p) => (
              <span key={p} className="change-pic">
                <img src={fileUrl(p)} alt="" />
                <button className="lora-chip-x" aria-label="拿掉这张图" onClick={() => setPictures(pictures.filter((x) => x !== p))}>
                  ×
                </button>
              </span>
            ))}
            {pictures.length < 4 && (
              <button type="button" className="change-add" onClick={async () => setPictures([...new Set([...pictures, ...(await pickPictures())])].slice(0, 4))}>
                <i aria-hidden="true" />
                <b>加图片</b>
              </button>
            )}
            {kind === 'person' && people.length > 0 && (
              <select value="" aria-label="从角色里选" onChange={(ev) => ev.target.value && setPictures([ev.target.value])}>
                <option value="">从角色里选…</option>
                {people.map((c) => (
                  <option key={c.id} value={c.picture}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>
      )}
      {e.words && (
        <label className="create-field">
          <span className="create-label">{e.words}</span>
          <textarea className="prompt" rows={3} value={words} placeholder={SAY[kind] || ''} onChange={(ev) => setWords(ev.target.value)} />
        </label>
      )}
    </div>
  )
}
