import type { Court, Lineup, Session, SkillLevel, Team } from "../types.ts";
import { SKILL_VALUE } from "../types.ts";
import type { EngineContext } from "./context.ts";
import { fitsCourt, keepWholePairs, partnerMap, unitsOf } from "./hardRules.ts";
import { countPlayers } from "./spare.ts";
import { buildHistory, matchPlayerIds, type History, type PlayerHistory } from "./stats.ts";

/** The field is cut to this many best-placed players before enumerating combinations. */
const MAX_POOL = 12;

export type Split = [Team, Team];
type Score = number[];

/** Everything selection needs, computed once per operation. */
export interface Env {
  history: History;
  skill: ReadonlyMap<string, number>;
  rng: () => number;
  /**
   * Rests in a row at which a player is picked before Mixing gets a say:
   * max(2 × Courts, floor(players / 4)), players = Session players not removed and not Sitting out.
   */
  restsLimit: number;
  /** Fixed partners (ADR-0011): playerId → partner id. Absent or empty when there are none. */
  partner?: ReadonlyMap<string, string>;
  /**
   * The numbers the soft rules rank a player by: Fixed partners both get the worse of their two
   * (see `rankOf`). Absent when there are no Fixed partners: then it is `history.byPlayer`.
   */
  rank?: ReadonlyMap<string, PlayerHistory>;
}

export function makeEnv(session: Session, ctx: EngineContext): Env {
  const history = buildHistory(session, ctx.now);
  const partner = partnerMap(session);
  return {
    history,
    skill: new Map(session.players.map((player) => [player.id, SKILL_VALUE[player.skill]])),
    rng: ctx.rng,
    restsLimit: Math.max(2 * session.courts.length, Math.floor(countPlayers(session) / 4)),
    partner,
    rank: partner.size > 0 ? mergedRanks(history, partner) : undefined,
  };
}

/**
 * Fixed partners are placed by whichever of the two is owed less (ADR-0011): the longer Streak,
 * the fewer Rests in a row, the more Matches (in the window and overall) and the shorter Wait.
 */
function mergedRanks(
  history: History,
  partner: ReadonlyMap<string, string>,
): Map<string, PlayerHistory> {
  const rank = new Map(history.byPlayer);
  for (const [id, otherId] of partner) {
    const own = history.byPlayer.get(id);
    const other = history.byPlayer.get(otherId);
    if (!own || !other) continue;
    rank.set(id, {
      streak: Math.max(own.streak, other.streak),
      recent: Math.max(own.recent, other.recent),
      total: Math.max(own.total, other.total),
      played: own.played,
      rests: Math.min(own.rests, other.rests),
      wait: Math.min(own.wait, other.wait),
    });
  }
  return rank;
}

/** A player's numbers for the soft rules: their own, or the worse of a Fixed pair's. */
export function rankOf(env: Env, id: string): PlayerHistory {
  return env.rank?.get(id) ?? env.history.byPlayer.get(id)!;
}

function partnersOf(env: Env): ReadonlyMap<string, string> {
  return env.partner ?? NO_PARTNERS;
}

const NO_PARTNERS: ReadonlyMap<string, string> = new Map();

/** True when `a` and `b` are Fixed partners. */
export function areFixedPartners(env: Env, a: string, b: string): boolean {
  return env.partner?.get(a) === b;
}

// ---------------------------------------------------------------- availability

export function busyPlayerIds(session: Session): Set<string> {
  const ids = new Set<string>();
  for (const match of session.matches) {
    if (match.status === "active") for (const id of matchPlayerIds(match)) ids.add(id);
  }
  return ids;
}

export function lineupPlayerIds(lineup: Lineup | null): string[] {
  return lineup ? [...lineup.teams[0], ...lineup.teams[1]] : [];
}

/** Players held by Lineups, optionally ignoring one Court's Lineup. */
export function heldPlayerIds(session: Session, exceptCourtId?: string): Set<string> {
  const ids = new Set<string>();
  for (const court of session.courts) {
    if (court.id === exceptCourtId) continue;
    for (const id of lineupPlayerIds(court.lineup)) ids.add(id);
  }
  return ids;
}

