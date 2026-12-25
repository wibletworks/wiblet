/** Whether a project is written in React, by its template’s file. */
export const inReact = (entry: string): boolean => /\.[jt]sx$/.test(entry);
/** Before the name of each of Wiblet’s own files in a module and in its source map. */
export const OWN = 'wiblet';
