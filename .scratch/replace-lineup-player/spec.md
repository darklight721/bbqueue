# Spec: Replace a Lineup player

Status: done

Vocabulary per `GLOSSARY.md` (adds **Replace**, and changes **Lineup** so the Session host can change it). Hard rules per ADR-0011, which now covers Replace.

## Problem

- The app picks every Lineup. When the host wants a particular person on an Idle Court ("put Ben in for Ana", "move Bea over to Court 2"), the only tools are Rehash, which picks for them, and building a Queue, which takes four taps per player and doesn't change the Lineup that's showing.

## Decisions

### 1. What Replace does

- The host picks one spot in an Idle Court's Lineup and a Session player to put there. The new player takes exactly that spot: same Team and same place. The Teams are not re-split for Team balance.
- The player who was replaced becomes free, unless they trade places with an Opponent (below).
- Who can be picked, by where they are now:
  - **Free** (not in an Active match, not Sitting out, not in any Lineup): they come in, and nothing else changes.
  - **In another Idle Court's Lineup** (say Bea on Court 3): Bea comes to this Court. Her old spot on Court 3 is then filled by the app's usual rules, as when a player in a Lineup sits out (`replaceInLineup`): only that spot gets a new player, and the other three stay on Court 3, though the app may re-split its Teams for balance, as it does then. The player just replaced is free, so the app may pick them for that spot, or may not. When nobody fits that spot, Court 3 is left without a Lineup.
  - **An Opponent in this Lineup** (the other Team): the two trade places, which changes the Teams.
- The replaced player's teammate isn't offered, because trading places with them changes nothing.
- Players in an Active match and players Sitting out aren't offered.
- After a Replace, any Idle Court left without a Lineup gets one if it can (`fillLineups`), as Rehash does now.

### 2. Hard rules hold, soft rules don't

- A player who doesn't fit this Court's Court levels is shown but disabled: "Doesn't fit this court".
- A player who has a Fixed partner is shown but disabled: "Fixed partner of Ben". This applies in every group.
- A Lineup player who has a Fixed partner has no Replace button. To change them, the host ends the Fixed partnership or uses Rehash.
- Rest, Rests in a row, Fairness and Team balance are not checked, and there's no warning. The host is overriding on purpose. The usual status pills (Streak, Rests in a row and so on) show what the pick costs.

### 3. After a Replace

- The changed Lineup is an ordinary Lineup. Nothing is pinned: Rehash, Rehash all and the engine's hard-rule repairs can change it again.
- No undo. Replacing again, or Rehash, puts it right.
- A replaced player who stays free gets a Rest when a Match starts without them, by the usual definition.

### 4. Who can Replace

- The Session host only. Players watching a Shared club's Session see the result live and have no Replace buttons.
- For a Local club, or a Session with no Club: whoever holds the device.

### 5. Where

- In an Idle Court card's Lineup, each player chip becomes a button (aria-label "Replace Ana"), with a small pencil after the name. A chip with no Replace (Fixed partner, or a viewer) looks as it does today.
- Busy Courts, Queues and Up next don't change.

### 6. The Replace sheet

- It's the Queue's Pick a player sheet (`PlayerPicker`), extended. Title: "Replace Ana". Description: "Court 2 · Team A".
- It keeps the name filter, and each group is sorted by name.
- Groups, in this order, with empty groups left out:
  1. **Free players**
  2. **On another court's lineup**: each row shows which Court ("In lineup · Court 3", as in player status). When taking that player would leave their Court without a Lineup, the row adds "Court 3 will be left without a lineup". The row can still be picked.
  3. **Team B** (or Team A): the Opponents in this Lineup.
- Disabled rows show their reason in place of the status pill, and can't be picked.
- Picking a row applies the Replace and closes the sheet. A toast says "Ben is in for Ana".

## Implementation notes

- Domain: add `replaceLineupPlayer(session, courtId, outId, inId, ctx)` in `src/domain/engine/replace.ts`, returning `Result<"court-not-found" | "court-busy" | "not-in-lineup" | "player-not-available" | "doesnt-fit" | "fixed-partner">`. It puts `inId` into `outId`'s slot. Then, by where `inId` was:
  - Free: nothing else.
  - In another Lineup: run `replaceInLineup` on that Court for the empty slot (with `outId` now free, so it's a candidate).
  - An Opponent here: `outId` goes into `inId`'s slot.

  Finish with `fillLineups`.
- Also add `canReplace` (no Fixed partner) and `replaceOptions`, a read-only helper for the sheet: for a given spot, each Session player's group, whether they're disabled and why, and whether taking them would leave their Court without a Lineup. Work out the last one by running the replace and checking that Court's Lineup, so the sheet and the operation can't disagree.
- `PlayerPicker` takes groups and disabled reasons, and Queues keep using it as they do now.
- `TeamsView` (`PlayerViews.tsx`) takes an optional `replace: { canReplace, onReplace }`. `CourtCard`'s Idle view passes it only when the device can change the Session.
- No Security Rules or Backend change: it goes through `actions.run` and uploads like any other change.

## Out of scope

- Replacing players on a Busy Court (in an Active match).
- Pinning a hand-changed Lineup against Rehash, Rehash all or repairs.
- Building a whole Lineup by hand (that's what a Queue is for).
- Undo.
- Players asking the host for a Replace.

## E2E workflows

`e2e/session-courts.spec.ts`, new describe "Replace":

- The host taps a Lineup player, sees the sheet with the right title, and picks a free player. The Lineup shows the new player in the same spot, and the replaced player shows as free in Players. It survives a reload.
- The host picks a player from another Court's Lineup. That player shows on this Court, the other Court still has a full Lineup without them, and the toast names both.
- The host picks an Opponent. The two trade places across the Teams.
- On a Court with Court levels, a player who doesn't fit is disabled with "Doesn't fit this court". A player with a Fixed partner is disabled with "Fixed partner of …", and a Lineup player with a Fixed partner has no Replace button.

`e2e/emulator/shared-sessions.spec.ts`:

- The Player watching sees the host's Replace arrive, and their Lineup chips aren't buttons.

Unit tests (`src/domain/engine`, component tests) cover:

- the slot rules
- refilling the other Court and leaving it without a Lineup
- `fillLineups` after a Replace
- the "will be left without a lineup" note
- the grouping and sorting in the sheet