/** Free players: in the Session, not removed, not Sitting out, not in an Active match. */
export function freePlayerIds(session: Session): string[] {
  const busy = busyPlayerIds(session);
  return session.players
    .filter((player) => !player.removed && !player.sittingOut && !busy.has(player.id))
    .map((player) => player.id);
}

function skillOf(session: Session): (id: string) => SkillLevel {
  const skills = new Map(session.players.map((player) => [player.id, player.skill]));
  return (id) => skills.get(id) ?? "intermediate";
}

/**
 * Candidates for a Lineup on `courtId` (ADR-0011 hard rules included): Free, not held by a Lineup
 * on another Court, fitting the Court's levels, and with their Fixed partner a Candidate too.
 */
export function candidatesFor(session: Session, courtId: string): string[] {
  const court = session.courts.find((candidate) => candidate.id === courtId);
  const held = heldPlayerIds(session, courtId);
  const skill = skillOf(session);
  const ids = freePlayerIds(session).filter(
    (id) => !held.has(id) && (!court || fitsCourt(court, skill(id))),
  );
  return keepWholePairs(ids, partnerMap(session));
}

/**
 * Free players held by no Lineup whose Fixed partner is too: who Up next and Rehash all pick from
 * (Court levels aside). A player whose Fixed partner is Sitting out or on court waits.
 */
export function availablePlayerIds(session: Session): string[] {
  const held = heldPlayerIds(session);
  return keepWholePairs(
    freePlayerIds(session).filter((id) => !held.has(id)),
    partnerMap(session),
  );
}

// --------------------------------------------------------------------- ranking
//
// Soft rules in strict priority (ADR-0009): Rest, Rests in a row (limit max(2 × Courts,
// floor(players / 4))), Fairness with a one-Match tolerance ("owed a place"), Team balance
// exists, Mixing, exact Fairness counts, Wait, new partners, exact balance, random.

/** Graded Rest: a Streak of 1 is fine, longer Streaks are progressively rested first. */
export function restKey(env: Env, id: string): number {
  return Math.max(0, rankOf(env, id).streak - 1);
}

/** Rests in a row beyond the limit: 0 until `rests` reaches `restsLimit`, then 1, 2, … */
export function restsTier(env: Env, id: string): number {
  return Math.max(0, rankOf(env, id).rests - env.restsLimit + 1);
}

/**
 * `x` is owed a place before `c`: 2+ fewer Matches in the Fairness window, or the same or
 * fewer in the window and 2+ fewer overall. Only meaningful between players of the same Rest
 * group and Rests-in-a-row group. A strict partial order.
 */
export function owes(env: Env, x: string, c: string): boolean {
  const a = rankOf(env, x);
  const b = rankOf(env, c);
  return a.recent <= b.recent - 2 || (a.recent <= b.recent && a.total <= b.total - 2);
}

