// What the admin remembers: drafts, entries, published versions, and the website it last spoke to. One SQLite file.
import { chmodSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { Content, Release, SiteDescription } from 'wiblet'

export interface Draft { content: Content; revision: number; editedBy: string; editedAt: string }

export interface EntryRow { id: string; slug: string; madeBy: string; madeAt: string; deletedAt: string | undefined }

export interface MediaRow { id: string; name: string; size: number; addedBy: string; addedAt: string; deletedAt: string | undefined }

export function openStore(file: string) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true })
  const db = new DatabaseSync(file)
  // It may hold a provider's secret, so it's only for whoever runs Wiblet.
  if (file !== ':memory:') chmodSync(file, 0o600)
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS website (one INTEGER PRIMARY KEY CHECK (one = 1), description TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS drafts (page TEXT PRIMARY KEY, content TEXT NOT NULL, revision INTEGER NOT NULL, edited_by TEXT NOT NULL, edited_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS versions (version TEXT PRIMARY KEY, page TEXT NOT NULL, content TEXT NOT NULL, published_by TEXT NOT NULL, published_at TEXT NOT NULL, reached_website INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS entries (id TEXT PRIMARY KEY, collection TEXT NOT NULL, slug TEXT NOT NULL, made_by TEXT NOT NULL, made_at TEXT NOT NULL, deleted_at TEXT);
    CREATE TABLE IF NOT EXISTS media (id TEXT PRIMARY KEY, name TEXT NOT NULL, size INTEGER NOT NULL, added_by TEXT NOT NULL, added_at TEXT NOT NULL, deleted_at TEXT);
    CREATE TABLE IF NOT EXISTS documents (page TEXT PRIMARY KEY, state BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS live (page TEXT PRIMARY KEY, version TEXT NOT NULL REFERENCES versions);
  `)
  type Row = Record<string, string | number>
  const release = (row: Row): Release => ({ version: String(row.version), publishedAt: String(row.published_at), by: String(row.published_by), content: JSON.parse(String(row.content)) })

  const entry = (row: Row): EntryRow => ({ id: String(row.id), slug: String(row.slug), madeBy: String(row.made_by), madeAt: String(row.made_at), deletedAt: row.deleted_at ? String(row.deleted_at) : undefined })
  const media = (row: Row): MediaRow => ({ id: String(row.id), name: String(row.name), size: Number(row.size), addedBy: String(row.added_by), addedAt: String(row.added_at), deletedAt: row.deleted_at ? String(row.deleted_at) : undefined })

  const store = {
    db,
    website: (): SiteDescription | undefined => {
      const row = db.prepare('SELECT description FROM website').get() as Row | undefined
      return row && JSON.parse(String(row.description))
    },
    saveWebsite: (site: SiteDescription) => { db.prepare('INSERT INTO website VALUES (1, ?) ON CONFLICT DO UPDATE SET description = excluded.description').run(JSON.stringify(site)) },

    draft: (page: string): Draft | undefined => {
      const row = db.prepare('SELECT * FROM drafts WHERE page = ?').get(page) as Row | undefined
      return row && { content: JSON.parse(String(row.content)), revision: Number(row.revision), editedBy: String(row.edited_by), editedAt: String(row.edited_at) }
    },
    saveDraft: (page: string, draft: Draft) => {
      db.prepare(`INSERT INTO drafts VALUES (?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET
        content = excluded.content, revision = excluded.revision, edited_by = excluded.edited_by, edited_at = excluded.edited_at`)
        .run(page, JSON.stringify(draft.content), draft.revision, draft.editedBy, draft.editedAt)
    },

    /** The draft as people and agents share it. The one above is what it says. */
    document: (page: string) => (db.prepare('SELECT state FROM documents WHERE page = ?').get(page) as { state: Uint8Array } | undefined)?.state,
    saveDocument: (page: string, state: Uint8Array) => { db.prepare('INSERT INTO documents VALUES (?, ?) ON CONFLICT DO UPDATE SET state = excluded.state').run(page, state) },

    /** Kept before it's sent, so nothing is lost if the answer from the website never arrives. */
    addVersion: (page: string, { version, content, by, publishedAt }: Release) => {
      db.prepare('INSERT OR IGNORE INTO versions (version, page, content, published_by, published_at) VALUES (?, ?, ?, ?, ?)').run(version, page, JSON.stringify(content), by, publishedAt)
    },
    version: (page: string, version: string): Release | undefined => {
      const row = db.prepare('SELECT * FROM versions WHERE page = ? AND version = ? AND reached_website = 1').get(page, version) as Row | undefined
      return row && release(row)
    },
    versions: (page: string): Release[] =>
      (db.prepare('SELECT * FROM versions WHERE page = ? AND reached_website = 1 ORDER BY published_at DESC, rowid DESC LIMIT 100').all(page) as Row[]).map(release),

    live: (page: string): Release | undefined => {
      const row = db.prepare('SELECT versions.* FROM live JOIN versions USING (version) WHERE live.page = ?').get(page) as Row | undefined
      return row && release(row)
    },
    setLive: (page: string, version: string) => {
      db.prepare('UPDATE versions SET reached_website = 1 WHERE version = ?').run(version)
      db.prepare('INSERT INTO live VALUES (?, ?) ON CONFLICT DO UPDATE SET version = excluded.version').run(page, version)
    },
    /** The id and version of everything live, as the website last said. */
    liveVersions: () => Object.fromEntries((db.prepare('SELECT page, version FROM live').all() as Row[]).map((row) => [String(row.page), String(row.version)])),
    knows: (version: string) => !!db.prepare('SELECT 1 FROM versions WHERE version = ?').get(version),
    /** The website decides what is live, so this takes its word. */
    matchWebsite: (live: Record<string, string>) => {
      const before = store.liveVersions()
      for (const [page, version] of Object.entries(live)) if (before[page] !== version) store.setLive(page, version)
      for (const page of Object.keys(before)) if (!Object.hasOwn(live, page)) store.setDown(page)
      // An entry that's live on the website exists, even if this admin has never heard of it.
      for (const id of Object.keys(live)) if (id.includes('/') && !store.entry(id)) store.addEntry(id, 'The website')
    },
    setDown: (page: string) => { db.prepare('DELETE FROM live WHERE page = ?').run(page) },

    entry: (id: string): EntryRow | undefined => {
      const row = db.prepare('SELECT * FROM entries WHERE id = ?').get(id) as Row | undefined
      return row && entry(row)
    },
    entries: (collection: string): EntryRow[] => (db.prepare('SELECT * FROM entries WHERE collection = ? ORDER BY made_at DESC, rowid DESC').all(collection) as Row[]).map(entry),
    addEntry: (id: string, by: string, slug = id.split('/')[1] ?? '') => {
      const collection = id.split('/')[0]!
      db.prepare('INSERT INTO entries VALUES (?, ?, ?, ?, ?, NULL)').run(id, collection, slug, by, new Date().toISOString())
    },
    setSlug: (id: string, slug: string) => { db.prepare('UPDATE entries SET slug = ? WHERE id = ?').run(slug, id) },
    setDeleted: (id: string, deleted: boolean) => { db.prepare('UPDATE entries SET deleted_at = ? WHERE id = ?').run(deleted ? new Date().toISOString() : null, id) },
    media: (id: string): MediaRow | undefined => {
      const row = db.prepare('SELECT * FROM media WHERE id = ?').get(id) as Row | undefined
      return row && media(row)
    },
    allMedia: (): MediaRow[] => (db.prepare('SELECT * FROM media ORDER BY added_at DESC, rowid DESC').all() as Row[]).map(media),
    /** Adding one that was deleted brings it back. */
    addMedia: (id: string, name: string, size: number, by: string) => {
      db.prepare('INSERT INTO media VALUES (?, ?, ?, ?, ?, NULL) ON CONFLICT DO UPDATE SET deleted_at = NULL').run(id, name, size, by, new Date().toISOString())
    },
    setMediaDeleted: (id: string, deleted: boolean) => { db.prepare('UPDATE media SET deleted_at = ? WHERE id = ?').run(deleted ? new Date().toISOString() : null, id) },
    close: () => db.close(),
  }
  return store
}
export type Store = ReturnType<typeof openStore>
