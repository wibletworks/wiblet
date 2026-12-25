// SPDX-License-Identifier: MIT
import React, { type ReactNode } from 'react';
import { element } from './jsx-runtime.ts';
import { here, stop } from './now.ts';
// @ts-expect-error Its types are written for `import React = require('react')`. The bundle takes each name from the module.
export * from 'react';
// What only does something in a visitor’s browser. React would draw the page without a word, and nothing would ever happen.
const needs = (name: string) => { const hook = (): never => stop(`${name} needs a script in the visitor’s browser, and pages can’t have any yet.`, 'take it out. What a page shows comes from what is in Wiblet, and is drawn once.', here(hook)); return hook; };
export const useState = needs('useState'), useReducer = needs('useReducer'), useEffect = needs('useEffect'), useLayoutEffect = needs('useLayoutEffect'), useInsertionEffect = needs('useInsertionEffect'), useSyncExternalStore = needs('useSyncExternalStore'),
  useTransition = needs('useTransition'), useOptimistic = needs('useOptimistic'), useActionState = needs('useActionState'), useDeferredValue = needs('useDeferredValue');
/** What JSX becomes, for whoever writes it out. It is looked at like JSX. */
export function createElement(type: unknown, props?: { [name: string]: unknown } | null, ...children: unknown[]): ReactNode {
  const { key, ...own } = props ?? {};
  return element(createElement, type, { ...own, ...(children.length ? { children: children.length > 1 ? children : children[0] } : {}) }, key === undefined ? undefined : String(key), children.length > 1);
}
export default { ...React, createElement, useState, useReducer, useEffect, useLayoutEffect, useInsertionEffect, useSyncExternalStore, useTransition, useOptimistic, useActionState, useDeferredValue };
