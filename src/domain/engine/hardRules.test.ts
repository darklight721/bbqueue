import { describe, expect, it } from "vite-plus/test";
import { parseSession } from "../parseSession.ts";
import type { Session, SessionPlayer, SkillLevel } from "../types.ts";
import { levelsToSave, normalizeLevels, offeredLevels, partnerMap } from "./hardRules.ts";
import { fillLineups } from "./lineups.ts";
import {
  fill,
  moveQueueToCourt,
  rehashAll,
  rehashCourt,
  removePlayer,
  setCourtLevels,
  setFixedPartner,
  setSittingOut,
  setSkill,
  startMatch,
  swapIntoLineup,
} from "./operations.ts";
import { addQueue, canMoveQueue, setQueueSlot } from "./queues.ts";
import {
  candidatesFor,
  legalSplits,
  lineupPlayerIds,
  makeEnv,
  mixOf,
  partnerRepeats,
  rankOf,
  restKey,
  restsTier,
} from "./select.ts";
import { countPlayers, sparePlayers } from "./spare.ts";
import { upNext } from "./upNext.ts";
import {
  MIN,
  T0,
  at,
  lineupSet,
  makeCtx,
  match,
  player,
  session,
  unwrap,
  violations,
} from "./test-utils.ts";

/** Players `a1…aN` Advanced, `i1…iN` Intermediate, `b1…bN` Beginner. */
function roster(counts: { a?: number; i?: number; b?: number }): SessionPlayer[] {
  const make = (prefix: string, count: number, skill: SkillLevel) =>
    Array.from({ length: count }, (_, k) => player(`${prefix}${k + 1}`, skill));
  return [
    ...make("a", counts.a ?? 0, "advanced"),
    ...make("i", counts.i ?? 0, "intermediate"),
    ...make("b", counts.b ?? 0, "beginner"),
  ];
}

function withLevels(s: Session, courtNumber: number, levels: SkillLevel[]): Session {
  return {
    ...s,
    courts: s.courts.map((court) => (court.number === courtNumber ? { ...court, levels } : court)),
  };
}

function partnered(players: SessionPlayer[], a: string, b: string): SessionPlayer[] {
  return players.map((p) =>
    p.id === a ? { ...p, fixedPartnerId: b } : p.id === b ? { ...p, fixedPartnerId: a } : p,
  );
}

const skillOf = (s: Session, id: string) => s.players.find((p) => p.id === id)!.skill;

/** The Team in Court `courtNumber`'s Lineup that holds `id`. */
function teamOf(s: Session, courtNumber: number, id: string): string[] | undefined {
  const court = s.courts.find((c) => c.number === courtNumber)!;
  return court.lineup?.teams.find((team) => team.includes(id));
}

// --------------------------------------------------------------------- Court levels

describe("Court levels: which can be chosen", () => {
  it("offers a Skill level 4 Session players have, Sitting out included, removed not", () => {
    const players = roster({ a: 4, i: 3, b: 5 }).map((p) =>
      p.id === "a1" ? { ...p, sittingOut: true } : p.id === "b1" ? { ...p, removed: true } : p,
    );
    const s = session({ players });
    expect(offeredLevels(s, s.courts[0]!)).toEqual(["beginner", "advanced"]);
  });

  it("keeps showing a level the Court already has, even below 4 players", () => {
    const s = withLevels(session({ players: roster({ a: 3, i: 6 }) }), 1, ["advanced"]);
    expect(offeredLevels(s, s.courts[0]!)).toEqual(["intermediate", "advanced"]);
  });

  it("saves every Skill level when every offered one is selected, and nothing for none", () => {
    expect(levelsToSave(["advanced", "intermediate"], ["intermediate", "advanced"])).toEqual([
      "beginner",
      "intermediate",
      "advanced",
    ]);
    expect(levelsToSave(["advanced"], ["intermediate", "advanced"])).toEqual(["advanced"]);
    expect(levelsToSave([], ["advanced"])).toBeNull();
  });

  it("stores levels in order without repeats, and every level as unrestricted", () => {
    expect(normalizeLevels(["advanced", "beginner", "advanced", "pro"])).toEqual([
      "beginner",
      "advanced",
    ]);
    expect(normalizeLevels(["advanced", "beginner", "intermediate"])).toBeUndefined();
  });
});

