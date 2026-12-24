// Lists the interface text of IV Studio that has no Chinese yet. Usage: node embed/strings.mjs [--all] > todo.json
// Templates become patterns: `${n} of ${m}` -> "{0} of {1}".
import { parseSync } from 'rolldown/experimental'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const here = path.dirname(fileURLToPath(import.meta.url))
const src = path.join(here, '../iv-studio/src')
// release notes and the credits stay in English
const SKIP = /renderer\/src\/(news|credits)\.js|components\/(Credits|HivemindMark)\.jsx/
const PLAIN = /^(className|id|key|type|role|src|href|d|viewBox|style|fill|stroke|kind|page|path|accept|rel|target|name|value|mode)$/
const SHOWN = /^(title|label|name|sub|hint|detail|desc|text|message|note|placeholder|confirm|cancel|what|why|how|help|body|tip|head|summary|short|long|error|say|says|blurb|line|about|badge|inWords|out|in|empty|action|button|words|caption|more|eyebrow|lead|title2|status|stage|step|reason|warning|unit|group|heading|does|needs|makes|takes|good|best|cost|runs|when|where)$/
const found = new Map()
const add = (t, f) => {
  t = t.replace(/\s+/g, ' ').trim()
  if (!/[A-Za-z]{2}/.test(t.replace(/\{\d\}/g, '')) || t.length > 600) return
  if (/^(https?:|[a-z0-9_.:/#@-]+$|[A-Z0-9_]+$|M[\d .-]+)/.test(t) || /^[.#][\w-]+/.test(t) || /[{};]\s*$/.test(t.replace(/\{\d\}/g, '')) || /var\(--|\bpx\b.*\bpx\b|=>|^\w+(-\w+)+( \w+(-\w+)*)*$/.test(t)) return
  if (!found.has(t)) found.set(t, new Set())
  found.get(t).add(f)
}
const visit = (n, up, f, service) => {
  if (!n || typeof n !== 'object') return
  if (Array.isArray(n)) return n.forEach((x) => visit(x, up, f, service))
  if (!n.type) return
  const last = up[up.length - 1] || {}
  if (/^(Import|ExportAll|ExportNamedDeclaration$)/.test(n.type) && n.source) return
  if (n.type === 'JSXText') return add(n.value, f)
  const text = n.type === 'Literal' && typeof n.value === 'string' ? n.value : n.type === 'TemplateLiteral' ? n.quasis.map((q, i) => q.value.cooked + (i < n.expressions.length ? `{${i}}` : '')).join('') : null
  if (text != null) {
    const key = last.type === 'Property' ? last.key.name || last.key.value : ''
    const inThrow = up.some((u) => u.type === 'NewExpression' && /Error$/.test(u.callee.name || ''))
    let ok = !(last.type === 'Property' && last.key === n) && !(last.type === 'BinaryExpression' && /[=!]==?/.test(last.operator)) && last.type !== 'SwitchCase' && last.type !== 'MemberExpression' && !(last.type === 'CallExpression' && /^(getItem|setItem|includes|startsWith|endsWith|split|join|querySelector|closest|addEventListener|removeEventListener|replace|indexOf|test|matchMedia|getContext|createElement)$/.test(last.callee.property?.name || ''))
    const attr = [...up].reverse().find((u) => u.type === 'JSXAttribute')
    if (attr && PLAIN.test(attr.name.name)) ok = false
    if (key && /^(className|id|key|type|kind|page|path|prompt|system|family|file|repo|url|license|value|section|seed|font|transform|background|boxShadow|transition|animation|gridTemplateColumns)$/.test(key)) ok = false
    if (service) ok = ok && (inThrow || (SHOWN.test(key) && text.length < 260)) && !/\n/.test(text)
    else ok = ok && (/ /.test(text) || /^[A-Z][a-z]/.test(text) || !!attr || SHOWN.test(key))
    if (ok) add(text, f)
  }
  for (const k in n) if (k !== 'type' && n[k] && typeof n[k] === 'object') visit(n[k], [...up, n], f, service)
}
for (const [dir, service] of [['renderer/src', false], ['service', true], ['main', true]])
  for (const f of fs.readdirSync(path.join(src, dir), { recursive: true })) {
    const full = path.join(src, dir, f)
    if (!/\.jsx?$/.test(f) || SKIP.test(full)) continue
    visit(parseSync(f, fs.readFileSync(full, 'utf8')).program, [], `${dir}/${f}`, service)
  }
const zhFile = path.join(here, 'zh.json')
const have = !process.argv.includes('--all') && fs.existsSync(zhFile) ? JSON.parse(fs.readFileSync(zhFile, 'utf8')) : {}
const todo = [...found].filter(([t]) => !(t in have)).map(([t, f]) => [t, [...f][0]])
if (process.stdout.isTTY || process.argv.includes('--count')) {
  const n = {}
  for (const [t, f] of todo) { n[f] ||= [0, 0]; n[f][0]++; n[f][1] += t.length }
  console.log(todo.length, todo.reduce((s, [t]) => s + t.length, 0), Object.entries(n).sort((a, b) => b[1][1] - a[1][1]).slice(0, 45).map((x) => x.join(' ')).join('\n'))
} else console.log(JSON.stringify(todo))
