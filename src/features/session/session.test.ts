import { describe, expect, it } from "vite-plus/test";
import { formatDuration } from "./clock.ts";
import { checkOutcome, checkScore, winnerFromFields } from "./courts/score.ts";
import { messageForReason } from "./reasons.ts";

describe("formatDuration", () => {
  it("formats mm:ss and h:mm:ss", () => {
    expect(formatDuration(0)).toBe("00:00");
    expect(formatDuration(-5_000)).toBe("00:00");
    expect(formatDuration(65_900)).toBe("01:05");
    expect(formatDuration(3_725_000)).toBe("1:02:05");
  });
});

describe("checkScore", () => {
  it("accepts any two different whole numbers", () => {
    expect(checkScore(["21", " 17 "])).toEqual({ problem: null, score: [21, 17] });
    expect(checkScore(["9", "11"])).toEqual({ problem: null, score: [9, 11] });
  });

  it("reports each problem", () => {
    expect(checkScore(["", "3"]).problem).toBe("missing");
    expect(checkScore(["abc", "3"]).problem).toBe("not-integer");
    expect(checkScore(["21.5", "3"]).problem).toBe("not-integer");
    expect(checkScore(["-1", "21"]).problem).toBe("negative");
    expect(checkScore(["21", "21"]).problem).toBe("tied");
  });
});

describe("checkOutcome", () => {
  it("saves a picked Winner when both score fields are empty", () => {
    expect(checkOutcome([" ", ""], 1)).toEqual({ problem: null, outcome: { winner: 1 } });
  });

  it("needs a Winner when there is no Score", () => {
    expect(checkOutcome(["", ""], null).problem).toBe("no-winner");
  });

  it("saves a Score, whose Winner is the picked Team", () => {
    expect(checkOutcome(["11", "4"], 0)).toEqual({ problem: null, outcome: [11, 4] });
    expect(checkOutcome(["11", "4"], null)).toEqual({ problem: null, outcome: [11, 4] });
  });

  it("refuses a Score that disagrees with the picked Team, or is incomplete", () => {
    expect(checkOutcome(["11", "4"], 1).problem).toBe("disagrees");
    expect(checkOutcome(["11", ""], 0).problem).toBe("missing");
    expect(checkOutcome(["4", "4"], 0).problem).toBe("tied");
  });
});

describe("winnerFromFields", () => {
  it("names the Team with more points once the Score is valid", () => {
    expect(winnerFromFields(["3", "11"])).toBe(1);
    expect(winnerFromFields(["3", ""])).toBeNull();
    expect(winnerFromFields(["5", "5"])).toBeNull();
  });
});

describe("messageForReason", () => {
  it("maps known reasons and falls back for unknown ones", () => {
    expect(messageForReason("court-busy")).toBe(
      "That court is in use. End or remove the match first.",
    );
    expect(messageForReason("something-new")).toBe("That didn't work. Please try again.");
  });
});
