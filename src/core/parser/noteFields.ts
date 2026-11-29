/**
 * A second storyboard convention: structured fields written into PowerPoint's
 * own speaker-notes pane, rather than into labelled boxes on the slide.
 *
 *   Screen type: BRANCHING SCENARIO
 *   Narration: Select a path and see the outcome.
 *
 *   Visual notes: Consider a small directional icon between the two cards.
 *   Interactivity: Both cards are clickable choices — Path A routes to
 *   slide 7, Path B routes to slide 8.
 *
 * Authors who write this way put nothing on the slide but the clean visual
 * copy, so treating the whole notes blob as the voice-over script — which is
 * what an unlabelled speaker-notes fallback has to assume — dumps "Screen
 * type: BRANCHING SCENARIO… Interactivity: …" into the narration and, from
 * there, into the transcript and captions a learner actually reads.
 *
 * This module only separates the fields; it invents nothing. storyboard.ts
 * decides what each field is used for.
 */

export interface NoteFields {
  screenType: string;
  narration: string;
  visualNotes: string;
  interactivity: string;
  correctAnswer: string;
  feedbackCorrect: string;
  feedbackIncorrect: string;
  /**
   * At least one labelled field was recognised. A speaker-notes pane that is
   * just a short reminder, with no label this parser knows, reports false —
   * callers fall back to treating the whole note as free-text narration,
   * which is the existing behaviour for decks that don't use this convention.
   */
  structured: boolean;
}

const FIELD_LABELS: Array<{ key: keyof Omit<NoteFields, 'structured'>; re: RegExp }> = [
  { key: 'screenType', re: /^screen\s*type\s*:\s*/i },
  { key: 'correctAnswer', re: /^correct\s*answers?\s*:\s*/i },
  { key: 'feedbackCorrect', re: /^feedback\s*\(?correct\)?\s*:\s*/i },
  { key: 'feedbackIncorrect', re: /^feedback\s*\(?incorrect\)?\s*:\s*/i },
  { key: 'narration', re: /^(narration|voice[\s-]*over|vo\s*script)\s*:\s*/i },
  { key: 'visualNotes', re: /^(visual|design|graphic)\s*notes?\s*:\s*/i },
  { key: 'interactivity', re: /^interactivity(\s*\/\s*dev(eloper)?\s*notes?)?\s*:\s*/i },
];

function empty(): NoteFields {
  return {
    screenType: '',
    narration: '',
    visualNotes: '',
    interactivity: '',
    correctAnswer: '',
    feedbackCorrect: '',
    feedbackIncorrect: '',
    structured: false,
  };
}

/**
 * Split a speaker-notes blob into its labelled fields.
 *
 * Each field's label must open its own paragraph — PowerPoint gives each
 * bullet/line in the notes pane its own paragraph, which readNotes() already
 * joins with `\n`, so a label reliably starts a line. A field's value can
 * still wrap over several paragraphs (the "Interactivity:" field in
 * particular runs long), so every line up to the next recognised label, or the
 * end of the notes, is folded into the field that opened.
 *
 * Blank lines are separators only; they neither start nor break a field.
 */
export function parseNoteFields(notes: string): NoteFields {
  const out = empty();
  if (!notes.trim()) return out;

  let current: keyof Omit<NoteFields, 'structured'> | null = null;
  for (const raw of notes.split('\n')) {
    const line = raw.trim();
    if (!line) continue;

    const label = FIELD_LABELS.find(({ re }) => re.test(line));
    if (label) {
      current = label.key;
      out.structured = true;
      const value = line.replace(label.re, '').trim();
      out[label.key] = value;
      continue;
    }
    if (current) {
      out[current] = out[current] ? `${out[current]} ${line}` : line;
    }
    // A line before any label is recognised carries no field to attach to and
    // is dropped — it is usually a blank first paragraph PowerPoint leaves in
    // an otherwise-empty notes pane.
  }
  return out;
}
