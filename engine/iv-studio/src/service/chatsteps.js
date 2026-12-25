// What the chat's steps are called, which tools only look, and which wait for the person's Allow. Used by the MCP
// server (mcp/server.js), the chat (agentchat.js) and the activity log (activity.js).
export const SERVER = 'iv-studio'
export const ASSISTANT = '助手'

// The job a tool result started, if any: a job record ({ id, status, kind }).
export function startedJobId(name, result) {
  if (!result || typeof result !== 'object' || name === 'get_job' || name.startsWith('list_') || name.startsWith('cancel_')) return null
  const job = result.job && typeof result.job === 'object' ? result.job : result
  return typeof job.id === 'string' && typeof job.status === 'string' && typeof job.kind === 'string' ? job.id : null
}

// Tools that only look (no change, no points): marked readOnlyHint. check_film_continuity is left out: it saves its notes.
export const READ_ONLY_TOOLS = /^(get|list|estimate)_|^(check_setup|shinobi_status|shinobi_tools)$/
export const CHAT_READS = /^site_actions$|^(get|list|check|estimate)_|^(shinobi_status|shinobi_tools|grab_frame|view_sizzle_capture|write_prompt|write_film_script|write_film_shot_prompt|show_in_app)$/

// Calls that wait for the person's Allow though they cost nothing: why, in plain words, or null. A tool that costs
// points always asks, with its price (mcp/server.js paid).
const CHAT_INSTALLS = new Set(['shinobi_setup'])
// (the chat's question card, sitechat.js ask_person, is for everything else)
export function chatAsk(name, what = '') {
  if (name.startsWith('delete_')) return `会删掉${what ? `“${what}”` : '这一项'}，删了就找不回来。`
  if (CHAT_INSTALLS.has(name)) return '会在服务器上下载并安装一个组件。'
  return null
}

