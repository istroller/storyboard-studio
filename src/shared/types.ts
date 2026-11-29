/**
 * Course data model.
 *
 * A storyboard PPTX is parsed into a CourseProject. The editor mutates the
 * CourseProject. Exporters turn a CourseProject into HTML5 / SCORM 1.2.
 * Nothing downstream of the parser ever looks at the PPTX again.
 */

export const PROJECT_VERSION = 1;

/** What kind of screen this is — drives both the editor form and the player layout. */
export type ScreenKind =
  | 'hook'
  | 'intro'
  | 'objectives'
  | 'section'
  | 'concept'
  | 'scenario'
  | 'quiz'
  | 'branch'
  | 'branchOutcome'
  | 'convergence'
  | 'tabs'
  | 'reflection'
  | 'summary'
  | 'closing'
  | 'appendix';

export const SCREEN_KIND_LABELS: Record<ScreenKind, string> = {
  hook: 'Opening Hook',
  intro: 'Introduction',
  objectives: 'Learning Objectives',
  section: 'Section Divider',
  concept: 'Concept',
  scenario: 'Scenario',
  quiz: 'Quiz',
  branch: 'Branching Decision',
  branchOutcome: 'Branch Outcome',
  convergence: 'Branch Convergence',
  tabs: 'Explore (Tabs)',
  reflection: 'Reflection / Fill-in',
  summary: 'Summary',
  closing: 'Closing',
  appendix: 'Appendix (not published)',
};

/** A single line of on-screen text, classified so the player can style it. */
export type BlockKind = 'heading' | 'subheading' | 'paragraph' | 'bullet' | 'button' | 'image';

export type ButtonActionKind = 'none' | 'next' | 'prev' | 'goto' | 'url';

export const BUTTON_ACTION_LABELS: Record<ButtonActionKind, string> = {
  none: 'Nothing (decorative)',
  next: 'Go to the next screen',
  prev: 'Go to the previous screen',
  goto: 'Go to a specific screen',
  url: 'Open a link',
};

export interface ButtonAction {
  kind: ButtonActionKind;
  /** Screen id for 'goto', an absolute URL for 'url'. Empty otherwise. */
  target: string;
  /**
   * 'url' only. Defaults to true and should almost always stay true: inside an
   * LMS the course runs in a frame the LMS owns, so navigating that frame to an
   * external site tears down the SCORM session mid-attempt and loses the
   * learner's progress and score.
   */
  newTab: boolean;
}

/**
 * Links the player will follow.
 *
 * An allowlist rather than a denylist. `javascript:` is the obvious hazard, but
 * `data:` and `blob:` URLs can carry a whole document too, and a storyboard is
 * untrusted input (§34) that ends up inside an LMS page alongside other
 * learners' sessions.
 */
export function isSafeUrl(value: string): boolean {
  return /^(https?:\/\/|mailto:)/i.test(value.trim());
}

export function defaultButtonAction(): ButtonAction {
  return { kind: 'none', target: '', newTab: true };
}

export interface TextBlock {
  id: string;
  kind: BlockKind;
  /**
   * The line of copy. For an image block this is the caption — seeded from the
   * storyboard's placeholder text, e.g. "chat prompt on left → live preview".
   */
  text: string;
  /** Image blocks only: the asset to display. Empty until the author picks one. */
  assetId?: string;
  /**
   * Image blocks only: alternative text. Required for the course to be
   * accessible; the editor warns while it is missing.
   */
  alt?: string;
  /** Image blocks only: how wide the image sits in the content column. */
  size?: 'full' | 'medium' | 'small';
  /**
   * Button blocks only: what clicking it does. Absent or 'none' renders the
   * storyboard's placeholder — a button the author has not yet wired up, drawn
   * so it is visibly not a working control.
   */
  action?: ButtonAction;
}

/** One beat of a choice's consequence timeline, e.g. { when: 'T+1 day', text: '…' }. */
export interface Consequence {
  when: string;
  text: string;
}

export interface Choice {
  id: string;
  text: string;
  correct: boolean;
  /** Optional per-choice feedback; falls back to the question-level feedback. */
  feedback?: string;
  /**
   * Scenario-simulation feedback: what happens next if the learner takes this
   * option, as a short timeline. Rendered after the feedback text.
   */
  consequences?: Consequence[];
  /** The rule or source behind this choice's outcome, e.g. "SOP §3 — release strategy". */
  rule?: string;
}

