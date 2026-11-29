import { useState } from 'react';
import type {
  Asset,
  BlockKind,
  BranchOption,
  ButtonAction,
  ButtonActionKind,
  Choice,
  Consequence,
  Question,
  ReflectionField,
  Screen,
  ScreenKind,
  TabItem,
  TextBlock,
} from '../../shared/types.ts';
import { buildCaptions } from '../../core/runtime/captions.ts';
import {
  BUTTON_ACTION_LABELS,
  SCREEN_KIND_LABELS,
  audioIsStale,
  defaultButtonAction,
  hashScript,
  isSafeUrl,
} from '../../shared/types.ts';

interface Props {
  screen: Screen;
  screens: Screen[];
  assets: Asset[];
  onAddAsset: (name: string, mime: string, data: string) => string;
  onChange: (patch: Partial<Screen>) => void;
}

const BLOCK_KINDS: BlockKind[] = ['heading', 'subheading', 'paragraph', 'bullet', 'button', 'image'];

let seq = 0;
const uid = (prefix: string) => `${prefix}-e${(seq++).toString(36)}${Date.now().toString(36)}`;

function Section({
  title,
  children,
  action,
  secondaryAction,
}: {
  title: string;
  children: React.ReactNode;
  action?: React.ReactNode;
  secondaryAction?: React.ReactNode;
}) {
  return (
    <section className="group">
      <h3>
        {title}
        {(action || secondaryAction) && (
          <span className="group-action">
            {secondaryAction}
            {action}
          </span>
        )}
      </h3>
      {children}
    </section>
  );
}

/**
 * Editor for one image block: pick a file, describe it, size it.
 *
 * Alt text is prompted for rather than optional — an image with no text
 * alternative is invisible to a screen reader, and e-learning is usually
 * bought against an accessibility standard.
 */
