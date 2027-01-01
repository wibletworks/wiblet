// The part of a website's AGENTS.md that Wiblet writes: the rules from its guide, without the reasons. The guide is the only place they're written.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const START = '<!-- Wiblet’s rules. npx wiblet update writes this part again, so put your own above or below it. -->'
const END = '<!-- The end of Wiblet’s rules -->'
const PART = /<!-- Wiblet’s rules\.[^]*?<!-- The end of Wiblet’s rules -->/

/** Each rule in the guide starts a line of a list, in bold. A link to another website becomes its address, which reads better there. The table at its end comes along whole. */
export function rulesFrom(guide: string) {
  const sections = guide.split(/^## /m).slice(1).map((section) => {
    const [title = ''] = section.split('\n', 1)
    const lines = [...section.matchAll(/^- \*\*(.+?)\*\*/gm)].map(([, rule]) => `- ${rule!.replaceAll(/\[[^\]]+\]\((https:[^)]+)\)/g, '$1')}`)
    const table = section.split('\n').filter((line) => line.startsWith('|'))
    return lines.length || table.length ? `### ${title}\n\n${[...lines, ...table].join('\n')}` : ''
  })
  return `${START}\n## Rules that keep it working with Wiblet\n\n\`node_modules/wiblet/docs/build-it-for-wiblet.md\` has the reason for each, with examples.\n\n${sections.filter(Boolean).join('\n\n')}\n${END}`
}

/** Puts the rules into a website's AGENTS.md, in place of the ones that are there. Everything else in it stays. Gives false if there's no such file, because someone chose that. */
export function writeRules(folder: string, guides: string) {
  const file = join(folder, 'AGENTS.md')
  if (!existsSync(file)) return false
  const [before, rules] = [readFileSync(file, 'utf8'), rulesFrom(readFileSync(join(guides, 'build-it-for-wiblet.md'), 'utf8'))]
  const after = PART.test(before) ? before.replace(PART, () => rules) : `${before.trimEnd()}\n\n${rules}\n`
  if (after !== before) writeFileSync(file, after)
  return after !== before
}
