import { describe, expect, it } from "vite-plus/test";
import type { Session, SkillLevel } from "../types.ts";
import {
  addCourt,
  addPlayer,
  createSession,
  endMatch,
  moveQueueToCourt,
  rehashAll,
  rehashBlock,
  rehashCourt,
  removeCourt,
  removeMatch,
  removePlayer,
  setCourtLevels,
  setFixedPartner,
  setSittingOut,
  setSkill,
  startMatch,
} from "./operations.ts";
import { allPlayerStats } from "./playerStats.ts";
import { balanceOf, lineupPlayerIds, makeEnv, restKey } from "./select.ts";
import { buildHistory } from "./stats.ts";
import { addQueue, queueWarnings, removeQueue, setQueueSlot } from "./queues.ts";
import { createRng, randomInt } from "./rng.ts";
import { MIN, T0, at, makeCtx, unwrap, violations } from "./test-utils.ts";

type Step = (
  s: Session,
  rng: () => number,
  now: number,
  ctx: ReturnType<typeof makeCtx>,
) => Session;

function pick<T>(items: readonly T[], rng: () => number): T | undefined {
  return items[randomInt(rng, items.length)];
}

function settle(
  result: { ok: true; session: Session } | { ok: false },
  fallback: Session,
): Session {
  return result.ok ? result.session : fallback;
}

const steps: Step[] = [
  // start a match on an Idle Court that has a Lineup
  (s, rng, _now, ctx) => {
    const court = pick(
      s.courts.filter((c) => c.activeMatchId === null && c.lineup),
      rng,
    );
    return court ? settle(startMatch(s, court.id, ctx), s) : s;
  },
  // end an Active match, scored or not
  (s, rng, _now, ctx) => {
    const active = pick(
      s.matches.filter((m) => m.status === "active"),
      rng,
    );
    if (!active) return s;
    const target = s.pointSystem;
    const score: [number, number] | null =
      rng() < 0.3
        ? null
        : rng() < 0.5
          ? [target, randomInt(rng, target - 1)]
          : [randomInt(rng, target - 1), target];
    return settle(endMatch(s, active.id, score, ctx), s);
  },
  (s, rng, _now, ctx) => {
    const active = pick(
      s.matches.filter((m) => m.status === "active"),
      rng,
    );
    return active ? settle(removeMatch(s, active.id, ctx), s) : s;
  },
  (s, rng, _now, ctx) => {
    const p = pick(
      s.players.filter((x) => !x.removed),
      rng,
    );
    return p ? settle(setSittingOut(s, p.id, !p.sittingOut, ctx), s) : s;
  },
  (s, rng, _now, ctx) => {
    const p = pick(
      s.players.filter((x) => !x.removed),
      rng,
    );
    return p ? settle(removePlayer(s, p.id, ctx), s) : s;
  },
  (s, rng, _now, ctx) =>
    settle(
      addPlayer(
        s,
        {
          name: `Late ${s.players.length}`,
          skill: pick(["beginner", "intermediate", "advanced"], rng)!,
        },
        ctx,
      ),
      s,
    ),
  (s, rng, _now, ctx) => {
    const court = pick(
      s.courts.filter((c) => c.activeMatchId === null && c.lineup),
      rng,
    );
    return court ? settle(rehashCourt(s, court.id, ctx), s) : s;
  },
  (s, _rng, _now, ctx) => settle(rehashAll(s, ctx), s),
  (s, _rng, _now, ctx) => settle(addCourt(s, ctx), s),
  (s, rng, _now, ctx) => {
    const court = pick(s.courts, rng);
    return court && s.courts.length > 1 ? settle(removeCourt(s, court.id, ctx), s) : s;
  },
  // queue: add / fill / move / remove
  (s, _rng, _now, ctx) => (s.queues.length < 3 ? addQueue(s, ctx) : s),
  (s, rng, _now, _ctx) => {
    const queue = pick(s.queues, rng);
    const p = pick(
      s.players.filter((x) => !x.removed),
      rng,
    );
    if (!queue || !p) return s;
    return settle(
      setQueueSlot(
        s,
        queue.id,
        randomInt(rng, 2) as 0 | 1,
        randomInt(rng, 2) as 0 | 1,
        rng() < 0.2 ? null : p.id,
      ),
      s,
    );
  },
  (s, rng, _now, ctx) => {
    const queue = pick(s.queues, rng);
    const court = pick(s.courts, rng);
    return queue && court ? settle(moveQueueToCourt(s, queue.id, court.id, ctx), s) : s;
  },
  (s, rng, _now, _ctx) => {
    const queue = pick(s.queues, rng);
    return queue ? settle(removeQueue(s, queue.id), s) : s;
  },
];

