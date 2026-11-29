/**
 * Storyboard interpreter: RawDeck -> CourseProject.
 *
 * This encodes the conventions instructional designers actually use in
 * storyboard decks:
 *
 *   - a panel labelled ON-SCREEN TEXT / NARRATION (AUDIO) / VISUAL & INTERACTION NOTES
 *   - a screen-type badge in caps ("POP-UP QUIZ", "BRANCHING SCENARIO")
 *   - answer options marked with the filled/hollow bullets from PowerPoint
 *     (a filled bullet marks the key), or lettered A) B) C) with
 *     "Correct = C" recorded in the design notes
 *   - tab items marked with a triangle
 *   - "[Button: ...]" and "[text entry field]" placeholders
 *
 * Anything it cannot classify is preserved as a paragraph so no authored
 * content is ever silently dropped — the editor can fix what the heuristics miss.
 */

import type {
  Asset,
  BranchOption,
  Choice,
  CourseProject,
  Question,
  ReflectionField,
  Screen,
  ScreenKind,
  TabItem,
  TextBlock,
  Theme,
} from '../../shared/types.ts';
import { DEFAULT_SETTINGS, DEFAULT_THEME, PROJECT_VERSION } from '../../shared/types.ts';
import type { RawDeck, RawShape, RawSlide } from './pptx.ts';
import { shapeText } from './pptx.ts';
import type { LineFacts, SignalInput } from './signals.ts';
import { detectAmbiguities, infer } from './infer.ts';
import { parseNoteFields } from './noteFields.ts';

// ---------------------------------------------------------------------------
// id generation
// ---------------------------------------------------------------------------

function makeIdFactory() {
  let n = 0;
  return (prefix: string) => `${prefix}-${(++n).toString(36)}`;
}

// ---------------------------------------------------------------------------
// text predicates
// ---------------------------------------------------------------------------

const NBSP = / /g;

function clean(s: string): string {
  return s.replace(NBSP, ' ').replace(/\s+/g, ' ').trim();
}

/** All-caps label-ish line: has letters, no lowercase letters, reasonably short. */
function isCaps(s: string): boolean {
  const t = clean(s);
  if (!t || t.length > 70) return false;
  if (!/[A-Za-z]/.test(t)) return false;
  return t === t.toUpperCase();
}

/**
 * Panel labels are routinely decorated: "→ GRAPHIC DESIGNER NOTES",
 * "⚡ INTERACTIVITY / DEV NOTES", "• VOICEOVER". The decoration carries no
 * meaning but anchors the patterns below to the wrong first character, and an
 * unrecognised notes label means production notes get rendered to learners.
 */
function stripDecoration(s: string): string {
  return s.replace(/^[^\p{L}\p{N}]+/u, '').trim();
}

const PANEL_LABELS: Array<{ re: RegExp; field: 'onscreen' | 'narration' | 'notes' }> = [
  { re: /^ON[\s-]*SCREEN\s*TEXT\b/i, field: 'onscreen' },
  { re: /^(SCREEN\s*)?TEXT\s*\(ON[\s-]*SCREEN\)/i, field: 'onscreen' },
  { re: /^NARRATION\b/i, field: 'narration' },
  { re: /^(VOICE[\s-]*OVER|VO\s*SCRIPT|AUDIO\s*SCRIPT)\b/i, field: 'narration' },
  // Bare abbreviations must be the whole label. Matched as a prefix, "VO"
  // would claim any narration line beginning "VO ..." as a label of its own.
  { re: /^OST\s*[:.]?$/i, field: 'onscreen' },
  { re: /^VO\s*[:.]?$/i, field: 'narration' },
  // Allow qualifying words between the discipline and "NOTES", so that
  // "GRAPHIC DESIGNER NOTES" and "INTERACTIVITY / DEV NOTES" both match.
  {
    re: /^(VISUAL|GRAPHIC|DESIGN\w*|DEVELOPER|DEV|PRODUCTION|INTERACTION|INTERACTIVITY|MOTION|ACCESSIBILITY|A11Y)\b[A-Z\s/&,().+-]{0,24}?NOTES?\b/i,
    field: 'notes',
  },
];

function panelLabel(s: string): 'onscreen' | 'narration' | 'notes' | null {
  const t = stripDecoration(clean(s));
  if (t.length > 60) return null;
  for (const { re, field } of PANEL_LABELS) {
    if (re.test(t)) return field;
  }
  return null;
}

/** "SCREEN 01" / "Slide #4" — a numbering label, not a screen-type badge. */
function screenNumberLabel(s: string): string {
  const m = stripDecoration(clean(s)).match(/^(?:SCREEN|SLIDE)\s*#?\s*(\d{1,3}[A-Za-z]?)$/i);
  return m ? m[1] : '';
}

/** Free-standing design commentary that is not behind a label. */
function looksLikeLooseNotes(s: string): boolean {
  const t = clean(s);
  // "SECTION DIVIDER: dark treatment, oversized numeral" is commentary, but a
  // bare "SECTION DIVIDER" is the screen-type badge — only the sentence form
  // is a note, or the badge would be swallowed and the screen misclassified.
  if (/^SECTION DIVIDER\b\s*\S+/i.test(t)) return true;
  return /^(GRAPHIC NOTE|DESIGN NOTE|DEV NOTE|PRODUCTION NOTE|NOTE TO (THE )?(DESIGNER|DEVELOPER))\b/i.test(
    t,
  );
}

function isFooter(s: string): boolean {
  return /^SCREEN\s+\S+\s+OF\s+\d+/i.test(clean(s));
}

function isScreenNumber(s: string): boolean {
  return /^\d{1,3}[A-Za-z]?$/.test(clean(s));
}

// ---------------------------------------------------------------------------
// line-level markers
// ---------------------------------------------------------------------------

const CORRECT_MARKS = '●⬤⚫☉☑✓✔⦿'; // ● ⬤ ⚫ ☑ ✓ ✔ ⦿
// Deliberately excludes "•" and "◦": those are ordinary list bullets, not
// answer options, and treating them as options invents quizzes on summary screens.
const OPTION_MARKS = '○◯⚪☐□'; // ○ ◯ ⚪ ☐ □
const TAB_MARKS = '▸▶►➤‣'; // ▸ ▶ ► ➤ ‣

interface ParsedLine {
  raw: string;
  text: string;
  type: 'choice' | 'tab' | 'button' | 'field' | 'image' | 'text';
  correct: boolean;
  /** Letter for "A) ..." style options. */
  letter: string;
  bulleted: boolean;
  numbered: boolean;
}

/**
 * A glyph-marked option that also repeats its own letter — "✓ B. Use this
 * changelog…" — is common where a storyboard both ticks the key and labels it
 * for the reader. The player draws its own A/B/C badge beside every option, so
 * leaving the prefix in place doubled the letter on screen. Stripped only when
 * it is genuinely a letter prefix (`B. ` / `B) `), never touching a sentence
 * that happens to open with a capital letter and a period.
 */
function stripOwnLetter(text: string): { text: string; letter: string } {
  const m = text.match(/^([A-H])[).]\s+(.*)$/s);
  return m ? { text: m[2], letter: m[1] } : { text, letter: '' };
}

