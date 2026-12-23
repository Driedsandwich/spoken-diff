# Spoken Diff

Two identical screenshots. Hear what changed between them.

**Try it in your browser: https://driedsandwich.github.io/spoken-diff/** (no account, nothing to install)

Built during GenHacks 2026.

Compare what Chromium exposes to a screen reader before and after a web change. Spoken Diff records estimated announcements in reading order, presses Tab to observe keyboard navigation, and reports changes in text. It can also synthesize the two transcripts into local audio files.

## Get started

Install Node 22.18 or newer in the Node 22 series, then run these commands from the project root.

```sh
npm ci
npx playwright install --only-shell chromium
npm run typecheck
npm test
```

On Linux, add `--with-deps` to the Playwright install command if Chromium's system libraries are missing. Install `espeak-ng` with your system package manager for WAV output. On macOS, the included `say` utility can produce AIFF output. The capture, comparison and speech engines run locally without service accounts or API keys.

## Report viewer

Install eSpeak NG and FFmpeg with its MP3 encoder, in addition to the setup above. Build and test the static viewer.

```sh
npm run build
npm run test:smoke
```

Serve the contents of `dist/` from a static site. Relative asset paths let the viewer work under a subfolder. The build captures the shop refactor with Chromium, takes both screenshots, and synthesizes both speech transcripts as compact MP3 clips. Opening the viewer runs that comparison report through the worker and displays its findings. The **Visual-only shop change** example demonstrates a comparison with no findings.

Choose or drop the `report.json` from a CLI comparison or an Action artifact. The viewer groups related findings by element on each page and keeps the individual findings available. Page notes show failed sides, incomplete captures, and capture time. Expand the announcement sequences to see before and after text, losses, sequence positions, and screenshot rectangles when recorded. Use **Play before**, **Play after**, and **Stop** for the example clips. For a downloaded artifact with separate clips, attach the audio files using the corresponding file inputs. The viewer shows the current speech line when the clip has timing data.

The unstyled page uses the framework-free controller in `src/app/`. A replacement view can instantiate `createBrowserController()` from `src/app/browser.ts`, read `getState()`, subscribe with `subscribe(listener)`, and call `dispatch(action)`. The subscriber receives the current state immediately and an unsubscribe function is returned. Report reading, validation, grouping, and announcement pairing run in a Web Worker. Successive loads terminate the previous worker and discard stale messages. The deployed page bundles the examples and worker, reads selected files locally, and makes zero network requests after loading.

## CLI

```sh
node src/cli.ts compare --before-folder sample/before --after-folder sample/after --json
node src/cli.ts compare --before-folder sample/visual-before --after-folder sample/visual-after --json
node src/cli.ts transcript --folder sample/before --page / --json
node src/cli.ts compare --before-folder sample/before --after-folder sample/after --output report --audio
```

- `compare` accepts one `--before-folder` or `--before-url` and one `--after-folder` or `--after-url`. Repeat `--page` for multiple paths. The default is `/`. Each path is relative to both sources, including when it begins with a slash. Use HTTP(S) base URLs and percent-encode spaces in page paths. Capture allows same-origin GET requests and up to eight same-origin HTTP redirects per request. Cross-origin redirects are blocked and the diagnostic names the destination.
- `transcript` accepts one `--html FILE`, `--folder DIR`, or `--url URL`. With a URL alone it opens that exact page. With `--page` the URL is used as a base. Inline HTML has no external asset loading.
- With `--json`, standard output is one version 1 document when a report is available. Compare produces `pages` with `page`, `before`, `after`, and `changes`. A page with an unavailable side also has `status` and side-specific `issues`. That side has an empty transcript in the version 1 format. Transcript mode produces `transcript`. Command errors are JSON on standard error. A synthesis error can follow a complete JSON report.
- `--output DIR` writes `report.json`, `comment.md`, `before.txt`, and `after.txt`. Add `--audio` to write clips when a local speech provider is available. Each report write clears earlier clips with the reserved names `before.wav`, `after.wav`, `before.aiff`, and `after.aiff`.
- Exit code **0** means the command completed, including comparisons that detected changes, added pages, removed pages, or capture warnings. **1** means a command-level failure such as a transcript capture, source setup, file I/O, or requested audio synthesis failure. **2** means invalid usage. **3** means a comparison report was produced with one or more failed pages. The report includes every requested page.

For a build folder, `/help` can resolve to `help/index.html` or `help.html`. Directory indexes use a trailing slash in the browser, so relative assets resolve from that directory. An unresolved route returns HTTP 404. If one side returns 404 or 410 and the other can be captured, the report records one page addition or removal. Two unavailable sides or any other page capture error produces a failed page with each affected side and reason. For a client-side history route, compare served previews that implement the application's route fallback. URL captures require a document response.

