# Spec: No Point system, and picking a Winner

Status: ready-for-agent

Vocabulary per `GLOSSARY.md`: removes **Point system** and **Target**, adds **Winner**, and changes **Score**, **Ended match**, **Standings**, **Win rate** and **Fairness window**. Decisions in [ADR-0012](../../docs/adr/0012-no-point-system-fixed-fairness-window-winner-without-score.md), which supersedes ADR-0004.

## Problem

- The app is now used for pickleball too. Pickleball games go to 11 (sometimes 15 or 21), but a Session can only be 21 or 31 points, and a Score is rejected unless the winner reaches that total.
- Entering both Teams' points is slow when all anyone wants to record is who won.

## Decisions

### 1. No Point system or Target

- New session loses the points field, its suggestion ("Suggested: 21 — about N games each") and the **Hours** field, which only fed the suggestion. The summary line drops "· N hours · N points".
- The Active session header loses the "21 pts" button, and the point-system dialog behind it goes too. Nothing takes its place.
- Match rows (History, Ended session) lose the "21 pts / 31 pts" pill, including on old Ended sessions that mixed both.

### 2. Fairness window

- Fixed at 15 minutes for every Session, including Active sessions that were on 31 points when this ships.

### 3. Score

- Optional. If entered, it must be two whole numbers ≥ 0 that are not equal. No minimum total.
- The "Winner needs at least N points" hint and the "needs at least N points" message are gone. The messages left are about the Score itself: "Scores must be whole numbers.", "Scores can't be negative." and "Scores can't be level. One team has to win."

### 4. Winner

- An Ended match has a Winner, a Winner and a Score, or neither.
- With a Score, the Winner is the Team with more points. They can never disagree.
- Wins and losses count from the Winner everywhere: Standings, Win rate, Play record (Best partner's "at least one scored" becomes "at least one with a Winner"), Top winners and Session summary. A picked Winner counts exactly like a scored one.
- A result can't be edited after the Match ends (unchanged).

### 5. End match dialog ("End match — <Court name>")

- **Who won?**: the two Teams as a big two-way choice (radio semantics), labelled with the Teams' names ("Ana & Ben" / "Cat & Dan"). Nothing is picked at first.
- **Score (optional)**: today's two score inputs, below the choice. Typing a valid Score moves the choice to the Team with more points.
- **Save** ends the Match with the picked Winner and any Score. Pressing it:
  - with no Winner and no Score says "Pick who won, or end without a winner."
  - with only one score field filled says "Enter both scores, or leave both empty."
  - after a Team is tapped against a valid Score (type 11–4, then tap the other Team) says "The score and the winner don't match."
- **End without winner** (was "End without score") and **Cancel** stay as secondary buttons.
- Enter in the second score input saves, as today.

### 6. How a result shows (History, Ended session)

- Scored: unchanged. The winner is bold and the points are in the accent colour.
- Winner only: the winning Team is bold with a "WON" mark where the points would go, in the same accent style. The losing Team is dimmed with "--". Screen readers hear "Won" for the winning Team.
- Neither: unchanged ("--" on both, "No score" → "No winner" for screen readers).

### 7. Copy

- "End without score" → "End without winner".
- Session summary "No scored matches" → "No match had a winner".
- End session: "N matches in progress will be ended without a score." → "…without a winner."
- Play record: Best partner's empty state "at least one with a score" → "at least one with a winner".
- README: the Sessions line no longer offers a Point system.

### 8. Older app versions (placeholders)

Older versions refuse a Session or Ended session without a valid `pointSystem` and `plannedHours`, and update only when someone accepts the update prompt. So for now new versions keep **writing** placeholders, and never read them:

- Session and Ended session: `pointSystem: 21`. Session: `plannedHours: 2`.
- Match and Ended match: `target: 21`.

An older version sees a Winner-only match as having no winner. That's acceptable. Removing the placeholders is a later change.

## Implementation notes

- Domain: `Match` and `EndedSessionMatch` get `winner: 0 | 1 | null`. When reading a match saved before this change, the Winner comes from its Score (or null). `endMatch` takes a Winner and an optional Score, and rejects a Score that disagrees with the Winner or is level.
- Remove `PointSystem` from the domain (`types.ts`), `setPointSystem`, `suggestPointSystem*`, `fairnessWindowMs`'s argument, `usesMixedTargets`, `PointSystemDialog`, `pointSystemText.ts`. Keep the placeholder fields only at the point of writing and in `parseSession` tolerance (ignored when present, not required when absent).
- `summary.ts`, `playRecord.ts`, `MatchRow` read `winner`, not `score`, for win/loss.
- Firestore Rules don't check these fields. If the Firebase Backend's write shape changes, run `rules-security-reviewer` as AGENTS.md says.

## E2E workflows

- End a match by picking a Winner with no Score. History shows the winning Team with "WON". The Session summary's Top winners count the win.
- End a match with a Score where the picked Team has fewer points: the choice moves to the higher-scoring Team, which is stored as the Winner (how points show in History is already covered).
- Try to Save with nothing picked: the error shows and the Match stays Active. Then End without winner: History shows "--" on both Teams.
- A level Score is refused.
- Enter in the first score field moves to the second, and Enter there saves.
- The Active session header has no points button. New session has no points or Hours field, and a Session starts without them.
- A Winner-only result survives a reload (localStorage).
- `e2e/session-point-system.spec.ts` is removed. The End match dialog workflows go in `session-courts.spec.ts`, next to the existing End match tests. How a result shows in History goes in `session-history-end.spec.ts`, Top winners in `session-summary.spec.ts`, and the New session checks in `new-session.spec.ts`.
- Emulator: a Player's device shows a Winner-only result from the Session host live (`e2e/emulator/`).