describe("setCourtLevels", () => {
  it("refuses an empty set and an unknown Court", () => {
    const s = session({ players: roster({ a: 4, i: 4 }) });
    expect(setCourtLevels(s, "c1", [], makeCtx())).toEqual({
      ok: false,
      reason: "levels-required",
    });
    expect(setCourtLevels(s, "nope", ["advanced"], makeCtx())).toEqual({
      ok: false,
      reason: "court-not-found",
    });
  });

  it("re-picks a Lineup that no longer fits, with players who fit", () => {
    const ctx = makeCtx();
    const s = fill(session({ players: roster({ a: 4, i: 4 }), courts: 1 }), ctx);
    const next = unwrap(setCourtLevels(s, "c1", ["advanced"], ctx));
    expect(next.courts[0]!.levels).toEqual(["advanced"]);
    expect(lineupSet(next, 1)).toEqual(["a1", "a2", "a3", "a4"]);
    expect(violations(next)).toEqual([]);
  });

  it("makes the Court unrestricted (levels absent) when every level is selected", () => {
    const ctx = makeCtx();
    const s = withLevels(session({ players: roster({ a: 4, i: 4 }) }), 1, ["advanced"]);
    const next = unwrap(setCourtLevels(s, "c1", ["beginner", "intermediate", "advanced"], ctx));
    expect(next.courts[0]).not.toHaveProperty("levels");
  });

  it("leaves an Active match playing", () => {
    const ctx = makeCtx();
    let s = fill(session({ players: roster({ i: 4 }) }), ctx);
    s = unwrap(startMatch(s, "c1", ctx));
    const next = unwrap(setCourtLevels(s, "c1", ["advanced"], ctx));
    expect(next.courts[0]!.activeMatchId).toBe(s.courts[0]!.activeMatchId);
    expect(next.matches).toEqual(s.matches);
  });

  it("leaves the Court without a Lineup when fewer than four free players fit", () => {
    const ctx = makeCtx();
    const s = fill(session({ players: roster({ a: 3, i: 5 }) }), ctx);
    const next = unwrap(setCourtLevels(s, "c1", ["advanced"], ctx));
    expect(next.courts[0]!.lineup).toBeNull();
    expect(violations(next)).toEqual([]);
  });
});

describe("a Court left with one level to choose from", () => {
  it("becomes unrestricted when a player leaves, and gets a Lineup", () => {
    const ctx = makeCtx();
    // Advanced-only, with 3 Advanced and 4 Intermediate: waiting for Advanced players.
    let s = fill(
      withLevels(session({ players: roster({ a: 3, i: 4 }), courts: 1 }), 1, ["advanced"]),
      ctx,
    );
    expect(s.courts[0]!.lineup).toBeNull();
    s = unwrap(removePlayer(s, "i1", ctx));
    expect(s.courts[0]).not.toHaveProperty("levels");
    expect(s.courts[0]!.lineup).not.toBeNull();
    expect(violations(s)).toEqual([]);
  });

  it("becomes unrestricted when a Skill change leaves its other level with 3 players", () => {
    const ctx = makeCtx();
    const s = fill(withLevels(session({ players: roster({ a: 4, i: 4 }) }), 1, ["advanced"]), ctx);
    const next = unwrap(setSkill(s, "i1", "beginner", ctx));
    expect(next.courts[0]).not.toHaveProperty("levels");
  });

  it("stays restricted while another level still has 4 players, even if its own has fewer", () => {
    const ctx = makeCtx();
    const s = fill(withLevels(session({ players: roster({ a: 4, i: 4 }) }), 1, ["advanced"]), ctx);
    const next = unwrap(removePlayer(s, "a4", ctx));
    expect(next.courts[0]!.levels).toEqual(["advanced"]);
  });

  it("keeps a two-level restriction, which is always a choice", () => {
    const ctx = makeCtx();
    const s = fill(
      withLevels(session({ players: roster({ a: 4, i: 4, b: 4 }) }), 1, [
        "intermediate",
        "advanced",
      ]),
      ctx,
    );
    const next = unwrap(removePlayer(unwrap(removePlayer(s, "i1", ctx)), "b1", ctx));
    expect(next.courts[0]!.levels).toEqual(["intermediate", "advanced"]);
  });
});

