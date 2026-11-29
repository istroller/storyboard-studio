import { useEffect, useState } from 'react';
import type { CourseProject } from '../../shared/types.ts';
import { buildStandaloneHtml } from '../../core/export/package.ts';

interface Props {
  project: CourseProject;
  startAt: string | null;
}

/**
 * The three widths §18 requires the published course to work at.
 *
 * Widths, not separate renderers: the player's CSS is container-driven, so
 * constraining the stage exercises the same layout rules the learner's browser
 * will apply. A device that needed its own render path would prove nothing
 * about the exported course.
 */
type Device = 'desktop' | 'tablet' | 'mobile';

const DEVICES: Array<{ id: Device; label: string; hint: string }> = [
  { id: 'desktop', label: 'Desktop', hint: 'Full width' },
  { id: 'tablet', label: 'Tablet', hint: '834px' },
  { id: 'mobile', label: 'Mobile', hint: '390px' },
];

/**
 * Live preview: the real generated course in an iframe, opened on the screen
 * being edited. Rebuilt on a debounce so typing stays responsive.
 */
export function Preview({ project, startAt }: Props) {
  const [html, setHtml] = useState('');
  const [device, setDevice] = useState<Device>('desktop');

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        setHtml(buildStandaloneHtml(project, startAt ?? undefined));
      } catch (err) {
        setHtml(`<p style="font:14px system-ui;color:#b00;padding:20px">Preview failed: ${
          (err as Error).message
        }</p>`);
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [project, startAt]);

  return (
    <section className="preview">
      <div className="preview-bar">
        <span className="label">Live preview</span>
        <div className="spacer" />
        {DEVICES.map((d) => (
          <button
            key={d.id}
            className={`mini ${device === d.id ? 'on' : ''}`}
            onClick={() => setDevice(d.id)}
            title={d.hint}
            aria-pressed={device === d.id}
          >
            {d.label}
          </button>
        ))}
      </div>
      <div className={`preview-stage ${device}`}>
        {/* allow-scripts only: the player needs JS but no storage or same-origin
            access, and granting both would defeat the sandbox entirely. */}
        <iframe title="Course preview" srcDoc={html} sandbox="allow-scripts" />
      </div>
    </section>
  );
}
