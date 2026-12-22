# Verification results

Node 22.24.0 and Vitest 4.1.12 were used. Chromium Headless Shell 161.0.8219.4 started successfully. Build folders, browser downloads, dependency installs, and generated test reports used the verification environment. The deliverable includes only source, tests, documentation, and sample assets.

## Commands and results

The commands below ran with Node 22 selected and an isolated Playwright cache. `HEAR_VERIFY_DEPS`, `HEAR_SMOKE_REPORT`, and `HEAR_SMOKE_JSON` refer to temporary verification locations. For the audio smoke test, eSpeak NG 1.52.0 and its system libraries were available on the process environment.

| Command | Result |
| --- | --- |
| `node --version` | Passed. Printed `v22.24.0`. |
| `npm --prefix "$HEAR_VERIFY_DEPS" ci --ignore-scripts` | Passed. The final lockfile installed 49 packages for development on this platform. |
| `npx playwright install --only-shell chromium` | Passed. The Chromium Headless Shell and Playwright media helper installed. |
| `npm run typecheck` | Passed. Exit 0 and zero TypeScript errors. |
| `npm test` | Passed. 5 test files passed, 0 failed. 26 tests passed, 0 failed, 0 skipped. |
| `npm audit --audit` | Passed. The registry reported zero known dependency vulnerabilities. |
| `cmp sample/before/screenshot.png sample/after/screenshot.png` | Passed. Files are identical. A pixel comparison also found 0 differences among 504,000 pixels. |
| `npm ci --omit=dev --ignore-scripts --no-audit` | Passed in a clean runtime-only staging copy. Installed 2 JavaScript packages on this platform. |
| `node src/action.ts capture` | Passed in that copy with the regression folders, page `/`, and eSpeak NG configured. The Action reported audio status `ready`. |

The CLI smoke checks used these commands.

```sh
node src/cli.ts compare --before-folder sample/before --after-folder sample/after --output "$HEAR_SMOKE_REPORT" --audio --json > "$HEAR_SMOKE_JSON"
node src/cli.ts compare --before-folder sample/visual-before --after-folder sample/visual-after --json
node src/cli.ts transcript --folder sample/before --page / --json
```

- The regression pair returned 11 changes, 8 high severity. It lost the image description and the quantity label, changed the product heading from level 2 to 4, and lost both button roles and Tab stops. Both generated WAVs were readable and contained 1,336,805 and 1,524,170 audio frames.
- The visual-only pair returned an empty changes array. The single-page command produced 17 reading entries and 4 Tab stops.
- The test suite included real Chromium captures, negative controls, and a brute-force check across all 120 orderings of five entries. The brute-force test independently tries every subset to find the minimum possible number of moves.
- Composite metadata parsed as YAML. Local automated tests covered creating and updating the sticky comment, handling paginated results, and preserving the job summary and artifact link after a simulated HTTP 403.
- Earlier checks exposed a browser context closing before capture, two type declaration errors in the first Vitest version, and an initial test run with 22 passes and 2 failures. The final engine awaits browser capture, the lockfile uses the patched Vitest release, and the state fallback and generic click-target fixture now pass. The first eSpeak smoke setup was missing a system library. Adding it to the temporary verification environment enabled both WAV renders.

## Unverified

No browser tests were skipped. macOS `say` was unavailable on this platform. GitHub-hosted execution, live comment writes, and live artifact upload were not exercised. The Action's report generation and permission fallback were verified locally.
