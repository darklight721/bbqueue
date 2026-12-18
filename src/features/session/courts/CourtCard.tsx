import { useCallback, useId, useState } from "react";
import { ConfirmDialog } from "../../../components/ConfirmDialog.tsx";
import { PlayIcon, RefreshIcon, TrashIcon } from "../../../components/icons.tsx";
import { canReplace, rehashBlock } from "../../../domain/engine/index.ts";
import type { Court, Match } from "../../../domain/types.ts";
import { useSessionActions, useSessionView } from "../context.ts";
import { TeamsView } from "../PlayerViews.tsx";
import { teamNames } from "../teams.ts";
import { CourtEdit } from "./CourtEdit.tsx";
import { CourtLevelBadges } from "./CourtLevelBadges.tsx";
import { waitingText } from "./courtLevelsText.ts";
import { MatchTimer } from "./MatchTimer.tsx";
import { RehashBlockedSheet, type RehashBlock } from "./RehashBlockedSheet.tsx";
import { RehashChoiceSheet } from "./RehashChoiceSheet.tsx";
import { ReplaceSheet } from "./ReplaceSheet.tsx";
import { EndMatchDialog } from "./EndMatchDialog.tsx";

/** One Court: Busy (solid header, live timer, End match) or Idle (Lineup, Start match). */
export function CourtCard({ court }: { court: Court }) {
  const { session } = useSessionView();
  const match = court.activeMatchId
    ? (session.matches.find((candidate) => candidate.id === court.activeMatchId) ?? null)
    : null;
  return match ? <BusyCourt court={court} match={match} /> : <IdleCourt court={court} />;
}

function BusyCourt({ court, match }: { court: Court; match: Match }) {
  const { playerById, readOnly } = useSessionView();
  const actions = useSessionActions();
  const headingId = useId();
  const [scoring, setScoring] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);

  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-col overflow-hidden rounded-box border-2 border-primary bg-base-100 shadow-md"
    >
      {/* One row on a phone for a two-digit Court name ("Court 12" on an iPhone 12); wraps the timer
          onto its own line when a long timer or the "to N" tag doesn't fit. */}
      <header className="flex flex-col gap-1 bg-primary px-4 py-3 text-primary-content">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {/* -mr-2 (host only): the pencil's 44px tap target is mostly empty space; let the gap sit inside it. */}
          <div className={`flex min-w-0 items-center gap-1 ${readOnly ? "" : "-mr-2"}`}>
            <h3 id={headingId} className="min-w-0 font-display text-3xl break-words uppercase">
              {court.name}
            </h3>
            {readOnly ? null : <CourtEdit court={court} />}
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-black/20 px-2.5 py-0.5 text-xs font-bold tracking-wider uppercase">
            <span className="size-2 animate-pulse rounded-full bg-volt" aria-hidden="true" />
            Playing
          </span>
          <MatchTimer
            startedAt={match.startedAt}
            className="ml-auto font-display text-3xl font-bold"
          />
        </div>
        <CourtLevelBadges court={court} tone="busy" />
      </header>

      <div className="flex-1 p-4">
        <TeamsView teams={match.teams} />
      </div>

      {readOnly ? null : (
        <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-2 px-4 pb-4">
          <button
            type="button"
            className="btn btn-lg btn-outline border-base-300"
            onClick={() => setConfirmRemove(true)}
          >
            Remove match
          </button>
          <button
            type="button"
            className="btn btn-lg btn-secondary"
            onClick={() => setScoring(true)}
          >
            End match
          </button>
        </div>
      )}

      <EndMatchDialog
        open={scoring}
        courtName={court.name}
        teamLabels={[teamNames(match.teams[0], playerById), teamNames(match.teams[1], playerById)]}
        onSave={(outcome) => {
          if (actions.endMatch(match.id, outcome)) setScoring(false);
        }}
        onEndWithoutWinner={() => {
          if (actions.endMatch(match.id, null)) setScoring(false);
        }}
        onCancel={() => setScoring(false)}
      />
      <ConfirmDialog
        open={confirmRemove}
        title="Remove this match?"
        message="It won't count."
        confirmLabel="Remove match"
        tone="danger"
        onConfirm={() => {
          setConfirmRemove(false);
          actions.removeMatch(match.id);
        }}
        onCancel={() => setConfirmRemove(false)}
      />
    </section>
  );
}

