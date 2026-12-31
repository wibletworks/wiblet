// The MCP server: every operation that the agent was let in for, as a tool. It keeps nothing between calls.
import type { IncomingMessage, ServerResponse } from 'node:http'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { DatabaseOff } from 'wiblet/postgres'
import type { Level } from './access.ts'
import { offeredTo } from './api.ts'
import { run, type Context } from './operations.ts'
import { Problem } from './problem.ts'

const INSTRUCTIONS = `Wiblet edits the content of a website and publishes it. To change a page: list_pages, get_page, save_draft, then publish_page. save_draft and publish_page need the revision you last read. For many entries at once, save_entries, then publish_pages. The design and layout live in the website's own React code, not here. Call show_work before you change that code, so people can see where you're working. To show someone numbers, build a dashboard: list_data, then save_dashboard. change_dashboard changes some of one. read_guide has the full guides.`

/** Said by an admin that someone runs beside the website's code, so that an agent with both never takes one for the other. */
const HERE = ' This Wiblet runs on the person’s own computer, to try things on. Drafts, publishing and media here all stay on this computer. The real website has a Wiblet of its own, on its server.'

const LIMITS: Partial<Record<Level, string>> = { read: ' You were only let in to look, so the tools that change something aren’t here.', edit: ' You were let in to change drafts, but not what visitors see, so tell the person when something is ready to publish.' }

export async function answerMcp(context: Context & { level: Level }, request: IncomingMessage, response: ServerResponse, body: unknown) {
  const server = new McpServer({ name: context.onlyHere ? 'wiblet-local' : 'wiblet', title: context.onlyHere ? 'Wiblet on this computer' : 'Wiblet', version: '0.0.1' }, { instructions: INSTRUCTIONS + (context.onlyHere ? HERE : '') + (LIMITS[context.level] ?? '') })
  for (const { name, title, description, input, level } of await offeredTo(context, context.level)) {
    server.registerTool(name, {
      title, description, inputSchema: input as {},
      annotations: { readOnlyHint: level === 'read', destructiveHint: level === 'publish', openWorldHint: level === 'publish' },
    }, async (given: unknown) => {
      try {
        return { content: [{ type: 'text' as const, text: JSON.stringify(await run(context, name, given), null, 2) }] }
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