function parseLine(raw: string, bulletedFromXml: boolean): ParsedLine {
  const text = raw.replace(NBSP, ' ').trim();
  const base: ParsedLine = {
    raw,
    text,
    type: 'text',
    correct: false,
    letter: '',
    bulleted: bulletedFromXml,
    numbered: false,
  };
  if (!text) return base;

  const first = text[0];

  if (CORRECT_MARKS.includes(first)) {
    return { ...base, type: 'choice', correct: true, ...stripOwnLetter(text.slice(1).trim()) };
  }
  if (OPTION_MARKS.includes(first) && text.length > 2) {
    // A lone bullet char is a list bullet, not necessarily an answer option;
    // the caller decides using surrounding context.
    return { ...base, type: 'choice', correct: false, ...stripOwnLetter(text.slice(1).trim()) };
  }
  if (TAB_MARKS.includes(first)) {
    return { ...base, type: 'tab', text: text.slice(1).trim() };
  }

  const lettered = text.match(/^([A-H])[).]\s+(.*)$/s);
  if (lettered) {
    return { ...base, type: 'choice', letter: lettered[1], text: lettered[2].trim() };
  }

  // A line that is only bracket placeholders, e.g. "[Button: Begin]  [Submit]"
  if (/^\[[^\]]+\](\s*\[[^\]]+\])*$/.test(text)) {
    const inner = text.match(/\[([^\]]+)\]/g) ?? [];
    const labels = inner.map((s) => s.slice(1, -1).trim());
    const isField = labels.every((l) => /text\s*(entry|input)|entry\s*field|free\s*text/i.test(l));
    // "[ screenshot: chat panel on the left ]" reserves space for a graphic.
    // Treating it as a button renders a dead pill where a picture belongs.
    const isImage = labels.every((l) =>
      /^(screenshot|image|graphic|visual|photo|illustration|icon|diagram|video still|mockup)\b/i.test(l),
    );
    return {
      ...base,
      type: isField ? 'field' : isImage ? 'image' : 'button',
      text: labels
        .map((l) =>
          l
            .replace(/^Button:\s*/i, '')
            .replace(
              /^(screenshot|image|graphic|visual|photo|illustration|icon|diagram|video still|mockup)\s*[:\-–—]?\s*/i,
              '',
            ),
        )
        .join(' | '),
    };
  }

  const numbered = /^\d{1,2}[.)]\s+/.test(text);
  return { ...base, numbered, text };
}

// ---------------------------------------------------------------------------
// panel extraction
// ---------------------------------------------------------------------------

interface SlicedSlide {
  number: string;
  badge: string;
  title: string;
  heading: string;
  onscreen: ParsedLine[];
  narration: string;
  notes: string;
  /** Caps label -> following body, for things like WHAT HAPPENS / COACHING CALLOUT. */
  extraSections: Array<{ label: string; body: ParsedLine[] }>;
  images: string[];
  screenTotal: number;
  /**
   * Correct/incorrect feedback declared in a dedicated speaker-notes field
   * ("Feedback correct: …"), rather than embedded in narration behind a
   * "(correct):" parenthetical. Applied to every question extracted from this
   * screen, since this convention writes one knowledge check per screen.
   */
  noteFeedbackCorrect: string;
  noteFeedbackIncorrect: string;
}

/**
 * Options written along one line instead of down a list:
 *
 *   A. "This isn't right, fix it." B. "Make the header bolder…" C. "…"
 *
 * A storyboard author typing into a narrow panel does this constantly, and the
 * result is indistinguishable from prose to a line-oriented parser — so the
 * three choices arrived as a single unreadable bullet and the branching screen
 * lost its branches.
 *
 * Splitting is only safe when the markers are *sequential* (A, B, C — not A, C,
 * Q), because ordinary prose is full of things like "see note B." A run that
 * does not count up is left exactly as written.
 */
function splitInlineOptions(text: string): string[] {
  for (const [re, first] of [
    [/(?=(?:^|\s)[A-H][.)]\s+)/g, 'A'],
    [/(?=(?:^|\s)\d{1,2}[.)]\s+)/g, '1'],
  ] as const) {
    const parts = text.split(re).map((p) => p.trim()).filter(Boolean);
    if (parts.length < 2) continue;

    const markers = parts.map((p) => p.match(/^([A-H]|\d{1,2})[.)]\s+/)?.[1] ?? '');
    if (markers.some((m) => m === '')) continue;

    const sequential = markers.every((m, i) =>
      first === 'A'
        ? m.charCodeAt(0) === 'A'.charCodeAt(0) + i
        : Number(m) === i + 1,
    );
    if (sequential) return parts;
  }
  return [];
}

function linesOf(shape: RawShape): ParsedLine[] {
  const out: ParsedLine[] = [];
  for (const p of shape.paragraphs) {
    if (p.text.trim().length === 0) continue;
    const inline = splitInlineOptions(p.text);
    if (inline.length >= 2) {
      // Re-parsed individually, so each segment goes through the ordinary
      // lettered-option and quote handling and nothing downstream has to know
      // the storyboard put them on one line.
      for (const part of inline) out.push(parseLine(part, p.bulleted));
      continue;
    }
    out.push(parseLine(p.text, p.bulleted));
  }
  return out;
}

/** Horizontal overlap of two shapes, in px. */
function overlapX(a: RawShape, b: RawShape): number {
  const left = Math.max(a.x, b.x);
  const right = Math.min(a.x + a.w, b.x + b.w);
  return right - left;
}

/**
 * Find the shape that a label introduces.
 *
 * Storyboards put the label directly above its content, but panels are often
 * laid out as columns — so "the next shape in reading order" is the next
 * column's label, not this label's content. Pair by column instead: the
 * nearest unconsumed shape below the label whose horizontal span overlaps it.
 */
function findContentFor(
  shapes: RawShape[],
  labelIdx: number,
  consumed: Set<number>,
  isLabelIdx: (i: number) => boolean,
): number {
  const label = shapes[labelIdx];

  if (label.hasGeometry) {
    let best = -1;
    let bestScore = Infinity;
    for (let j = 0; j < shapes.length; j++) {
      if (j === labelIdx || consumed.has(j) || isLabelIdx(j)) continue;
      const cand = shapes[j];
      if (!cand.hasGeometry) continue;
      if (cand.y <= label.y + 2) continue; // must sit below the label
      const ov = overlapX(label, cand);
      // Require a substantial overlap, not merely a positive one. Adjacent
      // columns routinely abut or overlap by a pixel — a label spanning
      // x 123-1001 beside a column starting at x 1000 was claiming that
      // column's content, silently swapping on-screen text with design notes.
      const span = Math.min(label.w, cand.w);
      if (span <= 0 || ov < span * 0.3) continue; // different column
      const score = cand.y - label.y;
      if (score < bestScore) {
        bestScore = score;
        best = j;
      }
    }
    if (best >= 0) return best;
  }

  // No geometry (or nothing below in-column): fall back to document order.
  for (let j = labelIdx + 1; j < shapes.length; j++) {
    if (!consumed.has(j) && !isLabelIdx(j)) return j;
  }
  return -1;
}

