// The Email plugin. It sends through Resend, for any other plugin that asks for something that sends email.
import { definePlugin, offer, sendsEmail, type Email, type Plugin, type PluginContext } from './index.ts'

const API = 'https://api.resend.com'
const ADDRESS = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/
/** How many days the list of what was sent goes back. It never has what an email said. */
const KEEPS = 90

interface Sent { at: string; to: string; subject: string; /** Why it didn't go. */ trouble?: string }

const TABLES = ['CREATE TABLE sent (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, at timestamptz NOT NULL, recipients text NOT NULL, subject text NOT NULL, trouble text); CREATE INDEX sent_by_time ON sent (at)']

const sentIn = ({ database }: PluginContext) => ({
  async add({ at, to, subject, trouble }: Sent) {
    await database`INSERT INTO sent (at, recipients, subject, trouble) VALUES (${at}, ${to}, ${subject}, ${trouble})`
    await database`DELETE FROM sent WHERE at < now() - make_interval(days => ${KEEPS})`
  },
  list: async () => (await database<{ at: Date; recipients: string; subject: string; trouble: string | null }>`SELECT * FROM sent ORDER BY at DESC, id DESC LIMIT 50`).map((row): Sent => ({ at: row.at.toISOString(), to: row.recipients, subject: row.subject, ...(row.trouble && { trouble: row.trouble }) })),
})

/** What to do about it, for the troubles that people run into. */
function explain(status: number, name: string, message: string) {
  if (status === 401 || name === 'suspended_api_key' || name === 'restricted_api_key') return `Resend didn’t take the key in RESEND_API_KEY. ${message}`
  if (status === 403) return `Resend won’t send from this address yet. Verify its domain in Resend first. ${message}`
  if (name.endsWith('_quota_exceeded')) return `This Resend account has sent all it can for now. ${message}`
  return `Resend answered with an error (${status}). ${message}`
}

export function email({ from, replyTo, api = API }: {
  /** Who it's from, such as "The Harbour <hello@example.com>". Its domain has to be verified in Resend. */
  from: string
  /** Where answers go, if that's somewhere else and the email itself doesn't say. */
  replyTo?: string
  /** For trying it against something other than Resend. */
  api?: string
}): Plugin {
  if (!ADDRESS.test(/<([^<>]+)>\s*$/.exec(from)?.[1] ?? from.trim())) throw new Error(`The email plugin can’t send from "${from}". Use an address, such as "The Harbour <hello@example.com>"`)

  const trouble = ({ settings, mode }: PluginContext) => (mode === 'test' ? 'The test website doesn’t send email.' : settings.RESEND_API_KEY ? undefined : 'RESEND_API_KEY isn’t set in the website’s environment.')

  async function send(context: PluginContext, { to, subject, text, replyTo: answer = replyTo, key = crypto.randomUUID() }: Email) {
    const recipients = [to].flat()
    const about = { at: new Date().toISOString(), to: recipients.join(', '), subject: subject.replaceAll(/\s+/g, ' ').trim() }
    const fail = async (why: string): Promise<never> => { await sentIn(context).add({ ...about, trouble: why }); throw new Error(why) }
    const why = trouble(context)
    if (why) return fail(why)
    if (!recipients.length || recipients.length > 50 || !recipients.every((one) => ADDRESS.test(one))) return fail('It needs between 1 and 50 email addresses to go to.')
    const body = JSON.stringify({ from, to: recipients, subject: about.subject, text, ...(answer && { reply_to: answer }) })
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
    tables: TABLES,
    settings: { RESEND_API_KEY: { label: 'an API key from Resend that can send' } },
    offers: [offer(sendsEmail, (context) => ({ trouble: () => trouble(context), send: (one) => send(context, one) }))],
    screens: {
      menu: async (context) => [
        { kind: 'details', items: [{ label: 'Sends from', value: from }, { label: 'Through', value: 'Resend' }] },
        ...(trouble(context) ? [] : [{ kind: 'form' as const, tool: 'send_test', label: 'Send a test', fields: [{ name: 'to', label: 'Try it', help: 'An address to send a short test to.' }] }]),
        { kind: 'heading', text: 'Sent lately' },
        { kind: 'table', columns: ['To', 'Subject', 'When', ''], empty: 'Nothing has been sent yet.', rows: (await sentIn(context).list()).map((one) => ({ cells: [one.to, one.subject, { text: one.at, quiet: true }, one.trouble ?? 'Sent'] })) },
      ],
    },
    tools: {
      list_sent: { title: 'List what was emailed', description: 'Lists the last 50 emails that the website sent or tried to, with why one didn’t go. It doesn’t have what they said.', level: 'edit', run: async (context) => ({ from, ...(trouble(context) && { trouble: trouble(context) }), sent: await sentIn(context).list() }) },
      send_test: {
        title: 'Send a test email', description: 'Sends one short email that says it’s a test, to see that sending works. Only send it to an address that the person gave you.', level: 'publish',
        input: { to: { type: 'text', description: 'The address to send it to' } },
        run: async (context, { to }) => { await send(context, { to: String(to).trim(), subject: `A test from ${context.site.name}`, text: `This is a test. ${context.site.name} can send email.` }); return { sent: to } },
      },
    },
  })
}
