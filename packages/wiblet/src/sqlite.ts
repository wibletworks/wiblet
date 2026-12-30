// What plugins kept before the website had a Postgres database. It was a SQLite file for each one.
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

/** Every row of the tables and columns that are still called the same. The files stay as they are. */
export const oldRows = (folder: string) => function* (plugin: string, columns: Map<string, Set<string>>) {
  const file = join(folder, `${plugin}.db`)
  if (!existsSync(file)) return
  const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as typeof import('node:sqlite')
  const old = new DatabaseSync(file, { readOnly: true })
  try {
    for (const [table, names] of columns) {
      if (!old.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)) continue
      // Postgres reads each one by what its column is, so 1 becomes true and a time becomes a time.
      for (const row of old.prepare(`SELECT * FROM "${table}"`).iterate()) yield { table, row: Object.fromEntries(Object.entries(row).filter(([name]) => names.has(name)).map(([name, value]) => [name, value === null || value instanceof Uint8Array ? value : String(value)])) }
    }
  } finally { old.close() }
}
/** Whether there's any of that. */
export const hasOldRows = (folder: string, plugins: string[]) => plugins.some((one) => existsSync(join(folder, `${one}.db`)))