/** Steps that also use Court levels, Fixed partners and Skill changes (ADR-0011). */
const hardRuleSteps: Step[] = [
  ...steps,
  (s, rng, _now, ctx) => {
    const court = pick(s.courts, rng);
    if (!court) return s;
    const levels = SKILL_LEVELS_ALL.filter(() => rng() < 0.5);
    return settle(setCourtLevels(s, court.id, levels.length > 0 ? levels : ["advanced"], ctx), s);
  },
  (s, rng, _now, ctx) => {
    const active = s.players.filter((x) => !x.removed);
    const a = pick(active, rng);
    const b = pick(active, rng);
    if (!a || !b) return s;
    return settle(setFixedPartner(s, a.id, rng() < 0.2 || a.id === b.id ? null : b.id, ctx), s);
  },
  (s, rng, _now, ctx) => {
    const p = pick(
      s.players.filter((x) => !x.removed),
      rng,
    );
    return p ? settle(setSkill(s, p.id, pick(SKILL_LEVELS_ALL, rng)!, ctx), s) : s;
  },
];

const SKILL_LEVELS_ALL: SkillLevel[] = ["beginner", "intermediate", "advanced"];

function simulate(seed: number, stepsToUse: readonly Step[] = steps): void {
  const rng = createRng(seed * 7919);
  const ctx = makeCtx(seed);
  const players = 12 + randomInt(rng, 19);
  let s = createSession(
    {
      name: `Run ${seed}`,
      clubId: null,
      clubName: null,
      pointSystem: rng() < 0.5 ? 21 : 31,
      plannedHours: 2,
      courts: 1 + randomInt(rng, 6),
      players: Array.from({ length: players }, (_, i) => ({
        name: `P${i}`,
        skill: (["beginner", "intermediate", "advanced"] as const)[randomInt(rng, 3)]!,
      })),
    },
    ctx,
  );
  let now = T0;
  for (let step = 0; step < 80; step++) {
    now += (1 + randomInt(rng, 5)) * MIN;
    const op = stepsToUse[randomInt(rng, stepsToUse.length)]!;
    s = op(s, rng, now, at(ctx, now));
    const problems = violations(s);
    if (problems.length > 0) {
      throw new Error(
        `seed ${seed} step ${step} (step kind ${stepsToUse.indexOf(op)}): ${problems.join("; ")}`,
      );
    }
    // Derived helpers must also stay well-formed.
    for (const stats of allPlayerStats(s, now).values()) {
      if (stats.streak < 0 || stats.total < stats.matchesPlayed) {
        throw new Error(`seed ${seed} step ${step}: inconsistent stats`);
      }
    }
    for (const queue of s.queues) queueWarnings(s, queue, now);
  }
}

describe("randomised simulation", () => {
  it("keeps every hard rule over 200 seeded runs", () => {
    const started = performance.now();
    for (let seed = 1; seed <= 200; seed++) simulate(seed);
    // Informational: the run is expected to take a second or two.
    expect(performance.now() - started).toBeLessThan(60_000);
  }, 60_000);

  it("keeps every hard rule, Court levels and Fixed partners included, over 200 seeded runs", () => {
    for (let seed = 1; seed <= 200; seed++) simulate(seed, hardRuleSteps);
  }, 60_000);
});

describe("rest rule over whole evenings", () => {
  function playRounds(playersCount: number, courts: number, rounds: number, seed: number) {
    const ctx = makeCtx(seed);
    let s = createSession(
      {
        name: "Rest",
        clubId: null,
        clubName: null,
        pointSystem: 21,
        plannedHours: 3,
        courts,
        players: Array.from({ length: playersCount }, (_, i) => ({
          name: `P${i}`,
          skill: (["beginner", "intermediate", "advanced"] as const)[i % 3]!,
        })),
      },
      ctx,
    );
    let maxStreak = 0;
    for (let r = 0; r < rounds; r++) {
      const start = T0 + r * 30 * MIN;
      for (const court of s.courts) {
        if (court.lineup) s = unwrap(startMatch(s, court.id, at(ctx, start)));
      }
      maxStreak = Math.max(
        maxStreak,
        ...[...allPlayerStats(s, start).values()].map((x) => x.streak),
      );
      for (const m of s.matches.filter((x) => x.status === "active")) {
        s = unwrap(endMatch(s, m.id, null, at(ctx, start + 20 * MIN)));
      }
    }
    return maxStreak;
  }

  it("nobody plays a third match in a row when there are enough players", () => {
    for (let seed = 1; seed <= 10; seed++) {
      expect(playRounds(14, 2, 24, seed)).toBeLessThanOrEqual(2);
      expect(playRounds(20, 3, 24, seed)).toBeLessThanOrEqual(2);
    }
  });

  it("with exactly 4 players on 1 Court they must play back to back", () => {
    expect(playRounds(4, 1, 6, 1)).toBe(6);
  });
});

