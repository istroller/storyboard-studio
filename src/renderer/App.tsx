import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Asset, CourseProject, Screen, ScreenKind } from '../shared/types.ts';
import { emptyScreen } from '../shared/types.ts';
import { ScreenList } from './components/ScreenList.tsx';
import { ScreenEditor } from './components/ScreenEditor.tsx';
import { SettingsPanel } from './components/SettingsPanel.tsx';
import { Preview } from './components/Preview.tsx';
import { ReviewPanel, reviewCount } from './components/ReviewPanel.tsx';
import { GeminiPanel } from './components/GeminiPanel.tsx';
import { parseGeminiStoryboard } from '../core/parser/gemini.ts';
import sampleAnswer from './samples/nova-gemini-answer.json';
import sampleSop from './samples/nova-sop.json';
import { useProjectHistory } from './useProjectHistory.ts';

type Tab = 'screen' | 'settings' | 'review';

export function App() {
  const { project, update, reset, undo, redo, canUndo, canRedo } = useProjectHistory();
  const [filePath, setFilePath] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string>('');
  const [tab, setTab] = useState<Tab>('screen');
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState('');
  const [toast, setToast] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [geminiOpen, setGeminiOpen] = useState(false);
  const [geminiNotes, setGeminiNotes] = useState<string[]>([]);
  const [recovery, setRecovery] = useState<{
    savedAt: string;
    filePath: string | null;
    project: CourseProject;
  } | null>(null);

  // Menu actions need the latest project without re-registering listeners.
  const ref = useRef({ project, filePath, selectedId });
  ref.current = { project, filePath, selectedId };

  const flash = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(''), 3200);
  }, []);

  const adopt = useCallback(
    (next: CourseProject, path: string | null, offerReview: boolean) => {
      reset(next);
      setFilePath(path);
      setSelectedId(next.screens[0]?.id ?? '');
      setDirty(false);
      // The analysis step is the point of a fresh import, so it opens on it —
      // but only when the importer actually has something to raise. Making an
      // author dismiss a report that says "nothing to see" every time is how a
      // safety net turns into a click-through.
      setTab(offerReview && reviewCount(next) > 0 ? 'review' : 'screen');
    },
    [reset],
  );

  // ------------------------------------------------------------- commands
  const doImport = useCallback(async () => {
    setBusy('Reading storyboard…');
    try {
      const next = await window.api.importPick();
      if (next) {
        adopt(next, null, true);
        flash(`Imported ${next.screens.length} screens from the storyboard.`);
      }
    } catch (err) {
      flash(`Import failed: ${(err as Error).message}`);
    } finally {
      setBusy('');
    }
  }, [adopt, flash]);

  const doOpen = useCallback(async () => {
    try {
      const result = await window.api.openProject();
      if (result) {
        adopt(result.project, result.filePath, false);
        flash('Project opened.');
      }
    } catch (err) {
      flash(`Could not open project: ${(err as Error).message}`);
    }
  }, [adopt, flash]);

  const doSave = useCallback(
    async (forceDialog: boolean): Promise<boolean> => {
      const { project: p, filePath: fp } = ref.current;
      if (!p) return false;
      try {
        const saved = await window.api.saveProject(p, forceDialog ? null : fp);
        if (!saved) return false;
        setFilePath(saved);
        setDirty(false);
        flash(`Saved to ${saved.split('/').pop()}`);
        return true;
      } catch (err) {
        flash(`Save failed: ${(err as Error).message}`);
        return false;
      }
    },
    [flash],
  );

  const doExportScorm = useCallback(
    async (version: '1.2' | '2004') => {
      const { project: p } = ref.current;
      if (!p) return;
      const label = version === '2004' ? 'SCORM 2004' : 'SCORM 1.2';
      setBusy(`Building ${label} package…`);
      try {
        const out = await window.api.exportScorm(p, version);
        if (out) flash(`${label} package written to ${out.split('/').pop()}`);
      } catch (err) {
        flash(`${label} export failed: ${(err as Error).message}`);
      } finally {
        setBusy('');
      }
    },
    [flash],
  );

  const doExportHtml = useCallback(async () => {
    const { project: p } = ref.current;
    if (!p) return;
    setBusy('Writing HTML5 course…');
    try {
      const out = await window.api.exportHtml(p);
      if (out) flash(`HTML5 course written to ${out}`);
    } catch (err) {
      flash(`HTML5 export failed: ${(err as Error).message}`);
    } finally {
      setBusy('');
    }
  }, [flash]);

  const onGeminiBuilt = useCallback(
    (next: CourseProject, warnings: string[]) => {
      if (ref.current.project && !window.confirm('Replace the course you have open with the one built from Gemini?')) return;
      adopt(next, null, false);
      setDirty(true);
      setGeminiOpen(false);
      setGeminiNotes(warnings);
      flash(`Built ${next.screens.length} screens from the Gemini storyboard.`);
    },
    [adopt, flash],
  );

  const doSample = useCallback(() => {
    // The sample is a real Gemini-format answer, run through the same importer,
    // with the source SOP attached as a learner resource.
    const { project: next } = parseGeminiStoryboard(JSON.stringify(sampleAnswer));
    const assetId = 'asset-sample-sop';
    next.assets = [{ id: assetId, name: sampleSop.name, mime: sampleSop.mime, data: sampleSop.data }];
    next.resources = [{ id: 'res-sample-sop', title: 'SOP-P2P-07 (PDF)', assetId, fileName: sampleSop.name }];
    next.settings.subtitle = 'Sample · SAP S/4HANA · NOVA Industries (fictional)';
    adopt(next, null, false);
    setGeminiNotes([]);
    flash('Loaded the sample course. Try Preview, then Export.');
  }, [adopt, flash]);

  const doPreviewBrowser = useCallback(async () => {
    const { project: p, selectedId: sid } = ref.current;
    if (!p) return;
    try {
      await window.api.previewInBrowser(p, sid || null);
    } catch (err) {
      flash(`Preview failed: ${(err as Error).message}`);
    }
  }, [flash]);

  const doSaveAndClose = useCallback(async () => {
    if (await doSave(false)) window.api.closeWindow();
  }, [doSave]);

  // ---------------------------------------------------------- menu wiring
  useEffect(() => {
    const offs = [
      window.api.onMenu('menu:import', doImport),
      window.api.onMenu('menu:open', doOpen),
      window.api.onMenu('menu:save', () => doSave(false)),
      window.api.onMenu('menu:saveAs', () => doSave(true)),
      window.api.onMenu('menu:exportScorm12', () => doExportScorm('1.2')),
      window.api.onMenu('menu:exportScorm2004', () => doExportScorm('2004')),
      window.api.onMenu('menu:exportHtml', doExportHtml),
      window.api.onMenu('menu:undo', undo),
      window.api.onMenu('menu:redo', redo),
      window.api.onMenu('menu:previewBrowser', doPreviewBrowser),
      window.api.onMenu('menu:saveAndClose', doSaveAndClose),
    ];
    return () => offs.forEach((off) => off());
  }, [doImport, doOpen, doSave, doExportScorm, doExportHtml, doPreviewBrowser, doSaveAndClose, undo, redo]);

  // ---------------------------------------------------------------- autosave
  // Debounced so a burst of typing costs one write, not one per keystroke.
  // Only runs while there is unsaved work: with nothing dirty the snapshot on
  // disk is either absent or already superseded by the author's own save.
  useEffect(() => {
    if (!project || !dirty) return;
    const timer = window.setTimeout(() => {
      void window.api.autosave(project, filePath);
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [project, filePath, dirty]);

  // Offer to restore work from a session that ended without saving.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const found = await window.api.getRecovery();
      if (cancelled || !found) return;
      setRecovery(found);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const acceptRecovery = useCallback(() => {
    if (!recovery) return;
    adopt(recovery.project, recovery.filePath, false);
    // Still unsaved: recovering restores the work, it does not commit it to
    // disk. Leaving it dirty keeps the author in control of where it lands.
    setDirty(true);
    setRecovery(null);
    flash('Recovered unsaved work from your last session.');
  }, [recovery, adopt, flash]);

  const discardRecovery = useCallback(() => {
    setRecovery(null);
    void window.api.clearRecovery();
  }, []);

  // Undo/redo keyboard shortcuts. Registered on the window rather than routed
  // through the app menu so they still work while focus is inside the editor's
  // own inputs — where an author is most likely to want them.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z') return;
      const target = e.target as HTMLElement | null;
      // Let the browser's own text undo handle an in-progress edit; taking it
      // over would make undo inside a field jump the whole document instead.
      const editing =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if (editing) return;
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo]);

  // Dismiss the export menu on any click outside it. Registered only while the
  // menu is open so the app is not listening on every document click for the
  // 99% of the time it is closed.
  useEffect(() => {
    if (!exportOpen) return;
    const close = (e: MouseEvent) => {
      if (!(e.target as Element | null)?.closest?.('.export-menu')) setExportOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [exportOpen]);

  // The main process owns the close dialog, so it needs to know when there is
  // unsaved work.
  useEffect(() => {
    window.api.setDirty(dirty);
  }, [dirty]);

  // ------------------------------------------------------------- mutation
  const patchProject = useCallback(
    (patch: Partial<CourseProject>) => {
      // Keyed by which fields changed, so dragging a colour picker or typing a
      // course title collapses into one undo step rather than dozens.
      update((p) => ({ ...p, ...patch }), `project:${Object.keys(patch).sort().join(',')}`);
      setDirty(true);
    },
    [update],
  );

  const patchScreen = useCallback(
    (id: string, patch: Partial<Screen>) => {
      update(
        (p) => ({ ...p, screens: p.screens.map((s) => (s.id === id ? { ...s, ...patch } : s)) }),
        `screen:${id}:${Object.keys(patch).sort().join(',')}`,
      );
      setDirty(true);
    },
    [update],
  );

  // ---------------------------------------------------------------- review
  /**
   * Settle a review item.
   *
   * `kind` given means the author overrode the importer; `kind` omitted means
   * they accepted its reading. Either way the item is marked reviewed so it
   * leaves the list and stays gone — a review list that re-raises settled items
   * can never be finished.
   */
  const settleScreen = useCallback(
    (id: string, kind?: ScreenKind) => {
      update((p) => ({
        ...p,
        ...p,
        screens: p.screens.map((s) => {
          if (s.id !== id) return s;
          const next: Screen = {
            ...s,
            inference: s.inference ? { ...s.inference, reviewed: true } : s.inference,
          };
          if (!kind || kind === s.kind) return next;
          next.kind = kind;
          // The appendix kind is what keeps the designer's style reference out
          // of the published course, so reclassifying into or out of it has to
          // move the publish flag with it or the change silently does nothing.
          if (kind === 'appendix') next.published = false;
          else if (s.kind === 'appendix') next.published = true;
          return next;
        }),
      }));
      setDirty(true);
    },
    [update],
  );

  const acceptAllReview = useCallback(() => {
    update((p) => ({
      ...p,
      screens: p.screens.map((s) =>
        s.inference ? { ...s, inference: { ...s.inference, reviewed: true } } : s,
      ),
    }));
    setDirty(true);
  }, [update]);

  /** Adds an image to the project's asset pool and returns its new id. */
  const addAsset = useCallback((name: string, mime: string, data: string): string => {
    const id = `img-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    update((p) => ({ ...p, assets: [...p.assets, { id, name, mime, data } as Asset] }));
    setDirty(true);
    return id;
  }, [update]);

  const addScreen = useCallback(() => {
    const id = `screen-new-${Date.now().toString(36)}`;
    update((p) => {
      const screen = emptyScreen(id);
      const at = p.screens.findIndex((s) => s.id === ref.current.selectedId);
      const insertAt = at < 0 ? p.screens.length : at + 1;
      const screens = [...p.screens];
      screens.splice(insertAt, 0, screen);
      // Number by position, not by deck size — inserting mid-deck used to
      // label the new screen with the total screen count.
      screen.number = String(insertAt + 1);
      return { ...p, screens };
    });
    setSelectedId(id);
    setDirty(true);
  }, [update]);

  const deleteScreen = useCallback((id: string) => {
    // Selection is resolved outside the updater: React may invoke an updater
    // more than once, and it must stay free of side effects.
    const p = ref.current.project;
    if (!p) return;
    const idx = p.screens.findIndex((s) => s.id === id);
    if (idx < 0) return;
    const screens = p.screens.filter((s) => s.id !== id);
    if (ref.current.selectedId === id) {
      setSelectedId(screens[Math.min(idx, screens.length - 1)]?.id ?? '');
    }
    update((cur) => ({ ...cur, screens }));
    setDirty(true);
  }, [update]);

  const moveScreen = useCallback((id: string, delta: number) => {
    update((p) => {
      const idx = p.screens.findIndex((s) => s.id === id);
      const target = idx + delta;
      if (idx < 0 || target < 0 || target >= p.screens.length) return p;
      const screens = [...p.screens];
      const [moved] = screens.splice(idx, 1);
      screens.splice(target, 0, moved);
      return { ...p, screens };
    });
    setDirty(true);
  }, [update]);

  // ------------------------------------------------------------ drag/drop
  const onDrop = useCallback(
    async (event: React.DragEvent) => {
      event.preventDefault();
      setDragOver(false);
      const file = event.dataTransfer.files[0];
      if (!file) return;
      if (!file.name.toLowerCase().endsWith('.pptx')) {
        flash('Only .pptx storyboards can be imported. Save legacy .ppt files as .pptx first.');
        return;
      }
      setBusy('Reading storyboard…');
      try {
        const next = await window.api.importPath(window.api.pathForFile(file));
        adopt(next, null, true);
        flash(`Imported ${next.screens.length} screens from ${file.name}`);
      } catch (err) {
        flash(`Import failed: ${(err as Error).message}`);
      } finally {
        setBusy('');
      }
    },
    [adopt, flash],
  );

  const selected = useMemo(
    () => project?.screens.find((s) => s.id === selectedId) ?? null,
    [project, selectedId],
  );

  const pendingReview = useMemo(() => (project ? reviewCount(project) : 0), [project]);

  // ---------------------------------------------------------------- views
  const recoveryBar = recovery && (
    <div className="recovery" role="alert">
      <span>
        Unsaved work from {new Date(recovery.savedAt).toLocaleString()} was found
        {recovery.filePath ? ` for ${recovery.filePath.split('/').pop()}` : ''}.
      </span>
      <button className="btn primary" onClick={acceptRecovery}>
        Restore it
      </button>
      <button className="mini" onClick={discardRecovery}>
        Discard
      </button>
    </div>
  );

  if (!project) {
    return (
      <div
        className={`empty ${dragOver ? 'over' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
      >
        {recoveryBar}
        <div className="empty-card">
          <h1>Storyboard Studio</h1>
          <p>
            Storyboard a scenario simulation with Gemini Notebook, or drop an e-learning storyboard{' '}
            <code>.pptx</code> here. Edit it, preview it, and export SCORM for any LMS.
          </p>
          <div className="empty-actions">
            <button className="btn primary" onClick={() => setGeminiOpen(true)}>
              Start with Gemini Notebook…
            </button>
            <button className="btn" onClick={doImport}>
              Import Storyboard…
            </button>
            <button className="btn" onClick={doOpen}>
              Open Project…
            </button>
          </div>
          <p className="empty-sample">
            New here? <button className="linkish" onClick={doSample}>Try the sample course</button>
          </p>
          {busy && <p className="busy">{busy}</p>}
          {toast && <p className="toast-inline">{toast}</p>}
        </div>
        {geminiOpen && <GeminiPanel onBuilt={onGeminiBuilt} onClose={() => setGeminiOpen(false)} />}
      </div>
    );
  }

  return (
    <div
      className="shell"
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={onDrop}
    >
      <header className="toolbar">
        <div className="brand">Storyboard Studio</div>
        <div className="title-block">
          <span className="course-title">{project.settings.title}</span>
          {dirty && <span className="dot" title="Unsaved changes" />}
        </div>
        <div className="undo-group">
          <button className="btn icon" onClick={undo} disabled={!canUndo} title="Undo (⌘Z)">
            ↶
          </button>
          <button className="btn icon" onClick={redo} disabled={!canRedo} title="Redo (⇧⌘Z)">
            ↷
          </button>
        </div>
        <div className="spacer" />
        <button
          className={`btn ${tab === 'review' ? 'primary' : ''}`}
          onClick={() => setTab((t) => (t === 'review' ? 'screen' : 'review'))}
        >
          Analysis
          {pendingReview > 0 && <span className="badge-count">{pendingReview}</span>}
        </button>
        <button className="btn" onClick={() => setGeminiOpen(true)}>
          Gemini
        </button>
        <button className="btn" onClick={doImport}>
          Import
        </button>
        <button className="btn" onClick={() => doSave(false)}>
          Save
        </button>
        <button className="btn" onClick={doPreviewBrowser}>
          Preview
        </button>
        <div className="export-menu">
          <button className="btn primary" onClick={() => setExportOpen((v) => !v)}>
            Export ▾
          </button>
          {exportOpen && (
            <div className="export-pop" role="menu">
              <button
                role="menuitem"
                onClick={() => {
                  setExportOpen(false);
                  doExportHtml();
                }}
              >
                <strong>HTML5</strong>
                <span>A standalone folder that runs from disk</span>
              </button>
              <button
                role="menuitem"
                onClick={() => {
                  setExportOpen(false);
                  doExportScorm('1.2');
                }}
              >
                <strong>SCORM 1.2</strong>
                <span>The version almost every LMS accepts</span>
              </button>
              <button
                role="menuitem"
                onClick={() => {
                  setExportOpen(false);
                  doExportScorm('2004');
                }}
              >
                <strong>SCORM 2004</strong>
                <span>Separate completion and pass/fail reporting</span>
              </button>
            </div>
          )}
        </div>
      </header>

      {tab === 'review' ? (
        <div className="review-pane">
          <ReviewPanel
            project={project}
            onReclassify={(id, kind) => settleScreen(id, kind)}
            onAccept={(id) => settleScreen(id)}
            onAcceptAll={acceptAllReview}
            onOpenScreen={(id) => {
              setSelectedId(id);
              setTab('screen');
            }}
            onDone={() => setTab('screen')}
          />
        </div>
      ) : (
      <div className="panes">
        <ScreenList
          screens={project.screens}
          selectedId={selectedId}
          onSelect={(id) => {
            setSelectedId(id);
            setTab('screen');
          }}
          onAdd={addScreen}
          onDelete={deleteScreen}
          onMove={moveScreen}
          onOpenSettings={() => setTab('settings')}
          settingsActive={tab === 'settings'}
        />

        <main className="editor">
          {tab === 'settings' ? (
            <SettingsPanel project={project} onChange={patchProject} onAddAsset={addAsset} />
          ) : selected ? (
            <ScreenEditor
              key={selected.id}
              screen={selected}
              screens={project.screens}
              assets={project.assets}
              onAddAsset={addAsset}
              onChange={(patch) => patchScreen(selected.id, patch)}
            />
          ) : (
            <p className="hint">Select a screen.</p>
          )}
        </main>

        <Preview project={project} startAt={tab === 'settings' ? null : selectedId} />
      </div>
      )}

      {geminiNotes.length > 0 && (
        <div className="gemini-notes" role="status">
          <strong>Worth a look before you publish ({geminiNotes.length})</strong>
          <ul>{geminiNotes.map((n, i) => <li key={i}>{n}</li>)}</ul>
          <button className="mini" onClick={() => setGeminiNotes([])}>Dismiss</button>
        </div>
      )}
      {geminiOpen && <GeminiPanel onBuilt={onGeminiBuilt} onClose={() => setGeminiOpen(false)} />}
      {recoveryBar}
      {busy && <div className="busy-bar">{busy}</div>}
      {toast && <div className="toast">{toast}</div>}
      {dragOver && <div className="drop-hint">Drop a .pptx storyboard to import</div>}
    </div>
  );
}
