import { useEffect, useState } from 'react'

// The relay (the person's own API gateway) is set up on the site's Settings page, which the window is part of; this
// file only opens it and says whether it's set up. The key itself never reaches the window.
export function openProviders() {
  window.top.location.hash = '#/settings'
}

// Whether the relay has a key: true, false, or null while it's being read. Read again when providers change.
export function useRelayKey() {
  const [has, setHas] = useState(null)
  useEffect(() => {
    let live = true
    const read = () => window.ivstudio.settings.get().then((st) => live && setHas(!!st?.hasFalKey), () => live && setHas(false))
    read()
    window.addEventListener('iv:providers', read)
    return () => {
      live = false
      window.removeEventListener('iv:providers', read)
    }
  }, [])
  return has
}

// The same as a question the model rules ask (service/filmmodels.js): is this payer ready?
export function useReady() {
  const has = useRelayKey()
  return (payer) => payer === 'fal' && !!has
}
