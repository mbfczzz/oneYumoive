// Anime (2026-12-19, Matthew: "recreate this Anime Studio as a workflow inside IV Studio", "the anime model that
// they're using is just Kling 4.5. So we just use that", "it should work with other providers outside of Higgsfield
// too"). Higgsfield's Anime Studio video model is Kling 4.5 drawing from a prompt their writer composes, with a style,
// a palette, a tempo, the dialogue's language and "drawings per second" applied to the rendered clip. IV Studio does
// the same with its own pieces, on every online model and provider it already has:
//
//   the look      one set of choices (style, palette, drawings per second, tempo, language, sound) that every scene of
//                 an anime shares, worded into each model's prompt (animePrompt) and given to the prompt writer
//                 (animeIdea), so the writer weaves it into that model's own form
//   the engines   Kling 4.5 first (Higgsfield plan or fal.ai), and Seedance 2.5, MAGI-2, HappyWan and Muse Video 2 on
//                 whichever of their providers is set up (Higgsfield plan or key, fal.ai, Comfy credits)
//   the feel      drawings per second: each take (and its final) is re-timed on this PC so a drawing holds for two or
//                 three frames, like hand-drawn animation on twos or threes (animeFfmpegArgs); free, any engine
//
// The style and palette presets are IV Studio's own, written as what can be seen in the drawing (lines, shading,
// colour, backgrounds), not anyone's name or catalogue. zh: the same for a scene written in Chinese.
import { inChinese } from './bible.js'

export const ANIME_ENGINES = ['seedance', 'happywan', 'kling45']

export const ANIME_STYLES = [
  { id: 'tv-cel', name: 'Clean TV cel', about: 'Crisp lines, flat cel shading, bright clear colour', words: 'crisp even-weight ink line art, flat cel shading with one hard shadow tone, bright clear colours, simple painted backgrounds', zh: '线条干净利落、粗细均匀，平涂上色加一层硬边阴影，颜色明亮清透，背景手绘、简洁' },
  { id: 'action', name: 'Action', about: 'Bold outlines, speed lines, impact frames', words: 'bold thick outlines, dramatic speed lines and impact frames, strong rim light, high-contrast shadow shapes, dynamic foreshortening', zh: '外轮廓粗重有力，速度线和冲击帧夸张，轮廓光强烈，阴影块面对比鲜明，透视有冲击力' },
  { id: 'watercolor', name: 'Soft watercolour', about: 'Delicate lines over painted watercolour backgrounds', words: 'thin delicate line art, soft gradient shading, hand-painted watercolour backgrounds with visible paper texture, gentle diffuse light', zh: '线条纤细柔和，明暗过渡柔软，背景是手绘水彩，看得见纸纹，光线柔和' },
  { id: 'retro', name: 'Retro cel', about: 'Hand-inked lines, limited colour, film grain', words: 'slightly uneven hand-inked lines, a limited flat colour palette, painted cel backgrounds, soft film grain and a gentle glow around highlights', zh: '手工描线、粗细略有起伏，平涂上色，用色克制，背景是赛璐珞手绘，带轻微胶片颗粒，高光边缘有柔和的光晕' },
  { id: 'moody', name: 'Moody drama', about: 'Fine detail, heavy shadows, muted colour', words: 'fine detailed line art, realistic proportions, large shadow shapes, muted colours, low-key cinematic lighting', zh: '线条精细，人物比例写实，大块阴影，颜色沉稳偏灰，布光压得很低，有电影感' },
  { id: 'chibi', name: 'Chibi comedy', about: 'Round shapes, big heads, squash and stretch', words: 'round simple shapes, big heads on small bodies, thick soft outlines, bright candy colours, exaggerated squash-and-stretch expressions', zh: '造型圆润简单，大头小身，外轮廓粗而柔和，颜色像糖果一样鲜亮，表情夸张，动作有弹性' },
  { id: 'painterly', name: 'Painterly feature', about: 'Lush hand-painted backgrounds, warm light', words: 'rich detailed hand-painted backgrounds, soft cel shading on the characters, warm natural light, lush colour, light film grain', zh: '背景手绘，细节丰富，人物用柔和的平涂上色，暖色自然光，颜色浓郁，带一点胶片颗粒' },
  { id: 'mecha', name: 'Mecha', about: 'Precise machines, metallic highlights, sparks', words: 'precise mechanical line art with panel lines, metallic cel highlights, glowing thrusters, sparks, debris and particle effects, a strong sense of scale', zh: '机械线稿精密，看得见面板接缝，金属高光分明，推进器发光，有火花、碎片和粒子，体量感强' }
]

