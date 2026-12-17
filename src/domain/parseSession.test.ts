import { describe, expect, it } from "vite-plus/test";
import { toEndedSession } from "./engine/endedSession.ts";
import { match, player, session } from "./engine/test-utils.ts";
import { parseEndedSession, parseSession } from "./parseSession.ts";
import type { Session } from "./types.ts";

const T = 1_000_000_000_000;

function played(): Session {
  const base = session({
    players: [player("a"), player("b"), player("c"), player("d")],
    courts: 2,
    matches: [
      match({
        id: "m1",
        teams: [
          ["a", "b"],
          ["c", "d"],
        ],
        startedAt: T,
        endedAt: T + 1000,
        number: 1,
        score: [21, 10],
      }),
    ],
  });
  return {
    ...base,
    queues: [
      {
        id: "q1",
        slots: [
          ["a", "b"],
          ["c", null],
        ],
      },
    ],
    streakResetAt: { a: T },
  };
}

/** Turns a value into what JSON would give back, as data from storage or the server is. */
const viaJson = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

describe("parseSession", () => {
  it("accepts a real Session as it is", () => {
    const real = played();
    expect(parseSession(viaJson(real))).toEqual(real);
  });

  it("keeps a Session player's Account and a Court's Lineup", () => {
    const real = played();
    real.players[0] = { ...real.players[0]!, accountId: "ann-1234", clubPlayerId: "cp1" };
    real.courts[1] = {
      ...real.courts[1]!,
      lineup: {
        teams: [
          ["a", "b"],
          ["c", "d"],
        ],
      },
    };
    expect(parseSession(viaJson(real))).toEqual(real);
  });

  it("reads a Session without a Point system or planned hours, and writes the placeholders (ADR-0012)", () => {
    const data = viaJson(played()) as Record<string, unknown>;
    delete data.pointSystem;
    delete data.plannedHours;
    for (const m of data.matches as Record<string, unknown>[]) delete m.target;
    const parsed = parseSession(data);
    expect(parsed).toMatchObject({ pointSystem: 21, plannedHours: 2 });
    expect(parsed?.matches[0]?.target).toBe(21);
  });

  it("reads an older 31-point Session as the 21 placeholder", () => {
    const data = viaJson(played()) as Record<string, unknown>;
    data.pointSystem = 31;
    data.plannedHours = 3;
    (data.matches as Record<string, unknown>[])[0]!.target = 31;
    const parsed = parseSession(data);
    expect(parsed).toMatchObject({ pointSystem: 21, plannedHours: 2 });
    expect(parsed?.matches[0]?.target).toBe(21);
  });

  it("gives a Match saved before Winners existed the Winner from its Score", () => {
    const data = viaJson(played()) as { matches: Record<string, unknown>[] };
    delete data.matches[0]!.winner;
    expect(parseSession(data)?.matches[0]).toMatchObject({ winner: 0, score: [21, 10] });
  });

  it("keeps a Winner picked without a Score, and lets a Score overrule a Winner that disagrees", () => {
    const data = viaJson(played()) as { matches: Record<string, unknown>[] };
    data.matches[0]!.score = null;
    data.matches[0]!.winner = 1;
    expect(parseSession(data)?.matches[0]).toMatchObject({ winner: 1, score: null });
    data.matches[0]!.score = [21, 10];
    expect(parseSession(data)?.matches[0]).toMatchObject({ winner: 0, score: [21, 10] });
    data.matches[0]!.score = null;
    data.matches[0]!.winner = 7;
    expect(parseSession(data)?.matches[0]).toMatchObject({ winner: null, score: null });
  });

  it("fills in what older saves lack: the Club's name and a Match's Target", () => {
    const old = viaJson(played()) as Record<string, unknown>;
    delete old.clubName;
    delete old.clubId;
    delete old.streakResetAt;
    for (const m of old.matches as Record<string, unknown>[]) delete m.target;
    const parsed = parseSession(old);
    expect(parsed?.clubName).toBeNull();
    expect(parsed?.clubId).toBeNull();
    expect(parsed?.streakResetAt).toEqual({});
    expect(parsed?.matches[0]?.target).toBe(21);
  });

  it("fills in Court names for older saves, from the Court's number", () => {
    const real = played();
    const value = viaJson(real) as {
      courts: Record<string, unknown>[];
      matches: Record<string, unknown>[];
    };
    for (const court of value.courts) delete court.name;
    for (const match of value.matches) {
      delete match.courtName;
      delete match.courtId;
    }
    const parsed = parseSession(value)!;
    expect(parsed.courts.map((court) => court.name)).toEqual(
      real.courts.map((c) => `Court ${c.number}`),
    );
    expect(parsed.matches[0]!.courtName).toBe(`Court ${real.matches[0]!.courtNumber}`);
    expect(parsed.matches[0]).not.toHaveProperty("courtId");
  });

  it("cuts a Court name that is too long", () => {
    const real = played();
    real.courts[0] = { ...real.courts[0]!, name: "x".repeat(50) };
    expect(parseSession(viaJson(real))!.courts[0]!.name).toHaveLength(20);
  });

  it("drops fields it doesn't know", () => {
    const parsed = parseSession({ ...(viaJson(played()) as object), isAdmin: true, __proto__: 1 });
    expect(parsed).not.toBeNull();
    expect(parsed as object).not.toHaveProperty("isAdmin");
  });

  it("cuts names that are too long", () => {
    const real = played();
    real.players[0] = { ...real.players[0]!, name: "x".repeat(500) };
    const parsed = parseSession(viaJson(real));
    expect(parsed?.players[0]?.name).toHaveLength(40);
  });

  it.each([
    ["null", null],
    ["a string", "session"],
    ["a number", 7],
    ["an array", []],
    ["an empty object", {}],
  ])("returns null for %s", (_label, value) => {
    expect(parseSession(value)).toBeNull();
  });

  const bad: [string, (s: Record<string, unknown>) => void][] = [
    ["a null Match", (s) => (s.matches = [null])],
    ["a string Match", (s) => (s.matches = ["m"])],
    ["a Match without teams", (s) => (s.matches = [{ id: "m", status: "ended", startedAt: 1 }])],
    [
      "a Match with a team of three",
      (s) => {
        (s.matches as Record<string, unknown>[])[0]!.teams = [
          ["a", "b", "c"],
          ["c", "d"],
        ];
      },
    ],
    [
      "a Match with a wrong status",
      (s) => ((s.matches as Record<string, unknown>[])[0]!.status = "pending"),
    ],
    [
      "a Match with a Score that isn't two numbers",
      (s) => ((s.matches as Record<string, unknown>[])[0]!.score = [1, "2"]),
    ],
    ["a name that is an object", (s) => (s.name = {})],
    ["a name that is missing", (s) => delete s.name],
    ["players that aren't a list", (s) => (s.players = {})],
    ["a null player", (s) => (s.players = [null])],
    [
      "a player whose name is an object",
      (s) => ((s.players as Record<string, unknown>[])[0]!.name = { x: 1 }),
    ],
    [
      "a player with a skill that doesn't exist",
      (s) => ((s.players as Record<string, unknown>[])[0]!.skill = "godlike"),
    ],
    ["a player whose id is a number", (s) => ((s.players as Record<string, unknown>[])[0]!.id = 7)],
    ["a null Court", (s) => (s.courts = [null])],
    [
      "a Court with a Lineup that isn't teams",
      (s) => (s.courts = [{ id: "c", number: 1, lineup: 5 }]),
    ],
    ["a null Queue", (s) => (s.queues = [null])],
    ["a Queue with one row", (s) => (s.queues = [{ id: "q", slots: [["a", "b"]] }])],
    [
      "a Queue slot that is a number",
      (s) =>
        (s.queues = [
          {
            id: "q",
            slots: [
              [1, 2],
              [3, 4],
            ],
          },
        ]),
    ],
    ["a start time that isn't finite", (s) => (s.startedAt = null)],
    ["streak resets that aren't numbers", (s) => (s.streakResetAt = { a: "now" })],
    ["a Club name that is a number", (s) => (s.clubName = 3)],
    ["too many Matches", (s) => (s.matches = Array.from({ length: 2001 }, () => ({})))],
    ["too many players", (s) => (s.players = Array.from({ length: 301 }, () => ({})))],
  ];
  it.each(bad)("returns null, and doesn't throw, for %s", (_label, corrupt) => {
    const data = viaJson(played()) as Record<string, unknown>;
    corrupt(data);
    expect(() => parseSession(data)).not.toThrow();
    expect(parseSession(data)).toBeNull();
  });
});

