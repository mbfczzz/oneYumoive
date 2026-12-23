// 首页的三维画面：飞散的画面 → 走马灯 → 胶片 → 画面墙 → 银幕。原生 WebGL2，不依赖别的库
// 按主色的色相排好，相邻画面的颜色才会平滑过渡
const PICS = 'scene-neon type-commerce type-product type-visit type-bio scene-station act-punch scene-camera end-photo still-4 style-hkneon style-ink scene-bridge look-cyber act-cloud style-heal end-shutter still-6 scene-seacity style-cel end-water still-1 still-2 still-3 still-5 scene-dock medium-live type-film medium-mix medium-2d style-future medium-stopmo medium-3d act-desert act-ball look-ancient type-drama look-rain medium-sketch style-hollywood look-3d look-2d'.split(' ')
const W = 384, H = 240, TAU = Math.PI * 2, PITCH = 1.72
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), mix = (a, b, t) => a + (b - a) * t, ease = (t) => t * t * t * (t * (6 * t - 15) + 10)
const rnd = (i, k) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x) }
// 欧拉角（先滚转，再俯仰，再偏航）→ 四元数
const quat = (p, y, r) => { const a = Math.cos(p / 2), b = Math.sin(p / 2), c = Math.cos(y / 2), d = Math.sin(y / 2), e = Math.cos(r / 2), f = Math.sin(r / 2); return [b * c * e + a * d * f, a * d * e - b * c * f, a * c * f - b * d * e, a * c * e + b * d * f] }
const mul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]]
const turn = (q, [x, y, z]) => { const [a, b, c, w] = q, tx = 2 * (b * z - c * y), ty = 2 * (c * x - a * z), tz = 2 * (a * y - b * x); return [x + w * tx + b * tz - c * ty, y + w * ty + c * tx - a * tz, z + w * tz + a * ty - b * tx] }

