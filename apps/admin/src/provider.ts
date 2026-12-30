// Signing in with an account from somewhere else, over OpenID Connect. openid-client does the protocol, and people.ts decides who may come in.
import { randomBytes } from 'node:crypto'
import * as oidc from 'openid-client'
import type { Claims, Provider } from './people.ts'
import { Problem } from './problem.ts'

/** How long someone has to sign in over there. */
const LASTS = 10 * 60_000
/** What someone was doing when they went to sign in: using an invite, or connecting the account they have here. */
interface Trip { state: string; nonce: string; verifier: string; back: string; until: number; invite?: string | undefined; me?: string | undefined; /** Where to go in the admin once they're in. */ to?: string | undefined }

const isHere = (url: URL) => /^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname)

/** Asks the provider how it works. This is also how a new one is tried before it's saved. */
async function find({ issuer, clientId, clientSecret }: Provider) {
  const url = URL.parse(issuer)
  if (!url || (url.protocol !== 'https:' && !(url.protocol === 'http:' && isHere(url)))) throw new Problem('invalid', 'The provider’s address has to start with https://.')
  const ask = (at: string) => oidc.discovery(new URL(at), clientId, clientSecret, undefined, { timeout: 10, ...(isHere(url) && { execute: [oidc.allowInsecureRequests] }) })
  try {
    // Some addresses end with a / and some don't, and the provider minds which.
    return await ask(url.href).catch((error: unknown) => { if (url.href.endsWith('/')) throw error; return ask(`${url.href}/`).catch(() => { throw error }) })
  } catch (error) {
    throw new Problem('invalid', `Wiblet couldn’t read the provider’s settings from ${url.href.replace(/\/?$/, '/')}.well-known/openid-configuration. Check the address. ${(error as Error).message}`)
  }
}

export function openProvider(saved: () => Promise<Provider | undefined>) {
  const trips = new Map<string, Trip>()
  let known: { key: string; config: Promise<oidc.Configuration> } | undefined
  const current = async () => {
    const provider = await saved()
    if (!provider) throw new Problem('invalid', 'This Wiblet has no other account to sign in with.')
    const key = JSON.stringify([provider.issuer, provider.clientId, provider.clientSecret])
    if (known?.key !== key) known = { key, config: find(provider) }
    const mine = known
    // Next time it asks again, because the provider may only have been off for a moment.
    mine.config.catch(() => { if (known === mine) known = undefined })
    return { provider, config: mine.config }
  }

  return {
    /** Tries a provider, and gives it back with the address that it goes by itself. */
    check: async (provider: Provider): Promise<Provider> => ({ ...provider, issuer: (await find(provider)).serverMetadata().issuer }),
    /** Where to send someone to sign in, and what to remember in their browser until they're back. */
    async leave(back: string, why: Pick<Trip, 'invite' | 'me' | 'to'>) {
      const config = await (await current()).config
      const trip: Trip = { state: oidc.randomState(), nonce: oidc.randomNonce(), verifier: oidc.randomPKCECodeVerifier(), back, until: Date.now() + LASTS, ...why }
      for (const [id, { until }] of trips) if (until < Date.now()) trips.delete(id)
      if (trips.size > 10_000) trips.clear()
      const id = randomBytes(32).toString('base64url')
      trips.set(id, trip)
      const url = oidc.buildAuthorizationUrl(config, { redirect_uri: back, scope: 'openid profile email', state: trip.state, nonce: trip.nonce, code_challenge: await oidc.calculatePKCECodeChallenge(trip.verifier), code_challenge_method: 'S256' })
      return { id, url: url.href }
    },
    /** Takes in what the provider says about someone who's back. It works once, and only in the browser that they left from. */
    async arrive(id: string | undefined, query: string): Promise<{ claims: Claims } & Pick<Trip, 'invite' | 'me' | 'to'>> {
      const trip = id ? trips.get(id) : undefined
      if (id) trips.delete(id)
      if (!trip || trip.until < Date.now()) throw new Problem('signed_out', 'That took too long, or it started in another browser. Try again.')
      const { provider, config: asked } = await current()
      const config = await asked
      try {
        const tokens = await oidc.authorizationCodeGrant(config, new URL(trip.back + query), { expectedState: trip.state, expectedNonce: trip.nonce, pkceCodeVerifier: trip.verifier, idTokenExpected: true })
        const { iss, sub, ...token } = tokens.claims()!
        // Some providers only say who it is when they're asked.
        const more = token.email === undefined && config.serverMetadata().userinfo_endpoint ? await oidc.fetchUserInfo(config, tokens.access_token, sub) : {}
        const about = { ...more, ...token } as Record<string, unknown>
        const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : undefined)
        return { invite: trip.invite, me: trip.me, to: trip.to, claims: { issuer: iss, subject: sub, name: text(about.name) ?? text(about.preferred_username), email: text(about.email), verified: about.email_verified === true } }
      } catch (error) {
        if (error instanceof oidc.AuthorizationResponseError && error.error === 'access_denied') throw new Problem('signed_out', `${provider.name} didn’t let you in.`)
        console.error(error)
        throw new Problem('signed_out', `Signing in with ${provider.name} didn’t work. Wiblet’s terminal shows more.`)
      }
    },
  }
}
