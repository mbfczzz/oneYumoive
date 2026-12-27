// 首页的三维画面：飞散的画面 → 走马灯 → 胶片 → 画面墙 → 银幕。原生 WebGL2，不依赖别的库
// 画法：线性光 → 按镜头光圈算每张画面的虚化 → 高动态画布 → 光晕、暗角、颗粒一起合成
import { PIC } from './core.js'
// 按主色的色相排好，相邻画面的颜色才会平滑过渡
const PICS = 'scene-neon type-bio scene-station act-punch scene-camera end-photo still-4 style-hkneon style-ink scene-bridge look-cyber act-cloud end-shutter still-6 scene-seacity style-cel end-water still-1 still-2 still-3 still-5 scene-dock type-film style-future medium-stopmo act-desert look-ancient type-drama look-rain medium-sketch style-hollywood look-2d'.split(' ')
/** 画面墙上一张随附图的地址。带着版本号：换过图以后访客那边存着的旧图才会换掉 */
export const wallPic = (x) => `/img/wall/${x}.webp${PIC}`
const TAU = Math.PI * 2, PITCH = 1.72
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), mix = (a, b, t) => a + (b - a) * t, ease = (t) => t * t * t * (t * (6 * t - 15) + 10)
const rnd = (i, k) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x) }
// 欧拉角（先滚转，再俯仰，再偏航）→ 四元数
const quat = (p, y, r) => { const a = Math.cos(p / 2), b = Math.sin(p / 2), c = Math.cos(y / 2), d = Math.sin(y / 2), e = Math.cos(r / 2), f = Math.sin(r / 2); return [b * c * e + a * d * f, a * d * e - b * c * f, a * c * f - b * d * e, a * c * e + b * d * f] }
const mul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]]
const turn = (q, [x, y, z]) => { const [a, b, c, w] = q, tx = 2 * (b * z - c * y), ty = 2 * (c * x - a * z), tz = 2 * (a * y - b * x); return [x + w * tx + b * tz - c * ty, y + w * ty + c * tx - a * tz, z + w * tz + a * ty - b * tx] }


