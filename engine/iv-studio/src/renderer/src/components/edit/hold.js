// The monitor keeps its last frame while a clip it should show isn't ready yet (a video seeking to the paused frame,
// or the new halves of a split loading their file), instead of clearing to black for a few frames. It holds for at
// most HOLD_MS, so a file that never loads still shows black rather than an old picture.
export const HOLD_MS = 600
const isPicture = (el) => typeof el.readyState !== 'number' // an <img> has no readyState; <video> and <audio> do
export const mediaReady = (el) => (isPicture(el) ? !!el.complete && el.naturalWidth > 0 : el.readyState >= 2)
export const mediaBroken = (el) => (isPicture(el) ? !!el.complete && !el.naturalWidth : !!el.error)
export function holdFrame({ waiting, drawn, since, now }) {
  if (!waiting || !drawn) return { hold: false, since: 0 }
  const from = since || now
  return now - from < HOLD_MS ? { hold: true, since: from } : { hold: false, since: 0 }
}
