import { relative } from 'node:path'
import { buildSite } from 'wiblet/build'

console.log(`Built ${relative(process.cwd(), await buildSite({ root: import.meta.dirname }))}`)
