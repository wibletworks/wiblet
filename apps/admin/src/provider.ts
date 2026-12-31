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

/** Microsoft's addresses that aren't one organisation's: nobody could sign in with the first two, and anybody at all with a personal account could with the others. */
const SHARED = /^\/(common|organizations|consumers|9188040d-6c67-4c5b-b112-36a304b66dad)(\/|$)/i

/** Asks the provider how it works. */
async function find({ issuer, clientId, clientSecret }: Provider) {
  const url = URL.parse(issuer)
  if (!url || (url.protocol !== 'https:' && !(url.protocol === 'http:' && isHere(url)))) throw new Problem('invalid', 'The provider’s address has to start with https://.')
  const ask = (at: string) => oidc.discovery(new URL(at), clientId, clientSecret, undefined, { timeout: 10, ...(isHere(url) && { execute: [oidc.allowInsecureRequests] }) })
  try {
    // Some addresses end with a / and some don't, and the provider minds which.
    return await ask(url.href).catch((error: unknown) => ask(url.href.endsWith('/') ? url.href.replace(/\/+$/, '') : `${url.href}/`).catch(() => { throw error }))
  } catch (error) {
    throw new Problem('invalid', `Wiblet couldn’t read the provider’s settings. Check the address. ${(error as Error).message} It looked at ${url.href.replace(/\/?$/, '/')}.well-known/openid-configuration`)
  }
}

/** What the provider says is wrong, in its own code for it. GitLab sends a challenge whatever's wrong, so what counts is what the challenge says, and then the answer. */
async function whyNot(error: unknown): Promise<unknown> {
  if (error instanceof oidc.ResponseBodyError) return error.error
  if (!(error instanceof oidc.WWWAuthenticateChallengeError)) return
  const said = error.cause.find(({ parameters }) => parameters.error)?.parameters.error ?? (await error.response.json().catch(() => undefined) as { error?: unknown } | undefined)?.error
  return said ?? (error.status === 401 ? 'invalid_client' : undefined)
}

/** Whether it takes the client ID and the secret. It's asked with a code that can't be right, and most say first that they don't know who's asking. */
async function introduce(config: oidc.Configuration, { name }: Provider, back: string) {
  try { await oidc.genericGrantRequest(config, 'authorization_code', { code: 'wiblet-is-checking', redirect_uri: back, code_verifier: oidc.randomPKCECodeVerifier() }) } catch (error) {
    // Keycloak says the second one for a wrong secret. Either way, a real code wouldn't get anyone in.
    if (['invalid_client', 'unauthorized_client'].includes(await whyNot(error) as string)) throw new Problem('invalid', `${name} doesn’t take that client ID with that client secret. Copy both again, and nothing is saved until then.`)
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
    /** Tries what can be tried before anyone signs in, and gives a provider back with the address that it goes by itself. */
    async check(provider: Provider, back: string): Promise<Provider> {
      const at = URL.parse(provider.issuer)
      if (at?.hostname === 'login.microsoftonline.com' && SHARED.test(at.pathname)) throw new Problem('invalid', 'That address isn’t for one organisation at Microsoft, and Wiblet needs the one that’s yours. Put your tenant ID in it, such as https://login.microsoftonline.com/your-tenant-id/v2.0. It’s on the overview page of Microsoft Entra.')
      const config = await find(provider)
      await introduce(config, provider, back)
      // Whoever saves it again may have changed something over there.
      known = undefined
      return { ...provider, issuer: config.serverMetadata().issuer }
    },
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
        return { invite: trip.invite, me: trip.me, to: trip.to, claims: { issuer: iss, subject: sub, name: text(about.name) ?? text(about.preferred_username), email: text(about.email) } }
      } catch (error) {
        if (error instanceof oidc.AuthorizationResponseError && error.error === 'access_denied') throw new Problem('signed_out', `${provider.name} didn’t let you in.`)
        console.error(error)
        // It may work another way since it was last asked, such as with another kind of key.
        known = undefined
        throw new Problem('signed_out', `Signing in with ${provider.name} didn’t work. Try once more. If it still doesn’t, Wiblet’s terminal shows more.`)
      }
    },
  }
}
