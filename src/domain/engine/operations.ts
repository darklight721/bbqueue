import type {
  Court,
  Match,
  PointSystem,
  Session,
  SessionPlayer,
  EndedSession,
  SkillLevel,
  Team,
} from "../types.ts";
import {
  defaultCourtName,
  findDuplicateName,
  namesEqual,
  normalizeCourtName,
  normalizeName,
  validateCourtName,
} from "../validation.ts";
import { makeId, type EngineContext } from "./context.ts";
import { dropLoneCourtLevels, normalizeLevels } from "./hardRules.ts";
import {
  fillLineups,
  releasePlayers,
  rehashLineup,
  setLineup,
  settleLineups,
  swapLineup,
  updateCourt,
} from "./lineups.ts";
import { canMoveQueue, clearPlayerFromQueues, queueTeams } from "./queues.ts";
import { rehashAllLineups } from "./rehashAll.ts";
import { validateScore } from "./scoring.ts";
import {
  busyPlayerIds,
  freePlayerIds,
  heldPlayerIds,
  makeEnv,
  rehashBlockReason,
} from "./select.ts";
import { toEndedSession } from "./endedSession.ts";
import { isIdle } from "./stats.ts";

export const MAX_COURTS = 10;

type Ok = { ok: true; session: Session };
type Fail<Reason extends string> = { ok: false; reason: Reason };
export type Result<Reason extends string> = Ok | Fail<Reason>;

const ok = (session: Session): Ok => ({ ok: true, session });
const fail = <Reason extends string>(reason: Reason): Fail<Reason> => ({ ok: false, reason });

// -------------------------------------------------------------------- creation

export interface NewPlayerInput {
  name: string;
  skill: SkillLevel;
  clubPlayerId?: string | null;
  /** The Account the Club player is linked to; copied into the Session player (ADR-0002). */
  accountId?: string;
}

export interface CreateSessionInput {
  name: string;
  clubId: string | null;
  /** The Club's name at Start; null when there is no Club. */
  clubName: string | null;
  pointSystem: PointSystem;
  plannedHours: number;
  courts: number;
  players: NewPlayerInput[];
}

function snapshotPlayer(input: NewPlayerInput, ctx: EngineContext): SessionPlayer {
  return {
    id: makeId(ctx),
    name: normalizeName(input.name),
    skill: input.skill,
    clubPlayerId: input.clubPlayerId ?? null,
    ...(input.accountId ? { accountId: input.accountId } : {}),
    sittingOut: false,
    removed: false,
    joinedAt: ctx.now,
  };
}

/** New Session: snapshot players (ADR-0002), Courts 1..n, initial Lineups. */
export function createSession(input: CreateSessionInput, ctx: EngineContext): Session {
  const courts: Court[] = Array.from({ length: input.courts }, (_, i) => ({
    id: makeId(ctx),
    number: i + 1,
    name: defaultCourtName(i + 1),
    lineup: null,
    activeMatchId: null,
  }));
  const session: Session = {
    id: makeId(ctx),
    name: input.name,
    clubId: input.clubId,
    clubName: input.clubName,
    pointSystem: input.pointSystem,
    plannedHours: input.plannedHours,
    startedAt: ctx.now,
    players: input.players.map((player) => snapshotPlayer(player, ctx)),
    courts,
    matches: [],
    queues: [],
    streakResetAt: {},
  };
  return fillLineups(session, ctx);
}

export type CreateSessionError =
  | "name-required"
  | "courts-out-of-range"
  | "hours-out-of-range"
  | "too-few-players"
  | "player-name-required"
  | "duplicate-name";

export const MIN_PLAYERS = 4;
export const MIN_HOURS = 1;
export const MAX_HOURS = 12;

