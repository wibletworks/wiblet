import React, { type ReactNode } from 'react';
import Content from '@theme-original/DocItem/Content';
import { useDoc } from '@docusaurus/plugin-content-docs/client';
import Worker, { OPENS } from '../../../Worker';

/** What stands above a guide: a plan or offline preview note, or the worker who opens its part. */
export default function WithWhatIsAbove(props: { children: ReactNode }): ReactNode {
  const { frontMatter, metadata } = useDoc(), { plan, preview } = frontMatter as { plan?: boolean; preview?: boolean }, opens = OPENS[metadata.permalink];
  return <>
    {opens && <Worker name={opens} />}
    {plan && <p className="plan-note"><strong>A plan, for maintainers.</strong> It says what Wiblet should do or why something was chosen. Much of it doesn’t exist yet.</p>}
    {preview && <p className="preview-note"><strong>Offline preview.</strong> This guide describes contracts, examples or checks on your own computer. It does not mean you can install a plugin, open a form or send email in the running site.</p>}
    <Content {...props} />
  </>;
}
