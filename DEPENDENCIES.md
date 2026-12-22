# Dependencies

## CLI and Action environment

| Dependency | Licence | Purpose |
| --- | --- | --- |
| Node.js 22 | MIT with bundled third-party notices | CLI and browser adapters |
| Chromium Headless Shell | BSD-3-Clause with bundled third-party notices | Browser and accessibility tree |
| Playwright FFmpeg helper | LGPL-2.1 with bundled notices | Installed with the browser for Playwright media features |
| eSpeak NG | GPL-3.0-or-later | Standalone speech utility for WAV output |
| macOS `say` | Proprietary macOS system licence | Standalone system utility for AIFF output |

Use the full npm install for capture. Playwright installs Chromium separately. The speech utilities are optional for CLI and Action use and run as subprocesses.

## Development, build, and CI

| Dependency | Licence | Purpose |
| --- | --- | --- |
| `playwright` | Apache-2.0 | Chromium capture for CLI, Action, and example generation, plus browser smoke testing |
| `playwright-core` | Apache-2.0 | Transitive Chromium protocol bindings |
| `fsevents` | MIT | Optional Playwright transitive package on macOS |
| `vite` | MIT | Static viewer build and inline worker bundle |
| `typescript` | Apache-2.0 | Strict type checking |
| `@types/node` | MIT | Node declarations |
| `vitest` | MIT | Unit, integration, and smoke test runner |
| FFmpeg with `libmp3lame` | FFmpeg build-dependent LGPL or GPL, LAME LGPL | Encodes the bundled speech clips |
| `actions/setup-node` | MIT | Sets up Node 22 in the workflows |
| `actions/upload-artifact` | MIT | Stores Action reports and clips |

The lockfile records the JavaScript dependencies. Playwright is installed as a development dependency, including when running capture in CI. Building the viewer also needs eSpeak NG and full FFmpeg. The deployed viewer consists of static, bundled assets and uses browser APIs.