export function compareNumbers(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < a.length; i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/**
 * Split `ids` by `keyOf` ascending. Whole groups before the one holding the `count`-th player
 * are `inn`; that group is the field, with `slots` places left in it (it may fit exactly).
 */
function cutBy(
  ids: readonly string[],
  count: number,
  keyOf: (id: string) => number,
): { inn: string[]; field: string[]; slots: number } {
  const groups = new Map<number, string[]>();
  for (const id of ids) {
    const key = keyOf(id);
    groups.set(key, [...(groups.get(key) ?? []), id]);
  }
  const inn: string[] = [];
  for (const key of [...groups.keys()].sort((a, b) => a - b)) {
    const group = groups.get(key)!;
    if (inn.length + group.length >= count) {
      return { inn, field: group, slots: count - inn.length };
    }
    inn.push(...group);
  }
  return { inn, field: [], slots: count - inn.length };
}

/**
 * Rest, then Rests in a row: everybody in a better Rest group (and, inside the cut Rest group,
 * in a higher Rests-in-a-row tier) is in; the group where the cut falls is the field with
 * `slots` places left. Candidates must number at least `count`.
 */
export function restCut(
  candidates: readonly string[],
  count: number,
  env: Env,
): { inn: string[]; field: string[]; slots: number } {
  const byRest = cutBy(candidates, count, (id) => restKey(env, id));
  const byTier = cutBy(byRest.field, byRest.slots, (id) => -restsTier(env, id));
  return { inn: [...byRest.inn, ...byTier.inn], field: byTier.field, slots: byTier.slots };
}

/** `dom(p)`: field players owed a place before `p`. */
export type Dom = ReadonlyMap<string, ReadonlySet<string>>;

export function domOf(field: readonly string[], env: Env): Dom {
  return new Map(
    field.map((p) => [p, new Set(field.filter((x) => x !== p && owes(env, x, p)))] as const),
  );
}

/** True when everyone owed a place before a chosen player is chosen too. */
export function isAllowed(dom: Dom, chosen: ReadonlySet<string>): boolean {
  for (const c of chosen) {
    for (const x of dom.get(c) ?? []) if (!chosen.has(x)) return false;
  }
  return true;
}

/** Every k-combination of `items` (callers keep `items` small). */
export function combinations<T>(items: readonly T[], k: number): T[][] {
  if (k === 0) return [[]];
  if (k > items.length) return [];
  const all: T[][] = [];
  const walk = (start: number, chosen: T[]) => {
    if (chosen.length === k) {
      all.push(chosen);
      return;
    }
    for (let i = start; i < items.length; i++) walk(i + 1, [...chosen, items[i]!]);
  };
  walk(0, []);
  return all;
}

export function waitOf(env: Env, id: string): number {
  return rankOf(env, id).wait;
}

/**
 * Every way to take units of `units` (in order, like `combinations`) whose sizes add up to `k`.
 * With only units of one this is exactly `combinations`.
 */
export function unitCombinations(units: readonly (readonly string[])[], k: number): string[][] {
  const all: string[][] = [];
  const walk = (start: number, chosen: string[]) => {
    if (chosen.length === k) {
      all.push(chosen);
      return;
    }
    for (let i = start; i < units.length; i++) {
      const unit = units[i]!;
      if (chosen.length + unit.length <= k) walk(i + 1, [...chosen, ...unit]);
    }
  };
  walk(0, []);
  return all;
}

const NO_DOM: Dom = new Map();

/**
 * `inn` plus every choice of `slots` field players, taking Fixed partners together. With `fair`,
 * nobody is left out for someone they are owed a place behind. Large fields are cut to the 12 best
 * by (recent, total), then longest Wait, then random (only with `cut`: replacing one player is a
 * plain walk over the field); anyone owed a place before a kept player sorts earlier and is
 * kept too, so the cut stays allowed.
 */
function setsFrom(
  inn: readonly string[],
  field: readonly string[],
  slots: number,
  env: Env,
  fair: boolean,
  cut: boolean,
): string[][] {
  if (slots < 0) return [];
  const partners = partnersOf(env);
  const dom = fair ? domOf(field, env) : NO_DOM;
  const fits = keepWholePairs(
    fair ? field.filter((p) => dom.get(p)!.size < slots) : field,
    partners,
  );
  let units = unitsOf(fits, partners);
  if (cut && fits.length > MAX_POOL) {
    const tiebreak = new Map(units.map((unit) => [unit, env.rng()]));
    const h = (unit: readonly string[]) => rankOf(env, unit[0]!);
    const sorted = [...units].sort(
      (a, b) =>
        h(a).recent - h(b).recent ||
        h(a).total - h(b).total ||
        waitOf(env, b[0]!) - waitOf(env, a[0]!) ||
        tiebreak.get(a)! - tiebreak.get(b)!,
    );
    units = [];
    let size = 0;
    for (const unit of sorted) {
      if (size + unit.length > MAX_POOL) break;
      units.push(unit);
      size += unit.length;
    }
  }
  return unitCombinations(units, slots)
    .filter((chosen) => !fair || isAllowed(dom, new Set(chosen)))
    .map((chosen) => [...inn, ...chosen]);
}

/**
 * Candidate sets of `count` (4 for a Lineup; fewer when filling places in one): Rest and Rests in
 * a row decide who is in; inside the field, every set in which nobody is left out for someone they
 * are owed a place behind. Fixed partners come in together or not at all (ADR-0011): when they
 * can't fill the places left that way, see `pairFallbackSets`.
 */
export function fairSets(candidates: readonly string[], env: Env, count = 4): string[][] {
  const { inn, field, slots } = restCut(candidates, count, env);
  const sets = setsFrom(inn, field, slots, env, true, count > 1);
  if (sets.length > 0 || !candidates.some((id) => env.partner?.has(id))) return sets;
  return pairFallbackSets(candidates, inn, field, slots, env, count);
}

/** Candidates best placed first: Rest, Rests in a row, then the Fairness counts and Wait. */
function byRank(env: Env, candidates: readonly string[]): string[] {
  const key = (id: string) => {
    const h = rankOf(env, id);
    return [restKey(env, id), -restsTier(env, id), h.recent, h.total, -h.wait];
  };
  return [...candidates].sort((a, b) => compareNumbers(key(a), key(b)));
}

/**
 * When Fixed partners can't fill the places the usual cut leaves (an odd number of places and only
 * pairs in the field, or a pair someone is owed a place before), the pair waits rather than push
 * anyone else out: the best-placed player on their own from further down takes a place. Failing
 * that, the worst-placed player on their own who was in makes room. Then the same without
 * Fairness, and at last any set that keeps Fixed partners together.
 */
function pairFallbackSets(
  candidates: readonly string[],
  inn: readonly string[],
  field: readonly string[],
  slots: number,
  env: Env,
  count: number,
): string[][] {
  const cut = count > 1;
  const ranked = byRank(env, candidates);
  const alone = (id: string) => !env.partner?.has(id);
  const promoted = ranked.find((id) => alone(id) && !inn.includes(id) && !field.includes(id));
  const demoted = [...ranked].reverse().find((id) => alone(id) && inn.includes(id));
  for (const fair of [true, false]) {
    const attempts: (() => string[][])[] = [];
    if (!fair) attempts.push(() => setsFrom(inn, field, slots, env, false, cut));
    if (promoted !== undefined) {
      attempts.push(() => setsFrom([...inn, promoted], field, slots - 1, env, fair, cut));
    }
    if (demoted !== undefined) {
      attempts.push(() =>
        setsFrom(
          inn.filter((id) => id !== demoted),
          [...field, demoted],
          slots + 1,
          env,
          fair,
          cut,
        ),
      );
    }
    for (const attempt of attempts) {
      const sets = attempt();
      if (sets.length > 0) return sets;
    }
  }
  return setsFrom([], ranked, count, env, false, cut);
}

// ---------------------------------------------------------------------- splits

export function splitsOf(four: readonly string[]): Split[] {
  const [a, b, c, d] = four as [string, string, string, string];
  return [
    [
      [a, b],
      [c, d],
    ],
    [
      [a, c],
      [b, d],
    ],
    [
      [a, d],
      [b, c],
    ],
  ];
}

/**
 * The splits of four into two Teams that keep Fixed partners on one Team (ADR-0011): three without
 * Fixed partners, one with a pair among the four.
 */
export function legalSplits(env: Env, four: readonly string[]): Split[] {
  const all = splitsOf(four);
  if (!four.some((id) => env.partner?.has(id))) return all;
  return all.filter((teams) =>
    teams.every((team) =>
      team.every((id) => {
        const partner = env.partner?.get(id);
        return partner === undefined || !four.includes(partner) || team.includes(partner);
      }),
    ),
  );
}

export function teamSum(env: Env, team: Team): number {
  return (env.skill.get(team[0]) ?? 0) + (env.skill.get(team[1]) ?? 0);
}

export function balanceOf(env: Env, teams: Split): number {
  return Math.abs(teamSum(env, teams[0]) - teamSum(env, teams[1]));
}

/** Past partnerships of the two Teams. Fixed partners' own don't count against New partners. */
export function partnerRepeats(env: Env, teams: Split): number {
  return teams.reduce(
    (sum, team) =>
      areFixedPartners(env, team[0], team[1]) ? sum : sum + env.history.partnered(team[0], team[1]),
    0,
  );
}

export function teamKey(team: Team): string {
  return [...team].sort().join("|");
}

/** Order-insensitive identity of an arrangement of two Teams. */
export function splitSignature(teams: Split): string {
  return [teamKey(teams[0]), teamKey(teams[1])].sort().join("/");
}

/**
 * Past meetings (Partners or Opponents) summed over the set's pairs. Fixed partners always meet, so
 * Mixing only looks at who they meet (ADR-0011).
 */
export function mixOf(env: Env, ids: readonly string[]): number {
  let sum = 0;
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      if (!areFixedPartners(env, ids[i]!, ids[j]!)) sum += env.history.met(ids[i]!, ids[j]!);
    }
  }
  return sum;
}

