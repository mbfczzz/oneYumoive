// The video models Create offers. Every one runs online through the person's own relay (the 'fal' route: the server's
// bridge.rs turns it into the relay's calls); with no relay set up, Create says so in place of the run
// button. Pure data and helpers, so the window and the tests read the same list.
//
// Characters: every model carries a person's characters as their pictures (face first, then three-quarter, full
// body...) for references, their look in words, and each picture's job written into the prompt. First / last frame
// takes no extra pictures, so there the character is only named.
export const PROVIDERS = {
  fal: { mark: 'fal', name: '中转站', short: '中转站', tab: '中转站', ready: (s) => !!s.falKey, known: (s) => s.falKey != null }
}
const routes = [{ payer: 'fal', provider: 'fal' }]
export const MODELS = [
  {
    id: 'seedance',
    name: 'Seedance 2.5',
    note: '最多 30 个图片、视频和声音参考，4 到 30 秒',
    good: '大动作，一次带很多参考',
    sample: { file: 'model-seedance.mp4', what: 'Seedance 2.5 拍的：大雨里跑进咖啡馆' },
    routes
  },
  {
    id: 'happywan',
    name: 'HappyWan',
    note: '最长 45 秒，480p 到 1080p，自带声音',
    good: '最长的一镜到底，光影有情绪',
    sample: { file: 'model-happywan.mp4', what: 'HappyWan 拍的：守塔人提灯走上旋梯' },
    routes
  },
  {
    id: 'kling45',
    name: 'Kling 4.5',
    note: '1080p，3 到 45 秒',
    good: '动作连贯，画面干净',
    sample: { file: 'model-kling45.mp4', what: 'Kling 4.5 拍的：雨夜在楼顶之间跳跃' },
    routes
  }
]
export const modelOf = (id) => MODELS.find((m) => m.id === id) || MODELS[0]
export const MORE_MODELS = MODELS

// The routes of a model that are set up now. status: { falKey } (null while it's still being read)
export const readyRoutes = (id, status = {}) => modelOf(id).routes.filter((r) => PROVIDERS[r.provider].ready(status))
export const hasRoute = (id, status = {}) => readyRoutes(id, status).length > 0
// The route to pay with; null when none is set up.
export const pickRoute = (id, status = {}) => readyRoutes(id, status)[0] || null
// True while no route is ready yet but the relay's key is still being read.
export const stillChecking = (id, status = {}) => !hasRoute(id, status) && modelOf(id).routes.some((r) => !PROVIDERS[r.provider].known(status))
// The providers that would let a model run.
export const providersFor = (id) => modelOf(id).routes.map((r) => ({ id: r.provider, ...PROVIDERS[r.provider] }))

// One line for a model's row in the picker.
export function routeLine(id, status = {}) {
  if (stillChecking(id, status)) return '正在检查中转站…'
  return hasRoute(id, status) ? '已接入中转站' : '中转站里还没有'
}

// "a", "a or b", "a, b or c"
export const orList = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} or ${xs.at(-1)}` : xs[0] || '')

// How a model carries the person's characters, in a few words for the picker.
export const characterLine = () => '带上角色的参考图和外貌描述'
