// The guides live in Wiblet, where people and agents edit them. The docs folder has the copy that comes with each version, for the admin's read_guide and the npm package.
// node guides.ts writes that copy to guides.json, for npx wiblet import. node guides.ts --from https://docs.example.com writes what's published there back to the docs folder.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Content } from 'wiblet'

const docs = join(import.meta.dirname, '../../docs')
interface Entry { slug: string; under?: string; content: Content }

/** Each section, and the guides under it, in the order to read them. The words say what each one helps with. */
const SECTIONS: { slug: string; title: string; drawing: string; summary: string; guides: Record<string, string> }[] = [
  { slug: 'start-here', title: 'Start here', drawing: 'pages', summary: 'Make a website, change its words, and let an agent help.', guides: {
    'getting-started': 'Start a website, add to it, and put it live, when your company runs Wiblet already.',
    'building-a-website': 'Write pages and templates in React, and choose what people can edit.',
    'build-it-for-wiblet': 'The rules for pages, forms and plugins that writers and agents can run without you.',
    'using-the-admin': 'Change the words and pictures, see them before anyone else does, and publish.',
    'connecting-an-agent': 'Give an agent the same controls as the admin, over MCP, as far as you let it.',
    'moving-a-website': 'Bring a website that you have already, with its words, pictures and addresses.',
    'using-the-api': 'Do from a script what an agent can, and give your website an API of its own.',
  } },
  { slug: 'add-to-it', title: 'Add to it', drawing: 'spanner', summary: 'Forms, email, visitor numbers and whatever you make yourself.', guides: {
    plugins: 'What comes with Wiblet: forms, email, PostHog and Google Search Console.',
    'writing-a-plugin': 'Add data, addresses, admin screens and tools for agents, in one file.',
  } },
  { slug: 'run-it', title: 'Run it', drawing: 'lantern', summary: 'Put the website and the admin on a server, and look after them.', guides: {
    deploying: 'How code goes from a commit to a draft that only you see, and then live.',
    coolify: 'Run the website and the admin on Coolify, from Wiblet’s repository.',
    'two-servers': 'Keep the live website apart from the admin, so neither can take the other down.',
    'on-a-server': 'Put the admin where people and agents anywhere can use it, with accounts.',
    'signing-in': 'Passwords, invites, and signing in with a provider such as Authentik.',
    backups: 'What’s in a backup, where to keep it, and how to put one back.',
  } },
]

/** A link to another guide goes to its address on the website, or to its file. */
const toWebsite = (markdown: string) => markdown.replaceAll(/\]\((?!https?:)([a-z-]+)\.md(#[\w-]+)?\)/g, '](/guides/$1$2)')
export const toFiles = (markdown: string) => markdown.replaceAll(/\]\(\/guides\/([a-z-]+)(#[\w-]+)?\)/g, ']($1.md$2)')

/** Every section and guide as an entry, each one after the one that it's under. */
export function entries(): Entry[] {
  return SECTIONS.flatMap(({ slug, title, drawing, summary, guides }) => [
    { slug, content: { title, summary, drawing } },
    ...Object.entries(guides).map(([name, summary]) => {
      const [, title = '', body = ''] = /^# (.+)\n+([\s\S]+)$/.exec(readFileSync(join(docs, `${name}.md`), 'utf8')) ?? []
      return { slug: name, under: slug, content: { title, summary, body: toWebsite(body).trim() } }
    }),
  ])
}

if (import.meta.main) {
  const [flag, from] = process.argv.slice(2)
  if (!flag) {
    writeFileSync(join(import.meta.dirname, 'guides.json'), JSON.stringify({ collection: 'guides', entries: entries() }, null, 2))
    console.log('Written to guides.json. Bring them in with: npx wiblet import guides.json')
  } else if (flag === '--from' && from) {
    const response = await fetch(new URL('/api/guides?limit=100', from))
    if (!response.ok) throw new Error(`${from} answered ${response.status}.`)
    const { entries } = await response.json() as { entries: { slug: string; title: string; content: { body?: string } }[] }
    const files = entries.filter(({ content }) => content.body)
    for (const { slug, title, content } of files) writeFileSync(join(docs, `${slug}.md`), `# ${title}\n\n${toFiles(content.body!).trim()}\n`)
    console.log(`Written ${files.length} guides to the docs folder. git diff shows what changed.`)
  } else {
    console.error('Use node guides.ts, or node guides.ts --from <the docs website’s address>.')
    process.exitCode = 1
  }
}
