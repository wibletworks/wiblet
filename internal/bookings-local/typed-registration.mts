// Offline SDK candidate. Only trusted host bindings can supply executable services.
type Contract = Record<string, { input: object; result: object }>
type Surface = 'UI' | 'API' | 'CLI' | 'MCP' | 'website' | 'memberAPI'
type Id<C> = Extract<keyof C, string>
type Schema = { properties: Record<string, object>; required: readonly string[] }
type Effect = 'read' | 'write' | 'disclosure' | 'erase'
export type Definition<I extends object> = {
  major: number; label: string; right: string; realm: 'staff' | 'member'
  surfaces: readonly Surface[]; effect: Effect
  schema: Schema & { properties: { [K in keyof I]: object } }
}
export type Definitions<C extends Contract> = { [K in Id<C>]: Definition<C[K]['input']> }
type Host<C extends Contract, Tx> = {
  hold<T>(run: (tx: Tx) => T): T
  allows(tx: Tx, id: Id<C>, surface: Surface): boolean
  validate(id: Id<C>, data: unknown): boolean
  execute<K extends Id<C>>(tx: Tx, id: K, data: C[K]['input']): C[K]['result']
}
const denied = { error: 'denied' } as const
const invalid = { error: 'invalid' } as const
class Revoked extends Error {}

export function register<C extends Contract, Tx>(definitions: Definitions<C>, host: Host<C, Tx>) {
  const spec = structuredClone(definitions)
  const ids = Object.keys(spec) as Id<C>[]
  const tools = new Map<string, Id<C>>()
  for (const id of ids) {
    const d = spec[id]
    const name = id.replaceAll('.', '_').replaceAll('-', '_') + '_v' + d.major
    if (!/^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/.test(id) || name.length > 64 || tools.has(name) ||
        !Number.isSafeInteger(d.major) || d.major < 1 || !d.right || !d.surfaces.length ||
        !['member', 'staff'].includes(d.realm) ||
        d.surfaces.some(s => !(d.realm === 'member' ? ['website','memberAPI'] : ['UI','API','CLI','MCP']).includes(s)) ||
        !d.schema.required.every(k => Object.hasOwn(d.schema.properties, k))) throw Error('Invalid registration')
    tools.set(name, id)
  }
  const visible = (tx: Tx, id: Id<C>, surface: Surface) =>
    spec[id].surfaces.includes(surface) && host.allows(tx, id, surface)
  function list(surface: Surface) {
    return host.hold(tx => [...tools].filter(([, id]) => visible(tx, id, surface)).map(([name, id]) => {
      const d = spec[id]
      return { id, name, major: d.major, description: d.label, effect: d.effect,
        inputSchema: { type: 'object', additionalProperties: false, ...structuredClone(d.schema) } }
    }))
  }
  function call<K extends Id<C>>(surface: Surface, id: K, major: number, data: C[K]['input']) {
    if (!Object.hasOwn(spec, id) || major !== spec[id].major) return denied
    try {
      return host.hold(tx => {
        if (!visible(tx, id, surface)) return denied
        if (!host.validate(id, data)) return invalid
        const result = host.execute(tx, id, data)
        if (!visible(tx, id, surface)) throw new Revoked()
        return result
      })
    } catch (error) {
      if (error instanceof Revoked) return denied
      throw error
    }
  }
  function mcp(name: string, args: unknown) {
    const id = tools.get(name)
    // Decoded JSON is validated inside the same authority boundary as all other calls.
    const result = id ? call('MCP', id, spec[id].major, args as C[typeof id]['input']) : denied
    return { isError: 'error' in result, structuredContent: result,
      content: [{ type: 'text', text: JSON.stringify(result) }] }
  }
  return Object.freeze({ list, call, mcp })
}
