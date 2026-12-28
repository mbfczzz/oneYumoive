// A film shot's video model ("Filmed with"): which models a shot can use, a suggested one with a one-line reason, and a
// rough price. No files and no imports, so the service (productions.js), the window (Projects.jsx) and the tests read
// the same rules.
//
// A shot's pick is sh.video = { engine, payer, by } (by: 'person' or 'suggestion'); none means the film's own model
// (settings.video). Every model runs online through the relay: its price is shown and agreed before anything starts.

export const PAID = ['seedance', 'happywan']
export const NAMES = { seedance: 'Seedance 2.5', happywan: 'HappyWan', kling45: 'Kling 4.5' }
export const SHORT = { seedance: 'Seedance', happywan: 'HappyWan', kling45: 'Kling' }
export const PAYERS = { fal: '模型服务' }
// the routes each model has (renderer/providers.js MODELS)
export const ROUTES = { seedance: ['fal'], happywan: ['fal'] }
// the length each model makes, in seconds; a film shot is 1-15 s today
export const LENGTH = { seedance: [4, 30], happywan: [4, 45], kling45: [4, 45] }

// A rough price a second for one take, in dollars. The exact price is quoted when the shot is filmed (the queue's
// confirm); these are "about": Seedance at 720p, HappyWan at 720p.
export const RATE = { 'seedance:fal': 0.473, 'happywan:fal': 0.1 }

// The model a shot is filmed with: its own pick, else the film's.
export function shotVideo(film, sh) {
  const e = sh?.video?.engine
  if (ROUTES[e]) return { engine: e, payer: 'fal', by: sh.video.by || 'person' }
  return { engine: ROUTES[film?.settings?.video] ? film.settings.video : 'seedance', payer: 'fal', by: 'film' }
}
// The model its prompt is written for: each model has its own prompt form.
export const promptTarget = (film, sh) => shotVideo(film, sh).engine

// About what one take costs: { usd }, or null when there is no price for it.
export function estimate(engine, payer = 'fal', seconds = 5, takes = 1) {
  const r = RATE[`${engine}:${payer}`]
  if (!r) return null
  // a take is made in whole seconds, rounded up so it covers the shot (what the builders send)
  const s = Math.max(LENGTH[engine]?.[0] || 1, Math.ceil(Number(seconds) || 5)) * Math.max(1, takes)
  return { usd: Math.round(r * s * 1000) / 1000 }
}

// Whether a shot can be filmed with a model: { ok, why } (why says what to do instead). ready(payer): whether the
// relay is set up (the window knows; the service passes nothing and checks only what the shot itself allows).
export function canUse(film, sc, sh, engine, payer = null, { ready } = {}) {
  const name = NAMES[engine]
  if (!name) return { ok: false, why: 'Not a video model IV Studio knows.' }
  const max = LENGTH[engine][1]
  const secs = Number(sh.seconds) || 5
  if (secs > max) return { ok: false, why: `${name} makes shots up to ${max} s; this one is ${secs} s.` }
  if (payer && !ROUTES[engine]?.includes(payer)) return { ok: false, why: `${name} doesn’t run on ${PAYERS[payer] || payer}.` }
  if (ready && !ready('fal')) return { ok: false, why: `${name} needs a provider: add ${PAYERS.fal} in Settings → Providers.` }
  return { ok: true, why: null }
}

// The model to suggest for a shot, { engine, payer, why, price }: the film's own, so the whole film matches.
export function suggest(film, sc, sh) {
  const own = shotVideo({ settings: film?.settings }, null)
  return { engine: own.engine, payer: 'fal', why: `和全片一致: ${NAMES[own.engine]}`, price: estimate(own.engine, 'fal', sh?.seconds) }
}

// The film's mix and what its shots come to, for the board: { counts: { seedance: 3 }, usd: 7.1 }
export function filmMix(film) {
  const counts = {}
  let usd = 0
  for (const sc of film?.scenes || [])
    for (const sh of sc.shots || []) {
      const v = shotVideo(film, sh)
      counts[v.engine] = (counts[v.engine] || 0) + 1
      usd += estimate(v.engine, v.payer, sh.seconds)?.usd || 0
    }
  return { counts, usd: Math.round(usd * 1000) / 1000 }
}

// A music video's scene (musicvideo.js) read as a shot, so the same rules apply: its length and its own pick, else the
// music video's model (mv.video).
export const sceneShot = (scene) => ({ id: scene.id, action: String(scene.prompt || ''), seconds: Math.round((Number(scene.end) - Number(scene.start)) * 100) / 100, video: scene.video })
const mvFilm = (mv) => ({ settings: { video: mv?.video } })
export const suggestScene = (scene, mv) => suggest(mvFilm(mv), null, sceneShot(scene))
export const sceneVideo = (scene, mv) => shotVideo(mvFilm(mv), sceneShot(scene))
export const sceneCanUse = (scene, engine, payer, opts) => canUse({}, null, sceneShot(scene), engine, payer, opts)