function IdleCourt({ court }: { court: Court }) {
  const { session, readOnly } = useSessionView();
  const actions = useSessionActions();
  const headingId = useId();
  const lineup = court.lineup;
  const lineupKey = lineup ? lineup.teams.flat().join("|") : "none";
  /** Set while the "No one else can come in" sheet is open. */
  const [blocked, setBlocked] = useState<RehashBlock | null>(null);
  /** Set while the "Rehash Court N" choice sheet is open. */
  const [choosing, setChoosing] = useState(false);
  /** The Lineup player whose spot the Replace sheet is open for. */
  const [replacing, setReplacing] = useState<string | null>(null);
  const closeReplace = useCallback(() => setReplacing(null), []);

  // The other Idle Courts holding a Lineup: Rehash all is offered only when there is one (an Idle
  // Court waiting for players adds nothing to it).
  const otherLineups = session.courts
    .filter((other) => other.id !== court.id && other.activeMatchId === null && other.lineup)
    .sort((a, b) => a.number - b.number)
    .map((other) => other.name);
  const rehashAllOffered = otherLineups.length > 0;

  const rehash = () => {
    const block = rehashBlock(session, court.id, { now: Date.now(), rng: Math.random });
    if (block) setBlocked(block);
    else if (rehashAllOffered) setChoosing(true);
    else actions.rehashCourt(court.id);
  };
  /** Runs one of the sheets' choices; the sheet closes either way (a refusal shows the toast). */
  const choose = (action: () => boolean) => () => {
    setBlocked(null);
    setChoosing(false);
    action();
  };

  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-col overflow-hidden rounded-box border-2 border-base-300 bg-base-100"
    >
      <header className="flex flex-col gap-1 bg-base-200 px-4 py-3">
        <div className="flex items-center gap-2">
          <div className={`flex min-w-0 items-center gap-1 ${readOnly ? "" : "-mr-2"}`}>
            <h3 id={headingId} className="min-w-0 font-display text-3xl break-words uppercase">
              {court.name}
            </h3>
            {readOnly ? null : <CourtEdit court={court} />}
          </div>
          <span className="rounded-full border-[1.5px] border-base-content/25 px-2.5 py-0.5 text-xs font-bold tracking-wider text-base-content/70 uppercase">
            Idle
          </span>
          {readOnly ? null : (
            <button
              type="button"
              className="btn -my-2 -mr-2 ml-auto btn-square size-11 btn-ghost text-base-content/60 hover:text-error"
              aria-label={`Remove ${court.name}`}
              title="Remove court"
              onClick={() => actions.removeCourt(court.id)}
            >
              <TrashIcon className="size-6" />
            </button>
          )}
        </div>
        <CourtLevelBadges court={court} tone="idle" />
      </header>

      <div className="flex-1 p-4">
        {lineup ? (
          <div key={lineupKey} className="animate-rise flex flex-col gap-2">
            <span className="text-xs font-bold tracking-[0.14em] text-primary uppercase">
              Lineup
            </span>
            <TeamsView
              teams={lineup.teams}
              replace={
                readOnly
                  ? undefined
                  : {
                      canReplace: (playerId) => canReplace(session, court.id, playerId),
                      onReplace: setReplacing,
                    }
              }
            />
          </div>
        ) : (
          <div className="flex h-full min-h-28 flex-col items-center justify-center rounded-field border-[1.5px] border-dashed border-base-300 px-4 text-center">
            <p className="font-display text-xl text-base-content/70 uppercase">
              {waitingText(court.levels)}
            </p>
          </div>
        )}
      </div>

      {readOnly ? null : (
        <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-2 px-4 pb-4">
          <button
            type="button"
            className="btn btn-lg btn-outline border-base-300"
            disabled={!lineup}
            onClick={rehash}
          >
            <RefreshIcon className="size-5" />
            Rehash
          </button>
          <button
            type="button"
            className="btn btn-lg btn-primary"
            disabled={!lineup}
            onClick={() => actions.startMatch(court.id)}
          >
            <PlayIcon className="size-5" />
            Start match
          </button>
        </div>
      )}

      {readOnly || blocked === null ? null : (
        <RehashBlockedSheet
          open
          block={blocked}
          rehashAll={rehashAllOffered ? otherLineups : null}
          onNewTeams={choose(() => actions.rehashCourt(court.id))}
          onRehashAll={choose(() => actions.rehashAll())}
          onSwapAnyway={choose(() => actions.swapIntoLineup(court.id))}
          onCancel={() => setBlocked(null)}
        />
      )}
      {readOnly ? null : <ReplaceSheet court={court} playerId={replacing} onClose={closeReplace} />}
      {readOnly || !choosing ? null : (
        <RehashChoiceSheet
          open
          courtName={court.name}
          otherLineups={otherLineups}
          onJustThisCourt={choose(() => actions.rehashCourt(court.id))}
          onRehashAll={choose(() => actions.rehashAll())}
          onCancel={() => setChoosing(false)}
        />
      )}
    </section>
  );
}
