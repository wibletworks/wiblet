// The list of everything that an agent, a script or a dashboard can do. MCP offers it as tools and the HTTP API as addresses, so neither can have something that the other lacks.
import { z } from 'zod'
import { reaches, type Level } from './access.ts'
import { answers, parts } from './answers.ts'
import { levelOf, operations, pluginTools, run, toolInput, type Context } from './operations.ts'

export interface Offered { name: string; title: string; description: string; input: z.ZodRawShape; level: Level; /** The plugin that it comes from, by title. */ plugin?: string }

/** What someone who was let in this far can do: Wiblet's own operations, and then what each of the website's plugins brings. What only an owner does stays in the admin. */
export async function offeredTo(context: Context, level: Level): Promise<Offered[]> {
  // The website's code may have changed since anyone asked, and its plugins with it.
  await run(context, 'list_pages', {}).catch(() => undefined)
  const own = Object.entries(operations).flatMap(([name, one]): Offered[] => ('screens' in one || 'onlyOwners' in one || 'onServer' in one && !context.deploys ? [] : [{ name, title: one.title, description: one.description, input: one.input, level: levelOf(one) }]))
  const brought = [...pluginTools(context)].flatMap(([name, { plugin, tool }]): Offered[] => (tool.onlyOwners ? [] : [{ name, title: tool.title, description: `${tool.description} (From the ${plugin.title} plugin.)`, input: toolInput(tool), level: tool.level, plugin: plugin.title }]))
  return [...own, ...brought].filter((one) => reaches(level, one.level))
}

export type Schema = Record<string, unknown>
const SHOWS: Record<Level, string> = { read: 'Needs a token that can look.', edit: 'Needs a token that can edit.', publish: 'Visitors may see what this changes, so it needs a token that can publish.' }
const PROBLEM = {
  type: 'object', required: ['message'],
  properties: {
    code: { type: 'string', description: 'What kind of problem it is, for code to look at', enum: ['invalid', 'not_found', 'changed_since', 'website_off', 'website_refused', 'signed_out', 'too_many', 'not_allowed', 'database_off'] },
    message: { type: 'string', description: 'What happened and what to do, for a person' },
    problems: { type: 'array', description: 'What is wrong with each field', items: { type: 'object', required: ['field', 'message'], properties: { field: { type: 'string' }, message: { type: 'string' } } } },
  },
}

/** The parts that some answers are made of, and what those are made of. */
function partsOf(schemas: Schema[], found: Record<string, Schema> = {}) {
  for (const [, name] of JSON.stringify(schemas).matchAll(/#\/components\/schemas\/(\w+)/g)) if (!found[name!] && parts[name!]) { found[name!] = parts[name!]!; partsOf([parts[name!]!], found) }
  return found
}

/** The whole API as OpenAPI, which other tools can read. It only lists what this person or token can use. */
export async function describeApi(context: Context, level: Level) {
  const offered = await offeredTo(context, level)
  const answer = (description: string, schema: object) => ({ description, content: { 'application/json': { schema } } })
  return {
    openapi: '3.1.0',
    info: { title: `Wiblet${context.store.website() ? ` for ${context.store.website()!.name}` : ''}`, version: '1', description: 'Everything here is also a tool over MCP, by the same name. Send each one as POST, with its input as JSON.' },
    servers: [{ url: context.address }],
    security: [{ token: [] }],
    tags: [...new Set(offered.map(({ plugin = 'Wiblet' }) => plugin))].map((name) => ({ name })),
    paths: Object.fromEntries(offered.map(({ name, title, description, input, level, plugin = 'Wiblet' }) => {
      const { $schema: _, ...schema } = z.toJSONSchema(z.object(input).strict(), { io: 'input' })
      return [`/api/${name}`, { post: {
        operationId: name, summary: title, description: `${description} ${SHOWS[level]}`, tags: [plugin],
        requestBody: { required: !!schema.required?.length, content: { 'application/json': { schema } } },
        responses: { 200: answer('What it gives', answers[name] ?? {}), default: answer('What went wrong', { $ref: '#/components/schemas/Problem' }) },
      } }]
    })),
    components: { securitySchemes: { token: { type: 'http', scheme: 'bearer', description: 'A token from the admin’s Agents screen' } }, schemas: { ...partsOf(offered.map(({ name }) => answers[name] ?? {})), Problem: PROBLEM } },
  }
}