// ------------------------------------------------- Mixing over whole evenings

const SKILL_CYCLE = ["beginner", "intermediate", "advanced"] as const;

interface StaggeredOptions {
  players: number;
  courts: number;
  /** Stop once this many Matches have ended. */
  matches: number;
  /** Court i starts its first Match `i × stagger` minutes after Court 1. */
  stagger: number;
  seed: number;
  mixedSkill?: boolean;
  matchMinutes?: number;
  /** A new player joins at this minute (before any Match ending at the same minute). */
  latecomerAtMin?: number;
  /** Also stop once the clock reaches this minute. */
  untilMin?: number;
  /** Each player's Skill level (overrides `mixedSkill`). */
  skills?: readonly SkillLevel[];
  /** Court levels per Court, by index (ADR-0011). */
  courtLevels?: readonly (readonly SkillLevel[] | undefined)[];
  /** Fixed partners, by player index (ADR-0011). */
  fixedPairs?: readonly [number, number][];
}

interface StaggeredResult {
  session: Session;
  courts: number;
  /** Players present from the start. */
  originals: string[];
  latecomerId: string | null;
  /** Ended Matches in start order, as sorted player ids. */
  sets: string[][];
  pairsShared: number;
  partnerPairs: number;
  distinctSets: number;
  /** Most minus fewest Matches played among the original players at the end. */
  finalSpread: number;
  /** Worst (most − fewest total Matches among originals) seen at any pick. */
  maxSpreadAtPick: number;
  maxStreakAtPick: number;
  /** Longest run of Match starts a player was free and sat out (originals). */
  maxSitRun: number;
  /** Picks at which some free player's Rests in a row had reached the limit (max(2 × Courts, floor(players / 4))). */
  restsTriggers: number;
  /** Times a set at index i equals the set at index i + 2, in total (8 players, 1 Court). */
  returnsAfterTwo: number;
  /** Most times any single 4-set came back two Matches later. */
  maxReturnsPerSet: number;
  /** Ids of the first Match started at or after the latecomer joined. */
  firstMatchAfterJoin: string[] | null;
  /** Matches started in the 60 minutes after the latecomer joined, per player. */
  startedAfterJoin: Map<string, number>;
  /** Ended matches played per original player. */
  played: Map<string, number>;
  /** Longest run of Match starts each original player was free and sat out. */
  sitRuns: Map<string, number>;
  /** Times Fixed partners were on different Teams, or one played without the other. */
  partnersApart: number;
  /** Times a player was on a Court whose Court levels they don't fit. */
  levelMisfits: number;
}

/**
 * Event-driven evening: every Match lasts `matchMinutes` and a Court restarts the moment its
 * Match ends. Court starts are staggered so Courts end at different times.
 */