/** Everything wrong with a `createSession` input; empty means it is safe to create. */
export function validateCreateSessionInput(input: CreateSessionInput): CreateSessionError[] {
  const errors: CreateSessionError[] = [];
  if (normalizeName(input.name) === "") errors.push("name-required");
  if (!Number.isInteger(input.courts) || input.courts < 1 || input.courts > MAX_COURTS) {
    errors.push("courts-out-of-range");
  }
  if (!(input.plannedHours >= MIN_HOURS && input.plannedHours <= MAX_HOURS)) {
    errors.push("hours-out-of-range");
  }
  if (input.players.length < MIN_PLAYERS) errors.push("too-few-players");
  const names = input.players.map((player) => player.name);
  if (names.some((name) => normalizeName(name) === "")) errors.push("player-name-required");
  if (
    names.some((name, i) => name.trim() !== "" && findDuplicateName(name, names.slice(0, i)) !== -1)
  ) {
    errors.push("duplicate-name");
  }
  return errors;
}

export function fill(session: Session, ctx: EngineContext): Session {
  return fillLineups(session, ctx);
}

// -------------------------------------------------------------------- lineups

export function rehashCourt(
  session: Session,
  courtId: string,
  ctx: EngineContext,
): Result<"court-not-found" | "court-busy" | "no-other-balanced-teams"> {
  const court = session.courts.find((candidate) => candidate.id === courtId);
  if (!court) return fail("court-not-found");
  if (!isIdle(court)) return fail("court-busy");
  const next = rehashLineup(session, courtId, ctx);
  return next ? ok(next) : fail("no-other-balanced-teams");
}

/**
 * Why Rehash on this Court can't bring anybody else in (the app asks before doing more), or null
 * when Rehash can act straight away. See `rehashBlockReason`.
 */
export function rehashBlock(
  session: Session,
  courtId: string,
  ctx: EngineContext,
): { reason: "rest" | "fairness" | "waited" | "balance"; newTeams: boolean } | null {
  const court = session.courts.find((candidate) => candidate.id === courtId);
  if (!court || !isIdle(court)) return null;
  return rehashBlockReason(session, court, makeEnv(session, ctx));
}

/** "Swap anyway": one player comes into the Court's Lineup, ignoring Rest and Fairness. */
export function swapIntoLineup(
  session: Session,
  courtId: string,
  ctx: EngineContext,
): Result<"court-not-found" | "court-busy" | "nobody-to-swap"> {
  const court = session.courts.find((candidate) => candidate.id === courtId);
  if (!court) return fail("court-not-found");
  if (!isIdle(court)) return fail("court-busy");
  const swapped = swapLineup(session, courtId, ctx);
  return swapped ? ok(swapped) : fail("nobody-to-swap");
}

function canRehashAll(session: Session): boolean {
  return session.courts.filter(isIdle).length >= 2;
}

export function rehashAll(session: Session, ctx: EngineContext): Result<"not-enough-idle-courts"> {
  if (!canRehashAll(session)) return fail("not-enough-idle-courts");
  return ok(rehashAllLineups(session, ctx));
}

// --------------------------------------------------------------------- matches

/**
 * Players who get a Rest from a Match starting now: Free, not in it, and not held by another
 * Court's Lineup (a player already lined up for another Court is on their way to play).
 */
function restingAtStart(session: Session, courtId: string, inMatch: ReadonlySet<string>): string[] {
  const held = heldPlayerIds(session, courtId);
  return freePlayerIds(session).filter((id) => !inMatch.has(id) && !held.has(id));
}

function beginMatch(
  session: Session,
  court: Court,
  teams: [Team, Team],
  ctx: EngineContext,
): Session {
  const inMatch = new Set<string>([...teams[0], ...teams[1]]);
  const match: Match = {
    id: makeId(ctx),
    number: null,
    courtNumber: court.number,
    courtId: court.id,
    courtName: court.name,
    teams,
    freeAtStart: restingAtStart(session, court.id, inMatch),
    startedAt: ctx.now,
    target: session.pointSystem,
    endedAt: null,
    score: null,
    status: "active",
  };
  const started: Session = { ...session, matches: [...session.matches, match] };
  return updateCourt(started, court.id, (c) => ({ ...c, lineup: null, activeMatchId: match.id }));
}

export function startMatch(
  session: Session,
  courtId: string,
  ctx: EngineContext,
): Result<"court-not-found" | "court-busy" | "no-lineup"> {
  const court = session.courts.find((candidate) => candidate.id === courtId);
  if (!court) return fail("court-not-found");
  if (!isIdle(court)) return fail("court-busy");
  if (!court.lineup) return fail("no-lineup");
  return ok(beginMatch(session, court, court.lineup.teams, ctx));
}