describe("picking with Court levels", () => {
  it("only offers players who fit as Candidates", () => {
    const s = withLevels(session({ players: roster({ a: 4, i: 2, b: 2 }) }), 1, [
      "beginner",
      "advanced",
    ]);
    expect(candidatesFor(s, "c1").sort()).toEqual(["a1", "a2", "a3", "a4", "b1", "b2"]);
  });

  it("gives a restricted Court its Lineup before an unrestricted Court with a lower number", () => {
    const s = withLevels(session({ players: roster({ a: 4, i: 4 }), courts: 2 }), 2, ["advanced"]);
    const filled = fillLineups(s, makeCtx());
    expect(lineupSet(filled, 2)).toEqual(["a1", "a2", "a3", "a4"]);
    expect(lineupSet(filled, 1)).toEqual(["i1", "i2", "i3", "i4"]);
  });

  it("fills the restricted Court with the fewest players who fit first", () => {
    let s = session({ players: roster({ a: 4, i: 4, b: 4 }), courts: 3 });
    s = withLevels(withLevels(s, 1, ["intermediate", "advanced"]), 2, ["advanced"]);
    const filled = fillLineups(s, makeCtx());
    expect(lineupSet(filled, 2)).toEqual(["a1", "a2", "a3", "a4"]);
    expect(lineupSet(filled, 1)).toEqual(["i1", "i2", "i3", "i4"]);
    expect(lineupSet(filled, 3)).toEqual(["b1", "b2", "b3", "b4"]);
  });

  it("re-picks a Lineup on a restricted Court when a player in it no longer fits", () => {
    const ctx = makeCtx();
    const s = fill(withLevels(session({ players: roster({ a: 6, i: 4 }) }), 1, ["advanced"]), ctx);
    const inLineup = lineupSet(s, 1)[0]!;
    const next = unwrap(setSkill(s, inLineup, "intermediate", ctx));
    expect(lineupSet(next, 1)).not.toContain(inLineup);
    expect(lineupSet(next, 1).every((id) => skillOf(next, id) === "advanced")).toBe(true);
  });

  it("Rehash, Rehash all and Swap anyway respect Court levels", () => {
    for (let seed = 1; seed <= 10; seed++) {
      const ctx = makeCtx(seed);
      let s = withLevels(session({ players: roster({ a: 6, i: 6 }), courts: 2 }), 1, ["advanced"]);
      s = fill(s, ctx);
      const fits = (x: Session) => lineupSet(x, 1).every((id) => skillOf(x, id) === "advanced");
      const rehashed = rehashCourt(s, "c1", ctx);
      if (rehashed.ok) expect(fits(rehashed.session)).toBe(true);
      const all = unwrap(rehashAll(s, ctx));
      expect(fits(all)).toBe(true);
      expect(violations(all)).toEqual([]);
      const swapped = swapIntoLineup(s, "c1", ctx);
      if (swapped.ok) expect(fits(swapped.session)).toBe(true);
    }
  });
});

describe("Queues and Court levels", () => {
  it("can't move onto a Court the Queue doesn't fit; the reason names the first who doesn't", () => {
    const ctx = makeCtx();
    let s = withLevels(session({ players: roster({ a: 4, i: 4 }) }), 1, ["advanced"]);
    s = addQueue(s, ctx);
    const q = s.queues[0]!.id;
    for (const [team, slot, id] of [
      [0, 0, "a1"],
      [0, 1, "i2"],
      [1, 0, "i1"],
      [1, 1, "a2"],
    ] as const) {
      s = unwrap(setQueueSlot(s, q, team, slot, id));
    }
    expect(canMoveQueue(s, s.queues[0]!, s.courts[0]!)).toEqual({
      ok: false,
      reason: "player-level",
      playerId: "i2",
      playerName: "i2",
      levels: ["advanced"],
    });
    expect(moveQueueToCourt(s, q, "c1", ctx)).toEqual({ ok: false, reason: "player-level" });
  });
});