function sliceSlide(slide: RawSlide): SlicedSlide {
  const out: SlicedSlide = {
    number: '',
    badge: '',
    title: '',
    heading: '',
    onscreen: [],
    narration: '',
    notes: '',
    extraSections: [],
    images: [],
    screenTotal: 0,
    noteFeedbackCorrect: '',
    noteFeedbackIncorrect: '',
  };

  out.images = slide.shapes.filter((s) => s.kind === 'picture').map((s) => s.assetId);

  // Table-based storyboards: map header cells onto panels.
  for (const table of slide.shapes.filter((s) => s.kind === 'table')) {
    applyTable(table.table, out);
  }

  const allText = slide.shapes.filter((s) => s.kind === 'text');

  // Drop the footer band (page furniture: "SCREEN 2 OF 16", running title).
  const footerYs: number[] = [];
  for (const s of allText) {
    if (isFooter(shapeText(s))) {
      footerYs.push(s.y);
      const m = clean(shapeText(s)).match(/OF\s+(\d+)/i);
      if (m) out.screenTotal = Number(m[1]);
    }
  }
  const shapes = allText.filter(
    (s) => !footerYs.some((y) => s.hasGeometry && Math.abs(s.y - y) <= 24) && !isFooter(shapeText(s)),
  );

  const isPanelLabelIdx = (i: number) =>
    shapes[i].paragraphs.length <= 2 && panelLabel(shapeText(shapes[i])) !== null;
  const isCapsLabelIdx = (i: number) =>
    shapes[i].paragraphs.length === 1 && isCaps(shapeText(shapes[i]));
  const isAnyLabelIdx = (i: number) => isPanelLabelIdx(i) || isCapsLabelIdx(i);

  const consumed = new Set<number>();
  const notesChunks: string[] = [];

  // Pass 1 — known panel labels claim their column content.
  let firstLabelY = Infinity;
  for (let i = 0; i < shapes.length; i++) {
    if (!isPanelLabelIdx(i)) continue;
    const field = panelLabel(shapeText(shapes[i]))!;
    firstLabelY = Math.min(firstLabelY, shapes[i].y);
    consumed.add(i);
    const contentIdx = findContentFor(shapes, i, consumed, isAnyLabelIdx);
    if (contentIdx < 0) continue;
    consumed.add(contentIdx);
    const content = shapes[contentIdx];
    if (field === 'onscreen') out.onscreen.push(...linesOf(content));
    else if (field === 'narration') out.narration = appendPara(out.narration, shapeText(content));
    else notesChunks.push(shapeText(content));
  }

  // A real screen number is unique — a slide has exactly one. Two or more bare
  // digit shapes mean something else is going on: a hotspot or process-step
  // screen annotates its screenshot or its cards with numerals in exactly this
  // shape (a lone "1", "2", "3" text box), and grabbing the first one as the
  // screen's number stranded the rest as un-paired markers with nothing left to
  // build an interaction from. Counted up front so the check below can require
  // uniqueness before ever touching out.number.
  let bareDigitShapes = 0;
  for (let i = 0; i < shapes.length; i++) {
    if (!consumed.has(i) && shapes[i].paragraphs.length === 1 && isScreenNumber(shapeText(shapes[i]))) {
      bareDigitShapes++;
    }
  }

  // Pass 2 — everything else, in reading order.
  const looseBody: ParsedLine[] = [];
  for (let i = 0; i < shapes.length; i++) {
    if (consumed.has(i)) continue;
    const shape = shapes[i];
    const whole = shapeText(shape);
    if (!whole) continue;

    if (looksLikeLooseNotes(whole)) {
      notesChunks.push(whole);
      continue;
    }

    if (!out.number && bareDigitShapes < 2 && isScreenNumber(whole)) {
      out.number = clean(whole);
      continue;
    }

    // "SCREEN 09" sits where a badge would and is all caps, so without this it
    // is claimed as the screen-type badge and the real badge — the type label
    // opposite it — is demoted to the heading.
    if (!out.number) {
      const numbered = screenNumberLabel(whole);
      if (numbered) {
        out.number = numbered;
        continue;
      }
    }

    if (isCapsLabelIdx(i)) {
      // The screen-type badge sits above the panel labels.
      if (!out.badge && shape.y < firstLabelY) {
        out.badge = clean(whole);
        continue;
      }
      // A caps label with prose beneath it is a mini-section (WHAT HAPPENS…).
      const contentIdx = findContentFor(shapes, i, consumed, isAnyLabelIdx);
      const content = contentIdx >= 0 ? shapes[contentIdx] : null;
      const contentIsProse = content !== null && !isCaps(shapeText(content));
      if (contentIsProse && out.heading) {
        consumed.add(contentIdx);
        out.extraSections.push({ label: clean(whole), body: linesOf(content!) });
        continue;
      }
      if (!out.heading) {
        out.heading = clean(whole);
        continue;
      }
      looseBody.push(...linesOf(shape));
      continue;
    }

    if (!out.title && shape.paragraphs.length === 1 && whole.length <= 90) {
      out.title = clean(whole);
      continue;
    }

    looseBody.push(...linesOf(shape));
  }

  // Content that was not behind an ON-SCREEN TEXT label still belongs on screen.
  out.onscreen.push(...looseBody);

  // Append rather than assign: a table-based storyboard has already put its
  // notes column into out.notes before this pass runs.
  out.notes = appendPara(out.notes, notesChunks.join('\n\n'));

  if (slide.notes) {
    const fields = parseNoteFields(slide.notes);
    if (fields.structured) {
      // The notes pane is this convention's badge, VO script and dev-notes
      // panel rolled into one text box. Each field goes exactly where its
      // on-slide-panel equivalent would, and nothing else — the whole blob is
      // never treated as narration, which is what previously put "Screen
      // type: …" and "Interactivity: …" into the voice-over transcript.
      if (!out.badge) out.badge = fields.screenType.toUpperCase();
      if (!out.narration) out.narration = fields.narration;
      out.notes = appendPara(
        out.notes,
        [fields.visualNotes, fields.interactivity].filter(Boolean).join('\n\n'),
      );
      if (fields.correctAnswer) {
        // Reuses the existing "Correct = X" scanner rather than adding a
        // second answer-key mechanism — one path validates key letters against
        // the choices actually on the slide, wherever the letter came from.
        out.notes = appendPara(out.notes, `Correct = ${fields.correctAnswer}.`);
      }
      out.noteFeedbackCorrect = fields.feedbackCorrect;
      out.noteFeedbackIncorrect = fields.feedbackIncorrect;
    } else if (!out.narration && slide.notes.length > 12) {
      // No recognised field — a plain VO reminder left in the notes pane,
      // which is the one case where the whole blob genuinely is the script.
      out.narration = slide.notes;
    }
  }

  return out;
}

function appendPara(existing: string, added: string): string {
  const a = existing.trim();
  const b = added.trim();
  if (!a) return b;
  if (!b) return a;
  return `${a}\n\n${b}`;
}

