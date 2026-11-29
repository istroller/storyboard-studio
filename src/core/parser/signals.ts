/**
 * Evidence collection: what does this slide look like?
 *
 * This module answers only "what did I observe", never "what is it". It emits a
 * flat list of weighted Evidence, each vouching for one ScreenKind. infer.ts
 * turns that list into a verdict.
 *
 * Splitting the two is what makes confidence reportable at all. While detection
 * and construction were interleaved, a screen type was simply the first regex
 * that matched — there was no record of what else nearly matched, and so nothing
 * to show an author on a review screen.
 *
 * Nothing here reads or writes course content. Signals point *at* text; they
 * never rewrite it.
 */

import type { ScreenKind } from '../../shared/types.ts';

/** Where an observation came from. Shown to the author as the reason. */
export type SignalSource =
  | 'badge'
  | 'title'
  | 'heading'
  | 'notes'
  | 'instruction'
  | 'structure'
  | 'position'
  | 'content';

export interface Evidence {
  /** The screen kind this observation supports. */
  kind: ScreenKind;
  weight: number;
  source: SignalSource;
  /** Human-readable justification, rendered verbatim in the review screen. */
  detail: string;
}

/**
 * The structural facts about one on-screen line.
 *
 * Deliberately a plain summary rather than the parser's own ParsedLine: it keeps
 * this module free of any dependency on storyboard.ts, which imports *this* one.
 */
export interface LineFacts {
  text: string;
  isChoice: boolean;
  isCorrectMarked: boolean;
  letter: string;
  isTab: boolean;
  isField: boolean;
  isImage: boolean;
  isButton: boolean;
  bulleted: boolean;
  numbered: boolean;
}

export interface SignalInput {
  badge: string;
  title: string;
  heading: string;
  notes: string;
  narration: string;
  lines: LineFacts[];
  /** Position in the deck, used only as a weak tiebreak. */
  index: number;
  total: number;
  /** Pictures actually embedded on the slide. */
  imageCount: number;
}

// ---------------------------------------------------------------------------
// keyword rules
// ---------------------------------------------------------------------------

/**
 * Every keyword is word-anchored. Without \b, "Establishing Trust" matches TAB,
 * "The Latest Guidelines" matches TEST and "Notable Achievements" matches TAB —
 * ordinary screen titles were being reclassified by accidental substrings.
 *
 * Order is priority: the list is first-match-wins, so "BRANCHING SCENARIO"
 * resolves to branch rather than scenario. That resolution happens *before*
 * scoring, which is why a compound badge stays a confident single verdict
 * instead of becoming a two-way tie.
 */
export const KIND_RULES: Array<[RegExp, ScreenKind]> = [
  [/\b(APPENDIX|VISUAL SYSTEM|STYLE GUIDE|INSTRUCTIONS FOR)\b/i, 'appendix'],
  [/\bBRANCH\w*\s*(OUTCOME|RESULT|CONSEQUENCE)\b|\bPATH\s+[A-Z]\s*OUTCOME\b/i, 'branchOutcome'],
  [/\b(CONVERGENCE|REFLECTION BRIDGE)\b/i, 'convergence'],
  [/\b(BRANCH\w*|DECISION POINTS?)\b/i, 'branch'],
  [/\b(TABS?|EXPLORE|ACCORDION|CLICK[\s-]*REVEAL|HOTSPOTS?|FLIP[\s-]*CARDS?)\b/i, 'tabs'],
  [/\b(REFLECT\w*|FILL[\s-]*IN|ACTION PLAN|JOURNAL|FREE[\s-]*TEXT)\b/i, 'reflection'],
  [/\b(QUIZ|KNOWLEDGE CHECK|ASSESSMENT|CHECKPOINT|TEST)\b/i, 'quiz'],
  [/\b(SCENARIO|CASE STUDY|SIMULATION)\b/i, 'scenario'],
  [/\b(OBJECTIVES?|OUTCOMES)\b/i, 'objectives'],
  [/\b(SECTIONS?|MODULES?|CHAPTERS?|DIVIDER)\b/i, 'section'],
  [/\b(SUMMARY|RECAP|KEY TAKEAWAYS?)\b/i, 'summary'],
  [/\b(CLOSING|CONCLUSION|COMPLETE|THANK YOU|WRAP[\s-]*UP)\b/i, 'closing'],
  [/\b(HOOK|OPENING|COLD OPEN)\b/i, 'hook'],
  [/\b(INTRO\w*|WELCOME|TITLE)\b/i, 'intro'],
  [/\b(CONCEPT|CONTENT|TEACHING|LESSON)\b/i, 'concept'],
];

