/** Open one office project panel. Field roles keep the old single card, so this does nothing there. */
export async function openProjectPanel(target: {locator: (selector: string) => any; evaluate: (fn: (panel: string) => void, panel: string) => Promise<unknown>}, panel: 'overview' | 'scope' | 'docs' | 'money' | 'install' | 'history') {
  if (!(await target.locator('[data-project-page]').count())) return;
  await target.evaluate((next) => {
    const setTab = (window as unknown as {projectPageSetTab?: (tab: string) => void}).projectPageSetTab;
    if (typeof setTab === 'function') setTab(next);
  }, panel);
  const shown = panel === 'overview' ? 'overview' : panel;
  await target.locator(`[data-panel="${shown}"]`).first().waitFor({state: 'visible', timeout: 15_000});
}
