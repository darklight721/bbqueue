import { useEffect, useMemo } from "react";
import {
  createRng,
  replaceLineupPlayer,
  replaceOptions,
  type ReplaceBlock,
  type ReplaceOption,
} from "../../../domain/engine/index.ts";
import type { Court } from "../../../domain/types.ts";
import { useSessionActions, useSessionView } from "../context.ts";
import { fixedPartnerOf } from "../players/playerStatus.ts";
import { PlayerPicker, type PickerGroup, type PickerRow } from "../queues/PlayerPicker.tsx";

const TEAM_LABEL = ["Team A", "Team B"] as const;

/**
 * The Replace sheet (GLOSSARY): who can take `playerId`'s spot in the Court's Lineup, grouped by
 * where they are now, with players a hard rule keeps out shown disabled. For the Session host.
 */
export function ReplaceSheet({
  court,
  playerId,
  onClose,
}: {
  court: Court;
  /** The Lineup player being replaced; null while the sheet is closed. */
  playerId: string | null;
  onClose: () => void;
}) {
  const { session, playerById, asOf } = useSessionView();
  const actions = useSessionActions();

  const options = useMemo(
    () =>
      playerId === null
        ? null
        : // A fixed draw keeps render pure. Whether a Court is left without a Lineup comes from counts,
          // so it matches the real Replace, short of a rare tie in the refill of other empty Courts.
          replaceOptions(session, court.id, playerId, { now: asOf, rng: createRng(1) }),
    [session, court.id, playerId, asOf],
  );

  // The player left the Lineup (or got a Fixed partner) while the sheet was open: close it.
  const gone = playerId !== null && options === null;
  useEffect(() => {
    if (gone) onClose();
  }, [gone, onClose]);

  const outName = playerId === null ? "" : (playerById.get(playerId)?.name ?? "player");
  const team: 0 | 1 = playerId !== null && court.lineup?.teams[1].includes(playerId) ? 1 : 0;
  const otherTeam: 0 | 1 = team === 0 ? 1 : 0;

  const blockText = (option: ReplaceOption): string | null => {
    const block: ReplaceBlock | null = option.blocked;
    if (block === "doesnt-fit") return "Doesn't fit this court";
    if (block === "fixed-partner") {
      const player = playerById.get(option.playerId);
      const partner = player ? fixedPartnerOf(player, playerById) : null;
      return partner ? `Fixed partner of ${partner.name}` : "Has a Fixed partner";
    }
    return null;
  };
  const rowOf = (option: ReplaceOption): PickerRow => {
    const from = session.courts.find((other) => other.id === option.fromCourtId);
    return {
      playerId: option.playerId,
      disabledReason: blockText(option),
      note: option.leavesCourtEmpty && from ? `${from.name} will be left without a lineup` : null,
    };
  };
  const group = (label: string, kind: ReplaceOption["group"]): PickerGroup => ({
    label,
    rows: (options ?? []).filter((option) => option.group === kind).map(rowOf),
  });
  const groups: PickerGroup[] = [
    group("Free players", "free"),
    group("On another court's lineup", "other-lineup"),
    group(TEAM_LABEL[otherTeam], "opponent"),
  ];

  return (
    <PlayerPicker
      open={playerId !== null && !gone}
      heading={`Replace ${outName}`}
      title={`${court.name} · ${TEAM_LABEL[team]}`}
      groups={groups}
      emptyText="Nobody else can play right now."
      onPick={(inId) => {
        if (playerId === null) return;
        const inName = playerById.get(inId)?.name ?? "player";
        if (actions.run((s, ctx) => replaceLineupPlayer(s, court.id, playerId, inId, ctx))) {
          actions.notify(`${inName} is in for ${outName}`);
        }
        onClose();
      }}
      onClose={onClose}
    />
  );
}
