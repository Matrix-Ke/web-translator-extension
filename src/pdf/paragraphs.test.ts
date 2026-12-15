import { expect, it } from 'vitest';
import { paragraphs } from './paragraphs';

function item(str: string, y: number, x = 20, width = 100, fontName = 'regular', height = 10) {
  return { str, transform: [height, 0, 0, height, x, y], width, height, fontName };
}

it('joins wrapped words and raised suffixes while keeping descriptive captions and section headings', () => {
  expect(paragraphs([
    item('Figure 12: We compare the compu-', 120),
    item('tation time at the 98', 109), item('th', 113, 120, 6, 'regular', 7), item('percentile.', 109, 129),
    item('6.2 Compute Time', 90), item('We calculate the compute time on three platforms.', 70),
  ])).toEqual([
    'Figure 12: We compare the computation time at the 98th percentile.',
    '6.2 Compute Time', 'We calculate the compute time on three platforms.',
  ]);
});

it('splits run-in headings and respects column changes', () => {
  expect(paragraphs([
    item('Here are several key problems.', 120),
    item('Robotics Solvers', 109, 20, 80, 'bold'), item('We implemented a new solver.', 109, 103),
    item('This paragraph begins another column.', 120, 320),
  ])).toEqual(['Here are several key problems.', 'Robotics Solvers We implemented a new solver.',
    'This paragraph begins another column.']);
});

it('skips chart labels, standalone equations, tabular rows and table captions', () => {
  expect(paragraphs([
    item('(a) Minimum Acceleration', 200), item('x = 2 + y', 180), item('42', 160),
    item('None', 140, 20, 24), item('All timesteps', 140, 120, 64), item('Starts with non-zero velocity.', 140, 220),
    item('Table 1: The results of our experiments.', 120),
    item('The explanation below the table remains.', 90),
    item('None', 70, 20, 24), item('None', 70, 120, 24), item('Low jerk, hard to optimize.', 70, 220),
  ])).toEqual(['The explanation below the table remains.']);
});

it('joins Chinese lines without inserting whitespace and handles scans', () => {
  expect(paragraphs([item('这是一个', 120), item('中文段落。', 109)])).toEqual(['这是一个中文段落。']);
  expect(paragraphs([])).toEqual([]);
});