/** Σrecent, Σtotal, −Σwait of `ids`: the exact Fairness tie-breakers, Wait last. */
export function fairnessTerms(env: Env, ids: readonly string[]): [number, number, number] {
  let recent = 0;
  let total = 0;
  let wait = 0;
  for (const id of ids) {
    const h = rankOf(env, id);
    recent += h.recent;
    total += h.total;
    wait += h.wait;
  }
  return [recent, total, -wait];
}

interface BestOptions {
  /** Splits to ignore. */
  skip?: (teams: Split) => boolean;
}

/**
 * Best (set, split) over the given 4-sets, smallest first:
 * [unbalanced, Mixing, Σrecent, Σtotal, −Σwait, partner repeats, balance, random].
 *
 * A split that can be balanced outranks Mixing (Team balance exists). Mixing outranks the exact
 * Fairness counts and Wait, because Wait only breaks ties among players who are level; the four
 * are common to every split of a set, so the set terms are computed once per set.
 */
export function bestSplitOf(
  sets: readonly (readonly string[])[],
  env: Env,
  options: BestOptions = {},
): Lineup | null {
  let best: { teams: Split; score: Score } | null = null;
  for (const set of sets) {
    const mix = mixOf(env, set);
    const [recent, total, wait] = fairnessTerms(env, set);
    for (const teams of legalSplits(env, set)) {
      if (options.skip?.(teams)) continue;
      const balance = balanceOf(env, teams);
      const score = [
        balance > 1 ? 1 : 0,
        mix,
        recent,
        total,
        wait,
        partnerRepeats(env, teams),
        balance,
        env.rng(),
      ];
      if (!best || compareNumbers(score, best.score) < 0) best = { teams, score };
    }
  }
  return best ? { teams: best.teams } : null;
}

