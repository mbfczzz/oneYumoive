// A commercial in Projects (wizard plan W2, Matthew 2026-11-30): its brief (the product, what people should do after,
// where it runs, its brand), the ad writer's rules, and the check that a written ad says nothing the person didn't.
// No files and no imports, so the service (productions.js), the window (Projects.jsx) and the tests read the same rules.
//
// The house rule (Matthew's CLAUDE.md, marketing): never invent proof, scarcity, guarantees or claims. The writer is
// told so, and its draft is checked (inventedClaims) and asked to try again once; anything still there is shown to
// the person as a warning, never hidden.

// Where it runs: each sets the shape. Lengths are the usual ad lengths.
export const PLATFORMS = {
  reels: { name: 'Instagram Reels', short: 'Reels', aspect: '9:16', sub: 'Vertical, full screen' },
  tiktok: { name: 'TikTok', short: 'TikTok', aspect: '9:16', sub: 'Vertical, full screen' },
  shorts: { name: 'YouTube Shorts', short: 'Shorts', aspect: '9:16', sub: 'Vertical, full screen' },
  youtube: { name: 'YouTube', short: 'YouTube', aspect: '16:9', sub: 'Widescreen, before or in a video' },
  feed: { name: 'Feeds', short: 'Feeds', aspect: '1:1', sub: 'Square, in a feed' }
}
export const AD_LENGTHS = [6, 15, 30, 60]
// What people should do after, and the words it starts from (the person's words win)
export const CTAS = {
  visit: { name: 'Visit the site', words: 'Find out more at' },
  buy: { name: 'Buy it', words: 'Get yours at' },
  download: { name: 'Download it', words: 'Download it free on' },
  signup: { name: 'Sign up', words: 'Sign up at' },
  other: { name: 'Something else', words: '' }
}

const str = (x, n = 400) => String(x ?? '').trim().slice(0, n)
const COLOR = /^#[0-9a-f]{6}$/i

// A commercial's brief, tidied: { product: { name, what, pictures }, cta: { action, words, link }, platform, brand }.
export function adBrief(raw = {}) {
  const r = raw || {}
  const action = CTAS[r.cta?.action] ? r.cta.action : 'visit'
  const platform = PLATFORMS[r.platform] ? r.platform : 'reels'
  const colors = (Array.isArray(r.brand?.colors) ? r.brand.colors : []).filter((c) => COLOR.test(String(c))).slice(0, 2)
  return {
    product: { name: str(r.product?.name, 80), what: str(r.product?.what, 300), pictures: (Array.isArray(r.product?.pictures) ? r.product.pictures : []).map((x) => str(x, 600)).filter(Boolean).slice(0, 8) },
    cta: { action, words: str(r.cta?.words ?? CTAS[action].words, 120), link: str(r.cta?.link, 200) },
    platform,
    brand: { logo: str(r.brand?.logo, 600) || null, colors, font: str(r.brand?.font, 60) },
    ...(r.site?.url ? { site: { url: str(r.site.url, 400), capturedAt: str(r.site.capturedAt, 40) } } : {})
  }
}

// The five parts of an ad, the commercial builder's lanes (builders plan B2), in order
export const AD_BEATS = [
  { id: 'hook', name: 'Hook', sub: 'Stop the scroll in the first seconds', icon: 'spark' },
  { id: 'moment', name: 'The moment', sub: 'The problem, the wish or the scene', icon: 'idea' },
  { id: 'product', name: 'The product', sub: 'It, in use', icon: 'tag' },
  { id: 'payoff', name: 'The payoff', sub: 'How it feels after', icon: 'look' },
  { id: 'cta', name: 'Call to action', sub: 'What to do now', icon: 'pointer' }
]
export const BEAT_IDS = AD_BEATS.map((b) => b.id)
// The lane each shot of an ad sits in, in film order: its own (sh.beat), else from where it falls and what it shows:
// the first shot is the hook, the last the call to action, a shot that names the product shows the product, and the
// rest go by how far through the ad they are.
export function beatsOf(shots, ad) {
  const a = adBrief(ad)
  const name = a.product.name.toLowerCase()
  const words = name.split(/\s+/).filter((w) => w.length > 2)
  const n = shots.length
  return shots.map((sh, i) => {
    if (BEAT_IDS.includes(sh.beat)) return sh.beat
    if (i === 0) return 'hook'
    if (n > 1 && i === n - 1) return 'cta'
    const text = [sh.action, sh.camera, sh.line].filter(Boolean).join(' ').toLowerCase()
    if ((name && (text.includes(name) || words.some((w) => text.includes(w)))) || /\bproduct\b/.test(text)) return 'product'
    const f = i / Math.max(1, n - 1)
    return f < 0.45 ? 'moment' : f < 0.75 ? 'product' : 'payoff'
  })
}