const VS = `#version 300 es
layout(location=0) in vec2 a; layout(location=1) in vec4 p; layout(location=2) in vec4 q; layout(location=3) in vec4 o;
uniform vec4 cam; uniform vec3 look, lens; uniform float mirror, film; out vec2 uv; out vec3 n; out vec3 v; out float far, high; flat out vec4 k; flat out float size;
vec3 rot(vec4 q, vec3 x){ return x + 2.*cross(q.xyz, cross(q.xyz, x) + q.w*x); }
void main(){
  // 虚掉的画面边缘会往外化开，先把格子放大一圈
  float soft = min(.42*p.w, lens.y*abs(cam.z - p.z - lens.x)/lens.x*1.3 + (mirror > 0. ? .34 : 0.) + .012);
  vec2 c = a*(vec2(.8,.5)*p.w + vec2(soft*(1.-film), soft)); float b = o.x/p.w; vec3 l = vec3(c, 0.), m = vec3(0.,0.,1.);
  if (abs(b) > 1e-3) { l = vec3(sin(c.x*b)/b, c.y, (cos(c.x*b)-1.)/b); m = vec3(sin(c.x*b), 0., cos(c.x*b)); }
  vec3 w = rot(q, l) + p.xyz; n = rot(q, m); high = w.y + mirror; if (mirror > 0.) { w.y = -mirror*2. - w.y; n.y = -n.y; }
  float cy = cos(look.x), sy = sin(look.x), cx = cos(look.y), sx = sin(look.y), cr = cos(look.z), sr = sin(look.z);
  w = vec3(cy*w.x + sy*w.z, w.y, -sy*w.x + cy*w.z); n = vec3(cy*n.x + sy*n.z, n.y, -sy*n.x + cy*n.z);
  w = vec3(w.x, cx*w.y - sx*w.z, sx*w.y + cx*w.z); n = vec3(n.x, cx*n.y - sx*n.z, sx*n.y + cx*n.z);
  w.xy = mat2(cr, sr, -sr, cr)*w.xy; n.xy = mat2(cr, sr, -sr, cr)*n.xy;
  w.z -= cam.z; v = w; far = -w.z; uv = c/(vec2(1.6,1.)*p.w) + .5; k = o; size = p.w;
  gl_Position = vec4(w.x*cam.x, w.y*cam.y, (-w.z - .2)*1.01 - .2, -w.z);
}`
const FS = `#version 300 es
precision highp float; precision highp sampler2DArray;
in vec2 uv; in vec3 n; in vec3 v; in float far, high; flat in vec4 k; flat in float size; out vec4 c;
uniform sampler2DArray pics; uniform sampler2D cover; uniform vec3 lens; uniform float film, mirror, sheen, res, haze, inner; uniform int taps;
vec3 at(vec2 u, float l){ return k.y < 0. ? textureLod(cover, u, l + 1.).rgb : textureLod(pics, vec3(u, k.y), l).rgb; }
void main(){
  bool back = gl_FrontFacing; if (mirror > 0.) back = !back; vec2 u = vec2(back ? 1.-uv.x : uv.x, 1.-uv.y);
  // 离对焦面越远越虚；地面上的倒影越高越散
  float r0 = lens.y*max(0., abs(far-lens.x)/lens.x - lens.z); if (mirror > 0.) r0 += .012 + .085*max(high, 0.); r0 = min(r0, .4*size)/size;
  float px = max(length(dFdx(uv)*vec2(1.6,1.)), length(dFdy(uv)*vec2(1.6,1.))), base = log2(max(px*res, 1e-4)), cr = .018*k.w*(1.-film);
  vec2 d = abs(uv-.5)*vec2(1.6,1.) - vec2(.8,.5) + cr; d.x = mix(d.x, min(d.x,-1.), step(.5,film)); float r = length(max(d,0.)) + min(max(d.x,d.y),0.) - cr, e = r0 + px*.75, al = 1. - smoothstep(-e, e, r); if (al < .004) discard;
  vec3 t; if (r0 < px*1.2) t = k.y < 0. ? texture(cover, u).rgb : texture(pics, vec3(u, k.y)).rgb;
  else if (taps == 0) t = at(clamp(u, .004, .996), max(base, log2(max(r0*res*.9, 1.)))); // 最低档直接取缩略层
  else { // 光斑：亮的地方权重更大，虚化后才会像真镜头那样一颗颗亮起来
    float l = max(base, log2(max(r0*res*1.9/sqrt(float(taps)), 1.))), W = 0.; t = vec3(0.);
    for (int i = 0; i < taps; i++) { float g = float(i)*2.39996, q = sqrt((float(i)+.5)/float(taps)); vec3 s = at(clamp(u + vec2(cos(g)/1.6, sin(g))*q*r0, .004, .996), l); float w = 1. + 7.*pow(dot(s, vec3(.21,.72,.07)), 2.); t += s*w; W += w; } t /= W; }
  vec3 N = normalize(n)*(back ? -1. : 1.), V = normalize(-v), R = reflect(-V, N); float nv = clamp(dot(N,V),0.,1.), fr = .035 + .965*pow(1.-nv, 5.);
  // 胶片：片基、齿孔、画格间隔
  float s = r0 + px, y = min(uv.y, 1.-uv.y), edge = 1. - smoothstep(.112-s, .118+s, y), gap = smoothstep(.489-s*.6, .493+s*.6, abs(uv.x-.5)), base2 = max(edge, gap)*film;
  vec2 h = vec2((fract(uv.x*9.)-.5)/9.*1.6, y-.056); vec2 hd = abs(h) - vec2(.038,.021) + .009; float hr = length(max(hd,0.)) + min(max(hd.x,hd.y),0.) - .009, hole = (1. - smoothstep(-s, s, hr))*film, lip = (1. - smoothstep(0., .008+s, abs(hr)))*film;
  // 头顶一条柔光箱，扫过表面时才看得见
  float box = smoothstep(.62,.0,abs(R.y-.62))*smoothstep(1.1,.1,abs(R.x+.15)), shade = mix(1., .5 + .5*smoothstep(-.1,.95,nv), sheen);
  t = mix(t*(1.12 + .22*film)*shade, vec3(.020,.017,.015) + box*.10 + lip*.16, base2); if (back) t *= mix(film > .5 ? .30 : .10, .9, inner);
  t += sheen*box*fr*(film > .5 ? 1.7 : .9);
  // 玻璃片的侧边：迎着顶光的那条边会亮
  float lineW = max(.0045, px*1.1), rim = smoothstep(-lineW*2.2, -lineW*.6, r)*sheen*(1.-film)*clamp(1.-r0*22.,0.,1.); t += rim*(.008 + .16*smoothstep(.55,1.,uv.y)*smoothstep(.7,.0,abs(uv.x-.35)));
  al *= k.z*(1.-hole); float fog = 1. - exp(-max(far-lens.x*.9, 0.)*haze*sheen); t = mix(t, vec3(.0022,.0025,.003), fog);
  if (mirror > 0.) al *= (.10 + .5*pow(1.-clamp(V.y,0.,1.), 5.))*exp(-max(high,0.)*.62); c = vec4(t*al, al);
}`
const BV = `#version 300 es
out vec2 u; void main(){ vec2 p = vec2((gl_VertexID<<1)&2, gl_VertexID&2); u = p; gl_Position = vec4(p*2.-1., 0., 1.); }`
const NOISE = `float h(vec2 p){ vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q, q.yzx+33.33); return fract((q.x+q.y)*q.z); }`
// 背景：黑棚里的一束放映光，和虚掉的浮尘
const BF = `#version 300 es
precision highp float; in vec2 u; out vec4 c; uniform float t, beam, asp, floorOn; uniform vec2 mo; ${NOISE}
float ns(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
float fb(vec2 p){ return ns(p)*.5 + ns(p*2.03+7.)*.27 + ns(p*4.1+3.)*.15 + ns(p*8.3)*.08; }
float dust(vec2 p, float s, float big){ vec2 g = p*s + vec2(t*.035, -t*.02), i = floor(g); float r = h(i+s); vec2 o = vec2(h(i+7.3), h(i+13.7))*.6+.2; float d = length(fract(g)-o), R = big*(.4+.6*h(i+3.1)); return step(.86, r)*(1.-smoothstep(R*.3, R, d))*(.55+.45*sin(t*(.3+r*.5)+r*60.))/(R*R*900.); }
void main(){
  vec2 p = (u-.5)*vec2(asp,1.) - mo*.012; vec2 s = p - vec2(.36*asp, .82); float an = atan(s.x, -s.y) + .62, L = length(s), w = exp(-an*an*16.), sm = .35 + 1.1*fb(vec2(an*5.+t*.02, L*1.5-t*.045));
  float haze = w*sm*exp(-L*1.15)*beam; vec3 b = vec3(.0009,.0010,.0013) + vec3(.84,.92,1.)*haze*.045;
  b += vec3(.9,.95,1.)*(dust(p, 5., .16)*.5 + dust(p+3., 11., .10))*(.002 + haze*.34);
  b += vec3(.75,.85,1.)*floorOn*.004*exp(-pow((u.y-.12)*5.,2.))*exp(-pow((u.x-.62)*2.,2.)); c = vec4(b, 1.);
}`
// 光晕：逐级缩小再逐级放大叠加
const DF = `#version 300 es
precision highp float; in vec2 u; out vec4 c; uniform sampler2D s; uniform float first;
void main(){ vec2 d = 1./vec2(textureSize(s,0)); vec3 x = vec3(0.); float W = 0.; for (int i=-1;i<=1;i++) for (int j=-1;j<=1;j++) { vec3 q = texture(s, u+vec2(i,j)*d*1.2).rgb; float w = (i==0?2.:1.)*(j==0?2.:1.); if (first > .5) w /= 1.+max(q.r,max(q.g,q.b)); x += q*w; W += w; } c = vec4(x/W, 1.); }`
const UF = `#version 300 es
precision highp float; in vec2 u; out vec4 c; uniform sampler2D s; uniform float k;
void main(){ vec2 d = 1./vec2(textureSize(s,0)); vec3 x = texture(s,u).rgb*4.; for (int i=0;i<4;i++) { vec2 o = vec2(i<2?1.:-1., i%2==0?1.:-1.); x += texture(s,u+o*d).rgb*2. + texture(s, u+vec2(o.x*float(i%3==0), o.y*float(i%3!=0))*d*2.).rgb; } c = vec4(x/16.*k, 1.); }`
// 最后冲印：边缘色散、推拉时的径向拖影、暗角、高光滚降、颗粒
const CF = `#version 300 es
precision highp float; in vec2 u; out vec4 c; uniform sampler2D s, glow; uniform float t, speed, open, plain, asp, bloom; ${NOISE}
void main(){
  vec2 d = u-.5; float r2 = dot(d*vec2(asp,1.), d*vec2(asp,1.))/(.25*(asp*asp+1.)); vec3 x; vec2 ca = d*r2*.0022*plain;
  if (speed > .02) { x = vec3(0.); float j = h(gl_FragCoord.xy); for (int i=0;i<10;i++) { float z = 1. - (float(i)+j)/10.*speed*.075*r2; x += vec3(texture(s,.5+d*z+ca).r, texture(s,.5+d*z).g, texture(s,.5+d*z-ca).b); } x *= .1; }
  else x = vec3(texture(s,u+ca).r, texture(s,u).g, texture(s,u-ca).b);
  x += texture(glow,u).rgb*bloom*plain; x *= mix(1., 1.-.42*smoothstep(.25,1.15,r2), plain)*open;
  x = mix(x, 1.-exp(-(x-.7)/.3)*.3, step(.7, x)); x = mix(x*12.92, 1.055*pow(max(x,1e-5), vec3(1./2.4))-.055, step(.0031308, x));
  float l = dot(x, vec3(.3,.6,.1)), g = h(gl_FragCoord.xy + fract(t*7.13)*vec2(311.,173.)) + h(gl_FragCoord.xy + fract(t*3.71)*vec2(97.,419.)+9.) - 1.; x += g*(.007 + .030*l*(1.-l)*2.2); c = vec4(x, 1.);
}`