export interface Question {
  id: string;
  prompt: string;
  choices: Choice[];
  /** Graded questions report a score + interaction to the LMS. */
  graded: boolean;
  feedbackCorrect: string;
  feedbackIncorrect: string;
  /** Attempts allowed before the correct answer is revealed. 0 = unlimited. */
  attempts: number;
  weight: number;
  /**
   * Simulation mode: the learner keeps choosing until they find the right
   * action (tried options are disabled), but only the FIRST attempt is scored.
   * Without this, unlimited attempts would hand everyone full marks.
   * Overrides `attempts`.
   */
  retry?: boolean;
  /** Replaces the "Correct" heading on feedback, e.g. "That follows the SOP". */
  labelCorrect?: string;
  /** Replaces the "Not quite" heading on feedback, e.g. "Policy breach". */
  labelIncorrect?: string;
}

export interface BranchOption {
  id: string;
  /** Short label shown on the card, e.g. "Path A". */
  label: string;
  /** The choice text the learner reads. */
  text: string;
  /** Screen id this path leads to. Empty = just continue. */
  targetScreenId: string;
}

export interface TabItem {
  id: string;
  label: string;
  body: string;
}

export interface ReflectionField {
  id: string;
  prompt: string;
  placeholder: string;
}

export type AmbiguitySeverity = 'error' | 'warn' | 'info';

/** Something the importer could not resolve from the storyboard alone. */
export interface Ambiguity {
  severity: AmbiguitySeverity;
  /** Stable machine code, so the UI can group and the tests can assert. */
  code: string;
  message: string;
}

/**
 * Why the importer thinks this screen is what it is.
 *
 * Persisted with the project rather than recomputed, so the review screen still
 * explains itself after a save/reopen, and so that `reviewed` — the author's
 * decision — survives. Absent on screens the author created by hand.
 */
export interface ScreenInference {
  /** 0..1 margin over the runner-up, tempered by how much evidence existed. */
  confidence: number;
  /** Human-readable justifications, strongest first. */
  evidence: string[];
  /** Runner-up screen kinds worth offering, strongest first. */
  alternatives: ScreenKind[];
  ambiguities: Ambiguity[];
  /** The author has seen this screen on the review list and settled it. */
  reviewed: boolean;
}

export interface Caption {
  id: string;
  /** Seconds from the start of the screen's audio. */
  start: number;
  end: number;
  text: string;
}

export interface Screen {
  id: string;
  /** Screen number as authored, e.g. "9" or "9A". Display only. */
  number: string;
  title: string;
  kind: ScreenKind;
  /** Original storyboard badge text, e.g. "GRADED QUIZ (5 QUESTIONS)". */
  badge: string;

  /** Optional big heading rendered above the body blocks. */
  heading: string;
  /** The on-screen text, as classified blocks. */
  blocks: TextBlock[];
  /** Voice-over script. Shown in the editor; exported as a transcript panel. */
  narration: string;
  /** Designer/developer notes from the storyboard. Never shown to learners. */
  designNotes: string;

  questions: Question[];
  branchOptions: BranchOption[];
  tabs: TabItem[];
  fields: ReflectionField[];

  /** Asset ids referenced by this screen. */
  images: string[];

  /** Asset id of the narration audio for this screen, if any. */
  audioAssetId: string;
  /**
   * Timed captions for that audio. Generated from the script and the recording's
   * duration on import, then editable — the estimate is a starting point, not a
   * claim to be accurate.
   */
  captions: Caption[];
  /**
   * Fingerprint of the narration text the audio was generated from. When the
   * script is edited afterwards the audio no longer matches it, and the editor
   * needs to say so rather than ship a voiceover of the previous wording.
   */
  audioScriptHash: string;

  /** Dark full-bleed treatment (hooks, dividers, closings). */
  dark: boolean;
  /** Learner must complete the interaction before Continue unlocks. */
  gateContinue: boolean;
  /** Excluded from the published course (e.g. the designer appendix). */
  published: boolean;

  /**
   * How the importer classified this screen and how sure it was. Absent on
   * screens the author added by hand — those need no justification.
   */
  inference?: ScreenInference;
}

export interface Theme {
  primary: string;
  secondary: string;
  accent: string;
  darkBg: string;
  lightBg: string;
  textDark: string;
  textLight: string;
  correct: string;
  incorrect: string;
  headingFont: string;
  bodyFont: string;
  radius: number;
}

