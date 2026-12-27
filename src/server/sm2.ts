export type ReviewRating = 'again' | 'hard' | 'good' | 'easy';

export interface Sm2State {
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
}

export interface Sm2Result extends Sm2State {
  nextReviewAt: Date;
}

/**
 * Simple SM-2 spaced repetition scheduler.
 * - again (q=1): reset repetitions, review in 1 day
 * - hard  (q=3): shorter interval growth, slight ease drop
 * - good  (q=4): standard 1d -> 6d -> interval * ease
 * - easy  (q=5): faster growth + ease boost
 */
export function computeNextSm2(current: Sm2State, rating: ReviewRating): Sm2Result {
  const qualityMap: Record<ReviewRating, number> = {
    again: 1,
    hard: 3,
    good: 4,
    easy: 5,
  };
  const q = qualityMap[rating];
  let { easeFactor, intervalDays, repetitions } = current;

  if (q < 3) {
    repetitions = 0;
    intervalDays = 1;
  } else {
    if (repetitions === 0) {
      intervalDays = rating === 'easy' ? 4 : 1;
    } else if (repetitions === 1) {
      intervalDays = rating === 'hard' ? 4 : rating === 'easy' ? 8 : 6;
    } else {
      const multiplier = rating === 'hard' ? 1.2 : rating === 'easy' ? easeFactor * 1.3 : easeFactor;
      intervalDays = Math.max(1, Math.round(intervalDays * multiplier));
    }
    repetitions += 1;
  }

  easeFactor = Math.max(
    1.3,
    Number((easeFactor + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02))).toFixed(2)),
  );

  const nextReviewAt = new Date();
  if (rating === 'again') {
    // Schedule 10 minutes ahead so students can re-drill missed cards in the same session or tomorrow
    nextReviewAt.setMinutes(nextReviewAt.getMinutes() + 10);
  } else {
    nextReviewAt.setDate(nextReviewAt.getDate() + intervalDays);
  }

  return { easeFactor, intervalDays, repetitions, nextReviewAt };
}
