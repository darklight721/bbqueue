import { describe, expect, it } from "vite-plus/test";
import { resolveOutcome, scoreWinner, validateScore } from "./scoring.ts";

describe("validateScore", () => {
  it("accepts any two different whole numbers, with no points total", () => {
    expect(validateScore([21, 0])).toBeNull();
    expect(validateScore([15, 22])).toBeNull();
    expect(validateScore([31, 29])).toBeNull();
    expect(validateScore([11, 9])).toBeNull();
    expect(validateScore([1, 0])).toBeNull();
  });

  it("rejects non-integers, negatives and ties", () => {
    expect(validateScore([21.5, 3])).toBe("not-integer");
    expect(validateScore([Number.NaN, 3])).toBe("not-integer");
    expect(validateScore([-1, 21])).toBe("negative");
    expect(validateScore([21, 21])).toBe("tied");
    expect(validateScore([0, 0])).toBe("tied");
  });
});

describe("scoreWinner", () => {
  it("is the Team with more points, or null when level", () => {
    expect(scoreWinner([11, 9])).toBe(0);
    expect(scoreWinner([9, 11])).toBe(1);
    expect(scoreWinner([5, 5])).toBeNull();
  });
});

describe("resolveOutcome", () => {
  it("records a Score with its Winner", () => {
    expect(resolveOutcome([7, 11])).toEqual({ winner: 1, score: [7, 11] });
  });

  it("records a picked Winner without a Score", () => {
    expect(resolveOutcome({ winner: 0 })).toEqual({ winner: 0, score: null });
  });

  it("records neither when ended without one", () => {
    expect(resolveOutcome(null)).toEqual({ winner: null, score: null });
  });

  it("refuses a bad Score or Winner", () => {
    expect(resolveOutcome([5, 5])).toBeNull();
    expect(resolveOutcome([-1, 3])).toBeNull();
    expect(resolveOutcome({ winner: 2 as never })).toBeNull();
  });
});
