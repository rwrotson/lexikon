import type { ReviewRecord } from '@/entities/word';

const DAY_MS = 86_400_000;
/** Axis tops in days; each splits into two whole halves. */
const CEILINGS = [2, 4, 8, 10, 20, 30, 60, 90, 120, 180, 360, 730, 1460, 2920, 5840];

/** A review on the chart; positions are percentages of the plot. */
export interface CurvePoint {
  readonly review: ReviewRecord;
  readonly x: number;
  /** `null` for reviews recorded before intervals were stored. */
  readonly y: number | null;
}

/** A straight piece of the step line. */
export interface CurveSegment {
  readonly id: string;
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  /** The wait that is still running, up to the next review. */
  readonly ahead: boolean;
}

export interface Curve {
  /** Oldest first. */
  readonly points: readonly CurvePoint[];
  readonly segments: readonly CurveSegment[];
  /** Days at the top, middle, and bottom of the y axis. */
  readonly ticks: readonly [number, number, number];
  /** Position of the next review. */
  readonly dueX: number;
  /** Ends of the time axis, as milliseconds. */
  readonly start: number;
  readonly end: number;
}

/** Steps of the line; `dueAfter` places the end of the wait that follows the last point. */
function segmentsOf(
  points: readonly CurvePoint[],
  dueAfter: (index: number) => number,
): CurveSegment[] {
  const segments: CurveSegment[] = [];
  for (const [index, point] of points.entries()) {
    if (point.y === null) {
      continue;
    }
    const next = points[index + 1];
    // An interval holds until the next answer replaces it; the last one runs to the due date.
    const until = next?.x ?? dueAfter(index);
    const id = point.review.id;
    segments.push({ id, x1: point.x, y1: point.y, x2: until, y2: point.y, ahead: !next });
    if (next && next.y !== null) {
      segments.push({
        id: `${id}-step`,
        x1: until,
        y1: point.y,
        x2: until,
        y2: next.y,
        ahead: false,
      });
    }
  }
  return segments;
}

/** Lays out the intervals of reviews, newest first as the API sends them, over time. */
export function buildCurve(
  history: readonly ReviewRecord[],
  dueAt: string,
  now: number,
): Curve | null {
  const reviews = history.toReversed();
  const [first] = reviews;
  if (first === undefined) {
    return null;
  }
  const times = reviews.map((review) => Date.parse(review.reviewedAt));
  const due = Date.parse(dueAt);
  const start = Date.parse(first.reviewedAt);
  const end = Math.max(due, now, ...times, start + DAY_MS);
  const longest = Math.max(1, ...reviews.map((review) => review.intervalDays ?? 0));
  const top = CEILINGS.find((ceiling) => ceiling >= longest) ?? longest;

  const x = (time: number): number => ((time - start) / (end - start)) * 100;
  const y = (days: number): number => 100 - (days / top) * 100;
  const points = reviews.map((review) => ({
    review,
    x: x(Date.parse(review.reviewedAt)),
    y: review.intervalDays === null ? null : y(review.intervalDays),
  }));

  const segments = segmentsOf(points, (index) => x(Math.max(due, times[index] ?? start)));

  return { points, segments, ticks: [top, top / 2, 0], dueX: x(Math.max(due, start)), start, end };
}
