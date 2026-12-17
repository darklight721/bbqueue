import { expect, test, type Page } from "@playwright/test";
import type { Club, EndedSession } from "../src/domain/types.ts";
import {
  makeClub,
  makeEndedSession,
  makeEndedSessionFromMatches,
  readStored,
  readStoredData,
  seedStorage,
} from "./fixtures.ts";
import { addPlayers, createClubFromSheet } from "./club-helpers.ts";
import { court, lineupOf, openEndMatchDialog, storedSession } from "./session-helpers.ts";

const stat = (page: Page, label: RegExp) =>
  page
    .locator("dl > div")
    .filter({ has: page.getByRole("term").filter({ hasText: label }) })
    .locator("dd");

const winnerRows = (page: Page) => page.getByRole("list").getByRole("listitem");

async function openSummary(page: Page, ended: EndedSession = makeEndedSession()) {
  await seedStorage(page, { endedSessions: [ended] });
  await page.goto(`/sessions/${ended.id}/summary`);
  await expect(page.getByRole("heading", { level: 1, name: "Session summary" })).toBeVisible();
}

const win = (a: [string, string], b: [string, string], score: [number, number] = [21, 10]) => ({
  a,
  b,
  score,
});

test.describe("Totals", () => {
  test("shows the session name, date line and totals", async ({ page }) => {
    const names = ["Ana", "Ben", "Cat", "Dan", "Eve", "Fay", "Gus", "Hal", "Ivy", "Jon"];
    const ended = makeEndedSessionFromMatches(
      Array.from({ length: 7 }, () => ({ a: ["Ana", "Ben"], b: ["Cat", "Dan"], score: null })),
      { name: "Friday smash" },
    );
    ended.players = names.map((name) => ({
      id: name,
      name,
      skill: "intermediate",
      clubPlayerId: null,
    }));
    await openSummary(page, ended);

    // The name is upper-cased by CSS only; the text keeps its case.
    await expect(page.getByText("Friday smash", { exact: true })).toBeVisible();
    await expect(page.getByText(/ · .+–.+/)).toBeVisible(); // "Fri, 2 Oct · 18:00–20:15" (locale-dependent)
    await expect(stat(page, /^Matches$/)).toHaveText("7");
    await expect(stat(page, /^Players$/)).toHaveText("10");
    await expect(page.getByRole("link", { name: "Home" })).toBeVisible();
  });

  const HOUR = 3_600_000;
  const MINUTE = 60_000;
  const durations: [string, number, string][] = [
    ["quarter past rounds up to the half", 2 * HOUR + 15 * MINUTE, "2.5 h"],
    ["minutes only", 45 * MINUTE, "1 h"],
    ["whole hours", HOUR, "1 h"],
    ["under a quarter hour", 10 * MINUTE, "0.5 h"],
  ];
  for (const [label, ms, expected] of durations) {
    test(`duration: ${label} → ${expected}`, async ({ page }) => {
      const startedAt = 1_760_000_000_000;
      await openSummary(page, makeEndedSession({ startedAt, endedAt: startedAt + ms }));
      await expect(stat(page, /^Duration$/)).toHaveText(expected);
    });
  }
});

test.describe("Club name", () => {
  async function openWithClubs(page: Page, ended: EndedSession, clubs: Club[]) {
    await seedStorage(page, { clubs, endedSessions: [ended] });
    await page.goto(`/sessions/${ended.id}/summary`);
    await expect(page.getByRole("heading", { level: 1, name: "Session summary" })).toBeVisible();
  }

  test("shows the Club name under the date line", async ({ page }) => {
    const club = makeClub({ name: "Alpha Club" });
    await openWithClubs(page, makeEndedSession({ clubId: club.id, clubName: club.name }), [club]);
    await expect(page.getByText("Alpha Club", { exact: true })).toBeVisible();
  });

  test("a guests-only Session shows no Club line, even with a stale saved name", async ({
    page,
  }) => {
    await openWithClubs(page, makeEndedSession({ clubId: null, clubName: "Stale Club" }), []);
    await expect(page.getByText("Stale Club")).toHaveCount(0);
  });

  test("a renamed Club shows its current name", async ({ page }) => {
    const club = makeClub({ name: "Fresh Name" });
    await openWithClubs(page, makeEndedSession({ clubId: club.id, clubName: "Old Name" }), [club]);
    await expect(page.getByText("Fresh Name", { exact: true })).toBeVisible();
    await expect(page.getByText("Old Name")).toHaveCount(0);
  });

  test("a deleted Club shows the name saved with the session", async ({ page }) => {
    await openWithClubs(
      page,
      makeEndedSession({ clubId: "deleted-club", clubName: "Saved Name" }),
      [],
    );
    await expect(page.getByText("Saved Name", { exact: true })).toBeVisible();
  });
});

