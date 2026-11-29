/**
 * Undo/redo over the whole CourseProject (§23).
 *
 * Snapshots rather than inverse operations. The project is already mutated
 * immutably everywhere, so each snapshot shares almost all of its structure with
 * the last one and costs a handful of object headers — where an operation log
 * would need an inverse for every one of the editor's several dozen mutations,
 * and any one of them getting its inverse subtly wrong corrupts the document in
 * a way the author only discovers later.
 *
 * The stack itself lives in history.ts as pure functions, where it is tested.
 */

import { useCallback, useState } from 'react';
import type { CourseProject } from '../shared/types.ts';
import type { HistoryState } from './history.ts';
import * as H from './history.ts';

export interface ProjectHistory {
  project: CourseProject | null;
  /**
   * Apply a change and record it.
   *
   * `coalesceKey` identifies the *kind* of edit in progress. Repeated edits with
   * the same key inside the coalesce window collapse into one undo step, so
   * typing a title is one step but retitling and then reordering is two.
   */
  update: (updater: (current: CourseProject) => CourseProject, coalesceKey?: string) => void;
  /** Adopt a new document. Clears the history. */
  reset: (next: CourseProject | null) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
}

export function useProjectHistory(): ProjectHistory {
  const [state, setState] = useState<HistoryState<CourseProject>>(() => H.initial());

  const update = useCallback(
    (updater: (current: CourseProject) => CourseProject, coalesceKey?: string) => {
      setState((s) => (s.present ? H.edit(s, updater(s.present), coalesceKey, Date.now()) : s));
    },
    [],
  );

  const reset = useCallback((next: CourseProject | null) => setState(H.reset(next)), []);
  const undo = useCallback(() => setState(H.undo), []);
  const redo = useCallback(() => setState(H.redo), []);

  return {
    project: state.present,
    update,
    reset,
    undo,
    redo,
    canUndo: H.canUndo(state),
    canRedo: H.canRedo(state),
  };
}