/** Storyboards laid out as a table: one row per field, or a header row. */
function applyTable(rows: string[][], out: SlicedSlide): void {
  if (rows.length === 0) return;
  const assign = (key: string, value: string) => {
    const label = panelLabel(key);
    if (label === 'onscreen') out.onscreen.push(...value.split('\n').map((l) => parseLine(l, false)));
    else if (label === 'narration') out.narration = appendPara(out.narration, value);
    else if (label === 'notes') out.notes = appendPara(out.notes, value);
    else if (/^(screen|slide)\s*(#|no|number)?$/i.test(clean(key))) out.number = clean(value);
    else if (/^title$/i.test(clean(key))) out.title = clean(value);
    else if (/^(type|screen type|template)$/i.test(clean(key))) out.badge = clean(value).toUpperCase();
    else if (value.trim()) out.extraSections.push({ label: clean(key), body: value.split('\n').map((l) => parseLine(l, false)) });
  };

  const twoColumn = rows.every((r) => r.length === 2);
  if (twoColumn) {
    for (const [k, v] of rows) assign(k, v);
    return;
  }
  // Header row + one data row.
  const [header, ...body] = rows;
  for (const row of body) {
    header.forEach((h, idx) => assign(h, row[idx] ?? ''));
  }
}

// ---------------------------------------------------------------------------
// screen kind
// ---------------------------------------------------------------------------

/**
 * Build the evidence input for one slide.
 *
 * The scoring engine deliberately knows nothing about ParsedLine or SlicedSlide,
 * so the parser hands it a flat structural summary. Everything the engine needs
 * to reason about has already been detected here — it re-derives nothing.
 */
function signalInput(slice: SlicedSlide, index: number, total: number): SignalInput {
  return {
    badge: slice.badge,
    title: slice.title,
    heading: slice.heading,
    notes: slice.notes,
    narration: slice.narration,
    index,
    total,
    imageCount: slice.images.length,
    lines: slice.onscreen.map(
      (l): LineFacts => ({
        text: l.text,
        isChoice: l.type === 'choice',
        isCorrectMarked: l.correct,
        letter: l.letter,
        isTab: l.type === 'tab',
        isField: l.type === 'field',
        isImage: l.type === 'image',
        isButton: l.type === 'button',
        bulleted: l.bulleted,
        numbered: l.numbered,
      }),
    ),
  };
}

// ---------------------------------------------------------------------------
// interaction extraction
// ---------------------------------------------------------------------------

function extractCorrectLetters(notes: string): string[] {
  const out: string[] = [];
  const re = /correct(?:\s+answers?)?\s*(?:is|are|=|:)\s*([A-H](?:\s*(?:,|and|&|\/)\s*[A-H])*)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(notes)) !== null) {
    for (const letter of m[1].split(/[^A-H]+/i)) {
      if (letter) out.push(letter.toUpperCase());
    }
  }
  return out;
}

function detectGraded(badge: string, notes: string): boolean {
  const hay = `${badge}\n${notes}`;
  if (/NON[\s-]*GRADED|NOT\s+SCORED|NOT\s+GRADED|does not count|doesn't count|practice check|formative/i.test(hay)) {
    return false;
  }
  return /GRADED|SCORED|ASSESSMENT|CHECKPOINT|counts toward|score recorded|cmi\.score/i.test(hay);
}

/** Split narration that embeds "(Feedback narration, correct): ..." variants. */
function splitFeedbackNarration(narration: string): {
  base: string;
  correct: string;
  incorrect: string;
} {
  const correct = narration.match(/\((?:feedback[^)]*?,\s*)?correct\)\s*:?\s*[""]?([^""]+)[""]?/i);
  const incorrect = narration.match(
    /\((?:feedback[^)]*?,\s*)?(?:incorrect|wrong)\)\s*:?\s*[""]?([^""]+)[""]?/i,
  );
  let base = narration;
  if (correct) base = base.replace(correct[0], '');
  if (incorrect) base = base.replace(incorrect[0], '');
  return {
    base: base.replace(/\s{2,}/g, ' ').trim(),
    correct: correct ? correct[1].trim() : '',
    incorrect: incorrect ? incorrect[1].trim() : '',
  };
}

/**
 * "Q1: … Q2: … Q3: …" written as a single run of prose.
 *
 * Storyboards routinely list a quiz's prompts without its answer options —
 * the options live in a dev note as "4 answer choices". The options cannot be
 * recovered, but the prompts can, and splitting them into one stub per
 * question saves the author retyping five questions by hand.
 */
function splitNumberedQuestions(text: string): string[] {
  const parts = text
    .split(/(?=\bQ\d{1,2}\s*[:.)]\s)/g)
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length < 2) return [];
  return parts
    .map((p) => p.replace(/^Q\d{1,2}\s*[:.)]\s*/, '').trim())
    .filter((p) => p.length > 0);
}

/** A true/false prompt implies its own options even when none are written. */
function trueFalseChoices(prompt: string, newId: (p: string) => string): Choice[] {
  if (!/\btrue\s*\/\s*false\b|\btrue\s+or\s+false\b/i.test(prompt)) return [];
  return [
    { id: newId('c'), text: 'True', correct: false },
    { id: newId('c'), text: 'False', correct: false },
  ];
}

/** Component labels that become a real interaction on an explore screen. */
const TABBABLE_LABEL = /^(tabs?|chips?|cards?|accordions?|tiles?|pills?)$/i;

/** A line that is only a small integer — a decorative step or hotspot numeral, never itself something a learner reads. */
function isMarkerLine(line: ParsedLine): boolean {
  return line.type === 'text' && /^\d{1,2}$/.test(line.text.trim());
}

/**
 * Numbered hotspot and process-step groups.
 *
 * A storyboard's screenshot markers or step numerals reach the parser as loose
 * text shapes — a numeral, a short label, sometimes a longer description — with
 * no glyph or panel label marking them as a group the way a "▸ Explore" screen
 * does. Two document layouts show up in practice, and shapes are read in
 * document order, so both arrive as flat runs of lines rather than as anything
 * visually grouped:
 *
 *   interleaved  1  Project context  <description>  2  Review finding  3  Next request
 *   columnar     1  2  3  Draft  Check  Refine  <desc>  <desc>  <desc>
 *
 * (Columnar is what a slide laid out as parallel cards produces: every card's
 * numeral first, then every card's title, then every card's body, because that
 * is the order the shapes were drawn in — not because the numerals separated
 * from their labels.)
 *
 * Both become the same click-to-reveal interaction the "▸ Explore" convention
 * already builds. The player renders tabs from screen.tabs regardless of the
 * screen's own kind, so this is available wherever the pattern is found. It is
 * a truthful stand-in for "click each marker to learn what it does" even where
 * the true mechanic is markers positioned over a screenshot at exact
 * coordinates — this parser has no image-hotspot component yet, so a numbered
 * tap-through list is the honest degrade: real interactivity a learner can use,
 * short of the pixel-accurate placement the storyboard actually asked for.
 *
 * Returns null when fewer than two groups can be formed with confidence — a
 * single numeral with no siblings is dropped as decoration by the caller
 * rather than guessed at.
 */
