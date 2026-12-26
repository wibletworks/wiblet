import { createRoot } from 'react-dom/client';
import { AttentionPanel } from './attention-card.tsx';
import type { Action, Command, View } from '../../../internal/operations/attention.ts';

// One private slot in an authenticated Workbench, owned by the caller. The
// caller replaces the mount on sign-out or when the selected record changes.
export function mountAttention(slot: HTMLElement, resource: string, session: string,
  run: (action: Action, input: Command | Record<string,never>) => Promise<View | null>,
  renderRoot: (slot: HTMLElement) => Pick<ReturnType<typeof createRoot>, "render" | "unmount"> = createRoot) {
  if (!session || !resource || slot.childNodes.length) throw Error('Expected an empty review slot');
  const root = renderRoot(slot);
  let active = true;
  const request = async (action: Action, input: Command | Record<string,never>) => {
    if (!active) return null;
    const result = await run(action,input);
    return active && result?.stage === 'test' && result.resource === resource ? result : null;
  };
  root.render(<AttentionPanel session={session} resource={resource} run={request} />);
  return () => {
    if (!active) return;
    active = false;
    root.unmount();
  };
}
