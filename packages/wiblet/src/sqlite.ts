// Brings what a plugin kept before the website had a Postgres database. It was a SQLite file for each one.
import { existsSync } from 'node:fs'
import { join } from 'node:path'

/** Copies the tables and columns that are still called the same. The file stays where it is. */
export const copyOver = (folder: string) => async (plugin: string, columns: Map<string, Set<string>>, add: (table: string, row: Record<string, unknown>) => Promise<void>) => {
  const file = join(folder, `${plugin}.db`)
  if (!existsSync(file)) return
  const { DatabaseSync } = await import('node:sqlite')
  const old = new DatabaseSync(file, { readOnly: true })
  try {
    let count = 0
    for (const [table, names] of columns) {
      if (!old.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)) continue
      for (const row of old.prepare(`SELECT * FROM "${table}"`).iterate()) {
        // Postgres reads each one by what its column is, so 1 becomes true and a time becomes a time.
        await add(table, Object.fromEntries(Object.entries(row).filter(([name]) => names.has(name)).map(([name, value]) => [name, value === null || value instanceof Uint8Array ? value : String(value)])))
        count++
      }
    }
    if (count) console.log(`Copied ${count} rows from the plugin ${plugin}’s old database.`)
  } finally { old.close() }
}
