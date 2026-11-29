# Test suite

Six Node suites plus three browser harnesses. No test framework — `harness.ts`
is ~40 lines and prints a pass/fail table.

## Node suites

```bash
npm test
```

| Suite | Covers |
| --- | --- |
| `parser.test.ts` | PPTX reading and storyboard interpretation: degenerate decks, corrupt zips, unicode, grouped shapes, quiz/tab/branch/reflection extraction, table storyboards, theme inference, 200-slide scale |
| `inference.test.ts` | The scored classifier and the import report: confidence, alternatives, ambiguity detection, and — as carefully — that a clean deck raises **nothing** |
| `export.test.ts` | HTML5 + SCORM file sets, manifest validity, `</script>` and XSS escaping, asset naming, degenerate projects |
| `scorm2004.test.ts` | The 2004 runtime and manifest, including the *absence* of 1.2 spellings, and that both runtimes implement every method `player.js` calls |
| `robustness.test.ts` | `normalizeProject()` against hand-edited, truncated and unrelated JSON |
| `e2e.test.ts` | A realistic 15-screen deck through import → save/reopen → SCORM export |

Fixtures are generated, not committed: `make-pptx.mjs` builds real OOXML `.pptx`
buffers from a compact slide spec (text, tables, pictures, speaker notes,
`p:grpSp` groups, soft line breaks).

## Browser harnesses

The player and the SCORM wrapper need a real DOM, so they run in a browser
against a static server.

```bash
npm run test:runtime          # writes the fixtures and stages the harnesses
cd test/tmp && python3 -m http.server 8777
```

Then open:

- `http://localhost:8777/runner.html` — 21 scenarios, 105 assertions. Loads each
  generated course in an iframe and drives it: navigation, gating, scoring,
  results, retry, tabs, branching, reflection persistence, menu locking, XSS,
  images, progress bar, empty-course handling.
- `http://localhost:8777/mock-lms.html` — 29 assertions against a deliberately
  strict SCORM 1.2 LMS stub that rejects writes to read-only or unknown CMI
  elements the way a real LMS does. Covers initialize/finish, lesson status,
  score, interactions, `suspend_data` trimming, bookmark resume and
  `session_time` formatting.
- `http://localhost:8777/mock-lms-2004.html` — 37 assertions against the
  equivalent SCORM 2004 3rd Edition stub, which additionally enforces the 2004
  vocabularies, the -1..1 `score.scaled` range, ISO 8601 durations and
  timestamps, and the 64000/1000-character limits. It asserts that no
  `cmi.core.*` path is ever touched — the failure mode where a 2004 package
  launches happily and reports nothing.

Both pages put results on `window.__RESULTS__` and render them inline.

> `test:runtime` clears `test/tmp`, then rebuilds the fixtures and re-stages the
> harness pages into it. There is nothing to copy by hand.

## One-off probes

`probe-kind.ts` and `probe-content-loss.ts` reproduce specific defects
(screen-kind substring matching, dropped grouped shapes, welded line breaks).
Kept because they read as executable documentation of what those fixes prevent.
