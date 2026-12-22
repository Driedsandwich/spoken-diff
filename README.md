# Hear the PR

Compare what Chromium exposes to a screen reader before and after a web change. Hear the PR records estimated announcements in reading order, presses Tab to observe keyboard navigation, and reports changes in text. It can also synthesize the two transcripts into local audio files.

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

Choose or drop the `report.json` from a CLI comparison or an Action artifact. The viewer groups related findings by element on each page and keeps the individual findings available. Expand the announcement sequences to see before and after text, losses, sequence positions, and screenshot rectangles when recorded. Use **Play before**, **Play after**, and **Stop** for the example clips. For a downloaded artifact with separate clips, attach the audio files using the corresponding file inputs. The viewer shows the current speech line when the clip has timing data.

The unstyled page uses the framework-free controller in `src/app/`. A replacement view can instantiate `createBrowserController()` from `src/app/browser.ts`, read `getState()`, subscribe with `subscribe(listener)`, and call `dispatch(action)`. The subscriber receives the current state immediately and an unsubscribe function is returned. Report reading, validation, grouping, and announcement pairing run in a Web Worker. Successive loads terminate the previous worker and discard stale messages. The deployed page bundles the examples and worker, reads selected files locally, and makes zero network requests after loading.

## CLI

```sh
node src/cli.ts compare --before-folder sample/before --after-folder sample/after --json
node src/cli.ts compare --before-folder sample/visual-before --after-folder sample/visual-after --json
node src/cli.ts transcript --folder sample/before --page / --json
node src/cli.ts compare --before-folder sample/before --after-folder sample/after --output report --audio
```

- `compare` accepts one `--before-folder` or `--before-url` and one `--after-folder` or `--after-url`. Repeat `--page` for multiple paths. The default is `/`. Each path is relative to both sources, including when it begins with a slash. Use direct HTTP(S) base URLs and percent-encode spaces in page paths. URL capture uses fresh contexts, follows direct first-party GETs, and rejects HTTP redirects. Build folders support directory indexes and extensionless HTML routes.
- `transcript` accepts one `--html FILE`, `--folder DIR`, or `--url URL`. With a URL alone it opens that exact page. With `--page` the URL is used as a base. Inline HTML has no external asset loading.
- With `--json`, successful standard output is one JSON document with `schemaVersion` set to `1`. Compare produces `pages` with `page`, `before`, `after`, and `changes`. Transcript produces `transcript`. Errors are JSON on standard error. An audio synthesis failure can leave a successful comparison document on standard output and a separate error on standard error.
- `--output DIR` writes `report.json`, `comment.md`, `before.txt`, and `after.txt`. Add `--audio` to also write the before and after clips when a provider is available. Use a fresh output directory for each run so clips from an earlier run are easy to distinguish.
- Exit code **0** means capture completed, whether or not changes were detected or a local speech engine was installed. **1** means capture, file I/O, or requested synthesis failed. **2** means invalid command usage. Findings have no effect on the exit code.

For a build folder, `/help` can resolve to `help/index.html` or `help.html`. An unresolved route fails with HTTP 404. For a client-side history route, compare served previews that implement the application's route fallback. Successful URL captures require a document response. HTTP failures and explicit non-document media types fail the command.

The CLI checks repeat captures for stability. A comparison of the same source against itself produces zero findings and notes when the captures differ. Comparisons of distinct sources keep the first observation for each version and warn when repeat captures differ. Warnings also cover incomplete Tab probes, unavailable frame contents, closed shadow roots, live regions, early reading changes, failed resources, script errors, and uncertain matches. Plain output, the comment, the viewer, and the speech scripts show the applicable notes. In version 1 JSON, optional `warnings` arrays on transcripts and pages contain diagnostic codes. `tab.status` records the completeness of the keyboard probe. A successful exit can include warnings.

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

The action writes the comparison to the job summary first. It creates or edits one marked comment owned by the workflow bot. The comment uses the same grouping as the viewer and lists the individual parts of each finding. Read-only fork tokens still get the summary and report artifact. The artifact contains the complete JSON, Markdown, speech scripts, and any clips. The comment links to the clips through the artifact download, which follows GitHub sign-in, repository access, and retention rules. The action uses the workflow's automatic token to edit comments.

Build pull request code with the `pull_request` event. Keep privileged credentials out of the build and capture steps.
