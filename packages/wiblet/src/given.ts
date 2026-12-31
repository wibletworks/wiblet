// What people give a command: an address of an admin, and a name to make a folder or an address from. It needs nothing else of Wiblet's, so what starts a website can be small.

/** Something to say to the person, without a stack. */
export class ConnectProblem extends Error {}
/** Whether an address is on this computer. */
export const isHere = (url: URL) => ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)

export function addressFrom(given: string) {
  const url = URL.parse(/^[a-z]+:\/\//i.test(given) ? given : `https://${given}`)
  if (!url || !/^https?:$/.test(url.protocol)) throw new ConnectProblem(`“${given}” isn’t a web address. Give the one that you open Wiblet’s admin at, such as https://admin.example.com.`)
  if (url.protocol === 'http:' && !isHere(url)) throw new ConnectProblem('That address has to start with https://, because your access to it would travel in the open.')
  return url.origin
}

export const slugFrom = (title: string) => title.normalize('NFKD').replaceAll(/[\u0300-\u036f'’]/g, '').toLowerCase().replaceAll(/[^a-z0-9]+/g, '-').slice(0, 80).replaceAll(/^-+|-+$/g, '')
