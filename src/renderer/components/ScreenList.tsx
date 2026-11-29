import type { Screen } from '../../shared/types.ts';
import { SCREEN_KIND_LABELS } from '../../shared/types.ts';

interface Props {
  screens: Screen[];
  selectedId: string;
  onSelect: (id: string) => void;
  onAdd: () => void;
  onDelete: (id: string) => void;
  onMove: (id: string, delta: number) => void;
  onOpenSettings: () => void;
  settingsActive: boolean;
}

/** Compact markers so the author can see at a glance what a screen contains. */
function marks(screen: Screen): string[] {
  const out: string[] = [];
  if (screen.questions.length) {
    const graded = screen.questions.some((q) => q.graded);
    out.push(`${screen.questions.length}Q${graded ? '*' : ''}`);
  }
  if (screen.tabs.length) out.push(`${screen.tabs.length} tabs`);
  if (screen.branchOptions.length) out.push(`${screen.branchOptions.length} paths`);
  if (screen.fields.length) out.push(`${screen.fields.length} fields`);
  return out;
}

export function ScreenList({
  screens,
  selectedId,
  onSelect,
  onAdd,
  onDelete,
  onMove,
  onOpenSettings,
  settingsActive,
}: Props) {
  return (
    <aside className="screenlist">
      <button
        className={`settings-row ${settingsActive ? 'active' : ''}`}
        onClick={onOpenSettings}
      >
        Course settings &amp; theme
      </button>

      <div className="list-head">
        <span>{screens.length} screens</span>
        <button className="mini" onClick={onAdd} title="Add a screen after the selected one">
          + Add
        </button>
      </div>

      <ol className="screens">
        {screens.map((screen, index) => {
          const active = screen.id === selectedId && !settingsActive;
          return (
            <li key={screen.id} className={active ? 'active' : ''}>
              <button className="screen-btn" onClick={() => onSelect(screen.id)}>
                <span className="num">{screen.number || index + 1}</span>
                <span className="body">
                  <span className="name">{screen.title || 'Untitled'}</span>
                  <span className="meta">
                    {SCREEN_KIND_LABELS[screen.kind]}
                    {!screen.published && ' · hidden'}
                  </span>
                  {marks(screen).length > 0 && (
                    <span className="marks">
                      {marks(screen).map((m) => (
                        <span className="mark" key={m}>
                          {m}
                        </span>
                      ))}
                    </span>
                  )}
                </span>
              </button>
              {active && (
                <div className="row-actions">
                  <button className="mini" onClick={() => onMove(screen.id, -1)} title="Move up">
                    ↑
                  </button>
                  <button className="mini" onClick={() => onMove(screen.id, 1)} title="Move down">
                    ↓
                  </button>
                  <button
                    className="mini danger"
                    onClick={() => onDelete(screen.id)}
                    title="Delete screen"
                  >
                    Delete
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </aside>
  );
}
