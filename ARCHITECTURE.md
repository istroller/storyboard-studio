# Storyboard Studio — Architecture (Phase 1)

> **Decisions locked in:** extend the existing codebase · structured block editor (not a free
> canvas) · **no AI, no network — fully offline and deterministic.**

## 0. Starting point

The project already contains ~5,200 lines of a working
implementation of roughly 60% of the P0 list:

```
npm run typecheck   ✅ clean
npm test            ✅ 58/58 passing
```

It already does, end to end: `.pptx` → parse → CourseProject JSON → editable screens →
live player preview → HTML5 export → SCORM 1.2 export. The layer separation demanded by
§35 (content / structure / presentation / interaction / runtime) is already the file
layout. The SCORM 1.2 runtime is not a stub — it discovers the API up the frame chain,
budgets `suspend_data` against the 4096-char ceiling with a documented degradation ladder,
and emits `CMITimespan` session time.

Everything below is a delta against what exists.

---

## 1. The no-AI decision and what replaces it

The spec's §4/§27/§28 describe an LLM reasoning layer. **We are not building one.** The
tool must run offline with no API key, no network call, and no per-import cost.

This is less of a loss than it sounds, because of what the AI was actually being asked to
do. Re-read §5: the AI *may* classify, identify hierarchy, identify interaction type, and
recommend layout — and it *must not* touch the author's words. **Every permitted operation
is a classification over text that is already extracted.** None of them require language
generation. Classification against a closed set of screen types, driven by the labelling
conventions instructional designers already use, is a job a rules engine does *better*
than a model: it is deterministic, instant, free, auditable, and it cannot hallucinate.

So §4 becomes:

> **Deterministic storyboard inference engine** — a scored, rule-based classifier that
> reads storyboard conventions and emits a screen type, a layout, a confidence, and a list
> of ambiguities.

