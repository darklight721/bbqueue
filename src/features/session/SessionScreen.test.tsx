import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { App } from "../../app/App.tsx";
import { createRng, createSession, startMatch } from "../../domain/engine/index.ts";
import type { Session } from "../../domain/types.ts";
import { getSession, resetStoreForTests, setLocalClubs, setSession } from "../../storage/store.ts";

const T0 = Date.UTC(2026, 9, 1, 18, 0, 0);
const NAMES = ["Ana", "Ben", "Cat", "Dan", "Eve", "Fay", "Gus", "Hal", "Ivy", "Jon", "Kim", "Lou"];

function makeSession(options: { players?: number; courts?: number } = {}): Session {
  let id = 0;
  return createSession(
    {
      name: "Thursday",
      clubId: null,
      clubName: null,
      courts: options.courts ?? 2,
      players: NAMES.slice(0, options.players ?? 8).map((name) => ({
        name,
        skill: "intermediate" as const,
      })),
    },
    { now: T0, rng: createRng(7), newId: () => `id-${++id}` },
  );
}

/** Session with Court 1 Busy since T0. */
function busySession(): Session {
  const session = makeSession();
  const result = startMatch(session, session.courts[0]!.id, { now: T0, rng: createRng(3) });
  if (!result.ok) throw new Error(result.reason);
  return result.session;
}

function renderAt(path = `/sessions/${getSession()?.id ?? "missing"}`) {
  const location = memoryLocation({ path, record: true });
  render(
    <Router hook={location.hook}>
      <App />
    </Router>,
  );
  return { current: () => location.history.at(-1) };
}

/** The top bar: the first header, which holds the title. */
const topBar = () => within(screen.getByRole("heading", { level: 1 }).closest("header")!);
const court = (n: number) => within(screen.getByRole("region", { name: `Court ${n}` }));
const teamNamesIn = (n: number, team: "Team A" | "Team B") =>
  Array.from(
    court(n).getByRole("list", { name: team }).querySelectorAll("li"),
    (li) => li.querySelector("span span")?.textContent,
  );

