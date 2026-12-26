// Things that must not run side by side for the same film or picture set (handing its shots over, say): the next one
// starts when the one before it is through, and so sees what that one did. inTurn(key, work) -> what work returns.
const last = new Map()
export function inTurn(key, work) {
  const mine = (last.get(key) || Promise.resolve()).then(() => work())
  const through = mine.then(
    () => {},
    () => {}
  )
  last.set(key, through)
  through.then(() => last.get(key) === through && last.delete(key))
  return mine
}
