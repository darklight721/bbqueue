import { describe, expect, it } from "vite-plus/test";
import { levelsHint } from "./courtLevelsText.ts";

describe("levelsHint", () => {
  it("says any level can be picked with none or every level selected", () => {
    expect(levelsHint([], 0)).toBe("Any level can be picked for this court.");
    expect(levelsHint(["beginner", "intermediate", "advanced"], 10)).toBe(
      "Any level can be picked for this court.",
    );
  });

  it("warns when fewer than 4 Session players fit", () => {
    expect(levelsHint(["beginner"], 0)).toBe("No players fit this court.");
    expect(levelsHint(["advanced"], 1)).toBe("Only 1 player fits this court.");
    expect(levelsHint(["advanced"], 3)).toBe("Only 3 players fit this court.");
  });

  it("says only those levels are picked once 4 or more fit", () => {
    expect(levelsHint(["intermediate", "advanced"], 4)).toBe(
      "Only players of these levels are picked for this court.",
    );
  });
});
