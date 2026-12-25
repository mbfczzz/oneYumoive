import { contextBridge, ipcRenderer, webUtils } from 'electron'

// Every call resolves to its value or throws the service's error message.
const call =
  (channel) =>
  async (...args) => {
    const r = await ipcRenderer.invoke(channel, ...args)
    if (!r.ok) throw Object.assign(new Error(r.error), { errors: r.errors })
    return r.value
  }
const on = (channel) => (cb) => {
  const listener = (_e, payload) => cb(payload)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

contextBridge.exposeInMainWorld('ivstudio', {
  app: { info: call('app:info') },
  // Settings → Space (src/service/space.js): where the disk went and the clean-ups
  space: { measure: call('space:measure'), stop: call('space:stop'), plan: call('space:plan'), clear: call('space:clear'), onProgress: on('space:progress') },
  // Report a problem (src/service/report.js): make shows the text; save and copy use that same text
  report: { make: call('report:make'), save: call('report:save'), copy: call('report:copy') },
  incognito: { set: call('incognito:set') },
  // the Incognito guard (src/main/incognitoguard.js): the lock, hiding from capture, the panic key, leaving when idle
  guard: { status: call('guard:status'), unlock: call('guard:unlock'), hello: call('guard:hello'), resetPin: call('guard:resetPin'), setPin: call('guard:setPin'), removePin: call('guard:removePin'), leave: call('guard:leave'), stay: call('guard:stay'), setOptions: call('guard:setOptions'), test: call('guard:test'), onNotice: on('guard:notice'), onChange: on('guard:changed') },
  // Settings → Incognito (incognitodata.js): status, Shred's preview and the shred itself, notices and blocked messages
  incogData: { status: call('incogdata:status'), notice: call('incogdata:notice'), shredPlan: call('incogdata:shredPlan'), shred: call('incogdata:shred'), onNotice: on('incogdata:notice') },
  // Projects: a short film from script to rough cut (src/service/productions.js)
  // Take a project with you: a film as one .ivproject file (src/service/projectfile.js)
  projectFile: { estimate: call('projectfile:estimate'), save: call('projectfile:save'), open: call('projectfile:open') },
  craft: { slate: call('craft:slate'), variants: call('craft:variants'), lookbook: call('craft:lookbook') },
  productions: {
    coverage: call('productions:coverage'),
    rework: call('productions:rework'),
    variants: call('productions:variants'),
    setPrompt: call('productions:setPrompt'),
    restorePrompt: call('productions:restorePrompt'),
    continuity: call('productions:continuity'),
    writeOutfits: call('productions:writeOutfits'),
    createRequest: call('productions:createRequest'),
    rewriteOutfitShots: call('productions:rewriteOutfitShots'),
    shotList: call('productions:shotList'),
    list: call('productions:list'),
    get: call('productions:get'),
    create: call('productions:create'),
    update: call('productions:update'),
    delete: call('productions:delete'),
    setScript: call('productions:setScript'),
    writeScript: call('productions:writeScript'),
    sketch: call('productions:sketch'),
    breakDown: call('productions:breakDown'),
    writePrompt: call('productions:writePrompt'),
    lookBook: call('productions:lookBook'),
    review: call('productions:review'),
    editCut: call('productions:editCut'),
    coverChoices: call('productions:coverChoices'),
    setCover: call('productions:setCover'),
    files: call('productions:files'),
    addFiles: call('productions:addFiles'),
    removeFile: call('productions:removeFile'),
    useFile: call('productions:useFile'),
    direct: call('productions:direct'),
    stopDirecting: call('productions:stopDirecting'),
    ask: call('productions:ask'),
    editShot: call('productions:editShot'),
    setVideos: call('productions:setVideos'),
    fromWebsite: call('productions:fromWebsite'),
    speak: call('productions:speak'),
    retryFailed: call('productions:retryFailed'),
    queuePaid: call('productions:queuePaid'),
    finish: call('productions:finish'),
    roughCut: call('productions:roughCut'),
    animatic: call('productions:animatic'),
    useRecording: call('productions:useRecording'),
    useVoiceSample: call('productions:useVoiceSample'),
    pickVoice: call('productions:pickVoice'),
    drawFace: call('productions:drawFace'),
    useFace: call('productions:useFace'),
    leaveOut: call('productions:leaveOut'),
    drawAngles: call('productions:drawAngles'),
    onChanged: on('productions:changed')
  },
  settings: { get: call('settings:get'), set: call('settings:set'), setFalKey: call('settings:setFalKey') },
  rebuild: {
    list: call('rebuild:list'),
    get: call('rebuild:get'),
    pickVideo: call('rebuild:pickVideo'),
    read: call('rebuild:read'),
    readWithWriter: call('rebuild:readWithWriter'),
    approvePlan: call('rebuild:approvePlan'),
    makeFrames: call('rebuild:makeFrames'),
    approveFrames: call('rebuild:approveFrames'),
    makeShots: call('rebuild:makeShots'),
    setShot: call('rebuild:setShot'),
    redoShot: call('rebuild:redoShot'),
    firstCut: call('rebuild:firstCut'),
    delete: call('rebuild:delete'),
    onLog: on('rebuild:log')
  },
  batches: { list: call('batches:list'), dailies: call('batches:dailies'), onDone: on('batches:done') },
  sizzle: {
    list: call('sizzle:list'),
    create: call('sizzle:create'),
    get: call('sizzle:get'),
    write: call('sizzle:write'),
    savePlan: call('sizzle:savePlan'),
    approve: call('sizzle:approve'),
    make: call('sizzle:make'),
    redo: call('sizzle:redo'),
    cut: call('sizzle:cut'),
    toShinobi: call('sizzle:toShinobi'),
    delete: call('sizzle:delete'),
    onLog: on('sizzle:log')
  },
  shinobi: {
    status: call('shinobi:status'),
    install: call('shinobi:install'),
    projects: call('shinobi:projects'),
    delete: call('shinobi:delete'),
    project: call('shinobi:project'),
    create: call('shinobi:create'),
    saveBrief: call('shinobi:saveBrief'),
    importFiles: call('shinobi:importFiles'),
    importRender: call('shinobi:importRender'),
    importAudioOf: call('shinobi:importAudioOf'),
    presets: call('shinobi:presets'),
    call: call('shinobi:call'),
    tools: call('shinobi:tools'),
    addToEdit: call('shinobi:addToEdit'),
    onLog: on('shinobi:log')
  },
  media: { probe: call('media:probe'), prepare: call('media:prepare'), localCopy: call('media:localCopy'), pathFor: (file) => webUtils.getPathForFile(file) },
  agents: {
    // installing Claude Code or Codex and signing in (src/service/agentinstall.js)
  },
  // the Dashboard's "Let Claude Code make it" (src/service/agentrun.js)
  // the chat panel with the person's own agent (src/service/agentchat.js)
  chat: { status: call('chat:status'), models: call('chat:models'), setModel: call('chat:setModel'), new: call('chat:new'), open: call('chat:open'), send: call('chat:send'), answer: call('chat:answer'), stop: call('chat:stop'), undo: call('chat:undo'), say: call('chat:say'), onChange: on('chat:changed'), onShow: on('chat:show'), onAct: on('chat:act'), follow: call('chat:follow'), seen: call('chat:seen'), popout: call('chat:popout'), dock: call('chat:dock'), popped: call('chat:popped'), pin: call('chat:pin'), setContext: call('chat:setContext'), openInApp: call('chat:openInApp'), onPopped: on('chat:popped'), onDocked: on('chat:docked'), onOpenInApp: on('app:open'), forwardAsk: call('chat:forwardAsk'), onAsk: on('chat:ask') },
  activity: { list: call('activity:list'), undo: call('activity:undo'), onChange: on('activity:changed') },
  // recipes: the chat's saved requests, as Dashboard buttons (src/service/recipes.js)
  recipes: { list: call('recipes:list'), remove: call('recipes:remove'), onChange: on('recipes:changed') },
  reels: {
    make: call('reels:make')
  },
  // Music video (src/service/musicvideo.js)
  musicVideos: { list: call('mv:list'), get: call('mv:get'), create: call('mv:create'), save: call('mv:save'), edit: call('mv:edit'), map: call('mv:map'), remove: call('mv:delete'), queuePaid: call('mv:queuePaid'), write: call('mv:write'), assemble: call('mv:assemble'), addRef: call('mv:addRef'), updateRef: call('mv:updateRef'), removeRef: call('mv:removeRef') },
  // Keyframes (src/service/keyframes.js)
  // Animal Cam (src/service/animalcam.js)
  animalcam: { list: call('ac:list'), get: call('ac:get'), create: call('ac:create'), save: call('ac:save'), setPhoto: call('ac:setPhoto'), setSheet: call('ac:setSheet'), makeSheet: call('ac:makeSheet'), draftBeats: call('ac:draftBeats'), ideas: call('ac:ideas'), check: call('ac:check'), hunt: call('ac:hunt'), finish: call('ac:finish'), phone: call('ac:phone'), assemble: call('ac:assemble'), saveCharacter: call('ac:saveCharacter'), remove: call('ac:delete') },
  keyframes: { list: call('kf:list'), get: call('kf:get'), create: call('kf:create'), save: call('kf:save'), addPictures: call('kf:addPictures'), removePicture: call('kf:removePicture'), reorder: call('kf:reorder'), setSong: call('kf:setSong'), remove: call('kf:delete'), assemble: call('kf:assemble'), film: call('kf:film') },
  frameRepair: {
    open: call('frameRepair:open'),
    scan: call('frameRepair:scan'),
    progress: call('frameRepair:progress'),
    stop: call('frameRepair:stop'),
    prepare: call('frameRepair:prepare'),
    redraw: call('frameRepair:redraw'),
    apply: call('frameRepair:apply'),
    close: call('frameRepair:close')
  },
  edits: {
    meta: call('edits:meta'),
    list: call('edits:list'),
    get: call('edits:get'),
    create: call('edits:create'),
    setCover: call('edits:setCover'),
    coverChoices: call('edits:coverChoices'),
    fromShots: call('edits:fromShots'),
    save: call('edits:save'),
    delete: call('edits:delete'),
    pickFiles: call('edits:pickFiles'),
    library: call('edits:library'),
    addOutput: call('edits:addOutput'),
    export: call('edits:export'),
    cancelExport: call('edits:cancelExport'),
    interchange: call('edits:interchange'),
    filmstrip: call('edits:filmstrip'),
    peaks: call('edits:peaks'),
    silences: call('edits:silences'),
    fullScreen: call('window:fullScreen'),
    onProgress: on('edits:progress'),
    onChanged: on('edits:changed'),
    // new footage made inside the edit
    gens: call('editgen:list'),
    prepareGen: call('editgen:prepare'),
    generate: call('editgen:start'),
    cancelGen: call('editgen:cancel'),
    onGens: on('editgen:changed')
  },
  prompts: { status: call('prompts:status'), write: call('prompts:write'), image: call('prompts:image'), refcard: call('prompts:refcard'), story: call('prompts:story') },
  voices: {
    status: call('voices:status'),
    list: call('voices:list'),
    design: call('voices:design'),
    create: call('voices:create'),
    update: call('voices:update'),
    delete: call('voices:delete'),
    speak: call('voices:speak'),
    lines: call('voices:lines'),
    deleteLine: call('voices:deleteLine')
  },
  music: {
    meta: call('music:meta'),
    status: call('music:status'),
    create: call('music:create'),
    analyse: call('music:analyse'),
    remix: call('music:remix'),
    pickSong: call('music:pickSong'),
    list: call('music:list'),
    get: call('music:get'),
    rename: call('music:rename'),
    cancel: call('music:cancel'),
    delete: call('music:delete'),
    toEdit: call('music:toEdit')
  },
  sounds: {
    meta: call('sounds:meta'),
    status: call('sounds:status'),
    write: call('sounds:write'),
    create: call('sounds:create'),
    list: call('sounds:list'),
    rename: call('sounds:rename'),
    cancel: call('sounds:cancel'),
    delete: call('sounds:delete'),
    toEdit: call('sounds:toEdit'),
    get: call('sounds:get'),
    forEdit: call('sounds:forEdit'),
    forVideo: call('sounds:forVideo'),
    wordsFor: call('sounds:wordsFor')
  },
  images: {
    status: call('images:status'),
    create: call('images:create'),
    list: call('images:list'),
    get: call('images:get'),
    cancel: call('images:cancel'),
    delete: call('images:delete'),
    toEdit: call('images:toEdit'),
    toolsStatus: call('images:toolsStatus'),
    tool: call('images:tool'),
    saveMask: call('images:saveMask'),
    lastFrame: call('images:lastFrame')
  },
  // Select, then Delete: what would go (plan) and the batch itself (bulkdelete.js)
  bulk: { plan: call('bulk:plan'), delete: call('bulk:delete') },
  library: { all: call('library:all'), toEdit: call('library:toEdit'), delete: call('library:delete'), describeStatus: call('library:describeStatus'), onDescribe: on('library:describe') },
  turnaround: { list: call('turnaround:list'), make: call('turnaround:make'), delete: call('turnaround:delete') },
  characters: { list: call('characters:list'), save: call('characters:save'), catalog: call('characters:catalog'), install: call('characters:install'), onProgress: on('characters:progress'), saveOne: call('characters:saveOne'), addPictures: call('characters:addPictures'), removePicture: call('characters:removePicture') },
  projects: { list: call('projects:list'), get: call('projects:get'), rename: call('projects:rename'), delete: call('projects:delete'), setCover: call('projects:setCover'), coverChoices: call('projects:coverChoices') },
  sequences: {
    list: call('sequences:list'),
    get: call('sequences:get'),
    create: call('sequences:create'),
    save: call('sequences:save'),
    delete: call('sequences:delete'),
    assemble: call('sequences:assemble'),
    film: call('sequences:film')
  },
  rank: { job: call('rank:job'), learn: call('rank:learn'), clean: call('rank:clean') },
  review: { take: call('review:take') },
  previs: { make: call('previs:make') },
  // Create's last setup and saved templates (src/service/createmem.js)
  createMemory: { get: call('createmem:get'), saveLast: call('createmem:saveLast'), saveTemplate: call('createmem:saveTemplate'), deleteTemplate: call('createmem:deleteTemplate') },
  cast: { list: call('cast:list'), places: call('cast:places'), savePlace: call('cast:savePlace'), deletePlace: call('cast:deletePlace') },
  relay: { tools: call('relay:tools'), video: call('relay:video'), photo: call('relay:photo'), runs: call('relay:runs'), remove: call('relay:remove') },
  render: { plan: call('render:plan'), planFinish: call('render:planFinish'), price: call('render:price'), priceFinish: call('render:priceFinish'), previews: call('render:previews'), finish: call('render:finish'), enhance: call('render:enhance'), continuationOnly: call('render:continuationOnly') },
  // the queue (queue.js): runs lined up across providers; approve takes each run's own OK from the window's confirm
  runQueue: { list: call('runqueue:list'), add: call('runqueue:add'), approve: call('runqueue:approve'), remove: call('runqueue:remove'), move: call('runqueue:move'), resume: call('runqueue:resume'), clear: call('runqueue:clear'), onUpdate: on('runqueue:update'), onStarted: on('runqueue:started') },
  jobs: { watch: call('jobs:watch'), cancel: call('jobs:cancel'), gone: call('jobs:gone'), onUpdate: on('jobs:update') },
  files: { pick: call('files:pick'), reveal: call('files:reveal'), open: call('files:open') },
  links: { open: call('links:open') }
})
