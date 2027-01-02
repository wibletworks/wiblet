// Who may look at the draft website. It asks with every page, picture and script, so what it heard is good for a few seconds, unless someone goes before then.
import type { Access } from './access.ts'
import type { Guests } from './guests.ts'
import type { People } from './people.ts'

const LASTS = 5000
const AGENT = 'agent-'
/** An agent opens it in a browser too, with the link in deploys. */
export const asAgent = (id: string) => AGENT + id

export function openDraftDoor({ people, access, guests }: { guests: Pick<Guests, 'isGuest' | 'knows'>; people: Pick<People, 'stays'>; access: Pick<Access, 'find'> }) {
  const heard = new Map<string, { at: number; answer: Promise<boolean> }>()
  return {
    /** Whether whoever this was made for may still come in: someone who's signed in, by their session, a guest, or an agent that's still connected. */
    async knows(who: string) {
      if (guests.isGuest(who)) return guests.knows(who)
      const before = heard.get(who)
      if (before && Date.now() - before.at < LASTS) return before.answer
      if (heard.size > 1000) heard.clear()
      const answer = who.startsWith(AGENT) ? access.find(who.slice(AGENT.length)).then(Boolean) : people.stays(who)
      heard.set(who, { at: Date.now(), answer })
      // The next one asks again.
      answer.catch(() => heard.delete(who))
      return answer
    },
    /** Someone signed out or was removed, so nobody is known until it has asked again. */
    forget: () => heard.clear(),
  }
}
