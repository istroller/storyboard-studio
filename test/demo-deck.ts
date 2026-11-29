/**
 * The demo storyboard (§37): a realistic 14-screen corporate deck, laid out the
 * way an instructional designer actually builds one — panel labels, a badge per
 * screen, glyph-marked answer options, branching paths, an image, a table-free
 * appendix and a "SCREEN n OF 14" footer.
 *
 * Shared by the e2e test, the inference probe and the app's built-in demo, so
 * that all three exercise exactly the same input.
 */

export const panel = (
  n: string,
  badge: string,
  title: string,
  onscreen: unknown[],
  opts: {
    narration?: string;
    notes?: string;
    bullet?: number[];
    grouped?: boolean;
    pic?: string;
  } = {},
) => {
  const body = [
    { text: 'ON-SCREEN TEXT', x: 100, y: 130, w: 300, h: 24 },
    { text: onscreen, x: 100, y: 165, w: 420, h: 240, bullet: opts.bullet },
  ];
  const shapes: unknown[] = [
    { text: n, x: 40, y: 30, w: 40, h: 30 },
    { text: badge, x: 100, y: 30, w: 380, h: 30 },
    { text: title, x: 100, y: 70, w: 560, h: 40 },
    // Real decks group the label with its content box.
    ...(opts.grouped ? [{ group: body }] : body),
    ...(opts.narration
      ? [
          { text: 'NARRATION (AUDIO)', x: 580, y: 130, w: 300, h: 24 },
          { text: opts.narration, x: 580, y: 165, w: 380, h: 240 },
        ]
      : []),
    ...(opts.notes
      ? [
          { text: 'VISUAL & INTERACTION NOTES', x: 100, y: 430, w: 340, h: 24 },
          { text: opts.notes, x: 100, y: 462, w: 860, h: 60 },
        ]
      : []),
    ...(opts.pic ? [{ pic: opts.pic, x: 580, y: 430, w: 200, h: 120 }] : []),
    { text: `SCREEN ${n} OF 14`, x: 100, y: 560, w: 220, h: 20 },
  ];
  return { shapes };
};

export const demoDeck = [
  panel('1', 'OPENING HOOK', 'When the Handoff Fails', [
    'Twelve percent of projects fail before a line of code is written.',
    'The cause is almost never technical.',
  ], { narration: 'Picture the last project that slipped.', notes: 'Full-bleed dark. Fade in over two seconds.' }),

  panel('2', 'LEARNING OBJECTIVES', 'What You Will Be Able to Do', [
    'By the end of this course you will:',
    'Run a structured handoff conversation',
    'Spot the three most common failure modes',
    'Document decisions so they survive a team change',
  ], { bullet: [1, 2, 3], narration: 'Here is what we will cover.' }),

  panel('3', 'SECTION DIVIDER', 'Part One: The Anatomy of a Handoff', ['Three moving parts, one outcome.']),

  panel('4', 'CONCEPT', 'The Three Moving Parts', [
    'Every handoff carries context, ownership and a deadline.',
    'Drop any one of them and the receiving team stalls.',
  ], { narration: 'Let us look at each in turn.', grouped: true }),

  panel('5', 'EXPLORE (TABS)', 'Explore Each Part', [
    'Select each part to see what good looks like.',
    '▸ Context',
    'Everything the receiving team needs to act without asking you.',
    '▸ Ownership',
    'One named person, not a team alias.',
    '▸ Deadline',
    'A date with a consequence attached.',
  ], { notes: 'Learner must open all three before Continue unlocks.' }),

  panel('6', 'NON-GRADED KNOWLEDGE CHECK', 'Quick Check', [
    'Which of these is a complete handoff?',
    '○ A link to the folder',
    '● A named owner, the context and a dated commitment',
    '○ A calendar invite',
  ], { narration: 'Think about what the receiving team actually needs.' }),

  panel('7', 'SECTION DIVIDER', 'Part Two: When It Goes Wrong', ['A scenario in three decisions.']),

  panel('8', 'BRANCHING SCENARIO', 'The Escalation Decision', [
    'Your handoff was ignored and the deadline is tomorrow.',
    'PATH A — "Escalate to both managers now"',
    'PATH B — "Talk to the receiving lead first"',
  ], { notes: 'Both paths converge on screen 11.' }),

  panel('9A', 'BRANCH OUTCOME', 'Path A Outcome', [
    'The deadline was met. The relationship was not.',
  ], { narration: 'Escalation works once.' }),

  panel('9B', 'BRANCH OUTCOME', 'Path B Outcome', [
    'You lost half a day and kept the working relationship.',
  ], { narration: 'The slower path compounds.' }),

  panel('10', 'CONVERGENCE', 'Both Paths Meet Here', [
    'Either way, the root cause was upstream.',
  ]),

  panel('11', 'GRADED QUIZ (2 QUESTIONS)', 'Assessment', [
    'What is the first thing to fix after a failed handoff?',
    'A) The deadline',
    'B) The escalation path',
    'C) The upstream context',
    '[Submit]',
  ], { notes: 'Correct = C. Passing score: 70%. Graded, counts toward the final score.' }),

  panel('12', 'REFLECTION', 'Your Action Plan', [
    '1. Which handoff will you redo this week?',
    '[text entry field]',
    '2. Who needs to know?',
    '[text entry field]',
  ]),

  panel('13', 'CLOSING', 'Wrap Up', [
    '✓ Context, ownership, deadline',
    '✓ Talk before you escalate',
    '✓ Fix the upstream cause',
  ], { pic: 'diagram.png', narration: 'Thanks for your time. Duration: 20-25 min' }),

  panel('14', 'APPENDIX: VISUAL SYSTEM', 'Design Reference', [
    'Navy (#1E2761)',
    'Ice Blue (#CADCFC)',
    'Gold (#D8A94A)',
    'Headers: Cambria',
    'Body: Calibri',
  ]),
];

export const DEMO_TITLE = 'Clean Handoffs';
