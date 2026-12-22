import { type ReactNode, useState } from 'react';

import {
  exerciseName,
  formatDate,
  formatDateTime,
  formatInterval,
  type ReviewRecord,
  type Word,
} from '@/entities/word';

import styles from './memory-curve.module.css';
import { buildCurve, type CurvePoint } from '../lib/curve';

type Answer = 'again' | 'hard' | 'good' | 'easy';

const ANSWERS: readonly Answer[] = ['again', 'hard', 'good', 'easy'];
const LABELS: Record<Answer, string> = {
  again: 'Again (forgot)',
  hard: 'Hard',
  good: 'Good',
  easy: 'Easy',
};

/** Each answer has its own shape, so the colour is not the only cue. */
const SHAPES: Record<Answer, string> = {
  again: 'M-4-4L4 4M4-4L-4 4',
  hard: 'M0-5.5L5.5 4.5H-5.5Z',
  good: 'M-4.5 0a4.5 4.5 0 1 0 9 0a4.5 4.5 0 1 0-9 0Z',
  easy: 'M0-6L6 0L0 6L-6 0Z',
};

const SCORE_LABELS: Record<number, string> = { 1: 'Again', 3: 'Hard', 4: 'Good', 5: 'Easy' };

/** SM-2 scores below 3 are forgotten answers. */
function answerOf(score: number): Answer {
  if (score < 3) {
    return 'again';
  }
  if (score === 3) {
    return 'hard';
  }
  return score === 4 ? 'good' : 'easy';
}

const gradeName = (score: number): string => SCORE_LABELS[score] ?? `grade ${String(score)}`;

function describe(review: ReviewRecord): string {
  const next =
    review.intervalDays === null
      ? 'interval not recorded'
      : `next in ${formatInterval(review.intervalDays)}`;
  return `${exerciseName(review.exerciseType)}: ${gradeName(review.score)}, ${next}`;
}

function Marker({ answer }: { readonly answer: Answer }): ReactNode {
  return <path className={styles.marker} data-answer={answer} d={SHAPES[answer]} />;
}

function Legend({ reviews }: { readonly reviews: readonly ReviewRecord[] }): ReactNode {
  const present = new Set(reviews.map((review) => answerOf(review.score)));
  return (
    <ul className={styles.legend} aria-label="Answers">
      {ANSWERS.filter((answer) => present.has(answer)).map((answer) => (
        <li key={answer}>
          <svg className={styles.sample} viewBox="-8 -8 16 16" aria-hidden="true">
            <Marker answer={answer} />
          </svg>
          {LABELS[answer]}
        </li>
      ))}
    </ul>
  );
}

function Points({
  points,
  onPick,
}: {
  readonly points: readonly CurvePoint[];
  readonly onPick: (review: ReviewRecord | undefined) => void;
}): ReactNode {
  return points.map(({ review, x, y }) => (
    // Reviews without an interval sit on their own line under the axis.
    <svg
      key={review.id}
      x={`${String(x)}%`}
      y={y === null ? '100%' : `${String(y)}%`}
      className={styles.point}
      data-interval={review.intervalDays ?? 'none'}
    >
      <g transform={y === null ? 'translate(0 14)' : undefined}>
        <Marker answer={answerOf(review.score)} />
        <circle
          className={styles.target}
          data-testid={`mark-${review.id}`}
          r="12"
          onPointerEnter={() => {
            onPick(review);
          }}
          onPointerLeave={(event) => {
            // A tap keeps the reading until another point is tapped.
            if (event.pointerType === 'mouse') {
              onPick(undefined);
            }
          }}
          onClick={() => {
            onPick(review);
          }}
        />
      </g>
    </svg>
  ));
}

