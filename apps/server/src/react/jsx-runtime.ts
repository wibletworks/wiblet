// SPDX-License-Identifier: MIT
import { Fragment, jsx as make, jsxs as makes } from 'react/jsx-runtime';
import type { ReactNode } from 'react';
import { Editable, Field, forStyle, InDrawing, marked, words } from './fields.ts';
import { current, drawable, here, stop, use } from './now.ts';
export { Fragment };

type Props = { [name: string]: unknown };
/** One element with a field as all that it holds. The mark goes on it, so the page needs nothing more. */
function Holds({ tag, own, of }: { tag: string; own: Props; of: Editable }): ReactNode {
  const now = current()!; use(now, of, true);
  const { shown, words: inside } = words(of, now);
  return make(tag as 'b', { ...own, ...(shown ? marked(of, now) : {}), children: inside });
}
const VOID = /^(area|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/;
const plainWords = (c: unknown, tag: string, at: () => Error): string => {
  if (Array.isArray(c)) return c.map(x => plainWords(x, tag, at)).join('');
  if (c === null || c === undefined || typeof c === 'boolean') return '';
  if (c instanceof Editable) return tag === 'style' ? forStyle(c) : String(c);
  const e = c as { type?: unknown; props?: Props };
  if (typeof c !== 'object') return String(c);
  return e.type === Fragment ? plainWords(e.props!.children, tag, at) : stop(`<${tag}> holds an element, and only words can stand there.`, 'write its words.', at());
};

export function element(made: Function, type: unknown, props: Props, key: string | undefined, several: boolean): ReactNode {
  const at = () => here(made);
  drawable(type, at);
  if (typeof type === 'string') {
    for (const name of Object.keys(props)) {
      if (name !== 'children' && (typeof props[name] === 'function' || /^on[A-Z]/.test(name) && props[name])) stop(name === 'action' || name === 'formAction' ? `<${type}> has a function as its ${name}, and pages can’t have any yet.` : `<${type}> has ${name}, which needs a script in the visitor’s browser, and pages can’t have any yet.`, 'take it out. A link, a <details> or CSS can do a lot of it.', at());
    }
    if (VOID.test(type) && props.children !== undefined && props.children !== null) stop(`<${type}> can’t have anything in it.`, `write <${type} />, and put the rest after it.`, at());
    if (typeof props.style === 'string') stop(`The style of <${type}> is written as words.`, 'write it as React has it: style={{ color: \'red\' }}.', at());
    if (props.style && Object.values(props.style).some(v => v instanceof Editable)) props = { ...props, style: Object.fromEntries(Object.entries(props.style).map(([k, v]) => [k, v instanceof Editable ? forStyle(v) : v as unknown])) };
    const among = Array.isArray(props.children) ? props.children as unknown[] : [props.children];
    if (among.some(c => typeof c === 'function')) stop(`<${type}> has a function among its children, and nothing would be drawn for it.`, 'call it, or write it as a component: <Name />.', at());
    if (type === 'title' || type === 'style' || type === 'textarea' || type === 'option') { if (props.children !== undefined) props = { ...props, children: plainWords(props.children, type, at) }; several = false; }
    else if (props.children instanceof Editable && !(props.children instanceof Field && props.children.kind.type === 'image')) { const { children: of, ...own } = props; return make(Holds as never, { tag: type, own, of } as never, key); }
    const odd = among.find(c => typeof c === 'object' && c !== null && !Array.isArray(c) && !('$$typeof' in c) && !(Symbol.iterator in c));
    if (odd) stop(`<${type}> holds ${odd instanceof Date ? 'a date' : 'an object'}, which React can’t draw.`, odd instanceof Date ? 'write it as words first, with Intl.DateTimeFormat.' : 'draw what is in it, one by one.', at());
    if ((type === 'svg' || type === 'foreignObject') && props.children !== undefined) { props = { ...props, children: (several ? makes : make)(InDrawing.Provider as never, { value: type === 'svg', children: props.children } as never) }; several = false; }
  }
  return (several ? makes : make)(type as never, props as never, key);
}
export function jsx(type: unknown, props: Props, key?: string): ReactNode { return element(jsx, type, props, key, false); }
export function jsxs(type: unknown, props: Props, key?: string): ReactNode { return element(jsxs, type, props, key, true); }