function playStaggered(o: StaggeredOptions): StaggeredResult {
  const length = (o.matchMinutes ?? 15) * MIN;
  const ctx = makeCtx(o.seed);
  let s = createSession(
    {
      name: "Mix",
      clubId: null,
      clubName: null,
      pointSystem: 21,
      plannedHours: 3,
      courts: o.courts,
      players: Array.from({ length: o.players }, (_, i) => ({
        name: `P${i + 1}`,
        skill: o.skills?.[i] ?? (o.mixedSkill ? SKILL_CYCLE[i % 3]! : "intermediate"),
      })),
    },
    ctx,
  );
  for (const [i, levels] of (o.courtLevels ?? []).entries()) {
    if (levels) s = unwrap(setCourtLevels(s, s.courts[i]!.id, levels, ctx));
  }
  for (const [a, b] of o.fixedPairs ?? []) {
    s = unwrap(setFixedPartner(s, s.players[a]!.id, s.players[b]!.id, ctx));
  }
  const originals = s.players.map((p) => p.id);
  const courtIds = s.courts.map((c) => c.id);
  const firstStart = new Map(courtIds.map((id, i) => [id, T0 + i * o.stagger * MIN]));
  const joinAt = o.latecomerAtMin === undefined ? null : T0 + o.latecomerAtMin * MIN;
  const stopAt = o.untilMin === undefined ? Infinity : T0 + o.untilMin * MIN;
  let latecomerId: string | null = null;
  let ended = 0;
  let now = T0;
  let maxSpreadAtPick = 0;
  let maxStreakAtPick = 0;
  let restsTriggers = 0;

  const inspect = () => {
    const history = buildHistory(s, now);
    const totals = originals.map((id) => history.byPlayer.get(id)!.total);
    maxSpreadAtPick = Math.max(maxSpreadAtPick, Math.max(...totals) - Math.min(...totals));
    for (const h of history.byPlayer.values())
      maxStreakAtPick = Math.max(maxStreakAtPick, h.streak);
  };

  for (let guard = 0; guard < 10_000 && ended < o.matches && now < stopAt; guard++) {
    if (joinAt !== null && latecomerId === null && now >= joinAt) {
      s = unwrap(addPlayer(s, { name: "Late", skill: "intermediate" }, at(ctx, now)));
      latecomerId = s.players.at(-1)!.id;
    }
    for (const court of s.courts) {
      if (court.activeMatchId !== null || !court.lineup) continue;
      if (now < (firstStart.get(court.id) ?? T0)) continue;
      const history = buildHistory(s, now);
      const limit = makeEnv(s, at(ctx, now)).restsLimit;
      if ([...history.byPlayer.values()].some((h) => h.rests >= limit)) restsTriggers += 1;
      s = unwrap(startMatch(s, court.id, at(ctx, now)));
    }
    const active = s.matches.filter((m) => m.status === "active");
    const waiting = courtIds
      .map((id) => firstStart.get(id)!)
      .filter((t) => t > now && s.courts.some((c) => c.lineup));
    const nextEnd = active.map((m) => m.startedAt + length);
    const nextJoin = joinAt !== null && latecomerId === null ? [joinAt] : [];
    const t = Math.min(...waiting, ...nextEnd, ...nextJoin);
    if (!Number.isFinite(t)) break;
    now = t;
    if (joinAt !== null && latecomerId === null && now >= joinAt) continue;
    for (const m of active.filter((x) => x.startedAt + length === now)) {
      s = unwrap(endMatch(s, m.id, null, at(ctx, now)));
      ended += 1;
      inspect();
    }
  }

  const sorted = [...s.matches].sort((a, b) => a.startedAt - b.startedAt);
  const endedMatches = sorted.filter((m) => m.status === "ended");
  const sets = endedMatches.map((m) => [...m.teams[0], ...m.teams[1]].sort());
  const key = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const shared = new Set<string>();
  const partners = new Set<string>();
  for (const m of endedMatches) {
    const four = [...m.teams[0], ...m.teams[1]];
    for (const a of four) for (const b of four) if (a < b) shared.add(key(a, b));
    for (const team of m.teams) partners.add(key(team[0], team[1]));
  }
  const played = new Map(originals.map((id) => [id, 0]));
  for (const set of sets) for (const id of set) played.set(id, (played.get(id) ?? 0) + 1);
  const counts = originals.map((id) => played.get(id)!);

  let maxSitRun = 0;
  const sitRuns = new Map<string, number>();
  for (const id of originals) {
    let run = 0;
    let longest = 0;
    for (const m of sorted) {
      if ([...m.teams[0], ...m.teams[1]].includes(id)) run = 0;
      else if (m.freeAtStart.includes(id)) longest = Math.max(longest, ++run);
    }
    sitRuns.set(id, longest);
    maxSitRun = Math.max(maxSitRun, longest);
  }
  const partnerOf = new Map(
    s.players.flatMap((p) => (p.fixedPartnerId ? [[p.id, p.fixedPartnerId] as const] : [])),
  );
  let partnersApart = 0;
  let levelMisfits = 0;
  const skillOf = new Map(s.players.map((p) => [p.id, p.skill]));
  for (const m of sorted) {
    for (const team of m.teams) {
      for (const id of team) {
        const mate = partnerOf.get(id);
        if (mate !== undefined && !team.includes(mate)) partnersApart += 1;
      }
    }
    const court = s.courts.find((c) => c.id === m.courtId);
    for (const id of [...m.teams[0], ...m.teams[1]]) {
      if (court?.levels && !court.levels.includes(skillOf.get(id)!)) levelMisfits += 1;
    }
  }
  const startedAfterJoin = new Map<string, number>();
  let firstMatchAfterJoin: string[] | null = null;
  if (joinAt !== null) {
    for (const m of sorted) {
      if (m.startedAt < joinAt) continue;
      const four = [...m.teams[0], ...m.teams[1]];
      firstMatchAfterJoin ??= four;
      if (m.startedAt >= joinAt + 60 * MIN) continue;
      for (const id of four) startedAfterJoin.set(id, (startedAfterJoin.get(id) ?? 0) + 1);
    }
  }
  const returns = sets.filter(
    (set, i) => i + 2 < sets.length && set.join() === sets[i + 2]!.join(),
  );
  const perSet = new Map<string, number>();
  for (const set of returns) perSet.set(set.join(), (perSet.get(set.join()) ?? 0) + 1);
  return {
    session: s,
    courts: o.courts,
    originals,
    latecomerId,
    sets,
    pairsShared: shared.size,
    partnerPairs: partners.size,
    distinctSets: new Set(sets.map((set) => set.join(","))).size,
    finalSpread: Math.max(...counts) - Math.min(...counts),
    maxSpreadAtPick,
    maxStreakAtPick,
    maxSitRun,
    restsTriggers,
    returnsAfterTwo: returns.length,
    maxReturnsPerSet: Math.max(0, ...perSet.values()),
    firstMatchAfterJoin,
    startedAfterJoin,
    played,
    sitRuns,
    partnersApart,
    levelMisfits,
  };
}

