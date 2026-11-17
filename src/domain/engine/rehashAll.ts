import type { Court, Session, SkillLevel } from "../types.ts";
import type { EngineContext } from "./context.ts";
import { fitsCourt } from "./hardRules.ts";
import { fillLineups, fillOrder, setLineup } from "./lineups.ts";
import { randomInt, shuffle } from "./rng.ts";
import {
  availablePlayerIds,
  balanceOf,
  compareNumbers,
  domOf,
  fairnessTerms,
  isAllowed,
  makeEnv,
  mixOf,
  partnerRepeats,
  restCut,
  restKey,
  restsTier,
  teamKey,
  lineupPlayerIds,
  type Env,
  type Split,
} from "./select.ts";
import { isIdle, sortedCourts } from "./stats.ts";

/** Total arrangements evaluated by the local search. */
const MAX_EVALUATIONS = 500;
const RESTARTS = 5;
/** Safety cap on draws that were rejected (illegal swaps), so the search cannot spin. */
const MAX_REJECTED = 2000;

type Cost = [
  rest: number,
  negRestsTier: number,
  unbalancedCourts: number,
  mixing: number,
  recent: number,
  total: number,
  negWait: number,
  repeats: number,
  balance: number,
  unchangedTeams: number,
];

/** Positions 4i..4i+3 form Court i: [0,1] vs [2,3]. Extra field players trail the active ones. */
function chunks(order: readonly string[], courts: number): Split[] {
  return Array.from({ length: courts }, (_, i) => {
    const [a, b, c, d] = order.slice(i * 4, i * 4 + 4) as [string, string, string, string];
    return [
      [a, b],
      [c, d],
    ] as Split;
  });
}

function costOf(
  env: Env,
  order: readonly string[],
  courts: number,
  previousTeams: ReadonlySet<string>,
): Cost {
  let rest = 0;
  let tiers = 0;
  let unbalanced = 0;
  let mixing = 0;
  let repeats = 0;
  let balance = 0;
  let unchanged = 0;
  for (const teams of chunks(order, courts)) {
    const b = balanceOf(env, teams);
    if (b > 1) unbalanced += 1;
    balance += b;
    mixing += mixOf(env, [...teams[0], ...teams[1]]);
    repeats += partnerRepeats(env, teams);
    for (const team of teams) if (previousTeams.has(teamKey(team))) unchanged += 1;
  }
  const active = order.slice(0, courts * 4);
  for (const id of active) {
    rest += restKey(env, id);
    tiers -= restsTier(env, id);
  }
  const [recent, total, negWait] = fairnessTerms(env, active);
  return [rest, tiers, unbalanced, mixing, recent, total, negWait, repeats, balance, unchanged];
}

/**
 * Rehash all: release every Idle Court's Lineup and pick fresh ones together.
 *
 * The Courts that get a Lineup, and the order they are filled in, are those the usual fill gives
 * (restricted Courts first, ADR-0011). Their 4k places are filled by the usual steps (Rest, then
 * Rests in a row): everybody in a better group is in, and the rest come from the field. The search
 * may swap field players in and out, but only to arrangements where everyone owed a place before a
 * chosen player is chosen too; the better-grouped players ("inn") never leave. Among those it
 * searches (seeded, bounded) for the grouping and splits with the lowest cost: unbalanced Courts,
 * Mixing, exact Fairness counts, Wait, partner repeats and total imbalance. "Different" means a
 * different set of Teams, regardless of which Court they are on.
 *
 * Hard rules hold in every arrangement it considers: each Court's players fit its Court levels,
 * and Fixed partners are one Team (they move as a whole Team). When Fixed partners make the usual
 * steps impossible to meet, only the hard rules hold, and Rest and Rests in a row lead the cost.
 */
