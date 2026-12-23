// node record.mjs <repo root> <scenes.mjs> <timing.json> <out dir> [scene ids]
// Records the built page scene by scene. Each scene lasts as long as its narration.
import {createRequire} from 'node:module'; import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import {spawn, execFileSync} from 'node:child_process'; import {pathToFileURL} from 'node:url';
const [,, root, scenesFile, timingFile, out, only] = process.argv;
const {chromium} = createRequire(path.resolve(root, 'package.json'))('playwright');
const scenes = (await import(pathToFileURL(path.resolve(scenesFile)))).default;
let timing = JSON.parse(fs.readFileSync(timingFile)); if (only) timing = timing.filter(t => only.split(',').includes(t.id));
fs.rmSync(out + '/frames', {recursive: true, force: true}); fs.mkdirSync(out + '/frames', {recursive: true});
const dist = ['dist-app', 'dist'].map(d => path.join(root, d)).find(d => fs.existsSync(d + '/index.html'));
const types = {'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.wasm':'application/wasm','.json':'application/json','.svg':'image/svg+xml','.wav':'audio/wav'};
const server = http.createServer((q, r) => { let p = path.join(dist, decodeURIComponent(q.url.split('?')[0])); if (p.endsWith('/')) p += 'index.html'; if (!fs.existsSync(p)) return r.writeHead(404).end(); r.writeHead(200, {'content-type': types[path.extname(p)] || 'application/octet-stream'}); fs.createReadStream(p).pipe(r); }).listen(0, '127.0.0.1');
await new Promise(r => server.once('listening', r));
const url = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch();
const context = await browser.newContext({viewport: {width: 1280, height: 640}, deviceScaleFactor: 1.5});
const page = await context.newPage(); const cardPage = await context.newPage(); let current = page;
const errors = []; page.on('pageerror', e => errors.push(e.message));
await page.addInitScript(() => addEventListener('DOMContentLoaded', () => {
  const c = document.createElement('div'); c.id = 'rec-cursor'; c.setAttribute('aria-hidden', 'true');
  c.style.cssText = 'position:absolute;z-index:2147483647;left:-60px;top:-60px;width:22px;height:22px;pointer-events:none';
  c.innerHTML = '<svg viewBox="0 0 22 22" width="22" height="22"><path d="M3 2l14 9-6.4 1.2L7.4 18z" fill="#111" stroke="#fff" stroke-width="1.6"/></svg>';
  document.body.append(c); addEventListener('mousemove', e => { c.style.left = e.pageX + 'px'; c.style.top = e.pageY + 'px'; }, true);
}));
await page.goto(url); await page.waitForLoadState('networkidle');
const wait = ms => new Promise(r => setTimeout(r, ms));
let mouse = {x: 640, y: 600};
const api = {
  page, url, root, wait,
  // Move the visible pointer to the middle of an element in about half a second.
  async point(target, at = {x: .5, y: .5}) { const l = typeof target === 'string' ? page.locator(target).first() : target; await l.scrollIntoViewIfNeeded(); const b = await l.boundingBox(); const to = {x: b.x + b.width * at.x, y: b.y + b.height * at.y}; for (let i = 1; i <= 14; i++) { const k = i / 14, e = k * k * (3 - 2 * k); await page.mouse.move(mouse.x + (to.x - mouse.x) * e, mouse.y + (to.y - mouse.y) * e); await wait(32); } mouse = to; },
  async click(target, at) { await api.point(target, at); await wait(150); await page.mouse.down(); await page.mouse.up(); },
  // Smooth scroll so that the element sits near the top.
  async scroll(target, margin = 24) { const l = typeof target === 'string' ? page.locator(target).first() : target; await l.evaluate((n, m) => scrollTo({top: n.getBoundingClientRect().top + scrollY - m, behavior: 'smooth'}), margin); await wait(700); },
  async top() { await page.evaluate(() => scrollTo({top: 0, behavior: 'smooth'})); await wait(700); },
  // Ink outline around one element until unmark().
  async mark(target) { const l = typeof target === 'string' ? page.locator(target).first() : target; await l.evaluate(n => { n.dataset.rec = '1'; n.style.outline = '4px solid #111'; n.style.outlineOffset = '4px'; }); },
  async unmark() { await page.evaluate(() => document.querySelectorAll('[data-rec]').forEach(n => { n.style.outline = ''; n.style.outlineOffset = ''; delete n.dataset.rec; })); },
  // Slowly move in on one element. Call unzoom() before point(), click() or scroll().
  async zoom(target, scale = 1.7) { const l = typeof target === 'string' ? page.locator(target).first() : target; const b = await l.boundingBox(); await page.evaluate(({b, z}) => { const cx = b.x + b.width / 2, cy = b.y + b.height / 2, W = innerWidth, H = innerHeight, k = (v, lo, hi) => Math.min(hi, Math.max(lo, v)); const tx = k(W / 2 - cx, W - cx - z * (W - cx), z * cx - cx), ty = k(H / 2 - cy, H - cy - z * (H - cy), z * cy - cy); const s = document.body.style; s.transition = 'none'; s.transformOrigin = `${cx + scrollX}px ${cy + scrollY}px`; s.transform = 'none'; document.body.offsetWidth; document.documentElement.style.overflow = 'hidden'; s.transition = 'transform .8s cubic-bezier(.4,0,.2,1)'; s.transform = `translate(${tx}px,${ty}px) scale(${z})`; }, {b, z: scale}); await wait(900); },
  async unzoom() { await page.evaluate(() => { document.body.style.transform = 'none'; }); await wait(850); await page.evaluate(() => { const s = document.body.style; s.transition = s.transform = s.transformOrigin = ''; document.documentElement.style.overflow = ''; }); },
  // Show a plain page instead of the app. html is inserted inside <main>.
  async card(html) { await cardPage.setContent(`<style>*{box-sizing:border-box}body{margin:0;background:#fff;color:#111;font:26px/1.45 system-ui,sans-serif}main{height:640px;padding:44px 72px;display:flex;flex-direction:column;justify-content:center;gap:20px}h1{font-size:40px;line-height:1.15;margin:0;letter-spacing:-.02em}table{border-collapse:collapse;font-size:30px}td,th{padding:12px 20px 12px 0;border-bottom:1px solid #bbb;text-align:left;font-variant-numeric:tabular-nums}th{font-weight:600}pre{margin:0;font:20px/1.45 ui-monospace,Menlo,monospace;white-space:pre-wrap}mark{background:#ffe08a}</style><main>${html}</main>`); current = cardPage; },
  async setCard(selector, html) { await cardPage.locator(selector).evaluate((n, h) => { n.innerHTML = h; }, html); },
  async app() { current = page; },
  // Really run a command in the repo and show it. keep(line) selects the output lines to show.
  async terminal(command, {keep = () => true, max = 16} = {}) { const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;'); await api.card(`<pre style="background:#111;color:#f4f4f4;padding:28px;height:540px;overflow:hidden" id="t">$ </pre>`); const run = new Promise(r => { const p = spawn('zsh', ['-c', command], {cwd: root}); let o = ''; p.stdout.on('data', d => o += d); p.stderr.on('data', d => o += d); p.on('close', code => r({o, code})); }); for (let i = 1; i <= command.length; i += 2) { await api.setCard('#t', '$ ' + esc(command.slice(0, i + 1))); await wait(40); } const {o, code} = await run; const lines = o.replace(/\x1b\[[0-9;]*m/g, '').split('\n').filter(l => l.trim() && !l.startsWith('> ')).filter(keep).slice(0, max); await api.setCard('#t', esc(['$ ' + command, '', ...lines, '', `exit code ${code}`].join('\n'))); return {output: o, code}; },
};
const frames = []; let on = true, n = 0, t0 = Date.now();
const loop = (async () => { while (on) { const at = (Date.now() - t0) / 1000; try { const b = await current.screenshot({type: 'jpeg', quality: 93}); const f = `frames/${String(n++).padStart(5, '0')}.jpg`; fs.writeFileSync(`${out}/${f}`, b); frames.push({f, at}); } catch (e) { errors.push('frame ' + e.message.slice(0, 80)); await wait(20); } } })();
const marks = [];
for (const t of timing) { const start = (Date.now() - t0) / 1000; if (!scenes[t.id]) throw new Error('no scene ' + t.id); await scenes[t.id](api, t); const used = (Date.now() - t0) / 1000 - start; if (used < t.seconds) await wait((t.seconds - used) * 1000); marks.push({...t, start: +start.toFixed(2), end: +((Date.now() - t0) / 1000).toFixed(2)}); console.log(`${t.id} narration ${t.seconds}s actions ${used.toFixed(1)}s${used > t.seconds + .3 ? ' LONGER THAN NARRATION' : ''}`); }
const total = (Date.now() - t0) / 1000; on = false; await loop; await browser.close(); server.close();
fs.writeFileSync(out + '/frames.txt', frames.map((x, i) => `file '${x.f}'\nduration ${((frames[i + 1]?.at ?? total) - x.at).toFixed(4)}`).join('\n') + `\nfile '${frames.at(-1).f}'\n`);
fs.writeFileSync(out + '/marks.json', JSON.stringify({total, marks}, null, 1)); console.log(`total ${total.toFixed(1)}s, ${frames.length} frames, ${(frames.length / total).toFixed(1)} fps, errors ${errors.length}`, errors.slice(0, 3)); process.exit(errors.some(e => !e.startsWith('frame')) ? 1 : 0);
