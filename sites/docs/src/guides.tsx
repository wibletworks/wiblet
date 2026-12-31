// The guides are written in Markdown in the docs folder, so each one changes in the same commit as the code it describes.
import { marked } from 'marked'
import { definePage } from 'wiblet'
import { Feedback } from './feedback.tsx'
import { shorten, slugFrom } from 'wiblet/content'
import admin from '../../../docs/using-the-admin.md?raw'
import backups from '../../../docs/backups.md?raw'
import moving from '../../../docs/moving-a-website.md?raw'
import building from '../../../docs/building-a-website.md?raw'
import server from '../../../docs/on-a-server.md?raw'
import coolify from '../../../docs/coolify.md?raw'
import deploying from '../../../docs/deploying.md?raw'
import plugins from '../../../docs/plugins.md?raw'
import servers from '../../../docs/two-servers.md?raw'
import writing from '../../../docs/writing-a-plugin.md?raw'
import signing from '../../../docs/signing-in.md?raw'
import api from '../../../docs/using-the-api.md?raw'
import agents from '../../../docs/connecting-an-agent.md?raw'

interface Section { title: string; slug: string; level: number; /** Without the Markdown, for searching. */ words: string }
export interface Guide { name: string; title: string; path: string; group: string; html: string; sections: Section[]; description: string }

const plain = (markdown: string) => markdown.replaceAll(/^```.*$/gm, '').replaceAll(/\[([^\]]+)\]\([^)]+\)/g, '$1').replaceAll(/[*`]|^[#>|\s-]+/gm, '').replaceAll(/\s*\|\s*/g, ' ').replaceAll(/\s+/g, ' ').trim()

/** The headings of a guide, each with what's under it. A line that starts with # in a piece of code isn't one. */
function sectionsOf(title: string, markdown: string): Section[] {
  const sections: Section[] = [{ title, slug: '', level: 1, words: '' }]
  let code = false
  for (const line of markdown.split('\n').slice(1)) {
    if (/^\s*```/.test(line)) code = !code
    const [, marks, words] = (!code && /^(##|###) (.+)$/.exec(line)) || []
    if (marks) sections.push({ title: plain(words!), slug: slugFrom(words!), level: marks.length, words: '' })
    else sections.at(-1)!.words += `${line}\n`
  }
  return sections.map((one) => ({ ...one, words: plain(one.words) }))
}

const guide = (group: string, title: string, name: string, markdown: string): Guide => ({
  name, title, group, path: `/guides/${name}`,
  html: marked.parse(markdown.replaceAll(/\]\((?!https?:)([a-z-]+)\.md(#[a-z-]+)?\)/g, '](/guides/$1$2)'), { async: false })
    .replaceAll(/<h([23])>(.*?)<\/h\1>/g, (_, level, words) => `<h${level} id="${slugFrom(words)}">${words}</h${level}>`)
    // A wide table scrolls by itself, and not the whole page with it.
    .replaceAll('<table>', '<div class="table" tabindex="0"><table>').replaceAll('</table>', '</table></div>'),
  sections: sectionsOf(title, markdown),
  // The first paragraph says what the guide is for.
  description: shorten(plain(/^# .*\n+(.+)/.exec(markdown)?.[1] ?? '')),
})

/** In the order to read them. */
export const ALL: Guide[] = [
  guide('Start here', 'Building a website', 'building-a-website', building),
  guide('Start here', 'Using the admin', 'using-the-admin', admin),
  guide('Start here', 'Connecting an agent', 'connecting-an-agent', agents),
  guide('Start here', 'Moving a website', 'moving-a-website', moving),
  guide('Start here', 'Using the API', 'using-the-api', api),
  guide('Add to it', 'Plugins', 'plugins', plugins),
  guide('Add to it', 'Writing a plugin', 'writing-a-plugin', writing),
  guide('Run it', 'Deploying a website', 'deploying', deploying),
  guide('Run it', 'On Coolify', 'coolify', coolify),
  guide('Run it', 'Two servers', 'two-servers', servers),
  guide('Run it', 'The admin on a server', 'on-a-server', server),
  guide('Run it', 'Signing in', 'signing-in', signing),
  guide('Run it', 'Backups', 'backups', backups),
]

function List({ now }: { now: Guide }) {
  return [...new Set(ALL.map((one) => one.group))].map((group) => (
    <section key={group}>
      <h2>{group}</h2>
      <ul>{ALL.filter((one) => one.group === group).map((one) => <li key={one.name}><a href={one.path} aria-current={one === now ? 'page' : undefined}>{one.title}</a></li>)}</ul>
    </section>
  ))
}

function GuidePage({ now }: { now: Guide }) {
  const at = ALL.indexOf(now)
  const [before, after] = [ALL[at - 1], ALL[at + 1]]
  return (
    <div className="guide">
      {/* On a narrow screen the list folds away. */}
      <details className="guides"><summary>All guides</summary><nav aria-label="All guides"><List now={now} /></nav></details>
      <nav className="guides" aria-label="Guides"><List now={now} /></nav>
      <div className="reading">
        <article dangerouslySetInnerHTML={{ __html: now.html }} />
        <nav className="onwards" aria-label="Next and previous guide">
          {before && <a href={before.path} rel="prev"><span>Before this</span> {before.title}</a>}
          {after && <a href={after.path} rel="next"><span>Next</span> {after.title}</a>}
        </nav>
        <Feedback />
      </div>
      <nav className="contents" aria-labelledby="contents">
        <h2 id="contents">On this page</h2>
        <ul>{now.sections.filter((one) => one.level === 2).map((one) => <li key={one.slug}><a href={`#${one.slug}`}>{one.title}</a></li>)}</ul>
      </nav>
    </div>
  )
}

export const GUIDES = Object.fromEntries(ALL.map((one) => [one.name, definePage({ title: one.title, seo: { description: one.description }, path: one.path, source: `docs/${one.name}.md`, component: () => <GuidePage now={one} /> })]))
