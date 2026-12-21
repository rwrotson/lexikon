/** SM-2 state of a word; `interval` is in days and 0 before the first review. */
export interface ReviewSchedule {
  readonly interval: number;
  readonly ease: number;
  readonly repetitions: number;
}

const INITIAL_EASE = 2.5;
const MIN_EASE = 1.3;
const PASSING_GRADE = 3;
/** Hard, good, and easy intervals after the first and second successful reviews. */
const FIXED_INTERVALS = [
  [1, 1, 3],
  [3, 6, 8],
] as const;

/** Plausible schedule of a seeded word with this interval. */
export const scheduleFor = (interval: number): ReviewSchedule => ({
  interval,
  ease: INITIAL_EASE,
  repetitions: Math.min(interval, 2),
});

function successIntervals({
  interval,
  ease,
  repetitions,
}: ReviewSchedule): readonly [number, number, number] {
  const fixed = FIXED_INTERVALS[repetitions];
  if (fixed !== undefined) {
    return fixed;
  }
  const hard = Math.max(interval, Math.round(interval * 1.2));
  const good = Math.max(hard + 1, Math.round(interval * ease));
  return [hard, good, Math.max(good + 1, Math.round(interval * ease * 1.3))];
}

/** Schedule after an answer graded 0 to 5, as in backend/src/app/services/reviews.py. */
export function nextSchedule(schedule: ReviewSchedule, grade: number): ReviewSchedule {
  const miss = 5 - grade;
  const ease = Math.max(MIN_EASE, schedule.ease + 0.1 - miss * (0.08 + miss * 0.02));
  if (grade < PASSING_GRADE) {
    return { interval: 1, ease, repetitions: 0 };
  }
  const [hard, good, easy] = successIntervals(schedule);
  return {
    interval: grade === 3 ? hard : grade === 4 ? good : easy,
    ease,
    repetitions: schedule.repetitions + 1,
  };
}

/** Interval each answer would assign. */
export const nextIntervals = (schedule: ReviewSchedule) => ({
  again: nextSchedule(schedule, 1).interval,
  hard: nextSchedule(schedule, 3).interval,
  good: nextSchedule(schedule, 4).interval,
  easy: nextSchedule(schedule, 5).interval,
});

/** Whether a word with these grades, newest first, was forgotten twice in its last six reviews. */
export const isDifficult = (grades: readonly number[]): boolean =>
  grades.slice(0, 6).filter((grade) => grade < PASSING_GRADE).length >= 2;

/** Adds tags, ignoring those the list already has in another case. */
export const mergeTags = (tags: readonly string[], added: readonly string[]): string[] =>
  added.reduce<string[]>(
    (merged, tag) =>
      merged.some((existing) => existing.toLowerCase() === tag.toLowerCase())
        ? merged
        : [...merged, tag],
    [...tags],
  );
