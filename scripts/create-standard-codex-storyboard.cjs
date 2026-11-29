const pptxgen = require('pptxgenjs');
const path = require('path');
const sharp = require('sharp');

const pptx = new pptxgen();
pptx.layout = 'LAYOUT_WIDE';
pptx.author = 'Storyboard Studio';
pptx.title = 'Working with Codex and ChatGPT';
pptx.subject = 'Standard e-learning storyboard';
pptx.theme = { headFontFace: 'Cambria', bodyFontFace: 'Calibri', lang: 'en-IN' };
const C = { navy: '1E2761', blue: '276EF1', sky: 'EAF1FF', ink: '172033', gray: '64748B', line: 'D8E1EE', white: 'FFFFFF', mint: 'DFF6EE', green: '147D64', amber: 'F5B942', coral: 'E96B5A' };

function bg(s, dark = false) { s.background = { color: dark ? C.navy : C.white }; }
function badge(s, label, dark = false) {
  s.addShape(pptx.ShapeType.roundRect, { x: 0.65, y: 0.48, w: 2.2, h: 0.34, rectRadius: 0.06, fill: { color: dark ? '43579B' : C.sky }, line: { color: dark ? '43579B' : C.sky } });
  s.addText(label, { x: 0.8, y: 0.57, w: 1.85, h: 0.13, fontSize: 9, bold: true, charSpacing: 1, color: dark ? C.white : C.navy, margin: 0 });
}
function heading(s, title, sub, dark = false) {
  s.addText(title, { x: 0.7, y: 1.1, w: 8.3, h: 0.58, fontFace: 'Cambria', fontSize: 30, bold: true, color: dark ? C.white : C.ink, margin: 0, fit: 'shrink' });
  if (sub) s.addText(sub, { x: 0.72, y: 1.82, w: 8.4, h: 0.34, fontSize: 15, color: dark ? 'D9E5FF' : C.gray, margin: 0, fit: 'shrink' });
}
function card(s, x, y, w, h, h1, body, color = C.blue) {
  s.addShape(pptx.ShapeType.roundRect, { x, y, w, h, rectRadius: 0.08, fill: { color: C.white }, line: { color: C.line }, shadow: { type: 'outer', color: '94A3B8', opacity: 0.12, blur: 1, angle: 45, distance: 1 } });
  s.addShape(pptx.ShapeType.ellipse, { x: x + 0.28, y: y + 0.28, w: 0.32, h: 0.32, fill: { color }, line: { color } });
  s.addText(h1, { x: x + 0.75, y: y + 0.28, w: w - 1.0, h: 0.24, fontSize: 15, bold: true, color: C.ink, margin: 0, fit: 'shrink' });
  s.addText(body, { x: x + 0.3, y: y + 0.78, w: w - 0.6, h: h - 0.96, fontSize: 12.5, color: C.gray, margin: 0, fit: 'shrink', valign: 'mid' });
}
function note(s, t) { s.addNotes(t); }

