import { SKILL_LABEL, type SkillLevel } from "../../../domain/types.ts";

/** Court levels in words: "Advanced", "Intermediate or Advanced". */
export function levelsText(levels: readonly SkillLevel[]): string {
  return levels.map((level) => SKILL_LABEL[level]).join(" or ");
}

/** What a restricted Court without a Lineup says: "Waiting for Advanced players". */
export function waitingText(levels: readonly SkillLevel[] | undefined): string {
  return levels ? `Waiting for ${levelsText(levels)} players` : "Waiting for players";
}
