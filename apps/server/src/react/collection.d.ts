// SPDX-License-Identifier: MIT
/** What the project’s wiblet.json says of its collection. The compile step writes it: bundle.ts. */
declare module 'wiblet:collection' {
  const collection: { titleField: string; fields: { id: string; label: string; type: string }[]; ready: { id: string; label: string; type: string }[] };
  export default collection;
}
