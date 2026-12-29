// The guides are written in Markdown in the docs folder, so each one changes in the same commit as the code it describes.
import { marked } from 'marked'
import { definePage } from 'wiblet'
import { Feedback } from './feedback.tsx'
import { shorten, slugFrom } from 'wiblet/content'
import admin from '../../../docs/using-the-admin.md?raw'
import building from '../../../docs/building-a-website.md?raw'
import server from '../../../docs/on-a-server.md?raw'
import deploying from '../../../docs/deploying.md?raw'
import plugins from '../../../docs/plugins.md?raw'
import writing from '../../../docs/writing-a-plugin.md?raw'
import signing from '../../../docs/signing-in.md?raw'
import agents from '../../../docs/connecting-an-agent.md?raw'

const guide = (title: string, name: string, markdown: string) => {
  const html = marked.parse(markdown.replaceAll(/\]\((?!https?:)([a-z-]+)\.md(#[a-z-]+)?\)/g, '](/guides/$1$2)'), { async: false })
    .replaceAll(/<h([23])>(.*?)<\/h\1>/g, (_, level, words) => `<h${level} id="${slugFrom(words)}">${words}</h${level}>`)
  // The first paragraph says what the guide is for.
  const description = shorten(/^# .*\n+(.+)/.exec(markdown)?.[1]?.replaceAll(/[*`]|\[([^\]]+)\]\([^)]+\)/g, '$1') ?? '')
  return definePage({ title, seo: { description }, path: `/guides/${name}`, source: `docs/${name}.md`, component: () => <><article dangerouslySetInnerHTML={{ __html: html }} /><Feedback /></> })
}

export const GUIDES = {
  'using-the-admin': guide('Using the admin', 'using-the-admin', admin),
  'building-a-website': guide('Building a website', 'building-a-website', building),
  plugins: guide('Plugins', 'plugins', plugins),
  'writing-a-plugin': guide('Writing a plugin', 'writing-a-plugin', writing),
  'signing-in': guide('Signing in', 'signing-in', signing),
  'on-a-server': guide('The admin on a server', 'on-a-server', server),
  deploying: guide('Deploying a website', 'deploying', deploying),
  'connecting-an-agent': guide('Connecting an agent', 'connecting-an-agent', agents),
}
