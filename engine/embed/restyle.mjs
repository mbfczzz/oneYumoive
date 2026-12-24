// Turns IV Studio's stylesheets into the main site's look at build time: black, white and neutral greys, one sans face,
// no condensed capitals. Only amber (careful) keeps its colour.
const hsl = (r, g, b) => {
  r /= 255; g /= 255; b /= 255
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min
  if (!d) return [0, 0, l]
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const h = max === r ? ((g - b) / d + (g < b ? 6 : 0)) * 60 : max === g ? ((b - r) / d + 2) * 60 : ((r - g) / d + 4) * 60
  return [h, s, l]
}
// The warm tints of the original: near-black plum, cream, and the red and pink accents
const grey = (r, g, b) => {
  const [h, s, l] = hsl(r, g, b)
  if (s === 0) return null
  const warm = h >= 325 || h <= 18
  if (l < 0.22 && (warm || s < 0.35)) return Math.round(l * 255 * 0.92)
  if (l > 0.84 && (warm || h < 60)) return 255
  if (warm) return Math.round(Math.min(1, l + 0.12) * 255)
  if (s < 0.12 || h > 65) return Math.round(l * 255)
  return null
}
const hex = (n) => n.toString(16).padStart(2, '0')
const tint = (css) =>
  css
    .replace(/#([0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b/gi, (all, x) => {
      const long = x.length < 5 ? [...x].map((c) => c + c).join('') : x
      const g = grey(...[0, 2, 4].map((i) => parseInt(long.slice(i, i + 2), 16)))
      return g == null ? all : `#${hex(g).repeat(3)}${long.slice(6)}`
    })
    .replace(/%23([0-9a-f]{6})\b/gi, (all, x) => {
      const g = grey(...[0, 2, 4].map((i) => parseInt(x.slice(i, i + 2), 16)))
      return g == null ? all : `%23${hex(g).repeat(3)}`
    })
    .replace(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/g, (all, r, g, b) => {
      const v = grey(+r, +g, +b)
      return v == null ? all : all.replace(/\d+\s*,\s*\d+\s*,\s*\d+/, `${v}, ${v}, ${v}`)
    })

// The main site's type scale: text sizes land on its steps, so both halves read as one product. Big display sizes
// (44px and up) are set by hand in embed.css.
const SCALE = [13, 14, 15, 17, 20, 24, 38]
const snap = (n) => (n < 13 || n >= 44 ? n : SCALE.reduce((a, b) => (Math.abs(b - n) < Math.abs(a - n) ? b : a)))
const CORNERS = [6, 8, 10, 12, 16]
const corner = (n) => (n <= 3 || n > 20 ? n : CORNERS.reduce((a, b) => (Math.abs(b - n) < Math.abs(a - n) ? b : a)))
const ACCENT = /background(?:-color)?\s*:\s*(?:var\(--(?:red|red-hi|pink|accent-pale|cream|paper)\)|rgb\(var\(--(?:accent|pink)-rgb\)\))\s*(?:!important)?\s*(?:;|$)/
const rule = (body) => {
  const display = /font(?:-family)?\s*:[^;]*(?:var\(--display|Barlow)/.test(body)
  let b = body
    .replace(/text-transform\s*:\s*uppercase/g, 'text-transform: none')
    .replace(/letter-spacing\s*:\s*0?\.\d+em/g, 'letter-spacing: 0')
  const size = (n) => {
    if (n < 4) return n // drawn inside a picture, in the picture's own units
    n = display && n > 20 ? Math.max(18, n * 0.66) : n
    return snap(Math.round(Math.max(13, n) * 10) / 10)
  }
  b = b
    .replace(/(font-size\s*:\s*)(\d*\.?\d+)px/g, (_a, k, n) => `${k}${size(+n)}px`)
    .replace(/(font\s*:\s*[^;]*?)(\d*\.?\d+)px(\s*\/\s*[\d.]+(?:px)?)?/g, (_a, k, n, lh) => `${k}${size(+n)}px${lh ? (parseFloat(lh.slice(lh.indexOf('/') + 1)) < 1.25 ? '/1.25' : lh) : ''}`)
  if (display) {
    b = b
      .replace(/(font-size\s*:\s*)clamp\([^;]*?(\d+)px\s*\)/g, (_a, k, n) => `${k}${size(+n)}px`)
      .replace(/(line-height\s*:\s*)(?:0?\.\d+|1(?:\.[01]\d*)?)(?=\s*(?:;|$))/g, '$11.25')
  }
  // two weights only, like the main site: regular and medium
  b = b
    .replace(/(font-weight\s*:\s*)(?:[6789]00|bold(?:er)?)\b/g, '$1500')
    .replace(/(font\s*:\s*)(?:[6789]00|bold)\b/g, '$1500')
    .replace(/(font-weight\s*:\s*)[123]00\b/g, '$1400')
  // the accent is white now, so what stands on it is black
  if (ACCENT.test(b)) b = b.replace(/(^|[;\s])color\s*:[^;]*;?/g, '$1') + ';color:#000;'
  // no glows: a coloured, blurred layer with no offset is dropped, the other layers stay
  b = b.replace(/box-shadow\s*:\s*([^;{}]+)/g, (_a, v) => {
    const kept = v.split(/,(?![^(]*\))/).filter((x) => !/^\s*0 0 [1-9]\d*px(?: \d+px)?\s+(?!rgba?\(\s*0\s*,)/.test(x))
    return `box-shadow:${kept.join(',').trim() || 'none'}`
  })
  // corners land on the main site's steps (6, 8, 10, 12, 16); hairline corners (3px and under) and pills stay
  b = b.replace(/(border(?:-(?:top|bottom)-(?:left|right))?-radius\s*:\s*)([^;{}]+)/g, (_a, k, v) => k + v.replace(/(\d*\.?\d+)px/g, (_p, n) => `${corner(+n)}px`))
  // boxes with a line all round get the main site's round corners
  if (/(?:^|[;\s])border\s*:\s*(?:1|1\.5|2)px/.test(b) && !/border-radius/.test(b)) b += ';border-radius:12px;'
  return b
}
export const restyle = (css) => tint(css.replace(/\{([^{}]*)\}/g, (_a, body) => `{${rule(body)}}`))
