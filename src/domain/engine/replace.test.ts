import { describe, expect, it } from "vite-plus/test";
import type { Lineup, Session, SessionPlayer, SkillLevel } from "../types.ts";
import { setLineup } from "./lineups.ts";
import { canReplace, replaceLineupPlayer, replaceOptions } from "./replace.ts";
import { lineupPlayerIds } from "./select.ts";
import { T0, makeCtx, match, player, session, unwrap, violations } from "./test-utils.ts";

const teams = (a1: string, a2: string, b1: string, b2: string): Lineup => ({
  teams: [
    [a1, a2],
    [b1, b2],
  ],
});

/** A Session with the given Lineups on Courts c1…cN (null for none) and Court levels by Court id. */
function withLineups(
  players: SessionPlayer[],
  lineups: (Lineup | null)[],
  levels: Record<string, SkillLevel[]> = {},
): Session {
  let s = session({ players, courts: lineups.length });
  s = {
    ...s,
    courts: s.courts.map((court) =>
      levels[court.id] ? { ...court, levels: levels[court.id] } : court,
    ),
  };
  lineups.forEach((lineup, i) => {
    s = setLineup(s, `c${i + 1}`, lineup);
  });
  return s;
}

const named = (...ids: string[]) => ids.map((id) => player(id));

function lineupOf(s: Session, courtId: string): Lineup | null {
  return s.courts.find((court) => court.id === courtId)!.lineup;
}

function heldAnywhere(s: Session, id: string): boolean {
  return s.courts.some((court) => lineupPlayerIds(court.lineup).includes(id));
}

describe("Replace with a free player", () => {
  const base = withLineups(named("ana", "ben", "cy", "dee", "eve"), [
    teams("ana", "ben", "cy", "dee"),
  ]);

  it("puts them in the exact spot and frees the player replaced", () => {
    const s = unwrap(replaceLineupPlayer(base, "c1", "ana", "eve", makeCtx()));
    expect(lineupOf(s, "c1")).toEqual(teams("eve", "ben", "cy", "dee"));
    expect(heldAnywhere(s, "ana")).toBe(false);
    expect(violations(s)).toEqual([]);
  });

  it("ignores Rest: a player on a long Streak still comes in", () => {
    const matches = [1, 2, 3].map((n) =>
      match({
        id: `m${n}`,
        teams: [
          ["eve", "x1"],
          ["x2", "x3"],
        ],
        startedAt: T0 - (40 - n * 10) * 60_000,
        endedAt: T0 - (35 - n * 10) * 60_000,
        number: n,
      }),
    );
    const tired = {
      ...base,
      players: [...base.players, ...named("x1", "x2", "x3")],
      matches,
    };
    const s = unwrap(replaceLineupPlayer(tired, "c1", "ana", "eve", makeCtx()));
    expect(lineupOf(s, "c1")!.teams[0][0]).toBe("eve");
  });
});

describe("Replace with an Opponent", () => {
  it("makes the two trade places", () => {
    const base = withLineups(named("ana", "ben", "cy", "dee"), [teams("ana", "ben", "cy", "dee")]);
    const s = unwrap(replaceLineupPlayer(base, "c1", "ana", "dee", makeCtx()));
    expect(lineupOf(s, "c1")).toEqual(teams("dee", "ben", "cy", "ana"));
  });

  it("refuses the teammate: trading with them changes nothing", () => {
    const base = withLineups(named("ana", "ben", "cy", "dee"), [teams("ana", "ben", "cy", "dee")]);
    expect(replaceLineupPlayer(base, "c1", "ana", "ben", makeCtx())).toEqual({
      ok: false,
      reason: "player-not-available",
    });
  });
});

describe("Replace with a player from another Court's Lineup", () => {
  it("brings them over and fills their old spot by the usual rules, the other three staying", () => {
    const base = withLineups(named("ana", "ben", "cy", "dee", "bea", "fay", "gus", "hal", "ivy"), [
      teams("ana", "ben", "cy", "dee"),
      teams("bea", "fay", "gus", "hal"),
    ]);
    for (const seed of [1, 2, 3, 4, 5]) {
      const s = unwrap(replaceLineupPlayer(base, "c1", "ana", "bea", makeCtx(seed)));
      expect(lineupOf(s, "c1")).toEqual(teams("bea", "ben", "cy", "dee"));
      const court2 = lineupPlayerIds(lineupOf(s, "c2"));
      expect(court2).toHaveLength(4);
      expect(court2).not.toContain("bea");
      expect(court2).toEqual(expect.arrayContaining(["fay", "gus", "hal"]));
      expect(["ana", "ivy"]).toContain(court2.find((id) => !["fay", "gus", "hal"].includes(id)));
      expect(violations(s)).toEqual([]);
    }
  });

  it("leaves that Court without a Lineup when nobody fits the spot, and says so beforehand", () => {
    const players = [
      ...named("ana", "ben", "cy", "dee"),
      ...["bea", "fay", "gus", "hal"].map((id) => player(id, "advanced")),
    ];
    const base = withLineups(
      players,
      [teams("ana", "ben", "cy", "dee"), teams("bea", "fay", "gus", "hal")],
      { c2: ["advanced"] },
    );
    const s = unwrap(replaceLineupPlayer(base, "c1", "ana", "bea", makeCtx()));
    expect(lineupOf(s, "c2")).toBeNull();
    expect(violations(s)).toEqual([]);

    const bea = replaceOptions(base, "c1", "ana", makeCtx())!.find((o) => o.playerId === "bea");
    expect(bea).toMatchObject({ group: "other-lineup", fromCourtId: "c2", leavesCourtEmpty: true });
  });

  it("then gives a Court without a Lineup one if the players freed make it possible", () => {
    const players = [
      ...named("ana", "ben", "cy", "dee", "ivy"),
      ...["bea", "fay", "gus", "hal"].map((id) => player(id, "advanced")),
    ];
    const base = withLineups(
      players,
      [teams("ana", "ben", "cy", "dee"), teams("bea", "fay", "gus", "hal"), null],
      { c2: ["advanced"] },
    );
    const s = unwrap(replaceLineupPlayer(base, "c1", "ana", "bea", makeCtx()));
    expect(lineupOf(s, "c2")).toBeNull();
    expect(lineupPlayerIds(lineupOf(s, "c3"))).toHaveLength(4);
    expect(violations(s)).toEqual([]);
  });
});

