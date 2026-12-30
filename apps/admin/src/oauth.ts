// Lets an agent sign in with OAuth, as MCP describes it: it opens the browser, and the person there says yes. oidc-provider does the protocol, and access.ts keeps what they said yes to.
import { createHash, generateKeyPairSync } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import Provider, { errors, interactionPolicy, type Adapter, type AdapterPayload } from 'oidc-provider'
import type { Database } from 'wiblet'
import { isLevel, LEVELS, reaches, STAYS, type Access, type AgentRow, type Level } from './access.ts'
import type { Me } from './people.ts'
import { Problem } from './problem.ts'

const HOUR = 60 * 60
const isHere = ({ hostname }: URL) => ['localhost', '127.0.0.1', '[::1]'].includes(hostname)
/** How many agents can be in the middle of signing in. */
const UNFINISHED = 500
/** What the approval screen says about an agent. */
export interface Asking { name: string; /** Where its description comes from, if that can be checked. */ from?: string; /** Where the browser goes afterwards. */ backTo: string; here: boolean; level: Level; /** What this person's others that signed in are called. */ others: string[] }

/** Whatever oidc-provider has to remember, in one table. What an agent sends as proof is only kept as a digest. */
function openStorage(ask: Database) {
  const proof = /Token$|^AuthorizationCode$/
  const now = () => Math.floor(Date.now() / 1000)
  const adapter = (model: string): Adapter => {
    const key = (id: string) => (proof.test(model) ? createHash('sha256').update(id).digest('hex') : id)
    const find = async (id: string) => {
      const [row] = await ask<{ says: AdapterPayload }>`SELECT says FROM oauth WHERE model = ${model} AND id = ${key(id)} AND (until IS NULL OR until > ${now()})`
      return row && { ...row.says, ...(proof.test(model) && { jti: id }) }
    }
    return {
      upsert: async (id, { jti, ...says }, lasts) => {
        await ask`DELETE FROM oauth WHERE until < ${now()}`
        // Anyone who can reach this can start signing an agent in. The ones that nobody finished are forgotten first.
        if (/^(Client|Interaction|Session)$/.test(model)) await ask`DELETE FROM oauth WHERE model = ${model} AND id IN (SELECT id FROM oauth one WHERE model = ${model} AND NOT EXISTS (SELECT FROM oauth WHERE model = 'Grant' AND client = one.id) ORDER BY made_at DESC, number DESC OFFSET ${UNFINISHED})`
        // The rest are forgotten the next day.
        if (model === 'Client') await ask`DELETE FROM oauth one WHERE model = 'Client' AND made_at < ${now() - 24 * HOUR} AND NOT EXISTS (SELECT FROM oauth WHERE model = 'Grant' AND client = one.id)`
        await ask`INSERT INTO oauth (model, id, says, agent, granted, client, made_at, until)
          VALUES (${model}, ${key(id)}, ${JSON.stringify(proof.test(model) ? says : { jti, ...says })}, ${says.accountId ?? null}, ${says.grantId ?? null}, ${says.clientId ?? null}, ${now()}, ${lasts ? now() + lasts : null})
          ON CONFLICT (model, id) DO UPDATE SET says = excluded.says, until = excluded.until`
      },
      find,
      findByUserCode: async () => undefined,
      findByUid: async (uid) => { const [row] = await ask<{ id: string }>`SELECT id FROM oauth WHERE model = ${model} AND says ->> 'uid' = ${uid}`; return row && find(row.id) },
      consume: async (id) => {
        // In one step, because the same one can come many times at once.
        const first = await ask`UPDATE oauth SET says = (says::jsonb || jsonb_build_object('consumed', ${now()}::bigint))::json WHERE model = ${model} AND id = ${key(id)} AND says ->> 'consumed' IS NULL RETURNING id`
        if (!first.length) throw new errors.InvalidGrant('it was used already')
      },
      destroy: async (id) => { await ask`DELETE FROM oauth WHERE model = ${model} AND id = ${key(id)}` },
      revokeByGrantId: async (id) => { await ask`DELETE FROM oauth WHERE granted = ${id}` },
    }
  }
  return adapter
}