const MIXING_SEEDS = Array.from({ length: 10 }, (_, i) => i + 1);

interface Scenario {
  label: string;
  players: number;
  courts: number;
  matches: number;
  stagger: number;
}

const EIGHT: Scenario = { label: "8p/1c", players: 8, courts: 1, matches: 16, stagger: 0 };
const NINE: Scenario = { label: "9p/1c", players: 9, courts: 1, matches: 24, stagger: 0 };
const TEN: Scenario = { label: "10p/1c", players: 10, courts: 1, matches: 24, stagger: 0 };
const TWELVE_1C: Scenario = { label: "12p/1c", players: 12, courts: 1, matches: 30, stagger: 0 };
const SIXTEEN_1C: Scenario = { label: "16p/1c", players: 16, courts: 1, matches: 40, stagger: 0 };
const TWENTY_1C: Scenario = { label: "20p/1c", players: 20, courts: 1, matches: 50, stagger: 0 };
const TWENTY_FOUR_2C: Scenario = {
  label: "24p/2c",
  players: 24,
  courts: 2,
  matches: 72,
  stagger: 7,
};
const TWELVE: Scenario = { label: "12p/2c", players: 12, courts: 2, matches: 36, stagger: 7 };
const SIXTEEN: Scenario = { label: "16p/3c", players: 16, courts: 3, matches: 48, stagger: 5 };

const runAllCache = new Map<string, { mixedSkill: boolean; runs: StaggeredResult[] }[]>();

/** Every scenario twice (same Skill, mixed Skill) over 10 seeds. Cached: several tests share them. */
function runAll(sc: Scenario): { mixedSkill: boolean; runs: StaggeredResult[] }[] {
  const key = JSON.stringify(sc);
  let all = runAllCache.get(key);
  if (!all) {
    all = [false, true].map((mixedSkill) => ({
      mixedSkill,
      runs: MIXING_SEEDS.map((seed) => playStaggered({ ...sc, seed, mixedSkill })),
    }));
    runAllCache.set(key, all);
  }
  return all;
}

const lowest = (xs: number[]) => Math.min(...xs);
const highest = (xs: number[]) => Math.max(...xs);

