// Which process is making something, so a record left by one that has closed can be told from one still being made.
// The number alone isn't enough: in a container every start hands out the same numbers, and a set whose server was
// restarted would look as if it were being made for ever. So the time the process started goes with it.
import fs from 'node:fs'
const started = (pid) => {
  try {
    const s = fs.readFileSync(`/proc/${pid}/stat`, 'utf8')
    return s.slice(s.lastIndexOf(')') + 2).split(' ')[19] || ''
  } catch {
    return ''
  }
}
export const ME = `${process.pid}:${started(process.pid) || Math.round(performance.timeOrigin)}`
export function alive(owner) {
  if (owner === ME) return true
  const [pid, at] = String(owner ?? '').split(':')
  return !!at && started(pid) === at
}
