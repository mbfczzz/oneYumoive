// 二维码：把一个网址画成黑白格子，手机扫一下就能打开。只做用得上的那一种：按字节写，中等纠错，1 到 6 号，最多 106 个字节；再长的返回 null
// 每一号：数据码字一共几个，每块配几个纠错码字，分成几块
const SPEC = [null, [16, 10, 1], [28, 16, 1], [44, 26, 1], [64, 18, 2], [86, 24, 2], [108, 16, 4]]
const EXP = [], LOG = []; for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x = (x << 1) ^ (x > 127 ? 0x11d : 0) }
const mul = (a, b) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0)
/** 纠错码字：拿数据除以生成多项式，剩下的就是 */
function ecc(data, n) {
  let g = [1]; for (let i = 0; i < n; i++) { const h = [...g, 0]; g.forEach((c, j) => (h[j + 1] ^= mul(c, EXP[i]))); g = h }
  const r = [...data, ...Array(n).fill(0)]; for (let i = 0; i < data.length; i++) { const k = r[i]; if (k) g.forEach((c, j) => (r[i + j] ^= mul(c, k))) } return r.slice(data.length)
}
/** 网址变成一串码字：长度、内容、补齐，再把各块交错排开 */
function words(bytes, v) {
  const [total, ec, blocks] = SPEC[v], bits = [], put = (x, n) => { for (let i = n - 1; i >= 0; i--) bits.push((x >> i) & 1) }
  put(4, 4); put(bytes.length, 8); bytes.forEach((b) => put(b, 8)); put(0, 4); const w = []; for (let i = 0; i < bits.length; i += 8) w.push(parseInt(bits.slice(i, i + 8).join(''), 2)); for (let i = 0; w.length < total; i++) w.push(i % 2 ? 0x11 : 0xec)
  const size = total / blocks, data = Array.from({ length: blocks }, (_, i) => w.slice(i * size, (i + 1) * size)), codes = data.map((d) => ecc(d, ec)), out = []; for (let i = 0; i < size; i++) for (const d of data) out.push(d[i]); for (let i = 0; i < ec; i++) for (const c of codes) out.push(c[i]); return out
}
const MASK = [(r, c) => (r + c) % 2 === 0, (r) => r % 2 === 0, (r, c) => c % 3 === 0, (r, c) => (r + c) % 3 === 0, (r, c) => ((r >> 1) + ((c / 3) | 0)) % 2 === 0, (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0, (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0, (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0]
/** 越花越好认：连成一片的、像定位角的、黑白不匀的都扣分，取扣得最少的那种花样 */
function ugly(m) {
  const n = m.length; let s = 0, dark = 0; const col = m.map((_, c) => m.map((r) => r[c]))
  for (const L of [...m, ...col]) { let run = 1; for (let i = 1; i <= n; i++) if (i < n && L[i] === L[i - 1]) run++; else { if (run > 4) s += run - 2; run = 1 } const t = L.map((x) => (x ? 1 : 0)).join(''); for (let i = 0; i + 11 <= n; i++) { const k = t.slice(i, i + 11); if (k === '10111010000' || k === '00001011101') s += 40 } }
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) { if (m[r][c]) dark++; if (r && c && m[r][c] === m[r - 1][c] && m[r][c] === m[r][c - 1] && m[r][c] === m[r - 1][c - 1]) s += 3 }
  return s + Math.floor(Math.abs((dark * 100) / (n * n) - 50) / 5) * 10
}
/** 一格一格的黑白：true 是黑。only 指定用哪一种花样，对照着查的时候用 */
export function cells(text, only = -1) {
  const bytes = [...new TextEncoder().encode(text)], v = SPEC.findIndex((s) => s && bytes.length + 2 <= s[0]); if (v < 0) return null
  const n = 17 + 4 * v, base = Array.from({ length: n }, () => Array(n).fill(null)), set = (r, c, x) => { if (r >= 0 && c >= 0 && r < n && c < n) base[r][c] = x }
  const box = (r0, c0, half, on) => { for (let r = -half; r <= half; r++) for (let c = -half; c <= half; c++) set(r0 + r, c0 + c, on(Math.max(Math.abs(r), Math.abs(c)))) }
  for (const [r, c] of [[3, 3], [3, n - 4], [n - 4, 3]]) box(r, c, 4, (d) => d !== 2 && d !== 4)
  if (v > 1) box(n - 7, n - 7, 2, (d) => d !== 1); for (let i = 8; i < n - 8; i++) { base[6][i] = i % 2 === 0; base[i][6] = i % 2 === 0 }
  // 放格式的两处先占住，定了花样再填
  const spots = [[], []]; for (let i = 0; i < 15; i++) { spots[0].push(i < 6 ? [i, 8] : i < 8 ? [i + 1, 8] : i === 8 ? [8, 7] : [8, 14 - i]); spots[1].push(i < 8 ? [8, n - 1 - i] : [n - 15 + i, 8]) } for (const l of spots) for (const [r, c] of l) base[r][c] = false; base[n - 8][8] = true
  const w = words(bytes, v), free = []; for (let c = n - 1, up = true; c > 0; c -= 2, up = !up) { if (c === 6) c--; for (let i = 0; i < n; i++) for (const x of [c, c - 1]) { const r = up ? n - 1 - i : i; if (base[r][x] === null) free.push([r, x]) } }
  const draw = (k) => {
    const m = base.map((r) => [...r]); free.forEach(([r, c], i) => (m[r][c] = !!((w[i >> 3] >> (7 - (i & 7))) & 1) !== MASK[k](r, c)))
    let f = k << 10; for (let i = 14; i > 9; i--) if ((f >> i) & 1) f ^= 0x537 << (i - 10); f = ((k << 10) | f) ^ 0x5412; for (const l of spots) l.forEach(([r, c], i) => (m[r][c] = !!((f >> i) & 1))); return m
  }
  if (only >= 0) return draw(only); return MASK.map((_, k) => draw(k)).map((m) => [ugly(m), m]).reduce((a, b) => (b[0] < a[0] ? b : a))[1]
}
/** 画成图：四周留四格白边，扫的时候才认得出 */
export function qr(text) {
  const m = cells(text); if (!m) return null
  const n = m.length + 8, d = m.map((r, y) => r.map((x, i) => (x && !r[i - 1] ? `M${i + 4} ${y + 4}h${r.slice(i).findIndex((z) => !z) < 0 ? r.length - i : r.slice(i).findIndex((z) => !z)}v1H${i + 4}z` : '')).join('')).join('')
  const s = document.createElement('span'); s.className = 'qr'; s.innerHTML = `<svg viewBox="0 0 ${n} ${n}" role="img" aria-label="二维码" shape-rendering="crispEdges"><path fill="#0a0a0a" d="${d}"/></svg>`; return s
}