// What a tool's description says about asking first, for the site's own assistant: a tool with an Allow card asks by
// itself (asking in words as well would ask twice), and the rest name the tool that asks with options to click.
export function chatDescription(name, description) {
  const d = String(description || '')
  if (chatAsk(name)) return d.replace(/\s*Ask the person first\./g, '')
  return d.replace(/\bAsk the person\b(?! \()/g, 'Ask the person (ask_person)')
}

// The question still waiting for the person in a chat's entries (sitechat.js ask_person), or null: the last one, when
// they have said nothing since.
export function openChoice(entries) {
  for (let i = (entries?.length || 0) - 1; i >= 0; i--) {
    if (entries[i].kind === 'you') return null
    if (entries[i].kind === 'choice') return entries[i]
  }
  return null
}

// A step that costs points or deletes shows its name on the Allow card before it is done, and on the step after:
// those are named so they read right both times ("念一句台词", not "念了一句台词").
const LABELS = {
  check_setup: '看了看哪些功能可以用',
  get_guide: '读了使用说明',
  get_menu: '看了看能做什么',
  list_characters: '看了你的人物',
  get_character: '看了一个人物',
  list_projects: '看了你的镜头',
  list_renders: '看了做好的片子',
  get_job: '看生成进度',
  get_outputs: '找到了做好的文件',
  cancel_job: '停掉了一次生成',
  write_prompt: '写好了提示词',
  make_shot: '开始生成镜头',
  change_video: '开始改视频',
  enlarge_video: '开始放大视频',
  make_image: '开始画图',
  make_music: '开始写歌',
  make_sound: '开始做音效',
  speak_line: '念一句台词',
  list_places: '找到了那个地方',
  show_in_app: '带你过去看',
  site_actions: '看了看网站上能做什么',
  site_do: '在网站上操作',
  list_edits: '看了你的剪辑',
  get_edit: '看了一个剪辑',
  create_edit: '新建了剪辑',
  add_media: '往剪辑里加了素材',
  edit_timeline: '改了剪辑',
  trim_silences: '剪掉停顿',
  set_edit_settings: '改了剪辑设置',
  export_edit: '导出剪辑',
  grab_frame: '看了一帧画面',
  list_films: '看了你的影片',
  get_film: '看了影片进度',
  create_film: '新建了影片',
  update_film: '改了影片资料',
  set_film_script: '放进了剧本',
  write_film_script: '写好了剧本',
  break_down_film: '开始拆分镜',
  edit_film_shot: '改了一个镜头',
  write_film_shot_prompt: '写好了镜头提示词',
  sketch_film_shots: '开始画分镜图',
  draw_film_face: '开始画人物的脸',
  speak_film_line: '念镜头的台词',
  check_film_continuity: '检查了前后是否连贯',
  make_animatic: '拼好了分镜预演',
  build_rough_cut: '拼好了粗剪',
  last_frame: '存下了最后一帧',
  save_recipe: '存成了快捷按钮',
  start_batch: '批量生成镜头',
  get_batch: '看了一批镜头的进度',
  sizzle_capture: '打开网站，存下了画面和文案',
  view_sizzle_capture: '看了一张网站截图',
  list_sizzles: '看了你的宣传片',
  get_sizzle: '看了宣传片进度',
  save_sizzle_plan: '写好了宣传片分镜',
  approve_sizzle_plan: '确认了宣传片分镜',
  make_sizzle_assets: '开始制作宣传片素材',
  sizzle_first_cut: '剪好了宣传片',
  open_toolbox: '拿来了更多工具',
  save_character: '存下了人物',
  design_voice: '设计三版音色',
  keep_voice: '留下了一个音色',
  add_character_pictures: '给人物加了图片',
  add_cinematography: '存下了一种镜头手法',
  add_project_files: '给影片加了参考文件',
  cancel_edit_export: '停掉了导出',
  cancel_image: '停掉了画图',
  cancel_music: '停掉了写歌',
  delete_character: '删除人物',
  delete_edit: '删除剪辑',
  delete_image: '删除图片',
  delete_line: '删除台词录音',
  delete_music: '删除歌曲',
  delete_project: '删除镜头',
  delete_recipe: '删除快捷按钮',
  delete_sizzle: '删除网站宣传片',
  delete_sound: '删除音效',
  estimate_project_file: '算了工程文件有多大',
  export_edit_for_editors: '导出给剪辑软件',
  export_shot_list: '导出了镜头表',
  film_shot_variants: '写了几个镜头备选',
  get_image: '看了画图进度',
  get_music: '看了写歌进度',
  get_sound: '看了音效进度',
  install_ready_character: '加了一个现成人物',
  list_activity: '看了活动记录',
  list_cast: '看了可以点名的人物和场景',
  list_cinematography: '看了镜头手法',
  list_image_models: '看了能画图的模型',
  list_lines: '看了念过的台词',
  list_project_files: '看了参考文件',
  list_ready_characters: '看了现成人物',
  list_recipes: '看了快捷按钮',
  list_sounds: '看了你的音效',
  remove_character_picture: '去掉了人物的一张图',
  remove_project_file: '去掉了一个参考文件',
  rename_music: '给歌改了名',
  rename_project: '给镜头改了名',
  restore_film_shot_prompt: '恢复了之前的提示词',
  rework_film_shot: '重写了镜头提示词',
  save_place: '存下了一个场景',
  set_film_cinematography: '定了影片的镜头手法',
  set_scene_coverage: '定了一场戏的机位',
  shinobi_project: '看了智能剪辑的工程',
  shinobi_setup: '安装智能剪辑组件',
  shinobi_status: '看了智能剪辑能不能用',
  shinobi_tools: '看了智能剪辑的功能',
  use_film_face: '选定了人物的脸',
  use_film_recording: '用上了你的录音',
  use_project_file: '用上了一个参考文件',
  write_film_outfits: '写好了服装',
  shinobi: '用智能剪辑做了一步',
  get_edit_export: '看了导出进度',
  list_images: '看了你的图片',
  list_music: '看了你的歌',
  list_voices: '看了你的声音'
}
LABELS.ask_person = '想问你一件事'
export const stepLabel = (tool) => LABELS[tool] || `${tool.charAt(0).toUpperCase()}${tool.slice(1).replace(/_/g, ' ')}`

// A failed step in the person's words, for the failures that don't come from a tool but from the plumbing between the
// model and the tools: those are written for the model, or by a library. null: show the failure as it came.
const PROBLEMS = [
  [/^The person chose Don't allow/i, '你没有允许，这一步没有做。'],
  [/^The person didn't answer the Allow card/i, '等了很久没有等到你的允许，这一步没有做。'],
  [/Input validation error|Invalid arguments for tool|-32602/i, '助手给这一步的内容不对，没有做。'],
  [/Request timed out|-32001/i, '这一步等了太久，没有等到结果。'],
  [/Connection closed|-32000|EPIPE|Not connected/i, '这一步做到一半断开了，不确定做完没有。']
]
export const stepProblem = (text) => PROBLEMS.find(([re]) => re.test(String(text || '')))?.[1] || null
