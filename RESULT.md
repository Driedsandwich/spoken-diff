# Verification results

The review ran 53 fixture inputs against the original and revised CLI in Chromium. [REVIEW.md](REVIEW.md) records the command, expected behavior, observed output, and disposition for each input. Separate transcript and Action capture checks used the bundled shop pages.

## Checks

| Command | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: |
| `npm run typecheck` | 1 | 0 | 0 |
| `npm test` | 80 | 0 | 0 |
| `npm run build` | 1 | 0 | 0 |
| `npm run test:smoke` | 1 | 0 | 0 |

The full suite ran across seven files and included capture in Chromium. The 30 new CLI regression tests exercised the original failures and revised behavior. The original 50 tests passed before the changes. The new cases failed on the original implementation in runs of 25, 3, 1, and 1 tests. Strengthened assertions caught two intermediate failures. The duplicate-focus case still reported an inaudible move, and the duplicate-insertion case omitted its matching ambiguity. Both assertions pass in the revised suite.

Final verification used Node 22.24.0, Vitest 4.1.12, Chromium Headless Shell 161.0.8219.4, Vite 8.4.5, eSpeak NG 1.52.0, and FFmpeg with LAME encoding. The production build completed with Vite’s advisory about the size of the bundled viewer script.

The smoke test **opens the built viewer under a subfolder and works without requests after load** now expects the visual-only example to report zero findings in the captured data and display the before and after live-region notices. The same test also verifies the unchanged no-findings status for an older report without warnings. Its screenshot, audio, grouping, input, and offline checks remain in place.

## Faults and capture limits

- Alignment now preserves distinctive state, context and control-name evidence. It reports moves of distinguishable speech, keeps repeated text paired through role changes, and avoids attributing losses to indistinguishable keyboard targets. Competing matches, unkeyed replacements, and insertions or removals of identical utterances carry uncertainty notes because the captures cannot establish the intended identity or position.
- Accessible descriptions and the pressed, selected and read-only states now reach the engine diff, JSON, viewer, comment and speech. Native modal probes exclude unavailable background click targets and recognize reachable and skipped targets inside a modal that escapes an inert ancestor.
- An unresolved build-folder page returns HTTP 404, while an actual extensionless HTML route reads its matching file. Explicit non-document responses return exit 1. HTTP 404 and 500 still return exit 1, and invalid arguments still return exit 2.
- Two captures of one source produce zero findings and disclose instability when they differ. Distinct sources get repeat captures, including comparisons that initially agree. The report warns on failed resources, uncaught script errors and observed early changes. It keeps the first reading snapshot, so bounded observation can miss later or transient behavior.
- Frame content and live speech remain outside the model. The report marks frame exclusions even in a complete Tab trace, warns on live regions, and treats opaque shadow focus as incomplete. Tab caps remain visible in JSON and comments and now also appear in the plain CLI summary.

## Inputs that did not reproduce a fault

Run each identifier below with `node test/audit-cases.ts <id>`. The exact individual commands and measurements are in [REVIEW.md](REVIEW.md).

- `identical`, `visual`, `reorder`, and `moved-text` returned zero findings for the controls or preserved the text while reporting the actual order and role changes.
- `labelledby`, `title`, and `expanded` reported the existing name and expanded-state changes. `aria-hidden`, `inert`, `display`, and `modal` produced the expected reading and keyboard results.
- `open-shadow`, `table`, `list`, `tab-order`, and `unreachable` reported the expected rename, structure, order, or reachability change.
- `comment` kept markup, table punctuation, mention and issue-reference syntax literal. `long-page` preserved all 1,201 after entries and displayed a comment truncation note. `long-tabs` marked the 200-stop JSON and comment traces incomplete.
- `http-404`, `http-500`, and `usage` returned clear errors. `normal-audio` returned exit 0 and wrote both WAVs and both speech scripts.

The standalone transcript command returned schema version 1, 17 reading entries and 4 focus stops. JSON included the live-region warning and plain output displayed the corresponding notice. The Action's capture command produced a grouped comment with 7 findings, 4 high severity, and reported `audio=ready`. Both WAV files were written. Hosted publication and artifact upload were outside this run. The test suite exercised simulated comment publication and permission fallback.
