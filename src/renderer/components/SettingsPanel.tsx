import { useState } from 'react';
import type { CourseProject, CourseSettings, Resource, Theme } from '../../shared/types.ts';
import { totalGradedWeight } from '../../shared/types.ts';

interface Props {
  project: CourseProject;
  onChange: (patch: Partial<CourseProject>) => void;
  onAddAsset: (name: string, mime: string, data: string) => string;
}

let resSeq = 0;
const resId = () => `res-e${(resSeq++).toString(36)}${Date.now().toString(36)}`;

/**
 * Course-level reference documents — handouts, job aids, policies — attached
 * once and reachable from the player's Resources button on every screen,
 * rather than being tied to any one slide the way an image block is.
 */
function ResourcesEditor({
  resources,
  onAddAsset,
  onChange,
}: {
  resources: Resource[];
  onAddAsset: (name: string, mime: string, data: string) => string;
  onChange: (resources: Resource[]) => void;
}) {
  const [busy, setBusy] = useState(false);

  const add = async () => {
    setBusy(true);
    try {
      const picked = await window.api.pickDocuments();
      const added: Resource[] = picked.map((file) => ({
        id: resId(),
        title: '',
        assetId: onAddAsset(file.name, file.mime, file.data),
        fileName: file.name,
      }));
      if (added.length) onChange([...resources, ...added]);
    } catch {
      /* the picker was dismissed or failed; leave the list as it is */
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="group">
      <h3>
        Resources
        <span className="group-action">
          <button className="mini" onClick={add} disabled={busy}>
            {busy ? 'Opening…' : 'Add resource…'}
          </button>
        </span>
      </h3>
      <p className="hint">
        Reference documents a learner can open from the Resources button, on any screen — not
        part of the course flow.
      </p>
      {resources.length === 0 ? (
        <p className="hint">No resources attached yet.</p>
      ) : (
        <ul className="res-list">
          {resources.map((r) => (
            <li key={r.id} className="res-row">
              <span className="res-icon" aria-hidden="true">
                📄
              </span>
              <input
                value={r.title}
                placeholder={r.fileName}
                aria-label={`Title for ${r.fileName}`}
                onChange={(e) =>
                  onChange(resources.map((x) => (x.id === r.id ? { ...x, title: e.target.value } : x)))
                }
              />
              <span className="res-file" title={r.fileName}>
                {r.fileName}
              </span>
              <button
                className="mini danger"
                aria-label={`Remove ${r.fileName}`}
                onClick={() => onChange(resources.filter((x) => x.id !== r.id))}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const COLOR_FIELDS: Array<[keyof Theme, string]> = [
  ['primary', 'Primary'],
  ['secondary', 'Secondary'],
  ['accent', 'Accent (interactive)'],
  ['darkBg', 'Dark background'],
  ['correct', 'Correct'],
  ['incorrect', 'Incorrect'],
];

export function SettingsPanel({ project, onChange, onAddAsset }: Props) {
  const setSettings = (patch: Partial<CourseSettings>) =>
    onChange({ settings: { ...project.settings, ...patch } });
  const setTheme = (patch: Partial<Theme>) => onChange({ theme: { ...project.theme, ...patch } });

  const graded = totalGradedWeight(project);
  const published = project.screens.filter((s) => s.published).length;

  return (
    <div className="screen-editor">
      <section className="group">
        <h3>Course</h3>
        <label>
          <span>Title</span>
          <input
            value={project.settings.title}
            onChange={(e) => setSettings({ title: e.target.value })}
          />
        </label>
        <label>
          <span>Subtitle</span>
          <input
            value={project.settings.subtitle}
            onChange={(e) => setSettings({ subtitle: e.target.value })}
          />
        </label>
        <div className="grid3">
          <label>
            <span>SCORM identifier</span>
            <input
              value={project.settings.identifier}
              onChange={(e) => setSettings({ identifier: e.target.value })}
            />
          </label>
          <label>
            <span>Passing score (%)</span>
            <input
              type="number"
              min={0}
              max={100}
              value={project.settings.passingScore}
              onChange={(e) => setSettings({ passingScore: Number(e.target.value) })}
            />
          </label>
          <label>
            <span>Duration (min)</span>
            <input
              type="number"
              min={1}
              value={project.settings.estimatedMinutes}
              onChange={(e) => setSettings({ estimatedMinutes: Number(e.target.value) })}
            />
          </label>
        </div>
        <div className="toggles">
          <label className="check">
            <input
              type="checkbox"
              checked={project.settings.showTranscript}
              onChange={(e) => setSettings({ showTranscript: e.target.checked })}
            />
            {/* The setting chooses presentation, not presence: a screen with
                voice-over always offers its transcript, because audio with no
                text alternative is an accessibility failure. Screens with no
                voice-over show nothing either way — an unrecorded script is
                production wording, not learner-facing copy. */}
            <span>Open the voice-over transcript by default (instead of collapsed)</span>
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={project.settings.autoplayNarration}
              onChange={(e) => setSettings({ autoplayNarration: e.target.checked })}
            />
            {/* The player has one narration control — a volume toggle, not a
                Play button — so this chooses only which state it opens in;
                the learner can always flip it. */}
            <span>Narration volume starts on (learner can still turn it off)</span>
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={project.settings.showProgressBar}
              onChange={(e) => setSettings({ showProgressBar: e.target.checked })}
            />
            <span>Show progress bar</span>
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={project.settings.allowFreeNavigation}
              onChange={(e) => setSettings({ allowFreeNavigation: e.target.checked })}
            />
            <span>Allow jumping ahead from the menu</span>
          </label>
        </div>
      </section>

      <ResourcesEditor
        resources={project.resources}
        onAddAsset={onAddAsset}
        onChange={(resources) => onChange({ resources })}
      />

      <section className="group">
        <h3>Theme</h3>
        <div className="swatches">
          {COLOR_FIELDS.map(([key, label]) => (
            <label className="swatch" key={key}>
              <input
                type="color"
                value={String(project.theme[key])}
                onChange={(e) => setTheme({ [key]: e.target.value } as Partial<Theme>)}
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
        <div className="grid2">
          <label>
            <span>Heading font</span>
            <input
              value={project.theme.headingFont}
              onChange={(e) => setTheme({ headingFont: e.target.value })}
            />
          </label>
          <label>
            <span>Body font</span>
            <input
              value={project.theme.bodyFont}
              onChange={(e) => setTheme({ bodyFont: e.target.value })}
            />
          </label>
        </div>
      </section>

      <section className="group">
        <h3>Package summary</h3>
        <ul className="summary">
          <li>
            <strong>{published}</strong> screens published (of {project.screens.length})
          </li>
          <li>
            <strong>{graded}</strong> graded question{graded === 1 ? '' : 's'} — score reported to
            the LMS as a percentage
          </li>
          <li>
            Mastery score in the manifest: <strong>{project.settings.passingScore}%</strong>
          </li>
          <li>Imported from: {project.sourceFile || 'n/a'}</li>
        </ul>
        {graded === 0 && (
          <p className="warn">
            No graded questions — the course will report simply as completed, with no score.
          </p>
        )}
      </section>
    </div>
  );
}