// --------------------------------------------------------------------- lineups

/** Pick a Lineup for one Court from scratch. Null when fewer than 4 Candidates. */
export function pickLineup(session: Session, courtId: string, env: Env): Lineup | null {
  const candidates = candidatesFor(session, courtId);
  if (candidates.length < 4) return null;
  return bestSplitOf(fairSets(candidates, env), env);
}

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id) => b.includes(id));
}

/** Different allowed sets of four (Rest and Fairness, ADR-0009), leaving the current set out. */
function differentAllowedSets(
  candidates: readonly string[],
  currentSet: readonly string[],
  env: Env,
): string[][] {
  return fairSets(candidates, env).filter((set) => !sameSet(set, currentSet));
}

/**
 * Team balance limit for Rehash and New Teams: no worse than max(1, the current Lineup's
 * balance). So an already-unbalanced Lineup (no balanced four exists) may move to another four
 * that is no worse, but a balanced one never becomes unbalanced.
 */
function rehashBalanceLimit(env: Env, lineup: Lineup): number {
  return Math.max(1, balanceOf(env, lineup.teams));
}

/**
 * Rehash: a Lineup that differs from the Court's current one, never less balanced than
 * `rehashBalanceLimit` allows.
 * - A different allowed set of four (Rest and Fairness, ADR-0009), picked by the usual rules; or else
 * - the best other split of the same four. This is "New Teams".
 * It never swaps anybody in: a player the rules keep out stays out (see `pickSwapLineup`).
 * With a Lineup on the Court, null means there is nothing within the limit (also with fewer than
 * four Candidates); without one it is `pickLineup`.
 */
