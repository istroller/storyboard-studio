import { useMemo, useRef, useState } from 'react';
import {
  buildGeminiPrompt,
  DEFAULT_PROMPT_OPTIONS,
  GeminiImportError,
  parseGeminiStoryboard,
  type PromptOptions,
} from '../../core/parser/gemini.ts';
import type { CourseProject } from '../../shared/types.ts';
import sampleAnswer from '../samples/nova-gemini-answer.json';

const NOTEBOOK_URL = 'https://notebooklm.google.com/';

/**
 * The Gemini Notebook step.
 *
 * 1. Fill in the course brief → copy a prompt into a Gemini Notebook that holds
 *    the source documents.
 * 2. Paste Gemini's answer back → a course of simulation screens.
 *
 * There is no API between the two, by design: the site stays free, keyless and
 * entirely in the browser, and the sources never leave the author's notebook.
 */
export function GeminiPanel({
  onBuilt,
  onClose,
}: {
  onBuilt: (project: CourseProject, warnings: string[]) => void;
  onClose: () => void;
}) {
  const [opts, setOpts] = useState<PromptOptions>({ ...DEFAULT_PROMPT_OPTIONS });
  const [answer, setAnswer] = useState('');
  const [copied, setCopied] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const prompt = useMemo(() => buildGeminiPrompt(opts), [opts]);
  const set = (p: Partial<PromptOptions>) => {
    setOpts((o) => ({ ...o, ...p }));
    setCopied(false);
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(prompt);
    } catch {
      // Clipboard blocked (permissions, older browser): select the text instead.
      promptRef.current?.select();
      document.execCommand?.('copy');
    }
    setCopied(true);
  };

  const build = () => {
    try {
      const { project, warnings } = parseGeminiStoryboard(answer);
      setProblems([]);
      onBuilt(project, warnings);
    } catch (err) {
      setProblems(err instanceof GeminiImportError ? err.problems : [(err as Error).message]);
    }
  };

  return (
    <div className="gemini-overlay" role="dialog" aria-modal="true" aria-labelledby="gemini-title">
      <div className="gemini-panel">
        <header className="gemini-head">
          <div>
            <h2 id="gemini-title">Storyboard with Gemini Notebook</h2>
            <p>Gemini drafts the scenarios from your sources. Storyboard Studio turns them into a course.</p>
          </div>
          <button className="btn" onClick={onClose}>Close</button>
        </header>

        <div className="gemini-steps">
          <section className="gemini-step">
            <h3><span className="step-no">1</span>Write the prompt</h3>
            <div className="grid2">
              <label>
                <span>Course title</span>
                <input value={opts.courseTitle} placeholder="e.g. Buyer Desk" onChange={(e) => set({ courseTitle: e.target.value })} />
              </label>
              <label>
                <span>Learners</span>
                <input value={opts.audience} placeholder="e.g. New buyers after go-live" onChange={(e) => set({ audience: e.target.value })} />
              </label>
            </div>
            <label>
              <span>Performance goal — what should people <em>do</em> on the job?</span>
              <input
                value={opts.performanceGoal}
                placeholder="e.g. Create and route a purchase order without breaking release rules"
                onChange={(e) => set({ performanceGoal: e.target.value })}
              />
            </label>
            <div className="grid2">
              <label>
                <span>Number of cases</span>
                <input type="number" min={1} max={10} value={opts.caseCount} onChange={(e) => set({ caseCount: Number(e.target.value) })} />
              </label>
              <label>
                <span>Call the sources</span>
                <input value={opts.sourceName} placeholder="the SOP" onChange={(e) => set({ sourceName: e.target.value })} />
              </label>
            </div>
            <label>
              <span>Anything else (optional)</span>
              <input value={opts.extraNotes} placeholder="e.g. Use Indian rupee amounts; set it in a plant" onChange={(e) => set({ extraNotes: e.target.value })} />
            </label>
            <textarea ref={promptRef} className="prompt-box" readOnly rows={7} value={prompt} aria-label="Prompt for Gemini Notebook" />
            <div className="gemini-actions">
              <button className="btn primary" onClick={copy}>{copied ? 'Copied ✓' : 'Copy prompt'}</button>
              <a className="btn" href={NOTEBOOK_URL} target="_blank" rel="noopener noreferrer">Open Gemini Notebook ↗</a>
            </div>
            <ol className="gemini-howto">
              <li>In Gemini Notebook, open (or create) a notebook and add your SOPs, policies and SME notes as sources.</li>
              <li>Paste the prompt into the notebook’s chat and send it.</li>
              <li>Copy Gemini’s whole answer and paste it in step 2.</li>
            </ol>
          </section>

          <section className="gemini-step">
            <h3><span className="step-no">2</span>Paste Gemini’s answer</h3>
            <textarea
              className="answer-box"
              rows={14}
              value={answer}
              placeholder="Paste the whole answer here — the JSON block, with or without the text around it."
              onChange={(e) => {
                setAnswer(e.target.value);
                setProblems([]);
              }}
              aria-label="Gemini's answer"
            />
            {problems.length > 0 && (
              <div className="gemini-problems" role="alert">
                <strong>This answer can’t become a course yet:</strong>
                <ul>{problems.map((p, i) => <li key={i}>{p}</li>)}</ul>
              </div>
            )}
            <div className="gemini-actions">
              <button className="btn primary" disabled={!answer.trim()} onClick={build}>Build course</button>
              <button
                className="btn"
                onClick={() => {
                  setAnswer('```json\n' + JSON.stringify(sampleAnswer, null, 2) + '\n```');
                  setProblems([]);
                }}
              >
                Paste a sample answer
              </button>
            </div>
            <p className="hint">
              Every case becomes a simulation screen: learners keep choosing until they find the right
              action, see the consequences of each choice, and only their first choice is scored.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
