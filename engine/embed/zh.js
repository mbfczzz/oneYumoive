// Shows IV Studio's interface in Chinese. Its own code is left in English: the text is swapped in the page as React
// writes it, before it is painted. zh.json maps the English to the Chinese; "{0}" stands for whatever goes there.
import dict from './zh.json'
const flat = (t) => t.replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim()
const exact = new Map()
const patterns = []
const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
for (const [en, zh] of Object.entries(dict)) {
  const k = flat(en)
  if (!/\{\d\}/.test(k)) { if (flat(zh) !== k) exact.set(k, zh); continue }
  const parts = k.split(/\{\d\}/)
  const letters = parts.join('').replace(/[^A-Za-z]/g, '').length
  if (letters < 1) continue
  patterns.push({ letters, longest: parts.reduce((a, b) => (b.length > a.length ? b : a)), re: new RegExp(`^${parts.map(esc).join('(.*?)')}$`), order: [...k.matchAll(/\{(\d)\}/g)].map((m) => +m[1]), zh, en: k })
}
patterns.sort((a, b) => b.letters - a.letters)
const done = new Map()
const lookup = (k, deep = 0) => {
  if (exact.has(k)) return exact.get(k)
  // "5 s"：只有一个字母的单位
  const sec = /^(\d+(?:\.\d+)?) ?s$/.exec(k)
  if (sec) return `${sec[1]} 秒`
  // 没有英文单词的一行里也可能夹着 "20 s"（"测试音色 · 20 s"），所以先按分隔符拆开看
  const wordy = /[A-Za-z]{2}/.test(k)
  if (!wordy && !/\d ?s\b/.test(k)) return null
  if (deep < 3)
    for (const sep of [' · ', ' → ', '\n']) {
      if (!k.includes(sep)) continue
      const bits = k.split(sep)
      const out = bits.map((b) => lookup(flat(b), deep + 1))
      if (out.some((x) => x != null)) return out.map((x, i) => x ?? bits[i]).join(sep)
    }
  if (!wordy) return null
  for (const p of patterns) {
    if (!k.includes(p.longest)) continue
    const m = p.re.exec(k)
    if (!m) continue
    const got = m.slice(1)
    // a short pattern only takes numbers and short names, so it can't rewrite someone's own words
    if (p.letters < 6 ? got.some((g) => g && !/^[\d.,:$%×/ -]+$/.test(g) && !(p.letters > 2 && /^[A-Z][\w.'-]*( [\w.'-]+){0,2}$/.test(g))) : p.letters < 14 && got.some((g) => g.length > 48)) continue
    const vals = {}
    p.order.forEach((n, i) => (vals[n] = got[i]))
    // a plural's s that took the rest of the line with it
    for (const n in vals) if (/^e?s, /.test(vals[n]) && new RegExp(`[a-z]\\{${n}\\}`).test(p.en)) vals[n] = vals[n].replace(/^e?s, /, '，')
    return p.zh.replace(/\{(\d)\}/g, (_a, n) => (vals[n] == null || /^e?s$/.test(vals[n]) ? '' : deep < 3 ? lookup(flat(vals[n]), deep + 1) ?? vals[n] : vals[n]))
  }
  if (deep < 2 && k.includes(', ')) {
    const bits = k.split(', ')
    if (bits.every((b) => b.split(' ').length <= 4)) {
      const out = bits.map((b) => lookup(b, 3))
      // a name among them (someone in the cast, a model) stays as it is
      if (out.some((x) => x != null) && out.every((x, n) => x != null || /^[A-Z0-9\u4e00-\u9fff“"]/.test(bits[n]))) return out.map((x, n) => x ?? bits[n]).join('、')
    }
  }
  if (deep < 2) {
    const bits = k.split(/(?<=[.?!]) (?=[A-Z])/)
    if (bits.length > 1) {
      const out = bits.map((b) => lookup(b, 3))
      if (out.every((x) => x != null)) return out.join('')
    }
  }
  return null
}
export const zh = (window.yyZh = (text) => {
  if (!text || text.length > 900 || !/[A-Za-z]/.test(text)) return text
  let r = done.get(text)
  if (r === undefined) {
    const rows = text.trim().split('\n')
    const each = rows.length > 1 && !exact.has(flat(text)) ? rows.map((t) => lookup(flat(t))) : []
    const v = each.some((t) => t != null) ? each.map((t, i) => t ?? rows[i]).join('\n') : lookup(flat(text))
    // 套进句子里的名字是从“拉直了引号”的原文里取的：中文句子里成对的直引号换回弯引号
    const w = v != null && /[\u4e00-\u9fff]/.test(v) && v.includes('"') ? v.replace(/"([^"\n]*)"/g, '“$1”') : v
    r = w == null ? text : /^\s*/.exec(text)[0] + w + /\s*$/.exec(text)[0]
    if (done.size > 20000) done.clear()
    done.set(text, r)
    done.set(r, r)
  }
  return r
})
window.__yyZh = zh // for code that finds things by their text (build.mjs, Tour)
const ATTRS = ['title', 'placeholder', 'aria-label', 'alt', 'data-tip', 'data-label']
const OWN = 'textarea,script,style,code,[contenteditable="true"],[data-raw]'
const word = (n) => {
  const t = n.nodeValue
  // "{20} s"：React 把数字和后面的 " s" 写成两段，单独那段 " s" 跟在数字后面时就是“秒”
  if (t.charCodeAt(0) === 32 && /^ s($|[\s·,)])/.test(t) && n.previousSibling?.nodeType === 3 && /\d$/.test(n.previousSibling.nodeValue)) {
    if (!n.parentElement?.closest(OWN)) n.nodeValue = ' 秒' + t.slice(2)
    return
  }
  const to = zh(t)
  if (to === t) return
  const up = n.parentElement
  if (!up || up.closest(OWN)) return
  // an option without a value hands its text to the code
  if (up.tagName === 'OPTION' && !up.hasAttribute('value')) up.setAttribute('value', t)
  n.nodeValue = to
}
const attrs = (el) => {
  for (const a of ATTRS) {
    const t = el.getAttribute(a)
    if (t) { const to = zh(t); if (to !== t) el.setAttribute(a, to) }
  }
}
const all = (root) => {
  if (root.nodeType === 3) return word(root)
  if (root.nodeType !== 1) return
  attrs(root)
  const w = document.createTreeWalker(root, 5)
  while (w.nextNode()) w.currentNode.nodeType === 3 ? word(w.currentNode) : attrs(w.currentNode)
}
new MutationObserver((list) => {
  for (const m of list) {
    if (m.type === 'childList') m.addedNodes.forEach(all)
    else if (m.type === 'characterData') word(m.target)
    else attrs(m.target)
  }
}).observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS })
document.documentElement.lang = 'zh-CN'
