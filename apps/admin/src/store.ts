// What the admin remembers: drafts, entries, published versions, and the website it last spoke to. It works from memory, and keeping.ts writes every change to the database.
import type { Content, Release, SiteDescription } from 'wiblet'
import type { Keeping } from './keeping.ts'

export interface Draft { content: Content; revision: number; editedBy: string; editedAt: string }

export interface EntryRow { id: string; slug: string; madeBy: string; madeAt: string; deletedAt: string | undefined }

export interface MediaRow { id: string; name: string; size: number; addedBy: string; addedAt: string; deletedAt: string | undefined }

const now = () => new Date().toISOString()
/** Whoever gives something here may go on changing theirs. */
const copy = <Value>(value: Value): Value => JSON.parse(JSON.stringify(value)) as Value

export async function openStore(keeping: Keeping) {
  const { ask, save } = keeping
  const byId = <Row extends { id: string }>(rows: Row[]) => new Map(rows.map((row) => [row.id, row]))
  const at = (time: Date | null) => time?.toISOString()

  /** Things there's one of, by name. */
  const kept = new Map((await ask<{ name: string; says: unknown }>`SELECT name, says FROM kept`).map(({ name, says }) => [name, says]))
  const drafts = new Map((await ask<{ page: string; content: Content; revision: number; edited_by: string; edited_at: Date }>`SELECT * FROM drafts`)
    .map(({ page, content, revision, edited_by, edited_at }): [string, Draft] => [page, { content, revision, editedBy: edited_by, editedAt: at(edited_at)! }]))
  const documents = new Map((await ask<{ page: string; state: Uint8Array }>`SELECT page, state FROM documents`).map(({ page, state }) => [page, state]))
  /** Every version there has ever been, by its id alone. What's in the old ones is only looked up when someone asks. */
  const versions = new Set((await ask<{ version: string }>`SELECT version FROM versions`).map(({ version }) => version))
  const ever = new Set((await ask<{ page: string }>`SELECT DISTINCT page FROM versions WHERE reached_website`).map(({ page }) => page))
  interface VersionRow { version: string; content: Content; published_by: string; published_at: Date }
  const release = ({ version, content, published_by, published_at }: VersionRow): Release => ({ version, publishedAt: at(published_at)!, by: published_by, content })
  const live = new Map((await ask<VersionRow & { page: string }>`SELECT live.page, version, content, published_by, published_at FROM live JOIN versions USING (version)`).map((row) => [row.page, release(row)]))
  // The last one made is at the end.
  const entries = byId((await ask<{ id: string; slug: string; made_by: string; made_at: Date; deleted_at: Date | null }>`SELECT * FROM entries ORDER BY made_at, number`)
    .map(({ id, slug, made_by, made_at, deleted_at }): EntryRow => ({ id, slug, madeBy: made_by, madeAt: at(made_at)!, deletedAt: at(deleted_at) })))
  const media = byId((await ask<{ id: string; name: string; size: number; added_by: string; added_at: Date; deleted_at: Date | null }>`SELECT * FROM media ORDER BY added_at, number`)
    .map(({ id, name, size, added_by, added_at, deleted_at }): MediaRow => ({ id, name, size, addedBy: added_by, addedAt: at(added_at)!, deletedAt: at(deleted_at) })))

  const saveEntry = (one: EntryRow) => {
    entries.set(one.id, one)
    save(`entry ${one.id}`, 'INSERT INTO entries (id, collection, slug, made_by, made_at, deleted_at) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (id) DO UPDATE SET slug = excluded.slug, deleted_at = excluded.deleted_at', [one.id, one.id.split('/')[0], one.slug, one.madeBy, one.madeAt, one.deletedAt ?? null])
  }
  const saveMedia = (one: MediaRow) => {
    media.set(one.id, one)
    save(`media ${one.id}`, 'INSERT INTO media (id, name, size, added_by, added_at, deleted_at) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (id) DO UPDATE SET name = excluded.name, deleted_at = excluded.deleted_at', [one.id, one.name, one.size, one.addedBy, one.addedAt, one.deletedAt ?? null])
  }

  const store = {
    /** Once everything so far is in the database. It complains if that takes too long. */
    saved: () => keeping.saved(),
    /** That this admin still has the database, before something changes elsewhere. */
    sure: () => keeping.sure(),
    /** Once it's saved, however long that takes. */
    settled: () => keeping.settled(),

    /** Something there's one of. */
    kept: <Value>(name: string) => kept.get(name) as Value | undefined,
    keep(name: string, value: unknown) {
      const says = JSON.stringify(value)
      if (JSON.stringify(kept.get(name)) === says) return
      if (value === undefined) { kept.delete(name); return save(`kept ${name}`, 'DELETE FROM kept WHERE name = $1', [name]) }
      kept.set(name, JSON.parse(says))
      save(`kept ${name}`, 'INSERT INTO kept VALUES ($1, $2) ON CONFLICT (name) DO UPDATE SET says = excluded.says', [name, says])
    },
    keptNames: (start: string) => [...kept.keys()].filter((name) => name.startsWith(start)),
    /** What people work with here. On a server that's what the code in Wiblet has, and everywhere else it's the website itself. */
    website: () => kept.get('website') as SiteDescription | undefined,
    saveWebsite: (site: SiteDescription) => store.keep('website', site),
    /** What the live website's code has, which may be older. There's none while no code is live. */
    liveSite: () => (kept.has('live_site') ? kept.get('live_site') as SiteDescription | null ?? undefined : store.website()),
    saveLiveSite: (site: SiteDescription | undefined) => store.keep('live_site', site ?? null),

    draft: (page: string): Draft | undefined => drafts.get(page),
    saveDraft(page: string, draft: Draft) {
      drafts.set(page, copy(draft))
      save(`draft ${page}`, 'INSERT INTO drafts VALUES ($1, $2, $3, $4, $5) ON CONFLICT (page) DO UPDATE SET content = excluded.content, revision = excluded.revision, edited_by = excluded.edited_by, edited_at = excluded.edited_at', [page, JSON.stringify(draft.content), draft.revision, draft.editedBy, draft.editedAt])
    },

    /** Every page and entry that has a draft or is live. */
    written: () => [...new Set([...drafts.keys(), ...live.keys()])],

    /** The draft as people and agents share it. The one above is what it says. */
    document: (page: string) => documents.get(page),
    saveDocument(page: string, state: Uint8Array) {
      documents.set(page, state)
      save(`document ${page}`, 'INSERT INTO documents VALUES ($1, $2) ON CONFLICT (page) DO UPDATE SET state = excluded.state', [page, Buffer.from(state)])
    },

    /** Kept before it's sent, so nothing is lost if the answer from the website never arrives. */
    addVersion(page: string, { version, content, by, publishedAt }: Release) {
      if (versions.has(version)) return
      versions.add(version)
      save(`version ${version}`, 'INSERT INTO versions (version, page, content, published_by, published_at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (version) DO NOTHING', [version, page, JSON.stringify(content), by, publishedAt])
    },
    async version(page: string, version: string): Promise<Release | undefined> {
      await keeping.saved()
      const [row] = await ask<VersionRow>`SELECT * FROM versions WHERE page = ${page} AND version = ${version} AND reached_website`
      return row && release(row)
    },
    async versions(page: string): Promise<Omit<Release, 'content'>[]> {
      await keeping.saved()
      return (await ask<VersionRow>`SELECT version, published_by, published_at FROM versions WHERE page = ${page} AND reached_website ORDER BY published_at DESC, number DESC LIMIT 100`).map((row) => { const { content: _, ...about } = release(row); return about })
    },

    /** What went live last, of every page. `first` means that nobody could see the page before. */
    async releases(most: number, by?: string[]): Promise<{ page: string; version: string; by: string; at: string; first: boolean }[]> {
      await keeping.saved()
      return (await ask<VersionRow & { page: string; first: boolean }>`SELECT version, page, published_by, published_at, NOT EXISTS (SELECT FROM versions AS other WHERE other.page = versions.page AND other.reached_website AND other.number < versions.number) AS first FROM versions WHERE reached_website AND (${by ?? null}::text[] IS NULL OR published_by = ANY(${by ?? null}::text[])) ORDER BY published_at DESC, number DESC LIMIT ${most}`).map((row) => { const { version, by, publishedAt } = release(row); return { page: row.page, version, by, at: publishedAt, first: row.first } })
    },

    /** The last thing that each person or agent put live. */
    async lastReleases(): Promise<{ page: string; version: string; by: string; at: string; first: boolean }[]> {
      await keeping.saved()
      return (await ask<VersionRow & { page: string }>`SELECT DISTINCT ON (published_by) version, page, published_by, published_at FROM versions WHERE reached_website ORDER BY published_by, published_at DESC, number DESC`).map((row) => { const { version, by, publishedAt } = release(row); return { page: row.page, version, by, at: publishedAt, first: false } })
    },

    /** Whether visitors could ever see it. */
    everLive: (page: string) => ever.has(page),
    live: (page: string): Release | undefined => live.get(page),
    setLive(page: string, one: Release) {
      store.addVersion(page, one)
      live.set(page, copy(one))
      ever.add(page)
      save(`reached ${one.version}`, 'UPDATE versions SET reached_website = true WHERE version = $1', [one.version])
      save(`live ${page}`, 'INSERT INTO live VALUES ($1, $2) ON CONFLICT (page) DO UPDATE SET version = excluded.version', [page, one.version])
    },
    /** Says more about what's live, with nothing that visitors would notice. It's still the same version. */
    amend(page: string, content: Content) {
      const one = live.get(page)
      if (!one) return
      live.set(page, copy({ ...one, content }))
      save(`amend ${one.version}`, 'UPDATE versions SET content = $2 WHERE version = $1', [one.version, JSON.stringify(content)])
    },
    /** The id and version of everything live, as the website last said. */
    liveVersions: (): Record<string, string> => Object.fromEntries([...live].map(([page, { version }]) => [page, version])),
    knows: (version: string) => versions.has(version),
    /** The website decides what is live, so this takes its word. Before is what was live here when it was asked: what someone has published since isn't in its answer. */
    async matchWebsite(says: Record<string, string>, before: Record<string, string>) {
      const others = Object.entries(says).filter(([page, version]) => before[page] !== version)
      if (others.length) await keeping.saved()
      const found = new Map(others.length ? (await ask<VersionRow>`SELECT * FROM versions WHERE version = ANY(${others.map(([, version]) => version)})`).map((row) => [row.version, release(row)]) : [])
      const same = (page: string) => live.get(page)?.version === before[page]
      for (const [page, version] of others) if (found.has(version) && same(page)) store.setLive(page, found.get(version)!)
      for (const page of Object.keys(before)) if (!Object.hasOwn(says, page) && same(page)) store.setDown(page)
      // An entry that's live on the website exists, even if this admin has never heard of it.
      for (const id of Object.keys(says)) if (id.includes('/') && !store.entry(id)) store.addEntry(id, 'The website')
    },
    setDown(page: string) { if (live.delete(page)) save(`live ${page}`, 'DELETE FROM live WHERE page = $1', [page]) },

    entry: (id: string): EntryRow | undefined => entries.get(id),
    /** The last one made comes first. */
    entries: (collection: string): EntryRow[] => [...entries.values()].filter(({ id }) => id.startsWith(`${collection}/`)).reverse(),
    addEntry: (id: string, by: string, slug = id.split('/')[1] ?? '') => { saveEntry({ id, slug, madeBy: by, madeAt: now(), deletedAt: undefined }) },
    setSlug(id: string, slug: string) { const one = entries.get(id); if (one) saveEntry({ ...one, slug }) },
    setDeleted(id: string, deleted: boolean, at = now()) { const one = entries.get(id); if (one) saveEntry({ ...one, deletedAt: deleted ? at : undefined }) },
    media: (id: string): MediaRow | undefined => media.get(id),
    allMedia: (): MediaRow[] => [...media.values()].reverse(),
    /** Adding one that was deleted brings it back. */
    addMedia: (id: string, name: string, size: number, by: string) => { saveMedia({ ...media.get(id) ?? { id, name, size, addedBy: by, addedAt: now() }, deletedAt: undefined }) },
    renameMedia(id: string, name: string) { const one = media.get(id); if (one) saveMedia({ ...one, name }) },
    setMediaDeleted(id: string, deleted: boolean) { const one = media.get(id); if (one) saveMedia({ ...one, deletedAt: deleted ? now() : undefined }) },
  }
  return store
}
export type Store = Awaited<ReturnType<typeof openStore>>