describe("Up next with Court levels", () => {
  const played = (s: Session) => ({
    ...s,
    matches: [
      match({
        id: "m0",
        teams: [
          ["x1", "x2"],
          ["x3", "x4"],
        ],
        startedAt: T0 - 30 * MIN,
        endedAt: T0 - 10 * MIN,
        number: 1,
      }),
    ],
  });

  it("isn't shown when every Court has Court levels", () => {
    const s = played(withLevels(session({ players: roster({ a: 8 }) }), 1, ["advanced"]));
    expect(upNext(s, T0)).toBeNull();
  });

  it("forecasts for a Court without Court levels", () => {
    let s = session({ players: roster({ a: 8, i: 4 }), courts: 2 });
    s = played(withLevels(s, 1, ["advanced"]));
    expect(upNext(s, T0)!.rows).toHaveLength(4);
  });
});

// ------------------------------------------------------------------- Fixed partners

describe("setFixedPartner", () => {
  it("sets both players, both ways", () => {
    const s = unwrap(
      setFixedPartner(session({ players: roster({ i: 8 }) }), "i1", "i2", makeCtx()),
    );
    expect(partnerMap(s)).toEqual(
      new Map([
        ["i1", "i2"],
        ["i2", "i1"],
      ]),
    );
  });

  it("ends the earlier Fixed partners of either player", () => {
    const ctx = makeCtx();
    let s = session({ players: roster({ i: 8 }) });
    s = unwrap(setFixedPartner(s, "i1", "i2", ctx));
    s = unwrap(setFixedPartner(s, "i3", "i4", ctx));
    s = unwrap(setFixedPartner(s, "i2", "i3", ctx));
    expect(s.players.find((p) => p.id === "i1")!.fixedPartnerId).toBeUndefined();
    expect(s.players.find((p) => p.id === "i4")!.fixedPartnerId).toBeUndefined();
    expect(partnerMap(s).get("i2")).toBe("i3");
    expect(partnerMap(s).get("i3")).toBe("i2");
  });

  it("ends a player's Fixed partners with null, and refuses themselves", () => {
    const ctx = makeCtx();
    let s = unwrap(setFixedPartner(session({ players: roster({ i: 8 }) }), "i1", "i2", ctx));
    s = unwrap(setFixedPartner(s, "i2", null, ctx));
    expect(partnerMap(s).size).toBe(0);
    expect(setFixedPartner(s, "i1", "i1", ctx)).toEqual({ ok: false, reason: "same-player" });
  });

  it("re-picks a Lineup that holds only one of the two, keeping Active matches and Queues", () => {
    const ctx = makeCtx();
    let s = fill(session({ players: roster({ i: 8 }) }), ctx);
    const inside = lineupSet(s, 1)[0]!;
    const outside = s.players.map((p) => p.id).find((id) => !lineupSet(s, 1).includes(id))!;
    s = addQueue(s, ctx);
    s = unwrap(setQueueSlot(s, s.queues[0]!.id, 0, 0, inside));
    const next = unwrap(setFixedPartner(s, inside, outside, ctx));
    const ids = lineupSet(next, 1);
    expect(ids.includes(inside)).toBe(ids.includes(outside));
    expect(next.queues).toEqual(s.queues);
    expect(violations(next)).toEqual([]);
  });

  it("removing one of them ends the Fixed partners and keeps the other", () => {
    const ctx = makeCtx();
    let s = unwrap(setFixedPartner(session({ players: roster({ i: 8 }) }), "i1", "i2", ctx));
    s = unwrap(removePlayer(s, "i1", ctx));
    const other = s.players.find((p) => p.id === "i2")!;
    expect(other.removed).toBe(false);
    expect(other.fixedPartnerId).toBeUndefined();
    expect(violations(s)).toEqual([]);
  });
});

