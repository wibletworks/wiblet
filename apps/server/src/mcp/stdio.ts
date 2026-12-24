/** One MCP server on standard input and output, for one agent of one Wiblet server on this computer. */
import { createInterface } from 'node:readline';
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
for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
  const said = await handle(line);
  if (said) process.stdout.write(`${said}\n`);
}
