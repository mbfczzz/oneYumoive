// The start menu an agent offers when the person opens a chat with IV Studio: what they can make. Each entry is
// also an MCP prompt (a slash command in clients that show prompts, like Claude Code's /mcp__iv-studio__...), and
// get_menu returns the list for clients that don't. `brief` is what the agent is told when the person picks it.
export const START_MENU = [
  {
    id: 'make_a_shot',
    title: '拍一个镜头',
    blurb: '用一句话说想法，变成一段视频。',
    args: { idea: '镜头里发生什么（可不填）', character: '用哪个角色（可不填）' },
    brief: 'Make one shot. Ask only for what is missing: the idea, the character (list_characters) and the length. Then make_shot, follow it with get_job, look at it with grab_frame and show them the result.'
  },
  {
    id: 'make_a_picture',
    title: '画图或改图',
    blurb: '用文字画一张图，或者按要求改一张图。',
    args: { idea: '画什么，或者怎么改（可不填）' },
    brief: 'Make or edit a picture. Ask whether they want a new picture or to change one (changing needs the picture), then make_image and get_image. Offer to use the result as the first frame of a shot.'
  },
  {
    id: 'make_a_film',
    title: '做一部短片',
    blurb: '从想法或剧本，到分镜、拍摄和成片，一步一步来。',
    args: { idea: '一句话故事，或整个剧本（可不填）' },
    brief: "Make a short film as a project. create_film with their idea as the logline, then write_film_script for a first draft (or set_film_script with theirs) and get their OK on the script. Then follow the guide's Projects section, showing the storyboard before anything is filmed."
  },
  {
    id: 'change_a_video',
    title: '改一段视频',
    blurb: '换人、换背景、换天气、去掉东西，其他保持不变。',
    args: { video: '哪一段视频（可不填）' },
    brief: 'Change a video that exists. Ask for the video (list_renders) and what to change, then change_video with the kind that fits. Offer enlarge_video when they want it larger.'
  },
  {
    id: 'voice_line',
    title: '让角色说一句话',
    blurb: '用角色自己的声音说一句台词，可以直接用在镜头里。',
    args: { line: '说什么（可不填）', character: '谁来说（可不填）' },
    brief: "Make a spoken line with the character's voice (list_voices, speak_line) and offer to use it in a shot or an edit."
  },
  {
    id: 'make_music',
    title: '写一首歌或配乐',
    blurb: '带歌词的歌，或者视频用的背景音乐。',
    args: { idea: '情绪、风格或歌词（可不填）' },
    brief: 'Make music. Ask for the style, mood and length, and whether it has lyrics. make_music, then offer it for an edit.'
  },
  {
    id: 'edit_video',
    title: '把素材剪到一起',
    blurb: '镜头、音乐、字幕放上时间线，导出成片。',
    args: { goal: '这个视频拿来做什么（可不填）' },
    brief: 'Cut an edit. list_renders and list_edits, ask what the video is for and which renders to use, then build it with create_edit, add_media and edit_timeline (titles, music, fades). Check frames with grab_frame, then export_edit.'
  },
  {
    id: 'show_me_around',
    title: '先看看能做什么',
    blurb: '现在有哪些能用，先做什么合适。',
    args: {},
    brief: "Give a short tour. Run check_setup, list_characters and list_renders, then say in a few plain lines what's ready, what's missing and three things they could make right now."
  }
]

// What the agent is told to do when a chat starts with IV Studio and no request.
export const MENU_RULE = `When a new chat starts with IV Studio and the person hasn't said what they want, offer the start menu: call get_menu and give the choices as one multiple-choice question (your app's question or options tool if it has one, otherwise a short numbered list), plus "something else". The same choices are slash commands in apps that show MCP prompts.`

// The text an MCP prompt returns: the person's pick plus what they filled in, then the brief.
export function menuMessage(entry, args = {}) {
  const given = Object.entries(args).filter(([, v]) => v && String(v).trim())
  return [
    `我在菜单里选了“${entry.title}”。`,
    given.length ? given.map(([k, v]) => `${k}: ${v}`).join('\n') : '',
    `\n(For the agent) ${entry.brief} If you haven't yet this chat, call get_guide first.`
  ]
    .filter(Boolean)
    .join('\n')
}
