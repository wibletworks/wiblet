/** Minimal MCP stdio boundary. Authority is deliberately unavailable until the host supplies a trusted identity binding. */
import { createInterface } from 'node:readline';

const tool = {
  name: 'core_entry_set_field_v1',
  description: 'Set one scalar field on an authorised shared draft. Requires a trusted server identity binding.',
  inputSchema: { type: 'object', additionalProperties: false, required: ['draftId', 'field', 'value', 'baseRevision', 'operationId'], properties: {
    draftId: { type: 'string' }, field: { type: 'string' }, value: { type: ['string', 'number', 'boolean', 'null'] }, baseRevision: { type: 'integer', minimum: 0 }, operationId: { type: 'string' },
  } },
};

const line = createInterface({ input: process.stdin, crlfDelay: Infinity });
for await (const raw of line) {
  let req: any;
  try { req = JSON.parse(raw); } catch { continue; }
  if (req?.jsonrpc !== '2.0') continue;
  const respond = (result: unknown) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: req.id, result })}\n`);
  if (req.method === 'initialize') respond({ protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'wiblet', version: '0.1.0' } });
  else if (req.method === 'ping') respond({});
  else if (req.method === 'tools/list') respond({ tools: [tool] });
  else if (req.method === 'tools/call') {
    if (req.params?.name !== tool.name) respond({ isError: true, content: [{ type: 'text', text: 'unknown-tool' }] });
    else respond({ isError: true, content: [{ type: 'text', text: 'authority-unavailable' }] });
  } else if (req.id !== undefined) process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: req.id, error: { code: -32601, message: 'Method not found' } })}\n`);
}
