// The Email plugin. It sends through Resend, for any other plugin that asks for something that sends email.
import { definePlugin, offer, sendsEmail, type Email, type Plugin, type PluginContext } from './index.ts'

const API = 'https://api.resend.com'
const ADDRESS = /^[^\s@<>\p{C}]+@[^\s@<>\p{C}]+\.[^\s@<>\p{C}]+$/u
/** An address, or a name and then an address in < >. */
const canSendFrom = (given: string) => given.length <= 200 && /^[^\p{C}<>]*(<[^<>]+>)?$/u.test(given.trim()) && ADDRESS.test(/<([^<>]+)>\s*$/.exec(given)?.[1] ?? given.trim())
/** How many days the list of what was sent goes back. It never has what an email said. */
const KEEPS = 90

interface Sent { at: string; to: string; subject: string; /** Why it didn't go. */ trouble?: string }

const TABLES = ['CREATE TABLE sent (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, at timestamptz NOT NULL, recipients text NOT NULL, subject text NOT NULL, trouble text); CREATE INDEX sent_by_time ON sent (at)',
  // Every change to who it's from. The last one counts, and without an address it's what the code says.
  'CREATE TABLE senders (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, sender text, changed_by text NOT NULL, at timestamptz NOT NULL DEFAULT now())']

const sentIn = ({ database }: PluginContext) => ({
  async add({ at, to, subject, trouble }: Sent) {
    await database`INSERT INTO sent (at, recipients, subject, trouble) VALUES (${at}, ${to}, ${subject}, ${trouble})`
    await database`DELETE FROM sent WHERE at < now() - make_interval(days => ${KEEPS})`
  },
  list: async () => (await database<{ at: Date; recipients: string; subject: string; trouble: string | null }>`SELECT * FROM sent ORDER BY at DESC, id DESC LIMIT 50`).map((row): Sent => ({ at: row.at.toISOString(), to: row.recipients, subject: row.subject, ...(row.trouble && { trouble: row.trouble }) })),
})

/** For whoever isn't an owner. It may be the people who read everything that visitors write. */
const howMany = (to: string) => { const many = to.split(', ').length; return `${many} address${many > 1 ? 'es' : ''}` }

/** What to do about it, for the troubles that people run into. */
function explain(status: number, name: string, message: string) {
  if (status === 401 || name === 'suspended_api_key' || name === 'restricted_api_key') return `Resend didn’t take the key in RESEND_API_KEY. ${message}`
  if (status === 403) return `Resend won’t send from this address yet. Verify its domain in Resend first. ${message}`
  if (name === 'invalid_idempotent_request') return 'Resend has this one already, from before something about it changed. It went to whoever got these emails then, and won’t go again.'
  if (name.endsWith('_quota_exceeded')) return `This Resend account has sent all it can for now. ${message}`
  return `Resend answered with an error (${status}). ${message}`
}

