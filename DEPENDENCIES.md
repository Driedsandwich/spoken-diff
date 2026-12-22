# Dependencies

## Runtime

| Dependency | Licence | Purpose |
| --- | --- | --- |
| Node.js 22 | MIT with bundled third-party notices | CLI and browser adapters |
| `playwright` | Apache-2.0 | Headless Chromium control |
| `playwright-core` | Apache-2.0 | Playwright's Chromium protocol bindings |
| Chromium | BSD-3-Clause with bundled third-party notices | Browser and accessibility tree |
| Playwright FFmpeg helper | LGPL-2.1 with bundled notices | Installed with the browser for Playwright media features |
| `fsevents` | MIT | Optional Playwright transitive package on macOS |
| `espeak-ng` | GPL-3.0-or-later | Optional standalone WAV speech utility |
| macOS `say` | Proprietary macOS system licence | Optional standalone AIFF speech utility |

Playwright downloads the browser separately. The project calls either speech utility as a subprocess and ships neither utility.

## Development and CI

| Dependency | Licence | Purpose |
| --- | --- | --- |
| `typescript` | Apache-2.0 | Strict type checking |
| `@types/node` | MIT | Node declarations |
| `vitest` | MIT | Tests and Vite-compatible module loading |
| `actions/setup-node` | MIT | Set up Node 22 in the workflow |
| `actions/upload-artifact` | MIT | Store the workflow reports and clips |

The lockfile records the JavaScript dependency versions, including development dependencies. No package installation is needed to read the sample pages.