export type MoveQueueReason =
  | "queue-not-found"
  | "court-not-found"
  | "court-busy"
  | "queue-incomplete"
  | "player-not-found"
  | "player-on-court"
  | "player-level";

/** Start a Queue's hand-built Teams on an Idle Court, overriding that Court's Lineup. */
export function moveQueueToCourt(
  session: Session,
  queueId: string,
  courtId: string,
  ctx: EngineContext,
): Result<MoveQueueReason> {
  const queue = session.queues.find((candidate) => candidate.id === queueId);
  if (!queue) return fail("queue-not-found");
  const court = session.courts.find((candidate) => candidate.id === courtId);
  if (!court) return fail("court-not-found");
  const check = canMoveQueue(session, queue, court);
  if (!check.ok) return fail(check.reason);
  const teams = queueTeams(queue)!;
  const queued = new Set<string>([...teams[0], ...teams[1]]);

  const back: Session = {
    ...session,
    players: session.players.map((player) =>
      queued.has(player.id) ? { ...player, sittingOut: false } : player,
    ),
    queues: session.queues.filter((candidate) => candidate.id !== queueId),
  };
  const cleared = setLineup(back, court.id, null);
  const started = beginMatch(cleared, court, teams, ctx);
  const released = releasePlayers(started, [...queued], ctx);
  // The Lineups other Courts hold once the queued players have left them decide who rests.
  // Players left in this Court's own Lineup are Free, so they still get the Rest.
  const matchId = started.matches.at(-1)!.id;
  const rested = restingAtStart({ ...cleared, courts: released.courts }, court.id, queued);
  const settled: Session = {
    ...released,
    matches: released.matches.map((match) =>
      match.id === matchId ? { ...match, freeAtStart: rested } : match,
    ),
  };
  return ok(fillLineups(settled, ctx));
}

function renumberEnded(matches: readonly Match[]): Match[] {
  const order = matches
    .filter((match) => match.status === "ended")
    .sort(
      (a, b) =>
        (a.endedAt ?? 0) - (b.endedAt ?? 0) ||
        (a.number ?? Infinity) - (b.number ?? Infinity) ||
        a.startedAt - b.startedAt,
    );
  const numbers = new Map(order.map((match, index) => [match.id, index + 1]));
  return matches.map((match) =>
    numbers.has(match.id) ? { ...match, number: numbers.get(match.id)! } : match,
  );
}

export function endMatch(
  session: Session,
  matchId: string,
  score: [number, number] | null,
  ctx: EngineContext,
): Result<"match-not-found" | "match-not-active" | "invalid-score"> {
  const match = session.matches.find((candidate) => candidate.id === matchId);
  if (!match) return fail("match-not-found");
  if (match.status !== "active") return fail("match-not-active");
  if (score !== null && validateScore(score, match.target) !== null) {
    return fail("invalid-score");
  }
  const ended = session.matches.map((candidate) =>
    candidate.id === matchId
      ? { ...candidate, status: "ended" as const, endedAt: ctx.now, score }
      : candidate,
  );
  const next: Session = {
    ...session,
    streakResetAt: applyDeferredRests(session, match, ctx.now),
    matches: renumberEnded(ended),
    courts: session.courts.map((court) =>
      court.activeMatchId === matchId ? { ...court, activeMatchId: null } : court,
    ),
  };
  return ok(fillLineups(next, ctx));
}

/**
 * "Sitting out after this match": players who sat out while on court get their Streak reset
 * when that match ends or is removed. The match itself still counts normally.
 */
function applyDeferredRests(session: Session, match: Match, now: number): Record<string, number> {
  const resets = { ...session.streakResetAt };
  for (const id of [...match.teams[0], ...match.teams[1]]) {
    if (session.players.find((player) => player.id === id)?.sittingOut) resets[id] = now;
  }
  return resets;
}

/**
 * Delete a Match as if it never happened.
 *
 * Known trade-off: Matches that started while this one was Active recorded its players as
 * not Free, so those players lose the Rest credit they would otherwise have earned from them.
 */
