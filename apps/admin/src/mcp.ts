// The MCP server: every operation that the agent was let in for, as a tool. It keeps nothing between calls.
import type { IncomingMessage, ServerResponse } from 'node:http'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { DatabaseOff } from 'wiblet/postgres'
import { reaches, type Level } from './access.ts'
import { levelOf, operations, run, toolInput, type Context } from './operations.ts'
import { Problem } from './problem.ts'

const INSTRUCTIONS = `Wiblet edits the content of a website and publishes it. To change a page: list_pages, get_page, save_draft, then publish_page. save_draft and publish_page need the revision you last read. For many entries at once, save_entries, then publish_pages. The design and layout live in the website's own React code, not here. Call show_work before you change that code, so people can see where you're working. read_guide has the full guides.`

/** Said by an admin that someone runs beside the website's code, so that an agent with both never takes one for the other. */
const HERE = ' This Wiblet runs on the person’s own computer, to try things on. Drafts, publishing and media here all stay on this computer. The real website has a Wiblet of its own, on its server.'

const LIMITS: Partial<Record<Level, string>> = { read: ' You were only let in to look, so the tools that change something aren’t here.', edit: ' You were let in to change drafts, but not what visitors see, so tell the person when something is ready to publish.' }

export async function answerMcp(context: Context & { level: Level }, request: IncomingMessage, response: ServerResponse, body: unknown) {
  const server = new McpServer({ name: context.onlyHere ? 'wiblet-local' : 'wiblet', title: context.onlyHere ? 'Wiblet on this computer' : 'Wiblet', version: '0.0.1' }, { instructions: INSTRUCTIONS + (context.onlyHere ? HERE : '') + (LIMITS[context.level] ?? '') })
  interface Offered { title: string; description: string; input: object; reads?: boolean; goesLive?: boolean; use: (given: unknown) => Promise<unknown> }
  const offered: [string, Offered][] = (Object.entries(operations) as [string, Omit<Offered, 'use'> & { screens?: true }][]).filter(([name, { screens }]) => !screens && reaches(context.level, levelOf(operations[name as keyof typeof operations]))).map(([name, one]) => [name, { ...one, use: (given) => run(context, name, given) }])
  // Each plugin of the website brings its own.
  if (!context.store.website()) await run(context, 'list_pages', {}).catch(() => undefined)
  for (const plugin of context.store.website()?.plugins ?? []) for (const [name, tool] of Object.entries(plugin.tools)) {
    if (!tool.onlyOwners && reaches(context.level, tool.level)) offered.push([`${plugin.name.replaceAll('-', '_')}_${name}`, { title: tool.title, description: `${tool.description} (From the ${plugin.title} plugin.)`, input: toolInput(tool), reads: tool.level === 'read', goesLive: tool.level === 'publish', use: (given) => run(context, 'use_plugin', { plugin: plugin.name, tool: name, input: given }) }])
  }
  for (const [name, { title, description, input, reads, goesLive, use }] of offered) {
    server.registerTool(name, {
      title, description, inputSchema: input as {},
      annotations: { readOnlyHint: !!reads, destructiveHint: !!goesLive, openWorldHint: !!goesLive },
    }, async (given: unknown) => {
      try {
        return { content: [{ type: 'text' as const, text: JSON.stringify(await use(given), null, 2) }] }
      } catch (error) {
        const isOff = error instanceof DatabaseOff
        if (!(error instanceof Problem || isOff)) console.error(error)
        const answer = isOff ? { problem: 'database_off', message: error.message } : error instanceof Problem ? { problem: error.code, message: error.message, fields: error.problems } : { problem: 'fault', message: 'Wiblet hit a fault of its own. Its terminal shows more.' }
        return { isError: true, content: [{ type: 'text' as const, text: JSON.stringify(answer, null, 2) }] }
      }
    })
  }
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  response.on('close', () => { void transport.close(); void server.close() })
  await server.connect(transport)
  await transport.handleRequest(request, response, body)
}
