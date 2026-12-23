# Spoken Diff result

The shop refactor has **921,600 matching pixels**, **0 differing pixels** and **5 spoken changes**. The report contains **7 raw findings** in **5 groups**, of which **4** are high severity. The visual-only example has **694,342 differing pixels**, **227,258 matching pixels** and **0 spoken changes**.

The selected comparison reads “button, Add to cart” before and “text, Add to cart” after. The only crossed-out word is “button.” The same role change appears in the command-line report and Action comment, alongside the separate finding that Tab no longer reaches this click target. The regenerated audio speaks the two selected lines without the shared landmark. Full transcript details retain landmark context.

## Screenshot review

The first review showed the price cut across the top of the capture and part of the findings strip below the recording frame. The revised crop shows the product title, price, mug and both controls. “Add to cart” and the complete findings strip fit in the 1280 × 720 view. Both sides use the same crop and can be expanded together.

The four captures show the first desktop view, the full desktop page, the full 390 px page and the After caption during actual “Add to cart” playback. The speaking caption uses a yellow bar and the word “Speaking.”

## Verification

| Check | Passed | Failed |
| --- | ---: | ---: |
| Strict TypeScript check | 1 | 0 |
| Unit and integration tests | 106 | 0 |
| Production build | 1 | 0 |
| Built-page browser tests | 1 | 0 |

The browser test exercised keyboard selection, matching and differing screenshot counts, the whole-screenshot control, before-to-after playback, stable outlines during playback, forced-colours focus, file input, file drop and zero network requests after loading. The 390 px view had no horizontal overflow. The command-line and Action capture each produced both audio clips and the expected findings. Browser accessibility checks used Chromium. A manual screen-reader session was unavailable.

The build reported a size warning for the bundle that embeds the examples.

## Earlier verification of the engine

All 13 reported faults reproduced. Before changing the implementation, `npm test -- test/revision.test.ts` ran 14 regression tests and recorded 14 failures. Item 4 has separate list and table tests. The custom installation-token test in `test/sticky.test.ts` also failed before its ownership lookup was added.

| Item | Original failure | Verified result |
| --- | --- | --- |
| 1 | Adding Name shifted Email and Phone IDs and produced six findings. | The insertion produces one new field finding for Name. A stable Email rename produces one name change. |
| 2 | A roving Tab stop left members in the skipped-target list. | The widget's observed Tab stop counts for its members. The all-minus-one case still reports three keyboard losses. Native select options stay out of skipped targets, and the report states that arrow keys were not tested. |
| 3 | A removed button produced one medium reading loss. | One high finding names both reading order and Tab order. |
| 4 | List insertion and table-row insertion produced context changes on shifted entries. | The ten-item list reports one size change and one new item. Existing table rows keep their context after insertion, even with repeated cell values. Actual list-item and row moves are reported. |
| 5 | A spanning cell put Tel values under Mail. | The values following a colspan and a rowspan use column 3 and the Tel header. |
| 6 | Speech included default editable, optional, and unselected states. | Speech omits those defaults and announces true read-only. The read-only and required transitions remain visible in findings. |
| 7 | The first missing page ended the run with exit 1 and no report. | One-sided 404 and 410 responses become page additions and removals. A failed page records both affected sides in the fixture and returns exit 3 after reporting the successful page. The worker opens the same JSON. |
| 8 | A same-origin redirect failed with HTTP 502. | Same-origin document and script redirects load. The redirect limit and the blocked cross-origin destination are reported, and the other origin receives zero requests. |
| 9 | The page at `/docs` missed its relative script. | The directory index loads as `/docs/` and the script draws its button. |
| 10 | Resource diagnostics omitted the failing addresses and the plain headline led with zero changed pages. | Six blocked or failed requests are counted, five addresses are shown with queries removed, and the warning explains that a blocked cross-origin script can hide a change. The CLI and browser viewer qualify incomplete results. |
| 11 | Buttons drawn after 600 ms produced no diff or warning. | The delayed buttons are captured. A continuously changing fixture reaches the settling limit and gets a warning. Capture time is reported in milliseconds. |
| 12 | Old clips remained beside the new text report. | Reusing the directory without audio removes the reserved clips and keeps an unrelated WAV and directory. A separate CLI run synthesized two real WAVs and verified their removal on the next run. |
| 13 | The sticky comment lookup selected the workflow bot's marker under a different credential. | Publication updates the marked comment by the authenticated identity. Tests cover the workflow token, a custom user, and an installation token using the comment ownership check. |

### Final checks

| Command | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: |
| `npm run typecheck` | 1 | 0 | 0 |
| `npm test` | 95 | 0 | 0 |
| `npm run build` | 1 | 0 | 0 |
| `npm run test:smoke` | 1 | 0 | 0 |

The focused rerun of `test/revision.test.ts` and `test/sticky.test.ts` passed all 19 tests, including the 15 new cases.

Verification used Node 22.24.0, Vitest 4.1.12, Chromium Headless Shell 161.0.8219.4, Vite 8.4.5, eSpeak NG 1.52.0, and FFmpeg with LAME encoding. Vite reported its advisory about the bundled viewer script size.

In two CLI runs the shop page took 2,830 ms and 2,645 ms, including the two captures per side. Audio synthesis ran separately. A local Action run with one missing page and one available page wrote the report, both scripts, and both WAVs. The publish command wrote the job summary and returned exit 3. Comment publication and permission handling were verified with simulated API responses. Hosted publication and artifact upload were outside this run.

### Existing tests updated for intended behavior

- **compares names, roles, heading levels, states, and new or removed items** adds a shared structural path to the control that changes both role and name. The assertion still requires both changes. The ID alone no longer establishes that pair.
- **neutralizes page-controlled Markdown, HTML, mentions, entities, and table delimiters** checks the same escaping in the removed button's high-severity row.
- **shares grouping with the Action comment and exposes individual parts and announcement losses** keeps the state finding and checks that the default enabled wording is absent from speech and its state-loss explanation.
- **surfaces uncertainty for delayed in JSON, comment and speech** checks the notice for changes during the capture wait and the later reading snapshot.
- **refuses to compare a failed page in folder-missing** and **refuses to compare a failed page in wrong-type** now require a version 1 report, two side-specific reasons, zero findings for that page, and exit 3.
- The sticky publishing tests and **publishes the job summary and artifact link when a pull request token cannot comment** account for the authenticated identity request. They still check first-post and later-edit behavior, pagination, marker ownership, permissions, and error handling.
- **opens the built viewer under a subfolder and works without requests after load** also checks failed-page notes, capture time, and the resource warning in the viewer and speech text. The original shop findings, screenshots, audio, file input, and offline checks remain.

[REVIEW.md](REVIEW.md) records the earlier round's fixtures and observations.

## Sample shop page: seven findings, five spoken changes

The command line reports seven raw findings for the sample shop page: two lost names (the mug image and the Quantity field), one heading that moved from level 2 to level 4, two buttons announced as text, and the same two buttons no longer reached by Tab. The page groups the role and Tab findings for each button, so it lists five spoken changes.
