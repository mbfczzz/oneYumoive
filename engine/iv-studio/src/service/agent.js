// What an agent gets told about the studio: the guide (resources/agent-guide.md) and the short instructions an MCP client
// receives on connect.
import fs from 'node:fs'
import path from 'node:path'
import { MENU_RULE } from './startmenu.js'

export const readGuide = (resourcesDir) => fs.readFileSync(path.join(resourcesDir, 'agent-guide.md'), 'utf8')

export const INSTRUCTIONS = `The studio makes video shots, pictures, voices, music and short films with recurring characters through the person’s own relay of online models, and cuts them together on its own timeline. It shares projects, renders and edits with the page the person sees.
Start with check_setup and list_characters, and call get_guide once for the full workflow and the house rules. Answer in the person’s language, simplified Chinese by default.
Making things costs points on the relay and takes a few minutes: the person allows each one on a card first; follow it with get_job. Ask before deleting anything, and only cancel jobs you started.
${MENU_RULE}`
