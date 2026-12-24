/** One MCP server on standard input and output. Nothing connects it to a Wiblet server yet, so it refuses every call. */
import { createInterface } from 'node:readline';
import { mcpHandler } from './handler.ts';

const handle = mcpHandler();
for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
  const said = await handle(line);
  if (said) process.stdout.write(`${said}\n`);
}