export function removeMatch(
  session: Session,
  matchId: string,
  ctx: EngineContext,
): Result<"match-not-found"> {
  if (!session.matches.some((match) => match.id === matchId)) return fail("match-not-found");
  const removed = session.matches.find((match) => match.id === matchId)!;
  const next: Session = {
    ...session,
    streakResetAt:
      removed.status === "active"
        ? applyDeferredRests(session, removed, ctx.now)
        : session.streakResetAt,
    matches: renumberEnded(session.matches.filter((match) => match.id !== matchId)),
    courts: session.courts.map((court) =>
      court.activeMatchId === matchId ? { ...court, activeMatchId: null } : court,
    ),
  };
  return ok(fillLineups(next, ctx));
}

// ---------------------------------------------------------------------- courts

/** A new Court goes last, on the next number whose default name no Court has taken. */
export function addCourt(session: Session, ctx: EngineContext): Result<"max-courts"> {
  if (session.courts.length >= MAX_COURTS) return fail("max-courts");
  const names = session.courts.map((court) => court.name);
  let number = Math.max(0, ...session.courts.map((court) => court.number)) + 1;
  while (findDuplicateName(defaultCourtName(number), names) !== -1) number += 1;
  const court: Court = {
    id: makeId(ctx),
    number,
    name: defaultCourtName(number),
    lineup: null,
    activeMatchId: null,
  };
  const courts = [...session.courts, court].sort((a, b) => a.number - b.number);
  return ok(fillLineups({ ...session, courts }, ctx));
}

export function removeCourt(
  session: Session,
  courtId: string,
  ctx: EngineContext,
): Result<"court-not-found" | "court-busy"> {
  const court = session.courts.find((candidate) => candidate.id === courtId);
  if (!court) return fail("court-not-found");
  if (!isIdle(court)) return fail("court-busy");
  const next: Session = { ...session, courts: session.courts.filter((c) => c.id !== courtId) };
  return ok(fillLineups(next, ctx));
}

/**
 * Give a Court a new Court name, on the Matches played on it too: a rename corrects the label, it
 * doesn't move the court. Matches from before Courts had names say which Court only while Active.
 */
export function renameCourt(
  session: Session,
  courtId: string,
  name: string,
): Result<"court-not-found" | "name-required" | "name-too-long" | "duplicate-name"> {
  const court = session.courts.find((candidate) => candidate.id === courtId);
  if (!court) return fail("court-not-found");
  const others = session.courts.filter((other) => other.id !== courtId).map((other) => other.name);
  const error = validateCourtName(name, others);
  if (error === "required") return fail("name-required");
  if (error === "too-long") return fail("name-too-long");
  if (error === "duplicate") return fail("duplicate-name");
  const courtName = normalizeCourtName(name);
  return ok({
    ...session,
    courts: session.courts.map((c) => (c.id === courtId ? { ...c, name: courtName } : c)),
    matches: session.matches.map((match) =>
      match.courtId === courtId || match.id === court.activeMatchId
        ? { ...match, courtName }
        : match,
    ),
  });
}

/**
 * Set a Court's Court levels (ADR-0011): the Skill levels a Session player needs to be picked onto
 * it. Every Skill level makes it unrestricted (stored as absent). Its Lineup is re-picked if it no
 * longer fits; an Active match keeps playing. For the Session only.
 */
export function setCourtLevels(
  session: Session,
  courtId: string,
  levels: readonly SkillLevel[],
  ctx: EngineContext,
): Result<"court-not-found" | "levels-required"> {
  const court = session.courts.find((candidate) => candidate.id === courtId);
  if (!court) return fail("court-not-found");
  const kept = normalizeLevels(levels);
  if (kept !== undefined && kept.length === 0) return fail("levels-required");
  const same =
    kept === undefined
      ? court.levels === undefined
      : court.levels !== undefined && kept.join() === court.levels.join();
  if (same) return ok(session);
  const changed = updateCourt(session, courtId, (c) => {
    const { levels: _old, ...rest } = c;
    return kept === undefined ? rest : { ...rest, levels: kept };
  });
  return ok(fillLineups(settleLineups(changed, ctx), ctx));
}

