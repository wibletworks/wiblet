// What the installation reply may say of an installed Test stage: the optional `testTools`. ../../admin/connected/test-tools.ts reads it.
// It decides what is listed and proves nothing. Every request to Forms and to the page checks is checked again by itself.
import type { Pool } from 'pg';
import { PEOPLE_TURN, sessionHost, SignedOut } from './database.ts';
import type { Session } from './identity.ts';
import type { GuideRegistry } from './installed-manual.ts';
import { formsPin, formsSession, type InstalledFormsAuthority } from './installed-forms-read.ts';
import type { SeoOffer } from './seo/human-pages.ts';

export interface TestTools { v: 1; actor: string; forms?: { revision: string }; seo?: SeoOffer }
/** One that can’t say isn’t listed, and never keeps the rest of the installation from being read. */
const quiet = <T>(asked: Promise<T> | undefined) => asked?.catch(error => { if (error instanceof SignedOut) throw error; return undefined; });

/** The Bridge authority says it itself, while the reviewed package is held. Without that there is no Forms, whatever else is installed. */
export async function formsOffer(pool: Pool, session: Session, site: string, registry: GuideRegistry, reader: Pick<InstalledFormsAuthority, 'offer'>): Promise<TestTools['forms']> {
  if (!reader.offer) return;
  const subject = Object.freeze({ ...formsPin, site, actor: session.actor, stage: 'test' as const, binding: formsSession(session) });
  const revision = await sessionHost(pool, session, PEOPLE_TURN).transact(async value =>
    await value('SELECT installation.site()', []) === site ? registry.withCurrent(value, site, 'test', () => reader.offer!(value, subject)) : undefined);
  return typeof revision === 'string' && /^[a-f0-9]{64}$/.test(revision) ? { revision } : undefined;
}

/** Undefined when there is nothing for this person, and then the reply has no such field. */
export async function testTools(session: Session, asked: { forms?: Promise<TestTools['forms']> | undefined; seo?: Promise<SeoOffer | undefined> | undefined }): Promise<TestTools | undefined> {
  const [forms, seo] = await Promise.all([quiet(asked.forms), quiet(asked.seo)]);
  return forms || seo ? { v: 1, actor: session.actor, ...(forms ? { forms } : {}), ...(seo ? { seo } : {}) } : undefined;
}
