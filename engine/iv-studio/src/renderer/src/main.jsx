import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/barlow/600.css'
import '@fontsource/barlow-condensed/700.css'
import '@fontsource/barlow-condensed/800.css'
import '@fontsource/dm-sans/400.css'
import '@fontsource/dm-sans/600.css'
import '@fontsource/jetbrains-mono/400.css'
import './styles.css'
import './studio.css'
import App from './App'
import ErrorBoundary from './components/ErrorBoundary'
import ChatWindow from './components/ChatWindow'
import IncognitoLock from './components/IncognitoLock'

// the chat popped out into its own window opens this page at #chat (main process openChatWindow)
const chatOnly = window.location.hash === '#chat'
// a locked Incognito window opens only the lock page (?guard=lock, src/main/incognitoguard.js), never the app behind it
const lockOnly = new URLSearchParams(window.location.search).get('guard') === 'lock'

// Enter while a Chinese word is still being typed picks the word; it isn't a key for the page (keyCode 229: Safari)
window.addEventListener('keydown', (e) => (e.isComposing || e.keyCode === 229) && e.stopImmediatePropagation(), true)

// The desktop shell puts the lock page up; on the web the page does it itself: when it opens while Incognito is locked, and
// when the lock closes while it's open
const guard = window.ivstudio?.guard
const toLock = () => guard.status().then((s) => s?.locked && window.location.replace('?guard=lock'), () => {})
if (guard && !lockOnly && !chatOnly) {
  guard.onChange?.(toLock)
  toLock()
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      {chatOnly ? <ChatWindow /> : lockOnly ? <IncognitoLock /> : <App />}
    </ErrorBoundary>
  </StrictMode>
)
