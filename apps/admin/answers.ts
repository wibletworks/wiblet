// Writes src/answers.ts: what every operation gives back, as JSON Schema, worked out from its TypeScript. Nobody writes that by hand, so it can't say something else than the code does. A test says when this has to run again.
//   node apps/admin/answers.ts
import { writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { API, SymbolFlags, TypeFlags, type Symbol, type Type } from 'typescript/sync'
import type { Schema } from './src/api.ts'

export const FILE = join(import.meta.dirname, 'src/answers.ts')

/** One to a line, so a change only shows where it is. */
const lines = (all: Record<string, Schema>) => `{\n${Object.entries(all).map(([name, one]) => `  ${name}: ${JSON.stringify(one)},\n`).join('')}}`

export function describeAnswers() {
  const api = new API({ cwd: resolve(import.meta.dirname, '../..') })
  try {
    const file = join(import.meta.dirname, 'src/operations.ts')
    const project = api.createSnapshot({ openFiles: [file] }).getDefaultProjectForFile(file)!
    const { checker } = project
    // Problem is what the API calls an answer that went wrong.
    const named: Record<string, Schema> = { Problem: {} }
    const names = new Map<number, string>()

    const nameOf = (type: Type) => {
      const name = (type.getAliasSymbol() ?? type.getSymbol())?.name
      return name && /^[A-Z][A-Za-z0-9]+$/.test(name) && !['Array', 'Record', 'Partial', 'Readonly', 'Required', 'Omit', 'Pick', 'Promise'].includes(name) ? name : undefined
    }
    function describe(type: Type): Schema {
      const { flags } = type
      if (flags & TypeFlags.StringLiteral || flags & TypeFlags.NumberLiteral || flags & TypeFlags.BooleanLiteral) return { const: (type as Type & { value: string | number | boolean }).value }
      if (flags & TypeFlags.String || flags & TypeFlags.TemplateLiteral) return { type: 'string' }
      if (flags & TypeFlags.Number) return { type: 'number' }
      if (flags & TypeFlags.Boolean) return { type: 'boolean' }
      if (flags & TypeFlags.Null) return { type: 'null' }
      const what = type.getSymbol()?.name
      if (what === 'Date') return { type: 'string', format: 'date-time' }
      if (/^(Map|Set|WeakMap|WeakSet|Buffer|ArrayBuffer|Uint8Array|RegExp|Error|URL)$/.test(what ?? '') || flags & TypeFlags.BigInt) throw new Error(`An operation gives back a ${what ?? 'BigInt'}, which JSON can’t hold.`)
      if (flags & TypeFlags.Union) return called(type, () => union((type as Type & { getTypes: () => readonly Type[] }).getTypes()))
      if (checker.isArrayType(type) || checker.isTupleType(type)) return { type: 'array', items: union(checker.getTypeArguments(type as never)) }
      if (flags & TypeFlags.Object || flags & TypeFlags.Intersection) return called(type, () => shape(type))
      // Anything can be in there, such as the content of a field.
      return {}
    }
    function union(all: readonly Type[]): Schema {
      const said = all.filter(({ flags }) => !(flags & TypeFlags.Undefined)).map(describe)
      const some = [...new Map(said.map((one) => [JSON.stringify(one), one])).values()]
      if (some.some((one) => !Object.keys(one).length)) return {}
      const words = some.filter((one) => 'const' in one)
      if (words.length === 2 && words.every((one) => typeof one.const === 'boolean')) some.splice(0, some.length, ...some.filter((one) => !('const' in one)), { type: 'boolean' })
      else if (words.length > 1) some.splice(0, some.length, ...some.filter((one) => !('const' in one)), { enum: words.map((one) => one.const) })
      return some.length === 1 ? some[0]! : { anyOf: some }
    }
    /** Once for each type that has a name, because one can be inside itself. */
    function called(type: Type, describe: () => Schema): Schema {
      const name = nameOf(type)
      if (!name) return describe()
      const known = names.get(type.id)
      if (known) return { $ref: `#/components/schemas/${known}` }
      let free = name
      for (let count = 2; free in named; count++) free = `${name}${count}`
      names.set(type.id, free)
      named[free] = {}
      named[free] = describe()
      return { $ref: `#/components/schemas/${free}` }
    }
    function shape(type: Type): Schema {
      const properties: Record<string, Schema> = {}
      const required: string[] = []
      for (const one of checker.getPropertiesOfType(type)) {
        const its = checker.getTypeOfSymbol(one)
        // JSON has no way to say these.
        if (checker.getSignaturesOfType(its, 0).length || its.flags & TypeFlags.Never || its.flags & TypeFlags.Undefined) continue
        properties[one.name] = describe(its)
        const mayBeMissing = one.flags & SymbolFlags.Optional || its.flags & TypeFlags.Union && (its as Type & { getTypes: () => readonly Type[] }).getTypes().some(({ flags }) => flags & TypeFlags.Undefined)
        if (!mayBeMissing) required.push(one.name)
      }
      const index = checker.getIndexInfosOfType(type)[0]
      return { type: 'object', ...(Object.keys(properties).length && { properties }), ...(required.length && { required }), ...(index && { additionalProperties: describe(index.valueType) }) }
    }

    const operations = checker.getExportsOfModule(checker.getSymbolAtLocation(project.program.getSourceFile(file)!)!).find((one: Symbol) => one.name === 'operations')!
    const answers = Object.fromEntries(checker.getPropertiesOfType(checker.getTypeOfSymbol(operations)).map((one: Symbol) => {
      const run = checker.getTypeOfSymbol(checker.getPropertyOfType(checker.getTypeOfSymbol(one), 'run')!)
      return [one.name, describe(checker.getAwaitedType(checker.getReturnTypeOfSignature(checker.getSignaturesOfType(run, 0)[0]!)!)!)]
    }))
    delete named.Problem
    return `// Made by apps/admin/answers.ts from what the operations give back. Don't change it here: run node apps/admin/answers.ts.\nimport type { Schema } from './api.ts'\n\nexport const answers: Record<string, Schema> = ${lines(answers)}\n\nexport const parts: Record<string, Schema> = ${lines(named)}\n`
  } finally { api.close() }
}

if (import.meta.main) writeFileSync(FILE, describeAnswers())
