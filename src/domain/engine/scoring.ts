import type { MatchOutcome, Side } from "../types.ts";

export type ScoreError = "not-integer" | "negative" | "tied";

/** Two whole numbers ≥ 0 that are not equal. No points total is required (ADR-0012). */
export function validateScore(score: readonly [number, number]): ScoreError | null {
  const [a, b] = score;
  if (!Number.isInteger(a) || !Number.isInteger(b)) return "not-integer";
  if (a < 0 || b < 0) return "negative";
  if (a === b) return "tied";
  return null;
}

/** The Team with more points; null when the points are level. */
export function scoreWinner(score: readonly [number, number]): Side | null {
  if (score[0] === score[1]) return null;
  return score[0] > score[1] ? 0 : 1;
}

/** The Winner and Score a `MatchOutcome` records, or null when the Score is not valid. */
export function resolveOutcome(
  outcome: MatchOutcome,
): { winner: Side | null; score: [number, number] | null } | null {
  if (outcome === null) return { winner: null, score: null };
  if (!Array.isArray(outcome)) {
    return outcome.winner === 0 || outcome.winner === 1
      ? { winner: outcome.winner, score: null }
      : null;
  }
  if (validateScore(outcome) !== null) return null;
  return { winner: scoreWinner(outcome), score: [outcome[0], outcome[1]] };
}
