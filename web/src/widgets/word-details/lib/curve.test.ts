import { describe, expect, it } from 'vitest';

import type { ReviewRecord } from '@/entities/word';

import { buildCurve } from './curve';

const day = (n: number): string => new Date(Date.UTC(2026, 0, 1 + n)).toISOString();

const review = (n: number, intervalDays: number | null, score = 4): ReviewRecord => ({
  id: String(n),
  reviewedAt: day(n),
  exerciseType: 'flashcard',
  score,
  intervalDays,
});

describe('buildCurve', () => {
  it('has nothing to draw without reviews', () => {
    expect(buildCurve([], day(0), Date.parse(day(0)))).toBeNull();
  });

  it('runs one review to its due date', () => {
    const curve = buildCurve([review(0, 4)], day(4), Date.parse(day(0)));

    expect(curve?.ticks).toEqual([4, 2, 0]);
    expect(curve?.points).toMatchObject([{ x: 0, y: 0 }]);
    expect(curve?.segments).toMatchObject([{ x1: 0, y1: 0, x2: 100, y2: 0, ahead: true }]);
    expect(curve?.dueX).toBe(100);
  });

  it('steps through reviews oldest first and ends today when the word is overdue', () => {
    const curve = buildCurve([review(2, 8), review(0, 2)], day(4), Date.parse(day(8)));

    expect(curve?.ticks[0]).toBe(8);
    expect(curve?.points.map(({ x }) => x)).toEqual([0, 25]);
    expect(curve?.segments).toMatchObject([
      { x1: 0, y1: 75, x2: 25, y2: 75, ahead: false },
      { x1: 25, y1: 75, x2: 25, y2: 0, ahead: false },
      { x1: 25, y1: 0, x2: 50, y2: 0, ahead: true },
    ]);
    expect(curve?.dueX).toBe(50);
  });

  it('keeps reviews without an interval as points only', () => {
    const curve = buildCurve(
      [review(2, 2), review(1, null), review(0, null)],
      day(4),
      Date.parse(day(2)),
    );

    expect(curve?.points.map(({ y }) => y)).toEqual([null, null, 0]);
    expect(curve?.segments).toHaveLength(1);
  });

  it('gives a same-day history a day of width and grows past the last tick', () => {
    const curve = buildCurve([review(0, 9000)], day(0), Date.parse(day(0)));

    expect(curve?.ticks[0]).toBe(9000);
    expect(curve?.end).toBe(Date.parse(day(1)));
  });
});
