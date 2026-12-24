// Create -> Image -> Tools: one-step fixes for a picture, each done by one of the relay's picture models that edit
// (images.js runs them). Plain data, words and sums only, so the window can use this file too.
//   inpaint   paint over part of a picture and describe the change; the model redraws a close-up of that part, and only
//             the painted part of its answer goes back over the picture
//   relight   new light for the whole picture
//   removebg  the subject cut out onto transparency: the model puts it on one flat colour, which is then keyed out
//   upscale   the same picture again at 2K or 4K, by a model that has that size
export const PICTURE_TOOLS = [
  { id: 'inpaint', label: 'Paint over a part', short: 'Brush the part to change, say what it becomes' },
  { id: 'relight', label: 'Relight', short: 'New light for the whole picture' },
  { id: 'removebg', label: 'Remove background', short: 'The subject on transparency' },
  { id: 'upscale', label: 'Upscale', short: '2K 或 4K，细节更清楚' }
]
// The picture models that edit, the ones that keep a picture most faithfully first.
export const TOOL_MODELS = ['fal-nano-banana-3', 'fal-seedream', 'fal-gpt-image', 'fal-nano-banana', 'fal-flux3']
export const UPSCALE_TIERS = ['2k', '4k']

// Relight's presets: [the words the model reads, the label].
export const RELIGHT = {
  light: [
    ['golden hour sunlight through a low window, warm color temperature, long soft shadows', 'Golden hour'],
    ['twilight blue-hour light with warm practical lamps, soft light and blurred shadows', 'Blue hour'],
    ['neon night lighting, magenta and cyan rim light, dark moody background', 'Neon night'],
    ['soft studio light from a large softbox on the left, gentle fill, clean shadows', 'Studio softbox'],
    ['dramatic chiaroscuro, a single hard key light from the side, deep shadows', 'Dramatic key light'],
    ['overcast daylight, soft and even, no hard shadows', 'Overcast'],
    ['warm candlelight, flickering amber glow, deep shadows', 'Candlelight'],
    ['a single light source', 'One light, your way']
  ],
  direction: [['', 'Any'], [', the light coming from above', 'Above'], [', the light coming from the front', 'Front'], [', the light coming from the left', 'Left'], [', the light coming from the right', 'Right'], [', the light coming from behind the subject', 'Behind'], [', the light coming from below', 'Below']],
  quality: [['', 'Any'], [', soft light with blurred shadow edges', 'Soft'], [', hard light with crisp shadow edges', 'Hard']],
  brightness: [['', 'Any'], [', dim and low-key', 'Dim'], [', bright and high-key', 'Bright']],
  color: [['', 'Any'], [', neutral white colored light', 'White'], [', warm tungsten colored light', 'Warm'], [', cool blue-white colored light', 'Cool'], [', red colored light', 'Red'], [', orange colored light', 'Orange'], [', green colored light', 'Green'], [', cyan colored light', 'Cyan'], [', blue colored light', 'Blue'], [', purple colored light', 'Purple'], [', pink colored light', 'Pink']]
}
const SAME = 'Keep every person, face, object, material and the framing exactly as they are'
export const relightText = ({ light, direction = '', quality = '', brightness = '', color = '', details = '' } = {}) =>
  `Relight this picture using ${light || RELIGHT.light[0][0]}${direction || ''}${quality || ''}${brightness || ''}${color || ''}. Only the light, shadows, reflections and colour mood change. ${SAME}.${String(details || '').trim() ? ` ${String(details).trim()}` : ''}`

// The flat colours a subject can be put on; green unless the picture itself is green.
export const KEYS = { green: ['#00FF00', 'pure chroma-key green'], blue: ['#0000FF', 'pure chroma-key blue'] }
export const removeBgText = (key = 'green') =>
  `Replace the entire background with one flat, even, unlit ${KEYS[key][1]} (${KEYS[key][0]}), from edge to edge: no gradient, no shadow on it, no floor, no texture. Keep the main subject complete and exactly as it is, in the same place and at the same size, with crisp natural edges, including hair, and no ${key} light or reflection on it.`
export const upscaleText = () => `Reproduce this exact picture at a higher resolution: the same composition, colours, light, faces, text and every object, with finer, sharper natural detail. Do not add, remove, move or restyle anything.`

// ---------- Paint over a part ----------
// The close-up the model redraws: the painted part with room around it, inside the picture. part: the painted part's
// { x0, y0, x1, y1 } (x1 and y1 past the end). Never thinner than 1:2, at least 384 px a side when the picture has it.
// ratios: { '16:9': 1.78, ... }; the box is widened to the shape of the one that needs the least extra, so the model's
// answer has the close-up's own shape (aspect: its name, or null when none fits in the picture).
export function inpaintBox({ width, height, part, room = 0.6, least = 384, ratios = {} }) {
  const pw = part.x1 - part.x0
  const ph = part.y1 - part.y0
  const pad = Math.max(pw, ph) * room
  let w = Math.max(pw + pad * 2, least)
  let h = Math.max(ph + pad * 2, least)
  w = Math.max(w, h / 2)
  h = Math.max(h, w / 2)
  w = Math.min(width, Math.round(w))
  h = Math.min(height, Math.round(h))
  let aspect = null
  let best = Infinity
  let [bw, bh] = [w, h]
  for (const [name, r] of Object.entries(ratios)) {
    const nw = Math.round(Math.max(w, h * r))
    const nh = Math.round(nw / r)
    // a picture that already has this shape to within a pixel or two counts as fitting
    if (nw > width + 2 || nh > height + 2 || nw * nh >= best) continue
    best = nw * nh
    aspect = name
    ;[bw, bh] = [Math.min(width, nw), Math.min(height, nh)]
  }
  const at = (mid, size, all) => Math.max(0, Math.min(all - size, Math.round(mid - size / 2)))
  return { x: at((part.x0 + part.x1) / 2, bw, width), y: at((part.y0 + part.y1) / 2, bh, height), width: bw, height: bh, aspect }
}
// the close-up's size for the model: about megapixels, in the box's shape
export function inpaintWork(box, megapixels = 1) {
  const k = Math.sqrt((megapixels * 1024 * 1024) / (box.width * box.height))
  const on = (v) => Math.max(256, Math.round((v * k) / 2) * 2)
  return { width: on(box.width), height: on(box.height) }
}

// What the editing model is told.
// change: it sees the painted part and alters it; fill: the part is blanked first, so nothing there can come back.
export const INPAINT_WAYS = [
  ['change', 'Change what’s there', 'It sees the part you painted and alters it: a colour, a material, an expression.'],
  ['fill', 'Put something new there', 'The part you painted is wiped first, then filled with what you describe. Also the way to take something out.']
]
export const inpaintPrompt = ({ text, way = 'change' }) => {
  const said = String(text || '').trim().replace(/[.。\s]+$/, '')
  return way === 'fill'
    ? `Edit this picture. The flat grey patch in it is missing. Fill the whole patch with: ${said}. Match the light, perspective, sharpness and grain around it so no edge or grey is left. Keep everything outside the patch exactly as it is.`
    : `Edit this picture, a close-up. Make this change to the middle of the picture, and make it clearly visible: ${said}. Keep the framing, the light and everything else exactly as it is.`
}
