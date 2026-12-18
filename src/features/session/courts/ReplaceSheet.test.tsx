import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { App } from "../../../app/App.tsx";
import {
  createRng,
  createSession,
  fill,
  setCourtLevels,
  setFixedPartner,
  type Result,
} from "../../../domain/engine/index.ts";
import type { Session, SkillLevel } from "../../../domain/types.ts";
import { getSession, resetStoreForTests, setSession } from "../../../storage/store.ts";

const T0 = Date.UTC(2026, 9, 1, 18, 0, 0);
const ctx = { now: T0, rng: createRng(7) };

function unwrap(result: Result<string>): Session {
  if (!result.ok) throw new Error(result.reason);
  return result.session;
}

function makeSession(players: [string, SkillLevel][], courts: number): Session {
  let id = 0;
  return createSession(
    {
      name: "Thursday",
      clubId: null,
      clubName: null,
      courts,
      players: players.map(([name, skill]) => ({ name, skill })),
    },
    { ...ctx, newId: () => `id-${++id}` },
  );
}

const idOf = (session: Session, name: string) =>
  session.players.find((player) => player.name === name)!.id;
const nameOf = (session: Session, id: string) =>
  session.players.find((player) => player.id === id)!.name;
const lineupNames = (session: Session, courtIndex: number) =>
  session.courts[courtIndex]!.lineup!.teams.map((team) => team.map((id) => nameOf(session, id)));

function renderSession() {
  const location = memoryLocation({ path: `/sessions/${getSession()!.id}` });
  render(
    <Router hook={location.hook}>
      <App />
    </Router>,
  );
}

/**
 * Court 2 made Advanced-only, then both Lineups picked afresh: restricted Courts are filled
 * first, so Court 2 takes the Advanced players and Court 1 the rest.
 */
function advancedCourt2(players: [string, SkillLevel][]): Session {
  const session = makeSession(players, 2);
  const restricted = unwrap(setCourtLevels(session, session.courts[1]!.id, ["advanced"], ctx));
  return fill(
    { ...restricted, courts: restricted.courts.map((court) => ({ ...court, lineup: null })) },
    ctx,
  );
}

const court = (n: number) => within(screen.getByRole("region", { name: `Court ${n}` }));

const INT = ["Ana", "Ben", "Cat", "Dan"].map(
  (name) => [name, "intermediate"] as [string, SkillLevel],
);
const ADV = ["Eve", "Fay", "Gus", "Hal"].map((name) => [name, "advanced"] as [string, SkillLevel]);

