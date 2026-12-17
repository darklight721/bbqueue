import { SKILL_LEVELS, type Court, type Session, type SkillLevel } from "../types.ts";

/**
 * The hard rules of ADR-0011 on top of ADR-0009: Court levels (who may be picked onto a Court)
 * and Fixed partners (two players picked together, always as one Team, or not at all).
 */

/** A Court with Court levels needs at least this many Session players who fit to fill a Lineup. */
export const PLAYERS_PER_COURT = 4;

/** True when the Court allows only some Skill levels. */
export function isRestricted(court: Pick<Court, "levels">): boolean {
  return court.levels !== undefined;
}

/** Whether a player of `skill` can be picked onto `court`. */
export function fitsCourt(court: Pick<Court, "levels">, skill: SkillLevel): boolean {
  return court.levels === undefined || court.levels.includes(skill);
}

/**
 * Court levels as stored: in `SKILL_LEVELS` order without repeats, and absent (undefined) when
 * every Skill level is allowed. Unknown values are dropped.
 */
export function normalizeLevels(levels: readonly unknown[]): SkillLevel[] | undefined {
  const kept = SKILL_LEVELS.filter((level) => levels.includes(level));
  return kept.length === SKILL_LEVELS.length ? undefined : kept;
}

/**
 * How many Session players fit a selection of Court levels: those whose Skill level is selected
 * and whose Fixed partner, if they have one, fits too (they can only be picked together).
 * Sitting out counts, removed doesn't. Edit court warns when this is under `PLAYERS_PER_COURT`.
 */
export function playersWhoFit(session: Session, selected: readonly SkillLevel[]): number {
  const fitting = session.players
    .filter((player) => !player.removed && selected.includes(player.skill))
    .map((player) => player.id);
  return keepWholePairs(fitting, partnerMap(session)).length;
}

/**
 * The Court levels to save for a selection of chips: exactly the selected levels, or every Skill
 * level (unrestricted) when none is selected (ADR-0011).
 */
export function levelsToSave(selected: readonly SkillLevel[]): SkillLevel[] {
  if (selected.length === 0) return [...SKILL_LEVELS];
  return SKILL_LEVELS.filter((level) => selected.includes(level));
}

/**
 * Fixed partners among the Session players who aren't removed: playerId → their Fixed partner's
 * id. Only links that point back at the same player count.
 */
export function partnerMap(session: Session): Map<string, string> {
  const active = new Map(
    session.players.filter((player) => !player.removed).map((player) => [player.id, player]),
  );
  const partners = new Map<string, string>();
  for (const player of active.values()) {
    const other = player.fixedPartnerId ? active.get(player.fixedPartnerId) : undefined;
    if (other && other.id !== player.id && other.fixedPartnerId === player.id) {
      partners.set(player.id, other.id);
    }
  }
  return partners;
}

/** Drop anyone whose Fixed partner isn't in `ids` too (keeps the order). */
export function keepWholePairs(
  ids: readonly string[],
  partners: ReadonlyMap<string, string>,
): string[] {
  const set = new Set(ids);
  return ids.filter((id) => {
    const partner = partners.get(id);
    return partner === undefined || set.has(partner);
  });
}

/**
 * `ids` as units: a Fixed pair is one unit of two (in the order its first member appears), anyone
 * else a unit of one. `ids` must hold whole pairs.
 */
export function unitsOf(ids: readonly string[], partners: ReadonlyMap<string, string>): string[][] {
  const seen = new Set<string>();
  const units: string[][] = [];
  for (const id of ids) {
    if (seen.has(id)) continue;
    const partner = partners.get(id);
    if (partner !== undefined && ids.includes(partner)) {
      seen.add(id).add(partner);
      units.push([id, partner]);
    } else {
      seen.add(id);
      units.push([id]);
    }
  }
  return units;
}