describe("mixing over whole evenings", () => {
  // Thresholds: the worst of 10 seeds (both Skill mixes) was 28/28, 66/66 and 118/120 pairs;
  // the spec asks for ≥ 26/28, ≥ 85% of 66 and ≥ 75% of 120, which sit about 10% below.
  it("8 players, 1 Court: 16 rounds cover ≥ 26 of 28 pairs, a 4-set rarely returns", () => {
    for (const { runs } of runAll(EIGHT)) {
      expect(lowest(runs.map((r) => r.pairsShared))).toBeGreaterThanOrEqual(26);
      // the same 4-set comes back 2 rounds later at most once (per set); two sets in total
      expect(highest(runs.map((r) => r.maxReturnsPerSet))).toBeLessThanOrEqual(1);
      expect(highest(runs.map((r) => r.returnsAfterTwo))).toBeLessThanOrEqual(2);
    }
  });

  it("12 players, 2 Courts started at different times: 36 Matches cover ≥ 85% of 66 pairs", () => {
    for (const { runs } of runAll(TWELVE)) {
      expect(lowest(runs.map((r) => r.pairsShared))).toBeGreaterThanOrEqual(Math.ceil(0.85 * 66));
    }
  });

  it("16 players, 3 Courts started at different times: 48 Matches cover ≥ 75% of 120 pairs", () => {
    for (const { runs } of runAll(SIXTEEN)) {
      expect(lowest(runs.map((r) => r.pairsShared))).toBeGreaterThanOrEqual(90);
    }
  });

  it("9 and 10 players on 1 Court mix at least as well as before (baseline 35/36 and 44/45)", () => {
    for (const { runs } of runAll(NINE)) {
      expect(lowest(runs.map((r) => r.pairsShared))).toBeGreaterThanOrEqual(35);
    }
    for (const { runs } of runAll(TEN)) {
      expect(lowest(runs.map((r) => r.pairsShared))).toBeGreaterThanOrEqual(44);
    }
  });

  // Without the limit growing with the number of players, 12/16/20 on 1 Court and 24 on 2 Courts
  // locked into fixed groups: 13–27% of pairs ever shared a Match (ADR-0009, amended).
  it("12, 16 and 20 players on 1 Court and 24 on 2 Courts do not lock into fixed groups", () => {
    for (const sc of [TWELVE_1C, SIXTEEN_1C, TWENTY_1C, TWENTY_FOUR_2C]) {
      const totalPairs = (sc.players * (sc.players - 1)) / 2;
      for (const { runs } of runAll(sc)) {
        expect([sc.label, lowest(runs.map((r) => r.pairsShared))]).toEqual([
          sc.label,
          expect.toSatisfy((n: number) => n >= Math.ceil(0.95 * totalPairs)),
        ]);
      }
    }
  });

  it("keeps play counts within 2 and Streaks within 2 at every pick", () => {
    for (const sc of [
      EIGHT,
      NINE,
      TEN,
      TWELVE,
      SIXTEEN,
      TWELVE_1C,
      SIXTEEN_1C,
      TWENTY_1C,
      TWENTY_FOUR_2C,
    ]) {
      for (const { runs } of runAll(sc)) {
        expect(highest(runs.map((r) => r.maxSpreadAtPick))).toBeLessThanOrEqual(2);
        expect(highest(runs.map((r) => r.maxStreakAtPick))).toBeLessThanOrEqual(2);
      }
    }
  });

  it("on 1 Court nobody sits out more than max(2, floor(players / 4)) rounds in a row", () => {
    for (const players of [5, 6, 7, 8, 9, 10, 11, 12, 13, 16, 20]) {
      const sc: Scenario = {
        label: `${players}p/1c`,
        players,
        courts: 1,
        matches: Math.ceil(2.5 * players),
        stagger: 0,
      };
      for (const { runs } of runAll(sc)) {
        expect([sc.label, highest(runs.map((r) => r.maxSitRun))]).toEqual([
          sc.label,
          expect.toSatisfy((n: number) => n <= Math.max(2, Math.floor(players / 4))),
        ]);
      }
    }
  });

  it("reports the observed numbers, including how often Rests in a row can trigger", () => {
    const lines: string[] = [];
    const range = (xs: number[]) => `${lowest(xs)}–${highest(xs)}`;
    for (const sc of [
      EIGHT,
      NINE,
      TEN,
      TWELVE_1C,
      SIXTEEN_1C,
      TWENTY_1C,
      TWELVE,
      TWENTY_FOUR_2C,
      SIXTEEN,
    ]) {
      for (const { mixedSkill, runs } of runAll(sc)) {
        lines.push(
          `${sc.label} ${mixedSkill ? "mixed" : "same "}: pairs ${range(runs.map((r) => r.pairsShared))}` +
            ` sets ${range(runs.map((r) => r.distinctSets))} spread ${range(runs.map((r) => r.finalSpread))}` +
            ` sitRun ${range(runs.map((r) => r.maxSitRun))} (limit ${Math.max(2 * sc.courts, Math.floor(sc.players / 4))})` +
            ` restsTriggers ${range(runs.map((r) => r.restsTriggers))}`,
        );
      }
    }
    console.info("\n" + lines.join("\n"));
    expect(lines).toHaveLength(18);
  });
});

describe("latecomer over a whole evening", () => {
  it("is in the first Lineup after joining at minute 60 and plays at most 1 more than anyone", () => {
    for (const sc of [EIGHT, TWELVE, SIXTEEN]) {
      for (const mixedSkill of [false, true]) {
        for (const seed of MIXING_SEEDS) {
          const r = playStaggered({
            ...sc,
            matches: 10_000,
            untilMin: 120,
            latecomerAtMin: 60,
            seed,
            mixedSkill,
          });
          const label = `${sc.label} ${mixedSkill ? "mixed" : "same"} seed ${seed}`;
          expect([label, r.firstMatchAfterJoin!.includes(r.latecomerId!)]).toEqual([label, true]);
          const late = r.startedAfterJoin.get(r.latecomerId!) ?? 0;
          const most = highest(r.originals.map((id) => r.startedAfterJoin.get(id) ?? 0));
          expect([label, late - most <= 1]).toEqual([label, true]);
        }
      }
    }
  });
});

