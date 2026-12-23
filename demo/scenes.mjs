import { resolve } from 'node:path';

const firstCaption = '.comparison-side:first-child .speech-preview';
const sourceCommand = [
  `grep -n 'id="add"' sample/before/index.html \\`,
  `  sample/after/index.html | sed 's/: *</: </; s/ onclick="[^"]*"//'`,
].join('\n');
const reportDirectory = 'demo/out/cli';
const compareCommand = [
  'node src/cli.ts compare \\',
  '  --before-folder sample/before --after-folder sample/after \\',
  `  --page / --page /missing --json --output ${reportDirectory} |`,
  `  jq '.pages[0].changes[] | select(.before.name == "Add to cart")`,
  `    | {kind, before: .before.phrase, after: .after.phrase}'`,
].join('\n');

// The line under each page reads the page's own focus, so it cannot disagree with the browser.
const stagePage = `<!doctype html><meta charset="utf-8"><title>Sample shop</title>
<style>body{margin:0;padding:22px 24px;display:grid;grid-template-columns:1fr 1fr;gap:12px 22px;font:600 25px system-ui;color:#141a1f;background:#eef0f1}
iframe{width:100%;height:470px;border:2px solid #141a1f;box-sizing:border-box;background:#fff}p{margin:0;min-height:34px}b{font-weight:750}</style>
<span>Before</span><span>After</span>
<iframe id="before" src="before/index.html"></iframe><iframe id="after" src="after/index.html"></iframe>
<p id="before-tab"></p><p id="after-tab"></p>
<script>const seen={};setInterval(()=>{for(const id of ['before','after']){const d=document.getElementById(id).contentDocument;const e=d.activeElement;
const out=document.getElementById(id+'-tab');const on=e&&e!==d.body&&d.hasFocus();
if(on&&e.id==='quantity'){seen[id]='start';out.textContent='Focus on Quantity';}
else if(seen[id]==='start'){seen[id]='done';out.innerHTML='Tab from Quantity: <b></b>';out.lastChild.textContent=on?e.textContent.trim():'leaves the page';}}},40)</script>`;

function clock(a, timing) {
  const start = performance.now();
  const at = seconds => a.wait(Math.max(0, start + seconds * 1000 - performance.now()));
  const sentence = (index, lead = 0) => at(timing.sentences[index].t0 - lead);
  return { at, sentence };
}

function summary(a, name) {
  return a.page.locator('summary').filter({ hasText: name });
}

function change(a, name) {
  return a.page.getByRole('region', { name: 'Changes', exact: true }).getByRole('button', { name });
}

// Zoom toward the text at the left of a full-width report row.
async function zoomLeft(a, row, scale, width) {
  const bounds = await row.boundingBox();
  await a.zoom({ boundingBox: async () => ({ ...bounds, width: Math.min(bounds.width, width) }) }, scale);
}

async function zoomCaptions(a, scale = 1.23) {
  const before = await a.page.locator(firstCaption).boundingBox();
  const after = await a.page.locator('.comparison-side:last-child .speech-preview').boundingBox();
  await a.zoom({ boundingBox: async () => ({ ...before, width: after.x + after.width - before.x - 140 }) }, scale);
}

async function openShop(a) {
  await a.page.goto(a.url, { waitUntil: 'domcontentloaded' });
  await a.page.locator('.capture-outline:visible').first().waitFor();
}

async function chooseByKeyboard(a, button) {
  await button.evaluate(element => element.focus({ preventScroll: true }));
  await a.page.keyboard.press('Enter');
}

