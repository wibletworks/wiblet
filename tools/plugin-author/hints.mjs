// Words for a refusal. The kit has already said no by the time these are asked,
// so a gap here can make a message vaguer and can never let something through.
const hints = [
  ['same version with different bytes', 'You kept this version with other files. Raise “version”, or restore the files.'],
  ['publisher conflict', 'A kept version has another publisher. A plugin keeps its publisher.'],
  ['needs', 'This command checks one package by itself. For one that needs others, use planProject from the plugin kit with all of them.'],
  ['guides', 'Name two different Markdown files that exist and aren’t empty: one for staff, one for developers.'],
  ['version', 'Use three numbers, such as 1.0.0.'],
  ['build pin', '“site” can’t be an ID. An ID and a publisher have up to 61 characters.'],
  ['contract', 'This kit knows contract 1 only.'],
  ['duplicate key', 'The same name is there twice in one object.'],
  ['integer', 'Numbers are whole and not negative.'],
  ['plugin.json', 'It needs publisher, id, version, contract, name, says, guides and needs. A name the kit doesn’t know is refused.'],
  [/^tables\..*\.keep/, 'Every state needs exactly one rule that says how many days its entries are kept, from 1 to 3650.'],
  [/^tables\..*\.personal/, 'Every column with something a visitor wrote is listed under “personal”.'],
  [/^tables\./, 'A column is “form”, “text?”, “long?”, “email?” or “answers”, or the table’s own name with “?”. “state” is a list of names.'],
  [/^operations\..*\.by$/, '“list” is by read, “move” and “set” by handle, “export” by export, “delete” by delete. The right must stand under “rights”.'],
  [/^operations\./, 'Compare the operation with the same kind in the template, and check the names of its table, columns and states.'],
  ['rights', 'Each right needs words, and at least one operation that uses it.'],
  ['settings', 'Only one email address can be a setting, and only for a plugin that uses or provides email.'],
  ['uses', 'The only service is email.transactional, major 1, for submission.notice, and the plugin must take a visitor’s submission.'],
  ['secrets', 'Only a provider of email can ask for a secret.'],
];
export const declarationHint = at => hints.find(([key]) => typeof key === 'string' ? at === key || at.startsWith(key + '.') : key.test(at))?.[1]
  ?? 'Compare that part with the package that “wiblet-plugin new” makes.';

/** The first thing wrong with the pages, for an author. `site` is the whole site file, or false for the plugin’s own pages. */
export function pageProblem(manifest, report, input, pages, site) {
  const table = manifest.tables?.[input.table], own = manifest.operations ?? {};
  if (!table) return 'The table “' + input.table + '” isn’t in plugin.json.';
  if (!table.list.includes('state') || table.personal.includes('state')) return 'The table has to have “state” under “list” and not under “personal”.';
  const can = key => report.mcp.candidates.some(c => c.name === report.pin.id + '.' + key) && (own[key].of ?? own[key].in) === input.table;
  if (!Array.isArray(input.exports) || new Set(input.exports).size !== input.exports.length) return '“exports” is a list of operations, each once.';
  const strange = input.exports.find(key => typeof key !== 'string' || !can(key));
  if (strange !== undefined) return 'The operation “' + strange + '” can’t be exported. Only a list or a move on this table can.';
  if (site && (Object.keys(site).sort().join() !== 'pages,plugin,version' || site.version !== 1 || site.plugin !== report.pin.id))
    return 'It has exactly “version” 1, “plugin” with this plugin’s ID, and “pages”.';
  if (!Array.isArray(pages) || !pages.length || pages.length > 8) return 'There are one to eight pages.';
  const prefix = (site ? 'site.' : '') + report.pin.id + '.', seen = new Set();
  const words = (value, limit) => typeof value === 'string' && value.trim() && value.length <= limit && !/[\p{Cc}\p{Cf}\p{Cs}]/u.test(value);
  for (const [n, page] of pages.entries()) {
    const said = 'Page ' + (n + 1) + (typeof page?.id === 'string' ? ' (' + page.id.slice(0, 80) + ')' : '') + ': ';
    if (!page || typeof page !== 'object' || Array.isArray(page)) return said + 'it has to be an object.';
    const odd = Object.keys(page).find(key => !['version', 'id', 'title', 'right', 'read', 'blocks', 'move', 'custom'].includes(key));
    if (odd) return said + '“' + odd + '” isn’t part of a page. There is no HTML, style or script.';
    if (page.version !== 1) return said + '“version” is 1.';
    if (typeof page.id !== 'string' || !page.id.startsWith(prefix) || !/^[a-z][a-z0-9-]{0,60}$/.test(page.id.slice(prefix.length))) return said + 'its ID starts with “' + prefix + '” and ends in small letters, digits and dashes.';
    if (seen.has(page.id)) return said + 'another page has this ID.';
    seen.add(page.id);
    if (!words(page.title, 40)) return said + 'the title has 1 to 40 characters.';
    if (!can(page.read) || own[page.read].do !== 'list' || page.right !== 'read') return said + '“read” names an operation that lists this table, and “right” is “read”.';
    if (site && !input.exports.includes(page.read)) return said + 'the plugin doesn’t export “' + page.read + '”. A site can use only what is under “exports” in pages.json.';
    if ('move' in page) {
      const move = page.move?.operation;
      if (!can(move) || own[move].do !== 'move' || page.move.right !== 'handle' || Object.keys(page.move).length !== 2) return said + '“move” names an operation that moves entries of this table, with “right” “handle”.';
      if (site && !input.exports.includes(move)) return said + 'the plugin doesn’t export “' + move + '”. A site can use only what is under “exports” in pages.json.';
    }
    if (!Array.isArray(page.blocks) || !page.blocks.length || page.blocks.length > 3) return said + 'it has one to three blocks.';
    const last = page.blocks.at(-1);
    if (!['table', 'list'].includes(last?.kind)) return said + 'the last block is a table or a list.';
    if (!Number.isInteger(last.size) || last.size < 1 || last.size > 30) return said + '“size” is a whole number from 1 to 30.';
    const field = Array.isArray(last.columns) && last.columns.find(c => c?.field !== 'form');
    if (field) return said + 'this kit can show only the column “form”. The state is always there, and what visitors wrote stays private.';
    if (!Array.isArray(last.columns) || last.columns.length !== 1 || !words(last.columns[0].label, 20)) return said + 'it has the column “form” once, with a label of 1 to 20 characters.';
    if (page.blocks.slice(0, -1).some(b => !(b?.kind === 'heading' && words(b.words, 40)) && !(b?.kind === 'text' && words(b.words, 120)))) return said + 'a heading has 1 to 40 characters and a text 1 to 120, both under “words”.';
  }
  return 'The kit refuses these pages. Compare them with what “wiblet-plugin new” makes.';
}
