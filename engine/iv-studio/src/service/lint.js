// The prompt checker: what H3 is likely to misread in a prompt, found before any GPU time is spent. Pure, so the
// window (Create, a shot's page), the MCP server and the writer's self-repair all share it. Each finding is
// { level: 'error' | 'warning' | 'info', code, message, fix? }: an error blocks a render unless the person renders
// anyway; fix, when given, is the whole prompt with the problem mended. The rules follow MiniMax's own H3 guide
// and what IV Studio's test renders showed.

// The writer sometimes leaves a line out of its prompt. Without its <d> tag H3 makes up its own words,
// so a missing line goes at the end of the last [Shot] paragraph.
export function withLine(prompt, who, line) {
  const words = String(line || '').trim()
  if (!words) return prompt
  const norm = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  const tags = [...prompt.matchAll(/<d>(?:\[[^\]]*\])?([\s\S]*?)<\/d>/g)].map((m) => norm(m[1]))
  if (tags.some((t) => t && (t.includes(norm(words)) || norm(words).includes(t)))) return prompt
  const said = `${who || 'They'} says: <d>[English] ${words.replace(/^["“]|["”]$/g, '')}</d>`
  const cut = prompt.search(/\n\s*\noverall_soundscape:/)
  return cut < 0 ? `${prompt.trimEnd()} ${said}` : `${prompt.slice(0, cut).trimEnd()} ${said}${prompt.slice(cut)}`
}

// H3 has no negative prompt: every noun is something to show, so "No photographs appear anywhere" hung the wall with
// photographs (keys + Sam Wasserman's Imagination Studio found this, twice). IV Studio's own house sentences stay:
// they were tested in renders, and without "No one speaks" H3 invents lines.
const HOUSE_NEGATIVES = [
  /\b(?:no one|nobody) (?:speaks|says anything|talks)\b[^.\n]*[.\n]?/gi,
  /\bthere is no (?:writing|text|lettering)[^.\n]*[.\n]?/gi,
  /\b(?:one|a single|as one) (?:continuous|unbroken) (?:shot|take)\b[^.\n]*[.\n]?/gi,
  /\bit is one continuous take with no cuts\b[^.\n]*[.\n]?/gi,
  /\bno cut, the same camera\b/gi,
  /\bthe picture itself never appears as a frame\b/gi,
  /\bnobody in it: an empty set\b[^.\n]*[.\n]?/gi
]
const NEGATIVE = /\b(no|without|never|not|nor|doesn['’]t|don['’]t|isn['’]t|aren['’]t|won['’]t|cannot|can['’]t)\s+((?:any|a|an|the|one|other|more)\s+)?([a-z][a-z-]*(?:\s+(?!and\b|or\b|but\b|as\b|while\b|with\b)[a-z][a-z-]*){0,3})/gi
// grammar, not a thing to show
const NEGATIVE_OK = /^(?:longer|matter|sooner|more than|less than|only|just|quite|too|much|later|doubt|wonder|exception|less|more|sure|yet|until|before|after|far|least)\b/i
const POSITIVE = [
  [/photo|picture|poster|painting|frame/i, 'bare, plain walls'],
  [/text|writing|word|letter|logo|sign|caption|subtitle|label/i, 'plain, unmarked surfaces'],
  [/people|person|crowd|one else|pedestrian|passer|bystander|extras?/i, 'an empty street or room, with only the people you name'],
  [/music|song/i, 'only the natural sounds of the place'],
  [/cut/i, 'one continuous take'],
  [/camera mov|move|moving|motion|shake/i, 'a locked-off, still camera'],
  [/smil|laugh/i, 'a calm, neutral expression'],
  [/talk|speak|dialogue|say|sound/i, 'lips closed, in silence'],
  [/look\w* (?:at|into) (?:the )?(?:camera|lens)|eye contact/i, 'eyes on something in the scene, off to the side'],
  [/blur|out of focus/i, 'sharp focus throughout'],
  [/rain/i, 'dry, clear weather'],
  [/cloud/i, 'a clear sky'],
  [/hat|glasses|jewel|makeup|tattoo/i, 'the bare head or face, said plainly (short hair, bare face)'],
  [/car|vehicle|traffic/i, 'an empty road']
]
// Phrases like "no photographs", "without a hat", "never looks at the camera", with what to write instead.
export function negativePhrases(prompt) {
  let text = String(prompt || '').replace(/<d>[\s\S]*?<\/d>/g, ' ')
  const s = sections(text)
  for (const k of ['retention_analysis', 'summary', 'non_diegetic_music']) if (s[k]) text = text.replace(s[k], ' ')
  for (const re of HOUSE_NEGATIVES) text = text.replace(re, ' ')
  const out = []
  for (const m of text.matchAll(NEGATIVE)) {
    const rest = m[3].trim()
    if (NEGATIVE_OK.test(rest) || /^(?:one|body) (?:speaks|says|talks)/i.test(rest)) continue
    const phrase = `${m[1]} ${m[2] || ''}${rest}`.replace(/\s+/g, ' ').trim()
    if (out.some((x) => x.phrase.toLowerCase() === phrase.toLowerCase())) continue
    out.push({ phrase, instead: POSITIVE.find(([re]) => re.test(rest))?.[1] || null })
  }
  return out
}

// The prompt's sections by name ({ integrated_multimodal_description: '…', … }), and its text before the first one.
export function sections(prompt) {
  const out = {}
  const re = /(^|\n)\s*(integrated_multimodal_description|detailed_description|overall_soundscape|non_diegetic_music|subject_definitions|summary|retention_analysis)\s*:/g
  const marks = []
  let m
  while ((m = re.exec(prompt))) marks.push({ name: m[2], start: m.index + m[0].length, at: m.index })
  marks.forEach((mk, i) => (out[mk.name] = prompt.slice(mk.start, i + 1 < marks.length ? marks[i + 1].at : prompt.length).trim()))
  out._head = marks.length ? prompt.slice(0, marks[0].at).trim() : prompt.trim()
  return out
}

export const blocking = (findings) => findings.filter((f) => f.level === 'error')
