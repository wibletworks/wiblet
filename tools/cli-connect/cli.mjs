#!/usr/bin/env node
if (process.versions.node.split('.')[0] !== '24') {
  console.error('Use Node 24.');
  process.exit(2);
}
const [sdk, { connect }] = await Promise.all([import('@modelcontextprotocol/client'), import('./connect.mjs')]);
// The first Ctrl+C ends a sign-in tidily. A second one stops at once.
const stop = new AbortController();
process.once('SIGINT', () => stop.abort());
process.exitCode = await connect(process.argv.slice(2), { sdk, signal: stop.signal,
  out: line => console.log(line), say: line => console.error(line) });
