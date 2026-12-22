# Verification results

Verification used Node 22.24.0, Vitest 4.1.12, Vite 8.4.5, Chromium Headless Shell 161.0.8219.4, eSpeak NG 1.52.0, and FFmpeg with LAME encoding.

| Check | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: |
| Strict TypeScript check | 1 | 0 | 0 |
| Existing tests | 26 | 0 | 0 |
| New controller and report preparation tests | 24 | 0 | 0 |
| Vite production build | 1 | 0 | 0 |
| Playwright smoke test against the production build | 1 | 0 | 0 |
| CLI regression comparison, visual-only comparison, and transcript checks | 3 | 0 | 0 |
| Action capture with grouped comment and audio output | 1 | 0 | 0 |
| Dependency audit | 1 | 0 | 0 |

The full test command passed all 50 tests in 6 files. The built-page smoke test passed in a separate run. The dependency audit reported zero known vulnerabilities.

## Observed results

- The default example showed 7 grouped findings, 4 high severity, from 11 raw findings. The raw comparison had 8 high-severity changes. The Action comment showed the same 7 groups and included the individual parts. The visual-only example produced an empty diff.
- The original command formats and version 1 JSON were exercised. The CLI regression comparison produced both WAVs, the visual-only comparison reported zero changes, and the transcript command returned 17 reading entries and 4 Tab stops. The Action run generated its JSON, Markdown, transcripts, and both WAVs.
- The build generated two 1280 × 720 screenshots and 126,945-byte and 144,225-byte MP3s for the shop report. The captures were visually identical. The clips had 21 before and 23 after announcement cues, in addition to spoken section headings. Both clips played and produced timed speech updates in the smoke test.
- The smoke test served the production build under a nested static path. It disabled network access at load, then exercised the bundled result, both screenshots, raw and grouped findings, announcement rectangles, audio and Stop, example switching, file selection, and report drop. It saw zero HTTP requests after load, zero browser errors, and report markup displayed as literal text.
- The built application script was about 519 kB before transport compression and 320 kB with gzip. Vite printed its size advisory for the single script containing the offline examples and worker. The build completed successfully.
- The first strict type check found one test fixture typing error, and the first smoke run timed out on an incorrect expected high-severity group count. Both checks passed after the fixture and expectation were corrected.

## Verification remaining

The browser smoke test ran in Chromium. Firefox, WebKit, macOS speech synthesis, hosted CI execution, live comment publishing, and live artifact upload were outside this verification run. The existing integration tests exercised simulated comment publishing and permission fallback.