// --------------------------------------------------------------------- players

export function addPlayer(
  session: Session,
  input: NewPlayerInput,
  ctx: EngineContext,
): Result<"name-required" | "duplicate-name"> {
  const joined = joinPlayer(session, input, ctx);
  return joined.ok ? ok(fillLineups(joined.session, ctx)) : joined;
}

/**
 * Add several players in one change (late Club players and Guests together). All or nothing:
 * any player who can't join stops the whole change.
 */
export function addPlayers(
  session: Session,
  inputs: readonly NewPlayerInput[],
  ctx: EngineContext,
): Result<"name-required" | "duplicate-name"> {
  let next = session;
  for (const input of inputs) {
    const joined = joinPlayer(next, input, ctx);
    if (!joined.ok) return joined;
    next = joined.session;
  }
  return ok(fillLineups(next, ctx));
}

function joinPlayer(
  session: Session,
  input: NewPlayerInput,
  ctx: EngineContext,
): Result<"name-required" | "duplicate-name"> {
  const name = normalizeName(input.name);
  if (name === "") return fail("name-required");
  const others = session.players.filter((player) => !player.removed).map((player) => player.name);
  if (findDuplicateName(name, others) !== -1) return fail("duplicate-name");
  // A removed player comes back as themselves (same id and history): the same Club player,
  // or else the same name.
  const removed = session.players.filter((candidate) => candidate.removed);
  const returning =
    (input.clubPlayerId
      ? removed.find((candidate) => candidate.clubPlayerId === input.clubPlayerId)
      : undefined) ?? removed.find((candidate) => namesEqual(candidate.name, name));
  if (returning) {
    const { accountId: _previous, ...rest } = returning;
    // A Club player is copied again as they are now (ADR-0002), Account included.
    const accountId = input.clubPlayerId ? input.accountId : returning.accountId;
    const restored: SessionPlayer = {
      ...rest,
      name,
      skill: input.skill,
      clubPlayerId: input.clubPlayerId ?? returning.clubPlayerId,
      ...(accountId ? { accountId } : {}),
      removed: false,
      sittingOut: false,
    };
    const players = session.players.map((p) => (p.id === returning.id ? restored : p));
    return ok({ ...session, players });
  }
  const player = snapshotPlayer({ ...input, name }, ctx);
  return ok({ ...session, players: [...session.players, player] });
}

function findPlayer(session: Session, playerId: string): SessionPlayer | undefined {
  return session.players.find((player) => player.id === playerId && !player.removed);
}

export function removePlayer(
  session: Session,
  playerId: string,
  ctx: EngineContext,
): Result<"player-not-found" | "player-in-active-match"> {
  const leaving = findPlayer(session, playerId);
  if (!leaving) return fail("player-not-found");
  if (busyPlayerIds(session).has(playerId)) return fail("player-in-active-match");
  // Removing one of two Fixed partners ends the Fixed partners; the other stays (ADR-0011).
  // A Court left with only one level to choose from becomes unrestricted (ADR-0011).
  const marked: Session = dropLoneCourtLevels({
    ...session,
    players: session.players.map((player) =>
      player.id === playerId
        ? withoutPartner({ ...player, removed: true })
        : player.fixedPartnerId === playerId
          ? withoutPartner(player)
          : player,
    ),
  });
  const released = releasePlayers(clearPlayerFromQueues(marked, playerId), [playerId], ctx);
  return ok(fillLineups(released, ctx));
}

/**
 * Sit a player out or bring them back.
 *
 * Free / in a Lineup: the Streak resets now and a Lineup spot is replaced. On court: allowed,
 * but nothing changes until the Active match ends or is removed ("Sitting out after this
 * match"); the match counts normally and the Streak resets then.
 */
export function setSittingOut(
  session: Session,
  playerId: string,
  sittingOut: boolean,
  ctx: EngineContext,
): Result<"player-not-found"> {
  const player = findPlayer(session, playerId);
  if (!player) return fail("player-not-found");
  if (player.sittingOut === sittingOut) return ok(session);
  const onCourt = busyPlayerIds(session).has(playerId);
  const resetNow = sittingOut && !onCourt;
  const changed: Session = {
    ...session,
    players: session.players.map((p) => (p.id === playerId ? { ...p, sittingOut } : p)),
    streakResetAt: resetNow
      ? { ...session.streakResetAt, [playerId]: ctx.now }
      : session.streakResetAt,
  };
  const released = resetNow ? releasePlayers(changed, [playerId], ctx) : changed;
  return ok(fillLineups(released, ctx));
}