export const ANIME_PALETTES = [
  { id: 'auto', name: 'As the style', words: '', colors: [] },
  { id: 'pastel', name: 'Pastel', words: 'a soft pastel palette of pale pinks, mint and sky blue', zh: '整体是淡粉、薄荷绿和天蓝的柔和粉彩色', colors: ['#f6c6d4', '#bfe8d6', '#bcdcf5'] },
  { id: 'neon', name: 'Neon night', words: 'a neon night palette: deep blues and purples lit by magenta and cyan signs', zh: '整体是霓虹夜色：深蓝和紫，被洋红和青色的招牌照亮', colors: ['#1b1d4f', '#ff3fb4', '#29e3f2'] },
  { id: 'golden', name: 'Golden hour', words: 'a golden-hour palette of warm oranges, amber and long violet shadows', zh: '整体是黄昏的暖橙和琥珀色，影子拉长、偏紫', colors: ['#ff9a3c', '#ffc65c', '#6b4a8a'] },
  { id: 'earth', name: 'Muted earth', words: 'a muted earthy palette of olive, ochre, rust and grey-brown', zh: '整体是低饱和的大地色：橄榄绿、赭石、铁锈红和灰褐', colors: ['#7a7b4a', '#c49a45', '#9c4f32'] },
  { id: 'accent', name: 'Mono and one red', words: 'black, white and greys with a single red accent colour', zh: '整体只有黑白灰，外加一处红色', colors: ['#111111', '#d9d9d9', '#e8423f'] },
  { id: 'cool', name: 'Cool sea', words: 'a cool palette of teal, deep sea blue and silver', zh: '整体是冷色：青绿、深海蓝和银灰', colors: ['#1f8a8a', '#16365c', '#c7d3dc'] }
]

// New drawings a second. The take is 24 fps; at 12 every drawing holds for two frames (on twos), at 8 for three.
export const ANIME_DRAWINGS = [
  { fps: 8, name: '8', about: 'On threes: choppy, limited animation' },
  { fps: 12, name: '12', about: 'On twos: classic TV anime' },
  { fps: 16, name: '16', about: 'Smoother, still drawn' },
  { fps: 24, name: '24', about: 'Every frame: as the model made it' }
]

export const ANIME_TEMPOS = [
  { id: 'auto', name: 'Auto', words: '' },
  { id: 'calm', name: 'Calm', words: 'Calm pacing: slow, held movement and quiet pauses.', zh: '节奏舒缓：动作慢，常常停住，有安静的停顿。' },
  { id: 'steady', name: 'Steady', words: 'Steady pacing: unhurried, even movement.', zh: '节奏平稳：动作从容、均匀。' },
  { id: 'brisk', name: 'Brisk', words: 'Brisk pacing: quick, snappy movement.', zh: '节奏明快：动作干脆利落。' },
  { id: 'frantic', name: 'Frantic', words: 'Frantic pacing: fast, explosive movement with impact frames.', zh: '节奏激烈：动作迅猛爆发，带冲击帧。' }
]

export const ANIME_LANGUAGES = [
  ['auto', 'As written'],
  ['ja', 'Japanese'],
  ['en', 'English'],
  ['es', 'Spanish'],
  ['fr', 'French'],
  ['de', 'German'],
  ['it', 'Italian'],
  ['pt', 'Portuguese'],
  ['ko', 'Korean'],
  ['zh', 'Mandarin Chinese']
]

export const ANIME_DEFAULT_LOOK = { style: 'tv-cel', palette: 'auto', drawings: 12, tempo: 'auto', language: 'auto', sound: true }

// The opening words every anime prompt carries; animePrompt adds the look only when they aren't there yet.
export const ANIME_MARK = 'Hand-drawn 2D anime'
const ANIME_MARK_ZH = '手绘二维动画'
const SPOKEN_ZH = { ja: '日语', en: '英语', es: '西班牙语', fr: '法语', de: '德语', it: '意大利语', pt: '葡萄牙语', ko: '韩语', zh: '普通话' }

