# Spoken Diff

What would someone hear before and after this pull request if they couldn’t see the page?

## Hierarchy in greyscale

- Lead with the computed change count and the screenshot comparison when the report supplies it.
- Give “Play the change” the strongest fill. Keep the full-page playback controls beside it.
- Set the selected speech in large type above each capture. Under each capture, give the full line and label crossed-out words.
- Finish the comparison with a strip of findings. A stronger rule and a pressed state mark the selection.
- Use one column on narrow screens, keeping each side’s text with its capture.

## Colour and contrast

- White `#FFFFFF` for the comparison and controls. Neutral grey `#F2F3F5` for the page ground.
- Near-black `#171D20` for primary text and `#465257` for secondary text.
- `#69767B` for functional borders. `#CED5D8` for separators.
- Deep teal `#006052` identifies the playback action, active speech and selected finding. A word, marker or border also identifies each state.
- Pale teal `#E8F4F0` backs selected findings. Screenshot outlines pair teal with white so the marks hold against light and dark capture content.
- The lowest text contrast is 6.67:1, teal on its pale tint. Muted text on the ground is 7.26:1.
- Functional borders have at least 4.16:1 contrast. The screenshot outline uses two rings with 7.51:1 contrast between them.
- Forced colours keep a dashed capture outline, a focus outline and a selected border. Playback needs no motion.

## Type and space

- System UI at 16 px for controls, body and transcripts, 18 px for the count label, 20–24 px for speech previews, 24 px for the brand and 30–40 px for the result.
- Use a 4 px spacing step, with 8 and 12 px for related items, 16 and 24 px between sections, and 32 px for larger margins.
- Move raw findings, full transcripts, example selection, and audio attachment behind disclosures so the comparison is visible first.
- Remove repeated section headings and trim the unused margins in the example captures so the change strip fits in the recording.