/**
 * Change a Session player's Skill level. It counts from the next Lineup the app picks: Lineups
 * already shown, Queues and Active matches stay as they are, except a Lineup on a Court whose
 * Court levels the player no longer fits, which is re-picked, and a Court left with only one level
 * to choose from, which becomes unrestricted (ADR-0011).
 */
export function setSkill(
  session: Session,
  playerId: string,
  skill: SkillLevel,
  ctx: EngineContext,
): Result<"player-not-found"> {
  const player = findPlayer(session, playerId);
  if (!player) return fail("player-not-found");
  if (player.skill === skill) return ok(session);
  if (!session.courts.some((court) => court.levels !== undefined)) {
    return ok({
      ...session,
      players: session.players.map((p) => (p.id === playerId ? { ...p, skill } : p)),
    });
  }
  // A Court left with only one level to choose from becomes unrestricted (ADR-0011).
  const changed = dropLoneCourtLevels({
    ...session,
    players: session.players.map((p) => (p.id === playerId ? { ...p, skill } : p)),
  });
  return ok(fillLineups(settleLineups(changed, ctx), ctx));
}

function withoutPartner(player: SessionPlayer): SessionPlayer {
  if (player.fixedPartnerId === undefined) return player;
  const { fixedPartnerId: _old, ...rest } = player;
  return rest;
}

/**
 * Make two Session players Fixed partners (ADR-0011), or (`partnerId` null) end the player's. Both
 * sides are set, and any earlier Fixed partners of either end. Every Lineup that holds only one of
 * two Fixed partners is re-picked as if that player had been released; Active matches and Queues
 * are left alone. For the Session only.
 */
export function setFixedPartner(
  session: Session,
  playerId: string,
  partnerId: string | null,
  ctx: EngineContext,
): Result<"player-not-found" | "same-player"> {
  const player = findPlayer(session, playerId);
  if (!player) return fail("player-not-found");
  if (partnerId === playerId) return fail("same-player");
  if (partnerId !== null && !findPlayer(session, partnerId)) return fail("player-not-found");
  if ((player.fixedPartnerId ?? null) === partnerId) return ok(session);
  const ending = new Set([playerId, ...(partnerId === null ? [] : [partnerId])]);
  const players = session.players.map((p) => {
    if (p.id === playerId) {
      return partnerId === null ? withoutPartner(p) : { ...p, fixedPartnerId: partnerId };
    }
    if (p.id === partnerId) return { ...p, fixedPartnerId: playerId };
    // Their earlier Fixed partners are on their own again.
    if (p.fixedPartnerId !== undefined && ending.has(p.fixedPartnerId)) return withoutPartner(p);
    return p;
  });
  return ok(fillLineups(settleLineups({ ...session, players }, ctx), ctx));
}

// ---------------------------------------------------------------- point system

/** Change the Point system for Matches started from now on; Active matches keep their Target. */
export function setPointSystem(
  session: Session,
  pointSystem: PointSystem,
  _ctx: EngineContext,
): Result<"invalid-point-system"> {
  if (pointSystem !== 21 && pointSystem !== 31) return fail("invalid-point-system");
  if (session.pointSystem === pointSystem) return ok(session);
  return ok({ ...session, pointSystem });
}

// ------------------------------------------------------------------ end session

/**
 * End every Active match without a score and slim the Session down to an Ended session.
 * Returns null when the Session has no Ended matches (nothing to keep).
 */
export function endSession(session: Session, ctx: EngineContext): EndedSession | null {
  const ended: Session = {
    ...session,
    matches: renumberEnded(
      session.matches.map((match) =>
        match.status === "active"
          ? { ...match, status: "ended" as const, endedAt: ctx.now, score: null }
          : match,
      ),
    ),
  };
  return toEndedSession(ended, ctx.now);
}