describe("picking Fixed partners", () => {
  it("puts them in a Lineup together, as one Team", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const ctx = makeCtx(seed);
      const s = fill(session({ players: partnered(roster({ i: 6 }), "i1", "i2") }), ctx);
      const ids = lineupSet(s, 1);
      expect(ids.includes("i1")).toBe(ids.includes("i2"));
      if (ids.includes("i1")) expect(teamOf(s, 1, "i1")).toContain("i2");
    }
  });

  it("neither can be picked while one is Sitting out; both can once they're back", () => {
    const ctx = makeCtx();
    let s = fill(session({ players: partnered(roster({ i: 6 }), "i1", "i2"), courts: 1 }), ctx);
    s = unwrap(setSittingOut(s, "i1", true, ctx));
    expect(lineupSet(s, 1)).not.toContain("i2");
    expect(
      candidatesFor({ ...s, courts: [{ ...s.courts[0]!, lineup: null }] }, "c1"),
    ).not.toContain("i2");
    s = unwrap(setSittingOut(s, "i1", false, ctx));
    expect(candidatesFor({ ...s, courts: [{ ...s.courts[0]!, lineup: null }] }, "c1")).toEqual(
      expect.arrayContaining(["i1", "i2"]),
    );
  });

  it("both must fit a restricted Court's levels", () => {
    const players = partnered(roster({ a: 5, i: 3 }), "a1", "i1");
    const s = withLevels(session({ players }), 1, ["advanced"]);
    expect(candidatesFor(s, "c1").sort()).toEqual(["a2", "a3", "a4", "a5"]);
  });

  it("leaves the other out of Up next and the Spare players count while one sits out", () => {
    const ctx = makeCtx();
    let s = session({ players: partnered(roster({ i: 10 }), "i1", "i2"), courts: 1 });
    s = {
      ...s,
      matches: [
        match({
          id: "m0",
          teams: [
            ["i7", "i8"],
            ["i9", "i10"],
          ],
          startedAt: T0 - 30 * MIN,
          endedAt: T0 - 10 * MIN,
          number: 1,
        }),
      ],
    };
    s = unwrap(setSittingOut(s, "i1", true, at(ctx, T0)));
    const forecast = upNext({ ...s, courts: [{ ...s.courts[0]!, lineup: null }] }, T0)!;
    expect(forecast.rows.map((row) => row.playerId)).not.toContain("i2");
    expect(sparePlayers(s)).toBe(8 - 4);
    // The Rests-in-a-row limit still counts them.
    expect(countPlayers(s)).toBe(9);
  });

  it("a Queue may split them; they stay Fixed partners", () => {
    const ctx = makeCtx();
    let s = fill(session({ players: partnered(roster({ i: 10 }), "i1", "i2"), courts: 2 }), ctx);
    s = addQueue(s, ctx);
    const q = s.queues[0]!.id;
    for (const [team, slot, id] of [
      [0, 0, "i1"],
      [0, 1, "i3"],
      [1, 0, "i4"],
      [1, 1, "i5"],
    ] as const) {
      s = unwrap(setQueueSlot(s, q, team, slot, id));
    }
    const idle = s.courts.find((c) => c.activeMatchId === null)!;
    const next = unwrap(moveQueueToCourt(s, q, idle.id, ctx));
    expect(partnerMap(next).get("i1")).toBe("i2");
    // i2 waits for i1 (on court): in no Lineup.
    expect(next.courts.flatMap((c) => lineupPlayerIds(c.lineup))).not.toContain("i2");
    expect(violations(next)).toEqual([]);
  });

  it("Rehash of two sets of Fixed partners has nothing different without anyone else", () => {
    const ctx = makeCtx();
    const players = partnered(partnered(roster({ i: 4 }), "i1", "i2"), "i3", "i4");
    const s = fill(session({ players }), ctx);
    expect(rehashCourt(s, "c1", ctx)).toEqual({ ok: false, reason: "no-other-balanced-teams" });
  });

  it("Swap anyway brings in both Fixed partners in place of one whole Team", () => {
    const ctx = makeCtx();
    const players = partnered(roster({ i: 6 }), "i5", "i6");
    let s = session({ players });
    s = {
      ...s,
      courts: [
        {
          ...s.courts[0]!,
          lineup: {
            teams: [
              ["i1", "i2"],
              ["i3", "i4"],
            ],
          },
        },
      ],
    };
    const swapped = unwrap(swapIntoLineup(s, "c1", ctx));
    const ids = lineupSet(swapped, 1);
    expect(ids).toEqual(expect.arrayContaining(["i5", "i6"]));
    expect(teamOf(swapped, 1, "i5")).toContain("i6");
    const stayed = ids.filter((id) => id !== "i5" && id !== "i6").sort();
    expect([
      ["i1", "i2"],
      ["i3", "i4"],
    ]).toContainEqual(stayed);
  });
});

