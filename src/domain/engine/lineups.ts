import type { Court, Lineup, Session } from "../types.ts";
import type { EngineContext } from "./context.ts";
import { isRestricted } from "./hardRules.ts";
import {
  candidatesFor,
  lineupMisfits,
  lineupPlayerIds,
  makeEnv,
  pickDifferentLineup,
  pickLineup,
  pickSwapLineup,
  replaceInLineup,
  splitsPartners,
  type Env,
} from "./select.ts";
import { isIdle, sortedCourts } from "./stats.ts";

export function setLineup(session: Session, courtId: string, lineup: Lineup | null): Session {
  return {
    ...session,
    courts: session.courts.map((court) => (court.id === courtId ? { ...court, lineup } : court)),
  };
}

export function updateCourt(
  session: Session,
  courtId: string,
  change: (court: Court) => Court,
): Session {
  return {
    ...session,
    courts: session.courts.map((court) => (court.id === courtId ? change(court) : court)),
  };
}

/**
 * The order Courts get their Lineups in (ADR-0011): restricted Courts first, the one with the
 * fewest Candidates who fit first, then unrestricted Courts by number.
 */
export function fillOrder(session: Session, courts: readonly Court[]): Court[] {
  const fitting = new Map(
    courts.filter(isRestricted).map((court) => [court.id, candidatesFor(session, court.id).length]),
  );
  return [...courts].sort((a, b) => {
    const restricted = Number(isRestricted(b)) - Number(isRestricted(a));
    if (restricted !== 0) return restricted;
    if (isRestricted(a)) return fitting.get(a.id)! - fitting.get(b.id)! || a.number - b.number;
    return a.number - b.number;
  });
}

/**
 * Give every Idle Court without a Lineup one, in `fillOrder`. Never changes existing Lineups.
 */
export function fillLineups(session: Session, ctx: EngineContext): Session {
  const env = makeEnv(session, ctx);
  let current = session;
  const empty = sortedCourts(session).filter((court) => isIdle(court) && court.lineup === null);
  for (const court of fillOrder(session, empty)) {
    const lineup = pickLineup(current, court.id, env);
    if (lineup) current = setLineup(current, court.id, lineup);
  }
  return current;
}

/**
 * Re-pick one Court's Lineup, different from the current one (see `pickDifferentLineup`).
 * Null when nothing different fits the balance limit: the caller keeps the Session as it is.
 * A Court without a Lineup just gets one when it can.
 */
export function rehashLineup(
  session: Session,
  courtId: string,
  ctx: EngineContext,
): Session | null {
  const court = session.courts.find((candidate) => candidate.id === courtId);
  if (!court) return session;
  const lineup = pickDifferentLineup(session, court, makeEnv(session, ctx));
  // Players who left this Lineup may be what a restricted Court was waiting for.
  if (lineup) return fillLineups(setLineup(session, courtId, lineup), ctx);
  return court.lineup ? null : session;
}

/** "Swap anyway": bring one player into the Court's Lineup, ignoring Rest and Fairness. Null when nobody can come in. */
export function swapLineup(session: Session, courtId: string, ctx: EngineContext): Session | null {
  const court = session.courts.find((candidate) => candidate.id === courtId);
  if (!court) return null;
  const lineup = pickSwapLineup(session, court, makeEnv(session, ctx));
  return lineup ? fillLineups(setLineup(session, courtId, lineup), ctx) : null;
}

/**
 * Replace each of `playerIds` in whichever Lineups hold them (only that player is swapped, with
 * their Fixed partner if they had one in it; a Lineup with no Candidate left becomes null). Then
 * every Lineup that breaks a hard rule is put right (`settleLineups`). Callers must already have
 * made the players unavailable (removed, sitting out, or in an Active match).
 */
export function releasePlayers(
  session: Session,
  playerIds: readonly string[],
  ctx: EngineContext,
): Session {
  const env = makeEnv(session, ctx);
  let current = session;
  for (const { id: courtId } of sortedCourts(session)) {
    for (const playerId of playerIds) {
      const court = current.courts.find((candidate) => candidate.id === courtId)!;
      if (!lineupPlayerIds(court.lineup).includes(playerId)) continue;
      current = setLineup(current, courtId, replaceInLineup(current, court, playerId, env));
    }
  }
  return settleWith(current, env);
}

/**
 * Re-pick every Idle Court's Lineup that breaks a hard rule (ADR-0011): players who no longer fit
 * its Court levels, or hold only one of two Fixed partners, are replaced as if released; Fixed
 * partners split over both Teams are put on one. Other Lineups stay as they are.
 */
export function settleLineups(session: Session, ctx: EngineContext): Session {
  return settleWith(session, makeEnv(session, ctx));
}

function settleWith(session: Session, env: Env): Session {
  let current = session;
  for (const { id: courtId } of sortedCourts(session)) {
    const court = current.courts.find((candidate) => candidate.id === courtId)!;
    if (!isIdle(court) || !court.lineup) continue;
    const misfits = lineupMisfits(current, court);
    if (misfits.length > 0 || splitsPartners(current, court.lineup)) {
      current = setLineup(current, courtId, replaceInLineup(current, court, misfits, env));
    }
  }
  return current;
}
