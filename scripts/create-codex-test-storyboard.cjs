const pptxgen = require('pptxgenjs');
const path = require('path');
const sharp = require('sharp');

const pptx = new pptxgen();
pptx.layout = 'LAYOUT_WIDE';
pptx.author = 'Storyboard Studio';
pptx.subject = 'Import-ready e-learning storyboard for testing Storyboard Studio';
pptx.title = 'Working with Codex & ChatGPT';
pptx.company = 'Storyboard Studio';
pptx.lang = 'en-IN';
pptx.theme = {
  headFontFace: 'Cambria',
  bodyFontFace: 'Calibri',
  lang: 'en-IN',
};

const C = {
  ink: '172033', navy: '1E2761', blue: '276EF1', sky: 'EAF1FF',
  mint: 'DFF6EE', green: '147D64', amber: 'F5B942', gold: 'FFF2CC',
  coral: 'E96B5A', red: 'B93737', white: 'FFFFFF', gray: '64748B', line: 'D8E1EE',
};
const W = 13.333, H = 7.5;

function addBg(slide, dark = false) {
  slide.background = { color: dark ? C.navy : C.white };
  slide.addShape(pptx.ShapeType.ellipse, {
    x: 11.65, y: -0.45, w: 2.1, h: 2.1,
    fill: { color: dark ? '33418A' : C.sky, transparency: dark ? 5 : 0 }, line: { color: dark ? '33418A' : C.sky },
  });
  slide.addShape(pptx.ShapeType.ellipse, {
    x: -0.45, y: 6.5, w: 1.5, h: 1.5,
    fill: { color: dark ? '33418A' : C.mint, transparency: dark ? 5 : 0 }, line: { color: dark ? '33418A' : C.mint },
  });
}

function kicker(slide, text, dark = false) {
  slide.addShape(pptx.ShapeType.roundRect, { x: 0.65, y: 0.45, w: 2.25, h: 0.35, rectRadius: 0.08,
    fill: { color: dark ? '39498E' : C.sky }, line: { color: dark ? '39498E' : C.sky } });
  slide.addText(text, { x: 0.78, y: 0.525, w: 2.0, h: 0.16, fontFace: 'Calibri', fontSize: 9, bold: true,
    color: dark ? C.white : C.navy, charSpacing: 1.2, margin: 0, breakLine: false });
}

function title(slide, text, sub, dark = false) {
  slide.addText(text, { x: 0.65, y: 1.05, w: 7.8, h: 0.62, fontFace: 'Cambria', fontSize: 31, bold: true,
    color: dark ? C.white : C.ink, margin: 0, breakLine: false, fit: 'shrink' });
  if (sub) slide.addText(sub, { x: 0.67, y: 1.78, w: 7.4, h: 0.45, fontFace: 'Calibri', fontSize: 15,
    color: dark ? 'D9E5FF' : C.gray, margin: 0, breakLine: false, fit: 'shrink' });
}

function card(slide, x, y, w, h, heading, body, accent = C.blue) {
  slide.addShape(pptx.ShapeType.roundRect, { x, y, w, h, rectRadius: 0.08, fill: { color: C.white },
    line: { color: C.line, width: 1 }, shadow: { type: 'outer', color: '90A4C4', opacity: 0.13, blur: 1, angle: 45, distance: 1 } });
  slide.addShape(pptx.ShapeType.ellipse, { x: x + 0.25, y: y + 0.25, w: 0.36, h: 0.36, fill: { color: accent }, line: { color: accent } });
  slide.addText(heading, { x: x + 0.75, y: y + 0.25, w: w - 1.0, h: 0.25, fontFace: 'Calibri', fontSize: 15, bold: true, color: C.ink, margin: 0 });
  slide.addText(body, { x: x + 0.27, y: y + 0.78, w: w - 0.55, h: h - 0.95, fontFace: 'Calibri', fontSize: 12.5, color: C.gray, margin: 0, fit: 'shrink', valign: 'mid' });
}