describe("SessionScreen", () => {
  beforeEach(() => {
    localStorage.clear();
    resetStoreForTests();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("redirects to the past sessions list when the id is unknown", () => {
    const location = renderAt();
    expect(location.current()).toBe("/sessions");
    expect(screen.getByRole("heading", { level: 1, name: "Past sessions" })).toBeInTheDocument();
  });

  it("shows the Session name in the top bar, with no Point system", () => {
    setSession(makeSession());
    renderAt();
    expect(screen.getByRole("heading", { level: 1, name: "Thursday" })).toBeInTheDocument();
    expect(screen.queryByText(/pts/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Back" })).toBeInTheDocument();
  });

  it("shows the Club name under the title: current name, saved name when deleted, none without", () => {
    setLocalClubs([{ id: "c1", name: "Riverside Renamed", kind: "local", players: [] }]);
    setSession({ ...makeSession(), clubId: "c1", clubName: "Riverside" });
    renderAt();
    expect(topBar().getByRole("heading", { level: 1, name: "Thursday" })).toBeInTheDocument();
    expect(topBar().getByText("Riverside Renamed")).toBeInTheDocument();
    cleanup();

    setLocalClubs([]);
    renderAt();
    expect(topBar().getByText("Riverside")).toBeInTheDocument();
    cleanup();

    setSession({ ...makeSession(), clubId: null, clubName: null });
    renderAt();
    expect(topBar().queryByText(/riverside/i)).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 }).parentElement!.querySelector("p")).toBeNull();
  });

  it("shows Idle courts with disjoint Lineups as Team A vs Team B", () => {
    setSession(makeSession());
    renderAt();
    const one = [...teamNamesIn(1, "Team A"), ...teamNamesIn(1, "Team B")];
    const two = [...teamNamesIn(2, "Team A"), ...teamNamesIn(2, "Team B")];
    expect(one).toHaveLength(4);
    expect(two).toHaveLength(4);
    expect(one.filter((name) => two.includes(name))).toEqual([]);

    expect(court(1).getByText("Idle")).toBeInTheDocument();
    expect(court(1).getByText("Lineup")).toBeInTheDocument();
    expect(court(1).getAllByText("0 played")).toHaveLength(4);
    expect(court(1).getByRole("button", { name: "Start match" })).toBeEnabled();
    expect(court(1).getByRole("button", { name: "Rehash" })).toBeEnabled();
    expect(court(1).getByRole("button", { name: "Remove Court 1" })).toBeEnabled();
  });

  it("shows Waiting for players when a Court has no Lineup", () => {
    setSession(makeSession({ players: 4, courts: 2 }));
    renderAt();
    expect(court(2).getByText("Waiting for players")).toBeInTheDocument();
    expect(court(2).getByRole("button", { name: "Start match" })).toBeDisabled();
    expect(court(2).getByRole("button", { name: "Rehash" })).toBeDisabled();
  });

  it("starts a match; the other Court's Lineup is unchanged", async () => {
    setSession(makeSession());
    renderAt();
    const lineupTwo = teamNamesIn(2, "Team A");
    const lineupOne = teamNamesIn(1, "Team A");

    await userEvent.click(court(1).getByRole("button", { name: "Start match" }));

    expect(court(1).getByText("Playing")).toBeInTheDocument();
    expect(court(1).getByRole("timer", { name: "Match time" })).toBeInTheDocument();
    expect(teamNamesIn(1, "Team A")).toEqual(lineupOne);
    expect(teamNamesIn(2, "Team A")).toEqual(lineupTwo);
    expect(getSession()?.matches).toHaveLength(1);

    // A Busy court can't be removed, so it doesn't offer it.
    expect(court(1).queryByRole("button", { name: /^Remove court/ })).not.toBeInTheDocument();
    expect(court(2).getByRole("button", { name: "Remove Court 2" })).toBeEnabled();
  });

  it("ticks the match timer from startedAt, every second", () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    vi.setSystemTime(T0 + 5_000);
    setSession(busySession());
    renderAt();
    const timer = court(1).getByRole("timer");
    expect(timer).toHaveTextContent("00:05");
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(timer).toHaveTextContent("01:05");
  });

  /** The two Teams' labels in the End match dialog, e.g. "Ana & Ben". */
  function teamLabels(): [string, string] {
    const match = getSession()!.matches[0]!;
    const byId = new Map(getSession()!.players.map((p) => [p.id, p.name]));
    const label = (team: readonly string[]) => team.map((id) => byId.get(id)).join(" & ");
    return [label(match.teams[0]), label(match.teams[1])];
  }

  it("ends a match with a Winner picked without a Score", async () => {
    setSession(busySession());
    renderAt();
    const [labelA] = teamLabels();
    await userEvent.click(court(1).getByRole("button", { name: "End match" }));
    const dialog = within(screen.getByRole("dialog", { name: "End match — Court 1" }));
    // Focus lands on the title, not a field, so a phone keyboard doesn't pop up over the sheet.
    expect(dialog.getByRole("heading", { name: "End match — Court 1" })).toHaveFocus();
    const group = within(dialog.getByRole("radiogroup", { name: "Who won?" }));
    expect(group.getAllByRole("radio").every((radio) => !(radio as HTMLInputElement).checked)).toBe(
      true,
    );

    await userEvent.click(dialog.getByRole("button", { name: "Save" }));
    expect(dialog.getByText("Pick who won, or end without a winner.")).toBeInTheDocument();
    expect(getSession()!.matches[0]!.status).toBe("active");

    await userEvent.click(group.getByRole("radio", { name: labelA }));
    expect(dialog.queryByText("Pick who won, or end without a winner.")).not.toBeInTheDocument();
    await userEvent.click(dialog.getByRole("button", { name: "Save" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(getSession()!.matches[0]).toMatchObject({ status: "ended", winner: 0, score: null });
    expect(court(1).getByText("Idle")).toBeInTheDocument();
  });

  it("validates the Score, which needs no points total and picks the Winner", async () => {
    setSession(busySession());
    renderAt();
    const [labelA, labelB] = teamLabels();
    await userEvent.click(court(1).getByRole("button", { name: "End match" }));
    const dialog = within(screen.getByRole("dialog", { name: "End match — Court 1" }));
    const a = dialog.getByRole("textbox", { name: `${labelA} score` });
    const b = dialog.getByRole("textbox", { name: `${labelB} score` });
    expect(a).toHaveAttribute("inputmode", "numeric");
    expect(a).not.toHaveFocus();
    expect(dialog.getByText("(optional)")).toBeInTheDocument();
    expect(dialog.queryByText(/at least/)).not.toBeInTheDocument();

    const save = dialog.getByRole("button", { name: "Save" });
    await userEvent.type(a, "11");
    await userEvent.click(save);
    expect(dialog.getByText("Enter both scores, or leave both empty.")).toBeInTheDocument();

    await userEvent.type(b, "11");
    expect(dialog.getByText("Scores can't be level. One team has to win.")).toBeInTheDocument();

    await userEvent.clear(a);
    await userEvent.type(a, "21.5");
    expect(dialog.getByText("Scores must be whole numbers.")).toBeInTheDocument();

    await userEvent.clear(a);
    await userEvent.type(a, "-3");
    expect(dialog.getByText("Scores can't be negative.")).toBeInTheDocument();
    expect(getSession()!.matches[0]!.status).toBe("active");

    // 9–11 is a valid pickleball Score: the choice moves to the Team with more points.
    await userEvent.clear(a);
    await userEvent.type(a, "9");
    expect(dialog.getByRole("radio", { name: labelB })).toBeChecked();
    await userEvent.click(save);

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(getSession()!.matches[0]).toMatchObject({ status: "ended", winner: 1, score: [9, 11] });
  });

  it("refuses a Score that disagrees with the picked Winner", async () => {
    setSession(busySession());
    renderAt();
    const [labelA, labelB] = teamLabels();
    await userEvent.click(court(1).getByRole("button", { name: "End match" }));
    const dialog = within(screen.getByRole("dialog", { name: "End match — Court 1" }));
    await userEvent.type(dialog.getByRole("textbox", { name: `${labelA} score` }), "11");
    await userEvent.type(dialog.getByRole("textbox", { name: `${labelB} score` }), "4");
    expect(dialog.getByRole("radio", { name: labelA })).toBeChecked();
    await userEvent.click(dialog.getByRole("radio", { name: labelB }));
    await userEvent.click(dialog.getByRole("button", { name: "Save" }));
    expect(dialog.getByText("The score and the winner don't match.")).toBeInTheDocument();
    expect(getSession()!.matches[0]!.status).toBe("active");
  });

  it("ends a match without a winner", async () => {
    setSession(busySession());
    renderAt();
    await userEvent.click(court(1).getByRole("button", { name: "End match" }));
    await userEvent.click(screen.getByRole("button", { name: "End without winner" }));
    const ended = getSession()!.matches[0]!;
    expect(ended.status).toBe("ended");
    expect(ended.winner).toBeNull();
    expect(ended.score).toBeNull();
    expect(
      within(screen.getByRole("region", { name: "Players" })).getAllByText("1 played"),
    ).toHaveLength(4);
  });

  it("cancels the End match dialog without changes", async () => {
    setSession(busySession());
    renderAt();
    await userEvent.click(court(1).getByRole("button", { name: "End match" }));
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(getSession()!.matches[0]!.status).toBe("active");
  });

  it("asks before removing a match, which then leaves no trace", async () => {
    setSession(busySession());
    renderAt();
    await userEvent.click(court(1).getByRole("button", { name: "Remove match" }));
    const dialog = screen.getByRole("dialog", { name: "Remove this match?" });
    expect(dialog).toHaveAccessibleDescription("It won't count.");
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(getSession()!.matches).toHaveLength(1);

    await userEvent.click(court(1).getByRole("button", { name: "Remove match" }));
    await userEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Remove match" }),
    );
    expect(getSession()!.matches).toEqual([]);
    expect(court(1).getByText("Idle")).toBeInTheDocument();
    expect(screen.queryByText("1 played")).not.toBeInTheDocument();
  });

  it("rehashes one Court's Lineup", async () => {
    setSession(makeSession({ players: 12, courts: 2 }));
    renderAt();
    const before = getSession()!.courts[0]!.lineup;
    const other = getSession()!.courts[1]!.lineup;
    await userEvent.click(court(1).getByRole("button", { name: "Rehash" }));
    // Court 2 holds a Lineup too, so Rehash asks which.
    const sheet = screen.getByRole("dialog", { name: "Rehash Court 1" });
    await userEvent.click(within(sheet).getByRole("button", { name: "Just this court" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(getSession()!.courts[0]!.lineup).not.toEqual(before);
    expect(getSession()!.courts[1]!.lineup).toEqual(other);
  });

  it("rehashes all Idle courts from the Rehash sheet; the header has no Rehash all", async () => {
    setSession(makeSession({ players: 12, courts: 2 }));
    renderAt();
    expect(screen.queryByRole("button", { name: /^Rehash all/ })).not.toBeInTheDocument();
    const before = getSession()!.courts.map((c) => c.lineup);
    await userEvent.click(court(1).getByRole("button", { name: "Rehash" }));
    const rehashAll = within(screen.getByRole("dialog", { name: "Rehash Court 1" })).getByRole(
      "button",
      { name: "Rehash all idle courts" },
    );
    expect(rehashAll).toHaveAccessibleDescription("Also changes the Lineup on Court 2.");
    await userEvent.click(rehashAll);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    const after = getSession()!.courts.map((c) => c.lineup);
    expect(after.every((lineup) => lineup !== null)).toBe(true);
    expect(after).not.toEqual(before);
  });

  it("rehashes at once when no other Idle court holds a Lineup", async () => {
    setSession(makeSession({ players: 12, courts: 2 }));
    renderAt();
    await userEvent.click(court(2).getByRole("button", { name: "Start match" }));
    const before = getSession()!.courts[0]!.lineup;
    await userEvent.click(court(1).getByRole("button", { name: "Rehash" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(getSession()!.courts[0]!.lineup).not.toEqual(before);
  });

  it("adds Courts up to 10 and removes Idle ones without asking", async () => {
    setSession(makeSession({ courts: 9 }));
    renderAt();
    const add = screen.getByRole("button", { name: "Add court" });
    await userEvent.click(add);
    expect(screen.getByRole("region", { name: "Court 10" })).toBeInTheDocument();
    expect(add).toBeDisabled();
    expect(screen.getByText("Up to 10 courts.")).toBeInTheDocument();

    await userEvent.click(court(3).getByRole("button", { name: "Remove Court 3" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Court 3" })).not.toBeInTheDocument();
    expect(getSession()!.courts).toHaveLength(9);
    expect(screen.getByRole("button", { name: "Add court" })).toBeEnabled();
  });

  it("shows a short message when the engine rejects an action", async () => {
    setSession(busySession());
    renderAt();
    // Another tab ended the match meanwhile: the stored Session no longer has it active.
    const stale = getSession()!;
    const [match] = stale.matches;
    localStorage.setItem(
      "bq:v1:session",
      JSON.stringify({ version: 1, data: { ...stale, matches: [{ ...match, status: "ended" }] } }),
    );
    resetStoreForTests();
    await userEvent.click(court(1).getByRole("button", { name: "End match" }));
    await userEvent.click(screen.getByRole("button", { name: "End without winner" }));
    expect(screen.getByRole("status")).toHaveTextContent("That match has already ended.");
  });
});