test.describe("Top winners", () => {
  test("lists places with name, matches played and wins", async ({ page }) => {
    // Ana 2-0 in 2, Eve 1-0 in 1, Ben 1-1 in 2.
    await openSummary(
      page,
      makeEndedSessionFromMatches(
        [
          win(["Ana", "Ben"], ["Cat", "Dan"], [21, 10]),
          win(["Ana", "Eve"], ["Ben", "Fay"], [21, 15]),
        ],
        { skills: { Ana: "advanced" } },
      ),
    );
    await expect(page.getByRole("heading", { level: 2, name: "Top winners" })).toBeVisible();
    await expect(page.getByText("No match had a winner")).toHaveCount(0);

    const rows = winnerRows(page);
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0)).toContainText("1st");
    await expect(rows.nth(0)).toContainText("Ana");
    await expect(rows.nth(0)).toContainText("2 matches played");
    await expect(rows.nth(0).getByText("2", { exact: true })).toBeVisible();
    await expect(rows.nth(0).getByText("wins", { exact: true })).toBeVisible();

    await expect(rows.nth(1)).toContainText("2nd");
    await expect(rows.nth(1)).toContainText("Eve");
    await expect(rows.nth(1)).toContainText("1 match played");
    await expect(rows.nth(1).getByText("win", { exact: true })).toBeVisible();
    await expect(rows.nth(2)).toContainText("3rd");
    await expect(rows.nth(2)).toContainText("Ben");
    await expect(rows.nth(2)).toContainText("2 matches played");
    for (const row of [rows.nth(0), rows.nth(1), rows.nth(2)]) {
      await expect(row).not.toContainText("Joint");
    }
  });

  test("tied places share a place: 1, 1, 3", async ({ page }) => {
    await openSummary(
      page,
      makeEndedSessionFromMatches([
        win(["Ana", "Ben"], ["Cat", "Dan"]),
        win(["Ana", "Ben"], ["Eve", "Fay"]),
        win(["Gus", "Hal"], ["Cat", "Eve"]),
      ]),
    );
    const rows = winnerRows(page);
    await expect(rows).toHaveCount(4);
    await expect(rows.nth(0)).toContainText("1st");
    await expect(rows.nth(0)).toContainText("Ana");
    await expect(rows.nth(1)).toContainText("1st");
    await expect(rows.nth(1)).toContainText("Ben");
    await expect(rows.nth(2)).toContainText("3rd");
    await expect(rows.nth(3)).toContainText("3rd");
    await expect(page.getByText("Joint")).toHaveCount(0);
  });

  test("fewer losses rank before more matches played; a tie for 3rd shows more than three rows", async ({
    page,
  }) => {
    // Ana 4-0; Cat 2-1; Eve, Fay, Gus 1-1 in 2 matches share 3rd; Ben 1-2 is 6th and not shown.
    await openSummary(
      page,
      makeEndedSessionFromMatches([
        win(["Ana", "Ben"], ["Cat", "Dan"]),
        win(["Ana", "Cat"], ["Ben", "Eve"]),
        win(["Ana", "Eve"], ["Ben", "Fay"]),
        win(["Ana", "Fay"], ["Gus", "Hal"]),
        win(["Cat", "Gus"], ["Dan", "Hal"]),
      ]),
    );
    const rows = winnerRows(page);
    await expect(rows).toHaveCount(5);
    await expect(rows.nth(0)).toContainText("Ana");
    await expect(rows.nth(0)).toContainText("1st");
    await expect(rows.nth(1)).toContainText("Cat");
    await expect(rows.nth(1)).toContainText("2nd");
    for (const index of [2, 3, 4]) await expect(rows.nth(index)).toContainText("3rd");
    await expect(page.getByText("Joint")).toHaveCount(0);
    await expect(page.getByText("Ben")).toHaveCount(0);
  });

  test("a Winner picked without a Score counts toward Top winners", async ({ page }) => {
    await openSummary(
      page,
      makeEndedSessionFromMatches([
        { a: ["Ana", "Ben"], b: ["Cat", "Dan"], score: null, winner: 1 },
        { a: ["Eve", "Fay"], b: ["Gus", "Hal"], score: null },
      ]),
    );
    await expect(page.getByText("No match had a winner")).toHaveCount(0);
    const rows = winnerRows(page);
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText("Cat");
    await expect(rows.nth(1)).toContainText("Dan");
  });

  test("no winners → 'No match had a winner'", async ({ page }) => {
    await openSummary(
      page,
      makeEndedSessionFromMatches([
        { a: ["Ana", "Ben"], b: ["Cat", "Dan"], score: null },
        { a: ["Eve", "Fay"], b: ["Gus", "Hal"], score: null },
      ]),
    );
    await expect(page.getByText("No match had a winner")).toBeVisible();
    await expect(page.getByRole("list")).toHaveCount(0);
    await expect(stat(page, /^Matches$/)).toHaveText("2");
    await expect(stat(page, /^Players$/)).toHaveText("8");
  });
});

