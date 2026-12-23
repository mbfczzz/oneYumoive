// A text encoder or VAE picker (Create → Advanced for H3, Create → Image → More for picture models): '' is the
// model's own, then the files made for it, then every other file this ComfyUI can load (they may not work with it).
const short = (name) => String(name || '').split(/[\\/]/).pop().replace(/\.(safetensors|sft|gguf|pt|pth|ckpt|bin)$/i, '')

export default function LoaderPick({ label, value, onChange, own, ownLabel, fits = [], all = [], madeFor }) {
  const fit = [...new Set(fits)].filter((n) => n !== own)
  const other = [...new Set(all)].filter((n) => n !== own && !fit.includes(n))
  // a pick this ComfyUI doesn't list (another PC's, or before ComfyUI answers) stays visible
  const lost = value && !fit.includes(value) && !other.includes(value) && value !== own ? [value] : []
  return (
    <select value={value || ''} onChange={(e) => onChange(e.target.value)} aria-label={label} title={value || own || ''}>
      <option value="">{ownLabel || (own ? `${short(own)} (its own)` : 'Its own')}</option>
      {lost.map((n) => (
        <option key={n} value={n}>
          {short(n)} (not in this ComfyUI)
        </option>
      ))}
      {fit.length > 0 && (
        <optgroup label={`Made for ${madeFor}`}>
          {fit.map((n) => (
            <option key={n} value={n}>
              {short(n)}
            </option>
          ))}
        </optgroup>
      )}
      {other.length > 0 && (
        <optgroup label={`Other files (may not work with ${madeFor})`}>
          {other.map((n) => (
            <option key={n} value={n}>
              {short(n)}
            </option>
          ))}
        </optgroup>
      )}
    </select>
  )
}

export { short as loaderName }
