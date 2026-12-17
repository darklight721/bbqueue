import { useId, useRef, useState } from "react";
import { Modal } from "../../../components/Modal.tsx";
import type { MatchOutcome, Side } from "../../../domain/types.ts";
import { checkOutcome, outcomeMessage, winnerFromFields } from "./score.ts";

export interface EndMatchDialogProps {
  open: boolean;
  courtName: string;
  /** The two Teams, e.g. ["Ana & Ben", "Cat & Dan"]. */
  teamLabels: [string, string];
  /** A Score, or a Winner picked without one. */
  onSave: (outcome: Exclude<MatchOutcome, null>) => void;
  onEndWithoutWinner: () => void;
  onCancel: () => void;
}

/** "End match — Court N": pick who won, optionally with the Score, or end without a Winner. */
export function EndMatchDialog(props: EndMatchDialogProps) {
  return (
    <Modal
      open={props.open}
      title={`End match — ${props.courtName}`}
      focusTitle
      onClose={props.onCancel}
    >
      {props.open ? <EndMatchForm {...props} /> : null}
    </Modal>
  );
}

function EndMatchForm({ teamLabels, onSave, onEndWithoutWinner, onCancel }: EndMatchDialogProps) {
  const [picked, setPicked] = useState<Side | null>(null);
  const [raw, setRaw] = useState<[string, string]>(["", ""]);
  const [attempted, setAttempted] = useState(false);
  const firstTeamRef = useRef<HTMLInputElement>(null);
  const firstScoreRef = useRef<HTMLInputElement>(null);
  const groupName = useId();
  const whoId = useId();
  const scoreHeadingId = useId();
  const errorId = useId();
  const idA = useId();
  const idB = useId();

  const check = checkOutcome(raw, picked);
  const problem = attempted ? check.problem : null;
  const teamProblem = problem === "no-winner";
  const scoreProblem = problem !== null && !teamProblem;

  function save() {
    if (check.problem === null) {
      onSave(check.outcome);
      return;
    }
    setAttempted(true);
    (check.problem === "no-winner" ? firstTeamRef : firstScoreRef).current?.focus();
  }

  function setScore(index: Side, value: string) {
    const next: [string, string] = [...raw];
    next[index] = value;
    setRaw(next);
    // A Score names its Winner, so the choice follows it.
    const winner = winnerFromFields(next);
    if (winner !== null) setPicked(winner);
  }

  function team(index: Side) {
    const on = picked === index;
    return (
      <label
        className={`btn h-auto min-h-16 flex-col gap-0.5 px-3 py-2 has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary ${
          index === 0 ? "col-start-1" : "col-start-3"
        } ${on ? "btn-primary" : `btn-outline bg-base-100 ${teamProblem ? "border-error" : "border-base-300"}`}`}
      >
        <input
          ref={index === 0 ? firstTeamRef : undefined}
          type="radio"
          className="sr-only"
          name={groupName}
          value={index}
          checked={on}
          aria-describedby={teamProblem ? errorId : undefined}
          onChange={() => setPicked(index)}
        />
        <span className="line-clamp-2 text-center text-base leading-tight font-semibold break-words">
          {teamLabels[index]}
        </span>
        {/* Only on the picked Team: a hidden placeholder would push an unpicked name off centre. */}
        {on ? (
          <span
            aria-hidden="true"
            className="font-display text-sm font-bold tracking-wider uppercase"
          >
            Won
          </span>
        ) : null}
      </label>
    );
  }

  function field(index: Side, id: string) {
    return (
      <input
        ref={index === 0 ? firstScoreRef : undefined}
        id={id}
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        autoComplete="off"
        enterKeyHint={index === 0 ? "next" : "done"}
        aria-label={`${teamLabels[index]} score`}
        className={`input input-xl h-16 w-full text-center font-display text-4xl font-bold tabular-nums ${
          index === 0 ? "col-start-1" : "col-start-3"
        } ${scoreProblem ? "input-error" : ""}`}
        value={raw[index]}
        aria-invalid={scoreProblem ? true : undefined}
        aria-describedby={scoreProblem ? errorId : undefined}
        onChange={(event) => setScore(index, event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          if (index === 0) document.getElementById(idB)?.focus();
          else save();
        }}
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2">
        <p id={whoId} className="col-span-3 text-sm font-semibold text-base-content/80">
          Who won?
        </p>
        <div
          role="radiogroup"
          aria-labelledby={whoId}
          aria-invalid={teamProblem ? true : undefined}
          className="col-span-3 grid grid-cols-subgrid items-stretch"
        >
          {team(0)}
          <span
            aria-hidden="true"
            className="col-start-2 self-center font-display text-lg text-base-content/40 uppercase"
          >
            vs
          </span>
          {team(1)}
        </div>
        <p
          id={scoreHeadingId}
          className="col-span-3 pt-2 text-sm font-semibold text-base-content/80"
        >
          Score <span className="font-normal text-base-content/60">(optional)</span>
        </p>
        <div
          role="group"
          aria-labelledby={scoreHeadingId}
          className="col-span-3 grid grid-cols-subgrid items-center"
        >
          {field(0, idA)}
          <span
            aria-hidden="true"
            className="col-start-2 text-center font-display text-2xl text-base-content/40"
          >
            –
          </span>
          {field(1, idB)}
        </div>
      </div>
      {problem ? (
        <p id={errorId} className="text-sm font-semibold text-error">
          {outcomeMessage(problem)}
        </p>
      ) : null}
      <div className="flex flex-col gap-3 pb-2">
        <button type="button" className="btn btn-lg btn-primary w-full" onClick={save}>
          Save
        </button>
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            className="btn btn-outline border-base-300 px-3"
            onClick={onEndWithoutWinner}
          >
            End without winner
          </button>
          <button type="button" className="btn btn-outline border-base-300" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
