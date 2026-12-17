import { scoreWinner, validateScore, type ScoreError } from "../../../domain/engine/index.ts";
import type { MatchOutcome, Side } from "../../../domain/types.ts";

export type OutcomeProblem = ScoreError | "missing" | "no-winner" | "disagrees";

export function outcomeMessage(problem: OutcomeProblem): string {
  switch (problem) {
    case "no-winner":
      return "Pick who won, or end without a winner.";
    case "missing":
      return "Enter both scores, or leave both empty.";
    case "not-integer":
      return "Scores must be whole numbers.";
    case "negative":
      return "Scores can't be negative.";
    case "tied":
      return "Scores can't be level. One team has to win.";
    case "disagrees":
      return "The score and the winner don't match.";
  }
}

/** Whether both score fields are empty: the Score is optional. */
function noScore(raw: [string, string]): boolean {
  return raw[0].trim() === "" && raw[1].trim() === "";
}

/** The two fields as a valid Score, or what is wrong with them. */
export function checkScore(
  raw: [string, string],
): { problem: OutcomeProblem; score: null } | { problem: null; score: [number, number] } {
  if (raw[0].trim() === "" || raw[1].trim() === "") return { problem: "missing", score: null };
  const score: [number, number] = [Number(raw[0].trim()), Number(raw[1].trim())];
  if (score.some((value) => Number.isNaN(value))) return { problem: "not-integer", score: null };
  const problem = validateScore(score);
  return problem ? { problem, score: null } : { problem: null, score };
}

/** The Team a valid Score makes the Winner, or null when the fields don't hold one yet. */
export function winnerFromFields(raw: [string, string]): Side | null {
  const check = checkScore(raw);
  return check.score ? scoreWinner(check.score) : null;
}

/**
 * What the End match dialog saves: the picked Winner, with the Score when one is entered.
 * A Score's Winner must be the picked Team.
 */
export function checkOutcome(
  raw: [string, string],
  picked: Side | null,
):
  | { problem: OutcomeProblem; outcome: null }
  | { problem: null; outcome: Exclude<MatchOutcome, null> } {
  if (noScore(raw)) {
    return picked === null
      ? { problem: "no-winner", outcome: null }
      : { problem: null, outcome: { winner: picked } };
  }
  const check = checkScore(raw);
  if (check.problem !== null) return { problem: check.problem, outcome: null };
  if (picked !== null && scoreWinner(check.score) !== picked) {
    return { problem: "disagrees", outcome: null };
  }
  return { problem: null, outcome: check.score };
}