// A look with defaults filled in. Throws with every unknown choice.
export function animeLook(look = {}) {
  const l = { ...ANIME_DEFAULT_LOOK, ...(look || {}) }
  const errors = []
  if (!ANIME_STYLES.some((s) => s.id === l.style)) errors.push(`Unknown anime style "${l.style}". Use ${ANIME_STYLES.map((s) => s.id).join(', ')}.`)
  if (!ANIME_PALETTES.some((p) => p.id === l.palette)) errors.push(`Unknown palette "${l.palette}". Use ${ANIME_PALETTES.map((p) => p.id).join(', ')}.`)
  l.drawings = Number(l.drawings)
  if (!ANIME_DRAWINGS.some((d) => d.fps === l.drawings)) errors.push(`Drawings per second is ${ANIME_DRAWINGS.map((d) => d.fps).join(', ')}.`)
  if (!ANIME_TEMPOS.some((t) => t.id === l.tempo)) errors.push(`Unknown tempo "${l.tempo}". Use ${ANIME_TEMPOS.map((t) => t.id).join(', ')}.`)
  if (!ANIME_LANGUAGES.some(([c]) => c === l.language)) errors.push(`Unknown dialogue language "${l.language}".`)
  l.sound = l.sound !== false
  if (errors.length) throw Object.assign(new Error(errors.join(' ')), { errors })
  return { style: l.style, palette: l.palette, drawings: l.drawings, tempo: l.tempo, language: l.language, sound: l.sound }
}

// The look in words, for the end of a prompt. zh: in Chinese, for a scene written in it.
export function animeLookLines(look, zh = false) {
  const l = animeLook(look)
  const style = ANIME_STYLES.find((s) => s.id === l.style)
  const palette = ANIME_PALETTES.find((p) => p.id === l.palette)
  const tempo = ANIME_TEMPOS.find((t) => t.id === l.tempo)
  const lang = ANIME_LANGUAGES.find(([c]) => c === l.language)
  if (zh)
    return [`${ANIME_MARK_ZH}，${style.zh}${palette.zh ? `，${palette.zh}` : ''}。人和物都是动画里画出来的样子，不要照片，也不要三维渲染。`, tempo.zh, l.language !== 'auto' && `台词说${SPOKEN_ZH[l.language]}。`, !l.sound && '没有对白。'].filter(Boolean).join('')
  const lines = [`${ANIME_MARK}, ${style.words}${palette.words ? `, ${palette.words}` : ''}. Every person and thing is drawn as an anime character or object, never a photo or a 3D render.`]
  if (tempo.words) lines.push(tempo.words)
  if (l.language !== 'auto') lines.push(`Any spoken lines are in ${lang[1]}.`)
  if (!l.sound) lines.push('No dialogue.')
  return lines.join(' ')
}

// A scene's prompt with the look added at the end (once).
export function animePrompt(prompt, look) {
  const p = String(prompt || '').trim()
  if (p.includes(ANIME_MARK) || p.includes(ANIME_MARK_ZH)) return p
  return `${p}\n\n${animeLookLines(look, inChinese(p))}`.trim()
}

// What the prompt writer is given: the idea, and the look to write into the prompt in the model's own form.
export function animeIdea(idea, look) {
  return `${String(idea || '').trim()}\n\nThis is one scene of a hand-drawn 2D anime. Write the look into the prompt, in this model's own form: ${animeLookLines(look, inChinese(idea))}`
}

// ffmpeg's arguments to re-time a take to the look's drawings per second and keep (or drop) its sound. null: nothing
// to do (24 drawings a second with sound).
export function animeFfmpegArgs(src, dst, look) {
  const l = animeLook(look)
  if (l.drawings >= 24 && l.sound) return null
  const vf = l.drawings < 24 ? ['-vf', `fps=${l.drawings},fps=24`] : []
  const audio = l.sound ? ['-c:a', 'copy'] : ['-an']
  return ['-y', '-v', 'error', '-i', src, ...vf, '-c:v', 'libx264', '-preset', 'medium', '-crf', '16', '-pix_fmt', 'yuv420p', ...audio, '-movflags', '+faststart', dst]
}

// The anime file next to a take: x.mp4 -> x_anime.mp4
export const animeFileOf = (file) => String(file).replace(/(\.[a-z0-9]+)?$/i, (ext) => `_anime${ext || '.mp4'}`)
