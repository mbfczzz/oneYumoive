// A button that is always in its place. When it can't be used right now it turns grey, and pressing it says why
// (a title alone never shows on a phone). why: the reason, or a falsy value when the button works.
export default function Gated({ why, notify, onClick, className = 'btn btn-small', title, children, ...rest }) {
  return (
    <button {...rest} className={`${className}${why ? ' is-off' : ''}`} aria-disabled={why ? true : undefined} title={why || title} onClick={why ? () => notify(why, 'info') : onClick}>
      {children}
    </button>
  )
}
