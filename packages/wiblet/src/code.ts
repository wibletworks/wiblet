// Reads a website's code well enough to say which component a change is in, and which elements on the page came from there. slips.ts looks for mistakes with it.
import { existsSync, readdirSync } from 'node:fs'
import { basename, join, relative } from 'node:path'
import { parseAst } from 'vite'

/** What was changed: its name, for people, and where each of its elements starts in the code, as the elements on the page have it. */
export interface CodeChange { file: string; name?: string; elements: string[] }

export interface Node { type: string; start: number; end: number; [name: string]: any }
const isNode = (value: any): value is Node => typeof value?.type === 'string'
const isFunction = ({ type }: Node) => type === 'ArrowFunctionExpression' || type === 'FunctionExpression' || type === 'FunctionDeclaration'
/** An element that ends up on the page, such as an h1. A component of the website's own only says what goes there. */
const isElement = ({ type, openingElement }: Node) => type === 'JSXElement' && openingElement.name.type === 'JSXIdentifier' && /^[a-z]/.test(openingElement.name.name)

function visit(node: Node, look: (node: Node, above: Node[]) => boolean | void, above: Node[] = []) {
  if (look(node, above) === false) return
  const inside = [...above, node]
  for (const value of Object.values(node)) for (const one of Array.isArray(value) ? value : [value]) if (isNode(one)) visit(one, look, inside)
}

/** The files of a website's code, and what each is called from its folder. */
export const isCode = (file: string) => /\.[jt]sx?$/.test(file)
export const codeIn = (root: string) => (existsSync(join(root, 'src')) ? readdirSync(join(root, 'src'), { recursive: true, withFileTypes: true }).filter((one) => one.isFile() && isCode(one.name)).map((one) => join(one.parentPath, one.name)) : [])
export const nameIn = (root: string, file: string) => relative(root, file).replaceAll('\\', '/')

/** Some code as a tree, or nothing while it can't be read, such as when it's half written. */
export function parse(code: string): Node | undefined { try { return parseAst(code, { lang: 'tsx' }) as unknown as Node } catch { return undefined } }
/** Everything of one type in some code. */
export function findAll(tree: Node, type: string) { const found: Node[] = []; visit(tree, (node) => { if (node.type === type) found.push(node) }); return found }
/** The line and column where something starts, from 1. */
export function placeIn(code: string, { start }: Node) { const line = code.lastIndexOf('\n', start - 1) + 1; return { line: code.slice(0, line).split('\n').length, column: start - line + 1 } }

/** What a function is called, if it's a component. The one in a page or a collection goes by its title. */
function nameOf(one: Node, above: Node[], file: string): string | undefined {
  const parent = above.at(-1)
  const own = one.id?.name ?? (parent?.type === 'VariableDeclarator' ? parent.id.name : undefined)
  if (own && /^[A-Z]/.test(own)) return own
  if (parent?.type !== 'Property') return undefined
  const part = parent.key.name
  if (part !== 'component') return part === 'layout' ? 'Layout' : part === 'notFound' ? 'Not found' : undefined
  const title = above.at(-2)!.properties.find((each: Node) => each.key?.name === 'title')?.value.value
  return typeof title === 'string' ? title : basename(file)
}

/** The part of some code that's different, from its first letter to its last. */
function different(before: string, after: string) {
  const most = Math.min(before.length, after.length)
  let start = 0
  while (start < most && before[start] === after[start]) start++
  let end = 0
  while (end < most - start && before.at(-1 - end) === after.at(-1 - end)) end++
  return { start, end: after.length - end }
}

/** Finds the smallest element that holds everything between two places in the code, or else the whole component. */
export function whatIsAt(file: string, code: string, { start, end }: { start: number; end: number }): CodeChange {
  let element: Node | undefined
  let component: { node: Node; name: string } | undefined
  const tree = parse(code)
  if (!tree) return { file, elements: [] }
  visit(tree, (node, above) => {
    if (node.start > start || node.end < end) return false
    if (isElement(node)) element = node
    const name = isFunction(node) ? nameOf(node, above, file) : undefined
    if (name) { component = { node, name }; element = undefined }
  })
  if (!component) return { file, elements: [] }
  const found: Node[] = element ? [element] : []
  if (!element) visit(component.node, (node) => { if (isElement(node)) { found.push(node); return false } })
  const place = (node: Node) => { const { line, column } = placeIn(code, node); return `${file}:${line}:${column}` }
  return { file, name: component.name, elements: found.map(place) }
}

export const whatChanged = (file: string, before: string | undefined, after: string) => whatIsAt(file, after, different(before ?? '', after))

/** Finds a component by its name, or the whole file's if there's no name. */
export function findComponent(file: string, code: string, wanted?: string): CodeChange {
  let found: CodeChange = { file, elements: [] }
  const tree = parse(code)
  if (!tree) return found
  visit(tree, (node, above) => {
    if (found.name || !isFunction(node)) return
    const name = nameOf(node, above, file)
    if (name && (!wanted || name === wanted)) found = { ...whatIsAt(file, code, { start: node.start, end: node.end }), name }
  })
  return found
}

/** Finds the pages and collections that a file defines: their addresses, and what their components are called. */
export function findPlaces(file: string, code: string): { path: string; component?: string }[] {
  const found: { path: string; component?: string }[] = []
  const tree = parse(code)
  if (!tree) return found
  visit(tree, (node, above) => {
    if (node.type !== 'CallExpression' || !/^define(Page|Collection)$/.test(node.callee.name) || node.arguments[0]?.type !== 'ObjectExpression') return
    const [given] = node.arguments as Node[]
    const part = (name: string): Node | undefined => given!.properties.find((one: Node) => one.key?.name === name)
    const path = part('path')?.value.value
    if (typeof path !== 'string') return
    const component = part('component')
    const name = component && (component.value.type === 'Identifier' ? component.value.name : isFunction(component.value) ? nameOf(component.value, [...above, node, given!, component], file) : undefined)
    found.push({ path, ...(name && { component: name }) })
  })
  return found
}
