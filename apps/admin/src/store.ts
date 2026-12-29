// What the admin remembers: drafts, published versions, and the website it last spoke to. One SQLite file.
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { Content, Release, SiteDescription } from 'wiblet'

export interface Draft { content: Content; revision: number; editedBy: string; editedAt: string }

export function openStore(file: string) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true })
  const db = new DatabaseSync(file)
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS website (one INTEGER PRIMARY KEY CHECK (one = 1), description TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS drafts (page TEXT PRIMARY KEY, content TEXT NOT NULL, revision INTEGER NOT NULL, edited_by TEXT NOT NULL, edited_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS versions (version TEXT PRIMARY KEY, page TEXT NOT NULL, content TEXT NOT NULL, published_by TEXT NOT NULL, published_at TEXT NOT NULL, reached_website INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS live (page TEXT PRIMARY KEY, version TEXT NOT NULL REFERENCES versions);
  `)
  type Row = Record<string, string | number>
  const release = (row: Row): Release => ({ version: String(row.version), publishedAt: String(row.published_at), by: String(row.published_by), content: JSON.parse(String(row.content)) })

  const store = {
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
    /** The website decides what is live. This takes its word, including versions that this admin never sent. */
    matchWebsite: (live: Record<string, Release>) => {
      db.exec('BEGIN')
      try {
        db.exec('DELETE FROM live')
        for (const [page, release] of Object.entries(live)) {
          store.addVersion(page, release)
          store.setLive(page, release.version)
        }
        db.exec('COMMIT')
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },
    close: () => db.close(),
  }
  return store
}
export type Store = ReturnType<typeof openStore>
