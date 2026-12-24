/** One MCP server on standard input and output, for one agent of one Wiblet server on this computer. */
import { mcpHandler, type SetField } from './handler.ts';
import { httpSetField, readToken } from './transport.ts';

/** Undefined unless everything is right. The program then still answers, and refuses every call. */
function connect({ WIBLET_AGENT_PORT: port = '', WIBLET_AGENT_TOKEN_FILE: path }: NodeJS.ProcessEnv): SetField | undefined {
  try {
    if (!port || !path) throw new Error('set WIBLET_AGENT_PORT and WIBLET_AGENT_TOKEN_FILE');
    if (!/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535) throw new Error('WIBLET_AGENT_PORT must be a port number');
    return httpSetField({ port: Number(port), token: readToken(path) });
  } catch (error) {
    // For the person setting this up. Never what was in either setting.
    console.error(`Not connected: ${(error as Error).message}`);
  }
}

const handle = mcpHandler(connect(process.env));
async function answer(line: string) {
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
