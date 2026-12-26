// JSON files that two programs change (the site's engine and the assistant's tools). changeFile, changeList: read, changed
// and written as one step under a lock, so neither undoes what the other has just written. All are put in place whole
// (writeWhole), so nobody reads half a file.
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const STALE = 10000 // a lock older than this was left by a program that was stopped
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
function lock(file) {
  for (const end = Date.now() + 3000; ; pause(5)) {
    try {
      fs.closeSync(fs.openSync(file, 'wx'))
      return true
    } catch (err) {
      if (err.code !== 'EEXIST') return false // no room on the disk, say: the write will say so
      if (Date.now() - (fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? Date.now()) > STALE) fs.rmSync(file, { force: true })
      else if (Date.now() > end) return false
    }
  }
}

export function readList(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return []
  }
}
// value written under a name of its own first: two writing at once don't write into the same file
export function writeWhole(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const part = `${file}.${randomUUID().slice(0, 6)}.tmp`
  try {
    fs.writeFileSync(part, JSON.stringify(value, null, 1))
    fs.renameSync(part, file)
  } finally {
    fs.rmSync(part, { force: true })
  }
  return value
}
// change(what read(file) gives) -> the new value, which is written and returned
export function changeFile(file, read, change) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const mine = lock(`${file}.lock`)
  try {
    return writeWhole(file, change(read(file)))
  } finally {
    if (mine) fs.rmSync(`${file}.lock`, { force: true })
  }
}
export const changeList = (file, change) => changeFile(file, readList, change)
