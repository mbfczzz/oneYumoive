import { useEffect, useState } from 'react'
import { fileUrl } from './components/edit/model'

// A face for everyone in a list of people: their own picture, else the one the built-in people come with (it lives in
// the catalog, not in the character). Read once and shared by every list. Use: const face = useFaceUrls(); face(c) → url
let known = null
let asking = null
export function useFaceUrls() {
  const [map, setMap] = useState(known)
  useEffect(() => {
    if (known) return
    let live = true
    asking ||= Promise.resolve(window.ivstudio.characters.catalog?.()).then((l) => (known = new Map((l || []).map((c) => [c.id, c.picture]))))
    asking.then((m) => live && setMap(m), () => (asking = null))
    return () => (live = false)
  }, [])
  return (c) => {
    const file = c?.picture || map?.get(c?.id)
    return file ? fileUrl(file) : undefined
  }
}
