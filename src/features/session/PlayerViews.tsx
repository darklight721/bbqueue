import type { ReactNode } from "react";
import { PencilIcon } from "../../components/icons.tsx";
import { PlayerChip } from "../../components/PlayerChip.tsx";
import type { Team } from "../../domain/types.ts";
import { useSessionView } from "./context.ts";

/** A Session player by id, shown with PlayerChip (stats from the shared per-render map). */
export function SessionPlayerChip({
  playerId,
  layout,
  align,
  nameAdornment,
}: {
  playerId: string;
  layout?: "stacked" | "inline";
  align?: "start" | "end";
  nameAdornment?: ReactNode;
}) {
  const { playerById, stats } = useSessionView();
  const player = playerById.get(playerId);
  if (!player) return <span className="text-base-content/60">Unknown player</span>;
  return (
    <PlayerChip
      name={player.name}
      skill={player.skill}
      matchesPlayed={stats.get(playerId)?.matchesPlayed ?? 0}
      layout={layout}
      align={align}
      nameAdornment={nameAdornment}
    />
  );
}

/** Replace buttons on a Lineup's players (the Session host only). */
export interface ReplaceControls {
  /** False for a player Replace can't take out (one with a Fixed partner). */
  canReplace: (playerId: string) => boolean;
  onReplace: (playerId: string) => void;
}

/** Team A vs Team B, split by a "net" down the middle. */
export function TeamsView({ teams, replace }: { teams: [Team, Team]; replace?: ReplaceControls }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-stretch gap-3">
      <TeamColumn label="Team A" team={teams[0]} replace={replace} />
      <div aria-hidden="true" className="flex flex-col items-center">
        <span className="w-0 flex-1 border-l-2 border-dashed border-base-content/20" />
        <span className="py-1 font-display text-sm font-bold tracking-widest text-base-content/50">
          VS
        </span>
        <span className="w-0 flex-1 border-l-2 border-dashed border-base-content/20" />
      </div>
      <TeamColumn label="Team B" team={teams[1]} align="end" replace={replace} />
    </div>
  );
}

function TeamColumn({
  label,
  team,
  align = "start",
  replace,
}: {
  label: string;
  team: Team;
  align?: "start" | "end";
  replace?: ReplaceControls;
}) {
  return (
    <div className={`flex min-w-0 flex-col gap-2 ${align === "end" ? "items-end text-right" : ""}`}>
      <span className="text-xs font-bold tracking-[0.14em] text-base-content/55 uppercase">
        {label}
      </span>
      <ul aria-label={label} className="flex w-full flex-col gap-2.5">
        {team.map((id) => (
          <li key={id} className="min-w-0">
            {replace?.canReplace(id) ? (
              <ReplaceButton playerId={id} align={align} onReplace={replace.onReplace} />
            ) : (
              <SessionPlayerChip playerId={id} align={align} />
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A Lineup player as a button that opens Replace: the chip with a small pencil after the name. */
function ReplaceButton({
  playerId,
  align,
  onReplace,
}: {
  playerId: string;
  align: "start" | "end";
  onReplace: (playerId: string) => void;
}) {
  const { playerById } = useSessionView();
  const name = playerById.get(playerId)?.name ?? "player";
  return (
    <button
      type="button"
      aria-label={`Replace ${name}`}
      className={`-m-1.5 flex w-[calc(100%+0.75rem)] min-w-0 rounded-field p-1.5 hover:bg-base-200 active:bg-base-300 ${align === "end" ? "justify-end text-right" : "text-left"}`}
      onClick={() => onReplace(playerId)}
    >
      <SessionPlayerChip
        playerId={playerId}
        align={align}
        nameAdornment={<PencilIcon className="size-4 shrink-0 text-base-content/50" />}
      />
    </button>
  );
}
