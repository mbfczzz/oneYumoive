import { useEffect, useRef, useState } from 'react'
import Stage from './Stage'
import WorkflowExample, { fileUrl, posterOf } from './WorkflowExample'
import { FlowCard, Group, RunsLegend } from './PageKit'
import { WORKFLOWS, WORKFLOW_GROUPS, WORKFLOW_RUNS } from '../workflows'

// Each group has its own shape, so the page isn't one wall of the same card: a lead tool with the rest beside it,
// posters, then a plain list (studio.css, look-*)
const LOOK = { new: 'look-posters tools-bento' }

// Each tool card's own art (assets/workflows/<page>.webp), drawn in the page banners' style (docs/art/README.md).
// A tool without a picture shows a plain band.
const CARD_ART = Object.fromEntries(
  Object.entries(import.meta.glob('../assets/workflows/*.webp', { eager: true, import: 'default' })).map(([file, url]) => [file.split('/').pop().replace('.webp', ''), url])
)

// the video a tool's example shows: what came out
const clipOf = (ex) => ex.video || ex.tabs[ex.tabs.length - 1].after

// The Workflows page: the tools in three groups (WORKFLOW_GROUPS). Each
// card answers what goes in, what comes out and what it runs on; More opens its description and what it needs. A card is a box, not a button, so it can
// hold more than one: the whole card opens the tool (workflow-open, stretched over it), and More and Example sit on
// top of that.
export default function Workflows({ go }) {
  const [showing, setShowing] = useState(null)
  const [dir, setDir] = useState(null)
  const opener = useRef(null)
  useEffect(() => {
    let on = true
    window.ivstudio.app.info().then((i) => on && setDir(i.examplesDir || null), () => {})
    return () => (on = false)
  }, [])
  const close = () => {
    setShowing(null)
    // focus goes back to the Example button that opened it
    setTimeout(() => opener.current?.focus(), 0)
  }
  return (
    <div className="workflows">
      <Stage compact effect="cogs" art="workflows" title="Workflows" kicker="Take a video further" />
      <RunsLegend runs={WORKFLOW_RUNS} />
      <div className="workflow-cards wf-groups">
        {WORKFLOW_GROUPS.map(([id, title]) => {
          const tools = WORKFLOWS.filter((t) => t.group === id)
          if (!tools.length) return null
          return (
            <Group key={id} id={`wf-${id}`} title={title}>
              <div className={`wf-cards ${LOOK[id] || ''}`}>
                {tools.map((t) => (
                  <FlowCard
                    key={t.page}
                    id={t.page}
                    art={dir && t.example ? fileUrl(dir, t.example.poster || posterOf(clipOf(t.example))) : CARD_ART[t.page]}
                    clip={dir && t.example ? fileUrl(dir, clipOf(t.example)) : null}
                    clipOn={id === 'new' ? 'view' : undefined}
                    fresh={t.fresh}
                    name={t.name}
                    tag={t.tag}
                    input={t.input}
                    output={t.output}
                    runs={t.runs}
                    runsLabel={t.runsLabel || WORKFLOW_RUNS[t.runs]}
                    about={t.about}
                    needs={t.needs}
                    onOpen={() => go(t.page)}
                    extra={
                      t.example && (
                        <button
                          className="btn btn-small workflow-example"
                          aria-label={`Example of ${t.name}`}
                          onClick={(e) => {
                            opener.current = e.currentTarget
                            setShowing(t)
                          }}
                        >
                          Example
                        </button>
                      )
                    }
                  />
                ))}
              </div>
            </Group>
          )
        })}
      </div>
      {showing && <WorkflowExample workflow={showing} dir={dir} onClose={close} onTry={() => (setShowing(null), go(showing.page))} />}
    </div>
  )
}
