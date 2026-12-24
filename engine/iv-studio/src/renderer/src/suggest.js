// What the Dashboard's "What if?" box types while it's empty (Matthew 2026-12-21): ideas made from what the person has
// been working on. Within reason: it only uses the names they gave their characters and projects and the time of year,
// worked out on this PC. It never repeats a prompt, a shot's name (those start as the prompt's first words) or a file's
// name, and says nothing personal in Incognito.
export const STARTERS = [
  '黎明时分，一只狐狸走过结冰的湖面',
  '暴风雨将至，守塔人点亮了灯塔',
  '小机器人在天台上给最后一株植物浇水',
  '一列旧火车驶进爬满藤蔓的车站'
]
const SOLO = [
  '{a}在雨里追赶末班车',
  '{a}推开一扇昨天还不存在的门',
  '{a}穿过夜市，霓虹映在湿漉漉的街上',
  '{a}捡到一封写着自己名字的信',
  '{a}在空荡荡的餐馆里独自跳舞',
  '整座城市熄灯时，{a}抬起了头'
]
const PAIR = ['{a}和{b}挤在小车里为一张地图争吵', '{a}和{b}十年后重逢', '{a}教{b}滑冰', '{a}和{b}在天台分吃最后一块披萨']
const SEASON = {
  winter: ['{a}接住今年的第一片雪', '水晶球里的小村庄活了过来'],
  spring: ['{a}骑车穿过落花', '一座花园在快进中苏醒'],
  summer: ['日落时，{a}跃入大海', '一辆冰淇淋车在沙丘间被追赶'],
  autumn: ['{a}踢开满街的落叶', '黄昏里，稻草人转过了头']
}
const seasonOf = (month) => ['winter', 'winter', 'spring', 'spring', 'spring', 'summer', 'summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter'][month]
const first = (name) => String(name || '').trim().split(/\s+/)[0]
const UNTITLED = /^(未命名|untitled|new |my (film|project))/i
const RECENT_DAYS = 45

// { characters: [{ id, name }], shots: [{ character, updatedAt }], films: [{ id, name, kind, step, updatedAt }], incognito,
// now } → up to six [{ text, film? }], the most relevant first; film: the project it's about (Try it opens it).
export function suggestions({ characters = [], shots = [], films = [], incognito = false, now = new Date() } = {}) {
  if (incognito) return STARTERS.map((text) => ({ text }))
  const day = Math.floor(now.getTime() / 864e5)
  const pick = (list, k = 0) => list[(day + k) % list.length]
  const fresh = (x) => now.getTime() - new Date(x.updatedAt || 0).getTime() < RECENT_DAYS * 864e5
  // the cast, whoever was in a shot most recently first
  const used = new Map()
  for (const s of shots) if (s.character && s.character !== 'none' && (used.get(s.character) || '') < String(s.updatedAt || '')) used.set(s.character, String(s.updatedAt || ''))
  const cast = characters.filter((c) => first(c.name)).sort((x, y) => (used.get(y.id) || '').localeCompare(used.get(x.id) || ''))
  const [a, b] = cast.map((c) => first(c.name))
  const fill = (t) => t.replace('{a}', a).replace('{b}', b)
  const film = films.filter((f) => f.step !== 'watch' && f.name && !UNTITLED.test(f.name) && fresh(f)).sort((x, y) => String(y.updatedAt).localeCompare(String(x.updatedAt)))[0]
  const season = SEASON[seasonOf(now.getMonth())]
  const out = [
    film && { text: `接着做《${film.name}》`, film: film.id },
    a && { text: fill(pick(SOLO)) },
    a && b && a !== b && { text: fill(pick(PAIR)) },
    { text: a ? fill(season[0]) : season[1] },
    a && { text: fill(pick(SOLO, 3)) },
    { text: pick(STARTERS) },
    ...(a ? [] : STARTERS.filter((t) => t !== pick(STARTERS)).map((text) => ({ text })))
  ].filter(Boolean)
  return out.slice(0, 6)
}