function ImageBlockEditor({
  block,
  assets,
  onAddAsset,
  onPatch,
}: {
  block: TextBlock;
  assets: Asset[];
  onAddAsset: (name: string, mime: string, data: string) => string;
  onPatch: (patch: Partial<TextBlock>) => void;
}) {
  const [busy, setBusy] = useState(false);
  const asset = assets.find((a) => a.id === block.assetId);

  const choose = async () => {
    setBusy(true);
    try {
      const picked = await window.api.pickImages();
      if (picked.length > 0) {
        const first = picked[0];
        const id = onAddAsset(first.name, first.mime, first.data);
        onPatch({ assetId: id });
      }
    } catch {
      /* the picker was dismissed or failed; leave the block as it is */
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="image-block">
      <div className="image-main">
        {asset ? (
          <img
            className="image-thumb"
            src={`data:${asset.mime};base64,${asset.data}`}
            alt={block.alt || ''}
          />
        ) : (
          <div className="image-empty">No image attached</div>
        )}
        <div className="image-actions">
          <button className="mini" onClick={choose} disabled={busy}>
            {busy ? 'Opening…' : asset ? 'Replace image…' : 'Choose image…'}
          </button>
          {asset && (
            <button className="mini danger" onClick={() => onPatch({ assetId: '' })}>
              Remove
            </button>
          )}
          <select
            value={block.size ?? 'full'}
            onChange={(e) => onPatch({ size: e.target.value as 'full' | 'medium' | 'small' })}
          >
            <option value="full">Full width</option>
            <option value="medium">Medium</option>
            <option value="small">Small</option>
          </select>
        </div>
      </div>
      <label>
        <span>Caption {block.text ? '' : '(optional)'}</span>
        <input
          value={block.text}
          placeholder="Shown beneath the image"
          onChange={(e) => onPatch({ text: e.target.value })}
        />
      </label>
      <label>
        <span>Alt text — described for screen readers</span>
        <input
          value={block.alt ?? ''}
          placeholder="e.g. Chat panel on the left, live design preview on the right"
          onChange={(e) => onPatch({ alt: e.target.value })}
        />
      </label>
      {asset && !block.alt && (
        <p className="warn">
          This image has no alt text, so it is invisible to anyone using a screen reader.
        </p>
      )}
    </div>
  );
}

/**
 * Import a narration recording for one screen and play it back to check it.
 *
 * The hash of the script is stored alongside the audio so that editing the
 * wording afterwards is reported rather than silently shipping a voice-over
 * that says something else.
 */
function VoiceOverImport({
  screen,
  assets,
  onAddAsset,
  onChange,
}: {
  screen: Screen;
  assets: Asset[];
  onAddAsset: (name: string, mime: string, data: string) => string;
  onChange: (patch: Partial<Screen>) => void;
}) {
  const [busy, setBusy] = useState(false);
  const asset = assets.find((a) => a.id === screen.audioAssetId);
  const stale = audioIsStale(screen);

  /**
   * Read the recording's real duration in the browser.
   *
   * The captions are timed against it, so a guess would put every cue wrong.
   * Resolves to 0 if the file cannot be decoded, which leaves the captions
   * empty rather than fabricating timings for audio nobody can play.
   */
  const durationOf = (mime: string, data: string): Promise<number> =>
    new Promise((resolve) => {
      const probe = new Audio(`data:${mime};base64,${data}`);
      const done = (value: number) => resolve(Number.isFinite(value) && value > 0 ? value : 0);
      probe.onloadedmetadata = () => done(probe.duration);
      probe.onerror = () => done(0);
      window.setTimeout(() => done(probe.duration), 4000);
    });

  const importAudio = async () => {
    setBusy(true);
    try {
      const picked = await window.api.pickAudio();
      if (picked) {
        const id = onAddAsset(picked.name, picked.mime, picked.data);
        const seconds = await durationOf(picked.mime, picked.data);
        onChange({
          audioAssetId: id,
          audioScriptHash: hashScript(screen.narration),
          // Timed from the script the moment the audio arrives, so captions are
          // the default rather than a step someone has to remember.
          captions: seconds > 0 ? buildCaptions(screen.narration, seconds, screen.id) : [],
        });
      }
    } catch {
      /* dismissed or unreadable; leave the screen unchanged */
    } finally {
      setBusy(false);
    }
  };

  const regenerate = async () => {
    if (!asset) return;
    setBusy(true);
    const seconds = await durationOf(asset.mime, asset.data);
    if (seconds > 0) {
      onChange({ captions: buildCaptions(screen.narration, seconds, screen.id) });
    }
    setBusy(false);
  };

  return (
    <div className="vo-status">
      <div className="vo-row">
        <button className="mini" onClick={importAudio} disabled={busy}>
          {busy ? 'Opening…' : asset ? 'Replace voice-over…' : 'Import voice-over…'}
        </button>
        {asset && (
          <>
            <button
              className="mini danger"
              onClick={() => onChange({ audioAssetId: '', audioScriptHash: '' })}
            >
              Remove
            </button>
            <span className="vo-name" title={asset.name}>
              {asset.name} · {Math.round((asset.data.length * 0.75) / 1024)} KB
            </span>
          </>
        )}
      </div>

      {asset && (
        <audio
          className="vo-preview"
          controls
          preload="metadata"
          src={`data:${asset.mime};base64,${asset.data}`}
        />
      )}

      {!asset && (
        <p className="hint">
          No voice-over on this screen, so the script above stays out of the course entirely.
          Import an MP3, WAV, M4A, AAC or OGG and it becomes that audio's transcript. MP3 keeps
          the package small enough to upload to an LMS.
        </p>
      )}
      {asset && stale && (
        <p className="warn">
          The script has been edited since this recording was imported, so the audio still says the
          old wording. Re-record it, or re-import to clear this warning.
        </p>
      )}
      {asset && !stale && (
        <p className="hint ok">Voice-over attached and matching the current script.</p>
      )}

      {asset && (
        <div className="cc-editor">
          <div className="cc-head">
            <strong>Captions</strong>
            <span className="hint">
              {screen.captions.length > 0
                ? `${screen.captions.length} cues, timed from the script`
                : 'None yet'}
            </span>
            <button className="mini" onClick={regenerate} disabled={busy}>
              {screen.captions.length > 0 ? 'Re-time from script' : 'Generate captions'}
            </button>
          </div>

          {screen.captions.length > 0 && (
            <>
              <p className="hint">
                Timings are estimated from how long each line is. Play the audio above and nudge
                any that drift.
              </p>
              <ol className="cc-list">
                {screen.captions.map((cue, i) => (
                  <li key={cue.id}>
                    <input
                      className="cc-time"
                      type="number"
                      step="0.1"
                      min="0"
                      value={cue.start}
                      aria-label={`Cue ${i + 1} start, seconds`}
                      onChange={(e) =>
                        onChange({
                          captions: screen.captions.map((c) =>
                            c.id === cue.id ? { ...c, start: Number(e.target.value) } : c,
                          ),
                        })
                      }
                    />
                    <input
                      className="cc-time"
                      type="number"
                      step="0.1"
                      min="0"
                      value={cue.end}
                      aria-label={`Cue ${i + 1} end, seconds`}
                      onChange={(e) =>
                        onChange({
                          captions: screen.captions.map((c) =>
                            c.id === cue.id ? { ...c, end: Number(e.target.value) } : c,
                          ),
                        })
                      }
                    />
                    <input
                      value={cue.text}
                      aria-label={`Cue ${i + 1} text`}
                      onChange={(e) =>
                        onChange({
                          captions: screen.captions.map((c) =>
                            c.id === cue.id ? { ...c, text: e.target.value } : c,
                          ),
                        })
                      }
                    />
                    <button
                      className="mini danger"
                      aria-label={`Delete cue ${i + 1}`}
                      onClick={() =>
                        onChange({ captions: screen.captions.filter((c) => c.id !== cue.id) })
                      }
                    >
                      ✕
                    </button>
                  </li>
                ))}
              </ol>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Editor for one button block: its label, and what clicking it does.
 *
 * A button with no destination is the storyboard's placeholder, not a defect —
 * decks routinely draw a button before anyone has decided where it goes — so
 * "Nothing (decorative)" is a first-class choice rather than an unset state,
 * and the player draws that case as a dashed outline instead of a live control.
 */
function ButtonBlockEditor({
  block,
  screen,
  screens,
  onPatch,
  onSplit,
}: {
  block: TextBlock;
  screen: Screen;
  screens: Screen[];
  onPatch: (patch: Partial<TextBlock>) => void;
  onSplit: () => void;
}) {
  const action = block.action ?? defaultButtonAction();
  const setAction = (patch: Partial<ButtonAction>) =>
    onPatch({ action: { ...action, ...patch } });

  const multi = block.text.includes('|');
  const badUrl = action.kind === 'url' && action.target.trim() !== '' && !isSafeUrl(action.target);
  // Jumping to a branch outcome bypasses the decision that is supposed to lead
  // there, and jumping to an unpublished screen lands the learner nowhere.
  const targets = screens.filter(
    (s) => s.id !== screen.id && s.published && s.kind !== 'branchOutcome',
  );

  return (
    <div className="button-block">
      <input
        value={block.text}
        placeholder="Button label"
        onChange={(e) => onPatch({ text: e.target.value })}
      />

      <div className="button-action">
        <select
          value={action.kind}
          onChange={(e) => {
            const kind = e.target.value as ButtonActionKind;
            // Clearing the target on a kind change stops a stale screen id
            // riding along behind a URL action, and vice versa.
            setAction({ kind, target: '' });
          }}
        >
          {(Object.keys(BUTTON_ACTION_LABELS) as ButtonActionKind[]).map((k) => (
            <option key={k} value={k}>
              {BUTTON_ACTION_LABELS[k]}
            </option>
          ))}
        </select>

        {action.kind === 'goto' && (
          <select value={action.target} onChange={(e) => setAction({ target: e.target.value })}>
            <option value="">Choose a screen…</option>
            {targets.map((s) => (
              <option key={s.id} value={s.id}>
                {s.number ? `${s.number}. ` : ''}
                {s.title || 'Untitled'}
              </option>
            ))}
          </select>
        )}

        {action.kind === 'url' && (
          <input
            value={action.target}
            placeholder="https://example.com"
            onChange={(e) => setAction({ target: e.target.value })}
          />
        )}
      </div>

      {action.kind === 'url' && (
        <label className="check">
          <input
            type="checkbox"
            checked={action.newTab}
            onChange={(e) => setAction({ newTab: e.target.checked })}
          />
          <span>Open in a new tab</span>
        </label>
      )}

      {action.kind === 'url' && !action.newTab && (
        <p className="warn">
          Opening in the same tab replaces the course. Inside an LMS that ends the SCORM session,
          so the learner’s progress and score for this attempt are lost.
        </p>
      )}
      {badUrl && (
        <p className="warn">
          Only http://, https:// and mailto: links are allowed. This one will be ignored and the
          button will do nothing.
        </p>
      )}
      {action.kind === 'goto' && !action.target && (
        <p className="warn">No destination chosen yet, so this button will do nothing.</p>
      )}
      {multi && (
        <p className="hint">
          This block holds more than one label, so it renders as a single button.{' '}
          <button className="mini" onClick={onSplit}>
            Split into separate buttons
          </button>
        </p>
      )}
    </div>
  );
}

export function ScreenEditor({ screen, screens, assets, onAddAsset, onChange }: Props) {
  const [showNotes, setShowNotes] = useState(false);
  const [showNarration, setShowNarration] = useState(false);

  const setBlocks = (blocks: TextBlock[]) => onChange({ blocks });
  const setQuestions = (questions: Question[]) => onChange({ questions });
  const setTabs = (tabs: TabItem[]) => onChange({ tabs });
  const setFields = (fields: ReflectionField[]) => onChange({ fields });
  const setBranch = (branchOptions: BranchOption[]) => onChange({ branchOptions });

  return (
    <div className="screen-editor">
      <Section title="Screen">
        <div className="grid2">
          <label>
            <span>Title</span>
            <input value={screen.title} onChange={(e) => onChange({ title: e.target.value })} />
          </label>
          <label>
            <span>Number</span>
            <input value={screen.number} onChange={(e) => onChange({ number: e.target.value })} />
          </label>
        </div>
        <div className="grid2">
          <label>
            <span>Screen type</span>
            <select
              value={screen.kind}
              onChange={(e) => onChange({ kind: e.target.value as ScreenKind })}
            >
              {Object.entries(SCREEN_KIND_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Badge text</span>
            <input value={screen.badge} onChange={(e) => onChange({ badge: e.target.value })} />
          </label>
        </div>
        <label>
          <span>Heading (optional)</span>
          <input value={screen.heading} onChange={(e) => onChange({ heading: e.target.value })} />
        </label>
        <div className="toggles">
          <label className="check">
            <input
              type="checkbox"
              checked={screen.dark}
              onChange={(e) => onChange({ dark: e.target.checked })}
            />
            <span>Dark full-bleed</span>
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={screen.gateContinue}
              onChange={(e) => onChange({ gateContinue: e.target.checked })}
            />
            <span>Lock Continue until complete</span>
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={screen.published}
              onChange={(e) => onChange({ published: e.target.checked })}
            />
            <span>Include in course</span>
          </label>
        </div>
      </Section>

      <Section
        title="On-screen content"
        action={
          <button
            className="mini"
            onClick={() =>
              setBlocks([...screen.blocks, { id: uid('b'), kind: 'paragraph', text: '' }])
            }
          >
            + Block
          </button>
        }
        secondaryAction={
          <button
            className="mini"
            onClick={() =>
              setBlocks([
                ...screen.blocks,
                { id: uid('b'), kind: 'image', text: '', assetId: '', alt: '', size: 'full' },
              ])
            }
          >
            + Image
          </button>
        }
      >
        {screen.blocks.length === 0 && <p className="hint">No content blocks yet.</p>}
        {screen.blocks.map((block, index) => (
          <div className="row block-row" key={block.id}>
            <select
              value={block.kind}
              onChange={(e) =>
                setBlocks(
                  screen.blocks.map((b) =>
                    b.id === block.id ? { ...b, kind: e.target.value as BlockKind } : b,
                  ),
                )
              }
            >
              {BLOCK_KINDS.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
            {block.kind === 'image' ? (
              <ImageBlockEditor
                block={block}
                assets={assets}
                onAddAsset={onAddAsset}
                onPatch={(patch) =>
                  setBlocks(screen.blocks.map((b) => (b.id === block.id ? { ...b, ...patch } : b)))
                }
              />
            ) : block.kind === 'button' ? (
              <ButtonBlockEditor
                block={block}
                screen={screen}
                screens={screens}
                onPatch={(patch) =>
                  setBlocks(screen.blocks.map((b) => (b.id === block.id ? { ...b, ...patch } : b)))
                }
                onSplit={() => {
                  // "[Button: Begin] [Skip]" imports as one block with both
                  // labels. Each needs its own destination, so splitting is the
                  // only way to wire them — and the parser cannot do it up front
                  // because an unwired pair is a legitimate placeholder.
                  const labels = block.text
                    .split('|')
                    .map((l) => l.trim())
                    .filter(Boolean);
                  if (labels.length < 2) return;
                  const made = labels.map((label) => ({
                    id: uid('b'),
                    kind: 'button' as BlockKind,
                    text: label,
                    action: defaultButtonAction(),
                  }));
                  const next = [...screen.blocks];
                  next.splice(next.findIndex((b) => b.id === block.id), 1, ...made);
                  setBlocks(next);
                }}
              />
            ) : (
              <textarea
                rows={block.kind === 'paragraph' ? 3 : 1}
                value={block.text}
                onChange={(e) =>
                  setBlocks(
                    screen.blocks.map((b) => (b.id === block.id ? { ...b, text: e.target.value } : b)),
                  )
                }
              />
            )}
            <div className="stackbtns">
              <button
                className="mini"
                disabled={index === 0}
                onClick={() => {
                  const next = [...screen.blocks];
                  [next[index - 1], next[index]] = [next[index], next[index - 1]];
                  setBlocks(next);
                }}
              >
                ↑
              </button>
              <button
                className="mini"
                disabled={index === screen.blocks.length - 1}
                onClick={() => {
                  const next = [...screen.blocks];
                  [next[index + 1], next[index]] = [next[index], next[index + 1]];
                  setBlocks(next);
                }}
              >
                ↓
              </button>
              <button
                className="mini danger"
                onClick={() => setBlocks(screen.blocks.filter((b) => b.id !== block.id))}
              >
                ✕
              </button>
            </div>
          </div>
        ))}
      </Section>

      <Section
        title="Questions"
        action={
          <button
            className="mini"
            onClick={() =>
              setQuestions([
                ...screen.questions,
                {
                  id: uid('q'),
                  prompt: 'New question',
                  choices: [
                    { id: uid('c'), text: 'Option A', correct: true },
                    { id: uid('c'), text: 'Option B', correct: false },
                  ],
                  graded: false,
                  feedbackCorrect: '',
                  feedbackIncorrect: '',
                  attempts: 2,
                  weight: 1,
                },
              ])
            }
          >
            + Question
          </button>
        }
      >
        {screen.questions.length === 0 && <p className="hint">No questions on this screen.</p>}
        {screen.questions.map((question) => {
          const patch = (p: Partial<Question>) =>
            setQuestions(screen.questions.map((q) => (q.id === question.id ? { ...q, ...p } : q)));
          const patchChoices = (choices: Choice[]) => patch({ choices });
          return (
            <div className="card" key={question.id}>
              <label>
                <span>Prompt</span>
                <textarea
                  rows={2}
                  value={question.prompt}
                  onChange={(e) => patch({ prompt: e.target.value })}
                />
              </label>

              <div className="choices">
                {question.choices.map((choice) => (
                  <div className="row choice-row" key={choice.id}>
                    <label className="radio" title="Mark as the correct answer">
                      <input
                        type="radio"
                        name={`correct-${question.id}`}
                        checked={choice.correct}
                        onChange={() =>
                          patchChoices(
                            question.choices.map((c) => ({ ...c, correct: c.id === choice.id })),
                          )
                        }
                      />
                    </label>
                    <input
                      value={choice.text}
                      onChange={(e) =>
                        patchChoices(
                          question.choices.map((c) =>
                            c.id === choice.id ? { ...c, text: e.target.value } : c,
                          ),
                        )
                      }
                    />
                    <button
                      className="mini danger"
                      onClick={() =>
                        patchChoices(question.choices.filter((c) => c.id !== choice.id))
                      }
                    >
                      ✕
                    </button>
                    <ChoiceDetails
                      choice={choice}
                      onChange={(p) =>
                        patchChoices(
                          question.choices.map((c) => (c.id === choice.id ? { ...c, ...p } : c)),
                        )
                      }
                    />
                  </div>
                ))}
                <button
                  className="mini"
                  onClick={() =>
                    patchChoices([
                      ...question.choices,
                      { id: uid('c'), text: 'New option', correct: false },
                    ])
                  }
                >
                  + Option
                </button>
                {question.choices.length < 2 ? (
                  <p className="warn">
                    The storyboard gave this question a prompt but no answer options. Add at least
                    two — until then it is skipped: it will not gate the screen or count towards
                    the score.
                  </p>
                ) : (
                  !question.choices.some((c) => c.correct) && (
                    <p className="warn">
                      No correct answer marked — the storyboard did not indicate one. Pick the radio
                      button beside the key.
                    </p>
                  )
                )}
              </div>

              <div className="grid2">
                <label>
                  <span>Feedback — correct</span>
                  <textarea
                    rows={2}
                    value={question.feedbackCorrect}
                    onChange={(e) => patch({ feedbackCorrect: e.target.value })}
                  />
                </label>
                <label>
                  <span>Feedback — incorrect</span>
                  <textarea
                    rows={2}
                    value={question.feedbackIncorrect}
                    onChange={(e) => patch({ feedbackIncorrect: e.target.value })}
                  />
                </label>
              </div>

              <div className="sim-box">
                <label className="check">
                  <input
                    type="checkbox"
                    checked={!!question.retry}
                    onChange={(e) => patch({ retry: e.target.checked || undefined })}
                  />
                  <span>
                    Simulation mode — learners keep choosing until they find the right action;
                    only their first attempt is scored
                  </span>
                </label>
                <div className="grid2">
                  <label>
                    <span>Heading when right (default “Correct”)</span>
                    <input
                      value={question.labelCorrect ?? ''}
                      placeholder="Correct"
                      onChange={(e) => patch({ labelCorrect: e.target.value || undefined })}
                    />
                  </label>
                  <label>
                    <span>Heading when wrong (default “Not quite”)</span>
                    <input
                      value={question.labelIncorrect ?? ''}
                      placeholder="Not quite"
                      onChange={(e) => patch({ labelIncorrect: e.target.value || undefined })}
                    />
                  </label>
                </div>
              </div>

              <div className="grid3">
                <label className="check">
                  <input
                    type="checkbox"
                    checked={question.graded}
                    onChange={(e) => patch({ graded: e.target.checked })}
                  />
                  <span>Graded (scored to LMS)</span>
                </label>
                <label>
                  <span>Attempts (0 = unlimited){question.retry ? ' — off in simulation mode' : ''}</span>
                  <input
                    type="number"
                    min={0}
                    disabled={!!question.retry}
                    value={question.attempts}
                    onChange={(e) => patch({ attempts: Number(e.target.value) })}
                  />
                </label>
                <label>
                  <span>Weight</span>
                  <input
                    type="number"
                    min={1}
                    value={question.weight}
                    onChange={(e) => patch({ weight: Number(e.target.value) })}
                  />
                </label>
              </div>

              <button
                className="mini danger"
                onClick={() => setQuestions(screen.questions.filter((q) => q.id !== question.id))}
              >
                Delete question
              </button>
            </div>
          );
        })}
      </Section>

      {/* Always offered. These used to appear only when the screen was already
          that type, so there was no way to add a click-reveal or a branch to an
          ordinary content screen without changing its type first. */}
      {(
        <Section
          title="Explore tabs (click to reveal)"
          action={
            <button
              className="mini"
              onClick={() => setTabs([...screen.tabs, { id: uid('tab'), label: 'New tab', body: '' }])}
            >
              + Tab
            </button>
          }
        >
          {screen.tabs.map((tab) => (
            <div className="card" key={tab.id}>
              <label>
                <span>Label</span>
                <input
                  value={tab.label}
                  onChange={(e) =>
                    setTabs(screen.tabs.map((t) => (t.id === tab.id ? { ...t, label: e.target.value } : t)))
                  }
                />
              </label>
              <label>
                <span>Body</span>
                <textarea
                  rows={3}
                  value={tab.body}
                  onChange={(e) =>
                    setTabs(screen.tabs.map((t) => (t.id === tab.id ? { ...t, body: e.target.value } : t)))
                  }
                />
              </label>
              <button className="mini danger" onClick={() => setTabs(screen.tabs.filter((t) => t.id !== tab.id))}>
                Delete tab
              </button>
            </div>
          ))}
        </Section>
      )}

      {(
        <Section
          title="Branching paths"
          action={
            <button
              className="mini"
              onClick={() =>
                setBranch([
                  ...screen.branchOptions,
                  { id: uid('opt'), label: `Path ${String.fromCharCode(65 + screen.branchOptions.length)}`, text: '', targetScreenId: '' },
                ])
              }
            >
              + Path
            </button>
          }
        >
          {screen.branchOptions.map((option) => (
            <div className="card" key={option.id}>
              <div className="grid2">
                <label>
                  <span>Label</span>
                  <input
                    value={option.label}
                    onChange={(e) =>
                      setBranch(
                        screen.branchOptions.map((o) =>
                          o.id === option.id ? { ...o, label: e.target.value } : o,
                        ),
                      )
                    }
                  />
                </label>
                <label>
                  <span>Leads to</span>
                  <select
                    value={option.targetScreenId}
                    onChange={(e) =>
                      setBranch(
                        screen.branchOptions.map((o) =>
                          o.id === option.id ? { ...o, targetScreenId: e.target.value } : o,
                        ),
                      )
                    }
                  >
                    <option value="">Next screen</option>
                    {screens
                      .filter((s) => s.id !== screen.id)
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.number} · {s.title}
                        </option>
                      ))}
                  </select>
                </label>
              </div>
              <label>
                <span>Choice text</span>
                <textarea
                  rows={2}
                  value={option.text}
                  onChange={(e) =>
                    setBranch(
                      screen.branchOptions.map((o) =>
                        o.id === option.id ? { ...o, text: e.target.value } : o,
                      ),
                    )
                  }
                />
              </label>
              <button
                className="mini danger"
                onClick={() => setBranch(screen.branchOptions.filter((o) => o.id !== option.id))}
              >
                Delete path
              </button>
            </div>
          ))}
        </Section>
      )}

      {(
        <Section
          title="Reflection fields (free text)"
          action={
            <button
              className="mini"
              onClick={() =>
                setFields([...screen.fields, { id: uid('f'), prompt: '', placeholder: 'Type your answer…' }])
              }
            >
              + Field
            </button>
          }
        >
          {screen.fields.map((field) => (
            <div className="row" key={field.id}>
              <input
                value={field.prompt}
                placeholder="Prompt"
                onChange={(e) =>
                  setFields(
                    screen.fields.map((f) => (f.id === field.id ? { ...f, prompt: e.target.value } : f)),
                  )
                }
              />
              <button
                className="mini danger"
                onClick={() => setFields(screen.fields.filter((f) => f.id !== field.id))}
              >
                ✕
              </button>
            </div>
          ))}
        </Section>
      )}

      {/* Collapsed by default and titled for what it is. Sitting open directly
          beneath the on-screen text, a script panel reads as more body copy —
          which is how voice-over wording ends up being edited as if learners
          would see it. */}
      <Section
        title="Voice-over script (not shown on screen)"
        action={
          <button className="mini" onClick={() => setShowNarration((v) => !v)}>
            {showNarration ? 'Hide' : 'Show'}
          </button>
        }
      >
        {showNarration ? (
          <>
            <textarea
              rows={5}
              value={screen.narration}
              placeholder="What the voice-over says. Learners hear this; they never read it, unless you attach audio — then it becomes that audio's transcript."
              onChange={(e) => onChange({ narration: e.target.value })}
            />
            <VoiceOverImport
              screen={screen}
              assets={assets}
              onAddAsset={onAddAsset}
              onChange={onChange}
            />
          </>
        ) : (
          <p className="hint">
            {screen.narration
              ? `${screen.narration.trim().split(/\s+/).length} words of voice-over script${
                  screen.audioAssetId ? ' · audio attached' : ' · no audio yet'
                }.`
              : 'No voice-over script on this screen.'}
          </p>
        )}
      </Section>

      <Section
        title="Design notes (from the storyboard)"
        action={
          <button className="mini" onClick={() => setShowNotes((v) => !v)}>
            {showNotes ? 'Hide' : 'Show'}
          </button>
        }
      >
        {showNotes ? (
          <textarea
            rows={8}
            className="notes"
            value={screen.designNotes}
            onChange={(e) => onChange({ designNotes: e.target.value })}
          />
        ) : (
          <p className="hint">
            {screen.designNotes ? `${screen.designNotes.length} characters — never shown to learners.` : 'None.'}
          </p>
        )}
      </Section>
    </div>
  );
}


/**
 * Per-option detail: the feedback the learner reads after picking it, the
 * consequence timeline (simulation), and the rule it rests on. Collapsed by
 * default so a plain quiz editor stays as compact as before.
 */
function ChoiceDetails({
  choice,
  onChange,
}: {
  choice: Choice;
  onChange: (patch: Partial<Choice>) => void;
}) {
  const consequences = choice.consequences ?? [];
  const setCons = (next: Consequence[]) => onChange({ consequences: next.length ? next : undefined });
  const filled = !!(choice.feedback || consequences.length || choice.rule);
  return (
    <details className="choice-details" open={false}>
      <summary>
        {filled ? 'Feedback & consequences ✓' : 'Add feedback & consequences'}
      </summary>
      <label>
        <span>Feedback for this option</span>
        <textarea
          rows={2}
          value={choice.feedback ?? ''}
          onChange={(e) => onChange({ feedback: e.target.value || undefined })}
        />
      </label>
      <span className="sub-label">Consequence timeline</span>
      {consequences.map((c, i) => (
        <div className="row cons-row" key={i}>
          <input
            className="cons-when"
            value={c.when}
            placeholder="T+1 day"
            aria-label="When"
            onChange={(e) =>
              setCons(consequences.map((x, k) => (k === i ? { ...x, when: e.target.value } : x)))
            }
          />
          <input
            value={c.text}
            placeholder="What happens"
            aria-label="What happens"
            onChange={(e) =>
              setCons(consequences.map((x, k) => (k === i ? { ...x, text: e.target.value } : x)))
            }
          />
          <button
            className="mini danger"
            aria-label="Remove this step"
            onClick={() => setCons(consequences.filter((_, k) => k !== i))}
          >
            ✕
          </button>
        </div>
      ))}
      <button
        className="mini"
        onClick={() =>
          setCons([
            ...consequences,
            { when: ['T+01 min', 'T+1 day', 'T+1 week'][consequences.length] ?? '', text: '' },
          ])
        }
      >
        + Step
      </button>
      <label>
        <span>Rule / source</span>
        <input
          value={choice.rule ?? ''}
          placeholder="e.g. SOP §3 — release strategy"
          onChange={(e) => onChange({ rule: e.target.value || undefined })}
        />
      </label>
    </details>
  );
}