const VS = `#version 300 es
layout(location=0) in vec2 a; layout(location=1) in vec4 p; layout(location=2) in vec4 q; layout(location=3) in vec4 o;
uniform vec4 cam; uniform vec2 look; uniform float mirror; out vec2 uv; out vec3 n; out vec3 v; out float far; flat out vec4 k;
vec3 rot(vec4 q, vec3 x){ return x + 2.*cross(q.xyz, cross(q.xyz, x) + q.w*x); }
void main(){
  vec2 c = a*vec2(.8,.5)*p.w; float b = o.x/p.w; vec3 l = vec3(c, 0.), m = vec3(0.,0.,1.);
  if (abs(b) > 1e-3) { l = vec3(sin(c.x*b)/b, c.y, (cos(c.x*b)-1.)/b); m = vec3(sin(c.x*b), 0., cos(c.x*b)); }
  vec3 w = rot(q, l) + p.xyz; n = rot(q, m); if (mirror > 0.) { w.y = -mirror*2. - w.y; n.y = -n.y; }
  w -= vec3(0.,0.,0.); float cy = cos(look.x), sy = sin(look.x), cx = cos(look.y), sx = sin(look.y);
  w = vec3(cy*w.x + sy*w.z, w.y, -sy*w.x + cy*w.z); n = vec3(cy*n.x + sy*n.z, n.y, -sy*n.x + cy*n.z);
  w = vec3(w.x, cx*w.y - sx*w.z, sx*w.y + cx*w.z); n = vec3(n.x, cx*n.y - sx*n.z, sx*n.y + cx*n.z);
  w.z -= cam.z; v = w; far = -w.z; uv = a*.5+.5; k = o;
  gl_Position = vec4(w.x*cam.x, w.y*cam.y, (-w.z - .2)*1.01 - .2, -w.z);
}`
const FS = `#version 300 es
precision highp float; precision highp sampler2DArray;
in vec2 uv; in vec3 n; in vec3 v; in float far; flat in vec4 k; out vec4 c;
uniform sampler2DArray pics; uniform sampler2D cover; uniform float film, speed, mirror, mid, sheen, floorY;
vec3 pic(vec2 u){ return k.y < 0. ? texture(cover, vec2(u.x, u.y)).rgb : texture(pics, vec3(u, k.y)).rgb; }
void main(){
  bool back = gl_FrontFacing; if (mirror > 0.) back = !back; vec2 u = vec2(back ? 1.-uv.x : uv.x, 1.-uv.y);
  vec2 d = abs(uv-.5)*vec2(1.6,1.) - vec2(.8,.5) + .055*(1.-film)*k.w; float r = length(max(d,0.)) + min(max(d.x,d.y),0.) - .055*(1.-film)*k.w, e = fwidth(r)+1e-4, al = 1. - smoothstep(-e, e*.3, r); if (al < .01) discard;
  float ca = .0008 + speed*.014; vec3 t = vec3(pic(u+vec2(ca,0.)).r, pic(u).g, pic(u-vec2(ca,0.)).b);
  // 胶片状态：上下黑边和齿孔
  float edge = max(smoothstep(.115,.105,uv.y), smoothstep(.885,.895,uv.y)); vec2 h = vec2(fract(uv.x*9.)-.5, (uv.y < .5 ? uv.y : 1.-uv.y) - .056);
  float hole = 1. - smoothstep(-.03,.03, max(abs(h.x)-.24, (abs(h.y)-.026)*9.)); float gap = smoothstep(.988,.994, abs(uv.x-.5)*2.);
  t = mix(t, mix(vec3(.02), vec3(.62), hole), max(edge, gap*.9)*film);
  vec3 N = normalize(n)*(back ? -1. : 1.), V = normalize(-v); float f = pow(1.-clamp(abs(dot(N,V)),0.,1.), 2.5);
  float lit = .62 + .5*clamp(dot(N, normalize(vec3(-.35,.5,.9))),0.,1.); t *= back ? lit*.42 : mix(1., lit, sheen);
  t += sheen*(f*.22 + pow(clamp(dot(reflect(-V,N), normalize(vec3(-.3,.45,1.))),0.,1.), 28.)*.16);
  float fog = clamp((far-mid)/11.,0.,1.); t = mix(t, vec3(0.), fog*fog*sheen*.55 + fog*sheen*.25); al *= k.z;
  if (mirror > 0.) al *= .3*smoothstep(-2.6, .1, v.y + floorY); c = vec4(t*al, al);
}`
const BV = `#version 300 es
out vec2 u; void main(){ vec2 p = vec2((gl_VertexID<<1)&2, gl_VertexID&2); u = p; gl_Position = vec4(p*2.-1., 0., 1.); }`
// 背景：放映机光束和尘埃
const BF = `#version 300 es
precision highp float; in vec2 u; out vec4 c; uniform float t, beam, asp; uniform vec2 mo;
float h(vec2 p){ return fract(sin(dot(p,vec2(41.3,289.1)))*45758.5453); } float ns(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
float dust(vec2 p, float s){ vec2 g = p*s + vec2(t*.05, t*.03*s*.2), i = floor(g); float r = h(i); vec2 o = vec2(h(i+7.), h(i+13.))*.7+.15; float d = length(fract(g)-o); return step(.72, r)*smoothstep(.05*r, .0, d)*(.4+.6*sin(t*(.6+r)+r*40.)); }
void main(){
  vec2 p = (u-.5)*vec2(asp,1.); vec3 b = vec3(0.); vec2 s = p - vec2(.62*asp*.5, .72); float an = atan(s.x, -s.y) + .55 - mo.x*.06, w = exp(-an*an*22.), sm = .55+.45*ns(vec2(an*16.+t*.08, length(s)*2.6-t*.12)); b += vec3(.92,.96,1.)*w*sm*beam*.13*exp(-length(s)*.8);
  b += vec3(.9)*(dust(p,9.)+dust(p+3.,16.)*.7)*(.18+w*1.4*beam); b += (h(u*917.+fract(t))-.5)*.01; c = vec4(b,1.);
}`

