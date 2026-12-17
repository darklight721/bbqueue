import { useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { PencilIcon } from "../../../components/icons.tsx";
import { NAME_ERROR_MESSAGE } from "../../../components/nameErrors.ts";
import { NameSheet } from "../../../components/NameSheet.tsx";
import {
  levelsToSave,
  normalizeLevels,
  PLAYERS_PER_COURT,
  playersWhoFit,
  renameCourt,
  setCourtLevels,
  type Result,
} from "../../../domain/engine/index.ts";
import { SKILL_LABEL, SKILL_LEVELS, type Court, type SkillLevel } from "../../../domain/types.ts";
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
  // An unrestricted Court has no level selected (ADR-0011).
  const [selected, setSelected] = useState<SkillLevel[]>(court.levels ?? []);
  const inputRef = useRef<HTMLInputElement>(null);
  const editRef = useRef<HTMLButtonElement>(null);

  const otherNames = session.courts
    .filter((other) => other.id !== court.id)
    .map((other) => other.name);
  const nameError = validateCourtName(draft, otherNames);
  const shownError = attempted && nameError ? courtNameMessage(nameError) : null;
  const levels = levelsToSave(selected);

  function startEditing() {
    // Synchronously, so the sheet focuses inside the tap.
    flushSync(() => {
      setDraft(court.name);
      setAttempted(false);
      setSelected(court.levels ?? []);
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
    const nameChanged = normalizeCourtName(draft) !== court.name;
    const levelsChanged =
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
          selected={selected}
          fitting={playersWhoFit(session, selected)}
          onToggle={(level) => {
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

/** The hint under the Court levels chips (ADR-0011). */
function levelsHint(selected: readonly SkillLevel[], fitting: number): string {
  // None or every level selected both save an unrestricted Court.
  if (selected.length === 0 || normalizeLevels(selected) === undefined) {
    return "Any level can be picked for this court.";
  }
  if (fitting < PLAYERS_PER_COURT) {
    return `Only ${fitting} ${fitting === 1 ? "player fits" : "players fit"} this court.`;
  }
  return "Only players of these levels are picked for this court.";
}

/**
 * "Court levels": one toggle chip per Skill level. None (or every one) selected means
 * unrestricted. `fitting` is how many Session players fit the selection.
 */
function LevelChips({
  selected,
  fitting,
  onToggle,
}: {
  selected: readonly SkillLevel[];
  fitting: number;
  onToggle: (level: SkillLevel) => void;
}) {
  const hintId = useId();
  return (
    <fieldset className="mt-1 flex flex-col gap-2" aria-describedby={hintId}>
      <legend className="mb-2 text-sm font-semibold text-base-content/80">Court levels</legend>
      <div className="flex flex-wrap gap-2">
        {SKILL_LEVELS.map((level) => {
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
      <p id={hintId} className="text-sm text-base-content/70">
        {levelsHint(selected, fitting)}
      </p>
    </fieldset>
  );
}