describe("hard rules", () => {
  it("refuses a player who doesn't fit the Court levels", () => {
    const players = [...named("ana", "ben", "cy", "dee"), player("bo", "beginner")];
    const base = withLineups(players, [teams("ana", "ben", "cy", "dee")], {
      c1: ["intermediate"],
    });
    expect(replaceLineupPlayer(base, "c1", "ana", "bo", makeCtx())).toEqual({
      ok: false,
      reason: "doesnt-fit",
    });
    const bo = replaceOptions(base, "c1", "ana", makeCtx())!.find((o) => o.playerId === "bo");
    expect(bo).toMatchObject({ group: "free", blocked: "doesnt-fit" });
  });

  it("refuses a player with a Fixed partner, and can't replace one", () => {
    const players = named("ana", "ben", "cy", "dee", "eve", "fay").map((p) =>
      p.id === "eve" || p.id === "fay"
        ? { ...p, fixedPartnerId: p.id === "eve" ? "fay" : "eve" }
        : p.id === "cy" || p.id === "dee"
          ? { ...p, fixedPartnerId: p.id === "cy" ? "dee" : "cy" }
          : p,
    );
    const base = withLineups(players, [teams("ana", "ben", "cy", "dee")]);
    expect(replaceLineupPlayer(base, "c1", "ana", "eve", makeCtx())).toEqual({
      ok: false,
      reason: "fixed-partner",
    });
    expect(replaceLineupPlayer(base, "c1", "cy", "eve", makeCtx())).toEqual({
      ok: false,
      reason: "fixed-partner",
    });
    expect(canReplace(base, "c1", "cy")).toBe(false);
    expect(canReplace(base, "c1", "ana")).toBe(true);
    expect(replaceOptions(base, "c1", "cy", makeCtx())).toBeNull();
    const options = replaceOptions(base, "c1", "ana", makeCtx())!;
    expect(options.find((o) => o.playerId === "eve")?.blocked).toBe("fixed-partner");
    expect(options.find((o) => o.playerId === "cy")).toMatchObject({
      group: "opponent",
      blocked: "fixed-partner",
    });
  });
});

describe("who is offered", () => {
  it("leaves out the player replaced, their teammate, and players who can't play now", () => {
    const players = named("ana", "ben", "cy", "dee", "eve", "sat", "gone", "w1", "w2", "w3", "w4");
    const s0 = withLineups(
      players.map((p) =>
        p.id === "sat" ? { ...p, sittingOut: true } : p.id === "gone" ? { ...p, removed: true } : p,
      ),
      [teams("ana", "ben", "cy", "dee"), null],
    );
    const active = match({
      id: "m1",
      court: 2,
      teams: [
        ["w1", "w2"],
        ["w3", "w4"],
      ],
      startedAt: T0,
    });
    const s = {
      ...s0,
      matches: [active],
      courts: s0.courts.map((court) =>
        court.id === "c2" ? { ...court, activeMatchId: "m1" } : court,
      ),
    };
    const options = replaceOptions(s, "c1", "ana", makeCtx())!;
    expect(options.map((o) => [o.playerId, o.group])).toEqual([
      ["cy", "opponent"],
      ["dee", "opponent"],
      ["eve", "free"],
    ]);
    expect(replaceLineupPlayer(s, "c1", "ana", "w1", makeCtx())).toEqual({
      ok: false,
      reason: "player-not-available",
    });
    expect(replaceLineupPlayer(s, "c1", "ana", "sat", makeCtx())).toEqual({
      ok: false,
      reason: "player-not-available",
    });
  });

  it("refuses a Busy Court, and a player not in the Lineup", () => {
    const base = withLineups(named("ana", "ben", "cy", "dee", "eve"), [
      teams("ana", "ben", "cy", "dee"),
    ]);
    expect(replaceLineupPlayer(base, "c1", "eve", "ana", makeCtx())).toEqual({
      ok: false,
      reason: "not-in-lineup",
    });
    const busy = {
      ...base,
      courts: base.courts.map((court) => ({ ...court, activeMatchId: "m" })),
    };
    expect(replaceLineupPlayer(busy, "c1", "ana", "eve", makeCtx())).toEqual({
      ok: false,
      reason: "court-busy",
    });
  });
});
