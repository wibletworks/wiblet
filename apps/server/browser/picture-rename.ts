import assert from 'node:assert/strict';

// Hold the editor's committed rename, never a list read. A poll and the
// editor's own refresh use the same URL and can arrive in either order.
export function duringRename(label: string, edit: (revision: number, credit: string) => Promise<void>) {
  let pending = true;
  return async (route: any) => {
    const request = route.request();
    if (!pending || request.method() !== 'POST') return route.fallback();
    const words = request.postDataJSON();
    if (words.label !== label) return route.fallback();
    const response = await route.fetch();
    try {
      const saved = await response.json();
      if (saved.status !== 'saved') return; // A stale attempt can be retried by the editor.
      assert.ok(Number.isSafeInteger(saved.revision));
      pending = false; // The colleague's POST goes through normally.
      await edit(saved.revision, words.credit);
    } finally { await route.fulfill({ response }); }
  };
}