function detectNumberedGroups(
  lines: ParsedLine[],
  start: number,
): { end: number; items: Array<{ label: string; body: string }> } | null {
  let markerCount = 0;
  while (start + markerCount < lines.length && isMarkerLine(lines[start + markerCount])) {
    markerCount++;
  }
  if (markerCount === 0) return null;

  if (markerCount >= 2) {
    // Columnar: N markers, then up to N labels, then up to N descriptions.
    let cursor = start + markerCount;
    const labels: string[] = [];
    while (
      labels.length < markerCount &&
      cursor < lines.length &&
      lines[cursor].type === 'text' &&
      !isMarkerLine(lines[cursor])
    ) {
      labels.push(lines[cursor].text);
      cursor++;
    }
    if (labels.length < 2) return null;
    const bodies: string[] = [];
    while (
      bodies.length < labels.length &&
      cursor < lines.length &&
      lines[cursor].type === 'text' &&
      !isMarkerLine(lines[cursor]) &&
      !isCaps(lines[cursor].text)
    ) {
      bodies.push(lines[cursor].text);
      cursor++;
    }
    return { end: cursor, items: labels.map((label, idx) => ({ label, body: bodies[idx] ?? '' })) };
  }

  // Interleaved: one marker at a time, each immediately followed by its own
  // label and, optionally, a single description line before the next marker.
  const items: Array<{ label: string; body: string }> = [];
  let cursor = start;
  while (cursor < lines.length && isMarkerLine(lines[cursor])) {
    const labelLine = lines[cursor + 1];
    if (!labelLine || labelLine.type !== 'text' || isMarkerLine(labelLine)) break;
    let body = '';
    let next = cursor + 2;
    if (
      next < lines.length &&
      lines[next].type === 'text' &&
      !isMarkerLine(lines[next]) &&
      !isCaps(lines[next].text)
    ) {
      body = lines[next].text;
      next++;
    }
    items.push({ label: labelLine.text, body });
    cursor = next;
  }
  return items.length >= 2 ? { end: cursor, items } : null;
}

interface Extraction {
  blocks: TextBlock[];
  questions: Question[];
  tabs: TabItem[];
  fields: ReflectionField[];
  branchOptions: BranchOption[];
  /** Production directives lifted off the screen, for the design notes. */
  notes: string[];
}

function extractInteractions(
  lines: ParsedLine[],
  kind: ScreenKind,
  badge: string,
  notes: string,
  narration: string,
  newId: (p: string) => string,
): Extraction {
  const blocks: TextBlock[] = [];
  const questions: Question[] = [];
  const tabs: TabItem[] = [];
  const fields: ReflectionField[] = [];
  const branchOptions: BranchOption[] = [];
  const lifted: string[] = [];

  const graded = detectGraded(badge, notes);
  // Decks that keep the answer key in PowerPoint's speaker notes end up with it
  // in `narration`, so scan both rather than only the notes panel.
  const correctLetters = extractCorrectLetters(`${notes}\n${narration}`);
  const fb = splitFeedbackNarration(narration);

  const pushBlock = (kindOfBlock: TextBlock['kind'], text: string) => {
    const t = text.trim();
    if (!t) return;
    blocks.push({ id: newId('b'), kind: kindOfBlock, text: t });
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    // ---- branching paths: "PATH A — "..."" -------------------------------
    const pathMatch = line.text.match(/^PATH\s+([A-Z])\s*[—–:-]\s*(.*)$/i);
    if (pathMatch && (kind === 'branch' || kind === 'scenario')) {
      branchOptions.push({
        id: newId('opt'),
        label: `Path ${pathMatch[1].toUpperCase()}`,
        text: stripQuotes(pathMatch[2]),
        targetScreenId: '',
      });
      i++;
      continue;
    }

    // ---- tab items: "▸ LABEL" then its body ------------------------------
    if (line.type === 'tab') {
      const body: string[] = [];
      let j = i + 1;
      while (j < lines.length && lines[j].type === 'text' && !isCaps(lines[j].text)) {
        body.push(lines[j].text);
        j++;
      }
      tabs.push({ id: newId('tab'), label: line.text, body: body.join('\n').trim() });
      i = j;
      continue;
    }

    // ---- numbered hotspot / step markers ----------------------------------
    if (isMarkerLine(line)) {
      const group = detectNumberedGroups(lines, i);
      if (group) {
        for (const item of group.items) {
          tabs.push({ id: newId('tab'), label: item.label, body: item.body });
        }
        i = group.end;
        continue;
      }
      // A lone numeral with nothing to pair it with is decoration — a step or
      // hotspot badge the design carries, not a word the learner reads — so it
      // is dropped rather than printed as a stray "2".
      i++;
      continue;
    }

    // ---- answer options --------------------------------------------------
    if (line.type === 'choice') {
      const group: ParsedLine[] = [];
      let j = i;
      while (j < lines.length && lines[j].type === 'choice') {
        group.push(lines[j]);
        j++;
      }
      // A run where every item is "correct" is a checklist (✓ used as a bullet
      // on summary screens), not a question — no real MCQ keys every option.
      // This holds at any length: a two-item ✓ list was previously turned into
      // a question with both answers marked correct.
      const allMarked = group.every((g) => g.correct);
      const glyphMarked = group.some((g) => g.correct);

      // A branch/scenario screen writes its paths as plain lettered options —
      // "A. ... B. ... C. ..." — with no glyph marking a "correct" one, because
      // there isn't one; each path is a legitimate direction, not an answer key.
      // Read as an MCQ this becomes a knowledge check with a blank prompt and no
      // right answer, which mis-states the whole screen as a quiz it is not.
      // Glyph-marked groups are excluded: a genuine ✓/● on a branch screen is
      // deliberate authoring and is left to the MCQ path below.
      if (group.length >= 2 && (kind === 'branch' || kind === 'scenario') && !glyphMarked) {
        for (const g of group) {
          branchOptions.push({
            id: newId('opt'),
            label: g.letter ? `Option ${g.letter}` : `Option ${branchOptions.length + 1}`,
            text: stripQuotes(g.text),
            targetScreenId: '',
          });
        }
        i = j;
        continue;
      }

      if (group.length >= 2 && !allMarked) {
        // The prompt is the nearest preceding prose block.
        let prompt = '';
        for (let k = blocks.length - 1; k >= 0; k--) {
          if (blocks[k].kind === 'paragraph' || blocks[k].kind === 'subheading') {
            prompt = blocks[k].text;
            blocks.splice(k, 1);
            break;
          }
        }
        const anyMarked = group.some((g) => g.correct);
        const choices: Choice[] = group.map((g, idx) => {
          const letter = g.letter || String.fromCharCode(65 + idx);
          const correct = anyMarked ? g.correct : correctLetters.includes(letter);
          return { id: newId('c'), text: stripQuotes(g.text), correct };
        });
        if (!choices.some((c) => c.correct) && choices.length > 0) {
          // Nothing marked anywhere — leave unmarked and let the author set it.
        }
        questions.push({
          id: newId('q'),
          prompt: prompt || 'Question',
          choices,
          graded,
          // The player already prints a "Correct."/"Not quite." lead-in, so the
          // fallbacks here must not repeat it.
          feedbackCorrect: fb.correct || 'That matches the approach this section covered.',
          feedbackIncorrect: fb.incorrect || 'Review the options and try again.',
          attempts: graded ? 1 : 2,
          weight: 1,
        });
        i = j;
        continue;
      }
      // Not a question — emit the run as bullets.
      for (const g of group) pushBlock('bullet', g.text);
      i = j;
      continue;
    }

    // ---- reflection prompts: "1. Question?" then "[text entry field]" ----
    if (line.numbered && lines[i + 1]?.type === 'field') {
      fields.push({
        id: newId('f'),
        prompt: line.text.replace(/^\d{1,2}[.)]\s*/, ''),
        placeholder: 'Type your answer…',
      });
      i += 2;
      continue;
    }
    if (line.type === 'field') {
      fields.push({ id: newId('f'), prompt: '', placeholder: 'Type your answer…' });
      i++;
      continue;
    }

    // ---- a quiz whose prompts are written as one paragraph ---------------
    if (kind === 'quiz') {
      const prompts = splitNumberedQuestions(line.text);
      if (prompts.length >= 2) {
        for (const prompt of prompts) {
          questions.push({
            id: newId('q'),
            prompt,
            // Left empty on purpose: the storyboard did not state the options.
            // The editor flags this and the player refuses to gate on it.
            choices: trueFalseChoices(prompt, newId),
            graded,
            feedbackCorrect: fb.correct || 'That matches the approach this section covered.',
            feedbackIncorrect: fb.incorrect || 'Review the options and try again.',
            attempts: graded ? 1 : 2,
            weight: 1,
          });
        }
        i++;
        continue;
      }
    }

    // ---- plain content ---------------------------------------------------
    if (line.type === 'image') {
      // The storyboard reserved a graphic here but cannot supply the file, so
      // the caption is kept as the brief and the author attaches the image.
      blocks.push({ id: newId('b'), kind: 'image', text: line.text, assetId: '', alt: '', size: 'full' });
    } else if (line.type === 'button') {
      pushBlock('button', line.text);
    } else if (isCaps(line.text) && line.text.length <= 70) {
      pushBlock('subheading', line.text);
    } else if (line.bulleted || line.numbered || /^[•\-–]\s+/.test(line.text)) {
      pushBlock('bullet', line.text.replace(/^[•\-–]\s+/, ''));
    } else {
      const directive = parseDirectives(line.text);
      if (directive) {
        for (const spoken of directive.onscreen) pushBlock('paragraph', spoken);
        for (const section of directive.sections) {
          // A component name — Chips, Cards, Tiles, Pills, Accordion, Tabs —
          // names a UI widget, not a heading a learner would ever read. Printing
          // it ("Chips" as a subheading, its options as bullets underneath) is
          // exactly the failure this whole path exists to prevent: the author
          // asked for an interaction and the course showed the build instruction
          // instead of building it.
          //
          // The player renders tabs from screen.tabs alone — nothing about the
          // renderer depends on the screen's own kind — so this applies wherever
          // the label appears, not only on screens already classified as an
          // explore/tabs screen. A drag-and-drop or matching screen the parser
          // has no dedicated model for still gets a working tap-through
          // interaction out of its options, which is a truthful approximation;
          // a "Chips" heading over four inert bullets was not.
          if (TABBABLE_LABEL.test(section.label) && section.items.length >= 2) {
            for (const item of section.items) {
              tabs.push({ id: newId('tab'), label: item, body: '' });
            }
            continue;
          }
          // Everything else (Recap, Resources, Summary, Links…) names content a
          // learner would recognise as a section of the screen, so it renders
          // as written.
          pushBlock('subheading', section.label);
          for (const item of section.items) pushBlock('bullet', item);
        }
        lifted.push(...directive.notes);
      } else {
        const cleaned = unwrapDirective(line.text);
        const items = splitMiddotList(cleaned);
        if (items.length > 0) {
          for (const item of items) pushBlock('bullet', item);
        } else {
          pushBlock('paragraph', cleaned);
        }
      }
    }
    i++;
  }

  // Reflection screens sometimes list prompts without a field marker.
  if (kind === 'reflection' && fields.length === 0) {
    for (const b of blocks.filter((b) => b.kind === 'bullet' || b.kind === 'paragraph')) {
      if (/\?\s*$/.test(b.text)) {
        fields.push({ id: newId('f'), prompt: b.text.replace(/^\d{1,2}[.)]\s*/, ''), placeholder: 'Type your answer…' });
      }
    }
    if (fields.length > 0) {
      for (const f of fields) {
        const idx = blocks.findIndex((b) => b.text.replace(/^\d{1,2}[.)]\s*/, '') === f.prompt);
        if (idx >= 0) blocks.splice(idx, 1);
      }
    }
  }

  return { blocks, questions, tabs, fields, branchOptions, notes: lifted };
}

