// Everything a person can do on the website that isn't already one of the assistant's own tools, as named actions: the
// website's own pages (members, points, the relay, the word lists, the films on the front page: siteactions-main.js) and
// the studio's pages (siteactions-studio.js). An action calls the very thing the button on the page calls, as the person
// who is talking, so the same rules hold and the page shows the result.
//
// The assistant sees two tools (mcp/server.js): site_actions lists an area, site_do runs one action. An action:
//   { id, label, does, args, asks, reads, run(args, c) }
//   label   what the person reads on the step and on the Allow card (Chinese)
//   does    what it is for, for the model
//   args    { name: 'what it is' }; a name ending in ? may be left out
//   asks    why the person must agree first: 'delete' | 'paid' | 'account' | 'change', or null. Such an action must call
//           c.ok or c.secret before it changes anything; doAction checks that it did.
//   reads   it only looks
//   run     c.api(method, path, body)   the website's own interface, as this person
//           c.ipc(channel, ...args)     the studio's, the one its pages use
//           await c.ok(why, show)       the Allow card: why (one sentence, with the price or what is lost), show { 名称: 值 }
//           await c.secret(why, fields, show) → { field: value }: a card where the person types what the assistant must not
//                                       see (passwords, the relay's key): fields [{ name, label, optional, open: true for a word that is no secret }]
//           the value may carry handOver: [{ path | url, name, kind: 'file' | 'video' | 'sound' }], given to the person in the chat
import { MAIN_AREAS } from './siteactions-main.js'
import { STUDIO_AREAS } from './siteactions-studio.js'

export const AREAS = { ...MAIN_AREAS, ...STUDIO_AREAS }
const ALL = new Map(Object.entries(AREAS).flatMap(([area, a]) => a.actions.map((x) => [x.id, { ...x, area }])))
export const actionOf = (id) => ALL.get(String(id || '')) || null
export const allActions = () => [...ALL.values()]
// An ordinary member's assistant (memberchat.js): what their own pages do, and nothing of the studio's or the
// administrators'. Named one by one, so an action added later is not theirs until it is written here. The website checks
// again by itself: every call goes to it as this person.
const MEMBER = {
  site: { about: 'opening a page of the website for the person, or logging them out', ids: ['open_page', 'log_out'] },
  account: { about: 'their own account: name, password, points', ids: ['my_account', 'my_points_history', 'rename_me', 'change_my_password'], note: 'Never ask for a password in the chat: the action shows a card where they type it, and you do not see it.' },
  movies: {
    about: 'their own films (影片), step by step: type, story, characters, script, shots, pictures, video, sound, cut, export, share, and the recycle bin',
    ids: [
      'list_movies', 'start_movie', 'get_movie', 'change_movie', 'set_novice_pictures', 'delete_movie', 'restore_movie', 'purge_movie', 'empty_movie_bin', 'copy_movie', 'follow_movie',
      'list_movie_versions', 'save_movie_version', 'restore_movie_version', 'movie_issues', 'answer_movie_question', 'read_script_into_movie', 'decide_movie_items', 'suggest_movie_endings', 'write_movie_text',
      'plan_movie_shots', 'split_movie_shots', 'write_movie_prompts', 'set_movie_actor', 'list_movie_files', 'add_movie_file', 'delete_movie_file', 'list_movie_models',
      'draw_movie_pictures', 'make_movie_video', 'movie_jobs', 'cancel_movie_job', 'choose_movie_take', 'dub_movie_lines', 'make_movie_sound', 'movie_rough_cut', 'check_movie_cut',
      'export_movie', 'movie_exports', 'retry_movie_export', 'share_movie', 'unshare_movie', 'list_looks'
    ]
  }
}
export const MEMBER_AREAS = Object.fromEntries(
  Object.entries(MEMBER).map(([k, m]) => {
    const own = AREAS[k].note
    return [k, { about: m.about, note: m.note || own, actions: m.ids.map((id) => ({ ...ALL.get(id), ...(ALL.get(id).member || {}) })) }]
  })
)
// The mini-program's assistant (memberchat.js miniPrompt): one clip from one idea.
const MINI = {
  clips: { about: 'their own short clips: make one, make one again, see how it is going, show it', ids: ['make_clip', 'clip_choices', 'show_clip', 'list_clips'] },
  account: { about: 'their own points', ids: ['my_account', 'my_points_history'] }
}
const MINI_AREAS = Object.fromEntries(Object.entries(MINI).map(([k, m]) => [k, { about: m.about, actions: m.ids.map((id) => ALL.get(id)) }]))
const MINI_MINE = new Map(Object.values(MINI_AREAS).flatMap((a) => a.actions.map((x) => [x.id, x])))
export const areasFor = ({ member = false, mini = false } = {}) => (mini ? MINI_AREAS : member ? MEMBER_AREAS : AREAS)
const MINE = new Map(Object.values(MEMBER_AREAS).flatMap((a) => a.actions.map((x) => [x.id, x])))
export const actionLabel = (id) => actionOf(id)?.label || null
export const actionReads = (id) => !!actionOf(id)?.reads

