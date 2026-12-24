// Caption lines for an edit: the words said in a clip become short title lines at the bottom of the picture, spread
// over the clip by word count.
const round = (v) => Math.round(v * 1000) / 1000
// words that read wrong at the end of a caption line
const SMALL = new Set(['the', 'a', 'an', 'to', 'of', 'and', 'or', 'but', 'in', 'on', 'at', 'for', 'with', 'from', 'by', 'my', 'your', 'our', 'their', 'his', 'her', 'its', 'this', 'that', 'is', 'are', 'was', 'i', 'we', 'you', 'they', 'he', 'she', 'it', 'if', 'so', 'as'])

// Chinese and Japanese have no spaces between words, so their lines break at punctuation instead; a clause too long
// for a line is cut into even pieces, never inside a Latin word or a number. Time is shared by width: one for a
// full-width character, half for a Latin letter or digit, none for marks and spaces.
const CJK = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/
const BREAKS = '，。！？；：、…'
const CLOSERS = BREAKS + '!?”’」』）)》'
const ENDS = /[。！？!?…][”’」』）)》]*$/
const NO_WIDTH = /^[\s，。！？；：、,.!?;:…“”‘’"'「」『』（）()《》—-]+$/
const unitsOf = (s) => s.match(/[A-Za-z0-9][A-Za-z0-9'’.%:-]*|\s+|[^]/gu) || []
const widthOf = (u) => (NO_WIDTH.test(u) ? 0 : /^[A-Za-z0-9]/.test(u) ? Math.ceil(u.length / 2) : 1)
const widthIn = (s) => unitsOf(s).reduce((n, u) => n + widthOf(u), 0)
function clausesOf(text) {
  const ch = [...text]
  const out = []
  let cur = ''
  for (let i = 0; i < ch.length; i++) {
    cur += ch[i]
    // an ASCII mark only ends a clause before a space or the end: "1,000" and "8:30" stay whole
    const ascii = ',!?;'.includes(ch[i]) && (i + 1 === ch.length || ch[i + 1] === ' ')
    if (!BREAKS.includes(ch[i]) && !ascii) continue
    // a run of marks ("？！", "……") and the quote or bracket they close stay with the clause
    while (i + 1 < ch.length && CLOSERS.includes(ch[i + 1])) cur += ch[++i]
    out.push(cur.trim())
    cur = ''
  }
  if (cur.trim()) out.push(cur.trim())
  return out.filter(Boolean)
}
function cutEven(clause, maxChars) {
  const units = unitsOf(clause)
  const total = units.reduce((n, u) => n + widthOf(u), 0)
  const pieces = Math.ceil(total / maxChars)
  const size = Math.ceil(total / pieces)
  const out = ['']
  let w = 0
  for (const u of units) {
    // a full piece: the next thing with any width starts a new one (marks stay with the piece they follow)
    if (w >= size && widthOf(u) > 0 && out.length < pieces) {
      out.push('')
      w = 0
    }
    out[out.length - 1] += u
    w += widthOf(u)
  }
  return out.map((x) => x.trim()).filter(Boolean)
}
function cjkLines(text, start, length, { maxChars, minSeconds }) {
  const lines = []
  for (const c of clausesOf(String(text).replace(/\s+/g, ' ').trim())) {
    const last = lines.at(-1)
    // a clause joins the line before it while both fit and that line didn't end a sentence
    if (last && !ENDS.test(last) && widthIn(last) + widthIn(c) <= maxChars) lines[lines.length - 1] = last + c
    else if (widthIn(c) <= maxChars) lines.push(c)
    else lines.push(...cutEven(c, maxChars))
  }
  // more lines than fit at minSeconds each: merge the shortest neighbours until they do
  while (lines.length > 1 && lines.length * minSeconds > length) {
    const i = lines.reduce((best, l, k) => (k < lines.length - 1 && widthIn(l) + widthIn(lines[k + 1]) < widthIn(lines[best]) + widthIn(lines[best + 1]) ? k : best), 0)
    lines.splice(i, 2, lines[i] + lines[i + 1])
  }
  const weights = lines.map((l) => Math.max(1, widthIn(l)))
  const total = weights.reduce((n, x) => n + x, 0)
  let t = start
  return lines.map((l, i) => {
    const d = i === lines.length - 1 ? start + length - t : (length * weights[i]) / total
    // a caption doesn't end on a comma or a full stop; a question or an exclamation mark stays
    const out = { start: round(t), duration: round(d), content: l.replace(/[，。、；：,;]+$/u, '') }
    t += d
    return out
  })
}

// Words over a clip's time: lines of up to maxWords words (split at sentence ends where it can), each on screen for a
// share of the time by its word count, at least minSeconds. [{ start, duration, content }]
export function captionLines(text, start, length, { maxWords = 7, minSeconds = 0.8 } = {}) {
  if (CJK.test(String(text || ''))) return length > 0 ? cjkLines(text, start, length, { maxChars: Math.round(maxWords * 2.4), minSeconds }) : []
  const words = String(text || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean)
  if (!words.length || !(length > 0)) return []
  const lines = []
  let line = []
  for (const w of words) {
    line.push(w)
    // a sentence end closes a line; so does a comma once the line has a few words; otherwise it closes at maxWords,
    // but never on a small word that belongs with the next ("the", "to"): that word starts the next line instead
    if (/[.!?…]["”’)]?$/.test(w) && line.length >= 2) {
      lines.push(line)
      line = []
    } else if (/[,;:]$/.test(w) && line.length >= Math.min(4, maxWords - 1)) {
      lines.push(line)
      line = []
    } else if (line.length >= maxWords) {
      const carry = []
      while (line.length > 2 && SMALL.has(line.at(-1).toLowerCase().replace(/[^a-z’']/g, ''))) carry.unshift(line.pop())
      lines.push(line)
      line = carry
    }
  }
  if (line.length) {
    // a last word or two joins the line before it rather than flashing up alone
    if (line.length < 3 && lines.length && lines.at(-1).length + line.length <= maxWords + 2) lines.at(-1).push(...line)
    else lines.push(line)
  }
  // more lines than fit at minSeconds each: merge neighbours until they do
  while (lines.length > 1 && lines.length * minSeconds > length) {
    const i = lines.reduce((best, l, k) => (k < lines.length - 1 && l.length + lines[k + 1].length < lines[best].length + lines[best + 1].length ? k : best), 0)
    lines.splice(i, 2, [...lines[i], ...lines[i + 1]])
  }
  const total = lines.reduce((s, l) => s + l.length, 0)
  let t = start
  return lines.map((l, i) => {
    const d = i === lines.length - 1 ? start + length - t : (length * l.length) / total
    const out = { start: round(t), duration: round(d), content: l.join(' ') }
    t += d
    return out
  })
}

