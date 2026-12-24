import { useEffect, useState } from 'react'
import { reducedMotion } from '../a11y'
import Stage from './Stage'
import { SetCard, SetField, SetSwitch, Pill, SetFind } from './SettingsKit'
import Credits from './Credits'
import IncognitoGuardCard from './IncognitoGuardCard'

// A time of day in half hours, as a list: the browser's own time box looks different everywhere
const TIMES = Array.from({ length: 48 }, (_, n) => `${String(Math.floor(n / 2)).padStart(2, '0')}:${n % 2 ? '30' : '00'}`)
function TimePick({ value, onChange, label }) {
  return (
    <select className="time-pick" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
      {(TIMES.includes(value) ? TIMES : [value, ...TIMES]).map((t) => (
        <option key={t} value={t}>
          {t}
        </option>
      ))}
    </select>
  )
}
import { IncognitoCard } from './IncognitoData'

const open = (url) => window.ivstudio.links.open(url)

// The page's topics, in the order of its cards: id, name, and the words a search finds it by.
const SECTIONS = [
  ['you', '你和助手', 'name agent 名字 助手'],
  ['access', 'Accessibility', 'text size colour color accent contrast motion interface'],
  ['incoglock', 'Incognito lock', 'pin windows hello screen share panic key idle'],
  ['incogdata', 'Incognito', 'private space clean exports shred'],
  ['about', 'About', 'credits licences licenses terms report a problem']
]





// You and your assistant: the person's name and the name they gave it (both shown in the chat and told to it:
// agentchat.js namesNote).
function NameField({ label, hint, value, placeholder, onSave }) {
  const [v, setV] = useState(value || '')
  useEffect(() => setV(value || ''), [value])
  const changed = v.trim() !== (value || '')
  return (
    <SetField label={label} hint={hint}>
      <div className="set-inline grow">
        <input value={v} maxLength={40} placeholder={placeholder} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && changed && onSave(v.trim())} />
        <button className="btn btn-small" disabled={!changed} onClick={() => onSave(v.trim())}>
          Save
        </button>
      </div>
    </SetField>
  )
}
function YouCard({ n, settings, setSettings, notify }) {
  const set = async (patch) => {
    try {
      setSettings(await window.ivstudio.settings.set(patch))
      window.dispatchEvent(new CustomEvent('iv:settings'))
    } catch (err) {
      notify(err.message)
    }
  }
  return (
    <SetCard id="you" n={n} title="你和助手" sub="给助手起个名字，也告诉它怎么称呼你。对话、首页和活动记录都会用到。" aside={settings.agentName ? <Pill>{settings.agentName}</Pill> : null}>
      <NameField label="Your name" hint="助手这样称呼你，留空就不称呼。" value={settings.userName} placeholder="Your name" onSave={(v) => set({ userName: v })} />
      <NameField label="助手的名字" hint="随便起，留空就叫“助手”。" value={settings.agentName} placeholder="助手" onSave={(v) => set({ agentName: v })} />
    </SetCard>
  )
}