test.describe("Persistence and navigation", () => {
  test("a reload keeps the summary", async ({ page }) => {
    const ended = makeEndedSessionFromMatches(
      [
        win(["Ana", "Ben"], ["Cat", "Dan"]),
        win(["Ana", "Ben"], ["Eve", "Fay"]),
        win(["Ana", "Ben"], ["Gus", "Hal"]),
      ],
      { name: "Reload night" },
    );
    await openSummary(page, ended);
    await page.reload();
    await expect(page).toHaveURL(new RegExp(`/sessions/${ended.id}/summary$`));
    await expect(page.getByText("Reload night", { exact: true })).toBeVisible();
    await expect(stat(page, /^Matches$/)).toHaveText("3");
    await expect(winnerRows(page)).toHaveCount(2);
  });

  test("Home goes to / and keeps the Ended session", async ({ page }) => {
    const ended = makeEndedSession();
    await openSummary(page, ended);

    await page.getByRole("link", { name: "Home" }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("heading", { level: 1, name: "BBQueue" })).toBeVisible();
    expect(await readStored(page, "endedSessions")).not.toBeNull();

    await page.goto(`/sessions/${ended.id}/summary`);
    await expect(page.getByRole("heading", { level: 1, name: "Session summary" })).toBeVisible();
  });

  test("an unknown id redirects to the past sessions list", async ({ page }) => {
    await page.goto("/sessions/xyz/summary");
    await expect(page).toHaveURL(/\/sessions$/);
    await expect(page.getByRole("heading", { level: 1, name: "Past sessions" })).toBeVisible();
  });
});