// The one line the rest of the wizard reads as the idea
export function adLogline(ad) {
  const a = adBrief(ad)
  return a.product.name ? `A ${a.product.what ? '' : 'short '}commercial for ${a.product.name}${a.product.what ? `: ${a.product.what.replace(/[.\s]+$/, '')}` : ''}.` : ''
}

// The call to action as it's said and shown: "Get yours at example.com"
export function ctaLine(ad) {
  const a = adBrief(ad)
  return [a.cta.words, a.cta.link].filter(Boolean).join(' ').trim()
}

export const AD_RULES = `You write short video commercials for an AI video model that films one 3 to 10 second shot at a time, with sound and spoken lines.
- The ad has five parts, in order: the hook (the first beat grabs attention with something to see), the moment or the problem, the product in use, the payoff, and the call to action (the last beat shows the product and says the call to action).
- Use ONLY the facts the person gave about the product. Never invent claims, numbers, percentages, prices, discounts, offers, free trials, reviews, testimonials, ratings, awards, "best", "number one", guarantees, comparisons with other brands, health, money or results promises, or urgency and scarcity ("today only", "limited", "selling fast", "last chance"). If proof would help, leave it out: show the product being used instead.
- The call to action is said exactly in the words given, once, in the last beat. Do not change them.
- No on-screen text, captions, logos or slogans in the beats: the end card adds the brand and the call to action as real text.
- Plain, concrete, visual English. One place or two. Few people. Simple physical actions the camera can see. Short lines.
- Every scene happens in one place at one time. place is a short name ("Kitchen"), time is DAY, NIGHT, MORNING or EVENING, inside is true for interiors, and looks is one sentence on what the place looks like.
- beats run in order. An action beat fills only action: one short sentence of what we see. A line beat fills speaker (a person in the ad, on screen: no voice-over), delivery (two or three words, or "") and words: only what is said out loud.
- Write exactly the number of beats you are given.`

// Words a written ad may not use unless the person's own facts do. Each: [label, pattern].
const CLAIMS = [
  ['a number or price', /(?:[$£€]\s?\d|\b\d+(?:[.,]\d+)?\s?(?:%|percent|per cent|x\b|times\b|dollars?|pounds|euros|off\b|stars?\b)|[¥￥]\s?\d+|\d+(?:\.\d+)?\s?(?:万|亿|元|折|倍|％))/gi],
  ['an offer', /\b(?:free trial|for free|free shipping|discount|sale\b|% off|half price|deal of)/gi],
  ['a superlative', /\b(?:best|#\s?1|number one|no\.?\s?1|world'?s (?:first|best|leading)|leading|unbeatable|unmatched|revolutionary|perfect)\b|第一|最好|最佳|顶级|领先|唯一|首创|完美/gi],
  ['a guarantee', /\b(?:guarantee[ds]?|money[- ]back|risk[- ]free|proven|clinically|scientifically|doctor[- ]recommended|certified)\b|保证|包退|无效退款|临床|权威认证|官方认证/gi],
  ['proof or praise', /\b(?:reviews?|rated|award[- ]winning|testimonials?|customers love|everyone loves|millions of|thousands of|trusted by)\b|好评|口碑|百万用户|千万用户|人人都爱/gi],
  ['urgency or scarcity', /\b(?:today only|limited (?:time|edition|stock|offer)|while (?:stocks|supplies) last|selling fast|last chance|hurry|don'?t miss|ends soon|only \d+ left)\b|限时|限量|最后一天|仅剩|错过不再/gi],
  ['a promise of results', /\b(?:cures?|heals?|lose \d+|get rich|results in|instantly|overnight|forever)\b/gi]
]

// What a written ad says that the person's facts don't: [{ what, words }] (empty when it's clean). The facts are the
// product's name and line and the call to action; anything that appears in them is allowed.
export function inventedClaims(text, ad) {
  const a = adBrief(ad)
  return claimsOutside(text, `${a.product.name} ${a.product.what} ${a.cta.words} ${a.cta.link}`)
}
export function claimsOutside(text, known) {
  const facts = String(known || '').toLowerCase()
  const found = []
  for (const [what, re] of CLAIMS) {
    for (const m of String(text || '').matchAll(re)) {
      const words = m[0].trim()
      if (facts.includes(words.toLowerCase())) continue
      if (!found.some((f) => f.words.toLowerCase() === words.toLowerCase())) found.push({ what, words })
    }
  }
  return found
}

// The writer's brief for an ad: the facts, the call to action, the length and the beats
export function adUser(p, beats) {
  const a = adBrief(p.ad)
  return [
    `Product: ${a.product.name}`,
    a.product.what ? `What it is, in the person's words: ${a.product.what}` : '',
    `Call to action, word for word: ${ctaLine(a) || '(none given: end on the product)'}`,
    `Where it runs: ${PLATFORMS[a.platform].name} (${PLATFORMS[a.platform].aspect})`,
    `Beats: exactly ${beats} in all, for about ${p.targetSeconds} seconds.`
  ]
    .filter(Boolean)
    .join('\n')
}