function AccessCard({ n, settings, setSettings, notify }) {
  const set = async (patch) => {
    try {
      setSettings(await window.ivstudio.settings.set(patch))
      window.dispatchEvent(new CustomEvent('iv:settings'))
    } catch (err) {
      notify(err.message)
    }
  }
  // quiet hours as saved, with their defaults
  const quiet = { on: false, from: '22:00', to: '07:00', editor: true, ...(settings.quietHours || {}) }
  const on = ['highContrast', 'reduceMotion', 'focusRings', 'underlineLinks'].filter((k) => settings[k]).length + (settings.textSize && settings.textSize !== 'normal' ? 1 : 0) + (settings.uiSize && settings.uiSize !== 'auto' ? 1 : 0) + (settings.renderPopup === false ? 1 : 0) + (settings.readyFx && settings.readyFx !== 'full' ? 1 : 0)
  return (
    <SetCard id="access" n={n} title="Accessibility" sub="Make IV Studio easier to read and to use. Each change applies straight away." aside={on ? <Pill tone="ok">{on} on</Pill> : null}>
      <SetField label="Higher contrast text" hint="Grey secondary text turns close to white, and lines are stronger.">
        <SetSwitch checked={settings.highContrast} onChange={(v) => set({ highContrast: v })}>
          {settings.highContrast ? 'On' : 'Off'}
        </SetSwitch>
      </SetField>
      <SetField label="Reduce motion" hint="Stops animations, sliding panels and the moving pictures on the Workflows pages. Also follows your system’s own setting.">
        <SetSwitch checked={settings.reduceMotion} onChange={(v) => set({ reduceMotion: v })}>
          {settings.reduceMotion ? 'On' : 'Off'}
        </SetSwitch>
      </SetField>
      <SetField label="Clear focus outlines" hint="A thick yellow ring shows which control the keyboard is on (Tab moves it).">
        <SetSwitch checked={settings.focusRings} onChange={(v) => set({ focusRings: v })}>
          {settings.focusRings ? 'On' : 'Off'}
        </SetSwitch>
      </SetField>
      <SetField label="Underline links" hint="Links are underlined, so they don’t rely on colour alone.">
        <SetSwitch checked={settings.underlineLinks} onChange={(v) => set({ underlineLinks: v })}>
          {settings.underlineLinks ? 'On' : 'Off'}
        </SetSwitch>
      </SetField>
      <SetField label="Render pop-up" hint="A window with the render’s progress (and Frame Hunt) when you start a render: a shot, a picture, a sequence, a song and so on. Off, IV Studio carries on quietly.">
        <SetSwitch checked={settings.renderPopup !== false} onChange={(v) => set({ renderPopup: v })}>
          {settings.renderPopup !== false ? 'On' : 'Off'}
        </SetSwitch>
      </SetField>
      <SetField label="Quiet hours" hint="Between these times no render window opens and nothing celebrates: finished renders wait in the tray and are announced together afterwards.">
        <div className="quiet-hours">
          <SetSwitch checked={!!settings.quietHours?.on} onChange={(v) => set({ quietHours: { ...quiet, on: v } })}>
            {settings.quietHours?.on ? 'On' : 'Off'}
          </SetSwitch>
          <label className="small">
            From <TimePick value={quiet.from} onChange={(v) => set({ quietHours: { ...quiet, from: v } })} label="Quiet from" />
          </label>
          <label className="small">
            to <TimePick value={quiet.to} onChange={(v) => set({ quietHours: { ...quiet, to: v } })} label="Quiet until" />
          </label>
          <label className="small quiet-editor">
            <input type="checkbox" checked={quiet.editor} onChange={(e) => set({ quietHours: { ...quiet, editor: e.target.checked } })} /> Also while I edit full screen
          </label>
        </div>
      </SetField>
    </SetCard>
  )
}














function AboutCard({ n, info }) {
  const [credits, setCredits] = useState(false)
  return (
    <SetCard id="about" n={n} title="关于">
      <SetField label="创作引擎" hint="基于开源的 IV Studio。">
        <div className="set-inline">
          <span className="set-big mono">v{info?.version}</span>
          <button className="link-btn mono small" onClick={() => open('https://github.com/hollisorg/iv-studio')}>
            GitHub ↗
          </button>
        </div>
      </SetField>
      <SetField label="开源致谢" hint="这里用到的开源作品：谁做的、用在哪、什么许可。">
        <div className="set-inline">
          <button className="btn btn-small about-credits" onClick={() => setCredits(true)}>
            查看
          </button>
        </div>
      </SetField>
      {credits && <Credits onClose={() => setCredits(false)} />}
    </SetCard>
  )
}

// 设置和空间（Space.jsx）是同一页的两个标签
export function SettingsTabs({ tab, go }) {
  return (
    <div className="section-switch settings-tabs" role="tablist" aria-label="设置或空间">
      {[
        ['settings', '设置', '界面和默认选项'],
        ['space', '空间', '占用和清理']
      ].map(([id, label, sub]) => (
        <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => go(id)}>
          <span className="tab-label">
            {label}
          </span>
          <span className="tab-sub">{sub}</span>
        </button>
      ))}
    </div>
  )
}

