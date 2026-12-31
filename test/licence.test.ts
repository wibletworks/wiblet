import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

const root = join(import.meta.dirname, '..')

test('nothing that ends up inside a website comes from the platform', () => {
  for (const folder of ['packages/wiblet', 'packages/create-wiblet', 'sites/docs']) {
    assert.equal(JSON.parse(readFileSync(join(root, folder, 'package.json'), 'utf8')).license, 'MIT')
    for (const file of readdirSync(join(root, folder), { recursive: true, encoding: 'utf8' })) {
      if (!/\.tsx?$/.test(file) || /(^|\/)(node_modules|dist|\.wiblet)\//.test(file)) continue
      for (const [, from] of readFileSync(join(root, folder, file), 'utf8').matchAll(/(?:from|import)\s*\(?'([^']+)'/g)) assert.doesNotMatch(from!, /@wiblet\/admin|(^|\/)apps\//, `${folder}/${file}`)
    }
  }
})
