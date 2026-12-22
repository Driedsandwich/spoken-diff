# Spoken Diff result

The first example computes **5 grouped changes** from **7 raw findings**, with **4 high-severity groups**. Its two captured views match. The complete comparison and change strip fit in the 1280 × 720 recording frame.

## What plays

The example bundles a whole-page audio track for each side. Each track already records the start and end of individual announcements. **Play the change** matches the selected announcement to its cue, plays that range, then moves to the other side. Sides without an announcement are silent. The full-page controls also play untimed attachments. A report needs a matching timed cue for every spoken side to enable line playback.

The example preparation step captures the collection and product area at the same bounds on both sides. It records a match when the two PNGs are identical. The viewer checks for that result before making a claim about the pictures. It uses the capture origin and reported rectangles to outline the selected element.

## Screenshot review

- The first desktop capture pushed the change strip below the recording frame. I tightened the result and player spacing and framed the screenshots around the compared content.
- On mobile, Stop occupied an extra row and the report disclosure wrapped beside the title. I moved Stop next to the main player and shortened the disclosure label.
- The first compact strip cut off the photo description. The final strip allows a second line and fits entirely in the desktop frame.
- I retook and inspected the desktop viewport, full desktop page, and 390 px page. The interaction image captures live playback of the after cue for Add to cart, whose reported role changed from button to generic element.

## Verification

| Check | Passed | Failed |
| --- | ---: | ---: |
| Strict TypeScript check | 1 | 0 |
| Unit and integration suite | 98 | 0 |
| Production build | 1 | 0 |
| Built-page browser suite | 1 | 0 |

The browser suite exercised keyboard selection, before-to-after playback, stable screenshot outlines during playback, visible focus in forced colours, file input and drop, and zero network requests after loading. The 390 px page had no horizontal overflow, including with the report input open. Chromium exposed the comparison regions, lost words, file label and selected button state in its accessibility tree. A manual screen reader session was unavailable.

The build emitted a chunk-size warning for the bundle containing the embedded examples.