export interface CourseSettings {
  title: string;
  subtitle: string;
  /** SCORM manifest / organization identifier. */
  identifier: string;
  /** Percentage 0-100 required to pass. */
  passingScore: number;
  /**
   * Open the voice-over transcript by default on screens that have audio,
   * instead of behind a "Read the full transcript" disclosure.
   *
   * Off by default: a transcript is reference material for whoever wants to
   * read instead of listen, not primary on-screen content — narration is
   * heard, on-screen text is what's written on the screen, captions are the
   * optional real-time alternative, and the transcript is the opt-in
   * accessibility fallback behind all three. Defaulting it open would make it
   * compete with the screen's actual body copy for attention on every
   * narrated screen.
   */
  showTranscript: boolean;
  /**
   * Start the voice-over automatically when a screen opens. Browsers block
   * audio until the learner has interacted with the page, so the first screen
   * always requires a deliberate Play regardless of this setting.
   */
  autoplayNarration: boolean;
  showProgressBar: boolean;
  /** Allow jumping ahead via the menu. */
  allowFreeNavigation: boolean;
  estimatedMinutes: number;
}

export interface Asset {
  id: string;
  /** Original name from the deck. */
  name: string;
  mime: string;
  /** base64 payload (no data: prefix) so the project stays a single JSON file. */
  data: string;
}

/**
 * A course-level reference document — a handout, job aid, or policy file the
 * author attaches for the learner to open from the Resources button. Lives
 * outside the linear flow, independent of any one screen.
 */
export interface Resource {
  id: string;
  /** Learner-facing label; falls back to the file name when blank. */
  title: string;
  /** Points at the Asset holding the actual file bytes. */
  assetId: string;
  fileName: string;
}

export interface CourseProject {
  version: number;
  settings: CourseSettings;
  theme: Theme;
  screens: Screen[];
  assets: Asset[];
  resources: Resource[];
  /** Absolute path of the imported deck, for reference. */
  sourceFile: string;
  importedAt: string;
}

export const DEFAULT_THEME: Theme = {
  primary: '#1E2761',
  secondary: '#CADCFC',
  accent: '#D8A94A',
  darkBg: '#141B44',
  lightBg: '#FFFFFF',
  textDark: '#1A1A2E',
  textLight: '#F4F7FF',
  correct: '#1F8A5B',
  incorrect: '#C4453B',
  headingFont: 'Cambria, Georgia, "Times New Roman", serif',
  bodyFont: 'Calibri, "Segoe UI", system-ui, -apple-system, sans-serif',
  radius: 12,
};

export const DEFAULT_SETTINGS: CourseSettings = {
  title: 'Untitled Course',
  subtitle: '',
  identifier: 'COURSE001',
  passingScore: 80,
  showTranscript: false,
  autoplayNarration: true,
  showProgressBar: true,
  allowFreeNavigation: false,
  estimatedMinutes: 20,
};

/**
 * Stable fingerprint of a narration script.
 *
 * Only used to detect that a script changed after its audio was produced, so a
 * short non-cryptographic hash is the right tool — it keeps the project file
 * small where storing the full previous text would double it.
 */
export function hashScript(text: string): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return '';
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < normalized.length; i++) {
    const c = normalized.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 + c, 0x85ebca6b) ^ (h2 >>> 13);
  }
  const hex = (n: number) => (n >>> 0).toString(16).padStart(8, '0');
  return hex(h1) + hex(h2);
}

/** Audio exists but was produced from wording the author has since changed. */
export function audioIsStale(screen: Screen): boolean {
  return (
    screen.audioAssetId !== '' && screen.audioScriptHash !== hashScript(screen.narration)
  );
}

/** Screens that carry a score into the LMS. */
export function isGraded(screen: Screen): boolean {
  return screen.questions.some((q) => q.graded);
}

export function publishedScreens(project: CourseProject): Screen[] {
  return project.screens.filter((s) => s.published);
}

/** Total weight of all graded questions across the course. */
export function totalGradedWeight(project: CourseProject): number {
  let total = 0;
  for (const screen of publishedScreens(project)) {
    for (const q of screen.questions) {
      if (q.graded) total += q.weight;
    }
  }
  return total;
}

