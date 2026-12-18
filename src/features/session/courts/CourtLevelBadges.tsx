import { SkillBadge } from "../../../components/SkillBadge.tsx";
import type { Court } from "../../../domain/types.ts";

/**
 * A restricted Court's Court levels, one Skill level badge each (the same badge as a player's
 * level), on their own row at the top of its header, above the Court name (everyone sees them).
 * Nothing for an unrestricted Court. After the name in the DOM, so the heading is still read first.
 */
export function CourtLevelBadges({ court, tone }: { court: Court; tone: "busy" | "idle" }) {
  if (!court.levels) return null;
  return (
    <ul aria-label="Court levels" className="order-first flex flex-wrap gap-1">
      {court.levels.map((level) => (
        // On a Busy Court's primary-coloured header, the tag sits on the card colour so it looks
        // (and contrasts) the same as beside a player. `flex` makes the item hug the tag: as a
        // block it takes the line height, and the backing shows as a strip above the tag.
        <li
          key={level}
          className={`flex ${tone === "busy" ? "rounded-[0.3125rem] bg-base-100" : ""}`}
        >
          <SkillBadge skill={level} compact />
        </li>
      ))}
    </ul>
  );
}