describe("parseEndedSession", () => {
  const real = () => toEndedSession(played(), T + 5000)!;

  it("accepts a real Ended session as it is", () => {
    expect(parseEndedSession(viaJson(real()))).toEqual(real());
  });

  it("reads an Ended session without a Point system, Targets or Winners (ADR-0012)", () => {
    const data = viaJson(real()) as Record<string, unknown>;
    delete data.pointSystem;
    for (const m of data.matches as Record<string, unknown>[]) {
      delete m.target;
      delete m.winner;
    }
    const parsed = parseEndedSession(data);
    expect(parsed?.pointSystem).toBe(21);
    expect(parsed?.matches[0]).toMatchObject({ target: 21, winner: 0, score: [21, 10] });
  });

  it("keeps a Winner picked without a Score in an Ended session", () => {
    const data = viaJson(real()) as { matches: Record<string, unknown>[] };
    data.matches[0]!.score = null;
    data.matches[0]!.winner = 1;
    expect(parseEndedSession(data)?.matches[0]).toMatchObject({ winner: 1, score: null });
  });

  it("fills in Court names for older Ended sessions", () => {
    const real = toEndedSession(played(), 1_000)!;
    const value = viaJson(real) as { matches: Record<string, unknown>[] };
    for (const match of value.matches) delete match.courtName;
    const parsed = parseEndedSession(value)!;
    expect(parsed.matches[0]!.courtName).toBe(`Court ${real.matches[0]!.courtNumber}`);
  });

  it("fills in the Club's name for older Ended sessions", () => {
    const old = viaJson(real()) as Record<string, unknown>;
    delete old.clubName;
    expect(parseEndedSession(old)?.clubName).toBeNull();
  });

  it("keeps the Club player id when slimming (Club player → id, Guest → null) and when reading", () => {
    const base = played();
    base.players[0] = { ...base.players[0]!, clubPlayerId: "cp-a", accountId: "ann-1234" };
    const ended = toEndedSession(base, T + 5000)!;
    expect(ended.players.map((p) => p.clubPlayerId)).toEqual(["cp-a", null, null, null]);
    expect(ended.players[0]).not.toHaveProperty("accountId");
    expect(parseEndedSession(viaJson(ended))).toEqual(ended);
  });

  it("reads players of older Ended sessions without a Club player id as null", () => {
    const old = viaJson(real()) as { players: Record<string, unknown>[] };
    for (const p of old.players) delete p.clubPlayerId;
    const parsed = parseEndedSession(old);
    expect(parsed?.players.map((p) => p.clubPlayerId)).toEqual([null, null, null, null]);
  });

  it("returns null for a Club player id that isn't an id", () => {
    const data = viaJson(real()) as { players: Record<string, unknown>[] };
    data.players[0]!.clubPlayerId = 5;
    expect(parseEndedSession(data)).toBeNull();
  });

  it("cuts names that are too long", () => {
    const data = viaJson(real()) as { players: { name: string }[] };
    data.players[0]!.name = "y".repeat(500);
    expect(parseEndedSession(data)?.players[0]?.name).toHaveLength(40);
  });

  it.each([null, "x", 1, [], {}])("returns null for %j", (value) => {
    expect(parseEndedSession(value)).toBeNull();
  });

  const bad: [string, (e: Record<string, unknown>) => void][] = [
    ["a null Match", (e) => (e.matches = [null])],
    ["a null player", (e) => (e.players = [null])],
    ["a name that is an object", (e) => (e.name = {})],
    ["players that aren't a list", (e) => (e.players = "none")],
    ["an endedAt that isn't a number", (e) => (e.endedAt = "yesterday")],
    ["an endedAt that is infinite", (e) => (e.endedAt = Infinity)],
    ["a Match without a number", (e) => delete (e.matches as Record<string, unknown>[])[0]!.number],
    [
      "a Match with teams that aren't pairs",
      (e) => ((e.matches as Record<string, unknown>[])[0]!.teams = [[], []]),
    ],
    ["too many Matches", (e) => (e.matches = Array.from({ length: 2001 }, () => ({})))],
  ];
  it.each(bad)("returns null, and doesn't throw, for %s", (_label, corrupt) => {
    const data = viaJson(real()) as Record<string, unknown>;
    corrupt(data);
    expect(() => parseEndedSession(data)).not.toThrow();
    expect(parseEndedSession(data)).toBeNull();
  });
});

describe("parseSession and applied request ids", () => {
  it("keeps them", () => {
    const real = { ...played(), appliedRequestIds: ["r1", "r2"] };
    expect(parseSession(viaJson(real))?.appliedRequestIds).toEqual(["r1", "r2"]);
  });

  it("has none when there are none", () => {
    expect(parseSession(viaJson(played()))).not.toHaveProperty("appliedRequestIds");
  });

  it("returns null when they aren't a list of ids, or there are too many", () => {
    expect(parseSession({ ...(viaJson(played()) as object), appliedRequestIds: "r1" })).toBeNull();
    expect(parseSession({ ...(viaJson(played()) as object), appliedRequestIds: [1] })).toBeNull();
    expect(
      parseSession({
        ...(viaJson(played()) as object),
        appliedRequestIds: Array.from({ length: 201 }, (_, i) => `r${i}`),
      }),
    ).toBeNull();
  });
});