/** el：画布；at()：返回当前在第几幕（可带小数）；covers：用户自己的封面，混进画面里 */
export function stage(el, { at, covers = [], intro = true, dim = 1, need3d = false }) {
  // 先问有没有硬件加速；没有的话，首页用最低画质的静止画面，登录页直接放剧照
  const o = { antialias: true, alpha: false, powerPreference: 'high-performance' }; let gl = el.getContext('webgl2', { ...o, failIfMajorPerformanceCaveat: true }); const soft = !gl; if (soft && need3d) return null; gl ||= el.getContext('webgl2', { ...o, antialias: false }); if (!gl) return null
  let calm = soft || matchMedia('(prefers-reduced-motion:reduce)').matches, small = Math.min(innerWidth, innerHeight) < 560, ROWS = 3, COLS = small ? 13 : 18, N = ROWS * COLS, R = COLS * PITCH / TAU
  const prog = (a, b) => { const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, a], [gl.FRAGMENT_SHADER, b]]) { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(x)); gl.attachShader(p, x) } gl.linkProgram(p); const u = {}; for (let i = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) - 1; i >= 0; i--) { const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n) } return [p, u] }
  let P, B; try { P = prog(VS, FS); B = prog(BV, BF) } catch (e) { console.warn(e); return null }

  // 贴图：先是深色底，图片到一张换一张
  const list = [...covers.slice(0, 12), ...PICS.map((x) => `/img/${x}.jpg`)].slice(0, 48), pics = gl.createTexture(), cover = gl.createTexture(), cv = document.createElement('canvas'), cx = cv.getContext('2d'); cv.width = W; cv.height = H
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, pics); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 6, gl.RGBA8, W, H, list.length); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, gl.CLAMP_TO_EDGE)
  const af = gl.getExtension('EXT_texture_filter_anisotropic'); if (af) gl.texParameteri(gl.TEXTURE_2D_ARRAY, af.TEXTURE_MAX_ANISOTROPY_EXT, 8)
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, cover); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([26, 26, 26, 255]))
  let dirty = false, dead = false; const put = (im, l) => { const s = Math.max(W / im.width, H / im.height), w = im.width * s, h = im.height * s; cx.drawImage(im, (W - w) / 2, (H - h) / 2, w, h); gl.activeTexture(gl.TEXTURE0); gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, l, W, H, 1, gl.RGBA, gl.UNSIGNED_BYTE, cv); dirty = true }
  cx.fillStyle = '#1a1a1a'; cx.fillRect(0, 0, W, H); gl.activeTexture(gl.TEXTURE0); for (let l = 0; l < list.length; l++) gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, l, W, H, 1, gl.RGBA, gl.UNSIGNED_BYTE, cv)
  list.forEach((s, l) => { const im = new Image(); im.onload = () => { if (!dead) { put(im, l); wake() } }; im.src = s })
  { const im = new Image(); im.onload = () => { if (dead) return; const c2 = document.createElement('canvas'); c2.width = 1505; c2.height = 941; c2.getContext('2d').drawImage(im, (1505 - im.width) / 2, 0); gl.activeTexture(gl.TEXTURE1); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c2); gl.generateMipmap(gl.TEXTURE_2D); wake() }; im.src = '/img/cover.jpg' }

  // 一张卡片：横向分 16 格，好弯成弧面
  const vao = gl.createVertexArray(), grid = []; for (let i = 0; i <= 16; i++) grid.push(i / 8 - 1, -1, i / 8 - 1, 1); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(grid), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
  const data = new Float32Array(N * 12), buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW); for (let i = 0; i < 3; i++) { gl.enableVertexAttribArray(i + 1); gl.vertexAttribPointer(i + 1, 4, gl.FLOAT, false, 48, i * 16); gl.vertexAttribDivisor(i + 1, 1) }
  const none = gl.createVertexArray()

  // 胶片走的路线：一条闭合的三维曲线，按弧长取点
  const knot = (w) => [Math.sin(2 * w) * 6.4 + Math.sin(w) * 1.6, Math.sin(3 * w + 0.6) * 2.1, Math.cos(2 * w) * 3.6 - 2.6], path = []; let len = 0; { let q = knot(0); for (let i = 0; i <= 900; i++) { const p = knot(i / 900 * TAU); len += Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); path.push([len, ...p]); q = p } }
  const on = (s) => { s = ((s % len) + len) % len; let a = 0, b = 900; while (b - a > 1) { const m = (a + b) >> 1; path[m][0] <= s ? (a = m) : (b = m) } const A = path[a], Z = path[b], f = (s - A[0]) / (Z[0] - A[0] || 1); return [mix(A[1], Z[1], f), mix(A[2], Z[2], f), mix(A[3], Z[3], f)] }
  let T = 0, spin = 0, wide = true, fx = 1, fy = 1, dist = 9
  // 每一幕里第 i 张卡片的位置、朝向、大小、弯曲
  const ring = (i, tilt, ox, oy, r, sz) => { const row = i % ROWS, c = (i / ROWS) | 0, a = c / COLS * TAU + row * 0.12 + spin * (row === 1 ? -1 : 1) * (0.8 + row * 0.12), q0 = quat(tilt[0], 0, tilt[1]), p = turn(q0, [Math.sin(a) * r, (1 - row) * 1.09 * sz, Math.cos(a) * r]); return [p[0] + ox, p[1] + oy, p[2] - 3, mul(q0, quat(0, a, 0)), sz, sz / r] }
  const acts = [
    (i) => { const a = i * 2.39996, d = 0.36 + 0.64 * Math.sqrt((i + 0.5) / N), z = rnd(i, 3) * 9 - 7.5, sp = (dist - z) / dist, X = Math.min(6.6, 3.9 * fy / fx), x = Math.cos(a) * d * X, y = Math.sin(a) * d * 4.3; return [x * sp + Math.sin(T * 0.25 + i) * 0.16, y * sp + Math.sin(T * 0.32 + i * 1.7) * 0.2, z, quat(Math.sin(T * 0.2 + i) * 0.3 + rnd(i, 1) * 0.7 - 0.35, Math.sin(T * 0.17 + i * 2) * 0.35 + rnd(i, 2) * 1.5 - 0.75, rnd(i, 4) * 0.7 - 0.35), wide ? 0.95 : 0.72, 0.25] },
    (i) => ring(i, [0.2, wide ? -0.12 : -0.08], wide ? 3 : 0, wide ? 0.1 : 1.5, R * (wide ? 0.86 : 0.72), wide ? 0.86 : 0.72),
    (i) => { const st = len / N, s = i * st + spin * 5, p = on(s), a = on(s - 0.4), b = on(s + 0.4), y = (u, v) => Math.atan2(-(v[2] - u[2]), v[0] - u[0]), h = Math.hypot(b[0] - a[0], b[2] - a[2]); let k = y(p, b) - y(a, p); k = Math.atan2(Math.sin(k), Math.cos(k)); return [p[0], p[1] + (wide ? -0.5 : 1.3), p[2], quat(0, y(a, b), Math.atan2(b[1] - a[1], h)), st / 1.6 * 1.004, clamp(k / 0.4, -0.9, 0.9) * st / 1.6] },
    (i) => { const cols = wide ? 9 : 6, rows = Math.ceil(N / cols), c = i % cols, r = (i / cols) | 0, q = mul(quat(-0.92, 0, 0), quat(0, 0, 0.42)), y = (((r + T * 0.12) % rows) + rows) % rows, p = turn(q, [(c - (cols - 1) / 2) * 1.7, (y - rows / 2 + 0.5) * 1.1, Math.sin(T * 0.6 + c * 0.7 + r) * 0.16]); return [p[0] + (wide ? -3.3 : 0), p[1] + (wide ? -0.2 : 1.2), p[2] - 0.6, q, 1, 0, clamp(Math.min(y, rows - y) * 2)] },
    (i) => { if (!i) { const z = 2, d = dist - z; return [0, 0, z, [0, 0, 0, 1], Math.max(d / fy * 2, d / fx * 2 / 1.6) * 1.03, 0] } const a = i * 2.39996; return [Math.cos(a) * 15, Math.sin(a) * 11, rnd(i, 5) * 6, quat(rnd(i, 1) * 3, rnd(i, 2) * 3, 0), 1, 0] },
    // 登录后的首页：一圈画面绕着标题转
    (i) => ring(i, [0.3, -0.1], 0, wide ? -0.2 : 0.2, R * (wide ? 1.18 : 0.95), wide ? 0.92 : 0.8)
  ]
  const FILM = [0, 0, 1, 0, 0, 0], MIRROR = [0, 1, 0, 0, 0, 0], order = [...Array(N).keys()], pos = Array.from({ length: N }, () => ({}))
  let cur = at(), raf = 0, last = 0, t0 = 0, vel = 0, mx = 0, my = 0, sx = 0, sy = 0, shown = true, need = true, low = soft ? 3 : 0, mips = 0, slow = 0, seen = 0, prev = 0
  const size = () => { const r = el.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, small ? 1.6 : 1.75) * [1, 0.7, 0.5, 0.5][low]; el.width = Math.max(1, r.width * d); el.height = Math.max(1, r.height * d); const a = r.width / Math.max(1, r.height); wide = a > 1.05; fy = 2.4; fx = fy / a; dist = wide ? 9 : 10.5; wake() }
  function draw(now) {
    raf = 0; if (dead || !shown || document.hidden) { last = prev = 0; return }
    const dt = last ? clamp((now - last) / 1000, 0.001, 0.05) : 0.016; last = now; t0 ||= now
    const to = at(), was = cur; cur = calm ? to : mix(cur, to, 1 - Math.exp(-dt * 5)); if (Math.abs(to - cur) < 1e-4) cur = to
    // 跟不上就逐级降低画质；降到底还慢，就只在滚动时才画
    const gap = prev ? now - prev : 0; prev = now; if (gap > 0 && gap < 1000 && ++seen > 8) { slow = mix(slow, gap, 0.12); if (slow > 38 && seen > 26 && low < 3) { low++; seen = 0; slow = 0; if (low === 3) { calm = true; t0 = 1 } else size() } }
    vel = mix(vel, Math.min(1, Math.abs(cur - was) / dt * 0.9), 0.12); if (calm) vel = 0; else { T += dt; spin += dt * (0.11 + vel * 0.9) } sx = mix(sx, mx, 1 - Math.exp(-dt * 4)); sy = mix(sy, my, 1 - Math.exp(-dt * 4))
    const a = clamp(Math.floor(cur), 0, 5), b = Math.min(5, a + 1), f = cur - a, born = intro && !calm ? (now - t0) / 1000 : 9
    for (let i = 0; i < N; i++) {
      // 每张卡片错开一点出发，看起来像一阵风卷过去
      const k = f > 0 ? ease(clamp((f - 0.12 - rnd(i, 7) * 0.2) / 0.56)) : 0, A = acts[a](i), Z = k > 0 ? acts[b](i) : A, arc = Math.sin(k * Math.PI), o = pos[i]
      let x = mix(A[0], Z[0], k), y = mix(A[1], Z[1], k) + arc * (rnd(i, 8) - 0.5) * 2.4, z = mix(A[2], Z[2], k) + arc * (rnd(i, 9) - 0.3) * 2.6, q = A[3], s = mix(A[4], Z[4], k), al = mix(A[6] ?? 1, Z[6] ?? 1, k)
      if (k > 0) { const w = Z[3], g = q[0] * w[0] + q[1] * w[1] + q[2] * w[2] + q[3] * w[3] < 0 ? -1 : 1; q = q.map((v, j) => mix(v, w[j] * g, k)); const l = Math.hypot(...q) || 1; q = q.map((v) => v / l) }
      if (born < 3) { const e = 1 - Math.pow(1 - clamp((born - rnd(i, 6) * 0.7) / 1.7), 4); x *= e; y *= e; z = mix(-16, z, e); s *= mix(0.1, 1, e); al *= clamp(e * 2.5); q = mul(quat(0, (1 - e) * 5, (1 - e) * 2), q) }
      Object.assign(o, { x, y, z, q, s, al, b: mix(A[5], Z[5], k), r: i || cur < 3.02 ? 1 : 1 - clamp((cur - 3) * 1.4) })
    }
    const cy = Math.cos(sx * 0.16), si = Math.sin(sx * 0.16); order.sort((i, j) => (-si * pos[i].x + cy * pos[i].z) - (-si * pos[j].x + cy * pos[j].z))
    order.forEach((i, n) => { const o = pos[i]; data.set([o.x, o.y, o.z, o.s, ...o.q, o.b, i ? (i - 1) % list.length : covers.length && cur > 4.5 ? 0 : -1, o.al, o.r], n * 12) })
    // 图片陆续到达，攒一攒再重算缩略层
    if (dirty && (now - mips > 300)) { gl.activeTexture(gl.TEXTURE0); gl.generateMipmap(gl.TEXTURE_2D_ARRAY); dirty = false; mips = now } else if (dirty) need = true
    gl.viewport(0, 0, el.width, el.height); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.bindVertexArray(none); gl.useProgram(B[0]); gl.uniform1f(B[1].t, T); gl.uniform1f(B[1].beam, dim); gl.uniform1f(B[1].asp, el.width / el.height); gl.uniform2f(B[1].mo, sx, sy); gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.clear(gl.DEPTH_BUFFER_BIT); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, data)
    const U = P[1], on2 = (l) => mix(l[a], l[b], ease(f)), end = clamp(cur - 3) * (cur <= 4 ? 1 : 0); gl.useProgram(P[0]); gl.uniform1i(U.pics, 0); gl.uniform1i(U.cover, 1); gl.uniform4f(U.cam, fx, fy, dist, 0); gl.uniform2f(U.look, sx * 0.16 * (1 - end), sy * 0.1 * (1 - end)); gl.uniform1f(U.film, on2(FILM)); gl.uniform1f(U.speed, vel); gl.uniform1f(U.mid, dist + 0.5); gl.uniform1f(U.sheen, 1 - end * end); gl.uniform1f(U.floorY, 2.6)
    const mir = wide ? on2(MIRROR) : 0; if (mir > 0.35) { gl.uniform1f(U.mirror, 2.15); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 34, N); gl.clear(gl.DEPTH_BUFFER_BIT) }
    gl.uniform1f(U.mirror, 0); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 34, N)
    if (!calm || dirty || cur !== to) { need = false; raf ||= requestAnimationFrame(draw) }
  }
  function wake() { need = true; if (!raf && !dead) raf = requestAnimationFrame(draw) }
  const move = (e) => { if (calm || e.pointerType === 'touch') return; mx = e.clientX / innerWidth * 2 - 1; my = e.clientY / innerHeight * 2 - 1 }
  const ro = new ResizeObserver(size), io = new IntersectionObserver(([e]) => { shown = e.isIntersecting; if (shown) wake() }); ro.observe(el); io.observe(el)
  const lost = (e) => { e.preventDefault(); stop(); el.classList.add('off') }
  addEventListener('pointermove', move, { passive: true }); addEventListener('scroll', wake, { passive: true }); document.addEventListener('visibilitychange', wake); el.addEventListener('webglcontextlost', lost)
  function stop() { if (dead) return; dead = true; cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); removeEventListener('pointermove', move); removeEventListener('scroll', wake); document.removeEventListener('visibilitychange', wake); el.removeEventListener('webglcontextlost', lost); gl.getExtension('WEBGL_lose_context')?.loseContext() }
  size(); return { stop, wake }
}
