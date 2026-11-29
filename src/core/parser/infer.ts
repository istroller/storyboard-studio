/**
 * Verdict: given the evidence, what kind of screen is this — and how sure are we?
 *
 * signals.ts observes; this module decides. Keeping the two apart is what makes
 * §24's import report and §25's human-in-the-loop review possible: a verdict
 * that carries its runner-up and its margin can be questioned, where a verdict
 * produced by the first regex to match cannot.
 *
 * There is no model here and no network call. The same deck always yields the
 * same verdict, which is also why every branch below is directly testable.
 */

import type { Screen, ScreenKind } from '../../shared/types.ts';
import type { Evidence, SignalInput } from './signals.ts';
import { ANSWER_KEY_RE, collectEvidence } from './signals.ts';

/**
 * How much evidence counts as "enough to be sure". Used to normalize the
 * strength term, so a screen resting on one weak title match cannot report the
 * same certainty as one carrying several agreeing signals.
 *
 * Set at roughly one solid signal plus corroboration — NOT at the weight of an
 * explicit badge. Pegging it to the badge weight meant a deck that simply does
 * not use badges could never exceed 0.5 strength, so nearly every screen in it
 * landed on the review list. Badgeless storyboards are common, and a report
 * that flags all of them is one nobody reads.
 */
const STRONG_EVIDENCE = 2.5;

/** Below this, a screen goes on the review list. */
export const REVIEW_THRESHOLD = 0.6;

export type AmbiguitySeverity = 'error' | 'warn' | 'info';

export interface Ambiguity {
  severity: AmbiguitySeverity;
  /** Stable machine code, so the UI can group and the tests can assert. */
  code: string;
  message: string;
}

export interface Alternative {
  kind: ScreenKind;
  score: number;
}

export interface Inference {
  kind: ScreenKind;
  /** 0..1. The margin over the runner-up, tempered by how much evidence exists. */
  confidence: number;
  /** Everything that vouched for the winning kind, strongest first. */
  evidence: Evidence[];
  /** Runner-up kinds worth offering the author, strongest first. */
  alternatives: Alternative[];
}

function clamp(value: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, value));
}

/**
 * Score every candidate kind, then rank.
 *
 * Confidence blends two independent things, because either alone misleads:
 *
 *   strength — how much evidence exists at all. One faint title match should
 *              not read as certainty just because nothing contradicted it.
 *   margin   — how far clear the winner is. A landslide over a close second
 *              means something quite different from a photo finish.
 *
 * A tie between two well-supported kinds is exactly the case that must reach a
 * human, and only the margin term catches it.
 */
export function infer(input: SignalInput): Inference {
  const evidence = collectEvidence(input);

  const scores = new Map<ScreenKind, number>();
  for (const e of evidence) {
    scores.set(e.kind, (scores.get(e.kind) ?? 0) + e.weight);
  }

  const ranked = [...scores.entries()]
    .map(([kind, score]) => ({ kind, score }))
    .sort((a, b) => b.score - a.score || a.kind.localeCompare(b.kind));

  if (ranked.length === 0) {
    // A slide with no text, no markers and no labels. Content screen is the
    // safe landing: it renders whatever was found and asserts no behaviour.
    return { kind: 'concept', confidence: 0.1, evidence: [], alternatives: [] };
  }

  const top = ranked[0];
  const second = ranked[1]?.score ?? 0;

  const strength = clamp(top.score / STRONG_EVIDENCE, 0, 1);
  const margin = top.score > 0 ? (top.score - second) / top.score : 0;
  const confidence = clamp(0.5 * strength + 0.5 * margin, 0.05, 0.98);

  return {
    kind: top.kind,
    confidence,
    evidence: evidence
      .filter((e) => e.kind === top.kind)
      .sort((a, b) => b.weight - a.weight),
    // Only offer alternatives that were genuinely in contention. Listing every
    // kind that scored a fraction turns the review screen into noise.
    alternatives: ranked
      .slice(1)
      .filter((r) => r.score >= top.score * 0.35 && r.score > 0.5)
      .slice(0, 3),
  };
}

// ---------------------------------------------------------------------------
// ambiguity detection
// ---------------------------------------------------------------------------

/** Media the storyboard names but a .pptx cannot carry across. */
const MEDIA_REF_RE = /\b(video|animation|screen recording|motion graphic|\.mp4|\.mov|\.webm)\b/i;

/**
 * What could not be resolved from the storyboard alone.
 *
 * These are independent of confidence: a screen can be a confidently identified
 * quiz and still be missing its answer key. Both belong on the review list, for
 * different reasons, which is why they are separate concepts rather than one
 * blended "quality" number.
 *
 * Runs after extraction because most of these are facts about the built screen,
 * not about the slide.
 */
