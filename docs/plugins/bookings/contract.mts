// Design inputs for public SDK review only. No registration, host imports or handlers.
type Ref = string
type Revision = number
type Page = { cursor?: string; limit: number }
type Target = { ref: Ref; revision: Revision }
type Slot = Target & { entry: Ref; start: string; end: string; zone: string }
type Window = { entry: Ref; from: string; until: string }
type Command = Target & { key: string }
type Reviewed = Command & { plan: Ref; approval: Ref }
type Receipt = Target & { receipt: Ref; replayed: boolean }
type Held = Receipt & { state: 'held'; expires: string }
type Confirmed = Receipt & { state: 'confirmed' }
type Cancelled = Receipt & { state: 'cancelled' }
type Expired = Target & { state: 'expired' }
type Summary = Target & { slot: Ref; state: (Held | Confirmed | Cancelled | Expired)['state'] }
type Rows<T> = { rows: T[]; next?: string }
type Snapshot = { stage: Ref; asOf: string }
type Calendar = Snapshot & Rows<Summary> & { slots: (Slot & { capacity?: number })[] }
type Failure = { error: 'denied' | 'unavailable' | 'stale' | 'full' | 'key-conflict' | 'invalid' }
type Unknown = { error: 'outcome-unknown' }
type Operation<I, O> = { input: I; result: O | Failure | (I extends Command ? Unknown : never) }

export type Proposal = {
  'bookings.slots': Operation<Window & Page, Rows<Slot>>
  'bookings.mine': Operation<Page & { ref?: Ref }, Snapshot & Rows<Summary>>
  'bookings.hold': Operation<Command & { units: number }, Held>
  'bookings.confirm': Operation<Command, Confirmed>
  'bookings.cancel-own': Operation<Command, Cancelled>
  'bookings.calendar': Operation<Window & Page, Calendar>
  'bookings.capacity': Operation<Reviewed & { capacity: number }, Receipt>
  'bookings.cancel': Operation<Reviewed, Cancelled>
  'bookings.export': Operation<Reviewed & { columns: (keyof Summary)[] }, Receipt & { download: Ref }>
  'bookings.erase': Operation<Reviewed, Receipt>
}

const visitor = ['website', 'memberAPI'] as const
const management = ['UI', 'API', 'CLI', 'MCP'] as const
// Generic capability requested from a future public SDK. No implementation here.
export const requires = { capability: 'storage.atomic-intervals', major: 1, required: true } as const
function descriptor(realm: 'member' | 'staff', right: string, label: string,
  surfaces: typeof visitor | typeof management) {
  return { major: 1, status: 'proposed', realm, right, label, surfaces } as const
}
export const inventory = {
  'bookings.slots': descriptor('member', 'slots', 'Find times', visitor),
  'bookings.mine': descriptor('member', 'own-read', 'My bookings', visitor),
  'bookings.hold': descriptor('member', 'own-hold', 'Hold places', visitor),
  'bookings.confirm': descriptor('member', 'own-confirm', 'Confirm hold', visitor),
  'bookings.cancel-own': descriptor('member', 'own-cancel', 'Cancel mine', visitor),
  'bookings.calendar': descriptor('staff', 'read', 'Calendar and list', management),
  'bookings.capacity': descriptor('staff', 'capacity', 'Change slot capacity', management),
  'bookings.cancel': descriptor('staff', 'cancel', 'Cancel selected booking', management),
  'bookings.export': descriptor('staff', 'export', 'Export selection', management),
  'bookings.erase': descriptor('staff', 'erase', 'Erase eligible personal data', management),
} satisfies Record<keyof Proposal, ReturnType<typeof descriptor>>

// Closed shapes for decoded JSON fixtures. The host still owns authorization and policy.
type Check = (value: unknown) => boolean
const token: Check = v => typeof v === 'string' && /^[A-Za-z0-9._~-]{1,256}$/.test(v)
const positive: Check = v => typeof v === 'number' && Number.isSafeInteger(v) && v > 0
const instant: Check = v => typeof v === 'string' && v.length === 24 &&
  Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === v
const columns: Check = v => Array.isArray(v) && v.length > 0 && v.length <= 4 &&
  new Set(v).size === v.length && v.every(c => ['ref', 'revision', 'slot', 'state'].includes(c))
const page = { cursor: token, limit: (v: unknown) => positive(v) && Number(v) <= 50 }
const windowPage = { ...page, entry: token, from: instant, until: instant }
const command = { ref: token, revision: positive, key: token }
const reviewed = { ...command, approval: token, plan: token }
type Schemas = { [K in keyof Proposal]: Record<keyof Proposal[K]['input'], Check> }
const schemas = {
  'bookings.slots': windowPage,
  'bookings.mine': { ...page, ref: token },
  'bookings.hold': { ...command, units: positive },
  'bookings.confirm': command,
  'bookings.cancel-own': command,
  'bookings.calendar': windowPage,
  'bookings.capacity': { ...reviewed, capacity: positive },
  'bookings.cancel': reviewed,
  'bookings.export': { ...reviewed, columns },
  'bookings.erase': reviewed,
} satisfies Schemas

export function validInput(id: string, input: unknown): boolean {
  if (!Object.hasOwn(schemas, id) || !input || typeof input !== 'object' ||
      Object.getPrototypeOf(input) !== Object.prototype) return false
  const schema = schemas[id as keyof Proposal]
  if (Reflect.ownKeys(input).some(k => !Object.hasOwn(schema, k))) return false
  const data = input as Record<string, unknown>
  for (const [key, check] of Object.entries(schema)) {
    if (!Object.hasOwn(data, key)) {
      if (key === 'cursor' || (id === 'bookings.mine' && key === 'ref')) continue
      return false
    }
    if (!check(data[key])) return false
  }
  return !('from' in schema) || String(data.from) < String(data.until)
}