describe("Courts that start at the same instant", () => {
  /**
   * Matches last a fixed time and every Court restarts the moment its Match ends, so a player
   * is "back to back" when their next Match starts exactly when the previous one ended. Longest
   * such run and longest Streak replayed from `freeAtStart`.
   */
  function realRunAndStreak(r: StaggeredResult): { run: number; streak: number } {
    const ended = r.session.matches
      .filter((m) => m.status === "ended")
      .sort((a, b) => a.startedAt - b.startedAt);
    const run = new Map<string, number>();
    const streak = new Map<string, number>();
    const lastEnd = new Map<string, number>();
    let maxRun = 0;
    let maxStreak = 0;
    for (const m of ended) {
      const four = new Set([...m.teams[0], ...m.teams[1]]);
      const free = new Set(m.freeAtStart);
      for (const id of r.originals) {
        if (four.has(id)) {
          const back = lastEnd.get(id) === m.startedAt;
          run.set(id, back ? (run.get(id) ?? 0) + 1 : 1);
          streak.set(id, (streak.get(id) ?? 0) + 1);
          lastEnd.set(id, m.endedAt!);
          maxRun = Math.max(maxRun, run.get(id)!);
          maxStreak = Math.max(maxStreak, streak.get(id)!);
        } else if (free.has(id)) streak.set(id, 0);
      }
    }
    return { run: maxRun, streak: maxStreak };
  }

  it("count every Match a player is lined up for: no back-to-back run beyond the Streak", () => {
    // Before the fix, Court 2's players got a Rest from Court 1's start and these showed
    // Streak 2 for real runs of 9–13 Matches.
    for (const [players, courts] of [
      [9, 2],
      [10, 2],
      [13, 3],
      [14, 3],
    ] as const) {
      for (const seed of [1, 2, 3, 4, 5]) {
        const r = playStaggered({
          players,
          courts,
          matches: Math.ceil(2.5 * players),
          stagger: 0,
          seed,
          mixedSkill: seed % 2 === 0,
        });
        const { run, streak } = realRunAndStreak(r);
        expect([`${players}p/${courts}C seed ${seed}`, run <= streak]).toEqual([
          `${players}p/${courts}C seed ${seed}`,
          true,
        ]);
      }
    }
  });
});

describe("Rehash over whole evenings", () => {
  it("a press never raises the Rest cost or makes unbalanced Teams, and matches rehashBlock (ticket 02)", () => {
    // Rest cost = Σ max(0, Streak − 1) over the four. Pressing Rehash at every Lineup picked
    // (not applied) used to bring back the rested player whenever Rest forced the current set.
    // Skills are mixed (beginner, intermediate, advanced in turn), so balance matters.
    for (const [players, courts] of [
      [9, 2],
      [10, 2],
      [13, 3],
      [14, 3],
      [18, 4],
    ] as const) {
      for (const seed of [1, 2, 3, 4, 5]) {
        const ctx = makeCtx(seed);
        let s = createSession(
          {
            name: "Rehash",
            clubId: null,
            clubName: null,
            pointSystem: 21,
            plannedHours: 3,
            courts,
            players: Array.from({ length: players }, (_, i) => ({
              name: `P${i + 1}`,
              skill: SKILL_CYCLE[(i + seed) % 3]!,
            })),
          },
          ctx,
        );
        const first = new Map(s.courts.map((c, i) => [c.id, T0 + (i * 15 * MIN) / courts]));
        const endAt = new Map<string, number>();
        let now = T0;
        for (let guard = 0; guard < 400 && s.matches.length < 3 * players; guard++) {
          for (const m of s.matches.filter(
            (x) => x.status === "active" && endAt.get(x.id)! <= now,
          )) {
            s = unwrap(endMatch(s, m.id, null, at(ctx, now)));
            const court = s.courts.find((c) => c.number === m.courtNumber)!;
            if (!court.lineup) continue;
            const label = `${players}p/${courts}C seed ${seed}`;
            const env = makeEnv(s, at(ctx, now));
            const cost = (ids: string[]) => ids.reduce((n, id) => n + restKey(env, id), 0);
            const limit = Math.max(1, balanceOf(env, court.lineup.teams));
            const pressed = rehashCourt(s, court.id, at(ctx, now));
            if (pressed.ok) {
              const after = pressed.session.courts.find((c) => c.id === court.id)!.lineup!;
              expect([
                label,
                cost(lineupPlayerIds(after)) <= cost(lineupPlayerIds(court.lineup)),
              ]).toEqual([label, true]);
              expect([label, balanceOf(env, after.teams) <= limit]).toEqual([label, true]);
            } else {
              expect(pressed).toEqual({ ok: false, reason: "no-other-balanced-teams" });
            }
            // The sheet and the button agree: a block with newTeams true can always re-split.
            const block = rehashBlock(s, court.id, at(ctx, now));
            if (block?.newTeams) expect([label, pressed.ok]).toEqual([label, true]);
            if (block && !block.newTeams) {
              expect([label, pressed.ok === false]).toEqual([label, true]);
            }
          }
          for (const c of s.courts) {
            if (c.activeMatchId !== null || !c.lineup || now < first.get(c.id)!) continue;
            s = unwrap(startMatch(s, c.id, at(ctx, now)));
            endAt.set(s.matches.at(-1)!.id, now + 15 * MIN);
          }
          const nexts = [
            ...[...endAt.entries()]
              .filter(([id]) => s.matches.find((m) => m.id === id)?.status === "active")
              .map(([, tm]) => tm),
            ...[...first.values()].filter((tm) => tm > now),
          ];
          now = Math.min(...nexts);
        }
      }
    }
  });
});