export default {
  async S01(a, timing) {
    const { at, sentence } = clock(a, timing);
    await a.page.locator('#visual-result').waitFor();
    await a.zoom('.comparison', 1.08);
    await sentence(1, .35);
    await a.unzoom();
    await a.zoom('.comparison', 1.10);
    await at(6.85);
    await a.unzoom();
  },

  async S02(a, timing) {
    const { at } = clock(a, timing);
    await a.click('#play-change');
    await a.zoom('.comparison', 1.08);
    await at(6.6);
    await a.unzoom();
  },

  async S03(a, timing) {
    const { sentence } = clock(a, timing);
    const source = await a.terminal(sourceCommand, { fontSize: 29, type: false });
    if (source.code !== 0) throw new Error(`Shop source lookup failed: ${source.output}`);

    // Show both checked-in sample pages side by side, and press the real Tab key in each.
    const stage = new URL('demo-sample/', a.url).href;
    await a.page.route(`${stage}**`, async route => {
      const parts = new URL(route.request().url()).pathname.split('/').slice(2);
      if (parts[0] === 'stage') return route.fulfill({ contentType: 'text/html', body: stagePage });
      if (!['before', 'after'].includes(parts[0]) || !['index.html', 'mug.png'].includes(parts[1])) return route.abort();
      return route.fulfill({
        path: resolve(a.root, 'sample', parts[0], parts[1]),
        contentType: parts[1] === 'mug.png' ? 'image/png' : 'text/html',
      });
    });
    await sentence(1, .3);
    await a.page.goto(`${stage}stage`, { waitUntil: 'load' });
    await a.app();
    const before = a.page.frameLocator('#before');
    const after = a.page.frameLocator('#after');
    await sentence(1, -.9);
    await after.locator('#add').click();
    await after.getByText('Mug added.', { exact: true }).waitFor();

    await sentence(2);
    await before.locator('#quantity').focus();
    await sentence(2, -.8);
    await a.page.keyboard.press('Tab');
    await sentence(2, -1.6);
    await after.locator('#quantity').focus();
    await sentence(2, -2.4);
    await a.page.keyboard.press('Tab');

    await sentence(3, .1);
    await openShop(a);
    await a.zoom('.comparison', 1.08);
  },

  async S04(a, timing) {
    const { at, sentence } = clock(a, timing);
    await a.unzoom();
    const report = summary(a, /^Report details$/);
    if (await report.locator('..').getAttribute('open') === null) await a.click(report);
    const grouped = summary(a, /^Grouped findings/);
    if (await grouped.locator('..').getAttribute('open') !== null) await grouped.click();

    const reading = summary(a, /^Reading order$/);
    await reading.click();
    const readingItem = reading.locator('..').locator('li').filter({ hasText: 'button, Add to cart' }).first();
    await a.scroll(readingItem, 145);
    await zoomLeft(a, readingItem, 1.7, 620);

    await at(3.65);
    await a.unzoom();
    const tab = summary(a, /^Tab order$/);
    await tab.click();
    await a.scroll(tab, 48);
    await zoomLeft(a, tab, 1.7, 550);

    await sentence(1, 1.7);
    await a.unzoom();
    await a.page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
    await a.zoom('#page-result', 1.85);

    await sentence(2, .9);
    await a.unzoom();
    await chooseByKeyboard(a, change(a, /description lost/));
    await a.page.locator('.change-strip').evaluate(strip => {
      const bottom = strip.getBoundingClientRect().bottom + scrollY;
      scrollTo({ top: bottom - innerHeight * .81, behavior: 'instant' });
    });
    await a.zoom('.comparison', 1.10);
    await at(12.5);
    await chooseByKeyboard(a, change(a, /Quantity name lost/));
    await at(13.95);
    await chooseByKeyboard(a, change(a, /heading level 2 to 4/));
    await at(15.6);
    await a.unzoom();
  },

  async S05(a, timing) {
    const { at, sentence } = clock(a, timing);
    const cli = await a.terminal(compareCommand, { fontSize: 22, max: 14, type: false });
    if (!cli.output.includes('now unreachable by keyboard')) throw new Error('The JSON did not contain the keyboard change.');

    await sentence(1, .45);
    await summary(a, /^Open report$/).click();
    const reportFile = resolve(a.root, reportDirectory, 'report.json');
    await a.page.locator('#report-file').setInputFiles(reportFile);
    const pages = a.page.getByLabel('Report page', { exact: true });
    await pages.selectOption({ label: '/missing' });
    const notes = summary(a, /^Page notes$/);
    const unavailable = a.page.getByText('Comparison unavailable for this page.', { exact: true });
    await unavailable.waitFor();
    await a.app();
    await a.scroll(notes, 68);
    await zoomLeft(a, unavailable, 1.88, 520);

    await at(10.9);
    await a.unzoom();
    const reason = a.page.getByText('/missing does not exist in before (HTTP 404).', { exact: true });
    await zoomLeft(a, reason, 2.05, 570);
    await at(12.9);
    await a.unzoom();
  },

  async S06(a, timing) {
    const { at, sentence } = clock(a, timing);
    if (await a.page.locator('#report-heading').textContent() !== 'Shop refactor') {
      await summary(a, /^Open report$/).click();
      await a.page.getByRole('button', { name: 'Shop refactor', exact: true }).click();
      await a.page.locator('.capture-outline:visible').first().waitFor();
      await a.page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
    }
    const note = a.page.locator('#speech-note');
    await zoomLeft(a, note, 1.4, 810);

    await sentence(1);
    await a.mark(note);
    await at(4.65);
    await a.unmark();
    await a.unzoom();
    await zoomLeft(a, note, 1.6, 800);

    await at(8.8);
    await a.unzoom();
    await zoomCaptions(a);
    await sentence(3, .85);
    await a.unzoom();
    await at(14.3);
    await a.click('#play-change');
  },
};
