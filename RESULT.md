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
