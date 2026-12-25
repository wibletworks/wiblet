import React, { type ReactNode } from 'react';
import Content from '@theme-original/DocItem/Content';
import { useDoc } from '@docusaurus/plugin-content-docs/client';
import Worker, { OPENS } from '../../../Worker';

/** What stands above a guide: that it is a plan, or the worker who opens its part. */
export default function WithWhatIsAbove(props: { children: ReactNode }): ReactNode {
  const { frontMatter, metadata } = useDoc(), plan = (frontMatter as { plan?: boolean }).plan, opens = OPENS[metadata.permalink];
  return <>
    {opens && <Worker name={opens} />}
    {plan && <p className="plan-note"><strong>A plan, for maintainers.</strong> It says what Wiblet should do or why something was chosen. Much of it doesn’t exist yet.</p>}
    <Content {...props} />
  </>;
}
