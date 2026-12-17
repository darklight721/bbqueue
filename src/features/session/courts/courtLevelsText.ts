import { normalizeLevels, PLAYERS_PER_COURT } from "../../../domain/engine/index.ts";
import { SKILL_LABEL, type SkillLevel } from "../../../domain/types.ts";

/** Court levels in words: "Advanced", "Intermediate or Advanced". */
export function levelsText(levels: readonly SkillLevel[]): string {
  return levels.map((level) => SKILL_LABEL[level]).join(" or ");
}

/** What a restricted Court without a Lineup says: "Waiting for Advanced players". */
export function waitingText(levels: readonly SkillLevel[] | undefined): string {
  return levels ? `Waiting for ${levelsText(levels)} players` : "Waiting for players";
}

/**
 * The hint under Edit court's Court levels chips, for the `selected` levels and how many Session
 * players fit them (ADR-0011).
 */
export function levelsHint(selected: readonly SkillLevel[], fitting: number): string {
  // None or every level selected both save an unrestricted Court.
  if (selected.length === 0 || normalizeLevels(selected) === undefined) {
    return "Any level can be picked for this court.";
  }
  if (fitting === 0) return "No players fit this court.";
  if (fitting === 1) return "Only 1 player fits this court.";
  if (fitting < PLAYERS_PER_COURT) return `Only ${fitting} players fit this court.`;
  return "Only players of these levels are picked for this court.";
}