function Chart({
  word,
  reviews,
}: {
  readonly word: Word;
  readonly reviews: ReviewRecord[];
}): ReactNode {
  const [now] = useState(() => Date.now());
  const [picked, setPicked] = useState<ReviewRecord>();
  const curve = buildCurve(reviews, word.dueAt, now);
  if (curve === null) {
    return null;
  }
  const overdue = Date.parse(word.dueAt) <= now;
  const nextReview = overdue ? 'due now' : formatDate(word.dueAt);
  const forgotten = reviews.filter((review) => answerOf(review.score) === 'again').length;
  const unrecorded = curve.points.some((point) => point.y === null);
  const summary = [
    `Review intervals over time. Reviews: ${String(reviews.length)}, forgotten: ${String(forgotten)}.`,
    word.intervalDays > 0 ? `Current interval ${formatInterval(word.intervalDays)}.` : '',
    `Next review ${nextReview}.`,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <figure className={styles.figure}>
      <figcaption className={styles.caption}>
        Days until the next review, set by each answer. Not a chance of recall.
      </figcaption>
      <Legend reviews={reviews} />
      <div className={styles.chart} data-unrecorded={unrecorded || undefined}>
        <div className={styles.yAxis} aria-hidden="true">
          {curve.ticks.map((days) => (
            <span key={days} style={{ top: `${String(100 - (days / curve.ticks[0]) * 100)}%` }}>
              {days === 0 ? '0' : `${String(days)} d`}
            </span>
          ))}
        </div>
        <svg className={styles.plot} role="img" aria-label={summary}>
          {[0, 50, 100].map((y) => (
            <line
              key={y}
              className={styles.grid}
              x1="0"
              x2="100%"
              y1={`${String(y)}%`}
              y2={`${String(y)}%`}
            />
          ))}
          <line
            className={styles.due}
            x1={`${String(curve.dueX)}%`}
            x2={`${String(curve.dueX)}%`}
            y1="0"
            y2="100%"
          />
          {curve.segments.map((segment) => (
            <line
              key={segment.id}
              className={styles.line}
              data-ahead={segment.ahead || undefined}
              x1={`${String(segment.x1)}%`}
              y1={`${String(segment.y1)}%`}
              x2={`${String(segment.x2)}%`}
              y2={`${String(segment.y2)}%`}
            />
          ))}
          <Points points={curve.points} onPick={setPicked} />
        </svg>
      </div>
      <div className={styles.xAxis} aria-hidden="true">
        <span>{formatDate(curve.start)}</span>
        <span>{formatDate(curve.end)}</span>
      </div>
      <p className={styles.note}>
        <svg className={styles.sample} viewBox="-8 -8 16 16" aria-hidden="true">
          <line className={styles.due} x1="0" x2="0" y1="-8" y2="8" />
        </svg>
        Next review: {nextReview}
      </p>
      {unrecorded && <p className={styles.note}>Marks under the axis have no recorded interval.</p>}
      {/* The review log says the same in text. */}
      <p className={styles.reading} aria-hidden="true" data-testid="reading">
        {picked === undefined
          ? 'Point at a mark to read it.'
          : `${formatDateTime(picked.reviewedAt)} · ${describe(picked)}`}
      </p>
    </figure>
  );
}

/** Review intervals of a word over time, with the log of answers as its text form. */
export function MemoryCurve({
  word,
  reviews,
}: {
  readonly word: Word;
  /** Newest first. */
  readonly reviews: ReviewRecord[];
}): ReactNode {
  if (reviews.length === 0) {
    return (
      <>
        <p className={styles.note}>Not reviewed yet.</p>
        <p className={styles.note}>The memory curve starts with the first review.</p>
      </>
    );
  }
  return (
    <>
      <Chart word={word} reviews={reviews} />
      <details className={styles.log}>
        <summary>Review log ({reviews.length})</summary>
        <ol>
          {reviews.map((review) => (
            <li key={review.id}>
              <time dateTime={review.reviewedAt}>{formatDateTime(review.reviewedAt)}</time>{' '}
              <span className={styles.note}>{describe(review)}</span>
            </li>
          ))}
        </ol>
      </details>
    </>
  );
}
