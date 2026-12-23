// The right-click menu every other program has (Matthew 2026-12-04: "you should be able to right click and paste and
// copy ... if you're just using one hand on your mouse"). Electron shows none by itself. In a text box: spelling
// suggestions, Undo, Redo, Cut, Copy, Paste, Select all; on selected text: Copy; on a picture: Copy image; on a link:
// Copy link (and Open in your browser for a web address). Places with their own menu (the edit's timeline) call
// preventDefault, so Electron never asks for this one there. Nothing to offer: no menu.
//
// menuFor(params) is plain data so tests can read it without Electron: [{ id, label, enabled } | { type: 'separator' }].
// attachContextMenu(webContents, { Menu, clipboard, shell }) shows it.

export function menuFor(params = {}) {
  const f = params.editFlags || {}
  const groups = []
  if (params.isEditable) {
    if (params.misspelledWord) {
      const fixes = (params.dictionarySuggestions || []).slice(0, 5).map((word) => ({ id: 'fix', label: word, word }))
      groups.push(fixes.length ? fixes : [{ id: 'nofix', label: 'No spelling suggestions', enabled: false }])
      groups.push([{ id: 'learn', label: `Add “${params.misspelledWord}” to the dictionary`, word: params.misspelledWord }])
    }
    groups.push([
      { id: 'undo', label: 'Undo', enabled: !!f.canUndo },
      { id: 'redo', label: 'Redo', enabled: !!f.canRedo }
    ])
    groups.push([
      { id: 'cut', label: 'Cut', enabled: !!f.canCut },
      { id: 'copy', label: 'Copy', enabled: !!f.canCopy },
      { id: 'paste', label: 'Paste', enabled: !!f.canPaste },
      { id: 'pastePlain', label: 'Paste as plain text', enabled: !!f.canPaste }
    ])
    groups.push([{ id: 'selectAll', label: 'Select all', enabled: f.canSelectAll !== false }])
  } else {
    if (String(params.selectionText || '').trim()) groups.push([{ id: 'copy', label: 'Copy', enabled: true }])
    if (params.mediaType === 'image' && params.hasImageContents !== false) groups.push([{ id: 'copyImage', label: 'Copy image', x: params.x, y: params.y }])
    if (params.linkURL) {
      const link = [{ id: 'copyLink', label: 'Copy link', url: params.linkURL }]
      if (/^https:\/\//i.test(params.linkURL)) link.push({ id: 'openLink', label: 'Open in your browser', url: params.linkURL })
      groups.push(link)
    }
    if (groups.length) groups.push([{ id: 'selectAll', label: 'Select all', enabled: true }])
  }
  return groups.flatMap((g, i) => (i ? [{ type: 'separator' }, ...g] : g))
}

const ROLE = { undo: 'undo', redo: 'redo', cut: 'cut', copy: 'copy', paste: 'paste', pastePlain: 'pasteAndMatchStyle', selectAll: 'selectAll' }

export function attachContextMenu(contents, { Menu, clipboard, shell }) {
  contents.on('context-menu', (_e, params) => {
    const items = menuFor(params)
    if (!items.length) return
    const template = items.map((it) => {
      if (it.type === 'separator') return it
      const base = { label: it.label, enabled: it.enabled !== false }
      if (ROLE[it.id]) return { ...base, role: ROLE[it.id] }
      if (it.id === 'fix') return { ...base, click: () => contents.replaceMisspelling(it.word) }
      if (it.id === 'learn') return { ...base, click: () => contents.session.addWordToSpellCheckerDictionary(it.word) }
      if (it.id === 'copyImage') return { ...base, click: () => contents.copyImageAt(it.x, it.y) }
      if (it.id === 'copyLink') return { ...base, click: () => clipboard.writeText(it.url) }
      if (it.id === 'openLink') return { ...base, click: () => shell.openExternal(it.url) }
      return base
    })
    Menu.buildFromTemplate(template).popup()
  })
}