/** el：画布；at()：返回当前在第几幕（可带小数）；covers：用户自己的封面，混进画面里 */
export function stage(el, { at, covers = [], clips = {}, intro = true, dim = 1, need3d = false, roof, lost: gone }) {
  // 先问有没有硬件加速；没有的话，首页用最低画质的静止画面，登录页直接放剧照
  const o = { antialias: false, alpha: false, depth: false, powerPreference: 'high-performance' }; let gl = el.getContext('webgl2', { ...o, failIfMajorPerformanceCaveat: true }); let soft = !gl; if (soft && need3d) return null; gl ||= el.getContext('webgl2', o); if (!gl) return null
  // 有的浏览器用处理器硬算也不说，看名字认出来
  { const x = gl.getExtension('WEBGL_debug_renderer_info'); if (!soft && /swiftshader|llvmpipe|softpipe|basic render|software/i.test(gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '')) { soft = true; if (need3d) return null } }
  const small = Math.min(innerWidth, innerHeight) < 560, ROWS = 3, COLS = small ? 13 : 18, BASE = ROWS * COLS, N = small ? 54 : 84, R = COLS * PITCH / TAU, W = small || soft ? 512 : 768, H = W / 1.6
  let calm = soft || matchMedia('(prefers-reduced-motion:reduce)').matches
  const prog = (a, b) => { const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, a], [gl.FRAGMENT_SHADER, b]]) { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(x)); gl.attachShader(p, x) } gl.linkProgram(p); const u = {}; for (let i = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) - 1; i >= 0; i--) { const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n) } return [p, u] }
  let P, B, D, U2, C; try { P = prog(VS, FS); B = prog(BV, BF); D = prog(BV, DF); U2 = prog(BV, UF); C = prog(BV, CF) } catch (e) { console.warn(e); return null }

  // 高动态画布：显卡不支持半浮点时退回普通画布
  const hdr = gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'), fmt = hdr ? [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT] : [gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE]
  const main = { t: gl.createTexture(), f: gl.createFramebuffer(), z: gl.createRenderbuffer() }, chain = Array.from({ length: 6 }, () => ({ t: gl.createTexture(), f: gl.createFramebuffer() }))
  const room = (b, w, h) => { b.w = Math.max(1, w | 0); b.h = Math.max(1, h | 0); gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, b.t); gl.texImage2D(gl.TEXTURE_2D, 0, fmt[0], b.w, b.h, 0, fmt[1], fmt[2], null); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); gl.bindFramebuffer(gl.FRAMEBUFFER, b.f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, b.t, 0); if (b.z) { gl.bindRenderbuffer(gl.RENDERBUFFER, b.z); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, b.w, b.h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, b.z) } }

  // 贴图：图片到一张、亮一张，没到之前不占位
  const list = [...covers.slice(0, 12), ...PICS.map(wallPic)].slice(0, 40), pics = gl.createTexture(), cover = gl.createTexture(), cv = document.createElement('canvas'), cx = cv.getContext('2d'), queue = [], born = new Map(); cv.width = W; cv.height = H
  const af = gl.getExtension('EXT_texture_filter_anisotropic'), tune = (k) => { gl.texParameteri(k, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(k, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(k, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); if (af) gl.texParameteri(k, af.TEXTURE_MAX_ANISOTROPY_EXT, 8) }
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, pics); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 8, gl.SRGB8_ALPHA8, W, H, list.length); tune(gl.TEXTURE_2D_ARRAY)
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, cover); gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255])); tune(gl.TEXTURE_2D)
  let dead = false, fresh = [], mips = 0
  // 活的画面：有短片的那几张轮流在墙上放（同时最多三段，机器吃力时两段，小屏一段；要求减少动态或没有硬件加速时不放）。
  // 每帧把短片的画面画进它那一层，连同下两级缩略层（稍虚的也跟着动）；开头结尾各有不到半秒和原图叠化，放完一遍换回原图，轮到别的。
  // clips：贴图地址 → 短片地址
  const clipAt = list.map((s) => clips[s] || ''), ims = [], shows = [], played = new Map(), h1 = document.createElement('canvas'), h2 = document.createElement('canvas'), x1 = h1.getContext('2d'), x2 = h2.getContext('2d'); h1.width = W >> 1; h1.height = H >> 1; h2.width = W >> 2; h2.height = H >> 2
  let rest = clipAt.some(Boolean) ? 0 : Infinity // 一段短片都没有就不用找
  const lay = (src, w, h) => { const k = Math.max(W / w, H / h); cx.drawImage(src, (W - w * k) / 2, (H - h * k) / 2, w * k, h * k) }
  const send = (l) => { x1.drawImage(cv, 0, 0, h1.width, h1.height); x2.drawImage(h1, 0, 0, h2.width, h2.height); gl.activeTexture(gl.TEXTURE0); [cv, h1, h2].forEach((c, i) => gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, i, 0, 0, l, c.width, c.height, 1, gl.RGBA, gl.UNSIGNED_BYTE, c)) }
  const quit = (sh) => { const i = shows.indexOf(sh); if (i >= 0) shows.splice(i, 1); const v = sh.v, im = ims[sh.l]; v.pause(); v.removeAttribute('src'); try { v.load() } catch {} if (!dead && im) { lay(im, im.width, im.height); send(sh.l) } }
  function live(now, yaw, pitch, L) {
    for (const sh of [...shows]) {
      const v = sh.v; if (sh.bad || v.ended) { played.set(sh.l, now); if (sh.bad) clipAt[sh.l] = ''; quit(sh); rest = now + 350; continue }
      if (v.readyState < 2 || v.currentTime === sh.t) continue
      sh.t = v.currentTime; lay(v, v.videoWidth, v.videoHeight); const d = v.duration || 0, a = Math.max(1 - sh.t / 0.45, d ? 1 - (d - sh.t) / 0.45 : 0), im = ims[sh.l]
      if (a > 0 && im) { cx.globalAlpha = Math.min(1, a); lay(im, im.width, im.height); cx.globalAlpha = 1 } send(sh.l)
    }
    if (now < rest || shows.length >= (small || low > 1 ? 1 : low ? 2 : 3) || queue.length || fresh.length) return
    // 挑一张：在画面里、对着镜头、清楚、够大的；刚放过的先歇着
    const cy = Math.cos(yaw), sy2 = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), focus = dist + L[0]; let best = -1, top = 0.02
    for (let i = 1; i < N; i++) {
      const o = pos[i], l = o.l; if (l < 0 || !clipAt[l] || !ims[l] || o.al < 0.7 || shows.some((x) => x.l === l) || now - (played.get(l) ?? -1e9) < 9000 || turn(o.q, [0, 0, 1])[2] < 0.5) continue
      const x = cy * o.x + sy2 * o.z, z0 = -sy2 * o.x + cy * o.z, y = cp * o.y - sp * z0, far = dist - (sp * o.y + cp * z0); if (far < 1) continue
      const nx = x * fx / far, ny = y * fy / far; if (Math.abs(nx) > 0.86 || Math.abs(ny) > 0.82) continue
      const sc = o.s / far / (1 + 14 * Math.max(0, Math.abs(far - focus) / focus - L[2])) * (1 - 0.35 * Math.hypot(nx, ny)); if (sc > top) { top = sc; best = l }
    }
    if (best < 0) { rest = now + 600; return }
    const v = document.createElement('video'), sh = { l: best, v, t: -1, bad: false }; v.muted = true; v.playsInline = true; v.preload = 'auto'; v.addEventListener('error', () => { sh.bad = true }); v.src = clipAt[best]; shows.push(sh); rest = now + 700; v.play().catch(() => { sh.bad = true })
  }
  const put = ([im, l]) => { const s = Math.max(W / im.width, H / im.height), w = im.width * s, h = im.height * s; cx.drawImage(im, (W - w) / 2, (H - h) / 2, w, h); gl.activeTexture(gl.TEXTURE0); gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, l, W, H, 1, gl.RGBA, gl.UNSIGNED_BYTE, cv); fresh.push(l) }
  list.forEach((s, l) => { const im = new Image(); im.onload = () => { if (!dead) { ims[l] = im; queue.push([im, l]); wake() } }; im.src = s })
  { const im = new Image(); im.onload = () => { if (dead) return; const c2 = document.createElement('canvas'); c2.width = 1505; c2.height = 941; c2.getContext('2d').drawImage(im, (1505 - im.width) / 2, 0); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, cover); gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, c2); gl.generateMipmap(gl.TEXTURE_2D); born.set(-1, -9); wake() }; im.src = `/img/hd/cover.jpg${PIC}` }

  // 一张卡片：横向分 24 格，好弯成弧面
  const vao = gl.createVertexArray(), grid = []; for (let i = 0; i <= 24; i++) grid.push(i / 12 - 1, -1, i / 12 - 1, 1); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(grid), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
  const data = new Float32Array(N * 12), buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW); for (let i = 0; i < 3; i++) { gl.enableVertexAttribArray(i + 1); gl.vertexAttribPointer(i + 1, 4, gl.FLOAT, false, 48, i * 16); gl.vertexAttribDivisor(i + 1, 1) }
  const none = gl.createVertexArray()

  // 胶片走的路线：一条闭合的三维曲线，按弧长取点
  const knot = (w) => [Math.sin(2 * w) * 6.4 + Math.sin(w) * 1.6, Math.sin(3 * w + 0.6) * 2.1, Math.cos(2 * w) * 3.6 - 2.6], path = []; let len = 0; { let q = knot(0); for (let i = 0; i <= 900; i++) { const p = knot(i / 900 * TAU); len += Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); path.push([len, ...p]); q = p } }
  const on = (s) => { s = ((s % len) + len) % len; let a = 0, b = 900; while (b - a > 1) { const m = (a + b) >> 1; path[m][0] <= s ? (a = m) : (b = m) } const A = path[a], Z = path[b], f = (s - A[0]) / (Z[0] - A[0] || 1); return [mix(A[1], Z[1], f), mix(A[2], Z[2], f), mix(A[3], Z[3], f)] }
  let T = 0, spin = 0, fly = 0, wide = true, fx = 1, fy = 1, dist = 9, slope = 0.69, mid = 1.17, goal = [0.69, 1.17], roofAt = 0
  // 每一幕里第 i 张卡片的位置、朝向、大小、弯曲、透明度
  const ring = (i, tilt, ox, oy, oz, r, sz) => { if (i >= BASE) return [Math.sin(i) * 14, 9 + rnd(i, 2) * 4, -8, [0, 0, 0, 1], 0.5, 0, 0]; const row = i % ROWS, c = (i / ROWS) | 0, a = c / COLS * TAU + row * 0.12 + spin * (row === 1 ? -1 : 1) * (0.8 + row * 0.12), q0 = quat(tilt[0], 0, tilt[1]), p = turn(q0, [Math.sin(a) * r, (1 - row) * 1.055 * sz, Math.cos(a) * r]); return [p[0] + ox, p[1] + oy, p[2] + oz, mul(q0, quat(0, a, 0)), sz, sz / r] }
  // 登录后的首页（横屏）：一圈画面沿一条斜着的轨道绕标题转。近的一侧在标题下面，远的一侧从标题头顶绕过去，上下是同一圈；每张画面自己始终立着
  const RO = R * 1.36, orbit = (i) => { if (i >= BASE) return [Math.sin(i) * 14, 9 + rnd(i, 2) * 4, -8, [0, 0, 0, 1], 0.5, 0, 0]; const row = i % ROWS, c = (i / ROWS) | 0, a = c / COLS * TAU + row * 0.12 + spin * (row === 1 ? -1 : 1) * (0.8 + row * 0.12), z = Math.cos(a) * RO; return [Math.sin(a) * RO, mid - z * Math.sin(slope) + (1 - row) * 1.055 * 1.28, z * Math.cos(slope) - 4, quat(0, a, 0), 1.28, 1.28 / RO] }
  // 轨道该斜多少、悬多高：近的一侧落在画面下沿外一点，远的一侧（中间那一排）落在画面的 top 这个高度（1 是画面顶上）。太陡了画面会叠成一摞，最多斜到五十来度
  const aim = (top) => { const D = dist + 4, kF = top / fy, kN = 1.05 / fy, A = (kF + kN) * D / (2 * RO), B = (kF - kN) / 2, c = Math.max(Math.cos(0.9), (-A * B + Math.sqrt(Math.max(0, B * B + 1 - A * A))) / (B * B + 1)), sn = Math.sqrt(1 - c * c); return [Math.atan2(sn, c), RO * sn - kN * (D - RO * c)] }
  const DEEP = 46, NEAR = 7.6
  const acts = [
    // 画面从远处的黑暗里迎面而来，从镜头两侧掠过
    (i) => { const z = NEAR - ((((i / N * DEEP) - fly) % DEEP) + DEEP) % DEEP, a = i * 2.39996 + 0.5 + T * 0.012, r = (wide ? 3.9 : 2.7) + rnd(i, 1) * (wide ? 3.2 : 1.8), x = Math.cos(a) * r * (wide ? 1.32 : 0.72), y = Math.sin(a) * r * (wide ? 0.78 : 1.35); return [x, y, z, quat(-y * 0.045 + Math.sin(T * 0.21 + i) * 0.05, -x * 0.11 + Math.sin(T * 0.17 + i * 2) * 0.06, (rnd(i, 4) - 0.5) * 0.16), wide ? 1.7 : 1.15, 0.05, clamp((z + DEEP - NEAR) / 9) * clamp((NEAR - z) / 1.6)] },
    (i) => ring(i, [0.13, wide ? -0.07 : -0.05], wide ? 2.9 : 0, wide ? 0.3 : 1.6, -3, R * (wide ? 0.92 : 0.74), wide ? 0.92 : 0.74),
    (i) => { const st = len / BASE; if (i >= BASE) return [Math.sin(i) * 14, -9, -8, [0, 0, 0, 1], 0.5, 0, 0]; const s = i * st + spin * 4, p = on(s), a = on(s - 0.4), b = on(s + 0.4), y = (u, v) => Math.atan2(-(v[2] - u[2]), v[0] - u[0]), h = Math.hypot(b[0] - a[0], b[2] - a[2]); let k = y(p, b) - y(a, p); k = Math.atan2(Math.sin(k), Math.cos(k)); return [p[0] + (wide ? 1.2 : 0), p[1] + (wide ? 0.75 : 1.5), p[2], quat(0, y(a, b), Math.atan2(b[1] - a[1], h)), st / 1.6 * 1.004, clamp(k / 0.4, -0.9, 0.9) * st / 1.6] },
    // 一整面画面铺向远处，只有中间一条是清楚的
    (i) => { const cols = wide ? 12 : 6, rows = Math.ceil(N / cols), c = i % cols, r = (i / cols) | 0, y = (((r + T * 0.1) % rows) + rows) % rows, q = mul(quat(-1.2, 0, 0), quat(0, 0, 0.2)), g = wide ? 1.42 : 1.15, p = turn(q, [(c - (cols - 1) / 2) * 1.68 * g, (y - rows / 2 + 0.5) * 1.08 * g, 0]); return [p[0] + (wide ? 0.4 : 0), p[1] + (wide ? -2.1 : -1.2), p[2] - 0.5, q, g, 0, clamp(Math.min(y, rows - y) * 1.6)] },
    (i) => { if (!i) { const z = 2, d = dist - z; return [0, 0, z, [0, 0, 0, 1], Math.max(d / fy * 2, d / fx * 2 / 1.6) * 1.03, 0] } const a = i * 2.39996; return [Math.cos(a) * 15, Math.sin(a) * 11, rnd(i, 5) * 6, quat(rnd(i, 1) * 3, rnd(i, 2) * 3, 0), 1, 0, 0] },
    // 登录后的首页：一圈画面绕着标题转。竖屏太窄，一圈绕不到头顶，照旧只在下面
    (i) => (wide ? orbit(i) : ring(i, [0.17, -0.05], 0, -1.7, -4, R * 1.02, 0.98))
  ]
  // 每一幕的镜头：对焦距离（相对镜头到舞台中心）、光圈、清晰范围
  const LENS = [[1.2, 0.4, 0.2], [-1.1, 0.26, 0.17], [-0.2, 0.2, 0.3], [0.6, 0.42, 0.10], [-2, 0, 1], [-2, 0.075, 0.42]]
  // INNER：这一幕里画面的背面也亮着（首页那一圈，远处那半圈是从里面看过去的）
  const FOG = [0.25, 0.13, 0.1, 0.11, 0.1, 0.12], FILM = [0, 0, 1, 0, 0, 0], MIRROR = [0, 1, 0, 0, 0, 0], INNER = [0, 0, 0, 0, 0, 1], order = [...Array(N).keys()], pos = Array.from({ length: N }, () => ({}))
  let cur = at(), raf = 0, last = 0, t0 = 0, vel = 0, mx = 0, my = 0, sx = 0, sy = 0, shown = true, low = soft ? 3 : calm ? 1 : 0, slow = 0, seen = 0, prev = 0, dirty = false
  const size = () => {
    const r = el.getBoundingClientRect(); let d = Math.min(devicePixelRatio || 1, small ? 1.6 : 1.75) * [1, 0.72, 0.52, 0.6][low]; d = Math.min(d, Math.sqrt((low === 3 ? 3.6e5 : 3.4e6) / Math.max(1, r.width * r.height)))
    el.width = Math.max(1, r.width * d); el.height = Math.max(1, r.height * d); const a = r.width / Math.max(1, r.height); wide = a > 1.05; fy = 2.4; fx = fy / a; dist = wide ? 9 : 10.5
    room(main, el.width, el.height); chain.forEach((b, i) => room(b, el.width / 2 ** (i + 1), el.height / 2 ** (i + 1))); wake()
  }
  const into = (b) => { gl.bindFramebuffer(gl.FRAMEBUFFER, b ? b.f : null); gl.viewport(0, 0, b ? b.w : el.width, b ? b.h : el.height) }, read = (n, b) => { gl.activeTexture(gl.TEXTURE2 + n); gl.bindTexture(gl.TEXTURE_2D, b.t) }
  function draw(now) {
    raf = 0; if (dead || !shown || document.hidden) { last = prev = 0; return }
    const dt = last ? clamp((now - last) / 1000, 0.001, 0.05) : 0.016; last = now; t0 ||= now
    // 轨道跟着标题走：远的那半圈从标题头顶绕过去，不压在字上
    if (now - roofAt > 400) { const first = !roofAt, y = roof?.(); roofAt = now; goal = aim(clamp((y ?? 0.57) + 0.36, 0.78, 1.4)); if (first) [slope, mid] = goal } if (calm) [slope, mid] = goal; else { const k = 1 - Math.exp(-dt * 3); slope = mix(slope, goal[0], k); mid = mix(mid, goal[1], k) }
    const to = at(), was = cur; cur = calm ? to : mix(cur, to, 1 - Math.exp(-dt * 4.2)); if (Math.abs(to - cur) < 1e-4) cur = to
    // 跟不上就逐级降低画质；降到底还慢，就只在滚动时才画
    const gap = prev ? now - prev : 0; prev = now; if (gap > 0 && gap < 5000 && low < 3 && ++seen > 4) { slow = mix(slow || gap, gap, 0.12); const bad = seen > 7 && slow > 160; if (bad || (slow > 38 && seen > 26 && !queue.length)) { low = bad ? 3 : low + 1; seen = 0; slow = 0; if (low === 3) calm = true; size() } }
    // 开场：从黑里亮起来，画面先快后慢地涌过来
    const age = intro && !calm ? (now - t0) / 1000 : 9, rush = Math.exp(-age * 1.5), open = calm ? 1 : clamp(age / 1.6) ** 1.5
    vel = mix(vel, Math.min(1, Math.abs(cur - was) / dt * 0.9), 0.12); if (calm) vel = 0; else { T += dt; spin += dt * (0.075 + vel * 0.8); fly += dt * (0.95 + vel * 9 + rush * 17) } sx = mix(sx, mx, 1 - Math.exp(-dt * 2.6)); sy = mix(sy, my, 1 - Math.exp(-dt * 2.6))
    // 图片陆续到达：每帧传几张，攒一攒再重算缩略层
    for (let n = calm ? 40 : 2; n-- && queue.length;) put(queue.shift())
    if (fresh.length && (calm || now - mips > 260 || !queue.length)) { gl.activeTexture(gl.TEXTURE0); gl.generateMipmap(gl.TEXTURE_2D_ARRAY); fresh.forEach((l) => born.set(l, now)); fresh = []; mips = now }
    dirty = queue.length > 0 || fresh.length > 0
    const a = clamp(Math.floor(cur), 0, 5), b = Math.min(5, a + 1), f = cur - a, lit = (l) => (born.has(l) ? (calm ? 1 : clamp((now - born.get(l)) / 900)) : 0)
    for (let i = 0; i < N; i++) {
      // 每张卡片错开一点出发，看起来像一阵风卷过去
      const k = f > 0 ? ease(clamp((f - 0.12 - rnd(i, 7) * 0.2) / 0.56)) : 0, A = acts[a](i), Z = k > 0 ? acts[b](i) : A, arc = Math.sin(k * Math.PI), o = pos[i]; let q = A[3]
      if (k > 0) { const w = Z[3], g = q[0] * w[0] + q[1] * w[1] + q[2] * w[2] + q[3] * w[3] < 0 ? -1 : 1; q = q.map((v, j) => mix(v, w[j] * g, k)); const l = Math.hypot(...q) || 1; q = q.map((v) => v / l) }
      o.l = i ? (i - 1) % list.length : covers.length && cur > 4.5 ? 0 : -1
      Object.assign(o, { x: mix(A[0], Z[0], k), y: mix(A[1], Z[1], k) + arc * (rnd(i, 8) - 0.5) * 2.2, z: mix(A[2], Z[2], k) + arc * (rnd(i, 9) - 0.6) * 2.4, q, s: mix(A[4], Z[4], k), al: mix(A[6] ?? 1, Z[6] ?? 1, k) * lit(o.l), b: mix(A[5], Z[5], k), r: i || cur < 3.02 ? 1 : 1 - clamp((cur - 3) * 1.4) })
    }
    const on2 = (l) => mix(l[a], l[b], ease(f)), end = clamp(cur - 3) * (cur <= 4 ? 1 : 0), free = 1 - end, yaw = (sx * 0.13 + Math.sin(T * 0.23) * 0.012) * free, pitch = (sy * 0.08 + Math.sin(T * 0.31 + 1) * 0.008) * free, roll = Math.sin(T * 0.19 + 2) * 0.006 * free
    const cy = Math.cos(yaw), si = Math.sin(yaw); order.sort((i, j) => (-si * pos[i].x + cy * pos[i].z) - (-si * pos[j].x + cy * pos[j].z))
    let n = 0; for (const i of order) { const o = pos[i]; if (o.al < 0.004 || o.z > dist - 0.5) continue; data.set([o.x, o.y, o.z, o.s, ...o.q, o.b, o.l, o.al, o.r], n++ * 12) }
    const film = on2(FILM), mir = wide ? on2(MIRROR) : 0, L = LENS[a].map((v, i) => mix(v, LENS[b][i], ease(f))), taps = [22, 14, 9, 0][low]
    if (calm) { if (shows.length) [...shows].forEach(quit) } else live(now, yaw, pitch, L)

    into(main); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.bindVertexArray(none); gl.useProgram(B[0]); gl.uniform1f(B[1].t, T); gl.uniform1f(B[1].beam, dim); gl.uniform1f(B[1].asp, el.width / el.height); gl.uniform1f(B[1].floorOn, mir); gl.uniform2f(B[1].mo, sx, sy); gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.clear(gl.DEPTH_BUFFER_BIT); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); if (on2(FILM) > 0.02) { gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL) } gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, data)
    const U = P[1]; gl.useProgram(P[0]); gl.uniform1i(U.pics, 0); gl.uniform1i(U.cover, 1); gl.uniform4f(U.cam, fx, fy, dist, 0); gl.uniform3f(U.look, yaw, pitch, roll); gl.uniform3f(U.lens, dist + L[0], L[1] * (1 - vel * 0.3), L[2]); gl.uniform1f(U.film, film); gl.uniform1f(U.sheen, 1 - end * end); gl.uniform1f(U.res, H); gl.uniform1f(U.haze, on2(FOG) * (wide ? 1 - 0.5 * on2(INNER) : 1)); gl.uniform1f(U.inner, wide ? on2(INNER) : 0); gl.uniform1i(U.taps, taps)
    if (mir > 0.35 && n) { gl.uniform1f(U.mirror, 2.05); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 50, n); gl.clear(gl.DEPTH_BUFFER_BIT) }
    gl.uniform1f(U.mirror, 0); if (n) gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 50, n)

    // 光晕（最低档不画）
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.bindVertexArray(none); if (low < 3) { gl.useProgram(D[0]); gl.uniform1i(D[1].s, 2); chain.forEach((b, i) => { into(b); read(0, i ? chain[i - 1] : main); gl.uniform1f(D[1].first, i ? 0 : 1); gl.drawArrays(gl.TRIANGLES, 0, 3) })
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.useProgram(U2[0]); gl.uniform1i(U2[1].s, 2); gl.uniform1f(U2[1].k, 0.9); for (let i = chain.length - 1; i > 0; i--) { into(chain[i - 1]); read(0, chain[i]); gl.drawArrays(gl.TRIANGLES, 0, 3) } }
    gl.disable(gl.BLEND); into(null); read(0, main); read(1, chain[0]); const X = C[1]; gl.useProgram(C[0]); gl.uniform1i(X.s, 2); gl.uniform1i(X.glow, 3); gl.uniform1f(X.t, calm ? 1 : T); gl.uniform1f(X.speed, vel + (calm ? 0 : rush * 0.8)); gl.uniform1f(X.open, open); gl.uniform1f(X.plain, 1 - end * 0.7); gl.uniform1f(X.asp, el.width / el.height); gl.uniform1f(X.bloom, low < 3 ? 0.035 : 0); gl.drawArrays(gl.TRIANGLES, 0, 3)
    if (!calm || dirty || cur !== to) raf ||= requestAnimationFrame(draw); else prev = 0
  }
  function wake() { if (!raf && !dead) raf = requestAnimationFrame(draw) }
  const move = (e) => { if (calm || e.pointerType === 'touch') return; mx = e.clientX / innerWidth * 2 - 1; my = e.clientY / innerHeight * 2 - 1 }
  const ro = new ResizeObserver(size), idle = () => shows.forEach((sh) => (shown && !document.hidden ? sh.v.play().catch(() => {}) : sh.v.pause())), io = new IntersectionObserver(([e]) => { shown = e.isIntersecting; idle(); if (shown) wake() }); ro.observe(el); io.observe(el)
  const lost = (e) => { e.preventDefault(); if (dead) return; stop(); gone?.() }
  addEventListener('pointermove', move, { passive: true }); addEventListener('scroll', wake, { passive: true }); document.addEventListener('visibilitychange', wake); document.addEventListener('visibilitychange', idle); el.addEventListener('webglcontextlost', lost)
  function stop() { if (dead) return; dead = true; [...shows].forEach(quit); document.removeEventListener('visibilitychange', idle); cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); removeEventListener('pointermove', move); removeEventListener('scroll', wake); document.removeEventListener('visibilitychange', wake); el.removeEventListener('webglcontextlost', lost); gl.getExtension('WEBGL_lose_context')?.loseContext() }
  size(); return { stop, wake }
}
