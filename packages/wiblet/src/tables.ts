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

/** What a build that doesn't know about a change would trip over. */
const BREAKS = /\bDROP\s+(?:TABLE|COLUMN|VIEW|SCHEMA|TYPE|FUNCTION|SEQUENCE)\b|\bDROP\s+(?!TABLE|INDEX|CONSTRAINT|NOT\b|DEFAULT|IDENTITY|TRIGGER)"?\w+|\bRENAME\b|\bTRUNCATE\b|\bSET\s+NOT\s+NULL\b|\bALTER\s+(?:COLUMN\s+)?"?\w+"?\s+(?:SET\s+DATA\s+)?TYPE\b|\bADD\s+(?:COLUMN\s+)?(?:IF\s+NOT\s+EXISTS\s+)?(?![^,;]*\b(?:DEFAULT|GENERATED)\b)[^,;]*\bNOT\s+NULL\b/i
export function checkTables({ name, title, tables = [], reads = [] }: Pick<Plugin, 'name' | 'title' | 'tables' | 'reads'>, others: string[]) {
  if (/^(public|wiblet|information_schema|pg_.*)$/.test(schemaOf(name))) throw new Error(`A plugin can’t be called "${name}", because the database has a use for that name`)
  const found = tables.find((one) => typeof one === 'string' && BREAKS.test(one.replaceAll(/--.*$|'(?:[^']|'')*'/gm, '')))
  if (found) throw new Error(`A change to the tables of ${title} would break the builds from before it: ${sqlOf(found).trim().split('\n')[0]!.slice(0, 80)}. Only add to tables, so that going back to an older build works. If no older build is needed any more, write it as { sql: '…', breaksOlder: true }`)
  for (const one of reads) if (one !== 'content' && !(/^[a-z][a-z0-9_]*\.[a-z_][a-z0-9_]*$/.test(one) && others.includes(one.split('.')[0]!))) throw new Error(`${title} can’t read "${one}". Name a table of another of the site’s plugins, such as "forms.answers", or "content" for what’s published`)
}

/** What a plugin's tables are kept under. */
export const schemaOf = (plugin: string) => plugin.replaceAll('-', '_')
/** Whether a plugin needs the website to have a database. */
export const hasData = ({ tables, reads }: Pick<Plugin, 'tables' | 'reads'>) => !!tables?.length || !!reads?.some((one) => one !== 'content')
