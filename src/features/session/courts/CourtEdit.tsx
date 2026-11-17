import { useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { PencilIcon } from "../../../components/icons.tsx";
import { NAME_ERROR_MESSAGE } from "../../../components/nameErrors.ts";
import { NameSheet } from "../../../components/NameSheet.tsx";
import {
  levelsToSave,
  MIN_PLAYERS_PER_LEVEL,
  normalizeLevels,
  offeredLevels,
  renameCourt,
  setCourtLevels,
  type Result,
} from "../../../domain/engine/index.ts";
import { SKILL_LABEL, type Court, type SkillLevel } from "../../../domain/types.ts";
import {
  MAX_COURT_NAME_LENGTH,
  normalizeCourtName,
  validateCourtName,
  type NameError,
} from "../../../domain/validation.ts";
import { useSessionActions, useSessionView } from "../context.ts";

function courtNameMessage(error: NameError): string {
  if (error === "duplicate") return "Another court has this name";
  if (error === "too-long") return `Name is too long (at most ${MAX_COURT_NAME_LENGTH} characters)`;
  return NAME_ERROR_MESSAGE[error];
}

/**
 * The pencil beside a Court's name and the "Edit court" sheet it opens: the Court name and its
 * Court levels (ADR-0011). For the Session host only.
 */
export function CourtEdit({ court }: { court: Court }) {
  const { session } = useSessionView();
  const actions = useSessionActions();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(court.name);
  const [attempted, setAttempted] = useState(false);
  const offered = offeredLevels(session, court);
  const [selected, setSelected] = useState<SkillLevel[]>(court.levels ?? offered);
  const [levelsAttempted, setLevelsAttempted] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const editRef = useRef<HTMLButtonElement>(null);

  const otherNames = session.courts
    .filter((other) => other.id !== court.id)
    .map((other) => other.name);
  const nameError = validateCourtName(draft, otherNames);
  const shownError = attempted && nameError ? courtNameMessage(nameError) : null;
  // No chips at all (no Skill level has 4 players): the Court stays as it is.
  const choosing = offered.length > 0;
  const levels = choosing ? levelsToSave(selected, offered) : null;

  function startEditing() {
    // Synchronously, so the sheet focuses inside the tap.
    flushSync(() => {
      setDraft(court.name);
      setAttempted(false);
      setSelected(court.levels ?? offeredLevels(session, court));
      setLevelsAttempted(false);
      setEditing(true);
    });
  }

  function stopEditing() {
    // Synchronously, so the sheet is gone before focus goes back to the pencil.
    flushSync(() => setEditing(false));
    editRef.current?.focus();
  }

  function save() {
    if (nameError) {
      setAttempted(true);
      inputRef.current?.focus();
      return;
    }
    if (choosing && levels === null) {
      setLevelsAttempted(true);
      return;
    }
    const nameChanged = normalizeCourtName(draft) !== court.name;
    const levelsChanged =
      levels !== null &&
      (normalizeLevels(levels)?.join() ?? "all") !== (court.levels?.join() ?? "all");
    if (!nameChanged && !levelsChanged) {
      stopEditing();
      return;
    }
    const saved = actions.run((s, ctx): Result<string> => {
      const renamed = nameChanged
        ? renameCourt(s, court.id, draft)
        : { ok: true as const, session: s };
      if (!renamed.ok || !levelsChanged) return renamed;
      return setCourtLevels(renamed.session, court.id, levels, ctx);
    });
    if (saved) {
      stopEditing();
      actions.notify(levelsChanged ? "Court updated" : "Court renamed");
    }
  }

  return (
    <>
      <button
        ref={editRef}
        type="button"
        // Not a `btn`: its hover and focus colours are for the page, and a Busy Court's header is the
        // primary colour in either theme. This takes the header's colour in every state.
        className="-my-2 grid size-11 shrink-0 cursor-pointer touch-manipulation place-items-center rounded-field opacity-80 outline-offset-2 outline-current hover:bg-current/10 hover:opacity-100 focus-visible:outline-2 active:bg-current/15"
        aria-label={`Edit ${court.name}`}
        title="Edit court"
        onClick={startEditing}
      >
        <PencilIcon className="size-5" />
      </button>
      <NameSheet
        open={editing}
        title="Edit court"
        inputRef={inputRef}
        label="Court name"
        value={draft}
        saving={false}
        error={shownError}
        failure={null}
        onChange={setDraft}
        onSave={save}
        onClose={stopEditing}
      >
        <LevelChips
          offered={offered}
          selected={selected}
          error={levelsAttempted && selected.length === 0 ? "Choose at least one level" : null}
          onToggle={(level) => {
            setLevelsAttempted(false);
            setSelected((current) =>
              current.includes(level)
                ? current.filter((other) => other !== level)
                : [...current, level],
            );
          }}
        />
      </NameSheet>
    </>
  );
}

/** "Court levels": one toggle chip per offered Skill level. */
function LevelChips({
  offered,
  selected,
  error,
  onToggle,
}: {
  offered: readonly SkillLevel[];
  selected: readonly SkillLevel[];
  error: string | null;
  onToggle: (level: SkillLevel) => void;
}) {
  const hintId = useId();
  const errorId = useId();
  return (
    <fieldset
      className="mt-1 flex flex-col gap-2"
      aria-describedby={error ? `${errorId} ${hintId}` : hintId}
    >
      <legend className="mb-2 text-sm font-semibold text-base-content/80">Court levels</legend>
      {offered.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {offered.map((level) => {
            const on = selected.includes(level);
            return (
              <label
                key={level}
                className={`btn h-11 min-h-11 rounded-full px-4 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-1 has-[:focus-visible]:outline-primary ${
                  on ? "btn-primary" : "btn-outline border-base-300 text-base-content/75"
                }`}
              >
                <input
                  type="checkbox"
                  className="sr-only"
                  checked={on}
                  onChange={() => onToggle(level)}
                />
                {SKILL_LABEL[level]}
              </label>
            );
          })}
        </div>
      ) : null}
      {error ? (
        <p id={errorId} className="text-sm font-semibold text-error">
          {error}
        </p>
      ) : null}
      <p id={hintId} className="text-sm text-base-content/70">
        {offered.length > 0
          ? "Only players of these levels are picked for this court."
          : `A level needs ${MIN_PLAYERS_PER_LEVEL} players before a court can be kept for it.`}
      </p>
    </fieldset>
  );
}
