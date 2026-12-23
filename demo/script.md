# Spoken Diff: demo video script
<!-- language: en -->
<!-- target_seconds: 132 -->
<!-- pace_min: 100 -->
<!-- pace_max: 150 -->

## S01: The two pictures match
- Seconds: 18
- Narration:
  These two screenshots match in every pixel. Now listen to the same button, before and after the edit.
- On-screen text:
  921,600 of 921,600 pixels match
- Sources:
  sample visual pair, pixel comparison
- Must-keep conditions:
- Screen action:
  Page open on the shop example. Two pictures, nothing moves.

## S02: The voice changes and the picture does not
- Seconds: 7.4
- Narration:
  [—]
- On-screen text:
  Before: button, Add to cart / After: text, Add to cart
- Sources:
  report audio
- Must-keep conditions:
- Screen action:
  Press Play the change. Only the generated voices are heard, with captions.

## S03: A button became plain text
- Seconds: 24
- Narration:
  Someone replaced the button with a styled div. In the new version, clicking still works. The spoken word button is gone, and the Tab key skips it. Comparing the two pictures would not show it.
- On-screen text:
  <button> → <div> / Tab no longer stops here
- Sources:
  sample source and report
- Must-keep conditions:
- Screen action:
  Show the source change, then the outlined place on both pictures.

## S04: One edit, five changes in speech
- Seconds: 26
- Narration:
  The tool opens both versions in Chromium, reads what the browser gives to assistive technology, and tabs through the page. Here it lists five changes. An image and a field lost their names, and a heading moved down two levels.
- On-screen text:
  5 changes
- Sources:
  report, sample shop page
- Must-keep conditions:
- Screen action:
  Step through the strip of changes.

## S05: It runs where the review happens
- Seconds: 24
- Narration:
  It runs from the command line and prints JSON, so a coding agent can check its own edit. If a page fails to load or a script is blocked, the report says so instead of reporting no change.
- On-screen text:
  node src/cli.ts compare … --json
- Sources:
  CLI run
- Must-keep conditions:
- Screen action:
  A real terminal run, then the partial-load message.

## S06: The speech is an approximation
- Seconds: 26
- Narration:
  This is not a real screen reader. NVDA, JAWS and VoiceOver will say it differently. No screen reader user has tried it yet, and it does not replace testing with disabled people. It lets a reviewer hear that something changed.
- On-screen text:
  Approximation from the accessibility tree / Not a WCAG check
- Sources:
  LIMITS.md
- Must-keep conditions:
- Screen action:
  Return to the player.
