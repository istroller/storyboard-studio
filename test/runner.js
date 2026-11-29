/* eslint-disable */
/**
 * Drives every generated course scenario inside an iframe and records
 * assertions. Results land on window.__RESULTS__ for the test driver to read.
 */
(function () {
  var results = [];
  var groupName = '';
  var logEl = document.getElementById('log');
  var frame = document.getElementById('frame');

  function group(n) { groupName = n; }
  function check(name, ok, detail) {
    results.push({ name: groupName + ' :: ' + name, ok: !!ok, detail: detail || '' });
  }
  function eq(name, actual, expected) {
    var a = JSON.stringify(actual), e = JSON.stringify(expected);
    check(name, a === e, a === e ? '' : 'expected ' + e + ', got ' + a);
  }

  function load(name) {
    return new Promise(function (resolve, reject) {
      var t = setTimeout(function () { reject(new Error('timeout loading ' + name)); }, 8000);
      frame.onload = function () {
        clearTimeout(t);
        // give the player's synchronous boot a tick to finish
        setTimeout(function () { resolve(frame.contentDocument); }, 30);
      };
      frame.src = name + '.html?cachebust=' + Math.random();
    });
  }

  // ---- DOM helpers operating on the scenario document ---------------------
  function D() { return frame.contentDocument; }
  function W() { return frame.contentWindow; }
  function $(sel) { return D().querySelector(sel); }
  function $$(sel) { return Array.prototype.slice.call(D().querySelectorAll(sel)); }
  function text(sel) { var el = $(sel); return el ? el.textContent.trim() : null; }
  /** Visible text only — body.textContent would also include <script> payloads. */
  function visibleText() {
    var el = D().getElementById('app');
    return el ? el.innerText || el.textContent : '';
  }
  function title() { return text('.screen-title'); }
  function nextBtn() { return D().getElementById('next'); }
  function backBtn() { return D().getElementById('prev'); }
  function counter() { return text('.topbar span'); }
  function click(el) { if (el) el.click(); }

  function run(name, fn, file) {
    return load(file || name).then(function () {
      group(name);
      return fn();
    }).catch(function (err) {
      check('scenario ran without throwing', false, String(err && err.message || err));
    });
  }

  var chain = Promise.resolve();
  /** `file` lets a scenario reuse another scenario's fixture under its own group name. */
  function scenario(name, fn, file) {
    chain = chain.then(function () { return run(name, fn, file); });
  }

  // =========================================================================
  scenario('linear', function () {
    eq('opens on the first screen', title(), 'One');
    check('Back is disabled on the first screen', backBtn().disabled);
    eq('counter shows 1 / 3', counter(), '1 / 3');
    eq('Continue is the label', nextBtn().textContent.trim(), 'Continue');
    click(nextBtn());
    eq('advances to screen two', title(), 'Two');
    check('Back is now enabled', !backBtn().disabled);
    click(nextBtn());
    eq('advances to screen three', title(), 'Three');
    eq('last screen says Finish', nextBtn().textContent.trim(), 'Finish');
    click(backBtn());
    eq('Back returns to screen two', title(), 'Two');
    click(nextBtn()); click(nextBtn());
    eq('Finish shows the completion screen', title(), 'Course complete');
  });

  scenario('single', function () {
    eq('counter is 1 / 1', counter(), '1 / 1');
    check('Back disabled', backBtn().disabled);
    eq('shows Finish immediately', nextBtn().textContent.trim(), 'Finish');
    check('Finish is not disabled', !nextBtn().disabled);
    click(nextBtn());
    eq('completes', title(), 'Course complete');
  });

  scenario('gateQuiz', function () {
    click(nextBtn());
    eq('on the quiz screen', title(), 'Quiz');
    check('Continue is blocked before answering', nextBtn().disabled);
    check('lock note is shown', !!$('.locknote'));
    var submit = $('.q-submit');
    check('Submit starts disabled', submit && submit.disabled);
    click($$('.option')[1]);                     // Bravo — wrong
    check('Submit enables after picking', !$('.q-submit').disabled);
    click($('.q-submit'));
    check('incorrect feedback shown', !!$('.feedback.incorrect'));
    check('options are locked after the only attempt', $$('.option').every(function (o) { return o.disabled; }));
    check('correct option is marked', !!$('.option.is-correct'));
    check('chosen wrong option is marked', !!$('.option.is-wrong'));
    check('Continue unlocks once the attempt is spent', !nextBtn().disabled);
    click(nextBtn());
    eq('reaches the last content screen', title(), 'End');
    click(nextBtn());
    eq('graded course shows Results', title(), 'Your Results');
    eq('score is 0%', text('.results .score'), '0%');
    check('verdict is a fail', !!$('.verdict.fail'));
    check('retry button offered', !!D().getElementById('retry'));
    click(D().getElementById('retry'));
    eq('retry returns to the first screen', title(), 'Intro');
  });

  scenario('gateUnlimited', function () {
    click(nextBtn());
    eq('on the quiz screen', title(), 'Quiz');
    // Answer wrong repeatedly; attempts is 0 (unlimited) so it never locks.
    for (var i = 0; i < 5; i++) {
      click($$('.option')[1]);
      click($('.q-submit'));
    }
    check('still retryable after 5 wrong attempts', !$$('.option')[0].disabled);
    // With a real answer key this is the intended "try until correct" gate.
    check('gate holds while the question is unanswered', nextBtn().disabled);
    click($$('.option')[0]);
    click($('.q-submit'));
    check('correct answer unlocks Continue', !nextBtn().disabled);
  });

  scenario('gateUnlimitedNoKey', function () {
    // Unlimited attempts on a question the storyboard never marked an answer
    // for: there is no correct choice to find, so the gate must not trap.
    click($$('.option')[0]);
    click($('.q-submit'));
    check('LEARNER IS NOT STUCK when no correct answer exists', !nextBtn().disabled,
      'Continue is permanently disabled — unanswerable question behind a gate');
    click(nextBtn());
    eq('can reach the next screen', title(), 'End');
  });

  scenario('noCorrect', function () {
    eq('on the quiz screen', title(), 'Quiz');
    click($$('.option')[0]);
    click($('.q-submit'));
    check('marked incorrect (no key exists)', !!$('.feedback.incorrect'));
    check('Continue still unlocks', !nextBtn().disabled);
    click(nextBtn());
    eq('can reach the end', title(), 'End');
    click(nextBtn());
    eq('results shown', title(), 'Your Results');
    eq('score 0%', text('.results .score'), '0%');
  });

  scenario('scoring', function () {
    eq('all questions are visible together', $$('.question').length, 2);
    eq('question count is shown', text('.qcount'), '2 questions');
    check('Continue is still locked', nextBtn().disabled);

    // First right.
    click($$('.question')[0].querySelectorAll('.option')[0]);
    click($$('.question')[0].querySelector('.q-submit'));
    check('first feedback shown', !!$$('.question')[0].querySelector('.feedback.correct'));
    eq('both questions remain visible after submitting', $$('.question').length, 2);

    // Second wrong.
    click($$('.question')[1].querySelectorAll('.option')[1]);
    click($$('.question')[1].querySelector('.q-submit'));
    check('second feedback shown', !!$$('.question')[1].querySelector('.feedback.incorrect'));
    check('Continue unlocked once both are answered', !nextBtn().disabled);
    click(nextBtn());
    click(nextBtn());
    eq('results shown', title(), 'Your Results');
    eq('one of two correct is 50%', text('.results .score'), '50%');
    check('50% under an 80% bar is a fail', !!$('.verdict.fail'));
    var review = $$('.blocks li').map(function (li) { return li.textContent.trim(); });
    eq('review lists both questions', review.length, 2);
    check('review marks one right and one wrong',
      review.filter(function (r) { return r.indexOf('✓') === 0; }).length === 1 &&
      review.filter(function (r) { return r.indexOf('✕') === 0; }).length === 1,
      JSON.stringify(review));
  });

  scenario('tabs', function () {
    eq('tab count starts at 0', text('.tabcount'), 'Explored 0 of 2');
    check('Continue blocked until all tabs are opened', nextBtn().disabled);
    click($$('.tab')[0]);
    eq('one explored', text('.tabcount'), 'Explored 1 of 2');
    check('still blocked with one tab left', nextBtn().disabled);
    check('panel shows the first tab body', text('.tabpanel').indexOf('Body one') >= 0);
    click($$('.tab')[1]);
    eq('both explored', text('.tabcount'), 'Explored 2 of 2');
    check('panel switched to the second body', text('.tabpanel').indexOf('Body two') >= 0);
    check('Continue unlocked', !nextBtn().disabled);
    click(nextBtn());
    eq('advances', title(), 'End');
  });

  scenario('branch', function () {
    click(nextBtn());
    eq('on the branch screen', title(), 'Decide');
    check('Continue blocked until a path is chosen', nextBtn().disabled);
    eq('two path cards', $$('.branch-card').length, 2);
    click($$('.branch-card')[0]);
    eq('jumps to outcome A', title(), 'Outcome A');

    // On an outcome screen the learner is off the linear flow. These are the
    // things that must still behave.
    var c = counter();
    check('counter is sane on an outcome screen', /^[1-9]/.test(c),
      'counter reads "' + c + '" — position 0 means the screen is not in the flow');
    check('a progress segment is marked current on an outcome screen',
      $$('.progress .seg.current').length === 1,
      $$('.progress .seg.current').length + ' current segments');
    check('BACK IS AVAILABLE ON A BRANCH OUTCOME SCREEN', !backBtn().disabled,
      'Back is disabled, so the learner cannot return to the decision');

    click(backBtn());
    eq('Back returns to the branch screen', title(), 'Decide');
    click($$('.branch-card')[1]);
    eq('choosing B jumps to outcome B', title(), 'Outcome B');
    click(nextBtn());
    eq('converges past the other outcome', title(), 'Converge');
  });

  scenario('branchNoTarget', function () {
    check('Continue blocked initially', nextBtn().disabled);
    click($$('.branch-card')[0]);
    eq('falls through to the next screen', title(), 'After');
  });

  scenario('reflection', function () {
    var ta = $('textarea[data-field]');
    check('textarea rendered', !!ta);
    eq('prompt shown', text('.field label'), 'What will you change?');
    ta.value = 'My answer here';
    ta.dispatchEvent(new (W().Event)('input', { bubbles: true }));
    eq('state captured', W().__STATE__.reflections.f1, 'My answer here');
    check('Continue not blocked by an ungated reflection', !nextBtn().disabled);
    click(nextBtn());
    click(backBtn());
    var ta2 = $('textarea[data-field]');
    eq('answer survives navigation', ta2.value, 'My answer here');
  });

  scenario('menuLocked', function () {
    click(D().getElementById('menubtn'));
    check('menu opens', $('.menu').className.indexOf('open') >= 0);
    var items = $$('#menulist button');
    eq('menu lists all three screens', items.length, 3);
    check('current screen is enabled', !items[0].disabled);
    check('unvisited screens are locked', items[1].disabled && items[2].disabled);
    // Escape closes it
    D().dispatchEvent(new (W().KeyboardEvent)('keydown', { key: 'Escape', bubbles: true }));
    check('Escape closes the menu', $('.menu').className.indexOf('open') < 0);
  });

  scenario('menuFree', function () {
    click(D().getElementById('menubtn'));
    var items = $$('#menulist button');
    check('all entries enabled with free navigation', items.every(function (b) { return !b.disabled; }));
    click(items[2]);
    eq('jumps straight to screen three', title(), 'Three');
    check('menu closed after jumping', $('.menu').className.indexOf('open') < 0);
  });

  scenario('empty', function () {
    check('app did not crash on an empty course', !!D().getElementById('app'),
      'no #app element');
    var rendered = D().getElementById('app').innerHTML.trim();
    check('EMPTY COURSE RENDERS SOMETHING RATHER THAN A BLANK PAGE', rendered.length > 0,
      'the player rendered nothing at all — learner sees a white screen');
  });

  scenario('allOutcomes', function () {
    var rendered = D().getElementById('app').innerHTML.trim();
    check('ALL-OUTCOME COURSE RENDERS SOMETHING', rendered.length > 0,
      'linear flow is empty — the player rendered nothing');
  });

  scenario('xss', function () {
    var flags = Object.keys(W()).filter(function (k) { return k.indexOf('__XSS_') === 0; });
    eq('no injected payload executed', flags, []);
    check('title is rendered as literal text',
      title().indexOf('<img') === 0, JSON.stringify(title()));
    check('no injected img element exists', D().querySelectorAll('img[src="x"]').length === 0,
      D().querySelectorAll('img[src="x"]').length + ' injected imgs');
    check('no injected script element exists', D().querySelectorAll('script[src]').length === 0 ||
      !D().body.innerHTML.match(/<script>window\.__XSS/), 'script tag survived');
    var ph = $('textarea[data-field]');
    check('placeholder attribute did not break out', !ph || ph.getAttribute('placeholder').indexOf('"><img') === 0,
      ph ? ph.getAttribute('placeholder') : 'no textarea');
  });

  scenario('image', function () {
    var img = $('img.screen-image');
    check('image element rendered', !!img);
    check('src is the inlined data uri', img && img.src.indexOf('data:image/png;base64,') === 0,
      img ? img.src.slice(0, 40) : '');
    check('image has an alt attribute', img && img.hasAttribute('alt'));
  });

  scenario('progress', function () {
    eq('one segment per screen', $$('.progress .seg').length, 8);
    eq('first segment is current', $$('.progress .seg')[0].className, 'seg current');
    click(nextBtn());
    eq('previous segment marked done', $$('.progress .seg')[0].className, 'seg done');
  });

  scenario('transcript', function () {
    var btn = $('#transcriptbtn');
    check('a Transcript button is rendered beside the voice-over', !!btn);
    check('marked expanded when the author set it to start open',
      btn && btn.getAttribute('aria-expanded') === 'true');
    check('transcript panel is open, not collapsed',
      !!$('.transcript') && $('.transcript').className.indexOf('is-collapsed') < 0);
    check('narration text present', visibleText().indexOf('THE-NARRATION-TEXT') >= 0);
  });

  scenario('noTranscript', function () {
    // Off by default: the transcript is reference material reached with an
    // explicit button, not printed inline as body copy. Audio without any text
    // alternative would be an accessibility failure, so the button always
    // exists — only its default open/closed state is what the setting chooses.
    var btn = $('#transcriptbtn');
    check('the Transcript button exists', !!btn);
    check('collapsed to start', btn && btn.getAttribute('aria-expanded') === 'false');
    check('script is not on the screen until opened',
      visibleText().indexOf('THE-NARRATION-TEXT') < 0);

    click(btn);
    check('clicking it reveals the transcript plainly',
      visibleText().indexOf('THE-NARRATION-TEXT') >= 0);
    check('button now marked expanded', $('#transcriptbtn').getAttribute('aria-expanded') === 'true');

    click($('#transcriptbtn'));
    check('clicking again hides it', visibleText().indexOf('THE-NARRATION-TEXT') < 0);
  });

  scenario('narrationNoAudio', function () {
    // The regression this guards: on a freshly imported deck no audio has been
    // attached, so every narrated screen printed its voice-over script as body
    // copy — and shipped it in the exported package.
    check('no transcript panel without audio', !$('.transcript'));
    check('no Transcript button either', !$('#transcriptbtn'));
    check('voice-over script is not on the screen',
      visibleText().indexOf('THE-NARRATION-TEXT') < 0);
    check('and it is not shipped in the payload either',
      D().documentElement.innerHTML.indexOf('THE-NARRATION-TEXT') < 0,
      'the voice-over script is embedded in a package that never renders it');
  });

  scenario('buttons', function () {
    var live = $$('button.block-button.is-live');
    check('two wired buttons rendered as controls', live.length === 2, live.length + ' found');
    check('the unwired one is not a control', !!$('span.block-button'));
    check('unwired label still shown', visibleText().indexOf('Not wired up') >= 0);

    // goto jumps straight to the named screen
    live[1].click();
    check('goto reached the third screen', title() === 'Third', String(title()));

    // and next advances one step from wherever we are
    D().getElementById('menubtn').click();
    var items = $$('#menulist button');
    items[0].click();
    var again = $$('button.block-button.is-live');
    again[0].click();
    check('next advanced one screen', title() === 'Second', String(title()));
  });

  scenario('buttonGated', function () {
    // The screen has an unanswered required question, so Continue is disabled.
    check('Continue is blocked', nextBtn().disabled);
    var skip = $('button.block-button.is-live');
    check('the wired button exists', !!skip);
    skip.click();
    check('the button did not bypass the gate', title() !== 'Second', String(title()));
  });

  scenario('captions', function () {
    // No "CC" toggle or label — the overlay is plain subtitle text, always on.
    var bar = $('.cc-overlay');
    check('a caption overlay is rendered', !!bar);
    check('it carries no CC toggle control', !$('#cctoggle'));
    check('it is anchored to the bottom of the stage, not inline in the body',
      D().querySelector('.stage > .cc-overlay') === bar);

    // Drive the audio clock directly; the overlay follows timeupdate.
    var audio = D().querySelector('audio');
    check('the voice-over element exists', !!audio);
    audio.currentTime = 0.5; audio.dispatchEvent(new (W().Event)('timeupdate'));
    check('first cue showing', text('.cc-text') === 'First cue of the script.', text('.cc-text'));

    audio.currentTime = 3; audio.dispatchEvent(new (W().Event)('timeupdate'));
    check('second cue showing', text('.cc-text') === 'Second cue follows it.', text('.cc-text'));

    audio.currentTime = 30; audio.dispatchEvent(new (W().Event)('timeupdate'));
    check('nothing showing past the last cue', text('.cc-text') === '', text('.cc-text'));
  });

  scenario('narrationVolume', function () {
    // No Play button, no scrubber — one toggle, and it never says "Play".
    check('no separate Play control', !$('#voplay'));
    var btn = $('#vovolume');
    check('a volume toggle is rendered', !!btn);
    check('narration volume defaults on', btn.className.indexOf('is-muted') < 0, btn.className);
    check('aria-pressed reflects "on"', btn.getAttribute('aria-pressed') === 'false');

    var audio = D().querySelector('audio');
    click(btn);
    check('turning it off pauses the audio', audio.paused);
    check('the button now reads muted', $('#vovolume').className.indexOf('is-muted') >= 0);
    check('aria-pressed reflects "off"', $('#vovolume').getAttribute('aria-pressed') === 'true');

    click($('#vovolume'));
    check('turning it back on clears the muted state', $('#vovolume').className.indexOf('is-muted') < 0);
    check('aria-pressed reflects "on" again', $('#vovolume').getAttribute('aria-pressed') === 'false');
  }, 'captions');

  scenario('resources', function () {
    var btn = D().getElementById('resbtn');
    check('the Resources button is rendered', !!btn);

    click(btn);
    var panel = D().getElementById('resmenu');
    check('the panel opens', panel.className.indexOf('open') >= 0);
    check('one resource listed', $$('#reslist li').length === 1);

    var link = $('#reslist a');
    check('the author-given title is the label',
      text('#reslist .res-name') === 'Field Handout', text('#reslist .res-name'));
    check('link points at the packaged asset',
      link.getAttribute('href').indexOf('data:application/pdf') === 0, link.getAttribute('href'));
    check('opens in a new tab without a back-reference to this window',
      link.getAttribute('target') === '_blank' && link.getAttribute('rel').indexOf('noopener') >= 0);
  });

  scenario('noResourcesButton', function () {
    check('a course with no resources shows no Resources button', !D().getElementById('resbtn'));
  }, 'linear');

  scenario('ungatedQuiz', function () {
    check('ungated quiz does not block Continue', !nextBtn().disabled);
    click(nextBtn());
    eq('advances without answering', title(), 'End');
  });

  // =========================================================================
  chain.then(function () {
    window.__RESULTS__ = results;
    window.__DONE__ = true;
    var failed = results.filter(function (r) { return !r.ok; });
    var html = results.map(function (r) {
      return '<span class="' + (r.ok ? 'ok' : 'fail') + '">' + (r.ok ? ' ok  ' : 'FAIL ') + '</span>' +
        r.name + (r.detail ? '  — ' + r.detail : '');
    }).join('\n');
    logEl.innerHTML = html + '\n\n' + (results.length - failed.length) + '/' + results.length +
      ' passed, ' + failed.length + ' failed';
  });
})();
