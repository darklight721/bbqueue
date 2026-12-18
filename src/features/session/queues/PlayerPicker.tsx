import { type RefObject, useId, useMemo, useRef, useState } from "react";
import { SearchIcon, WarningIcon } from "../../../components/icons.tsx";
import { blurOnEnter } from "../../../components/keyboard.ts";
import { Modal } from "../../../components/Modal.tsx";
import { useSessionView } from "../context.ts";
import { SessionPlayerChip } from "../PlayerViews.tsx";
import { activePlayersByName, fixedPartnerOf, playerStatus } from "../players/playerStatus.ts";
import { STATUS_TONE_CLASS } from "../players/statusTone.ts";

/** One player offered by the picker. */
export interface PickerRow {
  playerId: string;
  /** Shown in place of the player's status; the row can't be picked. */
  disabledReason?: string | null;
  /** A warning shown under the row (it can still be picked). */
  note?: string | null;
}

/** A labelled group of rows; rows are shown sorted by name. */
export interface PickerGroup {
  label: string;
  rows: readonly PickerRow[];
}

export interface PlayerPickerProps {
  open: boolean;
  /** The sheet's title; "Pick a player" when absent. */
  heading?: string;
  /** e.g. "Team A · spot 1" */
  title: string;
  /**
   * Queue spots: every Session player but these is offered, in one list. Ignored when `groups` is
   * given.
   */
  exclude?: readonly string[];
  /** Replace: the players offered, in labelled groups (empty groups are left out). */
  groups?: readonly PickerGroup[];
  /** Shown when nobody is offered at all. */
  emptyText?: string;
  onPick: (playerId: string) => void;
  onClose: () => void;
}

/** Bottom sheet listing Session players (with status) to pick one from. */
export function PlayerPicker(props: PlayerPickerProps) {
  // Focus the sheet itself, not the filter, so the phone keyboard doesn't cover the list.
  const focusRef = useRef<HTMLDivElement>(null);
  return (
    <Modal
      open={props.open}
      title={props.heading ?? "Pick a player"}
      description={props.title}
      onClose={props.onClose}
      initialFocusRef={focusRef}
    >
      {props.open ? <PickerBody {...props} focusRef={focusRef} /> : null}
    </Modal>
  );
}

function PickerBody({
  exclude = [],
  groups,
  emptyText = "Everyone is already in this queue.",
  onPick,
  onClose,
  focusRef,
}: PlayerPickerProps & { focusRef: RefObject<HTMLDivElement | null> }) {
  const { session, playerById } = useSessionView();
  const [filter, setFilter] = useState("");
  const filterId = useId();

  const sections = useMemo(() => {
    if (!groups) {
      const rows = activePlayersByName(session.players)
        .filter((player) => !exclude.includes(player.id))
        .map((player) => ({ player, row: { playerId: player.id } }));
      return [{ label: null, rows }];
    }
    return groups.map((group) => {
      const byId = new Map(group.rows.map((row) => [row.playerId, row]));
      const players = activePlayersByName(
        group.rows.flatMap((row) => playerById.get(row.playerId) ?? []),
      );
      return {
        label: group.label,
        rows: players.map((player) => ({ player, row: byId.get(player.id)! })),
      };
    });
  }, [session.players, playerById, exclude, groups]);

  const needle = filter.trim().toLocaleLowerCase();
  const shownSections = sections
    .map((section) => ({
      ...section,
      rows: needle
        ? section.rows.filter(({ player }) => player.name.toLocaleLowerCase().includes(needle))
        : section.rows,
    }))
    .filter((section) => section.rows.length > 0);
  const total = sections.reduce((sum, section) => sum + section.rows.length, 0);

  return (
    <div ref={focusRef} tabIndex={-1} className="flex flex-col gap-3 outline-none">
      <label htmlFor={filterId} className="input w-full">
        <SearchIcon className="size-5 opacity-60" />
        <span className="sr-only">Filter players</span>
        <input
          id={filterId}
          type="search"
          className="grow text-base"
          placeholder="Filter by name"
          autoComplete="off"
          enterKeyHint="search"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          onKeyDown={blurOnEnter}
        />
      </label>

      {shownSections.length === 0 ? (
        <p className="py-6 text-center text-base-content/65">
          {total === 0 ? emptyText : "No players match."}
        </p>
      ) : (
        <div className="-mx-2 flex max-h-[55dvh] flex-col gap-3 overflow-y-auto overscroll-contain">
          {shownSections.map((section, index) => (
            <PickerSection
              key={section.label ?? "players"}
              label={section.label}
              rows={section.rows}
              idPrefix={filterId}
              headingId={`${filterId}-group-${index}`}
              onPick={onPick}
            />
          ))}
        </div>
      )}

      <button type="button" className="btn mb-2 border-base-300 btn-outline" onClick={onClose}>
        Cancel
      </button>
    </div>
  );
}

function PickerSection({
  label,
  rows,
  idPrefix,
  headingId,
  onPick,
}: {
  label: string | null;
  rows: readonly { player: { id: string; name: string }; row: PickerRow }[];
  idPrefix: string;
  /** For the group heading; ids can't hold the label's spaces. */
  headingId: string;
  onPick: (playerId: string) => void;
}) {
  const { stats, playerById } = useSessionView();
  return (
    <section aria-labelledby={label ? headingId : undefined} className="flex flex-col">
      {label ? (
        <h3
          id={headingId}
          className="px-2 pb-1 text-xs font-bold tracking-[0.14em] text-base-content/55 uppercase"
        >
          {label}
        </h3>
      ) : null}
      <ul aria-label={label ?? "Players"}>
        {rows.map(({ player: { id }, row }) => {
          const player = playerById.get(id)!;
          const status = playerStatus(player, stats.get(id), fixedPartnerOf(player, playerById));
          const statusId = `${idPrefix}-${id}`;
          const noteId = `${idPrefix}-${id}-note`;
          const disabled = Boolean(row.disabledReason);
          return (
            <li key={id}>
              <button
                type="button"
                aria-label={player.name}
                aria-describedby={row.note ? `${statusId} ${noteId}` : statusId}
                disabled={disabled}
                className="flex min-h-14 w-full flex-wrap items-center gap-x-2 gap-y-1 rounded-field px-2 py-2 text-left hover:bg-base-200 active:bg-base-300 disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-transparent"
                onClick={() => onPick(id)}
              >
                <span className="min-w-40 flex-1">
                  <SessionPlayerChip playerId={id} layout="inline" />
                </span>
                {disabled ? (
                  <span
                    id={statusId}
                    className="max-w-full rounded-2xl border-[1.5px] border-base-content/25 px-2 py-px text-xs font-semibold wrap-anywhere text-base-content/70"
                  >
                    {row.disabledReason}
                  </span>
                ) : (
                  <span
                    id={statusId}
                    className={`max-w-full rounded-2xl border-[1.5px] px-2 py-px text-xs font-semibold wrap-anywhere ${STATUS_TONE_CLASS[status.tone]}`}
                  >
                    {status.label}
                  </span>
                )}
                {row.note ? (
                  <span
                    id={noteId}
                    className="inline-flex items-center gap-1 rounded-full border-[1.5px] border-warning bg-warning/15 px-2 py-0.5 text-xs font-semibold"
                  >
                    <WarningIcon className="size-3.5 shrink-0" />
                    {row.note}
                  </span>
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