function notes(slide, body) { slide.addNotes(body); }

async function main() {
  const screenshotPath = path.resolve(__dirname, '../scratch/codex-chatgpt-workspace.png');
  const screenshotSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="640" viewBox="0 0 1200 640">
    <rect width="1200" height="640" fill="#F8FAFC"/><rect width="1200" height="72" fill="#1E2761"/>
    <text x="48" y="46" font-family="Arial" font-size="28" font-weight="700" fill="#fff">Codex workspace</text>
    <rect x="46" y="115" width="265" height="460" rx="16" fill="#fff" stroke="#D8E1EE" stroke-width="3"/>
    <text x="75" y="165" font-family="Arial" font-size="18" font-weight="700" fill="#172033">PROJECT</text>
    <text x="75" y="220" font-family="Arial" font-size="18" fill="#64748B">Course outline</text><text x="75" y="270" font-family="Arial" font-size="18" fill="#64748B">Knowledge check</text><text x="75" y="320" font-family="Arial" font-size="18" fill="#64748B">Branching scenario</text>
    <rect x="355" y="115" width="800" height="275" rx="16" fill="#fff" stroke="#D8E1EE" stroke-width="3"/>
    <text x="405" y="190" font-family="Arial" font-size="25" fill="#172033">I found two unanswered questions in the review panel.</text>
    <text x="405" y="238" font-family="Arial" font-size="25" fill="#172033">Should I repair the source slide or add them in the editor?</text>
    <rect x="355" y="430" width="800" height="90" rx="16" fill="#EAF1FF"/>
    <text x="405" y="485" font-family="Arial" font-size="22" fill="#64748B">Ask a focused follow-up…</text>
  </svg>`;
  await sharp(Buffer.from(screenshotSvg)).png().toFile(screenshotPath);

// 1 — Hook
{
  const s = pptx.addSlide(); addBg(s, true); kicker(s, 'OPENING HOOK', true);
  s.addText('Turn a vague request\ninto useful work.', { x: 0.7, y: 1.55, w: 7.3, h: 1.55, fontFace: 'Cambria', fontSize: 37, bold: true, color: C.white, margin: 0, breakLine: false });
  s.addText('A practical introduction to collaborating with Codex and ChatGPT.', { x: 0.72, y: 3.38, w: 6.2, h: 0.42, fontFace: 'Calibri', fontSize: 17, color: 'D9E5FF', margin: 0 });
  s.addShape(pptx.ShapeType.roundRect, { x: 8.45, y: 1.35, w: 3.75, h: 4.65, rectRadius: 0.12, fill: { color: C.white }, line: { color: C.white } });
  s.addText('Codex', { x: 8.78, y: 1.7, w: 2.8, h: 0.38, fontFace: 'Cambria', fontSize: 23, bold: true, color: C.navy, margin: 0 });
  s.addText('What would you like to build?', { x: 8.8, y: 2.45, w: 2.9, h: 0.35, fontFace: 'Calibri', fontSize: 14, color: C.gray, margin: 0 });
  s.addShape(pptx.ShapeType.roundRect, { x: 8.77, y: 3.05, w: 2.95, h: 1.45, rectRadius: 0.08, fill: { color: C.sky }, line: { color: C.sky } });
  s.addText('“Review this onboarding flow, find friction points, and suggest the smallest safe fix.”', { x: 9.0, y: 3.3, w: 2.5, h: 0.95, fontFace: 'Calibri', fontSize: 13, color: C.navy, margin: 0, fit: 'shrink' });
  s.addText('Clear context creates better collaboration.', { x: 8.8, y: 5.15, w: 2.9, h: 0.35, fontFace: 'Calibri', fontSize: 13, bold: true, color: C.green, margin: 0 });
  notes(s, 'Screen type: OPENING HOOK\nNarration: Welcome. In this short course, you will practise turning a request into a useful working conversation with Codex and ChatGPT.');
}

// 2 — Objectives
{
  const s = pptx.addSlide(); addBg(s); kicker(s, 'LEARNING OBJECTIVES'); title(s, 'By the end, you can…', 'Use a short brief that gives the model enough to begin well.');
  card(s, 0.75, 2.65, 3.8, 2.2, '1. Frame the task', 'Name the outcome, audience, and the material already available.', C.blue);
  card(s, 4.75, 2.65, 3.8, 2.2, '2. Guide the work', 'Ask for a first pass, then make focused edits using concrete feedback.', C.green);
  card(s, 8.75, 2.65, 3.8, 2.2, '3. Check the result', 'Verify accuracy, safety, and fit before you use or share the output.', C.amber);
  notes(s, 'Screen type: LEARNING OBJECTIVES\nNarration: You will practise framing a task, guiding an iteration, and checking the result before relying on it.');
}

// 3 — Concept
{
  const s = pptx.addSlide(); addBg(s); kicker(s, 'CONCEPT'); title(s, 'A strong prompt is a working brief.', 'It gives the model a useful starting point, not a script to follow blindly.');
  const items = [
    ['Context', 'What is happening and what material matters?'],
    ['Outcome', 'What should be true when the task is complete?'],
    ['Constraints', 'What should the model avoid, preserve, or verify?'],
    ['Format', 'What form will make the answer easiest to use?'],
  ];
  items.forEach((it, i) => {
    const x = 0.85 + i * 3.03;
    s.addShape(pptx.ShapeType.roundRect, { x, y: 3.05, w: 2.65, h: 1.65, rectRadius: 0.08, fill: { color: i % 2 ? C.mint : C.sky }, line: { color: i % 2 ? C.mint : C.sky } });
    s.addText(String(i + 1), { x: x + 0.22, y: 3.27, w: 0.35, h: 0.35, fontSize: 20, bold: true, color: i % 2 ? C.green : C.blue, margin: 0 });
    s.addText(it[0], { x: x + 0.22, y: 3.75, w: 2.1, h: 0.25, fontSize: 15, bold: true, color: C.ink, margin: 0 });
    s.addText(it[1], { x: x + 0.22, y: 4.16, w: 2.15, h: 0.35, fontSize: 11.5, color: C.gray, margin: 0, fit: 'shrink' });
  });
  notes(s, 'Screen type: CONCEPT\nNarration: Use four ingredients: context, outcome, constraints, and format. You can add detail later, but start with a clear brief.');
}

// 4 — Annotated screenshot
{
  const s = pptx.addSlide(); addBg(s); kicker(s, 'CLICK-REVEAL'); title(s, 'Read the workspace before you act.', 'Use the visible signals to make your next request more specific.');
  s.addImage({ path: screenshotPath, x: 0.9, y: 2.55, w: 7.25, h: 3.85 });
  s.addShape(pptx.ShapeType.roundRect, { x: 0.9, y: 2.55, w: 7.25, h: 3.85, rectRadius: 0.08, fill: { color: 'F8FAFC' }, line: { color: C.line, width: 1.2 } });
  s.addShape(pptx.ShapeType.rect, { x: 0.9, y: 2.55, w: 7.25, h: 0.42, fill: { color: C.navy }, line: { color: C.navy } });
  s.addText('Codex  •  Storyboard Studio', { x: 1.15, y: 2.67, w: 3.6, h: 0.16, fontSize: 10, bold: true, color: C.white, margin: 0 });
  s.addShape(pptx.ShapeType.roundRect, { x: 1.18, y: 3.28, w: 1.65, h: 2.65, rectRadius: 0.05, fill: { color: C.white }, line: { color: C.line } });
  s.addText('PROJECT\nCourse outline\nKnowledge check\nBranching scenario', { x: 1.38, y: 3.55, w: 1.2, h: 1.7, fontSize: 10, color: C.gray, margin: 0, breakLine: false, fit: 'shrink' });
  s.addShape(pptx.ShapeType.roundRect, { x: 3.08, y: 3.28, w: 4.65, h: 1.85, rectRadius: 0.05, fill: { color: C.white }, line: { color: C.line } });
  s.addText('I found two unanswered questions in the review panel.\nWould you like me to repair the source slide or add them in the editor?', { x: 3.35, y: 3.75, w: 4.05, h: 0.75, fontSize: 13, color: C.ink, margin: 0, fit: 'shrink' });
  s.addShape(pptx.ShapeType.roundRect, { x: 3.08, y: 5.35, w: 4.65, h: 0.45, rectRadius: 0.05, fill: { color: C.sky }, line: { color: C.sky } });
  s.addText('Ask a focused follow-up…', { x: 3.3, y: 5.49, w: 3.7, h: 0.16, fontSize: 10.5, color: C.gray, margin: 0 });
  const calls = [
    [2.38, 3.14, '1', 'Project context'],
    [7.45, 3.52, '2', 'What Codex found'],
    [6.82, 5.85, '3', 'Your next request'],
  ];
  calls.forEach(([x, y, n, label]) => {
    s.addShape(pptx.ShapeType.ellipse, { x, y, w: 0.35, h: 0.35, fill: { color: C.coral }, line: { color: C.coral } });
    s.addText(n, { x: x + 0.11, y: y + 0.085, w: 0.14, h: 0.12, fontSize: 10, bold: true, color: C.white, margin: 0, align: 'center' });
    s.addText(label, { x: x + 0.45, y: y + 0.04, w: 1.7, h: 0.2, fontSize: 11.5, bold: true, color: C.ink, margin: 0 });
  });
  notes(s, 'Screen type: CLICK-REVEAL\nNarration: This annotated mock screenshot can be used to test image extraction and numbered annotations.\nDesign note: Add a hotspot for each numbered callout if authoring a richer interaction.');
}

// 5 — Scenario
{
  const s = pptx.addSlide(); addBg(s); kicker(s, 'SCENARIO'); title(s, 'The urgent launch request', 'You are asked to publish a release note before a customer demo in 30 minutes.');
  s.addShape(pptx.ShapeType.roundRect, { x: 0.8, y: 2.75, w: 7.2, h: 2.55, rectRadius: 0.1, fill: { color: C.sky }, line: { color: C.sky } });
  s.addText('“Can you write the release note now?\nIt needs to be accurate, brief, and safe to share externally.”', { x: 1.2, y: 3.28, w: 6.35, h: 1.05, fontFace: 'Cambria', fontSize: 21, italic: true, color: C.navy, margin: 0, fit: 'shrink' });
  card(s, 8.55, 2.75, 3.55, 2.55, 'What you know', '• A changelog exists\n• Legal terms are still being reviewed\n• The demo audience is external', C.amber);
  s.addText('Your goal: use Codex to make the next safe move.', { x: 0.95, y: 5.75, w: 6.5, h: 0.3, fontSize: 15, bold: true, color: C.green, margin: 0 });
  notes(s, 'Screen type: SCENARIO\nNarration: Read the request carefully. The goal is not merely to draft quickly; it is to draft safely and accurately for an external audience.');
}

// 6 — Branching decision
{
  const s = pptx.addSlide(); addBg(s); kicker(s, 'BRANCHING SCENARIO'); title(s, 'What do you ask Codex to do first?', 'Choose the response that best manages speed and risk.');
  card(s, 0.9, 2.8, 3.55, 2.35, 'PATH A — Draft immediately', 'Use the changelog as-is and move straight to polished copy.', C.coral);
  card(s, 4.9, 2.8, 3.55, 2.35, 'PATH B — Check first', 'Extract safe facts, flag uncertain claims, then propose a short draft.', C.green);
  card(s, 8.9, 2.8, 3.55, 2.35, 'PATH C — Go generic', 'Write an announcement without looking at the source material.', C.amber);
  notes(s, 'Screen type: BRANCHING SCENARIO\nNarration: Select a path. Each is a plausible response, but the outcomes reveal different trade-offs.');
}

// 7 — Outcome A
{
  const s = pptx.addSlide(); addBg(s); kicker(s, 'BRANCH OUTCOME'); title(s, 'Path A outcome: fast, but unverified', 'The draft sounds confident, yet it includes language that has not been approved.');
  card(s, 0.95, 2.8, 5.2, 2.15, 'What happened', 'The request skipped the facts-and-risk check. A confident draft can still be unsafe to publish.', C.coral);
  card(s, 7.1, 2.8, 5.2, 2.15, 'Better next move', 'Ask Codex to separate confirmed facts from claims that need an owner to verify.', C.green);
  notes(s, 'Screen type: BRANCH OUTCOME\nNarration: Fast drafting is useful, but without a verification step it can turn uncertainty into a polished mistake.');
}

// 8 — Outcome B
{
  const s = pptx.addSlide(); addBg(s); kicker(s, 'BRANCH OUTCOME'); title(s, 'Path B outcome: a usable, safer first pass', 'Codex prepares a short draft while clearly separating verified facts from open questions.');
  card(s, 0.95, 2.8, 5.2, 2.15, 'What happened', 'The brief gave Codex a source, an audience, and a safety constraint. The output is easier to review.', C.green);
  card(s, 7.1, 2.8, 5.2, 2.15, 'Why it works', 'The team can approve the verified copy and quickly resolve the few claims that remain uncertain.', C.blue);
  notes(s, 'Screen type: BRANCH OUTCOME\nNarration: This path keeps momentum without pretending uncertainty has disappeared.');
}

// 9 — Outcome C
{
  const s = pptx.addSlide(); addBg(s); kicker(s, 'BRANCH OUTCOME'); title(s, 'Path C outcome: polished, but generic', 'Without the changelog or audience constraints, the draft cannot do the real job.');
  card(s, 2.0, 3.0, 9.3, 1.8, 'Recovery prompt', '“Use the attached changelog. Create a 120-word external release note. Mark any claim that is not supported by the source so I can verify it before publishing.”', C.amber);
  notes(s, 'Screen type: BRANCH OUTCOME\nNarration: A generic request saves a little time now but creates review work later. Restore the missing context before continuing.');
}

// 10 — Convergence
{
  const s = pptx.addSlide(); addBg(s); kicker(s, 'BRANCH CONVERGENCE'); title(s, 'The reliable pattern: draft, check, refine.', 'Use Codex for momentum; use your judgement for approval.');
  const steps = [['1', 'Draft', 'Give context, outcome, and constraints.'], ['2', 'Check', 'Review facts, tone, safety, and omissions.'], ['3', 'Refine', 'Make the next request specific and actionable.']];
  steps.forEach((it, i) => {
    const x = 1.0 + i * 4.05;
    s.addShape(pptx.ShapeType.ellipse, { x, y: 3.05, w: 0.78, h: 0.78, fill: { color: [C.blue, C.green, C.amber][i] }, line: { color: [C.blue, C.green, C.amber][i] } });
    s.addText(it[0], { x: x + 0.25, y: 3.27, w: 0.28, h: 0.18, fontSize: 17, bold: true, color: C.white, margin: 0, align: 'center' });
    s.addText(it[1], { x, y: 4.15, w: 2.5, h: 0.3, fontSize: 18, bold: true, color: C.ink, margin: 0 });
    s.addText(it[2], { x, y: 4.62, w: 2.9, h: 0.55, fontSize: 12.5, color: C.gray, margin: 0, fit: 'shrink' });
  });
  notes(s, 'Screen type: BRANCH CONVERGENCE\nNarration: Different decisions lead to different outcomes, but the reliable working pattern remains the same: draft, check, and refine.');
}

// 11 — Multi-question check
{
  const s = pptx.addSlide(); addBg(s); kicker(s, 'GRADED QUIZ'); title(s, 'Knowledge check', 'Answer both questions to test the multi-question player view.');
  s.addText('1. Which request gives Codex the clearest safe starting point?', { x: 0.85, y: 2.55, w: 11.4, h: 0.3, fontSize: 16, bold: true, color: C.ink, margin: 0 });
  s.addText('A. Write something good about our release.\n✓ B. Use this changelog to draft a 120-word external release note; flag unsupported claims.\nC. Make it sound exciting.', { x: 1.1, y: 3.0, w: 11.2, h: 1.05, fontSize: 13.2, color: C.gray, margin: 0, breakLine: false, fit: 'shrink' });
  s.addText('2. What should you do before sharing a model-generated release note?', { x: 0.85, y: 4.45, w: 11.4, h: 0.3, fontSize: 16, bold: true, color: C.ink, margin: 0 });
  s.addText('A. Publish it if it reads confidently.\nB. Remove every detail so it cannot be wrong.\n✓ C. Verify factual claims and check that the tone suits the audience.', { x: 1.1, y: 4.9, w: 11.2, h: 1.05, fontSize: 13.2, color: C.gray, margin: 0, breakLine: false, fit: 'shrink' });
  notes(s, 'Screen type: GRADED QUIZ\nCorrect answers: B, C\nFeedback correct: Exactly. Context plus constraints creates a safer starting point, and human review remains essential.\nFeedback incorrect: Revisit the draft-check-refine pattern, then try again.');
}

// 12 — Reflection
{
  const s = pptx.addSlide(); addBg(s); kicker(s, 'REFLECTION'); title(s, 'Try this on your next task.', 'Write one request you could improve using context, outcome, constraints, and format.');
  s.addShape(pptx.ShapeType.roundRect, { x: 1.1, y: 3.0, w: 11.0, h: 1.65, rectRadius: 0.08, fill: { color: 'F8FAFC' }, line: { color: C.line, width: 1.2 } });
  s.addText('My next request to Codex or ChatGPT is:', { x: 1.45, y: 3.35, w: 4.2, h: 0.25, fontSize: 15, bold: true, color: C.ink, margin: 0 });
  s.addText('Type your response here…', { x: 1.45, y: 3.9, w: 4.2, h: 0.25, fontSize: 13, italic: true, color: C.gray, margin: 0 });
  notes(s, 'Screen type: REFLECTION\nNarration: Capture one real task you can frame more clearly this week.\nProduction note: This screen should include a free-text learner field.');
}

// 13 — Closing
{
  const s = pptx.addSlide(); addBg(s, true); kicker(s, 'CLOSING', true);
  s.addText('Better context.\nBetter collaboration.', { x: 0.8, y: 1.65, w: 6.6, h: 1.35, fontFace: 'Cambria', fontSize: 37, bold: true, color: C.white, margin: 0 });
  s.addText('Bring Codex and ChatGPT into the work early—then keep your judgement in the loop.', { x: 0.83, y: 3.35, w: 6.25, h: 0.55, fontSize: 17, color: 'D9E5FF', margin: 0, fit: 'shrink' });
  s.addShape(pptx.ShapeType.roundRect, { x: 8.2, y: 2.0, w: 3.8, h: 2.5, rectRadius: 0.12, fill: { color: C.white }, line: { color: C.white } });
  s.addText('Use the cycle', { x: 8.65, y: 2.5, w: 2.7, h: 0.3, fontSize: 16, bold: true, color: C.navy, margin: 0, align: 'center' });
  s.addText('DRAFT  →  CHECK  →  REFINE', { x: 8.55, y: 3.22, w: 2.9, h: 0.3, fontSize: 14, bold: true, color: C.green, margin: 0, align: 'center' });
  notes(s, 'Screen type: CLOSING\nNarration: You now have a simple, repeatable way to work with Codex and ChatGPT: draft, check, and refine.');
}

const out = path.resolve(__dirname, '../scratch/codex-chatgpt-testing-storyboard.pptx');
await pptx.writeFile({ fileName: out });
console.log(out);
}

main().catch((err) => { console.error(err); process.exitCode = 1; });