/** First-match-wins keyword lookup. Unchanged semantics from the original parser. */
export function matchKind(text: string): ScreenKind | null {
  if (!text.trim()) return null;
  for (const [re, kind] of KIND_RULES) {
    if (re.test(text)) return kind;
  }
  return null;
}

/**
 * Learner-facing instructions that declare an interaction.
 *
 * These are the §4 examples: "Click each icon to learn more" is a click-to-reveal
 * however the slide is labelled. They read the on-screen copy, which is why they
 * outweigh a title but not an explicit badge.
 *
 * `kind` is data rather than control flow so that when M5 introduces dedicated
 * reveal/accordion/process kinds, re-pointing a rule is a one-token edit.
 */
const INSTRUCTION_RULES: Array<{ re: RegExp; kind: ScreenKind; weight: number; detail: string }> = [
  {
    re: /\b(click|select|tap|choose)\s+(each|every|the|on|any)\b[^.]{0,40}\bto\s+(learn|reveal|see|read|discover|find out|explore)\b/i,
    kind: 'tabs',
    weight: 2.2,
    detail: 'instruction tells the learner to click items to reveal more',
  },
  {
    re: /\b(explore|review)\s+each\b|\bopen each\b|\bexpand each\b/i,
    kind: 'tabs',
    weight: 1.8,
    detail: 'instruction asks the learner to open each item',
  },
  {
    re: /\bselect\s+(the\s+)?(correct|best|right|most appropriate)\s+(answer|option|response|choice)\b/i,
    kind: 'quiz',
    weight: 2.2,
    detail: 'instruction asks for the correct answer',
  },
  {
    re: /\bwhich\s+of\s+the\s+following\b|\bselect\s+all\s+that\s+apply\b/i,
    kind: 'quiz',
    weight: 2.0,
    detail: 'question stem phrasing',
  },
  {
    re: /\btrue\s*(\/|\s+or\s+)\s*false\b/i,
    kind: 'quiz',
    weight: 1.8,
    detail: 'true/false question',
  },
  {
    re: /\bwhat\s+would\s+you\s+do\b|\bchoose\s+(a\s+)?path\b|\bhow\s+do\s+you\s+respond\b/i,
    kind: 'branch',
    weight: 2.0,
    detail: 'instruction asks the learner to choose a path',
  },
  {
    re: /\b(type|write|enter)\s+your\b|\bin\s+your\s+own\s+words\b|\bjot\s+down\b/i,
    kind: 'reflection',
    weight: 2.0,
    detail: 'instruction asks the learner to write something',
  },
  {
    re: /\bby\s+the\s+end\s+of\s+this\b|\byou\s+will\s+be\s+able\s+to\b|\bafter\s+this\s+(course|module|lesson)\b/i,
    kind: 'objectives',
    weight: 2.0,
    detail: 'learning-objective phrasing',
  },
  {
    re: /\b(in\s+summary|to\s+recap|key\s+takeaways?|remember\s+these)\b/i,
    kind: 'summary',
    weight: 1.6,
    detail: 'summary phrasing',
  },
  {
    re: /\b(you\s+have\s+completed|congratulations|course\s+complete)\b/i,
    kind: 'closing',
    weight: 2.0,
    detail: 'completion phrasing',
  },
];

// ---------------------------------------------------------------------------
// evidence collection
// ---------------------------------------------------------------------------

/** "Correct = C" / "Correct answer: B" recorded in a notes panel. */
export const ANSWER_KEY_RE =
  /correct(?:\s+answers?)?\s*(?:is|are|=|:)\s*([A-H](?:\s*(?:,|and|&|\/)\s*[A-H])*)/i;

/** "Step 1 → Step 2 → Step 3" or a run of "1." "2." "3." lines. */
function sequenceStrength(input: SignalInput): number {
  const joined = input.lines.map((l) => l.text).join(' ');
  const stepWords = (joined.match(/\bstep\s+\d\b/gi) ?? []).length;
  const numberedLines = input.lines.filter((l) => l.numbered).length;
  if (stepWords >= 3) return 1.6;
  if (stepWords === 2) return 1.0;
  if (numberedLines >= 3) return 0.9;
  return 0;
}

