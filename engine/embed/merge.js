// The studio's side of what it shares with the main site: its Projects page also lists the main site's films, and a
// new short film or commercial asks which of the two ways to make it.
const site = window.top
export const inSite = window !== window.top
const STEPS = { type: '类型', medium: '呈现', style: '画风', length: '时长', story: '故事', paste: '长文', people: '角色', persona: '性格', ending: '主线', scenes: '分场', changes: '变化', place: '场景', emotion: '表演', fight: '动作运镜', lines: '台词', brief: '创作要求', positions: '站位', timing: '时间', shots: '分镜画面', prompts: '提示词', models: '模型', quote: '费用', progress: '生成进度', cut: '粗剪', sound: '声音字幕', export: '导出' }
const ORDER = Object.keys(STEPS)
const api = async (method, path, body) => {
  const r = await fetch('/api' + path, { method, headers: { 'x-yy': '1', 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
  const v = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(v.error || '主站没有回应，请稍后再试。')
  return v
}
// ?v= matches PIC in web/js/core.js: bump both when the built-in pictures change, or browsers keep the old ones for a day
const PIC = '?v=2'
// the 960-wide copies: these show in tiles of a few hundred pixels
const picture = (id) => (!id ? null : id.startsWith('lib:') ? `/img/md/${id.slice(4)}.webp${PIC}` : `/api/assets/${id}?w=640`)
export const mainFilms = async () => {
  if (!inSite) return []
  return (await api('GET', '/projects')).map((p) => {
    const at = ORDER.indexOf(p.last_step)
    return { id: p.id, kind: 'guide', name: p.title, logline: [p.type, p.medium, `${Math.round(p.duration_ms / 1000)} 秒`].filter(Boolean).join(' · '), coverSrc: picture(p.cover), aspect: p.aspect, shots: p.shots, updatedAt: new Date(p.updated).toISOString(), step: p.last_step || 'type', stepName: STEPS[p.last_step] || '类型', done: Math.max(1, at + 1) / ORDER.length }
  })
}
export const openFilm = (p) => void (site.location.hash = `#/p/${p.id}/${p.step}`)
export const removeFilm = (p) => api('DELETE', `/projects/${p.id}`)
const make = async (kind) => {
  const v = await api('POST', '/projects', { fields: { video_type: kind === 'ad' ? 'product' : 'film' } })
  site.location.hash = `#/p/${v.id}/type`
}
/** true: go on with the studio's own project; false: closed, or the main site's guided film was started */
export const studioWay = (kind) => {
  if (!inSite) return Promise.resolve(true)
  return new Promise((ok, no) => {
    const d = document.createElement('dialog')
    d.className = 'way'
    d.setAttribute('aria-label', '想怎么做？')
    d.innerHTML = `<h2>${kind === 'ad' ? '这支广告片' : '这部短片'}想怎么做？</h2><div><button type="button" data-way="guide"><i style="background-image:url(/img/md/type-film.webp${PIC})"></i><b>一步步引导</b><span>按顺序选画风、角色、场景和台词，每段一次生成，自动排好粗剪。适合第一次做。</span></button><button type="button" data-way="studio"><i style="background-image:url(/img/md/scene-camera.webp${PIC})"></i><b>自己写剧本</b><span>写好剧本或让助手写，一个镜头拍几条，挑满意的留下。适合想逐镜把关。</span></button></div><div class="yy-foot"><button type="button" class="btn" data-way="">取消</button></div>`
    const end = (way) => {
      d.close()
      d.remove()
      if (way === 'guide') return make(kind).then(() => ok(false), no)
      ok(way === 'studio')
    }
    d.addEventListener('cancel', (e) => (e.preventDefault(), end('')))
    d.addEventListener('keydown', (e) => e.key === 'Escape' && e.stopPropagation())
    d.addEventListener('click', (e) => {
      const b = e.target.closest('[data-way]')
      if (b) end(b.dataset.way)
    })
    document.body.append(d)
    d.showModal()
  })
}
/** the page is shown again after a visit to the main site, where a film may have changed */
export const onShown = (f) => {
  window.addEventListener('yy:show', f)
  return () => window.removeEventListener('yy:show', f)
}
