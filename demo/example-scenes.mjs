const pick = async (a, name) => { await a.click('#example-picker > summary'); await a.wait(400); await a.click(a.page.locator('#examples button', {hasText: name}).first()); await a.wait(1300); };
export default {
  async S01(a) { await a.wait(900); await a.zoom('#finding', 1.75); await a.wait(600); await a.mark('#before-outcome'); await a.wait(1600); await a.unmark(); await a.mark('#after-outcome'); await a.wait(2300); await a.unmark(); await a.unzoom(); },
  async S02(a) { await a.scroll('#comparison', 20); await a.zoom('.editor >> nth=0', 1.9); await a.wait(3600); await a.unzoom(); await a.zoom('.editor >> nth=1', 1.9); await a.wait(3300); await a.unzoom(); },
  async S03(a) { await a.top(); await a.click('.run-button'); await a.wait(1500); await a.page.locator('#trial-plot').focus(); await a.zoom('#plot-section', 1.45); for (let i = 0; i < 12; i++) { await a.page.keyboard.press(i === 5 ? 'ArrowDown' : 'ArrowRight'); await a.wait(720); } await a.unzoom(); },
  async S04(a) { await pick(a, 'Top scores'); await a.scroll('#finding', 30); await a.zoom('#finding', 1.6); await a.wait(1700); await a.mark('#argument-comparison'); await a.wait(5200); await a.unmark(); await a.unzoom(); },
  async S05(a) { await a.click('#open-export'); await a.scroll('#export-panel', 40); await a.zoom('#export-panel', 1.5); await a.wait(1700); await a.terminal('npm run --silent cli -- examples/before.ts examples/after.ts'); await a.unzoom(); },
  async S06(a) { await a.app(); await a.top(); await pick(a, 'Active tags'); await a.zoom('#plot-section', 1.4); await a.wait(2500); await a.unzoom(); },
  async S07(a) { await a.top(); await pick(a, 'Empty shopping cart'); },
};