What genuinely disappears with no model: rewriting content (§15's assistant panel), tone
changes, and generating new questions from prose. Those were P1 anyway, and §5 forbids
doing them without explicit user request regardless.

What survives fully intact: §24's import validation report and §25's human-in-the-loop
suggestions. Those need *confidence and ambiguity*, not intelligence. A rules engine that
scores its own certainty and lists what it could not resolve serves that UI exactly as
well — arguably better, because its confidence is a real computed quantity rather than a
number a model asserted about itself.

### 1.1 How the inference engine scores

Today `storyboard.ts` classifies by pattern matching and commits to an answer. The upgrade
is to make it **weigh competing hypotheses and report the margin**:

```ts
interface Inference {
  kind: ScreenKind;
  layout: LayoutHint;
  confidence: number;          // 0..1 — computed from the evidence margin
  evidence: Evidence[];        // "badge said POP-UP QUIZ" (+0.5), "4 lettered options" (+0.3)
  alternatives: Array<{ kind: ScreenKind; score: number }>;
  ambiguities: Ambiguity[];    // "no correct answer marked", "conflicting instructions"
}
```

Each screen is scored against every candidate kind by a set of independent **signals**:

| Signal | Example | Weight |
|---|---|---|
| Explicit badge | `POP-UP QUIZ`, `BRANCHING SCENARIO` | very high |
| Panel labels | `QUESTION:` / `OPTIONS:` / `CORRECT ANSWER:` | high |
| Bullet glyphs | `●` filled = key, `○` hollow = distractor | high |
| Instruction verbs | "Click each icon to learn more" → reveal | high |
| Structural shape | 4 lettered lines of similar length → choices | medium |
| Sequence markers | `Step 1 → Step 2 → Step 3` | medium |
| Placeholders | `[Button: Begin]`, `[text entry field]` | medium |
| Slide position | first slide → title, last → completion | low |

`confidence` is the normalized margin between the winner and the runner-up. A screen with
an explicit badge scores ~0.95. A screen where "process" and "timeline" tie at 0.4 scores
low and lands on the review list with both offered as choices. **That is precisely the §25
interaction** — "Slide 18 appears to be a click-to-reveal. Apply / Choose different / Keep
as content" — with the alternatives populated from real runner-up scores.

Crucially, the engine keeps the §5 guarantee for free and by construction: **it only ever
assigns roles to text the parser extracted.** It has no text-generation capability at all,
so authored wording is mathematically incapable of changing.

---

## 2. Gap analysis vs. the spec

### P0 — already built

| # | Feature | State |
|---|---|---|
| 1 | PPTX upload | ✅ drag-drop + file picker |
| 2 | PowerPoint parsing | ✅ `core/parser/pptx.ts` — JSZip + fast-xml-parser over OOXML |
| 4 | Course JSON generation | ✅ `shared/types.ts` — `CourseProject` |
| 5 | Automatic screen creation | ✅ |
| 7 | Editable text | ✅ (form-based) |
| 8 | Image upload | ✅ assets pooled as base64 |
| 10 | Basic navigation | ✅ next/prev/menu + `gateContinue` |
| 11 | Knowledge checks | ✅ MCQ, graded, per-choice feedback, attempts, weight |
| 13 | Tabs | ✅ |
| 15 | Preview | ✅ real player in an iframe, not a mock |
| 16 | HTML5 export | ✅ folder + single-file variants |
| 17 | SCORM 1.2 export | ✅ manifest + runtime + interactions |
| 19 | Save | ✅ `.sbproj` with defensive `normalizeProject` |

### P0 — to build

| # | Feature | State |
|---|---|---|
| 3 | **Scored inference + ambiguity detection** | ⚠️ classifies, but does not score or report uncertainty |
| 6 | Visual editor | ⚠️ three panes exist, but the middle is a **form**, not a selectable canvas; no properties panel |
| 9 | Buttons | ⚠️ render, but have no configurable action |
| 12 | Click-to-reveal | ❌ |
| 14 | Accordion | ❌ |
| 18 | SCORM 2004 | ❌ (1.2 only) |
| 19 | Autosave | ❌ manual save only |
| 20 | Undo / redo | ❌ |

### Structural gaps

§2 dashboard / multi-project · §6 modules & sections (screens are flat) · §24 import
validation screen · §25 human-in-the-loop suggestions · §8 device preview toggle ·
§4 screen types (15 exist, ~28 listed).

---

## 3. Two decisions that push back on the spec

### 3.1 A free-positioning canvas conflicts with responsive output — **resolved: structured**

§33 suggests Konva/Fabric (absolute x/y on a fixed stage). §18 requires the export to
reflow on mobile and explicitly forbids scaling a slide down. Absolute coordinates cannot
reflow — scaling is the only option, which is the outcome §18 rules out. This is the real
difference between Storyline (free canvas → fixed-size published output) and Rise
(structured blocks → genuinely responsive).

**Chosen: a structured block editor.** The centre pane renders the *real* player DOM with
each block selectable (click → outline + properties panel), reorderable by drag, and text
editable in place. Position properties are layout intents (`full`/`medium`/`small`,
`left`/`right`, column span) rather than pixel coordinates. This delivers §7–§10 in full
and keeps §18 achievable — and because the editor and the exporter share one renderer,
WYSIWYG cannot drift.

### 3.2 28 screen types should not be 28 code paths

Text+Image, Two-Column, Quote, Key Takeaway, Callout, Definition and Section Divider
differ only in *presentation* — same data, same behaviour.

**Chosen: split `kind` (instructional type → behaviour) from `layout` (presentation hint →
CSS).** New *code* is then needed only for genuinely new interactions — click-to-reveal,
accordion, process/steps, hotspot, comparison, flashcards, matching. The other ~14 become
layout values: one CSS class and one dropdown entry each. Seven new components instead of
twenty-eight, for identical user-visible capability.

---

## 4. Target architecture

```
┌─────────────────────────────────────────────────────────────────┐
│ ELECTRON MAIN  (trusted — owns the filesystem)                  │
│   ipc: import · open · save · autosave · export · recents       │
│   NO network access anywhere in the application                 │
└───────────────────────────┬─────────────────────────────────────┘
                            │ contextBridge (preload.ts)
┌───────────────────────────┴─────────────────────────────────────┐
│ RENDERER  (React 19 + TS)                                       │
│   Dashboard → Import → Review → Outline → Editor → Preview      │
│   history stack (undo/redo) wraps every CourseProject mutation  │
└───────────────────────────┬─────────────────────────────────────┘
                            │ pure functions, no IO
┌───────────────────────────┴─────────────────────────────────────┐
│ CORE  (pure TS — usable from main, renderer, and tests)         │
│                                                                 │
│  parser/     pptx.ts        OOXML → RawDeck        [exists]     │
│              storyboard.ts  RawDeck → CourseProject[exists]     │
│              signals.ts     evidence extraction    [NEW]        │
│              infer.ts       scored classification  [NEW]        │
│              analysis.ts    → ImportReport         [NEW]        │
│                                                                 │
│  runtime/    player.ts      the learner runtime    [exists]     │
│              styles.ts      theme → CSS            [exists]     │
│                                                                 │
│  export/     package.ts     project → files        [exists]     │
│              scorm12.ts                            [exists]     │
│              scorm2004.ts                          [NEW]        │
│              scormShared.ts common facade          [NEW]        │
│              zip.ts                                [exists]     │
└─────────────────────────────────────────────────────────────────┘
```

The rule that makes this maintainable: **`core/` never performs IO and never imports
React.** That is why one `player.ts` powers the editor preview, the HTML5 export and both
SCORM packages — and why the tests exercise the whole pipeline in plain Node, no browser.

With no AI and no network, the entire pipeline is a pure function of the `.pptx` bytes.
Same deck in, same course out, every time — which also means every stage is exhaustively
unit-testable, and imports cannot fail because a service was down.

---

## 5. Pipeline

```
 1. ingest        .pptx buffer, validated (magic bytes, size cap, zip-bomb guard)
 2. structure     pptx.ts        → RawDeck
 3. signals       signals.ts     → Evidence[] per slide
 4. infer         infer.ts       → Inference (kind, layout, confidence, alternatives)
 5. build         storyboard.ts  → CourseProject
 6. report        analysis.ts    → ImportReport   ── the §24 screen
 7. review        author Applies / Chooses different / Keeps   ── §25
 8. validate      schema + link integrity + a11y checks
 9. edit          visual editor
10. render        HTML5 / SCORM 1.2 / SCORM 2004
```

Stages 3–4 are new and are pulled *out* of `storyboard.ts`, which currently interleaves
detection with construction. Separating "what is the evidence" from "what do I conclude"
from "build the screen" is what makes confidence scoring and the review screen possible at
all — and it is the §27 modularity requirement, minus the model.

---

## 6. Course JSON — schema changes

Additive only. `normalizeProject()` already backfills missing fields, so existing v1
project files open untouched.

```ts
interface CourseProject {
  version: 2;                    // v1 files normalize forward
  settings: CourseSettings;
  theme: Theme;
  modules: Module[];             // NEW
  screens: Screen[];             // stays FLAT
  assets: Asset[];
  report?: ImportReport;         // NEW — what was inferred, and why
  sourceFile: string;
  sourcePptx?: string;           // NEW — §29 "never lose the source file"
  importedAt: string;
}

interface Module {               // NEW
  id: string;
  title: string;
  screenIds: string[];           // references, not containment
}

interface Screen {
  /* ...all existing fields unchanged... */
  layout: LayoutHint;            // NEW — §3.2
  reveal: RevealItem[];          // NEW — click-to-reveal
  accordion: AccordionItem[];    // NEW
  steps: ProcessStep[];          // NEW
  hotspots: Hotspot[];           // NEW
  buttons: ButtonSpec[];         // NEW — real actions, not text blocks
  inference?: {                  // NEW — provenance, §25
    confidence: number;
    evidence: string[];
    alternatives: ScreenKind[];
    reviewed: boolean;
  };
}
```

**Why `modules` holds *references* rather than nesting screens:** every existing consumer —
the player, both exporters, `normalizeProject`, and 58 tests — iterates `project.screens`.
Nesting breaks all of them for zero user-visible gain. As a reference list the outline is a
projection over a flat array, and unclaimed screens fall into an implicit "Ungrouped"
bucket. One day of work instead of a week.

---

## 7. Editor architecture

```
┌──────────┬────────────────────────────────┬──────────────┐
│ OUTLINE  │  CANVAS (real player DOM)      │ PROPERTIES   │
│          │                                │              │
│ ▼ Mod 1  │  ┌──────────────────────────┐  │ [selection]  │
│   S1 ●   │  │  ▢ selected block        │  │  content     │
│   S2     │  │    drag handle + actions │  │  style       │
│ ▼ Mod 2  │  └──────────────────────────┘  │  layout      │
│   S3     │                                │  a11y        │
│          │  [ desktop | tablet | mobile ] │              │
└──────────┴────────────────────────────────┴──────────────┘
```

- **State:** one `CourseProject` in a `useReducer`; every action a named, serializable
  intent. Undo/redo is a snapshot ring buffer (~50 deep) — cheap, because React's immutable
  patching already gives structural sharing.
- **Autosave:** debounced 2s → sidecar `.sbproj.autosave`; on launch, a sidecar newer than
  its project offers recovery (§23).
- **Device preview:** the canvas is width-constrained (1280 / 834 / 390); the player CSS is
  already container-driven, so this is a wrapper width, not a second renderer.
- **Editor and export share `runtime/player.ts`** — WYSIWYG by construction.

---

## 8. Export & SCORM architecture

```
CourseProject
     ├─ buildFiles({ scorm: 'none' }) → index.html · styles.css · course.js · player.js · assets/
     ├─ buildFiles({ scorm: '1.2'  }) → + scorm.js · imsmanifest.xml (adlcp v1p2)
     └─ buildFiles({ scorm: '2004' }) → + scorm.js · imsmanifest.xml (adlcp v1p3)
```

`options.scorm` becomes an enum instead of a boolean. **`player.js` does not change at
all** — both runtimes expose the identical `window.__SCORM__` facade. Only the CMI mapping
behind it differs:

| Concern | SCORM 1.2 | SCORM 2004 |
|---|---|---|
| API object | `window.API` | `window.API_1484_11` |
| init / end | `LMSInitialize` / `LMSFinish` | `Initialize` / `Terminate` |
| completion | `cmi.core.lesson_status` (one field) | `cmi.completion_status` + `cmi.success_status` (**two**) |
| score | `cmi.core.score.raw` 0–100 | `cmi.score.scaled` **−1..1** + raw/min/max |
| bookmark | `cmi.core.lesson_location` (255) | `cmi.location` (1000) |
| suspend | `cmi.suspend_data` (**4096**) | `cmi.suspend_data` (**64000**) |
| time | `CMITimespan` `HHHH:MM:SS.SS` | **ISO 8601** `PT1H30M5S` |

The existing 4096-char degradation ladder stays for 1.2 and simply never triggers at 64KB
for 2004.

**Single-SCO packages, no `imsss` sequencing rules.** Multi-SCO with sequencing is where
2004 packages most often break on real LMSs, and the course is one continuous experience
anyway. Navigation between screens stays internal to the SCO, exactly as today.

xAPI/cmi5 later slots in as a third runtime behind the same facade — no player changes.

---

## 9. Project storage

Files, not a database.

- A project is one `.sbproj` — plain JSON, assets base64-inline. Portable, diffable,
  emailable, already defended by `normalizeProject()` against truncation and hand-edits.
- The **original .pptx is copied into the project directory on import** (§29) and its path
  recorded. The source is never lost.
- The **dashboard** (§2) is a `recents.json` in Electron's `userData`: path, title,
  thumbnail, last-modified, status. No database, no migrations, no server.

Base64 assets cost ~33% size. The escape hatch is designed in now: `Asset.data` is optional
and `Asset.path` (sidecar file) is the alternative — the exporter resolves assets through
one function, so it is a single-site change if a 100MB deck ever demands it.

---

## 10. Technology stack

| Layer | Choice | Why |
|---|---|---|
| Shell | Electron 33 | in place; real filesystem access without an upload server |
| UI | React 19 + TypeScript 5.7 | in place |
| Build | Vite 6 + esbuild | in place, fast |
| PPTX | JSZip + fast-xml-parser | in place; direct OOXML exposes bullet glyphs, indent levels and geometry that higher-level libraries discard — and those glyphs are exactly how storyboards encode correct answers |
| Inference | Hand-written scored rules engine | offline, deterministic, auditable, free |
| Editor | Structured React block editor | §3.1 — **not** Konva/Fabric |
| Player | Dependency-free vanilla JS string | exports must run from `file://` with zero build step |
| Zip | JSZip | in place |
| Tests | Custom Node harness | in place, 58 passing |

**Runtime dependencies: 4** (jszip, fast-xml-parser, react, react-dom). No AI SDK, no HTTP
client, no telemetry. The application makes zero network requests.

---

## 11. Key risks

| # | Risk | Mitigation |
|---|---|---|
| 1 | **Storyboard convention variance** — the real product risk. Every ID team labels panels differently, and without a model to generalize, unrecognised conventions fall back to plain content screens. | Broad signal library tested against varied fixtures; the §24 review screen makes every low-confidence call **visible and one click from correction**, so a miss costs seconds rather than passing silently. Conventions are data (a table), not code, so new ones are cheap to add. |
| 2 | Over-eager classification inventing structure | Asymmetric thresholds: promoting a screen to an interaction needs strong evidence; falling back to a content screen needs none. A missed interaction is a dropdown change; a fabricated quiz is a content bug. |
| 3 | Canvas vs. responsive conflict | resolved by §3.1 before the editor is built |
| 4 | SCORM 2004 LMS variance | single-SCO, no sequencing, defensive API discovery; tested against `test/mock-lms.html` plus SCORM Cloud |
| 5 | `suspend_data` overflow | existing degradation ladder retained for 1.2; 64KB headroom for 2004 |
| 6 | Untrusted `.pptx` | magic-byte check, size cap, entry-count and decompressed-size caps (zip bomb), no external entity resolution. The parser reads XML text and never executes anything — embedded macros are never even decoded. |
| 7 | Legacy binary `.ppt` | **out of scope.** A wholly different format (OLE2 compound file) needing a second parser, for something Microsoft deprecated in 2007. The app already directs users to save as `.pptx`. |
| 8 | Large decks (100+ slides) | parsing is streaming per-slide; the report screen renders progressively; no per-screen network round trip exists to be slow |

---

## 12. Build plan and status

Five milestones. Each leaves the app runnable and the test suite green.

| M | Milestone | Closes | Status |
|---|---|---|---|
| **1** | **Scored inference engine** — `signals.ts` + `infer.ts`, confidence, alternatives, ambiguity detection | §3, §4, §27 | ✅ done |
| **2** | **Import review screen** — slide/kind tallies · Keep / Make it a … / Choose another type | §24, §25 | ✅ done |
| **3** | **SCORM 2004 + export hub** — `scorm2004.ts`, shared facade, three-way export menu | §18, §20 | ✅ done |
| **4** | **Editor hardening** — undo/redo, autosave + crash recovery, device preview | §8, §23 | ✅ done |
| **4b** | **Properties panel + in-place canvas editing** — selectable blocks, right-hand panel | §7, §9 | ⬜ not started |
| **5** | **New interactions + structure** — click-to-reveal, accordion, process steps, button actions, modules/outline, dashboard | §2, §6, §12, §14 | ⬜ not started |

### Test coverage as built

| Suite | Assertions |
|---|---|
| `parser.test.ts` | 126 |
| `inference.test.ts` | 62 |
| `history.test.ts` | 33 |
| `export.test.ts` | 65 |
| `scorm2004.test.ts` | 86 |
| `robustness.test.ts` | 32 |
| `e2e.test.ts` | 58 |
| `runner.html` (browser) | 105 |
| `mock-lms.html` (browser) | 29 |
| `mock-lms-2004.html` (browser) | 37 |
| **total** | **633** |

The §37 demo storyboard **already exists** — `test/make-pptx.mjs` generates a 14-screen
corporate deck with objectives, a 3-part explore interaction, a branching scenario, a
graded quiz, a summary and a closing screen. It is what the 58 tests run against. It gains
a click-to-reveal and an image-based screen in Milestone 5.