const WHY = { delete: 'asks them first (deletes)', paid: 'asks them first (costs points)', account: 'asks them first', change: 'asks them first' }
export const describe = (x) => `${x.id}(${Object.entries(x.args || {}).map(([k, v]) => `${k}: ${v}`).join('; ')}) ${x.does}${x.asks ? ` [${WHY[x.asks]}]` : ''}`
export function listArea(area, { member = false, mini = false } = {}) {
  const areas = areasFor({ member, mini })
  const a = Object.hasOwn(areas, String(area)) ? areas[area] : null
  if (!a) throw new Error(`There's no area called "${area}". The areas: ${Object.entries(areas).map(([k, v]) => `${k} (${v.about})`).join('; ')}.`)
  return `${a.about}\n${a.note ? `${a.note}\n` : ''}${a.actions.map((x) => `- ${describe(x)}`).join('\n')}`
}

export async function doAction(id, args, c, { member = false, mini = false } = {}) {
  const mine = mini ? MINI_MINE : MINE
  const x = member ? mine.get(String(id || '')) : actionOf(id)
  // asked for again on the website, in the same chat
  if (!x && member && !mini && ALL.get(id)?.area === 'clips') throw new Error('This action works only in the mini-program. On the website use start_movie, change_movie and make_movie_video.')
  if (!x && member && !mini && actionOf(id)) throw new Error(`“${actionOf(id).label}”这件事只有管理员能做，没有执行。`)
  if (!x) {
    const words = String(id || '').toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 2)
    const near = (member ? [...mine.values()] : allActions()).map((y) => [y, words.filter((w) => y.id.includes(w)).length]).filter(([, n]) => n).sort((p, q) => q[1] - p[1]).slice(0, 8).map(([y]) => y)
    throw new Error(`There's no action called "${id}". ${near.length ? `Did you mean: ${near.map((y) => y.id).join(', ')}? ` : ''}site_actions lists an area's actions: ${Object.keys(areasFor({ member, mini })).join(', ')}.`)
  }
  const a = args && typeof args === 'object' && !Array.isArray(args) ? args : {}
  const known = new Map(Object.keys(x.args || {}).map((k) => [k.replace(/\?$/, ''), !k.endsWith('?')]))
  const missing = [...known].filter(([k, must]) => must && (a[k] === undefined || a[k] === null || a[k] === '')).map(([k]) => k)
  const extra = Object.keys(a).filter((k) => !known.has(k))
  if (missing.length || extra.length) throw new Error(`Nothing was done. ${missing.length ? `Missing: ${missing.join(', ')}. ` : ''}${extra.length ? `Not an argument here: ${extra.join(', ')}. ` : ''}Use it like this: ${describe(x)}`)
  let asked = false
  const value = await x.run(a, {
    ...c,
    // an action that asks first cannot reach a change before it has asked (a price, a draft of a clip, and what uses a file, are only looks)
    api: async (method, where, body) => {
      if (x.asks && !asked && method !== 'GET' && where !== '/quotes' && !/^\/mini\/(cost|price|pic)\b/.test(where) && !(method === 'DELETE' && /^\/assets\/[^/?]+$/.test(where))) throw new Error(`${id} tried to change something before asking the person. Nothing was done. That is a fault in the website; tell them.`)
      return c.api(method, where, body)
    },
    ok: async (...w) => (await c.ok(...w), (asked = true)),
    secret: async (...w) => {
      const v = await c.secret(...w)
      asked = true
      return v
    }
  })
  // a slip in an action, found by the tests before anyone meets it
  // noCard: this time it was the free, harmless kind of the action, and it was done
  const { noCard, ...rest } = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  if (x.asks && !asked && !noCard && !value?.nothingToDo) throw new Error(`${id} ran without asking the person. That is a fault in the website; tell them.`)
  return noCard ? rest : value ?? { ok: true }
}
