// Finds things in the editor for the checks beside it, and starts nothing. What it opens, it opens by keyboard.
type Page = any; // Playwright’s types aren’t available in this workspace.

/** The word of state beside the title. Give `timeout` where it may take longer than the page’s own limit. */
export const state = (page: Page, word: 'Saving' | 'Saved' | 'Not saved' | 'Read only' | RegExp, more: { timeout?: number } = {}) => page.locator('.wb-bar .wb-state').getByText(word, { exact: true }).waitFor(more);
export const saved = (page: Page, more?: { timeout?: number }) => state(page, 'Saved', more);
/** What waits for a person, over the foot of the sheet. */
export const asks = (page: Page) => page.locator('.wb-notice');
/** Said over the foot, or in place of an editor that can’t be shown. */
export const says = (page: Page, text: string | RegExp) => page.locator('.wb-notice,.wb-empty').getByText(text).first().waitFor();
/** What the sign beside a field says. Its words wait in a tip, which is there to be read out before it is opened. */
export const sign = (page: Page, field: string, text: string | RegExp) => page.locator(`[data-field="${field}"] .wb-tip`).getByText(text).waitFor({ state: 'attached' });
/** The words in every tip. They are on the page although nobody has opened them, so nothing hidden may be in them. */
export const tips = async (page: Page) => (await page.locator('.wb-tip').allTextContents()).join('\n');

/** Opens the menu with the rest of what can be done with a field, or with `this exhibition`. */
export async function more(page: Page, label: string) {
  await page.getByRole('button', { name: `More for ${label}`, exact: true }).press('Enter');
  const menu = page.getByRole('group', { name: label, exact: true }); await menu.waitFor();
  return menu;
}
/** Whether that menu has this now. It is closed again. */
export async function offers(page: Page, label: string, item: string): Promise<boolean> {
  const menu = await more(page, label), found = await menu.getByRole('button', { name: item, exact: true }).count();
  await page.keyboard.press('Escape'); await menu.waitFor({ state: 'detached' });
  return found > 0;
}
export const pick = async (page: Page, label: string, item: string) => { await (await more(page, label)).getByRole('button', { name: item, exact: true }).press('Enter'); };
/** Takes only this field on to review. */
export const justThis = (page: Page, label: string) => pick(page, label, 'Review just this change');
/** Takes the keyboard to the choice between two values. */
export async function choose(page: Page, label: string) {
  await pick(page, label, 'Choose between the two values');
  await page.waitForFunction((name: string) => (globalThis as any).document.activeElement?.getAttribute('aria-label') === name, `Two values for ${label}`);
}

/** Runs in a page that has `noteStatus`, and gives it the word beside the title with all that is asked over the foot, each time either changes, however briefly. */
export const noteEvery = () => {
  const w = globalThis as any; if (w.top !== w) return; let last = '';
  new w.MutationObserver(() => {
    const text = [...w.document.querySelectorAll('.wb-bar .wb-state, .wb-notice')].map((e: any) => e.textContent).filter(Boolean).join(' ');
    if (text !== last) { last = text; if (text) w.noteStatus(text); }
  }).observe(w.document, { subtree: true, childList: true, characterData: true });
};