export function pickDifferentLineup(session: Session, court: Court, env: Env): Lineup | null {
  const current = court.lineup;
  if (!current) return pickLineup(session, court.id, env);
  const candidates = candidatesFor(session, court.id);
  if (candidates.length < 4) return null;
  const currentSet = lineupPlayerIds(current);
  const limit = rehashBalanceLimit(env, current);
  const tooUnbalanced = (teams: Split) => balanceOf(env, teams) > limit;

  const fromFair = bestSplitOf(differentAllowedSets(candidates, currentSet, env), env, {
    skip: tooUnbalanced,
  });
  if (fromFair) return fromFair;

  const currentSplit = splitSignature(current.teams);
  return bestSplitOf([currentSet], env, {
    skip: (teams) => splitSignature(teams) === currentSplit || tooUnbalanced(teams),
  });
}

export type RehashBlockReason = "rest" | "fairness" | "waited" | "balance";

/**
 * Why Rehash on this Court can't bring anybody else in, or null when it can act directly.
 * Null when a different allowed set within the balance limit exists, when there are exactly four
 * Candidates (nobody to bring in: Rehash only re-splits, or says no balanced Teams), and when
 * the Court has no Lineup or fewer than four Candidates. Otherwise, in priority order:
 * - "rest": Rest alone leaves only the current set (someone else would play a third Match in a row).
 * - "waited": Rest allows more, but Rests in a row forces the current set (those four have sat out
 *   as long as the limit lets them).
 * - "fairness": Rest and Rests in a row allow another set, but someone would be left out who is
 *   owed a place.
 * - "balance": other fours are allowed, but none splits into Teams within the balance limit.
 * `newTeams` is true when another split of the current four is within the limit.
 */
export function rehashBlockReason(
  session: Session,
  court: Court,
  env: Env,
): { reason: RehashBlockReason; newTeams: boolean } | null {
  const current = court.lineup;
  if (!current) return null;
  const candidates = candidatesFor(session, court.id);
  if (candidates.length <= 4) return null;
  const currentSet = lineupPlayerIds(current);
  const limit = rehashBalanceLimit(env, current);
  const allowed = differentAllowedSets(candidates, currentSet, env);
  const fitsLimit = (set: readonly string[]) =>
    legalSplits(env, set).some((teams) => balanceOf(env, teams) <= limit);
  if (allowed.some(fitsLimit)) return null;

  const currentSplit = splitSignature(current.teams);
  const newTeams = legalSplits(env, currentSet).some(
    (teams) => splitSignature(teams) !== currentSplit && balanceOf(env, teams) <= limit,
  );

  if (allowed.length > 0) return { reason: "balance", newTeams };
  // Nothing different is allowed: find which rule leaves only the current set.
  const allowsDifferent = (cut: { inn: string[]; field: string[]; slots: number }) =>
    cut.field.length > cut.slots || !sameSet([...cut.inn, ...cut.field], currentSet);
  const restOnly = restCut(candidates, 4, { ...env, restsLimit: Infinity });
  if (!allowsDifferent(restOnly)) return { reason: "rest", newTeams };
  if (!allowsDifferent(restCut(candidates, 4, env))) return { reason: "waited", newTeams };
  return { reason: "fairness", newTeams };
}

/**
 * One-player swaps of `current` against the other candidates. A player with a Fixed partner comes
 * in with them, in place of one whole Team; a Fixed pair in the Lineup only leaves that way.
 */
function swapNeighbours(env: Env, candidates: readonly string[], current: Lineup): string[][] {
  const currentIds = lineupPlayerIds(current);
  const partners = partnersOf(env);
  const outsiders = unitsOf(
    keepWholePairs(
      candidates.filter((id) => !currentIds.includes(id)),
      partners,
    ),
    partners,
  );
  const singlesIn = currentIds.filter((id) => !partners.has(id));
  const singlesOut = outsiders.filter((unit) => unit.length === 1).map((unit) => unit[0]!);
  const pairsOut = outsiders.filter((unit) => unit.length === 2);
  return [
    ...singlesIn.flatMap((leaving) =>
      singlesOut.map((entering) => [...currentIds.filter((id) => id !== leaving), entering]),
    ),
    ...current.teams.flatMap((team) =>
      pairsOut.map((pair) => [...currentIds.filter((id) => !team.includes(id)), ...pair]),
    ),
  ];
}

/** Same Rest group and same Rests-in-a-row tier: the only players `owes` compares. */
function sameGroup(env: Env, a: string, b: string): boolean {
  return restKey(env, a) === restKey(env, b) && restsTier(env, a) === restsTier(env, b);
}

