// Caption lines for an edit: the words said in a clip become short title lines at the bottom of the picture, spread
// over the clip by word count.
const round = (v) => Math.round(v * 1000) / 1000
// words that read wrong at the end of a caption line
const SMALL = new Set(['the', 'a', 'an', 'to', 'of', 'and', 'or', 'but', 'in', 'on', 'at', 'for', 'with', 'from', 'by', 'my', 'your', 'our', 'their', 'his', 'her', 'its', 'this', 'that', 'is', 'are', 'was', 'i', 'we', 'you', 'they', 'he', 'she', 'it', 'if', 'so', 'as'])

// Words over a clip's time: lines of up to maxWords words (split at sentence ends where it can), each on screen for a
// share of the time by its word count, at least minSeconds. [{ start, duration, content }]
export function captionLines(text, start, length, { maxWords = 7, minSeconds = 0.8 } = {}) {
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

