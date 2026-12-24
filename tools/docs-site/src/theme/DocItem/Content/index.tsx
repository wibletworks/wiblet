import React, { type ReactNode } from 'react';
import Content from '@theme-original/DocItem/Content';
import { useDoc } from '@docusaurus/plugin-content-docs/client';

export default function WithPlanNote(props: { children: ReactNode }): ReactNode {
  const plan = (useDoc().frontMatter as { plan?: boolean }).plan;
  return <>
    {plan && <p className="plan-note"><strong>A plan, for maintainers.</strong> It says what Wiblet should do or why something was chosen. Much of it doesn’t exist yet.</p>}
    <Content {...props} />
  </>;
}
