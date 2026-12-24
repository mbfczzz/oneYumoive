// The shapes and lengths a shot can have.

export const ASPECTS = {
  '16:9': '16:9 (Widescreen)',
  '9:16': '9:16 (Portrait Widescreen)',
  '1:1': '1:1 (Square)',
  '4:3': '4:3 (Standard)',
  '3:4': '3:4 (Portrait Standard)',
  '3:2': '3:2 (Photo)',
  '2:3': '2:3 (Portrait Photo)',
  '21:9': '21:9 (Ultrawide)'
}

const RATIO = { '16:9': [16, 9], '9:16': [9, 16], '1:1': [1, 1], '4:3': [4, 3], '3:4': [3, 4], '3:2': [3, 2], '2:3': [2, 3], '21:9': [21, 9] }

// Width and height for an aspect at a size in megapixels, multiples of 32. ratio: an exact [w, h] (a first frame's own shape) instead of the aspect.
export function resolveSize(aspect, megapixels, ratio = null) {
  const [a, b] = ratio || RATIO[aspect]
  const s = Math.sqrt((megapixels * 1024 * 1024) / (a * b))
  return { width: Math.round((a * s) / 32) * 32, height: Math.round((b * s) / 32) * 32 }
}

// "Same as photo" (Create, First / last frame): the picture's own width and height, kept between 21:9 and 9:21, or
// null when it isn't a usable size.
export function photoRatio(size) {
  const w = Number(size?.width)
  const h = Number(size?.height)
  if (!(w > 0 && h > 0)) return null
  const r = Math.min(21 / 9, Math.max(9 / 21, w / h))
  return r >= 1 ? [r, 1] : [1, 1 / r]
}
// The standard aspect nearest a picture's shape: what a shot made at its photo's own shape is filed as elsewhere
// (the editor, sequences) that only knows the standard ones.
export function nearestAspect(size) {
  const ratio = photoRatio(size)
  if (!ratio) return null
  const r = ratio[0] / ratio[1]
  return Object.entries(RATIO).sort(([, x], [, y]) => Math.abs(Math.log(x[0] / x[1] / r)) - Math.abs(Math.log(y[0] / y[1] / r)))[0][0]
}
// seconds -> frames at 24 fps, on a 17n+5 grid
export function resolveFrames(seconds) {
  const f = Math.max(5, Math.round(seconds * 24))
  return f + ((5 - (f % 17)) % 17 + 17) % 17
}
