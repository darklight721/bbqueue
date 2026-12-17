# Spec: Court levels and Fixed partners

Status: done (01, 02)

Tickets: [01 Court levels](issues/01-court-levels.md), [02 Fixed partners](issues/02-fixed-partners.md) (blocked by 01).

Vocabulary per `GLOSSARY.md`. This spec adds **Court levels** and **Fixed partners**, and changes **Lineup**, **Up next** and **Spare players**. The queueing decisions are in ADR-0011.

## Problem

- A club wants one Court for its Advanced players, but the app puts anyone on any Court. The host has to keep using Rehash or building Queues until the right four come up.
- Some people come to play as a couple, or as a coach with a student, and want to be on the same Team all evening. Today the app splits them up, and Mixing actively avoids repeating Partners.

## Decisions: Court levels

### 1. What they are

- A set of allowed Skill levels on one Court (Beginner, Intermediate, Advanced, in any combination).
- A Court that allows every Skill level is unrestricted. Every Court starts unrestricted.
- A Session player can be picked onto a Court only if their Skill level is in its Court levels. Players who don't fit can still play on every other Court.

### 2. Which levels can be chosen

- All three Skill levels are always offered, however many Session players have each, so levels can be combined: with 6 Intermediate and 2 Advanced players, a Court for Intermediate and Advanced fits 8.
- An unrestricted Court has no level selected, and saving with nothing selected makes the Court unrestricted. Otherwise the Court allows exactly the selected levels: selecting Advanced and Intermediate keeps Beginners out, even when only 2 players are Beginners. Selecting all three is the same as unrestricted, and is saved that way.
- The hint under the chips says "Any level can be picked for this court." with nothing or everything selected. When the selection fits fewer than 4 Session players, it says "Only 2 players fit this court." ("Only 1 player fits this court.", "No players fit this court.") and saving is still allowed: the Court then waits for players who fit. Removed players don't count, Sitting out players do, and a player whose Fixed partner doesn't fit doesn't count either, since they can only be picked together. Otherwise it says "Only players of these levels are picked for this court."
- A Court keeps its Court levels when players leave or change Skill level. Only the Session host changes them.

### 3. Who can set them, and when

- Only the Session host, at any time during the Active session, on Idle and Busy Courts. Viewers see the result through the usual sync.
- They last for the Session only. Clubs don't remember them, and Ended sessions don't record them.
- An Active match on that Court keeps playing.
- If the Court's Lineup no longer fits, it is re-picked straight away. This also happens when a Session player's Skill level changes and they no longer fit the Lineup they're in.

### 4. Picking

- Restricted Courts get their Lineups first, the one with the fewest players who fit first. Then unrestricted Courts get theirs, lowest Court number first, as they do today.
- Within a restricted Court, the usual soft rules (ADR-0009) choose among the players who fit, even when that breaks Rest.
- With fewer than four free players who fit, the Court has no Lineup and says, for example, "Waiting for Advanced players". It names the Court levels, joined with "or".
- Rehash, Rehash all, replacing one player and Swap anyway all respect Court levels.

### 5. Queues

- Move to court is disabled for a Court whose levels the Queue doesn't fit, with a reason ("Ana isn't Advanced"; if several don't fit, the first one in Queue order).

### 6. Up next

- Up next forecasts for a Court without Court levels.
- When every Court has Court levels, Up next isn't shown.

## Decisions: Fixed partners

### 7. What they are

- Two Session players who only ever play together, always as one Team, for the rest of the Session.
- It works both ways: making Ben Ana's Fixed partner also makes Ana Ben's.
- A Session player has at most one Fixed partner. Giving Ana a new Fixed partner ends her old one.
- Removing one of them ends the Fixed partners. Neither is removed with the other.

### 8. Who can set them, and when

- Only the Session host. Players can't set them or request them.
- They last for the Session only. Clubs don't remember them, and Ended sessions don't record them.
- Any Lineup that holds only one of the two is re-picked straight away, as if that player had been released. An Active match keeps playing. Queues are left alone.

### 9. Picking

- They are picked together or not at all. When one is Sitting out, in an Active match or held by another Court's Lineup, the other can't be picked either.
- For Rest, Rests in a row and Fairness, whichever of the two is owed less decides. They rest if either one needs Rest, and they are owed a place only when both are (ADR-0011).
- They are always one Team. Team balance and Mixing only choose their opponents. Their repeated partnership doesn't count against New partners.
- On a restricted Court, both have to fit the Court levels.
- Rehash: a Lineup of two sets of Fixed partners has only one possible split, so Rehash has to bring in someone else, or reports that there's no different Lineup.
- Swap anyway: bringing in a player who has a Fixed partner brings in both of them, in place of one whole Team.

### 10. Sitting out

