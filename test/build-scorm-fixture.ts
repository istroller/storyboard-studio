/** Writes real SCORM 1.2 and 2004 packages into test/tmp/ for the mock-LMS harnesses. */
import { mkdir, writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildFiles } from '../src/core/export/package.ts';
import { emptyProject, emptyScreen } from '../src/shared/types.ts';
import type { Screen } from '../src/shared/types.ts';

const base = join(dirname(fileURLToPath(import.meta.url)), 'tmp');
const out = join(base, 'scorm');
const out2004 = join(base, 'scorm2004');

const quiz: Screen = {
  ...emptyScreen('s2', 'quiz'),
  title: 'Knowledge Check',
  number: '2',
  gateContinue: true,
  questions: [
    {
      id: 'q1',
      prompt: 'First question?',
      choices: [
        { id: 'q1a', text: 'Correct one', correct: true },
        { id: 'q1b', text: 'Wrong one', correct: false },
      ],
      graded: true,
      feedbackCorrect: 'Yes.',
      feedbackIncorrect: 'No.',
      attempts: 1,
      weight: 1,
    },
    {
      id: 'q2',
      prompt: 'Second question?',
      choices: [
        { id: 'q2a', text: 'Correct one', correct: true },
        { id: 'q2b', text: 'Wrong one', correct: false },
      ],
      graded: true,
      feedbackCorrect: 'Yes.',
      feedbackIncorrect: 'No.',
      attempts: 1,
      weight: 1,
    },
  ],
};

const project = emptyProject();
project.settings.title = 'SCORM Conformance Course';
project.settings.identifier = 'SCORMTEST';
project.settings.passingScore = 50;
project.screens = [
  { ...emptyScreen('s1', 'intro'), title: 'Welcome', number: '1' },
  quiz,
  { ...emptyScreen('s3', 'closing'), title: 'Done', number: '3' },
];

// Both versions are built from the identical project, so any behavioural
// difference the harnesses find is the runtime's doing and not the content's.
for (const [dir, version] of [[out, '1.2'], [out2004, '2004']] as const) {
  await mkdir(join(dir, 'assets'), { recursive: true });
  for (const file of buildFiles(project, { scorm: version })) {
    const full = join(dir, file.path);
    await mkdir(dirname(full), { recursive: true });
    if (file.base64 !== undefined) await writeFile(full, Buffer.from(file.base64, 'base64'));
    else await writeFile(full, file.text ?? '', 'utf8');
  }
}
console.log('SCORM packages written to test/tmp/scorm/ and test/tmp/scorm2004/');
