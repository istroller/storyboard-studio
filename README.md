# Storyboard Studio

**Storyboard a scenario-based simulation with Gemini Notebook, finish it here, and export SCORM — free, in your browser, no API keys.**

```
 Your SOPs, policies, SME notes
            │
            ▼
 1. STORYBOARD   Gemini Notebook drafts the scenarios from your sources
            │      (Storyboard Studio writes the prompt; you paste the answer back)
            ▼
 2. AUTHOR       Edit every screen, option and consequence · live preview
            │      desktop / tablet / mobile
            ▼
 3. PUBLISH      SCORM 1.2 · SCORM 2004 · HTML5 → any LMS
```

AI is good at drafting. It is not good at pedagogy or at shipping a course that works in an LMS. Storyboard Studio splits the job:

- **Gemini Notebook does the drafting** — grounded in *your* sources, under Action Mapping rules: decisions first, no content dump, tempting wrong options, consequences instead of "Correct / Incorrect".
- **Storyboard Studio does the rest** — a tested course player, accessible layout, and SCORM packaging that the AI never touches.

Everything runs in the browser. Your sources stay in your notebook; your course stays on your computer.

🎥 **[Watch the 70-second demo](docs/demo.mp4)**

## Try it

Open the site and click **Try the sample course** — a five-case SAP S/4HANA purchase-order simulation (fictional company). Click **Preview**, play a case, then **Export ▾ → SCORM 1.2**.

## Make your own

1. **Start with Gemini Notebook…** — fill in the course title, learners and the performance goal (what people should *do* on the job). Click **Copy prompt**.
2. In [Gemini Notebook](https://notebooklm.google.com/), add your SOPs and policies as sources, paste the prompt into the chat and send it.
3. Copy Gemini's whole answer, paste it into step 2 and click **Build course**. If something is missing — no correct answer marked, an answer cut off — it says exactly what to fix.
4. Edit anything. A yellow panel lists design issues worth a look (an answer key that is noticeably the longest option, objectives that start with "understand", options with no consequences).
5. **Export ▾ → SCORM 1.2** and upload the .zip to your LMS. Add your SOP as a learner resource first under **Course settings & theme**.

You can also **Import Storyboard…** a PowerPoint storyboard (.pptx) — see [`samples/NOVA-Buyer-Desk-Storyboard.pptx`](samples/NOVA-Buyer-Desk-Storyboard.pptx) for the conventions the importer reads.

## Simulation screens

Each Gemini case becomes a graded scenario screen:

- a realistic situation, the pressure (who is asking), and a system snapshot
- three options — learners **keep choosing until they find the right action**; tried options are struck out
- every choice shows a **consequence timeline** (T+01 min → T+1 day → T+1 week) and the **rule** it rests on
- **only the first choice is scored**, and reported to the LMS as a SCORM interaction
- feedback headings are yours to set ("Good call" / "Risky call" by default)

Any quiz question can use these: open **Add feedback & consequences** under an option, and tick **Simulation mode** on the question.

## What it exports

| | |
|---|---|
| SCORM 1.2 | completion, pass/fail against your passing score, score, interactions, resume (bookmark + suspend data within the 4 096-character limit) |
| SCORM 2004 | separate completion and success status, scaled score, resume |
| HTML5 | a folder that runs from disk or any web server |

## Run it locally

Needs Node.js 22.18 or newer.

```bash
npm ci
npm run dev:web      # http://localhost:5173
npm test             # 650+ checks, plain Node, no browser
npm run build:web    # static site in dist-web/
npm run build:single # one HTML file that runs from a double-click, offline
```

A desktop (Electron) build is included as well: `npm start`.

## Publish your own copy

Fork the repo, then **Settings → Pages → Source: GitHub Actions**. Every push to `main` runs the tests and deploys the site (`.github/workflows/pages.yml`).

## How it's built

- `src/core/` — pure TypeScript, no IO: PowerPoint parser and storyboard inference, the Gemini importer (`parser/gemini.ts`), the learner runtime, SCORM packaging. Shared by the website, the desktop app and the tests.
- `src/renderer/` — the React editor.
- `src/web/webApi.ts` — the browser's file in / file out bridge (the desktop app uses Electron's instead).

See [ARCHITECTURE.md](ARCHITECTURE.md) for the design decisions.

## Notes

- There is no API between this site and Gemini Notebook; the hand-off is copy and paste by design. Gemini Notebook is a Google product; this project is not affiliated with Google.
- Review every scenario with a subject-matter expert before publishing. The importer checks structure, not truth.
- The sample course and its SOP are fictional.

## License

[MIT](LICENSE)