- When one Fixed partner is Sitting out, the other stays free (they aren't marked Sitting out) and their player status reads "Waiting for Ana".
- While they wait, they are left out of Up next and of the Spare players count.
- Requests to sit out or come back in (ADR-0007) only ever change the requester.

### 11. Queues

- A Queue can split Fixed partners, because it is the host's manual override. The Fixed partners stay set for future Lineups.

## Decisions: where they're edited

### 12. Edit court

- The pencil in the Court card header opens **"Edit court"** instead of "Edit court name". The sheet has the Court name field (unchanged rules from the Court names spec) and a "Court levels" row of toggle chips, one per Skill level.
- A restricted Court's header shows a small badge for each of its Court levels ("Advanced"). Viewers see it too. Unrestricted Courts show no badge.
- The toast says "Court updated", or "Court renamed" when only the name changed.

### 13. Fixed partner

- The player's sheet (the one that opens from a player row, `PlayerMenuSheet`) gets a "Fixed partner" picker. It lists the other Session players who aren't removed, plus "None".
- Picking someone who already has a Fixed partner shows "Ends Ben's Fixed partners with Cara" before saving.
- The player list shows "with Ana" on both rows. Viewers see it too.

## Implementation notes

- Domain: `Court` gets `levels?: SkillLevel[]` (absent means unrestricted; store it as absent when every level is selected). `SessionPlayer` gets `fixedPartnerId?: string`, set on both players. `parseSession` drops unknown levels, a `fixedPartnerId` that doesn't point back at the same player, and one that points at a removed player.
- Operations in `operations.ts`: `setCourtLevels(session, courtId, levels, ctx)` and `setFixedPartner(session, playerId, partnerId | null, ctx)`. Both re-pick the Lineups that are affected (as `releasePlayers` does). `removePlayer` clears the other player's `fixedPartnerId`. `setSkill` re-picks a Lineup the player no longer fits.
- Engine: put both hard rules in the candidate and split stage in `select.ts`, so every picker gets them:
  - `candidatesFor(session, courtId)` filters by Court levels and drops anyone whose Fixed partner isn't also a candidate.
  - Combinations and splits treat Fixed partners as a unit that always fills one Team.
  - The ranking keys (`restKey`, `restsTier`, `owes`, the Fairness terms and Wait) of either partner use the worse value of the two.
  - `fillLineups` orders restricted Courts first. `rehashAll` respects both rules in its local search: a swap that breaks either is illegal.
  - `upNext` uses an unrestricted Court's candidates and returns null when every Court is restricted.
- `spare.ts`: the Spare players count also leaves out players whose Fixed partner is Sitting out. The Rests-in-a-row limit (`makeEnv`) keeps counting them, as ADR-0009 defines it.
- The ADR-0009 simulation sweep (`simulation.test.ts`) must keep passing unchanged with neither feature in use. Add simulation cases for 4–6 Advanced players on 1 of 3 Courts and for two sets of Fixed partners among 12 players on 2 Courts. Check that Rests in a row still stays within its limit and nobody is starved.
- Shared clubs: no Security Rules or Backend change, because the whole Session is JSON text to the rules (see the Court names spec). Still run the `firestore-rules` skill's checklist to confirm.
- Copy helpers: `playerStatus` gets the "Waiting for <name>" status. `queueText` gets the reason for not fitting the Court levels.

## Out of scope

- Clubs remembering Court levels or Fixed partners.
- Setting either on the New session screen.
- Players requesting a Fixed partner.
- More than two Session players playing only together.
- Showing Court levels or Fixed partners on Ended sessions.

## E2E workflows

`e2e/session-courts.spec.ts`, new describe "Court levels":

- The host opens Edit court from the pencil and selects Advanced. The header shows the "Advanced" badge, and the Court's Lineup holds only Advanced players. Both survive a reload.
- An unrestricted Court opens Edit court with no levels selected and the "Any level" hint.
- With 6 Intermediate, 2 Advanced and 2 Beginner players on 2 Courts, Edit court offers all three levels. The host selects Intermediate and Advanced: the header shows both badges and no Beginner is picked into the Court's Lineup. This survives a reload. Ticking Beginner too shows the "Any level" hint and saves the Court unrestricted.
- Selecting Advanced with only 2 Advanced players shows "Only 2 players fit this court." Once saved, the Court shows "Waiting for Advanced players", and this survives a reload. Unselecting every level and saving makes it unrestricted: its badges go and it gets a Lineup.
- An Advanced-only Court stays so when an Intermediate leaves, and this survives a reload.
- With fewer than four free Advanced players, the Court has no Lineup and shows "Waiting for Advanced players".
- An Advanced-only Court gets its Lineup before an unrestricted Court with a lower number.
- Changing a player in the Advanced Court's Lineup to Intermediate re-picks that Lineup.

`e2e/session-queues.spec.ts`:

- Move to court is disabled for an Advanced-only Court when the Queue holds an Intermediate, and shows the reason.

`e2e/session-players.spec.ts`, new describe "Fixed partners":

- The host sets Ana's Fixed partner to Ben from her player sheet. Both rows show "with …", and they appear together as one Team in a Lineup. This survives a reload.
- Ana sits out. Ben's status reads "Waiting for Ana" and he isn't in any Lineup or Up next. Ana comes back in and both can be picked again.
- Picking Cara for Ben shows the "Ends Ben's Fixed partners with Ana" note, and after saving Ana has no Fixed partner.

`e2e/emulator/shared-sessions.spec.ts`:

- The Player watching sees the host's Court levels badge and the "with …" on Fixed partners, and gets neither the Court levels chips nor the Fixed partner picker.