// ---------------------------------------- Court levels and Fixed partners (ADR-0011)

describe("Court levels and Fixed partners over whole evenings", () => {
  const SEEDS = Array.from({ length: 10 }, (_, i) => i + 1);

  it("4–6 Advanced players on an Advanced-only Court out of 3 Courts: nobody is starved", () => {
    for (const advanced of [4, 5, 6]) {
      const players = 16;
      const skills: SkillLevel[] = Array.from({ length: players }, (_, i) =>
        i < advanced ? "advanced" : i % 2 === 0 ? "beginner" : "intermediate",
      );
      for (const seed of SEEDS) {
        const r = playStaggered({
          players,
          courts: 3,
          matches: 45,
          stagger: 5,
          seed,
          skills,
          courtLevels: [["advanced"]],
        });
        const label = `${advanced} Advanced, seed ${seed}`;
        expect([label, r.levelMisfits]).toEqual([label, 0]);
        // The Advanced-only Court is used, not left empty.
        const onAdvancedCourt = r.session.matches.filter(
          (m) => m.courtId === r.session.courts[0]!.id,
        ).length;
        expect([label, onAdvancedCourt]).toEqual([label, expect.toSatisfy((n: number) => n >= 10)]);
        // Rests in a row stays within its limit, max(2 × Courts, floor(players / 4)) = 6.
        expect([label, r.maxSitRun]).toEqual([label, expect.toSatisfy((n: number) => n <= 6)]);
        // Nobody is starved: everyone plays, the others within 2 of each other at the end.
        const counts = [...r.played.values()];
        expect([label, Math.min(...counts)]).toEqual([
          label,
          expect.toSatisfy((n: number) => n >= 5),
        ]);
        const others = r.originals.slice(advanced).map((id) => r.played.get(id)!);
        expect([label, Math.max(...others) - Math.min(...others)]).toEqual([
          label,
          expect.toSatisfy((n: number) => n <= 2),
        ]);
      }
    }
  });

  it("two sets of Fixed partners among 12 players on 2 Courts: always one Team, nobody starved", () => {
    for (const mixedSkill of [false, true]) {
      for (const seed of SEEDS) {
        const r = playStaggered({
          players: 12,
          courts: 2,
          matches: 36,
          stagger: 7,
          seed,
          mixedSkill,
          fixedPairs: [
            [0, 1],
            [2, 3],
          ],
        });
        const label = `${mixedSkill ? "mixed" : "same"} Skill, seed ${seed}`;
        expect([label, r.partnersApart]).toEqual([label, 0]);
        // Rests in a row stays within its limit, max(2 × Courts, floor(players / 4)) = 4.
        expect([label, r.maxSitRun]).toEqual([label, expect.toSatisfy((n: number) => n <= 4)]);
        const counts = [...r.played.values()];
        expect([label, Math.max(...counts) - Math.min(...counts)]).toEqual([
          label,
          expect.toSatisfy((n: number) => n <= 2),
        ]);
        // Fixed partners play exactly as often as each other.
        expect(r.played.get(r.originals[0]!)).toBe(r.played.get(r.originals[1]!));
        expect(r.played.get(r.originals[2]!)).toBe(r.played.get(r.originals[3]!));
      }
    }
  });
});
