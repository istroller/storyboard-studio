/**
 * The generated course player.
 *
 * Emitted verbatim into every export. It reads window.__COURSE__ and, when the
 * package is SCORM, talks to window.__SCORM__ (see scorm12.ts).
 *
 * Written without template literals so it can live inside one here, and in ES5
 * style so it runs in the older embedded browsers some LMSs still use.
 */
export function playerJs(): string {
  return `(function(){
'use strict';

var COURSE = window.__COURSE__;
var S = window.__SCORM__ || null;
var settings = COURSE.settings;

// Branch outcome screens are reachable only by choosing a path.
var all = COURSE.screens;
var flow = [];
for (var i = 0; i < all.length; i++) {
  if (all[i].kind !== 'branchOutcome') flow.push(all[i]);
}

/**
 * A question the author never finished — the storyboard listed a prompt but no
 * options. It cannot be answered, so it must not gate progress or count
 * towards the score; it is still rendered so the gap is visible.
 */
function answerable(q) {
  return !!(q.choices && q.choices.length >= 2);
}

/**
 * Whether a question earns its marks. Simulation questions (retry) let the
 * learner keep going until they find the right action, so only the first
 * attempt can count — otherwise everyone would score 100%.
 */
function earned(q, ans) {
  if (!ans) return false;
  return q.retry ? ans.first === true : !!ans.correct;
}

var gradedTotal = 0;
for (var a = 0; a < all.length; a++) {
  for (var b = 0; b < all[a].questions.length; b++) {
    var gq = all[a].questions[b];
    if (gq.graded && answerable(gq)) gradedTotal += gq.weight;
  }
}
var hasResults = gradedTotal > 0;

var state = {
  screenId: flow.length ? flow[0].id : '',
  visited: {},
  answers: {},      // questionId -> { choiceId, correct, attempts, locked }
  tabs: {},         // screenId -> { tabId: true }
  reflections: {},  // fieldId -> text
  branch: {},       // screenId -> optionId
  showResults: false
};

var root = document.getElementById('app');
// Exposed so the editor preview (and debugging) can inspect learner state.
window.__STATE__ = state;

// ------------------------------------------------------------ narration audio
// One element for the whole course, kept outside #app so that re-rendering a
// screen (opening a tab, submitting an answer) does not restart playback.
var voEl = document.createElement('audio');
voEl.preload = 'metadata';
voEl.setAttribute('aria-hidden', 'true');
document.body.appendChild(voEl);
var voScreenId = null;
// A single learner-facing preference: narration plays, or it doesn't. The
// author's "start automatically" setting only chooses which state this opens
// in — the learner can always flip it with the volume button.
var voOn = settings.autoplayNarration !== false;
// Browsers refuse to start audio until the learner has interacted with the
// page, so the first screen's narration waits for that first click/keydown
// anywhere, then resumes whatever screen is current at that moment.
var hasGesture = false;
function armGesture() {
  if (hasGesture) return;
  hasGesture = true;
  if (voOn && voScreenId && voEl.paused) {
    var p = voEl.play();
    if (p && p.catch) p.catch(function () {});
  }
}
document.addEventListener('click', armGesture, true);
document.addEventListener('keydown', armGesture, true);

function voUrl(s) {
  return s && s.audio ? COURSE.assets[s.audio] || '' : '';
}

// ---------------------------------------------------------------- helpers
function esc(s) {
  return String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function byId(id) {
  for (var i = 0; i < all.length; i++) if (all[i].id === id) return all[i];
  return null;
}
function flowIndex(id) {
  for (var i = 0; i < flow.length; i++) if (flow[i].id === id) return i;
  return -1;
}
function current() { return byId(state.screenId); }
function allIndex(id) {
  for (var i = 0; i < all.length; i++) if (all[i].id === id) return i;
  return -1;
}
function isOffFlow() { return !state.showResults && flowIndex(state.screenId) < 0; }

/**
 * Position shown in the counter and progress bar.
 *
 * Branch outcome screens are deliberately absent from the linear flow, so
 * flowIndex() reports -1 for them. Left alone that renders "0 / N" with no
 * progress segment lit. An outcome belongs, visually, to the branch screen
 * that led to it, so borrow that screen's position.
 */
function displayIndex() {
  if (state.showResults) return flow.length;
  var idx = flowIndex(state.screenId);
  if (idx >= 0) return idx;
  for (var j = allIndex(state.screenId) - 1; j >= 0; j--) {
    var k = flowIndex(all[j].id);
    if (k >= 0) return k;
  }
  return 0;
}

// --------------------------------------------------------------- scoring
function scorePercent() {
  if (!gradedTotal) return 100;
  var total = 0;
  for (var i = 0; i < all.length; i++) {
    var qs = all[i].questions;
    for (var j = 0; j < qs.length; j++) {
      var q = qs[j];
      if (!q.graded || !answerable(q)) continue;
      var ans = state.answers[q.id];
      if (earned(q, ans)) total += q.weight;
    }
  }
  return Math.round((total / gradedTotal) * 100);
}
function passed() { return scorePercent() >= settings.passingScore; }

// ------------------------------------------------------------ completion
function screenComplete(s) {
  if (!s.gateContinue) return true;
  var k;
  for (k = 0; k < s.questions.length; k++) {
    if (!answerable(s.questions[k])) continue;
    var ans = state.answers[s.questions[k].id];
    if (!ans || !ans.locked) return false;
  }
  if (s.tabs.length) {
    var seen = state.tabs[s.id] || {};
    for (k = 0; k < s.tabs.length; k++) if (!seen[s.tabs[k].id]) return false;
  }
  if (s.branchOptions.length && !state.branch[s.id]) return false;
  return true;
}

// ------------------------------------------------------------- rendering
function renderBlocks(blocks) {
  var html = '';
  var listOpen = false;
  for (var i = 0; i < blocks.length; i++) {
    var bl = blocks[i];
    if (bl.kind === 'bullet') {
      if (!listOpen) { html += '<ul class="blocks">'; listOpen = true; }
      html += '<li>' + esc(bl.text) + '</li>';
      continue;
    }
    if (listOpen) { html += '</ul>'; listOpen = false; }
    if (bl.kind === 'image') {
      var url = bl.assetId ? COURSE.assets[bl.assetId] : '';
      if (url) {
        html += '<figure class="block-image size-' + esc(bl.size || 'full') + '">' +
          '<img src="' + esc(url) + '" alt="' + esc(bl.alt || '') + '">' +
          (bl.text ? '<figcaption>' + esc(bl.text) + '</figcaption>' : '') +
          '</figure>';
      } else {
        // No file attached yet. Visible in preview so the author can see what
        // the storyboard asked for and what is still missing.
        html += '<div class="image-placeholder"><span class="ip-icon" aria-hidden="true">\\u25A3</span>' +
          '<span>' + esc(bl.text || 'Image') + '</span></div>';
      }
      continue;
    }
    if (bl.kind === 'subheading') html += '<div class="block-subheading">' + esc(bl.text) + '</div>';
    else if (bl.kind === 'heading') html += '<h3 class="screen-heading">' + esc(bl.text) + '</h3>';
    else if (bl.kind === 'button') {
      var act = bl.action && bl.action.kind && bl.action.kind !== 'none' ? bl.action : null;
      if (act) {
        // A wired button is one control carrying the whole label, so a
        // storyboard placeholder that named two buttons on one line stays one
        // button until the author splits it in the editor. Guessing which half
        // the action belonged to would be worse than showing it as authored.
        html += '<button type="button" class="block-button is-live" data-act="' +
          esc(act.kind) + '" data-target="' + esc(act.target || '') + '"' +
          (act.newTab === false ? '' : ' data-newtab="1"') + '>' +
          esc(String(bl.text).replace(/\\s*\\|\\s*/g, ' / ')) + '</button>';
      } else {
        var labels = String(bl.text).split('|');
        for (var m = 0; m < labels.length; m++) {
          html += '<span class="block-button">' + esc(labels[m].trim()) + '</span>';
        }
      }
    } else html += '<p class="block-paragraph">' + esc(bl.text) + '</p>';
  }
  if (listOpen) html += '</ul>';
  return html;
}

function renderImages(s) {
  var html = '';
  for (var i = 0; i < s.images.length; i++) {
    var file = COURSE.assets[s.images[i]];
    if (file) html += '<img class="screen-image" src="' + esc(file) + '" alt="">';
  }
  return html;
}

/** A choice's consequence timeline and the rule behind it (simulation mode). */
function renderConsequences(c) {
  if (!c) return '';
  var html = '';
  var cons = c.consequences || [];
  if (cons.length) {
    html += '<ol class="timeline">';
    for (var i = 0; i < cons.length; i++) {
      html += '<li><span class="tl-when">' + esc(cons[i].when || '') + '</span>' +
        '<span class="tl-text">' + esc(cons[i].text) + '</span></li>';
    }
    html += '</ol>';
  }
  if (c.rule) html += '<p class="tl-rule"><span>Rule</span> ' + esc(c.rule) + '</p>';
  return html;
}

function renderQuestion(q, idx) {
  var ans = state.answers[q.id];
  var locked = ans && ans.locked;
  var html = '<div class="question" data-q="' + esc(q.id) + '">';
  html += '<p class="block-paragraph"><strong>' + esc(q.prompt) + '</strong></p>';
  if (!answerable(q)) {
    // Visible in preview so the author notices, harmless in a real course
    // because such a question neither gates nor scores.
    html += '<p class="q-unfinished">No answer options were set for this question yet.</p></div>';
    return html;
  }
  html += '<ul class="options" role="radiogroup" aria-label="' + esc(q.prompt) + '">';
  for (var i = 0; i < q.choices.length; i++) {
    var c = q.choices[i];
    var picked = ans && ans.choiceId === c.id;
    var tried = !!(q.retry && ans && ans.tried && ans.tried.indexOf(c.id) >= 0);
    var cls = 'option';
    if (locked && c.correct) cls += ' is-correct';
    if (locked && picked && !c.correct) cls += ' is-wrong';
    if (tried && !locked) cls += ' is-tried';
    html += '<li><button type="button" class="' + cls + '" role="radio" data-choice="' + esc(c.id) + '"' +
      ' aria-checked="' + (picked ? 'true' : 'false') + '"' + (locked || tried ? ' disabled' : '') +
      (tried ? ' aria-label="' + esc(c.text) + ' (already tried)"' : '') + '>' +
      '<span class="marker" aria-hidden="true"></span>' +
      '<span class="letter" aria-hidden="true">' + String.fromCharCode(65 + i) + '</span>' +
      '<span class="opt-text">' + esc(c.text) + '</span></button></li>';
  }
  html += '</ul>';
  if (!locked) {
    html += '<p style="margin-top:14px"><button type="button" class="btn btn-primary q-submit" disabled>Submit</button></p>';
  }
  if (ans && ans.showFeedback) {
    var ok = ans.correct;
    var text = ok ? q.feedbackCorrect : q.feedbackIncorrect;
    var picked2 = null;
    for (var p = 0; p < q.choices.length; p++) if (q.choices[p].id === ans.choiceId) picked2 = q.choices[p];
    if (picked2 && picked2.feedback) text = picked2.feedback;
    var label = ok ? (q.labelCorrect || 'Correct') : (q.labelIncorrect || 'Not quite');
    if (!/[.!?:]$/.test(label)) label += '.';
    html += '<div class="feedback ' + (ok ? 'correct' : 'incorrect') + '" role="status">' +
      '<span class="fb-icon" aria-hidden="true">' + (ok ? '\\u2713' : '\\u2715') + '</span>' +
      '<div><strong>' + esc(label) + '</strong> ' + esc(text) + renderConsequences(picked2) +
      (q.retry && !ok && !locked ? '<p class="fb-retry">Choose another option.</p>' : '') +
      '</div></div>';
  }
  html += '</div>';
  return html;
}

/**
 * A knowledge check renders every imported question in one screen. This makes
 * it clear that no question has been omitted and lets learners answer in an
 * order that works for them. Each question retains its own Submit and feedback.
 */
function renderQuiz(s) {
  var qs = s.questions;
  if (qs.length === 0) return '';
  var html = qs.length > 1
    ? '<p class="qcount">' + qs.length + ' questions</p>'
    : '';
  for (var i = 0; i < qs.length; i++) html += renderQuestion(qs[i], i);
  return html;
}

function renderTabs(s) {
  var seen = state.tabs[s.id] || {};
  var activeId = s._activeTab || s.tabs[0].id;
  var html = '<div class="tabbar" role="tablist">';
  var count = 0, i;
  for (i = 0; i < s.tabs.length; i++) {
    var t = s.tabs[i];
    if (seen[t.id]) count++;
    html += '<button type="button" class="tab" role="tab" data-tab="' + esc(t.id) + '"' +
      ' aria-selected="' + (t.id === activeId ? 'true' : 'false') + '">' + esc(t.label) +
      (seen[t.id] ? '<span class="seen" aria-label="viewed">\\u2713</span>' : '') + '</button>';
  }
  html += '</div>';
  var active = null;
  for (i = 0; i < s.tabs.length; i++) if (s.tabs[i].id === activeId) active = s.tabs[i];
  if (active) {
    html += '<div class="tabpanel" role="tabpanel"><h4>' + esc(active.label) + '</h4>' +
      '<p class="block-paragraph">' + esc(active.body) + '</p></div>';
  }
  html += '<p class="tabcount">Explored ' + count + ' of ' + s.tabs.length + '</p>';
  return html;
}

function renderBranch(s) {
  var chosen = state.branch[s.id];
  var html = '<div class="branch-cards">';
  for (var i = 0; i < s.branchOptions.length; i++) {
    var o = s.branchOptions[i];
    html += '<button type="button" class="branch-card" data-branch="' + esc(o.id) + '"' +
      (chosen === o.id ? ' style="border-left-color:var(--primary)"' : '') + '>' +
      '<span class="path-label">' + esc(o.label) + '</span>' +
      '<span class="path-text">' + esc(o.text) + '</span></button>';
  }
  html += '</div>';
  return html;
}

function renderFields(s) {
  var html = '';
  for (var i = 0; i < s.fields.length; i++) {
    var f = s.fields[i];
    var val = state.reflections[f.id] || '';
    html += '<div class="field"><label for="fld-' + esc(f.id) + '">' + esc(f.prompt) + '</label>' +
      '<textarea id="fld-' + esc(f.id) + '" data-field="' + esc(f.id) + '" placeholder="' +
      esc(f.placeholder) + '">' + esc(val) + '</textarea></div>';
  }
  return html;
}

/**
 * The voice-over is the primary form of the narration; the script is its text
 * alternative.
 *
 * There is no separate Play control: narration either plays or it doesn't, so
 * the only affordance next to it is one volume toggle, and audio auto-starts
 * on every narrated screen unless the learner has turned it off.
 *
 * Narration is heard, not read — on-screen text is what the storyboard put on
 * the screen, captions are the real-time alternative for the audio, and the
 * transcript is the accessibility fallback behind both: available on request,
 * not competing with the screen's actual content for attention. So the
 * transcript is reached with an explicit Transcript button, not printed inline
 * as body copy, and only exists at all where there is audio for it to be an
 * alternative *to* — with no voice-over attached, the script is production
 * metadata nobody has recorded yet, and printing it as if it were narration
 * that already exists is exactly what §26 rules out.
 */
function renderNarration(s) {
  var url = voUrl(s);
  var html = '';

  if (url) {
    html += '<div class="vo" data-vo="1">' +
      '<button type="button" class="vo-volume' + (voOn ? '' : ' is-muted') + '" id="vovolume"' +
        ' aria-pressed="' + (voOn ? 'false' : 'true') + '"' +
        ' aria-label="' + (voOn ? 'Turn narration off' : 'Turn narration on') + '">' +
        '<span class="vo-icon" aria-hidden="true">' + (voOn ? '\\uD83D\\uDD0A' : '\\uD83D\\uDD07') + '</span>' +
      '</button>' +
      '<span class="vo-label">Narration</span>' +
      (s.narration
        ? '<button type="button" class="transcript-btn" id="transcriptbtn"' +
          ' aria-expanded="' + (settings.showTranscript ? 'true' : 'false') + '">Transcript</button>'
        : '') +
    '</div>';
  }

  if (!s.narration || !url) return html;

  html += '<div class="transcript' + (settings.showTranscript ? '' : ' is-collapsed') + '" id="transcriptpanel">' +
    '<p>' + esc(s.narration) + '</p></div>';
  return html;
}

/** The Transcript button reveals the panel plainly — a toggle, not a disclosure triangle. */
function wireTranscript() {
  var btn = document.getElementById('transcriptbtn');
  var panel = document.getElementById('transcriptpanel');
  if (!btn || !panel) return;
  btn.onclick = function () {
    var opening = panel.className.indexOf('is-collapsed') >= 0;
    panel.className = 'transcript' + (opening ? '' : ' is-collapsed');
    btn.setAttribute('aria-expanded', opening ? 'true' : 'false');
  };
}

/**
 * Captions, run as a subtitle overlay along the bottom of the stage — plain
 * running text, not a labelled "CC" control. Rendered empty and filled as the
 * audio plays, so switching cue does not rebuild the screen — a re-render
 * would restart the very audio it is captioning. Absent entirely when the
 * screen has no captions.
 */
function renderCaptionBar(s) {
  if (!voUrl(s) || !s.captions || s.captions.length === 0) return '';
  return '<div class="cc-overlay" id="ccbar"><p class="cc-text" id="cctext" role="status" aria-live="polite"></p></div>';
}

/** Which cue covers this moment, or -1 between cues. */
function captionAt(s, t) {
  for (var i = 0; i < s.captions.length; i++) {
    if (t >= s.captions[i].start && t < s.captions[i].end) return i;
  }
  return -1;
}

function wireCaptions(s) {
  var out = document.getElementById('cctext');
  if (!out) return;

  function paint() {
    var i = captionAt(s, voEl.currentTime);
    out.textContent = i >= 0 ? s.captions[i].text : '';
  }

  // timeupdate fires ~4x a second, which is enough for reading and far cheaper
  // than a rAF loop that would run even while the audio is paused.
  voEl.ontimeupdate = paint;
  voEl.onseeked = paint;
  paint();
}

function paintVolume() {
  var b = document.getElementById('vovolume');
  if (!b) return;
  b.className = 'vo-volume' + (voOn ? '' : ' is-muted');
  b.setAttribute('aria-pressed', voOn ? 'false' : 'true');
  b.setAttribute('aria-label', voOn ? 'Turn narration off' : 'Turn narration on');
  var icon = b.querySelector('.vo-icon');
  if (icon) icon.innerHTML = voOn ? '\\uD83D\\uDD0A' : '\\uD83D\\uDD07';
}

function wireNarration(s) {
  var url = voUrl(s);
  var btn = document.getElementById('vovolume');

  if (!url) {
    // Leaving a narrated screen for a silent one must stop the audio.
    if (voScreenId !== null) { voEl.pause(); voScreenId = null; }
    return;
  }

  // Only reload when the screen actually changed; re-rendering the same screen
  // (tabs, answer feedback) must not restart the voice-over.
  if (voScreenId !== s.id) {
    voEl.pause();
    voEl.src = url;
    voEl.currentTime = 0;
    voScreenId = s.id;
    if (voOn && hasGesture) {
      var attempt = voEl.play();
      if (attempt && attempt.catch) attempt.catch(function () { /* blocked until a gesture arrives */ });
    }
  }

  if (btn) {
    btn.onclick = function () {
      voOn = !voOn;
      if (voOn) {
        hasGesture = true;
        var p = voEl.play();
        if (p && p.catch) p.catch(function () {});
      } else {
        voEl.pause();
      }
      paintVolume();
    };
  }
}

function renderResults() {
  var pct = scorePercent();
  var ok = passed();
  var html = '<span class="badge">Results</span><h2 class="screen-title">Your Results</h2>';
  html += '<div class="results" style="margin-top:22px"><div class="score">' + pct + '%</div>' +
    '<div class="verdict ' + (ok ? 'pass' : 'fail') + '">' +
    (ok ? '\\u2713 Passed' : '\\u2715 Not yet passed') + '</div>' +
    '<p class="block-paragraph" style="margin-top:10px">Passing score: ' + settings.passingScore + '%</p></div>';
  html += '<div class="block-subheading">Question review</div><ul class="blocks">';
  for (var i = 0; i < all.length; i++) {
    for (var j = 0; j < all[i].questions.length; j++) {
      var q = all[i].questions[j];
      if (!q.graded || !answerable(q)) continue;
      var ans = state.answers[q.id];
      var mark = earned(q, ans) ? '\\u2713' : '\\u2715';
      // Name the screen too: simulation cases often share one prompt ("What do you do?").
      var label = all[i].title && all[i].title !== q.prompt ? all[i].title + ' \u2014 ' + q.prompt : q.prompt;
      html += '<li>' + mark + ' ' + esc(label) + '</li>';
    }
  }
  html += '</ul>';
  if (!ok) {
    html += '<p style="margin-top:16px"><button type="button" class="btn btn-ghost" id="retry">Review and try again</button></p>';
  }
  return html;
}

function renderNothing() {
  root.innerHTML =
    '<div class="topbar"><h1>' + esc(settings.title) + '</h1></div>' +
    '<div class="stage" id="stage" tabindex="-1"><div class="screen">' +
      '<h2 class="screen-title">Nothing to show</h2>' +
      '<p class="block-paragraph">This course has no published screens yet.</p>' +
    '</div></div>';
}

function render() {
  var s = state.showResults ? null : current();
  // A course with nothing publishable (every screen excluded, or a deck that is
  // all branch outcomes) must still say so rather than leave a white page.
  if (!s && !state.showResults) { renderNothing(); return; }

  state.visited[state.showResults ? '__results' : s.id] = true;

  var dark = !state.showResults && s.dark;
  var isDivider = !state.showResults && s.kind === 'section';
  var body = '';

  if (state.showResults) {
    body = renderResults();
  } else if (isDivider) {
    body = '<div class="divider-screen">' +
      (s.badge ? '<div class="kicker">' + esc(s.badge) + '</div>' : '') +
      '<h2 class="screen-title">' + esc(s.title) + '</h2>' +
      (s.blocks.length ? '<div class="lede">' + renderBlocks(s.blocks) + '</div>' : '') + '</div>';
  } else {
    body += s.badge ? '<span class="badge">' + esc(s.badge) + '</span>' : '';
    body += '<h2 class="screen-title">' + esc(s.title) + '</h2>';
    if (s.heading) body += '<h3 class="screen-heading">' + esc(s.heading) + '</h3>';
    body += renderImages(s);
    body += renderBlocks(s.blocks);
    body += renderQuiz(s);
    if (s.tabs.length) body += renderTabs(s);
    if (s.branchOptions.length) body += renderBranch(s);
    if (s.fields.length) body += renderFields(s);
    body += renderNarration(s);
  }

  // Rendered as a sibling of .screen, not inside it, so the caption overlay
  // pins to the bottom of the visible stage rather than scrolling away with
  // the body copy above it.
  var captionHtml = state.showResults ? '' : renderCaptionBar(s);

  var idx = displayIndex();
  var total = flow.length + (hasResults ? 1 : 0);

  var segs = '';
  for (var t = 0; t < total; t++) {
    var cls = t < idx ? 'seg done' : (t === idx ? 'seg current' : 'seg');
    segs += '<div class="' + cls + '"></div>';
  }

  // Off-flow screens are always reachable backwards — goBack() returns the
  // learner to the branch they came from.
  var canBack = idx > 0 || isOffFlow();
  var complete = state.showResults ? true : screenComplete(s);
  var lastScreen = state.showResults || (nextFlowScreen() === null && !hasResults);

  var hasResources = COURSE.resources && COURSE.resources.length > 0;

  root.innerHTML =
    '<div class="topbar">' +
      '<button type="button" class="iconbtn" id="menubtn" aria-label="Course menu">\\u2630 Menu</button>' +
      (hasResources
        ? '<button type="button" class="iconbtn" id="resbtn" aria-label="Course resources">\\uD83D\\uDCCE Resources</button>'
        : '') +
      '<h1>' + esc(settings.title) + '</h1><div class="spacer"></div>' +
      '<span style="font-size:13px;opacity:.85">' + (idx + 1) + ' / ' + total + '</span>' +
    '</div>' +
    (settings.showProgressBar ? '<div class="progress">' + segs + '</div>' : '') +
    '<div class="stage' + (dark ? ' dark' : '') + '" id="stage" tabindex="-1">' +
      '<div class="screen">' + body + '</div>' +
      captionHtml +
    '</div>' +
    '<div class="navbar">' +
      '<button type="button" class="btn btn-ghost" id="prev"' + (canBack ? '' : ' disabled') + '>Back</button>' +
      '<div class="spacer"></div>' +
      (complete ? '' : '<span class="locknote">Complete this activity to continue</span>') +
      '<button type="button" class="btn btn-primary" id="next"' +
        (complete ? '' : ' disabled') + '>' +
        (lastScreen ? 'Finish' : 'Continue') + '</button>' +
    '</div>' +
    '<div class="menu" id="menu"><div class="menu-inner"><h2>Course menu</h2><ol id="menulist"></ol></div></div>' +
    (hasResources
      ? '<div class="menu" id="resmenu"><div class="menu-inner"><h2>Resources</h2><ul id="reslist"></ul></div></div>'
      : '');

  wire(s);
  wireNarration(s);
  wireTranscript();
  wireCaptions(s);
  document.getElementById('stage').focus();
  persist();
}

// ---------------------------------------------------------------- events
function wire(s) {
  var stage = document.getElementById('stage');

  document.getElementById('prev').onclick = goBack;
  document.getElementById('next').onclick = goNext;
  document.getElementById('menubtn').onclick = openMenu;

  var resbtn = document.getElementById('resbtn');
  if (resbtn) resbtn.onclick = openResources;

  wireBlockButtons(stage);

  var retry = document.getElementById('retry');
  if (retry) retry.onclick = function () {
    state.showResults = false;
    if (flow.length) state.screenId = flow[0].id;
    render();
  };

  if (!s) return;

  // answer options
  var opts = stage.querySelectorAll('.option');
  for (var i = 0; i < opts.length; i++) {
    opts[i].onclick = function () {
      if (this.disabled) return;
      var wrap = this.closest('.question');
      var qid = wrap.getAttribute('data-q');
      var siblings = wrap.querySelectorAll('.option');
      for (var k = 0; k < siblings.length; k++) siblings[k].setAttribute('aria-checked', 'false');
      this.setAttribute('aria-checked', 'true');
      var prev = state.answers[qid] || {};
      state.answers[qid] = {
        choiceId: this.getAttribute('data-choice'),
        correct: false, locked: false, showFeedback: false,
        attempts: prev.attempts || 0
      };
      if (prev.first !== undefined) state.answers[qid].first = prev.first;
      if (prev.tried) state.answers[qid].tried = prev.tried;
      var btn = wrap.querySelector('.q-submit');
      if (btn) btn.disabled = false;
    };
  }

  var subs = stage.querySelectorAll('.q-submit');
  for (var j = 0; j < subs.length; j++) {
    subs[j].onclick = function () {
      var wrap = this.closest('.question');
      submitQuestion(s, wrap.getAttribute('data-q'));
    };
  }

  // tabs
  var tabs = stage.querySelectorAll('.tab');
  for (var t = 0; t < tabs.length; t++) {
    tabs[t].onclick = function () {
      var id = this.getAttribute('data-tab');
      s._activeTab = id;
      if (!state.tabs[s.id]) state.tabs[s.id] = {};
      state.tabs[s.id][id] = true;
      render();
    };
  }

  // branch cards
  var cards = stage.querySelectorAll('.branch-card');
  for (var c = 0; c < cards.length; c++) {
    cards[c].onclick = function () {
      var oid = this.getAttribute('data-branch');
      state.branch[s.id] = oid;
      var opt = null;
      for (var k = 0; k < s.branchOptions.length; k++) {
        if (s.branchOptions[k].id === oid) opt = s.branchOptions[k];
      }
      if (S) S.recordChoice(s.id, s.title, opt ? opt.label : oid);
      if (opt && opt.targetScreenId && byId(opt.targetScreenId)) {
        state.screenId = opt.targetScreenId;
        render();
      } else {
        goNext();
      }
    };
  }

  // reflection fields
  var areas = stage.querySelectorAll('textarea[data-field]');
  for (var f = 0; f < areas.length; f++) {
    areas[f].oninput = function () {
      state.reflections[this.getAttribute('data-field')] = this.value;
    };
    areas[f].onblur = persist;
  }
}

function submitQuestion(s, qid) {
  var q = null;
  for (var i = 0; i < s.questions.length; i++) {
    if (s.questions[i].id === qid) q = s.questions[i];
  }
  if (!q) return;
  var ans = state.answers[qid];
  if (!ans || !ans.choiceId) return;

  var chosen = null;
  var hasKey = false;
  for (var c = 0; c < q.choices.length; c++) {
    if (q.choices[c].id === ans.choiceId) chosen = q.choices[c];
    if (q.choices[c].correct) hasKey = true;
  }
  var correct = !!(chosen && chosen.correct);
  ans.attempts = (ans.attempts || 0) + 1;
  ans.correct = correct;
  ans.showFeedback = true;
  var firstTry = ans.first === undefined;
  if (firstTry) ans.first = correct;
  if (!correct && chosen) {
    ans.tried = ans.tried || [];
    if (ans.tried.indexOf(chosen.id) < 0) ans.tried.push(chosen.id);
  }

  if (q.retry) {
    // Simulation mode: keep going until the right action is found; the LMS
    // records the first attempt, because that is what gets scored.
    ans.locked = correct || !hasKey;
    if (S && firstTry) S.recordInteraction(q, chosen ? chosen.text : '', correct);
    if (S && ans.locked) S.setScore(scorePercent(), passed());
    render();
    return;
  }
  // Lock on a correct answer, or once attempts run out (0 = unlimited).
  // A question with no correct answer marked can never be answered correctly,
  // so it must lock on the first attempt — otherwise unlimited attempts plus a
  // gated screen strands the learner with no way forward.
  ans.locked = correct || !hasKey || (q.attempts > 0 && ans.attempts >= q.attempts);

  if (S && ans.locked) {
    S.recordInteraction(q, chosen ? chosen.text : '', correct);
    S.setScore(scorePercent(), passed());
  }
  render();
}

function nextFlowScreen() {
  var s = current();
  if (s && s.kind === 'branchOutcome') {
    // Converge: continue at the first non-outcome screen after this one.
    var pos = -1;
    for (var i = 0; i < all.length; i++) if (all[i].id === s.id) pos = i;
    for (var j = pos + 1; j < all.length; j++) {
      if (all[j].kind !== 'branchOutcome') return all[j].id;
    }
    return null;
  }
  var idx = flowIndex(state.screenId);
  if (idx < 0 || idx + 1 >= flow.length) return null;
  return flow[idx + 1].id;
}

/**
 * Links the player will follow. Mirrors the check the editor and the project
 * loader apply, because course.js is a plain file that can be hand-edited after
 * export — and this is the last gate before a URL reaches the page.
 */
function safeHref(url) {
  return /^(https?:\\/\\/|mailto:)/i.test(String(url || '').trim());
}

/**
 * Author-configured buttons in the body copy.
 *
 * 'next' goes through goNext() rather than jumping directly, so a button on a
 * gated screen obeys the same completion rule the Continue button does —
 * otherwise any screen with a button would hand the learner a way past its own
 * knowledge check.
 */
function wireBlockButtons(stage) {
  if (!stage) return;
  var btns = stage.querySelectorAll('button.block-button.is-live');
  for (var i = 0; i < btns.length; i++) {
    (function (b) {
      b.onclick = function () {
        var act = b.getAttribute('data-act');
        var target = b.getAttribute('data-target') || '';
        if (act === 'next') { goNext(); return; }
        if (act === 'prev') { goBack(); return; }
        if (act === 'goto') {
          for (var k = 0; k < all.length; k++) {
            if (all[k].id === target) { state.screenId = target; state.showResults = false; render(); return; }
          }
          return;
        }
        if (act === 'url' && safeHref(target)) {
          if (b.getAttribute('data-newtab')) {
            // noopener so the opened page cannot reach back into the SCO and
            // drive the LMS session through window.opener.
            window.open(target, '_blank', 'noopener,noreferrer');
          } else {
            window.location.href = target;
          }
        }
      };
    })(btns[i]);
  }
}

function goNext() {
  if (state.showResults) { finish(); return; }
  var s = current();
  if (!screenComplete(s)) return;
  var nid = nextFlowScreen();
  if (nid) { state.screenId = nid; render(); return; }
  if (hasResults) { state.showResults = true; render(); return; }
  finish();
}

function goBack() {
  if (state.showResults) {
    state.showResults = false;
    if (flow.length) state.screenId = flow[flow.length - 1].id;
    render();
    return;
  }
  var s = current();
  if (s && flowIndex(s.id) < 0) {
    // Off the linear flow (a branch outcome): go back to the branch that led
    // here, falling back to the nearest preceding screen that is in the flow.
    for (var i = 0; i < all.length; i++) {
      if (all[i].kind === 'branch' && state.branch[all[i].id]) { state.screenId = all[i].id; render(); return; }
    }
    for (var j = allIndex(s.id) - 1; j >= 0; j--) {
      if (flowIndex(all[j].id) >= 0) { state.screenId = all[j].id; render(); return; }
    }
    return;
  }
  var idx = flowIndex(state.screenId);
  if (idx > 0) { state.screenId = flow[idx - 1].id; render(); }
}

function openMenu() {
  var menu = document.getElementById('menu');
  var list = document.getElementById('menulist');
  var html = '';
  for (var i = 0; i < flow.length; i++) {
    var s = flow[i];
    var reachable = settings.allowFreeNavigation || state.visited[s.id];
    html += '<li><button type="button" data-goto="' + esc(s.id) + '"' + (reachable ? '' : ' disabled') + '>' +
      '<span class="num">' + esc(s.number) + '</span><span>' + esc(s.title) + '</span>' +
      (state.visited[s.id] ? '<span class="tick">\\u2713</span>' : '') + '</button></li>';
  }
  list.innerHTML = html;
  var btns = list.querySelectorAll('button');
  for (var b = 0; b < btns.length; b++) {
    btns[b].onclick = function () {
      if (this.disabled) return;
      state.screenId = this.getAttribute('data-goto');
      state.showResults = false;
      menu.classList.remove('open');
      render();
    };
  }
  menu.classList.add('open');
  menu.onclick = function (e) { if (e.target === menu) menu.classList.remove('open'); };
}

/**
 * Reference materials the author attached at the course level — handouts,
 * job aids, policy docs. Independent of the linear flow: available from any
 * screen, not gated by progress.
 */
function openResources() {
  var panel = document.getElementById('resmenu');
  if (!panel) return;
  var list = document.getElementById('reslist');
  var resources = COURSE.resources || [];
  var html = '';
  for (var i = 0; i < resources.length; i++) {
    var r = resources[i];
    var url = COURSE.assets[r.assetId];
    if (!url) continue;
    html += '<li><a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer" download="' +
      esc(r.fileName) + '">' +
      '<span class="res-icon" aria-hidden="true">\\uD83D\\uDCC4</span>' +
      '<span class="res-name">' + esc(r.title || r.fileName) + '</span></a></li>';
  }
  list.innerHTML = html || '<li class="res-empty">No resources yet.</li>';
  panel.classList.add('open');
  panel.onclick = function (e) { if (e.target === panel) panel.classList.remove('open'); };
}

// ------------------------------------------------------------ persistence
function persist() {
  if (!S) return;
  S.setLocation(state.showResults ? '__results' : state.screenId);
  S.setSuspend(state);
  if (gradedTotal) S.setScore(scorePercent(), passed());
  S.commit();
}

function finish() {
  if (S) {
    S.setScore(gradedTotal ? scorePercent() : 100, gradedTotal ? passed() : true);
    // A course with no assessment reports "completed"; passed/failed is only
    // meaningful where there is a mastery score to judge against.
    S.complete(gradedTotal > 0, gradedTotal ? passed() : true);
    S.commit();
  }
  var stage = document.getElementById('stage');
  if (stage) {
    stage.innerHTML = '<div class="screen" style="text-align:center;padding-top:60px">' +
      '<h2 class="screen-title">Course complete</h2>' +
      '<p class="block-paragraph">You can close this window.</p></div>';
  }
}

// ------------------------------------------------------------------ boot
function restore() {
  if (!S) return;
  var saved = S.getSuspend();
  if (saved) {
    if (saved.answers) state.answers = saved.answers;
    if (saved.tabs) state.tabs = saved.tabs;
    if (saved.branch) state.branch = saved.branch;
    if (saved.visited) state.visited = saved.visited;
    if (saved.reflections) state.reflections = saved.reflections;
  }
  var loc = S.getLocation();
  if (loc === '__results' && hasResults) state.showResults = true;
  else if (loc && byId(loc)) state.screenId = loc;
}

// The editor preview opens straight to the screen being edited.
if (window.__START_AT__) {
  if (window.__START_AT__ === '__results' && hasResults) state.showResults = true;
  else if (byId(window.__START_AT__)) state.screenId = window.__START_AT__;
}

document.addEventListener('keydown', function (e) {
  if (e.key === 'Escape') {
    var m = document.getElementById('menu');
    if (m) m.classList.remove('open');
  }
});
window.addEventListener('beforeunload', function () { if (S) S.terminate(); });

if (S) S.init();
restore();
render();
})();
`;
}
