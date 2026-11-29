/**
 * Button actions.
 *
 * Two things matter here beyond "does it navigate": a button must never become
 * a way past a gate the author put up, and a link must never become a script
 * gadget inside an LMS page.
 */

import { buildFiles, buildStandaloneHtml } from '../src/core/export/package.ts';
import {
  defaultButtonAction,
  emptyProject,
  emptyScreen,
  isSafeUrl,
  normalizeProject,
} from '../src/shared/types.ts';
import type { ButtonAction, CourseProject, Screen, TextBlock } from '../src/shared/types.ts';
import { check, eq, group, report, safe } from './harness.ts';

function buttonBlock(id: string, text: string, action?: Partial<ButtonAction>): TextBlock {
  return { id, kind: 'button', text, action: { ...defaultButtonAction(), ...action } };
}

function projectWith(screens: Screen[]): CourseProject {
  const p = emptyProject();
  p.settings.title = 'Buttons';
  p.screens = screens;
  return p;
}

/** Pull window.__COURSE__ out of a generated bundle without executing it. */
function courseJson(text: string): any {
  const m = text.match(/window\.__COURSE__ = ([\s\S]*?);\n/);
  if (!m) throw new Error('no __COURSE__ assignment found');
  return JSON.parse(m[1].replace(/<\\\//g, '</'));
}

// ---------------------------------------------------------------------------
group('link safety');

await safe('only http, https and mailto are accepted', () => {
  for (const good of [
    'https://example.com',
    'http://example.com/a?b=c',
    'HTTPS://EXAMPLE.COM',
    'mailto:someone@example.com',
    '  https://example.com  ',
  ]) {
    check(`accepts ${good.trim()}`, isSafeUrl(good));
  }
  for (const bad of [
    'javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'blob:https://example.com/x',
    'file:///etc/passwd',
    'vbscript:msgbox(1)',
    '//example.com',
    'example.com',
    '',
  ]) {
    check(`rejects ${bad || '(empty)'}`, !isSafeUrl(bad));
  }
});

await safe('an unsafe link is downgraded, not deleted', () => {
  const project = normalizeProject(
    projectWith([
      {
        ...emptyScreen('s1', 'concept'),
        blocks: [buttonBlock('b1', 'Click me', { kind: 'url', target: 'javascript:alert(1)' })],
      },
    ]),
  );
  const block = project.screens[0].blocks[0];
  // The label the author wrote is content and survives; only the behaviour goes.
  eq('label kept', block.text, 'Click me');
  eq('action neutralised', block.action!.kind, 'none');
  eq('target cleared', block.action!.target, '');
});

await safe('a hostile link never reaches the exported package', () => {
  const project = normalizeProject(
    projectWith([
      {
        ...emptyScreen('s1', 'concept'),
        blocks: [buttonBlock('b1', 'Go', { kind: 'url', target: 'javascript:steal()' })],
      },
    ]),
  );
  const html = buildStandaloneHtml(project);
  check('no javascript: url in the output', !html.includes('javascript:steal'));
});

await safe('the player re-checks the link at click time', () => {
  // course.js is a plain file in the delivered package and can be edited after
  // export, so the runtime cannot rely on the editor having been the only path.
  const files = buildFiles(projectWith([emptyScreen('s1', 'concept')]), { scorm: 'none' });
  const player = files.find((f) => f.path === 'player.js')!.text!;
  check('player has its own safeHref guard', player.includes('function safeHref'));
  check('and applies it before following a url', /act === 'url' && safeHref\(target\)/.test(player));
  check('external links get noopener', player.includes('noopener'));
});

// ---------------------------------------------------------------------------
group('targets');

await safe('a goto pointing at a deleted screen is cleared', () => {
  const project = normalizeProject(
    projectWith([
      {
        ...emptyScreen('s1', 'concept'),
        blocks: [buttonBlock('b1', 'Jump', { kind: 'goto', target: 'screen-that-was-deleted' })],
      },
    ]),
  );
  const action = project.screens[0].blocks[0].action!;
  eq('downgraded to decorative', action.kind, 'none');
});

await safe('a goto pointing at a real screen survives', () => {
  const project = normalizeProject(
    projectWith([
      {
        ...emptyScreen('s1', 'concept'),
        blocks: [buttonBlock('b1', 'Jump', { kind: 'goto', target: 's2' })],
      },
      emptyScreen('s2', 'concept'),
    ]),
  );
  const action = project.screens[0].blocks[0].action!;
  eq('kind kept', action.kind, 'goto');
  eq('target kept', action.target, 's2');
});

await safe('a forward reference survives — order must not matter', () => {
  // The target screen is read after the button that points at it, so a
  // per-screen check would wrongly clear this.
  const project = normalizeProject(
    projectWith([
      {
        ...emptyScreen('s1', 'concept'),
        blocks: [buttonBlock('b1', 'To the end', { kind: 'goto', target: 's9' })],
      },
      emptyScreen('s5', 'concept'),
      emptyScreen('s9', 'closing'),
    ]),
  );
  eq('still points forward', project.screens[0].blocks[0].action!.target, 's9');
});

await safe('a goto with no destination is decorative', () => {
  const project = normalizeProject(
    projectWith([
      {
        ...emptyScreen('s1', 'concept'),
        blocks: [buttonBlock('b1', 'Jump', { kind: 'goto', target: '' })],
      },
    ]),
  );
  eq('downgraded', project.screens[0].blocks[0].action!.kind, 'none');
});

// ---------------------------------------------------------------------------
group('rendering and export');

await safe('a wired button ships its action', () => {
  const project = projectWith([
    {
      ...emptyScreen('s1', 'concept'),
      blocks: [buttonBlock('b1', 'Next up', { kind: 'next' })],
    },
    emptyScreen('s2', 'concept'),
  ]);
  const data = courseJson(
    buildFiles(project, { scorm: 'none' }).find((f) => f.path === 'course.js')!.text!,
  );
  const block = data.screens[0].blocks[0];
  eq('kind', block.kind, 'button');
  eq('action shipped', block.action.kind, 'next');
});

await safe('an unwired button stays a placeholder', () => {
  const project = projectWith([
    { ...emptyScreen('s1', 'concept'), blocks: [buttonBlock('b1', 'Begin')] },
  ]);
  const html = buildStandaloneHtml(project);
  const player = html;
  // The placeholder is a span, not a control: it must not be focusable or
  // clickable, because a button that looks live and does nothing is worse than
  // one that looks unfinished.
  check('placeholder markup is emitted by the player', player.includes("'<span class=\"block-button\">'"));
  const data = courseJson(html);
  eq('action defaults to none', data.screens[0].blocks[0].action.kind, 'none');
});

await safe('a button cannot bypass a gated screen', () => {
  const files = buildFiles(projectWith([emptyScreen('s1', 'quiz')]), { scorm: 'none' });
  const player = files.find((f) => f.path === 'player.js')!.text!;
  // 'next' routes through goNext(), which refuses while the screen is
  // incomplete. Jumping straight to the next id would hand the learner a way
  // around their own knowledge check.
  check("'next' delegates to goNext", /if \(act === 'next'\) \{ goNext\(\); return; \}/.test(player));
  check('goNext still enforces completion', /function goNext\(\)[\s\S]{0,200}screenComplete/.test(player));
});

await safe('legacy projects without actions still load', () => {
  // Every project saved before buttons had actions.
  const project = normalizeProject({
    settings: {},
    screens: [{ id: 's1', title: 'X', blocks: [{ id: 'b1', kind: 'button', text: 'Begin' }] }],
  });
  const action = project.screens[0].blocks[0].action!;
  eq('backfilled as decorative', action.kind, 'none');
  eq('label untouched', project.screens[0].blocks[0].text, 'Begin');
});

await safe('junk in the action field cannot break loading', () => {
  const project = normalizeProject({
    settings: {},
    screens: [
      {
        id: 's1',
        blocks: [
          { id: 'b1', kind: 'button', text: 'A', action: 'not an object' },
          { id: 'b2', kind: 'button', text: 'B', action: { kind: 'teleport', target: 42 } },
          { id: 'b3', kind: 'button', text: 'C', action: { kind: 'url', target: null } },
        ],
      },
    ],
  });
  const kinds = project.screens[0].blocks.map((b) => b.action!.kind);
  eq('all coerced to decorative', kinds, ['none', 'none', 'none']);
});

report();