Capture waits at least 700 ms after the page load before taking the reading snapshot. It also waits for 200 ms of quiet DOM and network activity, up to a 1,500 ms settling limit. The report warns when the limit is reached and records page capture time in milliseconds, including repeat captures. A comparison of the same source against itself withholds findings when the captures differ. Comparisons of distinct sources keep the first settled snapshot for each version and warn when repeat captures differ.

Resource notes include the failure count and up to five addresses with query strings omitted. A blocked cross-origin script can hide a change. Incomplete captures qualify no-change headlines. Other notes cover incomplete Tab probes, unavailable frame contents, closed shadow roots, live regions, reading changes during the wait, script errors, and uncertain matches. Plain output, the comment, the viewer, and the speech scripts show the applicable notes. In version 1 JSON, `warnings` arrays contain diagnostic codes, `resourceFailures` describes blocked or failed requests, `durationMs` records capture time, and `tab.status` records the completeness of the keyboard probe.

A composite widget's observed Tab stop counts as access to its members. Arrow keys were not tested. Native select options stay out of the skipped-target list. A control removed from both reading and Tab order has one high-severity finding. List size changes are reported on the list, and list items and table rows are compared in relative order. Speech announces true read-only and required states and omits defaults such as editable and optional. Findings still include modeled state transitions.

The shop refactor in `sample/before` and `sample/after` includes reference screenshots. The `sample/visual-before` and `sample/visual-after` pair changes only the background color and produces an empty diff.

## TypeScript API

```ts
import { analyzeDiff, renderMarkdown, transcript } from './src/index.ts';

const before = await transcript('<button id="buy">Add to cart</button>');
const after = await transcript('<div id="buy" onclick="void 0">Add to cart</div>');
const comparison = analyzeDiff(before, after);
const comment = renderMarkdown([{ page: '/', before, after, ...comparison }]);
```

`transcript` also accepts an existing Playwright Chromium `Page`, with an optional `maxTabs` setting. It leaves that page open at the last focus stop. The reading capture precedes the keyboard probe. Each announcement includes a capture-local key, optional identity hints for alignment, role, name, states, heading level when available, context, and a plain phrase. Chromium-computed accessible descriptions appear in the announcement and its plain phrase when available. Tab traces additionally include completion status, click targets skipped by Tab, and any observed focus cycle. The visible-text hint on an unnamed click target identifies it in diagnostics and carries no accessible-name meaning.

`src/core/index.ts` exports the pure functions and types for Vite or Node consumers. `buildTranscript` converts a normalized `Snapshot` to a `Transcript`. `diff` compares two transcripts and produces typed `Change` entries with severity, sequence and a sentence. `analyzeDiff` returns the same changes together with alignment warnings for use in a page report. `renderMarkdown`, `renderJSON`, and `renderAudioScript` format the results. The top-level entry also exports the Node speech providers. `SpeechProvider.synthesize` takes plain text and an output filename, and `findSpeechProvider` returns `undefined` when neither adapter is available.

## GitHub Action

Use the composite action from a `pull_request` workflow. Supply one build folder or base URL per side and one page path per line. Folder inputs take prebuilt static sites. URL inputs take previews already served by the calling workflow or its deployment process. The action's explicit permission is `pull-requests: write`. A caller that checks out private source may also need `contents: read` for checkout.

```yaml
name: Screen-reader comparison
on: pull_request
permissions:
  pull-requests: write
concurrency:
  group: hear-pr-${{ github.event.pull_request.number }}
  cancel-in-progress: true
jobs:
  compare:
    runs-on: ubuntu-latest
    steps:
      - uses: OWNER/REPO@REF
        with:
          before-url: ${{ vars.BASE_PREVIEW }}
          after-url: ${{ vars.PULL_REQUEST_PREVIEW }}
          pages: |
            /
            /shop/
```

Replace `OWNER/REPO@REF` with this action's repository and pinned revision. Set the preview inputs for the PR being compared. To use local builds, pass `before-folder` and `after-folder` and arrange for the caller to build or download those versions before invoking the action. Keep a single comparison invocation per PR in a run and use the demonstrated concurrency group to prevent simultaneous comment creation.

The action uses the workflow token by default. Supply `comment-token` to publish under another authenticated identity. Each update looks for the report marker and comment ownership under that credential. The job summary is written before the comment is updated. Read-only fork tokens still get the summary and report artifact. The artifact contains the complete JSON, Markdown, speech scripts, and any clips. The comment links to the artifact download, which follows GitHub sign-in, repository access, and retention rules. When a page fails, the action uploads the report and publishes its summary before returning exit code 3.

Build pull request code with the `pull_request` event. Keep privileged credentials out of the build and capture steps.
