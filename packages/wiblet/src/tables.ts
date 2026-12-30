// What a plugin says about its tables, and how it asks for what's in them. database.ts has the rest.
import type { Plugin } from './plugins.ts'

/** Asks the database. What's in ${} travels apart from the words, so nobody can write SQL with it. */
export interface Database {
  <Row extends object = Record<string, unknown>>(words: TemplateStringsArray, ...values: unknown[]): Promise<Row[]>
  /** For words that code puts together. The values go where it says $1, $2 and so on. */
  query: <Row extends object = Record<string, unknown>>(words: string, values?: unknown[]) => Promise<Row[]>
  /** Everything in it happens, or none of it does. */
  transaction: <Result>(work: (database: Database) => Promise<Result>) => Promise<Result>
}

/** A change to a plugin's tables. */
export type TableChange = string | { sql: string; /** A build from before this can't work with the tables any more, so none of those can be put back. */ breaksOlder: true }
export const sqlOf = (change: TableChange) => (typeof change === 'string' ? change : change.sql)

/** Splits at what isn't inside brackets. */
function split(words: string, at: string) {
  const parts = ['']
  let deep = 0
  for (const one of words) { if (one === '(') deep++; else if (one === ')') deep--; if (one === at && !deep) parts.push(''); else parts[parts.length - 1] += one }
  return parts.map((one) => one.trim()).filter(Boolean)
}
const NAME = String.raw`(?:"[^"]+"|[\w.]+)`
/** The part of a change that a build which doesn't know about it might trip over. Only what's known to be harmless passes. */
export function breaks(sql: string) {
  const words = sql.replaceAll(/\$(\w*)\$[^]*?\$\1\$|'(?:[^']|'')*'|--.*$|\/\*[^]*?\*\//gm, (one) => (one.startsWith('-') || one.startsWith('/') ? ' ' : "''")).replaceAll(/\s+/g, ' ')
  const is = (one: string, pattern: string) => new RegExp(`^${pattern}`, 'i').exec(one)
  // Nothing uses a table that's only made here.
  const made = new Set<string>()
  return split(words, ';').find((one) => {
    const table = is(one, `CREATE (?:UNLOGGED )?TABLE (?:IF NOT EXISTS )?(${NAME})`)
    if (table) { made.add(table[1]!.toLowerCase()); return false }
    if (is(one, 'CREATE (?!UNIQUE)|INSERT |UPDATE |COMMENT |SELECT |WITH |ALTER TYPE [^ ]+ ADD VALUE ')) return false
    const unique = is(one, `CREATE UNIQUE INDEX .*? ON (?:ONLY )?(${NAME})`)
    if (unique) return !made.has(unique[1]!.toLowerCase())
    const change = is(one, `ALTER TABLE (?:IF EXISTS )?(?:ONLY )?(${NAME}) (.*)`)
    if (!change) return true
    return !made.has(change[1]!.toLowerCase()) && split(change[2]!, ',').some((action) => {
      if (is(action, `ALTER (?:COLUMN )?${NAME} (?:SET DEFAULT |DROP NOT NULL)`)) return false
      if (!is(action, 'ADD ') || is(action, 'ADD (?:CONSTRAINT|UNIQUE|CHECK|PRIMARY|FOREIGN|EXCLUDE)\\b')) return true
      return / NOT NULL| PRIMARY KEY/i.test(action) && !/ DEFAULT | GENERATED /i.test(action)
    })
  })
}
export function checkTables({ name, title, tables = [], reads = [] }: Pick<Plugin, 'name' | 'title' | 'tables' | 'reads'>, others: string[]) {
  if (/^(public|wiblet|information_schema|pg_.*)$/.test(schemaOf(name))) throw new Error(`A plugin can’t be called "${name}", because the database has a use for that name`)
  const found = tables.map((one) => typeof one === 'string' && breaks(one)).find(Boolean)
  if (found) throw new Error(`A change to the tables of ${title} might break the builds from before it: ${found.slice(0, 80)}. Only add to tables, so that going back to an older build works. If no older build is needed any more, write it as { sql: '…', breaksOlder: true }`)
  for (const one of reads) if (one !== 'content' && !(/^[a-z][a-z0-9_]*\.[a-z_][a-z0-9_]*$/.test(one) && others.includes(one.split('.')[0]!))) throw new Error(`${title} can’t read "${one}". Name a table of another of the site’s plugins, such as "forms.answers", or "content" for what’s published`)
}

/** What a plugin's tables are kept under. */
export const schemaOf = (plugin: string) => plugin.replaceAll('-', '_')
/** Whether a plugin needs the website to have a database. */
export const hasData = ({ tables, reads }: Pick<Plugin, 'tables' | 'reads'>) => !!tables?.length || !!reads?.some((one) => one !== 'content')