export function email({ from, replyTo, api = API }: {
  /** Who it's from, such as "The Harbour <hello@example.com>", until an owner changes it in the admin. Its domain has to be verified in Resend. */
  from: string
  /** Where answers go, if that's somewhere else and the email itself doesn't say. */
  replyTo?: string
  /** For trying it against something other than Resend. */
  api?: string
}): Plugin {
  if (!canSendFrom(from)) throw new Error(`The email plugin can’t send from "${from}". Use an address, such as "The Harbour <hello@example.com>"`)

  /** Who it's from now, and the last changes to that. */
  async function sender({ database }: PluginContext) {
    const changes = await database<{ sender: string | null; changed_by: string; at: Date }>`SELECT * FROM senders ORDER BY id DESC LIMIT 50`
    return { now: changes[0]?.sender ?? from, isOwn: !!changes[0]?.sender, changes }
  }

  const trouble = ({ settings, mode }: PluginContext) => (mode === 'test' ? 'The draft website doesn’t send email.' : settings.RESEND_API_KEY ? undefined : 'The Resend API key isn’t set for the website.')

  async function send(context: PluginContext, { to, subject, text, replyTo: answer = replyTo, key = crypto.randomUUID() }: Email) {
    const recipients = [to].flat()
    const about = { at: new Date().toISOString(), to: recipients.join(', '), subject: subject.replaceAll(/\s+/g, ' ').trim() }
    const fail = async (why: string): Promise<never> => { await sentIn(context).add({ ...about, trouble: why }); throw new Error(why) }
    const why = trouble(context)
    if (why) return fail(why)
    if (!recipients.length || recipients.length > 50 || !recipients.every((one) => ADDRESS.test(one))) return fail('It needs between 1 and 50 email addresses to go to.')
    const body = JSON.stringify({ from: (await sender(context)).now, to: recipients, subject: about.subject, text, ...(answer && { reply_to: answer }) })
    // A moment's trouble at Resend goes away by itself. The key makes sure that trying again never sends it twice.
    for (let tries = 1; ; tries++) {
      const response = await fetch(`${api}/emails`, { method: 'POST', headers: { authorization: `Bearer ${context.settings.RESEND_API_KEY}`, 'content-type': 'application/json', 'user-agent': 'wiblet', 'idempotency-key': key }, body, signal: AbortSignal.timeout(20_000) }).catch(() => undefined)
      if (response?.ok) return sentIn(context).add(about)
      const { name = '', message = '' } = (await response?.json().catch(() => undefined) ?? {}) as { name?: string; message?: string }
      const passing = !response || response.status >= 500 || name === 'rate_limit_exceeded' || name === 'concurrent_idempotent_requests'
      if (!passing || tries === 3) return fail(response ? explain(response.status, name, String(message)) : 'Resend didn’t answer.')
      await new Promise((done) => setTimeout(done, 1000 * tries ** 2))
    }
  }

  return definePlugin({
    name: 'email',
    title: 'Email',
    about: 'Sends email through Resend',
    tables: TABLES,
    settings: { RESEND_API_KEY: { title: 'Resend API key', label: 'an API key from Resend that can send', find: 'In Resend, under API keys. Sending access is enough.', link: 'https://resend.com/api-keys', onlyLive: true } },
    offers: [offer(sendsEmail, (context) => ({ trouble: () => trouble(context), send: (one) => send(context, one) }))],
    screens: {
      settings: async (context, _, { owner }) => { const { now, isOwn, changes } = await sender(context); return [
        { kind: 'details', items: [{ label: 'Sends from', value: now }, { label: 'Through', value: 'Resend' }] },
        ...(owner ? [
          { kind: 'form' as const, tool: 'set_sender', label: 'Save', fields: [{ name: 'from', label: 'Send from another address', help: `Its domain has to be verified in Resend, or nothing goes. Send a test afterwards. ${isOwn ? `The website’s code says ${from}.` : 'This one comes from the website’s code.'}`, value: now }] },
          ...(isOwn ? [{ kind: 'acts' as const, items: [{ label: 'Use what the code says', tool: 'follow_code', sure: `Emails will come from ${from}.` }] }] : []),
          ...(changes.length ? [{ kind: 'table' as const, columns: ['Changed to', 'By', 'When'], rows: changes.slice(0, 5).map((one) => ({ cells: [one.sender ?? 'What the code says', one.changed_by, { text: one.at.toISOString(), quiet: true as const }] })) }] : []),
        ] : []),
        ...(trouble(context) ? [] : [{ kind: 'form' as const, tool: 'send_test', label: 'Send a test', fields: [{ name: 'to', label: 'Try it', help: 'An address to send a short test to.' }] }]),
        { kind: 'heading', text: 'Sent lately' },
        { kind: 'table', columns: ['To', 'Subject', 'When', ''], empty: 'Nothing has been sent yet.', rows: (await sentIn(context).list()).map((one) => ({ cells: [owner ? one.to : howMany(one.to), one.subject, { text: one.at, quiet: true }, one.trouble ?? 'Sent'] })) },
      ] },
    },
    tools: {
      list_sent: { title: 'List what was emailed', description: 'Lists the last 50 emails that the website sent or tried to, with why one didn’t go. It doesn’t have what they said, or who got them.', level: 'edit', run: async (context) => ({ from: (await sender(context)).now, ...(trouble(context) && { trouble: trouble(context) }), sent: (await sentIn(context).list()).map((one) => ({ ...one, to: howMany(one.to) })) }) },
      set_sender: {
        title: 'Change who emails are from', description: 'Sends the website’s emails from this address from now on, whatever its code says.', level: 'publish', onlyOwners: true,
        input: { from: { type: 'text', description: 'Such as "The Harbour <hello@example.com>"' } },
        run: async (context, { from: given }, by) => {
          const next = String(given).trim()
          if (!canSendFrom(next)) throw new Error('Write an address, such as The Harbour <hello@example.com>.')
          if (next !== (await sender(context)).changes[0]?.sender) await context.database`INSERT INTO senders (sender, changed_by) VALUES (${next}, ${by})`
          return { from: next }
        },
      },
      follow_code: { title: 'Send from the code’s address', description: 'Sends the website’s emails from the address in its code again.', level: 'publish', onlyOwners: true, run: async (context, _, by) => { if ((await sender(context)).isOwn) await context.database`INSERT INTO senders (sender, changed_by) VALUES (NULL, ${by})`; return { from } } },
      send_test: {
        title: 'Send a test email', description: 'Sends one short email that says it’s a test, to see that sending works. Only send it to an address that the person gave you.', level: 'publish',
        input: { to: { type: 'text', description: 'The address to send it to' } },
        run: async (context, { to }) => { await send(context, { to: String(to).trim(), subject: `A test from ${context.site.name}`, text: `This is a test. ${context.site.name} can send email.` }); return { sent: to } },
      },
    },
  })
}
