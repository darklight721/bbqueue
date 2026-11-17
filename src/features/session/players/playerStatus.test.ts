import { describe, expect, it } from "vite-plus/test";
import type { PlayerStats } from "../../../domain/engine/index.ts";
import type { SessionPlayer } from "../../../domain/types.ts";
import { moveBlockedReason } from "../queues/queueText.ts";
import { levelsText, waitingText } from "../courts/courtLevelsText.ts";
import { fixedPartnerOf, playerStatus } from "./playerStatus.ts";

const person = (id: string, extra: Partial<SessionPlayer> = {}): SessionPlayer => ({
  id,
  name: id,
  skill: "intermediate",
  clubPlayerId: null,
  sittingOut: false,
  removed: false,
  joinedAt: 0,
  ...extra,
});

const stats = (status: PlayerStats["status"]): PlayerStats => ({
  streak: 0,
  recent: 0,
  total: 0,
  matchesPlayed: 0,
  wait: 0,
  status,
  courtNumber: null,
  courtName: null,
});

describe("Fixed partners in the player status", () => {
  const ana = person("Ana", { fixedPartnerId: "Ben", sittingOut: true });
  const ben = person("Ben", { fixedPartnerId: "Ana" });
  const byId = new Map([ana, ben].map((p) => [p.id, p]));

  it("reads Waiting for <name> while their Fixed partner is Sitting out", () => {
    expect(playerStatus(ben, stats("free"), fixedPartnerOf(ben, byId)).label).toBe(
      "Waiting for Ana",
    );
  });

  it("is Free again once the Fixed partner is back in", () => {
    const back = { ...ana, sittingOut: false };
    expect(playerStatus(ben, stats("free"), back).label).toBe("Free");
  });

  it("only counts a link that points back", () => {
    const oneWay = new Map([
      ["Ana", person("Ana")],
      ["Ben", ben],
    ]);
    expect(fixedPartnerOf(ben, oneWay)).toBeNull();
  });
});

describe("Court levels in words", () => {
  it("joins levels with or", () => {
    expect(levelsText(["intermediate", "advanced"])).toBe("Intermediate or Advanced");
    expect(waitingText(["advanced"])).toBe("Waiting for Advanced players");
    expect(waitingText(undefined)).toBe("Waiting for players");
  });

  it("says who doesn't fit a Court a Queue can't move to", () => {
    expect(
      moveBlockedReason({
        ok: false,
        reason: "player-level",
        playerId: "a",
        playerName: "Ana",
        levels: ["advanced"],
      }),
    ).toBe("Ana isn't Advanced");
  });
});
