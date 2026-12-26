// The Cinematography picker's phrases: a Chinese prompt gets them in Chinese, an English one as Slate wrote them; added
// once, and taken out again without a trace.   node test/setup-phrases.mjs
import assert from 'node:assert'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { ANIME_LANGUAGES, ANIME_PALETTES, ANIME_STYLES, ANIME_TEMPOS, animeIdea, animeLookLines, animePrompt } from '../src/service/anime.js'
import { inChinese } from '../src/service/bible.js'
import { loadSlate, setupSnippets, withoutSetups, withSetups } from '../src/service/filmcraft.js'

const resources = process.env.IV_RESOURCES || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'resources')
const slate = loadSlate(resources)
let n = 0
const ok = (what, f) => (f(), n++, console.log('ok ', what))

ok('every setup has its phrase in Chinese, one sentence or more, no two alike', () => {
  const all = slate.setups.flatMap((g) => g.items)
  assert.equal(all.length, 165)
  for (const s of all) assert.ok(inChinese(s.zh) && !inChinese(s.snippet) && /。$/.test(s.zh) && !/[,;"]/.test(s.zh), `${s.id}: ${s.zh}`)
  assert.equal(new Set(all.map((s) => s.zh)).size, 165)
})
const two = ['handheld-urgency', 'neon-practicals']
ok('a Chinese prompt: the sentences follow on, with a full stop before the first', () => {
  const zh = setupSnippets(slate, two, true)
  const out = withSetups('雨夜的码头', zh)
  assert.equal(out, `雨夜的码头。${zh[0].snippet}${zh[1].snippet}`)
  assert.equal(withSetups(out, zh), out)
  assert.equal(withSetups('她说：“别走。”', zh.slice(0, 1)), `她说：“别走。”${zh[0].snippet}`)
  assert.equal(withoutSetups(out, zh), '雨夜的码头。')
  assert.equal(withSetups('', zh), `${zh[0].snippet}${zh[1].snippet}`)
})
ok('an English prompt: as before, after a space', () => {
  const en = setupSnippets(slate, two)
  const out = withSetups('A pier in the rain.', en)
  assert.equal(out, `A pier in the rain. ${en[0].snippet} ${en[1].snippet}`)
  assert.equal(withoutSetups(out, en), 'A pier in the rain.')
})
ok('an anime scene in Chinese gets its look in Chinese, whatever is chosen; an English one as before', () => {
  for (const s of ANIME_STYLES) for (const p of ANIME_PALETTES) for (const t of ANIME_TEMPOS) for (const [language] of ANIME_LANGUAGES) for (const sound of [true, false]) {
    const w = animeLookLines({ style: s.id, palette: p.id, tempo: t.id, language, sound }, true)
    assert.ok(!/[A-Za-z]|undefined|，，|。。/.test(w), w)
  }
  const out = animePrompt('雨夜，少女跑过天桥。', { style: 'retro', palette: 'neon', tempo: 'brisk', language: 'ja' })
  assert.match(out, /^雨夜，少女跑过天桥。\n\n手绘二维动画，.*霓虹夜色.*节奏明快.*台词说日语。$/s)
  assert.equal(animePrompt(out, { style: 'mecha' }), out)
  assert.match(animePrompt('A girl runs over the bridge.', { style: 'retro' }), /\n\nHand-drawn 2D anime, /)
  assert.match(animeIdea('少女找到那封信', { style: 'watercolor' }), /手绘水彩/)
})
console.log(`${n} checks passed`)
