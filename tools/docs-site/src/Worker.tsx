import React, { type ReactNode } from 'react';
import ThemedImage from '@theme/ThemedImage';

/** The drawings’ own proportions, so that the room is there before they come. */
const CREW = { runner: [1018, 886], editor: [793, 852], compositor: [1025, 900], machinist: [933, 907], lamplighter: [878, 850] } as const;
/** One of The Wiblet Works’ six workers, by day and by night. It is decoration: the words beside it say everything. One to a page. See apps/admin/src/brand/NOTICE.md. */
export default function Worker({ name }: { name: keyof typeof CREW }): ReactNode {
  const [wide, high] = CREW[name];
  return <ThemedImage className="worker" alt="" width={Math.round(160 * wide / high)} height={160} sources={{ light: `/${name}-day.svg`, dark: `/${name}-night.svg` }} />;
}

/** Who opens each part of the guides: the one whose job it is about. */
export const OPENS: { [slug: string]: keyof typeof CREW } = { '/': 'runner', '/use/': 'editor', '/build/': 'compositor', '/agents/': 'machinist', '/maintain/': 'lamplighter' };