export function rehashAllLineups(session: Session, ctx: EngineContext): Session {
  const idle = sortedCourts(session).filter(isIdle);
  const previousTeams = new Set(
    idle.flatMap((court) => (court.lineup ? court.lineup.teams.map(teamKey) : [])),
  );
  const base = idle.reduce((current, court) => setLineup(current, court.id, null), session);
  const env = makeEnv(base, ctx);

  // The usual fill decides which Courts get a Lineup; it is also the first start.
  const greedy = fillLineups(base, ctx);
  const targets = fillOrder(base, idle).filter(
    (court) => greedy.courts.find((c) => c.id === court.id)!.lineup !== null,
  );
  const courts = targets.length;
  if (courts === 0) return base;

  const candidates = availablePlayerIds(base);
  const active = courts * 4;
  const { inn, field, slots } = restCut(candidates, active, env);
  const dom = domOf(field, env);
  const fieldSet = new Set(field);
  const innSet = new Set(inn);
  const partner = env.partner ?? new Map<string, string>();
  const skills = new Map(base.players.map((player) => [player.id, player.skill]));
  const fits = (court: Court, id: string) =>
    fitsCourt(court, skills.get(id) ?? ("intermediate" as SkillLevel));

  const picked = targets.flatMap((court) =>
    lineupPlayerIds(greedy.courts.find((c) => c.id === court.id)!.lineup),
  );
  const pickedSet = new Set(picked);
  const keepsUsualSteps = (order: readonly string[]) => {
    const chosen = new Set(order.slice(0, active));
    return (
      inn.every((id) => chosen.has(id)) &&
      [...chosen].every((id) => innSet.has(id) || fieldSet.has(id)) &&
      isAllowed(dom, chosen)
    );
  };
  // Without Fixed partners the usual steps can always be met; with them, only when the fill met them.
  const strict = partner.size === 0 || keepsUsualSteps(picked);
  // Who may take a place: the inn and the field, or (not `strict`) every Candidate.
  const pool = strict ? candidates.filter((id) => innSet.has(id) || fieldSet.has(id)) : candidates;
  const greedyOrder = (): string[] => [...picked, ...pool.filter((id) => !pickedSet.has(id))];

  /** Hard rules (and, when `strict`, the usual steps) for the active places. */
  const legal = (order: readonly string[]): boolean => {
    for (let k = 0; k < courts; k++) {
      for (let p = k * 4; p < k * 4 + 4; p++) {
        const id = order[p]!;
        if (!fits(targets[k]!, id)) return false;
        const mate = partner.get(id);
        if (mate !== undefined && order[p ^ 1] !== mate) return false;
      }
    }
    return !strict || keepsUsualSteps(order);
  };

  /** Field players added in random order, each only once everyone owed a place before them is in. */
  const randomChosen = (): string[] => {
    const chosen = new Set<string>();
    const order: string[] = [];
    while (order.length < slots) {
      const ready = field.filter(
        (p) => !chosen.has(p) && [...dom.get(p)!].every((x) => chosen.has(x)),
      );
      if (ready.length === 0) break;
      const next = ready[randomInt(ctx.rng, ready.length)]!;
      chosen.add(next);
      order.push(next);
    }
    return order;
  };

  const randomStart = () => {
    const chosen = randomChosen();
    return [
      ...shuffle([...inn, ...chosen], ctx.rng),
      ...shuffle(
        field.filter((id) => !chosen.includes(id)),
        ctx.rng,
      ),
    ];
  };

  /** Seed one start with the usual fill's picks, so we are never worse than them. */
  const greedyStart = (): string[] | null => {
    const order = greedyOrder();
    return legal(order) ? order : null;
  };

  type Found = { cost: Cost; order: string[] };
  let bestAny: Found | null = null;
  let bestDifferent: Found | null = null;
  let evaluations = 0;

  const consider = (order: string[]): Cost => {
    evaluations += 1;
    const cost = costOf(env, order, courts, previousTeams);
    const better = (best: Found | null) => {
      if (!best) return true;
      const diff = compareNumbers(cost, best.cost);
      return diff < 0 || (diff === 0 && ctx.rng() < 0.5);
    };
    if (better(bestAny)) bestAny = { cost, order: [...order] };
    // Identical Team set (on any Courts) is not "different".
    const sameTeams = previousTeams.size === active / 2 && cost[9] === active / 2;
    if (!sameTeams && better(bestDifferent)) bestDifferent = { cost, order: [...order] };
    return cost;
  };

  /**
   * The position swaps for moving the player at `i` (an active place) with the one at `j`: a plain
   * swap, or, when either has a Fixed partner, their whole Teams (a pair in the field moves as one).
   * Null when there is no such move.
   */
  const moveFor = (order: readonly string[], i: number, j: number): [number, number][] | null => {
    const a = order[i]!;
    const b = order[j]!;
    if (!partner.has(a) && !partner.has(b)) return [[i, j]];
    if (j < active) {
      if ((i ^ 1) === j || i === (j ^ 1)) return null;
      return [
        [i, j],
        [i ^ 1, j ^ 1],
      ];
    }
    // `j` is in the field: bring in two field players for the Team at `i`.
    let other: number;
    if (partner.has(b)) {
      other = order.indexOf(partner.get(b)!);
      if (other < active) return null;
    } else {
      other = active + randomInt(ctx.rng, order.length - active);
      if (other === j || partner.has(order[other]!)) return null;
    }
    return [
      [i, j],
      [i ^ 1, other],
    ];
  };
  const apply = (order: string[], swaps: readonly [number, number][]) => {
    for (const [x, y] of swaps) [order[x], order[y]] = [order[y]!, order[x]!];
  };
  const undo = (order: string[], swaps: readonly [number, number][]) => {
    for (const [x, y] of [...swaps].reverse()) [order[x], order[y]] = [order[y]!, order[x]!];
  };

  const perStart = Math.floor(MAX_EVALUATIONS / RESTARTS);
  let rejected = 0;
  for (let start = 0; start < RESTARTS; start++) {
    const first = start === 0 ? greedyStart() : null;
    const order = first ?? randomStart();
    if (!legal(order)) {
      if (++rejected > MAX_REJECTED) break;
      continue;
    }
    let cost = consider(order);
    while (evaluations < Math.min(MAX_EVALUATIONS, (start + 1) * perStart)) {
      const i = randomInt(ctx.rng, active);
      const j = randomInt(ctx.rng, order.length);
      const swaps = i === j ? null : moveFor(order, i, j);
      if (!swaps) {
        if (++rejected > MAX_REJECTED) break;
        continue;
      }
      apply(order, swaps);
      if (!legal(order)) {
        undo(order, swaps);
        if (++rejected > MAX_REJECTED) break;
        continue;
      }
      const next = consider(order);
      if (compareNumbers(next, cost) <= 0) cost = next;
      else undo(order, swaps);
    }
    if (rejected > MAX_REJECTED) break;
  }

  const winner = (bestDifferent ?? bestAny) as Found | null;
  if (!winner) return greedy;
  let result = base;
  chunks(winner.order, courts).forEach((teams, k) => {
    result = setLineup(result, targets[k]!.id, { teams });
  });
  // A Court the fill left empty may have Candidates now that the players are arranged differently.
  return fillLineups(result, ctx);
}
