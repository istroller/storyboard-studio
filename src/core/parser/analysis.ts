/**
 * The import report (§24).
 *
 * "Your storyboard contains 42 slides. Detected: 8 content screens, 10 knowledge
 *  checks… 3 slides need review."
 *
 * Derived entirely from what the importer already recorded on each screen, so it
 * costs nothing to recompute and stays correct after the author edits a screen
 * or reopens the project. Nothing here re-runs classification.
 */

import type { CourseProject, Screen, ScreenKind } from '../../shared/types.ts';
import { SCREEN_KIND_LABELS } from '../../shared/types.ts';
import { REVIEW_THRESHOLD } from './infer.ts';

export interface KindTally {
  kind: ScreenKind;
  label: string;
  count: number;
}

export interface ReviewItem {
  screenId: string;
  /** Screen number as authored, for pointing the author back at the deck. */
  number: string;
  title: string;
  kind: ScreenKind;
  confidence: number;
  /** Other kinds worth offering, strongest first. */
  alternatives: ScreenKind[];
  evidence: string[];
  messages: Array<{ severity: 'error' | 'warn' | 'info'; code: string; message: string }>;
  /** Worst severity present, used for ordering and for the badge colour. */
  worst: 'error' | 'warn' | 'info';
}

export interface ImportReport {
  slideCount: number;
  screenCount: number;
  publishedCount: number;
  byKind: KindTally[];
  needsReview: ReviewItem[];
  errorCount: number;
  warnCount: number;
  infoCount: number;
}

const SEVERITY_RANK: Record<'error' | 'warn' | 'info', number> = { error: 0, warn: 1, info: 2 };

/**
 * A screen reaches the review list for either of two independent reasons: the
 * classifier was unsure what it is, or something concrete could not be resolved.
 * They are separate failures — a confidently identified quiz can still be
 * missing its answer key — so neither is folded into the other.
 *
 * Screens the author has already settled drop off the list and stay off, which
 * is what makes the list finishable.
 */
export function needsReview(screen: Screen): boolean {
  const inf = screen.inference;
  if (!inf || inf.reviewed) return false;
  return inf.confidence < REVIEW_THRESHOLD || inf.ambiguities.length > 0;
}

export function buildReport(project: CourseProject, slideCount?: number): ImportReport {
  const tally = new Map<ScreenKind, number>();
  for (const screen of project.screens) {
    tally.set(screen.kind, (tally.get(screen.kind) ?? 0) + 1);
  }

  const byKind: KindTally[] = [...tally.entries()]
    .map(([kind, count]) => ({ kind, label: SCREEN_KIND_LABELS[kind], count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

  let errorCount = 0;
  let warnCount = 0;
  let infoCount = 0;

  const review: ReviewItem[] = [];
  for (const screen of project.screens) {
    const inf = screen.inference;
    if (!inf) continue;
    for (const a of inf.ambiguities) {
      if (a.severity === 'error') errorCount++;
      else if (a.severity === 'warn') warnCount++;
      else infoCount++;
    }
    if (!needsReview(screen)) continue;

    const messages = [...inf.ambiguities].sort(
      (a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity],
    );
    review.push({
      screenId: screen.id,
      number: screen.number,
      title: screen.title,
      kind: screen.kind,
      confidence: inf.confidence,
      alternatives: inf.alternatives,
      evidence: inf.evidence,
      messages,
      worst: messages[0]?.severity ?? 'warn',
    });
  }

  // Worst first, then by deck order — the author works top-down and wants the
  // thing that would actually break the course before the cosmetic notes.
  review.sort(
    (a, b) =>
      SEVERITY_RANK[a.worst] - SEVERITY_RANK[b.worst] ||
      a.confidence - b.confidence ||
      a.number.localeCompare(b.number, undefined, { numeric: true }),
  );

  return {
    slideCount: slideCount ?? project.screens.length,
    screenCount: project.screens.length,
    publishedCount: project.screens.filter((s) => s.published).length,
    byKind,
    needsReview: review,
    errorCount,
    warnCount,
    infoCount,
  };
}
