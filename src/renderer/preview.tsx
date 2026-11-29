/**
 * Component preview harness.
 *
 * Renders editor panels against a fixture project in a plain browser, with no
 * Electron and no `window.api`. Panels are pure functions of a CourseProject, so
 * they can be looked at directly — which beats discovering a broken layout only
 * after building, packaging and launching the desktop app.
 *
 * Not shipped: Vite builds `index.html` only, so `preview.html` and this module
 * never reach dist/. The fixture is fetched at runtime rather than imported, so
 * a missing scratch file degrades to a message on screen instead of breaking
 * the typecheck or the production build.
 *
 *   npm run preview:fixture   # regenerate scratch/preview-project.json
 *   npx vite --port 5274      # then open /preview.html
 */

import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { CourseProject, ScreenKind } from '../shared/types.ts';
import { normalizeProject } from '../shared/types.ts';
import { ReviewPanel } from './components/ReviewPanel.tsx';
import './styles.css';

const FIXTURE = '/scratch/preview-project.json';

function Harness() {
  const [project, setProject] = useState<CourseProject | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch(FIXTURE)
      .then((r) => {
        if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
        return r.json();
      })
      .then((raw) => setProject(normalizeProject(raw)))
      .catch((e: Error) => setError(e.message));
  }, []);

  if (error) {
    return (
      <div style={{ padding: 40, fontFamily: 'system-ui', lineHeight: 1.6 }}>
        <h1>No fixture</h1>
        <p>
          Could not load <code>{FIXTURE}</code> — {error}
        </p>
        <p>
          Run <code>npm run preview:fixture</code> first.
        </p>
      </div>
    );
  }
  if (!project) return <div style={{ padding: 40, fontFamily: 'system-ui' }}>Loading…</div>;

  const settle = (id: string, kind?: ScreenKind) =>
    setProject((p) =>
      p
        ? {
            ...p,
            screens: p.screens.map((s) =>
              s.id === id
                ? {
                    ...s,
                    kind: kind ?? s.kind,
                    inference: s.inference ? { ...s.inference, reviewed: true } : s.inference,
                  }
                : s,
            ),
          }
        : p,
    );

  return (
    <div className="review-pane" style={{ height: '100vh' }}>
      <ReviewPanel
        project={project}
        onReclassify={(id, kind) => settle(id, kind)}
        onAccept={(id) => settle(id)}
        onAcceptAll={() =>
          setProject((p) =>
            p
              ? {
                  ...p,
                  screens: p.screens.map((s) =>
                    s.inference ? { ...s, inference: { ...s.inference, reviewed: true } } : s,
                  ),
                }
              : p,
          )
        }
        onOpenScreen={(id) => console.log('open', id)}
        onDone={() => console.log('done')}
      />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Harness />);
