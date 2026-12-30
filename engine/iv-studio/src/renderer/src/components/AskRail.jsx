import WizIcon from './WizIcons'

// The questions of a step pop-up as a row over them: where you are, what's done, and a way to any of them. One that
// can't be reached yet (an answer before it is missing) is off.
export default function AskRail({ items, at, go, off }) {
  return (
    <nav className="ask-rail" aria-label="Questions">
      {items.map((x, k) => (
        <button key={x.key} type="button" className={k === at ? 'on' : k < at ? 'done' : ''} aria-current={k === at ? 'step' : undefined} disabled={!!off?.(k)} onClick={() => k !== at && go(k)}>
          <WizIcon name={k < at ? 'check' : x.icon} size={18} />
          <span>{x.name}</span>
        </button>
      ))}
    </nav>
  )
}