describe("ranking Fixed partners (ADR-0011: whichever is owed less)", () => {
  // p1 played two Matches in a row; p2 sat both out.
  const players = partnered(roster({ i: 8 }), "i1", "i2");
  const s = session({
    players,
    matches: [
      match({
        id: "m1",
        teams: [
          ["i1", "i3"],
          ["i4", "i5"],
        ],
        startedAt: T0 - 40 * MIN,
        endedAt: T0 - 25 * MIN,
        number: 1,
        freeAtStart: ["i2", "i6", "i7", "i8"],
      }),
      match({
        id: "m2",
        teams: [
          ["i1", "i6"],
          ["i7", "i8"],
        ],
        startedAt: T0 - 20 * MIN,
        endedAt: T0 - 5 * MIN,
        number: 2,
        freeAtStart: ["i2", "i3", "i4", "i5"],
      }),
    ],
  });
  const env = makeEnv(s, makeCtx(1, T0));

  it("takes the longer Streak, the fewer Rests in a row, the more Matches and the shorter Wait", () => {
    const own1 = env.history.byPlayer.get("i1")!;
    const own2 = env.history.byPlayer.get("i2")!;
    expect(own1.streak).toBe(2);
    expect(own2.rests).toBe(2);
    for (const id of ["i1", "i2"]) {
      expect(rankOf(env, id)).toMatchObject({
        streak: 2,
        rests: 0,
        recent: own1.recent,
        total: 2,
        wait: Math.min(own1.wait, own2.wait),
      });
    }
    expect(restKey(env, "i2")).toBe(restKey(env, "i1"));
    expect(restsTier(env, "i2")).toBe(0);
  });

  it("keeps them on one Team; their own partnership counts against neither Mixing nor New partners", () => {
    const four = ["i1", "i3", "i2", "i4"];
    expect(legalSplits(env, four)).toEqual([
      [
        ["i1", "i2"],
        ["i3", "i4"],
      ],
    ]);
    const withPartners = makeEnv(
      { ...s, players: partnered(roster({ i: 8 }), "i1", "i3") },
      makeCtx(1, T0),
    );
    const without = makeEnv({ ...s, players: roster({ i: 8 }) }, makeCtx(1, T0));
    expect(mixOf(without, ["i1", "i3"])).toBe(1);
    expect(mixOf(withPartners, ["i1", "i3"])).toBe(0);
    const teams: [[string, string], [string, string]] = [
      ["i1", "i3"],
      ["i6", "i7"],
    ];
    expect(partnerRepeats(without, teams)).toBe(1);
    expect(partnerRepeats(withPartners, teams)).toBe(0);
  });
});

describe("parseSession and the hard rules", () => {
  const base = session({ players: roster({ i: 6 }), courts: 2 });

  it("drops unknown Court levels; none left, or every level, is unrestricted", () => {
    const raw = JSON.parse(JSON.stringify(base));
    raw.courts[0].levels = ["advanced", "pro"];
    raw.courts[1].levels = ["pro"];
    const parsed = parseSession(raw)!;
    expect(parsed.courts[0]!.levels).toEqual(["advanced"]);
    expect(parsed.courts[1]).not.toHaveProperty("levels");
  });

  it("drops a Fixed partner link that doesn't point back, or points at a removed player", () => {
    const raw = JSON.parse(JSON.stringify(base));
    raw.players[0].fixedPartnerId = "i2";
    raw.players[1].fixedPartnerId = "i1";
    raw.players[2].fixedPartnerId = "i4"; // one-way
    raw.players[4].fixedPartnerId = "i6";
    raw.players[5].fixedPartnerId = "i5";
    raw.players[5].removed = true;
    const parsed = parseSession(raw)!;
    expect(parsed.players.map((p) => p.fixedPartnerId)).toEqual([
      "i2",
      "i1",
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });
});
