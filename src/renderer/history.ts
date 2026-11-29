/**
 * Undo/redo stack, as pure functions.
 *
 * Kept out of the React hook so it can be tested directly. Undo is the one
 * editor feature whose bugs destroy work rather than merely annoying, and a
 * hook needs a renderer to exercise — which is exactly the kind of friction
 * that leaves this logic untested.
 */

export interface HistoryState<T> {
  present: T | null;
  past: T[];
  future: T[];
  /** Which kind of edit produced `present`, for coalescing. */
  lastKey: string | null;
  lastAt: number;
}

export interface HistoryLimits {
  /** Oldest states beyond this are dropped. */
  maxDepth: number;
  /** Same-key edits closer together than this collapse into one step. */
  coalesceMs: number;
}

export const DEFAULT_LIMITS: HistoryLimits = { maxDepth: 60, coalesceMs: 600 };

export function initial<T>(present: T | null = null): HistoryState<T> {
  return { present, past: [], future: [], lastKey: null, lastAt: 0 };
}

/**
 * Record a new value.
 *
 * Coalescing keeps the snapshot already on the stack rather than pushing the
 * intermediate one: that snapshot is the state from before the current run of
 * edits began, which is where a single undo should land. Pushing instead would
 * make undo step back through a word one character at a time.
 */
export function edit<T>(
  state: HistoryState<T>,
  next: T,
  key: string | undefined,
  now: number,
  limits: HistoryLimits = DEFAULT_LIMITS,
): HistoryState<T> {
  if (state.present === null) return { ...state, present: next };
  if (next === state.present) return state;

  const coalesce =
    key !== undefined &&
    key === state.lastKey &&
    now - state.lastAt < limits.coalesceMs &&
    state.past.length > 0;

  const past = coalesce ? state.past : [...state.past, state.present];
  return {
    present: next,
    past: past.length > limits.maxDepth ? past.slice(past.length - limits.maxDepth) : past,
    // Any new edit abandons the redo branch: the future it led to no longer
    // follows from the present.
    future: [],
    lastKey: key ?? null,
    lastAt: now,
  };
}

export function undo<T>(state: HistoryState<T>): HistoryState<T> {
  if (state.past.length === 0 || state.present === null) return state;
  const previous = state.past[state.past.length - 1];
  return {
    present: previous,
    past: state.past.slice(0, -1),
    future: [...state.future, state.present],
    // Cleared so the next edit starts a fresh step instead of coalescing into
    // the entry just restored.
    lastKey: null,
    lastAt: 0,
  };
}

export function redo<T>(state: HistoryState<T>): HistoryState<T> {
  if (state.future.length === 0 || state.present === null) return state;
  const next = state.future[state.future.length - 1];
  return {
    present: next,
    past: [...state.past, state.present],
    future: state.future.slice(0, -1),
    lastKey: null,
    lastAt: 0,
  };
}

/** Adopt a new document. Its predecessor's history is not its own. */
export function reset<T>(present: T | null): HistoryState<T> {
  return initial(present);
}

export const canUndo = <T,>(s: HistoryState<T>): boolean => s.past.length > 0;
export const canRedo = <T,>(s: HistoryState<T>): boolean => s.future.length > 0;
