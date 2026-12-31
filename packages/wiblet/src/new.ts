// Makes a new website from the template. `wiblet init` puts its own copy of Wiblet in it, and `npm create wiblet` has npm get it, so both start from the same files. It needs Node and nothing else.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { slugFrom } from './given.ts'
import { writeRules } from './rules.ts'

/** What Wiblet's packages are called on npm, where its own names were taken. A website still imports them as wiblet, because its package.json says which is which. */
export const ON_NPM = { wiblet: '@wibletworks/wiblet', '@wiblet/admin': '@wibletworks/admin' }

export interface NewWebsite {
  /** A new folder, or an empty one. */
  folder: string
  /** Where the template and the guides are. */
  template: string
  guides: string
  /** What the website is called. */
  name?: string
  /** Where its admin is, if it has one on a server already. */
  address?: string
  /** Has npm get this version of Wiblet, in place of files in the website's folder. */
  version?: string
}

/** Changes one thing in a file, and stops if it isn't there, so the template can't change without this. */
function change(file: string, from: string | RegExp, to: string) {
  const before = readFileSync(file, 'utf8')
  const after = before.replace(from, () => to)
  if (after === before && !(typeof from === 'string' ? before.includes(from) : from.test(before))) throw new Error(`${file} doesn’t have what Wiblet changes in it.`)
  writeFileSync(file, after)
}

export function makeWebsite({ folder, template, guides, name, address, version }: NewWebsite) {
  if (existsSync(folder) && readdirSync(folder).some((one) => one !== '.git')) throw new Error(`${folder} already has something in it. Choose a new folder.`)
  mkdirSync(folder, { recursive: true })
  cpSync(template, folder, { recursive: true })
  // npm leaves a real .gitignore out of a package.
  renameSync(join(folder, 'gitignore'), join(folder, '.gitignore'))
  writeRules(folder, guides)
  const file = join(folder, 'package.json')
  const about = JSON.parse(readFileSync(file, 'utf8')) as { name: string; wiblet: object; dependencies: Record<string, string>; devDependencies: Record<string, string> }
  about.name = slugFrom(basename(folder)) || about.name
  if (address) about.wiblet = { address, ...about.wiblet }
  if (name) {
    change(join(folder, 'src/site.tsx'), /(?<=^  name: )'.*'/m, `'${name.replaceAll(/[\\']/g, '\\$&')}'`)
    change(join(folder, 'README.md'), /^# .*/, `# ${name}`)
  }
  if (version) {
    about.dependencies.wiblet = `npm:${ON_NPM.wiblet}@^${version}`
    about.devDependencies['@wiblet/admin'] = `npm:${ON_NPM['@wiblet/admin']}@^${version}`
    const getNew = Object.entries(ON_NPM).map(([as, real]) => `${as}@npm:${real}@latest`).join(' ')
    change(join(folder, 'README.md'), /`wiblet\.tgz` and [^]*?```\n/, `Wiblet and its admin come from npm, as \`${ON_NPM.wiblet}\` and \`${ON_NPM['@wiblet/admin']}\`. \`package.json\` gives them the short names that the code uses. For a newer Wiblet, run:\n\n\`\`\`sh\nnpm install ${getNew}\nnpx wiblet update\n\`\`\`\n`)
    change(join(folder, 'LICENSES.md'), '`wiblet.tgz`', `\`${ON_NPM.wiblet}\``)
    change(join(folder, 'LICENSES.md'), '`wiblet-admin.tgz`', `\`${ON_NPM['@wiblet/admin']}\``)
    change(join(folder, 'LICENSES.md'), 'everything but the two below', 'everything in the folder')
  }
  writeFileSync(file, `${JSON.stringify(about, null, 2)}\n`)
}
