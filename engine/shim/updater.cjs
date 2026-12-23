// The server is updated by redeploying it, never by IV Studio's desktop installer.
const { EventEmitter } = require('node:events')
const autoUpdater = Object.assign(new EventEmitter(), { checkForUpdates: async () => null, downloadUpdate: async () => null, quitAndInstall() {} })
module.exports = { autoUpdater, default: { autoUpdater } }