export function emptyScreen(id: string, kind: ScreenKind = 'concept'): Screen {
  return {
    id,
    number: '',
    title: 'New Screen',
    kind,
    badge: SCREEN_KIND_LABELS[kind].toUpperCase(),
    heading: '',
    blocks: [],
    narration: '',
    designNotes: '',
    questions: [],
    branchOptions: [],
    tabs: [],
    fields: [],
    images: [],
    audioAssetId: '',
    captions: [],
    audioScriptHash: '',
    dark: kind === 'section' || kind === 'hook' || kind === 'closing',
    gateContinue: false,
    published: true,
  };
}

// ---------------------------------------------------------------------------
// loading
// ---------------------------------------------------------------------------

const BLOCK_KINDS: BlockKind[] = ['heading', 'subheading', 'paragraph', 'bullet', 'button', 'image'];
const IMAGE_SIZES = ['full', 'medium', 'small'] as const;

function str(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}
function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}
function num(value: unknown, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}
function arr(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

const SEVERITIES: AmbiguitySeverity[] = ['error', 'warn', 'info'];

/**
 * Keep a choice's simulation fields only when they carry something, so plain
 * quiz projects stay byte-for-byte what they were.
 */
function normalizeSimulationChoice(c: Record<string, unknown>): Pick<Choice, 'consequences' | 'rule'> {
  const consequences = arr(c.consequences)
    .map((v) => {
      const o = (v ?? {}) as Record<string, unknown>;
      return { when: str(o.when).trim(), text: str(o.text).trim() };
    })
    .filter((x) => x.text);
  const rule = str(c.rule).trim();
  return {
    ...(consequences.length ? { consequences } : {}),
    ...(rule ? { rule } : {}),
  };
}

/**
 * Rebuild a button's action, refusing anything the player must not follow.
 *
 * An unsafe or malformed link degrades to a decorative button rather than being
 * dropped: the label the author wrote stays on the screen, and the button
 * simply does nothing. Silently deleting the block would lose authored content;
 * silently keeping a `javascript:` target would ship a script gadget into an
 * LMS page.
 */
function normalizeAction(raw: unknown): ButtonAction {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return defaultButtonAction();
  const a = raw as Record<string, unknown>;
  const kind = (BUTTON_ACTION_LABELS as Record<string, string>)[str(a.kind)]
    ? (a.kind as ButtonActionKind)
    : 'none';
  const target = str(a.target).trim();
  const newTab = bool(a.newTab, true);

  if (kind === 'url') {
    return isSafeUrl(target)
      ? { kind, target, newTab }
      : { ...defaultButtonAction(), newTab };
  }
  // A 'goto' with no target is meaningless; screen ids that no longer exist are
  // cleared later, once every screen has been read.
  if (kind === 'goto') {
    return target ? { kind, target, newTab } : defaultButtonAction();
  }
  return { kind, target: '', newTab };
}

/**
 * Rebuild the inference record, or omit it entirely.
 *
 * Returned as a spreadable fragment rather than a value because `inference` is
 * optional: a hand-authored screen should have no key at all, not a key holding
 * a hollow record that the review screen would then have to special-case.
 */
function normalizeInference(raw: unknown): { inference?: ScreenInference } {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const i = raw as Record<string, unknown>;
  return {
    inference: {
      confidence: Math.max(0, Math.min(1, num(i.confidence, 0))),
      evidence: arr(i.evidence).filter((e): e is string => typeof e === 'string'),
      alternatives: arr(i.alternatives).filter(
        (a): a is ScreenKind => typeof a === 'string' && a in SCREEN_KIND_LABELS,
      ),
      ambiguities: arr(i.ambiguities)
        .map((av) => {
          const a = (av ?? {}) as Record<string, unknown>;
          return {
            severity: SEVERITIES.includes(a.severity as AmbiguitySeverity)
              ? (a.severity as AmbiguitySeverity)
              : 'warn',
            code: str(a.code, 'unknown'),
            message: str(a.message),
          };
        })
        .filter((a) => a.message !== ''),
      reviewed: bool(i.reviewed, false),
    },
  };
}

/**
 * Coerce whatever was on disk into a usable CourseProject.
 *
 * A .sbproj is plain JSON, so it can be hand-edited, truncated, produced by an
 * older build, or simply be some unrelated .json the user picked. Every
 * consumer downstream — the exporters, the player payload, the editor forms —
 * assumes the full shape, so the shape is rebuilt here rather than guarded at
 * a hundred call sites. Throws only when the input could not be a project.
 */
export function normalizeProject(raw: unknown): CourseProject {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('the file does not contain a course project object');
  }
  const input = raw as Record<string, unknown>;
  if (input.screens === undefined && input.settings === undefined) {
    throw new Error('the file has no "screens" or "settings" — it is not a Storyboard Studio project');
  }

  const rawSettings = (input.settings ?? {}) as Record<string, unknown>;
  const rawTheme = (input.theme ?? {}) as Record<string, unknown>;

  let counter = 0;
  const id = (prefix: string, given: unknown): string =>
    typeof given === 'string' && given ? given : `${prefix}-r${(counter++).toString(36)}`;

  const screens: Screen[] = arr(input.screens).map((value, index) => {
    const s = (value ?? {}) as Record<string, unknown>;
    const kind = (SCREEN_KIND_LABELS as Record<string, string>)[str(s.kind)]
      ? (s.kind as ScreenKind)
      : 'concept';
    return {
      id: id('screen', s.id),
      number: str(s.number, String(index + 1)),
      title: str(s.title, `Screen ${index + 1}`),
      kind,
      badge: str(s.badge),
      heading: str(s.heading),
      blocks: arr(s.blocks).map((b) => {
        const block = (b ?? {}) as Record<string, unknown>;
        const kind = BLOCK_KINDS.includes(block.kind as BlockKind)
          ? (block.kind as BlockKind)
          : 'paragraph';
        const base = { id: id('b', block.id), kind, text: str(block.text) };
        if (kind === 'button') return { ...base, action: normalizeAction(block.action) };
        if (kind !== 'image') return base;
        return {
          ...base,
          assetId: str(block.assetId),
          alt: str(block.alt),
          size: (IMAGE_SIZES as readonly string[]).includes(str(block.size))
            ? (block.size as 'full' | 'medium' | 'small')
            : 'full',
        };
      }),
      narration: str(s.narration),
      designNotes: str(s.designNotes),
      questions: arr(s.questions).map((qv) => {
        const q = (qv ?? {}) as Record<string, unknown>;
        return {
          id: id('q', q.id),
          prompt: str(q.prompt, 'Question'),
          choices: arr(q.choices).map((cv) => {
            const c = (cv ?? {}) as Record<string, unknown>;
            return {
              id: id('c', c.id),
              text: str(c.text),
              correct: bool(c.correct, false),
              ...(typeof c.feedback === 'string' ? { feedback: c.feedback } : {}),
              ...normalizeSimulationChoice(c),
            };
          }),
          graded: bool(q.graded, false),
          feedbackCorrect: str(q.feedbackCorrect),
          feedbackIncorrect: str(q.feedbackIncorrect),
          attempts: Math.max(0, Math.round(num(q.attempts, 1))),
          weight: Math.max(0, num(q.weight, 1)),
          ...(q.retry === true ? { retry: true } : {}),
          ...(typeof q.labelCorrect === 'string' && q.labelCorrect.trim() ? { labelCorrect: q.labelCorrect } : {}),
          ...(typeof q.labelIncorrect === 'string' && q.labelIncorrect.trim() ? { labelIncorrect: q.labelIncorrect } : {}),
        };
      }),
      branchOptions: arr(s.branchOptions).map((ov) => {
        const o = (ov ?? {}) as Record<string, unknown>;
        return {
          id: id('opt', o.id),
          label: str(o.label, 'Path'),
          text: str(o.text),
          targetScreenId: str(o.targetScreenId),
        };
      }),
      tabs: arr(s.tabs).map((tv) => {
        const t = (tv ?? {}) as Record<string, unknown>;
        return { id: id('tab', t.id), label: str(t.label, 'Tab'), body: str(t.body) };
      }),
      fields: arr(s.fields).map((fv) => {
        const f = (fv ?? {}) as Record<string, unknown>;
        return {
          id: id('f', f.id),
          prompt: str(f.prompt),
          placeholder: str(f.placeholder, 'Type your answer…'),
        };
      }),
      images: arr(s.images).filter((i): i is string => typeof i === 'string'),
      audioAssetId: str(s.audioAssetId),
      captions: arr(s.captions)
        .map((cv) => {
          const c = (cv ?? {}) as Record<string, unknown>;
          const start = Math.max(0, num(c.start, 0));
          return {
            id: str(c.id, 'cc'),
            start,
            // An end at or before the start would render a cue that never
            // shows; nudge it rather than dropping the author's words.
            end: Math.max(start + 0.1, num(c.end, start + 0.1)),
            text: str(c.text),
          };
        })
        .filter((c) => c.text !== '')
        .sort((a, b) => a.start - b.start),
      audioScriptHash: str(s.audioScriptHash),
      dark: bool(s.dark, false),
      gateContinue: bool(s.gateContinue, false),
      published: bool(s.published, true),
      ...normalizeInference(s.inference),
    };
  });

  // Drop branch and button targets that point at screens which no longer
  // exist, or the player would strand the learner on a dead link. Done here
  // rather than per-screen because a target may point forward, at a screen not
  // yet read when its source was normalized.
  const known = new Set(screens.map((s) => s.id));
  for (const screen of screens) {
    for (const option of screen.branchOptions) {
      if (option.targetScreenId && !known.has(option.targetScreenId)) option.targetScreenId = '';
    }
    for (const block of screen.blocks) {
      const action = block.action;
      if (action?.kind === 'goto' && !known.has(action.target)) {
        block.action = defaultButtonAction();
      }
    }
  }

  const assets = arr(input.assets)
    .map((av) => {
      const a = (av ?? {}) as Record<string, unknown>;
      return {
        id: str(a.id),
        name: str(a.name, 'asset'),
        mime: str(a.mime, 'application/octet-stream'),
        data: str(a.data),
      };
    })
    .filter((a) => a.id !== '');
  const assetIds = new Set(assets.map((a) => a.id));

  return {
    version: PROJECT_VERSION,
    settings: {
      title: str(rawSettings.title, DEFAULT_SETTINGS.title),
      subtitle: str(rawSettings.subtitle, DEFAULT_SETTINGS.subtitle),
      identifier: str(rawSettings.identifier, DEFAULT_SETTINGS.identifier),
      passingScore: Math.max(0, Math.min(100, num(rawSettings.passingScore, DEFAULT_SETTINGS.passingScore))),
      showTranscript: bool(rawSettings.showTranscript, DEFAULT_SETTINGS.showTranscript),
      autoplayNarration: bool(rawSettings.autoplayNarration, DEFAULT_SETTINGS.autoplayNarration),
      showProgressBar: bool(rawSettings.showProgressBar, DEFAULT_SETTINGS.showProgressBar),
      allowFreeNavigation: bool(rawSettings.allowFreeNavigation, DEFAULT_SETTINGS.allowFreeNavigation),
      estimatedMinutes: Math.max(1, num(rawSettings.estimatedMinutes, DEFAULT_SETTINGS.estimatedMinutes)),
    },
    theme: {
      primary: str(rawTheme.primary, DEFAULT_THEME.primary),
      secondary: str(rawTheme.secondary, DEFAULT_THEME.secondary),
      accent: str(rawTheme.accent, DEFAULT_THEME.accent),
      darkBg: str(rawTheme.darkBg, DEFAULT_THEME.darkBg),
      lightBg: str(rawTheme.lightBg, DEFAULT_THEME.lightBg),
      textDark: str(rawTheme.textDark, DEFAULT_THEME.textDark),
      textLight: str(rawTheme.textLight, DEFAULT_THEME.textLight),
      correct: str(rawTheme.correct, DEFAULT_THEME.correct),
      incorrect: str(rawTheme.incorrect, DEFAULT_THEME.incorrect),
      headingFont: str(rawTheme.headingFont, DEFAULT_THEME.headingFont),
      bodyFont: str(rawTheme.bodyFont, DEFAULT_THEME.bodyFont),
      radius: Math.max(0, num(rawTheme.radius, DEFAULT_THEME.radius)),
    },
    screens,
    assets,
    // Dropped rather than repaired if the asset it points at is gone — a
    // resource with no file behind it is just a dead button in the player.
    resources: arr(input.resources)
      .map((rv) => {
        const r = (rv ?? {}) as Record<string, unknown>;
        return {
          id: id('res', r.id),
          title: str(r.title),
          assetId: str(r.assetId),
          fileName: str(r.fileName, 'file'),
        };
      })
      .filter((r) => r.assetId !== '' && assetIds.has(r.assetId)),
    sourceFile: str(input.sourceFile),
    importedAt: str(input.importedAt, new Date().toISOString()),
  };
}

export function emptyProject(): CourseProject {
  return {
    version: PROJECT_VERSION,
    settings: { ...DEFAULT_SETTINGS },
    theme: { ...DEFAULT_THEME },
    screens: [],
    assets: [],
    resources: [],
    sourceFile: '',
    importedAt: new Date().toISOString(),
  };
}
