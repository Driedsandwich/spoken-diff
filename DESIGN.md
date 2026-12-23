# Spoken Diff

## Reading the comparison

- Lead with measured pixel counts and the number of distinct spoken changes on the open page. Count matching pixels at the same position in the two captures, including pixels outside the overlap as differences.
- Keep the selected spoken lines above their captures. In the transcript below, label and strike through the words that disappeared. Omit shared landmark context from the selected lines and their audio. Keep the full lines in the report details.
- Frame both captures at the same scale and position around the selected finding. A single control shows both whole screenshots.
- Give the finding strip labels that describe what was heard, such as “button to text.” A heavier bottom rule and the pressed state identify the selection.
- Stack the sides on narrow screens. Keep each caption and transcript with its capture.

## Colour and contrast

- White `#FFFFFF` for cards, text on dark surfaces and the selected finding rule. Neutral grey `#F3F3F3` for the page ground.
- Near-black `#191919` for captions and buttons, with `#383838` for hovered buttons and the selected finding. Use `#1A1A1A` for primary text and focus outlines. Use `#DEDEDE` for secondary text in the finding strip.
- Saturated yellow `#FFCF00` marks active speech with a bar beside the caption and the word “Speaking.” Yellow makes it easy to track the active caption against the near-black strip while both spoken lines stay legible.
- Secondary text `#515151` against the ground has 7.15:1 contrast. White on the caption has 17.58:1 contrast and yellow on the caption has 11.87:1 contrast.
- Functional borders `#707070` have at least 4.46:1 contrast. Separators use `#D0D0D0`. The dark and white rings around the selected area have 17.40:1 contrast with each other.
- Forced colours retain the dashed screenshot outline, focus outline, selected border and speaking marker. Playback adds no movement.
- The sample shop uses white and neutral greys, blue `#254B86` for its controls and blue shades in the mug drawing. The same styling is applied to both versions of the refactor.

## Type and space

- Use system fonts. Keep controls and transcript text at 16 px, the count label at 18 px, the caption line at 20 to 24 px and the measured result at 30 to 40 px.
- Keep report details, example selection and audio attachments behind disclosures.
