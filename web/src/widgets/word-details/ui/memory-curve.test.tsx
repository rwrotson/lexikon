import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { ReviewRecord } from '@/entities/word';
import { makeWord } from '@/entities/word/testing';

import { MemoryCurve } from './memory-curve';

const DAY_MS = 86_400_000;
const ago = (days: number): string => new Date(Date.now() - days * DAY_MS).toISOString();

const review = (
  id: string,
  days: number,
  score: number,
  intervalDays: number | null,
): ReviewRecord => ({
  id,
  reviewedAt: ago(days),
  exerciseType: 'typing',
  score,
  intervalDays,
});

const word = makeWord({ id: '1', intervalDays: 6, status: 'learning' });

describe('MemoryCurve', () => {
  it('explains an empty history without a chart', () => {
    render(<MemoryCurve word={word} reviews={[]} />);

    expect(screen.getByText('Not reviewed yet.')).toBeVisible();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('describes the chart, names each answer shown, and lists the reviews', () => {
    render(
      <MemoryCurve
        word={word}
        reviews={[
          review('4', 1, 5, 6),
          review('3', 2, 4, 3),
          review('2', 3, 3, 1),
          review('1', 4, 1, null),
        ]}
      />,
    );

    expect(screen.getByRole('img')).toHaveAccessibleName(
      /Reviews: 4, forgotten: 1\. Current interval 6 days\. Next review due now\./,
    );
    const answers = screen.getByRole('list', { name: 'Answers' });
    expect(answers).toHaveTextContent('Again (forgot)HardGoodEasy');
    expect(screen.getByText('Marks under the axis have no recorded interval.')).toBeVisible();
    expect(screen.getByText('Review log (4)')).toBeVisible();
    expect(screen.getByText('Typing: Again, interval not recorded')).not.toBeVisible();
    expect(screen.getByText('Typing: Easy, next in 6 days')).toBeInTheDocument();
  });

  it('reads the mark under the pointer and keeps it after a tap', () => {
    render(<MemoryCurve word={word} reviews={[review('1', 1, 2, 1)]} />);
    const target = screen.getByTestId('mark-1');
    const reading = () => screen.getByTestId('reading');

    fireEvent.pointerEnter(target);
    expect(reading()).toHaveTextContent('Typing: grade 2, next in 1 day');
    fireEvent.pointerLeave(target, { pointerType: 'mouse' });
    expect(reading()).toHaveTextContent('Point at a mark');
    fireEvent.click(target);
    fireEvent.pointerLeave(target, { pointerType: 'touch' });
    expect(reading()).toHaveTextContent('next in 1 day');
  });
});
