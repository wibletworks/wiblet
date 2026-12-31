// Reads a website's code for a few things that work, but that leave people or agents out. It only says so, and never stops anything. The guide “Build it so Wiblet can use it” has the reasons.
import { readFileSync } from 'node:fs'
import { findAll, parse, placeIn, type Node } from './code.ts'
import { codeIn, nameIn } from './dev.ts'

export interface Slip { file: string; line: number; message: string }

const REACT = /^use(State|Reducer|Effect|LayoutEffect|InsertionEffect|Ref|Transition|Optimistic|ActionState|SyncExternalStore|ImperativeHandle|DeferredValue)$/
/** What an object has in it, by name. */
const partsOf = (node: Node): [string, Node][] => node.properties.flatMap((one: Node) => { const name = one.key?.name ?? one.key?.value; return typeof name === 'string' && one.value && !one.computed ? [[name, one.value]] : [] })
const wordsOf = (node: Node | undefined) => (node?.type === 'Literal' && typeof node.value === 'string' ? node.value : undefined)
/** Which kind of field something makes, if it's one. */
const kindOf = (node: Node): string | undefined => (node.type === 'CallExpression' && node.callee.type === 'MemberExpression' && node.callee.object.name === 'field' ? node.callee.property.name : undefined)
const list = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]!)

/** The slips in some files, given by name. All of them come at once, because a setting may be named in one file and read in another. */
export function slipsIn(files: Record<string, string>): Slip[] {
  const found: Slip[] = []
  const trees = Object.entries(files).flatMap(([file, code]) => { const tree = parse(code); return tree ? [{ file, code, tree }] : [] })
  const objects = trees.map(({ tree }) => findAll(tree, 'ObjectExpression'))
  const calls = trees.map(({ tree }) => findAll(tree, 'CallExpression'))
  // Every setting that the website or a plugin asks for.
  const settings = new Set(objects.flat().flatMap((one) => partsOf(one)).flatMap(([name, value]) => (name === 'settings' && value.type === 'ObjectExpression' ? partsOf(value).map(([setting]) => setting) : [])))
  const pages = new Set(calls.flat().flatMap((one) => (one.callee.name === 'definePage' && one.arguments[0]?.type === 'ObjectExpression' ? partsOf(one.arguments[0]).flatMap(([name, value]) => (name === 'path' ? wordsOf(value) ?? [] : [])) : [])))

  trees.forEach(({ file, code, tree }, index) => {
    const say = (node: Node, message: string) => { found.push({ file, line: placeIn(code, node).line, message }) }

    for (const object of objects[index]!) {
      const fields = partsOf(object).flatMap(([name, value]) => { const kind = kindOf(value); return kind ? [{ name, value, kind }] : [] })
      const numbered = Map.groupBy(fields, ({ name, kind }) => `${/^(.*?)_?\d+$/.exec(name)?.[1] ?? ''} ${kind}`)
      for (const [stem, some] of numbered) if (some.length > 1 && !stem.startsWith(' ')) say(some[0]!.value, `${list(some.map(({ name }) => name))} are the same thing with numbers. In a field.list, people can add another one themselves.`)
      for (const { name, value, kind } of fields) {
        const given = value.arguments[0]?.type === 'ObjectExpression' ? partsOf(value.arguments[0]) : []
        const label = wordsOf(given.find(([part]) => part === 'label')?.[1])
        if (label !== undefined && (!label.trim() || label === name)) say(value, `The label of ${name} is ${label.trim() ? 'its name in the code' : 'empty'}. Say what it is in words that someone who writes would use.`)
        if (kind !== 'text') continue
        if (/(image|photo|picture)(url|src|address)?$/i.test(name)) say(value, `${name} is a line of text. With field.media, people can choose a picture from the library.`)
        else if (/(^|[a-z_])(href|link)$/i.test(name)) say(value, `${name} is a line of text. With field.link, people can choose a page, and it goes along when that page moves.`)
      }
    }

    for (const call of calls[index]!) {
      if (call.callee.name !== 'definePlugin' || call.arguments[0]?.type !== 'ObjectExpression' || call.arguments[0].properties.some((one: Node) => one.type === 'SpreadElement')) continue
      const parts = partsOf(call.arguments[0])
      const has = (part: string) => call.arguments[0].properties.some((one: Node) => one.key?.name === part)
      if (has('screens') && !has('tools')) say(call, `The plugin ${wordsOf(parts.find(([part]) => part === 'name')?.[1]) ?? ''} has a screen and no tools, so agents can’t see or do what’s on it.`.replace('  ', ' '))
    }

    for (const member of findAll(tree, 'MemberExpression')) {
      const { object, property } = member
      if (object.type !== 'MemberExpression' || object.object.name !== 'process' || object.property.name !== 'env') continue
      const name = property.name ?? property.value
      if (typeof name === 'string' && name !== 'NODE_ENV' && !name.startsWith('WIBLET_') && !settings.has(name)) say(member, `Nobody is asked for ${name}. Name it in the settings of the plugin or the site, and the admin asks an owner for it.`)
    }

    // Pages send no JavaScript, so these do nothing for a visitor.
    const tags = findAll(tree, 'JSXOpeningElement').filter(({ name }) => /^[a-z]/.test(name.name ?? ''))
    for (const { attributes } of tags) for (const one of attributes) if (/^on[A-Z]/.test(one.name?.name ?? '')) say(one, `${one.name.name} never runs, because pages send visitors no JavaScript. Use a link, a form or <details>.`)
    for (const one of findAll(tree, 'ImportDeclaration')) if (one.source.value === 'react') {
      const hooks = one.specifiers.map((each: Node) => each.imported?.name).filter((name: string | undefined) => name && REACT.test(name)) as string[]
      if (hooks.length) say(one, `${list(hooks)} ${hooks.length > 1 ? 'do' : 'does'} nothing here, because pages send visitors no JavaScript.`)
    }

    for (const tag of tags) {
      if (tag.name.name !== 'a') continue
      const to = wordsOf(tag.attributes.find((one: Node) => one.name?.name === 'href')?.value)
      if (to && to !== '/' && pages.has(to)) say(tag, `This link has ${to} in it, and people can move that page. Use useAddress(page).`)
    }
  })
  return found.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line)
}

/** The slips in the website in a folder. */
export const slipsAt = (root: string) => slipsIn(Object.fromEntries(codeIn(root).map((file) => [nameIn(root, file), readFileSync(file, 'utf8')])))

/** The same in words, for a terminal. */
export const saySlips = (slips: Slip[]) => `${slips.length === 1 ? 'One thing' : `${slips.length} things`} in the code that people or agents can’t use well:\n\n${slips.map(({ file, line, message }) => `  ${file}:${line}\n    ${message}`).join('\n')}\n\nNothing stops because of ${slips.length === 1 ? 'it' : 'them'}. The rules are in AGENTS.md, and in the guide “Build it so Wiblet can use it”.`
