// For checks that need the site’s own code to do something else. It comes as text and runs on its own, so it can’t bring in what it is made from.

/** This code with more written after it, where `t` is what it exported. What it exports then is up to that. */
export const rewritten = (code: string, more: string): string => {
  const [end, names] = /export\s*\{([^}]*)\};?\s*$/.exec(code) ?? [];
  if (end === undefined) throw new Error('the code doesn’t end with what it exports');
  return `const t = (() => {\n${code.slice(0, -end.length)}return { ${names!.split(',').map(n => n.trim()).filter(Boolean).map(n => { const [from, to = from] = n.split(/\s+as\s+/); return `${to}: ${from}`; }).join(', ')} };\n})();\n${more}`;
};
/** Gives a page, or all of a browser’s, this code in place of the one the server has. */
export const recode = (on: any, more: string) => on.route(/\/workbench\/site\/\w+\.js(\?\d+)?$/, async (r: any) => { const real = await r.fetch(); await r.fulfill({ response: real, body: rewritten(await real.text(), more) }); });
/** Whether this is the frame that the site’s code runs behind, and not one that shows a page. */
export const isWall = (frame: any): boolean => new URL(frame.url(), 'http://none').pathname === '/workbench/site-code';