describe("Replace", () => {
  beforeEach(() => {
    localStorage.clear();
    resetStoreForTests();
  });

  it("puts a free player into the spot, with a toast", async () => {
    setSession(makeSession([...INT, ["Ivy", "intermediate"]], 1));
    renderSession();
    const before = getSession()!;
    const out = nameOf(before, before.courts[0]!.lineup!.teams[0][0]);
    const free = before.players.find(
      (player) => !before.courts[0]!.lineup!.teams.flat().includes(player.id),
    )!.name;

    await userEvent.click(court(1).getByRole("button", { name: `Replace ${out}` }));
    const sheet = screen.getByRole("dialog", { name: `Replace ${out}` });
    expect(sheet).toHaveAccessibleDescription("Court 1 · Team A");
    await userEvent.click(
      within(within(sheet).getByRole("list", { name: "Free players" })).getByRole("button", {
        name: free,
      }),
    );

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(lineupNames(getSession()!, 0)[0]![0]).toBe(free);
    expect(screen.getByRole("status")).toHaveTextContent(`${free} is in for ${out}`);
  });

  it("groups players by where they are, and warns when a Court would be left without a Lineup", async () => {
    // Court 2 is Advanced-only and holds every Advanced player.
    const session = advancedCourt2([...INT, ...ADV]);
    setSession(session);
    renderSession();
    const out = nameOf(session, session.courts[0]!.lineup!.teams[0][0]);

    await userEvent.click(court(1).getByRole("button", { name: `Replace ${out}` }));
    const sheet = within(screen.getByRole("dialog", { name: `Replace ${out}` }));
    expect(sheet.queryByRole("list", { name: "Free players" })).not.toBeInTheDocument();
    const others = within(sheet.getByRole("list", { name: "On another court's lineup" }));
    const eve = others.getByRole("button", { name: "Eve" });
    expect(eve).toBeEnabled();
    expect(eve).toHaveAccessibleDescription(/Court 2 will be left without a lineup/);
    // The Opponents are offered; the teammate isn't.
    const teammate = nameOf(session, session.courts[0]!.lineup!.teams[0][1]);
    expect(sheet.getByRole("list", { name: "Team B" }).querySelectorAll("li")).toHaveLength(2);
    expect(sheet.queryByRole("button", { name: teammate })).not.toBeInTheDocument();
  });

  it("shows the groups in order, each named and sorted by name", async () => {
    // Players added out of name order, so only sorting puts them in order.
    const reversed = (names: string[], skill: SkillLevel) =>
      names.map((name) => [name, skill] as [string, SkillLevel]);
    const session = advancedCourt2([
      ...reversed(["Zed", "Yan", "Dan", "Cat", "Ben", "Ana"], "intermediate"),
      ...reversed(["Hal", "Gus", "Fay", "Eve"], "advanced"),
    ]);
    setSession(session);
    renderSession();
    const out = nameOf(session, session.courts[0]!.lineup!.teams[0][0]);

    await userEvent.click(court(1).getByRole("button", { name: `Replace ${out}` }));
    const sheet = within(screen.getByRole("dialog", { name: `Replace ${out}` }));
    expect(
      sheet.getAllByRole("region").map((region) => region.getAttribute("aria-labelledby")),
    ).toHaveLength(3);
    expect(
      sheet.getAllByRole("region").map((region) => within(region).getByRole("heading").textContent),
    ).toEqual(["Free players", "On another court's lineup", "Team B"]);
    const names = (label: string) =>
      within(sheet.getByRole("region", { name: label }))
        .getAllByRole("button")
        .map((button) => button.getAttribute("aria-label"));
    expect(names("On another court's lineup")).toEqual(["Eve", "Fay", "Gus", "Hal"]);
    const free = names("Free players");
    expect(free).toHaveLength(2);
    expect(free).toEqual([...free].sort((a, b) => a!.localeCompare(b!)));
  });

  it("disables players a hard rule keeps out, and gives no Replace to a Fixed partner", async () => {
    let session = advancedCourt2([...INT, ...ADV]);
    session = unwrap(setFixedPartner(session, idOf(session, "Eve"), idOf(session, "Fay"), ctx));
    setSession(session);
    renderSession();

    // On the Advanced-only Court 2, Eve and Fay are Fixed partners: no Replace for them.
    expect(court(2).queryByRole("button", { name: "Replace Eve" })).not.toBeInTheDocument();
    expect(court(2).queryByRole("button", { name: "Replace Fay" })).not.toBeInTheDocument();
    await userEvent.click(court(2).getByRole("button", { name: "Replace Gus" }));
    const sheet = within(screen.getByRole("dialog", { name: "Replace Gus" }));
    const ana = sheet.getByRole("button", { name: "Ana" });
    expect(ana).toBeDisabled();
    expect(ana).toHaveAccessibleDescription("Doesn't fit this court");

    await userEvent.click(sheet.getByRole("button", { name: "Cancel" }));
    const out = nameOf(session, session.courts[0]!.lineup!.teams[0][0]);
    await userEvent.click(court(1).getByRole("button", { name: `Replace ${out}` }));
    const fay = within(screen.getByRole("dialog", { name: `Replace ${out}` })).getByRole("button", {
      name: "Fay",
    });
    expect(fay).toBeDisabled();
    expect(fay).toHaveAccessibleDescription("Fixed partner of Eve");
  });
});
