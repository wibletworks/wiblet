// A stand-in for Google Search Console, with made-up numbers for a made-up venue. Nothing here reaches Google.
import assert from 'node:assert/strict'
import { createVerify, generateKeyPairSync } from 'node:crypto'
import type { RequestListener } from 'node:http'

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } })
export const madeUpKey = Buffer.from(JSON.stringify({ type: 'service_account', client_email: 'wiblet@made-up.iam.gserviceaccount.com', private_key: privateKey, private_key_id: '1' })).toString('base64')

/** Its last day is three days ago, as Google's often is. */
export const lastDay = () => new Date(Date.now() - 3 * 24 * 60 * 60_000).toISOString().slice(0, 10)

export function madeUpGoogle(host: string, sites = [`sc-domain:${host}`]) {
  const asked: { path: string; body: any }[] = []
  const says = { refuse: undefined as { status: number; message: string } | undefined, /** The Site Verification API is off until someone turns it on. */ verifying: false, /** What's in the domain's DNS. */ dns: '', /** Search Console shows a website that the key's account has proved. */ shows: true }
  const proved = new Set<string>()
  const row = (keys: string[], clicks: number, impressions: number, position: number) => ({ keys, clicks, impressions, ctr: clicks / impressions, position })
  const at = (path: string) => `https://${host}${path}`
  const answer: RequestListener = async (request, response) => {
    let text = ''
    for await (const one of request) text += one
    const path = decodeURIComponent(request.url!)
    const send = (status: number, body: object) => void response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
    if (path === '/token') {
      const [head, claims, signature] = new URLSearchParams(text).get('assertion')!.split('.')
      const { iss, scope, aud, iat, exp } = JSON.parse(Buffer.from(claims!, 'base64url').toString())
      assert.ok(createVerify('RSA-SHA256').update(`${head}.${claims}`).verify(publicKey, signature!, 'base64url'))
      assert.deepEqual([iss, aud, exp - iat], ['wiblet@made-up.iam.gserviceaccount.com', 'https://oauth2.googleapis.com/token', 3600])
      return send(200, { access_token: scope.replace('https://www.googleapis.com/auth/', 'made-up-'), expires_in: 3600, token_type: 'Bearer' })
    }
    // Each thing is asked with as little as it takes.
    const proving = path.startsWith('/siteVerification/')
    assert.equal(request.headers.authorization, `Bearer made-up-${proving ? 'siteverification.verify_only' : request.method === 'PUT' ? 'webmasters' : 'webmasters.readonly'}`)
    const body = text ? JSON.parse(text) : undefined
    asked.push({ path, body })
    if (says.refuse) return send(says.refuse.status, { error: { code: says.refuse.status, message: says.refuse.message } })
    if (proving) {
      if (!says.verifying) return send(403, { error: { code: 403, message: 'Google Site Verification API has not been used in project 1 before or it is disabled.' } })
      const { site: { type, identifier } } = body
      assert.equal(type, 'INET_DOMAIN')
      const token = `google-site-verification=for-${identifier}`
      if (path === '/siteVerification/v1/token') { assert.equal(body.verificationMethod, 'DNS_TXT'); return send(200, { method: 'DNS_TXT', token }) }
      assert.equal(path, '/siteVerification/v1/webResource?verificationMethod=DNS_TXT')
      if (says.dns !== token) return send(400, { error: { code: 400, message: 'The necessary verification token could not be found on your site.' } })
      proved.add(identifier)
      return send(200, { id: `dns://${identifier}`, site: body.site, owners: ['wiblet@made-up.iam.gserviceaccount.com'] })
    }
    if (request.method === 'PUT') {
      const name = path.slice('/webmasters/v3/sites/'.length)
      assert.ok(proved.has(name.replace(/^sc-domain:|^https:\/\/|\/$/g, '')), 'only what is proved')
      if (says.shows) sites.push(name)
      return void response.writeHead(204).end()
    }
    if (path === '/webmasters/v3/sites') return send(200, { siteEntry: sites.map((siteUrl) => ({ siteUrl, permissionLevel: 'siteRestrictedUser' })) })
    if (path === '/v1/urlInspection/index:inspect') {
      const found = body.inspectionUrl.endsWith('/hire') ? { verdict: 'NEUTRAL', coverageState: 'Crawled - currently not indexed', lastCrawlTime: '2026-12-01T03:00:00Z' } : body.inspectionUrl.endsWith('/bar') ? { verdict: 'NEUTRAL', coverageState: 'URL is unknown to Google' } : { verdict: 'PASS', coverageState: 'Submitted and indexed', lastCrawlTime: '2026-12-20T03:00:00Z', googleCanonical: body.inspectionUrl }
      return send(200, { inspectionResult: { indexStatusResult: found } })
    }
    const { dimensions, endDate, dimensionFilterGroups } = body
    const now = endDate >= lastDay()
    const one = dimensionFilterGroups?.[0].filters[0]
    const rows = {
      date: () => Array.from({ length: 56 }, (_, index) => { const day = new Date(Date.parse(lastDay()) - index * 24 * 60 * 60_000).toISOString().slice(0, 10); return row([day], index < 28 ? 20 + index % 7 : 16 + index % 5, 400, 14.2) }),
      query: () => (one?.operator === 'equals' ? [row(['hall hire harbour'], 60, 900, 6.1), row(['wedding venue by the water'], 12, 700, 12.4)] : [row(['the harbour'], 210, 600, 1.1), row(['hall hire harbour'], 60, 900, 6.1), row(['wedding venue by the water'], 12, 700, 12.4)]),
      page: () => (now ? [row([at('/')], 300, 5000, 3.2), row([at('/hire')], 90, 3000, 9.4), row([at('/gone')], 5, 60, 20), row([at('/bar')], 14, 1900, 4.8), row([at('/news')], 40, 700, 5)] : [row([at('/')], 290, 4900, 3.3), row([at('/hire')], 180, 3100, 7.1), row([at('/gone')], 12, 90, 19), row([at('/bar')], 15, 1800, 4.9), row([at('/news')], 12, 300, 8)]),
      'query,page': () => [row(['the harbour', at('/')], 210, 600, 1.1), row(['wedding venue by the water', at('/hire')], 12, 700, 12.4), row(['bar menu', at('/')], 9, 200, 8), row(['bar menu', at('/bar')], 8, 150, 9.2)],
      '': () => [now ? row([], 90, 3000, 9.4) : row([], 180, 3100, 7.1)],
    }[dimensions.join() as 'date']()
    send(200, { rows, responseAggregationType: 'auto' })
  }
  return { answer, asked, says }
}