/**
 * Storyboards routinely write a production directive and put the words the
 * learner actually reads in quotes after it:
 *
 *     Key term callout: "Design Component — a live, editable design…"
 *     Pull quote: "You cannot improve what you do not measure."
 *
 * The label is an instruction to whoever builds the screen; only the quoted
 * part belongs on it. Shipping the whole line puts "Key term callout:" in
 * front of learners.
 *
 * Only fires when the remainder is entirely one quoted string, so ordinary
 * prose containing a colon is left alone.
 */
function unwrapDirective(text: string): string {
  // Drop a leading "Label:" only when what follows opens with a quote — that
  // is the signal the label is a directive and the quote is the real copy.
  const labelled = text.match(/^([A-Za-z][A-Za-z0-9 /&'-]{1,30}):\s*(["“'‘].+)$/s);
  const rest = (labelled ? labelled[2] : text).trim();

  const isWhollyQuoted =
    rest.length > 1 &&
    QUOTE_CHARS.includes(rest[0]) &&
    QUOTE_CHARS.includes(rest[rest.length - 1]) &&
    ![...rest.slice(1, -1)].some((c) => QUOTE_CHARS.includes(c));

  if (isWhollyQuoted) return rest.slice(1, -1).trim();
  return labelled ? rest : text;
}

/**
 * UI components a storyboard names when it is *describing* a screen rather than
 * writing it: "Chips: …", "Resources: …", "Recap: …".
 *
 * Deliberately excludes OPTIONS, QUESTION, FEEDBACK and STEPS. Those labels
 * carry instructional content that the quiz and process extractors already
 * claim, and taking them here would turn answer options into decorative bullets.
 */
/*
 * The label must open a segment. A lookbehind rather than a consuming prefix so
 * the preceding sentence keeps its own punctuation — matching `." ` before
 * "Chips:" would eat the full stop and closing quote off the line the learner
 * actually reads. Anchoring also stops "Key term callout:" being read as a
 * "callout" component: there the word is part of the phrase, not a label.
 */
