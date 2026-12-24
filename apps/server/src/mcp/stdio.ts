/** One MCP server on standard input and output, for one agent of one Wiblet server on this computer. */
import { mcpHandler, type ReadSchema, type SetField } from './handler.ts';
import { httpReadSchema, httpSetField, readToken, tokenIn } from './transport.ts';

/** With `-` it runs beside the server, in its container, and the first line it reads is the token. ../../docker/agent.sh sends that. */
const contained = process.argv[2] === '-';

/** Neither unless everything is right. The program then still answers, and refuses every call. */
function connect(first: string): [SetField, ReadSchema] | [] {
  try {
    const to = contained ? { port: 4320, publicPort: portIn('PORT'), token: tokenIn(first) } : outside();
    return [httpSetField(to), httpReadSchema(to)];
  } catch (error) {
    // For the person setting this up. Never what was in either setting.
    console.error(`Not connected: ${(error as Error).message}`);
    return [];
  }
}
function outside() {
  const { WIBLET_AGENT_PORT: port, WIBLET_AGENT_TOKEN_FILE: path } = process.env;
  if (!port || !path) throw new Error('set WIBLET_AGENT_PORT and WIBLET_AGENT_TOKEN_FILE');
  return { port: portIn('WIBLET_AGENT_PORT'), token: readToken(path) };
}
function portIn(setting: string): number {
  const port = process.env[setting] ?? '';
  if (!/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535) throw new Error(`${setting} must be a port number`);
  return Number(port);
}

let handle = contained ? undefined : mcpHandler(...connect('') as [SetField?, ReadSchema?]);
async function answer(line: string) {
  if (!handle) { handle = mcpHandler(...connect(line) as [SetField?, ReadSchema?]); return; }
  const said = await handle(line);
  if (said) process.stdout.write(`${said}\n`);
}
// Not node:readline. It also ends a line at U+2028 and U+2029, which JSON allows inside a string.
let rest = '';
for await (const chunk of process.stdin.setEncoding('utf8')) {
  const lines = (rest + chunk).split('\n');
  rest = lines.pop()!;
  for (const line of lines) await answer(line);
}
if (rest) await answer(rest);