async function main() {
  const imagePath = path.resolve(__dirname, '../scratch/codex-chatgpt-workspace.png');
  await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="680"><rect width="1200" height="680" fill="#F8FAFC"/><rect width="1200" height="80" fill="#1E2761"/><text x="50" y="52" fill="white" font-family="Arial" font-size="30" font-weight="700">Codex workspace</text><rect x="50" y="125" width="260" height="490" rx="18" fill="white" stroke="#D8E1EE" stroke-width="3"/><text x="82" y="180" fill="#172033" font-family="Arial" font-size="19" font-weight="700">PROJECT</text><text x="82" y="235" fill="#64748B" font-family="Arial" font-size="18">Course outline</text><text x="82" y="285" fill="#64748B" font-family="Arial" font-size="18">Knowledge checks</text><text x="82" y="335" fill="#64748B" font-family="Arial" font-size="18">Branching scenario</text><rect x="355" y="125" width="795" height="300" rx="18" fill="white" stroke="#D8E1EE" stroke-width="3"/><text x="405" y="205" fill="#172033" font-family="Arial" font-size="26">I found two unanswered questions in the review panel.</text><text x="405" y="255" fill="#172033" font-family="Arial" font-size="26">Should I repair the source slide or add them in the editor?</text><rect x="355" y="465" width="795" height="95" rx="18" fill="#EAF1FF"/><text x="405" y="525" fill="#64748B" font-family="Arial" font-size="23">Ask a focused follow-up…</text></svg>`)).png().toFile(imagePath);

  // 1: Conventional course introduction + Begin action.
  { const s = pptx.addSlide(); bg(s, true); badge(s, 'COURSE INTRODUCTION', true);
    s.addText('Working with Codex and ChatGPT', { x: 0.75, y: 1.55, w: 6.8, h: 0.58, fontFace: 'Cambria', fontSize: 31, bold: true, color: C.white, margin: 0, fit: 'shrink' });
    s.addText('A short practical course on giving clear context, checking output, and improving the next request.', { x: 0.78, y: 3.18, w: 5.95, h: 0.55, fontSize: 16, color: 'D9E5FF', margin: 0, fit: 'shrink' });
    s.addShape(pptx.ShapeType.roundRect, { x: 0.78, y: 4.35, w: 1.8, h: 0.55, rectRadius: 0.08, fill: { color: C.amber }, line: { color: C.amber } });
    s.addText('Begin', { x: 0.95, y: 4.53, w: 1.45, h: 0.14, fontSize: 13, bold: true, color: C.navy, margin: 0, align: 'center' });
    // Off-canvas semantic marker: Studio imports this as a working button,
    // while the visible source slide remains a clean learner-facing intro.
    s.addText('[Button: Begin]', { x: 13.5, y: 7.7, w: 1.2, h: 0.1, fontSize: 1, color: C.white, margin: 0 });
    s.addShape(pptx.ShapeType.roundRect, { x: 8.25, y: 1.45, w: 3.8, h: 3.85, rectRadius: 0.12, fill: { color: C.white }, line: { color: C.white } });
    s.addText('A useful prompt\nis a working brief.', { x: 8.7, y: 2.15, w: 2.8, h: 0.85, fontFace: 'Cambria', fontSize: 25, bold: true, color: C.navy, margin: 0, align: 'center' });
    s.addText('Context  •  Outcome\nConstraints  •  Format', { x: 8.85, y: 3.55, w: 2.5, h: 0.5, fontSize: 14, color: C.green, bold: true, margin: 0, align: 'center' });
    note(s, 'Screen type: COURSE INTRODUCTION\nNarration: Welcome. Select Begin to start the course.'); }

  // 2: Bloom aligned objectives.
  { const s = pptx.addSlide(); bg(s); badge(s, 'LEARNING OBJECTIVES'); heading(s, 'By the end of this course, you will be able to…', 'Objectives use Bloom’s action verbs so learners know what they will do.');
    card(s, 0.8, 2.7, 3.75, 2.1, 'APPLY', 'Use context, outcome, constraints, and format to create a clear initial request.', C.blue);
    card(s, 4.8, 2.7, 3.75, 2.1, 'ANALYZE', 'Identify which claims in an AI-generated draft need checking before sharing.', C.green);
    card(s, 8.8, 2.7, 3.75, 2.1, 'EVALUATE', 'Choose the next best prompt when speed, accuracy, and audience needs conflict.', C.amber);
    note(s, 'Screen type: LEARNING OBJECTIVES\nNarration: You will apply a simple prompt structure, analyze draft risk, and evaluate the safest next move.'); }

  // 3: Teaching content.
  { const s = pptx.addSlide(); bg(s); badge(s, 'LESSON'); heading(s, 'Start with enough context to do useful work.', 'A good starting brief is specific about the job, not merely the topic.');
    const a = [['Context', 'What source material or situation matters?'], ['Outcome', 'What should be true when the task is complete?'], ['Constraints', 'What must be preserved, avoided, or checked?'], ['Format', 'What form makes the answer easy to use?']];
    a.forEach((x, i) => card(s, 0.85 + i * 3.08, 3.0, 2.7, 1.65, x[0], x[1], [C.blue, C.green, C.amber, C.coral][i]));
    note(s, 'Screen type: LESSON\nNarration: Think of your prompt as a short working brief: context, outcome, constraints, and format.'); }

  // 4: Screenshot with numbered annotations.
  { const s = pptx.addSlide(); bg(s); badge(s, 'CLICK-REVEAL'); heading(s, 'Use the workspace signals before you respond.', 'The screenshot shows where to find the context, the issue, and the next action.');
    s.addImage({ path: imagePath, x: 0.8, y: 2.55, w: 8.3, h: 4.35 });
    [['1', 'Project context', 1.9, 3.45], ['2', 'Review finding', 7.2, 3.9], ['3', 'Next request', 6.5, 6.1]].forEach(([n, label, x, y]) => { s.addShape(pptx.ShapeType.ellipse, { x, y, w: 0.38, h: 0.38, fill: { color: C.coral }, line: { color: C.coral } }); s.addText(n, { x: x + 0.12, y: y + 0.1, w: 0.14, h: 0.1, fontSize: 9, bold: true, color: C.white, margin: 0, align: 'center' }); s.addText(label, { x: x + 0.5, y: y + 0.06, w: 1.7, h: 0.15, fontSize: 11, bold: true, color: C.ink, margin: 0 }); });
    card(s, 9.55, 2.9, 2.7, 2.7, 'Try it', 'Before asking for a rewrite, inspect the project context and the review finding.', C.green);
    note(s, 'Screen type: CLICK-REVEAL\nNarration: Use the numbered callouts to identify the project context, the review finding, and the place to ask a focused follow-up.'); }

  // 5: Scenario.
  { const s = pptx.addSlide(); bg(s); badge(s, 'SCENARIO'); heading(s, 'Scenario: a release note is needed in 30 minutes.', 'The external audience needs accurate information, but a few terms still need review.');
    s.addShape(pptx.ShapeType.roundRect, { x: 0.85, y: 2.75, w: 7.1, h: 2.35, rectRadius: 0.1, fill: { color: C.sky }, line: { color: C.sky } });
    s.addText('“Use the changelog to help draft a concise release note for the customer demo.”', { x: 1.25, y: 3.35, w: 6.25, h: 0.75, fontFace: 'Cambria', fontSize: 21, italic: true, color: C.navy, margin: 0, fit: 'shrink' });
    card(s, 8.55, 2.75, 3.55, 2.35, 'You know that…', 'The changelog is available.\nSome legal terms are unapproved.\nThe audience is external.', C.amber);
    note(s, 'Screen type: SCENARIO\nNarration: You need a response that creates useful momentum without presenting unapproved claims as fact.'); }

  // 6: Branch decision.
  { const s = pptx.addSlide(); bg(s); badge(s, 'BRANCHING SCENARIO'); heading(s, 'What should you ask Codex to do first?', 'Select the response that best balances speed with review risk.');
    card(s, 1.0, 2.85, 4.95, 2.2, 'PATH A — Draft immediately', 'Write a polished release note from the changelog with no verification step.', C.coral);
    card(s, 7.3, 2.85, 4.95, 2.2, 'PATH B — Check first', 'Extract customer-safe facts, flag uncertain claims, then propose a short draft.', C.green);
    note(s, 'Screen type: BRANCHING SCENARIO\nNarration: Select a path and see the outcome.'); }

  // 7 and 8: Outcomes.
  { const s = pptx.addSlide(); bg(s); badge(s, 'BRANCH OUTCOME'); heading(s, 'Path A outcome: confident copy, hidden risk', 'The draft is polished, but it includes language that still needs approval.'); card(s, 1.25, 3.0, 10.8, 1.8, 'Key lesson', 'Speed is useful only when the response makes uncertainty visible instead of hiding it.', C.coral); note(s, 'Screen type: BRANCH OUTCOME\nNarration: A polished draft can still be unsafe to publish if it converts uncertainty into a claim.'); }
  { const s = pptx.addSlide(); bg(s); badge(s, 'BRANCH OUTCOME'); heading(s, 'Path B outcome: a useful first draft', 'Codex separates confirmed facts from claims that need review.'); card(s, 1.25, 3.0, 10.8, 1.8, 'Key lesson', 'A clear brief creates a draft that is easier to approve, revise, and use.', C.green); note(s, 'Screen type: BRANCH OUTCOME\nNarration: This path preserves speed while making the remaining checks clear.'); }

  // 9: Convergence.
  { const s = pptx.addSlide(); bg(s); badge(s, 'BRANCH CONVERGENCE'); heading(s, 'Use a repeatable working cycle.', 'Whether the first draft succeeds or needs repair, the next move is the same.');
    [['1', 'Draft', 'Give context, outcome, and constraints.'], ['2', 'Check', 'Verify facts, tone, and audience fit.'], ['3', 'Refine', 'Ask for the smallest useful revision.']].forEach((x, i) => { const xx = 1.1 + i * 4.05; s.addShape(pptx.ShapeType.ellipse, { x: xx, y: 3.05, w: 0.72, h: 0.72, fill: { color: [C.blue, C.green, C.amber][i] }, line: { color: [C.blue, C.green, C.amber][i] } }); s.addText(x[0], { x: xx + 0.23, y: 3.26, w: 0.22, h: 0.12, fontSize: 15, bold: true, color: C.white, margin: 0 }); s.addText(x[1], { x: xx, y: 4.05, w: 2.6, h: 0.25, fontSize: 17, bold: true, color: C.ink, margin: 0 }); s.addText(x[2], { x: xx, y: 4.5, w: 3.0, h: 0.42, fontSize: 12.5, color: C.gray, margin: 0, fit: 'shrink' }); });
    note(s, 'Screen type: BRANCH CONVERGENCE\nNarration: Keep the draft-check-refine cycle in view for every task.'); }

  // 10: KC one question only.
  { const s = pptx.addSlide(); bg(s); badge(s, 'GRADED KNOWLEDGE CHECK'); heading(s, 'Knowledge Check 1 of 2', 'Which request gives Codex the clearest safe starting point?');
    s.addText('A. Write something good about our release.\n✓ B. Use this changelog to draft a 120-word external release note; flag unsupported claims.\nC. Make it sound exciting.', { x: 1.15, y: 3.05, w: 10.8, h: 1.35, fontSize: 16, color: C.gray, margin: 0, breakLine: false, fit: 'shrink' });
    note(s, 'Screen type: GRADED KNOWLEDGE CHECK\nCorrect answer: B\nFeedback correct: Correct. The request gives context, an outcome, a format, and a safety constraint.\nFeedback incorrect: Revisit the four-part working brief.'); }

  // 11: KC one question only.
  { const s = pptx.addSlide(); bg(s); badge(s, 'GRADED KNOWLEDGE CHECK'); heading(s, 'Knowledge Check 2 of 2', 'What should you do before sharing a model-generated release note?');
    s.addText('A. Publish it if it reads confidently.\nB. Remove every detail so it cannot be wrong.\n✓ C. Verify factual claims and check that the tone suits the audience.', { x: 1.15, y: 3.05, w: 10.8, h: 1.35, fontSize: 16, color: C.gray, margin: 0, breakLine: false, fit: 'shrink' });
    note(s, 'Screen type: GRADED KNOWLEDGE CHECK\nCorrect answer: C\nFeedback correct: Correct. The model accelerates the draft; you remain responsible for the final check.\nFeedback incorrect: Review the check step in the working cycle.'); }

  // 12: Summary.
  { const s = pptx.addSlide(); bg(s); badge(s, 'COURSE SUMMARY'); heading(s, 'Course summary', 'Use Codex and ChatGPT as collaborators—not as a substitute for review.');
    card(s, 0.9, 2.9, 3.7, 2.0, 'Start with a brief', 'Give useful context, a clear outcome, constraints, and a workable format.', C.blue);
    card(s, 4.85, 2.9, 3.7, 2.0, 'Make risk visible', 'Ask the model to flag what needs verification instead of guessing.', C.green);
    card(s, 8.8, 2.9, 3.7, 2.0, 'Refine with intent', 'Use specific feedback to guide the next revision.', C.amber);
    note(s, 'Screen type: COURSE SUMMARY\nNarration: Remember the three principles: start with a brief, make risk visible, and refine with intent.'); }

  // 13: Closing.
  { const s = pptx.addSlide(); bg(s, true); badge(s, 'COURSE COMPLETE', true); s.addText('You are ready to\nwork with more clarity.', { x: 0.8, y: 1.6, w: 6.4, h: 1.3, fontFace: 'Cambria', fontSize: 36, bold: true, color: C.white, margin: 0 }); s.addText('Use the cycle: Draft → Check → Refine.', { x: 0.85, y: 3.35, w: 5.6, h: 0.35, fontSize: 17, color: 'D9E5FF', margin: 0 }); s.addShape(pptx.ShapeType.roundRect, { x: 8.1, y: 2.05, w: 3.8, h: 2.2, rectRadius: 0.12, fill: { color: C.white }, line: { color: C.white } }); s.addText('Course complete', { x: 8.45, y: 2.65, w: 3.1, h: 0.3, fontSize: 21, bold: true, color: C.navy, align: 'center', margin: 0 }); s.addText('Apply this to one real task today.', { x: 8.55, y: 3.35, w: 2.9, h: 0.25, fontSize: 13, color: C.green, align: 'center', margin: 0 }); note(s, 'Screen type: COURSE COMPLETE\nNarration: You have completed the course. Use the draft-check-refine cycle on your next real task.'); }

  const out = path.resolve(__dirname, '../scratch/working-with-codex-standard-storyboard.pptx');
  await pptx.writeFile({ fileName: out });
  console.log(out);
}
main().catch((err) => { console.error(err); process.exitCode = 1; });