test.describe("From the Ended session details", () => {
  test("View summary opens the summary; Back returns to the details", async ({ page }) => {
    const ended = makeEndedSession({ name: "Details night" });
    await seedStorage(page, { endedSessions: [ended] });

    await page.goto("/sessions");
    await page.getByRole("link", { name: "Details night" }).click();
    await expect(page).toHaveURL(new RegExp(`/sessions/${ended.id}$`));
    await expect(page.getByRole("heading", { level: 1, name: "Details night" })).toBeVisible();

    await page.getByRole("link", { name: "View summary" }).click();
    await expect(page).toHaveURL(new RegExp(`/sessions/${ended.id}/summary\\?from=details$`));
    await expect(page.getByRole("heading", { level: 1, name: "Session summary" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Home" })).toHaveCount(0);
    await expect(page.locator("[data-summary-capture]").getByRole("link")).toHaveCount(0);

    await page.getByRole("link", { name: "Back" }).click();
    await expect(page).toHaveURL(new RegExp(`/sessions/${ended.id}$`));
    await expect(page.getByRole("heading", { level: 1, name: "Details night" })).toBeVisible();
    await expect(page.getByRole("link", { name: "View summary" })).toBeVisible();
  });
});

test.describe("Full journey", () => {
  test("club → new session → play two matches → end session → summary", async ({ page }) => {
    const names = ["Ana", "Ben", "Cat", "Dan", "Eve", "Fay", "Gus", "Hal"];

    // 1. Create a Club with 8 players.
    await createClubFromSheet(page, "Journey Club");
    await addPlayers(page, names);
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("button", { name: "Save" })).toHaveCount(0);
    await page.getByRole("button", { name: "Back" }).click();
    await expect(page).toHaveURL(/\/clubs$/);
    await expect(
      page.getByRole("link", { name: "Journey Club", exact: true }),
    ).toHaveAccessibleDescription("8 players This device only");
    const clubs = await readStoredData<Club[]>(page, "clubs");
    expect(clubs![0]!.players).toHaveLength(8);

    // 2. New session: the only Club is preselected; tick everyone; 2 courts.
    await page.goto("/sessions/new");
    await page.getByRole("textbox", { name: "Session name" }).fill("Journey night");
    await page.getByRole("button", { name: "Select all" }).click();
    await expect(page.getByText("8 players selected")).toBeVisible();
    await page.getByRole("button", { name: "Increase Courts" }).click();
    await expect(page.getByRole("spinbutton", { name: "Courts" })).toHaveValue("2");
    await page.getByRole("button", { name: "Start session" }).click();
    await expect(page).toHaveURL(/\/sessions\/(?!new$)[^/]+$/);
    await expect(page.getByRole("heading", { level: 1, name: "Journey night" })).toBeVisible();
    expect((await storedSession(page)).clubId).toBe(clubs![0]!.id);
    await expect(page.getByRole("banner").getByText("Journey Club", { exact: true })).toBeVisible();

    // 3. Start both matches; end one with a score, the other without.
    const one = await lineupOf(court(page, 1));
    await court(page, 1).getByRole("button", { name: "Start match" }).click();
    await court(page, 2).getByRole("button", { name: "Start match" }).click();
    await expect(court(page, 2).getByText("Playing", { exact: true })).toBeVisible();

    let dialog = await openEndMatchDialog(page, 1);
    await dialog
      .getByRole("textbox", { name: `${one.a.join(" & ")} score`, exact: true })
      .fill("21");
    await dialog
      .getByRole("textbox", { name: `${one.b.join(" & ")} score`, exact: true })
      .fill("15");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toBeHidden();

    dialog = await openEndMatchDialog(page, 2);
    await dialog.getByRole("button", { name: "End without winner" }).click();
    await expect(dialog).toBeHidden();
    await expect(
      page.getByRole("region", { name: "History" }).getByText("2 matches"),
    ).toBeVisible();

    // 4. End the session (no matches in progress: courts hold Lineups only).
    await page
      .getByRole("region", { name: "End session" })
      .getByRole("button", { name: "End session" })
      .click();
    const confirm = page.getByRole("dialog", { name: "End session?" });
    await expect(confirm).toHaveAccessibleDescription("");
    const sessionId = (await storedSession(page)).id;
    await confirm.getByRole("button", { name: "End session" }).click();
    await expect(page).toHaveURL(new RegExp(`/sessions/${sessionId}/summary$`));

    // 5. Summary.
    await expect(page.getByRole("heading", { level: 1, name: "Session summary" })).toBeVisible();
    await expect(page.getByText("Journey night", { exact: true })).toBeVisible();
    await expect(page.getByText("Journey Club", { exact: true })).toBeVisible();
    await expect(stat(page, /^Matches$/)).toHaveText("2");
    await expect(stat(page, /^Players$/)).toHaveText("8");
    await expect(stat(page, /^Courts$/)).toHaveText("2");
    await expect(stat(page, /^Duration$/)).toHaveText(/^\d+(\.5)? h$/);

    // The winning pair (Team A, 21–15) share 1st: one scored match each.
    const rows = winnerRows(page);
    await expect(rows).toHaveCount(2);
    for (const index of [0, 1]) {
      await expect(rows.nth(index)).toContainText("1st");
      await expect(rows.nth(index)).toContainText("1 match played");
      await expect(rows.nth(index).getByText("win", { exact: true })).toBeVisible();
    }
    const shown = (await rows.allInnerTexts()).join("\n");
    for (const name of one.a) expect(shown).toContain(name);
    for (const name of one.b) expect(shown).not.toContain(name);

    // The session is gone, the Ended session is stored.
    expect(await readStored(page, "session")).toBeNull();
    const stored = (await readStoredData<EndedSession[]>(page, "endedSessions"))!;
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ id: sessionId, name: "Journey night" });
    expect(stored[0]!.matches).toHaveLength(2);

    // 6. A reload keeps the summary and the Ended session.
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: "Session summary" })).toBeVisible();

    // 7. Home now offers Past sessions; the list shows the Ended session.
    await page.getByRole("link", { name: "Home" }).click();
    const past = page.getByRole("link", { name: "Past sessions" });
    await expect(past).toHaveAccessibleDescription("1 session");
    await past.click();
    await expect(page).toHaveURL(/\/sessions$/);
    const row = page.getByRole("link", { name: "Journey night" });
    await expect(row).toHaveAttribute("href", `/sessions/${sessionId}`);
    await expect(row).toContainText("2 matches · 8 players");
    await expect(row).toHaveAccessibleDescription(/ · .+–.+ 2 matches · 8 players$/);

    // 8. The details: when, totals, Standings (open) and the matches (collapsed) oldest first.
    await row.click();
    await expect(page).toHaveURL(new RegExp(`/sessions/${sessionId}$`));
    await expect(page.getByRole("heading", { level: 1, name: "Journey night" })).toBeVisible();
    await expect(page.getByText("Ended session", { exact: true })).toBeVisible();
    await expect(page.getByText(/^.+–.+$/).first()).toBeVisible(); // "18:00–20:15"
    await expect(stat(page, /^Matches$/)).toHaveText("2");
    await expect(stat(page, /^Players$/)).toHaveText("8");
    // Everyone who played is in the Standings, not just the winners.
    const standings = page.getByRole("region", { name: "Standings" }).getByRole("listitem");
    await expect(standings).toHaveCount(8);
    await expect(standings.nth(0)).toContainText("1st");
    await expect(page.getByText("Joint")).toHaveCount(0);
    await expect(standings.nth(7)).toContainText("1 loss");

    const showMatches = page.getByRole("button", { name: "Show matches" });
    await expect(showMatches).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByRole("list", { name: "Matches" })).toHaveCount(0);
    await showMatches.click();
    const matches = page.getByRole("list", { name: "Matches" }).getByRole("listitem");
    await expect(matches).toHaveCount(2);
    await expect(matches.nth(0)).toContainText("Match #1 · Court 1");
    await expect(matches.nth(0).getByText("Won, 21")).toBeVisible();
    await expect(matches.nth(0).getByText("15", { exact: true })).toBeVisible();
    await expect(matches.nth(0)).not.toContainText("No winner");
    for (const name of [...one.a, ...one.b]) await expect(matches.nth(0)).toContainText(name);
    await expect(matches.nth(1)).toContainText("Match #2 · Court 2");
    await expect(matches.nth(1)).toContainText("No winner");
    await expect(page.getByText(/\d+ pts/)).toHaveCount(0);
    // Read-only apart from deleting the whole session (ended-sessions.spec.ts).
    await expect(page.getByRole("button", { name: /delete|remove/i })).toHaveText([
      "Delete session",
    ]);

    // 9. A reload keeps the details; Back goes to the list.
    await page.reload();
    await page.getByRole("button", { name: "Show matches" }).click();
    await expect(page.getByRole("list", { name: "Matches" }).getByRole("listitem")).toHaveCount(2);
    await page.getByRole("button", { name: "Back" }).click();
    await expect(page).toHaveURL(/\/sessions$/);
    await expect(page.getByRole("heading", { level: 1, name: "Past sessions" })).toBeVisible();
  });
});