/** Shown when there's no agent to go back to and say it to. */
const errorPage = (message: string) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Wiblet</title><style>:root{color-scheme:light dark}body{max-width:32em;margin:15vh auto;padding:0 24px;font:16px/1.5 system-ui}</style><h1>That agent can’t connect</h1><p>${message.replaceAll(/[&<>"]/g, (one) => `&#${one.charCodeAt(0)};`)}</p><p>Start again from the agent.</p>`

export function openOAuth(ask: Database, access: Access, prefix: string, secret: string, addressOf: (request: IncomingMessage) => string) {
  const adapter = openStorage(ask)
  // Nothing is signed with it, because Wiblet knows its own tokens. oidc-provider has to have one.
  const key = { ...generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' }), alg: 'ES256', use: 'sig' }

  function open(address: string) {
    const resource = `${address}/mcp`
    const policy = interactionPolicy.base()
    policy.clear()
    // A person says yes every time, whoever they were a moment ago.
    policy.add(new interactionPolicy.Prompt({ name: 'consent', requestable: true }, new interactionPolicy.Check('approval', 'someone has to approve it', 'interaction_required', ({ oidc }) => !oidc.result?.consent)))
    const provider = new Provider(address, {
      adapter,
      jwks: { keys: [key] },
      cookies: { keys: [createHash('sha256').update(`cookies ${secret}`).digest('hex')], names: { session: `${prefix}_agent`, interaction: `${prefix}_asking`, resume: `${prefix}_answer` } },
      // An agent stands for itself here. access.ts knows whose it is.
      findAccount: async (_, id) => (await access.find(id) ? { accountId: id, claims: () => ({ sub: id }) } : undefined),
      clientAuthMethods: ['none', 'client_secret_basic', 'client_secret_post'],
      // An agent on someone's computer listens on whichever port is free.
      clientDefaults: { application_type: 'native', id_token_signed_response_alg: 'ES256' },
      clientBasedCORS: () => false,
      responseTypes: ['code'],
      scopes: ['openid', 'offline_access', ...LEVELS],
      pkce: { required: () => true },
      features: {
        clientIdMetadataDocument: { enabled: true, ack: 'draft-03' },
        devInteractions: { enabled: false },
        dPoP: { enabled: false },
        pushedAuthorizationRequests: { enabled: false },
        registration: { enabled: true, issueRegistrationAccessToken: false },
        resourceIndicators: {
          enabled: true,
          defaultResource: () => resource,
          useGrantedResource: () => true,
          getResourceServerInfo: (_, asked) => { if (asked !== resource) throw new errors.InvalidTarget(`this only gives access to ${resource}`); return { scope: LEVELS.join(' '), audience: resource, accessTokenFormat: 'opaque', accessTokenTTL: HOUR } },
        },
        revocation: { enabled: true },
        rpInitiatedLogout: { enabled: false },
        userinfo: { enabled: false },
      },
      interactions: { url: (_, { uid }) => `/approve/${uid}`, policy },
      issueRefreshToken: (_, client) => client.grantTypeAllowed('refresh_token'),
      expiresWithSession: () => false,
      renderError: (ctx, { error_description, error }) => { ctx.type = 'html'; ctx.body = errorPage(`${error_description ?? error}.`) },
      routes: { authorization: '/oauth/authorize', token: '/oauth/token', registration: '/oauth/register', revocation: '/oauth/revoke', jwks: '/oauth/jwks' },
      // An agent that keeps coming back stays connected until someone removes it.
      ttl: { AccessToken: HOUR, AuthorizationCode: 60, Grant: 10 * 365 * 24 * HOUR, Interaction: HOUR, RefreshToken: STAYS / 1000, Session: HOUR },
    })
    // Reading an agent's description from the web takes the internet, and Wiblet on someone's own computer shouldn't. An agent registers by itself instead.
    provider.use(async (ctx, next) => { await next(); if (isHere(new URL(address)) && ctx.path.startsWith('/.well-known/')) delete (ctx.body as { client_id_metadata_document_supported?: boolean } | undefined)?.client_id_metadata_document_supported })
    // What's in front of a server's admin does the HTTPS, and answer() says so.
    provider.proxy = address.startsWith('https:')
    provider.on('server_error', (_, error) => console.error(error))
    return { provider, resource, callback: provider.callback() }
  }
  const all = new Map<string, ReturnType<typeof open>>()
  /** It has to go by the address that the agent has for it. */
  const at = (request: IncomingMessage) => {
    const address = addressOf(request)
    let one = all.get(address)
    if (!one) { if (all.size > 5) all.clear(); all.set(address, one = open(address)) }
    return one
  }
  const forget = async (agent: string) => { await ask`DELETE FROM oauth WHERE agent = ${agent}` }
  const about = '/.well-known/oauth-protected-resource'
  async function asked(request: IncomingMessage, response: ServerResponse) {
    const { provider } = at(request)
    const { params } = await provider.interactionDetails(request, response).catch(() => { throw new Problem('not_found', 'This took too long, or it started in another browser. Start again from the agent.') })
    const client = await provider.Client.find(String(params.client_id))
    if (!client) throw new Problem('not_found', 'That agent isn’t known here any more. Start again from the agent.')
    const scopes = String(params.scope).split(' ').filter(isLevel)
    return { provider, client, back: new URL(String(params.redirect_uri)), scopes, most: LEVELS.findLast((level) => scopes.includes(level))! }
  }

  return {
    /** Whether an address is one of these. */
    has: (path: string) => path.startsWith('/oauth/') || path === about || path === `${about}/mcp` || ['/.well-known/oauth-authorization-server', '/.well-known/openid-configuration'].includes(path),
    answer(request: IncomingMessage, response: ServerResponse, path: string) {
      const { resource, callback } = at(request)
      const { host, protocol } = new URL(resource)
      Object.assign(request.headers, { host, 'x-forwarded-host': host, 'x-forwarded-proto': protocol.slice(0, -1) })
      if (path.startsWith(about)) return void response.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }).end(JSON.stringify({ resource, resource_name: 'Wiblet', authorization_servers: [new URL(resource).origin], scopes_supported: LEVELS, bearer_methods_supported: ['header'] }))
      if (path === '/oauth/authorize' && request.method === 'GET') {
        const url = new URL(request.url!, resource)
        const known = (url.searchParams.get('scope') ?? '').split(' ').filter(isLevel)
        url.searchParams.set('scope', (known.length ? known : LEVELS).join(' '))
        request.url = url.pathname + url.search
        // Each agent starts afresh, so nothing is left of whoever approved the last one.
        if (request.headers.cookie) request.headers.cookie = request.headers.cookie.split('; ').filter((one) => !one.startsWith(`${prefix}_agent`)).join('; ')
      }
      return callback(request, response)
    },
    /** Tells an agent without a token that works how to get one. */
    refuse(request: IncomingMessage, response: ServerResponse) {
      const { resource } = at(request)
      const given = !!request.headers.authorization
      response.writeHead(401, { 'content-type': 'application/json', 'www-authenticate': `Bearer ${given ? 'error="invalid_token", ' : ''}resource_metadata="${new URL(about, resource).href}/mcp", scope="${LEVELS.join(' ')}"` })
        .end(JSON.stringify({ message: given ? 'That token doesn’t work any more, or never did. Connect again, or make a new token on the admin’s Agents screen.' : 'Sign in with OAuth, or send a token from the admin’s Agents screen as a bearer token.' }))
    },
    /** Whose token it is. */
    async find(request: IncomingMessage): Promise<AgentRow | undefined> {
      const token = /^Bearer +(\S+)$/i.exec(request.headers.authorization ?? '')?.[1]
      if (!token) return undefined
      const { provider, resource } = at(request)
      const found = await access.findByToken(token)
      if (found) return found
      const signedIn = await provider.AccessToken.find(token)
      return signedIn?.isValid && signedIn.aud === resource ? access.find(signedIn.accountId) : undefined
    },
    async asking(request: IncomingMessage, response: ServerResponse, me: Me): Promise<Asking> {
      const { client, back, most } = await asked(request, response)
      // A client whose id is a web address describes itself there. Anyone can say anything about the others.
      const from = URL.parse(client.clientId)?.hostname
      return { name: (client.clientName ?? '').replace(/ \([^)]*\)$/, '').trim().slice(0, 60) || 'An agent', ...(from && { from }), backTo: back.host || back.protocol, here: isHere(back), level: most, others: (await access.list(me)).filter(({ kind, person }) => kind === 'signed_in' && (person?.id ?? '') === me.id).map((one) => one.name) }
    },
    /** Lets it in, and gives the address that takes the browser back to it. */
    async approve(request: IncomingMessage, response: ServerResponse, me: Me, name: string, level: Level) {
      const { provider, client, scopes, most } = await asked(request, response)
      if (!reaches(most, level)) throw new Problem('invalid', 'It didn’t ask to do that much.')
      const { id, before } = await access.signIn(name, level, me)
      for (const one of before) await forget(one)
      const grant = new provider.Grant({ accountId: id, clientId: client.clientId })
      grant.addResourceScope(at(request).resource, scopes.filter((one) => reaches(level, one)).join(' '))
      return provider.interactionResult(request, response, { login: { accountId: id, remember: false }, consent: { grantId: await grant.save() } })
    },
    async decline(request: IncomingMessage, response: ServerResponse) {
      const { provider } = await asked(request, response)
      return provider.interactionResult(request, response, { error: 'access_denied', error_description: 'someone said no in Wiblet' })
    },
    forget,
  }
}
