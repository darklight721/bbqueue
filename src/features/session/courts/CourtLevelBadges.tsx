import { SKILL_LABEL, type Court } from "../../../domain/types.ts";

/**
 * A restricted Court's Court levels, one small badge each, in its header (everyone sees them).
 * Nothing for an unrestricted Court.
 */
export function CourtLevelBadges({ court, tone }: { court: Court; tone: "busy" | "idle" }) {
  if (!court.levels) return null;
  return (
    <ul aria-label="Court levels" className="flex flex-wrap gap-1">
      {court.levels.map((level) => (
        <li
          key={level}
          className={`rounded-full px-2 py-0.5 text-xs font-bold tracking-wider uppercase ${
            tone === "busy"
              ? "bg-black/20 text-primary-content"
              : "bg-secondary/15 text-base-content/80"
          }`}
        >
          {SKILL_LABEL[level]}
        </li>
      ))}
    </ul>
  );
}
