// People who may look at the draft website and nothing else. Each has a code to type on its sign-in page. They have no account, so they can't open the admin.
import { createHash, randomInt, randomUUID } from 'node:crypto'
import { Problem } from './problem.ts'
import type { Store } from './store.ts'

export interface GuestRow {
  id: string
  name: string
  madeBy: string
  madeAt: string
  /** The code works until then. Without it, until someone removes them. */
  until?: string
  /** Their time is over, and their code starts working again if they get more. */
  ended?: true
  lastSeen?: string
}
interface Guest extends Omit<GuestRow, 'ended'> {
  /** Enough to know the code again, and not the code. */
  code: string
  /** What the draft website knows them by. A new code comes with another one, which is the end of whoever came in with the old one. It says nothing about the code, because it's in addresses. */
  pass: string
}

const DAY = 24 * 60 * 60_000
/** How long a guest may look, if nobody says, in days. */
export const GUEST_DAYS = 30
/** Nothing that looks or sounds like another one when someone reads it out, and no vowels, so that no code is a word. */
const LETTERS = 'CDFGHJKMNPQRTVWXYZ234679'
// There are 24 to the power of 12 of these. Someone who tried a thousand a second would need tens of thousands of years to come across one of even ten guests, so wrong tries don't have to lock anyone out.
const newCode = () => Array.from({ length: 12 }, () => LETTERS[randomInt(LETTERS.length)]).join('')
const spaced = (code: string) => code.replace(/(.{4})(?=.)/g, '$1-')
/** However they typed it: small letters, spaces or no dashes. */
const digest = (code: string) => createHash('sha256').update(code.toUpperCase().replace(/[^A-Z0-9]/g, '')).digest('hex')

const GUEST = 'guest-'
const isOver = ({ until }: GuestRow) => !!until && Date.parse(until) <= Date.now()
const row = ({ code: _, pass: __, ...guest }: Guest): GuestRow => ({ ...guest, ...(isOver(guest) && { ended: true }) })

export function openGuests(store: Pick<Store, 'kept' | 'keep' | 'saved'>) {
  const all = () => store.kept<Guest[]>('guests') ?? []
  const nameFrom = (given: string) => { const name = given.trim(); if (!name || name.length > 60) throw new Problem('invalid', 'Give a name, up to 60 letters.'); return name }
  const untilFrom = (days: number | null) => (days === null ? {} : { until: new Date(Date.now() + days * DAY).toISOString() })
  const find = (id: string) => { const found = all().find((one) => one.id === id); if (!found) throw new Problem('not_found', 'That guest has already been removed.'); return found }
  async function put(guest: Guest) {
    store.keep('guests', all().some(({ id }) => id === guest.id) ? all().map((one) => (one.id === guest.id ? guest : one)) : [...all(), guest])
    await store.saved()
    return row(guest)
  }
  return {
    list: () => all().map(row),
    /** Their code is only ever shown now. Without days, they may look until they're removed. */
    async add(name: string, by: string, days: number | null) {
      const code = newCode()
      const guest = await put({ id: randomUUID(), name: nameFrom(name), madeBy: by, madeAt: new Date().toISOString(), ...untilFrom(days), code: digest(code), pass: GUEST + randomUUID() })
      return { guest, code: spaced(code) }
    },
    change(id: string, { name, days }: { name?: string | undefined; days?: number | null | undefined }) {
      const { until, ...guest } = find(id)
      return put({ ...guest, ...(name !== undefined && { name: nameFrom(name) }), ...(days !== undefined ? untilFrom(days) : until && { until }) })
    },
    async newCode(id: string) {
      const code = newCode()
      return { guest: await put({ ...find(id), code: digest(code), pass: GUEST + randomUUID() }), code: spaced(code) }
    },
    async remove(id: string) {
      const { name } = find(id)
      store.keep('guests', all().filter((one) => one.id !== id))
      await store.saved()
      return name
    },
    /** What lets someone with this code in. */
    enter(code: string) {
      const given = digest(code)
      const found = all().find((one) => one.code === given)
      if (!found || isOver(found)) throw new Problem('not_allowed', 'That code doesn’t work. Check it, or ask whoever gave it to you for a new one.')
      return found.pass
    },
    isGuest: (who: string) => who.startsWith(GUEST),
    /** Whether they may still look. */
    knows(who: string) {
      const found = all().find((one) => one.pass === who)
      if (!found || isOver(found)) return false
      if (!found.lastSeen || Date.now() - Date.parse(found.lastSeen) > 60_000) store.keep('guests', all().map((one) => (one === found ? { ...one, lastSeen: new Date().toISOString() } : one)))
      return true
    },
  }
}
export type Guests = ReturnType<typeof openGuests>
