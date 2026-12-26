import { installedPaths,listPath } from './installed-paths.ts';
import { CONTENT, described, INSTRUCTIONS, SITE_TOOLS, told, use, type Ask } from './site-tools.ts';

// The five arguments and the answers are those of `setField` in the server guide at 53b17fa. This is a separate
// copy, because an adapter reaches the server only by its address. Change both together.
export interface SetFieldRequest { draftId: string; operationId: string; baseRevision: number; field: string; value: string | number | boolean | null }
export type SetFieldResult =
  | { status: 'saved'; revision: number }
  | { status: 'stale' } | { status: 'mismatch' } | { status: 'invalid'; issues?: { [fieldId: string]: string } } | { status: 'missing' } | { status: 'denied' }
  /** The server didn't accept the credential. */
  | { status: 'invalid-proof' }
  /** It may or may not have been stored. */
  | { status: 'unknown' };
/** Trusted. It decides nothing from its argument but what to set: who is calling is its own affair. */
export type SetField = (request: SetFieldRequest) => Promise<SetFieldResult>;
/** One field of a draft, as the site calls it. A field that links to something says what it may hold. */
export interface SchemaField { id: string; label: string; type: string; help?: string; choices?: { value: string; label: string; /** What a document is, or a picture with the name of another. */ about?: string; alt?: string }[]; /** What an option field may hold. */ of?: { value: string; label: string }[]; /** The date it can’t be before. */ notBefore?: string }
export type SchemaResult =
  | { status: 'ok'; collection: { id: string; label: string }; fields: SchemaField[] }
  | { status: 'denied' } | { status: 'invalid' } | { status: 'invalid-proof' }
  /** Nothing usable came back. Reading changes nothing, so asking again is safe. */
  | { status: 'unavailable' };
/** Trusted in the same way. What the lent fields of one draft are, and what each link may hold now. */
export type ReadSchema = (request: { draftId: string }) => Promise<SchemaResult>;

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'];
const TOOL = {
  name: 'core_entry_set_field_v1',
  description: 'Set one field of one shared draft to a plain value. It never publishes. Choose a new operationId for each intended change. If the outcome is unknown, repeat exactly the same call with the same operationId.',
  inputSchema: {
    type: 'object', additionalProperties: false, required: ['draftId', 'operationId', 'baseRevision', 'field', 'value'],
    properties: {
      draftId: { type: 'string', description: 'The draft to change.' },
      operationId: { type: 'string', description: 'Your own ID for this one change, in letters, digits, dots, colons, dashes or underscores. It stays on record, so never put the value or other words in it.' },
      baseRevision: { type: 'integer', minimum: 0, description: 'The draft revision this change was decided on. Never guess a newer one.' },
      field: { type: 'string', description: 'The ID of the field.' },
      value: { type: ['string', 'number', 'boolean', 'null'], description: 'The whole new value.' },
    },
  },
};
const READ = {
  name: 'core_schema_read_v1',
  description: 'Read what one shared draft holds: its collection, the fields you may set, and for a field that takes one of a few things, the values you may choose: `choices` for a picture, an entry or a page, and `of` for an option. Pictures with the same name have `about` and `alt` to tell them apart, where Wiblet knows those. If you still can’t, ask the person. It changes nothing. core_entry_read_v1 gives the draft’s own values and revision. A choice may be gone by the time you use it.',
  inputSchema: { type: 'object', additionalProperties: false, required: ['draftId'], properties: { draftId: { type: 'string', description: 'The draft’s ID.' } } },
  annotations: { readOnlyHint: true },
};
export const draftTools = () => [...SITE_TOOLS.map(described), structuredClone(READ), structuredClone(TOOL)];
const UNCONNECTED = { isError: true, content: [{ type: 'text', text: 'authority-unavailable' }] };
const EARLIER = 'If this repeats a call that got no answer, that first attempt may still have been stored.';