export function detectAmbiguities(
  screen: Screen,
  input: SignalInput,
  inference: Inference,
): Ambiguity[] {
  const out: Ambiguity[] = [];
  const push = (severity: AmbiguitySeverity, code: string, message: string) =>
    out.push({ severity, code, message });

  // -- assessment integrity -------------------------------------------------
  for (const q of screen.questions) {
    const label = q.prompt.trim() ? `"${truncate(q.prompt, 48)}"` : 'a question';
    if (q.choices.length === 0) {
      push(
        'warn',
        'no-options',
        `${label} has no answer options — the storyboard stated the question but not the choices.`,
      );
    } else if (q.choices.length === 1) {
      push('warn', 'no-options', `${label} has only one answer option.`);
    } else if (!q.choices.some((c) => c.correct)) {
      // The single most consequential misread: a graded question that scores
      // every learner zero because no key was found.
      push(
        'error',
        'missing-correct-answer',
        `${label} has no correct answer marked${
          ANSWER_KEY_RE.test(screen.designNotes) ? ' — an answer key is present but could not be matched to an option.' : '.'
        }`,
      );
    }
  }

  // -- interactions that would render empty ---------------------------------
  if (screen.kind === 'tabs' && screen.tabs.length < 2) {
    push(
      'warn',
      'thin-interaction',
      `This screen is set up as an explore interaction but only ${screen.tabs.length} item${
        screen.tabs.length === 1 ? ' was' : 's were'
      } found.`,
    );
  }
  if (screen.kind === 'reflection' && screen.fields.length === 0) {
    push('warn', 'thin-interaction', 'This reflection screen has no input fields.');
  }
  if (screen.kind === 'branch' && screen.branchOptions.length < 2) {
    push(
      'warn',
      'thin-interaction',
      `This branching screen has ${screen.branchOptions.length} path${
        screen.branchOptions.length === 1 ? '' : 's'
      } — it needs at least two.`,
    );
  }
  for (const option of screen.branchOptions) {
    if (!option.targetScreenId) {
      push(
        'warn',
        'unresolved-branch',
        `"${option.label}" does not point at an outcome screen yet.`,
      );
    }
  }

  // -- assets ---------------------------------------------------------------
  for (const block of screen.blocks) {
    if (block.kind === 'image' && !block.assetId) {
      push(
        'info',
        'missing-image',
        `The storyboard reserves a graphic here${
          block.text ? ` ("${truncate(block.text, 40)}")` : ''
        } but the deck carried no image for it.`,
      );
    }
  }

  const mediaHay = `${screen.designNotes}\n${screen.blocks.map((b) => b.text).join('\n')}`;
  if (MEDIA_REF_RE.test(mediaHay)) {
    push(
      'info',
      'media-reference',
      'This screen references video or animation, which has to be added by hand after import.',
    );
  }

  // -- conflicting instructions --------------------------------------------
  // The author labelled the slide one thing and told the learner to do another.
  // Neither reading is safely preferable, so this always surfaces regardless of
  // how confident the score was.
  const all = collectEvidence(input);
  const badge = all.find((e) => e.source === 'badge');
  const instruction = all
    .filter((e) => e.source === 'instruction')
    .sort((a, b) => b.weight - a.weight)[0];
  if (badge && instruction && badge.kind !== instruction.kind) {
    push(
      'warn',
      'conflicting-signals',
      `The slide is badged as ${badge.kind} but the on-screen ${instruction.detail}.`,
    );
  }

  // -- overall uncertainty --------------------------------------------------
  if (inference.confidence < REVIEW_THRESHOLD) {
    const others = inference.alternatives.map((a) => a.kind).join(' or ');
    push(
      'warn',
      'low-confidence',
      others
        ? `This could be a ${inference.kind} screen or a ${others} — the storyboard is not explicit.`
        : `There was little evidence for what kind of screen this is; it was treated as ${inference.kind}.`,
    );
  }

  // -- nothing to show ------------------------------------------------------
  const empty =
    screen.blocks.length === 0 &&
    screen.questions.length === 0 &&
    screen.tabs.length === 0 &&
    screen.fields.length === 0 &&
    screen.branchOptions.length === 0 &&
    screen.images.length === 0;
  if (empty) {
    push('warn', 'empty-screen', 'No on-screen content was found for this slide.');
  }

  return out;
}

function truncate(s: string, max: number): string {
  const t = s.trim();
  return t.length <= max ? t : `${t.slice(0, max - 1)}…`;
}