const COMPONENT_LABEL =
  /(?<=^|[.;·]["'“”’]?\s)(recaps?|resources?|chips?|cards?|tabs?|icons?|links?|callouts?|cta|badges?|pills?|tiles?|accordions?)\s*:\s*/gi;

/**
 * "+ badge", "+ icon row", "+ progress bar" — a note about screen chrome
 * appended to the copy. It tells the developer what to draw; it is not itself
 * anything the learner reads.
 */
const CHROME_ANNOTATION =
  /\s*\+\s*(badges?|icons?(\s+row)?|cta|buttons?|chips?|cards?|graphics?|illustrations?|logos?|progress(\s+bar)?|animations?|timers?|dividers?)\b[^.·]*/gi;

interface DirectiveParse {
  /** The words that genuinely belong on the screen. */
  onscreen: string[];
  /** Component lists the storyboard named, in the order they appeared. */
  sections: Array<{ label: string; items: string[] }>;
  /** Chrome notes, routed to the design notes rather than the screen. */
  notes: string[];
}

/**
 * Split a compound production directive into its parts.
 *
 * Real storyboards write a whole screen on one line:
 *
 *   "Course Complete" + badge. Recap: Prompting · Previews · Feedback.
 *   Resources: "Cheat-sheet" · "Gallery" · "Ask #design"
 *
 * Only the quoted fragments are words the learner reads. "+ badge" is an
 * instruction to the developer, and each "Label: a · b · c" is a component to
 * build — not a sentence to print. Rendering the line verbatim, which is what
 * happened before, puts the build instructions on screen.
 *
 * Returns null for ordinary prose so that normal copy is never touched. The
 * bar for treating a line as a directive is deliberately high: a false positive
 * silently deletes authored words, where a false negative merely leaves a line
 * looking as it always did.
 */
function parseDirectives(text: string): DirectiveParse | null {
  const notes: string[] = [];
  const withoutChrome = text.replace(CHROME_ANNOTATION, (match) => {
    notes.push(match.replace(/^\s*\+\s*/, '').trim());
    return '';
  });

  COMPONENT_LABEL.lastIndex = 0;
  const marks: Array<{ label: string; start: number; end: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = COMPONENT_LABEL.exec(withoutChrome)) !== null) {
    marks.push({ label: m[1], start: m.index, end: m.index + m[0].length });
  }

  // No chrome note and no component list: ordinary prose, leave it alone.
  if (marks.length === 0 && notes.length === 0) return null;

  const sections: DirectiveParse['sections'] = [];
  for (let i = 0; i < marks.length; i++) {
    const body = withoutChrome
      .slice(marks[i].end, i + 1 < marks.length ? marks[i + 1].start : undefined)
      .trim()
      .replace(/[.;]\s*$/, '');
    const items = body
      .split(/\s·\s|\s•\s/)
      .map((part) => stripQuotes(part.trim()).replace(/[.,;]\s*$/, ''))
      .filter(Boolean);
    // A label followed by a single unquoted clause is prose that happens to
    // contain the word — "Resources are listed in the intranet" — not a list.
    const looksLikeList = items.length > 1 || /^["'“”‘’]/.test(body);
    if (looksLikeList && items.length > 0) {
      sections.push({ label: titleCase(marks[i].label), items });
    }
  }

  if (sections.length === 0 && notes.length === 0) return null;

  const head = (marks.length > 0 ? withoutChrome.slice(0, marks[0].start) : withoutChrome)
    .trim()
    .replace(/[.;]\s*$/, '')
    .trim();

  const onscreen: string[] = [];
  if (head) {
    // The head is usually one or more quoted fragments; anything unquoted left
    // over is commentary about the screen and belongs in the notes.
    const quoted = [...head.matchAll(/["“”'‘’]([^"“”]+)["“”'‘’]/g)].map((q) => q[1].trim());
    if (quoted.length > 0) {
      onscreen.push(...quoted);
      const remainder = head.replace(/["“”'‘’][^"“”]+["“”'‘’]/g, '').replace(/[\s.+,;-]+/g, ' ').trim();
      if (remainder) notes.push(remainder);
    } else {
      onscreen.push(head);
    }
  }

  return { onscreen, sections, notes };
}

function titleCase(s: string): string {
  const t = s.trim();
  return t.charAt(0).toUpperCase() + t.slice(1).toLowerCase();
}

/**
 * "Ideate quick concepts" · "Refine with feedback" · "Share with the team"
 *
 * A middot-separated run of quoted items is a list written on one line.
 * Every segment must be fully quoted before this splits: lines that mix prose,
 * a second label and quoted items are too ambiguous to divide safely, and a
 * bad split leaves dangling quote marks mid-sentence.
 */
function splitMiddotList(text: string): string[] {
  if (!/\s·\s/.test(text)) return [];
  const segments = text.split(/\s·\s/).map((s) => s.trim()).filter(Boolean);
  if (segments.length < 2) return [];
  // Each segment must be one quoted run and nothing else. Checking only the
  // outer characters lets through a segment like
  //   "Build the prompt: …" Chips: "for our internal HR portal"
  // which is two quotes with prose between them, not a list item.
  const allQuoted = segments.every(
    (s) =>
      s.length > 1 &&
      QUOTE_CHARS.includes(s[0]) &&
      QUOTE_CHARS.includes(s[s.length - 1]) &&
      ![...s.slice(1, -1)].some((c) => QUOTE_CHARS.includes(c)),
  );
  return allQuoted ? segments.map((s) => s.slice(1, -1).trim()).filter(Boolean) : [];
}

/** Button placeholders the player renders itself. */
const CHROME_BUTTON =
  /^(submit( answer)?|check( my)?( answer)?|continue|next|back|question \d+ of \d+)$/i;

const QUOTE_CHARS = '"\'“”‘’';

function stripQuotes(s: string): string {
  const t = s.trim();
  if (t.length < 2) return t;
  const first = t[0];
  const last = t[t.length - 1];
  if (QUOTE_CHARS.includes(first) && QUOTE_CHARS.includes(last)) {
    return t.slice(1, -1).trim();
  }
  return t.replace(new RegExp(`^[${QUOTE_CHARS}]\\s*`), '').replace(new RegExp(`\\s*[${QUOTE_CHARS}]$`), '').trim();
}

// ---------------------------------------------------------------------------
// theme + settings inference
// ---------------------------------------------------------------------------

function inferTheme(slices: SlicedSlide[]): Theme {
  const theme = { ...DEFAULT_THEME };
  const all = slices
    .map((s) => `${s.notes}\n${s.onscreen.map((l) => l.text).join('\n')}`)
    .join('\n');

  // Pull "Navy (#1E2761)" style declarations out of the designer appendix.
  const named = [...all.matchAll(/([A-Za-z][A-Za-z\s-]{2,20}?)\s*\(\s*(#[0-9A-Fa-f]{6})\s*\)/g)];
  for (const [, rawName, hex] of named) {
    const name = rawName.trim().toLowerCase();
    if (/navy|primary|dark blue|brand/.test(name)) theme.primary = hex.toUpperCase();
    else if (/ice|light blue|secondary|supporting/.test(name)) theme.secondary = hex.toUpperCase();
    else if (/gold|accent|amber|highlight/.test(name)) theme.accent = hex.toUpperCase();
  }
  if (theme.primary) theme.darkBg = shade(theme.primary, -0.18);

  const headerFont = all.match(/Headers?\s*:\s*([A-Za-z][A-Za-z\s]{2,24}?)\s*(?:\(|,|\.|$)/im);
  if (headerFont) theme.headingFont = `${headerFont[1].trim()}, Georgia, serif`;
  const bodyFont = all.match(/Body\s*:\s*([A-Za-z][A-Za-z\s]{2,24}?)\s*(?:\(|,|\.|for|$)/im);
  if (bodyFont) theme.bodyFont = `${bodyFont[1].trim()}, system-ui, sans-serif`;

  return theme;
}

function shade(hex: string, amount: number): string {
  const n = hex.replace('#', '');
  const num = parseInt(n, 16);
  const clampc = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  const r = clampc(((num >> 16) & 255) * (1 + amount));
  const g = clampc(((num >> 8) & 255) * (1 + amount));
  const b = clampc((num & 255) * (1 + amount));
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0').toUpperCase()}`;
}

// ---------------------------------------------------------------------------
// entry point
// ---------------------------------------------------------------------------

export function buildProject(deck: RawDeck, sourceFile: string): CourseProject {
  const newId = makeIdFactory();
  const slices = deck.slides.map(sliceSlide);
  const theme = inferTheme(slices);
  const pendingAmbiguity: Array<{
    screen: Screen;
    input: SignalInput;
    inference: ReturnType<typeof infer>;
  }> = [];

  const screens: Screen[] = slices.map((slice, index) => {
    const input = signalInput(slice, index, slices.length);
    const inference = infer(input);
    const kind = inference.kind;
    // VO scripts are conventionally written inside quotation marks; those are
    // typography for the storyboard reader, not part of what is spoken.
    const narration = stripQuotes(splitFeedbackNarration(slice.narration).base || slice.narration);

    const extraction = extractInteractions(
      slice.onscreen,
      kind,
      slice.badge,
      slice.notes,
      slice.narration,
      newId,
    );

    // A "Feedback correct: … / Feedback incorrect: …" speaker-notes field
    // names its text directly, rather than embedding it in narration behind a
    // "(correct): …" parenthetical — so it has to be applied here instead of
    // through splitFeedbackNarration(). One screen, one knowledge check is
    // what this convention writes, so the same pair applies to every question
    // the screen produced.
    if (slice.noteFeedbackCorrect || slice.noteFeedbackIncorrect) {
      for (const q of extraction.questions) {
        if (slice.noteFeedbackCorrect) q.feedbackCorrect = slice.noteFeedbackCorrect;
        if (slice.noteFeedbackIncorrect) q.feedbackIncorrect = slice.noteFeedbackIncorrect;
      }
    }

    // Mini-sections (WHAT HAPPENS / COACHING CALLOUT) render after the body.
    let blocks = [...extraction.blocks];

    // The player draws its own Submit and question counter, so the storyboard's
    // placeholders for them would otherwise render as stray buttons above the
    // question they belong to.
    if (extraction.questions.length > 0) {
      blocks = blocks.filter(
        (b) =>
          !(
            b.kind === 'button' &&
            b.text
              .split('|')
              .every((label) => CHROME_BUTTON.test(label.trim()))
          ),
      );
    }
    for (const section of slice.extraSections) {
      blocks.push({ id: newId('b'), kind: 'subheading', text: section.label });
      for (const line of section.body) {
        blocks.push({
          id: newId('b'),
          kind: line.bulleted ? 'bullet' : 'paragraph',
          text: line.text,
        });
      }
    }

    const gate =
      extraction.questions.length > 0 ||
      extraction.tabs.length > 0 ||
      extraction.branchOptions.length > 0 ||
      /must (open|view|visit|complete) all|completion rule/i.test(slice.notes);

    const screen: Screen = {
      id: newId('screen'),
      number: slice.number || String(index + 1),
      title: slice.title || slice.heading || `Screen ${index + 1}`,
      kind,
      badge: slice.badge,
      heading: slice.heading,
      blocks,
      narration,
      // Directives lifted off the screen join the storyboard's own notes, so
      // nothing the author wrote is lost — it simply stops being learner copy.
      designNotes: appendPara(slice.notes, extraction.notes.join('\n')),
      questions: extraction.questions,
      branchOptions: extraction.branchOptions,
      tabs: extraction.tabs,
      fields: extraction.fields,
      images: slice.images,
      audioAssetId: '',
      captions: [],
      audioScriptHash: '',
      dark: kind === 'hook' || kind === 'section' || kind === 'closing',
      gateContinue: gate,
      published: kind !== 'appendix',
      inference: {
        confidence: inference.confidence,
        evidence: inference.evidence.map((e) => e.detail),
        alternatives: inference.alternatives.map((a) => a.kind),
        ambiguities: [],
        reviewed: false,
      },
    };
    // Deferred: most ambiguities are facts about the built screen rather than
    // the slide, so they cannot be established until extraction has run.
    // Branch targets are the one exception and are filled in below.
    pendingAmbiguity.push({ screen, input, inference });
    return screen;
  });

  resolveBranchTargets(screens);

  // Now that branch targets resolve, every ambiguity check has what it needs.
  for (const { screen, input, inference } of pendingAmbiguity) {
    screen.inference!.ambiguities = detectAmbiguities(screen, input, inference);
  }

  const assets: Asset[] = deck.media.map((m) => ({
    id: m.id,
    name: m.name,
    mime: m.mime,
    data: m.base64,
  }));

  const settings = { ...DEFAULT_SETTINGS };
  // Ignore the placeholder titles generators leave in docProps.
  const genericTitle = /^(pptxgenjs|powerpoint|google slides|keynote)?\s*presentation\d*$/i;
  const deckTitle = genericTitle.test(deck.title.trim()) ? '' : deck.title.trim();
  settings.title = deckTitle || screens[0]?.title || 'Untitled Course';
  const firstBody = screens[0]?.blocks.find((b) => b.kind === 'paragraph');
  settings.subtitle = firstBody && firstBody.text.length < 140 ? firstBody.text : '';
  settings.identifier = slugify(settings.title).toUpperCase().slice(0, 24) || 'COURSE001';

  // Course-level facts are as often stated in the designer appendix or a notes
  // panel as they are on screen, so scan every field rather than body copy only.
  const allText = slices
    .map((s) => [s.onscreen.map((l) => l.text).join('\n'), s.notes, s.narration].join('\n'))
    .join('\n');
  const pass = allText.match(/passing\s*score\s*:?\s*(\d{1,3})\s*%/i);
  if (pass) settings.passingScore = Math.max(0, Math.min(100, Number(pass[1])));
  const dur = allText.match(/(?:duration|length)\s*:?\s*(\d{1,3})\s*(?:[–-]\s*(\d{1,3}))?\s*min/i);
  if (dur) settings.estimatedMinutes = Number(dur[2] ?? dur[1]);

  return {
    version: PROJECT_VERSION,
    settings,
    theme,
    screens,
    assets,
    resources: [],
    sourceFile,
    importedAt: new Date().toISOString(),
  };
}

/** Point "Path A" options at the screen numbered 9A / titled "Path A Outcome". */
function resolveBranchTargets(screens: Screen[]): void {
  for (const screen of screens) {
    for (const option of screen.branchOptions) {
      const letter = option.label.match(/([A-Z])\s*$/i)?.[1]?.toUpperCase();
      if (!letter) continue;
      const target =
        screens.find(
          (s) =>
            s.kind === 'branchOutcome' &&
            (s.number.toUpperCase().endsWith(letter) ||
              new RegExp(`path\\s+${letter}\\b`, 'i').test(s.title)),
        ) ?? null;
      if (target) option.targetScreenId = target.id;
    }
  }
}

function slugify(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-');
}