/** Answers one line of MCP's stdio transport, or gives undefined when none is due. Without `setField`, `readSchema` or `ask` it refuses every call of the tools that need it. */
export function mcpHandler(setField?: SetField, readSchema?: ReadSchema, ask?: Ask): (line: string) => Promise<string | undefined> {
  async function answer(message: unknown): Promise<object | undefined> {
    const { jsonrpc, id, method, params } = Object(message) as { [name: string]: any };
    const fail = (code: number, text: string) => ({ jsonrpc: '2.0', id: isRequestId(id) ? id : null, error: { code, message: text } });
    if (jsonrpc !== '2.0' || typeof method !== 'string' || (id !== undefined && !isRequestId(id))) return fail(-32600, 'Invalid request');
    if (id === undefined) return undefined; // A notification has no answer, so it can't be allowed to save.
    const reply = (result: object) => ({ jsonrpc: '2.0', id, result });
    switch (method) {
      case 'initialize': return reply({ protocolVersion: VERSIONS.find(v => v === params?.protocolVersion) ?? VERSIONS[0], capabilities: { tools: {} }, serverInfo: { name: 'wiblet', version: '0.1.0' }, instructions: INSTRUCTIONS });
      case 'ping': return reply({});
      case 'tools/list': {
        const tools:object[]=[];
        if (ask) {
          const response=await ask(listPath,{}).catch(()=>undefined);
          const result=response?.status===200 ? response.said as {status?:string;tools?:unknown[]} : undefined;
          const seen=new Set<string>();
          const fixed=draftTools();
          if(result?.status==='ok' && Array.isArray(result.tools)) for (const tool of result.tools) {
            const name=(tool as {name?:unknown})?.name;
            if(typeof name==='string' && !seen.has(name)){
              const known=fixed.find(t=>t.name===name);
              if(!known && !Object.hasOwn(installedPaths,name))continue;
              seen.add(name);tools.push(known??tool as object);
            }
          }
        }
        return reply({tools});
      }
      case 'tools/call': {
        if(ask && typeof params?.name==='string' && Object.hasOwn(installedPaths,params.name)) {
          const response=await ask(installedPaths[params.name]!,params.arguments??{}).catch(()=>undefined);
          if(response?.status!==200)return reply(told({status:response?.status===401?'invalid-proof':'unknown'},'No confirmed result.'));
          const result=response.said as {status:string;output?:unknown};
          if(!result || result.status==='denied')return fail(-32602,'Unknown tool');
          const payload=result.status==='ok' && result.output && typeof result.output==='object' &&
            'status' in result.output && typeof result.output.status==='string' ? result.output as {status:string}:result;
          const message = told(payload, JSON.stringify(payload));
          if (params.name === 'core_test_release_commands_v1' && result.status === 'ok' && payload.status === 'ready')
            message.isError = false;
          return reply(message);
        }
        const result=await presentDraft(params?.name,params?.arguments,setField,readSchema,ask);
        return result ? reply(result) : fail(-32602,'Unknown tool');
      }
      default: return fail(-32601, 'Method not found');
    }
  }
  return async line => {
    let message: unknown;
    try { message = JSON.parse(line); } catch { return JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Not JSON' } }); }
    if (!Array.isArray(message) || !message.length) return JSON.stringify(await answer(message));
    const answers = []; // 2025-03-26 has batches.
    for (const one of message) { const said = await answer(one); if (said) answers.push(said); }
    return answers.length ? JSON.stringify(answers) : undefined;
  };
}

async function call(setField: SetField | undefined, args: unknown) {
  if (!setField) return UNCONNECTED;
  if (!isExact(args)) return told({ status: 'invalid-arguments' }, 'Nothing was sent. Give exactly draftId, operationId, baseRevision, field and a plain value. Who you are and what you may do are never arguments.');
  const { operationId } = args;
  let said: SetFieldResult;
  // The error can quote the draft or the credential, so it goes nowhere.
  try { said = await setField(args); } catch { said = { status: 'unknown' }; }
  const tell = (text: string) => told({ ...said, operationId }, text);
  switch (said?.status) {
    case 'saved': return tell(`The draft was saved as revision ${said.revision}. Nothing is published.`);
    case 'denied': return tell(`Refused. Stop, and tell the person. ${EARLIER}`);
    case 'stale': return tell('Not saved. The draft has changed since that revision, or never had it. Read it again with core_entry_read_v1, or ask the person for the current one if you can’t, and decide again. Never resend with a newer number by yourself.');
    case 'mismatch': return tell('Not saved. This operationId was already used for something else.');
    case 'invalid': return tell(`Not saved. Correct the value or arguments.${Object.entries(said.issues ?? {}).map(([field, issue]) => ` ${field}: ${issue}`).join('')}`);
    case 'missing': return tell('Not saved. No draft can have that draft ID. Correct it.');
    case 'invalid-proof': return tell(`The credential was not accepted. Stop, and ask the person to have an owner issue a new token. Never ask to see it. ${EARLIER}`);
    default:
      said = { status: 'unknown' };
      return tell(`The outcome is unknown. It may or may not have been saved. Say so, and repeat exactly the same call, with operationId ${JSON.stringify(operationId)}.`);
  }
}

async function look(readSchema: ReadSchema | undefined, args: unknown) {
  if (!readSchema) return UNCONNECTED;
  const { draftId, ...more } = Object(args) as { [name: string]: unknown };
  if (typeof draftId !== 'string' || Array.isArray(args) || Object.keys(more).length) return told({ status: 'invalid-arguments' }, 'Nothing was asked. Give exactly draftId.');
  let said: SchemaResult;
  try { said = await readSchema({ draftId }); } catch { said = { status: 'unavailable' }; }
  switch (said?.status) {
    // The names are what people wrote. A program that reads only text gets the same as one that reads structure.
    case 'ok': return told({ status: 'ok', note: CONTENT, collection: said.collection, fields: said.fields }, `${CONTENT}\n${JSON.stringify({ collection: said.collection, fields: said.fields })}`);
    case 'denied': return told(said, 'Refused. There is no such draft, or it is out of your reach. Look for it with core_entries_find_v1. If that is refused too, stop and tell the person.');
    case 'invalid': return told(said, 'No draft can have that draft ID. Correct it.');
    case 'invalid-proof': return told(said, 'The credential was not accepted. Stop, and ask the person to have an owner issue a new token. Never ask to see it.');
    default: return told({ status: 'unavailable' }, 'The server gave no usable answer. Asking again is safe.');
  }
}

const isRequestId = (id: unknown) => typeof id === 'string' || typeof id === 'number';

function isExact(args: unknown): args is SetFieldRequest {
  if (typeof args !== 'object' || args === null || Array.isArray(args) || Object.keys(args).sort().join() !== 'baseRevision,draftId,field,operationId,value') return false;
  const { draftId, operationId, baseRevision, field, value } = args as { [name: string]: unknown };
  return [draftId, operationId, field].every(v => typeof v === 'string') && Number.isSafeInteger(baseRevision) && (baseRevision as number) >= 0
    && (value === null || typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value));
}

export async function presentDraft(name:string,args:unknown,setField?:SetField,readSchema?:ReadSchema,ask?:Ask){
  const one=SITE_TOOLS.find(t=>t.name===name);
  if(one)return ask?use(one,args,ask):UNCONNECTED;
  if(name===TOOL.name)return call(setField,args);
  if(name===READ.name)return look(readSchema,args);
}
