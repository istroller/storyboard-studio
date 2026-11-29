/**
 * Pieces common to both SCORM runtimes.
 *
 * The two versions differ in almost every identifier — API object, method
 * names, data-model paths, time formats — but they agree on the two things that
 * actually took thought: how to fit learner state inside a character budget,
 * and how to find the API in whatever frame the LMS put it in. Those live here
 * so a fix to either lands in both packages.
 */

/**
 * Walk up the frame chain looking for the LMS API.
 *
 * `name` is the global the version expects (`API` for 1.2, `API_1484_11` for
 * 2004). The search covers parents, the opener and top because LMSs disagree
 * about where they put it — some nest the SCO two frames down, some launch it
 * in a popup whose opener holds the API.
 */
export function discoverJs(name: string): string {
  return `function scan(win, depth) {
  var n = 0;
  while (win && !win.${name} && win.parent && win.parent !== win && n < depth) {
    n++; win = win.parent;
  }
  return win && win.${name} ? win.${name} : null;
}

function discover() {
  var found = scan(window, 20);
  if (!found && window.opener) found = scan(window.opener, 20);
  if (!found && window.top !== window) found = scan(window.top, 20);
  return found;
}`;
}

/**
 * Fit the resume state inside `max` characters.
 *
 * Both versions cap suspend_data, so an over-budget write is silently rejected
 * by the LMS and the learner loses their place. Rather than truncate the JSON —
 * which yields a string that will not parse on the way back in — fields are
 * dropped whole, cheapest first: free-text reflections, then which screens were
 * visited, then per-question detail. The branch the learner took is kept
 * longest, because losing it drops them into the wrong storyline on resume.
 */
export function trimSuspendJs(): string {
  return `function trimSuspend(state, max) {
  var slim = {
    answers: state.answers, tabs: state.tabs, branch: state.branch,
    visited: state.visited, reflections: state.reflections
  };
  var json = JSON.stringify(slim);
  if (json.length > max) { slim.reflections = {}; json = JSON.stringify(slim); }
  if (json.length > max) { slim.visited = {}; json = JSON.stringify(slim); }
  if (json.length > max) {
    json = JSON.stringify({ answers: {}, tabs: {}, branch: slim.branch, visited: {}, reflections: {} });
  }
  if (json.length > max) json = '{}';
  return json;
}`;
}

export function xmlEscape(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** Manifest identifiers must be XML NMTOKENs. */
export function safeId(s: string, fallback: string): string {
  const cleaned = s.replace(/[^A-Za-z0-9_.-]/g, '-').replace(/^-+/, '');
  return /^[A-Za-z_]/.test(cleaned) ? cleaned : fallback + (cleaned ? '-' + cleaned : '');
}

/**
 * A passing score an LMS will accept.
 *
 * A non-finite value would emit NaN into the manifest, which strict validators
 * reject outright and some LMSs treat as "nothing can ever pass".
 */
export function masteryPercent(raw: unknown): number {
  const n = Number(raw);
  return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : 80;
}
