import type { Court, Lineup, Session } from "../types.ts";
import type { EngineContext } from "./context.ts";
import { fitsCourt, partnerMap } from "./hardRules.ts";
import { fillLineups, setLineup } from "./lineups.ts";
import type { Result } from "./operations.ts";
import { busyPlayerIds, lineupPlayerIds, makeEnv, replaceInLineup } from "./select.ts";
import { isIdle } from "./stats.ts";

/**
 * Replace (GLOSSARY, ADR-0011): the Session host puts a Session player of their choosing into one
 * spot of an Idle Court's Lineup. Hard rules hold (Court levels, Fixed partners); Rest and Fairness
 * are ignored on purpose.
 */

/** Where a player who could come in is now. */
export type ReplaceGroup = "free" | "other-lineup" | "opponent";

/** Why a player can't come in. */
export type ReplaceBlock = "doesnt-fit" | "fixed-partner";

export interface ReplaceOption {
  playerId: string;
  group: ReplaceGroup;
  /** "other-lineup": the Court whose Lineup they are in now. */
  fromCourtId: string | null;
  blocked: ReplaceBlock | null;
  /** "other-lineup", not blocked: taking them leaves `fromCourtId` without a Lineup. */
  leavesCourtEmpty: boolean;
}

export type ReplaceFailure =
  | "court-not-found"
  | "court-busy"
  | "not-in-lineup"
  | "player-not-available"
  | ReplaceBlock;

type Spot = { team: 0 | 1; slot: 0 | 1 };

function spotOf(lineup: Lineup, playerId: string): Spot | null {
  for (const team of [0, 1] as const) {
    const slot = lineup.teams[team].indexOf(playerId);
    if (slot === 0 || slot === 1) return { team, slot };
  }
  return null;
}

function withPlayerAt(lineup: Lineup, spot: Spot, playerId: string): Lineup {
  const teams = lineup.teams.map((team) => [...team]) as Lineup["teams"];
  teams[spot.team][spot.slot] = playerId;
  return { teams };
}

/** The Idle Court holding a Lineup with `playerId` in it, or null. */
function idleCourtWithLineup(session: Session, courtId: string, playerId: string): Court | null {
  const court = session.courts.find((candidate) => candidate.id === courtId);
  if (!court || !isIdle(court) || !court.lineup) return null;
  return spotOf(court.lineup, playerId) ? court : null;
}

/** True when `playerId` in this Court's Lineup can be replaced: they have no Fixed partner. */
export function canReplace(session: Session, courtId: string, playerId: string): boolean {
  return (
    idleCourtWithLineup(session, courtId, playerId) !== null && !partnerMap(session).has(playerId)
  );
}

/** Where `inId` is relative to `court`'s Lineup and the other Courts, before any rule check. */
function locate(
  session: Session,
  court: Court,
  outId: string,
  inId: string,
): { group: ReplaceGroup; fromCourt: Court | null } | null {
  const lineup = court.lineup!;
  const player = session.players.find((candidate) => candidate.id === inId);
  if (!player || player.removed || player.sittingOut) return null;
  if (busyPlayerIds(session).has(inId)) return null;
  const outSpot = spotOf(lineup, outId)!;
  const inSpot = spotOf(lineup, inId);
  if (inSpot) return inSpot.team === outSpot.team ? null : { group: "opponent", fromCourt: null };
  const fromCourt = session.courts.find(
    (other) => other.id !== court.id && lineupPlayerIds(other.lineup).includes(inId),
  );
  if (fromCourt) return isIdle(fromCourt) ? { group: "other-lineup", fromCourt } : null;
  return { group: "free", fromCourt: null };
}

function blockOf(session: Session, court: Court, inId: string): ReplaceBlock | null {
  if (partnerMap(session).has(inId)) return "fixed-partner";
  const player = session.players.find((candidate) => candidate.id === inId)!;
  return fitsCourt(court, player.skill) ? null : "doesnt-fit";
}

/**
 * Put `inId` into `outId`'s spot of the Court's Lineup. `outId` becomes free, except when `inId` is
 * an Opponent in this Lineup: then the two trade places. When `inId` comes from another Court's
 * Lineup, that spot is filled by the app's usual rules (as when a player sits out), which may leave
 * that Court without a Lineup. Then every Idle Court without a Lineup gets one if it can.
 */
export function replaceLineupPlayer(
  session: Session,
  courtId: string,
  outId: string,
  inId: string,
  ctx: EngineContext,
): Result<ReplaceFailure> {
  const court = session.courts.find((candidate) => candidate.id === courtId);
  if (!court) return { ok: false, reason: "court-not-found" };
  if (!isIdle(court)) return { ok: false, reason: "court-busy" };
  if (!court.lineup || !spotOf(court.lineup, outId)) return { ok: false, reason: "not-in-lineup" };
  if (partnerMap(session).has(outId)) return { ok: false, reason: "fixed-partner" };
  const where = locate(session, court, outId, inId);
  if (!where) return { ok: false, reason: "player-not-available" };
  const blocked = blockOf(session, court, inId);
  if (blocked) return { ok: false, reason: blocked };

  const lineup = court.lineup;
  const outSpot = spotOf(lineup, outId)!;
  let next: Session;
  if (where.group === "opponent") {
    const inSpot = spotOf(lineup, inId)!;
    next = setLineup(
      session,
      courtId,
      withPlayerAt(withPlayerAt(lineup, outSpot, inId), inSpot, outId),
    );
  } else {
    next = setLineup(session, courtId, withPlayerAt(lineup, outSpot, inId));
  }
  if (where.fromCourt) {
    // `inId` is now held by this Court, and `outId` is free: a Candidate for the spot left behind.
    const from = next.courts.find((candidate) => candidate.id === where.fromCourt!.id)!;
    next = setLineup(next, from.id, replaceInLineup(next, from, inId, makeEnv(session, ctx)));
  }
  return { ok: true, session: fillLineups(next, ctx) };
}

/**
 * Everyone who could take `outId`'s spot in the Court's Lineup, with their group and whether a hard
 * rule keeps them out. Leaves out `outId`, their teammate, and players who can't play now (in an
 * Active match, Sitting out, removed). Null when `outId` can't be replaced (`canReplace`).
 */
export function replaceOptions(
  session: Session,
  courtId: string,
  outId: string,
  ctx: EngineContext,
): ReplaceOption[] | null {
  if (!canReplace(session, courtId, outId)) return null;
  const court = session.courts.find((candidate) => candidate.id === courtId)!;
  const options: ReplaceOption[] = [];
  for (const player of session.players) {
    if (player.id === outId) continue;
    const where = locate(session, court, outId, player.id);
    if (!where) continue;
    const blocked = blockOf(session, court, player.id);
    let leavesCourtEmpty = false;
    if (where.fromCourt && !blocked) {
      // Run it, so the sheet and the change can't disagree.
      const result = replaceLineupPlayer(session, courtId, outId, player.id, ctx);
      leavesCourtEmpty =
        result.ok &&
        result.session.courts.find((other) => other.id === where.fromCourt!.id)?.lineup === null;
    }
    options.push({
      playerId: player.id,
      group: where.group,
      fromCourtId: where.fromCourt?.id ?? null,
      blocked,
      leavesCourtEmpty,
    });
  }
  return options;
}
