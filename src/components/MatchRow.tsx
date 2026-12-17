import type { ReactNode } from "react";
import type { Side, SkillLevel, Team } from "../domain/types.ts";
import { SkillBadge } from "./SkillBadge.tsx";

/** The bits of a player a match row needs. */
export interface MatchRowPlayer {
  name: string;
  skill: SkillLevel;
}

export interface MatchRowData {
  number: number | null;
  courtName: string;
  teams: [Team, Team];
  winner: Side | null;
  score: [number, number] | null;
}

/**
 * Bordered list that holds `MatchRow`s (two columns on tablets).
 * Used by the live History and by an Ended session's details.
 */
export function MatchList({
  id,
  label,
  children,
}: {
  id?: string;
  label: string;
  children: ReactNode;
}) {
  return (
    <ol
      id={id}
      aria-label={label}
      className="overflow-hidden rounded-box border-[1.5px] border-base-300 bg-base-100 md:grid md:grid-cols-2"
    >
      {children}
    </ol>
  );
}

/**
 * One Ended match: "Match #n · <Court name>", both Teams with Skill, and how long it took. Each
 * Team shows its points; with a Winner but no Score the Winner shows "Won" and the other "--";
 * with neither, both show "--".
 */
export function MatchRow({
  match,
  duration,
  playerById,
}: {
  match: MatchRowData;
  /** Already formatted, e.g. "12:34". */
  duration: string;
  playerById: ReadonlyMap<string, MatchRowPlayer>;
}) {
  const score = match.score;
  const winner = match.winner;

  return (
    <li className="flex flex-col gap-1 border-b border-base-300 px-4 py-3 last:border-b-0 md:odd:border-r">
      <div className="flex items-baseline gap-2 text-sm">
        <span className="font-display text-lg leading-none font-bold uppercase">
          Match #{match.number} · {match.courtName}
        </span>
        <span className="ml-auto text-base-content/60 tabular-nums">
          <span className="sr-only">Duration </span>
          {duration}
        </span>
      </div>
      <TeamLine
        team={match.teams[0]}
        score={score?.[0] ?? null}
        outcome={outcome(winner, 0)}
        playerById={playerById}
      />
      <TeamLine
        team={match.teams[1]}
        score={score?.[1] ?? null}
        outcome={outcome(winner, 1)}
        playerById={playerById}
      />
      {winner === null ? <p className="sr-only">No winner</p> : null}
    </li>
  );
}

type Outcome = "won" | "lost" | "none";

function outcome(winner: Side | null, team: Side): Outcome {
  if (winner === null) return "none";
  return winner === team ? "won" : "lost";
}

function TeamLine({
  team,
  score,
  outcome,
  playerById,
}: {
  team: Team;
  score: number | null;
  outcome: Outcome;
  playerById: ReadonlyMap<string, MatchRowPlayer>;
}) {
  return (
    <div className={`flex items-center gap-2 ${outcome === "lost" ? "text-base-content/65" : ""}`}>
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-0.5">
        {team.map((id, index) => {
          const player = playerById.get(id);
          return (
            <span key={id} className="inline-flex min-w-0 items-center gap-1">
              {index > 0 ? (
                <span aria-hidden="true" className="text-base-content/50">
                  &amp;
                </span>
              ) : null}
              {index > 0 ? <span className="sr-only">and</span> : null}
              <span className={`truncate ${outcome === "won" ? "font-bold" : "font-medium"}`}>
                {player?.name ?? "Unknown"}
              </span>
              {player ? <SkillBadge skill={player.skill} compact size="sm" /> : null}
            </span>
          );
        })}
      </span>
      {score !== null ? (
        <span
          className={`min-w-10 text-right font-display text-2xl leading-none tabular-nums ${
            outcome === "won" ? "font-bold text-primary" : "font-semibold"
          }`}
        >
          {outcome === "won" ? <span className="sr-only">Won, </span> : null}
          <span>{score}</span>
        </span>
      ) : outcome === "won" ? (
        <span className="min-w-10 text-right font-display text-2xl leading-none font-bold tracking-wider text-primary uppercase">
          Won
        </span>
      ) : (
        <span
          aria-hidden="true"
          className="min-w-10 text-right font-display text-2xl leading-none font-semibold tracking-[0.15em] text-base-content/40 tabular-nums"
        >
          --
        </span>
      )}
    </div>
  );
}