export function collectEvidence(input: SignalInput): Evidence[] {
  const out: Evidence[] = [];
  const add = (kind: ScreenKind, weight: number, source: SignalSource, detail: string) => {
    if (weight > 0) out.push({ kind, weight, source, detail });
  };

  // -- authored labels ------------------------------------------------------
  // The badge is the author's explicit declaration of screen type, so it is
  // weighted to outrank every inferred signal combined. An author who wrote
  // "POP-UP QUIZ" on the slide has already answered the question.
  const badgeKind = matchKind(input.badge);
  if (badgeKind) add(badgeKind, 5.0, 'badge', `slide is badged "${input.badge.trim()}"`);

  const titleKind = matchKind(input.title);
  if (titleKind) add(titleKind, 1.5, 'title', `title reads "${input.title.trim()}"`);

  const headingKind = matchKind(input.heading);
  if (headingKind && headingKind !== titleKind) {
    add(headingKind, 1.0, 'heading', `heading reads "${input.heading.trim()}"`);
  }

  const notesKind = matchKind(input.notes);
  if (notesKind) add(notesKind, 0.8, 'notes', 'design notes name this screen type');

  // -- learner-facing instructions -----------------------------------------
  const copy = input.lines.map((l) => l.text).join('\n');
  for (const rule of INSTRUCTION_RULES) {
    if (rule.re.test(copy)) add(rule.kind, rule.weight, 'instruction', rule.detail);
  }

  // -- structural shape -----------------------------------------------------
  const choices = input.lines.filter((l) => l.isChoice);
  const marked = choices.filter((l) => l.isCorrectMarked);
  const lettered = input.lines.filter((l) => l.letter !== '');
  const tabs = input.lines.filter((l) => l.isTab);
  const fields = input.lines.filter((l) => l.isField);

  // A run where every option is marked correct is a tick-list on a summary
  // screen, not an answer key — no real question keys all of its options.
  const allMarked = choices.length > 0 && marked.length === choices.length;
  if (choices.length >= 2 && !allMarked) {
    add('quiz', 1.5, 'structure', `${choices.length} answer options are listed`);
  }
  if (marked.length > 0 && !allMarked) {
    add('quiz', 1.0, 'structure', 'one option is marked as the key');
  }
  if (lettered.length >= 2) {
    add('quiz', 1.2, 'structure', `${lettered.length} lettered options (A, B, C…)`);
  }
  if (ANSWER_KEY_RE.test(`${input.notes}\n${input.narration}`)) {
    add('quiz', 1.5, 'notes', 'an answer key is recorded in the notes');
  }
  if (tabs.length >= 2) {
    add('tabs', 1.8, 'structure', `${tabs.length} items marked with tab glyphs`);
  }
  if (fields.length >= 1) {
    add('reflection', 1.8, 'structure', 'the slide reserves a text-entry field');
  }

  const paths = input.lines.filter((l) => /^PATH\s+[A-Z]\s*[—–:-]/i.test(l.text));
  if (paths.length >= 2) {
    add('branch', 2.0, 'structure', `${paths.length} branching paths are written out`);
  }

  const sequence = sequenceStrength(input);
  if (sequence > 0) add('concept', sequence, 'structure', 'content is written as a numbered sequence');

  // -- plain prose ----------------------------------------------------------
  // Absence of every interaction marker is itself evidence: it is what an
  // ordinary content screen looks like. Without this a plain teaching slide
  // would score zero everywhere and be reported as uncertain, burying the
  // genuinely ambiguous slides in a review list of false alarms.
  const hasInteractionMarkers =
    choices.length > 0 || tabs.length > 0 || fields.length > 0 || paths.length > 0;
  const prose = input.lines.filter((l) => !l.isButton && !l.isImage && l.text.length > 0);
  if (!hasInteractionMarkers && prose.length >= 1) {
    add('concept', 1.5, 'content', 'plain body copy with no interaction markers');
  }

  if (input.imageCount > 0) {
    add('concept', 0.3, 'content', `${input.imageCount} image(s) on the slide`);
  }

  // -- deck position --------------------------------------------------------
  // Only the first slide. It is reliably the opening, and weighting it above
  // plain prose reproduces the original parser's "index 0 means hook" fallback.
  //
  // There is deliberately no matching last-slide signal. It reads plausibly but
  // fires on every deck ever imported, and on the many whose final slide is
  // ordinary content it splits the score with `concept` — dragging a screen
  // nobody doubted below the review threshold. A signal that is right sometimes
  // and noisy always is worse than no signal: it costs the report its
  // credibility. A genuine farewell slide is caught by its own wording instead.
  if (input.index === 0) add('hook', 2.0, 'position', 'first slide in the deck');

  return out;
}