// The page's own scroll box (the routed page scrolls, not the window).
function scroller(el) {
  let s = el
  while (s && !/(auto|scroll)/.test(getComputedStyle(s).overflowY)) s = s.parentElement
  return s
}


export default function Settings({ info, recheck, notify, go, setup, remote }) {
  const [settings, setSettings] = useState(null)
  const [active, setActive] = useState('you')
  const [find, setFind] = useState('')

  useEffect(() => {
    const load = () => window.ivstudio.settings.get().then(setSettings)
    load()
    // the welcome wizard (Check my PC) changed the writer or the PC summary
    window.addEventListener('iv:settings', load)
    return () => window.removeEventListener('iv:settings', load)
  }, [])

  // another page asked for a topic open (Providers' "Add a provider", openSetting)
  useEffect(() => {
    const on = (e) => {
      const id = e.detail
      setFind('')
      setActive(id)
      setTimeout(() => document.getElementById(`set-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60)
    }
    window.addEventListener('iv:set-open', on)
    return () => window.removeEventListener('iv:set-open', on)
  }, [])

  // the index follows the card at the top of the page
  const ready = !!settings
  useEffect(() => {
    const root = document.querySelector('.settings-v2')
    const sc = root && scroller(root)
    if (!sc) return
    const on = () => {
      const cards = [...root.querySelectorAll('.set-card:not([hidden])')]
      if (!cards.length) return
      const line = sc.getBoundingClientRect().top + sc.clientHeight * 0.3
      let cur = cards[0].dataset.set
      for (const c of cards) if (c.getBoundingClientRect().top <= line) cur = c.dataset.set
      if (sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 4) cur = cards[cards.length - 1].dataset.set
      setActive(cur)
    }
    sc.addEventListener('scroll', on, { passive: true })
    const t = setTimeout(on, 300)
    return () => (sc.removeEventListener('scroll', on), clearTimeout(t))
  }, [ready])

  if (!settings) return null
  const shown = SECTIONS.filter(([id]) => id !== 'agents' || info?.mcp)
  const n = (id) => shown.findIndex(([s]) => s === id) + 1
  const q = find.trim().toLowerCase()
  const matches = (id) => {
    if (!q) return true
    const t = shown.find(([s]) => s === id)
    return !!t && `${t[1]} ${t[2]}`.toLowerCase().includes(q)
  }
  const finding = { hidden: (id) => !matches(id) }
  const jump = (id) => {
    setActive(id)
    document.getElementById(`set-${id}`)?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' })
  }
  const common = { settings, setSettings, notify }

  return (
    <div className="settings settings-v2">
      <Stage effect="dial" art="settings" title="Settings" kicker="助手、隐私、无障碍和存储空间" />
      <div className="set-top">
        <SettingsTabs tab="settings" go={go} setup={setup} />
        <input type="search" className="set-find" aria-label="Find a setting" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a setting" spellCheck={false} />
      </div>

      <div className="set-layout">
        <nav className="set-nav" aria-label="Settings sections">
          {shown.filter(([id]) => matches(id)).map(([id, label]) => (
            <button key={id} className={active === id ? 'on' : ''} aria-current={active === id ? 'true' : undefined} onClick={() => jump(id)}>
              {label}
            </button>
          ))}
        </nav>

        <SetFind.Provider value={finding}>
          <div className="set-cards">
            {q && !shown.some(([id]) => matches(id)) && <p className="small dim set-none">No setting matches “{find.trim()}”.</p>}
            <YouCard n={n('you')} {...common} />
            <AccessCard n={n('access')} {...common} />
            <IncognitoGuardCard n={n('incoglock')} notify={notify} info={info} />
            <IncognitoCard n={n('incogdata')} {...common} incognito={!!info?.incognito} />
            <AboutCard n={n('about')} info={info} />
          </div>
        </SetFind.Provider>
      </div>
    </div>
  )
}