/** [sorted rest keys, how many chosen players are owed a place by someone left out]. */
function swapKey(env: Env, candidates: readonly string[], set: readonly string[]): number[] {
  const left = candidates.filter((id) => !set.includes(id));
  const passedOver = set.filter((c) =>
    left.some((x) => sameGroup(env, x, c) && owes(env, x, c)),
  ).length;
  return [...set.map((id) => restKey(env, id)).sort((a, b) => a - b), passedOver];
}

/**
 * "Swap anyway": the best single-player swap of the Court's Lineup, on purpose ignoring Rest
 * and Fairness (it may bring in a rested player). Ranked by `swapKey`, then the usual set rules.
 * Null when the Court has no Lineup or there is nobody to swap in.
 */
export function pickSwapLineup(session: Session, court: Court, env: Env): Lineup | null {
  const current = court.lineup;
  if (!current) return null;
  const candidates = candidatesFor(session, court.id);
  const neighbours = swapNeighbours(env, candidates, current).map((set) => ({
    set,
    keys: swapKey(env, candidates, set),
  }));
  if (neighbours.length === 0) return null;
  const bestKeys = neighbours.reduce(
    (best, entry) => (compareNumbers(entry.keys, best) < 0 ? entry.keys : best),
    neighbours[0]!.keys,
  );
  const group = neighbours
    .filter((entry) => compareNumbers(entry.keys, bestKeys) === 0)
    .map((entry) => entry.set);
  return bestSplitOf(group, env);
}

/**
 * Replace `leaving` in a Court's Lineup with the best Candidates, re-splitting the four. Anyone
 * left who no longer fits the Court's levels, or whose Fixed partner isn't in the Lineup with them,
 * goes too (ADR-0011). Rest and Rests in a row give the field; level Candidates are those nobody
 * else in the field is owed a place before. They are scored like any set: Mixing reduces to the
 * meetings with those who stay. Null when there aren't enough Candidates.
 */
export function replaceInLineup(
  session: Session,
  court: Court,
  leaving: string | readonly string[],
  env: Env,
): Lineup | null {
  const leavingIds: readonly string[] = typeof leaving === "string" ? [leaving] : leaving;
  const partners = partnerMap(session);
  const skill = skillOf(session);
  const current = lineupPlayerIds(court.lineup);
  const rest = keepWholePairs(
    current.filter((id) => !leavingIds.includes(id) && fitsCourt(court, skill(id))),
    partners,
  );
  const places = 4 - rest.length;
  if (places === 0) {
    // Nobody leaves; only a split that parts Fixed partners needs redoing.
    const lineup = court.lineup!;
    const splits = legalSplits(env, rest);
    const kept = splits.some((teams) => splitSignature(teams) === splitSignature(lineup.teams));
    return kept ? lineup : bestSplitOf([rest], env);
  }
  const held = heldPlayerIds(session);
  const candidates = keepWholePairs(
    freePlayerIds(session).filter(
      (id) => !leavingIds.includes(id) && !held.has(id) && fitsCourt(court, skill(id)),
    ),
    partners,
  );
  if (candidates.length < places) return null;
  return bestSplitOf(
    fairSets(candidates, env, places).map((set) => [...rest, ...set]),
    env,
  );
}

/** Players in an Idle Court's Lineup who break a hard rule: Court levels, or a Fixed partner left out. */
export function lineupMisfits(session: Session, court: Court): string[] {
  const ids = lineupPlayerIds(court.lineup);
  const skill = skillOf(session);
  const partners = partnerMap(session);
  const whole = new Set(keepWholePairs(ids, partners));
  return ids.filter((id) => !fitsCourt(court, skill(id)) || !whole.has(id));
}

/** True when a Lineup puts Fixed partners on different Teams. */
export function splitsPartners(session: Session, lineup: Lineup): boolean {
  const partners = partnerMap(session);
  return lineup.teams.some((team) =>
    team.some((id) => {
      const partner = partners.get(id);
      return partner !== undefined && lineup.teams.some((t) => t !== team && t.includes(partner));
    }),
  );
}
