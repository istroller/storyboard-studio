import { useMemo, useState } from 'react';
import type { CourseProject, ScreenKind } from '../../shared/types.ts';
import { SCREEN_KIND_LABELS } from '../../shared/types.ts';
import { buildReport } from '../../core/parser/analysis.ts';
import type { ReviewItem } from '../../core/parser/analysis.ts';

interface Props {
  project: CourseProject;
  /** Reclassify a screen and mark its review item settled. */
  onReclassify: (screenId: string, kind: ScreenKind) => void;
  /** Accept the importer's reading as-is. */
  onAccept: (screenId: string) => void;
  /** Accept every remaining item and go straight to the editor. */
  onAcceptAll: () => void;
  onOpenScreen: (screenId: string) => void;
  onDone: () => void;
}

const SEVERITY_LABEL = { error: 'Needs a fix', warn: 'Check this', info: 'For your information' };

/**
 * The §24 analysis screen and the §25 human-in-the-loop review, in one step.
 *
 * The design principle is that the importer never silently makes an
 * instructional decision it was unsure about. Every uncertain call is shown
 * with the evidence behind it and three ways out: accept it, pick a different
 * screen type, or open the screen and deal with it directly.
 */
export function ReviewPanel({
  project,
  onReclassify,
  onAccept,
  onAcceptAll,
  onOpenScreen,
  onDone,
}: Props) {
  const report = useMemo(() => buildReport(project), [project]);
  const [expanded, setExpanded] = useState<string>(report.needsReview[0]?.screenId ?? '');

  const clean = report.needsReview.length === 0;

  return (
    <div className="review">
      <header className="review-head">
        <h1>Storyboard analysis</h1>
        <p className="review-lede">
          Your storyboard contains <strong>{report.slideCount} slides</strong> and produced{' '}
          <strong>{report.screenCount} screens</strong>
          {report.publishedCount !== report.screenCount &&
            ` (${report.publishedCount} published, ${
              report.screenCount - report.publishedCount
            } held back)`}
          .
        </p>
      </header>

      <section className="review-section">
        <h2>What was detected</h2>
        <ul className="tally">
          {report.byKind.map((t) => (
            <li key={t.kind}>
              <span className="tally-count">{t.count}</span>
              <span className="tally-label">
                {t.label}
                {t.count === 1 ? '' : ' screens'}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="review-section">
        <div className="review-section-head">
          <h2>
            {clean
              ? 'Nothing needs your attention'
              : `${report.needsReview.length} screen${
                  report.needsReview.length === 1 ? '' : 's'
                } need review`}
          </h2>
          {!clean && (
            <button className="mini" onClick={onAcceptAll}>
              Accept all as imported
            </button>
          )}
        </div>

        {clean ? (
          <p className="review-clean">
            Every screen was classified with high confidence and nothing was left unresolved. You
            can still change any screen’s type later in the editor.
          </p>
        ) : (
          <ul className="review-list">
            {report.needsReview.map((item) => (
              <ReviewRow
                key={item.screenId}
                item={item}
                open={expanded === item.screenId}
                onToggle={() =>
                  setExpanded((cur) => (cur === item.screenId ? '' : item.screenId))
                }
                onReclassify={(kind) => onReclassify(item.screenId, kind)}
                onAccept={() => onAccept(item.screenId)}
                onOpen={() => onOpenScreen(item.screenId)}
              />
            ))}
          </ul>
        )}
      </section>

      <footer className="review-foot">
        <button className="btn primary" onClick={onDone}>
          {clean ? 'Open the editor' : 'Continue to the editor'}
        </button>
        {!clean && (
          <span className="review-hint">
            You can come back to this list at any time — nothing is discarded.
          </span>
        )}
      </footer>
    </div>
  );
}

interface RowProps {
  item: ReviewItem;
  open: boolean;
  onToggle: () => void;
  onReclassify: (kind: ScreenKind) => void;
  onAccept: () => void;
  onOpen: () => void;
}

function ReviewRow({ item, open, onToggle, onReclassify, onAccept, onOpen }: RowProps) {
  // The runner-up kinds the scorer actually considered come first, because they
  // are the likely answers. The full list stays available behind the dropdown so
  // the author is never boxed in by what the scorer happened to rank.
  const suggested = item.alternatives;
  const rest = (Object.keys(SCREEN_KIND_LABELS) as ScreenKind[]).filter(
    (k) => k !== item.kind && !suggested.includes(k),
  );

  return (
    <li className={`review-item sev-${item.worst}`}>
      <button className="review-row" onClick={onToggle} aria-expanded={open}>
        <span className={`sev sev-${item.worst}`}>{SEVERITY_LABEL[item.worst]}</span>
        <span className="review-num">{item.number}</span>
        <span className="review-title">{item.title || 'Untitled'}</span>
        <span className="review-kind">
          read as {SCREEN_KIND_LABELS[item.kind]} · {Math.round(item.confidence * 100)}% confident
        </span>
        <span className="review-chevron">{open ? '−' : '+'}</span>
      </button>

      {open && (
        <div className="review-detail">
          <ul className="review-messages">
            {item.messages.map((m, i) => (
              <li key={i} className={`sev-${m.severity}`}>
                {m.message}
              </li>
            ))}
          </ul>

          {item.evidence.length > 0 && (
            <p className="review-evidence">
              Read as {SCREEN_KIND_LABELS[item.kind]} because {item.evidence.join('; ')}.
            </p>
          )}

          <div className="review-actions">
            <button className="btn" onClick={onAccept}>
              Keep as {SCREEN_KIND_LABELS[item.kind]}
            </button>

            {suggested.map((kind) => (
              <button key={kind} className="btn" onClick={() => onReclassify(kind)}>
                Make it a {SCREEN_KIND_LABELS[kind]}
              </button>
            ))}

            <select
              className="review-select"
              value=""
              onChange={(e) => {
                if (e.target.value) onReclassify(e.target.value as ScreenKind);
              }}
            >
              <option value="">Choose another type…</option>
              {rest.map((kind) => (
                <option key={kind} value={kind}>
                  {SCREEN_KIND_LABELS[kind]}
                </option>
              ))}
            </select>

            <button className="mini" onClick={onOpen}>
              Open this screen
            </button>
          </div>
        </div>
      )}
    </li>
  );
}

/** Count of screens still awaiting a decision — drives the toolbar badge. */
export function reviewCount(project: CourseProject): number {
  return buildReport(project).needsReview.length;
}
